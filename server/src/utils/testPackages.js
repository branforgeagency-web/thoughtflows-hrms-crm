import mongoose from 'mongoose';
import TestPackage from '../models/TestPackage.js';
import TestSeries from '../models/TestSeries.js';
import TrainerAssessment from '../models/TrainerAssessment.js';
import Student from '../models/Student.js';

// ---------------------------------------------------------------------------
// Test Packages are the only way a student gets a Test Series test: the student is
// enrolled in a Published (stored as 'Active') package, or gets it by the fee paid, and
// the package holds the test.
// Packages made before single tests could be picked have no testIds: they hold every
// test of their courses (seriesIds).
// ---------------------------------------------------------------------------
const idOf = (x) => String(x?._id || x || '');

export const packageHasTest = (pkg, test) => (Array.isArray(pkg?.testIds)
  ? pkg.testIds.includes(idOf(test))
  : (pkg?.seriesIds || []).includes(String(test?.seriesId || '')));

const holdsTest = (test) => ({
  $or: [{ testIds: idOf(test) }, { testIds: { $exists: false }, seriesIds: String(test.seriesId || '') }]
});

// The package's titles; an older package is one title with all its tests
export const packageSections = (pkg) => (pkg?.sections?.length ? pkg.sections : [{ title: pkg?.name || '', testIds: pkg?.testIds, partPaid: false }]);

// ---- access by fees ----
export const FEE_FIELDS = 'studentId course batchName courseFee paidAmount feeStatus statusGroup';
// Part of the course fee paid, in % (no course fee entered: only "Fully Paid" counts)
export function paidPct(st) {
  const fee = Number(st?.courseFee) || 0;
  if (fee > 0) return Math.max(0, Math.min(100, ((Number(st.paidAmount) || 0) / fee) * 100));
  return /^fully paid$/i.test(String(st?.feeStatus || '').trim()) ? 100 : 0;
}
// The course as written on the student, ignoring case and spacing. A student with two courses
// in one field ("CPC, CPMA") counts for each. "CPC" never means "CPC Fast Track" or "CPCO".
const tidy = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const inCourses = (st, courses) => {
  const mine = new Set([st?.course, ...String(st?.course || '').split(/[,+&;]/)].map(tidy).filter(Boolean));
  return (courses || []).some((c) => mine.has(tidy(c)));
};

const NONE = { level: '', source: '' };
// → (student) => { level: 'full' | 'limited' | '', source: 'manual' | 'fee' | '' }
export function packageRule(pkg) {
  const manual = new Set((pkg.students || []).map((s) => String(s.studentId || '')));
  const out = new Set((pkg.excluded || []).map(String));
  const rule = pkg.feeRule?.on ? pkg.feeRule : null;
  const hasPart = (pkg.sections || []).some((x) => x.partPaid);
  return (st) => {
    const id = String(st?.studentId || '');
    if (!id) return NONE;
    if (manual.has(id)) return { level: 'full', source: 'manual' };
    if (!rule || out.has(id) || /dropped|discontinued|refund/i.test(st.statusGroup || '') || !inCourses(st, rule.courses)) return NONE;
    const pct = paidPct(st);
    if (pct >= 100) return { level: 'full', source: 'fee' };
    return hasPart && pct > 0 && pct >= (rule.partPct ?? 50) ? { level: 'limited', source: 'fee' } : NONE;
  };
}
const holdsAt = (pkg, level, test) => (level === 'full' ? packageHasTest(pkg, test)
  : level === 'limited' && (pkg.sections || []).some((x) => x.partPaid && x.testIds.includes(idOf(test))));

// Students who have paid something: the only ones a fee rule can match
export const feePaidStudents = () => Student.find({ studentId: { $nin: [null, ''] }, $or: [{ paidAmount: { $gt: 0 } }, { feeStatus: 'Fully Paid' }] }).select(FEE_FIELDS).lean();

// May this student take the test through one of their published packages? st = the student record
export async function studentHasPackageTest(st, test) {
  if (!st?.studentId) return false;
  if (await TestPackage.exists({ status: 'Active', 'students.studentId': String(st.studentId), ...holdsTest(test) })) return true;
  const byFee = await TestPackage.find({ status: 'Active', 'feeRule.on': true, ...holdsTest(test) }).select('-students').lean();
  return byFee.some((p) => holdsAt(p, packageRule(p)(st).level, test));
}

// studentIds who have this test through a published package
export async function packageStudentIdsForTest(test) {
  const pkgs = await TestPackage.find({ status: 'Active', ...holdsTest(test) }).lean();
  const ids = new Set(pkgs.flatMap((p) => (p.students || []).map((s) => String(s.studentId || ''))).filter(Boolean));
  const byFee = pkgs.filter((p) => p.feeRule?.on);
  if (byFee.length) {
    const rules = byFee.map((p) => [p, packageRule(p)]);
    for (const st of await feePaidStudents()) if (rules.some(([p, rule]) => holdsAt(p, rule(st).level, test))) ids.add(String(st.studentId));
  }
  return ids;
}

// A student's published packages, and the tests in them that are ready to take
// (active, with questions, in a published course). select = fields of the tests.
// Each package comes with titles: [{ title, tests: [ids], locked }]. The tests of a locked
// title (opens after full payment) are not in `tests`.
export async function studentPackageTests(st, select) {
  const sid = String(st?.studentId || '');
  const [enrolled, byFee] = sid ? await Promise.all([
    TestPackage.find({ status: 'Active', 'students.studentId': sid }).select('-students').lean(),
    TestPackage.find({ status: 'Active', 'feeRule.on': true, 'students.studentId': { $ne: sid } }).select('-students').lean()
  ]) : [[], []];
  const packages = [...enrolled.map((p) => ({ ...p, level: 'full' })), ...byFee.map((p) => ({ ...p, level: packageRule(p)(st).level }))]
    .filter((p) => p.level)
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  if (!packages.length) return { packages, tests: [], seriesById: {} };
  const testIds = [...new Set(packages.flatMap((p) => p.testIds || []))].filter((x) => mongoose.isValidObjectId(x));
  const allOf = [...new Set(packages.filter((p) => !Array.isArray(p.testIds)).flatMap((p) => p.seriesIds || []))];
  const [tests, series] = await Promise.all([
    TrainerAssessment.find({
      $or: [{ _id: { $in: testIds } }, { seriesId: { $in: allOf } }],
      mode: 'online', status: { $ne: 'Inactive' }, 'questions.0': { $exists: true }
    }).select(`${select} seriesId seriesOrder createdAt`).sort({ seriesOrder: 1, createdAt: 1 }).lean(),
    TestSeries.find({ status: 'Published' }).select('name').lean()
  ]);
  const seriesById = Object.fromEntries(series.map((s) => [idOf(s), s]));
  const ready = tests.filter((t) => seriesById[t.seriesId]);
  for (const p of packages) {
    p.titles = packageSections(p).map((x) => ({
      title: x.title, locked: p.level === 'limited' && !x.partPaid,
      tests: ready.filter((t) => (Array.isArray(x.testIds) ? x.testIds.includes(idOf(t)) : packageHasTest(p, t))).map(idOf)
    })).filter((x) => x.tests.length);
  }
  return { packages, tests: ready.filter((t) => packages.some((p) => holdsAt(p, p.level, t))), seriesById };
}

// After a payment / fee change: the packages that opened (or opened further) for this student
export async function packagesOpenedByFee(before, after) {
  const rank = { '': 0, limited: 1, full: 2 };
  const pkgs = await TestPackage.find({ status: 'Active', 'feeRule.on': true, 'students.studentId': { $ne: String(after.studentId) } }).select('-students').lean();
  return pkgs.map((p) => ({ name: p.name, from: packageRule(p)(before).level, to: packageRule(p)(after).level })).filter((x) => rank[x.to] > rank[x.from]);
}
