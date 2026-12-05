// Call types an HR picks when uploading a call recording. The AI scores each type
// with its own scorecard (server/src/utils/callCategories.js holds the scorecards).
export const CALL_CATEGORY_OPTIONS = [
  { key: 'new_enquiry', label: 'New enquiry', emoji: '🆕', hint: 'First call to a fresh lead', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  { key: 'follow_up', label: 'Follow-up', emoji: '🔁', hint: 'Lead counselled before, not joined yet', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { key: 'demo_visit', label: 'Demo / visit', emoji: '🎓', hint: 'Confirm or follow up a demo / branch visit', cls: 'bg-purple-50 text-purple-800 border-purple-200' },
  { key: 'fees_collection', label: 'Fees collection', emoji: '💰', hint: 'Pending fees / instalment from a student', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { key: 'student_support', label: 'Student support', emoji: '🛟', hint: 'Doubts, classes, documents, complaints', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  { key: 'other', label: 'Other', emoji: '📞', hint: 'Any other business call', cls: 'bg-slate-50 text-slate-700 border-slate-200' }
];
export const CALL_CATEGORY = Object.fromEntries(CALL_CATEGORY_OPTIONS.map((c) => [c.key, c]));

// Call type of a saved recording: what the HR picked, else what the AI detected
export const recordingCategory = (rec) => rec?.callCategory || rec?.ai?.category || '';
// True when the AI worked out the call type (the HR did not pick one)
export const categoryByAi = (rec) => rec?.callCategorySource === 'ai' || (!rec?.callCategory && Boolean(rec?.ai?.category));

// Outcome choices on the upload form, per call type
export const OUTCOMES_BY_CATEGORY = {
  new_enquiry: ['Follow-up Needed', 'Demo Booked', 'Branch Visit Booked', 'Will Join', 'Call Back', 'Fee Discussion', 'Not Reachable', 'Not Interested'],
  follow_up: ['Follow-up Needed', 'Will Join', 'Enrolled / Admitted', 'Demo Booked', 'Call Back', 'Still Thinking', 'Joined Elsewhere', 'Not Interested', 'Not Reachable'],
  demo_visit: ['Demo Confirmed', 'Visit Confirmed', 'Rescheduled', 'Attended — Will Join', 'Attended — Thinking', 'No Show', 'Cancelled', 'Not Reachable'],
  fees_collection: ['Paid', 'Payment Promised', 'Part Payment Promised', 'Asked More Time', 'Refused to Pay', 'Fee Dispute', 'Wants to Discontinue', 'Not Reachable'],
  student_support: ['Resolved', 'Escalated', 'Pending', 'Not Resolved', 'Not Reachable'],
  other: ['Done', 'Call Back', 'Pending', 'Not Reachable'],
  '': ['Follow-up Needed', 'Will Join', 'Demo Booked', 'Call Back', 'Enrolled / Admitted', 'Fee Discussion', 'Payment Promised', 'Doubt Clearance', 'Counselling Done', 'Not Reachable', 'Not Interested', 'General Enquiry']
};

export const formatRupees = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
