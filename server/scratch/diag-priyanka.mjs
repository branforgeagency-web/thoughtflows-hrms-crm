import 'dotenv/config';
import mongoose from 'mongoose';
const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
const users = await db.collection('users').find({ name: /priyanka/i }).project({ name:1, role:1, department:1, branch:1, status:1, email:1 }).toArray();
console.log('USERS', JSON.stringify(users, null, 1));
const fields = ['counselorAssigned','allocatedTo','spokenBy','counselor','counselorName','hrName'];
for (const col of ['studentleads','students','demos']) {
  for (const f of fields) {
    const vals = await db.collection(col).aggregate([{ $match: { [f]: /priyanka/i } }, { $group: { _id: { v: `$${f}`, b: '$branch' }, n: { $sum: 1 } } }]).toArray();
    if (vals.length) console.log(col, f, JSON.stringify(vals.map(x => [x._id.v, x._id.b, x.n])));
  }
}
await mongoose.disconnect();
