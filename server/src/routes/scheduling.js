import { allocatedBatchOf, classBatchOf } from '../utils/studentBatch.js';
import mongoose from 'mongoose';
import { randomInt } from 'crypto';
import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import Student from '../models/Student.js';
import Demo from '../models/Demo.js';
import LiveClassSession from '../models/LiveClassSession.js';
import BookingLink from '../models/BookingLink.js';
import OneOnOneEnrollment from '../models/OneOnOneEnrollment.js';
import OneOnOneSession from '../models/OneOnOneSession.js';
import ClassJoinRequest from '../models/ClassJoinRequest.js';
import ClassCover from '../models/ClassCover.js';
import * as A from '../utils/trainerAvailability.js';
import { loadScheduled, scheduledStatus, sessionOf, sessionOpenTo, isForStudent, overlaps } from '../utils/classSchedule.js';
import { schedulingRights } from './classSchedule.js';
import { livekitConfigured, livekitUrl, livekitToken, endLivekitRoom, LIVEKIT_NOT_CONFIGURED } from '../utils/livekit.js';

// ============================================================================
// HEAD OF TRAINER — SCHEDULING (Wise-style)
//   Calendar        GET  /scheduling/calendar
//   Availability    GET  /scheduling/tags · POST /scheduling/availability
//   Consultations   /booking-links (Head) · /public/booking/:slug (candidate, no login)
//   1:1 Sessions    /one-on-one/* (Head) · /trainer/one-on-one/* (trainer) · /public/session/:code (student)
// ============================================================================

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randCode = (n = 10) => Array.from({ length: n }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
async function uniqueCode(Model, field, n = 10) {
  for (let i = 0; i < 8; i++) {
    const c = randCode(n);
    if (!(await Model.exists({ [field]: c }))) return c;
  }
  throw new Error('Could not generate a link, please try again');
}
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const toInt = (v, d) => (v !== '' && v !== null && Number.isFinite(Number(v)) ? Math.round(Number(v)) : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const norm = (s = '') => String(s).trim().toLowerCase();
const looseEq = (a, b) => { const x = norm(a), y = norm(b); return Boolean(x && y && (x === y || x.includes(y) || y.includes(x))); };
const digits = (p) => String(p || '').replace(/\D/g, '');
const httpErr = (status, message, extra) => Object.assign(new Error(message), { status, extra });
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message, ...(e.extra || {}) });
const DONE_DEMO = ['attended', 'missed', 'cancelled', 'no-show', 'noshow'];
const LIVE_WINDOW_MS = 4 * 36e5;
const TRAINER_FIELDS = 'trainerId trainerName branchName expertCourse courseKey specialization skills languages shift shiftStartMin shiftEndMin workingDays leaves scheduledClasses active';

// Set by registerSchedulingRoutes: which trainers are free for a demo
// ({ date, slots[], language, course, branch } → per-slot free / busy lists).
export let matchDemoTrainers = async () => ({ slots: {}, trainersWithoutLanguage: 0 });

export function registerSchedulingRoutes(router, deps) {
  const { createDemoRecord, ensureDemoClassroom, emailDemo, publicAppBase, pushNotification, sessionTrainerId, trainerOwnsRecord, isTrainerLeader, NOT_YOUR_RECORD, findPortalStudent, studentBatchOf } = deps;
  const requireLeader = (req) => { if (!isTrainerLeader(req)) throw httpErr(403, 'Only the Head of Trainer can do this.'); };
  const notify = (payload) => Promise.resolve().then(() => pushNotification(payload)).catch(() => {});

  // Timetable entries (Trainer.scheduledClasses) whose batch no longer runs:
  // the batch was deleted, completed/archived, or has no students left.
  async function staleBatchKeysFor(trainers) {
    const names = [...new Set(trainers.flatMap((t) => (t.scheduledClasses || []).map((c) => c.batch).filter(Boolean)))];
    if (!names.length) return new Set();
    const [allBatches, studentBatchNames] = await Promise.all([
      Batch.find().select('batchName status').lean(),
      Student.distinct('batchName', { batchName: { $nin: ['', null] } })
    ]);
    const running = new Set(allBatches.filter((b) => ['active', 'forming', ''].includes(norm(b.status))).map((b) => A.batchKey(b.batchName)));
    const ended = new Set(allBatches.filter((b) => !['active', 'forming', ''].includes(norm(b.status))).map((b) => A.batchKey(b.batchName)));
    const withStudents = new Set(studentBatchNames.map((n) => A.batchKey(n)));
    return new Set(names.map((n) => A.batchKey(n)).filter((k) => !running.has(k) && (ended.has(k) || !withStudents.has(k))));
  }

  // Remove those leftover entries from the trainers' records (demo matching and
  // the student timetable read them too). Runs in the background.
  function pruneStaleTimetables(trainers, staleKeys) {
    if (!staleKeys.size) return;
    for (const t of trainers) {
      const stale = (t.scheduledClasses || []).filter((c) => c.batch && staleKeys.has(A.batchKey(c.batch))).map((c) => c.batch);
      if (stale.length) {
        Trainer.updateOne({ trainerId: t.trainerId }, { $pull: { scheduledClasses: { batch: { $in: stale } } } })
          .then(() => console.log(`[scheduling] removed old timetable entries for ${t.trainerName}: ${stale.join(', ')}`))
          .catch(() => {});
      }
    }
  }

  async function loadCtx({ trainerIds, dates, trainers }) {
    const days = [...dates].sort();
    const [batches, demos, sessions, staleBatchKeys, scheduled] = await Promise.all([
      Batch.find({ trainerId: { $in: trainerIds } }).select('batchName course trainerId scheduledTime days startDate endDate createdAt status').lean(),
      Demo.find({ preferredDate: { $in: dates }, status: { $in: ['booked', 'confirmed'] } }).select('trainerId preferredDate timeSlot time status').lean(),
      OneOnOneSession.find({ date: { $in: dates }, status: { $in: ['scheduled', 'live'] } }).select('trainerId date startMin endMin status studentName').lean(),
      trainers ? staleBatchKeysFor(trainers) : Promise.resolve(new Set()),
      days.length ? loadScheduled(days[0], days[days.length - 1]) : []
    ]);
    return { batches, demos, sessions, staleBatchKeys, scheduled };
  }
  const activeTrainers = () => Trainer.find({ active: { $ne: false } }).select(TRAINER_FIELDS).lean();

  // --------------------------------------------------------------------------
  // DEMO BOOKING — which trainers speak the candidate's language and are free
  // at the chosen date + time slot (shift, week off, leave, classes, other
  // demos, 1:1 sessions). A demo group at the same slot with room counts as free.
  // --------------------------------------------------------------------------
  matchDemoTrainers = async ({ date, slots = [], language = '', course = '', branch = '' }) => {
    const slotList = [...new Set((Array.isArray(slots) ? slots : [slots]).map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 12);
    if (!isDate(date) || !slotList.length) return { slots: {}, trainersWithoutLanguage: 0 };
    const all = await activeTrainers();
    const trainersWithoutLanguage = all.filter((t) => !(t.languages || []).length).length;
    const languages = String(language || '').split(',').map((l) => l.trim()).filter(Boolean); // any of them
    const trainers = languages.length ? all.filter((t) => A.matchesTags(t, { languages })) : all;
    const ctx = await loadCtx({ trainerIds: trainers.map((t) => t.trainerId), dates: [date], trainers });
    const out = {};
    for (const slot of slotList) {
      const r = A.parseRange(slot, 90);
      if (!r) { out[slot] = { available: [], busy: [], unparsed: true }; continue; }
      const available = [];
      const busy = [];
      for (const t of trainers) {
        const chk = A.checkTrainerFree(t, date, r.startMin, r.endMin, ctx, { demoSlotKey: slot });
        const tg = A.trainerTags(t);
        const row = {
          trainerId: t.trainerId, trainerName: t.trainerName, branchName: t.branchName || '',
          languages: t.languages || [],
          courseMatch: Boolean(course) && A.matchesTags(t, { courses: [course] }),
          sameBranch: Boolean(branch) && looseEq(t.branchName, branch),
          expertCourse: t.expertCourse || tg.courses[0] || ''
        };
        if (chk.free) available.push({ ...row, joinsGroup: Boolean(chk.joinsGroup) });
        else busy.push({ trainerId: row.trainerId, trainerName: row.trainerName, branchName: row.branchName, reason: chk.reason });
      }
      available.sort((a, b) => (b.courseMatch - a.courseMatch) || (b.sameBranch - a.sameBranch) || (b.joinsGroup - a.joinsGroup) || String(a.trainerName).localeCompare(String(b.trainerName)));
      out[slot] = { available, busy, startMin: r.startMin, endMin: r.endMin };
    }
    return { slots: out, trainersWithoutLanguage, languageTrainers: trainers.length };
  };

  router.post('/demos/trainer-availability', async (req, res) => {
    try {
      const { date, slots, timeSlot, language, course, branch } = req.body || {};
      if (!isDate(date)) throw httpErr(400, 'Pick a valid date');
      res.json(await matchDemoTrainers({ date, slots: slots || [timeSlot], language, course, branch }));
    } catch (e) { fail(res, e); }
  });

  // --------------------------------------------------------------------------
  // CALENDAR — classes (held / missed / upcoming), demos, 1:1 sessions
  // --------------------------------------------------------------------------
  // --------------------------------------------------------------------------
  // CLASS COVER — trainer on approved leave: their classes go to free trainers
  //   GET    /scheduling/leave-covers?trainerId&from&to   classes in the leave + free trainers per class
  //   POST   /scheduling/leave-covers                     assign a substitute to one class
  //   DELETE /scheduling/leave-covers/:id                 remove the substitute
  //   GET    /trainer/my-covers                           substitute: classes I cover (today onwards)
  // --------------------------------------------------------------------------
  router.get('/scheduling/leave-covers', async (req, res) => {
    try {
      requireLeader(req);
      const trainerId = String(req.query.trainerId || '');
      if (!trainerId || !isDate(req.query.from)) throw httpErr(400, 'trainerId and from are required');
      const from = req.query.from;
      const to = isDate(req.query.to) && req.query.to >= from ? req.query.to : from;
      const today = A.zonedParts().date;
      const dates = A.dateRange(from < today ? today : from, to, 31).filter((d) => d >= today);
      const all = await activeTrainers();
      const t = all.find((x) => x.trainerId === trainerId) || await Trainer.findOne({ trainerId }).select(TRAINER_FIELDS).lean();
      if (!t) throw httpErr(404, 'Trainer not found');
      if (!dates.length) return res.json({ trainerId, trainerName: t.trainerName, classes: [] });
      const ctx = await loadCtx({ trainerIds: all.map((x) => x.trainerId), dates, trainers: all });
      const existing = await ClassCover.find({ date: { $in: dates } }).lean();
      const classes = [];
      for (const d of dates) {
        for (const o of A.trainerDayBusy(t, d, ctx).filter((b) => b.type === 'class')) {
          const key = A.batchKey(o.batch);
          const cover = existing.find((c) => c.date === d && c.originalTrainerId === trainerId && c.batchKey === key);
          const available = [];
          for (const x of all) {
            if (x.trainerId === trainerId) continue;
            const chk = A.checkTrainerFree(x, d, o.startMin, o.endMin, ctx);
            if (!chk.free) continue;
            // already covering another class at that time
            if (existing.some((c) => c.date === d && c.coverTrainerId === x.trainerId && c.batchKey !== key
              && Math.max(c.startMin ?? 0, o.startMin) < Math.min(c.endMin ?? 1440, o.endMin))) continue;
            available.push({
              trainerId: x.trainerId, trainerName: x.trainerName, branchName: x.branchName || '',
              courseMatch: Boolean(o.course) && A.matchesTags(x, { courses: [o.course] }),
              sameBranch: looseEq(x.branchName, t.branchName)
            });
          }
          available.sort((a, b) => (b.courseMatch - a.courseMatch) || (b.sameBranch - a.sameBranch) || String(a.trainerName).localeCompare(String(b.trainerName)));
          classes.push({
            date: d, batch: o.batch, course: o.course || '', startMin: o.startMin, endMin: o.endMin, time: A.fmtSlot(o.startMin, o.endMin),
            cover: cover ? { id: String(cover._id), trainerId: cover.coverTrainerId, trainerName: cover.coverTrainerName } : null,
            available
          });
        }
      }
      res.json({ trainerId, trainerName: t.trainerName, branchName: t.branchName || '', classes });
    } catch (e) { fail(res, e); }
  });

  router.post('/scheduling/leave-covers', async (req, res) => {
    try {
      requireLeader(req);
      const { trainerId = '', date = '', batch = '', course = '', coverTrainerId = '', leaveId = '' } = req.body || {};
      if (!trainerId || !isDate(date) || !String(batch).trim() || !coverTrainerId) throw httpErr(400, 'trainerId, date, batch and coverTrainerId are required');
      if (coverTrainerId === trainerId) throw httpErr(400, 'Pick a different trainer');
      const [orig, sub] = await Promise.all([
        Trainer.findOne({ trainerId }).select('trainerName').lean(),
        Trainer.findOne({ trainerId: coverTrainerId }).select('trainerName').lean()
      ]);
      if (!orig || !sub) throw httpErr(404, 'Trainer not found');
      const startMin = toInt(req.body.startMin, null);
      const endMin = toInt(req.body.endMin, null);
      const doc = await ClassCover.findOneAndUpdate(
        { date, originalTrainerId: trainerId, batchKey: A.batchKey(batch) },
        { $set: {
          batch: String(batch).trim(), course: String(course || ''), startMin, endMin,
          originalTrainerName: orig.trainerName, coverTrainerId, coverTrainerName: sub.trainerName,
          leaveId: String(leaveId || ''), assignedBy: req.user?.name || ''
        } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      const when = `${date}${Number.isFinite(startMin) && Number.isFinite(endMin) ? ` ${A.fmtSlot(startMin, endMin)}` : ''}`;
      notify({ audience: 'trainer', recipientName: sub.trainerName, type: 'class',
        title: `You are taking ${doc.batch} on ${date}`,
        message: `${orig.trainerName} is on leave. Please take ${doc.batch} (${when}). It is in your Live Classes list that day.`,
        createdBy: req.user?.name || '' });
      notify({ audience: 'trainer', recipientName: orig.trainerName, type: 'class',
        title: `${doc.batch} on ${date} moved to ${sub.trainerName}`,
        message: `While you are on leave, ${sub.trainerName} takes ${doc.batch} (${when}).`,
        createdBy: req.user?.name || '' });
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.delete('/scheduling/leave-covers/:id', async (req, res) => {
    try {
      requireLeader(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid id');
      const doc = await ClassCover.findByIdAndDelete(req.params.id);
      if (doc) notify({ audience: 'trainer', recipientName: doc.coverTrainerName, type: 'class',
        title: `${doc.batch} on ${doc.date} no longer with you`, message: 'The substitute class was removed.', createdBy: req.user?.name || '' });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  router.get('/trainer/my-covers', async (req, res) => {
    try {
      const me = String(sessionTrainerId(req) || '');
      if (!me) return res.json([]);
      const today = A.zonedParts().date;
      res.json(await ClassCover.find({ coverTrainerId: me, date: { $gte: today } }).sort({ date: 1, startMin: 1 }).lean());
    } catch (e) { fail(res, e); }
  });

  router.get('/scheduling/calendar', async (req, res) => {
    try {
      const today = A.zonedParts();
      let from = isDate(req.query.from) ? req.query.from : today.date;
      let to = isDate(req.query.to) ? req.query.to : A.addDays(from, 6);
      if (to < from) [from, to] = [to, from];
      const dates = A.dateRange(from, to, 62);
      to = dates[dates.length - 1];
      const trainerId = String(req.query.trainerId || '');
      const branch = String(req.query.branch || '');
      const course = String(req.query.course || '');
      const types = String(req.query.types || 'class,demo,one_on_one').split(',');

      let trainers = await activeTrainers();
      if (trainerId) trainers = trainers.filter((t) => t.trainerId === trainerId);
      if (branch) trainers = trainers.filter((t) => A.matchesTags(t, { branches: [branch] }));
      const ids = trainers.map((t) => t.trainerId);
      const byId = new Map(trainers.map((t) => [t.trainerId, t]));

      // Everything that does not depend on another answer is asked for at the same time
      const [staleBatchKeys, scheduled, rights, covers, batches, demos, sessions] = await Promise.all([
        staleBatchKeysFor(trainers),
        loadScheduled(from, to),
        schedulingRights(req),
        // Classes of trainers on leave that another trainer takes (substitute)
        ClassCover.find({ date: { $gte: from, $lte: to }, $or: [{ originalTrainerId: { $in: ids } }, { coverTrainerId: { $in: ids } }] }).lean(),
        Batch.find({ trainerId: { $in: ids } }).select('batchName course trainerId scheduledTime days startDate endDate createdAt status').lean(),
        Demo.find({ preferredDate: { $gte: from, $lte: to } }).select('candidateName course trainerId trainer preferredDate timeSlot time status bookingLinkId').lean(),
        OneOnOneSession.find({ date: { $gte: from, $lte: to }, trainerId: { $in: ids } }).lean()
      ]);
      if (isTrainerLeader(req)) pruneStaleTimetables(trainers, staleBatchKeys);
      const coverOf = new Map(covers.map((c) => [`${c.date}|${c.originalTrainerId}|${c.batchKey}`, c]));
      const coverFor = (s) => { const c = coverOf.get(`${s.date}|${s.trainerId}|${s.batchKey}`); return c && (!Number.isFinite(c.startMin) || overlaps({ startMin: c.startMin, endMin: c.endMin ?? 1440 }, s)) ? c : null; };
      const mayManage = (id) => rights.all || rights.ids.has(id);
      const liveIds = [...new Set([...ids, ...covers.map((c) => c.coverTrainerId)])];
      const live = await LiveClassSession.find({
        trainerId: { $in: liveIds },
        startedAt: { $gte: new Date(`${A.addDays(from, -1)}T00:00:00Z`), $lte: new Date(`${A.addDays(to, 1)}T23:59:59Z`) }
      }).select('trainerId trainerName batch course topic startedAt endedAt isLive meetingSource scheduledClassId').lean();

      const events = [];
      if (types.includes('class')) {
        const held = live
          .map((l) => ({ ...l, z: A.zonedParts(new Date(l.startedAt)) }))
          .filter((l) => l.z.date >= from && l.z.date <= to);
        const used = new Set();
        // Classes scheduled on the calendar (topic, link, chosen students …)
        for (const s of scheduled) {
          if (s.date < from || s.date > to) continue;
          const cover = coverFor(s);
          if (!byId.has(s.trainerId) && !(cover && byId.has(cover.coverTrainerId))) continue;
          const match = sessionOf(s, held);
          if (match) used.add(String(match._id));
          const onLeave = s.status === 'scheduled' && !match && A.trainerOnLeave(byId.get(s.trainerId) || {}, s.date);
          const status = onLeave && !cover ? 'leave' : scheduledStatus(s, match, today);
          const canManage = mayManage(s.trainerId);
          events.push({
            id: `s-${s._id}`, type: 'class', date: s.date, startMin: match ? match.z.min : s.startMin, endMin: s.endMin,
            title: s.batch, course: s.course || '', topic: s.topic, status,
            trainerId: cover ? cover.coverTrainerId : s.trainerId, trainerName: cover ? cover.coverTrainerName : s.trainerName,
            ...(cover ? { coverId: String(cover._id), coverFor: s.trainerName, coverForId: s.trainerId } : {}),
            ...(onLeave && !cover ? { needsCover: true, leaveTrainerId: s.trainerId } : {}),
            sessionId: match ? String(match._id) : '', canObserve: Boolean(match && status === 'live' && match.meetingSource === 'livekit'),
            scheduledStartMin: s.startMin, scheduledClassId: String(s._id), scheduledTrainerId: s.trainerId, canManage,
            sessionType: s.sessionType, description: s.description, provider: s.provider, audience: s.audience, students: s.students,
            reminderMin: s.reminderMin, seriesId: s.seriesId, repeatLabel: s.repeatLabel, cancelReason: s.cancelReason,
            ...(canManage ? { history: s.history } : {})
          });
        }
        // Sessions of scheduled classes are never the batch's own class
        held.filter((l) => l.scheduledClassId && scheduled.some((s) => String(s._id) === l.scheduledClassId)).forEach((l) => used.add(String(l._id)));
        for (const t of trainers) {
          for (const d of dates) {
            const onLeave = A.trainerOnLeave(t, d);
            for (const o of A.trainerDayBusy(t, d, { batches, staleBatchKeys, scheduled }).filter((b) => b.type === 'class' && !b.scheduledId)) {
              const cover = coverOf.get(`${d}|${t.trainerId}|${A.batchKey(o.batch)}`);
              const match = held.find((l) => !used.has(String(l._id)) && (l.trainerId === t.trainerId || (cover && l.trainerId === cover.coverTrainerId)) && l.z.date === d && looseEq(l.batch, o.batch));
              if (match) used.add(String(match._id));
              let status = 'scheduled';
              if (match) status = match.isLive && !match.endedAt ? 'live' : 'done';
              else if (onLeave && !cover) status = 'leave';
              else if (d < today.date || (d === today.date && today.min > o.endMin)) status = 'missed';
              events.push({
                id: `c-${t.trainerId}-${d}-${o.startMin}-${o.batch}`, type: 'class', date: d,
                startMin: match ? match.z.min : o.startMin, endMin: o.endMin,
                title: o.batch || o.label, course: o.course || '',
                trainerId: cover ? cover.coverTrainerId : t.trainerId, trainerName: cover ? cover.coverTrainerName : t.trainerName, status,
                ...(cover ? { coverId: String(cover._id), coverFor: t.trainerName, coverForId: t.trainerId } : {}),
                ...(onLeave && !cover ? { needsCover: true, leaveTrainerId: t.trainerId } : {}),
                sessionId: match ? String(match._id) : '', canObserve: Boolean(match && status === 'live' && match.meetingSource === 'livekit'),
                scheduledStartMin: o.startMin, topic: match?.topic || ''
              });
            }
          }
        }
        for (const c of covers) {
          if (byId.has(c.originalTrainerId) || !byId.has(c.coverTrainerId) || !dates.includes(c.date)) continue;
          if (scheduled.some((s) => coverFor(s) === c)) continue; // shown above
          const match = held.find((l) => !used.has(String(l._id)) && l.trainerId === c.coverTrainerId && l.z.date === c.date && looseEq(l.batch, c.batch));
          if (match) used.add(String(match._id));
          const endMin = Number.isFinite(c.endMin) ? c.endMin : (Number.isFinite(c.startMin) ? c.startMin + 120 : 0);
          let status = 'scheduled';
          if (match) status = match.isLive && !match.endedAt ? 'live' : 'done';
          else if (c.date < today.date || (c.date === today.date && today.min > endMin)) status = 'missed';
          events.push({
            id: `v-${c._id}`, type: 'class', date: c.date, startMin: match ? match.z.min : (c.startMin || 0), endMin,
            title: c.batch, course: c.course || '', trainerId: c.coverTrainerId, trainerName: c.coverTrainerName, status,
            coverId: String(c._id), coverFor: c.originalTrainerName, coverForId: c.originalTrainerId,
            sessionId: match ? String(match._id) : '', canObserve: Boolean(match && status === 'live' && match.meetingSource === 'livekit'),
            scheduledStartMin: c.startMin, topic: match?.topic || ''
          });
        }
        for (const l of held) {
          if (used.has(String(l._id))) continue;
          events.push({
            id: `l-${l._id}`, type: 'class', date: l.z.date, startMin: l.z.min, endMin: l.z.min + 120,
            title: l.batch || l.topic || 'Class', course: l.course || '', trainerId: l.trainerId,
            trainerName: l.trainerName || byId.get(l.trainerId)?.trainerName || '', status: l.isLive && !l.endedAt ? 'live' : 'done',
            sessionId: String(l._id), canObserve: Boolean(l.isLive && !l.endedAt && l.meetingSource === 'livekit'), topic: l.topic || '', unscheduled: true
          });
        }
      }

      if (types.includes('demo')) {
        const groups = new Map();
        for (const d of demos) {
          if (d.trainerId && !byId.has(d.trainerId)) continue;
          if (!d.trainerId && (trainerId || branch)) continue;
          const slot = d.timeSlot || d.time || '';
          const key = `${d.trainerId || '-'}|${d.preferredDate}|${slot}`;
          if (!groups.has(key)) groups.set(key, { list: [], d, slot });
          groups.get(key).list.push(d);
        }
        for (const [key, g] of groups) {
          const r = A.parseRange(g.slot, 60) || { startMin: 0, endMin: 60 };
          const st = g.list.map((x) => norm(x.status));
          let status = 'booked';
          if (st.every((s) => s === 'attended')) status = 'done';
          else if (st.every((s) => DONE_DEMO.includes(s))) status = st.some((s) => s === 'attended') ? 'done' : 'missed';
          else if (st.some((s) => s === 'confirmed')) status = 'confirmed';
          events.push({
            id: `d-${key}`, type: 'demo', date: g.d.preferredDate, startMin: r.startMin, endMin: r.endMin,
            title: g.list.length > 1 ? `DEMO · ${g.list.length} candidates` : `DEMO · ${g.d.candidateName || ''}`,
            course: g.d.course || '', trainerId: g.d.trainerId || '', trainerName: g.d.trainer || byId.get(g.d.trainerId)?.trainerName || 'Unassigned',
            status, count: g.list.length, candidates: g.list.map((x) => x.candidateName)
          });
        }
      }

      if (types.includes('one_on_one')) {
        for (const s of sessions) {
          events.push({
            id: `o-${s._id}`, type: 'one_on_one', date: s.date, startMin: s.startMin, endMin: s.endMin,
            title: `1:1 · ${s.studentName || 'Student'}`, course: s.course || '', trainerId: s.trainerId, trainerName: s.trainerName,
            status: { completed: 'done', no_show: 'missed', cancelled: 'cancelled', live: 'live' }[s.status] || 'scheduled'
          });
        }
      }

      const filtered = course ? events.filter((e) => looseEq(e.course, course) || looseEq(e.title, course)) : events;
      filtered.sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date < b.date ? -1 : 1));
      res.json({
        from, to, today: today.date, nowMin: today.min, events: filtered,
        // May this person schedule on the calendar shown, and for which trainers
        canSchedule: trainers.some((t) => mayManage(t.trainerId)),
        scheduleFor: rights.team ? trainers.filter((t) => mayManage(t.trainerId)).map((t) => t.trainerId) : [...rights.ids],
        trainers: trainers.map((t) => ({ trainerId: t.trainerId, trainerName: t.trainerName, branchName: t.branchName || '' }))
      });
    } catch (e) { fail(res, e); }
  });

  // --------------------------------------------------------------------------
  // STUDENT — My Schedule: batch classes, 1:1 sessions and demos
  // --------------------------------------------------------------------------

  // =========================================================================
  // Course class calendar + "request to join" another batch's class
  //   Student sees every running batch of THEIR course (classes by date, live
  //   now, trainer, mode). To attend another batch's class they send a request;
  //   that batch's trainer accepts / rejects; both sides get notifications. Only
  //   an accepted request lets them into that batch's live class on that date.
  // =========================================================================
  const courseKeyOf = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const sameCourse = (a, b) => {
    const x = courseKeyOf(a), y = courseKeyOf(b);
    if (!x || !y) return false;
    if (x === y) return true;
    return Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x));
  };
  const RUNNING = ['active', 'forming', ''];
  const studentNotify = (st, payload) => notify({ audience: 'student', recipientId: String(st.studentId), studentId: String(st.studentId), ...payload });

  // Class occurrences of one batch on each date (batch timing / days / start-end dates)
  // scheduled: classes on the Trainer Calendar. Those for the whole batch are added (as `sc`) and
  // take the place of the batch's own class at that time
  function batchClassesOn(b, dates, scheduled = []) {
    const key = A.batchKey(b.batchName);
    const out = scheduled.filter((s) => s.audience === 'batch' && s.batchKey === key && dates.includes(s.date))
      .map((s) => ({ date: s.date, startMin: s.startMin, endMin: s.endMin, sc: s }));
    const r = A.parseRange(b.scheduledTime);
    if (!r) return out;
    const start = String(b.startDate || '').slice(0, 10) || (b.createdAt ? A.zonedParts(new Date(b.createdAt)).date : '');
    for (const d of dates) {
      if (start && start > d) continue;
      if (b.endDate && String(b.endDate).slice(0, 10) < d) continue;
      if (!A.daysInclude(b.days, A.weekdayOf(d))) continue;
      if (A.regularReplaced(scheduled, key, d, r)) continue;
      out.push({ date: d, startMin: r.startMin, endMin: r.endMin });
    }
    return out;
  }

  async function portalStudentFor(req) {
    const isStudent = req.user?.department === 'student';
    const st = await findPortalStudent({
      studentId: isStudent ? req.user.studentId : (req.query.studentId || req.body?.studentId),
      email: isStudent ? req.user.email : (req.query.email || req.body?.email)
    });
    if (!st) throw httpErr(404, 'Student record not found');
    return st;
  }

  router.get('/student-portal/course-calendar', async (req, res) => {
    try {
      const st = await portalStudentFor(req);
      const today = A.zonedParts();
      let from = isDate(req.query.from) ? req.query.from : today.date;
      let to = isDate(req.query.to) ? req.query.to : A.addDays(from, 6);
      if (to < from) [from, to] = [to, from];
      const dates = A.dateRange(from, to, 31);
      to = dates[dates.length - 1];
      const myBatch = allocatedBatchOf(st);
      const course = st.course || '';
      if (!course) return res.json({ course: '', myBatch, from, to, events: [], requests: [] });

      const batches = (await Batch.find({}).select('batchName course trainerId trainerName scheduledTime days startDate endDate createdAt status mode branch language').lean())
        .filter((b) => RUNNING.includes(norm(b.status)) && sameCourse(b.course, course));
      const trainerIds = [...new Set(batches.map((b) => b.trainerId).filter(Boolean))];
      const trainers = trainerIds.length ? await Trainer.find({ trainerId: { $in: trainerIds } }).select('trainerId trainerName branchName leaves languages').lean() : [];
      const tById = new Map(trainers.map((t) => [t.trainerId, t]));
      const names = batches.map((b) => b.batchName);
      const [scheduled, held, myReqs] = await Promise.all([
        loadScheduled(from, to),
        names.length ? LiveClassSession.find({
          batch: { $in: names },
          startedAt: { $gte: new Date(`${A.addDays(from, -1)}T00:00:00Z`), $lte: new Date(`${A.addDays(to, 1)}T23:59:59Z`) }
        }).select('batch topic trainerName startedAt endedAt isLive scheduledClassId onlyStudents').lean() : [],
        ClassJoinRequest.find({ studentId: st.studentId, date: { $gte: A.addDays(today.date, -30) } }).sort({ date: -1, createdAt: -1 }).lean()
      ]);
      const heldBy = new Map();
      held.filter((l) => !(l.onlyStudents || []).length).forEach((l) => {
        const z = A.zonedParts(new Date(l.startedAt));
        const k = `${A.batchKey(l.batch)}|${z.date}`;
        if (!heldBy.has(k)) heldBy.set(k, []);
        heldBy.get(k).push({ ...l, z });
      });
      const reqBy = new Map(myReqs.filter((r) => r.status !== 'cancelled').map((r) => [`${r.batchKey}|${r.date}`, r]));

      const events = [];
      for (const b of batches) {
        const t = tById.get(b.trainerId) || {};
        const mine = Boolean(myBatch) && A.batchKey(b.batchName) === A.batchKey(myBatch);
        for (const o of batchClassesOn(b, dates, scheduled)) {
          const k = `${A.batchKey(b.batchName)}|${o.date}`;
          const sessions = (heldBy.get(k) || []).filter((l) => (o.sc ? l.scheduledClassId === String(o.sc._id) : !l.scheduledClassId));
          const liveSess = sessions.find((l) => l.isLive && !l.endedAt && Date.now() - new Date(l.startedAt).getTime() < LIVE_WINDOW_MS);
          const doneSess = sessions.find((l) => l.endedAt || !l.isLive);
          let status = 'scheduled';
          if (liveSess) status = 'live';
          else if (doneSess) status = 'done';
          else if (o.sc) { const s = scheduledStatus(o.sc, null, today); status = s === 'missed' ? 'over' : s; }
          else if (A.trainerOnLeave(t, o.date)) status = 'leave';
          else if (o.date < today.date || (o.date === today.date && today.min > o.endMin)) status = 'over';
          const r = reqBy.get(k);
          events.push({
            id: `${A.batchKey(b.batchName)}-${o.date}${o.sc ? `-${o.sc._id}` : ''}`,
            batch: b.batchName, course: b.course, trainerId: o.sc?.trainerId || b.trainerId, trainerName: o.sc?.trainerName || b.trainerName || t.trainerName || '',
            branch: b.branch || t.branchName || '', mode: b.mode || '',
            // Teaching language: the batch's own, else the languages its trainer teaches in
            languages: b.language ? [String(b.language)] : (Array.isArray(t.languages) ? t.languages.map(String) : []),
            date: o.date, startMin: o.startMin, endMin: o.endMin,
            slot: A.fmtSlot(o.startMin, o.endMin), status, topic: (liveSess || doneSess)?.topic || o.sc?.topic || '',
            isMine: mine,
            ...(o.sc ? { provider: o.sc.provider, sessionType: o.sc.sessionType } : {}),
            request: r ? { id: String(r._id), status: r.status, reply: r.reply || '', message: r.message || '' } : null,
            canRequest: !mine && !r && ['scheduled', 'live'].includes(status)
          });
        }
      }
      events.sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date < b.date ? -1 : 1));
      res.json({
        course, myBatch, from, to, today: today.date,
        batchCount: batches.length,
        events,
        requests: myReqs.slice(0, 40).map((r) => ({
          id: String(r._id), batch: r.batch, trainerName: r.trainerName, date: r.date,
          slot: Number.isFinite(r.startMin) && Number.isFinite(r.endMin) ? A.fmtSlot(r.startMin, r.endMin) : '',
          status: r.status, message: r.message, reply: r.reply, decidedAt: r.decidedAt, createdAt: r.createdAt, joinedAt: r.joinedAt
        }))
      });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.post('/student-portal/class-requests', async (req, res) => {
    try {
      const st = await portalStudentFor(req);
      const batchName = String(req.body?.batch || '').trim();
      const date = String(req.body?.date || '');
      const message = String(req.body?.message || '').trim().slice(0, 500);
      if (!batchName || !isDate(date)) throw httpErr(400, 'Pick a class from the calendar');
      const today = A.zonedParts();
      if (date < today.date) throw httpErr(400, 'That class is already over');
      const b = await Batch.findOne({ batchKey: A.batchKey(batchName) }).lean() || await Batch.findOne({ batchName }).lean();
      if (!b || !RUNNING.includes(norm(b.status))) throw httpErr(404, 'This batch is not running');
      if (!sameCourse(b.course, st.course)) throw httpErr(403, 'You can only join classes of your own course');
      const myBatch = allocatedBatchOf(st);
      if (myBatch && A.batchKey(myBatch) === A.batchKey(b.batchName)) throw httpErr(400, 'This is your own batch — just join from Classes');
      const occ = batchClassesOn(b, [date], await loadScheduled(date))
        .filter((o) => !o.sc || o.sc.status === 'scheduled')
        .sort((x, y) => (date === today.date ? (today.min > x.endMin) - (today.min > y.endMin) : 0) || x.startMin - y.startMin)[0];
      if (!occ) throw httpErr(400, 'This batch has no class on that day');
      if (date === today.date && today.min > occ.endMin) throw httpErr(400, 'That class is already over');
      const dup = await ClassJoinRequest.findOne({ studentId: st.studentId, batchKey: A.batchKey(b.batchName), date, status: { $in: ['pending', 'accepted'] } });
      if (dup) throw httpErr(409, `You already ${dup.status === 'accepted' ? 'have approval' : 'requested'} for this class`);
      // Fair-use: at most 5 open requests at a time
      const open = await ClassJoinRequest.countDocuments({ studentId: st.studentId, status: 'pending', date: { $gte: today.date } });
      if (open >= 5) throw httpErr(429, 'You have 5 requests waiting already. Please wait for the trainers to reply.');
      const t = b.trainerId ? await Trainer.findOne({ trainerId: b.trainerId }).select('trainerName branchName').lean() : null;
      const doc = await ClassJoinRequest.create({
        studentId: st.studentId, studentName: st.name || '', studentBatch: myBatch || '', course: st.course || '',
        batch: b.batchName, batchKey: A.batchKey(b.batchName), trainerId: b.trainerId || '', trainerName: b.trainerName || t?.trainerName || '',
        branch: b.branch || t?.branchName || '', mode: b.mode || '', date, startMin: occ.startMin, endMin: occ.endMin, message
      });
      const when = `${date} · ${A.fmtSlot(occ.startMin, occ.endMin)}`;
      if (doc.trainerId) {
        notify({
          audience: 'trainer', recipientId: doc.trainerId, recipientName: doc.trainerName, type: 'class_request',
          title: `Join request: ${st.name} → ${doc.batch}`.slice(0, 180),
          message: `${st.name}${myBatch ? ` (${myBatch})` : ''} asks to join your ${doc.batch} class on ${when}.${message ? ` Reason: ${message}` : ''} Open Class Session Room → Join requests to accept or reject.`.slice(0, 500),
          studentId: st.studentId, createdBy: st.name
        });
      }
      studentNotify(st, { type: 'class_request', title: `Request sent: ${doc.batch}`, message: `Your request to join ${doc.trainerName || 'the trainer'}'s ${doc.batch} class on ${when} is waiting for approval.`, createdBy: st.name });
      res.status(201).json({ id: String(doc._id), status: doc.status });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });

  router.delete('/student-portal/class-requests/:id', async (req, res) => {
    try {
      const st = await portalStudentFor(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid request');
      const doc = await ClassJoinRequest.findById(req.params.id);
      if (!doc || doc.studentId !== st.studentId) throw httpErr(404, 'Request not found');
      if (!['pending', 'accepted'].includes(doc.status)) throw httpErr(400, 'This request is already closed');
      const wasAccepted = doc.status === 'accepted';
      doc.status = 'cancelled';
      await doc.save();
      if (doc.trainerId) {
        notify({
          audience: 'trainer', recipientId: doc.trainerId, recipientName: doc.trainerName, type: 'class_request',
          title: `Request withdrawn: ${st.name}`, message: `${st.name} withdrew ${wasAccepted ? 'their approved' : 'the'} request to join ${doc.batch} on ${doc.date}.`,
          studentId: st.studentId, createdBy: st.name
        });
      }
      res.json({ success: true });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });

  // Trainer: join requests for my batches (leaders may pass ?trainerId= or ?all=1)
  router.get('/trainer/class-requests', async (req, res) => {
    try {
      const me = sessionTrainerId(req);
      const leader = isTrainerLeader(req);
      const q = {};
      if (leader && req.query.all === '1') { /* every trainer */ }
      else if (leader && req.query.trainerId) q.trainerId = String(req.query.trainerId);
      else if (me) q.trainerId = me;
      else return res.json([]);
      const today = A.zonedParts().date;
      if (req.query.status === 'pending') { q.status = 'pending'; q.date = { $gte: today }; }
      else q.date = { $gte: A.addDays(today, -14) };
      const list = await ClassJoinRequest.find(q).sort({ status: 1, date: 1, startMin: 1, createdAt: 1 }).limit(300).lean();
      res.json(list.map((r) => ({
        id: String(r._id), studentId: r.studentId, studentName: r.studentName, studentBatch: r.studentBatch, course: r.course,
        batch: r.batch, trainerId: r.trainerId, trainerName: r.trainerName, date: r.date,
        slot: Number.isFinite(r.startMin) && Number.isFinite(r.endMin) ? A.fmtSlot(r.startMin, r.endMin) : '',
        status: r.date < today && r.status === 'pending' ? 'expired' : r.status,
        message: r.message, reply: r.reply, decidedBy: r.decidedBy, decidedAt: r.decidedAt, joinedAt: r.joinedAt, createdAt: r.createdAt
      })));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.put('/trainer/class-requests/:id', async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid request');
      const decision = String(req.body?.decision || '');
      if (!['accepted', 'rejected'].includes(decision)) throw httpErr(400, 'Choose accept or reject');
      const doc = await ClassJoinRequest.findById(req.params.id);
      if (!doc) throw httpErr(404, 'Request not found');
      const me = sessionTrainerId(req);
      if (!isTrainerLeader(req) && (!me || me !== doc.trainerId)) throw httpErr(403, 'Only this batch\'s trainer can answer this request');
      if (doc.status === 'cancelled') throw httpErr(400, 'The student withdrew this request');
      if (doc.date < A.zonedParts().date) throw httpErr(400, 'This class date has passed');
      doc.status = decision;
      doc.reply = String(req.body?.reply || '').trim().slice(0, 500);
      doc.decidedBy = req.user?.name || doc.trainerName || 'Trainer';
      doc.decidedAt = new Date();
      await doc.save();
      const when = `${doc.date}${Number.isFinite(doc.startMin) ? ` · ${A.fmtSlot(doc.startMin, doc.endMin)}` : ''}`;
      notify({
        audience: 'student', recipientId: doc.studentId, studentId: doc.studentId, type: 'class_request',
        title: decision === 'accepted' ? `✅ Approved: join ${doc.batch}` : `Request not approved: ${doc.batch}`,
        message: (decision === 'accepted'
          ? `${doc.decidedBy} approved your request to join the ${doc.batch} class on ${when}. Open Course Calendar — the Join button appears when the class goes live.`
          : `${doc.decidedBy} could not approve your request to join ${doc.batch} on ${when}.`) + (doc.reply ? ` Note: ${doc.reply}` : ''),
        createdBy: doc.decidedBy
      });
      res.json({ id: String(doc._id), status: doc.status });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });

  router.get('/student-portal/schedule', async (req, res) => {
    try {
      const isStudent = req.user?.department === 'student';
      const st = await findPortalStudent({
        studentId: isStudent ? req.user.studentId : req.query.studentId,
        email: isStudent ? req.user.email : req.query.email
      });
      if (!st) throw httpErr(404, 'Student record not found');
      const today = A.zonedParts();
      let from = isDate(req.query.from) ? req.query.from : today.date;
      let to = isDate(req.query.to) ? req.query.to : A.addDays(from, 6);
      if (to < from) [from, to] = [to, from];
      const dates = A.dateRange(from, to, 62);
      to = dates[dates.length - 1];
      const base = publicAppBase(req);
      const batch = classBatchOf(st);
      const myKey = A.batchKey(batch);
      const scheduled = await loadScheduled(from, to);
      const events = [];

      // Classes from the Trainer Calendar: for the whole batch, or for this student by name
      const forMe = scheduled.filter((s) => s.date >= from && s.date <= to && isForStudent(s, st.studentId, myKey));
      const mySessions = forMe.length
        ? await LiveClassSession.find({ scheduledClassId: { $in: forMe.map((s) => String(s._id)) } }).select('scheduledClassId startedAt endedAt isLive topic joins').lean() : [];
      for (const s of forMe) {
        const sess = sessionOf(s, mySessions);
        const status = scheduledStatus(s, sess, today);
        events.push({
          id: `s-${s._id}`, type: 'class', date: s.date, startMin: s.startMin, endMin: s.endMin, title: s.batch, course: s.course || st.course || '',
          trainerName: s.trainerName, topic: sess?.topic || s.topic, status, scheduled: true,
          sessionType: s.sessionType, description: s.description, provider: s.provider, cancelReason: s.cancelReason, repeatLabel: s.repeatLabel,
          attended: sess ? (sess.joins || []).some((j) => j.studentId === st.studentId) : null
        });
      }

      // Batch classes (from the batch's trainer timetable) + whether this student joined
      if (batch) {
        const batchDoc = await Batch.findOne({ batchName: batch }).select('batchName course trainerId trainerName scheduledTime days startDate endDate createdAt status').lean();
        const tid = batchDoc?.trainerId || st.trainerId;
        const t = tid ? await Trainer.findOne({ trainerId: tid }).select(TRAINER_FIELDS).lean() : null;
        const held = (await LiveClassSession.find({
          batch, startedAt: { $gte: new Date(`${A.addDays(from, -1)}T00:00:00Z`), $lte: new Date(`${A.addDays(to, 1)}T23:59:59Z`) }
        }).select('batch topic trainerName startedAt endedAt isLive joins scheduledClassId onlyStudents').lean())
          .filter((l) => sessionOpenTo(l, st.studentId) && !forMe.some((s) => String(s._id) === l.scheduledClassId))
          .map((l) => ({ ...l, z: A.zonedParts(new Date(l.startedAt)) })).filter((l) => l.z.date >= from && l.z.date <= to);
        const used = new Set();
        const joinedBy = (l) => (l.joins || []).some((j) => j.studentId === st.studentId);
        if (t) {
          const ctx = { batches: batchDoc ? [batchDoc] : [], staleBatchKeys: await staleBatchKeysFor([t]), scheduled };
          for (const d of dates) {
            const onLeave = A.trainerOnLeave(t, d);
            for (const o of A.trainerDayBusy(t, d, ctx).filter((b) => b.type === 'class' && !b.scheduledId && looseEq(b.batch, batch))) {
              const m = held.find((l) => !used.has(String(l._id)) && l.z.date === d);
              if (m) used.add(String(m._id));
              let status = 'scheduled';
              if (m) status = m.isLive && !m.endedAt ? 'live' : 'done';
              else if (onLeave) status = 'leave';
              else if (d < today.date || (d === today.date && today.min > o.endMin)) status = 'missed';
              events.push({
                id: `c-${d}-${o.startMin}`, type: 'class', date: d, startMin: o.startMin, endMin: o.endMin,
                title: batch, course: st.course || o.course || '', trainerName: t.trainerName, status,
                topic: m?.topic || '', attended: m ? joinedBy(m) : null, startedMin: m ? m.z.min : null
              });
            }
          }
        }
        for (const l of held) {
          if (used.has(String(l._id))) continue;
          events.push({
            id: `l-${l._id}`, type: 'class', date: l.z.date, startMin: l.z.min, endMin: l.z.min + 120, title: batch,
            course: st.course || '', trainerName: l.trainerName || '', status: l.isLive && !l.endedAt ? 'live' : 'done',
            topic: l.topic || '', attended: joinedBy(l), startedMin: l.z.min
          });
        }
      }

      // 1:1 sessions
      const ph = digits(st.phone).slice(-10);
      const enrolls = await OneOnOneEnrollment.find({
        $or: [{ studentId: st.studentId }, ...(ph.length === 10 ? [{ phone: new RegExp(`${ph}$`) }] : [])]
      }).lean();
      if (enrolls.length) {
        const oo = await OneOnOneSession.find({ enrollmentId: { $in: enrolls.map((e) => String(e._id)) }, date: { $gte: from, $lte: to } }).lean();
        for (const s of oo) {
          events.push({
            id: `o-${s._id}`, type: 'one_on_one', date: s.date, startMin: s.startMin, endMin: s.endMin,
            title: `1:1 · ${s.course || 'Class'}`, course: s.course || '', trainerName: s.trainerName, topic: s.topic || '',
            status: { completed: 'done', no_show: 'missed', cancelled: 'cancelled', live: 'live' }[s.status] || 'scheduled',
            joinLink: s.joinCode && ['scheduled', 'live'].includes(s.status) ? `${base}/join/session/${s.joinCode}` : ''
          });
        }
      }

      // Demos booked for this student
      const email = String(st.email || '').trim().toLowerCase();
      const demoOr = [...(email ? [{ email }] : []), ...(ph.length === 10 ? [{ phone: new RegExp(`${ph}$`) }] : [])];
      if (demoOr.length) {
        const demos = await Demo.find({ preferredDate: { $gte: from, $lte: to }, $or: demoOr })
          .select('course trainer preferredDate timeSlot time status link meetingProvider demoRoom classroomLiveAt').lean();
        for (const d of demos) {
          const r = A.parseRange(d.timeSlot || d.time, 60) || { startMin: 0, endMin: 60 };
          const live = Boolean(d.demoRoom && d.classroomLiveAt && Date.now() - new Date(d.classroomLiveAt).getTime() < LIVE_WINDOW_MS);
          const s = norm(d.status);
          events.push({
            id: `d-${d._id}`, type: 'demo', date: d.preferredDate, startMin: r.startMin, endMin: r.endMin,
            title: `Demo · ${d.course || ''}`, course: d.course || '', trainerName: d.trainer || '',
            status: live ? 'live' : s === 'attended' ? 'done' : DONE_DEMO.includes(s) ? 'missed' : 'scheduled',
            joinLink: d.meetingProvider === 'livekit' && !DONE_DEMO.includes(s) ? d.link : ''
          });
        }
      }

      events.sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date < b.date ? -1 : 1));
      res.json({
        from, to, today: today.date, nowMin: today.min, batch, trainerName: st.trainerName || '',
        oneOnOne: enrolls.filter((e) => e.status !== 'completed').map((e) => ({
          course: e.course, trainerName: e.trainerName, totalCredits: e.totalCredits, usedCredits: e.usedCredits,
          remainingCredits: Math.max(0, e.totalCredits - e.usedCredits)
        })),
        events
      });
    } catch (e) { fail(res, e); }
  });

  // --------------------------------------------------------------------------
  // AVAILABILITY — find trainers free for one or more sessions
  // --------------------------------------------------------------------------
  router.get('/scheduling/tags', async (req, res) => {
    try {
      const trainers = await activeTrainers();
      const uniq = (arr) => [...new Map(arr.filter(Boolean).map((x) => [norm(x), String(x).trim()])).values()].sort((a, b) => a.localeCompare(b));
      res.json({
        courses: uniq(trainers.flatMap((t) => A.trainerTags(t).courses)),
        languages: uniq(trainers.flatMap((t) => t.languages || [])),
        branches: uniq(trainers.map((t) => t.branchName)),
        trainers: trainers.map((t) => ({ trainerId: t.trainerId, trainerName: t.trainerName, branchName: t.branchName || '', expertCourse: t.expertCourse || '', languages: t.languages || [] }))
          .sort((a, b) => String(a.trainerName).localeCompare(String(b.trainerName)))
      });
    } catch (e) { fail(res, e); }
  });

  router.post('/scheduling/availability', async (req, res) => {
    try {
      const { tags = {}, durationMin = 60, sessions = [] } = req.body || {};
      const dur = clamp(toInt(durationMin, 60), 15, 480);
      const list = (Array.isArray(sessions) ? sessions : [])
        .filter((s) => isDate(s?.date) && Number.isFinite(Number(s?.startMin)))
        .slice(0, 60)
        .map((s) => ({ date: s.date, startMin: Number(s.startMin), endMin: Number(s.startMin) + dur }));
      if (!list.length) throw httpErr(400, 'Add at least one session (date and start time).');
      const trainers = (await activeTrainers()).filter((t) => A.matchesTags(t, tags));
      const ctx = await loadCtx({ trainerIds: trainers.map((t) => t.trainerId), dates: [...new Set(list.map((s) => s.date))], trainers });
      const out = trainers.map((t) => {
        const results = list.map((s) => { const r = A.checkTrainerFree(t, s.date, s.startMin, s.endMin, ctx); return { ...s, free: r.free, reason: r.reason }; });
        const tg = A.trainerTags(t);
        return {
          trainerId: t.trainerId, trainerName: t.trainerName, branchName: tg.branch, courses: tg.courses, languages: tg.languages,
          shift: A.trainerShift(t).label, workingDays: t.workingDays || '',
          freeCount: results.filter((r) => r.free).length, total: list.length, results
        };
      }).sort((a, b) => b.freeCount - a.freeCount || String(a.trainerName).localeCompare(String(b.trainerName)));
      res.json({ durationMin: dur, sessions: list, trainers: out });
    } catch (e) { fail(res, e); }
  });

  // --------------------------------------------------------------------------
  // CONSULTATIONS — booking links (Head) + public booking page
  // --------------------------------------------------------------------------
  const linkView = (l, base, stats = {}) => ({
    id: String(l._id), slug: l.slug, name: l.name, durationMin: l.durationMin, courses: l.courses || [], languages: l.languages || [],
    branch: l.branch || '', hostMode: l.hostMode, trainerId: l.trainerId || '', trainerName: l.trainerName || '',
    days: l.days || [], windowStartMin: l.windowStartMin, windowEndMin: l.windowEndMin, minNoticeHours: l.minNoticeHours,
    maxDaysAhead: l.maxDaysAhead, active: l.active !== false, url: `${base}/book/${l.slug}`,
    upcoming: stats.upcoming || 0, total: stats.total || 0, createdAt: l.createdAt
  });

  async function cleanLinkInput(b = {}) {
    const out = {};
    if (b.name !== undefined) { out.name = String(b.name).trim().slice(0, 120); if (!out.name) throw httpErr(400, 'Give the booking link a name'); }
    if (b.durationMin !== undefined) out.durationMin = clamp(toInt(b.durationMin, 60), 15, 240);
    if (b.courses !== undefined) out.courses = (Array.isArray(b.courses) ? b.courses : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 40);
    if (b.languages !== undefined) out.languages = (Array.isArray(b.languages) ? b.languages : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 10);
    if (b.branch !== undefined) out.branch = String(b.branch || '').trim();
    if (b.days !== undefined) out.days = (Array.isArray(b.days) ? b.days : []).filter((d) => A.WEEK.includes(d));
    if (b.windowStartMin !== undefined) out.windowStartMin = clamp(toInt(b.windowStartMin, 600), 0, 1439);
    if (b.windowEndMin !== undefined) out.windowEndMin = clamp(toInt(b.windowEndMin, 1080), 1, 1440);
    if (b.minNoticeHours !== undefined) out.minNoticeHours = clamp(toInt(b.minNoticeHours, 2), 0, 168);
    if (b.maxDaysAhead !== undefined) out.maxDaysAhead = clamp(toInt(b.maxDaysAhead, 14), 1, 90);
    if (b.active !== undefined) out.active = Boolean(b.active);
    if (b.hostMode !== undefined) {
      out.hostMode = b.hostMode === 'trainer' ? 'trainer' : 'auto';
      if (out.hostMode === 'trainer') {
        const t = await Trainer.findOne({ trainerId: String(b.trainerId || '') }).select('trainerId trainerName').lean();
        if (!t) throw httpErr(400, 'Choose the trainer who hosts this link');
        out.trainerId = t.trainerId; out.trainerName = t.trainerName;
      } else { out.trainerId = ''; out.trainerName = ''; }
    }
    if (out.days && !out.days.length) throw httpErr(400, 'Pick at least one day');
    if (out.windowStartMin !== undefined && out.windowEndMin !== undefined && out.windowEndMin <= out.windowStartMin) throw httpErr(400, 'The end time must be after the start time');
    return out;
  }

  router.get('/booking-links', async (req, res) => {
    try {
      const links = await BookingLink.find().sort({ createdAt: -1 }).lean();
      const today = A.zonedParts().date;
      const demos = await Demo.find({ bookingLinkId: { $in: links.map((l) => String(l._id)) } }).select('bookingLinkId preferredDate status').lean();
      const stats = {};
      for (const d of demos) {
        const s = (stats[d.bookingLinkId] ||= { total: 0, upcoming: 0 });
        s.total += 1;
        if (d.preferredDate >= today && !DONE_DEMO.includes(norm(d.status))) s.upcoming += 1;
      }
      const base = publicAppBase(req);
      res.json(links.map((l) => linkView(l, base, stats[String(l._id)])));
    } catch (e) { fail(res, e); }
  });

  router.post('/booking-links', async (req, res) => {
    try {
      requireLeader(req);
      const data = await cleanLinkInput({ hostMode: 'auto', ...req.body });
      if (!data.name) throw httpErr(400, 'Give the booking link a name');
      const link = await BookingLink.create({ ...data, slug: await uniqueCode(BookingLink, 'slug', 10), createdBy: req.user?.name || '' });
      res.status(201).json(linkView(link.toObject(), publicAppBase(req)));
    } catch (e) { fail(res, e); }
  });

  router.put('/booking-links/:id', async (req, res) => {
    try {
      requireLeader(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid link');
      const data = await cleanLinkInput(req.body || {});
      const current = await BookingLink.findById(req.params.id).lean();
      if (!current) throw httpErr(404, 'Booking link not found');
      const ws = data.windowStartMin ?? current.windowStartMin;
      const we = data.windowEndMin ?? current.windowEndMin;
      if (we <= ws) throw httpErr(400, 'The end time must be after the start time');
      const link = await BookingLink.findByIdAndUpdate(req.params.id, { $set: data }, { new: true }).lean();
      res.json(linkView(link, publicAppBase(req)));
    } catch (e) { fail(res, e); }
  });

  router.delete('/booking-links/:id', async (req, res) => {
    try {
      requireLeader(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid link');
      await BookingLink.deleteOne({ _id: req.params.id });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  router.get('/booking-links/bookings', async (req, res) => {
    try {
      const today = A.zonedParts().date;
      const scope = req.query.scope === 'past' ? 'past' : 'upcoming';
      const q = { bookingLinkId: req.query.linkId ? String(req.query.linkId) : { $nin: ['', null] } };
      const demos = await Demo.find(q).sort({ preferredDate: scope === 'past' ? -1 : 1, createdAt: -1 }).limit(500)
        .select('candidateName phone email course language preferredDate timeSlot trainer trainerId status link bookingLinkId createdAt').lean();
      const links = new Map((await BookingLink.find().select('name').lean()).map((l) => [String(l._id), l.name]));
      const isUpcoming = (d) => d.preferredDate >= today && !DONE_DEMO.includes(norm(d.status));
      res.json(demos.filter((d) => (scope === 'upcoming' ? isUpcoming(d) : !isUpcoming(d))).map((d) => ({
        id: String(d._id), candidateName: d.candidateName, phone: d.phone, email: d.email, course: d.course, language: d.language,
        date: d.preferredDate, timeSlot: d.timeSlot, trainerName: d.trainer || 'Unassigned', status: d.status,
        joinLink: d.link || '', linkName: links.get(d.bookingLinkId) || 'Deleted link', bookedAt: d.createdAt
      })));
    } catch (e) { fail(res, e); }
  });

  // ---- public booking page (no login) ----
  async function linkBySlug(slug) {
    const l = await BookingLink.findOne({ slug: String(slug) }).lean();
    if (!l || l.active === false) throw httpErr(404, 'This booking link is not active. Please contact Thoughtflows Academy.');
    return l;
  }
  function linkDates(l) {
    const now = A.zonedParts();
    const out = [];
    for (let i = 0; i <= (l.maxDaysAhead || 14); i++) {
      const d = A.addDays(now.date, i);
      if ((l.days || []).includes(A.weekdayOf(d))) out.push(d);
    }
    return out;
  }
  async function linkPool(l, course, language) {
    const trainers = await activeTrainers();
    if (l.hostMode === 'trainer') return trainers.filter((t) => t.trainerId === l.trainerId);
    return trainers.filter((t) => A.matchesTags(t, {
      courses: course ? [course] : [], languages: language ? [language] : [], branches: l.branch ? [l.branch] : []
    }));
  }
  function earliestStart(l, date) {
    const now = A.zonedParts();
    const dayDiff = Math.round((new Date(`${date}T12:00:00Z`) - new Date(`${now.date}T12:00:00Z`)) / 864e5);
    return now.min + (l.minNoticeHours || 0) * 60 - dayDiff * 1440;
  }
  function linkSlots(l, date, pool, ctx) {
    const dur = l.durationMin || 60;
    const minStart = earliestStart(l, date);
    const out = [];
    for (let m = l.windowStartMin; m + dur <= l.windowEndMin; m += dur) {
      if (m < minStart) continue;
      const slotKey = A.fmtSlot(m, m + dur);
      const free = pool.filter((t) => A.checkTrainerFree(t, date, m, m + dur, ctx, { demoSlotKey: slotKey }).free);
      out.push({ startMin: m, label: A.fmtMin(m), timeSlot: slotKey, available: free.length > 0 });
    }
    return out;
  }
  function pickTrainer(pool, date, m, dur, ctx) {
    const slotKey = A.fmtSlot(m, m + dur);
    const cands = pool
      .map((t) => ({ t, r: A.checkTrainerFree(t, date, m, m + dur, ctx, { demoSlotKey: slotKey }), load: A.trainerDayBusy(t, date, ctx).length }))
      .filter((x) => x.r.free)
      .sort((a, b) => (b.r.joinsGroup === true) - (a.r.joinsGroup === true) || a.load - b.load);
    return cands[0]?.t || null;
  }

  router.get('/public/booking/:slug', async (req, res) => {
    try {
      const l = await linkBySlug(req.params.slug);
      res.json({
        name: l.name, durationMin: l.durationMin, courses: l.courses || [], languages: l.languages || [],
        branch: l.branch || '', hostName: l.hostMode === 'trainer' ? l.trainerName : '', dates: linkDates(l)
      });
    } catch (e) { fail(res, e); }
  });

  router.get('/public/booking/:slug/slots', async (req, res) => {
    try {
      const l = await linkBySlug(req.params.slug);
      const date = String(req.query.date || '');
      if (!linkDates(l).includes(date)) return res.json({ date, slots: [] });
      const pool = await linkPool(l, String(req.query.course || ''), String(req.query.language || ''));
      const ctx = await loadCtx({ trainerIds: pool.map((t) => t.trainerId), dates: [date], trainers: pool });
      res.json({ date, slots: linkSlots(l, date, pool, ctx) });
    } catch (e) { fail(res, e); }
  });

  router.post('/public/booking/:slug', async (req, res) => {
    try {
      const l = await linkBySlug(req.params.slug);
      const b = req.body || {};
      const name = String(b.name || '').trim().slice(0, 80);
      const phone = digits(b.phone).slice(-12);
      const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
      const course = String(b.course || (l.courses || [])[0] || '').trim();
      const language = String(b.language || (l.languages || [])[0] || 'Tamil').trim();
      const date = String(b.date || '');
      const startMin = toInt(b.startMin, -1);
      if (name.length < 2) throw httpErr(400, 'Please enter your name');
      if (phone.length < 10) throw httpErr(400, 'Please enter a valid mobile number');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpErr(400, 'Please enter a valid email or leave it empty');
      if (!course) throw httpErr(400, 'Please choose a course');
      if ((l.courses || []).length && !l.courses.some((c) => norm(c) === norm(course))) throw httpErr(400, 'Please choose a course');
      if (!linkDates(l).includes(date)) throw httpErr(400, 'Please choose an available date');
      const dur = l.durationMin || 60;
      if (startMin < l.windowStartMin || startMin + dur > l.windowEndMin || startMin < earliestStart(l, date)) throw httpErr(400, 'Please choose an available time');
      const timeSlot = A.fmtSlot(startMin, startMin + dur);

      const already = await Demo.findOne({ bookingLinkId: String(l._id), preferredDate: date, timeSlot, phone: new RegExp(`${phone.slice(-10)}$`) }).lean();
      if (already) return res.json({ ok: true, joinLink: already.link, date, timeSlot, trainerName: already.trainer, course: already.course, existing: true });

      const pool = await linkPool(l, course, language);
      const ctx = await loadCtx({ trainerIds: pool.map((t) => t.trainerId), dates: [date], trainers: pool });
      const trainer = pickTrainer(pool, date, startMin, dur, ctx);
      if (!trainer) throw httpErr(409, 'Sorry, that time was just taken. Please pick another slot.');

      const demo = await createDemoRecord({
        candidateName: name, phone, email, course, language,
        location: l.branch || trainer.branchName || '', branch: l.branch || trainer.branchName || '',
        preferredDate: date, timeSlot, trainer: trainer.trainerName, trainerId: trainer.trainerId,
        bookedBy: `Booking link · ${l.name}`, status: 'booked', source: 'booking_link', bookingLinkId: String(l._id)
      }, req);
      const withRoom = await ensureDemoClassroom(demo, publicAppBase(req));
      emailDemo(withRoom, req, 'booked');
      res.status(201).json({ ok: true, joinLink: withRoom.link, date, timeSlot, trainerName: trainer.trainerName, course });
    } catch (e) { fail(res, e); }
  });

  // --------------------------------------------------------------------------
  // 1:1 SESSIONS
  // --------------------------------------------------------------------------
  const sessionView = (s, base) => ({
    id: String(s._id), enrollmentId: s.enrollmentId, studentName: s.studentName, phone: s.phone || '', course: s.course,
    trainerId: s.trainerId, trainerName: s.trainerName, date: s.date, startMin: s.startMin, endMin: s.endMin,
    timeSlot: A.fmtSlot(s.startMin, s.endMin), topic: s.topic || '', status: s.status, creditCharged: Boolean(s.creditCharged),
    joinLink: s.joinCode ? `${base}/join/session/${s.joinCode}` : '', studentJoinedAt: s.studentJoinedAt, endedAt: s.endedAt
  });
  const enrollmentView = (e, sessions = []) => {
    const pending = sessions.filter((s) => ['scheduled', 'live'].includes(s.status));
    const today = A.zonedParts().date;
    const next = pending.filter((s) => s.date >= today).sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date < b.date ? -1 : 1))[0];
    return {
      id: String(e._id), studentId: e.studentId || '', studentName: e.studentName, phone: e.phone || '', email: e.email || '',
      course: e.course || '', trainerId: e.trainerId, trainerName: e.trainerName, totalCredits: e.totalCredits, usedCredits: e.usedCredits,
      remainingCredits: Math.max(0, e.totalCredits - e.usedCredits), scheduledCount: pending.length,
      canSchedule: Math.max(0, e.totalCredits - e.usedCredits - pending.length), sessionMinutes: e.sessionMinutes,
      status: e.status, notes: e.notes || '', nextSession: next ? { date: next.date, timeSlot: A.fmtSlot(next.startMin, next.endMin) } : null,
      completedCount: sessions.filter((s) => s.status === 'completed').length, createdAt: e.createdAt
    };
  };

  // Credits: completed / no-show use one credit; anything else gives it back
  async function setSessionStatus(sess, status) {
    const charge = ['completed', 'no_show'].includes(status);
    if (charge && !sess.creditCharged) {
      await OneOnOneEnrollment.updateOne({ _id: sess.enrollmentId }, { $inc: { usedCredits: 1 } });
      sess.creditCharged = true;
    } else if (!charge && status !== 'live' && sess.creditCharged) {
      await OneOnOneEnrollment.updateOne({ _id: sess.enrollmentId, usedCredits: { $gt: 0 } }, { $inc: { usedCredits: -1 } });
      sess.creditCharged = false;
    }
    if (sess.status === 'live' && status !== 'live') {
      await endLivekitRoom(sess.roomName);
      sess.endedAt = new Date();
    }
    sess.status = status;
  }

  router.get('/one-on-one/enrollments', async (req, res) => {
    try {
      const q = {};
      if (req.query.trainerId) q.trainerId = String(req.query.trainerId);
      const list = await OneOnOneEnrollment.find(q).sort({ createdAt: -1 }).lean();
      const sessions = await OneOnOneSession.find({ enrollmentId: { $in: list.map((e) => String(e._id)) } }).select('enrollmentId date startMin endMin status').lean();
      const by = {};
      sessions.forEach((s) => { (by[s.enrollmentId] ||= []).push(s); });
      res.json(list.map((e) => enrollmentView(e, by[String(e._id)])));
    } catch (e) { fail(res, e); }
  });

  router.post('/one-on-one/enrollments', async (req, res) => {
    try {
      requireLeader(req);
      const b = req.body || {};
      const studentName = String(b.studentName || '').trim();
      if (!studentName) throw httpErr(400, 'Student name is required');
      const t = await Trainer.findOne({ trainerId: String(b.trainerId || '') }).select('trainerId trainerName').lean();
      if (!t) throw httpErr(400, 'Choose a trainer');
      const e = await OneOnOneEnrollment.create({
        studentId: String(b.studentId || ''), studentName, phone: digits(b.phone), email: String(b.email || '').trim(),
        course: String(b.course || '').trim(), trainerId: t.trainerId, trainerName: t.trainerName,
        totalCredits: clamp(toInt(b.totalCredits, 10), 1, 500), sessionMinutes: clamp(toInt(b.sessionMinutes, 60), 15, 240),
        notes: String(b.notes || '').slice(0, 1000), createdBy: req.user?.name || ''
      });
      notify({ audience: 'trainer', recipientId: t.trainerId, recipientName: t.trainerName, type: 'one_on_one', title: `New 1:1 student: ${studentName}`, message: `${e.course || 'Course'} · ${e.totalCredits} sessions assigned to you.`, createdBy: req.user?.name || '' });
      res.status(201).json(enrollmentView(e.toObject(), []));
    } catch (e) { fail(res, e); }
  });

  router.put('/one-on-one/enrollments/:id', async (req, res) => {
    try {
      requireLeader(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid enrollment');
      const e = await OneOnOneEnrollment.findById(req.params.id);
      if (!e) throw httpErr(404, 'Enrollment not found');
      const b = req.body || {};
      if (b.trainerId && b.trainerId !== e.trainerId) {
        const t = await Trainer.findOne({ trainerId: String(b.trainerId) }).select('trainerId trainerName').lean();
        if (!t) throw httpErr(400, 'Trainer not found');
        e.trainerId = t.trainerId; e.trainerName = t.trainerName;
        // Upcoming sessions move to the new trainer
        await OneOnOneSession.updateMany({ enrollmentId: String(e._id), status: 'scheduled' }, { $set: { trainerId: t.trainerId, trainerName: t.trainerName } });
      }
      if (b.totalCredits !== undefined) e.totalCredits = clamp(toInt(b.totalCredits, e.totalCredits), e.usedCredits, 500);
      if (b.sessionMinutes !== undefined) e.sessionMinutes = clamp(toInt(b.sessionMinutes, 60), 15, 240);
      if (b.status && ['active', 'paused', 'completed'].includes(b.status)) e.status = b.status;
      if (b.notes !== undefined) e.notes = String(b.notes).slice(0, 1000);
      if (b.course !== undefined) e.course = String(b.course).trim();
      await e.save();
      const sessions = await OneOnOneSession.find({ enrollmentId: String(e._id) }).select('date startMin endMin status').lean();
      res.json(enrollmentView(e.toObject(), sessions));
    } catch (e) { fail(res, e); }
  });

  router.get('/one-on-one/sessions', async (req, res) => {
    try {
      const q = {};
      if (req.query.enrollmentId) q.enrollmentId = String(req.query.enrollmentId);
      if (req.query.trainerId) q.trainerId = String(req.query.trainerId);
      if (isDate(req.query.from) || isDate(req.query.to)) {
        q.date = {};
        if (isDate(req.query.from)) q.date.$gte = req.query.from;
        if (isDate(req.query.to)) q.date.$lte = req.query.to;
      }
      const list = await OneOnOneSession.find(q).sort({ date: 1, startMin: 1 }).limit(500).lean();
      const base = publicAppBase(req);
      res.json(list.map((s) => sessionView(s, base)));
    } catch (e) { fail(res, e); }
  });

  router.post('/one-on-one/enrollments/:id/sessions', async (req, res) => {
    try {
      requireLeader(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid enrollment');
      const e = await OneOnOneEnrollment.findById(req.params.id).lean();
      if (!e) throw httpErr(404, 'Enrollment not found');
      if (e.status !== 'active') throw httpErr(400, `This enrollment is ${e.status}. Set it to active to schedule sessions.`);
      const b = req.body || {};
      const dur = e.sessionMinutes || 60;
      const list = (Array.isArray(b.sessions) ? b.sessions : [])
        .filter((s) => isDate(s?.date) && Number.isFinite(Number(s?.startMin)))
        .slice(0, 100)
        .map((s) => { const st = clamp(Number(s.startMin), 0, 1440 - dur); return { date: s.date, startMin: st, endMin: st + dur }; });
      if (!list.length) throw httpErr(400, 'Pick a date and time');
      const pendingCount = await OneOnOneSession.countDocuments({ enrollmentId: String(e._id), status: { $in: ['scheduled', 'live'] } });
      const canSchedule = e.totalCredits - e.usedCredits - pendingCount;
      if (list.length > canSchedule) throw httpErr(400, `Only ${Math.max(0, canSchedule)} credit(s) left to schedule. Add credits first.`);
      const t = await Trainer.findOne({ trainerId: e.trainerId }).select(TRAINER_FIELDS).lean();
      if (!t) throw httpErr(400, 'The assigned trainer no longer exists. Change the trainer first.');
      if (!b.force) {
        const ctx = await loadCtx({ trainerIds: [t.trainerId], dates: [...new Set(list.map((s) => s.date))], trainers: [t] });
        const conflicts = list.map((s) => ({ ...s, ...A.checkTrainerFree(t, s.date, s.startMin, s.endMin, ctx) })).filter((r) => !r.free)
          .map((r) => ({ date: r.date, startMin: r.startMin, timeSlot: A.fmtSlot(r.startMin, r.endMin), reason: r.reason }));
        if (conflicts.length) throw httpErr(409, `${t.trainerName} is busy for ${conflicts.length} of these session(s).`, { conflicts });
      }
      const created = [];
      for (const s of list) {
        const doc = new OneOnOneSession({
          enrollmentId: String(e._id), studentId: e.studentId, studentName: e.studentName, phone: e.phone, course: e.course,
          trainerId: e.trainerId, trainerName: e.trainerName, ...s, topic: String(b.topic || '').slice(0, 200),
          joinCode: await uniqueCode(OneOnOneSession, 'joinCode', 10), createdBy: req.user?.name || ''
        });
        doc.roomName = `tf-1on1-${doc._id}`;
        await doc.save();
        created.push(doc.toObject());
      }
      notify({
        audience: 'trainer', recipientId: e.trainerId, recipientName: e.trainerName, type: 'one_on_one',
        title: `1:1 scheduled: ${e.studentName}`,
        message: `${created.length} session(s) from ${created[0].date} ${A.fmtSlot(created[0].startMin, created[0].endMin)}. Start them from Class Session Room → 1:1 Sessions.`,
        createdBy: req.user?.name || ''
      });
      const base = publicAppBase(req);
      res.status(201).json(created.map((s) => sessionView(s, base)));
    } catch (e) { fail(res, e); }
  });

  router.put('/one-on-one/sessions/:id', async (req, res) => {
    try {
      requireLeader(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid session');
      const sess = await OneOnOneSession.findById(req.params.id);
      if (!sess) throw httpErr(404, 'Session not found');
      const b = req.body || {};
      if (isDate(b.date) || b.startMin !== undefined) {
        if (sess.status !== 'scheduled') throw httpErr(400, 'Only a scheduled session can be moved');
        const len = sess.endMin - sess.startMin;
        const date = isDate(b.date) ? b.date : sess.date;
        const startMin = b.startMin !== undefined ? clamp(toInt(b.startMin, sess.startMin), 0, 1440 - len) : sess.startMin;
        const endMin = startMin + len;
        if (!b.force) {
          const t = await Trainer.findOne({ trainerId: sess.trainerId }).select(TRAINER_FIELDS).lean();
          const ctx = await loadCtx({ trainerIds: [sess.trainerId], dates: [date], trainers: t ? [t] : [] });
          ctx.sessions = ctx.sessions.filter((x) => String(x._id) !== String(sess._id));
          const r = t ? A.checkTrainerFree(t, date, startMin, endMin, ctx) : { free: true };
          if (!r.free) throw httpErr(409, `${sess.trainerName} is busy: ${r.reason}`, { conflicts: [{ date, startMin, timeSlot: A.fmtSlot(startMin, endMin), reason: r.reason }] });
        }
        Object.assign(sess, { date, startMin, endMin });
      }
      if (b.topic !== undefined) sess.topic = String(b.topic).slice(0, 200);
      if (b.status && ['scheduled', 'completed', 'no_show', 'cancelled'].includes(b.status)) await setSessionStatus(sess, b.status);
      await sess.save();
      res.json(sessionView(sess.toObject(), publicAppBase(req)));
    } catch (e) { fail(res, e); }
  });

  // ---- trainer conducts the session ----
  router.get('/trainer/one-on-one', async (req, res) => {
    try {
      const trainerId = sessionTrainerId(req);
      if (!trainerId) return res.json([]);
      const today = A.zonedParts().date;
      const list = await OneOnOneSession.find({
        trainerId,
        $or: [{ status: { $in: ['scheduled', 'live'] }, date: { $gte: A.addDays(today, -1) } }, { date: today }]
      }).sort({ date: 1, startMin: 1 }).limit(60).lean();
      const base = publicAppBase(req);
      res.json(list.map((s) => sessionView(s, base)));
    } catch (e) { fail(res, e); }
  });

  router.get('/trainer/one-on-one/:id/join', async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid session');
      const sess = await OneOnOneSession.findById(req.params.id);
      if (!sess) throw httpErr(404, 'Session not found');
      if (!trainerOwnsRecord(req, sess)) return res.status(403).json(NOT_YOUR_RECORD);
      if (!['scheduled', 'live'].includes(sess.status)) throw httpErr(409, `This session is already ${sess.status.replace('_', ' ')}.`);
      if (!livekitConfigured()) throw httpErr(503, LIVEKIT_NOT_CONFIGURED);
      if (!sess.roomName) sess.roomName = `tf-1on1-${sess._id}`;
      sess.status = 'live';
      sess.liveAt = new Date();
      await sess.save();
      const token = livekitToken({ room: sess.roomName, identity: `trainer-${sess.trainerId}`, name: sess.trainerName || 'Trainer', host: true, metadata: { oneOnOneId: String(sess._id) } });
      res.json({ provider: 'livekit', serverUrl: livekitUrl(), token, roomName: sess.roomName });
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer/one-on-one/:id/end', async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid session');
      const sess = await OneOnOneSession.findById(req.params.id);
      if (!sess) throw httpErr(404, 'Session not found');
      if (!trainerOwnsRecord(req, sess)) return res.status(403).json(NOT_YOUR_RECORD);
      const outcome = req.body?.outcome === 'no_show' ? 'no_show' : 'completed';
      if (['scheduled', 'live'].includes(sess.status)) await setSessionStatus(sess, outcome);
      await endLivekitRoom(sess.roomName);
      if (!sess.endedAt) sess.endedAt = new Date();
      await sess.save();
      res.json(sessionView(sess.toObject(), publicAppBase(req)));
    } catch (e) { fail(res, e); }
  });

  // ---- student joins with the no-login link ----
  const sessionLive = (s) => s.status === 'live' && s.liveAt && (Date.now() - new Date(s.liveAt).getTime()) < LIVE_WINDOW_MS;

  router.get('/public/session/:code', async (req, res) => {
    try {
      const s = await OneOnOneSession.findOne({ joinCode: String(req.params.code) }).lean();
      if (!s) throw httpErr(404, 'This class link is not valid. Please ask Thoughtflows Academy for a new link.');
      res.json({
        candidateName: s.studentName, course: s.course, trainer: s.trainerName, preferredDate: s.date,
        timeSlot: A.fmtSlot(s.startMin, s.endMin), isLive: sessionLive(s),
        ended: ['completed', 'no_show', 'cancelled'].includes(s.status), cancelled: s.status === 'cancelled'
      });
    } catch (e) { fail(res, e); }
  });

  router.post('/public/session/:code/join', async (req, res) => {
    try {
      if (!livekitConfigured()) throw httpErr(503, 'The classroom is temporarily unavailable. Please contact your trainer.');
      const s = await OneOnOneSession.findOne({ joinCode: String(req.params.code) });
      if (!s) throw httpErr(404, 'This class link is not valid. Please ask Thoughtflows Academy for a new link.');
      if (!sessionLive(s)) throw httpErr(409, 'Your trainer has not started the class yet. Keep this page open — it will let you in as soon as it starts.', { waiting: true });
      if (!s.studentJoinedAt) { s.studentJoinedAt = new Date(); await s.save(); }
      const token = livekitToken({ room: s.roomName, identity: `student1on1-${s.enrollmentId}`, name: s.studentName || 'Student', host: false, metadata: { oneOnOneId: String(s._id) } });
      res.json({ provider: 'livekit', serverUrl: livekitUrl(), token, roomName: s.roomName });
    } catch (e) { fail(res, e); }
  });
}
