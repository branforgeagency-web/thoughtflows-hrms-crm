import React, { useState, useEffect, useMemo } from 'react';
import { X, Save, User, Phone, Mail, GraduationCap, Building2, MapPin, Calendar, Clock, BookOpen, AlertCircle, Sparkles, Check, Trash2, Lock } from 'lucide-react';
import { updateStudent, deleteStudent, correctStudentPaid } from '../services/api';
import FeeBalancePayment from './FeeBalancePayment';
import { NEW_YEAR_2027_OFFER, isOfferActive } from '../constants/feeOffers';
import { COURSE_CATEGORIES } from '../constants/courses';
import { QUALIFICATION_GROUPS } from '../constants/qualifications';
import { LEAD_SOURCE_GROUPS } from '../constants/leadSources';
import { batchTimingText, CANONICAL_TIMING_OPTIONS } from '../constants/batchTimings';
import useTimingSlots from '../utils/useTimingSlots';
import SearchableSelect from './SearchableSelect';

export const BRANCH_OPTIONS = [
  'Not Mentioned',
  'Saravanampatti (CBE)',
  'Hopes (CBE)',
  'Gandhipuram (CBE)',
  'Ameerpet (Hyderabad)',
  'Dilsukhnagar (Hyderabad)',
  'Kochi (Kerala)',
  'Salem (Tamil Nadu)',
  'Trichy (Tamil Nadu)',
  'Tirupati (Andhra Pradesh)',
  'Trivandrum (Kerala)',
  'Vizag (Andhra Pradesh)',
  'Pune (Maharashtra)',
  'Kollapur (Maharashtra)',
  'Theni (Tamil Nadu)'
];

export const TIMING_OPTIONS = CANONICAL_TIMING_OPTIONS;

export default function EditStudentModal(props) {
  if (!props.isOpen || !props.student) return null;
  return <EditStudentModalContent {...props} />;
}

function EditStudentModalContent({ isOpen, onClose, student, onSuccess, onDelete, hrOptions = null }) {
  // Team Lead / Branch Head: move the admission credit to another of their HRs
  const hrOptionList = Array.isArray(hrOptions) ? Array.from(new Set([student.hrName, ...hrOptions].filter(Boolean))) : [];
  const [hrName, setHrName] = useState(student.hrName || '');

  const studentIdentifier = student._id || student.id || student.studentId;

  const [name, setName] = useState(student.name || '');
  const [phone, setPhone] = useState(student.phone || '');
  const [whatsappNumber, setWhatsappNumber] = useState(student.whatsappNumber || '');
  const [email, setEmail] = useState(student.email || '');
  const [course, setCourse] = useState(student.course || 'AMCT Beginner (Classroom)');
  const [mode, setMode] = useState(student.mode || 'Online');
  const [branch, setBranch] = useState(student.branch || BRANCH_OPTIONS[0]);
  const [batchTiming, setBatchTiming] = useState(student.batchTiming || '');
  const [batchType, setBatchType] = useState(student.batchType || ''); // Weekdays | Weekends | Both
  const [batchDate, setBatchDate] = useState(student.batchDate || '');
  // Admission / joining date (the day the admission counts in reports) — IST day of registeredAt
  const istDay = (v) => {
    if (!v) return '';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  };
  const originalJoinDate = istDay(student.registeredAt || student.admissionDate || student.createdAt);
  const [joinDate, setJoinDate] = useState(originalJoinDate);
  const todayLocal = istDay(new Date());

  // Same timing list as the registration form (timetable + trainers' running batches)
  const { availableSlots, otherSlots, allSlots } = useTimingSlots({ course, mode, branch });
  const hasExactBatchTimingOption = !batchTiming || batchTiming === 'Not Mentioned'
    || availableSlots.some((s) => s.label === batchTiming) || allSlots.some((s) => s.label === batchTiming);
  const [dob, setDob] = useState(student.dob || '');
  const [qualification, setQualification] = useState(student.qualification || '');
  const [collegeCompany, setCollegeCompany] = useState(student.collegeCompany || '');
  const [location, setLocation] = useState(student.location || '');
  const [passoutYear, setPassoutYear] = useState(student.passoutYear || '');
  const [address, setAddress] = useState(student.address || '');
  const [fatherName, setFatherName] = useState(student.fatherName || '');
  const [examStatus, setExamStatus] = useState(student.examStatus || 'Not Booked');
  const [certified, setCertified] = useState(student.certified || 'Non-certified');
  const [source, setSource] = useState(student.source || 'WALK-IN');
  const [nextDueDate, setNextDueDate] = useState(student.nextDueDate || '');
  // Fees: course fee is editable here; paid / balance follow the receipts
  const [savedCourseFee, setSavedCourseFee] = useState(Number(student.courseFee) || 0);
  // New Year 2027 offer (₹2,027 off): applied only when the HR clicks the offer button.
  // With the offer on, the Course Fee box holds the normal fee and the saved fee is that minus ₹2,027.
  const hadOffer = Number(student.feeOfferDiscount) > 0 && Number(student.feeBeforeOffer) > 0;
  const offerRunning = isOfferActive(NEW_YEAR_2027_OFFER);
  const offerAmount = hadOffer ? Number(student.feeOfferDiscount) : NEW_YEAR_2027_OFFER.amount;
  const [offerApplied, setOfferApplied] = useState(hadOffer);
  const [courseFee, setCourseFee] = useState(
    hadOffer ? String(student.feeBeforeOffer) : (student.courseFee != null ? String(student.courseFee) : '')
  );
  const [livePaid, setLivePaid] = useState(Number(student.paidAmount) || 0);
  const feeBeforeOfferNum = Number(courseFee) || 0;
  const offerOn = offerApplied && (hadOffer || offerRunning) && feeBeforeOfferNum > 0;
  const courseFeeNum = offerOn ? Math.max(0, feeBeforeOfferNum - offerAmount) : feeBeforeOfferNum;
  // Paid amount correction (saved as a correction receipt with a reason)
  const [paidInput, setPaidInput] = useState(String(Number(student.paidAmount) || 0));
  const [paidReason, setPaidReason] = useState('');
  const paidNum = Math.round(Number(paidInput) || 0);
  const paidChanged = paidInput !== '' && paidNum !== livePaid;
  const shownPaid = paidChanged ? paidNum : livePaid;
  const savedBalance = Math.max(0, savedCourseFee - livePaid);
  const feeEdited = courseFee !== '' && courseFeeNum !== savedCourseFee;

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  const handleDelete = async () => {
    if (!window.confirm(`Are you sure you want to permanently delete admitted student "${student.name}" (${student.studentId || student.id})?`)) {
      return;
    }
    setDeleting(true);
    try {
      await deleteStudent(studentIdentifier);
      if (onDelete) onDelete(studentIdentifier);
      onClose();
    } catch (err) {
      console.error('Failed to delete student:', err);
      setErrorMessage(err?.response?.data?.error || err.message || 'Could not delete student');
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (student) {
      setName(student.name || '');
      setPhone(student.phone || '');
      setWhatsappNumber(student.whatsappNumber || '');
      setEmail(student.email || '');
      setCourse(student.course || 'AMCT Beginner (Classroom)');
      setMode(student.mode || 'Online');
      setBranch(student.branch || BRANCH_OPTIONS[0]);
      setBatchTiming(student.batchTiming || '');
      setBatchType(student.batchType || '');
      setBatchDate(student.batchDate || '');
      setJoinDate(istDay(student.registeredAt || student.admissionDate || student.createdAt));
      setDob(student.dob || '');
      setQualification(student.qualification || '');
      setCollegeCompany(student.collegeCompany || '');
      setLocation(student.location || '');
      setPassoutYear(student.passoutYear || '');
      setAddress(student.address || '');
      setFatherName(student.fatherName || '');
      setExamStatus(student.examStatus || 'Not Booked');
      setCertified(student.certified || 'Non-certified');
      setSource(student.source || 'WALK-IN');
      setHrName(student.hrName || '');
      setNextDueDate(student.nextDueDate || '');
      setErrorMessage(null);
    }
  }, [student]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!name.trim()) {
      setErrorMessage('Student full name is required');
      return;
    }
    if (!phone.trim()) {
      setErrorMessage('Mobile / Contact number is required');
      return;
    }

    if (!joinDate) {
      setErrorMessage('Admission / joining date is required');
      return;
    }
    if (joinDate > todayLocal) {
      setErrorMessage('Joining date cannot be in the future');
      return;
    }
    if (paidChanged) {
      if (paidNum < 0) { setErrorMessage('Paid amount cannot be negative'); return; }
      if (courseFeeNum > 0 && paidNum > courseFeeNum) { setErrorMessage(`Paid amount can't be more than the course fee (₹${courseFeeNum.toLocaleString('en-IN')})`); return; }
      if (paidReason.trim().length < 3) { setErrorMessage('Enter the reason for changing the paid amount'); return; }
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim().toUpperCase(),
        phone: phone.trim(),
        whatsappNumber: (whatsappNumber || phone).trim(),
        email: email.trim(),
        course,
        mode,
        branch,
        batchTiming,
        ...(batchType !== (student.batchType || '') ? { batchType } : {}),
        batchDate,
        dob,
        qualification,
        collegeCompany,
        location,
        passoutYear,
        address,
        fatherName,
        examStatus,
        certified,
        source,
        nextDueDate,
        // Course fee only when changed (the server recomputes balance & fee status)
        ...(courseFee !== '' && courseFeeNum !== savedCourseFee ? { courseFee: courseFeeNum } : {}),
        // Offer details only when the offer is on, or is being removed
        ...((offerOn || hadOffer) ? {
          feeOfferDiscount: offerOn ? offerAmount : 0,
          feeOfferName: offerOn ? (student.feeOfferName || NEW_YEAR_2027_OFFER.name) : '',
          feeBeforeOffer: offerOn ? feeBeforeOfferNum : 0
        } : {}),
        ...(hrOptionList.length && hrName && hrName !== (student.hrName || '') ? { hrName } : {}),
        // Only sent when changed, so an untouched edit never rewrites the admission date
        ...(joinDate !== originalJoinDate ? { admissionDate: joinDate } : {})
      };

      // Paid amount corrected → separate ledger entry. Usually after the course fee is
      // saved; first when the new course fee is below the old paid amount.
      const correctFirst = paidChanged && 'courseFee' in payload && courseFeeNum < livePaid;
      let corrected = null;
      if (correctFirst) corrected = await correctStudentPaid(studentIdentifier, { paidAmount: paidNum, reason: paidReason.trim() });
      let updated = await updateStudent(studentIdentifier, payload);
      if (paidChanged && !correctFirst) corrected = await correctStudentPaid(studentIdentifier, { paidAmount: paidNum, reason: paidReason.trim() });
      // The later response is the newest record
      if (corrected && !correctFirst) updated = { ...(updated || {}), ...corrected };
      const merged = { ...student, ...payload, ...(updated || {}) };
      if (onSuccess) onSuccess(merged);
      onClose();
    } catch (err) {
      console.error('Failed to update student:', err);
      setErrorMessage(err?.response?.data?.error || err.message || 'Failed to update student details');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-in fade-in">
      <div className="bg-white rounded-[26px] max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] my-auto text-left animate-in zoom-in-95">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-[#00897b] via-[#00796b] to-[#00695c] px-6 py-5 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center text-white font-extrabold text-lg shadow-2xs">
              {name ? name.charAt(0).toUpperCase() : 'S'}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white leading-tight">
                  Edit Admitted Student
                </h2>
                <span className="bg-white/25 border border-white/30 text-white text-[11px] font-mono font-bold px-2 py-0.5 rounded-md">
                  {student.studentId || student.id}
                </span>
              </div>
              <p className="text-xs text-teal-100 mt-0.5 font-medium">
                Admitted HR: {student.hrName || 'Admissions Team'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/30 text-white flex items-center justify-center transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error message banner */}
        {errorMessage && (
          <div className="mx-6 mt-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">

          {/* Section: Personal & Contact */}
          <div>
            <h3 className="text-xs font-bold font-mono tracking-wider text-slate-400 uppercase mb-3 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[#00897b]" />
              <span>Personal & Contact Information</span>
            </h3>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-bold outline-none focus:border-[#00897b] transition-all"
                  placeholder="e.g. ARUN KUMAR"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Father's / Guardian's Name
                </label>
                <input
                  type="text"
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                  placeholder="e.g. S. SURESH"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Primary Mobile <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-mono outline-none focus:border-[#00897b] transition-all"
                  placeholder="10-digit mobile or +country code"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  WhatsApp Number
                </label>
                <input
                  type="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-mono outline-none focus:border-[#00897b] transition-all"
                  placeholder="WhatsApp number"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-mono outline-none focus:border-[#00897b] transition-all"
                  placeholder="candidate@email.com"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Date of Birth (DOB)
                </label>
                <input
                  type="text"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                  placeholder="e.g. 1999-04-15"
                />
              </div>
            </div>
          </div>

          {/* Section: Academic Background */}
          <div>
            <h3 className="text-xs font-bold font-mono tracking-wider text-slate-400 uppercase mb-3 flex items-center gap-1.5">
              <GraduationCap className="w-3.5 h-3.5 text-[#00897b]" />
              <span>Academic Background</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Highest Qualification
                </label>
                <SearchableSelect
                  value={qualification}
                  onChange={setQualification}
                  groups={QUALIFICATION_GROUPS}
                  placeholder="— Search qualification —"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Passout Year
                </label>
                <input
                  type="text"
                  value={passoutYear}
                  onChange={(e) => setPassoutYear(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                  placeholder="e.g. 2024"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  College / Previous Employer
                </label>
                <input
                  type="text"
                  value={collegeCompany}
                  onChange={(e) => setCollegeCompany(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                  placeholder="e.g. PSG College of Arts and Science"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  City / Location
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                  placeholder="e.g. Coimbatore"
                />
              </div>
            </div>
          </div>

          {/* Section: Course & Batch Details */}
          <div>
            <h3 className="text-xs font-bold font-mono tracking-wider text-slate-400 uppercase mb-3 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#00897b]" />
              <span>Course & Admission Details</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Enrolled Course (AMCT First)
                </label>
                <select
                  value={course}
                  onChange={(e) => setCourse(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#00897b] transition-all cursor-pointer"
                >
                  {course && !COURSE_CATEGORIES.flatMap((c) => c.courses).some((c) => c.name === course || c.code === course || `${c.code} - ${c.name}` === course) && (
                    <option value={course}>{course}</option>
                  )}
                  {COURSE_CATEGORIES.map((cat) => (
                    <optgroup key={cat.category} label={cat.title}>
                      {cat.courses.map((c) => {
                        const val = c.code === c.name ? c.name : `${c.code} - ${c.name}`;
                        return (
                          <option key={c.code} value={val}>
                            {val}
                          </option>
                        );
                      })}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 mb-1">
                  Mode of Training
                  {student.modeChangeUsed && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full normal-case">
                      <Lock className="w-2.5 h-2.5" /> Locked
                    </span>
                  )}
                </label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  disabled={student.modeChangeUsed}
                  className={`w-full border rounded-xl px-3.5 py-2 text-xs font-semibold outline-none transition-all ${
                    student.modeChangeUsed
                      ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                      : 'bg-slate-50 border-slate-200 focus:bg-white text-slate-900 focus:border-[#00897b] cursor-pointer'
                  }`}
                >
                  {mode && !['Online', 'Classroom'].includes(mode) && (
                    <option value={mode}>{mode}</option>
                  )}
                  <option value="Online">Online (Live Interactive)</option>
                  <option value="Classroom">Classroom (Branch Center)</option>
                </select>
                {student.modeChangeUsed ? (
                  <p className="text-[10px] text-amber-700 mt-1">
                    Already switched once{student.modeChangedAt ? ` on ${new Date(student.modeChangedAt).toLocaleDateString()}` : ''} — mode can't be changed again.
                  </p>
                ) : (
                  <p className="text-[10px] text-slate-400 mt-1">
                    Can be switched (e.g. offline → online) only once — it locks after that.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Branch
                </label>
                <select
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#00897b] transition-all cursor-pointer"
                >
                  {branch && !BRANCH_OPTIONS.includes(branch) && (
                    <option value={branch}>{branch}</option>
                  )}
                  {BRANCH_OPTIONS.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Preferred Batch Timing
                </label>
                <select
                  value={batchTiming}
                  onChange={(e) => setBatchTiming(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#00897b] transition-all cursor-pointer"
                >
                  <option value="">— Select timing slot —</option>
                  <option value="Not Mentioned">Not Mentioned</option>
                  {/* Keep an older saved timing that is not in the list */}
                  {!hasExactBatchTimingOption && (
                    <option value={batchTiming}>Current: {batchTimingText(batchTiming)}</option>
                  )}
                  <optgroup label={`🎯 Available for Selected Course & Branch (${availableSlots.filter(s => s.label !== 'Not Mentioned').length} Slots)`}>
                    {availableSlots.filter(s => s.label !== 'Not Mentioned').map((s, idx) => (
                      <option key={`avail-${idx}`} value={s.label}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="📋 All Other Schedule Slots">
                    {otherSlots.map((s, idx) => (
                      <option key={`other-${idx}`} value={s.label}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Batch Type
                </label>
                <select
                  value={batchType}
                  onChange={(e) => setBatchType(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#00897b] transition-all cursor-pointer"
                >
                  <option value="">— Select batch type —</option>
                  {batchType && !['Weekdays', 'Weekends', 'Both'].includes(batchType) && (
                    <option value={batchType}>{batchType}</option>
                  )}
                  <option value="Weekdays">Weekdays</option>
                  <option value="Weekends">Weekends</option>
                  <option value="Both">Both (Flexible)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Admission / Joining Date *
                </label>
                <input
                  type="date"
                  required
                  max={todayLocal}
                  value={joinDate}
                  onChange={(e) => setJoinDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono"
                />
                {joinDate && joinDate !== originalJoinDate && (
                  <p className="text-[10px] text-amber-700 font-semibold mt-1">
                    Admission will move to {new Date(`${joinDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} in reports
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Batch Commencement Date
                </label>
                <input
                  type="text"
                  value={batchDate}
                  onChange={(e) => setBatchDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                  placeholder="e.g. 15-May-2026"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Exam Status
                </label>
                <select
                  value={examStatus}
                  onChange={(e) => setExamStatus(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-[#00897b] transition-all cursor-pointer"
                >
                  <option value="Not Booked">Not Booked</option>
                  <option value="AAPC CPC Booked">AAPC CPC Booked</option>
                  <option value="Exam Scheduled">Exam Scheduled</option>
                  <option value="Exam Written">Exam Written</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section: Address & Additional */}
          <div>
            <h3 className="text-xs font-bold font-mono tracking-wider text-slate-400 uppercase mb-3 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#00897b]" />
              <span>Address & Follow-up Details</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Complete Address
                </label>
                <textarea
                  rows="2"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                  placeholder="Door/House no, Street, Area, City, Pin"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Next Due Date (Fee Follow-up)
                </label>
                <input
                  type="date"
                  value={nextDueDate}
                  onChange={(e) => setNextDueDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>

              {hrOptionList.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    HR Counsellor (admission credit)
                  </label>
                  <select
                    value={hrName}
                    onChange={(e) => setHrName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer"
                  >
                    {hrOptionList.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  {hrName !== (student.hrName || '') && (
                    <p className="text-[10px] text-amber-700 font-semibold mt-1">Admission will count for {hrName} instead of {student.hrName || '—'}</p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Mode of Source (Lead Source)
                </label>
                <SearchableSelect
                  value={source}
                  onChange={setSource}
                  placeholder="— Select mode of source —"
                  searchPlaceholder="Search 32 sources (Google, Referral, WhatsApp...)"
                  groups={LEAD_SOURCE_GROUPS}
                  allowCustom={true}
                />
              </div>
            </div>
          </div>

          {/* Fees: course fee · paid · balance + pay the balance */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5">Fees</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">{offerOn ? 'Course Fee before offer (₹)' : 'Course Fee (₹)'}</label>
                <input
                  type="number"
                  min="0"
                  value={courseFee}
                  onChange={(e) => setCourseFee(e.target.value)}
                  placeholder="e.g. 21000"
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white rounded-xl px-3.5 py-2 text-xs font-mono font-bold text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>
              <div className={`rounded-xl border px-3 py-2 ${paidChanged ? 'bg-sky-50 border-sky-300' : 'bg-emerald-50 border-emerald-200'}`}>
                <label className="block text-[10px] font-bold uppercase text-emerald-700">Paid (₹) <span className="normal-case font-semibold text-slate-400">· editable</span></label>
                <div className="flex items-center gap-1">
                  <span className="text-sm font-black font-mono text-emerald-800">₹</span>
                  <input
                    type="number"
                    min="0"
                    value={paidInput}
                    onChange={(e) => setPaidInput(e.target.value)}
                    className="w-full bg-transparent text-sm font-black font-mono text-emerald-800 outline-none border-b border-dashed border-emerald-300 focus:border-[#00897b]"
                  />
                </div>
                {paidChanged && <div className="text-[10px] text-sky-700 font-semibold mt-0.5">was ₹{livePaid.toLocaleString('en-IN')}</div>}
              </div>
              <div className={`rounded-xl border px-3 py-2 ${Math.max(0, courseFeeNum - shownPaid) > 0 ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}`}>
                <div className="text-[10px] font-bold uppercase text-amber-700">Pending</div>
                <div className="text-sm font-black font-mono text-amber-800">₹{Math.max(0, courseFeeNum - shownPaid).toLocaleString('en-IN')}</div>
              </div>
            </div>

            {/* Offer ₹2,027 button — applies only when clicked */}
            {(offerRunning || hadOffer) && (
              offerApplied ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-gradient-to-r from-amber-50 to-rose-50 px-3.5 py-2.5">
                  <div className="text-xs">
                    <div className="font-black text-amber-900">🎉 Offer ₹{offerAmount.toLocaleString('en-IN')} applied</div>
                    <div className="text-[11px] text-amber-800 font-medium font-mono">
                      ₹{feeBeforeOfferNum.toLocaleString('en-IN')} − ₹{offerAmount.toLocaleString('en-IN')} = <strong className="text-emerald-800">₹{courseFeeNum.toLocaleString('en-IN')}</strong> final fee
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOfferApplied(false)}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 cursor-pointer shrink-0"
                  >
                    Remove offer
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setOfferApplied(true)}
                  disabled={!(offerRunning || hadOffer)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black shadow-sm cursor-pointer transition-all active:scale-[0.98]"
                  title={`${NEW_YEAR_2027_OFFER.name} — valid till 1 Jan 2027`}
                >
                  🎉 Offer ₹{offerAmount.toLocaleString('en-IN')}
                  <span className="font-semibold text-amber-100">· click to apply · till 1 Jan 2027</span>
                </button>
              )
            )}
            {paidChanged && (
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700">Reason for changing the paid amount *</label>
                <input
                  type="text"
                  value={paidReason}
                  onChange={(e) => setPaidReason(e.target.value)}
                  placeholder="e.g. Entered ₹9,000 by mistake — student paid ₹4,500"
                  className="w-full bg-white border border-sky-200 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#00897b]"
                />
                <p className="text-[10px] text-slate-500">
                  Saved with “Save Student Details” as a correction entry in the fee receipts (₹{livePaid.toLocaleString('en-IN')} → ₹{paidNum.toLocaleString('en-IN')}), with your name and this reason. Fee reports update to match.
                </p>
              </div>
            )}
            {courseFeeNum !== savedCourseFee && courseFee !== '' && (
              <p className="text-[10px] text-amber-700 font-semibold">Course fee changed — it is saved with “Save Student Details”, or straight away when you save a balance payment below.</p>
            )}
            <FeeBalancePayment
              student={student}
              balance={feeEdited ? Math.max(0, courseFeeNum - livePaid) : savedBalance}
              beforePay={feeEdited ? async () => {
                const saved = await updateStudent(studentIdentifier, {
                  courseFee: courseFeeNum,
                  feeOfferDiscount: offerOn ? offerAmount : 0,
                  feeOfferName: offerOn ? (student.feeOfferName || NEW_YEAR_2027_OFFER.name) : '',
                  feeBeforeOffer: offerOn ? feeBeforeOfferNum : 0
                });
                setSavedCourseFee(Number(saved?.courseFee ?? courseFeeNum) || 0);
              } : undefined}
              onPaid={(updated) => {
                if (!updated) return;
                if (updated.courseFee !== undefined) setSavedCourseFee(Number(updated.courseFee) || 0);
                setLivePaid(Number(updated.paidAmount) || 0);
                setPaidInput(String(Number(updated.paidAmount) || 0));
                setPaidReason('');
                if (updated.nextDueDate !== undefined) setNextDueDate(updated.nextDueDate || '');
                if (onSuccess) onSuccess({ ...student, ...updated });
              }}
            />
          </div>

          {/* Form Actions Footer */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving || deleting}
              className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200 hover:border-rose-600 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deleting ? 'Deleting...' : 'Delete Student'}</span>
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={saving || deleting}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={saving || deleting}
                className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving Changes...' : 'Save Student Details'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
