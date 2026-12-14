import mongoose from 'mongoose';

// A question a trainer proposes for the Question Bank. It reaches the bank only
// when the Head of Trainer / Trainer Manager approves it.
const questionSubmissionSchema = new mongoose.Schema(
  {
    q: { type: String, required: true },
    options: { type: [String], default: [] },
    answer: { type: Number, default: 0 },
    rationale: { type: String, default: '' },
    subject: { type: String, default: '' },
    topic: { type: String, default: '' },
    difficulty: { type: String, default: '' },
    qType: { type: String, default: 'MCQ' },
    language: { type: String, default: 'English' },
    trainerId: { type: String, default: '' },
    trainerName: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    note: { type: String, default: '' },
    decidedBy: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    bankQuestionId: { type: String, default: '' }
  },
  { timestamps: true }
);
questionSubmissionSchema.index({ status: 1, createdAt: -1 });
questionSubmissionSchema.index({ trainerId: 1, createdAt: -1 });
export default mongoose.models.QuestionSubmission || mongoose.model('QuestionSubmission', questionSubmissionSchema);
