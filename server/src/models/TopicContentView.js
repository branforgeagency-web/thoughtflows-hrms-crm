import mongoose from 'mongoose';

// What one student did with one study PDF or video (see TopicContent.js)
const topicContentViewSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    contentId: { type: mongoose.Schema.Types.ObjectId, ref: 'TopicContent', required: true },
    topicId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusTopic', required: true },
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    opens: { type: Number, default: 0 },
    firstAt: { type: Date, default: Date.now },
    lastAt: { type: Date, default: Date.now },
    pct: { type: Number, default: 0 }, // part of a video really played; a link cannot be measured
    position: { type: Number, default: 0 }, // seconds, to go on from there
    done: { type: Boolean, default: false } // PDF or link opened · uploaded video played to 90%
  },
  { timestamps: true }
);

topicContentViewSchema.index({ studentId: 1, contentId: 1 }, { unique: true });
topicContentViewSchema.index({ courseId: 1, studentId: 1 });

export default mongoose.models.TopicContentView || mongoose.model('TopicContentView', topicContentViewSchema);
