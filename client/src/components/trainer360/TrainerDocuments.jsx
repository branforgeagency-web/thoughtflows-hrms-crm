import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, ExternalLink, Trash2 } from 'lucide-react';
import { getTrainerDocuments, uploadTrainerDocument, reviewTrainerDocument, deleteTrainerDocument, trainerDocumentFileUrl } from '../../services/api';
import { Card, Btn, Pill, Empty, Tabs, Reload, useFlash, errOf, fmtWhen, inputCls, labelCls } from './ui';

// Trainer documents — certificates, education, ID / address proof, resume.
// Trainer uploads (PDF / photo, 10 MB); Head / Manager / TL verify.
const TONE = { Submitted: 'amber', Verified: 'green', Rejected: 'red' };

export default function TrainerDocuments({ isLeader = false }) {
  const [tab, setTab] = useState(isLeader ? 'review' : 'mine');
  const [data, setData] = useState({ items: [], types: {} });
  const [docType, setDocType] = useState('certificate');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef(null);
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await getTrainerDocuments(tab === 'review' ? { scope: 'all' } : {})); } catch (e) { flash(errOf(e), 'err'); }
    setLoading(false);
  }, [tab, flash]);
  useEffect(() => { load(); }, [load]);
  const upload = async () => {
    const f = fileRef.current?.files?.[0];
    if (!f) { flash('Choose a file', 'err'); return; }
    setBusy(true);
    try { await uploadTrainerDocument(f, { docType, title }); setTitle(''); fileRef.current.value = ''; flash('Uploaded'); load(); } catch (e) { flash(errOf(e), 'err'); }
    setBusy(false);
  };
  const review = async (d, status) => {
    const remark = status === 'Rejected' ? window.prompt('Why is it rejected?') : '';
    if (status === 'Rejected' && !remark) return;
    try { await reviewTrainerDocument(d._id, status, remark); load(); } catch (e) { flash(errOf(e), 'err'); }
  };
  const items = data.items || [];

  return (
    <div className="space-y-4">
      {flashNode}
      {isLeader && <Tabs value={tab} onChange={setTab} tabs={[{ id: 'review', label: 'Trainer documents', count: items.filter((d) => d.status === 'Submitted').length || undefined }, { id: 'mine', label: 'My documents' }]} />}
      {tab === 'mine' && (
        <Card title={<span className="flex items-center gap-1.5"><Upload className="w-4 h-4 text-sky-700" />Upload a document</span>} sub="PDF or photo (JPG / PNG), up to 10 MB. Your Head / Manager verifies it.">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <div><label className={labelCls}>Type</label><select className={inputCls} value={docType} onChange={(e) => setDocType(e.target.value)}>{Object.entries(data.types || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className={labelCls}>Title</label><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. CPC certificate 2024" /></div>
            <div><label className={labelCls}>File</label><input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className={inputCls} /></div>
            <Btn tone="teal" disabled={busy} onClick={upload}>{busy ? 'Uploading…' : 'Upload'}</Btn>
          </div>
        </Card>
      )}
      <Card title={tab === 'review' ? 'Documents from trainers' : 'My documents'} right={<Reload onClick={load} loading={loading} />}>
        {items.length ? items.map((d) => (
          <div key={d._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 border-b border-sky-50 last:border-0">
            <div className="text-xs">
              <div className="flex flex-wrap items-center gap-1.5"><b className="text-slate-800">{d.title}</b><Pill tone={TONE[d.status]}>{d.status}</Pill><Pill>{data.types?.[d.docType] || d.docType}</Pill></div>
              <div className="text-[10.5px] text-slate-400 mt-0.5">{tab === 'review' ? `${d.trainerName} · ` : ''}{d.fileName} · {fmtWhen(d.createdAt)}{d.reviewedBy ? ` · ${d.status} by ${d.reviewedBy}` : ''}{d.remark ? ` — ${d.remark}` : ''}</div>
            </div>
            <div className="flex gap-1.5">
              <a href={trainerDocumentFileUrl(d._id)} target="_blank" rel="noreferrer"><Btn tone="light"><ExternalLink className="w-3.5 h-3.5" />Open</Btn></a>
              {tab === 'review' && d.status === 'Submitted' && <><Btn tone="danger" onClick={() => review(d, 'Rejected')}>Reject</Btn><Btn tone="teal" onClick={() => review(d, 'Verified')}>Verify</Btn></>}
              {tab === 'mine' && d.status !== 'Verified' && <Btn tone="danger" onClick={() => { if (window.confirm('Remove this document?')) deleteTrainerDocument(d._id).then(load).catch((e) => flash(errOf(e), 'err')); }}><Trash2 className="w-3.5 h-3.5" /></Btn>}
            </div>
          </div>
        )) : <Empty>{loading ? 'Loading…' : 'No documents yet.'}</Empty>}
      </Card>
    </div>
  );
}
