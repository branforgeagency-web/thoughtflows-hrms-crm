import mongoose from 'mongoose';
import Batch from '../models/Batch.js';
import CourseSyllabus from '../models/CourseSyllabus.js';
import LmsAccessRequest from '../models/LmsAccessRequest.js';
import TrainingFolder from '../models/TrainingFolder.js';
import TrainingMaterial from '../models/TrainingMaterial.js';
import { DEFAULT_COURSE_FEE_RATES } from '../constants/courses.js';
import { courseSyllabusKeys } from '../utils/courseSyllabusFor.js';
import { cleanPath, parentOf } from '../utils/folderPath.js';

// ============================================================================
// LMS files by course
//   A Head / Manager links a folder to its course(s) once. From then on its files show
//   by themselves to:
//     • trainers who have that course's syllabus (Course Syllabus → allocation)
//     • students of that course, when the folder is also open to students
//   A folder without its own setting follows the folder above it. A folder linked to nothing
//   stays as before: only by allocation (trainers) or assignment to a batch (students).
//   Anything else can be requested; the Head / Manager gives access to that one file.
// ============================================================================
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
const WAITING = ['pending', 'rejected'];
const isApproved = (m) => !WAITING.includes(m?.approvalStatus);

// All folders, kept for a few seconds; dropped at once when one is changed here
let kept = null;
export const clearFolderAccess = () => { kept = null; };
function folderList() {
  if (kept && Date.now() - kept.at < 15000) return kept.promise;
  const mine = { at: Date.now() };
  mine.promise = Promise.all([TrainingFolder.find().select('name courses forStudents order').lean(), TrainingMaterial.distinct('folder')])
    .then(([docs, used]) => ({ byName: new Map(docs.map((f) => [f.name, f])), names: [...new Set([...docs.map((f) => f.name), ...used.map((x) => String(x || '').trim())])].filter(Boolean) }))
    .catch((e) => { if (kept === mine) kept = null; throw e; });
  kept = mine;
  return mine.promise;
}
// The setting that counts for a folder: its own, else that of the nearest folder above it
function settingOf(path, byName) {
  for (let p = cleanPath(path); p; p = parentOf(p)) {
    const f = byName.get(p);
    if (Array.isArray(f?.courses)) return { courses: f.courses, forStudents: Boolean(f.forStudents) };
  }
  return { courses: [], forStudents: false };
}
// who: { all } or { keys: Set of course keys }
const covers = (setting, who) => setting.courses.length > 0 && (who.all || setting.courses.some((c) => courseSyllabusKeys(c).some((k) => who.keys.has(k))));
const keysOf = (courses) => new Set(courses.flatMap((c) => courseSyllabusKeys(c)));

// Which courses' files this trainer gets
async function trainerCourses(d, req) {
  if (req.user?.department !== 'training') return { keys: new Set() };
  if (!d.isLimitedTrainer(req)) return { all: true }; // Team Leads see every syllabus
  const me = d.myTrainerId(req);
  if (!me) return { keys: new Set() };
  await d.allocateMySyllabi(req).catch((e) => console.warn('[syllabus] automatic allocation:', e.message)); // the syllabi of their own batches
  const [allocated, teaching] = await Promise.all([
    CourseSyllabus.find({ 'allocatedTo.trainerId': me }).select('course').lean(),
    Batch.find({ $or: [{ trainerId: me }, { 'stages.trainerId': me }], status: { $nin: ['Archived', 'Completed'] } }).distinct('course')
  ]);
  const keys = keysOf(allocated.map((c) => c.course));
  // A course without a published syllabus has nothing to allocate: its trainers get it by teaching it
  const others = teaching.filter((c) => c && !courseSyllabusKeys(c).some((k) => keys.has(k)));
  if (others.length) {
    const published = new Set((await CourseSyllabus.find({ courseKey: { $in: [...keysOf(others)] }, 'modules.0': { $exists: true } }).select('courseKey').lean()).map((c) => c.courseKey));
    others.filter((c) => !courseSyllabusKeys(c).some((k) => published.has(k))).forEach((c) => courseSyllabusKeys(c).forEach((k) => keys.add(k)));
  }
  return { keys };
}
const studentKey = (st) => String(st?.studentId || st?._id || '');
const studentWho = (st) => ({ keys: keysOf([st?.course]) });

// → (material) => true when the trainer gets it through their course
export async function trainerCourseTest(d, req) {
  const who = await trainerCourses(d, req);
  if (!who.all && !who.keys.size) return () => false;
  const { byName } = await folderList();
  const memo = new Map();
  return (m) => {
    if (!isApproved(m)) return false;
    const f = String(m.folder || '');
    if (!memo.has(f)) memo.set(f, covers(settingOf(f, byName), who));
    return memo.get(f);
  };
}
// → (material) => '' | 'request' | 'course': how the student gets it (batch assignments are checked by the caller)
export async function studentAccessTest(st) {
  const me = studentKey(st);
  const who = studentWho(st);
  const { byName } = await folderList();
  return (m) => {
    if (!me || !isApproved(m)) return '';
    if ((m.allowedStudents || []).some((a) => a.studentId === me)) return 'request';
    const s = settingOf(m.folder, byName);
    return s.forStudents && covers(s, who) ? 'course' : '';
  };
}
// The files a student gets by course or by an approved request, in folder order
export async function materialsForStudent(st) {
  const { byName, names } = await folderList();
  const who = studentWho(st);
  const mine = names.filter((n) => { const s = settingOf(n, byName); return s.forStudents && covers(s, who); });
  const list = await TrainingMaterial.find({
    approvalStatus: { $nin: WAITING },
    $or: [{ folder: { $in: mine } }, { 'allowedStudents.studentId': studentKey(st) || '-' }]
  }).sort({ createdAt: -1 });
  const place = (f) => (f ? [...(parentOf(f) ? place(parentOf(f)) : []), [byName.get(f)?.order ?? 1e9, f]] : []);
  const byPlace = (a, b) => {
    const x = place(a.folder), y = place(b.folder);
    for (let i = 0; i < Math.min(x.length, y.length); i += 1) { const c = x[i][0] - y[i][0] || x[i][1].localeCompare(y[i][1], undefined, { numeric: true }); if (c) return c; }
    return x.length - y.length || (a.order ?? 1e9) - (b.order ?? 1e9);
  };
  return list.sort(byPlace);
}

export function registerLmsAccessRoutes(router, d) {
  const err = (status, message) => Object.assign(new Error(message), { status });
  const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
  const manages = (req) => d.canManageTrainingMaterials(req);
  const managersOnly = (req) => { if (!manages(req)) throw err(403, 'Only the Head of Trainer or Trainer Manager can do this.'); };

  // The signed-in trainer or student
  async function personOf(req) {
    const dept = req.user?.department;
    if (dept === 'student') {
      const st = await d.findPortalStudent({ studentId: req.user?.studentId, email: req.user?.email });
      if (!st) throw err(404, 'No student record is linked to this login.');
      return { kind: 'student', personId: studentKey(st), personName: st.name || '', email: st.email || '', branch: st.branch || '', course: st.course || '', batch: d.studentBatchOf(st) || '', st };
    }
    const id = d.myTrainerId(req) || String(req.user?.sub || '');
    if (dept !== 'training' || !id || await d.canSeeAll(req)) throw err(403, 'Only trainers and students can request files.');
    return { kind: 'trainer', personId: id, personName: req.user?.name || '', email: String(req.user?.email || '').toLowerCase(), branch: req.user?.branch || '' };
  }
  // Which files this person can already open, and which they may ask for
  async function testsFor(req, who) {
    if (who.kind === 'student') {
      const has = await studentAccessTest(who.st);
      const { byName } = await folderList();
      return {
        has: (m) => Boolean(has(m)) || Boolean(who.batch && (m.assignments || []).some((a) => a.batch === who.batch)),
        // Titles of trainers' own files are not shown to students; Canva decks are only presented in class
        listed: (m) => m.linkType !== 'canva' && settingOf(m.folder, byName).forStudents && settingOf(m.folder, byName).courses.length > 0
      };
    }
    const auto = await trainerCourseTest(d, req);
    return { has: (m) => auto(m) || d.isMaterialAllocatedToUser(m, req.user), listed: () => true };
  }
  const LISTED = 'title folder fileName fileFormat description linkType approvalStatus assignments.batch allocatedTrainers allowedStudents createdAt';

  // ---- Folder → courses ------------------------------------------------------
  router.get('/training/lms-access/courses', async (req, res) => {
    try {
      managersOnly(req);
      const [syllabi, running] = await Promise.all([
        CourseSyllabus.find({ 'modules.0': { $exists: true } }).select('course').lean(),
        Batch.distinct('course', { status: { $nin: ['Archived', 'Completed'] } })
      ]);
      // One line per course, however it is spelled
      const codeOf = new Map(DEFAULT_COURSE_FEE_RATES.flatMap((c) => [c.code, c.name, `${c.code}${c.name}`].map((n) => [keyOf(n), c.code])));
      const out = new Map();
      const add = (name, syllabus) => {
        const course = codeOf.get(keyOf(name)) || clean(name, 160);
        const k = keyOf(course);
        if (!k) return;
        out.set(k, { course, syllabus: Boolean(out.get(k)?.syllabus || syllabus) });
      };
      syllabi.forEach((c) => add(c.course, true));
      running.forEach((c) => add(c, false));
      DEFAULT_COURSE_FEE_RATES.forEach((c) => add(c.code, false));
      res.json([...out.values()].sort((a, b) => b.syllabus - a.syllabus || a.course.localeCompare(b.course, undefined, { numeric: true })));
    } catch (e) { fail(res, e); }
  });
  // { name: full folder path, courses: [names] | null (follow the folder above), forStudents }
  router.put('/training/lms-access/folder', async (req, res) => {
    try {
      managersOnly(req);
      const name = cleanPath(req.body?.name);
      if (!name) throw err(400, 'Choose a folder');
      await d.ensureTrainingFolder(req, name);
      const list = req.body?.courses;
      const seen = new Set();
      const courses = Array.isArray(list) ? list.map((c) => clean(c, 160)).filter((c) => keyOf(c) && !seen.has(keyOf(c)) && seen.add(keyOf(c))).slice(0, 60) : null;
      await TrainingFolder.updateOne({ name }, courses ? { $set: { courses, forStudents: courses.length > 0 && req.body?.forStudents === true } } : { $unset: { courses: '', forStudents: '' } });
      clearFolderAccess();
      res.json(await TrainingFolder.findOne({ name }).lean());
    } catch (e) { fail(res, e); }
  });

  // ---- Requests --------------------------------------------------------------
  // Files the signed-in trainer / student can't open yet (names only)
  router.get('/training/lms-access/catalog', async (req, res) => {
    try {
      const who = await personOf(req);
      const { has, listed } = await testsFor(req, who);
      const [docs, open] = await Promise.all([
        TrainingMaterial.find({ approvalStatus: { $nin: WAITING } }).select(LISTED).sort({ folder: 1, createdAt: -1 }).lean(),
        LmsAccessRequest.find({ kind: who.kind, personId: who.personId, status: 'pending' }).select('materialId').lean()
      ]);
      const asked = new Set(open.map((r) => r.materialId));
      res.json(docs.filter((m) => listed(m) && !has(m)).slice(0, 1500).map((m) => ({
        id: String(m._id), title: m.title, folder: m.folder || '', format: m.linkType === 'canva' ? 'Canva' : m.fileFormat || '', asked: asked.has(String(m._id))
      })));
    } catch (e) { fail(res, e); }
  });

  router.get('/training/lms-access/requests', async (req, res) => {
    try {
      if (manages(req)) {
        const since = new Date(Date.now() - 90 * 864e5);
        const [waiting, done] = await Promise.all([
          LmsAccessRequest.find({ status: 'pending' }).sort({ createdAt: 1 }).limit(500).lean(),
          LmsAccessRequest.find({ status: { $ne: 'pending' }, decidedAt: { $gte: since } }).sort({ decidedAt: -1 }).limit(300).lean()
        ]);
        return res.json({ canDecide: true, items: [...waiting, ...done] });
      }
      const who = await personOf(req);
      res.json({ canDecide: false, items: await LmsAccessRequest.find({ kind: who.kind, personId: who.personId }).sort({ createdAt: -1 }).limit(50).lean() });
    } catch (e) { fail(res, e); }
  });

  // { materialId } for a file of the list, or { need: 'what they are looking for' }; reason
  router.post('/training/lms-access/requests', async (req, res) => {
    try {
      const { st, ...person } = await personOf(req);
      const reason = clean(req.body?.reason, 500);
      const materialId = String(req.body?.materialId || '');
      let title = clean(req.body?.need, 300);
      let folder = '';
      if (materialId) {
        const m = mongoose.isValidObjectId(materialId) ? await TrainingMaterial.findById(materialId).select(LISTED).lean() : null;
        const { has, listed } = await testsFor(req, { ...person, st });
        if (!m || !isApproved(m) || !listed(m)) throw err(404, 'This file is not available any more.');
        if (has(m)) throw err(409, 'You already have this file.');
        title = m.title; folder = m.folder || '';
      } else if (title.length < 3) throw err(400, 'Write which file or topic you need.');
      const open = await LmsAccessRequest.find({ kind: person.kind, personId: person.personId, status: 'pending' }).select('materialId title').lean();
      if (open.some((r) => (materialId ? r.materialId === materialId : !r.materialId && r.title.toLowerCase() === title.toLowerCase()))) throw err(409, 'You already asked for this. Please wait for the answer.');
      if (open.length >= 20) throw err(429, 'You have 20 requests waiting. Please wait for the answers first.');
      const doc = await LmsAccessRequest.create({ ...person, materialId, title, folder, reason });
      d.notifyManagers({
        type: 'lms_access', title: `LMS file requested: ${title}`.slice(0, 180),
        message: `${person.personName} (${person.kind === 'student' ? `student${person.course ? `, ${person.course}` : ''}` : 'trainer'}) asks for this file.${reason ? ` Reason: ${reason}` : ''} Open PPTs and materials to answer.`
      }).catch(() => {});
      res.status(201).json(doc);
    } catch (e) { fail(res, e); }
  });

  // Taking back one's own waiting request
  router.delete('/training/lms-access/requests/:id', async (req, res) => {
    try {
      const who = await personOf(req);
      const r = mongoose.isValidObjectId(req.params.id) ? await LmsAccessRequest.deleteOne({ _id: req.params.id, kind: who.kind, personId: who.personId, status: 'pending' }) : null;
      if (!r?.deletedCount) throw err(404, 'This request was already answered.');
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  const listOf = (kind) => (kind === 'student' ? { field: 'allowedStudents', id: 'studentId' } : { field: 'allocatedTrainers', id: 'trainerId' });
  const tell = (r, title, message) => {
    const p = { type: 'lms_access', title: title.slice(0, 180), message };
    return Promise.resolve(r.kind === 'student' ? d.notifyStudent(r.personId, p) : d.pushNotification({ audience: 'trainer', recipientId: r.personId, recipientName: r.personName, ...p })).catch(() => {});
  };
  // { decision: 'approved', materialIds? } · { decision: 'rejected', note } · { decision: 'removed' } takes given access back
  router.put('/training/lms-access/requests/:id', async (req, res) => {
    try {
      managersOnly(req);
      const { decision } = req.body || {};
      if (!['approved', 'rejected', 'removed'].includes(decision)) throw err(400, 'Approve or decline');
      const r = mongoose.isValidObjectId(req.params.id) ? await LmsAccessRequest.findById(req.params.id).lean() : null;
      if (!r) throw err(404, 'Request not found');
      const from = decision === 'removed' ? 'approved' : 'pending';
      if (r.status !== from) throw err(409, 'This request was already answered. Refresh the list.');
      const note = clean(req.body?.note, 400);
      if (decision === 'rejected' && !note) throw err(400, 'Write a short reason, so they know why.');
      const { field, id } = listOf(r.kind);

      let files = [];
      if (decision === 'approved') {
        const asked = Array.isArray(req.body?.materialIds) && req.body.materialIds.length ? req.body.materialIds : [r.materialId];
        const ids = [...new Set(asked.map(String))].filter((x) => mongoose.isValidObjectId(x)).slice(0, 50);
        files = ids.length ? await TrainingMaterial.find({ _id: { $in: ids }, approvalStatus: { $nin: WAITING } }).select('title linkType').lean() : [];
        if (!files.length) throw err(400, r.materialId ? 'This file is no longer in the library.' : 'Choose the file to give.');
        if (r.kind === 'student' && files.some((f) => f.linkType === 'canva')) throw err(400, 'Canva presentations are shown in class only. Choose a PDF or video for a student.');
      }
      // Claimed first, so two managers answering together can't both decide
      const by = req.user?.name || '';
      const claim = await LmsAccessRequest.updateOne({ _id: r._id, status: from }, { $set: { status: decision, decidedBy: by, decidedAt: new Date(), ...(decision === 'removed' ? {} : { decisionNote: note }) } });
      if (!claim.modifiedCount) throw err(409, 'This request was already answered. Refresh the list.');
      try {
        if (decision === 'approved') {
          const granted = [];
          for (const f of files) {
            const out = await TrainingMaterial.updateOne(
              { _id: f._id, [`${field}.${id}`]: { $ne: r.personId } },
              { $push: { [field]: { [id]: r.personId, name: r.personName, ...(r.kind === 'trainer' ? { email: r.email } : {}), by, at: new Date() } } }
            );
            granted.push({ id: String(f._id), title: f.title, added: out.modifiedCount > 0 });
          }
          await LmsAccessRequest.updateOne({ _id: r._id }, { $set: { granted } });
        } else if (decision === 'removed') {
          const ids = (r.granted || []).filter((g) => g.added).map((g) => g.id);
          if (ids.length) await TrainingMaterial.updateMany({ _id: { $in: ids } }, { $pull: { [field]: { [id]: r.personId } } });
        }
      } catch (e) {
        await LmsAccessRequest.updateOne({ _id: r._id }, { $set: { status: from } }).catch(() => {});
        throw e;
      }
      if (decision === 'approved') tell(r, `You can open: ${files.map((f) => f.title).join(', ')}`, `${by || 'Your Trainer Head'} approved your request.${note ? ` ${note}` : ''} It is in your LMS library now.`);
      if (decision === 'rejected') tell(r, `File request declined: ${r.title}`, `${by || 'Your Trainer Head'}: ${note}`);
      res.json(await LmsAccessRequest.findById(r._id).lean());
    } catch (e) { fail(res, e); }
  });
}
