import SyllabusMaster from '../models/SyllabusMaster.js';
import CourseSyllabus from '../models/CourseSyllabus.js';
import { MARKS, modulesOfPlan } from '../utils/syllabusPlan.js';

// ============================================================================
// COURSE MASTER — one session list for several courses (see models/SyllabusMaster.js)
//   GET    /training/syllabus-master            every master list
//   PUT    /training/syllabus-master            save one ({ id?, rev, name, columns, sessions, plans })
//   POST   /training/syllabus-master/:id/send   write the DRAFT syllabus of the chosen courses
//   DELETE /training/syllabus-master/:id        remove the master only; course syllabuses stay
// Head of Training, Trainer Managers, Team Leads and Admin only.
// ============================================================================
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const low = (v) => line(v, 300).toLowerCase();
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ''));
const num = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const MAX_SESSIONS = 400;
const MAX_IN_COURSE = 200; // the most a course syllabus can hold

export function cleanMaster(body = {}) {
  const name = line(body.name, 80);
  if (!name) throw httpErr(400, 'Enter a name for this master list.');
  const columns = (Array.isArray(body.columns) ? body.columns : []).map((c) => line(c, 40)).filter(Boolean);
  if (!columns.length) throw httpErr(400, 'Add at least one course.');
  if (columns.length > 12) throw httpErr(400, 'A master list can have at most 12 courses.');
  if (new Set(columns.map(low)).size < columns.length) throw httpErr(400, 'Two courses have the same name.');
  const raw = Array.isArray(body.sessions) ? body.sessions : [];
  if (!raw.length) throw httpErr(400, 'Add at least one session.');
  if (raw.length > MAX_SESSIONS) throw httpErr(400, `A master list can have at most ${MAX_SESSIONS} sessions.`);
  const seen = new Set();
  const sessions = raw.map((s, i) => {
    const module = line(s?.module, 45), subject = line(s?.subject, 110);
    if (module.length < 2 || !subject) throw httpErr(400, `Session ${i + 1} needs a module and a session name.`);
    const key = `${low(module)}|${low(subject)}`;
    if (seen.has(key)) throw httpErr(400, `"${subject}" is there twice in ${module}. Give one of them another name.`);
    seen.add(key);
    const ppt = line(s.ppt, 500);
    return {
      module, subject, topics: String(s.topics ?? '').trim().slice(0, 2000), hours: num(s.hours, 0, 24, 2), days: Math.round(num(s.days, 1, 90, 1)),
      kind: line(s.kind, 40), ppt: /^https:\/\//i.test(ppt) ? ppt : '', fresherOnly: s.fresherOnly === true,
      marks: columns.map((_, c) => (MARKS.includes(s.marks?.[c]) ? s.marks[c] : ''))
    };
  });
  const taken = new Map();
  const plans = (Array.isArray(body.plans) ? body.plans : []).filter((p) => columns.includes(p?.column)).map((p) => {
    const courses = [...new Set((Array.isArray(p.courses) ? p.courses : []).map((c) => line(c, 120)).filter(Boolean))];
    courses.forEach((c) => {
      const k = low(c).replace(/[^a-z0-9]/g, '');
      if (taken.has(k)) throw httpErr(400, `"${c}" is chosen in two syllabuses. A course can have only one.`);
      taken.set(k, true);
    });
    return { column: p.column, fresher: p.fresher === true, courses };
  });
  return { name, nameKey: low(name), columns, sessions, plans };
}

export function registerSyllabusMasterRoutes(router, { canEdit, courseMatchKey, cleanModuleList }) {
  const wrap = (fn) => async (req, res) => {
    try {
      if (!canEdit(req)) throw httpErr(403, 'Only Admin, the Head of Training, Trainer Managers and Team Leads can use the Course Master.');
      await fn(req, res);
    } catch (e) {
      res.status(e.code === 11000 ? 409 : e.status || 500).json({ error: e.code === 11000 ? 'A master list with this name already exists.' : e.message });
    }
  };
  const who = (req) => req.user?.name || 'Head of Training';
  const find = async (id) => {
    const doc = isId(id) ? await SyllabusMaster.findById(id).lean() : null;
    if (!doc) throw httpErr(404, 'This master list is not there any more. Refresh the page.');
    return doc;
  };

  router.get('/training/syllabus-master', wrap(async (req, res) => {
    res.json(await SyllabusMaster.find({}).sort({ name: 1 }).lean());
  }));

  router.put('/training/syllabus-master', wrap(async (req, res) => {
    const data = cleanMaster(req.body);
    if (!req.body.id) {
      res.json((await SyllabusMaster.create({ ...data, updatedBy: who(req) })).toObject());
      return;
    }
    const old = await find(req.body.id);
    const saved = await SyllabusMaster.findOneAndUpdate({ _id: old._id, rev: Number(req.body.rev) || 0 }, { $set: { ...data, updatedBy: who(req) }, $inc: { rev: 1 } }, { new: true }).lean();
    if (!saved) throw httpErr(409, `${old.updatedBy || 'Someone'} changed this list after you opened it. Refresh the page and make your changes again.`);
    res.json(saved);
  }));

  router.post('/training/syllabus-master/:id/send', wrap(async (req, res) => {
    const doc = await find(req.params.id);
    const by = who(req);
    const jobs = doc.plans.flatMap((p) => p.courses.map((course) => ({ course, modules: cleanModuleList(modulesOfPlan(doc, p)), full: modulesOfPlan(doc, p).length })));
    if (!jobs.length) throw httpErr(400, 'Choose the portal courses for at least one syllabus first.');
    const bad = jobs.find((j) => !j.modules.length || j.full > MAX_IN_COURSE);
    if (bad) throw httpErr(400, bad.modules.length ? `${bad.course} would get ${bad.full} sessions. A course can have at most ${MAX_IN_COURSE}.` : `${bad.course} would get no sessions. Mark its sessions first.`);
    for (const j of jobs) {
      const courseKey = courseMatchKey(j.course);
      await CourseSyllabus.updateOne(
        { courseKey },
        { $set: { draftModules: j.modules, updatedBy: by }, $setOnInsert: { course: j.course, courseKey, modules: [], status: 'draft' } },
        { upsert: true }
      );
    }
    await SyllabusMaster.updateOne({ _id: doc._id }, { $set: { sentAt: new Date(), sentBy: by } });
    res.json({ courses: jobs.map((j) => ({ course: j.course, modules: j.modules.length })) });
  }));

  router.delete('/training/syllabus-master/:id', wrap(async (req, res) => {
    const doc = await find(req.params.id);
    await SyllabusMaster.deleteOne({ _id: doc._id });
    res.json({ ok: true });
  }));
}
