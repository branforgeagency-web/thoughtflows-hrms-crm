import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Timer, X } from 'lucide-react';
import { startTopicTest, getTopicAttempt, saveTopicAnswers, submitTopicTest } from '../../services/api';
import RichText from '../RichText';
import SolutionVoice from '../SolutionVoice';
import { Btn, IconBtn, LETTERS, Note, errOf, plural } from './ui';

// Take a topic test, or see a result. The server owns the clock and the marking; answers are
// saved as they are chosen, so a lost connection or a closed tab loses nothing.
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

export default function TopicTestPlayer({ testId, attemptId, title, info, running, onClose, onChanged }) {
  const [a, setA] = useState(null);
  const [answers, setAnswers] = useState({});
  const [at, setAt] = useState(0);
  const [left, setLeft] = useState(null);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const skew = useRef(0); // server clock − this device's clock
  const timer = useRef(null);
  const body = useRef(null);
  const now = useRef({ answers: {}, busy: false, retryAt: 0 });
  now.current.answers = answers;

  const show = useCallback((v) => {
    setA(v);
    if (v.status === 'in_progress') {
      skew.current = new Date(v.serverNow).getTime() - Date.now();
      setAnswers(Object.fromEntries(v.questions.map((q) => [q.id, q.choice])));
    }
  }, []);
  const begin = useCallback(async () => {
    setBusy(true); setError('');
    try { show(await startTopicTest(testId)); } catch (e) { setError(errOf(e)); }
    setBusy(false);
  }, [testId, show]);
  useEffect(() => {
    if (attemptId) getTopicAttempt(attemptId).then(show).catch((e) => setError(errOf(e)));
    else if (running) begin();
    return () => clearTimeout(timer.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (auto = false) => {
    if (now.current.busy) return;
    const empty = Object.values(now.current.answers).filter((x) => x < 0).length;
    if (!auto && !window.confirm(empty ? `${plural(empty, 'question')} not answered. Submit anyway?` : 'Submit your answers? You cannot change them afterwards.')) return;
    now.current.busy = true;
    clearTimeout(timer.current);
    setBusy(true); setError('');
    try {
      show(await submitTopicTest(a.id, now.current.answers));
      if (body.current) body.current.scrollTop = 0;
      onChanged?.();
    } catch (e) {
      now.current.retryAt = Date.now() + 5000;
      setError(`Could not submit: ${errOf(e)} ${auto ? 'Trying again…' : 'Check your connection and try again.'}`);
    }
    now.current.busy = false;
    setBusy(false);
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const taking = a?.status === 'in_progress';
  const timed = Boolean(a?.endsAt);
  useEffect(() => {
    if (!taking) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    if (!timed) return () => { window.removeEventListener('beforeunload', warn); };
    const tick = () => {
      const ms = new Date(a.endsAt).getTime() - (Date.now() + skew.current);
      setLeft(ms);
      if (ms <= 0 && Date.now() >= now.current.retryAt) submitRef.current(true);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => { clearInterval(t); window.removeEventListener('beforeunload', warn); };
  }, [taking, timed, a?.endsAt]);

  const choose = (id, k) => {
    const next = { ...answers, [id]: k };
    setAnswers(next); setSaved('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => saveTopicAnswers(a.id, next).then(() => setSaved('Saved')).catch(() => setSaved('Not saved yet. Check your connection')), 600);
  };
  const close = () => {
    if (busy) return;
    if (taking) {
      const msg = timed ? 'Leave the test? The time keeps running. You can continue before it ends.' : 'Leave the test? Your answers are saved and you can continue later.';
      if (!window.confirm(msg)) return;
      clearTimeout(timer.current);
      saveTopicAnswers(a.id, answers).catch(() => {});
    }
    onClose();
  };
  const q = taking ? a.questions[at] : null;
  const done = Object.values(answers).filter((x) => x >= 0).length;

  return (
    <div className="!m-0 fixed inset-0 z-[65] bg-slate-900/70 flex items-center justify-center p-2 sm:p-4" role="dialog" aria-modal="true" aria-label={a?.name || title || 'Test'}>
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[95vh] flex flex-col shadow-2xl text-slate-900">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <h3 className="text-base font-bold break-words min-w-0">{a?.name || title || 'Test'}{a && <span className="block text-xs font-normal text-slate-600">Attempt {a.number}</span>}</h3>
          <div className="flex items-center gap-2 shrink-0">
            {taking && timed && left !== null && <span role="timer" className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono font-bold text-sm ${left < 60000 ? 'bg-rose-50 text-rose-700' : 'bg-slate-100'}`}><Timer className="w-4 h-4" />{clock(left)}</span>}
            {taking && !timed && <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs bg-slate-100 text-slate-700"><Timer className="w-4 h-4" />No time limit</span>}
            <IconBtn label="Close" onClick={close} disabled={busy}><X className="w-5 h-5" /></IconBtn>
          </div>
        </div>
        <div ref={body} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <Note>{error}</Note>
          {!a && (!info || running) && !error && <p className="text-sm text-slate-600 text-center py-10">Loading…</p>}
          {!a && info && (!running || error) && (
            <div className="max-w-md mx-auto py-6 space-y-4">
              {info.instructions && <div><h4 className="text-sm font-bold">Instructions</h4><p className="text-sm text-slate-700 mt-1 whitespace-pre-line">{info.instructions}</p></div>}
              <ul className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl py-4 pr-4 pl-8 space-y-1.5 list-disc">
                <li>{plural(info.questions, 'multiple-choice question')}, {plural(info.totalMarks, 'mark')} in total</li>
                <li>{info.minutes ? `${plural(info.minutes, 'minute')}. The time runs from when you press Start and does not stop.` : 'No time limit. Take as much time as you need.'}</li>
                <li>Pass mark {info.passPct}%</li>
                {info.attemptsLeft !== null && !running && <li>{info.attemptsLeft === 1 ? 'This is your last attempt' : `${info.attemptsLeft} attempts left`}</li>}
                <li>{info.minutes ? 'Answers are saved as you choose. The test is submitted when the time is over.' : 'Answers are saved as you choose.'}</li>
              </ul>
              <Btn tone="main" className="w-full !py-3 !text-sm" disabled={busy} onClick={begin}>{busy ? 'Starting…' : running ? 'Continue test' : 'Start test'}</Btn>
            </div>
          )}
          {q && (
            <>
              <div className="flex flex-wrap gap-1.5">{a.questions.map((x, i) => <button key={x.id} type="button" aria-label={`Question ${i + 1}${answers[x.id] >= 0 ? ', answered' : ''}`} aria-current={i === at} onClick={() => setAt(i)} className={`w-8 h-8 rounded-lg text-xs font-bold border cursor-pointer ${i === at ? 'bg-teal-700 text-white border-teal-700' : answers[x.id] >= 0 ? 'bg-emerald-50 text-emerald-800 border-emerald-300' : 'bg-white text-slate-600 border-slate-300'}`}>{i + 1}</button>)}</div>
              <div className="border border-slate-200 rounded-xl p-4 space-y-4">
                <div className="text-xs font-bold text-slate-600">Question {at + 1} of {a.questions.length} · {plural(q.marks, 'mark')}</div>
                <RichText html={q.q} className="text-sm font-semibold" />
                <div className="space-y-2" role="radiogroup" aria-label="Options">
                  {q.options.map((o, k) => (
                    <button key={k} type="button" role="radio" aria-checked={answers[q.id] === k} disabled={busy} onClick={() => choose(q.id, k)} className={`w-full text-left px-4 py-3 rounded-xl border text-sm flex items-start gap-3 cursor-pointer ${answers[q.id] === k ? 'bg-teal-50 border-teal-700' : 'bg-white border-slate-300 hover:border-slate-500'}`}>
                      <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${answers[q.id] === k ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700'}`}>{LETTERS[k]}</span><RichText html={o} as="span" />
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          {a?.status === 'submitted' && <AttemptResult a={a} />}
        </div>
        {q && (
          <div className="px-4 sm:px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <Btn disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</Btn>
            <span className="text-xs text-slate-600" role="status">{done} of {a.questions.length} answered{saved ? ` · ${saved}` : ''}</span>
            <div className="flex gap-2">{at < a.questions.length - 1 && <Btn onClick={() => setAt(at + 1)}>Next</Btn>}<Btn tone="main" disabled={busy} onClick={() => submit(false)}>{busy ? 'Submitting…' : 'Submit test'}</Btn></div>
          </div>
        )}
      </div>
    </div>
  );
}

// What an attempt's result shows. The server leaves out whatever is not released to the student
const HELD = { passed: 'The answers open after you pass, or after your last attempt.', score: 'The academy shows only the score of this test.' };
export function AttemptResult({ a, staff = false }) {
  const your = staff ? 'student\'s answer' : 'your answer';
  if (a.release === 'hidden') return <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center"><div className="text-base font-bold">Test submitted</div><p className="text-sm text-slate-700 mt-1">The academy has not released the result yet.</p></div>;
  return (
    <>
      <div className={`rounded-xl border p-5 text-center ${a.passed ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
        <div className="text-3xl font-black">{a.score}/{a.maxScore}</div>
        <div className="text-sm font-bold mt-1">{a.pct}% · {a.passed ? 'Passed' : `Not passed yet. Pass mark ${a.passPct}%`}</div>
        <div className="text-xs text-slate-700 mt-1">{a.correct} of {a.total} answers correct</div>
        {a.autoSubmitted && <div className="text-xs text-slate-700 mt-1">Submitted automatically when the time was over.</div>}
      </div>
      {!a.questions && HELD[a.release] && <p className="text-sm text-slate-600 text-center">{HELD[a.release]}</p>}
      {(a.questions || []).map((x, i) => (
        <div key={x.id} className="border border-slate-200 rounded-xl p-4 space-y-3 text-sm">
          <div className="flex items-start justify-between gap-3"><div className="flex gap-1.5 font-semibold min-w-0"><span>{i + 1}.</span><RichText html={x.q} /></div><b className={`text-xs shrink-0 ${x.correct ? 'text-emerald-700' : 'text-rose-700'}`}>{x.correct ? 'Correct' : x.choice < 0 ? 'Not answered' : 'Wrong'}{x.marks > 1 ? ` · ${x.correct ? x.marks : 0}/${x.marks}` : ''}</b></div>
          <ul className="space-y-1.5">
            {x.options.map((o, k) => (
              <li key={k} className={`px-3 py-2 rounded-lg border ${k === x.answer ? 'bg-emerald-50 border-emerald-300' : k === x.choice ? 'bg-rose-50 border-rose-300' : 'border-slate-200'}`}>
                <div className="flex gap-1.5"><b>{LETTERS[k]}.</b><RichText html={o} as="span" className="flex-1" />{k === x.answer ? <b className="text-xs text-emerald-800 shrink-0">Correct answer{k === x.choice ? `, ${your}` : ''}</b> : k === x.choice && <b className="text-xs text-rose-700 shrink-0">{staff ? 'Student\'s answer' : 'Your answer'}</b>}</div>
                {k !== x.answer && x.whyWrong[k] && <div className="text-xs text-slate-700 mt-1 flex gap-1"><b className="shrink-0">Why it is wrong:</b><RichText html={x.whyWrong[k]} /></div>}
              </li>
            ))}
          </ul>
          {x.rationale && <div className="bg-slate-50 border border-slate-200 rounded-lg p-3"><b className="text-xs">Explanation</b><RichText html={x.rationale} className="text-sm text-slate-800 mt-1" /></div>}
          {(x.rationale || x.whyWrong.some(Boolean)) && <SolutionVoice question={{ source: 'attempt', id: a.id, index: x.id }} solution={x.rationale} />}
        </div>
      ))}
    </>
  );
}
