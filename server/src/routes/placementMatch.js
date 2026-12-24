import mongoose from 'mongoose';
import { InterviewSchedule, PlacedStudent, CertificationCleared, TrackerStudentSync } from '../models/PlacementTracker.js';
import { phoneKey, emailKeyOf } from '../utils/contactKeys.js';
import { STAGE_STATUS } from '../constants/placement.js';

// ============================================================================
// MATCH STUDENTS — links Placement Tracker rows (which came from sheets without a student ID)
// to the portal's student records, then brings those records in step.
//
//   GET  /cccp/tracker/match            totals + what an update would change
//   POST /cccp/tracker/match/run        link every row that can be matched safely
//   GET  /cccp/tracker/match/unmatched  ?kind=placed|certs &q= &page=  with likely students
//   POST /cccp/tracker/match/link       { kind, id, studentId }  (every row of that person)
//   POST /cccp/tracker/match/apply      { placed, offers, cleared, sheetCertified }
//   POST /cccp/tracker/match/undo       puts back the last update
//
// Linked by itself: same mobile number (any of the student's four) or same email, and the name
// agrees. Anything less sure is only suggested; a person confirms it.
// ============================================================================

const KINDS = { placed: PlacedStudent, certs: CertificationCleared, schedules: InterviewSchedule };
const PHONES = ['phone', 'whatsappNumber', 'alternatePhone', 'additionalNumber'];
const LIGHT = 'studentId name email branch leadBranch location course createdAt statusGroup placementStage placementStatus placementCompany certified examStatus phone whatsappNumber alternatePhone additionalNumber';

const words = (v) => String(v || '').toLowerCase().replace(/[^a-z\s.]/g, ' ').split(/[\s.]+/).filter(Boolean);
const flat = (v) => words(v).sort().join('');
// 'K. Priyadarshini' ~ 'Priyadharshini K', 'S Kavi Priya' ~ 'Kavipriya'
export function sameName(a, b) {
  const x = words(a).filter((w) => w.length > 2), y = words(b).filter((w) => w.length > 2);
  if (!x.length || !y.length) return flat(a) !== '' && flat(a) === flat(b);
  const jx = x.join(''), jy = y.join('');
  return jx.includes(jy) || jy.includes(jx) || x.some((w) => y.some((z) => w.slice(0, 4) === z.slice(0, 4)));
}
const isCertified = (v) => /certified/i.test(v || '') && !/non[\s-]?certified/i.test(v || '');
const branchKey = (v) => {
  const k = String(v || '').toLowerCase().replace(/[^a-z]/g, '');
  return [['online', /online/], ['svm', /svm|saravan/], ['hopes', /hope/], ['gpm', /gpm|gandhi/], ['trichy', /trich|tiruch/], ['salem', /salem/], ['dsnr', /dsnr|dilsuk/], ['ameerpet', /ameerpet|hyd/], ['tpt', /tpt|tirupat/], ['vizag', /vizag|visakh/], ['tvm', /tvm|trivand|thiruvan/], ['kochi', /kochi|cochin/]].find(([, rx]) => rx.test(k))?.[0] || k;
};
// Same length and only one digit different, or two neighbours swapped
const nearPhone = (a, b) => {
  if (a.length !== 10 || b.length !== 10 || a === b) return false;
  const d = []; for (let i = 0; i < 10; i += 1) if (a[i] !== b[i]) d.push(i);
  return d.length === 1 || (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]);
};

export function buildIndex(students) {
  const byPhone = new Map(), byEmail = new Map(), byName = new Map();
  const put = (m, k, s) => { if (!k) return; const l = m.get(k); if (l) l.push(s); else m.set(k, [s]); };
  for (const s of students) {
    if (!s.studentId) continue;
    s.keys = [...new Set(PHONES.map((f) => phoneKey(s[f])).filter(Boolean))];
    s.keys.forEach((k) => put(byPhone, k, s));
    put(byEmail, emailKeyOf(s.email), s);
    put(byName, flat(s.name), s);
  }
  return { byPhone, byEmail, byName, students };
}

// → { studentId } when sure, otherwise { suggestions: [{ student, why }] }
export function matchPerson(index, row, email = '') {
  const found = new Map();
  const add = (list, why) => (list || []).forEach((s) => { if (!found.has(s.studentId)) found.set(s.studentId, { student: s, why }); });
  const onPhone = [...(index.byPhone.get(phoneKey(row.phone)) || []), ...(index.byPhone.get(phoneKey(row.altPhone)) || [])];
  const onEmail = index.byEmail.get(emailKeyOf(email)) || [];
  for (const list of [onPhone, onEmail]) {
    const good = [...new Map(list.filter((s) => sameName(s.name, row.name)).map((s) => [s.studentId, s])).values()];
    if (good.length === 1) return { studentId: good[0].studentId };
  }
  add(onPhone.filter((s) => sameName(s.name, row.name)), 'Same mobile and name, more than one record');
  add(onPhone, 'Same mobile, different name');
  add(onEmail, 'Same email');
  const named = index.byName.get(flat(row.name)) || [];
  add(named.filter((s) => s.keys.some((k) => nearPhone(k, phoneKey(row.phone)))), 'Same name, mobile differs by a digit');
  const near = named.filter((s) => [s.branch, s.leadBranch, s.location].some((b) => b && branchKey(b) === branchKey(row.branch)));
  if (near.length <= 3) add(near, 'Same name and branch');
  return { suggestions: [...found.values()].slice(0, 3) };
}

export function registerPlacementMatchRoutes(router, { Student, escapeRegex, clearCache, cached, cacheIsOld }) {
  const who = (req) => String(req.user?.name || req.user?.userName || req.user?.email || 'CCCP').trim();
  const bad = (message, status = 400) => Object.assign(new Error(message), { status });
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } };
  const loadIndex = async () => buildIndex(await Student.find({}).select(LIGHT).lean());
  // Reading every student takes seconds, so the index is kept in memory and shared by all the
  // requests of this tab. A save anywhere marks it old: the old one is still used at once
  // while a new one is made in the background.
  const INDEX = 'match-students-index';
  const sharedIndex = () => cached(INDEX, loadIndex);
  // The newest records. Asked twice: a load already running when something was saved comes back old.
  const newIndex = async () => { await cached(INDEX, loadIndex, { wait: true }); return cached(INDEX, loadIndex, { wait: true }); };
  // Opening the Placement Tracker (any tab) gets the index ready before Match Students is clicked
  router.get('/cccp/tracker/options', (req, _res, next) => {
    if (!req.user?.franchise) sharedIndex().catch((e) => console.warn('[match-students]', e.message));
    next();
  });
  // The placed and certification sheets have no email; the interview schedule often does
  const emailBook = async () => new Map((await InterviewSchedule.find({ email: { $gt: '' }, phone: { $gt: '' } }).select('phone email').lean()).map((r) => [r.phone, r.email]));
  const NONE = { $in: ['', null] };

  // What the student records should say, going by the linked rows
  async function plan(index, opts) {
    const [placed, certs] = await Promise.all([
      PlacedStudent.find({ studentId: { $gt: '' } }).select('studentId company joiningStatus certified date year month').lean(),
      CertificationCleared.find({ studentId: { $gt: '' } }).select('studentId certification date').lean()
    ]);
    const byId = new Map(index.students.map((s) => [s.studentId, s]));
    const people = new Map();
    const of = (id) => { if (!people.has(id)) people.set(id, { rows: [], cert: '', sheetCertified: false }); return people.get(id); };
    placed.forEach((r) => { const p = of(r.studentId); p.rows.push(r); if (r.certified === 'Certified') p.sheetCertified = true; });
    certs.forEach((r) => { const p = of(r.studentId); p.cert = p.cert || r.certification || 'CPC'; });
    const n = { placed: 0, placedDone: 0, offers: 0, offersDone: 0, notJoined: 0, cleared: 0, clearedDone: 0, sheetCertified: 0 };
    const changes = [];
    for (const [id, p] of people) {
      const st = byId.get(id);
      if (!st) continue;
      const set = {};
      const latest = (l) => l.sort((a, b) => String(b.date || `${b.year}-${b.month}`).localeCompare(String(a.date || `${a.year}-${a.month}`)))[0];
      const sure = latest(p.rows.filter((r) => ['', 'Joined'].includes(r.joiningStatus || '')));
      const soon = latest(p.rows.filter((r) => ['Will join', 'Waiting for offer'].includes(r.joiningStatus)));
      const stage = Number(st.placementStage) || 0;
      const isPlaced = st.statusGroup === 'placed';
      if (p.rows.length) {
        if (isPlaced && (sure || soon)) n.placedDone += 1;
        else if (sure || soon) {
          n[sure ? 'placed' : stage >= 6 ? 'offersDone' : 'offers'] += 1;
          const row = sure || soon;
          if (sure ? opts.placed : opts.offers === 'placed') Object.assign(set, { statusGroup: 'placed', placementStage: 7, placementStatus: STAGE_STATUS[7] });
          else if (!sure && opts.offers === 'offer' && stage < 6) Object.assign(set, { placementStage: 6, placementStatus: STAGE_STATUS[6] });
          if (Object.keys(set).length && row.company && !st.placementCompany) set.placementCompany = row.company;
        } else n.notJoined += 1;
      }
      const certified = isCertified(st.certified);
      if (p.cert) {
        if (certified) n.clearedDone += 1;
        else { n.cleared += 1; if (opts.cleared) Object.assign(set, { certified: `${p.cert} Certified ✓`, examStatus: 'Cleared' }); }
      } else if (p.sheetCertified && !certified) {
        n.sheetCertified += 1;
        if (opts.sheetCertified) Object.assign(set, { certified: 'Certified ✓', examStatus: 'Cleared' });
      }
      if (Object.keys(set).length) changes.push({ student: st._id, before: Object.fromEntries(Object.keys(set).map((k) => [k, st[k] ?? null])), after: set });
    }
    return { counts: n, changes };
  }

  const tally = async (M) => {
    // Counted inside MongoDB: these lists have thousands of rows
    const [t] = await M.aggregate([
      { $group: {
        _id: null, entries: { $sum: 1 }, linked: { $sum: { $cond: [{ $gt: ['$studentId', ''] }, 1, 0] } },
        people: { $addToSet: { $cond: [{ $gt: ['$phone', ''] }, '$phone', { $toLower: { $ifNull: ['$name', ''] } }] } },
        students: { $addToSet: { $ifNull: ['$studentId', ''] } }
      } },
      { $project: { _id: 0, entries: 1, linked: 1, people: { $size: '$people' }, students: { $size: { $setDifference: ['$students', ['']] } } } }
    ]);
    return t || { entries: 0, people: 0, linked: 0, students: 0 };
  };
  async function summary(getIndex = sharedIndex) {
    const [index, placed, certs, schedules, last] = await Promise.all([
      getIndex(), tally(PlacedStudent), tally(CertificationCleared), tally(InterviewSchedule),
      TrackerStudentSync.findOne({ undoneAt: null }).sort({ createdAt: -1 }).select('by count createdAt').lean()
    ]);
    const p = await plan(index, {});
    return {
      placed, certs, schedules, changes: p.counts,
      records: { total: index.students.length, placed: index.students.filter((s) => s.statusGroup === 'placed').length, certified: index.students.filter((s) => isCertified(s.certified)).length },
      last: last ? { by: last.by, count: last.count, at: last.createdAt } : null
    };
  }

  // old: true → the student records are being read again; the page asks once more with ?fresh=1
  router.get('/cccp/tracker/match', wrap(async (req, res) => {
    const fresh = req.query.fresh === '1';
    const old = !fresh && cacheIsOld(INDEX);
    const data = await summary(fresh ? newIndex : sharedIndex);
    res.json(old ? { ...data, old: true } : data);
  }));

  router.post('/cccp/tracker/match/run', wrap(async (_req, res) => {
    const [index, emails] = await Promise.all([newIndex(), emailBook()]);
    let linked = 0;
    for (const M of Object.values(KINDS)) {
      const rows = await M.find({ studentId: NONE }).select('name phone altPhone email branch').lean();
      const ops = [];
      for (const r of rows) {
        const { studentId } = matchPerson(index, r, r.email || emails.get(r.phone));
        if (studentId) ops.push({ updateOne: { filter: { _id: r._id, studentId: NONE }, update: { $set: { studentId } } } });
      }
      for (let i = 0; i < ops.length; i += 1000) await M.bulkWrite(ops.slice(i, i + 1000), { ordered: false });
      linked += ops.length;
    }
    res.json({ linked, ...await summary() });
  }));

  router.get('/cccp/tracker/match/unmatched', wrap(async (req, res) => {
    const kind = req.query.kind === 'certs' ? 'certs' : 'placed';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const page = Math.max(1, Number(req.query.page) || 1);
    const f = { studentId: NONE };
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q) { const rx = { $regex: escapeRegex(q), $options: 'i' }; f.$or = [{ name: rx }, { phone: rx }, { branch: rx }, { [kind === 'certs' ? 'certification' : 'company']: rx }]; }
    const [rows, index, emails] = await Promise.all([KINDS[kind].find(f).sort({ year: -1, month: -1, date: -1, _id: 1 }).lean(), sharedIndex(), cached('match-students-emails', emailBook)]);
    // Rows with a likely student come first: they need only one click
    const all = rows.map((r) => ({ r, s: matchPerson(index, r, emails.get(r.phone)).suggestions || [] }));
    all.sort((a, b) => Boolean(b.s.length) - Boolean(a.s.length));
    res.json({
      total: all.length, page, pages: Math.max(1, Math.ceil(all.length / limit)), likely: all.filter((x) => x.s.length).length,
      items: all.slice((page - 1) * limit, page * limit).map(({ r, s }) => ({
        _id: r._id, name: r.name, phone: r.phone, branch: r.branch, course: r.course, company: r.company || '', certification: r.certification || '', date: r.date, month: r.month, year: r.year,
        suggestions: s.map(({ student: t, why }) => ({ studentId: t.studentId, name: t.name, phone: t.phone, branch: t.branch || t.leadBranch || '', course: t.course || '', why }))
      }))
    });
  }));

  router.post('/cccp/tracker/match/link', wrap(async (req, res) => {
    const M = Object.hasOwn(KINDS, String(req.body?.kind)) ? KINDS[req.body.kind] : null;
    if (!M || !mongoose.isValidObjectId(req.body?.id)) throw bad('Entry not found', 404);
    const row = await M.findById(req.body.id).lean();
    if (!row) throw bad('Entry not found', 404);
    const studentId = String(req.body.studentId || '').trim();
    if (!studentId || !(await Student.exists({ studentId }))) throw bad('Student not found');
    // The same person's other rows (interviews, placement, certification) get the link too
    const own = await M.updateOne({ _id: row._id }, { $set: { studentId } });
    let linked = own.modifiedCount || 1;
    if (row.phone) {
      for (const X of Object.values(KINDS)) {
        const same = (await X.find({ phone: row.phone, studentId: NONE }).select('name').lean()).filter((r) => sameName(r.name, row.name)).map((r) => r._id);
        if (same.length) { await X.updateMany({ _id: { $in: same } }, { $set: { studentId } }); linked += same.length; }
      }
    }
    res.json({ linked });
  }));

  router.post('/cccp/tracker/match/apply', wrap(async (req, res) => {
    const b = req.body || {};
    const { changes } = await plan(await loadIndex(), { placed: b.placed === true, offers: ['placed', 'offer'].includes(b.offers) ? b.offers : '', cleared: b.cleared === true, sheetCertified: b.sheetCertified === true });
    if (!changes.length) return res.json({ updated: 0, ...await summary(newIndex) });
    // The old values are saved first, so an update that stops halfway can still be undone
    await TrackerStudentSync.create({ by: who(req), count: changes.length, items: changes });
    for (let i = 0; i < changes.length; i += 500) await Student.bulkWrite(changes.slice(i, i + 500).map((c) => ({ updateOne: { filter: { _id: c.student }, update: { $set: c.after } } })), { ordered: false });
    clearCache();
    res.json({ updated: changes.length, ...await summary(newIndex) });
  }));

  router.post('/cccp/tracker/match/undo', wrap(async (req, res) => {
    const last = await TrackerStudentSync.findOne({ undoneAt: null }).sort({ createdAt: -1 });
    if (!last) throw bad('There is no update to undo');
    // A record somebody changed after the update is left as it is
    const ops = last.items.map((c) => ({ updateOne: { filter: { _id: c.student, ...c.after }, update: { $set: c.before } } }));
    let undone = 0;
    for (let i = 0; i < ops.length; i += 500) undone += (await Student.bulkWrite(ops.slice(i, i + 500), { ordered: false })).modifiedCount || 0;
    last.undoneAt = new Date(); last.undoneBy = who(req);
    await last.save();
    clearCache();
    res.json({ undone, total: ops.length, ...await summary(newIndex) });
  }));
}
