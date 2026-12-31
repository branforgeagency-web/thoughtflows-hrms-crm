// The batch in the Student Portal is only the one a trainer or the Head of Training put the student in.
// Until then the student is told to wait. A batch name typed at admission or in an upload, the course
// name and the timing asked for at admission are not a batch.
// (Trainer dashboards keep studentBatchOf in api.js: there, students without a batch are grouped by course.)

// Batch to SHOW, '' = waiting for the trainer to allocate one
export const allocatedBatchOf = (st) => (st?.batchName && (st.trainerId || st.batchId || st.trainerName) ? st.batchName : '');

// Batch whose classes, tests and notes the student gets. A student who already has a trainer but no batch
// yet keeps the classes this trainer runs under the course name. Without a trainer: nothing.
export const classBatchOf = (st) => allocatedBatchOf(st) || (st?.trainerId ? st.course || '' : '');

// The student record as the portal gets it
export function portalStudentView(st, batchDoc = null) {
  const o = st?.toJSON ? st.toJSON() : { ...st };
  if (!allocatedBatchOf(st)) return { ...o, batchPending: true, batchName: '', batchId: '', batchTiming: '', batchDate: '' };
  return { ...o, batchPending: false, batchTiming: batchDoc?.scheduledTime || o.batchTiming || '' };
}
