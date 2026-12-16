import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, RefreshCw } from 'lucide-react';
import { getCommunityPosts, createCommunityPost, updateCommunityPost, deleteCommunityPost } from '../services/api';

// HR / CCCP / Training publish what students see in the Student Portal Explore
// sections: Community events, the next Convocation and Grow with TF openings.
const KIND = { event: 'Community event', convocation: 'Convocation', opportunity: 'Grow with TF opening' };
const EMPTY = { kind: 'event', title: '', date: '', time: '', venue: '', details: '', course: '', branch: '', hours: '', pay: '' };
const inp = 'w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0e6977]';
const fmt = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Ongoing');

export default function CommunityPostsManager() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [openRsvp, setOpenRsvp] = useState(null);

  const load = useCallback(async () => {
    try { setPosts(await getCommunityPosts()); } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setSaving(true); setError('');
    try {
      if (form._id) await updateCommunityPost(form._id, form); else await createCommunityPost(form);
      setForm(null); await load();
    } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setSaving(false); }
  };
  const toggleActive = async (p) => { await updateCommunityPost(p._id, { active: !p.active }).catch(() => {}); load(); };
  const remove = async (p) => {
    if (!window.confirm(`Delete "${p.title}"? Students will no longer see it.`)) return;
    await deleteCommunityPost(p._id).catch(() => {}); load();
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-2 items-center justify-between">
        <p className="text-xs text-slate-600 max-w-xl">What you publish here appears in every matching student's portal: events under TF Community, the next ceremony under Convocation, and openings under Grow with TF.</p>
        <div className="flex gap-2">
          <button type="button" onClick={load} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Refresh"><RefreshCw className="w-4 h-4" /></button>
          <button type="button" onClick={() => { setError(''); setForm({ ...EMPTY }); }} className="text-xs font-semibold text-white bg-[#0e6977] px-3 py-2 rounded-lg flex items-center gap-1"><Plus className="w-3.5 h-3.5" />New post</button>
        </div>
      </div>
      {error && !form && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</div>}

      {loading ? <div className="text-sm text-slate-500 p-6 text-center">Loading…</div> : posts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">Nothing published yet. Add the next convocation date, an alumni event or an expert opening.</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {posts.map((p) => (
            <div key={p._id} className={`bg-white rounded-2xl border p-4 ${p.active ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-70'}`}>
              <div className="flex justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{KIND[p.kind]}{p.active ? '' : ' · hidden'}</div>
                  <div className="font-bold text-slate-800 text-sm">{p.title}</div>
                  <div className="text-xs text-slate-500">{fmt(p.date)}{p.time ? ` · ${p.time}` : ''}{p.venue ? ` · ${p.venue}` : ''}</div>
                  <div className="text-[11px] text-slate-400">{p.course || 'All courses'} · {p.branch || 'All branches'}{p.hours ? ` · ${p.hours}` : ''}{p.pay ? ` · ${p.pay}` : ''}</div>
                </div>
                {p.kind === 'event' && <button type="button" onClick={() => setOpenRsvp(openRsvp === p._id ? null : p._id)} className="text-[11px] h-fit font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700">{(p.rsvps || []).length} going</button>}
              </div>
              {p.details && <p className="text-xs text-slate-700 mt-2 whitespace-pre-line">{p.details}</p>}
              {openRsvp === p._id && (
                <div className="mt-2 text-xs bg-slate-50 rounded-lg p-2 max-h-40 overflow-y-auto">
                  {(p.rsvps || []).length ? p.rsvps.map((r) => <div key={r.studentId}>{r.name} · {r.studentId}{r.branch ? ` · ${r.branch}` : ''}</div>) : 'No RSVPs yet.'}
                </div>
              )}
              <div className="flex gap-2 justify-end mt-3">
                <button type="button" onClick={() => toggleActive(p)} className="text-xs font-semibold text-slate-600 px-2.5 py-1.5 rounded-lg hover:bg-slate-100">{p.active ? 'Hide' : 'Show'}</button>
                <button type="button" onClick={() => { setError(''); setForm({ ...EMPTY, ...p }); }} className="text-xs font-semibold text-slate-700 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50">Edit</button>
                <button type="button" onClick={() => remove(p)} className="text-xs font-semibold text-rose-600 px-2 py-1.5 rounded-lg hover:bg-rose-50" aria-label="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setForm(null)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-slate-900">{form._id ? 'Edit post' : 'New post'}</h3>
            <label className="block text-xs font-semibold text-slate-600">Type
              <select value={form.kind} onChange={set('kind')} className={inp}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">Title
              <input value={form.title} onChange={set('title')} className={inp} placeholder={form.kind === 'convocation' ? 'Convocation, March 2027' : form.kind === 'opportunity' ? 'Weekend mock interview panel' : 'Alumni webinar: from coder to auditor'} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-semibold text-slate-600">Date{form.kind === 'opportunity' ? ' (optional)' : ''}<input type="date" value={form.date} onChange={set('date')} className={inp} /></label>
              <label className="block text-xs font-semibold text-slate-600">Time<input value={form.time} onChange={set('time')} className={inp} placeholder="10:00 AM" /></label>
            </div>
            <label className="block text-xs font-semibold text-slate-600">Venue or mode<input value={form.venue} onChange={set('venue')} className={inp} placeholder="Online, or branch address" /></label>
            {form.kind === 'opportunity' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold text-slate-600">Time commitment<input value={form.hours} onChange={set('hours')} className={inp} placeholder="2 hours / week" /></label>
                <label className="block text-xs font-semibold text-slate-600">Pay<input value={form.pay} onChange={set('pay')} className={inp} placeholder="Paid / Voluntary" /></label>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-semibold text-slate-600">Course (blank = all)<input value={form.course} onChange={set('course')} className={inp} placeholder="CPC" /></label>
              <label className="block text-xs font-semibold text-slate-600">Branch (blank = all)<input value={form.branch} onChange={set('branch')} className={inp} placeholder="Gandhipuram" /></label>
            </div>
            <label className="block text-xs font-semibold text-slate-600">Details<textarea value={form.details} onChange={set('details')} rows={4} className={inp} placeholder={form.kind === 'convocation' ? 'Dress code, guests allowed, reporting time…' : ''} /></label>
            {error && <div className="text-xs text-rose-700">{error}</div>}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setForm(null)} className="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-200">Cancel</button>
              <button type="button" disabled={saving} onClick={save} className="text-xs font-semibold text-white bg-[#0e6977] px-4 py-2 rounded-lg disabled:opacity-50">{saving ? 'Saving…' : 'Publish'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
