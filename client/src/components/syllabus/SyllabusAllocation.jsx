import React, { useEffect, useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { getSyllabusAllocation, saveSyllabusAllocation } from '../../services/api';

const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;

// Which trainers can see this syllabus. The Head of Training and Trainer Managers choose.
export default function SyllabusAllocation({ course, allocatedTo = [], canAllocate, onSaved, flash }) {
  const [open, setOpen] = useState(false);
  const names = allocatedTo.map((a) => a.trainerName || a.trainerId);
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 font-montserrat ${names.length ? 'bg-white border-slate-200' : 'bg-amber-50 border-amber-200'}`}>
      <Users className={`w-5 h-5 shrink-0 ${names.length ? 'text-teal-700' : 'text-amber-700'}`} />
      <div className="flex-1 min-w-[200px]">
        <div className="text-sm font-bold">{names.length ? `Allocated to ${names.length} trainer${names.length === 1 ? '' : 's'}` : 'Not allocated to any trainer'}</div>
        <div className="text-sm text-slate-700">{names.length ? `${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}` : 'Trainers cannot see this syllabus until it is allocated to them.'}</div>
      </div>
      {canAllocate && <button type="button" onClick={() => setOpen(true)} className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold cursor-pointer">Allocate trainers</button>}
      {open && <AllocateModal course={course} flash={flash} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} />}
    </div>
  );
}

function AllocateModal({ course, flash, onClose, onSaved }) {
  const [rows, setRows] = useState(null);
  const [on, setOn] = useState(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    getSyllabusAllocation(course)
      .then((d) => { if (alive) { setRows(d.trainers || []); setOn(new Set((d.trainers || []).filter((t) => t.allocated).map((t) => t.trainerId))); } })
      .catch((e) => { if (alive) { setRows([]); setError(errOf(e, 'Could not load the trainers')); } });
    return () => { alive = false; };
  }, [course]);
  const teaching = (rows || []).filter((t) => t.batches > 0);
  const shown = useMemo(() => (rows || []).filter((t) => `${t.trainerName} ${t.branch}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q]);
  const add = (rows || []).filter((t) => on.has(t.trainerId) && !t.allocated).map((t) => t.trainerId);
  const remove = (rows || []).filter((t) => !on.has(t.trainerId) && t.allocated).map((t) => t.trainerId);
  const toggle = (id) => setOn((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const save = async () => {
    setBusy(true); setError('');
    try {
      await saveSyllabusAllocation({ course, add, remove });
      flash(`${course}: allocation saved.`);
      onSaved();
    } catch (e) { setError(errOf(e, 'Could not save the allocation')); setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4 font-montserrat" role="dialog" aria-modal="true" aria-labelledby="allocate-title">
      <div className="bg-white rounded-2xl p-6 w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl">
        <h3 id="allocate-title" className="text-lg font-extrabold">Allocate {course}</h3>
        <p className="mt-1 text-sm text-slate-600">Ticked trainers can see this syllabus and mark its modules. Others cannot.</p>
        {error && <p role="alert" className="mt-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search trainer or branch" placeholder="Search trainer or branch" className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm" />
          </div>
          {teaching.length > 0 && <button type="button" onClick={() => setOn((s) => new Set([...s, ...teaching.map((t) => t.trainerId)]))} className="px-3 py-2 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 text-sm font-bold cursor-pointer">Tick trainers teaching it now ({teaching.length})</button>}
        </div>
        <div className="mt-3 flex-1 min-h-0 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
          {!rows && <p className="p-6 text-sm text-slate-600 text-center">Loading trainers…</p>}
          {rows && !shown.length && <p className="p-6 text-sm text-slate-600 text-center">No trainers found.</p>}
          {shown.map((t) => (
            <label key={t.trainerId} className="flex items-center gap-3 px-3 py-2.5 text-sm cursor-pointer hover:bg-slate-50">
              <input type="checkbox" checked={on.has(t.trainerId)} onChange={() => toggle(t.trainerId)} className="w-4 h-4 accent-teal-700" />
              <span className="flex-1 min-w-0"><b>{t.trainerName}</b>{t.branch && <span className="text-slate-600"> · {t.branch}</span>}</span>
              {t.batches > 0 && <span className="text-xs font-semibold text-teal-800 whitespace-nowrap">{t.batches} batch{t.batches === 1 ? '' : 'es'} now</span>}
            </label>
          ))}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
          <button type="button" disabled={busy || !(add.length + remove.length)} onClick={save} className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold disabled:opacity-50 cursor-pointer">{busy ? 'Saving…' : 'Save allocation'}</button>
        </div>
      </div>
    </div>
  );
}
