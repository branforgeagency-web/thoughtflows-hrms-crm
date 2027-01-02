import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import Branch from '../models/Branch.js';
import Student from '../models/Student.js';
import LiveClassSession from '../models/LiveClassSession.js';
import ClassAttendance from '../models/ClassAttendance.js';
import ClassCover from '../models/ClassCover.js';
import RevisionSession from '../models/RevisionSession.js';
import MockInterviewSession from '../models/MockInterviewSession.js';
import TopicClassPlan from '../models/TopicClassPlan.js';
import { parseSlot, runsOn } from './topicAllocation.js';
import { loadScheduled, scheduledStatus, sessionOf, SESSION_TYPES } from '../utils/classSchedule.js';
import { regularReplaced } from '../utils/trainerAvailability.js';

// ============================================================================
// NATIONAL ACADEMIC CALENDAR — three levels of allocation
//   Level 1  National: visibility of every class across India (everyone can view)
//   Level 2  Regions:  Tamil Nadu & Kerala · Telugu & West — each region allocates its own classes
//   Level 3  Type:     Offline classes · Online classes · Guided practice
//   GET  /training/national-calendar?from&to
//   GET  /training/national-calendar/cover-options?date&batch&trainerId
//   POST /training/national-calendar/allocate   { date, batch, trainerId, coverTrainerId }
// Allocation: Head of Trainer → any region · Managers / TLs → their own region only.
// ============================================================================

const IST = 330;
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const istNowMin = () => { const x = new Date(Date.now() + IST * 60000); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const shiftYmd = (ymd, days) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + days * 864e5).toISOString().slice(0, 10);
const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const normName = (s = '') => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const fmtClock = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
const httpErr = (status, message) => Object.assign(new Error(message), { status });

export const REGIONS = [
  { key: 'south', label: 'Tamil Nadu & Kerala' },
  { key: 'telugu_west', label: 'Telugu & West Region' }
];
const SOUTH_RX = /tamil|coimbatore|\bcbe\b|saravanampatti|\bsvm\b|hopes|gandhipuram|\bgpm\b|salem|trichy|tiruchi|theni|madurai|erode|tiruppur|tirupur|chennai|kerala|kochi|cochin|ernakulam|trivandrum|thiruvananthapuram|calicut|kozhikode|kollam|thrissur|nagercoil|pondicherry|puducherry/i;
const TELUGU_WEST_RX = /telangana|andhra|hyderabad|ameerpet|dilsukh|dsnr|tirupati|vizag|visakhapatnam|vijayawada|guntur|warangal|nellore|mumbai|pune|maharashtra|gujarat|ahmedabad|goa|karnataka|bangalore|bengaluru|mysore|west/i;
const TYPES = { offline: 'Offline classes', online: 'Online classes', practice: 'Guided practice' };

// Shared with the alerts engine (set when the routes are registered)
export const nationalCalendar = {};

export function registerNationalCalendarRoutes(router, { trainerScope, batchMatchKey, isStrictTrainingHead, trainingLeaderRole, pushNotification }) {
  // Branch → region, using the Branches master (state / aliases) + keywords
  async function regionResolver() {
    const branches = await Branch.find({}).select('name code city state aliases').lean().catch(() => []);
    const map = new Map();
    for (const b of branches) {
      const text = [b.name, b.city, b.state, ...(b.aliases || [])].join(' ');
      const r = SOUTH_RX.test(text) ? 'south' : TELUGU_WEST_RX.test(text) ? 'telugu_west' : '';
      if (!r) continue;
      [b.name, b.code, b.city, ...(b.aliases || [])].filter(Boolean).forEach((k) => map.set(norm(k), r));
    }
    return (branchText = '') => {
      const s = String(branchText || '');
      if (!s.trim()) return '';
      const k = norm(s);
      if (map.has(k)) return map.get(k);
      for (const [name, r] of map) if (name.length >= 4 && (k.includes(name) || name.includes(k))) return r;
      return SOUTH_RX.test(s) ? 'south' : TELUGU_WEST_RX.test(s) ? 'telugu_west' : '';
    };
  }

  async function leaderRegions(req, regionOf, trainers) {
    if (isStrictTrainingHead(req)) return REGIONS.map((r) => r.key);
    if (!['manager', 'tl'].includes(trainingLeaderRole(req))) return [];
    const scope = await trainerScope(req);
    const me = (scope.list || []).find((t) => (req.user?.trainerId && t.trainerId === req.user.trainerId) || normName(t.trainerName) === normName(req.user?.name));
    const counts = {};
    const mine = me ? [me] : [];
    (mine.length ? mine : scope.list || []).forEach((t) => {
      const full = trainers.find((x) => x.trainerId === t.trainerId) || t;
      const r = regionOf(full.branchName) || regionOf(full.zone) || regionOf(full.zoneLabel);
      if (r) counts[r] = (counts[r] || 0) + 1;
    });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return top ? [top[0]] : [];
  }

  // ---- Every class / practice session in the range ------------------------
  async function build(from, to) {
    const regionOf = await regionResolver();
    const dates = [];
    for (let d = from; d <= to; d = shiftYmd(d, 1)) dates.push(d);
    const [trainers, batches, covers, plans, revisions, mocks, live, attendance, scheduled] = await Promise.all([
      Trainer.find({ active: { $ne: false } }).select('trainerId trainerName branchName zone zoneLabel languages expertCourse specialization courseKey leaves').lean(),
      Batch.find({ status: 'Active' }).select('batchName batchKey course mode branch trainerId trainerName scheduledTime days startDate endDate').lean(),
      ClassCover.find({ date: { $gte: from, $lte: to } }).lean(),
      TopicClassPlan.find({ date: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } }).lean(),
      RevisionSession.find({ date: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } }).lean(),
      MockInterviewSession.find({ date: { $gte: from, $lte: to }, status: { $nin: ['cancelled'] } }).select('studentName course batch interviewerId interviewerName interviewerBranch date startMin durationMin mode status').lean(),
      LiveClassSession.find({ startedAt: { $gte: new Date(`${from}T00:00:00+05:30`), $lt: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 864e5) } }).select('batch combinedBatches startedAt endedAt isLive trainerId scheduledClassId').lean(),
      ClassAttendance.find({ date: { $gte: from, $lte: to } }).select('batch date').lean(),
      loadScheduled(from, to)
    ]);
    const tById = new Map(trainers.map((t) => [t.trainerId, t]));
    const regionOfTrainer = (id) => { const t = tById.get(id); return t ? (regionOf(t.branchName) || regionOf(t.zone) || regionOf(t.zoneLabel)) : ''; };
    const onLeave = (id, date) => (tById.get(id)?.leaves || []).some((l) => l.status === 'approved' && l.from && l.from <= date && date <= (l.to || l.from));
    const counts = new Map();
    if (batches.length) {
      const rows = await Student.aggregate([{ $match: { batchName: { $in: batches.map((b) => b.batchName) } } }, { $group: { _id: '$batchName', n: { $sum: 1 } } }]);
      rows.forEach((r) => counts.set(batchMatchKey(r._id), (counts.get(batchMatchKey(r._id)) || 0) + r.n));
    }
    const today = istYmd();
    const nowMin = istNowMin();
    const items = [];
    for (const date of dates) {
      const planned = new Map();
      plans.filter((p) => p.date === date).forEach((p) => p.batches.forEach((b) => planned.set(b.batchKey, p)));
      for (const b of batches) {
        if (!runsOn(b.days, date)) continue;
        if (isYmd(b.startDate) && b.startDate > date) continue;
        if (isYmd(b.endDate) && b.endDate < date) continue;
        const slot = parseSlot(b.scheduledTime);
        if (!slot) continue;
        const key = b.batchKey || batchMatchKey(b.batchName);
        if (planned.has(key)) continue; // shown as its combined topic class
        if (regularReplaced(scheduled, key, date, slot)) continue; // a class on the Trainer Calendar takes its place
        const cover = covers.find((c) => c.date === date && c.batchKey === key);
        const trainerId = cover?.coverTrainerId || b.trainerId || '';
        const trainerName = cover?.coverTrainerName || b.trainerName || '';
        const branch = b.branch || tById.get(b.trainerId)?.branchName || '';
        const region = regionOf(b.mode === 'Online' ? '' : branch) || regionOfTrainer(b.trainerId) || regionOf(branch);
        const sess = live.find((s) => !s.scheduledClassId && istYmd(s.startedAt) === date && (batchMatchKey(s.batch) === key || (s.combinedBatches || []).some((x) => batchMatchKey(x) === key)));
        const marked = attendance.some((a) => a.date === date && batchMatchKey(a.batch) === key);
        const needsTrainer = !cover && (!b.trainerId || onLeave(b.trainerId, date));
        const status = sess?.isLive ? 'live' : (sess?.endedAt || marked) ? 'done' : needsTrainer ? 'needs_trainer'
          : date < today || (date === today && slot.endMin <= nowMin) ? 'not_held' : 'scheduled';
        items.push({
          id: `b|${date}|${key}`, kind: 'batch', type: b.mode === 'Classroom' ? 'offline' : 'online', date,
          startMin: slot.startMin, endMin: slot.endMin, time: `${fmtClock(slot.startMin)} – ${fmtClock(slot.endMin)}`,
          title: b.batchName, batch: b.batchName, course: b.course || '', branch, region,
          trainerId, trainerName, originalTrainerId: b.trainerId || '', originalTrainerName: b.trainerName || '',
          covered: Boolean(cover), coveredBy: cover?.assignedBy || '', students: counts.get(key) || 0, status, needsTrainer: status === 'needs_trainer'
        });
      }
      // Classes scheduled on the Trainer Calendar
      for (const s of scheduled.filter((x) => x.date === date && x.status !== 'cancelled')) {
        const b = batches.find((x) => (x.batchKey || batchMatchKey(x.batchName)) === s.batchKey);
        const branch = b?.branch || tById.get(s.trainerId)?.branchName || '';
        const cover = covers.find((c) => c.date === date && c.batchKey === s.batchKey && c.originalTrainerId === s.trainerId && (c.startMin ?? 0) < s.endMin && s.startMin < (c.endMin ?? 1440));
        const st = scheduledStatus(s, sessionOf(s, live));
        const needs = st === 'scheduled' && !cover && onLeave(s.trainerId, date);
        items.push({
          id: `s|${s._id}`, kind: 'scheduled', type: s.provider === 'classroom' ? 'offline' : 'online', subtype: s.sessionType === 'regular' ? '' : SESSION_TYPES[s.sessionType], date,
          startMin: s.startMin, endMin: s.endMin, time: `${fmtClock(s.startMin)} – ${fmtClock(s.endMin)}`,
          title: `${s.batch} · ${s.topic}`, batch: s.batch, course: s.course || '', branch,
          region: regionOf(s.provider === 'classroom' ? branch : '') || regionOfTrainer(s.trainerId) || regionOf(branch),
          trainerId: cover?.coverTrainerId || s.trainerId, trainerName: cover?.coverTrainerName || s.trainerName, covered: Boolean(cover), originalTrainerId: s.trainerId, originalTrainerName: s.trainerName,
          students: s.audience === 'students' ? s.students.length : counts.get(s.batchKey) || 0,
          status: needs ? 'needs_trainer' : st === 'missed' ? 'not_held' : st, needsTrainer: needs
        });
      }
      for (const p of plans.filter((x) => x.date === date)) {
        items.push({
          id: `t|${p._id}`, kind: 'topic', type: 'online', date, startMin: p.startMin, endMin: p.endMin, time: `${fmtClock(p.startMin)} – ${fmtClock(p.endMin)}`,
          title: `${p.topic} · combined class`, batch: p.batches.map((b) => b.batch).join(', '), course: p.course, branch: [...new Set(p.batches.map((b) => b.branch).filter(Boolean))].join(', '),
          region: regionOfTrainer(p.trainerId) || regionOf(p.batches[0]?.branch), trainerId: p.trainerId, trainerName: p.trainerName,
          students: p.students, status: p.status === 'live' ? 'live' : p.status === 'completed' ? 'done' : 'scheduled', language: p.language
        });
      }
      for (const r of revisions.filter((x) => x.date === date)) {
        const start = Number.isFinite(r.startMin) ? r.startMin : 10 * 60;
        const end = start + (r.durationMin || 60);
        items.push({
          id: `r|${r._id}`, kind: 'revision', type: 'practice', date, startMin: start, endMin: end, time: `${fmtClock(start)} – ${fmtClock(end)}`,
          title: r.title || r.topic || 'Revision session', subtype: { cpc_revision: 'CPC revision', missed_topic: 'Missed-topic class', interview_excellence: 'Interview excellence', expert: 'Expert session' }[r.type] || 'Revision',
          batch: r.batch || '', course: r.course || '', branch: r.branch || tById.get(r.trainerId)?.branchName || '',
          region: regionOf(r.branch) || regionOfTrainer(r.trainerId), trainerId: r.trainerId || '', trainerName: r.trainerName || r.expertName || '',
          students: (r.students || []).length, status: r.status === 'completed' ? 'done' : 'scheduled', mode: r.mode || ''
        });
      }
      for (const m of mocks.filter((x) => x.date === date)) {
        const start = Number.isFinite(m.startMin) ? m.startMin : 10 * 60;
        const end = start + (m.durationMin || 30);
        items.push({
          id: `m|${m._id}`, kind: 'mock', type: 'practice', date, startMin: start, endMin: end, time: `${fmtClock(start)} – ${fmtClock(end)}`,
          title: `Mock interview · ${m.studentName || 'student'}`, subtype: 'Mock interview', batch: m.batch || '', course: m.course || '',
          branch: m.interviewerBranch || tById.get(m.interviewerId)?.branchName || '', region: regionOf(m.interviewerBranch) || regionOfTrainer(m.interviewerId),
          trainerId: m.interviewerId, trainerName: m.interviewerName || '', students: 1, status: m.status === 'completed' ? 'done' : m.status === 'live' ? 'live' : 'scheduled', mode: m.mode || ''
        });
      }
    }
    items.forEach((i) => { if (!i.region) i.region = 'unmapped'; });
    items.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin || a.title.localeCompare(b.title));
    return { items, trainers, regionOf, regionOfTrainer, onLeave, covers, plans, revisions, mocks, batches };
  }

  // Free, same-region trainers for a class (course experts and same branch first)
  function coverOptions(D, item, excludeId = '') {
    const busy = (id) => D.items.some((i) => i.trainerId === id && i.id !== item.id && i.date === item.date && overlaps(i.startMin, i.endMin, item.startMin, item.endMin));
    const family = norm(item.course).replace(/beginner|intermediate|advanced|online|classroom/g, '');
    return D.trainers
      .filter((t) => t.trainerId !== (excludeId || item.originalTrainerId) && D.regionOfTrainer(t.trainerId) === item.region && !D.onLeave(t.trainerId, item.date) && !busy(t.trainerId))
      .map((t) => {
        const e = norm(`${t.expertCourse || ''} ${t.courseKey || ''} ${t.specialization || ''}`);
        const courseMatch = Boolean(e && family && (e.includes(family) || family.includes(e) || ['amct', 'cpc', 'crc', 'cic', 'cpma', 'circc'].some((k) => e.includes(k) && family.includes(k))));
        const load = D.items.filter((i) => i.trainerId === t.trainerId && i.date === item.date).length;
        return { trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '', courseMatch, sameBranch: norm(t.branchName) === norm(item.branch), load, languages: t.languages || [] };
      })
      .sort((a, b) => (b.courseMatch - a.courseMatch) || (b.sameBranch - a.sameBranch) || a.load - b.load || a.trainerName.localeCompare(b.trainerName));
  }
  Object.assign(nationalCalendar, { build, coverOptions, leaderRegions, regionResolver });

  router.get('/training/national-calendar', async (req, res) => {
    try {
      const from = isYmd(req.query.from) ? req.query.from : istYmd();
      const to = isYmd(req.query.to) && req.query.to >= from ? req.query.to : from;
      if (new Date(to) - new Date(from) > 13 * 864e5) throw httpErr(400, 'Pick 14 days or less');
      const D = await build(from, to);
      const allocRegions = await leaderRegions(req, D.regionOf, D.trainers);
      const count = (list) => ({
        total: list.length, offline: list.filter((i) => i.type === 'offline').length, online: list.filter((i) => i.type === 'online').length,
        practice: list.filter((i) => i.type === 'practice').length, needsTrainer: list.filter((i) => i.needsTrainer).length,
        live: list.filter((i) => i.status === 'live').length, students: list.filter((i) => i.type !== 'practice').reduce((n, i) => n + (i.students || 0), 0),
        trainers: new Set(list.map((i) => i.trainerId).filter(Boolean)).size
      });
      const regions = [...REGIONS, { key: 'unmapped', label: 'Branch not mapped' }].map((r) => {
        const list = D.items.filter((i) => i.region === r.key);
        return {
          ...r, ...count(list), canAllocate: allocRegions.includes(r.key),
          branches: [...new Set(list.map((i) => i.branch).filter(Boolean).flatMap((b) => b.split(', ')))].sort()
        };
      }).filter((r) => r.key !== 'unmapped' || r.total);
      res.json({ from, to, today: istYmd(), types: TYPES, national: count(D.items), regions, myRegions: allocRegions, items: D.items });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  // Free trainers of the same region for a class that needs a trainer
  router.get('/training/national-calendar/cover-options', async (req, res) => {
    try {
      const { date, batch, trainerId = '' } = req.query;
      if (!isYmd(date) || !batch) throw httpErr(400, 'date and batch are required');
      const D = await build(date, date);
      const key = batchMatchKey(batch);
      const item = D.items.find((i) => i.kind === 'batch' && batchMatchKey(i.batch) === key);
      if (!item) throw httpErr(404, 'That class is not on the calendar for this date.');
      const allocRegions = await leaderRegions(req, D.regionOf, D.trainers);
      if (!allocRegions.includes(item.region)) throw httpErr(403, 'You can allocate classes only in your own region.');
      res.json({ item, options: coverOptions(D, item, trainerId) });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  router.post('/training/national-calendar/allocate', async (req, res) => {
    try {
      const { date, batch, coverTrainerId } = req.body || {};
      if (!isYmd(date) || !batch || !coverTrainerId) throw httpErr(400, 'date, batch and coverTrainerId are required');
      if (date < istYmd()) throw httpErr(400, 'That date has passed.');
      const D = await build(date, date);
      const key = batchMatchKey(batch);
      const item = D.items.find((i) => i.kind === 'batch' && batchMatchKey(i.batch) === key);
      if (!item) throw httpErr(404, 'That class is not on the calendar for this date.');
      const allocRegions = await leaderRegions(req, D.regionOf, D.trainers);
      if (!allocRegions.includes(item.region)) throw httpErr(403, 'You can allocate classes only in your own region.');
      const sub = D.trainers.find((t) => t.trainerId === coverTrainerId);
      if (!sub) throw httpErr(404, 'Trainer not found');
      if (D.regionOfTrainer(coverTrainerId) !== item.region) throw httpErr(400, 'Pick a trainer from the same region.');
      if (D.onLeave(coverTrainerId, date)) throw httpErr(409, `${sub.trainerName} is on leave that day.`);
      if (D.items.some((i) => i.trainerId === coverTrainerId && i.id !== item.id && overlaps(i.startMin, i.endMin, item.startMin, item.endMin))) throw httpErr(409, `${sub.trainerName} already has a class at that time.`);
      const by = String(req.user?.name || '');
      const doc = await ClassCover.findOneAndUpdate(
        { date, originalTrainerId: item.originalTrainerId || 'unassigned', batchKey: key },
        { $set: {
          batch: item.batch, course: item.course, startMin: item.startMin, endMin: item.endMin,
          originalTrainerName: item.originalTrainerName || 'Unassigned', coverTrainerId, coverTrainerName: sub.trainerName, assignedBy: by
        } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      await pushNotification({
        audience: 'trainer', recipientId: coverTrainerId, recipientName: sub.trainerName, type: 'class',
        title: `You are taking ${item.batch} on ${date}`,
        message: `${by || 'Your leader'} allocated ${item.batch} (${item.time}) to you${item.originalTrainerName ? ` — ${item.originalTrainerName} is away` : ''}. It is in your Live Classes list that day.`,
        createdBy: by
      });
      if (item.originalTrainerId) {
        await pushNotification({
          audience: 'trainer', recipientId: item.originalTrainerId, recipientName: item.originalTrainerName, type: 'class',
          title: `${item.batch} on ${date} moved to ${sub.trainerName}`, message: `${sub.trainerName} takes ${item.batch} (${item.time}).`, createdBy: by
        });
      }
      res.json({ success: true, cover: { id: String(doc._id), coverTrainerName: sub.trainerName } });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });
}
