// Reassigns non-Hopes (non-TFH*) students that were wrongly stamped with "Hopes"
// in branch / leadBranch / location to their real branch (from Student ID prefix,
// HR's branch, or Online).
//
//   node scripts/fix-hopes-misassigned-students.js           → dry run, changes nothing
//   node scripts/fix-hopes-misassigned-students.js --apply   → backs up and updates DB
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../.env') });
import { connectDB } from '../src/config/db.js';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';
import TeamMember from '../src/models/TeamMember.js';

const APPLY = process.argv.includes('--apply');
const backupFile = path.join(here, 'backup-hopes-misassigned-students.json');

const ID_BRANCH_MAP = {
  S: 'Saravanampatti (CBE)',
  G: 'Gandhipuram (CBE)',
  C: 'Trichy (Tamil Nadu)',
  V: 'Trivandrum (Kerala)',
  K: 'Kochi (Kerala)',
  D: 'Ameerpet (Hyderabad)',
  R: 'Dilsukhnagar (Hyderabad)',
  T: 'Tirupati (Andhra)',
  Z: 'Vizag (Visakhapatnam)',
  M: 'Salem (Tamil Nadu)',
  P: 'Pune (Maharashtra)',
  L: 'Kollapur (Maharashtra)',
  N: 'Theni (Tamil Nadu)',
  A: 'Ameerpet (Hyderabad)',
  O: 'Online'
};

const ok = await connectDB();
if (!ok) process.exit(1);

// Build HR name -> branch lookup from active Users & TeamMembers
const [users, team] = await Promise.all([
  User.find({ branch: { $nin: [null, ''] }, role: { $not: /student|scholar/i } }).select('name branch').lean(),
  TeamMember.find({ branchName: { $nin: [null, ''] } }).select('name branchName').lean()
]);
const hrBranchMap = new Map();
for (const u of [...users, ...team]) {
  const name = String(u.name || '').trim().toLowerCase();
  const br = String(u.branch || u.branchName || '').trim();
  if (name && br && !/hopes/i.test(br)) hrBranchMap.set(name, br);
}

const candidates = await Student.find({
  $or: [{ branch: /hopes/i }, { leadBranch: /hopes/i }, { location: /hopes/i }]
}).lean();

// Keep TFH* students untouched; also keep students whose HR is actually a Hopes HR
const hopesStaffNames = new Set(
  [...users, ...team]
    .filter((u) => /hopes/i.test(u.branch || u.branchName || ''))
    .map((u) => String(u.name || '').trim().toLowerCase())
);

const targets = candidates.filter((s) => {
  const id = String(s.studentId || '').trim().toUpperCase();
  if (/^TFH/.test(id)) return false;
  const hr = String(s.hrName || '').trim().toLowerCase();
  if (hr && hopesStaffNames.has(hr)) return false;
  return true;
});

function resolveBranch(s) {
  const id = String(s.studentId || '').trim().toUpperCase();
  const m = id.match(/^TF([A-Z])/);
  if (m && ID_BRANCH_MAP[m[1]]) return ID_BRANCH_MAP[m[1]];
  const hr = String(s.hrName || '').trim().toLowerCase();
  if (hr && hrBranchMap.has(hr)) return hrBranchMap.get(hr);
  if (/online/i.test(String(s.mode || ''))) return 'Online';
  return '';
}

const summary = {};
const ops = [];
for (const s of targets) {
  const newBranch = resolveBranch(s);
  const key = `${(s.studentId || '').slice(0, 3) || 'NO_ID'} -> ${newBranch || '(blank)'}`;
  summary[key] = (summary[key] || 0) + 1;

  const setFields = {};
  if (/hopes/i.test(s.branch || '')) setFields.branch = newBranch;
  if (/hopes/i.test(s.leadBranch || '')) setFields.leadBranch = newBranch;
  if (/hopes/i.test(s.location || '')) setFields.location = newBranch;
  if (Object.keys(setFields).length) {
    ops.push({ updateOne: { filter: { _id: s._id }, update: { $set: setFields } } });
  }
}

console.log(`Candidates with Hopes in branch/leadBranch/location: ${candidates.length}`);
console.log(`Targets to reassign (non-TFH, non-Hopes HR): ${targets.length}`);
console.log('Reassignment breakdown:', summary);

if (!APPLY) {
  console.log('\nDry run complete. Re-run with --apply to write backup and update MongoDB.');
  process.exit(0);
}

fs.writeFileSync(backupFile, JSON.stringify(targets, null, 2));
console.log(`Backed up ${targets.length} records to ${backupFile}`);

if (ops.length) {
  const res = await Student.bulkWrite(ops, { ordered: false });
  console.log(`Updated ${res.modifiedCount} student records.`);
}

const remaining = await Student.countDocuments({
  $or: [{ branch: /hopes/i }, { leadBranch: /hopes/i }, { location: /hopes/i }]
});
console.log(`Remaining students with Hopes in branch/leadBranch/location: ${remaining}`);
process.exit(0);
