// AI analysis of HR call recordings (Google Gemini — listens to the audio directly,
// handles Tamil / Telugu / Malayalam / Hindi / Kannada / English and mixed speech).
//
// Server env:
//   GEMINI_API_KEY              required — https://aistudio.google.com/apikey
//   GEMINI_MODEL                optional — default 'gemini-flash-latest'
//   AI_CALL_ANALYSIS            'off' stops the automatic background analysis
//   AI_CALL_ANALYSIS_SINCE      only auto-analyse calls created on/after this date (YYYY-MM-DD)
//   AI_CALL_MIN_SECONDS         calls shorter than this are skipped (default 20)
//   AI_CALL_BATCH               calls analysed per run (default 6, every minute, 3 at a time)
//   AI_CALL_PARALLEL            calls analysed at the same time (default 3)
//   AI_CALL_TRANSCRIPT          'off' skips the English transcript (faster, cheaper)
//
// Google Cloud Vertex AI instead of the AI Studio key — use this when Google answers
// "User location is not supported for the API use" (it blocks many cloud-server IPs):
//   GOOGLE_SERVICE_ACCOUNT_JSON  service-account key file contents (JSON, or the JSON base64-encoded)
//   VERTEX_PROJECT_ID            Google Cloud project id (default: the key file's project_id)
//   VERTEX_LOCATION              default 'asia-south1' (Mumbai); 'global' also works
//   VERTEX_MODEL                 default 'gemini-3.5-flash'
//   VERTEX_FALLBACK_MODELS       default 'gemini-3.5-flash-lite'
import crypto from 'crypto';
import CallRecording from '../models/CallRecording.js';
import StudentLead from '../models/StudentLead.js';
import { contactFilter } from './contactKeys.js';
import { isS3Configured, getRecordingBuffer } from './s3Storage.js';
import { CALL_CATEGORIES, SHARED_OBJECTIONS, ALL_MISTAKES, isCategory, buildPrompt, buildSchema, cleanResult } from './callCategories.js';

const API_BASE = 'https://generativelanguage.googleapis.com';

// ---- Vertex AI (service account) ----
let vertexCreds; // parsed once
function vertexServiceAccount() {
  if (vertexCreds !== undefined) return vertexCreds;
  const raw = String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  vertexCreds = null;
  if (raw) {
    try {
      const txt = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
      const j = JSON.parse(txt);
      if (j.client_email && j.private_key) vertexCreds = { ...j, private_key: String(j.private_key).replace(/\\n/g, '\n') };
    } catch (e) { console.warn('[call-ai] GOOGLE_SERVICE_ACCOUNT_JSON could not be read:', e.message); }
  }
  return vertexCreds;
}
const useVertex = () => Boolean(vertexServiceAccount() && (process.env.VERTEX_PROJECT_ID || vertexServiceAccount()?.project_id));
const vertexLocation = () => process.env.VERTEX_LOCATION || 'asia-south1';
let vertexToken = { value: '', exp: 0 };
async function vertexAccessToken() {
  if (vertexToken.value && Date.now() < vertexToken.exp - 60000) return vertexToken.value;
  const sa = vertexServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google Cloud sign-in failed (${r.status}): ${j.error_description || j.error || ''}`);
  vertexToken = { value: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return vertexToken.value;
}
function vertexUrl(modelName, loc = vertexLocation()) {
  const project = process.env.VERTEX_PROJECT_ID || vertexServiceAccount().project_id;
  const host = loc === 'global' ? 'aiplatform.googleapis.com' : `${loc}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${project}/locations/${loc}/publishers/google/models/${encodeURIComponent(modelName)}:generateContent`;
}

const model = () => (useVertex() ? process.env.VERTEX_MODEL || 'gemini-3.5-flash' : process.env.GEMINI_MODEL || 'gemini-flash-latest');
// Tried in order when the main model is overloaded ("high demand") or unavailable
const fallbackModels = () => String((useVertex() ? process.env.VERTEX_FALLBACK_MODELS || 'gemini-3.5-flash-lite' : process.env.GEMINI_FALLBACK_MODELS || 'gemini-flash-lite-latest'))
  .split(',').map((m) => m.trim()).filter((m) => m && m !== model());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Google-side overload / rate limit / outage — worth retrying later, not a real failure
export const isBusyError = (e) => [429, 500, 502, 503, 504].includes(e?.status)
  || /high demand|overloaded|unavailable|try again later|resource.?exhausted|rate limit|quota/i.test(String(e?.message || ''));
export const isCallAiConfigured = () => Boolean(process.env.GEMINI_API_KEY) || useVertex();

// Labels used by reports. Each call type has its own scorecard (utils/callCategories.js);
// SCORE_AREAS is the new-enquiry scorecard, which every call analysed before call
// types existed was scored with.
export const MISTAKE_LABELS = ALL_MISTAKES;
export const OBJECTION_LABELS = SHARED_OBJECTIONS;
export const SCORE_AREAS = CALL_CATEGORIES.new_enquiry.areas;

// Formats Gemini reads directly; the rest are converted with ffmpeg when available.
// .mpeg / .mpga from phones are MPEG audio (= MP3)
const NATIVE = { mp3: 'audio/mp3', mpeg: 'audio/mp3', mpga: 'audio/mp3', oga: 'audio/ogg', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', mp4: 'audio/mp4' };

const extOf = (rec) => {
  const src = String(rec.originalFileName || rec.storageKey || rec.audioUrl || '').split('?')[0];
  const m = src.match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : '';
};

async function loadAudio(rec) {
  let key = rec.storageKey || '';
  if (!key) {
    const m = String(rec.audioUrl || '').match(/(recordings\/[^?#]+)/i);
    if (m && !String(rec.audioUrl).startsWith('/recordings/')) { try { key = decodeURIComponent(m[1]); } catch (_) { key = m[1]; } }
  }
  if (key && isS3Configured()) {
    try {
      return await getRecordingBuffer(key, rec.storageUrl, rec.audioUrl);
    } catch (e) {
      if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) {
        await CallRecording.updateOne({ _id: rec._id }, { $set: { storageMissing: true, storageCheckedAt: new Date() } }).catch(() => {});
        throw new Error('Audio file missing in storage — upload the recording again');
      }
      throw e;
    }
  }
  if (/^https?:\/\//i.test(rec.audioUrl || '')) {
    const r = await fetch(rec.audioUrl);
    if (!r.ok) throw new Error(`Could not download recording (${r.status})`);
    return Buffer.from(await r.arrayBuffer());
  }
  throw new Error('Recording audio file not found in storage');
}

// amr / 3gp / webm → small mono mp3 (needs the optional "ffmpeg-static" package)
async function toMp3(buffer, ext) {
  let ffmpegPath = '';
  try { ffmpegPath = (await import('ffmpeg-static')).default; } catch (_) { ffmpegPath = ''; }
  if (!ffmpegPath) throw new Error(`.${ext || 'unknown'} recordings need audio conversion — add the "ffmpeg-static" package to the server`);
  const { spawn } = await import('child_process');
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'callai-'));
  const inFile = path.join(dir, `in.${ext || 'bin'}`);
  const outFile = path.join(dir, 'out.mp3');
  fs.writeFileSync(inFile, buffer);
  try {
    await new Promise((resolve, reject) => {
      const p = spawn(ffmpegPath, ['-y', '-i', inFile, '-ac', '1', '-ar', '16000', '-b:a', '32k', outFile]);
      let err = '';
      p.stderr.on('data', (d) => { err += d; });
      p.on('error', reject);
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Audio conversion failed: ${err.slice(-300)}`))));
    });
    return fs.readFileSync(outFile);
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
}

async function uploadToGemini(buffer, mimeType) {
  const key = process.env.GEMINI_API_KEY;
  const start = await fetch(`${API_BASE}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': key,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(buffer.length),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { display_name: 'call-recording' } })
  });
  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!start.ok || !uploadUrl) throw new Error(`Gemini upload failed (${start.status}): ${(await start.text()).slice(0, 300)}`);
  const up = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Length': String(buffer.length), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    body: buffer
  });
  const info = await up.json().catch(() => ({}));
  let file = info.file;
  if (!up.ok || !file?.uri) throw new Error(`Gemini upload failed (${up.status})`);
  for (let i = 0; i < 20 && file.state === 'PROCESSING'; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const g = await fetch(`${API_BASE}/v1beta/${file.name}`, { headers: { 'x-goog-api-key': key } });
    file = await g.json();
  }
  if (file.state && file.state !== 'ACTIVE') throw new Error(`Gemini could not process the audio (${file.state})`);
  return file;
}

async function askGemini(buffer, mimeType, category = 'auto') {
  // Vertex AI takes the audio inline in the request (large requests are accepted). Only a
  // very large file (default over 100 MB, VERTEX_INLINE_MAX_MB) is first shrunk to small mono
  // mp3 — and only when the converter is installed; otherwise it is sent as it is.
  const inlineMax = (Number(process.env.VERTEX_INLINE_MAX_MB) || 100) * 1024 * 1024;
  if (useVertex() && buffer.length > inlineMax) {
    const mb = Math.round(buffer.length / (1024 * 1024));
    try {
      buffer = await toMp3(buffer, mimeType.split('/')[1] || 'bin');
      mimeType = 'audio/mp3';
    } catch (_) {
      throw new Error(`Recording file is very large (${mb} MB) — add the "ffmpeg-static" package to the server so it can be shrunk before analysis`);
    }
  }
  // Small files go inline; bigger ones through the Files API (uploaded once)
  const audioPart = useVertex() || buffer.length <= 15 * 1024 * 1024
    ? { inline_data: { mime_type: mimeType, data: buffer.toString('base64') } }
    : await uploadToGemini(buffer, mimeType).then((f) => ({ file_data: { mime_type: f.mimeType || mimeType, file_uri: f.uri } }));
  // Main model with short back-off retries, then the fallback model(s)
  const plan = [model(), model(), model(), ...fallbackModels()];
  const waits = [0, 4000, 10000, 0, 0, 0];
  let lastErr;
  for (let i = 0; i < plan.length; i++) {
    if (waits[i]) await sleep(waits[i]);
    try {
      const raw = await generateOnce(plan[i], audioPart, category);
      raw.__model = plan[i];
      return raw;
    } catch (e) {
      lastErr = e;
      // Unknown fallback model name → just try the next one
      if (e.status === 404 && i >= 3) continue;
      if (!isBusyError(e)) throw e;
      console.warn(`[call-ai] ${plan[i]} busy (${e.status || ''} ${e.message}) — ${i + 1 < plan.length ? 'retrying' : 'giving up for now'}`);
    }
  }
  throw lastErr;
}

// Gemini 3.x "thinks" before answering and bills those hidden tokens as OUTPUT — that was
// most of the cost per call. 'low' keeps the scoring sensible at a fraction of the price.
// AI_CALL_THINKING: minimal | low | medium | high | default (= Google's own, most expensive)
const thinkingLevel = () => String(process.env.AI_CALL_THINKING || 'low').toLowerCase();
const noThinkingConfig = new Set(); // models that rejected thinkingConfig → sent without it

async function generateOnce(modelName, audioPart, category = 'auto') {
  const vertex = useVertex();
  const url = vertex ? vertexUrl(modelName) : `${API_BASE}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  const auth = vertex ? { Authorization: `Bearer ${await vertexAccessToken()}` } : { 'x-goog-api-key': process.env.GEMINI_API_KEY };
  const r = await fetch(url, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: process.env.AI_CALL_TRANSCRIPT === 'off' ? `${buildPrompt(category)}\n- Leave transcript as an empty string.` : buildPrompt(category) }, audioPart] }],
      generationConfig: {
        responseMimeType: 'application/json', responseSchema: buildSchema(category), maxOutputTokens: 8192,
        ...(thinkingLevel() !== 'default' && !noThinkingConfig.has(modelName) ? { thinkingConfig: { thinkingLevel: thinkingLevel() } } : {})
      }
    })
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok && r.status === 400 && /thinking/i.test(body?.error?.message || '') && !noThinkingConfig.has(modelName)) {
    console.warn(`[call-ai] ${modelName} rejected thinkingLevel "${thinkingLevel()}" — sending without it`);
    noThinkingConfig.add(modelName);
    return generateOnce(modelName, audioPart, category);
  }
  const u = body?.usageMetadata;
  if (u) console.log(`[call-ai] ${modelName} tokens — in ${u.promptTokenCount || 0}, out ${u.candidatesTokenCount || 0}, thinking ${u.thoughtsTokenCount || 0}`);
  if (!r.ok) {
    const e = new Error(body?.error?.message || `Gemini request failed (${r.status})`);
    e.status = r.status;
    throw e;
  }
  const text = (body?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) throw new Error(`Gemini returned no analysis (${body?.candidates?.[0]?.finishReason || body?.promptFeedback?.blockReason || 'empty'})`);
  try { return JSON.parse(text); } catch (_) {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('Gemini reply was not valid JSON');
  }
}

// Analyse one recording now and save the result on it. Returns the saved `ai` object.
export async function analyseRecording(recOrId, { force = false } = {}) {
  if (!isCallAiConfigured()) throw new Error('AI call analysis is not set up — add GEMINI_API_KEY to the server environment.');
  const id = recOrId?._id || recOrId;
  // Claim it, so the background worker and a button click never run it twice
  const claim = { _id: id, isDeleted: { $ne: true } };
  if (!force) claim['ai.status'] = { $ne: 'processing' };
  const rec = await CallRecording.findOneAndUpdate(
    claim,
    { $set: { 'ai.status': 'processing', 'ai.startedAt': new Date(), 'ai.error': '' }, $inc: { 'ai.attempts': 1 } },
    { new: true }
  );
  if (!rec) throw new Error('Recording not found or already being analysed');
  try {
    let buffer = await loadAudio(rec);
    let ext = extOf(rec);
    let mime = NATIVE[ext];
    if (!mime) { buffer = await toMp3(buffer, ext); ext = 'mp3'; mime = 'audio/mp3'; }
    // The call type the HR picked on upload; none (or one the AI filled in earlier) →
    // the AI decides again ('auto') and saves what it finds on the recording
    const category = isCategory(rec.callCategory) && rec.callCategorySource !== 'ai' ? rec.callCategory : 'auto';
    let raw;
    try {
      raw = await askGemini(buffer, mime, category);
    } catch (e) {
      // Some phones save .m4a / .mp4 audio Gemini won't take as-is: convert and retry once
      // Only a real "can't read this audio" 400 — not a location / key / quota problem —
      // and only when the converter is installed; otherwise show Google's own message.
      const formatProblem = e.status === 400 && mime === 'audio/mp4'
        && !/location|precondition|api key|permission|billing|quota/i.test(String(e.message || ''));
      if (!formatProblem) throw e;
      let converted;
      try { converted = await toMp3(buffer, ext); } catch (_) { throw e; }
      raw = await askGemini(converted, 'audio/mp3', category);
    }
    const ai = { ...cleanResult(raw, category), status: 'done', error: '', analyzedAt: new Date(), model: raw.__model || model(), attempts: rec.ai?.attempts || 1 };
    const set = { ai };
    // Bulk-synced calls carry only a file name ("WhatsApp at 4..PM 2", "Lead (unknown)"):
    // use the student's name / number the AI heard, and link the lead when the number matches
    Object.assign(set, await nameFromCall(rec, ai));
    if (category === 'auto' && ai.scored && isCategory(ai.category)) {
      set.callCategory = ai.category;
      set.callCategorySource = 'ai';
    }
    await CallRecording.updateOne({ _id: rec._id }, { $set: set });
    return ai;
  } catch (err) {
    if (isBusyError(err)) {
      // Google is overloaded: queue it again (doesn't use up an attempt) and retry in ~10 min
      await CallRecording.updateOne({ _id: rec._id }, {
        $set: { 'ai.status': 'pending', 'ai.error': 'AI service busy — will retry automatically', 'ai.retryAfter': new Date(Date.now() + 10 * 60 * 1000) },
        $inc: { 'ai.attempts': -1 }
      });
      const e = new Error('Google AI is busy right now (high demand). This call will be analysed automatically in a few minutes — no need to click again.');
      e.busy = true;
      throw e;
    }
    await CallRecording.updateOne({ _id: rec._id }, { $set: { 'ai.status': 'failed', 'ai.error': String(err.message || err).slice(0, 500) } });
    throw err;
  }
}

// A recording still named after its file / a placeholder (no real student name yet)
export const isPlaceholderName = (name = '', fileName = '') => {
  const n = String(name || '').trim();
  if (!n) return true;
  if (fileName && n.toLowerCase() === String(fileName).replace(/\.[a-z0-9]{2,5}$/i, '').trim().toLowerCase()) return true;
  return /whatsapp|audio|record|^call\b|^ptt|^aud-|^voice|^lead \(|^inbound \(|unknown|\.(mp3|m4a|amr|aac|wav|ogg|opus|3gp|mp4|mpeg)$|^[\d\s+\-_.()]+$/i.test(n);
};
const PLACEHOLDER_PHONE = (p) => !String(p || '').replace(/\D/g, '') || /unknown/i.test(String(p || ''));

async function nameFromCall(rec, ai) {
  const set = {};
  const name = ai?.candidate?.name || '';
  const phone = ai?.candidate?.phone || '';
  if (!rec.leadId && phone) {
    try {
      const lead = await StudentLead.findOne(contactFilter(StudentLead, { phones: [phone] })).select('_id fullName name phone').lean();
      if (lead) {
        set.leadId = lead._id;
        set.leadName = lead.fullName || lead.name || name || rec.leadName;
        set.leadPhone = lead.phone || phone;
        set.leadNameSource = 'ai';
        return set;
      }
    } catch (_) { /* no match → name only */ }
  }
  if (name && isPlaceholderName(rec.leadName, rec.originalFileName)) { set.leadName = name; set.leadNameSource = 'ai'; }
  if (phone && PLACEHOLDER_PHONE(rec.leadPhone)) { set.leadPhone = phone; set.leadNameSource = 'ai'; }
  return set;
}

// Calls analysed before the AI picked up names: queue the ones still named after a file once
let namesRequeued = false;
async function requeueForNames() {
  if (namesRequeued) return;
  namesRequeued = true;
  try {
    const since = process.env.AI_CALL_ANALYSIS_SINCE ? new Date(process.env.AI_CALL_ANALYSIS_SINCE) : new Date('2026-12-01');
    const done = await CallRecording.find({
      isDeleted: { $ne: true }, createdAt: { $gte: since }, leadId: { $in: [null] }, 'ai.status': 'done',
      'ai.connection': 'connected', 'ai.candidate.name': { $exists: false }
    }).select('_id leadName originalFileName').limit(2000).lean();
    const ids = done.filter((r) => isPlaceholderName(r.leadName, r.originalFileName)).map((r) => r._id);
    if (ids.length) {
      await CallRecording.updateMany({ _id: { $in: ids } }, { $set: { 'ai.status': 'pending', 'ai.attempts': 0 } });
      console.log(`[call-ai] re-queued ${ids.length} call(s) to pick up the student's name`);
    }
  } catch (e) { console.warn('[call-ai] name re-queue failed:', e.message); }
}

// ---- Background worker: analyses new recordings a few at a time --------------
let running = false;
// Calls that failed only because their format could not be read before (.mpeg now read
// directly; .amr / .3gp / .webm once "ffmpeg-static" is installed) — queue them once more.
let conversionRequeued = false;
async function requeueConversionFailures() {
  if (conversionRequeued) return;
  conversionRequeued = true;
  let hasFfmpeg = false;
  try { hasFfmpeg = Boolean((await import('ffmpeg-static')).default); } catch (_) {}
  const errRx = hasFfmpeg ? /need audio conversion/i : /^\.(mpeg|mpga|oga|mp4|m4a|mp3|wav|ogg|aac|flac|x-aac|webm) recordings need audio conversion/i;
  // Blocked by Google's location check on the AI Studio key → retry once Vertex AI is set up
  const errors = [errRx, ...(useVertex() ? [/location is not supported/i] : [])];
  const r = await CallRecording.updateMany(
    { 'ai.status': 'failed', 'ai.error': { $in: errors } },
    { $set: { 'ai.status': 'pending', 'ai.error': '', 'ai.attempts': 0 } }
  ).catch(() => null);
  if (r?.modifiedCount) console.log(`[call-ai] re-queued ${r.modifiedCount} call(s) that failed on audio format`);
}
// Calls analysed in auto mode before the AI saved its call type: copy it over once
let typesBackfilled = false;
async function backfillDetectedTypes() {
  if (typesBackfilled) return;
  typesBackfilled = true;
  const r = await CallRecording.updateMany(
    { callCategory: { $in: ['', null] }, 'ai.status': 'done', 'ai.scored': true, 'ai.categorySource': 'detected', 'ai.category': { $type: 'string' } },
    [{ $set: { callCategory: '$ai.category', callCategorySource: 'ai' } }]
  ).catch(() => null);
  if (r?.modifiedCount) console.log(`[call-ai] saved the AI-detected call type on ${r.modifiedCount} call(s)`);
}
async function runBatch() {
  if (running || !isCallAiConfigured()) return;
  running = true;
  try {
    await requeueConversionFailures();
    await backfillDetectedTypes();
    await requeueForNames();
    const minSec = Number(process.env.AI_CALL_MIN_SECONDS || 20);
    const since = process.env.AI_CALL_ANALYSIS_SINCE ? new Date(process.env.AI_CALL_ANALYSIS_SINCE) : new Date('2026-12-01');
    const batch = Math.max(1, Math.min(20, Number(process.env.AI_CALL_BATCH || 6)));
    const parallel = Math.max(1, Math.min(6, Number(process.env.AI_CALL_PARALLEL || 3)));
    // A run cut off mid-way (server restart / deploy) leaves 'processing' behind —
    // put it back in the queue after 5 min (or with no start time at all)
    await CallRecording.updateMany(
      { 'ai.status': 'processing', $or: [{ 'ai.startedAt': { $lt: new Date(Date.now() - 5 * 60 * 1000) } }, { 'ai.startedAt': { $exists: false } }] },
      { $set: { 'ai.status': 'pending', 'ai.error': '' } }
    );
    // Too-short calls: mark skipped without spending on them
    await CallRecording.updateMany(
      { isDeleted: { $ne: true }, createdAt: { $gte: since }, 'ai.status': { $exists: false }, durationSeconds: { $gt: 0, $lt: minSec } },
      { $set: { 'ai.status': 'skipped', 'ai.error': `Shorter than ${minSec}s` } }
    );
    const todo = await CallRecording.find({
      isDeleted: { $ne: true },
      createdAt: { $gte: since },
      $or: [
        { 'ai.status': { $exists: false } },
        { 'ai.status': 'pending', $or: [{ 'ai.retryAfter': { $exists: false } }, { 'ai.retryAfter': { $lte: new Date() } }] },
        { 'ai.status': 'failed', 'ai.error': /high demand|overloaded|unavailable|try again later/i },
        { 'ai.status': 'failed', 'ai.attempts': { $lt: 3 }, 'ai.error': { $not: /not set up|need audio conversion|not found|missing in storage/i } }
      ],
      storageMissing: { $ne: true },
      $and: [{ $or: [{ storageKey: { $nin: ['', null] } }, { audioUrl: { $regex: /^https?:\/\//i } }] }]
    }).sort({ createdAt: -1 }).limit(batch).select('_id').lean();
    // A few at a time — each call takes ~20-60s at Google
    for (let i = 0; i < todo.length; i += parallel) {
      await Promise.all(todo.slice(i, i + parallel).map((r) => analyseRecording(r._id)
        .catch((e) => console.warn('[call-ai]', String(r._id), e.message))));
    }
  } catch (e) {
    console.warn('[call-ai] batch error:', e.message);
  } finally {
    running = false;
  }
}

export function startCallAnalysisWorker() {
  if (String(process.env.AI_CALL_ANALYSIS || '').toLowerCase() === 'off') return;
  if (!isCallAiConfigured()) { console.log('[call-ai] GEMINI_API_KEY not set — call analysis is off'); return; }
  console.log(`[call-ai] automatic call analysis on (model ${model()})`);
  setTimeout(runBatch, 20 * 1000);
  setInterval(runBatch, 60 * 1000);
}

// ---------------------------------------------------------------------------
// Generic "send these parts (text / image) and get JSON back" — used by other
// features (e.g. reading payment screenshots). Same key / Vertex setup, retries
// and fallback models as the call analysis.
// ---------------------------------------------------------------------------
async function jsonOnce(modelName, parts, schema, maxOutputTokens, tag) {
  const vertex = useVertex();
  const url = vertex ? vertexUrl(modelName) : `${API_BASE}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  const auth = vertex ? { Authorization: `Bearer ${await vertexAccessToken()}` } : { 'x-goog-api-key': process.env.GEMINI_API_KEY };
  const r = await fetch(url, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens,
        ...(!noThinkingConfig.has(modelName) ? { thinkingConfig: { thinkingLevel: 'low' } } : {})
      }
    })
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok && r.status === 400 && /thinking/i.test(body?.error?.message || '') && !noThinkingConfig.has(modelName)) {
    noThinkingConfig.add(modelName);
    return jsonOnce(modelName, parts, schema, maxOutputTokens, tag);
  }
  if (!r.ok) {
    const e = new Error(body?.error?.message || `Gemini request failed (${r.status})`);
    e.status = r.status;
    throw e;
  }
  const u = body?.usageMetadata;
  if (u) console.log(`[${tag}] ${modelName} tokens — in ${u.promptTokenCount || 0}, out ${u.candidatesTokenCount || 0}, thinking ${u.thoughtsTokenCount || 0}`);
  const text = (body?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) throw new Error(`Gemini returned nothing (${body?.candidates?.[0]?.finishReason || body?.promptFeedback?.blockReason || 'empty'})`);
  try { return JSON.parse(text); } catch (_) {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('Gemini reply was not valid JSON');
  }
}

// One plain generateContent call (used for speech): the caller builds the request and reads the reply
// location: only for models Google does not serve from VERTEX_LOCATION (e.g. speech models: 'global')
export async function geminiCall(modelName, payload, timeoutMs = 90000, location = undefined) {
  const vertex = useVertex();
  const url = vertex ? vertexUrl(modelName, location) : `${API_BASE}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  const auth = vertex ? { Authorization: `Bearer ${await vertexAccessToken()}` } : { 'x-goog-api-key': process.env.GEMINI_API_KEY };
  const r = await fetch(url, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(timeoutMs) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body?.error?.message || `Gemini request failed (${r.status})`), { status: r.status });
  return body;
}

export async function geminiJson({ parts, schema, maxOutputTokens = 2048, tag = 'ai' }) {
  if (!isCallAiConfigured()) {
    const e = new Error('AI reading is not set up on the server (GEMINI_API_KEY is missing).');
    e.status = 503;
    throw e;
  }
  const plan = [model(), model(), ...fallbackModels()];
  const waits = [0, 3000, 0, 0, 0];
  let lastErr;
  for (let i = 0; i < plan.length; i++) {
    if (waits[i]) await sleep(waits[i]);
    try {
      return await jsonOnce(plan[i], parts, schema, maxOutputTokens, tag);
    } catch (e) {
      lastErr = e;
      if (e.status === 404 && i >= 2) continue;
      if (!isBusyError(e)) throw e;
      console.warn(`[${tag}] ${plan[i]} busy (${e.status || ''} ${e.message})`);
    }
  }
  throw lastErr;
}
