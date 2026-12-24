import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Video, Plus, Zap, Copy, Users, Clock, X, RefreshCw, Search, Link2, CalendarDays, StickyNote, Crown, LogOut, Minimize2, Maximize2 } from 'lucide-react';
import LiveClassroom from './LiveClassroom';
import ClassRecordButton from './ClassRecordButton';
import { forgetMeeting, meetingToResume, rememberMeeting } from './meeting/resumeMeeting';
import { getMeetingRecordState, setMeetingRecording, getMeetingRecordingUrl } from '../services/api';
import { getMyMeetings, getMeetingColleagues, createMeeting, updateMeeting, startMeeting, joinMeeting, endMeeting, onDataUpdate, getMeeting, getMeetingPeople, setMeetingHost } from '../services/api';

// Meetings — a trainer's own meeting room in the ThoughtFlows Live Classroom:
//   • Personal meeting (anyone with the link, e.g. a parent / candidate / vendor)
//   • Team meeting (invite colleagues — they get a notification and a Join button)
//   • 1:1 with a colleague
// Instant ("start now") or scheduled. Guests join from /join/meet/<code> without logging in.

const KINDS = [
  { v: 'team', label: 'Team meeting', tone: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { v: 'personal', label: 'Personal', tone: 'bg-teal-50 text-teal-700 border-teal-200' },
  { v: 'one_on_one', label: '1:1', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  { v: 'other', label: 'Other', tone: 'bg-slate-50 text-slate-600 border-slate-200' }
];
const kindOf = (v) => KINDS.find((k) => k.v === v) || KINDS[3];
const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const fmtWhen = (d) => (d ? new Date(d).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Now');
const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white';
const card = 'bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm';
const localInputValue = (d) => {
  const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return x.toISOString().slice(0, 16);
};

export default function MeetingsPanel({ roster: trainerRoster = [], myKey = '' }) {
  // Invite list = all active employees (Trainers, HR, CCCP, Marketing, Leadership, etc.) + any passed roster
  const [colleagues, setColleagues] = useState([]);
  useEffect(() => {
    getMeetingColleagues().then((list) => {
      if (Array.isArray(list)) setColleagues(list);
    }).catch(() => {});
  }, []);
  const roster = useMemo(() => [...colleagues, ...(trainerRoster || [])], [colleagues, trainerRoster]);
  const [meetings, setMeetings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');
  const [watching, setWatching] = useState(null); // { title, url }
  const watchRecording = async (m) => {
    try { const r = await getMeetingRecordingUrl(m._id); setWatching({ title: m.title, url: r.url }); }
    catch (e) { setToast(`⚠ ${e?.response?.data?.error || e.message}`); setTimeout(() => setToast(''), 6000); }
  };
  const [formOpen, setFormOpen] = useState(false);
  const [inMeeting, setInMeeting] = useState(null); // meeting object while in the call
  const [minimized, setMinimized] = useState(false);
  const [notesFor, setNotesFor] = useState(null);
  const [hostPanel, setHostPanel] = useState(null); // null | 'manage' | 'leave'
  const [inRoom, setInRoom] = useState(false); // connected: the meeting's own toolbar has Leave
  const meetingId = inMeeting?._id;
  // Page refreshed during a meeting → go straight back in, with the mic and camera as they were
  const [resume] = useState(() => meetingToResume('staff'));
  const [resuming, setResuming] = useState(Boolean(resume));
  const resumeMedia = useRef(resume);
  useEffect(() => {
    if (!resume) return undefined;
    let off = false;
    getMeeting(resume.id)
      .then((m) => {
        if (off) return;
        if (m.isLive) { setMinimized(Boolean(resume.minimized)); setInMeeting(m); } else flash('This meeting has ended.');
      })
      .catch(() => { if (!off) flash('⚠ Could not go back into the meeting. Open Meetings and click Join.', 8000); })
      .finally(() => { if (!off) setResuming(false); });
    return () => { off = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (meetingId) rememberMeeting('staff', meetingId, { minimized });
    else if (!resuming) { forgetMeeting(); resumeMedia.current = null; }
  }, [meetingId, minimized, resuming]);
  useEffect(() => () => forgetMeeting(), []); // signed out or left the dashboard
  // While in the call, keep host status fresh (someone may make you host / co-host, or end it)
  useEffect(() => {
    if (!meetingId) return undefined;
    let stop = false;
    const tick = async () => {
      try {
        const m = await getMeeting(meetingId);
        if (stop) return;
        if (m.status === 'ended' || m.status === 'cancelled') { setInMeeting(null); setHostPanel(null); load(); return; }
        setInMeeting((cur) => {
          if (!cur || cur._id !== m._id) return cur;
          if (!cur.isHost && m.isHost) { setToast('👑 You are now a host of this meeting'); setTimeout(() => setToast(''), 6000); }
          return { ...cur, ...m };
        });
      } catch (_) { /* keep going */ }
    };
    const t = setInterval(tick, 8000);
    return () => { stop = true; clearInterval(t); };
  }, [meetingId]); // eslint-disable-line react-hooks/exhaustive-deps
  const flash = (m, ms = 4000) => { setToast(m); setTimeout(() => setToast(''), ms); };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getMyMeetings();
      setMeetings(Array.isArray(list) ? list : []);
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not load meetings')}`);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate?.((t) => { if (t === 'meetings') load(); }), [load]);
  // Keep "live now" fresh for invitees waiting on the host
  useEffect(() => {
    if (inMeeting) return undefined;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [inMeeting, load]);

  const now = Date.now();
  const live = meetings.filter((m) => m.isLive);
  const upcoming = meetings
    .filter((m) => !m.isLive && m.status === 'scheduled' && (!m.scheduledAt || new Date(m.scheduledAt).getTime() + (m.durationMin || 60) * 60000 > now))
    .sort((a, b) => new Date(a.scheduledAt || 0) - new Date(b.scheduledAt || 0));
  const past = meetings
    .filter((m) => !live.includes(m) && !upcoming.includes(m))
    .sort((a, b) => new Date(b.startedAt || b.scheduledAt || b.createdAt) - new Date(a.startedAt || a.scheduledAt || a.createdAt));

  const copyLink = async (m) => {
    try { await navigator.clipboard.writeText(m.joinLink); flash('✓ Meeting link copied'); } catch (_) { window.prompt('Copy this meeting link:', m.joinLink); }
  };
  const shareWhatsApp = (m) => {
    const text = `📹 *${m.title}*\n🗓 ${fmtWhen(m.scheduledAt)} (${m.durationMin} min)\n👤 Host: ${m.hostName}\n\n▶ Join: ${m.joinLink}\n\nWorks in your phone or computer browser — no app or login needed.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  const begin = async (m) => {
    try {
      const started = m.isLive ? m : await startMeeting(m._id);
      setMinimized(false);
      setInMeeting(started);
      load();
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not start the meeting')}`, 6000);
    }
  };
  const join = (m) => { setMinimized(false); setInMeeting(m); };
  const end = async (m) => {
    if (!window.confirm(`End "${m.title}" for everyone?`)) return;
    try {
      await endMeeting(m._id);
      setInMeeting(null);
      setMinimized(false);
      flash('✓ Meeting ended');
      load();
      setNotesFor({ ...m, isLive: false });
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not end the meeting')}`);
    }
  };
  const cancel = async (m) => {
    if (!window.confirm(`Cancel "${m.title}"? Invited colleagues will be notified.`)) return;
    try { await updateMeeting(m._id, { cancel: true }); flash('Meeting cancelled'); load(); } catch (e) { flash(`⚠ ${errOf(e, 'Could not cancel')}`); }
  };

  // Host: hand over, leave or end for all. Others just go out.
  const leaveCall = () => { if (inMeeting?.isHost) setHostPanel('leave'); else { setInMeeting(null); setMinimized(false); load(); } };

  // ------------------------------------------------------------- in the call
  const callOverlay = inMeeting ? (
    <>
      {minimized && (
        <div className="fixed bottom-5 right-5 z-[95] bg-[#07151c] border-2 border-teal-500/60 rounded-2xl shadow-2xl p-3.5 flex items-center gap-3 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate max-w-[180px]">{inMeeting.title}</div>
              <div className="text-[10px] text-teal-300">{kindOf(inMeeting.kind).label} · Host {inMeeting.hostName}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setMinimized(false)}
              className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              title="Expand meeting"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Full View</span>
            </button>
            <button
              onClick={() => { if (inMeeting.isHost) { setMinimized(false); setHostPanel('leave'); } else { setInMeeting(null); setMinimized(false); load(); } }}
              className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              title="Leave meeting"
            >
              <X className="w-3.5 h-3.5" />
              <span>Leave</span>
            </button>
          </div>
        </div>
      )}
      <div
        className={
          minimized
            ? 'fixed inset-0 -z-10 opacity-0 pointer-events-none flex flex-col bg-[#030b0f]'
            : 'fixed inset-0 z-[95] bg-[#030b0f] flex flex-col'
        }
        aria-hidden={minimized}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#0c1921] border-b border-white/10">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />{inMeeting.title}</div>
            <div className="text-[11px] text-slate-400">{kindOf(inMeeting.kind).label} · Host {inMeeting.hostName}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {inMeeting.joinLink && (
              <button onClick={() => copyLink(inMeeting)} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Copy className="w-3.5 h-3.5" /><span className="hidden sm:inline">Copy link</span></button>
            )}
            <button onClick={() => setMinimized(true)} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer" title="Minimize meeting (keeps screen share & audio active)">
              <Minimize2 className="w-3.5 h-3.5" /><span className="hidden sm:inline">Minimize</span>
            </button>
            {inMeeting.isHost && (
              <ClassRecordButton kind="meeting" sessionId={inMeeting._id} getState={getMeetingRecordState} setRecording={setMeetingRecording}
                onMessage={(m) => { setToast(m); setTimeout(() => setToast(''), 6000); }} />
            )}
            {!inRoom && <button onClick={leaveCall} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" />Leave</button>}
          </div>
        </div>
        {!minimized && toast && <div className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold">{toast}</div>}
        <div className="flex-1 min-h-0">
          <LiveClassroom
            key={inMeeting._id}
            getJoinDetails={() => joinMeeting(inMeeting._id)}
            isHost={Boolean(inMeeting.isHost)}
            meeting={{ meeting: inMeeting, startWith: resumeMedia.current, onLeave: leaveCall, onManageHosts: () => setHostPanel('manage'), onCopyLink: inMeeting.joinLink ? () => copyLink(inMeeting) : null, onConnected: setInRoom }}
            height="100%"
            onLeft={(reason) => { setInMeeting(null); setMinimized(false); setHostPanel(null); if (reason === 4) flash('The host removed you from this meeting.', 6000); load(); }}
          />
        </div>
        {hostPanel && (
          <HostControls
            meeting={inMeeting}
            mode={hostPanel}
            onClose={() => setHostPanel(null)}
            onUpdated={(m) => setInMeeting((cur) => ({ ...cur, ...m }))}
            onLeave={() => { setHostPanel(null); setInMeeting(null); setMinimized(false); load(); }}
            onEndAll={() => { setHostPanel(null); end(inMeeting); }}
          />
        )}
      </div>
    </>
  ) : resuming && !resume.minimized ? (
    <div role="status" className="fixed inset-0 z-[95] bg-[#030b0f] flex flex-col items-center justify-center gap-3 text-sm font-semibold text-white">
      <RefreshCw className="w-6 h-6 animate-spin text-teal-400" />Taking you back into the meeting…
    </div>
  ) : null;

  // ------------------------------------------------------------- list
  const MeetingCard = ({ m }) => {
    const k = kindOf(m.kind);
    return (
      <div className={`rounded-2xl border p-4 ${m.isLive ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-white'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {m.isLive && <span className="inline-flex items-center gap-1 text-[10px] font-black text-rose-600"><span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />LIVE</span>}
              <span className="text-sm font-bold text-slate-900">{m.title}</span>
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${k.tone}`}>{k.label}</span>
              {m.status === 'cancelled' && <span className="text-[10px] font-bold text-slate-500">Cancelled</span>}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-1"><CalendarDays className="w-3 h-3" />{fmtWhen(m.startedAt && m.isLive ? m.startedAt : m.scheduledAt)} · {m.durationMin} min</span>
              <span>Host: <b className="text-slate-700">{m.isHost ? 'You' : m.hostName}</b>{m.hostBranch ? ` · ${m.hostBranch}` : ''}</span>
              {(m.invitees || []).length > 0 && <span className="flex items-center gap-1"><Users className="w-3 h-3" />{m.invitees.length} invited</span>}
              {m.participants?.length > 0 && <span>{m.participants.length} joined</span>}
              {m.allowGuests && <span className="flex items-center gap-1"><Link2 className="w-3 h-3" />Guests with link</span>}
            </div>
            {m.agenda && <div className="text-[11px] text-slate-600 mt-1.5 line-clamp-2">{m.agenda}</div>}
            {m.notes && <div className="text-[11px] text-slate-600 mt-1.5 bg-slate-50 rounded-lg px-2 py-1 line-clamp-3">📝 {m.notes}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {m.status !== 'cancelled' && m.status !== 'ended' && m.joinLink && (
              <>
                <button onClick={() => copyLink(m)} className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50" title="Copy link"><Copy className="w-3.5 h-3.5" /></button>
                <button onClick={() => shareWhatsApp(m)} className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100" title="Share on WhatsApp">WhatsApp</button>
              </>
            )}
            {m.isHost && m.status === 'scheduled' && !m.isLive && (
              <>
                <button onClick={() => cancel(m)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-100">Cancel</button>
                <button onClick={() => begin(m)} className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold flex items-center gap-1"><Video className="w-3.5 h-3.5" />Start</button>
              </>
            )}
            {m.isLive && (
              <button onClick={() => (m.isHost ? begin(m) : join(m))} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center gap-1"><Video className="w-3.5 h-3.5" />{m.isHost ? 'Rejoin' : 'Join'}</button>
            )}
            {!m.isHost && !m.isLive && m.status === 'scheduled' && <span className="text-[11px] font-semibold text-amber-700 flex items-center gap-1"><Clock className="w-3 h-3" />Waiting for host</span>}
            {m.status === 'ended' && ['ready', 'processing', 'recording'].includes(m.recordingStatus) && (
              <button onClick={() => watchRecording(m)} className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-[11px] font-bold text-rose-700 hover:bg-rose-50 flex items-center gap-1"><Video className="w-3.5 h-3.5" />Watch recording</button>
            )}
            {m.isHost && m.status === 'ended' && m.recordingStatus === 'failed' && (
              <span title={m.recordingError || ''} className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">Recording failed</span>
            )}
            {m.isHost && m.status === 'ended' && (
              <button onClick={() => setNotesFor(m)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50 flex items-center gap-1"><StickyNote className="w-3.5 h-3.5" />{m.notes ? 'Edit notes' : 'Add notes'}</button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 max-w-[1100px]">
      {watching && (
        <div className="fixed inset-0 z-[140] bg-black/80 flex items-center justify-center p-4" onClick={() => setWatching(null)}>
          <div className="w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-white mb-2"><span className="text-sm font-bold truncate">{watching.title} — recording</span><button onClick={() => setWatching(null)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"><X className="w-4 h-4" /></button></div>
            <video src={watching.url} controls autoPlay controlsList="nodownload noremoteplayback" disablePictureInPicture onContextMenu={(e) => e.preventDefault()} className="w-full max-h-[80vh] rounded-xl bg-black" />
          </div>
        </div>
      )}
      {toast && <div className="p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold">{toast}</div>}

      <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-sm font-black text-slate-900 flex items-center gap-2"><Video className="w-4 h-4 text-teal-700" />My meetings</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">Run personal, team and 1:1 meetings in the ThoughtFlows classroom. Invite colleagues, or share the link with anyone — no app or login needed.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          <button onClick={() => setFormOpen('instant')} className="px-3 py-2 rounded-xl border border-teal-300 bg-teal-50 text-teal-800 text-xs font-bold flex items-center gap-1.5 hover:bg-teal-100"><Zap className="w-3.5 h-3.5" />Meet now</button>
          <button onClick={() => setFormOpen('schedule')} className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5"><Plus className="w-3.5 h-3.5" />Schedule meeting</button>
        </div>
      </div>

      {live.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-rose-600 uppercase tracking-wide">Live now</h3>
          {live.map((m) => <MeetingCard key={m._id} m={m} />)}
        </section>
      )}
      <section className="space-y-2">
        <h3 className="text-xs font-black text-slate-500 uppercase tracking-wide">Upcoming</h3>
        {upcoming.length === 0 && <div className={`${card} text-center text-xs text-slate-400 py-6`}>{loading ? 'Loading…' : 'No upcoming meetings. Use Meet now or Schedule meeting.'}</div>}
        {upcoming.map((m) => <MeetingCard key={m._id} m={m} />)}
      </section>
      {past.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-slate-500 uppercase tracking-wide">Past 30 days</h3>
          {past.map((m) => <MeetingCard key={m._id} m={m} />)}
        </section>
      )}

      {formOpen && (
        <MeetingForm
          instant={formOpen === 'instant'}
          roster={roster}
          myKey={myKey}
          onClose={() => setFormOpen(false)}
          onCreated={(m, startNow) => {
            setFormOpen(false);
            load();
            if (startNow) begin(m);
            else flash('✓ Meeting scheduled — invited colleagues have been notified');
          }}
        />
      )}
      {notesFor && <NotesModal meeting={notesFor} onClose={() => setNotesFor(null)} onSaved={() => { setNotesFor(null); load(); flash('✓ Notes saved'); }} />}
      {callOverlay && createPortal(callOverlay, document.body)}
    </div>
  );
}

// Host controls
//   manage → make someone host (hand over) or co-host, remove co-hosts
//   leave  → "Assign a new host and leave" · "Leave (meeting keeps running)" · "End for all"
function HostControls({ meeting, mode, onClose, onUpdated, onLeave, onEndAll }) {
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [pick, setPick] = useState('');
  const loadPeople = useCallback(() => { getMeetingPeople(meeting._id).then(setPeople).catch((e) => { setPeople([]); setError(errOf(e, 'Could not load people')); }); }, [meeting._id]);
  useEffect(() => { loadPeople(); const t = setInterval(loadPeople, 10000); return () => clearInterval(t); }, [loadPeople]);
  const act = async (p, action, leave = false) => {
    setBusy(`${p.key}${action}`); setError('');
    try {
      const m = await setMeetingHost(meeting._id, { key: p.key, name: p.name, action, leave });
      if (leave) { onLeave(); return; }
      onUpdated(m); loadPeople();
    } catch (e) { setError(errOf(e, 'Could not change host')); }
    setBusy('');
  };
  const inCall = (people || []).filter((p) => p.inCall);
  const otherHosts = (meeting.coHosts || []).length + (meeting.isOwner ? 0 : 1);
  const btn = 'px-2.5 py-1 rounded-lg text-[11px] font-bold disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md p-5 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">{mode === 'leave' ? <><LogOut className="w-4 h-4 text-slate-600" />Leave meeting</> : <><Crown className="w-4 h-4 text-amber-500" />Hosts</>}</h3>
            <p className="text-xs text-slate-500">Host: <b>{meeting.isOwner ? 'You' : meeting.hostName}</b>{(meeting.coHosts || []).length > 0 && <> · Co-hosts: {meeting.coHosts.map((c) => c.name).join(', ')}</>}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>
        {error && <div className="mb-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}

        {mode === 'leave' ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
              <div className="text-xs font-bold text-slate-800 mb-2">Assign a new host and leave</div>
              {people === null ? <div className="text-xs text-slate-500">Loading…</div> : inCall.length ? (
                <div className="flex gap-2">
                  <select value={pick} onChange={(e) => setPick(e.target.value)} className={inputCls}>
                    <option value="">Choose who will be host</option>
                    {inCall.map((p) => <option key={p.key} value={p.key}>{p.name}{p.isCoHost ? ' (co-host)' : ''}</option>)}
                  </select>
                  <button type="button" disabled={!pick || Boolean(busy)} onClick={() => act(inCall.find((p) => p.key === pick), 'make_host', true)} className={`${btn} bg-amber-500 hover:bg-amber-400 text-white whitespace-nowrap px-3`}>Assign & leave</button>
                </div>
              ) : <div className="text-xs text-slate-500">No other colleague is in the call right now (guests can't be host).</div>}
            </div>
            <button type="button" onClick={onLeave} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 text-left">
              Leave — keep the meeting running<div className="text-[10.5px] font-medium text-slate-500">{otherHosts > 0 ? 'Other hosts stay in charge.' : 'Others can carry on; you can rejoin and end it later from Meetings.'}</div>
            </button>
            <button type="button" onClick={onEndAll} className="w-full px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold">End meeting for all</button>
          </div>
        ) : (
          <div className="space-y-1">
            {people === null && <div className="text-xs text-slate-500">Loading…</div>}
            {people && !people.length && <div className="text-xs text-slate-500">No colleagues in the call yet. Guests who joined with the link can't be made host.</div>}
            {(people || []).map((p) => (
              <div key={p.key} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0">
                <div className="text-xs">
                  <span className="font-bold text-slate-800">{p.name}</span>
                  <span className={`ml-2 text-[10px] font-bold ${p.inCall ? 'text-emerald-600' : 'text-slate-400'}`}>{p.inCall ? '● in call' : 'invited'}</span>
                  {p.isOwner && <span className="ml-1 text-[10px] font-bold text-amber-600">Host</span>}
                  {p.isCoHost && <span className="ml-1 text-[10px] font-bold text-amber-600">Co-host</span>}
                </div>
                <div className="flex gap-1.5">
                  {!p.isOwner && <button type="button" disabled={Boolean(busy)} onClick={() => { if (window.confirm(`Make ${p.name} the host? You will stay as co-host.`)) act(p, 'make_host'); }} className={`${btn} bg-amber-500 hover:bg-amber-400 text-white`}>Make host</button>}
                  {!p.isOwner && !p.isCoHost && <button type="button" disabled={Boolean(busy)} onClick={() => act(p, 'add_cohost')} className={`${btn} border border-amber-300 text-amber-700 hover:bg-amber-50`}>Make co-host</button>}
                  {p.isCoHost && <button type="button" disabled={Boolean(busy)} onClick={() => act(p, 'remove_cohost')} className={`${btn} border border-slate-200 text-slate-600 hover:bg-slate-50`}>Remove co-host</button>}
                </div>
              </div>
            ))}
            <p className="text-[10.5px] text-slate-400 pt-2">Hosts and co-hosts can start the meeting, end it for everyone and make others host.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function MeetingForm({ instant, roster, myKey, onClose, onCreated }) {
  const [title, setTitle] = useState(instant ? 'Quick meeting' : '');
  const [kind, setKind] = useState('team');
  const [when, setWhen] = useState(() => { const d = new Date(Date.now() + 60 * 60000); d.setMinutes(0, 0, 0); return localInputValue(d); });
  const [durationMin, setDurationMin] = useState(60);
  const [agenda, setAgenda] = useState('');
  const [allowGuests, setAllowGuests] = useState(true);
  const [invitees, setInvitees] = useState([]);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const people = useMemo(() => {
    const seen = new Set();
    const seenNames = new Set();
    const query = q.trim().toLowerCase();
    return (roster || [])
      .map((t) => {
        const dept = String(t.department || '').trim();
        const r = String(t.role || '').trim();
        const roleLabel = dept && r && !r.toLowerCase().includes(dept.toLowerCase()) ? `${dept} · ${r}` : (r || dept);
        return { key: String(t.trainerId || t.id || ''), name: t.trainerName || t.name || '', branch: t.branchName || t.branch || '', role: roleLabel };
      })
      .filter((p) => {
        const nameKey = p.name.trim().toLowerCase();
        if (!p.key || !nameKey || p.key === String(myKey)) return false;
        if (seen.has(p.key) || seenNames.has(nameKey)) return false;
        seen.add(p.key);
        seenNames.add(nameKey);
        return true;
      })
      .filter((p) => !query || `${p.name} ${p.branch} ${p.role}`.toLowerCase().includes(query))
      .sort((a, b) => a.branch.localeCompare(b.branch) || a.name.localeCompare(b.name));
  }, [roster, myKey, q]);
  const picked = new Set(invitees.map((i) => i.key));
  const toggle = (p) => setInvitees((list) => (picked.has(p.key) ? list.filter((i) => i.key !== p.key) : [...list, { key: p.key, name: p.name, branch: p.branch }]));

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) { setError('Give the meeting a title'); return; }
    setSaving(true);
    setError('');
    try {
      const m = await createMeeting({
        title: title.trim(), kind, agenda, durationMin: Number(durationMin) || 60, allowGuests, invitees,
        startNow: instant, scheduledAt: instant ? null : new Date(when).toISOString()
      });
      onCreated(m, instant);
    } catch (err) {
      setError(errOf(err, 'Could not create the meeting'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <form onSubmit={submit} className="bg-white rounded-2xl w-full max-w-xl p-6 max-h-[90vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">{instant ? 'Meet now' : 'Schedule a meeting'}</h3>
            <p className="text-xs text-slate-500">{instant ? 'Opens the meeting room right away. Invite colleagues or share the link.' : 'Invited colleagues are notified and see a Join button when you start.'}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>
        {error && <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="sm:col-span-2 block">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. Weekly trainers sync" className={inputCls} />
          </label>
          <label className="block">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Type</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
              {KINDS.map((k) => <option key={k.v} value={k.v}>{k.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Duration</span>
            <select value={durationMin} onChange={(e) => setDurationMin(e.target.value)} className={inputCls}>
              {[15, 30, 45, 60, 90, 120, 180].map((n) => <option key={n} value={n}>{n < 60 ? `${n} min` : `${n / 60} hr${n > 60 ? 's' : ''}`}</option>)}
            </select>
          </label>
          {!instant && (
            <label className="sm:col-span-2 block">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Date & time</span>
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={inputCls} />
            </label>
          )}
          <label className="sm:col-span-2 block">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Agenda (optional)</span>
            <textarea rows={2} value={agenda} onChange={(e) => setAgenda(e.target.value)} maxLength={2000} placeholder="What will you discuss?" className={inputCls} />
          </label>
        </div>

        <div>
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Invite colleagues ({invitees.length})</span>
          {invitees.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {invitees.map((i) => (
                <span key={i.key} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-teal-50 border border-teal-200 text-[11px] font-semibold text-teal-800">
                  {i.name}{i.branch ? ` · ${i.branch}` : ''}
                  <button type="button" onClick={() => toggle(i)} className="text-teal-600 hover:text-rose-600"><X className="w-3 h-3" /></button>
                </span>
              ))}
            </div>
          )}
          <div className="relative mb-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, branch or role" className={`${inputCls} pl-8`} />
          </div>
          <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
            {people.length === 0 && <p className="text-xs text-slate-400 text-center py-4">No colleagues match.</p>}
            {people.map((p) => (
              <label key={p.key} className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50">
                <input type="checkbox" checked={picked.has(p.key)} onChange={() => toggle(p)} className="w-4 h-4 accent-teal-600" />
                <span className="font-semibold text-slate-800">{p.name}</span>
                <span className="text-[10px] text-slate-400">{[p.branch, p.role].filter(Boolean).join(' · ')}</span>
              </label>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
          <input type="checkbox" checked={allowGuests} onChange={(e) => setAllowGuests(e.target.checked)} className="w-4 h-4 accent-teal-600" />
          Anyone with the link can join <span className="text-slate-400">(guests outside the app — they enter their name and email ID)</span>
        </label>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl text-xs font-bold bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-50">
            {saving ? 'Saving…' : instant ? 'Start meeting' : 'Schedule & notify'}
          </button>
        </div>
      </form>
    </div>
  );
}

function NotesModal({ meeting, onClose, onSaved }) {
  const [notes, setNotes] = useState(meeting.notes || '');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await updateMeeting(meeting._id, { notes }); onSaved(); } catch (e) { alert(errOf(e, 'Could not save notes')); } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-bold text-slate-900">Meeting notes · {meeting.title}</h3>
        <p className="text-xs text-slate-500">Decisions, action points, who does what — visible to you and the invited colleagues.</p>
        <textarea rows={7} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} className={inputCls} placeholder="• Decision…&#10;• Action: …" />
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Later</button>
          <button onClick={save} disabled={saving} className="px-5 py-2 rounded-xl text-xs font-bold bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save notes'}</button>
        </div>
      </div>
    </div>
  );
}
