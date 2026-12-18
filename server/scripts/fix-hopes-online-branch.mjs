// Moves online students wrongly stored under Hopes to the branch of their HR
// (or to "Online" when the HR has no branch). DRY RUN by default.
//   node scripts/fix-hopes-online-branch.mjs            -> backup + list, nothing changed
//   node scripts/fix-hopes-online-branch.mjs --apply    -> applies the same changes
import fs from 'fs';
import mongoose from 'mongoose';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';

const APPLY = process.argv.includes('--apply');
const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/thoughtflows_db';
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = (s) => new RegExp(`^\\s*${esc(s).replace(/\s+/g, '\\s+')}\\s*$`, 'i');

await mongoose.connect(uri);

const students = await Student.find({ branch: /hopes/i, mode: /online/i }).lean();
const stamp = new Date().toISOString().slice(0, 10);
const backupPath = `scripts/backup-hopes-online-${stamp}.json`;
fs.writeFileSync(backupPath, JSON.stringify(students, null, 2));

const hrBranchCache = new Map();
async function hrBranch(hrName) {
  const key = String(hrName || '').trim().toLowerCase();
  if (!key) return '';
  if (!hrBranchCache.has(key)) {
    const u = await User.findOne({ name: exact(hrName), status: { $nin: ['Inactive', 'Relieved'] }, branch: { $nin: [null, ''] } }).select('branch').lean();
    hrBranchCache.set(key, u?.branch ? u.branch.replace(/\s*(branch|\(.*\)|hq)\b/gi, '').trim() : '');
  }
  return hrBranchCache.get(key);
}

const plan = [];
for (const s of students) {
  const target = (await hrBranch(s.hrName)) || 'Online';
  plan.push({ _id: s._id, studentId: s.studentId, name: s.name, hrName: s.hrName, from: s.branch, to: target });
}

const counts = {};
plan.forEach((p) => { counts[p.to] = (counts[p.to] || 0) + 1; });
console.log(`Found ${students.length} students (branch Hopes, mode Online). Backup: ${backupPath}`);
console.log('Would move to:', counts);

if (!APPLY) {
  console.log('Dry run only. Re-run with --apply to change them.');
} else {
  let changed = 0;
  for (const p of plan) {
    const r = await Student.updateOne(
      { _id: p._id },
      { $set: { branch: p.to, leadBranch: p.to, location: p.to } }
    );
    changed += r.modifiedCount || 0;
  }
  console.log(`Updated ${changed} students.`);
}

await mongoose.disconnect();
