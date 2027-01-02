import React, { useState } from 'react';
import { PANEL, RING, SERIES, show } from './format';

// Charts of the Founders Desk, drawn from { type, labels, series, rows, f, d }:
//   bars     one value per row          columns  one value per month / day / hour
//   group    two values side by side    stack    parts of a whole, per hour
//   pairs    two values per row         heat     people × hours
// A mark with records behind it is a button: open(d) lists them.

function Legend({ names }) {
  if (names.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-[#36405c]">
      {names.map((n, i) => <li key={n} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i] }} />{n}</li>)}
    </ul>
  );
}

function Bars({ rows, f, open }) {
  const [all, setAll] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.value || 0));
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <>
      <ul className="space-y-1">
        {shown.map((r, i) => {
          const body = (
            <>
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-[#36405c]" title={r.name}>{r.name}</span>
                <b className="whitespace-nowrap tabular-nums text-[#101a36]">{show(r.value, f)}</b>
              </span>
              <span className="mt-1.5 block h-2 rounded-r bg-[#eef1f8]"><span className="block h-full rounded-r" style={{ width: r.value > 0 ? `${Math.max(1, (r.value / max) * 100)}%` : 0, background: SERIES[0] }} /></span>
            </>
          );
          return <li key={`${r.name}${i}`}>{r.d ? <button type="button" onClick={() => open(r.d)} className={`block w-full rounded-lg px-2 py-1.5 text-left hover:bg-[#f5f7fc] cursor-pointer ${RING}`}>{body}</button> : <div className="px-2 py-1.5">{body}</div>}</li>;
        })}
      </ul>
      {rows.length > 8 && <button type="button" onClick={() => setAll(!all)} className={`mt-2 rounded px-2 text-sm font-bold text-[#21409a] hover:underline cursor-pointer ${RING}`}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </>
  );
}

function Pairs({ rows, series, open }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.values));
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.name}>
          <button type="button" onClick={() => open(r.d)} className={`block w-full rounded-lg px-2 py-1.5 text-left hover:bg-[#f5f7fc] cursor-pointer ${RING}`}>
            <span className="text-sm text-[#36405c]">{r.name}</span>
            {r.values.map((v, i) => (
              <span key={series[i]} className="mt-1 flex items-center gap-2">
                <span className="h-2 rounded-r" style={{ width: `${(v / max) * 82}%`, minWidth: v ? 3 : 0, background: SERIES[i] }} />
                <b className="text-xs tabular-nums text-[#101a36]">{show(v)}</b>
              </span>
            ))}
          </button>
        </li>
      ))}
    </ul>
  );
}

// Upright bars. The value of the bar under the pointer (or focus) is written above the chart.
function Columns({ labels, series, f, d, open, stack }) {
  const [at, setAt] = useState(null);
  const totals = labels.map((_, i) => (stack ? series.reduce((t, s) => t + s.values[i], 0) : Math.max(...series.map((s) => s.values[i]))));
  const max = Math.max(1, ...totals);
  const best = totals.indexOf(Math.max(...totals));
  const seen = at ?? null;
  const every = Math.ceil(labels.length / 12);
  return (
    <div className="flex flex-1 flex-col">
      <p className="min-h-[20px] text-[13px] tabular-nums text-[#566079]" aria-live="off">
        {seen != null && <><b className="text-[#101a36]">{labels[seen]}</b>{series.map((s) => <span key={s.name} className="ml-3">{s.name} <b className="text-[#101a36]">{show(s.values[seen], f)}</b></span>)}</>}
      </p>
      <div className="mt-2 flex min-h-[190px] flex-1 items-stretch border-b border-[#a9b4cf]" onMouseLeave={() => setAt(null)}>
        {labels.map((l, i) => {
          const Tag = d?.[i] ? 'button' : 'div';
          const peak = i === best && totals[i] > 0 && seen == null;
          return (
            <Tag key={`${l}${i}`} {...(Tag === 'button' ? { type: 'button', onClick: () => open(d[i]), onFocus: () => setAt(i), onBlur: () => setAt(null) } : {})}
              aria-label={`${l}: ${series.map((s) => `${s.name} ${show(s.values[i], f)}`).join(', ')}`} role={Tag === 'div' ? 'img' : undefined}
              onMouseEnter={() => setAt(i)} className={`relative flex min-w-0 flex-1 items-end justify-center rounded-t px-[2px] ${Tag === 'button' ? 'cursor-pointer' : ''} ${seen === i ? 'bg-[#f0f3fb]' : ''} focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#21409a]`}>
              {peak && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold tabular-nums text-[#101a36]" style={{ bottom: `calc(${(totals[i] / max) * 88}% + 3px)` }}>{show(totals[i], f)}</span>}
              {stack ? (
                <span className="flex h-full w-full max-w-[24px] flex-col-reverse gap-[2px]">
                  {series.map((s, k) => (s.values[i] ? <span key={s.name} className="w-full last:rounded-t" style={{ height: `${(s.values[i] / max) * 88}%`, minHeight: 2, background: SERIES[k] }} /> : null))}
                </span>
              ) : (
                <span className="flex h-full w-full items-end justify-center gap-[2px]">
                  {series.map((s, k) => <span key={s.name} className="w-full max-w-[24px] rounded-t motion-safe:transition-[height] duration-300" style={{ height: s.values[i] > 0 ? `${Math.max(1, (s.values[i] / max) * 88)}%` : 0, background: SERIES[k] }} />)}
                </span>
              )}
            </Tag>
          );
        })}
      </div>
      <div className="mt-1.5 flex" aria-hidden="true">
        {labels.map((l, i) => <span key={`${l}${i}`} className={`min-w-0 flex-1 text-center text-[10px] leading-tight sm:text-[11px] ${seen === i ? 'font-bold text-[#101a36]' : 'text-[#566079]'}`}>{i % every === 0 ? l : ''}</span>)}
      </div>
    </div>
  );
}

const HEAT = ['#f5f7fc', '#d6dff5', '#a9bbea', '#7390d8', '#4568c6', '#21409a'];
function Heat({ labels, rows, open }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.values));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-separate border-spacing-[2px] text-xs">
        <thead><tr><th scope="col" className="sr-only">Employee</th>{labels.map((l) => <th key={l} scope="col" className="pb-1 font-medium text-[#566079]">{l}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <th scope="row" className="whitespace-nowrap pr-2 text-left font-semibold"><button type="button" onClick={() => open(r.d)} className={`rounded text-[#101a36] hover:underline cursor-pointer ${RING}`}>{r.name}</button></th>
              {r.values.map((v, i) => { const k = v ? Math.min(5, Math.max(1, Math.ceil((v / max) * 5))) : 0; return <td key={labels[i]} title={`${r.name}, ${labels[i]}: ${v} calls`} className="h-7 rounded text-center tabular-nums" style={{ background: HEAT[k], color: k > 2 ? '#fff' : '#101a36' }}>{v || ''}</td>; })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ChartCard({ chart, open, className = '' }) {
  const { type, rows = [], series = [], labels = [] } = chart;
  const empty = ['bars', 'pairs', 'heat'].includes(type) ? !rows.some((r) => r.value || (r.values || []).some(Boolean)) : !series.some((s) => s.values.some(Boolean));
  const names = type === 'pairs' ? series : series.map((s) => s.name);
  return (
    <section className={`${PANEL} flex min-w-0 flex-col p-5 sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2"><h3 className="text-lg font-extrabold tracking-tight text-[#101a36]">{chart.title}</h3>{!empty && type !== 'heat' && <Legend names={names} />}</div>
      {chart.note && <p className="mt-0.5 text-[13px] text-[#566079]">{chart.note}</p>}
      <div className="mt-4 flex flex-1 flex-col">
        {empty ? <p className="py-6 text-sm text-[#566079]">Nothing recorded for these filters.</p>
          : type === 'bars' ? <Bars rows={rows} f={chart.f} open={open} />
            : type === 'pairs' ? <Pairs rows={rows} series={series} open={open} />
              : type === 'heat' ? <Heat labels={labels} rows={rows} open={open} />
                : <Columns labels={labels} series={series} f={chart.f} d={chart.d} open={open} stack={type === 'stack'} />}
      </div>
    </section>
  );
}
