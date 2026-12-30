import mongoose from 'mongoose';

// The test of one topic. Made with the topic and always named after it: "<topic> Test" (see SyllabusCourse.js).
const topicTestSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    moduleId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusModule', required: true },
    topicId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusTopic', required: true },
    name: { type: String, required: true },
    published: { type: Boolean, default: true },
    durationMin: { type: Number, default: 0 }, // 0 = one minute for each question, -1 = no time limit, 1..300 = fixed minutes
    passPct: { type: Number, default: 70 },
    instructions: { type: String, default: '' },
    shuffle: { type: Boolean, default: false }, // another question order in every attempt
    maxAttempts: { type: Number, default: 0 }, // 0 = no limit
    // What a student sees after submitting. Read at that moment, so a later change also applies to old attempts.
    //   answers = score, right answers, rationales · passed = the answers only after passing (or with no attempt left)
    //   score = score only · hidden = nothing yet
    release: { type: String, enum: ['answers', 'passed', 'score', 'hidden'], default: 'answers' },
    archivedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

topicTestSchema.index({ topicId: 1 }, { unique: true }); // never two tests for a topic
topicTestSchema.index({ courseId: 1 });

export default mongoose.models.TopicTest || mongoose.model('TopicTest', topicTestSchema);
