import React, { useEffect, useMemo, useState } from 'react';
import { localDateKey, rosterWeekOf, getWeekRangeString } from '../utils/dateUtils';
import { AlertTriangle, CalendarOff, Trash2, Lock } from 'lucide-react';
import { parseSlotToRange, minutesToLabel, evaluateDemoSlot } from '../utils/slotUtils';
import { addTrainerLeave, deleteTrainerLeave, getTeamRoster, onDataUpdate } from '../services/api';

// Shift, scheduled classes and demo-notification eligibility — all read from
// the trainer's roster record (admin: Trainer Settings) and real demo bookings.
export default function TrainingShiftAvailability({ trainer, demos = [], batches = [], onTrainerUpdated }) {
  const [testSlot, setTestSlot] = useState('');
  const todayKey = localDateKey();
  const [leaveForm, setLeaveForm] = useState({ from: '', to: '', reason: '', leaveType: '' });
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveMsg, setLeaveMsg] = useState('');
  const upcomingLeaves = (trainer?.leaves || []).filter((l) => (l.to || l.from) >= todayKey).sort((a, b) => a.from.localeCompare(b.from));
  const onLeaveToday = upcomingLeaves.some((l) => l.status !== 'rejected' && l.status !== 'pending' && l.from <= todayKey && (l.to || l.from) >= todayKey);

  // Weekly roster set by the Head of Trainer (Leadership → Trainer Roster), same
  // pattern as HR's read-only "My Shift Roster" card.
  const [teamRosterData, setTeamRosterData] = useState(null);
  const trainerName = trainer?.trainerName || '';

  useEffect(() => {
    if (!trainerName) return undefined;
    const loadRoster = async () => {
      try {
        const tData = await getTeamRoster({ departmentCode: 'ACAD' }).catch(() => []);
        if (Array.isArray(tData) && tData.length > 0) {
          const uFirst = trainerName.split(' ')[0].toLowerCase();
          const exact = tData.find((m) => (m.name || '').toLowerCase() === trainerName.toLowerCase());
          const byFirst = tData.filter((m) => (m.name || '').toLowerCase().split(' ')[0] === uFirst);
          const myRec = exact || (byFirst.length === 1 ? byFirst[0] : null);
          setTeamRosterData(myRec || null);
        }
      } catch (e) {
        console.warn('Trainer roster fetch notice:', e.message);
      }
    };
    loadRoster();
    const unsub = onDataUpdate((entity) => {
      if (entity === 'team') loadRoster();
    });
    return unsub;
  }, [trainerName]);

  // True only when this trainer's name was matched unambiguously against the
  // Head-of-Trainer-managed roster — if it's false, the grid below is a generic
  // placeholder week, not a roster the Head of Trainer actually set for them.
  const rosterMatched = Boolean(teamRosterData && Array.isArray(teamRosterData?.weeklySchedule) && teamRosterData.weeklySchedule.length);

  const weeklyRosterDays = useMemo(() => {
    const baseDays = rosterWeekOf(teamRosterData);
    return baseDays.map((item) => {
      const dayLabel = item.day || `${item.dayKey || ''} ${item.dateStr || ''}`.trim();
      const isOffDay = item.type === 'off' || item.timing === 'Week Off' || item.timing === 'On Leave' || item.isOff;
      return {
        ...item,
        day: dayLabel,
        timing: item.timing || (isOffDay ? 'Week Off' : '10–7'),
        isOff: isOffDay
      };
    });
  }, [teamRosterData]);

  const saveLeave = async () => {
    if (!leaveForm.from) { setLeaveMsg('Pick a start date'); return; }
    if (leaveForm.leaveType === 'Long Break' && !leaveForm.to) { setLeaveMsg('Pick the end date of the long break'); return; }
    setLeaveBusy(true); setLeaveMsg('');
    try {
      const res = await addTrainerLeave(trainer.trainerId, leaveForm);
      if (onTrainerUpdated) onTrainerUpdated(res.trainer);
      setLeaveForm({ from: '', to: '', reason: '', leaveType: '' });
      setLeaveMsg(`✓ Leave request sent to your Team Lead, Manager and Department Head for approval.${res.clashes ? ` ${res.clashes} booked demo${res.clashes > 1 ? 's' : ''} in this period — HR has been asked to reschedule.` : ''}`);
    } catch (e) {
      setLeaveMsg(e?.response?.data?.error || e.message);
    } finally {
      setLeaveBusy(false);
    }
  };
  const removeLeave = async (id) => {
    setLeaveBusy(true); setLeaveMsg('');
    try {
      const res = await deleteTrainerLeave(trainer.trainerId, id);
      if (onTrainerUpdated) onTrainerUpdated(res.trainer);
    } catch (e) {
      setLeaveMsg(e?.response?.data?.error || e.message);
    } finally {
      setLeaveBusy(false);
    }
  };

  const shiftStart = Number.isFinite(trainer?.shiftStartMin) ? trainer.shiftStartMin : null;
  const shiftEnd = Number.isFinite(trainer?.shiftEndMin) ? trainer.shiftEndMin : null;
  const shiftLabel = trainer?.shift || (shiftStart !== null && shiftEnd !== null && !(shiftStart === 0 && shiftEnd === 1440) ? `${minutesToLabel(shiftStart)} – ${minutesToLabel(shiftEnd)}` : '');

  // Day timeline = scheduled classes + today's accepted demos + free windows inside the shift
  const timeline = useMemo(() => {
    if (!trainer) return [];
    const items = [];
    const todayWd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
    (trainer.scheduledClasses || []).forEach((c) => {
      const days = String(c.days || '').split(',').map((d) => d.trim()).filter(Boolean);
      if (days.length && !days.includes(todayWd)) return; // not held today
      const r = Number.isFinite(c.startMin) && Number.isFinite(c.endMin) ? { startMin: c.startMin, endMin: c.endMin } : parseSlotToRange(c.timeSlot);
      if (r) items.push({ ...r, title: c.name, type: 'Scheduled Class' });
    });
    demos
      .filter(d => d.preferredDate === todayKey && ['booked', 'confirmed'].includes(String(d.status).toLowerCase()) && (!d.trainerId || d.trainerId === trainer.trainerId))
      .forEach((d) => {
        const r = parseSlotToRange(d.timeSlot);
        if (r) items.push({ ...r, title: `Demo · ${d.candidateName} (${d.course})`, type: 'Demo' });
      });
    items.sort((a, b) => a.startMin - b.startMin);
    if (shiftStart === null || shiftEnd === null || shiftEnd <= shiftStart) return items;
    const withFree = [];
    let cursor = shiftStart;
    items.forEach((it) => {
      if (it.startMin > cursor) withFree.push({ startMin: cursor, endMin: it.startMin, title: 'Free — demo notifications allowed', type: 'Free Slot' });
      withFree.push(it);
      cursor = Math.max(cursor, it.endMin);
    });
    if (cursor < shiftEnd) withFree.push({ startMin: cursor, endMin: shiftEnd, title: 'Free — demo notifications allowed', type: 'Free Slot' });
    return withFree;
  }, [trainer, demos, todayKey, shiftStart, shiftEnd]);

  const testResult = testSlot.trim() ? evaluateDemoSlot(trainer, testSlot.trim()) : null;
  const classesCount = (trainer?.scheduledClasses || []).length;
  const maxLoad = Number(trainer?.maxSessionsPerDay) || 0;

  if (!trainer) {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 text-center text-xs text-slate-500">
        Your trainer roster record is not linked to this login yet, so shift and availability can't be shown. Ask the admin to set your email on your record in Trainer Settings.
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12 animate-fadeIn text-slate-800 max-w-[1280px]">
      <div className="bg-[#0f212d] text-white rounded-3xl p-6 sm:p-7 border border-[#1b3446] shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-black text-white tracking-tight">{trainer.trainerName}</h2>
            <p className="text-xs text-slate-300 font-medium">
              {[trainer.trainerId, trainer.branchName, shiftLabel && `Shift: ${shiftLabel}`, trainer.workingDays].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className={`px-3 py-1.5 rounded-xl font-bold border ${trainer.active !== false ? 'bg-teal-500/20 text-teal-300 border-teal-500/40' : 'bg-rose-500/20 text-rose-300 border-rose-500/40'}`}>
              {trainer.active !== false ? 'Receives demo bookings' : 'Inactive for demos'}
            </span>
            <span className="px-3 py-1.5 rounded-xl font-bold border bg-slate-800 text-slate-200 border-slate-600">
              Languages: {(trainer.languages || []).join(', ') || 'not set'}
            </span>
            <span className="px-3 py-1.5 rounded-xl font-bold border bg-slate-800 text-slate-200 border-slate-600">
              Load: {classesCount} classes · {batches.length} batches{maxLoad ? ` · max ${maxLoad}/day` : ''}
            </span>
          </div>
        </div>
        {maxLoad > 0 && classesCount > maxLoad && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-semibold">
            Over max load: {classesCount} scheduled classes vs a limit of {maxLoad} per day.
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-xs space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-base">📅</span>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900">My Shift Roster</h3>
            </div>
            {rosterMatched ? (
              <span className="text-[10px] font-mono font-bold bg-amber-50 text-amber-900 border border-amber-300/80 px-2.5 py-1 rounded-full flex items-center gap-1">
                <Lock className="w-3 h-3 text-amber-700" /> Read-Only &middot; Managed by Department Head of Training
              </span>
            ) : (
              <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-500 border border-slate-300/80 px-2.5 py-1 rounded-full flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 text-slate-500" /> Default Week &middot; Not Yet Set
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 font-mono mt-1">
            {rosterMatched
              ? <>Updated by Department Head of Training &middot; Week of {getWeekRangeString()}</>
              : <>No roster set for your account yet &middot; showing a default week &middot; {getWeekRangeString()}</>}
          </p>
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {weeklyRosterDays.map((shift, idx) => (
            <div
              key={idx}
              className={`rounded-xl p-2 sm:p-2.5 text-center border transition-all flex flex-col justify-between min-h-[62px] sm:min-h-[68px] ${
                shift.isToday
                  ? 'border-2 border-teal-600 bg-teal-50 text-teal-800 shadow-xs'
                  : shift.isOff
                    ? 'bg-[#fee2e2] text-[#b91c1c] border-red-200 font-bold'
                    : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <div className="text-[10px] sm:text-[11px] font-extrabold tracking-wider font-mono">
                {shift.day}
              </div>
              <div className={`text-xs sm:text-sm font-black ${
                shift.isToday
                  ? 'text-teal-800'
                  : shift.isOff
                    ? 'text-[#b91c1c]'
                    : 'text-slate-900'
              }`}>
                {shift.timing}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><CalendarOff className="w-4 h-4 text-rose-500" />Leave & unavailable days</h3>
            <p className="text-[11px] text-slate-500">Demo bookings skip you on these dates. HR is alerted about demos already booked with you.</p>
          </div>
          {onLeaveToday && <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 whitespace-nowrap">On leave today</span>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[11px] font-semibold text-slate-600">From<input type="date" min={todayKey} value={leaveForm.from} onChange={(e) => setLeaveForm({ ...leaveForm, from: e.target.value })} className="block mt-1 px-3 py-2 rounded-xl border border-slate-200 text-xs" /></label>
          <label className="text-[11px] font-semibold text-slate-600">To<input type="date" min={leaveForm.from || todayKey} value={leaveForm.to} onChange={(e) => setLeaveForm({ ...leaveForm, to: e.target.value })} className="block mt-1 px-3 py-2 rounded-xl border border-slate-200 text-xs" /></label>
          <label className="text-[11px] font-semibold text-slate-600">Type<select value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })} className="block mt-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"><option value="">Leave</option><option value="Long Break">Long Break (weeks or months)</option></select></label>
          <label className="text-[11px] font-semibold text-slate-600 flex-1 min-w-[160px]">Reason (optional)<input value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} placeholder="e.g. Personal leave" className="block w-full mt-1 px-3 py-2 rounded-xl border border-slate-200 text-xs" /></label>
          <button type="button" disabled={leaveBusy} onClick={saveLeave} className="px-4 py-2 rounded-xl bg-[#0f212d] text-white text-xs font-bold disabled:opacity-50">{leaveBusy ? 'Sending…' : 'Apply for leave'}</button>
        </div>
        {leaveMsg && <div className="text-xs font-semibold text-slate-700">{leaveMsg}</div>}
        {upcomingLeaves.length > 0 && (
          <div className="divide-y divide-slate-100 text-xs">
            {upcomingLeaves.map((l) => (
              <div key={l._id || l.from} className="py-2 flex items-center justify-between gap-3">
                <span>
                  <b>{l.from}{l.to && l.to !== l.from ? ` → ${l.to}` : ''}</b>{l.reason ? <span className="text-slate-500"> · {l.reason}</span> : null}
                  <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    (l.status || 'approved') === 'approved' ? 'bg-emerald-100 text-emerald-800' : l.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                  }`}>{l.status || 'approved'}</span>
                  {l.decidedBy && <span className="text-[10px] text-slate-500"> · by {l.decidedBy}</span>}
                  {l.decisionNote && <span className="text-[10px] text-slate-500"> · {l.decisionNote}</span>}
                </span>
                {l._id && <button type="button" disabled={leaveBusy} onClick={() => removeLeave(l._id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Remove leave"><Trash2 className="w-4 h-4" /></button>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Check a demo time</h3>
          <p className="text-[11px] text-slate-500">Uses the same rules as the booking engine: inside your shift and no overlap with your classes.</p>
        </div>
        <input
          value={testSlot}
          onChange={(e) => setTestSlot(e.target.value)}
          placeholder="e.g. 10:00–11:30 AM"
          className="w-full sm:w-72 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-teal-500"
        />
        {testResult && (
          <div className={`p-3 rounded-xl border text-xs font-semibold ${testResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
            {testResult.ok ? '✓ ' : '✕ '}{testResult.reason}
          </div>
        )}
      </div>

      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-6 sm:p-7 space-y-4">
        <div className="flex items-center justify-between pb-1 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Today's Schedule & Free Demo Windows</h2>
            <p className="text-xs text-slate-500">Scheduled classes from your roster record plus demos booked for you today.</p>
          </div>
          {shiftLabel && <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#eff6ff] text-[#2563eb]">Shift: {shiftLabel}</span>}
        </div>
        {timeline.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">No shift or scheduled classes configured yet (admin → Trainer Settings).</div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {timeline.map((item, index) => (
              <div key={index} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2 rounded-xl">
                <div className="w-40 font-bold text-slate-900 shrink-0 font-mono text-[11.5px]">{minutesToLabel(item.startMin)} – {minutesToLabel(item.endMin)}</div>
                <div className="flex-1 font-bold text-slate-800 text-xs flex items-center gap-2">
                  <span>{item.title}</span>
                  <span className={`text-[9.5px] px-2 rounded-full font-bold ${item.type === 'Scheduled Class' ? 'bg-blue-100 text-blue-800' : item.type === 'Demo' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{item.type}</span>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide border ${item.type === 'Free Slot' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-rose-100 text-rose-800 border-rose-200'}`}>
                  {item.type === 'Free Slot' ? 'Notification OK' : 'Alert Blocked'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 text-xs text-slate-600 flex items-start gap-2.5 shadow-xs leading-relaxed">
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <div>
          A demo booking notifies you only when: you are active for demos, the student's language and branch match yours, the slot is inside your shift, and you have no class or other demo at that time. Shift and classes are edited by admin in Trainer Settings.
        </div>
      </div>
    </div>
  );
}
