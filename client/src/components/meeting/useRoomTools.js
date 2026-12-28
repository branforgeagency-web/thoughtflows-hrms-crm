import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoomContext } from '@livekit/components-react';
import { RoomEvent } from 'livekit-client';
import { liveRoom } from '../../services/api';

// Lock, waiting room, polls, groups and activity of this room (server: routes/liveRoom.js).
// The server tells the room when something changed (data topic "tf-room"); then the state is read again.
const dec = new TextDecoder();
const isState = (s) => Array.isArray(s?.polls) && 'locked' in s;
const COUNTS = ['chats', 'hands', 'reactions'];

export default function useRoomTools({ token, connected, isHost, inGroup, say, onSay }) {
  const room = useRoomContext();
  const [state, setState] = useState(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const read = useCallback(async () => {
    try { const s = await liveRoom('state', token); if (alive.current && isState(s)) setState(s); } catch (_) { /* tried again at the next change */ }
  }, [token]);
  // → true when it worked; a problem is shown to the person
  const act = useCallback(async (action, data, done) => {
    try {
      const s = await liveRoom(action, token, data);
      if (alive.current && isState(s)) setState(s);
      if (done) say(done);
      return true;
    } catch (e) { say(e?.response?.data?.error || 'Could not do that. Please try again.'); return false; }
  }, [token, say]);

  const heard = useRef(onSay);
  heard.current = onSay;
  useEffect(() => {
    if (!room || !connected) return undefined;
    read();
    const on = (payload, participant, _kind, topic) => {
      if (topic !== 'tf-room' || participant) return; // only the server's own messages
      let m;
      try { m = JSON.parse(dec.decode(payload)); } catch (_) { return; }
      if (m.type === 'say') heard.current?.(m); else read();
    };
    room.on(RoomEvent.DataReceived, on);
    return () => { room.off(RoomEvent.DataReceived, on); };
  }, [room, connected, read]);

  // Answers coming in, people waiting: the host looks again every few seconds. In a group: in case a message was missed.
  const host = Boolean(isHost || state?.host);
  const every = host && (state?.waitingRoom || state?.groups || state?.polls?.some((p) => p.open)) ? 5000 : inGroup ? 15000 : 0;
  useEffect(() => {
    if (!connected || !every) return undefined;
    const t = setInterval(read, every);
    return () => clearInterval(t);
  }, [connected, every, read]);
  // Time of the groups is over
  const endsAt = state?.groups?.endsAt;
  useEffect(() => {
    if (!endsAt) return undefined;
    const t = setTimeout(read, Math.max(0, new Date(endsAt) - Date.now()) + 800);
    return () => clearTimeout(t);
  }, [endsAt, read]);

  // ---- my own activity, for the trainer's report
  const mine = useRef({});
  const count = useCallback((what) => { mine.current[what] = (mine.current[what] || 0) + 1; }, []);
  useEffect(() => {
    if (!room || !connected || isHost) return undefined;
    let last = Date.now();
    const tick = () => {
      const now = Date.now();
      const sec = Math.min(90, (now - last) / 1000); // a phone that slept doesn't count the whole gap
      last = now;
      const m = mine.current;
      const p = room.localParticipant;
      m.inSec = (m.inSec || 0) + sec;
      if (!document.hidden) m.onScreenSec = (m.onScreenSec || 0) + sec;
      if (p?.isSpeaking && p.isMicrophoneEnabled) m.talkSec = (m.talkSec || 0) + sec;
      if (p?.isCameraEnabled) m.camSec = (m.camSec || 0) + sec;
    };
    const flush = () => {
      tick();
      const m = mine.current;
      if (m.inSec < 5 && !COUNTS.some((k) => m[k])) return;
      mine.current = {};
      liveRoom('stats', token, m).catch(() => {});
    };
    const a = setInterval(tick, 1000), b = setInterval(flush, 60000);
    window.addEventListener('pagehide', flush);
    return () => { clearInterval(a); clearInterval(b); window.removeEventListener('pagehide', flush); flush(); };
  }, [room, connected, isHost, token]);

  return { state, act, read, count };
}
