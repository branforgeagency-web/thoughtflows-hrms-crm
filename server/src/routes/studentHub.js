import mongoose from 'mongoose';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import { allocatedBatchOf, classBatchOf } from '../utils/studentBatch.js';
import { batchCourse, batchModules } from '../utils/courseSyllabusFor.js';
import ClassAttendance from '../models/ClassAttendance.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassJoinRequest from '../models/ClassJoinRequest.js';
import RevisionSession from '../models/RevisionSession.js';
import MockInterviewSession from '../models/MockInterviewSession.js';
import TopicClassPlan from '../models/TopicClassPlan.js';
import TestAttempt from '../models/TestAttempt.js';
import TrainerAssessment from '../models/TrainerAssessment.js';
import BatchAnnouncement from '../models/BatchAnnouncement.js';
import SubjectPod from '../models/SubjectPod.js';
import Trainer from '../models/Trainer.js';
import Student from '../models/Student.js';
import StudentRequest from '../models/StudentRequest.js';
import CorporatePartner from '../models/CorporatePartner.js';
import AppSetting from '../models/AppSetting.js';
import { loadPortalSettings } from './studentExplore.js';
import { parseSlot, runsOn } from './topicAllocation.js';
import { studentPackageTests } from '../utils/testPackages.js';
import { loadScheduled, scheduledStatus, sessionOpenTo, isForStudent, SESSION_TYPES } from '../utils/classSchedule.js';
import { regularReplaced } from '../utils/trainerAvailability.js';

// ============================================================================
// STUDENT PORTAL — items that were missing from the 8 student sections
//   GET  /student-portal/hub/today        today's classes, 7-day schedule, today's tasks,
//                                          announcements, upcoming exams & mock interviews
//   GET  /student-portal/hub/attendance    daily · subject-wise · online/offline · live minutes ·
//                                          missed · additional & revision attendance · eligibility
//   GET  /student-portal/hub/progress      additional & repeated classes, learning history,
//                                          weak subjects, personalised recommendations
//   GET  /student-portal/hub/exams         performance history, All India exams, chapter-wise vs
//                                          full-length, incorrect-answer review, bookmarked questions
//   POST /student-portal/hub/bookmarks     bookmark / un-bookmark a test question
//   GET  /student-portal/hub/trainers      subject-specific, practical & revision trainers
// ============================================================================

const IST = 330;
// 'Non-certified' also contains "certified" — match the real thing only
const isCert = (v) => v === true || (/certified/i.test(String(v || '')) && !/non[\s-]?certified/i.test(String(v || '')));
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const istNowMin = () => { const x = new Date(Date.now() + IST * 60000); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const shiftYmd = (ymd, days) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + days * 864e5).toISOString().slice(0, 10);
const fmtClock = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const ELIGIBILITY_PCT = 75;
const PRESENT = /present|late/i;

// Subject buckets used for subject-wise views (from class topic / question chapter)
const SUBJECTS = [
  ['Anatomy & Physiology', /anatom|physiolog|body system|terminolog/i],
  ['CPT — Procedure Coding', /\bcpt\b|procedure|surgery|e\/?m|evaluation and management|modifier|radiology|patholog|anesthes/i],
  ['ICD — Diagnosis Coding', /\bicd\b|diagnos|neoplasm|diabet|injur|poison|pregnan|chapter \d/i],
  ['HCPCS', /hcpcs|level ii|dme/i],
  ['Medical Billing & RCM', /billing|rcm|revenue cycle|claim|denial|insurance|payer/i],
  ['Auditing & Quality', /audit|quality|compliance|hipaa|cpma/i],
  ['Guidelines & Conventions', /guideline|convention|ncci|mue/i]
];
const subjectOf = (text = '') => (SUBJECTS.find(([, rx]) => rx.test(String(text))) || ['Other topics'])[0];

export function registerStudentHubRoutes(router, { findPortalStudent, studentBatchOf, batchMatchKey, pushNotification, notifyStudent, canEditPolicies }) {
  const BookmarkSchema = new mongoose.Schema({
    studentId: { type: String, required: true, index: true },
    assessmentId: { type: String, required: true },
    qIndex: { type: Number, required: true },
    question: { type: String, default: '' },
    testName: { type: String, default: '' },
    note: { type: String, default: '' }
  }, { timestamps: true });
  BookmarkSchema.index({ studentId: 1, assessmentId: 1, qIndex: 1 }, { unique: true });
  const QuestionBookmark = mongoose.models.StudentQuestionBookmark || mongoose.model('StudentQuestionBookmark', BookmarkSchema);

  const me = async (req) => {
    if (req.user?.department !== 'student') throw httpErr(403, 'Student portal only');
    const st = await findPortalStudent({ studentId: req.user?.studentId, email: req.user?.email });
    if (!st) throw httpErr(404, 'Student record not found');
    return st;
  };
  const keysOf = (st) => [st.studentId, String(st._id)].filter(Boolean);
  const markOf = (records, st) => { for (const k of keysOf(st)) { const v = records?.[k] ?? (records instanceof Map ? records.get(k) : undefined); if (v) return String(v); } return ''; };
  const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });

  async function ownBatch(st) {
    const name = classBatchOf(st);
    if (!name) return null;
    return Batch.findOne({ $or: [{ batchName: name }, { batchKey: batchMatchKey(name) }] }).lean();
  }

  // ---- 1. Today & upcoming ------------------------------------------------
  router.get('/student-portal/hub/today', async (req, res) => {
    try {
      const st = await me(req);
      const today = istYmd();
      const until = shiftYmd(today, 6);
      const batchName = classBatchOf(st);
      const key = batchMatchKey(batchName);
      const [batch, scheduled, syl, plans, joins, revisions, mocks, running, anns] = await Promise.all([
        ownBatch(st),
        loadScheduled(today, until),
        key ? BatchSyllabus.findOne({ batchKey: key }).select('modules course').lean() : null,
        key ? TopicClassPlan.find({ date: { $gte: today, $lte: until }, status: { $in: ['planned', 'live'] }, 'batches.batchKey': key }).lean() : [],
        ClassJoinRequest.find({ studentId: st.studentId, date: { $gte: today, $lte: until }, status: 'accepted' }).lean(),
        RevisionSession.find({ date: { $gte: today, $lte: until }, status: 'scheduled', 'students.studentId': st.studentId }).lean(),
        MockInterviewSession.find({ studentId: st.studentId, date: { $gte: today, $lte: shiftYmd(today, 30) }, status: { $in: ['scheduled', 'live'] } }).lean(),
        batchName ? LiveClassSession.find({ isLive: true, classroomMode: { $ne: true }, $or: [{ batch: batchName }, { combinedBatches: batchName }] }).select('trainerName topic startedAt scheduledClassId onlyStudents').lean() : [],
        key ? BatchAnnouncement.find({ batchKey: key }).sort({ createdAt: -1 }).limit(6).lean() : []
      ]);
      const liveNow = running.filter((l) => sessionOpenTo(l, st.studentId));
      const forMe = scheduled.filter((s) => s.status !== 'cancelled' && isForStudent(s, st.studentId, key));
      const slot = parseSlot(batch?.scheduledTime || st.batchTiming || '');
      const nextModules = (await batchModules(syl, await batchCourse({ batch: batchName, saved: [batch?.course, syl?.course], students: [st.course] }))).filter((m) => !m.done).map((m) => m.name);
      const items = [];
      let moduleIdx = 0;
      for (let d = today; d <= until; d = shiftYmd(d, 1)) {
        const plan = plans.find((p) => p.date === d);
        if (plan) {
          items.push({ date: d, startMin: plan.startMin, time: `${fmtClock(plan.startMin)} – ${fmtClock(plan.endMin)}`, kind: 'Combined topic class', title: plan.topic, with: plan.trainerName, live: plan.status === 'live' });
        } else if (batch && slot && runsOn(batch.days, d) && (!batch.endDate || batch.endDate >= d) && !regularReplaced(scheduled, key, d, slot)) {
          items.push({ date: d, startMin: slot.startMin, time: `${fmtClock(slot.startMin)} – ${fmtClock(slot.endMin)}`, kind: batch.mode === 'Classroom' ? 'Classroom class' : 'Online class', title: nextModules[moduleIdx] || batchName, with: batch.trainerName || st.trainerName || '', live: d === today && liveNow.some((l) => !l.scheduledClassId) });
          moduleIdx += 1;
        }
        // Classes scheduled on the Trainer Calendar
        forMe.filter((s) => s.date === d).forEach((s) => {
          const state = scheduledStatus(s, liveNow.find((l) => l.scheduledClassId === String(s._id)) || (s.liveSessionId ? { isLive: false } : null));
          items.push({ date: d, startMin: s.startMin, endMin: s.endMin, time: `${fmtClock(s.startMin)} – ${fmtClock(s.endMin)}`, kind: SESSION_TYPES[s.sessionType] + (s.provider === 'classroom' ? ' · Offline' : ' · Online'), title: s.topic, with: s.trainerName, live: state === 'live' });
        });
        joins.filter((j) => j.date === d).forEach((j) => items.push({ date: d, startMin: j.startMin ?? 0, time: Number.isFinite(j.startMin) ? `${fmtClock(j.startMin)} – ${fmtClock(j.endMin ?? j.startMin + 120)}` : '', kind: 'Extra class (approved)', title: j.batch, with: j.trainerName }));
        revisions.filter((r) => r.date === d).forEach((r) => items.push({ date: d, startMin: r.startMin ?? 0, time: Number.isFinite(r.startMin) ? `${fmtClock(r.startMin)} – ${fmtClock(r.startMin + (r.durationMin || 60))}` : '', kind: 'Revision session', title: r.title || r.topic, with: r.trainerName || r.expertName || '' }));
        mocks.filter((m) => m.date === d).forEach((m) => items.push({ date: d, startMin: m.startMin ?? 0, time: Number.isFinite(m.startMin) ? fmtClock(m.startMin) : '', kind: 'Mock interview', title: m.focus || 'Mock interview', with: m.interviewerName }));
      }
      items.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
      const nowMin = istNowMin();

      // Today's tasks: pending tests, revision, practice
      const tasks = [];
      try {
        const { tests } = await studentPackageTests(st, 'name level allocated allocateOnly openDate closeDate');
        const done = new Set((await TestAttempt.find({ studentId: st.studentId, status: 'submitted' }).select('assessmentId').lean()).map((a) => String(a.assessmentId)));
        const open = tests.filter((t) => !done.has(String(t._id)) && ((!t.level && !t.allocateOnly) || (t.allocated || []).some((x) => x.studentId === st.studentId))
          && (!t.openDate || String(t.openDate).slice(0, 10) <= today) && (!t.closeDate || String(t.closeDate).slice(0, 10) >= today));
        open.slice(0, 5).forEach((t) => tasks.push({ kind: 'test', title: `Take: ${t.name}${t.level ? ` (Level ${t.level})` : ''}`, go: 'test-series', due: t.closeDate ? String(t.closeDate).slice(0, 10) : '' }));
      } catch (_) { /* test series optional */ }
      tasks.push({ kind: 'practice', title: 'Daily practice questions — 10 questions', go: 'lms' });
      revisions.filter((r) => r.date === today).forEach((r) => tasks.push({ kind: 'revision', title: `Attend revision: ${r.title || r.topic}`, go: 'revision' }));
      if (nextModules[0]) tasks.push({ kind: 'prepare', title: `Prepare for "${nextModules[0]}" (next topic)`, go: 'lms' });

      res.json({
        today,
        liveNow: liveNow.map((l) => ({ trainerName: l.trainerName, topic: l.topic })),
        todayClasses: items.filter((i) => i.date === today).map((i) => ({ ...i, over: (i.endMin ? i.endMin <= nowMin : Boolean(slot) && i.startMin + 120 < nowMin) && !i.live })),
        upcoming: items.filter((i) => i.date > today).slice(0, 12),
        tasks,
        announcements: anns.map((a) => ({ title: a.title, message: a.message, by: a.trainerName, at: a.createdAt })),
        exams: [
          ...(st.examDate ? [{ kind: 'Certification exam', title: `${st.course || 'Certification'} exam`, date: String(st.examDate).slice(0, 10), status: st.examStatus || '' }] : []),
          ...mocks.map((m) => ({ kind: 'Mock interview', title: m.focus || 'Mock interview', date: m.date, time: Number.isFinite(m.startMin) ? fmtClock(m.startMin) : '', with: m.interviewerName }))
        ].sort((a, b) => a.date.localeCompare(b.date)),
        fee: { pending: st.pendingBalance || 0, nextDueDate: st.nextDueDate || '', status: st.feeStatus || '' }
      });
    } catch (e) { fail(res, e); }
  });

  // ---- 7. Attendance management -------------------------------------------
  router.get('/student-portal/hub/attendance', async (req, res) => {
    try {
      const st = await me(req);
      const days = Math.min(365, Math.max(30, parseInt(req.query.days, 10) || 120));
      const from = shiftYmd(istYmd(), -days);
      const batchName = classBatchOf(st);
      const key = batchMatchKey(batchName);
      const [att, sessions, joins, revisions] = await Promise.all([
        ClassAttendance.find({ date: { $gte: from } }).select('batch date topic trainerName records').lean(),
        LiveClassSession.find({ startedAt: { $gte: new Date(`${from}T00:00:00+05:30`) }, 'joins.studentId': st.studentId }).select('batch combinedBatches topic trainerName startedAt endedAt joins').lean(),
        ClassJoinRequest.find({ studentId: st.studentId, status: 'accepted', date: { $gte: from } }).lean(),
        RevisionSession.find({ date: { $gte: from }, 'students.studentId': st.studentId }).select('title topic date trainerName students status type').lean()
      ]);
      const mine = att.map((a) => ({ ...a, mark: markOf(a.records, st) })).filter((a) => a.mark);
      const liveBy = new Map();
      for (const s of sessions) {
        const j = (s.joins || []).find((x) => x.studentId === st.studentId);
        const d = istYmd(s.startedAt);
        liveBy.set(`${d}|${batchMatchKey(s.batch)}`, { minutes: j?.durationMinutes || 0, combined: (s.combinedBatches || []).length > 0 });
        (s.combinedBatches || []).forEach((b) => liveBy.set(`${d}|${batchMatchKey(b)}`, { minutes: j?.durationMinutes || 0, combined: true }));
      }
      const daily = mine.map((a) => {
        const own = batchMatchKey(a.batch) === key;
        const live = liveBy.get(`${a.date}|${batchMatchKey(a.batch)}`);
        return {
          date: a.date, batch: a.batch, topic: a.topic || '', subject: subjectOf(a.topic), trainer: a.trainerName || '', status: a.mark,
          mode: live ? 'Online' : 'Offline', liveMinutes: live?.minutes ?? null, type: own ? 'Regular' : 'Additional'
        };
      }).sort((a, b) => b.date.localeCompare(a.date));
      const regular = daily.filter((d) => d.type === 'Regular');
      const attended = regular.filter((d) => PRESENT.test(d.status)).length;
      const overall = pct(attended, regular.length);
      const bySubject = new Map();
      regular.forEach((d) => { const s = bySubject.get(d.subject) || { subject: d.subject, classes: 0, attended: 0 }; s.classes += 1; if (PRESENT.test(d.status)) s.attended += 1; bySubject.set(d.subject, s); });
      const modeSplit = ['Online', 'Offline'].map((m) => { const l = regular.filter((d) => d.mode === m); return { mode: m, classes: l.length, attended: l.filter((d) => PRESENT.test(d.status)).length, pct: pct(l.filter((d) => PRESENT.test(d.status)).length, l.length) }; });
      const liveMins = daily.filter((d) => d.liveMinutes != null);
      const revisionRows = revisions.map((r) => {
        const s = (r.students || []).find((x) => x.studentId === st.studentId);
        return { date: r.date, title: r.title || r.topic, trainer: r.trainerName || '', status: s?.attendance || (r.status === 'completed' ? 'Not marked' : 'Upcoming'), type: r.type };
      }).sort((a, b) => b.date.localeCompare(a.date));
      const alerts = [];
      if (overall !== null && overall < ELIGIBILITY_PCT) alerts.push({ level: 'red', text: `Your attendance is ${overall}% — below the ${ELIGIBILITY_PCT}% needed for exam / certificate eligibility. Attend every class and the revision sessions to recover.` });
      else if (overall !== null && overall < ELIGIBILITY_PCT + 5) alerts.push({ level: 'amber', text: `Your attendance is ${overall}% — close to the ${ELIGIBILITY_PCT}% eligibility line. Avoid missing classes.` });
      [...bySubject.values()].filter((s) => s.classes >= 3 && pct(s.attended, s.classes) < ELIGIBILITY_PCT)
        .forEach((s) => alerts.push({ level: 'amber', text: `${s.subject}: ${pct(s.attended, s.classes)}% attendance — catch up with recordings or a revision class.` }));
      const recentMissed = regular.filter((d) => !PRESENT.test(d.status)).slice(0, 3).length;
      if (recentMissed >= 3) alerts.push({ level: 'amber', text: 'You have missed several recent classes — ask your trainer for a missed-topic revision session.' });
      res.json({
        from, eligibilityPct: ELIGIBILITY_PCT,
        totals: {
          classes: regular.length, attended, missed: regular.length - attended, pct: overall,
          liveMinutes: liveMins.reduce((n, d) => n + (d.liveMinutes || 0), 0), avgLiveMinutes: liveMins.length ? Math.round(liveMins.reduce((n, d) => n + (d.liveMinutes || 0), 0) / liveMins.length) : null,
          additional: daily.filter((d) => d.type === 'Additional').length + joins.filter((j) => j.joinedAt).length,
          revision: revisionRows.filter((r) => /present|attended|late/i.test(r.status)).length,
          eligible: overall === null ? null : overall >= ELIGIBILITY_PCT
        },
        alerts, bySubject: [...bySubject.values()].map((s) => ({ ...s, pct: pct(s.attended, s.classes) })).sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0)),
        modeSplit, daily: daily.slice(0, 200), missed: regular.filter((d) => !PRESENT.test(d.status)).slice(0, 50),
        additional: daily.filter((d) => d.type === 'Additional'), revision: revisionRows
      });
    } catch (e) { fail(res, e); }
  });

  // ---- 5. Additional progress views --------------------------------------
  router.get('/student-portal/hub/progress', async (req, res) => {
    try {
      const st = await me(req);
      const batchName = classBatchOf(st);
      const key = batchMatchKey(batchName);
      const [syl, att, attempts, revisions, joins] = await Promise.all([
        key ? BatchSyllabus.findOne({ batchKey: key }).lean() : null,
        ClassAttendance.find({ date: { $gte: shiftYmd(istYmd(), -365) } }).select('batch date topic trainerName records').lean(),
        TestAttempt.find({ studentId: st.studentId, status: 'submitted' }).select('assessmentId score totalMarks submittedAt chapterScores').sort({ submittedAt: -1 }).limit(200).lean(),
        RevisionSession.find({ 'students.studentId': st.studentId }).select('title topic date trainerName type status').lean(),
        ClassJoinRequest.find({ studentId: st.studentId, status: 'accepted' }).select('batch date trainerName joinedAt').lean()
      ]);
      const mine = att.map((a) => ({ ...a, mark: markOf(a.records, st) })).filter((a) => a.mark);
      const tests = attempts.length ? await TrainerAssessment.find({ _id: { $in: [...new Set(attempts.map((a) => String(a.assessmentId)))] } }).select('name level').lean() : [];
      const tName = new Map(tests.map((t) => [String(t._id), t]));
      // Repeated topics (taught to the student more than once) and additional classes
      const topicCount = new Map();
      mine.filter((a) => PRESENT.test(a.mark) && a.topic).forEach((a) => topicCount.set(norm(a.topic), { topic: a.topic, n: (topicCount.get(norm(a.topic))?.n || 0) + 1 }));
      const repeated = [...topicCount.values()].filter((x) => x.n > 1).map((x) => ({ topic: x.topic, times: x.n }));
      const additional = [
        ...mine.filter((a) => batchMatchKey(a.batch) !== key && PRESENT.test(a.mark)).map((a) => ({ date: a.date, batch: a.batch, topic: a.topic, trainer: a.trainerName })),
        ...joins.filter((j) => j.joinedAt && !mine.some((a) => a.date === j.date && batchMatchKey(a.batch) === batchMatchKey(j.batch))).map((j) => ({ date: j.date, batch: j.batch, topic: '', trainer: j.trainerName }))
      ].sort((a, b) => b.date.localeCompare(a.date));
      // Weak subjects from test chapter scores
      const chap = new Map();
      attempts.forEach((a) => Object.entries(a.chapterScores || {}).forEach(([c, v]) => {
        const got = typeof v === 'object' ? (v.earnedMarks ?? v.correctCount ?? v.correct ?? 0) : Number(v) || 0;
        const tot = typeof v === 'object' ? (v.totalMarks ?? v.totalQuestions ?? v.total ?? 0) : 0;
        const s = subjectOf(c);
        const row = chap.get(s) || { subject: s, correct: 0, total: 0, chapters: new Set() };
        row.correct += got; row.total += tot; row.chapters.add(c); chap.set(s, row);
      }));
      const subjects = [...chap.values()].filter((r) => r.total > 0).map((r) => ({ subject: r.subject, pct: pct(r.correct, r.total), chapters: [...r.chapters].slice(0, 6) })).sort((a, b) => a.pct - b.pct);
      const weak = subjects.filter((s) => s.pct < 60);
      // Learning history (newest first)
      const history = [
        ...mine.map((a) => ({ date: a.date, kind: PRESENT.test(a.mark) ? 'Class attended' : 'Class missed', text: a.topic || a.batch, tone: PRESENT.test(a.mark) ? 'green' : 'red' })),
        ...attempts.map((a) => ({ date: istYmd(a.submittedAt), kind: 'Test taken', text: `${tName.get(String(a.assessmentId))?.name || 'Test'} — ${pct(a.score, a.totalMarks) ?? 0}%`, tone: pct(a.score, a.totalMarks) >= 60 ? 'blue' : 'amber' })),
        ...revisions.map((r) => ({ date: r.date, kind: 'Revision session', text: r.title || r.topic, tone: 'violet' })),
        ...(syl?.modules || []).filter((m) => m.done && m.doneAt).map((m) => ({ date: istYmd(m.doneAt), kind: 'Batch completed module', text: m.name, tone: 'gray' }))
      ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 120);
      // Personalised recommendations
      const recs = [];
      const missedTopics = mine.filter((a) => !PRESENT.test(a.mark) && a.topic && !topicCount.has(norm(a.topic))).map((a) => a.topic);
      if (missedTopics.length) recs.push({ title: `Catch up ${missedTopics.length} missed topic${missedTopics.length === 1 ? '' : 's'}`, detail: `${[...new Set(missedTopics)].slice(0, 4).join(', ')} — watch the class recording or request a seat in another batch's class from All India Classes.`, go: 'classes' });
      weak.slice(0, 3).forEach((w) => recs.push({ title: `Strengthen ${w.subject} (${w.pct}%)`, detail: `Practise questions on ${w.chapters.slice(0, 3).join(', ') || w.subject} and review your incorrect answers.`, go: 'test-series' }));
      if (!attempts.length) recs.push({ title: 'Take your first practice test', detail: 'Start with Level 1 Class Practice in Test Series.', go: 'test-series' });
      const pend = (await batchModules(syl, await batchCourse({ batch: classBatchOf(st), saved: [syl?.course], students: [st.course] }))).filter((m) => !m.done);
      if (pend[0]) recs.push({ title: `Prepare for "${pend[0].name}"`, detail: 'Read the material in My Learning before the next class.', go: 'lms' });
      if (typeof st.attendancePct === 'number' && st.attendancePct < ELIGIBILITY_PCT) recs.push({ title: 'Improve attendance', detail: `You are at ${Math.round(st.attendancePct)}% — ${ELIGIBILITY_PCT}% is needed for eligibility.`, go: 'classes' });
      res.json({ additional, repeated, revisions: revisions.map((r) => ({ date: r.date, title: r.title || r.topic, trainer: r.trainerName, status: r.status })), subjects, weak, history, recommendations: recs });
    } catch (e) { fail(res, e); }
  });

  // ---- 6. Practice & examinations extras ----------------------------------
  router.get('/student-portal/hub/exams', async (req, res) => {
    try {
      const st = await me(req);
      const attempts = await TestAttempt.find({ studentId: st.studentId, status: 'submitted' }).sort({ submittedAt: -1 }).limit(100).lean();
      const ids = [...new Set(attempts.map((a) => String(a.assessmentId)))];
      const tests = ids.length ? await TrainerAssessment.find({ _id: { $in: ids } }).select('name level batch seriesId publishResult totalMarks questions').lean() : [];
      const tById = new Map(tests.map((t) => [String(t._id), t]));
      const bookmarks = await QuestionBookmark.find({ studentId: st.studentId }).sort({ createdAt: -1 }).lean();
      const bm = new Set(bookmarks.map((b) => `${b.assessmentId}|${b.qIndex}`));
      const kindOf = (t) => {
        const n = (t?.questions || []).length;
        if (!t?.batch || /all ?india/i.test(t?.name || '')) return 'All India exam';
        if (n >= 50 || /full|mock|grand/i.test(t?.name || '')) return 'Full-length mock';
        if (/chapter|topic|unit/i.test(t?.name || '') || n <= 25) return 'Chapter-wise test';
        return 'Practice test';
      };
      const history = attempts.map((a) => {
        const t = tById.get(String(a.assessmentId));
        return { attemptId: String(a._id), assessmentId: String(a.assessmentId), test: t?.name || 'Test', kind: kindOf(t), level: t?.level || 0, date: istYmd(a.submittedAt), score: a.score, total: a.totalMarks, pct: pct(a.score, a.totalMarks), correct: a.correct };
      });
      const incorrect = [];
      const seen = new Set();
      for (const a of attempts) {
        const t = tById.get(String(a.assessmentId));
        if (!t || t.publishResult === false) continue; // results not released yet
        (t.questions || []).forEach((q, i) => {
          const given = (a.answers || [])[i];
          const k = `${a.assessmentId}|${i}`;
          if (given === undefined || given === -1 || given === q.answer || seen.has(k)) return;
          seen.add(k);
          if (incorrect.length >= 200) return;
          incorrect.push({
            assessmentId: String(a.assessmentId), qIndex: i, test: t.name, date: istYmd(a.submittedAt), chapter: q.chapter || q.topic || '', subject: subjectOf(`${q.subject || ''} ${q.chapter || ''} ${q.topic || ''}`),
            question: String(q.q || '').replace(/<[^>]+>/g, ' ').trim(), options: q.options || [], yourAnswer: given, correctAnswer: q.answer,
            rationale: String(q.rationale || '').replace(/<[^>]+>/g, ' ').trim(), bookmarked: bm.has(k)
          });
        });
      }
      const qOf = (b) => { const t = tById.get(b.assessmentId); const q = t?.questions?.[b.qIndex]; return q ? { question: String(q.q || '').replace(/<[^>]+>/g, ' ').trim() || b.question, options: q.options || [], correctAnswer: t.publishResult === false ? null : q.answer, rationale: t.publishResult === false ? '' : String(q.rationale || '').replace(/<[^>]+>/g, ' ').trim() } : { question: b.question, options: [], correctAnswer: null, rationale: '' }; };
      const byKind = ['All India exam', 'Full-length mock', 'Chapter-wise test', 'Practice test'].map((k) => {
        const l = history.filter((h) => h.kind === k);
        return { kind: k, attempts: l.length, avg: l.length ? Math.round(l.reduce((n, h) => n + (h.pct || 0), 0) / l.length) : null, best: l.length ? Math.max(...l.map((h) => h.pct || 0)) : null };
      });
      res.json({
        history, byKind, incorrect,
        bookmarks: bookmarks.map((b) => ({ assessmentId: b.assessmentId, qIndex: b.qIndex, test: b.testName, note: b.note, at: b.createdAt, ...qOf(b) }))
      });
    } catch (e) { fail(res, e); }
  });

  router.post('/student-portal/hub/bookmarks', async (req, res) => {
    try {
      const st = await me(req);
      const { assessmentId, qIndex, note = '' } = req.body || {};
      if (!mongoose.isValidObjectId(assessmentId) || !Number.isInteger(Number(qIndex))) throw httpErr(400, 'assessmentId and qIndex are required');
      const done = await TestAttempt.exists({ studentId: st.studentId, assessmentId: String(assessmentId), status: 'submitted' });
      if (!done) throw httpErr(403, 'You can bookmark questions only from tests you have taken.');
      const filter = { studentId: st.studentId, assessmentId: String(assessmentId), qIndex: Number(qIndex) };
      const existing = await QuestionBookmark.findOne(filter);
      if (existing && !req.body?.keep) { await existing.deleteOne(); return res.json({ bookmarked: false }); }
      const t = await TrainerAssessment.findById(assessmentId).select('name questions').lean();
      const q = t?.questions?.[Number(qIndex)];
      await QuestionBookmark.findOneAndUpdate(filter, { $set: { ...filter, testName: t?.name || '', question: String(q?.q || '').replace(/<[^>]+>/g, ' ').trim().slice(0, 500), note: String(note).slice(0, 300) } }, { upsert: true });
      res.json({ bookmarked: true });
    } catch (e) { fail(res, e); }
  });

  // ---- 3. Subject-specific, practical & revision trainers -----------------
  router.get('/student-portal/hub/trainers', async (req, res) => {
    try {
      const st = await me(req);
      const course = norm(st.course || '');
      const [pods, revisions, mocks] = await Promise.all([
        SubjectPod.find({ active: { $ne: false } }).lean(),
        RevisionSession.find({ 'students.studentId': st.studentId }).select('trainerId trainerName expertName title type date').sort({ date: -1 }).limit(50).lean(),
        MockInterviewSession.find({ studentId: st.studentId }).select('interviewerId interviewerName interviewerBranch date status').sort({ date: -1 }).limit(20).lean()
      ]);
      const relevant = pods.filter((p) => !course || !p.subject || norm(p.subject).length < 3 || course.includes(norm(p.subject).slice(0, 4)) || ['anatomy', 'icd', 'cpt', 'hcpcs', 'billing', 'audit'].some((k) => norm(`${p.name} ${p.subject}`).includes(k)));
      const tIds = [...new Set([...relevant.flatMap((p) => [p.leadTrainerId, ...(p.trainers || []).map((t) => t.trainerId || t)]), ...revisions.map((r) => r.trainerId), ...mocks.map((m) => m.interviewerId)].filter(Boolean).map(String))];
      const trainers = tIds.length ? await Trainer.find({ trainerId: { $in: tIds } }).select('trainerId trainerName branchName languages expertCourse specialization experienceLevel').lean() : [];
      const tv = (id, fallbackName = '') => { const t = trainers.find((x) => x.trainerId === id); return t ? { trainerId: t.trainerId, name: t.trainerName, branch: t.branchName || '', languages: t.languages || [], expertise: [t.expertCourse, t.specialization].filter(Boolean).join(' · '), experience: t.experienceLevel || '' } : { trainerId: id, name: fallbackName }; };
      const uniq = (arr) => arr.filter((x, i) => x.trainerId && arr.findIndex((y) => y.trainerId === x.trainerId && y.role === x.role) === i);
      res.json({
        subject: uniq(relevant.flatMap((p) => [
          ...(p.leadTrainerId ? [{ ...tv(p.leadTrainerId, p.leadTrainerName), role: `${p.subject || p.name} — pod lead` }] : []),
          ...(p.trainers || []).map((t) => ({ ...tv(t.trainerId || t, t.trainerName || ''), role: `${p.subject || p.name}` }))
        ])),
        revision: uniq(revisions.filter((r) => r.trainerId).map((r) => ({ ...tv(r.trainerId, r.trainerName), role: { cpc_revision: 'CPC revision', missed_topic: 'Missed-topic class', interview_excellence: 'Interview excellence', expert: 'Expert session' }[r.type] || 'Revision', last: r.date }))),
        practical: uniq(mocks.filter((m) => m.interviewerId).map((m) => ({ ...tv(m.interviewerId, m.interviewerName), role: 'Practical / mock interview', last: m.date })))
      });
    } catch (e) { fail(res, e); }
  });
  // ---- 9. Revision & Interview Excellence programmes (open registration) ----
  const REV_TYPES = { cpc_revision: 'Monthly CPC Revision', interview_excellence: 'Interview Excellence', missed_topic: 'Missed-topic recovery', expert: 'Expert / special class' };
  const REV_CAP = 60;
  router.get('/student-portal/hub/revision-programmes', async (req, res) => {
    try {
      const st = await me(req);
      const today = istYmd();
      const fam = norm(String(st.course || '').replace(/\b(beginner|intermediate|advanced|online|classroom)\b/ig, ''));
      const [upcoming, mine] = await Promise.all([
        RevisionSession.find({ date: { $gte: today, $lte: shiftYmd(today, 45) }, status: 'scheduled' }).sort({ date: 1, startMin: 1 }).limit(100).lean(),
        RevisionSession.find({ 'students.studentId': st.studentId }).select('date type status students title').lean()
      ]);
      const programmes = upcoming.filter((r) => !r.course || !fam || norm(r.course).includes(fam.slice(0, 3)) || fam.includes(norm(r.course).slice(0, 3)))
        .map((r) => {
          const registered = (r.students || []).some((x) => x.studentId === st.studentId);
          return {
            id: String(r._id), title: r.title || r.topic, topic: r.topic || '', type: r.type, typeLabel: REV_TYPES[r.type] || 'Revision', date: r.date,
            time: Number.isFinite(r.startMin) ? `${fmtClock(r.startMin)} – ${fmtClock(r.startMin + (r.durationMin || 60))}` : '', mode: r.mode || 'online',
            trainer: r.trainerName || r.expertName || '', seats: Math.max(0, REV_CAP - (r.students || []).length), registered,
            open: ['cpc_revision', 'interview_excellence', 'expert'].includes(r.type) || registered
          };
        }).filter((p) => p.open);
      const done = mine.filter((r) => r.date < today || r.status === 'completed');
      const attended = done.filter((r) => /present|attended|late/i.test((r.students || []).find((x) => x.studentId === st.studentId)?.attendance || '')).length;
      res.json({
        programmes,
        participation: { registered: mine.length, completed: done.length, attended, byType: Object.entries(REV_TYPES).map(([k, l]) => ({ type: l, count: mine.filter((r) => r.type === k).length })) }
      });
    } catch (e) { fail(res, e); }
  });
  router.post('/student-portal/hub/revision-programmes/:id/register', async (req, res) => {
    try {
      const st = await me(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid session');
      const r = await RevisionSession.findById(req.params.id);
      if (!r || r.status !== 'scheduled') throw httpErr(404, 'This session is not open any more.');
      if (!['cpc_revision', 'interview_excellence', 'expert'].includes(r.type)) throw httpErr(403, 'Your trainer adds students to this session.');
      if ((r.students || []).some((x) => x.studentId === st.studentId)) return res.json({ registered: true });
      if ((r.students || []).length >= REV_CAP) throw httpErr(409, 'This session is full.');
      r.students.push({ studentId: st.studentId, name: st.name, batch: studentBatchOf(st), reason: 'Self-registered' });
      await r.save();
      if (pushNotification && r.trainerId) pushNotification({ audience: 'trainer', recipientId: r.trainerId, recipientName: r.trainerName, type: 'revision', title: `${st.name} registered for ${r.title || r.topic}`, message: `${st.name} (${studentBatchOf(st) || st.course}) registered for your session on ${r.date}.`, createdBy: st.name }).catch(() => {});
      res.json({ registered: true });
    } catch (e) { fail(res, e); }
  });

  // ---- 11, 13, 14, 15, 16: certification, placement, store, fees, referrals ----
  router.get('/student-portal/hub/career', async (req, res) => {
    try {
      const st = await me(req);
      const phone = String(st.phone || '').replace(/\D/g, '').slice(-10);
      const [enrolments, requests, partners] = await Promise.all([
        Student.find({ $or: [...(phone.length === 10 ? [{ phone: new RegExp(`${phone}$`) }] : []), ...(st.email ? [{ email: String(st.email).toLowerCase() }] : [])] })
          .select('studentId course mode batchName batchId trainerId trainerName branch registeredAt createdAt feeStatus pendingBalance syllabusProgressPct certified').lean(),
        StudentRequest.find({ studentId: st.studentId }).sort({ createdAt: -1 }).limit(200).lean(),
        CorporatePartner.find({ activeVacancies: { $gt: 0 } }).select('name city type hiring activeVacancies trainingInterest').sort({ activeVacancies: -1 }).limit(40).lean()
      ]);
      const reqView = (r) => ({ id: String(r._id), type: r.type, subject: r.subject || '', status: r.status || 'Open', at: r.createdAt, details: r.details || {}, reply: r.reply || r.response || '' });
      const interviews = (st.interviews || []).map((i) => ({ company: i.company || i.companyName || '', role: i.role || '', date: i.date || i.interviewDate || '', round: i.round || '', status: i.status || i.result || '', feedback: i.feedback || i.remarks || '' }));
      const rejected = interviews.filter((i) => /reject|not selected|fail|declin/i.test(i.status));
      const before = Number(st.feeBeforeOffer) || 0;
      const discount = Number(st.feeOfferDiscount) || (before && st.courseFee ? Math.max(0, before - Number(st.courseFee)) : 0);
      const fee = Number(st.courseFee || st.feeAmount) || 0;
      const paid = Number(st.paidAmount) || 0;
      const pending = Math.max(0, Number(st.pendingBalance ?? fee - paid) || 0);
      const nInst = Number(String(st.paymentPlan || '').match(/(\d+)/)?.[1]) || (pending > 0 ? 2 : 1);
      const instalments = [];
      if (pending > 0) {
        const remaining = Math.max(1, nInst - Math.max(0, (st.receipts || []).length));
        const each = Math.ceil(pending / remaining);
        let due = st.nextDueDate && /^\d{4}-\d{2}-\d{2}/.test(String(st.nextDueDate)) ? String(st.nextDueDate).slice(0, 10) : '';
        for (let i = 0; i < remaining; i += 1) {
          instalments.push({ no: (st.receipts || []).length + i + 1, amount: i === remaining - 1 ? pending - each * (remaining - 1) : each, due: due || 'To be confirmed by HR' });
          if (due) { const d = new Date(`${due}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); due = d.toISOString().slice(0, 10); }
        }
      }
      const code = `TF-${String(st.studentId || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`;
      const wallet = Number(st.rewardPoints) || 0;
      res.json({
        certification: {
          course: st.course, examStatus: st.examStatus || '', examDate: st.examDate ? String(st.examDate).slice(0, 10) : '', certified: isCert(st.certified),
          examFee: Number(st.examFee) || 0, examPaidWithCourseFee: Boolean(st.examPaidWithCourseFee), examTransactionId: st.examTransactionId || '',
          examApproved: Boolean(st.examApprovedByTrainer), syllabusPct: typeof st.syllabusProgressPct === 'number' ? Math.round(st.syllabusProgressPct) : null,
          attendancePct: typeof st.attendancePct === 'number' ? Math.round(st.attendancePct) : null, feeCleared: pending === 0,
          certificates: (st.certificates || []).length, examRequests: requests.filter((r) => r.type === 'exam_booking').map(reqView)
        },
        placement: {
          status: st.placementStatus || '', company: st.placementCompany || '', role: st.placementRole || '', package: st.placementPackage || '',
          stage: st.placementStage || '', interviews, rejected,
          applications: requests.filter((r) => r.type === 'job_application').map(reqView),
          partners: partners.map((p) => ({ id: String(p._id), name: p.name, city: p.city || '', type: p.type || '', vacancies: p.activeVacancies || 0, hiring: p.hiring || '' }))
        },
        enrolments: enrolments.map((e) => ({ studentId: e.studentId, course: e.course, mode: e.mode, batch: allocatedBatchOf(e), branch: e.branch || '', since: istYmd(e.registeredAt || e.createdAt || new Date()), feeStatus: e.feeStatus || '', progress: e.syllabusProgressPct ?? null, certified: isCert(e.certified), current: e.studentId === st.studentId })),
        purchases: requests.filter((r) => r.type === 'course_enrollment').map(reqView),
        fee: { total: fee, beforeOffer: before, discount, offerName: st.feeOfferName || '', paid, pending, plan: st.paymentPlan || '', nextDueDate: st.nextDueDate || '', instalments, extensionRequests: requests.filter((r) => r.type === 'fee_query' && /extension/i.test(r.subject || '')).map(reqView) },
        referral: {
          code, wallet, transactions: requests.filter((r) => ['redeem_points', 'redeem_reward'].includes(r.type)).map(reqView),
          shareText: `Join ThoughtFlows Medical Coding Academy! Use my referral code ${code} when you enquire — call or WhatsApp the academy and mention it. https://thoughtflows.in`
        },
        hr: { name: st.hrName || '', branch: st.branch || '' }
      });
    } catch (e) { fail(res, e); }
  });
  // ---- 25. Student agreements & policies ------------------------------------
  const POLICIES_KEY = 'student_policies';
  const DEFAULT_POLICIES = [
    { key: 'duration', title: 'Course duration and validity', text: 'Your course duration, start date and validity period are recorded at admission and shown under "My enrolment" above. Access to classes, recordings and materials continues for the validity period of your course.' },
    { key: 'attendance', title: 'Attendance requirements', text: 'Maintain at least 75% attendance for exam and certificate eligibility. In online classes you are marked Present after attending at least 1 hour 45 minutes of the class. Missed topics can be recovered through recordings and revision classes.' },
    { key: 'examination', title: 'Examination policies', text: 'You become eligible for the certification exam after completing the syllabus, meeting the attendance requirement, clearing the fee and receiving your trainer’s exam approval. Exam rules, fees and re-attempts are set by the certifying body (AAPC).' },
    { key: 'placement', title: 'Placement eligibility policies', text: 'Placement support starts after course completion. You need a reviewed resume and video introduction, and mock interview readiness.' },
    { key: 'fee', title: 'Fee payment policies', text: 'Your agreed fee, offer and instalment dates are recorded by your HR at admission. Pay by UPI / GPay (with the transaction ID) or cash at your branch; every verified payment gets a receipt in this portal.' },
    { key: 'refund', title: 'Refund and cancellation policies', text: 'Refund eligibility, deductions and timelines follow the academy policy in your signed admission agreement. Raise a fee query from Fees & Payments for any refund or cancellation request.' },
    { key: 'extension', title: 'Course extension policies', text: 'If you need more time to complete the course, or a break, raise a request from the portal. The academy reviews each request and confirms any extension in writing.' },
    { key: 'referral', title: 'Referral and reward policies', text: 'You earn reward points when a person you referred is admitted. Membership tiers (Silver, Gold, Platinum) depend on your admitted referrals. Points can be redeemed as cash or as fee credit against your next instalment once HR approves.' },
    { key: 'conduct', title: 'Student code of conduct', text: 'Be respectful to trainers and fellow students in classes and TF Connect. Course materials and recordings are for your personal learning only — do not download, record, share or post them anywhere. Chats are moderated; reported messages may be removed.' }
  ];
  const loadPolicies = async () => {
    const doc = await AppSetting.findOne({ key: POLICIES_KEY }).lean();
    const saved = Array.isArray(doc?.value) ? doc.value : [];
    const byKey = new Map(saved.map((x) => [x.key, x]));
    const merged = DEFAULT_POLICIES.map((d) => ({ ...d, ...(byKey.get(d.key) || {}) }));
    saved.filter((x) => !DEFAULT_POLICIES.some((d) => d.key === x.key)).forEach((x) => merged.push(x));
    return { list: merged.filter((x) => x.text), updatedBy: doc?.updatedBy || '', updatedAt: doc?.updatedAt || null };
  };
  router.get('/student-portal/hub/policies', async (req, res) => {
    try {
      const st = await me(req);
      const [pol, settings, batch] = await Promise.all([loadPolicies(), loadPortalSettings(true), ownBatch(st)]);
      const ag = settings.agreement || {};
      const accepted = (st.agreements || []).map((a) => ({ version: a.version, title: a.title, acceptedAt: a.acceptedAt }));
      const start = (batch?.startDate && String(batch.startDate).slice(0, 10)) || (st.batchDate && String(st.batchDate).slice(0, 10)) || (st.registeredAt ? istYmd(st.registeredAt) : '');
      res.json({
        terms: {
          studentId: st.studentId, name: st.name, course: st.course, mode: st.mode, branch: st.branch || '', batch: allocatedBatchOf(st) || 'Waiting for the trainer to allocate your batch',
          admittedOn: st.registeredAt ? istYmd(st.registeredAt) : (st.createdAt ? istYmd(st.createdAt) : ''), commencement: start,
          completion: (batch?.endDate && String(batch.endDate).slice(0, 10)) || (st.courseCompletionApprovedAt ? istYmd(st.courseCompletionApprovedAt) : ''),
          completed: Boolean(st.syllabusCompleted), attendanceRequired: ELIGIBILITY_PCT
        },
        policies: pol.list, policiesUpdatedAt: pol.updatedAt,
        agreement: {
          current: ag.version && ag.text ? { version: ag.version, title: ag.title, text: ag.text } : null,
          accepted, needsAcceptance: Boolean(ag.version && ag.text) && !accepted.some((a) => a.version === ag.version)
        }
      });
    } catch (e) { fail(res, e); }
  });
  router.get('/admin/student-policies', async (req, res) => {
    try {
      if (!canEditPolicies(req)) throw httpErr(403, 'Only Admin, Leadership or the Head of Trainer can edit student policies.');
      const [pol, settings] = await Promise.all([loadPolicies(), loadPortalSettings(true)]);
      res.json({ policies: pol.list, updatedBy: pol.updatedBy, updatedAt: pol.updatedAt, agreement: settings.agreement });
    } catch (e) { fail(res, e); }
  });
  router.put('/admin/student-policies', async (req, res) => {
    try {
      if (!canEditPolicies(req)) throw httpErr(403, 'Only Admin, Leadership or the Head of Trainer can edit student policies.');
      const list = (Array.isArray(req.body?.policies) ? req.body.policies : []).slice(0, 30).map((x, i) => ({
        key: String(x.key || `custom_${i}`).replace(/[^a-z0-9_]/gi, '').slice(0, 40) || `custom_${i}`,
        title: String(x.title || '').trim().slice(0, 120), text: String(x.text || '').trim().slice(0, 4000)
      })).filter((x) => x.title);
      await AppSetting.findOneAndUpdate({ key: POLICIES_KEY }, { $set: { key: POLICIES_KEY, value: list, updatedBy: String(req.user?.name || '') } }, { upsert: true });
      res.json({ success: true, policies: (await loadPolicies()).list });
    } catch (e) { fail(res, e); }
  });

  // ---- 26. Notifications & reminders -----------------------------------------
  const NOTIFY_KINDS = {
    class: 'Class reminders', exam: 'Examination reminders', practice: 'Practice reminders', fee: 'Fee payment reminders',
    mock: 'Mock interview reminders', certification: 'Certification exam reminders', jobs: 'Job opportunity notifications',
    connect: 'TF Connect messages', referral: 'Referral & reward updates', offers: 'Course offers', convocation: 'Convocation announcements', support: 'Student support updates'
  };
  const prefsOf = (st) => ({ ...Object.fromEntries(Object.keys(NOTIFY_KINDS).map((k) => [k, true])), ...(st?.portalPrefs?.notify || {}) });
  router.get('/student-portal/hub/notify-prefs', async (req, res) => {
    try { const st = await me(req); res.json({ kinds: NOTIFY_KINDS, prefs: prefsOf(st) }); } catch (e) { fail(res, e); }
  });
  router.put('/student-portal/hub/notify-prefs', async (req, res) => {
    try {
      const st = await me(req);
      const next = prefsOf(st);
      Object.keys(NOTIFY_KINDS).forEach((k) => { if (typeof req.body?.[k] === 'boolean') next[k] = req.body[k]; });
      next.fee = next.fee !== false; // fee reminders have their own channel settings under Fees
      await Student.updateOne({ studentId: st.studentId }, { $set: { 'portalPrefs.notify': next } });
      res.json({ prefs: next });
    } catch (e) { fail(res, e); }
  });

  // Automatic reminders — every 10 minutes, each reminder sent once (ReminderLog)
  const ReminderLog = mongoose.models.StudentReminderLog || mongoose.model('StudentReminderLog', new mongoose.Schema({
    key: { type: String, required: true, unique: true }, at: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 40 }
  }));
  const once = async (key) => { try { await ReminderLog.create({ key }); return true; } catch (_) { return false; } };
  const send = async (st, kind, payload, key) => {
    if (!notifyStudent || !st?.studentId || prefsOf(st)[kind] === false) return;
    if (!(await once(key))) return;
    await notifyStudent(st.studentId, { createdBy: 'ThoughtFlows', ...payload }).catch(() => {});
  };
  async function runReminders() {
    const today = istYmd();
    const tomorrow = shiftYmd(today, 1);
    const nowMin = istNowMin();
    const fields = 'studentId name batchName course trainerId portalPrefs examDate certified syllabusCompleted courseCompletionApproved placementStatus';
    // Class reminders — 30 minutes before each batch's class
    const batches = await Batch.find({ status: 'Active' }).select('batchName batchKey scheduledTime days startDate endDate mode trainerName').lean();
    const plans = await TopicClassPlan.find({ date: today, status: 'planned' }).lean();
    for (const b of batches) {
      const slot = parseSlot(b.scheduledTime);
      if (!slot || !runsOn(b.days, today) || (b.endDate && String(b.endDate).slice(0, 10) < today) || (b.startDate && String(b.startDate).slice(0, 10) > today)) continue;
      const key = b.batchKey || batchMatchKey(b.batchName);
      const plan = plans.find((p) => p.batches.some((x) => x.batchKey === key));
      const start = plan ? plan.startMin : slot.startMin;
      if (start - nowMin > 30 || start - nowMin < 0) continue;
      const students = await Student.find({ batchName: b.batchName }).select(fields).lean();
      for (const st of students) {
        await send(st, 'class', { type: 'live', title: `Class at ${fmtClock(start)} today`, message: plan ? `"${plan.topic}" — combined topic class with ${plan.trainerName}. Open Live Classes to join.` : `${b.batchName} with ${b.trainerName || 'your trainer'}. ${b.mode === 'Classroom' ? 'See you in class.' : 'Open Live Classes to join.'}`, batch: b.batchName }, `class|${today}|${key}|${st.studentId}`);
      }
    }
    // Evening reminders (6–9 PM): tests closing tomorrow, practice, mock interviews tomorrow, certification exam
    if (nowMin >= 18 * 60 && nowMin < 21 * 60) {
      const closing = await TrainerAssessment.find({ mode: 'online', status: { $ne: 'Inactive' }, closeDate: { $regex: `^${tomorrow}` } }).select('name batch').lean();
      for (const t of closing.filter((x) => x.batch)) {
        const students = await Student.find({ batchName: t.batch }).select(fields).lean();
        const done = new Set((await TestAttempt.find({ assessmentId: String(t._id), status: 'submitted' }).select('studentId').lean()).map((a) => a.studentId));
        for (const st of students.filter((x) => !done.has(x.studentId))) await send(st, 'exam', { type: 'assessment', title: `Test closes tomorrow: ${t.name}`, message: 'Take it today from Test Series so it counts.' }, `exam|${t._id}|${st.studentId}`);
      }
      const mocks = await MockInterviewSession.find({ date: tomorrow, status: 'scheduled' }).lean();
      for (const m of mocks) {
        const st = await Student.findOne({ studentId: m.studentId }).select(fields).lean();
        await send(st, 'mock', { type: 'mock_interview', title: 'Mock interview tomorrow', message: `${fmtClock(m.startMin || 600)} with ${m.interviewerName}${m.focus ? ` · ${m.focus}` : ''}. Revise and keep your resume ready.` }, `mock|${m._id}|eve`);
      }
      const examSoon = await Student.find({ examDate: { $in: [shiftYmd(today, 7), tomorrow] } }).select(fields).lean().then((r) => r.filter((x) => !isCert(x.certified)));
      for (const st of examSoon) {
        const d = String(st.examDate).slice(0, 10);
        await send(st, 'certification', { type: 'exam', title: d === tomorrow ? 'Your certification exam is tomorrow' : 'Certification exam in 7 days', message: d === tomorrow ? 'Carry your ID, reach early and stay calm. All the best!' : 'Take two full-length mocks this week and review your incorrect answers.' }, `cert|${st.studentId}|${d}|${d === tomorrow ? 1 : 7}`);
      }
      if (nowMin < 18 * 60 + 15) {
        const active = await Student.find({ batchName: { $nin: ['', null] }, syllabusCompleted: { $ne: true } }).select(fields).limit(3000).lean();
        for (const st of active) await send(st, 'practice', { type: 'assessment', title: 'Daily practice', message: 'Do today’s 10 practice questions in My Learning — 10 minutes a day keeps your accuracy up.' }, `practice|${today}|${st.studentId}`);
      }
    }
    // Mock interview — 1 hour before
    const soon = await MockInterviewSession.find({ date: today, status: 'scheduled', startMin: { $gte: nowMin, $lte: nowMin + 60 } }).lean();
    for (const m of soon) {
      const st = await Student.findOne({ studentId: m.studentId }).select(fields).lean();
      await send(st, 'mock', { type: 'mock_interview', title: `Mock interview at ${fmtClock(m.startMin)}`, message: `With ${m.interviewerName}. Open Mock Interviews to join.` }, `mock|${m._id}|hour`);
    }
    // Job opportunities — new / updated openings to course-completed & placement-stage students (once per partner per day)
    if (nowMin >= 11 * 60 && nowMin < 11 * 60 + 15) {
      const fresh = await CorporatePartner.find({ activeVacancies: { $gt: 0 }, updatedAt: { $gte: new Date(Date.now() - 864e5) } }).select('name city activeVacancies').lean();
      if (fresh.length) {
        const ready = await Student.find({ $or: [{ courseCompletionApproved: true }, { syllabusCompleted: true }, { certified: { $regex: /certified/i, $not: /non[\s-]?certified/i } }], placementStatus: { $not: /placed/i } }).select(fields).limit(2000).lean();
        for (const c of fresh) for (const st of ready) await send(st, 'jobs', { type: 'placement', title: `New openings at ${c.name}`, message: `${c.activeVacancies} opening${c.activeVacancies === 1 ? '' : 's'}${c.city ? ` in ${c.city}` : ''}. Apply from Career & Certification.` }, `job|${c._id}|${today}|${st.studentId}`);
      }
    }
  }
  if (process.env.NODE_ENV !== 'test') {
    const t = setInterval(() => runReminders().catch((e) => console.warn('[student-reminders]', e.message)), 10 * 60 * 1000);
    if (t.unref) t.unref();
  }

  // ---- 27. Departmental integration (what this student is connected to) -------
  router.get('/student-portal/hub/connected', async (req, res) => {
    try {
      const st = await me(req);
      const pending = Math.max(0, Number(st.pendingBalance) || 0);
      res.json({
        portals: [
          { key: 'hr', name: 'HR Portal', role: 'Admission, counselling, enquiries and student requests', contact: st.hrName || '', status: st.hrName ? 'Connected' : 'Not assigned', go: 'help' },
          { key: 'trainer', name: 'Trainer Portal', role: 'Classes, attendance, syllabus, assessments and academic performance', contact: st.trainerName || '', status: st.trainerName ? 'Connected' : 'Trainer not allocated yet', go: 'trainers' },
          { key: 'cccp', name: 'CCCP Portal', role: 'Certification, exam bookings, career readiness and placement coordination', contact: '', status: st.placementStatus || (st.examStatus ? `Exam: ${st.examStatus}` : 'Connected'), go: 'certification' },
          { key: 'accounts', name: 'Accounts Portal', role: 'Fees, payments, receipts and financial verification', contact: '', status: pending ? `₹${pending.toLocaleString('en-IN')} pending` : 'Fee cleared', go: 'payments' },
          { key: 'talentera', name: 'Talentera', role: 'Recruitment, interviews, employment and career growth', contact: '', status: 'Openings shown in Career & Certification', go: 'certification' },
          { key: 'management', name: 'Management Portal', role: 'Student journey monitoring and overall performance', contact: '', status: 'Monitoring your progress', go: 'dashboard' }
        ]
      });
    } catch (e) { fail(res, e); }
  });
}
