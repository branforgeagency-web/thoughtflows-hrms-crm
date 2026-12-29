import mongoose from 'mongoose';

// Result of checking an address with Amazon SES Email Validation (utils/emailCheck.js), kept so the
// same address is not checked (and paid for) again and again.
const emailCheckSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  ok: { type: Boolean, required: true },
  reason: { type: String, default: '' }, // why it may not be mailed
  verdict: { type: String, default: '' }, // HIGH / MEDIUM / LOW: how likely it is that mail arrives
  checkedAt: { type: Date, required: true }
});
emailCheckSchema.index({ checkedAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 }); // check again after 6 months

export default mongoose.models.EmailCheck || mongoose.model('EmailCheck', emailCheckSchema);
