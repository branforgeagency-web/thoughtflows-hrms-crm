import mongoose from 'mongoose';

// One attempt of a student at a topic test. The server keeps the clock and does the marking.
// The questions as they were at the start are in TopicTestAnswer, so later edits never change a result.
const topicTestAttemptSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    topicId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusTopic', required: true },
    testId: { type: mongoose.Schema.Types.ObjectId, ref: 'TopicTest', required: true },
    studentId: { type: String, required: true },
    studentName: { type: String, default: '' },
    number: { type: Number, default: 1 },
    status: { type: String, enum: ['in_progress', 'submitted'], default: 'in_progress' },
    startedAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    autoSubmitted: { type: Boolean, default: false },
    total: { type: Number, default: 0 },
    correct: { type: Number, default: 0 },
    score: { type: Number, default: 0 }, // marks
    maxScore: { type: Number, default: 0 },
    pct: { type: Number, default: 0 },
    passPct: { type: Number, default: 70 },
    passed: { type: Boolean, default: false }
  },
  { timestamps: true }
);

topicTestAttemptSchema.index({ testId: 1, studentId: 1, number: 1 }, { unique: true });
// Two quick clicks on Start can never open two attempts
topicTestAttemptSchema.index({ testId: 1, studentId: 1 }, { unique: true, partialFilterExpression: { status: 'in_progress' }, name: 'one_open_attempt' });
topicTestAttemptSchema.index({ studentId: 1, courseId: 1 });
topicTestAttemptSchema.index({ courseId: 1, status: 1, topicId: 1 });

export default mongoose.models.TopicTestAttempt || mongoose.model('TopicTestAttempt', topicTestAttemptSchema);
