import mongoose from 'mongoose';

// Spoken explanation of a question's solution, made once per question text + language.
// The key is a hash of the question itself: the same question in several tests shares one
// recording, and an edited question gets a new one.
const solutionVoiceSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  lang: { type: String, required: true },
  status: { type: String, enum: ['working', 'ready', 'failed'], default: 'working' },
  text: { type: String, default: '' }, // what is spoken
  storageKey: { type: String, default: '' }, // MP3 in S3
  error: { type: String, default: '' },
  startedAt: { type: Date, default: Date.now },
  requestedBy: { type: String, default: '' } // who caused it to be made (daily limit)
}, { timestamps: true });
solutionVoiceSchema.index({ requestedBy: 1, startedAt: -1 });
solutionVoiceSchema.index({ startedAt: -1 });

export default mongoose.models.SolutionVoice || mongoose.model('SolutionVoice', solutionVoiceSchema);
