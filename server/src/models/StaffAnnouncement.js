import mongoose from 'mongoose';

// Announcements to trainers: management announcements, academic updates and
// coding-guideline updates (e.g. CPT 2027 changes). Head / Manager / TL post.
const staffAnnouncementSchema = new mongoose.Schema(
  {
    category: { type: String, enum: ['management', 'academic', 'guideline'], default: 'academic' },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    codeSet: { type: String, default: '' },      // guideline: CPT / ICD-10-CM / HCPCS / …
    effectiveFrom: { type: String, default: '' },
    link: { type: String, default: '' },
    branch: { type: String, default: '' },       // '' = everyone
    podId: { type: String, default: '' },        // '' = every pod
    pinned: { type: Boolean, default: false },
    createdBy: { type: String, default: '' },
    readBy: { type: [String], default: [] }
  },
  { timestamps: true }
);
staffAnnouncementSchema.index({ createdAt: -1 });
export default mongoose.models.StaffAnnouncement || mongoose.model('StaffAnnouncement', staffAnnouncementSchema);
