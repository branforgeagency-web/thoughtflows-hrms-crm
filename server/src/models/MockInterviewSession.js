import mongoose from 'mongoose';

// Cross-trainer mock interview ("simulation interview"): the student's own
// trainer (or a training leader) allocates the student to ANOTHER trainer, who
// conducts the interview — online in the ThoughtFlows Live Classroom or in
// person — and records a rubric score + feedback. A counted session is one of the
// student's two official mock-interview attempts (updates mockScore / attempts);
// once both are used, further sessions are practice only.
const mockInterviewSessionSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    studentName: { type: String, default: '' },
    course: { type: String, default: '' },
    batch: { type: String, default: '' },
    // Student's own trainer (who allocated, unless a leader did)
    ownerTrainerId: { type: String, default: '' },
    ownerTrainerName: { type: String, default: '' },
    allocatedBy: { type: String, default: '' },
    // Interviewer (another trainer)
    interviewerId: { type: String, required: true },
    interviewerName: { type: String, default: '' },
    interviewerBranch: { type: String, default: '' },
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    startMin: { type: Number, required: true }, // minutes from midnight IST
    durationMin: { type: Number, default: 30 },
    mode: { type: String, enum: ['online', 'in_person'], default: 'online' },
    location: { type: String, default: '' },
    focus: { type: String, default: '' }, // what the owner wants tested
    // Two-attempt policy link
    counted: { type: Boolean, default: true },
    attemptNumber: { type: Number, default: 0 }, // 1 / 2 when counted
    requestId: { type: String, default: '' }, // StudentRequest (mock_interview)
    autoRequest: { type: Boolean, default: false }, // the allocation created that request (cancel frees the attempt)
    status: { type: String, enum: ['scheduled', 'live', 'completed', 'no_show', 'cancelled'], default: 'scheduled' },
    roomName: { type: String, default: '' },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    studentJoinedAt: { type: Date, default: null },
    cancelReason: { type: String, default: '' },
    // Interviewer's evaluation
    evaluation: {
      rubric: {
        communication: { type: Number, default: null },
        domainKnowledge: { type: Number, default: null },
        codingAccuracy: { type: Number, default: null },
        confidence: { type: Number, default: null },
        hrReadiness: { type: Number, default: null }
      },
      score: { type: Number, default: null }, // 0–100
      result: { type: String, default: '' }, // 'Interview ready' | 'Needs improvement' | 'Not ready'
      strengths: { type: String, default: '' },
      improvements: { type: String, default: '' },
      feedback: { type: String, default: '' },
      evaluatedAt: { type: Date, default: null },
      evaluatedBy: { type: String, default: '' }
    }
  },
  { timestamps: true }
);

mockInterviewSessionSchema.index({ interviewerId: 1, date: 1 });
mockInterviewSessionSchema.index({ ownerTrainerId: 1, date: -1 });
mockInterviewSessionSchema.index({ studentId: 1, date: -1 });
mockInterviewSessionSchema.index({ status: 1, date: 1 });

export default mongoose.models.MockInterviewSession || mongoose.model('MockInterviewSession', mockInterviewSessionSchema);
