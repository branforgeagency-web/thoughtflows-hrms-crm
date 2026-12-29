import React, { useState, useEffect } from 'react';
import { DEMO_ONLINE_MODE, demoModeLabel } from '../utils/demoMeeting';
import {
  Calendar,
  Clock,
  User,
  Phone,
  Video,
  Check,
  X,
  Sparkles,
  AlertTriangle,
  Info
} from 'lucide-react';

import { COURSE_CATEGORIES, TRAINER_COURSES, isSpecialtyCourse } from '../constants/courses';
import { getDemoTrainerAvailability } from '../services/api';

const COURSES = TRAINER_COURSES;

const TIME_SLOTS = [
  '6:00–8:00 AM',
  '8:00–9:30 AM',
  '10:00–11:30 AM',
  '11:30 AM–1:00 PM',
  '12:00–1:30 PM',
  '1:30–2:00 PM',
  '2:00–3:30 PM',
  '4:00–6:00 PM'
];

// "Tamil, English" or ['Tamil', 'English'] → the languages of this form
const pickLanguages = (v) => LANGUAGES.filter((l) => (Array.isArray(v) ? v : String(v || '').split(/[,/&]/)).some((x) => String(x).trim().toLowerCase() === l.toLowerCase()));

const LANGUAGES = ['Tamil', 'English', 'Telugu', 'Malayalam', 'Hindi', 'Kannada'];

// Branches / locations a student can select — must match a Trainer's
// branchName (server side) for the "Same Location" notification rule.
const LOCATIONS = [
  'Ameerpet',
  'Dilsukhnagar',
  'Gandhipuram',
  'Hopes',
  'Kochi',
  'Salem',
  'Saravanampatti',
  'Tirupati',
  'Trichy',
  'Trivandrum',
  'Vizag',
  'Pune',
  'Kollapur',
  'Theni'
];

// Map a branch label from anywhere in the app ("Gandhipuram (Coimbatore)",
// "Saravanampatti (CBE)", "Gandhipuram Branch") onto one of the LOCATIONS chips.
function normalizeLocation(value) {
  if (!value) return '';
  const raw = String(value).toLowerCase();
  const clean = raw.replace(/\(.*?\)/g, '').replace(/\b(branch|hq)\b/g, '').trim();
  return LOCATIONS.find(l => l.toLowerCase() === clean)
    || LOCATIONS.find(l => raw.includes(l.toLowerCase()))
    || '';
}

// Map a course value from the enquiry form ("CODE - Name", "CODE — Name", name or code)
// onto the course code used by this form's dropdown.
function normalizeCourse(value) {
  if (!value) return '';
  const v = String(value).trim();
  for (const cat of COURSE_CATEGORIES) {
    for (const c of cat.courses) {
      if (
        c.code === v || c.name === v ||
        `${c.code} - ${c.name}` === v || `${c.code} — ${c.name}` === v
      ) return c.code;
    }
  }
  return '';
}

// HR picks a free trainer and the demo is that trainer's at once. When no trainer is free it goes to
// the Trainer Head / Manager to arrange one. pickTrainer={false} (students): always goes to them.
// onConfirm may return { error } to keep the form open and show why it was not booked.
export default function BookNewDemoModal(props) {
  if (!props.isOpen) return null;
  return <BookNewDemoModalContent {...props} />;
}

function BookNewDemoModalContent({ isOpen, onClose, initialData, onConfirm, currentUser, pickTrainer = true }) {

  const userBranchClean = currentUser?.branch
    ? String(currentUser.branch).replace(/\s*(branch|\(.*\)|hq)\b/gi, '').trim()
    : '';
  const initialLoc = normalizeLocation(initialData?.branch) || normalizeLocation(initialData?.location) || normalizeLocation(userBranchClean) || LOCATIONS[0];

  const [studentName, setStudentName] = useState(initialData?.studentName || initialData?.name || initialData?.candidateName || '');
  const [mobile, setMobile] = useState(initialData?.mobile || initialData?.phone || '');
  const [email, setEmail] = useState(initialData?.email || '');
  const [course, setCourse] = useState(normalizeCourse(initialData?.course) || 'AMCT Beginner (Classroom)');
  const [mode, setMode] = useState(demoModeLabel(initialData?.mode));
  const [preferredDate, setPreferredDate] = useState(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  // One or more of each. The first time tapped is the first choice.
  const [timeSlots, setTimeSlots] = useState(() => (initialData?.timeSlots?.length ? initialData.timeSlots : [initialData?.timeSlot]).filter((s) => TIME_SLOTS.includes(s)));
  const [languages, setLanguages] = useState(() => pickLanguages(initialData?.languages?.length ? initialData.languages : initialData?.language));
  const language = languages.join(', '); // as saved and shown everywhere
  const languageText = languages.join(' / ');
  const toggleIn = (set) => (v) => set((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));
  const toggleSlot = toggleIn(setTimeSlots);
  const toggleLanguage = (l) => setLanguages((prev) => LANGUAGES.filter((x) => (x === l ? !prev.includes(l) : prev.includes(x))));
  const [location, setLocation] = useState(initialLoc);
  const [toastMsg, setToastMsg] = useState(null);
  const [outsideFixedTiming, setOutsideFixedTiming] = useState(false);
  const [customTimeRequested, setCustomTimeRequested] = useState('');

  // Live trainer availability for the chosen language + date, for every slot
  const [avail, setAvail] = useState(null);
  const [availLoading, setAvailLoading] = useState(false);
  const [availError, setAvailError] = useState('');
  const [picked, setPicked] = useState(null); // { trainerId, slot }
  const [saving, setSaving] = useState(false);
  const [bookError, setBookError] = useState('');
  const [checkAgain, setCheckAgain] = useState(0);
  const [showBusy, setShowBusy] = useState(false);
  const customSlot = outsideFixedTiming ? customTimeRequested.trim() : '';
  useEffect(() => {
    if (!preferredDate || !language) { setAvail(null); setAvailLoading(false); return undefined; }
    let cancelled = false;
    setAvailLoading(true);
    setAvailError('');
    const t = setTimeout(() => {
      getDemoTrainerAvailability({
        date: preferredDate,
        language,
        course,
        branch: location,
        slots: [...TIME_SLOTS, ...(customSlot ? [customSlot] : [])]
      })
        .then((res) => { if (!cancelled) setAvail(res); })
        .catch((err) => { if (!cancelled) { setAvail(null); setAvailError(err?.response?.data?.error || err.message || 'Could not check trainers'); } })
        .finally(() => { if (!cancelled) setAvailLoading(false); });
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [preferredDate, language, course, location, customSlot, checkAgain]);

  const chosenSlots = [...timeSlots, ...(customSlot && !timeSlots.includes(customSlot) ? [customSlot] : [])];
  const slotsKey = chosenSlots.join('|');
  const freeAt = (slot) => avail?.slots?.[slot]?.available || [];
  const freeCount = (slot) => avail?.slots?.[slot]?.available?.length;
  const freeList = chosenSlots.flatMap(freeAt); // the same trainer can be free at several times
  const busyCount = chosenSlots.reduce((n, s) => n + (avail?.slots?.[s]?.busy?.length || 0), 0);
  const checking = availLoading && chosenSlots.some((s) => !avail?.slots?.[s]);
  useEffect(() => { setPicked(null); setBookError(''); setShowBusy(false); }, [slotsKey, preferredDate, language]);
  // The picked trainer, as long as they are still free at that time
  const chosen = (picked && freeAt(picked.slot).find((t) => t.trainerId === picked.trainerId)) || null;
  const mustPick = pickTrainer && freeList.length > 0;
  const otherFreeSlots = TIME_SLOTS.filter((s) => !chosenSlots.includes(s) && (freeCount(s) || 0) > 0);

  useEffect(() => {
    const match = normalizeLocation(initialData?.branch) || normalizeLocation(initialData?.location) || normalizeLocation(userBranchClean);
    if (match) setLocation(match);
  }, [initialData, userBranchClean]);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setBookError('');
    if (!studentName.trim()) {
      showToast('Please enter candidate / student name');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      showToast("Please enter the student's email");
      return;
    }

    if (!languages.length) {
      showToast('Please choose at least one language');
      return;
    }

    if (!outsideFixedTiming && !timeSlots.length) {
      showToast('Please choose at least one time slot');
      return;
    }

    if (outsideFixedTiming && !customTimeRequested.trim()) {
      showToast('Please enter the requested time for this outside-fixed-timing demo');
      return;
    }

    if (pickTrainer && availLoading) {
      showToast('Checking which trainers are free. Please try again in a moment');
      return;
    }

    if (mustPick && !chosen) {
      setBookError('Please choose a trainer from the free list above.');
      return;
    }

    const courseLabel = COURSES.find((c) => c.key === course)?.label || course;
    // With a trainer the demo has one fixed time; it goes first, the other possible times are kept
    const slots = chosen ? [picked.slot, ...chosenSlots.filter((s) => s !== picked.slot)] : chosenSlots;
    const timeText = chosen ? picked.slot : slots.join(' or ');

    const demoPayload = {
      email: email.trim().toLowerCase(),
      candidateName: studentName,
      studentName,
      phone: mobile,
      mobile,
      course: courseLabel,
      mode,
      preferredDate,
      time: `${preferredDate} ${timeText}`,
      timeSlot: slots[0],
      timeSlots: slots,
      language,
      languages,
      location,
      branch: location,
      counselor: currentUser?.name || '',
      bookedBy: currentUser?.name || '',
      outsideFixedTiming,
      customTimeRequested: outsideFixedTiming ? customTimeRequested.trim() : '',
      status: 'booked',
      // The server checks again that this trainer is free
      ...(chosen && pickTrainer ? { trainerId: chosen.trainerId } : {})
    };

    if (onConfirm) {
      setSaving(true);
      const result = await onConfirm(demoPayload);
      setSaving(false);
      if (result?.error) {
        setBookError(result.error);
        setCheckAgain((n) => n + 1); // someone may have just taken this trainer
        return;
      }
    }

    showToast(chosen && pickTrainer
      ? `✓ Demo booked for ${studentName} with ${chosen.trainerName} at ${picked.slot}`
      : `✓ Demo booked for ${studentName}. The Trainer Head / Manager will arrange a trainer.`);

    setTimeout(() => {
      onClose();
    }, 800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in">
      {/* Toast */}
      {toastMsg && (
        <div className="fixed top-6 right-6 z-[60] bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-2xl border border-teal-400 text-xs font-semibold flex items-center gap-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-teal-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Modal Box */}
      <div className="bg-white rounded-3xl w-full max-w-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-auto animate-in zoom-in-95 max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🗓️</span>
            <div>
              <h3 className="font-extrabold text-slate-900 text-base sm:text-lg leading-tight">
                Book New Demo
              </h3>
              <p className="text-[10px] text-slate-500 font-medium">
                {pickTrainer ? 'Fill the details and choose a free trainer. The demo goes straight to that trainer.' : 'Fill the details. The academy will arrange a trainer for you.'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center text-xs font-bold transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs overflow-y-auto">
          {/* Student name & Mobile */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1">
                Student Name *
              </label>
              <input
                type="text"
                required
                placeholder="Candidate name"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-[#0e6977] transition-all"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1">
                Mobile Number *
              </label>
              <input
                type="tel"
                required
                placeholder="+91..."
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-[#0e6977] transition-all font-mono"
              />
            </div>
          </div>

          {/* Student email */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1">
              Student Email *
            </label>
            <input
              type="email"
              required
              placeholder="student's existing email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-[#0e6977] transition-all"
            />
          </div>

          {/* Row: Course & Mode */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1">
                Course
              </label>
              <select
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#0e6977] transition-all"
              >
                {COURSE_CATEGORIES.map((cat) => (
                  <optgroup key={cat.category} label={cat.title}>
                    {cat.courses.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code === c.name ? c.name : `${c.code} — ${c.name}`}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {isSpecialtyCourse(course) ? (
                <div className="mt-1 text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200 inline-block">
                  🎯 Specialty Course · Scheduled per trainer availability
                </div>
              ) : (
                <div className="mt-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 inline-block">
                  ⚡ Fresher Track · Demo experts available throughout the day
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1">
                Mode
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#0e6977] transition-all"
              >
                <option value={DEMO_ONLINE_MODE}>{DEMO_ONLINE_MODE}</option>
                <option value="Classroom">Classroom (at selected location)</option>
                <option value="Campus Tour + Counseling">Campus Tour</option>
              </select>
            </div>
          </div>

          {/* Location */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1.5 flex items-center gap-1.5">
              <span>📍</span>
              <span>Location / Branch *</span>
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {LOCATIONS.map((loc) => {
                const isSelected = location === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => setLocation(loc)}
                    className={`py-1 px-3 rounded-xl text-[11px] font-bold transition-all border cursor-pointer ${
                      isSelected
                        ? 'bg-[#0e6977] border-[#0e6977] text-white shadow-xs'
                        : 'bg-white border-teal-300/80 text-[#00695c] hover:border-teal-500'
                    }`}
                  >
                    {loc}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preferred date */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1">
              Preferred Date
            </label>
            <input
              type="date"
              required
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#0e6977] transition-all font-mono"
            />
          </div>

          {/* Preferred language */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1.5 flex items-center gap-1.5">
              <span>🗣️</span>
              <span>Languages the student is fine with * <span className="font-normal text-slate-400">(choose one or more)</span></span>
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {LANGUAGES.map((lang) => {
                const isSelected = languages.includes(lang);
                return (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleLanguage(lang)}
                    className={`py-1 px-3 rounded-xl text-[11px] font-bold transition-all border cursor-pointer ${
                      isSelected
                        ? 'bg-[#0e6977] border-[#0e6977] text-white shadow-xs'
                        : 'bg-white border-teal-300/80 text-[#00695c] hover:border-teal-500'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{lang}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time slot picker */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 font-mono mb-1.5">
              Times the student can attend * <span className="font-normal text-slate-400">(choose one or more)</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TIME_SLOTS.map((slot) => {
                const isSelected = timeSlots.includes(slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleSlot(slot)}
                    className={`py-2 px-2 rounded-xl text-[10.5px] font-bold transition-all text-center border cursor-pointer ${
                      isSelected
                        ? 'bg-[#0e6977] border-[#0e6977] text-white shadow-xs scale-[1.02]'
                        : 'bg-white border-teal-300/80 text-[#00695c] hover:border-teal-500'
                    }`}
                  >
                    <span className="block">{isSelected ? '✓ ' : ''}{slot}</span>
                    {avail && freeCount(slot) !== undefined && (
                      <span className={`block text-[9.5px] font-extrabold mt-0.5 ${isSelected ? 'text-teal-100' : freeCount(slot) > 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                        {freeCount(slot) > 0 ? `${freeCount(slot)} trainer${freeCount(slot) === 1 ? '' : 's'} free` : 'No trainer free'}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setOutsideFixedTiming((v) => !v)}
                className={`py-2 px-2 rounded-xl text-[10.5px] font-bold transition-all text-center border cursor-pointer col-span-2 sm:col-span-4 ${
                  outsideFixedTiming
                    ? 'bg-amber-500 border-amber-500 text-white shadow-xs'
                    : 'bg-white border-amber-300/80 text-amber-700 hover:border-amber-500'
                }`}
              >
                ⏰ Outside Fixed Timings (type another time)
              </button>
            </div>
            {chosenSlots.length > 1 && (
              <p className="mt-2 text-[10.5px] font-semibold text-[#0e6977]">
                First choice: {chosenSlots[0]}. Also possible: {chosenSlots.slice(1).join(', ')}. {pickTrainer ? 'The demo time is fixed when you choose a trainer below.' : 'The academy fixes one time and tells you.'}
              </p>
            )}
            {outsideFixedTiming && (
              <div className="mt-2 p-3 rounded-xl border border-amber-300 bg-amber-50">
                <label className="block text-[10.5px] font-bold text-amber-800 font-mono mb-1">
                  Requested time (outside fixed slots)
                </label>
                <input
                  type="text"
                  value={customTimeRequested}
                  onChange={(e) => setCustomTimeRequested(e.target.value)}
                  placeholder="e.g. 9:00 PM"
                  className="w-full bg-white border border-amber-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-amber-500 transition-all"
                />
                <p className="text-[10px] text-amber-700 mt-1.5">
                  Type a time like 9:00 PM. If no trainer is free then, the demo goes to the Trainer Head / Manager to arrange one.
                </p>
              </div>
            )}
          </div>

          {/* Trainer availability for the chosen languages + date + times */}
          {chosenSlots.length > 0 && languages.length > 0 && (
            <div className={`rounded-xl border p-3 space-y-2 ${
              checking ? 'bg-slate-50 border-slate-200'
                : freeList.length ? 'bg-emerald-50/70 border-emerald-200' : 'bg-amber-50 border-amber-300'
            }`}>
              {availError ? (
                <p className="text-[11px] font-semibold text-rose-600">Could not check trainers: {availError}. You can still book. The Trainer Head / Manager will arrange a trainer.</p>
              ) : checking ? (
                <p className="text-[11px] font-semibold text-slate-500">Checking which {languageText} trainers are free…</p>
              ) : freeList.length ? (
                <>
                  {chosenSlots.map((slot) => { const list = freeAt(slot); return (
                  <div key={slot} className="space-y-1.5">
                  <div className={`text-[11.5px] font-extrabold ${list.length ? 'text-emerald-900' : 'text-amber-900'}`}>
                    {list.length ? '✓' : '✕'} {list.length || 'No'} {languageText} trainer{list.length === 1 ? '' : 's'} free on {preferredDate} at {slot}
                    {availLoading && <span className="font-normal text-emerald-700"> · updating…</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((t) => {
                      const on = pickTrainer && picked?.trainerId === t.trainerId && picked?.slot === slot;
                      return (
                        <button
                          key={t.trainerId}
                          type="button"
                          disabled={!pickTrainer}
                          aria-pressed={on}
                          onClick={() => { setBookError(''); setPicked(on ? null : { trainerId: t.trainerId, slot }); }}
                          title={on ? 'Chosen. Click to remove' : `Book with ${t.trainerName} at ${slot}`}
                          className={`text-left px-2.5 py-1.5 rounded-xl border text-[11px] cursor-pointer transition-all ${
                            on ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs' : 'bg-white border-emerald-200 text-slate-800 hover:border-emerald-400'
                          }`}
                        >
                          <span className="font-extrabold">{on ? '✓ ' : ''}{t.trainerName}</span>
                          {t.branchName && <span className={on ? 'text-emerald-100' : 'text-slate-400'}> · {t.branchName}</span>}
                          <span className="flex flex-wrap gap-1 mt-0.5">
                            {t.courseMatch && <span className={`px-1 rounded text-[9px] font-bold ${on ? 'bg-white/20' : 'bg-teal-50 text-teal-700'}`}>Teaches this course</span>}
                            {t.sameBranch && <span className={`px-1 rounded text-[9px] font-bold ${on ? 'bg-white/20' : 'bg-sky-50 text-sky-700'}`}>Same branch</span>}
                            {t.joinsGroup && <span className={`px-1 rounded text-[9px] font-bold ${on ? 'bg-white/20' : 'bg-violet-50 text-violet-700'}`}>Joins demo group</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  </div>
                  ); })}
                  <p className="text-[10.5px] text-emerald-800">
                    {pickTrainer ? 'Tap a trainer to book the demo with them. They are told at once.' : 'The academy will choose the trainer.'}
                  </p>
                </>
              ) : (
                <>
                  <div className="text-[11.5px] font-extrabold text-amber-900">
                    ⚠ No {languageText} trainer is free on {preferredDate} at {chosenSlots.join(' or ')}
                  </div>
                  <p className="text-[10.5px] text-amber-800">
                    You can choose another time, or still book and the Trainer Head / Manager will arrange a trainer.
                    {avail?.languageTrainers === 0 && ` No active trainer has ${languageText} in their profile.`}
                    {avail?.trainersWithoutLanguage > 0 && ` (${avail.trainersWithoutLanguage} trainer${avail.trainersWithoutLanguage === 1 ? ' has' : 's have'} no languages set yet.)`}
                  </p>
                  {otherFreeSlots.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                      <span className="font-bold text-amber-900">Free at (tap to add):</span>
                      {otherFreeSlots.map((s) => (
                        <button key={s} type="button" onClick={() => toggleSlot(s)} className="px-2 py-0.5 rounded-lg bg-white border border-emerald-300 text-emerald-700 font-bold cursor-pointer hover:bg-emerald-50">
                          {s} ({freeCount(s)})
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {busyCount > 0 && !checking && (
                <div>
                  <button type="button" onClick={() => setShowBusy((v) => !v)} className="text-[10.5px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer">
                    {showBusy ? '▾' : '▸'} See which {languageText} trainers are busy
                  </button>
                  {showBusy && (
                    <ul className="mt-1 space-y-0.5 text-[10.5px] text-slate-600">
                      {chosenSlots.flatMap((s) => (avail?.slots?.[s]?.busy || []).slice(0, 15).map((b) => (
                        <li key={`${s}-${b.trainerId}`}>{chosenSlots.length > 1 && <span className="font-mono text-slate-400">{s} · </span>}<strong>{b.trainerName}</strong>{b.branchName ? ` (${b.branchName})` : ''} — {b.reason}</li>
                      )))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Demo routing note */}
          <div className="rounded-xl p-3 bg-teal-50/70 border border-teal-200/90 text-teal-950 flex items-center gap-2.5">
            <span className="text-base shrink-0">📋</span>
            <span className="text-[11px] font-medium leading-relaxed">
              {pickTrainer && chosen
                ? <>This demo will be booked with <strong>{chosen.trainerName}</strong> on {preferredDate} at <strong>{picked.slot}</strong>. No approval is needed.</>
                : mustPick
                  ? <>Choose a trainer from the free list above.</>
                  : <>The <strong>Trainer Head</strong> / <strong>Trainer Manager</strong> will arrange a trainer for this demo.</>}
            </span>
          </div>

          {bookError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-semibold text-rose-700">{bookError}</p>}

          {/* Modal Footer Buttons */}
          <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="disabled:opacity-60 py-2.5 px-6 rounded-xl font-bold text-xs shadow-sm transition-all active:scale-95 cursor-pointer text-white bg-[#0e6977] hover:bg-[#0a4f5a]"
            >
              {saving ? 'Booking…' : pickTrainer && chosen ? `Book demo with ${chosen.trainerName}` : 'Book demo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
