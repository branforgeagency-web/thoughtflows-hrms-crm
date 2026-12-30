import mongoose from 'mongoose';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import LiveClassSession from '../models/LiveClassSession.js';
import Student from '../models/Student.js';
import StudentRequest from '../models/StudentRequest.js';
import StudentSubmission from '../models/StudentSubmission.js';
import Trainer from '../models/Trainer.js';
import TrainerDoubt from '../models/TrainerDoubt.js';
import { batchCourse, looksLikeBatchName } from '../utils/courseSyllabusFor.js';

// ============================================================================
// Bulk handover: many students, or whole batches, to one trainer
//   POST /training/bulk-handover
//     { toTrainerId, batchIds, studentIds, targetBatchId?, note?, dryRun? }
//   batchIds    the batch itself changes trainer: same name, time, students and syllabus progress
//   studentIds  single students: into targetBatchId (a batch of that trainer), or, without it,
//               into the trainer's batch of the same course, time and mode (made when missing)
//   dryRun      only says what would happen, for the confirmation screen
// Head of Trainer / Trainer Manager / Team Lead, as for a single student.
// ============================================================================
const MAX_STUDENTS = 500;
const RUNNING = ['Forming', 'Active'];

export function registerBulkHandoverRoutes(router, d) {
  const { batchMatchKey, pushNotification } = d;
  const err = (status, message) => Object.assign(new Error(message), { status });
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const isOf = (batch, trainerId) => String(batch.trainerId) === String(trainerId);

  async function studentsIn(batch) {
    const rx = new RegExp(`^\\s*${d.escapeRegex(batch.batchName)}\\s*$`, 'i');
    return (await Student.find({ $or: [{ batchId: String(batch._id) }, { batchName: rx }] }))
      .filter((s) => s.batchId === String(batch._id) || batchMatchKey(s.batchName) === batch.batchKey);
  }

  router.post('/training/bulk-handover', async (req, res) => {
    try {
      if (!d.canHandOver(req)) throw err(403, 'Only the Head of Trainer, Trainer Managers and Team Leads can hand over students.');
      const { toTrainerId, targetBatchId = '', dryRun = false } = req.body || {};
      const note = String(req.body?.note || '').trim().slice(0, 500);
      const list = (v) => [...new Set((Array.isArray(v) ? v : []).map((x) => String(x || '').trim()).filter(Boolean))];
      const batchIds = list(req.body?.batchIds).filter((x) => mongoose.isValidObjectId(x));
      const studentIds = list(req.body?.studentIds);
      if (!batchIds.length && !studentIds.length) throw err(400, 'Select at least one student.');
      if (studentIds.length > MAX_STUDENTS || batchIds.length > 60) throw err(400, `Hand over up to ${MAX_STUDENTS} students at a time.`);
      const trainer = await d.rosterTrainerFor(toTrainerId);
      if (!trainer) throw err(404, 'Choose the trainer who takes over.');
      const actor = req.user?.name || 'Head of Trainer';

      const skipped = []; // { name, reason }
      const steps = []; // { kind: 'batch' | 'join' | 'new', batch (doc or details), students }

      // ---- What would happen ----
      // A class that is running right now stays with its trainer until it ends
      const live = await LiveClassSession.find({ isLive: true, startedAt: { $gte: new Date(Date.now() - 6 * 36e5) } }).select('batch combinedBatches').lean();
      const liveKeys = new Set(live.flatMap((l) => [l.batch, ...(l.combinedBatches || [])]).map(batchMatchKey));
      const docs = batchIds.length ? await Batch.find({ _id: { $in: batchIds } }) : [];
      const taken = new Set();
      for (const batch of docs) {
        if (isOf(batch, trainer.trainerId)) { skipped.push({ name: batch.batchName, reason: `already with ${trainer.trainerName}` }); continue; }
        if (!RUNNING.includes(batch.status || 'Active')) { skipped.push({ name: batch.batchName, reason: 'this batch is finished' }); continue; }
        if (liveKeys.has(batch.batchKey)) { skipped.push({ name: batch.batchName, reason: 'a class is running now. Hand it over after the class' }); continue; }
        const students = await studentsIn(batch);
        students.forEach((s) => taken.add(String(s._id)));
        steps.push({ kind: 'batch', batch, students, fromId: batch.trainerId, fromName: batch.trainerName });
      }

      const singles = (studentIds.length ? await d.findStudentsByAnyIds(studentIds) : []).filter((s) => !taken.has(String(s._id)));
      if (singles.length) {
        let target = null;
        if (targetBatchId) {
          target = mongoose.isValidObjectId(targetBatchId) ? await Batch.findById(targetBatchId) : null;
          if (!target || !isOf(target, trainer.trainerId)) throw err(400, `Choose a batch of ${trainer.trainerName}.`);
          if (!RUNNING.includes(target.status || 'Active')) throw err(400, 'That batch is finished. Choose a running batch.');
        }
        const groups = new Map();
        for (const s of singles) {
          if (!s.trainerId && !s.headOfTrainer && !/handed over|sent to training/i.test(s.handoverStatus || '')) { skipped.push({ name: s.name, reason: 'HR has not handed this student over to training yet' }); continue; }
          if (target ? s.batchId === String(target._id) : (s.trainerId === trainer.trainerId && s.batchName)) { skipped.push({ name: s.name, reason: target ? 'already in this batch' : `already with ${trainer.trainerName}` }); continue; }
          let course = String(s.course || '').trim();
          if (!target && (!course || looksLikeBatchName(course))) course = await batchCourse({ batch: s.batchName, saved: [course] });
          const time = String(s.batchTiming || '').trim();
          const mode = s.mode === 'Classroom' ? 'Classroom' : 'Online';
          const { startMin, endMin } = d.parseTimeSlotMinutes(time);
          const k = target ? 'target' : [batchMatchKey(course), startMin === null ? batchMatchKey(time) : `${startMin}-${endMin}`, mode].join('|');
          if (!groups.has(k)) groups.set(k, { course: course || 'Medical Coding', time, mode, branch: s.branch || '', startMin, endMin, students: [] });
          groups.get(k).students.push(s);
        }
        // Their batches, and the ones they get in this handover
        const theirs = target ? [] : [...steps.map((x) => x.batch), ...await Batch.find({ trainerId: trainer.trainerId, status: { $in: RUNNING } })];
        const names = new Set(); // new batches of this handover
        for (const g of groups.values()) {
          const same = target || theirs.find((b) => {
            const t = d.parseTimeSlotMinutes(b.scheduledTime);
            return batchMatchKey(b.course) === batchMatchKey(g.course) && b.mode === g.mode
              && (g.startMin === null ? batchMatchKey(b.scheduledTime) === batchMatchKey(g.time || 'Flexible') : t.startMin === g.startMin && t.endMin === g.endMin);
          });
          if (same) { steps.push({ kind: 'join', batch: same, students: g.students }); continue; }
          // A free name: batches are found by their name everywhere
          const base = [g.course, g.time || 'Flexible', trainer.trainerName].filter(Boolean).join(' · ');
          let batchName = base;
          for (let n = 1; names.has(batchMatchKey(batchName)) || await Batch.exists({ batchKey: batchMatchKey(batchName) }); n += 1) batchName = n === 1 ? `${base} · ${g.mode}` : `${base} · ${g.mode} ${n}`;
          names.add(batchMatchKey(batchName));
          steps.push({ kind: 'new', students: g.students, batch: { batchName, course: g.course, scheduledTime: g.time || 'Flexible', mode: g.mode, branch: g.branch || trainer.branchName || '' } });
        }
      }

      const ready = steps;

      // Classes the new trainer already has at the same time (a warning, not a stop)
      const busy = (await Batch.find({ trainerId: trainer.trainerId, status: { $in: RUNNING } }).select('batchName scheduledTime days').lean())
        .map((b) => ({ ...b, ...d.parseTimeSlotMinutes(b.scheduledTime) })).filter((b) => b.startMin !== null && b.endMin !== null);
      const clashOf = (s) => {
        if (s.kind === 'join') return '';
        const t = d.parseTimeSlotMinutes(s.batch.scheduledTime);
        if (t.startMin === null || t.endMin === null) return '';
        const hit = busy.find((b) => b.startMin < t.endMin && t.startMin < b.endMin);
        busy.push({ ...t, batchName: s.batch.batchName, scheduledTime: s.batch.scheduledTime });
        return hit ? `${trainer.trainerName} also has "${hit.batchName}" at ${hit.scheduledTime}` : '';
      };
      const plan = ready.map((s) => ({
        kind: s.kind, batchName: s.batch.batchName, course: s.batch.course, time: s.batch.scheduledTime,
        students: s.students.map((x) => x.name), from: s.fromName || '', clash: clashOf(s)
      }));
      const total = ready.reduce((n, s) => n + s.students.length, 0);
      if (total > MAX_STUDENTS) throw err(400, `This is ${total} students. Hand over up to ${MAX_STUDENTS} at a time.`);
      const base = { trainer: { trainerId: trainer.trainerId, trainerName: trainer.trainerName }, plan, skipped, students: total };
      if (dryRun) return res.json(base);
      if (!ready.length) throw err(409, `Nothing to hand over. ${skipped.map((s) => `${s.name}: ${s.reason}`).slice(0, 3).join('. ')}`);

      // ---- Do it ----
      const failed = [];
      const moved = [];
      const why = note || `Bulk handover to ${trainer.trainerName}`;
      for (const s of ready) {
        try {
          let { batch } = s;
          if (s.kind === 'batch') {
            batch.trainerId = trainer.trainerId;
            batch.trainerName = trainer.trainerName;
            d.syncActiveStageTrainer(batch, trainer);
            batch.updatedBy = actor;
            await batch.save();
            await BatchSyllabus.updateOne({ batchKey: batch.batchKey }, { $set: { trainerId: trainer.trainerId, trainerName: trainer.trainerName, trainerBranch: trainer.branchName || '' } });
            await Trainer.updateMany({ trainerId: { $ne: trainer.trainerId } }, { $pull: { scheduledClasses: { batch: batch.batchName } } });
          } else if (s.kind === 'new') {
            batch = await Batch.create({
              ...batch, batchCode: await d.generateBatchCode(batch.course), batchKey: batchMatchKey(batch.batchName),
              trainerId: trainer.trainerId, trainerName: trainer.trainerName, days: trainer.workingDays || 'Weekdays',
              ...(await d.batchDates(batch.course)), minStudents: 10, maxStudents: Math.max(15, s.students.length), status: 'Active', createdBy: actor, updatedBy: actor
            });
            await d.ensureBatchSyllabusDoc(batch.batchName, batch.course, trainer.trainerId, trainer.trainerName).catch(() => {});
          }
          await d.syncTrainerScheduledClass(await Trainer.findOne({ trainerId: trainer.trainerId }), { batchName: batch.batchName, course: batch.course, scheduledTime: batch.scheduledTime, days: batch.days });
          const out = await d.inGroups(s.students, async (st) => {
            const hrName = st.hrName || '';
            try {
              const from = await d.moveStudentIntoBatch(st, batch, { actor, note: s.kind === 'batch' ? '' : note, history: why });
              return { ...from, name: st.name, studentId: st.studentId, hrName };
            } catch (e) { failed.push({ name: st.name, reason: e.message }); return null; }
          });
          const ok = out.filter(Boolean);
          moved.push(...ok);
          if (s.kind === 'batch') {
            if (s.fromId) {
              pushNotification({
                audience: 'trainer', recipientId: s.fromId, recipientName: s.fromName || '', type: 'handover', createdBy: actor,
                title: `Batch handed over: ${batch.batchName}`.slice(0, 180), message: `${actor} handed your batch "${batch.batchName}" (${plural(ok.length, 'student')}) to ${trainer.trainerName}.${note ? ` Note: ${note}` : ''}`.slice(0, 500)
              });
            }
          } else await d.tellPreviousTrainers(ok.filter((m) => m.batch && m.trainerId && m.trainerId !== trainer.trainerId), batch, actor);
        } catch (e) {
          failed.push({ name: s.batch.batchName, reason: e.message });
        }
      }

      // Open work of these students goes along, as for a single student
      const ids = moved.map((m) => m.studentId).filter(Boolean);
      if (ids.length) {
        const q = { studentId: { $in: ids }, trainerId: { $ne: trainer.trainerId } };
        const set = { $set: { trainerId: trainer.trainerId, trainerName: trainer.trainerName } };
        await Promise.all([StudentSubmission, TrainerDoubt, StudentRequest].map((M) => M.updateMany(q, set).catch((e) => console.warn('[bulk handover]', M.modelName, e.message))));
      }
      if (moved.length) {
        const names = (a) => `${a.slice(0, 12).map((m) => m.name).join(', ')}${a.length > 12 ? ` and ${a.length - 12} more` : ''}`;
        pushNotification({
          audience: 'trainer', recipientId: trainer.trainerId, recipientName: trainer.trainerName, type: 'handover', createdBy: actor,
          title: `${plural(moved.length, 'student')} handed over to you`, message: `${actor} handed over ${names(moved)}.${note ? ` Note: ${note}` : ''}`.slice(0, 500)
        });
        const byHr = new Map();
        moved.filter((m) => m.hrName).forEach((m) => byHr.set(m.hrName, [...(byHr.get(m.hrName) || []), m]));
        byHr.forEach((a, recipientName) => pushNotification({
          audience: 'hr', recipientName, type: 'handover', createdBy: actor,
          title: `Trainer changed for ${plural(a.length, 'student')}`, message: `${names(a)}: now with ${trainer.trainerName}.`.slice(0, 500)
        }));
      }
      res.json({ ...base, done: moved.length, failed });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
}
