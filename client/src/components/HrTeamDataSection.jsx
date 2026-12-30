import { lazyPart } from '../utils/lazyPart';
import React, { useEffect, useMemo, useState } from 'react';
import { Users, Search, ChevronLeft, ChevronRight, Phone, Monitor, GraduationCap, AlertTriangle, PhoneCall, Clock, Calendar } from 'lucide-react';
import { getHrStaffAttendance, getTeam, getLeads, getStudents, getDemos, getRecordings, onDataUpdate } from '../services/api';
import { localDateKey } from '../utils/dateUtils';
import { matchesHrOwnerName } from '../utils/hrNameMatch';
import CallQualityReport from './CallQualityReport';
import CallAiReportModal, { AiScoreBadge } from './CallAiReportModal';

// Downloaded when first opened (and in the background once the page is idle)
const HrBranchWiseReportFull = lazyPart(() => import('./HrBranchWiseReportFull'));
const TransferLeadsModal = lazyPart(() => import('./TransferLeadsModal'), { modal: true });

// HR-wise breakdown for HR Team Lead, Branch Head & HR Department Head.
// Works on the records the HR dashboard already loaded for that desk's scope,
// grouped by the counsellor who owns each record.
const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
const leadOwner = (l) => l.counselorAssigned || l.allocatedTo || l.spokenBy || '';
const demoOwner = (d) => d.counselor || d.bookedBy || d.hrName || d.counselorAssigned || d.allocatedTo || '';
const studentOwner = (s) => s.hrName || s.counselor || s.counselorName || s.allocatedTo || '';
const dayKey = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '' : localDateKey(d);
};
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const isOpenLead = (l) => l.stage !== 'admitted' && l.stage !== 'closed';
const STAGE_LABEL = {
  new: 'New', contacted: 'Contacted', demo_booked: 'Demo Booked', demo_attended: 'Demo Attended',
  fee_followup: 'Fee Discussion', admitted: 'Admitted', closed: 'Closed', not_mentioned: 'Not Mentioned'
};
const fmtAttTime = (v, fallback) => {
  if (v) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
    }
  }
  return fallback || '—';
};

export default function HrTeamDataSection({
  leads = [],
  students = [],
  demos = [],
  recordings = [],
  scopeKind = 'all',      // 'team' | 'branch' | 'all'
  scopeNames = null,      // team names (Team Lead)
  branch = '',            // branch name (Branch Head)
  scopeLabel = '',
  matchesName,            // (recordOwner, memberName) => boolean
  hrLeadCounts = null
}) {
  const todayKey = localDateKey();
  const monthKey = todayKey.slice(0, 7);
  const same = matchesName || matchesHrOwnerName;
  const canShowBranchReport = scopeKind === 'all' || scopeKind === 'branch';
  const [sectionTab, setSectionTab] = useState('hr'); // 'hr' | 'branch_report'

  // HR roster for this scope, so counsellors with zero records still show up
  const [roster, setRoster] = useState([]);
  const [attData, setAttData] = useState({ attendance: [], leaves: [] });
  useEffect(() => {
    const loadRoster = () => getTeam({ departmentCode: 'DEP-HR-001', ...(scopeKind === 'branch' && branch ? { branchName: branch } : {}) })
      .then((rows) => setRoster(Array.isArray(rows) ? rows : []))
      .catch(() => setRoster([]));
    const loadAtt = () => getHrStaffAttendance({ from: todayKey, to: todayKey, ...(scopeKind === 'branch' && branch ? { branch } : {}) })
      .then((res) => setAttData({ attendance: Array.isArray(res?.attendance) ? res.attendance : [], leaves: Array.isArray(res?.leaves) ? res.leaves : [] }))
      .catch(() => setAttData({ attendance: [], leaves: [] }));
    loadRoster();
    loadAtt();
    const off = onDataUpdate((e) => {
      if (e === 'team') loadRoster();
      if (e === 'attendance' || e === 'approvals') loadAtt();
    });
    return off;
  }, [scopeKind, branch, todayKey]);

  const members = useMemo(() => {
    const list = [];
    const add = (name, extra = {}) => {
      if (!name || !String(name).trim()) return;
      const b = extra.branch || '';
      if (list.some((m) => same(name, m.name, b, m.branch) || same(m.name, name, m.branch, b))) return;
      list.push({ name: String(name).trim(), role: extra.role || 'HR', branch: b });
    };
    if (scopeKind === 'team') {
      (scopeNames || []).forEach((n) => {
        const r = roster.find((x) => norm(x.name) === norm(n));
        add(n, { role: r?.role, branch: r?.branchName });
      });
    } else if (scopeKind === 'branch') {
      // Branch Head: only this branch's HR staff (same list as HR Attendance) —
      // no department heads, no other-branch owners found on the records.
      const isHead = (role) => /department\s*head|dept\.?\s*head|\bhead\b|\bhod\b|manager|business\s*lead/i.test(role || '');
      const bKey = norm(branch).replace(/\s*(branch|\(.*\))\s*/g, '');
      const inBranch = (b) => !bKey || norm(b).includes(bKey);
      roster.filter((r) => !isHead(r.role) && inBranch(r.branchName)).forEach((r) => add(r.name, { role: r.role, branch: r.branchName }));
      attData.attendance.filter((a) => !isHead(a.staffRole) && inBranch(a.branchName)).forEach((a) => add(a.employeeName, { role: a.staffRole, branch: a.branchName }));
    } else {
      roster.filter((r) => !/head/i.test(r.role || '')).forEach((r) => add(r.name, { role: r.role, branch: r.branchName }));
      // Owners present in the data but not on the roster (older / bulk-uploaded names)
      leads.forEach((l) => add(leadOwner(l), { branch: l.branch || l.location || '' }));
      students.forEach((s) => add(studentOwner(s), { branch: s.branch || s.leadBranch || s.location || '' }));
      demos.forEach((d) => add(demoOwner(d), { branch: d.branch || d.location || '' }));
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, attData, scopeKind, branch, (scopeNames || []).join('|'), leads, students, demos]);

  const rows = useMemo(() => members.map((m) => {
    const own = (owner, recBranch = '') => owner && same(owner, m.name, recBranch, m.branch);
    const myLeads = leads.filter((l) => own(leadOwner(l), l.branch || l.location || ''));
    const myStudents = students.filter((s) => own(studentOwner(s), s.branch || s.leadBranch || s.location || ''));
    const myDemos = demos.filter((d) => own(demoOwner(d), d.branch || d.location || ''));
    const myCalls = recordings.filter((r) => own(r.counselorName));
    const open = myLeads.filter(isOpenLead);
    const feesMonth = myStudents.reduce((acc, s) => {
      const receipts = Array.isArray(s.receipts) ? s.receipts : [];
      if (!receipts.length) return acc + (dayKey(s.registeredAt || s.admissionDate || s.createdAt).startsWith(monthKey) ? Number(s.paidAmount) || 0 : 0);
      return acc + receipts
        .filter((r) => String(r.date || dayKey(r.at)).startsWith(monthKey))
        .reduce((a, r) => a + (Number(r.amount) || 0), 0);
    }, 0);
    const admissionsMonth = myStudents.filter((s) => dayKey(s.registeredAt || s.admissionDate || s.createdAt).startsWith(monthKey)).length;
    const balance = myStudents.reduce((acc, s) => {
      const bal = s.pendingBalance != null && !isNaN(Number(s.pendingBalance)) ? Number(s.pendingBalance) : Math.max(0, (Number(s.courseFee) || 0) - (Number(s.paidAmount) || 0));
      return acc + bal;
    }, 0);
    const todayAtt = attData.attendance.find((a) => own(a.employeeName)) || null;
    const myLeaves = attData.leaves.filter((l) => own(l.requestedBy));
    const serverCounts = Array.isArray(hrLeadCounts?.byCounselor)
      ? hrLeadCounts.byCounselor.filter((c) => c.counselor && same(c.counselor, m.name, c.branch, m.branch))
      : [];
    const srvTotalLeads = serverCounts.length ? serverCounts.reduce((acc, c) => acc + (c.totalLeads || 0), 0) : null;
    const srvMonthLeads = serverCounts.length && serverCounts.some((c) => typeof c.monthLeads === 'number')
      ? serverCounts.reduce((acc, c) => acc + (c.monthLeads || 0), 0) : null;
    // This month's enquiries (by enquiry month, else the date it was added)
    const monthLeads = srvMonthLeads !== null ? srvMonthLeads
      : myLeads.filter((l) => (l.enquiryMonth || dayKey(l.createdAt).slice(0, 7)) === monthKey).length;
    const srvNewToday = serverCounts.length ? serverCounts.reduce((acc, c) => acc + (c.newToday || 0), 0) : null;
    const srvDueToday = serverCounts.length ? serverCounts.reduce((acc, c) => acc + (c.fuToday || 0), 0) : null;
    const srvOverdue = serverCounts.length ? serverCounts.reduce((acc, c) => acc + (c.overdue || 0), 0) : null;
    const effectiveTotalLeads = srvTotalLeads !== null ? srvTotalLeads : myLeads.length;
    return {
      ...m,
      leads: myLeads,
      students: myStudents,
      demos: myDemos,
      calls: myCalls,
      todayAttendance: todayAtt,
      myLeaves,
      totalLeads: effectiveTotalLeads,
      newToday: srvNewToday !== null ? srvNewToday : myLeads.filter((l) => dayKey(l.createdAt) === todayKey).length,
      dueToday: srvDueToday !== null ? srvDueToday : open.filter((l) => l.followUpDate === todayKey).length,
      overdue: srvOverdue !== null ? srvOverdue : open.filter((l) => l.followUpDate && l.followUpDate < todayKey).length,
      demosBooked: myDemos.length,
      demosToday: myDemos.filter((d) => dayKey(d.createdAt) === todayKey).length,
      admissionsMonth,
      admissionsTotal: myStudents.length,
      feesMonth,
      balance,
      callsToday: myCalls.filter((r) => dayKey(r.createdAt) === todayKey).length,
      monthLeads,
      // Month-wise: this month's admissions ÷ this month's enquiries
      conversion: monthLeads ? Math.round((admissionsMonth / monthLeads) * 100) : 0
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [members, leads, students, demos, recordings, attData, todayKey, monthKey, hrLeadCounts]);

  const unassignedLeads = useMemo(() => {
    if (Array.isArray(hrLeadCounts?.byCounselor)) {
      return hrLeadCounts.byCounselor
        .filter((c) => !String(c.counselor || '').trim())
        .reduce((acc, c) => acc + (c.totalLeads || 0), 0);
    }
    return leads.filter((l) => !leadOwner(l)).length;
  }, [leads, hrLeadCounts]);

  const [query, setQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('All');
  const [sortKey, setSortKey] = useState('totalLeads');
  const [selected, setSelected] = useState(null);
  const [transferFrom, setTransferFrom] = useState(null); // null = closed, '' = open with no HR picked

  const branches = useMemo(() => Array.from(new Set(rows.map((r) => r.branch).filter(Boolean))).sort(), [rows]);
  const visible = useMemo(() => rows
    .filter((r) => !query || norm(r.name).includes(norm(query)) || norm(r.branch).includes(norm(query)))
    .filter((r) => branchFilter === 'All' || r.branch === branchFilter)
    .sort((a, b) => (b[sortKey] || 0) - (a[sortKey] || 0)), [rows, query, branchFilter, sortKey]);

  const totals = useMemo(() => visible.reduce((t, r) => ({
    totalLeads: t.totalLeads + r.totalLeads,
    newToday: t.newToday + r.newToday,
    overdue: t.overdue + r.overdue,
    demosBooked: t.demosBooked + r.demosBooked,
    admissionsMonth: t.admissionsMonth + r.admissionsMonth,
    feesMonth: t.feesMonth + r.feesMonth,
    callsToday: t.callsToday + r.callsToday
  }), { totalLeads: 0, newToday: 0, overdue: 0, demosBooked: 0, admissionsMonth: 0, feesMonth: 0, callsToday: 0 }), [visible]);

  const current = selected ? rows.find((r) => r.name === selected) : null;
  if (current) {
    return (
      <>
        <HrDrillDown row={current} todayKey={todayKey} leadParams={scopeKind === 'branch' && branch ? { branch } : {}} onBack={() => setSelected(null)} onTransfer={() => setTransferFrom(current.name)} />
        <TransferLeadsModal isOpen={transferFrom !== null} initialFrom={transferFrom || ''} onClose={() => setTransferFrom(null)} />
      </>
    );
  }

  const COLS = [
    { key: 'totalLeads', label: 'Enquiries' },
    { key: 'newToday', label: 'New Today' },
    { key: 'dueToday', label: 'F/U Today' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'callsToday', label: 'Calls Today' },
    { key: 'demosBooked', label: 'Demos' },
    { key: 'admissionsMonth', label: 'Admits (Month)' },
    { key: 'feesMonth', label: 'Fees (Month)', money: true },
    { key: 'balance', label: 'Fee Balance', money: true },
    { key: 'monthLeads', label: 'Enquiries (Month)' },
    { key: 'conversion', label: 'Conv. % (Month)', pct: true }
  ];

  return (
    <div className="space-y-5 text-left">
      {canShowBranchReport && (
        <div className="flex items-center gap-2 bg-white border border-slate-200/90 rounded-2xl p-1.5 w-fit shadow-xs">
          <button
            type="button"
            onClick={() => setSectionTab('hr')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              sectionTab === 'hr'
                ? 'bg-[#0e6977] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            HR-wise Overview
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('branch_report')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              sectionTab === 'branch_report'
                ? 'bg-[#0e6977] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Branch-wise Detail Report
          </button>
        </div>
      )}

      {canShowBranchReport && sectionTab === 'branch_report' ? (
        <HrBranchWiseReportFull branch={scopeKind === 'branch' ? branch : ''} />
      ) : (
      <>
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white grid place-items-center"><Users className="w-5 h-5" /></div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 leading-tight">HR-wise Data</h2>
              <p className="text-xs text-slate-500">{scopeLabel || 'Your HRs'} · {visible.length} HR{visible.length === 1 ? '' : 's'} · click an HR to open their full data</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setTransferFrom('')}
              title="Move a relieved / left HR's enquiries to another HR"
              className="px-3 py-2 text-xs font-bold rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white cursor-pointer"
            >
              ⇄ Transfer Enquiries
            </button>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search HR or branch" className="pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-400 w-48" />
            </div>
            {branches.length > 1 && (
              <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-semibold">
                <option value="All">All branches</option>
                {branches.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mt-4">
          <Tile label="Total Enquiries" value={totals.totalLeads} />
          <Tile label="New Today" value={totals.newToday} tone="text-sky-600" />
          <Tile label="Overdue F/U" value={totals.overdue} tone={totals.overdue ? 'text-rose-600' : 'text-emerald-600'} />
          <Tile label="Calls Today" value={totals.callsToday} tone="text-teal-600" />
          <Tile label="Demos" value={totals.demosBooked} tone="text-purple-600" />
          <Tile label="Admits (Month)" value={totals.admissionsMonth} tone="text-emerald-600" />
          <Tile label="Fees (Month)" value={inr(totals.feesMonth)} tone="text-amber-600" />
        </div>
        {unassignedLeads > 0 && (
          <p className="mt-3 text-[11px] font-semibold text-amber-700 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> {unassignedLeads} enquir{unassignedLeads === 1 ? 'y' : 'ies'} not allocated to any HR yet
          </p>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
              <th className="text-left px-4 py-3 font-extrabold">HR</th>
              <th className="text-left px-3 py-3 font-extrabold whitespace-nowrap">Today Attendance</th>
              <th className="text-left px-3 py-3 font-extrabold whitespace-nowrap">Leaves</th>
              {COLS.map((c) => (
                <th key={c.key} className="px-3 py-3 font-extrabold text-right whitespace-nowrap">
                  <button onClick={() => setSortKey(c.key)} className={`cursor-pointer ${sortKey === c.key ? 'text-indigo-700' : 'hover:text-slate-800'}`}>
                    {c.label}{sortKey === c.key ? ' ↓' : ''}
                  </button>
                </th>
              ))}
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const att = r.todayAttendance;
              const loginTxt = att ? fmtAttTime(att.workStartTime, att.checkIn) : '—';
              const logoutTxt = att ? fmtAttTime(att.workEndTime, att.checkOut) : '—';
              const pendingCount = (r.myLeaves || []).filter((l) => l.status === 'pending').length;
              const leaveDay = att?.leaveInfo;
              return (
              <tr key={r.name} onClick={() => setSelected(r.name)} className="border-t border-slate-100 hover:bg-indigo-50/40 cursor-pointer">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-full bg-[#0e6977] text-white grid place-items-center font-bold text-[11px]">{(r.name || '?')[0].toUpperCase()}</span>
                    <div>
                      <div className="font-bold text-slate-900">{r.name}</div>
                      <div className="text-[10px] text-slate-400">{[r.role, r.branch].filter(Boolean).join(' · ')}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3 whitespace-nowrap">
                  <div className="text-[11px] font-bold text-slate-800">
                    <span className="text-emerald-700">In: {loginTxt}</span> · <span className="text-slate-600">Out: {logoutTxt}</span>
                  </div>
                  <div className="text-[10px] font-semibold mt-0.5">
                    {att?.sessionStatus === 'In Progress' ? (
                      <span className="text-emerald-700">Logged in</span>
                    ) : att?.sessionStatus === 'Completed' ? (
                      <span className="text-slate-500">Logged out ({att.durationText || '—'})</span>
                    ) : att?.sessionStatus === 'On Leave' ? (
                      <span className="text-violet-700">On Leave</span>
                    ) : (
                      <span className="text-rose-600">{att?.sessionStatus || 'Not Started'}</span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-3 whitespace-nowrap">
                  {leaveDay ? (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${leaveDay.status === 'approved' ? 'bg-violet-100 text-violet-700' : 'bg-amber-100 text-amber-800'}`}>
                      {leaveDay.leaveType} ({leaveDay.status})
                    </span>
                  ) : pendingCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                      {pendingCount} Pending
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">{(r.myLeaves || []).length ? `${r.myLeaves.length} total` : '—'}</span>
                  )}
                </td>
                {COLS.map((c) => (
                  <td key={c.key} className={`px-3 py-3 text-right font-bold ${c.key === 'overdue' && r.overdue ? 'text-rose-600' : 'text-slate-800'}`}>
                    {c.money ? inr(r[c.key]) : c.pct ? `${r[c.key]}%` : r[c.key]}
                  </td>
                ))}
                <td className="px-3 py-3 text-slate-400"><ChevronRight className="w-4 h-4" /></td>
              </tr>
              );
            })}
            {!visible.length && (
              <tr><td colSpan={COLS.length + 4} className="px-4 py-10 text-center text-slate-400">
                {scopeKind === 'team' ? 'No HRs report to you yet — ask Admin to set "Reports to (HR Team Lead)" on your HRs.' : 'No HRs found for this scope.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* AI call quality, HR-wise (same scope as this desk — enforced by the server) */}
      <CallQualityReport mode="team" />

      <TransferLeadsModal isOpen={transferFrom !== null} initialFrom={transferFrom || ''} onClose={() => setTransferFrom(null)} />
      </>
      )}
    </div>
  );
}

function Tile({ label, value, tone = 'text-slate-900' }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
      <div className={`text-xl font-extrabold leading-none ${tone}`}>{value}</div>
      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1.5">{label}</div>
    </div>
  );
}

function HrDrillDown({ row, todayKey, leadParams = {}, onBack, onTransfer }) {
  const [tab, setTab] = useState('followups');
  const [aiReportId, setAiReportId] = useState(null);

  // The desk only keeps a small first page of enquiries in memory, so the HR's
  // page fetches every enquiry of this HR from the server (same scope as the
  // counts on the cards).
  const [allLeads, setAllLeads] = useState(null);
  const [leadsLoading, setLeadsLoading] = useState(true);
  const [leadsError, setLeadsError] = useState('');
  const paramsKey = JSON.stringify(leadParams || {});
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      setLeadsLoading(true);
      setLeadsError('');
      getLeads({ ...(leadParams || {}), counselor: row.name })
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res) ? res : (Array.isArray(res?.leads) ? res.leads : []);
          setAllLeads(list);
        })
        .catch((err) => { if (!cancelled) setLeadsError(err?.response?.data?.error || err.message || 'Could not load enquiries'); })
        .finally(() => { if (!cancelled) setLeadsLoading(false); });
    };
    load();
    const unsub = onDataUpdate((entity) => { if (entity === 'leads') load(); });
    return () => { cancelled = true; unsub(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.name, paramsKey]);

  // Admissions, demos and calls of this HR — also straight from the server, so the
  // count tiles and tabs never depend on what the desk happened to load
  const [own, setOwn] = useState({ students: null, demos: null, calls: null });
  useEffect(() => {
    let cancelled = false;
    const asList = (res, key) => (Array.isArray(res) ? res : (Array.isArray(res?.[key]) ? res[key] : null));
    const load = () => {
      Promise.allSettled([
        getStudents({ ...(leadParams || {}), hrName: row.name }),
        getDemos({ ...(leadParams || {}), counselor: row.name }),
        getRecordings({ counselor: row.name })
      ]).then(([st, dm, rc]) => {
        if (cancelled) return;
        setOwn({
          students: st.status === 'fulfilled' ? asList(st.value, 'students') : null,
          demos: dm.status === 'fulfilled' ? asList(dm.value, 'demos') : null,
          calls: rc.status === 'fulfilled' ? asList(rc.value, 'recordings') : null
        });
      });
    };
    load();
    const unsub = onDataUpdate((entity) => { if (['students', 'demos', 'recordings', 'calls'].includes(entity)) load(); });
    return () => { cancelled = true; unsub(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.name, paramsKey]);

  const leadList = allLeads || row.leads;
  const hrStudents = own.students || row.students;
  const hrDemos = own.demos || row.demos;
  const hrCalls = own.calls || row.calls;

  // Count tiles — worked out from this HR's own lists (same records as the tabs)
  const monthKey = todayKey.slice(0, 7);
  const openLeads = leadList.filter(isOpenLead);
  const stats = {
    totalLeads: allLeads ? allLeads.length : row.totalLeads,
    newToday: allLeads ? allLeads.filter((l) => dayKey(l.createdAt) === todayKey).length : row.newToday,
    dueToday: allLeads ? openLeads.filter((l) => l.followUpDate === todayKey).length : row.dueToday,
    overdue: allLeads ? openLeads.filter((l) => l.followUpDate && l.followUpDate < todayKey).length : row.overdue,
    callsToday: hrCalls.filter((r) => dayKey(r.createdAt) === todayKey).length,
    demosBooked: hrDemos.length,
    admissionsMonth: hrStudents.filter((s) => dayKey(s.registeredAt || s.admissionDate || s.createdAt).startsWith(monthKey)).length,
    feesMonth: hrStudents.reduce((acc, s) => {
      const receipts = Array.isArray(s.receipts) ? s.receipts : [];
      if (!receipts.length) return acc + (dayKey(s.registeredAt || s.admissionDate || s.createdAt).startsWith(monthKey) ? Number(s.paidAmount) || 0 : 0);
      return acc + receipts
        .filter((r) => String(r.date || dayKey(r.at)).startsWith(monthKey))
        .reduce((a, r) => a + (Number(r.amount) || 0), 0);
    }, 0)
  };
  const followups = leadList
    .filter(isOpenLead)
    .sort((a, b) => String(a.followUpDate || '9999').localeCompare(String(b.followUpDate || '9999')));
  const TABS = [
    { key: 'followups', label: `Follow-ups (${allLeads || !leadsLoading ? followups.length : '…'})`, icon: Phone },
    { key: 'leads', label: `All Enquiries (${allLeads ? allLeads.length : (leadsLoading ? '…' : row.leads.length)})`, icon: Users },
    { key: 'demos', label: `Demos (${hrDemos.length})`, icon: Monitor },
    { key: 'admissions', label: `Admissions (${hrStudents.length})`, icon: GraduationCap },
    { key: 'calls', label: `Calls (${hrCalls.length})`, icon: PhoneCall },
    { key: 'attendance', label: `Attendance & Leaves (${(row.myLeaves || []).length})`, icon: Calendar }
  ];
  // Paging for the enquiry tables: 10 rows by default, 25 / 50 on demand
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [tab, pageSize, allLeads]);
  const tableLeads = tab === 'followups' ? followups : leadList;
  const totalPages = Math.max(1, Math.ceil(tableLeads.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageLeads = tableLeads.slice((safePage - 1) * pageSize, safePage * pageSize);

  const att = row.todayAttendance;
  const fmt = (v) => {
    const k = dayKey(v);
    return k ? new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  };
  const fmtTime = (t) => {
    const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return String(t || '');
    const h = Number(m[1]);
    return `${((h + 11) % 12) + 1}:${m[2]} ${h >= 12 ? 'pm' : 'am'}`;
  };
  const fmtDateTime = (v) => {
    if (!v) return '—';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '—';
    return `${fmt(v)}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}`;
  };

  return (
    <div className="space-y-4 text-left">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 cursor-pointer">
        <ChevronLeft className="w-3.5 h-3.5" /> All HRs
      </button>

      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-full bg-[#0e6977] text-white grid place-items-center font-extrabold">{(row.name || '?')[0].toUpperCase()}</span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 leading-tight">{row.name}</h2>
              <p className="text-xs text-slate-500">{[row.role, row.branch].filter(Boolean).join(' · ') || 'HR'}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 font-bold text-emerald-800">
              <Clock className="w-3.5 h-3.5" />
              Login: {att ? fmtAttTime(att.workStartTime, att.checkIn) : '—'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 font-bold text-slate-700">
              <Clock className="w-3.5 h-3.5" />
              Logout: {att ? fmtAttTime(att.workEndTime, att.checkOut) : '—'}
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 font-bold text-indigo-700">
              {att?.sessionStatus || 'Not Started'}
            </span>
            {onTransfer && (
              <button type="button" onClick={onTransfer} className="px-3 py-1.5 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white font-bold cursor-pointer">
                ⇄ Transfer enquiries
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 mt-4">
          <Tile label="Enquiries" value={stats.totalLeads} />
          <Tile label="New Today" value={stats.newToday} tone="text-sky-600" />
          <Tile label="F/U Today" value={stats.dueToday} tone="text-amber-600" />
          <Tile label="Overdue" value={stats.overdue} tone={stats.overdue ? 'text-rose-600' : 'text-emerald-600'} />
          <Tile label="Calls Today" value={stats.callsToday} tone="text-teal-600" />
          <Tile label="Demos" value={stats.demosBooked} tone="text-purple-600" />
          <Tile label="Admits (Month)" value={stats.admissionsMonth} tone="text-emerald-600" />
          <Tile label="Fees (Month)" value={inr(stats.feesMonth)} tone="text-amber-600" />
        </div>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} onClick={() => setTab(t.key)} className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${tab === t.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}>
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
        {(tab === 'followups' || tab === 'leads') && leadsLoading && !allLeads && (
          <div className="px-4 py-3 text-[11px] text-slate-500 font-semibold border-b border-slate-100">Loading all enquiries of {row.name}…</div>
        )}
        {(tab === 'followups' || tab === 'leads') && leadsError && (
          <div className="px-4 py-3 text-[11px] text-rose-600 font-semibold border-b border-slate-100">{leadsError}</div>
        )}
        {(tab === 'followups' || tab === 'leads') && (
          <Table
            head={['Enquiry', 'Phone', 'Course', 'Branch', 'Stage', 'Enquiry Date', 'Last Contacted', 'Follow-up', 'Added On']}
            rows={pageLeads.map((l) => [
              l.fullName || l.name || '—',
              l.phone || '—',
              l.course || '—',
              l.branch || l.location || '—',
              STAGE_LABEL[l.stage] || l.stage || '—',
              l.enquiryDate ? fmt(l.enquiryDate) : (l.enquiryMonth ? new Date(`${l.enquiryMonth}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '—'),
              fmtDateTime(l.lastCallTime),
              <span className={l.followUpDate && l.followUpDate < todayKey && isOpenLead(l) ? 'text-rose-600 font-bold' : l.followUpDate === todayKey ? 'text-amber-600 font-bold' : (l.followUpDate ? '' : 'text-slate-400')}>{l.followUpDate ? `${fmt(l.followUpDate)}${l.followUpTime ? `, ${fmtTime(l.followUpTime)}` : ''}` : 'Not set'}</span>,
              fmtDateTime(l.createdAt)
            ])}
            empty={leadsLoading && !allLeads ? 'Loading…' : 'No enquiries'}
          />
        )}
        {(tab === 'followups' || tab === 'leads') && tableLeads.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 text-xs">
            <div className="flex items-center gap-2 text-slate-500">
              <span>Rows per page</span>
              <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="px-2 py-1 border border-slate-200 rounded-lg bg-white font-semibold text-slate-700">
                {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <span>
                {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, tableLeads.length)} of {tableLeads.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"><ChevronLeft className="w-3.5 h-3.5" /></button>
              <span className="font-semibold text-slate-600">Page {safePage} of {totalPages}</span>
              <button disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"><ChevronRight className="w-3.5 h-3.5" /></button>
            </div>
          </div>
        )}
        {tab === 'demos' && (
          <Table
            head={['Candidate', 'Phone', 'Course', 'Demo Date', 'Slot', 'Trainer', 'Status']}
            rows={hrDemos.map((d) => [d.candidateName || '—', d.phone || '—', d.course || '—', d.preferredDate ? fmt(d.preferredDate) : '—', d.timeSlot || d.time || '—', d.trainer || '—', d.status || '—'])}
            empty="No demos"
          />
        )}
        {tab === 'admissions' && (
          <Table
            head={['Student', 'ID', 'Course', 'Admitted', 'Fee', 'Paid', 'Balance']}
            rows={[...hrStudents].sort((a, b) => String(dayKey(b.registeredAt || b.admissionDate || b.createdAt)).localeCompare(String(dayKey(a.registeredAt || a.admissionDate || a.createdAt)))).map((s) => {
              const fee = Number(s.courseFee) || 0;
              const paid = Number(s.paidAmount) || 0;
              const bal = s.pendingBalance != null && !isNaN(Number(s.pendingBalance)) ? Number(s.pendingBalance) : Math.max(0, fee - paid);
              return [s.name || '—', s.studentId || '—', s.course || '—', fmt(s.registeredAt || s.admissionDate || s.createdAt), inr(fee), inr(paid), <span className={bal > 0 ? 'text-rose-600 font-bold' : 'text-emerald-600 font-bold'}>{inr(bal)}</span>];
            })}
            empty="No admissions"
          />
        )}
        {tab === 'calls' && (
          <div className="p-4 border-b border-slate-100">
            <CallQualityReport mode="self" counselor={row.name} title={`${row.name} — Call Feedback (AI)`} />
          </div>
        )}
        {tab === 'calls' && (
          <Table
            head={['Enquiry', 'Phone', 'Outcome', 'AI Review', 'Date', 'Notes']}
            rows={hrCalls.map((r) => [r.leadName || '—', r.leadPhone || '—', r.outcome || '—', <AiScoreBadge ai={r.ai} onClick={() => setAiReportId(r._id)} />, fmt(r.createdAt), r.notes || '—'])}
            empty="No call recordings"
          />
        )}
        {aiReportId && <CallAiReportModal recordingId={aiReportId} onClose={() => setAiReportId(null)} />}
        {tab === 'attendance' && (
          <Table
            head={['Leave Type', 'From – To', 'Details / Reason', 'Status', 'Reviewed By']}
            rows={(row.myLeaves || []).map((l) => [
              l.leaveType || 'Leave',
              l.leaveFrom ? (l.leaveTo && l.leaveTo !== l.leaveFrom ? `${fmt(l.leaveFrom)} → ${fmt(l.leaveTo)}` : fmt(l.leaveFrom)) : '—',
              l.description || l.title || '—',
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                l.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : l.status === 'rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
              }`}>{l.status || 'pending'}</span>,
              l.decidedBy || '—'
            ])}
            empty="No leave requests for this HR"
          />
        )}
      </div>
    </div>
  );
}

function Table({ head, rows, empty }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
          {head.map((h) => <th key={h} className="text-left px-4 py-3 font-extrabold whitespace-nowrap">{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i} className="border-t border-slate-100">
            {cells.map((c, j) => <td key={j} className="px-4 py-2.5 text-slate-700 whitespace-nowrap max-w-[260px] truncate">{c}</td>)}
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={head.length} className="px-4 py-8 text-center text-slate-400">{empty}</td></tr>}
      </tbody>
    </table>
  );
}
