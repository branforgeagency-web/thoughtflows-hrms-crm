import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Send, ArrowLeft, Search, ShieldOff, Flag, X, ShieldAlert, Info } from 'lucide-react';
import SocialAvatar from './tfconnect/SocialAvatar';
import { getDmContacts, getDmThreads, getDmMessages, sendDm, toggleDmBlock, reportDm, reportDmStudent, searchDmStudents, getDmStatus } from '../services/api';

// Student Portal → TF Connect → Personal Messages: private one-to-one chat between students
// who are connected (one accepted the other's follow request — enforced by the server).
// Phone numbers stay private; either side can block; a reported message or
// student goes to ThoughtFlows management (and the reporter's HR), who can
// remove the message, warn the student or pause their messaging.

const POLL_MS = 3000; // open chat refreshes every 3 s (near real-time)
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
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState(null);
  const [found, setFound] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showRules, setShowRules] = useState(false);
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

  useEffect(() => { loadThreads(); getDmContacts().then(setContacts).catch(() => {}); getDmStatus().then(setStatus).catch(() => {}); }, [loadThreads]);
  // New chat: search every ThoughtFlows student (2+ letters); batchmates show when the box is empty
  useEffect(() => {
    if (!picking || q.trim().length < 2) { setFound([]); return undefined; }
    setSearching(true);
    const t = setTimeout(() => { searchDmStudents(q.trim()).then((r) => setFound(r || [])).catch(() => setFound([])).finally(() => setSearching(false)); }, 300);
    return () => clearTimeout(t);
  }, [picking, q]);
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
    if (!reason) { showToast?.('⚠ Choose what went wrong'); return; }
    try {
      if (report.kind === 'student') await reportDmStudent(peerId, reason, note);
      else await reportDm(report.id, note, reason);
      showToast?.('✓ Reported to ThoughtFlows management');
      setReport(null); setNote(''); setReason(''); loadChat();
    } catch (e) { showToast?.(`⚠ ${errMsg(e, 'Could not report')}`); }
  };
  const reasons = status?.reasons || { harassment: 'Harassment or bullying', abusive: 'Abusive or offensive language', sexual: 'Sexual or inappropriate content', spam: 'Spam, ads or repeated messages', fraud: 'Asking for money, fraud or fake jobs', other: 'Something else' };
  const canReportStudent = Boolean(chat?.messages?.some((m) => !m.mine));

  const list = threads.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()));
  const newPeople = q.trim().length >= 2
    ? found.filter((c) => !c.blocked)
    : contacts.filter((c) => !threads.some((t) => t.peerId === c.id) && !c.blocked);

  return (
    <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-[300px_1fr] h-[calc(100vh-220px)] min-h-[480px]">
      {/* Conversations */}
      <div className={`border-r border-slate-100 flex flex-col min-h-0 ${peerId ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-3 border-b border-slate-100 space-y-2">
          {status?.paused && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] font-bold text-rose-800 flex gap-1.5"><ShieldAlert className="w-4 h-4 shrink-0" />Your messaging is paused by management until {new Date(status.pausedUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}{status.pauseReason ? ` (${status.pauseReason})` : ''}. You can still read chats.</div>
          )}
          <div className="relative"><Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={picking ? 'Search your connections' : 'Search chats'} aria-label={picking ? 'Find a student' : 'Search chats'} className="w-full pl-8 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:border-[#483ec7]" /></div>
          <button type="button" onClick={() => { setPicking((v) => !v); setQ(''); }} className="w-full text-xs font-bold py-2 rounded-xl bg-[#0d9488] text-white cursor-pointer">{picking ? 'Back to chats' : '+ New chat with a connection'}</button>
          <button type="button" onClick={() => setShowRules(true)} className="w-full text-[10.5px] font-bold text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1 cursor-pointer"><Info className="w-3 h-3" />Chat rules & reporting</button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {picking && <p className="px-3 pt-2 text-[10.5px] font-bold text-slate-400 uppercase tracking-wide">{q.trim().length >= 2 ? (searching ? 'Searching…' : 'Your connections') : 'Your connections — students you follow or who follow you'}</p>}
          {(picking ? newPeople.map((c) => ({ peerId: c.id, name: c.name, photo: c.photo, gender: c.gender, branch: [c.course, c.batchmate ? 'Batchmate' : c.batch, c.branch].filter(Boolean).join(' · '), last: null, unread: 0 })) : list).map((t) => (
            <button key={t.peerId} type="button" onClick={() => { setPeerId(t.peerId); setPicking(false); }}
              className={`w-full flex items-center gap-3 px-3 py-3 border-b border-slate-50 text-left cursor-pointer ${t.peerId === peerId ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
              <SocialAvatar photo={t.photo} gender={t.gender} name={t.name} size={40} />
              <span className="flex-1 min-w-0">
                <span className="flex justify-between gap-2"><b className="text-sm truncate">{t.name}</b>{t.last && <span className="text-[10px] text-slate-400">{when(t.last.at)}</span>}</span>
                <span className="block text-[11px] text-slate-500 truncate">{t.last ? `${t.last.mine ? 'You: ' : ''}${t.last.text}` : t.branch}</span>
              </span>
              {t.unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#0d9488] text-white text-[10px] font-black flex items-center justify-center">{t.unread}</span>}
            </button>
          ))}
          {!picking && list.length === 0 && <p className="text-xs text-slate-500 p-6 text-center">No chats yet. Follow students in TF Connect → Network; once a request is accepted you can message them.</p>}
          {picking && !searching && newPeople.length === 0 && <p className="text-xs text-slate-500 p-6 text-center">{q.trim().length >= 2 ? 'No connection found with that name.' : 'No connections yet — send follow requests from TF Connect → Network.'}</p>}
        </div>
      </div>

      {/* Chat */}
      <div className={`flex flex-col min-h-0 ${peerId ? 'flex' : 'hidden md:flex'}`}>
        {!peerId ? (
          <div className="m-auto text-center p-6"><div className="text-3xl">💬</div><p className="text-sm font-bold text-slate-700 mt-2">Pick a chat</p><p className="text-xs text-slate-500">Message students you are connected with. Phone numbers stay hidden.</p><p className="text-[11px] text-slate-400 mt-1">Someone breaking the chat rules? Use Report — management reviews every report.</p></div>
        ) : !chat ? <div className="m-auto text-xs text-slate-500">Loading…</div> : (
          <>
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
              <button type="button" onClick={() => setPeerId('')} className="md:hidden p-1.5 rounded-lg hover:bg-slate-100" aria-label="Back to chats"><ArrowLeft className="w-4 h-4" /></button>
              <SocialAvatar photo={chat.peer.photo} gender={chat.peer.gender} name={chat.peer.name} size={36} />
              <div className="flex-1 min-w-0"><div className="text-sm font-bold truncate">{chat.peer.name}</div><div className="text-[11px] text-slate-500 truncate">{[chat.peer.batch, chat.peer.branch].filter(Boolean).join(' · ')}</div></div>
              <input value={msgQ} onChange={(e) => setMsgQ(e.target.value)} placeholder="Search chat..." aria-label="Search messages" className="hidden sm:block w-36 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs" />
              {canReportStudent && <button type="button" onClick={() => { setReason(''); setReport({ kind: 'student', name: chat.peer.name }); }} className="text-[11px] font-bold text-rose-600 px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 flex items-center gap-1 cursor-pointer"><Flag className="w-3.5 h-3.5" />Report</button>}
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
                    {!m.mine && !m.reported && <button type="button" onClick={() => { setReason(''); setReport({ ...m, kind: 'message' }); }} className="underline cursor-pointer flex items-center gap-0.5"><Flag className="w-2.5 h-2.5" />Report</button>}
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
            <h3 className="text-base font-bold">{report.kind === 'student' ? `Report ${report.name}` : 'Report this message'}</h3>
            {report.kind === 'student'
              ? <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">Management will see your recent conversation with this student.</p>
              : <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">“{report.text}”</p>}
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
              <option value="">What went wrong?</option>
              {Object.entries(reasons).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Anything else management should know? (optional)" className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs" />
            <p className="text-[11px] text-slate-500">ThoughtFlows management and your HR review it and can remove messages, warn the student or pause their messaging. The other student is not told who reported. You can also block them right away.</p>
            <button type="button" onClick={sendReport} disabled={!reason} className="w-full py-2.5 rounded-xl text-xs font-bold bg-rose-600 text-white cursor-pointer disabled:opacity-50">Report to management</button>
          </div>
        </div>
      )}

      {showRules && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setShowRules(false)}>
          <div className="bg-white rounded-3xl w-full max-w-md p-6 relative space-y-3" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setShowRules(false)} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
            <h3 className="text-base font-bold">Chat rules</h3>
            <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
              {(status?.rules || ['Be respectful — no abusive, offensive or sexual messages.', 'No harassment, threats or hate speech.', 'Never ask for or send money.']).map((r) => <li key={r}>{r}</li>)}
            </ul>
            <p className="text-[11px] text-slate-500">If someone breaks these rules, tap <b>Report</b> on their message or in the chat header. Management can remove messages, warn the student or pause their messaging. Use <b>Block</b> to stop them messaging you at once.</p>
            <p className="text-[11px] text-slate-500">You can hide yourself from search or stop new chats any time in My Account → Privacy.</p>
          </div>
        </div>
      )}
    </div>
  );
}
