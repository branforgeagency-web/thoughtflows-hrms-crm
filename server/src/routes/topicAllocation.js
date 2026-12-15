import mongoose from 'mongoose';
import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import Student from '../models/Student.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassCover from '../models/ClassCover.js';
import TopicClassPlan from '../models/TopicClassPlan.js';

// ============================================================================
// TOPIC-BASED ALLOCATION — one trainer per topic instead of one per batch
//   GET  /trainer/topic-allocation/planner?date=      leaders: combinable classes
//   POST /trainer/topic-allocation/plans              leaders: create a combined class
//   GET  /trainer/topic-classes?date=&days=           my topic classes (+ my batches combined)
//   GET  /trainer/topic-classes/:id                   plan + students of every batch + joins
//   POST /trainer/topic-classes/:id/start | /end | /cancel
//   PUT  /trainer/topic-classes/:id/attendance-done   { batch }
// Rules: same course + level + next syllabus topic, start times within 1 hour,
// common teaching language, at most 50 online students in one class.
// ============================================================================

const IST = 330;
const WINDOW_MIN = 60;
const MAX_STUDENTS = 50;
const DEFAULT_DURATION = 120;
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const istNowMin = () => { const x = new Date(Date.now() + IST * 60000); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const fmtClock = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const LEVEL_RX = /\b(beginner|intermediate|advanced|basic|foundation)\b/i;

function parseSlot(text = '') {
  const times = [...String(text).matchAll(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/gi)].map((m) => {
    let h = Number(m[1]) % 12; if (/pm/i.test(m[3])) h += 12;
    return h * 60 + Number(m[2] || 0);
  });
  if (!times.length) return null;
  const startMin = times[0];
  const endMin = times[1] && times[1] > startMin ? times[1] : startMin + DEFAULT_DURATION;
  return { startMin, endMin };
}
const DAY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
function runsOn(daysText = '', ymd) {
  const dow = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  const s = String(daysText || '').toLowerCase();
  if (!s.trim() || /daily|all days|every ?day/.test(s)) return true;
  if (/weekend/.test(s)) return dow === 0 || dow === 6;
  if (/weekday/.test(s)) return dow >= 1 && dow <= 5;
  const range = s.match(/(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s*(?:-|–|to)\s*(sun|mon|tue|wed|thu|fri|sat)/);
  if (range) {
    const a = DAY[range[1]], b = DAY[range[2]];
    return a <= b ? dow >= a && dow <= b : dow >= a || dow <= b;
  }
  const listed = [...s.matchAll(/(sun|mon|tue|wed|thu|fri|sat)/g)].map((m) => DAY[m[1]]);
  return listed.length ? listed.includes(dow) : true;
}
const courseParts = (course = '') => {
  const level = (String(course).match(LEVEL_RX)?.[1] || '').toLowerCase();
  const family = norm(String(course).replace(LEVEL_RX, '').replace(/\((online|classroom|offline)\)/ig, '').replace(/\b(online|classroom|offline)\b/ig, ''));
  return { level, family };
};
const langsOf = (t) => (Array.isArray(t?.languages) && t.languages.length ? t.languages : ['Tamil', 'English']).map((l) => String(l).trim()).filter(Boolean);
const onLeave = (t, ymd) => (t?.leaves || []).some((l) => l.status !== 'rejected' && l.status !== 'pending' && l.from && l.from <= ymd && ymd <= (l.to || l.from));
const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
const expertIn = (t, family) => {
  const e = norm(`${t.expertCourse || ''} ${t.courseKey || ''} ${t.specialization || ''}`);
  if (!e) return null; // not recorded
  return ['circc', 'cpma', 'cpc', 'cic', 'ccs', 'crc', 'ipdrg', 'surgery', 'amct'].some((k) => family.includes(k) && e.includes(k)) || e.includes(family) || family.includes(e);
};

// Shared with the alerts engine (set when the routes are registered)
export const topicPlanner = {};

export function registerTopicAllocationRoutes(router, deps) {
  const {
    canPlanTopics, myTrainerId, isTrainerLeader, batchMatchKey, pushNotification, notifyBatch,
    livekitConfigured, LIVEKIT_NOT_CONFIGURED, classRoomName, endLivekitRoom, stopClassRecording, endZoomMeeting,
    isSessionLive, trainerSessionView
  } = deps;
  const who = (req) => String(req.user?.name || req.user?.userName || req.user?.email || 'Leader');
  const meId = (req) => myTrainerId(req) || String(req.query?.trainerId || req.body?.trainerId || '').trim();

  // ---- Classes running on a date, with their next topic -------------------
  async function classesOn(date) {
    const [batches, syllabi, trainers, plans, covers] = await Promise.all([
      Batch.find({ status: 'Active', mode: 'Online' }).select('batchName batchKey course trainerId trainerName branch scheduledTime days startDate endDate maxStudents').lean(),
      BatchSyllabus.find({}).select('batch batchKey course modules').lean(),
      Trainer.find({ active: { $ne: false } }).select('trainerId trainerName branchName languages expertCourse courseKey specialization leaves role leaderAccount').lean(),
      TopicClassPlan.find({ date, status: { $in: ['planned', 'live', 'completed'] } }).lean(),
      ClassCover.find({ date }).select('batchKey coverTrainerId originalTrainerId startMin endMin').lean()
    ]);
    const names = batches.map((b) => b.batchName);
    const counts = new Map();
    if (names.length) {
      const rows = await Student.aggregate([{ $match: { batchName: { $in: names } } }, { $group: { _id: '$batchName', n: { $sum: 1 } } }]);
      rows.forEach((r) => counts.set(batchMatchKey(r._id), (counts.get(batchMatchKey(r._id)) || 0) + r.n));
    }
    const sylByKey = new Map(syllabi.map((s) => [s.batchKey || batchMatchKey(s.batch), s]));
    const tById = new Map(trainers.map((t) => [t.trainerId, t]));
    const planned = new Map();
    plans.forEach((p) => p.batches.forEach((b) => planned.set(b.batchKey, p)));
    const classes = [];
    for (const b of batches) {
      if (!runsOn(b.days, date)) continue;
      if (isYmd(b.startDate) && b.startDate > date) continue;
      if (isYmd(b.endDate) && b.endDate < date) continue;
      const slot = parseSlot(b.scheduledTime);
      if (!slot) continue;
      const key = b.batchKey || batchMatchKey(b.batchName);
      const syl = sylByKey.get(key);
      const next = (syl?.modules || []).find((m) => !m.done);
      const t = tById.get(b.trainerId);
      const { level, family } = courseParts(b.course || syl?.course || '');
      classes.push({
        batch: b.batchName, batchKey: key, course: b.course || syl?.course || '', family, level,
        branch: b.branch || t?.branchName || '', trainerId: b.trainerId || '', trainerName: b.trainerName || t?.trainerName || '',
        languages: langsOf(t), startMin: slot.startMin, endMin: slot.endMin, time: `${fmtClock(slot.startMin)} – ${fmtClock(slot.endMin)}`,
        students: counts.get(key) || 0, topic: next?.name || '', topicKey: norm(next?.name || ''),
        noSyllabus: !syl || !(syl.modules || []).length, syllabusDone: Boolean(syl && (syl.modules || []).length && !next),
        planId: planned.get(key) ? String(planned.get(key)._id) : ''
      });
    }
    return { classes, trainers, plans, covers, batches };
  }

  // Who can teach a group: common language, free at that time, not on leave
  function candidatesFor(group, ctx, date, excludePlanId = '') {
    const { trainers, classes, plans, covers } = ctx;
    const inGroup = new Set(group.batches.map((b) => b.trainerId));
    const groupKeys = new Set(group.batches.map((b) => b.batchKey));
    const out = [];
    for (const t of trainers) {
      const langs = langsOf(t);
      const common = group.languages.filter((l) => langs.some((x) => norm(x) === norm(l)));
      if (!common.length) continue;
      if (onLeave(t, date)) continue;
      const clash = classes.find((c) => c.trainerId === t.trainerId && !groupKeys.has(c.batchKey) && !c.planId && overlaps(c.startMin, c.endMin, group.startMin, group.endMin));
      const planClash = plans.find((p) => p.status !== 'cancelled' && String(p._id) !== excludePlanId && p.trainerId === t.trainerId && overlaps(p.startMin, p.endMin, group.startMin, group.endMin));
      const coverClash = covers.find((c) => c.coverTrainerId === t.trainerId && c.startMin !== null && overlaps(c.startMin, c.endMin ?? c.startMin + DEFAULT_DURATION, group.startMin, group.endMin));
      if (clash || planClash || coverClash) continue;
      const expert = expertIn(t, group.family);
      if (expert === false) continue;
      const todayLoad = classes.filter((c) => c.trainerId === t.trainerId && !groupKeys.has(c.batchKey)).length + plans.filter((p) => p.trainerId === t.trainerId && p.status !== 'cancelled').length;
      let score = 0;
      const why = [];
      if (inGroup.has(t.trainerId)) { score += 3; why.push('already teaches one of these batches'); }
      if (expert) { score += 2; why.push(`${t.expertCourse || t.specialization || 'course'} expert`); }
      score -= todayLoad * 0.5;
      why.push(todayLoad ? `${todayLoad} other class${todayLoad === 1 ? '' : 'es'} today` : 'no other class today');
      out.push({ trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '', languages: common, score, why: why.join(' · '), inGroup: inGroup.has(t.trainerId) });
    }
    return out.sort((a, b) => b.score - a.score || a.trainerName.localeCompare(b.trainerName)).slice(0, 8);
  }

  function buildGroups(ctx, date) {
    const open = ctx.classes.filter((c) => !c.planId && c.topicKey && c.students > 0);
    const byKey = new Map();
    for (const c of open) {
      const k = `${c.family}|${c.level}|${c.topicKey}`;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(c);
    }
    const groups = [];
    for (const list of byKey.values()) {
      list.sort((a, b) => a.startMin - b.startMin);
      let cur = null;
      const flush = () => { if (cur && cur.batches.length >= 2) groups.push(cur); cur = null; };
      for (const c of list) {
        const common = cur ? cur.languages.filter((l) => c.languages.some((x) => norm(x) === norm(l))) : c.languages;
        const fits = cur && c.startMin - cur.startMin <= WINDOW_MIN && cur.students + c.students <= MAX_STUDENTS && common.length;
        if (!fits) {
          flush();
          cur = { topic: c.topic, topicKey: c.topicKey, course: c.course, family: c.family, level: c.level, languages: [...c.languages], startMin: c.startMin, endMin: c.endMin, students: 0, batches: [] };
        } else {
          cur.languages = common;
        }
        cur.batches.push(c);
        cur.students += c.students;
        cur.endMin = Math.max(cur.endMin, c.startMin + (c.endMin - c.startMin));
      }
      flush();
    }
    return groups.map((g) => {
      const duration = Math.max(...g.batches.map((b) => b.endMin - b.startMin));
      const trainersNow = new Set(g.batches.map((b) => b.trainerId || b.batch)).size;
      const existingHours = g.batches.reduce((n, b) => n + (b.endMin - b.startMin) / 60, 0);
      const group = {
        ...g, id: `${g.family}|${g.level}|${g.topicKey}|${g.startMin}`, endMin: g.startMin + duration,
        time: `${fmtClock(g.startMin)} – ${fmtClock(g.startMin + duration)}`,
        trainersNow, existingHours: Math.round(existingHours * 10) / 10, optimisedHours: Math.round((duration / 60) * 10) / 10
      };
      group.hoursSaved = Math.round((group.existingHours - group.optimisedHours) * 10) / 10;
      group.savedPct = group.existingHours ? Math.round((group.hoursSaved / group.existingHours) * 100) : 0;
      group.candidates = candidatesFor(group, ctx, date);
      return group;
    }).sort((a, b) => b.hoursSaved - a.hoursSaved || a.startMin - b.startMin);
  }

  Object.assign(topicPlanner, { classesOn, buildGroups, candidatesFor });

  const planView = (p) => ({
    id: String(p._id), date: p.date, topic: p.topic, course: p.course, level: p.level, language: p.language,
    startMin: p.startMin, endMin: p.endMin, time: `${fmtClock(p.startMin)} – ${fmtClock(p.endMin)}`,
    trainerId: p.trainerId, trainerName: p.trainerName, batches: p.batches.map((b) => ({ batch: b.batch, branch: b.branch, trainerName: b.trainerName, trainerId: b.trainerId, students: b.students, attendanceSaved: Boolean(b.attendanceSaved) })),
    students: p.students, hoursSaved: p.hoursSaved, status: p.status, sessionId: p.sessionId, startedAt: p.startedAt, endedAt: p.endedAt,
    createdBy: p.createdBy, notes: p.notes, cancelReason: p.cancelReason
  });

  // ---- Planner ------------------------------------------------------------
  router.get('/trainer/topic-allocation/planner', async (req, res) => {
    try {
      if (!canPlanTopics(req)) return res.status(403).json({ error: 'Only the Head of Trainer, Managers and TLs can plan topic classes.' });
      const date = isYmd(req.query.date) ? req.query.date : istYmd();
      const ctx = await classesOn(date);
      const groups = buildGroups(ctx, date);
      const grouped = new Set(groups.flatMap((g) => g.batches.map((b) => b.batchKey)));
      const singles = ctx.classes.filter((c) => !grouped.has(c.batchKey) && !c.planId)
        .map((c) => ({ ...c, reason: c.noSyllabus ? 'No syllabus set for this batch' : c.syllabusDone ? 'Syllabus completed' : !c.students ? 'No students' : 'No other batch on this topic within 1 hour' }))
        .sort((a, b) => a.startMin - b.startMin);
      const plans = ctx.plans.map(planView).sort((a, b) => a.startMin - b.startMin);
      res.json({
        date, rules: { windowMin: WINDOW_MIN, maxStudents: MAX_STUDENTS },
        totals: {
          classes: ctx.classes.length, combinable: groups.length,
          hoursSavable: Math.round(groups.reduce((n, g) => n + g.hoursSaved, 0) * 10) / 10,
          hoursSaved: Math.round(plans.filter((p) => p.status !== 'cancelled').reduce((n, p) => n + (p.hoursSaved || 0), 0) * 10) / 10
        },
        groups, singles, plans
      });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.post('/trainer/topic-allocation/plans', async (req, res) => {
    try {
      if (!canPlanTopics(req)) return res.status(403).json({ error: 'Only the Head of Trainer, Managers and TLs can create topic classes.' });
      const b = req.body || {};
      const date = isYmd(b.date) ? b.date : istYmd();
      if (date < istYmd()) throw httpErr(400, 'Pick today or a future date.');
      const wanted = [...new Set((Array.isArray(b.batches) ? b.batches : []).map((x) => batchMatchKey(x)).filter(Boolean))];
      if (wanted.length < 2) throw httpErr(400, 'Pick at least 2 batches to combine.');
      const ctx = await classesOn(date);
      const chosen = wanted.map((k) => ctx.classes.find((c) => c.batchKey === k));
      if (chosen.some((c) => !c)) throw httpErr(400, 'One of the batches has no online class on that date.');
      const taken = chosen.find((c) => c.planId);
      if (taken) throw httpErr(409, `${taken.batch} is already in a topic class on ${date}.`);
      const fam = new Set(chosen.map((c) => `${c.family}|${c.level}`));
      if (fam.size > 1) throw httpErr(400, 'All batches must be the same course and level.');
      const startMin = Math.min(...chosen.map((c) => c.startMin));
      if (Math.max(...chosen.map((c) => c.startMin)) - startMin > WINDOW_MIN) throw httpErr(400, 'Class start times must be within 1 hour of each other.');
      const students = chosen.reduce((n, c) => n + c.students, 0);
      if (students > MAX_STUDENTS) throw httpErr(400, `Too many students (${students}) — a combined class can have at most ${MAX_STUDENTS}.`);
      const topic = String(b.topic || chosen[0].topic || '').trim().slice(0, 200);
      if (!topic) throw httpErr(400, 'Topic is required.');
      const duration = Math.max(...chosen.map((c) => c.endMin - c.startMin));
      const requestedStart = Number.isFinite(Number(b.startMin)) ? Math.round(Number(b.startMin)) : startMin;
      const group = {
        family: chosen[0].family, startMin: requestedStart, endMin: requestedStart + duration, batches: chosen,
        languages: chosen.reduce((acc, c) => acc.filter((l) => c.languages.some((x) => norm(x) === norm(l))), chosen[0].languages)
      };
      const language = String(b.language || group.languages[0] || '').trim();
      if (!language) throw httpErr(400, 'These batches have no teaching language in common.');
      group.languages = [language];
      const cands = candidatesFor(group, ctx, date);
      const trainerId = String(b.trainerId || '').trim();
      const t = cands.find((c) => c.trainerId === trainerId);
      if (!t) throw httpErr(409, 'That trainer is not free at this time, is on leave, or does not teach in this language. Pick one from the list.');
      if (date === istYmd() && requestedStart + duration <= istNowMin()) throw httpErr(400, 'That class time is already over today.');
      const existingHours = chosen.reduce((n, c) => n + (c.endMin - c.startMin) / 60, 0);
      const plan = await TopicClassPlan.create({
        date, topic, topicKey: norm(topic), course: chosen[0].course, level: chosen[0].level, language,
        startMin: requestedStart, endMin: requestedStart + duration, trainerId: t.trainerId, trainerName: t.trainerName,
        batches: chosen.map((c) => ({ batch: c.batch, batchKey: c.batchKey, trainerId: c.trainerId, trainerName: c.trainerName, branch: c.branch, students: c.students, startMin: c.startMin })),
        students, hoursSaved: Math.round((existingHours - duration / 60) * 10) / 10,
        notes: String(b.notes || '').trim().slice(0, 500), createdBy: who(req)
      });
      const when = `${date} at ${fmtClock(plan.startMin)}`;
      await pushNotification({
        audience: 'trainer', recipientId: t.trainerId, recipientName: t.trainerName, type: 'topic_class',
        title: `Topic class assigned: ${topic}`,
        message: `${who(req)} assigned you a combined class on ${when} for ${chosen.length} batches (${students} students): ${chosen.map((c) => c.batch).join(', ')}. Start it from Topic Classes.`,
        createdBy: who(req)
      });
      for (const c of chosen) {
        if (c.trainerId && c.trainerId !== t.trainerId) {
          await pushNotification({
            audience: 'trainer', recipientId: c.trainerId, recipientName: c.trainerName, type: 'topic_class',
            title: `${c.batch}: class combined on ${date}`,
            message: `"${topic}" for ${c.batch} on ${when} will be taught by ${t.trainerName} in a combined topic class. You don't need to start this batch's class that day.`,
            createdBy: who(req)
          });
        }
        await notifyBatch(c.batch, {
          type: 'live', title: `Class on ${date}: ${topic}`,
          message: `Your class on ${when} is a combined topic class with ${t.trainerName} (${language}). Open Live Classes to join when it starts.`,
          createdBy: who(req)
        });
      }
      res.status(201).json({ success: true, plan: planView(plan) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  // ---- Trainer side -------------------------------------------------------
  const canRun = (req, p) => isTrainerLeader(req) || (meId(req) && meId(req) === p.trainerId);
  const loadPlan = async (id) => {
    if (!mongoose.isValidObjectId(id)) throw httpErr(400, 'Invalid topic class');
    const p = await TopicClassPlan.findById(id);
    if (!p) throw httpErr(404, 'Topic class not found');
    return p;
  };

  router.get('/trainer/topic-classes', async (req, res) => {
    try {
      const me = meId(req);
      const from = isYmd(req.query.from) ? req.query.from : istYmd(Date.now() - 864e5);
      const to = isYmd(req.query.to) ? req.query.to : istYmd(Date.now() + 7 * 864e5);
      const base = { date: { $gte: from, $lte: to } };
      const [mine, combined] = await Promise.all([
        me ? TopicClassPlan.find({ ...base, trainerId: me }).sort({ date: 1, startMin: 1 }).lean() : [],
        me ? TopicClassPlan.find({ ...base, trainerId: { $ne: me }, 'batches.trainerId': me, status: { $ne: 'cancelled' } }).sort({ date: 1, startMin: 1 }).lean() : []
      ]);
      res.json({ today: istYmd(), mine: mine.map(planView), myBatchesCombined: combined.map(planView) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.get('/trainer/topic-classes/:id', async (req, res) => {
    try {
      const p = await loadPlan(req.params.id);
      const me = meId(req);
      if (!canRun(req, p) && !p.batches.some((b) => b.trainerId === me)) return res.status(403).json({ error: 'Not your topic class.' });
      const students = await Student.find({ batchName: { $in: p.batches.map((b) => b.batch) } }).select('studentId name batchName mode').lean();
      const sess = p.sessionId && mongoose.isValidObjectId(p.sessionId) ? await LiveClassSession.findById(p.sessionId).lean() : null;
      res.json({
        plan: planView(p),
        session: sess ? trainerSessionView(sess) : null,
        batches: p.batches.map((b) => ({
          batch: b.batch, branch: b.branch, trainerName: b.trainerName, attendanceSaved: Boolean(b.attendanceSaved),
          students: students.filter((s) => batchMatchKey(s.batchName) === b.batchKey).map((s) => ({ studentId: s.studentId || String(s._id), name: s.name, mode: s.mode }))
        }))
      });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.post('/trainer/topic-classes/:id/start', async (req, res) => {
    try {
      const p = await loadPlan(req.params.id);
      if (!canRun(req, p)) return res.status(403).json({ error: 'Only the assigned trainer can start this class.' });
      if (p.status === 'cancelled') throw httpErr(409, 'This topic class was cancelled.');
      if (p.status === 'completed') throw httpErr(409, 'This topic class has already ended.');
      if (p.date !== istYmd()) throw httpErr(409, `This class is on ${p.date} — it can be started only on that day.`);
      if (istNowMin() < p.startMin - 30) throw httpErr(409, `You can start this class from ${fmtClock(p.startMin - 30)}.`);
      if (!livekitConfigured()) throw httpErr(503, LIVEKIT_NOT_CONFIGURED);
      if (p.sessionId && mongoose.isValidObjectId(p.sessionId)) {
        const ex = await LiveClassSession.findById(p.sessionId);
        if (ex && isSessionLive(ex)) return res.json({ plan: planView(p), session: trainerSessionView(ex) });
      }
      // One live class per trainer: close anything else still open
      const stale = await LiveClassSession.find({ trainerId: p.trainerId, isLive: true });
      for (const s of stale) {
        if (s.meetingSource === 'zoom_api' && s.zoomMeetingId && endZoomMeeting) await endZoomMeeting(s.zoomMeetingId);
        if (s.meetingSource === 'livekit') { await stopClassRecording(s); await endLivekitRoom(s.roomName); }
        s.isLive = false; s.endedAt = new Date(); await s.save();
      }
      const sess = new LiveClassSession({
        trainerId: p.trainerId, trainerName: p.trainerName,
        batch: `${p.topic} · Topic class`, course: p.course, topic: p.topic,
        combinedBatches: p.batches.map((b) => b.batch), topicClassId: String(p._id),
        isLive: true, startedAt: new Date(), meetingSource: 'livekit'
      });
      sess.roomName = classRoomName(sess);
      await sess.save();
      p.status = 'live'; p.sessionId = String(sess._id); p.startedAt = sess.startedAt;
      await p.save();
      for (const b of p.batches) {
        await notifyBatch(b.batch, { type: 'live', title: `${p.trainerName} is live now`, message: `${p.topic} (combined topic class) has started — open Live Classes to join.`, createdBy: p.trainerName });
      }
      res.json({ plan: planView(p), session: trainerSessionView(sess) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.post('/trainer/topic-classes/:id/end', async (req, res) => {
    try {
      const p = await loadPlan(req.params.id);
      if (!canRun(req, p)) return res.status(403).json({ error: 'Only the assigned trainer can end this class.' });
      const sess = p.sessionId && mongoose.isValidObjectId(p.sessionId) ? await LiveClassSession.findById(p.sessionId) : null;
      if (sess && sess.isLive) {
        if (sess.meetingSource === 'livekit') { await stopClassRecording(sess); await endLivekitRoom(sess.roomName); }
        sess.isLive = false;
        sess.endedAt = new Date();
        (sess.joins || []).forEach((j) => {
          const mins = Math.max(0, Math.round((new Date(j.lastJoinAt || sess.endedAt) - new Date(j.joinedAt)) / 60000));
          j.durationMinutes = Math.max(j.durationMinutes || 0, mins);
        });
        await sess.save();
      }
      p.status = 'completed'; p.endedAt = sess?.endedAt || new Date();
      await p.save();
      res.json({ plan: planView(p), session: sess ? trainerSessionView(sess) : null });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.post('/trainer/topic-classes/:id/cancel', async (req, res) => {
    try {
      if (!canPlanTopics(req)) return res.status(403).json({ error: 'Only the Head of Trainer, Managers and TLs can cancel topic classes.' });
      const p = await loadPlan(req.params.id);
      if (p.status === 'live') throw httpErr(409, 'This class is live — the trainer must end it first.');
      if (p.status === 'completed') throw httpErr(409, 'This class has already happened.');
      p.status = 'cancelled'; p.cancelledBy = who(req); p.cancelReason = String(req.body?.reason || '').trim().slice(0, 300);
      await p.save();
      const when = `${p.date} at ${fmtClock(p.startMin)}`;
      const notify = new Map([[p.trainerId, p.trainerName], ...p.batches.map((b) => [b.trainerId, b.trainerName])]);
      for (const [id, name] of notify) {
        if (!id) continue;
        await pushNotification({ audience: 'trainer', recipientId: id, recipientName: name, type: 'topic_class', title: `Topic class cancelled: ${p.topic}`, message: `The combined class on ${when} was cancelled by ${who(req)}. Each batch goes back to its own trainer.${p.cancelReason ? ` Reason: ${p.cancelReason}` : ''}`, createdBy: who(req) });
      }
      for (const b of p.batches) await notifyBatch(b.batch, { type: 'live', title: `Class update for ${p.date}`, message: `The combined topic class on ${when} is cancelled — your own trainer will take your class.`, createdBy: who(req) });
      res.json({ success: true, plan: planView(p) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  router.put('/trainer/topic-classes/:id/attendance-done', async (req, res) => {
    try {
      const p = await loadPlan(req.params.id);
      if (!canRun(req, p)) return res.status(403).json({ error: 'Only the assigned trainer can save this attendance.' });
      const key = batchMatchKey(req.body?.batch || '');
      const b = p.batches.find((x) => x.batchKey === key);
      if (!b) throw httpErr(400, 'That batch is not in this topic class.');
      b.attendanceSaved = true;
      await p.save();
      if (p.batches.every((x) => x.attendanceSaved) && p.sessionId && mongoose.isValidObjectId(p.sessionId)) {
        await LiveClassSession.updateOne({ _id: p.sessionId }, { $set: { attendanceSaved: true } });
      }
      res.json({ success: true, plan: planView(p) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
}

// Used by the batch Start Class route and attendance permission checks
export async function topicPlanForBatch(batchKey, date, statuses = ['planned', 'live']) {
  return TopicClassPlan.findOne({ date, status: { $in: statuses }, 'batches.batchKey': batchKey }).lean();
}
export { fmtClock as topicFmtClock, parseSlot, runsOn };
