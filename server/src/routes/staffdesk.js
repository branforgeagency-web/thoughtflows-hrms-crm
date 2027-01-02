import mongoose from 'mongoose';
import User, { userDataVersion } from '../models/User.js';
import Trainer from '../models/Trainer.js';
import TeamMember from '../models/TeamMember.js';
import Attendance from '../models/Attendance.js';
import AppSetting from '../models/AppSetting.js';
import LeaveRequest from '../models/LeaveRequest.js';
import Approval from '../models/Approval.js';
import { loadRosterSchedules, rosterDay, rosterNameKey, isWeekOffType, shiftStartMin } from '../utils/rosterDays.js';
import { isPartTimeRole, partTimePlan } from '../utils/partTime.js';
import { zonedParts, addDays, weekdayOf } from '../utils/trainerAvailability.js';
import AttendanceEdit from '../models/AttendanceEdit.js';
import AttendanceSheet from '../models/AttendanceSheet.js';
import AuditLog from '../models/AuditLog.js';
import Payslip from '../models/Payslip.js';
import ClassAttendance from '../models/ClassAttendance.js';
import SalaryStructure from '../models/SalaryStructure.js';
import { loadAttendanceEdits, applyEditToRecord, editStatus, isActiveEdit, isOffStatus } from '../utils/attendanceEdits.js';
import { registerPayrollRoutes, payrollAccess, isPayrollAdmin, isMedicalLeave } from './payroll.js';
import { registerHrPortalRoutes } from './hrportal.js';
import { isAccountsStaff } from '../middleware/auth.js';

// ============================================================================
// ATTENDANCE & LEAVE — one desk for every employee (Trainers, HR, Marketing,
// CCCP, Admin, Leadership).
//   Attendance: the login / logout attendance already recorded for every staff
//               login (Attendance collection) — today board, log, monthly register.
//   Leave:      LeaveRequest for all non-trainer staff (apply → reporting head →
//               HR). Trainers keep their existing leave flow (Trainer.leaves);
//               it is shown here read-only.
// Visibility: Admin / Leadership / HR heads → everyone; other heads → their own
// department; everyone else → only their own leave (My Leave).
// ============================================================================

const POLICY_KEY = 'leave_policy';
export const DEFAULT_POLICY = {
  // Leave structure: Medical Leave 12 a year (paid); any other leave is Loss of Pay.
  // Week offs (4–5 a month) come from the roster / weekly off, not from leave.
  types: [
    { code: 'ML', name: 'Medical Leave', perYear: 12 },
    { code: 'LOP', name: 'Loss of Pay (casual / any other leave)', perYear: null }
  ],
  allowHalfDay: true,
  weeklyOff: ['Sun'],
  holidays: [], // [{ date: 'YYYY-MM-DD', name }]
  officeStartMin: 9 * 60 + 30,
  graceMin: 15,
  halfDayMinutes: 240
};

const HEAD_RX = /head|manager|\blead\b|team lead|\btl\b|chief|director|supervisor/i;
const ORG_RX = /admin|founder|ceo|director|super/i;
const norm = (s = '') => String(s || '').trim().toLowerCase();
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
const branchKey = (b) => norm(b).replace(/[^a-z0-9]/g, '');

// Department of a staff member. A signed-in user already carries the department set at
// login; a staff record ("Admissions & Counseling", "Medical Coding Faculty" …) follows
// the same order as login (mapRoleOrDeptToDashboard in api.js). Whole words for MIS:
// "Admission" contains "mis" and must never count as Admin.
const DEPT_KEYS = ['student', 'admin', 'leadership', 'hr', 'training', 'cccp', 'marketing', 'wiseapp', 'accounts'];
export function deptOf(u = {}) {
  const d = norm(u.department), r = norm(u.role);
  if (DEPT_KEYS.includes(d)) return d;
  if (/student|scholar/.test(d)) return 'student';
  if (isAccountsStaff(d, r)) return 'accounts';
  if (/business\s*lead/.test(r)) return 'hr';
  if (/trainer|training|faculty/.test(r) || /training|trainer|faculty/.test(d)) return 'training';
  if (/admin|\bmis\b|^management$/.test(r) || /admin|\bmanagement\b|\bmis\b/.test(d)) return 'admin';
  if (/\bhr\b|counsel|advisor/.test(r) || /\bhr\b|human|counsel|admission/.test(d)) return 'hr';
  if (/placement|cccp/.test(r) || /placement|cccp/.test(d)) return 'cccp';
  if (/market|growth/.test(r) || /market|growth/.test(d)) return 'marketing';
  if (/leadership|operations/.test(d) || /branch|regional|operation|founder|leadership/.test(r)) return 'leadership';
  if (/wiseapp/.test(d) || /wiseapp/.test(r)) return 'wiseapp';
  return d || 'other';
}
export const DEPT_LABEL = { hr: 'HR & Admissions', training: 'Training', cccp: 'CCCP', marketing: 'Marketing', admin: 'Admin', leadership: 'Leadership', wiseapp: 'WiseApp', accounts: 'Accounts', other: 'Other' };

const isOrg = (u = {}) => ['admin', 'leadership'].includes(deptOf(u)) || ORG_RX.test(u.role || '');
const isHead = (u = {}) => HEAD_RX.test(u.role || '');
// Final (HR) approval: HR Department Head / Business Lead / HR Manager, Admin, Leadership.
// HR Branch Heads and HR TLs approve the first (reporting-head) step only.
const HR_FINAL_RX = /dept\.? head|department head|hr head|head of hr|hr manager|business lead|\bhr admin\b/i;
export const isHrApprover = (u = {}) => isOrg(u) || (deptOf(u) === 'hr' && HR_FINAL_RX.test(u.role || ''));
// all | department | self
export function viewScope(u = {}) {
  if (/franchise/i.test(u.role || '')) return 'self'; // a partner is not Head Office: no staff attendance lists
  if (isOrg(u) || isHrApprover(u)) return 'all';
  if (isHead(u)) return 'department';
  return 'self';
}
function canHeadApprove(approver, leave) {
  if (isOrg(approver)) return true;
  if (!isHead(approver) || deptOf(approver) !== leave.department) return false;
  if (norm(approver.email) === norm(leave.email)) return false;
  const sameBranch = !leave.branch || !approver.branch || branchKey(approver.branch) === branchKey(leave.branch);
  return sameBranch || /department head|dept head|head of|manager|director|cccp head/i.test(approver.role || '');
}

async function loadPolicy() {
  const doc = await AppSetting.findOne({ key: POLICY_KEY }).lean();
  const v = doc?.value || {};
  return { ...DEFAULT_POLICY, ...v, types: Array.isArray(v.types) && v.types.length ? v.types : DEFAULT_POLICY.types };
}

// Working days in a leave (week-offs and holidays don't count)
export function leaveDays(policy, from, to, halfDay = '') {
  if (!isDate(from) || !isDate(to) || to < from) return 0;
  if (halfDay && from === to) return 0.5;
  const hol = new Set((policy.holidays || []).map((h) => h.date));
  let n = 0;
  for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) {
    if ((policy.weeklyOff || []).includes(weekdayOf(d)) || hol.has(d)) continue;
    n += 1;
  }
  return n;
}

const minutesOf = (date) => (date ? zonedParts(new Date(date)).min : null);
function attMinutes(a) {
  if (!a) return 0;
  if (a.workingMinutes) return a.workingMinutes;
  if (a.hoursWorked) return Math.round(a.hoursWorked * 60);
  const s = a.loginTime || a.workStartTime, e = a.logoutTime || a.workEndTime;
  return s && e ? Math.max(0, Math.round((new Date(e) - new Date(s)) / 60000) - (a.breakMinutes || 0)) : 0;
}

export function registerStaffDeskRoutes(router, { pushNotification, hrPerformanceFor, trainerScope }) {
  const notify = (p) => Promise.resolve().then(() => pushNotification(p)).catch(() => {});

  async function me(req) {
    const u = req.user || {};
    let rec = null;
    if (u.id && mongoose.isValidObjectId(u.id)) rec = await User.findById(u.id).select('name email role department branch').lean();
    if (!rec && u.email) rec = await User.findOne({ email: norm(u.email) }).select('name email role department branch').lean();
    const base = { name: u.name || rec?.name || '', email: norm(u.email || rec?.email), role: u.role || rec?.role || '', department: u.department || rec?.department || '', branch: u.branch || rec?.branch || '', id: String(u.id || rec?._id || '') };
    if (!base.email) throw httpErr(400, 'Your login has no email, so attendance and leave cannot be matched to you.');
    return { ...base, dept: deptOf(base) };
  }

  // Names the slow part in the server log, e.g. "[slow step] attendance: roster 2300ms"
  const timed = async (label, promise) => {
    const t = Date.now();
    try { return await promise; } finally {
      if (Date.now() - t > 800) console.warn(`[slow step] attendance: ${label} ${Date.now() - t}ms`);
    }
  };

  // Active staff logins, kept for a minute or until any user changes (students are never read)
  let staffCache = null; // { at, version, list: Promise }
  function activeStaff() {
    if (staffCache && staffCache.version === userDataVersion() && Date.now() - staffCache.at < 60000) return staffCache.list;
    const list = timed('staff list', User.find({ department: { $not: /student|scholar/i } }).select('name email role department branch status').lean())
      .then((users) => users.filter((u) => u.email && deptOf(u) !== 'student' && !/inactive|disabled|left|resigned|relieved/i.test(u.status || '')));
    const entry = { at: Date.now(), version: userDataVersion(), list };
    staffCache = entry;
    list.catch(() => { if (staffCache === entry) staffCache = null; });
    return list;
  }

  // Active staff (not students), limited to what the viewer may see
  async function employeesFor(viewer) {
    const users = await activeStaff();
    const scope = viewScope(viewer);
    const list = scope === 'all' ? users : scope === 'department' ? users.filter((u) => deptOf(u) === viewer.dept) : users.filter((u) => norm(u.email) === viewer.email);
    // Trainers: online (work from home) / offline (academy), set on the Team Roster
    const modes = scope === 'self' ? new Map() : new Map((await TeamMember.find({ departmentCode: 'ACAD', workMode: { $in: ['wfh', 'academy'] } }).select('name workMode').lean()).map((t) => [rosterNameKey(t.name), t.workMode]));
    return list.map((u) => ({ email: norm(u.email), name: u.name, role: u.role || '', dept: deptOf(u), branch: u.branch || '', id: String(u._id), ...(deptOf(u) === 'training' ? { workMode: modes.get(rosterNameKey(u.name)) || '' } : {}) }))
      .sort((a, b) => a.dept.localeCompare(b.dept) || a.name.localeCompare(b.name));
  }

  // Everything needed to work out each person's day(s)
  async function dayContext(employees, from, to) {
    const emails = employees.map((e) => e.email);
    const names = employees.map((e) => norm(e.name));
    const [policy, att, leaves, trainers, rosters, hrLeaves, edits] = await Promise.all([
      timed('policy', loadPolicy()),
      timed('attendance', Attendance.find({ date: { $gte: from, $lte: to } }).select('-locationLog -breakLog').lean()),
      timed('leave requests', LeaveRequest.find({ email: { $in: emails }, status: { $in: ['approved', 'pending_head', 'pending_hr'] }, from: { $lte: to }, to: { $gte: from } }).select('-history').lean()),
      timed('trainers', Trainer.find({ email: { $in: emails } }).select('email trainerName leaves shiftStartMin shiftEndMin').lean()),
      // Roster (week offs / leave set on the Team Roster board or from HR attendance)
      timed('roster', loadRosterSchedules(rosterNameKey, from, to)).catch(() => new Map()),
      // Leave marked / approved on the HR attendance desk (HR TL, Branch Head, HR Dept Head)
      timed('HR leave', Approval.find({
        departmentCode: /^(DEP-HR-001|HR)$/i, status: 'approved', leaveFrom: { $lte: to },
        $and: [
          { $or: [{ kind: /leave/i }, { title: /leave/i }] },
          { $or: [{ leaveTo: { $gte: from } }, { leaveTo: { $in: ['', null] }, leaveFrom: { $gte: from } }] }
        ]
      }).select('requestedBy leaveFrom leaveTo leaveType title').lean()).catch(() => []),
      // Admin's corrections (Attendance Sheet → Edit)
      timed('edits', loadAttendanceEdits(from, to))
    ]);
    const attBy = new Map();
    for (const a of att) {
      const key = a.userEmail && emails.includes(norm(a.userEmail)) ? norm(a.userEmail) : names.includes(norm(a.employeeName)) ? `name:${norm(a.employeeName)}` : null;
      if (key) attBy.set(`${key}|${a.date}`, a);
    }
    const hrLeaveBy = new Map();
    for (const l of hrLeaves) {
      const k = rosterNameKey(l.requestedBy);
      if (!k || !l.leaveFrom) continue;
      const type = String(l.leaveType || String(l.title || '').replace(/\s*\([^)]*\)\s*$/, '') || 'Leave').trim();
      if (!hrLeaveBy.has(k)) hrLeaveBy.set(k, []);
      hrLeaveBy.get(k).push({ from: l.leaveFrom, to: l.leaveTo || l.leaveFrom, type });
    }
    return { policy, edits, attBy, leaves, rosters, hrLeaveBy, trainerBy: new Map(trainers.map((t) => [norm(t.email), t])), holidays: new Map((policy.holidays || []).map((h) => [h.date, h.name])) };
  }

  function dayStatus(emp, date, ctx, now = zonedParts()) {
    const { policy } = ctx;
    const recorded = ctx.attBy.get(`${emp.email}|${date}`) || ctx.attBy.get(`name:${norm(emp.name)}|${date}`) || null;
    const edit = ctx.edits?.find(emp, date) || null;
    const a = applyEditToRecord(recorded, edit, date);
    const tr = ctx.trainerBy.get(emp.email);
    const lr = ctx.leaves.find((l) => l.email === emp.email && l.status === 'approved' && l.from <= date && l.to >= date);
    const tl = tr && (tr.leaves || []).find((l) => l.status !== 'rejected' && l.status !== 'pending' && l.from && date >= l.from && date <= (l.to || l.from));
    const pending = ctx.leaves.find((l) => l.email === emp.email && l.status !== 'approved' && l.from <= date && l.to >= date);
    const login = a ? (a.loginTime || a.workStartTime) : null;
    const logout = a ? (a.logoutTime || a.workEndTime) : null;
    const loginMin = minutesOf(login);
    // Late is judged against that day's roster shift (8–5, 8:30–5:30, 9–6, 9:30–6:30, 10–7),
    // else the trainer's shift, else the office start time
    const rosterShift = ctx.rosters ? rosterDay(ctx.rosters.get(rosterNameKey(emp.name)), date) : null;
    const rosterStart = rosterShift?.explicit && rosterShift.kind === 'work' ? shiftStartMin(rosterShift.timing) : null;
    // Part-time trainers: hours a day from their roster Duration; no half days, and late
    // only when their timing has a start (e.g. 6–9)
    const partTime = isPartTimeRole(emp.role);
    const plan = partTime ? partTimePlan(ctx.rosters?.get(rosterNameKey(emp.name)), date) : null;
    const startMin = partTime ? plan.startMin : rosterStart ?? (tr && Number(tr.shiftStartMin) > 0 ? tr.shiftStartMin : policy.officeStartMin);
    const late = edit?.late ? edit.late === 'yes' : loginMin !== null && startMin !== null && loginMin > startMin + (policy.graceMin || 0);
    const mins = attMinutes(a);
    const out = {
      date, login, logout, loginMin, logoutMin: minutesOf(logout), minutes: mins, late, lateBy: late && loginMin !== null && startMin !== null ? Math.max(0, loginMin - startMin) : 0,
      loginAddress: a?.loginAddress || a?.loginLocation?.address || '', loginMap: a?.loginLocation?.mapsUrl || '',
      logoutAddress: a?.logoutAddress || a?.logoutLocation?.address || '', breakMinutes: a?.breakMinutes || 0,
      leaveType: lr?.leaveType || (tl ? 'Trainer leave' : ''), pendingLeave: pending ? pending.leaveType : '',
      edited: Boolean(edit), editedBy: edit?.editedBy || ''
    };
    if (partTime) {
      // Paid minutes = time between login and logout (breaks out), up to the day's planned hours
      const cap = plan.minutes;
      const status = editStatus(edit, recorded);
      let worked = mins;
      // Marked Present / Half day by Admin without times → the planned hours / half of them
      if (!mins && cap && status === 'P') worked = cap;
      if (!mins && cap && (status === 'HD' || status === 'HL')) worked = Math.round(cap / 2);
      if (isOffStatus(status)) worked = 0;
      Object.assign(out, {
        partTime: true, plannedMinutes: cap, payMinutes: cap ? Math.min(worked, cap) : worked,
        logoutMissing: Boolean(login && !logout && !worked && !isOffStatus(status) && date < now.date)
      });
    }
    const working = Boolean(login && !logout);
    // What Admin set comes before leave, roster and login
    const forced = editStatus(edit, recorded);
    if (isOffStatus(forced)) return {
      ...out, code: forced, label: forced === 'A' ? 'Absent' : forced === 'WO' ? 'Week off' : forced === 'H' ? ctx.holidays.get(date) || 'Holiday' : `${edit.leaveType} leave`, login: null, logout: null, loginMin: null, logoutMin: null, minutes: 0, breakMinutes: 0, late: false, lateBy: 0, loginAddress: '', loginMap: '', logoutAddress: '',
      leaveType: forced === 'L' ? edit.leaveType : ''
    };
    // The other half counts as worked, also without a login
    if (forced === 'HL') return { ...out, code: 'HL', label: `Half-day ${edit.leaveType}`, leaveType: edit.leaveType, halfWorked: true };
    if (forced === 'HD') return { ...out, code: 'HD', label: 'Half day', leaveType: '' };
    if (forced === 'P') return { ...out, code: 'P', label: working && date === now.date ? 'Working' : 'Present', working: working && date === now.date, leaveType: '' };
    if (lr && !lr.halfDay) return { ...out, code: 'L', label: `${lr.leaveType} leave` };
    if (tl) {
      // Trainer leave marked with a type: Week Off counts as a week off, ML as medical leave
      if (isWeekOffType(tl.leaveType)) return { ...out, code: 'WO', label: 'Week off' };
      return { ...out, code: 'L', label: tl.leaveType || 'Leave (trainer)', leaveType: tl.leaveType || 'Trainer leave' };
    }
    // Leave marked on the HR attendance desk (not when the person worked that day)
    const nameKey = rosterNameKey(emp.name);
    const hl = !login && (ctx.hrLeaveBy?.get(nameKey) || []).find((l) => l.from <= date && date <= l.to);
    if (hl) {
      if (isWeekOffType(hl.type)) return { ...out, code: 'WO', label: 'Week off' };
      // "Loss of Pay (LOP)" / unpaid leave marked on the HR desk → unpaid in payroll
      const unpaid = /loss\s*of\s*pay|\blop\b|unpaid/i.test(hl.type);
      if (/half/i.test(hl.type)) return { ...out, code: 'HL', label: hl.type, leaveType: hl.type, unpaid };
      return { ...out, code: 'L', label: hl.type, leaveType: hl.type, unpaid };
    }
    if (ctx.holidays.has(date) && !login) return { ...out, code: 'H', label: ctx.holidays.get(date) || 'Holiday' };
    // Roster first: a week off / leave set on the roster for that day; a roster that has
    // the day as a working day overrides the default weekly off. No roster for the
    // day → the leave policy's weekly off (Sunday).
    const rd = ctx.rosters ? rosterDay(ctx.rosters.get(nameKey), date) : { explicit: false };
    if (rd.explicit && !login) {
      if (rd.kind === 'Week Off') return { ...out, code: 'WO', label: 'Week off (roster)' };
      if (rd.kind === 'On Leave') return { ...out, code: 'L', label: `${rd.leaveType || 'Leave'} (roster)`, leaveType: rd.leaveType || 'Leave', unpaid: /loss\s*of\s*pay|\blop\b|unpaid/i.test(rd.leaveType || '') };
    }
    if (!rd.explicit && (policy.weeklyOff || []).includes(weekdayOf(date)) && !login) return { ...out, code: 'WO', label: 'Week off' };
    if (login) {
      if (lr && lr.halfDay) return { ...out, code: 'HL', label: `Half-day ${lr.leaveType}`, working };
      if (!partTime && !working && mins > 0 && mins < (policy.halfDayMinutes || 240)) return { ...out, code: 'HD', label: 'Half day', working };
      return { ...out, code: 'P', label: working ? 'Working' : 'Present', working };
    }
    if (lr && lr.halfDay) return { ...out, code: 'HL', label: `Half-day ${lr.leaveType}` };
    if (date > now.date) return { ...out, code: '', label: '' };
    if (date === now.date && (startMin === null || now.min < startMin + (policy.graceMin || 0))) return { ...out, code: 'NY', label: 'Not yet in' };
    return { ...out, code: 'A', label: 'Absent' };
  }

  // ---- who am I / what may I see ----
  router.get('/staff-desk/me', async (req, res) => {
    try {
      const m = await me(req);
      const policy = await loadPolicy();
      res.json({ me: m, scope: viewScope(m), canOpenDesk: viewScope(m) !== 'self', isHrApprover: isHrApprover(m), canEditPolicy: isHrApprover(m), usesTrainerLeave: m.dept === 'training', policy, deptLabels: DEPT_LABEL, payroll: payrollAccess(m) });
    } catch (e) { fail(res, e); }
  });

  router.get('/staff-desk/policy', async (req, res) => {
    try { res.json(await loadPolicy()); } catch (e) { fail(res, e); }
  });

  router.put('/staff-desk/policy', async (req, res) => {
    try {
      const m = await me(req);
      if (!isHrApprover(m)) throw httpErr(403, 'Only HR heads, Admin or Leadership can change the leave policy.');
      const b = req.body || {};
      const types = (Array.isArray(b.types) ? b.types : []).map((t) => ({
        code: String(t.code || '').trim().toUpperCase().slice(0, 6), name: String(t.name || '').trim().slice(0, 40),
        perYear: t.perYear === null || t.perYear === '' || t.perYear === undefined ? null : Math.max(0, Math.min(365, Number(t.perYear) || 0))
      })).filter((t) => t.code && t.name);
      if (!types.length) throw httpErr(400, 'Add at least one leave type');
      const value = {
        types,
        allowHalfDay: b.allowHalfDay !== false,
        weeklyOff: (Array.isArray(b.weeklyOff) ? b.weeklyOff : []).filter((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].includes(d)),
        holidays: (Array.isArray(b.holidays) ? b.holidays : []).filter((h) => isDate(h?.date)).map((h) => ({ date: h.date, name: String(h.name || 'Holiday').slice(0, 60) })).sort((x, y) => (x.date < y.date ? -1 : 1)),
        officeStartMin: Math.max(0, Math.min(1439, Number(b.officeStartMin) || DEFAULT_POLICY.officeStartMin)),
        graceMin: Math.max(0, Math.min(180, Number(b.graceMin) || 0)),
        halfDayMinutes: Math.max(30, Math.min(720, Number(b.halfDayMinutes) || DEFAULT_POLICY.halfDayMinutes))
      };
      await AppSetting.findOneAndUpdate({ key: POLICY_KEY }, { $set: { value, updatedBy: m.name } }, { upsert: true });
      res.json(value);
    } catch (e) { fail(res, e); }
  });

  // ---- attendance ----
  router.get('/staff-desk/day', async (req, res) => {
    try {
      const m = await me(req);
      const date = isDate(req.query.date) ? req.query.date : zonedParts().date;
      const employees = await employeesFor(m);
      const ctx = await dayContext(employees, date, date);
      const rows = employees.map((e) => ({ ...e, deptLabel: DEPT_LABEL[e.dept] || e.dept, ...dayStatus(e, date, ctx) }));
      res.json({ date, scope: viewScope(m), rows });
    } catch (e) { fail(res, e); }
  });

  router.get('/staff-desk/log', async (req, res) => {
    try {
      const m = await me(req);
      const today = zonedParts().date;
      let from = isDate(req.query.from) ? req.query.from : addDays(today, -6);
      let to = isDate(req.query.to) ? req.query.to : today;
      if (to < from) [from, to] = [to, from];
      if ((new Date(to) - new Date(from)) / 864e5 > 62) from = addDays(to, -62);
      let employees = await employeesFor(m);
      if (req.query.email) employees = employees.filter((e) => e.email === norm(req.query.email));
      const ctx = await dayContext(employees, from, to);
      const rows = [];
      for (let d = to; d >= from; d = addDays(d, -1)) {
        for (const e of employees) {
          const s = dayStatus(e, d, ctx);
          if (s.login || s.edited || ['L', 'HL', 'A'].includes(s.code)) rows.push({ ...e, deptLabel: DEPT_LABEL[e.dept] || e.dept, ...s });
        }
      }
      res.json({ from, to, rows: rows.slice(0, 3000) });
    } catch (e) { fail(res, e); }
  });

  router.get('/staff-desk/register', async (req, res) => {
    try {
      const m = await me(req);
      const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : zonedParts().date.slice(0, 7);
      const from = `${month}-01`;
      const [y, mo] = month.split('-').map(Number);
      const to = `${month}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
      const employees = await employeesFor(m);
      const ctx = await dayContext(employees, from, to);
      const dates = [];
      for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
      const now = zonedParts();
      const rows = employees.map((e) => {
        const days = dates.map((d) => { const s = dayStatus(e, d, ctx, now); return { code: s.code, late: s.late, label: s.label, ...(s.edited ? { edited: true } : {}) }; });
        const t = { P: 0, HD: 0, HL: 0, L: 0, A: 0, late: 0 };
        days.forEach((x) => { if (t[x.code] !== undefined) t[x.code] += 1; if (x.late) t.late += 1; });
        return { ...e, deptLabel: DEPT_LABEL[e.dept] || e.dept, days, totals: { ...t, present: t.P + t.HD * 0.5 + t.HL * 0.5, leave: t.L + t.HL * 0.5 } };
      });
      res.json({ month, dates, rows, holidays: ctx.policy.holidays.filter((h) => h.date >= from && h.date <= to), weeklyOff: ctx.policy.weeklyOff });
    } catch (e) { fail(res, e); }
  });

  // ---- Trainer dashboards: one month of every trainer in view (Head: all · Manager / TL: own
  // team · Trainer: self). Same day rules as the register above, so both always agree. ----
  router.get('/trainer/attendance-summary', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const now = zonedParts();
      const thisMonth = now.date.slice(0, 7);
      const asked = String(req.query.month || '');
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
      const from = `${month}-01`;
      const [y, mo] = month.split('-').map(Number);
      const monthEnd = `${month}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
      const to = monthEnd < now.date ? monthEnd : now.date; // nothing to count after today

      const { list } = await trainerScope(req);
      // The login gives the email attendance is saved under, and the role (part-time or not)
      const staff = (await activeStaff()).filter((u) => deptOf(u) === 'training' || deptOf(u) === 'leadership' || deptOf(u) === 'admin');
      const byEmail = new Map(staff.map((u) => [norm(u.email), u]));
      const byName = new Map();
      staff.forEach((u) => { const k = rosterNameKey(u.name); byName.set(k, byName.has(k) ? null : u); }); // null = two people with this name
      const people = new Map(); // one row per person, even with two trainer records
      for (const t of list) {
        const user = byEmail.get(norm(t.email)) || byName.get(rosterNameKey(t.trainerName)) || null;
        const key = user ? norm(user.email) : t.trainerId;
        const had = people.get(key);
        if (had) { had.ids.push(t.trainerId); continue; }
        people.set(key, { ids: [t.trainerId], t, user, emp: { email: norm(user?.email || t.email), name: user?.name || t.trainerName, role: user?.role || t.role || '' } });
      }
      const rows = [...people.values()];
      const emails = rows.map((r) => r.emp.email).filter(Boolean);
      const [members, ctx, registers, users, pay, first] = await Promise.all([
        TeamMember.find({ departmentCode: 'ACAD' }).select('name role workMode').lean(), // online (WFH) / offline (academy)
        dayContext(rows.map((r) => r.emp), from, to),
        ClassAttendance.find({ date: { $gte: from, $lte: to } }).select('trainerId trainerName').lean(),
        User.find({ email: { $in: emails } }).select('email createdAt profile.dateOfJoining').lean(),
        SalaryStructure.find({ email: { $in: emails } }).select('email joiningDate').lean().catch(() => []),
        // Login attendance did not exist before this day: nobody was absent then
        Attendance.findOne({}).sort({ date: 1 }).select('date').lean()
      ]);
      const recordsFrom = first?.date || now.date;
      const memberBy = new Map(members.map((m) => [rosterNameKey(m.name), m]));
      const userBy = new Map(users.map((u) => [norm(u.email), u]));
      const payBy = new Map(pay.map((p) => [norm(p.email), p]));
      // Registers by trainer ID, else by name (saved under an older ID of the same person)
      const rowById = new Map(rows.flatMap((r) => r.ids.map((x) => [x, r])));
      const rowByName = new Map(rows.map((r) => [rosterNameKey(r.t.trainerName), r]));
      const classes = new Map();
      registers.forEach((c) => {
        const r = rowById.get(c.trainerId) || rowByName.get(rosterNameKey(c.trainerName));
        if (r) classes.set(r, (classes.get(r) || 0) + 1);
      });

      const out = rows.map((r) => {
        const { ids, t, user, emp } = r;
        const member = memberBy.get(rosterNameKey(emp.name)) || memberBy.get(rosterNameKey(t.trainerName));
        const row = {
          role: isPartTimeRole(member?.role) ? member.role : emp.role, workMode: member?.workMode || '',
          trainerId: t.trainerId, ids, trainerName: t.trainerName || emp.name, branch: t.branchName || user?.branch || '', shift: t.shift || '', hasLogin: Boolean(user),
          classesMarked: classes.get(r) || 0,
          present: 0, halfDays: 0, absent: 0, leave: 0, weekOff: 0, holidays: 0, late: 0,
          absentDates: [], leaveDates: [], halfDates: [], logoutMissingDates: [], attendancePct: null, today: ''
        };
        const u = userBy.get(emp.email);
        const joined = [payBy.get(emp.email)?.joiningDate, u?.profile?.dateOfJoining].find(isDate) || (u?.createdAt ? zonedParts(new Date(u.createdAt)).date : '');
        for (let d = from; d <= to; d = addDays(d, 1)) {
          const s = dayStatus(emp, d, ctx, now);
          if (d === now.date) row.today = s.code === 'A' && !s.edited ? (user ? 'Not logged in' : '') : s.label;
          // Not absent before joining, without a staff login, or while today is still running
          const countAbsent = s.edited || (user && d < now.date && d >= recordsFrom && !(joined && d < joined));
          if (s.code === 'P') row.present += 1;
          else if (s.code === 'HD') { row.present += 0.5; row.absent += 0.5; row.halfDays += 1; row.halfDates.push(d); }
          else if (s.code === 'HL') { row.present += 0.5; row.leave += 0.5; row.halfDays += 1; row.leaveDates.push(d); }
          else if (s.code === 'L') { row.leave += 1; row.leaveDates.push(d); }
          else if (s.code === 'WO') row.weekOff += 1;
          else if (s.code === 'H') row.holidays += 1;
          else if (s.code === 'A' && countAbsent) { row.absent += 1; row.absentDates.push(d); }
          if (s.late) row.late += 1;
          if (s.login && !s.logout && d < now.date) row.logoutMissingDates.push(d);
        }
        const due = row.present + row.absent;
        if (due) row.attendancePct = Math.round((row.present / due) * 100);
        return row;
      }).sort((a, b) => a.trainerName.localeCompare(b.trainerName));
      res.json({ month, from, to, isCurrent: month === thisMonth, recordsFrom, rows: out });
    } catch (e) { fail(res, e); }
  });

  // ---- Admin corrects one employee's day (present / absent, login, logout, break, late) ----
  async function editTarget(req, email, date) {
    const m = await me(req);
    if (!isPayrollAdmin(m)) throw httpErr(403, 'Only Admin can edit attendance.');
    if (!isDate(date) || Number.isNaN(new Date(date).getTime())) throw httpErr(400, 'Choose a valid date');
    if (date > zonedParts().date) throw httpErr(400, 'Attendance of a future date cannot be edited.');
    const employees = await employeesFor(m);
    const emp = employees.find((e) => e.email === norm(email));
    if (!emp) throw httpErr(404, 'Employee not found');
    if (emp.email === m.email) throw httpErr(403, 'You cannot edit your own attendance. Another Admin has to do it.');
    const nameKey = rosterNameKey(emp.name);
    return { m, emp, nameKey, nameUnique: employees.filter((e) => rosterNameKey(e.name) === nameKey).length === 1 };
  }

  // What Admin can set for a day: [value, label]. Leave values carry the type: "L:ML", "HL:LOP"
  function editChoices(policy, usedTypes = []) {
    const types = [...policy.types];
    usedTypes.forEach((code) => { if (code && !types.some((t) => t.code === code)) types.push({ code, name: `${code} leave` }); }); // removed from the policy since
    const nameOf = (t) => t.name.replace(/\s*\([^)]*\)\s*$/, '') || t.code; // without the explanation in brackets
    return [
      ['P', 'Present'], ['HD', 'Half day'], ['A', 'Absent'], ['WO', 'Week off'], ['H', 'Holiday'],
      ...types.map((t) => [`L:${t.code}`, `${nameOf(t)} (${t.code}), ${isMedicalLeave(t.code) ? 'paid' : 'unpaid'}`]),
      ...types.map((t) => [`HL:${t.code}`, `Half-day ${nameOf(t)} (${t.code}), ${isMedicalLeave(t.code) ? 'paid' : 'unpaid'}`])
    ];
  }
  const choiceOf = (doc) => (doc.leaveType ? `${doc.status}:${doc.leaveType}` : doc.status);

  // What is stored for one corrected day: only the values that differ from the automatic record
  function editFields(b, auto, date, choices) {
    const set = { status: '', leaveType: '', loginMin: null, logoutMin: null, breakMinutes: null, breakBase: 0, late: '' };
    if (b.reset) return set;
    const time = (v, label) => {
      if (v === '' || v === null || v === undefined) return null;
      const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v));
      if (!t) throw httpErr(400, `Enter a valid ${label} time`);
      return Number(t[1]) * 60 + Number(t[2]);
    };
    if (b.status && !choices.some(([k]) => k === b.status)) throw httpErr(400, 'Choose an attendance option from the list.');
    if (!['', 'yes', 'no'].includes(b.late || '')) throw httpErr(400, 'Choose a valid late option');
    [set.status, set.leaveType = ''] = String(b.status || '').split(':');
    if (isOffStatus(set.status)) return set;
    const login = time(b.login, 'login'), logout = time(b.logout, 'logout');
    const noBreak = b.breakMinutes === '' || b.breakMinutes === null || b.breakMinutes === undefined;
    const brk = noBreak ? null : Number(b.breakMinutes);
    if (brk !== null && (!Number.isInteger(brk) || brk < 0 || brk > 720)) throw httpErr(400, 'Break must be 0 to 720 whole minutes');
    if (login !== null && login !== auto.loginMin) set.loginMin = login;
    if (logout !== null && logout !== auto.logoutMin) set.logoutMin = logout;
    if (brk !== null && brk !== auto.breakMinutes) { set.breakMinutes = brk; set.breakBase = auto.breakMinutes; }
    set.late = b.late || '';
    const inMin = set.loginMin ?? auto.loginMin, outMin = set.logoutMin ?? auto.logoutMin, brkMin = set.breakMinutes ?? auto.breakMinutes;
    const now = zonedParts();
    if (date === now.date && Math.max(set.loginMin ?? 0, set.logoutMin ?? 0) > now.min) throw httpErr(400, 'The time cannot be later than now.');
    if (set.logoutMin !== null && inMin === null) throw httpErr(400, 'Enter the login time too.');
    if ((set.loginMin !== null || set.logoutMin !== null) && outMin !== null && outMin <= inMin) throw httpErr(400, 'Logout must be after login.');
    if (set.breakMinutes !== null && inMin !== null && outMin !== null && brkMin > outMin - inMin) throw httpErr(400, 'Break is longer than the time between login and logout.');
    return set;
  }
  const editOut = (doc) => (isActiveEdit(doc) ? { status: choiceOf(doc), loginMin: doc.loginMin, logoutMin: doc.logoutMin, breakMinutes: doc.breakMinutes, late: doc.late, note: doc.note, editedBy: doc.editedBy, editedAt: doc.editedAt } : null);
  const payrollNoteFor = (month, slip, sheet) => (slip && slip.status !== 'draft'
    ? `The ${month} payslip is already ${slip.status}, so this edit will not change it.`
    : sheet ? `The ${month} payroll uses the uploaded attendance sheet for this employee, so this edit will not change the salary.`
      : slip ? `A draft ${month} payslip exists. Recalculate it in Payroll to use this edit.` : '');

  // Current day, the automatic day (without the edit), the edit itself, and what it means for payroll
  // prev: the view loaded just before saving. Only the edit itself changed, so the rest is reused.
  async function editView(emp, date, prev = null) {
    const month = date.slice(0, 7);
    const [ctx, doc, slip, sheet] = await Promise.all([
      prev ? loadAttendanceEdits(date, date).then((edits) => ({ ...prev.ctx, edits })) : dayContext([emp], date, date),
      AttendanceEdit.findOne({ email: emp.email, date }).lean(),
      prev ? prev.slip : timed('payslip', Payslip.findOne({ email: emp.email, month }).select('status').lean()),
      prev ? prev.sheet : timed('uploaded sheet', AttendanceSheet.findOne({ month, 'columns.email': emp.email }).select('_id').lean())
    ]);
    const payrollNote = payrollNoteFor(month, slip, sheet);
    const view = {
      employee: { email: emp.email, name: emp.name, role: emp.role, branch: emp.branch, deptLabel: DEPT_LABEL[emp.dept] || emp.dept },
      day: dayStatus(emp, date, ctx), automatic: dayStatus(emp, date, { ...ctx, edits: null }),
      edit: editOut(doc), choices: editChoices(ctx.policy, [doc?.leaveType]),
      history: [...(doc?.history || [])].reverse().slice(0, 10).map((h) => ({ ...h, status: choiceOf(h) })), payrollNote
    };
    return { view, loaded: { ctx, slip, sheet } };
  }

  router.get('/staff-desk/attendance-edit', async (req, res) => {
    try {
      const date = String(req.query.date || '');
      const { emp } = await editTarget(req, req.query.email, date);
      res.json((await editView(emp, date)).view);
    } catch (e) { fail(res, e); }
  });

  router.put('/staff-desk/attendance-edit', async (req, res) => {
    try {
      const b = req.body || {};
      const date = String(b.date || '');
      const { m, emp, nameKey, nameUnique } = await editTarget(req, b.email, date);
      const before = await editView(emp, date);
      const { automatic: auto, edit: existing } = before.view;
      const set = editFields(b, auto, date, before.view.choices);
      if (!b.reset && !isActiveEdit(set) && !existing) throw httpErr(400, 'Nothing has been changed.');
      const note = String(b.note || '').trim().slice(0, 300);
      const at = new Date();
      const { breakBase, ...change } = set;
      await AttendanceEdit.findOneAndUpdate(
        { email: emp.email, date },
        {
          $set: { ...set, employeeName: emp.name, nameKey, nameUnique, note: b.reset ? '' : note, editedBy: m.name, editedAt: at },
          $push: { history: { $each: [{ by: m.name, byEmail: m.email, at, action: b.reset ? 'restored' : 'edited', ...change, note }], $slice: -50 } }
        },
        { upsert: true, runValidators: true }
      );
      const { view } = await editView(emp, date, before.loaded);
      AuditLog.create({
        user: m.name, action: b.reset ? 'Attendance restored to automatic' : 'Attendance edited', category: 'Attendance',
        details: `${emp.name} (${emp.email}) · ${date} · ${auto.label || 'No record'} → ${view.day.label || 'No record'}${note ? ` · ${note}` : ''}`
      }).catch(() => {});
      res.json(view);
    } catch (e) { fail(res, e); }
  });

  // ---- Admin corrects one employee's whole month in one go (Attendance Sheet → Edit on the row) ----
  async function monthTarget(req, email, monthIn) {
    const month = String(monthIn || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw httpErr(400, 'Choose a valid month');
    const from = `${month}-01`;
    const t = await editTarget(req, email, from);
    const [y, mo] = month.split('-').map(Number);
    const monthEnd = `${month}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
    const today = zonedParts().date;
    const to = monthEnd < today ? monthEnd : today; // future days cannot be edited
    const [ctx, docs, slip, sheet] = await Promise.all([
      dayContext([t.emp], from, to),
      AttendanceEdit.find({ email: t.emp.email, date: { $gte: from, $lte: to } }).select('-history').lean(),
      Payslip.findOne({ email: t.emp.email, month }).select('status').lean(),
      AttendanceSheet.findOne({ month, 'columns.email': t.emp.email }).select('_id').lean()
    ]);
    const editBy = new Map(docs.map((d) => [d.date, d]));
    const now = zonedParts();
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const day = dayStatus(t.emp, d, ctx, now), auto = dayStatus(t.emp, d, { ...ctx, edits: null }, now);
      days.push({
        date: d, code: day.code, label: day.label, edit: editOut(editBy.get(d)),
        automatic: { code: auto.code, label: auto.label, loginMin: auto.loginMin, logoutMin: auto.logoutMin, breakMinutes: auto.breakMinutes, late: auto.late }
      });
    }
    const { emp } = t;
    return { ...t, month, days, choices: editChoices(ctx.policy, docs.map((d) => d.leaveType)), employee: { email: emp.email, name: emp.name, role: emp.role, branch: emp.branch, deptLabel: DEPT_LABEL[emp.dept] || emp.dept }, payrollNote: payrollNoteFor(month, slip, sheet) };
  }

  router.get('/staff-desk/attendance-edit/month', async (req, res) => {
    try {
      const { month, days, choices, employee, payrollNote } = await monthTarget(req, req.query.email, req.query.month);
      res.json({ month, days, choices, employee, payrollNote });
    } catch (e) { fail(res, e); }
  });

  // { email, month, note, days: [{ date, status, login, logout, breakMinutes, late }] } — only the changed days.
  // Every day is checked first: one wrong day and nothing is saved.
  router.put('/staff-desk/attendance-edit/month', async (req, res) => {
    try {
      const b = req.body || {};
      const { m, emp, nameKey, nameUnique, month, days, choices, employee, payrollNote } = await monthTarget(req, b.email, b.month);
      const dayBy = new Map(days.map((d) => [d.date, d]));
      const note = String(b.note || '').trim().slice(0, 300);
      const at = new Date();
      const wrong = {}, writes = new Map(), log = [];
      for (const x of Array.isArray(b.days) ? b.days : []) {
        const date = String(x?.date || '');
        const day = dayBy.get(date);
        if (!day) throw httpErr(400, `${date || 'A day'} cannot be edited in ${month}.`);
        try {
          const set = editFields(x, day.automatic, date, choices);
          const active = isActiveEdit(set);
          if (!active && !day.edit) continue; // same as the automatic record
          const { breakBase, ...change } = set;
          const dayNote = active ? note || day.edit?.note || '' : '';
          writes.set(date, {
            updateOne: {
              filter: { email: emp.email, date },
              update: {
                $set: { ...set, employeeName: emp.name, nameKey, nameUnique, note: dayNote, editedBy: m.name, editedAt: at },
                $push: { history: { $each: [{ by: m.name, byEmail: m.email, at, action: active ? 'edited' : 'restored', ...change, note }], $slice: -50 } }
              },
              upsert: true
            }
          });
          log.push(`${date.slice(8)} ${day.label || 'No record'} → ${active ? choices.find(([k]) => k === choiceOf(set))?.[1] || 'times changed' : 'automatic'}`);
        } catch (e) {
          if (e.status !== 400) throw e;
          wrong[date] = e.message;
        }
      }
      const bad = Object.keys(wrong);
      if (bad.length) return res.status(400).json({ error: `Nothing was saved. Correct ${bad.length === 1 ? 'the marked day' : `the ${bad.length} marked days`} and save again.`, days: wrong });
      if (!writes.size) throw httpErr(400, 'Nothing has been changed.');
      await AttendanceEdit.bulkWrite([...writes.values()]);
      AuditLog.create({
        user: m.name, action: 'Monthly attendance edited', category: 'Attendance',
        details: `${emp.name} (${emp.email}) · ${month} · ${log.join(', ')}${note ? ` · ${note}` : ''}`
      }).catch(() => {});
      res.json({ employee, month, saved: writes.size, payrollNote });
    } catch (e) { fail(res, e); }
  });

  // ---- leave ----
  const leaveView = (l) => ({
    id: String(l._id), email: l.email, employeeName: l.employeeName, department: l.department, deptLabel: DEPT_LABEL[l.department] || l.department,
    role: l.role, branch: l.branch, leaveType: l.leaveType, from: l.from, to: l.to, halfDay: l.halfDay, days: l.days, reason: l.reason,
    status: l.status, headDecision: l.headDecision, hrDecision: l.hrDecision, createdAt: l.createdAt
  });

  async function balancesFor(emails, year, policy) {
    const list = await LeaveRequest.find({ email: { $in: emails }, status: { $in: ['approved', 'pending_head', 'pending_hr'] }, from: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }).lean();
    const out = {};
    for (const e of emails) out[e] = Object.fromEntries(policy.types.map((t) => [t.code, { name: t.name, perYear: t.perYear, used: 0, pending: 0, remaining: t.perYear }]));
    for (const l of list) {
      const b = out[l.email]?.[l.leaveType];
      if (!b) continue;
      if (l.status === 'approved') b.used += l.days; else b.pending += l.days;
    }
    for (const e of emails) for (const b of Object.values(out[e])) if (b.perYear !== null && b.perYear !== undefined) b.remaining = Math.max(0, b.perYear - b.used - b.pending);
    return out;
  }

  router.get('/staff-desk/balances', async (req, res) => {
    try {
      const m = await me(req);
      const year = /^\d{4}$/.test(String(req.query.year || '')) ? req.query.year : zonedParts().date.slice(0, 4);
      const policy = await loadPolicy();
      const employees = req.query.mine ? [{ email: m.email, name: m.name, dept: m.dept, role: m.role, branch: m.branch }] : await employeesFor(m);
      const bal = await balancesFor(employees.map((e) => e.email), year, policy);
      res.json({ year, types: policy.types, rows: employees.map((e) => ({ ...e, deptLabel: DEPT_LABEL[e.dept] || e.dept, balance: bal[e.email] })) });
    } catch (e) { fail(res, e); }
  });

  router.get('/staff-desk/leaves', async (req, res) => {
    try {
      const m = await me(req);
      const view = String(req.query.view || 'mine');
      let list;
      if (view === 'mine') {
        list = await LeaveRequest.find({ email: m.email }).sort({ from: -1 }).limit(200).lean();
      } else {
        const scope = viewScope(m);
        const q = {};
        if (scope === 'department') q.department = m.dept;
        if (scope === 'self') q.email = m.email;
        if (view === 'approvals') q.status = { $in: ['pending_head', 'pending_hr'] };
        else if (req.query.status) q.status = String(req.query.status);
        list = await LeaveRequest.find(q).sort({ createdAt: -1 }).limit(500).lean();
        if (view === 'approvals') {
          list = list.filter((l) => norm(l.email) !== m.email && (
            (l.status === 'pending_head' && canHeadApprove(m, l)) || (l.status === 'pending_hr' && isHrApprover(m))
          ));
        }
      }
      // Trainers' leave (their own flow) shown alongside, read-only
      let trainerLeaves = [];
      if (view === 'all' && viewScope(m) !== 'self' && (viewScope(m) === 'all' || m.dept === 'training')) {
        const ts = await Trainer.find({ 'leaves.0': { $exists: true } }).select('trainerName email branchName leaves').lean();
        trainerLeaves = ts.flatMap((t) => (t.leaves || []).map((l) => ({
          id: `t-${t.email}-${l.from}`, employeeName: t.trainerName, email: t.email || '', department: 'training', deptLabel: 'Training',
          branch: t.branchName || '', leaveType: 'Trainer leave', from: l.from, to: l.to || l.from, days: null, reason: l.reason || '',
          status: l.status === 'rejected' ? 'rejected' : l.status === 'pending' ? 'pending_head' : 'approved', trainerFlow: true,
          headDecision: l.decidedBy ? { by: l.decidedBy, at: l.decidedAt, note: l.decisionNote } : null, createdAt: l.createdAt
        }))).sort((a, b) => (a.from < b.from ? 1 : -1)).slice(0, 300);
      }
      res.json({ leaves: list.map(leaveView), trainerLeaves });
    } catch (e) { fail(res, e); }
  });

  router.post('/staff-desk/leaves', async (req, res) => {
    try {
      const m = await me(req);
      if (m.dept === 'training' && !isHead(m)) throw httpErr(400, 'Trainers apply for leave from their Trainer dashboard (Shift & Leave).');
      const b = req.body || {};
      const policy = await loadPolicy();
      const type = policy.types.find((t) => t.code === String(b.leaveType || '').toUpperCase());
      if (!type) throw httpErr(400, 'Choose a leave type');
      const from = String(b.from || ''), to = String(b.to || b.from || '');
      if (!isDate(from) || !isDate(to) || to < from) throw httpErr(400, 'Choose valid From and To dates');
      const halfDay = policy.allowHalfDay && from === to && ['first', 'second'].includes(b.halfDay) ? b.halfDay : '';
      const days = leaveDays(policy, from, to, halfDay);
      if (days <= 0) throw httpErr(400, 'Those dates are only week-offs / holidays — no leave needed.');
      const reason = String(b.reason || '').trim().slice(0, 500);
      if (!reason) throw httpErr(400, 'Please give a reason');
      const clash = await LeaveRequest.findOne({ email: m.email, status: { $in: ['approved', 'pending_head', 'pending_hr'] }, from: { $lte: to }, to: { $gte: from } }).lean();
      if (clash) throw httpErr(409, `You already have leave from ${clash.from} to ${clash.to} (${clash.status.replace('_', ' ')}).`);
      if (type.perYear !== null && type.perYear !== undefined) {
        const bal = (await balancesFor([m.email], from.slice(0, 4), policy))[m.email][type.code];
        if (days > bal.remaining) throw httpErr(400, `Only ${bal.remaining} day(s) of ${type.name} left this year. Apply the rest as Loss of Pay.`);
      }
      // A head with nobody above them in the department goes straight to HR
      const status = isHead(m) || isOrg(m) ? 'pending_hr' : 'pending_head';
      const l = await LeaveRequest.create({
        email: m.email, userId: m.id, employeeName: m.name, department: m.dept, role: m.role, branch: m.branch,
        leaveType: type.code, from, to, halfDay, days, reason, status,
        history: [{ by: m.name, byEmail: m.email, at: new Date(), action: 'applied', note: reason }]
      });
      notify({
        audience: status === 'pending_hr' ? 'hr' : m.dept, type: 'leave',
        title: `Leave request: ${m.name}`, message: `${type.name} · ${from}${to !== from ? ` to ${to}` : ''} (${days} day${days === 1 ? '' : 's'}) — waiting for ${status === 'pending_hr' ? 'HR' : 'reporting head'} approval.`,
        createdBy: m.name
      });
      res.status(201).json(leaveView(l.toObject()));
    } catch (e) { fail(res, e); }
  });

  router.post('/staff-desk/leaves/:id/decision', async (req, res) => {
    try {
      const m = await me(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid leave');
      const l = await LeaveRequest.findById(req.params.id);
      if (!l) throw httpErr(404, 'Leave request not found');
      if (norm(l.email) === m.email) throw httpErr(403, 'You cannot approve your own leave.');
      const action = req.body?.action === 'reject' ? 'reject' : 'approve';
      const note = String(req.body?.note || '').slice(0, 300);
      const d = { by: m.name, byEmail: m.email, at: new Date(), note, action };
      if (l.status === 'pending_head') {
        if (!canHeadApprove(m, l)) throw httpErr(403, 'Only the reporting head of this department can approve this step.');
        l.headDecision = d;
        // An HR approver at the head step completes both steps
        l.status = action === 'reject' ? 'rejected' : isHrApprover(m) ? 'approved' : 'pending_hr';
        if (action === 'approve' && isHrApprover(m)) l.hrDecision = d;
      } else if (l.status === 'pending_hr') {
        if (!isHrApprover(m)) throw httpErr(403, 'Only HR heads, Admin or Leadership give the final approval.');
        l.hrDecision = d;
        l.status = action === 'reject' ? 'rejected' : 'approved';
      } else throw httpErr(409, `This leave is already ${l.status.replace('_', ' ')}.`);
      l.history.push(d);
      await l.save();
      notify({
        audience: l.department, recipientName: l.employeeName, type: 'leave',
        title: `Leave ${l.status === 'approved' ? 'approved' : l.status === 'rejected' ? 'rejected' : 'approved by head'}: ${l.employeeName}`,
        message: `${l.leaveType} · ${l.from}${l.to !== l.from ? ` to ${l.to}` : ''} — ${l.status === 'pending_hr' ? 'now waiting for HR' : l.status} by ${m.name}${note ? `: ${note}` : ''}`,
        createdBy: m.name
      });
      if (l.status === 'pending_hr') notify({ audience: 'hr', type: 'leave', title: `Leave to approve: ${l.employeeName}`, message: `${l.leaveType} · ${l.from}${l.to !== l.from ? ` to ${l.to}` : ''} — approved by ${m.name}, waiting for HR.`, createdBy: m.name });
      res.json(leaveView(l.toObject()));
    } catch (e) { fail(res, e); }
  });

  router.post('/staff-desk/leaves/:id/cancel', async (req, res) => {
    try {
      const m = await me(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'Invalid leave');
      const l = await LeaveRequest.findById(req.params.id);
      if (!l) throw httpErr(404, 'Leave request not found');
      const own = norm(l.email) === m.email;
      if (!own && !isHrApprover(m)) throw httpErr(403, 'Only the employee or HR can cancel this leave.');
      if (['rejected', 'cancelled'].includes(l.status)) throw httpErr(409, `This leave is already ${l.status}.`);
      if (own && l.status === 'approved' && l.from <= zonedParts().date) throw httpErr(400, 'Leave that has already started can only be cancelled by HR.');
      l.status = 'cancelled';
      l.history.push({ by: m.name, byEmail: m.email, at: new Date(), action: 'cancelled', note: String(req.body?.note || '').slice(0, 300) });
      await l.save();
      res.json(leaveView(l.toObject()));
    } catch (e) { fail(res, e); }
  });

  // Payroll (salary structures, monthly runs, payslips) — uses this desk's attendance engine
  registerPayrollRoutes(router, { me, dayContext, dayStatus, deptOf, DEPT_LABEL, notify });
  // HR Portal: IJP, Grievance, Increments
  registerHrPortalRoutes(router, { me, notify, isOrg, DEPT_LABEL, hrPerformanceFor });
}
