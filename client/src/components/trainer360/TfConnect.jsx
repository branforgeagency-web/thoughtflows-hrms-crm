import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, Send, Users, Plus, ShieldCheck, AlertTriangle, Trash2, CheckCircle2, HelpCircle, Mic, Square, Paperclip, CalendarPlus, Flag, Globe2, Building2 } from 'lucide-react';
import {
  getConnectGroups, getConnectMessages, postConnectMessage, escalateConnectMessage, verifyConnectMessage,
  deleteConnectMessage, createConnectGroup, updateConnectGroup, getConnectEscalations, reportConnectMessage, uploadConnectFile, getDmContacts
} from '../../services/api';
import { Card, Btn, Pill, Empty, Tabs, Modal, useFlash, errOf, fmtWhen, inputCls, labelCls } from './ui';

// TF Connect — batch groups (every batch automatically) + study groups.
// Students ask questions; a trainer answers and marks the answer "verified"
// (pinned for the group). Unanswered questions can be escalated to the Head.

const POLL_MS = 15000;

export default function TfConnect({ asStudent = false, isLeader = false, myStudents = [] }) {
  const [groups, setGroups] = useState([]);
  const [active, setActive] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [verified, setVerified] = useState([]);
  const [text, setText] = useState('');
  const [isQuestion, setIsQuestion] = useState(asStudent);
  const [replyTo, setReplyTo] = useState(null);
  const [view, setView] = useState('chat');
  const [showNew, setShowNew] = useState(false);
  const [editGroup, setEditGroup] = useState(null);
  const [escalations, setEscalations] = useState([]);
  const [filter, setFilter] = useState('');
  const [msgQ, setMsgQ] = useState('');
  const [muted, setMuted] = useState(() => { try { return JSON.parse(localStorage.getItem('tf-connect-muted') || '{}'); } catch (_) { return {}; } });
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(null); // { rec, chunks, startedAt }
  const [recSecs, setRecSecs] = useState(0);
  const [showStudy, setShowStudy] = useState(false);
  const [contacts, setContacts] = useState([]);
  const fileRef = useRef(null);
  const [flash, flashNode] = useFlash();
  const endRef = useRef(null);

  const loadGroups = useCallback(async () => {
    try {
      const g = await getConnectGroups(asStudent);
      setGroups(g || []);
      setActive((cur) => cur || g?.[0]?.key || '');
    } catch (e) { flash(errOf(e, 'Could not load groups'), 'err'); }
  }, [asStudent, flash]);

  const loadMsgs = useCallback(async (scroll = false) => {
    if (!active) return;
    try {
      const r = await getConnectMessages(active, asStudent);
      setMsgs(r.messages || []); setVerified(r.verified || []);
      if (scroll) setTimeout(() => endRef.current?.scrollIntoView({ block: 'end' }), 50);
    } catch (e) { flash(errOf(e), 'err'); }
  }, [active, asStudent, flash]);

  useEffect(() => { loadGroups(); }, [loadGroups]);
  // Students build study groups from their batchmates
  useEffect(() => { if (asStudent) getDmContacts().then((l) => setContacts((l || []).filter((c) => !c.blocked).map((c) => ({ studentId: c.id, name: c.name, batchName: c.batch })))).catch(() => {}); }, [asStudent]);
  useEffect(() => { if (!recording) return undefined; const t = setInterval(() => setRecSecs(Math.round((Date.now() - recording.startedAt) / 1000)), 500); return () => clearInterval(t); }, [recording]);
  useEffect(() => { loadMsgs(true); const t = setInterval(() => loadMsgs(false), POLL_MS); return () => clearInterval(t); }, [loadMsgs]);
  useEffect(() => { if (view === 'escalations' && isLeader) getConnectEscalations().then(setEscalations).catch(() => {}); }, [view, isLeader]);

  const group = groups.find((g) => g.key === active);
  const byId = useMemo(() => new Map(msgs.map((m) => [m.id, m])), [msgs]);

  const send = async () => {
    const body = text.trim();
    if (!body || !active) return;
    setSending(true);
    try {
      await postConnectMessage({ group: active, text: body, isQuestion: asStudent && isQuestion && !replyTo, replyTo: replyTo?.id || '' }, asStudent);
      setText(''); setReplyTo(null);
      await loadMsgs(true); loadGroups();
    } catch (e) { flash(errOf(e), 'err'); }
    setSending(false);
  };

  const sendAttachment = async (file, extra = {}) => {
    if (!file || !active) return;
    setSending(true);
    try {
      const attachment = await uploadConnectFile(active, file, asStudent);
      await postConnectMessage({ group: active, text: text.trim(), attachment, ...extra }, asStudent);
      setText(''); await loadMsgs(true); loadGroups();
    } catch (e) { flash(errOf(e), 'err'); }
    setSending(false);
  };
  const startVoice = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm', 'audio/ogg', 'audio/mp4'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = (rec.mimeType || mime || 'audio/webm').split(';')[0];
        const blob = new Blob(chunks, { type });
        if (blob.size < 1500) { flash('Voice message too short', 'err'); return; }
        const file = new File([blob], `voice-${Date.now()}.${type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm'}`, { type });
        sendAttachment(file);
      };
      rec.start();
      setRecSecs(0);
      setRecording({ rec, startedAt: Date.now() });
    } catch (_) { flash('Allow microphone access to send a voice message', 'err'); }
  };
  const stopVoice = (send = true) => {
    if (!recording) return;
    if (!send) recording.rec.ondataavailable = null;
    if (!send) recording.rec.onstop = () => recording.rec.stream?.getTracks?.().forEach((t) => t.stop());
    try { recording.rec.stop(); } catch (_) { /* already stopped */ }
    setRecording(null);
  };
  const report = (m) => {
    const reason = window.prompt('Report this message to the trainers / Head of Trainer. Reason (optional):', '');
    if (reason === null) return;
    act(() => reportConnectMessage(m.id, reason, asStudent), 'Reported — the trainers will review it');
  };

  const act = async (fn, ok) => { try { await fn(); if (ok) flash(ok); loadMsgs(); loadGroups(); } catch (e) { flash(errOf(e), 'err'); } };

  const shown = groups.filter((g) => !filter || g.name.toLowerCase().includes(filter.toLowerCase()));
  const shownMsgs = msgs.filter((m) => !msgQ.trim() || `${m.senderName || ''} ${m.text || ''}`.toLowerCase().includes(msgQ.trim().toLowerCase()));
  const toggleMute = (key) => {
    const next = { ...muted, [key]: !muted[key] };
    if (!next[key]) delete next[key];
    setMuted(next);
    try { localStorage.setItem('tf-connect-muted', JSON.stringify(next)); } catch (_) {}
    flash(next[key] ? 'Group notifications muted' : 'Group notifications unmuted');
  };

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!asStudent ? (
          <Tabs value={view} onChange={setView} tabs={[
            { id: 'chat', label: 'Groups & chat' },
            ...(isLeader ? [{ id: 'escalations', label: 'Escalations' }] : [])
          ]} />
        ) : <div className="text-xs font-semibold text-slate-500">Batch groups, study groups & verified academic discussions</div>}
        <Btn tone="teal" onClick={() => setShowNew(true)}><Plus className="w-3.5 h-3.5" />New study group</Btn>
      </div>

      {view === 'escalations' ? (
        <Card title="Escalated questions" sub="Questions students or trainers escalated to the Head of Trainer">
          {escalations.length ? escalations.map((m) => (
            <div key={m.id} className="py-2.5 border-b border-sky-50 last:border-0">
              <div className="flex flex-wrap items-center gap-2 text-xs"><b className="text-slate-800">{m.senderName}</b><Pill tone="blue">{m.groupName}</Pill>{m.answered ? <Pill tone="green">Answered</Pill> : <Pill tone="red">Open</Pill>}<span className="text-[10.5px] text-slate-400">{fmtWhen(m.escalatedAt)} · by {m.escalatedBy}</span></div>
              <p className="text-xs text-slate-700 mt-1 whitespace-pre-wrap">{m.text}</p>
              {m.escalationNote && <p className="text-[11px] text-amber-700 mt-0.5">Note: {m.escalationNote}</p>}
              <Btn tone="light" className="mt-1.5" onClick={() => { setActive(m.groupKey); setView('chat'); }}>Open group</Btn>
            </div>
          )) : <Empty>No escalations.</Empty>}
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr_260px] gap-4">
          {/* Groups */}
          <Card className="!p-3">
            <input className={`${inputCls} mb-2`} placeholder="Find a group" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="space-y-1 max-h-[60vh] overflow-y-auto">
              {shown.length ? shown.map((g) => (
                <button key={g.key} type="button" onClick={() => { setActive(g.key); setReplyTo(null); }}
                  className={`w-full text-left px-3 py-2 rounded-xl border cursor-pointer ${active === g.key ? 'bg-sky-50 border-sky-300' : 'border-transparent hover:bg-slate-50'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800 truncate">{g.type === 'batch' ? <Users className="w-3.5 h-3.5 text-sky-600 shrink-0" /> : g.type === 'branch' ? <Building2 className="w-3.5 h-3.5 text-teal-600 shrink-0" /> : g.type === 'course' ? <Globe2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" /> : <MessageSquare className="w-3.5 h-3.5 text-violet-600 shrink-0" />}{g.name}</span>
                    {g.openQuestions > 0 && <span className="text-[10px] font-black px-1.5 rounded-md bg-amber-100 text-amber-800">{g.openQuestions}?</span>}
                  </div>
                  <div className="text-[10.5px] text-slate-400 truncate mt-0.5">{g.last ? `${g.last.senderName}: ${g.last.text}` : ({ batch: 'Batch group', branch: 'Branch-wise group', course: 'All India community' }[g.type] || 'Study group')}</div>
                </button>
              )) : <Empty>No groups yet.</Empty>}
            </div>
          </Card>

          {/* Chat */}
          <Card className="!p-0 flex flex-col min-h-[60vh]">
            <div className="px-4 py-3 border-b border-sky-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-extrabold text-slate-900">{group?.name || 'Pick a group'}</div>
                <div className="text-[10.5px] text-slate-500">{group ? `${{ batch: 'Batch group', branch: 'Branch-wise group', course: 'All India community · students, trainers & alumni' }[group.type] || 'Study group'}${group.members ? ` · ${group.members} students` : ''}` : ''}</div>
              </div>
              <div className="flex items-center gap-2">
                {group && (
                  <>
                    <input value={msgQ} onChange={(e) => setMsgQ(e.target.value)} placeholder="Search messages..." aria-label="Search group messages" className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs w-36" />
                    <button type="button" onClick={() => toggleMute(group.key)} className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${muted[group.key] ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-white text-slate-600 border-slate-200'}`}>
                      {muted[group.key] ? 'Muted' : 'Mute'}
                    </button>
                  </>
                )}
                {group?.type === 'study' && group.canEdit && <Btn tone="light" onClick={() => setEditGroup(group)}>Members</Btn>}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 max-h-[55vh]">
              {shownMsgs.length ? shownMsgs.map((m) => {
                const mine = !asStudent && m.senderType === 'trainer';
                const parent = m.replyTo ? byId.get(m.replyTo) : null;
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3 py-2 border ${m.verified ? 'bg-emerald-50 border-emerald-200' : m.senderType === 'trainer' ? 'bg-sky-50 border-sky-100' : 'bg-white border-slate-200'}`}>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        <b className={m.senderType === 'trainer' ? 'text-sky-800' : 'text-slate-800'}>{m.senderName}</b>
                        {m.senderType === 'trainer' && <Pill tone="blue">Trainer</Pill>}
                        {m.isQuestion && <Pill tone={m.answered ? 'green' : 'amber'}><HelpCircle className="w-3 h-3" />{m.answered ? 'Answered' : 'Question'}</Pill>}
                        {m.verified && <Pill tone="green"><ShieldCheck className="w-3 h-3" />Verified by {m.verifiedBy}</Pill>}
                        {m.escalated && <Pill tone="red">Escalated</Pill>}
                        <span className="text-slate-400">{fmtWhen(m.at)}</span>
                      </div>
                      {parent && <div className="mt-1 text-[10.5px] text-slate-500 border-l-2 border-sky-300 pl-2 truncate">↪ {parent.senderName}: {parent.text}</div>}
                      {m.studySession && !m.deleted ? (
                        <div className="mt-1 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2">
                          <div className="text-xs font-extrabold text-violet-900">📚 Group study: {m.studySession.title}</div>
                          {m.studySession.at && <div className="text-[11px] text-violet-800">{new Date(m.studySession.at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>}
                          {m.studySession.link && <a href={m.studySession.link} target="_blank" rel="noreferrer" className="inline-block mt-1 px-2.5 py-1 rounded-lg bg-violet-600 text-white text-[11px] font-bold">Join study session</a>}
                        </div>
                      ) : (
                        <p className={`text-xs mt-1 whitespace-pre-wrap ${m.deleted ? 'italic text-slate-400' : 'text-slate-800'}`}>{m.deleted ? 'Message removed' : m.text}</p>
                      )}
                      {m.file && !m.deleted && (
                        /^audio\//.test(m.file.mime || '') ? <audio controls preload="none" src={m.file.url} className="mt-1.5 h-9 max-w-[260px]" />
                          : /^image\//.test(m.file.mime || '') ? <a href={m.file.url} target="_blank" rel="noreferrer"><img src={m.file.url} alt={m.file.name} className="mt-1.5 max-h-48 rounded-lg border border-slate-200" /></a>
                            : <a href={m.file.url} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 hover:underline"><Paperclip className="w-3 h-3" />{m.file.name}</a>
                      )}
                      {!m.deleted && (
                        <div className="flex flex-wrap gap-2 mt-1.5 text-[10.5px] font-bold">
                          {m.isQuestion && <button type="button" className="text-sky-700 hover:underline cursor-pointer" onClick={() => { setReplyTo(m); setIsQuestion(false); }}>Answer</button>}
                          {!asStudent && !m.isQuestion && m.senderType === 'trainer' && (
                            <button type="button" className="text-emerald-700 hover:underline cursor-pointer" onClick={() => act(() => verifyConnectMessage(m.id, !m.verified), m.verified ? 'Unpinned' : 'Marked verified')}>{m.verified ? 'Unverify' : 'Mark verified answer'}</button>
                          )}
                          {m.isQuestion && !m.answered && !m.escalated && (
                            <button type="button" className="text-rose-700 hover:underline cursor-pointer" onClick={() => { const note = window.prompt('Escalate to the Head of Trainer. Add a note (optional):', ''); if (note !== null) act(() => escalateConnectMessage(m.id, note, asStudent), 'Escalated'); }}>Escalate</button>
                          )}
                          <button type="button" className="text-slate-400 hover:text-amber-700 cursor-pointer inline-flex items-center gap-0.5" title="Report this message" onClick={() => report(m)}><Flag className="w-3 h-3" />Report</button>
                          {!asStudent && m.reports > 0 && <Pill tone="red">Reported ×{m.reports}</Pill>}
                          {!asStudent && <button type="button" className="text-slate-400 hover:text-rose-600 cursor-pointer" title="Remove" onClick={() => { if (window.confirm('Remove this message?')) act(() => deleteConnectMessage(m.id), 'Removed'); }}><Trash2 className="w-3 h-3" /></button>}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }) : <Empty>{group ? 'No messages yet — start the conversation.' : 'Pick a group on the left.'}</Empty>}
              <div ref={endRef} />
            </div>
            {group && (
              <div className="border-t border-sky-100 p-3">
                {replyTo && (
                  <div className="flex items-center justify-between text-[11px] bg-sky-50 border border-sky-100 rounded-lg px-2 py-1 mb-2">
                    <span className="truncate">Answering <b>{replyTo.senderName}</b>: {replyTo.text}</span>
                    <button type="button" className="text-slate-500 cursor-pointer" onClick={() => setReplyTo(null)}>×</button>
                  </div>
                )}
                {recording && (
                  <div className="flex items-center justify-between gap-2 mb-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700">
                    <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />Recording voice… {recSecs}s</span>
                    <span className="flex gap-2"><button type="button" className="underline cursor-pointer" onClick={() => stopVoice(false)}>Cancel</button><button type="button" className="px-2 py-0.5 rounded bg-rose-600 text-white cursor-pointer" onClick={() => stopVoice(true)}>Send</button></span>
                  </div>
                )}
                <div className="flex gap-2">
                  <div className="flex flex-col gap-1 self-end">
                    <input ref={fileRef} type="file" className="hidden" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,image/*,audio/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) sendAttachment(f); }} />
                    <button type="button" title="Share a file / image / study material" disabled={sending} onClick={() => fileRef.current?.click()} className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"><Paperclip className="w-3.5 h-3.5 text-slate-600" /></button>
                    {recording ? (
                      <button type="button" title="Stop & send" onClick={() => stopVoice(true)} className="p-2 rounded-lg bg-rose-600 text-white cursor-pointer"><Square className="w-3.5 h-3.5" /></button>
                    ) : (
                      <button type="button" title="Voice message" disabled={sending} onClick={startVoice} className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"><Mic className="w-3.5 h-3.5 text-slate-600" /></button>
                    )}
                  </div>
                  <textarea rows={2} className={`${inputCls} resize-none`} placeholder={asStudent ? 'Ask your doubt or write to the group…' : replyTo ? 'Write the answer…' : 'Write to the group…'} value={text}
                    onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
                  <Btn onClick={send} disabled={sending || !text.trim()} className="self-end"><Send className="w-3.5 h-3.5" />Send</Btn>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
                  {asStudent && !replyTo ? (
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                      <input type="checkbox" checked={isQuestion} onChange={(e) => setIsQuestion(e.target.checked)} />This is a question for the trainer
                    </label>
                  ) : <span />}
                  <button type="button" onClick={() => setShowStudy(true)} className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 hover:underline cursor-pointer"><CalendarPlus className="w-3.5 h-3.5" />Plan a group study session</button>
                </div>
              </div>
            )}
          </Card>

          {/* Verified answers */}
          <Card title="Verified answers" sub="Pinned by trainers for this group" className="!p-4">
            <div className="space-y-2 max-h-[55vh] overflow-y-auto">
              {verified.length ? verified.map((m) => {
                const q = m.replyTo ? byId.get(m.replyTo) : null;
                return (
                  <div key={m.id} className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
                    {q && <div className="text-[10.5px] font-bold text-slate-600 mb-1">Q: {q.text}</div>}
                    <div className="text-xs text-slate-800 whitespace-pre-wrap">{m.text}</div>
                    <div className="text-[10px] text-emerald-700 font-bold mt-1 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />{m.verifiedBy}</div>
                  </div>
                );
              }) : <Empty>No verified answers yet.</Empty>}
            </div>
            {asStudent && <p className="text-[10.5px] text-slate-400 mt-3 flex items-start gap-1"><AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />Unanswered question? Use Escalate under it to reach the Head of Trainer.</p>}
          </Card>
        </div>
      )}

      {showStudy && (
        <StudyForm onClose={() => setShowStudy(false)} onSave={async (ss) => {
          try { await postConnectMessage({ group: active, text: '', studySession: ss }, asStudent); setShowStudy(false); flash('Study session shared with the group'); loadMsgs(true); loadGroups(); } catch (e) { flash(errOf(e), 'err'); }
        }} />
      )}
      {showNew && (
        <GroupForm title="New study group" students={asStudent ? contacts : myStudents} onClose={() => setShowNew(false)}
          onSave={async (d) => { try { const g = await createConnectGroup(d, asStudent); setShowNew(false); flash('Study group created'); await loadGroups(); setActive(`study:${g._id}`); } catch (e) { flash(errOf(e), 'err'); } }} />
      )}
      {editGroup && (
        <GroupForm title={`Members · ${editGroup.name}`} students={myStudents} initial={editGroup} onClose={() => setEditGroup(null)}
          onArchive={async () => { if (!window.confirm('Close this study group?')) return; try { await updateConnectGroup(editGroup.key.split(':')[1], { active: false }); setEditGroup(null); setActive(''); loadGroups(); } catch (e) { flash(errOf(e), 'err'); } }}
          onSave={async (d) => { try { await updateConnectGroup(editGroup.key.split(':')[1], d); setEditGroup(null); flash('Saved'); loadGroups(); } catch (e) { flash(errOf(e), 'err'); } }} />
      )}
    </div>
  );
}

function GroupForm({ title, students, initial, onClose, onSave, onArchive }) {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [sel, setSel] = useState(new Set(initial?.memberIds || []));
  const [q, setQ] = useState('');
  const keyOf = (s) => String(s.studentId || s._id);
  const list = students.filter((s) => !q || `${s.name} ${s.studentId} ${s.batchName || ''}`.toLowerCase().includes(q.toLowerCase()));
  const toggle = (k) => setSel((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-3">
        {!initial && (<div><label className={labelCls}>Group name</label><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CPT Modifiers study group" /></div>)}
        <div><label className={labelCls}>Description</label><input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this group is for" /></div>
        <div>
          <label className={labelCls}>Students ({sel.size} selected)</label>
          <input className={`${inputCls} mb-2`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-60 overflow-y-auto border border-sky-100 rounded-xl divide-y divide-sky-50">
            {list.length ? list.map((s) => (
              <label key={keyOf(s)} className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-sky-50/50">
                <input type="checkbox" checked={sel.has(keyOf(s))} onChange={() => toggle(keyOf(s))} />
                <span className="font-semibold text-slate-800">{s.name}</span><span className="text-slate-400">{s.batchName || s.course}</span>
              </label>
            )) : <div className="p-3 text-xs text-slate-500">No students.</div>}
          </div>
        </div>
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {onArchive ? <Btn tone="danger" onClick={onArchive}>Close group</Btn> : <span />}
          <Btn tone="teal" disabled={!initial && !name.trim()} onClick={() => onSave({ ...(initial ? {} : { name }), description, studentIds: [...sel] })}>Save</Btn>
        </div>
      </div>
    </Modal>
  );
}

function StudyForm({ onClose, onSave }) {
  const [title, setTitle] = useState('');
  const [at, setAt] = useState('');
  const [link, setLink] = useState('');
  return (
    <Modal title="Plan a group study session" onClose={onClose}>
      <div className="space-y-3">
        <div><label className={labelCls}>Topic</label><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. ICD-10 Chapter 4 revision" maxLength={120} /></div>
        <div><label className={labelCls}>Date & time</label><input type="datetime-local" className={inputCls} value={at} onChange={(e) => setAt(e.target.value)} /></div>
        <div><label className={labelCls}>Meeting link (optional, https://)</label><input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/…" /></div>
        <div className="flex justify-end"><Btn tone="teal" disabled={!title.trim()} onClick={() => onSave({ title: title.trim(), at: at ? new Date(at).toISOString() : null, link: link.trim() })}>Share with the group</Btn></div>
      </div>
    </Modal>
  );
}
