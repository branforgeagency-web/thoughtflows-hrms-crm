import React, { useState, useEffect, useMemo } from 'react';
import { X, Save, IndianRupee, BookOpen, Calendar, User, Sparkles, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import { saveReceiptDates, updateStudent } from '../services/api';
import { COURSE_CATEGORIES } from '../constants/courses';
import FeeBalancePayment from './FeeBalancePayment';
import NewYearOfferToggle from './NewYearOfferToggle';
import { NEW_YEAR_2027_OFFER, isOfferActive } from '../constants/feeOffers';

const TODAY = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // India
const dayOf = (v) => {
  if (!v || /^\d{4}-\d{2}-\d{2}$/.test(v)) return v || '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
};
// The payments whose date can be corrected (not corrections, refunds or cancelled receipts)
const paymentsOf = (st) => (Array.isArray(st?.receipts) ? st.receipts : [])
  .map((r, i) => ({ i, no: r.receiptNo || '', label: r.label || `Payment ${i + 1}`, amount: Number(r.amount) || 0, mode: r.mode || '', day: dayOf(r.date || r.at), skip: Boolean(r.refund || r.correction || r.cancelledBy) }))
  .filter((r) => !r.skip);

export default function EditStudentFeeModal(props) {
  if (!props.isOpen || !props.student) return null;
  return <EditStudentFeeModalContent {...props} />;
}

function EditStudentFeeModalContent({ isOpen, onClose, student, courseRates = [], onSave }) {

  const studentIdentifier = student._id || student.id || student.studentId;

  const [name, setName] = useState(student.name || '');
  const [course, setCourse] = useState(student.course || 'CPC');
  const hadOffer = Number(student.feeOfferDiscount) > 0;
  const feeInputOf = (st) => (Number(st.feeOfferDiscount) > 0 && Number(st.feeBeforeOffer) > 0
    ? st.feeBeforeOffer
    : (st.courseFee !== undefined && st.courseFee !== null ? st.courseFee : ''));
  const [courseFee, setCourseFee] = useState(feeInputOf(student));
  const [offerApplied, setOfferApplied] = useState(hadOffer);
  const [examFee, setExamFee] = useState(student.examFee !== undefined && student.examFee !== null ? student.examFee : '');
  const [nextDueDate, setNextDueDate] = useState(student.nextDueDate || '');
  const [paymentPlan, setPaymentPlan] = useState(student.paymentPlan || 'Full Payment');
  const [hrName, setHrName] = useState(student.hrName || student.counsellor || '');
  const [notes, setNotes] = useState(student.notes || student.feeNote || '');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  // Sync state when student prop changes
  useEffect(() => {
    if (student) {
      setName(student.name || '');
      setCourse(student.course || 'CPC');
      setCourseFee(feeInputOf(student));
      setOfferApplied(Number(student.feeOfferDiscount) > 0);
      setExamFee(student.examFee !== undefined && student.examFee !== null ? student.examFee : '');
      setNextDueDate(student.nextDueDate || '');
      setPaymentPlan(student.paymentPlan || 'Full Payment');
      setHrName(student.hrName || student.counsellor || '');
      setNotes(student.notes || student.feeNote || '');
      setErrorMsg(null);
    }
  }, [student]);

  // When course changes, allow picking rate from courseRates catalog
  const handleCourseChange = (newCourse) => {
    setCourse(newCourse);
    const clean = (newCourse || '').toUpperCase();
    const matchedRate = courseRates.find(
      cr => {
        const code = (cr.code || '').toUpperCase();
        const name = (cr.name || '').toUpperCase();
        return (code && code === clean) ||
               (name && name === clean) ||
               (code && clean.startsWith(code)) ||
               (code && clean.includes(code));
      }
    );
    if (matchedRate) {
      if (matchedRate.courseFee !== undefined && matchedRate.courseFee !== null) {
        setCourseFee(matchedRate.courseFee);
      }
      if (matchedRate.examFee !== undefined && matchedRate.examFee !== null) {
        setExamFee(matchedRate.examFee);
      }
    }
  };

  // Financial calculations — course fee, paid and balance only (exam fee is CCCP's, not shown here)
  // Paid dates: what is saved now, and the dates typed here (by position in the receipts)
  const [payments, setPayments] = useState(() => paymentsOf(student));
  const [paidDates, setPaidDates] = useState({});
  useEffect(() => { setPayments(paymentsOf(student)); setPaidDates({}); }, [student]);
  const changedDates = payments.filter((p) => paidDates[p.i] !== undefined && paidDates[p.i] !== p.day);

  const [livePaid, setLivePaid] = useState(Number(student.paidAmount) || 0);
  useEffect(() => { setLivePaid(Number(student.paidAmount) || 0); }, [student]);
  const paidAmount = livePaid;
  // Course Fee input = normal fee; with the offer ticked the agreed fee is that minus the offer
  const offerAmount = hadOffer ? Number(student.feeOfferDiscount) : NEW_YEAR_2027_OFFER.amount;
  const feeBeforeOfferNum = Number(courseFee) || 0;
  const offerOn = offerApplied && (hadOffer || isOfferActive(NEW_YEAR_2027_OFFER)) && feeBeforeOfferNum > 0;
  const courseFeeNum = offerOn ? Math.max(0, feeBeforeOfferNum - offerAmount) : feeBeforeOfferNum;
  const remainingBalance = Math.max(0, courseFeeNum - paidAmount);
  // Balance the server will check a payment against (the saved course fee)
  const [savedFee, setSavedFee] = useState(Number(student.courseFee) || 0);
  useEffect(() => { setSavedFee(Number(student.courseFee) || 0); }, [student]);
  const savedBalance = Math.max(0, savedFee - paidAmount);
  const feeEdited = courseFee !== '' && courseFeeNum !== savedFee;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(null);

    if (courseFee === '' || isNaN(courseFeeNum) || courseFeeNum < 0) {
      setErrorMsg('Please enter a valid course fee (₹)');
      return;
    }

    if (changedDates.some((p) => !paidDates[p.i])) {
      setErrorMsg('Please enter the paid date');
      return;
    }

    setSaving(true);
    try {
      if (changedDates.length) {
        const moved = await saveReceiptDates(studentIdentifier, changedDates.map((p) => ({ i: p.i, no: p.no, date: paidDates[p.i] })));
        setPayments(paymentsOf(moved));
        setPaidDates({});
        if (onSave) onSave(moved);
      }
      const payload = {
        name: name.trim().toUpperCase(),
        course,
        courseFee: courseFeeNum,
        feeOfferDiscount: offerOn ? offerAmount : 0,
        feeOfferName: offerOn ? (student.feeOfferName || NEW_YEAR_2027_OFFER.name) : '',
        feeBeforeOffer: offerOn ? feeBeforeOfferNum : 0,
        nextDueDate,
        paymentPlan,
        hrName: hrName.trim(),
        notes: notes.trim()
      };

      const updated = await updateStudent(studentIdentifier, payload);

      showToast(`✓ Fee details updated for ${updated.name || name}`);
      if (onSave) {
        onSave(updated);
      }
      setTimeout(() => {
        onClose();
      }, 400);
    } catch (err) {
      console.error('Failed to update student fee record:', err);
      setErrorMsg(err.response?.data?.error || err.message || 'Could not save student fee record');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in">
      {/* Toast */}
      {toastMsg && (
        <div className="fixed top-6 right-6 z-[70] bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-2xl border border-teal-400 text-xs font-semibold flex items-center gap-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-teal-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Modal Card */}
      <div className="bg-white rounded-[28px] max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh] my-auto text-left animate-in zoom-in-95 font-sans">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0e6977] via-[#0a4f5a] to-[#083b43] text-white p-5 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shadow-inner">
              <IndianRupee className="w-5 h-5 text-teal-200" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-white flex items-center gap-2">
                <span>Edit Student Fee Record</span>
              </h3>
              <p className="text-xs text-teal-100 font-mono mt-0.5 flex items-center gap-2">
                <span>{student.name}</span>
                <span>·</span>
                <span className="font-bold bg-white/20 px-2 py-0.2 rounded-md">{student.studentId}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition-all cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Financial Snapshot Strip */}
        <div className="bg-slate-50 border-b border-slate-200 p-3.5 grid grid-cols-3 gap-2 text-center text-xs">
          <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
            <div className="text-slate-400 font-bold text-[10px] uppercase">Agreed Fee</div>
            <div className="font-mono font-black text-slate-800 text-sm mt-0.5">
              ₹{courseFeeNum.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="bg-emerald-50 p-2 rounded-xl border border-emerald-200 shadow-2xs">
            <div className="text-emerald-700 font-bold text-[10px] uppercase">Paid So Far</div>
            <div className="font-mono font-black text-emerald-800 text-sm mt-0.5">
              ₹{paidAmount.toLocaleString('en-IN')}
            </div>
          </div>
          <div className={`p-2 rounded-xl border shadow-2xs ${remainingBalance > 0 ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}`}>
            <div className={`font-bold text-[10px] uppercase ${remainingBalance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>Balance</div>
            <div className={`font-mono font-black text-sm mt-0.5 ${remainingBalance > 0 ? 'text-amber-800' : 'text-emerald-800'}`}>
              {remainingBalance > 0 ? `₹${remainingBalance.toLocaleString('en-IN')}` : 'Cleared ✓'}
            </div>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 overflow-y-auto space-y-4 text-xs">
          
          {/* Student Name */}
          <div>
            <label className="block text-[10.5px] font-mono font-bold text-slate-500 uppercase mb-1">
              Student Full Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 font-bold outline-none focus:border-[#0e6977] focus:bg-white text-xs"
            />
          </div>

          {/* Enrolled Course */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[10.5px] font-mono font-bold text-slate-500 uppercase">
                Enrolled Course
              </label>
              <span className="text-[10px] text-teal-700 font-bold">Auto-updates standard fees</span>
            </div>
            <select
              value={course}
              onChange={(e) => handleCourseChange(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 hover:border-[#0e6977] rounded-xl px-3 py-2.5 text-slate-900 font-bold outline-none focus:border-[#0e6977] focus:bg-white text-xs cursor-pointer"
            >
              {/* Fallback option if custom course */}
              {course && !COURSE_CATEGORIES.some(cat => cat.courses?.some(c => c.name === course || c.code === course || (c.code === c.name ? c.name : `${c.code} - ${c.name}`) === course)) && (
                <option value={course}>{course}</option>
              )}
              {COURSE_CATEGORIES.map((cat) => (
                <optgroup key={cat.category} label={cat.title}>
                  {cat.courses?.map((c) => {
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

          {/* Course Fee */}
          <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-1">
            <label className="block text-[10.5px] font-mono font-black text-emerald-900 uppercase">
              {offerOn ? 'Course Fee before offer (₹) *' : 'Course Fee (₹) *'}
            </label>
            <input
              type="number"
              required
              min="0"
              value={courseFee}
              onChange={(e) => setCourseFee(e.target.value)}
              placeholder="e.g. 21000"
              className="w-full bg-white border border-emerald-300 focus:border-emerald-600 rounded-xl px-3 py-2 text-emerald-950 font-mono font-black text-xs outline-none shadow-2xs"
            />
            <p className="text-[10px] text-emerald-700">{offerOn ? `Agreed fee after the offer: ₹${courseFeeNum.toLocaleString('en-IN')} — the balance is this minus what is paid.` : 'Agreed course fee — the balance is this minus what is paid.'}</p>
          </div>

          <NewYearOfferToggle
            applied={offerApplied}
            onChange={setOfferApplied}
            baseFee={feeBeforeOfferNum}
            alreadyApplied={hadOffer}
          />

          {/* Pay the balance fee (records a receipt) */}
          <FeeBalancePayment
            student={student}
            balance={feeEdited ? Math.max(0, courseFeeNum - paidAmount) : savedBalance}
            beforePay={feeEdited ? async () => {
              const saved = await updateStudent(studentIdentifier, {
                courseFee: courseFeeNum,
                feeOfferDiscount: offerOn ? offerAmount : 0,
                feeOfferName: offerOn ? (student.feeOfferName || NEW_YEAR_2027_OFFER.name) : '',
                feeBeforeOffer: offerOn ? feeBeforeOfferNum : 0
              });
              setSavedFee(Number(saved?.courseFee ?? courseFeeNum) || 0);
            } : undefined}
            onPaid={(updated) => {
              if (updated) {
                if (updated.courseFee !== undefined) setSavedFee(Number(updated.courseFee) || 0);
                setLivePaid(Number(updated.paidAmount) || 0);
                if (Array.isArray(updated.receipts)) setPayments(paymentsOf(updated));
                if (updated.nextDueDate !== undefined) setNextDueDate(updated.nextDueDate || '');
                if (onSave) onSave(updated);
              }
            }}
          />
          {feeEdited && (
            <p className="text-[10px] text-amber-700 font-semibold -mt-2">Course fee changed — it is saved with “Update Fee Record”, or straight away when you save a balance payment above.</p>
          )}

          {/* Paid date of each payment */}
          <div>
            <div className="text-[10.5px] font-mono font-bold text-slate-500 uppercase mb-1">Paid Date</div>
            {payments.length ? (
              <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100">
                {payments.map((p) => (
                  <label key={p.i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <span className="min-w-0 flex-1 basis-40">
                      <span className="block font-bold text-slate-900">₹{p.amount.toLocaleString('en-IN')}{p.mode && <span className="font-semibold text-slate-500"> · {p.mode}</span>}</span>
                      <span className="block text-[11px] text-slate-500 truncate">{p.label}</span>
                    </span>
                    <input
                      type="date"
                      max={TODAY()}
                      aria-label={`Paid date of ₹${p.amount.toLocaleString('en-IN')}`}
                      value={paidDates[p.i] ?? p.day}
                      onChange={(e) => setPaidDates((d) => ({ ...d, [p.i]: e.target.value }))}
                      className={`bg-slate-50 border rounded-xl px-3 py-2 text-slate-900 font-mono outline-none focus:border-[#0e6977] focus:bg-white text-xs ${paidDates[p.i] !== undefined && paidDates[p.i] !== p.day ? 'border-amber-400' : 'border-slate-200'}`}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">{paidAmount > 0 ? 'This student has a paid amount but no payment receipt, so there is no paid date to change.' : 'No payment recorded yet.'}</p>
            )}
            {changedDates.length > 0 && <p className="text-[10px] text-amber-700 font-semibold mt-1">Saved with “Update Fee Record”. Fee collection reports will count the payment on the new date.</p>}
          </div>

          {/* Payment Plan & Next Due Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10.5px] font-mono font-bold text-slate-500 uppercase mb-1">
                Payment Plan
              </label>
              <select
                value={paymentPlan}
                onChange={(e) => setPaymentPlan(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 font-semibold outline-none focus:border-[#0e6977] focus:bg-white text-xs cursor-pointer"
              >
                <option value="Full Payment">Full Payment</option>
                <option value="2 Installments">2 Installments</option>
                <option value="3 Installments">3 Installments</option>
                <option value="4 Installments">4 Installments</option>
                <option value="Custom EMI">Custom EMI / Installment</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-mono font-bold text-slate-500 uppercase mb-1">
                Next Due Date
              </label>
              <input
                type="date"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono outline-none focus:border-[#0e6977] focus:bg-white text-xs"
              />
            </div>
          </div>

          {/* Counsellor */}
          <div>
            <label className="block text-[10.5px] font-mono font-bold text-slate-500 uppercase mb-1">
              Counsellor / Admitted HR
            </label>
            <input
              type="text"
              value={hrName}
              onChange={(e) => setHrName(e.target.value)}
              placeholder="e.g. Priyadharshini"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 font-semibold outline-none focus:border-[#0e6977] focus:bg-white text-xs"
            />
          </div>

          {/* Discussion Notes */}
          <div>
            <label className="block text-[10.5px] font-mono font-bold text-slate-500 uppercase mb-1">
              Fee & Payment Discussion Notes
            </label>
            <textarea
              rows="2"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Special concession agreed, paying 2nd installment on 15th..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 outline-none focus:border-[#0e6977] focus:bg-white text-xs leading-relaxed"
            />
          </div>

          {/* Buttons */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-[#0e6977] hover:bg-[#00796b] text-white font-extrabold text-xs shadow-md transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{saving ? 'Updating…' : 'Update Fee Record'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
