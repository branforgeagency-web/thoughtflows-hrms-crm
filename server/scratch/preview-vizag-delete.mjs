import dotenv from 'dotenv';
import mongoose from 'mongoose';
dotenv.config({ path: 'server/.env' });

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
const db = mongoose.connection.db;

const vizagRe = /vizag|visakhapatnam/i;
const vizagFilter = { $or: [{ branch: vizagRe }, { location: vizagRe }, { leadBranch: vizagRe }] };

const leads = await db.collection('studentleads').find(vizagFilter).project({ name: 1, phone: 1, branch: 1, location: 1, source: 1, leadSource: 1, status: 1, stage: 1, statusGroup: 1 }).toArray();
const students = await db.collection('students').find(vizagFilter).project({ studentId: 1, name: 1, branch: 1, location: 1, leadBranch: 1, source: 1, leadSource: 1, statusGroup: 1 }).toArray();

const byKey = (arr, fn) => arr.reduce((m, x) => { const k = fn(x) || '(blank)'; m[k] = (m[k] || 0) + 1; return m; }, {});

console.log('=== VIZAG STUDENT LEADS ===');
console.log('Total:', leads.length);
console.log('By source:', byKey(leads, (x) => x.source || x.leadSource));
console.log('By status/stage:', byKey(leads, (x) => x.status || x.stage || x.statusGroup));

console.log('\n=== VIZAG STUDENTS ===');
console.log('Total:', students.length);
console.log('By source:', byKey(students, (x) => x.source || x.leadSource));
console.log('By statusGroup:', byKey(students, (x) => x.statusGroup));

await mongoose.disconnect();
