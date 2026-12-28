import { useCallback, useEffect, useMemo, useState } from 'react';
import { useChat, useRoomContext } from '@livekit/components-react';
import { RoomEvent, VideoPreset } from 'livekit-client';

// How a shared screen is sent. The library's own small copy is 960x540, which made slide text
// blurry on phones and laptops; here the small copy is 1280x720 at 5 pictures a second
// (slides don't move), and the full copy keeps its full size when the internet is slow.
export const SHARE_PUBLISH = {
  screenShareEncoding: { maxBitrate: 2_500_000, maxFramerate: 15 },
  screenShareSimulcastLayers: [new VideoPreset(1280, 720, 700_000, 5)],
  degradationPreference: 'maintain-resolution'
};

export const nameOf = (p) => p?.name || p?.identity || 'Guest';
export const initialsOf = (p) => nameOf(p).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
const TONES = ['#0e7490', '#7c3aed', '#be185d', '#b45309', '#15803d', '#1d4ed8', '#a21caf', '#b91c1c'];
export const toneOf = (p) => TONES[[...String(p?.identity || '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
export const timeOf = (ts) => { try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
export const parseJson = (s) => { try { return JSON.parse(s || '{}') || {}; } catch (_) { return {}; } };
// Classes, demos and interviews have no host list on the room; the server names their host's identity
export const isClassHost = (identity) => /^(trainer|interviewer)-/.test(String(identity || ''));
export const isStaff = (identity) => String(identity || '').startsWith('staff-');

// A camera tile really has a picture (camera on, not only a name)
export const hasVideo = (ref) => Boolean(ref?.publication?.track && !ref.publication.isMuted);

const enc = new TextEncoder();
const dec = new TextDecoder();
export const sendData = (room, topic, msg, to) => {
  try {
    const p = room?.localParticipant?.publishData(enc.encode(JSON.stringify(msg)), { reliable: true, topic, ...(to ? { destinationIdentities: [to] } : {}) });
    p?.catch?.(() => {});
  } catch (_) { /* not connected yet */ }
};
// fn(message, participant) for every data message of this topic. fn must be stable (useCallback).
export function useData(topic, fn) {
  const room = useRoomContext();
  useEffect(() => {
    if (!room) return undefined;
    const on = (payload, participant, _kind, t) => {
      if (t !== topic || !participant) return;
      let msg;
      try { msg = JSON.parse(dec.decode(payload)); } catch (_) { return; }
      fn(msg, participant);
    };
    room.on(RoomEvent.DataReceived, on);
    return () => { room.off(RoomEvent.DataReceived, on); };
  }, [room, topic, fn]);
}

// Meeting chat: to everyone (LiveKit chat) or to one person only
const DM = 'tf-dm';
export function useMeetingChat() {
  const room = useRoomContext();
  const { chatMessages, send: sendAll, isSending } = useChat();
  const [direct, setDirect] = useState([]);
  useData(DM, useCallback((m, from) => {
    if (typeof m?.text !== 'string') return;
    setDirect((l) => [...l, { id: `dm-${from.identity}-${m.at}`, from, message: m.text.slice(0, 4000), timestamp: Date.now(), private: 'to you' }]);
  }, []));
  const messages = useMemo(() => [...chatMessages, ...direct].sort((a, b) => a.timestamp - b.timestamp), [chatMessages, direct]);
  const send = useCallback(async (text, to) => {
    if (!to) return sendAll(text);
    const at = Date.now();
    sendData(room, DM, { text, at }, to.identity);
    setDirect((l) => [...l, { id: `dm-me-${at}`, from: room.localParticipant, message: text, timestamp: at, private: `to ${nameOf(to)}` }]);
    return undefined;
  }, [room, sendAll]);
  return { messages, send, isSending };
}

export const DRAW = 'tf-draw'; // lines students write on the trainer's board

// Largest 16:9 tiles that fit n people in the space
export function fitGrid(n, w, h, gap = 8) {
  let best = { cols: 1, width: 0 };
  for (let cols = 1; cols <= Math.max(1, n); cols += 1) {
    const rows = Math.ceil(n / cols);
    const width = Math.min((w - gap * (cols - 1)) / cols, ((h - gap * (rows - 1)) / rows) * (16 / 9));
    if (width > best.width) best = { cols, width };
  }
  return { ...best, width: Math.max(0, Math.floor(best.width)) };
}
export function useSize() {
  const [el, ref] = useState(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, size];
}
