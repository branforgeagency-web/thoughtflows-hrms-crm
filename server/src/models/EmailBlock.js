import mongoose from 'mongoose';

// Addresses that must never be emailed again: the mail bounced (BOUNCE) or the person marked
// it as spam (COMPLAINT). Copied from the Amazon SES suppression list by utils/emailBlocks.js.
const emailBlockSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  reason: { type: String, default: 'BOUNCE' },
  at: { type: Date, default: null },     // when SES recorded it
  seenAt: { type: Date, default: null }  // last copy that still had it
}, { timestamps: true });

export default mongoose.models.EmailBlock || mongoose.model('EmailBlock', emailBlockSchema);
