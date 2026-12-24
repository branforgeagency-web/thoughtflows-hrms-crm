import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, Loader2, Square } from 'lucide-react';
import { getClassRecordState, setClassRecording } from '../services/api';

// Record / Stop for a live class. Recording is never automatic — the trainer
// starts it only when the class must be recorded. One recording per class session;
// End Class also stops it. Saved recordings appear in Class Recordings.
// Also used for meetings: pass getState / setRecording (meeting endpoints) and kind="meeting".
export default function ClassRecordButton({ sessionId, dark = true, onMessage, getState = getClassRecordState, setRecording = setClassRecording, kind = 'class' }) {
  const [state, setState] = useState({ available: true, status: '' });
  const [busy, setBusy] = useState(false);
  const [since, setSince] = useState(null);
  const [tick, setTick] = useState(0);
  const wasRecording = useRef(false);

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    try {
      const s = await getState(sessionId);
      if (wasRecording.current && s.status === 'failed' && onMessage) onMessage(`⚠ Recording stopped: ${s.error || 'the recorder failed'}. Click Retry recording.`);
      wasRecording.current = s.status === 'recording' || s.status === 'starting';
      setState(s);
      setSince(s.status === 'recording' || s.status === 'starting' ? (s.startedAt ? new Date(s.startedAt) : new Date()) : null);
    } catch (_) { /* keep last state */ }
  }, [sessionId]);
  useEffect(() => { refresh(); const t = setInterval(refresh, kind === 'meeting' && since ? 10000 : 30000); return () => clearInterval(t); }, [refresh, kind, since]);
  useEffect(() => { if (!since) return undefined; const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t); }, [since]);

  const say = (m) => onMessage && onMessage(m);
  const act = async (action) => {
    if (action === 'stop' && !window.confirm(`Stop recording? A ${kind} can be recorded only once — you cannot start it again for this ${kind}.`)) return;
    setBusy(true);
    try {
      const r = await setRecording(sessionId, action);
      setState((s) => ({ ...s, status: r.status }));
      wasRecording.current = action === 'start';
      if (action === 'start') { setSince(new Date()); say(kind === 'meeting' ? '● Recording started — everyone sees a REC sign' : '● Recording started — students see a REC sign in the classroom'); }
      else { setSince(null); say(kind === 'meeting' ? 'Recording stopped — Watch recording appears on this meeting in a few minutes' : 'Recording stopped — it will appear in Class Recordings in a few minutes'); }
    } catch (e) {
      say(`⚠ ${e?.response?.data?.error || e.message}`);
      refresh();
    } finally { setBusy(false); }
  };

  if (state.canControl === false) return null;
  if (!state.available) {
    return kind === 'meeting' ? <span className="px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">Recording not set up on the server</span> : null;
  }
  const st = state.status;
  const recording = st === 'recording' || st === 'starting';
  const secs = since ? Math.max(0, Math.floor((Date.now() - since.getTime()) / 1000)) + tick * 0 : 0;
  const clock = `${String(Math.floor(secs / 3600)).padStart(1, '0')}:${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  const base = 'px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-60 disabled:cursor-not-allowed';

  if (recording) {
    return (
      <button type="button" disabled={busy} onClick={() => act('stop')} title="Stop recording" className={`${base} bg-rose-600 hover:bg-rose-500 text-white shadow-md`}>
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3 h-3 fill-current" />}
        <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />REC {clock}</span>
        <span className="opacity-80">· Stop</span>
      </button>
    );
  }
  if (st === 'processing' || st === 'ready') {
    return <span className={`${base} cursor-default ${dark ? 'bg-slate-800 text-emerald-300 border border-slate-700' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>✓ Recorded</span>;
  }
  return (
    <button type="button" disabled={busy} onClick={() => act('start')} title={st === 'failed' && state.error ? `Last try failed: ${state.error}` : `Record this ${kind} (not automatic)`}
      className={`${base} ${dark ? 'bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-700' : 'bg-white hover:bg-rose-50 text-rose-700 border border-rose-200'}`}>
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Circle className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />}
      <span>{st === 'failed' ? 'Retry recording' : 'Record'}</span>
    </button>
  );
}
