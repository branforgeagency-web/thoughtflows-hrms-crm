import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, ClipboardCheck, Layers, MessageCircle, Video } from 'lucide-react';
import { getMyClassAttendance, markMyClassAttendance, onDataUpdate } from '../services/api';

// The student's own attendance for the class that is running now (server: routes/selfAttendance.js).
// Online: join first, then mark. Offline (classroom): just mark.
const clock = (v) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

// → { now, busy, error, mark, reload }. now = null while no class is running.
export function useClassAttendance(enabled, { fast = false, onMarked } = {}) {
  const [now, setNow] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const marked = useRef(onMarked);
  marked.current = onMarked;
  const reload = useCallback(() => getMyClassAttendance().then((r) => setNow(r.now || null)).catch(() => {}), []);
  useEffect(() => {
    if (!enabled) return undefined;
    reload();
    const seen = () => { if (document.visibilityState !== 'hidden') reload(); };
    const t = setInterval(seen, fast ? 15000 : 30000);
    document.addEventListener('visibilitychange', seen);
    const unsub = onDataUpdate((e) => { if (e === 'live_class' || e === 'trainer_attendance') reload(); });
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', seen); unsub(); };
  }, [enabled, fast, reload]);
  useEffect(() => { setError(''); }, [now?.sessionId]);
  const mark = async () => {
    setBusy(true); setError('');
    try {
      const r = await markMyClassAttendance(now?.sessionId);
      setNow(r.now || null);
      marked.current?.(r.now);
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not save your attendance. Check your internet and press again.');
      reload();
    } finally {
      setBusy(false);
    }
  };
  return { now, busy, error, mark, reload };
}

// What is saved, in words
export function attendanceText(now) {
  if (!now?.status) return '';
  if (now.byTrainer) return `Your trainer entered: ${now.status}`;
  const at = now.markedAt ? ` at ${clock(now.markedAt)}` : '';
  if (!now.direct && now.status === 'Late' && (now.minutes || 0) < now.presentAfterMin) return `Marked${at}. It becomes Present after 1 h 45 min in class (${now.minutes || 0} min so far)`;
  return `Marked ${now.status}${at}`;
}

// Small button for the top of the live classroom
export function AttendanceButton({ att }) {
  const { now, busy, error, mark } = att;
  if (!now) return null;
  if (now.status) {
    return <span title={attendanceText(now)} className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" /><span>Attendance <span className="hidden sm:inline">marked</span></span></span>;
  }
  return (
    <button type="button" onClick={mark} disabled={busy || !now.canMark} title={error || now.why || 'Enter your attendance for this class'}
      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${error ? 'bg-rose-500 text-white' : 'bg-emerald-400 hover:bg-emerald-300 text-emerald-950'}`}>
      <ClipboardCheck className="w-3.5 h-3.5" />{busy ? 'Saving…' : error ? 'Try again' : <span>Mark <span className="hidden sm:inline">my </span>attendance</span>}
    </button>
  );
}

// Card on the Dashboard and in Classes while the class is running
export default function ClassAttendanceCard({ att, onJoin, go }) {
  const { now, busy, error, mark } = att;
  if (!now) return null;
  const done = Boolean(now.status);
  const link = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer';
  return (
    <section aria-label="Class running now" className={`rounded-2xl border p-4 sm:p-5 ${done ? 'bg-emerald-50/70 border-emerald-200' : 'bg-white border-teal-300'}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-teal-700">{now.offline ? 'Your classroom class is running' : 'Your online class is running'}</div>
          <h3 className="text-base font-extrabold text-slate-900 break-words">{now.topic || now.batch}</h3>
          <p className="text-xs text-slate-600 mt-0.5">{[now.trainerName, `started ${clock(now.startedAt)}`].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!now.offline && <button type="button" onClick={onJoin} className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer ${now.canMark || done ? 'border border-teal-300 text-teal-800 bg-white hover:bg-teal-50' : 'bg-[#0d9488] hover:bg-[#0f766e] text-white'}`}><Video className="w-4 h-4" />{now.minutes === null ? 'Join class' : 'Open class'}</button>}
          {!done && now.canMark && <button type="button" onClick={mark} disabled={busy} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0d9488] hover:bg-[#0f766e] text-white text-sm font-bold cursor-pointer disabled:opacity-60"><ClipboardCheck className="w-4 h-4" />{busy ? 'Saving…' : 'Mark my attendance'}</button>}
        </div>
      </div>
      <div aria-live="polite">
        {done && <p className="mt-3 text-sm font-bold text-emerald-800 flex items-start gap-2"><CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />{attendanceText(now)}</p>}
        {!done && now.why && <p className="mt-3 text-xs text-slate-600">{now.why}</p>}
        {error && <p className="mt-3 text-xs font-semibold text-rose-700">{error}</p>}
      </div>
      {now.direct && go && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={link} onClick={() => go('my-syllabus')}><Layers className="w-3.5 h-3.5" />Syllabus</button>
          <button type="button" className={link} onClick={() => go('lms')}><BookOpen className="w-3.5 h-3.5" />Study materials</button>
          <button type="button" className={link} onClick={() => go('trainers')}><MessageCircle className="w-3.5 h-3.5" />Ask a doubt</button>
        </div>
      )}
    </section>
  );
}
