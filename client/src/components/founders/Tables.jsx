import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Loader2, Pencil, Play, Search, X } from 'lucide-react';
import { downloadFoundersReport, getFoundersList, recordingStreamUrlAsync, saveFoundersMou } from '../../services/api';
import { PANEL, RING, isNumber, show } from './format';

const BTN = `inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d6ddec] bg-white px-3 text-[13px] font-bold text-[#21409a] hover:bg-[#f5f7fc] disabled:opacity-50 cursor-pointer disabled:cursor-default ${RING}`;

export function ExportButtons({ params, name }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const save = async (format) => {
    setBusy(format); setError('');
    try { await downloadFoundersReport({ ...params, format }, `Leadership Hub ${name}`); } catch (e) { setError(e.message); }
    setBusy('');
  };
  return (
    <span className="flex flex-wrap items-center gap-2">
      {[['xlsx', 'Excel', FileSpreadsheet], ['pdf', 'PDF', FileText]].map(([f, label, Icon]) => (
        <button key={f} type="button" disabled={Boolean(busy)} onClick={() => save(f)} className={BTN} aria-label={`Download ${name} as ${label}`}>{busy === f ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}{label}</button>
      ))}
      {error && <span role="alert" className="text-[13px] font-semibold text-[#b3261e]">{error}</span>}
    </span>
  );
}

function Pager({ page, pages, total, size, onPage, onSize }) {
  if (total <= 10) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 text-[13px] text-[#566079]">
      <label className="flex items-center gap-2">Rows
        <select value={size} onChange={(e) => onSize(Number(e.target.value))} className={`h-9 rounded-lg border border-[#d6ddec] bg-white px-2 font-semibold text-[#101a36] ${RING}`}>{[10, 25, 50].map((n) => <option key={n}>{n}</option>)}</select>
      </label>
      <span className="flex items-center gap-2 tabular-nums">
        {((page - 1) * size + 1).toLocaleString('en-IN')} to {Math.min(total, page * size).toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}
        <button type="button" className={BTN} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" className={BTN} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
      </span>
    </div>
  );
}

// The reports of a section in one card: one button per report, 10 rows at a time
export function ReportTables({ tables, section, params, picked, onPick, open }) {
  const table = tables.find((t) => t.key === picked) || tables[0];
  const [sort, setSort] = useState(null); // { k, up }
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  useEffect(() => { setSort(null); setPage(1); }, [table.key, params]);
  const rows = useMemo(() => {
    if (!sort) return table.rows;
    const s = sort.up ? 1 : -1;
    return [...table.rows].sort((a, b) => {
      const x = a[sort.k]; const y = b[sort.k];
      if (x == null || x === '') return 1;
      if (y == null || y === '') return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * s;
    });
  }, [table, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(page, pages);
  return (
    <section id="founders-reports" className={`${PANEL} min-w-0 scroll-mt-4 p-5 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choose a report">
          {tables.map((t) => <button key={t.key} type="button" aria-pressed={t.key === table.key} onClick={() => onPick(t.key)} className={`h-9 rounded-lg px-3.5 text-[13px] font-bold cursor-pointer ${RING} ${t.key === table.key ? 'bg-[#12265f] text-white' : 'bg-[#eef1f8] text-[#36405c] hover:bg-[#e0e5f0]'}`}>{t.title}</button>)}
        </div>
        <ExportButtons params={{ ...params, section, table: table.key }} name={table.title} />
      </div>
      {table.note && <p className="mt-3 text-[13px] text-[#566079]">{table.note}</p>}
      {table.more > 0 && <p className="mt-3 text-[13px] text-[#566079]">Showing the latest {table.rows.length} of {table.more.toLocaleString('en-IN')} rows. The Excel file holds all of them.</p>}
      <Grid columns={table.columns} rows={rows.slice((at - 1) * size, at * size)} sort={sort} onSort={(k) => { setSort(sort?.k === k ? { k, up: !sort.up } : { k, up: !isNumber(table.columns.find((c) => c.k === k).f) }); setPage(1); }} onRow={(r) => r._d && open(r._d)} canOpen={(r) => Boolean(r._d)} />
      <Pager page={at} pages={pages} total={rows.length} size={size} onPage={setPage} onSize={(n) => { setSize(n); setPage(1); }} />
    </section>
  );
}

function Grid({ columns, rows, sort, onSort, onRow, canOpen, extra, totals }) {
  const side = (f) => (isNumber(f) ? 'text-right' : 'text-left');
  if (!rows.length) return <p className="py-10 text-center text-sm text-[#566079]">No records for these filters.</p>;
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#cad3e6] text-[13px] text-[#566079]">
            {columns.map((c, i) => (
              <th key={c.k} scope="col" aria-sort={sort?.k === c.k ? (sort.up ? 'ascending' : 'descending') : undefined} className={`whitespace-nowrap px-3 py-2.5 font-semibold ${side(c.f)} ${i === 0 ? 'sticky left-0 z-10 bg-white' : ''}`}>
                {onSort ? <button type="button" onClick={() => onSort(c.k)} className={`inline-flex items-center gap-1 rounded hover:text-[#101a36] cursor-pointer ${RING} ${sort?.k === c.k ? 'font-bold text-[#101a36]' : ''}`}>{sort?.k === c.k && (sort.up ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />)}{c.label}</button> : c.label}
              </th>
            ))}
            {extra && <th scope="col" className="px-3 py-2.5"><span className="sr-only">Action</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#e0e5f0]">
          {rows.map((r, n) => {
            const can = canOpen?.(r);
            return (
              <tr key={r.id || `${r.key ?? ''}${n}`} onClick={can ? () => onRow(r) : undefined} className={can ? 'group cursor-pointer hover:bg-[#f5f7fc]' : ''}>
                {columns.map((c, i) => (
                  <td key={c.k} className={`px-3 py-2.5 align-top ${side(c.f)} ${isNumber(c.f) || c.f === 'day' ? 'whitespace-nowrap tabular-nums' : 'max-w-[260px]'} ${i === 0 ? `sticky left-0 z-10 min-w-[132px] bg-white font-semibold text-[#101a36] ${can ? 'group-hover:bg-[#f5f7fc]' : ''}` : 'text-[#36405c]'}`}>
                    {i === 0 && can ? <button type="button" onClick={(e) => { e.stopPropagation(); onRow(r); }} className={`rounded text-left hover:underline cursor-pointer ${RING}`}>{show(r[c.k], c.f, true)}</button> : show(r[c.k], c.f, true)}
                  </td>
                ))}
                {extra && <td className="px-3 py-2 text-right">{extra(r)}</td>}
              </tr>
            );
          })}
        </tbody>
        {totals && <tfoot><tr className="border-t-2 border-[#cad3e6] font-bold text-[#101a36]">{columns.map((c, i) => <td key={c.k} className={`whitespace-nowrap px-3 py-2.5 tabular-nums ${side(c.f)} ${i === 0 ? 'sticky left-0 bg-white' : ''}`}>{i === 0 ? 'Total' : c.k in totals ? show(totals[c.k], c.f, true) : ''}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

function MouForm({ row, onDone, onCancel }) {
  const [v, setV] = useState({ status: row.signed ? 'Signed' : row.status === 'Draft' ? 'Draft' : 'Not Signed', start: row.start || '', end: row.end || '', details: row.details || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await saveFoundersMou(row.type, row.id, v); onDone(); } catch (x) { setError(x?.response?.data?.error || 'Not saved. Try again.'); setBusy(false); }
  };
  const field = `mt-1 h-10 w-full rounded-lg border border-[#cad3e6] bg-white px-3 text-sm text-[#101a36] ${RING}`;
  return (
    <form onSubmit={save} className="mb-4 rounded-xl border border-[#c9a45c] bg-[#fdfaf3] p-4">
      <h3 className="font-extrabold text-[#101a36]">MOU with {row.name}</h3>
      <div className="mt-3 grid gap-3 text-[13px] font-semibold text-[#36405c] sm:grid-cols-3">
        <label>Status<select value={v.status} onChange={set('status')} className={field}>{['Signed', 'Draft', 'Not Signed'].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>Starts on<input type="date" value={v.start} onChange={set('start')} className={field} /></label>
        <label>Ends on<input type="date" value={v.end} min={v.start || undefined} onChange={set('end')} className={field} /></label>
        <label className="sm:col-span-3">Details<textarea value={v.details} onChange={set('details')} maxLength={600} rows={2} className={`${field} h-auto py-2`} /></label>
      </div>
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-[#b3261e]">{error}</p>}
      <div className="mt-3 flex gap-2"><button type="submit" disabled={busy} className={`h-10 rounded-lg bg-[#12265f] px-5 text-sm font-bold text-white hover:bg-[#21409a] disabled:opacity-60 cursor-pointer ${RING}`}>{busy ? 'Saving…' : 'Save MOU'}</button><button type="button" onClick={onCancel} className={`${BTN} h-10`}>Cancel</button></div>
    </form>
  );
}

function CallPlayer({ id }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => { let on = true; recordingStreamUrlAsync({ _id: id }).then((u) => on && setSrc(u)); return () => { on = false; }; }, [id]);
  if (failed) return <p role="alert" className="text-sm font-semibold text-[#b3261e]">This recording could not be played.</p>;
  // eslint-disable-next-line jsx-a11y/media-has-caption
  return src ? <audio src={src} controls autoPlay controlsList="nodownload" onError={() => setFailed(true)} className="w-full" /> : <p className="text-sm text-[#566079]">Opening the recording…</p>;
}

// The records behind a figure. ask = { list, …filters }
export function DetailPanel({ ask, filters, onClose, onChanged }) {
  const { list, ...own } = ask;
  const params = useMemo(() => Object.fromEntries(Object.entries({ ...filters, ...own }).filter(([, v]) => v)), [filters, ask]);
  const [typed, setTyped] = useState(own.q || '');
  const [q, setQ] = useState(own.q || '');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  const [act, setAct] = useState(null); // recording being played, or MOU being edited
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => { const t = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [typed]);
  useEffect(() => {
    let on = true;
    setError('');
    getFoundersList(list, { ...params, q: q || undefined, page, limit: size }).then((d) => on && setData(d)).catch((e) => on && setError(e?.response?.data?.error || 'The records could not be loaded.'));
    return () => { on = false; };
  }, [list, params, q, page, size, again]);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), input, select, textarea, audio')];
      if (!all.length) return;
      if (e.shiftKey && (document.activeElement === all[0] || document.activeElement === box.current)) { e.preventDefault(); all[all.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === all[all.length - 1]) { e.preventDefault(); all[0].focus(); }
    };
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('keydown', key, true); before?.focus?.(); };
  }, []);

  const title = data?.title || 'Loading records';
  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end font-sans text-[#101a36]">
      <button type="button" tabIndex={-1} aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#070f2b]/55 cursor-default" />
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="relative flex h-full w-full max-w-[1120px] flex-col bg-white shadow-2xl outline-none">
        <header className="flex items-start justify-between gap-4 border-b-2 border-[#c9a45c] bg-gradient-to-r from-[#0b1a45] to-[#1c3a8f] px-5 py-4 text-white sm:px-6">
          <div><h2 className="text-xl font-extrabold tracking-tight">{title}</h2>{data && <p className="mt-0.5 text-[13px] text-[#dce3f5]">{data.total.toLocaleString('en-IN')} records{data.note ? '' : `, ${data.range}`}</p>}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-white/15 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ecd6a4]"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="relative w-full max-w-[320px]"><span className="sr-only">Search these records</span><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#566079]" /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search these records" className={`h-9 w-full rounded-lg border border-[#cad3e6] pl-9 pr-3 text-sm ${RING}`} /></label>
            {data && <ExportButtons params={{ ...params, list, q: q || undefined }} name={title} />}
          </div>
          {data?.note && <p className="mt-3 text-[13px] text-[#566079]">{data.note}</p>}
          {error && <p role="alert" className="mt-4 rounded-lg bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#8c1d18]">{error} <button type="button" onClick={() => setAgain(again + 1)} className="underline cursor-pointer">Try again</button></p>}
          <div className="mt-4">
            {act?.type && <MouForm key={act.id} row={act} onCancel={() => setAct(null)} onDone={() => { setAct(null); setAgain(again + 1); onChanged?.(); }} />}
            {act?.playable && <div className="mb-4 rounded-xl border border-[#d6ddec] bg-[#f5f7fc] p-4"><p className="mb-2 text-sm font-semibold">{act.employee} and {act.name}</p><CallPlayer key={act.id} id={act.id} /></div>}
          </div>
          {!data && !error && <div role="status" className="space-y-2 pt-4">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-10 rounded-lg bg-[#eef1f8] motion-safe:animate-pulse" />)}<span className="sr-only">Loading</span></div>}
          {data && (
            <>
              <Grid columns={data.columns} rows={data.rows} totals={data.total && Object.keys(data.totals || {}).length ? data.totals : null}
                extra={data.edit === 'mou' ? (r) => <button type="button" className={BTN} onClick={() => setAct(r)} aria-label={`Edit the MOU with ${r.name}`}><Pencil className="h-3.5 w-3.5" />Edit</button>
                  : list === 'calls' ? (r) => r.playable && <button type="button" className={BTN} onClick={() => setAct(r)} aria-label={`Play the call with ${r.name}`}><Play className="h-3.5 w-3.5" />Play</button> : undefined} />
              <Pager page={data.page} pages={data.pages} total={data.total} size={size} onPage={setPage} onSize={(n) => { setSize(n); setPage(1); }} />
            </>
          )}
        </div>
      </div>
    </div>, document.body);
}
