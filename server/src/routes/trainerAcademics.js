import mongoose from 'mongoose';
import Student from '../models/Student.js';
import Batch from '../models/Batch.js';
import Trainer from '../models/Trainer.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassFeedback from '../models/ClassFeedback.js';
import ClassJoinRequest from '../models/ClassJoinRequest.js';
import TrainerAssessment from '../models/TrainerAssessment.js';
import TestAttempt from '../models/TestAttempt.js';
import RevisionSession from '../models/RevisionSession.js';
import RecoveryPlan from '../models/RecoveryPlan.js';
import TrainingMaterial from '../models/TrainingMaterial.js';
import Demo from '../models/Demo.js';
import MockInterviewSession from '../models/MockInterviewSession.js';
import { loadCourseDurations, courseDaysFrom, studentDeadline, istDate, addDays, ymdOf, isYmd, daysBetween } from '../utils/courseDeadline.js';
import { isCertified, examWritten, examNotCleared, isPlaced, demoConducted } from '../utils/trainerPerformance.js';
import { loadAcademicPolicy } from '../utils/trainerAcademicPolicy.js';
import { periodRange, DEFAULT_HOME_TARGETS } from './trainerHome.js';

// ============================================================================
// TRAINER ACADEMICS — the student-success sections of the trainer dashboards
//   GET  /trainer/academics/lifecycle            Student Lifecycle & Deadlines
//   POST /trainer/academics/lifecycle/:sid/escalate
//   GET  /trainer/academics/completion           Training Completion (5 checks)
//   POST /trainer/academics/completion/:sid/verify
//   GET  /trainer/academics/class-requests       Additional Class Requests (stages)
//   GET  /trainer/academics/repeat-classes       Repeated Classes (pre → post score)
//   POST /trainer/academics/repeat-classes
//   PUT  /trainer/academics/repeat-classes/:id
//   GET  /trainer/academics/study-materials      Study materials per batch & module
//   GET  /trainer/academics/exams?kind=mock|practice
//   GET  /trainer/academics/certification        Certification Excellence
//   GET  /trainer/academics/session-audit        Academic Audit (session audit)
//   GET  /trainer/academics/lifetime             Lifetime Achievement
// A trainer sees their own students; Head / Manager / TL may pass ?trainerId=<id>
// or ?trainerId=ALL (their team; the Head sees everyone).
// Repeats never add to unique syllabus completion: nothing here marks modules done.
// ============================================================================

const lc = (v) => String(v || '').toLowerCase().trim();
const keyOf = (v) => lc(v).replace(/[^a-z0-9]/g, '');
const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
const avg = (list) => (list.length ? Math.round(list.reduce((t, n) => t + n, 0) / list.length) : null);
const sidOf = (s) => (s?.studentId ? String(s.studentId) : String(s?._id || ''));
const startOf = (ymd) => new Date(`${ymd}T00:00:00+05:30`);
const endOf = (ymd) => new Date(`${ymd}T23:59:59.999+05:30`);
const monthBounds = (today = istDate()) => {
  const [y, m] = today.split('-').map(Number);
  const from = `${today.slice(0, 7)}-01`;
  const to = addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, -1);
  return { from, to };
};

// Requirements a student must meet before the trainer verifies training completion
export const COMPLETION_RULES = { attendancePct: 75, practicalPct: 65 };

// Repeat / recovery session kinds (RevisionSession.type)
export const REPEAT_TYPES = {
  remedial: 'Weak student remedial session',
  exam_prep: 'Special examination preparation',
  cpc_revision: 'Revision class',
  missed_topic: 'Missed topic recovery',
  repeat_batch: 'Repeat class',
  interview_excellence: 'Interview excellence',
  expert: 'Expert session'
};

// Full-length mock exam vs practice test
export const isMockTest = (t) => {
  if (!t) return false;
  if (Number(t.level) > 0) return false; // levelled tests are practice (Level 1 Class Practice, 2 Exam 1, 3 Exam 2)
  if (/full\s*mock|mock\s*exam/i.test(t.type || '')) return true;
  if (/\bmock\b|full[\s-]*length|grand\s*test/i.test(t.name || '')) return true;
  return (t.questions?.length || t.qCount || 0) >= 50 && !/practice|quiz|weekly|module/i.test(t.type || '');
};
const passPctOf = (t, fallback) => (t?.totalMarks > 0 && Number(t.passMark) > 0 ? Math.round((t.passMark / t.totalMarks) * 100) : fallback);
const LEVEL_NAME = { 1: 'Level 1 · Class Practice', 2: 'Level 2 · Exam 1', 3: 'Level 3 · Exam 2' };

export function registerTrainerAcademicsRoutes(router, deps) {
  const { isTrainerLeader, canManageTrainerHours, trainerScope, notifyStudent, notifyTrainingLeaders, loadHomeTargets } = deps;
  const isStudent = (req) => req.user?.department === 'student';
  const leader = (req) => !isStudent(req) && (isTrainerLeader(req) || canManageTrainerHours(req));
  const myName = (req) => String(req.user?.name || req.user?.userName || 'Trainer');

  // Which trainers this request covers → { ids: [..] | null (everyone), team, tid }
  async function scopeOf(req) {
    if (isStudent(req)) throw httpErr(403, 'Not allowed');
    const asked = String(req.query.trainerId || req.body?.trainerId || '').trim();
    if (leader(req) && asked === 'ALL') {
      const sc = await trainerScope(req).catch(() => ({ role: 'trainer', list: [] }));
      if (sc.role === 'head' || canManageTrainerHours(req)) return { ids: null, team: true, tid: 'ALL' };
      return { ids: (sc.list || []).map((t) => t.trainerId).filter(Boolean), team: true, tid: 'ALL' };
    }
    const tid = leader(req) && asked ? asked : String(req.user?.trainerId || '').trim();
    if (!tid) throw httpErr(400, 'Your login is not linked to a trainer record yet.');
    return { ids: [tid], team: false, tid };
  }
  const tidMatch = (sc) => (sc.ids ? { $in: sc.ids } : { $nin: ['', null] });

  const STUDENT_FIELDS = 'studentId name email phone course batchName batchId batchDate branch trainerId trainerName allocatedTrainerAt handedOverAt createdAt statusGroup breakStatus syllabusCompleted syllabusCompletedAt syllabusProgressPct studentModuleProgress attendancePct assessmentScore mockScore technicalScore certified examStatus examDate placementStatus placementStage courseCompletionApproved courseCompletionApprovedAt courseCompletionStatus';
  const loadStudents = (sc, extra = {}) => Student.find({ trainerId: tidMatch(sc), ...extra }).select(STUDENT_FIELDS).lean();

  // Batch syllabus modules for a list of batch names → Map(batchKey → [module names])
  async function syllabusFor(batchNames) {
    const keys = [...new Set(batchNames.filter(Boolean).map(keyOf))];
    if (!keys.length) return new Map();
    const docs = await BatchSyllabus.find({ batchKey: { $in: keys } }).select('batchKey modules.name modules.done').lean();
    return new Map(docs.map((d) => [d.batchKey, (d.modules || []).map((m) => ({ name: m.name, done: Boolean(m.done) }))]));
  }
  const pendingTopicsOf = (s, sylMap) => {
    if (s.syllabusCompleted) return 0;
    const mods = sylMap.get(keyOf(s.batchName)) || [];
    if (!mods.length) return null;
    const done = new Set((s.studentModuleProgress || []).filter((m) => m.done).map((m) => lc(m.moduleName)));
    return mods.filter((m) => !done.has(lc(m.name))).length;
  };

  const targetsFor = async (sc) => {
    const t = { ...DEFAULT_HOME_TARGETS, ...((await loadHomeTargets().catch(() => null)) || {}) };
    const n = sc.team ? Math.max(1, sc.ids ? sc.ids.length : await Trainer.countDocuments({ active: { $ne: false } })) : 1;
    return { t, n };
  };

  // =========================================================================
  // STUDENT LIFECYCLE & DEADLINES
  // =========================================================================
  router.get('/trainer/academics/lifecycle', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const range = periodRange(String(req.query.period || 'month'), req.query.from, req.query.to);
      const inRange = (ymd) => Boolean(ymd) && (!range.from || (ymd >= range.from && ymd <= range.to));
      const today = istDate();
      const now = Date.now();
      const mb = monthBounds(today);
      const [students, durations, plans, { t, n }] = await Promise.all([
        loadStudents(sc), loadCourseDurations(),
        RecoveryPlan.find({ trainerId: tidMatch(sc), status: { $in: ['active', 'escalated'] } }).select('studentId status').lean(),
        targetsFor(sc)
      ]);
      const sylMap = await syllabusFor(students.map((s) => s.batchName));
      const planBy = new Map(plans.map((p) => [p.studentId, p.status]));
      const rows = students.map((s) => {
        const d = studentDeadline(s, courseDaysFrom(durations, s.course), today, now);
        const placed = isPlaced(s);
        const certified = isCertified(s);
        const stage = placed ? 'placed' : certified ? 'certified' : examWritten(s) ? 'appeared' : d.completed ? 'training_completed' : d.onBreak ? 'on_break' : d.status === 'not_started' ? 'not_started' : 'in_training';
        return {
          studentId: sidOf(s), name: s.name, batch: s.batchName || '', course: s.course || '', trainerName: s.trainerName || '',
          joined: d.start, courseDays: d.courseDays, deadline: d.deadline, daysLeft: d.daysLeft,
          expectedPct: d.completed ? 100 : d.expected, actualPct: d.progress, pendingTopics: pendingTopicsOf(s, sylMap),
          status: d.status, stage, plan: planBy.get(sidOf(s)) || '',
          certEligible: !certified && !examWritten(s) && (Boolean(s.courseCompletionApproved) || d.completed),
          _s: s
        };
      });
      const active = rows.filter((r) => r.stage === 'in_training');
      const stats = {
        assigned: rows.length,
        newJoiners: rows.filter((r) => inRange(ymdOf(r._s.allocatedTrainerAt) || ymdOf(r._s.handedOverAt))).length,
        activeInTraining: active.length,
        onBreak: rows.filter((r) => r.stage === 'on_break').length,
        trainingCompleted: rows.filter((r) => r._s.syllabusCompleted && (!range.from || inRange(ymdOf(r._s.syllabusCompletedAt)))).length,
        dueThisMonth: active.filter((r) => r.deadline >= mb.from && r.deadline <= mb.to).length,
        nearCompletion: active.filter((r) => r.actualPct >= 85).length,
        fallingBehind: active.filter((r) => r.status === 'behind').length,
        overdue: active.filter((r) => r.status === 'overdue').length,
        recoveryActive: plans.filter((p) => p.status === 'active').length,
        escalated: plans.filter((p) => p.status === 'escalated').length,
        certEligible: rows.filter((r) => r.certEligible).length,
        appeared: rows.filter((r) => examWritten(r._s) && (!range.from || inRange(ymdOf(r._s.examDate)))).length,
        certified: rows.filter((r) => isCertified(r._s) && (!range.from || inRange(ymdOf(r._s.examDate)))).length,
        placed: rows.filter((r) => r.stage === 'placed').length,
        notStarted: rows.filter((r) => r.stage === 'not_started').length
      };
      const open = rows.filter((r) => !r._s.syllabusCompleted && r.deadline);
      const within = (days) => open.filter((r) => r.deadline >= today && r.deadline <= addDays(today, days)).length;
      const completedThisMonth = rows.filter((r) => r._s.syllabusCompleted && ymdOf(r._s.syllabusCompletedAt) >= mb.from && ymdOf(r._s.syllabusCompletedAt) <= mb.to).length;
      const target = (Number(t.trainingCompleted) || 0) * n;
      const forecast = {
        dueThisMonth: open.filter((r) => r.deadline >= mb.from && r.deadline <= mb.to).length,
        next7: within(7), next15: within(15), next30: within(30),
        completedThisMonth, overdue: stats.overdue, target,
        achievement: target ? Math.round((completedThisMonth / target) * 100) : null
      };
      const priority = active.filter((r) => ['overdue', 'behind'].includes(r.status))
        .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || (a.actualPct - b.actualPct))
        .slice(0, 8)
        .map(({ _s, ...r }) => r);
      const list = active.concat(rows.filter((r) => r.stage !== 'in_training'))
        .map(({ _s, ...r }) => r)
        .sort((a, b) => {
          const rank = { overdue: 0, behind: 1, due_soon: 2, on_track: 3, no_deadline: 4, not_started: 5, on_break: 6, completed: 7 };
          return (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || String(a.deadline || 'z').localeCompare(String(b.deadline || 'z'));
        });
      res.json({ period: range, today, stats, forecast, priority, students: list, team: sc.team });
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer/academics/lifecycle/:sid/escalate', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const sid = String(req.params.sid);
      const st = await Student.findOne({ $or: [{ studentId: sid }, ...(mongoose.isValidObjectId(sid) ? [{ _id: sid }] : [])] }).select(STUDENT_FIELDS).lean();
      if (!st) throw httpErr(404, 'Student not found');
      if (!leader(req) && String(st.trainerId || '') !== String(req.user?.trainerId || '')) throw httpErr(403, 'This student is not allocated to you.');
      const reason = clean(req.body?.reason, 400) || 'Overdue — needs Training Manager support';
      const by = myName(req);
      let plan = await RecoveryPlan.findOne({ studentId: sidOf(st), status: { $in: ['active', 'escalated'] } });
      if (plan) {
        if (plan.status === 'escalated') throw httpErr(409, `${st.name} is already escalated.`);
        plan.status = 'escalated';
        plan.log.push({ by, text: `Escalated: ${reason}` });
        await plan.save();
      } else {
        plan = await RecoveryPlan.create({
          studentId: sidOf(st), studentName: st.name, batch: st.batchName || st.course || '', course: st.course || '',
          trainerId: st.trainerId || '', trainerName: st.trainerName || by, reason, status: 'escalated',
          baselineAssessment: typeof st.assessmentScore === 'number' ? Math.round(st.assessmentScore) : null,
          baselineMock: typeof st.mockScore === 'number' ? Math.round(st.mockScore) : null,
          log: [{ by, text: `Escalated: ${reason}` }], createdBy: by
        });
      }
      Promise.resolve().then(() => notifyTrainingLeaders({ type: 'escalation', title: `Student escalated · ${st.name}`, message: `${by}: ${reason} (${st.batchName || st.course || ''})`, createdBy: by })).catch(() => {});
      res.json({ ok: true, planId: String(plan._id) });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // TRAINING COMPLETION — 5 checks, then the trainer verifies
  // =========================================================================
  async function completionChecks(students) {
    const batchNames = [...new Set(students.map((s) => s.batchName).filter(Boolean))];
    const sylMap = await syllabusFor(batchNames);
    const today = istDate();
    const ids = students.map(sidOf);
    const [batchTests, attempts] = await Promise.all([
      batchNames.length ? TrainerAssessment.find({ batch: { $in: batchNames }, seriesId: { $in: ['', null] }, $or: [{ date: { $lte: today } }, { date: { $in: ['', null] } }] }).select('name type batch date scores totalMarks level').lean() : [],
      ids.length ? TestAttempt.find({ studentId: { $in: ids }, status: 'submitted' }).select('assessmentId studentId score totalMarks').lean() : []
    ]);
    const attemptTestIds = [...new Set(attempts.map((a) => String(a.assessmentId)))].filter((id) => mongoose.isValidObjectId(id));
    const attemptTests = attemptTestIds.length ? await TrainerAssessment.find({ _id: { $in: attemptTestIds } }).select('name type level questions.marks totalMarks').lean() : [];
    const testById = new Map([...attemptTests, ...batchTests].map((t) => [String(t._id), t]));
    const attemptsBy = new Map();
    attempts.forEach((a) => { const l = attemptsBy.get(a.studentId) || []; l.push(a); attemptsBy.set(a.studentId, l); });
    const scoreOf = (t, sid) => { const v = t.scores?.[sid]; return typeof v === 'number' ? v : null; };

    return students.map((s) => {
      const sid = sidOf(s);
      const mine = attemptsBy.get(sid) || [];
      const attempted = new Set(mine.map((a) => String(a.assessmentId)));
      const tests = batchTests.filter((t) => keyOf(t.batch) === keyOf(s.batchName));
      const pendingAssess = tests.filter((t) => scoreOf(t, sid) === null && !attempted.has(String(t._id))).length;
      const pendingTopics = pendingTopicsOf(s, sylMap);
      const mockTaken = mine.some((a) => isMockTest(testById.get(String(a.assessmentId))))
        || tests.some((t) => isMockTest(t) && scoreOf(t, sid) !== null);
      const att = typeof s.attendancePct === 'number' ? Math.round(s.attendancePct) : null;
      const prac = typeof s.technicalScore === 'number' ? Math.round(s.technicalScore) : null;
      const checks = [
        { key: 'syllabus', label: 'All syllabus topics completed', ok: Boolean(s.syllabusCompleted) || pendingTopics === 0, note: s.syllabusCompleted || pendingTopics === 0 ? 'Done' : pendingTopics === null ? `${Math.round(s.syllabusProgressPct || 0)}% done` : `${pendingTopics} pending` },
        { key: 'assessments', label: 'Assessments evaluated', ok: pendingAssess === 0, note: `${pendingAssess} pending` },
        { key: 'attendance', label: `Attendance ${COMPLETION_RULES.attendancePct}% or more`, ok: att !== null && att >= COMPLETION_RULES.attendancePct, note: att === null ? 'Not recorded' : `${att}%` },
        { key: 'practical', label: `Practical coding ${COMPLETION_RULES.practicalPct}% or more`, ok: prac !== null && prac >= COMPLETION_RULES.practicalPct, note: prac === null ? 'Not scored' : `${prac}%` },
        { key: 'mock', label: 'Full-length mock exam taken', ok: mockTaken, note: mockTaken ? 'Done' : 'Not taken' }
      ];
      return {
        studentId: sid, name: s.name, batch: s.batchName || '', course: s.course || '', trainerName: s.trainerName || '',
        progress: s.syllabusCompleted ? 100 : Math.round(Number(s.syllabusProgressPct) || 0),
        checks, ready: checks.every((c) => c.ok), verified: Boolean(s.courseCompletionApproved)
      };
    });
  }

  router.get('/trainer/academics/completion', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const today = istDate();
      const mb = monthBounds(today);
      const [students, { t, n }] = await Promise.all([loadStudents(sc), targetsFor(sc)]);
      const live = students.filter((s) => !isPlaced(s) && s.breakStatus !== 'approved' && s.statusGroup !== 'on_hold');
      const near = live.filter((s) => !s.courseCompletionApproved && (s.syllabusCompleted || (Number(s.syllabusProgressPct) || 0) >= 70));
      const rows = (await completionChecks(near)).sort((a, b) => Number(b.ready) - Number(a.ready) || b.progress - a.progress);
      const approvedMonth = students.filter((s) => s.courseCompletionApproved && ymdOf(s.courseCompletionApprovedAt) >= mb.from && ymdOf(s.courseCompletionApprovedAt) <= mb.to);
      res.json({
        rules: COMPLETION_RULES,
        stats: {
          completedThisMonth: approvedMonth.length,
          target: (Number(t.trainingCompleted) || 0) * n,
          readyToVerify: rows.filter((r) => r.ready).length,
          nearCompletion: rows.length,
          awaitingCertification: students.filter((s) => s.courseCompletionApproved && !isCertified(s) && !examWritten(s)).length
        },
        students: rows
      });
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer/academics/completion/:sid/verify', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const sid = String(req.params.sid);
      const st = await Student.findOne({ $or: [{ studentId: sid }, ...(mongoose.isValidObjectId(sid) ? [{ _id: sid }] : [])] });
      if (!st) throw httpErr(404, 'Student not found');
      if (!leader(req) && String(st.trainerId || '') !== String(req.user?.trainerId || '')) throw httpErr(403, 'This student is not allocated to you.');
      if (st.courseCompletionApproved) throw httpErr(409, `${st.name} is already verified.`);
      const [row] = await completionChecks([st.toObject()]);
      const missing = row.checks.filter((c) => !c.ok);
      if (missing.length) throw httpErr(400, `Not ready yet: ${missing.map((c) => `${c.label} (${c.note})`).join(' · ')}`);
      const by = myName(req);
      const now = new Date();
      st.courseCompletionApproved = true;
      st.courseCompletionApprovedAt = now;
      st.courseCompletionApprovedBy = by;
      st.courseCompletionStatus = 'Approved';
      if (!st.syllabusCompleted) { st.syllabusCompleted = true; st.syllabusCompletedAt = now; st.syllabusProgressPct = 100; }
      st.trainerApprovalVerification = {
        ...(st.trainerApprovalVerification?.toObject ? st.trainerApprovalVerification.toObject() : st.trainerApprovalVerification || {}),
        syllabusVerified: true, syllabusCompleted: true, assessmentsVerified: true,
        assessmentAverage: typeof st.assessmentScore === 'number' ? st.assessmentScore : null,
        attendancePct: typeof st.attendancePct === 'number' ? st.attendancePct : null,
        verifiedAt: now, verifiedBy: by
      };
      await st.save();
      notifyStudent(sidOf(st), { type: 'training_completed', title: 'Training completed 🎓', message: `${by} verified your training completion. The certification team will contact you for your exam booking.` }).catch(() => {});
      Promise.resolve().then(() => notifyTrainingLeaders({ type: 'training_completed', title: `Training completed · ${st.name}`, message: `${by} verified ${st.name} (${st.batchName || st.course || ''}). Handed to certification.`, createdBy: by })).catch(() => {});
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // ADDITIONAL CLASS REQUESTS — stage view over the student join requests
  // =========================================================================
  router.get('/trainer/academics/class-requests', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const today = istDate();
      const list = await ClassJoinRequest.find({ trainerId: tidMatch(sc), date: { $gte: addDays(today, -60) } }).sort({ date: -1, createdAt: -1 }).limit(500).lean();
      const sids = [...new Set(list.map((r) => r.studentId))];
      const studs = sids.length ? await Student.find({ studentId: { $in: sids } }).select('studentId trainerId course batchName').lean() : [];
      const stBy = new Map(studs.map((s) => [s.studentId, s]));
      const fmtSlot = (a, b) => {
        const f = (m) => { const h = Math.floor(m / 60) % 24; return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
        return Number.isFinite(a) ? `${f(a)}${Number.isFinite(b) ? ` – ${f(b)}` : ''}` : '';
      };
      const rows = list.map((r) => {
        const st = stBy.get(r.studentId);
        const mapped = Boolean(st && st.trainerId && st.trainerId === r.trainerId);
        const alternative = r.status === 'rejected' && /^alternative:/i.test(r.reply || '');
        const attended = Boolean(r.joinedAt);
        let stage = r.status;
        if (r.status === 'pending' && r.date < today) stage = 'expired';
        if (r.status === 'accepted') stage = attended ? (r.date < today ? 'completed' : 'attended') : 'accepted';
        if (alternative) stage = 'alternative';
        return {
          id: String(r._id), studentId: r.studentId, studentName: r.studentName, course: r.course || st?.course || '',
          studentBatch: r.studentBatch || st?.batchName || '', batch: r.batch, trainerName: r.trainerName, date: r.date,
          slot: fmtSlot(r.startMin, r.endMin), message: r.message || '', reply: r.reply || '', mapped, stage,
          decidedBy: r.decidedBy || '', decidedAt: r.decidedAt, joinedAt: r.joinedAt, createdAt: r.createdAt
        };
      });
      const count = (f) => rows.filter(f).length;
      res.json({
        rows,
        counts: {
          pending: count((r) => r.stage === 'pending'),
          accepted: count((r) => r.stage === 'accepted'),
          attended: count((r) => ['attended', 'completed'].includes(r.stage)),
          rejected: count((r) => ['rejected', 'alternative', 'expired', 'cancelled'].includes(r.stage)),
          all: rows.length
        }
      });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // REPEATED CLASSES — repeat / recovery / revision / remedial sessions
  // =========================================================================
  router.get('/trainer/academics/repeat-classes', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const range = periodRange(String(req.query.period || 'month'), req.query.from, req.query.to);
      const q = { trainerId: tidMatch(sc), status: { $ne: 'cancelled' } };
      if (range.from) q.date = { $gte: range.from, $lte: range.to };
      const list = await RevisionSession.find(q).sort({ date: -1, startMin: -1 }).limit(400).lean();
      const rows = list.map((r) => {
        const students = r.students || [];
        const present = students.filter((x) => /present|attended|yes/i.test(x.attendance || '')).length;
        return {
          id: String(r._id), date: r.date, startMin: r.startMin, durationMin: r.durationMin, type: r.type, typeLabel: REPEAT_TYPES[r.type] || r.type,
          reason: r.reason || r.notes || '', topic: r.topic || r.title, title: r.title, batch: r.batch, mode: r.mode, status: r.status,
          trainerName: r.trainerName, students: students.map((x) => ({ studentId: x.studentId, name: x.name, batch: x.batch, attendance: x.attendance || '' })),
          invited: students.length, attended: r.status === 'completed' ? present : null,
          preScore: typeof r.preScore === 'number' ? r.preScore : null, postScore: typeof r.postScore === 'number' ? r.postScore : null
        };
      });
      const scored = rows.filter((r) => r.preScore !== null && r.postScore !== null);
      const reached = new Set();
      rows.filter((r) => r.status === 'completed').forEach((r) => r.students.filter((x) => /present|attended|yes/i.test(x.attendance)).forEach((x) => reached.add(x.studentId)));
      res.json({
        period: range, types: REPEAT_TYPES, rows,
        stats: { sessions: rows.length, completed: rows.filter((r) => r.status === 'completed').length, avgPre: avg(scored.map((r) => r.preScore)), avgPost: avg(scored.map((r) => r.postScore)), studentsReached: reached.size }
      });
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer/academics/repeat-classes', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const b = req.body || {};
      const tid = String(req.user?.trainerId || '').trim();
      if (!tid && !leader(req)) throw httpErr(400, 'Your login is not linked to a trainer record yet.');
      if (!REPEAT_TYPES[b.type]) throw httpErr(400, 'Pick the session type');
      if (!isYmd(b.date)) throw httpErr(400, 'Pick the date');
      const topic = clean(b.topic, 150);
      if (!topic) throw httpErr(400, 'Write the topic');
      const reason = clean(b.reason, 300);
      if (!reason) throw httpErr(400, 'Write the reason for this repeat session');
      const batch = clean(b.batch, 120);
      const ids = (Array.isArray(b.studentIds) ? b.studentIds : []).map((x) => clean(x, 60)).filter(Boolean).slice(0, 100);
      let studs = ids.length ? await Student.find({ studentId: { $in: ids } }).select('studentId name batchName trainerId').lean() : [];
      if (!studs.length && batch) studs = await Student.find({ batchName: batch, ...(leader(req) ? {} : { trainerId: tid }) }).select('studentId name batchName trainerId').lean();
      if (!studs.length) throw httpErr(400, 'Pick at least one student (or a batch with students)');
      const trainer = tid ? await Trainer.findOne({ trainerId: tid }).select('trainerName branchName').lean() : null;
      const startMin = Number.isFinite(Number(b.startMin)) ? Math.max(0, Math.min(1439, Math.round(Number(b.startMin)))) : 600;
      const doc = await RevisionSession.create({
        type: b.type, title: `${REPEAT_TYPES[b.type]} · ${topic}`, topic, course: clean(b.course, 80), batch,
        date: b.date, startMin, durationMin: Math.max(15, Math.min(240, Number(b.durationMin) || 60)),
        mode: b.mode === 'classroom' ? 'classroom' : 'online', location: clean(b.location, 120),
        trainerId: tid, trainerName: trainer?.trainerName || myName(req), branch: trainer?.branchName || '',
        students: studs.map((s) => ({ studentId: s.studentId, name: s.name, batch: s.batchName || '', reason })),
        reason, preScore: Number.isFinite(Number(b.preScore)) && b.preScore !== '' && b.preScore !== null ? Math.max(0, Math.min(100, Math.round(Number(b.preScore)))) : null,
        status: 'scheduled', createdBy: myName(req)
      });
      studs.forEach((s) => notifyStudent(s.studentId, { type: 'revision', link: 'revision', title: `${REPEAT_TYPES[b.type]} scheduled`, message: `${topic} on ${b.date} with ${doc.trainerName}.` }).catch(() => {}));
      res.status(201).json({ id: String(doc._id) });
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer/academics/repeat-classes/:id', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const doc = mongoose.isValidObjectId(req.params.id) ? await RevisionSession.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Session not found');
      if (!leader(req) && doc.trainerId !== String(req.user?.trainerId || '')) throw httpErr(403, 'This session belongs to another trainer.');
      const b = req.body || {};
      const score = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? undefined : Math.max(0, Math.min(100, Math.round(Number(v)))));
      if (score(b.preScore) !== undefined) doc.preScore = score(b.preScore);
      if (score(b.postScore) !== undefined) doc.postScore = score(b.postScore);
      if (b.present && typeof b.present === 'object') {
        doc.students.forEach((x) => { if (b.present[x.studentId] !== undefined) x.attendance = b.present[x.studentId] ? 'present' : 'absent'; });
      }
      if (b.status === 'completed' || b.status === 'cancelled') doc.status = b.status;
      if (b.notes !== undefined) doc.notes = clean(b.notes, 600);
      await doc.save();
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // STUDY MATERIALS — what each batch has for each syllabus module
  // =========================================================================
  router.get('/trainer/academics/study-materials', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const [students, batches] = await Promise.all([
        Student.find({ trainerId: tidMatch(sc), syllabusCompleted: { $ne: true } }).select('batchName course').lean(),
        Batch.find({ trainerId: tidMatch(sc), status: { $nin: ['completed', 'archived', 'Completed', 'Archived'] } }).select('batchName course').lean()
      ]);
      const byKey = new Map();
      [...batches, ...students].forEach((x) => {
        if (!x.batchName) return;
        const k = keyOf(x.batchName);
        if (!byKey.has(k)) byKey.set(k, { batch: x.batchName, course: x.course || '', students: 0 });
      });
      students.forEach((s) => { const e = byKey.get(keyOf(s.batchName)); if (e) e.students += 1; });
      const names = [...byKey.values()].map((b) => b.batch);
      const sylMap = await syllabusFor(names);
      const mats = names.length ? await TrainingMaterial.find({ 'assignments.batch': { $in: names }, approvalStatus: { $ne: 'rejected' } }).select('title fileFormat category folder assignments approvalStatus updatedAt').lean() : [];
      const out = [...byKey.values()].map((b) => {
        const k = keyOf(b.batch);
        const given = [];
        mats.forEach((m) => (m.assignments || []).filter((a) => keyOf(a.batch) === k).forEach((a) => given.push({ id: String(m._id), title: m.title, format: m.fileFormat || '', category: m.category || '', module: a.module || '', note: a.note || '', at: a.at, by: a.by || '' })));
        const mods = sylMap.get(k) || [];
        const modules = mods.map((m) => ({ name: m.name, done: m.done, materials: given.filter((g) => lc(g.module) === lc(m.name)) }));
        const modNames = new Set(mods.map((m) => lc(m.name)));
        const general = given.filter((g) => !modNames.has(lc(g.module)));
        return {
          ...b, modules, general, materialCount: given.length,
          covered: modules.filter((m) => m.materials.length).length, modulesTotal: modules.length,
          coverage: modules.length ? Math.round((modules.filter((m) => m.materials.length).length / modules.length) * 100) : null
        };
      }).sort((a, b) => (a.coverage ?? 101) - (b.coverage ?? 101) || a.batch.localeCompare(b.batch));
      res.json({
        batches: out,
        stats: {
          batches: out.length,
          materials: new Set(mats.map((m) => String(m._id))).size,
          modulesWithout: out.reduce((t, b) => t + b.modules.filter((m) => !m.materials.length).length, 0),
          avgCoverage: avg(out.filter((b) => b.coverage !== null).map((b) => b.coverage))
        }
      });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // MOCK EXAMINATION / PRACTICE EXAMINATION
  // =========================================================================
  router.get('/trainer/academics/exams', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const kind = req.query.kind === 'mock' ? 'mock' : 'practice';
      const academic = await loadAcademicPolicy().catch(() => ({ weakPassMark: 60 }));
      const defaultPass = Number(academic?.weakPassMark) || 60;
      const students = await loadStudents(sc);
      const live = students.filter((s) => !isPlaced(s));
      const ids = live.map(sidOf);
      const batchNames = [...new Set(live.map((s) => s.batchName).filter(Boolean))];
      const [attempts, batchTests, levelTests] = await Promise.all([
        ids.length ? TestAttempt.find({ studentId: { $in: ids }, status: 'submitted' }).select('assessmentId studentId score totalMarks submittedAt attemptIteration').lean() : [],
        batchNames.length ? TrainerAssessment.find({ batch: { $in: batchNames } }).select('name type batch date level scores totalMarks passMark questions.marks seriesId allocated trainerName').lean() : [],
        ids.length ? TrainerAssessment.find({ level: { $gt: 0 }, 'allocated.studentId': { $in: ids } }).select('name type batch date level totalMarks passMark questions.marks seriesId allocated').lean() : []
      ]);
      const extraIds = [...new Set(attempts.map((a) => String(a.assessmentId)))].filter((id) => mongoose.isValidObjectId(id));
      const known = new Set([...batchTests, ...levelTests].map((t) => String(t._id)));
      const extra = extraIds.filter((id) => !known.has(id));
      const more = extra.length ? await TrainerAssessment.find({ _id: { $in: extra } }).select('name type batch date level totalMarks passMark questions.marks seriesId allocated').lean() : [];
      const all = [...batchTests, ...levelTests, ...more].map((t) => ({ ...t, qCount: (t.questions || []).length, questions: undefined }));
      const tests = new Map();
      all.forEach((t) => { const id = String(t._id); if (!tests.has(id) && (kind === 'mock') === isMockTest(t)) tests.set(id, t); });

      // One result per student per test (best of online attempt / offline score)
      const results = [];
      attempts.forEach((a) => {
        const t = tests.get(String(a.assessmentId));
        if (!t) return;
        const total = a.totalMarks || t.totalMarks || 0;
        results.push({ testId: String(t._id), studentId: a.studentId, pct: pct(a.score || 0, total), date: ymdOf(a.submittedAt), attempts: a.attemptIteration || 1, mode: 'online' });
      });
      const idSet = new Set(ids);
      tests.forEach((t, id) => {
        Object.entries(t.scores || {}).forEach(([sid, v]) => {
          if (!idSet.has(sid) || typeof v !== 'number' || results.some((r) => r.testId === id && r.studentId === sid)) return;
          results.push({ testId: id, studentId: sid, pct: pct(v, t.totalMarks || 0), date: t.date || '', attempts: 1, mode: 'offline' });
        });
      });
      const passOf = (r) => r.pct !== null && r.pct >= passPctOf(tests.get(r.testId), defaultPass);

      const testRows = [...tests.values()].map((t) => {
        const id = String(t._id);
        const rs = results.filter((r) => r.testId === id);
        const allocatedMine = (t.allocated || []).filter((a) => idSet.has(a.studentId)).length;
        return {
          id, name: t.name, type: t.type || '', level: Number(t.level) || 0, levelName: LEVEL_NAME[t.level] || '', batch: t.batch || (t.seriesId ? 'Test series' : ''),
          date: t.date || '', questions: t.qCount, totalMarks: t.totalMarks || 0, passPct: passPctOf(t, defaultPass),
          allocated: allocatedMine, attempted: rs.length, avgPct: avg(rs.map((r) => r.pct).filter((v) => v !== null)),
          passRate: rs.length ? pct(rs.filter(passOf).length, rs.length) : null
        };
      }).sort((a, b) => String(b.date).localeCompare(String(a.date)));

      const studentRows = live.map((s) => {
        const sid = sidOf(s);
        const rs = results.filter((r) => r.studentId === sid).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const base = {
          studentId: sid, name: s.name, batch: s.batchName || '', course: s.course || '',
          progress: s.syllabusCompleted ? 100 : Math.round(Number(s.syllabusProgressPct) || 0),
          taken: rs.length, avgPct: avg(rs.map((r) => r.pct).filter((v) => v !== null)),
          bestPct: rs.length ? Math.max(...rs.map((r) => r.pct || 0)) : null, latestPct: rs[0]?.pct ?? null, lastDate: rs[0]?.date || '',
          passed: rs.filter(passOf).length
        };
        if (kind === 'practice') {
          base.levels = [1, 2, 3].map((lv) => {
            const lt = [...tests.values()].filter((t) => Number(t.level) === lv);
            const allocated = lt.some((t) => (t.allocated || []).some((a) => a.studentId === sid));
            const lr = rs.filter((r) => lt.some((t) => String(t._id) === r.testId));
            const best = lr.length ? Math.max(...lr.map((r) => r.pct || 0)) : null;
            const pass = lr.some(passOf);
            return { level: lv, allocated, attempted: lr.length, best, status: pass ? 'passed' : lr.length ? 'not_passed' : allocated ? 'allocated' : 'locked' };
          });
        } else {
          base.result = !rs.length ? 'not_taken' : rs.some(passOf) ? 'passed' : 'not_passed';
          base.ready = base.result === 'passed' && base.progress >= 75;
        }
        return base;
      });
      const shown = kind === 'mock'
        ? studentRows.filter((r) => r.taken || r.progress >= 60)
        : studentRows;
      const taken = studentRows.filter((r) => r.taken);
      const allRes = results.filter((r) => r.pct !== null);
      const stats = {
        tests: testRows.length,
        studentsTaken: taken.length,
        students: studentRows.length,
        attempts: results.length,
        avgPct: avg(allRes.map((r) => r.pct)),
        passRate: allRes.length ? pct(allRes.filter(passOf).length, allRes.length) : null,
        passPct: defaultPass
      };
      if (kind === 'mock') {
        stats.notTakenNearCompletion = studentRows.filter((r) => !r.taken && r.progress >= 70).length;
        stats.mockPassed = studentRows.filter((r) => r.result === 'passed').length;
      } else {
        stats.levelPassed = [1, 2, 3].map((lv) => studentRows.filter((r) => r.levels[lv - 1].status === 'passed').length);
        stats.levelAllocated = [1, 2, 3].map((lv) => studentRows.filter((r) => r.levels[lv - 1].status !== 'locked').length);
      }
      res.json({ kind, stats, tests: testRows, students: shown.sort((a, b) => (b.taken ? 1 : 0) - (a.taken ? 1 : 0) || (b.progress - a.progress)) });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // CERTIFICATION EXCELLENCE
  // =========================================================================
  router.get('/trainer/academics/certification', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const today = istDate();
      const mb = monthBounds(today);
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? monthBounds(`${req.query.month}-01`) : mb;
      const inMonth = (ymd) => Boolean(ymd) && ymd >= month.from && ymd <= month.to;
      const [students, { t, n }] = await Promise.all([loadStudents(sc), targetsFor(sc)]);
      const quota = (Number(t.certified) || 0) * n;
      const written = students.filter((s) => examWritten(s));
      const monthResults = written.filter((s) => inMonth(ymdOf(s.examDate)));
      const certifiedMonth = monthResults.filter(isCertified);
      const notYet = students.filter((s) => !isCertified(s) && !isPlaced(s));
      const pool = notYet.filter((s) => !examWritten(s) || examNotCleared(s));
      const progressOf = (s) => (s.syllabusCompleted ? 100 : Math.round(Number(s.syllabusProgressPct) || 0));

      const stageOf = (s) => {
        const st = lc(s.examStatus).replace(/not\s*(yet\s*)?(booked|scheduled)/g, '');
        if (examWritten(s) && !examNotCleared(s)) return '';
        if (isYmd(s.examDate) && s.examDate >= today) return 'awaiting';
        if (/slot|book|schedul/.test(st)) return 'slot';
        if (/voucher/.test(st)) return 'voucher';
        if (/payment|paid/.test(st)) return 'payment';
        if (/counsel/.test(st) && /done|complete/.test(st)) return 'counselled';
        if (/counsel/.test(st)) return 'counselling';
        if (s.courseCompletionApproved || s.syllabusCompleted) return 'counselling';
        return '';
      };
      const STAGES = [['counselling', 'Counselling pending'], ['counselled', 'Counselling done'], ['payment', 'Payment verified'], ['voucher', 'Voucher issued'], ['slot', 'Slot booked'], ['awaiting', 'Awaiting exam']];
      const staged = pool.map((s) => ({ s, stage: stageOf(s) })).filter((x) => x.stage);
      const pipeline = STAGES.map(([key, label]) => ({ key, label, count: staged.filter((x) => x.stage === key).length }));

      const alerts = pool.filter((s) => progressOf(s) >= 75 && !staged.some((x) => x.s === s && ['slot', 'awaiting'].includes(x.stage)))
        .map((s) => ({
          studentId: sidOf(s), name: s.name, batch: s.batchName || '', course: s.course || '', syllabus: progressOf(s),
          avgScore: typeof s.assessmentScore === 'number' ? Math.round(s.assessmentScore) : null,
          mockScore: typeof s.mockScore === 'number' ? Math.round(s.mockScore) : null,
          alert: progressOf(s) >= 90 ? 'readiness_review' : 'prepare_booking',
          retake: examNotCleared(s)
        }))
        .sort((a, b) => b.syllabus - a.syllabus || (b.avgScore || 0) - (a.avgScore || 0));
      const results = monthResults.map((s) => ({
        studentId: sidOf(s), name: s.name, batch: s.batchName || '', course: s.course || '', examDate: s.examDate,
        result: isCertified(s) ? 'certified' : 'not_cleared', reattempt: examNotCleared(s) ? (s.examStatus || 'Re-attempt') : ''
      })).sort((a, b) => String(b.examDate).localeCompare(String(a.examDate)));
      res.json({
        month, quota,
        stats: {
          certifiedMonth: certifiedMonth.length,
          quotaAchieved: quota ? Math.round((certifiedMonth.length / quota) * 100) : null,
          appeared: monthResults.length,
          passRate: monthResults.length ? pct(certifiedMonth.length, monthResults.length) : null,
          syllabus90: pool.filter((s) => progressOf(s) >= 90).length,
          syllabus75: pool.filter((s) => progressOf(s) >= 75 && progressOf(s) < 90).length,
          inPipeline: staged.length,
          certifiedLifetime: students.filter(isCertified).length
        },
        pipeline, alerts, results,
        source: 'Exam status, exam date and certification result on each student record (updated by HR / CCCP).'
      });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // ACADEMIC AUDIT — session audit of the trainer's classes
  // =========================================================================
  router.get('/trainer/academics/session-audit', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const range = periodRange(String(req.query.period || 'month'), req.query.from, req.query.to);
      const q = { trainerId: tidMatch(sc), startedAt: { $ne: null } };
      if (range.from) q.startedAt = { $gte: startOf(range.from), $lte: endOf(range.to) };
      const sessions = await LiveClassSession.find(q).select('trainerId trainerName batch course topic combinedBatches classroomMode isLive startedAt endedAt joins attendanceSaved trainerRemarks recordingUrl classRecording.status').sort({ startedAt: -1 }).limit(600).lean();
      const ids = sessions.map((s) => String(s._id));
      const batchNames = [...new Set(sessions.flatMap((s) => [s.batch, ...(s.combinedBatches || [])]).filter(Boolean))];
      const [fb, sizes] = await Promise.all([
        ids.length ? ClassFeedback.find({ sessionId: { $in: ids } }).select('sessionId rating').lean() : [],
        batchNames.length ? Student.aggregate([{ $match: { batchName: { $in: batchNames } } }, { $group: { _id: '$batchName', n: { $sum: 1 } } }]) : []
      ]);
      const sizeBy = new Map(sizes.map((x) => [keyOf(x._id), x.n]));
      const fbBy = new Map();
      fb.forEach((f) => { const l = fbBy.get(f.sessionId) || []; l.push(Number(f.rating) || 0); fbBy.set(f.sessionId, l); });
      const MIN_MIN = 45;
      const rows = sessions.map((s) => {
        const start = new Date(s.startedAt).getTime();
        const end = s.endedAt ? new Date(s.endedAt).getTime() : null;
        const minutes = end ? Math.max(0, Math.round((Math.min(end, start + 240 * 60000) - start) / 60000)) : null;
        const size = [s.batch, ...(s.combinedBatches || [])].reduce((t, b) => t + (sizeBy.get(keyOf(b)) || 0), 0);
        const present = (s.joins || []).length;
        const ratings = fbBy.get(String(s._id)) || [];
        const rating = ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null;
        const checks = [
          { key: 'duration', label: `Ran ${MIN_MIN}+ min`, ok: s.isLive ? null : minutes !== null && minutes >= MIN_MIN },
          { key: 'ended', label: 'Ended properly', ok: s.isLive ? null : Boolean(end) },
          { key: 'topic', label: 'Topic recorded', ok: Boolean(String(s.topic || '').trim()) },
          { key: 'attendance', label: 'Attendance saved', ok: s.classroomMode || s.isLive ? (s.isLive ? null : Boolean(s.attendanceSaved)) : (Boolean(s.attendanceSaved) || present > 0) },
          { key: 'remarks', label: 'Coverage remarks added', ok: s.isLive ? null : Boolean(s.trainerRemarks?.coverage) },
          { key: 'rating', label: 'Student rating 4+', ok: rating === null ? null : rating >= 4 }
        ];
        const applicable = checks.filter((c) => c.ok !== null);
        const score = applicable.length ? Math.round((applicable.filter((c) => c.ok).length / applicable.length) * 100) : null;
        return {
          id: String(s._id), date: ymdOf(s.startedAt), start: s.startedAt, trainerName: s.trainerName, batch: s.batch, combined: (s.combinedBatches || []).length,
          topic: s.topic || '', mode: s.classroomMode ? 'Classroom' : 'Online', live: Boolean(s.isLive), minutes,
          present, size, attendancePct: s.classroomMode ? null : size ? Math.min(100, pct(present, size)) : null,
          coverage: s.trainerRemarks?.coverage || '', remarks: s.trainerRemarks?.remarks || '',
          recorded: Boolean(s.recordingUrl || s.classRecording?.status === 'ready'),
          rating, ratings: ratings.length, checks, score, flags: applicable.filter((c) => !c.ok).map((c) => c.label)
        };
      });
      const done = rows.filter((r) => !r.live);
      const checkKeys = ['duration', 'ended', 'topic', 'attendance', 'remarks', 'rating'];
      const checkSummary = checkKeys.map((k) => {
        const app = rows.map((r) => r.checks.find((c) => c.key === k)).filter((c) => c && c.ok !== null);
        return { key: k, label: app[0]?.label || k, passed: app.filter((c) => c.ok).length, total: app.length, pct: app.length ? pct(app.filter((c) => c.ok).length, app.length) : null };
      });
      const allRatings = rows.filter((r) => r.rating !== null);
      res.json({
        period: range, rows, checks: checkSummary,
        stats: {
          sessions: rows.length,
          hours: Math.round(done.reduce((t, r) => t + (r.minutes || 0), 0) / 6) / 10,
          compliance: avg(rows.map((r) => r.score).filter((v) => v !== null)),
          flagged: rows.filter((r) => r.flags.length).length,
          avgRating: allRatings.length ? Math.round((allRatings.reduce((t, r) => t + r.rating * r.ratings, 0) / allRatings.reduce((t, r) => t + r.ratings, 0)) * 10) / 10 : null,
          avgAttendance: avg(rows.map((r) => r.attendancePct).filter((v) => v !== null))
        }
      });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // LIFETIME ACHIEVEMENT
  // =========================================================================
  router.get('/trainer/academics/lifetime', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const match = tidMatch(sc);
      const [students, batches, firstClass, sessions, demos, mocks, fbAgg, trainer, revisions] = await Promise.all([
        Student.find({ trainerId: match }).select('studentId syllabusCompleted syllabusCompletedAt allocatedTrainerAt handedOverAt createdAt certified examStatus examDate placementStatus placementStage statusGroup').lean(),
        Batch.find({ trainerId: match }).select('batchName startDate createdAt').lean(),
        LiveClassSession.findOne({ trainerId: match, startedAt: { $ne: null } }).sort({ startedAt: 1 }).select('startedAt').lean(),
        LiveClassSession.countDocuments({ trainerId: match, startedAt: { $ne: null } }),
        Demo.find({ trainerId: match }).select('preferredDate timeSlot time status classroomLiveAt').lean(),
        MockInterviewSession.countDocuments({ interviewerId: match, status: 'completed' }),
        ClassFeedback.aggregate([{ $match: { trainerId: match } }, { $group: { _id: null, n: { $sum: 1 }, avg: { $avg: '$rating' }, five: { $sum: { $cond: [{ $gte: ['$rating', 5] }, 1, 0] } } } }]),
        sc.team ? null : Trainer.findOne({ trainerId: sc.tid }).select('trainerName branchName createdAt joiningDate dateOfJoining').lean(),
        RevisionSession.countDocuments({ trainerId: match, status: 'completed' })
      ]);
      const yearOf = (d) => (ymdOf(d) || '').slice(0, 4);
      const conducted = demos.filter(demoConducted);
      const certified = students.filter(isCertified);
      const placed = students.filter(isPlaced);
      const completed = students.filter((s) => s.syllabusCompleted);
      const years = new Map();
      const bump = (y, k) => { if (!y) return; const e = years.get(y) || { year: y, students: 0, completed: 0, certified: 0, placed: 0, demos: 0 }; e[k] += 1; years.set(y, e); };
      students.forEach((s) => bump(yearOf(s.allocatedTrainerAt || s.handedOverAt || s.createdAt), 'students'));
      completed.forEach((s) => bump(yearOf(s.syllabusCompletedAt), 'completed'));
      certified.forEach((s) => bump(String(s.examDate || '').slice(0, 4), 'certified'));
      placed.forEach((s) => bump(yearOf(s.createdAt), 'placed'));
      conducted.forEach((d) => bump(String(d.preferredDate || '').slice(0, 4), 'demos'));
      const months = new Map();
      certified.forEach((s) => { const m = String(s.examDate || '').slice(0, 7); if (m) months.set(m, (months.get(m) || 0) + 1); });
      const bestMonth = [...months.entries()].sort((a, b) => b[1] - a[1])[0] || null;
      const since = ymdOf(trainer?.joiningDate || trainer?.dateOfJoining) || ymdOf(firstClass?.startedAt) || ymdOf(trainer?.createdAt) || '';
      const fbRow = fbAgg[0] || null;
      res.json({
        since, daysOfService: since ? daysBetween(since, istDate()) : null,
        totals: {
          students: students.length, completed: completed.length, certified: certified.length, placed: placed.length,
          batches: new Set(batches.map((b) => keyOf(b.batchName))).size, sessions, demos: new Set(conducted.map((d) => `${d.preferredDate}|${d.timeSlot || d.time || ''}`)).size,
          demoCandidates: conducted.length, mockInterviews: mocks, repeatSessions: revisions,
          ratings: fbRow?.n || 0, rating: fbRow ? Math.round(fbRow.avg * 10) / 10 : null, fiveStar: fbRow?.five || 0
        },
        bestMonth: bestMonth ? { month: bestMonth[0], certified: bestMonth[1] } : null,
        years: [...years.values()].sort((a, b) => a.year.localeCompare(b.year)),
        team: sc.team
      });
    } catch (e) { fail(res, e); }
  });

  // Students of the trainer for pickers (Repeated Classes)
  router.get('/trainer/academics/my-students', async (req, res) => {
    try {
      const sc = await scopeOf(req);
      const list = await Student.find({ trainerId: tidMatch(sc), syllabusCompleted: { $ne: true } }).select('studentId name batchName course assessmentScore mockScore').sort({ batchName: 1, name: 1 }).limit(1500).lean();
      res.json(list.map((s) => ({ studentId: sidOf(s), name: s.name, batch: s.batchName || '', course: s.course || '', assessmentScore: s.assessmentScore, mockScore: s.mockScore })));
    } catch (e) { fail(res, e); }
  });
}
