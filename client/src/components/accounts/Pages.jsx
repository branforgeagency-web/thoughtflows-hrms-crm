import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { inr, inrFull, num } from '../founders/format';
import { EntryPanel, ExpensePanel, PayPanel, ReceiptPanel, SlipPanel, StudentPanel } from './forms';
import { CARD, Chips, Downloads, Find, Input, Loading, MAIN, PLAIN, Pager, RING, Table, Tag, Trouble, useAccounts } from './ui';

// The pages of the Accounts dashboard. All figures come from server/src/routes/accounts.js.
const PERIODS = [['today', 'Today'], ['month', 'This month'], ['lastMonth', 'Last month'], ['fy', 'This financial year'], ['lastFy', 'Last financial year'], ['all', 'All time'], ['custom', 'Choose dates']];
export const START = { range: 'month', from: '', to: '', branch: '' };
const clean = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v));

function Bar({ title, children }) { return <header className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-extrabold tracking-tight">{title}</h2><div className="flex flex-wrap items-center gap-2">{children}</div></header>; }

export function Filters({ value, onChange, options, period = true }) {
  const set = (x) => onChange({ ...value, ...x });
  return (
    <div className="flex flex-wrap items-end gap-3">
      {period && <Chips label="Period" items={PERIODS} value={value.range} onPick={(range) => set({ range, ...(range === 'custom' && !value.from ? { from: `${options.today.slice(0, 8)}01`, to: options.today } : {}) })} />}
      {period && value.range === 'custom' && <span className="flex items-center gap-2 text-sm font-semibold"><span className="w-40"><Input type="date" aria-label="From" value={value.from} onChange={(e) => set({ from: e.target.value })} /></span>to<span className="w-40"><Input type="date" aria-label="To" value={value.to} onChange={(e) => set({ to: e.target.value })} /></span></span>}
      <select aria-label="Branch" value={value.branch} onChange={(e) => set({ branch: e.target.value })} className={`h-10 cursor-pointer rounded-xl border border-[#c4d3db] bg-white px-3 text-sm font-bold ${RING}`}><option value="">All branches</option>{[options.headOffice, ...options.branches].map((b) => <option key={b}>{b}</option>)}</select>
    </div>
  );
}

// ---- Home ------------------------------------------------------------------------
const IN = '#0f6c8f'; const OUT = '#d08a1d';
function MonthChart({ months }) {
  const [at, setAt] = useState(null);
  const max = Math.max(1, ...months.flatMap((m) => [m.fees, m.out]));
  const m = at == null ? null : months[at];
  return (
    <section className={`${CARD} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-extrabold">Money in and out by month</h3>
        <span className="flex gap-4 text-[13px] font-semibold text-[#536a75]"><span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm" style={{ background: IN }} />Fees received</span><span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm" style={{ background: OUT }} />Money out</span></span></div>
      <p className="mt-1 h-5 text-[13px] font-semibold text-[#234551] tabular-nums" aria-live="polite">{m ? `${m.name}: in ${inrFull(m.fees)}, out ${inrFull(m.out)}, profit ${inrFull(m.profit)}` : 'Point at a month to see its figures.'}</p>
      <div className="mt-3 flex h-48 items-end gap-1 border-b border-[#c4d3db] sm:gap-2" onMouseLeave={() => setAt(null)}>
        {months.map((x, i) => (
          <button key={x.name} type="button" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)} aria-label={`${x.name}: in ${inrFull(x.fees)}, out ${inrFull(x.out)}`} className={`flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 rounded-t-lg ${at === i ? 'bg-[#e6eef2]' : ''} ${RING}`}>
            {[[x.fees, IN], [x.out, OUT]].map(([v, c]) => <span key={c} className="w-full max-w-[18px] rounded-t" style={{ height: `${Math.max(0, (v / max) * 100)}%`, minHeight: v > 0 ? 2 : 0, background: c }} />)}
          </button>
        ))}
      </div>
      <div className="flex gap-1 pt-1.5 text-center text-xs font-medium text-[#536a75] sm:gap-2">{months.map((x) => <span key={x.name} className="min-w-0 flex-1 truncate">{x.name.split(' ')[0]}</span>)}</div>
    </section>
  );
}
export function HomePage({ filters, onFilters, options, go, reload }) {
  const { data, error, same, again } = useAccounts('summary', clean(filters), reload);
  const f = data?.figures;
  const parts = f && [['Fees received', f.fees, 'text-white', `${num(f.receipts)} receipts`, () => go('receipts')], ['Refunds', -f.refunds, '', '', () => go('approvals', { kind: 'refund', status: '' })], ['Expenses', -f.expenses, '', '', () => go('expenses')], ['Salaries paid', -f.salaries, '', '', () => go('payroll')]];
  const jobs = f && [
    [f.unchecked, 'receipts to check with the bank', inrFull(f.uncheckedAmount), () => go('receipts', { state: 'unchecked' })],
    [f.overdueStudents, 'students with overdue fees', inrFull(f.overdue), () => go('fees', { state: 'overdue' })],
    [f.waiting, options.canApprove ? 'entries waiting for your approval' : 'entries waiting for Admin', inrFull(f.waitingAmount), () => go('approvals')]
  ];
  return (
    <div className="space-y-5">
      <Bar title="Accounts" />
      <Filters value={filters} onChange={onFilters} options={options} />
      <Trouble error={error} again={again} />
      {!data && !error && <Loading rows={4} />}
      {data && (
        <div className={`space-y-5 ${same ? '' : 'opacity-60'}`}>
          {/* The account of the period, read as one line: fees less what went out is the profit */}
          <section aria-label={`Profit, ${data.period}`} className="overflow-hidden rounded-3xl bg-[#0f4f6b] text-white">
            <div className="grid sm:grid-cols-2 xl:grid-cols-[repeat(4,1fr)_1.25fr]">
              {parts.map(([label, v, , note, open]) => <button key={label} type="button" onClick={open} className="flex flex-col items-start justify-start border-b border-white/15 p-5 text-left hover:bg-white/10 cursor-pointer focus:outline-none focus-visible:bg-white/15 sm:p-6 xl:border-b-0 xl:border-r"><span className="block text-sm font-semibold text-[#c5dde7]">{label}</span><span className="mt-1 block text-2xl font-extrabold tabular-nums tracking-tight" title={inrFull(v)}>{v < 0 ? `− ${inr(-v)}` : inr(v)}</span><span className="text-[13px] text-[#c5dde7]">{note}</span></button>)}
              <div className="bg-[#f2b94b] p-5 text-[#12262f] sm:col-span-2 sm:p-6 xl:col-span-1"><span className="block text-sm font-bold">{f.profit < 0 ? 'Loss' : 'Profit'}</span><span className="mt-1 block text-3xl font-extrabold tabular-nums tracking-tight" title={inrFull(f.profit)}>{inr(Math.abs(f.profit))}</span><span className="text-[13px] font-semibold">{data.period}</span></div>
            </div>
          </section>
          {data.notes.map((n) => <p key={n} className="text-[13px] font-medium text-[#536a75]">{n}</p>)}
          <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
            <MonthChart months={data.months} />
            <div className="space-y-5">
              <section className={`${CARD} p-2`}><h3 className="px-4 pb-1 pt-3 text-base font-extrabold">To do</h3>
                {jobs.map(([n, label, amount, open]) => <button key={label} type="button" onClick={open} className={`flex w-full items-center gap-4 rounded-xl px-4 py-3 text-left hover:bg-[#f0f5f8] cursor-pointer ${RING}`}><span className={`min-w-[3ch] text-2xl font-extrabold tabular-nums ${n ? 'text-[#a35f00]' : 'text-[#7d919b]'}`}>{num(n)}</span><span className="min-w-0 text-sm font-semibold">{label}<span className="block text-[13px] font-medium text-[#536a75] tabular-nums">{amount}</span></span></button>)}
              </section>
              <section className={`${CARD} grid grid-cols-2 divide-x divide-[#e3ebef] p-5`}>
                <button type="button" onClick={() => go('fees')} className={`rounded-lg pr-4 text-left cursor-pointer ${RING}`}><span className="text-sm font-semibold text-[#536a75]">Pending fees now</span><span className="block text-xl font-extrabold tabular-nums" title={inrFull(f.pending)}>{inr(f.pending)}</span><span className="text-[13px] text-[#536a75]">{num(f.owing)} students</span></button>
                <div className="pl-4"><span className="text-sm font-semibold text-[#536a75]">Petty cash in hand</span><span className="block text-xl font-extrabold tabular-nums">{inr(f.petty)}</span><span className="text-[13px] text-[#536a75]">Fees today {inr(f.todayFees)}</span></div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- lists with a page, a search box and a download ------------------------------------
function useList(path, params) {
  const key = JSON.stringify(params);
  const [page, setPage] = useState(1);
  const [last, setLast] = useState(key);
  const at = last === key ? page : 1;
  useEffect(() => { setLast(key); setPage(1); }, [key]);
  return { ...useAccounts(path, { ...clean(params), page: at, limit: 25 }), setPage };
}
function Listing({ list, children }) {
  const { data, error, again, setPage } = list;
  return <section className={`${CARD} p-3 sm:p-5`}><Trouble error={error} again={again} />{!data && !error && <Loading />}{data && children(data)}{data?.note && data.rows.length > 0 && <p className="px-3 pt-3 text-[13px] font-medium text-[#536a75]">{data.note}</p>}<Pager data={data} onPage={setPage} /></section>;
}

export function FeesPage({ filters, onFilters, options, first }) {
  const [state, setState] = useState(first?.state || 'owing'); const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const params = { state, q, branch: filters.branch };
  const list = useList('fees', params);
  return (
    <div className="space-y-5">
      <Bar title="Student fees"><Downloads params={clean({ list: 'fees', ...params })} name="student fees" /></Bar>
      <div className="flex flex-wrap items-center gap-3"><Chips label="Show" value={state} onPick={setState} items={[['owing', 'Pending'], ['overdue', 'Overdue'], ['paid', 'Fully paid'], ['all', 'All students']]} /><Filters period={false} value={filters} onChange={onFilters} options={options} /><Find value={q} onChange={setQ} label="Name, ID or phone" /></div>
      <Listing list={list}>{(d) => <Table dim={!list.same} rows={d.rows} total={d.totals} empty="No students here." columns={[
        { k: 'name', label: 'Student', render: (r) => <>{r.name}<span className="block text-[13px] font-medium text-[#536a75]">{r.sid}{r.phone && `, ${r.phone}`}</span></> },
        { k: 'branch', label: 'Branch' }, { k: 'hr', label: 'HR' }, { k: 'fee', label: 'Course fee', f: 'inr' }, { k: 'paid', label: 'Paid', f: 'inr' }, { k: 'bal', label: 'Pending', f: 'inr' },
        { k: 'due', label: 'Due date', f: 'day', render: (r) => <span className={r.late ? 'font-bold text-[#a8321f]' : ''}>{r.due ? new Date(`${r.due}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–'}</span> }
      ]} action={(r) => <span className="inline-flex gap-2">{r.bal > 0 && <button type="button" className={PLAIN} onClick={() => setOpen({ sid: r.sid || r.id, start: 'pay' })}>Add payment</button>}<button type="button" className={PLAIN} onClick={() => setOpen({ sid: r.sid || r.id })}>Open</button></span>} />}</Listing>
      {open && <StudentPanel {...open} options={options} onClose={() => setOpen(null)} onChanged={list.again} />}
    </div>
  );
}

export function ReceiptsPage({ filters, onFilters, options, first }) {
  const [state, setState] = useState(first?.state || 'all'); const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const params = { ...filters, state, q };
  const list = useList('receipts', params);
  return (
    <div className="space-y-5">
      <Bar title="Receipts"><Downloads params={clean({ list: 'receipts', ...params })} name="receipts" /></Bar>
      <Filters value={filters} onChange={onFilters} options={options} />
      <div className="flex flex-wrap items-center gap-3"><Chips label="Show" value={state} onPick={setState} items={[['all', 'All'], ['unchecked', 'Not checked'], ['checked', 'Checked'], ['twice', 'Same transaction ID'], ['cancelled', 'Cancelled'], ['changes', 'Corrections and refunds']]} /><Find value={q} onChange={setQ} label="Student, receipt or transaction ID" /></div>
      <Listing list={list}>{(d) => <Table dim={!list.same} rows={d.rows} total={d.totals} empty="No receipts for these choices." columns={[
        { k: 'day', label: 'Date', f: 'day' },
        { k: 'name', label: 'Student', render: (r) => <><span className="font-semibold">{r.name}</span><span className="block text-[13px] text-[#536a75]">{r.no || r.sid}</span></> },
        { k: 'branch', label: 'Branch' },
        { k: 'mode', label: 'Paid by', render: (r) => <>{r.mode || '–'}{r.ref && <span className="block text-[13px] text-[#536a75]">{r.ref}</span>}{r.twice && <span className="block text-[13px] font-bold text-[#a8321f]">Also on {r.twice}</span>}</> },
        { k: 'by', label: 'Entered by' }, { k: 'state', label: 'Status', render: (r) => <Tag>{r.state}</Tag> }, { k: 'amount', label: 'Amount', f: 'inr' }
      ]} action={(r) => <button type="button" className={PLAIN} onClick={() => setOpen(r)}>Open</button>} />}</Listing>
      {open && <ReceiptPanel receipt={open} options={options} onClose={() => setOpen(null)} onChanged={list.again} />}
    </div>
  );
}

const entryColumns = (kind) => [
  { k: 'day', label: 'Date', f: 'day' },
  { k: 'paidTo', label: kind ? 'Paid to' : 'Entry', render: (r) => <><span className="font-semibold">{r.paidTo || r.kindLabel}</span><span className="block text-[13px] text-[#536a75]">{[r.kind === 'expense' ? r.category : r.kindLabel, r.note].filter(Boolean).join(', ')}</span></> },
  { k: 'branch', label: 'Branch' }, { k: 'mode', label: 'Paid by', render: (r) => <>{r.mode}{r.ref && <span className="block text-[13px] text-[#536a75]">{r.ref}</span>}</> },
  { k: 'requestedBy', label: 'Entered by' }, { k: 'statusLabel', label: 'Status', render: (r) => <Tag>{r.statusLabel}</Tag> }, { k: 'amount', label: 'Amount', f: 'inr' }
];

export function ExpensesPage({ filters, onFilters, options }) {
  const [status, setStatus] = useState(''); const [q, setQ] = useState('');
  const [open, setOpen] = useState(null); const [add, setAdd] = useState('');
  const params = { ...filters, status, q, kind: 'spend' };
  const list = useList('entries', params);
  const { data: sum, again } = useAccounts('summary', clean(filters));
  const changed = () => { list.again(); again(); };
  return (
    <div className="space-y-5">
      <Bar title="Expenses"><Downloads params={clean({ list: 'entries', ...params })} name="expenses" /><button type="button" className={PLAIN} onClick={() => setAdd('petty')}>Give petty cash</button><button type="button" className={MAIN} onClick={() => setAdd('expense')}><Plus className="h-4 w-4" />Add expense</button></Bar>
      <Filters value={filters} onChange={onFilters} options={options} />
      {sum?.petty.length > 0 && <section className={`${CARD} flex flex-wrap gap-x-8 gap-y-3 p-5`} aria-label="Petty cash in hand"><h3 className="w-full text-base font-extrabold">Petty cash in hand</h3>{sum.petty.map((p) => <div key={p.name}><span className="block text-[13px] font-semibold text-[#536a75]">{p.name}</span><span className="text-lg font-extrabold tabular-nums">{inrFull(p.balance)}</span>{p.waiting > 0 && <span className="block text-[13px] text-[#536a75]">{inrFull(p.waiting)} waiting</span>}</div>)}</section>}
      <div className="flex flex-wrap items-center gap-3"><Chips label="Show" value={status} onPick={setStatus} items={[['', 'All'], ['approved', 'Approved'], ['pending', 'Waiting'], ['rejected', 'Rejected']]} /><Find value={q} onChange={setQ} label="Paid to, type or note" /></div>
      <Listing list={list}>{(d) => <Table dim={!list.same} rows={d.rows} total={d.totals} empty="No expenses for these choices. Use “Add expense” to enter the first one." columns={entryColumns('spend')} action={(r) => <button type="button" className={PLAIN} onClick={() => setOpen(r)}>Open</button>} />}</Listing>
      {add && <ExpensePanel kind={add} branch={filters.branch} options={options} onClose={() => setAdd('')} onChanged={changed} />}
      {open && <EntryPanel entry={open} options={options} onClose={() => setOpen(null)} onChanged={changed} />}
    </div>
  );
}

export function ApprovalsPage({ options, first }) {
  const [status, setStatus] = useState(first?.status ?? 'pending'); const [kind, setKind] = useState(first?.kind || '');
  const [open, setOpen] = useState(null);
  const list = useList('entries', { range: 'all', status, kind });
  return (
    <div className="space-y-5">
      <Bar title="Approvals" />
      <p className="text-sm font-medium text-[#536a75]">{options.canApprove ? 'Nothing here counts in the accounts until you approve it.' : 'Expenses, petty cash, refunds and salary payments count only after Admin approves them.'}</p>
      <div className="flex flex-wrap items-center gap-3"><Chips label="Status" value={status} onPick={setStatus} items={[['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['', 'All']]} /><Chips label="Entry" value={kind} onPick={setKind} items={[['', 'Everything'], ['expense', 'Expenses'], ['petty', 'Petty cash'], ['refund', 'Refunds'], ['salary', 'Salaries']]} /></div>
      <Listing list={list}>{(d) => <Table dim={!list.same} rows={d.rows} total={d.totals} empty={status === 'pending' ? 'Nothing is waiting for approval.' : 'Nothing here yet.'} columns={entryColumns('')} action={(r) => <button type="button" className={r.status === 'pending' && options.canApprove ? MAIN : PLAIN} onClick={() => setOpen(r)}>{r.status === 'pending' && options.canApprove ? 'Review' : 'Open'}</button>} />}</Listing>
      {open && <EntryPanel entry={open} options={options} onClose={() => setOpen(null)} onChanged={list.again} />}
    </div>
  );
}

export function PayrollPage({ filters, onFilters, options }) {
  const [month, setMonth] = useState(() => { const [y, m] = options.today.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); });
  const [picked, setPicked] = useState([]); const [pay, setPay] = useState(null); const [slip, setSlip] = useState('');
  const params = { month, branch: filters.branch };
  const { data, error, same, again } = useAccounts('payroll', clean(params));
  useEffect(() => setPicked([]), [month, filters.branch]);
  const due = useMemo(() => (data?.rows || []).filter((r) => r.state === 'topay'), [data]);
  const chosen = due.filter((r) => picked.includes(r.id));
  const monthName = new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  return (
    <div className="space-y-5">
      <Bar title="Payroll"><Downloads params={clean({ list: 'payroll', ...params })} name="salaries" /><button type="button" className={MAIN} disabled={!chosen.length || !same} onClick={() => setPay(chosen)}>Pay {chosen.length || ''} {chosen.length ? `(${inrFull(chosen.reduce((t, r) => t + r.net, 0))})` : 'selected'}</button></Bar>
      <div className="flex flex-wrap items-center gap-3"><span className="w-44"><Input type="month" aria-label="Month" value={month} max={options.today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} /></span><Filters period={false} value={filters} onChange={onFilters} options={options} /></div>
      <Trouble error={error} again={again} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">{[['To pay', data.totals.topay], ['Waiting for approval', data.totals.waiting], ['Paid', data.totals.paid]].map(([label, t]) => <div key={label} className={`${CARD} p-5`}><span className="text-sm font-semibold text-[#536a75]">{label}</span><span className="block text-xl font-extrabold tabular-nums">{inrFull(t.amount)}</span><span className="text-[13px] text-[#536a75]">{num(t.n)} employees</span></div>)}</div>
          {data.notReady > 0 && <p className="rounded-xl bg-[#fdf0d3] px-4 py-3 text-sm font-semibold text-[#7a4f05]">{data.notReady} {data.notReady === 1 ? 'payslip' : 'payslips'} of {monthName} {data.notReady === 1 ? 'is' : 'are'} still being prepared by Admin. Admin must approve them before they appear here.</p>}
          <section className={`${CARD} p-3 sm:p-5`}>
            {due.length > 0 && <label className="mb-2 flex w-fit cursor-pointer items-center gap-2.5 px-3 py-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5 accent-[#0f4f6b]" checked={chosen.length === due.length} onChange={(e) => setPicked(e.target.checked ? due.map((r) => r.id) : [])} />Select all to pay</label>}
            <Table dim={!same} rows={data.rows} empty={`No approved payslips for ${monthName}. Admin prepares and approves them in Admin & Management, Payroll.`} columns={[
              { k: 'name', label: 'Employee', render: (r) => <label className="flex items-center gap-2.5">{r.state === 'topay' ? <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#0f4f6b]" aria-label={`Select ${r.name}`} checked={picked.includes(r.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} /> : due.length > 0 && <span className="w-5 shrink-0" />}<span>{r.name}<span className="block text-[13px] font-medium text-[#536a75]">{r.designation}</span></span></label> },
              { k: 'branch', label: 'Branch' }, { k: 'gross', label: 'Gross', f: 'inr' }, { k: 'deductions', label: 'Deductions', f: 'inr' }, { k: 'net', label: 'Net pay', f: 'inr' }, { k: 'stateLabel', label: 'Status', render: (r) => <Tag>{r.stateLabel}</Tag> }, { k: 'paidOn', label: 'Paid on', f: 'day' }
            ]} action={(r) => <button type="button" className={PLAIN} onClick={() => setSlip(r.id)}>Payslip</button>} />
          </section>
        </>
      )}
      {pay && <PayPanel rows={pay} month={monthName} options={options} onClose={() => setPay(null)} onChanged={() => { setPicked([]); again(); }} />}
      {slip && <SlipPanel id={slip} onClose={() => setSlip('')} />}
    </div>
  );
}

export function ReportsPage({ filters, onFilters, options }) {
  const { data, error, same, again } = useAccounts('summary', clean(filters));
  const [key, setKey] = useState('months');
  const r = data?.reports.find((x) => x.key === key);
  return (
    <div className="space-y-5">
      <Bar title="Reports">{r && <Downloads params={clean({ ...filters, report: key })} name={r.title} />}</Bar>
      <Filters value={filters} onChange={onFilters} options={options} />
      <Trouble error={error} again={again} />{!data && !error && <Loading />}
      {r && (
        <section className={`${CARD} p-3 sm:p-5`}>
          <div className="px-1 pb-3"><Chips label="Report" value={key} onPick={setKey} items={data.reports.map((x) => [x.key, x.title])} />{r.note && <p className="pt-3 text-[13px] font-medium text-[#536a75]">{r.note}</p>}</div>
          <Table dim={!same} rows={r.rows.map((x) => ({ ...x, key: x.name }))} columns={r.columns} total={r.total} empty="Nothing in this period." />
          {['months', 'branches'].includes(key) && <p className="px-3 pt-4 text-[13px] font-medium text-[#536a75]">Salaries are the net pay given to employees. Enter PF, ESI and TDS payments as expenses. GST is not included.</p>}
        </section>
      )}
    </div>
  );
}
