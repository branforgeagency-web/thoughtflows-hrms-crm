import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import Student from '../models/Student.js';
import Trainer from '../models/Trainer.js';
import Notification from '../models/Notification.js';
import ClassAttendance from '../models/ClassAttendance.js';
import LiveClassSession from '../models/LiveClassSession.js';

// ============================================================================
// Undo a bulk trainer allocation upload (Head of Trainer / Manager / TL)
//   POST /training/bulk-allocation/undo  { date, actor, dryRun, expected }
// The upload links admitted students to a trainer + batch. Undo puts each student
// back to the trainer / batch recorded in their batchHistory and removes the empty
// batches the upload made. Student records, admissions and fees are never deleted.
// Left alone: students changed after the upload, and batches already used.
// ============================================================================
const NOTE = 'Bulk trainer allocation upload';
const BATCH_NOTE = 'Created from bulk trainer allocation upload';
const TYPES = ['batch_transfer', 'initial_allocation'];
const NEAR_MS = 10 * 60000;
const time = (d) => new Date(d || 0).getTime();

export function registerBulkAllocationUndoRoutes(router, { canUndo, batchMatchKey, pushNotification, escapeRegex }) {
  async function plan(date, actor) {
    const from = new Date(`${date}T00:00:00+05:30`);
    const to = new Date(from.getTime() + 864e5);
    const inDay = (d) => time(d) >= from.getTime() && time(d) < to.getTime();
    const made = await Batch.find({ notes: BATCH_NOTE, createdAt: { $gte: from, $lt: to } }).lean();
    const madeKeys = new Set(made.map((b) => b.batchKey));
    const students = await Student.find({ batchHistory: { $elemMatch: { transitionedAt: { $gte: from, $lt: to }, transitionType: { $in: TYPES } } } })
      .select('studentId name trainerId trainerName batchName batchId trainerNote handedOverAt batchHistory').lean();

    // A sheet row with its own note stores that note (also as trainerNote) instead of
    // the standard text, so it counts only next to a standard row or in a batch the upload made
    const day = (e) => inDay(e.transitionedAt) && TYPES.includes(e.transitionType);
    const sure = (e) => day(e) && e.notes === NOTE;
    const anchors = students.flatMap((s) => s.batchHistory.filter(sure).map((e) => ({ by: e.transitionedBy, at: time(e.transitionedAt) })));
    const isUpload = (e, s) => sure(e) || (day(e) && Boolean(e.notes) && e.notes === s.trainerNote
      && (madeKeys.has(batchMatchKey(e.toBatch)) || anchors.some((a) => a.by === e.transitionedBy && Math.abs(a.at - time(e.transitionedAt)) <= NEAR_MS)));

    const usedCache = new Map();
    const usedReason = async (name) => {
      const k = batchMatchKey(name);
      if (!madeKeys.has(k)) return '';
      if (!usedCache.has(k)) {
        const rx = new RegExp(`^\\s*${escapeRegex(name)}\\s*$`, 'i');
        const [att, live, syl] = await Promise.all([
          ClassAttendance.exists({ batch: rx }), LiveClassSession.exists({ batch: rx }),
          BatchSyllabus.exists({ batchKey: k, 'modules.done': true })
        ]);
        usedCache.set(k, att ? 'attendance is already marked for this batch' : live ? 'a class was already run for this batch' : syl ? 'modules are already marked done for this batch' : '');
      }
      return usedCache.get(k);
    };

    const rows = [];
    for (const s of students) {
      const hist = s.batchHistory;
      const hits = hist.filter((e) => isUpload(e, s));
      if (!hits.length) continue;
      const by = hits[hits.length - 1].transitionedBy || '';
      if (actor !== undefined && by !== actor) continue;
      if (hist.some((e) => e.transitionType === 'bulk_allocation_undo' && time(e.transitionedAt) >= time(hits[hits.length - 1].transitionedAt))) continue; // done before
      // Same student twice in the sheet: go back to before the first of those rows
      let i = hist.length;
      while (i > 0 && isUpload(hist[i - 1], s)) i -= 1;
      const last = hist[hist.length - 1];
      const first = hist[i];
      let skip = '';
      if (i === hist.length) skip = 'moved to another trainer or batch after the upload';
      else if (String(s.trainerId || '') !== String(last.toTrainerId || '') || batchMatchKey(s.batchName) !== batchMatchKey(last.toBatch)) skip = 'trainer or batch was changed after the upload';
      else skip = await usedReason(last.toBatch);
      const e = last && isUpload(last, s) ? last : hits[hits.length - 1];
      rows.push({
        _id: String(s._id), studentId: s.studentId, name: s.name, by, skip,
        trainerId: e.toTrainerId, trainerName: e.toTrainerName, batchName: e.toBatch,
        backTrainerId: first?.fromTrainerId || '', backTrainerName: first?.fromTrainerName || '', backBatch: first?.fromBatch || '',
        uploadedAt: (first || e).transitionedAt, prev: i > 0 ? hist[i - 1] : null,
        handedOverByUpload: Boolean(first) && Math.abs(time(s.handedOverAt) - time(first.transitionedAt)) < 5000,
        noteFromUpload: Boolean(s.trainerNote) && s.trainerNote === e.notes
      });
    }
    return { rows, made };
  }

  const studentsIn = (b) => Student.countDocuments({ $or: [{ batchId: String(b._id) }, { batchName: new RegExp(`^\\s*${escapeRegex(b.batchName)}\\s*$`, 'i') }] });

  router.post('/training/bulk-allocation/undo', async (req, res) => {
    try {
      if (!canUndo(req)) return res.status(403).json({ error: 'Only the Head of Trainer, Managers and Team Leads can undo a trainer upload.' });
      const date = String(req.body?.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return res.status(400).json({ error: 'Pick the date of the upload.' });
      const dryRun = req.body?.dryRun !== false; // only an explicit false changes anything
      const actor = req.body?.actor === undefined ? undefined : String(req.body.actor);
      if (!dryRun && actor === undefined) return res.status(400).json({ error: 'Pick whose upload to undo.' });
      const { rows, made } = await plan(date, actor);
      const todo = rows.filter((r) => !r.skip);
      const show = ({ prev, handedOverByUpload, noteFromUpload, ...r }) => r;
      if (dryRun) return res.json({ date, rows: rows.map(show), uploaders: [...new Set(rows.map((r) => r.by))] });
      // What was confirmed on screen must still be what is there
      if (Number(req.body?.expected) !== todo.length) return res.status(409).json({ error: 'The list has changed since you checked it. Check it again before undoing.' });

      const me = req.user?.name || 'Head of Trainer';
      const now = new Date();
      const done = [];
      const failed = [];
      for (const r of todo) {
        const prevBatch = r.backBatch ? await Batch.findOne({ batchKey: batchMatchKey(r.backBatch) }).lean() : null;
        const set = {
          trainerId: r.backTrainerId, trainerName: r.backTrainerName,
          batchName: r.backBatch, batchId: prevBatch ? String(prevBatch._id) : '',
          allocatedByHead: r.backTrainerId ? (r.prev?.transitionedBy || '') : '',
          ...(prevBatch ? { batchTiming: prevBatch.scheduledTime, batchType: prevBatch.days, mode: prevBatch.mode } : {}),
          ...(r.noteFromUpload ? { trainerNote: '' } : {}),
          ...(r.backTrainerId
            ? (r.prev?.transitionedAt ? { allocatedTrainerAt: r.prev.transitionedAt, allocatedByHeadAt: r.prev.transitionedAt } : {})
            : { allocatedTrainerAt: null, allocatedByHeadAt: null, handoverStatus: r.handedOverByUpload ? 'Pending Handover' : 'Handed Over to Head of Trainer' }),
          ...(r.handedOverByUpload && !r.backTrainerId ? { handedOverAt: null } : {})
        };
        // Guard: only while the student is still exactly where the upload put them
        const u = await Student.updateOne({ _id: r._id, trainerId: r.trainerId, batchName: r.batchName }, {
          $set: set,
          $push: { batchHistory: { fromBatch: r.batchName, toBatch: r.backBatch, fromTrainerId: r.trainerId, fromTrainerName: r.trainerName, toTrainerId: r.backTrainerId, toTrainerName: r.backTrainerName, transitionType: 'bulk_allocation_undo', transitionedAt: now, transitionedBy: me, notes: `Undo of trainer sheet upload of ${date}` } }
        }).catch((e) => ({ error: e.message }));
        if (!u.modifiedCount) { failed.push({ ...show(r), skip: u.error || 'changed while undoing' }); continue; }
        done.push(r);
        await Notification.deleteMany({ recipientId: r.studentId, title: `Batch Assigned: ${r.batchName}`, createdAt: { $gte: new Date(time(r.uploadedAt) - 60000) } }).catch(() => {});
      }

      // Remove batches the upload made that are now empty and unused
      const doneKeys = new Set(done.map((r) => batchMatchKey(r.batchName)));
      const removedBatches = [];
      for (const b of made.filter((x) => doneKeys.has(x.batchKey))) {
        const rx = new RegExp(`^\\s*${escapeRegex(b.batchName)}\\s*$`, 'i');
        const busy = (await studentsIn(b)) || (await ClassAttendance.exists({ batch: rx })) || (await LiveClassSession.exists({ batch: rx }));
        if (busy) continue;
        await Batch.deleteOne({ _id: b._id });
        await BatchSyllabus.deleteOne({ batchKey: b.batchKey, 'modules.done': { $ne: true } });
        await Trainer.updateMany({}, { $pull: { scheduledClasses: { batch: b.batchName } } });
        removedBatches.push(b.batchName);
      }
      const perTrainer = new Map();
      done.forEach((r) => { const t = perTrainer.get(r.trainerId) || { name: r.trainerName, n: 0 }; t.n += 1; perTrainer.set(r.trainerId, t); });
      for (const [id, t] of perTrainer) {
        await pushNotification({ audience: 'trainer', recipientId: id, recipientName: t.name, type: 'handover', title: 'Student allocation taken back', message: `${me} undid the trainer sheet upload of ${date}: ${t.n} student${t.n === 1 ? '' : 's'} removed from your list.`, createdBy: me });
      }
      console.log(`[bulk allocation undo] ${me}: upload ${date} by ${actor}, ${done.length} students, ${removedBatches.length} batches`);
      res.json({ undone: done.map(show), left: [...rows.filter((r) => r.skip).map(show), ...failed], removedBatches });
    } catch (e) {
      console.error('POST /training/bulk-allocation/undo', e);
      res.status(500).json({ error: e.message });
    }
  });
}
