import mongoose from 'mongoose';

// TF Connect — a study group created by a trainer (batch groups need no
// document: every batch is a group automatically). Members are students by
// studentId; trainers listed in trainerIds can post and verify answers.
const connectGroupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    course: { type: String, default: '' },
    description: { type: String, default: '' },
    memberIds: { type: [String], default: [] }, // studentIds
    trainerIds: { type: [String], default: [] },
    createdBy: { type: String, default: '' },
    createdById: { type: String, default: '' },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);

connectGroupSchema.index({ memberIds: 1 });
connectGroupSchema.index({ trainerIds: 1 });

export default mongoose.models.ConnectGroup || mongoose.model('ConnectGroup', connectGroupSchema);
