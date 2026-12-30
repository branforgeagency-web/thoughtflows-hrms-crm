import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Volume2 } from 'lucide-react';
import { getSolutionVoice } from '../services/api';
import { htmlToText } from './RichText';

const LANGS = [
  ['en', 'English', 'English', 'en-IN'],
  ['ta', 'தமிழ்', 'Tamil', 'ta-IN'],
  ['ml', 'മലയാളം', 'Malayalam', 'ml-IN'],
  ['hi', 'हिन्दी', 'Hindi', 'hi-IN'],
  ['te', 'తెలుగు', 'Telugu', 'te-IN']
];
const SAVED = 'tf_voice_lang';
const savedLang = () => { try { const v = localStorage.getItem(SAVED); return LANGS.some(([k]) => k === v) ? v : 'en'; } catch (_) { return 'en'; } };

// One player for the whole page: starting one explanation stops the other
let player;
let owner = null; // { stop } of the solution that is playing
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
const takeOver = (me) => {
  if (owner && owner !== me) owner.stop();
  owner = me;
  window.speechSynthesis?.cancel();
  if (!player) player = new Audio();
  player.pause();
  return player;
};

// Voice icon with a language choice, shown at the end of a solution.
// question: { source: 'test', id: testId, index } or { source: 'bank', id: questionId }
//   topic tests: { source: 'attempt', id: attemptId, index: questionId } or { source: 'topic', id: questionId }
export default function SolutionVoice({ question, solution, trainerAudioUrl = '' }) {
  const [lang, setLang] = useState(savedLang);
  const [state, setState] = useState('idle'); // idle | loading | playing | paused
  const [text, setText] = useState('');
  const [showText, setShowText] = useState(false);
  const [note, setNote] = useState('');
  const run = useRef(0); // a newer click or language cancels what an older one was waiting for
  const me = useRef(null);
  if (!me.current) me.current = { stop: () => { run.current += 1; setState('idle'); } };
  const label = LANGS.find(([k]) => k === lang);

  const stop = () => {
    run.current += 1;
    if (owner === me.current) { player?.pause(); window.speechSynthesis?.cancel(); owner = null; }
    setState('idle');
  };
  useEffect(() => stop, []); // closing the test stops the voice

  const playUrl = async (url, no) => {
    const a = player;
    a.onended = () => { if (no === run.current) setState('idle'); };
    a.onerror = () => { if (no === run.current) { setState('idle'); setNote('The audio could not be played. Check your internet and click again.'); } };
    a.src = url;
    try {
      await a.play();
      if (no === run.current) setState('playing');
    } catch (e) {
      if (no !== run.current) return;
      if (e?.name === 'NotAllowedError') { setState('paused'); setNote('Ready. Click the voice icon to listen.'); }
    }
  };
  // No recording: the phone's or computer's own voice, when it has one for this language
  const ownVoice = (words, no) => {
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find((v) => v.lang?.toLowerCase().replace('_', '-').startsWith(lang));
    if (!words || !synth || (!voice && lang !== 'en')) return false;
    const u = new SpeechSynthesisUtterance(words);
    u.lang = voice?.lang || label[3];
    if (voice) u.voice = voice;
    u.rate = 0.95;
    u.onend = u.onerror = () => { if (no === run.current) setState('idle'); };
    synth.speak(u);
    setState('playing');
    return true;
  };

  const start = async (request) => {
    const no = ++run.current;
    const a = takeOver(me.current);
    setNote('');
    if (request === 'trainer') { setState('loading'); return playUrl(trainerAudioUrl, no); }
    // Phones allow sound only from a click: a silent clip now lets the real one start after the wait
    a.onended = null; a.onerror = null; a.src = SILENCE; a.play().catch(() => {});
    setState('loading');
    let got = {};
    try {
      for (let i = 0; i < 60; i++) { // about 2 minutes
        got = await getSolutionVoice({ ...question, lang, start: i === 0 });
        if (no !== run.current) return undefined;
        if (got.status !== 'working') break;
        await new Promise((r) => setTimeout(r, 2000));
        if (no !== run.current) return undefined;
      }
    } catch (e) { got = { error: e?.response?.data?.error || 'Could not reach the server. Check your internet and click again.' }; }
    if (no !== run.current) return undefined;
    setText(got.text || '');
    if (got.status === 'ready' && got.url) return playUrl(got.url, no);
    if (ownVoice(got.text || (lang === 'en' ? htmlToText(solution) : ''), no)) return undefined;
    setState('idle');
    setNote(got.status === 'working' ? 'This is taking longer than usual. Please click again in a minute.' : got.error || 'The voice explanation is not available now.');
    return undefined;
  };
  const click = () => {
    if (state === 'loading') { stop(); return; }
    if (state === 'playing') {
      if (window.speechSynthesis?.speaking) { stop(); return; }
      player.pause(); setState('paused'); return;
    }
    if (state === 'paused' && owner === me.current) { setNote(''); player.play().then(() => setState('playing')).catch(() => start()); return; }
    start();
  };
  const choose = (k) => {
    if (k === lang) return;
    stop();
    setLang(k); setText(''); setShowText(false); setNote('');
    try { localStorage.setItem(SAVED, k); } catch (_) { /* private mode */ }
  };

  const tip = { loading: 'Preparing… click to cancel', playing: 'Pause', paused: 'Continue', idle: `Listen in ${label[2]}` }[state];
  return (
    <div className="mt-2.5 pt-2.5 border-t border-slate-200/80 font-sans">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative group">
          <button type="button" onClick={click} aria-label={state === 'idle' ? `Explain this solution aloud in ${label[2]}` : tip}
            className={`grid h-10 w-10 place-items-center rounded-full cursor-pointer transition ${state === 'playing' ? 'bg-indigo-600 text-white ring-4 ring-indigo-200' : 'bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-600 hover:text-white'}`}>
            {state === 'loading' ? <Loader2 className="h-5 w-5 animate-spin" /> : state === 'playing' ? <Pause className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
          <span aria-hidden="true" className="pointer-events-none absolute left-0 top-full z-10 mt-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white opacity-0 transition [@media(hover:hover)]:group-hover:opacity-100">{tip}</span>
        </span>
        <div role="radiogroup" aria-label="Voice language" className="flex flex-wrap gap-1">
          {LANGS.map(([k, own, en]) => (
            <button key={k} type="button" role="radio" aria-checked={k === lang} title={en} onClick={() => choose(k)}
              className={`min-h-8 rounded-full border px-3 text-[11.5px] font-bold cursor-pointer ${k === lang ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-400'}`}>{own}</button>
          ))}
        </div>
        {trainerAudioUrl && <button type="button" onClick={() => start('trainer')} className="text-[11px] font-bold text-teal-700 underline cursor-pointer">Trainer&apos;s own audio</button>}
        {text && <button type="button" onClick={() => setShowText((v) => !v)} className="text-[11px] font-bold text-indigo-700 underline cursor-pointer">{showText ? 'Hide text' : 'Read along'}</button>}
      </div>
      <div aria-live="polite" className="text-[11px]">
        {state === 'loading' && <p className="mt-1.5 text-slate-500">Preparing the {label[2]} explanation. The first time can take up to a minute.</p>}
        {note && <p className="mt-1.5 font-semibold text-amber-700">{note}</p>}
      </div>
      {text && showText && <p lang={lang} className="mt-1.5 whitespace-pre-line rounded-lg border border-slate-200 bg-white p-2.5 text-[12px] leading-relaxed text-slate-700">{text}</p>}
    </div>
  );
}
