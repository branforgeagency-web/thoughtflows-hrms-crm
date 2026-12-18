// Deletes Jan–Oct 2026 admitted students for Dilsukhnagar ("Dilsukhnagar (Hyderabad)")
// and TVM (TFV* records saved under "Hopes (CBE)").
//
//   node scripts/delete-tvm-dsnr-jan-oct-2026.js           → dry run, changes nothing
//   node scripts/delete-tvm-dsnr-jan-oct-2026.js --apply   → backs up, deletes, and cleans up linked records
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import Student from '../src/models/Student.js';
import StudentLead from '../src/models/StudentLead.js';
import PlacementRecord from '../src/models/PlacementRecord.js';
import User from '../src/models/User.js';

const APPLY = process.argv.includes('--apply');
const here = path.dirname(fileURLToPath(import.meta.url));
const backupFile = path.join(here, 'backup-tvm-dsnr-jan-oct-2026.json');

// Jan 1 00:00 IST to Oct 31 23:59:59.999 IST (2026)
const START_UTC = new Date('2025-12-31T18:30:00.000Z');
const END_UTC = new Date('2026-10-31T18:30:00.000Z');

const exactNameRx = (v) => new RegExp(`^${String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

const ok = await connectDB();
if (!ok) process.exit(1);

// Fetch candidates matching Dilsukhnagar branch or TVM under Hopes (CBE)
const candidates = await Student.find({
  $or: [
    { branch: /dilsukh|\bdsnr\b/i },
    { branch: /^Hopes \(CBE\)$/i, studentId: /^TFV/i }
  ]
}).lean();

const targets = candidates.filter((s) => {
  const dt = s.registeredAt || s.admissionDate || s.createdAt;
  return dt && dt >= START_UTC && dt < END_UTC;
});

const byGroup = {};
for (const s of targets) {
  const dt = s.registeredAt || s.admissionDate || s.createdAt;
  const month = new Date(new Date(dt).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
  const key = `${s.branch} | ${month}`;
  byGroup[key] = (byGroup[key] || 0) + 1;
}

console.log(`Matched ${targets.length} admitted student(s) for Jan–Oct 2026:`);
for (const [k, count] of Object.entries(byGroup).sort()) {
  console.log(`  ${k}: ${count}`);
}

const studentIds = targets.map((s) => s.studentId).filter(Boolean);
const leadObjectIds = targets
  .map((s) => s.leadId)
  .filter((id) => id && mongoose.isValidObjectId(id));

const leadFilter = [];
if (studentIds.length) leadFilter.push({ admittedStudentId: { $in: studentIds } });
if (leadObjectIds.length) leadFilter.push({ _id: { $in: leadObjectIds } });

const linkedLeads = leadFilter.length ? await StudentLead.find({ $or: leadFilter }).lean() : [];
const linkedPlacements = studentIds.length
  ? await PlacementRecord.find({ $or: [{ studentId: { $in: studentIds } }, { tfId: { $in: studentIds } }] }).lean()
  : [];

console.log(`Linked leads to detach/mark removed: ${linkedLeads.length}`);
console.log(`Linked placement records to delete: ${linkedPlacements.length}`);

if (!APPLY) {
  console.log('\nDry run — nothing changed. Run again with --apply to back up and delete.');
  await mongoose.disconnect();
  process.exit(0);
}

const backup = {
  at: new Date().toISOString(),
  count: targets.length,
  students: targets,
  linkedLeads,
  linkedPlacements
};
fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
console.log(`\nBackup saved to ${backupFile}`);

const targetObjectIds = targets.map((s) => s._id);
const delRes = await Student.deleteMany({ _id: { $in: targetObjectIds } });
console.log(`Deleted ${delRes.deletedCount} Student record(s).`);

if (leadFilter.length) {
  const stageRes = await StudentLead.updateMany(
    { $or: leadFilter, stage: 'admitted' },
    { $set: { stage: 'fee_followup', status: 'in_progress' }, $unset: { admittedStudentId: 1 } }
  );
  const unsetRes = await StudentLead.updateMany(
    { $or: leadFilter },
    { $unset: { admittedStudentId: 1 }, $set: { admissionRemovedAt: new Date() } }
  );
  console.log(`Updated leads: ${stageRes.modifiedCount} reverted to fee_followup, ${unsetRes.modifiedCount} marked admissionRemovedAt.`);
}

if (studentIds.length) {
  const placeRes = await PlacementRecord.deleteMany({
    $or: [{ studentId: { $in: studentIds } }, { tfId: { $in: studentIds } }]
  });
  console.log(`Deleted ${placeRes.deletedCount} PlacementRecord(s).`);
}

const uniqueEmails = [...new Set(targets.map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean))];
let deactivatedUsers = 0;
for (const email of uniqueEmails) {
  const stillStudent = await Student.exists({ email: exactNameRx(email) });
  if (!stillStudent) {
    const uRes = await User.updateMany(
      { email: exactNameRx(email), createdFrom: 'admitted_student' },
      { $set: { status: 'Inactive' } }
    );
    deactivatedUsers += uRes.modifiedCount || 0;
  }
}
console.log(`Deactivated ${deactivatedUsers} student portal User account(s).`);

await mongoose.disconnect();
console.log('Done.');
process.exit(0);
