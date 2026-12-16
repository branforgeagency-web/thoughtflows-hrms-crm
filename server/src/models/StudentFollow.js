import mongoose from 'mongoose';

// TF Connect (student social network): one follow from one student to another.
//   pending  → follow request waiting for the other student to accept / reject
//   accepted → follower now follows; either direction accepted lets the two message
// A rejected request is deleted, so the student can ask again later.
const studentFollowSchema = new mongoose.Schema(
  {
    followerId: { type: String, required: true },   // studentId who follows / asked
    followingId: { type: String, required: true },  // studentId being followed
    status: { type: String, enum: ['pending', 'accepted'], default: 'pending' },
    respondedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

studentFollowSchema.index({ followerId: 1, followingId: 1 }, { unique: true });
studentFollowSchema.index({ followingId: 1, status: 1, createdAt: -1 });
studentFollowSchema.index({ followerId: 1, status: 1, createdAt: -1 });

export default mongoose.models.StudentFollow || mongoose.model('StudentFollow', studentFollowSchema);
