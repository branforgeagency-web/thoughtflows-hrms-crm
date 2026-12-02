import React, { useState } from 'react';
import { X, ClipboardCheck, Loader2, Sparkles, CheckCircle2, MessageSquare } from 'lucide-react';
import RecordingAudio from './RecordingAudio';
import { saveCallAudit, acknowledgeCallAudit } from '../services/api';

const AREAS = [
  ['opening', 'Opening & introduction'],
  ['needDiscovery', 'Understanding the candidate'],
  ['courseExplanation', 'Course explanation'],
  ['objectionHandling', 'Handling doubts / objections'],
  ['demoPush', 'Demo / visit invitation'],
  ['closing', 'Closing & next step'],
  ['tone', 'Tone & politeness']
];
const RATINGS = [
  { k: 'good', label: 'Good', on: 'bg-emerald-600 text-white border-emerald-600' },
  { k: 'average', label: 'Average', on: 'bg-amber-500 text-white border-amber-500' },
  { k: 'poor', label: 'Poor', on: 'bg-rose-600 text-white border-rose-600' },
  { k: 'na', label: 'N/A', on: 'bg-slate-500 text-white border-slate-500' }
];
export const VERDICT = {
  good: { label: 'Good call', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  needs_improvement: { label: 'Needs improvement', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  poor: { label: 'Poor call', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
};

// Small badge for the recordings table
export function AuditBadge({ audit, canAudit, isOwner, onOpen }) {
  if (audit?.score) {
    const unread = isOwner && !audit.acknowledgedAt;
    const v = VERDICT[audit.verdict] || VERDICT.needs_improvement;
    return (
      <button type="button" onClick={onOpen} title={`Audited by ${audit.by}`} className={`inline-flex items-center gap-1 text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg border cursor-pointer ${unread ? 'bg-indigo-600 text-white border-indigo-600 animate-pulse' : v.cls}`}>
        <ClipboardCheck className="w-3 h-3" />{unread ? 'New feedback' : `${audit.score}/10`}
      </button>
    );
  }
  if (canAudit) {
    return <button type="button" onClick={onOpen} className="text-[10.5px] font-bold px-2 py-0.5 rounded-lg border border-[#0e6977]/40 bg-teal-50 text-[#0e6977] hover:bg-teal-100 cursor-pointer">Audit</button>;
  }
  return <span className="text-[10.5px] text-slate-400">—</span>;
}

// Leaders: listen + fill the audit · HR (owner): read it, mark as read, reply
export default function CallAuditModal({ recording, canAudit, isOwner, onClose, onSaved }) {
  const existing = recording?.audit || null;
  const [editing, setEditing] = useState(canAudit && !existing);
  const [score, setScore] = useState(existing?.score || 7);
  const [checklist, setChecklist] = useState(existing?.checklist || {});
  const [verdict, setVerdict] = useState(existing?.verdict || '');
  const [strengths, setStrengths] = useState(existing?.strengths || '');
  const [improvements, setImprovements] = useState(existing?.improvements || '');
  const [actionItems, setActionItems] = useState(existing?.actionItems || '');
  const [reply, setReply] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [audit, setAudit] = useState(existing);
  if (!recording) return null;
  const ai = recording.ai?.status === 'done' && recording.ai?.scored ? recording.ai : null;
  const fmt = (v) => { try { return new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); } catch (_) { return ''; } };

  const save = async () => {
    if (!improvements.trim() && !strengths.trim()) { setError('Write at least what went well or what to improve.'); return; }
    setSaving(true); setError('');
    try {
      const res = await saveCallAudit(recording._id, { score, checklist, verdict, strengths, improvements, actionItems });
      setAudit(res.audit); setEditing(false);
      if (onSaved) onSaved(res.audit);
    } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setSaving(false); }
  };
  const ack = async () => {
    setSaving(true); setError('');
    try {
      await acknowledgeCallAudit(recording._id, reply);
      const next = { ...audit, acknowledgedAt: new Date().toISOString(), hrReply: reply || audit.hrReply };
      setAudit(next); setReply('');
      if (onSaved) onSaved(next);
    } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[85] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] my-auto text-left text-xs" onClick={(e) => e.stopPropagation()}>
        <div className="bg-gradient-to-r from-[#0e6977] to-slate-800 p-5 text-white flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-widest text-teal-100"><ClipboardCheck className="w-3.5 h-3.5" />Call Audit</div>
            <h3 className="text-lg font-extrabold mt-1">{recording.leadName || 'Call'} <span className="font-mono text-sm text-teal-100">{recording.leadPhone || ''}</span></h3>
            <p className="text-[11px] text-teal-100 mt-0.5">HR: <strong>{recording.counselorName || '—'}</strong>{recording.createdAt ? ` · ${fmt(recording.recordedAt || recording.createdAt)}` : ''}</p>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          {(recording.audioUrl || recording.storageKey) && (
            <RecordingAudio controls src={recording.audioUrl} storageKey={recording.storageKey} recording={recording} preload="metadata" className="w-full h-9" />
          )}

          {editing ? (
            <>
              {ai && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-[11px] text-indigo-900">
                  <div className="font-extrabold flex items-center gap-1.5 mb-1"><Sparkles className="w-3.5 h-3.5" />AI suggestion · {ai.score}/10</div>
                  <p>{ai.summary}</p>
                  {ai.improve?.length > 0 && (
                    <button type="button" onClick={() => setImprovements((v) => (v ? `${v}\n` : '') + ai.improve.map((t) => `• ${t}`).join('\n'))} className="mt-1.5 font-bold text-indigo-700 hover:underline cursor-pointer">+ Copy AI tips into "What to improve"</button>
                  )}
                </div>
              )}

              <div>
                <div className="flex justify-between font-bold text-slate-700 mb-1"><span>Overall score *</span><span className="font-mono text-base text-slate-900">{score}/10</span></div>
                <input type="range" min={1} max={10} value={score} onChange={(e) => setScore(Number(e.target.value))} className="w-full accent-[#0e6977]" />
              </div>

              <div className="space-y-1.5">
                <div className="font-bold text-slate-700">Checklist</div>
                {AREAS.map(([k, label]) => (
                  <div key={k} className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-slate-700">{label}</span>
                    <div className="flex gap-1">
                      {RATINGS.map((r) => (
                        <button key={r.k} type="button" onClick={() => setChecklist((c) => ({ ...c, [k]: c[k] === r.k ? undefined : r.k }))} className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-bold cursor-pointer ${checklist[k] === r.k ? r.on : 'bg-white border-slate-200 text-slate-500 hover:border-slate-400'}`}>{r.label}</button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <div className="font-bold text-slate-700 mb-1">Verdict</div>
                <div className="flex gap-1.5 flex-wrap">
                  {Object.entries(VERDICT).map(([k, v]) => (
                    <button key={k} type="button" onClick={() => setVerdict(verdict === k ? '' : k)} className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${verdict === k ? v.cls + ' ring-2 ring-offset-1 ring-slate-300' : 'bg-white border-slate-200 text-slate-500'}`}>{v.label}</button>
                  ))}
                  {!verdict && <span className="text-[10.5px] text-slate-400 self-center">(auto from score if not chosen)</span>}
                </div>
              </div>

              {[['What went well', strengths, setStrengths, 'e.g. Good introduction, explained placement support clearly'],
                ['What to improve *', improvements, setImprovements, 'e.g. Ask about their degree and job goal before explaining courses'],
                ['Action items for next calls', actionItems, setActionItems, 'e.g. Always offer a demo slot before ending the call']].map(([label, val, set, ph]) => (
                <div key={label}>
                  <div className="font-bold text-slate-700 mb-1">{label}</div>
                  <textarea rows={3} value={val} onChange={(e) => set(e.target.value)} placeholder={ph} className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0e6977] resize-y" />
                </div>
              ))}
            </>
          ) : audit ? (
            <>
              <div className="flex items-center gap-3 flex-wrap">
                <div className={`rounded-2xl border-2 px-4 py-2 text-center ${(VERDICT[audit.verdict] || VERDICT.needs_improvement).cls}`}>
                  <div className="text-2xl font-black font-mono">{audit.score}/10</div>
                  <div className="text-[10px] font-bold uppercase">{(VERDICT[audit.verdict] || VERDICT.needs_improvement).label}</div>
                </div>
                <div className="text-slate-600">Audited by <strong className="text-slate-900">{audit.by}</strong>{audit.byRole ? ` (${audit.byRole})` : ''}<br />{fmt(audit.updatedAt || audit.at)}</div>
              </div>
              {Object.keys(audit.checklist || {}).length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {AREAS.filter(([k]) => audit.checklist[k]).map(([k, label]) => {
                    const r = RATINGS.find((x) => x.k === audit.checklist[k]);
                    return <div key={k} className="flex justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200"><span>{label}</span><span className={`px-1.5 rounded text-[10px] font-bold ${r?.on || ''}`}>{r?.label}</span></div>;
                  })}
                </div>
              )}
              {[['What went well', audit.strengths, 'border-emerald-200 bg-emerald-50/60 text-emerald-950'], ['What to improve', audit.improvements, 'border-amber-200 bg-amber-50/60 text-amber-950'], ['Action items', audit.actionItems, 'border-indigo-200 bg-indigo-50/60 text-indigo-950']]
                .filter(([, v]) => v).map(([label, v, cls]) => (
                  <div key={label} className={`rounded-xl border p-3 ${cls}`}><div className="font-extrabold mb-1">{label}</div><p className="whitespace-pre-wrap">{v}</p></div>
                ))}
              {audit.hrReply && <div className="rounded-xl border border-slate-200 p-3"><div className="font-extrabold mb-1 flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" />{recording.counselorName}'s reply</div><p className="whitespace-pre-wrap">{audit.hrReply}</p></div>}
              {audit.acknowledgedAt
                ? <p className="text-emerald-700 font-semibold flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />Read by {recording.counselorName} · {fmt(audit.acknowledgedAt)}</p>
                : !isOwner && <p className="text-amber-700 font-semibold">Not read by {recording.counselorName} yet</p>}
              {isOwner && !audit.acknowledgedAt && (
                <div className="space-y-2 pt-1">
                  <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to your lead (optional) — e.g. Noted, will offer demo slots in every call" className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-[#0e6977]" />
                </div>
              )}
            </>
          ) : <p className="text-slate-500">This call has not been audited yet.</p>}

          {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}
        </div>

        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 flex justify-end gap-2">
          {editing ? (
            <>
              <button type="button" onClick={() => (audit ? setEditing(false) : onClose())} className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer">Cancel</button>
              <button type="button" onClick={save} disabled={saving} className="px-5 py-2 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5">{saving && <Loader2 className="w-4 h-4 animate-spin" />}Send audit to {recording.counselorName}</button>
            </>
          ) : (
            <>
              {canAudit && audit && <button type="button" onClick={() => setEditing(true)} className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer">Edit audit</button>}
              {isOwner && audit && !audit.acknowledgedAt && <button type="button" onClick={ack} disabled={saving} className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5">{saving && <Loader2 className="w-4 h-4 animate-spin" />}{reply.trim() ? 'Send reply & mark as read' : 'Mark as read'}</button>}
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 font-bold text-slate-700 cursor-pointer">Close</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
