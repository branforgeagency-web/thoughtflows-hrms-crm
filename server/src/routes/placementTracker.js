import mongoose from 'mongoose';
import { outsideFranchise } from '../utils/franchiseScope.js';
import { JobOpening, InterviewSchedule, PlacedStudent, CertificationCleared, RemovedSheetRow } from '../models/PlacementTracker.js';

// ============================================================================
// PLACEMENT TRACKER (CCCP) — job opening → candidates scheduled → interview status
// → placed → joining, photo, review, post. All totals are worked out from the rows.
//
//   GET    /cccp/tracker/overview            year (+ month, branch) figures
//   GET    /cccp/tracker/options             names for the filters
//   GET    /cccp/tracker/students?q=         portal students to schedule
//   POST   /cccp/tracker/import              rows read from the team's sheets
//   POST   /cccp/tracker/schedules/bulk      many candidates to one company / one status for many
//   GET    /cccp/tracker/:kind               openings | schedules | placed | certs
//   POST   /cccp/tracker/:kind   PUT, DELETE /cccp/tracker/:kind/:id
//
// Only CCCP, admin and leadership can read these (READ_RULES / STAFF_RULES in
// middleware/auth.js) because the rows hold mobile numbers and emails.
// ============================================================================

export const SCHEDULE_STATUSES = ['Shortlisted', 'Scheduled', 'No response', 'Waiting for result', 'On hold', 'Selected', 'Waiting for offer', 'Joined', 'Selected, not joined', 'Rejected', 'Not attended', 'Not interested', 'Not eligible', 'Company not processed', 'Vacancies closed', 'Already placed'];
export const PENDING_STATUSES = ['Shortlisted', 'Scheduled', 'No response', 'Waiting for result', 'On hold', 'Waiting for offer'];
const PENDING = PENDING_STATUSES;
const SELECTED = ['Selected', 'Waiting for offer', 'Joined', 'Selected, not joined'];
const JOINING = ['', 'Waiting for offer', 'Will join', 'Joined', 'Not joined'];
const KINDS = { openings: JobOpening, schedules: InterviewSchedule, placed: PlacedStudent, certs: CertificationCleared };
const SYSTEM = new Set(['_id', '__v', 'key', 'source', 'addedBy', 'editedBy', 'editedAt', 'createdAt', 'updatedAt', 'scheduleId', 'openingId']);
const DATE_FIELD = { openings: 'date', schedules: 'interviewDate', placed: 'date', certs: 'date' };
const REQUIRED = { openings: ['company'], schedules: ['name', 'company'], placed: ['name', 'company'], certs: ['name', 'certification'] };
const LABEL = { company: 'Company name', name: 'Name', certification: 'Certification' };
const MAX_IMPORT = 1000;

const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const squash = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

// Only fields of the list itself are taken from the browser, always as plain text / numbers
function cleanRow(kind, raw = {}) {
  const out = {};
  KINDS[kind].schema.eachPath((f, type) => {
    if (SYSTEM.has(f) || raw[f] === undefined) return;
    if (type.instance === 'Number') { const n = raw[f] === null || raw[f] === '' ? NaN : Number(raw[f]); out[f] = Number.isFinite(n) ? n : f === 'percentage' ? null : 0; }
    else out[f] = ['string', 'number'].includes(typeof raw[f]) ? String(raw[f]).trim().slice(0, 600) : '';
  });
  if (out.month !== undefined && !(out.month >= 1 && out.month <= 12)) out.month = 0;
  if (kind === 'schedules' && out.status !== undefined && !SCHEDULE_STATUSES.includes(out.status)) out.status = 'Shortlisted';
  if (kind === 'openings' && out.status !== undefined && !['Open', 'On hold', 'Closed'].includes(out.status)) out.status = 'Open';
  if (kind === 'placed' && out.joiningStatus !== undefined && !JOINING.includes(out.joiningStatus)) out.joiningStatus = '';
  return out;
}

export function registerPlacementTrackerRoutes(router, { Student, todayStr, escapeRegex, syncStageFromRecord }) {
  const who = (req) => String(req.user?.name || req.user?.userName || req.user?.email || 'CCCP').trim();
  const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
  const bad = (message, status = 400) => Object.assign(new Error(message), { status });
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { fail(res, e); } };
  const kindOf = (req) => { if (!Object.hasOwn(KINDS, req.params.kind)) throw bad('Unknown list', 404); return req.params.kind; };
  const idOf = (req) => { if (!mongoose.isValidObjectId(req.params.id)) throw bad('Entry not found', 404); return req.params.id; };

  // Mobile number → portal student. Kept for a minute so adding many candidates does not reload it each time.
  let phoneBook = { at: 0, map: new Map() };
  const studentIdsByPhone = () => outsideFranchise(loadPhoneBook);
  async function loadPhoneBook() {
    if (Date.now() - phoneBook.at < 60000) return phoneBook.map;
    const map = new Map();
    for (const st of await Student.find({}).select('studentId name phone whatsappNumber').lean()) {
      for (const p of new Set([digits(st.phone), digits(st.whatsappNumber)])) if (p.length === 10 && st.studentId) map.set(p, [...(map.get(p) || []), st]);
    }
    phoneBook = { at: Date.now(), map };
    return map;
  }
  // Two students can share a parent's number: then the name decides, otherwise no link
  const matchStudent = (book, row) => {
    const list = book.get(digits(row.phone)) || book.get(digits(row.altPhone)) || [];
    if (list.length === 1) return list[0].studentId;
    const first = squash(String(row.name || '').split(' ')[0]);
    const same = list.filter((s) => first && squash(s.name).includes(first));
    return same.length === 1 ? same[0].studentId : '';
  };

  // Keep the student's own record in step (HR's Placed tab, Leadership, Student portal).
  // Never moves an already placed student back.
  async function syncStudent(studentId, status, company) {
    if (!studentId) return '';
    const st = await Student.findOne({ studentId }).select('statusGroup').lean();
    if (!st || (st.statusGroup === 'placed' && status !== 'Joined')) return '';
    return syncStageFromRecord(studentId, status, company);
  }

  const joiningOf = (status) => (status === 'Joined' ? 'Joined' : status === 'Selected, not joined' ? 'Not joined' : status === 'Waiting for offer' ? 'Waiting for offer' : '');

  // A candidate marked Selected goes to the Placed list by itself; undoing it takes the entry out again
  async function followSchedule(row, before, by) {
    if (row.status === before) return '';
    const samePhone = row.phone ? { phone: row.phone, company: row.company } : null;
    let placed = await PlacedStudent.findOne({ scheduleId: String(row._id) });
    if (!SELECTED.includes(row.status)) {
      if (placed && placed.source === 'app' && !placed.editedAt) await placed.deleteOne();
      return '';
    }
    if (!placed && samePhone) placed = await PlacedStudent.findOne({ ...samePhone, year: { $gte: row.year - 1 } });
    if (placed) {
      if (!placed.scheduleId) placed.scheduleId = String(row._id);
      if (joiningOf(row.status) && placed.joiningStatus !== joiningOf(row.status)) placed.joiningStatus = joiningOf(row.status);
      await placed.save();
    } else {
      const date = todayStr();
      await PlacedStudent.create({
        key: `app|${new mongoose.Types.ObjectId()}`, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), date, scheduleId: String(row._id), addedBy: by, placedBy: 'TF', joiningStatus: joiningOf(row.status),
        ...Object.fromEntries(['name', 'phone', 'altPhone', 'studentId', 'branch', 'certified', 'company', 'course', 'joinMonth', 'joinYear'].map((f) => [f, row[f] || ''])), listedBranch: row.branch || '', taName: row.spokenBy || ''
      });
    }
    return row.status === 'Selected, not joined' ? '' : syncStudent(row.studentId, row.status === 'Joined' ? 'Joined' : 'Selected', row.company);
  }

  // Extra work after a row is added or changed in the app. Returns a note for the user, if any.
  async function afterSave(kind, row, before, by) {
    if (kind === 'schedules') return followSchedule(row, before?.status, by);
    if (kind === 'placed' && row.joiningStatus !== (before?.joiningStatus || '')) {
      if (row.scheduleId && ['Joined', 'Not joined'].includes(row.joiningStatus) && mongoose.isValidObjectId(row.scheduleId)) {
        await InterviewSchedule.updateOne({ _id: row.scheduleId }, { $set: { status: row.joiningStatus === 'Joined' ? 'Joined' : 'Selected, not joined', statusDate: todayStr(), editedAt: new Date(), editedBy: by } });
      }
      if (row.joiningStatus === 'Joined') return syncStudent(row.studentId, 'Joined', row.company);
    }
    if (kind === 'placed' && !before) return syncStudent(row.studentId, 'Selected', row.company);
    if (kind === 'certs' && !before && row.studentId) {
      const st = await Student.findOne({ studentId: row.studentId });
      if (st && !/✓/.test(st.certified || '')) { st.certified = `${row.certification} Certified ✓`; st.examStatus = 'Cleared'; await st.save(); }
    }
    return '';
  }

  async function addRow(kind, raw, req, extra = {}) {
    const row = cleanRow(kind, raw);
    for (const f of REQUIRED[kind]) if (!row[f]) throw bad(`${LABEL[f]} is required`);
    if (row.phone !== undefined) {
      if (row.phone && digits(row.phone).length !== 10) throw bad('Enter a 10-digit mobile number');
      row.phone = digits(row.phone);
    }
    const day = isDay(row[DATE_FIELD[kind]]) ? row[DATE_FIELD[kind]] : todayStr();
    if (kind !== 'schedules') row.date = day;
    row.year = Number(day.slice(0, 4));
    row.month = Number(day.slice(5, 7));
    if (!row.studentId && row.phone) row.studentId = matchStudent(await studentIdsByPhone(), row);
    if (kind === 'schedules') row.statusDate = todayStr();
    const doc = await KINDS[kind].create({ ...row, ...extra, key: `app|${new mongoose.Types.ObjectId()}`, source: 'app', sheet: '', addedBy: who(req) });
    return { doc, note: await afterSave(kind, doc, null, who(req)) };
  }

  async function changeRow(kind, id, raw, req) {
    const doc = await KINDS[kind].findById(id);
    if (!doc) throw bad('Entry not found', 404);
    const before = doc.toObject();
    const row = cleanRow(kind, raw);
    for (const f of REQUIRED[kind]) if (row[f] === '') throw bad(`${LABEL[f]} is required`);
    if (row.phone !== undefined && row.phone !== before.phone) {
      if (row.phone && digits(row.phone).length !== 10) throw bad('Enter a 10-digit mobile number');
      row.phone = digits(row.phone);
      row.studentId = matchStudent(await studentIdsByPhone(), { ...before, ...row });
    }
    delete row.year; delete row.month; delete row.sheet;
    const day = row[DATE_FIELD[kind]];
    if (isDay(day) && day !== before[DATE_FIELD[kind]]) { row.year = Number(day.slice(0, 4)); row.month = Number(day.slice(5, 7)); }
    if (kind === 'schedules' && row.status && row.status !== before.status) {
      row.statusDate = todayStr();
      if (row.status !== 'Rejected') row.rejectReason = '';
      if (!PENDING.includes(row.status)) row.followUpDate = '';
    }
    doc.set({ ...row, editedAt: new Date(), editedBy: who(req) });
    await doc.save();
    return { doc, note: await afterSave(kind, doc, before, who(req)) };
  }

  const scopeOf = (q) => {
    const f = {};
    if (Number(q.year)) f.year = Number(q.year);
    if (Number(q.month)) f.month = Number(q.month);
    return f;
  };

  router.get('/cccp/tracker/overview', wrap(async (req, res) => {
    const today = todayStr();
    const year = Number(req.query.year) || Number(today.slice(0, 4));
    const month = Number(req.query.month) || 0;
    const branch = String(req.query.branch || '');
    const scope = { year, ...(month ? { month } : {}), ...(branch ? { branch } : {}) };
    const [schedules, placedYear, certs, openings, due] = await Promise.all([
      InterviewSchedule.find(scope).select('name phone company status rejectReason spokenBy branch').lean(),
      PlacedStudent.find({ year, ...(branch ? { branch } : {}) }).select('month branch company placedBy joiningStatus photo review post').lean(),
      CertificationCleared.find(scope).select('branch').lean(),
      JobOpening.aggregate([{ $match: { status: { $in: ['Open', 'On hold'] } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      InterviewSchedule.countDocuments({ status: { $in: PENDING }, followUpDate: { $gt: '', $lte: today }, ...(branch ? { branch } : {}) })
    ]);
    const tally = (list, key) => {
      const m = new Map();
      for (const x of list) { const k = x[key] || ''; if (k) m.set(k, (m.get(k) || 0) + 1); }
      return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    };
    // One table row per company / team member
    const breakdown = (key) => {
      const m = new Map();
      for (const s of schedules) {
        const k = s[key] || (key === 'spokenBy' ? 'Not entered' : '');
        if (!k) continue;
        const r = m.get(k) || { name: k, total: 0, selected: 0, rejected: 0, notAttended: 0, pending: 0, other: 0 };
        r.total += 1;
        r[SELECTED.includes(s.status) ? 'selected' : s.status === 'Rejected' ? 'rejected' : s.status === 'Not attended' ? 'notAttended' : PENDING.includes(s.status) ? 'pending' : 'other'] += 1;
        m.set(k, r);
      }
      return [...m.values()].sort((a, b) => b.total - a.total);
    };
    const missed = new Map();
    for (const s of schedules) {
      if (s.status !== 'Not attended' || !s.phone) continue;
      const r = missed.get(s.phone) || { name: s.name, phone: s.phone, branch: s.branch, count: 0, companies: [] };
      r.count += 1; r.companies.push(s.company);
      missed.set(s.phone, r);
    }
    const grid = {};
    for (const p of placedYear) { const b = p.branch || 'Not entered'; (grid[b] ||= Array(13).fill(0))[p.month || 0] += 1; }
    const placed = month ? placedYear.filter((p) => p.month === month) : placedYear;
    res.json({
      year, month,
      schedule: { total: schedules.length, people: new Set(schedules.map((s) => s.phone || s.name)).size, byStatus: tally(schedules, 'status'), rejectReasons: tally(schedules, 'rejectReason'), companies: breakdown('company'), team: breakdown('spokenBy') },
      placed: {
        total: placed.length, companies: tally(placed, 'company'), joining: tally(placed, 'joiningStatus'), own: placed.filter((p) => p.placedBy === 'Own').length,
        noPhoto: placed.filter((p) => p.photo !== 'Yes').length, noReview: placed.filter((p) => p.review !== 'Yes').length, noPost: placed.filter((p) => p.post !== 'Yes').length,
        grid: Object.entries(grid).map(([name, months]) => ({ name, months, total: months.reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total)
      },
      certs: { total: certs.length, branches: tally(certs, 'branch') },
      openings: { open: openings.find((o) => o._id === 'Open')?.n || 0, hold: openings.find((o) => o._id === 'On hold')?.n || 0 },
      pending: schedules.filter((s) => PENDING.includes(s.status)).length,
      due,
      missed: [...missed.values()].filter((r) => r.count >= 3).sort((a, b) => b.count - a.count).slice(0, 50)
    });
  }));

  router.get('/cccp/tracker/options', wrap(async (_req, res) => {
    const lists = await Promise.all([
      ...Object.values(KINDS).map((M) => M.distinct('year')),
      InterviewSchedule.distinct('company'), PlacedStudent.distinct('company'), JobOpening.distinct('company'),
      InterviewSchedule.distinct('branch'), PlacedStudent.distinct('branch'), CertificationCleared.distinct('branch'),
      InterviewSchedule.distinct('spokenBy')
    ]);
    const join = (...l) => [...new Set(l.flat())].filter(Boolean).sort();
    res.json({ years: [...new Set([...lists.slice(0, 4).flat(), Number(todayStr().slice(0, 4))])].sort((a, b) => b - a), companies: join(...lists.slice(4, 7)), branches: join(...lists.slice(7, 10)), team: join(lists[10]), statuses: SCHEDULE_STATUSES });
  }));

  router.get('/cccp/tracker/students', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    const phone = q.replace(/\D/g, '');
    // Saved numbers can hold spaces or dashes ("87785 99435")
    const phoneRx = phone.length >= 4 ? { $regex: phone.slice(-10).split('').join('\\D*') } : null;
    const rows = await Student.find({ $or: [{ name: rx }, { studentId: rx }, { email: rx }, ...(phoneRx ? [{ phone: phoneRx }] : [])] })
      .select('studentId name phone email qualification branch leadBranch course certified').sort({ createdAt: -1 }).limit(20).lean();
    res.json(rows.map((s) => ({ studentId: s.studentId, name: s.name, phone: digits(s.phone), email: s.email || '', qualification: s.qualification || '', branch: s.branch || s.leadBranch || '', course: s.course || '', certified: /certified/i.test(s.certified || '') && !/non[\s-]?certified/i.test(s.certified || '') ? 'Certified' : 'Non Certified' })));
  }));

  router.post('/cccp/tracker/import', wrap(async (req, res) => {
    const { kind, rows } = req.body || {};
    if (!Object.hasOwn(KINDS, kind) || !Array.isArray(rows)) throw bad('Nothing to import');
    if (rows.length > MAX_IMPORT) throw bad(`Send at most ${MAX_IMPORT} rows at a time`);
    const M = KINDS[kind];
    const list = rows.filter((r) => r && typeof r.key === 'string' && /^[ospc]\|/.test(r.key))
      .map((r) => {
        const row = cleanRow(kind, r);
        if (kind === 'openings') { row.year = Number(String(row.date).slice(0, 4)); row.month = Number(String(row.date).slice(5, 7)); }
        return { key: String(r.key).slice(0, 300), row };
      })
      .filter(({ row }) => row.year > 2000 && (kind === 'openings' || row.name) && (row.company || kind === 'placed' || kind === 'certs'));
    const have = new Map((await M.find({ key: { $in: list.map((x) => x.key) } }).select('key editedAt').lean()).map((d) => [d.key, d]));
    const removed = new Set((await RemovedSheetRow.find({ key: { $in: list.map((x) => x.key) } }).select('key').lean()).map((d) => d.key));
    // A row already added by hand in the app is not added a second time from the sheet
    const same = (x) => `${x.phone}|${x.company || x.certification}${kind === 'schedules' ? `|${x.year}-${x.month}` : ''}`;
    const byHand = kind === 'openings' ? new Set() : new Set((await M.find({ source: 'app', phone: { $in: list.map((x) => x.row.phone).filter(Boolean) } }).select('phone company certification year month').lean()).map(same));
    // Student links are made afterwards (placementMatch.js), so a re-import never removes one
    const out = { added: 0, updated: 0, kept: 0, skipped: rows.length - list.length };
    const ops = [];
    for (const { key, row } of list) {
      const old = have.get(key);
      if (old?.editedAt || removed.has(key) || (!old && row.phone && byHand.has(same(row)))) { out.kept += 1; continue; }
      delete row.studentId;
      ops.push({ updateOne: { filter: { key, editedAt: null }, update: { $set: row, $setOnInsert: { source: 'sheet', addedBy: who(req) } }, upsert: true } });
      out[old ? 'updated' : 'added'] += 1;
    }
    if (ops.length) await M.bulkWrite(ops, { ordered: false });
    res.json(out);
  }));

  router.post('/cccp/tracker/schedules/bulk', wrap(async (req, res) => {
    const { ids, change, candidates, details } = req.body || {};
    const notes = new Set();
    let done = 0;
    if (Array.isArray(ids)) {
      if (!SCHEDULE_STATUSES.includes(change?.status)) throw bad('Choose a status');
      if (ids.length > 200) throw bad('Select up to 200 candidates at a time');
      const allowed = Object.fromEntries(['status', 'statusNote', 'followUpDate', 'rejectReason'].filter((f) => change[f]).map((f) => [f, change[f]]));
      for (const id of ids) { if (!mongoose.isValidObjectId(id)) continue; const { note } = await changeRow('schedules', id, allowed, req); if (note) notes.add(note); done += 1; }
      return res.json({ done, notes: [...notes] });
    }
    if (!Array.isArray(candidates) || !candidates.length) throw bad('Add at least one candidate');
    if (candidates.length > 200) throw bad('Add up to 200 candidates at a time');
    const base = cleanRow('schedules', details || {});
    if (!base.company) throw bad('Company name is required');
    const openingId = mongoose.isValidObjectId(details?.openingId) ? String(details.openingId) : '';
    const already = [];
    for (const c of candidates) {
      if (!String(c?.name || '').trim()) throw bad('Name is required');
      if (digits(c.phone).length !== 10) throw bad(`Enter a 10-digit mobile number for ${String(c.name).slice(0, 60)}`);
    }
    for (const c of candidates) {
      // Same person, same company, still open: do not list twice
      if (await InterviewSchedule.exists({ phone: digits(c.phone), company: base.company, status: { $in: PENDING }, createdAt: { $gte: new Date(Date.now() - 45 * 86400000) } })) { already.push(String(c.name)); continue; }
      await addRow('schedules', { ...c, ...base, name: c.name, phone: c.phone }, req, { openingId });
      done += 1;
    }
    res.status(201).json({ done, already });
  }));

  router.get('/cccp/tracker/:kind', wrap(async (req, res) => {
    const kind = kindOf(req);
    const q = req.query;
    const f = scopeOf(q);
    for (const k of ['branch', 'company', 'spokenBy', 'certified', 'joiningStatus', 'openingId']) if (typeof q[k] === 'string' && q[k] && KINDS[kind].schema.path(k)) f[k] = q[k];
    if (typeof q.status === 'string' && q.status) f.status = q.status;
    if (kind === 'schedules' && q.view === 'pending') f.status = { $in: PENDING };
    if (kind === 'schedules' && q.view === 'due') { delete f.year; delete f.month; f.status = { $in: PENDING }; f.followUpDate = { $gt: '', $lte: todayStr() }; }
    if (kind === 'placed' && ['photo', 'review', 'post'].includes(q.view)) f[q.view] = { $ne: 'Yes' };
    const search = String(q.q || '').trim().slice(0, 80);
    if (search) {
      const rx = { $regex: escapeRegex(search), $options: 'i' };
      f.$or = (kind === 'openings' ? ['company', 'location', 'speciality', 'taName'] : ['name', 'phone', 'altPhone', 'studentId', kind === 'certs' ? 'certification' : 'company']).map((k) => ({ [k]: rx }));
    }
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 25));
    const page = Math.max(1, Number(q.page) || 1);
    const sort = kind === 'schedules' ? { year: -1, month: -1, createdAt: -1, _id: 1 } : { year: -1, month: -1, date: -1, _id: 1 };
    const [items, total] = await Promise.all([KINDS[kind].find(f).sort(sort).skip((page - 1) * limit).limit(limit).lean(), KINDS[kind].countDocuments(f)]);
    // Openings show how many candidates were sent and selected
    if (kind === 'openings' && items.length) {
      const counts = await InterviewSchedule.aggregate([{ $match: { openingId: { $in: items.map((o) => String(o._id)) } } }, { $group: { _id: '$openingId', sent: { $sum: 1 }, selected: { $sum: { $cond: [{ $in: ['$status', SELECTED] }, 1, 0] } } } }]);
      const m = new Map(counts.map((c) => [c._id, c]));
      items.forEach((o) => { o.sent = m.get(String(o._id))?.sent || 0; o.selected = m.get(String(o._id))?.selected || 0; });
    }
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }));

  router.post('/cccp/tracker/:kind', wrap(async (req, res) => {
    const { doc, note } = await addRow(kindOf(req), req.body, req);
    res.status(201).json({ ...doc.toObject(), note });
  }));
  router.put('/cccp/tracker/:kind/:id', wrap(async (req, res) => {
    const { doc, note } = await changeRow(kindOf(req), idOf(req), req.body, req);
    res.json({ ...doc.toObject(), note });
  }));
  router.delete('/cccp/tracker/:kind/:id', wrap(async (req, res) => {
    const gone = await KINDS[kindOf(req)].findByIdAndDelete(idOf(req));
    if (!gone) throw bad('Entry not found', 404);
    if (gone.source === 'sheet') await RemovedSheetRow.updateOne({ key: gone.key }, { $set: { removedBy: who(req) } }, { upsert: true });
    res.json({ success: true });
  }));
}
