import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, DoorOpen, LifeBuoy, Plus, RefreshCw, Shuffle, Trash2, X } from 'lucide-react';
import { useRoomContext } from '@livekit/components-react';
import EngagementReport from '../EngagementReport';
import { liveRoom } from '../../services/api';
import { nameOf, sendData, useData } from './meetingUtils';

const blue = 'rounded-lg bg-[#0b5cff] px-3 py-2 text-sm font-bold hover:bg-[#0a50dd] disabled:opacity-40';
const grey = 'rounded-lg bg-[#33383f] px-3 py-2 text-xs font-bold hover:bg-[#424850] disabled:opacity-40';
const field = 'w-full rounded-lg bg-[#33383f] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-[#0b5cff]';

export function PanelHead({ title, onClose }) {
  return (
    <div className="flex items-center justify-between px-3 py-3">
      <h2 className="text-sm font-bold">{title}</h2>
      <button type="button" onClick={onClose} aria-label={`Close ${title}`} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10"><X className="h-4 w-4" /></button>
    </div>
  );
}

// Answers with bars
export function PollResults({ poll }) {
  const all = Math.max(1, poll.answers || 0);
  return (
    <ul className="space-y-1.5">
      {poll.options.map((o, i) => {
        const pct = Math.round(((poll.counts?.[i] || 0) / all) * 100);
        const right = poll.quiz && poll.correct === i;
        return (
          <li key={i} className="relative overflow-hidden rounded-lg bg-[#33383f] px-2.5 py-1.5 text-sm">
            <span aria-hidden="true" className={`absolute inset-y-0 left-0 ${right ? 'bg-emerald-600/70' : 'bg-[#0b5cff]/50'}`} style={{ width: `${pct}%` }} />
            <span className="relative flex items-center justify-between gap-2"><span className="min-w-0 break-words">{right && <Check className="mr-1 inline h-4 w-4" aria-label="Right answer" />}{o}{poll.voted === i && <b className="text-[11px]"> (your answer)</b>}</span><b className="shrink-0 text-xs">{poll.counts?.[i] || 0} · {pct}%</b></span>
          </li>
        );
      })}
    </ul>
  );
}

export function PollsPanel({ polls, act, onClose }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [quiz, setQuiz] = useState(false);
  const [right, setRight] = useState(0);
  const [busy, setBusy] = useState(false);
  const ready = question.trim() && options.filter((o) => o.trim()).length >= 2 && (!quiz || options[right]?.trim());
  const launch = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    if (await act('poll', { question, options, correct: quiz ? right : -1 }, 'Sent to everyone')) { setQuestion(''); setOptions(['', '']); setRight(0); }
    setBusy(false);
  };
  return (
    <>
      <PanelHead title="Polls and quick quiz" onClose={onClose} />
      <div className="flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        <form onSubmit={launch} className="space-y-2">
          <textarea rows={2} maxLength={300} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Your question" aria-label="Question" className={`${field} resize-none`} />
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-1.5">
              {quiz && <input type="radio" name="tf-right" checked={right === i} onChange={() => setRight(i)} aria-label={`Answer ${i + 1} is right`} className="h-4 w-4 accent-emerald-500" />}
              <input value={o} maxLength={160} onChange={(e) => setOptions(options.map((x, k) => (k === i ? e.target.value : x)))} placeholder={`Answer ${i + 1}`} aria-label={`Answer ${i + 1}`} className={field} />
              {options.length > 2 && <button type="button" aria-label={`Delete answer ${i + 1}`} onClick={() => { setOptions(options.filter((_, k) => k !== i)); setRight(right > i ? right - 1 : right === i ? 0 : right); }} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-white/10"><X className="h-4 w-4" /></button>}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            {options.length < 6 && <button type="button" onClick={() => setOptions([...options, ''])} className={`${grey} inline-flex items-center gap-1`}><Plus className="h-3.5 w-3.5" />Answer</button>}
            <button type="button" onClick={() => { setOptions(['Yes', 'No']); setQuiz(false); }} className={grey}>Yes / No</button>
            <label className="flex items-center gap-1.5 text-xs font-bold"><input type="checkbox" checked={quiz} onChange={(e) => setQuiz(e.target.checked)} className="h-4 w-4 accent-[#0b5cff]" />Quiz (mark the right answer)</label>
          </div>
          <button type="submit" disabled={!ready || busy} className={`${blue} w-full`}>Send to everyone</button>
        </form>
        {polls.map((p) => (
          <section key={p.id} className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex items-start justify-between gap-2"><h3 className="min-w-0 break-words text-sm font-bold">{p.question}</h3><span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${p.open ? 'bg-emerald-600' : 'bg-[#33383f]'}`}>{p.open ? 'Open' : 'Closed'}</span></div>
            <PollResults poll={p} />
            <div className="text-xs text-slate-400">{p.answers} answered</div>
            {p.who?.length > 0 && <details className="text-xs"><summary className="cursor-pointer font-bold">Who answered what</summary><ul className="mt-1 space-y-0.5">{p.who.map((w, i) => <li key={i}>{w.name}: {p.options[w.choice]}</li>)}</ul></details>}
            <div className="flex flex-wrap gap-1.5">
              {p.open && <button type="button" className={grey} onClick={() => act('poll-update', { id: p.id, action: 'close' })}>Close</button>}
              <button type="button" className={grey} onClick={() => act('poll-update', { id: p.id, action: p.shared ? 'hide' : 'share' })}>{p.shared ? 'Hide results' : 'Show results to everyone'}</button>
              <button type="button" aria-label="Delete poll" className={grey} onClick={() => { if (window.confirm('Delete this poll and its answers?')) act('poll-update', { id: p.id, action: 'delete' }); }}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

// What a student sees: the open question, then the results when the trainer shows them
const closedCards = {}; // kept while the page is open: moving to a group must not show them again
export function PollCard({ polls, act }) {
  const [closed, setClosed] = useState(closedCards);
  const [busy, setBusy] = useState(false);
  const p = polls.find((x) => x.open) || polls.find((x) => x.shared);
  const key = p && `${p.id}:${p.shared ? 'results' : 'open'}`;
  if (!p || closed[key]) return null;
  const vote = async (choice) => { setBusy(true); await act('vote', { id: p.id, choice }); setBusy(false); };
  const again = p.open && !p.quiz;
  return createPortal(
    <div role="dialog" aria-label={p.quiz ? 'Quiz' : 'Poll'} className="fixed inset-x-3 bottom-24 rounded-2xl border border-white/10 bg-[#1f2329] p-4 text-white shadow-2xl sm:left-auto sm:right-4 sm:w-[340px]" style={{ zIndex: 2147483000 }}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div><div className="text-[11px] font-bold text-sky-300">{p.shared ? 'Results' : p.quiz ? 'Quick quiz' : 'Poll'}</div><p className="break-words text-sm font-bold">{p.question}</p></div>
        <button type="button" aria-label="Close" onClick={() => { closedCards[key] = true; setClosed({ ...closedCards }); }} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-white/10"><X className="h-4 w-4" /></button>
      </div>
      {p.shared ? <PollResults poll={p} /> : (
        <>
          <div className="space-y-1.5">
            {p.options.map((o, i) => <button key={i} type="button" disabled={busy || (p.voted !== null && !again)} aria-pressed={p.voted === i} onClick={() => vote(i)} className={`block w-full break-words rounded-lg px-3 py-2.5 text-left text-sm font-semibold ${p.voted === i ? 'bg-[#0b5cff]' : 'bg-[#33383f] enabled:hover:bg-[#424850]'} disabled:cursor-default`}>{o}</button>)}
          </div>
          {p.voted !== null && <p className="mt-2 text-xs text-slate-300">{again ? 'Answer saved. You can change it until the poll closes.' : 'Answer saved.'}</p>}
        </>
      )}
    </div>,
    document.fullscreenElement || document.body
  );
}

function Clock({ until }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.round((new Date(until) - now) / 1000));
  return <span className="font-mono">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

export function GroupsPanel({ people, state, act, here, onVisit, onMain, onClose }) {
  const open = state?.groups;
  const [count, setCount] = useState(2);
  const [minutes, setMinutes] = useState(10);
  const [place, setPlace] = useState({}); // identity → group number (0 = stays in the main class)
  const [note, setNote] = useState('');
  const mix = useCallback((n) => {
    const ids = people.map((p) => p.identity);
    for (let i = ids.length - 1; i > 0; i -= 1) { const k = Math.floor(Math.random() * (i + 1)); [ids[i], ids[k]] = [ids[k], ids[i]]; }
    setPlace(Object.fromEntries(ids.map((id, i) => [id, (i % n) + 1])));
  }, [people]);
  const started = useRef(false);
  useEffect(() => { if (!started.current && people.length && !open) { started.current = true; mix(count); } }, [people.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Names of people who are in a group are not in this room any more
  const names = useRef({});
  people.forEach((p) => { names.current[p.identity] = nameOf(p); });
  const label = (id) => names.current[id] || state?.help?.find((h) => h.identity === id)?.name || id.replace(/^(student|staff|guest|demo)-/, '');
  const start = () => act('groups-open', { minutes, groups: Array.from({ length: count }, (_, i) => ({ name: `Group ${i + 1}`, members: people.map((p) => p.identity).filter((id) => place[id] === i + 1) })) }, 'Groups are open');

  return (
    <>
      <PanelHead title="Groups (breakout rooms)" onClose={onClose} />
      <div className="flex-1 space-y-3 overflow-y-auto px-3 pb-4 text-sm">
        {!open ? (
          <>
            <p className="text-xs text-slate-300">Students work in small groups with their own video, chat and screen share. You can visit each group.</p>
            <div className="flex gap-2">
              <label className="flex-1 text-xs font-bold">Groups<input type="number" min={1} max={20} value={count} onChange={(e) => { const n = Math.min(20, Math.max(1, Number(e.target.value) || 1)); setCount(n); mix(n); }} className={`${field} mt-1`} /></label>
              <label className="flex-1 text-xs font-bold">Minutes (0 = no limit)<input type="number" min={0} max={120} value={minutes} onChange={(e) => setMinutes(Math.min(120, Math.max(0, Number(e.target.value) || 0)))} className={`${field} mt-1`} /></label>
            </div>
            <button type="button" onClick={() => mix(count)} className={`${grey} inline-flex items-center gap-1.5`}><Shuffle className="h-3.5 w-3.5" />Mix again</button>
            <ul className="space-y-1">
              {people.map((p) => (
                <li key={p.identity} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">{nameOf(p)}</span>
                  <select aria-label={`Group of ${nameOf(p)}`} value={place[p.identity] ?? 0} onChange={(e) => setPlace({ ...place, [p.identity]: Number(e.target.value) })} className="rounded-lg bg-[#33383f] px-2 py-1.5 text-xs font-bold">
                    <option value={0}>Main class</option>
                    {Array.from({ length: count }, (_, i) => <option key={i} value={i + 1}>Group {i + 1}</option>)}
                  </select>
                </li>
              ))}
              {!people.length && <li className="py-4 text-center text-xs text-slate-400">No students have joined yet.</li>}
            </ul>
            <button type="button" onClick={start} disabled={!Object.values(place).some(Boolean) || !people.length} className={`${blue} w-full`}>Open groups</button>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between rounded-lg bg-[#33383f] px-3 py-2 text-xs font-bold"><span>Groups are open</span>{open.endsAt ? <Clock until={open.endsAt} /> : <span>No time limit</span>}</div>
            {here && <button type="button" onClick={onMain} className={`${blue} w-full`}>Back to the main class</button>}
            {(open.list || []).map((g) => {
              const asks = (state.help || []).filter((h) => g.members.includes(h.identity));
              return (
                <section key={g.n} className={`space-y-1.5 rounded-xl p-2.5 ${asks.length ? 'bg-amber-500/20' : 'bg-white/5'}`}>
                  <div className="flex items-center justify-between gap-2"><b>{g.name}</b>{here?.n === g.n ? <span className="text-xs font-bold text-emerald-400">You are here</span> : <button type="button" onClick={() => onVisit(g.n)} className={`${grey} inline-flex items-center gap-1`}><DoorOpen className="h-3.5 w-3.5" />Visit</button>}</div>
                  {asks.length > 0 && <p className="text-xs font-bold text-amber-300">{asks.map((h) => h.name || label(h.identity)).join(', ')} asked for help</p>}
                  <ul className="space-y-1 text-xs">
                    {g.members.map((id) => (
                      <li key={id} className="flex items-center justify-between gap-2"><span className="min-w-0 truncate">{label(id)}</span>
                        <select aria-label={`Move ${label(id)}`} value={g.n} onChange={(e) => act('groups-move', { identity: id, n: Number(e.target.value) })} className="rounded-md bg-[#33383f] px-1.5 py-1 text-[11px] font-bold"><option value={0}>Main class</option>{open.list.map((x) => <option key={x.n} value={x.n}>{x.name}</option>)}</select>
                      </li>
                    ))}
                    {!g.members.length && <li className="text-slate-400">No one</li>}
                  </ul>
                </section>
              );
            })}
            {people.filter((p) => !(open.list || []).some((g) => g.members.includes(p.identity))).map((p) => (
              <div key={p.identity} className="flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate">{nameOf(p)} (not in a group)</span>
                <select aria-label={`Move ${nameOf(p)}`} value={0} onChange={(e) => act('groups-move', { identity: p.identity, n: Number(e.target.value) })} className="rounded-md bg-[#33383f] px-1.5 py-1 text-[11px] font-bold"><option value={0}>Main class</option>{open.list.map((x) => <option key={x.n} value={x.n}>{x.name}</option>)}</select>
              </div>
            ))}
            <form onSubmit={async (e) => { e.preventDefault(); if (note.trim() && await act('say', { text: note }, 'Sent to all groups')) setNote(''); }} className="flex gap-1.5">
              <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Message to all groups" aria-label="Message to all groups" className={field} />
              <button type="submit" disabled={!note.trim()} className={grey}>Send</button>
            </form>
            <button type="button" onClick={() => act('groups-close', {}, 'Everyone is coming back')} className="w-full rounded-lg bg-[#e02828] px-3 py-2 text-sm font-bold hover:bg-[#c81e1e]">Close groups, bring everyone back</button>
          </>
        )}
      </div>
    </>
  );
}

// Line at the top while someone is in a group
export function GroupBar({ group, endsAt, isHost, onMain, onHelp }) {
  const [asked, setAsked] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 bg-[#5b21b6] px-3 py-1.5 text-sm font-bold">
      <span>You are in {group.name}{endsAt && <> · <Clock until={endsAt} /></>}</span>
      {isHost
        ? <button type="button" onClick={onMain} className="rounded-lg bg-white/20 px-3 py-1 text-xs hover:bg-white/30">Back to the main class</button>
        : <button type="button" disabled={asked} onClick={async () => { if (await onHelp()) { setAsked(true); setTimeout(() => setAsked(false), 60000); } }} className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1 text-xs hover:bg-white/30 disabled:opacity-60"><LifeBuoy className="h-3.5 w-3.5" />{asked ? 'Trainer has been told' : 'Ask the trainer to come'}</button>}
    </div>
  );
}

export function WaitingList({ waiting, act }) {
  if (!waiting?.length) return null;
  return (
    <div role="dialog" aria-label="Waiting room" className="absolute right-3 top-3 z-40 w-[min(290px,calc(100%-24px))] rounded-xl bg-white p-3 text-slate-900 shadow-2xl">
      <div className="mb-1.5 flex items-center justify-between gap-2"><b className="text-sm">{waiting.length} waiting to come in</b>{waiting.length > 1 && <button type="button" onClick={() => act('person', { identity: '*', action: 'admit' })} className="rounded-lg bg-[#0b5cff] px-2.5 py-1.5 text-xs font-bold text-white">Let all in</button>}</div>
      <ul className="max-h-48 space-y-1.5 overflow-y-auto">
        {waiting.map((p) => (
          <li key={p.identity} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate">{p.name}</span>
            <span className="flex shrink-0 gap-1"><button type="button" onClick={() => act('person', { identity: p.identity, action: 'admit' })} className="rounded-lg bg-[#0b5cff] px-2.5 py-1.5 text-xs font-bold text-white">Let in</button><button type="button" onClick={() => act('person', { identity: p.identity, action: 'deny' })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold">No</button></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReportPanel({ token, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { liveRoom('report', token).then((d) => { setData(d); setError(''); }).catch(() => setError('Could not load the report.')); }, [token]);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  return (
    <>
      <PanelHead title="Engagement" onClose={onClose} />
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <button type="button" onClick={load} className={`${grey} mb-2 inline-flex items-center gap-1.5`}><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
        {error ? <p className="text-xs text-rose-300">{error}</p> : <EngagementReport dark data={data} />}
        <p className="mt-2 text-xs text-slate-400">Updates about once a minute. After class it is under End Class and in Past classes.</p>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Live captions: the trainer's own browser (Chrome or Edge) turns speech into text, free of
// charge, and the text is sent to everyone. The browser maker's speech service hears the mic.
// ---------------------------------------------------------------------------
const CAP = 'tf-cap';
export const CAPTION_LANGUAGES = [['en-IN', 'English'], ['ta-IN', 'Tamil'], ['te-IN', 'Telugu'], ['ml-IN', 'Malayalam'], ['kn-IN', 'Kannada'], ['hi-IN', 'Hindi']];
export const canCaption = () => typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

export function useCaptions({ micOn, say }) {
  const room = useRoomContext();
  const [lang, setLang] = useState(''); // I am making captions in this language
  const [lines, setLines] = useState([]); // { id, name, text, at }
  const [show, setShow] = useState(true);
  const add = useCallback((name, m) => setLines((l) => [...l.filter((x) => x.id !== m.id), { id: m.id, name, text: String(m.text || '').slice(-220), at: Date.now() }].slice(-2)), []);
  useData(CAP, useCallback((m, from) => add(nameOf(from), m), [add]));
  useEffect(() => {
    if (!lines.length) return undefined;
    const t = setTimeout(() => setLines((l) => l.filter((x) => Date.now() - x.at < 6000)), 6200);
    return () => clearTimeout(t);
  }, [lines]);

  useEffect(() => {
    if (!lang || !micOn || !canCaption()) return undefined;
    const rec = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
    let stopped = false, again, n = Date.now(), sent = 0;
    Object.assign(rec, { lang, continuous: true, interimResults: true });
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1];
      const m = { id: n, text: r[0]?.transcript?.trim() };
      if (r.isFinal) n += 1; else if (Date.now() - sent < 350) return; // half sentences: about 3 a second is enough
      if (!m.text) return;
      sent = Date.now();
      add('You', m);
      sendData(room, CAP, m);
    };
    rec.onerror = (e) => { if (['not-allowed', 'service-not-allowed', 'language-not-supported'].includes(e.error)) { stopped = true; setLang(''); say('This browser can\'t make captions. Use Chrome or Edge on a computer.'); } };
    rec.onend = () => { if (!stopped) again = setTimeout(() => { try { rec.start(); } catch (_) { /* already running */ } }, 400); }; // browsers stop after a silence
    try { rec.start(); } catch (_) { /* already running */ }
    return () => { stopped = true; clearTimeout(again); rec.onend = null; try { rec.abort(); } catch (_) { /* not running */ } };
  }, [lang, micOn, room, add, say]);
  return { lang, setLang, lines, show, setShow };
}

export function Captions({ lines }) {
  if (!lines.length) return null;
  return createPortal(
    <div data-captions className="pointer-events-none fixed inset-x-0 bottom-[84px] flex flex-col items-center gap-1 px-3" style={{ zIndex: 2147482999 }}>
      {lines.map((l) => <p key={l.id} className="max-w-[min(860px,94vw)] rounded-lg bg-black/85 px-3 py-1.5 text-center text-base font-semibold text-white"><span className="text-sky-300">{l.name}: </span>{l.text}</p>)}
    </div>,
    document.fullscreenElement || document.body
  );
}

