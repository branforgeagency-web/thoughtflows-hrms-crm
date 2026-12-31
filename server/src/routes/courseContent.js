import crypto from 'crypto';
import SyllabusCourse from '../models/SyllabusCourse.js';
import SyllabusTopic from '../models/SyllabusTopic.js';
import TopicContent from '../models/TopicContent.js';
import TopicContentView from '../models/TopicContentView.js';
import TrainingMaterial from '../models/TrainingMaterial.js';
import { isS3Configured, presignPutUrl, signedUrlForStoredFile, checkObject, getObjectStart, deleteObjectIn, s3Bucket } from '../utils/s3Storage.js';

// ============================================================================
// Study PDFs and videos of a topic (staff side; students open them in courseLearning.js)
//   GET    /course-builder/topics/:id/contents          list
//   POST   /course-builder/topics/:id/contents/upload   signed link: the browser sends the file straight to S3
//   POST   /course-builder/topics/:id/contents          save an uploaded file, a video link or a library file
//   PUT    /course-builder/topics/:id/contents/order    { kind, ids }
//   PUT    /course-builder/contents/:id · DELETE
//   GET    /course-builder/contents/:id/open            link to view it
//   GET    /course-builder/library?kind=&q=             files of the LMS library that can be attached
// The bucket is private. Every link given out is signed, ends by itself, and is made only
// after the permission check.
// ============================================================================
const MB = 1048576;
export const FILES = {
  pdf: { exts: ['pdf'], max: 400 * MB, says: 'a PDF' },
  video: { exts: ['mp4', 'm4v', 'mov', 'webm'], max: 2048 * MB, says: 'an MP4, MOV or WebM video' }
};
const extOf = (n) => String(n || '').split('.').pop().toLowerCase();
const LIB_RX = { pdf: /\.pdf$/i, video: /\.(mp4|m4v|mov|webm)$/i };

// What the first bytes say the file is, whatever its name
export function looksLike(kind, buf) {
  if (kind === 'pdf') return buf.subarray(0, 1024).toString('latin1').includes('%PDF-');
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return true; // WebM
  return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(buf.subarray(4, 8).toString('latin1')); // MP4 / MOV
}

// A video link → { url } to save, or '' when it cannot be played inside the portal
export function cleanVideoLink(value) {
  let u;
  try { u = new URL(String(value || '').trim()); } catch (_) { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password) return '';
  return playerFor(u.href) ? u.href : '';
}
// Link → { type: 'embed' | 'file', url } for the player
export function playerFor(href) {
  let u;
  try { u = new URL(href); } catch (_) { return null; }
  const host = u.hostname.replace(/^(www|m)\./, '');
  const id = (v) => (/^[A-Za-z0-9_-]{6,}$/.test(v || '') ? v : '');
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    const v = id(host === 'youtu.be' ? parts[0] : ['embed', 'shorts', 'live'].includes(parts[0]) ? parts[1] : u.searchParams.get('v'));
    return v ? { type: 'embed', url: `https://www.youtube-nocookie.com/embed/${v}?rel=0` } : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = u.pathname.match(/\/(?:video\/)?(\d{6,})(?:\/([a-z0-9]+))?/i);
    const hash = u.searchParams.get('h') || m?.[2];
    return m ? { type: 'embed', url: `https://player.vimeo.com/video/${m[1]}${hash && /^[a-z0-9]+$/i.test(hash) ? `?h=${hash}` : ''}` } : null;
  }
  if (host === 'drive.google.com') {
    const v = id(u.pathname.match(/\/file\/d\/([^/]+)/)?.[1] || u.searchParams.get('id'));
    return v ? { type: 'embed', url: `https://drive.google.com/file/d/${v}/preview` } : null;
  }
  return /\.(mp4|m4v|webm)$/i.test(u.pathname) ? { type: 'file', url: u.href } : null;
}

// Uploaded files of these rows leave the bucket. Links and library files are not ours to delete.
// A duplicated topic uses the same stored file as the original: it goes only with the last one that has it.
export async function removeFiles(rows) {
  if (!isS3Configured()) return;
  const mine = rows.filter((r) => r.source === 'upload' && r.storageKey);
  const shared = new Set(mine.length ? await TopicContent.distinct('storageKey', { storageKey: { $in: mine.map((r) => r.storageKey) }, _id: { $nin: rows.map((r) => r._id).filter(Boolean) } }) : []);
  for (const r of mine) if (!shared.has(r.storageKey)) await deleteObjectIn(s3Bucket(), r.storageKey).catch((e) => console.warn('[course content] file not deleted:', r.storageKey, e.message));
}

// → { type, url, downloadUrl } for someone already allowed to see it
export async function openContent(c, httpErr, { staff = false } = {}) {
  if (c.source === 'link') {
    const p = playerFor(c.url);
    if (!p) throw httpErr(404, 'This video link does not work any more. Tell your trainer.');
    return p;
  }
  let file = { storageKey: c.storageKey, storageUrl: '' };
  if (c.source === 'library') {
    file = await TrainingMaterial.findById(c.libraryId).select('storageKey storageUrl').lean();
    if (!file) throw httpErr(404, 'This file was removed from the LMS library. Tell your trainer.');
  }
  const url = signedUrlForStoredFile({ ...file, expiresIn: c.kind === 'video' ? 6 * 3600 : 3600 });
  if (!url) throw httpErr(503, 'File storage is not available right now. Try again later.');
  const canDownload = c.kind === 'pdf' && c.source === 'upload' && c.allowDownload;
  return { type: 'file', url, downloadUrl: canDownload && !staff ? signedUrlForStoredFile({ ...file, expiresIn: 900, download: true, fileName: String(c.fileName || 'notes.pdf').replace(/[^\w .()-]/g, '_') }) : '' };
}

export const contentView = (c) => ({
  id: String(c._id), kind: c.kind, source: c.source, title: c.title, description: c.description, fileName: c.fileName, fileSize: c.fileSize,
  durationSec: c.durationSec || 0, allowDownload: Boolean(c.allowDownload), published: c.published
});

export function registerCourseContentRoutes(router, d) {
  const { build, view, find, who, httpErr, isId, oid, LIVE, countBy, escapeRegex } = d;
  const clean = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const kindOf = (v) => { if (!FILES[v]) throw httpErr(400, 'Choose a PDF or a video.'); return v; };
  const listOf = (topicId, extra = {}) => TopicContent.find({ topicId, ...LIVE, ...extra }).sort({ kind: 1, order: 1, _id: 1 }).lean();
  const needPublished = async (req, courseId) => {
    if (req.builderRole === 'trainer' && !await SyllabusCourse.exists({ _id: courseId, published: true, ...LIVE })) throw httpErr(404, 'This course is not published yet.');
  };

  router.get('/course-builder/topics/:id/contents', view(async (req, res) => {
    const topic = await find(SyllabusTopic, req.params.id, 'Topic');
    await needPublished(req, topic.courseId);
    const [list, seen] = await Promise.all([listOf(topic._id), countBy(TopicContentView, { topicId: topic._id }, 'contentId')]);
    res.json({ topic: { id: String(topic._id), name: topic.name }, storage: isS3Configured(), contents: list.map((c) => ({ ...contentView(c), url: c.source === 'link' ? c.url : '', openedBy: seen.get(String(c._id)) || 0 })) });
  }));

  function checkFile(kind, name, size) {
    const f = FILES[kind];
    if (!f.exts.includes(extOf(name))) throw httpErr(400, `Choose ${f.says}.`);
    if (!(size > 0)) throw httpErr(400, 'This file is empty.');
    if (size > f.max) throw httpErr(413, `The limit is ${f.max >= 1024 * MB ? `${f.max / 1024 / MB} GB` : `${f.max / MB} MB`}.`);
  }
  router.post('/course-builder/topics/:id/contents/upload', build(async (req, res) => {
    const topic = await find(SyllabusTopic, req.params.id, 'Topic');
    const kind = kindOf(req.body?.kind);
    checkFile(kind, req.body?.fileName, Number(req.body?.fileSize));
    if (!isS3Configured()) throw httpErr(503, 'File storage (AWS S3) is not set up on the server. You can still add video links and library files.');
    const safe = String(req.body.fileName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100);
    const storageKey = `course-content/${topic._id}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safe}`;
    res.json({ storageKey, uploadUrl: presignPutUrl({ key: storageKey, expiresIn: 3600 }) });
  }));

  // The file really arrived, has a sensible size and is what its name says. Otherwise it is removed.
  async function uploadedFile(topicId, kind, body) {
    const storageKey = String(body.storageKey || '');
    if (!storageKey.startsWith(`course-content/${topicId}/`) || storageKey.includes('..')) throw httpErr(400, 'Upload the file first.');
    if (await TopicContent.exists({ storageKey })) throw httpErr(409, 'This file is already saved.');
    const there = await checkObject(storageKey);
    if (there.exists === false) throw httpErr(400, 'The file did not arrive. Upload it again.');
    if (there.exists === null) throw httpErr(502, 'File storage did not answer. Try again.');
    try {
      checkFile(kind, body.fileName, there.size);
      if (!looksLike(kind, await getObjectStart(storageKey))) throw httpErr(400, `This file is not really ${FILES[kind].says}.`);
    } catch (e) {
      if (e.status) await removeFiles([{ source: 'upload', storageKey }]);
      throw e;
    }
    return { source: 'upload', storageKey, fileName: clean(body.fileName, 160), fileSize: there.size, url: '', libraryId: null };
  }
  async function libraryFile(req, kind, id) {
    const m = isId(id) ? await TrainingMaterial.findById(id).lean() : null;
    if (!m || m.linkType || !(m.storageKey || m.storageUrl) || !LIB_RX[kind].test(m.fileName)) throw httpErr(404, 'This library file cannot be used here.');
    if (['pending', 'rejected'].includes(m.approvalStatus)) throw httpErr(400, 'This library file is not approved yet.');
    const denied = req.builderRole === 'admin' ? '' : await d.materialViewDenied(req, m);
    if (denied) throw httpErr(403, denied);
    return { source: 'library', libraryId: m._id, fileName: m.fileName, fileSize: m.fileSize || 0, storageKey: '', url: '', title: m.title };
  }

  router.post('/course-builder/topics/:id/contents', build(async (req, res) => {
    const topic = await find(SyllabusTopic, req.params.id, 'Topic');
    const b = req.body || {};
    const kind = kindOf(b.kind);
    let part;
    if (b.source === 'link') {
      if (kind !== 'video') throw httpErr(400, 'Upload the PDF, or choose it from the LMS library.');
      const url = cleanVideoLink(b.url);
      if (!url) throw httpErr(400, 'Use an https link of a YouTube, Vimeo or Google Drive video, or a direct .mp4 / .webm link.');
      if (await TopicContent.exists({ topicId: topic._id, url, ...LIVE })) throw httpErr(409, 'This video is already in this topic.');
      part = { source: 'link', url };
    } else if (b.source === 'library') {
      part = await libraryFile(req, kind, b.libraryId);
      if (await TopicContent.exists({ topicId: topic._id, libraryId: part.libraryId, ...LIVE })) throw httpErr(409, 'This file is already in this topic.');
    } else part = await uploadedFile(topic._id, kind, b);
    const title = clean(b.title, 160) || part.title || clean(String(part.fileName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), 160);
    if (!title) throw httpErr(400, 'Enter a title.');
    const last = await TopicContent.findOne({ topicId: topic._id, kind, ...LIVE }).sort({ order: -1 }).select('order').lean();
    const doc = await TopicContent.create({
      ...part, title, kind, description: String(b.description || '').trim().slice(0, 1000), courseId: topic.courseId, moduleId: topic.moduleId, topicId: topic._id,
      durationSec: Math.min(86400, Math.max(0, Math.round(Number(b.durationSec) || 0))), allowDownload: kind === 'pdf' && part.source === 'upload' && b.allowDownload === true,
      order: (last?.order || 0) + 1, createdBy: who(req), updatedBy: who(req)
    });
    res.status(201).json(contentView(doc));
  }));

  router.put('/course-builder/topics/:id/contents/order', build(async (req, res) => {
    const kind = kindOf(req.body?.kind);
    if (!isId(req.params.id)) throw httpErr(404, 'Topic not found.');
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String);
    const have = (await listOf(req.params.id, { kind })).map((c) => String(c._id));
    if (ids.length !== have.length || new Set(ids).size !== ids.length || ids.some((x) => !have.includes(x))) throw httpErr(409, 'The list has changed. Refresh the page and try again.');
    if (ids.length) await TopicContent.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: oid(id) }, update: { $set: { order: i + 1 } } } })));
    res.json({ ok: true });
  }));

  router.put('/course-builder/contents/:id', build(async (req, res) => {
    const doc = await find(TopicContent, req.params.id, 'File');
    const b = req.body || {};
    let old = null;
    if (b.storageKey) { // a new version of the file: same place, students' records stay
      const part = await uploadedFile(doc.topicId, doc.kind, b);
      old = { source: doc.source, storageKey: doc.storageKey };
      Object.assign(doc, part);
      if (doc.kind === 'video') await TopicContentView.updateMany({ contentId: doc._id }, { $set: { position: 0 } });
    }
    if ('url' in b && doc.source === 'link') {
      const url = cleanVideoLink(b.url);
      if (!url) throw httpErr(400, 'Use an https link of a YouTube, Vimeo or Google Drive video, or a direct .mp4 / .webm link.');
      doc.url = url;
    }
    if ('title' in b) { const t = clean(b.title, 160); if (!t) throw httpErr(400, 'Enter a title.'); doc.title = t; }
    if ('description' in b) doc.description = String(b.description || '').trim().slice(0, 1000);
    if ('durationSec' in b) doc.durationSec = Math.min(86400, Math.max(0, Math.round(Number(b.durationSec) || 0)));
    if (typeof b.published === 'boolean') doc.published = b.published;
    if (typeof b.allowDownload === 'boolean') {
      if (b.allowDownload && doc.source === 'library') throw httpErr(400, 'Files of the LMS library are view-only.');
      doc.allowDownload = b.allowDownload && doc.kind === 'pdf';
    }
    doc.updatedBy = who(req);
    await doc.save();
    if (old) await removeFiles([old]);
    res.json(contentView(doc));
  }));

  router.delete('/course-builder/contents/:id', build(async (req, res) => {
    const doc = await find(TopicContent, req.params.id, 'File');
    await TopicContentView.deleteMany({ contentId: doc._id });
    await TopicContent.deleteOne({ _id: doc._id });
    await removeFiles([doc]);
    d.audit(req, 'Course content deleted', doc.title);
    res.json({ ok: true });
  }));

  router.get('/course-builder/contents/:id/open', view(async (req, res) => {
    const doc = await find(TopicContent, req.params.id, 'File');
    await needPublished(req, doc.courseId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ...contentView(doc), ...await openContent(doc, httpErr, { staff: true }) });
  }));

  router.get('/course-builder/library', build(async (req, res) => {
    const kind = kindOf(String(req.query.kind || ''));
    const q = String(req.query.q || '').trim().slice(0, 80);
    const and = [{ fileName: LIB_RX[kind] }, { linkType: { $in: ['', null] } }, { approvalStatus: { $nin: ['pending', 'rejected'] } }, { $or: [{ storageKey: { $nin: ['', null] } }, { storageUrl: { $nin: ['', null] } }] }];
    if (q) { const rx = new RegExp(escapeRegex(q), 'i'); and.push({ $or: [{ title: rx }, { fileName: rx }, { folder: rx }] }); }
    const out = [];
    for await (const m of TrainingMaterial.find({ $and: and }).sort({ createdAt: -1 }).limit(400).lean().cursor()) {
      if (req.builderRole !== 'admin' && await d.materialViewDenied(req, m)) continue; // Team Leads: only files allocated to them
      out.push({ id: String(m._id), title: m.title, fileName: m.fileName, folder: m.folder || '', fileSize: m.fileSize || 0 });
      if (out.length >= 40) break;
    }
    res.json(out);
  }));
}
