import mongoose from 'mongoose';

// Teaching material uploaded by a trainer.
// Files are stored in the academy's AWS S3 bucket ONLY: the browser uploads the
// bytes straight to S3 (multipart, up to 200 MB per file) and this row keeps
// just the metadata plus `storageKey` / `storageUrl`. File bytes are never
// written to MongoDB.
const trainingMaterialSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    description: { type: String, default: '' },
    category: { type: String, default: 'General' },
    folder: { type: String, default: '', trim: true },
    order: { type: Number, default: null }, // place in its folder, set by dragging; none = after those, newest first
    fileName: { type: String, default: '' },
    fileFormat: { type: String, default: '' },
    mimeType: { type: String, default: 'application/octet-stream' },
    fileSize: { type: Number, default: 0 },
    storageKey: { type: String, default: '' },
    storageUrl: { type: String, default: '' },
    storageProvider: { type: String, enum: ['amplify', 'inline'], default: 'amplify' },
    // Canva presentation instead of a file: linkUrl is the embeddable view link
    linkType: { type: String, default: '' }, // '' | 'canva'
    linkUrl: { type: String, default: '' },
    // DEPRECATED — legacy inline base64 bytes from before the S3-only move.
    // Nothing writes this field any more; it is kept (select:false) purely so
    // materials uploaded under the old scheme still open. 'inline' stays in the
    // storageProvider enum above for the same reason.
    data: { type: String, default: '', select: false },
    uploadedBy: { type: String, default: '' },
    uploaderId: { type: String, default: '' },
    branch: { type: String, default: '' },
    pinnedBy: { type: [String], default: [] },
    assignments: {
      type: [{ batch: String, module: String, note: String, by: String, at: Date }],
      default: []
    },
    // Trainers this file is allocated to by the Trainer Head / Manager. Only
    // Head, Manager, Admin and Leadership see every file; TLs and trainers see
    // only the files whose list includes them.
    // Animated HTML5 copy of a PowerPoint (made by Aspose.Slides Cloud on upload).
    // '' = not a presentation / not converted yet; pending → processing → ready | failed
    html5Status: { type: String, enum: ['', 'pending', 'processing', 'ready', 'failed'], default: '' },
    html5Prefix: { type: String, default: '' }, // S3 folder holding the converted files
    html5Entry: { type: String, default: '' },  // start page inside that folder (e.g. index.html)
    html5Error: { type: String, default: '' },
    html5UpdatedAt: { type: Date },
    // Approval queue: trainer uploads wait for the Head of Trainer / Trainer Manager.
    // Legacy rows have no value and count as approved.
    approvalStatus: { type: String, enum: ['approved', 'pending', 'rejected'], default: 'approved' },
    approvalRequested: { type: Boolean, default: false },
    approvalNote: { type: String, default: '' },
    approvalDecidedBy: { type: String, default: '' },
    approvalDecidedAt: { type: Date, default: null },
    allocatedTrainers: {
      type: [{ trainerId: String, name: String, email: String, by: String, at: Date }],
      default: []
    },
    // Students given this one file on request (routes/lmsAccess.js)
    allowedStudents: {
      type: [{ _id: false, studentId: String, name: String, by: String, at: Date }],
      default: []
    }
  },
  { timestamps: true }
);

// Indexes for the dashboard / portal queries that filter and sort on these fields
trainingMaterialSchema.index({ 'assignments.batch': 1 });
trainingMaterialSchema.index({ folder: 1 });
trainingMaterialSchema.index({ 'allowedStudents.studentId': 1 });

export default mongoose.models.TrainingMaterial || mongoose.model('TrainingMaterial', trainingMaterialSchema);
