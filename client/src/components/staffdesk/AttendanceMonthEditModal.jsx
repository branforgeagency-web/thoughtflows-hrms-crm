import React, { useCallback, useEffect, useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { getAttendanceMonthEdit, saveAttendanceMonthEdit } from '../../services/api';
import { prettyDate, errMsg, CODE_STYLE, isOff } from './deskUtils';

const has = (v) => v !== null && v !== undefined;
const toInput = (m) => (has(m) ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : '');
const KEYS = ['status', 'login', 'logout', 'breakMinutes', 'late'];
const autoForm = (d) => ({ status: '', late: '', login: toInput(d.automatic.loginMin), logout: toInput(d.automatic.logoutMin), breakMinutes: String(d.automatic.breakMinutes ?? 0) });
const formOf = (d) => {
  const a = autoForm(d), e = d.edit;
  if (!e) return a;
  return {
    status: e.status || '', late: e.late || '', login: has(e.loginMin) ? toInput(e.loginMin) : a.login, logout: has(e.logoutMin) ? toInput(e.logoutMin) : a.logout,
    breakMinutes: has(e.breakMinutes) ? String(e.breakMinutes) : a.breakMinutes
  };
};
const same = (x, y) => KEYS.every((k) => x[k] === y[k]);
const field = 'px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400';

// Present, half day, absent, week off, then the leave types of the leave policy
const Choices = ({ list = [] }) => (
  <>
    {list.filter(([k]) => !k.includes(':')).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    <optgroup label="Leave">{list.filter(([k]) => k.includes(':')).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
  </>
);

// Admin edits one employee's whole month. target: { email, name, month }
export default function AttendanceMonthEditModal({ target, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [forms, setForms] = useState({}); // date → form
  const [ticked, setTicked] = useState(() => new Set());
  const [fill, setFill] = useState({ status: '', login: '', logout: '' });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [wrong, setWrong] = useState({}); // date → what is wrong
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getAttendanceMonthEdit(target.email, target.month).then((d) => {
      if (!alive) return;
      setData(d);
      setForms(Object.fromEntries(d.days.map((x) => [x.date, formOf(x)])));
    }).catch((e) => alive && setError(errMsg(e)));
    return () => { alive = false; };
  }, [target.email, target.month]);

  const days = data?.days || [];
  const changed = days.filter((d) => !same(forms[d.date], formOf(d)));
  const close = useCallback(() => {
    if (busy || (changed.length && !window.confirm('Close without saving your changes?'))) return;
    onClose();
  }, [busy, changed.length, onClose]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const patch = (dates, values) => {
    setForms((f) => ({ ...f, ...Object.fromEntries(dates.map((d) => [d, { ...f[d], ...values }])) }));
    setWrong((w) => Object.fromEntries(Object.entries(w).filter(([d]) => !dates.includes(d))));
  };
  const applyFill = () => {
    const values = Object.fromEntries(Object.entries(fill).filter(([, v]) => v));
    patch([...ticked], values);
    setTicked(new Set());
  };
  const tick = (date) => setTicked((t) => { const n = new Set(t); if (n.has(date)) n.delete(date); else n.add(date); return n; });

  const save = async () => {
    setBusy(true); setError(''); setWrong({});
    try {
      onSaved(await saveAttendanceMonthEdit({
        email: target.email, month: target.month, note,
        // A value equal to the automatic one is sent empty, so a login or break recorded meanwhile is kept
        days: changed.map((d) => {
          const f = forms[d.date], a = autoForm(d);
          return { date: d.date, status: f.status, late: f.late, ...Object.fromEntries(['login', 'logout', 'breakMinutes'].map((k) => [k, f[k] === a[k] ? '' : f[k]])) };
        })
      }));
    } catch (e) { setError(errMsg(e)); setWrong(e?.response?.data?.days || {}); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-900/50 flex items-center justify-center p-3" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label="Edit monthly attendance" className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-xl">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-extrabold text-slate-900">Edit monthly attendance</div>
            <div className="text-xs text-slate-600 mt-0.5">{target.name} · {prettyDate(`${target.month}-01`, { month: 'long', year: 'numeric' })}{data ? ` · ${[data.employee.role, data.employee.branch].filter(Boolean).join(' · ')}` : ''}</div>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        {!data && !error && <div className="p-8 text-center text-sm text-slate-500">Loading…</div>}
        {data && (
          <>
            <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-end gap-2 text-xs font-bold text-slate-600">
              <span className="pb-2">{ticked.size ? `${ticked.size} day${ticked.size === 1 ? '' : 's'} ticked. Set:` : 'Tick days below to set them together:'}</span>
              <label>Attendance<select value={fill.status} onChange={(e) => setFill({ ...fill, status: e.target.value })} className={`${field} block mt-1 max-w-[260px]`}><option value="">No change</option><Choices list={data.choices} /></select></label>
              <label>Login<input type="time" disabled={isOff(fill.status)} value={fill.login} onChange={(e) => setFill({ ...fill, login: e.target.value })} className={`${field} block mt-1`} /></label>
              <label>Logout<input type="time" disabled={isOff(fill.status)} value={fill.logout} onChange={(e) => setFill({ ...fill, logout: e.target.value })} className={`${field} block mt-1`} /></label>
              <button type="button" disabled={!ticked.size || !(fill.status || fill.login || fill.logout)} onClick={applyFill} className="px-3 py-2 rounded-lg bg-indigo-600 text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">Apply to ticked days</button>
            </div>
            <div className="flex-1 overflow-auto">
              <table className="w-full text-xs min-w-[780px]">
                <thead className="bg-slate-50 text-slate-600 sticky top-0 z-10">
                  <tr>
                    <th className="pl-5 pr-2 py-2 w-8"><input type="checkbox" aria-label="Tick every day" checked={days.length > 0 && ticked.size === days.length} onChange={(e) => setTicked(new Set(e.target.checked ? days.map((d) => d.date) : []))} className="accent-indigo-600" /></th>
                    {['Date', 'Now', 'Attendance', 'Login', 'Logout', 'Break (min)', 'Late', ''].map((h, i) => <th key={i} className="text-left px-2 py-2 font-bold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => {
                    const f = forms[d.date];
                    const absent = isOff(f.status);
                    const name = prettyDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' });
                    const isChanged = !same(f, formOf(d));
                    const input = (k, type, extra = {}) => <input type={type} aria-label={`${k === 'breakMinutes' ? 'Break' : k === 'login' ? 'Login' : 'Logout'}, ${name}`} disabled={absent} value={absent ? '' : f[k]} onChange={(e) => patch([d.date], { [k]: e.target.value })} {...extra} className={`${field} ${extra.className || ''}`} />;
                    return (
                      <React.Fragment key={d.date}>
                        <tr className={`border-t border-slate-100 ${wrong[d.date] ? 'bg-rose-50' : isChanged ? 'bg-indigo-50' : ''}`}>
                          <td className="pl-5 pr-2 py-1.5"><input type="checkbox" aria-label={`Tick ${name}`} checked={ticked.has(d.date)} onChange={() => tick(d.date)} className="accent-indigo-600" /></td>
                          <td className="px-2 py-1.5 whitespace-nowrap font-semibold text-slate-800">{name}</td>
                          <td className="px-2 py-1.5 whitespace-nowrap"><span className={`inline-block px-1.5 py-0.5 rounded-md border font-bold ${CODE_STYLE[d.code]?.cls || ''}`}>{d.label || '—'}</span>{d.edit && <div className="text-[11px] text-indigo-700" title={d.edit.note}>Edited by {d.edit.editedBy || 'Admin'}</div>}</td>
                          <td className="px-2 py-1.5"><select aria-label={`Attendance, ${name}`} value={f.status} onChange={(e) => patch([d.date], { status: e.target.value })} className={`${field} max-w-[190px]`}><option value="">Automatic{d.automatic.label ? ` (${d.automatic.label})` : ''}</option><Choices list={data.choices} /></select></td>
                          <td className="px-2 py-1.5">{input('login', 'time')}</td>
                          <td className="px-2 py-1.5">{input('logout', 'time')}</td>
                          <td className="px-2 py-1.5">{input('breakMinutes', 'number', { min: 0, max: 720, step: 1, className: 'w-16' })}</td>
                          <td className="px-2 py-1.5"><select aria-label={`Late, ${name}`} disabled={absent} value={absent ? '' : f.late} onChange={(e) => patch([d.date], { late: e.target.value })} className={field}><option value="">Automatic</option><option value="yes">Late</option><option value="no">Not late</option></select></td>
                          <td className="pl-2 pr-5 py-1.5 text-right">{!same(f, autoForm(d)) && <button type="button" onClick={() => patch([d.date], autoForm(d))} aria-label={`Restore the automatic record, ${name}`} title="Restore the automatic record" className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-white cursor-pointer"><RotateCcw className="w-3.5 h-3.5" /></button>}</td>
                        </tr>
                        {wrong[d.date] && <tr className="bg-rose-50"><td /><td colSpan={8} className="px-2 pb-2 font-semibold text-rose-700">{wrong[d.date]}</td></tr>}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 pt-3 space-y-2">
              {data.payrollNote && <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">{data.payrollNote}</div>}
              <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} aria-label="Reason (optional)" placeholder="Reason for these changes (optional)" className={`${field} w-full py-2`} />
            </div>
          </>
        )}
        {error && <div role="alert" className="mx-5 mt-3 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
        <div className="px-5 py-3 flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-xs font-bold text-slate-600">{changed.length ? `${changed.length} day${changed.length === 1 ? '' : 's'} changed` : ''}</span>
          <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-bold text-slate-700 cursor-pointer hover:bg-slate-50">Cancel</button>
          {data && <button type="button" disabled={busy || !changed.length} onClick={save} className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer disabled:opacity-50">{busy ? 'Saving…' : 'Save month'}</button>}
        </div>
      </div>
    </div>
  );
}
