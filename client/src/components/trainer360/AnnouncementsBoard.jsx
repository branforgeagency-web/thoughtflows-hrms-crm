import React, { useCallback, useEffect, useState } from 'react';
import { Megaphone, BookOpen, ScrollText, Pin, Trash2, Plus, ExternalLink } from 'lucide-react';
import { getStaffAnnouncements, createStaffAnnouncement, readStaffAnnouncement, pinStaffAnnouncement, deleteStaffAnnouncement, getSubjectPods } from '../../services/api';
import { UpcomingEventsCard } from '../events/EventsWidgets';
import { Card, Btn, Pill, Empty, Tabs, Reload, Modal, useFlash, errOf, fmtDate, fmtWhen, inputCls, labelCls } from './ui';

// Announcements for trainers: management announcements, academic updates and
// coding-guideline updates (CPT / ICD-10-CM / HCPCS changes). Head / Manager / TL post.
const CAT = {
  management: { label: 'Management', tone: 'violet', icon: Megaphone },
  academic: { label: 'Academic update', tone: 'blue', icon: BookOpen },
  guideline: { label: 'Guideline update', tone: 'amber', icon: ScrollText }
};
const CODESETS = ['CPT', 'ICD-10-CM', 'ICD-10-PCS', 'HCPCS', 'NCCI / Modifiers', 'E/M', 'Risk adjustment (HCC)', 'Other'];

export default function AnnouncementsBoard({ isLeader = false }) {
  const [cat, setCat] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(null);
  const [pods, setPods] = useState([]);
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await getStaffAnnouncements(cat ? { category: cat } : {})); } catch (e) { flash(errOf(e), 'err'); }
    setLoading(false);
  }, [cat, flash]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (form && isLeader && !pods.length) getSubjectPods().then((d) => setPods(d.pods || [])).catch(() => {}); }, [form, isLeader, pods.length]);
  const markRead = (a) => { if (!a.read) { readStaffAnnouncement(a._id).catch(() => {}); setItems((l) => l.map((x) => (x._id === a._id ? { ...x, read: true } : x))); } };
  const save = async () => { try { await createStaffAnnouncement(form); setForm(null); flash('Posted'); load(); } catch (e) { flash(errOf(e), 'err'); } };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const unread = items.filter((a) => !a.read).length;

  return (
    <div className="space-y-4">
      {flashNode}
      <UpcomingEventsCard title="Upcoming events & placement drives" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={cat} onChange={setCat} tabs={[{ id: '', label: 'All', count: unread || undefined }, ...Object.entries(CAT).map(([k, v]) => ({ id: k, label: v.label }))]} />
        <div className="flex gap-2"><Reload onClick={load} loading={loading} />{isLeader && <Btn tone="teal" onClick={() => setForm({ category: cat || 'academic', title: '', body: '', pinned: false })}><Plus className="w-3.5 h-3.5" />Post</Btn>}</div>
      </div>
      {items.length ? items.map((a) => {
        const c = CAT[a.category] || CAT.academic;
        const Icon = c.icon;
        return (
          <Card key={a._id} className={a.read ? '' : '!border-sky-300 !bg-sky-50/40'}>
            <div className="flex items-start gap-3" onMouseEnter={() => markRead(a)} onClick={() => markRead(a)}>
              <Icon className="w-5 h-5 text-sky-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {a.pinned && <Pin className="w-3.5 h-3.5 text-amber-500" />}
                  <b className="text-sm text-slate-900">{a.title}</b><Pill tone={c.tone}>{c.label}</Pill>
                  {a.codeSet && <Pill tone="gray">{a.codeSet}</Pill>}
                  {a.effectiveFrom && <Pill tone="red">Effective {fmtDate(a.effectiveFrom)}</Pill>}
                  {!a.read && <Pill tone="blue">New</Pill>}
                </div>
                {a.body && <p className="text-xs text-slate-700 mt-1.5 whitespace-pre-wrap">{a.body}</p>}
                {a.link && <a href={a.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 mt-1.5">Open reference <ExternalLink className="w-3 h-3" /></a>}
                <div className="text-[10.5px] text-slate-400 mt-1.5">{a.createdBy} · {fmtWhen(a.createdAt)}{a.branch ? ` · ${a.branch}` : ''}{isLeader ? ` · read by ${a.readCount}` : ''}</div>
              </div>
              {isLeader && (
                <div className="flex gap-1.5 shrink-0">
                  <button type="button" title={a.pinned ? 'Unpin' : 'Pin'} className="text-slate-400 hover:text-amber-500 cursor-pointer" onClick={(e) => { e.stopPropagation(); pinStaffAnnouncement(a._id, !a.pinned).then(load); }}><Pin className="w-4 h-4" /></button>
                  <button type="button" title="Delete" className="text-slate-400 hover:text-rose-600 cursor-pointer" onClick={(e) => { e.stopPropagation(); if (window.confirm('Delete this announcement?')) deleteStaffAnnouncement(a._id).then(load); }}><Trash2 className="w-4 h-4" /></button>
                </div>
              )}
            </div>
          </Card>
        );
      }) : <Empty>{loading ? 'Loading…' : 'No announcements.'}</Empty>}

      {form && (
        <Modal title="Post an announcement" onClose={() => setForm(null)} wide>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className={labelCls}>Category</label><select className={inputCls} value={form.category} onChange={set('category')}>{Object.entries(CAT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            <div><label className={labelCls}>Title</label><input className={inputCls} value={form.title} onChange={set('title')} /></div>
            {form.category === 'guideline' && <>
              <div><label className={labelCls}>Code set</label><select className={inputCls} value={form.codeSet || ''} onChange={set('codeSet')}><option value="">—</option>{CODESETS.map((c) => <option key={c}>{c}</option>)}</select></div>
              <div><label className={labelCls}>Effective from</label><input type="date" className={inputCls} value={form.effectiveFrom || ''} onChange={set('effectiveFrom')} /></div>
            </>}
            <div className="sm:col-span-2"><label className={labelCls}>Message</label><textarea rows={5} className={inputCls} value={form.body} onChange={set('body')} /></div>
            <div><label className={labelCls}>Reference link (optional)</label><input className={inputCls} value={form.link || ''} onChange={set('link')} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className={labelCls}>Branch (blank = all)</label><input className={inputCls} value={form.branch || ''} onChange={set('branch')} /></div>
              <div><label className={labelCls}>Pod</label><select className={inputCls} value={form.podId || ''} onChange={set('podId')}><option value="">All pods</option>{pods.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={form.pinned} onChange={set('pinned')} />Pin to top</label>
          </div>
          <div className="flex justify-end mt-3"><Btn tone="teal" disabled={!form.title.trim()} onClick={save}>Post</Btn></div>
        </Modal>
      )}
    </div>
  );
}
