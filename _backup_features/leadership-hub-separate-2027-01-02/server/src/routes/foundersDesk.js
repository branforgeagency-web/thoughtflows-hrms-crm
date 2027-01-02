import mongoose from 'mongoose';
import Student from '../models/Student.js';
import StudentLead from '../models/StudentLead.js';
import StudentRequest from '../models/StudentRequest.js';
import Demo from '../models/Demo.js';
import Trainer from '../models/Trainer.js';
import TeamMember from '../models/TeamMember.js';
import CallRecording from '../models/CallRecording.js';
import Payslip from '../models/Payslip.js';
import SalaryStructure from '../models/SalaryStructure.js';
import TestAttempt from '../models/TestAttempt.js';
import TopicTestAttempt from '../models/TopicTestAttempt.js';
import PlacementRecord from '../models/PlacementRecord.js';
import CollegePartner from '../models/CollegePartner.js';
import CorporatePartner from '../models/CorporatePartner.js';
import Approval from '../models/Approval.js';
import Escalation from '../models/Escalation.js';
import { JobOpening, InterviewSchedule, PlacedStudent, CertificationCleared } from '../models/PlacementTracker.js';
import { allUsers, has, isActiveUser, isHrStaffUser } from '../utils/staffDirectory.js';
import { isCertified, isPlaced, demoConducted } from '../utils/trainerPerformance.js';
import FoundersSnapshot from '../models/FoundersSnapshot.js';
import { toXlsx, toPdf } from '../utils/foundersExport.js';
import { fact, reading, markStale, NotReady } from '../utils/liveFacts.js';

// ============================================================================
// FOUNDERS DESK — management figures from the live records of every department.
//
//   GET   /founders-desk/options              names for the filters
//   GET   /founders-desk/section/:name        overview | leads | income | payroll | calls | trainers | cccp
//   GET   /founders-desk/list/:kind           the records behind a figure, one page at a time
//   GET   /founders-desk/export               ?format=xlsx|pdf &list=… or &section=…&table=…
//   PATCH /founders-desk/mou/:type/:id        MOU status, dates and details (Founder / Admin)
//
// Every figure is worked out here once, so a card, its chart, its table, the record list behind
// it and the exported file always agree. Filters: range (+ from, to), branch, employee, trainer,
// college, company, exam. A section says which of the chosen filters it cannot use.
//
// Speed: no request waits for counting. Students, leads, calls, demos, tests, exams and payslips are
// kept in memory as small rows (utils/liveFacts.js) and read again in the background, so a page, any
// period and any filter is worked out in milliseconds. An answer with old: true is the last count
// while a newer one is made; the page then asks again. After a restart the last finished pages are
// sent from the database (models/FoundersSnapshot.js) until the first count is ready.
//
// How things are counted
//   Lead        an enquiry, on the day it was added. Its branch is the branch of the HR it is
//               allocated to (else the branch written on it), so it counts once.
//   Admission   a student, on registeredAt → admissionDate → createdAt, in the student's branch.
//   Income      fee receipts on their own date. Corrections count as they are (plus or minus).
//   Pending fee today's balance; the date filter does not change it.
//   Calls       recordings the HRs uploaded (same rules as the HR EOD): a second recording for the
//               same person by the same HR on the same day is a repeat call.
//   Payroll     payslips of the months in the chosen period.
// ============================================================================

const DAY = 86400000;
const IST = 'Asia/Kolkata';
const LIST_LIMIT = 100;
const EXPORT_LIMIT = 20000;
const SECTIONS = ['overview', 'leads', 'income', 'payroll', 'calls', 'trainers', 'cccp'];
const FILTERS = ['branch', 'employee', 'trainer', 'college', 'company', 'exam'];
const FILTER_LABEL = { branch: 'Branch', employee: 'Employee', trainer: 'Trainer', college: 'College', company: 'Company', exam: 'Exam' };

const text = (v) => String(v ?? '').trim();
const compact = (v) => text(v).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
const ten = (v) => text(v).replace(/\D/g, '').slice(-10);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const sum = (rows, f) => rows.reduce((t, r) => t + (Number(typeof f === 'function' ? f(r) : r[f]) || 0), 0);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const utcOf = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - 330 * 60000);
const dayText = (d) => (isDay(d) ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const monthText = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
// Chart labels: the year only on the first month shown and on each January
const monthLabels = (list) => list.map((m, i) => (i === 0 || m.endsWith('-01') ? monthText(m) : monthText(m).split(' ')[0]));
const top = (rows, k, n) => [...rows].sort((a, b) => (b[k] || 0) - (a[k] || 0)).filter((r) => r[k]).slice(0, n);

// ---- the chosen period ---------------------------------------------------------
export function periodOf(q, today) {
  const month = today.slice(0, 7);
  const week = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)); // Monday
  const last = addMonths(month, -1);
  const P = {
    today: [today, today, 'Today'],
    yesterday: [addDays(today, -1), addDays(today, -1), 'Yesterday'],
    week: [week, addDays(week, 6), 'This week'],
    month: [`${month}-01`, monthEnd(month), 'This month'],
    lastMonth: [`${last}-01`, monthEnd(last), 'Last month'],
    year: [`${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`, 'This year'],
    all: ['', '', 'All time']
  };
  if (q.range === 'custom' && isDay(q.from) && isDay(q.to)) {
    const [from, to] = q.from <= q.to ? [q.from, q.to] : [q.to, q.from];
    return { key: 'custom', from, to, label: from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}` };
  }
  const key = Object.hasOwn(P, q.range) ? q.range : 'month';
  const [from, to, label] = P[key];
  return { key, from, to, label: key === 'all' || key === 'custom' ? label : `${label} (${from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}`})` };
}
const within = (p, day) => !p.from || (Boolean(day) && day >= p.from && day <= p.to);
// A placement sheet row can know only its month: it counts in any period holding the 1st of it, except a single day
const entryIn = (p, e) => within(p, e.day) && !(e.monthOnly && p.from && p.from === p.to);
const createdIn = (p, field = 'createdAt') => (p.from ? { [field]: { $gte: utcOf(p.from), $lt: utcOf(addDays(p.to, 1)) } } : {});

// ---- exams ----------------------------------------------------------------------
const EXAMS = ['CPC-H', 'CPMA', 'CIRCC', 'CPC', 'CCS-P', 'CCS', 'CIC', 'COC', 'CRC', 'CPB', 'CEMC', 'CEDC', 'CASCC', 'CDEO', 'CDEI', 'CCA', 'AMCT', 'MCT'];
export const examOf = (...values) => {
  for (const v of values) {
    const s = text(v).toUpperCase();
    if (!s) continue;
    const hit = EXAMS.find((e) => new RegExp(`(^|[^A-Z])${e}([^A-Z]|$)`).test(s));
    if (hit) return hit;
  }
  return '';
};
// Same reading of the exam status as the CCCP dashboard (routes/cccpStudents.js)
const examStateOf = (s) => {
  const v = text(s.examStatus);
  if (isCertified(s)) return 'cleared';
  if (/fail|not cleared|retake/i.test(v)) return 'not_cleared';
  if (/written|appeared|result/i.test(v)) return 'awaiting';
  if (/booked|scheduled/i.test(v) && !/not[\s-]?(booked|scheduled)/i.test(v)) return 'booked';
  return '';
};
const EXAM_LABEL = { cleared: 'Cleared', not_cleared: 'Not cleared', awaiting: 'Result awaited', booked: 'Booked' };
const mouSigned = (x) => x.stage === 'MOU Signed' || (/signed/i.test(x.mouStatus || '') && !/not/i.test(x.mouStatus || ''));

export function registerFoundersDeskRoutes(router, d) {
  const dayOf = d.dayKeyIst;
  const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
  const bad = (message, status = 400) => Object.assign(new Error(message), { status });

  // Salaries and MOU changes: Founder, Director, CEO, Owner and Admin. Other leadership logins
  // (Operational Head) see the rest of the desk without any salary.
  const isTop = (u = {}) => !/branch|business\s*lead/i.test(u.role || '')
    && (/\badmin\b|director|founder|\bceo\b|owner/i.test(String(u.role || '')) || String(u.department || '').toLowerCase() === 'admin');

  router.use('/founders-desk', (req, res, next) => {
    if (!d.isFounderViewer(req.user)) return res.status(403).json({ error: 'The Founders Desk is for Founders, Admin and Leadership only.' });
    return next();
  });

  // ==== people =====================================================================
  // Everyone who can own an enquiry or an admission, and the record → person rule of the HR
  // Scoreboard (exact name first, then spelling variants, told apart by branch).
  const people = fact('people', async () => {
    await d.ensureStaffNamesLoaded();
    const [users, team, branches] = await Promise.all([
      allUsers((u) => isActiveUser(u) && (isHrStaffUser(u) || has(d.SCOREBOARD_LEADER_RX, u.role))),
      TeamMember.find(d.deptCodeQuery('DEP-HR-001')).select('name role branchName').lean(),
      d.branchList()
    ]);
    // Branch texts repeat thousands of times, so each spelling is looked up once
    const places = new Map();
    const branchOf = (v) => { const k = text(v); if (!places.has(k)) places.set(k, d.matchBranch(k, branches)); return places.get(k); };
    const list = [];
    const add = (name, role, place) => {
      const clean = text(name);
      if (!clean || !d.scoreboardRole(role)) return;
      const b = branchOf(place);
      const same = list.find((x) => compact(x.name) === compact(clean) && (!b || !x.branchId || x.branchId === String(b._id)));
      if (same) { if (b && !same.branchId) Object.assign(same, { branchId: String(b._id), branch: b.name, place }); return; }
      list.push({ name: clean, place: place || '', branchId: b ? String(b._id) : '', branch: b?.name || '', role });
    };
    users.filter((u) => d.normalizeDept(u.department, '') !== 'training').forEach((u) => add(u.name, u.role, u.branch));
    team.forEach((m) => add(m.name, m.role, m.branchName));
    list.forEach((x) => {
      x.key = `${compact(x.name)}~${compact(x.branch)}`;
      x.starts = new Set([x.name, ...x.name.split(/[\s._-]+/)].map((w) => compact(w).slice(0, 3)).filter(Boolean));
    });
    // namesMatch only ever accepts a name that begins like one of the person's own names
    const couldBe = (x, n) => x.starts.has(compact(n.replace(/\([^)]*\)/g, '')).slice(0, 3));
    const memo = new Map();
    const NOBODY = { key: 'none', name: 'Not assigned', branchId: '', branch: '' };
    const ownerOf = (names, place) => {
      const given = names.map(text).filter((n) => n && !/^(not\s*(mentioned|assigned)|unassigned|n\/?a|-+)$/i.test(n));
      const b = branchOf(place);
      const memoKey = `${given.join('|')}||${b ? b._id : text(place)}`;
      if (!memo.has(memoKey)) {
        let owner = null;
        for (const n of given) {
          const exact = list.filter((x) => compact(x.name) === compact(n));
          owner = exact.find((x) => b && x.branchId === String(b._id)) || exact[0] || null;
          if (!owner || (exact.length === 1 && b && owner.branchId && owner.branchId !== String(b._id))) {
            const hits = list.filter((x) => couldBe(x, n) && d.namesMatch(x.name, n, x.place, b?.name || place || ''));
            owner = hits.find((x) => compact(x.name) === compact(n)) || hits[0] || owner;
          }
          if (owner) break;
        }
        // Someone who has left, or a name that is not on the HR list: kept under the name as written
        memo.set(memoKey, owner || (given[0] ? { key: `x~${compact(given[0])}`, name: given[0], branchId: '', branch: '', former: true } : NOBODY));
      }
      return memo.get(memoKey);
    };
    return { list, ownerOf, branches, branchOf };
  });

  const trainersMap = fact('trainersMap', async () => {
    const branches = await d.branchList();
    const [rows, listed] = await Promise.all([
      Trainer.find({}).setOptions({ allTrainers: true }).select('trainerId trainerName branchName active leaderAccount').lean(),
      Trainer.find({ active: { $ne: false } }).select('trainerId').lean()
    ]);
    const current = new Set(listed.map((t) => t.trainerId));
    const byId = new Map();
    const byName = new Map();
    for (const t of rows) {
      const b = d.matchBranch(t.branchName, branches);
      const x = { key: String(t.trainerId), name: text(t.trainerName) || t.trainerId, branchId: b ? String(b._id) : '', branch: b?.name || text(t.branchName), listed: current.has(t.trainerId) && !t.leaderAccount };
      byId.set(x.key, x);
      const k = compact(x.name);
      if (!byName.has(k) || (x.listed && !byName.get(k).listed)) byName.set(k, x);
    }
    const find = (id, ...names) => {
      if (byId.has(String(id || ''))) return byId.get(String(id));
      for (const n of names) {
        const k = compact(String(n || '').replace(/\([^)]*\)/g, ''));
        if (k && byName.has(k)) return byName.get(k);
        if (k) return { key: `x~${k}`, name: text(n), branchId: '', branch: '', listed: false };
      }
      return { key: 'none', name: 'No trainer yet', branchId: '', branch: '', listed: false };
    };
    return { all: [...byId.values()], find };
  });

  // ==== partners (colleges and companies) ==========================================
  const partners = fact('partners', async () => {
    const [colleges, companies, openings] = await Promise.all([
      CollegePartner.find({}).select('name city type stage status mouStatus mouStart mouEnd mouDetails studentStrength').lean(),
      CorporatePartner.find({}).select('name city type stage hiring activeVacancies mouStatus mouStart mouEnd mouDetails').lean(),
      JobOpening.find({}).select('company status openings').lean()
    ]);
    return { colleges, companies, openings };
  });
  const companyKey = (v) => compact(text(v).toLowerCase().replace(/\b(private|pvt|limited|ltd|llp|inc)\b\.?/g, ' '));
  const finder = (rows, keyOf) => {
    const byKey = new Map(rows.map((r) => [keyOf(r.name), { key: keyOf(r.name), name: text(r.name), partner: true }]));
    return (v) => { const k = keyOf(v); return !k ? null : byKey.get(k) || { key: k, name: text(v), partner: false }; };
  };

  // ==== students ===================================================================
  // One small row per student: who admitted them, where, what they paid and when, and how far
  // they have come. Everything about admissions, income, exams and placement starts from here.
  const STUDENT_FIELDS = 'studentId name phone whatsappNumber additionalNumber alternatePhone branch leadBranch location hrName counselor counselorName counselorAssigned registeredAt admissionDate createdAt course mode courseFee paidAmount pendingBalance nextDueDate receipts.amount receipts.date receipts.at receipts.mode receipts.label receipts.receiptNo receipts.reference receipts.recordedBy trainerId trainerName certified examStatus examDate statusGroup placementStatus placementStage placementCompany college collegeCompany source';
  // Student records are large, so all of them are read once; after that only those changed since the
  // last look (updatedAt), and the ids, to drop deleted ones. Everything is read again every hour.
  const FULL_MS = 60 * 60000;
  async function studentRecords(old) {
    const at = Date.now();
    if (!old || at - old.fullAt > FULL_MS) {
      const rows = await Student.find({}).select(STUDENT_FIELDS).lean();
      return { byId: new Map(rows.map((r) => [String(r._id), r])), at, fullAt: at };
    }
    const [changed, ids] = await Promise.all([
      Student.find({ updatedAt: { $gte: new Date(old.at - 60000) } }).select(STUDENT_FIELDS).lean(),
      Student.find({}).select('_id').hint({ _id: 1 }).lean()
    ]);
    const now = new Map(changed.map((r) => [String(r._id), r]));
    const byId = new Map();
    const missing = [];
    for (const { _id } of ids) { const k = String(_id); const r = now.get(k) || old.byId.get(k); if (r) byId.set(k, r); else missing.push(_id); }
    if (missing.length) (await Student.find({ _id: { $in: missing } }).select(STUDENT_FIELDS).lean()).forEach((r) => byId.set(String(r._id), r));
    return { byId, at, fullAt: old.fullAt };
  }
  const students = fact('students', async (before) => {
    const [who, trainers, { colleges }, raw] = await Promise.all([people(), trainersMap(), partners(), studentRecords(before?.raw)]);
    const rows = [...raw.byId.values()];
    const college = finder(colleges, compact);
    const bySid = new Map();
    const byPhone = new Map();
    const list = rows.map((s) => {
      const place = d.studentBranchText(s);
      const b = who.branchOf(place);
      const fee = num(s.courseFee);
      const paid = num(s.paidAmount);
      const bal = s.pendingBalance != null && s.pendingBalance !== '' ? Math.max(0, num(s.pendingBalance)) : Math.max(0, fee - paid);
      const receipts = (Array.isArray(s.receipts) ? s.receipts : []).map((r) => ({
        day: dayOf(r.date || r.at), amount: num(r.amount), mode: text(r.mode), label: text(r.label), no: text(r.receiptNo), ref: text(r.reference), by: text(r.recordedBy)
      }));
      const campus = /^campus\s*[—-]\s*/i.test(s.source || '') ? text(s.source).replace(/^campus\s*[—-]\s*/i, '') : '';
      const at = college(s.college) || college(campus) || (college(s.collegeCompany)?.partner ? college(s.collegeCompany) : null);
      const row = {
        id: String(s._id), sid: text(s.studentId), name: text(s.name), phone: text(s.phone),
        phones: [...new Set([s.phone, s.whatsappNumber, s.additionalNumber, s.alternatePhone].map(ten).filter((p) => p.length === 10))],
        branchId: b ? String(b._id) : '', branch: b?.name || text(place) || 'Not set',
        owner: who.ownerOf([s.hrName, s.counselor, s.counselorName, s.counselorAssigned], place),
        admitted: dayOf(s.registeredAt || s.admissionDate || s.createdAt), course: text(s.course) || 'Not set', mode: s.mode || '',
        fee, paid, bal, due: isDay(String(s.nextDueDate || '').slice(0, 10)) ? String(s.nextDueDate).slice(0, 10) : '', receipts,
        feeState: bal > 0 ? (paid > 0 ? 'Part paid' : 'Not paid') : paid > 0 || fee > 0 ? 'Fully paid' : 'No fee entered',
        trainer: trainers.find(s.trainerId, s.trainerName), college: at,
        certText: text(s.certified), exam: examStateOf(s), examDay: dayOf(text(s.examDate).slice(0, 10)), placed: isPlaced(s), company: text(s.placementCompany)
      };
      if (row.sid) bySid.set(row.sid, row);
      for (const p of row.phones) byPhone.set(p, [...(byPhone.get(p) || []), row]);
      return row;
    });
    return { list, bySid, byPhone, raw };
  });

  // ==== leads ======================================================================
  const LEAD_STAGE = { new: 'New', contacted: 'Contacted', demo_booked: 'Demo booked', demo_attended: 'Demo attended', fee_followup: 'Fee follow-up', admitted: 'Admitted', closed: 'Closed', not_mentioned: 'Not mentioned', 'Not Mentioned': 'Not mentioned' };
  const CLOSED = ['admitted', 'closed'];
  const FOLLOW = { overdue: 'Overdue', today: 'Due today', upcoming: 'Upcoming', none: 'No follow-up date' };
  const followExpr = (today) => ({ $switch: {
    branches: [
      { case: { $in: ['$stage', CLOSED] }, then: 'done' },
      { case: { $not: [{ $regexMatch: { input: { $ifNull: ['$followUpDate', ''] }, regex: /^\d{4}-\d{2}-\d{2}/ } }] }, then: 'none' },
      { case: { $lt: [{ $substrCP: ['$followUpDate', 0, 10] }, today] }, then: 'overdue' },
      { case: { $eq: [{ $substrCP: ['$followUpDate', 0, 10] }, today] }, then: 'today' }
    ],
    default: 'upcoming'
  } });
  const campusExpr = { $cond: [{ $regexMatch: { input: { $ifNull: ['$sourceName', ''] }, regex: /^campus\s*(—|-)/i } }, '$sourceName', ''] };
  // Answered from an index alone; read the normal way only while that index is still being built
  const indexed = async (Model, pipeline, hint) => {
    try { return await Model.aggregate(pipeline).allowDiskUse(true).hint(hint); } catch (e) { if (!/hint/i.test(e.message)) throw e; }
    return Model.aggregate(pipeline).allowDiskUse(true);
  };
  // Counted by MongoDB: one row per day, branch, HR, stage and follow-up state
  const leadGroups = (today) => indexed(StudentLead, [
    { $match: { createdAt: { $gte: new Date(0) } } },
    { $project: { _id: 0, createdAt: 1, branch: 1, counselorAssigned: 1, allocatedTo: 1, stage: 1, followUpDate: 1, sourceName: 1 } },
    { $group: {
      _id: { t: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: IST } }, branch: '$branch', a: '$counselorAssigned', b: '$allocatedTo', stage: '$stage', follow: followExpr(today), src: campusExpr },
      n: { $sum: 1 }
    } }
  ], 'founders_leads');
  async function leadRows(groups) {
    const [who, { colleges }] = await Promise.all([people(), partners()]);
    const college = finder(colleges, compact);
    return groups.map(({ _id: g, n }) => {
      const owner = who.ownerOf([g.a, g.b], g.branch);
      const written = who.branchOf(g.branch);
      return {
        t: g.t || '', n, stage: g.stage || 'new', follow: g.follow, owner, raw: { branch: g.branch, counselorAssigned: g.a, allocatedTo: g.b, src: g.src },
        branchId: owner.branchId || (written ? String(written._id) : ''), branch: owner.branch || written?.name || text(g.branch) || 'Not set',
        college: g.src ? college(g.src.replace(/^campus\s*(—|-)\s*/i, '')) : null
      };
    });
  }
  const allLeads = fact('leads', async () => leadRows(await leadGroups(d.todayStr())));
  const leadsIn = async (p) => { const rows = await allLeads(); return p.from ? rows.filter((r) => within(p, r.t)) : rows; };
  const leadsByMonth = async () => (await allLeads()).map((r) => ({ ...r, t: r.t.slice(0, 7) }));

  // ==== calls ======================================================================
  const str = (f) => ({ $convert: { input: f, to: 'string', onError: '', onNull: '' } });
  const last10 = (f) => ({ $let: {
    vars: { n: { $reduce: { input: { $regexFindAll: { input: str(f), regex: '[0-9]+' } }, initialValue: '', in: { $concat: ['$$value', '$$this.match'] } } } },
    in: { $let: { vars: { len: { $strLenCP: '$$n' } }, in: { $cond: [{ $gt: ['$$len', 10] }, { $substrCP: ['$$n', { $subtract: ['$$len', 10] }, 10] }, '$$n'] } } }
  } });
  const CALL_KIND = { $switch: {
    branches: [
      { case: { $gt: ['$rn', 1] }, then: 'repeat' },
      { case: { $ne: ['$aiStatus', 'done'] }, then: 'pending' },
      { case: { $eq: ['$conn', 'not_connected'] }, then: 'not_reachable' },
      { case: { $ne: ['$conn', 'connected'] }, then: 'other' },
      { case: { $eq: ['$cat', 'new_enquiry'] }, then: 'new' },
      { case: { $in: ['$cat', ['follow_up', 'demo_visit']] }, then: 'follow' },
      { case: { $eq: ['$cat', 'fees_collection'] }, then: 'fees' },
      { case: { $eq: ['$cat', 'student_support'] }, then: 'support' }
    ],
    default: 'answered_other'
  } };
  const ANSWERED = ['new', 'follow', 'fees', 'support', 'answered_other'];
  const CALL_LABEL = { new: 'Answered, new enquiry', follow: 'Answered, follow-up', fees: 'Answered, fees', support: 'Answered, student support', answered_other: 'Answered, other', not_reachable: 'Not reachable', other: 'Wrong number or not a business call', pending: 'Waiting for AI check', repeat: 'Repeat call' };
  const callBase = (match) => [
    { $match: { isDeleted: { $ne: true }, ...match } },
    { $project: {
      at: '$createdAt', who: { $trim: { input: { $ifNull: ['$counselorName', ''] } } }, dur: { $ifNull: ['$durationSeconds', 0] },
      day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: IST } },
      hour: { $hour: { date: { $ifNull: ['$recordedAt', '$createdAt'] }, timezone: IST } }, timed: { $gt: ['$recordedAt', null] },
      phone: { $let: { vars: { a: last10('$leadPhone') }, in: { $cond: [{ $ne: ['$$a', ''] }, '$$a', last10('$ai.candidate.phone')] } } },
      lead: str('$leadId'), aiStatus: '$ai.status', conn: '$ai.connection', cat: { $ifNull: ['$ai.detectedCategory', '$ai.category'] }
    } },
    { $set: { who1: { $toLower: '$who' }, key: { $cond: [{ $ne: ['$lead', ''] }, { $concat: ['L:', '$lead'] }, { $cond: [{ $ne: ['$phone', ''] }, { $concat: ['P:', '$phone'] }, { $concat: ['R:', { $toString: '$_id' }] }] }] } } },
    { $setWindowFields: { partitionBy: { w: '$who1', d: '$day', k: '$key' }, sortBy: { at: 1 }, output: { rn: { $documentNumber: {} } } } },
    { $set: { kind: CALL_KIND } }
  ];
  const allCalls = fact('calls', async () => {
    const [who, groups] = await Promise.all([people(), indexed(CallRecording, [
      ...callBase({ createdAt: { $gte: new Date(0) } }),
      { $group: { _id: { who: '$who', day: '$day', hour: '$hour', timed: '$timed', kind: '$kind' }, n: { $sum: 1 }, dur: { $sum: '$dur' } } }
    ], 'founders_calls')]);
    return groups.map(({ _id: g, n, dur }) => { const owner = who.ownerOf([g.who], ''); return { ...g, raw: g.who, n, dur, owner, branchId: owner.branchId, branch: owner.branch || 'Not set' }; });
  });
  const callsIn = async (p) => { const rows = await allCalls(); return p.from ? rows.filter((r) => within(p, r.day)) : rows; };

  // ==== demos and tests ============================================================
  const allDemos = fact('demos', async () => {
    const [who, trainers, st, rows] = await Promise.all([people(), trainersMap(), students(), Demo.find({})
      .select('candidateName phone course mode preferredDate timeSlot time branch location trainer trainerId status classroomLiveAt bookedBy counselor counselorName hrName allocatedTo counselorAssigned createdAt').lean()]);
    const list = rows.map((x) => {
      const place = x.branch || x.location || '';
      const b = who.branchOf(place);
      const trainer = trainers.find(x.trainerId, x.trainer);
      const state = demoConducted(x) ? 'Conducted' : /cancel/i.test(x.status || '') ? 'Cancelled' : /miss|no.?show|absent/i.test(x.status || '') ? 'Missed' : 'Booked';
      return {
        id: String(x._id), name: text(x.candidateName), phone: text(x.phone), p10: ten(x.phone), course: text(x.course), mode: text(x.mode), day: String(x.preferredDate || '').slice(0, 10), slot: text(x.timeSlot || x.time),
        branchId: b ? String(b._id) : '', branch: b?.name || text(place) || 'Not set', trainer, state,
        owner: who.ownerOf([x.bookedBy, x.counselor, x.counselorName, x.hrName, x.allocatedTo, x.counselorAssigned], place)
      };
    });
    // A student joined through a demo: the same mobile number was admitted on or after it. The last
    // demo they attended before joining gets the credit, so nobody is counted for two trainers.
    const credit = new Map(); // student id → demo
    for (const x of list) {
      if (x.state !== 'Conducted' || x.p10.length !== 10) continue;
      for (const s of st.byPhone.get(x.p10) || []) {
        if (!s.admitted || s.admitted < x.day) continue;
        const cur = credit.get(s.id);
        if (!cur || `${x.day}${x.slot}` > `${cur.day}${cur.slot}`) credit.set(s.id, x);
      }
    }
    const byId = new Map(st.list.map((s) => [s.id, s]));
    list.forEach((x) => { x.joined = []; });
    credit.forEach((x, id) => x.joined.push(byId.get(id)));
    return list;
  });
  const demosIn = async (p) => (await allDemos()).filter((x) => within(p, x.day));

  const allTests = fact('tests', async () => {
    const perDay = { s: '$studentId', day: { $dateToString: { format: '%Y-%m-%d', date: '$submittedAt', timezone: IST } } };
    const mark = (score) => ({ n: { $sum: 1 }, pct: { $sum: score } });
    const [a, b] = await Promise.all([
      TestAttempt.aggregate([{ $match: { status: 'submitted' } }, { $group: { _id: perDay, ...mark({ $cond: [{ $gt: ['$totalMarks', 0] }, { $multiply: [100, { $divide: [{ $ifNull: ['$score', 0] }, '$totalMarks'] }] }, 0] }) } }]),
      TopicTestAttempt.aggregate([{ $match: { status: 'submitted' } }, { $group: { _id: perDay, ...mark({ $ifNull: ['$pct', 0] }) } }])
    ]);
    return [...a, ...b].map((r) => ({ sid: String(r._id.s), day: r._id.day || '', n: r.n, pct: r.pct }));
  });
  async function testsIn(p) {
    const [rows, st] = await Promise.all([allTests(), students()]);
    const byStudent = new Map();
    for (const r of rows) {
      const s = within(p, r.day) ? st.bySid.get(r.sid) : null;
      if (!s) continue;
      const cur = byStudent.get(s.id) || { s, n: 0, pct: 0 };
      cur.n += r.n; cur.pct += r.pct;
      byStudent.set(s.id, cur);
    }
    return [...byStudent.values()];
  }

  // ==== exams and placements (CCCP) ================================================
  // Two sources for each: the student record and the CCCP team's lists. The same person is
  // recognised by Student ID, else mobile number, so nobody is counted twice.
  const cccp = fact('cccp', async () => {
    const [who, st, { colleges, companies }, certs, placedRows, records, requests, interviews] = await Promise.all([
      people(), students(), partners(),
      CertificationCleared.find({}).select('name phone altPhone studentId date year month branch hrName course certification percentage').lean(),
      PlacedStudent.find({}).select('name phone altPhone studentId date year month branch hrName course company placedBy joiningStatus').lean(),
      PlacementRecord.find({ status: /joined|selected|placed/i }).select('studentId name company status interviewDate createdAt').lean(),
      StudentRequest.find({ type: 'exam_booking', status: { $in: ['Scheduled', 'Resolved'] } }).select('studentId studentName course scheduledFor respondedAt createdAt details').lean(),
      InterviewSchedule.find({}).select('name phone studentId company interviewDate year month branch status').lean()
    ]);
    const college = finder(colleges, compact);
    const company = finder(companies, companyKey);
    const studentOf = (r) => {
      if (r.studentId && st.bySid.has(String(r.studentId))) return st.bySid.get(String(r.studentId));
      for (const p of [ten(r.phone), ten(r.altPhone)]) {
        const hits = p.length === 10 ? st.byPhone.get(p) || [] : [];
        if (hits.length === 1) return hits[0];
        const same = hits.filter((s) => compact(s.name).includes(compact(text(r.name).split(' ')[0])) && text(r.name));
        if (same.length) return same[0];
      }
      return null;
    };
    const person = (r, s) => (s ? `s:${s.id}` : ten(r.phone).length === 10 ? `p:${ten(r.phone)}` : `n:${compact(r.name)}:${compact(r.branch)}`);
    const dated = (r, field = 'date') => {
      const day = dayOf(text(r[field]).slice(0, 10));
      if (day) return { day };
      return r.year && r.month ? { day: `${r.year}-${String(r.month).padStart(2, '0')}-01`, monthOnly: true } : { day: '' };
    };
    const common = (r, s) => {
      const place = s ? '' : who.branchOf(r.branch);
      return {
        pid: person(r, s), sid: s?.sid || '', name: s?.name || text(r.name), phone: s?.phone || text(r.phone), course: s?.course || text(r.course),
        branchId: s ? s.branchId : place ? String(place._id) : '', branch: s?.branch || place?.name || text(r.branch) || 'Not set',
        owner: s?.owner || who.ownerOf([r.hrName], r.branch), trainer: s?.trainer || null, college: s?.college || null
      };
    };

    // ---- exams: one entry per person and exam ----
    const exams = new Map();
    const examsOf = new Map(); // person → exam names already there
    const addExam = (e) => {
      const k = `${e.pid}|${e.exam}`;
      if (exams.has(k)) return;
      exams.set(k, e);
      examsOf.set(e.pid, [...(examsOf.get(e.pid) || []), e.exam]);
    };
    for (const r of certs) {
      const s = studentOf(r);
      addExam({ ...common(r, s), ...dated(r), exam: examOf(r.certification, r.course, s?.course) || text(r.certification).toUpperCase() || 'Not set', state: 'cleared', score: r.percentage ?? null });
    }
    for (const s of st.list) {
      if (!s.exam) continue;
      const base = common({}, s);
      const named = s.exam === 'cleared' ? examOf(s.certText.replace(/non[\s-]?certified|certified/gi, '')) : '';
      // Cleared, and the CCCP list already holds this person's certificate
      if (s.exam === 'cleared' && !named && examsOf.has(base.pid)) continue;
      addExam({ ...base, day: s.examDay, exam: named || examOf(s.course) || s.course.toUpperCase(), state: s.exam, score: null });
    }
    for (const r of requests) {
      const s = st.bySid.get(String(r.studentId));
      if (!s) continue;
      const base = common({}, s);
      const exam = examOf(r.details?.exam, r.details?.examName, r.course, s.course) || s.course.toUpperCase();
      if ((examsOf.get(base.pid) || []).includes(exam)) continue;
      addExam({ ...base, day: dayOf(text(r.scheduledFor).slice(0, 10)) || dayOf(r.respondedAt || r.createdAt), exam, state: 'booked', score: null });
    }

    // ---- placements: one entry per person and company ----
    const placements = new Map();
    const placedPeople = new Set();
    const addPlacement = (e) => {
      const k = `${e.pid}|${e.company?.key || ''}`;
      if (placements.has(k)) return;
      placements.set(k, e);
      placedPeople.add(e.pid);
    };
    for (const r of placedRows) addPlacement({ ...common(r, studentOf(r)), ...dated(r), company: company(r.company), joining: text(r.joiningStatus) || 'Selected', by: r.placedBy === 'Own' ? 'Own' : 'ThoughtFlows' });
    const recordOf = new Map();
    for (const r of records) recordOf.set(String(r.studentId), r);
    for (const r of records) {
      const s = studentOf(r);
      const base = common(r, s);
      if (!placedPeople.has(base.pid)) addPlacement({ ...base, day: dayOf(r.interviewDate || r.createdAt), company: company(r.company), joining: /joined|placed/i.test(r.status) ? 'Joined' : 'Selected', by: 'ThoughtFlows' });
    }
    for (const s of st.list) {
      const base = s.placed ? common({}, s) : null;
      if (base && !placedPeople.has(base.pid)) addPlacement({ ...base, day: '', company: company(s.company), joining: 'Joined', by: 'ThoughtFlows' });
    }

    const meets = interviews.map((r) => { const s = studentOf(r); return { ...common(r, s), ...dated(r, 'interviewDate'), company: company(r.company), status: r.status }; });
    return { exams: [...exams.values()], placements: [...placements.values()], interviews: meets, college, company };
  });

  // ==== filters ====================================================================
  const readFilters = (q) => {
    const f = { ...periodOf(q, d.todayStr()) };
    FILTERS.forEach((k) => { f[k] = text(q[k]).slice(0, 120); });
    return f;
  };
  // rows with { branchId, owner, trainer, college, company, exam } against the chosen names
  const keep = (f, use) => (r) => (!use.includes('branch') || !f.branch || r.branchId === f.branch)
    && (!use.includes('employee') || !f.employee || r.owner?.key === f.employee)
    && (!use.includes('trainer') || !f.trainer || r.trainer?.key === f.trainer)
    && (!use.includes('college') || !f.college || r.college?.key === f.college)
    && (!use.includes('company') || !f.company || r.company?.key === f.company)
    && (!use.includes('exam') || !f.exam || r.exam === f.exam);
  const USE = {
    leads: ['branch', 'employee', 'college'], students: ['branch', 'employee', 'trainer', 'college'], calls: ['branch', 'employee'], demos: ['branch', 'employee', 'trainer'],
    exams: ['branch', 'employee', 'trainer', 'college', 'exam'], placements: ['branch', 'employee', 'trainer', 'college', 'company'], payroll: ['branch', 'employee']
  };
  // A filter a set of records cannot use must not look as if it had been applied
  const unused = (f, use) => FILTERS.filter((k) => f[k] && !use.includes(k)).map((k) => FILTER_LABEL[k]);

  // One row per branch / person: rows(key, name) adds up into it
  const tally = (extra = {}) => {
    const m = new Map();
    const row = (key, name, more) => { if (!m.has(key)) m.set(key, { key, name, ...extra, ...more }); return m.get(key); };
    return { row, rows: () => [...m.values()] };
  };
  const branchRow = (t, r) => t.row(r.branchId || `x~${compact(r.branch)}`, r.branch || 'Not set');
  const ownerRow = (t, o) => t.row(o.key, o.name, { branch: o.branch || (o.former ? 'Not on the HR list' : '') });
  const isFilterKey = (key) => key && !String(key).startsWith('x~');
  const drill = (list, by, more = {}) => (r) => ({ ...r, _d: { list, ...(by === 'branch' && !isFilterKey(r.key) ? { q: r.name } : { [by]: r.key }), ...more } });

  const C = {
    text: (k, label) => ({ k, label }), n: (k, label) => ({ k, label, f: 'num' }), inr: (k, label) => ({ k, label, f: 'inr' }), pct: (k, label) => ({ k, label, f: 'pct' }), day: (k, label) => ({ k, label, f: 'day' })
  };
  const last12 = () => { const m = d.todayStr().slice(0, 7); return Array.from({ length: 12 }, (_, i) => addMonths(m, i - 11)); };
  const YEAR_NOTE = 'Last 12 months, whatever dates are chosen above.';

  // ---- admissions and leads ----
  async function leadPart(f) {
    const [leads, st] = await Promise.all([leadsIn(f), students()]);
    return { leads: f.trainer ? [] : leads.filter(keep(f, USE.leads)), admissions: st.list.filter((s) => within(f, s.admitted)).filter(keep(f, USE.students)) };
  }
  async function monthly(f) {
    const [lm, st] = await Promise.all([leadsByMonth(), students()]);
    const leads = new Map();
    const admissions = new Map();
    const income = new Map();
    const add = (m, k, n) => k && m.set(k, (m.get(k) || 0) + n);
    if (!f.trainer) lm.filter(keep(f, USE.leads)).forEach((r) => add(leads, r.t, r.n));
    st.list.filter(keep(f, USE.students)).forEach((s) => {
      add(admissions, s.admitted.slice(0, 7), 1);
      s.receipts.forEach((r) => add(income, r.day.slice(0, 7), r.amount));
    });
    return { leads, admissions, income };
  }
  const yearsOf = (...maps) => [...new Set(maps.flatMap((m) => [...m.keys()].map((k) => k.slice(0, 4))))].filter((y) => /^20\d\d$/.test(y)).sort().reverse();
  const yearSum = (m, y) => sum([...m].filter(([k]) => k.startsWith(y)), (x) => x[1]);

  async function leadSection(f) {
    const [{ leads, admissions }, months] = await Promise.all([leadPart(f), monthly(f)]);
    const byBranch = tally({ leads: 0, pending: 0, overdue: 0, admissions: 0 });
    const byOwner = tally({ leads: 0, pending: 0, overdue: 0, admissions: 0 });
    const stages = new Map();
    const follow = { overdue: 0, today: 0, upcoming: 0, none: 0 };
    const days = new Map();
    const dayRow = (k) => { if (!days.has(k)) days.set(k, { key: k, name: dayText(k), leads: 0, admissions: 0 }); return days.get(k); };
    for (const r of leads) {
      const open = !CLOSED.includes(r.stage);
      for (const x of [branchRow(byBranch, r), ownerRow(byOwner, r.owner)]) { x.leads += r.n; if (open) x.pending += r.n; if (r.follow === 'overdue') x.overdue += r.n; }
      stages.set(LEAD_STAGE[r.stage] || r.stage, (stages.get(LEAD_STAGE[r.stage] || r.stage) || 0) + r.n);
      if (open) follow[r.follow] += r.n;
      dayRow(r.t).leads += r.n;
    }
    for (const s of admissions) { branchRow(byBranch, s).admissions += 1; ownerRow(byOwner, s.owner).admissions += 1; dayRow(s.admitted).admissions += 1; }
    const conv = (x) => ({ ...x, conversion: pct(x.admissions, x.leads) });
    const total = sum(leads, 'n');
    const pending = sum(Object.values(follow), (x) => x);
    const m12 = last12();
    const weeks = new Map();
    for (const x of days.values()) {
      const start = addDays(x.key, -((new Date(`${x.key}T00:00:00Z`).getUTCDay() + 6) % 7));
      const w = weeks.get(start) || { key: start, name: `${dayText(start)} to ${dayText(addDays(start, 6))}`, leads: 0, admissions: 0 };
      w.leads += x.leads; w.admissions += x.admissions; weeks.set(start, w);
    }
    const cols = (label, more = []) => [C.text('name', label), ...more, C.n('leads', 'Leads'), C.n('pending', 'Pending'), C.n('overdue', 'Follow-up overdue'), C.n('admissions', 'Admissions'), C.pct('conversion', 'Conversion')];
    const timeCols = (label) => [C.text('name', label), C.n('leads', 'Leads'), C.n('admissions', 'Admissions'), C.pct('conversion', 'Conversion')];
    const range = (r, from, to) => ({ ...r, _d: { list: 'admissions', range: 'custom', from, to } });
    return {
      unused: unused(f, USE.leads).filter((x) => x !== 'Trainer').concat(f.trainer ? ['Trainer (used for admissions only)'] : []),
      kpis: [
        { key: 'leads', label: 'Leads generated', value: f.trainer ? null : total, f: 'num', d: { list: 'leads' } },
        { key: 'admissions', label: 'Admissions completed', value: admissions.length, f: 'num', d: { list: 'admissions' } },
        { key: 'conversion', label: 'Lead to admission', value: f.trainer ? null : pct(admissions.length, total), f: 'pct', note: 'Admissions ÷ leads in this period' },
        { key: 'pending', label: 'Pending leads', value: f.trainer ? null : pending, f: 'num', note: 'Not admitted or closed', d: { list: 'leads', state: 'open' } },
        { key: 'overdue', label: 'Follow-ups overdue', value: f.trainer ? null : follow.overdue, f: 'num', d: { list: 'leads', state: 'overdue' } }
      ],
      charts: [
        { key: 'months', title: 'Leads and admissions by month', note: YEAR_NOTE, type: 'group', labels: monthLabels(m12), series: [{ name: 'Leads', values: m12.map((m) => months.leads.get(m) || 0) }, { name: 'Admissions', values: m12.map((m) => months.admissions.get(m) || 0) }], d: m12.map((m) => ({ list: 'admissions', range: 'custom', from: `${m}-01`, to: monthEnd(m) })) },
        { key: 'follow', title: 'Follow-up status of pending leads', type: 'bars', rows: Object.entries(FOLLOW).map(([k, name]) => ({ name, value: follow[k], d: { list: 'leads', state: k } })) },
        { key: 'stages', title: 'Where the leads stand now', type: 'bars', rows: [...stages].sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value })) }
      ],
      tables: [
        { key: 'branches', title: 'Branches', columns: cols('Branch'), rows: byBranch.rows().map(conv).sort((a, b) => b.admissions - a.admissions || b.leads - a.leads).map(drill('admissions', 'branch')) },
        { key: 'employees', title: 'Employees', columns: cols('Employee', [C.text('branch', 'Branch')]), rows: byOwner.rows().map(conv).sort((a, b) => b.admissions - a.admissions || b.leads - a.leads).map(drill('admissions', 'employee')) },
        { key: 'daily', title: 'Daily report', columns: timeCols('Day'), rows: [...days.values()].map(conv).sort((a, b) => b.key.localeCompare(a.key)).map((r) => range(r, r.key, r.key)) },
        { key: 'weekly', title: 'Weekly report', columns: timeCols('Week'), rows: [...weeks.values()].map(conv).sort((a, b) => b.key.localeCompare(a.key)).map((r) => range(r, r.key, addDays(r.key, 6))) },
        { key: 'monthly', title: 'Monthly report', note: YEAR_NOTE, columns: timeCols('Month'), rows: [...m12].reverse().map((m) => range(conv({ key: m, name: monthText(m), leads: months.leads.get(m) || 0, admissions: months.admissions.get(m) || 0 }), `${m}-01`, monthEnd(m))) },
        { key: 'yearly', title: 'Yearly report', note: 'Every year on record.', columns: timeCols('Year'), rows: yearsOf(months.leads, months.admissions).map((y) => range(conv({ key: y, name: y, leads: yearSum(months.leads, y), admissions: yearSum(months.admissions, y) }), `${y}-01-01`, `${y}-12-31`)) }
      ]
    };
  }

  // ---- income ----
  async function incomePart(f) {
    const mine = (await students()).list.filter(keep(f, USE.students));
    const receipts = [];
    for (const s of mine) for (const r of s.receipts) if (within(f, r.day)) receipts.push({ s, r });
    return { mine, receipts, income: sum(receipts, (x) => x.r.amount), pending: sum(mine, 'bal'), owing: mine.filter((s) => s.bal > 0) };
  }
  async function incomeSection(f) {
    const [{ mine, receipts, income, pending, owing }, months] = await Promise.all([incomePart(f), monthly(f)]);
    const today = d.todayStr();
    const zero = { income: 0, receipts: 0, pending: 0, owing: 0, students: 0 };
    const byBranch = tally(zero);
    const byOwner = tally(zero);
    const days = new Map();
    const modes = new Map();
    for (const { s, r } of receipts) {
      for (const x of [branchRow(byBranch, s), ownerRow(byOwner, s.owner)]) { x.income += r.amount; x.receipts += 1; }
      if (r.day) { const x = days.get(r.day) || { key: r.day, name: dayText(r.day), income: 0, receipts: 0 }; x.income += r.amount; x.receipts += 1; days.set(r.day, x); }
      modes.set(r.mode || 'Not entered', (modes.get(r.mode || 'Not entered') || 0) + r.amount);
    }
    for (const s of mine) for (const x of [branchRow(byBranch, s), ownerRow(byOwner, s.owner)]) { x.students += 1; x.pending += s.bal; if (s.bal > 0) x.owing += 1; }
    const states = ['Fully paid', 'Part paid', 'Not paid', 'No fee entered'].map((name) => { const l = mine.filter((s) => s.feeState === name); return { name, value: l.length, d: { list: 'fees', state: name } }; });
    const overdue = owing.filter((s) => s.due && s.due < today);
    const noReceipt = mine.filter((s) => s.paid > 0 && !s.receipts.length);
    const undated = f.from ? mine.flatMap((s) => s.receipts.filter((r) => !r.day)) : [];
    const m12 = last12();
    const cols = (label, more = []) => [C.text('name', label), ...more, C.inr('income', 'Income received'), C.n('receipts', 'Receipts'), C.inr('pending', 'Pending now'), C.n('owing', 'Students owing')];
    const time = (label) => [C.text('name', label), C.inr('income', 'Income received')];
    const rank = (t) => t.rows().filter((x) => x.income || x.pending).sort((a, b) => b.income - a.income || b.pending - a.pending);
    const range = (r, from, to) => ({ ...r, _d: { list: 'receipts', range: 'custom', from, to } });
    return {
      unused: unused(f, USE.students),
      notes: [
        noReceipt.length ? `${noReceipt.length} student${noReceipt.length > 1 ? 's have' : ' has'} a paid amount but no payment receipt (₹${Math.round(sum(noReceipt, 'paid')).toLocaleString('en-IN')} in total). It is not counted as income.` : '',
        undated.length ? `${undated.length} receipts have no date, so they show only under All time.` : ''
      ].filter(Boolean),
      kpis: [
        { key: 'income', label: 'Income received', value: income, f: 'inr', note: `${receipts.length.toLocaleString('en-IN')} payment receipts`, d: { list: 'receipts' } },
        { key: 'pending', label: 'Outstanding fees', value: pending, f: 'inr', note: `${owing.length.toLocaleString('en-IN')} students, as of today`, d: { list: 'fees', state: 'owing' } },
        { key: 'overdue', label: 'Overdue fees', value: sum(overdue, 'bal'), f: 'inr', note: `${overdue.length.toLocaleString('en-IN')} students past their due date`, d: { list: 'fees', state: 'overdue' } },
        { key: 'today', label: 'Received today', value: sum(mine.flatMap((s) => s.receipts.filter((r) => r.day === today)), 'amount'), f: 'inr', d: { list: 'receipts', range: 'today' } },
        { key: 'month', label: 'Received this month', value: months.income.get(today.slice(0, 7)) || 0, f: 'inr', d: { list: 'receipts', range: 'month' } },
        { key: 'year', label: 'Received this year', value: yearSum(months.income, today.slice(0, 4)), f: 'inr', d: { list: 'receipts', range: 'year' } }
      ],
      charts: [
        { key: 'branches', title: 'Income by branch', type: 'bars', f: 'inr', rows: rank(byBranch).filter((x) => x.income).map((x) => ({ name: x.name, value: x.income, d: drill('receipts', 'branch')(x)._d })) },
        { key: 'months', title: 'Income by month', note: YEAR_NOTE, type: 'columns', f: 'inr', labels: monthLabels(m12), series: [{ name: 'Income', values: m12.map((m) => months.income.get(m) || 0) }], d: m12.map((m) => ({ list: 'receipts', range: 'custom', from: `${m}-01`, to: monthEnd(m) })) },
        { key: 'states', title: 'Paid and unpaid students', note: 'As of today.', type: 'bars', rows: states },
        { key: 'modes', title: 'How fees were paid', type: 'bars', f: 'inr', rows: [...modes].sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value })) }
      ],
      tables: [
        { key: 'branches', title: 'Branches', columns: cols('Branch'), rows: rank(byBranch).map(drill('receipts', 'branch')) },
        { key: 'employees', title: 'Employees', note: 'Income from the students each employee admitted.', columns: cols('Employee', [C.text('branch', 'Branch')]), rows: rank(byOwner).map(drill('receipts', 'employee')) },
        { key: 'daily', title: 'Daily income', columns: [...time('Day'), C.n('receipts', 'Receipts')], rows: [...days.values()].sort((a, b) => b.key.localeCompare(a.key)).map((r) => range(r, r.key, r.key)) },
        { key: 'monthly', title: 'Monthly income', note: YEAR_NOTE, columns: time('Month'), rows: [...m12].reverse().map((m) => range({ key: m, name: monthText(m), income: months.income.get(m) || 0 }, `${m}-01`, monthEnd(m))) },
        { key: 'yearly', title: 'Yearly income', note: 'Every year on record.', columns: time('Year'), rows: yearsOf(months.income).map((y) => range({ key: y, name: y, income: yearSum(months.income, y) }, `${y}-01-01`, `${y}-12-31`)) }
      ],
      lists: [{ list: 'admissionFees', title: 'Fee collection for each admission' }, { list: 'fees', state: 'owing', title: 'Students with pending fees' }]
    };
  }

  // ---- payroll ----
  const payslips = fact('payslips', async () => {
    const [who, slips, structures, users] = await Promise.all([
      people(),
      Payslip.find({}).select('month email employeeName department role designation branch gross totalDeductions employerTotal net status paidOn').lean(),
      SalaryStructure.find({ active: { $ne: false } }).select('email employeeName branch payType ctc').lean(),
      allUsers(isActiveUser)
    ]);
    const active = new Set(users.map((u) => text(u.email).toLowerCase()));
    const place = (r) => { const b = who.branchOf(r.branch); return { branchId: b ? String(b._id) : '', branch: b?.name || text(r.branch) || 'Not set', owner: who.ownerOf([r.employeeName], r.branch) }; };
    return {
      slips: slips.map((s) => ({ ...s, id: String(s._id), ...place(s) })),
      structures: structures.filter((s) => active.has(s.email)).map((s) => ({ ...s, ...place(s) }))
    };
  });
  const payMonths = (f, all) => {
    const now = d.todayStr().slice(0, 7);
    if (!f.from) return all;
    const out = [];
    for (let m = f.from.slice(0, 7); m <= f.to.slice(0, 7) && m <= now; m = addMonths(m, 1)) out.push(m);
    return out;
  };
  async function payPart(f) {
    const { slips, structures } = await payslips();
    const mine = slips.filter(keep(f, USE.payroll));
    const months = payMonths(f, [...new Set(slips.map((s) => s.month))].sort());
    const rows = mine.filter((s) => months.includes(s.month));
    return { all: mine, rows, months, structures: structures.filter(keep(f, USE.payroll)), total: sum(rows, 'gross') };
  }
  async function payrollSection(f) {
    const { all, rows, months, structures } = await payPart(f);
    const zero = { people: 0, gross: 0, deductions: 0, employer: 0, net: 0, paid: 0, pending: 0 };
    const addTo = (x, s) => { x.gross += num(s.gross); x.deductions += num(s.totalDeductions); x.employer += num(s.employerTotal); x.net += num(s.net); x[s.status === 'paid' ? 'paid' : 'pending'] += num(s.net); };
    const byBranch = tally(zero);
    const byPerson = tally(zero);
    const seen = new Map();
    for (const s of rows) {
      const b = branchRow(byBranch, s);
      addTo(b, s);
      const set = seen.get(b.key) || new Set(); set.add(s.email); seen.set(b.key, set); b.people = set.size;
      const p = byPerson.row(s.email, s.employeeName || s.email, { branch: s.branch, role: s.designation || s.role, months: 0, status: '' });
      addTo(p, s); p.months += 1;
      p.status = p.pending ? (p.paid ? 'Part paid' : 'Pending') : 'Paid';
    }
    const byMonth = new Map();
    for (const s of all) { const x = byMonth.get(s.month) || { key: s.month, name: monthText(s.month), ...zero }; addTo(x, s); x.people += 1; byMonth.set(s.month, x); }
    const m12 = last12();
    const lastMonth = months[months.length - 1] || '';
    const made = new Set(rows.filter((s) => s.month === lastMonth).map((s) => s.email));
    const missing = lastMonth ? structures.filter((s) => !made.has(s.email)) : [];
    const latest = [...byMonth.keys()].sort().pop();
    const t = { ...zero }; rows.forEach((s) => addTo(t, s));
    const money = [C.inr('gross', 'Gross salary'), C.inr('deductions', 'Deductions'), C.inr('employer', 'Employer PF'), C.inr('net', 'Net salary'), C.inr('paid', 'Paid'), C.inr('pending', 'Still to pay')];
    const slipDrill = (m) => ({ list: 'payslips', range: 'custom', from: `${m}-01`, to: monthEnd(m) });
    return {
      unused: unused(f, USE.payroll),
      notes: [
        !rows.length && latest ? `No payslips have been made for this period yet. The latest payroll is ${monthText(latest)}.` : '',
        rows.length && missing.length ? `${missing.length} employee${missing.length > 1 ? 's' : ''} with a salary set up have no ${monthText(lastMonth)} payslip yet, so they are not in these totals.` : '',
        rows.length ? 'Gross salary is after unpaid leave, as in Admin → Payroll.' : ''
      ].filter(Boolean),
      kpis: [
        { key: 'gross', label: 'Total payroll', value: t.gross, f: 'inr', note: 'Gross salary', d: { list: 'payslips' } },
        { key: 'paid', label: 'Salary paid', value: t.paid, f: 'inr', note: `${rows.filter((s) => s.status === 'paid').length} payslips`, d: { list: 'payslips', state: 'paid' } },
        { key: 'pending', label: 'Salary still to pay', value: t.pending, f: 'inr', note: `${rows.filter((s) => s.status !== 'paid').length} payslips`, d: { list: 'payslips', state: 'pending' } },
        { key: 'employer', label: 'Employer PF cost', value: t.employer, f: 'inr', note: 'On top of gross salary' },
        { key: 'people', label: 'Employees paid through payroll', value: new Set(rows.map((s) => s.email)).size, f: 'num' }
      ],
      charts: [
        { key: 'branches', title: 'Salary expense by branch', type: 'bars', f: 'inr', rows: top(byBranch.rows(), 'gross', 20).map((x) => ({ name: x.name, value: x.gross, d: drill('payslips', 'branch')(x)._d })) },
        { key: 'months', title: 'Payroll by month', note: YEAR_NOTE, type: 'columns', f: 'inr', labels: monthLabels(m12), series: [{ name: 'Gross salary', values: m12.map((m) => byMonth.get(m)?.gross || 0) }], d: m12.map(slipDrill) }
      ],
      tables: [
        { key: 'branches', title: 'Branches', columns: [C.text('name', 'Branch'), C.n('people', 'Employees'), ...money], rows: byBranch.rows().sort((a, b) => b.gross - a.gross).map(drill('payslips', 'branch')) },
        { key: 'employees', title: 'Employees', columns: [C.text('name', 'Employee'), C.text('role', 'Role'), C.text('branch', 'Branch'), ...money, C.text('status', 'Status')], rows: byPerson.rows().sort((a, b) => b.gross - a.gross).map((r) => ({ ...r, _d: { list: 'payslips', q: r.key } })) },
        { key: 'history', title: 'Monthly payroll history', note: 'Every month on record.', columns: [C.text('name', 'Month'), C.n('people', 'Payslips'), ...money], rows: [...byMonth.values()].sort((a, b) => b.key.localeCompare(a.key)).map((r) => ({ ...r, _d: slipDrill(r.key) })) }
      ]
    };
  }

  // ---- calls ----
  const callCounts = (rows) => {
    const c = { total: 0, unique: 0, answered: 0, not_reachable: 0, follow: 0, other: 0, pending: 0, repeat: 0, seconds: 0 };
    for (const r of rows) {
      c.total += r.n; c.seconds += r.dur;
      if (r.kind === 'repeat') { c.repeat += r.n; continue; }
      c.unique += r.n;
      if (ANSWERED.includes(r.kind)) c.answered += r.n; else c[r.kind] += r.n;
      if (r.kind === 'follow') c.follow += r.n;
    }
    return c;
  };
  const groupBy = (rows, keyOf) => { const m = new Map(); for (const r of rows) { const k = keyOf(r); const g = m.get(k); if (g) g.push(r); else m.set(k, [r]); } return m; };
  const hourText = (h) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
  async function callSection(f) {
    const rows = (await callsIn(f)).filter(keep(f, USE.calls));
    const t = callCounts(rows);
    const days = new Set(rows.map((r) => r.day));
    const line = (rs, more) => { const c = callCounts(rs); return { ...more, ...c, minutes: Math.round(c.seconds / 60), answeredPct: pct(c.answered, c.answered + c.not_reachable) }; };
    const cols = [C.n('total', 'Calls'), C.n('answered', 'Answered'), C.n('not_reachable', 'Not reachable'), C.n('follow', 'Follow-up calls'), C.n('repeat', 'Repeat calls'), C.n('pending', 'Waiting for AI check'), C.pct('answeredPct', 'Answered %'), C.n('minutes', 'Minutes')];
    const hours = groupBy(rows, (r) => r.hour);
    const span = [...hours.keys()].filter((h) => h != null).sort((a, b) => a - b);
    const range = span.length ? Array.from({ length: Math.max(18, span[span.length - 1]) - Math.min(9, span[0]) + 1 }, (_, i) => Math.min(9, span[0]) + i) : [];
    const people1 = [...groupBy(rows, (r) => r.owner.key)].map(([key, rs]) => ({ rs, ...line(rs, { key, name: rs[0].owner.name, branch: rs[0].owner.branch || 'Not on the HR list', days: new Set(rs.map((r) => r.day)).size }) })).sort((a, b) => b.total - a.total);
    const untimed = sum(rows.filter((r) => !r.timed), 'n');
    const perDay = [...groupBy(rows, (r) => r.day)].sort((a, b) => a[0].localeCompare(b[0]));
    const daily = [...groupBy(rows, (r) => `${r.day}|${r.owner.key}`)].map(([, rs]) => ({ ...line(rs, { key: rs[0].owner.key, day: rs[0].day, name: rs[0].owner.name, branch: rs[0].owner.branch || '' }), _d: { list: 'calls', employee: rs[0].owner.key, range: 'custom', from: rs[0].day, to: rs[0].day } })).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.total - a.total));
    return {
      unused: unused(f, USE.calls),
      notes: [
        'Counted only from the call recordings HRs uploaded, on the day of upload, with the same rules as the HR EOD. Enquiries and student forms are never counted as calls.',
        untimed ? `${untimed.toLocaleString('en-IN')} of ${t.total.toLocaleString('en-IN')} recordings do not hold the time of the call, so the hourly figures use their upload time.` : ''
      ].filter(Boolean),
      kpis: [
        { key: 'total', label: 'Calls made', value: t.total, f: 'num', note: days.size > 1 ? `${Math.round(t.total / days.size).toLocaleString('en-IN')} a day on ${days.size} days with calls` : 'Recordings uploaded', d: { list: 'calls' } },
        { key: 'answered', label: 'Answered', value: t.answered, f: 'num', note: 'One per person a day', d: { list: 'calls', state: 'answered' } },
        { key: 'missed', label: 'Not reachable', value: t.not_reachable, f: 'num', d: { list: 'calls', state: 'not_reachable' } },
        { key: 'follow', label: 'Follow-up calls', value: t.follow, f: 'num', note: 'Part of the answered calls', d: { list: 'calls', state: 'follow' } },
        { key: 'repeat', label: 'Repeat calls', value: t.repeat, f: 'num', note: 'Same person, same day', d: { list: 'calls', state: 'repeat' } },
        { key: 'pending', label: 'Waiting for AI check', value: t.pending, f: 'num', note: 'Result not known yet', d: { list: 'calls', state: 'pending' } }
      ],
      charts: [
        { key: 'hours', title: 'Calls by hour of the day', type: 'stack', labels: range.map(hourText), series: [['Answered', 'answered'], ['Not reachable', 'not_reachable']].map(([name, k]) => ({ name, values: range.map((h) => callCounts(hours.get(h) || [])[k]) })).concat([{ name: 'Other, repeat or not checked', values: range.map((h) => { const c = callCounts(hours.get(h) || []); return c.total - c.answered - c.not_reachable; }) }]) },
        { key: 'days', title: 'Calls by day', type: 'columns', labels: perDay.slice(-31).map(([day]) => dayText(day).replace(/ \d{4}$/, '')), series: [{ name: 'Calls', values: perDay.slice(-31).map(([, rs]) => sum(rs, 'n')) }], note: perDay.length > 31 ? 'The last 31 days with calls.' : '', d: perDay.slice(-31).map(([day]) => ({ list: 'calls', range: 'custom', from: day, to: day })) },
        { key: 'heat', title: 'Each employee by hour', note: 'Number of calls. The 20 employees with the most calls.', type: 'heat', labels: range.map(hourText), rows: people1.slice(0, 20).map((p) => ({ name: p.name, values: range.map((h) => sum(p.rs.filter((r) => r.hour === h), 'n')), d: { list: 'calls', employee: p.key } })) }
      ],
      tables: [
        { key: 'employees', title: 'Employees', columns: [C.text('name', 'Employee'), C.text('branch', 'Branch'), C.n('days', 'Days with calls'), ...cols], rows: people1.map(({ rs, ...r }) => ({ ...r, _d: { list: 'calls', employee: r.key } })) },
        { key: 'branches', title: 'Branches', columns: [C.text('name', 'Branch'), ...cols], rows: [...groupBy(rows, (r) => r.branchId || 'x~')].map(([key, rs]) => line(rs, { key, name: rs[0].branch })).sort((a, b) => b.total - a.total).map((r) => (r.key === 'x~' ? r : drill('calls', 'branch')(r))) },
        { key: 'daily', title: 'Employee by day', columns: [C.day('day', 'Day'), C.text('name', 'Employee'), C.text('branch', 'Branch'), ...cols], rows: daily },
        { key: 'hours', title: 'Hour by hour', columns: [C.text('name', 'Hour'), ...cols], rows: range.map((h) => line(hours.get(h) || [], { key: String(h), name: `${hourText(h)} to ${hourText((h + 1) % 24)}` })) }
      ],
      lists: [{ list: 'calls', title: 'Call recordings' }]
    };
  }

  // ---- trainers ----
  const joinedOf = (demos) => demos.flatMap((x) => x.joined);
  async function trainerSection(f) {
    const [demos0, tests0, st, trainers] = await Promise.all([demosIn(f), testsIn(f), students(), trainersMap()]);
    const demos = demos0.filter(keep(f, USE.demos));
    const mine = st.list.filter(keep(f, USE.students));
    const ids = new Set(mine.map((s) => s.id));
    const tests = tests0.filter((x) => ids.has(x.s.id));
    const zero = { demos: 0, conducted: 0, joined: 0, students: 0, testers: 0, tests: 0, scoreSum: 0, certified: 0, placed: 0 };
    const by = tally(zero);
    const rowOf = (t) => by.row(t.key, t.name, { branch: t.branch, branchId: t.branchId });
    if (!f.employee && !f.college) trainers.all.filter((t) => t.listed && (!f.branch || t.branchId === f.branch) && (!f.trainer || t.key === f.trainer)).forEach(rowOf);
    for (const x of demos) { const r = rowOf(x.trainer); r.demos += 1; if (x.state === 'Conducted') r.conducted += 1; r.joined += x.joined.length; }
    for (const s of mine) { if (s.trainer.key === 'none') continue; const r = rowOf(s.trainer); r.students += 1; if (s.exam === 'cleared') r.certified += 1; if (s.placed) r.placed += 1; }
    for (const x of tests) { if (x.s.trainer.key === 'none') continue; const r = rowOf(x.s.trainer); r.testers += 1; r.tests += x.n; r.scoreSum += x.pct; }
    const finish = (r) => ({ ...r, conversion: pct(r.joined, r.conducted), score: r.tests ? Math.round((r.scoreSum / r.tests) * 10) / 10 : null });
    const rows = by.rows().map(finish).sort((a, b) => b.joined - a.joined || b.conducted - a.conducted || b.students - a.students);
    const byBranch = tally({ ...zero, trainers: 0 });
    for (const r of by.rows()) { if (r.key === 'none') continue; const b = byBranch.row(r.branchId || 'x~', r.branch || 'Branch not set'); b.trainers += 1; Object.keys(zero).forEach((k) => { b[k] += r[k]; }); }
    const conducted = demos.filter((x) => x.state === 'Conducted');
    const joined = joinedOf(demos).length;
    const cols = [C.n('demos', 'Demos booked'), C.n('conducted', 'Demos conducted'), C.n('joined', 'Joined after demo'), C.pct('conversion', 'Demo to admission'), C.n('students', 'Students now'), C.n('tests', 'Tests taken'), C.pct('score', 'Average score'), C.n('certified', 'Certified'), C.n('placed', 'Placed')];
    return {
      unused: unused(f, ['branch', 'employee', 'trainer', 'college']).concat(f.college ? ['College (used for students and tests, not demos)'] : []),
      notes: ['A student joined through a demo when the same mobile number was admitted on or after the demo day. The last demo before joining gets the credit.', 'Students, certified and placed are each trainer\'s totals as of today. Demos and tests follow the chosen dates.'],
      kpis: [
        { key: 'demos', label: 'Demos booked', value: demos.length, f: 'num', d: { list: 'demos' } },
        { key: 'conducted', label: 'Demos conducted', value: conducted.length, f: 'num', note: 'Candidates who attended', d: { list: 'demos', state: 'Conducted' } },
        { key: 'joined', label: 'Students joined through demos', value: joined, f: 'num', d: { list: 'demos', state: 'joined' } },
        { key: 'conversion', label: 'Demo to admission', value: pct(joined, conducted.length), f: 'pct', note: 'Joined ÷ conducted' },
        { key: 'tests', label: 'Tests taken by students', value: sum(tests, 'n'), f: 'num', note: `${tests.length.toLocaleString('en-IN')} students`, d: { list: 'tests' } }
      ],
      charts: [
        { key: 'compare', title: 'Demos conducted and students joined', note: 'The 8 trainers with the most demos.', type: 'pairs', series: ['Demos conducted', 'Joined'], rows: top(rows.filter((r) => r.key !== 'none'), 'conducted', 8).map((r) => ({ name: r.name, values: [r.conducted, r.joined], d: { list: 'demos', trainer: r.key } })) },
        { key: 'tests', title: 'Tests taken by each trainer\'s students', type: 'bars', rows: top(rows, 'tests', 8).map((r) => ({ name: r.name, value: r.tests, d: { list: 'tests', trainer: r.key } })) }
      ],
      tables: [
        { key: 'trainers', title: 'Trainers', columns: [C.text('name', 'Trainer'), C.text('branch', 'Branch'), ...cols], rows: rows.map(drill('demos', 'trainer')) },
        { key: 'branches', title: 'Branches', note: 'By the trainer\'s own branch.', columns: [C.text('name', 'Branch'), C.n('trainers', 'Trainers'), ...cols], rows: byBranch.rows().map(finish).sort((a, b) => b.conducted - a.conducted || b.students - a.students) }
      ]
    };
  }

  // ---- CCCP ----
  const peopleIn = (rows) => new Set(rows.map((r) => r.pid)).size;
  async function examPart(f) {
    const x = await cccp();
    const exams = x.exams.filter((e) => entryIn(f, e)).filter(keep(f, USE.exams));
    const placements = x.placements.filter((e) => entryIn(f, e)).filter(keep(f, USE.placements));
    const interviews = x.interviews.filter((e) => entryIn(f, e)).filter(keep(f, USE.placements));
    return { all: x, exams, cleared: exams.filter((e) => e.state === 'cleared'), placements, interviews };
  }
  const partnerMou = (x, type, today) => ({
    id: String(x._id), type, name: text(x.name), city: text(x.city), signed: mouSigned(x), start: text(x.mouStart), end: text(x.mouEnd), details: text(x.mouDetails),
    status: !mouSigned(x) ? (/draft/i.test(x.mouStatus || '') ? 'Draft' : 'Not signed') : x.mouEnd && x.mouEnd < today ? 'Expired' : 'Active',
    key: type === 'college' ? compact(x.name) : companyKey(x.name)
  });
  async function mouRows(f) {
    const { colleges, companies } = await partners();
    const today = d.todayStr();
    return [...colleges.map((c) => partnerMou(c, 'college', today)), ...companies.map((c) => partnerMou(c, 'company', today))]
      .filter((m) => (!f.college && !f.company) || (m.type === 'college' ? m.key === f.college : m.key === f.company));
  }
  async function partnerTables(f, { exams, placements, interviews }) {
    const { colleges, companies, openings } = await partners();
    const st = (await students()).list.filter(keep(f, USE.students));
    const col = tally({ students: 0, booked: 0, cleared: 0, placed: 0, partner: 'No', mou: '' });
    const colRow = (c) => col.row(c.key, c.name);
    if (!f.branch && !f.employee && !f.trainer) colleges.filter((c) => !f.college || compact(c.name) === f.college).forEach((c) => Object.assign(colRow({ key: compact(c.name), name: text(c.name) }), { partner: 'Yes', city: text(c.city) }));
    const isPartner = new Set(colleges.map((c) => compact(c.name)));
    st.forEach((s) => { if (s.college) colRow(s.college).students += 1; });
    exams.forEach((e) => { if (e.college) { const r = colRow(e.college); r.booked += 1; if (e.state === 'cleared') r.cleared += 1; } });
    placements.forEach((e) => { if (e.college) colRow(e.college).placed += 1; });
    const com = tally({ interviews: 0, placed: 0, joined: 0, openings: 0, partner: 'No', stage: '', hiring: '' });
    const comRow = (c) => com.row(c.key, c.name);
    if (!f.branch && !f.employee && !f.trainer && !f.college) {
      companies.filter((c) => !f.company || companyKey(c.name) === f.company).forEach((c) => Object.assign(comRow({ key: companyKey(c.name), name: text(c.name) }), { partner: 'Yes', stage: text(c.stage), hiring: text(c.hiring), openings: num(c.activeVacancies) ? 1 : 0 }));
      openings.filter((o) => o.status === 'Open' && companyKey(o.company) && (!f.company || companyKey(o.company) === f.company)).forEach((o) => { comRow({ key: companyKey(o.company), name: text(o.company) }).openings += 1; });
    }
    interviews.forEach((e) => { if (e.company) comRow(e.company).interviews += 1; });
    placements.forEach((e) => { if (e.company) { const r = comRow(e.company); r.placed += 1; if (/^joined/i.test(e.joining)) r.joined += 1; } });
    return {
      colleges: col.rows().map((r) => ({ ...r, partner: isPartner.has(r.key) ? 'Yes' : 'No' })).sort((a, b) => b.placed - a.placed || b.cleared - a.cleared || b.students - a.students),
      companies: com.rows().sort((a, b) => b.placed - a.placed || b.interviews - a.interviews || b.openings - a.openings)
    };
  }
  async function cccpSection(f) {
    const part = await examPart(f);
    const { exams, cleared, placements, interviews, all } = part;
    const [tables, mous, { colleges, companies }] = await Promise.all([partnerTables(f, part), mouRows(f), partners()]);
    const undatedE = f.from ? all.exams.filter((e) => !e.day).filter(keep(f, USE.exams)).length : 0;
    const undatedP = f.from ? all.placements.filter((e) => !e.day).filter(keep(f, USE.placements)).length : 0;
    const byBranch = tally({ booked: 0, cleared: 0, notCleared: 0, interviews: 0, placed: 0 });
    const byExam = tally({ booked: 0, cleared: 0, notCleared: 0, awaiting: 0, upcoming: 0 });
    const byDay = new Map();
    for (const e of exams) {
      const b = branchRow(byBranch, e); const x = byExam.row(e.exam, e.exam);
      b.booked += 1; x.booked += 1;
      if (e.state === 'cleared') { b.cleared += 1; x.cleared += 1; }
      if (e.state === 'not_cleared') { b.notCleared += 1; x.notCleared += 1; }
      if (e.state === 'awaiting') x.awaiting += 1;
      if (e.state === 'booked') x.upcoming += 1;
      const k = e.monthOnly ? e.day.slice(0, 7) : e.day || 'none';
      const r = byDay.get(k) || { key: k, name: k === 'none' ? 'Date not entered' : e.monthOnly ? `${monthText(k)} (day not entered)` : dayText(k), booked: 0, cleared: 0 };
      r.booked += 1; if (e.state === 'cleared') r.cleared += 1; byDay.set(k, r);
    }
    interviews.forEach((e) => { branchRow(byBranch, e).interviews += 1; });
    placements.forEach((e) => { branchRow(byBranch, e).placed += 1; });
    const pass = (r) => ({ ...r, passPct: pct(r.cleared, r.cleared + r.notCleared) });
    const m12 = last12();
    const inMonths = (rows, use) => { const m = new Map(); rows.filter(keep(f, use)).forEach((e) => { const k = e.day.slice(0, 7); m.set(k, (m.get(k) || 0) + 1); }); return m12.map((x) => m.get(x) || 0); };
    const signed = mous.filter((m) => m.signed);
    const active = (r) => r.partner === 'Yes' && !/not hiring/i.test(r.hiring) && (r.stage !== 'Identified' || r.openings || r.interviews || r.placed);
    const opportunity = tables.companies.filter((r) => r.openings || r.interviews || r.placed);
    const placedPeople = peopleIn(placements);
    const interviewed = peopleIn(interviews);
    const written = exams.filter((e) => e.state === 'not_cleared').length;
    return {
      unused: unused(f, FILTERS).concat(f.exam ? ['Exam (used for exams, not placements)'] : [], f.company ? ['Company (used for placements, not exams)'] : []),
      notes: [
        'Exams and placements are joined from the student records and the CCCP team\'s own lists. A person in both is counted once.',
        undatedE ? `${undatedE.toLocaleString('en-IN')} exam records have no date, so they show only under All time.` : '',
        undatedP ? `${undatedP.toLocaleString('en-IN')} placements have no date, so they show only under All time.` : ''
      ].filter(Boolean),
      kpis: [
        { key: 'booked', label: 'Exams booked', value: exams.length, f: 'num', note: 'Includes exams already written', d: { list: 'exams' } },
        { key: 'cleared', label: 'Exams cleared', value: cleared.length, f: 'num', note: `${peopleIn(cleared).toLocaleString('en-IN')} students`, d: { list: 'exams', state: 'cleared' } },
        { key: 'pass', label: 'Pass percentage', value: pct(cleared.length, cleared.length + written), f: 'pct', note: 'Cleared ÷ results received' },
        { key: 'placed', label: 'Students placed', value: placedPeople, f: 'num', d: { list: 'placements' } },
        { key: 'conversion', label: 'Placement conversion', value: pct(placedPeople, interviewed), f: 'pct', note: `Placed ÷ ${interviewed.toLocaleString('en-IN')} students sent to interviews` },
        { key: 'companies', label: 'Companies connected', value: companies.length, f: 'num', note: `${tables.companies.filter(active).length} active, as of today`, d: { table: 'companies' } },
        { key: 'opportunity', label: 'Companies giving placements', value: opportunity.length, f: 'num', note: 'With an opening, interview or placement', d: { table: 'companies' } },
        { key: 'colleges', label: 'Colleges connected', value: colleges.length, f: 'num', d: { table: 'colleges' } },
        { key: 'mous', label: 'MOUs signed', value: signed.length, f: 'num', note: `${signed.filter((m) => m.status === 'Active').length} active, ${signed.filter((m) => m.status === 'Expired').length} expired`, d: { list: 'mous', state: 'signed' } }
      ],
      charts: [
        { key: 'exams', title: 'Exams booked and cleared by month', note: `${YEAR_NOTE} By exam date.`, type: 'group', labels: monthLabels(m12), series: [{ name: 'Booked', values: inMonths(all.exams, USE.exams) }, { name: 'Cleared', values: inMonths(all.exams.filter((e) => e.state === 'cleared'), USE.exams) }], d: m12.map((m) => ({ list: 'exams', range: 'custom', from: `${m}-01`, to: monthEnd(m) })) },
        { key: 'placements', title: 'Placements by month', note: YEAR_NOTE, type: 'columns', labels: monthLabels(m12), series: [{ name: 'Placements', values: inMonths(all.placements, USE.placements) }], d: m12.map((m) => ({ list: 'placements', range: 'custom', from: `${m}-01`, to: monthEnd(m) })) },
        { key: 'companies', title: 'Placements by company', type: 'bars', rows: top(tables.companies, 'placed', 12).map((r) => ({ name: r.name, value: r.placed, d: { list: 'placements', company: r.key } })) }
      ],
      tables: [
        { key: 'branches', title: 'Branches', columns: [C.text('name', 'Branch'), C.n('booked', 'Exams booked'), C.n('cleared', 'Cleared'), C.n('notCleared', 'Not cleared'), C.pct('passPct', 'Pass %'), C.n('interviews', 'Interviews'), C.n('placed', 'Placed')], rows: byBranch.rows().map(pass).sort((a, b) => b.cleared - a.cleared || b.placed - a.placed).map(drill('exams', 'branch')) },
        { key: 'exams', title: 'Exams', columns: [C.text('name', 'Exam'), C.n('booked', 'Booked'), C.n('cleared', 'Cleared'), C.n('notCleared', 'Not cleared'), C.n('awaiting', 'Result awaited'), C.n('upcoming', 'Yet to write'), C.pct('passPct', 'Pass %')], rows: byExam.rows().map(pass).sort((a, b) => b.booked - a.booked).map(drill('exams', 'exam')) },
        { key: 'dates', title: 'Exams by date', columns: [C.text('name', 'Date'), C.n('booked', 'Booked'), C.n('cleared', 'Cleared')], rows: [...byDay.values()].sort((a, b) => (a.key === 'none') - (b.key === 'none') || b.key.localeCompare(a.key)).map((r) => (r.key.length === 10 ? { ...r, _d: { list: 'exams', range: 'custom', from: r.key, to: r.key } } : r)) },
        { key: 'companies', title: 'Companies', columns: [C.text('name', 'Company'), C.text('partner', 'Partner list'), C.text('stage', 'Stage'), C.text('hiring', 'Hiring'), C.n('openings', 'Open jobs'), C.n('interviews', 'Interviews'), C.n('placed', 'Placed'), C.n('joined', 'Joined')], rows: tables.companies.map(drill('placements', 'company')) },
        { key: 'colleges', title: 'Colleges', note: 'Students are everyone on record from that college. Exams and placements follow the chosen dates.', columns: [C.text('name', 'College'), C.text('partner', 'Partner list'), C.n('students', 'Students'), C.n('booked', 'Exams booked'), C.n('cleared', 'Cleared'), C.n('placed', 'Placed')], rows: tables.colleges.map(drill('collegeStudents', 'college')) }
      ],
      lists: [{ list: 'exams', title: 'Student exam bookings and results' }, { list: 'placements', title: 'Student placements' }, { list: 'mous', title: 'MOUs' }]
    };
  }

  // ---- main overview ----
  const waiting = fact('waiting', async () => {
    const [approvals, escalations] = await Promise.all([Approval.countDocuments({ status: 'pending' }), Escalation.countDocuments({ status: { $nin: ['resolved', 'closed'] } })]);
    return { approvals, escalations };
  });
  async function overviewSection(f, pay) {
    const [{ leads, admissions }, inc, months, calls0, demos0, cc, payroll, mous, { colleges, companies }, trainerPart, { approvals, escalations }] = await Promise.all([
      leadPart(f), incomePart(f), monthly(f), callsIn(f), demosIn(f), examPart(f), pay ? payPart(f) : null, mouRows(f), partners(), trainerSection(f),
      waiting()
    ]);
    const calls = f.trainer || f.college ? [] : calls0.filter(keep(f, USE.calls));
    const demos = demos0.filter(keep(f, USE.demos));
    const totalLeads = sum(leads, 'n');
    const signed = mous.filter((m) => m.signed);
    const zero = { leads: 0, admissions: 0, income: 0, pending: 0, calls: 0, demos: 0, cleared: 0, placed: 0, ...(pay ? { payroll: 0 } : {}) };
    const byBranch = tally(zero);
    const byOwner = tally({ leads: 0, admissions: 0, income: 0, calls: 0, answered: 0 });
    leads.forEach((r) => { branchRow(byBranch, r).leads += r.n; ownerRow(byOwner, r.owner).leads += r.n; });
    admissions.forEach((s) => { branchRow(byBranch, s).admissions += 1; ownerRow(byOwner, s.owner).admissions += 1; });
    inc.receipts.forEach(({ s, r }) => { branchRow(byBranch, s).income += r.amount; ownerRow(byOwner, s.owner).income += r.amount; });
    inc.owing.forEach((s) => { branchRow(byBranch, s).pending += s.bal; });
    calls.forEach((r) => { if (r.branchId) branchRow(byBranch, r).calls += r.n; const o = ownerRow(byOwner, r.owner); o.calls += r.n; if (ANSWERED.includes(r.kind)) o.answered += r.n; });
    demos.forEach((x) => { branchRow(byBranch, x).demos += 1; });
    cc.cleared.forEach((e) => { branchRow(byBranch, e).cleared += 1; });
    cc.placements.forEach((e) => { branchRow(byBranch, e).placed += 1; });
    payroll?.rows.forEach((s) => { branchRow(byBranch, s).payroll += num(s.gross); });
    const branches = byBranch.rows().map((r) => ({ ...r, conversion: pct(r.admissions, r.leads) })).sort((a, b) => b.income - a.income || b.admissions - a.admissions || b.leads - a.leads);
    const owners = byOwner.rows().filter((r) => r.key !== 'none').map((r) => ({ ...r, conversion: pct(r.admissions, r.leads) })).sort((a, b) => b.admissions - a.admissions || b.income - a.income || b.calls - a.calls);
    const m12 = last12();
    const payBy = new Map();
    payroll?.all.forEach((s) => payBy.set(s.month, (payBy.get(s.month) || 0) + num(s.gross)));
    const hours = groupBy(calls, (r) => r.hour);
    const span = [...hours.keys()].filter((h) => h != null);
    const hr = span.length ? Array.from({ length: Math.max(18, ...span) - Math.min(9, ...span) + 1 }, (_, i) => Math.min(9, ...span) + i) : [];
    const monthRows = (rows, use) => { const m = new Map(); rows.filter(keep(f, use)).forEach((e) => { const k = e.day.slice(0, 7); m.set(k, (m.get(k) || 0) + 1); }); return m12.map((x) => m.get(x) || 0); };
    const today = d.todayStr();
    const overdue = inc.owing.filter((s) => s.due && s.due < today);

    // Plain statements about complete months, so a running month is never judged as if it were over
    const [prev, cur] = [m12[9], m12[10]].map((m) => ({ m, adm: months.admissions.get(m) || 0, inc: months.income.get(m) || 0, leads: months.leads.get(m) || 0, pay: payBy.get(m) || 0 }));
    const change = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
    const moved = (label, a, b, fmt) => { const c = change(a, b); return c == null ? '' : `${label} in ${monthText(cur.m)} were ${fmt(a)}, ${c === 0 ? 'the same as' : `${Math.abs(c)}% ${c > 0 ? 'up on' : 'down on'}`} ${monthText(prev.m)} (${fmt(b)}).`; };
    const n = (v) => Math.round(v).toLocaleString('en-IN');
    const best = m12.slice(0, 11).map((m) => [m, months.admissions.get(m) || 0]).sort((a, b) => b[1] - a[1])[0];
    const quiet = branches.filter((b) => isFilterKey(b.key) && b.leads >= 10 && !b.admissions);
    const trends = [
      moved('Admissions', cur.adm, prev.adm, n),
      moved('Fee receipts', cur.inc, prev.inc, (v) => `₹${n(v)}`),
      cur.pay && cur.inc ? `Payroll in ${monthText(cur.m)} was ${pct(cur.pay, cur.inc)}% of the income received that month.` : '',
      best?.[1] ? `The best complete month for admissions in the last year was ${monthText(best[0])}, with ${n(best[1])}.` : '',
      branches[0]?.income ? `${branches[0].name} brought in the most income in this period: ₹${n(branches[0].income)}, ${pct(branches[0].income, inc.income)}% of the total.` : '',
      quiet.length ? `${quiet.length} branch${quiet.length > 1 ? 'es have' : ' has'} 10 or more leads and no admission in this period: ${quiet.slice(0, 4).map((b) => b.name).join(', ')}${quiet.length > 4 ? ` and ${quiet.length - 4} more` : ''}.` : ''
    ].filter(Boolean);

    return {
      unused: [],
      notes: [
        FILTERS.some((k) => f[k]) ? 'Each figure uses the filters that fit it. Open a section to see which ones it cannot use. "–" means the figure does not exist for this filter.' : '',
        'Pending fees, companies, colleges and MOUs are as of today. Everything else follows the chosen dates.'
      ].filter(Boolean),
      kpis: [
        { key: 'leads', label: 'Total leads', value: f.trainer ? null : totalLeads, f: 'num', go: 'leads' },
        { key: 'admissions', label: 'Total admissions', value: admissions.length, f: 'num', note: f.trainer ? '' : `${pct(admissions.length, totalLeads) ?? 0}% of leads`, go: 'leads' },
        { key: 'income', label: 'Total revenue', value: inc.income, f: 'inr', note: 'Payments received', go: 'income' },
        { key: 'pending', label: 'Pending fees', value: inc.pending, f: 'inr', note: `${n(inc.owing.length)} students`, go: 'income' },
        pay ? { key: 'payroll', label: 'Total payroll', value: f.trainer || f.college ? null : payroll.total, f: 'inr', note: payroll.rows.length ? 'Gross salary' : 'No payslips for this period yet', go: 'payroll' } : null,
        { key: 'calls', label: 'Employee calls', value: f.trainer || f.college ? null : sum(calls, 'n'), f: 'num', go: 'calls' },
        { key: 'demos', label: 'Total demos', value: demos.length, f: 'num', note: `${n(demos.filter((x) => x.state === 'Conducted').length)} conducted`, go: 'trainers' },
        { key: 'booked', label: 'Exams booked', value: cc.exams.length, f: 'num', go: 'cccp' },
        { key: 'cleared', label: 'Exams cleared', value: cc.cleared.length, f: 'num', go: 'cccp' },
        { key: 'placed', label: 'Placements', value: peopleIn(cc.placements), f: 'num', go: 'cccp' },
        { key: 'companies', label: 'Companies', value: companies.length, f: 'num', go: 'cccp' },
        { key: 'colleges', label: 'Colleges', value: colleges.length, f: 'num', go: 'cccp' },
        { key: 'mous', label: 'MOUs signed', value: signed.length, f: 'num', note: `${signed.filter((m) => m.status === 'Active').length} active`, go: 'cccp' }
      ].filter(Boolean),
      attention: [
        escalations ? { text: `${n(escalations)} open escalation${escalations > 1 ? 's' : ''}`, note: 'With the Operational Head' } : null,
        approvals ? { text: `${n(approvals)} approval${approvals > 1 ? 's' : ''} waiting`, note: 'With the Operational Head' } : null,
        overdue.length ? { text: `₹${n(sum(overdue, 'bal'))} in overdue fees`, note: `${n(overdue.length)} students`, d: { list: 'fees', state: 'overdue' } } : null,
        signed.some((m) => m.status === 'Expired') ? { text: `${signed.filter((m) => m.status === 'Expired').length} MOU expired`, note: 'Renew or update the dates', d: { list: 'mous', state: 'Expired' } } : null,
        signed.some((m) => m.end && m.end >= today && m.end <= addDays(today, 60)) ? { text: `${signed.filter((m) => m.end && m.end >= today && m.end <= addDays(today, 60)).length} MOU ending within 60 days`, note: 'See the dates', d: { list: 'mous', state: 'ending' } } : null
      ].filter(Boolean),
      trends,
      charts: [
        { key: 'top', title: 'Top branches by revenue', type: 'bars', f: 'inr', rows: top(branches, 'income', 5).map((b) => ({ name: b.name, value: b.income, d: drill('receipts', 'branch')(b)._d })) },
        { key: 'growth', title: 'Monthly admission growth', note: YEAR_NOTE, type: 'columns', labels: monthLabels(m12), series: [{ name: 'Admissions', values: m12.map((m) => months.admissions.get(m) || 0) }], d: m12.map((m) => ({ list: 'admissions', range: 'custom', from: `${m}-01`, to: monthEnd(m) })) },
        pay ? { key: 'money', title: 'Revenue and payroll', note: YEAR_NOTE, type: 'group', f: 'inr', labels: monthLabels(m12), series: [{ name: 'Revenue', values: m12.map((m) => months.income.get(m) || 0) }, { name: 'Payroll', values: m12.map((m) => payBy.get(m) || 0) }] } : { key: 'money', title: 'Revenue by month', note: YEAR_NOTE, type: 'columns', f: 'inr', labels: monthLabels(m12), series: [{ name: 'Revenue', values: m12.map((m) => months.income.get(m) || 0) }] },
        { key: 'hours', title: 'Calls by hour of the day', type: 'columns', labels: hr.map(hourText), series: [{ name: 'Calls', values: hr.map((h) => sum(hours.get(h) || [], 'n')) }] },
        { key: 'exams', title: 'Exams booked and cleared', note: YEAR_NOTE, type: 'group', labels: monthLabels(m12), series: [{ name: 'Booked', values: monthRows(cc.all.exams, USE.exams) }, { name: 'Cleared', values: monthRows(cc.all.exams.filter((e) => e.state === 'cleared'), USE.exams) }], d: m12.map((m) => ({ list: 'exams', range: 'custom', from: `${m}-01`, to: monthEnd(m) })) },
        { key: 'placements', title: 'Placements by month', note: YEAR_NOTE, type: 'columns', labels: monthLabels(m12), series: [{ name: 'Placements', values: monthRows(cc.all.placements, USE.placements) }], d: m12.map((m) => ({ list: 'placements', range: 'custom', from: `${m}-01`, to: monthEnd(m) })) },
        { key: 'partners', title: 'Company and college partnerships', note: 'As of today.', type: 'bars', rows: [{ name: 'Companies', value: companies.length }, { name: 'Companies with a signed MOU', value: signed.filter((m) => m.type === 'company').length, d: { list: 'mous', state: 'signed' } }, { name: 'Colleges', value: colleges.length }, { name: 'Colleges with a signed MOU', value: signed.filter((m) => m.type === 'college').length, d: { list: 'mous', state: 'signed' } }] }
      ],
      tables: [
        { key: 'branches', title: 'Branch performance', columns: [C.text('name', 'Branch'), C.n('leads', 'Leads'), C.n('admissions', 'Admissions'), C.pct('conversion', 'Conversion'), C.inr('income', 'Revenue'), C.inr('pending', 'Pending fees'), ...(pay ? [C.inr('payroll', 'Payroll')] : []), C.n('calls', 'Calls'), C.n('demos', 'Demos'), C.n('cleared', 'Exams cleared'), C.n('placed', 'Placed')], rows: branches.map(drill('admissions', 'branch')) },
        { key: 'employees', title: 'Employee comparison', columns: [C.text('name', 'Employee'), C.text('branch', 'Branch'), C.n('leads', 'Leads'), C.n('admissions', 'Admissions'), C.pct('conversion', 'Conversion'), C.inr('income', 'Revenue'), C.n('calls', 'Calls'), C.n('answered', 'Answered')], rows: owners.map(drill('admissions', 'employee')) },
        { ...trainerPart.tables[0], title: 'Trainer comparison' }
      ]
    };
  }

  const BUILD = { overview: overviewSection, leads: leadSection, income: incomeSection, payroll: payrollSection, calls: callSection, trainers: trainerSection, cccp: cccpSection };
  async function section(name, f, pay) {
    if (!SECTIONS.includes(name)) throw bad('Unknown section', 404);
    if (name === 'payroll' && !pay) throw bad('Salary details are for Founders and Admin only.', 403);
    const body = await BUILD[name](f, pay);
    return { section: name, range: { key: f.key, from: f.from, to: f.to, label: f.label }, notes: [], ...body };
  }

  // A long report ("Employee by day" over a year) is sent to the screen up to this many rows; its Excel file has all
  const SCREEN_ROWS = 500;
  const forScreen = (body) => ({ ...body, tables: body.tables.map((t) => (t.rows.length > SCREEN_ROWS ? { ...t, rows: t.rows.slice(0, SCREEN_ROWS), more: t.rows.length } : t)) });

  // ==== the records behind a figure =================================================
  const sorted = (rows, k = 'day') => [...rows].sort((a, b) => String(b[k] || '').localeCompare(String(a[k] || '')));
  const LISTS = {
    async admissions(f) {
      const { admissions } = await leadPart(f);
      return { title: 'Admissions', columns: [C.day('day', 'Admitted on'), C.text('sid', 'Student ID'), C.text('name', 'Student'), C.text('phone', 'Mobile'), C.text('course', 'Course'), C.text('branch', 'Branch'), C.text('employee', 'Admitted by'), C.inr('fee', 'Course fee'), C.inr('paid', 'Paid'), C.inr('bal', 'Pending')], rows: sorted(admissions.map((s) => ({ ...s, day: s.admitted, employee: s.owner.name }))) };
    },
    async admissionFees(f) {
      const { admissions } = await leadPart(f);
      return { title: 'Fee collection for each admission', note: 'Received is the total of the payment receipts.', columns: [C.day('day', 'Admitted on'), C.text('sid', 'Student ID'), C.text('name', 'Student'), C.text('course', 'Course'), C.text('branch', 'Branch'), C.text('employee', 'Admitted by'), C.inr('fee', 'Course fee'), C.inr('received', 'Received'), C.n('count', 'Receipts'), C.inr('bal', 'Pending'), C.text('feeState', 'Status')], rows: sorted(admissions.map((s) => ({ ...s, day: s.admitted, employee: s.owner.name, received: sum(s.receipts, 'amount'), count: s.receipts.length }))) };
    },
    async fees(f, q) {
      const today = d.todayStr();
      const pick = { owing: (s) => s.bal > 0, overdue: (s) => s.bal > 0 && s.due && s.due < today }[q.state] || (q.state ? (s) => s.feeState === q.state : () => true);
      const { mine } = await incomePart(f);
      return { title: q.state === 'overdue' ? 'Overdue fees' : q.state === 'owing' ? 'Students with pending fees' : q.state || 'Student fees', note: 'As of today. The date filter does not change pending fees.', columns: [C.text('sid', 'Student ID'), C.text('name', 'Student'), C.text('phone', 'Mobile'), C.text('course', 'Course'), C.text('branch', 'Branch'), C.text('employee', 'Admitted by'), C.inr('fee', 'Course fee'), C.inr('paid', 'Paid'), C.inr('bal', 'Pending'), C.day('due', 'Due date'), C.text('feeState', 'Status')], rows: mine.filter(pick).map((s) => ({ ...s, employee: s.owner.name })).sort((a, b) => b.bal - a.bal) };
    },
    async receipts(f) {
      const { receipts } = await incomePart(f);
      return { title: 'Payment receipts', columns: [C.day('day', 'Date'), C.text('no', 'Receipt'), C.text('name', 'Student'), C.text('sid', 'Student ID'), C.text('branch', 'Branch'), C.text('employee', 'Admitted by'), C.inr('amount', 'Amount'), C.text('mode', 'Paid by'), C.text('ref', 'Transaction ID'), C.text('label', 'For'), C.text('by', 'Entered by')], rows: sorted(receipts.map(({ s, r }) => ({ ...r, name: s.name, sid: s.sid, branch: s.branch, employee: s.owner.name }))) };
    },
    async payslips(f, q) {
      const { rows } = await payPart(f);
      const label = { draft: 'Draft', submitted: 'Submitted', approved: 'Approved, not paid', paid: 'Paid' };
      return { title: 'Payslips', columns: [C.text('monthName', 'Month'), C.text('name', 'Employee'), C.text('post', 'Role'), C.text('branch', 'Branch'), C.inr('gross', 'Gross'), C.inr('totalDeductions', 'Deductions'), C.inr('net', 'Net'), C.text('state', 'Status'), C.day('paidOn', 'Paid on')], rows: sorted(rows.filter((s) => (q.state === 'paid' ? s.status === 'paid' : q.state === 'pending' ? s.status !== 'paid' : true)), 'month').map((s) => ({ ...s, monthName: monthText(s.month), name: s.employeeName || s.email, post: s.designation || s.role, state: label[s.status] || s.status })) };
    },
    async demos(f, q) {
      const rows = (await demosIn(f)).filter(keep(f, USE.demos)).filter((x) => (!q.state ? true : q.state === 'joined' ? x.joined.length : x.state === q.state));
      return { title: q.state === 'joined' ? 'Students who joined after a demo' : 'Demos', columns: [C.day('day', 'Demo date'), C.text('slot', 'Time'), C.text('name', 'Candidate'), C.text('phone', 'Mobile'), C.text('course', 'Course'), C.text('trainerName', 'Trainer'), C.text('employee', 'Booked by'), C.text('branch', 'Branch'), C.text('state', 'Status'), C.text('joinedAs', 'Joined as')], rows: sorted(rows.map((x) => ({ ...x, trainerName: x.trainer.name, employee: x.owner.name, joinedAs: x.joined.map((s) => `${s.sid} on ${dayText(s.admitted)}`).join(', '), joined: undefined }))) };
    },
    async tests(f) {
      const ids = new Set((await students()).list.filter(keep(f, USE.students)).map((s) => s.id));
      const rows = (await testsIn(f)).filter((x) => ids.has(x.s.id));
      return { title: 'Tests taken by students', columns: [C.text('sid', 'Student ID'), C.text('name', 'Student'), C.text('course', 'Course'), C.text('branch', 'Branch'), C.text('trainerName', 'Trainer'), C.n('n', 'Tests taken'), C.pct('score', 'Average score')], rows: rows.map((x) => ({ sid: x.s.sid, name: x.s.name, course: x.s.course, branch: x.s.branch, trainerName: x.s.trainer.name, n: x.n, score: Math.round((x.pct / x.n) * 10) / 10 })).sort((a, b) => b.n - a.n) };
    },
    async exams(f, q) {
      const { exams } = await examPart(f);
      return { title: q.state === 'cleared' ? 'Exams cleared' : 'Exam bookings and results', columns: [C.day('day', 'Exam date'), C.text('name', 'Student'), C.text('sid', 'Student ID'), C.text('exam', 'Exam'), C.text('branch', 'Branch'), C.text('collegeName', 'College'), C.text('trainerName', 'Trainer'), C.text('result', 'Result'), C.pct('score', 'Score')], rows: sorted(exams.filter((e) => !q.state || e.state === q.state).map((e) => ({ ...e, collegeName: e.college?.name || '', trainerName: e.trainer && e.trainer.key !== 'none' ? e.trainer.name : '', result: EXAM_LABEL[e.state] }))) };
    },
    async placements(f) {
      const { placements } = await examPart(f);
      return { title: 'Placements', columns: [C.day('day', 'Date'), C.text('name', 'Student'), C.text('sid', 'Student ID'), C.text('companyName', 'Company'), C.text('branch', 'Branch'), C.text('collegeName', 'College'), C.text('course', 'Course'), C.text('joining', 'Status'), C.text('by', 'Placed by')], rows: sorted(placements.map((e) => ({ ...e, companyName: e.company?.name || 'Not entered', collegeName: e.college?.name || '' }))) };
    },
    async collegeStudents(f) {
      const x = await cccp();
      const exam = new Map(); x.exams.forEach((e) => exam.set(e.pid, [...(exam.get(e.pid) || []), `${e.exam} ${EXAM_LABEL[e.state].toLowerCase()}`]));
      const placed = new Map(); x.placements.forEach((e) => placed.set(e.pid, e.company?.name || 'Yes'));
      return { title: 'Students from this college', note: 'Everyone on record, whatever dates are chosen.', columns: [C.text('sid', 'Student ID'), C.text('name', 'Student'), C.text('collegeName', 'College'), C.text('course', 'Course'), C.text('branch', 'Branch'), C.day('day', 'Admitted on'), C.text('exam', 'Exams'), C.text('placed', 'Placed at')], rows: sorted((await students()).list.filter((s) => s.college).filter(keep(f, USE.students)).map((s) => ({ sid: s.sid, name: s.name, collegeName: s.college.name, course: s.course, branch: s.branch, day: s.admitted, exam: (exam.get(`s:${s.id}`) || []).join(', '), placed: placed.get(`s:${s.id}`) || '' }))) };
    },
    async mous(f, q) {
      const today = d.todayStr();
      const rows = (await mouRows(f)).filter((m) => (q.state === 'signed' ? m.signed : q.state === 'ending' ? m.signed && m.end && m.end >= today && m.end <= addDays(today, 60) : q.state ? m.status === q.state : true));
      const order = { Active: 0, Expired: 1, Draft: 2, 'Not signed': 3 };
      return { title: 'MOUs', note: 'As of today. A signed MOU without an end date counts as active.', edit: 'mou', columns: [C.text('name', 'Partner'), C.text('kind', 'Type'), C.text('city', 'City'), C.text('status', 'Status'), C.day('start', 'Starts'), C.day('end', 'Ends'), C.text('details', 'Details')], rows: rows.map((m) => ({ ...m, kind: m.type === 'college' ? 'College' : 'Company' })).sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)) };
    }
  };
  const searchRows = (rows, columns, q) => {
    const words = text(q).toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return rows;
    return rows.filter((r) => { const all = `${columns.map((c) => r[c.k] ?? '').join(' ')} ${r.email || ''}`.toLowerCase(); return words.every((w) => all.includes(w)); });
  };
  const onlyColumns = (rows, columns, more = []) => rows.map((r) => Object.fromEntries([...columns.map((c) => c.k), ...more].map((k) => [k, r[k] ?? null])));

  // Enquiries and recordings stay in the database: only the page that is shown is read
  const DB_LISTS = {
    async leads(f, q, skip, limit) {
      const columns = [C.day('day', 'Added on'), C.text('name', 'Name'), C.text('phone', 'Mobile'), C.text('course', 'Course'), C.text('branch', 'Branch'), C.text('employee', 'Employee'), C.text('source', 'Source'), C.text('stage', 'Stage'), C.day('follow', 'Follow-up'), C.text('note', 'Follow-up note')];
      const today = d.todayStr();
      const and = [createdIn(f)];
      const wanted = { open: (r) => !CLOSED.includes(r.stage), overdue: (r) => r.follow === 'overdue', today: (r) => r.follow === 'today', upcoming: (r) => r.follow === 'upcoming', none: (r) => r.follow === 'none' }[q.state];
      if (wanted) { and.push({ stage: { $nin: CLOSED } }); if (q.state !== 'open') and.push({ $expr: { $eq: [followExpr(today), q.state] } }); }
      if (f.branch || f.employee || f.college) {
        // Which spellings of branch and HR name make up this branch / person (worked out from the same counts)
        const combos = new Map();
        (await leadsIn(f)).filter(keep(f, USE.leads)).forEach(({ raw }) => combos.set(JSON.stringify(raw), { branch: raw.branch ?? null, counselorAssigned: raw.counselorAssigned ?? null, allocatedTo: raw.allocatedTo ?? null, ...(f.college ? { sourceName: raw.src } : {}) }));
        if (!combos.size) return { title: 'Leads', columns, rows: [], total: 0 };
        and.push({ $or: [...combos.values()] });
      }
      const words = text(q.q).slice(0, 80);
      if (words) { const rx = { $regex: d.escapeRegex(words), $options: 'i' }; and.push({ $or: ['fullName', 'phone', 'course', 'branch', 'counselorAssigned', 'sourceName'].map((k) => ({ [k]: rx })) }); }
      const query = { $and: and };
      const [rows, total, who] = await Promise.all([
        StudentLead.find(query).select('fullName phone course branch counselorAssigned allocatedTo sourceName stage followUpDate followUpNote createdAt').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        StudentLead.countDocuments(query), people()
      ]);
      return { title: q.state && FOLLOW[q.state] ? `Pending leads: ${FOLLOW[q.state].toLowerCase()}` : q.state === 'open' ? 'Pending leads' : 'Leads', columns, total, rows: rows.map((r) => { const o = who.ownerOf([r.counselorAssigned, r.allocatedTo], r.branch); return { day: dayOf(r.createdAt), name: r.fullName, phone: r.phone, course: r.course, branch: o.branch || r.branch, employee: o.name, source: r.sourceName, stage: LEAD_STAGE[r.stage] || r.stage, follow: text(r.followUpDate).slice(0, 10), note: text(r.followUpNote).slice(0, 160) }; }) };
    },
    async calls(f, q, skip, limit) {
      const columns = [C.day('day', 'Uploaded on'), C.text('time', 'Call time'), C.text('employee', 'Employee'), C.text('name', 'Candidate'), C.text('phone', 'Mobile'), C.text('result', 'Result'), C.n('seconds', 'Seconds'), C.n('score', 'AI score'), C.text('summary', 'AI summary')];
      const match = { ...createdIn(f) };
      if (f.branch || f.employee) {
        const names = [...new Set((await callsIn(f)).filter(keep(f, USE.calls)).map((r) => r.raw))];
        if (!names.length) return { title: 'Call recordings', columns, rows: [], total: 0 };
        match.counselorName = { $in: names.map((n) => new RegExp(`^\\s*${d.escapeRegex(n)}\\s*$`)) };
      }
      const state = q.state === 'answered' ? { kind: { $in: ANSWERED } } : Object.hasOwn(CALL_LABEL, q.state || '') ? { kind: q.state } : null;
      const words = text(q.q).slice(0, 80);
      const rx = words ? { $regex: d.escapeRegex(words), $options: 'i' } : null;
      const [r] = await CallRecording.aggregate([
        ...callBase(match), ...(state ? [{ $match: state }] : []),
        ...(rx ? [{ $lookup: { from: CallRecording.collection.name, localField: '_id', foreignField: '_id', pipeline: [{ $project: { leadName: 1, leadPhone: 1 } }], as: 'l' } }, { $match: { $or: [{ 'l.leadName': rx }, { 'l.leadPhone': rx }, { who: rx }] } }] : []),
        { $sort: { at: -1, _id: -1 } },
        { $facet: { rows: [{ $skip: skip }, { $limit: limit }, { $project: { kind: 1, day: 1 } }], count: [{ $count: 'n' }] } }
      ]).allowDiskUse(true);
      const [docs, who] = await Promise.all([CallRecording.find({ _id: { $in: r.rows.map((x) => x._id) } }).select('counselorName leadName leadPhone durationSeconds recordedAt ai.score ai.scored ai.summary storageKey audioUrl storageMissing').lean(), people()]);
      const byId = new Map(docs.map((x) => [String(x._id), x]));
      return {
        title: state ? `Calls: ${(q.state === 'answered' ? 'Answered' : CALL_LABEL[q.state]).toLowerCase()}` : 'Call recordings', columns, total: r.count[0]?.n || 0, keep: ['id', 'playable'],
        rows: r.rows.map(({ _id, kind, day }) => {
          const x = byId.get(String(_id)) || {};
          return { id: String(_id), playable: Boolean((x.storageKey || x.audioUrl) && !x.storageMissing), day, time: x.recordedAt ? new Date(x.recordedAt).toLocaleString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '', employee: who.ownerOf([x.counselorName], '').name, name: text(x.leadName), phone: text(x.leadPhone), result: CALL_LABEL[kind], seconds: num(x.durationSeconds), score: x.ai?.scored !== false && typeof x.ai?.score === 'number' ? x.ai.score : null, summary: text(x.ai?.summary).slice(0, 220) };
        })
      };
    }
  };
  async function list(kind, f, q, pay, skip, limit) {
    if (kind === 'payslips' && !pay) throw bad('Salary details are for Founders and Admin only.', 403);
    if (Object.hasOwn(DB_LISTS, kind)) { const out = await DB_LISTS[kind](f, q, skip, limit); return { ...out, rows: onlyColumns(out.rows, out.columns, out.keep) }; }
    if (!Object.hasOwn(LISTS, kind)) throw bad('Unknown list', 404);
    const out = await LISTS[kind](f, q);
    const rows = searchRows(out.rows, out.columns, q.q);
    // Money columns are added up over the whole list, not only the page
    const totals = Object.fromEntries(out.columns.filter((c) => c.f === 'inr').map((c) => [c.k, sum(rows, c.k)]));
    return { title: out.title, note: out.note, edit: out.edit && pay ? out.edit : undefined, columns: out.columns, totals, total: rows.length, rows: onlyColumns(rows.slice(skip, skip + limit), out.columns, out.edit ? ['id', 'type', 'signed'] : []) };
  }

  // ==== routes ======================================================================
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { fail(res, e); } };

  // Finished pages also go to the database, at most every few minutes each, for the next server start
  const savedAt = new Map();
  function remember(key, data) {
    if (Date.now() - (savedAt.get(key) || 0) < 5 * 60000) return;
    savedAt.set(key, Date.now());
    if (savedAt.size > 200) savedAt.delete(savedAt.keys().next().value);
    FoundersSnapshot.updateOne({ key }, { $set: { data, at: new Date() } }, { upsert: true }).catch((e) => console.warn('[founders-desk] snapshot', e.message));
  }
  // key: where the page's last finished figures are kept ('' = not kept, for filtered pages)
  async function page(key, make, { wait = false } = {}) {
    try {
      const { data, old, at } = await reading(make, { wait });
      const body = { ...data, generatedAt: new Date(at).toISOString() };
      if (!old && key) remember(key, body);
      return old ? { ...body, old: true } : body;
    } catch (e) {
      if (!(e instanceof NotReady)) throw e;
      const last = key ? await FoundersSnapshot.findOne({ key }).select('data').lean() : null;
      return last ? { ...last.data, old: true } : { preparing: true, old: true };
    }
  }
  const optionsPage = async () => {
    const [who, trainers, { colleges, companies }, x, st] = await Promise.all([people(), trainersMap(), partners(), cccp(), students()]);
    const byName = (a, b) => a.name.localeCompare(b.name);
    const uniq = (rows) => [...new Map(rows.filter((r) => r?.key).map((r) => [r.key, { key: r.key, name: r.name }])).values()].sort(byName);
    return {
      branches: who.branches.map((b) => ({ key: String(b._id), name: b.name })).sort(byName),
      employees: who.list.map((p) => ({ key: p.key, name: p.name, branch: p.branch })).sort(byName),
      trainers: trainers.all.filter((t) => t.listed).map((t) => ({ key: t.key, name: t.name, branch: t.branch })).sort(byName),
      colleges: uniq([...colleges.map((c) => ({ key: compact(c.name), name: text(c.name) })), ...st.list.map((s) => s.college)]),
      companies: uniq([...companies.map((c) => ({ key: companyKey(c.name), name: text(c.name) })), ...x.placements.map((e) => e.company), ...x.interviews.map((e) => e.company)]),
      exams: [...new Set(x.exams.map((e) => e.exam))].sort().map((e) => ({ key: e, name: e }))
    };
  };
  const sectionPage = (name, f, pay) => page(
    f.key !== 'custom' && !FILTERS.some((k) => f[k]) ? `${name}:${pay ? 1 : 0}:${f.key}:${f.from}:${f.to}` : '',
    async () => forScreen(await section(name, f, pay))
  );

  router.get('/founders-desk/options', wrap(async (_req, res) => { res.json(await page('options', optionsPage)); }));

  router.get('/founders-desk/section/:name', wrap(async (req, res) => {
    const pay = isTop(req.user);
    const { name } = req.params;
    if (!SECTIONS.includes(name)) throw bad('Unknown section', 404);
    if (name === 'payroll' && !pay) throw bad('Salary details are for Founders and Admin only.', 403);
    res.json(await sectionPage(name, readFilters(req.query), pay));
  }));

  // Lists and files use what is in memory too. Only right after a start they may have to wait for it.
  const ready = async (fn) => {
    try { return (await reading(fn)).data; } catch (e) { if (!(e instanceof NotReady)) throw e; }
    return (await reading(fn, { wait: true })).data;
  };

  router.get('/founders-desk/list/:kind', wrap(async (req, res) => {
    const limit = Math.min(LIST_LIMIT, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const at = Math.max(1, parseInt(req.query.page, 10) || 1);
    const f = readFilters(req.query);
    const out = await ready(() => list(req.params.kind, f, req.query, isTop(req.user), (at - 1) * limit, limit));
    res.json({ ...out, range: f.label, page: at, pages: Math.max(1, Math.ceil(out.total / limit)) });
  }));

  router.get('/founders-desk/export', wrap(async (req, res) => {
    const f = readFilters(req.query);
    const pay = isTop(req.user);
    const format = req.query.format === 'pdf' ? 'pdf' : 'xlsx';
    const max = format === 'pdf' ? 3000 : EXPORT_LIMIT;
    let out;
    if (req.query.list) out = await ready(() => list(String(req.query.list), f, req.query, pay, 0, max));
    else {
      const body = await ready(() => section(String(req.query.section || ''), f, pay));
      const t = body.tables.find((x) => x.key === req.query.table);
      if (!t) throw bad('Unknown report', 404);
      out = { ...t, total: t.rows.length };
    }
    const names = await ready(() => chosenNames(f));
    const rows = out.rows.slice(0, max).map((r) => Object.fromEntries(out.columns.map((c) => [c.k, c.f === 'day' ? dayText(r[c.k]) : r[c.k]])));
    const lines = [
      `Period: ${f.label}${names ? `   |   ${names}` : ''}`,
      ...(out.note ? [out.note] : []),
      `Made on ${new Date().toLocaleString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}   |   ${out.total > max ? `First ${max.toLocaleString('en-IN')} of ${out.total.toLocaleString('en-IN')} records. Choose a shorter period to get the rest.` : `${out.total.toLocaleString('en-IN')} records`}`
    ];
    const file = (format === 'pdf' ? toPdf : toXlsx)({ title: out.title, lines, columns: out.columns, rows });
    res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${`Founders Desk ${out.title}`.replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim()}.${format}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file);
  }));
  async function chosenNames(f) {
    if (!FILTERS.some((k) => f[k])) return '';
    const [who, trainers, x, st, p] = await Promise.all([people(), trainersMap(), cccp(), students(), partners()]);
    const find = {
      branch: (k) => who.branches.find((b) => String(b._id) === k)?.name, employee: (k) => who.list.find((e) => e.key === k)?.name || st.list.find((s) => s.owner.key === k)?.owner.name, trainer: (k) => trainers.all.find((t) => t.key === k)?.name,
      college: (k) => p.colleges.find((c) => compact(c.name) === k)?.name || st.list.find((s) => s.college?.key === k)?.college.name,
      company: (k) => p.companies.find((c) => companyKey(c.name) === k)?.name || x.placements.find((e) => e.company?.key === k)?.company.name, exam: (k) => k
    };
    return FILTERS.filter((k) => f[k]).map((k) => `${FILTER_LABEL[k]}: ${find[k](f[k]) || f[k]}`).join('   |   ');
  }

  // Colleges already had "MOU signed"; the dates and details are kept beside it, and companies have the same
  router.patch('/founders-desk/mou/:type/:id', wrap(async (req, res) => {
    if (!isTop(req.user)) throw bad('Only Founders and Admin can change an MOU here.', 403);
    const Model = { college: CollegePartner, company: CorporatePartner }[req.params.type];
    if (!Model || !mongoose.isValidObjectId(req.params.id)) throw bad('Partner not found', 404);
    const { status, start = '', end = '', details = '' } = req.body || {};
    if (!['Signed', 'Draft', 'Not Signed'].includes(status)) throw bad('Choose the MOU status');
    if ((start && !isDay(start)) || (end && !isDay(end))) throw bad('Enter the dates as day, month and year');
    if (start && end && end < start) throw bad('The end date is before the start date');
    const before = await Model.findById(req.params.id).select('stage').lean();
    if (!before) throw bad('Partner not found', 404);
    const set = { mouStatus: status, mouStart: start, mouEnd: end, mouDetails: text(details).slice(0, 600) };
    // A college moved back from "signed" must not stay at the "MOU Signed" stage
    if (before.stage === 'MOU Signed' && status !== 'Signed') set.stage = 'Student Data Collected';
    const row = await Model.findByIdAndUpdate(req.params.id, { $set: set }, { new: true, runValidators: true }).lean();
    d.clearCache();
    markStale(['partners', 'cccp']);
    await partners(); // the list the page reads next already holds this change
    res.json(partnerMou(row, req.params.type, d.todayStr()));
  }));

  // Count everything once after the server starts, so the first person to open the desk does not wait
  async function warmUp(tries = 0) {
    if (mongoose.connection.readyState !== 1) { if (tries < 60) setTimeout(() => warmUp(tries + 1), 2000).unref(); return; }
    const startedAt = Date.now();
    try {
      await page('options', optionsPage, { wait: true });
      for (const name of SECTIONS) await reading(() => section(name, readFilters({}), true), { wait: true });
      await sectionPage('overview', readFilters({}), true);
      console.log(`[founders-desk] ready in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
    } catch (e) {
      console.warn('[founders-desk] first count failed:', e.message);
      if (tries < 5) setTimeout(() => warmUp(tries + 1), 30000).unref();
    }
  }
  setTimeout(warmUp, 1500).unref();
}
