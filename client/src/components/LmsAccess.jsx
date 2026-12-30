import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, GraduationCap, KeyRound, Search, X } from 'lucide-react';
import {
  getLmsCourses, saveLmsFolderCourses, getLmsAccessCatalog, getLmsAccessRequests, sendLmsAccessRequest, withdrawLmsAccessRequest, decideLmsAccessRequest
} from '../services/api';
import { accessOf, leafOf, parentOf, partsOf } from '../utils/folderPath';

// LMS files by course (server: routes/lmsAccess.js)
//   FolderCoursesModal — Head / Manager: which courses a folder belongs to
//   LmsAccess          — trainer / student: ask for a file outside their course
//                        Head / Manager (canManage): answer those requests
const errOf = (e, fallback) => e?.response?.data?.error || fallback;
const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const btn = 'px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const field = 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-teal-500';

function Dialog({ title, sub, onClose, children, footer }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={title}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl text-slate-800">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="min-w-0"><h3 className="text-sm font-bold break-words">{title}</h3>{sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-5 py-4 space-y-3 overflow-y-auto text-xs">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-slate-200">{footer}</div>}
      </div>
    </div>
  );
}

export function FolderCoursesModal({ folder, folders, onClose, onSaved }) {
  const own = folders.get(folder)?.courses;
  const up = parentOf(folder);
  const above = up ? accessOf(up, folders) : { courses: [], forStudents: false };
  const [follow, setFollow] = useState(!Array.isArray(own) && above.courses.length > 0);
  const [courses, setCourses] = useState(null);
  const [picked, setPicked] = useState(() => new Set((own || []).map(keyOf)));
  const [forStudents, setForStudents] = useState(Boolean(folders.get(folder)?.forStudents));
  const [guessed, setGuessed] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let on = true;
    getLmsCourses().then((list) => {
      if (!on) return;
      // A linked course that is no longer in the list can still be seen and unticked
      const have = new Set(list.map((c) => keyOf(c.course)));
      const all = [...(own || []).filter((c) => !have.has(keyOf(c))).map((course) => ({ course })), ...list];
      setCourses(all);
      if (!Array.isArray(own) && !above.courses.length) {
        const hit = partsOf(folder).reverse().map((n) => all.find((c) => keyOf(c.course) === keyOf(n))).find(Boolean);
        if (hit) { setPicked(new Set([keyOf(hit.course)])); setGuessed(hit.course); }
      }
    }).catch((e) => { if (on) setError(errOf(e, 'Could not load the courses. Close this and try again.')); });
    return () => { on = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true); setError('');
    try {
      const names = (courses || []).filter((c) => picked.has(keyOf(c.course))).map((c) => c.course);
      await saveLmsFolderCourses({ name: folder, courses: follow ? null : names, forStudents });
      onSaved(follow ? `"${leafOf(folder)}" follows the folder above it` : names.length ? `"${leafOf(folder)}" linked to ${names.length === 1 ? names[0] : `${names.length} courses`}` : `"${leafOf(folder)}" is not linked to a course`);
    } catch (e) { setError(errOf(e, 'Could not save. Try again.')); setBusy(false); }
  };
  const shown = (courses || []).filter((c) => !q.trim() || c.course.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (k) => setPicked((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <Dialog title={`Courses of "${leafOf(folder)}"`} sub="Files in this folder and its sub-folders show by themselves to trainers who have the syllabus of these courses." onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={`${btn} border border-slate-300 text-slate-700`}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || !courses} className={`${btn} bg-[#00897b] hover:bg-[#007a6d] text-white`}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      {error && <div role="alert" className="rounded-lg bg-rose-50 text-rose-700 font-semibold px-3 py-2">{error}</div>}
      {above.courses.length > 0 && (
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="w-4 h-4 mt-px accent-teal-600" />
          <span>Same as the folder above it: <b>{above.courses.join(', ')}</b> ({above.forStudents ? 'trainers and students' : 'trainers only'})</span>
        </label>
      )}
      {!follow && (
        <>
          {guessed && <p className="rounded-lg bg-teal-50 text-teal-900 px-3 py-2"><b>{guessed}</b> is ticked because the folder has that name. Check it, then save.</p>}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a course" aria-label="Search a course" className={field} />
          <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
            {!courses && !error && <div className="px-3 py-6 text-center text-slate-500">Loading courses…</div>}
            {shown.map((c) => (
              <label key={c.course} className="flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={picked.has(keyOf(c.course))} onChange={() => toggle(keyOf(c.course))} className="w-4 h-4 accent-teal-600" />
                <span className="flex-1 min-w-0 break-words font-semibold">{c.course}</span>
                {c.syllabus && <span className="text-slate-500 shrink-0">has a syllabus</span>}
              </label>
            ))}
            {courses && !shown.length && <div className="px-3 py-6 text-center text-slate-500">No course matches.</div>}
          </div>
          <label className="flex items-start gap-2 rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={forStudents} disabled={!picked.size} onChange={(e) => setForStudents(e.target.checked)} className="w-4 h-4 mt-px accent-teal-600" />
            <span><b>Show to students of these courses too</b><br /><span className="text-slate-600">Leave this off for trainer notes and answer keys. Canva presentations stay "shown in class" for students.</span></span>
          </label>
        </>
      )}
    </Dialog>
  );
}

const STATUS = {
  pending: ['Waiting', 'bg-amber-50 text-amber-800 border-amber-200'],
  approved: ['Access given', 'bg-emerald-50 text-emerald-800 border-emerald-200'],
  rejected: ['Declined', 'bg-rose-50 text-rose-700 border-rose-200'],
  removed: ['Access removed', 'bg-slate-100 text-slate-600 border-slate-200']
};
const Status = ({ s }) => <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[11px] font-bold ${STATUS[s]?.[1] || ''}`}>{STATUS[s]?.[0] || s}</span>;

export default function LmsAccess({ canManage = false, materials = [], onChanged, className = '' }) {
  const [items, setItems] = useState(null); // null = not loaded, or not for this login: nothing is shown
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('pending');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState(null); // { r, how: 'approve' | 'decline' }
  const [message, setMessage] = useState(null); // { text, bad }
  const [busy, setBusy] = useState('');
  const alive = useRef(true);

  const load = useCallback(() => getLmsAccessRequests()
    .then((d) => { if (alive.current) setItems(Array.isArray(d?.items) ? d.items : null); })
    .catch(() => {}), []);
  useEffect(() => {
    alive.current = true;
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60000);
    return () => { alive.current = false; clearInterval(t); };
  }, [load]);

  if (!items) return null;
  const waiting = items.filter((r) => r.status === 'pending');
  const shown = canManage ? items.filter((r) => (tab === 'pending' ? r.status === 'pending' : r.status !== 'pending')) : items;
  const act = async (r, run, done) => {
    setBusy(r._id); setMessage(null);
    try { await run(); setMessage({ text: done }); await load(); onChanged?.(); } catch (e) { setMessage({ text: errOf(e, 'That did not work. Try again.'), bad: true }); load(); }
    if (alive.current) setBusy('');
  };

  return (
    <section className={`bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs text-slate-800 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <KeyRound className="w-5 h-5 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-bold">{canManage ? 'File requests' : 'Need a file that is not here?'}</h3>
            <p className="text-slate-600">{canManage
              ? (waiting.length ? `${waiting.length} ${waiting.length === 1 ? 'person is' : 'requests are'} waiting for your answer` : 'Nobody is waiting. Trainers and students can ask for files outside their course.')
              : 'You see the files of your course. Ask your Trainer Head or Manager for anything else.'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {items.length > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${btn} border border-slate-300 text-slate-700 inline-flex items-center gap-1.5`}>{canManage ? (open ? 'Hide' : 'Open requests') : `My requests (${items.length})`}<ChevronDown className={`w-3.5 h-3.5 ${open ? 'rotate-180' : ''}`} /></button>}
          {!canManage && <button type="button" onClick={() => { setMessage(null); setAsking(true); }} className={`${btn} bg-[#00897b] hover:bg-[#007a6d] text-white`}>Request a file</button>}
        </div>
      </div>
      {message && <div role="status" className={`rounded-lg px-3 py-2 font-semibold ${message.bad ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'}`}>{message.text}</div>}

      {open && (
        <div className="space-y-2">
          {canManage && (
            <div className="flex gap-2">
              {[['pending', `Waiting (${waiting.length})`], ['done', `Answered (${items.length - waiting.length})`]].map(([k, l]) => (
                <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${tab === k ? 'bg-[#0f242d] text-white' : 'bg-slate-100 text-slate-700'}`}>{l}</button>
              ))}
            </div>
          )}
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {shown.map((r) => (
              <div key={r._id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1 basis-60 space-y-0.5">
                  <div className="font-bold break-words">{r.title}{r.folder && <span className="font-medium text-slate-500"> in {r.folder}</span>}</div>
                  <div className="text-slate-600 break-words">{canManage && <><b>{r.personName}</b>, {[r.kind === 'student' ? 'student' : 'trainer', r.course, r.batch !== r.course && r.batch, r.branch].filter(Boolean).join(', ')}. </>}{when(r.createdAt)}</div>
                  {r.reason && <div className="break-words">Reason: {r.reason}</div>}
                  {r.granted?.length > 0 && (r.granted.length > 1 || r.granted[0].title !== r.title) && <div className="break-words">Given: {r.granted.map((g) => g.title).join(', ')}</div>}
                  {r.status !== 'pending' && r.decidedBy && <div className="text-slate-600 break-words">{r.decidedBy}{r.decisionNote ? `: ${r.decisionNote}` : ''}</div>}
                </div>
                <div className="flex items-center gap-2">
                  {!(canManage && r.status === 'pending') && <Status s={r.status} />}
                  {canManage && r.status === 'pending' && <>
                    <button type="button" disabled={Boolean(busy)} onClick={() => setAnswer({ r, how: 'decline' })} className={`${btn} border border-slate-300 text-slate-700`}>Decline</button>
                    <button type="button" disabled={Boolean(busy)} className={`${btn} bg-[#00897b] hover:bg-[#007a6d] text-white`}
                      onClick={() => (r.materialId ? act(r, () => decideLmsAccessRequest(r._id, { decision: 'approved' }), `${r.personName} can open "${r.title}" now`) : setAnswer({ r, how: 'approve' }))}>
                      {busy === r._id ? 'Saving…' : r.materialId ? 'Give access' : 'Choose file'}
                    </button>
                  </>}
                  {canManage && r.status === 'approved' && r.granted?.some((g) => g.added) && <button type="button" disabled={Boolean(busy)} onClick={() => { if (window.confirm(`Take back ${r.personName}'s access to "${r.granted.filter((g) => g.added).map((g) => g.title).join(', ')}"?`)) act(r, () => decideLmsAccessRequest(r._id, { decision: 'removed' }), 'Access removed'); }} className={`${btn} border border-slate-300 text-rose-700`}>Remove access</button>}
                  {!canManage && r.status === 'pending' && <button type="button" disabled={Boolean(busy)} onClick={() => act(r, () => withdrawLmsAccessRequest(r._id), 'Request taken back')} className={`${btn} border border-slate-300 text-slate-700`}>Take back</button>}
                </div>
              </div>
            ))}
            {!shown.length && <div className="px-3 py-6 text-center text-slate-500">{tab === 'pending' ? 'No request is waiting.' : 'Nothing answered in the last 90 days.'}</div>}
          </div>
        </div>
      )}

      {asking && <AskDialog onClose={() => setAsking(false)} onSent={(text) => { setAsking(false); setMessage({ text }); setOpen(true); load(); }} />}
      {answer && <AnswerDialog {...answer} materials={materials} onClose={() => setAnswer(null)} onDone={(text) => { setAnswer(null); setMessage({ text }); load(); onChanged?.(); }} />}
    </section>
  );
}

const PickList = ({ files, picked, onPick, empty }) => (
  <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
    {files.slice(0, 100).map((f) => (
      <label key={f.id} className={`flex items-center gap-2.5 px-3 py-2 ${f.asked ? 'opacity-60' : 'cursor-pointer hover:bg-slate-50'}`}>
        <input type="checkbox" disabled={f.asked} checked={picked.includes(f.id)} onChange={() => onPick(f.id)} className="w-4 h-4 accent-teal-600" />
        <span className="min-w-0 flex-1"><b className="break-words">{f.title}</b><span className="block text-slate-500 break-words">{[f.folder, f.format].filter(Boolean).join(' · ')}</span></span>
        {f.asked && <span className="shrink-0 text-slate-600">Already asked</span>}
      </label>
    ))}
    {!files.length && <div className="px-3 py-6 text-center text-slate-500">{empty}</div>}
    {files.length > 100 && <div className="px-3 py-2 text-center text-slate-500">Showing 100 of {files.length}. Search to find a file.</div>}
  </div>
);
const matching = (files, q) => { const words = q.toLowerCase().split(/\s+/).filter(Boolean); return files.filter((f) => { const t = `${f.title} ${f.folder}`.toLowerCase(); return words.every((w) => t.includes(w)); }); };

function AskDialog({ onClose, onSent }) {
  const [files, setFiles] = useState(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState([]);
  const [need, setNeed] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { getLmsAccessCatalog().then((l) => setFiles(Array.isArray(l) ? l : [])).catch((e) => { setFiles([]); setError(errOf(e, 'Could not load the file list. You can still write what you need.')); }); }, []);
  const list = useMemo(() => matching(files || [], q), [files, q]);
  const send = async () => {
    setBusy(true); setError('');
    const todo = [...picked.map((materialId) => ({ materialId })), ...(need.trim() ? [{ need: need.trim() }] : [])];
    let sent = 0;
    try {
      for (const t of todo) { await sendLmsAccessRequest({ ...t, reason: reason.trim() }); sent += 1; if (t.materialId) setPicked((p) => p.filter((x) => x !== t.materialId)); else setNeed(''); }
      onSent(`${sent === 1 ? 'Request' : `${sent} requests`} sent. You get a notification when it is answered.`);
    } catch (e) { setError(`${sent ? `${sent} sent. ` : ''}${errOf(e, 'Could not send the request. Try again.')}`); setBusy(false); }
  };
  return (
    <Dialog title="Request a file" sub="Your Trainer Head or Manager answers it." onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={`${btn} border border-slate-300 text-slate-700`}>Cancel</button>
        <button type="button" onClick={send} disabled={busy || (!picked.length && need.trim().length < 3)} className={`${btn} bg-[#00897b] hover:bg-[#007a6d] text-white`}>{busy ? 'Sending…' : `Send request${picked.length ? ` (${picked.length + (need.trim() ? 1 : 0)})` : ''}`}</button>
      </>}>
      {error && <div role="alert" className="rounded-lg bg-rose-50 text-rose-700 font-semibold px-3 py-2">{error}</div>}
      {(!files || files.length > 0) && <>
        <div className="relative"><Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the library" aria-label="Search the library" className={`${field} pl-8`} /></div>
        {files ? <PickList files={list} picked={picked} onPick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} empty="No file matches. Write what you need below." /> : <div className="py-6 text-center text-slate-500">Loading files…</div>}
      </>}
      <label className="block space-y-1"><span className="font-bold">{files && !files.length ? 'What do you need?' : 'Not in the list? Write what you need'}</span><input value={need} maxLength={300} onChange={(e) => setNeed(e.target.value)} placeholder="Example: E/M coding practice PDF" className={field} /></label>
      <label className="block space-y-1"><span className="font-bold">Reason (optional)</span><textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={field} /></label>
    </Dialog>
  );
}

function AnswerDialog({ r, how, materials, onClose, onDone }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const files = useMemo(() => materials.filter((m) => !['pending', 'rejected'].includes(m.approvalStatus) && !(r.kind === 'student' && m.linkType === 'canva'))
    .map((m) => ({ id: String(m._id), title: m.title, folder: m.folder || '', format: m.fileFormat || '' })), [materials, r.kind]);
  const approve = how === 'approve';
  const save = async () => {
    setBusy(true); setError('');
    try {
      await decideLmsAccessRequest(r._id, approve ? { decision: 'approved', materialIds: picked, note } : { decision: 'rejected', note });
      onDone(approve ? `${r.personName} can open ${picked.length === 1 ? 'the file' : `${picked.length} files`} now` : `Declined. ${r.personName} gets your reason.`);
    } catch (e) { setError(errOf(e, 'Could not save. Try again.')); setBusy(false); }
  };
  return (
    <Dialog title={approve ? `Choose files for ${r.personName}` : `Decline ${r.personName}'s request`} sub={`Asked for: ${r.title}`} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={`${btn} border border-slate-300 text-slate-700`}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || (approve ? !picked.length : !note.trim())} className={`${btn} text-white ${approve ? 'bg-[#00897b] hover:bg-[#007a6d]' : 'bg-rose-600 hover:bg-rose-700'}`}>{busy ? 'Saving…' : approve ? `Give access${picked.length ? ` (${picked.length})` : ''}` : 'Decline'}</button>
      </>}>
      {error && <div role="alert" className="rounded-lg bg-rose-50 text-rose-700 font-semibold px-3 py-2">{error}</div>}
      {approve && <>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the library" aria-label="Search the library" className={field} />
        <PickList files={matching(files, q)} picked={picked} onPick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} empty="No file matches. Upload it first, then answer this request." />
      </>}
      <label className="block space-y-1"><span className="font-bold">{approve ? 'Note (optional)' : 'Reason'}</span><textarea rows={2} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} className={field} /></label>
    </Dialog>
  );
}

export const CourseTag = ({ access, onClick }) => {
  if (!access.courses.length && !onClick) return null;
  const names = access.courses.length > 2 ? `${access.courses.slice(0, 2).join(', ')} +${access.courses.length - 2}` : access.courses.join(', ');
  const body = <><GraduationCap className="w-3 h-3 shrink-0" /><span className="min-w-0 break-words text-left">{access.courses.length ? `${names} · ${access.forStudents ? 'trainers and students' : 'trainers'}` : 'Link to a course'}</span></>;
  const cls = `inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold max-w-full ${access.courses.length ? 'bg-teal-50 text-teal-900 border-teal-200' : 'bg-white text-slate-600 border-dashed border-slate-300'}`;
  return onClick ? <button type="button" onClick={onClick} title="Choose the courses of this folder" className={`${cls} hover:border-teal-500 cursor-pointer`}>{body}</button> : <span className={cls}>{body}</span>;
};
