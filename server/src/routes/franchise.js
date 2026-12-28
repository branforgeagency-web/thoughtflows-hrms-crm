import mongoose from 'mongoose';
import User from '../models/User.js';
import Student from '../models/Student.js';
import Trainer from '../models/Trainer.js';
import Batch from '../models/Batch.js';
import StudentLead from '../models/StudentLead.js';
import CollegePartner from '../models/CollegePartner.js';
import CorporatePartner from '../models/CorporatePartner.js';
import { JobOpening, InterviewSchedule } from '../models/PlacementTracker.js';
import { runInFranchise } from '../utils/franchiseScope.js';

// ============================================================================
// FRANCHISE PARTNER — what a partner's login may open, and GET /franchise/home (own
// details and branch totals). Limits on the records themselves: utils/franchiseScope.js.
// Anything not listed here is refused, so a new route is closed to partners until added.
// ============================================================================

const any = (list) => new RegExp(`^/(${list.join('|')})(/|$)`);
const id = '[^/]+';

const ALWAYS_READ = any(['health', 'auth/(trainer-credentials|device-check|departments)', 'franchise', 'branches', 'departments', 'stats', 'notifications', 'staff/profile', 'staff/photo', 'staff-chat', 'events/feed', 'meetings', 'attendance/me', 'hr-portal/(me|requests|ijp|increment)', 'payroll/(me|my-payslips)', 'staff-desk', 'community-posts', 'batch-timings']);
const ALWAYS_WRITE = any(['auth', 'voice/solution', 'attendance/me', `notifications/(read-all|${id}/read)`, 'staff/profile', 'staff/photo', 'staff-chat', 'meetings', 'live/moderate', 'live/room', `student-portal/community/${id}/rsvp`, `staff-desk/leaves(/${id}/cancel)?$`, `payroll/my-payslips/${id}`]);

const READ = {
  hr: any(['batch-timings', 'calls/log', 'closures', 'demos', 'feedback/summary', 'fees/rates', 'hr', 'leadership/(approvals|escalations|team)', 'leads', 'recordings', 'scheduling/leave-covers', 'settings', 'student-portal', 'students', 'trainer/(heads|leader-leaves|live-class|settings|team-attendance)', 'training/national-calendar']),
  training: any(['batches', 'brandforge', 'codivia/students', 'demos', 'fees/rates', 'hr/staff-attendance', 'leadership/(approvals|escalations|team)', 'mock-interviews', 'question-bank', 'scheduling', 'student-portal/requests', 'student-portal/submissions', 'students', 'test-packages', 'test-series', 'trainer', 'trainer360', 'training']),
  cccp: any(['brandforge', `cccp/(billing|colleges|companies|followups|home|placements|students)`, 'cccp/tracker/(options|overview|students|openings|schedules|placed|certs)', 'fees/rates', 'leadership/(escalations|team)', 'student-portal', 'students', 'trainer/(leader-leaves|settings)'])
};
const WRITE = {
  hr: any(['calls/log', 'closures', 'demos', 'hr/toppers', 'hr/call-allocate', 'hr/daily-target/config/person', 'hr/payment-proof', 'hr/staff-leave', 'hr/students', 'hr/targets', 'leads', `leadership/approvals(/${id}/decision)?$`, `leadership/escalations(/${id}/status)?$`, `leadership/team/${id}/(long-break|shift)`, 'recordings', 'scheduling/leave-covers', 'trainer/staff-leave', `trainer/settings/${id}/leaves/${id}/decision`, 'student-portal/requests', `student-portal/${id}/documents`, 'students']),
  training: any(['batches', 'demos', 'students', 'mock-interviews', 'codivia/students', 'question-bank/share', `test-packages/${id}/assign`, `test-series/tests/${id}/allocate`, `test-series/${id}/tests/${id}/notify`,
    // taking classes: start / end / record / notes / attendance, doubts, tests, topic and one-to-one classes
    'trainer/(live-class|attendance|class-requests|doubts|assessments|utilization|topic-allocation/plans|topic-classes|academics|one-on-one|staff-leave)', `trainer/settings/${id}(/leaves.*)?$`, 'one-on-one', 'booking-links', 'scheduling',
    'trainer360/(syllabus-map|connect|revision|recovery|eod|requests|trainer-team|documents|learning/(certifications|goals))',
    'training/(bulk-allocation|syllabus|national-calendar|announcements|alerts)', 'training/materials$', `training/materials/${id}(/assign)?$`,
    'student-portal/(submissions|requests)', `leadership/team/${id}/(long-break|shift)`, 'brandforge/shares']),
  cccp: any(['cccp/(billing|colleges|companies|followups|placements)', 'cccp/students/lookup', 'cccp/tracker/(schedules|placed|certs|openings)', `leadership/escalations/${id}/status`, `students/${id}$`, 'brandforge/shares'])
};
// Branch Heads have some rights over the whole academy; a partner does not
const NEVER = [['*', /^\/recordings\/storage-check$/], ['POST', /^\/leads\/transfer\/fix-spellings$/]];
const SHARED = [[/^\/cccp\/colleges\/([^/]+)/, CollegePartner, 'college'], [/^\/cccp\/companies\/([^/]+)/, CorporatePartner, 'company'], [/^\/cccp\/tracker\/openings\/([^/]+)/, JobOpening, 'job opening']];

const AUDIENCE = { hr: 'hr', training: 'trainer', cccp: 'cccp' };

const OWN_ROWS = /^\/(events\/feed|community-posts|meetings\/colleagues|auth\/trainer-credentials)$/;
const TRAINER_BOARDS = /^\/trainer\/(hours-scorecard|performance-ranking|home-summary)$/;
const CTX_MS = 60000;

export function registerFranchiseRoutes(router, d) {
  const contexts = new Map(); // branch → { at, promise }

  // The partner's trainers and students, kept for a minute per branch
  function branchPeople(branch) {
    const hit = contexts.get(branch);
    if (hit && Date.now() - hit.at < CTX_MS) return hit.promise;
    const promise = (async () => {
      // The branch's name anywhere in the text, or its code / short names as a whole word ("GPM")
      const known = d.matchBranch(branch, await d.branchList());
      const words = [known?.code, String(known?.code || '').split('-')[1], ...(known?.aliases || [])].filter((w) => String(w || '').length > 2).map((w) => d.escapeRegex(w));
      const branchRx = new RegExp([d.escapeRegex(branch), ...(words.length ? [`(^|[^a-z0-9])(${words.join('|')})([^a-z0-9]|$)`] : [])].join('|'), 'i');
      const findTrainers = Trainer.find({ branchName: branchRx }).setOptions({ allTrainers: true }).select('trainerId').lean()
        .then((rows) => rows.map((t) => t.trainerId).filter(Boolean));
      const [trainerIds, partners, mine, taught] = await Promise.all([
        findTrainers,
        // Partners of this branch (they can take its classes)
        User.find({ role: /franchise/i, $or: [{ branch: branchRx }, { managedBranches: branchRx }] }).select('_id').lean(),
        d.branchStudentQuery(branch).then((q) => Student.find(q).select('studentId batchId batchName').lean()),
        findTrainers.then((ids) => Student.find({ trainerId: { $in: ids } }).select('studentId').lean())
      ]);
      const partnerIds = partners.map((x) => String(x._id));
      const pack = (rows) => { const m = new Map(rows.map((s) => [String(s._id), s])); return { studentIds: [...m.values()].map((s) => s._id), studentCodes: [...m.values()].map((s) => s.studentId).filter(Boolean) }; };
      // Every batch of the branch, and every batch its students sit in (also at another branch)
      const uniq = (f) => [...new Set(mine.map((s) => String(s[f] || '').trim()).filter(Boolean))];
      const names = uniq('batchName');
      const batches = await Batch.find({ $or: [
        { trainerId: { $in: [...trainerIds, ...partnerIds] } }, { branch: branchRx }, { batchName: { $in: names } },
        { _id: { $in: uniq('batchId').filter((x) => mongoose.isValidObjectId(x)) } }
      ] }).select('batchName').lean();
      const inClass = { batchIds: batches.map((b) => b._id), batchNames: [...new Set([...names, ...batches.map((b) => b.batchName)])] };
      return { branchRx, trainerIds, partnerIds, ...inClass, branchOnly: pack(mine), withTaught: pack([...mine, ...taught]) };
    })();
    contexts.set(branch, { at: Date.now(), promise });
    promise.catch(() => contexts.delete(branch));
    return promise;
  }

  // Lists shared by all branches (people to invite, events): leave out rows of another branch.
  // Rows with no branch are Head Office's and stay.
  async function ownRowsOnly(res, branch) {
    const list = await d.branchList();
    const mine = d.matchBranch(branch, list);
    const other = (row) => { const b = d.matchBranch(row?.branch || row?.branchName || '', list); return Boolean(b && b.name !== mine?.name); };
    const keep = (rows) => (Array.isArray(rows) ? rows.filter((r) => !other(r)) : rows);
    const send = res.json.bind(res);
    res.json = (body) => send(Array.isArray(body) ? keep(body) : body && typeof body === 'object' ? Object.fromEntries(Object.entries(body).map(([k, v]) => [k, keep(v)])) : body);
  }

  router.use(async (req, res, next) => {
    const u = req.user;
    if (!u?.franchise) return next();
    try {
      const desk = u.franchiseDesk;
      const { path, method } = req;
      const read = method === 'GET';
      const refuse = (message, status = 403) => res.status(status).json({ error: message });

      delete req.headers['x-trainer-role'];
      delete req.headers['x-view-as-tl'];
      delete req.headers['x-view-as-branch'];
      if (req.body && typeof req.body === 'object') { delete req.body.userRole; delete req.body.trainerRole; }

      const common = (read ? ALWAYS_READ : ALWAYS_WRITE).test(path);
      const allowed = common || (desk && (read ? READ : WRITE)[desk].test(path));
      if (!allowed || (!read && NEVER.some(([m, rx]) => (m === '*' || m === method) && rx.test(path)))) {
        return refuse(read ? 'This page is not part of the franchise login.' : 'Only Head Office can change this. It is shared by all branches.');
      }
      // Boards that are the same for the whole academy: a partner gets their own branch's rows
      if (read && path === '/hr/leaderboard') req.query.branch = d.branchShort(u.branch);
      if (read && OWN_ROWS.test(path)) await ownRowsOnly(res, u.branch);
      // Each dashboard's bell shows its own notifications
      if (read && path === '/notifications' && String(req.query.audience || '') !== AUDIENCE[desk]) return res.json([]);
      const branch = d.branchShort(u.branch);
      if (!branch) return common ? next() : refuse('No branch is set on this account. Ask Admin to set the branch.');
      if (!desk) return next();

      const p = await branchPeople(branch);
      const people = desk === 'training' ? p.withTaught : p.branchOnly;

      // One student or one lead named in the address must be this branch's
      const st = path.match(/^\/(?:students|codivia\/students|student-portal)\/([^/]+)(?:\/|$)/);
      const key = st ? decodeURIComponent(st[1]) : '';
      const listPath = /^(check-duplicate|next-id|filter-options|stats|bulk|bulk-handover|login-details|login-emails|mis-extras|mis-match|progress|requests|submissions|community|dm|handover|summary)$/;
      if (key && !listPath.test(key) && !(people.studentCodes.includes(key) || people.studentIds.some((x) => String(x) === key))) {
        // Added in the last minute and not in the kept list yet
        const fresh = await Student.exists({ $and: [mongoose.isValidObjectId(key) ? { $or: [{ _id: key }, { studentId: key }] } : { studentId: key }, await d.branchStudentQuery(branch)] });
        if (!fresh) return refuse('This student is not in your branch.');
        contexts.delete(branch);
      }
      if (!read) {
        for (const [rx, Model, label] of SHARED) {
          const hit = path.match(rx);
          if (!hit || !mongoose.isValidObjectId(hit[1])) continue;
          const row = await Model.findById(hit[1]).select('branch').lean();
          if (row && row.branch !== branch) return refuse(`This ${label} was added by Head Office and is shared by all branches, so only Head Office can change it.`);
        }
        res.on('finish', () => contexts.delete(branch));
      }
      // The partner takes classes too: their own login id counts as one of the branch's trainers
      const partners = p.partnerIds.includes(String(u.sub)) ? p.partnerIds : [...p.partnerIds, String(u.sub)];
      const trainerIds = [...new Set([...p.trainerIds, ...partners])];
      if (desk === 'training') u.supervisedTrainers = trainerIds;

      // Only the branch's own trainers and batches can be worked on
      if (!read && desk === 'training') {
        const b = req.body && !Array.isArray(req.body) && typeof req.body === 'object' ? req.body : {};
        const who = String(b.trainerId || '').trim();
        if (who && !['LEADER', 'ALL'].includes(who) && !trainerIds.includes(who)) return refuse('Choose a trainer of your branch.');
        const target = path.match(/^\/trainer\/settings\/([^/]+)/);
        if (target) {
          const t = await Trainer.findOne(mongoose.isValidObjectId(target[1]) ? { $or: [{ trainerId: target[1] }, { _id: target[1] }] } : { trainerId: decodeURIComponent(target[1]) }).select('trainerId').lean();
          if (!t || !trainerIds.includes(t.trainerId)) return refuse('This trainer is not in your branch.');
          // Login, branch and role of a trainer stay with Admin
          for (const k of ['trainerId', 'branchName', 'email', 'zoomEmail', 'role', 'leaderAccount']) delete b[k];
        }
        const batchName = typeof b.batch === 'string' ? b.batch.trim() : '';
        if (batchName) {
          const row = await Batch.findOne({ batchKey: d.batchMatchKey(batchName) }).select('trainerId branch').lean();
          if (row && !trainerIds.includes(row.trainerId) && !p.branchRx.test(row.branch || '')) return refuse('This batch belongs to another branch, so it can only be viewed here.');
        }
      }
      // A batch at another branch that this branch's students attend can be seen, not changed
      const cls = !read && desk === 'training' ? path.match(/^\/batches\/([^/]+)/) : null;
      if (cls) {
        const ref = decodeURIComponent(cls[1]);
        const row = await Batch.findOne(mongoose.isValidObjectId(ref) ? { _id: ref } : { $or: [{ batchCode: ref }, { batchKey: d.batchMatchKey(ref) }] }).select('trainerId branch').lean();
        if (row && !trainerIds.includes(row.trainerId) && !p.branchRx.test(row.branch || '')) return refuse('This batch belongs to another branch, so it can only be viewed here.');
      }
      // The HR routes limit themselves to the branch; the shared training calendar does not
      if (desk === 'hr' && !/^\/(training|trainer)\//.test(path)) return next();
      const me = { ids: [u.id, u.sub, u.email].filter(Boolean).map(String), name: u.name || '—' };
      // Hours and rankings are about the branch's own trainers, not the others who teach its students
      const ranking = read && TRAINER_BOARDS.test(path);
      if (ranking) {
        const send = res.json.bind(res);
        res.json = (body) => send(Array.isArray(body?.rows) ? { ...body, rows: body.rows.filter((r) => trainerIds.includes(r.trainerId)) } : body);
      }
      return runInFranchise({ desk, branch, branchRx: p.branchRx, trainerIds, batchIds: p.batchIds, batchNames: ranking ? [] : p.batchNames, ...people, me }, next);
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  });

  // ---- Franchise home: the partner's details and their branch's totals ----
  const num = (v) => Number(v) || 0;
  const isCertified = (s) => /certified/i.test(s.certified || '') && !/non[\s-]?certified/i.test(s.certified || '');
  const isPlaced = (s) => s.statusGroup === 'placed' || /placed/i.test(s.placementStatus || '') || Number(s.placementStage) >= 7;

  const monthNow = () => d.todayStr().slice(0, 7);
  // The totals come in three separate requests, so each tile fills as soon as its own count is ready
  const TOTALS = {
    leads: async (branch) => {
      const month = monthNow();
      const [y, m] = month.split('-').map(Number);
      const from = new Date(Date.UTC(y, m - 1, 1) - 330 * 60000);
      const [r] = await StudentLead.aggregate([
        { $match: await d.branchAllocationQuery(branch) },
        { $group: { _id: null, leads: { $sum: 1 }, leadsMonth: { $sum: { $cond: [{ $or: [
          { $eq: ['$enquiryMonth', month] },
          { $and: [{ $in: [{ $ifNull: ['$enquiryMonth', ''] }, ['']] }, { $gte: ['$createdAt', from] }] }
        ] }, 1, 0] } } } }
      ]);
      return { month, leads: r?.leads || 0, leadsMonth: r?.leadsMonth || 0 };
    },
    classes: async (branch) => {
      const [y, m] = monthNow().split('-').map(Number);
      const p = await branchPeople(branch);
      const [hr, trainers, batches, interviews] = await Promise.all([
        d.branchHrNames(branch),
        Trainer.countDocuments({ trainerId: { $in: p.trainerIds }, active: { $ne: false }, leaderAccount: { $ne: true } }).setOptions({ allTrainers: true }),
        Batch.countDocuments({ status: 'Active', _id: { $in: p.batchIds } }),
        InterviewSchedule.countDocuments({ year: y, month: m, $or: [{ branch: p.branchRx }, { studentId: { $in: p.branchOnly.studentCodes } }] })
      ]);
      return { hrStaff: hr.length, trainers, batches, interviews };
    },
    students: studentTotals
  };
  async function studentTotals(branch) {
    const month = monthNow();
    const students = await Student.find(await d.branchStudentQuery(branch)).select('mode registeredAt admissionDate createdAt courseFee paidAmount pendingBalance receipts.amount receipts.date receipts.at certified statusGroup placementStatus placementStage handoverStatus syllabusCompleted').lean();
    const t = { admissionsMonth: 0, feesMonth: 0, feesPending: 0, feesPendingStudents: 0, offline: 0, certified: 0, placed: 0, inTraining: 0, waitingHandover: 0 };
    // Same rules as the HR dashboard's month summary, so the two agree
    for (const s of students) {
      const admitted = String(d.dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt) || '').slice(0, 7) === month;
      if (admitted) t.admissionsMonth += 1;
      if (s.mode === 'Classroom') t.offline += 1;
      const receipts = Array.isArray(s.receipts) ? s.receipts : [];
      if (receipts.length) receipts.forEach((r) => { if (String(d.dayKeyIst(r.date || r.at) || '').slice(0, 7) === month) t.feesMonth += num(r.amount); });
      else if (admitted) t.feesMonth += num(s.paidAmount);
      const due = Math.max(0, s.pendingBalance ?? (num(s.courseFee) - num(s.paidAmount)));
      if (due > 0) { t.feesPending += due; t.feesPendingStudents += 1; }
      const placed = isPlaced(s);
      if (isCertified(s)) t.certified += 1;
      if (placed) t.placed += 1;
      if (s.handoverStatus === 'Sent to Training' && !s.syllabusCompleted && !placed) t.inTraining += 1;
      if (s.handoverStatus !== 'Sent to Training' && !placed) t.waitingHandover += 1;
    }
    return { month, students: students.length, online: students.length - t.offline, ...t };
  }

  // Partner's own details only: one record, so the page opens at once
  router.get('/franchise/home', async (req, res) => {
    try {
      const u = req.user;
      if (!u?.franchise) return res.status(403).json({ error: 'This page is for franchise partners.' });
      const [doc, list] = await Promise.all([
        User.findOne(mongoose.isValidObjectId(u.sub) ? { _id: u.sub } : { email: u.email }).select('name email phone +photo branch managedBranches createdAt').lean(),
        d.branchList()
      ]);
      const place = (name) => { const b = d.matchBranch(name, list); return { name: b?.name || name, code: b?.code || '', city: b?.city || '', state: b?.state || '' }; };
      const names = [doc?.branch || u.branch, ...(doc?.managedBranches || [])].filter(Boolean);
      res.json({
        partner: { name: doc?.name || u.name || '', email: doc?.email || u.email || '', phone: doc?.phone || '', photo: doc?.photo || '', since: doc?.createdAt || null, branch: d.branchShort(u.branch) ? place(u.branch) : null, branches: names.map((n) => place(n).name) }
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/franchise/totals/:part(students|leads|classes)', async (req, res) => {
    try {
      if (!req.user?.franchise) return res.status(403).json({ error: 'This page is for franchise partners.' });
      const branch = d.branchShort(req.user.branch);
      if (!branch) return res.json({});
      const { part } = req.params;
      await d.sendPart(req, res, `franchise-${part}:${branch}`, () => TOTALS[part](branch));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // Who a new enquiry / admission can be given to
  router.get('/franchise/hr-names', async (req, res) => {
    try {
      if (!req.user?.franchise) return res.status(403).json({ error: 'This page is for franchise partners.' });
      const branch = d.branchShort(req.user.branch);
      res.json(branch ? await d.branchHrNames(branch) : []);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}
