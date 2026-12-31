// Courses & Tests by the fee paid: nobody allocates anything by hand.
//   50 % paid → Class Practice · 75 % → + Assessment Level 1 · 100 % → every folder
//
// The exam folders are the topics (or whole subjects) of a course, or a whole course ("CCS Class Practice"). Which folder one is comes from its
// name ("Class Practice", "Assessment Level 1" …) or from what the training team chose for it.
// A course without any exam folder opens at 100 %. There is no manual allocation: students who were
// allocated by hand before this rule keep their record and follow the same steps.
//
// Two separate things:
//   who has the course   StudentCourse, the one record (auto: true). One per
//                        student and course (unique index), written by syncStudent / syncAll.
//   what is open in it   never stored: worked out from the fee record on every request (gateFor), so
//                        a payment or a correction counts at once.
// Results and progress are never touched by any of this.
import SyllabusCourse from '../models/SyllabusCourse.js';
import SyllabusModule from '../models/SyllabusModule.js';
import SyllabusTopic from '../models/SyllabusTopic.js';
import CoursePackage from '../models/CoursePackage.js';
import CourseFeeRate from '../models/CourseFeeRate.js';
import StudentCourse from '../models/StudentCourse.js';
import Student from '../models/Student.js';
import { FEE_FIELDS, paidPct, feePaidStudents } from './testPackages.js';
import { courseSyllabusKeys } from './courseSyllabusFor.js';
import { outsideFranchise } from './franchiseScope.js';

// Spelling slips count too: "Class Practise", "Assisment", "Assesment"
export const FOLDERS = [
  { key: 'practice', label: 'Class Practice', need: 50, rx: /class[\s_-]*(room[\s_-]*)?practi[cs]e/i },
  { key: 'level1', label: 'Assessment Level 1', need: 75, rx: /as{1,2}[eia]s{1,2}m[ea]nts?\b[\s:_\u2013-]*(level|lvl|l)?[\s:_\u2013-]*(1|i|one)\b|\b(level|lvl)[\s:_\u2013-]*1\b.*assess/i },
  { key: 'level2', label: 'Assessment Level 2', need: 100, rx: /as{1,2}[eia]s{1,2}m[ea]nts?\b[\s:_\u2013-]*(level|lvl|l)?[\s:_\u2013-]*(2|ii|two)\b|\b(level|lvl)[\s:_\u2013-]*2\b.*assess/i },
  { key: 'practice_exam', label: 'Practice Exam', need: 100, rx: /practice[\s_-]*(exam|test)/i },
  { key: 'mock', label: 'Mock Exam', need: 100, rx: /\bmock\b/i }
];
const FULL = 100;
export const FEE_RULE = 'Fee payment rule'; // written as assignedBy / removedBy
const byKey = new Map(FOLDERS.map((f) => [f.key, f]));
const LIVE = { archivedAt: null };
export const isFolder = (v) => v === '' || byKey.has(v);
const inName = (name) => FOLDERS.find((f) => f.rx.test(String(name || ''))) || null;
// The nearest one counts: chosen for the topic, its name, chosen for the subject, its name, the course name
export const folderOf = (topic, mod, courseName = '') => byKey.get(topic?.folder) || inName(topic?.name) || byKey.get(mod?.folder) || inName(mod?.name) || inName(courseName) || null;

// A course's folders → { on, min, topics: Map(topicId → { need, label }) }. min = where the course opens
export function ruleOf(modules, topics, courseName = '') {
  const mods = new Map(modules.map((m) => [String(m._id), m]));
  const list = topics.filter((t) => mods.has(String(t.moduleId))).map((t) => [String(t._id), folderOf(t, mods.get(String(t.moduleId)), courseName)]);
  const whole = inName(courseName); // also when nothing is added inside yet
  const on = Boolean(whole) || list.some(([, f]) => f);
  const map = new Map(list.map(([id, f]) => [id, { need: f?.need ?? FULL, label: f?.label || '' }]));
  return { on, topics: map, min: map.size && on ? Math.min(...[...map.values()].map((x) => x.need)) : whole?.need ?? FULL };
}
export async function rulesFor(courseIds) {
  const q = { courseId: { $in: courseIds }, published: true, ...LIVE };
  const [courses, modules, topics] = await Promise.all([SyllabusCourse.find({ _id: { $in: courseIds } }).select('name').lean(), SyllabusModule.find(q).select('courseId name folder').lean(), SyllabusTopic.find(q).select('courseId moduleId name folder').lean()]);
  const of = (list, id) => list.filter((x) => String(x.courseId) === String(id));
  return new Map(courseIds.map((id) => [String(id), ruleOf(of(modules, id), of(topics, id), courses.find((c) => String(c._id) === String(id))?.name)]));
}

const reached = (pct, need) => pct + 1e-6 >= need;
// What this student may open
export function gateFor(st, rule) {
  const pct = paidPct(st);
  return {
    pct: Math.floor(pct + 1e-6), opensAt: rule.min, courseOpen: reached(pct, rule.min),
    topic: (id) => {
      const t = rule.topics.get(String(id)) || { need: FULL, label: '' };
      return { open: reached(pct, t.need), need: t.need, label: t.label };
    },
    labels: () => [...new Set([...rule.topics.values()].filter((t) => reached(pct, t.need)).map((t) => t.label || 'Other topics'))]
  };
}
export const lockedText = (need) => (need >= FULL ? 'This opens when your course fee is fully paid.' : `This opens when ${need}% of your course fee is paid.`);

// ---- which courses belong to a student ----
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const left = (st) => /dropped|discontinued|refund/i.test(st?.statusGroup || '');
// "CPC, CPMA" counts for both; every spelling of one course is the same course; CPC is never "CPC Fast Track".
// A note in brackets is not another course: "CCS (Exp in IPDRG)" is CCS. The batch counts too: a student
// sitting in "CCS 10:00AM" gets CCS (not for AMCT, whose batch names do not say the level).
const plain = (c) => (/fast\s*track/i.test(c) ? c : c.replace(/\([^)]*\)/g, ' ').trim());
const studentKeys = (st) => {
  const course = String(st?.course || '');
  const own = [course, ...course.split(/[,+&;]/)].flatMap((c) => [c, plain(c)]).filter(Boolean).flatMap((c) => courseSyllabusKeys(c));
  const batch = st?.batchName ? courseSyllabusKeys(st.batchName).filter((k) => !k.startsWith('amct')) : [];
  return new Set([...own, ...batch]);
};
// Published courses with the portal courses they are for: those chosen by the training team, else the
// course's own name and code, and the package name when the package is named after a portal course
// (package "CCS" → everything in it is for CCS students) or the course itself is not a portal course.
async function courseIndex() {
  const [courses, packs, rates] = await Promise.all([
    SyllabusCourse.find({ published: true, ...LIVE }).select('name code packageId forCourses').lean(),
    CoursePackage.find({}).select('name').lean(), CourseFeeRate.find({}).select('code name').lean()
  ]);
  const packOf = new Map(packs.map((p) => [String(p._id), p.name]));
  const portal = new Set(rates.flatMap((r) => [keyOf(r.code), keyOf(r.name)]));
  return courses.map((c) => ({ ...c, packageName: packOf.get(String(c.packageId)) || '', keys: courseNames(c, packOf.get(String(c.packageId)), portal).map(keyOf).filter(Boolean) }));
}
function courseNames(c, packageName, portal) {
  if (c.forCourses?.length) return c.forCourses;
  const own = [c.name, c.code].filter(Boolean);
  if (!packageName) return own;
  return portal.has(keyOf(packageName)) || !own.some((n) => portal.has(keyOf(n))) ? [...own, packageName] : own;
}
// For the training team: whose students get this course by themselves
export async function givenTo(course) {
  const [pack, rates] = await Promise.all([course.packageId ? CoursePackage.findById(course.packageId).select('name').lean() : null, CourseFeeRate.find({}).select('code name').lean()]);
  return [...new Set(courseNames(course, pack?.name, new Set(rates.flatMap((r) => [keyOf(r.code), keyOf(r.name)]))))];
}
const matching = (index) => {
  const kept = new Map();
  return (st) => {
    const k = `${st?.course || ''}|${st?.batchName || ''}`;
    if (!kept.has(k)) { const mine = studentKeys(st); kept.set(k, index.filter((c) => c.keys.some((x) => mine.has(x)))); }
    return kept.get(k);
  };
};

// For the training team: how many students the course is for, and why some do not see it open
export async function audienceOf(course, rule) {
  const names = (await givenTo(course)).map(keyOf).filter(Boolean);
  const isFor = matching([{ keys: names }]);
  const students = (await Student.find({ studentId: { $nin: [null, ''] } }).select(FEE_FIELDS).lean()).filter((st) => !left(st) && isFor(st).length);
  const n = { students: students.length, open: 0, less: 0, noFee: 0 };
  students.forEach((st) => {
    if (reached(paidPct(st), rule.min)) n.open += 1;
    else if (!(Number(st.courseFee) > 0)) n.noFee += 1; // no course fee entered: the % paid cannot be worked out
    else n.less += 1;
  });
  return n;
}

// ---- giving and taking back ----
async function run(students, index, rowFilter = {}) {
  if (!index.length) return;
  const ids = index.map((c) => c._id);
  const [rules, rows] = await Promise.all([rulesFor(ids), StudentCourse.find({ courseId: { $in: ids }, ...rowFilter }).select('courseId studentId active auto autoOff').lean()]);
  const key = (c, s) => `${c}|${s}`;
  const rowOf = new Map(rows.map((r) => [key(r.courseId, r.studentId), r]));
  const coursesOf = matching(index);
  const due = new Set();
  const now = new Date();
  const ops = [];
  for (const st of students) {
    if (!st.studentId || left(st)) continue;
    for (const c of coursesOf(st)) {
      if (!reached(paidPct(st), rules.get(String(c._id)).min)) continue;
      const k = key(c._id, st.studentId);
      if (due.has(k)) continue;
      due.add(k);
      const row = rowOf.get(k);
      const base = { courseId: c._id, studentId: st.studentId };
      if (!row) ops.push({ updateOne: { filter: base, update: { $setOnInsert: { ...base, active: true, suspended: false, startsOn: '', expiresOn: '', auto: true, autoOff: false, assignedBy: FEE_RULE, assignedAt: now } }, upsert: true } });
      // Only what the rule itself took back. One that staff revoked stays revoked.
      else if (!row.active && row.autoOff) ops.push({ updateOne: { filter: { ...base, active: false, autoOff: true }, update: { $set: { active: true, autoOff: false, assignedAt: now, removedBy: '', removedAt: null } } } });
    }
  }
  rows.filter((r) => r.auto && r.active && !due.has(key(r.courseId, r.studentId))).forEach((r) => ops.push({
    updateOne: { filter: { courseId: r.courseId, studentId: r.studentId, auto: true, active: true }, update: { $set: { active: false, autoOff: true, removedBy: FEE_RULE, removedAt: now } } }
  }));
  // Two servers at the same moment: the unique index keeps one record
  for (let i = 0; i < ops.length; i += 1000) await StudentCourse.bulkWrite(ops.slice(i, i + 1000), { ordered: false }).catch((e) => { if (e.code !== 11000) throw e; });
}
// One student, now. → the published courses that are theirs
export const syncStudent = (st) => outsideFranchise(async () => {
  const index = await courseIndex();
  await run([st], index, { studentId: st.studentId });
  return left(st) ? [] : matching(index)(st);
});
let lastAll = 0;
let running = null;
// Everyone. Runs by itself every 10 minutes, and before the staff open a list (at most once a minute)
export function syncAll({ force = false } = {}) {
  if (running) return force ? running.then(() => syncAll({ force })) : running;
  if (!force && Date.now() - lastAll < 60000) return Promise.resolve();
  running = outsideFranchise(async () => { await run(await feePaidStudents(), await courseIndex()); lastAll = Date.now(); }).finally(() => { running = null; });
  return running;
}
export const syncSafely = (opts) => syncAll(opts).catch((e) => console.warn('[fee access]', e.message));
export function startFeeAccessWorker(ready = () => true) {
  const go = () => { if (ready()) syncSafely(); };
  setTimeout(go, 40 * 1000).unref?.();
  setInterval(go, 10 * 60 * 1000).unref?.();
}

// After a payment: gives the courses, and says which folders opened → [{ course, folders: [label] }]
export async function foldersOpenedByFee(before, after) {
  const from = left(before) ? 0 : paidPct(before), to = paidPct(after);
  await syncStudent(after);
  if (to <= from) return [];
  const rows = await StudentCourse.find({ studentId: after.studentId, active: true }).lean();
  const courses = await SyllabusCourse.find({ _id: { $in: rows.map((r) => r.courseId) }, published: true, ...LIVE }).select('name').lean();
  const rules = await rulesFor(courses.map((c) => c._id));
  return courses.map((c) => {
    const rule = rules.get(String(c._id));
    const fresh = (need) => reached(to, need) && !reached(from, need);
    if (!rule.on) return { course: c.name, folders: fresh(FULL) ? ['the whole course'] : [] };
    return { course: c.name, folders: [...new Set([...rule.topics.values()].filter((t) => fresh(t.need)).map((t) => t.label || 'Other topics'))] };
  }).filter((x) => x.folders.length);
}
