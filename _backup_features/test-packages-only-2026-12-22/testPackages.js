import TestPackage from '../models/TestPackage.js';

// Series a student gets through Active Test Packages, remembered per student
// object for the request (seriesForStudent checks it).
const pkgSeriesOf = new WeakMap();

export async function loadStudentPackageSeries(st) {
  if (!st || typeof st !== 'object') return new Set();
  if (pkgSeriesOf.has(st)) return pkgSeriesOf.get(st);
  const sid = String(st.studentId || '');
  const set = new Set();
  if (sid) {
    const pkgs = await TestPackage.find({ status: 'Active', 'students.studentId': sid }).select('seriesIds').lean();
    pkgs.forEach((p) => (p.seriesIds || []).forEach((id) => set.add(String(id))));
  }
  pkgSeriesOf.set(st, set);
  return set;
}

export function hasPackageSeries(st, seriesId) {
  if (!st || typeof st !== 'object') return false;
  return Boolean(pkgSeriesOf.get(st)?.has(String(seriesId)));
}

// studentIds that have this series through an Active package
export async function packageStudentIdsForSeries(seriesId) {
  const pkgs = await TestPackage.find({ status: 'Active', seriesIds: String(seriesId) }).select('students.studentId').lean();
  const set = new Set();
  pkgs.forEach((p) => (p.students || []).forEach((s) => s.studentId && set.add(String(s.studentId))));
  return set;
}
