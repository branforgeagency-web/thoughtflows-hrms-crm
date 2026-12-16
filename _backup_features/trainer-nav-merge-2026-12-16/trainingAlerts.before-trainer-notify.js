import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import Student from '../models/Student.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassAttendance from '../models/ClassAttendance.js';
import RevisionSession from '../models/RevisionSession.js';
import AppSetting from '../models/AppSetting.js';
import { topicPlanner, parseSlot, runsOn } from './topicAllocation.js';
import { nationalCalendar } from './nationalCalendar.js';

// ============================================================================
// AUTOMATIC ALERTS & DECISION RULES (pilot rules — refine after analysing data)
//   GET  /training/alerts                                 the 9 rules, live
//   GET  /training/alerts/learning-schedule/:studentId    personalised schedule
//   POST /training/alerts/learning-schedule/:studentId    send it to the student
// Every rule only RECOMMENDS. No class is ever cancelled automatically —
// least of all because the batch strength is low.
// A short digest goes to the Head of Trainer every morning (8:30 AM IST).
// ============================================================================

const IST = 330;
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const istNowMin = () => { const x = new Date(Date.now() + IST * 60000); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const shiftYmd = (ymd, days) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + days * 864e5).toISOString().slice(0, 10);
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const normName = (s = '') => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const fmtClock = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const familyOf = (course = '') => norm(String(course).replace(/\b(beginner|intermediate|advanced|basic|foundation|online|classroom|offline)\b/ig, ''));
const levelOf = (course = '') => (String(course).match(/\b(beginner|intermediate|advanced|basic|foundation)\b/i)?.[1] || '').toLowerCase();
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const SMALL_MAX = 3;
const OVER_PCT = 120;
const UNDER_PCT = 60;
const MAX_CLASS = 50;
const DIGEST_KEY = 'training_alerts_digest_date';

export const RULES = [
  { key: 'small_online', situation: 'Online class with 1–3 students', recommendation: 'Search for compatible classes', action: 'topic_allocation' },
  { key: 'consolidation', situation: 'Same topic within 30–60 minutes', recommendation: 'Suggest consolidation', action: 'topic_allocation' },
  { key: 'offline_cancelled', situation: 'Offline class cancelled', recommendation: 'Find suitable online alternatives', action: 'national_calendar' },
  { key: 'trainer_unavailable', situation: 'Trainer unavailable', recommendation: 'Identify qualified replacement', action: 'national_calendar' },
  { key: 'missed_topic', situation: 'Student misses a topic', recommendation: 'Allocate next compatible session', action: 'revision' },
  { key: 'trainer_overloaded', situation: 'Trainer overloaded', recommendation: 'Redistribute workload', action: 'trainer_master' },
  { key: 'trainer_capacity', situation: 'Trainer has available capacity', recommendation: 'Allocate practice, revision or academic development', action: 'revision' },
  { key: 'syllabus_complete', situation: 'Student completes syllabus', recommendation: 'Initiate career readiness assessment', action: 'mock_interviews' },
  { key: 'new_student', situation: 'New student joins', recommendation: 'Generate personalised learning schedule', action: 'student_master' }
];

export function registerTrainingAlertRoutes(router, { trainerScope, batchMatchKey, loadHoursTarget, notifyStudent, notifyTrainingLeaders }) {
  async function scopeOf(req) {
    const scope = await trainerScope(req);
    const list = scope.list || [];
    const ids = new Set(list.map((t) => t.trainerId).filter(Boolean));
    const names = new Set(list.map((t) => normName(t.trainerName)).filter(Boolean));
    const all = scope.role === 'head';
    return { role: scope.role, all, inScope: (id, name) => all || (id && ids.has(id)) || (name && names.has(normName(name))) };
  }

  // Personalised learning schedule for one student
  async function learningSchedule(st) {
    const batch = st.batchName ? await Batch.findOne({ $or: [{ batchName: st.batchName }, { batchKey: batchMatchKey(st.batchName) }] }).lean() : null;
    const syl = st.batchName ? await BatchSyllabus.findOne({ batchKey: batchMatchKey(st.batchName) }).lean() : null;
    const mine = new Set((st.studentModuleProgress || []).filter((m) => m.done).map((m) => norm(m.moduleName)));
    const modules = syl?.modules || [];
    const catchUp = modules.filter((m) => m.done && !mine.has(norm(m.name))).map((m) => m.name);
    const upcoming = modules.filter((m) => !m.done).map((m) => m.name);
    const slot = parseSlot(batch?.scheduledTime || st.batchTiming || '');
    const sessions = [];
    const today = istYmd();
    let d = today;
    if (slot && istNowMin() >= slot.startMin) d = shiftYmd(today, 1);
    for (let guard = 0; guard < 240 && sessions.length < upcoming.length; guard += 1, d = shiftYmd(d, 1)) {
      if (batch?.endDate && isYmd(batch.endDate) && d > batch.endDate) break;
      if (!runsOn(batch?.days || '', d)) continue;
      sessions.push({ date: d, time: slot ? `${fmtClock(slot.startMin)} – ${fmtClock(slot.endMin)}` : '', module: upcoming[sessions.length] });
    }
    return {
      studentId: st.studentId, name: st.name, course: st.course, mode: st.mode, batch: st.batchName || '', trainerName: st.trainerName || batch?.trainerName || '',
      time: slot ? `${fmtClock(slot.startMin)} – ${fmtClock(slot.endMin)}` : (st.batchTiming || ''), days: batch?.days || 'Every class day',
      totalModules: modules.length, catchUp, sessions, estimatedCompletion: sessions.length ? sessions[sessions.length - 1].date : '',
      noSyllabus: !modules.length, noBatch: !batch
    };
  }

  // ---- The engine ---------------------------------------------------------
  async function computeAlerts(S) {
    const today = istYmd();
    const nowMin = istNowMin();
    const horizon = shiftYmd(today, 2);
    const out = Object.fromEntries(RULES.map((r) => [r.key, []]));
    const hoursTarget = Number(await loadHoursTarget()) || 90;

    // Today's online classes with their next topic (Topic Allocation planner)
    const ctx = topicPlanner.classesOn ? await topicPlanner.classesOn(today) : { classes: [] };
    const groups = topicPlanner.buildGroups ? topicPlanner.buildGroups(ctx, today) : [];
    const upcomingToday = ctx.classes.filter((c) => c.endMin > nowMin);

    // 1. Online class with 1–3 students → compatible classes
    for (const c of upcomingToday.filter((x) => x.students >= 1 && x.students <= SMALL_MAX && !x.planId && S.inScope(x.trainerId, x.trainerName))) {
      const compatible = ctx.classes
        .filter((o) => o.batchKey !== c.batchKey && o.family === c.family && o.level === c.level && Math.abs(o.startMin - c.startMin) <= 60 && o.students + c.students <= MAX_CLASS)
        .map((o) => ({ batch: o.batch, time: o.time, students: o.students, trainerName: o.trainerName, branch: o.branch, sameTopic: Boolean(c.topicKey) && o.topicKey === c.topicKey, topic: o.topic }))
        .sort((a, b) => b.sameTopic - a.sameTopic || b.students - a.students);
      out.small_online.push({
        title: `${c.batch} — ${c.students} student${c.students === 1 ? '' : 's'} at ${fmtClock(c.startMin)}`,
        detail: compatible.length ? `${compatible.length} compatible class${compatible.length === 1 ? '' : 'es'} within 1 hour${compatible.some((x) => x.sameTopic) ? ' (same topic available)' : ''}` : 'No compatible class within 1 hour today — run it as planned.',
        meta: { batch: c.batch, trainer: c.trainerName, topic: c.topic, branch: c.branch },
        options: compatible.slice(0, 4).map((o) => `${o.batch} · ${o.time} · ${o.students} students · ${o.trainerName}${o.sameTopic ? ' · same topic' : ''}`),
        severity: compatible.length ? 'medium' : 'low'
      });
    }
    // 2. Same topic within 30–60 minutes → consolidation
    for (const g of groups.filter((x) => x.batches.some((b) => S.inScope(b.trainerId, b.trainerName)))) {
      const gap = Math.max(...g.batches.map((b) => b.startMin)) - g.startMin;
      out.consolidation.push({
        title: `"${g.topic}" — ${g.batches.length} batches, ${g.students} students (${g.time})`,
        detail: `${gap ? `Start times ${gap} min apart` : 'Same start time'} · one trainer saves ${g.hoursSaved} h (${g.savedPct}%)`,
        meta: { topic: g.topic, course: g.course },
        options: g.batches.map((b) => `${b.batch} · ${b.branch || '—'} · ${b.time} · ${b.students} students · ${b.trainerName}`),
        severity: 'medium'
      });
    }

    // National calendar for today → +2 days
    const D = nationalCalendar.build ? await nationalCalendar.build(today, horizon) : { items: [] };
    const inScopeItem = (i) => S.inScope(i.originalTrainerId || i.trainerId, i.originalTrainerName || i.trainerName);
    // 3. Offline class cancelled → online alternatives (never cancelled by the system; flagged when no trainer / not held)
    for (const i of D.items.filter((x) => x.kind === 'batch' && x.type === 'offline' && (x.status === 'needs_trainer' || x.status === 'not_held') && inScopeItem(x))) {
      const fam = familyOf(i.course);
      const alts = D.items
        .filter((o) => o.type === 'online' && familyOf(o.course) === fam && o.date >= i.date && (o.date > today || o.startMin > nowMin) && (o.students || 0) < MAX_CLASS)
        .slice(0, 4);
      out.offline_cancelled.push({
        title: `${i.batch} · ${i.branch} · ${i.date === today ? 'today' : i.date} ${i.time}`,
        detail: `${i.status === 'not_held' ? 'Class time passed with no attendance' : `${i.originalTrainerName || 'Trainer'} unavailable, no cover`} · ${i.students} students${alts.length ? ` · ${alts.length} online alternative${alts.length === 1 ? '' : 's'}` : ' · no online alternative found'}`,
        meta: { batch: i.batch, date: i.date },
        options: alts.map((o) => `${o.date === today ? 'Today' : o.date} ${o.time} · ${o.title} · ${o.trainerName} · ${o.students || 0} students`),
        severity: 'high'
      });
    }
    // 4. Trainer unavailable → qualified replacement
    for (const i of D.items.filter((x) => x.kind === 'batch' && x.status === 'needs_trainer' && inScopeItem(x))) {
      const opts = nationalCalendar.coverOptions ? nationalCalendar.coverOptions(D, i).slice(0, 3) : [];
      out.trainer_unavailable.push({
        title: `${i.originalTrainerName || 'No trainer'} — ${i.batch} · ${i.date === today ? 'today' : i.date} ${i.time}`,
        detail: opts.length ? `Best replacement: ${opts[0].trainerName}${opts[0].courseMatch ? ' (course expert)' : ''}` : 'No free trainer in this region at that time',
        meta: { batch: i.batch, date: i.date, region: i.region },
        options: opts.map((o) => `${o.trainerName} · ${o.branch}${o.courseMatch ? ' · course expert' : ''}${o.sameBranch ? ' · same branch' : ''} · ${o.load} other class${o.load === 1 ? '' : 'es'}`),
        severity: 'high'
      });
    }

    // 5. Student misses a topic → next compatible session
    const since = shiftYmd(today, -7);
    const att = await ClassAttendance.find({ date: { $gte: since, $lte: today }, topic: { $nin: ['', null] } }).select('trainerId trainerName batch date topic records').lean();
    const attendedTopic = new Set();
    att.forEach((a) => Object.entries(a.records || {}).forEach(([sid, v]) => { if (/present|late/i.test(v)) attendedTopic.add(`${sid}|${norm(a.topic)}`); }));
    const revisions = await RevisionSession.find({ date: { $gte: today }, status: 'scheduled' }).select('title topic course date startMin trainerName students batch').lean();
    const missed = [];
    for (const a of att.filter((x) => S.inScope(x.trainerId, x.trainerName))) {
      for (const [sid, v] of Object.entries(a.records || {})) {
        if (!/absent/i.test(v) || attendedTopic.has(`${sid}|${norm(a.topic)}`)) continue;
        if (revisions.some((r) => (r.students || []).some((x) => String(x?.studentId ?? x) === sid) && norm(r.topic || r.title).includes(norm(a.topic)))) continue;
        missed.push({ sid, batch: a.batch, topic: a.topic, date: a.date });
      }
    }
    if (missed.length) {
      const future = [];
      for (let k = 0; k <= 3; k += 1) {
        const d = shiftYmd(today, k);
        const c = k === 0 ? ctx : await topicPlanner.classesOn(d);
        c.classes.forEach((x) => future.push({ ...x, date: d }));
      }
      const studs = await Student.find({ studentId: { $in: [...new Set(missed.map((m) => m.sid))] } }).select('studentId name course').lean();
      const sById = new Map(studs.map((s) => [s.studentId, s]));
      for (const m of missed.slice(0, 300)) {
        const st = sById.get(m.sid);
        const fam = familyOf(st?.course || '');
        const nextClass = future.find((x) => x.topicKey === norm(m.topic) && (!fam || x.family === fam) && (x.date > today || x.startMin > nowMin) && x.students < MAX_CLASS && batchMatchKey(x.batch) !== batchMatchKey(m.batch));
        const nextRev = revisions.find((r) => norm(r.topic || r.title).includes(norm(m.topic)));
        out.missed_topic.push({
          title: `${st?.name || m.sid} missed "${m.topic}" (${m.batch}, ${m.date})`,
          detail: nextClass ? `Next compatible session: ${nextClass.batch} · ${nextClass.date === today ? 'today' : nextClass.date} ${nextClass.time} · ${nextClass.trainerName} — approve a join request from Course Calendar`
            : nextRev ? `Revision session "${nextRev.title}" on ${nextRev.date} — add the student to it` : 'No session on this topic in the next 3 days — schedule a missed-topic revision',
          meta: { studentId: m.sid, topic: m.topic, batch: m.batch },
          options: [], severity: nextClass || nextRev ? 'medium' : 'high'
        });
      }
    }

    // 6 / 7. Trainer load — class hours in the last 30 days vs the monthly target
    const from30 = shiftYmd(today, -29);
    const [trainers, sessions, att30, batches] = await Promise.all([
      Trainer.find({ active: { $ne: false } }).select('trainerId trainerName branchName expertCourse specialization isExperienced experienceLevel').lean(),
      LiveClassSession.find({ startedAt: { $gte: new Date(`${from30}T00:00:00+05:30`) } }).select('trainerId batch startedAt endedAt').lean(),
      ClassAttendance.find({ date: { $gte: from30, $lte: today } }).select('trainerId trainerName batch date').lean(),
      Batch.find({ status: 'Active' }).select('batchName trainerId course').lean()
    ]);
    const load = trainers.map((t) => {
      const own = sessions.filter((s) => s.trainerId === t.trainerId);
      const online = own.reduce((n, s) => n + Math.max(0, Math.min(4, (new Date(s.endedAt || s.startedAt) - new Date(s.startedAt)) / 36e5)), 0);
      const offline = att30.filter((a) => (a.trainerId === t.trainerId || normName(a.trainerName) === normName(t.trainerName)) && !own.some((s) => istYmd(s.startedAt) === a.date && batchMatchKey(s.batch) === batchMatchKey(a.batch))).length * 2;
      const hours = Math.round((online + offline) * 10) / 10;
      return { ...t, hours, pct: Math.round((hours / hoursTarget) * 100), batches: batches.filter((b) => b.trainerId === t.trainerId) };
    });
    const under = load.filter((t) => t.pct < UNDER_PCT);
    for (const t of load.filter((x) => x.pct > OVER_PCT && S.inScope(x.trainerId, x.trainerName))) {
      const fam = familyOf(t.expertCourse || t.batches[0]?.course || '');
      const helpers = under.filter((u) => u.trainerId !== t.trainerId && (!fam || familyOf(u.expertCourse || u.batches[0]?.course || '').includes(fam) || fam.includes(familyOf(u.expertCourse || ''))))
        .sort((a, b) => a.pct - b.pct).slice(0, 3);
      out.trainer_overloaded.push({
        title: `${t.trainerName} — ${t.hours} h in 30 days (${t.pct}% of ${hoursTarget} h)`,
        detail: helpers.length ? `Move a batch or module to ${helpers[0].trainerName} (${helpers[0].pct}%)` : 'No under-loaded trainer of the same course — consider combining batches (Topic Allocation)',
        meta: { trainerId: t.trainerId, batches: t.batches.length },
        options: helpers.map((u) => `${u.trainerName} · ${u.branchName || '—'} · ${u.hours} h (${u.pct}%)`),
        severity: t.pct > 150 ? 'high' : 'medium'
      });
    }
    const weakCount = new Map();
    if (under.length) {
      const weak = await Student.find({ trainerId: { $in: under.map((u) => u.trainerId) }, $or: [{ assessmentScore: { $lt: 60 } }, { attendancePct: { $lt: 60 } }] }).select('trainerId').lean();
      weak.forEach((w) => weakCount.set(w.trainerId, (weakCount.get(w.trainerId) || 0) + 1));
    }
    for (const t of under.filter((x) => S.inScope(x.trainerId, x.trainerName))) {
      const free = Math.max(0, Math.round(hoursTarget - t.hours));
      const ideas = [
        weakCount.get(t.trainerId) ? `Revision / recovery for ${weakCount.get(t.trainerId)} weak student${weakCount.get(t.trainerId) === 1 ? '' : 's'}` : 'Guided practice / revision sessions for any batch',
        'Cross-trainer mock interviews',
        t.isExperienced || /senior|expert/i.test(t.experienceLevel || '') ? 'Demos and mentoring junior trainers' : 'My Learning — internal assessment or certification'
      ];
      out.trainer_capacity.push({
        title: `${t.trainerName} — ${t.hours} h in 30 days (${t.pct}%)`,
        detail: `About ${free} h of capacity available`, meta: { trainerId: t.trainerId }, options: ideas, severity: 'low'
      });
    }

    // 8. Student completes syllabus → career readiness assessment
    const done = await Student.find({ $or: [{ syllabusProgressPct: { $gte: 100 } }, { syllabusCompleted: true }] })
      .select('studentId name batchName trainerId trainerName readinessScore mockInterviewAttemptsCount placementStatus syllabusCompletedAt').lean();
    for (const s of done.filter((x) => S.inScope(x.trainerId, x.trainerName) && !(x.readinessScore > 0) && !(x.mockInterviewAttemptsCount > 0) && !/placed/i.test(x.placementStatus || ''))) {
      out.syllabus_complete.push({
        title: `${s.name} (${s.batchName || '—'}) completed the syllabus`,
        detail: `No readiness assessment or mock interview yet${s.syllabusCompletedAt ? ` · completed ${istYmd(s.syllabusCompletedAt)}` : ''} · trainer ${s.trainerName || '—'}`,
        meta: { studentId: s.studentId }, options: ['Allocate a cross-trainer mock interview', 'Run the career readiness evaluation'], severity: 'medium'
      });
    }

    // 9. New student joins → personalised learning schedule
    const newbies = await Student.find({ $or: [{ registeredAt: { $gte: new Date(`${shiftYmd(today, -7)}T00:00:00+05:30`) } }, { registeredAt: null, createdAt: { $gte: new Date(`${shiftYmd(today, -7)}T00:00:00+05:30`) } }], batchName: { $nin: ['', null] } })
      .select('studentId name course mode batchName batchTiming trainerId trainerName registeredAt createdAt studentModuleProgress').limit(300).lean();
    for (const s of newbies.filter((x) => S.inScope(x.trainerId, x.trainerName))) {
      const sch = await learningSchedule(s);
      out.new_student.push({
        title: `${s.name} joined ${s.batchName} on ${istYmd(s.registeredAt || s.createdAt)}`,
        detail: sch.noSyllabus ? 'No syllabus set for this batch yet — set it so a schedule can be made'
          : `${sch.catchUp.length ? `${sch.catchUp.length} module${sch.catchUp.length === 1 ? '' : 's'} to catch up · ` : ''}${sch.sessions.length} upcoming class${sch.sessions.length === 1 ? '' : 'es'}${sch.estimatedCompletion ? ` · finishes about ${sch.estimatedCompletion}` : ''}`,
        meta: { studentId: s.studentId, schedule: true }, options: [], severity: sch.catchUp.length ? 'medium' : 'low'
      });
    }

    const rank = { high: 0, medium: 1, low: 2 };
    return RULES.map((r) => ({ ...r, count: out[r.key].length, items: out[r.key].sort((a, b) => rank[a.severity] - rank[b.severity]).slice(0, 200) }));
  }

  router.get('/training/alerts', async (req, res) => {
    try {
      const S = await scopeOf(req);
      const rules = await computeAlerts(S);
      res.json({ generatedAt: new Date(), role: S.role, policy: 'No class is cancelled automatically — every rule only recommends.', rules, total: rules.reduce((n, r) => n + r.count, 0) });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  const loadStudent = async (req) => {
    const st = await Student.findOne({ studentId: String(req.params.studentId || '') })
      .select('studentId name course mode batchName batchTiming trainerId trainerName studentModuleProgress').lean();
    if (!st) throw httpErr(404, 'Student not found');
    const S = await scopeOf(req);
    if (!S.inScope(st.trainerId, st.trainerName)) throw httpErr(403, 'Not your student.');
    return st;
  };
  router.get('/training/alerts/learning-schedule/:studentId', async (req, res) => {
    try { res.json(await learningSchedule(await loadStudent(req))); } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });
  router.post('/training/alerts/learning-schedule/:studentId', async (req, res) => {
    try {
      const sch = await learningSchedule(await loadStudent(req));
      if (sch.noSyllabus || !sch.sessions.length) throw httpErr(400, 'There is no schedule to send — set the batch syllabus first.');
      const lines = sch.sessions.slice(0, 6).map((s) => `${s.date}: ${s.module}`).join(' · ');
      await notifyStudent(sch.studentId, {
        type: 'schedule', title: 'Your personal learning schedule',
        message: `Welcome to ${sch.batch}! Classes ${sch.days}${sch.time ? `, ${sch.time}` : ''} with ${sch.trainerName || 'your trainer'}. ${sch.catchUp.length ? `Catch up first (recordings / revision): ${sch.catchUp.join(', ')}. ` : ''}Coming up: ${lines}${sch.sessions.length > 6 ? ' …' : ''}. Expected completion: ${sch.estimatedCompletion}.`,
        createdBy: String(req.user?.name || 'Training team')
      });
      res.json({ success: true });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  // ---- Morning digest to the Head of Trainer (8:30 AM IST, once a day) -----
  async function morningDigest() {
    try {
      if (istNowMin() < 8 * 60 + 30) return;
      const today = istYmd();
      const last = await AppSetting.findOne({ key: DIGEST_KEY }).lean();
      if (last?.value === today) return;
      await AppSetting.findOneAndUpdate({ key: DIGEST_KEY }, { $set: { key: DIGEST_KEY, value: today, updatedBy: 'system' } }, { upsert: true });
      const rules = await computeAlerts({ role: 'head', all: true, inScope: () => true });
      const lines = rules.filter((r) => r.count).map((r) => `${r.situation}: ${r.count}`);
      if (!lines.length) return;
      await notifyTrainingLeaders({ type: 'alert', title: `Today's academic alerts (${rules.reduce((n, r) => n + r.count, 0)})`, message: `${lines.join(' · ')}. Open Training Modules → Alerts & Decisions for the recommendations.`, createdBy: 'ThoughtFlows' });
    } catch (e) { console.warn('[training-alerts] digest failed:', e.message); }
  }
  if (process.env.NODE_ENV !== 'test') {
    const t = setInterval(morningDigest, 20 * 60 * 1000);
    if (t.unref) t.unref();
  }
}
