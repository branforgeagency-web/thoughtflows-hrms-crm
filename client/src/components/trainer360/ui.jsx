import React from 'react';
import { RefreshCw } from 'lucide-react';

// Shared bits for the Trainer 360 sections (light blue / white medical theme)
export const errOf = (e, fb = 'Something went wrong') => e?.response?.data?.error || e?.message || fb;
export const todayYmd = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const fmtDate = (ymd) => { if (!ymd) return ''; const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00`); return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
export const fmtWhen = (at) => { if (!at) return ''; const d = new Date(at); return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
export const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600/20 bg-white';
export const labelCls = 'block text-[11px] font-bold text-slate-600 mb-1';

export function Card({ title, sub, right, children, className = '' }) {
  return (
    <div className={`bg-white rounded-2xl border border-sky-100 shadow-sm p-4 sm:p-5 ${className}`}>
      {(title || right) && (
        <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
          <div>
            {title && <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>}
            {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

const TONES = {
  primary: 'bg-sky-700 hover:bg-sky-800 text-white border-sky-700',
  teal: 'bg-[#00897b] hover:bg-[#00796b] text-white border-[#00897b]',
  light: 'bg-white hover:bg-sky-50 text-sky-800 border-sky-200',
  danger: 'bg-white hover:bg-rose-50 text-rose-700 border-rose-200',
  amber: 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500'
};
export function Btn({ tone = 'primary', className = '', children, ...p }) {
  return (
    <button type="button" {...p} className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${TONES[tone] || TONES.primary} ${className}`}>
      {children}
    </button>
  );
}

const PILL = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  blue: 'bg-sky-50 text-sky-800 border-sky-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
  gray: 'bg-slate-100 text-slate-600 border-slate-200'
};
export const Pill = ({ tone = 'gray', children, className = '' }) => (
  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-bold whitespace-nowrap ${PILL[tone] || PILL.gray} ${className}`}>{children}</span>
);

export const Stat = ({ label, value, tone = 'text-sky-800', hint }) => (
  <div className="bg-white rounded-2xl border border-sky-100 p-3.5 shadow-sm">
    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
    <div className={`text-2xl font-black mt-1 ${tone}`}>{value}</div>
    {hint && <div className="text-[10.5px] text-slate-400 mt-0.5">{hint}</div>}
  </div>
);

export const Empty = ({ children }) => (
  <div className="text-center text-xs text-slate-500 py-8 border border-dashed border-sky-200 rounded-xl bg-sky-50/40">{children}</div>
);

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {tabs.map((t) => (
        <button key={t.id} type="button" onClick={() => onChange(t.id)}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${value === t.id ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50'}`}>
          {t.label}{t.count !== undefined && t.count !== null && <span className={`ml-1.5 px-1.5 rounded-md text-[10px] ${value === t.id ? 'bg-white/20' : 'bg-slate-100'}`}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export const Reload = ({ onClick, loading }) => (
  <Btn tone="light" onClick={onClick} disabled={loading}><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />Refresh</Btn>
);

export function Modal({ title, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/40 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 overflow-y-auto" onClick={onClose}>
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} p-5 my-6`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 text-lg leading-none cursor-pointer">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function useFlash() {
  const [msg, setMsg] = React.useState(null);
  const t = React.useRef();
  const flash = React.useCallback((text, tone = 'ok') => { setMsg({ text, tone }); clearTimeout(t.current); t.current = setTimeout(() => setMsg(null), 3500); }, []);
  const node = msg ? (
    <div className={`fixed bottom-5 right-5 z-[90] px-4 py-2.5 rounded-xl text-xs font-bold shadow-lg ${msg.tone === 'err' ? 'bg-rose-600 text-white' : 'bg-slate-900 text-white'}`}>{msg.text}</div>
  ) : null;
  return [flash, node];
}
