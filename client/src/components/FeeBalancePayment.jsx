import React, { useState, useEffect } from 'react';
import { IndianRupee, CheckCircle2 } from 'lucide-react';
import { recordStudentPayment } from '../services/api';

// "Pay balance fee" — used inside the Fees edit popup and the Admitted Students
// edit popup. Records one instalment (receipt + new paid / balance on the
// student) through the same endpoint as "Record payment" on the Fees table.
// Fee payment modes. Every mode except Cash needs the transaction ID / UTR.
export const PAYMENT_MODES = ['UPI / GPay / PhonePe', 'Cash', 'Bank Transfer'];
export const needsTxnId = (mode) => !/cash/i.test(String(mode || ''));
const MODES = PAYMENT_MODES;
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

export default function FeeBalancePayment({ student, balance, onPaid, beforePay }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState(MODES[0]);
  const [date, setDate] = useState(todayKey());
  const [reference, setReference] = useState('');
  const [nextDueDate, setNextDueDate] = useState(student?.nextDueDate || '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }

  const id = student?.studentId || student?._id || student?.id;
  const bal = Math.max(0, Number(balance) || 0);

  // Balance changed while the form is open (e.g. offer applied) → amount follows it
  useEffect(() => {
    if (open) setAmount(bal ? String(bal) : '');
  }, [bal]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => {
    setAmount(bal ? String(bal) : '');
    setMsg(null);
    setOpen(true);
  };

  const pay = async () => {
    const amt = Math.round(Number(amount));
    if (!(amt > 0)) { setMsg({ ok: false, text: 'Enter the amount received' }); return; }
    if (bal > 0 && amt > bal) { setMsg({ ok: false, text: `Amount is more than the balance of ${inr(bal)}` }); return; }
    if (date > todayKey()) { setMsg({ ok: false, text: 'Payment date cannot be in the future' }); return; }
    if (needsTxnId(mode) && !reference.trim()) { setMsg({ ok: false, text: `Enter the transaction ID for ${mode}` }); return; }
    setSaving(true);
    setMsg(null);
    try {
      // Unsaved course fee / offer change → save it first so the server checks the same balance
      if (beforePay) await beforePay();
      const updated = await recordStudentPayment(id, {
        amount: amt, mode, date, reference: reference.trim(), note: 'Balance fee', ...(amt < bal ? { nextDueDate } : {})
      });
      setMsg({ ok: true, text: `✓ ${inr(amt)} recorded · receipt added` });
      setOpen(false);
      setReference('');
      if (onPaid) onPaid(updated);
    } catch (err) {
      setMsg({ ok: false, text: err?.response?.data?.error || err.message || 'Payment not saved' });
    } finally {
      setSaving(false);
    }
  };

  if (!id) return null;

  return (
    <div className="p-3 rounded-2xl border border-teal-200 bg-teal-50/60 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-bold text-teal-900 flex items-center gap-1.5">
          <IndianRupee className="w-3.5 h-3.5" />
          <span>Balance fee: {bal > 0 ? inr(bal) : 'Cleared'}</span>
        </div>
        {!open && bal > 0 && (
          <button type="button" onClick={start}
            className="px-3 py-1.5 rounded-lg bg-[#0e6977] hover:bg-[#0b5560] text-white text-[11px] font-bold cursor-pointer">
            Pay balance fee
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-0.5">
              <span className="block text-[10px] font-bold text-slate-600 uppercase">Amount received ₹</span>
              <input type="number" min="1" max={bal || undefined} value={amount} onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-white border border-teal-300 rounded-lg px-2.5 py-1.5 font-mono font-bold outline-none focus:border-teal-600" />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] font-bold text-slate-600 uppercase">Payment mode</span>
              <select value={mode} onChange={(e) => { setMode(e.target.value); if (!needsTxnId(e.target.value)) setReference(''); }}
                className="w-full bg-white border border-teal-300 rounded-lg px-2 py-1.5 font-semibold outline-none focus:border-teal-600">
                {MODES.map((m) => <option key={m}>{m}</option>)}
              </select>
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] font-bold text-slate-600 uppercase">Paid on</span>
              <input type="date" value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)}
                className="w-full bg-white border border-teal-300 rounded-lg px-2.5 py-1.5 font-mono outline-none focus:border-teal-600" />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] font-bold text-slate-600 uppercase">
                Transaction ID {needsTxnId(mode) ? <span className="text-rose-600">*</span> : <span className="normal-case font-semibold text-slate-400">(not needed for cash)</span>}
              </span>
              <input value={reference} onChange={(e) => setReference(e.target.value)} required={needsTxnId(mode)}
                disabled={!needsTxnId(mode)}
                placeholder={needsTxnId(mode) ? (/upi/i.test(mode) ? 'UPI transaction / ref no.' : 'Bank UTR / ref no.') : 'Not needed for cash'}
                className="w-full bg-white border border-teal-300 rounded-lg px-2.5 py-1.5 outline-none focus:border-teal-600 disabled:bg-slate-100 disabled:text-slate-400" />
            </label>
            {Number(amount) > 0 && Number(amount) < bal && (
              <label className="space-y-0.5 col-span-2">
                <span className="block text-[10px] font-bold text-slate-600 uppercase">Next due date for the rest ({inr(bal - Number(amount))})</span>
                <input type="date" value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)}
                  className="w-full bg-white border border-teal-300 rounded-lg px-2.5 py-1.5 font-mono outline-none focus:border-teal-600" />
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} disabled={saving}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-600">Cancel</button>
            <button type="button" onClick={pay} disabled={saving}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-60">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saving ? 'Saving…' : 'Save payment'}
            </button>
          </div>
        </div>
      )}

      {msg && <div className={`text-[11px] font-semibold ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</div>}
    </div>
  );
}
