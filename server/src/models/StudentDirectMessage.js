import mongoose from 'mongoose';

// One private message between two students (Student Portal → Messages).
// threadKey = the two studentIds sorted and joined with '|'.
const studentDirectMessageSchema = new mongoose.Schema(
  {
    threadKey: { type: String, required: true },
    fromId: { type: String, required: true },
    fromName: { type: String, default: '' },
    toId: { type: String, required: true },
    toName: { type: String, default: '' },
    text: { type: String, required: true, maxlength: 2000 },
    attachment: { type: { key: String, name: String, mime: String, size: Number }, default: null },
    readAt: { type: Date, default: null },
    reported: { type: Boolean, default: false },
    reportedAt: { type: Date, default: null },
    reportNote: { type: String, default: '' },
    deleted: { type: Boolean, default: false } // removed by HR after a report
  },
  { timestamps: true }
);

studentDirectMessageSchema.index({ threadKey: 1, createdAt: -1 });
studentDirectMessageSchema.index({ toId: 1, readAt: 1 });
studentDirectMessageSchema.index({ fromId: 1, createdAt: -1 });

export default mongoose.models.StudentDirectMessage || mongoose.model('StudentDirectMessage', studentDirectMessageSchema);
