import React, { useMemo, useState } from 'react';
import { Download, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';
import { HR_BRANCH_FILTERS } from '../constants/branches';
import { matchMisSheet, getMisExtras, notifyDataUpdate } from '../services/api';

/**
 * Match a branch MIS sheet with the portal: preview first, then apply.
 * Students already here are corrected, missing ones are added, unclear ones are only
 * listed. Fees and receipts are compared but never changed.
 */
const CHUNK = 25;
const GROUPS = [
  ['update', 'To correct', 'text-sky-700'], ['updated', 'Corrected', 'text-sky-700'],
  ['new', 'To add', 'text-emerald-700'], ['added', 'Added', 'text-emerald-700'],
  ['check', 'Check by hand', 'text-amber-700'], ['failed', 'Failed', 'text-rose-700'],
  ['same', 'Already correct', 'text-slate-500']
];
const LABEL = Object.fromEntries(GROUPS.map(([k, l]) => [k, l]));
const branchChoices = (Array.isArray(HR_BRANCH_FILTERS) ? HR_BRANCH_FILTERS : [])
  .map((b) => (typeof b === 'string' ? { value: b, label: b } : b))
  .filter((b) => b?.value && !/^(all|online)$/i.test(b.value));

function saveCsv(filename, rows) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The same student twice for one course in a sheet: only the first row is used,
// otherwise the second row would overwrite the first one's joining date.
function holdRepeats(list) {
  const seen = new Map();
  return list.map((r) => {
    if (!['same', 'update', 'new'].includes(r.status)) return r;
    const digits = String(r.phone || '').replace(/\D/g, '');
    const keys = [r._id && `id:${r._id}`, digits.length >= 10 && `${digits.slice(-10)}|${r.family}|${String(r.name || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 5)}`].filter(Boolean);
    const first = keys.map((k) => seen.get(k)).find(Boolean);
    if (first) return { ...r, status: 'check', changes: [], notes: [`Same student and course as row ${first}`, ...(r.notes || [])] };
    keys.forEach((k) => seen.set(k, r.rowNo));
    return r;
  });
}

export default function MisMatchPanel({ students, year, onBusy, onApplied }) {
  const many = students.some((s) => s.misBranch); // several branch files: each row knows its branch
  const [hrBranch, setHrBranch] = useState('');
  const [keepOldHr, setKeepOldHr] = useState(false);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState(0);
  const [results, setResults] = useState(null);
  const [extras, setExtras] = useState(null);
  const [applied, setApplied] = useState(false);
  const [show, setShow] = useState('');
  const [error, setError] = useState('');

  const counts = useMemo(() => {
    const c = {};
    (results || []).forEach((r) => { c[r.status] = (c[r.status] || 0) + 1; });
    return c;
  }, [results]);
  const toApply = (counts.update || 0) + (counts.new || 0);
  const shown = (results || []).filter((r) => (show ? r.status === show : r.status !== 'same')).slice(0, 300);

  const run = async (apply) => {
    const rows = apply
      ? students.filter((s) => results.some((r) => r.rowNo === s.rowNo && ['update', 'new'].includes(r.status)))
      : students;
    if (apply && !window.confirm(`Change the portal now? ${counts.update || 0} students will be corrected and ${counts.new || 0} added. The old values are saved in the file you can download after this.`)) return;
    setError(''); setBusy(apply ? 'Updating the portal' : 'Comparing'); setDone(0); if (onBusy) onBusy(true);
    const all = [];
    try {
      let i = 0;
      while (i < rows.length) {
        // One request holds rows of one branch only
        const branch = rows[i].misBranch || hrBranch;
        const part = [];
        while (i < rows.length && part.length < CHUNK && (rows[i].misBranch || hrBranch) === branch) { part.push(rows[i]); i += 1; }
        try {
          const res = await matchMisSheet({ students: part.map(({ misBranch: _b, ...x }) => x), hrBranch: branch, apply, keepOldHr });
          all.push(...(res.results || []));
        } catch (err) {
          const msg = err?.response?.data?.error || err.message || 'Could not reach the server';
          // Preview: stop at once. Apply: the reply was lost, so the row may or may not be saved.
          if (!apply) throw new Error(msg);
          part.forEach((p) => all.push({ rowNo: p.rowNo, name: p.name, phone: p.phone, course: p.course, status: 'failed', changes: [], notes: [`${msg} — compare again to see if it was saved`] }));
        }
        setDone(i);
      }
      const byRow = new Map(all.map((r) => [r.rowNo, r]));
      const next = apply ? results.map((r) => byRow.get(r.rowNo) || r) : holdRepeats(all);
      setResults(next); setApplied(apply); setShow('');
      if (!apply) {
        const ids = next.flatMap((r) => [r._id, ...(r.nearIds || [])]).filter(Boolean);
        const byBranch = new Map();
        students.forEach((s) => { const b = s.misBranch || hrBranch; if (!byBranch.has(b)) byBranch.set(b, new Set()); if (s.hrName) byBranch.get(b).add(s.hrName); });
        const found = new Map();
        for (const [b, names] of byBranch) {
          const ex = await getMisExtras({ hrNames: [...names], hrBranch: b, year, matchedIds: ids });
          (ex.extras || []).forEach((e) => found.set(e.studentId || `${e.name}|${e.phone}`, e));
        }
        setExtras([...found.values()]);
      } else {
        notifyDataUpdate('students'); notifyDataUpdate('leads');
        if (onApplied) onApplied(next);
      }
    } catch (e) {
      setError(e?.response?.data?.error || e.message);
    } finally {
      setBusy(''); if (onBusy) onBusy(false);
    }
  };

  const download = () => saveCsv(`Portal_Match_${applied ? 'Done' : 'Preview'}_${Date.now()}.csv`, [
    ['SHEET ROW', 'RESULT', 'STUDENT ID', 'NAME', 'CONTACT', 'COURSE', 'WHAT CHANGED', 'OLD VALUE', 'NEW VALUE', 'NOTE'],
    ...results.flatMap((r) => (r.changes?.length ? r.changes : [{}]).map((c) => [
      r.rowNo, LABEL[r.status] || r.status, r.studentId, r.name, r.phone, r.course, c.label || '', c.from || '', c.to || '', (r.notes || []).join(' · ')
    ])),
    ...(extras || []).map((e) => ['', 'In portal, not in sheet', e.studentId, e.name, e.phone, e.course, '', '', '', `HR ${e.hrName} · ${e.branch} · joined ${e.joined}`])
  ]);

  return (
    <div className="border border-sky-200 bg-sky-50/50 rounded-xl p-3 space-y-3">
      <div className="flex items-end gap-2 flex-wrap">
        <div className="flex-1 min-w-[220px]">
          <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-sky-700" /> Match with portal</div>
          <p className="text-[11px] text-slate-600 mt-0.5">Corrects students already in the portal and adds only the missing ones. Fees are compared, not changed. Nothing is saved until you press Update portal.</p>
        </div>
        {!many && <label className="text-[11px] font-bold text-slate-700">
          Branch of the HRs in this sheet
          <select value={hrBranch} disabled={Boolean(busy)} onChange={(e) => { setHrBranch(e.target.value); setResults(null); setExtras(null); }} className="mt-1 block border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white">
            <option value="">— Select branch —</option>
            {branchChoices.map((b) => <option key={b.value} value={b.value}>{b.label || b.value}</option>)}
          </select>
        </label>}
        <button type="button" onClick={() => run(false)} disabled={Boolean(busy) || (!many && !hrBranch) || !students.length} className="bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white text-xs font-bold px-4 py-2 rounded-xl">
          Compare {students.length} rows
        </button>
      </div>

      <label className="flex items-start gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
        <input type="checkbox" checked={keepOldHr} disabled={Boolean(busy)} onChange={(e) => { setKeepOldHr(e.target.checked); setResults(null); setExtras(null); }} className="mt-0.5" />
        <span>Also add students of HRs who have no login (left staff), under the HR name written in the sheet. Their Branch Head will see them.</span>
      </label>

      {busy && <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"><RefreshCw className="w-4 h-4 animate-spin" /> {busy} {done} / {students.length}…</div>}
      {error && <div className="text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2 flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</div>}

      {results && !busy && (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            {GROUPS.filter(([k]) => counts[k]).map(([k, l, c]) => (
              <button type="button" key={k} onClick={() => setShow(show === k ? '' : k)} className={`text-xs font-bold px-3 py-1.5 rounded-lg border bg-white ${c} ${show === k ? 'border-slate-900' : 'border-slate-200'}`}>{l}: {counts[k]}</button>
            ))}
            {extras?.length > 0 && <span className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-violet-700">In portal, not in sheet: {extras.length}</span>}
            <button type="button" onClick={download} className="ml-auto flex items-center gap-1.5 border border-slate-300 bg-white text-xs font-bold px-3 py-1.5 rounded-lg"><Download className="w-4 h-4" /> Download full list</button>
            {!applied && toApply > 0 && (
              <button type="button" onClick={() => run(true)} className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold px-4 py-2 rounded-xl">Update portal ({toApply})</button>
            )}
          </div>
          <div className="border border-slate-200 rounded-xl overflow-auto max-h-80 bg-white">
            <table className="min-w-full text-[11px]">
              <thead className="bg-slate-50 text-slate-600 font-bold uppercase sticky top-0"><tr>{['Row', 'Result', 'Student ID', 'Name', 'Course', 'Change', 'Note'].map((h) => <th key={h} className="px-2 py-2 text-left">{h}</th>)}</tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.rowNo} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-1.5 text-slate-500">{r.rowNo}</td>
                    <td className="px-2 py-1.5 font-bold whitespace-nowrap">{LABEL[r.status] || r.status}</td>
                    <td className="px-2 py-1.5 font-mono">{r.studentId}</td>
                    <td className="px-2 py-1.5 font-semibold whitespace-nowrap">{r.name}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{r.course}</td>
                    <td className="px-2 py-1.5">{(r.changes || []).map((c) => <div key={c.field}>{c.label}: <span className="text-slate-500">{c.from || 'blank'}</span> → <b>{c.to}</b></div>)}</td>
                    <td className="px-2 py-1.5 text-slate-600">{(r.notes || []).join(' · ')}</td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={7} className="px-3 py-4 text-center text-slate-500">Everything in this sheet already matches the portal.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
