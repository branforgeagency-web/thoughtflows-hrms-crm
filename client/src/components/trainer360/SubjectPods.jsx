import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { getSubjectPods, saveSubjectPod, getTrainerTeam } from '../../services/api';
import { Card, Btn, Pill, Empty, Reload, Modal, useFlash, errOf, inputCls, labelCls } from './ui';

// Subject pods — trainers grouped by subject with a pod lead and pod-wise numbers
export default function SubjectPods({ isLeader = false }) {
  const [data, setData] = useState({ pods: [], canManage: false });
  const [roster, setRoster] = useState([]);
  const [edit, setEdit] = useState(null);
  const [open, setOpen] = useState(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => { setLoading(true); try { setData(await getSubjectPods()); } catch (e) { flash(errOf(e), 'err'); } setLoading(false); }, [flash]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (edit && !roster.length) getTrainerTeam({ batch: '__none__' }).then((d) => setRoster(d.trainers || [])).catch(() => {}); }, [edit, roster.length]);
  const save = async () => {
    try { await saveSubjectPod(edit._id, { name: edit.name, subject: edit.subject, description: edit.description, leadTrainerId: edit.leadTrainerId, trainerIds: edit.trainerIds }); setEdit(null); flash('Saved'); load(); } catch (e) { flash(errOf(e), 'err'); }
  };
  const pods = isLeader ? data.pods : data.pods.filter((p) => p.isMember);

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600">{isLeader ? 'Group trainers by subject. Each pod shows its students, scores, weak students, certifications and class hours this month.' : 'The subject pod(s) you belong to.'}</p>
        <div className="flex gap-2"><Reload onClick={load} loading={loading} />{data.canManage && <Btn tone="teal" onClick={() => setEdit({ name: '', subject: '', description: '', leadTrainerId: '', trainerIds: [] })}><Plus className="w-3.5 h-3.5" />New pod</Btn>}</div>
      </div>
      {pods.length ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {pods.map((p) => (
            <Card key={p._id} title={p.name} sub={`${p.subject || '—'}${p.leadTrainerName ? ` · Lead: ${p.leadTrainerName}` : ''}`}
              right={data.canManage && <Btn tone="light" onClick={() => setEdit({ _id: p._id, name: p.name, subject: p.subject, description: p.description, leadTrainerId: p.leadTrainerId, trainerIds: p.trainers.map((t) => t.trainerId) })}>Edit</Btn>}>
              {p.description && <p className="text-[11px] text-slate-500 mb-2">{p.description}</p>}
              <div className="grid grid-cols-3 gap-2 text-center">
                {[['Trainers', p.stats.trainers], ['Students', p.stats.students], ['Avg score', p.stats.assessmentAvg === null ? '—' : `${p.stats.assessmentAvg}%`], ['Weak', p.stats.weak], ['Certified', p.stats.certified], ['Hours (month)', p.stats.classHoursThisMonth]].map(([l, v]) => (
                  <div key={l} className="rounded-xl bg-sky-50/70 border border-sky-100 py-2"><div className="text-base font-black text-sky-900">{v}</div><div className="text-[10px] font-bold text-slate-500">{l}</div></div>
                ))}
              </div>
              <Btn tone="light" className="mt-3 w-full" onClick={() => setOpen(p)}><Users className="w-3.5 h-3.5" />Trainers in this pod</Btn>
            </Card>
          ))}
        </div>
      ) : <Empty>{loading ? 'Loading…' : isLeader ? 'No pods yet — create the first one.' : 'You are not in a pod yet.'}</Empty>}

      {open && (
        <Modal title={open.name} onClose={() => setOpen(null)} wide>
          <table className="w-full text-xs"><thead><tr className="bg-sky-50 text-left text-slate-600"><th className="px-2 py-1.5">Trainer</th><th className="px-2 py-1.5">Branch</th><th className="px-2 py-1.5">Students</th><th className="px-2 py-1.5">Avg score</th><th className="px-2 py-1.5">Weak</th></tr></thead>
            <tbody>{open.perTrainer.map((t) => <tr key={t.trainerId} className="border-t border-sky-50"><td className="px-2 py-1.5 font-bold">{t.trainerName}{t.trainerId === open.leadTrainerId && <Pill tone="amber" className="ml-1">Lead</Pill>}</td><td className="px-2 py-1.5">{t.branch}</td><td className="px-2 py-1.5">{t.students}</td><td className="px-2 py-1.5">{t.assessmentAvg === null ? '—' : `${t.assessmentAvg}%`}</td><td className="px-2 py-1.5">{t.weak}</td></tr>)}</tbody>
          </table>
        </Modal>
      )}
      {edit && (
        <Modal title={edit._id ? 'Edit pod' : 'New subject pod'} onClose={() => setEdit(null)} wide>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className={labelCls}>Pod name</label><input className={inputCls} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. CPC Pod — Tamil Nadu" /></div>
            <div><label className={labelCls}>Subject</label><input className={inputCls} value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} placeholder="CPC / CIC / CRC / Anatomy…" /></div>
            <div className="sm:col-span-2"><label className={labelCls}>Description</label><input className={inputCls} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Trainers ({edit.trainerIds.length})</label>
              <input className={`${inputCls} mb-2`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="max-h-56 overflow-y-auto border border-sky-100 rounded-xl divide-y divide-sky-50">
                {roster.filter((t) => !q || `${t.trainerName} ${t.branch}`.toLowerCase().includes(q.toLowerCase())).map((t) => (
                  <label key={t.trainerId} className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-sky-50/50">
                    <input type="checkbox" checked={edit.trainerIds.includes(t.trainerId)} onChange={() => setEdit({ ...edit, trainerIds: edit.trainerIds.includes(t.trainerId) ? edit.trainerIds.filter((x) => x !== t.trainerId) : [...edit.trainerIds, t.trainerId] })} />
                    <span className="font-semibold">{t.trainerName}</span><span className="text-slate-400">{t.branch}</span>
                  </label>
                ))}
                {!roster.length && <div className="p-3 text-xs text-slate-500">Loading trainers…</div>}
              </div>
            </div>
            <div><label className={labelCls}>Pod lead</label><select className={inputCls} value={edit.leadTrainerId} onChange={(e) => setEdit({ ...edit, leadTrainerId: e.target.value })}><option value="">—</option>{roster.filter((t) => edit.trainerIds.includes(t.trainerId)).map((t) => <option key={t.trainerId} value={t.trainerId}>{t.trainerName}</option>)}</select></div>
          </div>
          <div className="flex justify-between mt-4">
            {edit._id ? <Btn tone="danger" onClick={async () => { if (!window.confirm('Close this pod?')) return; await saveSubjectPod(edit._id, { active: false }); setEdit(null); load(); }}>Close pod</Btn> : <span />}
            <Btn tone="teal" disabled={!edit.name.trim()} onClick={save}>Save</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
