// How the CCCP pages read a student record. The exam stage rules are mirrored in
// server/src/routes/cccpStudents.js (EXAM_STAGE) — change both together.
// Readiness comes from the Training dashboard (tests + attendance + mock +
// trainer scores → Student.readinessScore). Older records fall back to the
// mock-interview text. null = not assessed yet (no invented number).
export const studentReadiness = (st) => {
  if (!st) return null;
  if (typeof st.readinessScore === 'number' && st.readinessScore > 0) return Math.round(st.readinessScore);
  if (typeof st.mockScore === 'number' && st.mockScore > 0) return Math.round(st.mockScore);
  if (st.mockInterview?.includes('/')) return parseInt(st.mockInterview, 10);
  if (st.mockInterview?.includes('Cleared')) return 90;
  if (st.certified?.includes('Certified')) return 95;
  return null;
};
export const trainerSaysReady = (st) => st?.trainerRecommendation === 'Ready' || Boolean(st?.syllabusCompleted) || st?.examApprovalStatus === 'Approved' || st?.examApprovedByTrainer === true;
// ---- Shared data from HR (fees) and Training (progress) shown on the CCCP cells ----
export const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
export const pctOrNull = (v) => (typeof v === 'number' && v > 0 ? Math.round(v) : null);
export const feeBalance = (st) => {
  if (typeof st?.pendingBalance === 'number') return Math.max(0, st.pendingBalance);
  return Math.max(0, (Number(st?.courseFee) || 0) - (Number(st?.paidAmount) || 0));
};
// Trainer's exam go-ahead (Training dashboard → Exam approval)
export const trainerExamApproval = (st) => (st?.examApprovalStatus === 'Approved' || st?.examApprovedByTrainer === true
  ? 'Approved' : st?.examApprovalStatus === 'Declined' ? 'Declined' : 'Pending');
// Exam fee from the HR admission: paid inside the course fee, paid separately, or due
export const examFeeState = (st) => (st?.examTransactionId ? 'Paid' : st?.examPaidWithCourseFee === false ? 'Due' : 'In course fee');

// 'Non-certified' also contains "certified" — match the real thing only
export const isCertified = (st) => /certified/i.test(st?.certified || '') && !/non[\s-]?certified/i.test(st?.certified || '');
export const feePending = (st) => st?.feeStatus === 'Part Paid' || st?.feeStatus === 'Pending';
// One certification stage per student, read from the fields HR / Student portal also write
export const examStageOf = (st) => {
  const ex = String(st?.examStatus || '').toLowerCase();
  if (isCertified(st)) return 'Certified';
  if (/fail|not cleared|retake/.test(ex)) return 'Not Cleared';
  if (/written|appeared|result/.test(ex)) return 'Exam Written';
  // "Not Booked" also contains "booked" — exclude the negative status
  if (/booked|scheduled/.test(ex) && !/not[\s-]?(booked|scheduled)/.test(ex)) return 'Voucher Booked';
  if (feePending(st)) return 'Payment Pending';
  const r = studentReadiness(st);
  if (trainerSaysReady(st) || (r !== null && r >= 80)) return 'Exam-ready';
  return 'Interested';
};
export const courseCodeOf = (st) => String(st?.course || '').split(/[\s—–-]/)[0].trim().toUpperCase() || 'AAPC';
