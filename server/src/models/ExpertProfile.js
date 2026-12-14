import mongoose from 'mongoose';

// Freelancer & expert network: outside experts / freelance trainers and the
// sessions they were allocated (with hours and payment status)
const expertProfileSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    type: { type: String, enum: ['freelancer', 'industry_expert', 'guest_faculty'], default: 'freelancer' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    organisation: { type: String, default: '' },
    subjects: { type: [String], default: [] },
    certifications: { type: [String], default: [] },
    languages: { type: [String], default: [] },
    city: { type: String, default: '' },
    ratePerHour: { type: Number, default: 0 },
    availability: { type: String, default: '' },
    rating: { type: Number, default: null },
    notes: { type: String, default: '' },
    active: { type: Boolean, default: true },
    engagements: {
      type: [{
        date: String, topic: String, batch: String, trainerName: String, hours: { type: Number, default: 1 },
        amount: { type: Number, default: 0 }, status: { type: String, default: 'planned' }, // planned | done | paid | cancelled
        feedback: String, by: String, at: { type: Date, default: Date.now }
      }],
      default: []
    },
    createdBy: { type: String, default: '' }
  },
  { timestamps: true }
);
export default mongoose.models.ExpertProfile || mongoose.model('ExpertProfile', expertProfileSchema);
