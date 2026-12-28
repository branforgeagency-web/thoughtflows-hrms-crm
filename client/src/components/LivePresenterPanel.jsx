import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useChat, useLocalParticipant, useParticipants, useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import VideoTile from './meeting/VideoTile';
import { hasVideo } from './meeting/meetingUtils';
import { MessageSquare, PenLine, Users, Mic, MicOff, Video, VideoOff, MonitorOff, Send, X, PictureInPicture2, Crown, MonitorUp, ChevronUp, ChevronDown } from 'lucide-react';

// ---------------------------------------------------------------------------
// Floating presenter panel (class trainer / host; in meetings anyone who shares).
//
// When the trainer shares their screen they usually switch to the PPT / code
// editor / other window, so the class tab (with chat, participants and the
// "who is talking" highlight) is hidden behind it. This panel pops those
// things out into a small always-on-top window (Chrome / Edge "Document
// Picture-in-Picture") that floats over every other app while sharing:
//   • Video         – everyone whose camera is on
//   • Talking now   – who is speaking, live
//   • Raised hands  – queue, with Lower / Lower all
//   • Chat          – full chat of the class, can reply from the panel
//   • People        – everyone in the room with mic / screen status
//   • My mic on/off and Stop sharing
// Browsers without Document PiP (Firefox, Safari) get a normal popup window
// instead, which the trainer can keep on a second monitor or at the side.
//
// The window is opened automatically when sharing starts if the browser
// allows it; otherwise a prompt asks the trainer to click once to open it.
// The chat history is kept from the moment the trainer joins (this component
// is always mounted), so the panel shows earlier messages too.
// ---------------------------------------------------------------------------

const hasDocPip = () => typeof window !== 'undefined' && Boolean(window.documentPictureInPicture?.requestWindow);
const roleOf = (p) => { try { return JSON.parse(p?.metadata || '{}').role || ''; } catch (_) { return ''; } };
const nameOf = (p) => p?.name || p?.identity || 'Guest';
const timeOf = (ts) => { try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };

// Copy the page's CSS into the floating window so fonts / resets match
function copyStyles(fromDoc, toDoc) {
  [...fromDoc.styleSheets].forEach((ss) => {
    try {
      const css = [...ss.cssRules].map((r) => r.cssText).join('\n');
      const el = toDoc.createElement('style');
      el.textContent = css;
      toDoc.head.appendChild(el);
    } catch (_) {
      if (ss.href) {
        const link = toDoc.createElement('link');
        link.rel = 'stylesheet';
        link.href = ss.href;
        toDoc.head.appendChild(link);
      }
    }
  });
}

// `chat` (meetings): the meeting's own chat, which also holds private messages. hideButton: opened
// from the meeting toolbar through the ref instead of the button in the corner. onPen: write on the
// shared screen. quiet: a whiteboard is shown, so the window doesn't open by itself.
function LivePresenterPanel({ hands = [], onLowerHand, onLowerAll, label = 'Class', buttonTop = 58, chat = null, chatBlocked = false, hideButton = false, onPen, quiet = false, waiting = null, onAdmitAll }, ref) {
  const { localParticipant, isScreenShareEnabled, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const participants = useParticipants();
  const roomChat = useChat();
  const chatMessages = chat?.messages || roomChat.chatMessages;
  const send = chat?.send || roomChat.send;
  const isSending = chat ? chat.isSending : roomChat.isSending;

  const [win, setWin] = useState(null);        // the floating window
  const [mount, setMount] = useState(null);    // element inside it we portal into
  const [prompt, setPrompt] = useState(false); // "open floating panel?" card in the class tab
  const winRef = useRef(null);
  const wasSharing = useRef(false);
  const openedForShare = useRef(false); // opened by itself: closes when the share stops
  // The call is still running but not on screen (meeting "Minimize", or the trainer
  // moved to another section like LMS). Then show an in-page mini panel instead.
  const anchorRef = useRef(null);
  const [callHidden, setCallHidden] = useState(false);
  const [miniOpen, setMiniOpen] = useState(false);
  useEffect(() => {
    const check = () => {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const off = r.right < 0 || r.bottom < 0 || r.left > window.innerWidth || r.top > window.innerHeight;
      // Something else is full screen (LMS slides, a PDF…): the call isn't visible then
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      const otherFullscreen = Boolean(fs && !fs.contains(el));
      const hidden = otherFullscreen || Boolean(el.closest('[aria-hidden="true"]')) || el.offsetParent === null || off;
      setCallHidden((h) => (h === hidden ? h : hidden));
    };
    check();
    const t = setInterval(check, 700);
    document.addEventListener('fullscreenchange', check);
    document.addEventListener('webkitfullscreenchange', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('fullscreenchange', check);
      document.removeEventListener('webkitfullscreenchange', check);
    };
  }, []);
  // In full screen the browser shows only the full-screen element, so the mini panel
  // must live inside it (not on <body>) to stay visible.
  const [fsHost, setFsHost] = useState(null);
  useEffect(() => {
    const onFs = () => {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      const canHold = fs && !/^(IFRAME|VIDEO|IMG|CANVAS|EMBED|OBJECT)$/.test(fs.tagName);
      setFsHost(canHold ? fs : null);
    };
    onFs();
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
    };
  }, []);
  // New chat while the mini panel is collapsed → count it
  const [miniSeen, setMiniSeen] = useState(0);
  useEffect(() => { if (miniOpen) setMiniSeen(chatMessages.length); }, [miniOpen, chatMessages.length]);
  const miniUnread = Math.max(0, chatMessages.length - miniSeen);

  const closePanel = useCallback(() => {
    const w = winRef.current;
    winRef.current = null;
    setWin(null);
    setMount(null);
    try { if (w && !w.closed) w.close(); } catch (_) { /* ignore */ }
  }, []);

  // Must be called straight from a click (browsers only open these windows
  // after a user gesture). `auto` = tried without a click: fails quietly.
  // `auto` = no click of our own: only the Document PiP window is tried (a popup
  // would be blocked); `fromShare` = right after the screen-share picker, where
  // Chrome 139+ counts the "Share" click as a user action.
  const openPanel = useCallback(async (auto = false, fromShare = false) => {
    const existing = winRef.current;
    if (existing && !existing.closed) { try { existing.focus(); } catch (_) { /* ignore */ } return true; }
    let w = null;
    try {
      if (hasDocPip()) {
        w = await window.documentPictureInPicture.requestWindow({ width: 360, height: 580, preferInitialWindowPlacement: true });
      } else if (!auto || fromShare) {
        w = window.open('', 'tf-live-presenter-panel', 'width=380,height=620,left=40,top=80');
      }
    } catch (_) { w = null; }
    if (!w) return false;

    const d = w.document;
    d.title = `${label} – chat & participants`;
    d.body.innerHTML = '';
    copyStyles(document, d);
    Object.assign(d.body.style, { margin: '0', background: '#07151c', color: '#fff', fontFamily: 'Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif', height: '100vh', overflow: 'hidden' });
    const root = d.createElement('div');
    root.style.height = '100%';
    d.body.appendChild(root);

    const onGone = () => {
      if (winRef.current !== w) return;
      winRef.current = null;
      setWin(null);
      setMount(null);
    };
    w.addEventListener('pagehide', onGone);
    w.addEventListener('beforeunload', onGone);

    winRef.current = w;
    setWin(w);
    setMount(root);
    setPrompt(false);
    return true;
  }, [label]);

  // The moment the trainer clicks "Share" in the browser's screen
  // picker, open the floating panel. The browser only allows opening it right
  // after a click, so we hook the screen-share request itself instead of waiting
  // for the shared screen to reach the call (that can be too late).
  const autoTried = useRef(false);
  useEffect(() => {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!md?.getDisplayMedia) return undefined;
    const original = md.getDisplayMedia;
    const wrapped = function wrappedGetDisplayMedia(...args) {
      return original.apply(this, args).then((stream) => {
        if (!winRef.current) {
          autoTried.current = true;
          openPanel(true, true).then((ok) => { openedForShare.current = ok; if (!ok) setPrompt(true); });
        }
        return stream;
      });
    };
    md.getDisplayMedia = wrapped;
    return () => { if (md.getDisplayMedia === wrapped) md.getDisplayMedia = original; };
  }, [openPanel]);

  // Screen share started → try to open the panel; if the browser blocks it,
  // ask the trainer to click once. Share stopped → hide the prompt.
  useEffect(() => {
    if (quiet && !wasSharing.current) return;
    if (isScreenShareEnabled && !wasSharing.current) {
      wasSharing.current = true;
      if (!winRef.current && !autoTried.current) {
        openPanel(true).then((ok) => { openedForShare.current = ok; if (!ok) setPrompt(true); });
      }
      autoTried.current = false;
    } else if (!isScreenShareEnabled && wasSharing.current) {
      wasSharing.current = false;
      setPrompt(false);
      if (openedForShare.current) { openedForShare.current = false; closePanel(); }
    }
  }, [isScreenShareEnabled, quiet, openPanel, closePanel]);
  useImperativeHandle(ref, () => ({ open: () => openPanel(false) }), [openPanel]);

  // Leaving the class closes the floating window
  useEffect(() => () => { try { if (winRef.current && !winRef.current.closed) winRef.current.close(); } catch (_) { /* ignore */ } }, []);

  const toggleMic = () => { localParticipant?.setMicrophoneEnabled(!isMicrophoneEnabled).catch?.(() => {}); };
  const toggleCam = () => { localParticipant?.setCameraEnabled(!isCameraEnabled).catch?.(() => {}); };
  const stopShare = () => { localParticipant?.setScreenShareEnabled(false).catch?.(() => {}); };

  const btn = (bg) => ({ background: bg, color: '#fff', border: 'none', borderRadius: 12, padding: '8px 14px', fontWeight: 700, fontSize: 13, cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,0,0,.35)', display: 'inline-flex', alignItems: 'center', gap: 6 });

  const speakingNow = participants.filter((p) => p.isSpeaking);
  const showMini = callHidden && !win;

  return (
    <>
      <span ref={anchorRef} style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1, pointerEvents: 'none' }} />

      {/* Mini panel on top of whatever section the trainer is in */}
      {showMini && typeof document !== 'undefined' && createPortal(
        <div style={{ position: 'fixed', left: 16, bottom: 16, zIndex: 2147483000, width: miniOpen ? 'min(360px, 92vw)' : 'auto', maxWidth: '92vw', fontFamily: 'Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif', boxShadow: '0 12px 36px rgba(0,0,0,.45)', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(45,212,191,.45)', background: '#07151c', color: '#fff' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: '#0c1921' }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: '#f43f5e', flexShrink: 0 }} />
            <div style={{ minWidth: 0, flex: 1, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: miniOpen ? 'none' : 260 }}>
              {speakingNow.length ? <>🔊 {speakingNow.map((p) => (p.identity === localParticipant?.identity ? 'You' : nameOf(p))).join(', ')}</> : <span style={{ color: '#94a3b8', fontWeight: 600 }}>No one is speaking</span>}
            </div>
            {hands.length > 0 && <span style={{ background: '#f59e0b', borderRadius: 99, padding: '2px 8px', fontSize: 11, fontWeight: 800 }}>✋ {hands.length}</span>}
            {!miniOpen && miniUnread > 0 && <span style={{ background: '#e11d48', borderRadius: 99, padding: '2px 8px', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}><MessageSquare size={11} />{miniUnread}</span>}
            <span style={{ fontSize: 11, color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 3 }}><Users size={12} />{participants.length}</span>
            {onPen && <button type="button" onClick={onPen} title="Write on the slide everyone sees" style={{ background: '#0d9488', border: 'none', color: '#fff', borderRadius: 8, padding: '5px 8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700 }}><PenLine size={14} />Pen</button>}
            <button type="button" onClick={() => openPanel(false)} title="Open as a window that stays on top of other apps" style={{ background: 'rgba(255,255,255,.08)', border: 'none', color: '#fff', borderRadius: 8, padding: 5, cursor: 'pointer', display: 'inline-flex' }}><PictureInPicture2 size={14} /></button>
            <button type="button" onClick={() => setMiniOpen((o) => !o)} title={miniOpen ? 'Collapse' : 'Show chat & people'} style={{ background: '#0d9488', border: 'none', color: '#fff', borderRadius: 8, padding: '5px 8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700 }}>
              {miniOpen ? <ChevronDown size={14} /> : <><ChevronUp size={14} />Chat &amp; people</>}
            </button>
          </div>
          {miniOpen && (
            <div style={{ height: 'min(460px, 70vh)' }}>
              <FloatingContent
                participants={participants}
                me={localParticipant?.identity}
                chatMessages={chatMessages}
                send={send}
                isSending={isSending} chatBlocked={chatBlocked} camOn={isCameraEnabled} onToggleCam={toggleCam}
                hands={hands}
                onLowerHand={onLowerHand}
                onLowerAll={onLowerAll}
                micOn={isMicrophoneEnabled}
                sharing={isScreenShareEnabled}
                onToggleMic={toggleMic}
                onStopShare={stopShare}
                onPen={onPen} waiting={waiting} onAdmitAll={onAdmitAll}
                onClose={() => setMiniOpen(false)}
              />
            </div>
          )}
        </div>,
        fsHost || document.body
      )}

      {/* Pop-out button in the class tab (under the hands button) */}
      {!hideButton && <div style={{ position: 'absolute', top: buttonTop, left: 12, zIndex: 19 }}>
        <button type="button" onClick={() => (win ? closePanel() : openPanel(false))} style={btn(win ? '#0d9488' : 'rgba(15,33,45,.85)')}
          title={win ? 'Close the floating chat & participants window' : 'Open chat, participants and who is talking in a small window that stays on top while you share your screen'}>
          <PictureInPicture2 size={15} /> {win ? 'Close floating panel' : 'Pop-out video & chat'}
        </button>
      </div>}

      {/* Asked once when screen share starts and the window could not open by itself */}
      {prompt && !win && (
        <div style={{ position: 'absolute', top: 48, left: '50%', transform: 'translateX(-50%)', zIndex: 45, width: 'min(420px, 92vw)', background: 'rgba(7,21,28,.97)', color: '#fff', borderRadius: 14, padding: 14, boxShadow: '0 10px 30px rgba(0,0,0,.5)', border: '1px solid rgba(45,212,191,.35)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14 }}><MonitorUp size={16} color="#2dd4bf" /> You are sharing your screen</div>
          <div style={{ fontSize: 12.5, color: '#cbd5e1', marginTop: 6, lineHeight: 1.45 }}>
            Open a small floating window with everyone's <b>video</b>, <b>chat</b>, <b>participants</b>, <b>raised hands</b> and <b>who is talking</b>. It stays on top of your slides / other apps, so you don't need to come back to this tab.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button type="button" onClick={() => openPanel(false)} style={{ ...btn('#0d9488'), flex: 1, justifyContent: 'center' }}><PictureInPicture2 size={15} /> Open floating panel</button>
            <button type="button" onClick={() => setPrompt(false)} style={{ ...btn('#334155'), boxShadow: 'none' }}>Not now</button>
          </div>
        </div>
      )}

      {win && mount && createPortal(
        <FloatingContent
          participants={participants}
          me={localParticipant?.identity}
          chatMessages={chatMessages}
          send={send}
          isSending={isSending} chatBlocked={chatBlocked} camOn={isCameraEnabled} onToggleCam={toggleCam}
          hands={hands}
          onLowerHand={onLowerHand}
          onLowerAll={onLowerAll}
          micOn={isMicrophoneEnabled}
          sharing={isScreenShareEnabled}
          onToggleMic={toggleMic}
          onStopShare={stopShare}
          onPen={onPen} waiting={waiting} onAdmitAll={onAdmitAll}
          onClose={closePanel}
        />,
        mount
      )}
    </>
  );
}

export default forwardRef(LivePresenterPanel);

// Cameras that are on. While someone has no camera, their name shows under "Talking now".
function PeopleVideos({ tiles, me }) {
  const on = tiles.filter(hasVideo).sort((a, b) => Number(a.participant.identity === me) - Number(b.participant.identity === me));
  if (!on.length) return <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', fontSize: 13, color: '#94a3b8' }}>No one has their video on. It shows here as soon as someone starts it.</div>;
  return (
    <div data-floating-videos style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 8, display: 'grid', gap: 8, alignContent: 'start', gridAutoRows: 'max-content', gridTemplateColumns: on.length > 3 ? '1fr 1fr' : '1fr' }}>
      {on.map((t) => <VideoTile key={t.participant.identity} tile={t} isMe={t.participant.identity === me} small style={{ width: '100%', aspectRatio: '16 / 9' }} />)}
    </div>
  );
}

function FloatingContent({ participants, me, chatMessages, send, isSending, chatBlocked, hands, onLowerHand, onLowerAll, micOn, camOn, sharing, onToggleMic, onToggleCam, onStopShare, onPen, waiting, onAdmitAll, onClose }) {
  const tiles = useTracks([Track.Source.Camera], { onlySubscribed: false });
  const videos = tiles.filter(hasVideo).length;
  // Opens on the videos when anyone has one on; after that the person's own choice stays
  const [picked, setTab] = useState('');
  const tab = picked || (videos ? 'video' : 'chat');
  const [text, setText] = useState('');
  const [seen, setSeen] = useState(chatMessages.length);
  const listRef = useRef(null);

  const speaking = participants.filter((p) => p.isSpeaking);
  const people = useMemo(() => [...participants].sort((a, b) =>
    Number(b.isSpeaking) - Number(a.isSpeaking)
    || Number(b.identity === me) - Number(a.identity === me)
    || Number(roleOf(b) === 'trainer') - Number(roleOf(a) === 'trainer')
    || Number(b.isMicrophoneEnabled) - Number(a.isMicrophoneEnabled)
    || nameOf(a).localeCompare(nameOf(b))), [participants, me]);

  // Unread count on the Chat tab while looking at People
  useEffect(() => { if (tab === 'chat') setSeen(chatMessages.length); }, [tab, chatMessages.length]);
  const unread = Math.max(0, chatMessages.length - seen);

  // Keep chat scrolled to the newest message
  useEffect(() => {
    const el = listRef.current;
    if (el && tab === 'chat') el.scrollTop = el.scrollHeight;
  }, [chatMessages.length, tab]);

  const submit = async (e) => {
    e?.preventDefault?.();
    const t = text.trim();
    if (!t) return;
    setText('');
    try { await send(t); } catch (_) { setText(t); }
  };

  const tabBtn = (id, label, icon, badge) => (
    <button type="button" onClick={() => setTab(id)}
      style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px 6px', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, color: tab === id ? '#fff' : '#94a3b8', background: tab === id ? 'rgba(13,148,136,.25)' : 'transparent', borderBottom: tab === id ? '2px solid #2dd4bf' : '2px solid transparent' }}>
      {icon}{label}
      {badge > 0 && <span style={{ background: '#e11d48', color: '#fff', borderRadius: 999, fontSize: 10.5, padding: '1px 6px', fontWeight: 800 }}>{badge}</span>}
    </button>
  );
  const ctl = (bg) => ({ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, background: bg, color: '#fff', border: 'none', borderRadius: 10, padding: '8px 6px', fontWeight: 700, fontSize: 12, cursor: 'pointer' });

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: '#07151c', color: '#fff', fontSize: 13 }}>
      {/* Talking now */}
      <div style={{ padding: '10px 12px', borderBottom: '1px solid rgba(255,255,255,.08)', background: 'rgba(15,33,45,.9)' }}>
        <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.06em', color: '#5eead4', textTransform: 'uppercase', marginBottom: 6 }}>Talking now</div>
        {speaking.length === 0 ? (
          <div style={{ fontSize: 12, color: '#64748b' }}>No one is speaking</div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {speaking.map((p) => (
              <span key={p.identity} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(20,184,166,.18)', border: '1px solid rgba(45,212,191,.5)', borderRadius: 999, padding: '3px 10px', fontSize: 12.5, fontWeight: 700 }}>
                <SpeakingBars />{nameOf(p)}{p.identity === me ? ' (You)' : ''}
              </span>
            ))}
          </div>
        )}
      </div>

      {waiting?.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 12px', background: '#fff', color: '#0f172a', fontWeight: 700, fontSize: 12.5 }}>
          <span style={{ minWidth: 0 }}>{waiting.map((p) => p.name).join(', ')} waiting to come in</span>
          <button type="button" onClick={onAdmitAll} style={{ background: '#0b5cff', color: '#fff', border: 'none', borderRadius: 8, padding: '6px 10px', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}>Let in</button>
        </div>
      )}

      {/* Raised hands */}
      {hands.length > 0 && (
        <div style={{ padding: '8px 12px', borderBottom: '1px solid rgba(255,255,255,.08)', background: 'rgba(245,158,11,.10)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <span style={{ fontWeight: 800, fontSize: 12.5, color: '#fbbf24' }}>✋ {hands.length} hand{hands.length > 1 ? 's' : ''} raised</span>
            {onLowerAll && <button type="button" onClick={onLowerAll} style={{ background: '#e11d48', color: '#fff', border: 'none', borderRadius: 8, padding: '3px 9px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Lower all</button>}
          </div>
          <div style={{ maxHeight: 92, overflowY: 'auto' }}>
            {hands.map(([id, h], i) => (
              <div key={id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '3px 0', fontSize: 12.5 }}>
                <span>{i + 1}. {h.name}</span>
                {onLowerHand && <button type="button" onClick={() => onLowerHand(id)} style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: 7, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}>Lower</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid rgba(255,255,255,.08)' }}>
        {tabBtn('video', `Video (${videos})`, <Video size={14} />, 0)}
        {tabBtn('chat', 'Chat', <MessageSquare size={14} />, tab === 'chat' ? 0 : unread)}
        {tabBtn('people', `People (${participants.length})`, <Users size={14} />, 0)}
      </div>

      {tab === 'video' && <PeopleVideos tiles={tiles} me={me} />}

      {/* Chat */}
      {tab === 'chat' && (
        <>
          <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '8px 12px' }}>
            {chatMessages.length === 0 && <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 24 }}>No messages yet</div>}
            {chatMessages.map((m, i) => {
              const mine = m.from?.identity === me;
              return (
                <div key={`${m.id || i}-${m.timestamp}`} style={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start', margin: '6px 0' }}>
                  <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 2 }}>{mine ? 'You' : nameOf(m.from)}{m.private ? ` (${m.private}, private)` : ''} · {timeOf(m.timestamp)}</div>
                  <div style={{ maxWidth: '88%', background: mine ? '#0d9488' : 'rgba(255,255,255,.08)', borderRadius: 10, padding: '6px 10px', fontSize: 13, lineHeight: 1.4, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.message}</div>
                </div>
              );
            })}
          </div>
          {chatBlocked ? <div style={{ padding: 12, textAlign: 'center', fontSize: 12, color: '#94a3b8' }}>The host has turned off chat.</div> : <form onSubmit={submit} style={{ display: 'flex', gap: 6, padding: '8px 10px', borderTop: '1px solid rgba(255,255,255,.08)' }}>
            <input value={text} onFocus={() => setTab('chat')} onChange={(e) => setText(e.target.value)} placeholder="Message everyone…"
              style={{ flex: 1, background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.12)', borderRadius: 10, padding: '8px 10px', color: '#fff', fontSize: 13, outline: 'none' }} />
            <button type="submit" disabled={!text.trim() || isSending} title="Send"
              style={{ background: text.trim() ? '#0d9488' : '#334155', color: '#fff', border: 'none', borderRadius: 10, padding: '0 12px', cursor: text.trim() ? 'pointer' : 'default', display: 'flex', alignItems: 'center' }}>
              <Send size={15} />
            </button>
          </form>}
        </>
      )}

      {/* People */}
      {tab === 'people' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: '6px 8px' }}>
          {people.map((p) => {
            const host = roleOf(p) === 'trainer';
            return (
              <div key={p.identity} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '6px 6px', borderRadius: 10, background: p.isSpeaking ? 'rgba(20,184,166,.12)' : 'transparent' }}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 12, background: host ? '#f59e0b' : '#0f766e', boxShadow: p.isSpeaking ? '0 0 0 2px #2dd4bf' : 'none' }}>
                  {nameOf(p).trim().charAt(0).toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {nameOf(p)}{p.identity === me && <span style={{ color: '#94a3b8', fontWeight: 500 }}> (You)</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: '#94a3b8' }}>
                    {host && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#fbbf24', fontWeight: 700 }}><Crown size={10} />Host</span>}
                    {p.isSpeaking && <span style={{ color: '#5eead4', fontWeight: 700 }}>Speaking</span>}
                    {p.isScreenShareEnabled && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#7dd3fc' }}><MonitorUp size={10} />Sharing</span>}
                  </div>
                </div>
                <span title={p.isMicrophoneEnabled ? 'Mic on' : 'Mic off'} style={{ color: p.isMicrophoneEnabled ? '#5eead4' : '#fda4af', display: 'inline-flex' }}>
                  {p.isMicrophoneEnabled ? <Mic size={15} /> : <MicOff size={15} />}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* My controls */}
      <div style={{ display: 'flex', gap: 6, padding: '8px 10px', borderTop: '1px solid rgba(255,255,255,.08)', background: 'rgba(15,33,45,.9)' }}>
        <button type="button" onClick={onToggleMic} style={ctl(micOn ? '#334155' : '#e11d48')} title={micOn ? 'Mute my mic' : 'Unmute my mic'}>
          {micOn ? <Mic size={14} /> : <MicOff size={14} />} {micOn ? 'Mute' : 'Unmute'}
        </button>
        <button type="button" onClick={onToggleCam} style={ctl(camOn ? '#334155' : '#e11d48')} title={camOn ? 'Stop my video' : 'Start my video'}>
          {camOn ? <Video size={14} /> : <VideoOff size={14} />} Video
        </button>
        {onPen && (
          <button type="button" onClick={onPen} style={ctl('#0d9488')} title="Write on the slide everyone sees">
            <PenLine size={14} /> Pen
          </button>
        )}
        {sharing && (
          <button type="button" onClick={onStopShare} style={ctl('#b45309')} title="Stop sharing my screen">
            <MonitorOff size={14} /> Stop share
          </button>
        )}
        <button type="button" onClick={onClose} style={{ ...ctl('#1e293b'), flex: '0 0 auto', padding: '8px 10px' }} title="Close this window">
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

// Small animated "sound" bars shown next to whoever is talking
function SpeakingBars() {
  const bar = (delay) => ({ width: 3, borderRadius: 2, background: '#2dd4bf', animation: `tfTalk .9s ${delay}s ease-in-out infinite` });
  return (
    <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: 12 }}>
      <style>{'@keyframes tfTalk{0%,100%{height:3px}50%{height:12px}}'}</style>
      <span style={bar(0)} /><span style={bar(0.15)} /><span style={bar(0.3)} />
    </span>
  );
}
