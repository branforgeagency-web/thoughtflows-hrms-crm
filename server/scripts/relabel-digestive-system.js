// Sets Topic = DIGESTIVE SYSTEM, Subject = ANATOMY AND PHYSIOLOGY, Type = MCQ on
// every Question Bank question labelled "Digestive System" (as Subject or Topic),
// and on the copies of those questions inside Test Series tests.
//
//   npm run relabel:digestive              → dry run: shows what would change
//   npm run relabel:digestive -- --apply   → saves the change
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';

const APPLY = process.argv.includes('--apply');
const TOPIC = 'DIGESTIVE SYSTEM';
const SUBJECT = 'ANATOMY AND PHYSIOLOGY';
const MATCH_RX = /^\s*digestive\s+system\s*$/i;

if (!(await connectDB())) process.exit(1);
const db = mongoose.connection.db;
const bank = db.collection('bankquestions');
const tests = db.collection('trainerassessments');

const match = { $or: [{ subject: MATCH_RX }, { topic: MATCH_RX }] };
const docs = await bank.find(match).project({ q: 1, options: 1, rationale: 1, subject: 1, topic: 1, qType: 1, testId: 1 }).toArray();

// What the labels look like now
const groups = {};
docs.forEach((d) => {
  const k = `Topic "${d.topic || ''}" · Subject "${d.subject || ''}" · Type "${d.qType || ''}"`;
  groups[k] = (groups[k] || 0) + 1;
});
console.log(`\nQuestion Bank: ${docs.length} Digestive System question(s) found`);
Object.entries(groups).forEach(([k, n]) => console.log(`  ${n} × ${k}`));
const toChange = docs.filter((d) => d.topic !== TOPIC || d.subject !== SUBJECT || (d.qType || 'MCQ') !== 'MCQ');
console.log(`→ ${toChange.length} will be set to Topic "${TOPIC}" · Subject "${SUBJECT}" · Type "MCQ"`);

const testIds = [...new Set(docs.map((d) => d.testId).filter((id) => mongoose.isValidObjectId(id)))];
console.log(`→ ${testIds.length} Test Series test(s) contain some of them (their copies are updated too)`);

if (!APPLY) {
  console.log('\nDry run only — nothing changed. Run again with --apply to save.\n');
  await mongoose.disconnect();
  process.exit(0);
}

const text = (v) => String(v || '').replace(/<[^>]*>/g, ' ');
if (toChange.length) {
  await bank.bulkWrite(toChange.map((d) => {
    const searchText = [d.q, ...(d.options || []), d.rationale, SUBJECT, TOPIC].map(text).join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
    return { updateOne: { filter: { _id: d._id }, update: { $set: { topic: TOPIC, subject: SUBJECT, qType: 'MCQ', searchText, updatedBy: 'relabel-digestive-system script' } } } };
  }));
}

// Same questions inside tests (the online test engine reads these copies)
let testCopies = 0;
const ids = new Set(docs.map((d) => String(d._id)));
for (const id of testIds) {
  const t = await tests.findOne({ _id: new mongoose.Types.ObjectId(id) }, { projection: { questions: 1 } });
  if (!t) continue;
  let changed = 0;
  const questions = (t.questions || []).map((q) => {
    if (!ids.has(String(q._id)) && !MATCH_RX.test(q.subject || '') && !MATCH_RX.test(q.topic || '')) return q;
    changed += 1;
    return { ...q, topic: TOPIC, subject: SUBJECT, qType: 'MCQ' };
  });
  if (changed) {
    await tests.updateOne({ _id: t._id }, { $set: { questions } });
    testCopies += changed;
  }
}

console.log(`\n✓ Updated ${toChange.length} Question Bank question(s) and ${testCopies} question copy(ies) in tests.`);
console.log('The Question List filters refresh within 5 minutes (or after a server restart).\n');
await mongoose.disconnect();
