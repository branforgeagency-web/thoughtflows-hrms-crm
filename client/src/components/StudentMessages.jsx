import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Send, ArrowLeft, Search, ShieldOff, Flag, X } from 'lucide-react';
import { getDmContacts, getDmThreads, getDmMessages, sendDm, toggleDmBlock, reportDm } from '../services/api';

// Student Portal → Messages: private one-to-one chat with batchmates.
// Phone numbers stay private; either side can block; a reported message goes
// to the reporter's HR, who can remove it.

const POLL_MS = 6000;
const errMsg = (e, f) => e?.response?.data?.error || e?.message || f;
const initials = (n = '') => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'S';
const when = (d) => {
  const t = new Date(d);
  const today = new Date().toDateString() === t.toDateString();
  return today ? t.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export default function StudentMessages({ initialPeer, onConsumePeer, onUnreadChange, showToast }) {
  const [threads, setThreads] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [peerId, setPeerId] = useState(initialPeer || '');
  const [chat, setChat] = useState(null);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [msgQ, setMsgQ] = useState('');
  const [reactions, setReactions] = useState(() => { try { return JSON.parse(localStorage.getItem('tf-dm-reactions') || '{}'); } catch (_) { return {}; } });
  const [picking, setPicking] = useState(false);
  const [report, setReport] = useState(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);
  const lastCount = useRef(0);

  const loadThreads = useCallback(async () => {
    try {
      const t = await getDmThreads();
      setThreads(t || []);
      onUnreadChange?.((t || []).reduce((a, x) => a + (x.unread || 0), 0));
    } catch (_) { /* keep last list */ }
  }, [onUnreadChange]);

  const loadChat = useCallback(async () => {
    if (!peerId) return;
    try {
      const c = await getDmMessages(peerId);
      setChat(c);
      if (c.messages.length !== lastCount.current) {
        lastCount.current = c.messages.length;
        setTimeout(() => endRef.current?.scrollIntoView({ block: 'end' }), 30);
      }
    } catch (e) { showToast?.(`⚠ ${errMsg(e, 'Could not open the chat')}`); setPeerId(''); }
  }, [peerId, showToast]);

  useEffect(() => { loadThreads(); getDmContacts().then(setContacts).catch(() => {}); }, [loadThreads]);
  useEffect(() => { if (initialPeer) { setPeerId(initialPeer); onConsumePeer?.(); } }, [initialPeer, onConsumePeer]);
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
    const t = setInterval(() => { if (!document.hidden) loadThreads(); }, 20000);
    return () => clearInterval(t);
  }, [peerId, loadThreads]);

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || !peerId) return;
    setSending(true);
    try {
      await sendDm(peerId, body);
      setText('');
      await loadChat();
      loadThreads();
    } catch (err) { showToast?.(`⚠ ${errMsg(err, 'Message not sent')}`); } finally { setSending(false); }
  };
  const block = async () => {
    try {
      const r = await toggleDmBlock(peerId);
      showToast?.(r.blocked ? 'Blocked. They can no longer message you.' : 'Unblocked');
      loadChat(); loadThreads();
    } catch (e) { showToast?.(`⚠ ${errMsg(e, 'Could not update')}`); }
  };
  const sendReport = async () => {
    try {
      await reportDm(report.id, note);
      showToast?.('✓ Reported to your HR');
      setReport(null); setNote(''); loadChat();
    } catch (e) { showToast?.(`⚠ ${errMsg(e, 'Could not report')}`); }
  };

  const list = threads.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()));
  const newPeople = contacts.filter((c) => !threads.some((t) => t.peerId === c.id) && c.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-[300px_1fr] h-[calc(100vh-220px)] min-h-[480px]">
      {/* Conversations */}
      <div className={`border-r border-slate-100 flex flex-col min-h-0 ${peerId ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-3 border-b border-slate-100 space-y-2">
          <div className="relative"><Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search chats" className="w-full pl-8 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:border-[#483ec7]" /></div>
          <button type="button" onClick={() => setPicking((v) => !v)} className="w-full text-xs font-bold py-2 rounded-xl bg-[#0d9488] text-white cursor-pointer">{picking ? 'Back to chats' : '+ New chat with a batchmate'}</button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {(picking ? newPeople.map((c) => ({ peerId: c.id, name: c.name, branch: c.branch, last: null, unread: 0 })) : list).map((t) => (
            <button key={t.peerId} type="button" onClick={() => { setPeerId(t.peerId); setPicking(false); }}
              className={`w-full flex items-center gap-3 px-3 py-3 border-b border-slate-50 text-left cursor-pointer ${t.peerId === peerId ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
              <span className="w-10 h-10 rounded-full bg-indigo-50 text-[#483ec7] font-black text-xs flex items-center justify-center flex-shrink-0">{initials(t.name)}</span>
              <span className="flex-1 min-w-0">
                <span className="flex justify-between gap-2"><b className="text-sm truncate">{t.name}</b>{t.last && <span className="text-[10px] text-slate-400">{when(t.last.at)}</span>}</span>
                <span className="block text-[11px] text-slate-500 truncate">{t.last ? `${t.last.mine ? 'You: ' : ''}${t.last.text}` : t.branch}</span>
              </span>
              {t.unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#0d9488] text-white text-[10px] font-black flex items-center justify-center">{t.unread}</span>}
            </button>
          ))}
          {!picking && list.length === 0 && <p className="text-xs text-slate-500 p-6 text-center">No chats yet. Start one with a batchmate.</p>}
          {picking && newPeople.length === 0 && <p className="text-xs text-slate-500 p-6 text-center">No more batchmates available to message.</p>}
        </div>
      </div>

      {/* Chat */}
      <div className={`flex flex-col min-h-0 ${peerId ? 'flex' : 'hidden md:flex'}`}>
        {!peerId ? (
          <div className="m-auto text-center p-6"><div className="text-3xl">💬</div><p className="text-sm font-bold text-slate-700 mt-2">Pick a chat</p><p className="text-xs text-slate-500">Message your batchmates privately. Phone numbers stay hidden.</p></div>
        ) : !chat ? <div className="m-auto text-xs text-slate-500">Loading…</div> : (
          <>
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
              <button type="button" onClick={() => setPeerId('')} className="md:hidden p-1.5 rounded-lg hover:bg-slate-100" aria-label="Back to chats"><ArrowLeft className="w-4 h-4" /></button>
              <span className="w-9 h-9 rounded-full bg-indigo-50 text-[#483ec7] font-black text-xs flex items-center justify-center">{initials(chat.peer.name)}</span>
              <div className="flex-1 min-w-0"><div className="text-sm font-bold truncate">{chat.peer.name}</div><div className="text-[11px] text-slate-500 truncate">{[chat.peer.batch, chat.peer.branch].filter(Boolean).join(' · ')}</div></div>
              <input value={msgQ} onChange={(e) => setMsgQ(e.target.value)} placeholder="Search chat..." aria-label="Search messages" className="hidden sm:block w-36 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs" />
              <button type="button" onClick={block} className="text-[11px] font-bold text-slate-600 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center gap-1 cursor-pointer"><ShieldOff className="w-3.5 h-3.5" />{chat.iBlocked ? 'Unblock' : 'Block'}</button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#f4f6fb]">
              {chat.messages.length === 0 && <p className="text-xs text-slate-500 text-center mt-8">Say hello 👋</p>}
              {chat.messages.filter((m) => !msgQ.trim() || m.text.toLowerCase().includes(msgQ.trim().toLowerCase())).map((m) => (
                <div key={m.id} className={`max-w-[78%] px-3 py-2 rounded-2xl text-sm ${m.mine ? 'ml-auto bg-teal-50 rounded-tr-sm' : 'bg-white border border-slate-200 rounded-tl-sm'}`}>
                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                  <div className="text-[10px] text-slate-400 text-right mt-1 flex items-center justify-end gap-2">
                    <span className="inline-flex gap-1 mr-auto">
                      {['👍', '❤️', '💡'].map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            const next = { ...reactions, [m.id]: reactions[m.id] === em ? '' : em };
                            setReactions(next);
                            try { localStorage.setItem('tf-dm-reactions', JSON.stringify(next)); } catch (_) {}
                          }}
                          className={`text-[11px] px-1 rounded cursor-pointer ${reactions[m.id] === em ? 'bg-amber-100' : 'opacity-50 hover:opacity-100'}`}
                        >
                          {em}
                        </button>
                      ))}
                    </span>
                    {!m.mine && !m.reported && <button type="button" onClick={() => setReport(m)} className="underline cursor-pointer flex items-center gap-0.5"><Flag className="w-2.5 h-2.5" />Report</button>}
                    {m.reported && <span className="text-rose-500">Reported</span>}
                    <span>{when(m.at)}{m.mine ? (m.read ? ' · Seen' : ' · Sent') : ''}</span>
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            {chat.canSend ? (
              <form onSubmit={send} className="flex gap-2 p-3 border-t border-slate-100">
                <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Type a message" aria-label="Message" autoComplete="off" className="flex-1 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-[#483ec7]" />
                <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="px-4 rounded-xl bg-[#0d9488] text-white disabled:opacity-50 cursor-pointer"><Send className="w-4 h-4" /></button>
              </form>
            ) : <p className="text-xs text-slate-500 text-center p-3 border-t border-slate-100">{chat.reason || 'You can’t reply to this chat.'}</p>}
          </>
        )}
      </div>

      {report && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setReport(null)}>
          <div className="bg-white rounded-3xl w-full max-w-md p-6 relative space-y-3" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setReport(null)} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
            <h3 className="text-base font-bold">Report this message</h3>
            <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">“{report.text}”</p>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What's wrong? (optional)" className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs" />
            <p className="text-[11px] text-slate-500">Your HR sees the message and can remove it. You can also block the sender.</p>
            <button type="button" onClick={sendReport} className="w-full py-2.5 rounded-xl text-xs font-bold bg-rose-600 text-white cursor-pointer">Report to HR</button>
          </div>
        </div>
      )}
    </div>
  );
}
