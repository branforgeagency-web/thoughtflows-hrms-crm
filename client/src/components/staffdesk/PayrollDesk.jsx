import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Download, Search, Calculator, Send, CheckCircle2, Banknote, Undo2, Printer, X, AlertTriangle, Pencil, Trash2, Plus, Users, Wallet, MinusCircle, IndianRupee } from 'lucide-react';
import {
  getPayrollMe, getPayrollRun, generatePayroll, savePayslipAdjustments, payslipAction, payrollBulkAction, deletePayslip,
  getSalaryStructures, saveSalaryStructure, savePayrollSettings, getAuthToken
} from '../../services/api';
import PaginationBar from '../PaginationBar';
import { errMsg, downloadCsv, todayKey } from './deskUtils';
import { rupees, monthLabel, prevMonth, thisMonth, SLIP_STATUS, printPayslip, fullMonthPay } from './payrollUtils';
import PayrollTotalsDetail from './PayrollTotalsDetail';
import PayslipDownloadRequests from './PayslipDownloadRequests';

// Payroll — salary from the Attendance & Leave register.
//   Only in Admin & Management: every branch — salaries, generate, adjust, approve, mark paid, settings.
// Speed: remember the last payroll data for this browser tab, show it at once
// when the desk is opened again, and refresh it quietly in the background.
// Two requests for the same thing at the same time share one network call.
const payrollCache = { token: '', me: null, run: new Map(), structures: new Map() };
const resetCacheIfNewLogin = () => {
  const t = getAuthToken();
  if (payrollCache.token !== t) Object.assign(payrollCache, { token: t, me: null, run: new Map(), structures: new Map() });
};
const inflight = new Map();
const shared = (key, fn) => {
  if (!inflight.has(key)) inflight.set(key, fn().finally(() => inflight.delete(key)));
  return inflight.get(key);
};
const fetchRun = (month, branch) => shared(`run|${month}|${branch}`, () => getPayrollRun({ month, branch }).then((r) => { payrollCache.run.set(`${month}|${branch}`, r); return r; }));
const fetchStructures = (branch) => shared(`st|${branch}`, () => getSalaryStructures({ branch }).then((r) => { payrollCache.structures.set(branch, r); return r; }));

export default function PayrollDesk() {
  resetCacheIfNewLogin();
  const [access, setAccess] = useState(payrollCache.me);
  const [error, setError] = useState('');
  const [sub, setSub] = useState('run');
  useEffect(() => {
    // Ask for "who am I" and this month's payroll together instead of one after the other
    getPayrollMe().then((a) => { payrollCache.me = a; setAccess(a); }).catch((e) => setError(errMsg(e)));
    fetchRun(prevMonth(), 'all').catch(() => {});
  }, []);

  if (error) return <Err e={error} />;
  if (!access) return <Loading />;
  if (!access.canPrepare) return <Err e={'Payroll is managed only in the Admin & Management dashboard.'} />;
  const subs = [['run', 'Monthly Payroll'], ['structures', 'Salary Structures'], ...(access.canDecideDownloads ? [['downloads', 'Download Requests']] : []), ...(access.canEditSettings ? [['settings', 'Payroll Settings']] : [])];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 p-1 bg-white rounded-xl border border-slate-200">
          {subs.map(([k, l]) => (
            <button key={k} onClick={() => setSub(k)} className={`px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${sub === k ? 'bg-[#0f212d] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>
          ))}
        </div>
        <div className="text-xs text-slate-500">
          {'All employees · you can approve and mark salaries paid'}
        </div>
      </div>
      {sub === 'run' && <RunTab access={access} />}
      {sub === 'downloads' && <PayslipDownloadRequests />}
      {sub === 'structures' && <StructuresTab access={access} />}
      {sub === 'settings' && <SettingsTab settings={access.settings} onSaved={(s) => setAccess({ ...access, settings: s })} />}
    </div>
  );
}

// ---------------------------------------------------------------- shared bits
const Card = ({ children, className = '' }) => <div className={`bg-white rounded-2xl border border-slate-200 ${className}`}>{children}</div>;
const Err = ({ e }) => (e ? <div className="mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{e}</div> : null);
const Ok = ({ m }) => (m ? <div className="mb-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{m}</div> : null);
const Loading = () => <div className="p-8 text-center text-slate-500 text-sm flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" />Loading…</div>;
const Status = ({ s }) => <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${SLIP_STATUS[s]?.cls || ''}`}>{SLIP_STATUS[s]?.label || s}</span>;
const inputCls = 'px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white';

const esiOf = (slip) => (slip.deductions || []).find((d) => d.code === 'ESI')?.amount || 0;

function usePaged(rows) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  useEffect(() => { if (page > totalPages) setPage(1); }, [page, totalPages]);
  const pageRows = rows.slice((page - 1) * limit, page * limit);
  const bar = <PaginationBar page={page} totalPages={totalPages} totalCount={rows.length} limit={limit} onPageChange={setPage} onLimitChange={(n) => { setLimit(n); setPage(1); }} itemLabel="employees" />;
  return { pageRows, bar };
}

function BranchPicker({ access, value, onChange }) {
  if (access.scope !== 'org') return null;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      <option value="all">All branches</option>
      {(access.branches || []).map((b) => <option key={b} value={b}>{b}</option>)}
      <option value="none">No branch (HQ / Online)</option>
    </select>
  );
}

// Attendance + earnings / deductions of one payslip (also used in My Payslips)
export function PayslipBreakdown({ slip }) {
  const a = slip.attendance || {};
  const hourly = slip.payType === 'hourly';
  const chips = hourly ? [
    ['Class days', a.classDays], ['Hours counted', a.payHours], ['Hours logged', a.hours], ['Rate per hour', rupees(slip.structure?.rate)]
  ] : [
    ['Days in month', a.daysInMonth], ['Week offs', a.weekOffs], ['Holidays', a.holidays], ['Present', a.present],
    ['Paid leave (ML)', a.paidLeave], ['Unpaid leave (LOP)', a.unpaidLeave], ['Absent', a.absent], ['Late logins', a.lateMarks],
    ...(a.mlBalance !== undefined ? [['ML left this year', a.mlBalance]] : []),
    ...(a.extraWeekOffs ? [['Extra week offs (LOP)', a.extraWeekOffs]] : []),
    ['LOP days', a.lopDays], ['Paid days', a.paidDays]
  ];
  return (
    <div className="space-y-3 mt-3">
      {a.source === 'sheet' && <div className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-xl px-3 py-2">Attendance from the uploaded sheet{a.sheetName ? ` ("${a.sheetName}")` : ''}{a.blankDays ? ` · ${a.blankDays} blank day(s)` : ''}{a.eodNotDone ? ` · EOD not done ${a.eodNotDone}` : ''}</div>}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {chips.map(([l, v]) => (
          <div key={l} className={`p-2 rounded-xl border ${l === 'Paid days' ? 'border-emerald-200 bg-emerald-50' : l === 'LOP days' && v ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50'}`}>
            <div className="text-[10px] font-bold uppercase text-slate-400">{l}</div>
            <div className="text-base font-black text-slate-800">{v ?? 0}</div>
          </div>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-3 py-2 bg-emerald-50 text-xs font-bold text-emerald-800 uppercase">Earnings</div>
          {(slip.earnings || []).map((e) => <div key={e.code + e.label} className="px-3 py-1.5 flex justify-between text-sm border-t border-slate-100"><span>{e.label}</span><span className="font-semibold">{rupees(e.amount)}</span></div>)}
          <div className="px-3 py-2 flex justify-between text-sm border-t border-slate-200 font-black"><span>Gross</span><span>{rupees(slip.gross)}</span></div>
        </div>
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-3 py-2 bg-rose-50 text-xs font-bold text-rose-800 uppercase">Deductions</div>
          {(slip.deductions || []).length === 0 && <div className="px-3 py-1.5 text-sm text-slate-400 border-t border-slate-100">None</div>}
          {(slip.deductions || []).map((d) => <div key={d.code + d.label} className="px-3 py-1.5 flex justify-between text-sm border-t border-slate-100"><span>{d.label}</span><span className="font-semibold">{rupees(d.amount)}</span></div>)}
          <div className="px-3 py-2 flex justify-between text-sm border-t border-slate-200 font-black"><span>Total</span><span>{rupees(slip.totalDeductions)}</span></div>
        </div>
      </div>
      {slip.lopAmount > 0 && (
        <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          LOP cut: {rupees(slip.fullGross)} monthly ÷ {a.basisDays} days = {rupees(slip.perDay)} per day × {a.lopDays} LOP day(s) = <b>{rupees(slip.lopAmount)}</b>
        </div>
      )}
      <div className="p-3 rounded-xl bg-[#0f212d] text-white flex justify-between items-center"><span className="font-bold">Net pay</span><span className="text-xl font-black">{rupees(slip.net)}</span></div>
      {(slip.employer || []).length > 0 && (
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-3 py-2 bg-slate-50 text-xs font-bold text-slate-600 uppercase">Employer contribution (paid by company — not deducted) · PF wage {rupees(slip.pf?.wage)}</div>
          {slip.employer.map((e) => <div key={e.code} className="px-3 py-1.5 flex justify-between text-sm border-t border-slate-100"><span>{e.label}</span><span className="font-semibold">{rupees(e.amount)}</span></div>)}
          <div className="px-3 py-2 flex justify-between text-sm border-t border-slate-200 font-black"><span>Total employer contribution</span><span>{rupees(slip.employerTotal)}</span></div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Monthly payroll
function RunTab({ access }) {
  const [month, setMonth] = useState(prevMonth());
  const [branch, setBranch] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [picked, setPicked] = useState(new Set());
  const [openId, setOpenId] = useState('');
  const [payForm, setPayForm] = useState(null); // { paidOn, paymentRef }
  const [detail, setDetail] = useState(null); // { kind, filter } — summary card clicked

  const load = useCallback(async () => {
    setData(payrollCache.run.get(`${month}|${branch}`) || null); // last known figures straight away
    setLoading(true);
    try { setData(await fetchRun(month, branch)); setError(''); } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  }, [month, branch]);
  useEffect(() => { load(); setPicked(new Set()); }, [load]);

  const slips = data?.payslips || [];
  const ql = q.trim().toLowerCase();
  const filtered = slips.filter((s) => (!status || s.status === status) && (!ql || `${s.employeeName} ${s.email} ${s.role} ${s.branch}`.toLowerCase().includes(ql)));
  const { pageRows, bar } = usePaged(filtered);
  const open = slips.find((s) => s.id === openId);

  const run = async (fn, okText) => {
    setBusy(true); setMsg(''); setError('');
    try { const r = await fn(); setMsg(typeof okText === 'function' ? okText(r) : okText); await load(); setPicked(new Set()); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const generate = () => run(() => generatePayroll({ month, branch }), (r) => `Payroll for ${monthLabel(month)}: ${r.created} new, ${r.updated} recalculated${r.locked ? `, ${r.locked} already submitted/approved (not changed)` : ''}.`);
  const bulk = (action, extra = {}) => run(() => payrollBulkAction({ action, ids: [...picked], ...extra }), (r) => `${r.done} payslip(s) updated.${r.skipped?.length ? ` Skipped: ${r.skipped.slice(0, 3).join('; ')}${r.skipped.length > 3 ? '…' : ''}` : ''}`);

  const pickedSlips = slips.filter((s) => picked.has(s.id));
  const allOnPage = pageRows.length > 0 && pageRows.every((s) => picked.has(s.id));
  const toggleAll = () => setPicked((p) => { const n = new Set(p); pageRows.forEach((s) => (allOnPage ? n.delete(s.id) : n.add(s.id))); return n; });
  const t = data?.totals || {};

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className={inputCls} />
          <BranchPicker access={access} value={branch} onChange={setBranch} />
          <button disabled={busy} onClick={generate} className="px-3.5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
            <Calculator className="w-4 h-4" />{slips.length ? 'Recalculate drafts' : 'Generate payroll'}
          </button>
          {(loading || busy) && <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search employee" className={`${inputCls} pl-8 w-48`} />
          </div>
          <button onClick={() => downloadCsv(`payroll-${month}${branch !== 'all' ? `-${branch}` : ''}.csv`, [
            { label: 'Employee', key: 'employeeName' }, { label: 'Code', key: 'employeeCode' }, { label: 'Email', key: 'email' }, { label: 'Department', key: 'deptLabel' },
            { label: 'Designation', key: 'designation' }, { label: 'Branch', key: 'branch' }, { label: 'Days in month', get: (s) => s.attendance?.daysInMonth },
            { label: 'Present', get: (s) => s.attendance?.present }, { label: 'Paid leave', get: (s) => s.attendance?.paidLeave }, { label: 'LOP days', get: (s) => s.attendance?.lopDays },
            { label: 'Worked days', get: (s) => s.attendance?.paidDays }, { label: 'Class hours (part time)', get: (s) => (s.payType === 'hourly' ? s.attendance?.payHours : '') }, { label: 'Rate per hour', get: (s) => (s.payType === 'hourly' ? s.structure?.rate : '') }, { label: 'CTC', key: 'ctc' }, { label: 'CTC for month', get: (s) => ['BASIC', 'CONV', 'HRA', 'HRS'].reduce((t, c) => t + (s.earnings.find((e) => e.code === c)?.amount || 0), 0) },
            ...[['BASIC', 'Basic salary'], ['CONV', 'Conveyance'], ['HRA', 'HRA']].map(([c, label]) => ({ label, get: (s) => s.earnings.find((e) => e.code === c)?.amount || 0 })),
            { label: 'Gross pay', get: (s) => ['BASIC', 'CONV', 'HRA', 'HRS'].reduce((t, c) => t + (s.earnings.find((e) => e.code === c)?.amount || 0), 0) },
            ...[['RCH', 'Recharge'], ['CAWD', 'Conv. Allow. Working Days'], ['MED', 'Medical Expenses'], ['MEDW', 'Medi Working'], ['INC', 'Incentives'], ['BON', 'Bonus'], ['FEM', 'Feminine Products'], ['VAR', 'Variable pay'], ['TA', 'TA'], ['ARR', 'Arrears'], ['OE', 'Other earning']].map(([c, label]) => ({ label, get: (s) => s.earnings.find((e) => e.code === c)?.amount || 0 })),
            { label: 'TOTAL', key: 'gross' },
            { label: 'Contribution to PF', get: (s) => s.deductions.find((d) => d.code === 'PF')?.amount || 0 },
            { label: 'Health Insurance/ESI', get: (s) => ['ESI', 'HI'].reduce((t, c) => t + (s.deductions.find((d) => d.code === c)?.amount || 0), 0) },
            ...[['TDS', 'TDS'], ['ADV', 'Salary Advance'], ['PT', 'Professional tax'], ['OD', 'Other deduction']].map(([c, label]) => ({ label, get: (s) => s.deductions.find((d) => d.code === c)?.amount || 0 })),
            { label: 'Total', key: 'totalDeductions' }, { label: 'Net Payable Salary', key: 'net' },
            { label: 'Pay mode', get: (s) => s.structure?.payMode }, { label: 'Status', key: 'status' }, { label: 'Paid on', key: 'paidOn' }, { label: 'Payment ref', key: 'paymentRef' }
          ], filtered)} className={`${inputCls} font-semibold flex items-center gap-1.5 cursor-pointer`}><Download className="w-4 h-4" />Excel</button>
        </div>
      </div>
      <Err e={error} /><Ok m={msg} />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[['employees', 'Employees', t.employees, Users, 'text-slate-700'], ['payslips', 'Payslips', t.payslips, Wallet, 'text-teal-700'], ['gross', 'Gross', rupees(t.gross), IndianRupee, 'text-slate-800'],
          ['deductions', 'Deductions', rupees(t.deductions), MinusCircle, 'text-rose-600'], ['net', 'Net payable', rupees(t.net), Banknote, 'text-emerald-700'], ['waiting', 'Waiting approval', t.submitted, Send, 'text-amber-600']].map(([k, l, v, Icon, tone]) => (
          <button key={k} type="button" disabled={!data} onClick={() => setDetail({ kind: k, filter: '' })} title={`Show ${l.toLowerCase()} details`}
            className="group text-left p-3.5 bg-white rounded-2xl border border-slate-200 cursor-pointer hover:border-teal-400 hover:shadow-md transition disabled:cursor-default">
            <div className="text-[11px] font-bold uppercase text-slate-400 flex items-center gap-1"><Icon className={`w-3.5 h-3.5 ${tone}`} />{l}</div>
            <div className={`text-xl font-black ${tone}`}>{v ?? 0}</div>
            <div className="text-[10px] font-semibold text-teal-600 opacity-0 group-hover:opacity-100 transition">View details →</div>
          </button>
        ))}
      </div>

      {data && (
        <div className={`p-3 rounded-xl border text-sm flex flex-wrap items-center justify-between gap-2 ${data.sheet ? 'bg-teal-50 border-teal-200 text-teal-900' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
          <div>
            {data.sheet
              ? <>Attendance source: <b>uploaded sheet</b> ({data.sheet.fileName || 'sheet'} · {data.sheet.mapped} employees · by {data.sheet.uploadedBy}). Employees not in the sheet use the app login register. </>
              : <>Attendance source: <b>app login register</b>.</>}
          </div>
        </div>
      )}

      {(data?.noStructure?.length > 0 || data?.notGenerated?.length > 0) && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <div>
            {data.noStructure.length > 0 && <div><b>{data.noStructure.length}</b> employee(s) have no salary set and are left out: {data.noStructure.slice(0, 6).map((e) => e.name).join(', ')}{data.noStructure.length > 6 ? '…' : ''} — add them in <b>Salary Structures</b>. <button onClick={() => setDetail({ kind: 'employees', filter: 'noSalary' })} className="underline font-bold cursor-pointer">See full list</button></div>}
            {data.notGenerated.length > 0 && <div><b>{data.notGenerated.length}</b> employee(s) with a salary have no payslip for this month yet — click <b>{slips.length ? 'Recalculate drafts' : 'Generate payroll'}</b>.</div>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[['', `All (${slips.length})`], ['draft', `Draft (${t.draft || 0})`], ['submitted', `Waiting approval (${t.submitted || 0})`], ['approved', `Approved (${t.approved || 0})`], ['paid', `Paid (${t.paid || 0})`]].map(([k, l]) => (
            <button key={k} onClick={() => setStatus(k)} className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${status === k ? 'bg-[#0f212d] text-white border-[#0f212d]' : 'bg-white border-slate-200 text-slate-600'}`}>{l}</button>
          ))}
        </div>
        {picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500">{picked.size} selected</span>
            {pickedSlips.some((s) => s.status === 'draft') && <button disabled={busy} onClick={() => bulk('submit')} className="px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><Send className="w-3.5 h-3.5" />Submit for approval</button>}
            {access.canApprove && pickedSlips.some((s) => ['draft', 'submitted'].includes(s.status)) && <button disabled={busy} onClick={() => bulk('approve')} className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><CheckCircle2 className="w-3.5 h-3.5" />Approve</button>}
            {access.canApprove && pickedSlips.some((s) => s.status === 'approved') && <button disabled={busy} onClick={() => setPayForm({ paidOn: todayKey(), paymentRef: '' })} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><Banknote className="w-3.5 h-3.5" />Mark paid</button>}
            {pickedSlips.some((s) => s.status === 'submitted') && <button disabled={busy} onClick={() => bulk(access.canApprove ? 'reject' : 'reopen')} className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"><Undo2 className="w-3.5 h-3.5" />Back to draft</button>}
          </div>
        )}
      </div>

      {payForm && (
        <Card className="p-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold text-slate-500">Paid on<input type="date" value={payForm.paidOn} onChange={(e) => setPayForm({ ...payForm, paidOn: e.target.value })} className={`${inputCls} block mt-1`} /></label>
          <label className="text-xs font-bold text-slate-500">Payment / UTR reference<input value={payForm.paymentRef} onChange={(e) => setPayForm({ ...payForm, paymentRef: e.target.value })} placeholder="optional" className={`${inputCls} block mt-1 w-56`} /></label>
          <button disabled={busy} onClick={async () => { await bulk('paid', payForm); setPayForm(null); }} className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold cursor-pointer">Mark {pickedSlips.filter((s) => s.status === 'approved').length} as paid</button>
          <button onClick={() => setPayForm(null)} className="px-3 py-2 rounded-xl border border-slate-200 text-sm cursor-pointer">Cancel</button>
        </Card>
      )}

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
            <tr>
              <th className="p-3 w-8"><input type="checkbox" checked={allOnPage} onChange={toggleAll} /></th>
              <th className="p-3 text-left">Employee</th><th className="p-3 text-left">Branch</th>
              <th className="p-3 text-right">Monthly salary</th><th className="p-3 text-right">Paid days</th><th className="p-3 text-right">LOP</th>
              <th className="p-3 text-right">Gross</th><th className="p-3 text-right">ESI</th><th className="p-3 text-right">Deductions</th><th className="p-3 text-right">Net pay</th>
              <th className="p-3 text-left">Status</th><th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {!loading && filtered.length === 0 && (
              <tr><td colSpan={12} className="p-8 text-center text-slate-500">{slips.length ? 'No payslips match the filter.' : `No payroll for ${monthLabel(month)} yet. Set salaries in Salary Structures, then click Generate payroll.`}</td></tr>
            )}
            {pageRows.map((s) => (
              <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="p-3"><input type="checkbox" checked={picked.has(s.id)} onChange={() => setPicked((p) => { const n = new Set(p); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n; })} /></td>
                <td className="p-3">
                  <div className="font-semibold text-slate-800 flex items-center gap-1">{s.employeeName}{s.warnings?.length > 0 && <AlertTriangle title={s.warnings.join('\n')} className="w-3.5 h-3.5 text-amber-500" />}</div>
                  <div className="text-xs text-slate-500">{s.designation || s.role} · {s.deptLabel}</div>
                </td>
                <td className="p-3 text-slate-600">{s.branch || '—'}</td>
                <td className="p-3 text-right text-slate-700">{s.payType === 'hourly' ? `${rupees(s.structure?.rate)} / hr` : rupees(s.fullGross)}</td>
                <td className="p-3 text-right font-semibold">{s.payType === 'hourly' ? `${s.attendance?.payHours || 0} hrs` : `${s.attendance?.paidDays}/${s.attendance?.basisDays}`}</td>
                <td className={`p-3 text-right ${s.attendance?.lopDays ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>{s.attendance?.lopDays || 0}{s.lopAmount > 0 && <div className="text-[10px] font-semibold">−{rupees(s.lopAmount)}</div>}</td>
                <td className="p-3 text-right">{rupees(s.gross)}</td>
                <td className="p-3 text-right">{esiOf(s) ? rupees(esiOf(s)) : '—'}</td>
                <td className="p-3 text-right text-rose-600">{rupees(s.totalDeductions)}</td>
                <td className="p-3 text-right font-black text-emerald-700">{rupees(s.net)}</td>
                <td className="p-3"><Status s={s.status} />{s.provisional && <div className="text-[10px] text-amber-600 font-bold mt-0.5">provisional</div>}</td>
                <td className="p-3 text-right"><button onClick={() => setOpenId(s.id)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold cursor-pointer hover:bg-white">{s.status === 'draft' ? 'Review / edit' : 'View'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {bar}

      {detail && (
        <PayrollTotalsDetail kind={detail.kind} initialFilter={detail.filter} month={month} data={data} access={access} busy={busy}
          onClose={() => setDetail(null)} onOpenSlip={(id) => { setDetail(null); setOpenId(id); }}
          onBulk={(action, ids) => run(() => payrollBulkAction({ action, ids }), (r) => `${r.done} payslip(s) ${action === 'approve' ? 'approved' : 'updated'}.${r.skipped?.length ? ` Skipped: ${r.skipped.slice(0, 3).join('; ')}` : ''}`)} />
      )}
      {open && <SlipPanel slip={open} access={access} onClose={() => setOpenId('')} onChanged={load} />}
    </div>
  );
}

// ---------------------------------------------------------------- one payslip (side panel)
function SlipPanel({ slip, access, onClose, onChanged }) {
  const [adj, setAdj] = useState(() => ({ ...{ recharge: 0, convWorkingDays: 0, medical: 0, mediWorking: 0, incentive: 0, bonus: 0, feminine: 0, variablePay: 0, ta: 0, arrears: 0, otherEarning: 0, healthInsurance: 0, tds: null, advance: 0, otherDeduction: 0, lopOverride: null, note: '' }, ...(slip.adjustments || {}) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(slip);
  useEffect(() => { setCurrent(slip); }, [slip]);
  const draft = current.status === 'draft';

  const save = async () => {
    setBusy(true); setError('');
    try { setCurrent(await savePayslipAdjustments(current.id, adj)); onChanged(); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const act = async (action, extra = {}) => {
    setBusy(true); setError('');
    try { setCurrent(await payslipAction(current.id, { action, ...extra })); onChanged(); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove the draft payslip of ${current.employeeName}? You can generate it again later.`)) return;
    setBusy(true);
    try { await deletePayslip(current.id); onChanged(); onClose(); } catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  const field = (k, label) => (
    <label key={k} className="text-xs font-bold text-slate-500">{label}
      <input type="number" min="0" disabled={!draft} value={adj[k] ?? 0} onChange={(e) => setAdj({ ...adj, [k]: e.target.value })} className={`${inputCls} block mt-1 w-full disabled:bg-slate-50`} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[95] bg-black/40 flex justify-end" onClick={onClose}>
      <div className="w-full max-w-2xl h-full bg-[#f4f8f8] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-lg font-black text-slate-800">{current.employeeName}</div>
            <div className="text-xs text-slate-500">{current.designation || current.role} · {current.deptLabel} · {current.branch || 'No branch'} · {monthLabel(current.month)}</div>
            <div className="mt-1 flex items-center gap-2"><Status s={current.status} />{current.paidOn && <span className="text-xs text-slate-500">Paid {current.paidOn}{current.paymentRef ? ` · ${current.paymentRef}` : ''}</span>}</div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-white cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <Err e={error} />
        {current.warnings?.length > 0 && (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-0.5">{current.warnings.map((w) => <div key={w}>• {w}</div>)}</div>
        )}
        <PayslipBreakdown slip={current} />

        <Card className="p-4 mt-3">
          <div className="text-sm font-bold text-slate-700 mb-2">Adjustments {draft ? '' : '(locked — send back to draft to change)'}</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div className="col-span-full text-[11px] font-black uppercase tracking-wide text-emerald-700">Earnings this month (+)</div>
            {field('recharge', 'Recharge')}{field('convWorkingDays', 'Conv. allow. working days')}{field('medical', 'Medical expenses')}{field('mediWorking', 'Medi working')}
            {field('incentive', 'Incentives')}{field('bonus', 'Bonus')}{field('feminine', 'Feminine products')}{field('variablePay', 'Variable pay')}{field('ta', 'TA')}
            {field('arrears', 'Arrears')}{field('otherEarning', 'Other earning')}
            <div className="col-span-full text-[11px] font-black uppercase tracking-wide text-rose-700 mt-1">Deductions this month (−)</div>
            {field('healthInsurance', 'Health insurance')}
            <label className="text-xs font-bold text-slate-500">TDS
              <input type="number" min="0" disabled={!draft} value={adj.tds ?? ''} placeholder={`auto: ${current.structure?.tdsMonthly || 0}`} onChange={(e) => setAdj({ ...adj, tds: e.target.value === '' ? null : e.target.value })} className={`${inputCls} block mt-1 w-full disabled:bg-slate-50`} />
            </label>
            {field('advance', 'Salary advance')}{field('otherDeduction', 'Other deduction')}
            {current.payType !== 'hourly' && <label className="text-xs font-bold text-slate-500">LOP days (override)
              <input type="number" min="0" step="0.5" disabled={!draft} value={adj.lopOverride ?? ''} placeholder={`auto: ${current.attendance?.attendanceLop ?? 0}`} onChange={(e) => setAdj({ ...adj, lopOverride: e.target.value === '' ? null : e.target.value })} className={`${inputCls} block mt-1 w-full disabled:bg-slate-50`} />
            </label>}
            <label className="text-xs font-bold text-slate-500 col-span-2">Note
              <input disabled={!draft} value={adj.note || ''} onChange={(e) => setAdj({ ...adj, note: e.target.value })} placeholder="e.g. October incentive, 2 LOP waived" className={`${inputCls} block mt-1 w-full disabled:bg-slate-50`} />
            </label>
          </div>
          {draft && <button disabled={busy} onClick={save} className="mt-3 px-3.5 py-2 rounded-xl bg-[#0f212d] text-white text-sm font-bold cursor-pointer disabled:opacity-50">Save &amp; recalculate</button>}
        </Card>

        <div className="mt-3 flex flex-wrap gap-2">
          {draft && <button disabled={busy} onClick={() => act('submit')} className="px-3.5 py-2 rounded-xl bg-amber-500 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Send className="w-4 h-4" />Submit for approval</button>}
          {access.canApprove && ['draft', 'submitted'].includes(current.status) && <button disabled={busy} onClick={() => act('approve')} className="px-3.5 py-2 rounded-xl bg-sky-600 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"><CheckCircle2 className="w-4 h-4" />Approve</button>}
          {access.canApprove && current.status === 'approved' && <button disabled={busy} onClick={() => act('paid', { paidOn: todayKey() })} className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Banknote className="w-4 h-4" />Mark paid today</button>}
          {current.status === 'submitted' && <button disabled={busy} onClick={() => act(access.canApprove ? 'reject' : 'reopen')} className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Undo2 className="w-4 h-4" />Back to draft</button>}
          {access.canApprove && current.status === 'approved' && <button disabled={busy} onClick={() => act('reject')} className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Undo2 className="w-4 h-4" />Back to draft</button>}
          <button onClick={() => printPayslip(current)} className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Printer className="w-4 h-4" />Print payslip</button>
          {draft && <button disabled={busy} onClick={remove} className="px-3.5 py-2 rounded-xl text-rose-600 text-sm font-bold flex items-center gap-1.5 cursor-pointer hover:bg-rose-50"><Trash2 className="w-4 h-4" />Remove draft</button>}
        </div>

        {(current.history || []).length > 0 && (
          <div className="mt-4 text-xs text-slate-500 space-y-0.5">
            <div className="font-bold text-slate-600">History</div>
            {[...current.history].reverse().slice(0, 12).map((h, i) => <div key={i}>{new Date(h.at).toLocaleString('en-IN')} · {h.action} by {h.by}{h.note ? ` — ${h.note}` : ''}</div>)}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Salary structures
const isPartTime = (r) => /part.?time/i.test(r?.role || '');
// Part-time trainers need an hourly rate; everyone else a monthly salary
const salarySet = (r) => Boolean(r.structure) && (isPartTime(r) ? r.structure.payType === 'hourly' && r.structure.rate > 0 : r.structure.payType !== 'hourly');
const EMPTY = { payType: 'monthly', employeeCode: '', designation: '', joiningDate: '', gender: '', ctc: 0, basic: 0, da: 0, hra: 0, conveyance: 0, special: 0, otherAllowance: 0, pfApplicable: false, esiApplicable: false, ptApplicable: false, tdsMonthly: 0, payMode: 'Bank transfer', active: true, note: '' };

function StructuresTab({ access }) {
  const [branch, setBranch] = useState('all');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('');
  const [edit, setEdit] = useState(null);

  const load = useCallback(() => {
    const hit = payrollCache.structures.get(branch);
    if (hit) setRows(hit.rows || []);
    return fetchStructures(branch).then((r) => { setRows(r.rows || []); setError(''); }).catch((e) => setError(errMsg(e)));
  }, [branch]);
  useEffect(() => { load(); }, [load]);

  const ql = q.trim().toLowerCase();
  const list = (rows || []).filter((r) => (!only || (only === 'missing' ? !salarySet(r) : salarySet(r))) && (!ql || `${r.name} ${r.email} ${r.role} ${r.branch}`.toLowerCase().includes(ql)));
  const { pageRows, bar } = usePaged(list);
  const missing = (rows || []).filter((r) => !salarySet(r)).length;
  const monthlyGross = (s) => (s ? Number(s.ctc) || ['basic', 'da', 'hra', 'conveyance', 'special', 'otherAllowance'].reduce((t, k) => t + (Number(s[k]) || 0), 0) : 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <BranchPicker access={access} value={branch} onChange={setBranch} />
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search employee" className={`${inputCls} pl-8 w-52`} />
          </div>
          <select value={only} onChange={(e) => setOnly(e.target.value)} className={inputCls}>
            <option value="">Everyone ({rows?.length || 0})</option>
            <option value="missing">Salary not set ({missing})</option>
            <option value="set">Salary set ({(rows?.length || 0) - missing})</option>
          </select>
        </div>
        <button onClick={() => downloadCsv('salary-structures.csv', [
          { label: 'Employee', key: 'name' }, { label: 'Email', key: 'email' }, { label: 'Department', key: 'deptLabel' }, { label: 'Role', key: 'role' }, { label: 'Branch', key: 'branch' },
          { label: 'CTC', get: (r) => (isPartTime(r) ? '' : monthlyGross(r.structure) || '') }, { label: 'Rate per hour', get: (r) => (isPartTime(r) ? r.structure?.rate || '' : '') }, { label: 'Basic (60%)', get: (r) => r.structure?.basic ?? '' }, { label: 'HRA (30%)', get: (r) => r.structure?.hra ?? '' },
          { label: 'Conveyance (10%)', get: (r) => r.structure?.conveyance ?? '' }, { label: 'PF', get: (r) => (r.structure?.pfApplicable ? 'Yes' : '') }, { label: 'ESI', get: (r) => (r.structure?.esiApplicable ? 'Yes' : '') },
          { label: 'ESI amount', get: (r) => (salarySet(r) && !isPartTime(r) ? fullMonthPay(r.structure, access.settings).esi : '') }, { label: 'Net salary (full month)', get: (r) => (salarySet(r) && !isPartTime(r) ? fullMonthPay(r.structure, access.settings).net : '') }
        ], list)} className={`${inputCls} font-semibold flex items-center gap-1.5 cursor-pointer`}><Download className="w-4 h-4" />Excel</button>
      </div>
      <Err e={error} />
      {!rows && !error && <Loading />}
      {rows && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr><th className="p-3 text-left">Employee</th><th className="p-3 text-left">Branch</th><th className="p-3 text-right">Basic (60%)</th><th className="p-3 text-right">Monthly CTC</th><th className="p-3 text-right">ESI</th><th className="p-3 text-right">Net salary</th><th className="p-3 text-left">Statutory</th><th className="p-3 text-left">Updated</th><th className="p-3" /></tr>
            </thead>
            <tbody>
              {list.length === 0 && <tr><td colSpan={9} className="p-8 text-center text-slate-500">No employees here.</td></tr>}
              {pageRows.map((r) => {
                const s = salarySet(r) ? r.structure : null;
                const hourly = isPartTime(r);
                const pay = s && !hourly ? fullMonthPay(s, access.settings) : null;
                return (
                  <tr key={r.email} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="p-3"><div className="font-semibold text-slate-800">{r.name}</div><div className="text-xs text-slate-500">{r.role} · {r.deptLabel}</div></td>
                    <td className="p-3 text-slate-600">{r.branch || '—'}</td>
                    <td className="p-3 text-right">{s ? (hourly ? '—' : rupees(Math.round(monthlyGross(s) * 0.6))) : <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-bold">Not set</span>}</td>
                    <td className="p-3 text-right font-semibold">{s ? (hourly ? `${rupees(s.rate)} / hr` : rupees(monthlyGross(s))) : '—'}</td>
                    <td className="p-3 text-right">{pay && s.esiApplicable && !pay.esiOver ? rupees(pay.esi) : '—'}</td>
                    <td className="p-3 text-right font-black text-emerald-700">{pay ? rupees(pay.net) : '—'}</td>
                    <td className="p-3 text-xs text-slate-600">{s ? [s.pfApplicable && 'PF', s.esiApplicable && 'ESI', s.tdsMonthly ? 'TDS' : ''].filter(Boolean).join(' · ') || '—' : ''}</td>
                    <td className="p-3 text-xs text-slate-500">{s?.updatedBy || ''}</td>
                    <td className="p-3 text-right"><button onClick={() => setEdit(r)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold cursor-pointer hover:bg-white flex items-center gap-1 ml-auto">{s ? <><Pencil className="w-3 h-3" />Edit</> : <><Plus className="w-3 h-3" />Set salary</>}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      {rows && bar}
      {edit && <StructureForm row={edit} settings={access.settings} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function StructureForm({ row, settings, onClose, onSaved }) {
  const hourly = isPartTime(row);
  const [f, setF] = useState(() => {
    const st0 = row.structure || {};
    const ctc0 = Number(st0.ctc) || ['basic', 'da', 'hra', 'conveyance', 'special', 'otherAllowance'].reduce((t, k) => t + (Number(st0[k]) || 0), 0);
    return { ...EMPTY, ...st0, ctc: ctc0, designation: st0.designation || row.role || '' };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  // Monthly CTC → Basic 60% · HRA 30% · Conveyance 10% (same rule as the server)
  const gross = Math.round(Number(f.ctc) || 0);
  const pBasic = Math.round(gross * 0.6), pHra = Math.round(gross * 0.3), pConv = Math.max(0, gross - pBasic - pHra);
  // PF, ESI and net salary for a full month (same rule as the server)
  const st = settings || {};
  const pay = fullMonthPay({ ...f, ctc: gross }, settings);
  const save = async () => {
    setBusy(true); setError('');
    try { await saveSalaryStructure(row.email, f); onSaved(); } catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  const num = (k, label) => (
    <label key={k} className="text-xs font-bold text-slate-500">{label}
      <input type="number" min="0" value={f[k] ?? 0} onChange={(e) => set(k, e.target.value)} className={`${inputCls} block mt-1 w-full`} />
    </label>
  );
  const check = (k, label) => (
    <label key={k} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={!!f[k]} onChange={(e) => set(k, e.target.checked)} />{label}</label>
  );
  return (
    <div className="fixed inset-0 z-[95] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div><div className="text-lg font-black text-slate-800">Salary — {row.name}</div><div className="text-xs text-slate-500">{row.role} · {row.deptLabel} · {row.branch || 'No branch'} · {row.email}</div></div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <Err e={error} />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
          <label className="text-xs font-bold text-slate-500">Employee code<input value={f.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} className={`${inputCls} block mt-1 w-full`} /></label>
          <label className="text-xs font-bold text-slate-500">Designation<input value={f.designation} onChange={(e) => set('designation', e.target.value)} className={`${inputCls} block mt-1 w-full`} /></label>
          <label className="text-xs font-bold text-slate-500">Joining date<input type="date" value={f.joiningDate || ''} onChange={(e) => set('joiningDate', e.target.value)} className={`${inputCls} block mt-1 w-full`} /></label>
          <label className="text-xs font-bold text-slate-500">Gender
            <select value={f.gender || ''} onChange={(e) => set('gender', e.target.value)} className={`${inputCls} block mt-1 w-full`}><option value="">Not set</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select>
          </label>
          <label className="text-xs font-bold text-slate-500">Pay mode
            <select value={f.payMode} onChange={(e) => set('payMode', e.target.value)} className={`${inputCls} block mt-1 w-full`}><option>Bank transfer</option><option>UPI</option><option>Cheque</option><option>Cash</option></select>
          </label>
          {num('tdsMonthly', 'TDS per month (₹)')}
        </div>
        {hourly ? (
        <div className="mt-4">
          <div className="text-sm font-bold text-slate-700">Part-time pay (by the hour)</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-2">{num('rate', 'Rate per hour (₹)')}</div>
          <div className="text-xs text-slate-500 mt-1">Pay for the month = rate × hours between login and logout, up to the daily Duration set in the Team Roster. Example: ₹300 × 2 hrs × 20 days = ₹12,000. Days without a logout count as 0 hours until the logout time is entered in the Attendance Sheet.</div>
        </div>
        ) : (
        <div className="mt-4">
          <div className="text-sm font-bold text-slate-700">Monthly CTC (full month)</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-2">
            {num('ctc', 'CTC per month (₹)')}
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200"><div className="text-[10px] font-bold uppercase text-slate-500">Basic (60%)</div><div className="text-sm font-black text-slate-800">{rupees(pBasic)}</div></div>
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200"><div className="text-[10px] font-bold uppercase text-slate-500">HRA (30%)</div><div className="text-sm font-black text-slate-800">{rupees(pHra)}</div></div>
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200"><div className="text-[10px] font-bold uppercase text-slate-500">Conveyance (10%)</div><div className="text-sm font-black text-slate-800">{rupees(pConv)}</div></div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200"><div className="text-[10px] font-bold uppercase text-emerald-700">Monthly CTC</div><div className="text-lg font-black text-emerald-800">{rupees(gross)}</div></div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200"><div className="text-[10px] font-bold uppercase text-slate-500">PF wage (full month)</div><div className="text-lg font-black text-slate-800">{f.pfApplicable ? rupees(pay.pfWage) : '—'}</div></div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200"><div className="text-[10px] font-bold uppercase text-slate-500">Employee PF</div><div className="text-lg font-black text-slate-800">{f.pfApplicable ? rupees(pay.pf) : '—'}</div></div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200"><div className="text-[10px] font-bold uppercase text-slate-500">Employee ESI ({pay.esiRate}% of 50% gross)</div><div className="text-lg font-black text-slate-800">{f.esiApplicable && !pay.esiOver ? rupees(pay.esi) : '—'}</div>{pay.esiOver && <div className="text-[11px] font-semibold text-amber-700">Not deducted: 50% of CTC is above {rupees(pay.esiLimit)}</div>}</div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200"><div className="text-[10px] font-bold uppercase text-slate-500">Total deductions</div><div className="text-lg font-black text-slate-800">{rupees(pay.deductions)}</div><div className="text-[11px] text-slate-500">PF + ESI + TDS</div></div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200"><div className="text-[10px] font-bold uppercase text-emerald-700">Net salary (full month)</div><div className="text-lg font-black text-emerald-800">{rupees(pay.net)}</div>{settings?.ptEnabled && f.ptApplicable && <div className="text-[11px] text-slate-600">Before professional tax</div>}</div>
          </div>
          <div className="text-xs text-slate-500 mt-1">Pay for the month = CTC × worked days ÷ days in month (e.g. ₹18,000 × 29 ÷ 30 = ₹17,400). PF = {st.pfRate || 12}% of Basic, capped at ₹{Number(st.pfWageCap || 25000).toLocaleString('en-IN')}; reduced in LOP months. ESI = {pay.esiRate}% of half the month's gross (e.g. ₹40,000 → ₹20,000 × 0.75% = ₹150), only when 50% of the CTC is {rupees(pay.esiLimit)} or less. Net salary = CTC − PF − ESI − TDS.</div>
        </div>
        )}
        <div className="mt-4 flex flex-wrap gap-4">{check('pfApplicable', 'PF')}{check('esiApplicable', 'ESI')}{settings?.ptEnabled && check('ptApplicable', 'Professional tax')}{check('active', 'Include in payroll')}</div>
        <label className="text-xs font-bold text-slate-500 block mt-3">Reason for change (optional)<input value={f.note || ''} onChange={(e) => set('note', e.target.value)} placeholder="e.g. Increment from Nov 2026" className={`${inputCls} block mt-1 w-full`} /></label>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm cursor-pointer">Cancel</button>
          <button disabled={busy} onClick={save} className="px-4 py-2 rounded-xl bg-[#00897b] text-white text-sm font-bold cursor-pointer disabled:opacity-50">Save salary</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Settings
function SettingsTab({ settings, onSaved }) {
  const [f, setF] = useState(() => JSON.parse(JSON.stringify(settings || {})));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const states = useMemo(() => Object.keys(f.ptSlabs || {}), [f.ptSlabs]);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setSlab = (state, i, k, v) => setF((x) => {
    const slabs = { ...x.ptSlabs, [state]: x.ptSlabs[state].map((s, j) => (j === i ? { ...s, [k]: v === '' && k === 'upto' ? null : v } : s)) };
    return { ...x, ptSlabs: slabs };
  });
  const save = async () => {
    setBusy(true); setError(''); setMsg('');
    try {
      const body = { ...f, unpaidLeaveCodes: String(f.unpaidLeaveCodes || '').split ? String(f.unpaidLeaveCodes).split(',').map((s) => s.trim()) : f.unpaidLeaveCodes };
      const s = await savePayrollSettings(body); setF(s); onSaved(s); setMsg('Payroll settings saved. Recalculate draft payslips to apply them.');
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const n = (k, label, hint) => (
    <label className="text-xs font-bold text-slate-500">{label}
      <input type="number" min="0" step="any" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} className={`${inputCls} block mt-1 w-full`} />
      {hint && <span className="font-normal text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
  return (
    <div className="space-y-4 max-w-4xl">
      <Err e={error} /><Ok m={msg} />
      <Card className="p-4">
        <div className="text-sm font-bold text-slate-700 mb-3">Attendance → pay</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="text-xs font-bold text-slate-500">Per-day salary basis
            <select value={f.lopBasis} onChange={(e) => set('lopBasis', e.target.value)} className={`${inputCls} block mt-1 w-full`}>
              <option value="calendar">Calendar days (÷ 28–31)</option><option value="working">Working days (week-offs & holidays excluded)</option>
            </select>
          </label>
          <label className="text-xs font-bold text-slate-500">Unpaid leave types
            <input value={Array.isArray(f.unpaidLeaveCodes) ? f.unpaidLeaveCodes.join(', ') : f.unpaidLeaveCodes || ''} onChange={(e) => set('unpaidLeaveCodes', e.target.value)} className={`${inputCls} block mt-1 w-full`} />
            <span className="font-normal text-[11px] text-slate-400">Leave codes cut from salary, e.g. LOP</span>
          </label>
        </div>
        <div className="text-xs text-slate-500 mt-2">LOP days = absent days + ½ for each half day (worked less than the half-day minutes in Policy &amp; Holidays) + unpaid leave. Approved paid leave, week-offs and holidays are paid. Late logins do not cut salary.</div>
      </Card>
      <Card className="p-4">
        <div className="text-sm font-bold text-slate-700 mb-1">Provident Fund (EPF Scheme 2026)</div>
        <div className="text-xs text-slate-500 mb-3">PF wage = Basic + DA, but at least 50% of the monthly salary; reduced in LOP months. Employee and employer each pay {f.pfRate || 12}% of PF wage. Ceiling ₹25,000 from 17 Sep 2026 (was ₹15,000).</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {n('pfRate', 'PF % (employee & employer)')}{n('pfWageCap', 'PF wage ceiling (₹)')}{n('epsRate', 'Employer EPS %', 'rest of employer 12% goes to EPF')}{n('edliRate', 'EDLI %')}{n('pfAdminRate', 'PF admin charges %')}
        </div>
        <div className="mt-3 flex flex-wrap gap-5 text-sm text-slate-700">
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.pfRestrictToCeiling !== false} onChange={(e) => set('pfRestrictToCeiling', e.target.checked)} />Restrict PF to the wage ceiling (max ₹{Math.round((Number(f.pfWageCap) || 0) * (Number(f.pfRate) || 0) / 100).toLocaleString('en-IN')}/month)</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.pf50Rule !== false} onChange={(e) => set('pf50Rule', e.target.checked)} />50% wage rule (Labour Codes)</label>
        </div>
      </Card>
      <Card className="p-4">
        <div className="text-sm font-bold text-slate-700 mb-3">ESI (only for employees ticked for ESI)</div>
        <div className="text-xs text-slate-500 -mt-2 mb-3">ESI wage = 50% of gross pay. Example: gross ₹40,000 → ₹20,000 × 0.75% = ₹150.</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {n('esiRate', 'Employee ESI %')}{n('esiEmployerRate', 'Employer ESI %', 'not deducted — added to cost to company')}{n('esiGrossLimit', 'ESI wage limit (₹)', `50% of CTC up to this (CTC up to ₹${((Number(f.esiGrossLimit) || 0) * 2).toLocaleString('en-IN')})`)}
        </div>
      </Card>
      <Card className="p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-sm font-bold text-slate-700">Professional tax (per month, on gross) — by branch state</div>
          <label className="text-xs font-bold text-slate-500 flex items-center gap-2">Online / no-branch staff use
            <select value={f.defaultState} onChange={(e) => set('defaultState', e.target.value)} className={inputCls}>{states.filter((s) => !/\(women\)$/.test(s)).map((s) => <option key={s}>{s}</option>)}</select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 mb-2"><input type="checkbox" checked={f.ptEnabled === true} onChange={(e) => set('ptEnabled', e.target.checked)} />Deduct professional tax (off = no PT, as in the salary sheet)</label>
        <div className="text-xs text-amber-700 mb-3">These are starting values — please confirm the current slabs with your accountant before running payroll.</div>
        <div className="grid sm:grid-cols-2 gap-3">
          {states.map((st) => (
            <div key={st} className="rounded-xl border border-slate-200 p-3">
              <div className="font-bold text-sm text-slate-700 mb-1">{st}</div>
              {/\(women\)$/.test(st) && <div className="text-[11px] text-slate-500 mb-1">Used for women employees (Gender = Female in their salary).</div>}
              {(f.ptSlabs[st] || []).map((s, i) => (
                <div key={i} className="flex items-center gap-2 text-xs mb-1">
                  <span className="text-slate-500 w-16">Gross ≤</span>
                  <input type="number" value={s.upto ?? ''} placeholder="above" onChange={(e) => setSlab(st, i, 'upto', e.target.value)} className="px-2 py-1 rounded-lg border border-slate-200 w-24" />
                  <span className="text-slate-500">PT ₹</span>
                  <input type="number" value={s.amount} onChange={(e) => setSlab(st, i, 'amount', e.target.value)} className="px-2 py-1 rounded-lg border border-slate-200 w-20" />
                  <span className="text-slate-500">Feb ₹</span>
                  <input type="number" value={s.febAmount ?? ''} placeholder="same" title="Different amount in February (e.g. Maharashtra ₹300). Leave empty if the same." onChange={(e) => setSlab(st, i, 'febAmount', e.target.value === '' ? null : e.target.value)} className="px-2 py-1 rounded-lg border border-slate-200 w-16" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </Card>
      <button disabled={busy} onClick={save} className="px-4 py-2 rounded-xl bg-[#00897b] text-white text-sm font-bold cursor-pointer disabled:opacity-50">Save payroll settings</button>
    </div>
  );
}
