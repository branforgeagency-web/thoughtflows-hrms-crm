import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Info, PlayCircle, Square, Users } from 'lucide-react';
import {
  getMyTopicClasses, getTopicClass, startTopicClass, endTopicClass, markTopicAttendanceDone,
  getTrainerClassJoin, recordTrainerAttendance, onDataUpdate
} from '../../services/api';
import LiveClassroom from '../LiveClassroom';
import ClassRecordButton from '../ClassRecordButton';
import { Card, Pill, Empty, Reload, useFlash, errOf, fmtDate } from './ui';

// Topic Classes — combined classes a trainer teaches for several batches at once
// (created by leaders in Topic Allocation). Start → teach → End → save attendance
// for every batch (it also ticks the syllabus module for each batch).

const STATUS_TONE = { planned: 'blue', live: 'red', completed: 'green', cancelled: 'gray' };
const PRESENT_MIN = 105; // same online rule as regular classes

function AttendanceReview({ detail, session, onSaved, flash }) {
  const joins = Object.fromEntries((session?.joins || []).map((j) => [j.studentId, j]));
  const own = Object.fromEntries((session?.selfMarks || []).map((m) => [m.studentId, m])); // entered by the student
  const auto = (sid) => {
    if (own[sid]?.direct) return own[sid].status;
    const j = joins[sid];
    if (!j || !own[sid]) return 'Absent';
    const dur = j.durationMinutes || (j.joinedAt ? Math.round((new Date(j.lastJoinAt || session.endedAt || Date.now()) - new Date(j.joinedAt)) / 60000) : 0);
    return dur >= PRESENT_MIN ? 'Present' : 'Late';
  };
  const [marks, setMarks] = useState(() => Object.fromEntries(detail.batches.flatMap((b) => b.students.map((s) => [s.studentId, auto(s.studentId)]))));
  const [saving, setSaving] = useState('');
  const p = detail.plan;

  const save = async (b) => {
    setSaving(b.batch);
    try {
      const records = Object.fromEntries(b.students.map((s) => [s.studentId, marks[s.studentId] || 'Absent']));
      await recordTrainerAttendance({ trainerId: p.trainerId, trainerName: p.trainerName, batch: b.batch, date: p.date, topic: p.topic, records, isOnline: true, sessionId: p.sessionId });
      await markTopicAttendanceDone(p.id, b.batch);
      flash(`✓ ${b.batch}: attendance saved and "${p.topic}" ticked in the syllabus`);
      onSaved();
    } catch (e) { flash(errOf(e), 'err'); } finally { setSaving(''); }
  };

  return (
    <div className="space-y-3">
      {detail.batches.map((b) => {
        const present = b.students.filter((s) => marks[s.studentId] === 'Present').length;
        return (
          <div key={b.batch} className="rounded-xl border border-sky-100 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-sky-50">
              <div className="text-xs font-extrabold text-slate-900">{b.batch} <span className="font-semibold text-slate-500">· {b.branch || '—'} · {present}/{b.students.length} present</span></div>
              {b.attendanceSaved ? <Pill tone="green"><CheckCircle2 className="w-3 h-3" />Saved</Pill> : (
                <button type="button" disabled={saving === b.batch || !b.students.length} onClick={() => save(b)} className="px-3 py-1.5 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer">{saving === b.batch ? 'Saving…' : 'Save attendance'}</button>
              )}
            </div>
            {b.students.length ? (
              <table className="w-full"><tbody>
                {b.students.map((s) => {
                  const j = joins[s.studentId];
                  return (
                    <tr key={s.studentId} className="border-t border-sky-50 text-xs">
                      <td className="px-3 py-1.5 font-semibold text-slate-800">{s.name}</td>
                      <td className="px-3 py-1.5 text-slate-500">{j ? `${j.durationMinutes || 0} min in class` : 'Did not join'} · {own[s.studentId] ? 'marked attendance' : <b className="text-rose-700">did not mark</b>}</td>
                      <td className="px-3 py-1.5 text-right">
                        <select disabled={b.attendanceSaved} value={marks[s.studentId]} onChange={(e) => setMarks((m) => ({ ...m, [s.studentId]: e.target.value }))} className="px-2 py-1 rounded-lg border border-slate-200 text-xs font-bold bg-white">
                          {(auto(s.studentId) === 'Present' || (j?.durationMinutes || 0) >= PRESENT_MIN) && <option>Present</option>}<option>Late</option><option>Absent</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody></table>
            ) : <div className="px-3 py-2 text-[11px] text-slate-500">No students in this batch.</div>}
          </div>
        );
      })}
      <div className="text-[10.5px] text-slate-500">Present needs at least 1 h 45 min in class (same rule as regular online classes). Saving also ticks "{p.topic}" in each batch's syllabus.</div>
    </div>
  );
}

export default function TopicClassesPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState('');
  const [flash, flashNode] = useFlash();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getMyTopicClasses()); } catch (e) { setError(errOf(e)); } finally { setLoading(false); }
  }, []);
  const loadDetail = useCallback(async (id) => {
    if (!id) { setDetail(null); return; }
    try { setDetail(await getTopicClass(id)); } catch (e) { flash(errOf(e), 'err'); }
  }, [flash]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadDetail(openId); }, [openId, loadDetail]);
  useEffect(() => onDataUpdate((e) => { if (e === 'topic_class') { load(); if (openId) loadDetail(openId); } }), [load, loadDetail, openId]);
  // While live, refresh joins every 20 s
  useEffect(() => {
    if (detail?.plan?.status !== 'live') return undefined;
    const t = setInterval(() => loadDetail(detail.plan.id), 20000);
    return () => clearInterval(t);
  }, [detail?.plan?.status, detail?.plan?.id, loadDetail]);

  const start = async (p) => {
    setBusy(p.id);
    try { await startTopicClass(p.id); setOpenId(p.id); await load(); await loadDetail(p.id); flash('✓ Class is live — students of every batch can join from Live Classes'); } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(''); }
  };
  const end = async () => {
    if (!window.confirm('End the combined class for everyone? Then save attendance for each batch.')) return;
    setBusy(detail.plan.id);
    try { await endTopicClass(detail.plan.id); await load(); await loadDetail(detail.plan.id); } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(''); }
  };

  const today = data?.today;
  const open = detail?.plan;

  return (
    <div className="space-y-4">
      {flashNode}
      <Card title="Topic Classes" sub="Combined classes you teach for several batches at once — start, teach, end and save attendance for each batch" right={<Reload onClick={load} loading={loading} />}>
        {error && <div className="text-xs font-semibold text-rose-700 mb-2">{error}</div>}
        {data && (data.mine.length ? (
          <div className="space-y-2">
            {data.mine.map((p) => (
              <div key={p.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${openId === p.id ? 'border-[#00897b] bg-teal-50/40' : 'border-sky-100'}`}>
                <div>
                  <div className="flex items-center gap-2 flex-wrap"><Pill tone={STATUS_TONE[p.status]}>{p.status === 'live' ? 'LIVE' : p.status}</Pill><span className="text-sm font-extrabold text-slate-900">{p.topic}</span></div>
                  <div className="text-[11px] text-slate-600 mt-1"><CalendarClock className="w-3 h-3 inline mr-1" />{p.date === today ? 'Today' : fmtDate(p.date)} · {p.time} · {p.language} · <Users className="w-3 h-3 inline mx-0.5" />{p.students} students</div>
                  <div className="text-[11px] text-slate-500">{p.batches.map((b) => `${b.batch} (${b.branch || '—'})`).join(' · ')}</div>
                </div>
                <div className="flex gap-2">
                  {p.status === 'planned' && p.date === today && (
                    <button type="button" disabled={busy === p.id} onClick={() => start(p)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"><PlayCircle className="w-4 h-4" />{busy === p.id ? 'Starting…' : 'Start class'}</button>
                  )}
                  {(p.status === 'live' || p.status === 'completed') && (
                    <button type="button" onClick={() => setOpenId(openId === p.id ? '' : p.id)} className="px-3 py-1.5 rounded-xl border border-sky-200 text-sky-800 bg-white hover:bg-sky-50 text-xs font-bold cursor-pointer">
                      {openId === p.id ? 'Close' : p.status === 'live' ? 'Open classroom' : p.batches.every((b) => b.attendanceSaved) ? 'View attendance' : 'Save attendance'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>No topic classes assigned to you in the next 7 days.</Empty>)}
      </Card>

      {open && open.status === 'live' && detail.session && (
        <Card title={`${open.topic} — live`} sub={`${detail.session.joins?.length || 0} students joined · ${open.batches.length} batches`}
          right={<div className="flex items-center gap-2"><ClassRecordButton sessionId={detail.session.sessionId} dark={false} onMessage={(m) => flash(m, m.startsWith('⚠') ? 'err' : 'ok')} /><button type="button" disabled={busy === open.id} onClick={end} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"><Square className="w-3.5 h-3.5" />End class</button></div>}>
          <div style={{ height: 620 }}>
            <LiveClassroom key={detail.session.sessionId} getJoinDetails={() => getTrainerClassJoin(detail.session.sessionId)} isHost startCamera={false} height="100%"
              onLeft={() => flash('You left the classroom. The class is still live — rejoin anytime, or click End class when you are done.')} />
          </div>
        </Card>
      )}

      {open && open.status === 'completed' && (
        <Card title={`Attendance — ${open.topic}`} sub={`${fmtDate(open.date)} · ${open.time} · save it for each batch`}>
          <AttendanceReview key={open.id} detail={detail} session={detail.session} onSaved={() => { load(); loadDetail(open.id); }} flash={flash} />
        </Card>
      )}

      {data && data.myBatchesCombined.length > 0 && (
        <Card title="Your batches in someone else's topic class" sub="On these days you don't start these batches — students join the combined class">
          <div className="space-y-1.5">
            {data.myBatchesCombined.map((p) => (
              <div key={p.id} className="flex items-start gap-2 text-xs text-slate-700 rounded-lg bg-sky-50/60 border border-sky-100 px-3 py-2">
                <Info className="w-4 h-4 text-sky-700 mt-0.5 shrink-0" />
                <span><b>{p.date === today ? 'Today' : fmtDate(p.date)} {p.time}</b> · "{p.topic}" taught by <b>{p.trainerName}</b> for {p.batches.map((b) => b.batch).join(', ')} <Pill tone={STATUS_TONE[p.status]} className="ml-1">{p.status}</Pill></span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
