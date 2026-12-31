import { lazyPart } from '../utils/lazyPart';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AttendanceGroups, GROUPS, WorkModeBadge, groupFits } from './WorkMode';
import {
  Clock,
  Calendar,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertCircle,
  LogIn,
  LogOut,
  Users,
  MapPin,
  CalendarOff,
  Edit3,
  X
} from 'lucide-react';
import { decideApproval, getHrStaffAttendance, onDataUpdate, updateHrStaffLeave, getTrainerTeamAttendance, updateTrainerStaffLeave, decideTrainerLeave } from '../services/api';
import LeaveCoverModal from './scheduling/LeaveCoverModal';
import { localDateKey } from '../utils/dateUtils';
import { HR_BRANCH_FILTERS } from '../constants/branches';

// Downloaded when first opened (and in the background once the page is idle)
const TransferLeadsModal = lazyPart(() => import('./TransferLeadsModal'), { modal: true });

const daysAgoKey = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDateKey(d);
};

const fmtTime = (value, fallback) => {
  if (value) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata'
      });
    }
  }
  return fallback || '—';
};

const fmtDateLabel = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const leaveDateRangeText = (leave) => {
  const from = leave?.leaveFrom;
  const to = leave?.leaveTo;
  if (!from && !to) return 'Date in details';
  if (!to || from === to) return fmtDateLabel(from);
  return `${fmtDateLabel(from)} → ${fmtDateLabel(to)}`;
};

// Which kind of leave → short label + colour (shown instead of a plain "On Leave")
export const leaveKind = (leaveType = '') => {
  const t = String(leaveType || '').toLowerCase();
  // Only Week Off and Medical Leave are named; every other leave (LOP, casual, sick,
  // type not set …) is shown simply as "Leave" in red
  if (/week\s*-?\s*off/.test(t)) return { label: 'Week Off', cls: 'bg-sky-100 text-sky-800' };
  if (/long\s*break/.test(t)) return { label: 'Long Break', cls: 'bg-amber-100 text-amber-800' };
  if (/medical|\bml\b/.test(t)) return { label: /half/.test(t) ? 'Half Day ML' : 'Medical Leave (ML)', cls: 'bg-rose-100 text-rose-800' };
  if (/half/.test(t)) return { label: 'Half Day Leave', cls: 'bg-red-100 text-red-700' };
  return { label: 'Leave', cls: 'bg-red-100 text-red-700' };
};

// On a break right now? (break started, not yet resumed, day not closed)
const isOnBreakNow = (row) => Boolean(
  row && row.status === 'break' && row.breakStartedAt && !row.workEndTime
  && (row.sessionStatus === 'In Progress' || !row.sessionStatus)
);
const fmtClock = (d) => {
  try { return new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }); } catch (_) { return ''; }
};
const breakCell = (row) => {
  const total = row.breakMinutesTotal ? `${row.breakMinutesTotal} min` : '0 min';
  const log = Array.isArray(row.breakLog) ? row.breakLog : [];
  const logTitle = log.length
    ? log.map((b) => `${b.type || 'Break'}: ${fmtClock(b.start)} – ${fmtClock(b.end)} (${b.minutes || 0} min)`).join('\n')
    : '';
  if (!isOnBreakNow(row)) {
    return (
      <div title={logTitle || undefined}>
        <div>{total}</div>
        {log.length > 0 && <div className="text-[10px] text-slate-400">{log.length} break{log.length === 1 ? '' : 's'}</div>}
      </div>
    );
  }
  const runningMins = Math.max(0, Math.round((Date.now() - new Date(row.breakStartedAt).getTime()) / 60000));
  const planned = Number(row.breakPlannedMins) || 0;
  const over = planned > 0 && runningMins > planned;
  const kind = String(row.breakType || '').replace(/\s*break$/i, '').trim();
  return (
    <div title={[`On ${row.breakType || 'break'} since ${fmtClock(row.breakStartedAt)}${planned ? ` (planned ${planned} min)` : ''}`, logTitle].filter(Boolean).join('\n')}>
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${over ? 'bg-rose-100 text-rose-700 ring-1 ring-rose-300' : 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${over ? 'bg-rose-500' : 'bg-amber-500'} animate-pulse`} />
        On Break{kind ? ` · ${kind}` : ''}
      </span>
      <div className={`text-[10.5px] font-semibold mt-0.5 ${over ? 'text-rose-600' : 'text-amber-700'}`}>
        since {fmtClock(row.breakStartedAt)} · {runningMins} min{planned ? ` / ${planned}` : ''}{over ? ` · ${runningMins - planned} min over` : ''}
      </div>
      <div className="text-[10px] text-slate-400">Total today: {total}</div>
    </div>
  );
};

const statusBadge = (sessionStatus, leaveType = '', row = null) => {
  if (sessionStatus === 'In Progress' && isOnBreakNow(row)) {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">On Break</span>;
  }
  if (sessionStatus === 'On Leave') {
    const k = leaveKind(leaveType);
    return <span title={leaveType || 'On Leave'} className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${k.cls}`}>{k.label}</span>;
  }
  if (sessionStatus === 'Week Off') {
    return <span title="Week off in the roster" className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800">Week Off</span>;
  }
  if (sessionStatus === 'Holiday') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-violet-100 text-violet-800">Holiday</span>;
  }
  if (sessionStatus === 'In Progress') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">Logged in</span>;
  }
  if (sessionStatus === 'Completed') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">Logged out</span>;
  }
  if (sessionStatus === 'Logout missing') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">Logout missing</span>;
  }
  if (sessionStatus === 'On Leave') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-violet-100 text-violet-800">On Leave</span>;
  }
  return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">{sessionStatus || 'Not Started'}</span>;
};

const leaveStatusBadge = (status) => {
  if (status === 'approved') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">Approved</span>;
  }
  if (status === 'rejected') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">Rejected</span>;
  }
  if (status === 'forwarded') {
    return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-700">Forwarded</span>;
  }
  return <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">Pending</span>;
};

const nameKey = (n) => String(n || '').trim().toLowerCase();

export default function HrAttendanceLeavesSection({
  scopeKind = 'all',
  scopeLabel = '',
  branch = '',
  canDecideLeaves = false,
  canRelieve = false,
  teamView = false, // any HR's view-only "who is working / on leave" list (all branches)
  view = null, // training: { group, mode, setGroup, setMode } when the monthly table below follows the same choice
  dept = 'hr' // 'hr' | 'training' — the same desk for trainers (Head / Manager / TL / trainers)
}) {
  const isTraining = dept === 'training';
  const W = isTraining ? 'Trainer' : 'HR'; // staff word shown on the desk
  const today = localDateKey();
  const [range, setRange] = useState('today'); // 'today' | '7' | '30' | 'date'
  const [pickDate, setPickDate] = useState(today);
  const [branchFilter, setBranchFilter] = useState('all');
  const [search, setSearch] = useState('');
  // Academy, online (WFH) and part-time trainers each have their own list
  const [ownGroup, setOwnGroup] = useState('all');
  const [ownMode, setOwnMode] = useState('all');
  const { group, mode, setGroup, setMode } = view || { group: ownGroup, mode: ownMode, setGroup: setOwnGroup, setMode: setOwnMode };
  const [leaveFilter, setLeaveFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [data, setData] = useState({ attendance: [], leaves: [], branches: [], summary: {}, people: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [relievedHr, setRelievedHr] = useState('');      // just marked Relieved → offer to move their enquiries
  const [transferFrom, setTransferFrom] = useState(null);
  const [decidingId, setDecidingId] = useState('');
  const [leaveModal, setLeaveModal] = useState(null);
  const [savingLeave, setSavingLeave] = useState(false);

  const queryParams = useMemo(() => {
    const base = range === 'today'
      ? { from: today, to: today }
      : range === 'date'
        ? { from: pickDate, to: pickDate }
        : { from: daysAgoKey(Number(range) - 1), to: today };
    if (teamView) base.view = 'team';
    if (scopeKind === 'branch' && branch) {
      base.branch = branch;
    } else if (branchFilter && branchFilter !== 'all') {
      base.branch = branchFilter;
    }
    return base;
  }, [range, pickDate, today, scopeKind, branch, branchFilter, teamView]);

  const load = useCallback(() => {
    setLoading(true);
    (isTraining ? getTrainerTeamAttendance : getHrStaffAttendance)(queryParams)
      .then((res) => {
        setData({
          attendance: Array.isArray(res?.attendance) ? res.attendance : [],
          leaves: Array.isArray(res?.leaves) ? res.leaves : [],
          branches: Array.isArray(res?.branches) ? res.branches : [],
          summary: res?.summary || {},
          people: Array.isArray(res?.people) ? res.people : []
        });
        setError('');
      })
      .catch((e) => setError(e?.response?.data?.error || e.message || `Failed to load ${W} attendance`))
      .finally(() => setLoading(false));
  }, [queryParams]);

  useEffect(() => {
    load();
    const unsub = onDataUpdate((entity) => {
      if (entity === 'attendance' || entity === 'approvals') load();
    });
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) load();
    }, 60000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [load]);

  const q = search.trim().toLowerCase();
  const visibleAttendance = useMemo(() => (
    data.attendance.filter((r) => {
      if (isTraining && !groupFits(group, mode, r.staffRole, r.workMode)) return false;
      if (!q) return true;
      return [r.employeeName, r.branchName, r.staffRole, r.sessionStatus]
        .some((v) => String(v || '').toLowerCase().includes(q));
    })
  ), [data.attendance, q, isTraining, group, mode]);
  // Names of the chosen group (null = everyone), for the leave list
  const groupNames = useMemo(() => (isTraining && group !== 'all'
    ? new Set(data.people.filter((p) => groupFits(group, mode, p.role, p.workMode)).map((p) => nameKey(p.name))) : null), [isTraining, group, mode, data.people]);

  // "2 Week Off · 1 Sick Leave" under the On Leave count
  const leaveBreakdown = useMemo(() => {
    const m = new Map();
    (data.attendance || []).filter((r) => r.sessionStatus === 'On Leave' && (!groupNames || groupNames.has(nameKey(r.employeeName)))).forEach((r) => {
      const k = leaveKind(r.leaveInfo?.leaveType).label;
      m.set(k, (m.get(k) || 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data.attendance, groupNames]);

  const visibleLeaves = useMemo(() => (
    data.leaves.filter((l) => {
      if (groupNames && !groupNames.has(nameKey(l.requestedBy))) return false;
      if (leaveFilter !== 'all' && l.status !== leaveFilter) return false;
      if (!q) return true;
      return [l.requestedBy, l.branchName, l.leaveType, l.description, l.title]
        .some((v) => String(v || '').toLowerCase().includes(q));
    })
  ), [data.leaves, leaveFilter, q, groupNames]);

  const staffOptions = useMemo(() => {
    const map = new Map();
    data.attendance.forEach((r) => {
      const name = String(r.employeeName || '').trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name, role: r.staffRole || 'HR', branchName: r.branchName || '' });
      }
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [data.attendance]);

  const openLeaveModal = (row = null) => {
    const defaultDate = row?.date || (range === 'date' ? pickDate : today);
    const isCurrentlyOnLeave = row?.sessionStatus === 'On Leave' || row?.leaveInfo?.status === 'approved';
    setError('');
    setNotice('');
    setLeaveModal({
      employeeName: row?.employeeName || (staffOptions[0]?.name || ''),
      status: isCurrentlyOnLeave ? 'working' : 'on_leave',
      from: row?.leaveInfo?.leaveFrom || defaultDate,
      to: row?.leaveInfo?.leaveTo || row?.leaveInfo?.leaveFrom || defaultDate,
      // Old "Marked On Leave" entries (option removed) open as Casual Leave
      leaveType: (row?.leaveInfo?.leaveType && !/marked on leave|type not set/i.test(row.leaveInfo.leaveType)) ? row.leaveInfo.leaveType : 'Medical Leave (ML)',
      reason: row?.leaveInfo?.description || ''
    });
  };

  const handleSaveStaffLeave = async (e) => {
    e.preventDefault();
    if (!leaveModal?.employeeName) return;
    setSavingLeave(true);
    setError('');
    try {
      await (isTraining ? updateTrainerStaffLeave : updateHrStaffLeave)({
        employeeName: leaveModal.employeeName,
        status: leaveModal.status,
        from: leaveModal.from,
        to: leaveModal.to || leaveModal.from,
        leaveType: leaveModal.leaveType,
        reason: leaveModal.reason
      });
      setRelievedHr(leaveModal.status === 'relieved' ? leaveModal.employeeName : '');
      setNotice(
        leaveModal.status === 'relieved'
          ? `${leaveModal.employeeName} marked as Relieved.`
          : leaveModal.status === 'on_leave'
            ? `${leaveModal.employeeName} marked ${leaveKind(leaveModal.leaveType).label} (${leaveModal.from}${leaveModal.to && leaveModal.to !== leaveModal.from ? ` to ${leaveModal.to}` : ''}).`
            : `Leave cleared — ${leaveModal.employeeName} marked as Working.`
      );
      setLeaveModal(null);
      load();
    } catch (err) {
      setError(err?.response?.data?.error || err.message || `Could not update ${W} leave status`);
    } finally {
      setSavingLeave(false);
    }
  };

  const [coverLeave, setCoverLeave] = useState(null);
  const handleLeaveDecision = async (id, action) => {
    setDecidingId(`${id}-${action}`);
    try {
      if (isTraining) {
        const lv = (data.leaves || []).find((l) => l._id === id);
        await decideTrainerLeave(lv?.trainerId, id, action);
        // Approved trainer leave: choose who takes their classes
        if (action === 'approved' && lv?.trainerId && lv?.leaveFrom) setCoverLeave(lv);
      } else {
        await decideApproval(id, action);
      }
      load();
    } catch (e) {
      setError(e?.response?.data?.error || e.message || 'Could not update leave status');
    } finally {
      setDecidingId('');
    }
  };

  // The cards count only the chosen group, the same way the server counts everyone
  const summary = (() => {
    const all = data.summary || {};
    if (!groupNames) return all;
    const day = data.attendance.filter((r) => r.date === all.refDate && groupNames.has(nameKey(r.employeeName)));
    const n = (...st) => day.filter((r) => st.includes(r.sessionStatus)).length;
    return {
      ...all, totalStaff: groupNames.size, loggedInNow: n('In Progress'), onBreakNow: day.filter((r) => r.sessionStatus === 'In Progress' && isOnBreakNow(r)).length,
      loggedOut: n('Completed'), notStarted: n('Not Started', 'Absent'), onLeaveToday: n('On Leave'), weekOffToday: n('Week Off'),
      pendingLeaves: data.leaves.filter((l) => l.status === 'pending' && groupNames.has(nameKey(l.requestedBy))).length
    };
  })();

  return (
    <div className="space-y-6">
      {coverLeave && (
        <LeaveCoverModal trainerId={coverLeave.trainerId} trainerName={coverLeave.requestedBy} from={coverLeave.leaveFrom}
          to={coverLeave.leaveTo || coverLeave.leaveFrom} leaveId={coverLeave._id || ''} onClose={() => setCoverLeave(null)} />
      )}
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-slate-900">{teamView ? 'Team Attendance' : `${W} Attendance & Leave Details`}</h2>
              {scopeLabel ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {scopeLabel}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {teamView
                ? 'Who is working, on leave or on week off across all branches — view only.'
                : `Live ${W.toLowerCase() === 'hr' ? 'HR' : 'trainer'} login time, logout time, working hours, and leave requests synced automatically.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {['today', '7', '30', 'date'].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3 py-1.5 rounded-xl font-bold border transition-colors ${
                  range === r
                    ? 'bg-[#0f212d] text-white border-[#0f212d]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {r === 'today' ? 'Today' : r === 'date' ? 'Pick date' : `Last ${r} days`}
              </button>
            ))}
            {range === 'date' && (
              <input
                type="date"
                value={pickDate}
                max={today}
                onChange={(e) => setPickDate(e.target.value || today)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              />
            )}
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            {canDecideLeaves && (
              <button
                type="button"
                onClick={() => openLeaveModal(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 text-white font-bold hover:bg-violet-700 shadow-xs"
              >
                <CalendarOff size={13} />
                Mark / Update {W} Leave
              </button>
            )}
          </div>
        </div>

        {isTraining && <AttendanceGroups people={data.people} group={group} mode={mode} onGroup={setGroup} onMode={setMode} />}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
              <span>{W} Staff</span>
              <Users size={13} className="text-slate-400" />
            </div>
            <div className="text-xl font-black text-slate-900 mt-1">{summary.totalStaff ?? 0}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700">
              <span>Logged In</span>
              <LogIn size={13} />
            </div>
            <div className="text-xl font-black text-emerald-800 mt-1">{summary.loggedInNow ?? 0}</div>
            {(summary.onBreakNow ?? 0) > 0 && (
              <div className="text-[10px] font-semibold text-amber-700 mt-0.5 leading-tight">
                {summary.onBreakNow} on break now
              </div>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
              <span>Logged Out</span>
              <LogOut size={13} />
            </div>
            <div className="text-xl font-black text-slate-800 mt-1">{summary.loggedOut ?? 0}</div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-rose-700">
              <span>Not Started</span>
              <Clock size={13} />
            </div>
            <div className="text-xl font-black text-rose-800 mt-1">{summary.notStarted ?? 0}</div>
          </div>
          <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-violet-700">
              <span>On Leave</span>
              <Calendar size={13} />
            </div>
            <div className="text-xl font-black text-violet-800 mt-1">{summary.onLeaveToday ?? 0}</div>
            {leaveBreakdown.length > 0 && (
              <div className="text-[10px] font-semibold text-violet-700 mt-0.5 leading-tight">
                {leaveBreakdown.map(([label, n]) => `${n} ${label}`).join(' · ')}
              </div>
            )}
            {(summary.weekOffToday ?? 0) > 0 && (
              <div className="text-[10px] font-semibold text-sky-700 mt-0.5 leading-tight">
                + {summary.weekOffToday} on Week Off (roster)
              </div>
            )}
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-amber-700">
              <span>Pending Leaves</span>
              <AlertCircle size={13} />
            </div>
            <div className="text-xl font-black text-amber-800 mt-1">{summary.pendingLeaves ?? 0}</div>
          </div>
        </div>

        {/* Search + Branch Filter */}
        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search by ${W} name, branch, role, or leave reason...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
            />
          </div>
          {scopeKind === 'all' && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white"
            >
              <option value="all">All Branches</option>
              {HR_BRANCH_FILTERS.map((b) => (
                <option key={b.value} value={b.value}>{b.label}</option>
              ))}
            </select>
          )}
        </div>

        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 flex items-center justify-between">
            <span className="flex items-center gap-2 flex-wrap">
              {notice}
              {relievedHr && (
                <button type="button" onClick={() => setTransferFrom(relievedHr)} className="px-2.5 py-1 rounded-lg bg-[#0e6977] hover:bg-[#0a4f5a] text-white font-bold cursor-pointer">
                  ⇄ Transfer {relievedHr}'s enquiries to another HR
                </button>
              )}
            </span>
            <button type="button" onClick={() => { setNotice(''); setRelievedHr(''); }} className="text-emerald-600 hover:text-emerald-900">
              <X size={13} />
            </button>
          </div>
        )}
        <TransferLeadsModal isOpen={transferFrom !== null} initialFrom={transferFrom || ''} onClose={() => setTransferFrom(null)} />

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}
      </div>

      {/* HR Login & Logout Attendance Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-slate-900">{isTraining && group !== 'all' ? `${GROUPS[group]}: login and logout` : `${W} Login & Logout Attendance`}</h3>
            <p className="text-[11px] text-slate-500">
              Showing {visibleAttendance.length} record{visibleAttendance.length === 1 ? '' : 's'}
              {summary.dateFrom ? ` (${summary.dateFrom === summary.dateTo ? fmtDateLabel(summary.dateFrom) : `${fmtDateLabel(summary.dateFrom)} – ${fmtDateLabel(summary.dateTo)}`})` : ''}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-3">Date</th>
                <th className="py-2.5 px-3">{W} Staff</th>
                <th className="py-2.5 px-3">Branch</th>
                <th className="py-2.5 px-3">Login Time</th>
                <th className="py-2.5 px-3">Logout Time</th>
                <th className="py-2.5 px-3">Break</th>
                <th className="py-2.5 px-3">Working Hours</th>
                <th className="py-2.5 pl-3">Status & Leave</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading && visibleAttendance.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400 font-semibold">
                    Loading {W} attendance records...
                  </td>
                </tr>
              ) : visibleAttendance.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400 font-semibold">
                    No {W} attendance records found for this filter.
                  </td>
                </tr>
              ) : (
                visibleAttendance.map((row) => (
                  <tr key={row._id || `${row.date}-${row.employeeName}`} className="hover:bg-slate-50/80">
                    <td className="py-3 pr-3 font-semibold text-slate-700 whitespace-nowrap">
                      {fmtDateLabel(row.date)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900">{row.employeeName}</div>
                      <div className="text-[11px] text-slate-500">{row.staffRole || W}</div>
                      {isTraining && <div className="mt-1"><WorkModeBadge mode={row.workMode} /></div>}
                    </td>
                    <td className="py-3 px-3 text-slate-600 font-medium whitespace-nowrap">
                      {row.branchName || '—'}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-emerald-700 whitespace-nowrap">
                        {fmtTime(row.workStartTime, row.checkIn)}
                      </div>
                      {(row.loginAddress || row.loginLocation?.address) && (
                        <div className="flex items-center gap-1 text-[10.5px] font-medium text-emerald-800 mt-0.5 max-w-[200px] truncate" title={row.loginAddress || row.loginLocation?.address}>
                          <MapPin size={11} className="text-emerald-600 flex-shrink-0" />
                          <span className="truncate">{row.loginAddress || row.loginLocation?.address}</span>
                          {row.loginLocation?.mapsUrl && (
                            <a href={row.loginLocation.mapsUrl} target="_blank" rel="noopener noreferrer" className="text-[9.5px] font-bold text-emerald-700 underline flex-shrink-0 ml-0.5" title="View location on Google Maps">↗</a>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-700 whitespace-nowrap">
                        {fmtTime(row.workEndTime, row.checkOut)}
                      </div>
                      {(row.logoutAddress || row.logoutLocation?.address) && (
                        <div className="flex items-center gap-1 text-[10.5px] font-medium text-rose-800 mt-0.5 max-w-[200px] truncate" title={row.logoutAddress || row.logoutLocation?.address}>
                          <MapPin size={11} className="text-rose-600 flex-shrink-0" />
                          <span className="truncate">{row.logoutAddress || row.logoutLocation?.address}</span>
                          {row.logoutLocation?.mapsUrl && (
                            <a href={row.logoutLocation.mapsUrl} target="_blank" rel="noopener noreferrer" className="text-[9.5px] font-bold text-rose-700 underline flex-shrink-0 ml-0.5" title="View location on Google Maps">↗</a>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                      {breakCell(row)}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-800 whitespace-nowrap">
                      {row.durationText || '—'}
                    </td>
                    <td className="py-3 pl-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {statusBadge(row.sessionStatus, row.leaveInfo?.leaveType, row)}
                        {row.leaveInfo && row.sessionStatus !== 'On Leave' && (
                          <span
                            title={row.leaveInfo.description || row.leaveInfo.leaveType}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              row.leaveInfo.status === 'approved'
                                ? 'bg-violet-100 text-violet-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {row.leaveInfo.leaveType} ({row.leaveInfo.status})
                          </span>
                        )}
                        {canDecideLeaves && (
                          <button
                            type="button"
                            onClick={() => openLeaveModal(row)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors ${
                              row.sessionStatus === 'On Leave'
                                ? 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                            title={row.sessionStatus === 'On Leave' ? 'Update or clear leave status' : `Mark this ${W} on leave`}
                          >
                            <Edit3 size={10} />
                            {row.sessionStatus === 'On Leave' ? 'Update Leave' : 'Mark Leave'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* HR Leave Details & Requests */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-900">{W} Leave Details & Requests</h3>
            <p className="text-[11px] text-slate-500">
              All {W} leave applications with dates, type, reason, approval status, and reviewer details.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {['all', 'pending', 'approved', 'rejected'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setLeaveFilter(st)}
                className={`px-2.5 py-1 rounded-lg font-bold border capitalize ${
                  leaveFilter === st
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-3">{W} Staff</th>
                <th className="py-2.5 px-3">Branch</th>
                <th className="py-2.5 px-3">Leave Type</th>
                <th className="py-2.5 px-3">Leave Dates</th>
                <th className="py-2.5 px-3">Reason / Details</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Reviewed By</th>
                {canDecideLeaves && <th className="py-2.5 pl-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading && visibleLeaves.length === 0 ? (
                <tr>
                  <td colSpan={canDecideLeaves ? 8 : 7} className="py-8 text-center text-slate-400 font-semibold">
                    Loading {W} leave records...
                  </td>
                </tr>
              ) : visibleLeaves.length === 0 ? (
                <tr>
                  <td colSpan={canDecideLeaves ? 8 : 7} className="py-8 text-center text-slate-400 font-semibold">
                    No {W} leave requests found.
                  </td>
                </tr>
              ) : (
                visibleLeaves.map((leave) => (
                  <tr key={leave._id} className="hover:bg-slate-50/80 align-top">
                    <td className="py-3 pr-3">
                      <div className="font-bold text-slate-900">{leave.requestedBy || '—'}</div>
                      <div className="text-[11px] text-slate-500">{leave.requesterRole || W}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-600 font-medium whitespace-nowrap">
                      {leave.branchName || '—'}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-800 whitespace-nowrap">
                      {leave.leaveType || 'Leave'}
                    </td>
                    <td className="py-3 px-3 font-semibold text-indigo-700 whitespace-nowrap">
                      {leaveDateRangeText(leave)}
                    </td>
                    <td className="py-3 px-3 text-slate-600 max-w-xs">
                      {leave.description || leave.title || '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {leaveStatusBadge(leave.status)}
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                      <div>{leave.decidedBy || '—'}</div>
                      {leave.decidedAt && (
                        <div className="text-[10px] text-slate-400">
                          {new Date(leave.decidedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        </div>
                      )}
                    </td>
                    {canDecideLeaves && (
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        {leave.status === 'pending' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(decidingId)}
                              onClick={() => handleLeaveDecision(leave._id, 'approved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <CheckCircle2 size={12} />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(decidingId)}
                              onClick={() => handleLeaveDecision(leave._id, 'rejected')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 disabled:opacity-50"
                            >
                              <XCircle size={12} />
                              Reject
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(decidingId)}
                            onClick={() => handleLeaveDecision(leave._id, 'pending')}
                            title={leave.status === 'approved' ? 'Approved by mistake? Move it back to pending, then Approve or Reject again' : 'Move it back to pending to decide again'}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold disabled:opacity-50 ${leave.status === 'approved' ? 'border-amber-300 text-amber-700 hover:bg-amber-50' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                          >
                            {leave.status === 'approved' ? '↶ Undo approval' : 'Reopen'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mark / Update HR Leave Modal */}
      {leaveModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveStaffLeave}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">Mark / Update {W} Leave</h3>
                <p className="text-[11px] text-slate-500">
                  Update which {W} is on leave or mark them back as working.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLeaveModal(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{W} Staff</label>
                <select
                  required
                  value={leaveModal.employeeName}
                  onChange={(e) => setLeaveModal((prev) => ({ ...prev, employeeName: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-800 bg-white"
                >
                  <option value="" disabled>Select {W} staff</option>
                  {staffOptions.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name}{s.branchName ? ` · ${s.branchName}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Status</label>
                <div className={`grid gap-2 ${canRelieve ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <button
                    type="button"
                    onClick={() => setLeaveModal((prev) => ({ ...prev, status: 'on_leave' }))}
                    className={`px-3 py-2 rounded-xl font-bold border text-center transition-colors ${
                      leaveModal.status === 'on_leave'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Mark On Leave
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveModal((prev) => ({ ...prev, status: 'working' }))}
                    className={`px-3 py-2 rounded-xl font-bold border text-center transition-colors ${
                      leaveModal.status === 'working'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Mark Working
                  </button>
                  {canRelieve && (
                    <button
                      type="button"
                      onClick={() => setLeaveModal((prev) => ({ ...prev, status: 'relieved' }))}
                      className={`px-3 py-2 rounded-xl font-bold border text-center transition-colors ${
                        leaveModal.status === 'relieved'
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Mark Relieved
                    </button>
                  )}
                </div>
              </div>

              {leaveModal.status !== 'relieved' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">From Date</label>
                  <input
                    type="date"
                    required
                    value={leaveModal.from}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLeaveModal((prev) => ({
                        ...prev,
                        from: val,
                        to: prev.to && prev.to < val ? val : prev.to
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">To Date</label>
                  <input
                    type="date"
                    required
                    min={leaveModal.from}
                    value={leaveModal.to}
                    onChange={(e) => setLeaveModal((prev) => ({ ...prev, to: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-800"
                  />
                </div>
              </div>
              )}

              {leaveModal.status === 'on_leave' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Leave Type</label>
                  <select
                    value={leaveModal.leaveType}
                    onChange={(e) => setLeaveModal((prev) => ({ ...prev, leaveType: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-800 bg-white"
                  >
                    {/* Leave structure: Week Off (4–5 a month) and Medical Leave (12 a year) are
                        paid; any other leave is Loss of Pay */}
                    <option value="Week Off">Week Off</option>
                    <option value="Medical Leave (ML)">Medical Leave (ML) — paid, 12 a year</option>
                    <option value="Half Day Medical Leave (ML)">Half Day Medical Leave (ML) — paid</option>
                    <option value="Leave">Leave</option>
                    <option value="Half Day Leave">Half Day Leave</option>
                    <option value="Long Break">Long Break — weeks or months (e.g. 10 Dec to 20 Feb)</option>
                    {leaveModal.leaveType && !['Week Off', 'Medical Leave (ML)', 'Half Day Medical Leave (ML)', 'Leave', 'Half Day Leave', 'Long Break'].includes(leaveModal.leaveType) && (
                      <option value={leaveModal.leaveType}>Leave</option>
                    )}
                  </select>
                  <p className="mt-1 text-[11px] font-semibold text-slate-500">Only Week Off and Medical Leave are paid.</p>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Reason / Note (optional)</label>
                <textarea
                  rows={2}
                  value={leaveModal.reason}
                  onChange={(e) => setLeaveModal((prev) => ({ ...prev, reason: e.target.value }))}
                  placeholder={leaveModal.status === 'on_leave' ? 'e.g. Informed on call, medical leave...' : 'e.g. Joined back on duty'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium text-slate-800 resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setLeaveModal(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLeave || !leaveModal.employeeName}
                className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 disabled:opacity-50"
              >
                {savingLeave ? 'Saving...' : 'Save Leave Status'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
