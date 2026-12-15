import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BellRing, CalendarClock, ShieldCheck, X } from 'lucide-react';
import { getTrainingAlerts, getLearningSchedule, sendLearningSchedule } from '../../services/api';
import { Card, Pill, Empty, Reload, useFlash, errOf, fmtDate } from './ui';

// Automatic alerts & decision rules (pilot rules). Every rule only recommends —
// no class is ever cancelled automatically because the batch strength is low.

const SEV = { high: 'red', medium: 'amber', low: 'blue' };
const ACTION_LABEL = {
  topic_allocation: 'Open Topic Allocation', topic_classes: 'Open Topic Classes', national_calendar: 'Open National Calendar', revision: 'Open Revision & Recovery',
  trainer_master: 'Open Trainer Master', mock_interviews: 'Open Mock Interviews', student_master: 'Open Student Master'
};

function ScheduleModal({ studentId, onClose, flash }) {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { getLearningSchedule(studentId).then(setS).catch((e) => setError(errOf(e))); }, [studentId]);
  const send = async () => {
    setBusy(true);
    try { await sendLearningSchedule(studentId); flash(`✓ Schedule sent to ${s.name}'s Student Portal`); onClose(); } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[85vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div><h3 className="text-sm font-extrabold text-slate-900">Personalised learning schedule{s ? ` — ${s.name}` : ''}</h3>{s && <p className="text-[11px] text-slate-500">{s.batch} · {s.days}{s.time ? ` · ${s.time}` : ''} · {s.trainerName}</p>}</div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        {error && <div className="text-xs font-semibold text-rose-700">{error}</div>}
        {!s && !error && <Empty>Building the schedule…</Empty>}
        {s && (
          <div className="space-y-3">
            {s.noSyllabus ? <Empty>This batch has no syllabus yet — set it in Syllabus Progress first.</Empty> : (
              <>
                {s.catchUp.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <div className="text-xs font-extrabold text-amber-800">Catch up first ({s.catchUp.length}) — taught before the student joined</div>
                    <div className="text-[11px] text-amber-900 mt-1">{s.catchUp.join(' · ')}</div>
                    <div className="text-[10.5px] text-amber-700 mt-1">Use class recordings and a missed-topic revision session.</div>
                  </div>
                )}
                <div className="rounded-xl border border-sky-100 overflow-hidden">
                  <table className="w-full"><thead className="bg-sky-50"><tr><th className="px-3 py-1.5 text-left text-[10.5px] font-bold uppercase text-slate-500">Date</th><th className="px-3 py-1.5 text-left text-[10.5px] font-bold uppercase text-slate-500">Module</th></tr></thead>
                    <tbody>{s.sessions.map((x, i) => <tr key={i} className="border-t border-sky-50 text-xs"><td className="px-3 py-1.5 whitespace-nowrap font-semibold">{fmtDate(x.date)}</td><td className="px-3 py-1.5">{x.module}</td></tr>)}</tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">{s.sessions.length} classes · expected completion <b>{fmtDate(s.estimatedCompletion)}</b> (one module per class day)</span>
                  <button type="button" disabled={busy || !s.sessions.length} onClick={send} className="px-3 py-1.5 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold disabled:opacity-50 cursor-pointer">{busy ? 'Sending…' : 'Send to student'}</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function TrainingAlertsPanel({ onOpen, routeMap = {} }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');
  const [schedule, setSchedule] = useState('');
  const [flash, flashNode] = useFlash();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const d = await getTrainingAlerts();
      setData(d);
      setOpen((cur) => cur || d.rules.find((r) => r.count)?.key || d.rules[0]?.key || '');
    } catch (e) { setError(errOf(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const rule = data?.rules.find((r) => r.key === open);
  const target = rule ? (routeMap[rule.action] || rule.action) : '';

  return (
    <div className="space-y-4">
      {flashNode}
      <Card title={<span className="flex items-center gap-2"><BellRing className="w-4 h-4 text-[#00897b]" />Automatic alerts & decision rules</span>}
        sub="Pilot rules — checked live from classes, batches, attendance and syllabus. Refine them after analysing actual data."
        right={<Reload onClick={load} loading={loading} />}>
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
          <ShieldCheck className="w-4 h-4 shrink-0" />No class is cancelled automatically merely because the batch strength is low — every rule only recommends.
        </div>
        {error && <div className="mt-2 text-xs font-semibold text-rose-700">{error}</div>}
        {data && <div className="mt-2 text-[11px] text-slate-500">{data.total} alert{data.total === 1 ? '' : 's'} · checked {new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · a summary reaches the Head of Trainer every morning at 8:30</div>}
      </Card>

      <div className="rounded-2xl border border-sky-100 bg-white overflow-hidden">
        <table className="w-full">
          <thead className="bg-sky-50"><tr><th className="px-3 py-2 text-left text-[11px] font-bold text-slate-600">Situation</th><th className="px-3 py-2 text-left text-[11px] font-bold text-slate-600">Dashboard recommendation</th><th className="px-3 py-2 text-right text-[11px] font-bold text-slate-600">Now</th></tr></thead>
          <tbody>
            {(data?.rules || []).map((r) => (
              <tr key={r.key} onClick={() => setOpen(r.key)} className={`border-t border-sky-50 cursor-pointer ${open === r.key ? 'bg-teal-50/60' : 'hover:bg-sky-50/50'}`}>
                <td className="px-3 py-2.5 text-xs font-semibold text-slate-900">{r.situation}</td>
                <td className="px-3 py-2.5 text-xs text-slate-700">{r.recommendation}</td>
                <td className="px-3 py-2.5 text-right"><Pill tone={r.count ? (r.items.some((i) => i.severity === 'high') ? 'red' : 'amber') : 'green'}>{r.count ? `${r.count} alert${r.count === 1 ? '' : 's'}` : 'All clear'}</Pill></td>
              </tr>
            ))}
            {!data && <tr><td colSpan={3}><Empty>{loading ? 'Checking the rules…' : 'No data'}</Empty></td></tr>}
          </tbody>
        </table>
      </div>

      {rule && (
        <Card title={`${rule.situation} → ${rule.recommendation}`} sub={`${rule.count} alert${rule.count === 1 ? '' : 's'}`}
          right={onOpen && target && <button type="button" onClick={() => onOpen(target)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold cursor-pointer">{ACTION_LABEL[target] || 'Open'}<ArrowRight className="w-3.5 h-3.5" /></button>}>
          {rule.items.length ? (
            <div className="space-y-2">
              {rule.items.map((it, i) => (
                <div key={i} className="rounded-xl border border-sky-100 p-3">
                  <div className="flex flex-wrap items-center gap-2"><Pill tone={SEV[it.severity]}>{it.severity}</Pill><span className="text-xs font-extrabold text-slate-900">{it.title}</span></div>
                  <div className="text-xs text-slate-700 mt-1">{it.detail}</div>
                  {it.options?.length > 0 && <ul className="mt-1.5 space-y-0.5">{it.options.map((o, j) => <li key={j} className="text-[11px] text-slate-600 flex gap-1.5"><span className="text-[#00897b]">•</span>{o}</li>)}</ul>}
                  {it.meta?.schedule && (
                    <button type="button" onClick={() => setSchedule(it.meta.studentId)} className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-200 text-sky-800 bg-white hover:bg-sky-50 text-[11px] font-bold cursor-pointer"><CalendarClock className="w-3.5 h-3.5" />View & send schedule</button>
                  )}
                </div>
              ))}
            </div>
          ) : <Empty>All clear — nothing needs action for this rule.</Empty>}
        </Card>
      )}
      {schedule && <ScheduleModal studentId={schedule} flash={flash} onClose={() => setSchedule('')} />}
    </div>
  );
}
