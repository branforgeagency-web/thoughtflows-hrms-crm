import LiveClassSession from '../models/LiveClassSession.js';
import ClassAttendance from '../models/ClassAttendance.js';
import { sessionOpenTo } from '../utils/classSchedule.js';

// Students enter their own attendance, only while their class is running.
//   Online class   join first, then "Mark my attendance". It counts as Late until the student
//                  has been in class 1 h 45 min, and then turns into Present by itself.
//   Offline class  (the trainer pressed Start Class for the classroom) just the button:
//                  Present in the first 15 minutes, Late after that.
// The entry goes into the day's ClassAttendance at once. The trainer sees it, can correct it,
// and a trainer's entry is never overwritten by the student.
const PRESENT_MIN = 105;
const istDay = (d) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 10);

// d: { portalStudentOf, studentBatchOf, studentKeyOf, isSessionLive, sameBatch, recomputeAttendance, lateAfterMin }
export function registerSelfAttendanceRoutes(router, d) {
  const isClassroomStudent = (st) => /classroom|offline/i.test(st?.mode || '');
  const markOf = (sess, st) => (sess.selfMarks || []).find((m) => m.studentId === st.studentId) || null;
  // Batch the attendance is kept under: the student's own one in a combined topic class
  const attendanceBatch = (sess, st) => {
    const own = d.studentBatchOf(st);
    return (sess.combinedBatches || []).find((b) => d.sameBatch(b, own)) || sess.batch;
  };
  const minutesIn = (sess, st, now = new Date()) => {
    const j = (sess.joins || []).find((x) => x.studentId === st.studentId);
    return j ? Math.max(j.durationMinutes || 0, Math.round((new Date(j.lastJoinAt || now) - new Date(j.joinedAt)) / 60000)) : null;
  };

  // The class of this student's batch that is running now, if any
  async function runningClass(st) {
    const batch = d.studentBatchOf(st);
    if (!batch) return null;
    const list = (await LiveClassSession.find({ isLive: true, $or: [{ batch }, { combinedBatches: batch }] }).sort({ startedAt: -1 }).lean()).filter((s) => d.isSessionLive(s) && sessionOpenTo(s, st.studentId));
    return list.find((s) => s.trainerId === st.trainerId) || list[0] || null;
  }
  const savedStatus = async (sess, st) => {
    const doc = await ClassAttendance.findOne({ trainerId: sess.trainerId, batch: attendanceBatch(sess, st), date: istDay(sess.startedAt) }).select('records').lean();
    const rec = doc?.records || {};
    return rec[d.studentKeyOf(st)] || rec[String(st._id)] || '';
  };
  async function view(sess, st) {
    if (!sess) return null;
    const offline = Boolean(sess.classroomMode);
    const direct = offline || isClassroomStudent(st); // sits in the classroom: no joining needed
    const mark = markOf(sess, st);
    const minutes = minutesIn(sess, st);
    const status = await savedStatus(sess, st);
    return {
      sessionId: String(sess._id), offline, direct, batch: sess.batch, topic: sess.topic || '', trainerName: sess.trainerName || '', startedAt: sess.startedAt,
      markedAt: mark?.at || null, status, byTrainer: Boolean(status && !mark), minutes, presentAfterMin: direct ? 0 : PRESENT_MIN,
      canMark: !mark && !status && (direct || minutes !== null),
      why: !mark && !status && !direct && minutes === null ? 'Join the class first, then mark your attendance.' : ''
    };
  }

  // null = no class is running now
  router.get('/student-portal/class-attendance', async (req, res) => {
    try {
      const st = await d.portalStudentOf(req);
      if (!st) return res.status(403).json({ error: 'Please sign in with your student account.' });
      res.set('Cache-Control', 'no-store');
      res.json({ now: await view(await runningClass(st), st) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/student-portal/class-attendance', async (req, res) => {
    try {
      const st = await d.portalStudentOf(req);
      if (!st) return res.status(403).json({ error: 'Please sign in with your student account.' });
      const sess = await runningClass(st);
      if (!sess) return res.status(409).json({ error: 'Your class is not running now. You can mark attendance only after your trainer starts the class.' });
      // The page still showed an earlier class
      if (req.body?.sessionId && String(req.body.sessionId) !== String(sess._id)) return res.status(409).json({ error: 'That class has ended. Please mark attendance for the class that is running now.' });
      const before = await view(sess, st);
      if (before.markedAt || before.status) return res.json({ now: before, already: true });
      if (!before.canMark) return res.status(409).json({ error: before.why });

      const at = new Date();
      const status = before.direct
        ? ((at - new Date(sess.startedAt)) / 60000 > d.lateAfterMin ? 'Late' : 'Present')
        : (before.minutes >= PRESENT_MIN ? 'Present' : 'Late');
      // Only the first press counts, also when the button is pressed twice
      const put = await LiveClassSession.updateOne(
        { _id: sess._id, isLive: true, 'selfMarks.studentId': { $ne: st.studentId } },
        { $push: { selfMarks: { studentId: st.studentId, name: st.name || '', at, status, direct: before.direct } } }
      );
      if (put.modifiedCount) {
        const key = d.studentKeyOf(st);
        const day = { trainerId: sess.trainerId, batch: attendanceBatch(sess, st), date: istDay(sess.startedAt) };
        await ClassAttendance.updateOne(day, { $setOnInsert: { trainerName: sess.trainerName || '', topic: sess.topic || '' } }, { upsert: true })
          .catch((e) => { if (e?.code !== 11000) throw e; }); // two students at the same moment
        await ClassAttendance.updateOne({ ...day, [`records.${key}`]: { $exists: false } }, { $set: { [`records.${key}`]: status } });
        await d.recomputeAttendance([key]);
        await d.creditPresentStudents(day.batch, day.date).catch((e) => console.warn('[syllabus] present students:', e.message));
      }
      res.json({ now: await view(await LiveClassSession.findById(sess._id).lean(), st) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Called by the class heartbeat: 1 h 45 min reached → the student's own Late becomes Present
  // (not when the trainer has written something else meanwhile)
  return async function presentAfterMinutes(sess, st, minutes) {
    const mark = markOf(sess, st);
    if (!mark || mark.direct || mark.status !== 'Late' || minutes < PRESENT_MIN) return;
    const put = await LiveClassSession.updateOne(
      { _id: sess._id, selfMarks: { $elemMatch: { studentId: st.studentId, status: 'Late' } } },
      { $set: { 'selfMarks.$.status': 'Present' } }
    );
    if (!put.modifiedCount) return;
    const key = d.studentKeyOf(st);
    const done = await ClassAttendance.updateOne(
      { trainerId: sess.trainerId, batch: attendanceBatch(sess, st), date: istDay(sess.startedAt), [`records.${key}`]: 'Late' },
      { $set: { [`records.${key}`]: 'Present' } }
    );
    if (done.modifiedCount) {
      await d.recomputeAttendance([key]);
      await d.creditPresentStudents(attendanceBatch(sess, st), istDay(sess.startedAt)).catch((e) => console.warn('[syllabus] present students:', e.message));
    }
  };
}
