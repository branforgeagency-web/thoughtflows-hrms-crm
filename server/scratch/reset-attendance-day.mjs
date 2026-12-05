// Remove one staff member's attendance (login / logout) for one day — for a day
// they did not really work, e.g. someone else signed in with their account.
//
//   node scratch/reset-attendance-day.mjs "Kota Poojitha" 2026-12-05          ← shows what would change
//   node scratch/reset-attendance-day.mjs "Kota Poojitha" 2026-12-05 --apply  ← removes it
//
// Before removing, the record is saved to scratch/attendance-backups/ so it can be restored.
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
dotenv.config();

const [name, day, flag] = process.argv.slice(2);
if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(day || '')) {
  console.log('Usage: node scratch/reset-attendance-day.mjs "<Employee name>" YYYY-MM-DD [--apply]');
  process.exit(1);
}
const apply = flag === '--apply';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nameRx = new RegExp(`^\\s*${esc(name.trim()).replace(/\s+/g, '\\s+')}\\s*$`, 'i');
const fmt = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—');

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
const db = mongoose.connection.db;
const user = await db.collection('users').findOne({ name: nameRx }, { projection: { name: 1, email: 1, role: 1, branch: 1 } });
const or = [{ employeeName: nameRx }];
if (user?.email) or.push({ userEmail: String(user.email).toLowerCase() });
const rows = await db.collection('attendances').find({ date: day, $or: or }).toArray();

console.log(`Staff: ${user ? `${user.name} · ${user.role || ''} · ${user.branch || ''} · ${user.email || ''}` : `(no login account named "${name}")`}`);
if (!rows.length) {
  console.log(`No attendance record for ${name} on ${day} — nothing to change.`);
  await mongoose.disconnect();
  process.exit(0);
}
for (const r of rows) {
  console.log(`\nRecord ${r._id}  (${r.employeeName} · ${r.branchName} · ${r.date})`);
  console.log(`  Login:  ${fmt(r.loginTime || r.workStartTime)}  ${r.checkIn ? `(check-in ${r.checkIn})` : ''}  via ${r.startSource || '—'}  ${r.loginAddress || ''}`);
  console.log(`  Logout: ${fmt(r.logoutTime || r.workEndTime)}  ${r.checkOut ? `(check-out ${r.checkOut})` : ''}  via ${r.endSource || '—'}  ${r.logoutAddress || ''}`);
  console.log(`  Status: ${r.status} · session ${r.sessionStatus} · ${r.workingMinutes || 0} working min · ${r.breakMinutes || 0} break min`);
}

if (!apply) {
  console.log(`\nDry run — nothing changed. If these are the wrong login/logout, run again with --apply to remove them.`);
} else {
  const dir = path.join(process.cwd(), 'scratch', 'attendance-backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name.replace(/\W+/g, '_')}_${day}_${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(rows, null, 2));
  const res = await db.collection('attendances').deleteMany({ _id: { $in: rows.map((r) => r._id) } });
  console.log(`\nRemoved ${res.deletedCount} record(s). ${name} now shows no login / logout for ${day}.`);
  console.log(`Backup saved: ${file}`);
}
await mongoose.disconnect();
