import React, { useState } from 'react';
import { getHandoverDesk, bulkHandoverStudents } from '../services/api';

const MAX = 500; // same limit as the server
const idOf = (s) => String(s?._id || '');
const count = (n) => `${n} student${n === 1 ? '' : 's'}`;

// Bulk handover on the HR Handover Desk: Select all · N selected · Hand over selected.
// Students with an incomplete checklist go only when HR confirms the checklist for them.
export default function HrBulkHandover({ pageStudents, picked, setPicked, isComplete, leaders, leaderGroups, trainers, listParams }) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [verify, setVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState(null);

  const pickedIds = new Set(picked.map(idOf));
  const pageOn = pageStudents.length > 0 && pageStudents.every((s) => pickedIds.has(idOf(s)));
  // A note for the trainer ticks the "Trainer note" item, as in a single handover
  const complete = (s) => isComplete(note.trim() ? { ...s, checklist: { ...(s.checklist || {}), trainerNote: true } } : s);
  const incomplete = picked.filter((s) => !complete(s)).length;
  const going = verify ? picked.length : picked.length - incomplete;

  const togglePage = () => {
    setMessage('');
    const onPage = new Set(pageStudents.map(idOf));
    setPicked(pageOn ? picked.filter((s) => !onPage.has(idOf(s))) : [...picked, ...pageStudents.filter((s) => !pickedIds.has(idOf(s)))]);
  };

  const selectAll = async () => {
    setFinding(true);
    setMessage('');
    try {
      const r = await getHandoverDesk({ ...listParams, select: 1 });
      setPicked(r.students || []);
      if (r.total > r.max) setMessage(`Selected the latest ${r.max} of ${r.total} students. Hand these over, then select the rest.`);
    } catch (e) {
      setMessage(e?.response?.data?.error || 'Could not select the students. Please try again.');
    } finally {
      setFinding(false);
    }
  };

  const start = () => {
    setTarget(`head:${leaders[0]?.id || ''}`);
    setNote(''); setVerify(false); setError(''); setResult(null);
    setOpen(true);
  };

  const submit = async () => {
    if (busy || !going) return;
    setBusy(true);
    setError('');
    try {
      const [kind, ...rest] = target.split(':');
      const id = rest.join(':');
      const r = await bulkHandoverStudents({
        ids: picked.map(idOf),
        ...(kind === 'trainer' ? { trainerId: id } : { headOfTrainerId: leaders.some((l) => l.id === id) ? id : '' }),
        trainerNote: note.trim(),
        verifyChecklist: verify
      });
      const done = new Set(r.done || []);
      setPicked(picked.filter((s) => !done.has(idOf(s))));
      setResult(r);
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not finish. Refresh the page to see who was handed over, then try the rest again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <label className="flex items-center gap-2 font-bold text-teal-900 cursor-pointer">
            <input type="checkbox" checked={pageOn} onChange={togglePage} disabled={!pageStudents.length} className="w-4 h-4 accent-teal-600 cursor-pointer" />
            Select this page ({pageStudents.length})
          </label>
          <button type="button" onClick={selectAll} disabled={finding || !pageStudents.length} className="font-bold text-teal-700 underline underline-offset-2 cursor-pointer disabled:opacity-50">
            {finding ? 'Selecting…' : 'Select all in this list'}
          </button>
          <span className="font-medium text-teal-800">{picked.length ? `${picked.length} selected` : 'Tick students to hand them over together'}</span>
        </div>
        {picked.length > 0 && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { setPicked([]); setMessage(''); }} className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer">Clear</button>
            <button type="button" onClick={start} disabled={picked.length > MAX} className="px-3.5 py-1.5 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white font-bold cursor-pointer disabled:opacity-50">Hand over selected ({picked.length})</button>
          </div>
        )}
        {(message || picked.length > MAX) && <div className="w-full font-semibold text-amber-800">{picked.length > MAX ? `Select up to ${MAX} students at a time.` : message}</div>}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Bulk handover" className="bg-white rounded-3xl p-6 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 space-y-4 text-xs">
            <h3 className="font-extrabold text-slate-900 text-base border-b border-slate-100 pb-3">{result ? 'Bulk handover finished' : `Hand over ${count(picked.length)}`}</h3>

            {result ? (
              <>
                <p className="font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">{count(result.done.length)} handed over to {result.target}.</p>
                {result.skipped.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    <b>Not handed over ({result.skipped.length})</b>
                    <div className="max-h-48 overflow-y-auto mt-1 space-y-0.5">
                      {result.skipped.map((s) => <div key={s.id}>{s.name || s.id}{s.studentId ? ` (${s.studentId})` : ''}: {s.reason}</div>)}
                    </div>
                  </div>
                )}
                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button type="button" onClick={() => setOpen(false)} className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white font-bold cursor-pointer">Done</button>
                </div>
              </>
            ) : (
              <>
                <label className="block">
                  <span className="font-bold text-slate-700 block mb-1">Hand over to</span>
                  <select value={target} onChange={(e) => setTarget(e.target.value)} disabled={busy} className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-medium">
                    {leaderGroups.map(([kind, title]) => {
                      const people = leaders.filter((l) => l.kind === kind);
                      return people.length > 0 && (
                        <optgroup key={kind} label={title}>
                          {people.map((l) => <option key={l.id} value={`head:${l.id}`}>{l.name} · {l.role}{kind !== 'head' && l.branch ? ` · ${l.branch}` : ''}</option>)}
                        </optgroup>
                      );
                    })}
                    {trainers.length > 0 && (
                      <optgroup label="Trainers (all selected students go to this trainer)">
                        {trainers.filter((t) => !leaders.some((l) => l.id === t.trainerId || (l.email && l.email === String(t.email || '').toLowerCase())))
                          .map((t) => <option key={t.trainerId} value={`trainer:${t.trainerId}`}>{t.trainerName}{t.branchName ? ` · ${t.branchName}` : ''}{t.expertCourse ? ` · ${t.expertCourse}` : ''}</option>)}
                      </optgroup>
                    )}
                  </select>
                </label>

                <label className="block">
                  <span className="font-bold text-slate-700 block mb-1">Handover note for all of them (optional)</span>
                  <textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} placeholder="For example: Online CPC, 3 PM batch" className="w-full p-2.5 rounded-xl border border-slate-200" />
                  <span className="text-[11px] text-slate-500">Leave it empty to keep each student's own note.</span>
                </label>

                {(incomplete > 0 || verify) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-900 space-y-2">
                    <p><b>{count(incomplete)}</b> with an incomplete checklist will not be handed over unless you confirm below.</p>
                    <label className="flex items-start gap-2 font-bold cursor-pointer">
                      <input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} disabled={busy} className="w-4 h-4 mt-px accent-teal-600 flex-shrink-0" />
                      I have checked all 10 checklist items for these students. Mark them complete.
                    </label>
                  </div>
                )}

                {error && <p role="alert" className="font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}

                <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                  <button type="button" onClick={() => setOpen(false)} disabled={busy} className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer disabled:opacity-50">Cancel</button>
                  <button type="button" onClick={submit} disabled={busy || !going} className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] disabled:opacity-50 text-white font-bold cursor-pointer">{busy ? 'Handing over…' : `Hand over ${count(going)}`}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
