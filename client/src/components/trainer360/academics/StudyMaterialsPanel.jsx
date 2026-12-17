import React, { useState } from 'react';
import { ChevronDown, ChevronRight, FileText, Plus } from 'lucide-react';
import { getStudyMaterialsCoverage, getTrainingMaterials, assignTrainingMaterial } from '../../../services/api';
import { Card, Btn, Pill, Modal, Empty, useFlash, errOf, inputCls, labelCls } from '../ui';
import { Tile, Bar, ErrorBox, useAcademicData, scopeParams, dash, downloadCsv } from './shared';

// Study Materials — for every batch: each syllabus module and the material its
// students were given for it. Modules with nothing given are flagged.

export default function StudyMaterialsPanel({ team = false, trainerName = '', onOpen }) {
  const [openBatch, setOpenBatch] = useState(null);
  const [assign, setAssign] = useState(null);
  const [library, setLibrary] = useState([]);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [flash, flashNode] = useFlash();
  const { data, error, loading, reload } = useAcademicData(() => getStudyMaterialsCoverage(scopeParams(team)), [team], ['materials', 'syllabus_map', 'batches']);
  const s = data?.stats || {};
  const batches = (data?.batches || []).filter((b) => !q.trim() || `${b.batch} ${b.course}`.toLowerCase().includes(q.trim().toLowerCase()));

  const openAssign = async (batch, module) => {
    setAssign({ batch, module, materialId: '', note: '', search: '' });
    if (!library.length) {
      try {
        const list = await getTrainingMaterials();
        setLibrary((Array.isArray(list) ? list : list?.materials || []).filter((m) => !['pending', 'rejected'].includes(m.approvalStatus)));
      } catch (e) { flash(errOf(e), 'err'); }
    }
  };
  const saveAssign = async () => {
    setBusy(true);
    try {
      await assignTrainingMaterial(assign.materialId, { batches: [assign.batch], module: assign.module, note: assign.note, by: trainerName });
      flash(`Material given to ${assign.batch}${assign.module ? ` · ${assign.module}` : ''} · students notified`);
      setAssign(null);
      reload();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };
  const exportCsv = () => {
    const rows = [];
    (data?.batches || []).forEach((b) => {
      b.modules.forEach((m) => rows.push({ batch: b.batch, module: m.name, taught: m.done ? 'Yes' : 'No', materials: m.materials.map((x) => x.title).join(' | ') || 'None' }));
      b.general.forEach((g) => rows.push({ batch: b.batch, module: g.module || 'General', taught: '', materials: g.title }));
    });
    downloadCsv('study-materials', [{ key: 'batch', label: 'Batch' }, { key: 'module', label: 'Module' }, { key: 'taught', label: 'Taught' }, { key: 'materials', label: 'Materials' }], rows);
  };
  const libShown = assign ? library.filter((m) => !assign.search.trim() || `${m.title} ${m.folder || ''} ${m.category || ''}`.toLowerCase().includes(assign.search.trim().toLowerCase())).slice(0, 80) : [];

  return (
    <div className="space-y-4">
      {flashNode}
      <ErrorBox>{error}</ErrorBox>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Active batches" value={dash(s.batches)} />
        <Tile label="Materials given" value={dash(s.materials)} />
        <Tile label="Modules without material" value={dash(s.modulesWithout)} tone={s.modulesWithout ? 'text-amber-600' : 'text-emerald-700'} />
        <Tile label="Avg module coverage" value={dash(s.avgCoverage, '%')} active />
      </div>
      <Card title="Study materials by batch" sub="Each syllabus module and the material given for it · lowest coverage first"
        right={<div className="flex flex-wrap gap-2"><input className={`${inputCls} w-48`} placeholder="Search batches…" value={q} onChange={(e) => setQ(e.target.value)} /><Btn tone="light" onClick={exportCsv}><FileText className="w-3.5 h-3.5" />CSV</Btn>{onOpen && <Btn tone="light" onClick={() => onOpen('library')}>Open LMS library</Btn>}</div>}>
        {!batches.length ? <Empty>{loading ? 'Loading…' : 'No active batches.'}</Empty> : (
          <div className="divide-y divide-sky-50 border border-sky-100 rounded-xl">
            {batches.map((b) => {
              const open = openBatch === b.batch;
              return (
                <div key={b.batch}>
                  <button type="button" onClick={() => setOpenBatch(open ? null : b.batch)} className="w-full flex flex-wrap items-center gap-3 px-3 py-2.5 text-left hover:bg-sky-50/50 cursor-pointer">
                    {open ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                    <span className="font-extrabold text-xs text-slate-900 min-w-[180px]">{b.batch}</span>
                    <span className="text-[11px] text-slate-500 min-w-[140px]">{b.course} · {b.students} students</span>
                    <span className="flex-1 min-w-[120px] max-w-xs">{b.coverage === null ? <span className="text-[11px] text-slate-400">No syllabus published</span> : <Bar value={b.coverage} tone={b.coverage >= 80 ? 'bg-emerald-500' : b.coverage >= 50 ? 'bg-amber-500' : 'bg-rose-500'} />}</span>
                    <span className="text-[11px] font-bold text-slate-700">{b.coverage === null ? `${b.materialCount} given` : `${b.covered}/${b.modulesTotal} modules · ${b.coverage}%`}</span>
                  </button>
                  {open && (
                    <div className="px-3 pb-3 space-y-1.5">
                      {b.modules.map((m) => (
                        <div key={m.name} className={`flex flex-wrap items-start justify-between gap-2 px-3 py-2 rounded-lg border ${m.materials.length ? 'border-sky-100 bg-white' : 'border-amber-200 bg-amber-50/50'}`}>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-800 flex items-center gap-2">{m.name}{m.done ? <Pill tone="green">Taught</Pill> : <Pill>Not yet taught</Pill>}</div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {m.materials.length ? m.materials.map((x) => <Pill key={x.id + x.module} tone="blue">{x.title}{x.format ? ` · ${x.format}` : ''}</Pill>) : <span className="text-[11px] text-amber-700 font-semibold">No material given</span>}
                            </div>
                          </div>
                          {!team && <Btn tone="light" onClick={() => openAssign(b.batch, m.name)}><Plus className="w-3.5 h-3.5" />Give material</Btn>}
                        </div>
                      ))}
                      {b.general.length > 0 && (
                        <div className="px-3 py-2 rounded-lg border border-sky-100">
                          <div className="text-[11px] font-bold text-slate-500 mb-1">General / other modules</div>
                          <div className="flex flex-wrap gap-1">{b.general.map((g, i) => <Pill key={i} tone="gray">{g.title}{g.module ? ` · ${g.module}` : ''}</Pill>)}</div>
                        </div>
                      )}
                      {!b.modules.length && !team && <div className="flex justify-end"><Btn tone="light" onClick={() => openAssign(b.batch, '')}><Plus className="w-3.5 h-3.5" />Give material</Btn></div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {assign && (
        <Modal wide title={`Give material · ${assign.batch}${assign.module ? ` · ${assign.module}` : ''}`} onClose={() => setAssign(null)}>
          <div className="space-y-3">
            <input className={inputCls} placeholder="Search the LMS library…" value={assign.search} onChange={(e) => setAssign({ ...assign, search: e.target.value })} />
            <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
              {libShown.map((m) => {
                const id = m._id || m.id;
                return (
                  <label key={id} className={`flex items-center gap-2 px-3 py-2 text-xs cursor-pointer ${assign.materialId === id ? 'bg-sky-50' : 'hover:bg-sky-50/50'}`}>
                    <input type="radio" name="mat" checked={assign.materialId === id} onChange={() => setAssign({ ...assign, materialId: id })} />
                    <span className="font-bold text-slate-800">{m.title}</span><span className="text-slate-400">{[m.folder, m.category, m.fileFormat].filter(Boolean).join(' · ')}</span>
                  </label>
                );
              })}
              {!libShown.length && <div className="px-3 py-4 text-xs text-slate-500 text-center">No approved materials found.</div>}
            </div>
            <div><label className={labelCls}>Note to students (optional)</label><input className={inputCls} value={assign.note} onChange={(e) => setAssign({ ...assign, note: e.target.value })} /></div>
            <div className="flex justify-end gap-2"><Btn tone="light" onClick={() => setAssign(null)}>Cancel</Btn><Btn tone="teal" disabled={busy || !assign.materialId} onClick={saveAssign}>Give to batch</Btn></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
