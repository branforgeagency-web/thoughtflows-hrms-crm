import React, { useState } from 'react';
import { RefreshCw, Undo2 } from 'lucide-react';
import { undoBulkTrainerAllocation } from '../services/api';

// Undo a trainer allocation sheet uploaded earlier: check first, then confirm.
const istDay = (back = 0) => new Date(Date.now() + 330 * 60000 - back * 864e5).toISOString().slice(0, 10);
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function UndoTrainerUpload({ onDone }) {
  const [date, setDate] = useState(istDay(1));
  const [actor, setActor] = useState('');
  const [found, setFound] = useState(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const clear = () => { setFound(null); setResult(null); setSure(false); setError(''); };
  const check = async () => {
    clear(); setBusy(true);
    try {
      const r = await undoBulkTrainerAllocation({ date, dryRun: true });
      setFound(r); setActor(r.uploaders[0] ?? '');
    } catch (e) { setError(errOf(e)); } finally { setBusy(false); }
  };
  const rows = (found?.rows || []).filter((r) => r.by === actor);
  const go = rows.filter((r) => !r.skip);
  const stay = rows.filter((r) => r.skip);
  const run = async () => {
    setBusy(true); setError('');
    try {
      setResult(await undoBulkTrainerAllocation({ date, actor, dryRun: false, expected: go.length }));
      setFound(null); setSure(false); onDone?.();
    } catch (e) { setError(errOf(e)); setSure(false); if (e?.response?.status === 409) setFound(null); } finally { setBusy(false); }
  };

  return (
    <div className="border border-slate-200 rounded-xl p-4 space-y-3 text-xs text-slate-800">
      <div>
        <h3 className="text-sm font-extrabold flex items-center gap-1.5"><Undo2 className="w-4 h-4 text-slate-500" /> Undo an earlier upload</h3>
        <p className="text-slate-600 mt-0.5">Puts the students back to the trainer and batch they had before that upload. Student records, admissions and fees are not deleted.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="font-bold text-slate-700">Uploaded on
          <input type="date" value={date} max={istDay()} onChange={(e) => { setDate(e.target.value); clear(); }} className="mt-1 block border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-medium" />
        </label>
        <button type="button" onClick={check} disabled={busy || !date} className="flex items-center gap-1.5 border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-lg px-3 py-2.5 font-bold">
          {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />} Check this upload
        </button>
        {found?.uploaders.length > 1 && (
          <label className="font-bold text-slate-700">Uploaded by
            <select value={actor} onChange={(e) => { setActor(e.target.value); setSure(false); }} className="mt-1 block border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-medium">
              {found.uploaders.map((u) => <option key={u} value={u}>{u || 'Unknown'} ({found.rows.filter((r) => r.by === u).length})</option>)}
            </select>
          </label>
        )}
      </div>
      {error && <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-800 font-semibold rounded-lg px-3 py-2">{error}</div>}
      {found && !rows.length && <p className="font-semibold text-slate-600">No trainer sheet upload found on this date.</p>}
      {found && rows.length > 0 && (
        <>
          <p className="font-bold">Uploaded by {actor || 'unknown'}: {plural(go.length, 'student')} will go back{stay.length ? `, ${stay.length} will stay as they are` : ''}.</p>
          <div className="max-h-64 overflow-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 text-slate-600 sticky top-0"><tr><th className="px-2 py-1.5">Student</th><th className="px-2 py-1.5">Now (from upload)</th><th className="px-2 py-1.5">After undo</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {[...stay, ...go].map((r) => (
                  <tr key={r._id}>
                    <td className="px-2 py-1.5"><b>{r.name}</b><div className="font-mono text-slate-500">{r.studentId}</div></td>
                    <td className="px-2 py-1.5">{r.trainerName}<div className="text-slate-500">{r.batchName}</div></td>
                    <td className="px-2 py-1.5">{r.skip ? <span className="text-amber-800">No change: {r.skip}</span> : <>{r.backTrainerName || 'No trainer'}<div className="text-slate-500">{r.backBatch || 'No batch'}</div></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {go.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 font-semibold cursor-pointer"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="accent-rose-600" /> I have checked this list</label>
              <button type="button" onClick={run} disabled={!sure || busy} className="bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-bold px-4 py-2 rounded-lg">{busy ? 'Undoing…' : `Undo for ${plural(go.length, 'student')}`}</button>
            </div>
          )}
        </>
      )}
      {result && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-3 py-2 space-y-1">
          <p className="font-bold">{plural(result.undone.length, 'student')} put back. {plural(result.removedBatches.length, 'empty batch').replace('batchs', 'batches')} removed.</p>
          {result.left.map((r) => <p key={r._id}>{r.name}: no change, {r.skip}.</p>)}
        </div>
      )}
    </div>
  );
}
