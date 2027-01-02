import mongoose from 'mongoose';

const demoSchema = new mongoose.Schema({
  candidateName: {
    type: String,
    required: true
  },
  phone: {
    type: String,
    required: true
  },
  email: {
    type: String,
    default: '',
    trim: true,
    lowercase: true
  },
  course: {
    type: String,
    default: ''
  },
  mode: {
    type: String,
    default: 'Online (Live Classroom)'
  },
  preferredDate: {
    type: String,
    default: () => new Date().toISOString().split('T')[0]
  },
  time: {
    type: String,
    default: ''
  },
  timeSlot: {
    type: String,
    default: ''
  },
  // Several possible times given at booking. The Trainer Head fixes one of them
  // (→ timeSlot) with the trainer; until then timeSlot holds the first choice.
  timeSlots: {
    type: [String],
    default: []
  },
  // All languages the student is fine with, as text: "Tamil, English"
  language: {
    type: String,
    default: 'Tamil'
  },
  languages: {
    type: [String],
    default: []
  },
  // Student's selected branch/location - must match the assigned trainer's
  // branchName for a demo notification to be sent (see findEligibleTrainers)
  location: {
    type: String,
    default: ''
  },
  branch: {
    type: String,
    default: ''
  },
  counselor: {
    type: String,
    default: ''
  },
  trainer: {
    type: String,
    default: ''
  },
  trainerMapping: {
    type: String,
    default: ''
  },
  trainerId: {
    type: String,
    default: ''
  },
  trainerRole: {
    type: String,
    default: ''
  },
  expertCourse: {
    type: String,
    default: ''
  },
  isExpertMatched: {
    type: Boolean,
    default: false
  },
  isSpecialty: {
    type: Boolean,
    default: false
  },
  courseType: {
    type: String,
    default: 'fresher' // 'fresher' | 'specialty'
  },
  notificationSentTo: {
    type: String,
    default: ''
  },
  notificationSentToName: {
    type: String,
    default: ''
  },
  notificationSentAt: {
    type: Date,
    default: null
  },
  notificationRead: {
    type: Boolean,
    default: false
  },
  isExperienced: {
    type: Boolean,
    default: false
  },
  shiftTiming: {
    type: String,
    default: ''
  },
  hasConflict: {
    type: Boolean,
    default: false
  },
  conflictReason: {
    type: String,
    default: ''
  },
  notificationSent: {
    type: Boolean,
    default: false
  },
  notificationBlockReason: {
    type: String,
    default: ''
  },
  // All trainers that satisfied every matching condition (language, location,
  // free at the slot, marked demo-experienced, active) and were notified
  notifiedTrainerIds: {
    type: [String],
    default: []
  },
  notifiedTrainerNames: {
    type: [String],
    default: []
  },
  // Populated when zero trainers matched, explaining why nobody was notified
  noEligibleTrainerReason: {
    type: String,
    default: ''
  },
  // Trainers free for this language + date + slot when the HR booked the demo
  // (sent to Trainer Head & Manager with the demo; not an assignment)
  availableTrainersAtBooking: {
    type: [mongoose.Schema.Types.Mixed],
    default: []
  },
  noTrainerAvailable: {
    type: Boolean,
    default: false
  },
  trainerCheckedAt: {
    type: Date
  },
  // Optional trainer the HR picked from the free list (a suggestion for the Head)
  hrSuggestedTrainerId: {
    type: String,
    default: ''
  },
  hrSuggestedTrainerName: {
    type: String,
    default: ''
  },
  priority: {
    type: String,
    default: ''
  },
  // HR counsellor who booked the demo — receives the trainer's outcome notification
  bookedBy: {
    type: String,
    default: ''
  },
  status: {
    type: String,
    default: 'booked'
  },
  // Written with the outcome; the HR sees the notes on their Demo Desk
  trainerNotes: {
    type: String,
    default: '',
    maxlength: 2000
  },
  outcomeUpdatedBy: {
    type: String,
    default: ''
  },
  link: {
    type: String,
    default: ''
  },
  // Which platform `link` points to. '' until join links are made, then 'livekit'
  // (ThoughtFlows Live Classroom); set to 'google_meet' when a trainer pastes their own Google Meet link
  // for a group session instead — students join that external Meet directly,
  // while the trainer still runs the whole session (attendance, outcomes) here.
  meetingProvider: {
    type: String,
    default: ''
  },
  // Only on demos from before the Live Classroom — not used any more
  zoomMeetingId: {
    type: String,
    default: ''
  },
  zoomHostEmail: {
    type: String,
    default: ''
  },
  note: {
    type: String,
    default: ''
  },
  // Outside Fixed Timings — flagged for the respective Head to coordinate manually
  outsideFixedTiming: {
    type: Boolean,
    default: false
  },
  customTimeRequested: {
    type: String,
    default: ''
  },
  // Reassignment trail — set the first time a Head of Trainer moves this demo
  // off its original trainer (e.g. the original trainer went on leave).
  // trainerId/trainer above always hold the CURRENT trainer; these hold who
  // it was originally booked for, so both trainers' dashboards and the Head
  // of Trainer can always tell who was meant to take it vs who actually did.
  originalTrainerId: {
    type: String,
    default: ''
  },
  originalTrainerName: {
    type: String,
    default: ''
  },
  reassigned: {
    type: Boolean,
    default: false
  },
  reassignedAt: {
    type: Date,
    default: null
  },
  reassignedBy: {
    type: String,
    default: ''
  },
  reassignmentReason: {
    type: String,
    default: ''
  },
  // Full history, in case a demo is reassigned more than once
  reassignmentHistory: {
    type: [{
      fromTrainerId: String,
      fromTrainerName: String,
      toTrainerId: String,
      toTrainerName: String,
      reason: String,
      by: String,
      at: { type: Date, default: Date.now }
    }],
    default: []
  },
  // Auto-missed tracking — set by the background job when a booked/confirmed
  // demo's scheduled slot passes with nothing done about it. status becomes
  // 'missed' (same value a trainer's own "No-show" click sets), and autoMissed
  // distinguishes "the system gave up on this slot" from "trainer marked the
  // candidate a no-show after actually running the session".
  autoMissed: {
    type: Boolean,
    default: false
  },
  missedAt: {
    type: Date,
    default: null
  },
  missedReason: {
    type: String,
    default: ''
  },
  // Once auto-missed, the demo can no longer be "started" at its original
  // (now past) scheduled time — it stays on record, but needs a reschedule
  // (or reassignment) by the Head of Trainer before it can be conducted.
  disabledForStart: {
    type: Boolean,
    default: false
  },
  // ThoughtFlows Live Classroom (LiveKit) for demos. All candidates of one
  // group session share demoRoom; each candidate gets their own joinCode,
  // which makes a no-login link (/join/demo/<joinCode>) for phone or lab PC.
  demoRoom: { type: String, default: '' },
  // Booked by the candidate through a Consultations booking link
  bookingLinkId: { type: String, default: '' },
  source: { type: String, default: '' },
  joinCode: { type: String, default: '' },
  // Email with the time and join link to the student: when it last went out, or why it did not
  mailedAt: { type: Date, default: null },
  mailError: { type: String, default: '' },
  classroomLiveAt: { type: Date, default: null },
  classroomJoinedAt: { type: Date, default: null },
  // History of date/time changes (and any trainer swap made at the same time)
  rescheduleHistory: {
    type: [{
      fromDate: String,
      fromTime: String,
      toDate: String,
      toTime: String,
      toTrainerId: String,
      toTrainerName: String,
      reason: String,
      by: String,
      at: { type: Date, default: Date.now }
    }],
    default: []
  }
}, {
  timestamps: true
});

// Index on trainerId, preferredDate, timeSlot for fast query lookups.
// Demos are conducted as group sessions (up to 6 students taken together in one demo session).
demoSchema.index({ trainerId: 1, preferredDate: 1, timeSlot: 1 });
demoSchema.index({ joinCode: 1 }, { sparse: true });

// Indexes for the dashboard / portal queries that filter and sort on these fields
demoSchema.index({ createdAt: -1 });
demoSchema.index({ status: 1, preferredDate: 1 });
demoSchema.index({ status: 1, createdAt: -1 });
demoSchema.index({ email: 1 });
demoSchema.index({ phone: 1 });
demoSchema.index({ branch: 1, createdAt: -1 });
demoSchema.index({ location: 1, createdAt: -1 });
demoSchema.index({ bookedBy: 1, createdAt: -1 });
demoSchema.index({ counselor: 1, createdAt: -1 });
demoSchema.index({ counselorName: 1, createdAt: -1 });
demoSchema.index({ hrName: 1, createdAt: -1 });
demoSchema.index({ allocatedTo: 1, createdAt: -1 });
demoSchema.index({ counselorAssigned: 1, createdAt: -1 });

// Scheduling calendar / free-trainer finder (date ranges), booking links, live demo rooms
demoSchema.index({ preferredDate: 1, status: 1 });
demoSchema.index({ bookingLinkId: 1, preferredDate: 1 });
demoSchema.index({ demoRoom: 1 });
demoSchema.index({ zoomMeetingId: 1 });

export default mongoose.models.Demo || mongoose.model('Demo', demoSchema);
