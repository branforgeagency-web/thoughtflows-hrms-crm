import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getSyllabusMapBatches, getSyllabusMap, markSyllabusMap, getMySyllabusMap } from '../../services/api';
import { Card, Btn, Pill, Stat, Empty, Tabs, Reload, Modal, useFlash, errOf, fmtDate, inputCls } from './ui';

// Student Syllabus Map — every student × every module of their batch syllabus.
// Computed on the server from the batch syllabus, class dates and attendance;
// a trainer can correct one cell (e.g. covered in another batch's class).

export const CELL = {
  completed: { label: 'Covered', short: '✓', cls: 'bg-emerald-500 text-white' },
  in_progress: { label: 'In progress', short: '…', cls: 'bg-sky-400 text-white' },
  missed: { label: 'Missed', short: '✕', cls: 'bg-rose-500 text-white' },
  not_started: { label: 'Not started', short: '', cls: 'bg-slate-100 text-slate-400' }
};

export function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-semibold text-slate-600">
      {Object.entries(CELL).map(([k, v]) => (
        <span key={k} className="inline-flex items-center gap-1"><span className={`w-4 h-4 rounded flex items-center justify-center text-[9px] font-black ${v.cls}`}>{v.short}</span>{v.label}</span>
      ))}
      <span className="inline-flex items-center gap-1"><span className="w-4 h-4 rounded ring-2 ring-amber-400 bg-white" />Revision needed</span>
      <span className="inline-flex items-center gap-1"><span className="w-4 h-4 rounded bg-white border border-violet-400 text-violet-600 text-[9px] font-black flex items-center justify-center">T</span>Taught by another trainer</span>
      <span className="inline-flex items-center gap-1"><span className="w-4 h-4 rounded bg-white border border-slate-300 text-[9px] font-black flex items-center justify-center">✎</span>Corrected by trainer</span>
    </div>
  );
}

function cellTitle(mod, c) {
  const parts = [`${mod}: ${CELL[c.status]?.label || c.status}`];
  if (c.date) parts.push(`on ${c.date}`);
  if (c.by) parts.push(`by ${c.by}`);
  if (c.unverified) parts.push('(module ticked done — no attendance recorded)');
  if (c.dates?.length) parts.push(`class dates: ${c.dates.join(', ')}`);
  if (c.revisionReason) parts.push(c.revisionReason);
  if (c.manual) parts.push(`corrected${c.note ? `: ${c.note}` : ''}`);
  return parts.join(' · ');
}

export function MapCell({ mod, c, onClick }) {
  const v = CELL[c.status] || CELL.not_started;
  return (
    <button type="button" onClick={onClick} title={cellTitle(mod, c)} disabled={!onClick}
      className={`relative w-8 h-8 rounded-lg text-[11px] font-black ${v.cls} ${c.revision ? 'ring-2 ring-amber-400 ring-offset-1' : ''} ${c.unverified ? 'opacity-70' : ''} ${onClick ? 'cursor-pointer hover:scale-110 transition-transform' : 'cursor-default'}`}>
      {v.short}
      {c.otherTrainer && <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-white border border-violet-400 text-violet-600 text-[8px] leading-[12px]">T</span>}
      {c.manual && <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-white border border-slate-300 text-slate-600 text-[8px] leading-[12px]">✎</span>}
    </button>
  );
}

export default function StudentSyllabusMap({ isLeader = false }) {
  const [batches, setBatches] = useState([]);
  const [batch, setBatch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState('matrix');
  const [edit, setEdit] = useState(null); // { student, module, cell }
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const [flash, flashNode] = useFlash();

  useEffect(() => {
    getSyllabusMapBatches().then((list) => {
      setBatches(list || []);
      if (isLeader && !batch && list?.length) setBatch(list[0].batch);
    }).catch(() => {});
  }, [isLeader]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    if (isLeader && !batch) return;
    setLoading(true);
    try { setData(await getSyllabusMap(batch ? { batch } : {})); } catch (e) { flash(errOf(e, 'Could not load the syllabus map'), 'err'); }
    setLoading(false);
  }, [batch, isLeader, flash]);
  useEffect(() => { load(); }, [load]);

  const save = async (status) => {
    try {
      await markSyllabusMap({ studentId: edit.student.studentId, module: edit.module, status, note });
      setEdit(null); setNote('');
      flash(status === 'clear' ? 'Correction removed' : 'Saved');
      load();
    } catch (e) { flash(errOf(e), 'err'); }
  };

  const totals = useMemo(() => {
    const t = { students: 0, completed: 0, cells: 0, missed: 0, revision: 0, other: 0 };
    (data?.batches || []).forEach((b) => b.students.forEach((s) => {
      t.students += 1; t.completed += s.counts.completed; t.missed += s.counts.missed; t.revision += s.counts.revision; t.cells += b.modules.length;
    }));
    t.other = data?.summary?.otherTrainer?.length || 0;
    return t;
  }, [data]);

  const match = (s) => !q || `${s.name} ${s.studentId}`.toLowerCase().includes(q.toLowerCase());
  const sum = data?.summary || { missed: [], otherTrainer: [], revision: [] };

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat label="Students" value={totals.students} />
        <Stat label="Coverage" value={totals.cells ? `${Math.round((totals.completed / totals.cells) * 100)}%` : '—'} tone="text-emerald-700" hint="modules covered, all students" />
        <Stat label="Missed topics" value={totals.missed} tone="text-rose-600" hint="absent on the class dates" />
        <Stat label="Revision learners" value={totals.revision} tone="text-amber-600" hint="below 60% on that topic" />
        <Stat label="Other trainer sessions" value={totals.other} tone="text-violet-700" />
      </div>

      <Card
        title="Individual student syllabus map"
        sub="From the batch syllabus, class dates and attendance. Click a cell to correct it."
        right={(
          <div className="flex flex-wrap items-center gap-2">
            <select className={`${inputCls} !w-56`} value={batch} onChange={(e) => setBatch(e.target.value)}>
              {!isLeader && <option value="">All my batches</option>}
              {batches.map((b) => <option key={b.batch} value={b.batch}>{b.batch} · {b.students}{b.trainerName && isLeader ? ` · ${b.trainerName}` : ''}</option>)}
            </select>
            <input className={`${inputCls} !w-40`} placeholder="Search student" value={q} onChange={(e) => setQ(e.target.value)} />
            <Reload onClick={load} loading={loading} />
          </div>
        )}
      >
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: 'matrix', label: 'Matrix' },
          { id: 'missed', label: 'Missed topics', count: sum.missed.length },
          { id: 'other', label: 'Other trainer sessions', count: sum.otherTrainer.length },
          { id: 'revision', label: 'Revision learners', count: sum.revision.length }
        ]} />
        <div className="mt-4">
          {loading && !data && <Empty>Loading…</Empty>}
          {data && !data.batches.length && <Empty>No students found{batch ? ` in ${batch}` : ''}.</Empty>}

          {tab === 'matrix' && data?.batches.map((b) => (
            <div key={b.batchKey} className="mb-6">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h4 className="text-sm font-extrabold text-sky-900">{b.batch}</h4>
                {b.course && <Pill tone="blue">{b.course}</Pill>}
                <Pill>{b.modules.length} modules</Pill>
                {b.syllabusSource === 'course' && <Pill tone="amber">Course syllabus (batch tracker not started)</Pill>}
                {b.syllabusSource === 'none' && <Pill tone="red">No syllabus set for this course</Pill>}
              </div>
              {b.modules.length > 0 && (
                <div className="overflow-x-auto border border-sky-100 rounded-xl">
                  <table className="text-xs border-collapse">
                    <thead>
                      <tr className="bg-sky-50 text-slate-600">
                        <th className="sticky left-0 bg-sky-50 text-left px-3 py-2 min-w-[180px] font-bold">Student</th>
                        <th className="px-2 py-2 font-bold">%</th>
                        {b.modules.map((m) => (
                          <th key={m.name} className="px-1 py-2 font-semibold align-bottom" title={`${m.name}${m.sessions.length ? ` · classes: ${m.sessions.map((s) => `${s.date}${s.trainerName ? ` (${s.trainerName})` : ''}`).join(', ')}` : ''}`}>
                            <div className="w-8 mx-auto text-[10px] leading-tight [writing-mode:vertical-rl] rotate-180 max-h-32 overflow-hidden text-ellipsis whitespace-nowrap">{m.name}</div>
                            <div className={`mt-1 w-2 h-2 rounded-full mx-auto ${m.done ? 'bg-emerald-500' : m.sessions.length ? 'bg-sky-400' : 'bg-slate-200'}`} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {b.students.filter(match).map((s) => (
                        <tr key={s.studentId} className="border-t border-sky-50 hover:bg-sky-50/40">
                          <td className="sticky left-0 bg-white px-3 py-1.5">
                            <div className="font-bold text-slate-800">{s.name}</div>
                            <div className="text-[10px] text-slate-400">{s.studentId}{s.counts.missed ? ` · ${s.counts.missed} missed` : ''}</div>
                          </td>
                          <td className="px-2 text-center font-black text-sky-800">{s.pct}%</td>
                          {b.modules.map((m) => (
                            <td key={m.name} className="px-1 py-1 text-center">
                              <MapCell mod={m.name} c={s.cells[m.name] || { status: 'not_started' }} onClick={() => { setEdit({ student: s, module: m.name, cell: s.cells[m.name] }); setNote(s.cells[m.name]?.note || ''); }} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
          {tab === 'matrix' && data?.batches?.length > 0 && <MapLegend />}

          {tab === 'missed' && (sum.missed.length ? (
            <ListTable cols={['Student', 'Batch', 'Missed module', 'Class dates']} rows={sum.missed.filter(match).map((x) => [x.name, x.batch, x.module, x.dates.map(fmtDate).join(', ')])} />
          ) : <Empty>No missed topics. 🎉</Empty>)}
          {tab === 'other' && (sum.otherTrainer.length ? (
            <ListTable cols={['Student', 'Batch', 'Module', 'Taught by', 'Date']} rows={sum.otherTrainer.filter(match).map((x) => [x.name, x.batch, x.module, x.by, fmtDate(x.date)])} />
          ) : <Empty>No modules taught by another trainer.</Empty>)}
          {tab === 'revision' && (sum.revision.length ? (
            <ListTable cols={['Student', 'Batch', 'Module', 'Why']} rows={sum.revision.filter(match).map((x) => [x.name, x.batch, x.module, x.reason])} />
          ) : <Empty>No revision learners right now.</Empty>)}
          {data?.truncated && <p className="text-[11px] text-amber-700 mt-2">Showing the first 15 batches. Pick a batch to see the rest.</p>}
        </div>
      </Card>

      {edit && (
        <Modal title={`${edit.student.name} · ${edit.module}`} onClose={() => setEdit(null)}>
          <p className="text-xs text-slate-600 mb-3">Now: <b>{CELL[edit.cell?.status]?.label || 'Not started'}</b>{edit.cell?.manual ? ' (corrected)' : ''}. Correct it when the record is wrong — for example the student covered this module in another batch's class.</p>
          <input className={inputCls} placeholder="Note (optional) — e.g. attended Batch B class on 12 Dec" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2 mt-4">
            <Btn tone="teal" onClick={() => save('completed')}>Mark covered</Btn>
            <Btn tone="danger" onClick={() => save('missed')}>Mark missed</Btn>
            <Btn tone="amber" onClick={() => save('revision')}>Covered · needs revision</Btn>
            {edit.cell?.manual && <Btn tone="light" onClick={() => save('clear')}>Remove correction</Btn>}
          </div>
        </Modal>
      )}
    </div>
  );
}

function ListTable({ cols, rows }) {
  return (
    <div className="overflow-x-auto border border-sky-100 rounded-xl">
      <table className="w-full text-xs">
        <thead><tr className="bg-sky-50 text-slate-600 text-left">{cols.map((c) => <th key={c} className="px-3 py-2 font-bold">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-sky-50">{r.map((v, j) => <td key={j} className={`px-3 py-2 ${j === 0 ? 'font-bold text-slate-800' : 'text-slate-600'}`}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

// Student Portal: the student's own topic map
export function MyTopicMap() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { getMySyllabusMap().then(setD).catch((e) => setErr(errOf(e))); }, []);
  if (err) return <Empty>{err}</Empty>;
  if (!d) return <Empty>Loading…</Empty>;
  if (!d.modules?.length) return <Empty>Your batch syllabus is not set up yet.</Empty>;
  return (
    <Card title="My topics" sub={`${d.batch} · ${d.pct}% covered`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {d.modules.map((m) => {
          const c = d.cells[m.name] || { status: 'not_started' };
          return (
            <div key={m.name} className="flex items-center gap-3 p-2 rounded-xl border border-sky-100">
              <MapCell mod={m.name} c={c} />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800 truncate">{m.name}</div>
                <div className="text-[10.5px] text-slate-500">{CELL[c.status]?.label}{c.revision ? ' · revise this topic' : ''}{c.status === 'missed' ? ' · ask your trainer for a recovery class' : ''}</div>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
