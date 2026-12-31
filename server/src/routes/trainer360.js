import mongoose from 'mongoose';
import Student from '../models/Student.js';
import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import CourseSyllabus from '../models/CourseSyllabus.js';
import { moduleMatcher } from '../utils/moduleMatch.js';
import { allocatedBatchOf } from '../utils/studentBatch.js';
import { batchCourse, batchModules } from '../utils/courseSyllabusFor.js';
import ClassAttendance from '../models/ClassAttendance.js';
import LiveClassSession from '../models/LiveClassSession.js';
import TrainerAssessment from '../models/TrainerAssessment.js';
import TrainerDoubt from '../models/TrainerDoubt.js';
import Demo from '../models/Demo.js';
import MockInterviewSession from '../models/MockInterviewSession.js';
import TrainerHourlyWork from '../models/TrainerHourlyWork.js';
import TrainingMaterial from '../models/TrainingMaterial.js';
import ConnectGroup from '../models/ConnectGroup.js';
import ConnectMessage from '../models/ConnectMessage.js';
import RevisionSession from '../models/RevisionSession.js';
import RecoveryPlan from '../models/RecoveryPlan.js';
import SyllabusMapMark from '../models/SyllabusMapMark.js';
import TrainerLearning from '../models/TrainerLearning.js';
import TrainerEodNote from '../models/TrainerEodNote.js';
import { loadAcademicPolicy } from '../utils/trainerAcademicPolicy.js';
import { chatUploadUrl, cleanAttachment, attachmentView } from '../utils/chatFiles.js';

// ============================================================================
// TRAINER 360 — sections added from the Trainer 360 concept
//   Student Syllabus Map   GET  /trainer360/syllabus-map · POST /trainer360/syllabus-map/mark
//                          GET  /student-portal/syllabus-map (student's own topics)
//   TF Connect             /trainer360/connect/*  ·  /student-portal/connect/*
//   Revision & Recovery    /trainer360/revision*  ·  /trainer360/recovery*  ·  GET /student-portal/revision
//   Trainer EOD            GET/PUT /trainer360/eod · GET /trainer360/eod/history · GET /trainer360/eod/team
//   My Learning            /trainer360/learning*
//   PPT approval queue     GET /training/materials-approval · PUT /training/materials/:id/approval
//                          DELETE /training/materials/:id/submission (trainer withdraws own submission)
// ============================================================================

const IST = 330;
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const dayRange = (ymd) => { const s = new Date(`${ymd}T00:00:00+05:30`); return [s, new Date(s.getTime() + 864e5)]; };
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
const PRESENT = new Set(['present', 'late']);
let PASS = 60; // refreshed from Policy configuration (weak pass mark) on each request
let REVISION_MARK = 60;
const fmtClock = (min) => { const h = Math.floor(min / 60), m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const parseClock = (v) => {
  const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!m) return null;
  let h = Number(m[1]); const mm = Number(m[2]);
  if (m[3]) { const pm = /pm/i.test(m[3]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  return h * 60 + mm;
};
const studentKey = (st) => String(st.studentId || st._id || '');

const DEFAULT_INDUCTION = [
  'Academy orientation, policies & code of conduct',
  'LMS & PPT library walkthrough',
  'Live class room (screen share, recording, chat)',
  'Class attendance & syllabus tracker',
  'Question bank, test series & level allocation',
  'Doubt box — 24h reply SLA',
  'Demo class process & conversion',
  'Mock interview rubric & feedback',
  'Hourly utilization & daily EOD'
];

export function registerTrainer360Routes(router, deps) {
  const {
    isTrainerLeader, canManageTrainingMaterials, pushNotification, notifyStudent, canSeeBatchSyllabus,
    findStudentByAnyId, findPortalStudent, studentBatchOf, batchMatchKey, courseKeyForSyllabus,
    notifyTrainingLeaders, createEscalation
  } = deps;
  const notify = (p) => Promise.resolve().then(() => pushNotification(p)).catch(() => {});
  // Pass marks from Trainer 360 → Policy configuration
  router.use(/^\/(trainer360|student-portal\/(revision|syllabus-map))/, (req, _res, next) => {
    loadAcademicPolicy().then((p) => { PASS = p.weakPassMark; REVISION_MARK = p.revisionMark; }).catch(() => {}).finally(next);
  });
  const isStudent = (req) => req.user?.department === 'student';
  const myTid = (req) => String(req.user?.trainerId || req.user?.sub || req.user?.id || req.user?._id || '').trim();
  const myName = (req) => String(req.user?.name || req.user?.userName || 'Trainer');
  const leader = (req) => !isStudent(req) && isTrainerLeader(req);
  // Leaders may look at another trainer; everyone else only at themselves
  const targetTid = (req) => {
    const asked = String(req.query?.trainerId || req.body?.trainerId || '').trim();
    if (asked && leader(req)) return asked;
    return myTid(req);
  };
  const portalStudent = async (req) => {
    const st = await findPortalStudent({ studentId: req.user?.studentId, email: req.user?.email });
    if (!st) throw httpErr(404, 'Your student record was not found');
    return st;
  };

  // Batches where this trainer teaches modules of another trainer's batch
  async function guestBatchKeys(tid) {
    if (!tid) return [];
    const docs = await BatchSyllabus.find({ 'modules.assignedTrainerId': tid }).select('batchKey').lean();
    return docs.map((d) => d.batchKey);
  }

  // Students a trainer is responsible for: own students + students of guest batches
  async function studentsOfTrainer(tid) {
    if (!tid) return [];
    // Primary trainer + secondary / tertiary / responsible trainer (Trainer 360 trainer team)
    const own = await Student.find({ $or: [{ trainerId: tid }, { secondaryTrainerId: tid }, { tertiaryTrainerId: tid }, { responsibleTrainerId: tid }] }).lean();
    const keys = await guestBatchKeys(tid);
    if (!keys.length) return own;
    const seen = new Set(own.map((s) => String(s._id)));
    const all = await Student.find({ batchName: { $nin: ['', null] }, trainerId: { $ne: tid } })
      .select('studentId name batchName course trainerId trainerName branch assessmentScore mockScore completedModules mode').lean();
    const extra = all.filter((s) => keys.includes(batchMatchKey(s.batchName)) && !seen.has(String(s._id)));
    return [...own, ...extra];
  }

  async function canTouchStudent(req, st) {
    if (!st) return false;
    if (leader(req)) return true;
    const me = myTid(req);
    if (me && [st.trainerId, st.secondaryTrainerId, st.tertiaryTrainerId, st.responsibleTrainerId].some((x) => String(x || '') === me)) return true;
    const keys = await guestBatchKeys(me);
    return keys.includes(batchMatchKey(studentBatchOf(st)));
  }

  // =========================================================================
  // STUDENT SYLLABUS MAP
  // =========================================================================
  // One batch: modules (batch syllabus, else course syllabus) × students.
  // Cell status, in order of precedence:
  //   manual mark (trainer correction) → completedModules on the student record →
  //   attendance on the module's class dates (present = covered, absent = missed) →
  //   module ticked done without attendance (covered, unverified) →
  //   classes started but not done (in progress) → not started.
  // "Revision" is flagged when the student scored below 60% in a test on that topic.
  async function buildBatchMap(batchKey, students) {
    const names = [...new Set(students.map((s) => studentBatchOf(s)).filter(Boolean))];
    const syl = await BatchSyllabus.findOne({ batchKey }).lean();
    if (syl?.batch) names.push(syl.batch);
    const course = await batchCourse({ batch: names[0] || '', saved: [syl?.course], students: students.map((s) => s.course) });
    const modules = (await batchModules(syl, course)).map((m) => ({
      name: m.name, done: Boolean(m.done), doneAt: m.doneAt || null,
      doneBy: m.doneBy || '', doneByTrainerId: m.doneByTrainerId || '', doneBranch: m.doneBranch || '', creditDay: m.done ? m.creditDay || '' : '',
      assignedTrainerName: m.assignedTrainerName || '', sessions: (m.sessions || []).map((x) => ({ ...x }))
    }));
    const [attendance, tests, marks] = await Promise.all([
      names.length ? ClassAttendance.find({ batch: { $in: [...new Set(names)] } }).sort({ date: 1 }).lean() : [],
      names.length ? TrainerAssessment.find({ batch: { $in: [...new Set(names)] } }).select('name topic totalMarks scores').lean() : [],
      SyllabusMapMark.find({ studentId: { $in: students.map(studentKey) } }).lean()
    ]);
    const markOf = new Map(marks.map((m) => [`${m.studentId}|${norm(m.module)}`, m]));

    const match = moduleMatcher(modules.map((m) => m.name));
    const topicOf = new Map(attendance.map((a) => [a, match.one(a.topic)]));
    const testModules = new Map(tests.map((t) => [t, new Set([...match.all(t.topic), ...match.all(t.name)])]));

    // Class dates per module: syllabus sessions + attendance days whose topic matches
    for (const m of modules) {
      const byDate = new Map(m.sessions.map((s) => [s.date, s]));
      for (const a of attendance) {
        if (topicOf.get(a) === m.name && !byDate.has(a.date)) {
          byDate.set(a.date, { date: a.date, trainerId: a.trainerId, trainerName: a.trainerName, branch: '', source: 'attendance' });
        }
      }
      m.sessions = [...byDate.values()].sort((x, y) => String(x.date).localeCompare(String(y.date)));
    }
    const attOn = (date) => attendance.filter((a) => a.date === date);

    const rows = students.map((st) => {
      const keys = [studentKey(st), String(st._id)];
      const recOf = (a) => { const r = a.records || {}; for (const k of keys) if (r[k]) return String(r[k]).toLowerCase(); return ''; };
      const done = new Set((st.completedModules || []).map((d) => match.one(d)));
      const cells = {};
      const counts = { completed: 0, missed: 0, in_progress: 0, not_started: 0, revision: 0 };
      for (const m of modules) {
        let cell;
        const mark = markOf.get(`${studentKey(st)}|${norm(m.name)}`);
        if (mark && mark.status !== 'clear') {
          cell = { status: mark.status === 'revision' ? 'completed' : mark.status, manual: true, note: mark.note, by: mark.by };
          if (mark.status === 'revision') cell.revision = true;
        } else if (done.has(m.name)) {
          cell = { status: 'completed', source: 'record' };
        } else {
          let present = null, taken = false;
          // Finished under the rule "present that day": only that day counts
          const days = m.creditDay ? [m.sessions.find((s) => s.date === m.creditDay) || { date: m.creditDay, trainerId: m.doneByTrainerId, trainerName: m.doneBy }] : m.sessions;
          for (const s of days) {
            for (const a of attOn(s.date)) {
              const r = recOf(a);
              if (!r) continue;
              taken = true;
              if (PRESENT.has(r)) { present = { ...s, trainerId: a.trainerId || s.trainerId, trainerName: a.trainerName || s.trainerName }; break; }
            }
            if (present) break;
          }
          if (present) {
            cell = { status: m.done ? 'completed' : 'in_progress', date: present.date, by: present.trainerName || '' };
            if (present.trainerId && st.trainerId && present.trainerId !== st.trainerId) cell.otherTrainer = true;
          } else if (taken) {
            cell = { status: 'missed', dates: days.map((s) => s.date) };
          } else if (m.creditDay) {
            // Attendance of that day not taken yet for this student (or they joined later)
            cell = m.creditDay >= istYmd(new Date(Date.now() - 2 * 864e5)) ? { status: 'in_progress', waiting: true } : { status: 'not_started' };
          } else if (m.done) {
            cell = { status: 'completed', unverified: true, by: m.doneBy || '' };
            if (m.doneByTrainerId && st.trainerId && m.doneByTrainerId !== st.trainerId) cell.otherTrainer = true;
          } else if (m.sessions.length) {
            cell = { status: 'in_progress' };
          } else {
            cell = { status: 'not_started' };
          }
        }
        // Low test score on this topic → revision learner
        if (cell.status === 'completed' || cell.status === 'in_progress') {
          const low = tests.find((t) => testModules.get(t).has(m.name) && t.totalMarks > 0 && keys.some((k) => {
            const v = t.scores?.[k];
            return typeof v === 'number' && (v / t.totalMarks) * 100 < REVISION_MARK;
          }));
          if (low) { cell.revision = true; cell.revisionReason = `Below ${REVISION_MARK}% in "${low.name}"`; }
        }
        counts[cell.status] += 1;
        if (cell.revision) counts.revision += 1;
        cells[m.name] = cell;
      }
      const pct = modules.length ? Math.round((counts.completed / modules.length) * 100) : 0;
      return {
        studentId: studentKey(st), _id: String(st._id), name: st.name, trainerId: st.trainerId || '', trainerName: st.trainerName || '',
        assessmentScore: st.assessmentScore ?? null, mockScore: st.mockScore ?? null, cells, counts, pct
      };
    });
    return {
      batchKey,
      batch: syl?.batch || names[0] || '',
      course,
      syllabusSource: syl?.modules?.length ? 'batch' : (modules.length ? 'course' : 'none'),
      modules: modules.map((m) => ({
        name: m.name, done: m.done, doneAt: m.doneAt, doneBy: m.doneBy, assignedTrainerName: m.assignedTrainerName,
        sessions: m.sessions.map((s) => ({ date: s.date, trainerName: s.trainerName, branch: s.branch }))
      })),
      students: rows
    };
  }

  function mapSummary(batches) {
    const missed = [], other = [], revision = [];
    for (const b of batches) {
      for (const s of b.students) {
        for (const [mod, c] of Object.entries(s.cells)) {
          if (c.status === 'missed') missed.push({ studentId: s.studentId, name: s.name, batch: b.batch, module: mod, dates: c.dates || [] });
          if (c.otherTrainer) other.push({ studentId: s.studentId, name: s.name, batch: b.batch, module: mod, by: c.by || '', date: c.date || '' });
          if (c.revision) revision.push({ studentId: s.studentId, name: s.name, batch: b.batch, module: mod, reason: c.revisionReason || 'Marked for revision' });
        }
      }
    }
    return { missed, otherTrainer: other, revision };
  }

  // req given → batches whose syllabus is not allocated to this trainer are left out and named in `locked`
  async function mapForStudents(students, onlyBatch = '', req = null) {
    const groups = new Map();
    for (const st of students) {
      const k = batchMatchKey(studentBatchOf(st));
      if (!k || (onlyBatch && k !== batchMatchKey(onlyBatch))) continue;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(st);
    }
    const keys = [...groups.keys()].slice(0, 15);
    const locked = [];
    const maps = await Promise.all(keys.map(async (k) => {
      if (req) {
        const { batchName, course } = groups.get(k)[0];
        const syl = await BatchSyllabus.findOne({ batchKey: k }).select('course').lean();
        if (!(await canSeeBatchSyllabus(req, batchName, syl, course))) { locked.push(batchName); return null; }
      }
      return buildBatchMap(k, groups.get(k));
    }));
    const batches = maps.filter(Boolean);
    return { batches, summary: mapSummary(batches), truncated: groups.size > keys.length, locked };
  }

  router.get('/trainer360/syllabus-map/batches', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const students = leader(req) && !req.query.trainerId
        ? await Student.find({ batchName: { $nin: ['', null] } }).select('batchName course trainerName branch').lean()
        : await studentsOfTrainer(targetTid(req));
      const map = new Map();
      for (const s of students) {
        const name = studentBatchOf(s);
        const k = batchMatchKey(name);
        if (!k) continue;
        const cur = map.get(k) || { batch: name, course: s.course || '', trainerName: s.trainerName || '', branch: s.branch || '', students: 0 };
        cur.students += 1;
        map.set(k, cur);
      }
      res.json([...map.values()].sort((a, b) => a.batch.localeCompare(b.batch)));
    } catch (e) { fail(res, e); }
  });

  router.get('/trainer360/syllabus-map', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const batch = clean(req.query.batch, 120);
      let students;
      if (leader(req) && batch && !req.query.trainerId) {
        const k = batchMatchKey(batch);
        students = (await Student.find({ batchName: { $nin: ['', null] } }).lean()).filter((s) => batchMatchKey(studentBatchOf(s)) === k);
      } else {
        students = await studentsOfTrainer(targetTid(req));
      }
      res.json(await mapForStudents(students, batch, req));
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/syllabus-map/mark', async (req, res) => {
    try {
      const { studentId, module, status, note } = req.body || {};
      if (!['completed', 'missed', 'revision', 'clear'].includes(status)) throw httpErr(400, 'Pick a status');
      if (!clean(module)) throw httpErr(400, 'Module is required');
      const st = await findStudentByAnyId(String(studentId || ''));
      if (!st) throw httpErr(404, 'Student not found');
      if (!(await canTouchStudent(req, st))) throw httpErr(403, 'This student is not allocated to you.');
      const sid = studentKey(st);
      if (status === 'clear') await SyllabusMapMark.deleteOne({ studentId: sid, module: clean(module) });
      else {
        await SyllabusMapMark.updateOne(
          { studentId: sid, module: clean(module) },
          { $set: { status, note: clean(note, 300), by: myName(req), byId: myTid(req) } },
          { upsert: true }
        );
      }
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  router.get('/student-portal/syllabus-map', async (req, res) => {
    try {
      const st = await portalStudent(req);
      const k = batchMatchKey(studentBatchOf(st));
      if (!k) return res.json({ modules: [], cells: {}, counts: {} });
      const b = await buildBatchMap(k, [st]);
      const me = b.students[0] || { cells: {}, counts: {}, pct: 0 };
      res.json({ batch: b.batch, course: b.course, modules: b.modules.map((m) => ({ name: m.name, done: m.done })), cells: me.cells, counts: me.counts, pct: me.pct });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // TF CONNECT — batch groups (automatic) + study groups (trainer-made)
  // =========================================================================
  async function trainerGroups(req) {
    const tid = myTid(req);
    const isLead = leader(req);
    const students = isLead
      ? await Student.find({ batchName: { $nin: ['', null] } }).select('batchName course trainerId').lean()
      : await studentsOfTrainer(tid);
    const batchMap = new Map();
    for (const s of students) {
      const name = studentBatchOf(s);
      const k = batchMatchKey(name);
      if (!k) continue;
      const cur = batchMap.get(k) || { key: `batch:${k}`, type: 'batch', name, course: s.course || '', members: 0 };
      cur.members += 1;
      batchMap.set(k, cur);
    }
    const study = await ConnectGroup.find(isLead ? { active: true } : { active: true, $or: [{ trainerIds: tid }, { createdById: tid }] }).lean();
    // Branch groups and All India course communities
    const me = await Trainer.findOne({ trainerId: tid }).select('branchName').lean();
    const branchMap = new Map();
    const courseMap = new Map();
    for (const s of isLead ? await Student.find({ batchName: { $nin: ['', null] } }).select('branch course').lean() : students) {
      if (s.branch && (isLead || norm(s.branch) === norm(me?.branchName))) branchMap.set(norm(s.branch), { key: `branch:${norm(s.branch)}`, type: 'branch', name: `${s.branch} — branch group`, course: '' });
      if (courseFamily(s.course)) courseMap.set(courseFamily(s.course), { key: `course:${courseFamily(s.course)}`, type: 'course', name: `${s.course} — All India community`, course: s.course });
    }
    if (me?.branchName && !branchMap.has(norm(me.branchName))) branchMap.set(norm(me.branchName), { key: `branch:${norm(me.branchName)}`, type: 'branch', name: `${me.branchName} — branch group`, course: '' });
    const groups = [
      ...batchMap.values(),
      ...branchMap.values(),
      ...courseMap.values(),
      ...study.map((g) => ({ key: `study:${g._id}`, type: 'study', name: g.name, course: g.course, description: g.description, members: g.memberIds.length, memberIds: g.memberIds, createdBy: g.createdBy, canEdit: isLead || g.createdById === tid }))
    ];
    return withActivity(groups);
  }

  async function withActivity(groups) {
    if (!groups.length) return [];
    const keys = groups.map((g) => g.key);
    const [last, open] = await Promise.all([
      ConnectMessage.aggregate([
        { $match: { groupKey: { $in: keys }, deleted: false } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: '$groupKey', text: { $first: '$text' }, senderName: { $first: '$senderName' }, at: { $first: '$createdAt' } } }
      ]),
      ConnectMessage.aggregate([
        { $match: { groupKey: { $in: keys }, isQuestion: true, answered: false, deleted: false } },
        { $group: { _id: '$groupKey', n: { $sum: 1 } } }
      ])
    ]);
    const lastBy = new Map(last.map((l) => [l._id, l]));
    const openBy = new Map(open.map((o) => [o._id, o.n]));
    return groups
      .map((g) => ({ ...g, last: lastBy.get(g.key) || null, openQuestions: openBy.get(g.key) || 0 }))
      .sort((a, b) => new Date(b.last?.at || 0) - new Date(a.last?.at || 0) || a.name.localeCompare(b.name));
  }

  // Can this request read / post in the group? Returns { name, studentIds? }
  const courseFamily = (c = '') => norm(String(c).replace(/\b(beginner|intermediate|advanced|basic|foundation|online|classroom|offline)\b/ig, '').replace(/\(.*?\)/g, ''));
  async function groupAccess(req, key) {
    const [type, id] = String(key || '').split(':');
    if ((type === 'branch' || type === 'course') && id) {
      if (isStudent(req)) {
        const st = await portalStudent(req);
        const mine = type === 'branch' ? norm(st.branch) : courseFamily(st.course);
        if (mine !== id) throw httpErr(403, 'You can open only your own branch / course community.');
        return { name: type === 'branch' ? `${st.branch} — branch group` : `${st.course} — All India community`, student: st };
      }
      if (leader(req)) return { name: id };
      const t = await Trainer.findOne({ trainerId: myTid(req) }).select('branchName').lean();
      if (type === 'branch' && norm(t?.branchName) !== id) throw httpErr(403, 'This is not your branch group.');
      return { name: id };
    }
    if (type === 'batch' && id) {
      if (isStudent(req)) {
        const st = await portalStudent(req);
        if (batchMatchKey(allocatedBatchOf(st)) !== id) throw httpErr(403, 'You can only open your own batch group.');
        return { name: allocatedBatchOf(st), student: st };
      }
      if (leader(req)) return { name: id };
      const students = await studentsOfTrainer(myTid(req));
      const s = students.find((x) => batchMatchKey(studentBatchOf(x)) === id);
      if (!s) throw httpErr(403, 'This batch is not yours.');
      return { name: studentBatchOf(s) };
    }
    if (type === 'study' && mongoose.isValidObjectId(id)) {
      const g = await ConnectGroup.findById(id).lean();
      if (!g || !g.active) throw httpErr(404, 'Group not found');
      if (isStudent(req)) {
        const st = await portalStudent(req);
        if (!g.memberIds.includes(studentKey(st))) throw httpErr(403, 'You are not a member of this group.');
        return { name: g.name, group: g, student: st };
      }
      const tid = myTid(req);
      if (!leader(req) && !g.trainerIds.includes(tid) && g.createdById !== tid) throw httpErr(403, 'You are not in this group.');
      return { name: g.name, group: g };
    }
    throw httpErr(400, 'Unknown group');
  }

  const groupFilePrefix = (key) => `chat-files/group/${String(key || '').replace(/[^a-zA-Z0-9_-]/g, '_')}/`;
  const msgView = (m) => ({
    id: String(m._id), groupKey: m.groupKey, senderType: m.senderType, senderId: m.senderId, senderName: m.senderName,
    text: m.deleted ? '' : m.text, file: m.deleted ? null : attachmentView(m.attachment), deleted: m.deleted, isQuestion: m.isQuestion, replyTo: m.replyTo, verified: m.verified,
    verifiedBy: m.verifiedBy, answered: m.answered, escalated: m.escalated, escalationNote: m.escalationNote, at: m.createdAt,
    studySession: m.studySession?.title ? { title: m.studySession.title, at: m.studySession.at, link: m.studySession.link || '' } : null,
    reports: (m.reports || []).length
  });

  async function listMessages(req, res) {
    try {
      const key = String(req.query.group || '');
      await groupAccess(req, key);
      const before = req.query.before ? new Date(req.query.before) : null;
      const q = { groupKey: key, ...(before && !Number.isNaN(before.getTime()) ? { createdAt: { $lt: before } } : {}) };
      const list = await ConnectMessage.find(q).sort({ createdAt: -1 }).limit(150).lean();
      const verified = await ConnectMessage.find({ groupKey: key, verified: true, deleted: false }).sort({ verifiedAt: -1 }).limit(30).lean();
      res.json({ messages: list.reverse().map(msgView), verified: verified.map(msgView) });
    } catch (e) { fail(res, e); }
  }

  async function postMessage(req, res) {
    try {
      const { group, text, isQuestion, replyTo } = req.body || {};
      const attachment = cleanAttachment(req.body?.attachment, groupFilePrefix(group));
      const ss = req.body?.studySession;
      const studySession = ss && clean(ss.title, 120) ? {
        title: clean(ss.title, 120),
        at: ss.at && !Number.isNaN(new Date(ss.at).getTime()) ? new Date(ss.at) : null,
        link: /^https:\/\/\S+$/i.test(String(ss.link || '').trim()) ? String(ss.link).trim().slice(0, 500) : ''
      } : null;
      const body = clean(text, 4000) || (studySession ? `📚 Group study: ${studySession.title}` : '') || (attachment ? (/^audio\//.test(attachment.mime || '') ? '🎤 Voice message' : `📎 ${attachment.name}`) : '');
      if (!body) throw httpErr(400, 'Write a message');
      const access = await groupAccess(req, group);
      const student = isStudent(req);
      const st = access.student;
      const doc = await ConnectMessage.create({
        groupKey: group, groupName: access.name,
        senderType: student ? 'student' : 'trainer',
        senderId: student ? studentKey(st) : myTid(req),
        senderName: student ? st.name : myName(req),
        text: body, attachment, isQuestion: Boolean(isQuestion) && student && !studySession, ...(studySession ? { studySession } : {}),
        replyTo: mongoose.isValidObjectId(replyTo) ? String(replyTo) : ''
      });
      // A trainer reply answers the question
      if (!student && doc.replyTo) {
        const q = await ConnectMessage.findOneAndUpdate({ _id: doc.replyTo, groupKey: group, isQuestion: true }, { $set: { answered: true } }, { new: true });
        if (q?.senderType === 'student') {
          notifyStudent(q.senderId, { type: 'connect', title: `${myName(req)} answered your question`, message: body.slice(0, 160), link: 'connect' }).catch(() => {});
        }
      }
      res.status(201).json(msgView(doc));
    } catch (e) { fail(res, e); }
  }

  router.get('/trainer360/connect/groups', async (req, res) => {
    try { if (isStudent(req)) throw httpErr(403, 'Not allowed'); res.json(await trainerGroups(req)); } catch (e) { fail(res, e); }
  });
  // Signed S3 link to share a file in a group (members only)
  async function groupUploadUrl(req, res) {
    try {
      const group = String(req.body?.group || '');
      await groupAccess(req, group);
      res.json(chatUploadUrl(groupFilePrefix(group), req.body || {}));
    } catch (e) { fail(res, e); }
  }
  router.post('/trainer360/connect/upload-url', groupUploadUrl);
  router.post('/student-portal/connect/upload-url', groupUploadUrl);
  router.get('/trainer360/connect/messages', listMessages);
  router.post('/trainer360/connect/messages', postMessage);
  router.get('/student-portal/connect/messages', listMessages);
  router.post('/student-portal/connect/messages', postMessage);

  router.get('/student-portal/connect/groups', async (req, res) => {
    try {
      const st = await portalStudent(req);
      const groups = [];
      const name = allocatedBatchOf(st);
      if (batchMatchKey(name)) groups.push({ key: `batch:${batchMatchKey(name)}`, type: 'batch', name, course: st.course || '' });
      if (norm(st.branch)) groups.push({ key: `branch:${norm(st.branch)}`, type: 'branch', name: `${st.branch} — branch group`, course: st.course || '' });
      if (courseFamily(st.course)) groups.push({ key: `course:${courseFamily(st.course)}`, type: 'course', name: `${st.course} — All India community`, course: st.course || '' });
      const study = await ConnectGroup.find({ active: true, memberIds: studentKey(st) }).lean();
      study.forEach((g) => groups.push({ key: `study:${g._id}`, type: 'study', name: g.name, course: g.course, description: g.description, members: g.memberIds.length }));
      res.json(await withActivity(groups));
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/connect/groups', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const { name, course, description, studentIds = [], trainerIds = [] } = req.body || {};
      if (!clean(name, 80)) throw httpErr(400, 'Give the group a name');
      const ids = [...new Set((Array.isArray(studentIds) ? studentIds : []).map(String))].slice(0, 300);
      if (!leader(req)) {
        const mine = new Set((await studentsOfTrainer(myTid(req))).map(studentKey));
        const foreign = ids.filter((i) => !mine.has(i));
        if (foreign.length) throw httpErr(403, 'You can add only your own students to a study group.');
      }
      const g = await ConnectGroup.create({
        name: clean(name, 80), course: clean(course, 80), description: clean(description, 300),
        memberIds: ids, trainerIds: [...new Set([myTid(req), ...(Array.isArray(trainerIds) ? trainerIds.map(String) : [])])],
        createdBy: myName(req), createdById: myTid(req)
      });
      ids.forEach((sid) => notifyStudent(sid, { type: 'connect', title: `Added to study group "${g.name}"`, message: `${myName(req)} added you to a TF Connect study group.`, link: 'connect' }).catch(() => {}));
      res.status(201).json(g);
    } catch (e) { fail(res, e); }
  });

  // Allow students to create their own study groups (SRS Section 8.2)
  router.post('/student-portal/connect/groups', async (req, res) => {
    try {
      const st = await portalStudent(req);
      const { name, course, description, studentIds = [] } = req.body || {};
      if (!clean(name, 80)) throw httpErr(400, 'Give the group a name');
      const meKey = studentKey(st);
      const ids = [...new Set([meKey, ...(Array.isArray(studentIds) ? studentIds : []).map(String)])].slice(0, 100);
      const g = await ConnectGroup.create({
        name: clean(name, 80),
        course: clean(course || st.course, 80),
        description: clean(description, 300),
        memberIds: ids,
        trainerIds: st.trainerId ? [String(st.trainerId)] : [],
        createdBy: st.name || 'Student',
        createdById: meKey
      });
      res.status(201).json(g);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/connect/groups/:id', async (req, res) => {
    try {
      const g = mongoose.isValidObjectId(req.params.id) ? await ConnectGroup.findById(req.params.id) : null;
      if (!g) throw httpErr(404, 'Group not found');
      if (!leader(req) && g.createdById !== myTid(req)) throw httpErr(403, 'Only the trainer who created the group can change it.');
      const b = req.body || {};
      if (b.name !== undefined) g.name = clean(b.name, 80) || g.name;
      if (b.description !== undefined) g.description = clean(b.description, 300);
      if (Array.isArray(b.studentIds)) {
        const ids = [...new Set(b.studentIds.map(String))].slice(0, 300);
        if (!leader(req)) {
          const mine = new Set((await studentsOfTrainer(myTid(req))).map(studentKey));
          if (ids.some((i) => !mine.has(i) && !g.memberIds.includes(i))) throw httpErr(403, 'You can add only your own students.');
        }
        g.memberIds = ids;
      }
      if (b.active === false) g.active = false;
      await g.save();
      res.json(g);
    } catch (e) { fail(res, e); }
  });

  // Mark an answer verified (pinned for the group)
  router.put('/trainer360/connect/messages/:id/verify', async (req, res) => {
    try {
      const m = mongoose.isValidObjectId(req.params.id) ? await ConnectMessage.findById(req.params.id) : null;
      if (!m) throw httpErr(404, 'Message not found');
      await groupAccess(req, m.groupKey);
      m.verified = req.body?.verified !== false;
      m.verifiedBy = m.verified ? myName(req) : '';
      m.verifiedAt = m.verified ? new Date() : null;
      if (m.isQuestion) m.answered = true;
      await m.save();
      if (m.verified && m.replyTo) await ConnectMessage.updateOne({ _id: m.replyTo }, { $set: { answered: true } });
      res.json(msgView(m));
    } catch (e) { fail(res, e); }
  });

  router.delete('/trainer360/connect/messages/:id', async (req, res) => {
    try {
      const m = mongoose.isValidObjectId(req.params.id) ? await ConnectMessage.findById(req.params.id) : null;
      if (!m) throw httpErr(404, 'Message not found');
      await groupAccess(req, m.groupKey);
      m.deleted = true;
      await m.save();
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // Escalate an unanswered question to the Head of Trainer / Trainer Manager
  async function escalate(req, res) {
    try {
      const m = mongoose.isValidObjectId(req.params.id) ? await ConnectMessage.findById(req.params.id) : null;
      if (!m || !m.isQuestion) throw httpErr(404, 'Question not found');
      const access = await groupAccess(req, m.groupKey);
      if (isStudent(req) && m.senderId !== studentKey(access.student)) throw httpErr(403, 'You can escalate only your own question.');
      if (m.escalated) return res.json(msgView(m));
      m.escalated = true;
      m.escalatedBy = isStudent(req) ? access.student.name : myName(req);
      m.escalatedAt = new Date();
      m.escalationNote = clean(req.body?.note, 300);
      await m.save();
      const title = `TF Connect question escalated · ${m.groupName}`;
      const message = `${m.senderName}: "${m.text.slice(0, 160)}"${m.escalationNote ? ` — ${m.escalationNote}` : ''} (escalated by ${m.escalatedBy})`;
      Promise.resolve().then(() => createEscalation({ title, description: message, type: 'TF Connect', priority: 'urgent', departmentCode: 'training', raisedBy: m.escalatedBy, studentId: m.senderType === 'student' ? m.senderId : '' })).catch(() => {});
      Promise.resolve().then(() => notifyTrainingLeaders({ type: 'connect_escalation', title, message })).catch(() => {});
      res.json(msgView(m));
    } catch (e) { fail(res, e); }
  }
  // Report a message (any member) → trainers / Head of Trainer review it and can remove it
  async function reportMessage(req, res) {
    try {
      const m = mongoose.isValidObjectId(req.params.id) ? await ConnectMessage.findById(req.params.id) : null;
      if (!m || m.deleted) throw httpErr(404, 'Message not found');
      const access = await groupAccess(req, m.groupKey);
      const by = isStudent(req) ? studentKey(access.student) : myTid(req);
      const byName = isStudent(req) ? access.student?.name : myName(req);
      if ((m.reports || []).some((r) => r.by === by)) return res.json({ success: true, already: true });
      m.reports.push({ by, byName, reason: clean(req.body?.reason, 300) });
      await m.save();
      notifyTrainingLeaders({ type: 'connect', title: `Message reported in ${m.groupName || 'TF Connect'}`, message: `${byName} reported a message from ${m.senderName}: "${String(m.text).slice(0, 120)}"${req.body?.reason ? ` — ${clean(req.body.reason, 120)}` : ''}`, createdBy: byName }).catch(() => {});
      res.json({ success: true });
    } catch (e) { fail(res, e); }
  }
  router.post('/student-portal/connect/messages/:id/report', reportMessage);
  router.post('/trainer360/connect/messages/:id/report', reportMessage);

  router.put('/trainer360/connect/messages/:id/escalate', escalate);
  router.put('/student-portal/connect/messages/:id/escalate', escalate);

  router.get('/trainer360/connect/escalations', async (req, res) => {
    try {
      if (!leader(req)) throw httpErr(403, 'Only Head / Manager / TL');
      const list = await ConnectMessage.find({ escalated: true, deleted: false }).sort({ escalatedAt: -1 }).limit(100).lean();
      res.json(list.map(msgView).map((m, i) => ({ ...m, groupName: list[i].groupName, escalatedBy: list[i].escalatedBy, escalatedAt: list[i].escalatedAt })));
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // REVISION & INTERVIEW EXCELLENCE sessions
  // =========================================================================
  const TYPE_LABEL = { cpc_revision: 'CPC / exam revision', missed_topic: 'Missed-topic recovery class', interview_excellence: 'Interview Excellence', expert: 'Expert session', remedial: 'Weak student remedial session', exam_prep: 'Special examination preparation', repeat_batch: 'Repeat class' };

  router.get('/trainer360/revision', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const since = istYmd(new Date(Date.now() - 45 * 864e5));
      const q = { date: { $gte: since } };
      if (!(leader(req) && req.query.scope === 'all')) q.trainerId = targetTid(req);
      res.json(await RevisionSession.find(q).sort({ date: 1, startMin: 1 }).limit(300).lean());
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/revision', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const b = req.body || {};
      if (!TYPE_LABEL[b.type]) throw httpErr(400, 'Pick a session type');
      if (!clean(b.title, 120)) throw httpErr(400, 'Give the session a title');
      if (!isYmd(b.date)) throw httpErr(400, 'Pick a date');
      const startMin = Number.isFinite(Number(b.startMin)) && b.startMin !== '' ? Number(b.startMin) : parseClock(b.time);
      if (startMin === null || !Number.isFinite(startMin)) throw httpErr(400, 'Pick a start time');
      if (b.date < istYmd()) throw httpErr(400, 'That date has already passed');
      const ids = [...new Set((Array.isArray(b.studentIds) ? b.studentIds : []).map(String))].slice(0, 200);
      const reasons = b.reasons && typeof b.reasons === 'object' ? b.reasons : {};
      const sts = ids.length ? await Student.find({ $or: [{ studentId: { $in: ids } }, { _id: { $in: ids.filter((i) => mongoose.isValidObjectId(i)) } }] }).lean() : [];
      if (!leader(req)) {
        for (const st of sts) if (!(await canTouchStudent(req, st))) throw httpErr(403, `${st.name} is not your student. Ask the Trainer Manager to invite other trainers' students.`);
      }
      const doc = await RevisionSession.create({
        type: b.type, title: clean(b.title, 120), topic: clean(b.topic, 120), course: clean(b.course, 80), batch: clean(b.batch, 120),
        date: b.date, startMin, durationMin: Math.min(240, Math.max(15, Number(b.durationMin) || 60)),
        mode: b.mode === 'classroom' ? 'classroom' : 'online', joinLink: clean(b.joinLink, 500), location: clean(b.location, 160),
        trainerId: myTid(req), trainerName: myName(req), branch: req.user?.branch || '', expertName: clean(b.expertName, 120),
        students: sts.map((s) => ({ studentId: studentKey(s), name: s.name, batch: studentBatchOf(s), reason: clean(reasons[studentKey(s)] || reasons[String(s._id)] || '', 160) })),
        notes: clean(b.notes, 1000), createdBy: myName(req)
      });
      for (const s of doc.students) {
        notifyStudent(s.studentId, {
          type: 'revision', link: 'revision',
          title: `${TYPE_LABEL[doc.type]}: ${doc.title}`,
          message: `${doc.date} at ${fmtClock(doc.startMin)} with ${doc.expertName || doc.trainerName}${doc.mode === 'classroom' ? ` · ${doc.location || 'classroom'}` : ' · online'}${s.reason ? ` · ${s.reason}` : ''}`
        }).catch(() => {});
      }
      res.status(201).json(doc);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/revision/:id', async (req, res) => {
    try {
      const doc = mongoose.isValidObjectId(req.params.id) ? await RevisionSession.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Session not found');
      if (!leader(req) && doc.trainerId !== myTid(req)) throw httpErr(403, 'This session belongs to another trainer.');
      const b = req.body || {};
      if (['scheduled', 'completed', 'cancelled'].includes(b.status)) doc.status = b.status;
      if (b.notes !== undefined) doc.notes = clean(b.notes, 1000);
      if (b.joinLink !== undefined) doc.joinLink = clean(b.joinLink, 500);
      if (b.attendance && typeof b.attendance === 'object') {
        doc.students.forEach((s) => { const v = b.attendance[s.studentId]; if (['present', 'absent', ''].includes(v)) s.attendance = v; });
        // Present in a missed-topic class → the module counts as covered on the Syllabus Map
        if (doc.type === 'missed_topic' && doc.topic) {
          for (const s of doc.students.filter((x) => x.attendance === 'present')) {
            await SyllabusMapMark.updateOne(
              { studentId: s.studentId, module: doc.topic },
              { $set: { status: 'completed', note: `Recovery class ${doc.date}`, by: myName(req), byId: myTid(req) } },
              { upsert: true }
            ).catch(() => {});
          }
        }
      }
      if (b.status === 'cancelled') {
        doc.students.forEach((s) => notifyStudent(s.studentId, { type: 'revision', link: 'revision', title: `Cancelled: ${doc.title}`, message: `${doc.date} ${fmtClock(doc.startMin)} session was cancelled.` }).catch(() => {}));
      }
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  // Who needs revision: weak students + students with missed modules
  router.get('/trainer360/revision/suggestions', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const students = await studentsOfTrainer(targetTid(req));
      const weak = students
        .map((s) => {
          const a = typeof s.assessmentScore === 'number' ? Math.round(s.assessmentScore) : null;
          const m = typeof s.mockScore === 'number' ? Math.round(s.mockScore) : null;
          const reasons = [];
          if (a !== null && a < PASS) reasons.push(`Assessment ${a}%`);
          if (m !== null && m < PASS) reasons.push(`Mock ${m}%`);
          return reasons.length ? { studentId: studentKey(s), name: s.name, batch: studentBatchOf(s), course: s.course, assessment: a, mock: m, reason: reasons.join(' · ') } : null;
        })
        .filter(Boolean);
      const { summary } = await mapForStudents(students);
      const byTopic = new Map();
      for (const x of summary.missed) {
        const k = `${x.batch}|${x.module}`;
        const cur = byTopic.get(k) || { batch: x.batch, topic: x.module, students: [] };
        cur.students.push({ studentId: x.studentId, name: x.name });
        byTopic.set(k, cur);
      }
      const activePlans = await RecoveryPlan.find({ studentId: { $in: weak.map((w) => w.studentId) }, status: 'active' }).select('studentId').lean();
      const planned = new Set(activePlans.map((p) => p.studentId));
      res.json({
        weak: weak.map((w) => ({ ...w, hasPlan: planned.has(w.studentId) })),
        missedTopics: [...byTopic.values()].sort((a, b) => b.students.length - a.students.length),
        revisionLearners: summary.revision
      });
    } catch (e) { fail(res, e); }
  });

  // ---- Recovery plans ----
  router.get('/trainer360/recovery', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const q = leader(req) && req.query.scope === 'all' ? {} : { trainerId: targetTid(req) };
      if (req.query.status) q.status = String(req.query.status);
      res.json(await RecoveryPlan.find(q).sort({ status: 1, updatedAt: -1 }).limit(300).lean());
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/recovery', async (req, res) => {
    try {
      const b = req.body || {};
      const st = await findStudentByAnyId(String(b.studentId || ''));
      if (!st) throw httpErr(404, 'Student not found');
      if (!(await canTouchStudent(req, st))) throw httpErr(403, 'This student is not allocated to you.');
      const sid = studentKey(st);
      if (await RecoveryPlan.exists({ studentId: sid, status: 'active' })) throw httpErr(409, `${st.name} already has an active recovery plan.`);
      const actions = (Array.isArray(b.actions) ? b.actions : []).map((t) => clean(t, 200)).filter(Boolean).slice(0, 15);
      const doc = await RecoveryPlan.create({
        studentId: sid, studentName: st.name, batch: studentBatchOf(st), course: st.course || '',
        trainerId: st.trainerId || myTid(req), trainerName: st.trainerName || myName(req),
        reason: clean(b.reason, 300), baselineAssessment: typeof st.assessmentScore === 'number' ? Math.round(st.assessmentScore) : null,
        baselineMock: typeof st.mockScore === 'number' ? Math.round(st.mockScore) : null,
        targetScore: Math.min(100, Math.max(PASS, Number(b.targetScore) || 70)),
        weakTopics: (Array.isArray(b.weakTopics) ? b.weakTopics : []).map((t) => clean(t, 100)).filter(Boolean).slice(0, 20),
        actions: actions.map((text) => ({ text })),
        reviewDate: isYmd(b.reviewDate) ? b.reviewDate : '',
        log: [{ by: myName(req), text: 'Plan created' }], createdBy: myName(req)
      });
      notifyStudent(sid, { type: 'recovery', link: 'revision', title: 'Your recovery plan is ready', message: `${myName(req)} set a plan to reach ${doc.targetScore}%${doc.reviewDate ? ` by ${doc.reviewDate}` : ''}.` }).catch(() => {});
      res.status(201).json(doc);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/recovery/:id', async (req, res) => {
    try {
      const doc = mongoose.isValidObjectId(req.params.id) ? await RecoveryPlan.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Plan not found');
      const st = await findStudentByAnyId(doc.studentId);
      if (!leader(req) && doc.trainerId !== myTid(req) && !(await canTouchStudent(req, st))) throw httpErr(403, 'This plan belongs to another trainer.');
      const b = req.body || {};
      const by = myName(req);
      if (Number.isInteger(b.toggleAction) && doc.actions[b.toggleAction]) {
        const a = doc.actions[b.toggleAction];
        a.done = !a.done; a.doneAt = a.done ? new Date() : null;
        doc.log.push({ by, text: `${a.done ? 'Done' : 'Reopened'}: ${a.text}` });
      }
      if (clean(b.addAction, 200)) { doc.actions.push({ text: clean(b.addAction, 200) }); doc.log.push({ by, text: `Action added: ${clean(b.addAction, 200)}` }); }
      if (Array.isArray(b.weakTopics)) doc.weakTopics = b.weakTopics.map((t) => clean(t, 100)).filter(Boolean).slice(0, 20);
      if (b.reviewDate !== undefined && (isYmd(b.reviewDate) || b.reviewDate === '')) doc.reviewDate = b.reviewDate;
      if (clean(b.logNote, 300)) doc.log.push({ by, text: clean(b.logNote, 300) });
      if (['active', 'completed', 'escalated', 'closed'].includes(b.status) && b.status !== doc.status) {
        doc.status = b.status;
        if (b.outcomeScore !== undefined && b.outcomeScore !== '' && Number.isFinite(Number(b.outcomeScore))) doc.outcomeScore = Math.min(100, Math.max(0, Math.round(Number(b.outcomeScore))));
        doc.outcomeNote = clean(b.outcomeNote, 300);
        doc.log.push({ by, text: `Status → ${b.status}${doc.outcomeScore !== null && doc.outcomeScore !== undefined ? ` (score ${doc.outcomeScore}%)` : ''}` });
        if (b.status === 'escalated') {
          notifyTrainingLeaders({ type: 'recovery_escalation', title: `Recovery plan escalated: ${doc.studentName}`, message: `${doc.batch} · ${doc.reason || ''} · by ${by}${doc.outcomeNote ? ` — ${doc.outcomeNote}` : ''}` }).catch(() => {});
        }
      }
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.get('/student-portal/revision', async (req, res) => {
    try {
      const st = await portalStudent(req);
      const sid = studentKey(st);
      const since = istYmd(new Date(Date.now() - 30 * 864e5));
      const [sessions, plans] = await Promise.all([
        RevisionSession.find({ 'students.studentId': sid, date: { $gte: since } }).sort({ date: 1, startMin: 1 }).lean(),
        RecoveryPlan.find({ studentId: sid }).sort({ createdAt: -1 }).limit(5).lean()
      ]);
      res.json({
        sessions: sessions.map((s) => ({
          id: String(s._id), type: s.type, typeLabel: TYPE_LABEL[s.type], title: s.title, topic: s.topic, date: s.date, time: fmtClock(s.startMin),
          durationMin: s.durationMin, mode: s.mode, joinLink: s.status === 'scheduled' ? s.joinLink : '', location: s.location,
          trainerName: s.expertName || s.trainerName, status: s.status, reason: s.students.find((x) => x.studentId === sid)?.reason || '',
          attendance: s.students.find((x) => x.studentId === sid)?.attendance || ''
        })),
        plans: plans.map((p) => ({ id: String(p._id), status: p.status, reason: p.reason, targetScore: p.targetScore, reviewDate: p.reviewDate, weakTopics: p.weakTopics, actions: p.actions.map((a) => ({ text: a.text, done: a.done })), trainerName: p.trainerName, outcomeScore: p.outcomeScore }))
      });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // TRAINER EOD — computed live from the day's work; only "Other work" is typed
  // =========================================================================
  async function computeEod(date, trainers) {
    const ids = trainers.map((t) => t.trainerId).filter(Boolean);
    const [from, to] = dayRange(date);
    const inDay = { $gte: from, $lt: to };
    const [live, att, demos, doubtsReplied, doubtsOpen, tests, mocks, syl, revs, plans, util, notes] = await Promise.all([
      LiveClassSession.find({ trainerId: { $in: ids }, startedAt: inDay }).select('trainerId batch topic startedAt endedAt joins').lean(),
      ClassAttendance.find({ trainerId: { $in: ids }, date }).lean(),
      Demo.find({ trainerId: { $in: ids }, preferredDate: date }).select('trainerId candidateName status course timeSlot').lean(),
      TrainerDoubt.find({ trainerId: { $in: ids }, repliedAt: inDay }).select('trainerId').lean(),
      TrainerDoubt.find({ trainerId: { $in: ids }, status: { $nin: ['Replied', 'Resolved'] }, resolvedByStudent: { $ne: true } }).select('trainerId').lean(),
      TrainerAssessment.find({ trainerId: { $in: ids }, $or: [{ date }, { createdAt: inDay }] }).select('trainerId name type').lean(),
      MockInterviewSession.find({ interviewerId: { $in: ids }, date }).select('interviewerId studentName status').lean(),
      BatchSyllabus.find({ 'modules.doneByTrainerId': { $in: ids }, 'modules.doneAt': inDay }).select('batch modules.name modules.doneAt modules.doneByTrainerId').lean(),
      RevisionSession.find({ trainerId: { $in: ids }, date, status: { $ne: 'cancelled' } }).select('trainerId title type status students').lean(),
      RecoveryPlan.find({ trainerId: { $in: ids }, updatedAt: inDay }).select('trainerId').lean(),
      TrainerHourlyWork.find({ userId: { $in: ids }, date }).select('userId utilizationPercentage totalActualHours totalPlannedHours completedTasksCount').lean(),
      TrainerEodNote.find({ trainerId: { $in: ids }, date }).lean()
    ]);
    const now = Date.now();
    return trainers.map((t) => {
      const id = t.trainerId;
      const classes = [];
      for (const s of live.filter((x) => x.trainerId === id)) {
        const end = s.endedAt ? new Date(s.endedAt).getTime() : Math.min(now, to.getTime());
        const minutes = Math.max(0, Math.round((end - new Date(s.startedAt).getTime()) / 60000));
        const a = att.find((x) => x.trainerId === id && batchMatchKey(x.batch) === batchMatchKey(s.batch));
        const recs = a ? Object.values(a.records || {}).map((v) => String(v).toLowerCase()) : [];
        classes.push({ batch: s.batch, topic: s.topic || a?.topic || '', mode: 'online', minutes, live: !s.endedAt, joined: (s.joins || []).length, present: recs.filter((v) => PRESENT.has(v)).length, absent: recs.filter((v) => v === 'absent').length });
      }
      for (const a of att.filter((x) => x.trainerId === id)) {
        if (classes.some((c) => batchMatchKey(c.batch) === batchMatchKey(a.batch))) continue;
        const recs = Object.values(a.records || {}).map((v) => String(v).toLowerCase());
        classes.push({ batch: a.batch, topic: a.topic || '', mode: 'classroom', minutes: 0, present: recs.filter((v) => PRESENT.has(v)).length, absent: recs.filter((v) => v === 'absent').length });
      }
      const myDemos = demos.filter((d) => d.trainerId === id);
      const dStatus = (d) => String(d.status || '').toLowerCase();
      const modulesDone = [];
      for (const b of syl) for (const m of b.modules || []) {
        if (m.doneByTrainerId === id && m.doneAt && new Date(m.doneAt) >= from && new Date(m.doneAt) < to) modulesDone.push(`${b.batch}: ${m.name}`);
      }
      const u = util.find((x) => x.userId === id);
      const n = notes.find((x) => x.trainerId === id);
      const onlineMin = classes.reduce((s, c) => s + (c.minutes || 0), 0);
      return {
        trainerId: id, trainerName: t.trainerName, branch: t.branchName || '', date,
        classes,
        totals: {
          classes: classes.length,
          onlineHours: Math.round((onlineMin / 60) * 10) / 10,
          classroomSessions: classes.filter((c) => c.mode === 'classroom').length,
          studentsPresent: classes.reduce((s, c) => s + (c.present || 0), 0),
          studentsAbsent: classes.reduce((s, c) => s + (c.absent || 0), 0),
          demosAllocated: myDemos.length,
          demosConducted: myDemos.filter((d) => /attend|conduct|complete|done/.test(dStatus(d))).length,
          demosNoShow: myDemos.filter((d) => /miss|no.?show/.test(dStatus(d))).length,
          doubtsAnswered: doubtsReplied.filter((d) => d.trainerId === id).length,
          doubtsPending: doubtsOpen.filter((d) => d.trainerId === id).length,
          testsCreated: tests.filter((x) => x.trainerId === id).length,
          mockInterviews: mocks.filter((m) => m.interviewerId === id && m.status === 'completed').length,
          mockScheduled: mocks.filter((m) => m.interviewerId === id && ['scheduled', 'live'].includes(m.status)).length,
          modulesCompleted: modulesDone.length,
          revisionSessions: revs.filter((r) => r.trainerId === id).length,
          recoveryUpdates: plans.filter((p) => p.trainerId === id).length,
          utilization: u ? u.utilizationPercentage : null
        },
        demos: myDemos.map((d) => ({ name: d.candidateName, course: d.course, slot: d.timeSlot, status: d.status })),
        modulesDone,
        revision: revs.filter((r) => r.trainerId === id).map((r) => ({ title: r.title, type: r.type, status: r.status, students: (r.students || []).length })),
        otherWork: n?.otherWork || '',
        submittedAt: n?.submittedAt || null
      };
    });
  }

  async function trainerDoc(tid, req) {
    const t = await Trainer.findOne({ trainerId: tid }).select('trainerId trainerName branchName').lean();
    return t || { trainerId: tid, trainerName: tid === myTid(req) ? myName(req) : tid, branchName: req.user?.branch || '' };
  }

  router.get('/trainer360/eod', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const date = isYmd(req.query.date) ? req.query.date : istYmd();
      const t = await trainerDoc(targetTid(req), req);
      res.json((await computeEod(date, [t]))[0]);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/eod', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const tid = myTid(req); // only your own EOD
      const date = isYmd(req.body?.date) ? req.body.date : istYmd();
      if (date !== istYmd() && date !== istYmd(new Date(Date.now() - 864e5))) throw httpErr(400, 'Other work can be written only for today (or yesterday).');
      const set = { trainerName: myName(req), otherWork: clean(req.body?.otherWork, 3000) };
      if (req.body?.submit) set.submittedAt = new Date();
      await TrainerEodNote.updateOne({ trainerId: tid, date }, { $set: set }, { upsert: true });
      const t = await trainerDoc(tid, req);
      res.json((await computeEod(date, [t]))[0]);
    } catch (e) { fail(res, e); }
  });

  router.get('/trainer360/eod/history', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      const t = await trainerDoc(targetTid(req), req);
      const days = Math.min(31, Math.max(1, Number(req.query.days) || 14));
      const dates = Array.from({ length: days }, (_, i) => istYmd(new Date(Date.now() - (i + 1) * 864e5)));
      // A week of days together (each day is a dozen small reads), not one day after another
      const out = [];
      for (let i = 0; i < dates.length; i += 7) out.push(...await Promise.all(dates.slice(i, i + 7).map(async (d) => (await computeEod(d, [t]))[0])));
      res.json(out.map((e) => ({ date: e.date, totals: e.totals, otherWork: e.otherWork, submittedAt: e.submittedAt, classes: e.classes, modulesDone: e.modulesDone, demos: e.demos, revision: e.revision })));
    } catch (e) { fail(res, e); }
  });

  router.get('/trainer360/eod/team', async (req, res) => {
    try {
      if (!leader(req)) throw httpErr(403, 'Only Head / Manager / TL');
      const date = isYmd(req.query.date) ? req.query.date : istYmd();
      const q = { active: { $ne: false } };
      if (req.query.branch) q.branchName = new RegExp(String(req.query.branch).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const trainers = await Trainer.find(q).select('trainerId trainerName branchName').lean();
      const list = await computeEod(date, trainers.filter((t) => t.trainerId));
      res.json(list.sort((a, b) => b.totals.onlineHours - a.totals.onlineHours || a.trainerName.localeCompare(b.trainerName)));
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // MY LEARNING — induction, internal assessments, certifications, development plan
  // =========================================================================
  async function learningDoc(tid, req) {
    let doc = await TrainerLearning.findOne({ trainerId: tid });
    if (!doc) {
      const t = await trainerDoc(tid, req);
      doc = await TrainerLearning.create({ trainerId: tid, trainerName: t.trainerName, branch: t.branchName || '', induction: DEFAULT_INDUCTION.map((item) => ({ item })) });
    }
    return doc;
  }
  const learningAccess = (req) => {
    if (isStudent(req)) throw httpErr(403, 'Not allowed');
    const tid = targetTid(req);
    if (!tid) throw httpErr(400, 'No trainer selected');
    return { tid, own: tid === myTid(req), lead: leader(req) };
  };
  const findSub = (arr, id) => arr.find((x) => String(x._id) === String(id));

  router.get('/trainer360/learning', async (req, res) => {
    try { const { tid } = learningAccess(req); res.json(await learningDoc(tid, req)); } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/learning/induction/:iid', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      const doc = await learningDoc(tid, req);
      const it = findSub(doc.induction, req.params.iid);
      if (!it) throw httpErr(404, 'Item not found');
      if (req.body?.verify !== undefined) {
        if (!lead || own) throw httpErr(403, 'Only your Head / Manager / TL can verify induction.');
        it.verifiedBy = req.body.verify ? myName(req) : ''; it.verifiedAt = req.body.verify ? new Date() : null;
        if (req.body.verify) { it.done = true; it.doneAt = it.doneAt || new Date(); }
      } else {
        if (!own && !lead) throw httpErr(403, 'Not allowed');
        it.done = Boolean(req.body?.done); it.doneAt = it.done ? new Date() : null;
        if (!it.done) { it.verifiedBy = ''; it.verifiedAt = null; }
      }
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/learning/induction', async (req, res) => {
    try {
      const { tid, lead } = learningAccess(req);
      if (!lead) throw httpErr(403, 'Only Head / Manager / TL can add induction items.');
      const doc = await learningDoc(tid, req);
      if (!clean(req.body?.item, 160)) throw httpErr(400, 'Write the item');
      doc.induction.push({ item: clean(req.body.item, 160) });
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/learning/assessments', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!lead || own) throw httpErr(403, "Internal assessments are recorded by the trainer's Head / Manager / TL.");
      const b = req.body || {};
      const max = Math.max(1, Number(b.maxScore) || 100);
      const score = Number(b.score);
      if (!clean(b.name, 120) || !Number.isFinite(score) || score < 0 || score > max) throw httpErr(400, 'Enter the assessment name and a valid score');
      const doc = await learningDoc(tid, req);
      doc.assessments.push({ name: clean(b.name, 120), subject: clean(b.subject, 80), score, maxScore: max, date: isYmd(b.date) ? b.date : istYmd(), by: myName(req), remarks: clean(b.remarks, 300) });
      await doc.save();
      notify({ audience: 'trainer', recipientId: tid, recipientName: doc.trainerName, type: 'learning', title: `Internal assessment recorded: ${clean(b.name, 120)}`, message: `${score}/${max} · by ${myName(req)}` });
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.delete('/trainer360/learning/assessments/:aid', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!lead || own) throw httpErr(403, 'Not allowed');
      const doc = await learningDoc(tid, req);
      doc.assessments = doc.assessments.filter((a) => String(a._id) !== req.params.aid);
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  const CERT_STATUS = ['planned', 'preparing', 'exam_booked', 'certified', 'expired'];
  router.post('/trainer360/learning/certifications', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!own && !lead) throw httpErr(403, 'Not allowed');
      const b = req.body || {};
      if (!clean(b.name, 80)) throw httpErr(400, 'Certification name is required');
      const doc = await learningDoc(tid, req);
      doc.certifications.push({ name: clean(b.name, 80), certNo: clean(b.certNo, 60), status: CERT_STATUS.includes(b.status) ? b.status : 'planned', issuedOn: isYmd(b.issuedOn) ? b.issuedOn : '', expiresOn: isYmd(b.expiresOn) ? b.expiresOn : '', note: clean(b.note, 200) });
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/learning/certifications/:cid', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!own && !lead) throw httpErr(403, 'Not allowed');
      const doc = await learningDoc(tid, req);
      const c = findSub(doc.certifications, req.params.cid);
      if (!c) throw httpErr(404, 'Certification not found');
      const b = req.body || {};
      if (CERT_STATUS.includes(b.status)) c.status = b.status;
      if (b.certNo !== undefined) c.certNo = clean(b.certNo, 60);
      if (b.issuedOn !== undefined) c.issuedOn = isYmd(b.issuedOn) ? b.issuedOn : '';
      if (b.expiresOn !== undefined) c.expiresOn = isYmd(b.expiresOn) ? b.expiresOn : '';
      if (b.note !== undefined) c.note = clean(b.note, 200);
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.delete('/trainer360/learning/certifications/:cid', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!own && !lead) throw httpErr(403, 'Not allowed');
      const doc = await learningDoc(tid, req);
      doc.certifications = doc.certifications.filter((c) => String(c._id) !== req.params.cid);
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/learning/goals', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!own && !lead) throw httpErr(403, 'Not allowed');
      if (!clean(req.body?.goal, 200)) throw httpErr(400, 'Write the goal');
      const doc = await learningDoc(tid, req);
      doc.devPlan.push({ goal: clean(req.body.goal, 200), targetDate: isYmd(req.body?.targetDate) ? req.body.targetDate : '', updatedAt: new Date() });
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/learning/goals/:gid', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!own && !lead) throw httpErr(403, 'Not allowed');
      const doc = await learningDoc(tid, req);
      const g = findSub(doc.devPlan, req.params.gid);
      if (!g) throw httpErr(404, 'Goal not found');
      const b = req.body || {};
      if (['open', 'in_progress', 'achieved', 'dropped'].includes(b.status)) g.status = b.status;
      if (b.targetDate !== undefined) g.targetDate = isYmd(b.targetDate) ? b.targetDate : '';
      if (b.leaderNote !== undefined) { if (!lead || own) throw httpErr(403, 'Only your Head / Manager / TL can add a review note.'); g.leaderNote = clean(b.leaderNote, 300); }
      g.updatedAt = new Date();
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.delete('/trainer360/learning/goals/:gid', async (req, res) => {
    try {
      const { tid, own, lead } = learningAccess(req);
      if (!own && !lead) throw httpErr(403, 'Not allowed');
      const doc = await learningDoc(tid, req);
      doc.devPlan = doc.devPlan.filter((g) => String(g._id) !== req.params.gid);
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.get('/trainer360/learning/team', async (req, res) => {
    try {
      if (!leader(req)) throw httpErr(403, 'Only Head / Manager / TL');
      const [trainers, docs] = await Promise.all([
        Trainer.find({ active: { $ne: false } }).select('trainerId trainerName branchName').lean(),
        TrainerLearning.find().lean()
      ]);
      const by = new Map(docs.map((d) => [d.trainerId, d]));
      const today = istYmd();
      res.json(trainers.filter((t) => t.trainerId).map((t) => {
        const d = by.get(t.trainerId);
        const ind = d?.induction || [];
        const asm = d?.assessments || [];
        const avg = asm.length ? Math.round(asm.reduce((s, a) => s + (a.score / (a.maxScore || 100)) * 100, 0) / asm.length) : null;
        return {
          trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '',
          inductionPct: ind.length ? Math.round((ind.filter((i) => i.done).length / ind.length) * 100) : 0,
          inductionVerified: ind.filter((i) => i.verifiedBy).length, inductionTotal: ind.length || DEFAULT_INDUCTION.length,
          assessments: asm.length, assessmentAvg: avg,
          certified: (d?.certifications || []).filter((c) => c.status === 'certified' && (!c.expiresOn || c.expiresOn >= today)).map((c) => c.name),
          expiring: (d?.certifications || []).filter((c) => c.expiresOn && c.expiresOn >= today && c.expiresOn <= istYmd(new Date(Date.now() + 60 * 864e5))).map((c) => c.name),
          openGoals: (d?.devPlan || []).filter((g) => ['open', 'in_progress'].includes(g.status)).length
        };
      }).sort((a, b) => a.trainerName.localeCompare(b.trainerName)));
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // PPT / MATERIAL APPROVAL QUEUE (Head of Trainer / Trainer Manager)
  // =========================================================================
  router.get('/training/materials-approval', async (req, res) => {
    try {
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      if (canManageTrainingMaterials(req)) {
        const since = new Date(Date.now() - 30 * 864e5);
        const list = await TrainingMaterial.find({ $or: [{ approvalStatus: 'pending' }, { approvalStatus: { $in: ['approved', 'rejected'] }, approvalDecidedAt: { $gte: since }, approvalRequested: true }] })
          .sort({ approvalStatus: -1, createdAt: -1 }).limit(200).lean();
        return res.json({ canDecide: true, items: list });
      }
      // A trainer sees their own submissions
      const me = myTid(req);
      const list = await TrainingMaterial.find({ uploaderId: me, approvalRequested: true }).sort({ createdAt: -1 }).limit(100).lean();
      res.json({ canDecide: false, items: list });
    } catch (e) { fail(res, e); }
  });

  router.put('/training/materials/:id/approval', async (req, res) => {
    try {
      if (!canManageTrainingMaterials(req)) throw httpErr(403, 'Only the Head of Trainer or Trainer Manager can approve materials.');
      const doc = mongoose.isValidObjectId(req.params.id) ? await TrainingMaterial.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Material not found');
      const decision = req.body?.decision;
      if (!['approved', 'rejected'].includes(decision)) throw httpErr(400, 'Approve or reject');
      const note = clean(req.body?.note, 400);
      if (decision === 'rejected' && !note) throw httpErr(400, 'Write what needs to change');
      doc.approvalStatus = decision;
      doc.approvalNote = note;
      doc.approvalDecidedBy = myName(req);
      doc.approvalDecidedAt = new Date();
      await doc.save();
      notify({
        audience: 'trainer', recipientId: doc.uploaderId, recipientName: doc.uploadedBy, type: 'material_approval',
        title: decision === 'approved' ? `Approved: ${doc.title}` : `Changes needed: ${doc.title}`,
        message: decision === 'approved' ? `${myName(req)} approved your material. It is now in the LMS library.` : `${myName(req)}: ${note}`
      });
      res.json(doc.toObject());
    } catch (e) { fail(res, e); }
  });

  router.delete('/training/materials/:id/submission', async (req, res) => {
    try {
      const doc = mongoose.isValidObjectId(req.params.id) ? await TrainingMaterial.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Material not found');
      if (doc.uploaderId !== myTid(req) || !['pending', 'rejected'].includes(doc.approvalStatus)) throw httpErr(403, 'You can withdraw only your own pending or rejected submission.');
      await TrainingMaterial.deleteOne({ _id: doc._id });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
}
