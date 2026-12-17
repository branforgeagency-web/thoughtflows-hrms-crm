import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Printer, Search } from 'lucide-react';
import { inputCls } from '../ui';
import { onDataUpdate } from '../../../services/api';

// Shared pieces for the trainer academics sections (light blue / white theme)

export const PERIODS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'],
  ['last_month', 'Last month'], ['quarter', 'Quarter'], ['fy', 'Financial year'], ['lifetime', 'Lifetime']
];

export function PeriodPicker({ value, onChange, options = PERIODS }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([id, label]) => (
        <button key={id} type="button" onClick={() => onChange(id)}
          className={`px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${value === id ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-slate-600 border-slate-200 hover:bg-sky-50'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export const dash = (v, suffix = '') => (v === null || v === undefined || v === '' ? '—' : `${v}${suffix}`);
export const fmtDay = (ymd) => {
  if (!ymd) return '—';
  const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

// Compact stat tile; tone = tailwind text colour
export function Tile({ label, value, hint, tone = 'text-slate-900', active = false, onClick }) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp type={onClick ? 'button' : undefined} onClick={onClick}
      className={`text-left rounded-2xl border p-3.5 shadow-sm ${active ? 'bg-sky-700 border-sky-700' : 'bg-white border-sky-100'} ${onClick ? 'cursor-pointer hover:border-sky-300' : ''}`}>
      <div className={`text-[10.5px] font-bold uppercase tracking-wider ${active ? 'text-sky-100' : 'text-slate-500'}`}>{label}</div>
      <div className={`text-2xl font-black mt-1 tabular-nums ${active ? 'text-white' : tone}`}>{value}</div>
      {hint && <div className={`text-[10.5px] mt-0.5 ${active ? 'text-sky-100' : 'text-slate-400'}`}>{hint}</div>}
    </Comp>
  );
}

export function Bar({ value, max = 100, tone = 'bg-sky-600', expected = null }) {
  const w = Math.max(0, Math.min(100, max > 0 ? (Number(value) / max) * 100 : 0));
  const e = expected === null ? null : Math.max(0, Math.min(100, max > 0 ? (Number(expected) / max) * 100 : 0));
  return (
    <div className="relative h-2 rounded-full bg-slate-100 overflow-hidden">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${w}%` }} />
      {e !== null && <div className="absolute top-0 h-full w-0.5 bg-slate-700/60" style={{ left: `calc(${e}% - 1px)` }} title={`Expected ${expected}%`} />}
    </div>
  );
}

// CSV / print helpers -------------------------------------------------------
const cellText = (v) => (v === null || v === undefined ? '' : String(v));
export function downloadCsv(filename, columns, rows) {
  const esc = (v) => `"${cellText(v).replace(/"/g, '""')}"`;
  const lines = [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(c.csv ? c.csv(r) : r[c.key])).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export function printTable(title, columns, rows) {
  const w = window.open('', '_blank', 'width=1000,height=700');
  if (!w) return;
  const esc = (v) => cellText(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  w.document.write(`<!DOCTYPE html><html><head><title>${esc(title)}</title><style>
    body{font-family:Inter,Arial,sans-serif;font-size:11px;color:#0f172a;padding:18px}
    h1{font-size:16px;margin:0 0 4px} p{color:#64748b;margin:0 0 12px}
    table{border-collapse:collapse;width:100%} th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left;vertical-align:top}
    th{background:#e0f2fe}</style></head><body>
    <h1>${esc(title)}</h1><p>ThoughtFlows Medical Coding Academy · printed ${new Date().toLocaleString('en-IN')}</p>
    <table><thead><tr>${columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${columns.map((c) => `<td>${esc(c.csv ? c.csv(r) : r[c.key])}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <script>window.onload=function(){window.print();}</script></body></html>`);
  w.document.close();
}

// Table with search, rows-per-page (10 / 25 / 50), CSV and Print
// columns: [{ key, label, render?(row), csv?(row), className? }]
export function DataTable({ title, columns, rows, searchKeys, placeholder = 'Search…', empty = 'Nothing to show yet.', filename = 'export', toolbar = null, rowClass }) {
  const [q, setQ] = useState('');
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    const keys = searchKeys || columns.map((c) => c.key);
    return rows.filter((r) => keys.some((k) => cellText(r[k]).toLowerCase().includes(s)));
  }, [q, rows, searchKeys, columns]);
  useEffect(() => { setPage(0); }, [q, size, rows]);
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const shown = filtered.slice(page * size, page * size + size);
  const csvCols = columns.filter((c) => c.label && c.key !== '_actions');
  return (
    <div className="bg-white rounded-2xl border border-sky-100 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4 border-b border-sky-50">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {title && <h3 className="text-sm font-extrabold text-slate-900 mr-2">{title}</h3>}
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className={`${inputCls} pl-8`} />
          </div>
          <span className="text-[11px] font-bold text-slate-500">{filtered.length} of {rows.length}</span>
          {toolbar}
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => downloadCsv(filename, csvCols, filtered)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-sky-50 cursor-pointer"><FileText className="w-3.5 h-3.5" />CSV</button>
          <button type="button" onClick={() => printTable(title || filename, csvCols, filtered)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-sky-50 cursor-pointer"><Printer className="w-3.5 h-3.5" />Print</button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10.5px] uppercase tracking-wider text-slate-500 bg-sky-50/70">
              {columns.map((c) => <th key={c.key} className={`px-3 py-2 font-bold whitespace-nowrap ${c.className || ''}`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={r.id || r.studentId || i} className={`border-t border-sky-50 align-top hover:bg-sky-50/40 ${rowClass ? rowClass(r) : ''}`}>
                {columns.map((c) => <td key={c.key} className={`px-3 py-2.5 ${c.className || ''}`}>{c.render ? c.render(r) : dash(r[c.key])}</td>)}
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={columns.length} className="px-3 py-8 text-center text-slate-500">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-t border-sky-50">
        <label className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">Rows
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-bold bg-white">
            {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-1.5">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold disabled:opacity-40 cursor-pointer">Previous</button>
          <span className="text-[11px] font-bold text-slate-600">Page {page + 1} of {pages}</span>
          <button type="button" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold disabled:opacity-40 cursor-pointer">Next</button>
        </div>
      </div>
    </div>
  );
}

// Loads a section's data, refreshes on data events and every 3 minutes
export function useAcademicData(loader, deps, events = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try { setData(await loader()); } catch (e) { setError(e?.response?.data?.error || e.message || 'Could not load'); } finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const unsub = onDataUpdate((e) => { if (events.includes(e)) load(); });
    const t = setInterval(() => { if (!document.hidden) load(); }, 180000);
    return () => { clearInterval(t); unsub && unsub(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  return { data, error, loading, reload: load };
}

export const ErrorBox = ({ children }) => children ? <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">{children}</div> : null;

// Scope param: a trainer's own data, or the leader's team (trainerId=ALL)
export const scopeParams = (team) => (team ? { trainerId: 'ALL' } : {});
