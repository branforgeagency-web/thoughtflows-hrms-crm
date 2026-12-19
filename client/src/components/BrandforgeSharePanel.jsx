import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Send, ImagePlus, Pencil, Trash2, RotateCw, Search, CheckCircle2, Clock3, AlertTriangle, GraduationCap, Briefcase } from 'lucide-react';
import {
  getBrandforgeShares, createBrandforgeShare, updateBrandforgeShare, resendBrandforgeShare,
  deleteBrandforgeShare, searchBrandforgeStudents
} from '../services/api';
import { Card, Btn, Pill, Tabs, Modal, Empty, Reload, useFlash, errOf, fmtDate, fmtWhen, inputCls, labelCls } from './trainer360/ui';

/*
  Share with BrandForge — trainers and the CCCP team share CPC cleared and placed students, with a
  photo, to the BrandForge HRMS (marketing). Server: routes/brandforgeShare.js.
  Props: team — 'trainer' | 'cccp' (only changes the intro text).
*/

const KINDS = [
  { id: 'certified', label: 'CPC Cleared', icon: GraduationCap },
  { id: 'placed', label: 'Placed', icon: Briefcase }
];
const CREDENTIALS = ['CPC', 'CCS', 'CPMA', 'COC', 'CRC', 'CIC', 'CDIP', 'CPB', 'CPPM', 'CCS-P', 'RHIT'];
const PAGE_SIZE = 24;

const EMPTY_FORM = {
  kind: 'certified', studentRef: '', studentCode: '', name: '', course: '', branch: '', trainerName: '',
  credential: 'CPC', clearedOn: '', score: '', company: '', jobRole: '', package: '', placedOn: '', location: '', note: ''
};

const headline = (s) => (s.kind === 'placed'
  ? [s.jobRole, s.company].filter(Boolean).join(' at ') || 'Placed'
  : [s.credential || 'Certified', fmtDate(s.clearedOn)].filter(Boolean).join(' · '));

// ---- Photo: shrink in the browser before upload (full ≤ 1200px, thumbnail 320px) ----
const loadImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that photo. Use a JPG or PNG (iPhone HEIC photos: share as JPG).')); };
  img.src = url;
});
const toJpeg = (img, max, quality) => {
  const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
};
const bytesOf = (dataUrl) => Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);
async function preparePhoto(file) {
  if (!file || !/^image\//.test(file.type || '')) throw new Error('Choose a photo (JPG or PNG).');
  if (file.size > 25 * 1024 * 1024) throw new Error('That photo is over 25 MB. Choose a smaller one.');
  const img = await loadImage(file);
  let photo = toJpeg(img, 1200, 0.85);
  if (bytesOf(photo) > 1.3 * 1024 * 1024) photo = toJpeg(img, 1000, 0.72);
  return { photo, thumb: toJpeg(img, 320, 0.75) };
}

function SyncPill({ sync }) {
  if (sync?.status === 'sent') return <Pill tone="green" className="!bg-emerald-50 !text-emerald-700 !border-emerald-200"><CheckCircle2 className="w-3 h-3" />Sent</Pill>;
  if (sync?.status === 'failed') return <span title={sync.error || ''}><Pill className="!bg-rose-50 !text-rose-700 !border-rose-200"><AlertTriangle className="w-3 h-3" />Not sent</Pill></span>;
  return <span title={sync?.error || 'Will be sent automatically'}><Pill className="!bg-amber-50 !text-amber-700 !border-amber-200"><Clock3 className="w-3 h-3" />Waiting</Pill></span>;
}

function ShareCard({ share, onEdit, onResend, onDelete, busy }) {
  return (
    <div className="bg-white rounded-2xl border border-sky-100 shadow-sm overflow-hidden flex flex-col">
      <div className="relative aspect-[4/5] bg-sky-50 flex items-center justify-center">
        {share.thumb
          ? <img src={share.thumb} alt={share.name} loading="lazy" className="w-full h-full object-cover" />
          : <span className="text-3xl font-black text-sky-300">{(share.name || '?').slice(0, 1)}</span>}
        <div className="absolute top-2 left-2"><SyncPill sync={share.sync} /></div>
      </div>
      <div className="p-3 flex-1 flex flex-col gap-0.5 min-w-0">
        <div className="text-[13px] font-extrabold text-slate-900 truncate">{share.name}</div>
        <div className="text-[11.5px] text-slate-700 truncate">{headline(share)}</div>
        <div className="text-[10.5px] text-slate-500 truncate">{[share.studentCode, share.branch].filter(Boolean).join(' · ') || '—'}</div>
        <div className="text-[10px] text-slate-400 truncate">by {share.sharedBy?.name || '—'} · {fmtWhen(share.createdAt)}</div>
        {share.sync?.status === 'failed' && share.sync?.error && <div className="text-[10px] text-rose-600 line-clamp-2 mt-0.5">{share.sync.error}</div>}
        {share.canEdit && (
          <div className="flex gap-1.5 mt-2">
            <Btn tone="light" className="!px-2" onClick={() => onEdit(share)} disabled={busy} title="Edit"><Pencil className="w-3.5 h-3.5" /></Btn>
            {share.sync?.status !== 'sent' && <Btn tone="light" className="!px-2" onClick={() => onResend(share)} disabled={busy} title="Send again"><RotateCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /></Btn>}
            <Btn tone="danger" className="!px-2 ml-auto" onClick={() => onDelete(share)} disabled={busy} title="Remove"><Trash2 className="w-3.5 h-3.5" /></Btn>
          </div>
        )}
      </div>
    </div>
  );
}

// Type a name / student ID / phone → pick a student to fill the form
function StudentPicker({ onPick }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRows([]); return undefined; }
    let live = true;
    setLoading(true);
    const t = setTimeout(() => {
      searchBrandforgeStudents(term)
        .then((r) => { if (live) { setRows(Array.isArray(r) ? r : []); setOpen(true); } })
        .catch(() => live && setRows([]))
        .finally(() => live && setLoading(false));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return (
    <div className="relative">
      <label className={labelCls}>Find the student (fills the details)</label>
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input className={`${inputCls} pl-8`} value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => rows.length && setOpen(true)} placeholder="Name, student ID or phone…" />
      </div>
      {open && q.trim().length >= 2 && (
        <div className="absolute z-10 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
          {loading && !rows.length && <div className="px-3 py-2 text-[11px] text-slate-500">Searching…</div>}
          {!loading && !rows.length && <div className="px-3 py-2 text-[11px] text-slate-500">No student found — you can type the details below.</div>}
          {rows.map((st) => (
            <button key={st.id} type="button" onClick={() => { onPick(st); setQ(''); setOpen(false); }}
              className="w-full text-left px-3 py-2 hover:bg-sky-50 border-b border-slate-50 last:border-0 cursor-pointer">
              <div className="text-xs font-bold text-slate-800">{st.name} <span className="text-slate-400 font-semibold">{st.studentId}</span></div>
              <div className="text-[10.5px] text-slate-500">{[st.course, st.branch, st.certified ? `Certified ${st.credential}`.trim() : '', st.company ? `Placed · ${st.company}` : ''].filter(Boolean).join(' · ')}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ShareForm({ initial, onClose, onSaved, flash }) {
  const editing = Boolean(initial?.id);
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, ...(initial || {}) }));
  const [photo, setPhoto] = useState(null); // { photo, thumb } new photo
  const [preview, setPreview] = useState(initial?.thumb || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const placed = form.kind === 'placed';

  const pick = (st) => setForm((f) => ({
    ...f, studentRef: st.id, studentCode: st.studentId, name: st.name, course: st.course, branch: st.branch, trainerName: st.trainerName,
    credential: f.kind === 'certified' ? (st.credential || f.credential) : f.credential,
    clearedOn: f.clearedOn || st.examDate || '',
    company: st.company || f.company, jobRole: st.jobRole || f.jobRole, package: st.package || f.package
  }));

  const choosePhoto = async (file) => {
    setErr('');
    try { const p = await preparePhoto(file); setPhoto(p); setPreview(p.thumb); } catch (e) { setErr(e.message); }
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (!form.name.trim()) return setErr("Enter the student's name.");
    if (!placed && !form.credential.trim()) return setErr('Enter the certification cleared (e.g. CPC).');
    if (placed && !form.company.trim()) return setErr('Enter the company.');
    if (!editing && !photo) return setErr("Add the student's photo.");
    setSaving(true);
    try {
      const body = { ...form, ...(photo || {}) };
      const saved = editing ? await updateBrandforgeShare(initial.id, body) : await createBrandforgeShare(body);
      flash(saved.sync?.status === 'sent' ? `${saved.name} sent to BrandForge` : saved.sync?.status === 'failed'
        ? `Saved, but not sent yet: ${saved.sync.error || 'BrandForge did not answer'} — it will retry automatically`
        : 'Saved — it will be sent as soon as BrandForge is connected', saved.sync?.status === 'failed' ? 'err' : 'ok');
      onSaved(saved);
    } catch (e2) {
      setErr(errOf(e2, 'Could not save'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={editing ? 'Edit shared student' : 'Share a student with BrandForge'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex gap-2">
          {KINDS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setForm((f) => ({ ...f, kind: id }))}
              className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-extrabold cursor-pointer ${form.kind === id ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50'}`}>
              <Icon className="w-4 h-4" />{label}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-[150px_1fr] gap-4">
          <div>
            <label className={labelCls}>Photo {editing ? '(change)' : '*'}</label>
            <button type="button" onClick={() => fileRef.current?.click()}
              className="w-full aspect-[4/5] rounded-xl border-2 border-dashed border-sky-200 bg-sky-50/50 hover:bg-sky-50 flex flex-col items-center justify-center overflow-hidden cursor-pointer">
              {preview ? <img src={preview} alt="" className="w-full h-full object-cover" /> : (<><ImagePlus className="w-7 h-7 text-sky-400" /><span className="text-[10.5px] font-bold text-sky-700 mt-1">Add photo</span></>)}
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { choosePhoto(e.target.files?.[0]); e.target.value = ''; }} />
            <p className="text-[10px] text-slate-400 mt-1">Clear face photo; certificate / offer-letter photo also fine.</p>
          </div>

          <div className="space-y-3">
            <StudentPicker onPick={pick} />
            <div className="grid sm:grid-cols-2 gap-3">
              <div><label className={labelCls}>Student name *</label><input className={inputCls} value={form.name} onChange={set('name')} maxLength={120} /></div>
              <div><label className={labelCls}>Student ID</label><input className={inputCls} value={form.studentCode} onChange={set('studentCode')} maxLength={40} /></div>
              <div><label className={labelCls}>Course</label><input className={inputCls} value={form.course} onChange={set('course')} maxLength={120} /></div>
              <div><label className={labelCls}>Branch</label><input className={inputCls} value={form.branch} onChange={set('branch')} maxLength={120} /></div>
            </div>
          </div>
        </div>

        {!placed ? (
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Certification cleared *</label>
              <input className={inputCls} list="bf-credentials" value={form.credential} onChange={set('credential')} maxLength={60} />
              <datalist id="bf-credentials">{CREDENTIALS.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <div><label className={labelCls}>Cleared on</label><input type="date" className={inputCls} value={form.clearedOn} onChange={set('clearedOn')} /></div>
            <div><label className={labelCls}>Score (optional)</label><input className={inputCls} value={form.score} onChange={set('score')} maxLength={20} placeholder="e.g. 86%" /></div>
          </div>
        ) : (
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className={labelCls}>Company *</label><input className={inputCls} value={form.company} onChange={set('company')} maxLength={120} /></div>
            <div><label className={labelCls}>Job role</label><input className={inputCls} value={form.jobRole} onChange={set('jobRole')} maxLength={120} placeholder="e.g. Medical Coder" /></div>
            <div><label className={labelCls}>Package</label><input className={inputCls} value={form.package} onChange={set('package')} maxLength={60} placeholder="e.g. 3.2 LPA" /></div>
            <div><label className={labelCls}>Placed on</label><input type="date" className={inputCls} value={form.placedOn} onChange={set('placedOn')} /></div>
            <div><label className={labelCls}>Job location</label><input className={inputCls} value={form.location} onChange={set('location')} maxLength={120} /></div>
            <div>
              <label className={labelCls}>Certification (if any)</label>
              <input className={inputCls} list="bf-credentials" value={form.credential} onChange={set('credential')} maxLength={60} />
            </div>
          </div>
        )}

        <div className="grid sm:grid-cols-[1fr_2fr] gap-3">
          <div><label className={labelCls}>Trainer</label><input className={inputCls} value={form.trainerName} onChange={set('trainerName')} maxLength={120} /></div>
          <div><label className={labelCls}>Note for BrandForge (optional)</label><input className={inputCls} value={form.note} onChange={set('note')} maxLength={1000} placeholder="Quote from the student, achievement, anything to highlight…" /></div>
        </div>

        {err && <div className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{err}</div>}

        <div className="flex justify-end gap-2">
          <Btn tone="light" onClick={onClose} disabled={saving}>Cancel</Btn>
          <Btn tone="teal" type="submit" disabled={saving}><Send className="w-3.5 h-3.5" />{saving ? 'Sending…' : editing ? 'Save & send again' : 'Share with BrandForge'}</Btn>
        </div>
      </form>
    </Modal>
  );
}

export default function BrandforgeSharePanel({ team = 'trainer' }) {
  const [kind, setKind] = useState('certified');
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // 'new' | share | null
  const [busyId, setBusyId] = useState('');
  const [flash, flashNode] = useFlash();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getBrandforgeShares({ kind, q: q.trim() || undefined, mine: mine ? 1 : undefined, page, limit: PAGE_SIZE }));
      setError('');
    } catch (e) {
      setError(errOf(e, 'Could not load shared students'));
    } finally {
      setLoading(false);
    }
  }, [kind, q, mine, page]);

  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [load, q]);

  const counts = data?.counts || {};
  const tabs = useMemo(() => KINDS.map((k) => ({ id: k.id, label: k.label, count: counts[k.id] ?? null })), [counts]);
  const rows = data?.results || [];

  const resend = async (s) => {
    setBusyId(s.id);
    try {
      const r = await resendBrandforgeShare(s.id);
      flash(r.sync?.status === 'sent' ? `${s.name} sent to BrandForge` : `Not sent: ${r.sync?.error || 'try again later'}`, r.sync?.status === 'sent' ? 'ok' : 'err');
      load();
    } catch (e) { flash(errOf(e, 'Could not send'), 'err'); } finally { setBusyId(''); }
  };
  const remove = async (s) => {
    if (!window.confirm(`Remove ${s.name}? It will also be removed from BrandForge.`)) return;
    setBusyId(s.id);
    try { await deleteBrandforgeShare(s.id); flash(`${s.name} removed`); load(); } catch (e) { flash(errOf(e, 'Could not remove'), 'err'); } finally { setBusyId(''); }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      <Card
        title="Share with BrandForge"
        sub={team === 'cccp'
          ? 'Share placed and CPC cleared students with photos — the BrandForge marketing team receives them in their portal for posts and creatives.'
          : 'Share your CPC cleared and placed students with photos — the BrandForge marketing team receives them in their portal.'}
        right={<div className="flex gap-2"><Reload onClick={load} loading={loading} /><Btn tone="teal" onClick={() => setEditing('new')}><Send className="w-3.5 h-3.5" />Share a student</Btn></div>}
      >
        {data && data.connected === false && (
          <div className="mb-3 text-[11.5px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            BrandForge is not connected yet. You can still share — students are saved and sent automatically once the admin connects BrandForge.
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Tabs tabs={tabs} value={kind} onChange={(v) => { setKind(v); setPage(1); }} />
          <div className="relative flex-1 min-w-[200px] max-w-sm ml-auto">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input className={`${inputCls} pl-8`} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search name, ID, course, company…" />
          </div>
          {data?.seesAll && (
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer">
              <input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setPage(1); }} />Only mine
            </label>
          )}
        </div>
      </Card>

      {error ? <Empty>{error}</Empty> : !data ? <Empty>Loading…</Empty> : rows.length === 0 ? (
        <Empty>{q ? 'No matching students.' : `No ${kind === 'placed' ? 'placed' : 'CPC cleared'} students shared yet — use “Share a student”.`}</Empty>
      ) : (
        <>
          <div className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3 ${loading ? 'opacity-60' : ''}`}>
            {rows.map((s) => <ShareCard key={s.id} share={s} busy={busyId === s.id} onEdit={setEditing} onResend={resend} onDelete={remove} />)}
          </div>
          {data.pages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <Btn tone="light" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Btn>
              <span className="text-xs font-bold text-slate-600">Page {page} of {data.pages}</span>
              <Btn tone="light" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Next</Btn>
            </div>
          )}
        </>
      )}

      {editing && (
        <ShareForm
          initial={editing === 'new' ? { kind } : editing}
          flash={flash}
          onClose={() => setEditing(null)}
          onSaved={(saved) => { setEditing(null); if (saved.kind !== kind) setKind(saved.kind); else load(); }}
        />
      )}
      {flashNode}
    </div>
  );
}
