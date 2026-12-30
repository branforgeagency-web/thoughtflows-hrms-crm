import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, FileText, Library, Link2, Pencil, Play, Trash2, Upload } from 'lucide-react';
import {
  getTopicContents, topicUploadLink, addTopicContent, orderTopicContents, updateTopicContent, deleteTopicContent, openTopicContent, getContentLibrary
} from '../../services/api';
import { VIDEO_ACCEPT, fileProblem, mimeOf, sendToS3, videoSeconds } from '../../utils/lmsUpload';
import { Bar, Btn, IconBtn, Loading, Modal, Note, Tabs, errOf, field, plural, sizeText, timeText } from './ui';
import ContentViewer from './ContentViewer';
import TestQuestions from './TestQuestions';

// Everything of one topic for the staff: Study Materials (PDFs) · Videos · Test
export default function TopicWindow({ topic, start = 'pdf', upload = false, canEdit, onClose }) {
  const [tab, setTab] = useState(start);
  const [n, setN] = useState({ pdf: topic.pdfs, video: topic.videos, test: topic.test?.questions || 0 });
  const count = useCallback((x) => setN((o) => ({ ...o, ...x })), []);
  const [locked, setLocked] = useState(false); // while a file is on its way
  const head = <Tabs label="Topic" value={tab} onChange={setTab} disabled={locked} list={[['pdf', 'Study Materials', n.pdf], ['video', 'Videos', n.video], ['test', 'Test', n.test]]} />;
  if (tab === 'test') return <TestQuestions testId={topic.test?.id} title={topic.name} head={head} startUpload={upload} canEdit={canEdit} onCount={(q) => count({ test: q })} onClose={onClose} />;
  return <TopicFiles key={tab} kind={tab} topic={topic} head={head} canEdit={canEdit} onCount={count} onLock={setLocked} onClose={onClose} />;
}

const FROM = { link: 'Video link', library: 'LMS library' };
function TopicFiles({ kind, topic, head, canEdit, onCount, onLock, onClose }) {
  const [data, setData] = useState(null);
  const [box, setBox] = useState(null); // { type: 'view' | 'edit' | 'link' | 'library', item }
  const [up, setUp] = useState(null); // { name, pct, at, of }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const abort = useRef(null);
  const stop = useRef(false);
  const input = useRef(null);
  const pdf = kind === 'pdf';
  const word = pdf ? 'PDF' : 'video';
  const load = useCallback(async () => {
    const d = await getTopicContents(topic.id);
    setData(d); onCount({ pdf: d.contents.filter((c) => c.kind === 'pdf').length, video: d.contents.filter((c) => c.kind === 'video').length });
  }, [topic.id, onCount]);
  useEffect(() => { load().catch((e) => setError(errOf(e))); return () => { stop.current = true; abort.current?.(); }; }, [load]);
  useEffect(() => { onLock(Boolean(up)); }, [up, onLock]);
  const list = (data?.contents || []).filter((c) => c.kind === kind);
  const run = async (fn, done = '') => {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); await load(); setMessage(done); } catch (e) { setError(errOf(e)); }
    setBusy(false);
  };

  // One file: check here, send to storage, then the server checks what arrived and saves it
  const send = async (file, extra, at = 1, of = 1) => {
    const bad = await fileProblem(file, kind);
    if (bad) throw new Error(bad);
    setUp({ name: file.name, pct: 0, at, of });
    const { uploadUrl, storageKey } = await topicUploadLink(topic.id, { kind, fileName: file.name, fileSize: file.size, mimeType: mimeOf(file) });
    const durationSec = pdf ? 0 : await videoSeconds(file);
    await sendToS3(uploadUrl, file, (pct) => setUp({ name: file.name, pct, at, of }), abort);
    return { kind, storageKey, fileName: file.name, ...(pdf ? {} : { durationSec }), ...extra };
  };
  const upload = async (files) => {
    if (!files.length) return;
    setError(''); setMessage(''); stop.current = false;
    let done = 0;
    const bad = [];
    for (let i = 0; i < files.length && !stop.current; i += 1) {
      try { await addTopicContent(topic.id, await send(files[i], {}, i + 1, files.length)); done += 1; } catch (e) { if (e.cancelled) stop.current = true; bad.push(e.cancelled ? 'Upload cancelled.' : errOf(e)); } // eslint-disable-line no-await-in-loop
    }
    setUp(null);
    if (bad.length) setError(bad.join('\n'));
    if (done) setMessage(`${plural(done, word)} added.`);
    load().catch((e) => setError(errOf(e)));
  };
  const move = (i, by) => { const ids = list.map((x) => x.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; run(() => orderTopicContents(topic.id, kind, ids)); };
  const remove = (c) => { if (window.confirm(`Delete "${c.title}"?${c.openedBy ? ` ${plural(c.openedBy, 'student')} opened it; this record is deleted too.` : ''}${c.source === 'library' ? ' The file stays in the LMS library.' : ''}`)) run(() => deleteTopicContent(c.id), `"${c.title}" deleted.`); };
  const back = (text) => { setBox(null); run(async () => {}, text || ''); };

  if (box?.type === 'view') return <ContentViewer item={box.item} open={openTopicContent} onClose={() => setBox(null)} />;
  if (box?.type === 'edit') return <EditFile item={box.item} send={send} up={up} cancel={() => abort.current?.()} onUploadEnd={() => setUp(null)} onClose={() => setBox(null)} onDone={() => back('Saved.')} />;
  if (box?.type === 'link') return <AddLink topicId={topic.id} onClose={() => setBox(null)} onDone={() => back('Video added.')} />;
  if (box?.type === 'library') return <FromLibrary topicId={topic.id} kind={kind} have={list.length} onClose={() => setBox(null)} onDone={(k) => back(`${plural(k, word)} added from the LMS library.`)} />;
  const off = busy || Boolean(up);
  return (
    <Modal title={topic.name} head={head} onClose={onClose} wide busy={off} footer={<Btn tone="main" onClick={onClose} disabled={off}>Done</Btn>}>
      <Note>{error}</Note><Note tone="ok">{message}</Note>
      {canEdit && data && (
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" multiple accept={pdf ? '.pdf,application/pdf' : VIDEO_ACCEPT} aria-label={`Choose ${word}s`} className="hidden" onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; upload(f); }} />
          <Btn tone="main" disabled={off || !data.storage} onClick={() => input.current.click()}><Upload className="w-4 h-4" />{pdf ? 'Upload PDFs' : 'Upload videos'}</Btn>
          {!pdf && <Btn disabled={off} onClick={() => { setMessage(''); setBox({ type: 'link' }); }}><Link2 className="w-4 h-4" />Add video link</Btn>}
          <Btn disabled={off} onClick={() => { setMessage(''); setBox({ type: 'library' }); }}><Library className="w-4 h-4" />From LMS library</Btn>
        </div>
      )}
      {canEdit && data && !data.storage && <Note tone="warn">File storage (AWS S3) is not set up on the server, so files cannot be uploaded.</Note>}
      {up && <div className="border border-teal-200 bg-teal-50 rounded-xl p-3 space-y-2"><div className="flex items-center justify-between gap-3 text-xs font-bold"><span className="break-all">{up.of > 1 ? `${up.at} of ${up.of}: ` : ''}{up.name}</span><span className="shrink-0">{up.pct < 100 ? `${up.pct}%` : 'Checking…'}</span></div><Bar pct={up.pct} label="Upload" /><Btn onClick={() => { stop.current = true; abort.current?.(); }}>Cancel upload</Btn></div>}
      {!data && !error && <Loading />}
      {data && !list.length && <p className="text-sm text-slate-600 text-center py-8">{pdf ? 'No study materials in this topic yet.' : 'No videos in this topic. Videos are optional.'}</p>}
      <ul className="space-y-2">
        {list.map((c, i) => (
          <li key={c.id} className="border border-slate-200 rounded-xl p-3 flex flex-wrap items-start gap-2">
            {pdf ? <FileText className="w-5 h-5 text-rose-600 mt-0.5 shrink-0" /> : <Play className="w-5 h-5 text-teal-700 mt-0.5 shrink-0" />}
            <div className="flex-1 min-w-[180px]">
              <div className={`text-sm font-bold break-words ${c.published ? 'text-slate-900' : 'text-slate-500'}`}>{c.title}{!c.published && <span className="ml-2 text-xs font-semibold">Hidden from students</span>}</div>
              {c.description && <p className="text-xs text-slate-700 mt-0.5 whitespace-pre-line break-words">{c.description}</p>}
              <div className="text-xs text-slate-600 mt-0.5 break-words">{[FROM[c.source], c.fileName, sizeText(c.fileSize), timeText(c.durationSec), c.openedBy ? `opened by ${plural(c.openedBy, 'student')}` : ''].filter(Boolean).join(' · ')}</div>
              {canEdit && pdf && c.source === 'upload' && <label className="mt-1.5 inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer"><input type="checkbox" checked={c.allowDownload} disabled={off} onChange={(e) => { const on = e.target.checked; run(() => updateTopicContent(c.id, { allowDownload: on })); }} className="w-4 h-4 accent-teal-700" />Students may download</label>}
            </div>
            <Btn disabled={off} onClick={() => { setMessage(''); setBox({ type: 'view', item: c }); }}>{pdf ? 'Open' : 'Play'}</Btn>
            {canEdit && <div className="flex">
              <IconBtn label={`Move ${c.title} up`} disabled={off || i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-4 h-4" /></IconBtn>
              <IconBtn label={`Move ${c.title} down`} disabled={off || i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-4 h-4" /></IconBtn>
              <IconBtn label={c.published ? `Hide ${c.title} from students` : `Show ${c.title} to students`} disabled={off} onClick={() => run(() => updateTopicContent(c.id, { published: !c.published }))}>{c.published ? <Eye className="w-4 h-4 text-emerald-700" /> : <EyeOff className="w-4 h-4" />}</IconBtn>
              <IconBtn label={`Edit ${c.title}`} disabled={off} onClick={() => { setMessage(''); setBox({ type: 'edit', item: c }); }}><Pencil className="w-4 h-4" /></IconBtn>
              <IconBtn label={`Delete ${c.title}`} disabled={off} onClick={() => remove(c)} className="hover:!text-rose-700"><Trash2 className="w-4 h-4" /></IconBtn>
            </div>}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

const Details = ({ f, setF, minutes }) => (
  <>
    <label className="block text-xs font-bold text-slate-700">Title<input value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} className={`${field} mt-1`} /></label>
    <label className="block text-xs font-bold text-slate-700">Description (optional)<textarea rows={3} value={f.description} maxLength={1000} onChange={(e) => setF({ ...f, description: e.target.value })} className={`${field} mt-1`} /></label>
    {minutes && <label className="block text-xs font-bold text-slate-700">Length in minutes (optional)<input type="number" min="0" max="1440" step="0.5" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} className={`${field} mt-1 !w-36`} /></label>}
  </>
);
const seconds = (m) => Math.round((Number(m) || 0) * 60);

function EditFile({ item, send, up, cancel, onUploadEnd, onClose, onDone }) {
  const [f, setF] = useState({ title: item.title, description: item.description, minutes: item.durationSec ? String(Math.round(item.durationSec / 6) / 10) : '', url: item.url });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const link = item.source === 'link';
  const save = async () => {
    setBusy(true); setError('');
    try {
      const body = { title: f.title, description: f.description, ...(link ? { url: f.url, durationSec: seconds(f.minutes) } : {}) };
      await updateTopicContent(item.id, file ? await send(file, body) : body);
      onUploadEnd(); onDone();
    } catch (e) { onUploadEnd(); setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={item.kind === 'pdf' ? 'Edit PDF' : 'Edit video'} onClose={onClose} busy={busy} footer={<>{up && <Btn onClick={cancel}>Cancel upload</Btn>}<Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !f.title.trim()} onClick={save}>{up ? `Uploading… ${up.pct}%` : busy ? 'Saving…' : 'Save'}</Btn></>}>
      <Note>{error}</Note>
      <Details f={f} setF={setF} minutes={link} />
      {link && <label className="block text-xs font-bold text-slate-700">Video link<input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} className={`${field} mt-1`} /></label>}
      {item.source === 'upload' && <label className="block text-xs font-bold text-slate-700">Replace the file (optional)<input type="file" disabled={busy} accept={item.kind === 'pdf' ? '.pdf,application/pdf' : VIDEO_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] || null)} className="block mt-1.5 text-sm font-normal" /><span className="block mt-1 font-normal text-slate-600">Now: {item.fileName}. Students' progress is kept.</span></label>}
    </Modal>
  );
}

function AddLink({ topicId, onClose, onDone }) {
  const [f, setF] = useState({ title: '', description: '', minutes: '', url: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try { await addTopicContent(topicId, { kind: 'video', source: 'link', url: f.url, title: f.title, description: f.description, durationSec: seconds(f.minutes) }); onDone(); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title="Add video link" sub="YouTube, Vimeo, Google Drive, or a direct .mp4 / .webm link" onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !f.url.trim() || !f.title.trim()} onClick={save}>{busy ? 'Saving…' : 'Add video'}</Btn></>}>
      <Note>{error}</Note>
      <label className="block text-xs font-bold text-slate-700">Video link<input autoFocus value={f.url} placeholder="https://" onChange={(e) => setF({ ...f, url: e.target.value })} className={`${field} mt-1`} /></label>
      <Details f={f} setF={setF} minutes />
      <p className="text-xs text-slate-600">Anyone who has this link can open it outside the portal. A Google Drive video must be shared as "Anyone with the link". For private videos, upload the file.</p>
    </Modal>
  );
}

function FromLibrary({ topicId, kind, onClose, onDone }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    const t = setTimeout(() => getContentLibrary(kind, q.trim()).then((d) => { if (!off) setList(d); }).catch((e) => { if (!off) setError(errOf(e)); }), 300);
    return () => { off = true; clearTimeout(t); };
  }, [kind, q]);
  const add = async () => {
    setBusy(true); setError('');
    let n = 0;
    const bad = [];
    for (const [id, title] of picked) {
      try { await addTopicContent(topicId, { kind, source: 'library', libraryId: id }); n += 1; } catch (e) { bad.push(`${title}: ${errOf(e)}`); } // eslint-disable-line no-await-in-loop
    }
    if (!bad.length) { onDone(n); return; }
    setError(`${n ? `${n} added. ` : ''}${bad.join('\n')}`); setPicked(new Map()); setBusy(false);
  };
  return (
    <Modal title="From the LMS library" sub="The same file is used, not copied. Library files are view-only for students." onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Back</Btn><Btn tone="main" disabled={busy || !picked.size} onClick={add}>{busy ? 'Adding…' : picked.size ? `Add ${picked.size}` : 'Add'}</Btn></>}>
      <Note>{error}</Note>
      <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, file or folder" aria-label="Search the library" className={field} />
      {!list && !error && <Loading />}
      {list && !list.length && <p className="text-sm text-slate-600 text-center py-6">{q.trim() ? 'Nothing found.' : `No approved ${kind === 'pdf' ? 'PDFs' : 'videos'} in the library.`}</p>}
      {list?.length > 0 && <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-80 overflow-y-auto">{list.map((m) => <label key={m.id} className="flex items-start gap-2.5 px-3 py-2 text-sm hover:bg-slate-50 cursor-pointer"><input type="checkbox" checked={picked.has(m.id)} onChange={(e) => setPicked((p) => { const n = new Map(p); if (e.target.checked) n.set(m.id, m.title); else n.delete(m.id); return n; })} className="w-4 h-4 mt-0.5 accent-teal-700" /><span className="min-w-0 break-words">{m.title}<span className="block text-xs text-slate-600">{[m.folder, sizeText(m.fileSize)].filter(Boolean).join(' · ')}</span></span></label>)}</div>}
      {list?.length === 40 && <p className="text-xs text-slate-600">Showing the first 40. Search to find others.</p>}
    </Modal>
  );
}
