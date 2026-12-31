import crypto from 'crypto';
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
import BankQuestion from '../models/BankQuestion.js';
import CourseFeeRate from '../models/CourseFeeRate.js';
import Notification from '../models/Notification.js';
import AuditLog from '../models/AuditLog.js';
import { FOLDERS, folderOf, ruleOf, givenTo, audienceOf, isFolder, syncAll, syncSafely } from '../utils/feeAccess.js';
import { publishedSyllabusFor } from '../utils/courseSyllabusFor.js';
import { isPayrollAdmin as isAdmin } from './payroll.js';
import { registerCourseContentRoutes, removeFiles } from './courseContent.js';
import { registerCourseLearningRoutes } from './courseLearning.js';

// ============================================================================
// COURSE BUILDER — Package → Course → Module → Topic → Test → Questions, for every course
//   Admin, Head of Training, Trainer Managers, Team Leads
//           /course-builder/...               build, publish, add questions, assign
//   Trainer /course-builder/...               see published courses, assign them to own students
//   (training staff see and assign only the students they already see on their dashboard)
//   PDFs and videos of a topic: courseContent.js · allocation, My Courses, tests, reports: courseLearning.js
// Nothing about a course is in the code: every name comes from the database.
// A topic always has exactly one test (unique index); it is made with the topic, renamed
// with it and removed with it. Deleting something students already took hides it instead,
// so their results stay.
// ============================================================================
const MAX_QUESTIONS = 200; // in one test, same as Test Series
const MAX_BULK = 500;
const MAX_TEXT = 20000;
const MAX_NAME = 160;
const LETTERS = 'ABCD';

const httpErr = (status, message, extra) => Object.assign(new Error(message), { status, extra });
const fail = (res, e) => {
  if (e?.code === 11000) return res.status(409).json({ error: 'This already exists.' });
  return res.status(e.status || 500).json({ error: e.message, ...(e.extra || {}) });
};
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ''));
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const cleanName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
const keyOf = (v) => cleanName(v).toLowerCase().replace(/[\u2013\u2014]/g, '-');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// "Cardiovascular" → "Cardiovascular Test"
const testNameOf = (topic) => (/\b(test|exam|quiz)$/i.test(topic) ? topic : `${topic} Test`);
const RELEASE = ['answers', 'passed', 'score', 'hidden'];
const LIVE = { archivedAt: null };

export function registerCourseBuilderRoutes(router, d) {
  const { safeHtml, htmlText, hasContent, findStudentByAnyId, escapeRegex } = d;
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { fail(res, e); } };
  // 'admin' | 'leader' (Head of Training, Manager, Team Lead) | 'trainer' | ''. The signed login only.
  const roleOf = (req) => {
    if (!req.user || req.user.franchise || req.user.department === 'student') return '';
    return isAdmin(req.user) ? 'admin' : d.trainingRole(req);
  };
  const allow = (roles, message) => (fn) => wrap(async (req, res) => {
    req.builderRole = roleOf(req);
    if (!roles.includes(req.builderRole)) throw httpErr(403, message);
    await fn(req, res);
  });
  const build = allow(['admin', 'leader'], 'Only Admin, the Head of Training, Trainer Managers and Team Leads can change course syllabuses.');
  const view = allow(['admin', 'leader', 'trainer'], 'Course syllabuses are for Admin and the training team.');
  // Whose students: Admin everyone, training staff the same students as on their dashboard
  const studentScope = async (req) => (req.builderRole === 'admin' ? [] : d.studentConds(req));
  const viewCourse = async (req) => {
    const course = await find(SyllabusCourse, req.params.id, 'Course');
    if (req.builderRole === 'trainer' && !course.published) throw httpErr(404, 'This course is not published yet.');
    return course;
  };
  const who = (req) => req.user?.name || 'Admin';
  async function tellStudents(course, studentIds, by) {
    if (!studentIds.length) return;
    await Notification.insertMany(studentIds.map((id) => ({
      audience: 'student', recipientId: id, studentId: id, type: 'my_course', createdBy: by,
      title: `Course assigned: ${course.name}`.slice(0, 180), message: 'Open My Courses for the study materials, videos and test of each topic.'
    })), { ordered: false }).catch((e) => console.warn('[course builder] notices:', e.message));
  }
  const audit = (req, action, details) => AuditLog.create({ user: who(req), action, category: 'Training', details: String(details).slice(0, 1000) }).catch(() => {});
  const find = async (Model, id, label) => {
    const doc = isId(id) ? await Model.findOne({ _id: id, ...LIVE }) : null;
    if (!doc) throw httpErr(404, `${label} not found. Refresh the page.`);
    return doc;
  };

  // ---------------------------------------------------------------- building blocks
  // Names typed one per line (or a list) → clean, without repeats
  const namesFrom = (body) => {
    const raw = Array.isArray(body?.names) ? body.names : String(body?.name || '').split(/\r?\n/);
    const seen = new Set();
    return raw.map(cleanName).filter((n) => n && !seen.has(keyOf(n)) && seen.add(keyOf(n))).slice(0, 300);
  };

  // One test for every topic that has none yet (also repairs a topic saved just before a crash)
  async function ensureTests(filter) {
    const topics = await SyllabusTopic.find({ ...filter, ...LIVE }).select('courseId moduleId name').lean();
    if (!topics.length) return 0;
    const tests = await TopicTest.find({ topicId: { $in: topics.map((t) => t._id) } }).select('topicId name').lean();
    const have = new Set(tests.map((t) => String(t.topicId)));
    const nameOf = new Map(topics.map((t) => [String(t._id), testNameOf(t.name)]));
    const wrong = tests.filter((t) => t.name !== nameOf.get(String(t.topicId)));
    if (wrong.length) await TopicTest.bulkWrite(wrong.map((t) => ({ updateOne: { filter: { _id: t._id }, update: { $set: { name: nameOf.get(String(t.topicId)) } } } })));
    const missing = topics.filter((t) => !have.has(String(t._id)));
    if (missing.length) {
      await TopicTest.bulkWrite(missing.map((t) => ({
        updateOne: { filter: { topicId: t._id }, update: { $setOnInsert: { courseId: t.courseId, moduleId: t.moduleId, topicId: t._id, name: testNameOf(t.name), published: true, durationMin: 0, passPct: 70, release: 'answers', shuffle: false, maxAttempts: 0, instructions: '', archivedAt: null } }, upsert: true }
      })), { ordered: false }).catch((e) => { if (e.code !== 11000) throw e; });
    }
    return missing.length;
  }

  // Adds the names not there yet, after the last one. → { added, existing }
  async function addNamed(Model, scope, names, by) {
    const have = new Set((await Model.find(scope).select('nameKey').lean()).map((x) => x.nameKey));
    const fresh = names.filter((n) => !have.has(keyOf(n)));
    if (fresh.length) {
      const last = await Model.findOne({ ...scope, ...LIVE }).sort({ order: -1 }).select('order').lean();
      let order = last?.order || 0;
      await Model.bulkWrite(fresh.map((name) => { order += 1; return {
        updateOne: { filter: { ...scope, nameKey: keyOf(name) }, update: { $setOnInsert: { ...scope, name, nameKey: keyOf(name), order, published: true, archivedAt: null, createdBy: by, updatedBy: by } }, upsert: true }
      }; }), { ordered: false }).catch((e) => { if (e.code !== 11000) throw e; });
    }
    return { added: fresh.length, existing: names.length - fresh.length };
  }

  // [{ name, topics: [name] }] merged into a course: only what is missing is added
  async function mergeSyllabus(course, modules, by) {
    const before = await Promise.all([SyllabusModule.countDocuments({ courseId: course._id }), SyllabusTopic.countDocuments({ courseId: course._id })]);
    await addNamed(SyllabusModule, { courseId: course._id }, modules.map((m) => m.name), by);
    const saved = new Map((await SyllabusModule.find({ courseId: course._id, ...LIVE }).select('nameKey').lean()).map((m) => [m.nameKey, m._id]));
    for (const m of modules) {
      const moduleId = saved.get(keyOf(m.name));
      if (moduleId && m.topics.length) await addNamed(SyllabusTopic, { courseId: course._id, moduleId }, m.topics, by);
    }
    await ensureTests({ courseId: course._id });
    const after = await Promise.all([SyllabusModule.countDocuments({ courseId: course._id }), SyllabusTopic.countDocuments({ courseId: course._id })]);
    return { modules: after[0] - before[0], topics: after[1] - before[1] };
  }

  // The published training syllabus → modules with topics. It names its rows "Section – Topic";
  // a row without a section becomes a module with its own topics, or one topic of the same name.
  async function trainingSyllabus(course) {
    for (const name of [course.code, course.name].filter(Boolean)) {
      const { modules } = await publishedSyllabusFor(name);
      if (!modules.length) continue;
      const out = new Map();
      const add = (moduleName, topics) => {
        const key = keyOf(moduleName);
        if (!key) return;
        if (!out.has(key)) out.set(key, { name: cleanName(moduleName), topics: [] });
        topics.map(cleanName).filter(Boolean).forEach((t) => { const m = out.get(key); if (!m.topics.some((x) => keyOf(x) === keyOf(t))) m.topics.push(t); });
      };
      modules.forEach((m) => {
        const hit = String(m.name || '').match(/^(.{2,50}?)\s+[\u2013\u2014]\s+(.+)$/);
        if (hit) add(hit[1], [hit[2]]);
        else add(m.name, Array.isArray(m.topics) && m.topics.length ? m.topics : [m.name]);
      });
      return [...out.values()];
    }
    return [];
  }

  // ---------------------------------------------------------------- questions
  // "Why the other options are wrong: B: … C: …" inside a rationale → one text per option
  function splitRationale(rationale, answer) {
    const why = ['', '', '', ''];
    const text = String(rationale || '');
    const at = text.search(/why\s+(the\s+)?other\s+options\s+(are|were)\s+wrong/i);
    if (at < 0) return { rationale: text, whyWrong: why };
    let current = -1;
    htmlText(text.slice(at)).split('\n').slice(1).forEach((raw) => {
      const line = raw.trim();
      const m = line.match(/^\(?([A-D])\s*[:).-]\s*(.+)$/i);
      if (m) { current = LETTERS.indexOf(m[1].toUpperCase()); why[current] = m[2].trim(); } else if (line && current >= 0) why[current] += ` ${line}`;
    });
    if (!why.some(Boolean)) return { rationale: text, whyWrong: why };
    why[answer] = '';
    return { rationale: htmlText(text.slice(0, at)), whyWrong: why };
  }

  function cleanQuestion(raw = {}) {
    const long = [raw.q, raw.rationale, ...(Array.isArray(raw.options) ? raw.options : []), ...(Array.isArray(raw.whyWrong) ? raw.whyWrong : [])].some((v) => String(v || '').length > MAX_TEXT);
    if (long) throw httpErr(400, 'A text in this question is too long. Pictures cannot be pasted here.');
    const q = safeHtml(raw.q, MAX_TEXT);
    const options = (Array.isArray(raw.options) ? raw.options : []).map((o) => safeHtml(o, MAX_TEXT));
    const answer = raw.answer === '' || raw.answer === null || raw.answer === undefined ? NaN : Number(raw.answer);
    if (!hasContent(q)) throw httpErr(400, 'Enter the question.');
    if (options.length !== 4 || options.some((o) => !hasContent(o))) throw httpErr(400, 'Fill all four options (A, B, C, D).');
    if (new Set(options.map((o) => htmlText(o).toLowerCase())).size < 4) throw httpErr(400, 'Two options are the same.');
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) throw httpErr(400, 'Choose the correct answer (A, B, C or D).');
    let rationale = safeHtml(raw.rationale, MAX_TEXT);
    let whyWrong = [0, 1, 2, 3].map((i) => (i === answer ? '' : safeHtml(raw.whyWrong?.[i], MAX_TEXT)));
    if (!whyWrong.some(Boolean)) ({ rationale, whyWrong } = splitRationale(rationale, answer));
    const textKey = crypto.createHash('sha1').update([q, ...options].map((v) => htmlText(v).toLowerCase().replace(/\s+/g, ' ')).join('|')).digest('hex');
    const marks = Math.min(20, Math.max(1, Math.round(Number(raw.marks) || 1)));
    return { q, options, answer, rationale, whyWrong, marks, textKey };
  }

  // Many questions into one test → { added, skipped: [{ row, error }] }
  async function addQuestions(test, list, by) {
    const skipped = [];
    const have = new Set((await TopicQuestion.find({ testId: test._id }).select('textKey').lean()).map((x) => x.textKey));
    let room = MAX_QUESTIONS - have.size;
    let order = (await TopicQuestion.findOne({ testId: test._id }).sort({ order: -1 }).select('order').lean())?.order || 0;
    const docs = [];
    list.forEach((raw, i) => {
      const row = Number(raw?.row) || i + 1;
      try {
        const c = cleanQuestion(raw);
        if (have.has(c.textKey)) throw httpErr(400, 'Already in this test');
        if (room < 1) throw httpErr(400, `The test is full (${MAX_QUESTIONS} questions)`);
        have.add(c.textKey); room -= 1; order += 1;
        docs.push({ ...c, courseId: test.courseId, topicId: test.topicId, testId: test._id, order, createdBy: by, updatedBy: by });
      } catch (e) { if (!e.status) throw e; skipped.push({ row, error: e.message }); }
    });
    if (docs.length) await TopicQuestion.insertMany(docs);
    return { added: docs.length, skipped };
  }

  // ---------------------------------------------------------------- deleting safely
  // Everything under a course, module or topic. Nobody took its tests: removed for good.
  // Somebody did: hidden (archived) with its questions, and the results stay.
  async function removeTree(kind, doc, { force, by }) {
    const scope = kind === 'course' ? { courseId: doc._id } : kind === 'subject' ? { moduleId: doc._id } : null;
    const topicIds = kind === 'topic' ? [doc._id] : (await SyllabusTopic.find(scope).select('_id').lean()).map((t) => t._id);
    const inTopics = { topicId: { $in: topicIds } };
    const [questions, contents, attempts, students] = await Promise.all([
      TopicQuestion.countDocuments(inTopics), TopicContent.countDocuments({ ...inTopics, ...LIVE }), TopicTestAttempt.countDocuments(inTopics),
      kind === 'course' ? StudentCourse.countDocuments({ courseId: doc._id, active: true }) : 0
    ]);
    const live = kind === 'topic' ? 1 : await SyllabusTopic.countDocuments({ ...scope, ...LIVE });
    if (!force) {
      const parts = [kind === 'topic' ? 'its test' : `${plural(live, 'topic')} with ${live === 1 ? 'its test' : 'their tests'}`, questions && plural(questions, 'question'), contents && plural(contents, 'PDF or video')].filter(Boolean);
      throw httpErr(409, `Delete "${doc.name}"? This also removes ${parts.join(', ')}.${students ? ` ${plural(students, 'student')} will lose this course.` : ''}${attempts ? ' Results of students who already took these tests are kept.' : ' This cannot be undone.'}`, { needsConfirm: true });
    }
    const models = { course: SyllabusCourse, subject: SyllabusModule, topic: SyllabusTopic };
    if (attempts) {
      const at = new Date();
      // The name becomes free again, so the same module or topic can be added later
      const hide = (Model, filter) => Model.updateMany({ ...filter, ...LIVE }, [{ $set: { archivedAt: at, updatedBy: { $literal: by }, nameKey: { $concat: ['$nameKey', '#', { $toString: '$_id' }] } } }]);
      await TopicTest.updateMany(inTopics, { $set: { archivedAt: at } });
      await TopicContent.updateMany(inTopics, { $set: { archivedAt: at } });
      await hide(SyllabusTopic, { _id: { $in: topicIds } });
      if (kind === 'course') await hide(SyllabusModule, { courseId: doc._id });
      if (kind !== 'topic') await hide(models[kind], { _id: doc._id });
    } else {
      // Children first: if this stops half-way, deleting again finishes it
      await removeFiles(await TopicContent.find(inTopics).lean());
      await TopicContentView.deleteMany(inTopics);
      await TopicContent.deleteMany(inTopics);
      await TopicQuestion.deleteMany(inTopics);
      await TopicTest.deleteMany(inTopics);
      await SyllabusTopic.deleteMany({ _id: { $in: topicIds } });
      if (kind === 'course') await SyllabusModule.deleteMany({ courseId: doc._id });
      if (kind !== 'topic') await models[kind].deleteOne({ _id: doc._id });
    }
    if (kind === 'course') await StudentCourse.updateMany({ courseId: doc._id, active: true }, { $set: { active: false, removedBy: by, removedAt: new Date() } });
    return { archived: attempts > 0 };
  }

  // ---------------------------------------------------------------- reading a course
  const countBy = async (Model, match, field) => new Map((await Model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }])).map((r) => [String(r._id), r.n]));
  const minutesFor = (test, count) => (test.durationMin < 0 ? null : test.durationMin || Math.max(1, count));

  async function courseTree(course) {
    await ensureTests({ courseId: course._id });
    const q = { courseId: course._id, ...LIVE };
    const [modules, topics, tests, counts, pdfs, videos] = await Promise.all([
      SyllabusModule.find(q).sort({ order: 1, _id: 1 }).lean(), SyllabusTopic.find(q).sort({ order: 1, _id: 1 }).lean(),
      TopicTest.find(q).lean(), countBy(TopicQuestion, { courseId: course._id }, 'testId'),
      countBy(TopicContent, { ...q, kind: 'pdf' }, 'topicId'), countBy(TopicContent, { ...q, kind: 'video' }, 'topicId')
    ]);
    const testOf = new Map(tests.map((t) => [String(t.topicId), t]));
    const fee = ruleOf(modules, topics, course.name);
    return {
      feeOn: fee.on, feeMin: fee.min, folders: FOLDERS.map(({ key, label, need }) => ({ key, label, need })), forCourses: course.forCourses || [], givenTo: await givenTo(course),
      audience: await audienceOf(course, ruleOf(modules.filter((m) => m.published), topics.filter((t) => t.published), course.name)),
      id: String(course._id), name: course.name, code: course.code, description: course.description, duration: course.duration || '', published: course.published,
      modules: modules.map((m) => ({
        id: String(m._id), name: m.name, published: m.published, folder: m.folder || '',
        topics: topics.filter((t) => String(t.moduleId) === String(m._id)).map((t) => {
          const x = testOf.get(String(t._id));
          const n = x ? counts.get(String(x._id)) || 0 : 0;
          return { id: String(t._id), name: t.name, published: t.published, folder: t.folder || '', folderName: folderOf(t, m, course.name)?.label || '', opensAt: fee.topics.get(String(t._id)).need, pdfs: pdfs.get(String(t._id)) || 0, videos: videos.get(String(t._id)) || 0, test: x && { id: String(x._id), name: x.name, published: x.published, questions: n, durationMin: x.durationMin, minutes: minutesFor(x, n), passPct: x.passPct } };
        })
      }))
    };
  }

  // ================================================================ ADMIN
  router.get('/course-builder/courses', view(async (req, res) => {
    const [packages, courses, modules, topics, questions, students, rates, pdfs, videos] = await Promise.all([
      CoursePackage.find({}).sort({ order: 1, createdAt: 1 }).lean(),
      SyllabusCourse.find(req.builderRole === 'trainer' ? { ...LIVE, published: true } : LIVE).sort({ order: 1, name: 1 }).lean(),
      countBy(SyllabusModule, LIVE, 'courseId'), countBy(SyllabusTopic, LIVE, 'courseId'),
      countBy(TopicQuestion, {}, 'courseId'), countBy(StudentCourse, { active: true }, 'courseId'),
      CourseFeeRate.find({}).select('code name category').sort({ category: 1, name: 1 }).lean(),
      countBy(TopicContent, { ...LIVE, kind: 'pdf' }, 'courseId'), countBy(TopicContent, { ...LIVE, kind: 'video' }, 'courseId')
    ]);
    const have = new Set(courses.flatMap((c) => [c.nameKey, keyOf(c.code)]).filter(Boolean));
    const canEdit = req.builderRole !== 'trainer';
    const known = new Set(packages.map((p) => String(p._id)));
    const packageOf = (c) => (known.has(String(c.packageId)) ? String(c.packageId) : '');
    const filled = new Set(courses.map(packageOf));
    res.json({
      canEdit,
      // A trainer sees only packages with a published course
      packages: packages.filter((p) => canEdit || filled.has(String(p._id))).map((p) => ({ id: String(p._id), name: p.name, description: p.description })),
      courses: courses.map((c) => { const id = String(c._id); return { id, packageId: packageOf(c), name: c.name, code: c.code, duration: c.duration || '', published: c.published, pdfs: pdfs.get(id) || 0, videos: videos.get(id) || 0, modules: modules.get(id) || 0, topics: topics.get(id) || 0, questions: questions.get(id) || 0, students: canEdit ? students.get(id) || 0 : null }; }),
      // Courses the portal already sells / teaches and that have no syllabus here yet
      feeCourses: !canEdit ? [] : rates.map((r) => ({ code: r.code, name: r.name })),
      portalCourses: !canEdit ? [] : rates.filter((r) => !have.has(keyOf(r.name)) && !have.has(keyOf(r.code))).map((r) => ({ code: r.code, name: r.name, category: r.category }))
    });
  }));

  // ---- packages: made first, the courses are created inside them ----
  const packageFor = async (id) => {
    const p = isId(id) ? await CoursePackage.findById(id) : null;
    if (!p) throw httpErr(id ? 404 : 400, id ? 'Package not found. Refresh the page.' : 'Create or open a package first, then add the course inside it. If you do not see packages, refresh the page.');
    return p;
  };
  const packageBody = async (req, self = null) => {
    const name = cleanName(req.body?.name).slice(0, 100);
    if (!name) throw httpErr(400, 'Enter the package name.');
    if (await CoursePackage.exists({ nameKey: keyOf(name), ...(self ? { _id: { $ne: self } } : {}) })) throw httpErr(409, `The package "${name}" already exists.`);
    return { name, nameKey: keyOf(name), description: String(req.body?.description || '').trim().slice(0, 500), updatedBy: who(req) };
  };
  // Where a course with this name already is, in words
  const takenBy = async (name) => {
    const c = await SyllabusCourse.findOne({ nameKey: keyOf(name) }).select('packageId').lean();
    if (!c) return '';
    const p = c.packageId ? await CoursePackage.findById(c.packageId).select('name').lean() : null;
    return `The course "${name}" already exists${p ? ` in the package "${p.name}"` : ''}. ${p ? 'Use another name.' : 'Use "Move courses here" to bring it into this package.'}`;
  };
  router.post('/course-builder/packages', build(async (req, res) => {
    const data = await packageBody(req);
    const last = await CoursePackage.findOne({}).sort({ order: -1 }).select('order').lean();
    const p = await CoursePackage.create({ ...data, order: (last?.order || 0) + 1, createdBy: who(req) });
    // adopt: the "Not in a package" card was given a name, so its courses come along
    const moved = req.body?.adopt === true ? (await SyllabusCourse.updateMany({ packageId: null, ...LIVE }, { $set: { packageId: p._id, updatedBy: who(req) } })).matchedCount : 0;
    audit(req, 'Course package created', moved ? `${p.name}: ${plural(moved, 'course')}` : p.name);
    res.status(201).json({ id: String(p._id), moved });
  }));
  router.put('/course-builder/packages/:id', build(async (req, res) => {
    const p = await packageFor(req.params.id);
    p.set(await packageBody(req, p._id));
    await p.save();
    res.json({ ok: true });
  }));
  // { ids } → these courses belong to this package from now on. Students, tests and results stay with the course.
  router.put('/course-builder/packages/:id/courses', build(async (req, res) => {
    const p = await packageFor(req.params.id);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(isId).slice(0, 200);
    if (!ids.length) throw httpErr(400, 'Choose at least one course.');
    const r = await SyllabusCourse.updateMany({ _id: { $in: ids.map(oid) }, ...LIVE }, { $set: { packageId: p._id, updatedBy: who(req) } });
    audit(req, 'Courses moved to a package', `${p.name}: ${plural(r.matchedCount, 'course')}`);
    res.json({ moved: r.matchedCount });
  }));
  router.delete('/course-builder/packages/:id', build(async (req, res) => {
    const p = await packageFor(req.params.id);
    const n = await SyllabusCourse.countDocuments({ packageId: p._id, ...LIVE });
    if (n) throw httpErr(409, `"${p.name}" still has ${plural(n, 'course')}. Move them to another package or delete them first.`);
    await CoursePackage.deleteOne({ _id: p._id });
    audit(req, 'Course package deleted', p.name);
    res.json({ ok: true });
  }));

  const forCoursesOf = (v) => [...new Set((Array.isArray(v) ? v : []).map((x) => cleanName(x)).filter(Boolean))].slice(0, 60);
  router.post('/course-builder/courses', build(async (req, res) => {
    const pack = await packageFor(req.body?.packageId);
    const name = cleanName(req.body?.name);
    if (!name) throw httpErr(400, 'Enter the course name.');
    const taken = await takenBy(name);
    if (taken) throw httpErr(409, taken);
    const doc = await SyllabusCourse.create({ packageId: pack._id, forCourses: forCoursesOf(req.body?.forCourses), name, nameKey: keyOf(name), code: cleanName(req.body?.code), duration: cleanName(req.body?.duration).slice(0, 60), description: String(req.body?.description || '').trim().slice(0, 1000), createdBy: who(req), updatedBy: who(req) });
    audit(req, 'Course syllabus created', `${pack.name}: ${name}`);
    res.status(201).json({ id: String(doc._id) });
  }));

  // Courses from the portal's own course list, each with its published training syllabus when there is one
  router.post('/course-builder/courses/from-portal', build(async (req, res) => {
    const codes = [...new Set((Array.isArray(req.body?.codes) ? req.body.codes : []).map(String))].slice(0, 30);
    if (!codes.length) throw httpErr(400, 'Choose at least one course.');
    const pack = await packageFor(req.body?.packageId);
    const rates = await CourseFeeRate.find({ code: { $in: codes } }).lean();
    const out = [];
    for (const r of rates) {
      const name = cleanName(r.name || r.code);
      if (await SyllabusCourse.exists({ nameKey: keyOf(name) })) continue;
      const course = await SyllabusCourse.create({ packageId: pack._id, name, nameKey: keyOf(name), code: cleanName(r.code), duration: cleanName(r.duration), createdBy: who(req), updatedBy: who(req) });
      out.push({ id: String(course._id), name, ...await mergeSyllabus(course, await trainingSyllabus(course), who(req)) });
    }
    if (out.length) audit(req, 'Course syllabuses created', out.map((c) => c.name).join(', '));
    res.status(201).json({ courses: out });
  }));

  router.get('/course-builder/courses/:id', view(async (req, res) => { res.json(await courseTree(await viewCourse(req))); }));

  // Copy what is missing from the published training syllabus; nothing already here changes
  router.post('/course-builder/courses/:id/import', build(async (req, res) => {
    const course = await find(SyllabusCourse, req.params.id, 'Course');
    const modules = await trainingSyllabus(course);
    if (!modules.length) throw httpErr(404, `No published training syllabus found for "${course.name}". Add the subjects here, or publish it in the trainers' Course Syllabus first.`);
    res.json(await mergeSyllabus(course, modules, who(req)));
  }));

  router.post('/course-builder/courses/:id/modules', build(async (req, res) => {
    const course = await find(SyllabusCourse, req.params.id, 'Course');
    const names = namesFrom(req.body);
    if (!names.length) throw httpErr(400, 'Enter the subject name.');
    const r = await addNamed(SyllabusModule, { courseId: course._id }, names, who(req));
    if (!r.added) throw httpErr(409, names.length === 1 ? `The subject "${names[0]}" is already in this course.` : 'All these subjects are already in this course.');
    res.status(201).json(r);
  }));

  router.post('/course-builder/modules/:id/topics', build(async (req, res) => {
    const mod = await find(SyllabusModule, req.params.id, 'Subject');
    const names = namesFrom(req.body);
    if (!names.length) throw httpErr(400, 'Enter the topic name.');
    const r = await addNamed(SyllabusTopic, { courseId: mod.courseId, moduleId: mod._id }, names, who(req));
    await ensureTests({ moduleId: mod._id });
    if (!r.added) throw httpErr(409, names.length === 1 ? `The topic "${names[0]}" is already in this subject.` : 'All these topics are already in this subject.');
    res.status(201).json(r);
  }));

  // Rename / describe / publish a course, module or topic
  const KINDS = { courses: [SyllabusCourse, 'Course', 'course'], modules: [SyllabusModule, 'Subject', 'subject'], topics: [SyllabusTopic, 'Topic', 'topic'] };
  Object.entries(KINDS).forEach(([path, [Model, label, kind]]) => {
    router.put(`/course-builder/${path}/:id`, build(async (req, res) => {
      const doc = await find(Model, req.params.id, label);
      const b = req.body || {};
      if ('name' in b) {
        const name = cleanName(b.name);
        if (!name) throw httpErr(400, `Enter the ${kind} name.`);
        const scope = kind === 'course' ? {} : kind === 'subject' ? { courseId: doc.courseId } : { moduleId: doc.moduleId };
        if (await Model.exists({ ...scope, nameKey: keyOf(name), _id: { $ne: doc._id } })) throw httpErr(409, `"${name}" already exists${kind === 'course' ? '' : kind === 'subject' ? ' in this course' : ' in this subject'}.`);
        doc.name = name; doc.nameKey = keyOf(name);
      }
      if (kind !== 'course' && 'folder' in b) { if (!isFolder(b.folder)) throw httpErr(400, 'Choose an exam folder from the list.'); doc.folder = b.folder; }
      if (kind === 'course' && 'forCourses' in b) doc.forCourses = forCoursesOf(b.forCourses);
      if (kind === 'course' && 'code' in b) doc.code = cleanName(b.code);
      if (kind === 'course' && 'duration' in b) doc.duration = cleanName(b.duration).slice(0, 60);
      if (kind === 'course' && 'description' in b) doc.description = String(b.description || '').trim().slice(0, 1000);
      const opened = kind === 'course' && b.published === true && !doc.published;
      if (opened && !await SyllabusTopic.exists({ courseId: doc._id, ...LIVE })) throw httpErr(400, 'Add at least one topic before publishing the course.');
      if (typeof b.published === 'boolean') doc.published = b.published;
      doc.updatedBy = who(req);
      await doc.save();
      // The test follows its topic's name: the same test, never a second one
      if (kind === 'topic' && 'name' in b) await TopicTest.updateOne({ topicId: doc._id }, { $set: { name: testNameOf(doc.name) } });
      if (opened) {
        await syncAll({ force: true }).catch((e) => console.warn('[fee access]', e.message)); // students whose fees open it
        const ids = (await StudentCourse.find({ courseId: doc._id, active: true }).select('studentId').lean()).map((x) => x.studentId);
        await tellStudents(doc, ids, who(req));
      }
      if (!opened) syncSafely({ force: true }); // names, folders and publishing decide who gets what
      if (typeof b.published === 'boolean' && kind === 'course') audit(req, b.published ? 'Course syllabus published' : 'Course syllabus unpublished', doc.name);
      res.json({ ok: true });
    }));
    router.delete(`/course-builder/${path}/:id`, build(async (req, res) => {
      const doc = await find(Model, req.params.id, label);
      const r = await removeTree(kind, doc, { force: req.query.confirm === '1', by: who(req) });
      audit(req, `Course syllabus: ${kind} deleted`, doc.name);
      res.json({ ok: true, ...r });
    }));
  });

  // ---------------------------------------------------------------- duplicating
  // { name, to } → a copy with everything inside: subjects, topics, tests with their questions and settings,
  // PDFs and videos. to = the package (course), course (subject) or subject (topic) it goes into.
  // Students, results and progress are not copied. What students could see at once starts hidden.
  async function duplicate({ course = null, modules, topics, place }, by) {
    const plain = ({ _id, __v, createdAt, updatedAt, ...x }) => ({ ...x, createdBy: by, updatedBy: by });
    const topicId = new Map(topics.map((t) => [String(t._id), new mongoose.Types.ObjectId()]));
    const moduleId = new Map(modules.map((m) => [String(m._id), new mongoose.Types.ObjectId()]));
    const courseId = course?._id || place.courseId;
    const home = (x) => ({ courseId, moduleId: moduleId.get(String(x.moduleId)) || place.moduleId, topicId: topicId.get(String(x.topicId)) });
    const ids = [...topicId.values()];
    try {
      const from = { topicId: { $in: topics.map((t) => t._id) } };
      const [tests, contents] = await Promise.all([TopicTest.find(from).lean(), TopicContent.find({ ...from, ...LIVE }).lean()]);
      const testId = new Map(tests.map((t) => [String(t._id), new mongoose.Types.ObjectId()]));
      const nameOf = new Map(topics.map((t) => [String(t._id), t.name]));
      // From the inside out, so a copy shows only when it is complete
      let batch = [];
      for await (const q of TopicQuestion.find({ testId: { $in: tests.map((t) => t._id) } }).lean().cursor()) {
        batch.push({ ...plain(q), courseId, topicId: topicId.get(String(q.topicId)), testId: testId.get(String(q.testId)) });
        if (batch.length >= 500) { await TopicQuestion.insertMany(batch); batch = []; }
      }
      if (batch.length) await TopicQuestion.insertMany(batch);
      if (contents.length) await TopicContent.insertMany(contents.map((c) => ({ ...plain(c), ...home(c) })));
      if (tests.length) await TopicTest.insertMany(tests.map((t) => ({ ...plain(t), ...home(t), _id: testId.get(String(t._id)), name: testNameOf(nameOf.get(String(t.topicId))), archivedAt: null })));
      if (topics.length) await SyllabusTopic.insertMany(topics.map((t) => ({ ...plain(t), _id: topicId.get(String(t._id)), courseId, moduleId: moduleId.get(String(t.moduleId)) || place.moduleId })));
      if (modules.length) await SyllabusModule.insertMany(modules.map((m) => ({ ...plain(m), _id: moduleId.get(String(m._id)), courseId })));
      if (course) await SyllabusCourse.create(course);
      await ensureTests({ _id: { $in: ids } });
    } catch (e) {
      // Nothing half-made stays. The stored files belong to the original and are not touched.
      const made = { topicId: { $in: ids } };
      await Promise.all([TopicQuestion.deleteMany(made), TopicContent.deleteMany(made), TopicTest.deleteMany(made), SyllabusTopic.deleteMany({ _id: { $in: ids } }), SyllabusModule.deleteMany({ _id: { $in: [...moduleId.values()] } })]).catch(() => {});
      throw e;
    }
    return { topics: topics.length, modules: modules.length };
  }
  const copyName = (req) => { const n = cleanName(req.body?.name); if (!n) throw httpErr(400, 'Enter a name for the copy.'); return { name: n, nameKey: keyOf(n) }; };
  const nextOrder = async (Model, scope) => ((await Model.findOne({ ...scope, ...LIVE }).sort({ order: -1 }).select('order').lean())?.order || 0) + 1;
  router.post('/course-builder/courses/:id/duplicate', build(async (req, res) => {
    const src = await find(SyllabusCourse, req.params.id, 'Course');
    const pack = await packageFor(req.body?.to);
    const named = copyName(req);
    if (await SyllabusCourse.exists({ nameKey: named.nameKey })) throw httpErr(409, `The course "${named.name}" already exists. Give the copy another name.`);
    const q = { courseId: src._id, ...LIVE };
    const [modules, topics] = await Promise.all([SyllabusModule.find(q).lean(), SyllabusTopic.find(q).lean()]);
    const course = { ...named, _id: new mongoose.Types.ObjectId(), packageId: pack._id, code: '', description: src.description, duration: src.duration, published: false, createdBy: who(req), updatedBy: who(req) };
    const r = await duplicate({ course, modules, topics, place: {} }, who(req));
    audit(req, 'Course duplicated', `${src.name} → ${pack.name}: ${named.name}`);
    res.status(201).json({ id: String(course._id), hidden: true, ...r });
  }));
  router.post('/course-builder/modules/:id/duplicate', build(async (req, res) => {
    const src = await find(SyllabusModule, req.params.id, 'Subject');
    const course = await find(SyllabusCourse, req.body?.to, 'Course');
    const named = copyName(req);
    if (await SyllabusModule.exists({ courseId: course._id, nameKey: named.nameKey })) throw httpErr(409, `The subject "${named.name}" is already in ${course.name}. Give the copy another name.`);
    const topics = await SyllabusTopic.find({ moduleId: src._id, ...LIVE }).lean();
    const copy = { ...src.toObject(), ...named, order: await nextOrder(SyllabusModule, { courseId: course._id }), published: course.published ? false : src.published };
    const r = await duplicate({ modules: [copy], topics, place: { courseId: course._id } }, who(req));
    audit(req, 'Subject duplicated', `${src.name} → ${course.name}: ${named.name}`);
    res.status(201).json({ hidden: course.published, ...r });
  }));
  router.post('/course-builder/topics/:id/duplicate', build(async (req, res) => {
    const src = await find(SyllabusTopic, req.params.id, 'Topic');
    const mod = await find(SyllabusModule, req.body?.to, 'Subject');
    const course = await find(SyllabusCourse, String(mod.courseId), 'Course');
    const named = copyName(req);
    if (await SyllabusTopic.exists({ moduleId: mod._id, nameKey: named.nameKey })) throw httpErr(409, `The topic "${named.name}" is already in ${mod.name}. Give the copy another name.`);
    const copy = { ...src.toObject(), ...named, order: await nextOrder(SyllabusTopic, { moduleId: mod._id }), published: course.published ? false : src.published };
    const r = await duplicate({ modules: [], topics: [copy], place: { courseId: course._id, moduleId: mod._id } }, who(req));
    audit(req, 'Topic duplicated', `${src.name} → ${course.name}, ${mod.name}: ${named.name}`);
    res.status(201).json({ hidden: course.published, ...r });
  }));

  // New order of a course's modules or a module's topics: { ids: [every id, in order] }
  const reorder = (Model, parent) => build(async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String);
    if (!isId(req.params.id)) throw httpErr(404, 'Not found');
    const have = (await Model.find({ [parent]: req.params.id, archivedAt: null }).select('_id').lean()).map((x) => String(x._id));
    if (ids.length !== have.length || new Set(ids).size !== ids.length || ids.some((x) => !have.includes(x))) throw httpErr(409, 'The list has changed. Refresh the page and try again.');
    if (ids.length) await Model.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: oid(id) }, update: { $set: { order: i + 1 } } } })));
    res.json({ ok: true });
  });
  router.put('/course-builder/courses/:id/order', reorder(SyllabusModule, 'courseId'));
  router.put('/course-builder/modules/:id/order', reorder(SyllabusTopic, 'moduleId'));
  router.put('/course-builder/tests/:id/order', reorder(TopicQuestion, 'testId'));

  // ---- test + questions ----
  router.get('/course-builder/tests/:id', view(async (req, res) => {
    const test = await find(TopicTest, req.params.id, 'Test');
    if (req.builderRole === 'trainer' && !await SyllabusCourse.exists({ _id: test.courseId, published: true, ...LIVE })) throw httpErr(404, 'This course is not published yet.');
    const questions = await TopicQuestion.find({ testId: test._id }).sort({ order: 1, _id: 1 }).lean();
    res.json({
      id: String(test._id), name: test.name, published: test.published, durationMin: test.durationMin, minutes: minutesFor(test, questions.length), passPct: test.passPct, max: MAX_QUESTIONS,
      instructions: test.instructions || '', shuffle: Boolean(test.shuffle), maxAttempts: test.maxAttempts || 0, release: test.release || 'answers', totalMarks: questions.reduce((n, q) => n + (q.marks || 1), 0),
      questions: questions.map((q) => ({ id: String(q._id), q: q.q, options: q.options, answer: q.answer, rationale: q.rationale, whyWrong: q.whyWrong, marks: q.marks || 1 }))
    });
  }));

  router.put('/course-builder/tests/:id', build(async (req, res) => {
    const test = await find(TopicTest, req.params.id, 'Test');
    const b = req.body || {};
    if (typeof b.published === 'boolean') test.published = b.published;
    if ('durationMin' in b) {
      const n = Number(b.durationMin ?? 0);
      if (!Number.isInteger(n) || n < -1 || n > 300) throw httpErr(400, 'Time must be 1 to 300 minutes, 0 for one minute per question, or -1 for no time limit.');
      test.durationMin = n;
    }
    if ('passPct' in b) {
      const n = Number(b.passPct);
      if (!Number.isInteger(n) || n < 1 || n > 100) throw httpErr(400, 'Pass mark must be 1 to 100%.');
      test.passPct = n;
    }
    if ('maxAttempts' in b) {
      const n = Number(b.maxAttempts || 0);
      if (!Number.isInteger(n) || n < 0 || n > 50) throw httpErr(400, 'Attempts must be 1 to 50, or empty for no limit.');
      test.maxAttempts = n;
    }
    if ('instructions' in b) test.instructions = String(b.instructions || '').trim().slice(0, 2000);
    if (typeof b.shuffle === 'boolean') test.shuffle = b.shuffle;
    if ('release' in b) {
      if (!RELEASE.includes(b.release)) throw httpErr(400, 'Choose what students see after the test.');
      test.release = b.release;
    }
    await test.save();
    res.json({ ok: true });
  }));

  router.post('/course-builder/tests/:id/questions', build(async (req, res) => {
    const test = await find(TopicTest, req.params.id, 'Test');
    const { added, skipped } = await addQuestions(test, [req.body || {}], who(req));
    if (!added) throw httpErr(400, skipped[0].error === 'Already in this test' ? 'This question is already in this test.' : skipped[0].error);
    res.status(201).json({ added });
  }));

  router.post('/course-builder/tests/:id/questions/bulk', build(async (req, res) => {
    const test = await find(TopicTest, req.params.id, 'Test');
    const list = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (!list.length) throw httpErr(400, 'No questions to add.');
    if (list.length > MAX_BULK) throw httpErr(400, `Add at most ${MAX_BULK} questions at a time.`);
    const r = await addQuestions(test, list, who(req));
    if (r.added) audit(req, 'Topic test questions added', `${test.name}: ${r.added}`);
    res.status(201).json(r);
  }));

  // How many Question Bank questions each topic of a course has. The bank keeps topic and subject as text,
  // so they are matched by name. A topic name used twice in the course must match its subject too
  // (the same rule as courseTopic / courseSubject in the bank's own list).
  router.get('/course-builder/courses/:id/bank', view(async (req, res) => {
    const course = await viewCourse(req);
    const q = { courseId: course._id, ...LIVE };
    const [modules, topics, rows] = await Promise.all([
      SyllabusModule.find(q).select('nameKey name').lean(), SyllabusTopic.find(q).select('name moduleId').lean(),
      BankQuestion.aggregate([{ $group: { _id: { t: '$topic', s: '$subject' }, n: { $sum: 1 } } }])
    ]);
    const same = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const subjectOf = new Map(modules.map((m) => [String(m._id), same(m.name)]));
    const byTopic = new Map();
    rows.forEach(({ _id, n }) => { const k = same(_id.t); if (k) byTopic.set(k, [...(byTopic.get(k) || []), { s: same(_id.s), n }]); });
    const times = new Map();
    topics.forEach((t) => times.set(same(t.name), (times.get(same(t.name)) || 0) + 1));
    res.json(Object.fromEntries(topics.map((t) => {
      const repeated = times.get(same(t.name)) > 1;
      const list = (byTopic.get(same(t.name)) || []).filter((x) => !repeated || x.s === subjectOf.get(String(t.moduleId)));
      return [String(t._id), { count: list.reduce((k, x) => k + x.n, 0), repeated }];
    })));
  }));

  // Topics of the Question Bank, to copy questions that are already in the portal
  router.get('/course-builder/bank-topics', build(async (req, res) => {
    const rows = await BankQuestion.aggregate([{ $match: { options: { $size: 4 } } }, { $group: { _id: '$topic', n: { $sum: 1 } } }, { $sort: { _id: 1 } }]);
    res.json(rows.filter((r) => r._id).map((r) => ({ topic: r._id, count: r.n })));
  }));
  // { topic, count } · { ids } ticked questions · { importBatch } everything of one bulk upload
  router.post('/course-builder/tests/:id/questions/from-bank', build(async (req, res) => {
    const test = await find(TopicTest, req.params.id, 'Test');
    const topic = String(req.body?.topic || '');
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(isId).slice(0, 1000);
    const batch = String(req.body?.importBatch || '').trim();
    const from = ids.length ? { _id: { $in: ids.map(oid) } } : batch ? { importBatch: batch } : topic ? { topic } : null;
    if (!from) throw httpErr(400, 'Choose a topic of the question bank.');
    const want = from.topic ? Math.min(MAX_QUESTIONS, Math.max(1, Math.round(Number(req.body?.count) || 50))) : MAX_QUESTIONS;
    const have = new Set((await TopicQuestion.find({ testId: test._id }).select('textKey').lean()).map((x) => x.textKey));
    const picked = [];
    // Those already in this test are passed over, so copying again brings the next ones
    for await (const b of BankQuestion.find({ ...from, options: { $size: 4 } }).select('q options answer rationale marks passage instruction').sort({ _id: 1 }).lean().cursor()) {
      if (b.passage || b.instruction) continue; // needs its passage; not supported here
      try { const c = cleanQuestion(b); if (have.has(c.textKey)) continue; have.add(c.textKey); picked.push(b); } catch (e) { if (!e.status) throw e; }
      if (picked.length >= want) break;
    }
    if (!picked.length) throw httpErr(404, from.topic ? 'No new questions with four options found in this topic.' : 'Nothing to add: these questions are already in the test, or do not have exactly four options.');
    res.status(201).json(await addQuestions(test, picked, who(req)));
  }));

  router.put('/course-builder/questions/:id', build(async (req, res) => {
    const doc = isId(req.params.id) ? await TopicQuestion.findById(req.params.id) : null;
    if (!doc) throw httpErr(404, 'Question not found. Refresh the page.');
    const c = cleanQuestion(req.body);
    if (await TopicQuestion.exists({ testId: doc.testId, textKey: c.textKey, _id: { $ne: doc._id } })) throw httpErr(409, 'This question is already in this test.');
    Object.assign(doc, c, { updatedBy: who(req) });
    await doc.save();
    res.json({ ok: true });
  }));
  // { ids } — students' finished results keep their own copy of the question
  router.post('/course-builder/tests/:id/questions/delete', build(async (req, res) => {
    const test = await find(TopicTest, req.params.id, 'Test');
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter(isId);
    if (!ids.length) throw httpErr(400, 'Select at least one question.');
    const r = await TopicQuestion.deleteMany({ testId: test._id, _id: { $in: ids } });
    res.json({ deleted: r.deletedCount });
  }));

  const ctx = { ...d, wrap, build, view, roleOf, studentScope, viewCourse, who, audit, find, reorder, tellStudents, countBy, minutesFor, httpErr, isId, oid, cleanName, plural, LIVE, MAX_QUESTIONS };
  registerCourseContentRoutes(router, ctx);
  return registerCourseLearningRoutes(router, ctx); // { courseQuestion } for the rationale voice
}
