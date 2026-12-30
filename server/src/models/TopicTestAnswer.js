import mongoose from 'mongoose';

// A student's answer to one question of one attempt, with the question as it was then
const topicTestAnswerSchema = new mongoose.Schema(
  {
    attemptId: { type: mongoose.Schema.Types.ObjectId, ref: 'TopicTestAttempt', required: true },
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'TopicQuestion', required: true },
    studentId: { type: String, required: true },
    order: { type: Number, default: 0 },
    q: { type: String, required: true },
    options: { type: [String], default: [] },
    answer: { type: Number, required: true }, // right option: never sent before the test is submitted
    rationale: { type: String, default: '' },
    whyWrong: { type: [String], default: [] },
    marks: { type: Number, default: 1 },
    choice: { type: Number, default: -1 }, // -1 = not answered
    correct: { type: Boolean, default: false }
  },
  { timestamps: true }
);

topicTestAnswerSchema.index({ attemptId: 1, questionId: 1 }, { unique: true });

export default mongoose.models.TopicTestAnswer || mongoose.model('TopicTestAnswer', topicTestAnswerSchema);
