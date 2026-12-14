import mongoose from 'mongoose';
import Student from '../models/Student.js';
import {
  codiviaConfigured, CodiviaError, externalIdOf, linkStudent, createSsoTicket,
  getStudentProgress, getBatchProgress, getAllocations, setAllocations, gateOf,
  codiviaAppUrl, setStudentPassword
} from '../utils/codiviaClient.js';

// ============================================================================
// CODIVIA — live chart coding practice (separate app, linked server to server)
//   GET  /codivia/status                         is Codivia connected
//   GET  /codivia/me/account                     student: Codivia login email (same email + password as the portal)
//   PUT  /codivia/me/password                    student: set own Codivia password
//   POST /codivia/sso                            student: one-click sign-in link (not used by the portal now)
//   GET  /codivia/me/progress                    student: own scores + unlock gate
//   POST /codivia/students/progress              trainer / head: totals for many students
//   GET  /codivia/students/:id/progress          trainer / head: one student's scores
//   GET  /codivia/students/:id/allocations       trainer / head: departments + current access
//   PUT  /codivia/students/:id/allocations       trainer / head: give chart access
// Trainers only see / change their own students (trainerOwnsStudent); heads see all.
// ============================================================================

const CACHE_MS = 2 * 60 * 1000;
const progressCache = new Map(); // externalId → { at, data }

const fail = (res, e) => {
  const status = e instanceof CodiviaError ? e.status : 500;
  res.status(status).json({ error: e.message || 'Codivia request failed' });
};

const isStudentReq = (req) => req.user?.department === 'student' && Boolean(req.user?.studentId);

async function cachedProgress(externalId, fresh = false) {
  const hit = progressCache.get(externalId);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = await getStudentProgress(externalId);
  progressCache.set(externalId, { at: Date.now(), data });
  return data;
}

const isCertifiedText = (v) => /certified/i.test(String(v || '')) && !/non[\s-]?certified/i.test(String(v || ''));

export function registerCodiviaRoutes(router, { findStudentByAnyId, trainerOwnsStudent, isTrainerLeader }) {
  const isTrainingStaff = (req) => req.user?.department === 'training' || isTrainerLeader(req);

  // Student a trainer / head may act on, or null (sends the error response)
  async function staffStudent(req, res) {
    if (!isTrainingStaff(req)) { res.status(403).json({ error: 'Only trainers and training heads can do this.' }); return null; }
    const st = await findStudentByAnyId(String(req.params.id || ''));
    if (!st) { res.status(404).json({ error: 'Student not found' }); return null; }
    if (!trainerOwnsStudent(req, st)) { res.status(403).json({ error: 'This student is not allocated to you.' }); return null; }
    return st;
  }

  router.get('/codivia/status', (req, res) => res.json({ connected: codiviaConfigured() }));

  // Student signs in to Codivia (inside the portal) with this email and their own password.
  router.get('/codivia/me/account', async (req, res) => {
    try {
      if (!isStudentReq(req)) return res.status(403).json({ error: 'Please sign in with your student account.' });
      const st = await findStudentByAnyId(req.user.studentId);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const appUrl = codiviaAppUrl();
      if (!codiviaConfigured()) return res.json({ connected: false, appUrl, embedId: externalIdOf(st) });
      const acc = await linkStudent(st, { loginEmail: req.user.email, force: true });
      res.json({ connected: true, appUrl, embedId: externalIdOf(st), email: acc.email, codiviaId: acc.codiviaId, created: Boolean(acc.created) });
    } catch (e) { fail(res, e); }
  });

  router.put('/codivia/me/password', async (req, res) => {
    try {
      if (!isStudentReq(req)) return res.status(403).json({ error: 'Please sign in with your student account.' });
      const st = await findStudentByAnyId(req.user.studentId);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const password = String(req.body?.password || '');
      if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,72}$/.test(password)) {
        return res.status(400).json({ error: 'Password must be 8-72 characters with an uppercase letter, a lowercase letter, a number and a special character.' });
      }
      const { externalId } = await linkStudent(st);
      const acc = await setStudentPassword(externalId, password);
      res.json({ ok: true, email: acc.email });
    } catch (e) { fail(res, e); }
  });

  router.post('/codivia/sso', async (req, res) => {
    try {
      if (!isStudentReq(req)) return res.status(403).json({ error: 'Please sign in with your student account.' });
      const st = await findStudentByAnyId(req.user.studentId);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const { externalId } = await linkStudent(st);
      const ticket = await createSsoTicket(externalId);
      if (!ticket.url) return res.status(502).json({ error: 'Codivia APP_URL is not set on the Codivia server.' });
      res.json({ url: ticket.url, expiresAt: ticket.expiresAt });
    } catch (e) { fail(res, e); }
  });

  router.get('/codivia/me/progress', async (req, res) => {
    try {
      if (!isStudentReq(req)) return res.status(403).json({ error: 'Please sign in with your student account.' });
      const st = await findStudentByAnyId(req.user.studentId);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const nda = Boolean(st.portalPrefs?.codivia?.nda);
      const certified = isCertifiedText(st.certified);
      if (!codiviaConfigured()) return res.json({ connected: false, linked: false, nda, certified });
      let data;
      try {
        data = await cachedProgress(externalIdOf(st), req.query.fresh === '1');
      } catch (e) {
        if (e instanceof CodiviaError && e.status === 404) return res.json({ connected: true, linked: false, nda, certified, gate: gateOf(null) });
        throw e;
      }
      const gate = gateOf(data.summary);
      res.json({ connected: true, linked: true, nda, certified, gate: { ...gate, unlocked: gate.chartsOk && gate.accuracyOk && certified && nda }, ...data });
    } catch (e) { fail(res, e); }
  });

  router.post('/codivia/students/progress', async (req, res) => {
    try {
      if (!isTrainingStaff(req)) return res.status(403).json({ error: 'Only trainers and training heads can do this.' });
      if (!codiviaConfigured()) return res.json({ connected: false, results: {} });
      const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(Boolean).slice(0, 500);
      if (!ids.length) return res.json({ connected: true, results: {} });
      const objectIds = ids.filter((id) => mongoose.isValidObjectId(id));
      const students = await Student.find({ $or: [{ _id: { $in: objectIds } }, { studentId: { $in: ids } }] })
        .select('studentId name trainerId trainerName trainer batchName').lean();
      const mine = students.filter((st) => trainerOwnsStudent(req, st));
      if (!mine.length) return res.json({ connected: true, results: {} });
      const { results } = await getBatchProgress(mine.map(externalIdOf));
      const out = {};
      mine.forEach((st) => {
        const r = results[externalIdOf(st)];
        const row = r ? { linked: true, ...r, gate: gateOf({ totalWorked: r.worked, overallAvg: r.avg }) } : { linked: false };
        out[st.studentId] = row;
        out[String(st._id)] = row;
      });
      res.json({ connected: true, results: out });
    } catch (e) { fail(res, e); }
  });

  router.get('/codivia/students/:id/progress', async (req, res) => {
    try {
      const st = await staffStudent(req, res);
      if (!st) return;
      try {
        const data = await cachedProgress(externalIdOf(st), req.query.fresh === '1');
        res.json({ linked: true, gate: gateOf(data.summary), ...data });
      } catch (e) {
        if (e instanceof CodiviaError && e.status === 404) return res.json({ linked: false });
        throw e;
      }
    } catch (e) { fail(res, e); }
  });

  // Links the student first, so a trainer can give access before the student ever opens Codivia.
  router.get('/codivia/students/:id/allocations', async (req, res) => {
    try {
      const st = await staffStudent(req, res);
      if (!st) return;
      const { externalId } = await linkStudent(st);
      res.json(await getAllocations(externalId));
    } catch (e) { fail(res, e); }
  });

  router.put('/codivia/students/:id/allocations', async (req, res) => {
    try {
      const st = await staffStudent(req, res);
      if (!st) return;
      const depts = req.body?.depts;
      if (!depts || typeof depts !== 'object' || Array.isArray(depts)) return res.status(400).json({ error: 'depts is required' });
      const { externalId } = await linkStudent(st);
      const out = await setAllocations(externalId, depts);
      progressCache.delete(externalId);
      res.json(out);
    } catch (e) { fail(res, e); }
  });
}
