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
    date: { type: String, default: '' }, // YYYY-MM-DD ('' = ongoing / flexible)
    time: { type: String, default: '' },
    venue: { type: String, default: '' }, // place or "Online"
    details: { type: String, default: '' },
    course: { type: String, default: '' }, // '' = every course
    branch: { type: String, default: '' }, // '' = every branch
    hours: { type: String, default: '' }, // opportunity: time commitment
    pay: { type: String, default: '' }, // opportunity: Paid / Voluntary
    active: { type: Boolean, default: true },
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
