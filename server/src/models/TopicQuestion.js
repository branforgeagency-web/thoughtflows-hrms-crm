import mongoose from 'mongoose';

// One multiple-choice question of a topic's test (see SyllabusCourse.js)
const topicQuestionSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    topicId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusTopic', required: true },
    testId: { type: mongoose.Schema.Types.ObjectId, ref: 'TopicTest', required: true },
    q: { type: String, required: true },
    options: { type: [String], required: true }, // always 4: A, B, C, D
    answer: { type: Number, required: true, min: 0, max: 3 },
    rationale: { type: String, default: '' },
    whyWrong: { type: [String], default: () => ['', '', '', ''] }, // by option; empty for the right one
    marks: { type: Number, default: 1 },
    order: { type: Number, default: 0 },
    textKey: { type: String, required: true }, // same question and options twice in a test is refused
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);

topicQuestionSchema.index({ testId: 1, textKey: 1 }, { unique: true });
topicQuestionSchema.index({ testId: 1, order: 1 });
topicQuestionSchema.index({ courseId: 1 });

export default mongoose.models.TopicQuestion || mongoose.model('TopicQuestion', topicQuestionSchema);
