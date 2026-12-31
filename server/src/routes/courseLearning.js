import mongoose from 'mongoose';
import CoursePackage from '../models/CoursePackage.js';
import SyllabusCourse from '../models/SyllabusCourse.js';
import SyllabusModule from '../models/SyllabusModule.js';
import SyllabusTopic from '../models/SyllabusTopic.js';
import TopicTest from '../models/TopicTest.js';
import TopicQuestion from '../models/TopicQuestion.js';
import TopicContent from '../models/TopicContent.js';
import TopicContentView from '../models/TopicContentView.js';
import StudentCourse from '../models/StudentCourse.js';
import TopicTestAttempt from '../models/TopicTestAttempt.js';
import TopicTestAnswer from '../models/TopicTestAnswer.js';
import Student from '../models/Student.js';
import { contentView, openContent } from './courseContent.js';
import { gateFor, lockedText, rulesFor, syncAll, syncSafely, syncStudent } from '../utils/feeAccess.js';

// ============================================================================
// Who has a course, how far they are, and the student's side of it
//   Staff   /course-builder/courses/:id/students   who has it, suspend, revoke, give back, dates
//           /course-builder/reports...             progress and results
//   Student /student-portal/my-courses...          own courses, files, videos, tests
// Students get a course by the fee they paid, and its exam folders open at 50 / 75 / 100 % (utils/feeAccess.js).
// Nobody allocates by hand; staff can suspend, revoke, give back and set dates. A student's requests all pass gateFor before anything is sent.
//
// A topic is completed when its test is passed. A topic whose test is not open yet is
// completed when all its PDFs and videos were opened / watched. A topic with neither
// is not counted.
// ============================================================================
const GRACE_MS = 2 * 60000; // network slack after a test's time ends
const PAGE = 50;
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // IST
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime());
const round = (n) => Math.round(n * 10) / 10;

// Allocations that give access today
const openNow = () => ({
  active: true, suspended: { $ne: true },
  $and: [{ $or: [{ startsOn: { $in: ['', null] } }, { startsOn: { $lte: today() } }] }, { $or: [{ expiresOn: { $in: ['', null] } }, { expiresOn: { $gte: today() } }] }]
});
const statusOf = (a) => (!a.active ? (a.autoOff ? 'waiting' : 'revoked') : a.suspended ? 'suspended' : a.expiresOn && a.expiresOn < today() ? 'expired' : a.startsOn && a.startsOn > today() ? 'upcoming' : 'active');
const STATUS_FILTER = {
  active: () => openNow(),
  suspended: () => ({ active: true, suspended: true }),
  expired: () => ({ active: true, suspended: { $ne: true }, expiresOn: { $nin: ['', null], $lt: today() } }),
  upcoming: () => ({ active: true, suspended: { $ne: true }, startsOn: { $gt: today() } }),
  waiting: () => ({ active: false, autoOff: true }), // closed again by the fee rule
  revoked: () => ({ active: false, autoOff: { $ne: true } })
};

export function registerCourseLearningRoutes(router, d) {
  const { wrap, build, view, roleOf, studentScope, viewCourse, who, audit, countBy, minutesFor, httpErr, isId, oid, plural, LIVE, MAX_QUESTIONS, escapeRegex, findStudentByAnyId } = d;

  // ---------------------------------------------------------------- course + progress
  // What students can use in these courses → Map(courseId → { modules: [{ topics: [{ test, contents }] }], topics })
  async function outlines(courseIds) {
    const q = { courseId: { $in: courseIds }, published: true, ...LIVE };
    const [modules, topics, tests, sums, contents] = await Promise.all([
      SyllabusModule.find(q).sort({ order: 1, _id: 1 }).lean(), SyllabusTopic.find(q).sort({ order: 1, _id: 1 }).lean(), TopicTest.find(q).lean(),
      TopicQuestion.aggregate([{ $match: { courseId: { $in: courseIds } } }, { $group: { _id: '$testId', n: { $sum: 1 }, marks: { $sum: { $ifNull: ['$marks', 1] } } } }]),
      TopicContent.find(q).sort({ order: 1, _id: 1 }).lean()
    ]);
    const sumOf = new Map(sums.map((s) => [String(s._id), s]));
    const testOf = new Map(tests.map((t) => [String(t.topicId), t]));
    const filesOf = new Map();
    contents.forEach((c) => { const k = String(c.topicId); filesOf.set(k, [...(filesOf.get(k) || []), c]); });
    const topicsOf = new Map();
    topics.forEach((t) => {
      const x = testOf.get(String(t._id));
      const s = x && sumOf.get(String(x._id));
      const k = String(t.moduleId);
      topicsOf.set(k, [...(topicsOf.get(k) || []), {
        id: String(t._id), name: t.name, contents: filesOf.get(String(t._id)) || [],
        test: s ? { id: String(x._id), name: x.name, questions: s.n, totalMarks: s.marks, minutes: minutesFor(x, s.n), passPct: x.passPct, maxAttempts: x.maxAttempts || 0, instructions: x.instructions || '', release: x.release || 'answers' } : null
      }]);
    });
    return new Map(courseIds.map((id) => {
      const mods = modules.filter((m) => String(m.courseId) === String(id)).map((m) => ({ id: String(m._id), name: m.name, topics: topicsOf.get(String(m._id)) || [] }));
      return [String(id), { modules: mods, topics: mods.flatMap((m) => m.topics) }];
    }));
  }

  // Attempts left open past their time are marked with what was saved
  async function closeLate(filter) {
    const late = await TopicTestAttempt.find({ ...filter, status: 'in_progress', endsAt: { $ne: null, $lt: new Date(Date.now() - GRACE_MS) } }).limit(200).lean();
    for (const a of late) await finish(a, true);
  }

  // → (studentId, courseId) => { topics: Map(topicId → state), …totals }
  async function progressOf(outs, studentIds) {
    const q = { courseId: { $in: [...outs.keys()].map(oid) }, studentId: { $in: studentIds } };
    await closeLate(q);
    const [attempts, views] = await Promise.all([
      TopicTestAttempt.find(q).select('-studentName').sort({ number: 1 }).lean(), TopicContentView.find(q).lean()
    ]);
    const group = (list, keyOf) => { const m = new Map(); list.forEach((x) => { const k = keyOf(x); if (m.has(k)) m.get(k).push(x); else m.set(k, [x]); }); return m; };
    const tries = group(attempts, (a) => `${a.studentId}|${a.topicId}`);
    const seen = new Map(views.map((v) => [`${v.studentId}|${v.contentId}`, v]));
    return (studentId, courseId) => {
      const topics = new Map();
      const sum = { topicsTotal: 0, topicsDone: 0, subjectsTotal: 0, subjectsDone: 0, pdfs: 0, pdfsOpened: 0, videos: 0, videosDone: 0, tests: 0, testsAttempted: 0, testsPassed: 0, testsFailed: 0, attempts: 0, averagePct: null, lastAt: null };
      const bests = [];
      const later = (t) => { if (t && (!sum.lastAt || new Date(t) > new Date(sum.lastAt))) sum.lastAt = t; };
      (outs.get(String(courseId))?.modules || []).forEach((m) => {
        let counted = 0, done = 0;
        m.topics.forEach((t) => {
          const all = tries.get(`${studentId}|${t.id}`) || [];
          const taken = all.filter((a) => a.status === 'submitted');
          const files = t.contents.map((c) => ({ c, v: seen.get(`${studentId}|${c._id}`) }));
          const passed = taken.some((a) => a.passed);
          const countable = Boolean(t.test || files.length);
          const completed = countable && (t.test ? passed : files.every((f) => f.v?.done));
          const best = taken.length ? Math.max(...taken.map((a) => a.pct)) : null;
          topics.set(t.id, { all, taken, files, passed, completed, countable, best });
          if (countable) { counted += 1; if (completed) done += 1; }
          files.forEach(({ c, v }) => { later(v?.lastAt); if (c.kind === 'pdf') { sum.pdfs += 1; if (v) sum.pdfsOpened += 1; } else { sum.videos += 1; if (v?.done) sum.videosDone += 1; } });
          if (t.test) sum.tests += 1;
          if (taken.length) { sum.testsAttempted += 1; sum.attempts += taken.length; if (passed) sum.testsPassed += 1; else sum.testsFailed += 1; bests.push(best); }
          all.forEach((a) => later(a.submittedAt || a.startedAt));
        });
        if (counted) { sum.subjectsTotal += 1; if (done === counted) sum.subjectsDone += 1; }
        sum.topicsTotal += counted; sum.topicsDone += done;
      });
      if (bests.length) sum.averagePct = round(bests.reduce((a, b) => a + b, 0) / bests.length);
      sum.pct = sum.topicsTotal ? Math.round((sum.topicsDone / sum.topicsTotal) * 100) : 0;
      return { ...sum, topics };
    };
  }
  const totals = ({ topics, ...sum }) => sum;

  // ---------------------------------------------------------------- finding students
  const NOT_LEFT = { statusGroup: { $not: /dropped|discontinued|refund/i } };
  const HAS_ID = { studentId: { $nin: ['', null] } };
  const studentFields = 'studentId name phone email course branch batchName trainerName courseFee paidAmount feeStatus statusGroup';
  // Staff see how much of the fee is paid in %, never the amounts
  const feeView = (s, rule, a) => { const g = gateFor(s, rule); return { feePct: g.pct, auto: Boolean(a?.auto), openFolders: g.courseOpen ? g.labels() : [] }; };
  const person = (s) => ({ name: s.name, phone: s.phone || '', email: s.email || '', course: s.course || '', branch: s.branch || '', batch: s.batchName || '', trainer: s.trainerName || '' });
  // ?q= name / mobile / email / ID · ?course= &branch= &batch= &trainer= as written on the student
  function matchOf(f = {}) {
    const and = [];
    const q = String(f.q || '').trim().slice(0, 80);
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      const digits = q.replace(/\D/g, '').slice(-10);
      and.push({ $or: [{ name: rx }, { studentId: rx }, { email: rx }, { batchName: rx }, ...(/^[\d\s()+-]+$/.test(q) && digits.length >= 4 ? [{ phone: new RegExp(digits.split('').join('[^0-9]*')) }] : [])] });
    }
    [['course', 'course'], ['branch', 'branch'], ['batch', 'batchName'], ['trainer', 'trainerName']].forEach(([k, field]) => { if (f[k]) and.push({ [field]: String(f[k]) }); });
    return and;
  }
  async function filterLists(scope) {
    const base = scope.length ? { $and: [HAS_ID, ...scope] } : HAS_ID;
    const get = async (field) => (await Student.distinct(field, base)).filter((x) => x && String(x).trim()).map(String).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const [courses, branches, batches, trainers] = await Promise.all(['course', 'branch', 'batchName', 'trainerName'].map(get));
    return { courses, branches, batches, trainers };
  }

  // ---------------------------------------------------------------- allocation
  router.get('/course-builder/courses/:id/students', view(async (req, res) => {
    const course = await viewCourse(req);
    await syncSafely();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const scope = await studentScope(req);
    const show = String(req.query.show || 'all');
    const and = [HAS_ID, ...scope, ...matchOf(req.query)];
    const idsOf = async (filter) => (await StudentCourse.find({ courseId: course._id, ...filter }).select('studentId').lean()).map((x) => x.studentId);
    if (show === 'none') and.push({ studentId: { $nin: await idsOf({ active: true }) } }, NOT_LEFT);
    else if (show === 'assigned') and.push({ studentId: { $in: await idsOf({ active: true }) } });
    else if (STATUS_FILTER[show]) and.push({ studentId: { $in: await idsOf(STATUS_FILTER[show]()) } });
    else and.push(NOT_LEFT);
    const filter = { $and: and };
    const [total, list, filters, assigned] = await Promise.all([
      Student.countDocuments(filter),
      Student.find(filter).select(studentFields).sort({ name: 1, _id: 1 }).skip((page - 1) * PAGE).limit(PAGE).lean(),
      req.query.lists === '1' ? filterLists(scope) : null,
      idsOf({ active: true })
    ]);
    const assignedCount = scope.length ? await Student.countDocuments({ $and: [{ studentId: { $in: assigned } }, ...scope] }) : assigned.length;
    const ids = list.map((s) => s.studentId);
    const rows = new Map((await StudentCourse.find({ courseId: course._id, studentId: { $in: ids } }).lean()).map((a) => [a.studentId, a]));
    const outs = await outlines([course._id]);
    const rule = (await rulesFor([course._id])).get(String(course._id));
    const progress = await progressOf(outs, [...rows.keys()]);
    res.json({
      total, page, pages: Math.max(1, Math.ceil(total / PAGE)), assignedCount, filters,
      students: list.map((s) => {
        const a = rows.get(s.studentId);
        return { studentId: s.studentId, ...person(s), ...feeView(s, rule, a), status: a ? statusOf(a) : '', startsOn: a?.startsOn || '', expiresOn: a?.expiresOn || '', assignedBy: a?.assignedBy || '', assignedAt: a?.assignedAt || null, ...(a ? { progress: totals(progress(s.studentId, course._id)) } : {}) };
      })
    });
  }));

  // { action, studentIds } or { action, match: { q, course, branch, batch, trainer } } for everyone found
  // action: dates (with startsOn, expiresOn) · suspend | activate | revoke | restore. Nobody is allocated here: the fee paid does it
  router.post('/course-builder/courses/:id/students', view(async (req, res) => {
    const course = await viewCourse(req);
    const by = who(req);
    const b = req.body || {};
    const action = String(b.action || '');
    if (action === 'assign') throw httpErr(400, 'Courses are given automatically by the fee paid. Nobody has to be allocated by hand. Refresh the page.');
    if (!['dates', 'suspend', 'activate', 'revoke', 'restore'].includes(action)) throw httpErr(400, 'Unknown action.');
    const startsOn = String(b.startsOn || ''), expiresOn = String(b.expiresOn || '');
    if (action === 'dates') {
      if ((startsOn && !isDay(startsOn)) || (expiresOn && !isDay(expiresOn))) throw httpErr(400, 'Choose valid dates.');
      if (expiresOn && expiresOn < (startsOn || today())) throw httpErr(400, startsOn ? 'The expiry date is before the start date.' : 'The expiry date has already passed.');
      if (expiresOn && expiresOn < today()) throw httpErr(400, 'The expiry date has already passed.');
    }
    let filter = null;
    if (b.match && typeof b.match === 'object') { const m = matchOf(b.match); if (m.length) filter = { $and: [HAS_ID, NOT_LEFT, ...m] }; } else {
      const ids = [...new Set((Array.isArray(b.studentIds) ? b.studentIds : []).map(String).filter(Boolean))];
      if (ids.length > 1000) throw httpErr(400, 'Choose up to 1000 students at a time.');
      if (ids.length) filter = { studentId: { $in: ids } };
    }
    if (!filter) throw httpErr(400, 'Select at least one student.');
    const ids = [...new Set((await Student.find({ $and: [filter, ...await studentScope(req)] }).select('studentId').lean()).map((s) => s.studentId))];
    if (!ids.length) throw httpErr(404, 'None of these students are on your list.');
    if (action === 'restore') { // taken back by staff earlier: the fee rule decides again
      const r = await StudentCourse.updateMany({ courseId: course._id, studentId: { $in: ids }, active: false }, { $set: { autoOff: true, auto: true } });
      await syncAll({ force: true });
      audit(req, 'Course given back', `${course.name}: ${plural(r.matchedCount, 'student')}`);
      return res.json({ changed: await StudentCourse.countDocuments({ courseId: course._id, studentId: { $in: ids }, active: true }) });
    }
    const mine = { courseId: course._id, studentId: { $in: ids }, active: true };
    const set = { dates: { startsOn, expiresOn }, suspend: { suspended: true }, activate: { suspended: false }, revoke: { autoOff: false, active: false, suspended: false, removedBy: by, removedAt: new Date() } }[action];
    const r = await StudentCourse.updateMany(mine, { $set: set });
    audit(req, `Course ${{ dates: 'dates changed', suspend: 'suspended', activate: 'activated', revoke: 'revoked' }[action]}`, `${course.name}: ${plural(r.matchedCount, 'student')}`);
    return res.json({ changed: r.matchedCount });
  }));

  // ---------------------------------------------------------------- reports
  // One row for each student and course. ?courseId= &status= + the student filters
  router.get('/course-builder/reports', view(async (req, res) => {
    await syncSafely();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const scope = await studentScope(req);
    const match = matchOf(req.query);
    const filter = { ...(STATUS_FILTER[req.query.status] ? STATUS_FILTER[req.query.status]() : {}) };
    if (isId(req.query.courseId)) filter.courseId = oid(req.query.courseId);
    if (scope.length || match.length) filter.studentId = { $in: (await Student.find({ $and: [HAS_ID, ...scope, ...match] }).select('studentId').lean()).map((s) => s.studentId) };
    const live = await SyllabusCourse.find(LIVE).select('name').sort({ name: 1 }).lean();
    if (!filter.courseId) filter.courseId = { $in: live.map((c) => c._id) };
    const [total, rows, filters] = await Promise.all([
      StudentCourse.countDocuments(filter),
      StudentCourse.find(filter).sort({ assignedAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean(),
      req.query.lists === '1' ? filterLists(scope) : null
    ]);
    const courseIds = [...new Set(rows.map((r) => String(r.courseId)))].map(oid);
    const studentIds = [...new Set(rows.map((r) => r.studentId))];
    const outs = await outlines(courseIds);
    const [progress, people] = await Promise.all([progressOf(outs, studentIds), Student.find({ studentId: { $in: studentIds } }).select(studentFields).lean()]);
    const nameOf = new Map(live.map((c) => [String(c._id), c.name]));
    const who2 = new Map(people.map((s) => [s.studentId, s]));
    res.json({
      total, page, pages: Math.max(1, Math.ceil(total / PAGE)), filters, courses: live.map((c) => ({ id: String(c._id), name: c.name })),
      rows: rows.map((r) => ({ studentId: r.studentId, ...person(who2.get(r.studentId) || { name: r.studentId }), courseId: String(r.courseId), courseName: nameOf.get(String(r.courseId)) || '', status: statusOf(r), assignedAt: r.assignedAt, expiresOn: r.expiresOn || '', progress: totals(progress(r.studentId, r.courseId)) }))
    });
  }));

  // Topic by topic for one course: where students do well and where they need help
  router.get('/course-builder/courses/:id/topic-report', view(async (req, res) => {
    const course = await viewCourse(req);
    const scope = [...await studentScope(req), ...matchOf(req.query)];
    let ids = (await StudentCourse.find({ courseId: course._id, active: true }).select('studentId').lean()).map((x) => x.studentId);
    if (scope.length) ids = (await Student.find({ $and: [{ studentId: { $in: ids } }, ...scope] }).select('studentId').lean()).map((s) => s.studentId);
    const outs = await outlines([course._id]);
    await closeLate({ courseId: course._id });
    const q = { courseId: course._id, studentId: { $in: ids } };
    const [tests, files] = await Promise.all([
      TopicTestAttempt.aggregate([
        { $match: { ...q, status: 'submitted' } },
        { $group: { _id: { t: '$topicId', s: '$studentId' }, best: { $max: '$pct' }, passed: { $max: { $cond: ['$passed', 1, 0] } }, n: { $sum: 1 } } },
        { $group: { _id: '$_id.t', students: { $sum: 1 }, passed: { $sum: '$passed' }, average: { $avg: '$best' }, attempts: { $sum: '$n' } } }
      ]),
      TopicContentView.aggregate([{ $match: q }, { $group: { _id: { c: '$contentId' }, opened: { $sum: 1 }, done: { $sum: { $cond: ['$done', 1, 0] } } } }])
    ]);
    const testOf = new Map(tests.map((t) => [String(t._id), t]));
    const fileOf = new Map(files.map((f) => [String(f._id.c), f]));
    res.json({
      course: { id: String(course._id), name: course.name }, students: ids.length,
      subjects: outs.get(String(course._id)).modules.map((m) => ({
        name: m.name,
        topics: m.topics.map((t) => {
          const x = testOf.get(t.id);
          return {
            id: t.id, name: t.name, passPct: t.test?.passPct || null, questions: t.test?.questions || 0,
            attempted: x?.students || 0, passed: x?.passed || 0, failed: x ? x.students - x.passed : 0, attempts: x?.attempts || 0, averagePct: x ? round(x.average) : null,
            weak: Boolean(x && t.test && x.average < t.test.passPct),
            contents: t.contents.map((c) => ({ title: c.title, kind: c.kind, opened: fileOf.get(String(c._id))?.opened || 0, done: fileOf.get(String(c._id))?.done || 0 }))
          };
        })
      }))
    });
  }));

  // A student this member of staff may see
  async function oneStudent(req, studentId) {
    const st = await Student.findOne({ $and: [{ studentId: String(studentId || '') || '-' }, ...await studentScope(req)] }).select(studentFields).lean();
    if (!st) throw httpErr(404, 'This student is not on your list.');
    return st;
  }
  const tryView = (a) => ({ id: String(a._id), number: a.number, status: a.status, correct: a.correct, total: a.total, score: a.score, maxScore: a.maxScore, pct: a.pct, passed: a.passed, submittedAt: a.submittedAt, autoSubmitted: a.autoSubmitted });
  router.get('/course-builder/courses/:id/students/:studentId', view(async (req, res) => {
    const course = await viewCourse(req);
    const st = await oneStudent(req, req.params.studentId);
    const a = await StudentCourse.findOne({ courseId: course._id, studentId: st.studentId }).lean();
    if (!a) throw httpErr(404, 'This course is not allocated to this student.');
    const outs = await outlines([course._id]);
    const p = (await progressOf(outs, [st.studentId]))(st.studentId, course._id);
    const gate = gateFor(st, (await rulesFor([course._id])).get(String(course._id)));
    const others = await StudentCourse.find({ studentId: st.studentId }).lean();
    const names = new Map((await SyllabusCourse.find({ _id: { $in: others.map((x) => x.courseId) }, ...LIVE }).select('name').lean()).map((c) => [String(c._id), c.name]));
    res.json({
      student: { studentId: st.studentId, ...person(st) }, course: { id: String(course._id), name: course.name }, status: statusOf(a), startsOn: a.startsOn || '', expiresOn: a.expiresOn || '', assignedBy: a.assignedBy, assignedAt: a.assignedAt,
      feePct: gate.pct, auto: Boolean(a.auto), progress: totals(p), courses: others.filter((x) => names.has(String(x.courseId))).map((x) => ({ id: String(x.courseId), name: names.get(String(x.courseId)), status: statusOf(x) })),
      subjects: outs.get(String(course._id)).modules.map((m) => ({
        name: m.name,
        topics: m.topics.map((t) => {
          const s = p.topics.get(t.id);
          return {
            id: t.id, name: t.name, ...(({ open, need }) => (open ? {} : { lockedUntil: need }))(gate.topic(t.id)), completed: s.completed, countable: s.countable, best: s.best, passPct: t.test?.passPct || null, hasTest: Boolean(t.test), needsHelp: Boolean(s.taken.length && !s.passed),
            attempts: s.taken.map(tryView), contents: s.files.map(({ c, v }) => ({ title: c.title, kind: c.kind, opens: v?.opens || 0, pct: v?.pct || 0, done: Boolean(v?.done), measured: c.kind === 'video' && c.source !== 'link', lastAt: v?.lastAt || null }))
          };
        })
      }))
    });
  }));
  router.get('/course-builder/attempts/:id', view(async (req, res) => {
    const a = isId(req.params.id) ? await TopicTestAttempt.findOne({ _id: req.params.id, status: 'submitted' }).lean() : null;
    if (!a) throw httpErr(404, 'Attempt not found.');
    await oneStudent(req, a.studentId);
    res.json({ ...await attemptView(a, true), studentName: a.studentName });
  }));

  // ================================================================ STUDENT
  const student = (fn) => wrap(async (req, res) => {
    const st = req.user?.department === 'student' && req.user?.studentId ? await findStudentByAnyId(req.user.studentId) : null;
    if (!st?.studentId) throw httpErr(403, 'Please sign in with your student account.');
    await fn(req, res, st);
  });
  // What the student may open in a course, or null. Every student request about a course goes through here.
  async function openCourse(st, courseId) {
    if (!isId(courseId)) return null;
    const [row, course] = await Promise.all([StudentCourse.findOne({ courseId, studentId: st.studentId, ...openNow() }).lean(), SyllabusCourse.exists({ _id: courseId, published: true, ...LIVE })]);
    return row && course ? { row, gate: gateFor(st, (await rulesFor([oid(courseId)])).get(String(courseId))) } : null;
  }
  // The topic is in an exam folder that the fee paid has opened
  async function needTopic(st, courseId, topicId, missing) {
    const x = await openCourse(st, courseId);
    if (!x) throw missing;
    const t = x.gate.topic(topicId);
    if (!x.gate.courseOpen || !t.open) throw httpErr(403, lockedText(t.need));
  }
  const hasCourse = async (st, courseId) => Boolean(await StudentCourse.exists({ courseId, studentId: st.studentId, ...openNow() })) && Boolean(await SyllabusCourse.exists({ _id: courseId, published: true, ...LIVE }));

  // Marks an attempt from its own saved copy of the questions. Only the first caller finishes it.
  async function finish(attempt, auto = false) {
    const answers = await TopicTestAnswer.find({ attemptId: attempt._id }).select('answer choice marks').lean();
    const right = answers.filter((a) => a.choice === a.answer);
    const sum = (l) => l.reduce((n, a) => n + (a.marks || 1), 0);
    const score = sum(right), maxScore = sum(answers);
    const pct = maxScore ? round((score / maxScore) * 100) : 0;
    const done = await TopicTestAttempt.findOneAndUpdate(
      { _id: attempt._id, status: 'in_progress' },
      { $set: { status: 'submitted', submittedAt: new Date(), autoSubmitted: auto, correct: right.length, total: answers.length, score, maxScore, pct, passed: maxScore > 0 && pct >= attempt.passPct } },
      { new: true }
    ).lean();
    if (done) await TopicTestAnswer.updateMany({ attemptId: attempt._id }, [{ $set: { correct: { $eq: ['$choice', '$answer'] } } }]);
    return done || TopicTestAttempt.findById(attempt._id).lean();
  }
  const timeOver = (a) => Boolean(a.endsAt) && Date.now() > new Date(a.endsAt).getTime() + GRACE_MS;

  async function attemptView(attempt, staff = false) {
    const [answers, test, tries] = await Promise.all([
      TopicTestAnswer.find({ attemptId: attempt._id }).sort({ order: 1 }).lean(),
      TopicTest.findById(attempt.testId).select('name release maxAttempts').lean(),
      TopicTestAttempt.find({ testId: attempt.testId, studentId: attempt.studentId, status: 'submitted' }).select('passed').lean()
    ]);
    const base = { id: String(attempt._id), testId: String(attempt.testId), name: test?.name || 'Test', number: attempt.number, status: attempt.status, passPct: attempt.passPct, total: answers.length, submittedAt: attempt.submittedAt, autoSubmitted: attempt.autoSubmitted };
    // While the test runs the answer key stays on the server
    if (attempt.status === 'in_progress') {
      return { ...base, endsAt: attempt.endsAt, serverNow: new Date(), questions: answers.map((a) => ({ id: String(a.questionId), q: a.q, options: a.options, marks: a.marks || 1, choice: a.choice })) };
    }
    const release = staff ? 'answers' : test?.release || 'answers';
    if (release === 'hidden') return { ...base, release: 'hidden' };
    const result = { ...base, correct: attempt.correct, score: attempt.score, maxScore: attempt.maxScore, pct: attempt.pct, passed: attempt.passed };
    const open = release === 'answers' || (release === 'passed' && (tries.some((t) => t.passed) || (test.maxAttempts > 0 && tries.length >= test.maxAttempts)));
    if (!open) return { ...result, release };
    return {
      ...result, release: 'answers',
      questions: answers.map((a) => ({ id: String(a.questionId), q: a.q, options: a.options, marks: a.marks || 1, choice: a.choice, answer: a.answer, correct: a.choice === a.answer, rationale: a.rationale, whyWrong: a.whyWrong }))
    };
  }

  // Cards: every course given to me, also the ones closed for now (name and reason only)
  router.get('/student-portal/my-courses', student(async (req, res, st) => {
    const theirs = await syncStudent(st).catch((e) => { console.warn('[fee access]', e.message); return []; });
    const mine = await StudentCourse.find({ studentId: st.studentId, active: true }).lean();
    const courses = mine.length ? await SyllabusCourse.find({ _id: { $in: mine.map((x) => x.courseId) }, published: true, ...LIVE }).sort({ order: 1, name: 1 }).lean() : [];
    const packs = courses.some((c) => c.packageId) ? new Map((await CoursePackage.find({ _id: { $in: courses.map((c) => c.packageId).filter(Boolean) } }).select('name').lean()).map((p) => [String(p._id), p.name])) : new Map();
    const giveOf = new Map(mine.map((x) => [String(x.courseId), x]));
    const rules = await rulesFor(courses.map((c) => c._id));
    const gates = new Map(courses.map((c) => [String(c._id), gateFor(st, rules.get(String(c._id)))]));
    // Their course, but too little paid to open any of it yet. One that staff took back is not shown.
    const waiting = theirs.filter((c) => !giveOf.has(String(c._id)));
    const taken = new Set(waiting.length ? (await StudentCourse.find({ studentId: st.studentId, active: false, autoOff: { $ne: true } }).select('courseId').lean()).map((x) => String(x.courseId)) : []);
    const later = waiting.filter((c) => !taken.has(String(c._id)));
    const laterRules = later.length ? await rulesFor(later.map((c) => c._id)) : new Map();
    const feeCard = (g) => ({ status: 'fee', paidPct: g.pct, opensAt: g.opensAt });
    const open = courses.filter((c) => statusOf(giveOf.get(String(c._id))) === 'active' && gates.get(String(c._id)).courseOpen);
    const outs = await outlines(open.map((c) => c._id));
    const progress = open.length ? await progressOf(outs, [st.studentId]) : null;
    res.json([...courses.map((c) => {
      const a = giveOf.get(String(c._id));
      const status = statusOf(a);
      const card = { id: String(c._id), name: c.name, packageName: packs.get(String(c.packageId)) || '', status, startsOn: a.startsOn || '', expiresOn: a.expiresOn || '' };
      if (status !== 'active') return card;
      const gate = gates.get(card.id);
      if (!gate.courseOpen) return { ...card, ...feeCard(gate) };
      const { modules } = studentTree(outs.get(card.id), progress(st.studentId, card.id), gate);
      const all = modules.flatMap((m) => m.topics).filter((t) => t.countable);
      const done = all.filter((t) => t.completed).length;
      return { ...card, code: c.code, description: c.description, duration: c.duration || '', subjects: modules.length, topicsTotal: all.length, topicsDone: done, pct: all.length ? Math.round((done / all.length) * 100) : 0 };
    }), ...later.map((c) => ({ id: String(c._id), name: c.name, packageName: c.packageName, ...feeCard(gateFor(st, laterRules.get(String(c._id)))) }))]);
  }));

  // A result the academy has not released does not show through ticks or percentages either
  // A locked folder is only a name and the scores already earned: no files, no test, no answers.
  function studentTree(out, p, gate) {
    return {
      modules: out.modules.map((m) => ({
        id: m.id, name: m.name,
        topics: m.topics.map((t) => {
          const s = p.topics.get(t.id);
          const hidden = t.test?.release === 'hidden';
          const running = s.all.some((a) => a.status === 'in_progress');
          const lock = gate.topic(t.id);
          if (!lock.open) {
            return {
              id: t.id, name: t.name, countable: s.countable, completed: s.completed && !hidden, best: hidden ? null : s.best, locked: !running, opensAt: lock.need, contents: [],
              test: running ? t.test : null, attemptsLeft: null, running, attempts: s.taken.map((a) => (hidden ? { id: String(a._id), number: a.number, submittedAt: a.submittedAt, hidden: true } : { ...tryView(a), locked: true }))
            };
          }
          const left = t.test?.maxAttempts ? Math.max(0, t.test.maxAttempts - s.taken.length) : null;
          return {
            id: t.id, name: t.name, countable: s.countable, completed: s.completed && !hidden, best: hidden ? null : s.best, test: t.test, attemptsLeft: left, running,
            attempts: s.taken.map((a) => (hidden ? { id: String(a._id), number: a.number, submittedAt: a.submittedAt, hidden: true } : tryView(a))),
            contents: s.files.map(({ c, v }) => { const { published, ...x } = contentView(c); return { ...x, opened: Boolean(v), done: Boolean(v?.done), pct: v?.pct || 0, position: v?.position || 0 }; })
          };
        })
      }))
    };
  }
  router.get('/student-portal/my-courses/:id', student(async (req, res, st) => {
    await syncStudent(st).catch((e) => console.warn('[fee access]', e.message));
    const mineNow = await openCourse(st, req.params.id);
    if (!mineNow) throw httpErr(404, 'This course is not open for you.');
    if (!mineNow.gate.courseOpen) throw httpErr(403, lockedText(mineNow.gate.opensAt));
    const [course, a] = await Promise.all([SyllabusCourse.findById(req.params.id).lean(), StudentCourse.findOne({ courseId: req.params.id, studentId: st.studentId }).lean()]);
    const outs = await outlines([course._id]);
    const { modules } = studentTree(outs.get(String(course._id)), (await progressOf(outs, [st.studentId]))(st.studentId, course._id), mineNow.gate);
    const all = modules.flatMap((m) => m.topics).filter((t) => t.countable);
    const done = all.filter((t) => t.completed).length;
    res.json({ id: String(course._id), name: course.name, description: course.description, duration: course.duration || '', expiresOn: a.expiresOn || '', paidPct: mineNow.gate.pct, modules, topicsTotal: all.length, topicsDone: done, pct: all.length ? Math.round((done / all.length) * 100) : 0 });
  }));

  // A PDF or video of my course: every level above it must be published too
  async function myContent(req, st) {
    const c = isId(req.params.id) ? await TopicContent.findOne({ _id: req.params.id, published: true, ...LIVE }).lean() : null;
    const none = httpErr(404, 'This file is not in your courses.');
    if (!c) throw none;
    await needTopic(st, c.courseId, c.topicId, none);
    if (!await SyllabusModule.exists({ _id: c.moduleId, published: true, ...LIVE }) || !await SyllabusTopic.exists({ _id: c.topicId, published: true, ...LIVE })) throw none;
    return c;
  }
  router.get('/student-portal/topic-contents/:id', student(async (req, res, st) => {
    const c = await myContent(req, st);
    const v = await TopicContentView.findOne({ studentId: st.studentId, contentId: c._id }).lean();
    const { published, ...x } = contentView(c);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ...x, ...await openContent(c, httpErr), position: v?.position || 0 });
  }));
  // { opened: true } when it is on the screen · { pct, position } while an uploaded video plays
  router.post('/student-portal/topic-contents/:id/progress', student(async (req, res, st) => {
    const c = await myContent(req, st);
    const b = req.body || {};
    const now = new Date();
    const measured = c.kind === 'video' && c.source !== 'link';
    const pct = Math.min(100, Math.max(0, Math.round(Number(b.pct) || 0)));
    const update = { $set: { lastAt: now }, $setOnInsert: { firstAt: now, topicId: c.topicId, courseId: c.courseId } };
    if (b.opened === true) update.$inc = { opens: 1 };
    if (measured && 'pct' in b) { update.$max = { pct, done: pct >= 90 }; update.$set.position = Math.min(86400, Math.max(0, Math.round(Number(b.position) || 0))); }
    if (!measured) update.$set.done = true; // reading and outside players cannot be measured
    const save = () => TopicContentView.updateOne({ studentId: st.studentId, contentId: c._id }, update, { upsert: true });
    await save().catch((e) => { if (e.code !== 11000) throw e; return save(); }); // two first saves at once
    res.json({ ok: true });
  }));

  // ---- tests ----
  router.post('/student-portal/topic-tests/:id/start', student(async (req, res, st) => {
    const test = isId(req.params.id) ? await TopicTest.findOne({ _id: req.params.id, ...LIVE }).lean() : null;
    if (!test || !await hasCourse(st, test.courseId)) throw httpErr(404, 'This test is not in your courses.');
    const running = await TopicTestAttempt.findOne({ testId: test._id, studentId: st.studentId, status: 'in_progress' }).lean();
    if (running && !timeOver(running)) return res.json(await attemptView(running));
    if (running) await finish(running, true);
    await needTopic(st, test.courseId, test.topicId, httpErr(404, 'This test is not in your courses.')); // a test already running may be finished
    const [mod, topic, questions, last, taken] = await Promise.all([
      SyllabusModule.exists({ _id: test.moduleId, published: true, ...LIVE }), SyllabusTopic.exists({ _id: test.topicId, published: true, ...LIVE }),
      TopicQuestion.find({ testId: test._id }).sort({ order: 1, _id: 1 }).lean(),
      TopicTestAttempt.findOne({ testId: test._id, studentId: st.studentId }).sort({ number: -1 }).select('number').lean(),
      TopicTestAttempt.countDocuments({ testId: test._id, studentId: st.studentId, status: 'submitted' })
    ]);
    if (!mod || !topic || !test.published || !questions.length) throw httpErr(403, 'This test is not open right now.');
    if (test.maxAttempts > 0 && taken >= test.maxAttempts) throw httpErr(403, `You have used all ${plural(test.maxAttempts, 'attempt')} of this test.`);
    if (test.shuffle) for (let i = questions.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [questions[i], questions[j]] = [questions[j], questions[i]]; }
    const _id = new mongoose.Types.ObjectId();
    const now = Date.now();
    // Answers first: an attempt never exists without its questions
    await TopicTestAnswer.insertMany(questions.map((q, i) => ({ attemptId: _id, questionId: q._id, studentId: st.studentId, order: i + 1, q: q.q, options: q.options, answer: q.answer, rationale: q.rationale, whyWrong: q.whyWrong, marks: q.marks || 1 })));
    try {
      const mins = minutesFor(test, questions.length);
      const attempt = await TopicTestAttempt.create({
        _id, courseId: test.courseId, topicId: test.topicId, testId: test._id, studentId: st.studentId, studentName: st.name || '', number: (last?.number || 0) + 1,
        startedAt: new Date(now), endsAt: mins ? new Date(now + mins * 60000) : null, total: questions.length, maxScore: questions.reduce((n, q) => n + (q.marks || 1), 0), passPct: test.passPct
      });
      return res.status(201).json(await attemptView(attempt.toObject()));
    } catch (e) {
      await TopicTestAnswer.deleteMany({ attemptId: _id });
      const open = e.code === 11000 ? await TopicTestAttempt.findOne({ testId: test._id, studentId: st.studentId, status: 'in_progress' }).lean() : null;
      if (!open) throw e;
      return res.json(await attemptView(open)); // Start was pressed twice
    }
  }));

  async function ownAttempt(req, st, id = req.params.id) {
    const a = isId(id) ? await TopicTestAttempt.findOne({ _id: id, studentId: st.studentId }).lean() : null;
    const none = httpErr(404, 'This attempt was not found in your courses.');
    if (!a) throw none;
    // A running test can be finished even when the fee record changed meanwhile. Answers of a finished
    // one open only while its folder is open; the score stays in the list.
    if (a.status === 'in_progress') {
      if (!await hasCourse(st, a.courseId) && !await StudentCourse.exists({ courseId: a.courseId, studentId: st.studentId, autoOff: true })) throw none;
    } else await needTopic(st, a.courseId, a.topicId, none);
    return a;
  }
  // { answers: { questionId: 0–3 | -1 } }
  async function saveChoices(attempt, answers) {
    const ops = Object.entries(answers && typeof answers === 'object' ? answers : {}).slice(0, MAX_QUESTIONS)
      .filter(([id, c]) => isId(id) && Number.isInteger(c) && c >= -1 && c <= 3)
      .map(([id, choice]) => ({ updateOne: { filter: { attemptId: attempt._id, questionId: oid(id) }, update: { $set: { choice } } } }));
    if (ops.length) await TopicTestAnswer.bulkWrite(ops, { ordered: false });
  }
  router.get('/student-portal/topic-attempts/:id', student(async (req, res, st) => {
    let a = await ownAttempt(req, st);
    if (a.status === 'in_progress' && timeOver(a)) a = await finish(a, true);
    res.json(await attemptView(a));
  }));
  router.post('/student-portal/topic-attempts/:id/save', student(async (req, res, st) => {
    const a = await ownAttempt(req, st);
    if (a.status !== 'in_progress' || timeOver(a)) throw httpErr(409, 'This test is already finished.');
    await saveChoices(a, req.body?.answers);
    res.json({ saved: true });
  }));
  router.post('/student-portal/topic-attempts/:id/submit', student(async (req, res, st) => {
    let a = await ownAttempt(req, st);
    if (a.status === 'in_progress') {
      const over = timeOver(a);
      if (!over) await saveChoices(a, req.body?.answers); // answers sent after the time are not counted
      a = await finish(a, over || (Boolean(a.endsAt) && Date.now() >= new Date(a.endsAt).getTime()));
    }
    res.json(await attemptView(a));
  }));

  // The question whose rationale is read aloud (routes/solutionVoice.js):
  //   attempt  id = attempt, index = question id · a student only while its answers are open to them
  //   topic    id = question of a topic test · staff
  return {
    async courseQuestion(req, { source, id, index }) {
      const none = httpErr(404, 'Question not found');
      let x;
      if (req.user?.department === 'student') {
        const st = source === 'attempt' && req.user.studentId ? await findStudentByAnyId(req.user.studentId) : null;
        if (!st?.studentId) throw none;
        const v = await attemptView(await ownAttempt(req, st, id));
        if (v.status !== 'submitted' || !v.questions) throw httpErr(403, 'The rationale opens together with the answers of this test.');
        x = v.questions.find((q) => q.id === String(index));
      } else {
        req.builderRole = roleOf(req);
        if (!['admin', 'leader', 'trainer'].includes(req.builderRole)) throw httpErr(403, 'This test is for Admin and the training team.');
        if (source === 'topic') {
          x = await TopicQuestion.findById(id).lean();
          if (x && req.builderRole === 'trainer' && !await SyllabusCourse.exists({ _id: x.courseId, published: true, ...LIVE })) throw none;
        } else {
          const a = await TopicTestAttempt.findOne({ _id: id, status: 'submitted' }).lean();
          if (!a) throw none;
          await oneStudent(req, a.studentId);
          x = (await attemptView(a, true)).questions.find((q) => q.id === String(index));
        }
      }
      if (!x) throw none;
      const why = (x.whyWrong || []).map((w, i) => (w && i !== x.answer ? `Why ${'ABCD'[i]} is wrong: ${w}` : '')).filter(Boolean);
      return { q: x.q, options: x.options, answer: x.answer, rationale: [x.rationale, ...why].filter(Boolean).join('<br>') };
    }
  };
}
