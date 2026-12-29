import mongoose from 'mongoose';

// One private message between two staff accounts (User _id strings) — Founder ⇄ employee
// and HR ⇄ trainer chat (Founders Hub → Team Chat, and the Messages button on every staff dashboard).
// threadKey = the two user ids sorted and joined with '|'.
const staffDirectMessageSchema = new mongoose.Schema(
  {
    threadKey: { type: String, required: true },
    fromId: { type: String, required: true },
    fromName: { type: String, default: '' },
    toId: { type: String, required: true },
    toName: { type: String, default: '' },
    about: { type: String, default: '', maxlength: 160 }, // what it is about: a demo, a student, a topic (optional)
    text: { type: String, required: true, maxlength: 4000 },
    readAt: { type: Date, default: null }
  },
  { timestamps: true }
);

staffDirectMessageSchema.index({ threadKey: 1, createdAt: -1 });
staffDirectMessageSchema.index({ toId: 1, readAt: 1 });
staffDirectMessageSchema.index({ fromId: 1, createdAt: -1 });

export default mongoose.models.StaffDirectMessage || mongoose.model('StaffDirectMessage', staffDirectMessageSchema);
