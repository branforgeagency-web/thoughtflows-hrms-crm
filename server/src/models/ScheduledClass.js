import mongoose from 'mongoose';

// One class a trainer (or a training leader / Admin) put on the Trainer Calendar for a date:
// batch, topic, timing, session type, online / offline and who attends. A repeating schedule is
// one document per class, joined by seriesId, so each class can be moved or cancelled alone.
// The batch's own daily timing stays in Batch.scheduledTime; a class scheduled for the whole
// batch over that timing takes its place that day (utils/trainerAvailability.js regularReplaced).
const slot = { _id: false, date: String, startMin: Number, endMin: Number };

const scheduledClassSchema = new mongoose.Schema(
  {
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    batch: { type: String, required: true },
    batchKey: { type: String, required: true },
    course: { type: String, default: '' },
    topic: { type: String, required: true },
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    startMin: { type: Number, required: true }, // minutes from midnight IST
    endMin: { type: Number, required: true },
    sessionType: { type: String, enum: ['regular', 'revision', 'assessment', 'mock_test'], default: 'regular' },
    description: { type: String, default: '' },
    // livekit = online, in our own live classroom · classroom = offline
    provider: { type: String, enum: ['livekit', 'classroom'], default: 'livekit' },
    audience: { type: String, enum: ['batch', 'students'], default: 'batch' },
    students: { type: [{ _id: false, studentId: String, name: String }], default: [] }, // audience 'students'
    status: { type: String, enum: ['scheduled', 'completed', 'cancelled'], default: 'scheduled' },
    cancelReason: { type: String, default: '' },
    reminderMin: { type: Number, default: 30 }, // 0 = no reminder
    reminderSentAt: { type: Date, default: null },
    liveSessionId: { type: String, default: '' }, // LiveClassSession once the trainer starts it
    // Times this class was moved away from: the batch's own class does not come back there
    releasedSlots: { type: [slot], default: [] },
    seriesId: { type: String, default: '' },
    repeatLabel: { type: String, default: '' },
    history: { type: [{ _id: false, at: { type: Date, default: Date.now }, by: String, text: String }], default: [] },
    createdBy: { type: String, default: '' }
  },
  { timestamps: true }
);

scheduledClassSchema.index({ date: 1, status: 1 });
scheduledClassSchema.index({ trainerId: 1, date: 1 });
scheduledClassSchema.index({ batchKey: 1, date: 1 });
scheduledClassSchema.index({ 'students.studentId': 1, date: 1 });
scheduledClassSchema.index({ 'releasedSlots.date': 1 });
scheduledClassSchema.index({ seriesId: 1, date: 1 });

export default mongoose.models.ScheduledClass || mongoose.model('ScheduledClass', scheduledClassSchema);
