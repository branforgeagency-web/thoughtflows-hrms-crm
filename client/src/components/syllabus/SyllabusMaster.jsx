import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ExternalLink, Plus, Send, Trash2, Upload, X } from 'lucide-react';
import { getSyllabusMasters, saveSyllabusMaster, sendSyllabusMaster, deleteSyllabusMaster } from '../../services/api';
import { readSheetFile } from '../staffdesk/sheetReader';
import { MARKS, defaultPlans, masterFromSheets, matchPlans, planDays, planLabel, planTotals, sameSession, sessionsOfPlan } from '../../utils/syllabusPlan';
import { Btn, IconBtn, Loading, Note, errOf, field, plural } from '../courses/ui';

// Course Master: the academy's Excel plan as a screen. Every session is written once, each course
// column says Yes, a slot, or blank, and day numbers and totals follow. "Send to course drafts"
// writes the chosen portal courses' drafts; publishing stays in Course Syllabus.
const MARK_CLS = { Yes: 'bg-emerald-50 border-emerald-300 text-emerald-900', 'CPC batch': 'bg-sky-50 border-sky-300 text-sky-900', 'Fresher slot': 'bg-amber-50 border-amber-300 text-amber-900', 'CPT slot': 'bg-violet-50 border-violet-300 text-violet-900', 'After class': 'bg-slate-100 border-slate-300 text-slate-800', '': 'bg-white border-slate-200 text-slate-500' };
const MARK_HELP = [['Yes', 'in the regular batch, gets a day number'], ['CPC batch', 'joined with the ongoing CPC batch'], ['Fresher slot', 'parallel batch, freshers only (A1, A2 …)'], ['CPT slot', 'parallel or last (C1, C2 …)'], ['After class', 'after class hours, no day number']];
const blank = () => ({ name: '', columns: [], sessions: [], plans: [] });
let nextKey = 1;
const keyed = (m) => ({ ...m, sessions: m.sessions.map((s) => ({ ...s, k: s.k || nextKey++ })) });
const small = 'px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-600';

export default function SyllabusMaster({ courseChoices = [], onSent, onOpenCourse, onDirty }) {
  const [list, setList] = useState(null);
  const [m, setM] = useState(null); // the master being edited
  const [dirty, setDirtyState] = useState(false);
  const [open, setOpen] = useState({});
  const [detail, setDetail] = useState(0); // session with its details open
  const [msg, setMsg] = useState(null); // { tone, text }
  const [sent, setSent] = useState([]);
  const [busy, setBusy] = useState('');
  const file = useRef(null);
  const setDirty = useCallback((v) => { setDirtyState(v); onDirty?.(v); }, [onDirty]);

  const load = useCallback(async (id) => {
    try {
      const all = await getSyllabusMasters();
      setList(all);
      const pick = all.find((x) => x._id === id) || all[0] || null;
      setM(pick && keyed({ ...pick, plans: matchPlans(pick, pick.plans) }));
      setDirty(false);
    } catch (e) { setList((l) => l || []); setMsg({ tone: 'error', text: errOf(e) }); }
  }, [setDirty]);
  useEffect(() => { load(); return () => onDirty?.(false); }, [load, onDirty]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (fn) => {
    setM((old) => { const next = fn(old); return { ...next, plans: matchPlans(next, next.plans) }; });
    setDirty(true); setSent([]);
  };
  const setSession = (k, patch) => change((x) => ({ ...x, sessions: x.sessions.map((s) => (s.k === k ? { ...s, ...patch } : s)) }));
  const leave = () => !dirty || window.confirm('You have unsaved changes. Leave without saving?');

  // ---- numbers ----
  const plans = useMemo(() => (m ? m.plans.map((p) => {
    const sessions = sessionsOfPlan(m, p);
    return { ...p, label: planLabel(m, p), sessions, totals: planTotals(sessions) };
  }) : []), [m]);
  // Day of every session in every course column (a column counts all its slots, as the sheet does)
  const days = useMemo(() => (m ? m.columns.map((column) => {
    const sessions = sessionsOfPlan(m, { column, fresher: true });
    const labels = planDays(sessions);
    return new Map(sessions.map((s, i) => [s.k, labels[i]]));
  }) : []), [m]);
  const modules = useMemo(() => {
    const out = [];
    (m?.sessions || []).forEach((s) => { const g = out.find((x) => x.name.toLowerCase() === s.module.toLowerCase()); if (g) g.items.push(s); else out.push({ name: s.module, items: [s] }); });
    return out;
  }, [m]);

  // ---- actions ----
  const upload = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setMsg(null); setBusy('upload');
    try {
      const got = masterFromSheets(await readSheetFile(f));
      const old = m?._id ? m : null;
      const removed = old ? old.sessions.filter((s) => !got.sessions.some((x) => sameSession(x, s))) : [];
      if (old && !window.confirm(`Replace the sessions of "${old.name}" with this file? It has ${plural(got.sessions.length, 'row')} for ${got.columns.join(', ')}.${removed.length ? ` ${plural(removed.length, 'row')} of the present list ${removed.length === 1 ? 'is' : 'are'} not in the file.` : ''} Nothing is saved until you click Save.`)) { setBusy(''); return; }
      const next = { ...(old || blank()), name: old?.name || got.sheet, columns: got.columns, sessions: got.sessions };
      setM(keyed({ ...next, plans: matchPlans(next, old?.plans || defaultPlans(next)) }));
      setDirty(true); setSent([]); setOpen({});
      setMsg({ tone: got.warnings.length ? 'warn' : 'ok', text: [`${f.name}: ${plural(got.sessions.length, 'row')} read for ${got.columns.join(', ')}. Check the totals below, then Save.`, ...got.warnings.slice(0, 8), got.warnings.length > 8 ? `… and ${got.warnings.length - 8} more` : ''].filter(Boolean).join('\n') });
    } catch (err) { setMsg({ tone: 'error', text: err.message }); }
    setBusy('');
  };
  const save = async () => {
    setBusy('save'); setMsg(null);
    try {
      const saved = await saveSyllabusMaster({ id: m._id, rev: m.rev, name: m.name, columns: m.columns, plans: m.plans, sessions: m.sessions.map(({ k, ...s }) => s) });
      await load(saved._id);
      setMsg({ tone: 'ok', text: 'Saved. The courses change only after you send this to their drafts and publish.' });
    } catch (e) { setMsg({ tone: 'error', text: errOf(e) }); }
    setBusy('');
  };
  const send = async () => {
    const n = m.plans.reduce((t, p) => t + p.courses.length, 0);
    if (!window.confirm(`Write this syllabus into the draft of ${plural(n, 'course')}? An unpublished draft there is replaced. Trainers and students see nothing until you publish.`)) return;
    setBusy('send'); setMsg(null);
    try {
      const r = await sendSyllabusMaster(m._id);
      setSent(r.courses);
      setMsg({ tone: 'ok', text: `Drafts are ready for ${plural(r.courses.length, 'course')}. Open each one to check and publish it.` });
      onSent?.();
    } catch (e) { setMsg({ tone: 'error', text: errOf(e) }); }
    setBusy('');
  };
  const remove = async () => {
    if (!window.confirm(`Delete the master list "${m.name}"? Course syllabuses already sent or published stay as they are.`)) return;
    setBusy('delete');
    try { await deleteSyllabusMaster(m._id); await load(); setMsg({ tone: 'ok', text: 'The master list is deleted.' }); } catch (e) { setMsg({ tone: 'error', text: errOf(e) }); }
    setBusy('');
  };
  const move = (s, dir) => change((x) => {
    const l = [...x.sessions];
    const group = l.filter((o) => o.module.toLowerCase() === s.module.toLowerCase());
    const other = group[group.findIndex((o) => o.k === s.k) + dir];
    if (!other) return x;
    const a = l.findIndex((o) => o.k === s.k), b = l.findIndex((o) => o.k === other.k);
    [l[a], l[b]] = [l[b], l[a]];
    return { ...x, sessions: l };
  });
  const addSession = (module, subject) => {
    const s = { module: module.trim(), subject: subject.trim() };
    if (s.module.length < 2 || !s.subject) return false;
    if (m.sessions.some((x) => sameSession(x, s))) { setMsg({ tone: 'error', text: 'That session is already in this module.' }); return false; }
    change((x) => {
      const l = [...x.sessions];
      const last = l.map((o) => o.module.toLowerCase()).lastIndexOf(s.module.toLowerCase());
      l.splice(last < 0 ? l.length : last + 1, 0, { ...s, k: nextKey++, topics: '', hours: 2, days: 1, kind: '', ppt: '', fresherOnly: false, marks: x.columns.map(() => '') });
      return { ...x, sessions: l };
    });
    setOpen((o) => ({ ...o, [s.module.toLowerCase()]: true }));
    return true;
  };
  const addColumn = (name) => {
    const c = name.trim();
    if (!c) return false;
    if (m.columns.some((x) => x.toLowerCase() === c.toLowerCase())) { setMsg({ tone: 'error', text: 'That course is already in this list.' }); return false; }
    change((x) => ({ ...x, columns: [...x.columns, c], sessions: x.sessions.map((s) => ({ ...s, marks: [...x.columns.map((_, i) => s.marks[i] || ''), ''] })) }));
    return true;
  };
  const removeColumn = (i) => {
    if (!window.confirm(`Remove ${m.columns[i]} from this master list?`)) return;
    change((x) => ({ ...x, columns: x.columns.filter((_, c) => c !== i), sessions: x.sessions.map((s) => ({ ...s, marks: s.marks.filter((_, c) => c !== i) })) }));
  };
  const setCourses = (plan, courses) => change((x) => ({ ...x, plans: x.plans.map((p) => (p.column === plan.column && p.fresher === plan.fresher ? { ...p, courses } : p)) }));

  if (!list) return <Loading>Loading the Course Master…</Loading>;
  const picker = <input ref={file} type="file" accept=".xlsx,.xlsm,.csv" className="hidden" onChange={upload} aria-label="Excel file" />;
  const UploadBtn = <Btn tone={m ? 'light' : 'main'} disabled={Boolean(busy)} onClick={() => file.current.click()}><Upload className="w-4 h-4" />{busy === 'upload' ? 'Reading…' : 'Upload Excel'}</Btn>;

  if (!m) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 font-montserrat">
        {picker}
        <h3 className="text-lg font-extrabold text-slate-900">One session list for several courses</h3>
        <p className="text-sm text-slate-600 max-w-xl mx-auto">Upload your session plan. Each session is kept once, and every course takes it or leaves it. Day numbers and totals are worked out for you.</p>
        <Note tone={msg?.tone}>{msg?.text}</Note>
        <div className="flex justify-center gap-2">{UploadBtn}<Btn onClick={() => { setM(blank()); setDirty(true); }}>Start with an empty list</Btn></div>
      </div>
    );
  }

  const used = new Set(m.plans.flatMap((p) => p.courses));
  const chosen = used.size;
  return (
    <div className="space-y-4 font-montserrat text-slate-900">
      {picker}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-end gap-3">
        {list.length > 1 && (
          <label className="text-xs font-bold text-slate-700">Master list
            <select value={m._id || ''} onChange={(e) => { if (leave()) { setMsg(null); setSent([]); load(e.target.value); } }} className={`${field} mt-1`}>
              {!m._id && <option value="">New list</option>}
              {list.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
            </select>
          </label>
        )}
        <label className="text-xs font-bold text-slate-700 flex-1 min-w-[200px]">Name
          <input value={m.name} maxLength={80} placeholder="e.g. Inpatient courses" onChange={(e) => { const name = e.target.value; change((x) => ({ ...x, name })); }} className={`${field} mt-1`} />
        </label>
        {UploadBtn}
        {m._id && <Btn onClick={() => { if (leave()) { setM(blank()); setDirty(true); setMsg(null); setSent([]); } }}><Plus className="w-4 h-4" />New list</Btn>}
        {m._id && <Btn tone="danger" disabled={Boolean(busy)} onClick={remove}><Trash2 className="w-4 h-4" />Delete</Btn>}
      </div>
      <Note tone={msg?.tone}>{msg?.text}</Note>
      {sent.length > 0 && (
        <div className="flex flex-wrap gap-2">{sent.map((c) => <Btn key={c.course} onClick={() => { if (leave()) onOpenCourse?.(c.course); }}>Check and publish {c.course}<span className="font-semibold text-slate-500">{c.modules}</span></Btn>)}</div>
      )}

      {/* The syllabuses this list makes */}
      {plans.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
          {plans.map((p) => {
            const t = p.totals;
            const parts = [[t.batch, 'regular batch'], [t.cpc, 'with CPC batch'], [t.anatomy, 'anatomy'], [t.cpt, 'CPT']].filter(([n]) => n);
            return (
              <section key={p.label} className="bg-white border border-slate-200 rounded-2xl p-4" aria-label={p.label}>
                <div className="flex items-baseline justify-between gap-3">
                  <h4 className="text-sm font-extrabold">{p.label}</h4>
                  <span className="text-sm font-extrabold tabular-nums whitespace-nowrap">{plural(t.total, 'session')}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{parts.map(([n, w]) => `${n} ${w}`).join(' + ') || 'No sessions marked yet'}</p>
                <p className="mt-1 text-xs text-slate-600">{t.hours} class hours. {t.total} class days at one a day{t.twoADay < t.total ? `, ${t.twoADay} at two a day after day 15` : ''}.{t.afterDays ? ` Then ${plural(t.afterDays, 'day')} of revision and exams.` : ''}</p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {p.courses.map((c) => <span key={c} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg bg-teal-50 border border-teal-200 text-xs font-bold text-teal-900">{c}<button type="button" aria-label={`Remove ${c}`} onClick={() => setCourses(p, p.courses.filter((x) => x !== c))} className="p-0.5 rounded hover:bg-teal-100 cursor-pointer"><X className="w-3.5 h-3.5" /></button></span>)}
                  <select value="" aria-label={`Portal course for ${p.label}`} onChange={(e) => e.target.value && setCourses(p, [...p.courses, e.target.value])} className={`${small} !text-xs max-w-full`}>
                    <option value="">{p.courses.length ? 'Add another portal course' : 'Choose the portal course'}</option>
                    {courseChoices.filter((c) => !used.has(c)).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* The sessions */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          {MARK_HELP.map(([k, t]) => <span key={k}><b className={`inline-block px-1.5 py-0.5 rounded border mr-1 ${MARK_CLS[k]}`}>{k}</b>{t}</span>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700">Courses</span>
          {m.columns.map((c, i) => <span key={c} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg border border-slate-200 text-xs font-bold">{c}<button type="button" aria-label={`Remove ${c}`} onClick={() => removeColumn(i)} className="p-0.5 rounded text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-3.5 h-3.5" /></button></span>)}
          <AddLine fields={[['Add a course, e.g. COC', 40]]} onAdd={addColumn} />
        </div>
        {modules.map((g, gi) => {
          const key = g.name.toLowerCase();
          const isOpen = open[key] ?? gi === 0;
          return (
            <section key={key} className={`rounded-xl border ${isOpen ? 'border-teal-200' : 'border-slate-200'}`}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))} className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left cursor-pointer">
                <span className="flex-1 min-w-[160px] text-sm font-bold">{g.name}</span>
                {m.columns.map((c, i) => { const n = g.items.filter((s) => s.marks[i]).length; return <span key={c} className={`text-xs font-semibold tabular-nums ${n ? 'text-slate-700' : 'text-slate-400'}`}>{c} {n || '–'}</span>; })}
                <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && (
                <div className="border-t border-slate-100 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-slate-600">
                      <th className="px-4 py-2 font-bold min-w-[240px]">Session</th>
                      {m.columns.map((c) => <th key={c} className="px-2 py-2 font-bold w-[130px]">{c}</th>)}
                      <th className="w-[130px]"><span className="sr-only">Change</span></th>
                    </tr></thead>
                    <tbody>
                      {g.items.map((s, si) => (
                        <React.Fragment key={s.k}>
                          <tr className="border-t border-slate-100 align-top">
                            <td className="px-4 py-2">
                              <button type="button" aria-expanded={detail === s.k} onClick={() => setDetail(detail === s.k ? 0 : s.k)} className="text-left font-semibold leading-snug hover:text-teal-800 cursor-pointer">{s.subject}</button>
                              <div className="text-xs text-slate-600">{[s.hours ? `${s.hours} hrs` : s.days > 1 ? `${s.days} days` : '', s.kind, s.fresherOnly && 'Freshers only'].filter(Boolean).join(' · ')}{s.ppt && <a href={s.ppt} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-0.5 font-semibold text-teal-800 underline">PPT<ExternalLink className="w-3 h-3" /></a>}</div>
                            </td>
                            {m.columns.map((c, i) => (
                              <td key={c} className="px-2 py-2">
                                <select value={s.marks[i] || ''} aria-label={`${c}: ${s.subject}`} onChange={(e) => { const v = e.target.value; setSession(s.k, { marks: m.columns.map((_, x) => (x === i ? v : s.marks[x] || '')) }); }} className={`w-full px-1.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer focus:outline-none focus:border-teal-600 ${MARK_CLS[s.marks[i] || '']}`}>
                                  <option value="">Not taken</option>
                                  {MARKS.map((k) => <option key={k} value={k}>{k}</option>)}
                                </select>
                                <div className="mt-0.5 px-1 text-xs font-semibold text-slate-600 tabular-nums">{/^(With|After)/.test(days[i]?.get(s.k) || '') ? '' : days[i]?.get(s.k)}</div>
                              </td>
                            ))}
                            <td className="px-2 py-2 whitespace-nowrap text-right">
                              <IconBtn label="Move up" disabled={si === 0} onClick={() => move(s, -1)}><ArrowUp className="w-4 h-4" /></IconBtn>
                              <IconBtn label="Move down" disabled={si === g.items.length - 1} onClick={() => move(s, 1)}><ArrowDown className="w-4 h-4" /></IconBtn>
                              <IconBtn label={`Remove ${s.subject}`} onClick={() => { if (window.confirm(`Remove "${s.subject}" from every course in this list?`)) change((x) => ({ ...x, sessions: x.sessions.filter((o) => o.k !== s.k) })); }}><Trash2 className="w-4 h-4" /></IconBtn>
                            </td>
                          </tr>
                          {detail === s.k && (
                            <tr><td colSpan={m.columns.length + 2} className="px-4 pb-4">
                              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-bold text-slate-700">
                                <label className="col-span-2">Session name<input value={s.subject} maxLength={110} onChange={(e) => setSession(s.k, { subject: e.target.value })} className={`${field} mt-1 font-normal`} /></label>
                                <label>Hours (0 = not a class)<input type="number" min="0" max="24" step="0.5" value={s.hours} onChange={(e) => setSession(s.k, { hours: Number(e.target.value) || 0 })} className={`${field} mt-1 font-normal`} /></label>
                                <label>Days it takes<input type="number" min="1" max="90" value={s.days} onChange={(e) => setSession(s.k, { days: Math.max(1, Math.round(Number(e.target.value) || 1)) })} className={`${field} mt-1 font-normal`} /></label>
                                <label className="col-span-2 md:col-span-4">Topics covered<textarea rows={3} maxLength={2000} value={s.topics} onChange={(e) => setSession(s.k, { topics: e.target.value })} className={`${field} mt-1 font-normal`} /></label>
                                <label>Session type<input value={s.kind} maxLength={40} placeholder="Teaching, Hands-on" onChange={(e) => setSession(s.k, { kind: e.target.value })} className={`${field} mt-1 font-normal`} /></label>
                                <label className="md:col-span-2">PPT link (seen only here)<input value={s.ppt} maxLength={500} placeholder="https://" onChange={(e) => setSession(s.k, { ppt: e.target.value })} className={`${field} mt-1 font-normal`} /></label>
                                <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={s.fresherOnly} onChange={(e) => setSession(s.k, { fresherOnly: e.target.checked })} />Freshers only</label>
                              </div>
                            </td></tr>
                          )}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                  <div className="px-4 py-3 border-t border-slate-100"><AddLine fields={[[`Add a session to ${g.name}`, 110]]} onAdd={(t) => addSession(g.name, t)} /></div>
                </div>
              )}
            </section>
          );
        })}
        <div className="rounded-xl border border-dashed border-slate-300 p-3"><AddLine fields={[['New module, e.g. Compliance', 45], ['Its first session', 110]]} onAdd={addSession} /></div>
      </div>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-2 bg-white border border-slate-200 shadow-md rounded-xl px-4 py-3">
        <span className="mr-auto text-sm font-semibold text-slate-700">{dirty ? 'You have unsaved changes' : chosen ? `Saved. Ready for ${plural(chosen, 'course')}` : 'Saved. Choose the portal courses to send it to'}</span>
        {dirty && <Btn disabled={Boolean(busy)} onClick={() => { if (window.confirm('Discard your changes?')) { setMsg(null); load(m._id); } }}>Discard</Btn>}
        <Btn tone={dirty ? 'main' : 'light'} disabled={!dirty || Boolean(busy)} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</Btn>
        <Btn tone={dirty ? 'light' : 'main'} disabled={dirty || !chosen || Boolean(busy)} onClick={send}><Send className="w-4 h-4" />{busy === 'send' ? 'Sending…' : 'Send to course drafts'}</Btn>
      </div>
    </div>
  );
}

function AddLine({ fields, onAdd }) {
  const [v, setV] = useState(() => fields.map(() => ''));
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (onAdd(...v)) setV(fields.map(() => '')); }} className="flex flex-wrap gap-2">
      {fields.map(([label, max], i) => <input key={i} value={v[i]} maxLength={max} aria-label={label} placeholder={label} onChange={(e) => { const t = e.target.value; setV((o) => o.map((x, c) => (c === i ? t : x))); }} className={`${small} min-w-[190px] flex-1`} />)}
      <Btn type="submit" disabled={v.some((x) => !x.trim())}><Plus className="w-4 h-4" />Add</Btn>
    </form>
  );
}
