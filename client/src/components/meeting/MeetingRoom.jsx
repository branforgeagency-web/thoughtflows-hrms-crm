import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RoomAudioRenderer, StartAudio, useConnectionState, useIsRecording, useLocalParticipant, useMediaDeviceSelect, useParticipants, useRoomContext, useRoomInfo, useTracks } from '@livekit/components-react';
import { ConnectionState, RoomEvent, Track } from 'livekit-client';
import { BarChart3, Captions as CaptionsIcon, Check, ClipboardList, ChevronLeft, ChevronRight, ChevronUp, Crown, EyeOff, Grid3x3, Lock, LogOut, Maximize2, MessageSquare, Mic, MicOff, Minimize2, MonitorOff, MonitorUp, MoreHorizontal, PenLine, PictureInPicture2, ShieldCheck, Smile, UserPlus, Users, UsersRound, Wrench, UserSquare2, Video, VideoOff } from 'lucide-react';
import useRoomTools from './useRoomTools';
import useRoomFiles from './roomFiles';
import useCameraBackground from './cameraBackground';
import { CAPTION_LANGUAGES, Captions, GroupBar, GroupsPanel, PollCard, PollsPanel, ReportPanel, WaitingList, canCaption, useCaptions } from './RoomPanels';
import { moderateLiveParticipant, liveRoom, setMeetingHost, setMeetingRoom } from '../../services/api';
import LivePresenterPanel from '../LivePresenterPanel';
import VideoTile from './VideoTile';
import SharedScreen from './SharedScreen';
import { PenBoard, useScreenPen } from './ScreenPen';
import { rememberMedia } from './resumeMeeting';
import { ChatPanel, PeoplePanel } from './MeetingSidePanel';
import { SHARE_PUBLISH, fitGrid, hasVideo, isClassHost, isStaff, nameOf, parseJson, sendData, useData, useMeetingChat, useSize } from './meetingUtils';

// ---------------------------------------------------------------------------
// Meeting screen (Meetings on every dashboard, the /join/meet link, and live classes, demos and
// mock interviews, where tools.meeting is empty).
//   • Gallery and speaker view, pin, spotlight, full screen
//   • While a screen is shared: the screen is large and people with their video on are
//     beside it. The person sharing sees everyone here, and in the small window that
//     stays on top of other apps (LivePresenterPanel).
//   • One toolbar: mic, video, participants, chat, share, reactions, view, host controls
// The lock, the rules (who may share, chat…), hosts and spotlight come from the room's
// metadata, written only by the server (POST /meetings/:id/room and /hosts).
// ---------------------------------------------------------------------------
const REACT = 'tf-react';
const ASK = 'tf-ask';
const EMOJI = ['👍', '👏', '❤️', '😂', '😮', '🎉', '🙏', '✅'];
const RULES = [['mic', 'Unmute themselves'], ['video', 'Start video'], ['share', 'Share screen'], ['chat', 'Chat']];
const BACKGROUNDS = [['', 'No background'], ['blur', 'Blur'], ['colours', 'Academy colours']];
const NO_TOOLS = {};
const canShare = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const errText = (e) => e?.response?.data?.error || 'Could not do that. Please try again.';

export default function MeetingRoom({ isHost, token, hand, canRaise = true, tools: givenTools, groups, startCamera = false }) {
  const isClass = !givenTools;
  const tools = givenTools || NO_TOOLS;
  const word = isClass ? 'class' : 'meeting';
  const room = useRoomContext();
  const state = useConnectionState();
  const recording = useIsRecording();
  const participants = useParticipants();
  const { localParticipant, isMicrophoneEnabled: micOn, isCameraEnabled: camOn, isScreenShareEnabled: sharing } = useLocalParticipant();
  const cameras = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const shares = useTracks([Track.Source.ScreenShare], { onlySubscribed: false }).filter((t) => !t.participant.isLocal && !t.publication?.isMuted);
  const { metadata } = useRoomInfo();
  const info = useMemo(() => parseJson(metadata), [metadata]);
  const hosts = useMemo(() => info.hosts || (isClass ? [...participants.map((p) => p.identity).filter(isClassHost), ...(info.coHosts || [])] : []), [info, isClass, participants]);
  const me = localParticipant?.identity;
  const meetingId = tools.meeting?._id;
  const iAmHost = Boolean(isHost) || hosts.includes(me);
  const may = (k) => iAmHost || info.allow?.[k] !== false;

  const [view, setView] = useState('gallery'); // gallery | speaker
  const [panel, setPanel] = useState(''); // '' | people | chat
  const [menu, setMenu] = useState(''); // which menu is open
  const [pinned, setPinned] = useState('');
  const [stripPick, setStrip] = useState(''); // beside a shared screen: video (video on) | all | none
  const [hideMe, setHideMe] = useState(false);
  const [page, setPage] = useState(0);
  const [shareFrom, setShareFrom] = useState('');
  const [full, setFull] = useState(false);
  const [notes, setNotes] = useState([]); // short messages at the top
  const [asked, setAsked] = useState(''); // host asked me to: mic | video
  const [reactions, setReactions] = useState({});
  const [to, setTo] = useState('');
  const [speaker, setSpeaker] = useState('');
  const presenter = useRef(null);
  const slideView = useRef(null);
  const [rootRef, { w: rootW }] = useSize();
  const rootEl = useRef(null);
  const phone = rootW > 0 && rootW < 760;
  const strip = stripPick || (isClass && phone ? 'none' : 'video'); // on a phone the slide gets the space

  const say = useCallback((text) => {
    const id = Math.random();
    setNotes((l) => [...l.slice(-2), { id, text }]);
    setTimeout(() => setNotes((l) => l.filter((n) => n.id !== id)), 4000);
  }, []);

  // ---- entering / leaving
  const raiseHand = () => { if (!hand.myHand) count('hands'); hand.toggleMine(); };
  const { onConnected } = tools;
  useEffect(() => { onConnected?.(true); return () => onConnected?.(false); }, [onConnected]);
  const connected = state === ConnectionState.Connected;
  const here = groups?.current || null; // the group (breakout room) I am in
  const kit = useRoomTools({ token, connected, isHost: iAmHost, inGroup: Boolean(here), say, onSay: (m) => { setBoardNote({ text: m.text, from: m.from }); } });
  const { state: live, act, count } = kit;
  const [boardNote, setBoardNote] = useState(null); // message from the trainer to all groups
  const maySendFiles = (id) => hosts.includes(id) || (isClass ? info.allow?.files === true : info.allow?.chat !== false);
  const roomFiles = useRoomFiles({ maySend: maySendFiles, say });
  const captions = useCaptions({ micOn, say });
  const camera = useCameraBackground({ localParticipant, camOn, say });
  // Groups opened, moved or closed by the trainer: go there / come back
  const myGroup = live?.groups?.mine?.n || 0;
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!connected || !live || !groups || iAmHost) return undefined;
    if (myGroup === (here?.n || 0)) return undefined;
    if (!myGroup) { groups.main(); return undefined; }
    let again;
    groups.join(myGroup).catch(() => { again = setTimeout(() => setTries((x) => x + 1), 5000); });
    return () => clearTimeout(again);
  }, [connected, live, myGroup, here?.n, iAmHost, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (here && live && !live.groups && iAmHost) groups.main(); }, [here, live, iAmHost]); // eslint-disable-line react-hooks/exhaustive-deps
  const visit = (n) => {
    if (sharing && !window.confirm('Your screen share stops while you visit a group. Continue?')) return;
    groups.join(n).catch((e) => say(errText(e)));
  };
  const entered = useRef(false);
  useEffect(() => {
    if (!connected || entered.current) return;
    entered.current = true;
    // The host comes in with mic and camera on. No camera on this computer? The meeting still opens.
    // Back after a page refresh: mic and camera as they were (a browser never restarts a screen share itself).
    const back = tools.startWith;
    if (back?.sharing) say('Refreshing stopped your screen share. Click Share to start it again.');
    if (back ? back.mic && may('mic') : isHost) localParticipant.setMicrophoneEnabled(true).catch(() => say('Your microphone could not be started. Check the browser\'s permission.'));
    if (back ? back.cam && may('video') : isHost && startCamera) localParticipant.setCameraEnabled(true).catch(() => say('Your camera could not be started. Check the browser\'s permission.'));
  }, [connected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (connected) rememberMedia({ mic: micOn, cam: camOn, sharing }); }, [connected, micOn, camOn, sharing]);
  useEffect(() => {
    if (!room || isClass) return undefined; // a whole batch joining would cover the slide with messages
    const joined = (p) => say(`${nameOf(p)} joined`);
    const left = (p) => { say(`${nameOf(p)} left`); setPinned((x) => (x === p.identity ? '' : x)); };
    room.on(RoomEvent.ParticipantConnected, joined).on(RoomEvent.ParticipantDisconnected, left);
    return () => { room.off(RoomEvent.ParticipantConnected, joined).off(RoomEvent.ParticipantDisconnected, left); };
  }, [room, say, isClass]);

  // The last person who talked stays large until someone else talks
  useEffect(() => {
    if (!room) return undefined;
    const on = (list) => { const p = list.find((x) => !x.isLocal); if (p) setSpeaker(p.identity); };
    room.on(RoomEvent.ActiveSpeakersChanged, on);
    return () => { room.off(RoomEvent.ActiveSpeakersChanged, on); };
  }, [room]);

  // ---- chat, reactions, requests from the host
  const textChat = useMeetingChat();
  const chat = useMemo(() => ({
    ...textChat,
    messages: roomFiles.files.length ? [...textChat.messages, ...roomFiles.files].sort((a, b) => a.timestamp - b.timestamp) : textChat.messages,
    send: (...a) => { count('chats'); return textChat.send(...a); }
  }), [textChat.messages, textChat.send, textChat.isSending, roomFiles.files, count]); // eslint-disable-line react-hooks/exhaustive-deps
  const [seen, setSeen] = useState(0);
  useEffect(() => { if (panel === 'chat') setSeen(chat.messages.length); }, [panel, chat.messages.length]);
  const unread = Math.max(0, chat.messages.length - seen);
  const showReaction = useCallback((identity, emoji) => {
    const at = Date.now();
    setReactions((r) => ({ ...r, [identity]: { emoji, at } }));
    setTimeout(() => setReactions((r) => { if (r[identity]?.at !== at) return r; const n = { ...r }; delete n[identity]; return n; }), 5000);
  }, []);
  useData(REACT, useCallback((m, from) => { if (EMOJI.includes(m?.emoji)) showReaction(from.identity, m.emoji); }, [showReaction]));
  const react = (emoji) => { count('reactions'); showReaction(me, emoji); sendData(room, REACT, { emoji }); setMenu(''); };
  useData(ASK, useCallback((m, from) => {
    if (!hosts.includes(from.identity)) return; // only a host may ask
    if (m?.what === 'stopShare') { localParticipant.setScreenShareEnabled(false).catch(() => {}); say('The host stopped your screen share.'); return; }
    if (m?.what === 'mic' && !localParticipant.isMicrophoneEnabled) setAsked('mic');
    if (m?.what === 'video' && !localParticipant.isCameraEnabled) setAsked('video');
  }, [hosts, localParticipant, say]));

  // ---- my mic, video, screen
  const why = (e, what) => (e?.name === 'NotAllowedError' ? `Allow the ${what} in your browser, then try again.` : `The ${what} could not be started.`);
  const toggleMic = () => (!micOn && !may('mic') ? say('The host has not allowed people to unmute.') : localParticipant.setMicrophoneEnabled(!micOn).catch((e) => say(why(e, 'microphone'))));
  const toggleCam = () => (!camOn && !may('video') ? say('The host has not allowed people to start video.') : localParticipant.setCameraEnabled(!camOn).catch((e) => say(why(e, 'camera'))));
  const toggleShare = () => {
    if (!sharing && !may('share')) { say('Only the host can share a screen here.'); return; }
    localParticipant.setScreenShareEnabled(!sharing, { audio: true, contentHint: 'detail' }, SHARE_PUBLISH).catch((e) => { if (e?.name !== 'NotAllowedError') say('Your screen could not be shared.'); });
  };
  const pen = useScreenPen({ localParticipant, sharing, say });
  const toggleFull = () => { (fsElement() ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.())?.catch?.(() => {}); };
  useEffect(() => {
    const on = () => setFull(Boolean(fsElement()));
    document.addEventListener('fullscreenchange', on);
    return () => { document.removeEventListener('fullscreenchange', on); if (fsElement() === document.documentElement) document.exitFullscreen?.().catch(() => {}); };
  }, []);

  // ---- host actions
  const run = async (fn, done) => { setMenu(''); try { await fn(); if (done) say(done); } catch (e) { say(errText(e)); } };
  const setRoom = (data, done) => {
    if (meetingId) return run(() => setMeetingRoom(meetingId, data), done);
    setMenu('');
    if (data.remove) return act('person', { identity: data.remove, name: nameOf(participants.find((p) => p.identity === data.remove)), action: 'remove' }, done);
    return act('settings', data, done);
  };
  const moderate = (identity, what, done) => run(async () => {
    if (isClass) await liveRoom('mute', token, { identity, what }); else await moderateLiveParticipant({ token, identity, what });
    sendData(room, 'tf-mod', { type: 'muted', what }, identity === '*' ? undefined : identity);
  }, done);
  const ask = (identity, what) => { setMenu(''); sendData(room, ASK, { what }, identity); say(what === 'mic' ? 'Asked to unmute' : 'Asked to start video'); };
  const stopTheirShare = (p) => { sendData(room, ASK, { what: 'stopShare' }, p.identity); moderate(p.identity, 'screen', `Stopped ${nameOf(p)}'s screen share`); };
  const hostRole = (p, action, done) => run(() => setMeetingHost(meetingId, { key: p.identity.slice(6), name: nameOf(p), action }), done);

  // ---- keyboard: Alt+A mic, Alt+V video, Alt+S share, Alt+H chat, Alt+U people, Alt+Y hand, hold Space to talk
  const keys = useRef({});
  keys.current = { KeyA: toggleMic, KeyV: toggleCam, KeyS: toggleShare, KeyH: () => setPanel((x) => (x === 'chat' ? '' : 'chat')), KeyU: () => setPanel((x) => (x === 'people' ? '' : 'people')), KeyY: raiseHand, micOn, mayTalk: may('mic') };
  useEffect(() => {
    let talking = false;
    const away = () => !rootEl.current || Boolean(rootEl.current.closest('[aria-hidden="true"]')); // minimized
    const down = (e) => {
      if (away()) return;
      if (e.code === 'Escape') setMenu('');
      if (e.altKey && !e.ctrlKey && !e.metaKey && typeof keys.current[e.code] === 'function' && !e.repeat) { e.preventDefault(); keys.current[e.code](); return; }
      if (e.code === 'Space' && !e.repeat && document.activeElement === document.body && !keys.current.micOn && keys.current.mayTalk) {
        e.preventDefault(); talking = true; localParticipant.setMicrophoneEnabled(true).catch(() => {});
      }
    };
    const up = (e) => { if (e.code === 'Space' && talking) { talking = false; localParticipant.setMicrophoneEnabled(false).catch(() => {}); } };
    const blur = () => { if (talking) up({ code: 'Space' }); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, [localParticipant]);

  // ---- who is shown where
  const handIds = useMemo(() => new Set([...hand.queue.map(([id]) => id), ...(hand.myHand ? [me] : [])]), [hand.queue, hand.myHand, me]);
  const people = useMemo(() => [...cameras].filter((t) => !(hideMe && t.participant.isLocal)).sort((a, b) =>
    Number(handIds.has(b.participant.identity)) - Number(handIds.has(a.participant.identity))
    || Number(hasVideo(b)) - Number(hasVideo(a))
    || (a.participant.joinedAt?.getTime() || 0) - (b.participant.joinedAt?.getTime() || 0)), [cameras, handIds, hideMe]);
  const byId = (id) => people.find((t) => t.participant.identity === id);
  const share = shares.find((s) => s.participant.identity === shareFrom) || shares[shares.length - 1] || null;
  const big = byId(pinned) || byId(info.spotlight) || null;
  const speakerView = !share && (view === 'speaker' || Boolean(big)) && people.length > 1;
  const main = speakerView ? big || byId(speaker) || people.find((t) => !t.participant.isLocal) || people[0] : null;
  const beside = share
    ? (strip === 'none' ? [] : people.filter((t) => strip === 'all' || hasVideo(t) || (!isClass && t.participant.identity === speaker) || t === big))
    : people.filter((t) => t !== main);
  if (share && big) beside.sort((a, b) => Number(b === big) - Number(a === big));

  // ---- the ⋯ menu of a person
  const personMenu = (p, where) => {
    const id = p.identity;
    const mine = id === me;
    const theyHost = hosts.includes(id);
    const items = [
      [pinned === id ? 'Remove pin' : 'Pin (only for me)', () => { setPinned(pinned === id ? '' : id); setMenu(''); }],
      !mine && [`Chat with ${nameOf(p)}`, () => { setTo(id); setPanel('chat'); setMenu(''); }],
      mine && [hideMe ? 'Show my video to me' : 'Hide my own view', () => { setHideMe(!hideMe); setMenu(''); }]
    ];
    if (iAmHost) {
      items.push([info.spotlight === id ? 'Remove spotlight' : 'Spotlight for everyone', () => setRoom({ spotlight: info.spotlight === id ? '' : id })]);
      if (!mine) {
        items.push(
          p.isMicrophoneEnabled ? ['Mute', () => moderate(id, 'mic', `Muted ${nameOf(p)}`)] : ['Ask to unmute', () => ask(id, 'mic')],
          p.isCameraEnabled ? ['Stop video', () => moderate(id, 'camera', `Stopped ${nameOf(p)}'s video`)] : ['Ask to start video', () => ask(id, 'video')],
          p.isScreenShareEnabled && ['Stop their screen share', () => stopTheirShare(p)],
          handIds.has(id) && ['Lower hand', () => { hand.lowerOne(id); setMenu(''); }],
          meetingId && isStaff(id) && id !== info.owner && (theyHost ? ['Remove co-host', () => hostRole(p, 'remove_cohost', `${nameOf(p)} is no longer co-host`)] : ['Make co-host', () => hostRole(p, 'add_cohost', `${nameOf(p)} is now co-host`)]),
          meetingId && isStaff(id) && id !== info.owner && ['Make host', () => { if (window.confirm(`Make ${nameOf(p)} the host? You will stay as co-host.`)) hostRole(p, 'make_host', `${nameOf(p)} is now the host`); }],
          isClass && !isClassHost(id) && !here && (theyHost ? ['Remove co-host', () => { setMenu(''); act('person', { identity: id, action: 'uncohost' }, `${nameOf(p)} is no longer co-host`); }] : ['Make co-host', () => { setMenu(''); if (window.confirm(`Make ${nameOf(p)} a co-host? They can mute and remove people, start polls and open groups.`)) act('person', { identity: id, name: nameOf(p), action: 'cohost' }, `${nameOf(p)} is now co-host`); }]),
          !theyHost && [`Remove from ${word}`, () => { if (window.confirm(`Remove ${nameOf(p)}? They can't join this ${word} again${isClass ? ' unless you allow it' : ''}.`)) setRoom({ remove: id }, `${nameOf(p)} was removed`); }, true]
        );
      }
    }
    const key = `${where}:${id}`;
    return (
      <Menu open={menu === key} onToggle={() => setMenu(menu === key ? '' : key)} label={`More for ${nameOf(p)}`} down
        trigger={<span className={`grid h-7 w-7 place-items-center rounded-lg hover:bg-[#0b5cff] ${where === 'tile' ? 'bg-black/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100' : ''} ${menu === key ? '!opacity-100' : ''}`}><MoreHorizontal className="h-4 w-4" /></span>}>
        {items.filter(Boolean).map(([label, fn, red]) => <Item key={label} onClick={fn} red={red}>{label}</Item>)}
      </Menu>
    );
  };
  const tile = (t, extra = {}) => {
    const id = t.participant.identity;
    return <VideoTile key={id} tile={t} isMe={t.participant.isLocal} hand={handIds.has(id)} reaction={reactions[id]?.emoji} pinned={pinned === id} spotlight={info.spotlight === id}
      host={hosts.includes(id)} menu={personMenu(t.participant, 'tile')} onDoubleClick={() => setPinned((x) => (x === id ? '' : id))} {...extra} />;
  };

  const leave = () => (tools.onLeave ? tools.onLeave() : room.disconnect());
  const share1 = { icon: sharing ? MonitorOff : MonitorUp, label: sharing ? 'Stop share' : 'Share screen', onClick: toggleShare, green: !sharing, red: sharing };
  const fullItem = <Item key="full" icon={full ? Minimize2 : Maximize2} onClick={() => { toggleFull(); setMenu(''); }}>{full ? 'Exit full screen' : 'Full screen'}</Item>;
  const viewItems = [
    <Item key="g" icon={Grid3x3} on={view === 'gallery' && !big} onClick={() => { setView('gallery'); setPinned(''); setMenu(''); }}>Gallery view</Item>,
    <Item key="s" icon={UserSquare2} on={view === 'speaker'} onClick={() => { setView('speaker'); setMenu(''); }}>Speaker view</Item>,
    ...(share ? [
      <Head key="h">Beside the shared screen</Head>,
      ...[['video', 'People with video on'], ['all', 'Everyone'], ['none', 'No one']].map(([k, l]) => <Item key={k} on={strip === k} onClick={() => { setStrip(k); setMenu(''); }}>{l}</Item>)
    ] : []),
    <Head key="o">Other</Head>,
    <Item key="me" icon={EyeOff} on={hideMe} onClick={() => { setHideMe(!hideMe); setMenu(''); }}>Hide my own view</Item>,
    !iAmHost && <Item key="cc" icon={CaptionsIcon} on={captions.show} onClick={() => { captions.setShow(!captions.show); setMenu(''); }}>Captions</Item>,
    canShare() && <Item key="pip" icon={PictureInPicture2} onClick={() => { presenter.current?.open(); setMenu(''); }}>Small window on top</Item>,
    fullItem
  ];
  const reactionBox = (
    <div className="w-[232px] p-1.5">
      <div className="grid grid-cols-4 gap-1">{EMOJI.map((e) => <button key={e} type="button" onClick={() => react(e)} className="rounded-lg p-1.5 text-2xl hover:bg-white/10" aria-label={`React ${e}`}>{e}</button>)}</div>
      {canRaise && <button type="button" onClick={() => { raiseHand(); setMenu(''); }} className="mt-1.5 w-full rounded-lg bg-[#33383f] py-2 text-sm font-bold hover:bg-[#424850]">✋ {hand.myHand ? 'Lower hand' : 'Raise hand'}</button>}
    </div>
  );
  const securityItems = [
    <Item key="lock" icon={Lock} on={Boolean(info.locked)} onClick={() => setRoom({ locked: !info.locked }, info.locked ? `The ${word} is unlocked` : `The ${word} is locked. No one new can join.`)}>Lock {word}</Item>,
    <Item key="wait" icon={UserPlus} on={Boolean(live?.waitingRoom)} onClick={() => { setMenu(''); act('settings', { waitingRoom: !live?.waitingRoom }, live?.waitingRoom ? 'Waiting room is off' : 'Waiting room is on. You let each new person in.'); }}>Waiting room</Item>,
    <Head key="h">Let participants</Head>,
    ...RULES.map(([k, l]) => <Item key={k} on={info.allow?.[k] !== false} onClick={() => setRoom({ allow: { [k]: info.allow?.[k] === false } })}>{l}</Item>),
    isClass && <Item key="files" on={info.allow?.files === true} onClick={() => setRoom({ allow: { files: info.allow?.files !== true } })}>Send files in chat</Item>,
    ...(isClass && live?.removed?.length ? [<Head key="h3">Removed</Head>, ...live.removed.map((p) => <Item key={p.identity} onClick={() => { setMenu(''); act('person', { identity: p.identity, action: 'allowback' }, `${p.name} can join again`); }}>Allow {p.name} back</Item>)] : []),
    tools.onManageHosts && <Head key="h2">Hosts</Head>,
    tools.onManageHosts && <Item key="hosts" icon={Crown} onClick={() => { tools.onManageHosts(); setMenu(''); }}>Host and co-hosts</Item>
  ];
  const showPanel = (k) => { setMenu(''); setPanel(k); };
  const captionItems = [
    ...(iAmHost && canCaption() ? [<Head key="c">Live captions of my voice (Chrome / Edge)</Head>,
      ...CAPTION_LANGUAGES.map(([k, l]) => <Item key={k} on={captions.lang === k} onClick={() => { setMenu(''); captions.setLang(captions.lang === k ? '' : k); if (captions.lang !== k) say(micOn ? 'Captions are on' : 'Captions start when you unmute'); }}>{l}</Item>)] : []),
    <Item key="cc" icon={CaptionsIcon} on={captions.show} onClick={() => { captions.setShow(!captions.show); setMenu(''); }}>Show captions to me</Item>
  ];
  const toolItems = [
    <Item key="polls" icon={ClipboardList} onClick={() => showPanel('polls')}>Polls and quick quiz</Item>,
    groups && <Item key="groups" icon={UsersRound} onClick={() => showPanel('groups')}>Groups (breakout rooms)</Item>,
    <Item key="report" icon={BarChart3} onClick={() => showPanel('report')}>Engagement</Item>,
    ...captionItems
  ];
  const pictureInput = useRef(null);
  const backgroundItems = [<Head key="b">My background</Head>,
    ...BACKGROUNDS.map(([k, l]) => <Item key={k || 'none'} on={camera.kind === k} onClick={() => { setMenu(''); camera.choose(k); }}>{l}</Item>),
    <Item key="own" on={camera.kind === 'picture'} onClick={() => { setMenu(''); pictureInput.current?.click(); }}>My own picture…</Item>];
  const open = (id) => ({ open: menu === id, onToggle: () => setMenu(menu === id ? '' : id) });

  return (
    <div ref={(el) => { rootRef(el); rootEl.current = el; }} data-meeting-room className="absolute inset-0 flex flex-col bg-[#111418] text-white">
      <RoomAudioRenderer />
      <input ref={pictureInput} type="file" accept="image/*" hidden onChange={(e) => { camera.choose('picture', e.target.files?.[0]); e.target.value = ''; }} />
      {here && <GroupBar key={here.n} group={here} endsAt={live?.groups?.endsAt} isHost={iAmHost} onMain={groups.main} onHelp={() => act('help', { on: true })} />}
      <div className="relative flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 flex-col">
          {sharing && !pen.whiteboard && (
            <div className="flex flex-wrap items-center justify-center gap-3 bg-[#1a7f37] px-3 py-1.5 text-sm font-bold">
              You are sharing your screen
              <button type="button" onClick={() => pen.open('room')} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1 text-xs text-[#14532d] hover:bg-white/90"><PenLine className="h-3.5 w-3.5" />Write on the slide</button>
              <button type="button" onClick={() => presenter.current?.open()} className="rounded-lg bg-white/20 px-3 py-1 text-xs hover:bg-white/30">Show people on top</button>
              <button type="button" onClick={toggleShare} className="rounded-lg bg-[#e02828] px-3 py-1 text-xs hover:bg-[#c81e1e]">Stop share</button>
            </div>
          )}
          {share && (!phone || shares.length > 1) && (
            <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 text-xs">
              {shares.length > 1 ? shares.map((s) => (
                <button key={s.participant.identity} type="button" onClick={() => setShareFrom(s.participant.identity)} className={`rounded-lg px-3 py-1 font-bold ${s === share ? 'bg-[#1a7f37]' : 'bg-[#33383f]'}`}>{nameOf(s.participant)}'s screen</button>
              )) : <span className="rounded-lg bg-[#1a7f37] px-3 py-1 font-bold">You are viewing {nameOf(share.participant)}'s screen</span>}
            </div>
          )}

          <div className={`flex min-h-0 flex-1 gap-2 p-2 ${share && !phone ? 'flex-row-reverse' : 'flex-col'}`}>
            {(share || main) && beside.length > 0 && (
              <div data-strip className={share && !phone ? 'flex w-[17%] min-w-[180px] max-w-[260px] shrink-0 flex-col gap-2 overflow-y-auto' : 'flex h-[104px] shrink-0 gap-2 overflow-x-auto sm:h-[120px] [&>*:first-child]:ml-auto [&>*:last-child]:mr-auto'}>
                {beside.map((t) => tile(t, { small: true, className: share && !phone ? 'aspect-video w-full' : 'aspect-video h-full' }))}
              </div>
            )}
            {share && (
              <SharedScreen key={share.participant.identity} keep={slideView} track={share} controls={(btn) => <>
                <button type="button" className={btn} onClick={toggleMic} aria-label={micOn ? 'Mute' : 'Unmute'} title={micOn ? 'Mute' : 'Unmute'}>{micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5 text-[#ff5b5b]" />}</button>
                {canRaise && <button type="button" className={`${btn} ${hand.myHand ? 'bg-amber-500' : ''}`} onClick={raiseHand} aria-pressed={hand.myHand} aria-label={hand.myHand ? 'Lower hand' : 'Raise hand'} title={hand.myHand ? 'Lower hand' : 'Raise hand'}>✋</button>}
              </>} />
            )}
            {main && <div data-stage="speaker" className="min-h-0 min-w-0 flex-1">{tile(main, { className: 'h-full w-full' })}</div>}
            {!share && !main && <Gallery people={people} page={page} setPage={setPage} tile={tile} />}
          </div>
        </div>

        {panel && (
          <aside aria-label={{ chat: 'Chat', people: 'Participants', polls: 'Polls', groups: 'Groups', report: 'Engagement' }[panel]} className={`flex flex-col bg-[#1f2329] ${phone ? 'absolute inset-0 z-30' : 'w-[320px] shrink-0 border-l border-white/10'}`}>
            {panel === 'people' ? (
              <PeoplePanel people={participants} me={me} hosts={hosts} owner={info.owner || (isClass ? hosts[0] : '')} iAmHost={iAmHost} menuFor={personMenu}
                hands={[...hand.queue, ...(hand.myHand ? [[me, { at: 1 }]] : [])]}
                onMuteAll={() => moderate('*', 'mic', 'Everyone is muted')} onStopAllVideo={() => moderate('*', 'camera', 'Everyone\'s video is stopped')}
                onAskAll={() => { participants.filter((p) => !p.isLocal && !p.isMicrophoneEnabled).forEach((p) => sendData(room, ASK, { what: 'mic' }, p.identity)); say('Asked everyone to unmute'); }}
                onCopyLink={tools.onCopyLink} onClose={() => setPanel('')} />
            ) : panel === 'polls' ? <PollsPanel polls={live?.polls || []} act={act} onClose={() => setPanel('')} />
              : panel === 'groups' ? <GroupsPanel people={participants.filter((p) => !p.isLocal && !hosts.includes(p.identity) && !/^observer-/.test(p.identity))} state={live} act={act} here={here} onVisit={visit} onMain={groups.main} onClose={() => setPanel('')} />
              : panel === 'report' ? <ReportPanel token={token} onClose={() => setPanel('')} />
              : <ChatPanel files={maySendFiles(me) || iAmHost ? roomFiles : null} title={isClass ? 'Class chat' : 'Meeting chat'} chat={chat} people={participants} me={me} blocked={!may('chat')} to={to} setTo={setTo} onClose={() => setPanel('')} />}
          </aside>
        )}

        {iAmHost && <WaitingList waiting={live?.waiting} act={act} />}
        {boardNote && (
          <div role="alertdialog" aria-label="Message from the trainer" className="absolute left-1/2 top-16 z-50 w-[min(400px,92%)] -translate-x-1/2 rounded-2xl bg-white p-4 text-center text-slate-900 shadow-2xl">
            <p className="text-xs font-bold text-slate-500">{boardNote.from || 'Trainer'} to everyone</p><p className="mt-1 break-words font-bold">{boardNote.text}</p>
            <button type="button" onClick={() => setBoardNote(null)} className="mt-3 rounded-xl bg-[#0b5cff] px-5 py-2 text-sm font-bold text-white">OK</button>
          </div>
        )}
        {/* Status and short messages */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex gap-2 text-[11px] font-bold">
          {recording && <span className="flex items-center gap-1.5 rounded-lg bg-[#e02828] px-2 py-1"><span className="h-2 w-2 animate-pulse rounded-full bg-white" />REC</span>}
          {info.locked && <span className="flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1"><Lock className="h-3 w-3" /><span className={phone ? 'sr-only' : ''}>Locked</span></span>}
        </div>
        <div role="status" className="pointer-events-none absolute left-1/2 top-12 z-40 flex w-max max-w-[90%] -translate-x-1/2 flex-col items-center gap-1.5">
          {state === ConnectionState.Reconnecting && <span className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-bold text-black">Your internet is weak. Connecting again…</span>}
          {notes.map((x) => <span key={x.id} className="rounded-lg bg-black/85 px-3 py-1.5 text-sm font-semibold">{x.text}</span>)}
        </div>
        {asked && (
          <div role="dialog" aria-label="Request from the host" className="absolute left-1/2 top-1/3 z-50 w-[min(340px,90%)] -translate-x-1/2 rounded-2xl bg-white p-5 text-center text-slate-900 shadow-2xl">
            <p className="font-bold">{asked === 'mic' ? 'The host would like you to unmute' : 'The host would like you to start your video'}</p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setAsked('')} className="flex-1 rounded-xl border border-slate-300 py-2 text-sm font-bold">{asked === 'mic' ? 'Stay muted' : 'Later'}</button>
              <button type="button" onClick={() => { const w = asked; setAsked(''); if (w === 'mic') toggleMic(); else toggleCam(); }} className="flex-1 rounded-xl bg-[#0b5cff] py-2 text-sm font-bold text-white">{asked === 'mic' ? 'Unmute' : 'Start video'}</button>
            </div>
          </div>
        )}
        <div className="absolute bottom-4 left-1/2 z-40 -translate-x-1/2"><StartAudio label={`Click here to hear the ${word}`} className="rounded-xl bg-[#0b5cff] px-5 py-3 text-sm font-bold text-white shadow-xl" /></div>
      </div>

      {/* Toolbar */}
      <div role="toolbar" aria-label={isClass ? 'Class controls' : 'Meeting controls'} className={`relative flex items-stretch justify-between gap-1 bg-[#1b1f24] px-2 py-1.5 ${!phone && rootW < 1000 ? '[&_[data-tool]]:!min-w-0 [&_[data-tool]]:!px-1.5' : ''}`}>
        <div className="flex">
          <Tool icon={micOn ? Mic : MicOff} label={micOn ? 'Mute' : 'Unmute'} red={!micOn} onClick={toggleMic} title="Mic (Alt+A). Hold Space to talk" menu={!phone && <Menu {...open('mic')} label="Choose microphone and speaker" trigger={<Caret />} left><Devices kind="audioinput" title="Microphone" onDone={() => setMenu('')} /><Devices kind="audiooutput" title="Speaker" onDone={() => setMenu('')} /></Menu>} />
          <Tool icon={camOn ? Video : VideoOff} label={camOn ? 'Stop video' : 'Start video'} red={!camOn} onClick={toggleCam} title="Video (Alt+V)" menu={!phone && <Menu {...open('cam')} label="Choose camera" trigger={<Caret />} left><Devices kind="videoinput" title="Camera" onDone={() => setMenu('')} />{backgroundItems}</Menu>} />
        </div>
        <div className="flex justify-center">
          {iAmHost && !phone && <Menu {...open('sec')} label="Security" trigger={<ToolFace icon={ShieldCheck} label="Security" />}>{securityItems}</Menu>}
          <Tool icon={Users} label={phone ? 'People' : 'Participants'} count={participants.length} badge={hand.queue.length ? '✋' : ''} on={panel === 'people'} onClick={() => setPanel(panel === 'people' ? '' : 'people')} title="Participants (Alt+U)" />
          <Tool icon={MessageSquare} label="Chat" badge={unread || ''} on={panel === 'chat'} onClick={() => setPanel(panel === 'chat' ? '' : 'chat')} title="Chat (Alt+H)" />
          {canShare() && !phone && <Tool {...share1} title="Share screen (Alt+S)" />}
          {iAmHost && !phone && <Tool icon={PenLine} label={sharing ? 'Pen' : 'Whiteboard'} onClick={() => pen.open('room')} title={sharing ? 'Write on the shared screen' : 'Open a whiteboard for everyone'} />}
          {iAmHost && !phone && <Menu {...open('tools')} label="Tools" trigger={<ToolFace icon={Wrench} label="Tools" badge={live?.help?.length ? '!' : ''} on={['polls', 'groups', 'report'].includes(panel) || Boolean(captions.lang)} />}>{toolItems}</Menu>}
          {!phone && <Menu {...open('react')} label="Reactions" trigger={<ToolFace icon={Smile} label={hand.myHand ? 'Hand raised' : 'Reactions'} on={hand.myHand} />}>{reactionBox}</Menu>}
          {!phone && <Menu {...open('view')} label="View" trigger={<ToolFace icon={view === 'speaker' ? UserSquare2 : Grid3x3} label="View" />}>{viewItems}</Menu>}
          {phone && (
            <Menu {...open('more')} label="More" trigger={<ToolFace icon={MoreHorizontal} label="More" />}>
              {reactionBox}
              {iAmHost && <Item icon={PenLine} onClick={() => { setMenu(''); pen.open('room'); }}>{sharing ? 'Pen' : 'Whiteboard'}</Item>}
              {canShare() && <Item icon={share1.icon} onClick={() => { toggleShare(); setMenu(''); }}>{share1.label}</Item>}
              <Head>View</Head>{viewItems}
              {iAmHost ? <><Head>Class tools</Head>{toolItems}<Head>Security</Head>{securityItems}</> : <><Head>Captions</Head>{captionItems}</>}
              {backgroundItems}
            </Menu>
          )}
        </div>
        <button type="button" onClick={leave} className="my-1 inline-flex items-center gap-1.5 self-center rounded-xl bg-[#e02828] p-2.5 text-sm font-bold hover:bg-[#c81e1e] sm:px-4 sm:py-2"><LogOut className="h-4 w-4" /><span className={phone ? 'sr-only' : ''}>{iAmHost && tools.onLeave ? 'End' : 'Leave'}</span></button>
      </div>

      <LivePresenterPanel ref={presenter} hideButton quiet={pen.whiteboard} onPen={sharing && !pen.board ? () => pen.open('panel') : undefined} label={isClass ? 'Class' : 'Meeting'} hands={hand.queue} onLowerHand={iAmHost ? hand.lowerOne : undefined} onLowerAll={iAmHost ? hand.lowerAll : undefined} chat={chat} chatBlocked={!may('chat')} waiting={iAmHost ? live?.waiting : null} onAdmitAll={() => act('person', { identity: '*', action: 'admit' })} />
      {!iAmHost && live && <PollCard polls={live.polls} act={act} />}
      {captions.show && <Captions lines={captions.lines} />}
      {pen.board && <PenBoard board={pen.board} onClose={pen.close} />}
    </div>
  );
}

function Gallery({ people, page, setPage, tile }) {
  const [ref, { w, h }] = useSize();
  const size = w < 640 ? 6 : w < 1100 ? 12 : 25;
  const pages = Math.max(1, Math.ceil(people.length / size));
  const at = Math.min(page, pages - 1);
  const shown = people.slice(at * size, at * size + size);
  const { width } = fitGrid(shown.length, w, h);
  const arrow = 'absolute top-1/2 z-10 grid h-11 w-9 -translate-y-1/2 place-items-center rounded-lg bg-black/60 hover:bg-black/80 disabled:hidden';
  return (
    <div ref={ref} data-stage="gallery" className="relative flex min-h-0 min-w-0 flex-1 flex-wrap content-center justify-center gap-2 overflow-hidden">
      {width > 0 && shown.map((t) => tile(t, { small: width < 220, style: { width, height: Math.floor((width * 9) / 16) } }))}
      {pages > 1 && <>
        <button type="button" aria-label="Previous people" disabled={at === 0} onClick={() => setPage(at - 1)} className={`${arrow} left-1`}><ChevronLeft className="h-5 w-5" /></button>
        <button type="button" aria-label="More people" disabled={at === pages - 1} onClick={() => setPage(at + 1)} className={`${arrow} right-1`}><ChevronRight className="h-5 w-5" /></button>
        <span className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-bold">{at + 1} / {pages}</span>
      </>}
    </div>
  );
}

const Caret = () => <span className="grid h-6 w-5 place-items-center rounded-md hover:bg-white/10"><ChevronUp className="h-3.5 w-3.5" /></span>;
function ToolFace({ icon: Icon, label, count, badge, red, green, on }) {
  return (
    <span data-tool className={`relative flex min-w-[46px] flex-col items-center gap-1 rounded-xl px-1 py-1.5 sm:min-w-[76px] sm:px-2 ${on ? 'bg-white/15' : 'hover:bg-white/10'}`}>
      <span className="relative"><Icon className={`h-5 w-5 ${red ? 'text-[#ff5b5b]' : green ? 'text-[#4ade80]' : ''}`} />
        {count != null && <span className="absolute -right-4 -top-1 text-[11px] font-bold">{count}</span>}
        {badge !== '' && badge != null && <span className={`absolute -top-2 min-w-[17px] rounded-full px-1 text-center text-[10px] font-bold leading-[17px] ${count != null ? '-left-4 bg-amber-400' : '-right-3 bg-[#e02828]'}`}>{badge}</span>}
      </span>
      <span className="whitespace-nowrap text-[10px] font-semibold sm:text-[11px]">{label}</span>
    </span>
  );
}
function Tool({ onClick, title, menu, ...face }) {
  return <span className="flex items-center"><button type="button" onClick={onClick} title={title} aria-label={face.label} aria-pressed={face.on}><ToolFace {...face} /></button>{menu}</span>;
}
function Menu({ open, onToggle, label, trigger, children, down, left }) {
  // Menus of people sit in lists that scroll and tiles that clip, so they are placed on the page itself
  const btn = useRef(null);
  const [at, setAt] = useState(null);
  useEffect(() => {
    if (!open || !btn.current) { setAt(null); return; }
    const r = btn.current.getBoundingClientRect();
    const W = window.innerWidth, H = window.innerHeight;
    const vertical = down && r.bottom < H * 0.6 ? { top: r.bottom + 4, maxHeight: H - r.bottom - 12 } : { bottom: H - r.top + 6, maxHeight: r.top - 12 };
    const x = down ? { right: Math.max(8, W - r.right) } : left ? { left: Math.max(8, r.left - 60) } : { left: Math.min(Math.max(8, r.left + r.width / 2 - 120), W - 250) };
    setAt({ ...vertical, ...x });
  }, [open, down, left]);
  return (
    <span className="flex items-center">
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); onToggle(); }} onDoubleClick={(e) => e.stopPropagation()}>{trigger}</button>
      {open && at && createPortal(<div onDoubleClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Close menu" tabIndex={-1} onClick={onToggle} className="fixed inset-0 z-[210] cursor-default" />
        <div role="menu" style={at} className="fixed z-[211] min-w-[220px] max-w-[290px] overflow-y-auto rounded-xl border border-white/10 bg-[#24292f] p-1 text-left text-white shadow-2xl">{children}</div>
      </div>, document.body)}
    </span>
  );
}
const Head = ({ children }) => <div className="px-2.5 pb-1 pt-2 text-[11px] font-bold text-slate-400">{children}</div>;
function Item({ icon: Icon, on, red, onClick, children }) {
  return (
    <button type="button" role={on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={on} onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold hover:bg-[#0b5cff] ${red ? 'text-[#ff8080] hover:text-white' : ''}`}>
      {Icon && <Icon className="h-4 w-4 shrink-0" />}<span className="min-w-0 flex-1 truncate">{children}</span>{on && <Check className="h-4 w-4 shrink-0" />}
    </button>
  );
}
function Devices({ kind, title, onDone }) {
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind });
  if (!devices.length) return kind === 'audiooutput' ? null : <><Head>{title}</Head><div className="px-2.5 py-1.5 text-xs text-slate-400">Turn it on once to see the list</div></>;
  return (
    <><Head>{title}</Head>
      {devices.map((d) => <Item key={d.deviceId} on={d.deviceId === activeDeviceId} onClick={() => { setActiveMediaDevice(d.deviceId).catch(() => {}); onDone(); }}>{d.label || title}</Item>)}
    </>
  );
}
