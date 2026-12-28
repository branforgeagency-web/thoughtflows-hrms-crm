import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LiveKitRoom, useRoomContext } from '@livekit/components-react';
import { RoomEvent } from 'livekit-client';
import '@livekit/components-styles';
import MeetingRoom from './meeting/MeetingRoom';

// The actual video call: connects to the room and shows meeting/MeetingRoom.jsx (classes, demos,
// interviews and meetings all use that screen), plus Wise-style "raise hand". Loaded lazily
// by LiveClassroom.jsx so the video libraries are only downloaded when someone
// opens a class.
// Many classes run at the same time on one LiveKit server, so every room
// only sends each viewer the video size they actually display (adaptiveStream)
// and stops sending video layers nobody is watching (dynacast).
// Microphone: echo cancellation, noise suppression and auto volume on for everyone
// (browsers usually default to this, but some laptops / headsets turn it off).
// The small window of a person sharing stays on top while this tab is hidden. Chrome / Edge keep its
// videos running; other browsers get a normal window, so there the videos must not pause.
const ROOM_OPTIONS = {
  // pixelDensity 'screen': ask for the video size the screen really has (phones have 2-3x), or slide text is blurry
  adaptiveStream: { pixelDensity: 'screen', pauseVideoInBackground: Boolean(typeof window !== 'undefined' && window.documentPictureInPicture) },
  dynacast: true,
  // The library hangs up as soon as the browser asks "Leave site?", even when the person then stays.
  // HandProvider hangs up when the page really goes away instead.
  disconnectOnPageLeave: false,
  audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  publishDefaults: { dtx: true, red: true }
};

// Screen share sound without echo. The share button also captures sound; sharing the
// whole screen with "system audio", or this meeting's own tab, sends everyone's voices
// back into the call (people hear themselves / others twice, the host's voice is
// drowned). So: the meeting tab itself can't be picked, whole-screen system audio is not
// offered, and the call's own sound is kept out of shared-tab audio. Sound from another
// tab (e.g. a YouTube video) is still shared.
function useSafeScreenShareAudio() {
  useEffect(() => {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!md?.getDisplayMedia) return undefined;
    const original = md.getDisplayMedia;
    const guarded = function guardedGetDisplayMedia(constraints = {}, ...rest) {
      const c = { ...(constraints || {}) };
      c.selfBrowserSurface = 'exclude';
      c.systemAudio = 'exclude';
      if (c.audio) {
        c.audio = { ...(typeof c.audio === 'object' ? c.audio : {}), restrictOwnAudio: true, suppressLocalAudioPlayback: false };
      }
      return original.call(this, c, ...rest);
    };
    md.getDisplayMedia = guarded;
    return () => { if (md.getDisplayMedia === guarded) md.getDisplayMedia = original; };
  }, []);
}

export default function LiveClassroomCall({ serverUrl, token, isHost, startCamera, canRaiseHand, meeting, groups, onDisconnected, onError }) {
  useSafeScreenShareAudio();
  const cameraOn = Boolean(isHost) && startCamera !== false;
  return (
    <LiveKitRoom
      serverUrl={serverUrl}
      token={token}
      connect
      options={ROOM_OPTIONS}
      // Host comes in with mic on (camera too, except live classes: screen share only); students join muted.
      // The call screen starts them itself, so a missing camera doesn't stop the class.
      video={false}
      audio={false}
      data-lk-theme="default"
      className="tf-call"
      style={{ height: '100%', width: '100%', position: 'relative' }}
      onDisconnected={onDisconnected}
      onError={onError}
    >
      <HandProvider>
        <MeetingBridge isHost={Boolean(isHost)} token={token} tools={meeting} groups={groups} startCamera={cameraOn} canRaise={canRaiseHand ?? !isHost} />
        <ModerationNotice />
      </HandProvider>
    </LiveKitRoom>
  );
}

// ---------------------------------------------------------------------------
// Raise hand — sent as small data messages on the room (topic "tf-hand").
//   student → everyone: { type: 'hand', up: true|false }
//   trainer → one / all: { type: 'lower', identity? }
// A student re-announces a raised hand when someone joins, so a trainer who
// (re)joins late still sees the queue.
// ---------------------------------------------------------------------------
const TOPIC = 'tf-hand';
const enc = new TextEncoder();
const dec = new TextDecoder();

// The hand-raise state lives in one place so the class tab and the trainer's
// floating panel show (and lower) the same queue.
const HandContext = createContext(null);

function HandProvider({ children }) {
  const room = useRoomContext();
  const [myHand, setMyHand] = useState(false);
  const [hands, setHands] = useState({}); // identity -> { name, at }
  const [pulse, setPulse] = useState(false);
  const myHandRef = useRef(false);
  myHandRef.current = myHand;

  useEffect(() => {
    const hangUp = () => { room?.disconnect(); };
    window.addEventListener('pagehide', hangUp);
    return () => window.removeEventListener('pagehide', hangUp);
  }, [room]);

  const send = useCallback((msg, to) => {
    try {
      const p = room?.localParticipant?.publishData(enc.encode(JSON.stringify(msg)), {
        reliable: true, topic: TOPIC, ...(to ? { destinationIdentities: [to] } : {})
      });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) { /* not connected yet */ }
  }, [room]);

  useEffect(() => {
    if (!room) return undefined;
    const onData = (payload, participant, _kind, topic) => {
      if (topic !== TOPIC) return;
      let msg;
      try { msg = JSON.parse(dec.decode(payload)); } catch (_) { return; }
      if (msg?.type === 'hand' && participant) {
        setHands((h) => {
          const n = { ...h };
          if (msg.up) n[participant.identity] = { name: participant.name || participant.identity, at: h[participant.identity]?.at || Date.now() };
          else delete n[participant.identity];
          return n;
        });
        if (msg.up) { setPulse(true); setTimeout(() => setPulse(false), 2500); }
      } else if (msg?.type === 'lower') {
        if (!msg.identity || msg.identity === room.localParticipant?.identity) setMyHand(false);
        setHands((h) => { if (!msg.identity) return {}; const n = { ...h }; delete n[msg.identity]; return n; });
      }
    };
    const onJoin = (p) => { if (myHandRef.current) send({ type: 'hand', up: true }, p?.identity); };
    const onLeave = (p) => setHands((h) => { if (!p || !h[p.identity]) return h; const n = { ...h }; delete n[p.identity]; return n; });
    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.ParticipantConnected, onJoin);
    room.on(RoomEvent.ParticipantDisconnected, onLeave);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
      room.off(RoomEvent.ParticipantConnected, onJoin);
      room.off(RoomEvent.ParticipantDisconnected, onLeave);
    };
  }, [room, send]);

  const toggleMine = () => { const up = !myHand; setMyHand(up); send({ type: 'hand', up }); };
  const lowerOne = (identity) => { send({ type: 'lower', identity }); setHands((h) => { const n = { ...h }; delete n[identity]; return n; }); };
  const lowerAll = () => { send({ type: 'lower' }); setHands({}); };
  const queue = useMemo(() => Object.entries(hands).sort((a, b) => a[1].at - b[1].at), [hands]);
  const value = useMemo(() => ({ myHand, toggleMine, queue, lowerOne, lowerAll, pulse }), [myHand, queue, pulse]); // eslint-disable-line react-hooks/exhaustive-deps
  return <HandContext.Provider value={value}>{children}</HandContext.Provider>;
}

function MeetingBridge(props) {
  return <MeetingRoom {...props} hand={useContext(HandContext)} />;
}

const MOD_TOPIC = 'tf-mod';

// Tells a participant when the host has muted their mic / stopped their camera
function ModerationNotice() {
  const room = useRoomContext();
  const [text, setText] = useState('');
  useEffect(() => {
    if (!room) return undefined;
    let timer;
    const onData = (payload, _participant, _kind, topic) => {
      if (topic !== MOD_TOPIC) return;
      let m;
      try { m = JSON.parse(dec.decode(payload)); } catch (_) { return; }
      if (m?.type !== 'muted') return;
      setText(m.what === 'camera' ? 'The host turned off your camera. You can turn it back on when needed.' : 'The host muted your microphone. Unmute when you want to speak.');
      clearTimeout(timer);
      timer = setTimeout(() => setText(''), 5000);
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => { clearTimeout(timer); room.off(RoomEvent.DataReceived, onData); };
  }, [room]);
  if (!text) return null;
  return (
    <div style={{ position: 'absolute', bottom: 84, left: '50%', transform: 'translateX(-50%)', zIndex: 40, maxWidth: '90vw' }}
      className="px-4 py-2 rounded-xl bg-slate-900/95 text-white text-xs font-semibold shadow-lg text-center">
      {text}
    </div>
  );
}
