import React, { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, Flag, MessageSquareWarning, RefreshCw, ShieldAlert, Trash2, Unlock, XCircle } from 'lucide-react';
import { getChatReports, chatReportAction } from '../services/api';

// Management → Student chat reports. Students report a message or a student from
// Student Portal → Messages; management reviews the conversation and acts:
// remove the message, warn the student, pause their messaging, or dismiss.

const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const fmt = (d) => { const t = new Date(d); return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const SEVERE = ['sexual', 'threat', 'hate', 'fraud'];
const Btn = ({ children, onClick, tone = 'white', disabled }) => (
  <button type="button" onClick={onClick} disabled={disabled}
    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${{ white: 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50', red: 'bg-rose-600 text-white hover:bg-rose-700', amber: 'bg-amber-500 text-white hover:bg-amber-600', dark: 'bg-slate-800 text-white hover:bg-slate-900' }[tone]}`}>{children}</button>
);

export default function ChatReportsDesk() {
  const [status, setStatus] = useState('open');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [days, setDays] = useState({});
  const [notes, setNotes] = useState({});
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { setErr(''); getChatReports(status).then(setData).catch((e) => setErr(errOf(e))); }, [status]);
  useEffect(() => { load(); }, [load]);

  const act = async (r, action) => {
    if (action === 'pause' && !window.confirm(`Pause ${r.reported.name}'s messaging for ${days[r.id] || 7} days?`)) return;
    setBusy(r.id + action); setMsg('');
    try {
      const out = await chatReportAction(r.id, { action, days: days[r.id] || 7, note: notes[r.id] || '' });
      setMsg(`${r.reported.name}: ${action === 'dismiss' ? 'report dismissed' : (out.done || []).join(', ') || 'done'}.`);
      load();
    } catch (e) { setMsg(errOf(e)); } finally { setBusy(''); }
  };

  const reports = data?.reports || [];
  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-3xl p-5 flex flex-wrap items-center gap-3 justify-between">
        <div>
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2"><MessageSquareWarning className="w-5 h-5 text-rose-500" />Student chat reports</h2>
          <p className="text-xs text-slate-500">Students report messages or students that break the chat rules. Review the conversation and act.</p>
        </div>
        <div className="flex items-center gap-2">
          {[['open', `Open${data ? ` (${data.openCount})` : ''}`], ['closed', 'Handled'], ['all', 'All']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setStatus(k)} className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${status === k ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{l}</button>
          ))}
          <Btn onClick={load}><RefreshCw className="w-3 h-3" />Reload</Btn>
        </div>
      </div>
      {msg && <div className="rounded-2xl bg-slate-900 text-white px-4 py-2.5 text-[12px] font-semibold">{msg}</div>}
      {err && <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-700">{err}</div>}
      {!data && !err && <p className="text-xs text-slate-400 p-4">Loading…</p>}
      {data && !reports.length && <div className="bg-white border border-slate-200 rounded-3xl p-10 text-center text-sm text-slate-500"><CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />{status === 'open' ? 'No open chat reports.' : 'Nothing here yet.'}</div>}
      {reports.map((r) => {
        const severe = SEVERE.includes(r.reason) || r.reported.totalReports >= 3;
        return (
          <div key={r.id} className={`bg-white border rounded-3xl p-5 space-y-3 ${severe && r.status === 'Open' ? 'border-rose-300' : 'border-slate-200'}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-lg text-[10.5px] font-black ${severe ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}><Flag className="inline w-3 h-3 mr-1" />{r.reasonLabel}</span>
                  <span className="text-[10.5px] font-bold text-slate-400">{r.scope === 'student' ? 'Student reported' : 'Message reported'} · {fmt(r.at)}</span>
                  {r.status !== 'Open' && <span className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${r.status === 'Resolved' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{r.status === 'Resolved' ? 'Action taken' : 'Dismissed'}</span>}
                </div>
                <p className="mt-2 text-[12.5px] text-slate-800"><b>{r.reported.name}</b> <span className="text-slate-400">({r.reported.id}{r.reported.batch ? ` · ${r.reported.batch}` : ''}{r.reported.branch ? ` · ${r.reported.branch}` : ''})</span></p>
                <p className="text-[11px] text-slate-500">Reported by {r.reporter.name} ({r.reporter.id}{r.reporter.batch ? ` · ${r.reporter.batch}` : ''})</p>
              </div>
              <div className="text-right text-[11px] space-y-1">
                <div className={`font-black ${r.reported.totalReports >= 3 ? 'text-rose-600' : 'text-slate-700'}`}>{r.reported.totalReports} report{r.reported.totalReports === 1 ? '' : 's'} against this student{r.reported.reporters > 1 ? ` · from ${r.reported.reporters} students` : ''}</div>
                {r.reported.warnings > 0 && <div className="text-amber-700 font-bold">{r.reported.warnings} earlier warning{r.reported.warnings === 1 ? '' : 's'}</div>}
                {r.reported.pausedUntil && <div className="text-rose-700 font-bold flex items-center justify-end gap-1"><Ban className="w-3 h-3" />Messaging paused until {day(r.reported.pausedUntil)}</div>}
              </div>
            </div>
            {r.note && <p className="text-[12px] text-slate-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2"><b>Reporter’s note:</b> {r.note}</p>}
            <div className="rounded-2xl bg-[#f4f6fb] p-3 max-h-64 overflow-y-auto space-y-1.5">
              {(r.context || []).length ? r.context.map((m) => (
                <div key={m.id} className={`max-w-[85%] px-3 py-1.5 rounded-xl text-[12px] ${m.from === 'reported' ? 'bg-white border border-slate-200' : 'ml-auto bg-teal-50'} ${m.flagged ? 'ring-2 ring-rose-400' : ''}`}>
                  <div className="text-[10px] font-bold text-slate-400">{m.name} · {fmt(m.at)}{m.flagged ? ' · REPORTED' : ''}</div>
                  <div className="whitespace-pre-wrap break-words text-slate-800">{m.text}</div>
                </div>
              )) : <p className="text-[12px] text-slate-700">“{r.text}”</p>}
            </div>
            {r.status === 'Open' ? (
              <div className="space-y-2">
                <input value={notes[r.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} placeholder="Note to the student (optional — included in the warning / pause message)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[12px]" />
                <div className="flex flex-wrap items-center gap-2">
                  {r.messageId && <Btn onClick={() => act(r, 'remove')} disabled={Boolean(busy)}><Trash2 className="w-3.5 h-3.5" />Remove message</Btn>}
                  <Btn tone="amber" onClick={() => act(r, 'warn')} disabled={Boolean(busy)}><ShieldAlert className="w-3.5 h-3.5" />Warn student</Btn>
                  <span className="inline-flex items-center gap-1">
                    <select aria-label="Pause length" value={days[r.id] || 7} onChange={(e) => setDays((d) => ({ ...d, [r.id]: Number(e.target.value) }))} className="rounded-xl border border-slate-200 px-2 py-1.5 text-[11px]">
                      {[3, 7, 15, 30, 90, 365].map((n) => <option key={n} value={n}>{n === 365 ? '1 year' : `${n} days`}</option>)}
                    </select>
                    <Btn tone="red" onClick={() => act(r, 'pause')} disabled={Boolean(busy)}><Ban className="w-3.5 h-3.5" />Pause messaging</Btn>
                  </span>
                  <Btn onClick={() => act(r, 'dismiss')} disabled={Boolean(busy)}><XCircle className="w-3.5 h-3.5" />No rule broken</Btn>
                </div>
                <p className="text-[10.5px] text-slate-400">Warning and pause also remove the reported message. The reporter is told the report was reviewed; their name is never shown to the other student.</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span><b>{r.response}</b>{r.respondedBy ? ` · ${r.respondedBy}` : ''}{r.respondedAt ? ` · ${fmt(r.respondedAt)}` : ''}</span>
                {r.reported.pausedUntil && <Btn tone="dark" onClick={() => act(r, 'unpause')} disabled={Boolean(busy)}><Unlock className="w-3.5 h-3.5" />Lift pause</Btn>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
