import mongoose from 'mongoose';

// A subject pod: trainers grouped by subject (CPC, CIC, CRC, Anatomy…) with a pod lead
const subjectPodSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    subject: { type: String, default: '' },
    description: { type: String, default: '' },
    leadTrainerId: { type: String, default: '' },
    leadTrainerName: { type: String, default: '' },
    trainers: { type: [{ trainerId: String, trainerName: String, branch: String }], default: [] },
    active: { type: Boolean, default: true },
    createdBy: { type: String, default: '' }
  },
  { timestamps: true }
);
export default mongoose.models.SubjectPod || mongoose.model('SubjectPod', subjectPodSchema);
