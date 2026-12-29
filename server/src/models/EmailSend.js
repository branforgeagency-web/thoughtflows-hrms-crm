import mongoose from 'mongoose';

// Every email that went out, and what became of it: for the bounce rate (utils/emailBlocks.js).
const emailSendSchema = new mongoose.Schema({
  email: { type: String, required: true, lowercase: true, trim: true },
  subject: { type: String, default: '' },
  messageId: { type: String, default: '' },
  status: { type: String, enum: ['sent', 'bounced', 'complained'], default: 'sent' },
  at: { type: Date, required: true }
});
emailSendSchema.index({ email: 1, at: -1 });
emailSendSchema.index({ status: 1, at: -1 });
emailSendSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export default mongoose.models.EmailSend || mongoose.model('EmailSend', emailSendSchema);
