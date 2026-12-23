import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LiveKitRoom, VideoConference, useRoomContext, useParticipants, useLocalParticipant } from '@livekit/components-react';
import { Users, Mic, MicOff, Video, VideoOff, MonitorUp, Search, X, Crown } from 'lucide-react';
import { moderateLiveParticipant } from '../services/api';
import { RoomEvent, Track } from 'livekit-client';
import '@livekit/components-styles';
import './LiveClassroomCall.css';
import LivePresenterPanel from './LivePresenterPanel';
import MeetingRoom from './meeting/MeetingRoom';

// The actual video call (LiveKit prefab conference: video grid, screen share,
// chat, mic/camera/leave controls) plus Wise-style "raise hand". Loaded lazily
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
  adaptiveStream: typeof window !== 'undefined' && window.documentPictureInPicture ? true : { pauseVideoInBackground: false },
  dynacast: true,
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

export default function LiveClassroomCall({ serverUrl, token, isHost, startCamera, canRaiseHand, floatingPanel, meeting, onDisconnected, onError }) {
  useSafeScreenShareAudio();
  const studentHand = canRaiseHand ?? !isHost;
  const cameraOn = Boolean(isHost) && startCamera !== false;
  return (
    <LiveKitRoom
      serverUrl={serverUrl}
      token={token}
      connect
      options={ROOM_OPTIONS}
      // Host comes in with mic on (camera too, except live classes: screen share only); students join muted
      // (the meeting screen starts them itself, so a missing camera doesn't stop the meeting)
      video={!meeting && cameraOn}
      audio={!meeting && Boolean(isHost)}
      data-lk-theme="default"
      className="tf-call"
      style={{ height: '100%', width: '100%', position: 'relative' }}
      onDisconnected={onDisconnected}
      onError={onError}
    >
      <HandProvider>
        {meeting ? <><MeetingBridge isHost={Boolean(isHost)} token={token} tools={meeting} startCamera={cameraOn} /><ModerationNotice /></> : <>
        <VideoConference />
        <RecordingBadge />
        <ParticipantsPanel isHost={Boolean(isHost)} token={token} />
        <ModerationNotice />
        {(isHost || studentHand) && <HandRaise isHost={Boolean(isHost)} canRaise={studentHand} />}
        <OwnScreenMarker />
        {/* Trainer (in meetings: everyone): chat, participants, raised hands and who is talking in a
            floating window that stays on top while sharing the screen */}
        {(isHost || (floatingPanel && canShareScreen())) && <PresenterPanelBridge label={floatingPanel ? 'Meeting' : 'Class'} buttonTop={isHost || studentHand ? 58 : 12} />}
        </>}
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

function PresenterPanelBridge({ label, buttonTop }) {
  const { queue, lowerOne, lowerAll } = useContext(HandContext);
  return <LivePresenterPanel hands={queue} onLowerHand={lowerOne} onLowerAll={lowerAll} label={label} buttonTop={buttonTop} />;
}

// Phones can't share their screen, so the floating window is of no use there
const canShareScreen = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);

// Sharing the whole screen (or this browser window) and showing that share here again
// repeats the picture inside itself endlessly. While this marker is present the CSS
// replaces the sharer's own copy with a note; everyone else still sees the screen.
// Another browser tab can't contain this page, so its preview stays.
function OwnScreenMarker() {
  const { localParticipant, isScreenShareEnabled } = useLocalParticipant();
  if (!isScreenShareEnabled) return null;
  const media = localParticipant?.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack;
  if (media?.getSettings?.().displaySurface === 'browser') return null;
  return <span className="tf-own-screen" hidden />;
}

function HandRaise({ isHost, canRaise }) {
  const { myHand, toggleMine, queue, lowerOne, lowerAll, pulse } = useContext(HandContext);
  const [open, setOpen] = useState(false);

  const box = { position: 'absolute', top: 12, left: 12, zIndex: 20, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 };
  const btn = (bg) => ({ background: bg, color: '#fff', border: 'none', borderRadius: 12, padding: '8px 14px', fontWeight: 700, fontSize: 13, cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,0,0,.35)' });

  if (!isHost) {
    if (!canRaise) return null;
    return (
      <div style={box}>
        <button type="button" onClick={toggleMine} style={btn(myHand ? '#f59e0b' : 'rgba(15,33,45,.85)')} title={myHand ? 'Lower your hand' : 'Raise your hand to ask a question'}>
          ✋ {myHand ? 'Lower hand' : 'Raise hand'}
        </button>
      </div>
    );
  }

  return (
    <div style={box}>
      <button type="button" onClick={() => setOpen((o) => !o)} style={{ ...btn(queue.length ? '#f59e0b' : 'rgba(15,33,45,.85)'), transform: pulse ? 'scale(1.08)' : 'none', transition: 'transform .2s' }}>
        ✋ {queue.length ? `${queue.length} hand${queue.length > 1 ? 's' : ''} raised` : 'No hands'}
      </button>
      {open && (
        <div style={{ background: 'rgba(7,21,28,.96)', color: '#fff', borderRadius: 14, padding: 10, minWidth: 220, maxHeight: 280, overflowY: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,.4)' }}>
          {queue.length === 0 ? <div style={{ fontSize: 12, opacity: 0.7 }}>No raised hands</div> : (
            <>
              {queue.map(([id, h], i) => (
                <div key={id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 4px', fontSize: 13 }}>
                  <span>{i + 1}. {h.name}</span>
                  <button type="button" onClick={() => lowerOne(id)} style={{ ...btn('#334155'), padding: '4px 10px', fontSize: 11 }}>Lower</button>
                </div>
              ))}
              <button type="button" onClick={lowerAll} style={{ ...btn('#e11d48'), width: '100%', marginTop: 6, padding: '6px 10px', fontSize: 12 }}>Lower all</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Red REC sign for everyone while the trainer is recording this class
function RecordingBadge() {
  const room = useRoomContext();
  const [rec, setRec] = useState(Boolean(room?.isRecording));
  useEffect(() => {
    if (!room) return undefined;
    const on = (v) => setRec(Boolean(v));
    setRec(Boolean(room.isRecording));
    room.on(RoomEvent.RecordingStatusChanged, on);
    return () => { room.off(RoomEvent.RecordingStatusChanged, on); };
  }, [room]);
  if (!rec) return null;
  return (
    <div style={{ position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)', zIndex: 30 }} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-600/90 text-white text-[11px] font-bold shadow-lg pointer-events-none">
      <span className="w-2 h-2 rounded-full bg-white animate-pulse" />REC
    </div>
  );
}

// ---------------------------------------------------------------------------
// Participants list — everyone sees who is in the room with their mic / camera
// state. The host (trainer / meeting host / interviewer) can also mute anyone's
// mic, stop anyone's camera, or mute everyone. The server does the muting
// (POST /live/moderate) after checking this person's LiveKit token is a host
// token. A host can only turn things OFF — the participant turns them back on.
// ---------------------------------------------------------------------------
const MOD_TOPIC = 'tf-mod';

const roleOf = (p) => { try { return JSON.parse(p?.metadata || '{}').role || ''; } catch (_) { return ''; } };
const nameOf = (p) => p?.name || p?.identity || 'Guest';

function ParticipantsPanel({ isHost, token }) {
  const room = useRoomContext();
  const participants = useParticipants();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const me = room?.localParticipant?.identity;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return [...participants]
      .filter((p) => !needle || nameOf(p).toLowerCase().includes(needle))
      .sort((a, b) =>
        Number(b.identity === me) - Number(a.identity === me)
        || Number(roleOf(b) === 'trainer') - Number(roleOf(a) === 'trainer')
        || Number(b.isSpeaking) - Number(a.isSpeaking)
        || nameOf(a).localeCompare(nameOf(b)));
  }, [participants, q, me]);

  const flash = (t) => { setMsg(t); setTimeout(() => setMsg(''), 3500); };

  const notify = (identity, what) => {
    try {
      const p = room?.localParticipant?.publishData(enc.encode(JSON.stringify({ type: 'muted', what })), {
        reliable: true, topic: MOD_TOPIC, ...(identity !== '*' ? { destinationIdentities: [identity] } : {})
      });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) { /* ignore */ }
  };

  const moderate = async (identity, what, label) => {
    const k = `${identity}:${what}`;
    setBusy(k);
    try {
      await moderateLiveParticipant({ token, identity, what });
      notify(identity, what);
      flash(label);
    } catch (e) {
      flash(e?.response?.data?.error || 'Could not do that. Please try again.');
    } finally { setBusy(''); }
  };

  const others = participants.filter((p) => p.identity !== me);
  const anyMicOn = others.some((p) => p.isMicrophoneEnabled);
  const anyCamOn = others.some((p) => p.isCameraEnabled);
  const iconBtn = (on, disabled) => ({
    width: 30, height: 30, borderRadius: 9, border: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    background: on ? 'rgba(20,184,166,.18)' : 'rgba(225,29,72,.16)', color: on ? '#5eead4' : '#fda4af',
    cursor: disabled ? 'default' : 'pointer', opacity: disabled && !on ? 0.75 : 1
  });

  return (
    <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 25, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
      <button type="button" onClick={() => setOpen((o) => !o)} title="Participants"
        style={{ background: open ? '#0d9488' : 'rgba(15,33,45,.85)', color: '#fff', border: 'none', borderRadius: 12, padding: '8px 14px', fontWeight: 700, fontSize: 13, cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,0,0,.35)', display: 'flex', alignItems: 'center', gap: 6 }}>
        <Users size={15} /> Participants ({participants.length})
      </button>
      {open && (
        <div style={{ width: 'min(330px, 92vw)', maxHeight: 'min(70vh, 520px)', display: 'flex', flexDirection: 'column', background: 'rgba(7,21,28,.97)', color: '#fff', borderRadius: 14, boxShadow: '0 10px 30px rgba(0,0,0,.45)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderBottom: '1px solid rgba(255,255,255,.08)' }}>
            <span style={{ fontWeight: 800, fontSize: 14 }}>In this room · {participants.length}</span>
            <button type="button" onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }} title="Close"><X size={16} /></button>
          </div>
          {isHost && others.length > 0 && (
            <div style={{ display: 'flex', gap: 6, padding: '8px 12px', borderBottom: '1px solid rgba(255,255,255,.08)' }}>
              <button type="button" disabled={!anyMicOn || Boolean(busy)} onClick={() => moderate('*', 'mic', 'Muted everyone')}
                style={{ flex: 1, background: anyMicOn ? '#e11d48' : '#334155', color: '#fff', border: 'none', borderRadius: 9, padding: '7px 8px', fontWeight: 700, fontSize: 12, cursor: anyMicOn ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                <MicOff size={13} /> Mute all
              </button>
              <button type="button" disabled={!anyCamOn || Boolean(busy)} onClick={() => moderate('*', 'camera', 'Stopped everyone\u2019s video')}
                style={{ flex: 1, background: anyCamOn ? '#475569' : '#334155', color: '#fff', border: 'none', borderRadius: 9, padding: '7px 8px', fontWeight: 700, fontSize: 12, cursor: anyCamOn ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                <VideoOff size={13} /> Stop all video
              </button>
            </div>
          )}
          {participants.length > 6 && (
            <div style={{ padding: '8px 12px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,.06)', borderRadius: 9, padding: '6px 9px' }}>
                <Search size={13} color="#94a3b8" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name"
                  style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: 12 }} />
              </div>
            </div>
          )}
          {msg && <div style={{ margin: '8px 12px 0', fontSize: 12, background: 'rgba(13,148,136,.2)', color: '#99f6e4', borderRadius: 8, padding: '6px 9px' }}>{msg}</div>}
          <div style={{ overflowY: 'auto', padding: '6px 6px 10px' }}>
            {list.length === 0 && <div style={{ fontSize: 12, opacity: 0.7, padding: 10 }}>No one matches “{q}”</div>}
            {list.map((p) => {
              const mine = p.identity === me;
              const host = roleOf(p) === 'trainer';
              const mic = p.isMicrophoneEnabled;
              const cam = p.isCameraEnabled;
              const canMod = isHost && !mine;
              return (
                <div key={p.identity} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 6px', borderRadius: 10, background: p.isSpeaking ? 'rgba(20,184,166,.10)' : 'transparent' }}>
                  <div style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13, background: host ? '#f59e0b' : '#0f766e', boxShadow: p.isSpeaking ? '0 0 0 2px #2dd4bf' : 'none' }}>
                    {nameOf(p).trim().charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {nameOf(p)}{mine && <span style={{ color: '#94a3b8', fontWeight: 500 }}> (You)</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: '#94a3b8' }}>
                      {host && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#fbbf24', fontWeight: 700 }}><Crown size={10} />Host</span>}
                      {p.isScreenShareEnabled && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#7dd3fc' }}><MonitorUp size={10} />Sharing screen</span>}
                    </div>
                  </div>
                  <button type="button" style={iconBtn(mic, !canMod || !mic)} disabled={!canMod || !mic || busy === `${p.identity}:mic`}
                    onClick={() => moderate(p.identity, 'mic', `Muted ${nameOf(p)}`)}
                    title={mic ? (canMod ? `Mute ${nameOf(p)}` : 'Mic on') : (canMod ? 'Mic off — only they can turn it back on' : 'Mic off')}>
                    {mic ? <Mic size={15} /> : <MicOff size={15} />}
                  </button>
                  <button type="button" style={iconBtn(cam, !canMod || !cam)} disabled={!canMod || !cam || busy === `${p.identity}:camera`}
                    onClick={() => moderate(p.identity, 'camera', `Stopped ${nameOf(p)}\u2019s video`)}
                    title={cam ? (canMod ? `Stop ${nameOf(p)}\u2019s video` : 'Camera on') : (canMod ? 'Camera off — only they can turn it back on' : 'Camera off')}>
                    {cam ? <Video size={15} /> : <VideoOff size={15} />}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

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
