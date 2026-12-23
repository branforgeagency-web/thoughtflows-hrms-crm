import mongoose from 'mongoose';

const cccpFollowUpSchema = new mongoose.Schema({
  title: String,
  who: String,
  action: String,
  vertical: String,
  date: String,
  time: String,
  targetName: String,
  type: {
    type: String,
    default: 'Campus'
  },
  status: {
    type: String,
    default: 'Upcoming'
  },
  notes: String,
  branch: { type: String, default: '' } // set when a franchise partner adds it; empty = Head Office
}, {
  timestamps: true
});

cccpFollowUpSchema.index({ status: 1, date: 1 }); // CCCP follow-ups due today

export default mongoose.models.CccpFollowUp || mongoose.model('CccpFollowUp', cccpFollowUpSchema);
