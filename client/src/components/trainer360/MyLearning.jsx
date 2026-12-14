import React, { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Award, Target, ShieldCheck, Plus, Trash2 } from 'lucide-react';
import { getTrainerLearning, trainerLearningCall, getTrainerLearningTeam } from '../../services/api';
import { Card, Btn, Pill, Stat, Empty, Tabs, Reload, useFlash, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';

// My Learning — induction checklist, internal assessments, professional
// certifications (CPC, CIC, CRC…) and a development plan.
//   Trainer: ticks induction, adds certifications & goals.
//   Head / Manager / TL: verifies induction, records internal assessments,
//   reviews goals; "Team" view shows every trainer.

const CERT_STATUS = { planned: ['Planned', 'gray'], preparing: ['Preparing', 'blue'], exam_booked: ['Exam booked', 'violet'], certified: ['Certified', 'green'], expired: ['Expired', 'red'] };
const GOAL_STATUS = { open: ['Open', 'gray'], in_progress: ['In progress', 'blue'], achieved: ['Achieved', 'green'], dropped: ['Dropped', 'red'] };
const CERTS = ['CPC', 'CIC', 'COC', 'CRC', 'CPB', 'CPMA', 'CCS', 'CCA', 'CIRCC', 'CEMC', 'CANPC'];

export function LearningDetail({ trainerId = '', viewerIsLeader = false, ownView = true }) {
  const [doc, setDoc] = useState(null);
  const [cert, setCert] = useState({ name: 'CPC', status: 'planned', certNo: '', issuedOn: '', expiresOn: '' });
  const [goal, setGoal] = useState({ goal: '', targetDate: '' });
  const [asm, setAsm] = useState({ name: '', subject: '', score: '', maxScore: 100, date: todayYmd(), remarks: '' });
  const [newItem, setNewItem] = useState('');
  const [flash, flashNode] = useFlash();
  const lead = viewerIsLeader && !ownView;

  const load = useCallback(() => { getTrainerLearning(trainerId ? { trainerId } : {}).then(setDoc).catch((e) => flash(errOf(e), 'err')); }, [trainerId, flash]);
  useEffect(() => { load(); }, [load]);
  const call = async (method, path, data, ok) => { try { setDoc(await trainerLearningCall(method, path, data, trainerId)); if (ok) flash(ok); } catch (e) { flash(errOf(e), 'err'); } };

  if (!doc) return <Empty>Loading…</Empty>;
  const ind = doc.induction || [];
  const indPct = ind.length ? Math.round((ind.filter((i) => i.done).length / ind.length) * 100) : 0;
  const avg = doc.assessments?.length ? Math.round(doc.assessments.reduce((s, a) => s + (a.score / (a.maxScore || 100)) * 100, 0) / doc.assessments.length) : null;
  const today = todayYmd();
  const certified = (doc.certifications || []).filter((c) => c.status === 'certified' && (!c.expiresOn || c.expiresOn >= today));

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Induction" value={`${indPct}%`} hint={`${ind.filter((i) => i.verifiedBy).length}/${ind.length} verified`} />
        <Stat label="Internal assessments" value={avg === null ? '—' : `${avg}%`} tone="text-emerald-700" hint={`${doc.assessments?.length || 0} taken`} />
        <Stat label="Certified" value={certified.length} tone="text-violet-700" hint={certified.map((c) => c.name).join(', ') || 'none yet'} />
        <Stat label="Open goals" value={(doc.devPlan || []).filter((g) => ['open', 'in_progress'].includes(g.status)).length} tone="text-amber-600" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card title={<span className="flex items-center gap-1.5"><GraduationCap className="w-4 h-4 text-sky-700" />Trainer induction</span>} sub={lead ? 'Verify each item once the trainer has shown it' : 'Tick each item when done — your Head / Manager / TL verifies it'}>
          <div className="h-2 rounded-full bg-sky-100 overflow-hidden mb-3"><div className="h-full bg-[#00897b]" style={{ width: `${indPct}%` }} /></div>
          {ind.map((i) => (
            <div key={i._id} className="flex items-center justify-between gap-2 py-1.5 border-b border-sky-50 last:border-0">
              <label className="flex items-center gap-2 text-xs cursor-pointer min-w-0">
                <input type="checkbox" checked={i.done} onChange={() => call('put', `/induction/${i._id}`, { done: !i.done })} />
                <span className={i.done ? 'text-slate-500' : 'text-slate-800 font-semibold'}>{i.item}</span>
              </label>
              {i.verifiedBy ? <Pill tone="green"><ShieldCheck className="w-3 h-3" />{i.verifiedBy}</Pill>
                : lead ? <Btn tone="light" onClick={() => call('put', `/induction/${i._id}`, { verify: true }, 'Verified')}>Verify</Btn>
                  : i.done ? <Pill tone="amber">Awaiting check</Pill> : null}
            </div>
          ))}
          {lead && (
            <div className="flex gap-2 mt-3"><input className={inputCls} value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="Add induction item" /><Btn tone="light" disabled={!newItem.trim()} onClick={() => { call('post', '/induction', { item: newItem }); setNewItem(''); }}>Add</Btn></div>
          )}
        </Card>

        <Card title="Internal assessments" sub={lead ? 'Record subject tests, teaching observations, guideline quizzes' : 'Recorded by your Head / Manager / TL'}>
          {doc.assessments?.length ? (
            <table className="w-full text-xs mb-3">
              <thead><tr className="text-left text-slate-500 bg-sky-50"><th className="px-2 py-1.5">Assessment</th><th className="px-2 py-1.5">Subject</th><th className="px-2 py-1.5">Score</th><th className="px-2 py-1.5">Date</th>{lead && <th />}</tr></thead>
              <tbody>{[...doc.assessments].reverse().map((a) => {
                const pct = Math.round((a.score / (a.maxScore || 100)) * 100);
                return (
                  <tr key={a._id} className="border-t border-sky-50" title={a.remarks || ''}>
                    <td className="px-2 py-1.5 font-bold">{a.name}<div className="text-[10px] text-slate-400 font-normal">{a.by}{a.remarks ? ` · ${a.remarks}` : ''}</div></td>
                    <td className="px-2 py-1.5">{a.subject || '—'}</td>
                    <td className="px-2 py-1.5"><Pill tone={pct >= 80 ? 'green' : pct >= 60 ? 'amber' : 'red'}>{a.score}/{a.maxScore} · {pct}%</Pill></td>
                    <td className="px-2 py-1.5">{fmtDate(a.date)}</td>
                    {lead && <td><button type="button" className="text-slate-400 hover:text-rose-600 cursor-pointer" onClick={() => { if (window.confirm('Delete this assessment?')) call('delete', `/assessments/${a._id}`); }}><Trash2 className="w-3.5 h-3.5" /></button></td>}
                  </tr>
                );
              })}</tbody>
            </table>
          ) : <Empty>No internal assessments yet.</Empty>}
          {lead && (
            <div className="grid grid-cols-2 gap-2 mt-3 p-3 rounded-xl bg-sky-50/60 border border-sky-100">
              <input className={inputCls} placeholder="Assessment name" value={asm.name} onChange={(e) => setAsm({ ...asm, name: e.target.value })} />
              <input className={inputCls} placeholder="Subject (e.g. CPT Surgery)" value={asm.subject} onChange={(e) => setAsm({ ...asm, subject: e.target.value })} />
              <div className="flex gap-1"><input type="number" className={inputCls} placeholder="Score" value={asm.score} onChange={(e) => setAsm({ ...asm, score: e.target.value })} /><input type="number" className={inputCls} placeholder="Out of" value={asm.maxScore} onChange={(e) => setAsm({ ...asm, maxScore: e.target.value })} /></div>
              <input type="date" className={inputCls} value={asm.date} onChange={(e) => setAsm({ ...asm, date: e.target.value })} />
              <input className={`${inputCls} col-span-2`} placeholder="Remarks" value={asm.remarks} onChange={(e) => setAsm({ ...asm, remarks: e.target.value })} />
              <Btn tone="teal" className="col-span-2" disabled={!asm.name.trim() || asm.score === ''} onClick={() => { call('post', '/assessments', asm, 'Recorded'); setAsm({ ...asm, name: '', score: '', remarks: '' }); }}><Plus className="w-3.5 h-3.5" />Record assessment</Btn>
            </div>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-1.5"><Award className="w-4 h-4 text-violet-700" />Professional certifications</span>}>
          {(doc.certifications || []).length ? doc.certifications.map((c) => {
            const expSoon = c.expiresOn && c.expiresOn >= today && c.expiresOn <= new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
            const expired = c.expiresOn && c.expiresOn < today;
            return (
              <div key={c._id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-sky-50 last:border-0">
                <div className="text-xs"><b className="text-slate-800">{c.name}</b>{c.certNo && <span className="text-slate-400"> · #{c.certNo}</span>}
                  <div className="text-[10.5px] text-slate-500">{c.issuedOn ? `Issued ${fmtDate(c.issuedOn)}` : ''}{c.expiresOn ? ` · expires ${fmtDate(c.expiresOn)}` : ''}{expSoon && <span className="text-amber-700 font-bold"> · renew soon</span>}{expired && <span className="text-rose-600 font-bold"> · expired</span>}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <select className={`${inputCls} !w-32 !py-1`} value={c.status} onChange={(e) => call('put', `/certifications/${c._id}`, { status: e.target.value })}>
                    {Object.entries(CERT_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <button type="button" className="text-slate-400 hover:text-rose-600 cursor-pointer" onClick={() => { if (window.confirm(`Remove ${c.name}?`)) call('delete', `/certifications/${c._id}`); }}><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            );
          }) : <Empty>No certifications added.</Empty>}
          <div className="grid grid-cols-2 gap-2 mt-3 p-3 rounded-xl bg-sky-50/60 border border-sky-100">
            <div><label className={labelCls}>Certification</label><select className={inputCls} value={cert.name} onChange={(e) => setCert({ ...cert, name: e.target.value })}>{CERTS.map((c) => <option key={c}>{c}</option>)}</select></div>
            <div><label className={labelCls}>Status</label><select className={inputCls} value={cert.status} onChange={(e) => setCert({ ...cert, status: e.target.value })}>{Object.entries(CERT_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label className={labelCls}>Certificate no.</label><input className={inputCls} value={cert.certNo} onChange={(e) => setCert({ ...cert, certNo: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-1"><div><label className={labelCls}>Issued</label><input type="date" className={inputCls} value={cert.issuedOn} onChange={(e) => setCert({ ...cert, issuedOn: e.target.value })} /></div><div><label className={labelCls}>Expires</label><input type="date" className={inputCls} value={cert.expiresOn} onChange={(e) => setCert({ ...cert, expiresOn: e.target.value })} /></div></div>
            <Btn tone="teal" className="col-span-2" onClick={() => { call('post', '/certifications', cert, 'Added'); setCert({ name: 'CPC', status: 'planned', certNo: '', issuedOn: '', expiresOn: '' }); }}><Plus className="w-3.5 h-3.5" />Add certification</Btn>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-1.5"><Target className="w-4 h-4 text-amber-600" />Development plan</span>} sub="Goals for the next months — your Head / Manager adds review notes">
          {(doc.devPlan || []).length ? doc.devPlan.map((g) => (
            <div key={g._id} className="py-2 border-b border-sky-50 last:border-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">{g.goal}{g.targetDate && <span className="text-slate-400 font-semibold"> · by {fmtDate(g.targetDate)}</span>}</div>
                <div className="flex items-center gap-1.5">
                  <select className={`${inputCls} !w-32 !py-1`} value={g.status} onChange={(e) => call('put', `/goals/${g._id}`, { status: e.target.value })}>
                    {Object.entries(GOAL_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <button type="button" className="text-slate-400 hover:text-rose-600 cursor-pointer" onClick={() => { if (window.confirm('Remove this goal?')) call('delete', `/goals/${g._id}`); }}><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
              {g.leaderNote && <div className="text-[11px] text-sky-800 mt-1">Review: {g.leaderNote}</div>}
              {lead && <input className={`${inputCls} mt-1.5`} placeholder="Review note (press Enter)" defaultValue={g.leaderNote} onKeyDown={(e) => { if (e.key === 'Enter') call('put', `/goals/${g._id}`, { leaderNote: e.currentTarget.value }, 'Note saved'); }} />}
            </div>
          )) : <Empty>No goals yet.</Empty>}
          <div className="flex flex-wrap gap-2 mt-3">
            <input className={`${inputCls} flex-1 min-w-[180px]`} placeholder="e.g. Clear CIC exam · Build E/M PPT set" value={goal.goal} onChange={(e) => setGoal({ ...goal, goal: e.target.value })} />
            <input type="date" className={`${inputCls} !w-36`} value={goal.targetDate} onChange={(e) => setGoal({ ...goal, targetDate: e.target.value })} />
            <Btn tone="teal" disabled={!goal.goal.trim()} onClick={() => { call('post', '/goals', goal, 'Goal added'); setGoal({ goal: '', targetDate: '' }); }}><Plus className="w-3.5 h-3.5" />Add</Btn>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function MyLearning({ isLeader = false }) {
  const [tab, setTab] = useState(isLeader ? 'team' : 'mine');
  const [team, setTeam] = useState([]);
  const [pick, setPick] = useState(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const loadTeam = useCallback(async () => { setLoading(true); try { setTeam(await getTrainerLearningTeam()); } catch (_) { /* shown empty */ } setLoading(false); }, []);
  useEffect(() => { if (tab === 'team') loadTeam(); }, [tab, loadTeam]);

  return (
    <div className="space-y-4">
      {isLeader && <Tabs value={tab} onChange={(t) => { setTab(t); setPick(null); }} tabs={[{ id: 'team', label: 'Team learning' }, { id: 'mine', label: 'My learning' }]} />}
      {tab === 'mine' && <LearningDetail viewerIsLeader={isLeader} ownView />}
      {tab === 'team' && !pick && (
        <Card title="Trainer learning & development" right={<div className="flex gap-2"><input className={`${inputCls} !w-44`} placeholder="Search trainer" value={q} onChange={(e) => setQ(e.target.value)} /><Reload onClick={loadTeam} loading={loading} /></div>}>
          {team.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 bg-sky-50"><th className="px-2 py-1.5">Trainer</th><th className="px-2 py-1.5">Induction</th><th className="px-2 py-1.5">Internal avg</th><th className="px-2 py-1.5">Certified</th><th className="px-2 py-1.5">Open goals</th><th /></tr></thead>
                <tbody>{team.filter((t) => !q || `${t.trainerName} ${t.branch}`.toLowerCase().includes(q.toLowerCase())).map((t) => (
                  <tr key={t.trainerId} className="border-t border-sky-50">
                    <td className="px-2 py-1.5"><b>{t.trainerName}</b><div className="text-[10px] text-slate-400">{t.branch}</div></td>
                    <td className="px-2 py-1.5"><div className="flex items-center gap-2"><div className="w-20 h-1.5 rounded-full bg-sky-100 overflow-hidden"><div className="h-full bg-[#00897b]" style={{ width: `${t.inductionPct}%` }} /></div>{t.inductionPct}%<span className="text-slate-400">({t.inductionVerified} verified)</span></div></td>
                    <td className="px-2 py-1.5">{t.assessmentAvg === null ? '—' : <Pill tone={t.assessmentAvg >= 80 ? 'green' : t.assessmentAvg >= 60 ? 'amber' : 'red'}>{t.assessmentAvg}% · {t.assessments}</Pill>}</td>
                    <td className="px-2 py-1.5">{t.certified.join(', ') || '—'}{t.expiring.length > 0 && <Pill tone="amber" className="ml-1">Renew {t.expiring.join(', ')}</Pill>}</td>
                    <td className="px-2 py-1.5">{t.openGoals}</td>
                    <td className="px-2 py-1.5"><Btn tone="light" onClick={() => setPick(t)}>Open</Btn></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <Empty>{loading ? 'Loading…' : 'No trainers found.'}</Empty>}
        </Card>
      )}
      {tab === 'team' && pick && (
        <div className="space-y-3">
          <div className="flex items-center gap-2"><Btn tone="light" onClick={() => { setPick(null); loadTeam(); }}>← Team</Btn><b className="text-sm text-slate-800">{pick.trainerName}</b><span className="text-xs text-slate-500">{pick.branch}</span></div>
          <LearningDetail key={pick.trainerId} trainerId={pick.trainerId} viewerIsLeader ownView={false} />
        </div>
      )}
    </div>
  );
}
