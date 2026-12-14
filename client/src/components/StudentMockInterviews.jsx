import React, { useCallback, useEffect, useState } from 'react';
import { Mic, Video, X, RefreshCw, CalendarDays, MapPin, User } from 'lucide-react';
import LiveClassroom from './LiveClassroom';
import { EvaluationView } from './MockInterviewDesk';
import { getMyMockInterviews, joinMyMockInterview, onDataUpdate } from '../services/api';

// Student Portal — mock interviews with other trainers: upcoming (join when the
// interviewer starts), and results with rubric score + feedback.
const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;

export default function StudentMockInterviews({ showToast }) {
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [inRoom, setInRoom] = useState(null);
  const toast = (m) => (showToast ? showToast(m) : window.alert(m));

  const load = useCallback(async () => {
    setLoading(true);
    try { setList(await getMyMockInterviews()); } catch (e) { toast(errOf(e, 'Could not load mock interviews')); } finally { setLoading(false); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate?.((t) => { if (t === 'notifications' || t === 'mock_interviews') load(); }), [load]);
  // While something is upcoming, check every 15 s so Join appears as soon as it starts
  const hasUpcoming = list.some((m) => ['scheduled', 'live'].includes(m.status));
  useEffect(() => {
    if (inRoom || !hasUpcoming) return undefined;
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [inRoom, hasUpcoming, load]);

  if (inRoom) {
    return (
      <div className="fixed inset-0 z-[70] bg-[#030b0f] flex flex-col">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#0c1921] border-b border-white/10">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />Mock interview with {inRoom.interviewerName}</div>
            <div className="text-[11px] text-slate-400">Turn on your camera and microphone · answer as you would in a real interview</div>
          </div>
          <button onClick={() => { setInRoom(null); load(); }} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1"><X className="w-3.5 h-3.5" />Leave</button>
        </div>
        <div className="flex-1 min-h-0">
          <LiveClassroom key={inRoom._id} getJoinDetails={() => joinMyMockInterview(inRoom._id)} canRaiseHand={false} height="100%" onLeft={() => { setInRoom(null); load(); }} />
        </div>
      </div>
    );
  }

  const upcoming = list.filter((m) => ['scheduled', 'live'].includes(m.status)).sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date < b.date ? -1 : 1));
  const results = list.filter((m) => m.status === 'completed');
  const other = list.filter((m) => ['no_show', 'cancelled'].includes(m.status));

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2"><Mic className="w-5 h-5 text-violet-600" />Mock interviews</h2>
          <p className="text-xs text-slate-500 mt-0.5">Your trainer books simulation interviews with other trainers, so you practise with a new interviewer — just like a real company interview. Your interviewer scores you and gives feedback here.</p>
        </div>
        <button onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-violet-700">Weekend Calendar</div>
          <div className="text-xs font-extrabold text-slate-900 mt-1">Sat &amp; Sun All-India Experts</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Cross-trainer panel across branches</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-[#0d9488]">Assessment Pillars</div>
          <div className="text-xs font-extrabold text-slate-900 mt-1">Communication · Technical · Confidence</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Rubric scores &amp; improvement tasks</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-amber-700">Attempt Policy</div>
          <div className="text-xs font-extrabold text-slate-900 mt-1">{results.length} Completed · {upcoming.length} Upcoming</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Additional practice available on request</div>
        </div>
      </div>

      <section className="space-y-2">
        <h3 className="text-xs font-black text-slate-500 uppercase tracking-wide">Upcoming</h3>
        {upcoming.length === 0 && <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs text-slate-400">{loading ? 'Loading…' : 'No mock interview booked. Your trainer books one for you — you can also request it from Placement Prep.'}</div>}
        {upcoming.map((m) => (
          <div key={m._id} className={`rounded-2xl border p-4 ${m.isLive ? 'border-rose-300 bg-rose-50/40' : 'border-violet-200 bg-violet-50/30'}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {m.isLive && <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white">LIVE</span>}
                  <span className="text-sm font-bold text-slate-900">{m.counted ? `Mock interview · Attempt ${m.attemptNumber} of 2` : 'Practice mock interview'}</span>
                </div>
                <div className="text-slate-600 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <span className="flex items-center gap-1 font-semibold"><CalendarDays className="w-3 h-3" />{m.when} · {m.durationMin} min</span>
                  <span className="flex items-center gap-1"><User className="w-3 h-3" />{m.interviewerName}{m.interviewerBranch ? ` (${m.interviewerBranch})` : ''}</span>
                  <span>{m.mode === 'online' ? '💻 Online' : <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />In person{m.location ? ` · ${m.location}` : ''}</span>}</span>
                </div>
              </div>
              {m.mode === 'online' && (m.isLive
                ? <button onClick={() => setInRoom(m)} className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"><Video className="w-4 h-4" />Join interview</button>
                : <span className="text-[11px] font-semibold text-amber-700 shrink-0">Join appears when {m.interviewerName} starts</span>)}
            </div>
          </div>
        ))}
      </section>

      {results.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-slate-500 uppercase tracking-wide">Results & feedback</h3>
          {results.map((m) => (
            <div key={m._id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="text-xs text-slate-600"><b className="text-slate-900">{m.counted ? `Attempt ${m.attemptNumber} of 2` : 'Practice'}</b> · {m.when} · {m.interviewerName}{m.interviewerBranch ? ` (${m.interviewerBranch})` : ''}</div>
              <EvaluationView ev={m.evaluation} />
            </div>
          ))}
        </section>
      )}
      {other.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-xs font-black text-slate-500 uppercase tracking-wide">Cancelled / missed</h3>
          {other.map((m) => (
            <div key={m._id} className="text-[11px] text-slate-500 bg-white rounded-xl border border-slate-200 px-3 py-2">{m.when} · {m.interviewerName} · {m.status === 'no_show' ? 'Missed — ask your trainer to rebook' : `Cancelled${m.cancelReason ? `: ${m.cancelReason}` : ''}`}</div>
          ))}
        </section>
      )}
    </div>
  );
}
