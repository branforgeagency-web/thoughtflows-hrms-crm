import mongoose from 'mongoose';

// Student Portal "Explore" content that HR / CCCP / Training publish:
//   event        — alumni meets, webinars, resume clinics (students RSVP)
//   convocation  — the next convocation ceremony (date, venue, dress code …)
//   opportunity  — Grow with TF expert openings (mock panels, revision
//                  sessions, mentoring) that certified students / alumni apply for
const communityPostSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['event', 'convocation', 'opportunity'], required: true },
    title: { type: String, required: true, trim: true },
    date: { type: String, default: '' }, // YYYY-MM-DD (start / event date; '' = ongoing)
    endDate: { type: String, default: '' }, // YYYY-MM-DD (optional end date, e.g. CPC Cleared 09–15 Dec)
    time: { type: String, default: '' },
    venue: { type: String, default: '' }, // place or "Online"
    details: { type: String, default: '' },
    course: { type: String, default: '' }, // '' = every course
    branch: { type: String, default: '' }, // '' = every branch
    hours: { type: String, default: '' }, // opportunity: time commitment
    pay: { type: String, default: '' }, // opportunity: Paid / Voluntary
    active: { type: Boolean, default: true },
    // Events / placement drives / highlights: poster + optional gallery, who may attend, and where it shows
    category: { type: String, default: 'event' }, // event | placement_drive | placement_post | webinar | workshop | cpc_cleared | office_highlight
    company: { type: String, default: '' },       // e.g. "CareCode Pro" (placement drive partner)
    salary: { type: String, default: '' },        // e.g. "21K CTC"
    contact: { type: String, default: '' },       // phone to call
    eligibility: { type: String, default: '' },   // shown text, e.g. "Certified freshers"
    certifiedOnly: { type: Boolean, default: false }, // only certified students see it
    showPopup: { type: Boolean, default: true },      // pop up once on every dashboard
    showToStaff: { type: Boolean, default: true },    // HR, trainers, CCCP… see it too
    poster: { key: { type: String, default: '' }, mime: { type: String, default: '' } },
    gallery: { type: [{ key: { type: String, default: '' }, mime: { type: String, default: '' }, _id: false }], default: [] },
    rsvps: {
      type: [{ studentId: String, name: String, branch: String, at: { type: Date, default: Date.now } }],
      default: []
    },
    createdBy: { type: String, default: '' }
  },
  { timestamps: true }
);

communityPostSchema.index({ kind: 1, active: 1, date: 1 });

export default mongoose.models.CommunityPost || mongoose.model('CommunityPost', communityPostSchema);
