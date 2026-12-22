import { parseTiming } from './allocationSheet';
import { batchTimingText, matchCourse, normBranch } from '../constants/batchTimings';

// The batch timing HR selected at registration, and the running batches that fit it.
// Used while allocating handed-over students in the trainer dashboards.

// "10:30 AM – 12:30 PM (Vizag · CPC)" as saved by HR ('' when HR left it as Not Mentioned)
export const hrTimingText = (st) => {
  const t = batchTimingText(st?.batchTiming || '');
  return /^(not mentioned|flexible|regular|-|—)?$/i.test(t.trim()) ? '' : t;
};
// Only the time part: "10:30 AM – 12:30 PM"
export const hrTimingClock = (st) => hrTimingText(st).replace(/\s*\(.*$/, '').trim();
// Minutes "630-750", so "10:30AM-12:30PM" and "10:30 AM – 12:30 PM" are the same time
export const slotKey = (text) => { const t = parseTiming(text || ''); return t ? `${t.start}-${t.end}` : ''; };

const placeOf = (v) => (v ? normBranch(v) : '');
const isRoom = (mode, course) => /class|offline/i.test(mode || '') || (!mode && /class/i.test(course || ''));

// Running batches at the same time, best fit first:
// [{ batch, id, sameCourse, sameBranch, sameMode, score }]
export function batchesForStudent(st, batches = []) {
  const slot = slotKey(hrTimingText(st));
  if (!slot) return [];
  const branch = placeOf(st.branch || st.location || st.leadBranch);
  const room = isRoom(st.mode, st.course);
  return batches
    // Old name-only groups have no batch record to add a student to
    .filter((b) => b.batchCode && ['Forming', 'Active'].includes(b.status || 'Active') && slotKey(b.scheduledTime || b.timing) === slot)
    .map((batch) => {
      const sameCourse = matchCourse(st.course, batch.course);
      const sameBranch = Boolean(branch) && placeOf(batch.branch) === branch;
      const sameMode = isRoom(batch.mode) === room;
      return { batch, id: String(batch._id || batch.id), sameCourse, sameBranch, sameMode, score: (sameCourse ? 4 : 0) + (sameBranch ? 2 : 0) + (sameMode ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score);
}

// The one batch that clearly fits (course, mode, and branch for classroom students), else null
export function clearBatchFor(st, batches) {
  const list = batchesForStudent(st, batches);
  const [best, next] = list;
  if (!best || !best.sameCourse || !best.sameMode) return null;
  if (isRoom(st.mode, st.course) && !best.sameBranch) return null;
  return next && next.score === best.score ? null : best;
}
