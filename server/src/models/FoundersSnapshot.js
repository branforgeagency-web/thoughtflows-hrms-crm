import mongoose from 'mongoose';

// The last finished figures of each Founders Desk page (routes/foundersDesk.js). Right after the
// server starts, the page is answered from here at once while the live figures are being counted.
const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  at: { type: Date, required: true }
}, { minimize: false });
schema.index({ at: 1 }, { expireAfterSeconds: 45 * 86400 });

export default mongoose.models.FoundersSnapshot || mongoose.model('FoundersSnapshot', schema);
