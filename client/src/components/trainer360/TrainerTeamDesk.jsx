import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getTrainerTeam, setTrainerTeam } from '../../services/api';
import { Card, Btn, Pill, Empty, Reload, Modal, useFlash, errOf, inputCls, labelCls } from './ui';

// Trainer team per student — primary (the allocated trainer), secondary,
// tertiary and responsible trainer. Secondary / tertiary / responsible trainers
// see these students in the Syllabus Map, TF Connect and Revision & Recovery.
const ROLES = [['secondary', 'Secondary'], ['tertiary', 'Tertiary'], ['responsible', 'Responsible']];

export default function TrainerTeamDesk({ isLeader = false }) {
  const [data, setData] = useState({ students: [], trainers: [] });
  const [batch, setBatch] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(new Set());
  const [edit, setEdit] = useState(null);
  const [loading, setLoading] = useState(false);
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await getTrainerTeam(batch ? { batch } : {})); setSel(new Set()); } catch (e) { flash(errOf(e), 'err'); }
    setLoading(false);
  }, [batch, flash]);
  useEffect(() => { load(); }, [load]);
  const batches = useMemo(() => [...new Set(data.students.map((s) => s.batch).filter(Boolean))].sort(), [data.students]);
  const rows = data.students.filter((s) => !q || `${s.name} ${s.studentId} ${s.batch} ${s.primary.name}`.toLowerCase().includes(q.toLowerCase()));
  const editable = (s) => isLeader || s.myRoles.includes('primary');
  const toggle = (id) => setSel((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const save = async () => {
    const body = { studentIds: edit.ids };
    ROLES.forEach(([r]) => { if (edit[r] !== undefined) body[r] = edit[r]; });
    try { const r = await setTrainerTeam(body); flash(`Updated ${r.updated} student(s)`); setEdit(null); load(); } catch (e) { flash(errOf(e), 'err'); }
  };

  return (
    <div className="space-y-4">
      {flashNode}
      <Card title="Trainer team per student" sub="Primary = allocated trainer · Secondary & tertiary support the primary · Responsible trainer is accountable for the student's result"
        right={<div className="flex flex-wrap gap-2">
          <select className={`${inputCls} !w-48`} value={batch} onChange={(e) => setBatch(e.target.value)}><option value="">{isLeader ? 'Pick a batch (first 400 shown)' : 'All my students'}</option>{batches.map((b) => <option key={b}>{b}</option>)}</select>
          <input className={`${inputCls} !w-40`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <Reload onClick={load} loading={loading} />
          <Btn tone="teal" disabled={!sel.size} onClick={() => setEdit({ ids: [...sel] })}>Set team for {sel.size || ''} selected</Btn>
        </div>}>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="bg-sky-50 text-slate-600 text-left"><th className="px-2 py-2"><input type="checkbox" checked={rows.filter(editable).length > 0 && rows.filter(editable).every((s) => sel.has(s.studentId))} onChange={(e) => setSel(e.target.checked ? new Set(rows.filter(editable).map((s) => s.studentId)) : new Set())} /></th><th className="px-2 py-2">Student</th><th className="px-2 py-2">Batch</th><th className="px-2 py-2">Primary</th><th className="px-2 py-2">Secondary</th><th className="px-2 py-2">Tertiary</th><th className="px-2 py-2">Responsible</th><th /></tr></thead>
              <tbody>{rows.map((s) => (
                <tr key={s.studentId} className="border-t border-sky-50">
                  <td className="px-2 py-1.5">{editable(s) && <input type="checkbox" checked={sel.has(s.studentId)} onChange={() => toggle(s.studentId)} />}</td>
                  <td className="px-2 py-1.5"><b>{s.name}</b><div className="text-[10px] text-slate-400">{s.studentId}</div>{s.myRoles.filter((r) => r !== 'primary').map((r) => <Pill key={r} tone="violet" className="mt-0.5">You: {r}</Pill>)}</td>
                  <td className="px-2 py-1.5">{s.batch}</td>
                  <td className="px-2 py-1.5 font-semibold">{s.primary.name || '—'}</td>
                  <td className="px-2 py-1.5">{s.secondary.name || <span className="text-slate-300">—</span>}</td>
                  <td className="px-2 py-1.5">{s.tertiary.name || <span className="text-slate-300">—</span>}</td>
                  <td className="px-2 py-1.5">{s.responsible.name || '—'}</td>
                  <td className="px-2 py-1.5">{editable(s) && <Btn tone="light" onClick={() => setEdit({ ids: [s.studentId], secondary: s.secondary.id, tertiary: s.tertiary.id, responsible: s.responsible.id === s.primary.id ? '' : s.responsible.id })}>Edit</Btn>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty>{loading ? 'Loading…' : 'No students.'}</Empty>}
      </Card>
      {edit && (
        <Modal title={`Trainer team · ${edit.ids.length} student(s)`} onClose={() => setEdit(null)}>
          <div className="space-y-3">
            {ROLES.map(([r, label]) => (
              <div key={r}><label className={labelCls}>{label} trainer</label>
                <select className={inputCls} value={edit[r] ?? '__keep'} onChange={(e) => setEdit((x) => ({ ...x, [r]: e.target.value === '__keep' ? undefined : e.target.value }))}>
                  {edit.ids.length > 1 && <option value="__keep">Keep as is</option>}
                  <option value="">{r === 'responsible' ? 'Same as primary' : 'None'}</option>
                  {data.trainers.map((t) => <option key={t.trainerId} value={t.trainerId}>{t.trainerName}{t.branch ? ` · ${t.branch}` : ''}</option>)}
                </select>
              </div>
            ))}
            <div className="flex justify-end"><Btn tone="teal" onClick={save}>Save</Btn></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
