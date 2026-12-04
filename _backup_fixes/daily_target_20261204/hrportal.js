import mongoose from 'mongoose';
import IjpPosting from '../models/IjpPosting.js';
import HrPortalRequest from '../models/HrPortalRequest.js';
import SalaryStructure from '../models/SalaryStructure.js';
import AppSetting from '../models/AppSetting.js';
import User from '../models/User.js';

// ============================================================================
// HR PORTAL — for every HR desk login (HR, Team Lead, Branch Head, Business
// Lead, Department Head) and Admin / Leadership:
//   • IJP (Internal Job Posting) = promotion to the next role on the HR ladder
//     (HR Executive → HR Team Lead → Branch Head → Business Lead → Department
//     Head). The Apply button opens only when the person meets the promotion
//     criteria for that role (time in company, average admissions, target
//     achievement, AI call score) — set by the Department Head. They apply with
//     current details, achievements and roles & responsibilities; the
//     Department Head shortlists → selects / rejects.
//   • Grievance: raising an issue → Department Head resolves / closes.
//   • Increments: applying for a salary increment → Department Head approves
//     (with the approved salary and effective month) / rejects.
// Every request goes straight to the HR Department Head and to Leadership /
// Admin (Management) — Team Leads, Branch Heads and Business Leads apply like
// everyone else and only see their own requests.
// ============================================================================

const norm = (s = '') => String(s || '').trim().toLowerCase();
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
const txt = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const isMonth = (v) => /^\d{4}-\d{2}$/.test(String(v || ''));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const money = (v) => { const n = Math.round(Number(v) || 0); return n > 0 && n < 1e8 ? n : 0; };

const KINDS = ['ijp', 'grievance', 'increment'];
const OPEN_STATUS = {
  ijp: ['pending_head', 'pending_hr', 'shortlisted'],
  increment: ['pending_head', 'pending_hr'],
  grievance: ['open', 'in_review']
};
const GRIEVANCE_CATEGORIES = ['Work & workload', 'Reporting head / team', 'Salary & payroll', 'Attendance & leave', 'Workplace & facilities', 'Policy', 'Harassment / misconduct', 'Other'];

// HR promotion ladder (by role name)
const LADDER = [
  { key: 'executive', label: 'HR Executive' },
  { key: 'tl', label: 'HR Team Lead', rx: /\btl\b|team\s*lead/i },
  { key: 'branch_head', label: 'Branch Head', rx: /branch\s*(head|manager)|branch\s*hr\s*head|\bbm\b/i },
  { key: 'business_lead', label: 'Business Lead', rx: /business\s*(lead|head)/i },
  { key: 'dept_head', label: 'Department Head', rx: /dept\.?\s*head|department\s*head|head\s+of\s+hr|\bhod\b/i }
];
const levelOf = (role = '') => {
  for (let i = LADDER.length - 1; i > 0; i--) if (LADDER[i].rx.test(role)) return i;
  return 0;
};
// Promotion criteria per target role; 0 = not checked
const IJP_POLICY_KEY = 'ijp_policy';
// Above-target advantage: achieving at least this % of the head-set targets
// (last 3 months) halves the time-with-ThoughtFlows requirement. 0 = off.
const DEFAULT_FAST_TRACK = { pct: 120 };
const DEFAULT_IJP_POLICY = {
  tl: { minTenureMonths: 6, minAvgAdmissions: 8, minTargetPct: 80, minCallScore: 6 },
  branch_head: { minTenureMonths: 12, minAvgAdmissions: 12, minTargetPct: 90, minCallScore: 6.5 },
  business_lead: { minTenureMonths: 18, minAvgAdmissions: 15, minTargetPct: 100, minCallScore: 7 },
  dept_head: { minTenureMonths: 24, minAvgAdmissions: 15, minTargetPct: 100, minCallScore: 7 },
  // Salary increment: months since joining / since the last approved increment,
  // the same performance rules, and the largest raise one request may ask for
  increment: { minTenureMonths: 12, minAvgAdmissions: 5, minTargetPct: 90, minCallScore: 6, maxRaisePct: 30 }
};
const CRITERIA = ['minTenureMonths', 'minAvgAdmissions', 'minTargetPct', 'minCallScore'];
async function loadIjpPolicy() {
  const doc = await AppSetting.findOne({ key: IJP_POLICY_KEY }).lean();
  const v = doc?.value || {};
  const out = {};
  for (const k of Object.keys(DEFAULT_IJP_POLICY)) out[k] = { ...DEFAULT_IJP_POLICY[k], ...(v[k] || {}) };
  out.fastTrack = { ...DEFAULT_FAST_TRACK, ...(v.fastTrack || {}) };
  return out;
}
const monthsBetween = (fromDate, to = new Date()) => {
  const d = new Date(fromDate);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, (to.getFullYear() - d.getFullYear()) * 12 + (to.getMonth() - d.getMonth()) - (to.getDate() < d.getDate() ? 1 : 0));
};

const grossOf = (s) => (s ? ['basic', 'da', 'hra', 'conveyance', 'special', 'otherAllowance'].reduce((a, k) => a + (Number(s[k]) || 0), 0) : 0);

// HR Department Head (not a Branch Head / Business Lead / Team Lead)
const DEPT_HEAD_RX = /dept\.?\s*head|department\s*head|head\s+of\s+hr|\bhr\s*head\b|\bhod\b/i;

export function registerHrPortalRoutes(router, { me, notify, isOrg, DEPT_LABEL, hrPerformanceFor }) {
  // Reviewers: HR Department Head + Admin / Leadership (Management)
  const isFinal = (m) => isOrg(m) || (DEPT_HEAD_RX.test(m.role || '') && !/branch|business|\btl\b|team\s*lead/i.test(m.role || ''));
  const canSee = (m, r) => norm(r.email) === m.email || isFinal(m);
  const view = (r, m) => {
    const out = {
      id: String(r._id), kind: r.kind, status: r.status,
      employeeName: r.employeeName, email: r.email, department: r.department, deptLabel: DEPT_LABEL[r.department] || r.department,
      role: r.role, branch: r.branch, createdAt: r.createdAt, updatedAt: r.updatedAt,
      postingId: r.postingId, postingTitle: r.postingTitle, currentDetails: r.currentDetails || {},
      currentRoleLabel: r.currentRoleLabel, targetRole: r.targetRole, targetRoleLabel: r.targetRoleLabel, performance: r.performance || null,
      achievements: r.achievements, responsibilities: r.responsibilities,
      category: r.category, subject: r.subject, description: r.description, priority: r.priority, response: r.response,
      currentSalary: r.currentSalary, requestedSalary: r.requestedSalary, justification: r.justification,
      approvedSalary: r.approvedSalary, effectiveFrom: r.effectiveFrom,
      headDecision: r.headDecision, hrDecision: r.hrDecision, history: r.history || [],
      mine: norm(r.email) === m.email
    };
    return out;
  };
  const loadReq = async (id) => {
    if (!mongoose.isValidObjectId(id)) throw httpErr(400, 'Invalid request');
    const r = await HrPortalRequest.findById(id);
    if (!r) throw httpErr(404, 'Request not found');
    return r;
  };
  const kindLabel = { ijp: 'Promotion (IJP) application', grievance: 'Grievance', increment: 'Increment request' };

  // Who am I here: what I may do + my current salary for the increment form
  router.get('/hr-portal/me', async (req, res) => {
    try {
      const m = await me(req);
      const sal = await SalaryStructure.findOne({ email: m.email }).lean();
      const final = isFinal(m);
      const reviewer = final;
      let pending = { ijp: 0, grievance: 0, increment: 0 };
      if (reviewer) {
        const open = await HrPortalRequest.find({ status: { $in: ['pending_head', 'pending_hr', 'shortlisted', 'open', 'in_review'] } }).select('kind status email department branch role').lean();
        open.filter((r) => norm(r.email) !== m.email && needsMe(m, r)).forEach((r) => { pending[r.kind] += 1; });
      }
      res.json({
        name: m.name, email: m.email, role: m.role, branch: m.branch, department: m.dept,
        canReview: reviewer, isFinal: final, canPost: final,
        salary: sal ? { gross: grossOf(sal), payType: sal.payType || 'monthly', rate: sal.rate || 0, designation: sal.designation || '', joiningDate: sal.joiningDate || '' } : null,
        pending,
        grievanceCategories: GRIEVANCE_CATEGORIES
      });
    } catch (e) { fail(res, e); }
  });

  // Is this request waiting on me?
  function needsMe(m, r) {
    if (!isFinal(m)) return false;
    return ['open', 'in_review', 'pending_head', 'pending_hr', 'shortlisted'].includes(r.status);
  }

  // ---- IJP: promotion eligibility ----
  async function eligibilityFor(m) {
    const level = levelOf(m.role);
    const current = LADDER[level];
    const next = LADDER[level + 1] || null;
    const [sal, user, policy] = await Promise.all([
      SalaryStructure.findOne({ email: m.email }).select('joiningDate designation').lean(),
      User.findOne({ email: m.email }).select('createdAt profile.dateOfJoining').lean(),
      loadIjpPolicy()
    ]);
    // Date of joining: what the employee entered in My Profile, else Payroll's, else when the login was made
    const joinedOn = user?.profile?.dateOfJoining || sal?.joiningDate || user?.createdAt || null;
    const tenureMonths = joinedOn ? monthsBetween(joinedOn) : null;
    const perf = hrPerformanceFor ? await hrPerformanceFor({ name: m.name, branch: m.branch, months: 3 }).catch(() => null) : null;
    // Beating the head-set targets is an advantage: the tenure rule is halved
    const fastPct = Number(policy.fastTrack?.pct) || 0;
    const fastTrack = Boolean(fastPct && perf && perf.targetPct !== null && perf.targetPct >= fastPct);
    const rules = next ? policy[next.key] : null;
    const checks = [];
    if (rules) {
      const add = (key, label, actual, need, unit = '') => {
        if (!(Number(need) > 0)) return;
        const status = actual === null || actual === undefined ? 'na' : actual >= need ? 'pass' : 'fail';
        checks.push({ key, label, actual, need, unit, status });
      };
      const tenureNeed = fastTrack && rules.minTenureMonths ? Math.ceil(rules.minTenureMonths / 2) : rules.minTenureMonths;
      add('minTenureMonths', fastTrack ? `Time with ThoughtFlows (halved — ${perf.targetPct}% of targets achieved)` : 'Time with ThoughtFlows', tenureMonths, tenureNeed, 'months');
      add('minAvgAdmissions', 'Average admissions / month (last 3 months)', perf ? perf.avgAdmissions : null, rules.minAvgAdmissions);
      add('minTargetPct', 'Targets achieved — set by your head (last 3 months)', perf && perf.monthsWithTargets ? perf.targetPct : null, rules.minTargetPct, '%');
      add('minCallScore', 'AI call score (last 90 days)', perf && perf.scoredCalls >= 5 ? perf.callScore : null, rules.minCallScore, '/10');
    }
    // A missing number (no joining date / no target set / under 5 scored calls) does not block
    const eligible = Boolean(next) && checks.every((c) => c.status !== 'fail');
    return {
      current: { key: current.key, label: current.label }, next: next ? { key: next.key, label: next.label } : null,
      joinedOn: joinedOn ? new Date(joinedOn).toISOString().slice(0, 10) : '', tenureMonths, performance: perf, checks, eligible,
      designation: sal?.designation || m.role || current.label,
      advantage: { fastTrack, pct: fastPct }
    };
  }

  // Salary increment eligibility — same performance rules as promotion; time is
  // counted from the last approved increment (else from joining)
  async function incrementEligibilityFor(m) {
    const [sal, user, policy, lastInc] = await Promise.all([
      SalaryStructure.findOne({ email: m.email }).lean(),
      User.findOne({ email: m.email }).select('createdAt profile.dateOfJoining').lean(),
      loadIjpPolicy(),
      HrPortalRequest.findOne({ kind: 'increment', email: m.email, status: 'approved' }).sort({ updatedAt: -1 }).select('effectiveFrom approvedSalary hrDecision updatedAt').lean()
    ]);
    const joinedOn = user?.profile?.dateOfJoining || sal?.joiningDate || user?.createdAt || null;
    const lastOn = lastInc ? (lastInc.effectiveFrom ? `${lastInc.effectiveFrom}-01` : (lastInc.hrDecision?.at || lastInc.updatedAt)) : null;
    const since = lastOn || joinedOn;
    const months = since ? monthsBetween(since) : null;
    const perf = hrPerformanceFor ? await hrPerformanceFor({ name: m.name, branch: m.branch, months: 3 }).catch(() => null) : null;
    const fastPct = Number(policy.fastTrack?.pct) || 0;
    const fastTrack = Boolean(fastPct && perf && perf.targetPct !== null && perf.targetPct >= fastPct);
    const rules = policy.increment || DEFAULT_IJP_POLICY.increment;
    const checks = [];
    const add = (key, label, actual, need, unit = '') => {
      if (!(Number(need) > 0)) return;
      const status = actual === null || actual === undefined ? 'na' : actual >= need ? 'pass' : 'fail';
      checks.push({ key, label, actual, need, unit, status });
    };
    const tenureNeed = fastTrack && rules.minTenureMonths ? Math.ceil(rules.minTenureMonths / 2) : rules.minTenureMonths;
    const sinceLabel = lastOn ? 'Time since your last increment' : 'Time with ThoughtFlows';
    add('minTenureMonths', fastTrack ? `${sinceLabel} (halved — ${perf.targetPct}% of targets achieved)` : sinceLabel, months, tenureNeed, 'months');
    add('minAvgAdmissions', 'Average admissions / month (last 3 months)', perf ? perf.avgAdmissions : null, rules.minAvgAdmissions);
    add('minTargetPct', 'Targets achieved — set by your head (last 3 months)', perf && perf.monthsWithTargets ? perf.targetPct : null, rules.minTargetPct, '%');
    add('minCallScore', 'AI call score (last 90 days)', perf && perf.scoredCalls >= 5 ? perf.callScore : null, rules.minCallScore, '/10');
    return {
      checks, eligible: checks.every((c) => c.status !== 'fail'), performance: perf, tenureMonths: months,
      joinedOn: joinedOn ? new Date(joinedOn).toISOString().slice(0, 10) : '',
      lastIncrement: lastInc ? { effectiveFrom: lastInc.effectiveFrom || '', approvedSalary: lastInc.approvedSalary || 0 } : null,
      currentSalary: grossOf(sal), maxRaisePct: Number(rules.maxRaisePct) || 0,
      advantage: { fastTrack, pct: fastPct }
    };
  }

  // Whose eligibility to show: the signed-in person, or (HR Department Head / Admin)
  // the HR named in ?email= / ?name= — Admin "view dashboard"
  async function eligibilitySubject(req) {
    const viewer = await me(req);
    const asEmail = norm(req.query.email || '');
    const asName = String(req.query.name || '').trim();
    if ((asEmail || asName) && isFinal(viewer) && asEmail !== viewer.email) {
      const u = asEmail
        ? await User.findOne({ email: asEmail }).select('name email role department branch').lean()
        : await User.findOne({ name: new RegExp(`^\\s*${asName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }).select('name email role department branch').lean();
      if (!u) throw httpErr(404, 'That staff member was not found');
      return { viewer, viewing: true, m: { name: u.name || '', email: norm(u.email), role: u.role || '', department: u.department || '', branch: u.branch || '', id: String(u._id) } };
    }
    return { viewer, viewing: false, m: viewer };
  }

  router.get('/hr-portal/increment/eligibility', async (req, res) => {
    try {
      const { viewer, viewing, m } = await eligibilitySubject(req);
      if (!viewing && isOrg(viewer) && !DEPT_HEAD_RX.test(viewer.role || '')) {
        return res.json({ notApplicable: true, message: 'Salary increments are for HR staff. Open an HR\'s dashboard to see their eligibility, or review requests under "All requests".' });
      }
      const el = await incrementEligibilityFor(m);
      const open = await HrPortalRequest.findOne({ kind: 'increment', email: m.email, status: { $in: OPEN_STATUS.increment } }).select('status requestedSalary').lean();
      res.json({ ...el, viewing: viewing ? { name: m.name, role: m.role, branch: m.branch } : null, openRequest: open ? { id: String(open._id), status: open.status } : null });
    } catch (e) { fail(res, e); }
  });

  router.get('/hr-portal/ijp/eligibility', async (req, res) => {
    try {
      const viewer = await me(req);
      let m = viewer;
      let viewing = false;
      // Department Head / Admin looking at one HR (Admin "view dashboard", or from a review)
      const asEmail = norm(req.query.email || '');
      const asName = String(req.query.name || '').trim();
      if ((asEmail || asName) && isFinal(viewer) && asEmail !== viewer.email) {
        const u = asEmail
          ? await User.findOne({ email: asEmail }).select('name email role department branch').lean()
          : await User.findOne({ name: new RegExp(`^\\s*${asName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }).select('name email role department branch').lean();
        if (!u) throw httpErr(404, 'That staff member was not found');
        m = { name: u.name || '', email: norm(u.email), role: u.role || '', department: u.department || '', branch: u.branch || '', id: String(u._id) };
        viewing = true;
      }
      // Admin / Leadership are not on the HR promotion ladder
      if (!viewing && isOrg(viewer) && !DEPT_HEAD_RX.test(viewer.role || '')) {
        return res.json({ notApplicable: true, message: 'Promotion (IJP) is for HR staff. Open an HR\'s dashboard to see their eligibility, or review applications under "All requests".' });
      }
      const el = await eligibilityFor(m);
      const open = await HrPortalRequest.findOne({ kind: 'ijp', email: m.email, status: { $in: OPEN_STATUS.ijp } }).select('targetRoleLabel postingTitle status').lean();
      res.json({ ...el, viewing: viewing ? { name: m.name, role: m.role, branch: m.branch } : null, openApplication: open ? { id: String(open._id), role: open.targetRoleLabel || open.postingTitle, status: open.status } : null });
    } catch (e) { fail(res, e); }
  });
  router.get('/hr-portal/ijp/policy', async (req, res) => {
    try {
      await me(req);
      res.json({ ladder: LADDER.map(({ key, label }) => ({ key, label })), policy: await loadIjpPolicy() });
    } catch (e) { fail(res, e); }
  });
  router.put('/hr-portal/ijp/policy', async (req, res) => {
    try {
      const m = await me(req);
      if (!isFinal(m)) throw httpErr(403, 'Only the HR Department Head or Management can change the promotion criteria.');
      const body = req.body?.policy || {};
      const clean = {};
      const fp = Number(body?.fastTrack?.pct);
      clean.fastTrack = { pct: Number.isFinite(fp) && fp >= 0 ? Math.min(500, Math.round(fp)) : DEFAULT_FAST_TRACK.pct };
      for (const k of Object.keys(DEFAULT_IJP_POLICY)) {
        clean[k] = {};
        for (const c of CRITERIA) {
          const n = Number(body?.[k]?.[c]);
          clean[k][c] = Number.isFinite(n) && n >= 0 ? Math.min(c === 'minTargetPct' ? 500 : 1000, Math.round(n * 10) / 10) : DEFAULT_IJP_POLICY[k][c];
        }
        if (k === 'increment') {
          const mx = Number(body?.increment?.maxRaisePct);
          clean.increment.maxRaisePct = Number.isFinite(mx) && mx >= 0 ? Math.min(500, Math.round(mx)) : DEFAULT_IJP_POLICY.increment.maxRaisePct;
        }
      }
      await AppSetting.findOneAndUpdate({ key: IJP_POLICY_KEY }, { key: IJP_POLICY_KEY, value: clean, updatedBy: m.name }, { upsert: true });
      res.json({ policy: clean });
    } catch (e) { fail(res, e); }
  });

  // ---- IJP postings ----
  router.get('/hr-portal/postings', async (req, res) => {
    try {
      const m = await me(req);
      const final = isFinal(m);
      const list = await IjpPosting.find(final ? {} : { status: 'open' }).sort({ status: -1, createdAt: -1 }).limit(200).lean();
      const ids = list.map((p) => String(p._id));
      const apps = await HrPortalRequest.find({ kind: 'ijp', postingId: { $in: ids } }).select('postingId email status').lean();
      res.json({
        postings: list.map((p) => {
          const pa = apps.filter((a) => a.postingId === String(p._id));
          const mineApp = pa.find((a) => norm(a.email) === m.email && a.status !== 'cancelled');
          return {
            id: String(p._id), title: p.title, department: p.department, branch: p.branch, openings: p.openings,
            description: p.description, eligibility: p.eligibility, lastDate: p.lastDate, status: p.status,
            postedBy: p.postedBy, createdAt: p.createdAt,
            myApplication: mineApp ? { id: String(mineApp._id), status: mineApp.status } : null,
            applicants: final ? pa.filter((a) => a.status !== 'cancelled').length : undefined
          };
        })
      });
    } catch (e) { fail(res, e); }
  });

  const postingBody = (b) => {
    const p = {
      title: txt(b.title, 150), department: txt(b.department, 100), branch: txt(b.branch, 100),
      openings: Math.max(1, Math.min(100, parseInt(b.openings, 10) || 1)),
      description: txt(b.description, 4000), eligibility: txt(b.eligibility, 2000),
      lastDate: isDate(b.lastDate) ? b.lastDate : ''
    };
    if (!p.title) throw httpErr(400, 'Job title is required');
    return p;
  };
  router.post('/hr-portal/postings', async (req, res) => {
    try {
      const m = await me(req);
      if (!isFinal(m)) throw httpErr(403, 'Only the HR Department Head or Management can post internal jobs.');
      const p = await IjpPosting.create({ ...postingBody(req.body || {}), postedBy: m.name, postedByEmail: m.email });
      notify({ audience: 'hr', type: 'ijp', title: `New internal job: ${p.title}`, message: `${p.department ? `${p.department} · ` : ''}${p.branch || 'Any branch'}${p.lastDate ? ` · apply by ${p.lastDate}` : ''}. Open HR Portal → IJP to apply.`, createdBy: m.name });
      res.status(201).json({ id: String(p._id) });
    } catch (e) { fail(res, e); }
  });
  router.put('/hr-portal/postings/:id', async (req, res) => {
    try {
      const m = await me(req);
      if (!isFinal(m)) throw httpErr(403, 'Only the HR Department Head or Management can change internal jobs.');
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid posting');
      const p = await IjpPosting.findById(req.params.id);
      if (!p) throw httpErr(404, 'Posting not found');
      const b = req.body || {};
      if (b.status && ['open', 'closed'].includes(b.status) && Object.keys(b).length === 1) p.status = b.status;
      else { Object.assign(p, postingBody({ ...p.toObject(), ...b })); if (['open', 'closed'].includes(b.status)) p.status = b.status; }
      await p.save();
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // ---- Requests ----
  router.get('/hr-portal/requests', async (req, res) => {
    try {
      const m = await me(req);
      const kind = KINDS.includes(req.query.kind) ? req.query.kind : null;
      const q = kind ? { kind } : {};
      if (req.query.postingId) q.postingId = String(req.query.postingId);
      let list;
      if (req.query.view === 'review') {
        if (!isFinal(m)) return res.json({ requests: [] });
        list = (await HrPortalRequest.find(q).sort({ createdAt: -1 }).limit(500).lean())
          .filter((r) => norm(r.email) !== m.email && canSee(m, r));
      } else {
        list = await HrPortalRequest.find({ ...q, email: m.email }).sort({ createdAt: -1 }).limit(200).lean();
      }
      res.json({ requests: list.map((r) => ({ ...view(r, m), waitingOnMe: norm(r.email) !== m.email && needsMe(m, r) })) });
    } catch (e) { fail(res, e); }
  });

  router.post('/hr-portal/requests', async (req, res) => {
    try {
      const m = await me(req);
      const b = req.body || {};
      const kind = KINDS.includes(b.kind) ? b.kind : null;
      if (!kind) throw httpErr(400, 'Choose IJP, Grievance or Increment');
      const doc = {
        kind, email: m.email, userId: m.id, employeeName: m.name, department: m.dept, role: m.role, branch: m.branch,
        history: [{ by: m.name, byEmail: m.email, at: new Date(), action: 'submitted', note: '' }]
      };
      if (kind === 'ijp') {
        // Promotion to the next role — only when the criteria are met
        const el = await eligibilityFor(m);
        if (!el.next) throw httpErr(400, 'You are already at the top of the HR ladder.');
        if (!el.eligible) {
          const miss = el.checks.filter((c) => c.status === 'fail').map((c) => `${c.label}: ${c.actual ?? '—'}${c.unit === '%' ? '%' : ''} (need ${c.need}${c.unit === '%' ? '%' : c.unit ? ` ${c.unit}` : ''})`);
          throw httpErr(400, `Not eligible for ${el.next.label} yet — ${miss.join('; ')}`);
        }
        const dup = await HrPortalRequest.findOne({ kind: 'ijp', email: m.email, status: { $in: OPEN_STATUS.ijp } }).lean();
        if (dup) throw httpErr(409, 'You already have a promotion application in progress.');
        const cd = b.currentDetails || {};
        Object.assign(doc, {
          currentRoleLabel: el.current.label, targetRole: el.next.key, targetRoleLabel: el.next.label, postingTitle: el.next.label,
          performance: { ...el.performance, tenureMonths: el.tenureMonths, joinedOn: el.joinedOn, checks: el.checks },
          currentDetails: { designation: txt(cd.designation, 120) || el.designation, joiningDate: txt(cd.joiningDate, 20) || el.joinedOn, experience: txt(cd.experience, 120), reportingTo: txt(cd.reportingTo, 120), notes: txt(cd.notes, 1000) },
          achievements: txt(b.achievements, 4000), responsibilities: txt(b.responsibilities, 4000),
          status: 'pending_hr'
        });
        if (!doc.achievements) throw httpErr(400, 'Add your achievements');
        if (!doc.responsibilities) throw httpErr(400, 'Add your current roles & responsibilities');
      } else if (kind === 'grievance') {
        Object.assign(doc, {
          category: GRIEVANCE_CATEGORIES.includes(b.category) ? b.category : 'Other',
          subject: txt(b.subject, 200), description: txt(b.description, 4000),
          priority: ['low', 'medium', 'high'].includes(b.priority) ? b.priority : 'medium',
          status: 'open'
        });
        if (!doc.subject) throw httpErr(400, 'Add a subject');
        if (!doc.description) throw httpErr(400, 'Describe the issue');
      } else {
        const open = await HrPortalRequest.findOne({ kind: 'increment', email: m.email, status: { $in: OPEN_STATUS.increment } }).lean();
        if (open) throw httpErr(409, 'You already have an increment request in progress.');
        // Same kind of gate as promotion: performance rules must be met
        const incEl = await incrementEligibilityFor(m);
        if (!incEl.eligible) {
          const miss = incEl.checks.filter((c) => c.status === 'fail').map((c) => `${c.label}: ${c.actual ?? '—'}${c.unit === '%' ? '%' : ''} (need ${c.need}${c.unit === '%' ? '%' : c.unit ? ` ${c.unit}` : ''})`);
          throw httpErr(400, `Not eligible for an increment yet — ${miss.join('; ')}`);
        }
        doc.performance = { ...incEl.performance, tenureMonths: incEl.tenureMonths, joinedOn: incEl.joinedOn, checks: incEl.checks };
        const sal = await SalaryStructure.findOne({ email: m.email }).lean();
        const current = grossOf(sal) || money(b.currentSalary);
        Object.assign(doc, {
          currentSalary: current, requestedSalary: money(b.requestedSalary),
          achievements: txt(b.achievements, 4000), justification: txt(b.justification, 4000),
          status: 'pending_hr'
        });
        if (!doc.requestedSalary) throw httpErr(400, 'Enter the monthly salary you are requesting');
        if (current && doc.requestedSalary <= current) throw httpErr(400, 'Requested salary must be more than your current salary');
        const capPct = Number(incEl.maxRaisePct) || 0;
        if (current && capPct && doc.requestedSalary > Math.round(current * (1 + capPct / 100))) {
          throw httpErr(400, `You can ask for at most ${capPct}% more — up to ₹${Math.round(current * (1 + capPct / 100)).toLocaleString('en-IN')} a month.`);
        }
        if (!doc.justification) throw httpErr(400, 'Tell us why you deserve the increment');
      }
      const r = await HrPortalRequest.create(doc);
      notify({
        audience: 'hr', type: 'hr_portal',
        title: `${kindLabel[kind]}: ${m.name}`,
        message: kind === 'grievance'
          ? `${doc.category} · ${doc.subject} — for the Department Head.`
          : kind === 'ijp'
            ? `Applied for promotion: ${doc.currentRoleLabel} → ${doc.targetRoleLabel} — waiting for the Department Head.`
            : 'Increment request — waiting for the Department Head.',
        createdBy: m.name
      });
      res.status(201).json(view(r.toObject(), m));
    } catch (e) { fail(res, e); }
  });

  router.post('/hr-portal/requests/:id/decision', async (req, res) => {
    try {
      const m = await me(req);
      const r = await loadReq(req.params.id);
      if (norm(r.email) === m.email) throw httpErr(403, 'You cannot decide your own request.');
      const b = req.body || {};
      const action = String(b.action || '');
      const note = txt(b.note, 1000);
      const d = { by: m.name, byEmail: m.email, at: new Date(), note, action };
      const final = isFinal(m);
      if (r.kind === 'grievance') {
        if (!final) throw httpErr(403, 'Only the HR Department Head or Management handle grievances.');
        if (!OPEN_STATUS.grievance.includes(r.status)) throw httpErr(409, `This grievance is already ${r.status}.`);
        if (action === 'review') r.status = 'in_review';
        else if (action === 'resolve' || action === 'close') {
          if (!note) throw httpErr(400, 'Write the resolution / response for the employee');
          r.status = action === 'resolve' ? 'resolved' : 'closed';
          r.response = note;
        } else throw httpErr(400, 'Unknown action');
        r.hrDecision = d;
      } else {
        if (!final) throw httpErr(403, 'Only the HR Department Head or Management decide this.');
        {
          if (r.kind === 'ijp') {
            if (!['pending_head', 'pending_hr', 'shortlisted'].includes(r.status)) throw httpErr(409, `This application is already ${r.status}.`);
            if (action === 'reject') r.status = 'rejected';
            else if (action === 'shortlist' && r.status !== 'shortlisted') r.status = 'shortlisted';
            else if (action === 'select') r.status = 'selected';
            else throw httpErr(400, 'Shortlist, select or reject');
          } else {
            if (!['pending_head', 'pending_hr'].includes(r.status)) throw httpErr(409, `This request is already ${r.status}.`);
            if (action === 'reject') r.status = 'rejected';
            else if (action === 'approve') {
              const amt = money(b.approvedSalary);
              if (!amt) throw httpErr(400, 'Enter the approved monthly salary');
              if (!isMonth(b.effectiveFrom)) throw httpErr(400, 'Choose the month the increment starts from');
              r.approvedSalary = amt;
              r.effectiveFrom = b.effectiveFrom;
              r.status = 'approved';
            } else throw httpErr(400, 'Approve or reject');
          }
          r.hrDecision = d;
        }
      }
      r.history.push(d);
      await r.save();
      const label = { shortlisted: 'shortlisted', selected: 'selected', approved: 'approved', rejected: 'rejected', in_review: 'under review', resolved: 'resolved', closed: 'closed' }[r.status] || r.status;
      notify({
        audience: r.department || 'hr', recipientName: r.employeeName, type: 'hr_portal',
        title: `${kindLabel[r.kind]} ${label}`,
        message: `${r.kind === 'ijp' ? r.postingTitle : r.kind === 'grievance' ? r.subject : 'Salary increment'} — ${label} by ${m.name}${note ? `: ${note}` : ''}`,
        createdBy: m.name
      });
      res.json(view(r.toObject(), m));
    } catch (e) { fail(res, e); }
  });

  router.post('/hr-portal/requests/:id/cancel', async (req, res) => {
    try {
      const m = await me(req);
      const r = await loadReq(req.params.id);
      if (norm(r.email) !== m.email) throw httpErr(403, 'Only the person who raised it can withdraw it.');
      if (!OPEN_STATUS[r.kind].includes(r.status)) throw httpErr(409, `This is already ${r.status}.`);
      r.status = 'cancelled';
      r.history.push({ by: m.name, byEmail: m.email, at: new Date(), action: 'withdrawn', note: txt(req.body?.note, 300) });
      await r.save();
      res.json(view(r.toObject(), m));
    } catch (e) { fail(res, e); }
  });
}
