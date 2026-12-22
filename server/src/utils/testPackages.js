import mongoose from 'mongoose';
import TestPackage from '../models/TestPackage.js';
import TestSeries from '../models/TestSeries.js';
import TrainerAssessment from '../models/TrainerAssessment.js';

// ---------------------------------------------------------------------------
// Test Packages are the only way a student gets a Test Series test: the student is
// enrolled in a Published (stored as 'Active') package, and the package holds the test.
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

// Is this student enrolled in a published package that has this test?
export async function studentHasPackageTest(studentId, test) {
  if (!studentId) return false;
  return Boolean(await TestPackage.exists({ status: 'Active', 'students.studentId': String(studentId), ...holdsTest(test) }));
}

// studentIds enrolled in a published package that has this test
export async function packageStudentIdsForTest(test) {
  const pkgs = await TestPackage.find({ status: 'Active', ...holdsTest(test) }).select('students.studentId').lean();
  return new Set(pkgs.flatMap((p) => (p.students || []).map((s) => String(s.studentId || ''))).filter(Boolean));
}

// A student's published packages, and the tests in them that are ready to take
// (active, with questions, in a published course). select = fields of the tests.
export async function studentPackageTests(studentId, select) {
  const packages = studentId
    ? await TestPackage.find({ status: 'Active', 'students.studentId': String(studentId) }).select('-students').sort({ sortOrder: 1, createdAt: -1 }).lean()
    : [];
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
  return { packages, tests: tests.filter((t) => seriesById[t.seriesId]), seriesById };
}
