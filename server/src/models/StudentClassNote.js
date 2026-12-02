import mongoose from 'mongoose';

// A student's own private notes for one live class (typed in the portal while
// the class runs). One document per student per class session.
const studentClassNoteSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    studentName: { type: String, default: '' },
    sessionId: { type: String, required: true },
    batch: { type: String, default: '' },
    topic: { type: String, default: '' },
    trainerName: { type: String, default: '' },
    classDate: { type: Date, default: null },
    text: { type: String, default: '' }
  },
  { timestamps: true }
);

studentClassNoteSchema.index({ studentId: 1, sessionId: 1 }, { unique: true });
studentClassNoteSchema.index({ studentId: 1, classDate: -1 });

export default mongoose.models.StudentClassNote || mongoose.model('StudentClassNote', studentClassNoteSchema);
