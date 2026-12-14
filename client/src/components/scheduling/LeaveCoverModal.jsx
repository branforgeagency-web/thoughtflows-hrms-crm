import React, { useCallback, useEffect, useState } from 'react';
import { X, ArrowRightLeft, Check } from 'lucide-react';
import { getLeaveCovers, saveLeaveCover, deleteLeaveCover } from '../../services/api';
import { prettyDate, errMsg } from './schedUtils';

// After a trainer's leave is approved: each class in the leave goes to another trainer
// who is free at that time (shift, week off, leave, classes, demos and other covers checked).
// The class card in Today's Classes / Calendar then shows the substitute's name.
export default function LeaveCoverModal({ trainerId, trainerName, from, to, leaveId = '', onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState({});
  const [busy, setBusy] = useState('');
  const keyOf = (c) => `${c.date}|${c.batch}`;

  const load = useCallback(async () => {
    try {
      setError('');
      setData(await getLeaveCovers({ trainerId, from, to: to || from }));
    } catch (e) { setError(errMsg(e)); }
  }, [trainerId, from, to]);
  useEffect(() => { load(); }, [load]);

  const assign = async (c) => {
    const coverTrainerId = pick[keyOf(c)];
    if (!coverTrainerId) return;
    setBusy(keyOf(c));
    try {
      await saveLeaveCover({ trainerId, date: c.date, batch: c.batch, course: c.course, startMin: c.startMin, endMin: c.endMin, coverTrainerId, leaveId });
      await load();
      onSaved?.();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(''); }
  };

  const remove = async (c) => {
    setBusy(keyOf(c));
    try { await deleteLeaveCover(c.cover.id); await load(); onSaved?.(); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(''); }
  };

  const classes = data?.classes || [];
  const open = classes.filter((c) => !c.cover).length;

  return (
    <div className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 relative" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
        <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2 pr-8"><ArrowRightLeft className="w-4 h-4 text-amber-600" />Transfer {trainerName || data?.trainerName || 'trainer'}'s classes</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Leave {prettyDate(from, { day: 'numeric', month: 'short' })}{to && to !== from ? ` – ${prettyDate(to, { day: 'numeric', month: 'short' })}` : ''} · pick a free trainer for each class. Only trainers free at that time are listed.
        </p>

        {error && <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
        {!data && !error && <div className="py-10 text-center text-xs text-slate-400">Finding classes and free trainers…</div>}
        {data && !classes.length && <div className="py-10 text-center text-xs text-slate-500">No classes from today in this leave — nothing to transfer.</div>}

        <div className="mt-4 space-y-2.5">
          {classes.map((c) => {
            const k = keyOf(c);
            return (
              <div key={k} className={`rounded-xl border p-3 ${c.cover ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-200 bg-amber-50/40'}`}>
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-slate-500">{prettyDate(c.date, { weekday: 'short', day: 'numeric', month: 'short' })} · {c.time}</div>
                    <div className="font-extrabold text-slate-900 text-sm truncate">{c.batch}</div>
                    {c.course && <div className="text-[11px] text-slate-500">{c.course}</div>}
                  </div>
                  {c.cover && (
                    <div className="text-xs text-emerald-800 font-bold flex items-center gap-2">
                      <Check className="w-4 h-4" />Taken by {c.cover.trainerName}
                      <button type="button" disabled={busy === k} onClick={() => remove(c)} className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 underline cursor-pointer">Change</button>
                    </div>
                  )}
                </div>
                {!c.cover && (
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    <select value={pick[k] || ''} onChange={(e) => setPick((p) => ({ ...p, [k]: e.target.value }))}
                      className="flex-1 min-w-[200px] p-2 rounded-lg border border-slate-200 bg-white text-xs">
                      <option value="">{c.available.length ? `Choose a free trainer (${c.available.length})` : 'No trainer is free at this time'}</option>
                      {c.available.map((t) => (
                        <option key={t.trainerId} value={t.trainerId}>
                          {t.trainerName}{t.branchName ? ` · ${t.branchName}` : ''}{t.courseMatch ? ' · same course' : ''}
                        </option>
                      ))}
                    </select>
                    <button type="button" disabled={!pick[k] || busy === k} onClick={() => assign(c)}
                      className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer">
                      {busy === k ? 'Saving…' : 'Transfer'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {data && classes.length > 0 && (
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">{open ? `${open} class${open === 1 ? '' : 'es'} still without a trainer` : 'All classes have a trainer'}</span>
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer">Done</button>
          </div>
        )}
      </div>
    </div>
  );
}
