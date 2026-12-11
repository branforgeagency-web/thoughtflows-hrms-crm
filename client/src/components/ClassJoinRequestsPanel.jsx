import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, Check, X, RefreshCw } from 'lucide-react';
import { getTrainerClassRequests, decideClassRequest, onDataUpdate } from '../services/api';

// Trainer: students from other batches (same course) asking to sit in on one of
// my classes. Accept / reject — the student is notified either way. Only accepted
// students can join that class on that date.
const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const dayLabel = (s) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const TONE = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  accepted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  cancelled: 'bg-slate-50 text-slate-500 border-slate-200',
  expired: 'bg-slate-50 text-slate-400 border-slate-200'
};

export default function ClassJoinRequestsPanel({ trainerId = '', compact = false }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [notes, setNotes] = useState({});
  const [busyId, setBusyId] = useState('');
  const [msg, setMsg] = useState('');
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 4000); };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getTrainerClassRequests(trainerId ? { trainerId } : {});
      setRows(Array.isArray(list) ? list : []);
    } catch (_) {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [trainerId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate?.((t) => { if (t === 'class_requests' || t === 'notifications') load(); }), [load]);
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);

  const decide = async (r, decision) => {
    setBusyId(r.id);
    try {
      await decideClassRequest(r.id, { decision, reply: (notes[r.id] || '').trim() });
      flash(decision === 'accepted' ? `✓ ${r.studentName} can join ${r.batch} on ${dayLabel(r.date)} — they've been notified` : `${r.studentName} has been notified`);
      load();
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not save')}`);
    } finally {
      setBusyId('');
    }
  };

  const pending = rows.filter((r) => r.status === 'pending');
  const decided = rows.filter((r) => r.status !== 'pending');
  if (compact && !pending.length && !showAll) {
    return decided.length ? (
      <div className="text-[11px] text-slate-500 flex items-center gap-2">
        <UserPlus className="w-3.5 h-3.5" /> No pending join requests.
        <button onClick={() => setShowAll(true)} className="font-bold text-teal-700 hover:underline">See recent ({decided.length})</button>
      </div>
    ) : null;
  }

  return (
    <div className="bg-white rounded-2xl border border-amber-200/80 p-5 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-amber-600" />
          <h3 className="text-sm font-bold text-slate-900">Join requests from other batches</h3>
          {pending.length > 0 && <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-amber-500 text-white">{pending.length}</span>}
        </div>
        <div className="flex items-center gap-2">
          {decided.length > 0 && <button onClick={() => setShowAll((v) => !v)} className="text-[11px] font-bold text-slate-500 hover:text-slate-800">{showAll ? 'Hide answered' : `Answered (${decided.length})`}</button>}
          <button onClick={load} className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>
      <p className="text-[11px] text-slate-500">Students of the same course asking to sit in on one of your classes. Accepted students get a Join button when your class is live; they're notified either way.</p>
      {msg && <div className="p-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold">{msg}</div>}

      {pending.length === 0 && <p className="text-xs text-slate-400 text-center py-3">No pending requests.</p>}
      <div className="space-y-2">
        {pending.map((r) => (
          <div key={r.id} className="rounded-xl border border-slate-200 p-3 text-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-slate-900">{r.studentName} <span className="font-medium text-slate-500">· {r.studentId}{r.studentBatch ? ` · from ${r.studentBatch}` : ''}</span></div>
                <div className="text-[11px] text-slate-600 mt-0.5">Wants to join <b>{r.batch}</b> on <b>{dayLabel(r.date)}</b>{r.slot ? ` · ${r.slot}` : ''}</div>
                {r.message && <div className="text-[11px] text-slate-500 mt-0.5">“{r.message}”</div>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input value={notes[r.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} maxLength={500} placeholder="Note (optional)" className="w-40 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px]" />
                <button disabled={busyId === r.id} onClick={() => decide(r, 'rejected')} className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 font-bold hover:bg-rose-50 disabled:opacity-40 flex items-center gap-1"><X className="w-3.5 h-3.5" />Reject</button>
                <button disabled={busyId === r.id} onClick={() => decide(r, 'accepted')} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40 flex items-center gap-1"><Check className="w-3.5 h-3.5" />Accept</button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {showAll && decided.length > 0 && (
        <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
          {decided.map((r) => (
            <div key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-700"><b>{r.studentName}</b> → {r.batch} · {dayLabel(r.date)}{r.slot ? ` · ${r.slot}` : ''}{r.joinedAt ? ' · joined' : ''}</span>
              <span className={`px-1.5 py-0.5 rounded-md border font-bold ${TONE[r.status] || TONE.cancelled}`}>{r.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
