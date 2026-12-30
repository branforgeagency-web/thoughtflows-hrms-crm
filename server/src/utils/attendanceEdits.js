import AttendanceEdit from '../models/AttendanceEdit.js';
import { rosterNameKey } from './rosterDays.js';

// ---------------------------------------------------------------------------
// Admin attendance corrections, laid over the automatic login / logout record.
// Used by the attendance sheet + payroll (staffdesk.js) and by the HR / trainer
// attendance lists (api.js), so every screen shows the same corrected day.
// ---------------------------------------------------------------------------
const norm = (s) => String(s || '').trim().toLowerCase();
const has = (v) => v !== null && v !== undefined;

export const timeOnDate = (date, min) => new Date(new Date(`${date}T00:00:00+05:30`).getTime() + min * 60000);
export const isActiveEdit = (e) => Boolean(e && (e.status || e.late || has(e.loginMin) || has(e.logoutMin) || has(e.breakMinutes)));

// → find({ email, name }, date): the edit for that person and day, or null
export async function loadAttendanceEdits(from, to) {
  const list = (await AttendanceEdit.find({ date: { $gte: from, $lte: to } }).select('-history').lean()).filter(isActiveEdit);
  const byEmail = new Map(), byName = new Map();
  for (const e of list) {
    byEmail.set(`${norm(e.email)}|${e.date}`, e);
    if (e.nameUnique && e.nameKey) byName.set(`${e.nameKey}|${e.date}`, e);
  }
  return {
    list,
    find: ({ email, name }, date) => byEmail.get(`${norm(email)}|${date}`) || byName.get(`${rosterNameKey(name)}|${date}`) || null
  };
}

const loginOf = (a) => a?.loginTime || a?.workStartTime || null;
const logoutOf = (a) => a?.logoutTime || a?.workEndTime || null;

// Days without work. Set earlier in the day, they stop applying when the person really
// logs in after that.
export const isOffStatus = (status) => ['A', 'WO', 'H', 'L'].includes(status);
// The status Admin set
export function editStatus(edit, rec) {
  if (!edit?.status) return '';
  const login = loginOf(rec);
  if (isOffStatus(edit.status) && login && edit.editedAt && new Date(login) > new Date(edit.editedAt)) return '';
  return edit.status;
}

// Attendance record with the corrected login / logout / break (the original is not touched)
export function applyEditToRecord(rec, edit, date) {
  if (!edit || !(has(edit.loginMin) || has(edit.logoutMin) || has(edit.breakMinutes))) return rec;
  const login = has(edit.loginMin) ? timeOnDate(date, edit.loginMin) : loginOf(rec);
  const logout = has(edit.logoutMin) ? timeOnDate(date, edit.logoutMin) : logoutOf(rec);
  const recorded = rec?.breakMinutes || 0;
  const breakMinutes = has(edit.breakMinutes) ? edit.breakMinutes + Math.max(0, recorded - (edit.breakBase || 0)) : recorded;
  const worked = login && logout ? Math.max(0, Math.round((new Date(logout) - new Date(login)) / 60000) - breakMinutes) : 0;
  return {
    ...(rec || {}), loginTime: login, workStartTime: login, logoutTime: logout, workEndTime: logout,
    breakMinutes, workingMinutes: worked, hoursWorked: Math.round(worked / 6) / 10
  };
}

const durationText = (m) => { const h = Math.floor(m / 60), mi = m % 60; return `${h} hr${h === 1 ? '' : 's'} ${mi} min${mi === 1 ? '' : 's'}`; };

const LEAVE_NAMES = { ML: 'Medical Leave (ML)', LOP: 'Loss of Pay (LOP)' };
const leaveInfoOf = (edit, row) => {
  const name = LEAVE_NAMES[edit.leaveType] || `Leave (${edit.leaveType})`;
  return {
    _id: `edit-${edit._id}`, requestedBy: row.employeeName || '', branchName: row.branchName || '', leaveType: edit.status === 'WO' ? 'Week Off' : edit.status === 'HL' ? `Half Day ${name}` : name,
    leaveFrom: row.date, leaveTo: row.date, description: edit.note || '', status: 'approved', source: 'edit'
  };
};

// One row of the HR / trainer attendance lists with the edit applied
export function applyEditToRow(row, edit, today) {
  if (!isActiveEdit(edit)) return row;
  const status = editStatus(edit, row);
  if (isOffStatus(status)) {
    const leave = status === 'WO' || status === 'L';
    return {
      ...row, checkIn: '', checkOut: '', loginTime: null, workStartTime: null, logoutTime: null, workEndTime: null,
      loginLocation: null, loginAddress: '', logoutLocation: null, logoutAddress: '', status: leave ? 'leave' : status === 'H' ? 'holiday' : 'absent',
      breakStartedAt: null, breakLog: [], breakMinutes: 0, breakMinutesTotal: 0, calculatedWorkingMinutes: 0, workingMinutes: 0, hoursWorked: 0,
      durationText: '—', sessionStatus: leave ? 'On Leave' : status === 'H' ? 'Holiday' : 'Absent', leaveInfo: leave ? leaveInfoOf(edit, row) : null, edited: true
    };
  }
  const out = { ...applyEditToRecord(row, edit, row.date), edited: true };
  if (has(edit.breakMinutes)) {
    out.breakMinutesTotal = edit.breakMinutes + Math.max(0, (row.breakMinutesTotal || 0) - (edit.breakBase || 0));
    out.breakLog = [];
  }
  const login = loginOf(out), logout = logoutOf(out);
  if (has(edit.loginMin)) out.checkIn = '';
  if (has(edit.logoutMin)) out.checkOut = '';
  if (login && logout) {
    out.sessionStatus = 'Completed'; out.status = 'out'; out.breakStartedAt = null;
    const worked = Math.max(0, Math.round((new Date(logout) - new Date(login)) / 60000) - (out.breakMinutesTotal ?? out.breakMinutes ?? 0));
    out.calculatedWorkingMinutes = worked; out.durationText = durationText(worked);
  } else if (login && row.date === today) {
    const worked = Math.max(0, Math.round((Date.now() - new Date(login)) / 60000) - (out.breakMinutesTotal || 0));
    out.sessionStatus = 'In Progress'; out.calculatedWorkingMinutes = worked; out.durationText = durationText(worked);
  } else if (login) {
    out.sessionStatus = 'Logout missing'; out.calculatedWorkingMinutes = 0; out.durationText = '—';
  }
  if (status === 'HD' || status === 'HL') { out.sessionStatus = 'Half Day'; out.leaveInfo = status === 'HL' ? leaveInfoOf(edit, row) : null; }
  if (status === 'P') {
    if (!['Completed', 'In Progress'].includes(out.sessionStatus)) out.sessionStatus = 'Present';
    out.leaveInfo = null;
  }
  return out;
}

// Applies every edit to a list of rows in place. `people` ([{ name, email, role,
// branchName }]) also adds edited days that have no login record at all.
export async function applyEditsToRows(rows, { from, to, today, people = [] }) {
  const edits = await loadAttendanceEdits(from, to);
  if (!edits.list.length) return rows;
  const used = new Set();
  rows.forEach((r, i) => {
    const e = edits.find({ email: r.userEmail, name: r.employeeName }, r.date);
    if (!e) return;
    used.add(String(e._id));
    rows[i] = applyEditToRow(r, e, today);
  });
  for (const p of people) {
    for (const x of edits.list) {
      if (used.has(String(x._id)) || edits.find({ email: p.email, name: p.name }, x.date) !== x) continue;
      used.add(String(x._id));
      rows.push(applyEditToRow({
        _id: `edit-${x._id}`, employeeName: p.name, staffRole: p.role || '', branchName: p.branchName || '', userEmail: p.email || '', date: x.date,
        checkIn: '', checkOut: '', workStartTime: null, workEndTime: null, loginTime: null, logoutTime: null, loginLocation: null, loginAddress: '',
        logoutLocation: null, logoutAddress: '', breakMinutesTotal: 0, calculatedWorkingMinutes: 0, durationText: '—', sessionStatus: 'Not Started', leaveInfo: null
      }, x, today));
    }
  }
  return rows;
}
