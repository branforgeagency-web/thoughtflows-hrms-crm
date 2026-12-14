import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

dotenv.config({ path: 'server/.env' });

const vizagRe = /vizag|visakhapatnam/i;
const vizagFilter = { $or: [{ branch: vizagRe }, { location: vizagRe }, { leadBranch: vizagRe }] };

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;

const leads = await db.collection('studentleads').find(vizagFilter).toArray();
const students = await db.collection('students').find(vizagFilter).toArray();

const studentIds = students.map((s) => s.studentId).filter(Boolean);
const studentObjectIds = students.map((s) => s._id);
const studentEmails = [...new Set(students.map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean))];

const placements = studentIds.length || studentObjectIds.length
  ? await db.collection('placementrecords').find({
      $or: [
        ...(studentIds.length ? [{ studentId: { $in: studentIds } }] : []),
        ...(studentObjectIds.length ? [{ studentRef: { $in: studentObjectIds } }] : [])
      ]
    }).toArray()
  : [];

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.join('server', 'scratch', 'student-delete-backups', `vizag-${stamp}`);
fs.mkdirSync(backupDir, { recursive: true });
fs.writeFileSync(path.join(backupDir, 'studentleads.json'), JSON.stringify(leads, null, 2));
fs.writeFileSync(path.join(backupDir, 'students.json'), JSON.stringify(students, null, 2));
fs.writeFileSync(path.join(backupDir, 'placementrecords.json'), JSON.stringify(placements, null, 2));

const delLeads = await db.collection('studentleads').deleteMany(vizagFilter);
const delStudents = await db.collection('students').deleteMany(vizagFilter);
const delPlacements = studentIds.length || studentObjectIds.length
  ? await db.collection('placementrecords').deleteMany({
      $or: [
        ...(studentIds.length ? [{ studentId: { $in: studentIds } }] : []),
        ...(studentObjectIds.length ? [{ studentRef: { $in: studentObjectIds } }] : [])
      ]
    })
  : { deletedCount: 0 };

let deactivatedLogins = 0;
for (const em of studentEmails) {
  const stillExists = await db.collection('students').countDocuments({ email: new RegExp(`^${em.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
  if (stillExists === 0) {
    const res = await db.collection('users').updateMany(
      { email: new RegExp(`^${em.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), role: /student/i },
      { $set: { status: 'Inactive' } }
    );
    deactivatedLogins += res.modifiedCount || 0;
  }
}

const remLeads = await db.collection('studentleads').countDocuments(vizagFilter);
const remStudents = await db.collection('students').countDocuments(vizagFilter);

console.log(JSON.stringify({
  backupDir,
  deletedLeads: delLeads.deletedCount,
  deletedStudents: delStudents.deletedCount,
  deletedPlacements: delPlacements.deletedCount,
  deactivatedStudentLogins: deactivatedLogins,
  remainingVizagLeads: remLeads,
  remainingVizagStudents: remStudents
}, null, 2));

await mongoose.disconnect();
