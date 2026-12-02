import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, Loader2, ChevronDown, ChevronUp, Lightbulb, AlertTriangle, Trophy, RefreshCw } from 'lucide-react';
import { getCallAiReport, onDataUpdate } from '../services/api';
import { localDateKey } from '../utils/dateUtils';
import CallAiReportModal, { scoreTone } from './CallAiReportModal';

// AI call quality report.
//  mode="team" — HR-wise table for Team Lead / Branch Head / Business Lead / Dept Head
//  mode="self" — an HR's own feedback (the server only returns their own calls)
const PERIODS = [
  { key: 'week', label: 'This week' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' }
];
function periodRange(key) {
  const now = new Date();
  const d = (y, m, day) => localDateKey(new Date(y, m, day));
  const y = now.getFullYear(); const m = now.getMonth();
  if (key === 'week') {
    const dow = (now.getDay() + 6) % 7; // Monday = 0
    return { from: d(y, m, now.getDate() - dow), to: localDateKey(now) };
  }
  if (key === 'month') return { from: d(y, m, 1), to: localDateKey(now) };
  if (key === 'lastMonth') return { from: d(y, m - 1, 1), to: d(y, m, 0) };
  return { from: d(y, m, now.getDate() - 6), to: localDateKey(now) };
}
const barTone = (s) => (s >= 8 ? 'bg-emerald-500' : s >= 6 ? 'bg-amber-500' : 'bg-rose-500');

export default function CallQualityReport({ mode = 'team', counselor = '', title }) {
  const [period, setPeriod] = useState(mode === 'self' ? 'last7' : 'week');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(mode === 'self' ? '__self__' : '');
  const [reportId, setReportId] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const range = useMemo(() => periodRange(period), [period]);

  const load = () => {
    setLoading(true);
    setError('');
    getCallAiReport({ ...range, ...(counselor ? { counselor } : {}) })
      .then(setData)
      .catch((e) => setError(e?.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
    const unsub = onDataUpdate((entity) => { if (entity === 'recordings') load(); });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, counselor]);

  const rows = data?.byHr || [];
  const areas = data?.labels?.areas || {};
  const t = data?.totals || {};
  const selfRow = mode === 'self' ? rows[0] : null;

  const detail = (r) => (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-4 bg-slate-50/70 text-xs">
      <div className="space-y-2">
        <div className="font-extrabold text-slate-700">Score by area</div>
        {Object.entries(areas).map(([k, label]) => {
          const v = r.areas?.[k];
          return (
            <div key={k}>
              <div className="flex justify-between text-[11px] text-slate-600 mb-0.5"><span>{label}</span><span className="font-mono font-bold">{v ?? '—'}</span></div>
              <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className={`h-full ${barTone(v || 0)}`} style={{ width: `${(v || 0) * 10}%` }} /></div>
            </div>
          );
        })}
      </div>
      <div className="space-y-2">
        <div className="font-extrabold text-amber-800 flex items-center gap-1.5"><Lightbulb className="w-3.5 h-3.5" />Coaching tips</div>
        {r.tips?.length ? <ul className="list-disc pl-4 space-y-1.5 text-slate-800">{r.tips.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-slate-400">No tips yet.</p>}
        {r.topMistakes?.length > 0 && (
          <>
            <div className="font-extrabold text-rose-700 flex items-center gap-1.5 pt-2"><AlertTriangle className="w-3.5 h-3.5" />Repeated misses</div>
            <ul className="space-y-1">{r.topMistakes.map((m) => <li key={m.code} className="flex justify-between gap-2"><span>{m.label}</span><span className="font-mono font-bold text-rose-600">{m.count}×</span></li>)}</ul>
          </>
        )}
      </div>
      <div className="space-y-2">
        <div className="font-extrabold text-slate-700">Candidates on these calls</div>
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold">Hot {r.interest?.hot || 0}</span>
          <span className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 font-bold">Warm {r.interest?.warm || 0}</span>
          <span className="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 font-bold">Cold {r.interest?.cold || 0}</span>
        </div>
        {r.objections?.length > 0 && <p className="text-slate-600">Common concerns: {r.objections.map((o) => `${o.label} (${o.count})`).join(', ')}</p>}
        {r.best && (
          <button type="button" onClick={() => setReportId(r.best.id)} className="w-full text-left p-2.5 rounded-xl bg-white border border-emerald-200 hover:shadow-sm cursor-pointer">
            <div className="text-[10px] font-bold uppercase text-emerald-700 flex items-center gap-1"><Trophy className="w-3 h-3" />Best call · {r.best.score}/10</div>
            <div className="font-semibold text-slate-800 truncate">{r.best.leadName}</div>
          </button>
        )}
        {r.worst && (
          <button type="button" onClick={() => setReportId(r.worst.id)} className="w-full text-left p-2.5 rounded-xl bg-white border border-rose-200 hover:shadow-sm cursor-pointer">
            <div className="text-[10px] font-bold uppercase text-rose-700">Needs most work · {r.worst.score}/10</div>
            <div className="font-semibold text-slate-800 truncate">{r.worst.leadName}</div>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs text-left overflow-hidden">
      <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
        <button type="button" onClick={() => setCollapsed((c) => !c)} className="flex items-center gap-3 cursor-pointer text-left">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white grid place-items-center"><Sparkles className="w-5 h-5" /></div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 leading-tight flex items-center gap-1.5">
              {title || (mode === 'self' ? 'My Call Feedback (AI)' : 'Call Quality Report — HR-wise (AI)')}
              {collapsed ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
            </h2>
            <p className="text-xs text-slate-500">
              {mode === 'self' ? 'AI listens to your recorded calls and suggests how to convert more enquiries' : 'Every recorded call scored by AI · click an HR for coaching tips'}
            </p>
          </div>
        </button>
        <div className="flex items-center gap-1.5 flex-wrap">
          {PERIODS.map((p) => (
            <button key={p.key} type="button" onClick={() => setPeriod(p.key)} className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${period === p.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{p.label}</button>
          ))}
          <button type="button" onClick={load} title="Refresh" className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>

      {!collapsed && (
        <div className="text-xs">
          {error && <div className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}
          {loading && !data && <div className="p-8 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin inline" /> Loading…</div>}
          {data && data.configured === false && (
            <div className="m-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
              AI call analysis is not switched on yet — the server needs a GEMINI_API_KEY.
            </div>
          )}

          {data && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-4">
              <Tile label="Avg score" value={t.avgScore != null ? `${t.avgScore}/10` : '—'} cls={t.avgScore != null ? scoreTone(t.avgScore) : ''} />
              <Tile label="Calls recorded" value={t.calls || 0} />
              <Tile label="Scored by AI" value={t.scored || 0} />
              <Tile label="Waiting for AI" value={t.pending || 0} />
              <Tile label="Too short / failed" value={(t.skipped || 0) + (t.failed || 0)} />
            </div>
          )}

          {mode === 'team' && data?.topMistakes?.length > 0 && (
            <div className="px-4 pb-3 flex flex-wrap items-center gap-1.5">
              <span className="font-extrabold text-rose-700 mr-1">Team's most common misses:</span>
              {data.topMistakes.map((m) => <span key={m.code} className="px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{m.label} · {m.count}</span>)}
            </div>
          )}

          {mode === 'self' && data && (
            selfRow && selfRow.scoredCalls > 0 ? detail(selfRow) : (
              <p className="px-4 pb-5 text-slate-500">No scored calls in this period yet. New recordings are analysed automatically within a few minutes.</p>
            )
          )}

          {mode === 'team' && data && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
                    {['HR', 'Calls', 'Scored', 'Avg Score', 'Weakest Area', 'Top Miss', 'Hot / Warm / Cold', ''].map((h) => <th key={h} className="text-left px-4 py-3 font-extrabold whitespace-nowrap">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <React.Fragment key={r.counselor}>
                      <tr className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => setOpen(open === r.counselor ? '' : r.counselor)}>
                        <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">{r.counselor}</td>
                        <td className="px-4 py-2.5 font-mono">{r.calls}</td>
                        <td className="px-4 py-2.5 font-mono">{r.scoredCalls}</td>
                        <td className="px-4 py-2.5"><span className={`px-2 py-0.5 rounded-lg border font-extrabold font-mono ${scoreTone(r.avgScore)}`}>{r.avgScore != null ? `${r.avgScore}/10` : '—'}</span></td>
                        <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">{areas[r.weakestArea] || '—'}</td>
                        <td className="px-4 py-2.5 text-slate-700 max-w-[240px] truncate">{r.topMistakes?.[0]?.label || '—'}</td>
                        <td className="px-4 py-2.5 font-mono whitespace-nowrap">{r.interest?.hot || 0} / {r.interest?.warm || 0} / {r.interest?.cold || 0}</td>
                        <td className="px-4 py-2.5 text-slate-400">{open === r.counselor ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</td>
                      </tr>
                      {open === r.counselor && <tr><td colSpan={8} className="p-0">{detail(r)}</td></tr>}
                    </React.Fragment>
                  ))}
                  {!rows.length && <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No recorded calls in this period</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {reportId && <CallAiReportModal recordingId={reportId} onClose={() => setReportId(null)} onUpdated={load} />}
    </div>
  );
}

function Tile({ label, value, cls = '' }) {
  return (
    <div className={`rounded-xl border p-3 ${cls || 'bg-slate-50 border-slate-200'}`}>
      <div className="text-lg font-extrabold font-mono leading-none">{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wider mt-1.5 opacity-70">{label}</div>
    </div>
  );
}
