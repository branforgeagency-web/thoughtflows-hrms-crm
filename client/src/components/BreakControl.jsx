import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Coffee, UtensilsCrossed, User, X, AlertTriangle, PlayCircle } from 'lucide-react';
import { getMyAttendance, myBreakAction, onDataUpdate } from '../services/api';

// Break for every HR desk (HR, TL, Branch Head, Department Head).
//  • Start Break (navbar) → pick the kind: Tea 10 min · Lunch 30 min · Personal (no limit)
//  • While on break the dashboard is covered by a break screen with a countdown and one
//    big "I'm back" button; when Tea / Lunch time runs out it shows "Break time is over"
//  • The server's record is the only truth: the screen re-reads it on focus / any change.
export const DAILY_BREAK_MINS = 45;
const TYPES = [
  { key: 'Tea Break', mins: 10, icon: Coffee, tone: 'bg-amber-50 border-amber-200 text-amber-900' },
  { key: 'Lunch Break', mins: 30, icon: UtensilsCrossed, tone: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
  // Personal: no time limit (plannedMins 0 → no countdown, never "over")
  { key: 'Personal Break', mins: 0, icon: User, tone: 'bg-sky-50 border-sky-200 text-sky-900' }
];
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const clock = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
const mmss = (secs) => {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(r).padStart(2, '0')}`;
};

const BreakControl = forwardRef(function BreakControl({ branch, idleClassName = '', onState }, ref) {
  const [rec, setRec] = useState(null);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [now, setNow] = useState(Date.now());

  const onBreak = Boolean(rec?.breakStartedAt && rec?.status === 'break');
  const startedMs = onBreak ? new Date(rec.breakStartedAt).getTime() : null;
  const closedMins = rec?.breakMinutes || 0;
  const runningSecs = onBreak ? Math.max(0, (now - startedMs) / 1000) : 0;
  const usedSecs = closedMins * 60 + runningSecs;
  const leftMins = Math.max(0, Math.round(DAILY_BREAK_MINS - usedSecs / 60));
  const plannedSecs = (rec?.breakPlannedMins || 0) * 60;
  const overtime = onBreak && plannedSecs > 0 && runningSecs > plannedSecs;

  // Tell the dashboard (working-hours timer, My Schedule card) whenever the break changes
  const lastSent = useRef('');
  useEffect(() => {
    const sig = `${onBreak}|${startedMs}|${closedMins}`;
    if (sig === lastSent.current || !rec) return;
    lastSent.current = sig;
    onState?.({ onBreak, startedAt: startedMs, accumulatedSecs: closedMins * 60 });
  }, [onBreak, startedMs, closedMins, rec, onState]);

  // Only the newest answer counts: a record asked for before "End Break" was pressed can
  // arrive after it, and used to bring the break screen back
  const seq = useRef(0);
  const saving = useRef(false);
  const load = useCallback(async () => {
    if (saving.current) return;
    const mine = ++seq.current;
    try {
      const fresh = await getMyAttendance(branch);
      if (mine === seq.current) setRec(fresh);
    } catch (_) { /* keep the last known state */ }
  }, [branch]);
  useEffect(() => { load(); }, [load]);
  // Another tab / device / the day closing changed it → re-read the server's record
  useEffect(() => {
    const unsub = onDataUpdate((entity) => { if (entity === 'attendance') load(); });
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => { unsub(); window.removeEventListener('focus', onFocus); };
  }, [load]);

  // Countdown ticks only while on break (keeps the rest of the dashboard still)
  useEffect(() => {
    if (!onBreak) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [onBreak]);

  // Break time over → browser notification once + flashing tab title until they come back
  const notified = useRef(false);
  useEffect(() => {
    if (!onBreak) { notified.current = false; return undefined; }
    if (!overtime) return undefined;
    if (!notified.current) {
      notified.current = true;
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('Break time is over', { body: `Your ${rec?.breakType || 'break'} has ended. Click "I'm back" to resume work.` });
        }
      } catch (_) {}
    }
    const original = document.title;
    let on = false;
    const t = setInterval(() => { on = !on; document.title = on ? '⏰ Break over!' : original; }, 1000);
    return () => { clearInterval(t); document.title = original; };
  }, [onBreak, overtime, rec?.breakType]);

  const start = async (type, mins) => {
    setBusy(true); setErr('');
    seq.current += 1; saving.current = true;
    try {
      try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (_) {}
      setRec(await myBreakAction('break', branch, { breakType: type, plannedMins: mins }));
      setPicker(false);
    } catch (e) { setErr(errOf(e)); } finally { saving.current = false; setBusy(false); }
  };
  const resume = async () => {
    if (saving.current) return;
    setBusy(true); setErr('');
    seq.current += 1; saving.current = true;
    // The dashboard opens at once; the save finishes behind it. If it fails, the break
    // screen comes back with the reason (the break is still running on the server).
    const before = rec;
    const mins = before?.breakStartedAt ? Math.max(0, Math.round((Date.now() - new Date(before.breakStartedAt).getTime()) / 60000)) : 0;
    setRec({ ...before, status: before?.workEndTime ? 'out' : 'in', breakStartedAt: null, breakMinutes: (before?.breakMinutes || 0) + mins });
    try {
      setRec(await myBreakAction('resume', branch));
      saving.current = false;
    } catch (e) {
      saving.current = false;
      setRec(before);
      setErr(errOf(e));
      load(); // the save may have reached the server even though the answer did not
    } finally { setBusy(false); }
  };
  useImperativeHandle(ref, () => ({ toggle: () => (onBreak ? resume() : setPicker(true)) }));

  return (
    <>
      <button type="button" disabled={busy || !rec} onClick={() => (onBreak ? resume() : setPicker(true))}
        title={`Breaks used today: ${Math.round(usedSecs / 60)} of ${DAILY_BREAK_MINS} min`}
        className={`flex items-center gap-1.5 px-3 h-9 rounded-xl text-xs font-bold transition-all disabled:opacity-60 whitespace-nowrap ${onBreak ? (overtime ? 'bg-rose-600 hover:bg-rose-700 border border-rose-500 text-white ring-2 ring-rose-300/60' : 'bg-amber-400 hover:bg-amber-500 border border-amber-300 text-amber-950 ring-2 ring-amber-300/60') : idleClassName || 'border bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'}`}>
        {onBreak ? <PlayCircle className="w-3.5 h-3.5" /> : <Coffee className="w-3.5 h-3.5" />}
        <span>{onBreak ? 'End Break' : 'Start Break'}</span>
        {onBreak
          ? <span className="font-mono text-[11px] opacity-90">{overtime ? `+${mmss(runningSecs - plannedSecs)}` : mmss(plannedSecs > 0 ? plannedSecs - runningSecs : runningSecs)}</span>
          : <span className="text-[10px] opacity-80 hidden sm:inline">({leftMins}m left)</span>}
      </button>

      {/* Pick the kind of break (portaled to body so backdrop-blur headers never trap fixed positioning) */}
      {picker && !onBreak && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-4" onClick={() => !busy && setPicker(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md text-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <div className="text-base font-extrabold">Start Break</div>
                <div className="text-xs text-slate-500">{leftMins} of {DAILY_BREAK_MINS} min left today</div>
              </div>
              <button type="button" onClick={() => setPicker(false)} className="p-1.5 rounded-lg hover:bg-slate-100"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-2.5">
              {TYPES.map((t) => {
                const Icon = t.icon;
                return (
                  <button key={t.key} type="button" disabled={busy} onClick={() => start(t.key, t.mins)}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-left hover:shadow-sm disabled:opacity-50 ${t.tone}`}>
                    <Icon className="w-5 h-5" />
                    <span className="flex-1 font-bold text-sm">{t.key}</span>
                    <span className="text-xs font-extrabold">{t.mins ? `${t.mins} min` : 'No time limit'}</span>
                  </button>
                );
              })}
              {leftMins <= 0 && <div className="flex gap-2 p-2.5 rounded-lg bg-rose-50 text-rose-800 text-xs font-semibold"><AlertTriangle className="w-4 h-4 flex-shrink-0" />Today's {DAILY_BREAK_MINS}-minute break allowance is used up — extra break time is recorded too.</div>}
              {err && <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">{err}</div>}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* On break: the dashboard is covered until they come back */}
      {onBreak && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[300] bg-slate-950/90 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-3xl shadow-2xl p-7 text-center ${overtime ? 'bg-rose-50' : 'bg-white'} text-slate-900`}>
            <div className={`mx-auto w-16 h-16 rounded-2xl flex items-center justify-center ${overtime ? 'bg-rose-600 text-white animate-pulse' : 'bg-amber-100 text-amber-700'}`}>
              {overtime ? <AlertTriangle className="w-8 h-8" /> : <Coffee className="w-8 h-8" />}
            </div>
            <div className="mt-4 text-lg font-extrabold">{overtime ? 'Break time is over' : `You're on ${rec.breakType || 'a break'}`}</div>
            {overtime && <div className="mt-1 text-sm font-semibold text-rose-700">Your {rec.breakPlannedMins}-minute {String(rec.breakType || 'break').toLowerCase()} has ended. Please end the break and get back to work.</div>}
            <div className="text-xs text-slate-500 mt-1">Started {clock(rec.breakStartedAt)}{rec.breakPlannedMins ? ` · ${rec.breakPlannedMins} min allowed` : ' · no time limit'}</div>
            <div className={`mt-5 font-mono font-black text-5xl tracking-tight ${overtime ? 'text-rose-600' : 'text-slate-900'}`}>
              {plannedSecs > 0 ? (overtime ? `+${mmss(runningSecs - plannedSecs)}` : mmss(plannedSecs - runningSecs)) : mmss(runningSecs)}
            </div>
            <div className={`text-xs font-bold mt-1 ${overtime ? 'text-rose-700' : 'text-slate-500'}`}>
              {plannedSecs > 0 ? (overtime ? 'over your break time' : 'left') : 'on break'}
            </div>
            <button type="button" disabled={busy} onClick={resume}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-base font-extrabold shadow-lg disabled:opacity-60">
              <PlayCircle className="w-5 h-5" />{busy ? 'Ending break…' : "End Break — I'm back"}
            </button>
            <div className="mt-3 text-[11px] text-slate-500">Breaks today: {Math.round(usedSecs / 60)} of {DAILY_BREAK_MINS} min</div>
            {err && <div className="mt-3 p-2.5 rounded-lg bg-rose-100 text-rose-700 text-xs font-semibold">{err}</div>}
          </div>
        </div>,
        document.body
      )}

    </>
  );
});

export default BreakControl;
