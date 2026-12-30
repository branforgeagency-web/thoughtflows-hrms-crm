import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileCheck2, Upload, ExternalLink, Trash2, Link2 } from 'lucide-react';
import {
  getMaterialApprovals, decideMaterialApproval, withdrawMaterialSubmission, uploadTrainingMaterial, trainingMaterialFileUrl
} from '../../services/api';
import { isAmplifyStorageConfigured, uploadTrainingMaterialFile } from '../../services/amplifyStorage';
import { VIDEO_MAX_MB, extOf, fileProblem, isVideoFile, mimeOf } from '../../utils/lmsUpload';
import { opensInViewer } from '../../utils/lmsFileTypes';
import LmsMaterialViewer from '../LmsMaterialViewer';
import { Card, Btn, Pill, Empty, Tabs, Reload, Modal, useFlash, errOf, fmtWhen, inputCls, labelCls } from './ui';

// PPT / material approval queue
//   Trainer: submits a PPT (or Canva link) → waits for approval → sees the decision.
//   Head of Trainer / Trainer Manager: approves (goes to the LMS library) or
//   sends it back with what to change. Students never see unapproved files.

const STATUS = { pending: ['Awaiting approval', 'amber'], approved: ['Approved', 'green'], rejected: ['Changes needed', 'red'] };
const MAX_MB = 400;
const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Row({ m, canDecide, onOpen, onWithdraw }) {
  const [label, tone] = STATUS[m.approvalStatus] || STATUS.pending;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 border-b border-sky-50 last:border-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5"><b className="text-xs text-slate-800">{m.title}</b><Pill tone={tone}>{label}</Pill><Pill>{m.fileFormat || 'FILE'}</Pill>{m.folder && <Pill tone="blue">{m.folder}</Pill>}</div>
        <div className="text-[10.5px] text-slate-500 mt-0.5">{canDecide ? `${m.uploadedBy}${m.branch ? ` · ${m.branch}` : ''} · ` : ''}{fmtWhen(m.createdAt)}{m.fileSize ? ` · ${fmtSize(m.fileSize)}` : ''}{m.approvalDecidedBy ? ` · ${m.approvalStatus} by ${m.approvalDecidedBy}` : ''}</div>
        {m.approvalNote && <div className="text-[11px] text-rose-700 mt-0.5">“{m.approvalNote}”</div>}
        {m.description && <div className="text-[11px] text-slate-600 mt-0.5">{m.description}</div>}
      </div>
      <div className="flex gap-1.5">
        <Btn tone="light" onClick={() => onOpen(m)}><ExternalLink className="w-3.5 h-3.5" />{canDecide && m.approvalStatus === 'pending' ? 'Review' : 'Open'}</Btn>
        {!canDecide && m.approvalStatus !== 'approved' && <Btn tone="danger" onClick={() => onWithdraw(m)}><Trash2 className="w-3.5 h-3.5" /></Btn>}
      </div>
    </div>
  );
}

export default function MaterialApprovalQueue({ currentUser = {} }) {
  const [data, setData] = useState({ canDecide: false, items: [] });
  const [tab, setTab] = useState('pending');
  const [loading, setLoading] = useState(false);
  const [review, setReview] = useState(null);
  const [note, setNote] = useState('');
  const [form, setForm] = useState({ title: '', description: '', folder: '', category: 'PPT', linkUrl: '' });
  const [mode, setMode] = useState('file');
  const [progress, setProgress] = useState('');
  const fileRef = useRef(null);
  const [viewer, setViewer] = useState(null);
  const [flash, flashNode] = useFlash();

  const load = useCallback(async () => { setLoading(true); try { setData(await getMaterialApprovals()); } catch (e) { flash(errOf(e), 'err'); } setLoading(false); }, [flash]);
  useEffect(() => { load(); }, [load]);

  const open = (m) => {
    if (m.linkType === 'canva' && m.linkUrl) window.open(m.linkUrl.replace('?embed', ''), '_blank', 'noopener');
    else if (opensInViewer(m)) setViewer(m);
    else window.open(trainingMaterialFileUrl(m._id), '_blank', 'noopener');
    if (data.canDecide && m.approvalStatus === 'pending') { setReview(m); setNote(''); }
  };

  const decide = async (decision) => {
    try { await decideMaterialApproval(review._id, decision, note); setReview(null); flash(decision === 'approved' ? 'Approved · now in the LMS library' : 'Sent back to the trainer'); load(); } catch (e) { flash(errOf(e), 'err'); }
  };

  const submit = async () => {
    try {
      if (mode === 'canva') {
        if (!form.linkUrl.trim() || !form.title.trim()) throw new Error('Paste the Canva link and give it a title');
        await uploadTrainingMaterial({ title: form.title, description: form.description, folder: form.folder, category: form.category, linkUrl: form.linkUrl, uploadedBy: currentUser.name, branch: currentUser.branch || '' });
      } else {
        const file = fileRef.current?.files?.[0];
        if (!file) throw new Error('Choose a file');
        const kind = extOf(file.name) === 'pdf' ? 'pdf' : isVideoFile(file.name) ? 'video' : '';
        if (kind) { setProgress('Checking the file…'); const problem = await fileProblem(file, kind); if (problem) throw new Error(problem); }
        else if (file.size > MAX_MB * 1048576) throw new Error(`The file is over ${MAX_MB} MB`);
        if (!isAmplifyStorageConfigured()) throw new Error('File storage is not configured in this build. Contact the administrator.');
        const s3 = await uploadTrainingMaterialFile(file, { category: form.category, folder: form.folder, contentType: mimeOf(file), onProgress: ({ percent }) => setProgress(`Uploading ${percent}%`) });
        setProgress('Saving…');
        await uploadTrainingMaterial({
          title: form.title.trim() || file.name.replace(/\.[^.]+$/, ''), description: form.description, category: form.category, folder: form.folder,
          fileName: file.name, fileSize: file.size, mimeType: mimeOf(file),
          uploadedBy: currentUser.name, branch: currentUser.branch || '', storageKey: s3.storageKey, storageUrl: s3.storageUrl, storageProvider: 'amplify'
        });
      }
      setForm({ title: '', description: '', folder: '', category: 'PPT', linkUrl: '' });
      if (fileRef.current) fileRef.current.value = '';
      flash('Submitted for approval');
      setTab('pending'); load();
    } catch (e) { flash(errOf(e), 'err'); }
    setProgress('');
  };

  const items = data.items || [];
  const by = (s) => items.filter((m) => m.approvalStatus === s);

  return (
    <div className="space-y-4">
      {flashNode}
      {!data.canDecide && (
        <Card title={<span className="flex items-center gap-1.5"><Upload className="w-4 h-4 text-sky-700" />Submit a PDF, video or PPT for approval</span>} sub="Your Head of Trainer or Trainer Manager reviews it. Once approved it goes into the LMS library (view-only, no download).">
          <Tabs value={mode} onChange={setMode} tabs={[{ id: 'file', label: 'Upload file' }, { id: 'canva', label: 'Canva link' }]} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            {mode === 'file'
              ? <div className="sm:col-span-2"><label className={labelCls}>PDF, PPT or document up to {MAX_MB} MB, or a video (MP4, MOV, WebM) up to {VIDEO_MAX_MB / 1024} GB</label><input ref={fileRef} type="file" accept=".ppt,.pptx,.pdf,.doc,.docx,.xlsx,.png,.jpg,.mp4,.m4v,.mov,.webm" className={inputCls} /></div>
              : <div className="sm:col-span-2"><label className={labelCls}>Canva link</label><input className={inputCls} placeholder="https://www.canva.com/design/…/view" value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} /></div>}
            <div><label className={labelCls}>Title</label><input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. CPT Musculoskeletal — Part 2" /></div>
            <div><label className={labelCls}>Folder / subject</label><input className={inputCls} value={form.folder} onChange={(e) => setForm({ ...form, folder: e.target.value })} placeholder="e.g. CPT" /></div>
            <div className="sm:col-span-2"><label className={labelCls}>Note for the reviewer</label><input className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What changed / what it covers" /></div>
          </div>
          <div className="flex items-center justify-end gap-3 mt-3">{progress && <span className="text-xs text-slate-500">{progress}</span>}<Btn tone="teal" disabled={Boolean(progress)} onClick={submit}><FileCheck2 className="w-3.5 h-3.5" />Submit for approval</Btn></div>
        </Card>
      )}

      <Card title={data.canDecide ? 'Approval queue' : 'My submissions'} sub={data.canDecide ? 'Trainer uploads waiting for your approval. Open a file to review it.' : ''}
        right={<Reload onClick={load} loading={loading} />}>
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: 'pending', label: 'Awaiting', count: by('pending').length },
          { id: 'rejected', label: 'Changes needed', count: by('rejected').length },
          { id: 'approved', label: 'Approved', count: by('approved').length }
        ]} />
        <div className="mt-3">
          {by(tab).length ? by(tab).map((m) => (
            <Row key={m._id} m={m} canDecide={data.canDecide} onOpen={open}
              onWithdraw={async (x) => { if (!window.confirm(`Withdraw "${x.title}"?`)) return; try { await withdrawMaterialSubmission(x._id); load(); } catch (e) { flash(errOf(e), 'err'); } }} />
          )) : <Empty>Nothing here.</Empty>}
        </div>
        {data.canDecide && <p className="text-[10.5px] text-slate-400 mt-3 flex items-center gap-1"><Link2 className="w-3 h-3" />Approved files appear in the LMS library; allocate them to trainers and assign them to batches there as usual.</p>}
      </Card>

      {viewer && <LmsMaterialViewer material={viewer} onClose={() => setViewer(null)} />}
      {review && !viewer && (
        <Modal title={`Review · ${review.title}`} onClose={() => setReview(null)}>
          <p className="text-xs text-slate-600 mb-3">Submitted by <b>{review.uploadedBy}</b> · {fmtWhen(review.createdAt)}. Close the viewer to come back here.</p>
          <textarea className={inputCls} rows={3} placeholder="Feedback — required when sending back" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2 mt-3">
            <Btn tone="danger" disabled={!note.trim()} onClick={() => decide('rejected')}>Send back</Btn>
            <Btn tone="teal" onClick={() => decide('approved')}>Approve</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
