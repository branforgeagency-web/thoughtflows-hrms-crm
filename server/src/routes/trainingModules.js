import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import Student from '../models/Student.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassAttendance from '../models/ClassAttendance.js';
import TestAttempt from '../models/TestAttempt.js';
import TrainerAssessment from '../models/TrainerAssessment.js';
import ClassFeedback from '../models/ClassFeedback.js';
import Demo from '../models/Demo.js';
import RecoveryPlan from '../models/RecoveryPlan.js';
import TopicClassPlan from '../models/TopicClassPlan.js';
import { parseSlot, runsOn } from './topicAllocation.js';

// ============================================================================
// TRAINING DEPARTMENT — 12 ESSENTIAL MODULES (new data endpoints)
//   GET /training/modules/summary        live counts for the 12-module home
//   GET /training/trainer-master         expertise, languages, availability
//   GET /training/student-master         joining date + learning status
//   GET /training/student-attendance     actual student participation
//   GET /training/mastery-lab            practice & assessment progress
//   GET /training/academic-analytics     quality & learning outcomes
//   GET /training/demo-regions           demos & conversion by branch
// Scope: Head of Trainer → all · Manager / TL → their team · trainer → own data
// ============================================================================

const IST = 330;
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const istNowMin = () => { const x = new Date(Date.now() + IST * 60000); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const shiftYmd = (ymd, days) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + days * 864e5).toISOString().slice(0, 10);
const atStart = (ymd) => new Date(`${ymd}T00:00:00+05:30`);
const atEnd = (ymd) => new Date(atStart(ymd).getTime() + 864e5);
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
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const avg = (arr) => { const v = arr.filter((x) => typeof x === 'number' && Number.isFinite(x)); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
const fmtClock = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const phone10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const rxEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DEMO_DONE = /complet|attend|conduct|convert|done|joined/i;
const DEMO_MISSED = /miss|cancel|no.?show|absent/i;
const PRESENT = new Set(['present', 'late']);
const range = (req, days = 30) => {
  const to = isYmd(req.query.to) ? req.query.to : istYmd();
  const from = isYmd(req.query.from) ? req.query.from : shiftYmd(to, -(days - 1));
  if (from > to) throw Object.assign(new Error('From date must be before To date'), { status: 400 });
  return { from, to };
};
const joinedOn = (s) => {
  const d = s.registeredAt || s.admissionDate || s.createdAt;
  return d ? istYmd(d) : (isYmd(s.batchDate) ? s.batchDate : '');
};

// Learning status from the student's own record
function learningStatus(s) {
  const syl = typeof s.syllabusProgressPct === 'number' ? s.syllabusProgressPct : null;
  const att = typeof s.attendancePct === 'number' ? s.attendancePct : null;
  const asm = typeof s.assessmentScore === 'number' ? s.assessmentScore : (typeof s.trainerApprovalVerification?.assessmentAverage === 'number' ? s.trainerApprovalVerification.assessmentAverage : null);
  if (/placed/i.test(s.placementStatus || '') || s.statusGroup === 'placed') return 'Placed';
  if (s.certified === true || (/certified/i.test(String(s.certified || '')) && !/non[\s-]?certified/i.test(String(s.certified || ''))) || /^(certified|cleared|passed)/i.test(s.examStatus || '')) return 'Certified';
  if (s.syllabusCompleted || s.courseCompletionStatus === 'approved' || s.courseCompletionStatus === 'completed' || (syl !== null && syl >= 100)) return 'Course completed';
  if (s.statusGroup === 'on_hold' || (s.breakStatus && !/none|ended|completed/i.test(s.breakStatus))) return 'On break';
  if (!syl && !att && asm === null) return 'Not started';
  if ((asm !== null && asm < 60) || (att !== null && att < 60)) return 'Weak';
  if ((att !== null && att < 75) || (asm !== null && asm < 70)) return 'Needs attention';
  return 'On track';
}
const STATUS_ORDER = ['Weak', 'Needs attention', 'Not started', 'On break', 'On track', 'Course completed', 'Certified', 'Placed'];

export function registerTrainingModuleRoutes(router, { trainerScope, batchMatchKey, isTrainerLeader }) {
  // ---- Scope helpers ------------------------------------------------------
  async function scopeOf(req) {
    const scope = await trainerScope(req);
    let list = scope.list || [];
    const pick = String(req.query.trainerId || '').trim();
    if (pick && pick !== 'all') list = list.filter((t) => t.trainerId === pick);
    const ids = new Set(list.map((t) => t.trainerId).filter(Boolean));
    const names = new Set(list.map((t) => normName(t.trainerName)).filter(Boolean));
    const all = scope.role === 'head' && !(pick && pick !== 'all');
    const inScope = (id, name) => all || (id && ids.has(id)) || (name && names.has(normName(name)));
    const idList = [...ids];
    const nameRx = [...names].map((n) => new RegExp(`^\\s*${rxEsc(n).replace(/ /g, '\\s+')}\\s*$`, 'i'));
    const byTrainer = (idField = 'trainerId', nameField = 'trainerName') => (all ? {} : { $or: [{ [idField]: { $in: idList } }, { [nameField]: { $in: nameRx } }] });
    const trainersOut = (scope.list || []).map((t) => ({ trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '' }))
      .sort((a, b) => String(a.trainerName).localeCompare(String(b.trainerName)));
    return { role: scope.role, list, ids, idList, inScope, all, byTrainer, trainersOut };
  }
  const studentQuery = (S) => (S.all ? { $or: [{ trainerId: { $nin: ['', null] } }, { batchName: { $nin: ['', null] } }] } : S.byTrainer());
  const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });

  // ---- 12-module home: live counts --------------------------------------
  router.get('/training/modules/summary', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const today = istYmd();
      const from30 = shiftYmd(today, -29);
      const monthStart = `${today.slice(0, 7)}-01`;
      const [trainers, batches, students, att, tests, fb, demos, recovery, plans, sessions] = await Promise.all([
        Trainer.find({ active: { $ne: false }, ...(S.all ? {} : { trainerId: { $in: S.idList } }) }).select('trainerId leaves').lean(),
        Batch.find({ status: { $in: ['Active', 'Forming'] }, ...S.byTrainer() }).select('batchName course mode scheduledTime days status trainerId').lean(),
        Student.find(studentQuery(S)).select('studentId syllabusProgressPct attendancePct assessmentScore placementStatus statusGroup certified examStatus syllabusCompleted courseCompletionStatus breakStatus').lean(),
        ClassAttendance.find({ date: { $gte: from30, $lte: today }, ...S.byTrainer() }).select('records').lean(),
        Promise.resolve(0),
        ClassFeedback.find({ createdAt: { $gte: atStart(from30) }, ...S.byTrainer() }).select('rating').lean(),
        Demo.find({ preferredDate: { $gte: monthStart, $lte: today }, ...S.byTrainer('trainerId', 'trainer') }).select('status').lean(),
        RecoveryPlan.countDocuments({ status: 'active', ...(S.all ? {} : { trainerId: { $in: S.idList } }) }),
        TopicClassPlan.countDocuments({ date: { $gte: today }, status: { $in: ['planned', 'live'] }, ...(S.all ? {} : { $or: [{ trainerId: { $in: S.idList } }, { 'batches.trainerId': { $in: S.idList } }] }) }),
        LiveClassSession.find({ startedAt: { $gte: atStart(monthStart) }, ...S.byTrainer() }).select('startedAt endedAt').lean()
      ]);
      const testCount = await TestAttempt.countDocuments({ status: 'submitted', submittedAt: { $gte: atStart(from30) }, ...(S.all ? {} : { studentId: { $in: students.map((x) => x.studentId).filter(Boolean) } }) });
      const onLeave = trainers.filter((t) => (t.leaves || []).some((l) => l.status === 'approved' && l.from <= today && today <= (l.to || l.from))).length;
      const runningToday = batches.filter((b) => b.status === 'Active' && runsOn(b.days, today) && parseSlot(b.scheduledTime)).length;
      const slotGroups = new Map();
      batches.filter((b) => b.status === 'Active').forEach((b) => { const k = `${norm(b.course)}|${b.mode}|${norm(b.scheduledTime)}`; slotGroups.set(k, (slotGroups.get(k) || 0) + 1); });
      let marked = 0, present = 0;
      att.forEach((a) => Object.values(a.records || {}).forEach((v) => { marked += 1; if (PRESENT.has(String(v).toLowerCase())) present += 1; }));
      const statuses = students.map(learningStatus);
      const hours = sessions.reduce((n, s) => n + Math.max(0, (new Date(s.endedAt || Date.now()) - new Date(s.startedAt)) / 36e5), 0);
      const days = Number(today.slice(8, 10));
      const target = trainers.length * 90 * (days / 30);
      const done = demos.filter((d) => DEMO_DONE.test(d.status || '')).length;
      res.json({
        role: S.role,
        tiles: {
          trainer_master: { value: trainers.length - onLeave, label: `of ${trainers.length} trainers available today`, alert: onLeave ? `${onLeave} on leave` : '' },
          academic_calendar: { value: runningToday + plans, label: 'classes scheduled today', alert: plans ? `${plans} combined topic classes upcoming` : '' },
          syllabus_tracker: { value: `${avg(students.map((s) => s.syllabusProgressPct)) ?? 0}%`, label: 'average student syllabus completion' },
          student_master: { value: students.length, label: 'students', alert: statuses.filter((s) => s === 'Weak').length ? `${statuses.filter((s) => s === 'Weak').length} weak` : '' },
          batch_management: { value: batches.filter((b) => b.status === 'Active').length, label: 'active batches', alert: [...slotGroups.values()].filter((n) => n > 1).length ? `${[...slotGroups.values()].filter((n) => n > 1).length} slots can be consolidated` : '' },
          smart_allocation: { value: plans, label: 'combined topic classes planned' },
          trainer_utilisation: { value: target ? `${Math.round((hours / target) * 100)}%` : '—', label: `online class hours vs target this month (${Math.round(hours)} h)` },
          attendance: { value: marked ? `${pct(present, marked)}%` : '—', label: 'student attendance, last 30 days' },
          mastery_lab: { value: testCount, label: 'test attempts, last 30 days' },
          pending_syllabus: { value: recovery, label: 'active recovery plans' },
          demo_management: { value: demos.length, label: 'demos this month', alert: demos.length ? `${pct(done, demos.length)}% conducted` : '' },
          academic_analytics: { value: fb.length ? `${avg(fb.map((f) => f.rating))}★` : '—', label: `class rating, last 30 days (${fb.length})` }
        }
      });
    } catch (e) { fail(res, e); }
  });

  // ---- Trainer Master ---------------------------------------------------
  router.get('/training/trainer-master', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const date = isYmd(req.query.date) ? req.query.date : istYmd();
      const trainers = await Trainer.find({ active: { $ne: false }, ...(S.all ? {} : { trainerId: { $in: S.idList } }) })
        .select('trainerId trainerName branchName role expertCourse specialization courseKey languages skills certifications experienceLevel isExperienced shift shiftStartMin shiftEndMin workingDays leaves demoTrainer demoAvailable maxSessionsPerDay zoneLabel teamLeadName managerName')
        .lean();
      const ids = trainers.map((t) => t.trainerId);
      const [batches, plans, demos] = await Promise.all([
        Batch.find({ status: 'Active', trainerId: { $in: ids } }).select('batchName course mode branch scheduledTime days trainerId').lean(),
        TopicClassPlan.find({ date, trainerId: { $in: ids }, status: { $in: ['planned', 'live'] } }).select('trainerId topic startMin endMin').lean(),
        Demo.find({ preferredDate: date, trainerId: { $in: ids }, status: { $not: DEMO_MISSED } }).select('trainerId timeSlot time candidateName').lean()
      ]);
      const counts = new Map();
      if (batches.length) {
        const rows = await Student.aggregate([{ $match: { batchName: { $in: batches.map((b) => b.batchName) } } }, { $group: { _id: '$batchName', n: { $sum: 1 } } }]);
        rows.forEach((r) => counts.set(batchMatchKey(r._id), r.n));
      }
      const nowMin = istNowMin();
      const isToday = date === istYmd();
      const rows = trainers.map((t) => {
        const leave = (t.leaves || []).find((l) => l.status !== 'rejected' && l.from && l.from <= date && date <= (l.to || l.from));
        const mine = batches.filter((b) => b.trainerId === t.trainerId);
        const busy = [
          ...mine.filter((b) => runsOn(b.days, date)).map((b) => ({ ...parseSlot(b.scheduledTime), what: b.batchName })).filter((x) => Number.isFinite(x.startMin)),
          ...plans.filter((p) => p.trainerId === t.trainerId).map((p) => ({ startMin: p.startMin, endMin: p.endMin, what: `Topic class: ${p.topic}` })),
          ...demos.filter((d) => d.trainerId === t.trainerId).map((d) => { const s = parseSlot(d.timeSlot || d.time); return s ? { startMin: s.startMin, endMin: Math.min(s.endMin, s.startMin + 60), what: `Demo: ${d.candidateName}` } : null; }).filter(Boolean)
        ].sort((a, b) => a.startMin - b.startMin);
        const shiftStart = Number.isFinite(t.shiftStartMin) && t.shiftStartMin > 0 ? t.shiftStartMin : (parseSlot(t.shift)?.startMin ?? 9 * 60);
        const shiftEnd = Number.isFinite(t.shiftEndMin) && t.shiftEndMin > shiftStart ? t.shiftEndMin : (parseSlot(t.shift)?.endMin ?? 18 * 60);
        const free = [];
        let cur = shiftStart;
        for (const b of busy) { if (b.startMin > cur) free.push([cur, Math.min(b.startMin, shiftEnd)]); cur = Math.max(cur, b.endMin); }
        if (cur < shiftEnd) free.push([cur, shiftEnd]);
        const freeSlots = leave && leave.status === 'approved' ? [] : free.filter(([a, b]) => b - a >= 30);
        const busyNow = isToday && busy.find((b) => b.startMin <= nowMin && nowMin < b.endMin);
        const status = leave ? (leave.status === 'pending' ? 'Leave requested' : (leave.leaveType || 'On leave')) : !runsOn(t.workingDays, date) && t.workingDays ? 'Week off' : busyNow ? 'In class' : 'Available';
        return {
          trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '', role: t.role || 'Trainer',
          expertise: [t.expertCourse, t.specialization].filter(Boolean).join(' · '), skills: (t.skills || []).map((s) => (s.level ? `${s.name} (${s.level})` : s.name)).filter(Boolean),
          certifications: t.certifications || [], experience: t.experienceLevel || (t.isExperienced ? 'Experienced' : ''),
          languages: t.languages?.length ? t.languages : ['Tamil', 'English'], demoTrainer: Boolean(t.demoTrainer), demoAvailable: t.demoAvailable,
          shift: t.shift || `${fmtClock(shiftStart)} – ${fmtClock(shiftEnd)}`, workingDays: t.workingDays || '', team: [t.teamLeadName, t.managerName].filter(Boolean).join(' / '),
          status, nowDoing: busyNow?.what || '', activeBatches: mine.length, students: mine.reduce((n, b) => n + (counts.get(batchMatchKey(b.batchName)) || 0), 0),
          schedule: busy.map((b) => ({ time: `${fmtClock(b.startMin)} – ${fmtClock(b.endMin)}`, what: b.what })),
          freeSlots: freeSlots.map(([a, b]) => `${fmtClock(a)} – ${fmtClock(b)}`), freeMinutes: freeSlots.reduce((n, [a, b]) => n + (b - a), 0)
        };
      }).sort((a, b) => a.trainerName.localeCompare(b.trainerName));
      const langs = [...new Set(rows.flatMap((r) => r.languages))].sort();
      res.json({
        date, role: S.role, trainers: rows, languages: langs,
        totals: { trainers: rows.length, available: rows.filter((r) => r.status === 'Available').length, inClass: rows.filter((r) => r.status === 'In class').length, away: rows.filter((r) => !['Available', 'In class'].includes(r.status)).length }
      });
    } catch (e) { fail(res, e); }
  });

  // ---- Student Master ---------------------------------------------------
  router.get('/training/student-master', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const q = { ...studentQuery(S) };
      const and = [];
      const search = String(req.query.search || '').trim();
      if (search) { const rx = new RegExp(rxEsc(search), 'i'); and.push({ $or: [{ name: rx }, { studentId: rx }, { phone: rx }, { batchName: rx }] }); }
      if (req.query.branch && req.query.branch !== 'all') and.push({ branch: new RegExp(rxEsc(String(req.query.branch)), 'i') });
      if (req.query.course && req.query.course !== 'all') and.push({ course: new RegExp(rxEsc(String(req.query.course)), 'i') });
      if (req.query.mode && req.query.mode !== 'all') and.push({ mode: String(req.query.mode) });
      if (and.length) q.$and = and;
      const docs = await Student.find(q)
        .select('studentId name phone course mode branch batchName trainerName trainerId registeredAt admissionDate createdAt batchDate syllabusProgressPct attendancePct assessmentScore mockScore placementStatus statusGroup certified examStatus syllabusCompleted courseCompletionStatus breakStatus modulesCompletedCount readinessScore trainerApprovalVerification.assessmentAverage')
        .sort({ registeredAt: -1, createdAt: -1 }).limit(5000).lean();
      let rows = docs.map((s) => ({
        studentId: s.studentId || String(s._id), name: s.name, course: s.course, mode: s.mode, branch: s.branch || '', batch: s.batchName || '',
        trainerName: s.trainerName || '', joinedOn: joinedOn(s),
        syllabusPct: typeof s.syllabusProgressPct === 'number' ? Math.round(s.syllabusProgressPct) : null,
        attendancePct: typeof s.attendancePct === 'number' ? Math.round(s.attendancePct) : null,
        assessment: typeof s.assessmentScore === 'number' ? Math.round(s.assessmentScore) : null,
        mockScore: typeof s.mockScore === 'number' ? s.mockScore : null, readiness: typeof s.readinessScore === 'number' ? s.readinessScore : null,
        status: learningStatus(s)
      }));
      const byStatus = Object.fromEntries(STATUS_ORDER.map((k) => [k, rows.filter((r) => r.status === k).length]));
      const st = String(req.query.status || 'all');
      if (st !== 'all') rows = rows.filter((r) => r.status === st);
      const joinedFrom = isYmd(req.query.joinedFrom) ? req.query.joinedFrom : '';
      if (joinedFrom) rows = rows.filter((r) => r.joinedOn && r.joinedOn >= joinedFrom);
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(200, Math.max(10, parseInt(req.query.limit, 10) || 50));
      res.json({
        role: S.role, total: rows.length, page, limit, byStatus, statuses: STATUS_ORDER,
        branches: [...new Set(docs.map((d) => d.branch).filter(Boolean))].sort(),
        courses: [...new Set(docs.map((d) => d.course).filter(Boolean))].sort(),
        students: rows.slice((page - 1) * limit, page * limit)
      });
    } catch (e) { fail(res, e); }
  });

  // ---- Attendance (actual student participation) -------------------------
  router.get('/training/student-attendance', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const { from, to } = range(req);
      const [att, sessions] = await Promise.all([
        ClassAttendance.find({ date: { $gte: from, $lte: to }, ...S.byTrainer() }).select('trainerId trainerName batch date topic records').lean(),
        LiveClassSession.find({ startedAt: { $gte: atStart(from), $lt: atEnd(to) }, ...S.byTrainer() }).select('batch combinedBatches startedAt joins trainerName').lean()
      ]);
      const batchRows = new Map();
      const studentRows = new Map();
      const daily = new Map();
      for (const a of att) {
        const recs = a.records || {};
        const b = batchRows.get(a.batch) || { batch: a.batch, trainerName: a.trainerName, classes: 0, marked: 0, present: 0, late: 0, absent: 0 };
        b.classes += 1;
        const d = daily.get(a.date) || { date: a.date, marked: 0, attended: 0 };
        for (const [sid, v] of Object.entries(recs)) {
          const k = String(v).toLowerCase();
          b.marked += 1; d.marked += 1;
          if (k === 'present') b.present += 1; else if (k === 'late') b.late += 1; else b.absent += 1;
          if (PRESENT.has(k)) d.attended += 1;
          const s = studentRows.get(sid) || { studentId: sid, batch: a.batch, classes: 0, present: 0, late: 0, absent: 0, lastAttended: '' };
          s.classes += 1;
          if (k === 'present') s.present += 1; else if (k === 'late') s.late += 1; else s.absent += 1;
          if (PRESENT.has(k) && a.date > s.lastAttended) s.lastAttended = a.date;
          studentRows.set(sid, s);
        }
        batchRows.set(a.batch, b); daily.set(a.date, d);
      }
      // Online minutes from the live classroom join log
      const onlineMin = new Map();
      for (const s of sessions) for (const j of s.joins || []) onlineMin.set(j.studentId, (onlineMin.get(j.studentId) || 0) + (j.durationMinutes || 0));
      const ids = [...studentRows.keys()];
      const names = ids.length ? await Student.find({ studentId: { $in: ids } }).select('studentId name branch mode').lean() : [];
      const nameOf = new Map(names.map((n) => [n.studentId, n]));
      const students = [...studentRows.values()].map((s) => ({
        ...s, name: nameOf.get(s.studentId)?.name || s.studentId, branch: nameOf.get(s.studentId)?.branch || '', mode: nameOf.get(s.studentId)?.mode || '',
        pct: pct(s.present + s.late, s.classes), onlineMinutes: onlineMin.get(s.studentId) || 0
      })).sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
      const batches = [...batchRows.values()].map((b) => ({ ...b, pct: pct(b.present + b.late, b.marked) })).sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
      const marked = batches.reduce((n, b) => n + b.marked, 0);
      const attended = batches.reduce((n, b) => n + b.present + b.late, 0);
      res.json({
        from, to, role: S.role,
        totals: {
          classes: att.length, onlineSessions: sessions.length, marked, attendancePct: pct(attended, marked),
          presentPct: pct(batches.reduce((n, b) => n + b.present, 0), marked), latePct: pct(batches.reduce((n, b) => n + b.late, 0), marked),
          lowStudents: students.filter((s) => (s.pct ?? 0) < 75).length
        },
        daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ ...d, pct: pct(d.attended, d.marked) })),
        batches, students: students.slice(0, 500)
      });
    } catch (e) { fail(res, e); }
  });

  // ---- TF Mastery Lab (practice & assessment progress) --------------------
  router.get('/training/mastery-lab', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const { from, to } = range(req, 90);
      const scopeStudents = await Student.find(studentQuery(S)).select('studentId name batchName branch course mockScore practiceStats').lean();
      const sids = scopeStudents.map((s) => s.studentId).filter(Boolean);
      const attempts = sids.length ? await TestAttempt.find({ studentId: { $in: sids }, status: 'submitted', submittedAt: { $gte: atStart(from), $lt: atEnd(to) } })
        .select('assessmentId studentId batch score totalMarks submittedAt').lean() : [];
      const aIds = [...new Set(attempts.map((a) => String(a.assessmentId)).filter(Boolean))];
      const tests = aIds.length ? await TrainerAssessment.find({ _id: { $in: aIds } }).select('name level passMark totalMarks mode seriesId topic').lean() : [];
      const tById = new Map(tests.map((t) => [String(t._id), t]));
      const per = new Map();
      for (const a of attempts) {
        const t = tById.get(String(a.assessmentId));
        const total = a.totalMarks || t?.totalMarks || 0;
        const p = total ? Math.round(((a.score || 0) / total) * 100) : null;
        const passMark = t?.passMark ? (t.passMark <= 100 && total > 100 ? t.passMark : pct(t.passMark, total)) : 60;
        const r = per.get(a.studentId) || { attempts: 0, scores: [], passed: 0, best: null, last: '', levels: new Set(), passedLevels: new Set() };
        r.attempts += 1;
        if (p !== null) { r.scores.push(p); r.best = Math.max(r.best ?? 0, p); if (p >= passMark) { r.passed += 1; if (t?.level) r.passedLevels.add(Number(t.level)); } }
        if (t?.level) r.levels.add(Number(t.level));
        const d = istYmd(a.submittedAt); if (d > r.last) r.last = d;
        per.set(a.studentId, r);
      }
      const students = scopeStudents.map((s) => {
        const r = per.get(s.studentId);
        const maxPassed = r && r.passedLevels.size ? Math.max(...r.passedLevels) : 0;
        return {
          studentId: s.studentId, name: s.name, batch: s.batchName || '', branch: s.branch || '',
          attempts: r?.attempts || 0, avgPct: r ? avg(r.scores) : null, best: r?.best ?? null, passRate: r ? pct(r.passed, r.attempts) : null,
          level: maxPassed >= 3 ? 'All levels cleared' : `Level ${maxPassed + 1}`, lastAttempt: r?.last || '',
          mockScore: typeof s.mockScore === 'number' ? s.mockScore : null,
          practice: s.practiceStats && typeof s.practiceStats === 'object' ? (s.practiceStats.attempted ?? s.practiceStats.total ?? null) : null
        };
      });
      const active = students.filter((s) => s.attempts);
      const batchMap = new Map();
      for (const s of students) {
        const b = batchMap.get(s.batch || '—') || { batch: s.batch || '—', students: 0, active: 0, scores: [], pass: [] };
        b.students += 1; if (s.attempts) { b.active += 1; if (s.avgPct !== null) b.scores.push(s.avgPct); if (s.passRate !== null) b.pass.push(s.passRate); }
        batchMap.set(b.batch, b);
      }
      const levels = { 'Level 1': 0, 'Level 2': 0, 'Level 3': 0, 'All levels cleared': 0 };
      active.forEach((s) => { levels[s.level] = (levels[s.level] || 0) + 1; });
      res.json({
        from, to, role: S.role,
        totals: { students: students.length, practising: active.length, attempts: attempts.length, avgPct: avg(active.map((s) => s.avgPct)), passRate: avg(active.map((s) => s.passRate)), notStarted: students.length - active.length },
        levels,
        batches: [...batchMap.values()].map((b) => ({ batch: b.batch, students: b.students, active: b.active, avgPct: avg(b.scores), passRate: avg(b.pass), participation: pct(b.active, b.students) })).sort((a, b) => (a.avgPct ?? 0) - (b.avgPct ?? 0)),
        students: students.sort((a, b) => (b.attempts ? 1 : 0) - (a.attempts ? 1 : 0) || (a.avgPct ?? 101) - (b.avgPct ?? 101)).slice(0, 500)
      });
    } catch (e) { fail(res, e); }
  });

  // ---- Academic Analytics (quality & learning outcomes) -------------------
  router.get('/training/academic-analytics', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const months = Math.min(12, Math.max(3, parseInt(req.query.months, 10) || 6));
      const today = istYmd();
      const startMonth = (() => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - (months - 1)); return d.toISOString().slice(0, 10); })();
      const [fb, att, students] = await Promise.all([
        ClassFeedback.find({ createdAt: { $gte: atStart(startMonth) }, ...S.byTrainer() }).select('trainerId trainerName rating createdAt').lean(),
        ClassAttendance.find({ date: { $gte: startMonth }, ...S.byTrainer() }).select('trainerId trainerName date records').lean(),
        Student.find(studentQuery(S)).select('studentId trainerId trainerName syllabusProgressPct attendancePct assessmentScore certified examStatus placementStatus statusGroup syllabusCompleted courseCompletionStatus breakStatus').lean()
      ]);
      const sids = students.map((s) => s.studentId).filter(Boolean);
      const attempts = sids.length ? await TestAttempt.find({ studentId: { $in: sids }, status: 'submitted', submittedAt: { $gte: atStart(startMonth) } }).select('studentId score totalMarks submittedAt').lean() : [];
      const ownerOf = new Map(students.map((s) => [s.studentId, s.trainerId || normName(s.trainerName)]));
      const monthKeys = Array.from({ length: months }, (_, i) => { const d = new Date(`${startMonth}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); });
      const trend = new Map(monthKeys.map((m) => [m, { month: m, ratings: [], marked: 0, attended: 0, scores: [] }]));
      fb.forEach((f) => trend.get(istYmd(f.createdAt).slice(0, 7))?.ratings.push(f.rating));
      att.forEach((a) => { const t = trend.get(a.date.slice(0, 7)); if (!t) return; Object.values(a.records || {}).forEach((v) => { t.marked += 1; if (PRESENT.has(String(v).toLowerCase())) t.attended += 1; }); });
      attempts.forEach((a) => { const t = trend.get(istYmd(a.submittedAt).slice(0, 7)); if (t && a.totalMarks) t.scores.push(Math.round((a.score / a.totalMarks) * 100)); });

      const scopeTrainers = S.all ? await Trainer.find({ active: { $ne: false } }).select('trainerId trainerName branchName').lean() : S.list;
      const trainers = scopeTrainers.map((t) => {
        const key = (x) => x.trainerId === t.trainerId || normName(x.trainerName) === normName(t.trainerName);
        const mine = students.filter((s) => s.trainerId === t.trainerId || (!s.trainerId && normName(s.trainerName) === normName(t.trainerName)));
        const f = fb.filter(key);
        let marked = 0, attended = 0;
        att.filter(key).forEach((a) => Object.values(a.records || {}).forEach((v) => { marked += 1; if (PRESENT.has(String(v).toLowerCase())) attended += 1; }));
        const scores = attempts.filter((a) => ownerOf.get(a.studentId) === (t.trainerId || normName(t.trainerName)) && a.totalMarks).map((a) => Math.round((a.score / a.totalMarks) * 100));
        const statuses = mine.map(learningStatus);
        return {
          trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '', students: mine.length,
          rating: avg(f.map((x) => x.rating)), ratings: f.length, attendancePct: pct(attended, marked),
          testAvg: avg(scores), passRate: scores.length ? pct(scores.filter((x) => x >= 60).length, scores.length) : null,
          syllabusPct: avg(mine.map((s) => s.syllabusProgressPct)),
          weakPct: mine.length ? pct(statuses.filter((x) => x === 'Weak').length, mine.length) : null,
          certified: statuses.filter((x) => x === 'Certified' || x === 'Placed').length, placed: statuses.filter((x) => x === 'Placed').length
        };
      }).filter((t) => t.students || t.ratings).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
      const all = students.map(learningStatus);
      res.json({
        role: S.role, months,
        totals: {
          rating: avg(fb.map((f) => f.rating)), ratings: fb.length, attendancePct: pct(att.reduce((n, a) => n + Object.values(a.records || {}).filter((v) => PRESENT.has(String(v).toLowerCase())).length, 0), att.reduce((n, a) => n + Object.keys(a.records || {}).length, 0)),
          testAvg: avg(attempts.filter((a) => a.totalMarks).map((a) => Math.round((a.score / a.totalMarks) * 100))), syllabusPct: avg(students.map((s) => s.syllabusProgressPct)),
          students: students.length, certified: all.filter((x) => x === 'Certified' || x === 'Placed').length, placed: all.filter((x) => x === 'Placed').length, weak: all.filter((x) => x === 'Weak').length
        },
        outcomes: Object.fromEntries(STATUS_ORDER.map((k) => [k, all.filter((x) => x === k).length])),
        trend: [...trend.values()].map((t) => ({ month: t.month, rating: avg(t.ratings), attendancePct: pct(t.attended, t.marked), testAvg: avg(t.scores) })),
        trainers
      });
    } catch (e) { fail(res, e); }
  });

  // ---- Demo Management: demos & conversion by branch ----------------------
  router.get('/training/demo-regions', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const { from, to } = range(req);
      const demos = await Demo.find({ preferredDate: { $gte: from, $lte: to }, ...(S.role === 'trainer' || !S.all ? S.byTrainer('trainerId', 'trainer') : {}) })
        .select('candidateName phone branch location status trainer trainerId preferredDate createdAt course').lean();
      const phones = [...new Set(demos.map((d) => phone10(d.phone)).filter((p) => p.length === 10))];
      const admitted = phones.length ? await Student.find({ $or: [{ phone: { $in: phones.map((p) => new RegExp(`${p}$`)) } }, { whatsappNumber: { $in: phones.map((p) => new RegExp(`${p}$`)) } }] })
        .select('phone whatsappNumber registeredAt createdAt branch').lean() : [];
      const admittedAt = new Map();
      admitted.forEach((s) => [s.phone, s.whatsappNumber].forEach((p) => { const k = phone10(p); if (k) admittedAt.set(k, s.registeredAt || s.createdAt); }));
      const rows = new Map();
      for (const d of demos) {
        const branch = String(d.branch || d.location || 'Not set').trim() || 'Not set';
        const r = rows.get(branch) || { branch, booked: 0, conducted: 0, missed: 0, upcoming: 0, converted: 0 };
        r.booked += 1;
        const st = String(d.status || '');
        if (DEMO_DONE.test(st)) r.conducted += 1;
        else if (DEMO_MISSED.test(st)) r.missed += 1;
        else r.upcoming += 1;
        const at = admittedAt.get(phone10(d.phone));
        if (at && new Date(at) >= new Date(new Date(d.createdAt || `${d.preferredDate}T00:00:00Z`).getTime() - 864e5)) r.converted += 1;
        rows.set(branch, r);
      }
      const branches = [...rows.values()].map((r) => ({ ...r, conductedPct: pct(r.conducted, r.booked - r.upcoming), conversionPct: pct(r.converted, r.conducted || r.booked) }))
        .sort((a, b) => b.booked - a.booked);
      const sum = (k) => branches.reduce((n, r) => n + r[k], 0);
      res.json({
        from, to, role: S.role, branches,
        totals: { booked: sum('booked'), conducted: sum('conducted'), missed: sum('missed'), upcoming: sum('upcoming'), converted: sum('converted'), conversionPct: pct(sum('converted'), sum('conducted') || sum('booked')) }
      });
    } catch (e) { fail(res, e); }
  });
}
