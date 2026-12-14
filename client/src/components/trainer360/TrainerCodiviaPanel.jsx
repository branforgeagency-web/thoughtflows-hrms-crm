import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, X, KeyRound, BarChart3, Search } from 'lucide-react';
import {
  fetchCodiviaBatchProgress, fetchCodiviaStudentProgress, fetchCodiviaAllocations, saveCodiviaAllocations
} from '../../services/api';

// Real Codivia scores for the trainer's students (server: /codivia/*). Trainers give chart access
// per department here; students open Codivia from their own portal with one click.
const GATE = { charts: 50, accuracy: 90 };
const CHUNK = 400;
const errMsg = (e, f) => e?.response?.data?.error || e?.message || f;
const idOf = (s) => String(s.studentId || s._id || '');
const when = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '—');
const pill = (acc) => (acc >= 90 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : acc >= 75 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-rose-50 text-rose-700 border-rose-200');
const inputCls = 'w-full p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 text-xs focus:outline-none focus:border-[#087f91]';

function Modal({ title, sub, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} max-h-[90vh] overflow-y-auto p-6 relative`} onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
        <h3 className="text-base font-extrabold text-slate-900 pr-8">{title}</h3>
        {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

export default function TrainerCodiviaPanel({ isLeader = false, myStudents = [] }) {
  const [progress, setProgress] = useState({});
  const [connected, setConnected] = useState(true);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');
  const [batch, setBatch] = useState('All');
  const [view, setView] = useState('All');
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState(null); // { student, data, loading }
  const [access, setAccess] = useState(null); // { student, data, draft, loading, saving }

  const notify = (msg) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const students = useMemo(() => {
    const seen = new Set();
    return (myStudents || []).filter((s) => { const id = idOf(s); if (!id || seen.has(id)) return false; seen.add(id); return true; });
  }, [myStudents]);
  const idsKey = students.map(idOf).join('|');

  const load = useCallback(async () => {
    const ids = idsKey ? idsKey.split('|') : [];
    if (!ids.length) { setProgress({}); return; }
    setLoading(true);
    try {
      const all = {};
      for (let i = 0; i < ids.length; i += CHUNK) {
        const r = await fetchCodiviaBatchProgress(ids.slice(i, i + CHUNK));
        if (r.connected === false) { setConnected(false); break; }
        Object.assign(all, r.results || {});
      }
      setProgress(all);
    } catch (e) {
      notify(errMsg(e, 'Could not load Codivia scores'));
    } finally {
      setLoading(false);
    }
  }, [idsKey]);
  useEffect(() => { load(); }, [load]);

  const batches = useMemo(() => ['All', ...[...new Set(students.map((s) => s.batchName || s.batch).filter(Boolean))].sort()], [students]);

  const rows = useMemo(() => students.map((s) => {
    const p = progress[idOf(s)] || { linked: false };
    const worked = p.worked || 0;
    const avg = p.avg || 0;
    const eligible = worked >= GATE.charts && avg >= GATE.accuracy;
    const weak = worked >= 5 && avg < 75;
    return { s, p, worked, avg, eligible, weak };
  }), [students, progress]);

  const shown = rows.filter((r) => {
    if (batch !== 'All' && (r.s.batchName || r.s.batch) !== batch) return false;
    if (view === 'Not started' && r.worked > 0) return false;
    if (view === 'Eligible' && !r.eligible) return false;
    if (view === 'Needs support' && !r.weak) return false;
    const term = q.trim().toLowerCase();
    return !term || String(r.s.name || '').toLowerCase().includes(term) || idOf(r.s).toLowerCase().includes(term);
  }).sort((a, b) => b.worked - a.worked || String(a.s.name).localeCompare(String(b.s.name)));

  const stats = useMemo(() => {
    const active = rows.filter((r) => r.worked > 0);
    const charts = active.reduce((n, r) => n + r.worked, 0);
    return {
      students: rows.length,
      active: active.length,
      charts,
      avg: charts ? Math.round(active.reduce((n, r) => n + r.avg * r.worked, 0) / charts) : 0,
      eligible: rows.filter((r) => r.eligible).length,
      weak: rows.filter((r) => r.weak).length
    };
  }, [rows]);

  const openDetail = async (s) => {
    setDetail({ student: s, data: null, loading: true });
    try {
      const data = await fetchCodiviaStudentProgress(idOf(s), true);
      setDetail({ student: s, data, loading: false });
    } catch (e) {
      setDetail(null);
      notify(errMsg(e, 'Could not load this student’s scores'));
    }
  };

  const openAccess = async (s) => {
    setAccess({ student: s, data: null, draft: {}, loading: true });
    try {
      const data = await fetchCodiviaAllocations(idOf(s));
      const draft = {};
      (data.departments || []).forEach((d) => { if (d.range) draft[d.key] = { ...d.range }; });
      setAccess({ student: s, data, draft, loading: false });
    } catch (e) {
      setAccess(null);
      notify(errMsg(e, 'Could not load chart access'));
    }
  };

  const setDraft = (key, patch) => setAccess((a) => {
    const draft = { ...a.draft };
    if (patch === null) delete draft[key];
    else draft[key] = { start: 1, end: 10, level: 'all', ...(draft[key] || {}), ...patch };
    return { ...a, draft };
  });

  const saveAccess = async () => {
    const depts = {};
    for (const [k, v] of Object.entries(access.draft)) {
      const start = Math.max(1, parseInt(v.start, 10) || 1);
      const end = Math.max(start, parseInt(v.end, 10) || start);
      depts[k] = { start, end, level: v.level || 'all' };
    }
    setAccess((a) => ({ ...a, saving: true }));
    try {
      await saveCodiviaAllocations(idOf(access.student), depts);
      notify(`✓ Codivia access saved for ${access.student.name}`);
      setAccess(null);
      load();
    } catch (e) {
      setAccess((a) => ({ ...a, saving: false }));
      notify(errMsg(e, 'Could not save chart access'));
    }
  };

  const tile = 'bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm';

  return (
    <div className="space-y-5 pb-10">
      {toast && <div className="fixed bottom-5 right-5 z-[70] bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold shadow-lg">{toast}</div>}

      <div className="bg-gradient-to-r from-[#073e4b] via-[#087f91] to-[#075261] rounded-2xl p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
        <div>
          <div className="text-[10px] uppercase font-bold tracking-widest text-teal-100/80">
            {isLeader ? 'Training Leadership · Codivia Oversight' : 'Trainer 360° · Codivia Practical Workspace'}
          </div>
          <h2 className="text-2xl font-black tracking-tight mt-1">Codivia Live Chart Coding</h2>
          <p className="text-xs text-teal-50/90 mt-1 max-w-2xl">Live scores from Codivia. Give each student chart access by department; they open Codivia from their portal with one click.</p>
        </div>
        <button type="button" onClick={load} disabled={loading}
          className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh scores
        </button>
      </div>

      {!connected && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-4 text-xs font-semibold">
          Codivia is not connected yet. Ask Admin to set CODIVIA_API_URL and CODIVIA_API_KEY on the server.
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Students practising</div><div className="text-2xl font-black text-slate-900 mt-1">{stats.active}<span className="text-sm text-slate-400"> / {stats.students}</span></div></div>
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Charts completed</div><div className="text-2xl font-black text-slate-900 mt-1">{stats.charts}</div></div>
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Average accuracy</div><div className="text-2xl font-black text-emerald-700 mt-1">{stats.avg}%</div></div>
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Eligible ({GATE.charts} at {GATE.accuracy}%+)</div><div className="text-2xl font-black text-[#087f91] mt-1">{stats.eligible}</div></div>
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Needs support (&lt;75%)</div><div className="text-2xl font-black text-rose-600 mt-1">{stats.weak}</div></div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search student or ID" className={`${inputCls} pl-8`} />
          </div>
          <select value={batch} onChange={(e) => setBatch(e.target.value)} className={`${inputCls} w-auto`}>
            {batches.map((b) => <option key={b} value={b}>{b === 'All' ? 'All batches' : b}</option>)}
          </select>
          {['All', 'Not started', 'Eligible', 'Needs support'].map((v) => (
            <button key={v} type="button" onClick={() => setView(v)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${view === v ? 'bg-[#087f91] text-white border-[#087f91]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>{v}</button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="text-left px-4 py-2.5">Student</th>
                <th className="text-left px-3 py-2.5">Batch</th>
                <th className="text-right px-3 py-2.5">Charts</th>
                <th className="text-right px-3 py-2.5">Accuracy</th>
                <th className="text-right px-3 py-2.5">Audited</th>
                <th className="text-left px-3 py-2.5">Last chart</th>
                <th className="text-left px-3 py-2.5">Unlock</th>
                <th className="text-right px-4 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !Object.keys(progress).length ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Loading Codivia scores…</td></tr>
              ) : !shown.length ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No students to show.</td></tr>
              ) : shown.map(({ s, p, worked, avg, eligible, weak }) => (
                <tr key={idOf(s)} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5"><div className="font-bold text-slate-900">{s.name}</div><div className="text-[10px] text-slate-400">{s.studentId}{p.codiviaId ? ` · ${p.codiviaId}` : ''}</div></td>
                  <td className="px-3 py-2.5 text-slate-600">{s.batchName || s.batch || '—'}</td>
                  <td className="px-3 py-2.5 text-right font-bold text-slate-800">{worked}</td>
                  <td className="px-3 py-2.5 text-right">{worked ? <span className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold ${pill(avg)}`}>{avg}%</span> : <span className="text-slate-300">—</span>}</td>
                  <td className="px-3 py-2.5 text-right text-slate-600">{p.audited || 0}</td>
                  <td className="px-3 py-2.5 text-slate-600">{when(p.lastAt)}</td>
                  <td className="px-3 py-2.5">
                    {!p.linked ? <span className="text-[10px] font-bold text-slate-400">Not linked</span>
                      : eligible ? <span className="text-[10px] font-bold text-emerald-700">Eligible</span>
                      : weak ? <span className="text-[10px] font-bold text-rose-600">Needs support</span>
                      : <span className="text-[10px] font-bold text-slate-500">{worked}/{GATE.charts}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button type="button" onClick={() => openDetail(s)} disabled={!p.linked} title={p.linked ? 'Scores' : 'Student has not opened Codivia yet'}
                      className="p-1.5 rounded-lg text-[#087f91] hover:bg-teal-50 disabled:text-slate-300 disabled:hover:bg-transparent cursor-pointer"><BarChart3 className="w-4 h-4" /></button>
                    <button type="button" onClick={() => openAccess(s)} title="Chart access"
                      className="ml-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#087f91] hover:bg-[#076b7a] text-white cursor-pointer inline-flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" />Access</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <Modal wide title={`${detail.student.name} · Codivia scores`} sub={detail.data?.student?.codiviaId ? `Codivia ID ${detail.data.student.codiviaId}` : ''} onClose={() => setDetail(null)}>
          {detail.loading ? <div className="py-8 text-center text-xs text-slate-400">Loading…</div> : !detail.data?.linked ? (
            <div className="py-8 text-center text-xs text-slate-400">This student has not opened Codivia yet.</div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                {[['Charts', detail.data.summary.totalWorked], ['Accuracy', `${detail.data.summary.overallAvg}%`], ['Audited', detail.data.summary.audited || 0], ['Certified depts', detail.data.summary.certified]].map(([l, v]) => (
                  <div key={l} className="bg-slate-50 border border-slate-200 rounded-xl p-3"><div className="text-slate-500 font-semibold">{l}</div><div className="text-lg font-black text-slate-900">{v}</div></div>
                ))}
              </div>
              {(detail.data.productivity?.tiles || []).length > 0 && (
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {detail.data.productivity.tiles.map((t) => <span key={t.key} className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 font-semibold">{t.label}: {t.value}</span>)}
                </div>
              )}
              {(detail.data.departments || []).length > 0 && (
                <div>
                  <div className="text-xs font-bold text-slate-700 mb-1.5">By department</div>
                  <div className="space-y-1.5">
                    {detail.data.departments.map((d) => (
                      <div key={d.key} className="text-xs">
                        <div className="flex justify-between"><span className="font-semibold text-slate-700">{d.name}</span><span className="text-slate-500">{d.worked} charts · {d.avg}%</span></div>
                        <div className="h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden"><div className="h-full bg-[#087f91]" style={{ width: `${Math.min(100, d.avg || 0)}%` }} /></div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <div className="text-xs font-bold text-slate-700 mb-1.5">Recent charts</div>
                {!(detail.data.recent || []).length ? <div className="text-xs text-slate-400">No charts submitted yet.</div> : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                    {detail.data.recent.map((c) => (
                      <div key={`${c.chart}-${c.attempt}`} className="p-3 text-xs">
                        <div className="flex justify-between gap-2">
                          <div className="min-w-0"><div className="font-bold text-slate-900 truncate">{c.title}</div><div className="text-slate-500">{c.chart} · {c.dept} · {c.correct}/{c.total} codes · {when(c.at)}{c.attempt > 1 ? ` · attempt ${c.attempt}` : ''}</div></div>
                          <span className={`self-start inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold ${pill(c.accuracy)}`}>{c.accuracy}%</span>
                        </div>
                        {c.missed?.length > 0 && <div className="mt-1 text-slate-600"><b>Missed:</b> {c.missed.join(', ')}</div>}
                        {c.wrong?.length > 0 && <div className="mt-0.5 text-slate-600"><b>Wrong:</b> {c.wrong.map((w) => (Array.isArray(w) ? `${w[0]} → ${w[1]}` : String(w))).join(', ')}</div>}
                        {c.audited && <div className="mt-0.5 text-slate-600"><b>Audit:</b> {c.auditVerdict || 'Reviewed'}{c.auditFeedback ? ` — ${String(c.auditFeedback)}` : ''}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </Modal>
      )}

      {access && (
        <Modal wide title={`Codivia chart access · ${access.student.name}`} sub="Tick a department and set which charts (by number) the student may open. Unticked departments lose access." onClose={() => !access.saving && setAccess(null)}>
          {access.loading ? <div className="py-8 text-center text-xs text-slate-400">Loading departments…</div> : (
            <div className="space-y-3">
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {(access.data?.departments || []).map((d) => {
                  const cur = access.draft[d.key];
                  const level = cur?.level || 'all';
                  const pool = (d.pools && d.pools[level]) || d.pool;
                  return (
                    <div key={d.key} className="p-3 flex flex-wrap items-center gap-2 text-xs">
                      <label className="flex items-center gap-2 flex-1 min-w-[180px] cursor-pointer">
                        <input type="checkbox" checked={Boolean(cur)} onChange={(e) => setDraft(d.key, e.target.checked ? { start: 1, end: Math.min(10, d.pool), level: 'all' } : null)} />
                        <span className="font-bold text-slate-800">{d.name}</span>
                        <span className="text-slate-400">({d.pool} charts)</span>
                      </label>
                      {cur && (
                        <>
                          <select value={level} onChange={(e) => setDraft(d.key, { level: e.target.value, start: 1, end: Math.min(cur.end, (d.pools && d.pools[e.target.value]) || d.pool) })} className={`${inputCls} w-28`}>
                            {(access.data.levels || [{ key: 'all', label: 'All levels' }]).map((l) => <option key={l.key} value={l.key} disabled={d.pools && !d.pools[l.key]}>{l.label}</option>)}
                          </select>
                          <span className="text-slate-500">Charts</span>
                          <input type="number" min={1} max={pool} value={cur.start} onChange={(e) => setDraft(d.key, { start: e.target.value })} className={`${inputCls} w-16`} />
                          <span className="text-slate-500">to</span>
                          <input type="number" min={1} max={pool} value={cur.end} onChange={(e) => setDraft(d.key, { end: e.target.value })} className={`${inputCls} w-16`} />
                          <span className="text-slate-400">of {pool}</span>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setAccess(null)} disabled={access.saving} className="px-4 py-2 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
                <button type="button" onClick={saveAccess} disabled={access.saving} className="px-4 py-2 rounded-xl text-xs font-bold bg-[#087f91] hover:bg-[#076b7a] text-white disabled:opacity-60 cursor-pointer">{access.saving ? 'Saving…' : 'Save access'}</button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
