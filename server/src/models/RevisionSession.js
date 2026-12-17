import mongoose from 'mongoose';

// Revision & Interview Excellence sessions:
//   cpc_revision          — exam revision (CPC / CIC / … chapters)
//   missed_topic          — catch-up class for students who missed a module
//   interview_excellence  — interview skills / HR round practice
//   expert                — guest / expert session
// Invited students see it in the Student Portal (Revision & Recovery).
const revisionSessionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['cpc_revision', 'missed_topic', 'interview_excellence', 'expert', 'remedial', 'exam_prep', 'repeat_batch'], default: 'cpc_revision' },
    title: { type: String, required: true },
    topic: { type: String, default: '' },
    course: { type: String, default: '' },
    batch: { type: String, default: '' },
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    startMin: { type: Number, default: 600 },
    durationMin: { type: Number, default: 60 },
    mode: { type: String, enum: ['online', 'classroom'], default: 'online' },
    joinLink: { type: String, default: '' },
    location: { type: String, default: '' },
    trainerId: { type: String, default: '' },
    trainerName: { type: String, default: '' },
    branch: { type: String, default: '' },
    expertName: { type: String, default: '' },
    students: {
      type: [{ studentId: String, name: String, batch: String, reason: String, attendance: { type: String, default: '' } }],
      default: []
    },
    status: { type: String, enum: ['scheduled', 'completed', 'cancelled'], default: 'scheduled' },
    notes: { type: String, default: '' },
    // Repeated Classes (trainer dashboard): why the repeat was needed and the score change
    reason: { type: String, default: '' },
    preScore: { type: Number, default: null },
    postScore: { type: Number, default: null },
    createdBy: { type: String, default: '' }
  },
  { timestamps: true }
);

revisionSessionSchema.index({ trainerId: 1, date: -1 });
revisionSessionSchema.index({ 'students.studentId': 1, date: -1 });

export default mongoose.models.RevisionSession || mongoose.model('RevisionSession', revisionSessionSchema);
