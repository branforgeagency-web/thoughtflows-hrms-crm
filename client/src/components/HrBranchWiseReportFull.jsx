import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Download,
  Filter,
  Search,
  Users,
  X
} from 'lucide-react';
import { getHrBranchReport, getHrBranchReportStudents, onDataUpdate } from '../services/api';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
const fmtDate = (k) => {
  if (!k) return '—';
  const d = new Date(`${k}T00:00:00`);
  return isNaN(d.getTime()) ? k : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const DIR_LABELS = {
  own: { label: 'Own Branch', cls: 'bg-teal-50 text-[#0e6977] border-teal-200' },
  outgoing: { label: 'Outgoing', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  incoming: { label: 'Incoming', cls: 'bg-violet-50 text-violet-800 border-violet-200' },
  unassigned: { label: 'Unassigned', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
};

function downloadCsv(filename, rows) {
  const head = [
    'Student ID', 'Name', 'Phone', 'Course', 'Mode', 'Type',
    'Admitted by (HR)', 'HR Branch', 'Studying at', 'Admission Date',
    'Course Fee', 'Paid (Total)', 'Fees (Month)', 'Pending Balance', 'Next Due Date', 'Status'
  ];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.map(esc).join(',')].concat(rows.map((r) => [
    r.studentId,
    r.name,
    r.phone,
    r.course,
    r.mode === 'Classroom' ? 'Offline' : (r.mode || ''),
    DIR_LABELS[r.direction]?.label || r.direction || '',
    r.hrName,
    r.hrBranch,
    r.studyBranch,
    r.admissionDate,
    Math.round(r.courseFee || 0),
    Math.round(r.paid || 0),
    Math.round(r.feesThisMonth || 0),
    Math.round(r.pending || 0),
    r.nextDueDate || '',
    r.status || ''
  ].map(esc).join(',')));
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const recentMonths = () => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return {
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    };
  });
};

export default function HrBranchWiseReportFull({ branch = '' }) {
  const months = useMemo(recentMonths, []);
  const [month, setMonth] = useState(months[0].key);
  const [period, setPeriod] = useState('month'); // 'month' | 'all'
  const monthLabel = months.find((o) => o.key === month)?.label || month;
  const monthView = period === 'month';
  const isBranchDesk = Boolean(branch);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [selectedBranch, setSelectedBranch] = useState(branch || '');
  const [dirTab, setDirTab] = useState('all'); // 'all' | 'own' | 'outgoing' | 'incoming' | 'unassigned'

  // Detailed student list state
  const [students, setStudents] = useState([]);
  const [listLoading, setListLoading] = useState(false);

  // Student-level filters
  const [query, setQuery] = useState('');
  const [hrFilter, setHrFilter] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [feeFilter, setFeeFilter] = useState(''); // '' | 'pending' | 'cleared'
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    let alive = true;
    const load = (silent = false) => {
      if (!silent) setLoading(true);
      getHrBranchReport({ month, period, ...(branch ? { branch } : {}) })
        .then((r) => {
          if (!alive) return;
          setData(r);
          setError('');
          if (!selectedBranch && r?.rows?.length) {
            setSelectedBranch(branch || r.rows[0].branch);
          }
        })
        .catch((e) => { if (alive) setError(e?.response?.data?.error || e.message); })
        .finally(() => { if (alive) setLoading(false); });
    };
    load();
    const off = onDataUpdate((entity) => {
      if (['students', 'team', 'branches'].includes(entity)) load(true);
    });
    return () => { alive = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, period, branch]);

  const rows = data?.rows || [];
  const activeBranch = isBranchDesk ? (rows[0]?.branch || branch) : selectedBranch;
  const focusRow = rows.find((r) => r.branch === activeBranch) || null;

  const totals = useMemo(() => rows.reduce((t, r) => ({
    own: t.own + r.own.students,
    online: t.online + r.own.online,
    offline: t.offline + r.own.offline,
    admissions: t.admissions + r.own.admissions,
    fees: t.fees + r.own.fees,
    pending: t.pending + r.own.pending,
    outgoing: t.outgoing + r.outgoing.students,
    outgoingFees: t.outgoingFees + r.outgoing.fees,
    outgoingPending: t.outgoingPending + r.outgoing.pending,
    incoming: t.incoming + r.incoming.students,
    incomingFees: t.incomingFees + r.incoming.fees
  }), {
    own: 0, online: 0, offline: 0, admissions: 0, fees: 0, pending: 0,
    outgoing: 0, outgoingFees: 0, outgoingPending: 0, incoming: 0, incomingFees: 0
  }), [rows]);

  // Load end-to-end student list for the active branch & direction tab
  useEffect(() => {
    if (dirTab !== 'unassigned' && !activeBranch) {
      setStudents([]);
      return undefined;
    }
    let alive = true;
    setListLoading(true);
    getHrBranchReportStudents({
      month,
      period,
      ...(dirTab === 'unassigned' ? {} : { branch: activeBranch }),
      dir: dirTab
    })
      .then((r) => { if (alive) setStudents(Array.isArray(r) ? r : []); })
      .catch(() => { if (alive) setStudents([]); })
      .finally(() => { if (alive) setListLoading(false); });
    return () => { alive = false; };
  }, [activeBranch, dirTab, month, period]);

  const resetStudentFilters = () => {
    setQuery('');
    setHrFilter('');
    setCourseFilter('');
    setModeFilter('');
    setFeeFilter('');
    setDateFrom('');
    setDateTo('');
  };

  // Dropdown choices derived from loaded students
  const filterChoices = useMemo(() => {
    const uniq = (arr) => [...new Set(arr.map((v) => String(v || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return {
      hrs: uniq(students.map((s) => s.hrName)),
      courses: uniq(students.map((s) => s.course)),
      modes: uniq(students.map((s) => (s.mode === 'Classroom' ? 'Offline' : s.mode)))
    };
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (hrFilter && String(s.hrName || '').trim().toLowerCase() !== hrFilter.toLowerCase()) return false;
      if (courseFilter && String(s.course || '').trim().toLowerCase() !== courseFilter.toLowerCase()) return false;
      if (modeFilter) {
        const mLabel = s.mode === 'Classroom' ? 'Offline' : (s.mode || '');
        if (mLabel.toLowerCase() !== modeFilter.toLowerCase()) return false;
      }
      if (feeFilter === 'pending' && !(Number(s.pending) > 0)) return false;
      if (feeFilter === 'cleared' && Number(s.pending) > 0) return false;
      if (dateFrom && (!s.admissionDate || s.admissionDate < dateFrom)) return false;
      if (dateTo && (!s.admissionDate || s.admissionDate > dateTo)) return false;
      if (!q) return true;
      return `${s.name} ${s.studentId} ${s.phone} ${s.hrName} ${s.course} ${s.studyBranch} ${s.hrBranch}`.toLowerCase().includes(q);
    });
  }, [students, query, hrFilter, courseFilter, modeFilter, feeFilter, dateFrom, dateTo]);

  // HR-wise breakdown for the current branch & tab
  const hrBreakdown = useMemo(() => {
    const map = new Map();
    students.forEach((s) => {
      const key = (s.hrName || 'Unassigned').trim();
      if (!map.has(key)) {
        map.set(key, {
          hrName: key,
          hrBranch: s.hrBranch || '',
          total: 0,
          online: 0,
          offline: 0,
          courseFee: 0,
          paid: 0,
          feesThisMonth: 0,
          pending: 0
        });
      }
      const row = map.get(key);
      row.total++;
      if (s.mode === 'Classroom') row.offline++;
      else row.online++;
      row.courseFee += Number(s.courseFee) || 0;
      row.paid += Number(s.paid) || 0;
      row.feesThisMonth += Number(s.feesThisMonth) || 0;
      row.pending += Number(s.pending) || 0;
    });
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [students]);

  const studentTotals = useMemo(() => filteredStudents.reduce((a, s) => ({
    courseFee: a.courseFee + (Number(s.courseFee) || 0),
    paid: a.paid + (Number(s.paid) || 0),
    feesThisMonth: a.feesThisMonth + (Number(s.feesThisMonth) || 0),
    pending: a.pending + (Number(s.pending) || 0)
  }), { courseFee: 0, paid: 0, feesThisMonth: 0, pending: 0 }), [filteredStudents]);

  const hasActiveFilter = Boolean(query || hrFilter || courseFilter || modeFilter || feeFilter || dateFrom || dateTo);

  return (
    <div className="w-full space-y-5 pb-16">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1 border-b border-slate-200/80 pb-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <Building2 className="w-6 h-6 text-[#0e6977]" />
            <span>Branch-wise <span className="text-[#0e6977]">Report</span></span>
            {isBranchDesk && activeBranch && (
              <>
                <span className="text-slate-300">·</span>
                <span className="text-slate-700 font-extrabold text-xl sm:text-2xl">{activeBranch}</span>
              </>
            )}
          </h1>
          <p className="text-xs sm:text-[13px] text-slate-500 font-medium mt-1">
            End-to-end branch admissions, HR-wise breakdown, cross-branch transfers, fee collections, and student-level ledger.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {loading && <span className="text-xs text-slate-400">Loading…</span>}
          <div className="flex items-center bg-slate-100 rounded-xl p-0.5 text-xs font-bold">
            {[['month', 'Month-wise'], ['all', 'All students']].map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPeriod(k)}
                className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all ${period === k ? 'bg-white text-[#0e6977] shadow-xs' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white cursor-pointer"
          >
            {months.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-rose-700 font-semibold">
          Branch-wise report could not load: {error}
        </div>
      )}

      {/* Overall Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiCard label={monthView ? `Admitted · ${monthLabel}` : 'Total Students'} value={num(isBranchDesk && focusRow ? focusRow.own.students : totals.own)} />
        <KpiCard label="Online / Offline" value={`${num(isBranchDesk && focusRow ? focusRow.own.online : totals.online)} / ${num(isBranchDesk && focusRow ? focusRow.own.offline : totals.offline)}`} />
        <KpiCard label="Our HRs → Other" value={num(isBranchDesk && focusRow ? focusRow.outgoing.students : totals.outgoing)} tone="amber" />
        <KpiCard label="Other HRs → Branch" value={num(isBranchDesk && focusRow ? focusRow.incoming.students : totals.incoming)} tone="violet" />
        <KpiCard label={`Fees · ${monthLabel}`} value={inr(isBranchDesk && focusRow ? focusRow.own.fees : totals.fees)} tone="emerald" />
        <KpiCard label="Pending Balance" value={inr(isBranchDesk && focusRow ? focusRow.own.pending : totals.pending)} tone="amber" />
      </div>

      {/* All-Branches Overview Table (Department Head) */}
      {!isBranchDesk && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">All Branches Overview</h3>
              <p className="text-[11px] text-slate-500">Click any branch row to view its end-to-end HR & student breakdown below.</p>
            </div>
            {data?.unassigned?.students > 0 && (
              <button
                type="button"
                onClick={() => setDirTab('unassigned')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                  dirTab === 'unassigned'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
              >
                No branch on record ({num(data.unassigned.students)})
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-2.5" rowSpan={2}>Branch</th>
                  <th className="px-3 py-2 text-center border-l border-slate-200 text-[#0e6977]" colSpan={5}>Own branch students{monthView ? ` · ${monthLabel}` : ''}</th>
                  <th className="px-3 py-2 text-center border-l border-slate-200 text-amber-700" colSpan={3}>Our HRs → other branches</th>
                  <th className="px-3 py-2 text-center border-l border-slate-200 text-violet-700" colSpan={2}>Other HRs → this branch</th>
                </tr>
                <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-3 py-2 text-right border-l border-slate-200">{monthView ? 'Admitted' : 'Students'}</th>
                  <th className="px-3 py-2 text-right">Online / Offline</th>
                  <th className="px-3 py-2 text-right">Admissions</th>
                  <th className="px-3 py-2 text-right">Fees</th>
                  <th className="px-3 py-2 text-right">Pending</th>
                  <th className="px-3 py-2 text-right border-l border-slate-200">Students</th>
                  <th className="px-3 py-2 text-right">Fees</th>
                  <th className="px-3 py-2 text-right">Pending</th>
                  <th className="px-3 py-2 text-right border-l border-slate-200">Students</th>
                  <th className="px-3 py-2 text-right">Fees</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const active = activeBranch === r.branch && dirTab !== 'unassigned';
                  return (
                    <tr
                      key={r.branchId}
                      onClick={() => {
                        setSelectedBranch(r.branch);
                        if (dirTab === 'unassigned') setDirTab('all');
                        resetStudentFilters();
                      }}
                      className={`cursor-pointer transition-colors ${active ? 'bg-teal-50/70' : 'hover:bg-slate-50'}`}
                    >
                      <td className="px-3 py-2.5 font-bold text-slate-900">{active ? '▾' : '▸'} {r.branch}</td>
                      <td className="px-3 py-2.5 text-right font-bold border-l border-slate-100">{num(r.own.students)}</td>
                      <td className="px-3 py-2.5 text-right"><span className="text-sky-700">{num(r.own.online)}</span> / <span className="text-violet-700">{num(r.own.offline)}</span></td>
                      <td className="px-3 py-2.5 text-right">{num(r.own.admissions)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700 font-semibold">{inr(r.own.fees)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700 font-semibold">{inr(r.own.pending)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-amber-800 border-l border-slate-100">{num(r.outgoing.students)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700">{inr(r.outgoing.fees)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700">{inr(r.outgoing.pending)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-violet-800 border-l border-slate-100">{num(r.incoming.students)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700">{inr(r.incoming.fees)}</td>
                    </tr>
                  );
                })}
                {!rows.length && !loading && (
                  <tr><td colSpan={11} className="px-3 py-8 text-center text-slate-400">No branches found.</td></tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-xs">
                    <td className="px-3 py-2.5 text-slate-800 uppercase">Total</td>
                    <td className="px-3 py-2.5 text-right border-l border-slate-200">{num(totals.own)}</td>
                    <td className="px-3 py-2.5 text-right">{num(totals.online)} / {num(totals.offline)}</td>
                    <td className="px-3 py-2.5 text-right">{num(totals.admissions)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{inr(totals.fees)}</td>
                    <td className="px-3 py-2.5 text-right text-amber-700">{inr(totals.pending)}</td>
                    <td className="px-3 py-2.5 text-right text-amber-800 border-l border-slate-200">{num(totals.outgoing)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{inr(totals.outgoingFees)}</td>
                    <td className="px-3 py-2.5 text-right text-amber-700">{inr(totals.outgoingPending)}</td>
                    <td className="px-3 py-2.5 text-right text-violet-800 border-l border-slate-200">{num(totals.incoming)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{inr(totals.incomingFees)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* End-to-End Branch Detail Section */}
      {(focusRow || dirTab === 'unassigned') && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden space-y-4 p-5">
          {/* Header & Direction Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {dirTab === 'unassigned' ? 'Students with No Branch on Record' : `${activeBranch} · End-to-End Details`}
              </h3>
              <p className="text-[11px] text-slate-500">
                {dirTab === 'unassigned'
                  ? 'Students whose study branch is missing or unmatched.'
                  : `${num(focusRow?.own?.students || 0)} studying here (${num(focusRow?.ownByOurHr || 0)} by own HRs, ${num(focusRow?.incoming?.students || 0)} incoming) · ${num(focusRow?.outgoing?.students || 0)} outgoing.`}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {!isBranchDesk && rows.length > 0 && (
                <select
                  value={dirTab === 'unassigned' ? '' : activeBranch}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSelectedBranch(e.target.value);
                      if (dirTab === 'unassigned') setDirTab('all');
                      resetStudentFilters();
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white cursor-pointer"
                >
                  {rows.map((r) => <option key={r.branchId} value={r.branch}>{r.branch}</option>)}
                </select>
              )}
              <button
                type="button"
                onClick={() => downloadCsv(`${dirTab === 'unassigned' ? 'unassigned' : activeBranch}-${dirTab}-${month}.csv`, filteredStudents)}
                disabled={!filteredStudents.length}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download CSV ({filteredStudents.length})</span>
              </button>
            </div>
          </div>

          {/* Direction Tabs */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              ['all', 'All Students', focusRow ? focusRow.own.students + focusRow.outgoing.students : 0, 'bg-[#0e6977] text-white'],
              ['own', 'Own Branch Students', focusRow?.own.students || 0, 'bg-teal-700 text-white'],
              ['outgoing', `${activeBranch || 'Branch'} HRs → Other Branches`, focusRow?.outgoing.students || 0, 'bg-amber-600 text-white'],
              ['incoming', `Other HRs → ${activeBranch || 'Branch'}`, focusRow?.incoming.students || 0, 'bg-violet-600 text-white'],
              ...(!isBranchDesk && data?.unassigned?.students > 0 ? [['unassigned', 'No Branch on Record', data.unassigned.students, 'bg-slate-800 text-white']] : [])
            ].map(([k, label, cnt, activeCls]) => (
              <button
                key={k}
                type="button"
                onClick={() => { setDirTab(k); resetStudentFilters(); }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  dirTab === k ? `${activeCls} shadow-xs` : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {label} ({num(cnt)})
              </button>
            ))}
          </div>

          {/* HR-wise Breakdown Strip */}
          {hrBreakdown.length > 0 && (
            <div className="border border-slate-200/80 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#0e6977]" />
                  HR-wise Breakdown ({hrBreakdown.length} HRs)
                </span>
                {hrFilter && (
                  <button
                    type="button"
                    onClick={() => setHrFilter('')}
                    className="text-[11px] font-bold text-[#0e6977] hover:underline cursor-pointer"
                  >
                    Show all HRs
                  </button>
                )}
              </div>
              <div className="overflow-x-auto max-h-[220px] overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-white border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">HR / Counsellor</th>
                      <th className="px-3 py-2">HR Branch</th>
                      <th className="px-3 py-2 text-right">Students</th>
                      <th className="px-3 py-2 text-right">Online / Offline</th>
                      <th className="px-3 py-2 text-right">Course Fee</th>
                      <th className="px-3 py-2 text-right">Paid (Total)</th>
                      <th className="px-3 py-2 text-right">Fees ({monthLabel})</th>
                      <th className="px-3 py-2 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {hrBreakdown.map((h) => {
                      const picked = hrFilter && hrFilter.toLowerCase() === h.hrName.toLowerCase();
                      return (
                        <tr
                          key={h.hrName}
                          onClick={() => setHrFilter(picked ? '' : h.hrName)}
                          className={`cursor-pointer ${picked ? 'bg-teal-50/80' : 'hover:bg-slate-50'}`}
                        >
                          <td className="px-3 py-2 font-bold text-slate-900">{h.hrName}</td>
                          <td className="px-3 py-2 text-slate-500">{h.hrBranch || '—'}</td>
                          <td className="px-3 py-2 text-right font-bold">{num(h.total)}</td>
                          <td className="px-3 py-2 text-right"><span className="text-sky-700">{num(h.online)}</span> / <span className="text-violet-700">{num(h.offline)}</span></td>
                          <td className="px-3 py-2 text-right font-mono">{inr(h.courseFee)}</td>
                          <td className="px-3 py-2 text-right font-mono text-emerald-700">{inr(h.paid)}</td>
                          <td className="px-3 py-2 text-right font-mono text-sky-700">{inr(h.feesThisMonth)}</td>
                          <td className="px-3 py-2 text-right font-mono text-amber-700">{inr(h.pending)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Student Filters Bar */}
          <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-[#0e6977]" />
                Filter Students
              </span>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetStudentFilters}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                >
                  <X className="w-3 h-3" /> Clear filters
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
              <div className="relative col-span-2 sm:col-span-1 lg:col-span-2">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, ID, phone, HR..."
                  className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-2.5 py-1.5 text-[11px] outline-none focus:border-[#0e6977]"
                />
              </div>
              <select value={hrFilter} onChange={(e) => setHrFilter(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold cursor-pointer">
                <option value="">All HRs</option>
                {filterChoices.hrs.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
              <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold cursor-pointer">
                <option value="">All Courses</option>
                {filterChoices.courses.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold cursor-pointer">
                <option value="">All Modes</option>
                {filterChoices.modes.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <select value={feeFilter} onChange={(e) => setFeeFilter(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold cursor-pointer">
                <option value="">All Fee Status</option>
                <option value="pending">Pending Balance</option>
                <option value="cleared">Fully Cleared</option>
              </select>
              <div className="flex items-center gap-1 col-span-2 sm:col-span-2 lg:col-span-1">
                <input type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} className="w-full bg-white border border-slate-200 rounded-lg px-1.5 py-1.5 text-[10.5px]" title="Admitted from" />
                <input type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} className="w-full bg-white border border-slate-200 rounded-lg px-1.5 py-1.5 text-[10.5px]" title="Admitted to" />
              </div>
            </div>
          </div>

          {/* Full Student Table */}
          <div className="overflow-x-auto border border-slate-100 rounded-xl max-h-[520px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 z-10">
                <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-3 py-2.5">Student</th>
                  <th className="px-3 py-2.5">Course · Mode</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Admitted by</th>
                  <th className="px-3 py-2.5">Studying at</th>
                  <th className="px-3 py-2.5">Admission</th>
                  <th className="px-3 py-2.5 text-right">Course Fee</th>
                  <th className="px-3 py-2.5 text-right">Paid (Total)</th>
                  <th className="px-3 py-2.5 text-right">Fees ({monthLabel})</th>
                  <th className="px-3 py-2.5 text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map((c) => {
                  const badge = DIR_LABELS[c.direction] || DIR_LABELS.own;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <div className="font-bold text-slate-900">{c.name}</div>
                        <div className="text-[10.5px] text-slate-400 font-mono">
                          {c.studentId || '—'}{c.phone ? ` · ${c.phone}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        <div>{c.course || '—'}</div>
                        <div className="text-[10px] text-slate-400">{c.mode === 'Classroom' ? 'Offline' : (c.mode || '—')}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-800">{c.hrName || '—'}</div>
                        <div className="text-[10px] text-slate-400">{c.hrBranch || '—'}</div>
                      </td>
                      <td className="px-3 py-2 font-semibold text-violet-800">{c.studyBranch || '—'}</td>
                      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                        <div>{fmtDate(c.admissionDate)}</div>
                        {c.admittedThisMonth && (
                          <span className="text-[9.5px] font-black px-1.5 py-0.2 rounded bg-teal-50 text-teal-700 border border-teal-200">
                            THIS MONTH
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-700">{inr(c.courseFee)}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700 font-semibold">{inr(c.paid)}</td>
                      <td className="px-3 py-2 text-right font-mono text-sky-700">{inr(c.feesThisMonth)}</td>
                      <td className="px-3 py-2 text-right font-mono text-amber-700 font-semibold">
                        {c.pending ? inr(c.pending) : '—'}
                        {c.pending > 0 && c.nextDueDate && (
                          <div className="text-[9.5px] text-slate-400 font-normal">due {c.nextDueDate}</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!filteredStudents.length && (
                  <tr>
                    <td colSpan={10} className="px-3 py-10 text-center text-slate-400">
                      {listLoading ? 'Loading students…' : `No students found${hasActiveFilter ? ' for the selected filters' : ''}.`}
                    </td>
                  </tr>
                )}
              </tbody>
              {filteredStudents.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-black text-xs">
                    <td colSpan={6} className="px-3 py-2.5 text-right uppercase text-slate-700">
                      Total ({filteredStudents.length} students):
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-900">{inr(studentTotals.courseFee)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-700">{inr(studentTotals.paid)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-sky-700">{inr(studentTotals.feesThisMonth)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-amber-700">{inr(studentTotals.pending)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({ label, value, tone }) {
  const c = tone === 'amber'
    ? 'text-amber-800'
    : tone === 'emerald'
      ? 'text-emerald-700'
      : tone === 'violet'
        ? 'text-violet-700'
        : 'text-slate-900';
  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 shadow-xs">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`text-lg font-extrabold mt-0.5 ${c}`}>{value}</div>
    </div>
  );
}
