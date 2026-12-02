import React, { useEffect, useMemo, useState } from 'react';
import { Gauge, RefreshCw, RotateCcw, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import { getPerfStats, resetPerfStats } from '../services/api';

// Admin → Speed Monitor: every API endpoint's timings on the live server since
// the last restart / reset, slowest total time first — shows which pages to fix.
const tone = (ms) => (ms >= 2000 ? 'text-rose-600 font-extrabold' : ms >= 800 ? 'text-amber-600 font-bold' : 'text-emerald-600 font-semibold');

export default function SpeedMonitor() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState('');
  const [onlySlow, setOnlySlow] = useState(true);
  const [copied, setCopied] = useState(false);

  const load = () => {
    setLoading(true);
    getPerfStats().then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e?.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, []);

  const routes = useMemo(() => (data?.routes || []).filter((r) => !onlySlow || r.p95Ms >= 800 || r.slow > 0), [data, onlySlow]);
  const fmt = (v) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

  const copyReport = () => {
    const lines = (data?.routes || []).slice(0, 40).map((r) => `${r.route} | calls ${r.count} | avg ${r.avgMs}ms | p95 ${r.p95Ms}ms | max ${r.maxMs}ms | slow ${r.slow}${r.slowSamples?.[0] ? ` | e.g. ${r.slowSamples[0].url} (${r.slowSamples[0].user})` : ''}`);
    const text = `Speed Monitor since ${data?.since ? fmt(data.since) : ''}\n${lines.join('\n')}`;
    try { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch (_) { /* ignore */ }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs text-left text-xs">
      <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-800 text-white grid place-items-center"><Gauge className="w-5 h-5" /></div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Speed Monitor</h2>
            <p className="text-slate-500">
              How long each server request takes on the live portal
              {data?.since ? ` · since ${fmt(data.since)}` : ''} · slowest first · refreshes every 30s
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-1.5 font-semibold text-slate-600 cursor-pointer">
            <input type="checkbox" checked={onlySlow} onChange={(e) => setOnlySlow(e.target.checked)} /> Only slow ones
          </label>
          <button type="button" onClick={copyReport} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"><Copy className="w-3.5 h-3.5" />{copied ? 'Copied' : 'Copy report'}</button>
          <button type="button" onClick={load} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
          <button type="button" onClick={() => { if (window.confirm('Clear all timings and start measuring again?')) resetPerfStats().then(load); }} className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold inline-flex items-center gap-1 cursor-pointer"><RotateCcw className="w-3.5 h-3.5" />Reset</button>
        </div>
      </div>
      {error && <div className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
              {['Request', 'Calls', 'Average', 'p95 (most)', 'Slowest', 'Slow calls', 'Total time', ''].map((h) => <th key={h} className="text-left px-4 py-3 font-extrabold whitespace-nowrap">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {routes.map((r) => (
              <React.Fragment key={r.route}>
                <tr className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => setOpen(open === r.route ? '' : r.route)}>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-800 max-w-[360px] truncate" title={r.route}>{r.route}</td>
                  <td className="px-4 py-2.5 font-mono">{r.count}</td>
                  <td className={`px-4 py-2.5 font-mono ${tone(r.avgMs)}`}>{r.avgMs} ms</td>
                  <td className={`px-4 py-2.5 font-mono ${tone(r.p95Ms)}`}>{r.p95Ms} ms</td>
                  <td className={`px-4 py-2.5 font-mono ${tone(r.maxMs)}`}>{r.maxMs} ms</td>
                  <td className="px-4 py-2.5 font-mono">{r.slow}{r.errors ? <span className="text-rose-600"> · {r.errors} err</span> : ''}</td>
                  <td className="px-4 py-2.5 font-mono">{r.totalSec}s</td>
                  <td className="px-4 py-2.5 text-slate-400">{r.slowSamples?.length ? (open === r.route ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />) : null}</td>
                </tr>
                {open === r.route && r.slowSamples?.length > 0 && (
                  <tr><td colSpan={8} className="bg-slate-50 px-4 py-2">
                    <ul className="space-y-1">
                      {r.slowSamples.map((x, i) => (
                        <li key={i} className="font-mono text-[10.5px] text-slate-600"><span className={tone(x.ms)}>{x.ms} ms</span> · {fmt(x.at)} · {x.user || 'anonymous'} · {x.url}</li>
                      ))}
                    </ul>
                  </td></tr>
                )}
              </React.Fragment>
            ))}
            {!routes.length && <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">{data ? 'No slow requests yet — use the portal for a while and check again.' : 'Loading…'}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
