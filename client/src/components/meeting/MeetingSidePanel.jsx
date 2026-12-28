import React, { useEffect, useRef, useState } from 'react';
import { Copy, FileDown, Hand, Mic, MicOff, MonitorUp, Paperclip, Search, Send, Video, VideoOff, X } from 'lucide-react';
import { FILE_ACCEPT } from './roomFiles';
import { initialsOf, nameOf, timeOf, toneOf } from './meetingUtils';

export const Avatar = ({ p, size = 32 }) => (
  <span className="grid shrink-0 place-items-center rounded-full text-xs font-bold text-white" style={{ width: size, height: size, background: toneOf(p) }}>{initialsOf(p)}</span>
);

export function PeoplePanel({ people, me, hosts, owner, hands, iAmHost, menuFor, onMuteAll, onAskAll, onStopAllVideo, onCopyLink, onClose }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const handAt = (id) => hands.find(([x]) => x === id)?.[1]?.at || 0;
  const list = people
    .filter((p) => !needle || nameOf(p).toLowerCase().includes(needle))
    .sort((a, b) => Number(Boolean(handAt(b.identity))) - Number(Boolean(handAt(a.identity))) || handAt(a.identity) - handAt(b.identity)
      || Number(b.identity === me) - Number(a.identity === me)
      || Number(hosts.includes(b.identity)) - Number(hosts.includes(a.identity))
      || nameOf(a).localeCompare(nameOf(b)));
  const act = 'flex-1 whitespace-nowrap rounded-lg bg-[#33383f] px-2 py-2 text-xs font-bold hover:bg-[#424850]';
  return (
    <>
      <Header title={`Participants (${people.length})`} onClose={onClose} />
      {people.length > 6 && (
        <label className="mx-3 mb-2 flex items-center gap-2 rounded-lg bg-[#33383f] px-2.5 py-2"><Search className="h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a participant" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-400" />
        </label>
      )}
      <ul className="flex-1 overflow-y-auto px-1.5">
        {list.map((p) => (
          <li key={p.identity} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-[#2b3037]">
            <Avatar p={p} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{nameOf(p)}</span>
              <span className="block truncate text-[11px] text-slate-400">{[p.identity === me && 'You', p.identity === owner ? 'Host' : hosts.includes(p.identity) && 'Co-host', p.isScreenShareEnabled && 'Sharing screen'].filter(Boolean).join(' · ') || 'Participant'}</span>
            </span>
            {Boolean(handAt(p.identity)) && <Hand className="h-4 w-4 text-amber-400" aria-label="Hand raised" />}
            {p.isScreenShareEnabled && <MonitorUp className="h-4 w-4 text-emerald-400" aria-label="Sharing screen" />}
            {p.isMicrophoneEnabled ? <Mic className={`h-4 w-4 ${p.isSpeaking ? 'text-[#7ddc4a]' : 'text-slate-300'}`} aria-label="Mic on" /> : <MicOff className="h-4 w-4 text-rose-400" aria-label="Mic off" />}
            {p.isCameraEnabled ? <Video className="h-4 w-4 text-slate-300" aria-label="Video on" /> : <VideoOff className="h-4 w-4 text-rose-400" aria-label="Video off" />}
            {menuFor(p, 'list')}
          </li>
        ))}
        {!list.length && <li className="p-4 text-center text-sm text-slate-400">No one matches “{q}”</li>}
      </ul>
      <div className="flex flex-wrap gap-2 border-t border-white/10 p-3">
        {iAmHost && <button type="button" onClick={onMuteAll} className={act}>Mute all</button>}
        {iAmHost && <button type="button" onClick={onAskAll} className={act}>Ask all to unmute</button>}
        {iAmHost && <button type="button" onClick={onStopAllVideo} className={act}>Stop all video</button>}
        {onCopyLink && <button type="button" onClick={onCopyLink} className={`${act} inline-flex items-center justify-center gap-1.5`}><Copy className="h-3.5 w-3.5" /> Invite link</button>}
      </div>
    </>
  );
}

// files: { send, sending } when this person may send files
export function ChatPanel({ title = 'Meeting chat', files, chat, people, me, blocked, to, setTo, onClose }) {
  const [text, setText] = useState('');
  const box = useRef(null);
  const pick = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [chat.messages.length]);
  const others = people.filter((p) => p.identity !== me);
  const target = others.find((p) => p.identity === to);
  const submit = async (e) => {
    e?.preventDefault?.();
    const t = text.trim();
    if (!t || blocked) return;
    setText('');
    try { await chat.send(t, target); } catch (_) { setText(t); }
  };
  return (
    <>
      <Header title={title} onClose={onClose} />
      <div ref={box} className="flex-1 space-y-3 overflow-y-auto px-3 py-1" aria-live="polite">
        {!chat.messages.length && <p className="pt-10 text-center text-sm text-slate-400">Messages from everyone here appear in this list.</p>}
        {chat.messages.map((m) => {
          const mine = m.from?.identity === me;
          return (
            <div key={m.id || m.timestamp} className={mine ? 'text-right' : ''}>
              <div className="mb-1 text-[11px] text-slate-400">{mine ? 'You' : nameOf(m.from)}{m.private && <b className="text-rose-300"> ({m.private}, private)</b>} · {timeOf(m.timestamp)}</div>
              <div className={`inline-block max-w-[88%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-left text-sm ${mine ? 'bg-[#0b5cff]' : 'bg-[#33383f]'}`}>{m.file ? <FileBubble file={m.file} /> : <Linked text={m.message} />}</div>
            </div>
          );
        })}
      </div>
      {blocked ? <p className="border-t border-white/10 p-4 text-center text-sm text-slate-400">The host has turned off chat.</p> : (
        <form onSubmit={submit} className="space-y-2 border-t border-white/10 p-3">
          <label className="flex items-center gap-2 text-xs text-slate-300">To:
            <select value={target ? to : ''} onChange={(e) => setTo(e.target.value)} className="min-w-0 flex-1 rounded-lg bg-[#33383f] px-2 py-1.5 text-xs font-bold text-white outline-none">
              <option value="">Everyone</option>
              {others.map((p) => <option key={p.identity} value={p.identity}>{nameOf(p)} (private)</option>)}
            </select>
          </label>
          <div className="flex items-end gap-2">
            <textarea rows={2} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); }}
              placeholder="Type a message" className="min-w-0 flex-1 resize-none rounded-lg bg-[#33383f] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-[#0b5cff]" />
            {files && <>
              <input ref={pick} type="file" hidden accept={FILE_ACCEPT} onChange={(e) => { files.send(e.target.files?.[0], target); e.target.value = ''; }} />
              <button type="button" onClick={() => pick.current?.click()} disabled={files.sending > 0} aria-label="Send a file" title="Send a file (up to 10 MB)" className="grid h-10 w-10 place-items-center rounded-lg bg-[#33383f] text-[11px] font-bold hover:bg-[#424850]">{files.sending ? `${files.sending}%` : <Paperclip className="h-4 w-4" />}</button>
            </>}
            <button type="submit" disabled={!text.trim() || chat.isSending} aria-label="Send" className="grid h-10 w-10 place-items-center rounded-lg bg-[#0b5cff] disabled:opacity-40"><Send className="h-4 w-4" /></button>
          </div>
        </form>
      )}
    </>
  );
}

function Header({ title, onClose }) {
  return (
    <div className="flex items-center justify-between px-3 py-3">
      <h2 className="text-sm font-bold">{title}</h2>
      <button type="button" onClick={onClose} aria-label={`Close ${title}`} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10"><X className="h-4 w-4" /></button>
    </div>
  );
}

function FileBubble({ file }) {
  const size = file.size < 1048576 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1048576).toFixed(1)} MB`;
  return (
    <a href={file.url} download={file.name} className="block">
      {file.picture && <img src={file.url} alt={file.name} className="mb-1.5 max-h-44 rounded-lg" />}
      <span className="flex items-center gap-2 font-semibold"><FileDown className="h-4 w-4 shrink-0" /><span className="min-w-0 break-all">{file.name}</span><span className="shrink-0 text-[11px] opacity-80">{size}</span></span>
    </a>
  );
}

// Links in chat open in a new tab
function Linked({ text }) {
  return String(text).split(/(https?:\/\/[^\s]+)/g).map((part, i) => (/^https?:\/\//.test(part)
    ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="underline">{part}</a> : part));
}
