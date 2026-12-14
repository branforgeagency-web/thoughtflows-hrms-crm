import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Send } from 'lucide-react';
import { getTrainerEod, saveTrainerEod, getTrainerEodHistory, getTrainerEodTeam, onDataUpdate } from '../../services/api';
import { Card, Btn, Pill, Stat, Empty, Tabs, Reload, Modal, useFlash, errOf, fmtDate, todayYmd, inputCls } from './ui';

// Trainer EOD — every figure is counted live from the trainer's own work that
// day (classes + attendance, demos, doubts, tests, mock interviews, modules,
// revision sessions, utilization). The trainer writes only "Other work".

const ROWS = [
  ['classes', 'Classes taken'], ['onlineHours', 'Online class hours'], ['classroomSessions', 'Classroom sessions'],
  ['studentsPresent', 'Students present'], ['studentsAbsent', 'Students absent'],
  ['demosAllocated', 'Demos allocated'], ['demosConducted', 'Demos conducted'], ['demosNoShow', 'Demo no-shows'],
  ['doubtsAnswered', 'Doubts answered'], ['doubtsPending', 'Doubts pending'], ['testsCreated', 'Tests created'],
  ['mockInterviews', 'Mock interviews taken'], ['modulesCompleted', 'Modules completed'],
  ['revisionSessions', 'Revision sessions'], ['recoveryUpdates', 'Recovery plans updated'], ['utilization', 'Hourly utilization %']
];

export function EodSheet({ eod }) {
  if (!eod) return null;
  const t = eod.totals;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Classes" value={t.classes} hint={`${t.onlineHours} h online · ${t.classroomSessions} classroom`} />
        <Stat label="Attendance" value={`${t.studentsPresent}/${t.studentsPresent + t.studentsAbsent}`} tone="text-emerald-700" hint="present / marked" />
        <Stat label="Demos" value={`${t.demosConducted}/${t.demosAllocated}`} tone="text-violet-700" hint={`${t.demosNoShow} no-show`} />
        <Stat label="Doubts answered" value={t.doubtsAnswered} tone="text-amber-600" hint={`${t.doubtsPending} still pending`} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card title="Classes">
          {eod.classes.length ? (
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-500 bg-sky-50"><th className="px-2 py-1.5">Batch</th><th className="px-2 py-1.5">Topic</th><th className="px-2 py-1.5">Mode</th><th className="px-2 py-1.5">Min</th><th className="px-2 py-1.5">P / A</th></tr></thead>
              <tbody>{eod.classes.map((c, i) => (
                <tr key={i} className="border-t border-sky-50"><td className="px-2 py-1.5 font-bold">{c.batch}</td><td className="px-2 py-1.5">{c.topic || '—'}</td><td className="px-2 py-1.5">{c.mode}{c.live && <Pill tone="red" className="ml-1">LIVE</Pill>}</td><td className="px-2 py-1.5">{c.minutes || '—'}</td><td className="px-2 py-1.5">{c.present ?? 0} / {c.absent ?? 0}</td></tr>
              ))}</tbody>
            </table>
          ) : <Empty>No classes recorded.</Empty>}
        </Card>
        <Card title="Day summary">
          <div className="grid grid-cols-2 gap-x-4">
            {ROWS.map(([k, label]) => (
              <div key={k} className="flex justify-between py-1 border-b border-sky-50 text-xs"><span className="text-slate-600">{label}</span><b className="text-slate-900">{t[k] === null || t[k] === undefined ? '—' : t[k]}</b></div>
            ))}
          </div>
          {eod.modulesDone.length > 0 && <div className="mt-3 text-[11px]"><b>Modules completed:</b> {eod.modulesDone.join(' · ')}</div>}
          {eod.demos.length > 0 && <div className="mt-1.5 text-[11px]"><b>Demos:</b> {eod.demos.map((d) => `${d.name} (${d.status || 'booked'})`).join(' · ')}</div>}
          {eod.revision.length > 0 && <div className="mt-1.5 text-[11px]"><b>Revision:</b> {eod.revision.map((r) => `${r.title} (${r.students})`).join(' · ')}</div>}
        </Card>
      </div>
    </div>
  );
}

export default function TrainerEodPanel({ isLeader = false }) {
  const [tab, setTab] = useState('today');
  const [eod, setEod] = useState(null);
  const [other, setOther] = useState('');
  const [history, setHistory] = useState([]);
  const [team, setTeam] = useState([]);
  const [teamDate, setTeamDate] = useState(todayYmd());
  const [open, setOpen] = useState(null);
  const [loading, setLoading] = useState(false);
  const [flash, flashNode] = useFlash();

  const loadToday = useCallback(async () => {
    setLoading(true);
    try { const e = await getTrainerEod({ date: todayYmd() }); setEod(e); setOther((cur) => cur || e.otherWork || ''); } catch (e) { flash(errOf(e), 'err'); }
    setLoading(false);
  }, [flash]);
  useEffect(() => { loadToday(); }, [loadToday]);
  // Live: refresh when classes / attendance / doubts change elsewhere in the dashboard
  useEffect(() => onDataUpdate?.(() => { if (tab === 'today') loadToday(); }), [tab, loadToday]);
  useEffect(() => { const t = setInterval(() => { if (tab === 'today') loadToday(); }, 60000); return () => clearInterval(t); }, [tab, loadToday]);
  useEffect(() => { if (tab === 'history') getTrainerEodHistory({ days: 14 }).then(setHistory).catch((e) => flash(errOf(e), 'err')); }, [tab, flash]);
  const loadTeam = useCallback(() => { getTrainerEodTeam({ date: teamDate }).then(setTeam).catch((e) => flash(errOf(e), 'err')); }, [teamDate, flash]);
  useEffect(() => { if (tab === 'team') loadTeam(); }, [tab, loadTeam]);

  const save = async (submit) => {
    try { const e = await saveTrainerEod({ date: todayYmd(), otherWork: other, submit }); setEod(e); flash(submit ? 'EOD submitted' : 'Saved'); } catch (e) { flash(errOf(e), 'err'); }
  };

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'today', label: "Today's EOD" }, { id: 'history', label: 'My old EODs' }, ...(isLeader ? [{ id: 'team', label: 'Team EOD' }] : [])]} />
        {tab === 'today' && <Reload onClick={loadToday} loading={loading} />}
      </div>

      {tab === 'today' && (
        <>
          <div className="flex items-center gap-2 text-xs text-slate-600"><ClipboardList className="w-4 h-4 text-sky-700" />{fmtDate(todayYmd())} · counted automatically from your classes, attendance, demos, doubts, tests and mock interviews — updates live.{eod?.submittedAt && <Pill tone="green">Submitted {new Date(eod.submittedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</Pill>}</div>
          {eod ? <EodSheet eod={eod} /> : <Empty>Loading…</Empty>}
          <Card title="Other work" sub="The only part you write — meetings, content prep, PPT updates, student calls…">
            <textarea className={inputCls} rows={4} value={other} onChange={(e) => setOther(e.target.value)} placeholder="e.g. Prepared CPT Modifiers PPT · Called 3 absent students · Team meeting 4 PM" />
            <div className="flex justify-end gap-2 mt-2"><Btn tone="light" onClick={() => save(false)}>Save</Btn><Btn tone="teal" onClick={() => save(true)}><Send className="w-3.5 h-3.5" />Submit EOD</Btn></div>
          </Card>
        </>
      )}

      {tab === 'history' && (
        <Card title="Last 14 days">
          {history.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 bg-sky-50"><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Classes</th><th className="px-2 py-1.5">Hours</th><th className="px-2 py-1.5">Present</th><th className="px-2 py-1.5">Demos</th><th className="px-2 py-1.5">Doubts</th><th className="px-2 py-1.5">Mocks</th><th className="px-2 py-1.5">Other work</th><th /></tr></thead>
                <tbody>{history.map((h) => (
                  <tr key={h.date} className="border-t border-sky-50">
                    <td className="px-2 py-1.5 font-bold">{fmtDate(h.date)}</td><td className="px-2 py-1.5">{h.totals.classes}</td><td className="px-2 py-1.5">{h.totals.onlineHours}</td><td className="px-2 py-1.5">{h.totals.studentsPresent}</td><td className="px-2 py-1.5">{h.totals.demosConducted}/{h.totals.demosAllocated}</td><td className="px-2 py-1.5">{h.totals.doubtsAnswered}</td><td className="px-2 py-1.5">{h.totals.mockInterviews}</td>
                    <td className="px-2 py-1.5 max-w-[220px] truncate text-slate-500">{h.otherWork || '—'}</td><td className="px-2 py-1.5"><Btn tone="light" onClick={() => setOpen(h)}>View</Btn></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <Empty>Loading…</Empty>}
        </Card>
      )}

      {tab === 'team' && (
        <Card title="Team EOD" right={<div className="flex gap-2"><input type="date" className={`${inputCls} !w-40`} value={teamDate} max={todayYmd()} onChange={(e) => setTeamDate(e.target.value)} /><Reload onClick={loadTeam} /></div>}>
          {team.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 bg-sky-50"><th className="px-2 py-1.5">Trainer</th><th className="px-2 py-1.5">Classes</th><th className="px-2 py-1.5">Hours</th><th className="px-2 py-1.5">Present / absent</th><th className="px-2 py-1.5">Demos</th><th className="px-2 py-1.5">Doubts (pending)</th><th className="px-2 py-1.5">Mocks</th><th className="px-2 py-1.5">Util %</th><th className="px-2 py-1.5">EOD</th><th /></tr></thead>
                <tbody>{team.map((r) => (
                  <tr key={r.trainerId} className="border-t border-sky-50">
                    <td className="px-2 py-1.5"><b>{r.trainerName}</b><div className="text-[10px] text-slate-400">{r.branch}</div></td>
                    <td className="px-2 py-1.5">{r.totals.classes}</td><td className="px-2 py-1.5">{r.totals.onlineHours}</td><td className="px-2 py-1.5">{r.totals.studentsPresent} / {r.totals.studentsAbsent}</td>
                    <td className="px-2 py-1.5">{r.totals.demosConducted}/{r.totals.demosAllocated}</td><td className="px-2 py-1.5">{r.totals.doubtsAnswered} ({r.totals.doubtsPending})</td><td className="px-2 py-1.5">{r.totals.mockInterviews}</td>
                    <td className="px-2 py-1.5">{r.totals.utilization ?? '—'}</td>
                    <td className="px-2 py-1.5">{r.submittedAt ? <Pill tone="green">Submitted</Pill> : <Pill>Not yet</Pill>}</td>
                    <td className="px-2 py-1.5"><Btn tone="light" onClick={() => setOpen(r)}>View</Btn></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <Empty>Loading…</Empty>}
        </Card>
      )}

      {open && (
        <Modal title={`EOD · ${open.trainerName || ''} ${fmtDate(open.date)}`} onClose={() => setOpen(null)} wide>
          <EodSheet eod={{ demos: [], revision: [], modulesDone: [], classes: [], ...open }} />
          <div className="mt-3 text-xs"><b>Other work:</b> <span className="whitespace-pre-wrap text-slate-700">{open.otherWork || '—'}</span></div>
        </Modal>
      )}
    </div>
  );
}
