import crypto from 'crypto';
import mongoose from 'mongoose';
import Student from '../models/Student.js';
import BrandforgeShare from '../models/BrandforgeShare.js';
import { normalizeDept } from '../middleware/auth.js';
import { isS3Configured, putObjectBuffer, getObjectBuffer, deleteObjectIn, s3Bucket } from '../utils/s3Storage.js';
import { brandforgeConfigured, BrandforgeError, pushStory, withdrawStory, pingBrandforge } from '../utils/brandforgeClient.js';

// ============================================================================
// SHARE WITH BRANDFORGE — CPC cleared and placed students (with photos) that
// trainers and the CCCP team send to the BrandForge HRMS (marketing agency).
//   GET    /brandforge/status                 is BrandForge connected (?check=1 also pings it)
//   GET    /brandforge/students?q=            pick a student to fill the form (trainers: own students)
//   GET    /brandforge/shares?kind&q&mine&page  shared stories (trainers: their own; CCCP / heads: all)
//   POST   /brandforge/shares                 share { kind, studentRef?, …fields, photo, thumb }
//   PUT    /brandforge/shares/:id             edit (photo optional) and send again
//   POST   /brandforge/shares/:id/resend      send again after a failure
//   DELETE /brandforge/shares/:id             remove here and on BrandForge
// Saved here first, then pushed; failed sends are retried every 10 minutes.
// ============================================================================

const KINDS = ['certified', 'placed'];
const PHOTO_MAX = 1.5 * 1024 * 1024;
const THUMB_MAX = 200 * 1024;
const PHOTO_PREFIX = 'brandforge-shares/';
const SHARE_TEAMS = ['training', 'cccp', 'admin', 'leadership'];

const escapeRegex = (v = '') => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clip = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const ymdOrEmpty = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '').trim()) ? String(v).trim() : '');

const MAGIC = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8,
  png: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  webp: (b) => b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP'
};
// { mime, ext, buf, dataUrl } for a valid photo data URL, else throws a 400 / 413 message
function readPhoto(dataUrl, max, label = 'photo') {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw Object.assign(new Error(`Upload a JPG, PNG or WebP ${label}.`), { status: 400 });
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || !MAGIC[m[1]](buf)) throw Object.assign(new Error(`That ${label} is not a valid image.`), { status: 400 });
  if (buf.length > max) throw Object.assign(new Error(`The ${label} is too large — please use a smaller photo.`), { status: 413 });
  return { mime: `image/${m[1]}`, ext: m[1] === 'jpeg' ? 'jpg' : m[1], buf, dataUrl: String(dataUrl) };
}

const fail = (res, e) => res.status(e.status && e.status < 600 ? e.status : 500).json({ error: e.message || 'Request failed' });

// Text fields from the form, cleaned
function fieldsFrom(body = {}, kind) {
  const f = {
    studentCode: clip(body.studentCode, 40),
    name: clip(body.name),
    course: clip(body.course),
    branch: clip(body.branch),
    trainerName: clip(body.trainerName),
    note: String(body.note ?? '').trim().slice(0, 1000)
  };
  if (kind === 'certified') Object.assign(f, { credential: clip(body.credential, 60), clearedOn: ymdOrEmpty(body.clearedOn), score: clip(body.score, 20), company: '', jobRole: '', package: '', placedOn: '', location: '' });
  else Object.assign(f, { company: clip(body.company), jobRole: clip(body.jobRole), package: clip(body.package, 60), placedOn: ymdOrEmpty(body.placedOn), location: clip(body.location), credential: clip(body.credential, 60), clearedOn: '', score: '' });
  return f;
}
function checkFields(kind, f) {
  if (!KINDS.includes(kind)) return 'Choose CPC Cleared or Placed.';
  if (!f.name) return "Enter the student's name.";
  if (kind === 'certified' && !f.credential) return 'Enter the certification cleared (e.g. CPC).';
  if (kind === 'placed' && !f.company) return 'Enter the company the student was placed in.';
  return '';
}

async function loadPhotoDataUrl(share) {
  if (share.photo?.key && isS3Configured()) {
    const buf = await getObjectBuffer(share.photo.key);
    return `data:${share.photo.mime || 'image/jpeg'};base64,${buf.toString('base64')}`;
  }
  const withData = await BrandforgeShare.findById(share._id).select('+photoData').lean();
  return withData?.photoData || '';
}

// Push to BrandForge and record the result on the share (never throws)
async function syncShare(share, photoDataUrl = '') {
  const prev = share.sync || {};
  let sync;
  try {
    const photo = photoDataUrl || await loadPhotoDataUrl(share);
    const out = await pushStory(share, { photo, thumb: share.thumb });
    sync = { status: 'sent', at: new Date(), error: '', attempts: (prev.attempts || 0) + 1, remoteId: String(out.id || prev.remoteId || '') };
  } catch (e) {
    const notConnected = e instanceof BrandforgeError && e.status === 503;
    sync = { status: notConnected ? 'pending' : 'failed', at: new Date(), error: String(e.message || 'Send failed').slice(0, 300), attempts: (prev.attempts || 0) + (notConnected ? 0 : 1), remoteId: prev.remoteId || '' };
  }
  await BrandforgeShare.updateOne({ _id: share._id }, { $set: { sync } });
  share.sync = sync;
  return sync;
}

// Retry failed / waiting sends every 10 minutes (up to 30 attempts each)
let retryTimer = null;
function startRetryWorker() {
  if (retryTimer) return;
  retryTimer = setInterval(async () => {
    if (!brandforgeConfigured() || mongoose.connection.readyState !== 1) return;
    try {
      const due = await BrandforgeShare.find({ 'sync.status': { $in: ['failed', 'pending'] }, 'sync.attempts': { $lt: 30 } }).sort({ updatedAt: 1 }).limit(10);
      for (const s of due) await syncShare(s);
    } catch (e) { console.warn('BrandForge retry failed:', e.message); }
  }, 10 * 60 * 1000);
  retryTimer.unref?.();
}

export function registerBrandforgeShareRoutes(router, { trainerOwnsStudent, isTrainerLeader }) {
  const deptOf = (req) => normalizeDept(req.user?.department, req.user?.role);
  const myId = (req) => String(req.user?.sub || req.user?._id || req.user?.id || req.user?.email || '');
  const canShare = (req) => SHARE_TEAMS.includes(deptOf(req));
  // CCCP, heads, leadership and admin see / manage every share; trainers only their own
  const seesAll = (req) => ['cccp', 'admin', 'leadership'].includes(deptOf(req)) || (deptOf(req) === 'training' && isTrainerLeader(req));
  const teamOf = (req) => ({ training: isTrainerLeader(req) ? 'Training Head' : 'Trainer', cccp: 'CCCP', admin: 'Admin', leadership: 'Leadership' }[deptOf(req)] || 'ThoughtFlows');
  const canManage = (req, share) => seesAll(req) || String(share.sharedBy?.id || '') === myId(req);

  const toClient = (req, s) => ({
    id: String(s._id), kind: s.kind, studentRef: s.studentRef, studentCode: s.studentCode, name: s.name,
    course: s.course, branch: s.branch, trainerName: s.trainerName,
    credential: s.credential, clearedOn: s.clearedOn, score: s.score,
    company: s.company, jobRole: s.jobRole, package: s.package, placedOn: s.placedOn, location: s.location,
    note: s.note, thumb: s.thumb, sharedBy: { name: s.sharedBy?.name || '', team: s.sharedBy?.team || '' },
    sync: { status: s.sync?.status || 'pending', at: s.sync?.at || null, error: s.sync?.error || '' },
    createdAt: s.createdAt, updatedAt: s.updatedAt, canEdit: canManage(req, s)
  });

  const guard = (req, res) => {
    if (canShare(req)) return true;
    res.status(403).json({ error: 'Only trainers and the CCCP team can share students with BrandForge.' });
    return false;
  };

  async function storePhoto(share, photo) {
    const oldKey = share.photo?.key || '';
    if (isS3Configured()) {
      const key = `${PHOTO_PREFIX}${share._id}/${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${photo.ext}`;
      await putObjectBuffer(key, photo.buf, photo.mime);
      share.photo = { key, mime: photo.mime };
      share.photoData = '';
    } else {
      share.photo = { key: '', mime: photo.mime };
      share.photoData = photo.dataUrl;
    }
    if (oldKey.startsWith(PHOTO_PREFIX) && oldKey !== share.photo.key) await deleteObjectIn(s3Bucket(), oldKey).catch(() => {});
  }

  router.get('/brandforge/status', async (req, res) => {
    if (!guard(req, res)) return;
    const connected = brandforgeConfigured();
    if (!connected || !req.query.check) return res.json({ connected });
    try { await pingBrandforge(); res.json({ connected, reachable: true }); } catch (e) { res.json({ connected, reachable: false, error: e.message }); }
  });

  // Student picker: fills name, ID, course, branch, trainer, certification and placement from the record
  router.get('/brandforge/students', async (req, res) => {
    try {
      if (!guard(req, res)) return;
      const q = clip(req.query.q, 60);
      if (q.length < 2) return res.json([]);
      const rx = new RegExp(escapeRegex(q), 'i');
      const own = deptOf(req) === 'training' && !isTrainerLeader(req);
      const rows = await Student.find({ $or: [{ name: rx }, { studentId: rx }, { phone: rx }] })
        .select('name studentId course branch location trainerId trainerName trainer handoverStatus certified examDate examStatus placementCompany placementRole placementPackage placementStatus')
        .limit(own ? 400 : 20).lean();
      const mine = (own ? rows.filter((st) => trainerOwnsStudent(req, st)) : rows).slice(0, 20);
      res.json(mine.map((st) => {
        const cert = String(st.certified || '');
        const certified = /certified/i.test(cert) && !/non[\s-]?certified/i.test(cert);
        return {
          id: String(st._id), studentId: st.studentId || '', name: st.name || '', course: st.course || '',
          branch: st.branch || st.location || '', trainerName: st.trainerName || st.trainer || '',
          certified, credential: certified ? clip(cert.replace(/certified/i, ''), 60) : '', examDate: ymdOrEmpty(String(st.examDate || '').slice(0, 10)),
          company: st.placementCompany || '', jobRole: st.placementRole || '', package: st.placementPackage || '', placementStatus: st.placementStatus || ''
        };
      }));
    } catch (e) { fail(res, e); }
  });

  router.get('/brandforge/shares', async (req, res) => {
    try {
      if (!guard(req, res)) return;
      const filter = {};
      if (KINDS.includes(req.query.kind)) filter.kind = req.query.kind;
      if (!seesAll(req) || req.query.mine === '1') filter['sharedBy.id'] = myId(req);
      const q = clip(req.query.q, 60);
      if (q) { const rx = new RegExp(escapeRegex(q), 'i'); filter.$or = ['name', 'studentCode', 'course', 'branch', 'company', 'credential'].map((k) => ({ [k]: rx })); }
      const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 60);
      const page = Math.max(Number(req.query.page) || 1, 1);
      const scope = { ...filter }; delete scope.kind;
      const [rows, total, counts] = await Promise.all([
        BrandforgeShare.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        BrandforgeShare.countDocuments(filter),
        BrandforgeShare.aggregate([{ $match: scope }, { $group: { _id: '$kind', n: { $sum: 1 } } }])
      ]);
      res.json({
        results: rows.map((s) => toClient(req, s)), total, page, pages: Math.max(1, Math.ceil(total / limit)),
        counts: Object.fromEntries(KINDS.map((k) => [k, counts.find((c) => c._id === k)?.n || 0])),
        connected: brandforgeConfigured(), seesAll: seesAll(req)
      });
    } catch (e) { fail(res, e); }
  });

  router.post('/brandforge/shares', async (req, res) => {
    try {
      if (!guard(req, res)) return;
      const kind = String(req.body?.kind || '');
      const f = fieldsFrom(req.body, kind);
      const bad = checkFields(kind, f);
      if (bad) return res.status(400).json({ error: bad });
      if (!req.body?.photo) return res.status(400).json({ error: "Add the student's photo." });
      const photo = readPhoto(req.body.photo, PHOTO_MAX);
      const thumb = req.body.thumb ? readPhoto(req.body.thumb, THUMB_MAX, 'thumbnail').dataUrl : '';

      // A picked student must be one this trainer may act on
      let studentRef = '';
      if (req.body.studentRef && mongoose.isValidObjectId(req.body.studentRef)) {
        const st = await Student.findById(req.body.studentRef).select('name studentId trainerId trainerName trainer handoverStatus').lean();
        if (st && deptOf(req) === 'training' && !trainerOwnsStudent(req, st)) return res.status(403).json({ error: 'This student is not allocated to you.' });
        if (st) studentRef = String(st._id);
      }

      const share = new BrandforgeShare({
        kind, ...f, studentRef, thumb,
        sharedBy: { id: myId(req), name: clip(req.user?.name || req.user?.email || ''), team: teamOf(req), department: deptOf(req) }
      });
      await storePhoto(share, photo);
      await share.save();
      await syncShare(share, photo.dataUrl);
      res.status(201).json(toClient(req, share.toObject()));
    } catch (e) { fail(res, e); }
  });

  async function ownShare(req, res) {
    if (!guard(req, res)) return null;
    if (!mongoose.isValidObjectId(req.params.id)) { res.status(404).json({ error: 'Not found' }); return null; }
    const share = await BrandforgeShare.findById(req.params.id);
    if (!share) { res.status(404).json({ error: 'This share was already removed.' }); return null; }
    if (!canManage(req, share)) { res.status(403).json({ error: 'Only the person who shared it, or CCCP / training heads, can change this.' }); return null; }
    return share;
  }

  router.put('/brandforge/shares/:id', async (req, res) => {
    try {
      const share = await ownShare(req, res); if (!share) return;
      const kind = KINDS.includes(req.body?.kind) ? req.body.kind : share.kind;
      const f = fieldsFrom({ ...share.toObject(), ...req.body }, kind);
      const bad = checkFields(kind, f);
      if (bad) return res.status(400).json({ error: bad });
      let photoUrl = '';
      if (req.body?.photo) {
        const photo = readPhoto(req.body.photo, PHOTO_MAX);
        await storePhoto(share, photo);
        share.thumb = req.body.thumb ? readPhoto(req.body.thumb, THUMB_MAX, 'thumbnail').dataUrl : '';
        photoUrl = photo.dataUrl;
      }
      Object.assign(share, { kind, ...f });
      await share.save();
      await syncShare(share, photoUrl);
      res.json(toClient(req, share.toObject()));
    } catch (e) { fail(res, e); }
  });

  router.post('/brandforge/shares/:id/resend', async (req, res) => {
    try {
      const share = await ownShare(req, res); if (!share) return;
      if (!brandforgeConfigured()) return res.status(503).json({ error: 'BrandForge is not connected yet. Ask the admin to add BRANDFORGE_API_URL and BRANDFORGE_API_KEY on the server.' });
      await syncShare(share);
      res.json(toClient(req, share.toObject()));
    } catch (e) { fail(res, e); }
  });

  router.delete('/brandforge/shares/:id', async (req, res) => {
    try {
      const share = await ownShare(req, res); if (!share) return;
      if (share.sync?.status === 'sent' || share.sync?.remoteId) {
        try { await withdrawStory(share._id); } catch (e) {
          // Not connected any more / already gone there: remove here anyway. Otherwise ask to retry.
          if (!(e instanceof BrandforgeError) || ![503, 404].includes(e.status)) {
            return res.status(502).json({ error: `Could not remove it from BrandForge (${e.message}). Please try again.` });
          }
        }
      }
      const key = share.photo?.key || '';
      await BrandforgeShare.deleteOne({ _id: share._id });
      if (key.startsWith(PHOTO_PREFIX) && isS3Configured()) await deleteObjectIn(s3Bucket(), key).catch(() => {});
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  startRetryWorker();
}
