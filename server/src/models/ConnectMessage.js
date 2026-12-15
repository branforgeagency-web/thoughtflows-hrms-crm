import mongoose from 'mongoose';

// TF Connect message. groupKey = 'batch:<batchKey>' or 'study:<ConnectGroup id>'.
// A student question can be answered by a trainer and marked "verified" — the
// verified answer is pinned for the whole group. Unanswered questions can be
// escalated to the Head of Trainer / Trainer Manager.
const connectMessageSchema = new mongoose.Schema(
  {
    groupKey: { type: String, required: true },
    groupName: { type: String, default: '' },
    senderType: { type: String, enum: ['trainer', 'student'], required: true },
    senderId: { type: String, default: '' },
    senderName: { type: String, default: '' },
    text: { type: String, required: true, maxlength: 4000 },
    // Shared file (S3 key under chat-files/group/<groupKey>/)
    attachment: { type: { key: String, name: String, mime: String, size: Number }, default: null },
    isQuestion: { type: Boolean, default: false },
    replyTo: { type: String, default: '' }, // message id this answers
    verified: { type: Boolean, default: false }, // trainer-verified answer
    verifiedBy: { type: String, default: '' },
    verifiedAt: { type: Date, default: null },
    answered: { type: Boolean, default: false }, // for questions
    escalated: { type: Boolean, default: false },
    escalatedBy: { type: String, default: '' },
    escalatedAt: { type: Date, default: null },
    escalationNote: { type: String, default: '' },
    deleted: { type: Boolean, default: false },
    // Group study session announced in the group (title, time, optional meeting link)
    studySession: { title: { type: String, default: '' }, at: { type: Date, default: null }, link: { type: String, default: '' } },
    // Moderation: members can report a message; trainers / leaders review it
    reports: { type: [{ by: String, byName: String, reason: String, at: { type: Date, default: Date.now } }], default: [] }
  },
  { timestamps: true }
);

connectMessageSchema.index({ groupKey: 1, createdAt: -1 });
connectMessageSchema.index({ escalated: 1, answered: 1 });

export default mongoose.models.ConnectMessage || mongoose.model('ConnectMessage', connectMessageSchema);
