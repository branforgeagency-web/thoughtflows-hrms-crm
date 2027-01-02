import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Video, X, Clock, MapPin, User, Send, Bell, Search } from 'lucide-react';
import LiveClassroom from './LiveClassroom';
import { getCourseCalendar, requestToJoinClass, cancelClassRequest, joinStudentLiveClass, onDataUpdate } from '../services/api';

// Course Calendar (Student Portal)
//   Every running batch of the student's own course, day by day. Their own batch
//   is marked; to sit in on another batch's class they send a request, the
//   trainer accepts or rejects (both get notified), and only an approved request
//   shows a Join button when that class goes live.

const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const dayLabel = (s) => new Date(`${s}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const STATUS = {
  live: { label: 'LIVE', cls: 'bg-rose-600 text-white' },
  scheduled: { label: 'Scheduled', cls: 'bg-indigo-50 text-indigo-700 border border-indigo-200' },
  done: { label: 'Held', cls: 'bg-slate-100 text-slate-500' },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500 line-through' },
  over: { label: 'Over', cls: 'bg-slate-100 text-slate-400' },
  leave: { label: 'Trainer on leave', cls: 'bg-amber-50 text-amber-700 border border-amber-200' }
};
const REQ = {
  pending: { label: '⏳ Waiting for approval', cls: 'text-amber-700' },
  accepted: { label: '✅ Approved', cls: 'text-emerald-700' },
  rejected: { label: 'Not approved', cls: 'text-rose-600' },
  cancelled: { label: 'Withdrawn', cls: 'text-slate-400' }
};

export default function CourseCalendar({ student, onJoinOwnClass, showToast }) {
  const today = ymd(new Date());
  const [from, setFrom] = useState(today);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState('all'); // all | live | others | mine | requested
  const [branchF, setBranchF] = useState('All'); // All India Classes: branch filter
  const [langF, setLangF] = useState('All'); // … and teaching-language filter
  const [trainerF, setTrainerF] = useState('All');
  const [modeF, setModeF] = useState('All');
  const [queryF, setQueryF] = useState('');
  const remKey = `tf-class-reminders-${student?.studentId || 'me'}`;
  const [reminders, setReminders] = useState(() => { try { return JSON.parse(localStorage.getItem(remKey) || '{}'); } catch (_) { return {}; } });
  const [requestFor, setRequestFor] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [inClass, setInClass] = useState(null); // event being attended as a guest
  const toast = (m) => (showToast ? showToast(m) : window.alert(m));

  const to = addDays(from, 6);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getCourseCalendar({ from, to }));
      setError('');
    } catch (e) {
      setError(errOf(e, 'Could not load the course calendar'));
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate?.((t) => { if (t === 'class_requests') load(); }), [load]);
  // Live status + approvals change during the day
  useEffect(() => {
    if (inClass) return undefined;
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [inClass, load]);
  useEffect(() => { if (day < from || day > to) setDay(from); }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(from, i)), [from]);
  const events = data?.events || [];
  const countBy = useMemo(() => {
    const m = {};
    events.forEach((e) => { m[e.date] = (m[e.date] || 0) + 1; });
    return m;
  }, [events]);
  const liveNow = events.filter((e) => e.status === 'live');
  const shown = events
    .filter((e) => (filter === 'live' ? e.status === 'live' : e.date === day))
    .filter((e) => {
      if (filter === 'others') return !e.isMine;
      if (filter === 'mine') return e.isMine;
      if (filter === 'requested') return Boolean(e.request);
      return true;
    })
    .filter((e) => (branchF === 'All' || e.branch === branchF) && (langF === 'All' || (e.languages || []).includes(langF)))
    .filter((e) => trainerF === 'All' || (e.trainerName || 'Trainer') === trainerF)
    .filter((e) => modeF === 'All' || (modeF === 'Classroom' ? e.mode === 'Classroom' : e.mode !== 'Classroom'))
    .filter((e) => !queryF.trim() || `${e.topic || ''} ${e.batch || ''} ${e.course || ''} ${e.trainerName || ''}`.toLowerCase().includes(queryF.trim().toLowerCase()));
  const branchOpts = [...new Set(events.map((e) => e.branch).filter(Boolean))].sort();
  const langOpts = [...new Set(events.flatMap((e) => e.languages || []).filter(Boolean))].sort();
  const trainerOpts = [...new Set(events.map((e) => e.trainerName).filter(Boolean))].sort();

  const toggleReminder = (e) => {
    const next = { ...reminders };
    if (next[e.id]) {
      delete next[e.id];
      toast('Class reminder removed');
    } else {
      next[e.id] = { date: e.date, slot: e.slot, batch: e.batch };
      toast(`🔔 Reminder set for ${dayLabel(e.date)} · ${e.slot}`);
    }
    setReminders(next);
    try { localStorage.setItem(remKey, JSON.stringify(next)); } catch (_) {}
  };

  const sendRequest = async () => {
    if (!requestFor) return;
    setBusy(true);
    try {
      await requestToJoinClass({ batch: requestFor.batch, date: requestFor.date, message: message.trim() });
      toast(`✓ Request sent to ${requestFor.trainerName || 'the trainer'}`);
      setRequestFor(null);
      setMessage('');
      load();
    } catch (e) {
      toast(errOf(e, 'Could not send the request'));
    } finally {
      setBusy(false);
    }
  };
  const withdraw = async (reqId) => {
    if (!window.confirm('Withdraw this request?')) return;
    try { await cancelClassRequest(reqId); toast('Request withdrawn'); load(); } catch (e) { toast(errOf(e, 'Could not withdraw')); }
  };

  // ------------------------------------------------ attending another batch's class
  if (inClass) {
    return (
      <div className="fixed inset-0 z-[70] bg-[#030b0f] flex flex-col">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#0c1921] border-b border-white/10">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />{inClass.batch}</div>
            <div className="text-[11px] text-slate-400">Guest seat · {inClass.trainerName}{inClass.topic ? ` · ${inClass.topic}` : ''}</div>
          </div>
          <button onClick={() => { setInClass(null); load(); }} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1"><X className="w-3.5 h-3.5" />Leave class</button>
        </div>
        <div className="flex-1 min-h-0">
          <LiveClassroom
            key={inClass.id}
            getJoinDetails={() => joinStudentLiveClass({ studentId: student?.studentId, email: student?.email, targetBatch: inClass.batch })}
            height="100%"
            onLeft={() => { setInClass(null); load(); }}
          />
        </div>
      </div>
    );
  }

  const EventCard = ({ e }) => {
    const st = STATUS[e.status] || STATUS.scheduled;
    const r = e.request;
    return (
      <div className={`rounded-2xl border p-4 ${e.isMine ? 'border-teal-300 bg-teal-50/40' : e.status === 'live' ? 'border-rose-200 bg-rose-50/30' : 'border-slate-200 bg-white'}`}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${st.cls}`}>{e.status === 'live' && <span className="inline-block w-1.5 h-1.5 rounded-full bg-white mr-1 animate-pulse" />}{st.label}</span>
              <span className="text-sm font-bold text-slate-900 truncate">{e.batch}</span>
              {e.isMine && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-600 text-white">Your batch</span>}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-1 font-semibold text-slate-700"><Clock className="w-3 h-3" />{filter === 'live' ? `${dayLabel(e.date)} · ` : ''}{e.slot}</span>
              <span className="flex items-center gap-1"><User className="w-3 h-3" />{e.trainerName || 'Trainer'}</span>
              {e.branch && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{e.branch}</span>}
              {(e.languages || []).length > 0 && <span>🗣 {e.languages.join(' / ')}</span>}
              {e.mode && <span>{e.mode === 'Classroom' ? '🏫 Classroom' : '💻 Online'}</span>}
            </div>
            {e.topic && <div className="text-[11px] text-slate-600 mt-1">Topic: {e.topic}</div>}
            {r && (
              <div className="text-[11px] mt-1.5">
                <span className={`font-bold ${REQ[r.status]?.cls || ''}`}>{REQ[r.status]?.label || r.status}</span>
                {r.reply && <span className="text-slate-500"> · “{r.reply}”</span>}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {e.status === 'scheduled' && (
              <button
                type="button"
                onClick={() => toggleReminder(e)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer transition ${
                  reminders[e.id]
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Bell className="w-3 h-3" />
                {reminders[e.id] ? 'Reminder set' : 'Remind me'}
              </button>
            )}
            {e.isMine && e.status === 'live' && (
              <button onClick={() => onJoinOwnClass?.()} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1"><Video className="w-3.5 h-3.5" />Join</button>
            )}
            {!e.isMine && e.canRequest && (
              <button onClick={() => { setRequestFor(e); setMessage(''); }} className="px-3 py-1.5 rounded-lg bg-[#483ec7] hover:bg-[#3b32a8] text-white text-xs font-bold flex items-center gap-1"><Send className="w-3.5 h-3.5" />Request to join</button>
            )}
            {r?.status === 'accepted' && e.status === 'live' && e.mode !== 'Classroom' && (
              <button onClick={() => setInClass(e)} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1"><Video className="w-3.5 h-3.5" />Join class</button>
            )}
            {r?.status === 'accepted' && e.status === 'scheduled' && (
              <span className="text-[11px] text-slate-500">{e.mode === 'Classroom' ? `Attend at ${e.branch || 'the branch'}` : 'Join opens when the class starts'}</span>
            )}
            {r && ['pending', 'accepted'].includes(r.status) && ['scheduled', 'live'].includes(e.status) && (
              <button onClick={() => withdraw(r.id)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-100">Withdraw</button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-slate-900">📅 {data?.course || student?.course || 'Course'} — class calendar</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              All {data?.batchCount ?? '…'} running batches of your course. Want to attend another batch's class (missed a topic, different timing)? Send a request — you can join once the trainer approves.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={() => setFrom(addDays(from, -7))} disabled={from <= today} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-30" title="Previous week"><ChevronLeft className="w-4 h-4" /></button>
            <button onClick={() => { setFrom(today); setDay(today); }} className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">Today</button>
            <button onClick={() => setFrom(addDays(from, 7))} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50" title="Next week"><ChevronRight className="w-4 h-4" /></button>
            <button onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          </div>
        </div>

        {/* Day strip */}
        <div className="grid grid-cols-7 gap-1.5">
          {days.map((d) => (
            <button key={d} onClick={() => { setDay(d); if (filter === 'live') setFilter('all'); }}
              className={`rounded-xl py-2 text-center border transition ${day === d && filter !== 'live' ? 'bg-[#483ec7] text-white border-[#483ec7]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>
              <div className="text-[10px] font-bold uppercase">{new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}</div>
              <div className="text-sm font-black">{new Date(`${d}T12:00:00`).getDate()}</div>
              <div className={`text-[9px] font-semibold ${day === d && filter !== 'live' ? 'text-indigo-100' : 'text-slate-400'}`}>{countBy[d] || 0} class{(countBy[d] || 0) === 1 ? '' : 'es'}</div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            ['all', 'All classes'],
            ['live', `🔴 Live now${liveNow.length ? ` (${liveNow.length})` : ''}`],
            ['others', 'Other batches'],
            ['mine', 'My batch'],
            ['requested', 'My requests']
          ].map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-full text-[11px] font-bold border ${filter === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>{label}</button>
          ))}
          <select value={branchF} onChange={(e) => setBranchF(e.target.value)} aria-label="Branch" className="px-3 py-1.5 rounded-full text-[11px] font-bold border border-slate-200 bg-white text-slate-600">
            <option value="All">All branches</option>{branchOpts.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select value={langF} onChange={(e) => setLangF(e.target.value)} aria-label="Language" className="px-3 py-1.5 rounded-full text-[11px] font-bold border border-slate-200 bg-white text-slate-600">
            <option value="All">All languages</option>{langOpts.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <select value={trainerF} onChange={(e) => setTrainerF(e.target.value)} aria-label="Trainer" className="px-3 py-1.5 rounded-full text-[11px] font-bold border border-slate-200 bg-white text-slate-600">
            <option value="All">All trainers</option>{trainerOpts.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select value={modeF} onChange={(e) => setModeF(e.target.value)} aria-label="Mode" className="px-3 py-1.5 rounded-full text-[11px] font-bold border border-slate-200 bg-white text-slate-600">
            <option value="All">All modes</option>
            <option value="Online">Online</option>
            <option value="Classroom">Classroom</option>
          </select>
          <input
            type="date"
            value={day}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              setDay(v);
              if (v < from || v > to) setFrom(v);
              if (filter === 'live') setFilter('all');
            }}
            aria-label="Jump to date"
            className="px-3 py-1 rounded-full text-[11px] font-bold border border-slate-200 bg-white text-slate-600"
          />
          <div className="relative">
            <Search className="w-3 h-3 absolute left-2.5 top-2.5 text-slate-400" />
            <input
              type="search"
              value={queryF}
              onChange={(e) => setQueryF(e.target.value)}
              placeholder="Subject / topic..."
              aria-label="Filter by subject or topic"
              className="pl-7 pr-3 py-1.5 rounded-full text-[11px] font-semibold border border-slate-200 bg-white text-slate-700 w-40"
            />
          </div>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}

      <div className="space-y-2">
        <div className="text-xs font-black text-slate-500 uppercase tracking-wide">{filter === 'live' ? 'Live now' : dayLabel(day)}</div>
        {shown.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
            {loading ? 'Loading…' : filter === 'live' ? 'No class of your course is live right now.' : 'No classes for this filter on this day.'}
          </div>
        )}
        {shown.map((e) => <EventCard key={e.id} e={e} />)}
      </div>

      {(data?.requests || []).length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-2">My join requests</h3>
          <div className="divide-y divide-slate-100">
            {data.requests.map((r) => (
              <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <b className="text-slate-800">{r.batch}</b> <span className="text-slate-500">· {dayLabel(r.date)}{r.slot ? ` · ${r.slot}` : ''} · {r.trainerName}</span>
                  {r.reply && <div className="text-[11px] text-slate-500">Trainer: “{r.reply}”</div>}
                </div>
                <span className={`font-bold ${REQ[r.status]?.cls || ''}`}>{REQ[r.status]?.label || r.status}{r.joinedAt ? ' · Joined' : ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {requestFor && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setRequestFor(null)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6" onClick={(ev) => ev.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900">Request to join this class</h3>
            <p className="text-xs text-slate-500 mt-0.5">{requestFor.batch} · {dayLabel(requestFor.date)} · {requestFor.slot} · {requestFor.trainerName}</p>
            <label className="block text-xs mt-4">
              <span className="font-semibold text-slate-700 block mb-1">Why do you want to join? (optional)</span>
              <textarea rows={3} maxLength={500} value={message} onChange={(ev) => setMessage(ev.target.value)} placeholder="e.g. I missed this topic in my batch / my batch timing clashes today" className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 text-xs focus:outline-none focus:border-[#483ec7]" />
            </label>
            <p className="text-[11px] text-slate-500 mt-2">{requestFor.trainerName || 'The trainer'} gets a notification. You'll be notified when they accept or reject.</p>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setRequestFor(null)} className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700">Cancel</button>
              <button onClick={sendRequest} disabled={busy} className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#483ec7] hover:bg-[#3b32a8] text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send request'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
