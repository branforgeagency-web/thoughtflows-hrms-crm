import React, { useState } from 'react';
import { CalendarOff, X } from 'lucide-react';
import { saveLongBreak } from '../services/api';
import { localDateKey, longBreaksOf } from '../utils/dateUtils';

export const longBreakDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const daysIn = (from, to) => Math.round((new Date(to) - new Date(from)) / 86400000) + 1;

// Long break of one person (e.g. 10 Dec to 20 Feb): add, change the dates, or remove.
// Opened from the Team Roster board of every department.
export default function LongBreakModal({ member, onClose, onSaved }) {
  const breaks = longBreaksOf(member).filter((b) => b.to >= localDateKey());
  const [editing, setEditing] = useState(null); // the break being changed; null = new one
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (body, text) => {
    setBusy(true); setError('');
    try {
      const r = await saveLongBreak(member.id, body);
      onSaved(r, text);
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not save the long break. Please try again.');
      setBusy(false);
    }
  };
  const save = (e) => {
    e.preventDefault();
    run({ action: 'set', from, to, reason, ...(editing ? { replace: editing } : {}) }, `Long break saved for ${member.name}: ${longBreakDate(from)} to ${longBreakDate(to)}`);
  };
  const remove = (b) => {
    if (!window.confirm(`Remove ${member.name}'s long break ${longBreakDate(b.from)} to ${longBreakDate(b.to)}? Their earlier shifts and week offs come back.`)) return;
    run({ action: 'remove', from: b.from, to: b.to }, `Long break removed for ${member.name}`);
  };
  const edit = (b) => { setEditing(b); setFrom(b.from); setTo(b.to); setError(''); };
  const inputCls = 'mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-800 bg-white outline-none focus:border-purple-500';

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-2xl shadow-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2"><CalendarOff className="w-4 h-4 text-purple-600" />Long break</h3>
            <p className="text-xs text-slate-500 mt-0.5">{member.name} · {member.role}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        {breaks.map((b) => (
          <div key={b.from} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${editing?.from === b.from ? 'border-purple-400 bg-purple-50' : 'border-slate-200 bg-slate-50'}`}>
            <div><b className="text-slate-900">{longBreakDate(b.from)} to {longBreakDate(b.to)}</b><div className="text-slate-500">{daysIn(b.from, b.to)} days</div></div>
            <div className="flex gap-1.5">
              <button type="button" disabled={busy} onClick={() => edit(b)} className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer">Change dates</button>
              <button type="button" disabled={busy} onClick={() => remove(b)} className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 font-bold text-rose-700 cursor-pointer">Remove</button>
            </div>
          </div>
        ))}

        <div>
          <div className="text-xs font-bold text-slate-700 mb-2">{editing ? 'New dates' : breaks.length ? 'Add another break' : 'Break dates'}</div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-600">From<input type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (to && to < e.target.value) setTo(''); }} className={inputCls} /></label>
            <label className="text-xs font-semibold text-slate-600">To<input type="date" required min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} /></label>
          </div>
          {from && to && to >= from && <p className="mt-1.5 text-xs font-bold text-purple-700">{daysIn(from, to)} days</p>}
          <label className="block mt-3 text-xs font-semibold text-slate-600">Reason (optional)<input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} className={inputCls} /></label>
        </div>
        <p className="text-[11px] text-slate-500">Every day in the break shows as Long Break in the roster and attendance. It is unpaid, including the week offs inside it.</p>
        {error && <div className="text-xs font-semibold text-rose-700">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={editing ? () => { setEditing(null); setFrom(''); setTo(''); } : onClose} className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
          <button type="submit" disabled={busy || !from || !to} className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : 'Save long break'}</button>
        </div>
      </form>
    </div>
  );
}
