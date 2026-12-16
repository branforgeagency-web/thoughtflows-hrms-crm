import mongoose from 'mongoose';

// Question Bank sets shared by a trainer / training head to specific students
// of a course, organised by academy level (1: Class Practice, 2: Exam 1, 3: Exam 2).
// Only the ticked questionIds are shared, and only the selected studentIds see them.
const sharedQuestionSetSchema = new mongoose.Schema(
  {
    title: { type: String, default: '' },
    course: { type: String, required: true, trim: true },
    level: { type: Number, enum: [1, 2, 3], required: true },
    questionIds: { type: [String], required: true, default: [] },
    studentIds: { type: [String], required: true, default: [] },
    sharedBy: { type: String, default: '' },
    sharedById: { type: String, default: '' },
    notes: { type: String, default: '' }
  },
  { timestamps: true }
);

sharedQuestionSetSchema.index({ studentIds: 1, level: 1, createdAt: -1 });
sharedQuestionSetSchema.index({ course: 1, level: 1, createdAt: -1 });

export default mongoose.models.SharedQuestionSet || mongoose.model('SharedQuestionSet', sharedQuestionSetSchema);
