import React, { useEffect, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { getStudentLoginsBulk } from '../services/api';

const MAX = 500; // same limit as the server

// "Copy logins" for the ticked students: one click copies every name, email and password.
// Students whose login can't be copied are listed with the reason.
export default function CopyStudentLogins({ ids }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(0);
  const [skipped, setSkipped] = useState([]);
  const [error, setError] = useState('');
  const [manualText, setManualText] = useState(''); // shown only if the browser blocks copying

  // A new selection clears the previous result
  const key = ids.join('|');
  useEffect(() => { setCopied(0); setSkipped([]); setError(''); setManualText(''); }, [key]);

  const run = async () => {
    setCopied(0); setSkipped([]); setError(''); setManualText('');
    if (ids.length > MAX) { setError(`Select up to ${MAX} students at a time.`); return; }
    setBusy(true);
    try {
      const { logins = [], skipped: left = [] } = await getStudentLoginsBulk(ids);
      setSkipped(left);
      if (!logins.length) { setError('No logins to copy for the selected students.'); return; }
      const text = logins.map((l, i) => `${i + 1}. ${l.name}${l.studentId ? ` (${l.studentId})` : ''}\nEmail: ${l.email}\nPassword: ${l.password}`).join('\n\n');
      try {
        await navigator.clipboard.writeText(text);
        setCopied(logins.length);
      } catch (_) {
        setManualText(text);
      }
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not load the logins. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="text-xs">
      <button type="button" onClick={run} disabled={busy || !ids.length} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white font-bold whitespace-nowrap cursor-pointer disabled:opacity-50">
        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        {busy ? 'Copying…' : copied ? `Copied ${copied} login${copied === 1 ? '' : 's'}` : `Copy logins (${ids.length})`}
      </button>
      {error && <div className="mt-1.5 font-semibold text-rose-700">{error}</div>}
      {skipped.length > 0 && (
        <div className="mt-1.5 max-w-md max-h-32 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          <b>Not copied ({skipped.length})</b>
          {skipped.map((s) => <div key={s.id}>{s.name || s.id}: {s.reason}</div>)}
        </div>
      )}
      {manualText && (
        <div className="mt-1.5 max-w-md">
          <div className="font-semibold text-slate-700 mb-1">Your browser blocked copying. Click the box and press Ctrl+C.</div>
          <textarea readOnly rows={6} value={manualText} onFocus={(e) => e.target.select()} className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[11px]" />
        </div>
      )}
    </div>
  );
}

// Bar above a student list: Select all · N selected · Clear · Copy logins
export function StudentLoginSelectBar({ visibleIds, selected, onChange }) {
  const allOn = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
  const toggleAll = () => onChange(allOn
    ? selected.filter((id) => !visibleIds.includes(id))
    : [...new Set([...selected, ...visibleIds])]);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs">
      <label className="flex items-center gap-2 py-1.5 font-bold text-teal-900 cursor-pointer">
        <input type="checkbox" checked={allOn} onChange={toggleAll} disabled={!visibleIds.length} className="w-4 h-4 accent-teal-600 cursor-pointer" />
        Select all ({visibleIds.length})
        <span className="font-medium text-teal-800">{selected.length ? `· ${selected.length} selected` : '· tick students to copy their logins together'}</span>
      </label>
      {selected.length > 0 && (
        <div className="flex items-start gap-2">
          <button type="button" onClick={() => onChange([])} className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer">Clear</button>
          <CopyStudentLogins ids={selected} />
        </div>
      )}
    </div>
  );
}
