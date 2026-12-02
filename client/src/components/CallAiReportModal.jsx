import React, { useEffect, useState } from 'react';
import { X, Sparkles, RefreshCw, ThumbsUp, Lightbulb, AlertTriangle, Target, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { getRecordingAi, analyseRecordingAi } from '../services/api';

export const scoreTone = (s) => (s == null ? 'bg-slate-100 text-slate-500 border-slate-200'
  : s >= 8 ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : s >= 6 ? 'bg-amber-50 text-amber-700 border-amber-200'
      : 'bg-rose-50 text-rose-700 border-rose-200');
const barTone = (s) => (s >= 8 ? 'bg-emerald-500' : s >= 6 ? 'bg-amber-500' : 'bg-rose-500');
const INTEREST = {
  hot: { label: 'Hot — ready to join', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  warm: { label: 'Warm — interested', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  cold: { label: 'Cold — not interested', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  unknown: { label: 'Interest unclear', cls: 'bg-slate-50 text-slate-600 border-slate-200' }
};
const CALL_TYPE = {
  counselling: 'Counselling call', follow_up: 'Follow-up call', not_connected: 'Not connected',
  wrong_number: 'Wrong number', other: 'Other / unrelated'
};

// Small badge for tables: score, or the analysis status
export function AiScoreBadge({ ai, onClick, onAnalyse, analysing }) {
  const st = ai?.status;
  if (analysing || st === 'processing') {
    return <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-indigo-600"><Loader2 className="w-3 h-3 animate-spin" />Analysing…</span>;
  }
  if (st === 'done') {
    if (!ai.scored) {
      return <button type="button" onClick={onClick} className="text-[10.5px] font-bold px-2 py-0.5 rounded-lg border bg-slate-50 text-slate-500 border-slate-200 cursor-pointer hover:bg-slate-100">{CALL_TYPE[ai.callType] || 'No score'}</button>;
    }
    return (
      <button type="button" onClick={onClick} title="Open AI call report" className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-lg border cursor-pointer hover:shadow-sm ${scoreTone(ai.score)}`}>
        <Sparkles className="w-3 h-3" />{ai.score}/10
      </button>
    );
  }
  if (st === 'skipped') return <span className="text-[10.5px] text-slate-400" title={ai.error || ''}>Too short</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      {st === 'failed' && <span title={ai.error || 'Analysis failed'} className="text-[10.5px] font-bold text-rose-600">Failed</span>}
      {(!st || st === 'pending') && <span className="text-[10.5px] text-slate-400" title={ai?.error || 'Waiting for AI analysis'}>{ai?.error ? 'AI busy — retrying' : 'Pending'}</span>}
      {onAnalyse && (
        <button type="button" onClick={onAnalyse} className="text-[10.5px] font-bold px-2 py-0.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer">
          Analyse
        </button>
      )}
    </span>
  );
}

export default function CallAiReportModal({ recordingId, onClose, onUpdated }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  const load = () => {
    setLoading(true);
    setError('');
    getRecordingAi(recordingId)
      .then(setData)
      .catch((e) => setError(e?.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => { if (recordingId) load(); /* eslint-disable-next-line */ }, [recordingId]);

  const reanalyse = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await analyseRecordingAi(recordingId);
      setData((d) => ({ ...(d || {}), ai: res.ai }));
      if (onUpdated) onUpdated(res.ai);
    } catch (e) {
      setError(e?.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!recordingId) return null;
  const ai = data?.ai;
  const labels = data?.labels || {};
  const fmt = (v) => { try { return new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); } catch (_) { return ''; } };
  const interest = INTEREST[ai?.candidate?.interest] || INTEREST.unknown;

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] my-auto text-left" onClick={(e) => e.stopPropagation()}>
        <div className="bg-gradient-to-r from-indigo-600 to-[#0e6977] p-5 text-white flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-widest text-indigo-100"><Sparkles className="w-3.5 h-3.5" />AI Call Report</div>
            <h3 className="text-lg font-extrabold mt-1">{data?.leadName || 'Call'} <span className="font-mono text-sm text-indigo-100">{data?.leadPhone || ''}</span></h3>
            <p className="text-xs text-indigo-100 mt-0.5">
              HR: <strong>{data?.counselorName || '—'}</strong>
              {data?.createdAt ? ` · ${fmt(data.recordedAt || data.createdAt)}` : ''}
              {data?.durationSeconds ? ` · ${Math.floor(data.durationSeconds / 60)}m ${data.durationSeconds % 60}s` : ''}
              {ai?.language ? ` · ${ai.language}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5 text-xs">
          {loading && <div className="py-10 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin inline" /> Loading report…</div>}
          {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}

          {!loading && data && (!ai || ai.status !== 'done') && (
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-3">
              <p className="text-slate-600 font-semibold">
                {ai?.status === 'processing' ? 'This call is being analysed right now — check back in a minute.'
                  : ai?.status === 'failed' ? `Analysis failed: ${ai.error || 'unknown error'}`
                    : ai?.status === 'skipped' ? `Skipped: ${ai.error || 'call too short'}`
                      : 'This call has not been analysed yet.'}
              </p>
              {data.configured === false ? (
                <p className="text-amber-700 font-semibold">AI analysis is not set up on the server yet (GEMINI_API_KEY).</p>
              ) : ai?.status !== 'processing' && (
                <button type="button" onClick={reanalyse} disabled={busy} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60">
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {busy ? 'Analysing (up to a minute)…' : 'Analyse this call now'}
                </button>
              )}
            </div>
          )}

          {!loading && ai?.status === 'done' && (
            <>
              <div className="flex flex-col sm:flex-row gap-4">
                <div className={`sm:w-40 flex-shrink-0 rounded-2xl border-2 p-4 text-center ${scoreTone(ai.scored ? ai.score : null)}`}>
                  <div className="text-4xl font-black font-mono">{ai.scored ? ai.score : '—'}</div>
                  <div className="text-[10px] font-bold uppercase tracking-wider mt-1">{ai.scored ? 'Score / 10' : (CALL_TYPE[ai.callType] || 'No score')}</div>
                </div>
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    <span className="px-2 py-0.5 rounded-lg border bg-slate-50 border-slate-200 font-bold text-slate-600">{CALL_TYPE[ai.callType] || ai.callType}</span>
                    {ai.scored && <span className={`px-2 py-0.5 rounded-lg border font-bold ${interest.cls}`}>{interest.label}</span>}
                    {(ai.candidate?.objections || []).map((o) => (
                      <span key={o} className="px-2 py-0.5 rounded-lg border bg-white border-slate-200 text-slate-600 font-semibold">Concern: {labels.objections?.[o] || o}</span>
                    ))}
                  </div>
                  <p className="text-slate-800 leading-relaxed text-[12.5px]">{ai.summary}</p>
                  {ai.nextAction && (
                    <p className="flex items-start gap-1.5 text-[12px] text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2">
                      <Target className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" /><span><strong>Next step:</strong> {ai.nextAction}</span>
                    </p>
                  )}
                </div>
              </div>

              {ai.scored && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                  {Object.entries(labels.areas || {}).map(([k, label]) => {
                    const v = ai.scores?.[k];
                    return (
                      <div key={k}>
                        <div className="flex justify-between text-[11px] font-semibold text-slate-600 mb-1"><span>{label}</span><span className="font-mono font-bold">{v ?? '—'}/10</span></div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${barTone(v || 0)}`} style={{ width: `${(v || 0) * 10}%` }} /></div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ai.wentWell?.length > 0 && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                    <div className="flex items-center gap-1.5 font-extrabold text-emerald-800 mb-2"><ThumbsUp className="w-4 h-4" />What went well</div>
                    <ul className="space-y-1.5 list-disc pl-4 text-emerald-950">{ai.wentWell.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </div>
                )}
                {ai.improve?.length > 0 && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                    <div className="flex items-center gap-1.5 font-extrabold text-amber-800 mb-2"><Lightbulb className="w-4 h-4" />Suggestions to improve</div>
                    <ul className="space-y-1.5 list-disc pl-4 text-amber-950">{ai.improve.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </div>
                )}
              </div>

              {ai.mistakes?.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 font-extrabold text-rose-700 mb-2"><AlertTriangle className="w-4 h-4" />Missed in this call</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ai.mistakes.map((m) => <span key={m} className="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{labels.mistakes?.[m] || m}</span>)}
                  </div>
                </div>
              )}

              {ai.transcript && (
                <div className="rounded-2xl border border-slate-200">
                  <button type="button" onClick={() => setShowTranscript((v) => !v)} className="w-full flex items-center justify-between px-4 py-2.5 font-bold text-slate-700 cursor-pointer">
                    <span>Conversation (English translation)</span>
                    {showTranscript ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {showTranscript && <pre className="px-4 pb-4 whitespace-pre-wrap font-sans text-[12px] text-slate-700 leading-relaxed">{ai.transcript}</pre>}
                </div>
              )}

              <div className="flex items-center justify-between text-[10.5px] text-slate-400 pt-1">
                <span>Analysed {ai.analyzedAt ? fmt(ai.analyzedAt) : ''} by AI · check important points by listening to the call</span>
                <button type="button" onClick={reanalyse} disabled={busy} className="inline-flex items-center gap-1 font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer disabled:opacity-50">
                  <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />{busy ? 'Re-analysing…' : 'Re-analyse'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
