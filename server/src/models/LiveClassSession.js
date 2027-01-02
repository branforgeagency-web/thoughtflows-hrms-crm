import mongoose from 'mongoose';

// One document per class session a trainer runs for a batch. The trainer
// starts it from the Class Session Room (a private LiveKit room is opened
// for the session; older sessions used Zoom), students join from their portal, and the
// join log + session notes stay with the batch after the class ends.
const liveClassSessionSchema = new mongoose.Schema(
  {
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    batch: { type: String, required: true },
    course: { type: String, default: '' },
    topic: { type: String, default: '' },
    completedTopics: { type: [String], default: [] },
    // Topic-based allocation: one combined class for several batches
    combinedBatches: { type: [String], default: [] },
    topicClassId: { type: String, default: '' },
    // Started for a class on the Trainer Calendar (ScheduledClass)
    scheduledClassId: { type: String, default: '' },
    // Student ids, when the class is for chosen students only. Empty = the whole batch
    onlyStudents: { type: [String], default: [] },
    // Zoom meeting created for this session (or the trainer's fixed class link)
    zoomMeetingId: { type: String, default: '' },
    zoomHostEmail: { type: String, default: '' },
    zoomJoinUrl: { type: String, default: '' },
    zoomPassword: { type: String, default: '' },
    meetingSource: { type: String, enum: ['livekit', 'zoom_api', 'class_link', 'in_app', ''], default: '' },
    // ThoughtFlows Live Classroom (LiveKit) room for this session
    roomName: { type: String, default: '' },
    // Classroom (offline) batch: trainer opens the room alone to share screen on the
    // projector, run the timer and record — students sit in class and never join online
    classroomMode: { type: Boolean, default: false },
    isLive: { type: Boolean, default: false },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    // Students who joined through the portal (first join time kept, duration in minutes)
    joins: {
      type: [{
        studentId: String,
        name: String,
        joinedAt: Date,
        lastJoinAt: Date,
        durationMinutes: { type: Number, default: 0 },
        count: { type: Number, default: 1 }
      }],
      default: []
    },
    // Attendance the students entered themselves (routes/selfAttendance.js).
    // direct = sat in the classroom, so no joining online was needed
    selfMarks: {
      type: [{ _id: false, studentId: String, name: String, at: Date, status: String, direct: { type: Boolean, default: false } }],
      default: []
    },
    // Notes the trainer adds during class — shown to the batch afterwards
    notes: { type: [{ text: String, at: Date }], default: [] },
    attendanceSaved: { type: Boolean, default: false },
    // Trainer's remarks on the session, written after the class ends
    trainerRemarks: {
      coverage: { type: String, enum: ['', 'completed', 'partial', 'not_covered'], default: '' },
      tags: { type: [String], default: [] },
      remarks: { type: String, default: '' },
      nextPlan: { type: String, default: '' },
      shareWithStudents: { type: Boolean, default: false },
      by: { type: String, default: '' },
      addedAt: { type: Date, default: null },
      updatedAt: { type: Date, default: null }
    },
    // Zoom cloud / Drive recording link the trainer adds after class
    recordingUrl: { type: String, default: '' },
    recordingAddedAt: { type: Date, default: null },
    // Automatic full-class recording (LiveKit → S3): status recording → processing → ready / failed
    classRecording: {
      status: { type: String, default: '' },
      egressId: { type: String, default: '' },
      key: { type: String, default: '' },
      startedAt: { type: Date, default: null },
      stoppedAt: { type: Date, default: null },
      readyAt: { type: Date, default: null },
      sizeBytes: { type: Number, default: 0 },
      error: { type: String, default: '' }
    }
  },
  { timestamps: true }
);

liveClassSessionSchema.index({ trainerId: 1, isLive: 1 });
liveClassSessionSchema.index({ batch: 1, isLive: 1, startedAt: -1 });
liveClassSessionSchema.index({ 'classRecording.status': 1, startedAt: -1 });

// Trainer scorecard / monthly hours (startedAt range), live-now lists, Zoom sync
liveClassSessionSchema.index({ startedAt: -1 });
liveClassSessionSchema.index({ isLive: 1, startedAt: -1 });
liveClassSessionSchema.index({ zoomMeetingId: 1 });

export default mongoose.models.LiveClassSession || mongoose.model('LiveClassSession', liveClassSessionSchema);
