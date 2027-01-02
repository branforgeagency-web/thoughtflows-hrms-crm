import ScheduledClass from '../models/ScheduledClass.js';
import * as A from './trainerAvailability.js';

// Classes scheduled on the Trainer Calendar, as every dashboard reads them: the trainer and
// Admin calendars, the All India calendar, the Student Portal and the Start Class screen.

export const SESSION_TYPES = { regular: 'Regular Class', revision: 'Revision', assessment: 'Assessment', mock_test: 'Mock Test' };
export const overlaps = (a, b) => a.startMin < b.endMin && b.startMin < a.endMin;

// Every scheduled class of these days, whatever its status, and classes moved away from them
export const loadScheduled = (from, to = from) => ScheduledClass.find({
  $or: [{ date: { $gte: from, $lte: to } }, { 'releasedSlots.date': { $gte: from, $lte: to } }]
}).sort({ date: 1, startMin: 1 }).lean();

// Is this class for this student? (key = their batch's key, '' without a batch)
export const isForStudent = (s, studentId, key) => (s.audience === 'students'
  ? (s.students || []).some((x) => x.studentId === String(studentId))
  : Boolean(key) && s.batchKey === key);

// A live session started for chosen students only is closed to the rest of the batch
export const sessionOpenTo = (sess, studentId) => !(sess?.onlyStudents || []).length || sess.onlyStudents.includes(String(studentId));

// scheduled | live | done | missed | cancelled. A class counts as held once the trainer starts it
// (or marks it completed).
export function scheduledStatus(s, sess = null, now = A.zonedParts()) {
  if (s.status === 'cancelled') return 'cancelled';
  if (sess) return sess.isLive && !sess.endedAt ? 'live' : 'done';
  if (s.status === 'completed') return 'done';
  const over = s.date < now.date || (s.date === now.date && now.min >= s.endMin);
  return over ? 'missed' : 'scheduled';
}

// The live session of this class (the running one, if the trainer started it twice)
export const sessionOf = (s, sessions) => {
  const mine = sessions.filter((l) => l.scheduledClassId && l.scheduledClassId === String(s._id));
  return mine.find((l) => l.isLive && !l.endedAt) || mine[mine.length - 1] || null;
};

// Today's next scheduled class of a batch that is not over yet (trainerId '' = any trainer),
// and whether the batch's own timing today is replaced by a scheduled class
export async function scheduledToday(batchKey, trainerId = '', regular = null) {
  const now = A.zonedParts();
  const all = (await loadScheduled(now.date)).filter((s) => s.batchKey === batchKey);
  const mine = all.filter((s) => s.date === now.date && s.status === 'scheduled' && (!trainerId || s.trainerId === trainerId));
  return {
    now,
    next: mine.find((s) => s.endMin > now.min) || null,
    last: mine[mine.length - 1] || null,
    replaced: Boolean(regular) && A.regularReplaced(all, batchKey, now.date, regular)
  };
}
