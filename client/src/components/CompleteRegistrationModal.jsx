import React, { useState, useEffect, useMemo } from 'react';
import { X, Sparkles, ArrowRight, Check, ShieldCheck, Copy, RotateCcw, AlertTriangle, ImagePlus, Loader2, ScanText } from 'lucide-react';
import { COURSE_CATEGORIES } from '../constants/courses';
import { QUALIFICATION_GROUPS } from '../constants/qualifications';
import { LEAD_SOURCE_GROUPS } from '../constants/leadSources';
import { batchTimingText } from '../constants/batchTimings';
import useTimingSlots from '../utils/useTimingSlots';
import { ALL_BRANCH_OPTIONS } from '../constants/branches';
import SignaturePadInput from './SignaturePadInput';
import SearchableSelect from './SearchableSelect';
import logoImg from '../assets/thoughtflows-logo.png';
import { 
  BRANCH_MAP, 
  COURSE_MAP, 
  TYPE_MAP, 
  MONTH_MAP, 
  YEAR_MAP, 
  generateStudentIdDetails 
} from '../utils/studentIdGenerator';
import { getStudents, readPaymentProofImage } from '../services/api';
import NewYearOfferToggle from './NewYearOfferToggle';
import { NEW_YEAR_2027_OFFER, isOfferActive } from '../constants/feeOffers';

const CURRENT_YEAR = new Date().getFullYear();
const PASSOUT_YEARS = Array.from({ length: CURRENT_YEAR - 1980 + 1 }, (_, i) => String(CURRENT_YEAR - i));
const ALL_QUALIFICATIONS = QUALIFICATION_GROUPS.flatMap((g) => g.options);

export default function CompleteRegistrationModal(props) {
  if (!props.isOpen) return null;
  return <CompleteRegistrationModalContent {...props} />;
}

function CompleteRegistrationModalContent({
  isOpen,
  onClose,
  initialData,
  currentUser,
  onSubmit,
  existingStudents,
  creditHrOptions = null
}) {
  // Which HR gets this admission (Team Lead / Branch Head can pick one of their HRs)
  const creditOptionList = Array.isArray(creditHrOptions)
    ? Array.from(new Set([currentUser?.name, ...creditHrOptions].filter(Boolean)))
    : [];
  const [creditHr, setCreditHr] = useState(() => {
    const want = initialData?.creditHr || '';
    const hit = creditOptionList.find((n) => n.trim().toLowerCase() === String(want).trim().toLowerCase());
    return hit || currentUser?.name || '';
  });

  // Personal Details - purely empty unless provided by initialData
  const [fullName, setFullName] = useState(initialData?.fullName || initialData?.name || '');
  const [fatherName, setFatherName] = useState(initialData?.fatherName || '');
  const [dob, setDob] = useState(initialData?.dob || '');
  const [phone, setPhone] = useState(initialData?.phone || '');
  const [whatsappNumber, setWhatsappNumber] = useState(initialData?.whatsappNumber || '');
  const [sameAsMobile, setSameAsMobile] = useState(false);
  const [email, setEmail] = useState(initialData?.email || '');
  const [instaId, setInstaId] = useState(initialData?.instaId || initialData?.facebookId || '');
  const [locationAddress, setLocationAddress] = useState(initialData?.location || initialData?.address || '');

  // Education & Background
  const [highestQualification, setHighestQualification] = useState(initialData?.qualification || '');
  const [passoutYear, setPassoutYear] = useState(initialData?.passoutYear || '');
  const [collegeCompany, setCollegeCompany] = useState(initialData?.collegeCompany || initialData?.college || '');
  const [modeOfSource, setModeOfSource] = useState(initialData?.source || '');
  const [leadCameFor, setLeadCameFor] = useState(initialData?.leadCameFor || 'Admission');

  // Course Selection
  const [course, setCourse] = useState(initialData?.courseName || initialData?.course || 'CPC - Certified Professional Coder');
  // A franchise partner's new student starts on the partner's own branch
  const ownBranch = currentUser?.franchise ? String(currentUser.branch || '').replace(/\s*branch\b.*$/i, '').trim() : '';
  const [branch, setBranch] = useState(initialData?.branchName || initialData?.branch || ownBranch || 'Saravanampatti');
  const [courseType, setCourseType] = useState(initialData?.typeName || initialData?.mode || 'Online');
  const [batchTiming, setBatchTiming] = useState(initialData?.batchTiming || '');
  const [batchType, setBatchType] = useState(initialData?.batchType || 'Weekdays');
  // Admission / joining date — must be picked every time (admissions are often entered a day or weeks later)
  const todayLocal = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const [dateOfJoining, setDateOfJoining] = useState(initialData?.dateOfJoining || '');
  const [studentSignature, setStudentSignature] = useState(initialData?.studentSignature || '');

  const { availableSlots, otherSlots, allSlots } = useTimingSlots({ course, mode: courseType, branch });

  const allBranchValues = useMemo(() => {
    const set = new Set();
    set.add('Not Mentioned');
    Object.values(BRANCH_MAP).forEach((b) => set.add(b));
    ALL_BRANCH_OPTIONS.forEach((b) => set.add(b.value));
    return Array.from(set);
  }, []);

  const allCourseValues = useMemo(() => {
    const set = new Set();
    [
      'AMCT Beginner (Classroom)',
      'AMCT Beginner (Online)',
      'AMCT Intermediate (Classroom)',
      'AMCT Intermediate (Online)',
      'AMCT Advanced (Classroom)',
      'AMCT Advanced (Online)',
      'AMCT - Advanced Medical Coding',
      'AMCT Beginner',
      'AMCT Intermediate',
      'AMCT Advanced',
      'AMCT',
      'CPC - Certified Professional Coder',
      'CPC',
      'CIC - Certified Inpatient Coder',
      'CIC',
      'CPMA - Certified Professional Medical Auditor',
      'CPMA',
      'COC - Certified Outpatient Coder',
      'COC',
      'CRC - Certified Risk Adjustment Coder',
      'CRC',
      'CIRCC - Certified Interventional Radiology & Cardiovascular Coder',
      'CIRCC',
      'CPB - Certified Professional Biller',
      'CPB',
      'CEDC - Certified Emergency Department Coder',
      'CEDC',
      'CEMC - Certified Evaluation and Management Coder',
      'CEMC',
      'CDEO - Certified Documentation Expert Outpatient',
      'CDEO',
      'CDEI - Certified Documentation Expert Inpatient',
      'CDEI',
      'CPPM - Certified Physician Practice Manager',
      'CPPM',
      'Surgery - Specialty Surgery Coding',
      'ED - Emergency Department Coding',
      'EM - Evaluation and Management Coding',
      'Radiology - Radiology Coding',
      'Anesthesia - Anesthesia Coding',
      'IP DRG - Inpatient DRG Coding',
      'HCC - Risk Adjustment Coding',
      'IVR - Interventional Radiology Coding',
      'CDI - Clinical Documentation Improvement',
      'CCS - Certified Coding Specialist',
      'CCS-P - Certified Coding Specialist – Physician-based',
      'RHIA - Registered Health Information Administrator',
      'RHIT - Registered Health Information Technician',
      'CCC - Certified Clinical Coder',
      'HIM - Health Information Management',
      'CPC Crash Course',
      'CPT Coding',
      'ICD-10 Coding',
      'Anatomy & Physiology'
    ].forEach((c) => set.add(c));

    COURSE_CATEGORIES.forEach((cat) => {
      cat.courses.forEach((c) => {
        set.add(c.name);
        set.add(c.code);
        set.add(c.code === c.name ? c.name : `${c.code} - ${c.name}`);
      });
    });

    return Array.from(set);
  }, []);

  const hasExactBatchTimingOption = useMemo(() => {
    if (!batchTiming) return true;
    const standardOptions = [
      'Not Mentioned',
      ...availableSlots.map((s) => s.label),
      ...allSlots.map((s) => s.label)
    ];
    return standardOptions.includes(batchTiming);
  }, [batchTiming, availableSlots, allSlots]);

  // Fee Payment
  const [totalCourseFee, setTotalCourseFee] = useState(initialData?.courseFee ? String(initialData.courseFee) : '');
  const [amountPaidNow, setAmountPaidNow] = useState(initialData?.amountPaidNow ? String(initialData.amountPaidNow) : '');
  const [paymentPlan, setPaymentPlan] = useState('Full Payment');
  const [nextDueDate, setNextDueDate] = useState('');
  const [examBooked, setExamBooked] = useState('Not Booked');
  const [examFeePaid, setExamFeePaid] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI / GPay / PhonePe');
  const [transactionId, setTransactionId] = useState(initialData?.transactionId || initialData?.paymentReference || '');
  // Payment screenshot → AI reads transaction ID, payer name, bank / app, amount
  const [payerName, setPayerName] = useState(initialData?.paymentPayerName || '');
  const [paymentBank, setPaymentBank] = useState(initialData?.paymentBank || '');
  const [paymentApp, setPaymentApp] = useState(initialData?.paymentApp || '');
  const [paymentDateTime, setPaymentDateTime] = useState(initialData?.paymentDateTime || '');
  const [proofKey, setProofKey] = useState(initialData?.paymentProofKey || '');
  const [proofPreview, setProofPreview] = useState('');
  const [proofReading, setProofReading] = useState(false);
  const [proofResult, setProofResult] = useState(null); // { fields, duplicate }
  const [proofError, setProofError] = useState('');
  const [examPaidTogether, setExamPaidTogether] = useState(true);
  const [examTransactionId, setExamTransactionId] = useState('');
  const hasExamFee = (Number(examFeePaid) || 0) > 0;
  const separateExamTxn = hasExamFee && !examPaidTogether;

  // Auto calculate pending balance and fee status safely from inputs
  // New Year 2027 instant offer (₹2,027 off) — HR ticks it when the student asks;
  // TOTAL COURSE FEE stays the normal fee, the final fee is that minus the offer.
  const [newYearOfferApplied, setNewYearOfferApplied] = useState(false);
  const feeBeforeOffer = Number(totalCourseFee) || 0;
  const offerOn = newYearOfferApplied && isOfferActive(NEW_YEAR_2027_OFFER) && feeBeforeOffer > 0;
  const numTotalFee = offerOn ? Math.max(0, feeBeforeOffer - NEW_YEAR_2027_OFFER.amount) : feeBeforeOffer;
  const numPaidNow = Number(amountPaidNow) || 0;
  const pendingBalance = numTotalFee > 0 ? Math.max(0, numTotalFee - numPaidNow) : 0;
  const feeStatus = numTotalFee > 0 && pendingBalance === 0 
    ? 'Fully Paid' 
    : numPaidNow > 0 
      ? 'Part Paid' 
      : 'Pending';

  // Generated Student ID & metadata
  const [allStudents, setAllStudents] = useState(existingStudents || []);
  const [customMonth, setCustomMonth] = useState('');
  const [customYear, setCustomYear] = useState('');
  const [customSerial, setCustomSerial] = useState('');
  const [showIdControls, setShowIdControls] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const [studentId, setStudentId] = useState('');
  const [idSubtext, setIdSubtext] = useState('');

  const [toastMsg, setToastMsg] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  // Sync or fetch students for ID serial calculation
  useEffect(() => {
    if (!isOpen) return;
    if (Array.isArray(existingStudents) && existingStudents.length > 0) {
      setAllStudents(existingStudents);
    } else {
      getStudents({ fields: 'studentId' }) // only the IDs count towards the next serial
        .then((data) => {
          if (Array.isArray(data)) setAllStudents(data);
        })
        .catch((err) => console.error('Error fetching students for ID generator:', err));
    }
  }, [isOpen, existingStudents]);

  // Sync initialData changes when opening modal
  useEffect(() => { if (isOpen) setNewYearOfferApplied(false); }, [isOpen]);
  useEffect(() => {
    if (!isOpen || !initialData) return;
    if (initialData.fullName || initialData.name) setFullName(initialData.fullName || initialData.name);
    if (initialData.fatherName) setFatherName(initialData.fatherName);
    if (initialData.dob) setDob(initialData.dob);
    if (initialData.phone) setPhone(initialData.phone);
    if (initialData.whatsappNumber) setWhatsappNumber(initialData.whatsappNumber);
    if (initialData.email) setEmail(initialData.email);
    if (initialData.instaId || initialData.facebookId) setInstaId(initialData.instaId || initialData.facebookId);
    if (initialData.location || initialData.address) setLocationAddress(initialData.location || initialData.address);
    if (initialData.qualification || initialData.education) setHighestQualification(initialData.qualification || initialData.education);
    if (initialData.passoutYear) setPassoutYear(initialData.passoutYear);
    if (initialData.collegeCompany || initialData.college) setCollegeCompany(initialData.collegeCompany || initialData.college);
    if (initialData.source || initialData.sourceName) setModeOfSource(initialData.source || initialData.sourceName);
    if (initialData.leadCameFor) setLeadCameFor(initialData.leadCameFor);
    if (initialData.courseName || initialData.course) setCourse(initialData.courseName || initialData.course);
    if (initialData.branchName || initialData.branch) setBranch(initialData.branchName || initialData.branch);
    if (initialData.typeName || initialData.mode) setCourseType(initialData.typeName || initialData.mode);
    if (initialData.batchTiming) setBatchTiming(initialData.batchTiming);
    if (initialData.batchType) setBatchType(initialData.batchType);
    if (initialData.dateOfJoining) setDateOfJoining(initialData.dateOfJoining);
    if (initialData.courseFee) setTotalCourseFee(String(initialData.courseFee));
    if (initialData.amountPaidNow) setAmountPaidNow(String(initialData.amountPaidNow));
    if (initialData.transactionId || initialData.paymentReference) setTransactionId(initialData.transactionId || initialData.paymentReference);
    if (initialData.studentSignature) setStudentSignature(initialData.studentSignature);
  }, [isOpen, initialData]);

  // Live computed ID metadata based on form fields
  const currentIdDetails = useMemo(() => {
    return generateStudentIdDetails({
      branch: branch || 'Saravanampatti',
      course: course || 'CPC - Certified Professional Coder',
      courseType: courseType || 'Online',
      date: dateOfJoining || new Date(),
      month: customMonth || undefined,
      year: customYear || undefined,
      serial: customSerial || undefined,
      existingStudents: allStudents
    });
  }, [branch, course, courseType, dateOfJoining, customMonth, customYear, customSerial, allStudents]);

  // Keep studentId and breakdown subtext automatically in sync with form details
  useEffect(() => {
    setStudentId(currentIdDetails.studentId);
    setIdSubtext(currentIdDetails.breakdownText);
  }, [currentIdDetails]);

  // Shrink big phone photos before sending (faster, cheaper); HEIC etc. go as they are
  const imageToDataUrl = (file) => new Promise((resolve, reject) => {
    const raw = () => { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = () => reject(new Error('Could not open the image')); fr.readAsDataURL(file); };
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) { raw(); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const max = 1800;
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.9));
      } catch (_) { URL.revokeObjectURL(url); raw(); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); raw(); };
    img.src = url;
  });

  const METHOD_OF_MODE = { UPI: 'UPI / GPay / PhonePe', NET_BANKING: 'Net Banking / NEFT', CARD: 'Credit / Debit Card', CASH: 'Cash at Branch' };
  const readProof = async (file) => {
    if (!file) return;
    if (!/^image\//i.test(file.type)) { setProofError('Please upload an image (screenshot or photo) of the payment.'); return; }
    if (file.size > 15 * 1024 * 1024) { setProofError('This image is too large. Please upload a screenshot under 15 MB.'); return; }
    setProofError(''); setProofResult(null); setProofReading(true);
    try {
      const dataUrl = await imageToDataUrl(file);
      setProofPreview(dataUrl);
      const out = await readPaymentProofImage(dataUrl);
      const f = out?.fields || {};
      if (out?.proofKey) setProofKey(out.proofKey);
      setProofResult({ fields: f, duplicate: out?.duplicate || null });
      if (f.isPaymentProof === false) { setProofError('This does not look like a payment screenshot. Please check the image.'); return; }
      if (f.transactionId) setTransactionId(f.transactionId);
      if (f.payerName) setPayerName(f.payerName);
      if (f.payerBank || f.app) setPaymentBank(f.payerBank || '');
      if (f.app) setPaymentApp(f.app);
      if (f.dateTime) setPaymentDateTime(f.dateTime);
      if (METHOD_OF_MODE[f.paymentMode]) setPaymentMethod(METHOD_OF_MODE[f.paymentMode]);
      if (f.amount > 0 && !String(amountPaidNow || '').trim()) setAmountPaidNow(String(f.amount));
      showToast('✓ Payment details read from the screenshot — please check them');
    } catch (err) {
      setProofKey((k) => err?.response?.data?.proofKey || k);
      setProofError(err?.response?.data?.error || err?.message || 'Could not read the screenshot. Please type the details.');
    } finally {
      setProofReading(false);
    }
  };
  const clearProof = () => { setProofPreview(''); setProofResult(null); setProofError(''); setProofKey(''); };

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim()) {
      showToast('Please enter full name and phone number');
      return;
    }
    if (!dateOfJoining) {
      showToast('Please select the admission / joining date');
      return;
    }
    if (!studentSignature) {
      setSubmitError('Please draw or upload the student signature.');
      showToast('Please draw or upload the student signature');
      return;
    }
    if (dateOfJoining > todayLocal) {
      showToast('Joining date cannot be in the future');
      return;
    }

    setSubmitting(true);
    const counselorName = (creditOptionList.length ? creditHr : '') || currentUser?.name || '';

    const studentRecord = {
      studentId: studentId.trim(),
      name: fullName.trim().toUpperCase(),
      fatherName: fatherName.trim(),
      dob,
      phone: phone.trim(),
      whatsappNumber: (whatsappNumber || phone).trim(),
      alternatePhone: (whatsappNumber && whatsappNumber !== phone ? whatsappNumber : '').trim(),
      email: email.trim().toLowerCase(),
      instaId: instaId.trim(),
      location: locationAddress.split(',')[0]?.trim() || branch || 'Coimbatore',
      address: locationAddress.trim(),
      qualification: highestQualification,
      qualTag: QUALIFICATION_GROUPS.find((g) => g.group === 'life')?.options.includes(highestQualification)
        || (!ALL_QUALIFICATIONS.includes(highestQualification) && /pharm|nursing|bsc life/i.test(highestQualification))
        ? 'Life Sci'
        : 'Grad',
      passoutYear,
      collegeCompany,
      source: modeOfSource,
      leadCameFor,
      course,
      branch,
      leadBranch: initialData?.leadBranch || initialData?.branchName || branch,
      mode: courseType,
      batchTiming,
      batchType,
      batchDate: dateOfJoining,
      courseFee: numTotalFee,
      feeOfferDiscount: offerOn ? NEW_YEAR_2027_OFFER.amount : 0,
      feeOfferName: offerOn ? NEW_YEAR_2027_OFFER.name : '',
      feeBeforeOffer: offerOn ? feeBeforeOffer : 0,
      paidAmount: Number(amountPaidNow),
      pendingBalance,
      feeStatus,
      feeAmount: pendingBalance === 0 ? `₹${numTotalFee.toLocaleString('en-IN')}` : `₹${Number(amountPaidNow).toLocaleString('en-IN')} / ₹${numTotalFee.toLocaleString('en-IN')}`,
      paymentPlan,
      nextDueDate,
      examStatus: examBooked,
      examFee: Number(examFeePaid),
      examPaidWithCourseFee: !separateExamTxn,
      examTransactionId: hasExamFee ? (separateExamTxn ? examTransactionId.trim() : transactionId.trim()) : '',
      paymentMethod,
      paymentReference: transactionId.trim(),
      transactionId: transactionId.trim(),
      paymentPayerName: payerName.trim(),
      paymentBank: paymentBank.trim(),
      paymentApp: paymentApp.trim(),
      paymentDateTime: paymentDateTime.trim(),
      paymentProofKey: proofKey,
      hrName: counselorName,
      onboardStatus: '0/7',
      syllabusModule: 'Module 1',
      mockInterview: 'Pending',
      certified: 'Non-certified',
      placementStatus: 'In course',
      statusGroup: 'in_course',
      handoverStatus: 'Ready',
      // Counted on the day the student actually joined, not the day it was entered
      studentSignature,
      registeredAt: dateOfJoining === todayLocal ? new Date().toISOString() : `${dateOfJoining}T12:00:00+05:30`,
      admissionDate: dateOfJoining
    };

    try {
      setSubmitError(null);
      if (onSubmit) {
        await onSubmit(studentRecord);
      }
      showToast(`✓ Admitted ${studentRecord.name} successfully! Saved to CRM.`);
      setTimeout(() => {
        onClose();
      }, 500);
    } catch (err) {
      const errMsg = err?.response?.data?.error || err.message || 'Error saving student';
      setSubmitError(errMsg);
      showToast(`⚠ ${errMsg}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in">
      {/* Toast feedback */}
      {toastMsg && (
        <div className="fixed top-6 right-6 z-[80] bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-2xl border border-teal-400 text-xs font-semibold flex items-center gap-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-teal-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Main Modal Card */}
      <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[95vh] my-auto text-left">
        
        {/* HEADER */}
        <div className="bg-gradient-to-r from-[#009688] via-[#00897b] to-[#00796b] text-white p-6 sm:p-7 relative flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-5 right-5 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-all cursor-pointer text-xs"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>

          {/* ThoughtFlows Logo */}
          <div className="flex justify-center mb-3">
            <div className="bg-white px-4 py-1.5 rounded-2xl shadow-sm flex items-center justify-center">
              <img 
                src={logoImg} 
                alt="ThoughtFlows" 
                className="h-7 sm:h-8 w-auto object-contain"
                onError={(e) => { e.currentTarget.src = '/thoughtflows-logo.png'; }}
              />
            </div>
          </div>

          <h2 className="text-2xl sm:text-3xl font-extrabold text-center tracking-tight">
            Registration Form
          </h2>
        </div>

        {/* SCROLLABLE FORM BODY */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 sm:p-7 space-y-6 text-xs text-slate-800">
          
          {/* Submission Error Alert */}
          {submitError && (
            <div className="p-4 bg-rose-50 border-2 border-rose-300 text-rose-950 text-xs rounded-2xl shadow-sm animate-shake flex items-start gap-3">
              <div className="w-7 h-7 rounded-lg bg-rose-500 text-white flex items-center justify-center flex-shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="space-y-1 flex-1">
                <div className="font-extrabold uppercase tracking-wide text-rose-700 text-[11px]">
                  Duplicate Record / Admission Error
                </div>
                <div className="font-semibold text-rose-900 leading-relaxed text-xs">
                  {submitError}
                </div>
              </div>
            </div>
          )}

          {/* SECTION 1: Personal Details */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
              <div className="w-1.5 h-4 bg-[#00897b] rounded-full" />
              <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
                Personal Details
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  FULL NAME
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Priya Ramesh"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  FATHER'S NAME
                </label>
                <input
                  type="text"
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  placeholder="Father's / Guardian's name"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  PHONE <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPhone(val);
                    if (sameAsMobile) setWhatsappNumber(val);
                  }}
                  placeholder="10-digit mobile or +country code"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1 h-4">
                  <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase">
                    WHATSAPP NUMBER
                  </label>
                  <label className="flex items-center gap-1.5 text-[10.5px] text-slate-500 hover:text-slate-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sameAsMobile}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSameAsMobile(checked);
                        if (checked) setWhatsappNumber(phone);
                      }}
                      className="accent-[#00897b] rounded cursor-pointer"
                    />
                    <span>Same as phone</span>
                  </label>
                </div>
                <input
                  type="tel"
                  value={sameAsMobile ? phone : whatsappNumber}
                  disabled={sameAsMobile}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="WhatsApp mobile number"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  EMAIL
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@gmail.com"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  DATE OF BIRTH
                </label>
                <input
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  LOCATION / ADDRESS
                </label>
                <input
                  type="text"
                  value={locationAddress}
                  onChange={(e) => setLocationAddress(e.target.value)}
                  placeholder="e.g. Saravanampatti, Coimbatore"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  INSTAGRAM ID <span className="text-slate-400 font-normal normal-case">(optional)</span>
                </label>
                <input
                  type="text"
                  value={instaId}
                  onChange={(e) => setInstaId(e.target.value)}
                  placeholder="e.g. @username"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: Education & Background */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
              <div className="w-1.5 h-4 bg-[#00897b] rounded-full" />
              <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
                Education & Background
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 relative z-30">
              <div className="relative z-30">
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  HIGHEST QUALIFICATION
                </label>
                <SearchableSelect
                  value={highestQualification}
                  onChange={setHighestQualification}
                  placeholder="— Select qualification —"
                  searchPlaceholder="Search qualification (e.g. BSc, Nursing, BPharm)..."
                  groups={QUALIFICATION_GROUPS}
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  YEAR OF PASSING
                </label>
                <select
                  value={passoutYear}
                  onChange={(e) => setPassoutYear(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer"
                >
                  <option value="">— Select year —</option>
                  {passoutYear && !PASSOUT_YEARS.includes(String(passoutYear)) && (
                    <option value={passoutYear}>{passoutYear}</option>
                  )}
                  {PASSOUT_YEARS.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 relative z-20">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  COLLEGE / COMPANY
                </label>
                <input
                  type="text"
                  value={collegeCompany}
                  onChange={(e) => setCollegeCompany(e.target.value)}
                  placeholder="e.g. PSG College / TCS"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>

              <div className="relative z-20">
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  MODE OF SOURCE
                </label>
                <SearchableSelect
                  value={modeOfSource}
                  onChange={setModeOfSource}
                  placeholder="— Select mode of source —"
                  searchPlaceholder="Search 32 sources (Google, Referral, WhatsApp...)"
                  groups={LEAD_SOURCE_GROUPS}
                  allowCustom={true}
                />
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                LEAD CAME FOR
              </label>
              <select
                value={leadCameFor}
                onChange={(e) => setLeadCameFor(e.target.value)}
                className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer"
              >
                {leadCameFor && !['Admission', 'Demo Class', 'Course Enquiry', 'Placement Support'].includes(leadCameFor) && (
                  <option value={leadCameFor}>{leadCameFor}</option>
                )}
                <option value="Admission">Admission</option>
                <option value="Demo Class">Demo Class</option>
                <option value="Course Enquiry">Course Enquiry</option>
                <option value="Placement Support">Placement Support</option>
              </select>
            </div>
          </div>


          {/* HR Team Lead / Branch Head: credit the admission to the HR who handled it */}
          {Array.isArray(creditHrOptions) && creditHrOptions.length > 0 && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
              <label className="block text-[10.5px] font-bold font-mono tracking-wider text-indigo-700 uppercase mb-1">
                ADMISSION CREDITED TO (HR) *
              </label>
              <select
                value={creditHr}
                onChange={(e) => setCreditHr(e.target.value)}
                className="w-full bg-white border border-indigo-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-indigo-500 font-semibold cursor-pointer"
              >
                {creditOptionList.map((n) => (
                  <option key={n} value={n}>{n}{n === currentUser?.name ? ' (me)' : ''}</option>
                ))}
              </select>
              <p className="text-[10px] text-indigo-800 mt-1">
                {creditHr && creditHr !== currentUser?.name
                  ? `Counted as ${creditHr}'s admission — recorded as entered by you (e.g. ${creditHr} is on leave).`
                  : 'Pick the HR who handled this enquiry if they are on leave or not logged in today.'}
              </p>
            </div>
          )}

          {/* SECTION 3: Course Selection */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
              <div className="w-1.5 h-4 bg-[#00897b] rounded-full" />
              <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
                Course Selection
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  COURSE
                </label>
                <select
                  value={course}
                  onChange={(e) => setCourse(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  <option value="">— Select course —</option>
                  {course && !allCourseValues.includes(course) && (
                    <option value={course}>{course}</option>
                  )}
                  <optgroup label="Popular Quick Picks">
                    <option value="CPC - Certified Professional Coder">CPC - Certified Professional Coder (C)</option>
                    <option value="CPC">CPC</option>
                    <option value="AMCT Beginner (Classroom)">AMCT Beginner (Classroom)</option>
                    <option value="AMCT Beginner (Online)">AMCT Beginner (Online)</option>
                    <option value="AMCT">AMCT</option>
                  </optgroup>
                  <optgroup label="AMCT Certification Programmes">
                    <option value="AMCT Beginner (Classroom)">AMCT Beginner (Classroom)</option>
                    <option value="AMCT Beginner (Online)">AMCT Beginner (Online)</option>
                    <option value="AMCT Intermediate (Classroom)">AMCT Intermediate (Classroom)</option>
                    <option value="AMCT Intermediate (Online)">AMCT Intermediate (Online)</option>
                    <option value="AMCT Advanced (Classroom)">AMCT Advanced (Classroom)</option>
                    <option value="AMCT Advanced (Online)">AMCT Advanced (Online)</option>
                    <option value="AMCT - Advanced Medical Coding">AMCT - Advanced Medical Coding (A)</option>
                    <option value="AMCT Beginner">AMCT Beginner (AB)</option>
                    <option value="AMCT Intermediate">AMCT Intermediate (AI)</option>
                    <option value="AMCT Advanced">AMCT Advanced (AA)</option>
                  </optgroup>
                  <optgroup label="AAPC Certifications">
                    <option value="CPC - Certified Professional Coder">CPC - Certified Professional Coder (C)</option>
                    <option value="CIC - Certified Inpatient Coder">CIC - Certified Inpatient Coder (E)</option>
                    <option value="CPMA - Certified Professional Medical Auditor">CPMA - Certified Professional Medical Auditor (P)</option>
                    <option value="COC - Certified Outpatient Coder">COC - Certified Outpatient Coder (B)</option>
                    <option value="CRC - Certified Risk Adjustment Coder">CRC - Certified Risk Adjustment Coder (R)</option>
                    <option value="CPB - Certified Professional Biller">CPB - Certified Professional Biller (PB)</option>
                    <option value="CEDC - Certified Emergency Department Coder">CEDC - Certified Emergency Department Coder (EDC)</option>
                    <option value="CEMC - Certified Evaluation and Management Coder">CEMC - Certified Evaluation and Management Coder (CN)</option>
                    <option value="CDEO - Certified Documentation Expert Outpatient">CDEO - Certified Documentation Expert Outpatient (CDO)</option>
                    <option value="CDEI - Certified Documentation Expert Inpatient">CDEI - Certified Documentation Expert Inpatient (CDEI)</option>
                    <option value="CPPM - Certified Physician Practice Manager">CPPM - Certified Physician Practice Manager (PPM)</option>
                    <option value="CIRCC - Certified Interventional Radiology & Cardiovascular Coder">CIRCC - Certified Interventional Radiology & Cardiovascular Coder (CIR)</option>
                  </optgroup>
                  <optgroup label="Speciality Tracks">
                    <option value="Surgery - Specialty Surgery Coding">Surgery - Specialty Surgery Coding (Y)</option>
                    <option value="ED - Emergency Department Coding">ED - Emergency Department Coding (D)</option>
                    <option value="EM - Evaluation and Management Coding">EM - Evaluation and Management Coding (N)</option>
                    <option value="Radiology - Radiology Coding">Radiology - Radiology Coding (RD)</option>
                    <option value="Anesthesia - Anesthesia Coding">Anesthesia - Anesthesia Coding (AN)</option>
                    <option value="IP DRG - Inpatient DRG Coding">IP DRG - Inpatient DRG Coding (I)</option>
                    <option value="HCC - Risk Adjustment Coding">HCC - Risk Adjustment Coding (H)</option>
                    <option value="IVR - Interventional Radiology Coding">IVR - Interventional Radiology Coding (IVR)</option>
                    <option value="CDI - Clinical Documentation Improvement">CDI - Clinical Documentation Improvement (CDI)</option>
                  </optgroup>
                  <optgroup label="AHIMA & HIMAA Certifications">
                    <option value="CCS - Certified Coding Specialist">CCS - Certified Coding Specialist (S)</option>
                    <option value="CCS-P - Certified Coding Specialist – Physician-based">CCS-P - Certified Coding Specialist – Physician-based (CSP)</option>
                    <option value="RHIA - Registered Health Information Administrator">RHIA - Registered Health Information Administrator (RIA)</option>
                    <option value="RHIT - Registered Health Information Technician">RHIT - Registered Health Information Technician (RIT)</option>
                    <option value="CCC - Certified Clinical Coder">CCC - Certified Clinical Coder (CCC)</option>
                    <option value="HIM - Health Information Management">HIM - Health Information Management (HIM)</option>
                  </optgroup>
                  <optgroup label="Foundation & Other Tracks">
                    <option value="CPC Crash Course">CPC Crash Course (F)</option>
                    <option value="CPT Coding">CPT Coding (T)</option>
                    <option value="ICD-10 Coding">ICD-10 Coding (Z)</option>
                    <option value="Anatomy & Physiology">Anatomy & Physiology (O)</option>
                  </optgroup>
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
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  BRANCH
                </label>
                <select
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  <option value="">— Select branch —</option>
                  <option value="Not Mentioned">Not Mentioned</option>
                  {branch && !allBranchValues.includes(branch) && (
                    <option value={branch}>{branch}</option>
                  )}
                  <optgroup label="🏢 Centers & Branches">
                    {ALL_BRANCH_OPTIONS.filter((b) => b.value !== 'Not Mentioned').map((b) => (
                      <option key={b.value} value={b.value}>
                        {b.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="📍 Master Branch Codes">
                    {Object.entries(BRANCH_MAP).map(([bCode, bName]) => (
                      <option key={bCode} value={bName}>
                        {bName} ({bCode})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  COURSE TYPE
                </label>
                <select
                  value={courseType}
                  onChange={(e) => setCourseType(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  {courseType && !['Online', 'Classroom', 'Offline', 'Hybrid'].includes(courseType) && (
                    <option value={courseType}>{courseType}</option>
                  )}
                  <option value="Online">Online (O)</option>
                  <option value="Classroom">Classroom (C)</option>
                  <option value="Offline">Offline / Classroom (C)</option>
                  <option value="Hybrid">Hybrid (H)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  BATCH TIMING
                </label>
                <select
                  value={batchTiming}
                  onChange={(e) => setBatchTiming(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  <option value="">— Select timing slot —</option>
                  <option value="Not Mentioned">Not Mentioned</option>
                  {batchTiming && !hasExactBatchTimingOption && (
                    <option value={batchTiming}>Current: {batchTimingText(batchTiming)}</option>
                  )}
                  <optgroup label={`🎯 Available for Selected Course & Branch (${availableSlots.filter((s) => s.label !== 'Not Mentioned').length} Slots)`}>
                    {availableSlots.filter((s) => s.label !== 'Not Mentioned').map((s, idx) => (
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  BATCH TYPE
                </label>
                <select
                  value={batchType}
                  onChange={(e) => setBatchType(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  {batchType && !['Weekdays', 'Weekends', 'Both'].includes(batchType) && (
                    <option value={batchType}>{batchType}</option>
                  )}
                  <option value="Weekdays">Weekdays</option>
                  <option value="Weekends">Weekends</option>
                  <option value="Both">Both (Flexible)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  ADMISSION / JOINING DATE *
                </label>
                <input
                  type="date"
                  required
                  max={todayLocal}
                  value={dateOfJoining}
                  onChange={(e) => setDateOfJoining(e.target.value)}
                  className={`w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono ${dateOfJoining ? 'border-slate-200' : 'border-amber-400 bg-amber-50/60'}`}
                />
                <p className={`text-[10px] mt-1 ${dateOfJoining ? 'text-slate-400' : 'text-amber-700 font-semibold'}`}>
                  {dateOfJoining
                    ? (dateOfJoining === todayLocal ? 'Joined today' : `Will be counted as an admission on ${new Date(`${dateOfJoining}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`)
                    : 'Required — pick the day the student actually joined (today, yesterday or an earlier date)'}
                </p>
              </div>
            </div>
          </div>

          {/* SECTION 4: Fee Payment */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
              <div className="w-1.5 h-4 bg-[#00897b] rounded-full" />
              <h3 className="font-extrabold text-slate-900 text-sm tracking-tight">
                Fee Payment
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  {offerOn ? 'TOTAL COURSE FEE (BEFORE OFFER)' : 'TOTAL COURSE FEE'}
                </label>
                <input
                  type="number"
                  value={totalCourseFee}
                  onChange={(e) => setTotalCourseFee(e.target.value)}
                  placeholder="e.g. 21000"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  AMOUNT PAID NOW
                </label>
                <input
                  type="number"
                  value={amountPaidNow}
                  onChange={(e) => setAmountPaidNow(e.target.value)}
                  placeholder="e.g. 11000"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono font-bold text-emerald-700"
                />
              </div>
            </div>

            <NewYearOfferToggle
              applied={newYearOfferApplied}
              onChange={setNewYearOfferApplied}
              baseFee={feeBeforeOffer}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  PENDING BALANCE
                </label>
                <div className="w-full bg-slate-100/80 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-black font-mono text-slate-800 flex items-center">
                  ₹{pendingBalance.toLocaleString('en-IN')}
                </div>
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  FEE STATUS
                </label>
                <div className={`w-full rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold flex items-center border ${
                  feeStatus === 'Fully Paid'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : feeStatus === 'Part Paid'
                      ? 'bg-amber-100/70 text-amber-900 border-amber-200'
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}>
                  {feeStatus}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  PAYMENT PLAN
                </label>
                <select
                  value={paymentPlan}
                  onChange={(e) => setPaymentPlan(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  {paymentPlan && !['Full Payment', '2 Instalments', '3 Instalments', 'Monthly Plan'].includes(paymentPlan) && (
                    <option value={paymentPlan}>{paymentPlan}</option>
                  )}
                  <option value="Full Payment">Full Payment</option>
                  <option value="2 Instalments">2 Instalments</option>
                  <option value="3 Instalments">3 Instalments</option>
                  <option value="Monthly Plan">Monthly Plan</option>
                </select>
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  NEXT DUE DATE
                </label>
                <input
                  type="date"
                  value={nextDueDate}
                  onChange={(e) => setNextDueDate(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  EXAM BOOKED
                </label>
                <select
                  value={examBooked}
                  onChange={(e) => setExamBooked(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  {examBooked && !['Not Booked', 'AAPC CPC Booked', 'Exam Scheduled'].includes(examBooked) && (
                    <option value={examBooked}>{examBooked}</option>
                  )}
                  <option value="Not Booked">Not Booked</option>
                  <option value="AAPC CPC Booked">AAPC CPC Booked</option>
                  <option value="Exam Scheduled">Exam Scheduled</option>
                </select>
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  EXAM FEE PAID (₹)
                </label>
                <input
                  type="text"
                  value={examFeePaid}
                  onChange={(e) => setExamFeePaid(e.target.value)}
                  placeholder="e.g. 0"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono"
                />
              </div>
            </div>

            {hasExamFee && (
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  HOW WAS THE EXAM FEE PAID?
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { together: true, label: 'Together with course fee', hint: 'One transaction ID' },
                    { together: false, label: 'Separately', hint: 'Separate transaction IDs' }
                  ].map((opt) => {
                    const active = examPaidTogether === opt.together;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setExamPaidTogether(opt.together)}
                        className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'border-2 border-[#00897b] bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-slate-50/70 hover:border-teal-300 text-slate-700'
                        }`}
                      >
                        <div className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                          {active && <Check className="w-3.5 h-3.5 text-[#00897b]" />}
                          {opt.label}
                        </div>
                        <div className="text-[10.5px] text-slate-500 font-mono">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Payment screenshot → auto-read */}
            <div
              tabIndex={0}
              onPaste={(e) => { const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); readProof(f); } }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])].find((x) => /^image\//.test(x.type)); if (f) readProof(f); }}
              className="rounded-2xl border-2 border-dashed border-teal-300 bg-teal-50/40 p-3.5 outline-none focus:border-[#00897b]"
            >
              <div className="flex flex-wrap items-center gap-3">
                {proofPreview ? (
                  <img src={proofPreview} alt="Payment screenshot" className="w-16 h-20 object-cover rounded-lg border border-slate-200 bg-white" />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-white border border-teal-200 flex items-center justify-center text-teal-700"><ScanText className="w-6 h-6" /></div>
                )}
                <div className="flex-1 min-w-[180px]">
                  <div className="text-xs sm:text-sm font-bold text-slate-900">Upload payment screenshot</div>
                  <div className="text-[11px] text-slate-500">Transaction ID, payer name, bank / app and amount are filled in automatically. Drag, paste (Ctrl+V) or choose a file.</div>
                </div>
                <label className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${proofReading ? 'bg-slate-200 text-slate-500' : 'bg-[#00897b] hover:bg-[#00796b] text-white'}`}>
                  {proofReading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                  {proofReading ? 'Reading…' : proofPreview ? 'Change screenshot' : 'Upload screenshot'}
                  <input type="file" accept="image/*" className="hidden" disabled={proofReading}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; readProof(f); }} />
                </label>
                {proofPreview && !proofReading && <button type="button" onClick={clearProof} className="text-[11px] font-semibold text-slate-500 hover:text-rose-600">Remove</button>}
              </div>

              {proofError && (
                <div className="mt-2.5 flex items-start gap-1.5 text-[11.5px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-2">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{proofError}
                </div>
              )}
              {proofResult?.fields && proofResult.fields.isPaymentProof !== false && (() => {
                const f = proofResult.fields;
                const dup = proofResult.duplicate;
                const paid = Number(amountPaidNow) || 0;
                const amountDiffers = f.amount > 0 && paid > 0 && Math.abs(f.amount - paid) >= 1;
                return (
                  <div className="mt-2.5 space-y-1.5">
                    {dup && (
                      <div className="flex items-start gap-1.5 text-[11.5px] font-bold text-rose-800 bg-rose-100 border border-rose-300 rounded-lg px-2.5 py-2">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        This transaction ID is already used for {dup.name}{dup.studentId ? ` (${dup.studentId})` : ''}{dup.course ? ` · ${dup.course}` : ''}{dup.hrName ? ` · HR ${dup.hrName}` : ''}. Check before saving.
                      </div>
                    )}
                    {['FAILED', 'PENDING'].includes(f.status) && (
                      <div className="flex items-start gap-1.5 text-[11.5px] font-bold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-2">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />The screenshot shows the payment as {f.status === 'FAILED' ? 'FAILED' : 'PENDING'}. Confirm the money is received before admitting.
                      </div>
                    )}
                    {amountDiffers && (
                      <div className="flex items-start gap-1.5 text-[11.5px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        Screenshot amount is ₹{f.amount.toLocaleString('en-IN')} but Amount Paid Now is ₹{paid.toLocaleString('en-IN')}.
                        <button type="button" onClick={() => setAmountPaidNow(String(f.amount))} className="ml-1 underline font-bold">Use ₹{f.amount.toLocaleString('en-IN')}</button>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {f.amount > 0 && <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-semibold">₹{f.amount.toLocaleString('en-IN')}</span>}
                      {f.status === 'SUCCESS' && <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold">Payment successful</span>}
                      {f.app && <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200">{f.app}</span>}
                      {f.dateTime && <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200">{f.dateTime}</span>}
                      {f.payeeName && <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200">To: {f.payeeName}</span>}
                      {f.payerAccount && <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-mono">{f.payerAccount}</span>}
                    </div>
                    {(f.otherIds || []).length > 0 && (
                      <div className="text-[11px] text-slate-600">
                        Other IDs on the screenshot (click to use):{' '}
                        {f.otherIds.map((x) => (
                          <button key={x.value} type="button" onClick={() => setTransactionId(x.value)} className="mr-1.5 underline decoration-dotted font-mono" title={x.label}>{x.label}: {x.value}</button>
                        ))}
                      </div>
                    )}
                    {f.note && <div className="text-[11px] text-slate-500 italic">{f.note}</div>}
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  PAYMENT METHOD
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all cursor-pointer font-medium"
                >
                  {paymentMethod && !['UPI / GPay / PhonePe', 'Net Banking / NEFT', 'Credit / Debit Card', 'Cash at Branch'].includes(paymentMethod) && (
                    <option value={paymentMethod}>{paymentMethod}</option>
                  )}
                  <option value="UPI / GPay / PhonePe">UPI / GPay / PhonePe</option>
                  <option value="Net Banking / NEFT">Net Banking / NEFT</option>
                  <option value="Credit / Debit Card">Credit / Debit Card</option>
                  <option value="Cash at Branch">Cash at Branch</option>
                </select>
              </div>

              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  {separateExamTxn
                    ? 'COURSE FEE TRANSACTION ID / UTR'
                    : hasExamFee
                      ? 'TRANSACTION ID (COURSE + EXAM FEE)'
                      : 'TRANSACTION ID / UPI REF / UTR'}
                </label>
                <input
                  type="text"
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  placeholder="e.g. 428190384721 or IMPS..."
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  PAID BY (NAME)
                </label>
                <input
                  type="text"
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  placeholder="Name on the payment (student / parent)"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                  BANK / APP
                </label>
                <input
                  type="text"
                  value={[paymentBank, paymentApp].filter(Boolean).join(' · ')}
                  onChange={(e) => { setPaymentBank(e.target.value); setPaymentApp(''); }}
                  placeholder="e.g. State Bank of India · Google Pay"
                  className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all"
                />
              </div>
            </div>

            {separateExamTxn && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="hidden sm:block" />
                <div>
                  <label className="block text-[10.5px] font-bold font-mono tracking-wider text-slate-500 uppercase mb-1">
                    EXAM FEE TRANSACTION ID / UTR
                  </label>
                  <input
                    type="text"
                    value={examTransactionId}
                    onChange={(e) => setExamTransactionId(e.target.value)}
                    placeholder="e.g. 428190384999"
                    className="w-full bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-[#00897b] transition-all font-mono"
                  />
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-400 font-mono pt-1 leading-relaxed">
              Pending balance & status update automatically. This fee record flows to the CRM and shows on the HR Head & Branch Manager dashboards.
            </p>
          </div>

          {/* SECTION 5: Auto-Generated Student ID Box */}
          <div className="bg-gradient-to-br from-[#f0faf8] via-[#e6f7f5] to-[#def5f2] border-2 border-teal-400/90 rounded-2xl sm:rounded-3xl p-5 sm:p-6 space-y-3.5 shadow-sm">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-teal-900">
                  Student ID (Auto-Generated from Details)
                </span>
                <span className="bg-teal-100/90 text-teal-800 text-[10px] font-bold px-2 py-0.5 rounded-full border border-teal-300">
                  Live Sync
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowIdControls(!showIdControls)}
                  className="text-[11px] font-bold text-teal-700 hover:text-teal-900 bg-white/90 hover:bg-white px-2.5 py-1 rounded-lg border border-teal-200 transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                >
                  <Sparkles className="w-3 h-3 text-teal-600" />
                  <span>{showIdControls ? 'Hide Controls' : 'Fine-Tune ID'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(studentId);
                    setCopiedId(true);
                    setTimeout(() => setCopiedId(false), 2000);
                  }}
                  className="text-[11px] font-bold text-teal-700 hover:text-teal-900 bg-white/90 hover:bg-white px-2.5 py-1 rounded-lg border border-teal-200 transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                  title="Copy Student ID"
                >
                  {copiedId ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600 stroke-[3]" />
                      <span className="text-emerald-700">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Large Typography ID */}
            <div className="flex items-center justify-center font-mono font-black tracking-wider text-3xl sm:text-4xl py-1">
              <span className="text-slate-900">{currentIdDetails.companyPrefix}</span>
              <span className="text-teal-600">{currentIdDetails.middleCode}</span>
              <span className="bg-amber-100/90 text-amber-700 px-2.5 py-0.5 rounded-xl ml-1 shadow-xs border border-amber-300/80">
                {currentIdDetails.serial}
              </span>
            </div>

            {/* Breakdown Subtitle with dot separators */}
            <div className="text-[11px] font-mono text-slate-600 text-center flex items-center justify-center flex-wrap gap-x-1.5 gap-y-0.5">
              <span>{currentIdDetails.companyPrefix}</span>
              <span>·</span>
              <span className="text-teal-800 font-bold">{currentIdDetails.branchName} ({currentIdDetails.branchCode})</span>
              <span>·</span>
              <span className="text-teal-800 font-bold">{currentIdDetails.courseName.split(' - ')[0]} ({currentIdDetails.courseCode})</span>
              <span>·</span>
              <span className="text-teal-800 font-bold">{currentIdDetails.typeName} ({currentIdDetails.typeCode})</span>
              <span>·</span>
              <span className="text-teal-800 font-bold">{currentIdDetails.monthName} ({currentIdDetails.monthCode})</span>
              <span>·</span>
              <span className="text-teal-800 font-bold">{currentIdDetails.yearVal} ({currentIdDetails.yearCode})</span>
              <span>·</span>
              <span>Serial <strong className="text-slate-900 font-bold bg-white px-1.5 py-0.5 rounded border border-slate-200">{currentIdDetails.serial}</strong></span>
            </div>

            {/* Fine-Tuning Controls (Collapsible) */}
            {showIdControls && (
              <div className="mt-3 pt-3 border-t border-teal-200/70 grid grid-cols-1 sm:grid-cols-3 gap-3 animate-in fade-in">
                <div>
                  <label className="block text-[10px] font-mono font-bold text-teal-800 uppercase mb-1">
                    Month Code
                  </label>
                  <select
                    value={customMonth || currentIdDetails.monthCode}
                    onChange={(e) => setCustomMonth(e.target.value)}
                    className="w-full bg-white border border-teal-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-teal-500 font-sans cursor-pointer"
                  >
                    {Object.entries(MONTH_MAP).map(([code, mName]) => (
                      <option key={code} value={code}>
                        {code} - {mName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono font-bold text-teal-800 uppercase mb-1">
                    Year Code
                  </label>
                  <select
                    value={customYear || currentIdDetails.yearCode}
                    onChange={(e) => setCustomYear(e.target.value)}
                    className="w-full bg-white border border-teal-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-teal-500 font-sans cursor-pointer"
                  >
                    {Object.entries(YEAR_MAP).map(([code, yVal]) => (
                      <option key={code} value={code}>
                        {code} - {yVal}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] font-mono font-bold text-teal-800 uppercase">
                      Serial Number
                    </label>
                    {(customSerial || customMonth || customYear) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomMonth('');
                          setCustomYear('');
                          setCustomSerial('');
                        }}
                        className="text-[9.5px] text-teal-700 hover:underline cursor-pointer flex items-center gap-0.5"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={customSerial || currentIdDetails.serial}
                    onChange={(e) => setCustomSerial(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="001"
                    className="w-full bg-white border border-teal-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-teal-500 font-mono font-bold"
                  />
                </div>
              </div>
            )}

            <div className="text-[10px] font-mono text-teal-700/80 pt-1 text-center">
              💡 ID updates automatically when you change Branch, Course, Type, or Joining Date. Serial is auto-calculated from {allStudents.length} admitted students.
            </div>
          </div>

          {/* STUDENT DIGITAL / UPLOADED SIGNATURE */}
          <SignaturePadInput
            value={studentSignature}
            onChange={setStudentSignature}
            label="Student Digital Signature (or Upload)"
            required
          />

          {/* SECTION 6: Sticky Bottom Submit Bar */}
          <div className="pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-100">
              <div className="space-y-1.5 flex-1">
                <div className="text-xs font-mono text-slate-500">
                  Ready to admit · all sections complete
                </div>
                <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                  <div className="bg-[#00897b] h-full w-full rounded-full transition-all" />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="bg-[#00897b] hover:bg-[#00796b] disabled:opacity-50 text-white font-black text-xs sm:text-sm px-6 py-3.5 rounded-2xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2.5 cursor-pointer flex-shrink-0"
              >
                <span className="flex items-center gap-1.5">
                  <span>✓ Admit Student & Save to CRM</span>
                </span>
                <ArrowRight className="w-4 h-4 stroke-[3]" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
