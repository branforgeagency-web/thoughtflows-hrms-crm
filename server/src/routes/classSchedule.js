import mongoose from 'mongoose';
import { randomUUID } from 'crypto';
import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import Student from '../models/Student.js';
import Demo from '../models/Demo.js';
import OneOnOneSession from '../models/OneOnOneSession.js';
import ClassCover from '../models/ClassCover.js';
import TopicClassPlan from '../models/TopicClassPlan.js';
import RevisionSession from '../models/RevisionSession.js';
import MockInterviewSession from '../models/MockInterviewSession.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ScheduledClass from '../models/ScheduledClass.js';
import * as A from '../utils/trainerAvailability.js';
import { SESSION_TYPES, loadScheduled, overlaps } from '../utils/classSchedule.js';

// ============================================================================
// CLASS SCHEDULING on the Trainer Calendar
//   GET  /scheduling/classes/options?trainerId      batches this trainer may be scheduled for
//   GET  /scheduling/classes/students?batch&trainerId
//   POST /scheduling/classes                        one class, or a repeating schedule
//   PUT  /scheduling/classes/:id                    edit / reschedule  { scope: 'one' | 'future' }
//   POST /scheduling/classes/:id/cancel             { reason, scope }
//   POST /scheduling/classes/:id/complete           held outside the app (classroom)
// The classes themselves are read with GET /scheduling/calendar (trainer, Head, Admin) and
// GET /student-portal/schedule (student).
// Who: a trainer → own calendar · Manager / TL → own team · Head of Training / Admin → everyone.
// ============================================================================

const RUNNING = ['active', 'forming', ''];
const MAX_CLASSES = 180;
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const httpErr = (status, message, extra) => Object.assign(new Error(message), { status, extra });
const fail = (res, e) => res.status(e.status || (e.name === 'ValidationError' ? 400 : 500)).json({ error: e.message, ...(e.extra || {}) });
const prettyDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const whenOf = (s) => `${prettyDate(s.date)}, ${A.fmtSlot(s.startMin, s.endMin)}`;
const isOver = (s, now = A.zonedParts()) => s.date < now.date || (s.date === now.date && s.endMin <= now.min);

// One change at a time per trainer / batch, across every running server, so two people saving at
// the same moment can never both take the same time.
async function withLock(keys, fn) {
  const col = mongoose.connection.collection('schedule_locks');
  const token = randomUUID();
  const held = [];
  try {
    for (const _id of [...new Set(keys)].sort()) {
      let got = false;
      for (let i = 0; i < 40 && !got; i += 1) {
        try {
          await col.insertOne({ _id, until: Date.now() + 20000, token }); // only one can have this _id
          got = true;
        } catch (e) {
          if (e.code !== 11000) throw e;
          await col.deleteOne({ _id, until: { $lt: Date.now() } }); // left behind by a server that stopped
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      if (!got) throw httpErr(409, 'This calendar is being changed by someone else. Please try again.');
      held.push(_id);
    }
    return await fn();
  } finally {
    if (held.length) await col.deleteMany({ _id: { $in: held }, token }).catch(() => {});
  }
}

// Who the signed-in person may schedule for: { all: true } or { ids: Set }
// (set when the routes are registered; GET /scheduling/calendar uses it too)
export let schedulingRights = async () => ({ all: false, ids: new Set() });

export function registerClassScheduleRoutes(router, { trainerScope, runsBatch, batchRoster, pushNotification, notifyStudent, notifyBatch }) {
  schedulingRights = async (req) => {
    const u = req.user || {};
    if (!u.department || u.department === 'student') return { all: false, ids: new Set() };
    if (u.franchise) return { all: false, team: true, ids: new Set((await Trainer.find({ active: { $ne: false } }).select('trainerId').lean()).map((t) => t.trainerId)) };
    const scope = await trainerScope(req);
    if (scope.role === 'head') return { all: true, team: true, ids: new Set(scope.list.map((t) => t.trainerId)) };
    if (scope.role !== 'trainer') return { all: false, team: true, ids: new Set(scope.list.map((t) => t.trainerId)) };
    // A trainer: by their own trainer id. By name only for a login without one
    return { all: false, team: false, ids: new Set(u.trainerId ? [u.trainerId] : scope.list.map((t) => t.trainerId)) };
  };
  const mayManage = (rights, trainerId) => rights.all || rights.ids.has(trainerId);

  async function trainerFor(req, rights, wanted) {
    const id = String(wanted || (rights.ids.size === 1 && !rights.all ? [...rights.ids][0] : '')).trim();
    if (!id) throw httpErr(400, 'Choose the trainer who takes this class');
    if (!mayManage(rights, id)) throw httpErr(403, rights.team ? 'This trainer is not in your team.' : 'You can schedule classes only on your own calendar.');
    const t = await Trainer.findOne({ trainerId: id, active: { $ne: false } }).select('trainerId trainerName branchName active leaves workingDays shift shiftStartMin shiftEndMin scheduledClasses').lean();
    if (!t) throw httpErr(404, 'Trainer not found');
    return t;
  }

  async function batchesOf(trainerId) {
    const names = await Student.distinct('batchName', { trainerId, batchName: { $nin: ['', null] } });
    return Batch.find({ $or: [{ trainerId }, { 'stages.trainerId': trainerId }, { batchKey: { $in: names.map(A.batchKey) } }] }).lean();
  }
  async function batchFor(req, rights, trainer, name) {
    const key = A.batchKey(name);
    const b = key ? await Batch.findOne({ batchKey: key }).lean() : null;
    if (!b) throw httpErr(400, 'Choose a batch');
    if (!RUNNING.includes(String(b.status || '').toLowerCase())) throw httpErr(400, `${b.batchName} is ${b.status.toLowerCase()}, so no class can be scheduled for it.`);
    if (!rights.team && !(await batchesOf(trainer.trainerId)).some((x) => x.batchKey === key) && !(await runsBatch(req, b.batchName))) throw httpErr(403, 'This batch is not allocated to you.');
    return b;
  }

  // ---- what the form sends -------------------------------------------------
  function readFields(body) {
    const f = {
      topic: text(body.topic, 200), course: text(body.course, 160), description: String(body.description ?? '').trim().slice(0, 2000),
      date: String(body.date || ''), startMin: Number(body.startMin), endMin: Number(body.endMin),
      sessionType: body.sessionType || 'regular', provider: body.provider || 'livekit',
      audience: body.audience === 'students' ? 'students' : 'batch',
      reminderMin: body.reminderMin === undefined ? 30 : Number(body.reminderMin)
    };
    if (!f.topic) throw httpErr(400, 'Enter the topic name');
    if (!isDate(f.date)) throw httpErr(400, 'Choose the class date');
    if (!Number.isInteger(f.startMin) || !Number.isInteger(f.endMin) || f.startMin < 0 || f.endMin > 1440) throw httpErr(400, 'Choose the start and end time');
    if (f.endMin - f.startMin < 15) throw httpErr(400, 'The end time must be at least 15 minutes after the start time');
    if (f.endMin - f.startMin > 480) throw httpErr(400, 'A class can be at most 8 hours long');
    if (!Object.hasOwn(SESSION_TYPES, f.sessionType)) throw httpErr(400, 'Choose the session type');
    if (!['livekit', 'classroom'].includes(f.provider)) throw httpErr(400, 'Choose Online or Offline');
    if (![0, 10, 15, 30, 60].includes(f.reminderMin)) throw httpErr(400, 'Choose a reminder time');
    return f;
  }
  async function readStudents(body, batch, trainerId) {
    if (body.audience !== 'students') return [];
    const want = new Set((Array.isArray(body.studentIds) ? body.studentIds : []).map(String));
    if (!want.size) throw httpErr(400, 'Choose at least one student');
    const list = (await batchRoster(batch, trainerId)).filter((s) => want.has(String(s.studentId)));
    if (list.length !== want.size) throw httpErr(400, 'Some of the chosen students are no longer in this batch. Open the student list again.');
    return list.map((s) => ({ studentId: String(s.studentId), name: s.name || '' }));
  }
  function repeatDates(date, repeat) {
    const type = repeat?.type || 'none';
    if (type === 'none') return { dates: [date], label: '' };
    if (!['daily', 'weekly', 'days'].includes(type)) throw httpErr(400, 'Choose how the class repeats');
    const until = String(repeat.until || '');
    if (!isDate(until) || until < date) throw httpErr(400, 'Choose the last date of the repeating schedule');
    const days = type === 'weekly' ? [A.weekdayOf(date)] : type === 'days' ? A.WEEK.filter((d) => (Array.isArray(repeat.days) ? repeat.days : []).includes(d)) : A.WEEK;
    if (!days.length) throw httpErr(400, 'Choose at least one weekday');
    const all = A.dateRange(date, until, 732);
    const dates = all.filter((d) => days.includes(A.weekdayOf(d)));
    if (!dates.length) throw httpErr(400, 'No class falls on those weekdays before the last date');
    if (dates.length > MAX_CLASSES || all[all.length - 1] < until) throw httpErr(400, `That is more than ${MAX_CLASSES} classes. Choose an earlier last date.`);
    const label = type === 'daily' ? 'Every day' : `Every ${days.join(', ')}`;
    return { dates, label: `${label} until ${until}` };
  }

  // ---- clashes -------------------------------------------------------------
  // items: [{ date, startMin, endMin }]. Returns [{ date, reason }] and softer warnings.
  async function findClashes(trainer, batch, audience, students, items, excludeIds = []) {
    const dates = [...new Set(items.map((i) => i.date))].sort();
    const inDates = { $in: dates };
    const id = trainer.trainerId;
    const skip = new Set(excludeIds.map(String));
    const [batches, demos, sessions, scheduledAll, covers, plans, revisions, mocks, known] = await Promise.all([
      Batch.find({ trainerId: id }).select('batchName course trainerId scheduledTime days startDate endDate createdAt status').lean(),
      Demo.find({ trainerId: id, preferredDate: inDates, status: { $in: ['booked', 'confirmed'] } }).select('trainerId preferredDate timeSlot time status').lean(),
      OneOnOneSession.find({ trainerId: id, date: inDates, status: { $in: ['scheduled', 'live'] } }).select('trainerId date startMin endMin status studentName').lean(),
      loadScheduled(dates[0], dates[dates.length - 1]),
      ClassCover.find({ coverTrainerId: id, date: inDates }).lean(),
      TopicClassPlan.find({ trainerId: id, date: inDates, status: { $in: ['planned', 'live'] } }).select('date topic startMin endMin').lean(),
      RevisionSession.find({ trainerId: id, date: inDates, status: 'scheduled' }).select('date title startMin durationMin').lean(),
      MockInterviewSession.find({ interviewerId: id, date: inDates, status: { $in: ['scheduled', 'live'] } }).select('date studentName startMin durationMin').lean(),
      Batch.find().select('batchName status').lean()
    ]);
    const scheduled = scheduledAll.filter((s) => !skip.has(String(s._id)));
    // Old timetable entries of batches that ended do not block anything
    const stale = new Set(known.filter((b) => !RUNNING.includes(String(b.status || '').toLowerCase())).map((b) => A.batchKey(b.batchName)));
    const ctx = { batches, demos, sessions, scheduled, staleBatchKeys: stale };
    const clashes = [];
    const warnings = new Set();
    const ids = new Set(students.map((s) => s.studentId));
    for (const it of items) {
      const wd = A.weekdayOf(it.date);
      if (A.trainerOnLeave(trainer, it.date)) { clashes.push({ date: it.date, reason: `${trainer.trainerName} is on leave` }); continue; }
      const busy = [
        // The batch's own timing is not a clash: a class for the whole batch takes its place
        ...A.trainerDayBusy(trainer, it.date, ctx).filter((b) => b.scheduledId || !(audience === 'batch' && b.type === 'class' && A.batchKey(b.batch) === batch.batchKey)),
        ...covers.filter((c) => c.date === it.date && Number.isFinite(c.startMin) && !(audience === 'batch' && c.batchKey === batch.batchKey)).map((c) => ({ startMin: c.startMin, endMin: c.endMin ?? c.startMin + 120, label: `${c.batch} (substitute)` })),
        ...plans.filter((p) => p.date === it.date).map((p) => ({ ...p, label: `Combined class: ${p.topic}` })),
        ...revisions.filter((r) => r.date === it.date).map((r) => ({ startMin: r.startMin, endMin: r.startMin + (r.durationMin || 60), label: r.title })),
        ...mocks.filter((m) => m.date === it.date && Number.isFinite(m.startMin)).map((m) => ({ startMin: m.startMin, endMin: m.startMin + (m.durationMin || 30), label: `Mock interview: ${m.studentName || 'student'}` }))
      ].find((b) => overlaps(b, it));
      if (busy) { clashes.push({ date: it.date, reason: `${trainer.trainerName} already has ${busy.label}, ${A.fmtSlot(busy.startMin, busy.endMin)}` }); continue; }
      // The same students in another trainer's scheduled class
      const other = scheduled.find((s) => s.trainerId !== id && s.batchKey === batch.batchKey && s.date === it.date && s.status === 'scheduled' && overlaps(s, it)
        && (audience === 'batch' || s.audience === 'batch' || s.students.some((x) => ids.has(x.studentId))));
      if (other) { clashes.push({ date: it.date, reason: `${batch.batchName} already has "${other.topic}" with ${other.trainerName}, ${A.fmtSlot(other.startMin, other.endMin)}` }); continue; }
      if (trainer.workingDays && !A.daysInclude(trainer.workingDays, wd)) warnings.add(`${wd} is ${trainer.trainerName}'s week off`);
      const sh = A.trainerShift(trainer);
      if (sh.end > sh.start && (it.startMin < sh.start || it.endMin > sh.end)) warnings.add(`The class is outside ${trainer.trainerName}'s shift (${sh.label})`);
      if (isDate(batch.endDate) && batch.endDate < it.date) warnings.add(`${batch.batchName} ends on ${batch.endDate}`);
    }
    return { clashes, warnings: [...warnings] };
  }
  const clashError = (clashes, total) => httpErr(409, total === 1
    ? `Cannot schedule: ${clashes[0].reason}.`
    : `${clashes.length} of ${total} classes clash with the calendar.`, { code: 'SCHEDULE_CLASH', clashes: clashes.slice(0, 60), clashCount: clashes.length, freeCount: total - clashes.length });

  // ---- notifications -------------------------------------------------------
  const tellStudents = async (s, payload) => {
    const p = { type: 'schedule', createdBy: s.trainerName, ...payload };
    if (s.audience === 'students') { for (const x of s.students) await notifyStudent(x.studentId, p); } else await notifyBatch(s.batch, p);
  };
  const tellTrainer = (req, trainerId, trainerName, payload) => (req.user?.trainerId === trainerId ? null
    : pushNotification({ audience: 'trainer', recipientId: trainerId, recipientName: trainerName, type: 'schedule', createdBy: req.user?.name || '', ...payload }));
  const howToJoin = (s) => (s.provider === 'classroom' ? 'This is an offline class.' : 'Join from My Schedule when your trainer starts it.');
  const background = (fn) => { Promise.resolve().then(fn).catch((e) => console.warn('[class-schedule] notify:', e.message)); };

  // ---- routes --------------------------------------------------------------
  router.get('/scheduling/classes/options', async (req, res) => {
    try {
      const rights = await schedulingRights(req);
      const trainer = await trainerFor(req, rights, req.query.trainerId);
      const own = await batchesOf(trainer.trainerId);
      const ownKeys = new Set(own.map((b) => b.batchKey));
      const list = rights.team ? await Batch.find().lean() : own;
      res.json({
        trainerId: trainer.trainerId, trainerName: trainer.trainerName,
        batches: list.filter((b) => RUNNING.includes(String(b.status || '').toLowerCase()))
          .map((b) => ({ batch: b.batchName, course: b.course, mode: b.mode, scheduledTime: b.scheduledTime, days: b.days, trainerName: b.trainerName, own: ownKeys.has(b.batchKey) }))
          .sort((a, b) => (b.own - a.own) || a.batch.localeCompare(b.batch))
      });
    } catch (e) { fail(res, e); }
  });

  router.get('/scheduling/classes/students', async (req, res) => {
    try {
      const rights = await schedulingRights(req);
      const trainer = await trainerFor(req, rights, req.query.trainerId);
      const b = await batchFor(req, rights, trainer, req.query.batch);
      res.json((await batchRoster(b.batchName, trainer.trainerId)).filter((s) => s.studentId).map((s) => ({ studentId: String(s.studentId), name: s.name || '', course: s.course || '' })));
    } catch (e) { fail(res, e); }
  });

  router.post('/scheduling/classes', async (req, res) => {
    try {
      const rights = await schedulingRights(req);
      const body = req.body || {};
      const trainer = await trainerFor(req, rights, body.trainerId);
      const f = readFields(body);
      const batch = await batchFor(req, rights, trainer, body.batch);
      const students = await readStudents(body, batch.batchName, trainer.trainerId);
      const { dates, label } = repeatDates(f.date, body.repeat);
      const items = dates.map((date) => ({ date, startMin: f.startMin, endMin: f.endMin }));
      if (isOver(items[0])) throw httpErr(400, 'That time has already passed. Choose a later date or time.');

      const out = await withLock([`t:${trainer.trainerId}`, `b:${batch.batchKey}`], async () => {
        const { clashes, warnings } = await findClashes(trainer, batch, f.audience, students, items);
        const bad = new Set(clashes.map((c) => c.date));
        if (bad.size && (!body.skipClashes || bad.size === items.length)) throw clashError(clashes, items.length);
        const seriesId = items.length > 1 ? randomUUID() : '';
        const by = req.user?.name || '';
        const docs = await ScheduledClass.insertMany(items.filter((i) => !bad.has(i.date)).map((i) => ({
          ...f, ...i, course: f.course || batch.course || '', students, batch: batch.batchName, batchKey: batch.batchKey,
          trainerId: trainer.trainerId, trainerName: trainer.trainerName, seriesId, repeatLabel: label, createdBy: by, history: [{ by, text: 'Scheduled' }]
        })));
        return { docs, warnings, skipped: clashes };
      });
      const first = out.docs[0];
      const many = out.docs.length > 1;
      background(async () => {
        const msg = `${first.topic} (${SESSION_TYPES[first.sessionType]}) with ${first.trainerName}. ${many ? `${out.docs.length} classes, ${label.toLowerCase()}, starting ${whenOf(first)}` : whenOf(first)}.`;
        await tellStudents(first, { title: many ? `New class schedule: ${first.topic}` : `Class scheduled: ${first.topic}`, message: `${msg} ${howToJoin(first)}` });
        await tellTrainer(req, first.trainerId, first.trainerName, { title: `Class scheduled for you: ${first.batch}`, message: `${req.user?.name || 'Your leader'}: ${msg}` });
      });
      res.status(201).json({ created: out.docs.length, skipped: out.skipped, warnings: out.warnings, ids: out.docs.map((d) => String(d._id)), from: first.date });
    } catch (e) { fail(res, e); }
  });

  // The class named in the address, if this person may change it
  async function load(req, rights) {
    const s = mongoose.isValidObjectId(req.params.id) ? await ScheduledClass.findById(req.params.id) : null;
    if (!s) throw httpErr(404, 'This class is no longer on the calendar');
    if (!mayManage(rights, s.trainerId)) throw httpErr(403, 'This class is on another trainer\'s calendar.');
    return s;
  }
  async function notStarted(s) {
    if (s.status !== 'scheduled') throw httpErr(409, `This class is already ${s.status}.`);
    const sess = s.liveSessionId ? await LiveClassSession.findById(s.liveSessionId).select('isLive endedAt').lean() : null;
    if (sess) throw httpErr(409, sess.isLive && !sess.endedAt ? 'This class is running now. End it first.' : 'This class was already held.');
  }
  // This class, or this and the later ones of its repeating schedule
  const targets = (s, scope) => (scope === 'future' && s.seriesId
    ? ScheduledClass.find({ seriesId: s.seriesId, status: 'scheduled', liveSessionId: '', date: { $gte: s.date } }).sort({ date: 1 })
    : Promise.resolve([s]));

  router.put('/scheduling/classes/:id', async (req, res) => {
    try {
      const rights = await schedulingRights(req);
      const body = req.body || {};
      const probe = await load(req, rights);
      const trainer = await trainerFor(req, rights, body.trainerId || probe.trainerId);
      const f = readFields(body);
      const batch = await Batch.findOne({ batchKey: probe.batchKey }).lean();
      if (!batch) throw httpErr(404, `${probe.batch} no longer exists. Cancel this class instead.`);
      const students = await readStudents(body, batch.batchName, trainer.trainerId);
      const future = body.scope === 'future' && Boolean(probe.seriesId);
      if (future && f.date !== probe.date) throw httpErr(400, 'To move classes to another day, change one class at a time. The time can be changed for all later classes together.');

      const out = await withLock([`t:${trainer.trainerId}`, `t:${probe.trainerId}`, `b:${probe.batchKey}`], async () => {
        const s = await load(req, rights); // as it is now that nobody else can change it
        await notStarted(s);
        const docs = await targets(s, future ? 'future' : 'one');
        const items = docs.map((d) => ({ date: future ? d.date : f.date, startMin: f.startMin, endMin: f.endMin }));
        if (isOver(items[0])) throw httpErr(400, 'That time has already passed. Choose a later date or time.');
        const { clashes, warnings } = await findClashes(trainer, batch, f.audience, students, items, docs.map((d) => d._id));
        if (clashes.length) throw clashError(clashes, items.length);
        const before = { date: s.date, startMin: s.startMin, endMin: s.endMin, trainerId: s.trainerId, trainerName: s.trainerName, audience: s.audience, batch: s.batch, students: s.students.map((x) => ({ studentId: x.studentId, name: x.name })) };
        const changed = ['topic', 'course', 'description', 'sessionType', 'provider', 'audience'].some((k) => s[k] !== f[k])
          || before.students.map((x) => x.studentId).sort().join() !== students.map((x) => x.studentId).sort().join();
        const moved = before.date !== items[0].date || before.startMin !== f.startMin || before.endMin !== f.endMin;
        for (let i = 0; i < docs.length; i += 1) {
          const d = docs[i];
          const was = { date: d.date, startMin: d.startMin, endMin: d.endMin };
          const slotMoved = was.date !== items[i].date || was.startMin !== f.startMin || was.endMin !== f.endMin;
          if (slotMoved && d.audience === 'batch') d.releasedSlots.push(was);
          if (slotMoved || d.reminderMin !== f.reminderMin) d.reminderSentAt = null;
          d.set({ ...f, ...items[i], course: f.course || batch.course || '', students, trainerId: trainer.trainerId, trainerName: trainer.trainerName });
          d.history.push({ by: req.user?.name || '', text: slotMoved ? `Rescheduled from ${whenOf(was)}` : 'Details changed' });
          await d.save();
        }
        return { s: docs[0], n: docs.length, before, moved, changed, warnings };
      });
      const { s, n, before, moved, changed } = out;
      const newTrainer = before.trainerId !== s.trainerId;
      background(async () => {
        const all = n > 1 ? ` This and the later classes (${n}) are changed.` : '';
        const title = moved ? `Class rescheduled: ${s.topic}` : `Class updated: ${s.topic}`;
        const message = `${moved ? `Moved from ${whenOf(before)} to ${whenOf(s)}` : whenOf(s)} with ${s.trainerName}.${all} ${howToJoin(s)}`;
        if (moved || changed || newTrainer) {
          await tellStudents(s, { title, message });
          // Students taken off the class
          if (before.audience === 'students' && s.audience === 'students') {
            const now = new Set(s.students.map((x) => x.studentId));
            for (const x of before.students) if (!now.has(x.studentId)) await notifyStudent(x.studentId, { type: 'schedule', title: `Class removed: ${s.topic}`, message: `You no longer need to attend this class (${whenOf(before)}).`, createdBy: s.trainerName });
          }
          await tellTrainer(req, s.trainerId, s.trainerName, { title: newTrainer ? `Class scheduled for you: ${s.batch}` : `${s.batch}: ${title}`, message: `${s.topic}. ${message}` });
        }
        if (newTrainer) await tellTrainer(req, before.trainerId, before.trainerName, { title: `Class moved to ${s.trainerName}: ${s.batch}`, message: `${s.topic}, ${whenOf(before)}.${all}` });
      });
      res.json({ updated: n, warnings: out.warnings, from: s.date });
    } catch (e) { fail(res, e); }
  });

  router.post('/scheduling/classes/:id/cancel', async (req, res) => {
    try {
      const rights = await schedulingRights(req);
      const reason = text(req.body?.reason, 300);
      if (!reason) throw httpErr(400, 'Enter the reason. Students see it with the cancelled class.');
      const probe = await load(req, rights);
      const { s, n } = await withLock([`t:${probe.trainerId}`, `b:${probe.batchKey}`], async () => {
        const cur = await load(req, rights);
        await notStarted(cur);
        if (isOver(cur)) throw httpErr(409, 'This class time is over, so it can no longer be cancelled.');
        const docs = await targets(cur, req.body?.scope);
        await ScheduledClass.updateMany({ _id: { $in: docs.map((d) => d._id) } }, {
          $set: { status: 'cancelled', cancelReason: reason },
          $push: { history: { at: new Date(), by: req.user?.name || '', text: `Cancelled: ${reason}` } }
        });
        return { s: cur, n: docs.length };
      });
      background(async () => {
        const message = `${whenOf(s)} with ${s.trainerName}${n > 1 ? `, and the ${n - 1} later classes of this schedule` : ''}. Reason: ${reason}`;
        await tellStudents(s, { title: `Class cancelled: ${s.topic}`, message });
        await tellTrainer(req, s.trainerId, s.trainerName, { title: `Class cancelled: ${s.batch}`, message: `${s.topic}, ${message}` });
      });
      res.json({ cancelled: n });
    } catch (e) { fail(res, e); }
  });

  // Held without the live classroom (offline class, or taken elsewhere)
  router.post('/scheduling/classes/:id/complete', async (req, res) => {
    try {
      const s = await load(req, await schedulingRights(req));
      await notStarted(s);
      const now = A.zonedParts();
      if (s.date > now.date || (s.date === now.date && now.min < s.startMin)) throw httpErr(409, 'This class has not started yet.');
      await ScheduledClass.updateOne({ _id: s._id, status: 'scheduled' }, { $set: { status: 'completed' }, $push: { history: { at: new Date(), by: req.user?.name || '', text: 'Marked as completed' } } });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // ---- reminders -----------------------------------------------------------
  // Every minute: the chosen minutes before each class (when the trainer starts it, the live
  // classroom tells the students). Claimed in the database first, so two servers never send it twice.
  sendClassReminders = async () => {
    const now = A.zonedParts();
    const open = await ScheduledClass.find({
      date: now.date, status: 'scheduled', liveSessionId: '', startMin: { $gt: now.min, $lte: now.min + 60 }
    }).lean();
    const claim = async (s) => (await ScheduledClass.updateOne({ _id: s._id, status: 'scheduled', startMin: s.startMin, date: s.date, reminderSentAt: null }, { $set: { reminderSentAt: new Date() } })).modifiedCount > 0;
    let sent = 0;
    for (const s of open) {
      const left = s.startMin - now.min;
      if (left <= 0 || !s.reminderMin || left > s.reminderMin || s.reminderSentAt || !(await claim(s))) continue;
      const title = `Class in ${left} min: ${s.topic}`;
      await tellStudents(s, { title, message: `${A.fmtSlot(s.startMin, s.endMin)} with ${s.trainerName}. ${howToJoin(s)}` });
      await pushNotification({ audience: 'trainer', recipientId: s.trainerId, recipientName: s.trainerName, type: 'schedule', title, message: `${s.batch}, ${A.fmtSlot(s.startMin, s.endMin)}. Open it from your calendar.` });
      sent += 1;
    }
    return sent;
  };
}

let sendClassReminders = async () => 0;
export const runClassReminders = () => sendClassReminders();
export function startClassReminderWorker() {
  let running = false;
  setInterval(async () => {
    if (running || mongoose.connection.readyState !== 1) return;
    running = true;
    try { await sendClassReminders(); } catch (e) { console.warn('[class-reminder]', e.message); } finally { running = false; }
  }, 60 * 1000);
}
