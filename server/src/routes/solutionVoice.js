import mongoose from 'mongoose';
import TrainerAssessment from '../models/TrainerAssessment.js';
import TestAttempt from '../models/TestAttempt.js';
import BankQuestion from '../models/BankQuestion.js';
import SharedQuestionSet from '../models/SharedQuestionSet.js';
import Student from '../models/Student.js';
import { solutionVoice } from '../utils/solutionVoice.js';

const err = (status, message) => Object.assign(new Error(message), { status });

// The question is always read from the database, never taken from the browser. A student
// gets it only where the solution is already shown to them: a test they have submitted with
// published results, or a question their trainer shared with them.
async function findQuestion({ source, id, index }, req, courseQuestion) {
  const user = req.user;
  if (!mongoose.isValidObjectId(id)) throw err(404, 'Question not found');
  // Topic tests of Courses & Tests keep their own rules on who may see an answer (courseLearning.js)
  if (source === 'attempt' || source === 'topic') return courseQuestion(req, { source, id, index });
  let studentId = '';
  if (user?.department === 'student') {
    studentId = String(user.studentId || '').trim();
    if (!studentId && user.email) studentId = (await Student.findOne({ email: String(user.email).toLowerCase() }).select('studentId').lean())?.studentId || '';
    if (!studentId) throw err(403, 'Student not found');
  }
  if (source === 'test') {
    const i = Number(index);
    const test = Number.isInteger(i) && i >= 0 ? await TrainerAssessment.findById(id).select('questions seriesId publishResult rationale').lean() : null;
    const q = test?.questions?.[i];
    if (!q) throw err(404, 'Question not found');
    if (studentId && (test.publishResult === false || !(await TestAttempt.exists({ assessmentId: test._id, studentId, status: 'submitted' })))) {
      throw err(403, 'The solution opens after you submit the test and the results are published.');
    }
    return { ...q, rationale: q.rationale || test.rationale || '' };
  }
  if (source === 'bank') {
    if (studentId && !(await SharedQuestionSet.exists({ studentIds: studentId, questionIds: String(id) }))) throw err(403, 'This question is not shared with you.');
    const q = await BankQuestion.findById(id).select('q options answer rationale passage').lean();
    if (!q) throw err(404, 'Question not found');
    return q;
  }
  throw err(400, 'Question not found');
}

export function registerSolutionVoiceRoutes(router, { courseQuestion }) {
  // { source: 'test' | 'bank' | 'attempt' | 'topic', id, index?, lang, start } → { status: ready | working | failed, url?, text?, error? }
  router.post('/voice/solution', async (req, res) => {
    try {
      const { lang = 'en', start = false } = req.body || {};
      const question = await findQuestion(req.body || {}, req, courseQuestion);
      const isStudent = req.user?.department === 'student';
      res.json(await solutionVoice({ question, lang: String(lang), start: Boolean(start), isStudent, userKey: String(req.user?.studentId || req.user?.email || req.user?.sub || '') }));
    } catch (e) {
      if (!e.status) console.error('solution voice:', e);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'The voice explanation could not be opened.' });
    }
  });
}
