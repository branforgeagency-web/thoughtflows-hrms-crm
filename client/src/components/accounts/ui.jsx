import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Loader2, Search, X } from 'lucide-react';
import { downloadAccountsReport, getAccounts, onDataUpdateSoon } from '../../services/api';
import { isNumber, show } from '../founders/format';

// Parts shared by the pages of the Accounts dashboard
export const RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0f4f6b]';
export const CARD = 'rounded-2xl border border-[#d5e0e6] bg-white';
export const MAIN = `inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#0f4f6b] px-4 text-sm font-bold text-white hover:bg-[#0a3749] disabled:opacity-50 cursor-pointer disabled:cursor-default ${RING}`;
export const PLAIN = `inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#c4d3db] bg-white px-3.5 text-sm font-bold text-[#0f4f6b] hover:bg-[#f0f5f8] disabled:opacity-50 cursor-pointer disabled:cursor-default ${RING}`;
export const DANGER = `inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#a8321f] px-4 text-sm font-bold text-white hover:bg-[#862514] disabled:opacity-50 cursor-pointer ${RING}`;
const FIELD = `h-11 w-full rounded-xl border border-[#c4d3db] bg-white px-3 text-sm font-semibold text-[#12262f] ${RING}`;

// Reads a page of the Accounts API. Old figures stay on screen while new ones are counted.
export function useAccounts(path, params, reload = 0) {
  const key = JSON.stringify([path, params]);
  const [state, setState] = useState({ data: null, error: '', loading: true, key: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => onDataUpdateSoon(() => setTick((n) => n + 1), 1200), []);
  useEffect(() => {
    let on = true;
    const [p, q] = JSON.parse(key);
    setState((s) => ({ ...s, loading: true, error: '' }));
    const put = (data) => on && setState({ data, error: '', loading: false, key });
    getAccounts(p, q, put, () => on).then((d) => put(d?.preparing ? null : d))
      .catch((e) => on && setState((s) => ({ ...s, loading: false, error: e?.response?.data?.error || 'The figures could not be loaded. Check your connection and try again.' })));
    return () => { on = false; };
  }, [key, tick, reload]);
  return { ...state, same: state.key === key, again: () => setTick((n) => n + 1) };
}

export function Trouble({ error, again }) {
  if (!error) return null;
  return <p role="alert" className="rounded-xl bg-[#fdeae6] px-4 py-3 text-sm font-semibold text-[#862514]">{error} {again && <button type="button" onClick={again} className={`ml-1 underline cursor-pointer ${RING}`}>Try again</button>}</p>;
}
export const Loading = ({ rows = 3 }) => <div role="status" className="space-y-3">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-16 rounded-2xl bg-[#dde7ec] motion-safe:animate-pulse" />)}<span className="sr-only">Loading</span></div>;

export function Field({ label, hint, children }) {
  return <label className="block text-sm font-bold text-[#12262f]">{label}<span className="mt-1.5 block">{children}</span>{hint && <span className="mt-1 block text-[13px] font-medium text-[#536a75]">{hint}</span>}</label>;
}
export const Input = (p) => <input {...p} className={FIELD} />;
export const Choose = ({ options, blank, ...p }) => <select {...p} className={`${FIELD} cursor-pointer`}>{blank && <option value="">{blank}</option>}{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>;

export function Chips({ items, value, onPick, label }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {items.map(([k, name]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onPick(k)} className={`h-10 rounded-xl px-3.5 text-[13px] font-bold cursor-pointer ${RING} ${value === k ? 'bg-[#0f4f6b] text-white' : 'bg-[#e6eef2] text-[#234551] hover:bg-[#d8e5eb]'}`}>{name}</button>)}
    </div>
  );
}
export function Find({ value, onChange, label }) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => v !== value && onChange(v), 300); return () => clearTimeout(t); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return <label className="relative block min-w-[200px] flex-1 sm:max-w-[320px]"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#536a75]" aria-hidden="true" /><input type="search" value={v} onChange={(e) => setV(e.target.value)} aria-label={label} placeholder={label} className={`${FIELD} !h-10 pl-9`} /></label>;
}

const TONE = { good: 'bg-[#ddf1e6] text-[#14603f]', wait: 'bg-[#fdf0d3] text-[#7a4f05]', bad: 'bg-[#fbe2dc] text-[#862514]', calm: 'bg-[#e6eef2] text-[#234551]' };
const TONE_OF = { Checked: 'good', Approved: 'good', Paid: 'good', 'Not checked': 'wait', Waiting: 'wait', 'Waiting for approval': 'wait', 'To pay': 'calm', Cancelled: 'bad', Rejected: 'bad' };
export const Tag = ({ children }) => <span className={`inline-block whitespace-nowrap rounded-lg px-2 py-0.5 text-[13px] font-bold ${TONE[TONE_OF[children] || 'calm']}`}>{children}</span>;

export function Downloads({ params, name }) {
  const [busy, setBusy] = useState(''); const [error, setError] = useState('');
  const go = async (format) => { setBusy(format); setError(''); try { await downloadAccountsReport({ ...params, format }, `Accounts ${name}`); } catch (e) { setError(e.message); } setBusy(''); };
  return (
    <span className="flex flex-wrap items-center gap-2">
      {[['xlsx', 'Excel', FileSpreadsheet], ['pdf', 'PDF', FileText]].map(([f, label, Icon]) => <button key={f} type="button" disabled={Boolean(busy)} onClick={() => go(f)} className={PLAIN} aria-label={`Download ${name} as ${label}`}>{busy === f ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}{label}</button>)}
      {error && <span role="alert" className="text-[13px] font-semibold text-[#862514]">{error}</span>}
    </span>
  );
}

// columns: [{ k, label, f, render? }] · action(row) → buttons at the end of the row
export function Table({ columns, rows, total, action, empty = 'Nothing here yet.', dim }) {
  if (!rows.length) return <p className="py-10 text-center text-sm font-medium text-[#536a75]">{empty}</p>;
  const side = (f) => (isNumber(f) ? 'text-right' : 'text-left');
  return (
    <div className={`overflow-x-auto ${dim ? 'opacity-60' : ''}`}>
      <table className="w-full text-sm">
        <thead><tr className="border-b border-[#c4d3db] text-[13px] text-[#536a75]">{columns.map((c) => <th key={c.k} scope="col" className={`whitespace-nowrap px-3 py-2.5 font-semibold ${side(c.f)}`}>{c.label}</th>)}{action && <th scope="col" className="px-3"><span className="sr-only">Action</span></th>}</tr></thead>
        <tbody className="divide-y divide-[#e3ebef]">
          {rows.map((r, n) => (
            <tr key={r.key || r.id || n} className="align-middle hover:bg-[#f6f9fb]">
              {columns.map((c, i) => <td key={c.k} className={`px-3 py-2.5 ${side(c.f)} ${isNumber(c.f) || c.f === 'day' ? 'whitespace-nowrap tabular-nums' : 'max-w-[260px] break-words'} ${i === 0 ? 'font-semibold' : ''}`}>{c.render ? c.render(r) : show(r[c.k], c.f, true)}</td>)}
              {action && <td className="whitespace-nowrap px-3 py-2 text-right">{action(r)}</td>}
            </tr>
          ))}
        </tbody>
        {total && <tfoot><tr className="border-t-2 border-[#c4d3db] font-bold">{columns.map((c, i) => <td key={c.k} className={`whitespace-nowrap px-3 py-2.5 tabular-nums ${side(c.f)}`}>{i === 0 ? 'Total' : total[c.k] == null ? '' : show(total[c.k], c.f, true)}</td>)}{action && <td />}</tr></tfoot>}
      </table>
    </div>
  );
}
export function Pager({ data, onPage }) {
  if (!data || data.pages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 pt-4 text-[13px] font-semibold text-[#536a75] tabular-nums">
      Page {data.page} of {data.pages} ({data.total.toLocaleString('en-IN')} rows)
      <button type="button" className={PLAIN} disabled={data.page <= 1} onClick={() => onPage(data.page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
      <button type="button" className={PLAIN} disabled={data.page >= data.pages} onClick={() => onPage(data.page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}

// A panel from the right: forms and details
export function Panel({ title, onClose, children }) {
  const box = useRef(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
      if (e.key !== 'Tab') return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select, textarea')];
      if (!all.length) return;
      if (e.shiftKey && (document.activeElement === all[0] || document.activeElement === box.current)) { e.preventDefault(); all.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === all.at(-1)) { e.preventDefault(); all[0].focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); before?.focus?.(); };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-[95] flex justify-end bg-[#0a1f29]/50 font-sans text-[#12262f]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="h-full w-full max-w-[560px] overflow-y-auto bg-white p-5 outline-none sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4"><h2 className="text-xl font-extrabold tracking-tight">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className={`rounded-lg p-2 hover:bg-[#e6eef2] cursor-pointer ${RING}`}><X className="h-5 w-5" /></button></div>
        {children}
      </div>
    </div>, document.body);
}

// A form that saves, shows the server's message when it is refused, and closes when done
export function Form({ button, onSave, onDone, back, tone = MAIN, children }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try { const out = await onSave(); setBusy(false); onDone?.(out); } catch (err) { setError(err.message); setBusy(false); }
  };
  return <form onSubmit={submit} className="space-y-4">{children}{error && <Trouble error={error} />}<button type="submit" disabled={busy} className={`${tone} w-full`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{button}</button>{back && <button type="button" disabled={busy} className={`${PLAIN} w-full`} onClick={back}>Go back</button>}</form>;
}
