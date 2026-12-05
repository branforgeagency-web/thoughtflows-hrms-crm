import AppSetting from '../models/AppSetting.js';
import User from '../models/User.js';
import TeamMember from '../models/TeamMember.js';
import CallLog from '../models/CallLog.js';
import Student from '../models/Student.js';
import Demo from '../models/Demo.js';
import StudentLead from '../models/StudentLead.js';

// ============================================================================
// ROLE-BASED DAILY TARGETS — one combined achievement % per employee per day.
//
// Management sets a daily target for each HR role (e.g. "HR Executive": 60 calls
// + 5 admissions; "HR Team Lead": 40 calls + 3 admissions + 10 follow-ups) and
// can override it for individual employees. Nothing is hardcoded: an employee
// with no role target and no individual target simply has "no daily target set".
//
// Which target applies (automatic, from the signed-in employee's record):
//   1. their individual assignment, else
//   2. the target set for their role, else
//   3. none.
//
// Combined achievement = Σ min(done, target) ÷ Σ target × 100 over every activity
// in the target. Example: target 60 calls + 5 admissions, done 50 + 1
//   → (50 + 1) ÷ (60 + 5) = 78.46%.
// Each activity is capped at its own target, so over-doing one activity cannot
// hide a missed one, and the day tops out at 100%.
//
// Actual counts come from portal data for the day (IST):
//   calls       call logs (CallLog) by the employee
//   admissions  students admitted that day with the employee as HR / counsellor
//   followups   calls that day to leads that had already been called before
//   demos       demos booked that day by / for the employee
//   leads       new enquiries created that day and assigned to the employee
// ============================================================================

export const DAILY_METRICS = {
  calls: 'Calls',
  admissions: 'Admissions',
  followups: 'Follow-ups',
  demos: 'Demos booked',
  leads: 'New enquiries'
};
const METRIC_KEYS = Object.keys(DAILY_METRICS);
const SETTING_KEY = 'daily_target_plans';

const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
const cleanItems = (raw) => {
  const out = {};
  for (const k of METRIC_KEYS) {
    const n = Math.round(Number(raw?.[k]) || 0);
    if (n > 0) out[k] = Math.min(n, 10000);
  }
  return out;
};
const hasItems = (items) => Object.keys(items || {}).length > 0;

async function loadPlans() {
  const doc = await AppSetting.findOne({ key: SETTING_KEY }).lean();
  const v = doc?.value || {};
  return { roles: v.roles || {}, people: v.people || {} };
}
async function savePlans(plans, by) {
  await AppSetting.findOneAndUpdate({ key: SETTING_KEY }, { key: SETTING_KEY, value: plans, updatedBy: by || '' }, { upsert: true });
}

// Combined % — rounded to 2 decimals
export function combinedAchievement(items, done) {
  let need = 0;
  let got = 0;
  for (const k of Object.keys(items)) {
    const t = Number(items[k]) || 0;
    if (t <= 0) continue;
    need += t;
    got += Math.min(Number(done[k]) || 0, t);
  }
  return need ? Math.round((got / need) * 10000) / 100 : null;
}

export function registerDailyTargetRoutes(router, h) {
  const {
    canAssignHrTargets, isScopedBranchManager, getBranchManagerBranch, branchHrNames,
    counselorNameRx, exactNameRx, escapeRegex, HR_STAFF, ACTIVE_USER, dayKeyIst, todayStr
  } = h;

  // Plan for one employee: individual → role → none
  function planFor(plans, person) {
    const byPerson = plans.people[norm(person.email)] || plans.people[`name:${norm(person.name)}`];
    if (byPerson && hasItems(byPerson.items)) return { source: 'individual', label: 'Your individual target', items: byPerson.items, setBy: byPerson.setBy || '' };
    const byRole = plans.roles[norm(person.role)];
    if (byRole && hasItems(byRole.items)) return { source: 'role', label: `Target for ${byRole.label || person.role}`, items: byRole.items, setBy: byRole.setBy || '' };
    return null;
  }

  // Actual activity counts for one employee on one IST day
  async function doneOn(person, day) {
    const start = new Date(new Date(`${day}T00:00:00.000Z`).getTime() - 330 * 60000);
    const end = new Date(start.getTime() + 86400000);
    const rx = counselorNameRx(person.name, person.branch || '');
    const inDay = { $gte: start, $lt: end };
    const [calls, students, demos, leads] = await Promise.all([
      CallLog.find({ date: day, counselorName: exactNameRx(person.name) }).select('leadId').lean(),
      Student.find({ $and: [
        { $or: [{ hrName: rx }, { counselor: rx }, { counselorName: rx }] },
        { $or: [{ registeredAt: inDay }, { admissionDate: inDay }, { createdAt: inDay }] }
      ] }).select('registeredAt admissionDate createdAt').lean(),
      Demo.countDocuments({ createdAt: inDay, $or: [{ bookedBy: rx }, { counselor: rx }, { counselorName: rx }, { hrName: rx }] }),
      StudentLead.countDocuments({ createdAt: inDay, $or: [{ counselorAssigned: rx }, { allocatedTo: rx }] })
    ]);
    // Follow-up = a call today to a lead that already had an earlier call
    const leadIds = [...new Set(calls.map((c) => String(c.leadId || '')).filter(Boolean))];
    const calledBefore = leadIds.length ? await CallLog.distinct('leadId', { leadId: { $in: leadIds }, date: { $lt: day } }) : [];
    // An admission counts on its admission day (registered → admission date → record date)
    const admissions = students.filter((s) => dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt) === day).length;
    return { calls: calls.length, admissions, followups: calledBefore.length, demos, leads };
  }

  async function personRecord(name, email) {
    const u = email
      ? await User.findOne({ email: norm(email) }).select('name email role branch').lean()
      : await User.findOne({ name: exactNameRx(name) }).select('name email role branch').lean();
    if (u) return { name: String(u.name || '').trim(), email: norm(u.email), role: u.role || '', branch: u.branch || '' };
    const t = name ? await TeamMember.findOne({ name: exactNameRx(name) }).select('name role branchName').lean() : null;
    return t ? { name: String(t.name).trim(), email: '', role: t.role || '', branch: t.branchName || '' } : null;
  }

  async function achievementFor(person, day) {
    const plans = await loadPlans();
    const plan = planFor(plans, person);
    if (!plan) return { day, person: { name: person.name, role: person.role }, plan: null, pct: null, items: [] };
    const done = await doneOn(person, day);
    return {
      day,
      person: { name: person.name, role: person.role },
      plan: { source: plan.source, label: plan.label, setBy: plan.setBy },
      pct: combinedAchievement(plan.items, done),
      items: Object.keys(plan.items).map((k) => ({ metric: k, label: DAILY_METRICS[k], target: plan.items[k], done: done[k] || 0 }))
    };
  }

  // ---- The signed-in employee's achievement today (or ?date=) ----
  // Managers may pass ?name= / ?email= to see one of their staff.
  router.get('/hr/daily-target/me', async (req, res) => {
    try {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? req.query.date : todayStr();
      let person;
      if ((req.query.name || req.query.email) && canAssignHrTargets(req)) {
        person = await personRecord(String(req.query.name || ''), String(req.query.email || ''));
        if (!person) return res.status(404).json({ error: 'Employee not found' });
      } else {
        const fromDb = await personRecord(req.user?.name || '', req.user?.email || '');
        person = fromDb || { name: String(req.user?.name || '').trim(), email: norm(req.user?.email), role: req.user?.role || '', branch: req.user?.branch || '' };
        // The login's own role wins if the DB has none
        if (!person.role) person.role = req.user?.role || '';
      }
      if (!person.name) return res.status(400).json({ error: 'No employee on this login' });
      res.json(await achievementFor(person, day));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Management: configuration ----
  // Role targets: HR Department Head / Admin / Leadership.
  // Individual targets: those, and Branch Heads for their own branch's staff.
  const canSetRoles = (req) => canAssignHrTargets(req) && !isScopedBranchManager(req);

  async function staffInScope(req) {
    const branch = isScopedBranchManager(req) ? getBranchManagerBranch(req) : '';
    const q = { $and: [HR_STAFF, ACTIVE_USER] };
    if (branch) q.$and.push({ branch: new RegExp(escapeRegex(branch), 'i') });
    const users = await User.find(q).select('name email role branch').lean();
    return users.filter((u) => u.name).map((u) => ({ name: String(u.name).trim(), email: norm(u.email), role: u.role || '', branch: u.branch || '' }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  router.get('/hr/daily-target/config', async (req, res) => {
    try {
      if (!canAssignHrTargets(req)) return res.status(403).json({ error: 'Only Management can set daily targets.' });
      const [plans, staff] = await Promise.all([loadPlans(), staffInScope(req)]);
      // Every role in use among HR staff, plus roles that already have a target
      const roles = new Map();
      staff.forEach((s) => { if (s.role) { const k = norm(s.role); if (!roles.has(k)) roles.set(k, { key: k, label: s.role, staff: 0 }); roles.get(k).staff += 1; } });
      Object.entries(plans.roles).forEach(([k, v]) => { if (!roles.has(k)) roles.set(k, { key: k, label: v.label || k, staff: 0 }); });
      res.json({
        metrics: DAILY_METRICS,
        canSetRoles: canSetRoles(req),
        roles: [...roles.values()].sort((a, b) => a.label.localeCompare(b.label)).map((r) => ({ ...r, items: plans.roles[r.key]?.items || {}, setBy: plans.roles[r.key]?.setBy || '' })),
        staff: staff.map((s) => {
          const own = plans.people[s.email] || plans.people[`name:${norm(s.name)}`];
          const plan = planFor(plans, s);
          return { ...s, individual: own && hasItems(own.items) ? own.items : null, applies: plan ? { source: plan.source, items: plan.items } : null };
        })
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/hr/daily-target/config/role', async (req, res) => {
    try {
      if (!canSetRoles(req)) return res.status(403).json({ error: 'Only the HR Department Head or Management can set role targets.' });
      const label = String(req.body?.role || '').trim();
      if (!label) return res.status(400).json({ error: 'Choose a role' });
      const items = cleanItems(req.body?.items);
      const plans = await loadPlans();
      if (hasItems(items)) plans.roles[norm(label)] = { label, items, setBy: req.user?.name || '', at: new Date() };
      else delete plans.roles[norm(label)];
      await savePlans(plans, req.user?.name);
      res.json({ ok: true, role: label, items });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/hr/daily-target/config/person', async (req, res) => {
    try {
      if (!canAssignHrTargets(req)) return res.status(403).json({ error: 'Only Management can set individual targets.' });
      const person = await personRecord(String(req.body?.name || ''), String(req.body?.email || ''));
      if (!person) return res.status(404).json({ error: 'Employee not found' });
      if (isScopedBranchManager(req)) {
        const staff = await branchHrNames(getBranchManagerBranch(req));
        if (!staff.some((n) => norm(n) === norm(person.name))) return res.status(403).json({ error: `${person.name} is not in your branch.` });
      }
      const key = person.email || `name:${norm(person.name)}`;
      const items = cleanItems(req.body?.items);
      const plans = await loadPlans();
      // Empty = remove the individual target (the role target applies again)
      if (hasItems(items)) plans.people[key] = { name: person.name, items, setBy: req.user?.name || '', at: new Date() };
      else delete plans.people[key];
      await savePlans(plans, req.user?.name);
      res.json({ ok: true, name: person.name, items });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
}
