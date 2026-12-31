import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, CheckCircle2, ChevronDown, ChevronRight, Circle, FileQuestion, FileText, Lock, Play } from 'lucide-react';
import { getMyCourses, getMyCourse, openMyContent, saveContentProgress } from '../../services/api';
import ContentViewer from './ContentViewer';
import TopicTestPlayer from './TopicTestPlayer';
import { Bar, Btn, Loading, Note, Tabs, dayText, errOf, feeText, plural, sizeText, timeText } from './ui';

// Student Portal → My Courses: course cards → subjects → topics → Study Materials · Videos · Test
const LOCKED = { suspended: () => 'Paused by the academy. Ask your trainer or the office.', expired: (c) => `Your access ended on ${dayText(c.expiresOn)}. Ask the office to extend it.`, upcoming: (c) => `Opens on ${dayText(c.startsOn)}`, fee: (c) => `${feeText(c.opensAt)}. You have paid ${c.paidPct}% so far.` };
// inTests: shown on the Test Series page. onState({ count, open }) tells that page what is here
export default function MyCourses({ course = '', inTests = false, onState }) {
  const [list, setList] = useState(null);
  const [openId, setOpenId] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => getMyCourses().then((d) => { setList(d); setError(''); }).catch((e) => setError(errOf(e))), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (list) onState?.({ count: list.length, open: Boolean(openId) }); }, [list, openId, onState]);

  if (openId) return <Course id={openId} onBack={() => { setOpenId(''); load(); }} />;
  if (error && !list) return <div className="space-y-3"><Note>{error}</Note><Btn onClick={load}>Try again</Btn></div>;
  if (!list) return <Loading>Loading your courses…</Loading>;
  if (!list.length && inTests) return null;
  if (!list.length) return <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center"><BookOpen className="w-8 h-8 text-teal-600 mx-auto" /><h3 className="text-base font-bold text-slate-900 mt-3">No course here yet</h3><p className="text-sm text-slate-600 mt-1">{`The academy has not published ${course ? `the ${course} course` : 'your course'} here yet. It appears by itself, and its folders open as you pay your course fee.`}</p></div>;
  return (
    <div className="space-y-4 max-w-6xl pb-12">
      <Note>{error}</Note>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {list.map((c) => (c.status === 'active' ? (
          <button key={c.id} type="button" onClick={() => setOpenId(c.id)} className="text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-5 cursor-pointer flex flex-col">
            {c.packageName && <span className="text-xs font-semibold text-teal-800 break-words">{c.packageName}</span>}
            <span className="text-base font-extrabold text-slate-900 break-words">{c.name}</span>
            {c.description && <span className="text-sm text-slate-600 mt-1 line-clamp-2">{c.description}</span>}
            <span className="text-xs text-slate-600 mt-2 mb-4">{[c.duration, plural(c.subjects, 'subject'), plural(c.topicsTotal, 'topic'), c.expiresOn ? `open until ${dayText(c.expiresOn)}` : ''].filter(Boolean).join(' · ')}</span>
            <span className="mt-auto w-full"><Bar pct={c.pct} label={`Progress in ${c.name}`} /><span className="flex justify-between text-xs mt-1.5"><span className="text-slate-600">{c.topicsDone} of {c.topicsTotal} completed</span><b className="text-slate-900">{c.pct}%</b></span></span>
            <span className="mt-3 text-xs font-bold text-teal-800">{c.pct === 100 ? 'Open course' : c.topicsDone ? 'Continue' : 'Start course'}</span>
          </button>
        ) : (
          <div key={c.id} className="bg-slate-50 border border-slate-200 rounded-2xl p-5"><div className="flex items-start gap-2"><Lock className="w-4 h-4 text-slate-500 mt-1 shrink-0" /><span className="text-base font-extrabold text-slate-700 break-words min-w-0">{c.name}</span></div><p className="text-sm text-slate-600 mt-2">{LOCKED[c.status]?.(c)}</p></div>
        )))}
      </div>
    </div>
  );
}

const about = (t) => {
  const n = (k) => t.contents.filter((c) => c.kind === k).length;
  return [n('pdf') ? plural(n('pdf'), 'PDF') : '', n('video') ? plural(n('video'), 'video') : '', t.test ? 'Test' : ''].filter(Boolean).join(' · ') || 'Content will be added soon';
};
function Course({ id, onBack }) {
  const [c, setC] = useState(null);
  const [open, setOpen] = useState({});
  const [topicId, setTopicId] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => getMyCourse(id).then((d) => { setC(d); setError(''); }).catch((e) => setError(errOf(e))), [id]);
  useEffect(() => { load(); }, [load]);
  if (!c) return <div className="space-y-3"><Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />My Courses</Btn>{error ? <><Note>{error}</Note><Btn onClick={load}>Try again</Btn></> : <Loading>Opening your course…</Loading>}</div>;

  const all = c.modules.flatMap((m) => m.topics.filter((t) => !t.locked).map((t) => ({ t, m })));
  const locked = c.modules.flatMap((m) => m.topics.filter((t) => t.locked));
  const nextStep = locked.length ? Math.min(...locked.map((t) => t.opensAt)) : 0;
  const at = all.findIndex((x) => x.t.id === topicId);
  if (at >= 0) {
    const go = (i) => { setTopicId(all[i].t.id); setOpen((o) => ({ ...o, [all[i].m.id]: true })); window.scrollTo?.({ top: 0 }); };
    return <Topic key={topicId} topic={all[at].t} subject={all[at].m.name} error={error} onChanged={load} onBack={() => { setTopicId(''); load(); }} onPrev={at > 0 ? () => go(at - 1) : null} onNext={at < all.length - 1 ? () => go(at + 1) : null} />;
  }
  const next = all.find((x) => x.t.countable && !x.t.completed);
  return (
    <div className="space-y-4 max-w-5xl pb-12">
      <Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />My Courses</Btn>
      <Note>{error}</Note>
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0"><h2 className="text-lg font-bold text-slate-900 break-words">{c.name}</h2>{c.description && <p className="text-sm text-slate-600 mt-1 whitespace-pre-line">{c.description}</p>}{(c.duration || c.expiresOn) && <p className="text-xs text-slate-600 mt-1">{[c.duration, c.expiresOn ? `open until ${dayText(c.expiresOn)}` : ''].filter(Boolean).join(' · ')}</p>}</div>
          <div className="text-right"><div className="text-3xl font-extrabold text-slate-900">{c.pct}%</div><div className="text-sm text-slate-600">{c.topicsDone} of {plural(c.topicsTotal, 'topic')} completed</div></div>
        </div>
        <Bar pct={c.pct} label="Course progress" className="mt-4" />
        <div className="flex flex-wrap items-center justify-between gap-3 mt-3"><p className="text-xs text-slate-600">A topic is completed when you pass its test. Without a test: when you have opened all its PDFs and watched its videos.</p>{next && <Btn tone="main" onClick={() => { setTopicId(next.t.id); setOpen({ ...open, [next.m.id]: true }); }}>{c.topicsDone ? 'Continue' : 'Start'}: {next.t.name}</Btn>}</div>
      </div>
      {nextStep > 0 && <Note tone="warn">{`You have paid ${c.paidPct}% of your course fee. ${nextStep >= 100 ? 'The locked folders open when it is fully paid.' : `More folders open at ${nextStep}%, and all of them when it is fully paid.`}`}</Note>}
      {!c.modules.length && <p className="text-sm text-slate-600">Subjects will be added soon.</p>}
      {c.modules.map((m) => {
        const isOpen = open[m.id] ?? m.id === (next?.m.id || c.modules[0].id);
        const count = m.topics.filter((t) => t.countable);
        const done = count.filter((t) => t.completed).length;
        return (
          <section key={m.id} className={`bg-white border rounded-2xl ${isOpen ? 'border-teal-300' : 'border-slate-200'}`}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [m.id]: !isOpen })} className="w-full flex items-center gap-3 px-4 py-3.5 text-left cursor-pointer">
              {isOpen ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />}
              <span className="flex-1 min-w-0 text-sm font-bold text-slate-900 break-words">{m.name}</span>
              <span className={`text-xs font-semibold shrink-0 ${count.length && done === count.length ? 'text-emerald-700' : 'text-slate-600'}`}>{count.length ? `${done} of ${count.length} completed` : plural(m.topics.length, 'topic')}</span>
            </button>
            {isOpen && (
              <ul className="border-t border-slate-100 divide-y divide-slate-100">
                {m.topics.map((t) => (t.locked ? (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-3 bg-slate-50">
                    <Lock className="w-5 h-5 text-slate-500 shrink-0" aria-label="Locked" />
                    <span className="flex-1 min-w-0"><span className="block text-sm font-semibold text-slate-700 break-words">{t.name}</span><span className="block text-xs text-slate-600">{feeText(t.opensAt)}{t.best !== null && <b> · Your best score so far {t.best}%</b>}</span></span>
                  </li>
                ) : (
                  <li key={t.id}><button type="button" onClick={() => { setOpen({ ...open, [m.id]: true }); setTopicId(t.id); }} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 cursor-pointer">
                    {t.completed ? <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-label="Completed" /> : <Circle className="w-5 h-5 text-slate-400 shrink-0" aria-label="Not completed" />}
                    <span className="flex-1 min-w-0"><span className="block text-sm font-semibold text-slate-900 break-words">{t.name}</span><span className="block text-xs text-slate-600">{about(t)}{t.running ? <b className="text-amber-800"> · Test running</b> : t.best !== null && <b className={t.completed ? 'text-emerald-700' : 'text-amber-800'}> · Best {t.best}%</b>}</span></span>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button></li>
                )))}
                {!m.topics.length && <li className="px-4 py-3 text-sm text-slate-600">Topics will be added soon.</li>}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Topic({ topic: t, subject, error, onChanged, onBack, onPrev, onNext }) {
  const pdfs = t.contents.filter((c) => c.kind === 'pdf');
  const videos = t.contents.filter((c) => c.kind === 'video');
  const [tab, setTab] = useState(t.running || (!pdfs.length && !videos.length) ? 'test' : pdfs.length ? 'pdf' : 'video');
  const [view, setView] = useState(null);
  const [test, setTest] = useState(null); // { testId } to take · { attemptId } to see a result
  const files = tab === 'pdf' ? pdfs : videos;
  const x = t.test;
  return (
    <div className="space-y-4 max-w-5xl pb-12">
      <Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />All topics</Btn>
      <Note>{error}</Note>
      <div className="bg-white border border-slate-200 rounded-2xl">
        <div className="px-4 sm:px-6 pt-5 pb-3 flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-semibold text-slate-600 break-words">{subject}</p><h2 className="text-lg font-bold text-slate-900 break-words">{t.name}</h2></div>{t.completed && <span className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="w-4 h-4" />Completed</span>}</div>
        <div className="px-2 sm:px-4"><Tabs label={t.name} value={tab} onChange={setTab} list={[['pdf', 'Study Materials', pdfs.length], ['video', 'Videos', videos.length], ['test', 'Test']]} /></div>
        <div className="p-4 sm:p-6">
          {tab !== 'test' && !files.length && <p className="text-sm text-slate-600 text-center py-8">{tab === 'pdf' ? 'No study materials here yet.' : 'This topic has no videos.'}</p>}
          {tab !== 'test' && files.length > 0 && (
            <ul className="space-y-2.5">
              {files.map((c) => (
                <li key={c.id} className="border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
                  {tab === 'pdf' ? <FileText className="w-6 h-6 text-rose-600 shrink-0" /> : <Play className="w-6 h-6 text-teal-700 shrink-0" />}
                  <div className="flex-1 min-w-[170px]">
                    <div className="text-sm font-bold text-slate-900 break-words">{c.title}</div>
                    {c.description && <p className="text-xs text-slate-700 mt-0.5 whitespace-pre-line break-words">{c.description}</p>}
                    <div className="text-xs text-slate-600 mt-0.5">{[tab === 'pdf' ? sizeText(c.fileSize) : timeText(c.durationSec), tab === 'pdf' ? (c.allowDownload ? 'can be downloaded' : 'view only') : ''].filter(Boolean).join(' · ')}{c.done ? <b className="text-emerald-700"> · {tab === 'pdf' ? 'Opened' : 'Watched'}</b> : c.pct > 0 && <b className="text-amber-800"> · {c.pct}% watched</b>}</div>
                  </div>
                  <Btn tone={c.done ? 'light' : 'main'} aria-label={`${tab === 'pdf' ? 'Open' : 'Play'} ${c.title}`} onClick={() => setView(c)}>{tab === 'pdf' ? 'Open' : c.pct > 0 && !c.done ? 'Continue' : 'Play'}</Btn>
                </li>
              ))}
            </ul>
          )}
          {tab === 'test' && !x && <p className="text-sm text-slate-600 text-center py-8">The test of this topic is not open yet.</p>}
          {tab === 'test' && x && (
            <div className="border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
              <FileQuestion className="w-6 h-6 text-indigo-600 shrink-0" />
              <div className="flex-1 min-w-[180px]"><div className="text-sm font-bold text-slate-900 break-words">{x.name}</div><div className="text-xs text-slate-600 mt-0.5">{plural(x.questions, 'question')} · {plural(x.totalMarks, 'mark')} · {x.minutes ? `${x.minutes} min` : 'No time limit'} · pass {x.passPct}%{t.attemptsLeft !== null ? ` · ${plural(t.attemptsLeft, 'attempt')} left` : ''}</div></div>
              {(t.running || t.attemptsLeft !== 0) && <Btn tone={t.completed && !t.running ? 'light' : 'main'} onClick={() => setTest({ testId: x.id, title: x.name, info: { ...x, attemptsLeft: t.attemptsLeft }, running: t.running })}>{t.running ? 'Continue test' : t.attempts.length ? 'Take again' : 'Take test'}</Btn>}
            </div>
          )}
          {tab === 'test' && t.attempts.length > 0 && (
            <div className="mt-4"><h3 className="text-xs font-extrabold text-slate-700">Your attempts</h3>
              <ul className="mt-1.5 border border-slate-200 rounded-xl divide-y divide-slate-100">{t.attempts.map((a) => <li key={a.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><span className="font-semibold">Attempt {a.number}</span><span className="text-xs text-slate-600">{dayText(a.submittedAt)}</span>{a.hidden ? <span className="ml-auto text-xs text-slate-600">Result not released yet</span> : <><b className={`text-xs ${a.passed ? 'text-emerald-700' : 'text-rose-700'}`}>{a.score}/{a.maxScore} · {a.pct}% · {a.passed ? 'Passed' : 'Not passed'}</b><button type="button" onClick={() => setTest({ attemptId: a.id })} className="ml-auto text-xs font-bold text-teal-800 underline underline-offset-2 cursor-pointer">See result</button></>}</li>)}</ul>
            </div>
          )}
        </div>
      </div>
      <div className="flex justify-between gap-2"><Btn disabled={!onPrev} onClick={onPrev}>Previous topic</Btn><Btn disabled={!onNext} onClick={onNext}>Next topic</Btn></div>
      {view && <ContentViewer item={view} open={openMyContent} save={saveContentProgress} onClose={() => { setView(null); onChanged(); }} />}
      {test && <TopicTestPlayer key={test.attemptId || test.testId} {...test} onChanged={onChanged} onClose={() => { setTest(null); onChanged(); }} />}
    </div>
  );
}
