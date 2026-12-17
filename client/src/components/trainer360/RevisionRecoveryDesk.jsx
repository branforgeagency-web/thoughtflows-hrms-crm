import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus, LifeBuoy, Target, CheckCircle2, ExternalLink } from 'lucide-react';
import {
  getRevisionSessions, createRevisionSession, updateRevisionSession, getRevisionSuggestions,
  getRecoveryPlans, createRecoveryPlan, updateRecoveryPlan, getMyRevision
} from '../../services/api';
import { Card, Btn, Pill, Stat, Empty, Tabs, Reload, Modal, useFlash, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';

// Revision & Interview Excellence + Recovery plans
//   Suggestions — weak students (assessment / mock < 60%) and missed topics from the Syllabus Map
//   Sessions    — CPC revision, missed-topic recovery class, Interview Excellence, expert sessions
//   Recovery    — per-student plan: weak topics, actions, review date, outcome

export const TYPES = {
  cpc_revision: { label: 'CPC / exam revision', tone: 'blue' },
  remedial: { label: 'Weak student remedial', tone: 'red' },
  exam_prep: { label: 'Special exam preparation', tone: 'violet' },
  repeat_batch: { label: 'Repeat class', tone: 'gray' },
  missed_topic: { label: 'Missed-topic recovery', tone: 'red' },
  interview_excellence: { label: 'Interview Excellence', tone: 'violet' },
  expert: { label: 'Expert session', tone: 'green' }
};
const PLAN_TONE = { active: 'blue', completed: 'green', escalated: 'red', closed: 'gray' };
const fmtClock = (min) => { const h = Math.floor(min / 60), m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };

export default function RevisionRecoveryDesk({ isLeader = false, myStudents = [] }) {
  const [tab, setTab] = useState('suggestions');
  const [scope, setScope] = useState('mine');
  const [sessions, setSessions] = useState([]);
  const [plans, setPlans] = useState([]);
  const [sugg, setSugg] = useState({ weak: [], missedTopics: [], revisionLearners: [] });
  const [loading, setLoading] = useState(false);
  const [newSession, setNewSession] = useState(null);
  const [newPlan, setNewPlan] = useState(null);
  const [openSession, setOpenSession] = useState(null);
  const [openPlan, setOpenPlan] = useState(null);
  const [flash, flashNode] = useFlash();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = isLeader && scope === 'all' ? { scope: 'all' } : {};
      const [s, r, g] = await Promise.all([getRevisionSessions(p), getRecoveryPlans(p), getRevisionSuggestions()]);
      setSessions(s || []); setPlans(r || []); setSugg(g || { weak: [], missedTopics: [], revisionLearners: [] });
    } catch (e) { flash(errOf(e), 'err'); }
    setLoading(false);
  }, [isLeader, scope, flash]);
  useEffect(() => { load(); }, [load]);

  const today = todayYmd();
  const upcoming = sessions.filter((s) => s.date >= today && s.status === 'scheduled');
  const past = sessions.filter((s) => !(s.date >= today && s.status === 'scheduled')).reverse();
  const activePlans = plans.filter((p) => p.status === 'active');

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Weak students" value={sugg.weak.length} tone="text-rose-600" hint="assessment or mock below 60%" />
        <Stat label="Missed topics" value={sugg.missedTopics.length} tone="text-amber-600" hint="topics with absent students" />
        <Stat label="Upcoming sessions" value={upcoming.length} />
        <Stat label="Active recovery plans" value={activePlans.length} tone="text-emerald-700" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: 'suggestions', label: 'Who needs help', count: sugg.weak.length + sugg.missedTopics.length },
          { id: 'sessions', label: 'Revision sessions', count: upcoming.length },
          { id: 'plans', label: 'Recovery plans', count: activePlans.length }
        ]} />
        <div className="flex flex-wrap gap-2">
          {isLeader && (
            <select className={`${inputCls} !w-40`} value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="mine">My sessions & plans</option><option value="all">All trainers</option>
            </select>
          )}
          <Reload onClick={load} loading={loading} />
          <Btn tone="teal" onClick={() => setNewSession({})}><Plus className="w-3.5 h-3.5" />Schedule session</Btn>
        </div>
      </div>

      {tab === 'suggestions' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Card title="Weak students" sub="From assessment average and mock interview score (below 60%)">
            {sugg.weak.length ? sugg.weak.map((w) => (
              <div key={w.studentId} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-sky-50 last:border-0">
                <div>
                  <div className="text-xs font-bold text-slate-800">{w.name} <span className="text-slate-400 font-semibold">· {w.batch}</span></div>
                  <div className="text-[11px] text-rose-600 font-semibold">{w.reason}</div>
                </div>
                <div className="flex gap-1.5">
                  {w.hasPlan ? <Pill tone="green">Plan active</Pill> : <Btn tone="light" onClick={() => setNewPlan({ studentId: w.studentId, name: w.name, reason: w.reason })}><LifeBuoy className="w-3.5 h-3.5" />Recovery plan</Btn>}
                  <Btn tone="light" onClick={() => setNewSession({ type: (w.mock !== null && w.mock < 60) ? 'interview_excellence' : 'cpc_revision', studentIds: [w.studentId], reasons: { [w.studentId]: w.reason } })}>Invite to session</Btn>
                </div>
              </div>
            )) : <Empty>No weak students right now. 🎉</Empty>}
          </Card>
          <Card title="Missed topics" sub="Students absent on the class dates of a module (Syllabus Map)">
            {sugg.missedTopics.length ? sugg.missedTopics.map((t) => (
              <div key={`${t.batch}|${t.topic}`} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-sky-50 last:border-0">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800">{t.topic}</div>
                  <div className="text-[11px] text-slate-500">{t.batch} · {t.students.map((s) => s.name).join(', ')}</div>
                </div>
                <Btn tone="light" onClick={() => setNewSession({ type: 'missed_topic', title: `Recovery class: ${t.topic}`, topic: t.topic, batch: t.batch, studentIds: t.students.map((s) => s.studentId), reasons: Object.fromEntries(t.students.map((s) => [s.studentId, `Missed ${t.topic}`])) })}>
                  <CalendarDays className="w-3.5 h-3.5" />Recovery class ({t.students.length})
                </Btn>
              </div>
            )) : <Empty>No missed topics.</Empty>}
            {sugg.revisionLearners.length > 0 && (
              <p className="text-[11px] text-amber-700 mt-3">{sugg.revisionLearners.length} topic score(s) below 60% — see the Syllabus Map → Revision learners.</p>
            )}
          </Card>
        </div>
      )}

      {tab === 'sessions' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Card title="Upcoming">{upcoming.length ? upcoming.map((s) => <SessionRow key={s._id} s={s} onOpen={() => setOpenSession(s)} />) : <Empty>Nothing scheduled.</Empty>}</Card>
          <Card title="Completed / past">{past.length ? past.slice(0, 40).map((s) => <SessionRow key={s._id} s={s} onOpen={() => setOpenSession(s)} />) : <Empty>No past sessions.</Empty>}</Card>
        </div>
      )}

      {tab === 'plans' && (
        <Card title="Recovery plans" right={<Btn tone="light" onClick={() => setNewPlan({})}><Plus className="w-3.5 h-3.5" />New plan</Btn>}>
          {plans.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="bg-sky-50 text-slate-600 text-left"><th className="px-3 py-2">Student</th><th className="px-3 py-2">Why</th><th className="px-3 py-2">Baseline → target</th><th className="px-3 py-2">Actions</th><th className="px-3 py-2">Review</th><th className="px-3 py-2">Status</th><th /></tr></thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p._id} className="border-t border-sky-50">
                      <td className="px-3 py-2"><div className="font-bold text-slate-800">{p.studentName}</div><div className="text-[10.5px] text-slate-400">{p.batch}{scope === 'all' ? ` · ${p.trainerName}` : ''}</div></td>
                      <td className="px-3 py-2 text-slate-600 max-w-[220px]">{p.reason || '—'}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{p.baselineAssessment ?? '—'}% / mock {p.baselineMock ?? '—'}% → <b>{p.targetScore}%</b></td>
                      <td className="px-3 py-2">{p.actions.filter((a) => a.done).length}/{p.actions.length}</td>
                      <td className={`px-3 py-2 ${p.reviewDate && p.reviewDate < today && p.status === 'active' ? 'text-rose-600 font-bold' : ''}`}>{fmtDate(p.reviewDate) || '—'}</td>
                      <td className="px-3 py-2"><Pill tone={PLAN_TONE[p.status]}>{p.status}</Pill>{p.outcomeScore !== null && p.outcomeScore !== undefined && <span className="ml-1 text-[10.5px] font-bold">{p.outcomeScore}%</span>}</td>
                      <td className="px-3 py-2"><Btn tone="light" onClick={() => setOpenPlan(p)}>Open</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No recovery plans yet. Start one from “Who needs help”.</Empty>}
        </Card>
      )}

      {newSession && (
        <SessionForm initial={newSession} students={myStudents} onClose={() => setNewSession(null)}
          onSave={async (d) => { try { await createRevisionSession(d); setNewSession(null); flash('Session scheduled · students notified'); setTab('sessions'); load(); } catch (e) { flash(errOf(e), 'err'); } }} />
      )}
      {newPlan && (
        <PlanForm initial={newPlan} students={myStudents} topics={sugg.missedTopics} onClose={() => setNewPlan(null)}
          onSave={async (d) => { try { await createRecoveryPlan(d); setNewPlan(null); flash('Recovery plan created · student notified'); setTab('plans'); load(); } catch (e) { flash(errOf(e), 'err'); } }} />
      )}
      {openSession && <SessionDetail s={openSession} onClose={() => setOpenSession(null)} onSaved={(s) => { setOpenSession(s); load(); flash('Saved'); }} onError={(e) => flash(errOf(e), 'err')} />}
      {openPlan && <PlanDetail p={openPlan} onClose={() => setOpenPlan(null)} onSaved={(p) => { setOpenPlan(p); load(); }} onError={(e) => flash(errOf(e), 'err')} />}
    </div>
  );
}

function SessionRow({ s, onOpen }) {
  const t = TYPES[s.type] || TYPES.cpc_revision;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 border-b border-sky-50 last:border-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5"><Pill tone={t.tone}>{t.label}</Pill>{s.status !== 'scheduled' && <Pill tone={s.status === 'completed' ? 'green' : 'gray'}>{s.status}</Pill>}</div>
        <div className="text-xs font-bold text-slate-800 mt-1">{s.title}</div>
        <div className="text-[11px] text-slate-500">{fmtDate(s.date)} · {fmtClock(s.startMin)} · {s.durationMin} min · {s.mode === 'classroom' ? (s.location || 'Classroom') : 'Online'} · {s.students.length} students{s.expertName ? ` · ${s.expertName}` : ''}</div>
      </div>
      <Btn tone="light" onClick={onOpen}>Open</Btn>
    </div>
  );
}

function StudentPicker({ students, value, onChange }) {
  const [q, setQ] = useState('');
  const keyOf = (s) => String(s.studentId || s._id);
  const list = students.filter((s) => !q || `${s.name} ${s.studentId} ${s.batchName || ''}`.toLowerCase().includes(q.toLowerCase()));
  const toggle = (k) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <div>
      <input className={`${inputCls} mb-2`} placeholder="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-48 overflow-y-auto border border-sky-100 rounded-xl divide-y divide-sky-50">
        {list.length ? list.map((s) => (
          <label key={keyOf(s)} className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-sky-50/50">
            <input type="checkbox" checked={value.includes(keyOf(s))} onChange={() => toggle(keyOf(s))} />
            <span className="font-semibold text-slate-800">{s.name}</span><span className="text-slate-400">{s.batchName || s.course}</span>
          </label>
        )) : <div className="p-3 text-xs text-slate-500">No students.</div>}
      </div>
    </div>
  );
}

function SessionForm({ initial, students, onClose, onSave }) {
  const [f, setF] = useState({ type: 'cpc_revision', title: '', topic: '', batch: '', date: todayYmd(), time: '11:00', durationMin: 60, mode: 'online', joinLink: '', location: '', expertName: '', notes: '', studentIds: [], reasons: {}, ...initial });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));
  const [saving, setSaving] = useState(false);
  // Students suggested from outside my list (e.g. leader view) stay selectable
  const pool = useMemo(() => {
    const keys = new Set(students.map((s) => String(s.studentId || s._id)));
    return [...students, ...(f.studentIds || []).filter((k) => !keys.has(k)).map((k) => ({ studentId: k, name: k }))];
  }, [students, f.studentIds]);
  return (
    <Modal title="Schedule a revision session" onClose={onClose} wide>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className={labelCls}>Type</label>
          <select className={inputCls} value={f.type} onChange={set('type')}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <div><label className={labelCls}>Title</label><input className={inputCls} value={f.title} onChange={set('title')} placeholder="e.g. CPC Chapter 10 — Respiratory revision" /></div>
        <div><label className={labelCls}>Topic / module</label><input className={inputCls} value={f.topic} onChange={set('topic')} placeholder={f.type === 'missed_topic' ? 'Must match the syllabus module' : 'Optional'} /></div>
        {f.type === 'expert' && <div><label className={labelCls}>Expert name</label><input className={inputCls} value={f.expertName} onChange={set('expertName')} /></div>}
        <div><label className={labelCls}>Date</label><input type="date" min={todayYmd()} className={inputCls} value={f.date} onChange={set('date')} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Start</label><input type="time" className={inputCls} value={f.time} onChange={set('time')} /></div>
          <div><label className={labelCls}>Minutes</label><input type="number" min={15} max={240} className={inputCls} value={f.durationMin} onChange={set('durationMin')} /></div>
        </div>
        <div><label className={labelCls}>Mode</label><select className={inputCls} value={f.mode} onChange={set('mode')}><option value="online">Online</option><option value="classroom">Classroom</option></select></div>
        {f.mode === 'online'
          ? <div><label className={labelCls}>Join link (optional)</label><input className={inputCls} value={f.joinLink} onChange={set('joinLink')} placeholder="Meeting link students will open" /></div>
          : <div><label className={labelCls}>Location</label><input className={inputCls} value={f.location} onChange={set('location')} placeholder="Branch / room" /></div>}
        <div className="sm:col-span-2"><label className={labelCls}>Students ({f.studentIds.length})</label><StudentPicker students={pool} value={f.studentIds} onChange={(v) => setF((x) => ({ ...x, studentIds: v }))} /></div>
        <div className="sm:col-span-2"><label className={labelCls}>Notes</label><textarea className={inputCls} rows={2} value={f.notes} onChange={set('notes')} /></div>
      </div>
      <div className="flex justify-end mt-4">
        <Btn tone="teal" disabled={saving || !f.title.trim()} onClick={async () => { setSaving(true); const [h, m] = String(f.time).split(':').map(Number); await onSave({ ...f, startMin: h * 60 + m }); setSaving(false); }}>Schedule & notify students</Btn>
      </div>
    </Modal>
  );
}

function SessionDetail({ s, onClose, onSaved, onError }) {
  const [att, setAtt] = useState(Object.fromEntries(s.students.map((x) => [x.studentId, x.attendance || ''])));
  const [notes, setNotes] = useState(s.notes || '');
  const save = async (extra = {}) => { try { onSaved(await updateRevisionSession(s._id, { attendance: att, notes, ...extra })); } catch (e) { onError(e); } };
  const t = TYPES[s.type] || TYPES.cpc_revision;
  return (
    <Modal title={s.title} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2 text-xs mb-3">
        <Pill tone={t.tone}>{t.label}</Pill><Pill>{s.status}</Pill>
        <span className="text-slate-600">{fmtDate(s.date)} · {fmtClock(s.startMin)} · {s.durationMin} min · {s.trainerName}</span>
        {s.joinLink && <a href={s.joinLink} target="_blank" rel="noreferrer" className="text-sky-700 font-bold inline-flex items-center gap-1">Join link <ExternalLink className="w-3 h-3" /></a>}
      </div>
      <div className="border border-sky-100 rounded-xl divide-y divide-sky-50 max-h-72 overflow-y-auto">
        {s.students.map((x) => (
          <div key={x.studentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
            <div><b className="text-slate-800">{x.name}</b> <span className="text-slate-400">{x.batch}</span>{x.reason && <div className="text-[10.5px] text-slate-500">{x.reason}</div>}</div>
            <div className="flex gap-1">
              {['present', 'absent'].map((v) => (
                <button key={v} type="button" onClick={() => setAtt((a) => ({ ...a, [x.studentId]: a[x.studentId] === v ? '' : v }))}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${att[x.studentId] === v ? (v === 'present' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-rose-600 text-white border-rose-600') : 'bg-white text-slate-600 border-slate-200'}`}>{v === 'present' ? 'Present' : 'Absent'}</button>
              ))}
            </div>
          </div>
        ))}
        {!s.students.length && <div className="p-3 text-xs text-slate-500">No students invited.</div>}
      </div>
      {s.type === 'missed_topic' && s.topic && <p className="text-[11px] text-emerald-700 mt-2">Students marked Present here get “{s.topic}” marked covered on the Syllabus Map.</p>}
      <label className={`${labelCls} mt-3`}>Notes</label>
      <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="flex flex-wrap justify-end gap-2 mt-4">
        {s.status === 'scheduled' && <Btn tone="danger" onClick={() => { if (window.confirm('Cancel this session? Students will be told.')) save({ status: 'cancelled' }); }}>Cancel session</Btn>}
        <Btn tone="light" onClick={() => save()}>Save attendance</Btn>
        {s.status !== 'completed' && <Btn tone="teal" onClick={() => save({ status: 'completed' })}><CheckCircle2 className="w-3.5 h-3.5" />Mark completed</Btn>}
      </div>
    </Modal>
  );
}

function PlanForm({ initial, students, onClose, onSave }) {
  const [studentId, setStudentId] = useState(initial.studentId || '');
  const [reason, setReason] = useState(initial.reason || '');
  const [targetScore, setTarget] = useState(70);
  const [reviewDate, setReview] = useState(new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10));
  const [topics, setTopics] = useState('');
  const [actions, setActions] = useState('Re-teach weak topics in a 1:1 / small group\nAssign Level 1 class practice test on the weak topics\nRetake the assessment\nMock interview after the retest');
  return (
    <Modal title={`Recovery plan${initial.name ? ` · ${initial.name}` : ''}`} onClose={onClose}>
      <div className="space-y-3">
        {!initial.studentId && (
          <div><label className={labelCls}>Student</label>
            <select className={inputCls} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">Select</option>
              {students.map((s) => <option key={s.studentId || s._id} value={s.studentId || s._id}>{s.name} · {s.batchName || s.course}</option>)}
            </select></div>
        )}
        <div><label className={labelCls}>Why</label><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={labelCls}>Target score %</label><input type="number" min={60} max={100} className={inputCls} value={targetScore} onChange={(e) => setTarget(e.target.value)} /></div>
          <div><label className={labelCls}>Review date</label><input type="date" className={inputCls} value={reviewDate} onChange={(e) => setReview(e.target.value)} /></div>
        </div>
        <div><label className={labelCls}>Weak topics (comma separated)</label><input className={inputCls} value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="e.g. Modifiers, E/M levels" /></div>
        <div><label className={labelCls}>Actions (one per line)</label><textarea className={inputCls} rows={4} value={actions} onChange={(e) => setActions(e.target.value)} /></div>
        <div className="flex justify-end"><Btn tone="teal" disabled={!studentId} onClick={() => onSave({ studentId, reason, targetScore, reviewDate, weakTopics: topics.split(',').map((x) => x.trim()).filter(Boolean), actions: actions.split('\n').map((x) => x.trim()).filter(Boolean) })}><Target className="w-3.5 h-3.5" />Create plan</Btn></div>
      </div>
    </Modal>
  );
}

function PlanDetail({ p, onClose, onSaved, onError }) {
  const [add, setAdd] = useState('');
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState('');
  const call = async (data) => { try { onSaved(await updateRecoveryPlan(p._id, data)); } catch (e) { onError(e); } };
  return (
    <Modal title={`Recovery plan · ${p.studentName}`} onClose={onClose} wide>
      <div className="flex flex-wrap gap-2 text-xs mb-3">
        <Pill tone={PLAN_TONE[p.status]}>{p.status}</Pill>
        <span className="text-slate-600">{p.batch} · baseline {p.baselineAssessment ?? '—'}% (mock {p.baselineMock ?? '—'}%) → target {p.targetScore}% · review {fmtDate(p.reviewDate) || '—'}</span>
      </div>
      {p.reason && <p className="text-xs text-slate-700 mb-2">{p.reason}</p>}
      {p.weakTopics?.length > 0 && <div className="flex flex-wrap gap-1 mb-3">{p.weakTopics.map((t) => <Pill key={t} tone="amber">{t}</Pill>)}</div>}
      <div className="space-y-1.5">
        {p.actions.map((a, i) => (
          <label key={i} className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={a.done} disabled={p.status !== 'active'} onChange={() => call({ toggleAction: i })} />
            <span className={a.done ? 'line-through text-slate-400' : 'text-slate-800'}>{a.text}</span>
          </label>
        ))}
      </div>
      {p.status === 'active' && (
        <>
          <div className="flex gap-2 mt-3"><input className={inputCls} value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Add an action" /><Btn tone="light" disabled={!add.trim()} onClick={() => { call({ addAction: add }); setAdd(''); }}>Add</Btn></div>
          <div className="flex gap-2 mt-2"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Progress note" /><Btn tone="light" disabled={!note.trim()} onClick={() => { call({ logNote: note }); setNote(''); }}>Log</Btn></div>
          <div className="flex flex-wrap items-end gap-2 mt-4 p-3 rounded-xl bg-sky-50/60 border border-sky-100">
            <div><label className={labelCls}>Outcome score %</label><input type="number" min={0} max={100} className={`${inputCls} !w-28`} value={outcome} onChange={(e) => setOutcome(e.target.value)} /></div>
            <Btn tone="teal" onClick={() => call({ status: 'completed', outcomeScore: outcome, outcomeNote: note })}>Complete plan</Btn>
            <Btn tone="danger" onClick={() => call({ status: 'escalated', outcomeNote: note || 'No improvement' })}>Escalate to Head</Btn>
            <Btn tone="light" onClick={() => call({ status: 'closed', outcomeNote: note })}>Close</Btn>
          </div>
        </>
      )}
      {p.status !== 'active' && <Btn tone="light" className="mt-3" onClick={() => call({ status: 'active' })}>Reopen</Btn>}
      <div className="mt-4">
        <div className={labelCls}>History</div>
        <div className="max-h-36 overflow-y-auto text-[11px] text-slate-600 space-y-0.5">
          {[...(p.log || [])].reverse().map((l, i) => <div key={i}>{new Date(l.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · <b>{l.by}</b>: {l.text}</div>)}
        </div>
      </div>
    </Modal>
  );
}

// Student Portal: my revision sessions and recovery plan
export function MyRevision() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { getMyRevision().then(setD).catch((e) => setErr(errOf(e))); }, []);
  if (err) return <Empty>{err}</Empty>;
  if (!d) return <Empty>Loading…</Empty>;
  const today = todayYmd();
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-[#0d9488]">Monthly CPC Revision</div>
          <div className="text-xs font-extrabold text-slate-900 mt-1">Monthly Exam Prep Programme</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Online &amp; offline subject-wise revision</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-indigo-700">Alternate Months</div>
          <div className="text-xs font-extrabold text-slate-900 mt-1">Interview Excellence Programme</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Communication, confidence &amp; technical prep</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-amber-700">Personalised Recommendations</div>
          <div className="text-xs font-extrabold text-slate-900 mt-1">{d.plans.length ? `${d.plans.length} active recovery plan(s)` : 'On track · No weak-topic backlog'}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Eligibility &amp; validity per course policy</div>
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <Card title="My revision & recovery sessions" sub="Sessions your trainer invited you to">
        {d.sessions.length ? d.sessions.map((s) => {
          const t = TYPES[s.type] || TYPES.cpc_revision;
          return (
            <div key={s.id} className="py-2.5 border-b border-sky-50 last:border-0">
              <div className="flex flex-wrap items-center gap-1.5"><Pill tone={t.tone}>{s.typeLabel}</Pill>{s.status !== 'scheduled' && <Pill>{s.status}</Pill>}{s.attendance && <Pill tone={s.attendance === 'present' ? 'green' : 'red'}>{s.attendance}</Pill>}</div>
              <div className="text-xs font-bold text-slate-800 mt-1">{s.title}</div>
              <div className="text-[11px] text-slate-500">{fmtDate(s.date)} · {s.time} · {s.durationMin} min · {s.trainerName} · {s.mode === 'classroom' ? (s.location || 'Classroom') : 'Online'}{s.reason ? ` · ${s.reason}` : ''}</div>
              {s.joinLink && s.date >= today && <a href={s.joinLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 mt-1">Join <ExternalLink className="w-3 h-3" /></a>}
            </div>
          );
        }) : <Empty>No sessions yet.</Empty>}
      </Card>
      <Card title="My recovery plan" sub="Steps your trainer set to bring your scores up">
        {d.plans.length ? d.plans.map((p) => (
          <div key={p.id} className="py-2.5 border-b border-sky-50 last:border-0">
            <div className="flex flex-wrap items-center gap-2"><Pill tone={PLAN_TONE[p.status]}>{p.status}</Pill><span className="text-[11px] text-slate-500">Target {p.targetScore}%{p.reviewDate ? ` by ${fmtDate(p.reviewDate)}` : ''} · {p.trainerName}</span></div>
            {p.weakTopics?.length > 0 && <div className="flex flex-wrap gap-1 mt-1.5">{p.weakTopics.map((t) => <Pill key={t} tone="amber">{t}</Pill>)}</div>}
            <ul className="mt-2 space-y-1">{p.actions.map((a, i) => <li key={i} className={`text-xs ${a.done ? 'line-through text-slate-400' : 'text-slate-700'}`}>{a.done ? '✓' : '○'} {a.text}</li>)}</ul>
          </div>
        )) : <Empty>No recovery plan — keep it up!</Empty>}
      </Card>
      </div>
    </div>
  );
}
