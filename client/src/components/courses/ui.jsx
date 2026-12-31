import React, { useEffect, useRef } from 'react';
import { RefreshCw, X } from 'lucide-react';

// Small shared pieces of the Course Builder and My Courses
export const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong. Try again.';
export const feeText = (need) => (need >= 100 ? 'Opens when the course fee is fully paid' : `Opens when ${need}% of the course fee is paid`);
export const LETTERS = 'ABCD';
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const field = 'block w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white text-slate-900 focus:outline-none focus:border-teal-600';
const TONES = {
  main: 'bg-teal-700 hover:bg-teal-800 text-white', light: 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-300',
  danger: 'bg-white hover:bg-rose-50 text-rose-700 border border-rose-200'
};
export const Btn = ({ tone = 'light', className = '', ...p }) => (
  <button type="button" {...p} className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${TONES[tone]} ${className}`} />
);
export const IconBtn = ({ label, className = '', ...p }) => (
  <button type="button" aria-label={label} title={label} {...p} className={`p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${className}`} />
);
const NOTE = { error: 'bg-rose-50 border-rose-200 text-rose-700', warn: 'bg-amber-50 border-amber-200 text-amber-900', ok: 'bg-emerald-50 border-emerald-200 text-emerald-900' };
export const Note = ({ tone = 'error', children }) => (children ? (
  <div role={tone === 'error' ? 'alert' : 'status'} className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold whitespace-pre-line ${NOTE[tone]}`}>{children}</div>
) : null);

export const sizeText = (b) => (!b ? '' : b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const timeText = (sec) => { if (!sec) return ''; const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = String(Math.round(sec % 60)).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
export const dayText = (d) => (d ? new Date(String(d).length === 10 ? `${d}T00:00:00+05:30` : d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');
export const Loading = ({ children = 'Loading…' }) => <div role="status" className="py-10 text-center text-sm text-slate-600"><RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-teal-700" />{children}</div>;
export const Bar = ({ pct, label, className = '' }) => (
  <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label} className={`w-full h-2 rounded-full bg-slate-200 overflow-hidden ${className}`}><div className="h-full rounded-full bg-[#0d9488]" style={{ width: `${pct}%` }} /></div>
);
// list: [[key, label, count]]
export const Tabs = ({ list, value, onChange, label, disabled }) => (
  <div role="tablist" aria-label={label} className="flex gap-1 border-b border-slate-200 overflow-x-auto">
    {list.map(([k, text, n]) => (
      <button key={k} type="button" role="tab" aria-selected={value === k} disabled={disabled} onClick={() => onChange(k)} className={`shrink-0 px-3.5 py-2.5 -mb-px text-sm font-bold border-b-2 cursor-pointer disabled:cursor-not-allowed ${value === k ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{text}{n !== undefined && <span className="ml-1.5 text-xs font-semibold text-slate-500">{n}</span>}</button>
    ))}
  </div>
);

export const testTimeLabel = (test) => {
  if (!test) return '';
  if (test.durationMin < 0 || test.minutes === null) return 'No time limit';
  if (test.minutes) return `${test.minutes} min`;
  return test.durationMin > 0 ? `${test.durationMin} min` : '1 min/question';
};

export const timeStateOf = (durationMin) => ({
  timeMode: durationMin < 0 ? 'none' : durationMin > 0 ? 'custom' : 'auto',
  durationMin: durationMin > 0 ? String(durationMin) : ''
});

export const resolveDurationMin = (timeMode, durationMin) => {
  if (timeMode === 'none') return -1;
  if (timeMode === 'auto') return 0;
  const n = Number(durationMin);
  if (!Number.isInteger(n) || n < 1 || n > 300) return null;
  return n;
};

export const TIME_MODES = [
  ['auto', '1 min per question'],
  ['custom', 'Custom time (minutes)'],
  ['none', 'No time limit']
];

export function Modal({ title, sub, head, onClose, children, footer, wide = false, busy = false }) {
  const close = useRef(onClose);
  close.current = busy ? () => {} : onClose;
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close.current(); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  return (
    <div className="!m-0 fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`bg-white rounded-2xl w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} max-h-[92vh] flex flex-col shadow-2xl text-slate-800`}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="min-w-0"><h3 className="text-base font-extrabold text-slate-900 break-words">{title}</h3>{sub && <p className="text-xs text-slate-600 mt-0.5">{sub}</p>}</div>
          <IconBtn label="Close" disabled={busy} onClick={onClose}><X className="w-4 h-4" /></IconBtn>
        </div>
        {head && <div className="px-5">{head}</div>}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-slate-200">{footer}</div>}
      </div>
    </div>
  );
}
