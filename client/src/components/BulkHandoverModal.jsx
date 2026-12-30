import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Search, Users, X } from 'lucide-react';
import { handoverToTrainer } from '../services/api';

// Hand over many students, or whole batches, to one trainer (server: routes/bulkHandover.js)
//   1. who: search every student by name, mobile, email, ID, course or batch, or narrow to one trainer
//   2. to whom: a trainer, or one batch of that trainer   3. check what will happen, then confirm
const keyOf = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const idOf = (s) => String(s.studentId || s._id || '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const errOf = (e, fallback) => e?.response?.data?.error || fallback;
const btn = 'px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const field = 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-teal-600';
const NONE = '__none';
const SOME = '__selected';
const ALL = '__all';
const MAX = 500; // same limits as the server
const MAX_BATCHES = 60;
const AUTO_OPEN = 150; // a search with more students than this keeps the batches closed
const batchIdOf = (b) => String(b?._id || b?.id || '');
// Old batches that exist only as a name on the students have no record: their students move one by one
const isSaved = (b) => /^[a-f0-9]{24}$/i.test(batchIdOf(b));
const wordsOf = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
const hasAll = (text, words) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)); };
// "+91 98765 43210", "098765-43210" and "9876543210" are the same number
const mobileOf = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d; };
const running = (b) => !['Completed', 'Archived'].includes(b?.status);

export default function BulkHandoverModal({ students = [], batches = [], targetBatches = batches, trainers = [], selectedIds = [], onClose, onDone }) {
  const [from, setFrom] = useState(selectedIds.length ? SOME : ALL);
  const [picked, setPicked] = useState(() => new Set(selectedIds.map(String)));
  const [open, setOpen] = useState('');
  const [q, setQ] = useState('');
  const [to, setTo] = useState('');
  const [into, setInto] = useState('');
  const [tq, setTq] = useState('');
  const [openTrainer, setOpenTrainer] = useState('');
  const [choosing, setChoosing] = useState(true);
  const [note, setNote] = useState('');
  const [plan, setPlan] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const batchById = useMemo(() => new Map(batches.map((b) => [String(b._id || b.id || ''), b])), [batches]);
  const batchByKey = useMemo(() => new Map(batches.map((b) => [keyOf(b.batchName || b.name), b])), [batches]);
  const batchOf = (s) => batchById.get(String(s.batchId || '')) || batchByKey.get(keyOf(s.batchName)) || null;
  // Students of finished batches are done: nothing to hand over
  const usable = useMemo(() => students.filter((s) => idOf(s) && !(batchOf(s) && !running(batchOf(s)))), [students, batchById, batchByKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const trainerOf = (s) => { const b = batchOf(s); return String(b?.trainerId || s.trainerId || ''); };

  const nameById = new Map(trainers.map((t) => [String(t.trainerId || t.id), t.trainerName || t.name]));
  const sources = useMemo(() => {
    const m = new Map();
    usable.forEach((s) => { const t = trainerOf(s); if (!t) return; const r = m.get(t) || { id: t, name: '', n: 0 }; r.n += 1; r.name = r.name || nameById.get(t) || batchOf(s)?.trainerName || s.trainerName || 'Trainer'; m.set(t, r); });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [usable]); // eslint-disable-line react-hooks/exhaustive-deps
  const free = usable.filter((s) => !trainerOf(s));

  const groups = useMemo(() => {
    const chosen = new Set(selectedIds.map(String));
    const list = from === ALL ? usable : from === NONE ? free : from === SOME ? usable.filter((s) => chosen.has(idOf(s))) : from ? usable.filter((s) => trainerOf(s) === from) : [];
    const m = new Map();
    const sizes = new Map();
    usable.forEach((s) => { const b = batchOf(s); if (b) sizes.set(b, (sizes.get(b) || 0) + 1); });
    list.forEach((s) => {
      const b = batchOf(s);
      const k = b ? `b:${b._id || b.id}` : `n:${keyOf(s.batchName) || `${keyOf(s.course)}|${keyOf(s.batchTiming)}`}`;
      if (!m.has(k)) m.set(k, { key: k, batch: b, title: b?.batchName || s.batchName || [s.course || 'No course', s.batchTiming || 'no time yet'].join(' · '), students: [] });
      m.get(k).students.push(s);
    });
    // "Whole batch" needs everyone in it, not only the ones ticked on the page behind
    m.forEach((g) => { g.size = g.batch ? sizes.get(g.batch) : g.students.length; });
    return [...m.values()].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  }, [from, usable]); // eslint-disable-line react-hooks/exhaustive-deps

  const words = wordsOf(q);
  const mobile = /^[\d\s()+-]+$/.test(q.trim()) ? mobileOf(q) : '';
  const hit = (g, s) => (mobile.length >= 4 && mobileOf(s.phone).includes(mobile))
    || hasAll(`${s.name} ${s.studentId || ''} ${s.phone || ''} ${s.email || ''} ${s.course || ''} ${g.title}`, words);
  const shown = groups.map((g) => ({ ...g, students: words.length ? g.students.filter((s) => hit(g, s)) : g.students })).filter((g) => g.students.length);
  const found = shown.reduce((n, g) => n + g.students.length, 0);

  const inGroup = (g) => g.students.filter((s) => picked.has(idOf(s)));
  const isWhole = (g) => isSaved(g.batch) && g.students.length === g.size && inGroup(g).length === g.size;
  const whole = groups.filter(isWhole);
  const singles = groups.filter((g) => !isWhole(g)).flatMap(inGroup);
  const count = whole.reduce((n, g) => n + g.size, 0) + singles.length;
  const chosen = groups.flatMap(inGroup);
  // With a batch chosen everyone joins it, whole batches too
  const target = into ? targetBatches.find((b) => batchIdOf(b) === into) : null;
  const otherCourse = target ? chosen.filter((s) => s.course && String(s.batchId || '') !== into && keyOf(s.course) !== keyOf(target.course)) : [];
  const limit = count > MAX ? `Hand over up to ${MAX} students at a time.` : !into && whole.length > MAX_BATCHES ? `Hand over up to ${MAX_BATCHES} whole batches at a time.` : '';

  const change = (fn) => { setPlan(null); setError(''); fn(); };
  const setMany = (list, on) => change(() => setPicked((p) => { const n = new Set(p); list.forEach((s) => (on ? n.add(idOf(s)) : n.delete(idOf(s)))); return n; }));
  const pickSource = (v) => change(() => { setFrom(v); setPicked(new Set(v === SOME ? selectedIds.map(String) : [])); setQ(''); setOpen(''); if (v === to) { setTo(''); setInto(''); setChoosing(true); } });
  const pickTarget = (trainerId, batchId) => change(() => { setTo(trainerId); setInto(batchId); setChoosing(false); });
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [busy, onClose]);

  const send = async (dryRun) => {
    setBusy(true); setError('');
    try {
      const r = await handoverToTrainer({ toTrainerId: to, batchIds: into ? [] : whole.map((g) => batchIdOf(g.batch)), studentIds: (into ? chosen : singles).map(idOf), targetBatchId: into, note: note.trim(), dryRun });
      if (dryRun) setPlan(r); else { setResult(r); onDone?.(); }
    } catch (e) { setError(errOf(e, dryRun ? 'Could not check the handover. Try again.' : 'The handover did not finish. Close this, refresh the page and check the students before trying again.')); }
    setBusy(false);
  };

  const options = trainers.filter((t) => String(t.trainerId || t.id) !== from);
  const batchesBy = useMemo(() => {
    const m = new Map();
    targetBatches.filter((b) => b.trainerId && isSaved(b) && running(b)).forEach((b) => { const k = String(b.trainerId); m.set(k, [...(m.get(k) || []), b]); });
    m.forEach((list) => list.sort((a, b) => String(a.batchName).localeCompare(String(b.batchName), undefined, { numeric: true })));
    return m;
  }, [targetBatches]);
  const tWords = wordsOf(tq);
  // A search that fits the trainer shows all their batches; otherwise only the batches that fit
  const targets = options.map((t) => {
    const id = String(t.trainerId || t.id);
    const name = t.trainerName || t.name || 'Trainer';
    const branch = t.branchName || t.branch || '';
    const all = batchesBy.get(id) || [];
    const own = hasAll(`${name} ${branch}`, tWords);
    return { id, name, branch, group: t.group || 'Trainers', total: all.length, own, batches: own ? all : all.filter((b) => hasAll(`${name} ${branch} ${b.batchName} ${b.course} ${b.scheduledTime || ''} ${b.mode || ''}`, tWords)) };
  }).filter((t) => t.own || t.batches.length);
  const byGroup = [...new Set(targets.map((t) => t.group))];
  const toOption = options.find((t) => String(t.trainerId || t.id) === to);
  const toName = toOption?.trainerName || toOption?.name || '';
  const batchLine = (b) => [b.course, b.scheduledTime || b.timing, b.mode, plural(Number(b.enrolledCount) || 0, 'student')].filter(Boolean).join(' · ');
  const problems = (list) => list.length > 0 && (
    <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2.5 space-y-1">{list.map((s, i) => <div key={`${s.name}-${i}`} className="break-words"><b>{s.name}</b>: {s.reason}</div>)}</div>
  );

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Bulk handover">
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl text-slate-800 text-xs">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex items-start gap-2.5">
            <Users className="w-5 h-5 text-teal-700 mt-0.5 shrink-0" />
            <div><h3 className="text-sm font-extrabold text-slate-900">Bulk handover</h3><p className="text-slate-600 mt-0.5">Give many students, or whole batches, to one trainer.</p></div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer disabled:opacity-40"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          {error && <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold px-3 py-2.5">{error}</div>}

          {result ? (
            <div className="space-y-3">
              <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold px-3 py-3 text-sm">{plural(result.done, 'student')} handed over to {result.trainer.trainerName}</div>
              {result.failed.length > 0 && <><p className="font-bold text-rose-700">Not handed over:</p>{problems(result.failed)}</>}
              {problems(result.skipped)}
            </div>
          ) : plan ? (
            <div className="space-y-3">
              <p className="text-sm font-bold text-slate-900">{plan.students ? `${plural(plan.students, 'student')} will go to ${plan.trainer.trainerName}` : 'Nothing to hand over'}</p>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                {plan.plan.map((p) => (
                  <div key={`${p.kind}-${p.batchName}`} className="px-3 py-2.5 space-y-0.5">
                    <div className="font-bold break-words">{p.batchName} <span className="font-medium text-slate-600">({plural(p.students.length, 'student')})</span></div>
                    <div className="text-slate-600">{p.kind === 'batch' ? 'The whole batch moves. Its name, time and syllabus progress stay the same.' : p.kind === 'join' ? `Added to this batch of ${plan.trainer.trainerName}: ${[p.course, p.time].filter(Boolean).join(', ')}` : `New batch: ${p.course}, ${p.time}`}</div>
                    <div className="text-slate-600 break-words">{p.students.slice(0, 8).join(', ')}{p.students.length > 8 ? ` and ${p.students.length - 8} more` : ''}</div>
                    {p.clash && <div className="text-amber-800 font-semibold">Same time: {p.clash}</div>}
                  </div>
                ))}
              </div>
              {otherCourse.length > 0 && <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2.5 break-words"><b>{plural(otherCourse.length, 'student')}</b> now on {[...new Set(otherCourse.map((s) => s.course))].slice(0, 4).join(', ')} will change to the course of this batch: <b>{target.course}</b>.</div>}
              {problems(plan.skipped)}
            </div>
          ) : (
            <>
              <label className="block space-y-1"><span className="font-bold">Take students from</span>
                <select value={from} onChange={(e) => pickSource(e.target.value)} className={field}>
                  <option value={ALL}>All students ({usable.length})</option>
                  {selectedIds.length > 0 && <option value={SOME}>Students I selected ({selectedIds.length})</option>}
                  <option value={NONE}>Not allocated to a trainer yet ({free.length})</option>
                  <optgroup label="A trainer's students">{sources.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.n})</option>)}</optgroup>
                </select>
              </label>

              {from && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[220px]">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, mobile number, email, ID or batch" aria-label="Search students" className={`${field} pl-9`} />
                    </div>
                    <label className="flex items-center gap-2 font-bold cursor-pointer">
                      <input type="checkbox" disabled={!shown.length} checked={shown.length > 0 && shown.every((g) => g.students.every((s) => picked.has(idOf(s))))} onChange={(e) => setMany(shown.flatMap((g) => g.students), e.target.checked)} className="w-4 h-4 accent-teal-600" />{words.length ? `Select all found (${found})` : 'Select all'}
                    </label>
                  </div>
                  <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-200">
                    {shown.map((g) => {
                      const n = g.students.filter((s) => picked.has(idOf(s))).length;
                      const isOpen = open === g.key || (words.length > 0 && found <= AUTO_OPEN);
                      return (
                        <div key={g.key}>
                          <div className="flex items-center gap-2.5 px-3 py-2.5 bg-slate-50">
                            <input type="checkbox" aria-label={`Select ${g.title}`} checked={n === g.students.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < g.students.length; }} onChange={(e) => setMany(g.students, e.target.checked)} className="w-4 h-4 accent-teal-600" />
                            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(open === g.key ? '' : g.key)} className="flex-1 min-w-0 text-left cursor-pointer">
                              <span className="font-bold break-words">{g.title}</span>
                              <span className="block text-slate-600">{n ? `${n} of ` : ''}{plural(g.students.length, 'student')}{isWhole(g) ? ', whole batch' : ''}</span>
                            </button>
                            <span className="text-teal-800 font-bold shrink-0">{isOpen ? '' : 'Show'}</span>
                          </div>
                          {isOpen && g.students.map((s) => (
                            <label key={idOf(s)} className="flex items-center gap-2.5 pl-8 pr-3 py-2 hover:bg-slate-50 cursor-pointer">
                              <input type="checkbox" checked={picked.has(idOf(s))} onChange={(e) => setMany([s], e.target.checked)} className="w-4 h-4 accent-teal-600" />
                              <span className="min-w-0 flex-1"><b>{s.name}</b><span className="block text-slate-600 break-words">{[s.studentId, s.phone, s.email].filter(Boolean).join(' · ')}</span><span className="block text-slate-600 break-words">{[s.course, s.batchTiming, s.branch, batchOf(s)?.trainerName || s.trainerName].filter(Boolean).join(' · ')}</span></span>
                            </label>
                          ))}
                        </div>
                      );
                    })}
                    {!shown.length && <div className="px-3 py-6 text-center text-slate-600">{words.length ? 'No student matches.' : 'No students here.'}
                      {words.length > 0 && from !== ALL && <button type="button" onClick={() => change(() => { setFrom(ALL); setOpen(''); })} className="block mx-auto mt-2 font-bold text-teal-800 underline underline-offset-2 cursor-pointer">Search all students</button>}
                    </div>}
                  </div>
                </div>
              )}

              <div className="space-y-2" role="group" aria-label="Give them to">
                <span className="font-bold">Give them to</span>
                {to && !choosing ? (
                  <div className="flex items-start justify-between gap-3 rounded-xl border border-teal-600 bg-teal-50 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="font-bold break-words">{target ? target.batchName : toName}</div>
                      <div className="text-slate-700 break-words">{target ? `${toName} · ${batchLine(target)}` : 'No batch chosen: whole batches stay as they are, and single students join by course, time and mode.'}</div>
                      {target && <div className="text-slate-700 mt-0.5">Everyone selected joins this batch and takes its course and time.{whole.some((g) => batchIdOf(g.batch) !== into) ? ' A whole batch you selected will be left empty.' : ''}</div>}
                    </div>
                    <button type="button" onClick={() => { setChoosing(true); setOpenTrainer(to); }} className="font-bold text-teal-800 underline underline-offset-2 shrink-0 cursor-pointer">Change</button>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input type="search" value={tq} onChange={(e) => setTq(e.target.value)} placeholder="Search trainer, branch, batch, course or time" aria-label="Search trainers and batches" className={`${field} pl-9`} />
                    </div>
                    <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
                      {byGroup.map((g) => (
                        <div key={g}>
                          <div className="px-3 py-1.5 bg-slate-100 font-bold text-slate-700">{g}</div>
                          {targets.filter((t) => t.group === g).map((t) => {
                            const isOpen = openTrainer === t.id || (tWords.length > 0 && t.batches.length > 0);
                            return (
                              <div key={t.id} className="border-b border-slate-100">
                                <button type="button" aria-expanded={isOpen} onClick={() => setOpenTrainer(openTrainer === t.id ? '' : t.id)} className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-slate-50 cursor-pointer">
                                  <span className="min-w-0 break-words"><b>{t.name}</b>{t.branch ? `, ${t.branch}` : ''}</span>
                                  <span className="text-teal-800 font-bold shrink-0">{t.total ? `${t.total} batch${t.total === 1 ? '' : 'es'}` : 'No batch yet'}</span>
                                </button>
                                {isOpen && (
                                  <div className="pl-6 pr-3 pb-2.5 space-y-1.5">
                                    {t.batches.map((b) => (
                                      <button key={batchIdOf(b)} type="button" aria-pressed={into === batchIdOf(b)} onClick={() => pickTarget(t.id, batchIdOf(b))} className={`block w-full text-left rounded-lg border px-3 py-2 cursor-pointer hover:border-teal-600 hover:bg-teal-50 ${into === batchIdOf(b) ? 'border-teal-600 bg-teal-50' : 'border-slate-200'}`}>
                                        <span className="font-bold break-words">{b.batchName}</span>
                                        <span className="block text-slate-600 break-words">{batchLine(b)}</span>
                                      </button>
                                    ))}
                                    <button type="button" aria-pressed={to === t.id && !into} onClick={() => pickTarget(t.id, '')} className={`block w-full text-left rounded-lg border border-dashed px-3 py-2 cursor-pointer hover:border-teal-600 hover:bg-teal-50 ${to === t.id && !into ? 'border-teal-600 bg-teal-50' : 'border-slate-300'}`}>
                                      <span className="font-bold">Give to {t.name} without choosing a batch</span>
                                      <span className="block text-slate-600">Whole batches stay as they are. Single students join a batch of the same course, time and mode, or a new one is made.</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                      {!targets.length && <div className="px-3 py-6 text-center text-slate-600">No trainer or batch matches.</div>}
                    </div>
                  </>
                )}
              </div>
              <label className="block space-y-1"><span className="font-bold">Note for the trainer (optional)</span><input value={note} maxLength={500} onChange={(e) => change(() => setNote(e.target.value))} className={field} /></label>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-slate-200">
          {result ? <button type="button" onClick={onClose} className={`${btn} bg-[#00897b] text-white`}>Done</button> : plan ? (
            <>
              <button type="button" disabled={busy} onClick={() => setPlan(null)} className={`${btn} border border-slate-300 text-slate-700`}>Back</button>
              <button type="button" disabled={busy || !plan.students} onClick={() => send(false)} className={`${btn} bg-[#00897b] hover:bg-[#00796b] text-white`}>{busy ? 'Handing over…' : `Hand over ${plural(plan.students, 'student')}`}</button>
            </>
          ) : (
            <>
              <span className="mr-auto font-bold">{count ? `${plural(count, 'student')} selected` : ''}{limit && <span role="alert" className="block text-rose-700">{limit}</span>}</span>
              <button type="button" onClick={onClose} className={`${btn} border border-slate-300 text-slate-700`}>Cancel</button>
              <button type="button" disabled={busy || !count || !to || Boolean(limit)} onClick={() => send(true)} className={`${btn} bg-[#00897b] hover:bg-[#00796b] text-white inline-flex items-center gap-1.5`}>{busy ? 'Checking…' : 'Check handover'}<ArrowRight className="w-3.5 h-3.5" /></button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
