// Clears the "Duplicate record" block for ONE mobile number whose admitted
// student was deleted before the delete started marking the old lead.
//   node scripts/clear-deleted-admission-duplicate.js 9550641648         → shows what matches (changes nothing)
//   node scripts/clear-deleted-admission-duplicate.js 9550641648 --fix   → marks the leftover lead(s)
// Only acts when NO admitted Student has this number any more. The lead itself
// is kept (with its history); it just stops counting as a duplicate.
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import Student from '../src/models/Student.js';
import StudentLead from '../src/models/StudentLead.js';

const digits = String(process.argv[2] || '').replace(/\D/g, '').slice(-10);
const fix = process.argv.includes('--fix');
if (digits.length !== 10) { console.log('Give a 10-digit mobile number'); process.exit(1); }

await connectDB();
const rx = new RegExp(`${digits.split('').join('\\D*')}\\D*$`);
const byPhone = { $or: ['phone', 'whatsappNumber', 'alternatePhone', 'additionalNumber'].map((f) => ({ [f]: rx })) };
const d = (v) => (v ? new Date(v).toISOString().slice(0, 16).replace('T', ' ') : '-');

const students = await Student.find(byPhone).select('studentId name phone course hrName branch createdAt').lean();
const leads = await StudentLead.find(byPhone).select('fullName phone stage course counselorAssigned allocatedTo branch admittedStudentId admissionRemovedAt createdAt').lean();

console.log(`\nAdmitted students with ${digits}: ${students.length}`);
students.forEach((s) => console.log(`   ${s.studentId}  ${s.name}  ${s.course}  HR ${s.hrName || '-'}  ${s.branch || ''}  created ${d(s.createdAt)}`));
console.log(`Leads with ${digits}: ${leads.length}`);
leads.forEach((l) => console.log(`   ${l._id}  ${l.fullName}  stage ${l.stage}  HR ${l.counselorAssigned || l.allocatedTo || '-'}  ${l.branch || ''}  created ${d(l.createdAt)}${l.admissionRemovedAt ? '  [already cleared]' : ''}`));

if (students.length) {
  console.log('\nAn admitted student still has this number — that record is the duplicate. Delete or edit it in Admitted Students; nothing changed here.');
} else if (!fix) {
  console.log('\nNo admitted student has this number. Run again with --fix to stop the lead(s) above counting as a duplicate.');
} else {
  const r = await StudentLead.updateMany({ $and: [byPhone, { admissionRemovedAt: null }] }, { $set: { admissionRemovedAt: new Date() } });
  console.log(`\n✓ Cleared ${r.modifiedCount} lead(s). ${digits} can now be added / admitted again.`);
}
await mongoose.disconnect();
