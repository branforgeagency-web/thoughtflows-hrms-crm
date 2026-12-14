import mongoose from 'mongoose';

// Trainer's own documents (certificates, ID proof, resume…) stored in S3.
// The trainer uploads; Head / Manager verify.
const trainerDocumentSchema = new mongoose.Schema(
  {
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    docType: { type: String, default: 'other' },
    title: { type: String, default: '' },
    fileName: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    fileSize: { type: Number, default: 0 },
    storageKey: { type: String, required: true },
    status: { type: String, enum: ['Submitted', 'Verified', 'Rejected'], default: 'Submitted' },
    remark: { type: String, default: '' },
    reviewedBy: { type: String, default: '' },
    reviewedAt: { type: Date, default: null }
  },
  { timestamps: true }
);
trainerDocumentSchema.index({ trainerId: 1, createdAt: -1 });
export default mongoose.models.TrainerDocument || mongoose.model('TrainerDocument', trainerDocumentSchema);
