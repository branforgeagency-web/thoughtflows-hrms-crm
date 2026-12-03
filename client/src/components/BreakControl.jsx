import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Coffee, UtensilsCrossed, User, Clock, X, AlertTriangle, PlayCircle } from 'lucide-react';
import { getMyAttendance, myBreakAction, onDataUpdate } from '../services/api';

// Break for every HR desk (HR, TL, Branch Head, Department Head).
//  • Take Break → pick the kind (Tea 15 · Lunch 30 · Personal 10 · Other)
//  • While on break the dashboard is covered by a break screen with a countdown and one
//    big "I'm back" button — nobody can carry on working and forget to end the break
//  • Away from the dashboard 15+ min without starting a break → on return it asks
//    "Was that a break?" and records it after the fact
//  • The server's record is the only truth: the screen re-reads it on focus / any change.
export const DAILY_BREAK_MINS = 45;
const IDLE_MINS = 15;
const TYPES = [
  { key: 'Tea Break', mins: 15, icon: Coffee, tone: 'bg-amber-50 border-amber-200 text-amber-900' },
  { key: 'Lunch Break', mins: 30, icon: UtensilsCrossed, tone: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
  { key: 'Personal Break', mins: 10, icon: User, tone: 'bg-sky-50 border-sky-200 text-sky-900' }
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

const BreakControl = forwardRef(function BreakControl({ branch, idleTracking = true, idleClassName = '', onState }, ref) {
  const [rec, setRec] = useState(null);
  const [picker, setPicker] = useState(false);
  const [custom, setCustom] = useState({ type: 'Other', mins: 20 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [now, setNow] = useState(Date.now());
  const [away, setAway] = useState(null); // { from, to } — asked "was that a break?"
  const [awayType, setAwayType] = useState('Tea Break');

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

  const load = useCallback(async () => {
    try { setRec(await getMyAttendance(branch)); } catch (_) { /* keep the last known state */ }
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
    try {
      try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (_) {}
      setRec(await myBreakAction('break', branch, { breakType: type, plannedMins: mins }));
      setPicker(false);
    } catch (e) { setErr(errOf(e)); } finally { setBusy(false); }
  };
  const resume = async () => {
    setBusy(true); setErr('');
    try { setRec(await myBreakAction('resume', branch)); } catch (e) { setErr(errOf(e)); } finally { setBusy(false); }
  };
  const confirmAway = async (wasBreak) => {
    const a = away;
    setAway(null);
    if (!wasBreak || !a) return;
    try { setRec(await myBreakAction('break_backdate', branch, { from: new Date(a.from).toISOString(), breakType: awayType })); }
    catch (e) { setErr(errOf(e)); }
  };

  useImperativeHandle(ref, () => ({ toggle: () => (onBreak ? resume() : setPicker(true)) }));

  // ---- Forgot to start a break: notice long gaps with no activity on the dashboard ----
  const lastActive = useRef(Date.now());
  const trackIdle = idleTracking && !onBreak && rec && rec.status !== 'out' && rec.sessionStatus !== 'Completed';
  useEffect(() => {
    if (!trackIdle) return undefined;
    lastActive.current = Date.now();
    let lastMark = 0;
    const onActivity = () => {
      const t = Date.now();
      if (t - lastMark < 2000) return; // throttle mousemove
      lastMark = t;
      const gap = t - lastActive.current;
      if (gap >= IDLE_MINS * 60000) setAway((cur) => cur || { from: lastActive.current, to: t });
      lastActive.current = t;
    };
    const evs = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'wheel'];
    evs.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    return () => evs.forEach((e) => window.removeEventListener(e, onActivity));
  }, [trackIdle]);

  const awayMins = away ? Math.round((away.to - away.from) / 60000) : 0;

  return (
    <>
      <button type="button" disabled={busy || !rec} onClick={() => (onBreak ? resume() : setPicker(true))}
        title={`Breaks used today: ${Math.round(usedSecs / 60)} of ${DAILY_BREAK_MINS} min`}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all disabled:opacity-60 whitespace-nowrap ${onBreak ? (overtime ? 'bg-rose-600 hover:bg-rose-700 border border-rose-500 text-white ring-2 ring-rose-300/60' : 'bg-amber-400 hover:bg-amber-500 border border-amber-300 text-amber-950 ring-2 ring-amber-300/60') : idleClassName || 'border bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'}`}>
        {onBreak ? <PlayCircle className="w-3.5 h-3.5" /> : <Coffee className="w-3.5 h-3.5" />}
        <span>{onBreak ? 'End Break' : 'Start Break'}</span>
        {onBreak
          ? <span className="font-mono text-[11px] opacity-90">{overtime ? `+${mmss(runningSecs - plannedSecs)}` : mmss(plannedSecs > 0 ? plannedSecs - runningSecs : runningSecs)}</span>
          : <span className="text-[10px] opacity-80 hidden sm:inline">({leftMins}m left)</span>}
      </button>

      {/* Pick the kind of break */}
      {picker && !onBreak && (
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
                    <span className="text-xs font-extrabold">{t.mins} min</span>
                  </button>
                );
              })}
              <div className="flex items-center gap-2 px-4 py-3 rounded-xl border border-slate-200">
                <Clock className="w-5 h-5 text-slate-500" />
                <input value={custom.type} onChange={(e) => setCustom({ ...custom, type: e.target.value })} className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-200 text-sm" placeholder="Reason" />
                <input type="number" min={1} max={120} value={custom.mins} onChange={(e) => setCustom({ ...custom, mins: e.target.value })} className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 text-sm" />
                <span className="text-xs text-slate-500">min</span>
                <button type="button" disabled={busy || !(Number(custom.mins) > 0)} onClick={() => start(custom.type.trim() || 'Other', Number(custom.mins))}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-50">Start</button>
              </div>
              {leftMins <= 0 && <div className="flex gap-2 p-2.5 rounded-lg bg-rose-50 text-rose-800 text-xs font-semibold"><AlertTriangle className="w-4 h-4 flex-shrink-0" />Today's {DAILY_BREAK_MINS}-minute break allowance is used up — extra break time is recorded too.</div>}
              {err && <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">{err}</div>}
            </div>
          </div>
        </div>
      )}

      {/* On break: the dashboard is covered until they come back */}
      {onBreak && (
        <div className="fixed inset-0 z-[300] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-3xl shadow-2xl p-7 text-center ${overtime ? 'bg-rose-50' : 'bg-white'} text-slate-900`}>
            <div className={`mx-auto w-16 h-16 rounded-2xl flex items-center justify-center ${overtime ? 'bg-rose-600 text-white animate-pulse' : 'bg-amber-100 text-amber-700'}`}>
              {overtime ? <AlertTriangle className="w-8 h-8" /> : <Coffee className="w-8 h-8" />}
            </div>
            <div className="mt-4 text-lg font-extrabold">{overtime ? 'Break time is over' : `You're on ${rec.breakType || 'a break'}`}</div>
            <div className="text-xs text-slate-500 mt-1">Started {clock(rec.breakStartedAt)}{rec.breakPlannedMins ? ` · ${rec.breakPlannedMins} min planned` : ''}</div>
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
        </div>
      )}

      {/* Came back after a long gap without starting a break */}
      {away && !onBreak && (
        <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-slate-900">
            <div className="text-base font-extrabold">Welcome back!</div>
            <p className="text-sm text-slate-600 mt-1.5">
              You were away from the dashboard from <b>{clock(away.from)}</b> to <b>{clock(away.to)}</b> (<b>{awayMins} min</b>). Was this a break?
            </p>
            <select value={awayType} onChange={(e) => setAwayType(e.target.value)} className="mt-3 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white text-slate-900">
              {TYPES.map((t) => <option key={t.key}>{t.key}</option>)}
              <option>Other</option>
            </select>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => confirmAway(true)} className="py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold">Yes, it was a break</button>
              <button type="button" onClick={() => confirmAway(false)} className="py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50">No, I was working</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});

export default BreakControl;
