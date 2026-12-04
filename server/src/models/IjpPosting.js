import mongoose from 'mongoose';

// Internal Job Posting: an opening inside the company that staff can apply for.
// Posted by the HR Department Head / Business Lead / Admin / Leadership.
const ijpPostingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    department: { type: String, default: '' }, // free text, e.g. "HR & Admissions"
    branch: { type: String, default: '' }, // '' = any branch
    openings: { type: Number, default: 1 },
    description: { type: String, default: '' },
    eligibility: { type: String, default: '' },
    lastDate: { type: String, default: '' }, // YYYY-MM-DD, '' = no deadline
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    postedBy: { type: String, default: '' },
    postedByEmail: { type: String, default: '' }
  },
  { timestamps: true }
);

ijpPostingSchema.index({ status: 1, createdAt: -1 });

export default mongoose.models.IjpPosting || mongoose.model('IjpPosting', ijpPostingSchema);
