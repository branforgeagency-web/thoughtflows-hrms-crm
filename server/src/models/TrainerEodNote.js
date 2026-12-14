import mongoose from 'mongoose';

// Trainer EOD: every number is computed live from the trainer's own work that
// day (classes, attendance, demos, doubts, tests, mock interviews…). The only
// thing the trainer writes is "Other work".
const trainerEodNoteSchema = new mongoose.Schema(
  {
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    otherWork: { type: String, default: '' },
    submittedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

trainerEodNoteSchema.index({ trainerId: 1, date: 1 }, { unique: true });

export default mongoose.models.TrainerEodNote || mongoose.model('TrainerEodNote', trainerEodNoteSchema);
