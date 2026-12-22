import mongoose from 'mongoose';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import CourseSyllabus from '../models/CourseSyllabus.js';
import Student from '../models/Student.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassCover from '../models/ClassCover.js';
import { parseSlot, runsOn } from './topicAllocation.js';

// ============================================================================
// BATCH STAGES — one batch, several trainers one after another
//   e.g. Stage 1 Anatomy (trainer A) → Stage 2 CPT (trainer B)
// The Head / Manager / TL plans the stages. When the running stage's modules are
// all done, its trainer hands the whole batch over: the next stage's trainer
// becomes the batch trainer (students, timetable, dashboards follow), and the
// record of who taught what stays with the batch.
//   GET  /training/batch-stages?batch=       plan + progress of one batch
//   GET  /training/batch-stages/mine         batches coming to me / handed over by me
//   PUT  /batches/:id/stages                 leaders: save the plan
//   POST /batches/:id/stages/handover        stage trainer (or leader): hand over
//   POST /batches/:id/stages/undo            leaders: take the last handover back
// (Handing over only SOME modules to a guest trainer is the module handover in api.js.)
// ============================================================================

const httpErr = (status, message, extra = {}) => Object.assign(new Error(message), { status, extra });
const low = (s) => String(s || '').trim().toLowerCase();
const MAX_STAGES = 6;
const ANATOMY_RX = /anatom/i;
const istYmd = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

// Validate a plan. Completed stages are history and are kept exactly as stored;
// the first open stage always belongs to the batch's current trainer.
export async function buildStages(input, { owner, existing = [], rosterTrainerFor }) {
  const completed = existing.filter((s) => s.status === 'completed').map((s) => (s.toObject ? s.toObject() : s));
  const completedIds = new Set(completed.map((s) => String(s._id)));
  const rows = (Array.isArray(input) ? input : []).filter((s) => s && !completedIds.has(String(s._id || '')));
  if (!rows.length && !completed.length) return []; // plan removed
  if (!rows.length) throw httpErr(400, 'Keep at least the current stage in the plan.');
  if (completed.length + rows.length < 2) throw httpErr(400, 'Add the next trainer too — a stage plan needs at least two stages.');
  if (completed.length + rows.length > MAX_STAGES) throw httpErr(400, `A batch can have at most ${MAX_STAGES} stages.`);

  const wasActive = existing.find((s) => s.status === 'active');
  const taken = new Set(completed.flatMap((s) => (s.modules || []).map(low)));
  const out = [...completed];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const name = String(r.name || '').trim().slice(0, 80);
    if (!name) throw httpErr(400, `Give stage ${out.length + 1} a name (e.g. Anatomy, CPT).`);
    let trainer = owner;
    if (i > 0) {
      if (!r.trainerId) throw httpErr(400, `Pick the trainer for "${name}".`);
      trainer = await rosterTrainerFor(r.trainerId);
      if (!trainer) throw httpErr(404, `The trainer picked for "${name}" is not in the roster.`);
      if (String(trainer.trainerId) === String(out[out.length - 1].trainerId)) {
        throw httpErr(400, `"${out[out.length - 1].name}" and "${name}" have the same trainer. Pick a different trainer, or make them one stage.`);
      }
    }
    const modules = [];
    (Array.isArray(r.modules) ? r.modules : []).forEach((m) => {
      const n = String(m || '').trim().slice(0, 160);
      if (n && !taken.has(low(n))) { taken.add(low(n)); modules.push(n); }
    });
    const keepId = existing.find((s) => String(s._id) === String(r._id || ''))?._id;
    out.push({
      _id: keepId || new mongoose.Types.ObjectId(),
      name,
      trainerId: String(trainer.trainerId),
      trainerName: trainer.trainerName || '',
      branch: trainer.branchName || '',
      modules,
      status: i === 0 ? 'active' : 'pending',
      startedAt: i === 0 ? (wasActive?.startedAt || new Date()) : null
    });
  }
  return out;
}

// Edit Batch changed the trainer → the running stage now belongs to that trainer
export function syncActiveStageTrainer(batchDoc, trainer) {
  const active = (batchDoc.stages || []).find((s) => s.status === 'active');
  if (!active || !trainer || String(active.trainerId) === String(trainer.trainerId)) return;
  active.trainerId = String(trainer.trainerId);
  active.trainerName = trainer.trainerName || '';
  active.branch = trainer.branchName || '';
}

// Progress of every stage against the batch's syllabus
export function stageProgress(stages = [], moduleList = []) {
  const doneBy = new Map(moduleList.map((m) => [low(m.name), Boolean(m.done)]));
  const claimed = new Set(stages.flatMap((s) => (s.modules || []).map(low)));
  return stages.map((s, i) => {
    const picked = (s.modules || []).filter((n) => doneBy.has(low(n)));
    // The last stage with nothing picked = every module not in another stage
    const names = picked.length ? picked : (i === stages.length - 1 ? moduleList.map((m) => m.name).filter((n) => !claimed.has(low(n))) : []);
    const pendingModules = names.filter((n) => !doneBy.get(low(n)));
    return {
      _id: String(s._id), name: s.name, trainerId: s.trainerId, trainerName: s.trainerName, branch: s.branch || '',
      status: s.status, startedAt: s.startedAt || null, completedAt: s.completedAt || null,
      handedOverBy: s.handedOverBy || '', note: s.note || '',
      modules: names, pickedModules: s.modules || [], total: names.length, done: names.length - pendingModules.length,
      pendingModules, tracked: names.length > 0, ready: names.length > 0 && pendingModules.length === 0
    };
  });
}

async function modulesOf(batch, key) {
  const [syl, course] = await Promise.all([
    BatchSyllabus.findOne({ batchKey: batch.batchKey }).select('modules.name modules.done').lean(),
    batch.course ? CourseSyllabus.findOne({ courseKey: key(batch.course) }).select('modules.name').lean() : null
  ]);
  const done = new Map((syl?.modules || []).map((m) => [low(m.name), Boolean(m.done)]));
  const names = course?.modules?.length ? course.modules : (syl?.modules || []);
  return names.map((m) => ({ name: m.name, done: Boolean(done.get(low(m.name))) }));
}

// Set when the routes are registered; called after a trainer ticks modules
export const batchStageHooks = { afterSyllabusSaved: async () => {} };

export function registerBatchStageRoutes(router, deps) {
  const {
    canPlan, myTrainerId, batchMatchKey, findBatchByAnyId, rosterTrainerFor, ensureBatchSyllabusDoc,
    syncTrainerScheduledClass, pushNotification, notifyBatch, notifyTrainingLeaders, escapeRegex
  } = deps;

  const fail = (res, e) => res.status(e.status || 500).json({ error: e.message, ...(e.extra || {}) });
  const loadBatch = async (id) => {
    const batch = await findBatchByAnyId(decodeURIComponent(id || ''));
    if (!batch) throw httpErr(404, 'This batch has no batch record yet. Create it in Batches first.');
    return batch;
  };

  // Another running batch of this trainer at the same time on the same days
  async function timeClash(trainerId, batch) {
    const mine = parseSlot(batch.scheduledTime);
    if (!mine) return '';
    const others = await Batch.find({ trainerId, _id: { $ne: batch._id }, status: { $in: ['Forming', 'Active'] } }).select('batchName scheduledTime days').lean();
    const week = Array.from({ length: 7 }, (_, i) => `2026-01-0${i + 1}`);
    const hit = others.find((o) => {
      const s = parseSlot(o.scheduledTime);
      return s && s.startMin < mine.endMin && mine.startMin < s.endMin && week.some((d) => runsOn(o.days, d) && runsOn(batch.days, d));
    });
    return hit ? hit.batchName : '';
  }

  async function view(req, batch) {
    const modules = await modulesOf(batch, batchMatchKey);
    const stages = stageProgress(batch.stages || [], modules);
    const idx = stages.findIndex((s) => s.status === 'active');
    const next = idx >= 0 ? stages[idx + 1] || null : null;
    const me = myTrainerId(req);
    const leader = canPlan(req);
    return {
      batchId: String(batch._id), batch: batch.batchName, course: batch.course, batchStatus: batch.status,
      trainerId: batch.trainerId, trainerName: batch.trainerName,
      stages, modules,
      activeStageId: idx >= 0 ? stages[idx]._id : '', nextStageId: next?._id || '',
      nextTrainerClash: next && leader ? await timeClash(next.trainerId, batch) : '',
      viewer: {
        trainerId: me, canPlan: leader,
        canHandOver: Boolean(next && (leader || (me && stages[idx].trainerId === me))),
        canUndo: Boolean(leader && idx > 0)
      },
      log: (batch.handoverLog || []).slice(-20).reverse()
    };
  }

  router.get('/training/batch-stages', async (req, res) => {
    try {
      const batch = await findBatchByAnyId(String(req.query.batch || ''));
      if (!batch) return res.json({ batchId: '', stages: [], modules: [], log: [], viewer: { canPlan: false, canHandOver: false, canUndo: false } });
      const me = myTrainerId(req);
      if (!canPlan(req) && !(me && (String(batch.trainerId) === me || (batch.stages || []).some((s) => s.trainerId === me)))) {
        return res.status(403).json({ error: 'This batch is not allocated to you.' });
      }
      res.json(await view(req, batch));
    } catch (e) { fail(res, e); }
  });

  router.get('/training/batch-stages/mine', async (req, res) => {
    try {
      const me = myTrainerId(req);
      if (!me) return res.json({ incoming: [], handedOver: [] });
      const batches = await Batch.find({ 'stages.trainerId': me, status: { $ne: 'Archived' } }).lean();
      const incoming = [];
      const handedOver = [];
      for (const b of batches) {
        const stages = stageProgress(b.stages, await modulesOf(b, batchMatchKey));
        const active = stages.find((s) => s.status === 'active');
        const base = { batchId: String(b._id), batch: b.batchName, course: b.course, timing: b.scheduledTime, days: b.days, mode: b.mode, currentTrainer: b.trainerName, currentStage: active?.name || '' };
        const upcoming = stages.find((s) => s.trainerId === me && s.status === 'pending');
        if (upcoming && active && b.status !== 'Completed') incoming.push({ ...base, myStage: upcoming.name, done: active.done, total: active.total, ready: active.ready });
        stages.filter((s) => s.trainerId === me && s.status === 'completed').forEach((s) => handedOver.push({ ...base, myStage: s.name, done: s.done, total: s.total, completedAt: s.completedAt }));
      }
      handedOver.sort((a, b) => new Date(b.completedAt || 0) - new Date(a.completedAt || 0));
      res.json({ incoming, handedOver: handedOver.slice(0, 30) });
    } catch (e) { fail(res, e); }
  });

  router.put('/batches/:id/stages', async (req, res) => {
    try {
      if (!canPlan(req)) throw httpErr(403, 'Only the Head of Trainer, Managers and Team Leads can plan the stages of a batch.');
      const batch = await loadBatch(req.params.id);
      const owner = await rosterTrainerFor(batch.trainerId);
      if (!owner) throw httpErr(400, 'The batch trainer is not in the roster. Set the trainer in Edit Batch first.');
      const before = new Map((batch.stages || []).map((s) => [String(s._id), s.trainerId]));
      batch.stages = await buildStages(req.body?.stages, { owner, existing: [...(batch.stages || [])], rosterTrainerFor });
      batch.updatedBy = req.user?.name || 'Head of Trainer';
      await batch.save();
      const by = batch.updatedBy;
      const active = batch.stages.find((s) => s.status === 'active');
      for (const s of batch.stages.filter((x) => x.status === 'pending' && before.get(String(x._id)) !== x.trainerId)) {
        await pushNotification({
          audience: 'trainer', recipientId: s.trainerId, recipientName: s.trainerName, type: 'handover',
          title: `Upcoming batch: ${batch.batchName}`.slice(0, 180),
          message: `You will take "${s.name}" of ${batch.batchName} (${batch.scheduledTime}). ${active.trainerName} is teaching ${active.name} now and will hand the batch over to you.`.slice(0, 500),
          createdBy: by
        });
      }
      res.json(await view(req, batch));
    } catch (e) { fail(res, e); }
  });

  // Make another stage the running one: batch, students, syllabus record and timetable follow
  async function moveBatch(batch, from, to, { forward, actor, note }) {
    const trainer = await rosterTrainerFor(to.trainerId);
    if (!trainer || trainer.active === false) throw httpErr(400, `${to.trainerName || 'The next trainer'} is not an active trainer now. Ask the Head of Trainer to change the stage plan.`);
    const live = await LiveClassSession.exists({ batch: new RegExp(`^\\s*${escapeRegex(batch.batchName)}\\s*$`, 'i'), isLive: true, startedAt: { $gte: new Date(Date.now() - 6 * 36e5) } });
    if (live) throw httpErr(409, 'A class of this batch is live now. End the class first, then hand over.');

    const now = new Date();
    const entry = { at: now, by: actor, action: forward ? 'handover' : 'undo', fromStage: from.name, toStage: to.name, fromTrainerId: from.trainerId, fromTrainerName: from.trainerName, toTrainerId: to.trainerId, toTrainerName: to.trainerName, note };
    // The status check makes a double click (or two people at once) hand over only once
    const moved = await Batch.findOneAndUpdate(
      { _id: batch._id, stages: { $elemMatch: { _id: from._id, status: 'active' } } },
      {
        $set: {
          trainerId: trainer.trainerId, trainerName: trainer.trainerName, updatedBy: actor,
          'stages.$[from].status': forward ? 'completed' : 'pending',
          'stages.$[from].completedAt': forward ? now : null,
          'stages.$[from].handedOverBy': forward ? actor : '',
          'stages.$[from].note': forward ? note : '',
          ...(forward ? {} : { 'stages.$[from].startedAt': null }),
          'stages.$[to].status': 'active',
          'stages.$[to].completedAt': null,
          'stages.$[to].handedOverBy': '',
          ...(forward ? { 'stages.$[to].startedAt': now } : {})
        },
        $push: { handoverLog: entry }
      },
      { new: true, arrayFilters: [{ 'from._id': from._id }, { 'to._id': to._id }] }
    );
    if (!moved) throw httpErr(409, 'This batch was already handed over. Refresh to see the current trainer.');

    const inBatch = { $or: [{ batchId: String(batch._id) }, { batchName: new RegExp(`^\\s*${escapeRegex(batch.batchName)}\\s*$`, 'i') }] };
    const anatomyDone = ANATOMY_RX.test(from.name) && forward;
    const anatomyUndone = ANATOMY_RX.test(to.name) && !forward;
    try {
      await Student.updateMany(inBatch, {
        $set: {
          trainerId: trainer.trainerId, trainerName: trainer.trainerName, allocatedTrainerAt: now,
          ...(anatomyDone ? { anatomyCompleted: true, anatomyCompletedAt: now, anatomyCompletedBy: from.trainerName, codingBatchEnrolledAt: now } : {}),
          ...(anatomyUndone ? { anatomyCompleted: false, anatomyCompletedAt: null, anatomyCompletedBy: '', codingBatchEnrolledAt: null } : {})
        },
        $push: {
          batchHistory: {
            fromBatch: batch.batchName, toBatch: batch.batchName,
            fromTrainerId: from.trainerId, fromTrainerName: from.trainerName, toTrainerId: trainer.trainerId, toTrainerName: trainer.trainerName,
            transitionType: forward ? 'stage_handover' : 'stage_handover_undo', transitionedAt: now, transitionedBy: actor,
            timing: batch.scheduledTime, notes: `${from.name} → ${to.name}${note ? ` · ${note}` : ''}`
          }
        }
      });
    } catch (e) {
      // Students did not move → put the batch back so the two never disagree
      await Batch.updateOne({ _id: batch._id }, { $set: { trainerId: batch.trainerId, trainerName: batch.trainerName, stages: batch.toObject().stages }, $pull: { handoverLog: { at: now } } });
      throw e;
    }

    await ensureBatchSyllabusDoc(batch.batchName, batch.course, trainer.trainerId, trainer.trainerName).catch(() => {});
    await BatchSyllabus.updateOne({ batchKey: batch.batchKey }, {
      $set: { trainerId: trainer.trainerId, trainerName: trainer.trainerName, trainerBranch: trainer.branchName || '' },
      $push: { assignmentLog: { at: now, by: actor, action: forward ? 'batch_handover' : 'batch_handover_undo', modules: [], fromTrainerId: from.trainerId, fromTrainerName: from.trainerName, fromBranch: from.branch || '', toTrainerId: trainer.trainerId, toTrainerName: trainer.trainerName, toBranch: trainer.branchName || '', note } }
    }).catch((e) => console.warn('stage handover: syllabus record', e.message));
    await syncTrainerScheduledClass(trainer, { batchName: batch.batchName, course: batch.course, scheduledTime: batch.scheduledTime, days: batch.days });
    await mongoose.model('Trainer').updateMany({ trainerId: { $ne: trainer.trainerId } }, { $pull: { scheduledClasses: { batch: batch.batchName } } }).catch(() => {});
    // Substitutes booked for the previous trainer's coming leave days no longer apply
    await ClassCover.deleteMany({ batchKey: batch.batchKey, originalTrainerId: from.trainerId, date: { $gt: istYmd() } }).catch(() => {});
    return { moved, trainer, students: await Student.countDocuments(inBatch) };
  }

  router.post('/batches/:id/stages/handover', async (req, res) => {
    try {
      const batch = await loadBatch(req.params.id);
      const leader = canPlan(req);
      const me = myTrainerId(req);
      const progress = stageProgress(batch.stages || [], await modulesOf(batch, batchMatchKey));
      const idx = progress.findIndex((s) => s.status === 'active');
      const from = idx >= 0 ? batch.stages[idx] : null;
      const to = idx >= 0 ? batch.stages[idx + 1] : null;
      if (!from) throw httpErr(400, 'This batch has no stage plan. Ask the Head of Trainer to add one.');
      if (!leader && !(me && from.trainerId === me)) throw httpErr(403, `Only ${from.trainerName} or a training leader can hand over this batch now.`);
      // The screen says which stage it is handing over; a stale screen must not move the batch twice
      if (req.body?.stageId && String(req.body.stageId) !== String(from._id)) throw httpErr(409, 'This batch was already handed over. Refresh to see the current trainer.');
      if (!to) throw httpErr(400, `${from.name} is the last stage of this batch.`);
      if (!['Forming', 'Active'].includes(batch.status)) throw httpErr(400, `This batch is ${batch.status}.`);
      const p = progress[idx];
      if (p.pendingModules.length && !(leader && req.body?.force === true)) {
        throw httpErr(409, `${from.name} is not completed yet. Pending: ${p.pendingModules.join(', ')}.`, { code: 'STAGE_NOT_COMPLETE', pendingModules: p.pendingModules });
      }
      if (!p.tracked && req.body?.confirmComplete !== true) {
        throw httpErr(409, `No syllabus modules are linked to ${from.name}. Confirm that it is completed.`, { code: 'CONFIRM_COMPLETE' });
      }
      const actor = req.user?.name || from.trainerName;
      const note = String(req.body?.note || '').trim().slice(0, 500);
      const { moved, trainer, students } = await moveBatch(batch, from, to, { forward: true, actor, note });

      const early = p.pendingModules.length ? ` Still pending from ${from.name}: ${p.pendingModules.join(', ')}.` : '';
      await pushNotification({
        audience: 'trainer', recipientId: trainer.trainerId, recipientName: trainer.trainerName, type: 'handover',
        title: `Batch handed over to you: ${batch.batchName}`.slice(0, 180),
        message: `${from.trainerName} finished ${from.name}. You now take ${to.name} for ${students} student${students === 1 ? '' : 's'} (${batch.scheduledTime}).${early}${note ? ` Note: ${note}` : ''}`.slice(0, 500), createdBy: actor
      });
      if (me !== from.trainerId) {
        await pushNotification({ audience: 'trainer', recipientId: from.trainerId, recipientName: from.trainerName, type: 'handover', title: `Batch moved on: ${batch.batchName}`.slice(0, 180), message: `${actor} handed ${batch.batchName} over from you to ${trainer.trainerName} for ${to.name}.`.slice(0, 500), createdBy: actor });
      }
      await notifyBatch(batch.batchName, { type: 'handover', title: `${to.name} starts with ${trainer.trainerName}`.slice(0, 180), message: `${from.name} is finished. ${trainer.trainerName} is your trainer from now on. Same batch, same time (${batch.scheduledTime}).`.slice(0, 500), createdBy: actor });
      if (!leader) await notifyTrainingLeaders({ type: 'handover', title: `Batch handover: ${batch.batchName}`.slice(0, 180), message: `${from.trainerName} finished ${from.name} and handed the batch to ${trainer.trainerName} for ${to.name}.`.slice(0, 500), createdBy: actor }).catch(() => {});
      res.json({ ...(await view(req, moved)), handedOverTo: trainer.trainerName, studentsMoved: students });
    } catch (e) { fail(res, e); }
  });

  router.post('/batches/:id/stages/undo', async (req, res) => {
    try {
      if (!canPlan(req)) throw httpErr(403, 'Only the Head of Trainer, Managers and Team Leads can undo a handover.');
      const batch = await loadBatch(req.params.id);
      const idx = (batch.stages || []).findIndex((s) => s.status === 'active');
      if (idx < 1) throw httpErr(400, 'There is no handover to undo.');
      const from = batch.stages[idx];
      if (req.body?.stageId && String(req.body.stageId) !== String(from._id)) throw httpErr(409, 'The stage has changed. Refresh and check again.');
      const to = batch.stages[idx - 1];
      const actor = req.user?.name || 'Head of Trainer';
      const { moved, trainer } = await moveBatch(batch, from, to, { forward: false, actor, note: String(req.body?.note || '').trim().slice(0, 500) });
      for (const s of [from, to]) {
        await pushNotification({ audience: 'trainer', recipientId: s.trainerId, recipientName: s.trainerName, type: 'handover', title: `Handover taken back: ${batch.batchName}`.slice(0, 180), message: `${actor} returned ${batch.batchName} to ${trainer.trainerName} for ${to.name}.`.slice(0, 500), createdBy: actor });
      }
      await notifyBatch(batch.batchName, { type: 'handover', title: `${to.name} continues with ${trainer.trainerName}`.slice(0, 180), message: `${trainer.trainerName} is your trainer for now. Same batch, same time (${batch.scheduledTime}).`.slice(0, 500), createdBy: actor });
      res.json(await view(req, moved));
    } catch (e) { fail(res, e); }
  });

  // Last module of the running stage ticked → remind its trainer to hand over (once per stage)
  batchStageHooks.afterSyllabusSaved = async (batchName) => {
    const batch = await Batch.findOne({ batchKey: batchMatchKey(batchName), 'stages.1': { $exists: true } });
    if (!batch) return;
    const progress = stageProgress(batch.stages, await modulesOf(batch, batchMatchKey));
    const idx = progress.findIndex((s) => s.status === 'active');
    const next = progress[idx + 1];
    if (idx < 0 || !next || !progress[idx].ready) return;
    const claim = await Batch.updateOne({ _id: batch._id, stages: { $elemMatch: { _id: batch.stages[idx]._id, status: 'active', readyNotifiedAt: null } } }, { $set: { 'stages.$.readyNotifiedAt': new Date() } });
    if (!claim.modifiedCount) return;
    const s = progress[idx];
    await pushNotification({ audience: 'trainer', recipientId: s.trainerId, recipientName: s.trainerName, type: 'handover', title: `${s.name} completed: hand over ${batch.batchName}`.slice(0, 180), message: `All ${s.total} ${s.name} modules are done. Open Syllabus & Announcements and hand the batch over to ${next.trainerName} for ${next.name}.`.slice(0, 500), createdBy: 'System' });
    await pushNotification({ audience: 'trainer', recipientId: next.trainerId, recipientName: next.trainerName, type: 'handover', title: `Get ready: ${batch.batchName}`.slice(0, 180), message: `${s.trainerName} has completed ${s.name}. The batch comes to you for ${next.name} once it is handed over.`.slice(0, 500), createdBy: 'System' });
  };
}
