import React, { useState } from 'react';
import { sendAccounts } from '../../services/api';
import { dayText, inrFull } from '../founders/format';
import { Choose, DANGER, Field, Form, Input, Panel, Table, Tag, Trouble, Loading, MAIN, PLAIN, useAccounts } from './ui';

// Every form of the Accounts dashboard. What is allowed is decided by the server (server/src/routes/accounts.js).
const useForm = (first) => { const [v, setV] = useState(first); return [v, (k) => (e) => setV((old) => ({ ...old, [k]: e.target.value })), setV]; };
const isCash = (m) => !m || /cash/i.test(m);
const Money = (p) => <Input type="number" inputMode="numeric" min="1" step="1" required {...p} />;
const Lines = ({ items }) => <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-[#f0f5f8] p-4 text-sm">{items.map(([k, v]) => <div key={k}><dt className="text-[13px] font-medium text-[#536a75]">{k}</dt><dd className="break-words font-bold">{v || '–'}</dd></div>)}</dl>;
const Reference = ({ v, set, label = 'Transaction ID' }) => (isCash(v.mode) ? null : <Field label={label}><Input value={v.reference} onChange={set('reference')} required maxLength={80} /></Field>);

// One student: fee, every receipt, add a payment, ask for a refund
export function StudentPanel({ sid, options, onClose, onChanged, start = '' }) {
  const { data: s, error, again } = useAccounts(`students/${encodeURIComponent(sid)}`);
  const [mode, setMode] = useState(start); // '' | pay | refund
  const [v, set, setV] = useForm({ amount: '', mode: 'UPI', reference: '', date: options.today, day: options.today, nextDueDate: '', note: '' });
  const [receipt, setReceipt] = useState(null);
  const done = () => { setMode(''); setV((o) => ({ ...o, amount: '', reference: '', note: '' })); again(); onChanged?.(); };
  return (
    <Panel title={s?.name || 'Student fees'} onClose={onClose}>
      <Trouble error={error} again={again} />
      {!s && !error && <Loading />}
      {s && (
        <div className="space-y-5">
          <Lines items={[['Student ID', s.sid], ['Phone', s.phone], ['Branch', s.branch], ['Course', s.course], ['Course fee', inrFull(s.fee)], ['Paid', inrFull(s.paid)], ['Pending', inrFull(s.bal)], ['Next due date', dayText(s.due)]]} />
          {!mode && <div className="flex flex-wrap gap-2">{s.bal > 0 && <button type="button" className={MAIN} onClick={() => setMode('pay')}>Add payment</button>}{s.paid > 0 && <button type="button" className={PLAIN} onClick={() => setMode('refund')}>Refund</button>}</div>}
          {mode === 'pay' && (
            <Form back={() => setMode('')} button="Save payment" onDone={done} onSave={() => sendAccounts('post', `students/${encodeURIComponent(s.sid)}/payments`, { amount: v.amount, mode: v.mode, reference: v.reference, date: v.date, note: v.note, ...(v.nextDueDate ? { nextDueDate: v.nextDueDate } : {}) })}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Amount received (₹)" hint={`Pending ${inrFull(s.bal)}`}><Money value={v.amount} onChange={set('amount')} max={s.fee > 0 ? s.bal : undefined} /></Field>
                <Field label="Paid by"><Choose options={options.modes} value={v.mode} onChange={set('mode')} /></Field>
                <Field label="Date received"><Input type="date" value={v.date} max={options.today} onChange={set('date')} required /></Field>
                <Reference v={v} set={set} />
                <Field label="Next due date" hint="If some fee is still pending"><Input type="date" value={v.nextDueDate} min={options.today} onChange={set('nextDueDate')} /></Field>
                <Field label="For" hint="Example: second instalment"><Input value={v.note} onChange={set('note')} maxLength={120} /></Field>
              </div>
            </Form>
          )}
          {mode === 'refund' && (
            <Form back={() => setMode('')} button={options.canApprove ? 'Save refund' : 'Send for approval'} onDone={done} onSave={() => sendAccounts('post', 'entries', { kind: 'refund', studentId: s.sid, amount: v.amount, mode: v.mode, reference: v.reference, day: v.day, note: v.note })}>
              <p className="text-sm font-medium text-[#536a75]">The course fee comes down by the same amount, so the student is not asked to pay it again.{!options.canApprove && ' Admin approves it before it counts.'}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Refund amount (₹)" hint={`Paid ${inrFull(s.paid)}`}><Money value={v.amount} onChange={set('amount')} max={s.paid} /></Field>
                <Field label="Refunded by"><Choose options={options.modes} value={v.mode} onChange={set('mode')} /></Field>
                <Field label="Refund date"><Input type="date" value={v.day} max={options.today} onChange={set('day')} required /></Field>
                <Reference v={v} set={set} />
              </div>
              <Field label="Reason"><Input value={v.note} onChange={set('note')} required maxLength={300} /></Field>
            </Form>
          )}
          {s.refunds.map((r) => <p key={r.id} className="rounded-xl bg-[#fdf0d3] px-4 py-3 text-sm font-semibold text-[#7a4f05]">Refund of {inrFull(r.amount)} is waiting for approval.</p>)}
          <section><h3 className="mb-1 text-base font-extrabold">Receipts</h3>
            <Table empty="No receipts yet." rows={[...s.receipts].reverse().map((r) => ({ ...r, key: r.i }))} columns={[
              { k: 'day', label: 'Date', f: 'day' },
              { k: 'label', label: 'For', render: (r) => <><span className="block">{r.label || r.no}</span><span className="text-[13px] font-medium text-[#536a75]">{[r.mode, r.ref].filter(Boolean).join(', ')}{r.by && ` by ${r.by}`}</span></> },
              { k: 'amount', label: 'Amount', f: 'inr' }
            ]} action={(r) => (r.type !== 'payment' ? null : r.cancelled ? <Tag>Cancelled</Tag> : <button type="button" className={PLAIN} onClick={() => setReceipt(r)}>Open</button>)} />
          </section>
        </div>
      )}
      {receipt && <ReceiptPanel receipt={{ ...receipt, sid: s.sid, name: s.name, branch: s.branch }} options={options} onClose={() => setReceipt(null)} onChanged={() => { again(); onChanged?.(); }} />}
    </Panel>
  );
}

// One payment receipt: tick it as seen in the bank, correct it or cancel it
export function ReceiptPanel({ receipt: r, options, onClose, onChanged }) {
  const [mode, setMode] = useState('');
  const [v, set] = useForm({ amount: String(r.amount), mode: r.mode, reference: r.ref, date: r.day || options.today, reason: '' });
  const path = `receipts/${encodeURIComponent(r.sid)}/${r.i}`;
  const done = () => { onChanged?.(); onClose(); };
  const modes = options.modes.includes(r.mode) ? options.modes : [r.mode, ...options.modes].filter(Boolean);
  const open = r.type === 'payment' && !r.cancelled;
  return (
    <Panel title={`Receipt ${r.no || ''}`} onClose={onClose}>
      <div className="space-y-5">
        <Lines items={[['Student', `${r.name} (${r.sid})`], ['Branch', r.branch], ['Amount', inrFull(r.amount)], ['Date', dayText(r.day)], ['Paid by', r.mode], ['Transaction ID', r.ref], ['For', r.label], ['Entered by', r.by], ...(r.checked ? [['Checked by', r.checked]] : []), ...(r.cancelled ? [['Cancelled by', r.cancelled], ['Reason', r.why]] : [])]} />
        {r.twice && open && <p className="rounded-xl bg-[#fbe2dc] px-4 py-3 text-sm font-semibold text-[#862514]">The same transaction ID is also on {r.twice}. Check the bank statement before you tick this receipt.</p>}
        {open && !mode && (
          <>
            <Form button={r.checked ? 'Mark as not checked' : 'Money seen in the bank: mark as checked'} onDone={done} onSave={() => sendAccounts('post', `${path}/check`, { no: r.no, checked: !r.checked })} />
            <div className="flex flex-wrap gap-2"><button type="button" className={PLAIN} onClick={() => setMode('edit')}>Correct this receipt</button><button type="button" className={`${PLAIN} !text-[#a8321f]`} onClick={() => setMode('cancel')}>Cancel this receipt</button></div>
          </>
        )}
        {mode === 'edit' && (
          <Form back={() => setMode('')} button="Save correction" onDone={done} onSave={() => sendAccounts('patch', path, { no: r.no, ...v })}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Correct amount (₹)"><Money value={v.amount} onChange={set('amount')} /></Field>
              <Field label="Paid by"><Choose options={modes} value={v.mode} onChange={set('mode')} /></Field>
              <Field label="Date received"><Input type="date" value={v.date} max={options.today} onChange={set('date')} required /></Field>
              <Reference v={v} set={set} />
            </div>
            <Field label="Reason" hint="A change of amount is added as its own line, dated today."><Input value={v.reason} onChange={set('reason')} required minLength={3} maxLength={200} /></Field>
          </Form>
        )}
        {mode === 'cancel' && (
          <Form back={() => setMode('')} button={`Cancel receipt of ${inrFull(r.amount)}`} tone={DANGER} onDone={done} onSave={() => sendAccounts('post', `${path}/cancel`, { no: r.no, reason: v.reason })}>
            <p className="text-sm font-medium text-[#536a75]">The amount goes back to the student’s pending fee. The receipt stays in the list as cancelled.</p>
            <Field label="Reason"><Input value={v.reason} onChange={set('reason')} required minLength={3} maxLength={200} /></Field>
          </Form>
        )}
      </div>
    </Panel>
  );
}

// A new expense, or cash handed to a branch for small spending
export function ExpensePanel({ kind, options, branch, onClose, onChanged }) {
  const petty = kind === 'petty';
  const [v, set] = useForm({ amount: '', branch: branch || '', category: '', paidTo: '', mode: petty ? 'Cash' : 'UPI', reference: '', day: options.today, note: '' });
  return (
    <Panel title={petty ? 'Give petty cash' : 'Add expense'} onClose={onClose}>
      <Form button={options.canApprove ? 'Save' : 'Send for approval'} onDone={() => { onChanged?.(); onClose(); }} onSave={() => sendAccounts('post', 'entries', { kind, ...v })}>
        {petty && <p className="text-sm font-medium text-[#536a75]">This is cash kept at a branch for small spending. It counts as an expense only when it is spent: add those expenses with “Petty cash” as the payment mode.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (₹)"><Money value={v.amount} onChange={set('amount')} /></Field>
          <Field label="Date paid"><Input type="date" value={v.day} max={options.today} onChange={set('day')} required /></Field>
          <Field label="Branch"><Choose required blank="Choose" options={[options.headOffice, ...options.branches]} value={v.branch} onChange={set('branch')} /></Field>
          {!petty && <Field label="Type of expense"><Choose required blank="Choose" options={options.categories} value={v.category} onChange={set('category')} /></Field>}
          <Field label={petty ? 'Given to' : 'Paid to'}><Input value={v.paidTo} onChange={set('paidTo')} required maxLength={120} /></Field>
          <Field label="Paid by"><Choose options={petty ? options.modes : [...options.modes, options.petty]} value={v.mode} onChange={set('mode')} /></Field>
          <Reference v={v} set={set} label="Transaction or cheque number" />
        </div>
        <Field label="Note" hint={petty ? '' : 'Example: bill number, month of rent'}><Input value={v.note} onChange={set('note')} maxLength={300} /></Field>
      </Form>
    </Panel>
  );
}

// Any entry that went for approval. Admin approves or rejects here; Accounts can take it back while it waits.
export function EntryPanel({ entry: e, options, onClose, onChanged }) {
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const done = () => { onChanged?.(); onClose(); };
  const decide = (approve) => sendAccounts('post', `entries/${e.id}/decision`, { approve, note });
  return (
    <Panel title={`${e.kindLabel}: ${inrFull(e.amount)}`} onClose={onClose}>
      <div className="space-y-5">
        <Tag>{e.statusLabel}</Tag>
        <Lines items={[['Date', dayText(e.day)], ['Branch', e.branch], ['Type', e.category], ['Paid to', e.paidTo], ['Paid by', e.mode], ['Reference', e.ref], ['Note', e.note], ['Entered by', e.requestedBy], ...(e.decidedBy ? [[`${e.statusLabel} by`, e.decidedBy], ['Message', e.decisionNote]] : [])]} />
        {e.slips?.length > 0 && <Table rows={e.slips} columns={[{ k: 'name', label: 'Employee' }, { k: 'branch', label: 'Branch' }, { k: 'net', label: 'Net pay', f: 'inr' }]} total={{ net: e.amount }} />}
        {e.status === 'pending' && options.canApprove && !rejecting && (
          <div className="space-y-2"><Form button="Approve" onDone={done} onSave={() => decide(true)} /><button type="button" className={`${PLAIN} w-full !text-[#a8321f]`} onClick={() => setRejecting(true)}>Reject</button></div>
        )}
        {rejecting && <Form back={() => setRejecting(false)} button="Reject" tone={DANGER} onDone={done} onSave={() => decide(false)}><Field label="Reason for rejecting"><Input value={note} onChange={(x) => setNote(x.target.value)} required minLength={3} maxLength={300} /></Field></Form>}
        {e.status === 'pending' && !options.canApprove && <Form button="Take back" tone={`${PLAIN}`} onDone={done} onSave={() => sendAccounts('post', `entries/${e.id}/withdraw`)}><p className="text-sm font-medium text-[#536a75]">Waiting for Admin. Made a mistake? Take it back and enter it again.</p></Form>}
      </div>
    </Panel>
  );
}

export function PayPanel({ rows, month, options, onClose, onChanged }) {
  const [v, set] = useForm({ day: options.today, reference: '', note: '' });
  const total = rows.reduce((t, r) => t + r.net, 0);
  return (
    <Panel title={`Pay ${rows.length} ${rows.length === 1 ? 'salary' : 'salaries'}: ${inrFull(total)}`} onClose={onClose}>
      <Form button={options.canApprove ? 'Mark as paid' : 'Send for approval'} onDone={() => { onChanged?.(); onClose(); }} onSave={() => sendAccounts('post', 'entries', { kind: 'salary', ids: rows.map((r) => r.id), ...v })}>
        <p className="text-sm font-medium text-[#536a75]">{month}. Transfer the money from your bank first: this page only records it.{!options.canApprove && ' The payslips show as paid once Admin approves.'}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date paid"><Input type="date" value={v.day} max={options.today} onChange={set('day')} required /></Field>
          <Field label="Bank reference"><Input value={v.reference} onChange={set('reference')} required maxLength={80} /></Field>
        </div>
        <Field label="Note"><Input value={v.note} onChange={set('note')} maxLength={300} /></Field>
        <Table rows={rows} columns={[{ k: 'name', label: 'Employee' }, { k: 'branch', label: 'Branch' }, { k: 'net', label: 'Net pay', f: 'inr' }]} total={{ net: total }} />
      </Form>
    </Panel>
  );
}

export function SlipPanel({ id, onClose }) {
  const { data: s, error, again } = useAccounts(`payroll/${id}`);
  const lines = (title, rows, total) => <section><h3 className="text-base font-extrabold">{title}</h3><Table empty="None" rows={rows.filter((r) => r.amount)} columns={[{ k: 'label', label: 'Item' }, { k: 'amount', label: 'Amount', f: 'inr' }]} total={{ amount: total }} /></section>;
  return (
    <Panel title={s ? `Payslip: ${s.name}` : 'Payslip'} onClose={onClose}>
      <Trouble error={error} again={again} />{!s && !error && <Loading />}
      {s && <div className="space-y-5"><Lines items={[['Month', s.month], ['Employee code', s.code], ['Designation', s.designation], ['Branch', s.branch], ['Net pay', inrFull(s.net)], ['Status', s.status === 'paid' ? `Paid ${dayText(s.paidOn)}` : 'To pay'], ...(s.ref ? [['Reference', s.ref]] : [])]} />{lines('Earnings', s.earnings || [], s.gross)}{lines('Deductions', s.deductions || [], s.totalDeductions)}</div>}
    </Panel>
  );
}
