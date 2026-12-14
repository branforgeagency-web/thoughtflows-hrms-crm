import mongoose from 'mongoose';
import crypto from 'crypto';
import Student from '../models/Student.js';
import Trainer from '../models/Trainer.js';
import LiveClassSession from '../models/LiveClassSession.js';
import AppSetting from '../models/AppSetting.js';
import BankQuestion from '../models/BankQuestion.js';
import TrainerRequest from '../models/TrainerRequest.js';
import IncentivePayout from '../models/IncentivePayout.js';
import StaffAnnouncement from '../models/StaffAnnouncement.js';
import QuestionSubmission from '../models/QuestionSubmission.js';
import SubjectPod from '../models/SubjectPod.js';
import ExpertProfile from '../models/ExpertProfile.js';
import TrainerDocument from '../models/TrainerDocument.js';
import { loadAcademicPolicy, clearAcademicPolicyCache, ACADEMIC_POLICY_KEY, DEFAULT_ACADEMIC_POLICY } from '../utils/trainerAcademicPolicy.js';

// ============================================================================
// TRAINER 360 (part 2)
//   Trainer requests desk     /trainer360/requests*
//   Trainer team per student  /trainer360/trainer-team   (primary · secondary · tertiary · responsible)
//   Incentive payouts         /trainer360/incentives*    (pending → approved → paid)
//   Announcements             /trainer360/announcements* (management · academic · guideline updates)
//   Question approval queue   /trainer360/question-submissions*
//   Subject pods              /trainer360/pods*
//   Expert & freelancer network /trainer360/experts*
//   Policy configuration      /trainer360/policy*
//   Trainer documents         /trainer360/documents*
// ============================================================================

const IST = 330;
const istYmd = (d = new Date()) => new Date(new Date(d).getTime() + IST * 60000).toISOString().slice(0, 10);
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));
const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const num = (v, d = 0) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? d : Number(v));
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
const listOf = (v, max = 30) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => clean(x, 80)).filter(Boolean).slice(0, max);

const REQ_LABEL = { shift_change: 'Shift change', attendance_correction: 'Attendance correction', academic_escalation: 'Academic escalation' };
const DOC_TYPES = { certificate: 'Coding certificate (CPC / CIC …)', degree: 'Degree / education', id_proof: 'ID proof', address_proof: 'Address proof', resume: 'Resume', experience: 'Experience letter', other: 'Other' };
const DOC_MIME = /^(application\/pdf|image\/(jpeg|jpg|png|webp))$/i;
const MAX_DOC_BYTES = 10 * 1024 * 1024;

export function registerTrainer360bRoutes(router, deps) {
  const {
    isTrainerLeader, pushNotification, notifyTrainingLeaders, canManageTrainerHours, isTrainerManagerUser,
    canManageTestSeries, cleanBankQuestion, bankChanged, studentBatchOf, batchMatchKey, perfIsCertified,
    isS3Configured, presignPutUrl, signedUrlForStoredFile
  } = deps;
  const notify = (p) => Promise.resolve().then(() => pushNotification(p)).catch(() => {});
  const isStudent = (req) => req.user?.department === 'student';
  const leader = (req) => !isStudent(req) && isTrainerLeader(req);
  const boss = (req) => !isStudent(req) && canManageTrainerHours(req); // Head of Training / Admin
  const money = (req) => boss(req) || isTrainerManagerUser(req);
  const myTid = (req) => String(req.user?.trainerId || req.user?.sub || req.user?.id || req.user?._id || '').trim();
  const myName = (req) => String(req.user?.name || req.user?.userName || 'Trainer');
  const staff = (req) => { if (isStudent(req)) throw httpErr(403, 'Not allowed'); };
  const needLeader = (req) => { if (!leader(req)) throw httpErr(403, 'Only the Head of Training, Trainer Manager or Team Lead can do this.'); };
  const trainerById = async (id) => (id ? Trainer.findOne({ trainerId: String(id) }).select('trainerId trainerName branchName').lean() : null);

  // =========================================================================
  // TRAINER REQUESTS DESK
  // =========================================================================
  router.get('/trainer360/requests', async (req, res) => {
    try {
      staff(req);
      const q = leader(req) && req.query.scope === 'all' ? {} : { trainerId: myTid(req) };
      if (req.query.status) q.status = String(req.query.status);
      res.json(await TrainerRequest.find(q).sort({ status: 1, createdAt: -1 }).limit(300).lean());
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/requests', async (req, res) => {
    try {
      staff(req);
      const b = req.body || {};
      if (!REQ_LABEL[b.type]) throw httpErr(400, 'Pick the request type');
      if (!clean(b.reason, 1000)) throw httpErr(400, 'Write the reason');
      if (b.type !== 'academic_escalation' && !isYmd(b.date)) throw httpErr(400, 'Pick the date');
      if (b.type === 'shift_change' && !clean(b.requestedShift)) throw httpErr(400, 'Pick the shift you want');
      if (b.type === 'attendance_correction' && !clean(b.correction)) throw httpErr(400, 'Write what should be corrected');
      if (b.type === 'academic_escalation' && !clean(b.subject)) throw httpErr(400, 'Write the subject');
      const t = await trainerById(myTid(req));
      const doc = await TrainerRequest.create({
        type: b.type, trainerId: myTid(req), trainerName: t?.trainerName || myName(req), branch: t?.branchName || req.user?.branch || '',
        date: isYmd(b.date) ? b.date : '', toDate: isYmd(b.toDate) ? b.toDate : '',
        currentShift: clean(b.currentShift, 60), requestedShift: clean(b.requestedShift, 60), correction: clean(b.correction, 300),
        subject: clean(b.subject, 200), studentId: clean(b.studentId, 60), batch: clean(b.batch, 120),
        priority: ['normal', 'high', 'urgent'].includes(b.priority) ? b.priority : 'normal', reason: clean(b.reason, 1000)
      });
      notifyTrainingLeaders({ type: 'trainer_request', title: `${REQ_LABEL[doc.type]} request: ${doc.trainerName}`, message: `${doc.subject || doc.requestedShift || doc.correction || ''}${doc.date ? ` · ${doc.date}` : ''} — ${doc.reason.slice(0, 160)}. Open Trainer 360 → Requests.` }).catch(() => {});
      res.status(201).json(doc);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/requests/:id', async (req, res) => {
    try {
      staff(req);
      const doc = mongoose.isValidObjectId(req.params.id) ? await TrainerRequest.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Request not found');
      const { decision, note } = req.body || {};
      if (decision === 'withdrawn') {
        if (doc.trainerId !== myTid(req) || doc.status !== 'pending') throw httpErr(403, 'You can withdraw only your own pending request.');
        doc.status = 'withdrawn';
      } else {
        needLeader(req);
        if (doc.trainerId === myTid(req)) throw httpErr(403, 'You cannot decide your own request.');
        if (!['approved', 'rejected', 'resolved'].includes(decision)) throw httpErr(400, 'Pick a decision');
        if (decision === 'rejected' && !clean(note)) throw httpErr(400, 'Write why it is rejected');
        doc.status = decision; doc.decidedBy = myName(req); doc.decidedAt = new Date(); doc.decisionNote = clean(note, 500);
        notify({ audience: 'trainer', recipientId: doc.trainerId, recipientName: doc.trainerName, type: 'trainer_request', title: `${REQ_LABEL[doc.type]} ${decision}`, message: `${myName(req)}${doc.decisionNote ? `: ${doc.decisionNote}` : ''}` });
      }
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // TRAINER TEAM PER STUDENT — primary · secondary · tertiary · responsible
  // =========================================================================
  const ROLE_FIELDS = { secondary: ['secondaryTrainerId', 'secondaryTrainerName'], tertiary: ['tertiaryTrainerId', 'tertiaryTrainerName'], responsible: ['responsibleTrainerId', 'responsibleTrainerName'] };
  const teamView = (s) => ({
    _id: String(s._id), studentId: s.studentId || String(s._id), name: s.name, batch: studentBatchOf(s), course: s.course || '', branch: s.branch || '',
    primary: { id: s.trainerId || '', name: s.trainerName || '' },
    secondary: { id: s.secondaryTrainerId || '', name: s.secondaryTrainerName || '' },
    tertiary: { id: s.tertiaryTrainerId || '', name: s.tertiaryTrainerName || '' },
    responsible: { id: s.responsibleTrainerId || s.trainerId || '', name: s.responsibleTrainerName || s.trainerName || '' }
  });
  const TEAM_SELECT = 'studentId name batchName course branch trainerId trainerName secondaryTrainerId secondaryTrainerName tertiaryTrainerId tertiaryTrainerName responsibleTrainerId responsibleTrainerName';

  router.get('/trainer360/trainer-team', async (req, res) => {
    try {
      staff(req);
      const me = myTid(req);
      let students;
      const batch = clean(req.query.batch, 120);
      if (leader(req)) {
        const q = { batchName: { $nin: ['', null] } };
        students = await Student.find(q).select(TEAM_SELECT).limit(3000).lean();
        if (batch) students = students.filter((s) => batchMatchKey(studentBatchOf(s)) === batchMatchKey(batch));
        else students = students.slice(0, 400);
      } else {
        students = await Student.find({ $or: [{ trainerId: me }, { secondaryTrainerId: me }, { tertiaryTrainerId: me }, { responsibleTrainerId: me }] }).select(TEAM_SELECT).lean();
        if (batch) students = students.filter((s) => batchMatchKey(studentBatchOf(s)) === batchMatchKey(batch));
      }
      const roster = await Trainer.find({ active: { $ne: false } }).select('trainerId trainerName branchName').sort({ trainerName: 1 }).lean();
      res.json({
        students: students.map(teamView).map((s) => ({ ...s, myRoles: ['primary', 'secondary', 'tertiary', 'responsible'].filter((r) => s[r].id && s[r].id === me) })),
        trainers: roster.filter((t) => t.trainerId).map((t) => ({ trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '' }))
      });
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/trainer-team', async (req, res) => {
    try {
      staff(req);
      const b = req.body || {};
      const ids = [...new Set((Array.isArray(b.studentIds) ? b.studentIds : []).map(String))].slice(0, 300);
      if (!ids.length) throw httpErr(400, 'Pick at least one student');
      const sts = await Student.find({ $or: [{ studentId: { $in: ids } }, { _id: { $in: ids.filter((i) => mongoose.isValidObjectId(i)) } }] });
      if (!sts.length) throw httpErr(404, 'Students not found');
      const me = myTid(req);
      if (!leader(req) && sts.some((s) => s.trainerId !== me)) throw httpErr(403, 'Only the primary trainer or Head / Manager / TL can set the trainer team.');
      const set = {};
      const assigned = [];
      for (const [role, [idF, nameF]] of Object.entries(ROLE_FIELDS)) {
        if (b[role] === undefined) continue;
        const id = clean(b[role], 80);
        if (!id) { set[idF] = ''; set[nameF] = ''; continue; }
        const t = await trainerById(id);
        if (!t) throw httpErr(404, `Trainer ${id} not found`);
        set[idF] = t.trainerId; set[nameF] = t.trainerName;
        assigned.push({ role, t });
      }
      if (!Object.keys(set).length) throw httpErr(400, 'Nothing to change');
      for (const s of sts) {
        for (const [role, [idF]] of Object.entries(ROLE_FIELDS)) {
          if (role !== 'responsible' && set[idF] && set[idF] === s.trainerId) throw httpErr(400, `${set[ROLE_FIELDS[role][1]]} is already ${s.name}'s primary trainer.`);
        }
      }
      await Student.updateMany({ _id: { $in: sts.map((s) => s._id) } }, { $set: set });
      for (const { role, t } of assigned) {
        notify({ audience: 'trainer', recipientId: t.trainerId, recipientName: t.trainerName, type: 'trainer_team', title: `You are ${role} trainer for ${sts.length} student(s)`, message: `${myName(req)} set you as ${role} trainer: ${sts.slice(0, 6).map((s) => s.name).join(', ')}${sts.length > 6 ? '…' : ''}` });
      }
      res.json({ updated: sts.length });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // INCENTIVE PAYOUTS — from the Hours Scorecard; pending → approved → paid
  // =========================================================================
  router.get('/trainer360/incentives', async (req, res) => {
    try {
      staff(req);
      const q = {};
      if (isMonth(req.query.month)) q.month = req.query.month;
      if (!(money(req) && req.query.scope === 'all')) q.trainerId = myTid(req);
      res.json({ canManage: boss(req), canView: money(req), items: await IncentivePayout.find(q).sort({ month: -1, amount: -1 }).limit(500).lean() });
    } catch (e) { fail(res, e); }
  });

  // rows come from the Hours Scorecard the Head is looking at (same month)
  router.post('/trainer360/incentives/generate', async (req, res) => {
    try {
      if (!boss(req)) throw httpErr(403, 'Only the Head of Training or Admin can generate incentives.');
      const { month, rows = [], targetHours, rate } = req.body || {};
      if (!isMonth(month)) throw httpErr(400, 'Pick the month');
      if (month >= istYmd().slice(0, 7)) throw httpErr(400, 'Generate incentives after the month is over.');
      let created = 0, updated = 0, skipped = 0;
      for (const r of (Array.isArray(rows) ? rows : []).slice(0, 500)) {
        const extra = Math.max(0, num(r.extraHours));
        const tid = clean(r.trainerId, 80);
        if (!tid || extra <= 0) continue;
        const existing = await IncentivePayout.findOne({ month, trainerId: tid });
        const amount = Math.round(extra * num(rate));
        if (existing) {
          if (existing.status !== 'pending') { skipped += 1; continue; }
          Object.assign(existing, { hours: num(r.hours), extraHours: extra, targetHours: num(targetHours, 90), rate: num(rate), amount });
          await existing.save(); updated += 1;
        } else {
          await IncentivePayout.create({ month, trainerId: tid, trainerName: clean(r.trainerName, 120), branch: clean(r.branch, 80), hours: num(r.hours), targetHours: num(targetHours, 90), extraHours: extra, rate: num(rate), amount, generatedBy: myName(req) });
          created += 1;
        }
      }
      res.json({ created, updated, skipped });
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/incentives/:id', async (req, res) => {
    try {
      if (!boss(req)) throw httpErr(403, 'Only the Head of Training or Admin can approve or pay incentives.');
      const doc = mongoose.isValidObjectId(req.params.id) ? await IncentivePayout.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Not found');
      const { action, amount, note, paymentRef } = req.body || {};
      const by = myName(req);
      if (action === 'approve') {
        if (doc.status !== 'pending') throw httpErr(400, 'Only pending incentives can be approved');
        if (amount !== undefined && amount !== '') doc.amount = Math.max(0, Math.round(num(amount, doc.amount)));
        doc.status = 'approved'; doc.approvedBy = by; doc.approvedAt = new Date(); doc.note = clean(note, 300) || doc.note;
      } else if (action === 'reject') {
        if (!clean(note)) throw httpErr(400, 'Write why');
        doc.status = 'rejected'; doc.note = clean(note, 300); doc.approvedBy = by; doc.approvedAt = new Date();
      } else if (action === 'pay') {
        if (doc.status !== 'approved') throw httpErr(400, 'Approve it before marking it paid');
        doc.status = 'paid'; doc.paidBy = by; doc.paidAt = new Date(); doc.paymentRef = clean(paymentRef, 120);
      } else if (action === 'reopen') {
        if (doc.status === 'paid') throw httpErr(400, 'A paid incentive cannot be reopened');
        doc.status = 'pending'; doc.approvedBy = ''; doc.approvedAt = null;
      } else throw httpErr(400, 'Unknown action');
      await doc.save();
      if (['approve', 'pay', 'reject'].includes(action)) {
        const word = { approve: 'approved', pay: 'paid', reject: 'not approved' }[action];
        notify({ audience: 'trainer', recipientId: doc.trainerId, recipientName: doc.trainerName, type: 'incentive', title: `Incentive ${word}: ${doc.month}`, message: `${doc.extraHours} extra hours · ₹${doc.amount.toLocaleString('en-IN')}${doc.note ? ` · ${doc.note}` : ''}${doc.paymentRef ? ` · Ref ${doc.paymentRef}` : ''}` });
      }
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // ANNOUNCEMENTS — management · academic updates · coding-guideline updates
  // =========================================================================
  router.get('/trainer360/announcements', async (req, res) => {
    try {
      staff(req);
      const me = myTid(req);
      const t = await trainerById(me);
      const myBranch = String(t?.branchName || req.user?.branch || '').toLowerCase();
      const pods = await SubjectPod.find({ 'trainers.trainerId': me }).select('_id').lean();
      const myPods = new Set(pods.map((p) => String(p._id)));
      const q = {};
      if (req.query.category) q.category = String(req.query.category);
      let list = await StaffAnnouncement.find(q).sort({ pinned: -1, createdAt: -1 }).limit(200).lean();
      if (!leader(req)) {
        list = list.filter((a) => (!a.branch || (myBranch && myBranch.includes(a.branch.toLowerCase()))) && (!a.podId || myPods.has(a.podId)));
      }
      res.json(list.map((a) => ({ ...a, read: (a.readBy || []).includes(me), readCount: (a.readBy || []).length, readBy: undefined })));
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/announcements', async (req, res) => {
    try {
      needLeader(req);
      const b = req.body || {};
      if (!['management', 'academic', 'guideline'].includes(b.category)) throw httpErr(400, 'Pick a category');
      if (!clean(b.title, 160)) throw httpErr(400, 'Write a title');
      const doc = await StaffAnnouncement.create({
        category: b.category, title: clean(b.title, 160), body: clean(b.body, 5000), codeSet: clean(b.codeSet, 60),
        effectiveFrom: isYmd(b.effectiveFrom) ? b.effectiveFrom : '', link: clean(b.link, 500), branch: clean(b.branch, 80),
        podId: mongoose.isValidObjectId(b.podId) ? String(b.podId) : '', pinned: Boolean(b.pinned), createdBy: myName(req), readBy: [myTid(req)]
      });
      res.status(201).json(doc);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/announcements/:id/read', async (req, res) => {
    try {
      staff(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(404, 'Not found');
      await StaffAnnouncement.updateOne({ _id: req.params.id }, { $addToSet: { readBy: myTid(req) } });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/announcements/:id', async (req, res) => {
    try {
      needLeader(req);
      const doc = mongoose.isValidObjectId(req.params.id) ? await StaffAnnouncement.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Not found');
      if (typeof req.body?.pinned === 'boolean') doc.pinned = req.body.pinned;
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  router.delete('/trainer360/announcements/:id', async (req, res) => {
    try {
      needLeader(req);
      if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(404, 'Not found');
      await StaffAnnouncement.deleteOne({ _id: req.params.id });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // QUESTION APPROVAL QUEUE — trainers propose, Head / Manager approve into the bank
  // =========================================================================
  router.get('/trainer360/question-submissions', async (req, res) => {
    try {
      staff(req);
      const canDecide = canManageTestSeries(req);
      const q = canDecide && req.query.scope !== 'mine' ? {} : { trainerId: myTid(req) };
      if (req.query.status) q.status = String(req.query.status);
      res.json({ canDecide, items: await QuestionSubmission.find(q).sort({ status: -1, createdAt: -1 }).limit(300).lean() });
    } catch (e) { fail(res, e); }
  });

  router.post('/trainer360/question-submissions', async (req, res) => {
    try {
      staff(req);
      const b = req.body || {};
      const options = (Array.isArray(b.options) ? b.options : []).map((o) => clean(o, 1000)).filter(Boolean).slice(0, 6);
      if (!clean(b.q, 4000)) throw httpErr(400, 'Write the question');
      if (options.length < 2) throw httpErr(400, 'Give at least two options');
      const answer = Math.round(num(b.answer, -1));
      if (answer < 0 || answer >= options.length) throw httpErr(400, 'Pick the correct answer');
      const doc = await QuestionSubmission.create({
        q: clean(b.q, 4000), options, answer, rationale: clean(b.rationale, 4000), subject: clean(b.subject, 120), topic: clean(b.topic, 120),
        difficulty: ['Easy', 'Medium', 'Hard'].includes(b.difficulty) ? b.difficulty : '', qType: options.length === 2 && /^true$/i.test(options[0]) ? 'True/False' : 'MCQ',
        language: clean(b.language, 40) || 'English', trainerId: myTid(req), trainerName: myName(req)
      });
      res.status(201).json(doc);
    } catch (e) { fail(res, e); }
  });

  router.put('/trainer360/question-submissions/:id', async (req, res) => {
    try {
      staff(req);
      const doc = mongoose.isValidObjectId(req.params.id) ? await QuestionSubmission.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Not found');
      const { decision, note } = req.body || {};
      if (decision === 'withdraw') {
        if (doc.trainerId !== myTid(req) || doc.status === 'approved') throw httpErr(403, 'You can withdraw only your own question that is not approved yet.');
        await QuestionSubmission.deleteOne({ _id: doc._id });
        return res.json({ ok: true });
      }
      if (!canManageTestSeries(req)) throw httpErr(403, 'Only the Head of Trainer or Trainer Manager can approve questions.');
      if (doc.status !== 'pending') throw httpErr(400, 'Already decided');
      if (decision === 'approved') {
        // Allow small edits by the reviewer before it goes in
        const e = req.body?.edit || {};
        const raw = {
          q: e.q ?? doc.q, options: e.options ?? doc.options, answer: e.answer ?? doc.answer, rationale: e.rationale ?? doc.rationale,
          subject: e.subject ?? doc.subject, topic: e.topic ?? doc.topic, difficulty: e.difficulty ?? doc.difficulty, qType: doc.qType, language: doc.language
        };
        const { question, error } = cleanBankQuestion(raw);
        if (error) throw httpErr(400, error);
        const bq = await BankQuestion.create({ ...question, testId: '', order: 0, createdBy: `${doc.trainerName} (approved by ${myName(req)})` });
        bankChanged();
        doc.status = 'approved'; doc.bankQuestionId = String(bq._id);
      } else if (decision === 'rejected') {
        if (!clean(note)) throw httpErr(400, 'Write what needs to change');
        doc.status = 'rejected';
      } else throw httpErr(400, 'Approve or reject');
      doc.note = clean(note, 500); doc.decidedBy = myName(req); doc.decidedAt = new Date();
      await doc.save();
      notify({ audience: 'trainer', recipientId: doc.trainerId, recipientName: doc.trainerName, type: 'question_approval', title: doc.status === 'approved' ? 'Your question was added to the Question Bank' : 'Changes needed on your question', message: `${doc.q.replace(/<[^>]+>/g, '').slice(0, 120)}${doc.note ? ` — ${doc.note}` : ''}` });
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // SUBJECT PODS — with pod-wise performance
  // =========================================================================
  router.get('/trainer360/pods', async (req, res) => {
    try {
      staff(req);
      const pods = await SubjectPod.find({ active: true }).sort({ name: 1 }).lean();
      const policy = await loadAcademicPolicy();
      const allIds = [...new Set(pods.flatMap((p) => p.trainers.map((t) => t.trainerId)))];
      const now = new Date(Date.now() + IST * 60000);
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - IST * 60000);
      const [students, classes] = await Promise.all([
        allIds.length ? Student.find({ trainerId: { $in: allIds } }).select('trainerId assessmentScore mockScore isCertified certifiedAt certificationStatus examResult placementStatus').lean() : [],
        allIds.length ? LiveClassSession.find({ trainerId: { $in: allIds }, startedAt: { $gte: monthStart } }).select('trainerId startedAt endedAt').lean() : []
      ]);
      const pass = policy.weakPassMark;
      const out = pods.map((p) => {
        const ids = new Set(p.trainers.map((t) => t.trainerId));
        const st = students.filter((s) => ids.has(s.trainerId));
        const scored = st.filter((s) => typeof s.assessmentScore === 'number');
        const mins = classes.filter((c) => ids.has(c.trainerId)).reduce((sum, c) => sum + Math.min(240, Math.max(0, ((c.endedAt ? new Date(c.endedAt) : new Date()) - new Date(c.startedAt)) / 60000)), 0);
        const perTrainer = p.trainers.map((t) => {
          const mine = st.filter((s) => s.trainerId === t.trainerId);
          const sc = mine.filter((s) => typeof s.assessmentScore === 'number');
          return { ...t, students: mine.length, assessmentAvg: sc.length ? Math.round(sc.reduce((a, s) => a + s.assessmentScore, 0) / sc.length) : null, weak: mine.filter((s) => (typeof s.assessmentScore === 'number' && s.assessmentScore < pass) || (typeof s.mockScore === 'number' && s.mockScore < pass)).length };
        });
        return {
          ...p,
          isMember: p.trainers.some((t) => t.trainerId === myTid(req)),
          stats: {
            trainers: p.trainers.length, students: st.length,
            assessmentAvg: scored.length ? Math.round(scored.reduce((a, s) => a + s.assessmentScore, 0) / scored.length) : null,
            weak: perTrainer.reduce((a, t) => a + t.weak, 0),
            certified: st.filter((s) => { try { return perfIsCertified(s); } catch (_) { return Boolean(s.isCertified || s.certifiedAt); } }).length,
            classHoursThisMonth: Math.round(mins / 6) / 10
          },
          perTrainer
        };
      });
      res.json({ canManage: leader(req), pods: out });
    } catch (e) { fail(res, e); }
  });

  async function podBody(b) {
    const ids = [...new Set((Array.isArray(b.trainerIds) ? b.trainerIds : []).map(String))].slice(0, 100);
    const trainers = ids.length ? await Trainer.find({ trainerId: { $in: ids } }).select('trainerId trainerName branchName').lean() : [];
    const lead = b.leadTrainerId ? trainers.find((t) => t.trainerId === b.leadTrainerId) || await trainerById(b.leadTrainerId) : null;
    return {
      name: clean(b.name, 80), subject: clean(b.subject, 80), description: clean(b.description, 300),
      trainers: trainers.map((t) => ({ trainerId: t.trainerId, trainerName: t.trainerName, branch: t.branchName || '' })),
      leadTrainerId: lead?.trainerId || '', leadTrainerName: lead?.trainerName || ''
    };
  }
  router.post('/trainer360/pods', async (req, res) => {
    try {
      needLeader(req);
      const body = await podBody(req.body || {});
      if (!body.name) throw httpErr(400, 'Name the pod');
      res.status(201).json(await SubjectPod.create({ ...body, createdBy: myName(req) }));
    } catch (e) { fail(res, e); }
  });
  router.put('/trainer360/pods/:id', async (req, res) => {
    try {
      needLeader(req);
      const doc = mongoose.isValidObjectId(req.params.id) ? await SubjectPod.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Pod not found');
      if (req.body?.active === false) doc.active = false;
      else { const body = await podBody(req.body || {}); if (!body.name) throw httpErr(400, 'Name the pod'); Object.assign(doc, body); }
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // EXPERT & FREELANCER NETWORK
  // =========================================================================
  router.get('/trainer360/experts', async (req, res) => {
    try {
      staff(req);
      const list = await ExpertProfile.find(req.query.all ? {} : { active: true }).sort({ name: 1 }).lean();
      const lead = leader(req);
      res.json({
        canManage: lead,
        experts: list.map((x) => ({
          ...x,
          // contact & money only for leaders
          phone: lead ? x.phone : '', email: lead ? x.email : '', ratePerHour: lead ? x.ratePerHour : null,
          engagements: lead ? x.engagements : (x.engagements || []).map((g) => ({ date: g.date, topic: g.topic, batch: g.batch, status: g.status })),
          totalHours: (x.engagements || []).filter((g) => g.status !== 'cancelled').reduce((a, g) => a + (g.hours || 0), 0),
          unpaid: lead ? (x.engagements || []).filter((g) => g.status === 'done').reduce((a, g) => a + (g.amount || 0), 0) : null
        }))
      });
    } catch (e) { fail(res, e); }
  });

  const expertBody = (b) => ({
    name: clean(b.name, 120), type: ['freelancer', 'industry_expert', 'guest_faculty'].includes(b.type) ? b.type : 'freelancer',
    phone: clean(b.phone, 20), email: clean(b.email, 120), organisation: clean(b.organisation, 120), subjects: listOf(b.subjects),
    certifications: listOf(b.certifications), languages: listOf(b.languages), city: clean(b.city, 80), ratePerHour: Math.max(0, num(b.ratePerHour)),
    availability: clean(b.availability, 200), notes: clean(b.notes, 1000), rating: b.rating === '' || b.rating === undefined ? null : Math.min(5, Math.max(1, num(b.rating, 0)))
  });
  router.post('/trainer360/experts', async (req, res) => {
    try {
      needLeader(req);
      const body = expertBody(req.body || {});
      if (!body.name) throw httpErr(400, 'Name is required');
      res.status(201).json(await ExpertProfile.create({ ...body, createdBy: myName(req) }));
    } catch (e) { fail(res, e); }
  });
  router.put('/trainer360/experts/:id', async (req, res) => {
    try {
      needLeader(req);
      const doc = mongoose.isValidObjectId(req.params.id) ? await ExpertProfile.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Not found');
      const b = req.body || {};
      if (b.active === false || b.active === true) doc.active = b.active;
      if (b.profile) { const body = expertBody(b.profile); if (!body.name) throw httpErr(400, 'Name is required'); Object.assign(doc, body); }
      if (b.addEngagement) {
        const g = b.addEngagement;
        if (!isYmd(g.date) || !clean(g.topic)) throw httpErr(400, 'Engagement needs a date and topic');
        const hours = Math.max(0.5, num(g.hours, 1));
        doc.engagements.push({ date: g.date, topic: clean(g.topic, 160), batch: clean(g.batch, 120), trainerName: clean(g.trainerName, 120), hours, amount: g.amount !== undefined && g.amount !== '' ? Math.max(0, num(g.amount)) : Math.round(hours * (doc.ratePerHour || 0)), status: 'planned', by: myName(req) });
      }
      if (b.engagementId && b.engagementStatus) {
        const g = doc.engagements.id(b.engagementId);
        if (!g) throw httpErr(404, 'Engagement not found');
        if (!['planned', 'done', 'paid', 'cancelled'].includes(b.engagementStatus)) throw httpErr(400, 'Bad status');
        g.status = b.engagementStatus;
        if (b.feedback !== undefined) g.feedback = clean(b.feedback, 500);
      }
      await doc.save();
      res.json(doc);
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // POLICY CONFIGURATION — one page for the Head of Training
  //   hours: target & incentive rate (existing Hours Scorecard policy)
  //   ranking: scorecard weights (existing Performance Ranking policy)
  //   academic: weak pass mark, revision mark, doubt SLA, recovery target (new)
  // =========================================================================
  router.get('/trainer360/policy', async (req, res) => {
    try {
      staff(req);
      res.json({ canEdit: boss(req), academic: await loadAcademicPolicy(true) });
    } catch (e) { fail(res, e); }
  });
  router.put('/trainer360/policy/academic', async (req, res) => {
    try {
      if (!boss(req)) throw httpErr(403, 'Only the Head of Training or Admin can change the policy.');
      const b = req.body || {};
      const c = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Math.round(num(v, d))));
      const value = {
        weakPassMark: c(b.weakPassMark, 30, 95, DEFAULT_ACADEMIC_POLICY.weakPassMark),
        revisionMark: c(b.revisionMark, 30, 95, DEFAULT_ACADEMIC_POLICY.revisionMark),
        doubtSlaHours: c(b.doubtSlaHours, 1, 168, DEFAULT_ACADEMIC_POLICY.doubtSlaHours),
        recoveryTargetScore: c(b.recoveryTargetScore, 50, 100, DEFAULT_ACADEMIC_POLICY.recoveryTargetScore)
      };
      await AppSetting.findOneAndUpdate({ key: ACADEMIC_POLICY_KEY }, { $set: { key: ACADEMIC_POLICY_KEY, value, updatedBy: myName(req) } }, { upsert: true });
      clearAcademicPolicyCache();
      res.json(value);
    } catch (e) { fail(res, e); }
  });

  // =========================================================================
  // TRAINER DOCUMENTS — upload to S3, Head / Manager verify
  // =========================================================================
  const docAccess = (req, tid) => { if (tid !== myTid(req) && !leader(req)) throw httpErr(403, 'Not allowed'); };
  router.get('/trainer360/documents', async (req, res) => {
    try {
      staff(req);
      const tid = leader(req) && req.query.trainerId ? String(req.query.trainerId) : (leader(req) && req.query.scope === 'all' ? '' : myTid(req));
      const q = tid ? { trainerId: tid } : {};
      if (req.query.status) q.status = String(req.query.status);
      res.json({ types: DOC_TYPES, canReview: leader(req), items: await TrainerDocument.find(q).sort({ createdAt: -1 }).limit(500).lean() });
    } catch (e) { fail(res, e); }
  });
  router.post('/trainer360/documents/upload-url', async (req, res) => {
    try {
      staff(req);
      const { docType, mimeType, fileSize, fileName } = req.body || {};
      if (!DOC_TYPES[docType]) throw httpErr(400, 'Choose the document type');
      if (!DOC_MIME.test(String(mimeType || ''))) throw httpErr(400, 'Upload a PDF or a photo (JPG / PNG)');
      if (num(fileSize) > MAX_DOC_BYTES) throw httpErr(413, 'The limit is 10 MB per document');
      if (!isS3Configured()) throw httpErr(503, 'File storage is not configured on the server');
      const safe = String(fileName || 'document').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'document';
      const storageKey = `trainer-documents/${myTid(req).replace(/[^a-zA-Z0-9_-]/g, '_')}/${docType}/${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${safe}`;
      const uploadUrl = presignPutUrl({ key: storageKey, expiresIn: 900 });
      if (!uploadUrl) throw httpErr(503, 'File storage is not configured on the server');
      res.json({ uploadUrl, storageKey });
    } catch (e) { fail(res, e); }
  });
  router.post('/trainer360/documents', async (req, res) => {
    try {
      staff(req);
      const b = req.body || {};
      const me = myTid(req);
      if (!DOC_TYPES[b.docType]) throw httpErr(400, 'Choose the document type');
      const prefix = `trainer-documents/${me.replace(/[^a-zA-Z0-9_-]/g, '_')}/`;
      if (!String(b.storageKey || '').startsWith(prefix)) throw httpErr(400, 'Upload the file first');
      const t = await trainerById(me);
      const doc = await TrainerDocument.create({ trainerId: me, trainerName: t?.trainerName || myName(req), docType: b.docType, title: clean(b.title, 120) || DOC_TYPES[b.docType], fileName: clean(b.fileName, 160), mimeType: clean(b.mimeType, 80), fileSize: num(b.fileSize), storageKey: b.storageKey });
      res.status(201).json(doc);
    } catch (e) { fail(res, e); }
  });
  router.get('/trainer360/documents/:id/file', async (req, res) => {
    try {
      const doc = mongoose.isValidObjectId(req.params.id) ? await TrainerDocument.findById(req.params.id).lean() : null;
      if (!doc) throw httpErr(404, 'Document not found');
      if (isStudent(req)) throw httpErr(403, 'Not allowed');
      docAccess(req, doc.trainerId);
      const url = signedUrlForStoredFile({ storageKey: doc.storageKey, expiresIn: 900, download: Boolean(req.query.download), fileName: doc.fileName });
      if (!url) throw httpErr(503, 'File storage is not configured on the server');
      res.redirect(url);
    } catch (e) { fail(res, e); }
  });
  router.put('/trainer360/documents/:id/review', async (req, res) => {
    try {
      needLeader(req);
      const doc = mongoose.isValidObjectId(req.params.id) ? await TrainerDocument.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Document not found');
      const { status, remark } = req.body || {};
      if (!['Verified', 'Rejected'].includes(status)) throw httpErr(400, 'Verify or reject');
      if (status === 'Rejected' && !clean(remark)) throw httpErr(400, 'Write why it is rejected');
      Object.assign(doc, { status, remark: clean(remark, 300), reviewedBy: myName(req), reviewedAt: new Date() });
      await doc.save();
      notify({ audience: 'trainer', recipientId: doc.trainerId, recipientName: doc.trainerName, type: 'trainer_document', title: `Document ${status.toLowerCase()}: ${doc.title}`, message: doc.remark || '' });
      res.json(doc);
    } catch (e) { fail(res, e); }
  });
  router.delete('/trainer360/documents/:id', async (req, res) => {
    try {
      staff(req);
      const doc = mongoose.isValidObjectId(req.params.id) ? await TrainerDocument.findById(req.params.id) : null;
      if (!doc) throw httpErr(404, 'Document not found');
      if (doc.trainerId !== myTid(req) || doc.status === 'Verified') throw httpErr(403, 'You can remove only your own document that is not verified yet.');
      await TrainerDocument.deleteOne({ _id: doc._id });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
}
