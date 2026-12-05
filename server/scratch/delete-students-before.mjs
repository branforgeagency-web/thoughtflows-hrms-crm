// Permanently delete admitted students whose admission date is BEFORE a cut-off
// (wrong / duplicate upload), doing the same clean-up as the portal's own
// "Delete student" button:
//   • the student record (incl. its fee receipts)
//   • linked enquiry: back from "admitted" to fee follow-up, link removed
//   • placement records of the student
//   • student-portal login switched to Inactive (unless the email has another admission)
//
// Admission date = registeredAt → admissionDate → record created (same rule the portal uses).
//
//   node scratch/delete-students-before.mjs 2026-11-01                         ← preview, nothing changes
//   node scratch/delete-students-before.mjs 2026-11-01 --apply --confirm=<N>    ← delete (N = count shown in preview)
//
// Everything removed / changed is first saved to scratch/student-delete-backups/<time>/.
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
dotenv.config();

const cut = process.argv[2];
const apply = process.argv.includes('--apply');
const confirmArg = (process.argv.find((a) => a.startsWith('--confirm=')) || '').split('=')[1];
if (!/^\d{4}-\d{2}-\d{2}$/.test(cut || '')) {
  console.log('Usage: node scratch/delete-students-before.mjs YYYY-MM-DD [--apply --confirm=<count>]');
  process.exit(1);
}
const cutUtc = new Date(new Date(`${cut}T00:00:00.000Z`).getTime() - 330 * 60000); // IST midnight
const istMonth = (d) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 7);
const admittedOn = (s) => {
  for (const v of [s.registeredAt, s.admissionDate, s.createdAt]) {
    const d = v ? new Date(v) : null;
    if (d && !Number.isNaN(d.getTime())) return d;
  }
  return null;
};
const tally = (list, key) => Object.entries(list.reduce((m, x) => { const k = key(x) || '(blank)'; m[k] = (m[k] || 0) + 1; return m; }, {}))
  .sort((a, b) => b[1] - a[1]);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
const db = mongoose.connection.db;
const all = await db.collection('students').find({}).toArray();
const doomed = all.filter((s) => { const d = admittedOn(s); return d && d < cutUtc; });
const kept = all.length - doomed.length;
const noDate = all.filter((s) => !admittedOn(s)).length;

console.log(`Students in the database: ${all.length}`);
console.log(`Admitted BEFORE ${cut} (to delete): ${doomed.length}`);
console.log(`Admitted on/after ${cut} (kept): ${kept}${noDate ? `  (incl. ${noDate} with no date at all — kept)` : ''}`);
console.log('\nTo delete — by admission month:');
tally(doomed, (s) => istMonth(admittedOn(s))).sort((a, b) => a[0].localeCompare(b[0])).forEach(([k, n]) => console.log(`  ${k}  ${n}`));
console.log('\nTo delete — by branch:');
tally(doomed, (s) => s.branch || s.leadBranch || s.location).slice(0, 20).forEach(([k, n]) => console.log(`  ${k}  ${n}`));
console.log('\nTo delete — by HR:');
tally(doomed, (s) => s.hrName || s.counselor || s.counselorName).slice(0, 20).forEach(([k, n]) => console.log(`  ${k}  ${n}`));
const paid = doomed.reduce((t, s) => t + (Number(s.paidAmount) || 0), 0);
console.log(`\nFees recorded on these students: ₹${paid.toLocaleString('en-IN')} (this disappears from fee reports)`);
console.log('\nSample:');
doomed.slice(0, 10).forEach((s) => console.log(`  ${s.studentId || s._id}  ${s.name || ''}  ${s.phone || ''}  ${s.course || ''}  admitted ${admittedOn(s).toISOString().slice(0, 10)}`));

// Linked records
const sids = doomed.map((s) => s.studentId).filter(Boolean);
const leadIds = doomed.map((s) => s.leadId).filter((v) => v && mongoose.isValidObjectId(v)).map((v) => new mongoose.Types.ObjectId(String(v)));
const leadQ = { $or: [...(sids.length ? [{ admittedStudentId: { $in: sids } }] : []), ...(leadIds.length ? [{ _id: { $in: leadIds } }] : [])] };
const leads = leadQ.$or.length ? await db.collection('studentleads').find(leadQ).toArray() : [];
const placeQ = sids.length ? { $or: [{ studentId: { $in: sids } }, { tfId: { $in: sids } }] } : null;
const placements = placeQ ? await db.collection('placementrecords').find(placeQ).toArray() : [];
const doomedIds = new Set(doomed.map((s) => String(s._id)));
const keptEmails = new Set(all.filter((s) => !doomedIds.has(String(s._id))).map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean));
const emails = [...new Set(doomed.map((s) => String(s.email || '').trim().toLowerCase()).filter((e) => e && !keptEmails.has(e)))];
const logins = emails.length ? await db.collection('users').find({ createdFrom: 'admitted_student', email: { $in: emails.map((e) => new RegExp(`^\\s*${esc(e)}\\s*$`, 'i')) } }).toArray() : [];
console.log(`\nLinked: ${leads.length} enquiries (set back to fee follow-up) · ${placements.length} placement records (deleted) · ${logins.length} student logins (made Inactive)`);

if (!apply) {
  console.log(`\nPreview only — nothing changed.\nTo delete these ${doomed.length} students run:\n  node scratch/delete-students-before.mjs ${cut} --apply --confirm=${doomed.length}`);
  await mongoose.disconnect();
  process.exit(0);
}
if (String(doomed.length) !== String(confirmArg)) {
  console.log(`\nStopped: --confirm=${confirmArg || '?'} does not match ${doomed.length} students to delete. Nothing changed.`);
  await mongoose.disconnect();
  process.exit(1);
}

const dir = path.join(process.cwd(), 'scratch', 'student-delete-backups', `${cut}_${Date.now()}`);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'students.json'), JSON.stringify(doomed, null, 1));
fs.writeFileSync(path.join(dir, 'leads.json'), JSON.stringify(leads, null, 1));
fs.writeFileSync(path.join(dir, 'placementrecords.json'), JSON.stringify(placements, null, 1));
fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify(logins, null, 1));
console.log(`\nBackup saved: ${dir}`);

const r1 = await db.collection('students').deleteMany({ _id: { $in: doomed.map((s) => s._id) } });
let r2 = { modifiedCount: 0 };
if (leads.length) {
  const ids = leads.map((l) => l._id);
  await db.collection('studentleads').updateMany({ _id: { $in: ids }, stage: 'admitted' }, { $set: { stage: 'fee_followup', status: 'in_progress' } });
  r2 = await db.collection('studentleads').updateMany({ _id: { $in: ids } }, { $unset: { admittedStudentId: 1 } });
}
const r3 = placements.length ? await db.collection('placementrecords').deleteMany({ _id: { $in: placements.map((p) => p._id) } }) : { deletedCount: 0 };
const r4 = logins.length ? await db.collection('users').updateMany({ _id: { $in: logins.map((u) => u._id) } }, { $set: { status: 'Inactive' } }) : { modifiedCount: 0 };
console.log(`Deleted ${r1.deletedCount} students · updated ${r2.modifiedCount} enquiries · deleted ${r3.deletedCount} placement records · ${r4.modifiedCount} student logins made Inactive.`);
await mongoose.disconnect();
