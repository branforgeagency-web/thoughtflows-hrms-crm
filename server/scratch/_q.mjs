import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config({ path: process.argv[2] });
await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
const st = await db.collection('students').find({ $or: [{ handoverStatus: /handed over|sent to training/i }, { headOfTrainer: { $nin: ['', null] } }] })
  .project({ name:1, studentId:1, handoverStatus:1, headOfTrainer:1, trainerId:1, branch:1, leadBranch:1, location:1, handedOverAt:1, hrName:1 }).sort({ handedOverAt: -1 }).limit(15).toArray();
console.log(JSON.stringify(st, null, 0));
const counts = await db.collection('students').aggregate([{ $group: { _id: '$handoverStatus', n: { $sum: 1 } } }]).toArray();
console.log(counts);
const users = await db.collection('users').find({ $or: [{ department: 'training' }, { trainerRole: { $in: ['head','manager','tl'] } }, { role: /train/i }] }).project({ name:1, email:1, role:1, department:1, trainerRole:1, trainerId:1, branch:1, branches:1, supervisedTrainers:1, isBranchManager:1 }).toArray();
console.log(JSON.stringify(users.filter(u => !u.trainerId || /head|manager|lead/i.test((u.role||'')+(u.trainerRole||''))), null, 0));
await mongoose.disconnect();
