import React, { useEffect, useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { getAttendanceEdit, saveAttendanceEdit } from '../../services/api';
import { prettyDate, fmtMin, errMsg, CODE_STYLE, isOff } from './deskUtils';

const has = (v) => v !== null && v !== undefined;
const toInput = (m) => (has(m) ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : '');
const LATE = [['', 'Automatic'], ['yes', 'Late'], ['no', 'Not late']];
const describe = (h) => {
  if (h.action === 'restored') return 'restored the automatic record';
  const parts = [
    h.status && `${CODE_STYLE[h.status.split(':')[0]]?.label}${h.status.includes(':') ? ` (${h.status.split(':')[1]})` : ''}`, has(h.loginMin) && `login ${fmtMin(h.loginMin)}`, has(h.logoutMin) && `logout ${fmtMin(h.logoutMin)}`,
    has(h.breakMinutes) && `break ${h.breakMinutes} min`, h.late && (h.late === 'yes' ? 'late' : 'not late')
  ].filter(Boolean);
  return parts.length ? `set ${parts.join(', ')}` : 'went back to the automatic values';
};

const Choice = ({ label, options, value, onChange }) => (
  <fieldset>
    <legend className="text-xs font-bold text-slate-600 mb-1.5">{label}</legend>
    <div className="flex flex-wrap gap-1.5">
      {options.map(([k, l]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`px-3 py-2 rounded-lg border text-xs font-bold cursor-pointer ${value === k ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}>{l}</button>
      ))}
    </div>
  </fieldset>
);

// Admin edits one employee's attendance for one day. target: { email, name, date }
export default function AttendanceEditModal({ target, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getAttendanceEdit(target.email, target.date).then((d) => {
      if (!alive) return;
      const e = d.edit || {};
      setData(d);
      setForm({
        status: e.status || '', late: e.late || '', note: e.note || '',
        login: toInput(e.loginMin ?? d.automatic.loginMin), logout: toInput(e.logoutMin ?? d.automatic.logoutMin),
        breakMinutes: String(e.breakMinutes ?? d.automatic.breakMinutes ?? 0)
      });
    }).catch((e) => alive && setError(errMsg(e)));
    return () => { alive = false; };
  }, [target.email, target.date]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async (reset = false) => {
    setBusy(true); setError('');
    try {
      const saved = await saveAttendanceEdit({ email: target.email, date: target.date, ...(reset ? { reset: true } : form) });
      onSaved(saved);
    } catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  const absent = isOff(form?.status);
  const leave = String(form?.status || '').includes(':');
  const choices = data?.choices || [];
  const leaveTypes = choices.filter(([k]) => k.includes(':'));
  const auto = data?.automatic;
  const field = 'mt-1 w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white disabled:bg-slate-100 disabled:text-slate-400';

  return (
    <div className="fixed inset-0 z-[120] bg-slate-900/50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Edit attendance" className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-extrabold text-slate-900">Edit attendance</div>
            <div className="text-xs text-slate-600 mt-0.5">{target.name} · {prettyDate(target.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        {!form && !error && <div className="p-8 text-center text-sm text-slate-500">Loading…</div>}
        {form && (
          <form id="attendance-edit" onSubmit={(e) => { e.preventDefault(); save(); }} className="p-5 space-y-4">
            <div className="px-3 py-2 rounded-lg bg-slate-50 text-xs text-slate-600">
              Automatic record: <b>{auto.label || 'No record'}</b> · login {fmtMin(auto.loginMin) || '—'} · logout {fmtMin(auto.logoutMin) || '—'} · break {auto.breakMinutes} min{auto.late ? ` · late ${auto.lateBy} min` : ''}
            </div>
            <Choice label="Attendance" options={[['', 'Automatic'], ...choices.filter(([k]) => !k.includes(':')), ...(leaveTypes.length ? [['leave', 'Leave']] : [])]} value={leave ? 'leave' : form.status} onChange={(v) => set('status', v === 'leave' ? (leave ? form.status : leaveTypes[0][0]) : v)} />
            {leave && <label className="block text-xs font-bold text-slate-600">Type of leave<select value={form.status} onChange={(e) => set('status', e.target.value)} className={field}>{leaveTypes.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-bold text-slate-600">Login<input type="time" disabled={absent} value={absent ? '' : form.login} onChange={(e) => set('login', e.target.value)} className={field} /></label>
              <label className="text-xs font-bold text-slate-600">Logout<input type="time" disabled={absent} value={absent ? '' : form.logout} onChange={(e) => set('logout', e.target.value)} className={field} /></label>
              <label className="text-xs font-bold text-slate-600">Break (minutes)<input type="number" min={0} max={720} step={1} disabled={absent} value={absent ? '' : form.breakMinutes} onChange={(e) => set('breakMinutes', e.target.value)} className={field} /></label>
            </div>
            {!absent && <Choice label="Late login" options={LATE} value={form.late} onChange={(v) => set('late', v)} />}
            <label className="block text-xs font-bold text-slate-600">Reason (optional)<input value={form.note} maxLength={300} onChange={(e) => set('note', e.target.value)} placeholder="e.g. Forgot to log in" className={field} /></label>
            {data.payrollNote && <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">{data.payrollNote}</div>}
            {data.history.length > 0 && (
              <div className="text-xs text-slate-500 space-y-1">
                <div className="font-bold text-slate-600">Edit history</div>
                {data.history.map((h, i) => <div key={i}>{new Date(h.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })} · {h.by} {describe(h)}{h.note ? ` (${h.note})` : ''}</div>)}
              </div>
            )}
          </form>
        )}
        {error && <div role="alert" className="mx-5 mb-4 mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
        {form && (
          <div className="px-5 py-4 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
            {data.edit && <button type="button" disabled={busy} onClick={() => save(true)} className="mr-auto px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 disabled:opacity-50"><RotateCcw className="w-3.5 h-3.5" />Restore automatic</button>}
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-bold text-slate-700 cursor-pointer hover:bg-slate-50">Cancel</button>
            <button type="submit" form="attendance-edit" disabled={busy} className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        )}
      </div>
    </div>
  );
}
