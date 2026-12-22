// READ ONLY. Run in the server folder:  node scratch/check-hr-names.mjs
// Shows, for each HR in the branch files, which HR name the portal has on those students.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { courseFamily, sameName, last10 } from '../src/utils/misSheetMatch.js';
import { parseCsv } from './check-admitted-vs-sheets.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, '../.env') });
const dir = path.join(here, '../../Claude outputs/Admitted_Students_Upload_2026');
const ist = (v) => (v ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(v)) : '');
await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
const db = mongoose.connection;
const students = await db.collection('students').find({}, { projection: { studentId: 1, name: 1, phone: 1, whatsappNumber: 1, course: 1, hrName: 1, branch: 1, registeredAt: 1, createdAt: 1 } }).toArray();
const users = await db.collection('users').find({ role: { $not: /student|scholar/i } }, { projection: { name: 1, role: 1, branch: 1, status: 1, department: 1 } }).toArray();
await mongoose.disconnect();
const today = ist(new Date());
const byPhone = new Map();
students.forEach((s) => new Set([s.phone, s.whatsappNumber].map(last10).filter(Boolean)).forEach((p) => { if (!byPhone.has(p)) byPhone.set(p, []); byPhone.get(p).push(s); }));
const tally = new Map();
fs.readdirSync(dir).filter((f) => /_students\.csv$/i.test(f)).forEach((f) => parseCsv(fs.readFileSync(path.join(dir, f), 'utf8')).slice(1).filter((r) => r[2]).forEach((r) => {
  const hit = (byPhone.get(last10(r[3])) || []).find((s) => sameName(s.name, r[2]) && courseFamily(s.course) === courseFamily(r[4]));
  const k = `${f.split('_')[0]} | ${r[5] || '(blank)'}`;
  if (!tally.has(k)) tally.set(k, {});
  const v = hit ? `${hit.hrName || '(blank)'}` : '(not in portal)';
  tally.get(k)[v] = (tally.get(k)[v] || 0) + 1;
}));
console.log('\n===== SHEET BRANCH | HR  ->  HR name in portal (count) =====');
[...tally].sort().forEach(([k, v]) => console.log(k.padEnd(34), Object.entries(v).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}: ${c}`).join(', ')));
console.log('\n===== STAFF LOGINS WITH A SHARED FIRST NAME =====');
const first = (n) => String(n || '').trim().split(/[\s.]+/)[0].toLowerCase();
const groups = {}; users.forEach((u) => { (groups[first(u.name)] ||= []).push(u); });
Object.values(groups).filter((g) => g.length > 1 || /^(gayathri|vishnupriya|priyanka|deepthi|divya|dhivya|julie|reshma|rahul)$/.test(first(g[0].name))).forEach((g) => g.forEach((u) => console.log(`${u.name} | ${u.role} | ${u.branch || '-'} | ${u.status || '-'}`)));
console.log('\n===== COUNTED AS TODAY (', today, ') BY HR =====');
const t = {}; students.filter((s) => ist(s.registeredAt || s.createdAt) === today).forEach((s) => { t[s.hrName] = (t[s.hrName] || 0) + 1; });
console.log(t);
