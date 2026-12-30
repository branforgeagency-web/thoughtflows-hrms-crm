import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassAttendance from '../models/ClassAttendance.js';
import ClassCover from '../models/ClassCover.js';
import Student from '../models/Student.js';
import Demo from '../models/Demo.js';
import MockInterviewSession from '../models/MockInterviewSession.js';
import Notification from '../models/Notification.js';
import AppSetting from '../models/AppSetting.js';

// ============================================================================
// SIX SIGMA DMAIC + OPERATIONAL WASTE — trainer dashboards
//   GET /trainer/dmaic?from&to&trainerId      Define · Measure · Analyse · Improve · Control
//   PUT /trainer/dmaic/objectives             Head of Trainer / Managers set the objectives
//   GET /trainer/operational-waste?from&to    the 7 wastes only (kept for older screens)
// Everything is computed live from classes, batches, syllabus and allocations.
//   Head of Trainer → every trainer · Manager / TL → their team · trainer → own data
// ============================================================================

const IST = 330;
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const istMin = (d) => { const x = new Date(new Date(d).getTime() + IST * 60000); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
// The same names come back thousands of times in one report: each is cleaned once
const nameSeen = new Map();
const normName = (s = '') => {
  let v = nameSeen.get(s);
  if (v === undefined) {
    v = String(s).toLowerCase().replace(/\s+/g, ' ').trim();
    if (nameSeen.size > 20000) nameSeen.clear();
    nameSeen.set(s, v);
  }
  return v;
};
const fmtClock = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5);
const shiftYmd = (ymd, days) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + days * 864e5).toISOString().slice(0, 10);
const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const atStart = (ymd) => new Date(`${ymd}T00:00:00+05:30`);
const atEnd = (ymd) => new Date(atStart(ymd).getTime() + 864e5);
const rxEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DEFAULT_CLASS_MIN = 120;
const DEFAULT_BATCH_CAPACITY = 30;
const EXPERIENCED = /senior|expert|lead|advanced|experienced|principal|master/i;
const DEMO_DONE = /complet|attend|conduct|convert|done|joined/i;
const CONTROL_WEEKS = 8;

// ---- Objectives (Define) — Head of Trainer / Managers can change them ----
const OBJECTIVES_KEY = 'trainer_dmaic_objectives';
export const DEFAULT_OBJECTIVES = {
  minStudentsPerClass: 3, // online class / batch below this = underutilised
  maxWaitingDays: 7, // no syllabus progress for this long = students waiting
  attendanceSavedPct: 95, // classes with attendance saved
  utilisationPct: 100, // class hours vs the monthly hours target (pro-rated)
  utilisationLowPct: 60, // below this = under-loaded trainer
  utilisationHighPct: 120, // above this = over-loaded trainer
  maxDuplicatePerWeek: 0,
  maxUncoordinatedPerWeek: 0,
  maxReworkPerWeek: 2,
  syllabusOnTrackPct: 90, // active batches not waiting
  repetitiveSharePct: 85, // experienced trainer on regular classes
  academicObjectives: [
    'Complete every batch syllabus on schedule with no topic left pending',
    'No two trainers teaching the same topic at the same time',
    'Every online class runs with at least 3 students',
    'Every class has attendance and syllabus updated the same day',
    'Offline-to-online switches only through a coordinated allocation',
    'Experienced trainers spend time on demos, mock interviews and mentoring'
  ]
};
const OBJ_LIMITS = {
  minStudentsPerClass: [1, 50], maxWaitingDays: [1, 60], attendanceSavedPct: [0, 100], utilisationPct: [10, 200],
  utilisationLowPct: [0, 200], utilisationHighPct: [50, 300], maxDuplicatePerWeek: [0, 100], maxUncoordinatedPerWeek: [0, 100],
  maxReworkPerWeek: [0, 100], syllabusOnTrackPct: [0, 100], repetitiveSharePct: [50, 100]
};
async function loadObjectives() {
  const doc = await AppSetting.findOne({ key: OBJECTIVES_KEY }).lean();
  return { ...DEFAULT_OBJECTIVES, ...(doc?.value || {}), _updatedBy: doc?.updatedBy || '', _updatedAt: doc?.updatedAt || null };
}

export function registerOperationalWasteRoutes(router, { trainerScope, batchMatchKey, canEditObjectives, loadHoursTarget }) {
  // ---- Load everything once for the whole span --------------------------
  async function loadData(req, from, to, spanFrom) {
    const scope = await trainerScope(req);
    let team = scope.list || [];
    const pick = String(req.query.trainerId || '').trim();
    if (pick && pick !== 'all') team = team.filter((t) => t.trainerId === pick);
    const ids = new Set(team.map((t) => t.trainerId).filter(Boolean));
    const names = new Set(team.map((t) => normName(t.trainerName)).filter(Boolean));
    const inScope = (id, name) => (id && ids.has(id)) || (name && names.has(normName(name)));
    const trainersOut = (scope.list || []).map((t) => ({ trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '' }))
      .sort((a, b) => String(a.trainerName).localeCompare(String(b.trainerName)));
    const idList = [...ids];
    const nameRx = [...names].map((n) => new RegExp(`^\\s*${rxEsc(n).replace(/ /g, '\\s+')}\\s*$`, 'i'));
    const spanAt = atStart(spanFrom), toAt = atEnd(to);

    const [batches, sessionsAll, attendance, syllabi, covers, allTrainers, reminders] = await Promise.all([
      Batch.find({ status: { $in: ['Forming', 'Active'] } }).select('batchName batchKey course trainerId trainerName mode branch scheduledTime days status maxStudents').lean(),
      LiveClassSession.find({ startedAt: { $gte: spanAt, $lt: toAt } })
        .select('trainerId trainerName batch course topic startedAt endedAt isLive joins attendanceSaved trainerRemarks').lean(),
      ClassAttendance.find({ date: { $gte: spanFrom, $lte: to } }).select('trainerId trainerName batch date topic records').lean(),
      BatchSyllabus.find({}).select('batch batchKey course trainerId trainerName modules').lean(),
      ClassCover.find({ date: { $gte: spanFrom, $lte: to } }).select('date batch batchKey originalTrainerId originalTrainerName coverTrainerId coverTrainerName assignedBy').lean(),
      Trainer.find({ active: { $ne: false } }).select('trainerId trainerName branchName isExperienced experienceLevel role expertCourse courseKey specialization leaderAccount').lean(),
      idList.length || nameRx.length
        ? Notification.find({ audience: 'trainer', type: 'live', title: /has not started/i, createdAt: { $gte: spanAt, $lt: toAt }, $or: [{ recipientId: { $in: idList } }, { recipientName: { $in: nameRx } }] })
          .select('recipientName title createdAt createdBy').lean()
        : []
    ]);
    const myTrainers = allTrainers.filter((t) => inScope(t.trainerId, t.trainerName));
    const myIds = myTrainers.map((t) => t.trainerId);
    const [demos, mocks] = myIds.length ? await Promise.all([
      Demo.find({ trainerId: { $in: myIds }, preferredDate: { $gte: spanFrom, $lte: to } }).select('trainerId status preferredDate').lean(),
      MockInterviewSession.find({ interviewerId: { $in: myIds }, date: { $gte: spanFrom, $lte: to }, status: 'completed' }).select('interviewerId durationMin date').lean()
    ]) : [[], []];

    const batchByKey = new Map(batches.map((b) => [b.batchKey || batchMatchKey(b.batchName), b]));
    const batchOf = (name) => batchByKey.get(batchMatchKey(name)) || null;
    const sessions = sessionsAll.map((s) => {
      const end = s.endedAt || (s.isLive ? new Date() : new Date(new Date(s.startedAt).getTime() + DEFAULT_CLASS_MIN * 60000));
      return { ...s, endAt: end, date: istYmd(s.startedAt), startMin: istMin(s.startedAt), minutes: Math.max(1, Math.round((new Date(end) - new Date(s.startedAt)) / 60000)) };
    });
    const studentCounts = new Map();
    const names2 = [...new Set(batches.map((b) => b.batchName).concat(sessions.map((s) => s.batch)))];
    if (names2.length) {
      const rows = await Student.aggregate([{ $match: { batchName: { $in: names2 } } }, { $group: { _id: '$batchName', n: { $sum: 1 } } }]);
      rows.forEach((r) => studentCounts.set(batchMatchKey(r._id), (studentCounts.get(batchMatchKey(r._id)) || 0) + r.n));
    }
    const studentsIn = (batch) => studentCounts.get(batchMatchKey(batch)) || 0;
    return {
      scope, trainersOut, ids, names, inScope, batches, batchOf, sessions, attendance, syllabi, covers,
      allTrainers, myTrainers, reminders, demos, mocks, studentsIn
    };
  }

  // ---- The 7 wastes for one window --------------------------------------
  function detectWastes(D, from, to, obj, today) {
    const { inScope, batchOf, studentsIn } = D;
    const inWin = (ymd) => ymd >= from && ymd <= to;
    const sessions = D.sessions.filter((s) => inWin(s.date));
    const mySessions = sessions.filter((s) => inScope(s.trainerId, s.trainerName));
    const attendance = D.attendance.filter((c) => inWin(c.date));
    const covers = D.covers.filter((c) => inWin(c.date));
    const myBatches = D.batches.filter((b) => inScope(b.trainerId, b.trainerName));
    const MIN = obj.minStudentsPerClass;

    // 1. Duplication
    const duplication = [];
    const seen = new Set();
    const byTopic = new Map();
    for (const s of sessions) {
      if (!norm(s.topic)) continue;
      const k = `${norm(s.course)}|${norm(s.topic)}`;
      if (!byTopic.has(k)) byTopic.set(k, []);
      byTopic.get(k).push(s);
    }
    for (const list of byTopic.values()) {
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const a = list[i], b = list[j];
          if (a.trainerId === b.trainerId || batchMatchKey(a.batch) === batchMatchKey(b.batch)) continue;
          if (!(new Date(a.startedAt) < new Date(b.endAt) && new Date(b.startedAt) < new Date(a.endAt))) continue;
          if (!inScope(a.trainerId, a.trainerName) && !inScope(b.trainerId, b.trainerName)) continue;
          const key = [String(a._id), String(b._id)].sort().join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          duplication.push({
            date: a.date, mode: 'Online', topic: a.topic, course: a.course || b.course,
            time: `${fmtClock(a.startMin)} / ${fmtClock(b.startMin)}`, slotMin: Math.min(a.startMin, b.startMin),
            trainers: [a.trainerName, b.trainerName], batches: [a.batch, b.batch],
            students: (a.joins || []).length + (b.joins || []).length, hours: round1(Math.min(a.minutes, b.minutes) / 60)
          });
        }
      }
    }
    const offByKey = new Map();
    for (const c of attendance) {
      if (!norm(c.topic)) continue;
      const bt = batchOf(c.batch);
      const k = `${c.date}|${norm(bt?.course || '')}|${norm(c.topic)}|${norm(bt?.branch || '')}`;
      if (!offByKey.has(k)) offByKey.set(k, []);
      offByKey.get(k).push({ ...c, b: bt });
    }
    for (const list of offByKey.values()) {
      if (new Set(list.map((c) => c.trainerId || normName(c.trainerName))).size < 2) continue;
      if (!list.some((c) => inScope(c.trainerId, c.trainerName))) continue;
      duplication.push({
        date: list[0].date, mode: 'Classroom', topic: list[0].topic, course: list[0].b?.course || '', time: 'Same day', branch: list[0].b?.branch || '',
        trainers: [...new Set(list.map((c) => c.trainerName))], batches: [...new Set(list.map((c) => c.batch))],
        students: list.reduce((n, c) => n + Object.keys(c.records || {}).length, 0), hours: DEFAULT_CLASS_MIN / 60
      });
    }
    duplication.sort((a, b) => b.date.localeCompare(a.date));

    // 2. Waiting (state as of today)
    const waiting = [];
    const sylByKey = new Map(D.syllabi.map((s) => [s.batchKey || batchMatchKey(s.batch), s]));
    for (const b of myBatches.filter((x) => x.status === 'Active')) {
      const syl = sylByKey.get(b.batchKey || batchMatchKey(b.batchName));
      const modules = syl?.modules || [];
      const pending = modules.filter((m) => !m.done);
      if (!modules.length || !pending.length) continue;
      const lastDone = modules.filter((m) => m.done && m.doneAt).map((m) => istYmd(m.doneAt)).sort().pop() || '';
      const idleDays = lastDone ? daysBetween(lastDone, today) : null;
      const handover = pending.find((m) => m.assignedTrainerId && m.assignedAt && daysBetween(istYmd(m.assignedAt), today) >= obj.maxWaitingDays);
      if ((idleDays !== null && idleDays >= obj.maxWaitingDays) || handover) {
        waiting.push({
          batch: b.batchName, course: b.course, branch: b.branch || '', mode: b.mode, scheduledTime: b.scheduledTime || '',
          trainerId: b.trainerId, trainerName: b.trainerName, students: studentsIn(b.batchName),
          pendingModules: pending.length, totalModules: modules.length, nextModule: (handover || pending[0])?.name || '',
          lastProgress: lastDone, idleDays, cause: handover ? 'handover' : 'idle',
          reason: handover
            ? `"${handover.name}" handed to ${handover.assignedTrainerName || 'another trainer'} ${daysBetween(istYmd(handover.assignedAt), today)} days ago — not covered yet`
            : `No module completed for ${idleDays} days`
        });
      }
    }
    waiting.sort((a, b) => (b.idleDays || 0) - (a.idleDays || 0));

    // 3. Underutilisation
    const underMap = new Map();
    for (const s of mySessions) {
      const b = batchOf(s.batch);
      if (b && b.mode === 'Classroom') continue;
      const joined = new Set((s.joins || []).map((j) => j.studentId)).size;
      if (joined >= MIN) continue;
      const k = `${s.trainerId}|${batchMatchKey(s.batch)}`;
      const row = underMap.get(k) || { batch: s.batch, course: s.course, trainerId: s.trainerId, trainerName: s.trainerName, enrolled: studentsIn(s.batch), classes: 0, hours: 0, joinedTotal: 0 };
      row.classes += 1; row.hours += s.minutes / 60; row.joinedTotal += joined;
      underMap.set(k, row);
    }
    for (const b of myBatches.filter((x) => x.mode === 'Online' && x.status === 'Active')) {
      const n = studentsIn(b.batchName);
      const k = `${b.trainerId}|${batchMatchKey(b.batchName)}`;
      if (n < MIN && !underMap.has(k)) underMap.set(k, { batch: b.batchName, course: b.course, trainerId: b.trainerId, trainerName: b.trainerName, enrolled: n, classes: 0, hours: 0, joinedTotal: 0 });
    }
    const underutilisation = [...underMap.values()].map((r) => ({ ...r, hours: round1(r.hours), avgJoined: r.classes ? round1(r.joinedTotal / r.classes) : null }))
      .sort((a, b) => b.hours - a.hours || a.enrolled - b.enrolled);

    // 4. Rework
    const rework = [];
    for (const syl of D.syllabi) {
      const b = batchOf(syl.batch);
      const owner = inScope(syl.trainerId, syl.trainerName) || (b && inScope(b.trainerId, b.trainerName));
      for (const m of syl.modules || []) {
        const inRange = (m.sessions || []).filter((x) => x.date && inWin(x.date));
        const dates = [...new Set((m.sessions || []).map((x) => x.date).filter(Boolean))].sort();
        if (dates.length < 2 || !inRange.length) continue;
        if (!owner && !inRange.some((x) => inScope(x.trainerId, x.trainerName))) continue;
        rework.push({
          batch: syl.batch, course: syl.course, module: m.name, timesTaught: dates.length, extraClasses: dates.length - 1, dates,
          trainers: [...new Set((m.sessions || []).map((x) => x.trainerName).filter(Boolean))], cause: 'repeated'
        });
      }
    }
    for (const s of mySessions) {
      const cov = s.trainerRemarks?.coverage;
      if (cov !== 'not_covered' && cov !== 'partial') continue;
      if (rework.some((r) => batchMatchKey(r.batch) === batchMatchKey(s.batch) && norm(r.module) === norm(s.topic))) continue;
      rework.push({
        batch: s.batch, course: s.course, module: s.topic || '(no topic)', timesTaught: 1, extraClasses: 1, dates: [s.date], trainers: [s.trainerName],
        cause: cov, note: cov === 'partial' ? 'Marked partly covered — needs a repeat' : 'Marked not covered — needs a repeat'
      });
    }
    rework.sort((a, b) => b.extraClasses - a.extraClasses);

    // 5. Excess processing
    const pendingAttendance = mySessions.filter((s) => s.endedAt && !s.attendanceSaved).map((s) => ({ date: s.date, batch: s.batch, trainerName: s.trainerName, topic: s.topic }));
    const reminders = D.reminders.filter((r) => inWin(istYmd(r.createdAt)));
    const manualMarks = D.syllabi.flatMap((syl) => (syl.modules || []).flatMap((m) => (m.sessions || [])
      .filter((x) => x.source === 'manual' && x.date && inWin(x.date) && inScope(x.trainerId, x.trainerName))
      .map((x) => ({ date: x.date, batch: syl.batch, module: m.name, trainerName: x.trainerName }))));
    const myCovers = covers.filter((c) => inScope(c.originalTrainerId, c.originalTrainerName) || inScope(c.coverTrainerId, c.coverTrainerName));
    const excessProcessing = {
      items: [
        { key: 'attendance', label: 'Classes ended without attendance saved (needs follow-up)', count: pendingAttendance.length },
        { key: 'reminders', label: 'Late-start reminders sent to trainers', count: reminders.length },
        { key: 'manual_syllabus', label: 'Syllabus modules ticked by hand (not from class attendance)', count: manualMarks.length },
        { key: 'manual_covers', label: 'Classes re-allocated by hand to a cover trainer', count: myCovers.length }
      ],
      pendingAttendance: pendingAttendance.slice(0, 150),
      reminders: reminders.slice(0, 150).map((r) => ({ date: istYmd(r.createdAt), trainerName: r.recipientName, by: r.createdBy, title: r.title })),
      manualSyllabus: manualMarks.slice(0, 150),
      covers: myCovers.slice(0, 150).map((c) => ({ date: c.date, batch: c.batch, from: c.originalTrainerName, to: c.coverTrainerName, by: c.assignedBy }))
    };
    excessProcessing.total = excessProcessing.items.reduce((n, i) => n + i.count, 0);

    // 6. Scheduling conflicts
    const schedulingConflicts = [];
    for (const s of mySessions) {
      const b = batchOf(s.batch);
      if (!b || b.mode !== 'Classroom') continue;
      const cover = covers.find((c) => c.date === s.date && batchMatchKey(c.batch) === batchMatchKey(s.batch));
      const ownTrainer = b.trainerId === s.trainerId;
      schedulingConflicts.push({
        type: 'offline_to_online', date: s.date, time: fmtClock(s.startMin), batch: s.batch, branch: b.branch || '',
        scheduledTrainer: b.trainerName, ranBy: s.trainerName, ranById: s.trainerId, coordinated: Boolean(cover),
        detail: cover ? `Cover allocated by ${cover.assignedBy || 'leader'}` : ownTrainer ? 'Own trainer switched it online — no allocation recorded' : 'Run by another trainer with no allocation recorded'
      });
    }
    const byT = new Map();
    for (const s of mySessions) { if (!byT.has(s.trainerId)) byT.set(s.trainerId, []); byT.get(s.trainerId).push(s); }
    for (const list of byT.values()) {
      list.sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
      for (let i = 1; i < list.length; i += 1) {
        const a = list[i - 1], b = list[i];
        if (batchMatchKey(a.batch) !== batchMatchKey(b.batch) && new Date(b.startedAt) < new Date(a.endAt)) {
          schedulingConflicts.push({
            type: 'double_booked', date: b.date, time: fmtClock(b.startMin), batch: `${a.batch} + ${b.batch}`, branch: '',
            scheduledTrainer: a.trainerName, ranBy: b.trainerName, ranById: b.trainerId, coordinated: false, detail: 'Trainer had two live classes running at the same time'
          });
        }
      }
    }
    schedulingConflicts.sort((a, b) => b.date.localeCompare(a.date) || Number(a.coordinated) - Number(b.coordinated));

    // 7. Unused talent (+ every trainer's load, reused by Measure / Analyse)
    const load = trainerLoad(D, from, to, sessions, attendance);
    const unusedTalent = load.filter((t) => t.experienced && t.totalHours >= 4 && t.repetitiveShare >= obj.repetitiveSharePct)
      .map((t) => ({ trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branch, experience: t.experience, classHours: t.classHours, demoHours: t.demoHours, mockHours: t.mockHours, repetitiveShare: t.repetitiveShare }))
      .sort((a, b) => b.repetitiveShare - a.repetitiveShare || b.classHours - a.classHours);

    return { duplication, waiting, underutilisation, rework, excessProcessing, schedulingConflicts, unusedTalent, _sessions: mySessions, _load: load };
  }

  // Per-trainer hours in a window: online class hours + classroom sessions + demos + mock interviews
  function trainerLoad(D, from, to, sessions, attendance) {
    return D.myTrainers.map((t) => {
      const own = sessions.filter((s) => s.trainerId === t.trainerId);
      const onlineHours = own.reduce((n, s) => n + s.minutes / 60, 0);
      const offline = attendance.filter((c) => c.trainerId === t.trainerId || normName(c.trainerName) === normName(t.trainerName))
        .filter((c) => !own.some((s) => s.date === c.date && batchMatchKey(s.batch) === batchMatchKey(c.batch)));
      const classHours = onlineHours + offline.length * (DEFAULT_CLASS_MIN / 60);
      const demoHours = D.demos.filter((d) => d.trainerId === t.trainerId && d.preferredDate >= from && d.preferredDate <= to && DEMO_DONE.test(d.status || '')).length;
      const mockHours = D.mocks.filter((m) => m.interviewerId === t.trainerId && m.date >= from && m.date <= to).reduce((n, m) => n + (m.durationMin || 30) / 60, 0);
      const total = classHours + demoHours + mockHours;
      const experienced = Boolean(t.isExperienced || EXPERIENCED.test(t.experienceLevel || '') || /senior|lead|expert/i.test(t.role || ''));
      const batches = D.batches.filter((b) => b.trainerId === t.trainerId && b.status === 'Active');
      return {
        trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '', experienced,
        experience: t.experienceLevel || (t.isExperienced ? 'Experienced' : t.role || ''),
        course: t.expertCourse || t.specialization || '',
        onlineHours: round1(onlineHours), classroomSessions: offline.length, classHours: round1(classHours),
        demoHours: round1(demoHours), mockHours: round1(mockHours), totalHours: round1(total),
        repetitiveShare: total ? Math.round((classHours / total) * 100) : 0,
        activeBatches: batches.length, students: batches.reduce((n, b) => n + D.studentsIn(b.batchName), 0),
        slots: batches.map((b) => norm(b.scheduledTime)).filter(Boolean)
      };
    });
  }

  function summaryOf(w, obj) {
    const sum = (arr, f) => arr.reduce((n, x) => n + (f(x) || 0), 0);
    const unc = w.schedulingConflicts.filter((c) => !c.coordinated).length;
    return [
      { key: 'duplication', label: 'Duplication', count: w.duplication.length, impact: `${w.duplication.length} overlapping class${w.duplication.length === 1 ? '' : 'es'} on the same topic` },
      { key: 'waiting', label: 'Waiting', count: w.waiting.length, impact: `${sum(w.waiting, (x) => x.students)} students waiting on ${sum(w.waiting, (x) => x.pendingModules)} pending modules` },
      { key: 'underutilisation', label: 'Underutilisation', count: w.underutilisation.length, impact: `${round1(sum(w.underutilisation, (x) => x.hours))} class hours with fewer than ${obj.minStudentsPerClass} students` },
      { key: 'rework', label: 'Rework', count: w.rework.length, impact: `${sum(w.rework, (x) => x.extraClasses)} repeated classes` },
      { key: 'excessProcessing', label: 'Excess processing', count: w.excessProcessing.total, impact: `${w.excessProcessing.total} manual follow-ups / allocations` },
      { key: 'schedulingConflicts', label: 'Scheduling conflicts', count: unc, impact: `${unc} uncoordinated of ${w.schedulingConflicts.length} switches / clashes` },
      { key: 'unusedTalent', label: 'Unused talent', count: w.unusedTalent.length, impact: `${w.unusedTalent.length} experienced trainer${w.unusedTalent.length === 1 ? '' : 's'} with ${obj.repetitiveSharePct}%+ time on regular classes` }
    ];
  }
  const publicWastes = (w) => { const { _sessions, _load, ...rest } = w; return rest; };

  // ---- Measure ---------------------------------------------------------
  function measure(D, w, from, to, obj, hoursTarget) {
    const days = daysBetween(from, to) + 1;
    const target = hoursTarget * (days / 30);
    const sessions = w._sessions;
    const ended = sessions.filter((s) => s.endedAt);
    const onlineJoined = sessions.filter((s) => batchOf2(D, s.batch)?.mode !== 'Classroom').map((s) => new Set((s.joins || []).map((j) => j.studentId)).size);
    const myBatches = D.batches.filter((b) => D.inScope(b.trainerId, b.trainerName) && b.status === 'Active');
    const trainers = w._load.map((t) => ({
      ...t, targetHours: round1(target), utilisationPct: target ? Math.round((t.classHours / target) * 100) : null,
      loadBand: !target ? '' : (t.classHours / target) * 100 < obj.utilisationLowPct ? 'under' : (t.classHours / target) * 100 > obj.utilisationHighPct ? 'over' : 'ok'
    })).sort((a, b) => (b.utilisationPct || 0) - (a.utilisationPct || 0));
    const batchFill = myBatches.map((b) => {
      const n = D.studentsIn(b.batchName); const cap = b.maxStudents || DEFAULT_BATCH_CAPACITY;
      return { batch: b.batchName, course: b.course, mode: b.mode, branch: b.branch || '', scheduledTime: b.scheduledTime || '', trainerName: b.trainerName, students: n, capacity: cap, fillPct: pct(n, cap) };
    }).sort((a, b) => (a.fillPct ?? 0) - (b.fillPct ?? 0));
    const totalClassHours = trainers.reduce((n, t) => n + t.classHours, 0);
    const kpis = {
      trainers: trainers.length,
      activeBatches: myBatches.length,
      onlineBatches: myBatches.filter((b) => b.mode === 'Online').length,
      classroomBatches: myBatches.filter((b) => b.mode === 'Classroom').length,
      students: myBatches.reduce((n, b) => n + D.studentsIn(b.batchName), 0),
      liveClasses: sessions.length,
      classroomSessions: trainers.reduce((n, t) => n + t.classroomSessions, 0),
      classHours: round1(totalClassHours),
      avgStudentsPerOnlineClass: onlineJoined.length ? round1(onlineJoined.reduce((a, b) => a + b, 0) / onlineJoined.length) : null,
      attendanceSavedPct: pct(ended.filter((s) => s.attendanceSaved).length, ended.length),
      utilisationPct: target && trainers.length ? Math.round((totalClassHours / (target * trainers.length)) * 100) : null,
      avgBatchFillPct: batchFill.length ? Math.round(batchFill.reduce((n, b) => n + (b.fillPct || 0), 0) / batchFill.length) : null,
      syllabusOnTrackPct: myBatches.length ? Math.round(((myBatches.length - w.waiting.length) / myBatches.length) * 100) : null,
      hoursTarget, targetForRange: round1(target), days
    };
    return { kpis, trainers, batchFill };
  }
  const batchOf2 = (D, name) => D.batchOf(name);

  // ---- Analyse: capacity gaps + root causes ------------------------------
  function analyse(D, w, M, obj) {
    const myBatches = D.batches.filter((b) => D.inScope(b.trainerId, b.trainerName) && b.status === 'Active');
    // Capacity by course × slot
    const groups = new Map();
    for (const b of myBatches) {
      const slot = b.mode === 'Online' ? (b.scheduledTime || 'No time set') : `${b.branch || 'Branch?'} · ${b.scheduledTime || 'No time set'}`;
      const k = `${norm(b.course)}|${b.mode}|${norm(slot)}`;
      const g = groups.get(k) || { course: b.course, mode: b.mode, slot, batches: [], trainers: new Set(), students: 0, capacity: 0 };
      const n = D.studentsIn(b.batchName);
      g.batches.push({ batch: b.batchName, students: n, trainerName: b.trainerName });
      g.trainers.add(b.trainerName); g.students += n; g.capacity += b.maxStudents || DEFAULT_BATCH_CAPACITY;
      groups.set(k, g);
    }
    const capacity = [...groups.values()].map((g) => {
      const minCap = DEFAULT_BATCH_CAPACITY;
      const needed = Math.max(1, Math.ceil(g.students / minCap));
      const status = g.batches.length > needed ? 'surplus' : g.students > g.capacity ? 'shortage' : 'ok';
      return {
        course: g.course, mode: g.mode, slot: g.slot, batchCount: g.batches.length, trainers: [...g.trainers], students: g.students,
        capacity: g.capacity, fillPct: pct(g.students, g.capacity), batchesNeeded: needed, status, batches: g.batches
      };
    }).sort((a, b) => (a.status === 'ok') - (b.status === 'ok') || b.batchCount - a.batchCount);

    const under = M.trainers.filter((t) => t.loadBand === 'under');
    const over = M.trainers.filter((t) => t.loadBand === 'over');
    const top = (arr, f, n = 3) => {
      const m = new Map(); arr.forEach((x) => { const k = f(x); if (k) m.set(k, (m.get(k) || 0) + 1); });
      return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
    };
    const list = (pairs) => pairs.map(([k, n]) => `${k} (${n})`).join(', ');
    const causes = [];
    const add = (waste, cause, evidence, severity = 'medium') => causes.push({ waste, cause, evidence, severity });

    if (w.duplication.length) {
      const surplus = capacity.filter((c) => c.status === 'surplus');
      add('Duplication', surplus.length
        ? 'Parallel batches of the same course run in the same time slot, so the same topic is taught twice'
        : 'Trainers follow the same syllabus order without a shared topic plan',
        `${w.duplication.length} overlapping classes · most repeated topics: ${list(top(w.duplication, (d) => d.topic)) || '—'}${surplus.length ? ` · ${surplus.length} course/slot groups have more batches than needed` : ''}`, 'high');
    }
    if (w.waiting.length) {
      const ho = w.waiting.filter((x) => x.cause === 'handover').length;
      add('Waiting', ho >= w.waiting.length / 2 ? 'Modules handed to another trainer are not picked up' : 'Batches stall between modules — no class or syllabus update',
        `${w.waiting.length} batches · ${ho} stuck on a handover, ${w.waiting.length - ho} idle · trainers: ${list(top(w.waiting, (x) => x.trainerName)) || '—'}`, 'high');
    }
    if (w.underutilisation.length) {
      const tiny = w.underutilisation.filter((u) => u.enrolled < obj.minStudentsPerClass).length;
      add('Underutilisation', tiny ? 'Online batches were opened with too few admissions instead of joining an existing batch' : 'Enrolled students are not attending the online classes',
        `${w.underutilisation.length} batches · ${tiny} have fewer than ${obj.minStudentsPerClass} enrolled · ${round1(w.underutilisation.reduce((n, u) => n + u.hours, 0))} class hours spent`, 'medium');
    }
    if (w.rework.length) {
      const partial = w.rework.filter((r) => r.cause === 'partial' || r.cause === 'not_covered').length;
      add('Rework', partial ? 'Classes end before the planned topic is covered' : 'Students who miss a session need the module taught again',
        `${w.rework.reduce((n, r) => n + r.extraClasses, 0)} extra classes · ${partial} marked partly / not covered · batches: ${list(top(w.rework, (r) => r.batch)) || '—'}`, 'medium');
    }
    if (w.excessProcessing.total) {
      const big = [...w.excessProcessing.items].sort((a, b) => b.count - a.count)[0];
      add('Excess processing', big.key === 'attendance' ? 'Attendance is left for later instead of being saved at End Class'
        : big.key === 'reminders' ? 'Classes start late and need manual reminders'
          : big.key === 'manual_syllabus' ? 'Syllabus is ticked by hand instead of flowing from class attendance'
            : 'Leave / absence cover is arranged by hand each time',
      `${big.label}: ${big.count}${big.key === 'attendance' ? ` · trainers: ${list(top(w.excessProcessing.pendingAttendance, (x) => x.trainerName)) || '—'}` : ''}`, 'low');
    }
    const unc = w.schedulingConflicts.filter((c) => !c.coordinated);
    if (unc.length) {
      add('Scheduling conflicts', unc.some((c) => c.type === 'double_booked') ? 'Trainers are booked into overlapping classes' : 'Offline batches move online on the day without a recorded allocation',
        `${unc.length} uncoordinated · batches: ${list(top(unc, (c) => c.batch)) || '—'}`, 'high');
    }
    if (w.unusedTalent.length) {
      add('Unused talent', 'Experienced trainers carry full regular-class loads, leaving no time for demos, mock interviews or mentoring',
        `${w.unusedTalent.map((t) => `${t.trainerName} ${t.repetitiveShare}%`).join(', ')}`, 'medium');
    }
    if (under.length && over.length) {
      add('Capacity gap', 'Class load is uneven — some trainers are overloaded while others have free hours',
        `Over-loaded: ${over.map((t) => `${t.trainerName} ${t.utilisationPct}%`).join(', ')} · Under-loaded: ${under.map((t) => `${t.trainerName} ${t.utilisationPct}%`).join(', ')}`, 'high');
    }
    return { capacity, causes, overloaded: over, underloaded: under };
  }

  // ---- Improve: intelligent allocation & coordinated schedules -----------
  function improve(D, w, M, A, obj) {
    const out = [];
    const courseOk = (t, course) => {
      const c = norm(course); const tc = norm(t.course);
      if (!c) return true;
      if (!tc) return true; // no expertise recorded → don't exclude
      return ['amct', 'cpc', 'crc', 'cic', 'cpma', 'surgery', 'circc', 'ipdrg'].some((k) => c.includes(k) && tc.includes(k)) || tc.includes(c) || c.includes(tc);
    };
    const freeAt = (t, slot) => !slot || !t.slots.includes(norm(slot));
    const byLoad = [...M.trainers].sort((a, b) => (a.utilisationPct ?? 0) - (b.utilisationPct ?? 0));

    // 1. Merge parallel / small batches of the same course & slot
    for (const g of A.capacity.filter((c) => c.status === 'surplus')) {
      const sorted = [...g.batches].sort((a, b) => b.students - a.students);
      const keep = sorted[0];
      const merge = sorted.slice(1, g.batchCount - g.batchesNeeded + 1);
      if (!merge.length) continue;
      out.push({
        type: 'merge', priority: 'high', waste: 'Duplication',
        title: `Merge ${merge.length + 1} ${g.course} batches at ${g.slot}`,
        detail: `Move ${merge.map((m) => `${m.batch} (${m.students})`).join(', ')} into ${keep.batch} (${keep.students}). ${g.students} students fit in ${g.batchesNeeded} batch${g.batchesNeeded === 1 ? '' : 'es'}.`,
        impact: `Frees ${merge.length} trainer slot${merge.length === 1 ? '' : 's'} · ${merge.length * 2} class hours a day`,
        batches: [keep.batch, ...merge.map((m) => m.batch)], trainers: [...new Set([keep.trainerName, ...merge.map((m) => m.trainerName)])]
      });
    }
    // 2. Small online batches with no partner in the same slot → nearest same-course batch
    const surplusBatches = new Set(out.flatMap((o) => o.batches));
    for (const u of w.underutilisation.filter((x) => x.enrolled < obj.minStudentsPerClass && !surplusBatches.has(x.batch))) {
      const target = D.batches.filter((b) => b.status === 'Active' && b.mode === 'Online' && norm(b.course) === norm(u.course) && batchMatchKey(b.batchName) !== batchMatchKey(u.batch))
        .map((b) => ({ b, n: D.studentsIn(b.batchName) })).filter((x) => x.n + u.enrolled <= (x.b.maxStudents || DEFAULT_BATCH_CAPACITY))
        .sort((a, b) => b.n - a.n)[0];
      out.push({
        type: 'merge_small', priority: 'medium', waste: 'Underutilisation',
        title: `Move ${u.batch} (${u.enrolled} student${u.enrolled === 1 ? '' : 's'}) into a bigger batch`,
        detail: target ? `Join ${target.b.batchName} (${target.n} students, ${target.b.scheduledTime || 'time not set'}, ${target.b.trainerName}).` : `No same-course online batch has room — hold new admissions for ${u.batch} until it reaches ${obj.minStudentsPerClass}.`,
        impact: u.hours ? `Saves about ${u.hours} class hours in this period` : 'Avoids opening an under-filled class',
        batches: [u.batch, ...(target ? [target.b.batchName] : [])], trainers: [u.trainerName, ...(target ? [target.b.trainerName] : [])]
      });
    }
    // 3. Waiting batches → least-loaded trainer of the same course who is free at that slot
    for (const x of w.waiting) {
      const cand = byLoad.find((t) => t.trainerId !== x.trainerId && courseOk(t, x.course) && freeAt(t, x.scheduledTime) && t.loadBand !== 'over');
      out.push({
        type: 'reassign_module', priority: 'high', waste: 'Waiting',
        title: `Get ${x.batch} moving again — "${x.nextModule || 'next module'}"`,
        detail: cand
          ? `${cand.trainerName} (${cand.utilisationPct ?? 0}% loaded${cand.course ? `, ${cand.course}` : ''}) is free at ${x.scheduledTime || 'the batch time'} — hand the pending module to them via Module Handover.`
          : `${x.reason}. No same-course trainer is free at ${x.scheduledTime || 'that time'} — schedule an extra class with ${x.trainerName}.`,
        impact: `${x.students} students unblocked · ${x.pendingModules} module${x.pendingModules === 1 ? '' : 's'} pending`,
        batches: [x.batch], trainers: [x.trainerName, ...(cand ? [cand.trainerName] : [])]
      });
    }
    // 4. Rebalance overloaded → underloaded
    for (const o of A.overloaded) {
      const ob = D.batches.filter((b) => b.trainerId === o.trainerId && b.status === 'Active');
      let done = false;
      for (const b of ob) {
        const cand = A.underloaded.find((t) => courseOk(t, b.course) && freeAt(t, b.scheduledTime));
        if (!cand) continue;
        out.push({
          type: 'rebalance', priority: 'medium', waste: 'Capacity gap',
          title: `Move ${b.batchName} from ${o.trainerName} to ${cand.trainerName}`,
          detail: `${o.trainerName} is at ${o.utilisationPct}% of the hours target, ${cand.trainerName} at ${cand.utilisationPct}%. ${cand.trainerName} is free at ${b.scheduledTime || 'the batch time'}.`,
          impact: 'Evens out class load across the team', batches: [b.batchName], trainers: [o.trainerName, cand.trainerName]
        });
        done = true; break;
      }
      if (!done) {
        out.push({ type: 'rebalance', priority: 'low', waste: 'Capacity gap', title: `${o.trainerName} is over-loaded (${o.utilisationPct}%)`, detail: 'No under-loaded trainer of the same course is free at their batch times — consider adding a trainer for this course.', impact: 'Prevents burnout and late starts', batches: [], trainers: [o.trainerName] });
      }
    }
    // 5. Coordinated schedule for offline → online switches
    const unc = w.schedulingConflicts.filter((c) => !c.coordinated);
    const byBatch = new Map(); unc.forEach((c) => byBatch.set(c.batch, [...(byBatch.get(c.batch) || []), c]));
    for (const [batch, list] of byBatch) {
      const dbl = list[0].type === 'double_booked';
      out.push({
        type: dbl ? 'fix_double_booking' : 'coordinate_switch', priority: dbl ? 'high' : 'medium', waste: 'Scheduling conflicts',
        title: dbl ? `Fix the double booking: ${batch}` : `Coordinate online switches for ${batch} (${list.length}×)`,
        detail: dbl ? `${list[0].ranBy} ran two classes at the same time — move one batch to another slot or trainer.`
          : `Record a cover allocation (Leave → transfer batches) or fix a regular online day for ${batch} instead of switching on the day.`,
        impact: `${list.length} uncoordinated switch${list.length === 1 ? '' : 'es'} removed`, batches: [batch], trainers: [...new Set(list.map((c) => c.ranBy))]
      });
    }
    // 6. Rework → recordings + revision instead of a full repeat
    const rw = w.rework.filter((r) => r.extraClasses > 0);
    if (rw.length) {
      out.push({
        type: 'reduce_rework', priority: 'low', waste: 'Rework',
        title: `Replace ${rw.reduce((n, r) => n + r.extraClasses, 0)} repeat classes with recordings + revision`,
        detail: 'Share the class recording with students who missed it and run one short Revision session per batch, instead of re-teaching the full module.',
        impact: `About ${rw.reduce((n, r) => n + r.extraClasses, 0) * 2} class hours saved`, batches: [...new Set(rw.map((r) => r.batch))].slice(0, 8), trainers: [...new Set(rw.flatMap((r) => r.trainers))].slice(0, 8)
      });
    }
    // 7. Unused talent → demos, mock interviews, mentoring
    for (const t of w.unusedTalent) {
      const swap = A.underloaded.find((u) => u.trainerId !== t.trainerId);
      out.push({
        type: 'use_talent', priority: 'medium', waste: 'Unused talent',
        title: `Give ${t.trainerName} demos, mock interviews and mentoring`,
        detail: `${t.repetitiveShare}% of ${t.trainerName}'s time is regular classes.${swap ? ` Shift one batch to ${swap.trainerName} (${swap.utilisationPct}% loaded)` : ' Shift one batch to a less-loaded trainer'} and route demos / cross-trainer mock interviews to ${t.trainerName}.`,
        impact: 'Better demo conversion and interview readiness', batches: [], trainers: [t.trainerName, ...(swap ? [swap.trainerName] : [])]
      });
    }
    // 8. Excess processing
    const pa = w.excessProcessing.pendingAttendance.length;
    if (pa) out.push({ type: 'automate', priority: 'low', waste: 'Excess processing', title: `Save attendance at End Class (${pa} pending)`, detail: 'Trainers should confirm attendance in the End Class review — it also ticks the syllabus automatically, so no manual follow-up is needed.', impact: `${pa} follow-ups removed`, batches: [], trainers: [...new Set(w.excessProcessing.pendingAttendance.map((x) => x.trainerName))] });
    const rank = { high: 0, medium: 1, low: 2 };
    return out.sort((a, b) => rank[a.priority] - rank[b.priority]);
  }

  // ---- Control: weekly trend vs objectives -------------------------------
  function control(D, to, obj, hoursTarget, today) {
    const weeks = [];
    for (let i = CONTROL_WEEKS - 1; i >= 0; i -= 1) {
      const wTo = shiftYmd(to, -7 * i);
      const wFrom = shiftYmd(wTo, -6);
      const w = detectWastes(D, wFrom, wTo, obj, today);
      const ended = w._sessions.filter((s) => s.endedAt);
      const onl = w._sessions.filter((s) => D.batchOf(s.batch)?.mode !== 'Classroom').map((s) => new Set((s.joins || []).map((j) => j.studentId)).size);
      const target = hoursTarget * (7 / 30);
      const hrs = w._load.reduce((n, t) => n + t.classHours, 0);
      weeks.push({
        from: wFrom, to: wTo,
        duplication: w.duplication.length,
        smallClassHours: round1(w.underutilisation.reduce((n, u) => n + u.hours, 0)),
        rework: w.rework.reduce((n, r) => n + r.extraClasses, 0),
        uncoordinated: w.schedulingConflicts.filter((c) => !c.coordinated).length,
        attendanceSavedPct: pct(ended.filter((s) => s.attendanceSaved).length, ended.length),
        avgStudentsPerClass: onl.length ? round1(onl.reduce((a, b) => a + b, 0) / onl.length) : null,
        utilisationPct: w._load.length ? Math.round((hrs / (target * w._load.length)) * 100) : null,
        classes: w._sessions.length
      });
    }
    const metrics = [
      { key: 'duplication', label: 'Duplicate classes / week', objective: obj.maxDuplicatePerWeek, better: 'lower' },
      { key: 'uncoordinated', label: 'Uncoordinated switches / week', objective: obj.maxUncoordinatedPerWeek, better: 'lower' },
      { key: 'rework', label: 'Repeated classes / week', objective: obj.maxReworkPerWeek, better: 'lower' },
      { key: 'attendanceSavedPct', label: 'Attendance saved %', objective: obj.attendanceSavedPct, better: 'higher', unit: '%' },
      { key: 'avgStudentsPerClass', label: 'Avg students per online class', objective: obj.minStudentsPerClass, better: 'higher' },
      { key: 'utilisationPct', label: 'Trainer utilisation %', objective: obj.utilisationPct, better: 'higher', unit: '%' },
      { key: 'smallClassHours', label: `Hours in classes under ${obj.minStudentsPerClass} students`, objective: 0, better: 'lower' }
    ].map((m) => {
      const vals = weeks.map((x) => x[m.key]);
      const cur = vals[vals.length - 1]; const prev = vals[vals.length - 2];
      const meets = (v) => (v === null || v === undefined ? null : m.better === 'lower' ? v <= m.objective : v >= m.objective);
      return {
        ...m, values: vals, current: cur, previous: prev, meets: meets(cur),
        trend: cur === null || prev === null || cur === undefined || prev === undefined || cur === prev ? 'flat' : (m.better === 'lower' ? cur < prev : cur > prev) ? 'better' : 'worse',
        weeksMet: vals.filter((v) => meets(v) === true).length
      };
    });
    return { weeks, metrics };
  }

  function cleanObjectives(body, prev) {
    const out = { ...DEFAULT_OBJECTIVES, ...prev };
    for (const [k, [lo, hi]] of Object.entries(OBJ_LIMITS)) {
      if (body[k] === undefined || body[k] === '') continue;
      const n = Number(body[k]);
      if (!Number.isFinite(n)) throw Object.assign(new Error(`${k} must be a number`), { status: 400 });
      out[k] = Math.min(hi, Math.max(lo, Math.round(n)));
    }
    if (Array.isArray(body.academicObjectives)) {
      out.academicObjectives = body.academicObjectives.map((s) => String(s || '').trim().slice(0, 200)).filter(Boolean).slice(0, 15);
    }
    if (out.utilisationLowPct >= out.utilisationHighPct) throw Object.assign(new Error('Under-loaded % must be lower than over-loaded %'), { status: 400 });
    delete out._updatedBy; delete out._updatedAt;
    return out;
  }

  const range = (req) => {
    const today = istYmd();
    const to = isYmd(req.query.to) ? req.query.to : today;
    const from = isYmd(req.query.from) ? req.query.from : shiftYmd(to, -29);
    if (from > to) throw Object.assign(new Error('From date must be before To date'), { status: 400 });
    if (daysBetween(from, to) > 92) throw Object.assign(new Error('Pick a range of 3 months or less'), { status: 400 });
    return { today, from, to };
  };

  // ---- Routes ------------------------------------------------------------
  router.get('/trainer/dmaic', async (req, res) => {
    try {
      const { today, from, to } = range(req);
      const obj = await loadObjectives();
      const hoursTarget = Number(await loadHoursTarget()) || 90;
      const spanFrom = [from, shiftYmd(to, -7 * CONTROL_WEEKS + 1)].sort()[0];
      const D = await loadData(req, from, to, spanFrom);
      const w = detectWastes(D, from, to, obj, today);
      const summary = summaryOf(w, obj);
      const M = measure(D, w, from, to, obj, hoursTarget);
      const A = analyse(D, w, M, obj);
      const improvements = improve(D, w, M, A, obj);
      const C = control(D, to, obj, hoursTarget, today);
      const problems = summary.filter((s) => s.count > 0).map((s) => ({ waste: s.label, key: s.key, statement: s.impact }));
      res.json({
        from, to, role: D.scope.role, trainers: D.trainersOut, canEditObjectives: Boolean(canEditObjectives(req)),
        define: { objectives: obj, problems },
        measure: M,
        analyse: { summary, wastes: publicWastes(w), capacity: A.capacity, rootCauses: A.causes },
        improve: { suggestions: improvements },
        control: C
      });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.put('/trainer/dmaic/objectives', async (req, res) => {
    try {
      if (!canEditObjectives(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Trainer Managers can change the objectives.' });
      const prev = await loadObjectives();
      const value = cleanObjectives(req.body || {}, prev);
      const by = String(req.user?.name || req.user?.email || '');
      await AppSetting.findOneAndUpdate({ key: OBJECTIVES_KEY }, { $set: { key: OBJECTIVES_KEY, value, updatedBy: by } }, { upsert: true, new: true });
      res.json({ success: true, objectives: { ...value, _updatedBy: by, _updatedAt: new Date() } });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  // Older screens: the 7 wastes only
  router.get('/trainer/operational-waste', async (req, res) => {
    try {
      const { today, from, to } = range(req);
      const obj = await loadObjectives();
      const D = await loadData(req, from, to, from);
      const w = detectWastes(D, from, to, obj, today);
      res.json({ from, to, role: D.scope.role, trainers: D.trainersOut, rules: { smallBatch: obj.minStudentsPerClass, waitDays: obj.maxWaitingDays, repetitiveShare: obj.repetitiveSharePct / 100 }, summary: summaryOf(w, obj), wastes: publicWastes(w) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
}
