import mongoose from 'mongoose';

// A CPC cleared / placed student (with photo) that a trainer or the CCCP team shares with
// BrandForge (marketing). Saved here first, then pushed to the BrandForge HRMS server to server
// (utils/brandforgeClient.js). sync tells whether BrandForge has the latest copy.
const brandforgeShareSchema = new mongoose.Schema({
  kind: { type: String, enum: ['certified', 'placed'], required: true },
  studentRef: { type: String, default: '' },   // Student _id when picked from the student list
  studentCode: { type: String, default: '' },  // TF student id (e.g. TF-HYD-0001)
  name: { type: String, required: true, trim: true, maxlength: 120 },
  course: { type: String, default: '' },
  branch: { type: String, default: '' },
  trainerName: { type: String, default: '' },
  // certified
  credential: { type: String, default: '' },   // CPC, CCS, CPMA, COC, CRC …
  clearedOn: { type: String, default: '' },    // YYYY-MM-DD
  score: { type: String, default: '' },
  // placed
  company: { type: String, default: '' },
  jobRole: { type: String, default: '' },
  package: { type: String, default: '' },
  placedOn: { type: String, default: '' },     // YYYY-MM-DD
  location: { type: String, default: '' },
  note: { type: String, default: '', maxlength: 1000 },
  // Full photo in S3 (key) — or in photoData when S3 is not set up; thumb (small data URL) for lists
  photo: { key: { type: String, default: '' }, mime: { type: String, default: '' } },
  photoData: { type: String, default: '', select: false },
  thumb: { type: String, default: '' },
  sharedBy: {
    id: { type: String, default: '' },
    name: { type: String, default: '' },
    team: { type: String, default: '' },        // Trainer / CCCP / Leadership / Admin
    department: { type: String, default: '' }
  },
  sync: {
    status: { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
    at: { type: Date, default: null },
    error: { type: String, default: '' },
    attempts: { type: Number, default: 0 },
    remoteId: { type: String, default: '' }
  }
}, { timestamps: true });

brandforgeShareSchema.index({ kind: 1, createdAt: -1 });
brandforgeShareSchema.index({ 'sharedBy.id': 1, createdAt: -1 });
brandforgeShareSchema.index({ 'sync.status': 1, 'sync.attempts': 1 });

export default mongoose.models.BrandforgeShare || mongoose.model('BrandforgeShare', brandforgeShareSchema);
