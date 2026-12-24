import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, Loader2, Square, MonitorUp } from 'lucide-react';
import { Room, Track } from 'livekit-client';
import { getTrainerClassJoin, getClassRecordState, setClassRecording } from '../services/api';

// Record button for a CLASSROOM session (students sit in class, nobody joins online).
// There is no visible meeting room. Clicking Record:
//   1. connects this browser to the session's private room in the background,
//   2. captures the screen (the browser asks once which screen — pick "Entire screen"
//      so whatever is on the projector is recorded) plus the trainer's mic,
//   3. starts the server recording (LiveKit → S3 → Class Recordings).
// Stop ends the recording (one recording per class). End Class also stops it.
export default function ClassroomRecorder({ sessionId, onMessage }) {
  const roomRef = useRef(null);
  const [state, setState] = useState({ available: true, status: '' });
  const [busy, setBusy] = useState(false);
  const [since, setSince] = useState(null);
  const [, setTick] = useState(0);
  const [screenLost, setScreenLost] = useState(false);
  const say = (m) => onMessage && onMessage(m);

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    try {
      const s = await getClassRecordState(sessionId);
      setState(s);
      const rec = s.status === 'recording' || s.status === 'starting';
      setSince(rec ? (s.startedAt ? new Date(s.startedAt) : new Date()) : null);
    } catch (_) { /* keep last state */ }
  }, [sessionId]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 30000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => { if (!since) return undefined; const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t); }, [since]);

  const disconnect = useCallback(() => {
    const r = roomRef.current;
    roomRef.current = null;
    if (r) { try { r.disconnect(); } catch (_) {} }
  }, []);
  useEffect(() => () => disconnect(), [disconnect]);

  // Connect (if needed) and publish the screen + mic
  const shareScreen = useCallback(async () => {
    let room = roomRef.current;
    if (!room) {
      const d = await getTrainerClassJoin(sessionId);
      if (!d?.token || !d?.serverUrl) throw new Error(d?.error || 'Could not open the recording room');
      room = new Room({ adaptiveStream: true, dynacast: true });
      await room.connect(d.serverUrl, d.token);
      roomRef.current = room;
    }
    const pub = await room.localParticipant.setScreenShareEnabled(true, { audio: true, selfBrowserSurface: 'include', surfaceSwitching: 'include' });
    if (!pub) throw new Error('Screen capture was cancelled');
    // Browser's own "Stop sharing" bar → recording keeps running; offer to share again
    const mst = pub.track?.mediaStreamTrack;
    if (mst) mst.addEventListener('ended', () => setScreenLost(true), { once: true });
    setScreenLost(false);
    try { await room.localParticipant.setMicrophoneEnabled(true); } catch (_) { say('⚠ Microphone not available — recording the screen without your voice'); }
    return room;
  }, [sessionId]);

  const start = async () => {
    setBusy(true);
    try {
      await shareScreen();
      const r = await setClassRecording(sessionId, 'start');
      setState((s) => ({ ...s, status: r.status }));
      setSince(new Date());
      say('● Recording started — your screen and voice are being recorded');
    } catch (e) {
      const msg = e?.name === 'NotAllowedError' || /cancel/i.test(e?.message || '')
        ? 'Recording not started — choose "Entire screen" in the browser popup and click Share'
        : (e?.response?.data?.error || e.message);
      say(`⚠ ${msg}`);
      disconnect();
      refresh();
    } finally { setBusy(false); }
  };

  const stop = async () => {
    if (!window.confirm('Stop recording? A class can be recorded only once — you cannot start it again for this class.')) return;
    setBusy(true);
    try {
      const r = await setClassRecording(sessionId, 'stop');
      setState((s) => ({ ...s, status: r.status }));
      setSince(null);
      disconnect();
      setScreenLost(false);
      say('Recording stopped — it will appear in Class Recordings in a few minutes');
    } catch (e) {
      say(`⚠ ${e?.response?.data?.error || e.message}`);
      refresh();
    } finally { setBusy(false); }
  };

  const reshare = async () => {
    setBusy(true);
    try { await shareScreen(); say('✓ Screen capture resumed'); }
    catch (e) { say(`⚠ ${e?.response?.data?.error || e.message}`); }
    finally { setBusy(false); }
  };

  if (!state.available || state.canControl === false) {
    return <span className="px-3 py-2 rounded-xl text-[11px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">Recording not set up</span>;
  }
  const st = state.status;
  const recording = st === 'recording' || st === 'starting';
  // Page reloaded while recording: the server recording runs on, but this browser is no longer sending the screen
  const needsScreen = recording && (screenLost || !roomRef.current);
  const secs = since ? Math.max(0, Math.floor((Date.now() - since.getTime()) / 1000)) : 0;
  const clock = `${Math.floor(secs / 3600)}:${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  const base = 'px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-60 disabled:cursor-not-allowed';

  if (recording) {
    return (
      <div className="tf-capture-ok flex items-center gap-2 flex-wrap">
        <button type="button" disabled={busy} onClick={stop} title="Stop recording" className={`${base} bg-rose-600 hover:bg-rose-500 text-white shadow-md`}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3 h-3 fill-current" />}
          <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />REC {clock}</span>
          <span className="opacity-80">· Stop</span>
        </button>
        {needsScreen && (
          <button type="button" disabled={busy} onClick={reshare} className={`${base} bg-amber-500 hover:bg-amber-400 text-white animate-pulse`}>
            <MonitorUp className="w-3.5 h-3.5" />Screen not captured — click to resume
          </button>
        )}
      </div>
    );
  }
  if (st === 'processing' || st === 'ready') {
    return <span className={`${base} cursor-default bg-slate-800 text-emerald-300 border border-slate-700`}>✓ Recorded</span>;
  }
  return (
    <button type="button" disabled={busy} onClick={start} title="Record this class (screen + your voice)"
      className={`tf-capture-ok ${base} bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-700`}>
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Circle className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />}
      <span>{busy ? 'Starting…' : st === 'failed' ? 'Retry recording' : 'Record'}</span>
    </button>
  );
}
