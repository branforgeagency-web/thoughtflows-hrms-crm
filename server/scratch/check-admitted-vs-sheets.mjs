// READ ONLY: compares admitted students in the database with the branch MIS upload files.
// Run in the server folder:  node scratch/check-admitted-vs-sheets.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { courseFamily, sameName, last10 } from '../src/utils/misSheetMatch.js';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, '../.env') });
const dir = path.join(here, '../../Claude outputs/Admitted_Students_Upload_2026');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseCsv(t) {
  const rows = []; let r = []; let c = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { c += '"'; i++; } else if (ch === '"') q = false; else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n') { r.push(c); rows.push(r); r = []; c = ''; }
    else if (ch !== '\r') c += ch;
  }
  if (c || r.length) { r.push(c); rows.push(r); }
  return rows;
}
const ist = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d) : ''; };
const phones = (s) => [...new Set([s.phone, s.whatsappNumber].map(last10).filter(Boolean))];

export function compare(students, sheet) {
  const index = (list) => { const m = new Map(); list.forEach((x) => { [...phones(x), x.email && `e:${String(x.email).trim().toLowerCase()}`].filter(Boolean).forEach((k) => { if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); }); return (x) => [...new Set([...phones(x), x.email && `e:${String(x.email).trim().toLowerCase()}`].filter(Boolean).flatMap((k) => m.get(k) || []))]; };
  const same = (a, b) => sameName(a.name, b.name) && courseFamily(a.course) === courseFamily(b.course);
  const nearSheet = index(sheet); const nearPortal = index(students);
  const extra = students.filter((s) => !nearSheet(s).some((r) => same(s, r)));
  const missing = sheet.filter((r) => !nearPortal(r).some((s) => same(s, r)));
  const done = new Set(); const groups = [];
  students.forEach((s) => {
    if (done.has(s)) return;
    const g = nearPortal(s).filter((o) => o === s || same(s, o));
    if (g.length > 1) { g.forEach((x) => done.add(x)); groups.push(g); }
  });
  return { extra, missing, groups };
}

async function main() {
  const sheet = fs.readdirSync(dir).filter((f) => /_students\.csv$/i.test(f)).flatMap((f) => parseCsv(fs.readFileSync(path.join(dir, f), 'utf8')).slice(1).filter((r) => r[2]).map((r) => ({ file: f.split('_')[0], studentId: r[1], name: r[2], phone: r[3], course: r[4], hrName: r[5], branch: r[6], day: r[8], email: r[11] })));
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
  const students = await mongoose.connection.collection('students').find({}, { projection: { studentId: 1, name: 1, phone: 1, whatsappNumber: 1, email: 1, course: 1, hrName: 1, branch: 1, registeredAt: 1, createdAt: 1 } }).toArray();
  await mongoose.disconnect();
  students.forEach((s) => { s.day = ist(s.registeredAt || s.createdAt); s.made = ist(s.createdAt); });
  const today = ist(new Date());
  const { extra, missing, groups } = compare(students, sheet);
  const repeats = groups.reduce((a, g) => a + g.length - 1, 0);
  const by = (list, f) => list.reduce((o, x) => { const k = f(x); o[k] = (o[k] || 0) + 1; return o; }, {});
  console.log('\n===== RESULT (nothing was changed) =====');
  console.log('Students in portal            :', students.length);
  console.log('Joined in 2026 (portal)       :', students.filter((s) => s.day.startsWith('2026')).length);
  console.log('Students in sheets            :', sheet.length);
  console.log('Added to portal today         :', students.filter((s) => s.made === today).length);
  console.log('Repeats in portal (extra rows):', repeats, '| involving a row added today:', groups.filter((g) => g.some((x) => x.made === today)).length);
  console.log('In portal, not in sheets      :', extra.length, '| added today:', extra.filter((s) => s.made === today).length);
  console.log('In sheets, not in portal      :', missing.length);
  console.log('\nMonth        portal  sheets  in portal, not in sheets');
  MON.forEach((m, i) => { const k = `2026-${String(i + 1).padStart(2, '0')}`; const n = (l) => l.filter((x) => String(x.day).startsWith(k)).length; console.log(m.padEnd(12), String(n(students)).padStart(6), String(n(sheet)).padStart(7), String(n(extra)).padStart(8)); });
  console.log('Other / none', String(students.filter((s) => !s.day.startsWith('2026')).length).padStart(6), String(sheet.filter((s) => !String(s.day).startsWith('2026')).length).padStart(7), String(extra.filter((s) => !s.day.startsWith('2026')).length).padStart(8));
  console.log('\nNot in sheets, December, by branch:', by(extra.filter((s) => s.day.startsWith('2026-12')), (s) => s.branch || 'blank'));
  console.log('Not in sheets, all, by branch     :', by(extra, (s) => s.branch || 'blank'));
  const esc = (r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',');
  const line = (t, n, s) => esc([t, n, s.studentId, s.name, s.phone, s.course, s.hrName, s.branch, s.day, s.made || '']);
  const out = path.join(dir, 'check-list', 'Portal_Check_Result.csv');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `\ufeff${[esc(['TYPE', 'GROUP', 'STUDENT ID', 'NAME', 'PHONE', 'COURSE', 'HR', 'BRANCH', 'JOINING DATE', 'ADDED TO PORTAL ON']),
    ...groups.flatMap((g, i) => g.map((s) => line('Repeat in portal', i + 1, s))),
    ...extra.map((s) => line('In portal, not in sheets', '', s)),
    ...missing.map((s) => line('In sheets, not in portal', '', s))].join('\n')}`);
  console.log('\nFull list saved to:', out, '\n');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error('Could not finish:', e.message); process.exit(1); });
