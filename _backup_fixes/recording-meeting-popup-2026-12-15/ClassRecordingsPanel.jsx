import React, { useEffect, useMemo, useState } from 'react';
import { Video, Loader2, Download, X, RefreshCw, Search } from 'lucide-react';
import { getClassRecordings, getClassRecordingUrl } from '../services/api';

// Full-class recordings made automatically when a trainer runs a live class.
// Trainer: only their classes · Head of Trainer / Managers / TLs: every trainer
// (the server decides which list each person gets).
const STATUS = {
  recording: { label: '● Recording now', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  starting: { label: 'Starting…', cls: 'bg-slate-50 text-slate-600 border-slate-200' },
  processing: { label: 'Saving…', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  ready: { label: 'Ready', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  failed: { label: 'Not recorded', cls: 'bg-slate-100 text-slate-500 border-slate-200' }
};

export default function ClassRecordingsPanel({ leaderView = false }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [playing, setPlaying] = useState(null); // { rec, url }
  const [busyId, setBusyId] = useState('');
  const limit = 25;

  const load = () => {
    setLoading(true);
    getClassRecordings({ page, limit, ...(from ? { from } : {}), ...(to ? { to } : {}) })
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e?.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [page, from, to]);
  // Refresh while something is being recorded / saved
  const waiting = (data?.recordings || []).some((r) => ['recording', 'starting', 'processing'].includes(r.status));
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, page, from, to]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.recordings || []).filter((r) => !q || `${r.trainerName} ${r.batch} ${r.topic} ${r.course}`.toLowerCase().includes(q));
  }, [data, search]);

  const open = async (rec, download = false) => {
    setBusyId(rec.sessionId);
    try {
      const { url } = await getClassRecordingUrl(rec.sessionId, download);
      if (download) window.open(url, '_blank', 'noopener');
      else setPlaying({ rec, url });
    } catch (e) {
      setError(e?.response?.data?.error || e.message);
    } finally { setBusyId(''); }
  };
  const fmt = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : '—');
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / limit));

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs text-left text-xs">
      <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-600 text-white grid place-items-center"><Video className="w-5 h-5" /></div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Class Recordings</h2>
            <p className="text-slate-500">Every live class is recorded automatically from start to End Class{leaderView ? ' · all trainers' : ' · your classes'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={leaderView ? 'Trainer, batch, topic' : 'Batch, topic'} className="pl-8 pr-3 py-2 border border-slate-200 rounded-xl outline-none w-44" />
          </div>
          <input type="date" value={from} onChange={(e) => { setPage(1); setFrom(e.target.value); }} className="px-2 py-2 border border-slate-200 rounded-xl" title="From" />
          <input type="date" value={to} onChange={(e) => { setPage(1); setTo(e.target.value); }} className="px-2 py-2 border border-slate-200 rounded-xl" title="To" />
          <button type="button" onClick={load} className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 cursor-pointer" title="Refresh"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>
      {error && <div className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
              {[...(leaderView ? ['Trainer'] : []), 'Batch', 'Topic', 'Class time', 'Duration', 'Students', 'Recording', ''].map((h) => <th key={h} className="text-left px-4 py-3 font-extrabold whitespace-nowrap">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const st = STATUS[r.status] || STATUS.failed;
              return (
                <tr key={r.sessionId} className="border-t border-slate-100 hover:bg-slate-50">
                  {leaderView && <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">{r.trainerName || r.trainerId}</td>}
                  <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{r.batch}</td>
                  <td className="px-4 py-2.5 text-slate-600 max-w-[200px] truncate">{r.topic || '—'}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{fmt(r.startedAt)}</td>
                  <td className="px-4 py-2.5 font-mono">{r.durationMin != null ? `${r.durationMin} min` : (r.isLive ? 'live' : '—')}</td>
                  <td className="px-4 py-2.5 font-mono">{r.students}</td>
                  <td className="px-4 py-2.5"><span title={r.error || ''} className={`px-2 py-0.5 rounded-lg border font-bold whitespace-nowrap ${st.cls}`}>{st.label}{r.status === 'ready' && r.sizeMb ? ` · ${r.sizeMb} MB` : ''}</span></td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {r.status === 'ready' && (
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => open(r)} disabled={busyId === r.sessionId} className="px-2.5 py-1 rounded-lg bg-[#0e6977] hover:bg-[#0a4f5a] text-white font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1">
                          {busyId === r.sessionId ? <Loader2 className="w-3 h-3 animate-spin" /> : <Video className="w-3 h-3" />}Watch
                        </button>
                        <button type="button" onClick={() => open(r, true)} className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer" title="Download"><Download className="w-3.5 h-3.5" /></button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={leaderView ? 8 : 7} className="px-4 py-10 text-center text-slate-400">{loading ? 'Loading…' : 'No class recordings yet. Classes started from Class Session Room are recorded automatically.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 p-3 border-t border-slate-100">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1 rounded-lg border border-slate-200 font-bold disabled:opacity-40 cursor-pointer">Prev</button>
          <span className="font-semibold text-slate-600">Page {page} of {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="px-3 py-1 rounded-lg border border-slate-200 font-bold disabled:opacity-40 cursor-pointer">Next</button>
        </div>
      )}

      {playing && (
        <div className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-3" onClick={() => setPlaying(null)}>
          <div className="w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-white mb-2">
              <div className="font-bold text-sm">{playing.rec.batch} · {playing.rec.topic || 'Class'} · {playing.rec.trainerName} · {fmt(playing.rec.startedAt)}</div>
              <button type="button" onClick={() => setPlaying(null)} className="p-2 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <video src={playing.url} controls autoPlay controlsList="nodownload" className="w-full max-h-[80vh] rounded-xl bg-black" />
          </div>
        </div>
      )}
    </div>
  );
}
