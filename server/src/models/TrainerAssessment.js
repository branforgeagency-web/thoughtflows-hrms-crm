import mongoose from 'mongoose';

const trainerAssessmentSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true
  },
  type: {
    type: String,
    default: 'Weekly Test'
  },
  course: {
    type: String,
    default: ''
  },
  batch: {
    type: String,
    default: ''
  },
  trainerId: { type: String, default: '' },
  trainerName: { type: String, default: '' },
  topic: String,
  date: String,
  timeLimit: {
    type: String,
    default: '45 min'
  },
  totalMarks: {
    type: Number,
    default: 50
  },
  passMark: {
    type: Number,
    default: 35
  },
  studentsCount: {
    type: Number,
    default: 0
  },
  status: {
    type: String,
    default: 'Active'
  },
  testCode: {
    type: String,
    default: ''
  },
  openDate: {
    type: String,
    default: ''
  },
  closeDate: {
    type: String,
    default: ''
  },
  publishResult: {
    type: Boolean,
    default: true
  },
  scores: {
    type: Map,
    of: Number,
    default: {}
  },
  rationale: {
    type: String,
    default: ''
  },
  // 'online' = MCQ test taken in the Student Portal and graded automatically
  // Set when the test belongs to a Test Series (open to a whole course, no batch)
  seriesId: { type: String, default: '', index: true },
  seriesOrder: { type: Number, default: 0 },
  // Academy level of a Test Series test: 1 = Class Practice, 2 = Exam 1, 3 = Exam 2 (0 = no level,
  // open to every student of the course). A levelled test is open only to the students a trainer
  // allocated it to; Level 2 / 3 can be allocated only after the student passed the level before.
  level: { type: Number, default: 0 },
  allocated: {
    type: [{ studentId: String, by: String, at: { type: Date, default: Date.now } }],
    default: []
  },
  // A test with no level that a trainer allocated to chosen students: only those students
  // see it (set on the first allocation; "Open to every student" clears it).
  allocateOnly: { type: Boolean, default: false },
  mode: { type: String, enum: ['offline', 'online'], default: 'offline' },
  durationMin: { type: Number, default: null },
  questions: {
    type: [{
      q: String,
      options: [String],
      answer: Number,
      marks: { type: Number, default: 1 },
      chapter: { type: String, default: '' },
      rationale: { type: String, default: '' },
      audioRationaleUrl: { type: String, default: '' },
      audioRationaleText: { type: String, default: '' },
      // Question-bank fields (Test Series → Questions)
      qType: { type: String, default: 'MCQ' }, // MCQ | True/False
      negMarks: { type: Number, default: 0 }, // deducted for a wrong answer (unanswered = 0)
      bonusMarks: { type: Number, default: 0 }, // > 0: everyone gets these marks for this question
      topic: { type: String, default: '' },
      subject: { type: String, default: '' },
      language: { type: String, default: 'English' },
      hint: { type: String, default: '' },
      difficulty: { type: String, default: '' }, // Easy | Medium | Hard
      font: { type: String, default: '' }, // font family the question is shown in
      passage: { type: String, default: '' }, // shared reading passage shown above the question
      instruction: { type: String, default: '' }, // instruction part shown above the question
      // Students flag a wrong / unclear question from the test screen
      reports: {
        type: [{ studentId: String, studentName: String, reason: String, at: { type: Date, default: Date.now } }],
        default: []
      }
    }],
    default: []
  }
}, {
  timestamps: true
});

// Indexes for the dashboard / portal queries that filter and sort on these fields
trainerAssessmentSchema.index({ batch: 1, createdAt: -1 });
trainerAssessmentSchema.index({ trainerId: 1, createdAt: -1 });

// Test series: level gating and series catalogue order
trainerAssessmentSchema.index({ seriesId: 1, level: 1 });
trainerAssessmentSchema.index({ seriesId: 1, seriesOrder: 1, createdAt: 1 });

export default mongoose.models.TrainerAssessment || mongoose.model('TrainerAssessment', trainerAssessmentSchema);
