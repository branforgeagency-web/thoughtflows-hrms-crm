import mongoose from 'mongoose';

// My Learning — one document per trainer:
//   induction       checklist (leader verifies each item)
//   assessments     internal assessments recorded by Head / Manager / TL
//   certifications  CPC, CIC, CRC… with status and expiry
//   devPlan         development goals; leader adds a note
const trainerLearningSchema = new mongoose.Schema(
  {
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    branch: { type: String, default: '' },
    induction: {
      type: [{ item: String, done: { type: Boolean, default: false }, doneAt: Date, verifiedBy: { type: String, default: '' }, verifiedAt: Date }],
      default: []
    },
    assessments: {
      type: [{ name: String, subject: String, score: Number, maxScore: { type: Number, default: 100 }, date: String, by: String, remarks: String }],
      default: []
    },
    certifications: {
      type: [{ name: String, certNo: String, status: { type: String, default: 'planned' }, issuedOn: String, expiresOn: String, note: String }],
      default: []
    },
    devPlan: {
      type: [{ goal: String, targetDate: String, status: { type: String, default: 'open' }, leaderNote: { type: String, default: '' }, updatedAt: Date }],
      default: []
    }
  },
  { timestamps: true }
);

trainerLearningSchema.index({ trainerId: 1 }, { unique: true });

export default mongoose.models.TrainerLearning || mongoose.model('TrainerLearning', trainerLearningSchema);
