import mongoose from 'mongoose';

const collegePartnerSchema = new mongoose.Schema({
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
    default: 'Arts & Science'
  },
  decisionMaker: String,
  phone: String,
  email: String,
  // 'Not Signed' | 'Draft' | 'Signed'
  mouStatus: {
    type: String,
    default: 'Not Signed'
  },
  // MOU period and terms (YYYY-MM-DD), entered on the Founders Desk
  mouStart: { type: String, default: '' },
  mouEnd: { type: String, default: '' },
  mouDetails: { type: String, default: '' },
  studentStrength: { type: Number, default: null },
  workshopCount: {
    type: Number,
    default: 0
  },
  stage: {
    type: String,
    default: 'Listed'
  },
  status: {
    type: String,
    default: 'Active'
  },
  notes: String
}, {
  timestamps: true
});

collegePartnerSchema.index({ stage: 1, updatedAt: 1 }); // Master Home: colleges with no response
collegePartnerSchema.index({ createdAt: -1 });

export default mongoose.models.CollegePartner || mongoose.model('CollegePartner', collegePartnerSchema);
