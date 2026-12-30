import mongoose from 'mongoose';

// A trainer or student asks for an LMS file outside their course.
// Decided by the Head of Trainer / Trainer Manager (routes/lmsAccess.js).
const lmsAccessRequestSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['trainer', 'student'], required: true },
    personId: { type: String, required: true }, // trainerId, or the student's ID
    personName: { type: String, default: '' },
    email: { type: String, default: '' },
    branch: { type: String, default: '' },
    course: { type: String, default: '' }, // student's course
    batch: { type: String, default: '' },
    materialId: { type: String, default: '' }, // '' = described in words
    title: { type: String, default: '' },      // the file asked for, or what they need
    folder: { type: String, default: '' },
    reason: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'removed'], default: 'pending' },
    granted: { type: [{ _id: false, id: String, title: String, added: Boolean }], default: [] }, // added: this request gave the access
    decidedBy: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '' }
  },
  { timestamps: true }
);
lmsAccessRequestSchema.index({ status: 1, createdAt: -1 });
lmsAccessRequestSchema.index({ kind: 1, personId: 1, createdAt: -1 });
export default mongoose.models.LmsAccessRequest || mongoose.model('LmsAccessRequest', lmsAccessRequestSchema);
