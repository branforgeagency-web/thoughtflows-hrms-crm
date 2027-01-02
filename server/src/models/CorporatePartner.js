import mongoose from 'mongoose';

const corporatePartnerSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true
  },
  code: { type: String, default: '' },
  branch: { type: String, default: '' }, // set when a franchise partner adds it; empty = Head Office
  city: {
    type: String,
    default: ''
  },
  type: {
    type: String,
    default: 'Medical Coding'
  },
  contact: String,
  phone: String,
  email: String,
  hiring: {
    type: String,
    default: 'Actively Hiring'
  },
  trainingInterest: {
    type: String,
    default: 'No'
  },
  stage: {
    type: String,
    default: 'Identified'
  },
  // 'Not Signed' | 'Draft' | 'Signed'
  mouStatus: { type: String, default: 'Not Signed' },
  // MOU period and terms (YYYY-MM-DD), entered on the Founders Desk
  mouStart: { type: String, default: '' },
  mouEnd: { type: String, default: '' },
  mouDetails: { type: String, default: '' },
  activeVacancies: {
    type: Number,
    default: 0
  },
  notes: String
}, {
  timestamps: true
});

corporatePartnerSchema.index({ createdAt: -1 });

export default mongoose.models.CorporatePartner || mongoose.model('CorporatePartner', corporatePartnerSchema);
