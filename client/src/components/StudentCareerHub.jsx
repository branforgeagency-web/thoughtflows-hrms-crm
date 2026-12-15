import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Briefcase, CalendarCheck, Copy, CreditCard, ExternalLink, Gift, GraduationCap, Repeat, Share2, ShoppingBag, Target, TrendingUp, Wallet } from 'lucide-react';
import { getRevisionProgrammes, registerRevisionProgramme, getStudentCareerHub } from '../services/api';

// Student Portal — the items that were missing from sections 9–16.
//   RevisionProgrammes  (9)  open CPC revision / Interview Excellence programmes, self-registration, participation tracking
//   MockSlotBooking     (10) book a weekend mock interview slot
//   CertificationCenter (11) AAPC info, counselling, eligibility, exam fee / voucher, reminders, results, certificate upload, re-attempt guidance
//   CodiviaExtras       (12) pending chart assignments, coding error analysis, bonus / live chart status
//   PlacementHub        (13) Talentera access, openings, applications, results, rejection feedback & retraining, offer & joining, career paths
//   StoreExtras         (14) purchase history, all course enrolments under one TF ID
//   FeeExtras           (15) discount received, instalment schedule & due dates, online payment options, extension request
//   ReferralExtras      (16) referral code & link, wallet balance, transaction history, adjust against the next instalment

const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtDay = (ymd) => { if (!ymd) return ''; const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00`); return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
const daysTo = (ymd) => { const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00`); return Number.isNaN(d.getTime()) ? null : Math.ceil((d - new Date(new Date().toDateString())) / 864e5); };
const Box = ({ title, icon: Icon, right, children, className = '' }) => (
  <div className={`bg-white border border-slate-200/80 rounded-3xl p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] ${className}`}>
    {(title || right) && <div className="flex items-center justify-between gap-2 mb-3"><h3 className="text-sm font-black text-slate-900 flex items-center gap-2">{Icon && <Icon className="w-4 h-4 text-[#0d9488]" />}{title}</h3>{right}</div>}
    {children}
  </div>
);
const None = ({ children }) => <p className="text-xs text-slate-400 py-3 text-center">{children}</p>;
const Chip = ({ tone = 'slate', children }) => {
  const t = { slate: 'bg-slate-100 text-slate-700', teal: 'bg-teal-50 text-teal-700', red: 'bg-rose-50 text-rose-700', amber: 'bg-amber-50 text-amber-800', green: 'bg-emerald-50 text-emerald-700', violet: 'bg-violet-50 text-violet-700', blue: 'bg-sky-50 text-sky-700' }[tone];
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${t}`}>{children}</span>;
};
const Btn = ({ children, onClick, disabled, tone = 'teal', className = '' }) => (
  <button type="button" onClick={onClick} disabled={disabled}
    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${tone === 'teal' ? 'bg-[#0d9488] hover:bg-[#0f766e] text-white' : tone === 'indigo' ? 'bg-[#483ec7] hover:bg-[#3b32a8] text-white' : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50'} ${className}`}>{children}</button>
);
const statusTone = (s) => (/resolv|done|approved|accepted|complet|paid/i.test(s) ? 'green' : /declin|reject|cancel/i.test(s) ? 'red' : /schedul/i.test(s) ? 'blue' : 'amber');

// Shared career data (one request for sections 11, 13–16)
let careerCache = null;
function useCareer() {
  const [data, setData] = useState(careerCache);
  const [error, setError] = useState('');
  const load = useCallback(() => { getStudentCareerHub().then((d) => { careerCache = d; setData(d); }).catch((e) => setError(errOf(e))); }, []);
  useEffect(() => { load(); }, [load]);
  return { data, error, load };
}

// ======================================================= 9
export function RevisionProgrammes({ showToast }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => getRevisionProgrammes().then(setData).catch(() => setData({ programmes: [], participation: null })), []);
  useEffect(() => { load(); }, [load]);
  const reg = async (p) => { setBusy(p.id); try { await registerRevisionProgramme(p.id); showToast?.(`✓ Registered for ${p.title}`); load(); } catch (e) { showToast?.(errOf(e)); } setBusy(''); };
  if (!data) return null;
  const part = data.participation;
  return (
    <Box title="Revision & Interview Excellence programmes" icon={Repeat}>
      {part && (
        <div className="grid grid-cols-3 gap-2 mb-3">
          {[['Registered', part.registered], ['Completed', part.completed], ['Attended', part.attended]].map(([l, v]) => <div key={l} className="rounded-2xl border border-slate-200 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">{l}</div><div className="text-lg font-black text-slate-900">{v}</div></div>)}
        </div>
      )}
      {data.programmes.length ? data.programmes.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-100">
          <div>
            <div className="flex flex-wrap items-center gap-1.5"><Chip tone="violet">{p.typeLabel}</Chip><span className="text-xs font-bold text-slate-900">{p.title}</span></div>
            <div className="text-[11px] text-slate-500 mt-0.5">{fmtDay(p.date)} {p.time} · {p.mode === 'offline' ? 'Offline' : 'Online'}{p.trainer ? ` · ${p.trainer}` : ''} · {p.seats} seats left</div>
          </div>
          {p.registered ? <Chip tone="green">Registered</Chip> : <Btn disabled={busy === p.id || p.seats <= 0} onClick={() => reg(p)}>{p.seats <= 0 ? 'Full' : 'Register'}</Btn>}
        </div>
      )) : <None>No open programmes in the next 45 days — new monthly CPC revision and Interview Excellence batches appear here.</None>}
      <p className="text-[10.5px] text-slate-400 mt-2">Missed-topic recovery and weak-subject classes are allocated by your trainer from your results — they appear in My Revision below.</p>
    </Box>
  );
}

// ======================================================= 10
export function MockSlotBooking({ sendRequest, busy }) {
  const weekends = useMemo(() => {
    const out = []; const d = new Date();
    for (let i = 1; out.length < 6 && i < 40; i += 1) { const x = new Date(d.getTime() + i * 864e5); if (x.getDay() === 0 || x.getDay() === 6) out.push(new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10)); }
    return out;
  }, []);
  const [date, setDate] = useState(weekends[0] || '');
  const [slot, setSlot] = useState('10:00 AM');
  const [focus, setFocus] = useState('Technical');
  const book = () => sendRequest({ type: 'mock_interview', subject: `Mock interview slot: ${fmtDay(date)} ${slot}`, message: `Preferred focus: ${focus}`, preferredDate: date, details: { slot, focus } }, '✓ Slot request sent to your trainer');
  return (
    <Box title="Book a weekend mock interview slot" icon={CalendarCheck}>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
        <label className="text-[11px] font-bold text-slate-600">Date<select className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" value={date} onChange={(e) => setDate(e.target.value)}>{weekends.map((w) => <option key={w} value={w}>{fmtDay(w)}</option>)}</select></label>
        <label className="text-[11px] font-bold text-slate-600">Time<select className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" value={slot} onChange={(e) => setSlot(e.target.value)}>{['10:00 AM', '11:00 AM', '12:00 PM', '2:00 PM', '3:00 PM', '4:00 PM'].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="text-[11px] font-bold text-slate-600">Focus<select className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" value={focus} onChange={(e) => setFocus(e.target.value)}>{['Technical', 'Communication', 'HR round', 'Full interview'].map((s) => <option key={s}>{s}</option>)}</select></label>
        <Btn disabled={busy || !date} onClick={book} className="py-2">Request this slot</Btn>
      </div>
      <p className="text-[10.5px] text-slate-400 mt-2">Your trainer confirms the slot and an interviewer from the cross-trainer panel; scorecards and improvement plans appear in Results & feedback.</p>
    </Box>
  );
}

// ======================================================= 11
const AAPC = [
  ['CPC', 'Certified Professional Coder', 'Outpatient / physician coding — CPT, ICD-10-CM, HCPCS'],
  ['COC', 'Certified Outpatient Coder', 'Hospital outpatient & ASC coding'],
  ['CIC', 'Certified Inpatient Coder', 'Hospital inpatient — ICD-10-CM / PCS, DRGs'],
  ['CRC', 'Certified Risk Adjustment Coder', 'HCC / risk adjustment coding'],
  ['CPMA', 'Certified Professional Medical Auditor', 'Coding & documentation audits'],
  ['CPB', 'Certified Professional Biller', 'Medical billing & revenue cycle'],
  ['CIRCC', 'Certified Interventional Radiology Cardiovascular Coder', 'Interventional radiology & cardiology']
];
export function CertificationCenter({ sendRequest, busy, go }) {
  const { data } = useCareer();
  const c = data?.certification;
  if (!c) return null;
  const left = c.examDate ? daysTo(c.examDate) : null;
  const elig = [
    ['Syllabus completed', c.syllabusPct !== null && c.syllabusPct >= 100, c.syllabusPct !== null ? `${c.syllabusPct}%` : '—'],
    ['Attendance 75%+', c.attendancePct !== null && c.attendancePct >= 75, c.attendancePct !== null ? `${c.attendancePct}%` : '—'],
    ['Trainer exam approval', c.examApproved, c.examApproved ? 'Approved' : 'Pending'],
    ['Fee cleared', c.feeCleared, c.feeCleared ? 'Cleared' : 'Pending']
  ];
  const failed = /fail|not cleared|unsuccess/i.test(c.examStatus);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <Box title="Certification eligibility & exam" icon={Award}>
        {left !== null && left >= 0 && !c.certified && <div className="mb-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11.5px] font-bold text-amber-900">⏰ Exam on {fmtDay(c.examDate)} — {left === 0 ? 'today' : `${left} day${left === 1 ? '' : 's'} to go`}. Revise with full-length mocks this week.</div>}
        <div className="space-y-1.5 mb-3">{elig.map(([l, ok, v]) => <div key={l} className="flex items-center justify-between text-[11.5px]"><span className={ok ? 'text-emerald-700 font-bold' : 'text-slate-600'}>{ok ? '✓' : '○'} {l}</span><span className="text-slate-500">{v}</span></div>)}</div>
        <div className="rounded-xl bg-slate-50 p-3 text-[11.5px] space-y-1">
          <div className="flex justify-between"><span className="text-slate-500">Exam fee / voucher</span><b>{c.examPaidWithCourseFee ? 'Included in course fee' : c.examFee ? inr(c.examFee) : 'Ask HR'}</b></div>
          {c.examTransactionId && <div className="flex justify-between"><span className="text-slate-500">Voucher / payment ref</span><b>{c.examTransactionId}</b></div>}
          <div className="flex justify-between"><span className="text-slate-500">Exam slot</span><b>{c.examRequests[0]?.status || (c.examDate ? 'Booked' : 'Not booked')}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Result</span><b className={c.certified ? 'text-emerald-700' : failed ? 'text-rose-600' : ''}>{c.certified ? 'Certified 🎉' : c.examStatus || 'Awaiting exam'}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Certificates uploaded</span><b>{c.certificates}</b></div>
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          <Btn disabled={busy} onClick={() => sendRequest({ type: 'consultation', subject: 'Certification counselling', message: `I would like counselling for my ${c.course} certification exam.` }, '✓ Counselling request sent to your trainer')}>Book certification counselling</Btn>
          <Btn tone="light" disabled={busy} onClick={() => sendRequest({ type: 'exam_booking', subject: 'AAPC membership & exam voucher status', message: 'Please share my AAPC membership and exam voucher status.' }, '✓ Request sent to HR')}>Ask membership / voucher status</Btn>
          <Btn tone="light" onClick={() => go && go('documents')}>Upload certificate</Btn>
        </div>
        {failed && (
          <div className="mt-3 rounded-xl bg-rose-50 border border-rose-200 p-3 text-[11.5px] text-rose-900">
            <b>Re-attempt guidance:</b> review your section-wise score report, take two full-length mocks a week, book a revision class for your weakest sections, and ask HR about the re-attempt voucher before booking a new slot.
          </div>
        )}
      </Box>
      <Box title="AAPC & other certifications" icon={GraduationCap}>
        <div className="space-y-1.5">{AAPC.map(([k, n, d]) => <div key={k} className="flex gap-2 text-[11.5px]"><Chip tone={String(c.course || '').toUpperCase().includes(k) ? 'teal' : 'slate'}>{k}</Chip><span><b className="text-slate-800">{n}</b><span className="text-slate-500"> — {d}</span></span></div>)}</div>
        <p className="text-[10.5px] text-slate-400 mt-3">Exam pattern, fees and rules are set by AAPC and change from time to time — confirm the current details with your trainer or HR before booking. Recommended next certifications are listed under Certification Renewal & Next Steps.</p>
      </Box>
    </div>
  );
}

// ======================================================= 12
export function CodiviaExtras({ codivia }) {
  if (!codivia?.linked) return null;
  const depts = codivia.departments || [];
  const pending = depts.filter((d) => d.key && !d.worked);
  const recent = codivia.recent || [];
  const errs = new Map();
  recent.forEach((c) => {
    (c.wrong || []).forEach((x) => { const k = typeof x === 'string' ? x : x?.code || x?.label || JSON.stringify(x); const r = errs.get(k) || { code: k, wrong: 0, missed: 0 }; r.wrong += 1; errs.set(k, r); });
    (c.missed || []).forEach((x) => { const k = typeof x === 'string' ? x : x?.code || x?.label || JSON.stringify(x); const r = errs.get(k) || { code: k, wrong: 0, missed: 0 }; r.missed += 1; errs.set(k, r); });
  });
  const top = [...errs.values()].sort((a, b) => (b.wrong + b.missed) - (a.wrong + a.missed)).slice(0, 10);
  const gate = codivia.gate || {};
  const high = recent.filter((c) => Number(c.accuracy) >= 95).length;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mt-5">
      <Box title="Pending chart assignments" icon={Target}>
        {pending.length ? pending.map((d) => <div key={d.key} className="flex justify-between text-[11.5px] py-1 border-b border-slate-100"><b>{d.name}</b><Chip tone="amber">Not started</Chip></div>) : <None>No pending departments — all assigned departments are started.</None>}
        <div className="text-[10.5px] text-slate-400 mt-2">{depts.filter((d) => d.worked).length} of {depts.length} assigned departments started · {gate.worked || 0} charts completed</div>
      </Box>
      <Box title="Coding error analysis" icon={TrendingUp}>
        {top.length ? top.map((e) => <div key={e.code} className="flex justify-between text-[11.5px] py-1 border-b border-slate-100"><span className="font-mono font-bold text-slate-800 truncate">{e.code}</span><span className="shrink-0">{e.wrong ? <Chip tone="red">{e.wrong} wrong</Chip> : null} {e.missed ? <Chip tone="amber">{e.missed} missed</Chip> : null}</span></div>) : <None>No coding errors in your recent charts 👏</None>}
        <div className="text-[10.5px] text-slate-400 mt-2">From your {recent.length} most recent charts — revise the guidelines for the codes that repeat.</div>
      </Box>
      <Box title="Bonus & live charts" icon={Gift}>
        <div className="text-[11.5px] space-y-1.5">
          <div className="flex justify-between"><span>Charts at 95%+ accuracy</span><b>{high}</b></div>
          <div className="flex justify-between"><span>Live-chart unlock ({gate.charts || 50} charts · {gate.accuracy || 90}%+)</span><b className={gate.chartsOk && gate.accuracyOk ? 'text-emerald-700' : 'text-amber-700'}>{gate.chartsOk && gate.accuracyOk ? 'Unlocked' : 'Locked'}</b></div>
        </div>
        <p className="text-[10.5px] text-slate-400 mt-2">Once unlocked (with certification and NDA), live client charts — the earn-while-you-learn work — and any bonus charts your trainer assigns appear in Codivia.</p>
      </Box>
    </div>
  );
}

// ======================================================= 13
const CAREER_PATHS = [
  ['Medical Coder (CPC)', 'Outpatient / professional-fee coding'],
  ['Senior Coder / QA Analyst', 'After 2–3 years · quality audits'],
  ['Inpatient / DRG Coder (CIC)', 'Hospital inpatient coding'],
  ['Risk Adjustment Coder (CRC)', 'HCC coding for US payers'],
  ['Coding Auditor (CPMA)', 'Compliance & documentation audits'],
  ['Team Lead / Trainer', 'Lead coding teams or train new coders']
];
export function PlacementHub({ sendRequest, busy, go }) {
  const { data } = useCareer();
  const p = data?.placement;
  if (!p) return null;
  const talentera = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TALENTERA_URL) || '';
  const applied = new Set(p.applications.map((a) => a.details?.partnerId).filter(Boolean));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Box title="Talentera & job opportunities" icon={Briefcase} className="lg:col-span-2">
          {talentera && <a href={talentera} target="_blank" rel="noreferrer" className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-[#483ec7] text-white px-3 py-2 text-xs font-bold"><span>Open Talentera — fresher & experienced job portal</span><ExternalLink className="w-3.5 h-3.5" /></a>}
          {p.partners.length ? p.partners.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-100">
              <div><div className="text-xs font-bold text-slate-900">{c.name}</div><div className="text-[11px] text-slate-500">{[c.city, c.type, c.hiring].filter(Boolean).join(' · ')} · {c.vacancies} opening{c.vacancies === 1 ? '' : 's'}</div></div>
              {applied.has(c.id) ? <Chip tone="green">Applied</Chip> : <Btn disabled={busy} onClick={() => sendRequest({ type: 'job_application', subject: `Job application: ${c.name}`, message: `I would like to apply for the opening at ${c.name}.`, details: { partnerId: c.id, company: c.name, city: c.city } }, `✓ Application sent — the placement cell will share your profile with ${c.name}`)}>Apply</Btn>}
            </div>
          )) : <None>No open vacancies from hiring partners right now — new openings appear here.</None>}
        </Box>
        <Box title="Offer & joining" icon={Award}>
          <div className="text-[11.5px] space-y-1">
            <div className="flex justify-between"><span className="text-slate-500">Placement status</span><b>{p.status || 'In progress'}</b></div>
            {p.company && <div className="flex justify-between"><span className="text-slate-500">Company</span><b>{p.company}</b></div>}
            {p.role && <div className="flex justify-between"><span className="text-slate-500">Role</span><b>{p.role}</b></div>}
            {p.package && <div className="flex justify-between"><span className="text-slate-500">Package</span><b>{p.package}</b></div>}
          </div>
          {p.company && <Btn tone="light" className="mt-3" onClick={() => go && go('documents')}>Upload offer / joining letter</Btn>}
        </Box>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Box title="My applications" icon={Briefcase}>
          {p.applications.length ? p.applications.map((a) => <div key={a.id} className="flex justify-between gap-2 py-1.5 border-b border-slate-100 text-[11.5px]"><span className="truncate">{a.details?.company || a.subject}</span><Chip tone={statusTone(a.status)}>{a.status}</Chip></div>) : <None>No applications yet.</None>}
        </Box>
        <Box title="Interview results & feedback" icon={CalendarCheck}>
          {p.interviews.length ? p.interviews.map((i, k) => <div key={k} className="py-1.5 border-b border-slate-100 text-[11.5px]"><div className="flex justify-between gap-2"><b className="truncate">{i.company}{i.role ? ` · ${i.role}` : ''}</b><Chip tone={statusTone(i.status)}>{i.status || 'Scheduled'}</Chip></div>{i.date && <div className="text-[10.5px] text-slate-400">{fmtDay(i.date)}{i.round ? ` · ${i.round}` : ''}</div>}{i.feedback && <div className="text-[11px] text-slate-600 mt-0.5">{i.feedback}</div>}</div>) : <None>No interviews scheduled yet.</None>}
          {p.rejected.length > 0 && (
            <div className="mt-3 rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11.5px] text-amber-900">
              <b>Retraining recommendation:</b> {p.rejected.length} interview{p.rejected.length === 1 ? '' : 's'} not cleared. Book a mock interview on the same focus area, revise the topics mentioned in the feedback, and join the next Interview Excellence programme.
              <div className="flex gap-2 mt-2"><Btn onClick={() => go && go('mock-interviews')}>Book a mock</Btn><Btn tone="light" onClick={() => go && go('revision')}>Interview Excellence</Btn></div>
            </div>
          )}
        </Box>
        <Box title="Future career paths" icon={TrendingUp}>
          {CAREER_PATHS.map(([t, d]) => <div key={t} className="py-1 text-[11.5px]"><b className="text-slate-800">{t}</b><div className="text-[10.5px] text-slate-500">{d}</div></div>)}
        </Box>
      </div>
    </div>
  );
}

// ======================================================= 14
export function StoreExtras() {
  const { data } = useCareer();
  if (!data) return null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <Box title="My courses under one TF ID" icon={GraduationCap}>
        {data.enrolments.map((e) => (
          <div key={e.studentId} className="flex justify-between gap-2 py-1.5 border-b border-slate-100 text-[11.5px]">
            <span><b className="text-slate-900">{e.course}</b><span className="text-slate-500"> · {e.mode}{e.batch ? ` · ${e.batch}` : ''} · since {fmtDay(e.since)}</span></span>
            <span className="shrink-0">{e.current && <Chip tone="teal">This account</Chip>} {e.certified ? <Chip tone="green">Certified</Chip> : e.progress !== null ? <Chip>{Math.round(e.progress)}%</Chip> : null}</span>
          </div>
        ))}
      </Box>
      <Box title="Purchase history" icon={ShoppingBag}>
        {data.purchases.length ? data.purchases.map((r) => <div key={r.id} className="flex justify-between gap-2 py-1.5 border-b border-slate-100 text-[11.5px]"><span className="truncate">{r.subject || r.details?.course}<span className="text-slate-400"> · {fmtDay(r.at)}</span></span><Chip tone={statusTone(r.status)}>{r.status}</Chip></div>) : <None>No course purchases yet.</None>}
      </Box>
    </div>
  );
}

// ======================================================= 15
export function FeeExtras({ sendRequest, busy }) {
  const { data } = useCareer();
  const [reason, setReason] = useState('');
  if (!data) return null;
  const f = data.fee;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <Box title="Fee breakdown & discounts" icon={CreditCard}>
        <div className="text-[11.5px] space-y-1">
          {f.beforeOffer > 0 && <div className="flex justify-between"><span className="text-slate-500">Fee before offer</span><b>{inr(f.beforeOffer)}</b></div>}
          {f.discount > 0 && <div className="flex justify-between"><span className="text-slate-500">Discount{f.offerName ? ` (${f.offerName})` : ''}</span><b className="text-emerald-700">− {inr(f.discount)}</b></div>}
          <div className="flex justify-between"><span className="text-slate-500">Total course fee</span><b>{inr(f.total)}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Paid</span><b>{inr(f.paid)}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Outstanding</span><b className={f.pending ? 'text-rose-600' : 'text-emerald-700'}>{inr(f.pending)}</b></div>
        </div>
      </Box>
      <Box title="Instalment schedule" icon={CalendarCheck}>
        {f.instalments.length ? f.instalments.map((i) => <div key={i.no} className="flex justify-between gap-2 py-1.5 border-b border-slate-100 text-[11.5px]"><span>Instalment {i.no}</span><span><b>{inr(i.amount)}</b> <span className="text-slate-500">· {/^\d{4}/.test(i.due) ? `due ${fmtDay(i.due)}` : i.due}</span></span></div>) : <None>No pending instalments 🎉</None>}
        <p className="text-[10px] text-slate-400 mt-1">Planned from your payment plan; HR confirms exact dates and amounts.</p>
      </Box>
      <Box title="Pay online & extensions" icon={Wallet}>
        <p className="text-[11.5px] text-slate-600">Pay by UPI / GPay (share the transaction ID) or in cash at your branch. Need a payment link? Request one from HR above. Receipts appear under Receipts once accounts record the payment.</p>
        {f.pending > 0 && (
          <div className="mt-3">
            <label className="text-[11px] font-bold text-slate-600">Need more time? Request an extension</label>
            <textarea rows={2} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" placeholder="Reason and the date you can pay by" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Btn disabled={busy || !reason.trim()} className="mt-1.5" onClick={async () => { const ok = await sendRequest({ type: 'fee_query', subject: 'Instalment extension request', message: reason.trim() }, '✓ Extension request sent to HR'); if (ok) setReason(''); }}>Request extension</Btn>
          </div>
        )}
        {f.extensionRequests.length > 0 && <div className="mt-2 space-y-1">{f.extensionRequests.map((r) => <div key={r.id} className="flex justify-between text-[11px]"><span>Extension · {fmtDay(r.at)}</span><Chip tone={statusTone(r.status)}>{r.status}</Chip></div>)}</div>}
        {data.hr.name && <p className="text-[10.5px] text-slate-400 mt-2">Payment support: {data.hr.name}{data.hr.branch ? ` · ${data.hr.branch}` : ''}</p>}
      </Box>
    </div>
  );
}

// ======================================================= 16
export function ReferralExtras({ sendRequest, busy, showToast }) {
  const { data } = useCareer();
  if (!data) return null;
  const r = data.referral;
  const copy = (t, msg) => { try { navigator.clipboard.writeText(t); showToast?.(msg); } catch (_) { /* no clipboard */ } };
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <Box title="My referral code" icon={Share2}>
        <div className="rounded-2xl bg-teal-50 border border-teal-200 text-center py-3"><div className="text-[10px] font-bold uppercase text-teal-700">Your code</div><div className="text-2xl font-black tracking-wider text-teal-900">{r.code}</div></div>
        <div className="flex flex-wrap gap-2 mt-3">
          <Btn tone="light" onClick={() => copy(r.code, 'Referral code copied')}><span className="inline-flex items-center gap-1"><Copy className="w-3 h-3" />Copy code</span></Btn>
          <Btn tone="light" onClick={() => copy(r.shareText, 'Referral message copied')}>Copy invite</Btn>
          <Btn onClick={() => window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(r.shareText)}`, '_blank')}>Share on WhatsApp</Btn>
        </div>
        <p className="text-[10.5px] text-slate-400 mt-2">Friends quote this code when they enquire; HR links the enquiry to you and it shows in My Referrals.</p>
      </Box>
      <Box title="Referral wallet" icon={Wallet}>
        <div className="text-3xl font-black text-slate-900">{r.wallet.toLocaleString('en-IN')} <span className="text-sm text-slate-500">points</span></div>
        <p className="text-[11px] text-slate-600 mt-1">Use your wallet against your next (second) instalment — HR adjusts it in your fee record.</p>
        <Btn className="mt-3" disabled={busy || r.wallet <= 0 || !data.fee.pending}
          onClick={() => sendRequest({ type: 'redeem_points', subject: `Adjust ${r.wallet} points against my next instalment`, message: 'Apply as fee credit for my next instalment', details: { points: r.wallet, option: 'fee' } }, '✓ Adjustment request sent to HR')}>
          Adjust against next instalment
        </Btn>
        {!data.fee.pending && <p className="text-[10.5px] text-slate-400 mt-1">No pending instalment to adjust.</p>}
      </Box>
      <Box title="Wallet transactions" icon={Repeat}>
        {r.transactions.length ? r.transactions.map((t) => <div key={t.id} className="flex justify-between gap-2 py-1.5 border-b border-slate-100 text-[11.5px]"><span className="truncate">{t.subject}<span className="text-slate-400"> · {fmtDay(t.at)}</span></span><Chip tone={statusTone(t.status)}>{t.status}</Chip></div>) : <None>No redemptions yet.</None>}
      </Box>
    </div>
  );
}
