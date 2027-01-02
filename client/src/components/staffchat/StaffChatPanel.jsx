import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Send, ArrowLeft, Search, Crown, Plus } from 'lucide-react';
import { getStaffChatMe, getStaffChatDirectory, getStaffChatThreads, getStaffChat, sendStaffChat } from '../../services/api';

// Team Chat. Founders can start a chat with any active employee; HR and trainers can message each
// other; everyone can message the founders. A message can say what it is about (a demo, a student).
// startWith = { name, about }: open on this person and subject.
// Students are never listed and can't open it. The open chat refreshes every 3 s.

const POLL_MS = 3000;
const errMsg = (e, f) => e?.response?.data?.error || e?.message || f;
const initials = (n = '') => n.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'TF';
const when = (d) => {
  const t = new Date(d);
  return new Date().toDateString() === t.toDateString()
    ? t.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const subOf = (p) => [p.role, p.department, p.branch].filter(Boolean).join(' · ');

function Avatar({ p, size = 40 }) {
  return (
    <span className={`rounded-full font-black text-xs flex items-center justify-center flex-shrink-0 ${p?.founder ? 'bg-amber-100 text-amber-800' : 'bg-[var(--chat-soft,#f0fdfa)] text-[var(--chat-ink,#0f766e)]'}`} style={{ width: size, height: size }}>
      {initials(p?.name)}
    </span>
  );
}

export default function StaffChatPanel({ height = 560, onUnreadChange, initialPeer = '', startWith = null }) {
  const [meInfo, setMeInfo] = useState(null);
  const [threads, setThreads] = useState([]);
  const [peerId, setPeerId] = useState(initialPeer);
  const [chat, setChat] = useState(null);
  const [text, setText] = useState('');
  const [about, setAbout] = useState(startWith?.about || '');
  const [sending, setSending] = useState(false);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const endRef = useRef(null);
  const lastCount = useRef(0);

  const loadThreads = useCallback(async () => {
    try {
      const t = await getStaffChatThreads();
      setThreads(t || []);
      onUnreadChange?.((t || []).reduce((a, x) => a + (x.unread || 0), 0));
    } catch (e) { setError(errMsg(e, 'Could not load chats')); }
  }, [onUnreadChange]);

  const loadChat = useCallback(async () => {
    if (!peerId) return;
    try {
      const c = await getStaffChat(peerId);
      setChat(c);
      if (c.messages.length !== lastCount.current) {
        lastCount.current = c.messages.length;
        setTimeout(() => endRef.current?.scrollIntoView({ block: 'end' }), 30);
      }
    } catch (e) { setError(errMsg(e, 'Could not open the chat')); setPeerId(''); }
  }, [peerId]);

  useEffect(() => { getStaffChatMe().then(setMeInfo).catch((e) => setError(errMsg(e, 'Team Chat is not available'))); loadThreads(); }, [loadThreads]);
  // Opened from a demo: straight to that person, or to the search when the name is not exact
  const startName = startWith?.name || '';
  useEffect(() => {
    if (!startName) return;
    const same = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
    getStaffChatDirectory().then((list) => {
      const hits = (list || []).filter((p) => same(p.name) === same(startName));
      if (hits.length === 1) setPeerId(hits[0].id);
      else { setQ(startName); setPicking(true); }
    }).catch((e) => setError(errMsg(e, 'Could not open the chat')));
  }, [startName]);
  useEffect(() => {
    if (!picking) return undefined;
    const t = setTimeout(() => { getStaffChatDirectory(q.trim()).then(setPeople).catch(() => setPeople([])); }, 250);
    return () => clearTimeout(t);
  }, [picking, q]);
  useEffect(() => {
    lastCount.current = 0;
    setChat(null);
    if (!peerId) return undefined;
    loadChat().then(loadThreads);
    const t = setInterval(() => { if (!document.hidden) { loadChat(); loadThreads(); } }, POLL_MS);
    return () => clearInterval(t);
  }, [peerId, loadChat, loadThreads]);
  useEffect(() => {
    if (peerId) return undefined;
    const t = setInterval(() => { if (!document.hidden) loadThreads(); }, 15000);
    return () => clearInterval(t);
  }, [peerId, loadThreads]);

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || !peerId) return;
    setSending(true);
    try { await sendStaffChat(peerId, body, about.trim()); setText(''); await loadChat(); loadThreads(); }
    catch (err) { setError(errMsg(err, 'Message not sent')); } finally { setSending(false); }
  };

  const founder = Boolean(meInfo?.founder);
  // Whom a non-founder can message, besides the founders
  const others = { hr: 'a trainer', training: 'an HR' }[meInfo?.side] || '';
  const filteredThreads = threads.filter((t) => !q.trim() || `${t.peer.name} ${subOf(t.peer)}`.toLowerCase().includes(q.trim().toLowerCase()));
  const rows = picking
    ? people.map((p) => ({ peer: p, last: null, unread: 0 }))
    : filteredThreads;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-[290px_1fr]" style={{ height }}>
      {/* Conversations */}
      <div className={`border-r border-slate-100 flex flex-col min-h-0 ${peerId ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-3 border-b border-slate-100 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={picking ? (founder || others ? 'Search by name, role or branch' : 'Search founders') : 'Search chats'}
              className="w-full pl-8 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:border-[var(--chat-bubble,#14b8a6)]" />
          </div>
          <button type="button" onClick={() => { setPicking((v) => !v); setQ(''); }}
            className="w-full text-xs font-bold py-2 rounded-xl bg-[var(--chat,#0f766e)] hover:bg-[var(--chat-hover,#115e59)] text-white cursor-pointer inline-flex items-center justify-center gap-1.5">
            {picking ? 'Back to chats' : <><Plus className="w-3.5 h-3.5" />{founder ? 'New chat with an employee' : others ? `Message ${others} or a founder` : 'Message a founder'}</>}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {error && <p className="m-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">{error}</p>}
          {rows.map((t) => (
            <button key={t.peer.id} type="button" onClick={() => { if (t.peer.id !== peerId && !(picking && startWith)) setAbout(''); setPeerId(t.peer.id); setPicking(false); setError(''); }}
              className={`w-full flex items-center gap-3 px-3 py-3 border-b border-slate-50 text-left cursor-pointer ${t.peer.id === peerId ? 'bg-[var(--chat-soft,#f0fdfa)]' : 'hover:bg-slate-50'}`}>
              <Avatar p={t.peer} />
              <span className="flex-1 min-w-0">
                <span className="flex justify-between gap-2"><b className="text-sm truncate inline-flex items-center gap-1">{t.peer.name}{t.peer.founder && <Crown className="w-3 h-3 text-amber-500" />}</b>{t.last && <span className="text-[10px] text-slate-400 shrink-0">{when(t.last.at)}</span>}</span>
                <span className="block text-[11px] text-slate-500 truncate">{t.last ? `${t.last.mine ? 'You: ' : ''}${t.last.text}` : subOf(t.peer)}</span>
              </span>
              {t.unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--chat,#0f766e)] text-white text-[10px] font-black flex items-center justify-center">{t.unread}</span>}
            </button>
          ))}
          {!picking && rows.length === 0 && <p className="text-xs text-slate-500 p-6 text-center">{founder ? 'No chats yet. Start one with any employee.' : others ? `No chats yet. Use the button above to message ${others}.` : 'No messages yet. Founders’ messages to you appear here.'}</p>}
          {picking && rows.length === 0 && <p className="text-xs text-slate-500 p-6 text-center">No one found.</p>}
        </div>
      </div>

      {/* Chat */}
      <div className={`flex flex-col min-h-0 ${peerId ? 'flex' : 'hidden md:flex'}`}>
        {!peerId ? (
          <div className="m-auto text-center p-6">
            <div className="text-3xl">💬</div>
            <p className="text-sm font-bold text-slate-700 mt-2">Team Chat</p>
            <p className="text-xs text-slate-500">{founder ? 'Message any ThoughtFlows employee directly. Students are not included.' : others ? `Private chat with ${others} or the founders. Only the two of you can read it.` : 'Private chat with the ThoughtFlows founders.'}</p>
          </div>
        ) : !chat ? <div className="m-auto text-xs text-slate-500">Loading…</div> : (
          <>
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
              <button type="button" onClick={() => setPeerId('')} className="md:hidden p-1.5 rounded-lg hover:bg-slate-100" aria-label="Back to chats"><ArrowLeft className="w-4 h-4" /></button>
              <Avatar p={chat.peer} size={36} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold truncate inline-flex items-center gap-1">{chat.peer.name}{chat.peer.founder && <Crown className="w-3.5 h-3.5 text-amber-500" />}</div>
                <div className="text-[11px] text-slate-500 truncate">{subOf(chat.peer)}</div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#f4f7f8]">
              {chat.messages.length === 0 && <p className="text-xs text-slate-500 text-center mt-8">Say hello 👋</p>}
              {chat.messages.map((m, i) => (
                <div key={m.id} className={`max-w-[78%] px-3 py-2 rounded-2xl text-sm ${m.mine ? 'ml-auto bg-[var(--chat-bubble,#0d9488)] text-white rounded-tr-sm' : 'bg-white border border-slate-200 rounded-tl-sm'}`}>
                  {m.about && m.about !== chat.messages[i - 1]?.about && <div className={`text-[11px] font-bold mb-1 pb-1 border-b break-words ${m.mine ? 'border-teal-500 text-teal-50' : 'border-slate-200 text-teal-800'}`}>About: {m.about}</div>}
                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                  <div className={`text-[10px] text-right mt-1 ${m.mine ? 'text-teal-100' : 'text-slate-400'}`}>{when(m.at)}{m.mine ? (m.read ? ' · Seen' : ' · Sent') : ''}</div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            {chat.canSend ? (
              <form onSubmit={send} className="border-t border-slate-100 p-3 space-y-2">
                <label className="flex items-center gap-2 text-[11px] font-bold text-slate-600">About
                  <input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={160} placeholder="Demo, student or topic (optional)"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-normal text-slate-800 focus:outline-none focus:border-[var(--chat-bubble,#14b8a6)]" />
                </label>
                <div className="flex gap-2">
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={4000} placeholder="Type a message"
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e); } }}
                  className="flex-1 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm resize-none focus:outline-none focus:border-[var(--chat-bubble,#14b8a6)]" />
                <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="px-4 rounded-xl bg-[var(--chat,#0f766e)] text-white disabled:opacity-50 cursor-pointer"><Send className="w-4 h-4" /></button>
                </div>
              </form>
            ) : <p className="text-xs text-slate-500 text-center p-3 border-t border-slate-100">{chat.reason || 'You can’t reply to this chat.'}</p>}
          </>
        )}
      </div>
    </div>
  );
}
