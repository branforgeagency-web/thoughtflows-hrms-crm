import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Video, Clock, User, CheckCircle2, AlertCircle } from 'lucide-react';
import LiveClassroom from './LiveClassroom';
import { forgetMeeting, meetingToResume, rememberMeeting } from './meeting/resumeMeeting';
import { getPublicMeeting, joinPublicMeeting } from '../services/api';

// Public meeting page: /join/meet/<code> — anyone with the link (no login).
// Enter your name and email ID (both required), wait for the host to start, then join.
const ROOM_DELETED = 5; // LiveKit DisconnectReason: host ended the meeting
const REMOVED = 4; // …the host removed this person
const NAME_KEY = 'tf_meeting_guest_name';
const EMAIL_KEY = 'tf_meeting_guest_email';
const GUEST_KEY = 'tf_meeting_guest_id';
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const readLS = (k) => { try { return localStorage.getItem(k) || ''; } catch (_) { return ''; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
const guestId = () => {
  let id = readLS(GUEST_KEY);
  if (!id) { id = Math.random().toString(36).slice(2, 14); writeLS(GUEST_KEY, id); }
  return id;
};

export default function MeetingJoinPage({ code }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [name, setName] = useState(readLS(NAME_KEY));
  const [email, setEmail] = useState(readLS(EMAIL_KEY));
  const [inMeeting, setInMeeting] = useState(false);
  const [ended, setEnded] = useState(false);
  // Page refreshed during the meeting → go straight back in, with the mic and camera as they were
  const [resume, setResume] = useState(() => meetingToResume('guest', code));
  const [resuming, setResuming] = useState(Boolean(resume));
  const meeting = useMemo(() => ({ startWith: resume }), [resume]);

  const load = useCallback(async () => {
    try {
      const d = await getPublicMeeting(code);
      setInfo(d);
      if (d.ended || d.cancelled) setEnded(true);
      setError('');
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not load this meeting. Check your internet and refresh.');
    }
  }, [code]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!resuming || (!info && !error)) return;
    if (info?.isLive && info.allowGuests && name.trim().length >= 2 && validEmail(email)) setInMeeting(true);
    setResuming(false);
  }, [resuming, info, error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (inMeeting) rememberMeeting('guest', code); }, [inMeeting, code]);
  useEffect(() => {
    if (inMeeting || ended || !info || info.isLive) return undefined;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [inMeeting, ended, info, load]);

  if (inMeeting) {
    return (
      <div className="fixed inset-0 bg-[#030b0f]">
        <LiveClassroom
          getJoinDetails={() => joinPublicMeeting(code, { name: name.trim(), email: email.trim().toLowerCase(), guestId: guestId() })}
          meeting={meeting}
          height="100%"
          onLeft={(reason) => {
            setInMeeting(false);
            forgetMeeting();
            setResume(null);
            if (reason === REMOVED) setError('The host removed you from this meeting.');
            if (reason === ROOM_DELETED) { setEnded(true); setInfo((i) => (i ? { ...i, isLive: false } : i)); }
          }}
        />
      </div>
    );
  }

  const canJoin = info?.isLive && info.allowGuests && name.trim().length >= 2 && validEmail(email);
  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-[#e8f7f5] to-white flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-teal-100 p-6 space-y-5">
        <div className="text-center">
          <div className="text-[11px] font-bold tracking-widest text-teal-700 uppercase">Thoughtflows Academy</div>
          <h1 className="text-xl font-extrabold text-slate-900 mt-1">{info?.title || 'Meeting'}</h1>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" /><span>{error}</span>
          </div>
        )}
        {!info && !error && (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
            <RefreshCw className="w-5 h-5 animate-spin text-teal-600" />Loading the meeting…
          </div>
        )}

        {info && (
          <>
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-sm text-slate-700">
              <div className="flex items-center gap-2"><User className="w-4 h-4 text-teal-600" />Host: <b>{info.hostName}</b></div>
              {info.scheduledAt && <div className="flex items-center gap-2"><Clock className="w-4 h-4 text-teal-600" />{new Date(info.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {info.durationMin} min</div>}
            </div>

            {ended ? (
              <div className="text-center space-y-2 py-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <div className="font-bold text-slate-900">{info.cancelled ? 'This meeting was cancelled' : 'This meeting has ended'}</div>
                <div className="text-sm text-slate-500">Please contact the host if you need a new link.</div>
              </div>
            ) : !info.allowGuests ? (
              <div className="text-center text-sm text-slate-600 py-2">This meeting is only for invited ThoughtFlows staff. Please join from your dashboard.</div>
            ) : (
              <>
                <label className="block">
                  <span className="text-xs font-bold text-slate-600 block mb-1">Your name <span className="text-rose-600">*</span></span>
                  <input required autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); writeLS(NAME_KEY, e.target.value); }} maxLength={60} placeholder="Enter your name" className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:border-teal-600" />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-600 block mb-1">Your email ID <span className="text-rose-600">*</span></span>
                  <input required type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => { setEmail(e.target.value); writeLS(EMAIL_KEY, e.target.value.trim()); }} maxLength={120} placeholder="Enter your email ID" className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:border-teal-600" />
                  {email.trim() && !validEmail(email)
                    ? <span className="text-xs text-rose-600 block mt-1">Enter a full email ID, like name@gmail.com</span>
                    : <span className="text-xs text-slate-500 block mt-1">Students and staff: use the same email ID as your ThoughtFlows login.</span>}
                </label>
                {info.isLive ? (
                  <button onClick={() => setInMeeting(true)} disabled={!canJoin}
                    className="w-full py-4 rounded-2xl bg-[#009688] hover:bg-[#00897b] text-white text-base font-bold flex items-center justify-center gap-2 shadow-md disabled:opacity-50">
                    <Video className="w-5 h-5" />Join meeting
                  </button>
                ) : (
                  <div className="text-center space-y-2 py-2">
                    <div className="flex items-center justify-center gap-2 text-sm font-semibold text-amber-700">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />Waiting for the host to start…
                    </div>
                    <div className="text-xs text-slate-500">Keep this page open. The Join button appears automatically.</div>
                  </div>
                )}
              </>
            )}
            <ul className="text-xs text-slate-500 space-y-1 list-disc pl-4">
              <li>Works in your phone or computer browser — no app or login needed.</li>
              <li>Tap <b>Allow</b> when asked for microphone and camera.</li>
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
