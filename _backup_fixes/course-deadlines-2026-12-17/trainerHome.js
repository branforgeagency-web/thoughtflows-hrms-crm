import Student from '../models/Student.js';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import LiveClassSession from '../models/LiveClassSession.js';
import Demo from '../models/Demo.js';
import MockInterviewSession from '../models/MockInterviewSession.js';
import ClassFeedback from '../models/ClassFeedback.js';
import TrainerDoubt from '../models/TrainerDoubt.js';
import TrainerAssessment from '../models/TrainerAssessment.js';
import StudentRequest from '../models/StudentRequest.js';
import ClassJoinRequest from '../models/ClassJoinRequest.js';
import AppSetting from '../models/AppSetting.js';
import OneOnOneSession from '../models/OneOnOneSession.js';
import { DEFAULT_COURSE_FEE_RATES } from '../constants/courses.js';
import { isCertified, examWritten, isPlaced, demoConducted } from '../utils/trainerPerformance.js';
import { loadAcademicPolicy } from '../utils/trainerAcademicPolicy.js';

// ============================================================================
// TRAINER HOME — one summary for the signed-in trainer (Training dashboard → Home)
//   GET /trainer/home-summary?period=today|yesterday|week|month|last_month|quarter|fy|lifetime|custom&from&to
//   GET /trainer/home-targets        monthly targets (defaults + Head's changes)
//   PUT /trainer/home-targets        Head of Training / Admin change the monthly targets
// Everything is the trainer's own data (students whose primary trainer is them,
// batches they own, their classes, demos, mock interviews and feedback).
// ============================================================================

const IST = 330 * 60000;
const istDate = (d = new Date()) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);
const startOf = (ymd) => new Date(`${ymd}T00:00:00+05:30`);
const endOf = (ymd) => new Date(`${ymd}T23:59:59.999+05:30`);
const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const lc = (v) => String(v || '').toLowerCase();
const keyOf = (v) => lc(v).replace(/[^a-z0-9]/g, '');
const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

export const DEFAULT_HOME_TARGETS = {
  newBatches: 2, trainingCompleted: 10, certified: 5, teachingHours: 90, demos: 10,
  demoAdmissions: 3, mockInterviews: 10, overdueStudents: 0, rating: 4.5
};
const TARGETS_KEY = 'trainer_home_targets';

export function periodRange(period, from, to) {
  const today = istDate();
  const [y, m] = today.split('-').map(Number);
  const monthStart = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}-01`;
  const monthEnd = (yy, mm) => addDays(mm === 12 ? `${yy + 1}-01-01` : monthStart(yy, mm + 1), -1);
  switch (period) {
    case 'yesterday': return { from: addDays(today, -1), to: addDays(today, -1), label: 'Yesterday' };
    case 'week': {
      const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
      return { from: addDays(today, -dow), to: today, label: 'This week' };
    }
    case 'month': return { from: monthStart(y, m), to: today, label: 'This month' };
    case 'last_month': { const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1; return { from: monthStart(py, pm), to: monthEnd(py, pm), label: 'Last month' }; }
    case 'quarter': { const qm = Math.floor((m - 1) / 3) * 3 + 1; return { from: monthStart(y, qm), to: today, label: 'This quarter' }; }
    case 'fy': { const fy = m >= 4 ? y : y - 1; return { from: `${fy}-04-01`, to: today, label: `FY ${fy}-${String((fy + 1) % 100).padStart(2, '0')}` }; }
    case 'lifetime': return { from: null, to: null, label: 'Lifetime' };
    case 'custom':
      if (isYmd(from) && isYmd(to)) return from <= to ? { from, to, label: `${from} – ${to}` } : { from: to, to: from, label: `${to} – ${from}` };
      return { from: today, to: today, label: 'Today' };
    default: return { from: today, to: today, label: 'Today' };
  }
}

// Course length in days from the course list ('45 Days', '3 Months'), default 90
function courseDays(course) {
  const c = lc(course).trim();
  if (!c) return 90;
  const list = DEFAULT_COURSE_FEE_RATES || [];
  const hit = list.find((r) => lc(r.code) === c || lc(r.name) === c)
    || list.find((r) => lc(r.name).startsWith(`${c} `) || lc(r.code).startsWith(`${c} `))
    || list.find((r) => lc(r.name).includes(c));
  const d = String(hit?.duration || '');
  const n = parseInt(d, 10);
  if (!n) return 90;
  return /month/i.test(d) ? n * 30 : /week/i.test(d) ? n * 7 : n;
}
const ymdOf = (v) => {
  if (!v) return '';
  if (isYmd(v)) return v;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? '' : istDate(t);
};

export function registerTrainerHomeRoutes(router, deps) {
  const { loadTrainerHoursPolicy, canEditTargets, canViewOtherTrainers = () => false } = deps;

  const loadTargets = async () => {
    const doc = await AppSetting.findOne({ key: TARGETS_KEY }).lean().catch(() => null);
    const hours = await loadTrainerHoursPolicy().catch(() => ({}));
    return { ...DEFAULT_HOME_TARGETS, teachingHours: Number(hours?.targetHours) || DEFAULT_HOME_TARGETS.teachingHours, ...(doc?.value || {}) };
  };

  router.get('/trainer/home-targets', async (req, res) => {
    try { res.json({ targets: await loadTargets(), canEdit: Boolean(canEditTargets(req)) }); } catch (e) { res.status(500).json({ error: e.message }); }
  });
  router.put('/trainer/home-targets', async (req, res) => {
    try {
      if (!canEditTargets(req)) return res.status(403).json({ error: 'Only the Head of Training or Admin can change trainer targets.' });
      const b = req.body || {};
      const value = {};
      for (const k of Object.keys(DEFAULT_HOME_TARGETS)) {
        if (k === 'teachingHours') continue; // set in the Hours Scorecard policy
        if (b[k] === undefined) continue;
        const n = Number(b[k]);
        if (!Number.isFinite(n) || n < 0 || n > 1000) return res.status(400).json({ error: `Invalid target for ${k}` });
        value[k] = k === 'rating' ? Math.min(5, round1(n)) : Math.round(n);
      }
      const doc = await AppSetting.findOne({ key: TARGETS_KEY });
      const merged = { ...(doc?.value || {}), ...value };
      await AppSetting.findOneAndUpdate({ key: TARGETS_KEY }, { $set: { key: TARGETS_KEY, value: merged, updatedBy: req.user?.name || '' } }, { upsert: true });
      res.json({ targets: await loadTargets() });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.get('/trainer/home-summary', async (req, res) => {
    try {
      // Own trainer record; Head of Training / Manager / TL / Admin may open a given trainer id (e.g. their own roster record)
      // trainerId=ALL → whole training department (Head / Manager / TL / Admin): same Home, team-wide totals
      const leader = canEditTargets(req) || canViewOtherTrainers(req);
      const team = leader && String(req.query.trainerId || '') === 'ALL';
      const tid = team ? 'ALL' : String((leader && req.query.trainerId) || req.user?.trainerId || '').trim();
      if (!tid) return res.status(400).json({ error: 'Your login is not linked to a trainer record yet.' });
      const tidQ = team ? { $nin: ['', null] } : tid;
      const range = periodRange(String(req.query.period || 'today'), req.query.from, req.query.to);
      const inRange = (ymd) => Boolean(ymd) && (!range.from || (ymd >= range.from && ymd <= range.to));
      const inRangeDate = (d) => inRange(ymdOf(d));
      const today = istDate();
      const monthFrom = `${today.slice(0, 7)}-01`;
      const [ty, tm] = today.split('-').map(Number);
      const monthTo = addDays(tm === 12 ? `${ty + 1}-01-01` : `${ty}-${String(tm + 1).padStart(2, '0')}-01`, -1);
      const academic = await loadAcademicPolicy().catch(() => ({ weakPassMark: 60, doubtSlaHours: 24 }));
      const passMark = Number(academic?.weakPassMark) || 60;

      const [students, batches, targets] = await Promise.all([
        Student.find({ trainerId: tidQ }).select('trainerId studentId name course batchName batchId batchDate allocatedTrainerAt handedOverAt createdAt statusGroup breakStatus syllabusCompleted syllabusCompletedAt syllabusProgressPct attendancePct assessmentScore mockScore certified examStatus examDate placementStatus placementStage handoverStatus').lean(),
        Batch.find({ trainerId: tidQ }).select('trainerId batchName course status startDate endDate createdAt mode scheduledTime').lean(),
        loadTargets()
      ]);
      const batchByKey = new Map(batches.map((b) => [keyOf(b.batchName), b]));
      const trainerCount = team ? Math.max(1, new Set([...students, ...batches].map((x) => String(x.trainerId || '')).filter(Boolean)).size) : 1;

      // ---- students: deadline and status ------------------------------------
      const now = Date.now();
      const rows = students.map((s) => {
        const b = batchByKey.get(keyOf(s.batchName));
        const start = ymdOf(s.allocatedTrainerAt) || ymdOf(s.batchDate) || ymdOf(b?.startDate) || ymdOf(s.handedOverAt) || ymdOf(s.createdAt);
        const deadline = (b?.endDate && isYmd(b.endDate)) ? b.endDate : (start ? addDays(start, courseDays(s.course)) : '');
        const progress = s.syllabusCompleted ? 100 : Math.max(0, Math.min(100, Number(s.syllabusProgressPct) || 0));
        const onBreak = s.breakStatus === 'approved' || s.statusGroup === 'on_hold';
        const completed = Boolean(s.syllabusCompleted);
        const active = !completed && !onBreak && s.statusGroup !== 'placed';
        let expected = null;
        if (start && deadline && deadline > start) {
          const total = startOf(deadline) - startOf(start);
          expected = Math.max(0, Math.min(100, ((now - startOf(start)) / total) * 100));
        }
        let status = 'on_track';
        if (completed) status = 'completed';
        else if (onBreak || (progress === 0 && start && start > today)) status = 'on_break';
        else if (deadline && deadline < today) status = 'overdue';
        else if (expected !== null && progress < expected - 20) status = 'behind';
        else if (deadline && deadline <= addDays(today, 14)) status = 'approaching';
        const support = active && (
          (typeof s.attendancePct === 'number' && s.attendancePct < 75)
          || (typeof s.assessmentScore === 'number' && s.assessmentScore > 0 && s.assessmentScore < passMark)
          || (typeof s.mockScore === 'number' && s.mockScore > 0 && s.mockScore < passMark)
        );
        return { s, start, deadline, progress, completed, active, onBreak, status, support };
      });
      const appeared = students.filter((s) => examWritten(s) && (!range.from || inRange(ymdOf(s.examDate))));
      const certifiedList = students.filter((s) => isCertified(s) && (!range.from || inRange(ymdOf(s.examDate))));

      // ---- classes (teaching hours), demos, mocks, feedback -----------------
      const histFrom = addDays(today, -41); // 6 weeks for the weekly chart
      const qFrom = range.from && range.from < histFrom ? range.from : histFrom;
      const hoursPolicy = await loadTrainerHoursPolicy().catch(() => ({}));
      const cap = (Number(hoursPolicy.maxSessionMinutes) || 240) * 60000;
      const missing = (Number(hoursPolicy.missingEndMinutes) || 120) * 60000;
      const [classes, demos, mocks, feedback, doubts, tests, requests, joinReqs, invites] = await Promise.all([
        LiveClassSession.find({ trainerId: tidQ, ...(range.from ? { startedAt: { $gte: startOf(qFrom) } } : {}) }).select('batch startedAt endedAt isLive').lean(),
        Demo.find({ trainerId: tidQ, ...(range.from ? { preferredDate: { $gte: range.from, $lte: range.to } } : {}) }).select('candidateName preferredDate timeSlot time status classroomLiveAt course').lean(),
        MockInterviewSession.find({ interviewerId: tidQ, status: 'completed', ...(range.from ? { date: { $gte: range.from, $lte: range.to } } : {}) }).select('date').lean(),
        ClassFeedback.find({ trainerId: tidQ, ...(range.from ? { createdAt: { $gte: startOf(range.from), $lte: endOf(range.to) } } : {}) }).select('rating').lean(),
        TrainerDoubt.find({ trainerId: tidQ, status: { $ne: 'Replied' } }).select('studentName question createdAt').sort({ createdAt: 1 }).limit(50).lean(),
        TrainerAssessment.find({ trainerId: tidQ, date: { $lt: today } }).select('name date scores batch').sort({ date: -1 }).limit(200).lean(),
        StudentRequest.find({ audience: 'trainer', trainerId: tidQ, status: 'Open' }).select('studentName subject type createdAt').sort({ createdAt: 1 }).limit(30).lean(),
        ClassJoinRequest.find({ trainerId: tidQ, status: 'pending', date: { $gte: today } }).select('studentName batch date').lean(),
        Demo.find({ ...(team ? {} : { notifiedTrainerIds: tid }), trainerId: { $in: ['', null] }, preferredDate: { $gte: today }, status: /^(booked|confirmed)$/i }).select('candidateName preferredDate timeSlot time course').lean()
      ]);

      // 1:1 sessions count as class hours when the Hours policy says so (same as the Hours Scorecard)
      const ones = hoursPolicy.countOneOnOne === false ? [] : await OneOnOneSession.find({ trainerId: tidQ, status: 'completed', ...(range.from ? { date: { $gte: qFrom } } : {}) }).select('date startMin endMin liveAt endedAt').lean().catch(() => []);
      const oneIntervals = ones.map((o) => {
        let s = o.liveAt ? new Date(o.liveAt).getTime() : (isYmd(o.date) && Number.isFinite(o.startMin) ? startOf(o.date).getTime() + o.startMin * 60000 : NaN);
        let e = o.endedAt ? new Date(o.endedAt).getTime() : (isYmd(o.date) && Number.isFinite(o.endMin) ? startOf(o.date).getTime() + o.endMin * 60000 : NaN);
        if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
        e = Math.min(e, s + cap);
        return [s, e];
      }).filter((x) => x && x[1] > x[0]);
      const intervals = classes.map((c) => {
        const s = new Date(c.startedAt).getTime();
        let e = c.endedAt ? new Date(c.endedAt).getTime() : c.isLive ? now : s + missing;
        e = Math.min(e, s + cap);
        return [s, e];
      }).filter(([s, e]) => e > s).concat(oneIntervals);
      const minutesBetween = (fromMs, toMs) => {
        const iv = intervals.map(([s, e]) => [Math.max(s, fromMs), Math.min(e, toMs)]).filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
        let total = 0; let cs = null; let ce = null;
        for (const [s, e] of iv) { if (cs === null) { cs = s; ce = e; continue; } if (s <= ce) ce = Math.max(ce, e); else { total += ce - cs; cs = s; ce = e; } }
        if (cs !== null) total += ce - cs;
        return total / 60000;
      };
      const teachingHours = round1(minutesBetween(range.from ? startOf(range.from).getTime() : 0, range.from ? endOf(range.to).getTime() : now) / 60);
      const monthHours = round1(minutesBetween(startOf(monthFrom).getTime(), endOf(monthTo).getTime()) / 60);
      // Weekly chart: last 6 weeks, Monday-start
      const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
      const thisMonday = addDays(today, -dow);
      const weekly = [];
      for (let i = 5; i >= 0; i -= 1) {
        const wf = addDays(thisMonday, -7 * i);
        const wt = addDays(wf, 6);
        weekly.push({ week: wf, hours: round1(minutesBetween(startOf(wf).getTime(), endOf(wt).getTime()) / 60) });
      }

      const conducted = demos.filter(demoConducted);
      const demoSlots = new Set(conducted.map((d) => `${d.preferredDate}|${d.timeSlot || d.time || ''}`));
      const demoAdmissions = demos.filter((d) => /convert|admit|enrol|fee/i.test(d.status || '')).length;
      const ratingAvg = feedback.length ? round1(feedback.reduce((t, f) => t + (Number(f.rating) || 0), 0) / feedback.length) : null;

      // ---- KPIs ------------------------------------------------------------
      const bStatus = (b) => lc(b.status);
      const kpis = {
        newBatches: batches.filter((b) => inRange(ymdOf(b.startDate) || ymdOf(b.createdAt))).length,
        upcomingBatches: batches.filter((b) => !['completed', 'archived'].includes(bStatus(b)) && isYmd(b.startDate) && b.startDate > today).length,
        activeBatches: batches.filter((b) => bStatus(b) === 'active' && (!isYmd(b.startDate) || b.startDate <= today) && (!isYmd(b.endDate) || b.endDate >= today)).length,
        completedBatches: batches.filter((b) => bStatus(b) === 'completed' && (!range.from || inRange(ymdOf(b.endDate)))).length,
        newStudents: rows.filter((r) => inRange(ymdOf(r.s.allocatedTrainerAt) || ymdOf(r.s.handedOverAt))).length,
        activeStudents: rows.filter((r) => r.active).length,
        trainingCompleted: rows.filter((r) => r.completed && (!range.from || inRange(ymdOf(r.s.syllabusCompletedAt)))).length,
        dueThisMonth: rows.filter((r) => !r.completed && r.deadline >= monthFrom && r.deadline <= monthTo).length,
        nearCompletion: rows.filter((r) => r.active && r.progress >= 85).length,
        overdueStudents: rows.filter((r) => r.status === 'overdue').length,
        needSupport: rows.filter((r) => r.support).length,
        appeared: appeared.length,
        certified: certifiedList.length,
        passRate: appeared.length ? Math.round((certifiedList.length / appeared.length) * 100) : null,
        placed: students.filter(isPlaced).length,
        teachingHours,
        demosConducted: demoSlots.size,
        demoCandidates: conducted.length,
        demoAdmissions,
        mockInterviews: mocks.length,
        rating: ratingAvg,
        ratingCount: feedback.length
      };

      // ---- deadline status (donut) -----------------------------------------
      const statusCounts = { on_track: 0, approaching: 0, behind: 0, overdue: 0, completed: 0, on_break: 0 };
      rows.forEach((r) => { statusCounts[r.status] += 1; });

      // ---- priority actions ------------------------------------------------
      const fmt = (ymd) => (ymd ? new Date(`${ymd}T00:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '');
      const slaH = Number(academic?.doubtSlaHours) || 24;
      const actions = [];
      invites.forEach((d) => actions.push({ level: 'critical', title: `Demo invite · ${d.candidateName || 'Candidate'}`, sub: `${fmt(d.preferredDate)} ${d.timeSlot || d.time || ''} · accept or pass from Demo Desk`.trim(), nav: 'demos', sort: d.preferredDate }));
      demos.filter((d) => /^(booked|confirmed)$/i.test(d.status || '') && d.preferredDate >= today && d.preferredDate <= addDays(today, 1))
        .forEach((d) => actions.push({ level: d.preferredDate === today ? 'critical' : 'high', title: `Demo ${d.preferredDate === today ? 'today' : 'tomorrow'} · ${d.candidateName || 'Candidate'}`, sub: `${d.timeSlot || d.time || ''} ${d.course ? `· ${d.course}` : ''}`.trim(), nav: 'demos', sort: d.preferredDate }));
      doubts.forEach((d) => {
        const late = (now - new Date(d.createdAt).getTime()) / 3600000 > slaH;
        actions.push({ level: late ? 'critical' : 'medium', title: `${late ? 'Overdue doubt' : 'Unanswered doubt'} · ${d.studentName || 'Student'}`, sub: String(d.question || '').slice(0, 80), nav: 'doubts', sort: ymdOf(d.createdAt) });
      });
      requests.forEach((r) => actions.push({ level: 'high', title: `${r.subject || r.type || 'Student request'} · ${r.studentName || ''}`.trim(), sub: `Raised ${fmt(ymdOf(r.createdAt))}`, nav: 'student_desk', sort: ymdOf(r.createdAt) }));
      joinReqs.forEach((r) => actions.push({ level: 'high', title: `Class join request · ${r.studentName || 'Student'}`, sub: `${r.batch || ''} · ${fmt(r.date)}`, nav: 'session_room', sort: r.date }));
      rows.filter((r) => r.status === 'overdue').sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 10)
        .forEach((r) => actions.push({ level: 'high', title: `Overdue training · ${r.s.name}`, sub: `${r.s.batchName || r.s.course || ''} · deadline ${fmt(r.deadline)} · ${r.progress}% done`, nav: 'students', sort: r.deadline }));
      tests.filter((t) => !Object.keys(t.scores || {}).length)
        .forEach((t) => actions.push({ level: 'medium', title: `Enter scores · ${t.name || 'Assessment'}`, sub: `${t.batch || ''} · held ${fmt(t.date)}`, nav: 'assessments', sort: t.date }));
      if (kpis.needSupport) actions.push({ level: 'medium', title: `${kpis.needSupport} student${kpis.needSupport === 1 ? '' : 's'} need support`, sub: 'Low attendance, scores or mock interview', nav: 'revision', sort: today });
      const rank = { critical: 0, high: 1, medium: 2 };
      actions.sort((a, b) => rank[a.level] - rank[b.level] || String(a.sort).localeCompare(String(b.sort)));

      // ---- targets this month ----------------------------------------------
      const mRange = { from: monthFrom, to: monthTo };
      const inMonth = (ymd) => Boolean(ymd) && ymd >= mRange.from && ymd <= mRange.to;
      const monthDemos = await Demo.find({ trainerId: tidQ, preferredDate: { $gte: monthFrom, $lte: monthTo } }).select('preferredDate timeSlot time status classroomLiveAt').lean();
      const monthMocks = await MockInterviewSession.countDocuments({ interviewerId: tidQ, status: 'completed', date: { $gte: monthFrom, $lte: monthTo } });
      const monthFb = await ClassFeedback.find({ trainerId: tidQ, createdAt: { $gte: startOf(monthFrom), $lte: endOf(monthTo) } }).select('rating').lean();
      const progressTargets = [
        { key: 'newBatches', label: 'New batches', value: batches.filter((b) => inMonth(ymdOf(b.startDate) || ymdOf(b.createdAt))).length },
        { key: 'trainingCompleted', label: 'Training completion', value: rows.filter((r) => r.completed && inMonth(ymdOf(r.s.syllabusCompletedAt))).length },
        { key: 'certified', label: 'Certification', value: students.filter((s) => isCertified(s) && inMonth(ymdOf(s.examDate))).length },
        { key: 'teachingHours', label: 'Teaching hours', value: monthHours },
        { key: 'demos', label: 'Demos', value: new Set(monthDemos.filter(demoConducted).map((d) => `${d.preferredDate}|${d.timeSlot || d.time || ''}`)).size },
        { key: 'demoAdmissions', label: 'Demo admissions', value: monthDemos.filter((d) => /convert|admit|enrol|fee/i.test(d.status || '')).length },
        { key: 'mockInterviews', label: 'Mock interviews', value: monthMocks },
        { key: 'rating', label: 'Student rating', value: monthFb.length ? round1(monthFb.reduce((t, f) => t + (Number(f.rating) || 0), 0) / monthFb.length) : 0 }
      ].map((t) => ({ ...t, target: (Number(targets[t.key]) || 0) * (team && t.key !== 'rating' ? trainerCount : 1) }));

      // ---- batch delivery (syllabus % per active batch) --------------------
      const activeBatchNames = [...new Set([
        ...batches.filter((b) => !['completed', 'archived'].includes(bStatus(b))).map((b) => b.batchName),
        ...students.filter((s) => s.batchName && !s.syllabusCompleted).map((s) => s.batchName)
      ])];
      const syl = activeBatchNames.length ? await BatchSyllabus.find({ batchKey: { $in: activeBatchNames.map(keyOf) } }).select('batchKey modules.done').lean() : [];
      const sylByKey = new Map(syl.map((d) => [d.batchKey, d]));
      const delivery = activeBatchNames.map((name) => {
        const d = sylByKey.get(keyOf(name));
        const mods = d?.modules || [];
        let pct = mods.length ? Math.round((mods.filter((m) => m.done).length / mods.length) * 100) : null;
        if (pct === null) {
          const st = students.filter((s) => keyOf(s.batchName) === keyOf(name));
          pct = st.length ? Math.round(st.reduce((t, s) => t + (s.syllabusCompleted ? 100 : Number(s.syllabusProgressPct) || 0), 0) / st.length) : 0;
        }
        const b = batchByKey.get(keyOf(name));
        let behind = false;
        if (b && isYmd(b.startDate) && isYmd(b.endDate) && b.endDate > b.startDate) {
          const expected = ((now - startOf(b.startDate)) / (startOf(b.endDate) - startOf(b.startDate))) * 100;
          behind = pct < expected - 20;
        }
        return { batch: name, pct, behind, students: students.filter((s) => keyOf(s.batchName) === keyOf(name)).length };
      }).sort((a, b) => b.pct - a.pct).slice(0, 15);

      res.json({
        period: range, today, kpis, targets, weekly, statusCounts, team, trainerCount,
        totalStudents: students.length,
        actions: actions.slice(0, 30), actionsTotal: actions.length,
        monthTargets: progressTargets, delivery
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}
