import React, { useEffect, useRef, useState } from 'react';
import { NotebookPen, X, Clock, Download, Check, Loader2, Trash2, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { getMyClassNotes, saveMyClassNote, deleteMyClassNote } from '../services/api';

const fileSafe = (v) => String(v || 'class').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);
const dayText = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function downloadNote({ text, batch, topic, classDate, trainerName }) {
  const header = `${topic || 'Class notes'}\n${[batch, trainerName, dayText(classDate)].filter(Boolean).join(' · ')}\n\n`;
  const blob = new Blob([header + (text || '')], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `notes_${fileSafe(batch)}_${fileSafe(topic)}_${classDate ? new Date(classDate).toISOString().slice(0, 10) : ''}.txt`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Side panel inside the live class: private notes, saved automatically as you type
export function LiveClassNotesPanel({ sessionId, batch, topic, trainerName, startedAt, onClose }) {
  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState('idle'); // idle | saving | saved | error
  const [error, setError] = useState('');
  const timer = useRef(null);
  const latest = useRef('');
  const areaRef = useRef(null);
  const dirty = useRef(false); // typed but not saved yet

  useEffect(() => {
    let cancelled = false;
    getMyClassNotes({ sessionId })
      .then((d) => { if (!cancelled) { const t = d?.notes?.[0]?.text || ''; setText(t); latest.current = t; } })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [sessionId]);

  const save = async (value) => {
    setState('saving');
    try {
      await saveMyClassNote(sessionId, value);
      if (latest.current === value) { setState('saved'); dirty.current = false; }
      setError('');
    } catch (e) {
      setState('error');
      setError(e?.response?.data?.error || 'Not saved — check your internet');
    }
  };
  const onChange = (v) => {
    setText(v);
    latest.current = v;
    dirty.current = true;
    setState('idle');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(v), 1200);
  };
  // Save anything pending when the panel closes / the class ends
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (loaded && dirty.current) saveMyClassNote(sessionId, latest.current).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, sessionId]);

  const stampTime = () => {
    const mins = startedAt ? Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 60000)) : null;
    const now = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    const stamp = `[${now}${mins != null ? ` · ${mins} min into class` : ''}] `;
    const el = areaRef.current;
    const pos = el ? el.selectionStart : text.length;
    const before = text.slice(0, pos);
    const next = `${before}${before && !before.endsWith('\n') ? '\n' : ''}${stamp}${text.slice(pos)}`;
    onChange(next);
    setTimeout(() => { if (el) { el.focus(); const p = next.length - text.slice(pos).length; el.setSelectionRange(p, p); } }, 0);
  };

  return (
    <div className="h-full flex flex-col bg-[#0b1a22] text-white border-l border-[#1b3446]">
      <div className="px-3 py-2.5 border-b border-[#1b3446] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-sm"><NotebookPen className="w-4 h-4 text-amber-300" />My Notes</div>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-slate-400 min-w-[52px] text-right">
            {state === 'saving' ? <span className="inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />Saving</span>
              : state === 'saved' ? <span className="inline-flex items-center gap-1 text-emerald-300"><Check className="w-3 h-3" />Saved</span>
                : state === 'error' ? <span className="text-rose-300">Not saved</span> : ''}
          </span>
          <button type="button" onClick={stampTime} title="Add the current time" className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"><Clock className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => downloadNote({ text, batch, topic, trainerName, classDate: startedAt })} title="Download as a text file" className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"><Download className="w-3.5 h-3.5" /></button>
          {onClose && <button type="button" onClick={onClose} title="Hide notes" className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"><X className="w-3.5 h-3.5" /></button>}
        </div>
      </div>
      <textarea
        ref={areaRef}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        disabled={!loaded}
        placeholder={loaded ? 'Type your notes here while the class goes on…\n\nThey are private to you and saved automatically. Find them later in Classes → My Class Notes.' : 'Loading your notes…'}
        className="flex-1 w-full resize-none bg-transparent p-3 text-[13px] leading-relaxed text-white outline-none placeholder:text-slate-500"
      />
      {error && <div className="px-3 py-1.5 text-[11px] text-rose-300 border-t border-[#1b3446]">{error}</div>}
    </div>
  );
}

// "My Class Notes" list (Classes page): every class's notes — read, edit, download, delete
export default function MyClassNotes() {
  const [notes, setNotes] = useState(null);
  const [open, setOpen] = useState('');
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const load = () => getMyClassNotes().then((d) => setNotes(d?.notes || [])).catch((e) => setError(e?.response?.data?.error || e.message));
  useEffect(() => { load(); }, []);

  const list = (notes || []).filter((n) => {
    const q = search.trim().toLowerCase();
    return !q || `${n.topic} ${n.batch} ${n.trainerName} ${n.text}`.toLowerCase().includes(q);
  });

  const saveEdit = async (n) => {
    setBusy(n.sessionId);
    try {
      await saveMyClassNote(n.sessionId, drafts[n.sessionId]);
      setNotes((prev) => prev.map((x) => (x.sessionId === n.sessionId ? { ...x, text: drafts[n.sessionId], updatedAt: new Date().toISOString() } : x)));
      setDrafts((d) => { const c = { ...d }; delete c[n.sessionId]; return c; });
    } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setBusy(''); }
  };
  const remove = async (n) => {
    if (!window.confirm('Delete these notes? This cannot be undone.')) return;
    setBusy(n.sessionId);
    try { await deleteMyClassNote(n.sessionId); setNotes((prev) => prev.filter((x) => x.sessionId !== n.sessionId)); } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setBusy(''); }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs text-left">
      <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-white grid place-items-center"><NotebookPen className="w-5 h-5" /></div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">My Class Notes</h3>
            <p className="text-xs text-slate-500">Notes you typed during live classes — private to you</p>
          </div>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search notes" className="pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl outline-none w-full sm:w-56" />
        </div>
      </div>
      {error && <div className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
      <div className="divide-y divide-slate-100">
        {notes === null && <div className="p-8 text-center text-xs text-slate-400">Loading…</div>}
        {notes && !list.length && <div className="p-8 text-center text-xs text-slate-400">{notes.length ? 'No notes match your search.' : 'No notes yet. Open "My Notes" inside a live class to start taking notes.'}</div>}
        {list.map((n) => {
          const isOpen = open === n.sessionId;
          const editing = drafts[n.sessionId] !== undefined;
          return (
            <div key={n.sessionId} className="p-4">
              <button type="button" onClick={() => setOpen(isOpen ? '' : n.sessionId)} className="w-full flex items-center justify-between gap-3 text-left cursor-pointer">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 truncate">{n.topic || 'Class'}</div>
                  <div className="text-[11px] text-slate-500">{[n.batch, n.trainerName, dayText(n.classDate)].filter(Boolean).join(' · ')}</div>
                  {!isOpen && <div className="text-xs text-slate-600 mt-1 line-clamp-2">{(n.text || '').slice(0, 220) || <em className="text-slate-400">Empty</em>}</div>}
                </div>
                {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
              </button>
              {isOpen && (
                <div className="mt-3 space-y-2">
                  {editing ? (
                    <textarea rows={12} value={drafts[n.sessionId]} onChange={(e) => setDrafts((d) => ({ ...d, [n.sessionId]: e.target.value }))} className="w-full p-3 text-[13px] leading-relaxed border border-slate-200 rounded-xl outline-none focus:border-amber-400" />
                  ) : (
                    <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-slate-800 bg-amber-50/40 border border-amber-100 rounded-xl p-3">{n.text || 'Empty'}</pre>
                  )}
                  <div className="flex flex-wrap gap-2 text-xs">
                    {editing ? (
                      <>
                        <button type="button" onClick={() => saveEdit(n)} disabled={busy === n.sessionId} className="px-3 py-1.5 rounded-lg bg-[#0e6977] text-white font-bold cursor-pointer disabled:opacity-60">Save</button>
                        <button type="button" onClick={() => setDrafts((d) => { const c = { ...d }; delete c[n.sessionId]; return c; })} className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold cursor-pointer">Cancel</button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setDrafts((d) => ({ ...d, [n.sessionId]: n.text || '' }))} className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold cursor-pointer">Edit</button>
                    )}
                    <button type="button" onClick={() => downloadNote(n)} className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold cursor-pointer inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" />Download</button>
                    <button type="button" onClick={() => remove(n)} disabled={busy === n.sessionId} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 font-bold cursor-pointer inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" />Delete</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
