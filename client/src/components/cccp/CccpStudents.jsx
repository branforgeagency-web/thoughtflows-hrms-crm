import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import PaginationBar from '../PaginationBar';
import { getCccpExamStudents, getCccpFromTraining, getCccpReadyStudents } from '../../services/api';
import { effectiveStage } from '../../utils/placement';
import { studentReadiness, trainerSaysReady, inr, pctOrNull, feeBalance, trainerExamApproval, examFeeState, isCertified, examStageOf, courseCodeOf } from '../../utils/cccpStudents';

// Student tables of the CCCP dashboard. Each one asks the server for a single page.

// One page of rows. The old page stays on screen (dimmed) while the next one loads;
// `tick` changes when student data changed somewhere, and refreshes quietly.
function usePage(fetchPage, filters, tick, firstLimit = 10) {
  const [data, setData] = useState({ items: [], total: 0, pages: 1 });
  const [limit, setLimit] = useState(firstLimit);
  const [state, setState] = useState('loading');
  const key = JSON.stringify(filters) + limit;
  const [at, setAt] = useState({ key, page: 1 });
  const page = at.key === key ? at.page : 1; // any new filter starts at page 1
  const run = useRef(0);
  const shown = useRef('');
  const load = useCallback(async () => {
    const mine = ++run.current;
    const want = `${key}|${page}`;
    if (shown.current !== want) setState('loading');
    try {
      const r = await fetchPage({ ...filters, page, limit });
      if (mine !== run.current) return;
      shown.current = want;
      setData(r);
      setState('ok');
      if (page > r.pages) setAt({ key, page: r.pages });
    } catch (e) {
      if (mine === run.current) setState(e?.response?.data?.error || 'Could not load the students.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, page]);
  useEffect(() => { load(); }, [load, tick]);
  useEffect(() => () => { run.current += 1; }, []);
  const bar = (
    <PaginationBar page={page} totalPages={data.pages} totalCount={data.total} limit={limit} loading={state === 'loading'} itemLabel="students"
      onPageChange={(p) => setAt({ key, page: p })} onLimitChange={setLimit} />
  );
  return { data, setData, state, load, bar };
}

// Typing waits a moment before it searches
function useTyped() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 350); return () => clearTimeout(t); }, [text]);
  return [text, setText, q];
}

const EmptyRow = ({ cols, state, load, text }) => (
  <tr><td colSpan={cols} className="py-12 text-center text-slate-500 text-xs">
    {state === 'loading' ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading students…</span>
      : state === 'ok' ? text : <span className="text-rose-700 font-semibold">{state} <button type="button" onClick={load} className="underline">Try again</button></span>}
  </td></tr>
);

// Stage cards above the table: the count of each stage, and a click shows only those students
const STAGE_CARDS = [
  { key: '', label: 'All students', hint: 'Whole pool', dot: 'bg-[#102a45]' },
  { key: 'Interested', label: 'Interested', hint: 'In training', dot: 'bg-slate-400' },
  { key: 'Payment Pending', label: 'Payment Pending', hint: 'Fee follow-up', dot: 'bg-amber-500' },
  { key: 'Exam-ready', label: 'Exam-ready', hint: 'Book the exam', dot: 'bg-teal-500' },
  { key: 'Voucher Booked', label: 'Voucher Booked', hint: 'Exam booked', dot: 'bg-sky-500' },
  { key: 'Exam Written', label: 'Exam Written', hint: 'Result awaited', dot: 'bg-indigo-500' },
  { key: 'Not Cleared', label: 'Not Cleared', hint: 'Needs a retake', dot: 'bg-rose-500' },
  { key: 'Certified', label: 'Certified', hint: 'To placement', dot: 'bg-emerald-500' }
];
const STAGE_TONE = {
  Certified: 'bg-emerald-50 text-emerald-700', 'Exam-ready': 'bg-teal-50 text-teal-700', 'Voucher Booked': 'bg-sky-50 text-sky-700', 'Exam Written': 'bg-indigo-50 text-indigo-700',
  'Payment Pending': 'bg-amber-50 text-amber-800', 'Not Cleared': 'bg-rose-50 text-rose-700'
};

export function CertificationPool({ total, stages, tick, onUpdateExam, onForward }) {
  const [text, setText, q] = useTyped();
  const [stageFilter, setStageFilter] = useState('');
  const { data, setData, state, load, bar } = usePage(getCccpExamStudents, { q, stage: stageFilter }, tick);
  const update = async (id, examStatus, certified) => {
    if (await onUpdateExam(id, examStatus, certified)) setData((d) => ({ ...d, items: d.items.map((x) => ((x._id === id || x.studentId === id) ? { ...x, examStatus, certified } : x)) }));
  };
  const act = 'inline-flex items-center justify-center h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors';
  const th = 'py-3 px-4 text-left text-xs font-semibold text-slate-500 whitespace-nowrap';
  const Fact = ({ label, value, good }) => (
    <span className="whitespace-nowrap">{label} <b className={value === null ? 'font-normal text-slate-400' : good === undefined ? 'text-slate-800' : good ? 'text-emerald-700' : 'text-rose-700'}>{value === null ? '—' : `${value}%`}</b></span>
  );
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Filter by stage" className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
        {STAGE_CARDS.map((c) => {
          const count = c.key ? stages[c.key] || 0 : total;
          const on = stageFilter === c.key;
          return (
            <button key={c.label} type="button" aria-pressed={on} onClick={() => setStageFilter(c.key)}
              className={`rounded-2xl border p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${on ? 'bg-[#102a45] border-[#102a45]' : 'bg-white border-slate-200 hover:border-slate-400'}`}>
              <span className={`flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${on ? 'text-white' : 'text-slate-600'}`}><span className={`w-2 h-2 rounded-full shrink-0 ${on ? 'bg-teal-300' : c.dot}`} />{c.label}</span>
              <span className={`block mt-2 text-2xl font-black tabular-nums leading-none ${on ? 'text-white' : count ? 'text-slate-900' : 'text-slate-300'}`}>{count.toLocaleString('en-IN')}</span>
              <span className={`block mt-1.5 text-[11px] ${on ? 'text-slate-300' : 'text-slate-500'}`}>{c.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">{stageFilter || 'All students'} <span className="ml-1 text-sm font-medium text-slate-500 tabular-nums">{data.total.toLocaleString('en-IN')}</span></h2>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input aria-label="Search students" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, TF ID, mobile, course, trainer"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:border-teal-500" />
          </div>
        </div>
        <div className="overflow-x-auto" aria-busy={state === 'loading'}>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200"><tr>
              <th className={th}>Student</th><th className={th}>Course</th><th className={th}>Training</th><th className={th}>Readiness</th><th className={th}>Fees</th><th className={th}>Stage</th><th className={`${th} text-right sticky right-0 bg-slate-50`}>Next step</th>
            </tr></thead>
            <tbody className={`divide-y divide-slate-100 text-slate-700 ${state === 'loading' ? 'opacity-50' : ''}`}>
              {!data.items.length && <EmptyRow cols={7} state={state} load={load} text={q || stageFilter ? 'No students found here.' : 'No student records found.'} />}
              {data.items.map((st) => {
                const id = st._id || st.studentId;
                const stage = examStageOf(st);
                const code = courseCodeOf(st);
                const score = studentReadiness(st);
                const ready = trainerSaysReady(st) || (score ?? 0) >= 80 || isCertified(st);
                const att = pctOrNull(st.attendancePct);
                const approval = trainerExamApproval(st);
                const due = feeBalance(st);
                const examFee = examFeeState(st);
                const canBook = ['Interested', 'Exam-ready', 'Not Cleared'].includes(stage);
                return (
                  <tr key={id} className="group hover:bg-slate-50 align-top">
                    <td className="py-3 px-4 min-w-[170px]"><div className="font-bold text-slate-900">{st.name}</div><div className="mt-0.5 text-xs text-slate-500">{st.studentId}</div></td>
                    <td className="py-3 px-4 min-w-[130px] max-w-[210px]"><div className="line-clamp-2" title={st.course || ''}>{st.course?.split('—')[0]?.trim() || '—'}</div></td>
                    <td className="py-3 px-4 min-w-[210px]">
                      <div title={st.batchName || ''}>{st.trainerName || <span className="text-slate-400">No trainer yet</span>}</div>
                      <div className="mt-0.5 flex gap-3 text-xs text-slate-500">
                        <Fact label="Attendance" value={att} good={att === null ? undefined : att >= 80} />
                        <Fact label="Syllabus" value={st.syllabusCompleted ? 100 : pctOrNull(st.syllabusProgressPct)} />
                        <Fact label="Test" value={pctOrNull(st.assessmentScore)} />
                      </div>
                    </td>
                    <td className="py-3 px-4 min-w-[120px]" title={st.trainerRecommendation ? `Trainer: ${st.trainerRecommendation}` : ''}>
                      <div className={`font-bold ${score === null && !ready ? 'text-slate-400 !font-medium' : ready ? 'text-emerald-700' : 'text-amber-700'}`}>{score === null ? (ready ? 'Ready' : 'Not assessed') : `${score}%`}</div>
                      {score !== null && <div className="mt-0.5 text-xs text-slate-500">{ready ? 'Ready' : 'Needs revision'}</div>}
                    </td>
                    <td className="py-3 px-4 min-w-[140px]">
                      <div className={`font-semibold ${due > 0 ? 'text-amber-700' : 'text-slate-700'}`}>{due > 0 ? `${inr(due)} pending` : 'Course fee paid'}</div>
                      <div className="mt-0.5 text-xs text-slate-500">{examFee === 'Due' ? <span className="font-semibold text-rose-700">Exam fee due</span> : `Exam fee ${examFee === 'Paid' ? 'paid' : 'included'}`}</div>
                      <div className="text-xs text-slate-500">HR {st.hrName || '—'}</div>
                    </td>
                    <td className="py-3 px-4"><span className={`inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-xs font-bold ${STAGE_TONE[stage] || 'bg-slate-100 text-slate-700'}`}>{stage}</span></td>
                    <td className="py-3 px-4 text-right sticky right-0 bg-white group-hover:bg-slate-50">
                      <div className="flex justify-end gap-1.5">
                        {canBook && <button type="button" className={`${act} bg-white text-[#102a45] border-slate-300 hover:bg-slate-100`} onClick={() => update(id, `${code} Exam Booked`, st.certified || 'Non-certified')}>Book {code} exam</button>}
                        {stage === 'Payment Pending' && <span className="text-xs text-slate-500 whitespace-nowrap">HR collects the fee</span>}
                        {stage === 'Voucher Booked' && <button type="button" className={`${act} bg-white text-[#102a45] border-slate-300 hover:bg-slate-100`} onClick={() => update(id, `${code} Exam Written`, st.certified || 'Non-certified')}>Mark written</button>}
                        {stage === 'Exam Written' && <>
                          <button type="button" className={`${act} bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700`} onClick={() => update(id, 'Cleared', `${code} Certified ✓`)}>Cleared</button>
                          <button type="button" className={`${act} bg-white text-rose-700 border-rose-200 hover:bg-rose-50`} onClick={() => update(id, `${code} Not Cleared`, 'Non-certified')}>Not cleared</button>
                        </>}
                        {stage === 'Certified' && <button type="button" disabled={!st.studentId} className={`${act} bg-white text-[#102a45] border-slate-300 hover:bg-slate-100 disabled:opacity-50`} onClick={() => onForward(st)}>Send to placement</button>}
                      </div>
                      {canBook && approval !== 'Approved' && <div className={`mt-1 text-xs whitespace-nowrap ${approval === 'Declined' ? 'text-rose-700 font-semibold' : 'text-slate-500'}`} title={st.examTrainerNotes || ''}>{approval === 'Declined' ? 'Trainer declined the exam' : 'Trainer approval pending'}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {bar}
      <p className="text-xs text-slate-500">Training details come from the trainer's saved evaluations. Exam status and certification are saved on the student record, so HR and the Student portal show the same.</p>
    </div>
  );
}

// Placement desk: trained students not yet mapped to a company
export function ReadyFromTraining({ tick, onMap }) {
  const [text, setText, q] = useTyped();
  const { data, state, load, bar } = usePage(getCccpReadyStudents, { q }, tick);
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900 tracking-tight">Ready from Training · {data.total.toLocaleString('en-IN')} not yet mapped</h3>
          <p className="text-[11px] text-slate-500">Attendance, mock, readiness & trainer verdict come from the Training dashboard; resume, video intro & preferred locations from the Student portal; branch & HR from the admission.</p>
        </div>
        <input aria-label="Search students" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search name, course, branch, trainer, location…"
          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs w-64 focus:outline-none focus:border-purple-400" />
      </div>
      <div className="overflow-x-auto border border-slate-100 rounded-xl" aria-busy={state === 'loading'}>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-100">
            <tr>
              <th className="py-2.5 px-3">Student</th>
              <th className="py-2.5 px-3">Branch · HR</th>
              <th className="py-2.5 px-3">Trainer · batch</th>
              <th className="py-2.5 px-3">Att · Mock · Readiness</th>
              <th className="py-2.5 px-3">Trainer verdict</th>
              <th className="py-2.5 px-3">Resume · Video</th>
              <th className="py-2.5 px-3">Preferred locations · skills</th>
              <th className="py-2.5 px-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className={`divide-y divide-slate-100 text-slate-700 ${state === 'loading' ? 'opacity-50' : ''}`}>
            {!data.items.length && <EmptyRow cols={8} state={state} load={load} text={q ? 'No students match this search.' : 'No trained students waiting for a company right now.'} />}
            {data.items.map((st) => {
              const stage = effectiveStage(st);
              const readiness = studentReadiness(st);
              const att = pctOrNull(st.attendancePct);
              const mock = pctOrNull(st.mockScore);
              const badge = (v) => (v === 'Approved' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : v === 'Needs Revision' ? 'bg-rose-50 text-rose-700 border-rose-200' : v ? 'bg-sky-50 text-sky-700 border-sky-200' : 'bg-slate-50 text-slate-400 border-slate-200');
              return (
                <tr key={st._id || st.studentId} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-900">{st.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono">{st.studentId} · {st.course?.split('—')[0]?.trim() || st.course}</div>
                    <span className="text-[9.5px] font-black px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">{isCertified(st) ? 'CERTIFIED · ' : ''}{stage >= 2 ? 'PLACEMENT READY' : 'TRAINER READY'}</span>
                  </td>
                  <td className="py-2.5 px-3"><div className="font-semibold">{st.branch || st.location || '—'}</div><div className="text-[10px] text-slate-400">HR: {st.hrName || '—'}</div></td>
                  <td className="py-2.5 px-3"><div className="font-semibold">{st.trainerName || '—'}</div><div className="text-[10px] text-slate-400 truncate max-w-[160px]">{st.batchName || ''}</div></td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                      <span className={`px-1.5 py-0.5 rounded ${att === null ? 'bg-slate-50 text-slate-400' : att >= 80 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>Att {att === null ? '—' : `${att}%`}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">Mock {mock === null ? '—' : `${mock}%`}</span>
                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">Ready {readiness === null ? '—' : `${readiness}%`}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px]">
                    <div className="font-semibold">{st.jobReadyStatus || st.trainerRecommendation || '—'}</div>
                    {st.readinessFeedback && <div className="text-[10px] text-slate-400 line-clamp-2 max-w-[180px]" title={st.readinessFeedback}>{st.readinessFeedback}</div>}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-col gap-1 text-[10px] font-bold">
                      <span className={`px-1.5 py-0.5 rounded border w-fit ${badge(st.resumeStatus)}`}>Resume: {st.resumeStatus || 'Not sent'}</span>
                      <span className={`px-1.5 py-0.5 rounded border w-fit ${badge(st.videoIntroStatus)}`}>Video: {st.videoIntroStatus || 'Not sent'}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px] max-w-[200px]">
                    <div className="truncate" title={(st.preferredLocations || []).join(', ')}>{(st.preferredLocations || []).length ? st.preferredLocations.join(', ') : '—'}</div>
                    <div className="text-[10px] text-slate-400 truncate" title={(st.skills || []).map((k) => (typeof k === 'string' ? k : k?.name)).join(', ')}>{(st.skills || []).map((k) => (typeof k === 'string' ? k : k?.name)).filter(Boolean).join(', ')}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => onMap(st)}
                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-xs cursor-pointer"
                    >
                      Map to company →
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {bar}
    </div>
  );
}

// Home: finished training, waiting to be mapped to a company
export function FromTrainingTable({ tick, onMap, onOpen }) {
  const { data, state, load, bar } = usePage(getCccpFromTraining, {}, tick);
  const th = 'py-2.5 px-3 font-bold text-slate-600 whitespace-nowrap';
  return (
    <section className="bg-white rounded-2xl border border-emerald-200 p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-extrabold tracking-wider text-emerald-700 uppercase">From Training</div>
          <h3 className="font-bold text-slate-900">{state === 'loading' && !data.total ? 'Students' : `${data.total.toLocaleString('en-IN')} student${data.total === 1 ? '' : 's'}`} ready for placement mapping</h3>
        </div>
        <button type="button" onClick={onOpen} className="text-xs font-semibold text-white bg-emerald-600 px-3 py-2 rounded-lg hover:bg-emerald-700 whitespace-nowrap">Open placements</button>
      </div>
      <div className="overflow-x-auto border border-slate-100 rounded-xl" aria-busy={state === 'loading'}>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-100"><tr>
            <th className={th}>Student</th><th className={th}>TF ID</th><th className={th}>Course</th><th className={th}>Trainer</th><th className={th}>Trainer verdict</th><th className={th}>Attendance</th><th className={th}>Readiness</th><th className={`${th} text-right`}>Action</th>
          </tr></thead>
          <tbody className={`divide-y divide-slate-100 text-slate-700 ${state === 'loading' ? 'opacity-50' : ''}`}>
            {!data.items.length && <EmptyRow cols={8} state={state} load={load} text="No students are waiting right now." />}
            {data.items.map((st) => {
              const r = studentReadiness(st);
              const att = pctOrNull(st.attendancePct);
              return (
                <tr key={st._id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-bold text-slate-900">{st.name}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{st.studentId}</td>
                  <td className="py-2.5 px-3">{st.course?.split('—')[0]?.trim() || '—'}</td>
                  <td className="py-2.5 px-3">{st.trainerName || '—'}</td>
                  <td className="py-2.5 px-3">{st.trainerRecommendation || (st.syllabusCompleted ? 'Syllabus complete' : 'Exam approved')}</td>
                  <td className={`py-2.5 px-3 font-semibold ${att === null ? 'text-slate-400' : att >= 80 ? 'text-emerald-700' : 'text-rose-700'}`}>{att === null ? '—' : `${att}%`}</td>
                  <td className={`py-2.5 px-3 font-bold ${r === null ? 'text-slate-400' : r >= 80 ? 'text-emerald-600' : 'text-amber-600'}`}>{r === null ? '—' : `${r}%`}</td>
                  <td className="py-2.5 px-3 text-right"><button type="button" onClick={() => onMap(st)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 whitespace-nowrap">Map to company</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {bar}
    </section>
  );
}

// Home: the students behind a certification stage
export function ExamStageList({ stage }) {
  const { data, state, load, bar } = usePage(getCccpExamStudents, { stage }, 0);
  return (
    <div className="space-y-3">
      <div className={`p-4 bg-slate-50/80 rounded-2xl border border-slate-100 space-y-2 max-h-[45vh] overflow-y-auto ${state === 'loading' ? 'opacity-60' : ''}`}>
        {!data.items.length && <p className="text-sm text-slate-500 py-4 text-center">{state === 'loading' ? 'Loading students…' : state === 'ok' ? 'Nothing here yet.' : <>{state} <button type="button" className="underline" onClick={load}>Try again</button></>}</p>}
        {data.items.map((st) => (
          <div key={st._id} className="bg-white border border-slate-100 rounded-xl px-3 py-2 text-xs">
            <div className="font-bold text-slate-800">{st.name}</div>
            <div className="text-slate-500">{st.studentId} · {st.course || ''}</div>
          </div>
        ))}
      </div>
      {bar}
    </div>
  );
}

// Search box that picks one student (Map Student to Company)
export function StudentPicker({ value, onChange }) {
  const [text, setText, q] = useTyped();
  const [rows, setRows] = useState([]);
  const [state, setState] = useState('');
  useEffect(() => {
    if (value || q.length < 2) { setRows([]); setState(''); return undefined; }
    let live = true;
    setState('Searching…');
    getCccpExamStudents({ q, limit: 15 }).then((r) => { if (live) { setRows(r.items); setState(r.items.length ? '' : 'No student found'); } }).catch(() => { if (live) setState('Could not search. Try again.'); });
    return () => { live = false; };
  }, [q, value]);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-purple-200 bg-purple-50/50 text-sm font-medium text-slate-800">
        <span className="truncate">{value.name} · {value.studentId}</span>
        <button type="button" aria-label="Choose another student" onClick={() => { onChange(null); setText(''); }} className="p-1 rounded-md text-slate-500 hover:bg-white"><X className="w-3.5 h-3.5" /></button>
      </div>
    );
  }
  return (
    <div className="relative">
      <input autoFocus aria-label="Search student" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type name, TF ID or mobile"
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-sm text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500" />
      {(state || rows.length > 0) && (
        <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
          {state && <p className="px-3 py-2.5 text-xs text-slate-500">{state}</p>}
          {rows.map((st) => (
            <button key={st._id} type="button" onClick={() => onChange(st)} className="block w-full text-left px-3 py-2 text-xs hover:bg-slate-50 border-b border-slate-100 last:border-0">
              <span className="block font-bold text-slate-800">{st.name}</span><span className="block text-slate-500">{[st.studentId, st.course, st.branch].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Student names for the follow-up "Who" box, looked up as the user types
export function StudentNameOptions({ q: typed }) {
  const [names, setNames] = useState([]);
  useEffect(() => {
    const q = String(typed || '').trim();
    if (q.length < 2 || q.includes(' · ')) return undefined;
    let live = true;
    const t = setTimeout(() => getCccpExamStudents({ q, limit: 15 }).then((r) => { if (live) setNames(r.items.map((st) => `${st.name} · ${st.studentId}`)); }).catch(() => {}), 350);
    return () => { live = false; clearTimeout(t); };
  }, [typed]);
  return names.map((n) => <option key={n} value={n} />);
}
