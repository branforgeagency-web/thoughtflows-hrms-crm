import express from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import Department from '../models/Department.js';
import Branch from '../models/Branch.js';
import User, { userDataVersion } from '../models/User.js';
import StudentLead from '../models/StudentLead.js';
import Student from '../models/Student.js';
import Demo from '../models/Demo.js';
import Trainer from '../models/Trainer.js';
import CourseFeeRate from '../models/CourseFeeRate.js';
import { DEFAULT_COURSE_FEE_RATES } from '../constants/courses.js';
import Approval from '../models/Approval.js';
import Escalation from '../models/Escalation.js';
import TeamMember from '../models/TeamMember.js';
import Attendance from '../models/Attendance.js';
import CollegePartner from '../models/CollegePartner.js';
import CorporatePartner from '../models/CorporatePartner.js';
import PlacementRecord from '../models/PlacementRecord.js';
import BillingDeal from '../models/BillingDeal.js';
import CccpFollowUp from '../models/CccpFollowUp.js';
import MarketingCampaign from '../models/MarketingCampaign.js';
import MarketingCreative from '../models/MarketingCreative.js';
import TrainerDoubt from '../models/TrainerDoubt.js';
import TrainerAssessment from '../models/TrainerAssessment.js';
import IncentiveSlab from '../models/IncentiveSlab.js';
import AuditLog from '../models/AuditLog.js';
import CallRecording from '../models/CallRecording.js';
import { getPerfStats, resetPerfStats } from '../middleware/timing.js';
import { analyseRecording, isCallAiConfigured, MISTAKE_LABELS, OBJECTION_LABELS, SCORE_AREAS } from '../utils/callAnalysis.js';
import DailyClosure from '../models/DailyClosure.js';
import HrTarget from '../models/HrTarget.js';
import LeaveRequest from '../models/LeaveRequest.js';
import ClassAttendance from '../models/ClassAttendance.js';
import TrainingMaterial from '../models/TrainingMaterial.js';
import TrainingFolder from '../models/TrainingFolder.js';
import Notification from '../models/Notification.js';
import ClassFeedback from '../models/ClassFeedback.js';
import { canonicalLeadSource } from '../constants/leadSourceCanon.js';
import LmsProgress from '../models/LmsProgress.js';
import CallLog from '../models/CallLog.js';
import SalaryStructure from '../models/SalaryStructure.js';
import { MANDATORY_MODULES, MODULE_ITEMS, PASS_MARK, COURSE_PASS_MARK, QUESTION_BANK, courseQuestions, courseModuleFor } from '../constants/hrLms.js';
import { requireAuth, normalizeDept, signToken, signFileToken, signMaterialViewToken, checkPassword, hashPassword, hashIfPlain } from '../middleware/auth.js';
import { queueHtml5Conversion, resumeHtml5Queue, isAsposeConfigured, isPresentationMaterial, contentTypeFor, html5QueueLength } from '../utils/materialHtml5.js';
import LiveClassSession from '../models/LiveClassSession.js';
import StudentClassNote from '../models/StudentClassNote.js';
import StudentSubmission from '../models/StudentSubmission.js';
import { PLACEMENT_EDITORS, autoStage, effectiveStage, blockReason, stageChecks } from '../constants/placement.js';
import StudentRequest, { TRAINER_REQUEST_TYPES } from '../models/StudentRequest.js';
import BatchSyllabus from '../models/BatchSyllabus.js';
import Batch from '../models/Batch.js';
import CourseSyllabus from '../models/CourseSyllabus.js';
import BatchAnnouncement from '../models/BatchAnnouncement.js';
import TestAttempt from '../models/TestAttempt.js';
import TestSeries from '../models/TestSeries.js';
import BankQuestion from '../models/BankQuestion.js';
import { contactFilter, startContactKeyBackfill } from '../utils/contactKeys.js';
import AppSetting from '../models/AppSetting.js';
import ContentPiece from '../models/ContentPiece.js';
import BranchLeadDemand from '../models/BranchLeadDemand.js';
import SopDocument from '../models/SopDocument.js';
import TeamTask from '../models/TeamTask.js';
import { BRANCH_MASTER, DEPARTMENT_MASTER, DEPT_CODE_BY_DASHBOARD } from '../constants/org.js';

import TrainerHourlyWork from '../models/TrainerHourlyWork.js';
import { DEFAULT_WORK_SLOTS } from '../constants/trainerHierarchy.js';
import wiseappRouter from './wiseapp.js';
import { registerSchedulingRoutes, matchDemoTrainers } from './scheduling.js';
import { registerStaffDeskRoutes } from './staffdesk.js';
import { isS3Configured, copyRemoteRecordingToS3, putRecordingBuffer, streamS3Object, signedUrlForStoredFile, streamS3File, getObjectBuffer, deleteObjectIn, s3Bucket, presignPutUrl, headObject, checkObject, streamRecording, checkRecordingObject } from '../utils/s3Storage.js';
import { livekitConfigured, livekitUrl, livekitToken, classRoomName, endLivekitRoom, LIVEKIT_NOT_CONFIGURED, classRecordingEnabled, startRoomRecording, stopRoomRecording } from '../utils/livekit.js';
import { randomInt as cryptoRandomInt } from 'crypto';

const router = express.Router();

// Short-TTL in-memory cache for expensive HR dashboard aggregations
// (lead-counts, hub-summary, leaderboard, studentOverviewStats). Automatically
// cleared on any successful write to HR/CRM collections.
const HR_CACHE_TTL_MS = 25000;
const hrDashboardCache = new Map();
const clearHrDashboardCache = () => { hrDashboardCache.clear(); };
const getHrCache = (key) => {
  const hit = hrDashboardCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > HR_CACHE_TTL_MS) { hrDashboardCache.delete(key); return null; }
  return hit.data;
};
const setHrCache = (key, data) => {
  if (hrDashboardCache.size >= 400) hrDashboardCache.clear();
  hrDashboardCache.set(key, { at: Date.now(), data });
  return data;
};
router.use((req, res, next) => {
  if (req.method !== 'GET' && /^\/(leads|students|demos|team|users|hr\/targets|closures|calls|branches|admin\/users)/i.test(req.path)) {
    res.on('finish', () => { if (res.statusCode < 400) clearHrDashboardCache(); });
  }
  next();
});

// Drop legacy unique index if it exists in MongoDB so group demos up to 6 students work smoothly
Demo.collection?.dropIndex('trainerId_1_preferredDate_1_timeSlot_1').catch(() => {});

// Every API call needs a valid login token (see middleware/auth.js for the few public routes)
router.use(requireAuth);

// Fail fast when MongoDB isn't connected, instead of letting every query sit
// in Mongoose's buffer for 10s and then surface a generic 500 (e.g. the Atlas
// cluster is paused, the current IP isn't in Atlas Network Access, or the
// machine has no internet/DNS right now). /health stays exempt so it can
// always report the real status.
router.use((req, res, next) => {
  if (req.path === '/health') return next();
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      message: 'Database is not connected right now. Please retry in a few seconds.'
    });
  }
  next();
});

// The login token keeps the role/branch the user had when they signed in (valid 7 days).
// Re-read them from the User record (cached 60s) so a changed role or branch applies at
// once — e.g. a Branch Head is always pinned to their current branch.
const liveUserCache = new Map(); // key → { at, doc }
router.use(async (req, res, next) => {
  if (req.path === '/health' || req.path === '/auth/file-token') return next();
  try {
    const u = req.user;
    if (!u || u.studentId || u.trainerId) return next();
    const key = String(u.sub || u.email || '').toLowerCase();
    if (!key) return next();
    let hit = liveUserCache.get(key);
    if (!hit || Date.now() - hit.at > 60000) {
      const or = [];
      if (mongoose.isValidObjectId(u.sub)) or.push({ _id: u.sub });
      // User.email is stored lowercased + unique, so an exact match uses the index (a regex scans every user)
      if (u.email) or.push({ email: String(u.email).trim().toLowerCase() });
      const doc = or.length ? await User.findOne({ $or: or }).select('role branch').lean() : null;
      hit = { at: Date.now(), doc };
      liveUserCache.set(key, hit);
    }
    if (hit.doc) {
      // Only role & branch: the token's department is the login mapping (e.g. HR Department
      // Head → leadership desk), not the raw User.department, so it must be kept as is.
      req.user = {
        ...u,
        role: hit.doc.role || u.role || '',
        branch: hit.doc.branch || u.branch || ''
      };
    }
  } catch (_) { /* keep the token's values */ }
  next();
});

// A Branch Head / Business Lead account with no branch set must not fall through to "all branches"
const isBranchHeadWithoutBranch = (req) => /branch\s*(manager|head)|business\s*(lead|head)/i.test(req.user?.role || '')
  && !String(req.user?.branch || '').trim()
  && !/admin/i.test(req.user?.role || '') && !['admin', 'leadership'].includes(req.user?.department);
router.use((req, res, next) => {
  if (req.user && isBranchHeadWithoutBranch(req) && /^\/(leads|students|demos|recordings)(\/|$)/.test(req.path)) {
    return res.status(403).json({ error: 'No branch is set on this account. Ask Admin to set the branch.' });
  }
  next();
});

// HR Team Lead: the names whose records they may see / change (own + team).
// Resolved once per request so the sync ownership checks can use it.
router.use(async (req, res, next) => {
  if (req.path === '/health' || req.path === '/auth/file-token') return next();
  // Admin → View Dashboards → HR Team Lead: the client sends X-View-As-Tl (the TL's
  // user id or name) so every list is limited to that TL's team / branch — only
  // honoured for org-wide viewers (it can only narrow what they already see).
  const viewAs = String(req.headers['x-view-as-tl'] || '').trim();
  if (viewAs && req.user && isOrgWideViewer(req)) {
    try {
      const tl = mongoose.isValidObjectId(viewAs)
        ? await User.findById(viewAs).select('name branch role').lean()
        : await User.findOne({ name: exactNameRx(decodeURIComponent(viewAs)) }).select('name branch role').lean();
      if (tl?.name) {
        const { members } = await findHrTeam({ name: tl.name, branch: tl.branch || '', id: String(tl._id) });
        req.adminViewTl = { name: tl.name, branch: tl.branch || '', names: [tl.name, ...members.map((m) => m.name)] };
      }
    } catch (_) { /* fall back to the normal admin view */ }
  }
  try { req.hrTeamNames = await hrTeamScopeNames(req); } catch (_) { req.hrTeamNames = null; }
  // Branch Head / Business Lead: names of their branch's HRs (record ownership checks)
  try {
    req.branchOwnerNames = (req.user && isScopedBranchManager(req))
      ? await branchStudentOwnerNames(getBranchManagerBranch(req))
      : null;
  } catch (_) { req.branchOwnerNames = null; }
  next();
});

// HR Toppers spotlight cache — cleared the moment a student / admission is saved,
// so the next dashboard poll shows the new topper straight away.
const toppersCache = { at: 0, day: '', data: null };
router.use((req, res, next) => {
  if (req.method !== 'GET' && /^\/(students|student-portal|hr\/targets)(\/|$)/.test(req.path)) toppersCache.at = 0;
  next();
});

// Health Check
router.get('/health', (req, res) => {
  const isMongoConnected = mongoose.connection.readyState === 1;
  res.json({
    status: 'online',
    system: 'Thoughtflows HRMS & CRM API',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    database: isMongoConnected ? 'connected' : 'offline'
  });
});

// ==========================================
// CALLING — Knowlarity SuperReceptionist click-to-call
//   1. /calls/dial        Knowlarity rings the counsellor, then connects the lead
//   2. /calls/:sid/status polled by the call screen. SR has no live per-call
//      status API, so this is served from the webhook row, then the call log.
//   3. /calls/knowlarity/webhook  Knowlarity posts the final status + recording,
//      which is saved even if the counsellor closed the call screen. Set this URL
//      as the Call Notify / callback URL in the SuperReceptionist panel.
// ==========================================
// Knowlarity auth is two separate keys and they are easy to swap by mistake:
//   x-api-key     = SR username + ":" + application access key  (KNOWLARITY_X_API_KEY)
//   Authorization = the SR API key                              (KNOWLARITY_SR_API_KEY)
function knowlarityConfig() {
  return {
    // x-api-key header — "USERNAME:APPLICATION_ACCESS_KEY"
    xApiKey: process.env.KNOWLARITY_X_API_KEY || process.env.KNOWLARITY_API_KEY || '',
    // authorization header — SR_API_KEY
    srApiKey: process.env.KNOWLARITY_SR_API_KEY || process.env.KNOWLARITY_AUTH_KEY || '',
    srNumber: process.env.KNOWLARITY_SR_NUMBER || '',    // k_number — your Knowlarity virtual number
    callerId: process.env.KNOWLARITY_CALLER_ID || '',    // shown to agent + lead; defaults to the SR number
    channel: process.env.KNOWLARITY_CHANNEL || 'Basic',  // plan channel in the path: Basic | Advance | Premium | Enterprise
    baseUrl: String(process.env.KNOWLARITY_BASE_URL || 'https://kpi.knowlarity.com').replace(/\/+$/, ''),
    defaultAgentPhone: process.env.KNOWLARITY_DEFAULT_AGENT_PHONE || '',
    // Public URL of this API (e.g. https://thoughtflows-hrms-crm.onrender.com) — enables the status webhook
    publicApiUrl: String(process.env.PUBLIC_API_URL || '').replace(/\/+$/, ''),
    webhookKey: process.env.KNOWLARITY_WEBHOOK_KEY || ''
  };
}

function knowlarityMissing() {
  const c = knowlarityConfig();
  return [['KNOWLARITY_X_API_KEY', c.xApiKey], ['KNOWLARITY_SR_API_KEY', c.srApiKey], ['KNOWLARITY_SR_NUMBER', c.srNumber]]
    .filter(([, v]) => !v).map(([k]) => k);
}

// The two keys get pasted the wrong way round often enough to be worth saying so
function knowlarityKeyWarning() {
  const c = knowlarityConfig();
  if (c.xApiKey && !c.xApiKey.includes(':')) {
    return 'KNOWLARITY_X_API_KEY should look like "username:application-access-key" — the plain SR API key goes in KNOWLARITY_SR_API_KEY.';
  }
  return '';
}

function knowlarityUrl(path) {
  const c = knowlarityConfig();
  return `${c.baseUrl}/${c.channel}/v1/account${path}`;
}

function knowlarityHeaders() {
  const c = knowlarityConfig();
  return {
    accept: 'application/json',
    'content-type': 'application/json',
    authorization: c.srApiKey,
    'x-api-key': c.xApiKey
  };
}

// Knowlarity notifications are not consistent about field names across accounts,
// so every read goes through this and takes the first key that has a value.
function pickField(obj, ...keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return '';
}

// Indian numbers only need normalizing to E.164 — a bare 10-digit mobile
// gets a +91 prefix, anything already prefixed is left alone.
// Knowlarity rejects numbers that are not in +91XXXXXXXXXX form.
function toE164India(raw) {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+91${digits.slice(1)}`;
  return digits;
}

// Map Knowlarity's status / dial_status wording to what the call screen understands
const KNOWLARITY_STATUS = {
  queued: 'queued', ringing: 'ringing', inprogress: 'in-progress', connected: 'in-progress',
  answered: 'completed', completed: 'completed', success: 'completed',
  missed: 'no-answer', noanswer: 'no-answer', notanswered: 'no-answer',
  busy: 'busy', failed: 'failed', error: 'failed', cancelled: 'canceled', canceled: 'canceled'
};
function mapKnowlarityStatus(raw) {
  return KNOWLARITY_STATUS[String(raw || '').toLowerCase().replace(/[^a-z]/g, '')] || '';
}

// Lead/counsellor context for calls dialled in this process, keyed by Knowlarity
// call id — the notify callback does not always echo additional_params back.
const pendingCalls = new Map();
function rememberCall(callId, ctx) {
  if (!callId) return;
  pendingCalls.set(String(callId), { ...ctx, at: Date.now() });
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [k, v] of pendingCalls) if (v.at < cutoff) pendingCalls.delete(k);
}

// Create or update the recording row for one bridged call (keyed by the provider call id)
async function upsertBridgeRecording({ callSid, leadId, leadName, leadPhone, counselorName, counselorPhone, durationSeconds, audioUrl, outcome, notes }, source = 'knowlarity') {
  if (!callSid) return null;
  let rec = await CallRecording.findOne({ callSid });
  const isNew = !rec;
  if (!rec) {
    rec = new CallRecording({ callSid, source, leadName: leadName || 'Lead', leadPhone: leadPhone || '' });
  }
  if (leadId && mongoose.isValidObjectId(leadId)) rec.leadId = leadId;
  if (leadName) rec.leadName = leadName;
  if (leadPhone) rec.leadPhone = leadPhone;
  if (counselorName) rec.counselorName = counselorName;
  if (counselorPhone) rec.counselorPhone = counselorPhone;
  if (Number(durationSeconds)) rec.durationSeconds = Number(durationSeconds);
  if (audioUrl && /^recordings\//i.test(audioUrl)) {
    // Already copied into S3 (downloadAndStoreRecording) — store the key
    rec.audioUrl = audioUrl;
    rec.storageKey = audioUrl;
    rec.storageProvider = 'amplify';
  } else if (audioUrl && audioUrl !== rec.audioUrl && !rec.storageKey) {
    // Provider link (Knowlarity / Edesy): copy it into S3 once so it never expires
    const key = /^https?:\/\//i.test(audioUrl) ? await copyRemoteRecordingToS3(audioUrl, `${source}_${callSid}`) : '';
    rec.audioUrl = key || audioUrl;
    if (key) { rec.storageKey = key; rec.storageProvider = 'amplify'; }
    else if (/^https?:\/\//i.test(audioUrl)) rec.storageProvider = 'external';
  }
  if (outcome) rec.outcome = outcome;
  if (notes) rec.notes = notes;
  if (!rec.audioUrl) return null; // Knowlarity had no recording (call not answered)
  await rec.save();
  if (isNew && rec.leadId) {
    await StudentLead.findByIdAndUpdate(rec.leadId, { $inc: { callCount: 1 }, lastCallTime: new Date() });
  }
  return rec;
}

// Knowlarity has no "get one call" endpoint, so the call log is scanned for the id.
// Times are sent as "YYYY-MM-DD HH:MM:SS" IST, which is what the SR panel uses.
async function fetchKnowlarityCallLog(callId, { customerNumber = '' } = {}) {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const istStamp = (d) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 19).replace('T', ' ');
  const end = new Date();
  const start = new Date(end.getTime() - 6 * 60 * 60 * 1000);
  const qs = new URLSearchParams({ start_time: istStamp(start), end_time: istStamp(end), limit: '100' });
  if (customerNumber) qs.set('customer_number', customerNumber);
  const response = await fetch(`${knowlarityUrl('/calllog')}?${qs.toString()}`, { headers: knowlarityHeaders() });
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  const rows = Array.isArray(data?.objects) ? data.objects : (Array.isArray(data) ? data : []);
  return rows.find((r) => [r?.call_id, r?.callid, r?.uuid, r?.id]
    .some((v) => v && String(v) === String(callId))) || null;
}

// ==========================================
// CALLING — Edesy Number Masking click-to-call (drop-in alternative to Knowlarity)
//   Switched on by setting TELEPHONY_PROVIDER=edesy in server/.env. Mirrors the
//   Knowlarity bridge flow above:
//   1. /calls/dial dials party_a (the counsellor) first, then bridges party_b (the lead).
//   2. /calls/:callSid/status is polled by the call screen.
//   3. /calls/edesy/webhook receives call.completed / recording.ready events — set this
//      as the webhook URL on the Edesy dashboard (masking.edesy.in).
//   Edesy's recording link expires in ~1 hour, so every save downloads the audio and
//   keeps it on our own disk, the same way browser_mic/phone_sync recordings are stored.
// ==========================================
function activeProvider() {
  const p = String(process.env.TELEPHONY_PROVIDER || '').toLowerCase().trim();
  if (p === 'knowlarity') return 'knowlarity';
  if (p === 'edesy') return 'edesy';
  return process.env.KNOWLARITY_X_API_KEY && !process.env.EDESY_API_KEY ? 'knowlarity' : 'edesy';
}

function edesyConfig() {
  return {
    // Confirmed working 2026-10-21 via direct testing: masking.edesy.in > API Keys >
    // create key, sent as a plain Bearer token. (The Account SID/Auth Token pair shown
    // on the dashboard's "API Credentials" panel is for a different, Twilio-shaped
    // product — it returns NUMBER_NOT_OWNED / 404s against the /v1/masking/* endpoints
    // below, which is what this integration actually needs.)
    apiKey: process.env.EDESY_API_KEY || '',
    baseUrl: String(process.env.EDESY_BASE_URL || 'https://voice-api.edesy.in/v1').replace(/\/+$/, ''),
    defaultAgentPhone: process.env.EDESY_DEFAULT_AGENT_PHONE || '',
    maxDurationSec: Number(process.env.EDESY_MAX_CALL_DURATION_SEC || 0) || undefined,
    // How long the masked number stays reachable for an inbound callback after this
    // dial, via the Session API (separate from the call itself). Default 3 hours.
    sessionExpiryMinutes: Number(process.env.EDESY_SESSION_EXPIRY_MINUTES || 180),
    webhookSecret: process.env.EDESY_WEBHOOK_SECRET || '',  // HMAC-SHA256 signing secret from the Edesy dashboard
    webhookSignatureHeader: String(process.env.EDESY_WEBHOOK_SIGNATURE_HEADER || 'x-edesy-signature').toLowerCase()
  };
}

function edesyMissing() {
  const c = edesyConfig();
  return [['EDESY_API_KEY', c.apiKey]].filter(([, v]) => !v).map(([k]) => k);
}

function edesyUrl(p) {
  return `${edesyConfig().baseUrl}${p}`;
}

function edesyHeaders() {
  const c = edesyConfig();
  return {
    accept: 'application/json',
    'content-type': 'application/json',
    authorization: `Bearer ${c.apiKey}`
  };
}

const EDESY_STATUS = {
  initiated: 'queued', ringing: 'ringing', inprogress: 'in-progress', connected: 'in-progress', answered: 'in-progress',
  completed: 'completed', success: 'completed',
  noanswer: 'no-answer', missed: 'no-answer', notanswered: 'no-answer',
  busy: 'busy', failed: 'failed', error: 'failed', cancelled: 'canceled', canceled: 'canceled'
};
function mapEdesyStatus(raw) {
  return EDESY_STATUS[String(raw || '').toLowerCase().replace(/[^a-z]/g, '')] || '';
}

// Edesy's recording link is signed and expires in ~1 hour, so it is downloaded once
// and served back from our own /recordings/<file> static route (see server.js).
async function downloadAndStoreRecording(remoteUrl, prefix) {
  if (!remoteUrl) return '';
  // Permanent copy in the S3 bucket (returns the 'recordings/...' key)
  if (isS3Configured()) {
    const key = await copyRemoteRecordingToS3(remoteUrl, prefix);
    if (key) return key;
  }
  // Fallback only when S3 is not configured: the API server's disk
  try {
    const response = await fetch(remoteUrl);
    if (!response.ok) return '';
    const contentType = response.headers.get('content-type') || '';
    const ext = contentType.includes('wav') ? 'wav' : contentType.includes('ogg') ? 'ogg' : 'mp3';
    const buffer = Buffer.from(await response.arrayBuffer());
    const uploadsDir = path.join(process.cwd(), 'uploads/recordings');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(uploadsDir, filename), buffer);
    return `/recordings/${filename}`;
  } catch (err) {
    console.error('Edesy recording download failed:', err.message);
    return '';
  }
}

function edesyConfigStatusHandler(req, res) {
  const missing = edesyMissing();
  res.json({
    provider: 'edesy',
    configured: missing.length === 0,
    missing,
    webhook: Boolean(process.env.PUBLIC_API_URL)
  });
}

async function edesyDialHandler(req, res) {
  const { leadPhone, agentPhone, leadId = '', leadName = '' } = req.body || {};
  if (!leadPhone) return res.status(400).json({ error: 'leadPhone is required' });
  const missing = edesyMissing();
  if (missing.length) return res.status(503).json({ error: `Edesy is not configured. Add ${missing.join(', ')} to server/.env and restart.` });

  const c = edesyConfig();
  let profilePhone = '';
  try {
    const me = req.user?.email ? await User.findOne({ email: req.user.email }).select('phone') : null;
    profilePhone = me?.phone || '';
  } catch (_) {}
  const from = toE164India(profilePhone || agentPhone || c.defaultAgentPhone);
  const to = toE164India(leadPhone);
  if (!from) return res.status(400).json({ error: 'No phone number is set for your login. Ask admin to add your mobile number to your user account.' });
  if (!to) return res.status(400).json({ error: 'The lead has no usable phone number on file.' });
  if (from === to) return res.status(400).json({ error: "Your number and the lead's number cannot be the same." });

  try {
    // Confirmed working 2026-10-21 via direct testing: POST /v1/masking/calls, with
    // { party_a, party_b } as bare 10-digit Indian numbers — NOT { from, to }, and NOT
    // E.164 with a +91 prefix (both of those were the earlier, wrong assumption).
    const partyA = from.replace(/^\+?91/, '');
    const partyB = to.replace(/^\+?91/, '');

    // Best-effort: also open/refresh a two-way Session so the student can call the
    // masked number back later and still reach this counsellor — the one-shot dial
    // below only covers the outbound leg. Idempotent on `reference`, so repeat clicks
    // for the same lead extend the existing session instead of erroring. Non-blocking:
    // if this fails (e.g. capacity busy), the outbound dial below still proceeds.
    try {
      await fetch(edesyUrl('/masking/sessions'), {
        method: 'POST',
        headers: edesyHeaders(),
        body: JSON.stringify({
          party_a: partyA,
          party_b: partyB,
          reference: `lead_${leadId || partyB}`,
          expiry_minutes: c.sessionExpiryMinutes
        })
      });
    } catch (sessionErr) {
      console.warn('Edesy session upsert (inbound callback window) failed — continuing with outbound-only dial:', sessionErr.message);
    }

    const payload = { party_a: partyA, party_b: partyB };
    if (c.maxDurationSec) payload.max_duration_sec = c.maxDurationSec;
    const response = await fetch(edesyUrl('/masking/calls'), {
      method: 'POST',
      headers: edesyHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data?.error?.message || data?.error?.code || data?.message || `Edesy returned HTTP ${response.status}`;
      return res.status(502).json({ error: typeof message === 'string' ? message : JSON.stringify(message) });
    }
    const ok = data?.data || data || {};
    // Confirmed response fields: call_sid, status ("initiated"), party_a, party_b, masked_number.
    const callSid = String(pickField(ok, 'call_sid', 'id', 'sid', 'callId', 'call_id') || '');
    rememberCall(callSid, { leadId, leadName, counselor: req.user?.name || '', from, to });
    res.json({ provider: 'edesy', callSid, status: mapEdesyStatus(pickField(ok, 'status', 'call_status', 'state')) || 'queued', from, to, maskedNumber: pickField(ok, 'masked_number') || '' });
  } catch (err) {
    res.status(502).json({ error: `Could not reach Edesy: ${err.message}` });
  }
}

async function edesyStatusHandler(req, res) {
  const missing = edesyMissing();
  if (missing.length) return res.status(503).json({ error: 'Edesy is not configured.' });
  const callSid = req.params.callSid;
  try {
    const rec = await CallRecording.findOne({ callSid });
    if (rec) {
      return res.json({
        provider: 'edesy',
        callSid,
        status: 'completed',
        duration: Number(rec.durationSeconds || 0),
        startTime: rec.createdAt,
        endTime: rec.updatedAt,
        recordingUrl: rec.audioUrl || null
      });
    }
    // Path confirmed working 2026-10-21 (same base fix as the dial handler above).
    // Field names below for status are confirmed; the recording field name just under
    // this block is still a best guess — verify once a completed call has a recording.
    const response = await fetch(edesyUrl(`/masking/calls/${callSid}`), { headers: edesyHeaders() });
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      const d = data?.data || data || {};
      const status = mapEdesyStatus(pickField(d, 'status', 'call_status', 'state'));
      // Completed but the webhook hasn't landed yet — fetch & save the recording now
      if (status === 'completed') {
        let recordingUrl = '';
        try {
          const recResp = await fetch(edesyUrl(`/masking/calls/${callSid}/recording`), { headers: edesyHeaders() });
          const recData = await recResp.json().catch(() => ({}));
          recordingUrl = recResp.ok ? pickField(recData?.data || recData || {}, 'url', 'recording_url', 'audio_url') : '';
        } catch (_) {}
        if (recordingUrl) {
          const ctx = pendingCalls.get(String(callSid)) || {};
          const localUrl = await downloadAndStoreRecording(recordingUrl, `edesy_${callSid}`);
          await upsertBridgeRecording({
            callSid,
            leadId: ctx.leadId,
            leadName: ctx.leadName,
            leadPhone: pickField(d, 'to', 'target_number', 'to_number') || ctx.to || '',
            counselorName: ctx.counselor || '',
            counselorPhone: pickField(d, 'from', 'caller_number', 'from_number') || ctx.from || '',
            durationSeconds: pickField(d, 'duration_sec', 'bill_duration_sec', 'duration') || 0,
            audioUrl: localUrl,
            outcome: 'Follow-up Needed'
          }, 'edesy');
        }
      }
      return res.json({
        provider: 'edesy',
        callSid,
        status: status || 'in-progress',
        duration: Number(pickField(d, 'duration_sec', 'bill_duration_sec', 'duration') || 0),
        startTime: pickField(d, 'started_at', 'start_time') || null,
        endTime: pickField(d, 'ended_at', 'end_time') || null,
        recordingUrl: null
      });
    }
    res.json({ provider: 'edesy', callSid, status: 'in-progress', duration: 0, recordingUrl: null });
  } catch (err) {
    res.status(502).json({ error: `Could not reach Edesy: ${err.message}` });
  }
}

function edesyHangupHandler(req, res) {
  res.json({
    success: false,
    unsupported: true,
    provider: 'edesy',
    status: 'in-progress',
    message: 'Hang up on your phone — Edesy ends the bridged call from the handset.'
  });
}

async function processEdesyCallRecord(d) {
  const callSid = String(pickField(d, 'call_sid', 'jambonz_call_sid', 'id', 'sid', 'callId', 'call_id') || '');
  if (!callSid) return null;

  const existing = await CallRecording.findOne({ callSid });
  if (existing && existing.isDeleted) {
    return null; // Intentionally deleted by user — do not resurrect
  }

  const ctx = pendingCalls.get(callSid) || {};
  const status = mapEdesyStatus(pickField(d, 'status', 'call_status', 'state'));
  const rawDirection = String(pickField(d, 'direction') || '').toLowerCase();

  const numA = String(pickField(d, 'from', 'caller_number', 'from_number') || ctx.from || '').replace(/\D/g, '').slice(-10);
  const numB = String(pickField(d, 'to', 'target_number', 'to_number') || ctx.to || '').replace(/\D/g, '').slice(-10);

  // Inbound call detection:
  // If direction is explicitly inbound, OR if ctx has no outbound record and target is a staff member
  let isInbound = rawDirection === 'inbound' || rawDirection.includes('inbound');
  if (!isInbound && !rawDirection && !ctx.to && numB) {
    const counselorInB = await User.findOne({ phone: new RegExp(numB + '$') }).catch(() => null);
    if (counselorInB) isInbound = true;
  }

  // For inbound calls: caller (numA) is the student, target (numB) is the counselor/staff.
  // For outbound calls: caller (numA) is the counselor/staff, target (numB) is the student.
  const studentPhone = isInbound ? numA : (numB || numA);
  const counselorPhone = isInbound ? numB : numA;

  let leadId = ctx.leadId || '';
  let leadName = ctx.leadName || '';
  if (studentPhone) {
    const lead = await StudentLead.findOne({ phone: new RegExp(studentPhone + '$') }).catch(() => null);
    if (lead) {
      leadId = lead._id;
      if (!leadName) leadName = lead.name || lead.fullName || '';
    } else {
      const student = await Student.findOne({ mobile: new RegExp(studentPhone + '$') }).catch(() => null);
      if (student && !leadName) leadName = student.name || 'Student';
    }
  }
  if (!leadName) leadName = isInbound ? `Inbound (${studentPhone || 'Unknown'})` : `Lead (${studentPhone || 'Unknown'})`;

  let counselorName = ctx.counselor || '';
  if (!counselorName && counselorPhone) {
    const u = await User.findOne({ phone: new RegExp(counselorPhone + '$') }).catch(() => null);
    if (u) counselorName = u.name || u.userName || '';
  }

  let recordingUrl = pickField(d, 'recording_url', 'recordingUrl', 'audio_url', 'url');
  if (!recordingUrl && (status === 'completed' || d.recording_ready)) {
    try {
      const recResp = await fetch(edesyUrl(`/masking/calls/${callSid}/recording`), { headers: edesyHeaders() });
      const recData = await recResp.json().catch(() => ({}));
      recordingUrl = recResp.ok ? pickField(recData?.data || recData || {}, 'url', 'recording_url', 'audio_url') : '';
    } catch (_) {}
  }

  let audioUrl = '';
  if (recordingUrl) {
    audioUrl = await downloadAndStoreRecording(recordingUrl, `edesy_${callSid}`);
  }

  const durationSeconds = Number(pickField(d, 'duration_sec', 'bill_duration_sec', 'duration') || 0);
  const outcome = isInbound
    ? (status === 'completed' || durationSeconds > 0 ? 'Inbound Connected' : 'Inbound Missed')
    : (status === 'completed' || durationSeconds > 0 ? 'Follow-up Needed' : 'Not Reachable');
  const notes = isInbound
    ? `Inbound call from ${studentPhone || 'caller'} received by ${counselorName || counselorPhone || 'Desk'}`
    : `Outbound call to ${studentPhone}`;

  const saved = await upsertBridgeRecording({
    callSid,
    leadId,
    leadName,
    leadPhone: studentPhone,
    counselorName,
    counselorPhone,
    durationSeconds,
    audioUrl,
    outcome,
    notes
  }, 'edesy');

  if (status && status !== 'in-progress' && status !== 'ringing') {
    pendingCalls.delete(callSid);
  }

  return saved;
}

// Edesy call event webhook (call.initiated / call.completed / recording.ready), verified
// with an HMAC-SHA256 signature when EDESY_WEBHOOK_SECRET is set (header name configurable
// via EDESY_WEBHOOK_SIGNATURE_HEADER — confirm the exact header Edesy sends on the dashboard).
async function edesyWebhookHandler(req, res) {
  try {
    const c = edesyConfig();
    if (c.webhookSecret) {
      const signature = req.headers[c.webhookSignatureHeader];
      const raw = req.rawBody;
      if (!signature || !raw) return res.status(401).json({ error: 'Missing webhook signature' });
      const expected = crypto.createHmac('sha256', c.webhookSecret).update(raw).digest('hex');
      const sigBuf = Buffer.from(String(signature));
      const expBuf = Buffer.from(expected);
      const ok = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
      if (!ok) return res.status(401).json({ error: 'Invalid webhook signature' });
    }
    const body = req.body || {};
    const d = body.data || body || {};
    await processEdesyCallRecord(d);
    res.json({ success: true });
  } catch (err) {
    console.error('Edesy webhook error:', err.message);
    res.status(500).json({ error: err.message });
  }
}

// Reconcile / sync recent call recordings (both inbound and outbound) from Edesy API
async function edesySyncHandler(req, res) {
  try {
    const missing = edesyMissing();
    if (missing.length) return res.status(503).json({ error: 'Edesy is not configured.' });
    const response = await fetch(edesyUrl('/masking/call-logs?limit=50'), { headers: edesyHeaders() });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(502).json({ error: data?.error?.message || `Edesy returned HTTP ${response.status}` });
    }
    const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
    let synced = 0;
    for (const item of list) {
      const sid = String(pickField(item, 'call_sid', 'jambonz_call_sid', 'id', 'sid') || '');
      if (!sid) continue;
      const existing = await CallRecording.findOne({ callSid: sid });
      if (existing) {
        if (existing.isDeleted) continue; // Skip user-deleted recordings
        if (existing.audioUrl) continue;
      }
      const saved = await processEdesyCallRecord(item);
      if (saved) synced++;
    }
    res.json({ success: true, count: list.length, newlySynced: synced });
  } catch (err) {
    console.error('Edesy sync error:', err.message);
    res.status(502).json({ error: `Sync failed: ${err.message}` });
  }
}

router.get('/calls/config-status', (req, res) => {
  if (activeProvider() === 'edesy') return edesyConfigStatusHandler(req, res);
  const missing = knowlarityMissing();
  res.json({
    provider: 'knowlarity',
    configured: missing.length === 0,
    missing,
    warning: knowlarityKeyWarning() || undefined,
    channel: knowlarityConfig().channel,
    webhook: Boolean(knowlarityConfig().publicApiUrl)
  });
});

router.post('/calls/dial', async (req, res) => {
  if (activeProvider() === 'edesy') return edesyDialHandler(req, res);
  const { leadPhone, agentPhone, leadId = '', leadName = '' } = req.body || {};
  if (!leadPhone) return res.status(400).json({ error: 'leadPhone is required' });
  const missing = knowlarityMissing();
  if (missing.length) return res.status(503).json({ error: `Knowlarity is not configured. Add ${missing.join(', ')} to server/.env and restart.` });

  const c = knowlarityConfig();
  // Counsellor's phone: their user profile, else what the screen sent, else the default agent
  let profilePhone = '';
  try {
    const me = req.user?.email ? await User.findOne({ email: req.user.email }).select('phone') : null;
    profilePhone = me?.phone || '';
  } catch (_) {}
  const from = toE164India(profilePhone || agentPhone || c.defaultAgentPhone);
  const to = toE164India(leadPhone);
  if (!from) return res.status(400).json({ error: 'No phone number is set for your login. Ask admin to add your mobile number to your user account.' });
  if (!to) return res.status(400).json({ error: 'The lead has no usable phone number on file.' });

  try {
    const payload = {
      k_number: toE164India(c.srNumber),
      agent_number: from,
      customer_number: to,
      caller_id: toE164India(c.callerId || c.srNumber),
      additional_params: JSON.stringify({ leadId, leadName, counselor: req.user?.name || '' }).slice(0, 250)
    };
    const response = await fetch(knowlarityUrl('/call/makecall'), {
      method: 'POST',
      headers: knowlarityHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.error) {
      const message = data?.error?.message || data?.error || data?.message
        || `Knowlarity returned HTTP ${response.status}`;
      return res.status(502).json({ error: typeof message === 'string' ? message : JSON.stringify(message) });
    }
    const ok = data?.success || data || {};
    const callSid = String(pickField(ok, 'call_id', 'callid', 'uuid', 'id') || '');
    rememberCall(callSid, { leadId, leadName, counselor: req.user?.name || '', from, to });
    res.json({ provider: 'knowlarity', callSid, status: mapKnowlarityStatus(ok.status) || 'queued', from, to });
  } catch (err) {
    res.status(502).json({ error: `Could not reach Knowlarity: ${err.message}` });
  }
});

router.get('/calls/:callSid/status', async (req, res) => {
  if (activeProvider() === 'edesy') return edesyStatusHandler(req, res);
  const missing = knowlarityMissing();
  if (missing.length) return res.status(503).json({ error: 'Knowlarity is not configured.' });
  const callSid = req.params.callSid;
  try {
    // The notify webhook writes the finished call first, so trust that row when it exists
    const rec = await CallRecording.findOne({ callSid });
    if (rec) {
      return res.json({
        provider: 'knowlarity',
        callSid,
        status: 'completed',
        duration: Number(rec.durationSeconds || 0),
        startTime: rec.createdAt,
        endTime: rec.updatedAt,
        recordingUrl: rec.audioUrl || null
      });
    }
    const log = await fetchKnowlarityCallLog(callSid, { customerNumber: pendingCalls.get(String(callSid))?.to || '' });
    if (log) {
      return res.json({
        provider: 'knowlarity',
        callSid,
        status: mapKnowlarityStatus(pickField(log, 'call_status', 'dial_status', 'status', 'disposition')) || 'in-progress',
        duration: Number(pickField(log, 'call_duration', 'conversation_duration', 'duration') || 0),
        startTime: pickField(log, 'start_time', 'time') || null,
        endTime: pickField(log, 'end_time') || null,
        recordingUrl: pickField(log, 'resource_url', 'recording_url', 'recording', 'audio_url') || null
      });
    }
    // Still bridging — Knowlarity only publishes a call once it is in the log
    res.json({ provider: 'knowlarity', callSid, status: 'in-progress', duration: 0, recordingUrl: null });
  } catch (err) {
    res.status(502).json({ error: `Could not reach Knowlarity: ${err.message}` });
  }
});

// Knowlarity call notification (public — protected by KNOWLARITY_WEBHOOK_KEY when set).
// SR posts some events as GET query strings, so both verbs are accepted.
const knowlarityWebhook = async (req, res) => {
  try {
    const key = knowlarityConfig().webhookKey;
    if (key && req.query.key !== key) return res.status(403).json({ error: 'Bad key' });
    const b = { ...(req.query || {}), ...(req.body || {}) };
    const callSid = String(pickField(b, 'call_id', 'callid', 'uuid', 'callUuid', 'CallSid') || '');
    const ctx = pendingCalls.get(callSid) || {};
    let custom = {};
    try {
      const raw = pickField(b, 'additional_params', 'additional_param', 'custom_params');
      custom = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
    } catch (_) {}
    const status = mapKnowlarityStatus(pickField(b, 'call_status', 'dial_status', 'status', 'disposition'));
    const leadPhone = String(pickField(b, 'customer_number', 'destination', 'customer', 'to') || ctx.to || '')
      .replace(/\D/g, '').slice(-10);
    const leadIdHint = custom.leadId || ctx.leadId || '';
    const lead = leadIdHint && mongoose.isValidObjectId(leadIdHint)
      ? await StudentLead.findById(leadIdHint)
      : (leadPhone ? await StudentLead.findOne({ phone: { $regex: leadPhone } }) : null);
    await upsertBridgeRecording({
      callSid,
      leadId: lead?._id?.toString() || leadIdHint,
      leadName: lead?.fullName || custom.leadName || ctx.leadName,
      leadPhone,
      counselorName: custom.counselor || ctx.counselor || lead?.counselorAssigned || '',
      counselorPhone: String(pickField(b, 'agent_number', 'agent', 'from') || ctx.from || '').replace(/\D/g, '').slice(-10),
      durationSeconds: pickField(b, 'call_duration', 'conversation_duration', 'duration', 'billing_duration') || 0,
      audioUrl: pickField(b, 'resource_url', 'recording_url', 'recording', 'audio_url') || '',
      outcome: status === 'completed' ? 'Follow-up Needed' : 'Not Reachable'
    });
    if (status && status !== 'in-progress' && status !== 'ringing') pendingCalls.delete(callSid);
    res.json({ success: true });
  } catch (err) {
    console.error('Knowlarity webhook error:', err.message);
    res.status(500).json({ error: err.message });
  }
};
router.post('/calls/knowlarity/webhook', knowlarityWebhook);
router.get('/calls/knowlarity/webhook', knowlarityWebhook);
router.post('/calls/edesy/webhook', edesyWebhookHandler);
router.get('/calls/edesy/webhook', edesyWebhookHandler);
router.post('/calls/edesy/sync', edesySyncHandler);
router.get('/calls/edesy/sync', edesySyncHandler);

router.post('/calls/:callSid/hangup', async (req, res) => {
  if (activeProvider() === 'edesy') return edesyHangupHandler(req, res);
  // SuperReceptionist has no hangup API for a bridged call — the leg is ended on
  // the handset. Answer 200 so the call screen can close cleanly and say why.
  res.json({
    success: false,
    unsupported: true,
    provider: 'knowlarity',
    status: 'in-progress',
    message: 'Hang up on your phone — Knowlarity ends the bridged call from the handset.'
  });
});

router.get('/recordings', async (req, res) => {
  try {
    await ensureStaffNamesLoaded();
    const { leadPhone, leadId, studentId, search } = req.query;
    // Counsellors only hear their own calls; managers may filter by name
    const counselorName = isScopedHr(req) ? req.user?.name : (req.query.counselorName || req.query.counselor);
    let query = { isDeleted: { $ne: true } };
    if (leadPhone) {
      const digits = leadPhone.replace(/[^\d]/g, '');
      if (digits) query.leadPhone = { $regex: digits, $options: 'i' };
    }
    if (leadId && mongoose.isValidObjectId(leadId)) {
      query.leadId = leadId;
    }
    if (studentId) {
      query.$or = [
        { studentId: studentId },
        ...(mongoose.isValidObjectId(studentId) ? [{ studentMongoId: studentId }] : [])
      ];
    }
    const recBranch = !req.hrTeamNames && !isScopedHr(req) ? requestBranchScope(req) : '';
    if (req.hrTeamNames) {
      const names = pickTeamNames(req.hrTeamNames, req.query.counselorName || req.query.counselor);
      query.counselorName = { $in: names.map((n) => counselorNameRx(n)) };
    } else if (recBranch) {
      // Branch Head: only the calls of their own branch's HR staff
      const staff = await branchHrNames(recBranch);
      const names = staff.length ? pickTeamNames(staff, req.query.counselorName || req.query.counselor) : [NO_MATCH_NAME];
      query.counselorName = { $in: names.map((n) => counselorNameRx(n)) };
    } else if (counselorName && counselorName !== 'all') query.counselorName = counselorNameRx(counselorName);
    if (search) {
      // Keep any studentId filter: both must hold
      if (query.$or) { query.$and = [{ $or: query.$or }]; delete query.$or; }
      const searchOr = [
        { leadName: { $regex: escapeRegex(String(search).trim()), $options: 'i' } },
        { leadPhone: { $regex: escapeRegex(String(search).trim()), $options: 'i' } },
        { counselorName: { $regex: escapeRegex(String(search).trim()), $options: 'i' } },
        { outcome: { $regex: escapeRegex(String(search).trim()), $options: 'i' } },
        { notes: { $regex: escapeRegex(String(search).trim()), $options: 'i' } },
        { studentId: { $regex: escapeRegex(String(search).trim()), $options: 'i' } }
      ];
      if (query.$and) query.$and.push({ $or: searchOr }); else query.$or = searchOr;
    }
    const enrichRecording = (r) => {
      if (!r) return r;
      if (!r.storageKey && r.audioUrl) {
        const match = String(r.audioUrl).match(/(?:amazonaws\.com(?::\d+)?\/[^\/]+\/|(?:amazonaws\.com(?::\d+)?\/))?(recordings\/[^\?#]+)/i);
        if (match && match[1]) {
          try {
            r.storageKey = decodeURIComponent(match[1]);
          } catch (_) {
            r.storageKey = match[1];
          }
        }
      }
      return r;
    };

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    if (hasPagination) {
      const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limitNum = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 50));
      const skip = (pageNum - 1) * limitNum;
      // Totals for the summary cards cover every recording in scope, not just this page
      const [recordings, totalCount, statsAgg] = await Promise.all([
        CallRecording.find(query).select('-ai.transcript').sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
        CallRecording.countDocuments(query),
        CallRecording.aggregate([
          { $match: query },
          { $group: { _id: null, totalDurationSec: { $sum: { $ifNull: ['$durationSeconds', 0] } }, phones: { $addToSet: '$leadPhone' }, counsellors: { $addToSet: '$counselorName' } } },
          { $project: { _id: 0, totalDurationSec: 1, uniqueLeads: { $size: { $filter: { input: '$phones', cond: { $gt: [{ $strLenCP: { $ifNull: ['$$this', ''] } }, 0] } } } }, counsellors: { $size: '$counsellors' } } }
        ]).catch(() => [])
      ]);
      return res.json({
        recordings: recordings.map(enrichRecording),
        totalCount,
        stats: { totalCount, totalDurationSec: statsAgg[0]?.totalDurationSec || 0, uniqueLeads: statsAgg[0]?.uniqueLeads || 0, counsellors: statsAgg[0]?.counsellors || 0 },
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(totalCount / limitNum))
      });
    }
    const recordings = await CallRecording.find(query).select('-ai.transcript').sort({ createdAt: -1 }).lean();
    res.json(recordings.map(enrichRecording));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- AI call analysis ------------------------------------------------------
// Which counsellors' calls this user may see (same rules as GET /recordings):
// an HR only their own, a Team Lead their team, a Branch Head their branch's HRs.
async function recordingOwnerCond(req, requested = '') {
  await ensureStaffNamesLoaded();
  if (isScopedHr(req)) return counselorNameRx(req.user?.name || NO_MATCH_NAME);
  if (req.hrTeamNames) return { $in: pickTeamNames(req.hrTeamNames, requested).map((n) => counselorNameRx(n)) };
  const recBranch = requestBranchScope(req);
  if (recBranch) {
    const staff = await branchHrNames(recBranch);
    const names = staff.length ? pickTeamNames(staff, requested) : [NO_MATCH_NAME];
    return { $in: names.map((n) => counselorNameRx(n)) };
  }
  if (requested && requested !== 'all') return counselorNameRx(requested);
  return null;
}

// ---- Manual call audit: Team Lead / Branch Head / Business Lead → the HR --------
const AUDIT_AREAS = ['opening', 'needDiscovery', 'courseExplanation', 'objectionHandling', 'demoPush', 'closing', 'tone'];
const cleanText = (v, max = 1500) => String(v || '').trim().slice(0, max);
router.post('/recordings/:id/audit', async (req, res) => {
  try {
    if (!isStaffCaller(req) || isScopedHr(req)) return res.status(403).json({ error: 'Only a Team Lead, Branch Head, Business Lead or Department Head can audit calls.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Recording not found' });
    const q = { _id: req.params.id, isDeleted: { $ne: true } };
    const owner = await recordingOwnerCond(req);
    if (owner) q.counselorName = owner;
    const rec = await CallRecording.findOne(q).select('counselorName leadName leadPhone audit').lean();
    if (!rec) return res.status(404).json({ error: 'Recording not found in your team / branch.' });
    if (normName(rec.counselorName) === normName(req.user?.name)) return res.status(400).json({ error: 'You cannot audit your own call.' });
    const b = req.body || {};
    const score = Math.max(1, Math.min(10, Math.round(Number(b.score) || 0)));
    if (!Number(b.score)) return res.status(400).json({ error: 'Give an overall score (1–10).' });
    const checklist = {};
    AUDIT_AREAS.forEach((k) => { if (['good', 'average', 'poor', 'na'].includes(b.checklist?.[k])) checklist[k] = b.checklist[k]; });
    const verdict = ['good', 'needs_improvement', 'poor'].includes(b.verdict) ? b.verdict : (score >= 8 ? 'good' : score >= 5 ? 'needs_improvement' : 'poor');
    const now = new Date();
    const audit = {
      score, verdict, checklist,
      strengths: cleanText(b.strengths),
      improvements: cleanText(b.improvements),
      actionItems: cleanText(b.actionItems),
      by: req.user?.name || '', byRole: req.user?.role || '',
      at: rec.audit?.at || now, updatedAt: now,
      // A new / changed audit is unread for the HR again
      acknowledgedAt: null, hrReply: rec.audit?.hrReply || ''
    };
    await CallRecording.updateOne({ _id: rec._id }, { $set: { audit } });
    pushNotification({
      audience: 'hr',
      recipientName: rec.counselorName,
      type: 'call_audit',
      title: `📋 Call audit from ${audit.by}: ${score}/10`,
      message: `Your call with ${rec.leadName || rec.leadPhone || 'a candidate'} was audited${audit.improvements ? ` · To improve: ${audit.improvements.slice(0, 140)}` : ''}. Open Call Recordings to read the full report.`,
      createdBy: audit.by
    }).catch(() => {});
    res.json({ success: true, audit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// The HR marks the audit as read (optionally with a reply)
router.post('/recordings/:id/audit/ack', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Recording not found' });
    const rec = await CallRecording.findOne({ _id: req.params.id, isDeleted: { $ne: true } }).select('counselorName audit').lean();
    if (!rec?.audit) return res.status(404).json({ error: 'No audit on this call.' });
    if (normName(rec.counselorName) !== normName(req.user?.name)) return res.status(403).json({ error: 'Only the HR of this call can acknowledge the audit.' });
    const reply = cleanText(req.body?.reply, 800);
    await CallRecording.updateOne({ _id: rec._id }, { $set: { 'audit.acknowledgedAt': new Date(), ...(reply ? { 'audit.hrReply': reply } : {}) } });
    if (reply) {
      pushNotification({
        audience: 'hr', recipientName: rec.audit.by, type: 'call_audit_reply',
        title: `${rec.counselorName} replied to your call audit`, message: reply.slice(0, 200), createdBy: rec.counselorName
      }).catch(() => {});
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Run (or re-run) the analysis of one call now
router.post('/recordings/:id/analyse', async (req, res) => {
  try {
    if (!isStaffCaller(req)) return res.status(403).json({ error: 'Staff only' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Recording not found' });
    if (!isCallAiConfigured()) return res.status(503).json({ error: 'AI call analysis is not set up yet — add GEMINI_API_KEY on the server.' });
    const rec = await CallRecording.findById(req.params.id).select('counselorName isDeleted ai.status ai.startedAt').lean();
    if (!rec || rec.isDeleted) return res.status(404).json({ error: 'Recording not found' });
    const owner = await recordingOwnerCond(req);
    if (owner && !(await CallRecording.exists({ _id: rec._id, counselorName: owner }))) {
      return res.status(403).json({ error: 'This recording belongs to another counsellor.' });
    }
    // Only a run that started in the last 3 minutes is really still going; an older
    // "processing" mark is left over from a server restart / cut-off request — run again.
    const startedAt = rec.ai?.startedAt ? new Date(rec.ai.startedAt).getTime() : 0;
    if (rec.ai?.status === 'processing' && startedAt && Date.now() - startedAt < 3 * 60 * 1000) {
      return res.status(409).json({ error: 'This call is already being analysed — check back in a minute.', processing: true });
    }
    const ai = await analyseRecording(rec._id, { force: true });
    res.json({ success: true, ai });
  } catch (err) {
    res.status(err.busy ? 503 : 500).json({ error: err.message, busy: Boolean(err.busy) });
  }
});

// Full analysis of one call (incl. transcript, which the lists leave out)
router.get('/recordings/:id/ai', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Recording not found' });
    const q = { _id: req.params.id, isDeleted: { $ne: true } };
    const owner = await recordingOwnerCond(req);
    if (owner) q.counselorName = owner;
    const rec = await CallRecording.findOne(q).select('leadName leadPhone counselorName durationSeconds createdAt recordedAt ai').lean();
    if (!rec) return res.status(404).json({ error: 'Recording not found' });
    res.json({ ...rec, labels: { mistakes: MISTAKE_LABELS, objections: OBJECTION_LABELS, areas: SCORE_AREAS }, configured: isCallAiConfigured() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// HR-wise call quality report for a period (?from=YYYY-MM-DD&to=YYYY-MM-DD&counselor=)
router.get('/recordings/ai-report', async (req, res) => {
  try {
    if (!isStaffCaller(req)) return res.status(403).json({ error: 'Staff only' });
    const day = (s, end) => {
      const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return null;
      // IST day boundaries
      return new Date(`${m[1]}-${m[2]}-${m[3]}T${end ? '23:59:59.999' : '00:00:00.000'}+05:30`);
    };
    const to = day(req.query.to, true) || new Date();
    const from = day(req.query.from, false) || new Date(to.getTime() - 7 * 86400000);
    const match = { isDeleted: { $ne: true }, createdAt: { $gte: from, $lte: to } };
    const owner = await recordingOwnerCond(req, req.query.counselor || req.query.counselorName || '');
    if (owner) match.counselorName = owner;

    const recs = await CallRecording.find(match)
      .select('leadName leadPhone counselorName createdAt durationSeconds ai.status ai.scored ai.score ai.scores ai.mistakes ai.improve ai.wentWell ai.candidate.interest ai.candidate.objections ai.summary ai.callType')
      .sort({ createdAt: -1 }).limit(20000).lean();

    const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null);
    const count = (list) => Object.entries(list.reduce((m, k) => { m[k] = (m[k] || 0) + 1; return m; }, {}))
      .sort((a, b) => b[1] - a[1]);
    const byName = new Map();
    const totals = { calls: recs.length, analysed: 0, scored: 0, pending: 0, failed: 0, skipped: 0 };
    for (const r of recs) {
      const st = r.ai?.status || 'pending';
      if (st === 'done') totals.analysed++;
      else if (st === 'failed') totals.failed++;
      else if (st === 'skipped') totals.skipped++;
      else totals.pending++;
      const name = String(r.counselorName || 'Unknown').trim() || 'Unknown';
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(r);
    }
    const allScored = [];
    const allMistakes = [];
    const byHr = [...byName.entries()].map(([counselor, list]) => {
      const scored = list.filter((r) => r.ai?.status === 'done' && r.ai?.scored && typeof r.ai?.score === 'number');
      allScored.push(...scored);
      const mistakes = scored.flatMap((r) => r.ai.mistakes || []);
      allMistakes.push(...mistakes);
      const areas = Object.fromEntries(Object.keys(SCORE_AREAS).map((k) => [k, avg(scored.map((r) => r.ai.scores?.[k]).filter((v) => typeof v === 'number'))]));
      const sorted = [...scored].sort((a, b) => b.ai.score - a.ai.score);
      const pick = (r) => r && ({ id: r._id, leadName: r.leadName, leadPhone: r.leadPhone, score: r.ai.score, summary: r.ai.summary, createdAt: r.createdAt });
      const interest = scored.reduce((m, r) => { const k = r.ai.candidate?.interest || 'unknown'; m[k] = (m[k] || 0) + 1; return m; }, {});
      // Tips from the weakest calls first — the most useful coaching points
      const tips = [];
      [...scored].sort((a, b) => a.ai.score - b.ai.score).forEach((r) => (r.ai.improve || []).forEach((t) => { if (tips.length < 6 && !tips.includes(t)) tips.push(t); }));
      return {
        counselor,
        calls: list.length,
        analysed: list.filter((r) => r.ai?.status === 'done').length,
        scoredCalls: scored.length,
        notConnected: list.filter((r) => r.ai?.status === 'done' && !r.ai?.scored).length,
        avgScore: avg(scored.map((r) => r.ai.score)),
        areas,
        weakestArea: Object.entries(areas).filter(([, v]) => v !== null).sort((a, b) => a[1] - b[1])[0]?.[0] || '',
        topMistakes: count(mistakes).slice(0, 5).map(([code, n]) => ({ code, label: MISTAKE_LABELS[code] || code, count: n })),
        objections: count(scored.flatMap((r) => r.ai.candidate?.objections || [])).slice(0, 5).map(([code, n]) => ({ code, label: OBJECTION_LABELS[code] || code, count: n })),
        interest,
        best: pick(sorted[0]),
        worst: pick(sorted.length > 1 ? sorted[sorted.length - 1] : null),
        tips
      };
    }).sort((a, b) => (b.avgScore ?? -1) - (a.avgScore ?? -1));

    totals.scored = allScored.length;
    totals.avgScore = avg(allScored.map((r) => r.ai.score));
    res.json({
      configured: isCallAiConfigured(),
      from, to,
      totals,
      topMistakes: count(allMistakes).slice(0, 6).map(([code, n]) => ({ code, label: MISTAKE_LABELS[code] || code, count: n })),
      byHr,
      labels: { mistakes: MISTAKE_LABELS, objections: OBJECTION_LABELS, areas: SCORE_AREAS }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Permanent playback link for a call recording: streams the file from the S3
// bucket with the server's own AWS credentials, so it never expires (unlike a
// presigned URL). The <audio> tag reaches it with a short-lived ?token=.
router.get('/recordings/:id/audio', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Recording not found' });
    const rec = await CallRecording.findById(req.params.id).lean();
    if (!rec || rec.isDeleted) return res.status(404).json({ error: 'Recording not found' });
    if (isScopedHr(req) && !namesMatch(req.user?.name || '', rec.counselorName || '')) {
      return res.status(403).json({ error: 'This recording belongs to another counsellor.' });
    }
    let key = rec.storageKey || '';
    if (!key) {
      const m = String(rec.audioUrl || '').match(/(recordings\/[^?#]+)/i);
      if (m && !String(rec.audioUrl).startsWith('/recordings/')) { try { key = decodeURIComponent(m[1]); } catch (_) { key = m[1]; } }
    }
    if (key && isS3Configured()) {
      try {
        return await streamRecording(key, req, res, rec.storageUrl, rec.audioUrl);
      } catch (e) {
        if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) {
          await CallRecording.updateOne({ _id: rec._id }, { $set: { storageMissing: true, storageCheckedAt: new Date() } }).catch(() => {});
          return res.status(404).json({ error: 'Audio file missing in storage — upload the recording again.', code: 'S3_MISSING' });
        }
        throw e;
      }
    }
    if (/^https?:\/\//i.test(rec.audioUrl || '')) return res.redirect(rec.audioUrl);
    // Old recordings kept on the API server's own disk were wiped by redeploys
    if (String(rec.audioUrl || '').startsWith('/recordings/')) {
      await CallRecording.updateOne({ _id: rec._id }, { $set: { storageMissing: true, storageCheckedAt: new Date() } }).catch(() => {});
    }
    return res.status(404).json({ error: 'Audio file missing in storage — upload the recording again.', code: 'S3_MISSING' });
  } catch (err) {
    if (!res.headersSent) res.status(err?.name === 'NoSuchKey' ? 404 : 500).json({ error: err.message });
  }
});

// The file the browser says it uploaded must really be in S3 before a recording is saved
// (an interrupted upload otherwise leaves a recording with no audio). Unknown → allow.
async function recordingFileMissing(key, ...urls) {
  if (!key || !isS3Configured()) return false;
  const c = await checkRecordingObject(key, ...urls);
  return c.exists === false;
}
const S3_MISSING_MSG = 'The audio file did not reach storage (the upload was interrupted). Please upload this recording again.';

// "Upload again" for a recording whose audio file is missing: attach the new file to the
// same recording (lead, HR, date stay) and queue the AI analysis again.
router.post('/recordings/:id/reattach', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Recording not found' });
    const rec = await CallRecording.findById(req.params.id);
    if (!rec || rec.isDeleted) return res.status(404).json({ error: 'Recording not found' });
    if (isScopedHr(req) && !namesMatch(req.user?.name || '', rec.counselorName || '')) {
      return res.status(403).json({ error: 'This recording belongs to another counsellor.' });
    }
    const { storageKey, storageUrl, fileName, durationSeconds } = req.body || {};
    if (!storageKey) return res.status(400).json({ error: 'Upload the audio file first.' });
    if (await recordingFileMissing(storageKey, storageUrl)) return res.status(409).json({ error: S3_MISSING_MSG, code: 'S3_MISSING' });
    rec.storageKey = storageKey;
    rec.storageUrl = storageUrl || '';
    rec.audioUrl = storageUrl || storageKey;
    rec.storageProvider = 'amplify';
    rec.storageMissing = false;
    rec.storageCheckedAt = new Date();
    if (fileName && !rec.originalFileName) rec.originalFileName = fileName;
    if (Number(durationSeconds) > 0 && !rec.durationSeconds) rec.durationSeconds = Number(durationSeconds);
    rec.ai = undefined; // analyse the new audio
    await rec.save();
    res.json(rec);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin / HR leaders: check recordings' audio files are really in S3 and flag the missing
// ones. Runs in batches (newest first); call again with "before" until done is true.
router.post('/recordings/storage-check', async (req, res) => {
  try {
    const dept = String(req.user?.department || '').toLowerCase();
    if (isScopedHr(req) && !isHrLeaderUser(req) && !['admin', 'leadership'].includes(dept)) {
      return res.status(403).json({ error: 'Only Admin and HR leaders can run the storage check.' });
    }
    if (!isS3Configured()) return res.status(503).json({ error: 'S3 is not configured on the server.' });
    const limit = Math.min(200, Math.max(10, Number(req.body?.limit) || 100));
    const q = { isDeleted: { $ne: true } };
    if (req.body?.before) q.createdAt = { $lt: new Date(req.body.before) };
    const batch = await CallRecording.find(q).sort({ createdAt: -1 }).limit(limit)
      .select('_id storageKey storageUrl audioUrl leadName counselorName createdAt storageMissing').lean();
    let missing = 0; let unknown = 0;
    const missingItems = [];
    for (let i = 0; i < batch.length; i += 10) {
      await Promise.all(batch.slice(i, i + 10).map(async (r) => {
        let key = r.storageKey || '';
        if (!key) {
          const m = String(r.audioUrl || '').match(/(recordings\/[^?#]+)/i);
          if (m && !String(r.audioUrl).startsWith('/recordings/')) { try { key = decodeURIComponent(m[1]); } catch (_) { key = m[1]; } }
        }
        let isMissing;
        if (key) {
          const c = await checkRecordingObject(key, r.storageUrl, r.audioUrl);
          if (c.exists === null) { unknown += 1; return; }
          isMissing = !c.exists;
        } else {
          // no S3 key: only a provider-hosted https link can still play
          isMissing = !/^https?:\/\//i.test(r.audioUrl || '');
        }
        if (isMissing) { missing += 1; missingItems.push({ id: r._id, leadName: r.leadName, counselorName: r.counselorName, createdAt: r.createdAt }); }
        if (Boolean(r.storageMissing) !== isMissing) {
          await CallRecording.updateOne({ _id: r._id }, { $set: { storageMissing: isMissing, storageCheckedAt: new Date() } });
        }
      }));
    }
    const last = batch[batch.length - 1];
    res.json({ checked: batch.length, missing, unknown, missingItems, before: last ? last.createdAt : null, done: batch.length < limit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// One-time move of older recordings into S3 (Admin / Leadership): files kept on
// the API server's disk ('/recordings/...') and provider-hosted links. Runs in
// batches; call again until "remaining" is 0.
router.post('/recordings/migrate-to-s3', async (req, res) => {
  try {
    const dept = String(req.user?.department || '').toLowerCase();
    if (!['admin', 'leadership'].includes(dept) && !/admin/i.test(req.user?.role || '')) {
      return res.status(403).json({ error: 'Only Admin can run the recordings migration.' });
    }
    if (!isS3Configured()) return res.status(503).json({ error: 'S3 is not configured on the server (AWS_* keys in server/.env).' });
    const pending = { isDeleted: { $ne: true }, $or: [{ storageKey: { $in: ['', null] } }, { storageKey: { $exists: false } }], audioUrl: { $nin: ['', null] } };
    const batch = await CallRecording.find(pending).sort({ createdAt: -1 }).limit(Math.min(100, Number(req.body?.limit) || 25));
    const localDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads/recordings');
    let moved = 0; const failed = [];
    for (const rec of batch) {
      let key = '';
      const url = String(rec.audioUrl || '');
      try {
        if (url.startsWith('/recordings/')) {
          const file = path.join(localDir, path.basename(url.split('?')[0]));
          if (fs.existsSync(file)) {
            const ext = path.extname(file).slice(1).toLowerCase() || 'webm';
            const type = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', webm: 'audio/webm', m4a: 'audio/mp4' }[ext] || 'application/octet-stream';
            key = await putRecordingBuffer(fs.readFileSync(file), { prefix: `${rec.source || 'local'}_${rec._id}`, contentType: type, ext });
          }
        } else if (/amazonaws\.com/i.test(url)) {
          const m = url.match(/(recordings\/[^?#]+)/i);
          if (m) { try { key = decodeURIComponent(m[1]); } catch (_) { key = m[1]; } }
        } else if (/^https?:\/\//i.test(url)) {
          key = await copyRemoteRecordingToS3(url, `${rec.source || 'external'}_${rec._id}`);
        }
      } catch (e) { /* recorded as failed below */ }
      if (key) {
        rec.storageKey = key; rec.storageProvider = 'amplify';
        if (!/amazonaws\.com/i.test(url)) rec.audioUrl = key;
        await rec.save(); moved++;
      } else failed.push({ id: rec._id, audioUrl: url });
    }
    const remaining = await CallRecording.countDocuments(pending);
    res.json({ success: true, moved, failed: failed.length, failedItems: failed.slice(0, 20), remaining });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/recordings', async (req, res) => {
  try {
    let {
      leadId,
      studentId,
      studentMongoId,
      leadName,
      leadPhone,
      counselorName,
      counselorPhone,
      callSid,
      durationSeconds,
      outcome,
      notes,
      audioBase64,
      audioUrl: directAudioUrl,
      fileName,
      source,
      recordedAt,
      storageKey,
      storageUrl: s3StorageUrl,
      storageProvider: reqStorageProvider
    } = req.body;

    // Name and mobile are optional on a manual upload (shown as "Unknown caller" / "unknown")
    if (!String(leadName || '').trim()) req.body.leadName = 'Unknown caller';
    if (!String(leadPhone || '').trim()) req.body.leadPhone = 'unknown';
    ({ leadName, leadPhone } = req.body);

    // Recording audio lives in AWS S3 only. The client uploads the file to the
    // bucket and sends the key; inline base64 is no longer accepted, so nothing
    // is written to this server's disk (which is ephemeral on Render) or to
    // MongoDB. `directAudioUrl` is still honoured for telephony-provider
    // callbacks that hand us a hosted URL.
    if (audioBase64) {
      return res.status(400).json({
        error: 'Call recordings are stored in AWS S3 only. Inline audio data is no longer accepted — please reload the dashboard and try again.'
      });
    }

    let audioUrl = s3StorageUrl || directAudioUrl || '';
    let storageProvider = s3StorageUrl || storageKey ? 'amplify' : 'external';
    // A hosted provider link: keep our own permanent S3 copy instead of a link that expires
    let copiedKey = '';
    if (!storageKey && !s3StorageUrl && /^https?:\/\//i.test(directAudioUrl || '') && !/amazonaws\.com/i.test(directAudioUrl)) {
      copiedKey = await copyRemoteRecordingToS3(directAudioUrl, `${source || 'external'}_${callSid || Date.now()}`);
      if (copiedKey) { audioUrl = copiedKey; storageProvider = 'amplify'; }
    }

    if (!audioUrl) {
      return res.status(400).json({ error: 'No S3 storage key or audioUrl provided' });
    }

    // Bridged Knowlarity calls: the notify webhook may already have stored this call
    if (callSid && directAudioUrl && !audioBase64) {
      const merged = await upsertBridgeRecording({
        callSid, leadId, leadName, leadPhone,
        counselorName: counselorName || req.user?.name || '',
        counselorPhone, durationSeconds, audioUrl, outcome, notes
      });
      if (merged) return res.status(201).json(merged);
    }

    let resolvedStudentId = studentId || '';
    let resolvedStudentMongoId = studentMongoId && mongoose.isValidObjectId(studentMongoId) ? studentMongoId : undefined;
    let resolvedLeadId = leadId && mongoose.isValidObjectId(leadId) ? leadId : undefined;

    // Resolve Student if studentId or studentMongoId passed
    if (!resolvedStudentMongoId && resolvedStudentId) {
      const st = await Student.findOne({
        $or: [
          { studentId: resolvedStudentId },
          ...(mongoose.isValidObjectId(resolvedStudentId) ? [{ _id: resolvedStudentId }] : [])
        ]
      });
      if (st) {
        resolvedStudentMongoId = st._id;
        resolvedStudentId = st.studentId || st._id.toString();
      }
    } else if (resolvedStudentMongoId) {
      const st = await Student.findById(resolvedStudentMongoId);
      if (st && !resolvedStudentId) {
        resolvedStudentId = st.studentId || st._id.toString();
      }
    }

    // Attempt to match a StudentLead by phone if no leadId provided
    if (!resolvedLeadId && leadPhone) {
      const phoneDigits = leadPhone.replace(/\D/g, '').slice(-10);
      if (phoneDigits) {
        const rx = new RegExp(phoneDigits + '$');
        const matchedLead = await StudentLead.findOne({
          $or: [{ phone: rx }, { whatsappNumber: rx }, { alternatePhone: rx }]
        }).sort({ updatedAt: -1 });
        if (matchedLead) resolvedLeadId = matchedLead._id;
      }
    }

    let resolvedKey = storageKey || copiedKey || '';
    if (!resolvedKey && audioUrl) {
      const match = String(audioUrl).match(/(?:amazonaws\.com(?::\d+)?\/[^\/]+\/|(?:amazonaws\.com(?::\d+)?\/))?(recordings\/[^\?#]+)/i);
      if (match && match[1]) {
        try { resolvedKey = decodeURIComponent(match[1]); } catch (_) { resolvedKey = match[1]; }
      }
    }

    // Uploaded by the browser: make sure the file is really in S3 before saving
    if (storageKey && !copiedKey && await recordingFileMissing(resolvedKey, s3StorageUrl, audioUrl)) {
      return res.status(409).json({ error: S3_MISSING_MSG, code: 'S3_MISSING' });
    }

    const recording = new CallRecording({
      leadId: resolvedLeadId,
      studentId: resolvedStudentId,
      studentMongoId: resolvedStudentMongoId,
      leadName,
      leadPhone,
      counselorName: counselorName || req.user?.name || '',
      counselorPhone: counselorPhone || '',
      callSid: callSid || '',
      storageKey: resolvedKey,
      storageProvider: reqStorageProvider || storageProvider,
      durationSeconds: Number(durationSeconds) || 0,
      outcome: outcome || 'Follow-up Needed',
      notes: notes || '',
      audioUrl,
      source: source || (directAudioUrl ? 'knowlarity' : (audioBase64 && fileName ? 'uploaded' : 'browser_mic')),
      originalFileName: fileName || '',
      recordedAt: recordedAt ? new Date(recordedAt) : new Date()
    });

    await recording.save();

    // If leadId is valid, increment lead's call count and lastCallTime
    if (resolvedLeadId) {
      await StudentLead.findByIdAndUpdate(resolvedLeadId, {
        $inc: { callCount: 1 },
        lastCallTime: recordedAt ? new Date(recordedAt) : new Date()
      });
    }

    res.status(201).json(recording);
  } catch (err) {
    console.error('Error saving call recording:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── Phone recording sync ─────────────────────────────────────────────
// Counsellors call from their own phone/SIM (no cloud telephony, no KYC) and
// upload the phone's call-recording files here. We read the number + time from
// the file name, match the lead, and store it like any other call recording.
const AUDIO_EXTS_SYNC = ['m4a', 'mp3', 'amr', 'aac', 'wav', 'ogg', 'opus', '3gp', 'webm', 'mp4', 'flac'];

const parsePhoneRecordingName = (fileName = '') => {
  let base = String(fileName).replace(/\.[^.]+$/, '');
  let recordedAt = null;
  const datePatterns = [
    // 2026-10-13 14-30-20 / 2026_10_13_14_30_20 / 20261013_143020 / 20261013143020
    { rx: /(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[\s_T-]*(\d{2})[-_.:]?(\d{2})[-_.:]?(\d{2})/, y4: true },
    // 261013_143020 (Samsung: YYMMDD_HHMMSS)
    { rx: /(?<!\d)(\d{2})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(?!\d)/, y4: false }
  ];
  for (const { rx, y4 } of datePatterns) {
    const m = base.match(rx);
    if (m) {
      const year = y4 ? Number(m[1]) : 2000 + Number(m[1]);
      // Phone file names are in India time (IST, UTC+5:30); the server may run in UTC
      const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) - 330 * 60000);
      if (!Number.isNaN(d.getTime()) && Number(m[2]) <= 12 && Number(m[3]) <= 31) {
        recordedAt = d;
        base = base.replace(m[0], ' ');
        break;
      }
    }
  }
  // Phone number: longest run of digits (allowing +, spaces, dashes, brackets)
  let phone = '';
  const runs = base.match(/\+?\(?\d[\d\s()-]{7,18}\d/g) || [];
  const candidates = runs.flatMap((r) => [r, ...r.split(/[-_]/)]);
  for (const r of candidates) {
    const digits = r.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 13) { phone = digits.slice(-10); break; }
  }
  // Contact name (when the phone saved the contact's name instead of a number)
  const name = base
    .replace(/call\s*recording|call\s*with|recording|record|call|voice|audio/gi, ' ')
    .replace(/\+?\(?\d[\d\s()-]*\d/g, ' ')
    .replace(/[_()[\]{}@#-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { phone, name, recordedAt };
};

const digitsLooseRx = (digits) => new RegExp(digits.split('').join('\\D*') + '$');

router.post('/recordings/phone-sync', async (req, res) => {
  try {
    const {
      fileName, audioBase64, durationSeconds, lastModified, leadId: forcedLeadId,
      storageKey, storageUrl: s3StorageUrl
    } = req.body || {};
    if (audioBase64) {
      return res.status(400).json({
        error: 'Phone recordings are stored in AWS S3 only. Inline audio data is no longer accepted — please reload the dashboard and try again.'
      });
    }
    if (!fileName || !s3StorageUrl) return res.status(400).json({ error: 'fileName and an S3 storage key are required' });

    const counselorName = req.user?.name || '';
    const ext = path.extname(String(fileName)).slice(1).toLowerCase();
    if (!AUDIO_EXTS_SYNC.includes(ext)) return res.status(400).json({ error: `Not an audio file (.${ext || '?'})` });

    // The file must really be in S3 before anything is saved
    if (await recordingFileMissing(storageKey || (String(s3StorageUrl).match(/(recordings\/[^?#]+)/i) || [])[1] || '', s3StorageUrl)) {
      return res.status(409).json({ error: S3_MISSING_MSG, code: 'S3_MISSING' });
    }

    // Skip files this counsellor already synced
    const dup = await CallRecording.findOne({ originalFileName: fileName, counselorName, isDeleted: { $ne: true } });
    if (dup) {
      // Same file synced again: point the record at this fresh upload, so a recording
      // whose earlier upload never reached S3 ("NoSuchKey" on download) is repaired.
      if (storageKey && (storageKey !== dup.storageKey || dup.storageMissing)) {
        dup.storageKey = storageKey;
        dup.storageUrl = s3StorageUrl;
        dup.audioUrl = s3StorageUrl;
        if (dup.storageMissing) { dup.storageMissing = false; dup.ai = undefined; }
        dup.storageCheckedAt = new Date();
        await dup.save();
      }
      return res.json({ status: 'duplicate', recording: dup });
    }

    const parsed = parsePhoneRecordingName(fileName);
    const recordedAt = parsed.recordedAt || (lastModified ? new Date(Number(lastModified)) : null);

    // Match the lead: chosen lead → phone number → exact contact name
    let lead = null;
    if (forcedLeadId && mongoose.isValidObjectId(forcedLeadId)) lead = await StudentLead.findById(forcedLeadId);
    if (!lead && parsed.phone) {
      const rx = digitsLooseRx(parsed.phone);
      lead = await StudentLead.findOne({ $or: [{ phone: rx }, { whatsappNumber: rx }, { alternatePhone: rx }] }).sort({ updatedAt: -1 });
    }
    if (!lead && parsed.name && parsed.name.length >= 3) {
      lead = await StudentLead.findOne({ fullName: exactNameRx(parsed.name) }).sort({ updatedAt: -1 });
    }

    // Uploaded to S3 by the client — nothing is written to this server's disk.
    const audioUrl = s3StorageUrl;
    let resolvedKey = storageKey || '';
    if (!resolvedKey && audioUrl) {
      const match = String(audioUrl).match(/(?:amazonaws\.com(?::\d+)?\/[^\/]+\/|(?:amazonaws\.com(?::\d+)?\/))?(recordings\/[^\?#]+)/i);
      if (match && match[1]) {
        try { resolvedKey = decodeURIComponent(match[1]); } catch (_) { resolvedKey = match[1]; }
      }
    }

    const recording = await CallRecording.create({
      leadId: lead?._id,
      leadName: lead?.fullName || parsed.name || 'Unknown caller',
      leadPhone: lead?.phone || parsed.phone || 'unknown',
      counselorName,
      counselorPhone: req.user?.phone || '',
      durationSeconds: Number(durationSeconds) || 0,
      outcome: 'Phone Call',
      notes: '',
      audioUrl,
      storageKey: resolvedKey,
      storageUrl: s3StorageUrl || '',
      storageProvider: 'amplify',
      source: 'phone_sync',
      originalFileName: fileName,
      recordedAt: recordedAt || undefined
    });

    if (lead) {
      await StudentLead.findByIdAndUpdate(lead._id, {
        $inc: { callCount: 1 },
        lastCallTime: recordedAt || new Date()
      });
    }

    res.status(201).json({
      status: lead ? 'matched' : 'unmatched',
      parsed: { phone: parsed.phone, name: parsed.name, recordedAt },
      lead: lead ? { _id: lead._id, fullName: lead.fullName, phone: lead.phone } : null,
      recording
    });
  } catch (err) {
    console.error('Phone recording sync error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/recordings/:id', async (req, res) => {
  try {
    const recording = await CallRecording.findById(req.params.id);
    if (!recording) return res.status(404).json({ error: 'Recording not found' });
    if (recording.audioUrl && recording.audioUrl.startsWith('/recordings/')) {
      const filename = path.basename(recording.audioUrl);
      const filePath = path.join(process.cwd(), 'uploads/recordings', filename);
      if (fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch (_) {}
      }
    }
    // Mark as deleted so it is excluded from all queries AND never resurrected by Edesy sync
    recording.isDeleted = true;
    recording.audioUrl = '';
    await recording.save();

    res.json({ success: true, message: 'Recording deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// DAILY END-OF-DAY CLOSURES API
// ==========================================
router.get('/closures/today', async (req, res) => {
  try {
    const counselorName = isScopedHr(req) ? req.user?.name : req.query.counselor;
    const date = req.query.date || todayStr();
    if (!counselorName) {
      return res.status(400).json({ error: 'counselor query param is required' });
    }
    const closure = await DailyClosure.findOne({
      counselorName: exactNameRx(counselorName),
      date
    }).lean();
    res.json(closure || null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/closures', async (req, res) => {
  try {
    const { 
      date, callsMade, connected, demosBooked, admissions, feesCollected, pendingFus, 
      notes, summary, branch, systemMetrics, workStartTime, workEndTime, workingMinutes, 
      workingHoursText, workSessionStatus 
    } = req.body;
    // A counsellor can only close their own day
    const counselorName = isScopedHr(req) ? String(req.user?.name || "") : String(req.body.counselorName || req.user?.name || "");
    if (!counselorName || !date) {
      return res.status(400).json({ error: 'counselorName and date are required' });
    }
    const closure = await DailyClosure.findOneAndUpdate(
      {
        counselorName: exactNameRx(counselorName),
        date
      },
      {
        $set: {
          counselorName: counselorName.trim(),
          date,
          summary: summary || notes || '',
          notes: notes || summary || '',
          workStartTime: workStartTime || '',
          workEndTime: workEndTime || '',
          workingMinutes: Number(workingMinutes) || 0,
          workingHoursText: workingHoursText || '',
          workSessionStatus: workSessionStatus || 'In Progress',
          callsMade: Number(callsMade) || 0,
          connected: Number(connected) || 0,
          demosBooked: Number(demosBooked) || 0,
          admissions: Number(admissions) || 0,
          feesCollected: Number(feesCollected) || 0,
          pendingFus: Number(pendingFus) || 0,
          branch: branch || req.user?.branch || '',
          department: req.user?.department || 'hr',
          status: 'submitted',
          submittedAt: new Date(),
          counselorEmail: req.body.counselorEmail || req.user?.email || '',
          // What the system counted, so any hand-corrected number is visible to managers
          systemMetrics: systemMetrics || null,
          editedFields: systemMetrics
            ? ['callsMade', 'connected', 'demosBooked', 'admissions', 'feesCollected', 'pendingFus']
                .filter((k) => Number(systemMetrics[k] ?? 0) !== Number(req.body[k] ?? 0))
            : [],
          submittedBy: req.user?.name || ''
        }
      },
      { new: true, upsert: true }
    );
    res.status(200).json(closure);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Head of HR marks an EOD closure as reviewed (visible to every manager)
router.patch('/closures/:id/review', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Closure not found' });
    const updated = await DailyClosure.findByIdAndUpdate(
      req.params.id,
      { reviewedBy: req.user?.name || '', reviewedAt: new Date() },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Closure not found' });
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/closures', async (req, res) => {
  try {
    const query = {};
    if (req.query.date) query.date = req.query.date;
    const counselor = isScopedHr(req) ? req.user?.name : req.query.counselor;
    const closureBranch = !isScopedHr(req) ? requestBranchScope(req) : '';
    if (closureBranch) {
      // Branch Head: EOD reports of their own branch's HR staff only
      const staff = await branchHrNames(closureBranch);
      const names = staff.length ? pickTeamNames(staff, counselor) : [NO_MATCH_NAME];
      query.counselorName = { $in: names.map((n) => exactNameRx(n)) };
    } else if (counselor) query.counselorName = exactNameRx(counselor);
    const closures = await DailyClosure.find(query).sort({ date: -1, createdAt: -1 }).lean();
    res.json(closures);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// HR TARGETS ASSIGNMENT API (Assigned by Head of HR to HR staff)
router.get('/hr/targets', async (req, res) => {
  try {
    const { period, assignedTo } = req.query;
    const query = {};
    if (period) query.period = period;
    if (assignedTo) query.assignedTo = assignedTo;
    if (isScopedBranchManager(req)) {
      // Branch Head: targets for "All HR" and for their own branch's HR staff
      const staff = await branchHrNames(getBranchManagerBranch(req));
      const allowed = [/^all\s*hr$/i, ...staff.map((n) => exactNameRx(n))];
      query.$and = [{ assignedTo: { $in: allowed } }];
    }
    const targets = await HrTarget.find(query).sort({ createdAt: -1 }).lean();
    res.json(targets);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Who may assign HR targets / monthly tasks: Branch Head (own branch only),
// HR Department Head / HR heads, Admin & Leadership. Counsellors and Team Leads cannot.
const canAssignHrTargets = (req) => {
  const role = String(req.user?.role || '');
  const dept = String(req.user?.department || '').toLowerCase();
  if (['admin', 'leadership'].includes(dept) || /admin/i.test(role)) return true;
  if (isScopedBranchManager(req)) return true;
  return /\bhead\b|\bhod\b|director|founder/i.test(role);
};
const TARGET_METRICS = {
  admissions: 'Admissions',
  fees: 'Fees Collected',
  demos: 'Demos Booked',
  calls: 'Calls Made',
  leads: 'Leads Added',
  daily: 'Daily Target (any one option)',
  custom: 'Custom Task'
};
// ---- Daily target with options (metric "daily") ----
// The head sets per-day options, e.g. 60 calls OR 5 admissions OR 40 calls + 2
// admissions. Each working day: any option fully met = 100%; otherwise the best
// option's score (an option's score = average of its parts, each capped at 100%).
// The month's achievement = average of its working days (Mon–Sat, excluding the
// HR's approved full-day leave), so a fully met month shows exactly 100%.
const cleanDailyOptions = (raw) => (Array.isArray(raw) ? raw : [])
  .map((o) => ({ calls: Math.max(0, Math.round(Number(o?.calls) || 0)), admissions: Math.max(0, Math.round(Number(o?.admissions) || 0)) }))
  .filter((o) => o.calls > 0 || o.admissions > 0)
  .slice(0, 6);
const describeDailyOptions = (options = []) => options
  .map((o) => [o.calls ? `${o.calls} calls` : '', o.admissions ? `${o.admissions} admission${o.admissions === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + '))
  .filter(Boolean).join(' OR ');
const dailyDayPct = (options = [], calls = 0, admissions = 0) => {
  let best = 0;
  for (const o of options) {
    const parts = [];
    if (o.calls > 0) parts.push(Math.min(1, calls / o.calls));
    if (o.admissions > 0) parts.push(Math.min(1, admissions / o.admissions));
    if (!parts.length) continue;
    const pct = (parts.reduce((a, b) => a + b, 0) / parts.length) * 100;
    if (pct > best) best = pct;
    if (best >= 100) return 100;
  }
  return best;
};
// Working days of a month (Mon–Sat) up to and including `uptoDay` ("YYYY-MM-DD"), minus `skip` days
const workingDaysOf = (month, uptoDay = '', skip = new Set()) => {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= days; d += 1) {
    const key = `${month}-${String(d).padStart(2, '0')}`;
    if (uptoDay && key > uptoDay) break;
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0) continue; // Sunday
    if (skip.has(key)) continue;
    out.push(key);
  }
  return out;
};
// Approved full-day leave days per person name in [fromDay, toDay]
async function approvedLeaveDays(fromDay, toDay) {
  const list = await LeaveRequest.find({ status: 'approved', from: { $lte: toDay }, to: { $gte: fromDay } }).select('employeeName from to halfDay').lean().catch(() => []);
  return list.filter((l) => !l.halfDay).map((l) => {
    const set = new Set();
    const d = new Date(`${l.from}T00:00:00Z`);
    const end = new Date(`${l.to}T00:00:00Z`);
    for (let i = 0; d <= end && i < 400; i += 1) { set.add(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
    return { name: l.employeeName, days: set };
  });
}
// Score one HR's month against a daily task: per-day counts come as Maps day → n
const scoreDailyMonth = ({ options, month, uptoDay, leave = new Set(), callsByDay, admByDay }) => {
  const days = workingDaysOf(month, uptoDay, leave);
  const perDay = days.map((day) => {
    const pct = dailyDayPct(options, callsByDay.get(day) || 0, admByDay.get(day) || 0);
    return { day, pct };
  });
  const pct = perDay.length ? Math.round(perDay.reduce((a, d) => a + d.pct, 0) / perDay.length) : null;
  return { perDay, pct, daysCounted: perDay.length, daysMet: perDay.filter((d) => d.pct >= 100).length };
};
const monthKeyIst = (d = new Date()) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 7);
const dayKeyIst = (v) => {
  if (!v) return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
};
// Week of the month: 1–7 → W1, 8–14 → W2, 15–21 → W3, 22–28 → W4, 29–31 → W5
const weekOfMonth = (dayKey) => Math.min(5, Math.floor((Number(dayKey.slice(8, 10)) - 1) / 7) + 1);
const monthWeeks = (month) => {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const weeks = [];
  for (let w = 1; w <= 5; w += 1) {
    const from = (w - 1) * 7 + 1;
    if (from > days) break;
    const to = w === 5 ? days : Math.min(days, w * 7);
    weeks.push({ week: w, from: `${month}-${String(from).padStart(2, '0')}`, to: `${month}-${String(to).padStart(2, '0')}`, days: to - from + 1 });
  }
  return { days, weeks };
};

router.post('/hr/targets', async (req, res) => {
  try {
    if (!canAssignHrTargets(req)) return res.status(403).json({ error: 'Only the Branch Head or HR Department Head can assign targets.' });
    const { title, target, achieved, unit, period, assignedTo, assignedBy, month, metric, notes } = req.body;
    const metricKey = TARGET_METRICS[metric] ? metric : (month ? 'custom' : '');
    let branch = String(req.body.branch || '').trim();
    const who = String(assignedTo || 'All HR').trim() || 'All HR';
    if (isScopedBranchManager(req)) {
      // Branch Head: only "All HR" of their own branch, or one of their branch's HRs
      branch = getBranchManagerBranch(req);
      if (!/^all\s*hr$/i.test(who)) {
        const staff = await branchHrNames(branch);
        if (!staff.some((n) => normName(n) === normName(who))) {
          return res.status(403).json({ error: `${who} is not an HR of your branch.` });
        }
      }
    }
    const options = metricKey === 'daily' ? cleanDailyOptions(req.body.options) : [];
    if (metricKey === 'daily' && !options.length) return res.status(400).json({ error: 'Add at least one option (calls and / or admissions per day).' });
    const newTarget = await HrTarget.create({
      title: metricKey === 'daily' ? (String(title || '').trim() || 'Daily target') : (title || (metricKey ? TARGET_METRICS[metricKey] : 'New Target')),
      target: metricKey === 'daily' ? 100 : (Number(target) || 0),
      achieved: Number(achieved) || 0,
      unit: metricKey === 'daily' ? '%' : (unit || (metricKey === 'fees' ? '₹' : 'Count')),
      options,
      period: month ? 'month' : (period || 'today'),
      assignedTo: who,
      assignedBy: assignedBy || req.user?.name || '',
      month: month && /^\d{4}-\d{2}$/.test(month) ? month : '',
      metric: metricKey || 'custom',
      branch: branchShort(branch),
      notes: String(notes || '')
    });
    res.status(201).json(newTarget);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

const targetInBranchScope = async (req, t) => {
  if (!isScopedBranchManager(req)) return true;
  const mine = getBranchManagerBranch(req);
  if (/^all\s*hr$/i.test(t.assignedTo || '')) return !t.branch || bClean(t.branch) === bClean(mine);
  const staff = await branchHrNames(mine);
  return staff.some((n) => normName(n) === normName(t.assignedTo));
};

router.put('/hr/targets/:id', async (req, res) => {
  try {
    if (!canAssignHrTargets(req)) return res.status(403).json({ error: 'Only the Branch Head or HR Department Head can change targets.' });
    const existing = await HrTarget.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Target not found' });
    if (!(await targetInBranchScope(req, existing))) return res.status(403).json({ error: 'This target belongs to another branch.' });
    const update = { ...req.body };
    delete update._id; delete update.entries; delete update.assignedBy;
    if (isScopedBranchManager(req)) { delete update.branch; delete update.assignedTo; }
    if (update.target !== undefined) update.target = Number(update.target) || 0;
    if (existing.metric === 'daily') {
      update.target = 100;
      if (update.options !== undefined) {
        update.options = cleanDailyOptions(update.options);
        if (!update.options.length) return res.status(400).json({ error: 'Add at least one option (calls and / or admissions per day).' });
      }
    } else delete update.options;
    const updated = await HrTarget.findByIdAndUpdate(req.params.id, update, { new: true });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/hr/targets/:id', async (req, res) => {
  try {
    if (!canAssignHrTargets(req)) return res.status(403).json({ error: 'Only the Branch Head or HR Department Head can delete targets.' });
    const existing = await HrTarget.findById(req.params.id);
    if (!existing) return res.json({ success: true });
    if (!(await targetInBranchScope(req, existing))) return res.status(403).json({ error: 'This target belongs to another branch.' });
    await HrTarget.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// HR logs progress on a "custom" monthly task (e.g. "Visit 3 colleges").
router.post('/hr/targets/:id/log', async (req, res) => {
  try {
    const t = await HrTarget.findById(req.params.id);
    if (!t) return res.status(404).json({ error: 'Task not found' });
    if (t.metric !== 'custom') return res.status(400).json({ error: 'This task is counted automatically from your work.' });
    const me = String(req.user?.name || '').trim();
    const isForMe = /^all\s*hr$/i.test(t.assignedTo || '') || normName(t.assignedTo) === normName(me);
    const hr = canAssignHrTargets(req) && req.body?.hr ? String(req.body.hr) : me;
    if (!isForMe && !canAssignHrTargets(req)) return res.status(403).json({ error: 'This task is not assigned to you.' });
    const date = dayKeyIst(req.body?.date) || dayKeyIst(new Date());
    if (t.month && date.slice(0, 7) !== t.month) return res.status(400).json({ error: `Date must be in ${t.month}.` });
    const count = Number(req.body?.count);
    if (!Number.isFinite(count) || count === 0) return res.status(400).json({ error: 'Enter how many you completed.' });
    t.entries.push({ hr, date, count, at: new Date() });
    await t.save();
    res.json(t);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Monthly task progress: one row per (task × HR) with completed counts for each
// week of the month and the whole month, computed live from the HR's records.
//   ?month=YYYY-MM (default: this month IST)   ?branch=  (Admin / HR Head filter)
router.get('/hr/targets/progress', async (req, res) => {
  try {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : monthKeyIst();
    const { days, weeks } = monthWeeks(month);
    const [yy, mm] = month.split('-').map(Number);
    const startUtc = new Date(Date.UTC(yy, mm - 1, 1) - 330 * 60000);
    const endUtc = new Date(Date.UTC(yy, mm, 1) - 330 * 60000);

    // Whose rows this viewer may see
    const isBM = isScopedBranchManager(req);
    const scopeBranch = isBM ? getBranchManagerBranch(req) : branchShort(String(req.query.branch || '').replace(/^all$/i, ''));
    const selfOnly = isScopedHr(req);
    const teamNames = !selfOnly && req.hrTeamNames ? req.hrTeamNames : null;

    // Every HR in scope (for expanding "All HR" tasks)
    let hrPool;
    if (scopeBranch) {
      hrPool = (await branchHrNames(scopeBranch)).map((name) => ({ name, branch: scopeBranch }));
    } else {
      const [users, team] = await Promise.all([
        User.find({ $and: [HR_STAFF, ACTIVE_USER] }).select('name role branch').lean(),
        TeamMember.find(deptCodeQuery('DEP-HR-001')).select('name role branchName').lean()
      ]);
      const notHead = (r) => !isDeptHeadRole(r) && !/\bhead\b|\bhod\b|manager|business\s*lead/i.test(r || '');
      const seen = new Map();
      users.filter((u) => u.name && notHead(u.role)).forEach((u) => seen.set(normName(u.name), { name: String(u.name).trim(), branch: branchShort(u.branch || '') }));
      team.filter((m) => m.name && notHead(m.role)).forEach((m) => {
        const k = normName(m.name);
        if (!seen.has(k)) seen.set(k, { name: String(m.name).trim(), branch: branchShort(m.branchName || '') });
        else if (!seen.get(k).branch && m.branchName) seen.get(k).branch = branchShort(m.branchName);
      });
      hrPool = [...seen.values()];
    }
    const poolByKey = new Map(hrPool.map((h) => [normName(h.name), h]));

    const tq = { $or: [{ month }] };
    if (month === monthKeyIst()) tq.$or.push({ month: { $in: ['', null] }, period: 'month' }); // older monthly targets
    const tasks = await HrTarget.find(tq).sort({ createdAt: 1 }).lean();

    const rowsSeed = [];
    for (const t of tasks) {
      const isAll = /^all\s*hr$/i.test(String(t.assignedTo || '').trim());
      let people;
      if (isAll) {
        if (t.branch) {
          // "All HR" of one branch
          if (scopeBranch && bClean(t.branch) !== bClean(scopeBranch)) continue;
          people = scopeBranch ? hrPool : (await branchHrNames(t.branch)).map((name) => ({ name, branch: t.branch }));
        } else {
          people = hrPool; // "All HR" across the organisation (HR Department Head)
        }
      } else {
        const known = poolByKey.get(normName(t.assignedTo));
        if (scopeBranch && !known) continue; // not an HR of this branch
        people = [known || { name: String(t.assignedTo).trim(), branch: t.branch || '' }];
      }
      for (const p of people) {
        if (selfOnly && !namesMatch(req.user?.name || '', p.name)) continue;
        if (teamNames && !teamNames.some((n) => normName(n) === normName(p.name))) continue;
        rowsSeed.push({ t, hr: p.name, hrBranch: p.branch || '' });
      }
    }

    const hrNames = Array.from(new Set(rowsSeed.map((r) => r.hr)));
    const metricsNeeded = new Set(rowsSeed.map((r) => r.t.metric || 'custom'));
    const empty = () => ({ total: 0, weeks: weeks.map(() => 0), days: new Map() });
    const needDaily = metricsNeeded.has('daily');
    const tally = new Map(); // `${metric}::${hrKey}` → { total, weeks[] }
    const add = (metric, hr, dayKey, amount = 1) => {
      if (!dayKey || dayKey.slice(0, 7) !== month) return;
      const k = `${metric}::${normName(hr)}`;
      if (!tally.has(k)) tally.set(k, empty());
      const bucket = tally.get(k);
      bucket.total += amount;
      bucket.weeks[weekOfMonth(dayKey) - 1] += amount;
      bucket.days.set(dayKey, (bucket.days.get(dayKey) || 0) + amount);
    };
    const ownerOf = (candidates, recBranch, hrBranchOf) => hrNames.find((hr) => candidates.some((c) => c && namesMatch(hr, c, hrBranchOf(hr), recBranch)));
    const hrBranchOf = (hr) => poolByKey.get(normName(hr))?.branch || '';

    if (hrNames.length) {
      const jobs = [];
      if (metricsNeeded.has('admissions') || metricsNeeded.has('fees') || needDaily) {
        jobs.push(Student.find({ $or: [{ registeredAt: { $gte: startUtc } }, { createdAt: { $gte: startUtc } }, { admissionDate: { $gte: startUtc } }, { 'receipts.0': { $exists: true } }] })
          .select('hrName counselor counselorName branch leadBranch location registeredAt admissionDate createdAt receipts paidAmount').lean()
          .then((list) => list.forEach((s) => {
            const recBranch = s.branch || s.leadBranch || s.location || '';
            const owner = ownerOf([s.hrName, s.counselor, s.counselorName], recBranch, hrBranchOf);
            if (!owner) return;
            if (metricsNeeded.has('admissions') || needDaily) add('admissions', owner, dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt));
            if (metricsNeeded.has('fees')) {
              const receipts = Array.isArray(s.receipts) ? s.receipts : [];
              if (receipts.length) receipts.forEach((r) => add('fees', owner, dayKeyIst(r.date || r.at), Number(r.amount) || 0));
              else add('fees', owner, dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt), Number(s.paidAmount) || 0);
            }
          })));
      }
      if (metricsNeeded.has('demos')) {
        jobs.push(Demo.find({ createdAt: { $gte: startUtc, $lt: endUtc } })
          .select('bookedBy counselor counselorName hrName allocatedTo branch location createdAt').lean()
          .then((list) => list.forEach((d) => {
            const owner = ownerOf([d.bookedBy, d.counselor, d.counselorName, d.hrName, d.allocatedTo], d.branch || d.location || '', hrBranchOf);
            if (owner) add('demos', owner, dayKeyIst(d.createdAt));
          })));
      }
      if (metricsNeeded.has('calls') || needDaily) {
        jobs.push(CallLog.find({ date: { $gte: `${month}-01`, $lte: `${month}-31` } }).select('counselorName date').lean()
          .then((list) => list.forEach((c) => {
            const owner = ownerOf([c.counselorName], '', hrBranchOf);
            if (owner) add('calls', owner, c.date);
          })));
      }
      if (metricsNeeded.has('leads')) {
        jobs.push(StudentLead.find({ createdAt: { $gte: startUtc, $lt: endUtc } })
          .select('counselorAssigned allocatedTo branch createdAt').lean()
          .then((list) => list.forEach((l) => {
            const owner = ownerOf([l.counselorAssigned, l.allocatedTo], l.branch || '', hrBranchOf);
            if (owner) add('leads', owner, dayKeyIst(l.createdAt));
          })));
      }
      await Promise.all(jobs);
    }
    // Daily tasks: count working days up to today (this month), none for a future month
    const todayIst = dayKeyIst(new Date());
    const uptoDay = month < todayIst.slice(0, 7) ? '' : month === todayIst.slice(0, 7) ? todayIst : `${month}-00`;
    const leaves = needDaily ? await approvedLeaveDays(`${month}-01`, `${month}-31`) : [];
    const leaveOf = (hr) => {
      const set = new Set();
      leaves.forEach((l) => { if (namesMatch(hr, l.name)) l.days.forEach((d) => set.add(d)); });
      return set;
    };

    const rows = rowsSeed.map(({ t, hr, hrBranch }) => {
      const metric = t.metric || 'custom';
      if (metric === 'daily') {
        const options = cleanDailyOptions(t.options);
        const sc = scoreDailyMonth({
          options, month, uptoDay, leave: leaveOf(hr),
          callsByDay: (tally.get(`calls::${normName(hr)}`) || empty()).days,
          admByDay: (tally.get(`admissions::${normName(hr)}`) || empty()).days
        });
        const weekPct = weeks.map((w) => {
          const ds = sc.perDay.filter((d) => d.day >= w.from && d.day <= w.to);
          return ds.length ? Math.round(ds.reduce((a, d) => a + d.pct, 0) / ds.length) : 0;
        });
        return {
          taskId: String(t._id), title: t.title, metric, metricLabel: TARGET_METRICS.daily,
          unit: '%', notes: t.notes || '', assignedTo: t.assignedTo, assignedBy: t.assignedBy || '',
          taskBranch: t.branch || '', hr, hrBranch,
          options, optionsText: describeDailyOptions(options),
          target: 100, weeklyTargets: weeks.map(() => 100), weeks: weekPct,
          monthDone: sc.pct ?? 0, percent: sc.pct ?? 0,
          daysMet: sc.daysMet, daysCounted: sc.daysCounted
        };
      }
      let got;
      if (metric === 'custom') {
        got = empty();
        (t.entries || []).filter((e) => normName(e.hr) === normName(hr) && String(e.date || '').slice(0, 7) === month)
          .forEach((e) => { const n = Number(e.count) || 0; got.total += n; got.weeks[weekOfMonth(e.date) - 1] += n; });
      } else {
        got = tally.get(`${metric}::${normName(hr)}`) || empty();
      }
      const target = Number(t.target) || 0;
      return {
        taskId: String(t._id),
        title: t.title,
        metric,
        metricLabel: TARGET_METRICS[metric] || 'Task',
        unit: t.unit || (metric === 'fees' ? '₹' : 'Count'),
        notes: t.notes || '',
        assignedTo: t.assignedTo,
        assignedBy: t.assignedBy || '',
        taskBranch: t.branch || '',
        hr,
        hrBranch,
        target,
        // Even weekly share of the monthly target (by the days in each week)
        weeklyTargets: weeks.map((w) => (target ? Math.ceil((target * w.days) / days) : 0)),
        weeks: got.weeks,
        monthDone: got.total,
        percent: target ? Math.round((got.total / target) * 100) : 0
      };
    });

    // HRs this viewer can assign to (for the "Assign to" list) and the branches among them
    const hrs = (selfOnly ? [] : hrPool)
      .filter((h) => !teamNames || teamNames.some((n) => normName(n) === normName(h.name)))
      .sort((a, b) => a.name.localeCompare(b.name));
    const branches = Array.from(new Set(hrs.map((h) => h.branch).filter(Boolean))).sort();
    res.json({ month, weeks, rows, hrs, branches, metrics: TARGET_METRICS, canAssign: canAssignHrTargets(req), branch: scopeBranch || '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Portal Statistics Overview (Live Calculated from DB)
// ==========================================
// ORGANISATION DATA — branches, departments & staff roster.
// Master records hold identity only; every count is computed live from the
// Student, StudentLead, User and TeamMember collections.
// ==========================================
const monthStartIST = () => {
  const now = new Date(Date.now() + 330 * 60000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 330 * 60000);
};
const LEAD_FUNNEL = ['new', 'contacted', 'demo_booked', 'demo_attended', 'fee_followup', 'admitted'];
const funnelIdx = (stage) => LEAD_FUNNEL.indexOf(stage);
const isStaffUser = (u) => u && !/inactive|disabled|suspended|relieved/i.test(u.status || '') && dashboardOf(u) !== 'student';
const dashboardOf = (u) => mapRoleOrDeptToDashboard(u?.role, u?.department).department;

// Master data is inserted once (tracked in AppSetting) — after that Admin owns
// it, so a branch Admin deletes is not re-created on the next request.
async function seedOnce(key, fn) {
  const done = await AppSetting.findOne({ key }).lean();
  if (done) return;
  await fn();
  await AppSetting.updateOne({ key }, { $set: { value: true } }, { upsert: true });
}

let branchCache = { at: 0, list: [] };
async function branchList() {
  if (Date.now() - branchCache.at < 30000 && branchCache.list.length) return branchCache.list;
  await seedOnce('seed_branch_master', async () => {
    const have = new Set((await Branch.find().select('name').lean()).map((b) => b.name.toLowerCase()));
    const missing = BRANCH_MASTER.filter((b) => !have.has(b.name.toLowerCase()));
    if (missing.length) await Branch.insertMany(missing, { ordered: false });
  });
  const list = await Branch.find().sort({ name: 1 }).lean();
  branchCache = { at: Date.now(), list };
  return list;
}
const invalidateBranches = () => { branchCache = { at: 0, list: [] }; };

// Which branch a free-text branch / location value refers to (null if none).
// Records spell branches many ways: "Saravanampatti (CBE)", "SVM", "Kolhapur".
const wordRx = (w) => new RegExp(`(^|[^a-z0-9])${escapeRegex(String(w).toLowerCase())}([^a-z0-9]|$)`);
function matchBranch(value, list) {
  const v = String(value || '').toLowerCase();
  if (!v.trim()) return null;
  return list.find((b) => [b.name, b.code, ...(b.aliases || [])].filter(Boolean).some((k) => wordRx(k).test(v))) || null;
}
const studentBranchText = (s) => s?.branch || s?.leadBranch || s?.location || '';
const branchShort = (v) => String(v || '').replace(/\s*(branch|\(.*\)|hq)\b/gi, '').trim();
// Branch Head / Branch Manager / Business Lead (any role naming a branch, e.g. "Branch HR Head")
// is pinned to their own branch. Only Admin / Leadership and Department Heads see every branch.
const BRANCH_ROLE_RX = /branch|business\s*(lead|head)|\bbm\b/i;
const isOrgWideViewer = (req) => {
  const role = String(req.user?.role || '');
  const dept = String(req.user?.department || '').toLowerCase();
  if (/\badmin\b|director|founder|\bceo\b/i.test(role)) return true;
  // Branch Head / Branch Manager / Business Lead accounts are signed in under the
  // 'leadership' department (Leadership Hub card), but they still only see their
  // own branch — the department alone must not make them org-wide.
  if (BRANCH_ROLE_RX.test(role)) return false;
  if (['admin', 'leadership'].includes(dept)) return true;
  return /department\s*head|dept\.?\s*head|\bhead\s+of\b|\bhod\b/i.test(role) && !/branch/i.test(role);
};
const isScopedBranchManager = (req) => Boolean(req.user?.branch)
  && !isOrgWideViewer(req)
  && (req.user?.role === 'Branch Manager' || BRANCH_ROLE_RX.test(req.user?.role || '') || Boolean(req.user?.isBranchManager));
// Department Heads (HR Department Head, Dept Head · X, Head of …, HOD) sit above a
// branch: a Branch Head never sees their records, attendance, calls or requests.
const isDeptHeadRole = (role) => {
  const r = String(role || '');
  return /department\s*head|dept\.?\s*head|\bhead\s+of\b|\bhod\b/i.test(r) && !/branch\s*(head|manager)/i.test(r);
};
const deptHeadCache = { at: 0, names: new Set() };
async function deptHeadNameSet() {
  if (Date.now() - deptHeadCache.at < 60000) return deptHeadCache.names;
  const [users, team] = await Promise.all([
    User.find({}).select('name role').lean(),
    TeamMember.find({}).select('name role').lean()
  ]);
  const names = new Set([...users, ...team].filter((u) => isDeptHeadRole(u.role)).map((u) => normName(u.name)).filter(Boolean));
  deptHeadCache.at = Date.now();
  deptHeadCache.names = names;
  return names;
}
const getBranchManagerBranch = (req) => branchShort(req.user?.branch || '');

// Trainer Role Scoping Helpers
const isTrainerHeadUser = (req) => {
  const u = req.user;
  const headerRole = String(req.headers?.['x-trainer-role'] || '').toLowerCase();
  const bodyRole = String(req.body?.userRole || req.body?.trainerRole || '').toLowerCase();
  if (headerRole === 'head' || headerRole === 'trainer_head' || bodyRole === 'head' || bodyRole === 'trainer_head') return true;
  if (!u) return false;
  return (
    u.trainerRole === 'head' ||
    u.role === 'Department Head of Training' ||
    u.role === 'Head of Training Department' ||
    u.role === 'Head of Trainer' ||
    /department head of training|head of trainer|trainer head|training head|chief trainer|chief faculty/i.test(u.role || '') ||
    u.leaderId === 'manoj' ||
    u.email === 'manoj.head@thoughtflows.in' ||
    u.email === 'manoj@thoughtflows.in' ||
    (u.department === 'training' && !u.trainerRole && !u.trainerId)
  );
};

const isTrainerManagerUser = (req) => {
  const u = req.user || {};
  if (['admin', 'leadership'].includes(u.department) || ['Admin', 'Super Admin'].includes(u.role)) {
    return true;
  }
  const role = String(u.role || '').toLowerCase();
  const trainerRole = String(u.trainerRole || '').toLowerCase();
  const headerRole = String(req.headers?.['x-trainer-role'] || '').toLowerCase();
  const bodyRole = String(req.body?.userRole || req.body?.trainerRole || '').toLowerCase();
  const email = String(u.email || '').toLowerCase();
  return (
    trainerRole === 'manager' ||
    trainerRole === 'trainer_manager' ||
    role.includes('trainer manager') ||
    role.includes('training manager') ||
    role.includes('training team manager') ||
    email.includes('.manager@') ||
    headerRole === 'manager' ||
    bodyRole === 'manager'
  );
};

const isTrainerTLUser = (req) => {
  const u = req.user;
  if (!u) return false;
  return u.trainerRole === 'tl' || /training team lead|trainer team lead|team lead|trainer tl|training tl/i.test(u.role || '');
};

const isIndividualTrainerUser = (req) => {
  const u = req.user;
  if (!u) return false;
  return (
    (u.trainerRole === 'trainer' || u.trainerRole === 'part_time' || /trainer|faculty/i.test(u.role || '')) &&
    Boolean(u.trainerId) &&
    !isTrainerHeadUser(req) &&
    !isTrainerManagerUser(req) &&
    !isTrainerTLUser(req)
  );
};

async function departmentList() {
  await seedOnce('seed_department_master', async () => {
    const have = new Set((await Department.find().select('code').lean()).map((d) => d.code));
    const missing = DEPARTMENT_MASTER.filter((d) => !have.has(d.code));
    if (missing.length) await Department.insertMany(missing, { ordered: false });
  });
  return Department.find().sort({ name: 1 }).lean();
}

// Head of a department = the staff account whose role says so
const HEAD_ROLE_RX = /dept head|head of|department head|operational head|management|founder|director/i;

const todayKeyIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

router.get('/stats', async (req, res) => {
  try {
    const cached = getHrCache('global-stats');
    if (cached) {
      if (!req.user) {
        const { grossRevenue, mtdRevenue, ...pub } = cached;
        return res.json(pub);
      }
      return res.json(cached);
    }
    const monthStart = monthStartIST();
    const todayKey = todayKeyIST();
    const [
      deptCount,
      branchCount,
      [stAgg],
      allLeads,
      users,
      campaigns,
      cccpToday,
      liveSessions,
      pendingApprovals,
      openEscalations
    ] = await Promise.all([
      Department.countDocuments(),
      Branch.countDocuments(),
      Student.aggregate([
        {
          $project: {
            isPlaced: {
              $or: [
                { $eq: ['$statusGroup', 'placed'] },
                { $regexMatch: { input: { $ifNull: ['$placementStatus', ''] }, regex: /placed/i } },
                { $gte: [{ $convert: { input: '$placementStage', to: 'double', onError: 0, onNull: 0 } }, 7] }
              ]
            },
            isJobReady: {
              $or: [
                { $eq: ['$jobReadyStatus', 'Job Ready'] },
                { $eq: ['$placementStatus', 'Ready'] },
                { $eq: ['$isPlacementReady', true] },
                { $eq: ['$syllabusCompleted', true] }
              ]
            },
            paid: { $convert: { input: '$paidAmount', to: 'double', onError: 0, onNull: 0 } },
            mtd: {
              $reduce: {
                input: { $ifNull: ['$receipts', []] },
                initialValue: 0,
                in: {
                  $add: [
                    '$$value',
                    {
                      $cond: [
                        { $gte: [{ $convert: { input: { $ifNull: ['$$this.at', '$$this.date'] }, to: 'date', onError: null, onNull: null } }, monthStart] },
                        { $convert: { input: '$$this.amount', to: 'double', onError: 0, onNull: 0 } },
                        0
                      ]
                    }
                  ]
                }
              }
            }
          }
        },
        {
          $group: {
            _id: null,
            activeStudents: { $sum: 1 },
            placedStudents: { $sum: { $cond: ['$isPlaced', 1, 0] } },
            jobReadyStudents: { $sum: { $cond: [{ $and: ['$isJobReady', { $not: '$isPlaced' }] }, 1, 0] } },
            grossRevenue: { $sum: '$paid' },
            mtdRevenue: { $sum: '$mtd' }
          }
        }
      ]),
      StudentLead.find().select('stage campaignCode sourceName').lean(),
      User.find().select('role department status').lean(),
      MarketingCampaign.find().select('code name spent').lean(),
      CccpFollowUp.countDocuments({
        status: { $ne: 'Done' },
        $or: [{ date: { $lte: todayKey } }, { date: { $in: ['', null] } }]
      }),
      LiveClassSession.find({ isLive: true }).select('joins.studentId').lean(),
      Approval.countDocuments({ status: 'pending' }),
      Escalation.countDocuments({ status: { $nin: ['resolved', 'closed'] } })
    ]);
    const activeStudents = stAgg?.activeStudents || 0;
    const placedCount = stAgg?.placedStudents || 0;
    const jobReadyStudents = stAgg?.jobReadyStudents || 0;
    const activeLeads = allLeads.filter((l) => l.stage !== 'admitted' && l.stage !== 'closed').length;
    const totalLeads = allLeads.length;

    const totalSpend = campaigns.reduce((s, c) => s + (Number(c.spent) || 0), 0);
    const campaignLeads = campaigns.reduce((sum, c) => {
      const matched = allLeads.filter(
        (l) => (l.campaignCode && l.campaignCode === c.code) || (!l.campaignCode && l.sourceName && l.sourceName === c.name)
      ).length;
      return sum + matched;
    }, 0);
    const marketingLeads = campaignLeads > 0 ? campaignLeads : totalLeads;
    const marketingCpl = totalSpend && marketingLeads ? Math.round(totalSpend / marketingLeads) : null;

    const onlineSet = new Set();
    let fallbackJoins = 0;
    for (const sess of liveSessions) {
      for (const j of sess.joins || []) {
        if (j?.studentId) onlineSet.add(String(j.studentId));
        else fallbackJoins += 1;
      }
    }
    const onlineStudents = onlineSet.size + fallbackJoins;
    const activeTrainers = users.filter((u) => isStaffUser(u) && dashboardOf(u) === 'training').length;

    const payload = setHrCache('global-stats', {
      branchesCount: branchCount,
      teamsCount: deptCount,
      activeStudents,
      activeLeads,
      totalLeads,
      placedStudents: placedCount,
      jobReadyStudents,
      placementRate: activeStudents > 0 ? `${((placedCount / activeStudents) * 100).toFixed(1)}%` : '0.0%',
      activeStaff: users.filter(isStaffUser).length,
      activeTrainers,
      trainerRolesCount: 5,
      leadershipRolesCount: 4,
      cccpToday,
      marketingLeads,
      marketingCpl,
      onlineStudents,
      adminAlerts: pendingApprovals + openEscalations,
      // Fees actually collected (sum of receipts), all-time and this month
      grossRevenue: stAgg?.grossRevenue || 0,
      mtdRevenue: stAgg?.mtdRevenue || 0
    });

    if (!req.user) {
      const { grossRevenue, mtdRevenue, ...pub } = payload;
      return res.json(pub);
    }
    res.json(payload);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Departments — public list for the landing page; staff counts and the head's
// name are added only for a signed-in caller.
router.get('/departments', async (req, res) => {
  try {
    const depts = await departmentList();
    if (!req.user) return res.json(depts.map(({ head, ...d }) => d));
    const staff = (await User.find().select('name role department status').lean()).filter(isStaffUser);
    res.json(depts.map((d) => {
      const members = staff.filter((u) => dashboardOf(u) === d.dashboard);
      const headUser = members.find((u) => HEAD_ROLE_RX.test(u.role || ''));
      return { ...d, memberCount: members.length, head: headUser?.name || d.head || '' };
    }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Branches with live student / lead / staff counts
router.get('/branches', async (req, res) => {
  try {
    // Counted in the database (grouped by branch text) instead of loading every
    // student and lead into memory, and cached for a few seconds — this list is
    // read by every dashboard on open.
    const cachedBranches = getHrCache('branches-live');
    if (cachedBranches) return res.json(cachedBranches);
    const monthStart = monthStartIST();
    const [list, studentGroups, leadGroups, users] = await Promise.all([
      branchList(),
      Student.aggregate([
        { $group: {
          _id: { branch: '$branch', leadBranch: '$leadBranch', location: '$location' },
          active: { $sum: { $cond: [{ $ne: ['$statusGroup', 'on_hold'] }, 1, 0] } },
          month: { $sum: { $cond: [{ $gte: ['$createdAt', monthStart] }, 1, 0] } }
        } }
      ]),
      StudentLead.aggregate([
        { $group: {
          _id: '$branch',
          total: { $sum: 1 },
          admitted: { $sum: { $cond: [{ $eq: ['$stage', 'admitted'] }, 1, 0] } },
          open: { $sum: { $cond: [{ $and: [{ $ne: ['$stage', 'admitted'] }, { $ne: ['$stage', 'closed'] }] }, 1, 0] } }
        } }
      ]),
      User.find().select('name role department branch status').lean()
    ]);
    const stats = new Map(list.map((b) => [String(b._id), {
      activeStudents: 0, admissionsThisMonth: 0, leadCount: 0, openLeads: 0, admittedLeads: 0, staffCount: 0, managers: []
    }]));
    for (const g of studentGroups) {
      const b = matchBranch(studentBranchText(g._id || {}), list);
      if (!b) continue;
      const x = stats.get(String(b._id));
      x.activeStudents += g.active || 0;
      x.admissionsThisMonth += g.month || 0;
    }
    for (const g of leadGroups) {
      const b = matchBranch(g._id, list);
      if (!b) continue;
      const x = stats.get(String(b._id));
      x.leadCount += g.total || 0;
      x.admittedLeads += g.admitted || 0;
      x.openLeads += g.open || 0;
    }
    for (const u of users) {
      if (!isStaffUser(u)) continue;
      const b = matchBranch(u.branch, list);
      if (!b) continue;
      const x = stats.get(String(b._id));
      x.staffCount += 1;
      if (/branch manager/i.test(u.role || '')) x.managers.push(u.name);
    }
    res.json(setHrCache('branches-live', list.map((b) => {
      const { managers, ...x } = stats.get(String(b._id));
      return {
        ...b,
        ...x,
        manager: managers[0] || b.manager || '',
        conversionPct: x.leadCount ? Math.round((x.admittedLeads / x.leadCount) * 100) : null
      };
    })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const BRANCH_FIELDS = ['name', 'code', 'city', 'state', 'aliases', 'manager', 'managerEmail', 'managerPassword', 'phone', 'image', 'capacity', 'status'];
const pickBranch = (body = {}) => Object.fromEntries(Object.entries(body).filter(([k]) => BRANCH_FIELDS.includes(k)));

router.post('/branches', async (req, res) => {
  try {
    const data = pickBranch(req.body);
    if (!data.name || !data.city) return res.status(400).json({ error: 'Branch name and city are required' });
    const created = await Branch.create(data);
    invalidateBranches();
    res.status(201).json(created);
  } catch (e) {
    res.status(400).json({ error: e.code === 11000 ? 'A branch with this name already exists' : e.message });
  }
});

router.put('/branches/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Branch not found' });
    const updated = await Branch.findByIdAndUpdate(req.params.id, { $set: pickBranch(req.body) }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Branch not found' });
    invalidateBranches();
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/branches/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Branch not found' });
    await Branch.findByIdAndDelete(req.params.id);
    invalidateBranches();
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// LEADERSHIP HUB — Approvals, Escalations, Team & Attendance
// ==========================================
const OPEN_ESCALATION = { status: { $nin: ['resolved', 'closed'] } };

router.get('/leadership/summary', async (req, res) => {
  try {
    const [
      pendingApprovals,
      openEscalations,
      handoverPending,
      placementPool,
      studentsStuck,
      delayedTasks
    ] = await Promise.all([
      Approval.countDocuments({ status: 'pending' }),
      Escalation.countDocuments(OPEN_ESCALATION),
      Student.countDocuments({ handoverStatus: { $in: ['Pending Handover', 'Ready', 'Handed Over to Head of Trainer'] } }),
      Student.countDocuments({ $or: [{ placementStatus: 'Ready' }, { isPlacementReady: true }, { syllabusCompleted: true }] }),
      Student.countDocuments({ $or: [{ attendancePct: { $lt: 75, $ne: null } }, { handoverStatus: 'Pending Handover' }] }),
      TeamTask.countDocuments({ status: 'delayed' })
    ]);
    res.json({
      pendingApprovals,
      openEscalations,
      handoverPending,
      placementPool,
      studentsStuck,
      delayedTasks
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// HR's approvals were saved under 'DEP-HR-001' and, in older records, 'HR' or no code
const deptCodeQuery = (code) => {
  const upper = String(code || '').toUpperCase();
  if (upper === 'DEP-HR-001' || upper === 'HR') {
    return { $or: [{ departmentCode: { $regex: /^(DEP-HR-001|HR)$/i } }, { departmentCode: { $in: ['', null] } }] };
  }
  return { departmentCode: new RegExp(`^${escapeRegex(code)}$`, 'i') };
};

router.get('/leadership/approvals', async (req, res) => {
  try {
    const { departmentCode, branchName, status, requestedBy } = req.query;
    // "My requests": everything the signed-in person applied for, matched on the
    // login token's name (and the name the page sent) — no branch / desk filter,
    // so the applicant always sees the leave their approver sees.
    if (String(req.query.mine || '') === '1') {
      const names = Array.from(new Set([req.user?.name, req.user?.userName, requestedBy]
        .map((v) => String(v || '').trim()).filter(Boolean)));
      if (!names.length) return res.json([]);
      const mineQuery = { requestedBy: { $in: names.map((n) => exactNameRx(n)) } };
      if (status) mineQuery.status = String(status).toLowerCase();
      return res.json(await Approval.find(mineQuery).sort({ createdAt: -1 }).lean());
    }
    const query = departmentCode ? deptCodeQuery(departmentCode) : {};
    const isBM = isScopedBranchManager(req);
    const effectiveBranch = isBM ? req.user.branch : (branchName || req.query.branch);
    if (effectiveBranch) query.branchName = new RegExp(escapeRegex(branchShort(effectiveBranch)), 'i');
    if (status) query.status = String(status).toLowerCase();
    if (requestedBy) query.requestedBy = exactNameRx(requestedBy);
    let approvals = await Approval.find(query).sort({ createdAt: -1 }).lean();
    if (isBM) {
      const heads = await deptHeadNameSet();
      approvals = approvals.filter((a) => !heads.has(normName(a.requestedBy)));
    }
    res.json(approvals);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/leadership/approvals', async (req, res) => {
  try {
    const payload = { ...req.body, status: 'pending' };
    delete payload._id;
    if (!payload.departmentCode) {
      payload.departmentCode = DEPT_CODE_BY_DASHBOARD[req.user?.department] || 'ADM';
    }
    if (!payload.requestedBy) payload.requestedBy = req.user?.name || '';
    const created = await Approval.create(payload);
    res.status(201).json(created);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Write an approval decision back to the record it is about
const CREATIVE_STATUS_BY_DECISION = { approved: 'Approved', rejected: 'Needs Correction', pending: 'Submitted', forwarded: 'Submitted' };
async function applyApprovalDecision(approval) {
  if (approval.refType === 'creative' && approval.refId && mongoose.isValidObjectId(approval.refId)) {
    await MarketingCreative.findByIdAndUpdate(approval.refId, { status: CREATIVE_STATUS_BY_DECISION[approval.status] || 'Submitted' });
  }
  // Marketing items (creatives, reports) → Marketing notification bell
  if (approval.status !== 'pending' && /^MKT$/i.test(approval.departmentCode || '')) {
    await pushNotification({
      audience: 'marketing', type: approval.refType === 'creative' ? 'creative' : 'approval',
      title: `${approval.title} — ${approval.status}`,
      message: `${approval.decidedBy ? `Decided by ${approval.decidedBy}` : 'Decision recorded'} in Leadership Hub`,
      createdBy: approval.decidedBy || ''
    });
  }
  // Trainer Manager / TL leave decided from the Leadership Hub → tell the requester
  if (approval.refType === 'trainer_leader_leave' && approval.requestedBy && approval.status !== 'pending') {
    await pushNotification({
      audience: 'trainer', recipientName: approval.requestedBy, type: 'approval',
      title: `Leave ${approval.status}: ${approval.leaveFrom}${approval.leaveTo && approval.leaveTo !== approval.leaveFrom ? ` → ${approval.leaveTo}` : ''}`,
      message: approval.decidedBy ? `Decided by ${approval.decidedBy}` : 'Decision recorded',
      createdBy: approval.decidedBy || ''
    });
  }
  // Tell an HR requester (leave, discount, shift change …) the outcome
  if (approval.requestedBy && approval.status !== 'pending' && /^(DEP-HR-001|HR)$/i.test(approval.departmentCode || '')) {
    await pushNotification({
      audience: 'hr', recipientName: approval.requestedBy, type: 'approval',
      title: `${approval.title} — ${approval.status}`,
      message: `${approval.decidedBy ? `Decided by ${approval.decidedBy}` : 'Decision recorded'}${approval.description ? ` · ${String(approval.description).slice(0, 140)}` : ''}`,
      createdBy: approval.decidedBy || ''
    });
  }
}

router.patch('/leadership/approvals/:id/decision', async (req, res) => {
  try {
    const { action } = req.body || {};
    if (!['pending', 'approved', 'rejected', 'forwarded'].includes(action)) {
      return res.status(400).json({ error: 'Decision must be approved, rejected, forwarded or pending' });
    }
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Approval not found' });
    const existing = await Approval.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Approval not found' });

    const uDept = String(req.user?.department || '').toLowerCase();
    const uRole = String(req.user?.role || '').toLowerCase();
    const isAdminOrExec = ['admin', 'leadership'].includes(uDept) || ['admin', 'super admin'].includes(uRole)
      || /director|ceo|founder|leadership/i.test(uRole);
    const isMarketingCaller = uDept === 'marketing' || /marketing/i.test(uRole);
    if (!isAdminOrExec && !isMarketingCaller) {
      const canHrDecide = !isScopedHr(req) && (isHrLeaderUser(req) || isScopedBranchManager(req) || /manager|head|hod/i.test(uRole));
      if (!canHrDecide) {
        return res.status(403).json({ error: 'Only HR Head, Branch Head, or Leadership can decide leave approvals' });
      }
      const isHrApproval = /^(DEP-HR-001|HR)$/i.test(String(existing.departmentCode || '').trim())
        || /leave/i.test(String(existing.kind || existing.title || ''));
      if (!isHrApproval) {
        return res.status(403).json({ error: 'HR role can only decide HR / leave approvals' });
      }
    }

    const decidedBy = req.user?.name || req.body?.decidedBy || '';
    const update = action === 'pending'
      ? { status: 'pending', decidedBy: '', decidedAt: null }
      : { status: action, decidedBy, decidedAt: new Date() };
    const updated = await Approval.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!updated) return res.status(404).json({ error: 'Approval not found' });
    await applyApprovalDecision(updated);
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Escalations
router.get('/leadership/escalations', async (req, res) => {
  try {
    const { departmentCode, branchName, status } = req.query;
    const query = departmentCode ? deptCodeQuery(departmentCode) : {};
    const isBM = isScopedBranchManager(req);
    const effectiveBranch = isBM ? req.user.branch : (branchName || req.query.branch);
    if (effectiveBranch) query.branchName = new RegExp(escapeRegex(branchShort(effectiveBranch)), 'i');
    if (status) query.status = status;
    // HR desk: student tickets of one counsellor (hrName) or all student tickets (studentsOnly=1)
    if (req.query.hrName) query.hrName = new RegExp(`^${escapeRegex(String(req.query.hrName).trim())}$`, 'i');
    if (req.query.studentsOnly || req.query.hrName) query.studentId = { $nin: ['', null] };
    if (req.query.studentId) query.studentId = req.query.studentId;
    let escalations = await Escalation.find(query).sort({ createdAt: -1 }).lean();
    if (isBM) {
      const heads = await deptHeadNameSet();
      escalations = escalations.filter((e) => !heads.has(normName(e.raisedBy)) && !heads.has(normName(e.hrName)));
    }
    res.json(escalations);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/leadership/escalations', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.departmentCode) {
      payload.departmentCode = (payload.category?.toLowerCase().includes('fee') || payload.type?.toLowerCase().includes('fee'))
        ? 'FIN'
        : (payload.category?.toLowerCase().includes('class') || payload.type?.toLowerCase().includes('acad') || payload.category?.toLowerCase().includes('batch') || payload.type?.toLowerCase().includes('batch'))
        ? 'ACAD'
        : 'ADM';
    }
    if (!payload.raisedBy && req.user?.name) payload.raisedBy = req.user.name;

    // Student ticket → also routed to the student's HR counsellor
    let st = null;
    const targetStudentId = req.user?.studentId || payload.studentId || (typeof payload.raisedBy === 'string' && payload.raisedBy.match(/\(([^)]+)\)/)?.[1]);
    if (targetStudentId) {
      st = await findStudentByAnyId(targetStudentId);
      payload.studentId = st?.studentId || targetStudentId;
      if (st) {
        payload.hrName = payload.hrName || st.hrName || '';
        payload.branchName = payload.branchName || st.location || '';
      }
    }

    // One-time Batch Conversion Ticket enforcement
    const isBatchConversion = /batch\s*conversion/i.test(payload.type || '') ||
                              /batch\s*conversion/i.test(payload.category || '') ||
                              /batch\s*conversion/i.test(payload.title || '');

    if (isBatchConversion && (payload.studentId || st)) {
      const sid = payload.studentId || st?.studentId;
      if (st?.batchConversionTicketRaised) {
        return res.status(400).json({
          error: 'Batch conversion ticket can only be raised once. Repeat batch conversion ticket requests are not permitted.'
        });
      }
      const existing = await Escalation.findOne({
        $and: [
          { $or: [{ studentId: sid }, { raisedBy: new RegExp(escapeRegex(sid), 'i') }] },
          { $or: [{ type: /batch\s*conversion/i }, { category: /batch\s*conversion/i }, { title: /batch\s*conversion/i }] }
        ]
      });
      if (existing) {
        if (st && !st.batchConversionTicketRaised) {
          st.batchConversionTicketRaised = true;
          st.batchConversionTicketAt = existing.createdAt || new Date();
          st.batchConversionTicketId = existing._id.toString();
          await st.save().catch(() => {});
        }
        return res.status(400).json({
          error: 'Batch conversion ticket can only be raised once. Repeat batch conversion ticket requests are not permitted.'
        });
      }
    }

    const created = await Escalation.create(payload);

    if (isBatchConversion && st) {
      st.batchConversionTicketRaised = true;
      st.batchConversionTicketAt = new Date();
      st.batchConversionTicketId = created._id.toString();
      await st.save().catch(() => {});
    }

    if (created.studentId) {
      await pushNotification({
        audience: 'hr', recipientName: created.hrName || '', type: 'ticket',
        title: `Support ticket: ${created.title}`,
        message: `${created.raisedBy || 'Student'} · ${created.type || ''}${created.description ? ` — ${String(created.description).slice(0, 160)}` : ''}`,
        studentId: created.studentId, createdBy: created.raisedBy || ''
      });
    }
    res.status(201).json(created);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.patch('/leadership/escalations/:id/status', async (req, res) => {
  try {
    const { action, response, respondedBy } = req.body || {}; // action: 'open' | 'in-progress' | 'resolved' | 'closed'
    if (!['open', 'in-progress', 'resolved', 'closed'].includes(action)) {
      return res.status(400).json({ error: 'Status must be open, in-progress, resolved or closed' });
    }
    const update = { status: action };
    if (action === 'resolved' || action === 'closed') update.resolvedAt = new Date();
    if (typeof response === 'string' && response.trim()) update.response = response.trim();
    if (respondedBy || req.user?.name) update.respondedBy = respondedBy || req.user?.name || '';
    const updated = await Escalation.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!updated) return res.status(404).json({ error: 'Escalation not found' });
    if (updated.studentId) {
      await notifyStudent(updated.studentId, {
        type: 'ticket', title: `Ticket ${action}: ${updated.title}`,
        message: updated.response || `Updated by ${updated.respondedBy || 'the branch team'}.`,
        createdBy: updated.respondedBy || ''
      });
    }
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Team / Roster — one TeamMember per active staff account (User collection).
// The TeamMember row only keeps what Leadership edits (shift, weekly roster,
// availability); department, role and branch always follow the User record.
let teamSyncAt = 0;
// A one-day "On Leave" / not-available flag must not carry into the next day:
// clear every flag that was set on an earlier date (or set before the date was
// recorded). Multi-day leaves come from the Approval leaveFrom → leaveTo range.
let availabilityResetDay = '';
async function resetStaleAvailability() {
  const today = todayStr();
  if (availabilityResetDay === today) return;
  await TeamMember.updateMany(
    { available: false, unavailableOn: { $nin: [today, 'relieved'] } },
    { $set: { available: true, unavailableOn: '' } }
  );
  availabilityResetDay = today;
}
const isUnavailableToday = (m) => m?.available === false && (m.unavailableOn === todayStr() || m.unavailableOn === 'relieved');

async function syncTeamFromUsers(force = false) {
  await resetStaleAvailability().catch(() => {});
  if (!force && Date.now() - teamSyncAt < 30000) return;
  teamSyncAt = Date.now();
  const [users, members, branches] = await Promise.all([
    User.find().select('name role department branch status').lean(),
    TeamMember.find().lean(),
    branchList()
  ]);
  const staff = users.filter(isStaffUser);
  const byName = new Map(members.map((m) => [normName(m.name), m]));
  const keep = new Set();
  for (const u of staff) {
    const key = normName(u.name);
    if (!key || keep.has(key)) continue;
    keep.add(key);
    const departmentCode = DEPT_CODE_BY_DASHBOARD[dashboardOf(u)] || 'ADM';
    const branchName = matchBranch(u.branch, branches)?.name || u.branch || 'Unassigned';
    const role = u.role || 'Staff';
    const m = byName.get(key);
    if (!m) {
      await TeamMember.create({ name: u.name, role, departmentCode, branchName });
    } else if (m.role !== role || m.departmentCode !== departmentCode || m.branchName !== branchName) {
      await TeamMember.updateOne({ _id: m._id }, { $set: { role, departmentCode, branchName } });
    }
  }

  // Purge any mock/hardcoded trainer staff rows that do not belong to real User accounts
  const KNOWN_MOCK_NAMES = [
    'Manoj', 'Keerthi', 'Pavithra', 'Ram Balaji', 'Vaishna', 'Mounika',
    'Srithar S', 'Tharani shri', 'Jennifer preethi', 'Karkuzhali', 'Sowmiya',
    'Darsana', 'Sharon', 'Kaviya', 'Priya', 'Sumaiya', 'Sophiga',
    'Aleena', 'Aswini', 'Shilpa', 'Varamani', 'Shiny', 'Shiva kumar',
    'Abarna', 'Pooja', 'Varsha', 'Charishma', 'Prasanna', 'Aashifa',
    'Santhiya', 'Kavitha', 'Santhosh'
  ];
  const realStaffNames = new Set(staff.map((u) => normName(u.name)));
  const mockToDelete = KNOWN_MOCK_NAMES.filter((nm) => !realStaffNames.has(normName(nm)));
  if (mockToDelete.length) {
    await TeamMember.deleteMany({ name: { $in: mockToDelete.map((n) => new RegExp(`^${escapeRegex(n)}$`, 'i')) } });
  }

  // Rows with no staff account behind them (deleted users, old placeholder rows)
  const orphanIds = members.filter((m) => !keep.has(normName(m.name))).map((m) => m._id);
  if (orphanIds.length) await TeamMember.deleteMany({ _id: { $in: orphanIds } });
}

// Live workload & quality for each team member:
//  HR        — assigned leads, admissions, follow-ups due; quality = % of
//              assigned leads actually worked (called or moved past "new")
//  Training  — assigned students, syllabus completed, unanswered doubts;
//              quality = average student rating (1–5) as a percentage
async function teamMetrics(members) {
  const today = todayStr();
  // Only load the collections this set of members actually needs: an HR-only
  // team never touches students/doubts/feedback, a Training-only team never
  // loads the (large) leads collection.
  const hasAcad = members.some((m) => m.departmentCode === 'ACAD');
  const hasOthers = members.some((m) => m.departmentCode !== 'ACAD');
  const [leads, students, doubts, feedback] = await Promise.all([
    hasOthers ? StudentLead.find().select('counselorAssigned allocatedTo spokenBy branch location stage followUpDate callCount').lean() : [],
    hasAcad ? Student.find().select('trainerName syllabusCompleted').lean() : [],
    hasAcad ? TrainerDoubt.find({ status: { $ne: 'Replied' } }).select('trainerName').lean() : [],
    hasAcad ? ClassFeedback.aggregate([{ $group: { _id: { $toLower: '$trainerName' }, avg: { $avg: '$rating' }, count: { $sum: 1 } } }]) : []
  ]);
  const rating = new Map(feedback.map((f) => [normName(f._id), f]));
  // Group once instead of scanning every student/doubt for every trainer
  const studentsByTrainer = new Map();
  students.forEach((s) => { const k = normName(s.trainerName); if (!studentsByTrainer.has(k)) studentsByTrainer.set(k, []); studentsByTrainer.get(k).push(s); });
  const doubtsByTrainer = new Map();
  doubts.forEach((d) => { const k = normName(d.trainerName); doubtsByTrainer.set(k, (doubtsByTrainer.get(k) || 0) + 1); });
  return members.map((m) => {
    const name = normName(m.name);
    const base = typeof m.toObject === 'function' ? m.toObject() : m;
    if (m.departmentCode === 'ACAD') {
      const mine = studentsByTrainer.get(name) || [];
      const fb = rating.get(name);
      return {
        ...base,
        assigned: mine.length,
        completed: mine.filter((s) => s.syllabusCompleted).length,
        pending: doubtsByTrainer.get(name) || 0,
        quality: fb ? Math.round((fb.avg / 5) * 100) : null,
        qualityBasis: fb ? `Avg student rating ${fb.avg.toFixed(1)}/5 (${fb.count})` : 'No student ratings yet',
        workLabel: { assigned: 'students', completed: 'syllabus done', pending: 'open doubts' }
      };
    }
    const mine = leads.filter((l) => namesMatch(m.name, leadOwner(l), m.branchName, l.branch || l.location));
    const open = mine.filter((l) => !['admitted', 'closed'].includes(l.stage));
    const worked = mine.filter((l) => l.stage !== 'new' || (l.callCount || 0) > 0).length;
    return {
      ...base,
      assigned: mine.length,
      completed: mine.filter((l) => l.stage === 'admitted').length,
      pending: open.filter((l) => l.followUpDate && l.followUpDate <= today).length,
      quality: mine.length ? Math.round((worked / mine.length) * 100) : null,
      qualityBasis: mine.length ? `${worked} of ${mine.length} leads worked` : 'No leads assigned yet',
      workLabel: { assigned: 'leads', completed: 'admitted', pending: 'follow-ups due' }
    };
  });
}

router.get('/leadership/team', async (req, res) => {
  try {
    await syncTeamFromUsers();
    const { departmentCode, branchName } = req.query;
    const isBM = isScopedBranchManager(req);
    const effectiveBranch = isBM ? req.user.branch : (branchName || req.query.branch);
    const query = departmentCode ? deptCodeQuery(departmentCode) : {};
    if (effectiveBranch) query.branchName = new RegExp(escapeRegex(branchShort(effectiveBranch)), 'i');
    // ?lite=1 — roster/schedule pages only need names, shifts and schedules,
    // not the lead/student workload metrics (which scan whole collections).
    const lite = ['1', 'true'].includes(String(req.query.lite || '').toLowerCase());
    let team = lite
      ? await TeamMember.find(query).select('-__v').sort({ name: 1 }).lean()
      : await TeamMember.find(query).sort({ name: 1 });
    if (isBM) {
      const heads = await deptHeadNameSet();
      team = team.filter((m) => !isDeptHeadRole(m.role) && !heads.has(normName(m.name)));
    }
    if (lite) return res.json(team);
    const withMetrics = await teamMetrics(team);
    withMetrics.sort((a, b) => (b.quality ?? -1) - (a.quality ?? -1));
    res.json(withMetrics);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// HR hub landing KPIs — counts only (no names / contact data), so the
// HR role-desk page can show live numbers before anyone signs in
// ---- HR Admissions Scoreboard (every HR dashboard) ----
// Ranks every HR counsellor by students admitted in the month (registeredAt — the
// admission / batch date — else record creation, IST). Ties → more fees collected this month ranks higher.
// Same board for everyone; ?branch= narrows it to one branch.
const leaderboardInFlight = new Map(); // cacheKey → promise of the board being built
// Who is on the HR Scoreboard / Toppers: counsellors plus HR Team Leads, Branch
// Heads / Branch Managers and Business Leads (they admit students too). Not on it:
// Department Heads, HODs, Admin and other managers.
const SCOREBOARD_LEADER_RX = /branch\s*(head|manager)|business\s*(lead|head)|\btl\b|team\s*lead/i;
const scoreboardRole = (r) => {
  const role = String(r || '');
  if (isDeptHeadRole(role) || /\bhod\b|admin|director|founder|\bceo\b/i.test(role)) return false;
  if (SCOREBOARD_LEADER_RX.test(role)) return !/train(er|ing)|faculty/i.test(role);
  return !/\bhead\b|manager/i.test(role);
};

router.get('/hr/leaderboard', async (req, res) => {
  try {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? req.query.month : monthKeyIst();
    const [yy, mm] = month.split('-').map(Number);
    const startUtc = new Date(Date.UTC(yy, mm - 1, 1) - 330 * 60000);
    const branchFilter = branchShort(String(req.query.branch || '').replace(/^all$/i, ''));
    const cacheKey = `lb:${month}:${branchFilter || 'all'}`;
    let base = getHrCache(cacheKey);
    if (!base && leaderboardInFlight.has(cacheKey)) base = await leaderboardInFlight.get(cacheKey);
    if (!base) {
     let doneLb;
     leaderboardInFlight.set(cacheKey, new Promise((r) => { doneLb = r; }));
     try {
      const bKey = (b) => branchShort(b).toLowerCase().replace(/[^a-z0-9]/g, '');

      const [users, team] = await Promise.all([
        User.find({ $and: [{ $or: [HR_STAFF, { role: SCOREBOARD_LEADER_RX }] }, ACTIVE_USER] }).select('name role branch department').lean(),
        TeamMember.find(deptCodeQuery('DEP-HR-001')).select('name role branchName').lean()
      ]);
      // Counsellors only — heads, managers and Business Leads are not on the board
      const notHead = scoreboardRole; // counsellors + HR TLs, Branch Heads, Business Leads
      const pool = new Map();
      users.filter((u) => u.name && notHead(u.role) && normalizeDept(u.department, '') !== 'training').forEach((u) => pool.set(normName(u.name), { name: String(u.name).trim(), branch: branchShort(u.branch || '') }));
      team.filter((m) => m.name && notHead(m.role)).forEach((m) => {
        const k = normName(m.name);
        if (!pool.has(k)) pool.set(k, { name: String(m.name).trim(), branch: branchShort(m.branchName || '') });
        else if (!pool.get(k).branch && m.branchName) pool.get(k).branch = branchShort(m.branchName);
      });
      let hrs = [...pool.values()];
      if (branchFilter) hrs = hrs.filter((h) => h.branch && (bKey(h.branch).includes(bKey(branchFilter)) || bKey(branchFilter).includes(bKey(h.branch))));
      const stats = new Map(hrs.map((h) => [normName(h.name), { ...h, admissions: 0, fees: 0, courses: {} }]));

      // Admission date = registeredAt (bulk upload: the batch / joining date), else when the record was made
      const students = await Student.find({ $or: [{ registeredAt: { $gte: startUtc } }, { createdAt: { $gte: startUtc } }, { admissionDate: { $gte: startUtc } }, { 'receipts.0': { $exists: true } }] })
        .select('hrName counselor counselorName branch leadBranch location registeredAt admissionDate createdAt receipts course').lean();
      const ownerMemo = new Map();
      const ownerOf = (s) => {
        const recBranch = s.branch || s.leadBranch || s.location || '';
        const k = `${s.hrName || ''}|${s.counselor || ''}|${s.counselorName || ''}|${recBranch}`;
        if (!ownerMemo.has(k)) ownerMemo.set(k, hrs.find((h) => [s.hrName, s.counselor, s.counselorName].some((c) => c && namesMatch(h.name, c, h.branch, recBranch))) || null);
        return ownerMemo.get(k);
      };
      for (const s of students) {
        const owner = ownerOf(s);
        if (!owner) continue;
        const row = stats.get(normName(owner.name));
        if (String(dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt) || '').slice(0, 7) === month) {
          row.admissions += 1;
          const c = String(s.course || 'Other').trim() || 'Other';
          row.courses[c] = (row.courses[c] || 0) + 1;
        }
        for (const r of (Array.isArray(s.receipts) ? s.receipts : [])) {
          if (String(dayKeyIst(r.date || r.at) || '').slice(0, 7) === month) row.fees += Number(r.amount) || 0;
        }
      }
      const rows = [...stats.values()].sort((a, b) => b.admissions - a.admissions || b.fees - a.fees || a.name.localeCompare(b.name));
      // Same admissions + same fees share a rank
      rows.forEach((r, i) => {
        const prev = rows[i - 1];
        r.rank = prev && prev.admissions === r.admissions && prev.fees === r.fees ? prev.rank : i + 1;
        r.topCourse = Object.entries(r.courses).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        delete r.courses;
      });
      const branches = [...new Set([...pool.values()].map((h) => h.branch).filter(Boolean))].sort();
      base = setHrCache(cacheKey, {
        month,
        branch: branchFilter || 'all',
        rows,
        branches,
        totals: { hrs: rows.length, admissions: rows.reduce((t, r) => t + r.admissions, 0), fees: rows.reduce((t, r) => t + r.fees, 0) },
        updatedAt: new Date().toISOString()
      });
     } finally {
      doneLb(base || null);
      leaderboardInFlight.delete(cacheKey);
     }
    }
    if (!base) return res.status(500).json({ error: 'Could not build the scoreboard' });
    const me = base.rows.find((r) => req.user?.name && namesMatch(r.name, req.user.name, r.branch, req.user.branch || '')) || null;
    res.json({
      ...base,
      me: me ? { name: me.name, rank: me.rank, admissions: me.admissions } : null
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---- HR Toppers spotlight + daily popup (every HR dashboard / every staff login) ----
// Topper of the Day / Yesterday's Topper: MOST STUDENTS ADMITTED that day (ties → more fees
// collected, then name). No targets involved.
// Topper of the Month: ranked by TARGET ACHIEVEMENT: admissions ÷ admissions target.
//   Monthly target = the HR's own admissions target(s) for the month, else "All HR" of their branch,
//   else organisation-wide "All HR".  Daily target = monthly target ÷ days in the month (rounded up).
//   HRs with no target set rank after everyone who has one (by admission count).
//   Ties → more admissions, then more fees collected, then name.
// Topper of the Day resets at midnight IST; Topper of the Month counts from the 1st till now.
// "yesterday" (final standings) is used by the morning popup before today's first admission.
// Admission date = registeredAt (bulk upload: batch date), else admissionDate / record creation.
const TOPPERS_TTL_MS = 60000;
let toppersInFlight = null;
const shiftDayKey = (dayKey, delta) => {
  const d = new Date(`${dayKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};
const daysInMonthKey = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };

async function computeHrToppers(today) {
  const month = today.slice(0, 7);
  const yesterday = shiftDayKey(today, -1);
  const yMonth = yesterday.slice(0, 7);
  const firstDay = yMonth < month ? `${yMonth}-01` : `${month}-01`;
  const [fy, fm] = firstDay.split('-').map(Number);
  const startUtc = new Date(Date.UTC(fy, fm - 1, 1) - 330 * 60000);

  const [users, team] = await Promise.all([
    User.find({ $and: [{ $or: [HR_STAFF, { role: SCOREBOARD_LEADER_RX }] }, ACTIVE_USER] }).select('name role branch department').lean(),
    TeamMember.find(deptCodeQuery('DEP-HR-001')).select('name role branchName').lean()
  ]);
  // Counsellors only — same pool as the Scoreboard
  const notHead = scoreboardRole; // counsellors + HR TLs, Branch Heads, Business Leads
  const pool = new Map();
  users.filter((u) => u.name && notHead(u.role) && normalizeDept(u.department, '') !== 'training').forEach((u) => pool.set(normName(u.name), { name: String(u.name).trim(), branch: branchShort(u.branch || '') }));
  team.filter((m) => m.name && notHead(m.role)).forEach((m) => {
    const k = normName(m.name);
    if (!pool.has(k)) pool.set(k, { name: String(m.name).trim(), branch: branchShort(m.branchName || '') });
    else if (!pool.get(k).branch && m.branchName) pool.get(k).branch = branchShort(m.branchName);
  });
  const hrs = [...pool.values()];
  const stats = new Map(hrs.map((h) => [normName(h.name), { ...h, day: 0, dayFees: 0, yday: 0, ydayFees: 0, month: 0, monthFees: 0 }]));

  const [students, tasks] = await Promise.all([
    Student.find({ $or: [{ registeredAt: { $gte: startUtc } }, { createdAt: { $gte: startUtc } }, { admissionDate: { $gte: startUtc } }, { 'receipts.0': { $exists: true } }] })
      .select('hrName counselor counselorName branch leadBranch location registeredAt admissionDate createdAt receipts').lean(),
    HrTarget.find({ metric: 'admissions', $or: [{ month: { $in: [month, yMonth] } }, { month: { $in: ['', null] }, period: 'month' }] })
      .select('assignedTo branch target month').lean()
  ]);
  for (const s of students) {
    const recBranch = s.branch || s.leadBranch || s.location || '';
    const owner = hrs.find((h) => [s.hrName, s.counselor, s.counselorName].some((c) => c && namesMatch(h.name, c, h.branch, recBranch)));
    if (!owner) continue;
    const row = stats.get(normName(owner.name));
    const admDay = String(dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt) || '');
    if (admDay.slice(0, 7) === month) row.month += 1;
    if (admDay === today) row.day += 1;
    if (admDay === yesterday) row.yday += 1;
    for (const r of (Array.isArray(s.receipts) ? s.receipts : [])) {
      const rd = String(dayKeyIst(r.date || r.at) || '');
      if (rd.slice(0, 7) === month) row.monthFees += Number(r.amount) || 0;
      if (rd === today) row.dayFees += Number(r.amount) || 0;
      if (rd === yesterday) row.ydayFees += Number(r.amount) || 0;
    }
  }

  // Monthly admissions target for an HR in month m
  const isAll = (t) => /^all\s*hr$/i.test(String(t.assignedTo || '').trim());
  const monthTargetOf = (h, m) => {
    const inMonth = tasks.filter((t) => t.month === m || (!t.month && m === month));
    const levels = [
      inMonth.filter((t) => !isAll(t) && normName(t.assignedTo) === normName(h.name)),
      inMonth.filter((t) => isAll(t) && t.branch && h.branch && bClean(t.branch) === bClean(h.branch)),
      inMonth.filter((t) => isAll(t) && !t.branch)
    ];
    const level = levels.find((l) => l.length);
    return level ? (level.reduce((sum, t) => sum + (Number(t.target) || 0), 0) || null) : null;
  };
  const dayTargetOf = (h, m) => { const t = monthTargetOf(h, m); return t ? Math.max(1, Math.ceil(t / daysInMonthKey(m))) : null; };

  const rows = [...stats.values()];
  // byCount: most admissions wins (Topper of the Day); otherwise best % of target (month)
  const rank = (countKey, feeKey, targetOf, byCount = false) => {
    const list = rows.filter((r) => r[countKey] > 0).map((r) => {
      const target = byCount ? null : targetOf(r);
      return { r, count: r[countKey], fees: r[feeKey], target, pct: target ? r[countKey] / target : null };
    }).sort((a, b) => (byCount ? 0 : (Number(b.pct != null) - Number(a.pct != null)) || (b.pct || 0) - (a.pct || 0))
      || b.count - a.count || b.fees - a.fees || a.r.name.localeCompare(b.r.name));
    if (!list.length) return null;
    const top = list[0];
    const tiedWith = list.slice(1).filter((x) => x.count === top.count && (byCount || x.pct === top.pct)).map((x) => x.r.name);
    return {
      rankedBy: byCount ? 'admissions' : 'target', fees: top.fees,
      name: top.r.name, branch: top.r.branch, admissions: top.count, target: top.target,
      percent: top.pct != null ? Math.round(top.pct * 100) : null, tiedWith,
      runnersUp: list.slice(1, 3).map((x) => ({ name: x.r.name, branch: x.r.branch, admissions: x.count, percent: x.pct != null ? Math.round(x.pct * 100) : null }))
    };
  };
  const day = rank('day', 'dayFees', null, true);
  const yday = rank('yday', 'ydayFees', null, true);
  const monthTopper = rank('month', 'monthFees', (h) => monthTargetOf(h, month));

  // Photos for the toppers only (photos are not part of normal user lists)
  const names = [...new Set([day?.name, yday?.name, monthTopper?.name].filter(Boolean))];
  const photoUsers = names.length
    ? await User.find({ name: { $in: names.map((n) => exactNameRx(n)) } }).select({ name: 1, photo: 1 }).lean()
    : [];
  const withPhoto = (p) => (p ? { ...p, photo: photoUsers.find((u) => u.photo && normName(u.name) === normName(p.name))?.photo || '' } : null);

  return {
    date: today,
    month,
    yesterdayDate: yesterday,
    day: withPhoto(day),
    yesterday: withPhoto(yday),
    monthTopper: withPhoto(monthTopper),
    rankedBy: 'target',
    totals: { today: rows.reduce((t, r) => t + r.day, 0), month: rows.reduce((t, r) => t + r.month, 0) },
    updatedAt: new Date().toISOString()
  };
}

router.get('/hr/toppers', async (req, res) => {
  try {
    const today = dayKeyIst(new Date());
    let data = toppersCache.data;
    if (!data || toppersCache.day !== today || Date.now() - toppersCache.at > TOPPERS_TTL_MS) {
      if (!toppersInFlight) {
        toppersInFlight = computeHrToppers(today)
          .then((resData) => {
            toppersCache.at = Date.now();
            toppersCache.day = today;
            toppersCache.data = resData;
            return resData;
          })
          .finally(() => { toppersInFlight = null; });
      }
      data = await toppersInFlight;
    }
    // Per-viewer bits (never cached): does the viewer have a photo, may they set others' photos
    let hasPhoto = false;
    if (req.user?.sub && mongoose.isValidObjectId(req.user.sub)) {
      const me = await User.findById(req.user.sub).select('+photo').lean();
      hasPhoto = Boolean(me?.photo);
    }
    res.json({ ...data, me: { name: req.user?.name || '', hasPhoto }, canSetPhotos: canAssignHrTargets(req) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---- My Profile (navbar): every staff login reads / updates their own personal details ----
const PROFILE_FIELDS = {
  fullName: 120, dateOfJoining: 10, dob: 10, gender: 20, bloodGroup: 10, maritalStatus: 20, fatherName: 120,
  nativePlace: 120, currentAddress: 400, permanentAddress: 400, alternatePhone: 20, personalEmail: 120,
  qualification: 200, languages: 200, previousExperience: 600,
  emergencyContactName: 120, emergencyContactRelation: 60, emergencyContactPhone: 20
};
async function ownUserDoc(req, withPhoto = false) {
  const or = [];
  if (mongoose.isValidObjectId(req.user?.sub)) or.push({ _id: req.user.sub });
  if (mongoose.isValidObjectId(req.user?.id)) or.push({ _id: req.user.id });
  if (req.user?.email) or.push({ email: String(req.user.email).trim().toLowerCase() });
  if (!or.length) return null;
  const q = User.findOne({ $or: or });
  return withPhoto ? q.select('+photo') : q;
}
const profileView = (u) => ({
  name: u.name, email: u.email, phone: u.phone || '', role: u.role || '', department: u.department || '', branch: u.branch || '',
  managerName: u.managerName || '', photo: u.photo || '', joinedOn: u.createdAt || null,
  profile: Object.fromEntries(Object.keys(PROFILE_FIELDS).map((k) => [k, u.profile?.[k] || ''])),
  profileUpdatedAt: u.profile?.updatedAt || null
});
router.get('/staff/profile', async (req, res) => {
  try {
    const u = await ownUserDoc(req, true);
    if (!u) return res.status(404).json({ error: 'Your login account was not found.' });
    const sal = await SalaryStructure.findOne({ email: u.email }).select('joiningDate designation').lean().catch(() => null);
    res.json({ ...profileView(u), payrollJoiningDate: sal?.joiningDate || '', designation: sal?.designation || '' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
router.put('/staff/profile', async (req, res) => {
  try {
    const u = await ownUserDoc(req, true);
    if (!u) return res.status(404).json({ error: 'Your login account was not found.' });
    const b = req.body || {};
    const p = b.profile || {};
    const next = { ...(u.profile?.toObject ? u.profile.toObject() : u.profile || {}) };
    for (const [k, max] of Object.entries(PROFILE_FIELDS)) {
      if (p[k] === undefined) continue;
      next[k] = String(p[k] ?? '').trim().slice(0, max);
    }
    for (const k of ['dob', 'dateOfJoining']) {
      if (next[k] && !/^\d{4}-\d{2}-\d{2}$/.test(next[k])) return res.status(400).json({ error: `Enter a valid ${k === 'dob' ? 'date of birth' : 'date of joining'}.` });
    }
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    if (next.dob && next.dob >= today) return res.status(400).json({ error: 'Date of birth must be in the past.' });
    if (next.dateOfJoining && next.dateOfJoining > today) return res.status(400).json({ error: 'Date of joining cannot be in the future.' });
    for (const k of ['alternatePhone', 'emergencyContactPhone']) {
      if (next[k] && !normalizeMobile(next[k])) return res.status(400).json({ error: `Enter a valid ${k === 'alternatePhone' ? 'alternate' : 'emergency contact'} number.` });
      if (next[k]) next[k] = normalizeMobile(next[k]);
    }
    if (next.personalEmail && !EMAIL_RX.test(next.personalEmail)) return res.status(400).json({ error: 'Enter a valid personal email.' });
    if (b.phone !== undefined) {
      const ph = String(b.phone || '').trim();
      if (ph && !normalizeMobile(ph)) return res.status(400).json({ error: 'Enter a valid mobile number.' });
      u.phone = ph ? normalizeMobile(ph) : '';
    }
    next.updatedAt = new Date();
    u.profile = next;
    await u.save();
    res.json(profileView(u));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Employee photo — anyone may set their own; Admin / HR heads / Branch Head (own branch HRs)
// may set another employee's (pass { name }). Body: { photo: "data:image/jpeg;base64,…" } ('' removes it).
router.put('/staff/photo', async (req, res) => {
  try {
    const photo = String(req.body?.photo || '');
    if (photo && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo)) {
      return res.status(400).json({ error: 'Upload a JPG, PNG or WEBP photo.' });
    }
    if (photo.length > 400000) return res.status(413).json({ error: 'This photo is too large — please choose a smaller one.' });
    const forName = String(req.body?.name || '').trim();
    let target = null;
    if (forName && normName(forName) !== normName(req.user?.name || '')) {
      if (!canAssignHrTargets(req)) return res.status(403).json({ error: "You can only change your own photo." });
      if (isScopedBranchManager(req)) {
        const staff = await branchHrNames(getBranchManagerBranch(req));
        if (!staff.some((n) => normName(n) === normName(forName))) return res.status(403).json({ error: `${forName} is not an HR of your branch.` });
      }
      target = await User.findOne({ name: exactNameRx(forName) });
      if (!target) return res.status(404).json({ error: `${forName} has no login account yet — the photo is saved on the login account.` });
    } else {
      const or = [];
      if (mongoose.isValidObjectId(req.user?.sub)) or.push({ _id: req.user.sub });
      if (req.user?.email) or.push({ email: String(req.user.email).trim().toLowerCase() });
      target = or.length ? await User.findOne({ $or: or }) : null;
      if (!target) return res.status(404).json({ error: 'Your login account was not found.' });
    }
    target.photo = photo;
    await target.save();
    toppersCache.at = 0;
    res.json({ ok: true, name: target.name, hasPhoto: Boolean(photo) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/hr/hub-summary', async (req, res) => {
  try {
    const cached = getHrCache('hub-summary');
    if (cached) return res.json(cached);
    await syncTeamFromUsers().catch(() => {});
    const istOffset = 330 * 60000;
    const istMidnight = new Date(Math.floor((Date.now() + istOffset) / 86400000) * 86400000 - istOffset);
    const teamQuery = deptCodeQuery('DEP-HR-001');
    const [team, available, leadsToday, demos, branches] = await Promise.all([
      TeamMember.countDocuments(teamQuery),
      TeamMember.countDocuments({ $and: [teamQuery, { available: { $ne: false } }] }),
      StudentLead.countDocuments({ createdAt: { $gte: istMidnight } }),
      Demo.countDocuments({ status: { $in: ['booked', 'Booked', 'confirmed', 'Confirmed'] } }),
      branchList().then((l) => l.length).catch(() => null)
    ]);
    res.json(setHrCache('hub-summary', { team, available, leadsToday, demos, branches }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// HR Team Lead's counsellors: HR users whose "Reports to" (managerName/managerId)
// is this Team Lead. With nobody assigned yet, falls back to the HR counsellors
// of the Team Lead's branch so the dashboard is never empty.
router.get('/hr/my-team', async (req, res) => {
  try {
    // Admin / Leadership viewing a Team Lead's desk ("View Dashboards") may ask for that Team Lead's team
    const callerDept = normalizeDept(req.user?.department, req.user?.role);
    if (['admin', 'leadership'].includes(callerDept) && req.query.name) {
      return res.json(await findHrTeam({ name: String(req.query.name), branch: String(req.query.branch || ''), id: req.query.id ? String(req.query.id) : undefined }));
    }
    res.json(await findHrTeam(req.user || {}));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Parse structured leave dates/type with fallback for legacy HR Approval descriptions
function extractHrLeaveInfo(doc) {
  const o = doc?.toObject ? doc.toObject() : { ...(doc || {}) };
  const title = String(o.title || '');
  const desc = String(o.description || '');
  let leaveFrom = String(o.leaveFrom || '').trim();
  let leaveTo = String(o.leaveTo || '').trim();
  if (!leaveFrom) {
    const rangeMatch = `${desc} ${title}`.match(/(\d{4}-\d{2}-\d{2})(?:\s*(?:to|-|–)\s*(\d{4}-\d{2}-\d{2}))?/i);
    if (rangeMatch) {
      leaveFrom = rangeMatch[1];
      leaveTo = rangeMatch[2] || rangeMatch[1];
    }
  }
  if (leaveFrom && !leaveTo) leaveTo = leaveFrom;
  let leaveType = String(o.leaveType || '').trim();
  if (!leaveType && title) {
    leaveType = title.replace(/\s*\([^)]*\)\s*$/, '').trim();
  }
  return {
    _id: o._id,
    requestedBy: o.requestedBy || '',
    branchName: o.branchName || '',
    requesterRole: o.requesterRole || '',
    title,
    leaveType: leaveType || o.kind || 'Leave',
    leaveFrom,
    leaveTo,
    description: desc,
    status: o.status || 'pending',
    decidedBy: o.decidedBy || '',
    decidedAt: o.decidedAt || null,
    createdAt: o.createdAt || null
  };
}

// HR attendance (login time, logout time, work hours) + HR leave details for Head of HR / Branch Head / HR TL
router.get('/hr/staff-attendance', async (req, res) => {
  try {
    await syncTeamFromUsers().catch(() => {});
    const today = todayStr();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? req.query.from : today;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? req.query.to : from;
    const isSelfOnly = isScopedHr(req);
    const tlNames = !isSelfOnly && isHrTeamLeadUser(req) ? await hrTeamScopeNames(req) : null;
    const isBM = !isSelfOnly && !tlNames && isScopedBranchManager(req);
    const branchParam = String(req.query.branch || '').trim();
    const effectiveBranch = isBM ? req.user.branch : (branchParam && branchParam !== 'all' ? branchParam : '');
    const branchFilterKey = effectiveBranch ? branchShort(effectiveBranch).toLowerCase() : '';

    const [teamDocs, hrUsers, inactiveHrUsers] = await Promise.all([
      TeamMember.find(deptCodeQuery('DEP-HR-001')).select('name role branchName email available unavailableOn weeklySchedule monthlySchedule').lean(),
      User.find({ $and: [HR_STAFF, ACTIVE_USER] }).select('name role branch email').lean(),
      User.find({ $and: [HR_STAFF, { status: /inactive|disabled|suspended|relieved/i }] }).select('name').lean()
    ]);
    const inactiveHrNames = new Set(inactiveHrUsers.map((u) => normName(u.name)).filter(Boolean));

    const rosterMap = new Map();
    const addRoster = (name, role, branchName, email, extra = {}) => {
      const cleanName = String(name || '').trim();
      const key = normName(cleanName);
      if (!cleanName || !key) return;
      const prev = rosterMap.get(key) || {};
      rosterMap.set(key, {
        name: prev.name || cleanName,
        role: role || prev.role || 'HR',
        branchName: branchName || prev.branchName || '',
        email: email || prev.email || '',
        available: extra.available !== undefined ? extra.available : prev.available,
        unavailableOn: extra.unavailableOn !== undefined ? extra.unavailableOn : prev.unavailableOn,
        weeklySchedule: extra.weeklySchedule || prev.weeklySchedule || null,
        monthlySchedule: extra.monthlySchedule || prev.monthlySchedule || null
      });
    };
    teamDocs.forEach((m) => addRoster(m.name, m.role, m.branchName, m.email, {
      available: m.available,
      unavailableOn: m.unavailableOn || '',
      weeklySchedule: m.weeklySchedule,
      monthlySchedule: m.monthlySchedule
    }));
    hrUsers.forEach((u) => addRoster(u.name, u.role, u.branch, u.email));

    const isRosterLeaveOnDate = (meta, dateStr) => {
      if (!meta || !dateStr) return false;
      if (dateStr === today && isUnavailableToday(meta)) return true;
      const mDays = meta.monthlySchedule?.[dateStr.slice(0, 7)];
      if (Array.isArray(mDays)) {
        const hit = mDays.find((d) => d?.fullDate === dateStr);
        if (hit?.timing === 'On Leave') return true;
      }
      if (Array.isArray(meta.weeklySchedule)) {
        const hit = meta.weeklySchedule.find((d) => d?.fullDate === dateStr);
        if (hit?.timing === 'On Leave') return true;
      }
      return false;
    };

    const allowedNameSet = isSelfOnly
      ? new Set([normName(req.user?.name)])
      : (tlNames ? new Set(tlNames.map(normName).filter(Boolean)) : null);

    const hiddenHeads = isBM ? await deptHeadNameSet() : null;
    const matchesScope = (name, branchName) => {
      const nKey = normName(name);
      if (inactiveHrNames.has(nKey)) return false;
      if (allowedNameSet && !allowedNameSet.has(nKey)) return false;
      if (hiddenHeads && (hiddenHeads.has(nKey) || isDeptHeadRole(rosterMap.get(nKey)?.role))) return false;
      if (branchFilterKey) {
        const bKey = branchShort(branchName || rosterMap.get(nKey)?.branchName || '').toLowerCase();
        if (!bKey || !bKey.includes(branchFilterKey)) return false;
      }
      return true;
    };

    const scopedRoster = [...rosterMap.values()]
      .filter((m) => matchesScope(m.name, m.branchName))
      .sort((a, b) => a.name.localeCompare(b.name));

    const rosterRegexes = [...rosterMap.values()].map((m) => exactNameRx(m.name));
    const attOr = [{ department: /^hr$/i }];
    if (rosterRegexes.length) attOr.push({ employeeName: { $in: rosterRegexes } });

    const [attDocs, leaveDocs] = await Promise.all([
      Attendance.find({ date: { $gte: from, $lte: to }, $or: attOr }).sort({ date: -1, employeeName: 1 }).limit(2000),
      Approval.find({
        $and: [
          deptCodeQuery('DEP-HR-001'),
          { $or: [{ kind: /leave/i }, { title: /leave/i }] }
        ]
      }).sort({ createdAt: -1 }).limit(400).lean()
    ]);

    const leaves = leaveDocs
      .map(extractHrLeaveInfo)
      .filter((l) => matchesScope(l.requestedBy, l.branchName));

    const findLeaveFor = (employeeName, dateStr) => {
      const nKey = normName(employeeName);
      if (!nKey || !dateStr) return null;
      const matches = leaves.filter((l) => {
        if (normName(l.requestedBy) !== nKey) return false;
        if (!l.leaveFrom) return false;
        const end = l.leaveTo || l.leaveFrom;
        return l.leaveFrom <= dateStr && dateStr <= end;
      });
      return matches.find((l) => l.status === 'approved') || matches.find((l) => l.status === 'pending') || null;
    };

    const presentKeys = new Set();
    const attendance = [];
    for (const r of attDocs) {
      const v = attendanceView(r);
      if (!matchesScope(v.employeeName, v.branchName)) continue;
      const meta = rosterMap.get(normName(v.employeeName));
      const leaveForDay = findLeaveFor(v.employeeName, v.date);
      const isLogoutMissing = v.date < today && !v.workEndTime && v.workStartTime;
      const rosterLeave = isRosterLeaveOnDate(meta, v.date);
      const derivedStatus = isLogoutMissing
        ? 'Logout missing'
        : (v.sessionStatus === 'Not Started' && (leaveForDay?.status === 'approved' || rosterLeave) ? 'On Leave' : v.sessionStatus);
      presentKeys.add(`${v.date}::${normName(v.employeeName)}`);
      attendance.push({
        ...v,
        staffRole: v.staffRole || meta?.role || 'HR',
        branchName: v.branchName || meta?.branchName || '',
        sessionStatus: derivedStatus,
        calculatedWorkingMinutes: isLogoutMissing ? 0 : v.calculatedWorkingMinutes,
        durationText: isLogoutMissing ? '—' : v.durationText,
        leaveInfo: leaveForDay
      });
    }

    // For a single-date view, include scoped HR staff without clock-in docs so login/logout or leave status is visible for all HR staff
    if (from === to) {
      for (const m of scopedRoster) {
        const key = `${from}::${normName(m.name)}`;
        if (presentKeys.has(key)) continue;
        const leaveForDay = findLeaveFor(m.name, from);
        const approvedLeave = leaveForDay?.status === 'approved' ? leaveForDay : null;
        const rosterLeave = isRosterLeaveOnDate(m, from);
        attendance.push({
          _id: `roster-${from}-${normName(m.name)}`,
          employeeName: m.name,
          staffRole: m.role || 'HR',
          branchName: m.branchName || '',
          userEmail: m.email || '',
          date: from,
          checkIn: '',
          checkOut: '',
          workStartTime: null,
          workEndTime: null,
          loginLocation: null,
          loginAddress: '',
          loginTime: null,
          logoutLocation: null,
          logoutAddress: '',
          logoutTime: null,
          breakMinutesTotal: 0,
          calculatedWorkingMinutes: 0,
          durationText: '—',
          sessionStatus: (approvedLeave || rosterLeave) ? 'On Leave' : 'Not Started',
          leaveInfo: leaveForDay
        });
      }
    }

    const refDate = from === to ? from : today;
    const refRows = attendance.filter((r) => r.date === refDate);
    const onLeaveNames = new Set([
      ...leaves
        .filter((l) => l.status === 'approved' && l.leaveFrom && l.leaveFrom <= refDate && refDate <= (l.leaveTo || l.leaveFrom))
        .map((l) => normName(l.requestedBy)),
      ...refRows
        .filter((r) => r.sessionStatus === 'On Leave')
        .map((r) => normName(r.employeeName))
    ]);
    const branches = [...new Set([
      ...scopedRoster.map((m) => m.branchName),
      ...attendance.map((r) => r.branchName),
      ...leaves.map((l) => l.branchName)
    ].map((b) => String(b || '').trim()).filter(Boolean))].sort();

    res.json({
      attendance,
      leaves,
      branches,
      summary: {
        dateFrom: from,
        dateTo: to,
        refDate,
        totalStaff: scopedRoster.length,
        loggedInNow: refRows.filter((r) => r.sessionStatus === 'In Progress').length,
        loggedOut: refRows.filter((r) => r.sessionStatus === 'Completed').length,
        logoutMissing: refRows.filter((r) => r.sessionStatus === 'Logout missing').length,
        notStarted: refRows.filter((r) => r.sessionStatus === 'Not Started').length,
        onLeaveToday: onLeaveNames.size,
        pendingLeaves: leaves.filter((l) => l.status === 'pending').length
      }
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Mark or update an HR staff member's leave status (HR TL for own team, Branch Head / Business Lead for own branch, Department Head / Admin for all)
router.post('/hr/staff-leave', async (req, res) => {
  try {
    const role = String(req.user?.role || '');
    const dept = String(req.user?.department || '').toLowerCase();
    const isHead = /\b(head|hod|director|founder|chief|admin)\b/i.test(role) || /admin|leadership/i.test(dept);
    const isBranchHead = isScopedBranchManager(req) || /branch\s*(manager|head)|business\s*lead/i.test(role) || Boolean(req.user?.isBranchManager);
    const isHrTl = isHrTeamLeadUser(req);

    if (isScopedHr(req) || (!isHead && !isBranchHead && !isHrTl)) {
      return res.status(403).json({ error: 'Only HR Team Lead, Branch Head, Business Lead, or Department Head can update HR leave status.' });
    }

    const {
      employeeName,
      status = 'on_leave',
      from,
      to,
      leaveType = 'Marked On Leave',
      reason = ''
    } = req.body || {};

    const cleanTargetName = String(employeeName || '').trim();
    if (!cleanTargetName) {
      return res.status(400).json({ error: 'Please select an HR staff member.' });
    }
    if (!['on_leave', 'working', 'relieved'].includes(status)) {
      return res.status(400).json({ error: 'Status must be on_leave, working, or relieved.' });
    }
    if (status === 'relieved' && !isHead && !isBranchHead) {
      return res.status(403).json({ error: 'Only a Department Head, Branch Head, Business Lead, or Admin can mark an HR as Relieved.' });
    }

    const today = todayStr();
    const leaveFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(from || '')) ? String(from) : today;
    const leaveTo = /^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) ? String(to) : leaveFrom;
    if (leaveTo < leaveFrom) {
      return res.status(400).json({ error: 'End date cannot be earlier than start date.' });
    }

    const [teamDoc, hrUser] = await Promise.all([
      TeamMember.findOne({ $and: [deptCodeQuery('DEP-HR-001'), { name: exactNameRx(cleanTargetName) }] }),
      User.findOne({ $and: [HR_STAFF, ACTIVE_USER, { name: exactNameRx(cleanTargetName) }] }).select('name role branch').lean()
    ]);

    if (!teamDoc && !hrUser) {
      return res.status(404).json({ error: 'HR staff member not found.' });
    }

    const targetName = teamDoc?.name || hrUser?.name || cleanTargetName;
    const targetRole = teamDoc?.role || hrUser?.role || 'HR';
    const targetBranch = teamDoc?.branchName || hrUser?.branch || '';

    if (!isHead) {
      if (isDeptHeadRole(targetRole)) {
        return res.status(403).json({ error: 'You cannot update a Department Head\'s leave status.' });
      }
      if (isBranchHead) {
        const mine = bClean(getBranchManagerBranch(req) || req.user?.branch || '');
        const theirs = bClean(targetBranch);
        if (mine && theirs && !(theirs.includes(mine) || mine.includes(theirs))) {
          return res.status(403).json({ error: 'Branch Heads and Business Leads can only update leave status for their own branch.' });
        }
      } else if (isHrTl) {
        const tlNames = await hrTeamScopeNames(req);
        const allow = new Set((tlNames || []).map(normName).filter(Boolean));
        if (!allow.has(normName(targetName))) {
          return res.status(403).json({ error: 'HR Team Leads can only update leave status for their own team members.' });
        }
      }
    }

    const actorName = req.user?.name || 'HR Lead';
    const includesToday = leaveFrom <= today && today <= leaveTo;

    if (status === 'on_leave') {
      const existing = await Approval.findOne({
        $and: [
          deptCodeQuery('DEP-HR-001'),
          { $or: [{ kind: /leave/i }, { title: /leave/i }] },
          { requestedBy: exactNameRx(targetName) },
          { status: { $in: ['pending', 'approved'] } },
          { leaveFrom: { $lte: leaveTo } },
          { $or: [{ leaveTo: { $gte: leaveFrom } }, { leaveTo: '' }, { leaveTo: null }] }
        ]
      }).sort({ createdAt: -1 });

      const cleanReason = String(reason || '').trim();
      const cleanType = String(leaveType || '').trim() || 'Marked On Leave';
      if (existing) {
        existing.status = 'approved';
        existing.leaveFrom = existing.leaveFrom && existing.leaveFrom < leaveFrom ? existing.leaveFrom : leaveFrom;
        existing.leaveTo = existing.leaveTo && existing.leaveTo > leaveTo ? existing.leaveTo : leaveTo;
        existing.leaveType = cleanType;
        if (cleanReason) existing.description = cleanReason;
        existing.decidedBy = actorName;
        existing.decidedAt = new Date();
        await existing.save();
      } else {
        await Approval.create({
          title: `${cleanType} (${targetName})`,
          description: cleanReason || `Marked on leave by ${actorName}`,
          kind: 'Leave',
          departmentCode: 'DEP-HR-001',
          branchName: targetBranch,
          requestedBy: targetName,
          requesterRole: targetRole,
          leaveFrom,
          leaveTo,
          leaveType: cleanType,
          status: 'approved',
          decidedBy: actorName,
          decidedAt: new Date()
        });
      }

      if (includesToday && teamDoc) {
        teamDoc.available = false;
        teamDoc.unavailableOn = today; // today only — next day resets automatically
        await teamDoc.save();
      }

      pushNotification({
        audience: 'hr',
        recipientName: targetName,
        type: 'approval',
        title: `Marked On Leave (${leaveFrom}${leaveTo !== leaveFrom ? ` → ${leaveTo}` : ''})`,
        message: `${cleanType}${cleanReason ? ` · ${cleanReason}` : ''} — updated by ${actorName}`,
        createdBy: actorName
      }).catch(() => {});
    } else if (status === 'relieved') {
      await User.updateMany(
        { $and: [HR_STAFF, { name: exactNameRx(targetName) }] },
        { $set: { status: 'Relieved' } }
      );
      if (teamDoc) {
        teamDoc.available = false;
        teamDoc.unavailableOn = 'relieved';
        await teamDoc.save();
      }
      invalidateStaffNames();
      hrTeamCache.clear();
    } else {
      const overlapping = await Approval.find({
        $and: [
          deptCodeQuery('DEP-HR-001'),
          { $or: [{ kind: /leave/i }, { title: /leave/i }] },
          { requestedBy: exactNameRx(targetName) },
          { status: { $in: ['pending', 'approved'] } },
          { leaveFrom: { $lte: leaveTo } },
          { $or: [{ leaveTo: { $gte: leaveFrom } }, { leaveTo: '' }, { leaveTo: null }] }
        ]
      });

      const cleanReason = String(reason || '').trim();
      for (const doc of overlapping) {
        doc.status = 'rejected';
        doc.decidedBy = actorName;
        doc.decidedAt = new Date();
        if (cleanReason) doc.description = cleanReason;
        await doc.save();
      }

      if (includesToday && teamDoc && teamDoc.available === false) {
        teamDoc.available = true;
        teamDoc.unavailableOn = '';
        await teamDoc.save();
      }
    }

    clearHrDashboardCache();
    res.json({ ok: true, employeeName: targetName, status, leaveFrom, leaveTo });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.patch('/leadership/team/:id/shift', async (req, res) => {
  try {
    const { shift, weeklySchedule, monthlySchedule, monthKey, monthDays, available, name, editorRole } = req.body || {};
    const updateData = {};
    if (shift !== undefined) updateData.shift = shift;
    if (weeklySchedule !== undefined) updateData.weeklySchedule = weeklySchedule;
    if (available !== undefined) {
      updateData.available = available;
      // Manual "On Leave" toggle is for today only
      updateData.unavailableOn = available === false ? todayStr() : '';
    }

    let target = null;
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      target = await TeamMember.findById(req.params.id);
    }
    if (!target && name) {
      target = await TeamMember.findOne({ name: exactNameRx(name) });
    }
    if (!target) return res.status(404).json({ error: 'Team member not found — staff appear here once Admin creates their account.' });

    // Handle month-wise roster update
    if (monthKey && monthDays) {
      const curMonthly = (target.monthlySchedule && typeof target.monthlySchedule === 'object') ? { ...target.monthlySchedule } : {};
      curMonthly[monthKey] = monthDays;
      updateData.monthlySchedule = curMonthly;
    } else if (monthlySchedule !== undefined) {
      updateData.monthlySchedule = monthlySchedule;
    }

    // HR & managers' weekly/monthly roster is set by the HR Department Head, Branch Head / Business Lead, HR Team Lead, or Admin / Leadership
    if (/^(DEP-HR-001|HR|LEAD)?$/i.test(String(target.departmentCode || ''))) {
      const role = String(req.user?.role || '');
      const dept = String(req.user?.department || '').toLowerCase();
      const isHead = /\b(head|hod|director|founder|chief|admin)\b/i.test(role) || /admin|leadership/i.test(dept);
      const isBranchHead = isScopedBranchManager(req) || /branch\s*(manager|head)|business\s*lead/i.test(role) || Boolean(req.user?.isBranchManager);
      const isHrTl = isHrTeamLeadUser(req);

      if (!isHead && !isBranchHead && !isHrTl) {
        return res.status(403).json({ error: 'The roster can only be updated by the HR Department Head, Branch Head, Business Lead, or HR Team Lead.' });
      }
      if (!isHead && isDeptHeadRole(target.role)) {
        return res.status(403).json({ error: 'Only a Department Head or Admin can update a Department Head\'s roster.' });
      }
      if (isBranchHead && !isHead) {
        const mine = bClean(getBranchManagerBranch(req) || req.user?.branch || '');
        const theirs = bClean(target.branchName || '');
        if (mine && theirs && !(theirs.includes(mine) || mine.includes(theirs))) {
          return res.status(403).json({ error: 'Branch Heads and Business Leads can only update the roster of their own branch.' });
        }
      } else if (isHrTl && !isHead && !isBranchHead) {
        const tlNames = await hrTeamScopeNames(req);
        const allow = new Set((tlNames || []).map(normName).filter(Boolean));
        if (!allow.has(normName(target.name))) {
          return res.status(403).json({ error: 'HR Team Leads can only update the roster of their own team.' });
        }
      }
    }

    // Training department roster permission check:
    // All training department rosters are updated by Head of Trainer only
    if (target.departmentCode === 'ACAD') {
      const requesterRole = editorRole || req.user?.trainerRole || req.user?.role;
      const isAuthorized = !requesterRole || /head|admin|leadership|director|chief/i.test(requesterRole);
      if (!isAuthorized) {
        return res.status(403).json({ error: 'All training rosters can only be updated by the Head of Trainer.' });
      }
    }

    const updated = await TeamMember.findByIdAndUpdate(target._id, updateData, { new: true });

    // Synchronize shift and active status with Trainer model if exists
    if (updated && updated.departmentCode === 'ACAD') {
      const trainerPatch = {};
      if (shift !== undefined) trainerPatch.shift = shift;
      if (available !== undefined) trainerPatch.active = available;
      if (Object.keys(trainerPatch).length > 0) {
        await Trainer.findOneAndUpdate({ trainerName: exactNameRx(updated.name) }, { $set: trainerPatch });
      }
    }

    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Daily team tasks (Head of HR → counsellors). The assignee is notified.
router.get('/leadership/tasks', async (req, res) => {
  try {
    const query = { date: req.query.date || todayStr() };
    if (req.query.departmentCode) Object.assign(query, deptCodeQuery(req.query.departmentCode));
    if (req.query.assignedTo) query.assignedTo = exactNameRx(req.query.assignedTo);
    res.json(await TeamTask.find(query).sort({ createdAt: -1 }).lean());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/leadership/tasks', async (req, res) => {
  try {
    const { title, assignedTo, dueTime = '', priority = 'medium', departmentCode = 'DEP-HR-001' } = req.body || {};
    if (!String(title || '').trim() || !String(assignedTo || '').trim()) return res.status(400).json({ error: 'Task title and owner are required' });
    const task = await TeamTask.create({
      title: String(title).trim(), assignedTo: String(assignedTo).trim(), dueTime, priority, departmentCode,
      date: todayStr(), createdBy: req.user?.name || ''
    });
    const audience = AUDIENCE_BY_DEPT_CODE[departmentCode];
    if (audience) {
      await pushNotification({
        audience, recipientName: task.assignedTo, type: 'task',
        title: `New task: ${task.title}`,
        message: [task.dueTime, `${task.priority} priority`, task.createdBy && `from ${task.createdBy}`].filter(Boolean).join(' · '),
        createdBy: task.createdBy
      });
    }
    res.status(201).json(task);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.patch('/leadership/tasks/:id', async (req, res) => {
  try {
    const { status } = req.body || {};
    if (!['not-started', 'in-progress', 'completed', 'delayed'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    const updated = await TeamTask.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Task not found' });
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/leadership/tasks/:id', async (req, res) => {
  try {
    await TeamTask.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Attendance
// Academy runs on IST: a UTC date would roll back to "yesterday" before 5:30 AM IST
function todayStr() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

router.get('/leadership/attendance/branch/:branchName', async (req, res) => {
  try {
    const isBM = isScopedBranchManager(req);
    const branchName = isBM ? req.user.branch : req.params.branchName;
    const date = todayStr();
    const cleanB = branchShort(branchName);
    const bRx = new RegExp(escapeRegex(cleanB), 'i');
    let team = await TeamMember.find({ branchName: bRx });
    let existing = await Attendance.find({ branchName: bRx, date });
    if (isBM) {
      const heads = await deptHeadNameSet();
      team = team.filter((m) => !isDeptHeadRole(m.role) && !heads.has(normName(m.name)));
      existing = existing.filter((r) => !heads.has(normName(r.employeeName)));
    }
    const byName = {};
    existing.forEach((r) => { byName[r.employeeName] = r; });
    const rows = team.map((m) => byName[m.name] || { branchName, employeeName: m.name, date, status: 'absent', checkIn: null, checkOut: null, hoursWorked: 0 });
    res.json({
      date,
      total: rows.length,
      present: rows.filter((r) => r.status === 'in' || r.status === 'break').length,
      rows
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/leadership/attendance/org-summary', async (req, res) => {
  try {
    const date = todayStr();
    const team = await TeamMember.find();
    const existing = await Attendance.find({ date });
    const byKey = {};
    existing.forEach((r) => { byKey[`${r.branchName}::${r.employeeName}`] = r; });
    let present = 0;
    let absent = 0;
    team.forEach((m) => {
      const rec = byKey[`${m.branchName}::${m.name}`];
      if (rec && (rec.status === 'in' || rec.status === 'break')) present += 1;
      else absent += 1;
    });
    res.json({ date, total: team.length, present, absent, attendanceRate: team.length ? Math.round((present / team.length) * 100) : 0 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/leadership/attendance/by-branch', async (req, res) => {
  try {
    const date = todayStr();
    const [team, existing] = await Promise.all([TeamMember.find(), Attendance.find({ date })]);
    const byKey = {};
    existing.forEach((r) => { byKey[`${r.branchName}::${r.employeeName}`] = r; });
    const byBranch = {};
    team.forEach((m) => {
      const key = m.branchName || 'Unassigned';
      if (!byBranch[key]) byBranch[key] = { branchName: key, total: 0, present: 0, absent: 0 };
      byBranch[key].total += 1;
      const rec = byKey[`${m.branchName}::${m.name}`];
      if (rec && (rec.status === 'in' || rec.status === 'break')) byBranch[key].present += 1;
      else byBranch[key].absent += 1;
    });
    const rows = Object.values(byBranch).map((r) => ({ ...r, rate: r.total ? Math.round((r.present / r.total) * 100) : 0 }));
    res.json({ date, rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/leadership/attendance/clock-in', async (req, res) => {
  try {
    const { employeeName } = req.body;
    const branchName = isScopedBranchManager(req) ? req.user.branch : req.body.branchName;
    const date = todayStr();
    const checkIn = new Date(Date.now() + 330 * 60000).toISOString().slice(11, 16); // IST wall-clock HH:MM, independent of server TZ
    const updated = await Attendance.findOneAndUpdate(
      { branchName, employeeName, date },
      { branchName, employeeName, date, checkIn, status: 'in' },
      { upsert: true, new: true }
    );
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/leadership/attendance/clock-out', async (req, res) => {
  try {
    const { employeeName } = req.body;
    const branchName = isScopedBranchManager(req) ? req.user.branch : req.body.branchName;
    const date = todayStr();
    const record = await Attendance.findOne({ branchName, employeeName, date });
    const checkOut = new Date(Date.now() + 330 * 60000).toISOString().slice(11, 16); // IST wall-clock HH:MM, independent of server TZ
    let hoursWorked = 0;
    if (record && record.checkIn) {
      const [inH, inM] = record.checkIn.split(':').map(Number);
      const [outH, outM] = checkOut.split(':').map(Number);
      hoursWorked = Math.max(0, Math.round((outH * 60 + outM - (inH * 60 + inM)) / 6) / 10);
    }
    const updated = await Attendance.findOneAndUpdate(
      { branchName, employeeName, date },
      { branchName, employeeName, date, checkOut, status: 'out', hoursWorked },
      { upsert: true, new: true }
    );
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/leadership/attendance/break', async (req, res) => {
  try {
    const { employeeName, onBreak } = req.body;
    const branchName = isScopedBranchManager(req) ? req.user.branch : req.body.branchName;
    const date = todayStr();
    const updated = await Attendance.findOneAndUpdate(
      { branchName, employeeName, date },
      { branchName, employeeName, date, status: onBreak ? 'break' : 'in' },
      { upsert: true, new: true }
    );
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- Counsellor call log (daily call counts for the HR dashboard & closure) ----
router.post('/calls/log', async (req, res) => {
  try {
    const { leadId = '', leadName = '', outcome = '', durationSeconds = 0, callSid = '' } = req.body || {};
    const counselorName = String(req.user?.name || req.body?.counselorName || '').trim();
    if (!counselorName) return res.status(400).json({ error: 'No counsellor on this login' });
    const doc = await CallLog.create({
      counselorName, date: todayStr(), leadId: String(leadId), leadName, outcome,
      durationSeconds: Number(durationSeconds) || 0, connected: Boolean(outcome) && outcome !== 'Not Reachable', callSid
    });
    res.status(201).json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/calls/log', async (req, res) => {
  try {
    const date = req.query.date || todayStr();
    const isLead = ['admin', 'leadership'].includes(req.user?.department);
    const name = isLead && req.query.counselorName ? String(req.query.counselorName) : String(req.user?.name || '');
    const query = { date };
    const role = String(req.user?.role || '');
    if (req.query.scope === 'desk' && req.hrTeamNames) {
      // HR Team Lead: own + team calls
      query.counselorName = { $in: req.hrTeamNames.map((n) => counselorNameRx(n)) };
    } else if (req.query.scope === 'desk' && isScopedBranchManager(req)) {
      // Branch Head: calls of the HR staff in their branch
      const bRx = new RegExp(escapeRegex(getBranchManagerBranch(req)), 'i');
      const staff = (await User.find({ $and: [HR_STAFF, { branch: bRx }, ACTIVE_USER] }).select('name role').lean())
        .filter((u) => !isDeptHeadRole(u.role));
      query.counselorName = { $in: [req.user?.name, ...staff.map((u) => u.name)].filter(Boolean).map((n) => exactNameRx(n)) };
    } else if (req.query.scope === 'desk' && (isLead || isHrLeaderUser(req) || /admin/i.test(role))) {
      // HR Department Head / Admin: every counsellor's calls
    } else if (!(isLead && req.query.counselorName === 'all')) query.counselorName = new RegExp(`^${escapeRegex(name.trim())}$`, 'i');
    const list = await CallLog.find(query).sort({ createdAt: -1 }).limit(500).lean();
    res.json({ date, calls: list.length, connected: list.filter((c) => c.connected).length, list });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Self attendance for the signed-in staff member (HR dashboard clock-in / break /
// end-of-day). Writes the same Attendance rows Leadership's branch view reads.
// TeamMember name → { name, branchName } changes rarely; cache it so every
// attendance call doesn't run a case-insensitive regex scan over TeamMember.
const selfMemberCache = new Map(); // lowercased name → { at, member }
async function selfAttendanceKey(req) {
  const employeeName = String(req.user?.name || '').trim();
  let member = null;
  if (employeeName) {
    const key = employeeName.toLowerCase();
    const hit = selfMemberCache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60000) member = hit.member;
    else {
      member = await TeamMember.findOne({ name: employeeName }).select('name branchName').lean()
        || await TeamMember.findOne({ name: new RegExp(`^${escapeRegex(employeeName)}$`, 'i') }).select('name branchName').lean();
      selfMemberCache.set(key, { at: Date.now(), member });
    }
  }
  return {
    employeeName: member?.name || employeeName,
    branchName: member?.branchName || String(req.body?.branchName || req.query?.branchName || req.user?.branch || '').trim() || 'Unassigned'
  };
}
const attendanceView = (r) => {
  if (!r) return null;
  const o = r.toObject ? r.toObject() : { ...r };
  const running = o.breakStartedAt ? Math.max(0, Math.round((Date.now() - new Date(o.breakStartedAt).getTime()) / 60000)) : 0;
  const totalBreakMins = (o.breakMinutes || 0) + running;

  let calculatedWorkingMinutes = o.workingMinutes || 0;
  const isOngoing = o.workStartTime && (o.sessionStatus === 'In Progress' || o.status === 'in' || o.status === 'break') && !o.workEndTime;
  
  if (isOngoing) {
    const elapsed = Math.max(0, Math.round((Date.now() - new Date(o.workStartTime).getTime()) / 60000));
    calculatedWorkingMinutes = Math.max(0, elapsed - totalBreakMins);
  } else if (o.workStartTime && o.workEndTime) {
    const elapsed = Math.max(0, Math.round((new Date(o.workEndTime).getTime() - new Date(o.workStartTime).getTime()) / 60000));
    calculatedWorkingMinutes = Math.max(0, elapsed - (o.breakMinutes || 0));
  }

  const hours = Math.floor(calculatedWorkingMinutes / 60);
  const mins = calculatedWorkingMinutes % 60;
  const durationText = `${hours} hr${hours === 1 ? '' : 's'} ${mins} min${mins === 1 ? '' : 's'}`;

  // Session status determination
  let sessionStatus = o.sessionStatus || 'Not Started';
  if (!o.workStartTime && (!o.checkIn || o.status === 'absent')) {
    sessionStatus = 'Not Started';
  } else if (o.workEndTime || o.status === 'out') {
    sessionStatus = 'Completed';
  } else if (o.workStartTime) {
    sessionStatus = 'In Progress';
  }

  return { 
    ...o, 
    breakEndsAt: o.breakStartedAt && o.breakPlannedMins ? new Date(new Date(o.breakStartedAt).getTime() + o.breakPlannedMins * 60000) : null,
    breakMinutesTotal: totalBreakMins,
    calculatedWorkingMinutes,
    durationText,
    sessionStatus
  };
};

// Today's attendance row for one person. Tries the exact name first (served by the
// { date, employeeName } index), and only falls back to the slower
// case/whitespace-insensitive match when the stored name is spelled differently.
async function findTodayAttendance(employeeName, branchName, date, { lean = false } = {}) {
  const run = (q) => (lean ? Attendance.findOne(q).lean() : Attendance.findOne(q));
  return (await run({ date, employeeName }))
    || (await run({ date, employeeName: exactNameRx(employeeName) }));
}

router.get('/attendance/me', async (req, res) => {
  try {
    const { employeeName, branchName } = await selfAttendanceKey(req);
    if (!employeeName) return res.status(400).json({ error: 'No staff name on this login' });
    const date = todayStr();
    const rec = await findTodayAttendance(employeeName, branchName, date, { lean: true });
    res.json(attendanceView(rec) || { 
      employeeName, 
      branchName, 
      date, 
      status: 'absent', 
      sessionStatus: 'Not Started', 
      workStartTime: null, 
      workEndTime: null, 
      workingMinutes: 0, 
      hoursWorked: 0,
      breakMinutes: 0, 
      breakMinutesTotal: 0,
      durationText: '0 hrs 0 mins'
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Core of self attendance — used by the dashboard buttons and by the automatic
// login / logout attendance of training staff (Trainer, TL, Manager, Head)
async function applySelfAttendance(req, action, source = '') {
    const { employeeName, branchName } = await selfAttendanceKey(req);
    if (!employeeName) throw Object.assign(new Error('No staff name on this login'), { status: 400 });
    const date = todayStr();
    const now = new Date();
    const hhmmFormatted = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
    const hhmm = now.toTimeString().slice(0, 5);

    let rec = await findTodayAttendance(employeeName, branchName, date);
    if (!rec) {
      rec = new Attendance({ 
        employeeName, 
        branchName, 
        date, 
        department: req.user?.department || 'hr',
        userEmail: req.user?.email || '',
        sessionStatus: 'Not Started'
      });
    }

    const closeBreak = (how = 'button') => {
      if (rec.breakStartedAt) {
        const mins = Math.max(0, Math.round((now - new Date(rec.breakStartedAt)) / 60000));
        rec.breakMinutes = (rec.breakMinutes || 0) + mins;
        rec.breakLog = [...(rec.breakLog || []), { type: rec.breakType || 'Break', start: rec.breakStartedAt, end: now, minutes: mins, source: how }];
        rec.breakStartedAt = null;
        rec.breakType = '';
        rec.breakPlannedMins = 0;
      }
    };

    if (action === 'start_work' || action === 'start') {
      // Prevent duplicate start timestamps: do not overwrite workStartTime if already recorded
      if (!rec.workStartTime) {
        rec.workStartTime = now;
      }
      // Re-opening a day that was closed earlier (e.g. logged out at lunch):
      // keep the first start time, count the time away as break, clear the close
      if (rec.workEndTime && rec.sessionStatus === 'Completed') {
        const awayMins = Math.max(0, Math.round((now - new Date(rec.workEndTime)) / 60000));
        rec.breakMinutes = (rec.breakMinutes || 0) + awayMins;
        rec.workEndTime = null;
        rec.checkOut = '';
      }
      if (!rec.checkIn) {
        rec.checkIn = hhmmFormatted;
      }
      rec.sessionStatus = 'In Progress';
      if (rec.status !== 'break') rec.status = 'in';
      rec.department = req.user?.department || 'hr';
      rec.userEmail = req.user?.email || '';
      if (source && !rec.startSource) rec.startSource = source;

      // Geolocation tracking on login / start work
      if (req.body?.location) {
        rec.loginLocation = req.body.location;
        if (req.body.location.address) rec.loginAddress = req.body.location.address;
      }
      if (req.body?.address && !rec.loginAddress) {
        rec.loginAddress = req.body.address;
      }
      if (!rec.loginTime) {
        rec.loginTime = now;
      }
    } else if (action === 'close_work' || action === 'close' || action === 'out') {
      closeBreak('close');
      // Record logout time (the latest close wins — a re-opened day closes again later)
      rec.workEndTime = now;
      rec.checkOut = hhmmFormatted;
      rec.sessionStatus = 'Completed';
      rec.status = 'out';
      if (source) rec.endSource = source;

      // Geolocation tracking on logout / close work
      if (req.body?.location) {
        rec.logoutLocation = req.body.location;
        if (req.body.location.address) rec.logoutAddress = req.body.location.address;
      }
      if (req.body?.address) {
        rec.logoutAddress = req.body.address;
      }
      rec.logoutTime = now;

      if (rec.workStartTime) {
        const diffMins = Math.max(0, Math.round((new Date(rec.workEndTime).getTime() - new Date(rec.workStartTime).getTime()) / 60000));
        const netMins = Math.max(0, diffMins - (rec.breakMinutes || 0));
        rec.workingMinutes = netMins;
        rec.hoursWorked = Math.round((netMins / 60) * 10) / 10;
      } else {
        rec.workingMinutes = 0;
        rec.hoursWorked = 0;
      }
    } else if (action === 'update_location') {
      const loc = req.body?.location;
      if (loc) {
        const isClosed = rec.sessionStatus === 'Completed' || (rec.workEndTime && !rec.workStartTime);
        if (isClosed) {
          rec.logoutLocation = loc;
          if (loc.address) rec.logoutAddress = loc.address;
          if (!rec.logoutTime) rec.logoutTime = now;
        } else {
          rec.loginLocation = loc;
          if (loc.address) rec.loginAddress = loc.address;
          if (!rec.loginTime) rec.loginTime = now;
        }
      }
      if (req.body?.address) {
        const isClosed = rec.sessionStatus === 'Completed' || (rec.workEndTime && !rec.workStartTime);
        if (isClosed) rec.logoutAddress = req.body.address;
        else rec.loginAddress = req.body.address;
      }
    } else if (action === 'in') {
      if (!rec.workStartTime) {
        rec.workStartTime = now;
        rec.checkIn = hhmmFormatted;
        rec.sessionStatus = 'In Progress';
      }
      if (rec.status !== 'break') rec.status = 'in';
    } else if (action === 'break') {
      if (!rec.breakStartedAt) {
        rec.breakStartedAt = now;
        rec.breakType = String(req.body?.breakType || 'Break').trim().slice(0, 40) || 'Break';
        const planned = Math.round(Number(req.body?.plannedMins) || 0);
        rec.breakPlannedMins = Math.min(120, Math.max(0, planned));
      }
      rec.status = 'break';
    } else if (action === 'resume') {
      closeBreak('button');
      rec.status = rec.workEndTime ? 'out' : 'in';
    } else if (action === 'break_backdate') {
      // "I was away from 1:05 — that was a break": record it after the fact
      if (rec.breakStartedAt) throw Object.assign(new Error('A break is already running.'), { status: 400 });
      let from = new Date(req.body?.from);
      if (isNaN(from.getTime()) || from >= now) throw Object.assign(new Error('Invalid break start time.'), { status: 400 });
      if (now - from > 4 * 3600000) throw Object.assign(new Error('Only breaks within the last 4 hours can be added.'), { status: 400 });
      if (from.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) !== date) throw Object.assign(new Error('Only today\'s breaks can be added.'), { status: 400 });
      // Never overlap a break already recorded, nor count time before the day started
      const lastEnd = (rec.breakLog || []).reduce((m, b) => (b.end && new Date(b.end) > m ? new Date(b.end) : m), new Date(0));
      if (lastEnd > from) from = lastEnd;
      if (rec.workStartTime && new Date(rec.workStartTime) > from) from = new Date(rec.workStartTime);
      const mins = Math.max(0, Math.round((now - from) / 60000));
      if (mins >= 1) {
        rec.breakMinutes = (rec.breakMinutes || 0) + mins;
        rec.breakLog = [...(rec.breakLog || []), { type: String(req.body?.breakType || 'Break').trim().slice(0, 40) || 'Break', start: from, end: now, minutes: mins, source: 'away' }];
      }
      if (rec.status === 'break') rec.status = rec.workEndTime ? 'out' : 'in';
    }

    if (req.user?.department === 'training' || req.user?.trainerRole) {
      rec.staffRole = req.user?.trainerRole || rec.staffRole || 'trainer';
      if (req.user?.trainerId) rec.trainerId = String(req.user.trainerId);
    }
    await rec.save();
    return rec;
}

router.post('/attendance/me', async (req, res) => {
  try {
    const { action } = req.body || {}; // 'start_work' | 'start' | 'close_work' | 'close' | 'in' | 'break' | 'resume' | 'out' | 'update_location'
    const validActions = ['start_work', 'start', 'close_work', 'close', 'in', 'break', 'resume', 'break_backdate', 'out', 'update_location'];
    if (!validActions.includes(action)) return res.status(400).json({ error: 'Invalid action' });
    const rec = await applySelfAttendance(req, action, 'manual');
    res.json(attendanceView(rec));
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
});

// ---- HR record ownership ----
// A counsellor (department 'hr') only sees and changes their own leads and
// students; Admin / Leadership see everyone's. Names are compared whole
// (case / spacing ignored) so "Ram" never matches "Ramesh".
const normName = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
const exactNameRx = (v) => new RegExp(`^\\s*${escapeRegex(String(v || '').trim()).replace(/\s+/g, '\\s+')}\\s*$`, 'i');
const ACTIVE_USER = { status: { $not: /inactive|disabled|suspended|relieved/i } };
const HR_STAFF = { $or: [{ role: /\bhr\b|counsel/i }, { department: /counsel|admission|^hr$/i }] };
const bClean = (v) => String(v || '').toLowerCase().replace(/\s*(branch|\(.*\)|hq)\b/gi, '').replace(/[^a-z0-9]/g, '');

// ---- Staff name registry (for safe loose name + branch matching) ----
// Only active HR / Counselling / Admission staff are indexed here (never
// students or trainers, so a student or trainer named "Pavithra" never blocks
// HR counsellor "Pavithra N"). When two HR staff share a short name across
// different branches, records matching the short name are disambiguated by
// their branch.
let staffNameCache = { at: 0, loaded: false, staff: [], branches: BRANCH_MASTER, loading: null };
const STAFF_NAME_TTL = 2 * 60 * 1000;
const normStaffName = (v) => String(v || '').replace(/[.\-_]+/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();

const resolveStaffBranchKey = (v, branches = staffNameCache.branches) => {
  const s = String(v || '').trim();
  if (!s || /^not\s*mentioned$/i.test(s)) return '';
  if (Array.isArray(branches) && branches.length) {
    const matched = matchBranch(s, branches);
    if (matched) return bClean(matched.name);
  }
  return bClean(s);
};

const findSelfBranch = (selfNorm, explicitBranch = '') => {
  if (resolveStaffBranchKey(explicitBranch)) return explicitBranch;
  const selfCompact = String(selfNorm || '').replace(/\s+/g, '');
  const found = staffNameCache.staff.find((s) => s.compact === selfCompact && s.branch);
  return found ? found.branch : '';
};

const branchMatchRx = (branch) => {
  const s = String(branch || '').trim();
  if (!s || /^not\s*mentioned$/i.test(s)) return null;
  const branches = staffNameCache.branches || BRANCH_MASTER;
  const matched = matchBranch(s, branches);
  const terms = new Set();
  if (matched) {
    if (matched.name) terms.add(matched.name);
    if (matched.code) {
      terms.add(matched.code);
      const codeSuffix = String(matched.code).split('-')[1];
      if (codeSuffix && codeSuffix.length >= 2) terms.add(codeSuffix);
    }
    if (matched.city) terms.add(matched.city);
    (matched.aliases || []).forEach((a) => { if (a) terms.add(a); });
  }
  const shortVal = branchShort(s);
  if (shortVal) terms.add(shortVal);
  const cleanTerms = Array.from(terms).map((t) => String(t).trim()).filter((t) => t.length >= 2);
  if (!cleanTerms.length) return null;
  const joined = cleanTerms.map(escapeRegex).join('|');
  return new RegExp(`(^|[^a-z0-9])(${joined})([^a-z0-9]|$)`, 'i');
};

function refreshStaffNames() {
  if (staffNameCache.loading) return staffNameCache.loading;
  staffNameCache.loading = Promise.all([
    // HR staff plus Branch Heads / Business Leads: they own leads and students
    // too, so their names must block look-alike matches (Sindhu ≠ Sindhuja)
    User.find({ $and: [{ $or: [HR_STAFF, { role: /branch\s*(head|manager)|branch\s*hr\s*head|business\s*(lead|head)/i }] }, ACTIVE_USER] }).select('name branch role department').lean(),
    branchList().catch(() => BRANCH_MASTER),
    // Every active staff member (any role / department) — used only to stop a
    // short form like "Sindhu" being read as someone else's name ("Sindhuja")
    User.find({ $and: [ACTIVE_USER, { role: { $not: /student|scholar/i } }, { department: { $not: /student/i } }] }).select('name').lean()
  ])
    .then(([rows, branches, everyone]) => {
      // firstOwners: first name → whose first name it is (compact full names);
      // names: every staff name's words (to spot "Priyanka" inside "Bhanu Priyanka")
      const people = { full: new Set(), first: new Set(), firstOwners: new Map(), names: [] };
      (everyone || []).forEach((u) => {
        const n = normStaffName(u.name);
        if (!n) return;
        const compact = n.replace(/\s+/g, '');
        const words = n.split(' ').filter(Boolean);
        people.full.add(compact);
        people.first.add(words[0]);
        if (!people.firstOwners.has(words[0])) people.firstOwners.set(words[0], new Set());
        people.firstOwners.get(words[0]).add(compact);
        people.names.push({ compact, words });
      });
      const branchDocs = Array.isArray(branches) && branches.length ? branches : BRANCH_MASTER;
      const seen = new Set();
      const staff = [];
      rows.forEach((r) => {
        const norm = normStaffName(r.name);
        if (!norm) return;
        const bKey = resolveStaffBranchKey(r.branch, branchDocs);
        const dedupKey = `${norm.replace(/\s+/g, '')}::${bKey}`;
        if (seen.has(dedupKey)) return;
        seen.add(dedupKey);
        staff.push({
          raw: String(r.name || '').trim(),
          norm,
          compact: norm.replace(/\s+/g, ''),
          words: norm.split(' ').filter(Boolean),
          branch: String(r.branch || '').trim(),
          branchKey: bKey
        });
      });
      // Full names of people who can own leads / admissions (HR, Branch Heads, Business Leads)
      const ownerFull = new Set(staff.map((x) => x.compact));
      staffNameCache = { at: Date.now(), loaded: true, staff, people, ownerFull, branches: branchDocs, loading: null };
    })
    .catch(() => { staffNameCache.loading = null; });
  return staffNameCache.loading;
}
async function ensureStaffNamesLoaded() {
  if (!staffNameCache.loaded || Date.now() - staffNameCache.at > STAFF_NAME_TTL) {
    await refreshStaffNames();
  }
}
const invalidateStaffNames = () => { staffNameCache.at = 0; refreshStaffNames(); };
refreshStaffNames();

// Check whether any OTHER HR staff member owns a loose token:
//   'free'   — nobody else in HR shares it (safe without branch check)
//   'branch' — another HR shares it ONLY in a DIFFERENT branch (detect by branch)
//   'taken'  — shared in the same branch or branch unknown → stay strict
function looseTokenScope(token, self, kind, selfBranch = '') {
  if (Date.now() - staffNameCache.at > STAFF_NAME_TTL) refreshStaffNames();
  if (!staffNameCache.loaded) return 'taken';
  const t = normStaffName(token);
  const selfNorm = normStaffName(self);
  const meCompact = selfNorm.replace(/\s+/g, '');
  const effBranch = findSelfBranch(selfNorm, selfBranch);
  const myBranchKey = resolveStaffBranchKey(effBranch);

  // One word of a longer name ("Priyanka" from "Bhanu Priyanka") is never borrowed
  // when it is another staff member's own full name or first name ("Priyanka",
  // "Priyanka S") — those records belong to that person, whatever the branch.
  if (kind === 'word' && staffNameCache.people) {
    const tc = t.replace(/\s+/g, '');
    if (tc !== meCompact && staffNameCache.people.full.has(tc)) return 'taken';
    const owners = staffNameCache.people.firstOwners?.get(t);
    if (owners && [...owners].some((c) => c !== meCompact)) return 'taken';
  }
  // A short form that is ANOTHER HR / Branch Head / Business Lead's own name ("Sindhu",
  // "Sindhu R"'s first name) belongs to that person — never borrow it, whatever their branch.
  // Only people who can own leads / admissions count: a trainer or Training head named
  // "Pavithra" never admits students, so records saying "Pavithra" stay HR "Pavithra N"'s.
  if (kind !== 'word' && staffNameCache.people) {
    const tc = t.replace(/\s+/g, '');
    const ownerFull = staffNameCache.ownerFull || staffNameCache.people.full;
    const selfFirst = selfNorm.split(' ')[0];
    const isSelf = tc === meCompact || (kind === 'first' && t === selfFirst && !ownerFull.has(tc));
    // Two people share the name ("Pavithra" and "Pavithra N"): when the one whose full
    // name it is works in another branch, records are given out by branch instead.
    const exactOwnerInOtherBranch = () => {
      const owners = staffNameCache.staff.filter((x) => x.compact === tc);
      return Boolean(myBranchKey && owners.length && owners.every((x) => x.branchKey && x.branchKey !== myBranchKey));
    };
    if (!isSelf && ownerFull.has(tc) && !exactOwnerInOtherBranch()) return 'taken';
    if (!isSelf && kind === 'prefix' && staffNameCache.people.first.has(t)) return 'taken';
    // A cut-off spelling that also starts another person's first name ("Sindh" →
    // Sindhu or Sindhuja?) is ambiguous: give it to nobody.
    if (kind === 'prefix') {
      const myFirst = selfNorm.split(' ')[0];
      for (const f of staffNameCache.people.first) if (f !== myFirst && f.startsWith(t)) return 'taken';
    }
  }
  const conflicts = staffNameCache.staff.filter((s) => {
    if (s.compact === meCompact) {
      return Boolean(myBranchKey && s.branchKey && s.branchKey !== myBranchKey);
    }
    if (kind === 'first') return s.words[0] === t;
    if (kind === 'word') return s.words.includes(t);
    return Boolean(s.words[0] && s.words[0].startsWith(t));
  });

  if (conflicts.length === 0) return 'free';
  // The short form IS another staff member's full name ("Sindhu" while matching
  // for "Sindhuja"): those records are theirs — never borrow them.
  if (kind !== 'word' && conflicts.some((s) => s.compact !== meCompact && s.compact === t.replace(/\s+/g, '')
    && (!myBranchKey || !s.branchKey || s.branchKey === myBranchKey))) return 'taken';
  if (!myBranchKey) return 'taken';
  const sameOrUnknown = conflicts.some((s) => !s.branchKey || s.branchKey === myBranchKey);
  return sameOrUnknown ? 'taken' : 'branch';
}

// Name-matching rules depend only on the name, the branch and the staff list, so
// they are worked out once per name and reused until the staff list reloads.
// (The HR scoreboard compares ~1,250 students × ~50 HRs × 3 fields; rebuilding
// the rules for every comparison froze the server for 40–100 s.)
const nameMemo = { at: -1, analyze: new Map(), match: new Map() };
const nameMemoFresh = () => {
  if (nameMemo.at !== staffNameCache.at || nameMemo.analyze.size > 20000 || nameMemo.match.size > 100000) {
    nameMemo.at = staffNameCache.at;
    nameMemo.analyze.clear();
    nameMemo.match.clear();
  }
  return nameMemo;
};
const analyzeCounselorName = (name, branch = '') => {
  const m = nameMemoFresh();
  const key = `${name}\u0001${branch}`;
  let hit = m.analyze.get(key);
  if (!hit) { hit = analyzeCounselorNameNow(name, branch); m.analyze.set(key, hit); }
  return hit;
};
const analyzeCounselorNameNow = (name, branch = '') => {
  const clean = String(name || '').replace(/[.\-_]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!clean) return { strictRx: /^$/, unconditionalRx: /^$/, branchScopedRx: null, strictIsBranchScoped: false, branchRx: null };
  const effBranch = findSelfBranch(clean.toLowerCase(), branch);
  const bRx = branchMatchRx(effBranch);
  const nameWords = clean.split(/\s+/).filter(Boolean);
  const firstName = nameWords[0];
  const sep = '[\\s.\\-_]*';

  const strictPattern = `^\\s*${nameWords.map(escapeRegex).join(sep)}\\s*$`;
  const strictRx = new RegExp(strictPattern, 'i');

  // Even a 1-word exact account name ("Pavithra") can collide with another HR ("Pavithra N")
  // in a different branch — detect by branch when possible.
  const strictIsBranchScoped = Boolean(
    bRx && nameWords.length === 1 && looseTokenScope(firstName, clean, 'first', effBranch) === 'branch'
  );

  const unconditionalParts = strictIsBranchScoped ? [] : [strictPattern];
  const branchScopedParts = strictIsBranchScoped ? [strictPattern] : [];

  const pushPart = (pattern, scope) => {
    if (scope === 'free') unconditionalParts.push(pattern);
    else if (scope === 'branch' && bRx) branchScopedParts.push(pattern);
  };

  if (firstName.length >= 3) {
    const scope = looseTokenScope(firstName, clean, 'first', effBranch);
    // "Priyanka <something>" is Priyanka's — unless the something is the rest of
    // another staff member's name that also has "Priyanka" in it ("Priyanka Bhanu"
    // = Bhanu Priyanka written the other way round).
    const selfCompact = clean.toLowerCase().replace(/\s+/g, '');
    const fLower = firstName.toLowerCase();
    const selfWords = new Set(nameWords.map((w) => w.toLowerCase()));
    const otherWords = new Set();
    (staffNameCache.people?.names || []).forEach((p) => {
      if (p.compact === selfCompact || p.words.length < 2 || !p.words.includes(fLower)) return;
      p.words.forEach((w) => { if (w !== fLower && w.length >= 2 && !selfWords.has(w)) otherWords.add(w); });
    });
    const guard = otherWords.size
      ? `(?![\\s\\S]*(^|[^a-z0-9])(${[...otherWords].map(escapeRegex).join('|')})([^a-z0-9]|$))`
      : '';
    pushPart(`^\\s*${escapeRegex(firstName)}${guard}(\\s+.*)?$`, scope);
  }
  if (nameWords.length === 1 && firstName.length > 4) {
    for (let len = firstName.length - 1; len >= 4; len--) {
      const pre = firstName.slice(0, len);
      const scope = looseTokenScope(pre, clean, 'prefix', effBranch);
      pushPart(`^\\s*${escapeRegex(pre)}\\s*$`, scope);
    }
  }
  if (nameWords.length > 1) {
    nameWords.forEach((w) => {
      if (w.length >= 3) {
        const scope = looseTokenScope(w, clean, 'word', effBranch);
        pushPart(`^\\s*${escapeRegex(w)}\\s*$`, scope);
      }
    });
  }

  return {
    strictRx,
    unconditionalRx: unconditionalParts.length ? new RegExp(unconditionalParts.join('|'), 'i') : null,
    branchScopedRx: branchScopedParts.length ? new RegExp(branchScopedParts.join('|'), 'i') : null,
    strictIsBranchScoped,
    branchRx: bRx
  };
};

const counselorNameRx = (name, branch = '') => {
  const { strictRx, unconditionalRx } = analyzeCounselorName(name, branch);
  return unconditionalRx || strictRx;
};

const isScopedHr = (req) => {
  const dept = String(req.user?.department || '').toLowerCase();
  const role = String(req.user?.role || '').toLowerCase();
  // Admins, Leadership, Managers, Team Leads and Heads are NEVER restricted as individual counsellors
  if (/admin|leadership|head|manager|lead|director|super admin|\btl\b/i.test(role) || /admin|leadership/i.test(dept)) {
    return false;
  }
  return dept === 'hr' || role === 'hr' || dept.includes('counsel') || dept.includes('admission');
};
// HR Team Lead / HR Department Head — read across counsellors (TL dashboards filter to their own team)
const isHrLeaderUser = (req) => {
  const role = String(req.user?.role || '');
  const dept = String(req.user?.department || '');
  // HR department under any name ("HR", "Admissions & Counseling", "Counselling"…)
  const hrDept = normalizeDept(dept, '') === 'hr';
  return (hrDept || /\bhr\b/i.test(role)) && /\btl\b|team\s*lead|\bhead\b|\bhod\b/i.test(role);
};
// HR Team Lead only (not the HR Department Head, not a Branch Head)
const isHrTeamLeadUser = (req) => Boolean(req.adminViewTl) || isHrLeaderUser(req)
  && !/\bhead\b|\bhod\b/i.test(String(req.user?.role || ''))
  && !isScopedBranchManager(req);
// The counsellors who report to this Team Lead ("Reports to" = managerName /
// managerId). With nobody assigned yet, the HR counsellors of their branch.
async function findHrTeam(me) {
  const myName = String(me?.name || '').trim();
  if (!myName) return { members: [], source: 'none' };
  const or = [{ managerName: exactNameRx(myName) }];
  if (me.id) or.push({ managerId: String(me.id) });
  const notLeader = { role: { $not: /\btl\b|team\s*lead|\bhead\b|\bhod\b|manager/i } };
  let users = await User.find({ $and: [{ $or: or }, HR_STAFF, ACTIVE_USER] }).select('name branch role email').lean();
  let source = 'assigned';
  // A Team Lead only ever sees their own branch, like the Branch Head: HRs of
  // another branch who were set to "report to" them are left out.
  const myBranch = branchShort(me.branch || '');
  if (myBranch) {
    const bKey = myBranch.toLowerCase();
    users = users.filter((u) => {
      const ub = branchShort(u.branch || '').toLowerCase();
      return !ub || ub.includes(bKey) || bKey.includes(ub);
    });
  }
  if (!users.length && me.branch) {
    const bRx = new RegExp(escapeRegex(branchShort(me.branch)), 'i');
    users = await User.find({ $and: [HR_STAFF, notLeader, { branch: bRx }, ACTIVE_USER] }).select('name branch role email').lean();
    source = 'branch';
  }
  const members = users
    .filter((u) => u.name && normName(u.name) !== normName(myName))
    .map((u) => ({ name: u.name, branch: u.branch || '', role: u.role || '', email: u.email || '' }));
  return { members, source };
}
const hrTeamCache = new Map(); // user name → { at, names }
async function hrTeamScopeNames(req) {
  // Admin viewing a Team Lead's desk: that TL's team, exactly as the TL sees it
  if (req.adminViewTl) return req.adminViewTl.names;
  if (!req.user || !isHrTeamLeadUser(req)) return null;
  const key = normName(req.user.name);
  if (!key) return null;
  const hit = hrTeamCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.names;
  const { members } = await findHrTeam(req.user);
  const names = [req.user.name, ...members.map((m) => m.name)];
  hrTeamCache.set(key, { at: Date.now(), names });
  return names;
}
const BRANCH_FIELDS_LEAD = ['branch', 'location'];
const BRANCH_FIELDS_STUDENT = ['branch', 'leadBranch', 'location'];
// "Spoken by" only records who talked to the candidate — it is NOT ownership.
// A record shows on the spoken-by person's desk only when nobody else owns it
// (every other owner field empty, e.g. old manual entries); once a record is
// allocated to someone, only that allocated person sees it.
const EMPTY_VAL = { $in: [null, ''] };
const ownerFieldCond = (f, rx, ownerFields) => {
  if (f !== 'spokenBy') return { [f]: rx };
  const others = ownerFields.filter((o) => o !== 'spokenBy');
  return { $and: [{ spokenBy: rx }, ...others.map((o) => ({ [o]: EMPTY_VAL }))] };
};
// Student IDs carry the branch as their 3rd letter (TFH… = Hopes) — see generateStandardStudentId
const STUDENT_ID_BRANCH_CODES = {
  S: 'Saravanampatti', H: 'Hopes', T: 'Tirupati', V: 'Trivandrum', D: 'Hyderabad', C: 'Trichy', K: 'Kochi',
  M: 'Salem', R: 'DSNR', Z: 'VIZAG', G: 'GPM', P: 'Pune', L: 'Kollapur', N: 'Theni'
};
const studentIdBranchRx = (branchRx) => {
  if (!branchRx) return null;
  const letters = Object.entries(STUDENT_ID_BRANCH_CODES).filter(([, n]) => branchRx.test(n)).map(([l]) => l);
  return letters.length ? new RegExp(`^\\s*TF[${letters.join('')}]`, 'i') : null;
};
const isEmptyCond = (f) => ({ $or: [{ [f]: { $exists: false } }, { [f]: null }, { [f]: '' }, { [f]: /^\s*(not\s*mentioned)?\s*$/i }] });

const ownerSingleBranchConditions = (name, branch, ownerFields, branchFields) => {
  const { strictRx, unconditionalRx, branchScopedRx, strictIsBranchScoped, branchRx } = analyzeCounselorName(name, branch);
  const conds = [];
  // Students: the Student ID's branch letter counts as the branch too
  const idRx = branchFields.includes('leadBranch') ? studentIdBranchRx(branchRx) : null;
  const branchOr = [...branchFields.map((f) => ({ [f]: branchRx })), ...(idRx ? [{ studentId: idRx }] : [])];
  if (unconditionalRx) {
    conds.push({ $or: ownerFields.map((f) => ownerFieldCond(f, unconditionalRx, ownerFields)) });
  } else if (!strictIsBranchScoped) {
    conds.push({ $or: ownerFields.map((f) => ownerFieldCond(f, strictRx, ownerFields)) });
  }
  if (branchScopedRx && branchRx && branchFields.length) {
    conds.push({
      $and: [
        { $or: ownerFields.map((f) => ownerFieldCond(f, branchScopedRx, ownerFields)) },
        { $or: branchOr }
      ]
    });
    // A record with this exact name and no branch anywhere stays with the person whose full name it is
    if (strictIsBranchScoped) {
      conds.push({
        $and: [
          { $or: ownerFields.map((f) => ownerFieldCond(f, strictRx, ownerFields)) },
          ...branchFields.map(isEmptyCond),
          ...(branchFields.includes('leadBranch') ? [{ studentId: { $not: /^\s*TF[A-Z]/i } }] : [])
        ]
      });
    }
  } else if (branchScopedRx && !conds.length) {
    conds.push({ $or: ownerFields.map((f) => ownerFieldCond(f, strictRx, ownerFields)) });
  }
  return conds;
};
const ownerQueryWithBranch = (name, branch, ownerFields, branchFields) => {
  const conds = ownerSingleBranchConditions(name, branch, ownerFields, branchFields);
  return conds.length === 1 ? conds[0] : { $or: conds };
};
// Records owned by any of these names (each name matched with optional branch disambiguation)
const ownerAnyQuery = (names, fields, branchFields = []) => ({
  $or: names.flatMap((n) => ownerSingleBranchConditions(n, '', fields, branchFields))
});
const LEAD_OWNER_FIELDS = ['counselorAssigned', 'allocatedTo', 'spokenBy', 'counselor', 'counselorName', 'hrName'];
const STUDENT_OWNER_FIELDS = ['hrName', 'counselorAssigned', 'counselor', 'counselorName', 'allocatedTo', 'spokenBy'];
const DEMO_OWNER_FIELDS = ['bookedBy', 'counselor', 'counselorName', 'hrName', 'allocatedTo', 'counselorAssigned'];
// A Team Lead asking for one counsellor gets that counsellor only if they are in the team
// The HR filter can hold several names, sent as "Jeba Sorna,Prabhu"
const splitCounselorParam = (v) => String(v || '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'all');
const pickTeamNames = (team, requested) => {
  const wanted = splitCounselorParam(requested);
  if (!wanted.length) return team;
  const picked = [];
  wanted.forEach((w) => {
    const one = team.find((n) => namesMatch(n, w) || normName(n) === normName(w));
    if (one && !picked.includes(one)) picked.push(one);
  });
  return picked.length ? picked : ['__no_such_team_member__'];
};
// Course / source / stage filters can also hold several values ("A,B,C")
const splitFilterParam = (v) => String(v || '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'all');
const courseFilterCond = (course) => {
  const list = splitFilterParam(course);
  return list.length ? { course: { $in: list.map(spacingInsensitiveRx) } } : null;
};
async function sourceFilterCond(source) {
  const list = splitFilterParam(source);
  if (!list.length) return null;
  const variants = [];
  for (const one of list) variants.push(...(await leadSourceVariants(one)), spacingInsensitiveRx(one));
  return { $or: [{ sourceName: { $in: variants } }, { sourceBadge: { $in: variants } }] };
}
const stageFilterCond = (stage) => {
  const list = splitFilterParam(stage);
  return list.length ? { stage: list.length === 1 ? list[0] : { $in: list } } : null;
};
// One or several counsellors (comma-separated) → owner query
const leadOwnerQueryMulti = (counselorParam, branch = '') => {
  const list = splitCounselorParam(counselorParam);
  if (list.length <= 1) return leadOwnerQuery(list[0] || counselorParam, branch);
  return { $or: list.map((n) => leadOwnerQuery(n, branch)) };
};

// Branch Head scope: the HR staff of one branch (HR users + HR team roster).
// Used to keep recordings, EOD closures, targets etc. to that branch only.
const branchHrCache = new Map(); // branch key → { at, names }
async function branchHrNames(branch) {
  const short = branchShort(branch);
  const key = short.toLowerCase();
  if (!key) return [];
  const hit = branchHrCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.names;
  const bRx = new RegExp(escapeRegex(short), 'i');
  const [users, team] = await Promise.all([
    User.find({ $and: [HR_STAFF, ACTIVE_USER, { branch: bRx }] }).select('name role').lean(),
    TeamMember.find({ $and: [deptCodeQuery('DEP-HR-001'), { branchName: bRx }] }).select('name role').lean()
  ]);
  const heads = await deptHeadNameSet();
  const names = Array.from(new Set([...users, ...team]
    .filter((u) => !isDeptHeadRole(u.role) && !heads.has(normName(u.name)))
    .map((u) => String(u.name || '').trim()).filter(Boolean)));
  branchHrCache.set(key, { at: Date.now(), names });
  return names;
}
// Branch to scope this request to: a Branch Head is always pinned to their own
// branch; Admin / leadership may pass ?branch= (e.g. opening a Branch Head desk).
const requestBranchScope = (req) => {
  if (isScopedBranchManager(req)) return getBranchManagerBranch(req);
  const q = String(req.query?.branch || '').trim();
  return q && q !== 'all' ? branchShort(q) : '';
};
const NO_MATCH_NAME = '__no_branch_staff__';
// Branch desk leads = leads ALLOCATED to one of that branch's HR staff.
// The lead's own "branch" value is not trusted: bulk uploads stamp the
// uploader's branch on every row that has none.
const LEAD_ALLOC_FIELDS = ['allocatedTo', 'counselorAssigned'];
// Lead owners of a branch desk: its HR staff + its Branch Head (Branch Heads also
// take leads in bulk uploads). Kept separate from branchHrNames, which feeds
// "All HR" targets / tasks where the Branch Head must not be included.
const branchLeadOwnerCache = new Map();
async function branchLeadOwnerNames(branch) {
  const short = branchShort(branch);
  const key = short.toLowerCase();
  if (!key) return [];
  const hit = branchLeadOwnerCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.names;
  const bRx = new RegExp(escapeRegex(short), 'i');
  const [hrs, heads] = await Promise.all([
    branchHrNames(branch),
    User.find({ $and: [{ role: /branch\s*(head|manager)|branch\s*hr\s*head|business\s*(lead|head)/i }, ACTIVE_USER, { branch: bRx }] }).select('name').lean()
  ]);
  const seen = new Set();
  const names = [...hrs, ...heads.map((u) => String(u.name || '').trim())].filter((n) => {
    const k = normName(n);
    if (!n || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  branchLeadOwnerCache.set(key, { at: Date.now(), names });
  return names;
}
// ---- Admitted students on a Branch Head / Business Lead desk ----
// A branch desk shows students admitted by its own HRs (hrName / counsellor)
// PLUS every student whose branch field says this branch, so a student marked
// Hopes but admitted by a Salem HR shows on both the Hopes and Salem desks.
const branchStudentOwnerCache = new Map();
async function branchStudentOwnerNames(branch) {
  const short = branchShort(branch);
  const key = short.toLowerCase();
  if (!key) return [];
  const hit = branchStudentOwnerCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.names;
  const bRx = new RegExp(escapeRegex(short), 'i');
  const [owners, leads] = await Promise.all([
    branchLeadOwnerNames(branch),
    User.find({ $and: [{ role: /business\s*(lead|head)/i }, ACTIVE_USER, { branch: bRx }] }).select('name').lean()
  ]);
  const seen = new Set();
  const names = [...owners, ...leads.map((u) => String(u.name || '').trim())].filter((n) => {
    const k = normName(n);
    if (!n || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  branchStudentOwnerCache.set(key, { at: Date.now(), names });
  return names;
}
// Every HR / Branch Head / Business Lead with a branch (any branch)
const allBranchStaffCache = { at: 0, names: [] };
async function allBranchStaffNames() {
  if (Date.now() - allBranchStaffCache.at < 60000) return allBranchStaffCache.names;
  const [users, team] = await Promise.all([
    User.find({ $and: [ACTIVE_USER, { branch: { $nin: [null, ''] } }, { $or: [HR_STAFF, { role: /branch\s*(head|manager)|business\s*(lead|head)/i }] }] }).select('name role').lean(),
    TeamMember.find({ $and: [deptCodeQuery('DEP-HR-001'), { branchName: { $nin: [null, ''] } }] }).select('name role').lean()
  ]);
  const heads = await deptHeadNameSet();
  const seen = new Set();
  const names = [...users, ...team]
    .filter((u) => !isDeptHeadRole(u.role) && !heads.has(normName(u.name)))
    .map((u) => String(u.name || '').trim())
    .filter((n) => { const k = normName(n); if (!n || seen.has(k)) return false; seen.add(k); return true; });
  allBranchStaffCache.at = Date.now();
  allBranchStaffCache.names = names;
  return names;
}
const STUDENT_BRANCH_OWNER_FIELDS = ['hrName', 'counselorAssigned', 'counselor', 'counselorName', 'allocatedTo'];
async function branchStudentQuery(branch, requestedHr) {
  const owners = await branchStudentOwnerNames(branch);
  const wanted = splitCounselorParam(requestedHr);
  const picked = owners.length ? pickTeamNames(owners, requestedHr) : [];
  const ownedByBranch = ownerAnyQuery(picked.length ? picked : [NO_MATCH_NAME], STUDENT_BRANCH_OWNER_FIELDS, []);
  // One HR picked in the filter → only that HR's students
  if (wanted.length) return ownedByBranch;
  // Also every student whose branch / leadBranch / location says this branch,
  // even when another branch's HR admitted them — they show on both desks
  // (same "both branches" rule as leads put in for another branch).
  const bRx = new RegExp(escapeRegex(branchShort(branch)), 'i');
  const branchFieldMatch = { $or: BRANCH_FIELDS_STUDENT.map((f) => ({ [f]: bRx })) };
  return { $or: [ownedByBranch, branchFieldMatch] };
}

// Branch Head / Business Lead desk:
//   • leads allocated to this branch's HRs, plus
//   • leads this branch's HRs put in for another branch (addedByBranch), plus
//   • leads another branch's HR put in for this branch (Add Lead form, branch = this one)
// Bulk-upload branch values are not trusted (sheets stamp a default branch),
// so the branch field counts only for leads added one by one from the form.
async function branchAllocationQuery(branch, requestedCounselor) {
  const staff = await branchLeadOwnerNames(branch);
  const names = staff.length ? pickTeamNames(staff, requestedCounselor) : [NO_MATCH_NAME];
  const allocated = ownerAnyQuery(names, LEAD_ALLOC_FIELDS, []);
  const short = branchShort(branch);
  if (!short) return allocated;
  // One HR picked in the filter → their allocated leads + the ones they added
  if (splitCounselorParam(requestedCounselor).length) {
    return { $or: [allocated, ownerAnyQuery(names, ['addedBy'], [])] };
  }
  const bRx = new RegExp(escapeRegex(short), 'i');
  return { $or: [allocated, { addedByBranch: bRx }, { addedVia: 'single', branch: bRx }] };
}
// Branch of the HR / Team Lead / Branch Head / Business Lead adding a lead.
// Admin and Department Heads are not tied to a branch, so nothing is stamped.
const leadAdderBranch = (req) => ((isScopedHr(req) || isScopedBranchManager(req) || isHrTeamLeadUser(req))
  ? String(req.user?.branch || '').trim() : '');

const leadOwner = (l) => l?.counselorAssigned || l?.allocatedTo || l?.spokenBy || l?.counselor || l?.hrName || '';
const leadOwnerQuery = (name, branch = '') => ownerQueryWithBranch(name, branch, LEAD_OWNER_FIELDS, BRANCH_FIELDS_LEAD);

const namesMatch = (a, b, aBranch = '', bBranch = '') => {
  if (!a || !b) return false;
  const m = nameMemoFresh();
  const key = `${a}\u0001${b}\u0001${aBranch}\u0001${bBranch}`;
  let hit = m.match.get(key);
  if (hit === undefined) { hit = namesMatchNow(a, b, aBranch, bBranch); m.match.set(key, hit); }
  return hit;
};
const namesMatchNow = (a, b, aBranch = '', bBranch = '') => {
  if (!a || !b) return false;
  const clean = (v) => String(v).replace(/\([^)]*\)/g, '').replace(/[.\-_]/g, ' ').replace(/\s+/g, ' ').trim();
  const cA = clean(a);
  const cB = clean(b);
  if (!cA || !cB) return false;
  // a = the signed-in / roster user's name, b = the name stored on the record
  const { unconditionalRx, branchScopedRx, strictRx } = analyzeCounselorName(cA, aBranch);
  if (unconditionalRx && unconditionalRx.test(cB)) return true;
  if (branchScopedRx && branchScopedRx.test(cB)) {
    const kA = resolveStaffBranchKey(findSelfBranch(normStaffName(cA), aBranch));
    const kB = resolveStaffBranchKey(bBranch);
    if (!kA || !kB) return !kA || kA === kB;
    return kA === kB;
  }
  return strictRx.test(cB);
};

const leadHasCounselor = (lead, user) => {
  if (!lead || !user) return false;

  const candidateUserNames = [
    user.name,
    user.userName,
    user.displayName,
    user.email ? user.email.split('@')[0] : ''
  ].map((s) => String(s || '').trim()).filter(Boolean);

  const candidateLeadOwners = recordOwnerNames(lead);

  // If no counsellor has been assigned yet, any counsellor can view / edit / manage it
  if (candidateLeadOwners.length === 0) return true;

  const recBranch = lead.branch || lead.leadBranch || lead.location || '';
  for (const uName of candidateUserNames) {
    for (const lName of candidateLeadOwners) {
      if (namesMatch(uName, lName, user.branch || '', recBranch)) return true;
    }
  }

  // (No same-branch fallback: a counsellor only changes their own or unassigned records.)
  return false;
};

// Who may change a lead / student / demo:
//   HR Team Lead   → records owned by their team (or not owned by anyone yet)
//   Branch Head    → records of their own branch only (a record with no branch is not theirs)
//   Counsellor     → their own records (or unassigned ones)
//   Admin / Leadership / HR Department Head → everything
function recordOwnerNames(r) {
  const owners = [
    r?.counselorAssigned, r?.allocatedTo, r?.counselor, r?.counselorName,
    r?.hrName, r?.bookedBy, r?.createdBy, r?.assignedTo
  ].map((v) => String(v || '').trim()).filter(Boolean);
  // Spoken-by counts as owner only when the record is not allocated to anyone
  if (owners.length) return owners;
  const spoken = String(r?.spokenBy || '').replace(/\s*·\s*YOU/i, '').trim();
  return spoken ? [spoken] : [];
}
const teamOwnsRecord = (req, rec) => {
  const owners = recordOwnerNames(rec);
  if (!owners.length) return true;
  const recBranch = rec?.branch || rec?.leadBranch || rec?.location || '';
  return req.hrTeamNames.some((n) => owners.some((o) => namesMatch(n, o, '', recBranch)));
};
const branchOwnsRecord = (req, rec) => {
  const ub = bClean(getBranchManagerBranch(req));
  if (!ub) return false;
  // Owned by one of this branch's HRs / its Branch Head / Business Lead
  if (Array.isArray(req.branchOwnerNames) && req.branchOwnerNames.length) {
    const owners = recordOwnerNames(rec);
    if (owners.some((o) => req.branchOwnerNames.some((n) => namesMatch(n, o, '', '')))) return true;
  }
  const vals = [rec?.branch, rec?.leadBranch, rec?.location, rec?.addedByBranch].map(bClean).filter(Boolean);
  return vals.some((v) => v.includes(ub) || ub.includes(v));
};
const canChangeRecord = (req, rec) => {
  if (!rec) return false;
  if (req.hrTeamNames) return teamOwnsRecord(req, rec);
  if (isScopedBranchManager(req)) return branchOwnsRecord(req, rec);
  if (isScopedHr(req)) return leadHasCounselor(rec, req.user);
  return true;
};
const ownsStudent = canChangeRecord;
// May this user credit an admission to `name`? Team Lead: own team · Branch Head /
// Business Lead: own branch's HRs · Department Head / Admin: anyone · HR: only self.
async function canCreditHr(req, name, alsoAllowed = []) {
  if (!normName(name)) return false;
  // Same person under any spelling ("arunashree" = "Aruna Shree", "sindhu" = "Sindhu R")
  const findUser = await staffMatcher();
  const key = (v) => { const u = findUser(v); return u ? `u:${normName(u.name)}` : `c:${compactName(v)}`; };
  const want = key(name);
  const same = (v) => Boolean(v) && key(v) === want;
  if (same(req.user?.name)) return true;
  if (isScopedHr(req)) return false;
  if (alsoAllowed.some(same)) return true;
  if (req.hrTeamNames) return req.hrTeamNames.some(same);
  if (isScopedBranchManager(req)) {
    const branch = getBranchManagerBranch(req);
    const staff = await branchHrNames(branch);
    if (staff.some(same)) return true;
    // An HR whose login sits in this branch (incl. relieved) but is not on the roster
    const u = findUser(name);
    return Boolean(u && branch && new RegExp(escapeRegex(branchShort(branch)), 'i').test(u.branch || ''));
  }
  return true;
}
const ownsLead = canChangeRecord;
const ownsDemo = canChangeRecord;

const NOT_YOURS = { error: 'This record belongs to another counsellor.' };

// ---- Student record guards -------------------------------------------------
// A signed-in staff member. Public routes (self-registration) still decode a
// token when one is sent, so req.user may be a student or absent.
const isStaffCaller = (req) => {
  const u = req.user;
  if (!u || u.typ === 'file' || u.studentId) return false;
  return normalizeDept(u.department, u.role) !== 'student';
};

// What an anonymous caller may learn about a duplicate: only that it exists.
const publicDuplicateInfo = (dup) => ({
  isDuplicate: true,
  error: 'This mobile number / email ID is already registered with ThoughtFlows. Please contact your HR counsellor or the branch to continue.',
  duplicateFields: dup?.duplicateFields || {}
});

// Fields the public self-registration form may set. Everything else (fees,
// approvals, scores, IDs, ownership) is staff-only.
const PUBLIC_STUDENT_FIELDS = [
  'name', 'fatherName', 'address', 'dob', 'phone', 'whatsappNumber', 'alternatePhone', 'email',
  'facebookId', 'qualification', 'qualTag', 'passoutYear', 'collegeCompany', 'college', 'company',
  'course', 'mode', 'source', 'batchTiming', 'batchType', 'batchDate', 'branch', 'location', 'hrName'
];

// Set only by the server or by their own dedicated endpoints (trainer approval,
// weekly rating, readiness, allocation, rewards …) — never by a create / edit body.
const STUDENT_SYSTEM_FIELDS = [
  '_id', 'id', '__v', 'createdAt', 'updatedAt',
  'modeChangeUsed', 'modeChangedAt',
  'courseCompletionApproved', 'courseCompletionApprovedAt', 'courseCompletionApprovedBy', 'courseCompletionStatus', 'courseCompletionTrainerNotes',
  'examApprovedByTrainer', 'examApprovedAt', 'examApprovedBy', 'examApprovalStatus', 'examTrainerNotes',
  'trainerApprovalVerification', 'seminarCompleted', 'seminarCompletedAt', 'seminarEvaluatedBy', 'seminarFeedback',
  'rewardPoints', 'weeklyRating', 'mockInterviewAttempts', 'mockInterviewAttemptsCount',
  'syllabusCompleted', 'syllabusCompletedAt', 'syllabusProgressPct', 'studentModuleProgress', 'completedModules',
  'attendancePct', 'readinessScore', 'assessmentScore', 'mockScore', 'technicalScore', 'communicationScore', 'interviewPrepScore',
  'jobReadyStatus', 'readinessFeedback', 'readinessEvaluatedBy', 'readinessEvaluatedAt', 'trainerRecommendation', 'trainerRecommendationAt',
  'trainerId', 'trainerName', 'headOfTrainer', 'headOfTrainerId', 'allocatedByHead', 'allocatedByHeadAt', 'allocatedTrainerAt',
  'handedOverBy', 'handedOverAt', 'breakApprovedBy', 'breakApprovedAt',
  'batchConversionTicketRaised', 'batchConversionTicketAt', 'batchConversionTicketId', 'batchHistory',
  'anatomyCompleted', 'anatomyCompletedAt', 'anatomyCompletedBy', 'codingBatchEnrolledAt',
  'resumeStatus', 'resumeReviewedAt', 'videoIntroStatus', 'videoIntroReviewedAt', 'remedialActions'
];
const stripFields = (obj, keys) => { keys.forEach((k) => delete obj[k]); return obj; };

// Mobile number: Indian numbers (+91 / 0 prefixes, spaces, dashes) are returned as
// the 10 digits; foreign numbers with a country code are returned as +<digits>.
// Returns '' when it is not a valid number.
const normalizeMobile = (v) => {
  const raw = String(v || '').trim();
  let d = raw.replace(/\D/g, '');
  const intl = /^(\+|00)/.test(raw);
  if (intl && raw.startsWith('00')) d = d.slice(2);
  const india = (x) => (/^[6-9]\d{9}$/.test(x) ? x : '');
  // India: bare 10 digits, 91XXXXXXXXXX, +91..., or 0XXXXXXXXXX → stored as the 10 digits
  if (d.length === 12 && d.startsWith('91')) return india(d.slice(2));
  if (intl) return d.length >= 8 && d.length <= 15 && !d.startsWith('0') ? `+${d}` : '';
  if (d.length === 11 && d.startsWith('0')) return india(d.slice(1));
  if (d.length === 10) return india(d);
  // Foreign number typed (or pasted from Excel) without the "+": 11–15 digits incl. country code
  return d.length >= 11 && d.length <= 15 && !d.startsWith('0') ? `+${d}` : '';
};
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Phone / WhatsApp / alternate number + email: normalise and validate in place.
// `requirePhone` is true on create. Returns an error message or ''.
function validateStudentContact(payload, { requirePhone = false } = {}) {
  if (requirePhone || 'phone' in payload) {
    const m = normalizeMobile(payload.phone);
    if (!m) return 'Enter a valid mobile number — 10-digit Indian mobile, or a foreign number with its country code (e.g. +971 50 123 4567).';
    payload.phone = m;
  }
  for (const k of ['whatsappNumber', 'alternatePhone', 'additionalNumber']) {
    if (!(k in payload)) continue;
    if (!String(payload[k] || '').trim()) { payload[k] = ''; continue; }
    const m = normalizeMobile(payload[k]);
    if (!m) return `Enter a valid ${k === 'whatsappNumber' ? 'WhatsApp' : 'alternate'} number — 10-digit Indian mobile, or a foreign number with its country code (e.g. +971 50 123 4567).`;
    payload[k] = m;
  }
  if ('email' in payload) {
    const e = String(payload.email || '').trim().toLowerCase();
    if (e && !EMAIL_RX.test(e)) return 'Enter a valid email address.';
    payload.email = e;
  }
  return '';
}

// statusGroup 'all' is a list filter, not a status a student can be in
const cleanStatusGroup = (payload) => {
  if (!('statusGroup' in payload)) return;
  if (!['in_course', 'placed', 'on_hold'].includes(payload.statusGroup)) {
    payload.statusGroup = String(payload.placementStatus || '').toLowerCase().includes('place') ? 'placed' : 'in_course';
  }
};

// The lead a new admission / demo belongs to: explicit leadId first, then
// the same email or the same last-10-digit phone.
const phoneDigits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
async function findLeadByContact({ leadId, email, phone }, stageFilter) {
  if (leadId && mongoose.isValidObjectId(leadId)) {
    const byId = await StudentLead.findById(leadId);
    if (byId) return byId;
  }
  const base = stageFilter ? { stage: stageFilter } : {};
  const mail = String(email || '').trim().toLowerCase();
  if (mail) {
    const byMail = await StudentLead.findOne({ ...base, email: exactNameRx(mail) }).sort({ createdAt: -1 });
    if (byMail) return byMail;
  }
  const digits = phoneDigits(phone);
  if (digits.length === 10) {
    // Indexed pre-filter on the phone keys, exact match on all 10
    const candidates = await StudentLead.find({ ...base, ...contactFilter(StudentLead, { phones: [digits] }) }).sort({ createdAt: -1 }).limit(50);
    return candidates.find((l) => phoneDigits(l.phone) === digits) || null;
  }
  return null;
}
const findLeadForAdmission = (p) => findLeadByContact({ leadId: p.leadId, email: p.email, phone: p.phone || p.whatsappNumber });

// ==========================================
// REAL ADMITTED STUDENTS API
// ==========================================
// Admitted Students overview cards: counts over every student the query matches
// (same rules the cards used on the loaded page: month = IST calendar month,
// onboarding done = "n / n", fee pending = balance > 0 or fee status "pending").
async function studentOverviewStats(query) {
  const cacheKey = `stStats:${JSON.stringify(query, (_, v) => (v instanceof RegExp ? v.toString() : v))}`;
  const cached = getHrCache(cacheKey);
  if (cached) return cached;
  const ist = new Date(Date.now() + 330 * 60000);
  const monthStart = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60000);
  const monthEnd = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - 330 * 60000);
  const num = (f) => ({ $convert: { input: f, to: 'double', onError: null, onNull: null } });
  const [r] = await Student.aggregate([
    { $match: query },
    { $project: {
      statusGroup: 1,
      // Same admission date as the "Admitted Month" column (registeredAt → admissionDate → createdAt)
      thisMonth: { $and: [{ $gte: [STUDENT_ADMISSION_DATE, monthStart] }, { $lt: [STUDENT_ADMISSION_DATE, monthEnd] }] },
      ob: { $regexFind: { input: { $toString: { $ifNull: ['$onboardStatus', ''] } }, regex: /^(\d+)\s*\/\s*(\d+)/ } },
      interviewing: { $regexMatch: { input: { $toString: { $ifNull: ['$placementStatus', ''] } }, regex: /interview/i } },
      feeWord: { $regexMatch: { input: { $toString: { $ifNull: ['$feeStatus', ''] } }, regex: /pending/i } },
      pend: num('$pendingBalance'),
      fee: { $ifNull: [num('$courseFee'), 0] },
      paid: { $ifNull: [num('$paidAmount'), 0] }
    } },
    { $project: {
      statusGroup: 1, thisMonth: 1, interviewing: 1,
      obDone: { $and: [{ $ne: ['$ob', null] }, { $eq: [{ $arrayElemAt: ['$ob.captures', 0] }, { $arrayElemAt: ['$ob.captures', 1] }] }] },
      feePending: { $or: ['$feeWord', { $gt: [{ $ifNull: ['$pend', { $max: [0, { $subtract: ['$fee', '$paid'] }] }] }, 0] }] }
    } },
    { $group: {
      _id: null,
      total: { $sum: 1 },
      admittedThisMonth: { $sum: { $cond: ['$thisMonth', 1, 0] } },
      onboardingDone: { $sum: { $cond: ['$obDone', 1, 0] } },
      inCourse: { $sum: { $cond: [{ $eq: ['$statusGroup', 'in_course'] }, 1, 0] } },
      placed: { $sum: { $cond: [{ $eq: ['$statusGroup', 'placed'] }, 1, 0] } },
      onHold: { $sum: { $cond: [{ $eq: ['$statusGroup', 'on_hold'] }, 1, 0] } },
      interviewing: { $sum: { $cond: ['$interviewing', 1, 0] } },
      feePending: { $sum: { $cond: ['$feePending', 1, 0] } }
    } }
  ]);
  const out = r || { total: 0, admittedThisMonth: 0, onboardingDone: 0, inCourse: 0, placed: 0, onHold: 0, interviewing: 0, feePending: 0 };
  delete out._id;
  out.onboardingInProgress = out.total - out.onboardingDone;
  return setHrCache(cacheKey, out);
}

// Who may see which admitted students (role scope + the desk's branch / HR pick).
// Shared by GET /students and GET /students/filter-options so both see the same rows.
async function studentRoleScope(req, q = req.query) {
  const hrName = isScopedHr(req) ? req.user?.name : q.hrName;
  const isBM = isScopedBranchManager(req);
  const requestedBranch = (q.branch && q.branch !== 'all') ? branchShort(q.branch) : '';
  const isLeadershipOrHead = isTrainerHeadUser(req) || isHrLeaderUser(req) || ['admin', 'leadership'].includes(req.user?.department) || ['Admin', 'Super Admin'].includes(req.user?.role);
  const userBranch = isBM 
    ? getBranchManagerBranch(req) 
    : (requestedBranch || (!isLeadershipOrHead && !isTrainerTLUser(req) && !isTrainerManagerUser(req) && !isIndividualTrainerUser(req) ? branchShort(req.user?.branch) : ''));
  const andConditions = [];

    // Role-based scoping for Trainer Department roles
    if (isIndividualTrainerUser(req)) {
      andConditions.push({
        $or: [
          { trainerId: req.user.trainerId },
          { trainer: new RegExp(`^${escapeRegex(req.user.name || '')}$`, 'i') }
        ]
      });
    } else if (isTrainerTLUser(req) || isTrainerManagerUser(req)) {
      const allowedTrainers = req.user.supervisedTrainers || [];
      const allowedBranches = (req.user.branches || []).map((b) => new RegExp(escapeRegex(b), 'i'));
      const scopeConds = [];
      if (allowedTrainers.length) scopeConds.push({ trainerId: { $in: allowedTrainers } });
      if (allowedBranches.length) {
        scopeConds.push({ branch: { $in: allowedBranches } }, { leadBranch: { $in: allowedBranches } }, { location: { $in: allowedBranches } });
      }
      if (scopeConds.length) {
        // Students HR handed over to this Manager / TL by name or id
        const myIds = [req.user.id, req.user.sub, req.user.leaderId].filter(Boolean).map(String);
        if (myIds.length) scopeConds.push({ headOfTrainerId: { $in: myIds } });
        if (req.user.name) scopeConds.push({ headOfTrainer: new RegExp(`^\\s*${escapeRegex(String(req.user.name).trim())}\\s*$`, 'i') });
        andConditions.push({ $or: scopeConds });
      }
    }

    if (isBM && userBranch) {
      // Branch Head / Business Lead: students admitted by their branch's HRs
      andConditions.push(await branchStudentQuery(userBranch, q.hrName));
    } else if (req.hrTeamNames) {
      andConditions.push(ownerAnyQuery(pickTeamNames(req.hrTeamNames, q.hrName), STUDENT_OWNER_FIELDS, BRANCH_FIELDS_STUDENT));
    } else if (isScopedHr(req)) {
      const counselor = req.user?.name || req.user?.userName;
      if (counselor) {
        andConditions.push(ownerQueryWithBranch(counselor, req.user?.branch || '', STUDENT_OWNER_FIELDS, BRANCH_FIELDS_STUDENT));
      }
    } else if (hrName && hrName !== 'all' && requestedBranch && !/^all/i.test(requestedBranch)) {
      // Department Head filtering one branch + one of its HRs — same rule as the Branch Head
      andConditions.push(await branchStudentQuery(requestedBranch, hrName));
    } else if (hrName && hrName !== 'all') {
      andConditions.push(ownerQueryWithBranch(hrName, q.branch || '', STUDENT_OWNER_FIELDS, BRANCH_FIELDS_STUDENT));
    } else if (userBranch && !/^all/i.test(userBranch)) {
      // Admin / Department Head opening one branch's desk — same rule as the Branch Head
      andConditions.push(await branchStudentQuery(userBranch));
    }
  return { andConditions, isBM, userBranch, isLeadershipOrHead };
}

// Exact (case-insensitive) match on one field; "A,B" matches either value
const anyOfValues = (field, raw) => {
  const vals = String(raw || '').split(',').map((v) => v.trim()).filter((v) => v && v !== 'all');
  if (!vals.length) return null;
  return { [field]: { $in: vals.map((v) => new RegExp(`^\\s*${escapeRegex(v)}\\s*$`, 'i')) } };
};
const studentNum = (f) => ({ $convert: { input: f, to: 'double', onError: 0, onNull: 0 } });
const STUDENT_FEE_PENDING = {
  $or: [
    { feeStatus: /pending/i },
    { pendingBalance: { $gt: 0 } },
    { $and: [
      { $or: [{ pendingBalance: { $exists: false } }, { pendingBalance: null }] },
      { $expr: { $gt: [{ $subtract: [studentNum('$courseFee'), studentNum('$paidAmount')] }, 0] } }
    ] }
  ]
};
// Start of a YYYY-MM-DD day in IST, as a UTC Date
const istDayStart = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - 330 * 60000) : null;
};

// Admission date = registeredAt (bulk upload: batch date), else admissionDate / record creation
const STUDENT_ADMISSION_DATE = { $ifNull: ['$registeredAt', { $ifNull: ['$admissionDate', '$createdAt'] }] };

// Dropdown / date filters of the Admitted Students table (all optional)
function studentTableFilters(q) {
  const conds = [];
  ['course', 'mode', 'batchTiming', 'source', 'certified', 'examStatus', 'placementStatus'].forEach((f) => {
    const c = anyOfValues(f, q[f]);
    if (c) conds.push(c);
  });
  if (q.feeFilter === 'pending') conds.push(STUDENT_FEE_PENDING);
  if (q.feeFilter === 'cleared') conds.push({ $nor: [STUDENT_FEE_PENDING] });
  const from = istDayStart(q.dateFrom);
  const to = istDayStart(q.dateTo);
  if (from || to) {
    const range = {};
    if (from) range.$gte = from;
    if (to) range.$lt = new Date(to.getTime() + 86400000);
    conds.push({ createdAt: range });
  }
  // Admitted month (YYYY-MM, IST)
  const am = /^(\d{4})-(\d{2})$/.exec(String(q.admittedMonth || ''));
  if (am) {
    const start = new Date(Date.UTC(+am[1], +am[2] - 1, 1) - 330 * 60000);
    const end = new Date(Date.UTC(+am[1], +am[2], 1) - 330 * 60000);
    conds.push({ $expr: { $and: [{ $gte: [STUDENT_ADMISSION_DATE, start] }, { $lt: [STUDENT_ADMISSION_DATE, end] }] } });
  }
  return conds;
}

// The overview cards double as filters ("view"); kept apart so card counts stay totals
function studentViewFilter(view) {
  const ist = new Date(Date.now() + 330 * 60000);
  const monthStart = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60000);
  const obDone = { $expr: { $let: {
    vars: { m: { $regexFind: { input: { $toString: { $ifNull: ['$onboardStatus', ''] } }, regex: /^(\d+)\s*\/\s*(\d+)/ } } },
    in: { $and: [{ $ne: ['$$m', null] }, { $eq: [{ $arrayElemAt: ['$$m.captures', 0] }, { $arrayElemAt: ['$$m.captures', 1] }] }] }
  } } };
  switch (view) {
    case 'in_course': case 'placed': case 'on_hold': return { statusGroup: view };
    case 'admitted_month': {
      const monthEnd = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - 330 * 60000);
      return { $expr: { $and: [{ $gte: [STUDENT_ADMISSION_DATE, monthStart] }, { $lt: [STUDENT_ADMISSION_DATE, monthEnd] }] } };
    }
    case 'onboarding_done': return obDone;
    case 'onboarding_progress': return { $nor: [obDone] };
    case 'interviewing': return { placementStatus: /interview/i };
    case 'fee_pending': return STUDENT_FEE_PENDING;
    default: return null;
  }
}

router.get('/students', async (req, res) => {
  try {
    await ensureStaffNamesLoaded();
    const { statusGroup, search, trainerId, handoverStatus } = req.query;

    const andConditions = [];
    if (trainerId) andConditions.push({ trainerId });
    if (handoverStatus) andConditions.push({ handoverStatus });
    if (statusGroup && statusGroup !== 'all') {
      andConditions.push({ statusGroup });
    }
    const scope = await studentRoleScope(req);
    andConditions.push(...scope.andConditions);
    andConditions.push(...studentTableFilters(req.query));
    // branchOnly=true (Fees desk of a branch): only students whose own branch is
    // this branch (branch → leadBranch → location), not other branches' students
    // that this branch's HRs admitted
    // ?scope=training — Trainer dashboards: only students HR handed over to
    // training (or already with a trainer), without the heavy fields. The full
    // list was too slow through the live proxy and the dashboards came up empty.
    const trainingScope = req.query.scope === 'training';
    if (trainingScope) {
      andConditions.push({
        $or: [
          { handoverStatus: { $in: ['Sent to Training', 'Handed Over to Head of Trainer', 'Handed Over to Department Head of Training'] } },
          { headOfTrainer: { $nin: ['', null] } },
          { trainerId: { $nin: ['', null] } },
          { trainerName: { $nin: ['', null] } },
          { allocatedTrainerAt: { $ne: null } }
        ]
      });
    }
    const strictBranch = req.query.branchOnly === 'true' ? (scope.userBranch || branchShort(req.query.branch || '')) : '';
    if (strictBranch && !/^all/i.test(strictBranch)) andConditions.push(await strictBranchStudentCond(strictBranch));

    if (search) {
      const sRx = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
      andConditions.push({
        $or: [
          { name: sRx },
          { studentId: sRx },
          { phone: sRx },
          { whatsappNumber: sRx },
          { email: sRx },
          { course: sRx },
          { hrName: sRx },
          { branch: sRx },
          { location: sRx },
          { paymentReference: sRx },
          { 'receipts.reference': sRx },
          { 'receipts.receiptNo': sRx }
        ]
      });
    }

    // Card totals ignore the card picked; the table rows honour it
    const statsQuery = andConditions.length > 0 ? { $and: [...andConditions] } : {};
    const viewCond = studentViewFilter(req.query.view);
    if (viewCond) andConditions.push(viewCond);
    const query = andConditions.length > 0 ? { $and: andConditions } : {};
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;
    const projection = req.query.includeDocuments === 'true'
      ? ''
      : trainingScope
        ? '-documents -receipts -certificates -mockInterviewAttempts -batchHistory -studentModuleProgress -interviews -address -preferredLocations -skills'
        : '-documents';

    let students;
    let totalCount = null;
    if (hasPagination) {
      [students, totalCount] = await Promise.all([
        Student.find(query).select(projection).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
        Student.countDocuments(query)
      ]);
    } else {
      students = await Student.find(query).select(projection).sort({ createdAt: -1 }).lean();
    }

    const formatStudentsForUser = async (list) => {
      if (req.user?.department !== 'training') return list;
      const FIN = ['feeStatus', 'feeAmount', 'courseFee', 'paidAmount', 'pendingBalance', 'paymentPlan', 'nextDueDate', 'examFee', 'paymentMethod', 'receipts', 'rewardPoints', 'documents'];
      if (isIndividualTrainerUser(req)) {
        const me = req.user.trainerId || '';
        const myDemos = me
          ? await Demo.find({ status: /^attended$/i, $or: [{ trainerId: me }, { notifiedTrainerIds: me }, { notificationSentTo: me }] }).select('phone email').lean()
          : [];
        const demoPhones = new Set(myDemos.map((d) => phoneDigits(d.phone)).filter((p) => p.length === 10));
        const demoEmails = new Set(myDemos.map((d) => String(d.email || '').trim().toLowerCase()).filter(Boolean));
        const out = [];
        list.forEach((s) => {
          const o = { ...s };
          const isHandedOver = !o.trainerId && (
            o.handoverStatus === 'Sent to Training' ||
            o.handoverStatus === 'Handed Over to Head of Trainer' ||
            o.handoverStatus === 'Handed Over to Department Head of Training' ||
            Boolean(o.headOfTrainer && !o.trainerId)
          );
          const mine = (me && o.trainerId === me) || isHandedOver;
          if (mine) { FIN.forEach((k) => delete o[k]); out.push(o); return; }
          const fromMyDemo = demoPhones.has(phoneDigits(o.phone)) || (o.email && demoEmails.has(String(o.email).trim().toLowerCase()));
          if (fromMyDemo) out.push({ _id: o._id, studentId: o.studentId, name: o.name, phone: o.phone, email: o.email, course: o.course, createdAt: o.createdAt, statusGroup: o.statusGroup });
        });
        return out;
      }
      return list.map((s) => {
        const o = { ...s };
        FIN.forEach((k) => delete o[k]);
        return o;
      });
    };

    const resultList = await formatStudentsForUser(students);
    if (hasPagination) {
      // Totals for the overview cards over ALL matching students, not just this page
      const stats = req.query.withStats === 'true' ? await studentOverviewStats(statsQuery) : undefined;
      return res.json({
        students: resultList,
        stats,
        totalCount,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(totalCount / limitNum))
      });
    }
    res.json(resultList);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Options for the Admitted Students filter bar, limited to what this user may see.
// canFilterBranch / canFilterHr say which of those two dropdowns to show.
// Must stay ABOVE /students/:id.
router.get('/students/filter-options', async (req, res) => {
  try {
    await ensureStaffNamesLoaded();
    const cacheKey = `stFilterOpts:${req.user?.name || ''}|${req.user?.role || ''}|${req.user?.branch || ''}|${(req.hrTeamNames || []).join(',')}|${req.originalUrl}`;
    const cached = getHrCache(cacheKey);
    if (cached) return res.json(cached);
    const scope = await studentRoleScope(req, { branch: req.query.branch });
    const base = scope.andConditions.length ? { $and: scope.andConditions } : {};
    const scopedHr = isScopedHr(req);
    const canFilterBranch = !scopedHr && !scope.isBM && !req.hrTeamNames && scope.isLeadershipOrHead;
    const canFilterHr = !scopedHr;

    const clean = (arr) => {
      const seen = new Map();
      (arr || []).forEach((v) => {
        const t = String(v ?? '').replace(/\s+/g, ' ').trim();
        if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
      });
      return [...seen.values()].sort((a, b) => a.localeCompare(b));
    };

    const [agg] = await Student.aggregate([
      { $match: base },
      {
        $group: {
          _id: null,
          courses: { $addToSet: '$course' },
          modes: { $addToSet: '$mode' },
          batchTimings: { $addToSet: '$batchTiming' },
          sources: { $addToSet: '$source' },
          certified: { $addToSet: '$certified' },
          examStatus: { $addToSet: '$examStatus' },
          placementStatus: { $addToSet: '$placementStatus' },
          admittedMonths: { $addToSet: { $dateToString: { format: '%Y-%m', date: STUDENT_ADMISSION_DATE, timezone: 'Asia/Kolkata', onNull: '' } } }
        }
      }
    ]);
    const courses = agg?.courses || [];
    const modes = agg?.modes || [];
    const batchTimings = agg?.batchTimings || [];
    const sources = agg?.sources || [];
    const certified = agg?.certified || [];
    const examStatus = agg?.examStatus || [];
    const placementStatus = agg?.placementStatus || [];

    let branches = [];
    if (canFilterBranch) branches = clean((await branchList()).map((b) => b.name));

    let hrs = [];
    if (canFilterHr) {
      if (scope.isBM && scope.userBranch) hrs = await branchStudentOwnerNames(scope.userBranch);
      else if (req.hrTeamNames) hrs = req.hrTeamNames;
      else if (scope.userBranch && !/^all/i.test(scope.userBranch)) hrs = await branchStudentOwnerNames(scope.userBranch);
      else hrs = await allBranchStaffNames();
      hrs = clean(hrs);
    }

    res.json(setHrCache(cacheKey, {
      canFilterBranch,
      canFilterHr,
      branches,
      hrs,
      courses: clean(courses),
      modes: clean(modes),
      batchTimings: clean(batchTimings),
      sources: clean(sources),
      certified: clean(certified),
      examStatus: clean(examStatus),
      placementStatus: clean(placementStatus),
      admittedMonths: (agg?.admittedMonths || [])
        .filter((m) => /^\d{4}-\d{2}$/.test(m))
        .sort((a, b) => b.localeCompare(a))
        .map((m) => ({ value: m, label: new Date(`${m}-01T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) }))
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// NOTE: these two static routes must stay ABOVE /students/:id — Express
// matches in order, and '/students/:id' would otherwise swallow them as ids.
router.get('/students/check-duplicate', async (req, res) => {
  try {
    const { phone, whatsappNumber, email, leadId, excludeStudentId } = req.query;
    const dup = await checkDuplicateRegistration({ phone, whatsappNumber, email, leadId, excludeStudentId, ignoreLeads: !isStaffCaller(req) });
    if (dup) {
      // Public (self-registration) callers only learn that the contact is
      // already registered — never whose record it is or which HR owns it.
      if (!isStaffCaller(req)) return res.json(publicDuplicateInfo(dup));
      return res.json(dup);
    }
    return res.json({ isDuplicate: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public lightweight next student ID preview for registration form
router.get('/students/next-id', async (req, res) => {
  try {
    const { branch, course, mode, date } = req.query;
    const studentId = await generateStandardStudentId({
      branch,
      course,
      mode,
      date: date || new Date()
    });
    res.json({ studentId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/students/:id', async (req, res) => {
  try {
    const isObjectId = mongoose.isValidObjectId(req.params.id);
    const student = await Student.findOne({
      $or: [
        ...(isObjectId ? [{ _id: req.params.id }] : []),
        { studentId: req.params.id },
        { email: req.params.id }
      ]
    });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    if (!ownsStudent(req, student)) return res.status(403).json(NOT_YOURS);
    res.json(student);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// TF + 6 unambiguous chars, e.g. TFK7M3QX
function generateStudentPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'TF';
  for (let i = 0; i < 6; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

// Standard ThoughtFlows Student ID Generator: TF + Branch + Course + Type + Month + Year + Serial
async function generateStandardStudentId({ branch, course, mode, date }) {
  // 1. Company: TF
  // 2. Branch Name (Saravanampatti=S, Hopes=H, Tirupati=T, Trivandrum=V, Hyderabad=D, Trichy=C, Kochi=K, Salem=M, DSNR=R, VIZAG=Z, GPM=G)
  const branchMap = {
    'S': 'Saravanampatti',
    'H': 'Hopes',
    'T': 'Tirupati',
    'V': 'Trivandrum',
    'D': 'Hyderabad',
    'C': 'Trichy',
    'K': 'Kochi',
    'M': 'Salem',
    'R': 'DSNR',
    'Z': 'VIZAG',
    'G': 'GPM',
    'P': 'Pune',
    'L': 'Kollapur',
    'N': 'Theni'
  };

  // 5. Month (Jan=J, Feb=F, Mar=M, Apri=A, May=Y, June=E, July=L, August=U, September=S, October=O, November=N, December=D)
  const monthCodes = ['J', 'F', 'M', 'A', 'Y', 'E', 'L', 'U', 'S', 'O', 'N', 'D'];

  // Branch code
  let b = 'S';
  const bUpper = String(branch || '').toUpperCase().trim();
  const bStr = String(branch || '').toLowerCase();
  if (branchMap[bUpper]) b = bUpper;
  else if (bStr.includes('hopes')) b = 'H';
  else if (bStr.includes('tirupati')) b = 'T';
  else if (bStr.includes('trivandrum') || bStr.includes('thiruvananthapuram')) b = 'V';
  else if (bStr.includes('dsnr') || bStr.includes('dilsukhnagar')) b = 'R';
  else if (bStr.includes('hyderabad') || bStr.includes('ameerpet')) b = 'D';
  else if (bStr.includes('trichy')) b = 'C';
  else if (bStr.includes('kochi') || bStr.includes('cochin')) b = 'K';
  else if (bStr.includes('salem')) b = 'M';
  else if (bStr.includes('vizag') || bStr.includes('visakhapatnam')) b = 'Z';
  else if (bStr.includes('gandhi') || bStr.includes('gpm')) b = 'G';
  else if (bStr.includes('saravanampatti') || bStr.includes('svm') || bStr.includes('coimbatore') || bStr.includes('cbe')) b = 'S';
  else if (bStr.includes('pune')) b = 'P';
  else if (bStr.includes('kollapur') || bStr.includes('kolhapur')) b = 'L';
  else if (bStr.includes('theni')) b = 'N';

  // 3. Course code
  // AMCT(Beginner)=AB, AMCT(Intermediate)=AI, AMCT(Advanced)=AA, AMCT=A, CPC=C, CPC crash course=F,
  // ED=D, E/M=N, IPDRG=I, CCS=S, CPMA=P, CIC=E, CRC=R, SUR=Y, CPT=T, ICD=Z, HCC=H, ANATOMY=O, CEMC=CN, RADIOLOGY=R
  let c = 'C';
  const cStr = String(course || '').toUpperCase().trim();
  if (cStr.includes('CRASH')) c = 'F';
  else if (cStr.includes('AMCT BEGINNER') || cStr.includes('AMCT(BEGINNER)') || (cStr.includes('AMCT') && cStr.includes('BEGINNER'))) c = 'AB';
  else if (cStr.includes('AMCT INTERMEDIATE') || cStr.includes('AMCT(INTERMEDIATE)') || (cStr.includes('AMCT') && cStr.includes('INTERMEDIATE'))) c = 'AI';
  else if (cStr.includes('AMCT ADVANCED') || cStr.includes('AMCT(ADVANCED)') || (cStr.includes('AMCT') && cStr.includes('ADVANCED'))) c = 'AA';
  else if (cStr.includes('AMCT') || cStr.includes('MCT')) c = 'A';
  else if (cStr.includes('INTERNSHIP BEGINNER')) c = 'IB';
  else if (cStr.includes('INTERNSHIP INTERMEDIATE')) c = 'II';
  else if (cStr.includes('INTERNSHIP ADVANCED')) c = 'IA';
  else if (cStr.includes('INTERNSHIP')) c = 'IB';
  else if (cStr.includes('CPMA')) c = 'P';
  else if (cStr.includes('COC')) c = 'B';
  else if (cStr.includes('CRC')) c = 'R';
  else if (cStr.includes('CPB')) c = 'PB';
  else if (cStr.includes('CEDC')) c = 'EDC';
  else if (cStr.includes('CEMC')) c = 'CN';
  else if (cStr.includes('CDEO')) c = 'CDO';
  else if (cStr.includes('CDEI')) c = 'CDEI';
  else if (cStr.includes('CPPM') || cStr.includes('PPM')) c = 'PPM';
  else if (cStr.includes('CIC')) c = 'E';
  else if (cStr.includes('SURGERY') || cStr.includes('SUR')) c = 'Y';
  else if (cStr.includes('EMERGENCY') || cStr.includes('ED -') || cStr.includes('ED (') || cStr === 'ED') c = 'D';
  else if (cStr.includes('EVALUATION') || cStr.includes('EM -') || cStr.includes('E/M') || cStr === 'EM' || cStr === 'E & M') c = 'N';
  else if (cStr.includes('RADIOLOGY') || cStr.includes('RAD')) c = 'R';
  else if (cStr.includes('ANESTHESIA')) c = 'AN';
  else if (cStr.includes('IP DRG') || cStr.includes('IPDRG') || cStr.includes('IP-DRG')) c = 'I';
  else if (cStr.includes('HCC')) c = 'H';
  else if (cStr.includes('IVR')) c = 'IVR';
  else if (cStr.includes('CDI')) c = 'CDI';
  else if (cStr.includes('CCS-P') || cStr.includes('CCSP')) c = 'CSP';
  else if (cStr.includes('CCS')) c = 'S';
  else if (cStr.includes('RHIA')) c = 'RIA';
  else if (cStr.includes('RHIT')) c = 'RIT';
  else if (cStr.includes('CCC')) c = 'CCC';
  else if (cStr.includes('HIM')) c = 'HIM';
  else if (cStr.includes('CPT')) c = 'T';
  else if (cStr.includes('ICD')) c = 'Z';
  else if (cStr.includes('ANATOMY')) c = 'O';
  else if (cStr.includes('CPC') || cStr === 'C') c = 'C';
  else if (cStr.includes('MEDICAL CODING') || cStr === 'M') c = 'M';

  // 4. Course type (ONLINE = O, CLASSROOM / OFFLINE = C, HYBRID = H)
  let t = 'O';
  const mStr = String(mode || '').toLowerCase();
  if (mStr.includes('class') || mStr.includes('off')) t = 'C';
  else if (mStr.includes('hyb')) t = 'H';

  // 5. Month code & 6. Year code
  const d = date ? new Date(date) : new Date();
  const m = monthCodes[!isNaN(d.getTime()) ? d.getMonth() : new Date().getMonth()] || 'N';
  const y = String(!isNaN(d.getTime()) ? d.getFullYear() : new Date().getFullYear()).slice(-1);

  // Prefix: TF + Branch + Course + CourseType + Month + Year
  const prefix = `TF${b}${c}${t}${m}${y}`.toUpperCase();

  // 7. Serial number (001, 002, 003...)
  const existing = await Student.find({ studentId: new RegExp(`^${escapeRegex(prefix)}`) }).select('studentId').lean();
  let maxSerial = 0;
  for (const st of existing) {
    const suf = String(st.studentId || '').slice(prefix.length);
    const num = parseInt(suf, 10);
    if (!isNaN(num) && num > maxSerial) maxSerial = num;
  }
  const serial = String(maxSerial + 1).padStart(3, '0');
  return `${prefix}${serial}`;
}

// Finds which HR counselor lastly contacted this candidate/student
async function findLastlyContactedHr({ student, lead, phone, email }) {
  const digits = phoneDigits(phone || student?.phone || lead?.phone || student?.whatsappNumber || lead?.whatsappNumber);
  const mail = String(email || student?.email || lead?.email || '').trim().toLowerCase();

  let latestCall = null;
  if (digits && digits.length === 10) {
    const rx = new RegExp(`${digits.slice(-4).split('').join('\\D*')}\\D*$`);
    const calls = await CallRecording.find({ leadPhone: rx }).sort({ createdAt: -1 }).limit(10).lean();
    latestCall = calls.find(c => phoneDigits(c.leadPhone) === digits) || null;
  }
  if (!latestCall && lead?._id) {
    latestCall = await CallRecording.findOne({ leadId: lead._id }).sort({ createdAt: -1 }).lean();
  }

  let latestCallLog = null;
  if (lead?._id) {
    latestCallLog = await CallLog.findOne({ leadId: String(lead._id) }).sort({ createdAt: -1 }).lean();
  }
  if (!latestCallLog && digits && digits.length === 10) {
    const candName = student?.name || lead?.fullName;
    if (candName) {
      latestCallLog = await CallLog.findOne({ leadName: exactNameRx(candName) }).sort({ createdAt: -1 }).lean();
    }
  }

  let latestCallHr = '';
  let latestCallDate = null;
  if (latestCall?.counselorName) {
    latestCallHr = latestCall.counselorName;
    latestCallDate = latestCall.createdAt;
  }
  if (latestCallLog?.counselorName) {
    if (!latestCallDate || (latestCallLog.createdAt && new Date(latestCallLog.createdAt) > new Date(latestCallDate))) {
      latestCallHr = latestCallLog.counselorName;
      latestCallDate = latestCallLog.createdAt;
    }
  }

  if (latestCallHr) {
    return {
      hrName: latestCallHr,
      contactType: 'Call',
      contactDate: latestCallDate
    };
  }

  // Check demo booked
  if (digits && digits.length === 10) {
    const rx = new RegExp(`${digits.slice(-4).split('').join('\\D*')}\\D*$`);
    const demo = await Demo.findOne({ phone: rx }).sort({ createdAt: -1 }).lean();
    if (demo?.counselor) {
      return {
        hrName: demo.counselor,
        contactType: 'Demo Booking',
        contactDate: demo.createdAt
      };
    }
  }

  // Check WhatsApp messages on lead
  if (lead?.whatsappMessages?.length) {
    const counselorMsgs = lead.whatsappMessages
      .filter(m => m.sender === 'counselor' && m.senderName)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    if (counselorMsgs.length > 0) {
      return {
        hrName: counselorMsgs[0].senderName,
        contactType: 'WhatsApp Message',
        contactDate: counselorMsgs[0].createdAt
      };
    }
  }

  // Check student fee receipts (recordedBy)
  if (student?.receipts?.length) {
    const validReceipts = student.receipts.filter(r => r.recordedBy).sort((a, b) => new Date(b.at || b.date || 0) - new Date(a.at || a.date || 0));
    if (validReceipts.length > 0) {
      return {
        hrName: validReceipts[0].recordedBy,
        contactType: 'Fee Payment',
        contactDate: validReceipts[0].at || validReceipts[0].date
      };
    }
  }

  // Check lead spokenBy
  if (lead?.spokenBy) {
    const cleanSpoken = lead.spokenBy.replace(/\s*·\s*YOU/i, '').trim();
    if (cleanSpoken) {
      return {
        hrName: cleanSpoken,
        contactType: 'Counselling Call',
        contactDate: lead.updatedAt
      };
    }
  }

  // Check student hrName (the HR counselor who admitted the student)
  if (student?.hrName) {
    return {
      hrName: student.hrName,
      contactType: 'Student Admission',
      contactDate: student.registeredAt || student.createdAt
    };
  }

  // Check lead counselorAssigned or allocatedTo
  if (lead?.counselorAssigned || lead?.allocatedTo) {
    return {
      hrName: lead.counselorAssigned || lead.allocatedTo,
      contactType: 'Lead Allocation',
      contactDate: lead.updatedAt || lead.createdAt
    };
  }

  return {
    hrName: 'Not Assigned',
    contactType: 'Registration',
    contactDate: null
  };
}

// Checks whether a student or lead already exists with the given phone or email
// Shared tail of the duplicate check: given an already-matched Student
// and/or StudentLead (however they were found), builds the same
// isDuplicate/error/firstRegistrationMember shape every caller expects.
// Split out of checkDuplicateRegistration so the bulk import route below
// can reuse it with a candidate found via a fast in-memory index instead
// of re-running the expensive regex collection scan for every row.
async function buildDuplicateInfo({ matchedStudent, matchedLead, digits, mail, fast = false }) {
  if (!matchedStudent && !matchedLead) {
    return null;
  }

  const existingDoc = matchedStudent || matchedLead;
  const isStudent = Boolean(matchedStudent);

  const docPhone = phoneDigits(existingDoc.phone || existingDoc.whatsappNumber);
  const docMail = String(existingDoc.email || '').trim().toLowerCase();
  const phoneMatched = Boolean(digits && docPhone === digits);
  const emailMatched = Boolean(mail && docMail === mail);
  const bothMatched = phoneMatched && emailMatched;

  // fast=true (bulk import) skips findLastlyContactedHr entirely — that
  // helper runs up to 4-5 sequential regex collection scans (CallRecording,
  // CallLog, Demo) per call, which is fine for a single-row duplicate check
  // but was exactly what pushed a re-uploaded sheet (where most/all rows
  // are now duplicates of already-imported ones) past the live host's
  // ~29s gateway timeout (504) again, even after the main loop's
  // duplicate-scan was replaced with an in-memory index. We already have
  // the matched doc in hand, so just read its own cheap fields instead.
  const hrInfo = fast
    ? {
        hrName: matchedStudent?.hrName
          || matchedLead?.counselorAssigned
          || matchedLead?.allocatedTo
          || 'Not Assigned',
        contactType: isStudent ? 'Student Admission' : 'Lead Allocation',
        contactDate: existingDoc.registeredAt || existingDoc.updatedAt || existingDoc.createdAt
      }
    : await findLastlyContactedHr({
        student: matchedStudent,
        lead: matchedLead,
        phone: digits,
        email: mail
      });

  const memberName = existingDoc.name || existingDoc.fullName || 'Registered Candidate';
  const memberId = matchedStudent?.studentId || matchedLead?.admittedStudentId || '';

  let fieldReason = '';
  if (bothMatched) {
    fieldReason = `mobile number (${digits}) and email ID (${mail})`;
  } else if (phoneMatched) {
    fieldReason = `mobile number (${digits})`;
  } else {
    fieldReason = `email ID (${mail})`;
  }

  const idText = memberId ? ` · ID: ${memberId}` : '';
  const hrText = hrInfo.hrName && hrInfo.hrName !== 'Not Assigned'
    ? `Lastly contacted by HR: ${hrInfo.hrName}`
    : 'Assigned HR: Not Assigned';

  const branchText = existingDoc.branch || existingDoc.location || '';
  const errorMessage = `Duplicate record: A student is already registered with ${fieldReason} (${memberName}${idText}${branchText ? ` · ${branchText} branch` : ''}). ${hrText}.`;

  return {
    isDuplicate: true,
    error: errorMessage,
    duplicateFields: {
      phone: phoneMatched,
      email: emailMatched,
      both: bothMatched
    },
    firstRegistrationMember: {
      name: memberName,
      studentId: memberId,
      phone: existingDoc.phone,
      email: existingDoc.email,
      course: existingDoc.course,
      branch: existingDoc.branch,
      type: isStudent ? 'Admitted Student' : 'Enquiry / Lead',
      registeredAt: existingDoc.registeredAt || existingDoc.createdAt,
      lastContactedHr: hrInfo.hrName,
      contactType: hrInfo.contactType,
      contactDate: hrInfo.contactDate
    }
  };
}

// ignoreLeads: the student's own self-registration (shared /register link). Their
// enquiry is expected to exist already — the HR added it and then sent the link —
// so only an already-admitted Student record blocks them; the enquiry is linked
// to the new admission afterwards.
async function checkDuplicateRegistration({ phone, whatsappNumber, email, leadId = '', excludeStudentId = '', excludeLeadIds = [], ignoreLeads = false }) {
  const skipLeadIds = new Set([leadId, ...(excludeLeadIds || [])].filter(Boolean).map(String));
  const digits = phoneDigits(phone || whatsappNumber);
  const mail = String(email || '').trim().toLowerCase();

  if ((!digits || digits.length < 10) && !mail) {
    return null;
  }

  // 1. Search existing Student records
  const contact = { phones: digits && digits.length === 10 ? [digits] : [], email: mail };
  const existingStudents = await Student.find(contactFilter(Student, contact)).sort({ createdAt: -1 }).limit(100);
  const matchedStudent = existingStudents.find((s) => {
    if (excludeStudentId && (s.studentId === excludeStudentId || String(s._id) === String(excludeStudentId))) {
      return false;
    }
    const sPhone = phoneDigits(s.phone);
    const sWa = phoneDigits(s.whatsappNumber);
    const sMail = String(s.email || '').trim().toLowerCase();
    const phoneMatch = Boolean(digits && (sPhone === digits || sWa === digits));
    const mailMatch = Boolean(mail && sMail === mail);
    return phoneMatch || mailMatch;
  });

  // 2. Search existing StudentLead records
  const existingLeads = ignoreLeads ? [] : await StudentLead.find(contactFilter(StudentLead, contact)).select('-whatsappMessages').sort({ createdAt: -1 }).limit(100);
  const matchedLead = existingLeads.find((l) => {
    if (skipLeadIds.has(String(l._id))) return false;
    const lPhone = phoneDigits(l.phone);
    const lWa = phoneDigits(l.whatsappNumber);
    const lMail = String(l.email || '').trim().toLowerCase();
    const phoneMatch = Boolean(digits && (lPhone === digits || lWa === digits));
    const mailMatch = Boolean(mail && lMail === mail);
    return phoneMatch || mailMatch;
  });

  // If no match found in either Student or StudentLead
  if (!matchedStudent && !matchedLead) {
    return null;
  }

  return buildDuplicateInfo({ matchedStudent, matchedLead, digits, mail });
}

// One admission — shared by POST /students (single) and POST /students/bulk.
// Returns { status, json } instead of writing to res, so the bulk route can
// run it once per sheet row and collect each row's outcome.
// opts.bulk (staff bulk upload of admitted students): no mobile-number format check, paid may be
// more than the fee, and the same student (same mobile / email) is allowed for a DIFFERENT course —
// only the same mobile/email + same course is rejected.
// Admissions for the same mobile number / email run one at a time. Without this,
// two requests for one person arriving together (a double click, or a bulk upload
// sent again while the first was still running after a gateway timeout) both pass
// the "already admitted for this course?" check and both save — a duplicate.
const admitLocks = new Map(); // contact key → tail of its queue
async function withAdmitLock(rawBody, fn) {
  const b = rawBody || {};
  const keys = [...new Set([
    ...['phone', 'whatsappNumber', 'alternatePhone', 'additionalNumber'].map((f) => {
      const d = String(b[f] ?? '').replace(/\D/g, '');
      return d.length >= 10 ? `p:${d.slice(-10)}` : '';
    }),
    String(b.email || '').trim() ? `e:${String(b.email).trim().toLowerCase()}` : ''
  ].filter(Boolean))].sort();
  if (!keys.length) return fn();
  const waits = keys.map((k) => admitLocks.get(k)).filter(Boolean);
  let release;
  const mine = new Promise((r) => { release = r; });
  keys.forEach((k) => admitLocks.set(k, mine));
  try {
    await Promise.all(waits.map((w) => w.catch(() => {})));
    return await fn();
  } finally {
    release();
    keys.forEach((k) => { if (admitLocks.get(k) === mine) admitLocks.delete(k); });
  }
}
async function admitStudentRecord(req, rawBody, opts = {}) {
  return withAdmitLock(rawBody, () => admitStudentRecordNow(req, rawBody, opts));
}
async function admitStudentRecordNow(req, rawBody, opts = {}) {
  try {
    const staff = isStaffCaller(req);
    const bulk = Boolean(opts.bulk) && staff;
    const body = rawBody || {};
    let payload;
    if (staff) {
      payload = stripFields({ ...body }, STUDENT_SYSTEM_FIELDS);
    } else {
      // Public self-registration: only the form's own fields, nothing that
      // touches money, approvals, IDs or which counsellor gets the credit.
      payload = {};
      PUBLIC_STUDENT_FIELDS.forEach((k) => { if (body[k] !== undefined) payload[k] = body[k]; });
      payload.registeredAt = new Date();
      payload.source = String(payload.source || 'Self Registration').slice(0, 80);
      // ?hr= on a shared link may only name a real, active staff member
      const hr = String(payload.hrName || '').trim();
      payload.hrName = '';
      if (hr) {
        const hrUser = await User.findOne({ name: exactNameRx(hr), status: { $nin: ['Inactive', 'Relieved'] }, role: { $not: /student|scholar/i } }).select('name').lean();
        if (hrUser) payload.hrName = hrUser.name;
      }
    }
    if (!String(payload.name || '').trim()) return __admitResult(400, { error: 'Student name is required.' });
    if (!String(payload.course || '').trim()) return __admitResult(400, { error: 'Course is required.' });
    if (bulk) {
      // Keep numbers / email exactly as in the sheet; tidy them only when they are valid
      for (const k of ['phone', 'whatsappNumber', 'alternatePhone', 'additionalNumber']) {
        if (!(k in payload)) continue;
        const raw = String(payload[k] ?? '').trim();
        payload[k] = raw ? (normalizeMobile(raw) || raw) : '';
      }
      if ('email' in payload) payload.email = String(payload.email || '').trim().toLowerCase();
    } else {
      const contactErr = validateStudentContact(payload, { requirePhone: true });
      if (contactErr) return __admitResult(400, { error: contactErr });
    }
    if (payload.registeredAt) {
      const d = new Date(payload.registeredAt);
      payload.registeredAt = isNaN(d.getTime()) ? new Date() : d;
    }
    // Admission form: the student's actual joining date (entries are often made a
    // day or weeks later). Admission reports, targets and the opening receipt use it.
    let admissionDay = '';
    if (staff && !bulk) {
      const want = String(body.admissionDate || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(want)) {
        const today = todayStr();
        if (want > today) return __admitResult(400, { error: 'Joining date cannot be in the future.' });
        admissionDay = want;
        payload.registeredAt = want === today ? new Date() : new Date(`${want}T12:00:00+05:30`);
      }
    }
    delete payload.admissionDate;

    // Check for duplicate registration by mobile number and/or email ID
    // Bulk upload: other open pipeline copies of the same enquiry (same
    // phone / email) move to Admitted with the main lead, so they are not
    // a "duplicate" of this admission.
    const sameContactLeadIds = staff && Array.isArray(body.sameContactLeadIds)
      ? body.sameContactLeadIds.map(String).filter((id) => mongoose.isValidObjectId(id)).slice(0, 10)
      : [];
    delete payload.sameContactLeadIds;
    if (bulk) {
      const same = await Student.findOne({
        $and: [
          contactFilter(Student, { phones: [payload.phone, payload.whatsappNumber].filter(Boolean), email: payload.email }),
          { course: exactNameRx(payload.course) }
        ]
      }).select('studentId name course').lean();
      if (same) {
        return __admitResult(409, { error: `Already admitted for ${same.course} as ${same.studentId} (${same.name}) — same mobile/email and same course. A different course is allowed.` });
      }
    }
    const dup = bulk ? null : await checkDuplicateRegistration({
      phone: payload.phone,
      whatsappNumber: payload.whatsappNumber,
      email: payload.email,
      leadId: payload.leadId,
      excludeLeadIds: sameContactLeadIds,
      ignoreLeads: !staff
    });
    if (dup) {
      // A returning student (already admitted) joining a DIFFERENT course is a
      // new admission, not a duplicate — staff only. Same course stays blocked.
      const prev = dup.firstRegistrationMember || {};
      const sameCourse = String(prev.course || '').trim().toLowerCase() === String(payload.course || '').trim().toLowerCase();
      const returning = staff && prev.type === 'Admitted Student' && !sameCourse;
      if (!returning) {
        if (!staff) return __admitResult(409, { ...publicDuplicateInfo(dup), duplicate: publicDuplicateInfo(dup) });
        return __admitResult(409, {
          error: dup.error,
          isDuplicate: true,
          duplicate: dup
        });
      }
    }
    if (!staff || !payload.studentId || (await Student.exists({ studentId: payload.studentId }))) {
      payload.studentId = await generateStandardStudentId({
        branch: payload.branch || payload.leadBranch || payload.location,
        course: payload.course,
        mode: payload.mode,
        date: payload.batchDate || payload.registeredAt || new Date()
      });
    }
    if (payload.mode && !['Online', 'Classroom'].includes(payload.mode)) {
      payload.mode = (payload.mode.toLowerCase().includes('class') || payload.mode.toLowerCase().includes('off')) ? 'Classroom' : 'Online';
    }
    // WiseApp onboarding (intro session, group, class allocation …) starts at 0
    if (!payload.onboardStatus || /^7\s*\/\s*7/.test(payload.onboardStatus)) payload.onboardStatus = '0/7';
    if (!payload.syllabusModule) payload.syllabusModule = 'Module 1';
    payload.statusGroup = payload.statusGroup || 'in_course';
    cleanStatusGroup(payload);
    // A counsellor always admits under their own name
    if (staff && (isScopedHr(req) || !payload.hrName)) payload.hrName = req.user?.name || payload.hrName || '';
    // Link the admission to its lead (explicit leadId, else same phone / email)
    let lead = await findLeadForAdmission(payload);
    if (lead?.admittedStudentId) {
      // Admitting the same lead twice is a mistake; a matching phone on an old,
      // already-admitted lead is just a returning student taking another course.
      if (payload.leadId && !bulk) return __admitResult(409, { error: `${lead.fullName || 'This lead'} is already admitted as ${lead.admittedStudentId}` });
      lead = null;
    }

    // HR Team Lead / Branch Head may credit the admission to one of their HRs
    // (e.g. the HR was on leave that day) — within their team / branch, or the
    // HR who owns this enquiry (even from another branch)
    if (staff && !bulk && payload.hrName && compactName(payload.hrName) !== compactName(req.user?.name || '')) {
      const leadOwners = lead ? [lead.counselorAssigned, lead.allocatedTo, lead.spokenBy] : [];
      const ok = await canCreditHr(req, payload.hrName, leadOwners);
      if (!ok) return __admitResult(403, { error: `${payload.hrName} is not in your ${req.hrTeamNames ? 'team' : 'branch'} — you can credit admissions only to your ${req.hrTeamNames ? 'team' : 'branch'}'s HRs or to the HR who owns this enquiry.` });
      payload.admissionEnteredBy = req.user?.name || '';
    } else if (staff) {
      delete payload.admissionEnteredBy;
    }
    if (lead) {
      payload.leadId = String(lead._id);
      // Self-registration through a link without ?hr= → credit the HR who owns the enquiry
      if (!staff && !payload.hrName) payload.hrName = lead.counselorAssigned || lead.allocatedTo || '';
      if (!payload.leadBranch && lead.branch) payload.leadBranch = lead.branch;
      if (!payload.branch && lead.branch) payload.branch = lead.branch;
      // Carry the enquiry month/date set on the lead (from its bulk-upload
      // sheet row) through to the admitted student's own profile.
      if (!payload.enquiryDate && lead.enquiryDate) payload.enquiryDate = lead.enquiryDate;
      if (!payload.enquiryMonth && lead.enquiryMonth) payload.enquiryMonth = lead.enquiryMonth;
    }
    if (!payload.branch && payload.location) payload.branch = payload.location;
    if (!payload.location && payload.branch) payload.location = payload.branch;

    // No lead (direct walk-in / self-registration), or the lead itself never
    // got an enquiry date/month — fall back to the registration date so the
    // field is never blank on a student's profile.
    if (!payload.enquiryDate) {
      payload.enquiryDate = String(payload.registeredAt || new Date().toISOString()).slice(0, 10);
    }
    if (!payload.enquiryMonth) {
      payload.enquiryMonth = monthKeyFromDateStr(payload.enquiryDate) || currentMonthKey();
    }
    // Keep the legacy enqDate (short month name) in sync for older UI that still reads it.
    if (!payload.enqDate) {
      payload.enqDate = shortMonthFromKey(payload.enquiryMonth);
    }

    // No fee given → take it from the course rate card
    if (!(Number(payload.courseFee) > 0) && payload.course) {
      const code = String(payload.course).split(/\s+[-–]\s+|\s*·\s*/)[0].trim();
      const rate = await CourseFeeRate.findOne({ $or: [{ code: exactNameRx(code) }, { name: exactNameRx(payload.course) }] });
      if (rate?.courseFee > 0) payload.courseFee = rate.courseFee;
    }
    if (!staff) { delete payload.courseFee; delete payload.paidAmount; }
    payload.courseFee = Math.max(0, Number(payload.courseFee) || 0);
    payload.paidAmount = Math.max(0, Number(payload.paidAmount) || 0);
    if (!bulk && payload.courseFee > 0 && payload.paidAmount > payload.courseFee) {
      return __admitResult(400, { error: `Amount paid (₹${payload.paidAmount.toLocaleString('en-IN')}) is more than the course fee (₹${payload.courseFee.toLocaleString('en-IN')}).` });
    }
    applyFeeTotals(payload);

    // Handover readiness is earned through the checklist, never assumed: only
    // items the admission itself proves are pre-ticked; HR verifies the rest.
    const given = (v) => Boolean(String(v || '').trim());
    payload.checklist = {
      language: false, careerGoal: false, trainerNote: false, documents: false,
      ...(staff ? (payload.checklist || {}) : {}),
      course: given(payload.course),
      studentId: true,
      branch: given(payload.branch),
      batchMode: given(payload.mode) && given(payload.batchTiming),
      education: (staff && payload.checklist?.education) || given(payload.qualification),
      paymentStatus: payload.paidAmount > 0
    };
    payload.handoverStatus = 'Pending Handover';
    // Bulk upload: each sheet instalment (amount / mode / transaction ID / date)
    // becomes its own receipt, so the fee ledger matches the sheet.
    const installments = staff && Array.isArray(body.installments)
      ? body.installments.filter((x) => Number(x?.amount) > 0).slice(0, 6)
      : [];
    delete payload.installments;
    if (installments.length && !(payload.receipts || []).length) {
      payload.receipts = installments.map((x, i) => {
        const receiptNo = `RC-${payload.studentId}-${String(i + 1).padStart(2, '0')}`;
        return {
          id: receiptNo,
          receiptNo,
          label: i === 0 ? 'Admission payment' : `Instalment ${i + 1}`,
          amount: Number(x.amount),
          mode: String(x.mode || payload.paymentMethod || '').slice(0, 60),
          reference: String(x.reference || '').slice(0, 120),
          date: String(x.date || todayStr()).slice(0, 10),
          recordedBy: req.user?.name || '',
          at: new Date()
        };
      });
    }
    // First payment taken at admission → opening receipt, so the ledger adds up
    if (Number(payload.paidAmount) > 0 && !(payload.receipts || []).length) {
      const receiptNo = `RC-${payload.studentId}-01`;
      payload.receipts = [{
        id: receiptNo,
        receiptNo,
        label: 'Admission payment',
        amount: Number(payload.paidAmount),
        mode: payload.paymentMethod || '',
        reference: String(payload.paymentReference || payload.transactionId || ''),
        date: admissionDay || todayStr(),
        recordedBy: req.user?.name || '',
        at: new Date()
      }];
    }

    // Two admissions at the same moment can compute the same next serial; the
    // unique index rejects the second, so take the next free one and retry.
    let newStudent;
    for (let attempt = 0; ; attempt++) {
      try {
        newStudent = new Student(payload);
        await newStudent.save();
        break;
      } catch (e) {
        if (e?.code !== 11000 || !/studentId/.test(e.message) || attempt >= 4) throw e;
        payload.studentId = await generateStandardStudentId({
          branch: payload.branch || payload.leadBranch || payload.location,
          course: payload.course,
          mode: payload.mode,
          date: payload.batchDate || payload.registeredAt || new Date()
        });
        (payload.receipts || []).forEach((r, i) => {
          if (!r?.receiptNo) return;
          const rn = `RC-${payload.studentId}-${String(i + 1).padStart(2, '0')}`;
          payload.receipts[i] = { ...r, id: rn, receiptNo: rn };
        });
      }
    }

    if (lead) {
      lead.stage = 'admitted';
      lead.status = 'completed';
      lead.admittedStudentId = newStudent.studentId;
      if (!lead.counselorAssigned && newStudent.hrName) lead.counselorAssigned = newStudent.hrName;
      await lead.save();
      await creditReferralReward(lead);
      if (sameContactLeadIds.length) {
        await StudentLead.updateMany(
          { _id: { $in: sameContactLeadIds.filter((id) => id !== String(lead._id)) }, $or: [{ admittedStudentId: { $exists: false } }, { admittedStudentId: '' }, { admittedStudentId: null }] },
          { $set: { stage: 'admitted', status: 'completed', admittedStudentId: newStudent.studentId } }
        );
      }
    } else {
      // Auto-create an admitted lead record so the admission is ALWAYS tracked in Pipeline & Follow-ups!
      lead = new StudentLead({
        fullName: newStudent.name,
        phone: newStudent.phone,
        whatsappNumber: newStudent.whatsappNumber || newStudent.phone,
        email: newStudent.email || '',
        location: newStudent.location || newStudent.branch || '',
        education: newStudent.qualification || '',
        passoutYear: newStudent.passoutYear || '',
        branch: newStudent.branch || '',
        course: newStudent.course || '',
        sourceName: newStudent.source || 'Direct Admission',
        sourceId: 'admission',
        stage: 'admitted',
        status: 'completed',
        counselorAssigned: newStudent.hrName || req.user?.name || '',
        allocatedTo: newStudent.hrName || req.user?.name || '',
        batchTiming: newStudent.batchTiming || '',
        admittedStudentId: newStudent.studentId,
        notes: `Admitted Student ID: ${newStudent.studentId}`
      });
      await lead.save();
      // Link back so edits / deletes of this student find its lead
      newStudent.leadId = String(lead._id);
      await Student.updateOne({ _id: newStudent._id }, { $set: { leadId: newStudent.leadId } });
    }

    // Create student login user email + password in User collection upon student admission/registration
    let studentLogin = null;
    const email = String(payload.email || '').trim().toLowerCase();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const existing = await User.findOne({ email });
      if (existing) {
        // A returning student's old login was switched off when that record was removed
        if (existing.createdFrom === 'admitted_student' && /inactive/i.test(existing.status || '')) {
          existing.status = 'Active';
          await existing.save();
        }
        studentLogin = { email, existing: true };
      } else {
        const password = generateStudentPassword();
        const name = payload.name || payload.fullName || 'Student Scholar';
        await User.create({
          name,
          email,
          password,
          role: 'Student Scholar',
          department: 'Student Scholar',
          branch: payload.branch || '',
          status: 'Active',
          lastLogin: 'Never',
          initials: name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(),
          avatarBg: 'bg-teal-600',
          createdFrom: 'admitted_student'
        });
        studentLogin = { email, password, created: true };
      }
    }

    if (staff) return __admitResult(201, { ...newStudent.toObject(), studentLogin });
    // Self-registration: the login is created, but its password is handed over
    // by the HR counsellor (Reset login) — never shown to whoever typed the email.
    const o = newStudent.toObject();
    return __admitResult(201, {
      _id: o._id, studentId: o.studentId, name: o.name, course: o.course, mode: o.mode,
      branch: o.branch, batchTiming: o.batchTiming, hrName: o.hrName,
      studentLogin: studentLogin ? { email: studentLogin.email, created: Boolean(studentLogin.created) } : null
    });
  } catch (err) {
    return { status: 400, json: { error: err.message } };
  }
}
const __admitResult = (status, json) => ({ status, json });

router.post('/students', async (req, res) => {
  const r = await admitStudentRecord(req, req.body);
  res.status(r.status).json(r.json);
});


// Open (not yet admitted) pipeline leads with this row's phone / WhatsApp /
// email — furthest-along stage first, then most recently updated.
const LEAD_STAGE_RANK = { fee_followup: 5, demo_attended: 4, demo_booked: 3, contacted: 2, new: 1 };
async function findOpenLeadsByContact(row) {
  const digits = [row.phone, row.whatsappNumber].map(phoneDigits).filter((d) => d.length === 10);
  const mail = String(row.email || '').trim().toLowerCase();
  if (!digits.length && !mail) return [];
  const byContact = contactFilter(StudentLead, { phones: digits, email: mail });
  const candidates = await StudentLead.find({
    $and: [
      byContact,
      { $or: [{ admittedStudentId: { $exists: false } }, { admittedStudentId: '' }, { admittedStudentId: null }] },
      { stage: { $ne: 'admitted' } }
    ]
  }).sort({ updatedAt: -1 }).limit(20);
  const want = new Set(digits);
  return candidates
    .filter((l) => want.has(phoneDigits(l.phone)) || want.has(phoneDigits(l.whatsappNumber))
      || (mail && String(l.email || '').trim().toLowerCase() === mail))
    .sort((a, b) => (LEAD_STAGE_RANK[b.stage] || 0) - (LEAD_STAGE_RANK[a.stage] || 0));
}

// Bulk admission upload (Admitted Students → Bulk Upload). Each row goes
// through exactly the same admission logic as a single walk-in: duplicate
// check, Student ID, lead link, fee receipts and portal login. Rows run one
// after another (so a repeat phone later in the same sheet is caught as a
// duplicate); the client sends the sheet in small chunks to stay well under
// the host's request timeout.
router.post('/students/bulk', async (req, res) => {
  try {
    if (!isStaffCaller(req)) return res.status(403).json({ error: 'Sign in as staff to bulk upload admissions.' });
    const rows = Array.isArray(req.body?.students) ? req.body.students : [];
    if (!rows.length) return res.status(400).json({ error: 'No students in the upload.' });
    if (rows.length > 50) return res.status(400).json({ error: 'Send at most 50 students per request.' });

    // Sheet HR names ("SRUTHI GANESAN", "vinodini ") → the staff member's real name
    const hrNames = [...new Set(rows.map((r) => String(r?.hrName || '').trim()).filter(Boolean))];
    const hrMap = new Map();
    for (const n of hrNames) {
      const u = await User.findOne({ name: exactNameRx(n), role: { $not: /student|scholar/i } }).select('name').lean();
      if (u) hrMap.set(n.toLowerCase(), u.name);
    }

    const results = [];
    for (let i = 0; i < rows.length; i++) {
      const row = { ...(rows[i] || {}) };
      const rowNo = row.rowNo || i + 1;
      delete row.rowNo;
      const hr = String(row.hrName || '').trim();
      if (hr) row.hrName = hrMap.get(hr.toLowerCase()) || hr;
      // Already in Follow-ups / Pipeline (same phone or email, not yet
      // admitted)? Admit against that lead so it moves to Admitted instead
      // of the row being rejected as a duplicate.
      delete row.leadId;
      delete row.sameContactLeadIds;
      const openLeads = await findOpenLeadsByContact(row);
      const fromLead = openLeads[0] || null;
      if (fromLead) {
        row.leadId = String(fromLead._id);
        row.sameContactLeadIds = openLeads.slice(1).map((l) => String(l._id));
      }
      const r = await admitStudentRecord(req, row, { bulk: true });
      if (r.status === 201) {
        const s = r.json;
        results.push({
          rowNo, ok: true, studentId: s.studentId, name: s.name, phone: s.phone, hrName: s.hrName,
          studentLogin: s.studentLogin || null,
          fromPipeline: fromLead ? {
            stage: fromLead.stage || '',
            counsellor: fromLead.counselorAssigned || fromLead.allocatedTo || '',
            copies: openLeads.length
          } : null
        });
      } else {
        results.push({
          rowNo, ok: false, name: row.name || '', phone: row.phone || '',
          duplicate: r.status === 409,
          error: r.json?.error || 'Could not admit this row'
        });
      }
    }
    const created = results.filter((r) => r.ok).length;
    res.json({ created, failed: results.length - created, results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Issue / reset a student's portal login. Stored as-is like staff passwords so
// admins can see it in the user management screen.
router.post('/students/:id/reset-login', async (req, res) => {
  try {
    const isObjectId = mongoose.isValidObjectId(req.params.id);
    const st = await Student.findOne({ $or: [...(isObjectId ? [{ _id: req.params.id }] : []), { studentId: req.params.id }] });
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!ownsStudent(req, st)) return res.status(403).json(NOT_YOURS);
    const email = String(st.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /^student\.\d+@thoughtflows\.in$/.test(email)) {
      return res.status(400).json({ error: "Add the student's real email address first — it is their login ID." });
    }
    const password = generateStudentPassword();
    let user = await User.findOne({ email });
    if (user) {
      user.password = password;
      user.status = 'Active';
      await user.save();
    } else {
      user = await User.create({
        name: st.name,
        email,
        password,
        role: 'Student Scholar',
        department: 'Student Scholar',
        branch: st.location || '',
        status: 'Active',
        lastLogin: 'Never',
        initials: String(st.name || 'S').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
        avatarBg: 'bg-teal-600',
        createdFrom: 'admitted_student'
      });
    }
    res.json({ email, password, studentId: st.studentId, name: st.name });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Fee status / balance always derived from course fee and what was paid
function applyFeeTotals(st) {
  const fee = Number(st.courseFee) || 0;
  const paid = Number(st.paidAmount) || 0;
  st.pendingBalance = Math.max(0, fee - paid);
  st.feeStatus = fee > 0 && st.pendingBalance === 0 ? 'Fully Paid' : paid > 0 ? 'Part Paid' : 'Pending';
  st.feeAmount = st.pendingBalance === 0 && fee > 0
    ? `₹${fee.toLocaleString('en-IN')}`
    : `₹${paid.toLocaleString('en-IN')} / ₹${fee.toLocaleString('en-IN')}`;
}

// HR records an instalment → receipt on the student record, balance recomputed
router.post('/students/:id/payments', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!ownsStudent(req, st)) return res.status(403).json(NOT_YOURS);
    const { amount, mode = '', date = '', reference = '', note = '', nextDueDate } = req.body || {};
    const amt = Math.round(Number(amount));
    if (!(amt > 0)) return res.status(400).json({ error: 'Enter a payment amount greater than 0' });
    const balance = Math.max(0, (Number(st.courseFee) || 0) - (Number(st.paidAmount) || 0));
    if (Number(st.courseFee) > 0 && amt > balance) {
      return res.status(400).json({ error: `Amount is more than the pending balance of ₹${balance.toLocaleString('en-IN')}` });
    }
    const receiptNo = `RC-${st.studentId}-${String((st.receipts || []).length + 1).padStart(2, '0')}`;
    st.receipts = [...(st.receipts || []), {
      id: receiptNo,
      receiptNo,
      label: note ? String(note).slice(0, 120) : `Fee instalment ${(st.receipts || []).length + 1}`,
      amount: amt,
      mode: String(mode || st.paymentMethod || ''),
      reference: String(reference || ''),
      date: date || todayStr(),
      recordedBy: req.user?.name || '',
      at: new Date()
    }];
    st.paidAmount = (Number(st.paidAmount) || 0) + amt;
    if (st.checklist) st.checklist.paymentStatus = true;
    if (mode) st.paymentMethod = String(mode);
    applyFeeTotals(st);
    if (nextDueDate !== undefined) st.nextDueDate = st.pendingBalance === 0 ? '' : String(nextDueDate || '');
    else if (st.pendingBalance === 0) st.nextDueDate = '';
    await st.save();
    await notifyStudent(st.studentId, {
      type: 'payment', title: `Payment received: ₹${amt.toLocaleString('en-IN')}`,
      message: st.pendingBalance === 0
        ? `Receipt ${receiptNo}. Your course fee is fully paid.`
        : `Receipt ${receiptNo}. Pending balance ₹${st.pendingBalance.toLocaleString('en-IN')}${st.nextDueDate ? ` · next due ${st.nextDueDate}` : ''}.`,
      createdBy: req.user?.name || ''
    });
    res.status(201).json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/students/:id', async (req, res) => {
  try {
    const payload = { ...(req.body || {}) };
    const elevated = ['admin', 'leadership'].includes(req.user?.department);
    // Never writable through a generic edit: ids, timestamps; and — except for
    // Admin / Leadership corrections — approvals, scores, allocation, rewards,
    // the one-time mode lock and the student ID itself (receipts, tests,
    // requests and the portal login are all keyed on it).
    stripFields(payload, ['_id', 'id', '__v', 'createdAt', 'updatedAt']);
    if (!elevated) stripFields(payload, [...STUDENT_SYSTEM_FIELDS, 'studentId']);
    if (payload.mode && !['Online', 'Classroom'].includes(payload.mode)) {
      payload.mode = (payload.mode.toLowerCase().includes('class') || payload.mode.toLowerCase().includes('off')) ? 'Classroom' : 'Online';
    }
    cleanStatusGroup(payload);
    if ('name' in payload && !String(payload.name || '').trim()) return res.status(400).json({ error: 'Student name cannot be empty.' });
    // Blank / undefined contact fields in a partial update mean "unchanged"
    if ('phone' in payload && !String(payload.phone ?? '').trim()) delete payload.phone;
    if ('email' in payload && (payload.email === undefined || payload.email === null)) delete payload.email;
    const contactErr = validateStudentContact(payload);
    if (contactErr) return res.status(400).json({ error: contactErr });
    const existing = await findStudentByAnyId(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Student not found' });
    if (!ownsStudent(req, existing)) return res.status(403).json(NOT_YOURS);
    // A changed phone / WhatsApp / email must not collide with another student or lead
    const phoneChanged = 'phone' in payload && phoneDigits(payload.phone) !== phoneDigits(existing.phone);
    const waChanged = 'whatsappNumber' in payload && payload.whatsappNumber && phoneDigits(payload.whatsappNumber) !== phoneDigits(existing.whatsappNumber) && phoneDigits(payload.whatsappNumber) !== phoneDigits(existing.phone);
    const emailChanged = 'email' in payload && payload.email && payload.email !== String(existing.email || '').toLowerCase();
    if (phoneChanged || waChanged || emailChanged) {
      const dup = await checkDuplicateRegistration({
        phone: phoneChanged ? payload.phone : (waChanged ? payload.whatsappNumber : ''),
        email: emailChanged ? payload.email : '',
        leadId: existing.leadId,
        excludeStudentId: existing.studentId
      });
      // The student's own lead(s) are not a clash
      const own = dup && dup.firstRegistrationMember?.type !== 'Admitted Student'
        && dup.firstRegistrationMember?.studentId === existing.studentId;
      if (dup && !own) return res.status(409).json({ error: dup.error, isDuplicate: true, duplicate: dup });
      if (emailChanged) {
        const taken = await User.findOne({ email: exactNameRx(payload.email) }).select('email department role studentId').lean();
        const takenByOther = taken && !(existing.email && String(taken.email).toLowerCase() === String(existing.email).toLowerCase());
        if (takenByOther) return res.status(409).json({ error: `The email ${payload.email} is already used by another login.` });
      }
    }
    // Mode of training (Online/Classroom) can be switched only once per
    // student — most commonly offline -> online. Once that one switch has
    // been used, the mode is locked and the student completes the course
    // in that mode; any further attempt to change it is rejected here.
    // Only a REAL switch away from a previously-set mode consumes the one-time lock.
    // A legacy record with no mode saved yet (existing.mode is empty) getting its
    // mode set for the first time is not a "change" and must not burn the lock.
    if (payload.mode && existing.mode && payload.mode !== existing.mode) {
      if (existing.modeChangeUsed) {
        return res.status(400).json({
          error: `Course mode is locked to "${existing.mode}" — it was already changed once (on ${existing.modeChangedAt ? new Date(existing.modeChangedAt).toLocaleDateString() : 'an earlier date'}) and cannot be changed again.`
        });
      }
      payload.modeChangeUsed = true;
      payload.modeChangedAt = new Date();
    }
    // Money only moves through POST /students/:id/payments (receipt ledger);
    // Admin / Leadership may still correct the totals directly.
    if ('courseFee' in payload) {
      payload.courseFee = Math.max(0, Number(payload.courseFee) || 0);
      const paid = 'paidAmount' in payload ? Number(payload.paidAmount) || 0 : Number(existing.paidAmount) || 0;
      if (payload.courseFee > 0 && paid > payload.courseFee) {
        return res.status(400).json({ error: `Course fee can't be less than the amount already paid (₹${paid.toLocaleString('en-IN')}).` });
      }
    }
    if (!elevated) {
      ['paidAmount', 'receipts', 'pendingBalance', 'feeStatus', 'feeAmount', 'leadId'].forEach((k) => delete payload[k]);
      if (isScopedHr(req)) delete payload.hrName;
    }
    // Changing which HR gets the admission credit: Team Lead / Branch Head only within their team / branch
    if (!elevated && 'hrName' in payload && compactName(payload.hrName) !== compactName(existing.hrName || '')) {
      if (!String(payload.hrName || '').trim()) delete payload.hrName;
      else {
        const lead = existing.leadId && mongoose.isValidObjectId(existing.leadId)
          ? await StudentLead.findById(existing.leadId).select('counselorAssigned allocatedTo spokenBy').lean() : null;
        const owners = [existing.counselor, existing.counselorName, lead?.counselorAssigned, lead?.allocatedTo, lead?.spokenBy];
        if (!(await canCreditHr(req, payload.hrName, owners))) {
          return res.status(403).json({ error: `${payload.hrName} is not in your ${req.hrTeamNames ? 'team' : 'branch'} — you can move admissions only to your ${req.hrTeamNames ? 'team' : 'branch'}'s HRs.` });
        }
        payload.admissionEnteredBy = req.user?.name || '';
      }
    }
    // Admission / joining date correction (YYYY-MM-DD): moves the admission to that
    // day in reports, and the opening "Admission payment" receipt with it.
    if ('admissionDate' in payload) {
      const want = String(payload.admissionDate || '').slice(0, 10);
      delete payload.admissionDate;
      if (want) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(want)) return res.status(400).json({ error: 'Invalid joining date.' });
        if (want > todayStr()) return res.status(400).json({ error: 'Joining date cannot be in the future.' });
        payload.registeredAt = new Date(`${want}T12:00:00+05:30`);
        const recs = Array.isArray(existing.receipts) ? existing.receipts : [];
        if (recs.length && /admission payment/i.test(recs[0]?.label || '') && recs[0].date !== want) {
          const r0 = typeof recs[0].toObject === 'function' ? recs[0].toObject() : { ...recs[0] };
          payload.receipts = [{ ...r0, date: want }, ...recs.slice(1).map((r) => (typeof r.toObject === 'function' ? r.toObject() : r))];
        }
      }
    } else if ('registeredAt' in payload) {
      const d = new Date(payload.registeredAt);
      if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86400000) delete payload.registeredAt;
    }
    // Handover to training happens only through POST /students/:id/handover,
    // and a checklist edit never pulls a handed-over student back
    if (['Sent to Training', 'Handed Over to Head of Trainer'].includes(payload.handoverStatus) || ['Sent to Training', 'Handed Over to Head of Trainer'].includes(existing.handoverStatus)) delete payload.handoverStatus;
    // Trainer allocation is the exclusive authority of Head of Trainer via POST /students/:id/allocate-trainer
    delete payload.trainerId;
    delete payload.trainerName;
    // Placement pipeline: status / group always follow the stage (set by the model)
    delete payload.placementStatus;
    if (payload.statusGroup === 'placed') delete payload.statusGroup;
    const touchesPlacement = 'placementStage' in payload || 'interviews' in payload;
    if (touchesPlacement) {
      if (!PLACEMENT_EDITORS.includes(req.user?.department)) {
        return res.status(403).json({ error: 'Only HR, CCCP (placement) or Admin can update the placement pipeline.' });
      }
      const merged = { ...existing.toObject(), ...payload };
      if ('interviews' in payload) {
        if (effectiveStage(existing) < 3) {
          return res.status(400).json({ error: `${blockReason(existing, 4)} Interviews can be logged only after Stage 3.` });
        }
        const c = stageChecks(merged);
        const floor = c.hasOffer ? 6 : c.hasInterview ? 5 : 0;
        const current = effectiveStage(existing);
        if (!('placementStage' in payload) && floor > current) payload.placementStage = floor;
      }
      if ('placementStage' in payload) {
        const target = Number(payload.placementStage) || 0;
        if (target <= 3) {
          payload.placementStage = 0; // back to automatic stages
        } else {
          const current = effectiveStage(existing);
          // Moves triggered by logging an interview may jump straight to 5 / 6
          const viaInterview = 'interviews' in payload && target <= 6;
          const reason = viaInterview ? '' : (target === current ? '' : target < current ? '' : blockReason(merged, target));
          if (reason) return res.status(400).json({ error: reason });
          payload.placementStage = target;
        }
      }
    }
    const updated = await Student.findByIdAndUpdate(existing._id, { $set: payload }, { new: true, runValidators: true });
    // Fee edits keep balance / status in step with the ledger
    if ('courseFee' in payload || 'paidAmount' in payload) {
      applyFeeTotals(updated);
      await updated.save();
    }

    // Cascade student updates across linked collections (StudentLead, PlacementRecord, User, Portal activity)
    try {
      // Only this admission's own lead — matching on phone / email would also
      // overwrite unrelated leads that happen to share a number.
      const leadMatches = [];
      if (existing.leadId && mongoose.isValidObjectId(existing.leadId)) leadMatches.push({ _id: existing.leadId });
      if (existing.studentId) leadMatches.push({ admittedStudentId: existing.studentId });

      if (leadMatches.length > 0) {
        const leadUpdates = {};
        if (payload.name) leadUpdates.fullName = payload.name;
        if (payload.phone) leadUpdates.phone = payload.phone;
        if (payload.whatsappNumber) leadUpdates.whatsappNumber = payload.whatsappNumber;
        if (payload.email) leadUpdates.email = payload.email;
        if (payload.course) leadUpdates.course = payload.course;
        if (payload.branch) leadUpdates.branch = payload.branch;
        if (payload.location || payload.branch) leadUpdates.location = payload.location || payload.branch;
        if (payload.qualification) leadUpdates.education = payload.qualification;
        if (payload.passoutYear) leadUpdates.passoutYear = payload.passoutYear;
        if (payload.batchTiming) leadUpdates.batchTiming = payload.batchTiming;

        if (Object.keys(leadUpdates).length > 0) {
          await StudentLead.updateMany({ $or: leadMatches }, { $set: leadUpdates });
        }
      }

      // Sync CCCP Placement Record
      if (existing.studentId) {
        const plcUpdates = {};
        if (payload.name) plcUpdates.name = payload.name;
        if (payload.placementCompany) plcUpdates.company = payload.placementCompany;
        if (payload.placementRole) plcUpdates.role = payload.placementRole;
        if (Object.keys(plcUpdates).length > 0) {
          await PlacementRecord.updateMany(
            { $or: [{ studentId: existing.studentId }, { tfId: existing.studentId }] },
            { $set: plcUpdates }
          );
        }
      }

      // Sync Student Scholar user login account
      const userMatches = [];
      if (existing.email) userMatches.push({ email: existing.email });
      if (existing.studentId) userMatches.push({ studentId: existing.studentId });
      if (userMatches.length > 0) {
        const userUpdates = {};
        if (payload.name) userUpdates.name = payload.name;
        if (payload.email) userUpdates.email = payload.email;
        if (payload.location || payload.branch) userUpdates.branch = payload.location || payload.branch;
        if (Object.keys(userUpdates).length > 0) {
          await User.updateMany({ $or: userMatches }, { $set: userUpdates });
        }
      }

      // Sync denormalized student name in submissions, requests, feedback, tests
      if (existing.studentId && payload.name) {
        await Promise.all([
          StudentRequest.updateMany({ studentId: existing.studentId }, { $set: { studentName: payload.name } }),
          StudentSubmission.updateMany({ studentId: existing.studentId }, { $set: { studentName: payload.name } }),
          TestAttempt.updateMany({ studentId: existing.studentId }, { $set: { studentName: payload.name } }),
          ClassFeedback.updateMany({ studentId: existing.studentId }, { $set: { studentName: payload.name } })
        ]);
      }
    } catch (cascadeErr) {
      console.warn('Student update cascade error:', cascadeErr.message);
    }

    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/students/:id', async (req, res) => {
  try {
    const existing = await findStudentByAnyId(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Student not found' });
    if (!ownsStudent(req, existing)) return res.status(403).json(NOT_YOURS);
    await Student.findByIdAndDelete(existing._id);
    // Detach the linked lead (back to fee follow-up, so it is not left showing
    // as admitted), remove placement records, and switch off the portal login.
    const leadOr = [];
    if (existing.studentId) leadOr.push({ admittedStudentId: existing.studentId });
    if (existing.leadId && mongoose.isValidObjectId(existing.leadId)) leadOr.push({ _id: existing.leadId });
    const cleanup = [];
    if (leadOr.length) {
      cleanup.push(StudentLead.updateMany(
        { $or: leadOr, stage: 'admitted' },
        { $set: { stage: 'fee_followup', status: 'in_progress' }, $unset: { admittedStudentId: 1 } }
      ));
      cleanup.push(StudentLead.updateMany({ $or: leadOr }, { $unset: { admittedStudentId: 1 } }));
    }
    if (existing.studentId) {
      cleanup.push(PlacementRecord.deleteMany({ $or: [{ studentId: existing.studentId }, { tfId: existing.studentId }] }));
    }
    const email = String(existing.email || '').trim();
    if (email) {
      cleanup.push((async () => {
        // Same email may still belong to another admission (returning student)
        const stillStudent = await Student.exists(contactFilter(Student, { email }));
        if (!stillStudent) {
          await User.updateMany(
            { email: exactNameRx(email), createdFrom: 'admitted_student' },
            { $set: { status: 'Inactive' } }
          );
        }
      })());
    }
    const results = await Promise.allSettled(cleanup);
    results.filter((r) => r.status === 'rejected').forEach((r) => console.warn('Student delete cleanup:', r.reason?.message));
    res.json({ message: 'Student removed successfully' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ==========================================
// REAL CRM LEADS & PIPELINE API
// ==========================================
// Filter values typed by hand ("AMCT / CPC", "amct/cpc", "AMCT /CPC") are the
// same value: compare them with spaces removed and case ignored.
const filterCompactKey = (v) => String(v || '').toLowerCase().replace(/\s+/g, '');
const tidyFilterLabel = (v) => String(v || '').replace(/\s*\/\s*/g, ' / ').replace(/\s+/g, ' ').trim();
// Matches every spacing / case variant of a filter value, e.g. "AMCT / CPC" → /^\s*a\s*m\s*c\s*t\s*\/\s*c\s*p\s*c\s*$/i
const spacingInsensitiveRx = (v) => {
  const chars = [...filterCompactKey(v)];
  return new RegExp(`^\\s*${chars.map((c) => escapeRegex(c)).join('\\s*')}\\s*$`, 'i');
};
// Only real HR staff belong in the HR / Counsellor filter — not values like
// "Management" or "Instagram Chatting" that were typed into the owner field.
const isKnownStaffName = (val) => {
  const staff = staffNameCache.staff || [];
  if (!staffNameCache.loaded || !staff.length) return true; // roster unavailable: don't hide anyone
  const c = normStaffName(val).replace(/\s+/g, '');
  if (!c) return false;
  return staff.some((s) => s.compact === c || (s.words[0] && s.words[0].replace(/\s+/g, '') === c) || (c.length >= 4 && s.compact.startsWith(c)));
};

// Every stored spelling of a lead source, grouped under its one canonical name
// (see constants/leadSourceCanon.js). Cached 5 min — the list of raw values is small.
let leadSourceVariantCache = { at: 0, map: null };
async function leadSourceVariants(source) {
  if (!leadSourceVariantCache.map || Date.now() - leadSourceVariantCache.at > 5 * 60000) {
    const [names, badges] = await Promise.all([StudentLead.distinct('sourceName'), StudentLead.distinct('sourceBadge')]);
    const map = new Map();
    [...names, ...badges].forEach((raw) => {
      const canon = canonicalLeadSource(raw);
      if (!canon) return;
      if (!map.has(canon)) map.set(canon, new Set());
      map.get(canon).add(raw);
    });
    leadSourceVariantCache = { at: Date.now(), map };
  }
  const canon = canonicalLeadSource(source);
  return [...(leadSourceVariantCache.map.get(canon) || [])];
}

// ---- Transfer enquiries from one HR to another ----------------------------
// For HRs who were relieved / left: Branch Head & Business Lead (own branch),
// HR Team Lead (own team) and Department Head / Admin (everyone).
const RELIEVED_RX = /inactive|disabled|suspended|relieved/i;
async function leadTransferScope(req) {
  if (isScopedHr(req)) return null;
  const role = String(req.user?.role || '');
  const dept = String(req.user?.department || '').toLowerCase();
  const isBranchHead = isScopedBranchManager(req) || /branch\s*(manager|head)|business\s*lead/i.test(role) || Boolean(req.user?.isBranchManager);
  if (isBranchHead) {
    const branch = getBranchManagerBranch(req) || branchShort(req.user?.branch || '');
    if (!branch) return null;
    const bRx = new RegExp(escapeRegex(branch), 'i');
    const [active, relieved] = await Promise.all([
      branchHrNames(branch),
      User.find({ $and: [HR_STAFF, { status: RELIEVED_RX }, { branch: bRx }] }).select('name').lean()
    ]);
    return { kind: 'branch', label: `${branch} branch`, branch, branchRx: bRx, names: [...new Set([...active, ...relieved.map((u) => u.name)])] };
  }
  if (isHrTeamLeadUser(req)) {
    const team = (await hrTeamScopeNames(req)) || [];
    const or = [{ managerName: exactNameRx(req.user?.name || NO_MATCH_NAME) }];
    if (req.user?.id) or.push({ managerId: String(req.user.id) });
    const relieved = await User.find({ $and: [HR_STAFF, { status: RELIEVED_RX }, { $or: or }] }).select('name').lean();
    return { kind: 'team', label: 'your team', names: [...new Set([...team, ...relieved.map((u) => u.name)])] };
  }
  if (/\b(head|hod|director|founder|chief|admin)\b/i.test(role) || /admin|leadership/i.test(dept) || isHrLeaderUser(req)) {
    return { kind: 'all', label: 'all branches', names: null };
  }
  return null;
}
// Names are compared ignoring case, spaces and dots: "Aruna Shree" = "arunashree" = "Aruna.Shree"
const compactName = (v) => normName(v).replace(/[^a-z0-9]/g, '');
const inScope = (scope, name) => !scope.names || scope.names.some((n) => compactName(n) === compactName(name));
// Leads this HR owns: counsellor assigned, or allocated with no counsellor set
const leadOwnedBy = (name) => {
  const rx = exactNameRx(name);
  return { $or: [{ counselorAssigned: rx }, { $and: [{ $or: [{ counselorAssigned: { $in: ['', null] } }, { counselorAssigned: { $exists: false } }] }, { allocatedTo: rx }] }] };
};
const leadOwnedByAny = (names) => (names.length === 1 ? leadOwnedBy(names[0]) : { $or: names.map(leadOwnedBy) });
const OPEN_LEAD = { stage: { $nin: ['admitted', 'closed'] }, $or: [{ admittedStudentId: { $in: ['', null] } }, { admittedStudentId: { $exists: false } }] };
// "Aruna Shree" → matches any spacing / dots / case of the same letters
const looseNameRx = (v) => {
  const c = compactName(v);
  return c ? new RegExp(`^[\\s._-]*${c.split('').map((ch) => escapeRegex(ch)).join('[\\s._-]*')}[\\s._-]*$`, 'i') : new RegExp('^\\b$');
};

// Match a name written on records to a staff login: exact name, then the same
// letters ignoring spaces / dots, then a unique first name ("sindhu" = "Sindhu R",
// never "Sindhuja"; not used when two people share the first name).
let staffMatcherCache = { at: 0, findUser: null };
async function staffMatcher() {
  if (staffMatcherCache.findUser && Date.now() - staffMatcherCache.at < 60000) return staffMatcherCache.findUser;
  const users = (await User.find({}).select('name branch status role department').lean())
    .filter((u) => u.name && normalizeDept(u.department, u.role) !== 'student');
  const exact = new Map(); const byCompact = new Map(); const byFirst = new Map();
  users.forEach((u) => {
    const n = normName(u.name);
    if (!exact.has(n)) exact.set(n, u);
    const c = compactName(u.name);
    if (c && !byCompact.has(c)) byCompact.set(c, u);
    const f = n.split(' ')[0];
    if (f) byFirst.set(f, byFirst.has(f) ? null : u);
  });
  const findUser = (name) => {
    const n = normName(name);
    if (!n) return null;
    if (exact.has(n)) return exact.get(n);
    const c = byCompact.get(compactName(name));
    if (c) return c;
    if (!n.includes(' ')) { const f = byFirst.get(n); if (f) return f; }
    return null;
  };
  staffMatcherCache = { at: Date.now(), findUser };
  return findUser;
}
// Every way this person's name is written in a set of field values
async function nameSpellings(name, sources) {
  const findUser = await staffMatcher();
  const target = findUser(name);
  const key = target ? normName(target.name) : compactName(name);
  const lists = await Promise.all(sources.map(([Model, field]) => Model.distinct(field)));
  const out = new Set([String(name).trim()]);
  for (const v of lists.flat()) {
    const sv = String(v || '').trim();
    if (!sv) continue;
    const u = findUser(sv);
    if (target ? (u && normName(u.name) === key) : compactName(sv) === key) out.add(sv);
  }
  return [...out];
}
const LEAD_NAME_SOURCES = [[StudentLead, 'counselorAssigned'], [StudentLead, 'allocatedTo']];
// Enquiries of this branch (lead's branch, or added from this branch)
const branchLeadCond = (rx) => ({ $or: [{ branch: rx }, { location: rx }, { addedByBranch: rx }] });
// Branch Head: an HR whose login was deleted ("no login account") is still theirs
// when that name's enquiries belong to their branch — only those enquiries count.
async function orphanInBranch(scope, name) {
  if (scope?.kind !== 'branch' || !scope.branchRx) return false;
  const findUser = await staffMatcher();
  if (findUser(name)) return false;
  return Boolean(await StudentLead.exists({ $and: [leadOwnedBy(name), branchLeadCond(scope.branchRx)] }));
}

// Who can be moved from (incl. relieved HRs, with their enquiry counts) and to (active HRs).
// Different spellings of one person ("arunashree", "Aruna Shree") are one row.
router.get('/leads/transfer/options', async (req, res) => {
  try {
    const scope = await leadTransferScope(req);
    if (!scope) return res.status(403).json({ error: 'Only a Branch Head, Business Lead, HR Team Lead or Department Head can transfer enquiries.' });
    const findUser = await staffMatcher();
    const owner = { $ifNull: [{ $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$counselorAssigned', ''] } }, 0] }, '$counselorAssigned', '$allocatedTo'] }, ''] };
    // Branch / team: their HRs under any spelling (+ bare first names, checked below)
    const scopeRxs = scope.names
      ? scope.names.flatMap((n) => [looseNameRx(n), new RegExp(`^\\s*${escapeRegex(normName(n).split(' ')[0])}\\s*$`, 'i')])
      : null;
    const match = scopeRxs ? { $or: scopeRxs.flatMap((rx) => [{ counselorAssigned: rx }, { allocatedTo: rx }]) } : {};
    const [agg, users] = await Promise.all([
      StudentLead.aggregate([
        { $match: match },
        { $project: { owner, open: { $cond: [{ $and: [{ $not: [{ $in: ['$stage', ['admitted', 'closed']] }] }, { $in: [{ $ifNull: ['$admittedStudentId', ''] }, ['']] }] }, 1, 0] } } },
        { $group: { _id: '$owner', total: { $sum: 1 }, open: { $sum: '$open' } } }
      ]),
      User.find({}).select('name branch status role department').lean()
    ]);
    const userBy = new Map(users.filter((u) => u.name).map((u) => [normName(u.name), u]));
    const groups = new Map();
    for (const r of agg) {
      const raw = String(r._id || '').trim();
      if (!raw) continue;
      const u = findUser(raw);
      const canonical = u ? u.name : raw;
      if (!inScope(scope, canonical)) continue;
      const k = u ? `u:${normName(u.name)}` : `c:${compactName(raw)}`;
      const g = groups.get(k) || { name: canonical, user: u, spellings: new Set(), total: 0, open: 0 };
      g.spellings.add(raw);
      g.total += r.total; g.open += r.open;
      groups.set(k, g);
    }
    // Branch Head: names with no login (deleted users) on this branch's enquiries
    if (scope.kind === 'branch' && scope.branchRx) {
      const orphanAgg = await StudentLead.aggregate([
        { $match: branchLeadCond(scope.branchRx) },
        { $project: { owner, open: { $cond: [{ $and: [{ $not: [{ $in: ['$stage', ['admitted', 'closed']] }] }, { $in: [{ $ifNull: ['$admittedStudentId', ''] }, ['']] }] }, 1, 0] } } },
        { $group: { _id: '$owner', total: { $sum: 1 }, open: { $sum: '$open' } } }
      ]);
      for (const r of orphanAgg) {
        const raw = String(r._id || '').trim();
        if (!raw || findUser(raw)) continue;
        const k = `c:${compactName(raw)}`;
        const g = groups.get(k) || { name: raw, user: null, spellings: new Set(), total: 0, open: 0, branchOnly: true };
        if (!g.branchOnly) continue; // already counted in full
        g.spellings.add(raw);
        g.total += r.total; g.open += r.open;
        groups.set(k, g);
      }
    }
    const hrs = [...groups.values()].map((g) => ({
      name: g.name,
      // Other ways this name is written on enquiries (shown so they can be fixed)
      spellings: [...g.spellings].filter((x) => x !== g.name),
      total: g.total,
      open: g.open,
      branch: g.user?.branch || (g.branchOnly ? scope.branch : ''),
      status: g.user && RELIEVED_RX.test(g.user.status || '') ? 'Relieved' : (g.user ? 'Active' : 'Not a user'),
      branchOnly: Boolean(g.branchOnly)
    })).sort((a, b) => (a.status === 'Relieved' ? -1 : 0) - (b.status === 'Relieved' ? -1 : 0) || b.open - a.open);
    // Targets: active HR staff in scope
    const activeUsers = users.filter((u) => u.name && !RELIEVED_RX.test(u.status || '') && !isDeptHeadRole(u.role)
      && normalizeDept(u.department, u.role) === 'hr');
    const targets = (scope.names
      ? scope.names.filter((n) => { const u = userBy.get(normName(n)); return !u || !RELIEVED_RX.test(u.status || ''); })
          .map((n) => ({ name: n, branch: userBy.get(normName(n))?.branch || '' }))
      : activeUsers.map((u) => ({ name: u.name, branch: u.branch || '' })))
      .filter((t, i, arr) => arr.findIndex((x) => normName(x.name) === normName(t.name)) === i)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    res.json({ scope: scope.kind, scopeLabel: scope.label, hrs, targets });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// The enquiries of one HR (all spellings of their name), to pick from (?from=Name&mode=open|all)
router.get('/leads/transfer/preview', async (req, res) => {
  try {
    const scope = await leadTransferScope(req);
    if (!scope) return res.status(403).json({ error: 'Not allowed' });
    const from = String(req.query.from || '').trim();
    const orphan = from && !inScope(scope, from) && await orphanInBranch(scope, from);
    if (!from || (!inScope(scope, from) && !orphan)) return res.status(403).json({ error: `You can only transfer enquiries of HRs in ${scope.label}.` });
    const spellings = await nameSpellings(from, LEAD_NAME_SOURCES);
    const conds = [leadOwnedByAny(spellings)];
    if (req.query.mode !== 'all') conds.push(OPEN_LEAD);
    if (orphan) conds.push(branchLeadCond(scope.branchRx));
    const q = { $and: conds };
    const [leads, total] = await Promise.all([
      StudentLead.find(q).select('fullName phone course branch stage followUpDate enquiryDate createdAt').sort({ followUpDate: 1, createdAt: -1 }).limit(2000).lean(),
      StudentLead.countDocuments(q)
    ]);
    res.json({ leads, total });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Move enquiries: { from, to, mode: 'open' | 'all' | 'selected', leadIds, reason, includeDemos }
router.post('/leads/transfer', async (req, res) => {
  try {
    const scope = await leadTransferScope(req);
    if (!scope) return res.status(403).json({ error: 'Only a Branch Head, Business Lead, HR Team Lead or Department Head can transfer enquiries.' });
    const from = String(req.body?.from || '').trim();
    const to = String(req.body?.to || '').trim();
    const mode = ['open', 'all', 'selected'].includes(req.body?.mode) ? req.body.mode : 'open';
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (!from || !to) return res.status(400).json({ error: 'Choose both HRs.' });
    if (compactName(from) === compactName(to)) return res.status(400).json({ error: 'Choose a different HR to move the enquiries to (to fix how a name is spelled, use "Fix spelling everywhere").' });
    const orphan = !inScope(scope, from) && await orphanInBranch(scope, from);
    if ((!inScope(scope, from) && !orphan) || !inScope(scope, to)) return res.status(403).json({ error: `You can only move enquiries between HRs in ${scope.label}.` });
    const toUser = await User.findOne({ $and: [HR_STAFF, { name: exactNameRx(to) }] }).select('name status').lean();
    if (toUser && RELIEVED_RX.test(toUser.status || '')) return res.status(400).json({ error: `${toUser.name} is relieved — choose an active HR.` });
    const toName = toUser?.name || to;
    const spellings = await nameSpellings(from, LEAD_NAME_SOURCES);

    const conds = [leadOwnedByAny(spellings)];
    // Deleted user: only this branch's enquiries under that name
    if (orphan) conds.push(branchLeadCond(scope.branchRx));
    if (mode === 'open') conds.push(OPEN_LEAD);
    if (mode === 'selected') {
      const ids = (Array.isArray(req.body?.leadIds) ? req.body.leadIds : []).filter((id) => mongoose.isValidObjectId(id));
      if (!ids.length) return res.status(400).json({ error: 'Select at least one enquiry.' });
      conds.push({ _id: { $in: ids } });
    }
    const q = { $and: conds };
    const moving = await StudentLead.find(q).select('_id phone email').lean();
    if (!moving.length) return res.json({ success: true, moved: 0, demosMoved: 0 });

    const by = req.user?.name || '';
    const now = new Date();
    const upd = await StudentLead.updateMany(
      { _id: { $in: moving.map((l) => l._id) } },
      {
        $set: { counselorAssigned: toName, allocatedTo: toName, previousCounselor: from, transferredAt: now, transferredBy: by },
        $push: { transferHistory: { from, to: toName, by, at: now, reason } }
      }
    );

    // Their upcoming demos follow the enquiries, so outcome alerts reach the new HR
    let demosMoved = 0;
    if (req.body?.includeDemos !== false) {
      const phones = [...new Set(moving.map((l) => String(l.phone || '').replace(/\D/g, '').slice(-10)).filter((p) => p.length === 10))];
      if (phones.length) {
        const today = todayStr();
        const demoQ = {
          $and: [
            { $or: spellings.flatMap((n) => [{ bookedBy: exactNameRx(n) }, { counselor: exactNameRx(n) }]) },
            { status: { $in: ['booked', 'confirmed', 'pending'] } },
            { preferredDate: { $gte: today } }
          ]
        };
        const demos = await Demo.find(demoQ).select('_id phone').lean();
        const ids = demos.filter((d) => phones.includes(String(d.phone || '').replace(/\D/g, '').slice(-10))).map((d) => d._id);
        if (ids.length) {
          const r = await Demo.updateMany({ _id: { $in: ids } }, { $set: { bookedBy: toName, counselor: toName } });
          demosMoved = r.modifiedCount || 0;
        }
      }
    }

    const moved = upd.modifiedCount || 0;
    pushNotification({
      audience: 'hr',
      recipientName: toName,
      type: 'leads_transferred',
      title: `${moved} enquir${moved === 1 ? 'y' : 'ies'} moved to you from ${from}`,
      message: `${by || 'Your lead'} transferred ${moved} enquir${moved === 1 ? 'y' : 'ies'}${demosMoved ? ` and ${demosMoved} upcoming demo${demosMoved === 1 ? '' : 's'}` : ''} to you${reason ? ` · ${reason}` : ''}. Check Pipeline & Follow-ups.`,
      createdBy: by
    }).catch(() => {});
    console.log(`[lead-transfer] ${by}: ${moved} leads ${from} → ${toName} (${mode})${demosMoved ? `, ${demosMoved} demos` : ''}`);
    res.json({ success: true, moved, demosMoved, to: toName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fix spelling everywhere: rewrite every other spelling of this person's name
// ("arunashree", "aruna shree") to their login name on enquiries, admitted
// students, demos and call recordings — so all their data counts as one person.
const NAME_FIELDS = [
  [StudentLead, ['counselorAssigned', 'allocatedTo', 'spokenBy', 'addedBy']],
  [Student, ['hrName', 'counselor', 'counselorName']],
  [Demo, ['bookedBy', 'counselor']],
  [CallRecording, ['counselorName']]
];
router.post('/leads/transfer/fix-spellings', async (req, res) => {
  try {
    const scope = await leadTransferScope(req);
    if (!scope) return res.status(403).json({ error: 'Only a Branch Head, Business Lead, HR Team Lead or Department Head can do this.' });
    const name = String(req.body?.name || '').trim();
    const findUser = await staffMatcher();
    const user = findUser(name);
    if (!user) return res.status(400).json({ error: `No staff login matches "${name}", so there is no correct spelling to change it to.` });
    if (!inScope(scope, user.name)) return res.status(403).json({ error: `You can only fix names of HRs in ${scope.label}.` });
    const sources = NAME_FIELDS.flatMap(([Model, fields]) => fields.map((f) => [Model, f]));
    const spellings = (await nameSpellings(user.name, sources)).filter((x) => x !== user.name);
    if (!spellings.length) return res.json({ success: true, name: user.name, spellings: [], updated: 0 });
    let updated = 0;
    for (const [Model, fields] of NAME_FIELDS) {
      for (const f of fields) {
        const r = await Model.updateMany({ [f]: { $in: spellings } }, { $set: { [f]: user.name } });
        updated += r.modifiedCount || 0;
      }
    }
    clearHrDashboardCache();
    try { invalidateStaffNames(); } catch (_) { /* optional */ }
    console.log(`[name-fix] ${req.user?.name}: ${spellings.join(', ')} → ${user.name} (${updated} records)`);
    res.json({ success: true, name: user.name, spellings, updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/leads/filter-options', async (req, res) => {
  try {
    await ensureStaffNamesLoaded();
    const cacheKey = `ldFilterOpts:${req.user?.name || ''}|${req.user?.role || ''}|${req.user?.branch || ''}|${(req.hrTeamNames || []).join(',')}|${req.originalUrl}`;
    const cached = getHrCache(cacheKey);
    if (cached) return res.json(cached);
    const matchConds = [];
    let deskBranch = ''; // set when this is a Branch Head desk (own branch, or opened by Admin / Leadership)
    if (req.hrTeamNames) {
      matchConds.push(ownerAnyQuery(req.hrTeamNames, LEAD_OWNER_FIELDS, BRANCH_FIELDS_LEAD));
    } else if (isScopedHr(req) && req.user?.name) {
      matchConds.push(leadOwnerQuery(req.user.name, req.user?.branch || ''));
    } else if (isScopedBranchManager(req)) {
      const bmBranch = getBranchManagerBranch(req);
      deskBranch = bmBranch;
      if (bmBranch) matchConds.push(await branchAllocationQuery(bmBranch));
    } else if (req.query.branch && req.query.branch !== 'all') {
      // Branch desk opened by Admin / Leadership: only that branch's HRs & values
      deskBranch = branchShort(String(req.query.branch));
      matchConds.push(await branchAllocationQuery(deskBranch));
    }
    const matchQuery = matchConds.length > 0 ? { $and: matchConds } : {};

    const [agg] = await StudentLead.aggregate([
      { $match: matchQuery },
      {
        $group: {
          _id: null,
          counselors: { $addToSet: '$counselorAssigned' },
          branches: { $addToSet: '$branch' },
          courses: { $addToSet: '$course' },
          sources: { $addToSet: '$sourceName' },
          months: { $addToSet: '$enquiryMonth' }
        }
      }
    ]);
    const counselors = agg?.counselors || [];
    const branches = agg?.branches || [];
    const courses = agg?.courses || [];
    const sources = agg?.sources || [];
    const months = agg?.months || [];

    const PLACEHOLDERS = new Set(['n/a', 'na', 'none', 'nil', 'null', 'undefined', 'unknown', 'not mentioned']);
    const toTitleCase = (str) =>
      str.replace(/\w\S*/g, (w) => (w.length <= 2 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()));

    const cleanSorted = (arr, { desc = false, mode = 'title' } = {}) => {
      const map = new Map();
      (arr || []).forEach((raw) => {
        const val = tidyFilterLabel(raw);
        if (!val) return;
        // Skip punctuation-only ('-', '--', '`') and pure numbers/phone numbers
        if (!/[a-zA-Z]/.test(val)) return;
        if (PLACEHOLDERS.has(val.toLowerCase())) return;
        const key = filterCompactKey(val); // "AMCT / CPC" = "amct/cpc" = "AMCT /CPC"
        if (!map.has(key)) {
          const formatted = mode === 'upper' ? val.toUpperCase() : mode === 'raw' ? val : toTitleCase(val);
          map.set(key, formatted);
        }
      });
      return Array.from(map.values()).sort((a, b) => (desc ? b.localeCompare(a) : a.localeCompare(b)));
    };

    // Branch desk: the HR filter lists the staff who WORK in this branch (its HRs,
    // Branch Head, Department Head) — not every counsellor whose name appears on
    // one of the branch's leads (old staff, other branches' HRs, typed-in values).
    // Same people whose allocated leads make up the branch desk (branchHrNames),
    // so every name in the filter has data and every lead's owner is in the filter.
    let branchCounselors = null;
    if (deskBranch) {
      const names = await branchLeadOwnerNames(deskBranch);
      if (names.length) branchCounselors = cleanSorted(names, { mode: 'title' });
    }

    const cleanMonths = (arr) =>
      Array.from(new Set((arr || []).map((v) => String(v || '').trim()).filter((v) => /^\d{4}-\d{2}$/.test(v))))
        .sort((a, b) => b.localeCompare(a));

    res.json(setHrCache(cacheKey, {
      counselors: branchCounselors || cleanSorted(counselors, { mode: 'title' }).filter(isKnownStaffName),
      branches: cleanSorted(branches, { mode: 'title' }),
      courses: cleanSorted(courses, { mode: 'upper' }),
      sources: cleanSorted((sources || []).map(canonicalLeadSource), { mode: 'raw' }),
      months: cleanMonths(months)
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Students whose OWN branch is `branch` (branch → leadBranch → location) — not
// other branches' students that this branch's HRs admitted. Used by the Fees
// ledger (branchOnly=true) and the branch Home page.
async function strictBranchStudentCond(branch) {
  // Every spelling of this branch: the Branch record's name, code and aliases
  // ("Saravanampatti (CBE)", "SVM" …) — same words matchBranch() uses
  const list = await branchList();
  const b = matchBranch(branch, list) || matchBranch(branchShort(branch), list);
  const keys = Array.from(new Set((b ? [b.name, b.code, ...(b.aliases || [])] : [branchShort(branch)])
    .map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)));
  const pattern = `(^|[^a-z0-9])(${keys.map((k) => escapeRegex(k)).join('|')})([^a-z0-9]|$)`;
  const str = (f) => ({ $convert: { input: f, to: 'string', onError: '', onNull: '' } });
  return { $expr: { $regexMatch: {
    input: { $toLower: { $let: {
      vars: { b: str('$branch'), lb: str('$leadBranch'), loc: str('$location') },
      in: { $cond: [{ $ne: ['$$b', ''] }, '$$b', { $cond: [{ $ne: ['$$lb', ''] }, '$$lb', '$$loc'] }] }
    } } },
    regex: pattern
  } } };
}

// Month-wise overall totals for the Branch Head / HR Department Head Home page:
// enquiries, calls, demos booked, admissions and fees for one month (default:
// this month, IST). Branch Head → their branch; Department Head / Admin → all
// branches (or ?branch=). Individual counsellors and Team Leads are refused.
router.get('/hr/month-summary', async (req, res) => {
  try {
    if (isScopedHr(req) || (req.hrTeamNames && !isScopedBranchManager(req))) {
      return res.status(403).json({ error: 'Month summary is for Branch Heads and the HR Department Head' });
    }
    await ensureStaffNamesLoaded();
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : todayStr().slice(0, 7);
    const branch = isScopedBranchManager(req) ? getBranchManagerBranch(req) : String(req.query.branch || '').trim();
    const useBranch = branch && branch !== 'all';
    const cacheKey = `ms:${month}|${useBranch ? branch : 'all'}`;
    const cached = getHrCache(cacheKey);
    if (cached) return res.json(cached);

    const [y, m] = month.split('-').map(Number);
    const startUtc = new Date(Date.UTC(y, m - 1, 1) - 330 * 60000);
    const endUtc = new Date(Date.UTC(y, m, 1) - 330 * 60000);
    const inMonth = (v) => String(dayKeyIst(v) || '').slice(0, 7) === month;
    const and = (...conds) => { const c = conds.filter(Boolean); return c.length ? (c.length === 1 ? c[0] : { $and: c }) : {}; };

    const leadScope = useBranch ? await branchAllocationQuery(branch) : null;
    // Same students as the branch's Admitted Students page: admitted by this
    // branch's HRs, or with this branch on the record
    const studentScope = useBranch ? await branchStudentQuery(branch) : null;
    const bRx = useBranch ? new RegExp(escapeRegex(branchShort(branch)), 'i') : null;
    const demoScope = bRx ? { $or: [{ location: bRx }, { branch: bRx }] } : null;
    let callScope = null;
    if (useBranch) {
      const staff = (await User.find({ $and: [HR_STAFF, { branch: bRx }, ACTIVE_USER] }).select('name role').lean())
        .filter((u) => !isDeptHeadRole(u.role));
      callScope = { counselorName: { $in: [...(isScopedBranchManager(req) ? [req.user?.name] : []), ...staff.map((u) => u.name)].filter(Boolean).map((n) => exactNameRx(n)) } };
    }

    const enquiryCond = { $or: [
      { enquiryMonth: month },
      { enquiryMonth: { $in: [null, ''] }, createdAt: { $gte: startUtc, $lt: endUtc } }
    ] };
    const startIso = startUtc.toISOString();
    const endIso = endUtc.toISOString();
    const studentCand = { $or: [
      { registeredAt: { $gte: startUtc, $lt: endUtc } },
      { admissionDate: { $gte: startUtc, $lt: endUtc } },
      { createdAt: { $gte: startUtc, $lt: endUtc } },
      { 'receipts.date': { $regex: `^${month}` } },
      { 'receipts.at': { $gte: startUtc, $lt: endUtc } },
      { 'receipts.at': { $gte: startIso, $lt: endIso } }
    ] };

    // Outstanding balance of a student: pendingBalance, else course fee − paid
    const BAL = { $max: [0, { $ifNull: ['$pendingBalance', { $subtract: [{ $convert: { input: '$courseFee', to: 'double', onError: 0, onNull: 0 } }, { $convert: { input: '$paidAmount', to: 'double', onError: 0, onNull: 0 } }] }] }] };
    const todayKey = todayStr();
    const [enquiries, demoList, students, calls, connected, studentTotals, pendingAgg, dueThisMonth, enquiryDays] = await Promise.all([
      StudentLead.countDocuments(and(leadScope, enquiryCond)),
      Demo.find(and(demoScope, { createdAt: { $gte: startUtc, $lt: endUtc } })).select('status').lean(),
      Student.find(and(studentScope, studentCand)).select('registeredAt admissionDate createdAt receipts paidAmount mode').lean(),
      CallLog.countDocuments(and(callScope, { date: { $regex: `^${month}` } })),
      CallLog.countDocuments(and(callScope, { date: { $regex: `^${month}` }, connected: true })),
      // All students of the branch (not just this month): online vs offline (classroom)
      Student.aggregate([
        { $match: and(studentScope) },
        { $group: { _id: null, total: { $sum: 1 }, online: { $sum: { $cond: [{ $eq: ['$mode', 'Classroom'] }, 0, 1] } }, offline: { $sum: { $cond: [{ $eq: ['$mode', 'Classroom'] }, 1, 0] } } } }
      ]),
      // Fees still to collect (all students of the branch) and the overdue part
      Student.aggregate([
        { $match: and(studentScope) },
        { $project: { bal: BAL, due: { $ifNull: ['$nextDueDate', ''] } } },
        { $match: { bal: { $gt: 0 } } },
        { $group: {
          _id: null, amount: { $sum: '$bal' }, count: { $sum: 1 },
          overdueAmount: { $sum: { $cond: [{ $and: [{ $ne: ['$due', ''] }, { $lt: ['$due', todayKey] }] }, '$bal', 0] } },
          overdueCount: { $sum: { $cond: [{ $and: [{ $ne: ['$due', ''] }, { $lt: ['$due', todayKey] }] }, 1, 0] } }
        } }
      ]),
      // Instalments falling due on each day of the month (still unpaid)
      Student.aggregate([
        { $match: and(studentScope, { nextDueDate: { $regex: `^${month}` } }) },
        { $project: { bal: BAL, due: '$nextDueDate' } },
        { $match: { bal: { $gt: 0 } } },
        { $group: { _id: '$due', amount: { $sum: '$bal' }, count: { $sum: 1 } } }
      ]),
      // Enquiries per day: the enquiry date when it is in this month, else the day it was added
      StudentLead.aggregate([
        { $match: and(leadScope, enquiryCond) },
        { $project: { d: { $cond: [
          { $regexMatch: { input: { $convert: { input: '$enquiryDate', to: 'string', onError: '', onNull: '' } }, regex: `^${month}-\\d{2}` } },
          { $substrCP: [{ $convert: { input: '$enquiryDate', to: 'string', onError: '', onNull: '' } }, 0, 10] },
          { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }
        ] } } },
        { $group: { _id: '$d', n: { $sum: 1 } } }
      ])
    ]);

    let admissions = 0;
    let admissionsOnline = 0;
    let admissionsOffline = 0;
    let fees = 0;
    let feesNew = 0; // paid by students admitted this month
    const days = new Map(); // YYYY-MM-DD → { admissions, online, offline, collected }
    const day = (k) => { if (!days.has(k)) days.set(k, { admissions: 0, online: 0, offline: 0, collected: 0 }); return days.get(k); };
    for (const s of students) {
      const admKey = dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt);
      const admittedThisMonth = String(admKey).slice(0, 7) === month;
      if (admittedThisMonth) {
        const offline = s.mode === 'Classroom';
        admissions += 1;
        if (offline) admissionsOffline += 1; else admissionsOnline += 1;
        const d = day(admKey);
        d.admissions += 1;
        if (offline) d.offline += 1; else d.online += 1;
      }
      const receipts = Array.isArray(s.receipts) ? s.receipts : [];
      if (receipts.length) {
        for (const r of receipts) {
          if (!inMonth(r.date || r.at)) continue;
          const amt = Number(r.amount) || 0;
          fees += amt;
          if (admittedThisMonth) feesNew += amt;
          day(dayKeyIst(r.date || r.at)).collected += amt;
        }
      } else if (admittedThisMonth) {
        fees += Number(s.paidAmount) || 0;
        feesNew += Number(s.paidAmount) || 0;
        day(admKey).collected += Number(s.paidAmount) || 0;
      }
    }
    const dueBy = new Map(dueThisMonth.map((r) => [r._id, r]));
    const enqBy = new Map(enquiryDays.map((r) => [r._id, r.n]));
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dayRows = [];
    for (let d = 1; d <= lastDay; d++) {
      const k = `${month}-${String(d).padStart(2, '0')}`;
      if (k > todayKey && !dueBy.has(k) && !enqBy.has(k)) continue; // future days only when something falls due
      const row = days.get(k) || { admissions: 0, online: 0, offline: 0, collected: 0 };
      const due = dueBy.get(k);
      dayRows.push({ date: k, enquiries: enqBy.get(k) || 0, ...row, dueAmount: Math.round(due?.amount || 0), dueCount: due?.count || 0 });
    }
    const st = studentTotals[0] || {};
    const pd = pendingAgg[0] || {};
    const demosAttended = demoList.filter((d) => ['attended', 'completed', 'fee'].includes(String(d.status || '').toLowerCase())).length;

    res.json(setHrCache(cacheKey, {
      month,
      branch: useBranch ? branch : 'all',
      enquiries,
      calls,
      connected,
      demosBooked: demoList.length,
      demosAttended,
      admissions,
      admissionsOnline,
      admissionsOffline,
      fees,
      feesNew,
      feesInstalments: fees - feesNew,
      conversion: enquiries ? Math.round((admissions / enquiries) * 1000) / 10 : 0,
      students: { total: st.total || 0, online: st.online || 0, offline: st.offline || 0 },
      pending: { amount: Math.round(pd.amount || 0), count: pd.count || 0, overdueAmount: Math.round(pd.overdueAmount || 0), overdueCount: pd.overdueCount || 0 },
      days: dayRows
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/hr/lead-counts', async (req, res) => {
  try {
    await ensureStaffNamesLoaded();
    const countsCacheKey = `lc:${req.user?.name || ''}|${req.user?.role || ''}|${req.user?.branch || ''}|${(req.hrTeamNames || []).join(',')}|${req.originalUrl}`;
    const cachedCounts = getHrCache(countsCacheKey);
    if (cachedCounts) return res.json(cachedCounts);
    const { branch, counselor } = req.query;
    const matchConds = [];
    const effectiveCounselor = isScopedHr(req) ? req.user?.name : counselor;
    const isBM = isScopedBranchManager(req);
    const effectiveBranch = isBM ? getBranchManagerBranch(req) : branch;

    const allocationDesk = !req.hrTeamNames && !isScopedHr(req) && effectiveBranch && effectiveBranch !== 'all';
    if (req.hrTeamNames) {
      matchConds.push(ownerAnyQuery(pickTeamNames(req.hrTeamNames, counselor), LEAD_OWNER_FIELDS, BRANCH_FIELDS_LEAD));
    } else if (allocationDesk) {
      // Branch desk counts: only leads allocated to this branch's HRs
      matchConds.push(await branchAllocationQuery(effectiveBranch, counselor));
    } else if (effectiveCounselor && effectiveCounselor !== 'all') {
      const ownerBranch = isScopedHr(req) ? (req.user?.branch || '') : (effectiveBranch && effectiveBranch !== 'all' ? effectiveBranch : '');
      matchConds.push(isScopedHr(req) ? leadOwnerQuery(effectiveCounselor, ownerBranch) : leadOwnerQueryMulti(effectiveCounselor, ownerBranch));
    }
    if (!allocationDesk && effectiveBranch && effectiveBranch !== 'all') {
      matchConds.push({ branch: { $regex: new RegExp(escapeRegex(effectiveBranch.trim()), 'i') } });
    }
    // The pipeline's dropdown filters, applied exactly as GET /leads applies them,
    // so the All / Overdue / Today ... pills count the full filtered set (not
    // just the page of leads loaded in the browser).
    const { course: fCourse, source: fSource, enquiryMonth: fMonth, search: fSearch, stage: fStage } = req.query;
    const fCourseCond = courseFilterCond(fCourse);
    if (fCourseCond) matchConds.push(fCourseCond);
    const fSourceCond = await sourceFilterCond(fSource);
    if (fSourceCond) matchConds.push(fSourceCond);
    if (fMonth && fMonth !== 'all') matchConds.push({ enquiryMonth: String(fMonth).trim() });
    if (fSearch) {
      const searchRegex = { $regex: escapeRegex(String(fSearch).trim()), $options: 'i' };
      matchConds.push({ $or: [{ fullName: searchRegex }, { phone: searchRegex }, { email: searchRegex }, { location: searchRegex }, { course: searchRegex }] });
    }
    const fStageCond = stageFilterCond(fStage);
    if (fStageCond) matchConds.push(fStageCond);
    const matchQuery = matchConds.length > 0 ? { $and: matchConds } : {};

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;

    const studentMatchConds = [];
    if (req.hrTeamNames) {
      studentMatchConds.push(ownerAnyQuery(pickTeamNames(req.hrTeamNames, counselor), STUDENT_OWNER_FIELDS, BRANCH_FIELDS_STUDENT));
    } else if (allocationDesk) {
      // Branch desk: same rule as the Admitted Students list (GET /students)
      studentMatchConds.push(await branchStudentQuery(effectiveBranch, counselor));
    } else if (effectiveCounselor && effectiveCounselor !== 'all') {
      const ownerBranch = isScopedHr(req) ? (req.user?.branch || '') : (effectiveBranch && effectiveBranch !== 'all' ? effectiveBranch : '');
      const who = isScopedHr(req) ? [effectiveCounselor] : splitCounselorParam(effectiveCounselor);
      studentMatchConds.push({ $or: who.map((n) => ownerQueryWithBranch(n, ownerBranch, STUDENT_OWNER_FIELDS, BRANCH_FIELDS_STUDENT)) });
    } else if (effectiveBranch && effectiveBranch !== 'all') {
      const bRx = new RegExp(escapeRegex(effectiveBranch.trim()), 'i');
      studentMatchConds.push({ $or: [{ branch: bRx }, { location: bRx }, { leadBranch: bRx }] });
    }
    const studentQuery = studentMatchConds.length > 0 ? { $and: studentMatchConds } : {};

    const [aggResult, totalStudents] = await Promise.all([
      StudentLead.aggregate([
        { $match: matchQuery },
        {
          $facet: {
            summary: [
              {
                $group: {
                  _id: null,
                  totalLeads: { $sum: 1 },
                  newToday: { $sum: { $cond: [{ $gte: ['$createdAt', todayStart] }, 1, 0] } },
                  admittedCount: {
                    $sum: {
                      $cond: [
                        // Admitted = an actual admission (student record) exists — same as the Admitted Students tab
                        { $or: [{ $ne: [{ $ifNull: ['$admittedStudentId', ''] }, ''] }, { $ne: [{ $ifNull: ['$studentId', ''] }, ''] }] },
                        1,
                        0
                      ]
                    }
                  },
                  doneCount: {
                    $sum: {
                      $cond: [
                        // Done = no admission yet, but the lead's flow is finished (incl. stage "admitted"
                        // without a student record) — same rule as the pipeline's Done column
                        {
                          $and: [
                            { $eq: [{ $ifNull: ['$admittedStudentId', ''] }, ''] },
                            { $eq: [{ $ifNull: ['$studentId', ''] }, ''] },
                            {
                              $or: [
                                { $in: ['$stage', ['done', 'closed', 'admitted']] },
                                { $eq: [{ $toLower: { $ifNull: ['$status', ''] } }, 'completed'] },
                                { $in: [{ $toLower: { $ifNull: ['$followUpStatus', ''] } }, ['done', 'no_followup_needed', 'not_interested']] }
                              ]
                            }
                          ]
                        },
                        1,
                        0
                      ]
                    }
                  },
                  demoCount: {
                    $sum: { $cond: [{ $in: ['$stage', ['demo_booked', 'demo_attended']] }, 1, 0] }
                  },
                  feeCount: {
                    $sum: { $cond: [{ $eq: ['$stage', 'fee_followup'] }, 1, 0] }
                  },
                  todayCount: {
                    $sum: { $cond: [{ $eq: ['$followUpDate', todayKey] }, 1, 0] }
                  },
                  tomorrowCount: {
                    $sum: { $cond: [{ $eq: ['$followUpDate', tomorrowKey] }, 1, 0] }
                  },
                  overdueCount: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $not: [{ $in: ['$stage', ['admitted', 'done', 'closed']] }] },
                            { $eq: [{ $ifNull: ['$admittedStudentId', ''] }, ''] },
                            {
                              $or: [
                                { $and: [{ $ne: [{ $ifNull: ['$followUpDate', ''] }, ''] }, { $lt: ['$followUpDate', todayKey] }] },
                                { $and: [{ $eq: [{ $ifNull: ['$followUpDate', ''] }, ''] }, { $eq: ['$stage', 'new'] }] }
                              ]
                            }
                          ]
                        },
                        1,
                        0
                      ]
                    }
                  }
                }
              }
            ],
            byCounselor: [
              {
                $group: {
                  _id: {
                    counselor: { $ifNull: ['$counselorAssigned', ''] },
                    branch: { $ifNull: ['$branch', ''] }
                  },
                  totalLeads: { $sum: 1 },
                  // This month's enquiries (enquiryMonth, set on every add / bulk upload) — for month-wise conversion
                  monthLeads: { $sum: { $cond: [{ $eq: ['$enquiryMonth', currentMonthKey()] }, 1, 0] } },
                  newToday: { $sum: { $cond: [{ $gte: ['$createdAt', todayStart] }, 1, 0] } },
                  fuToday: { $sum: { $cond: [{ $eq: ['$followUpDate', todayKey] }, 1, 0] } },
                  overdue: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $not: [{ $in: ['$stage', ['admitted', 'done', 'closed']] }] },
                            { $eq: [{ $ifNull: ['$admittedStudentId', ''] }, ''] },
                            { $ne: [{ $ifNull: ['$followUpDate', ''] }, ''] },
                            { $lt: ['$followUpDate', todayKey] }
                          ]
                        },
                        1,
                        0
                      ]
                    }
                  }
                }
              }
            ]
          }
        }
      ]),
      Student.countDocuments(studentQuery)
    ]);

    const s = aggResult?.[0]?.summary?.[0] || {};
    const byCounselor = (aggResult?.[0]?.byCounselor || []).map((r) => ({
      counselor: r._id?.counselor || '',
      branch: r._id?.branch || '',
      totalLeads: r.totalLeads || 0,
      monthLeads: r.monthLeads || 0,
      newToday: r.newToday || 0,
      fuToday: r.fuToday || 0,
      overdue: r.overdue || 0
    }));

    res.json(setHrCache(countsCacheKey, {
      totalLeads: s.totalLeads || 0,
      newToday: s.newToday || 0,
      overdueCount: s.overdueCount || 0,
      todayCount: s.todayCount || 0,
      tomorrowCount: s.tomorrowCount || 0,
      demoCount: s.demoCount || 0,
      feeCount: s.feeCount || 0,
      doneCount: s.doneCount || 0,
      admittedCount: s.admittedCount || 0,
      totalStudents: totalStudents || 0,
      byCounselor
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/leads', async (req, res) => {
  try {
    await ensureStaffNamesLoaded();
    const { search, stage, branch, course, source, enquiryMonth } = req.query;
    // Counsellors are always pinned to their own leads; Branch Managers are pinned to their branch
    const counselor = isScopedHr(req) ? req.user?.name : req.query.counselor;
    const isBM = isScopedBranchManager(req);
    const targetBranch = isBM ? getBranchManagerBranch(req) : branch;
    const baseConditions = [];
    const allocationDesk = !req.hrTeamNames && !isScopedHr(req) && targetBranch && targetBranch !== 'all';
    if (req.hrTeamNames) {
      baseConditions.push(ownerAnyQuery(pickTeamNames(req.hrTeamNames, req.query.counselor), LEAD_OWNER_FIELDS, BRANCH_FIELDS_LEAD));
    } else if (allocationDesk) {
      // Branch desk: only leads allocated to this branch's HRs (optionally one of them)
      baseConditions.push(await branchAllocationQuery(targetBranch, req.query.counselor));
    } else if (counselor && counselor !== 'all') {
      const ownerBranch = isScopedHr(req) ? (req.user?.branch || '') : (branch && branch !== 'all' ? branch : '');
      baseConditions.push(isScopedHr(req) ? leadOwnerQuery(counselor, ownerBranch) : leadOwnerQueryMulti(counselor, ownerBranch));
    }
    if (!allocationDesk && targetBranch && targetBranch !== 'all') {
      baseConditions.push({ branch: { $regex: new RegExp(escapeRegex(targetBranch.trim()), 'i') } });
    }
    const courseCond = courseFilterCond(course);
    if (courseCond) baseConditions.push(courseCond);
    // "Instagram Chatting" also finds leads saved as "Instagram Chat", "Instragram", ...
    const sourceCond = await sourceFilterCond(source);
    if (sourceCond) baseConditions.push(sourceCond);
    if (enquiryMonth && enquiryMonth !== 'all') {
      baseConditions.push({ enquiryMonth: String(enquiryMonth).trim() });
    }
    if (search) {
      const searchRegex = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
      baseConditions.push({
        $or: [
          { fullName: searchRegex },
          { phone: searchRegex },
          { email: searchRegex },
          { location: searchRegex },
          { course: searchRegex }
        ]
      });
    }
    const andConditions = [...baseConditions];
    const stageCond = stageFilterCond(stage);
    if (stageCond) andConditions.push(stageCond);
    const baseQuery = baseConditions.length > 0 ? { $and: baseConditions } : {};
    const query = andConditions.length > 0 ? { $and: andConditions } : {};

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const stages = [
      { key: 'new', label: '1. New Leads', count: 0, color: '#0f172a' },
      { key: 'contacted', label: '2. Contacted / Follow-up', count: 0, color: '#0284c7' },
      { key: 'demo_booked', label: '3. Demo Booked', count: 0, color: '#7c3aed' },
      { key: 'demo_attended', label: '4. Demo Attended', count: 0, color: '#059669' },
      { key: 'fee_followup', label: '5. Fee Discussion', count: 0, color: '#ea580c' },
      { key: 'admitted', label: '6. Admitted & Enrolled', count: 0, color: '#10b981' },
      { key: 'not_mentioned', label: '7. Not Mentioned', count: 0, color: '#64748b' }
    ];

    const stageAggPromise = StudentLead.aggregate([
      { $match: baseQuery },
      { $group: { _id: '$stage', count: { $sum: 1 } } }
    ]);

    // Board view (?perStage=N): the newest N leads of EVERY stage, so one busy
    // stage (e.g. hundreds of just-admitted students) can't crowd the others off.
    // Uses per-bucket index-backed .limit(perStage) queries (avoids $facet 100MB
    // memory errors on large Dept Head / Branch Head datasets) + 25s cache.
    const perStage = Math.min(300, Math.max(0, parseInt(req.query.perStage, 10) || 0));
    if (perStage) {
      const leadsCacheKey = `leadsBoard:${req.user?.name || ''}|${req.user?.role || ''}|${req.user?.branch || ''}|${(req.hrTeamNames || []).join(',')}|${req.originalUrl}`;
      const cachedBoard = getHrCache(leadsCacheKey);
      if (cachedBoard) return res.json(cachedBoard);

      const SID = { admittedStudentId: { $nin: [null, ''] } };
      const NO_SID = { admittedStudentId: { $in: [null, ''] } };
      const KNOWN = ['new', 'contacted', 'demo_booked', 'demo_attended', 'fee_followup', 'done', 'admitted', 'not_mentioned'];
      const buckets = [
        SID,
        { $and: [NO_SID, { $or: [{ stage: 'new' }, { stage: { $in: [null, ''] } }] }] },
        ...KNOWN.filter((k) => k !== 'new').map((k) => ({ $and: [NO_SID, { stage: k }] })),
        { $and: [NO_SID, { stage: { $nin: [...KNOWN, null, ''] } }] }
      ];
      const withQuery = (b) => (Object.keys(query).length ? { $and: [query, b] } : b);
      const [lists, totalCount, stageCounts] = await Promise.all([
        Promise.all(buckets.map((b) => StudentLead.find(withQuery(b)).select('-whatsappMessages').sort({ createdAt: -1 }).limit(perStage).lean())),
        StudentLead.countDocuments(query),
        stageAggPromise
      ]);
      stageCounts.forEach((row) => {
        const match = stages.find((s) => s.key === row._id);
        if (match) match.count = row.count;
      });
      const seen = new Set();
      const leads = lists.flat()
        .filter((l) => { const k = String(l._id); if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      return res.json(setHrCache(leadsCacheKey, { leads, stages, totalCount, page: 1, limit: leads.length, totalPages: 1, perStage }));
    }

    if (hasPagination) {
      const [leads, totalCount, stageCounts] = await Promise.all([
        StudentLead.find(query).select('-whatsappMessages').sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
        StudentLead.countDocuments(query),
        stageAggPromise
      ]);
      stageCounts.forEach((row) => {
        const match = stages.find((s) => s.key === row._id);
        if (match) match.count = row.count;
      });
      return res.json({
        leads,
        stages,
        totalCount,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(totalCount / limitNum))
      });
    }

    const [leads, stageCounts] = await Promise.all([
      StudentLead.find(query).select('-whatsappMessages').sort({ createdAt: -1 }).lean(),
      stageAggPromise
    ]);
    stageCounts.forEach((row) => {
      const match = stages.find((s) => s.key === row._id);
      if (match) match.count = row.count;
    });

    res.json({
      leads,
      stages,
      totalCount: leads.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "YYYY-MM" for the current month — the default enquiryMonth tag when none is supplied.
function currentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// "YYYY-MM" out of an "YYYY-MM-DD" enquiry date string, or '' if it doesn't match.
function monthKeyFromDateStr(s) {
  const m = String(s || '').match(/^(\d{4}-\d{2})/);
  return m ? m[1] : '';
}

// Short month name ("Oct") from a "YYYY-MM" key — populates the legacy
// Student.enqDate field so older UI reading it keeps working.
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortMonthFromKey(key) {
  const m = String(key || '').match(/^\d{4}-(\d{2})$/);
  if (!m) return '';
  const idx = Number(m[1]) - 1;
  return SHORT_MONTHS[idx] || '';
}

router.post('/leads', async (req, res) => {
  try {
    const payload = { ...req.body };
    delete payload.createStudentLogin;
    if (!payload.fullName && payload.name) {
      payload.fullName = payload.name;
    }
    if (!payload.sourceName && payload.source) {
      payload.sourceName = payload.source;
    }
    if (!payload.stage) {
      payload.stage = 'new';
    }
    if (!payload.enquiryMonth) {
      payload.enquiryMonth = monthKeyFromDateStr(payload.enquiryDate) || currentMonthKey();
    }

    // Check for duplicate enquiry by mobile number and/or email ID
    const dup = await checkDuplicateRegistration({
      phone: payload.phone || payload.whatsappNumber,
      whatsappNumber: payload.whatsappNumber,
      email: payload.email
    });
    // Staff may still add a duplicate enquiry, but only with a reason
    const dupReason = String(payload.duplicateReason || '').trim();
    delete payload.duplicateReason;
    delete payload.duplicateOf;
    if (dup) {
      if (!dupReason || !isStaffCaller(req)) {
        return res.status(409).json({
          error: dup.error,
          isDuplicate: true,
          requiresReason: isStaffCaller(req),
          duplicate: dup
        });
      }
      const m = dup.firstRegistrationMember || {};
      payload.duplicateReason = dupReason;
      payload.duplicateOf = {
        name: m.name || '',
        type: m.type || '',
        studentId: m.studentId || '',
        course: m.course || '',
        branch: m.branch || '',
        lastContactedHr: m.lastContactedHr || '',
        contactDate: m.contactDate || null,
        matched: dup.duplicateFields || {},
        reasonBy: req.user?.name || '',
        reasonAt: new Date()
      };
    }

    // A counsellor adding a lead without naming an owner keeps it; Branch Manager auto-sets branch
    if (isScopedHr(req) && !payload.counselorAssigned && !payload.allocatedTo) payload.counselorAssigned = req.user?.name || "";
    if (isScopedBranchManager(req) && !payload.branch) payload.branch = req.user.branch;
    delete payload.admittedStudentId;
    // Who added it (cross-branch leads show on both branches' desks)
    payload.addedBy = req.user?.name || '';
    payload.addedByBranch = leadAdderBranch(req);
    payload.addedVia = 'single';
    const owner = leadOwner(payload);
    const gate = await lmsGate(owner, payload.course);
    if (gate?.blocked) return res.status(403).json({ error: gate.message, code: 'LMS_NOT_CERTIFIED' });

    const newLead = new StudentLead(payload);
    await newLead.save();

    res.status(201).json(gate ? { ...newLead.toObject(), lmsWarning: gate.message } : newLead);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Bulk lead/enquiry upload (from Google Sheets / CSV)
router.post('/leads/bulk', async (req, res) => {
  try {
    const rawLeads = Array.isArray(req.body?.leads) ? req.body.leads : [];
    if (!rawLeads.length) {
      return res.status(400).json({ error: 'No enquiries provided for bulk upload' });
    }

    const createdLeads = [];
    const duplicates = [];
    const invalidRows = [];
    const toInsert = [];
    const rowMetas = [];

    const counselor = (isScopedHr(req) && req.user?.name) ? req.user.name : (req.body?.defaultCounselor || req.user?.name || '');
    const userBranch = req.user?.branch || req.body?.defaultBranch || '';

    // --- Fast duplicate index --------------------------------------------
    // checkDuplicateRegistration() runs an unanchored-regex $or scan against
    // the WHOLE Student collection and the WHOLE StudentLead collection —
    // fine for one row, but called once per row it was timing out (504 on
    // the live server) once a sheet had more than a handful of rows, since
    // every pasted row is now sent (nothing is filtered out client-side any
    // more). Build one phone/email index up front with two lightweight
    // queries instead, and do every row's lookup against it in memory.
    // Projection also carries every field buildDuplicateInfo({ fast: true })
    // reads, so a duplicate hit during the loop below needs zero further
    // DB round-trips (no per-row findById) — just the in-memory lite doc.
    const [allStudentsLite, allLeadsLite] = await Promise.all([
      Student.find({}, {
        phone: 1, whatsappNumber: 1, email: 1, name: 1, studentId: 1,
        course: 1, branch: 1, hrName: 1, createdAt: 1, updatedAt: 1
      }).lean(),
      StudentLead.find({}, {
        phone: 1, whatsappNumber: 1, email: 1, fullName: 1, admittedStudentId: 1,
        course: 1, branch: 1, counselorAssigned: 1, allocatedTo: 1, createdAt: 1, updatedAt: 1
      }).lean()
    ]);

    const dupByPhone = new Map(); // 10-digit string -> ref
    const dupByEmail = new Map(); // lowercase email -> ref
    // ref is always { type: 'student'|'lead'|'pending', record } — the lite
    // doc straight from the up-front query above (or, for 'pending', the
    // in-memory payload of a row queued earlier in THIS same sheet that
    // hasn't been inserted yet). Keeping the record itself (never just an
    // id) means a duplicate hit during the loop below costs ZERO further
    // DB calls — no per-row findById — which is what was still timing the
    // live host out (504) on a re-upload where most rows are duplicates.
    const indexDupRecord = (rec, type) => {
      const ref = { type, record: rec };
      const p = phoneDigits(rec.phone);
      if (p && p.length === 10 && !dupByPhone.has(p)) dupByPhone.set(p, ref);
      const w = phoneDigits(rec.whatsappNumber);
      if (w && w.length === 10 && !dupByPhone.has(w)) dupByPhone.set(w, ref);
      const mail = String(rec.email || '').trim().toLowerCase();
      if (mail && !dupByEmail.has(mail)) dupByEmail.set(mail, ref);
    };
    // Students indexed first (and never overwritten below) so a Student
    // record — more authoritative — wins the slot on a shared phone/email,
    // same priority as the old matchedStudent || matchedLead lookup.
    allStudentsLite.forEach((s) => indexDupRecord(s, 'student'));
    allLeadsLite.forEach((l) => indexDupRecord(l, 'lead'));

    const findDupRef = (phone, whatsappNumber, email) => {
      const digits = phoneDigits(phone || whatsappNumber);
      const mail = String(email || '').trim().toLowerCase();
      if (digits && digits.length === 10 && dupByPhone.has(digits)) return dupByPhone.get(digits);
      if (mail && dupByEmail.has(mail)) return dupByEmail.get(mail);
      return null;
    };
    // ----------------------------------------------------------------------

    for (let i = 0; i < rawLeads.length; i++) {
      const item = rawLeads[i];
      const payload = { ...item };
      delete payload.createStudentLogin;
      delete payload.admittedStudentId;

      if (!payload.fullName && payload.name) {
        payload.fullName = payload.name;
      }
      if (!payload.sourceName && payload.source) {
        payload.sourceName = payload.source;
      }
      if (!payload.sourceName) {
        payload.sourceName = req.body?.defaultSource || 'Google Sheet Bulk Import';
      }
      if (!payload.stage) {
        payload.stage = 'new';
      }
      if (!payload.enquiryMonth) {
        payload.enquiryMonth = monthKeyFromDateStr(payload.enquiryDate) || req.body?.defaultMonth || currentMonthKey();
      }
      if (!payload.branch) {
        payload.branch = userBranch || 'Saravanampatti (CBE)';
      }
      if (!payload.course) {
        payload.course = req.body?.defaultCourse || 'AMCT Beginner (Classroom)';
      }
      // Allocation comes only from the sheet's "Allocated to" column (or the
      // uploader) — the "Spoken by" person never becomes the owner.
      if (!payload.counselorAssigned) {
        payload.counselorAssigned = payload.allocatedTo || counselor;
      }
      if (!payload.allocatedTo) {
        payload.allocatedTo = payload.counselorAssigned;
      }
      if (!payload.spokenBy) {
        payload.spokenBy = payload.counselorAssigned;
      }

      // Normalize phone number to clean 10 digits if possible
      const rawPhone = String(payload.phone || payload.whatsappNumber || payload.mobile || '');
      const digitsOnly = rawPhone.replace(/\D+/g, '');
      const cleanPhone = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : rawPhone.trim();
      if (cleanPhone) {
        payload.phone = cleanPhone;
      }

      // Every row gets imported — a missing/blank name or an invalid mobile
      // number is no longer a reason to skip the row. We only need a
      // non-empty placeholder here because the StudentLead schema requires
      // both fields; the real (even malformed) value the sheet had is kept
      // whenever one was supplied.
      if (!payload.fullName || !String(payload.fullName).trim()) {
        payload.fullName = `Unnamed Enquiry (Row ${i + 1})`;
      }
      if (!payload.phone || !String(payload.phone).trim()) {
        payload.phone = payload.whatsappNumber || payload.email || 'Not Provided';
      }

      // Check for duplicate enquiry by mobile number and/or email ID — an
      // in-memory lookup against the index built above, so this costs
      // nothing per row, including on a duplicate hit: the lite doc is
      // already in the index, so buildDuplicateInfo({ fast: true }) below
      // needs no DB call at all.
      const dupDigits = phoneDigits(payload.phone || payload.whatsappNumber);
      const dupMail = String(payload.email || '').trim().toLowerCase();
      const dupRef = findDupRef(payload.phone, payload.whatsappNumber, payload.email);
      let dup = null;
      if (dupRef) {
        const matchedStudent = dupRef.type === 'student' ? dupRef.record : null;
        const matchedLead = (dupRef.type === 'lead' || dupRef.type === 'pending') ? dupRef.record : null;
        dup = await buildDuplicateInfo({ matchedStudent, matchedLead, digits: dupDigits, mail: dupMail, fast: true });
      }

      if (dup) {
        duplicates.push({
          row: i + 1,
          name: payload.fullName,
          phone: payload.phone || payload.whatsappNumber || '',
          email: payload.email || '',
          error: dup.error || 'Duplicate record',
          matchedName: dup.firstRegistrationMember?.name || '',
          counselor: dup.firstRegistrationMember?.lastContactedHr || ''
        });
        continue;
      }

      // Queue for ONE bulk insert below instead of saving row by row — a
      // sequential save() per row (even a fast one) still adds up to N
      // network round-trips to MongoDB, which is exactly what was pushing
      // large sheets past the live host's ~29s gateway timeout (504) even
      // after the duplicate-check scans were removed. Index it immediately
      // (synchronously, before any DB call) so a repeat of this same
      // phone/email LATER in this same sheet is still caught as a
      // duplicate against it.
      payload.addedBy = req.user?.name || '';
      payload.addedByBranch = leadAdderBranch(req);
      payload.addedVia = 'bulk';
      rowMetas.push({ row: i + 1, name: payload.fullName });
      toInsert.push(payload);
      indexDupRecord(payload, 'pending');
    }

    if (toInsert.length) {
      try {
        const inserted = await StudentLead.insertMany(toInsert, { ordered: false });
        createdLeads.push(...inserted);
      } catch (bulkErr) {
        // With ordered:false, Mongo/Mongoose still inserts everything it
        // can and reports the rest here instead of discarding the whole
        // batch — insertedDocs are the ones that made it in, writeErrors
        // say which index failed and why.
        if (Array.isArray(bulkErr?.insertedDocs)) createdLeads.push(...bulkErr.insertedDocs);
        const writeErrors = bulkErr?.writeErrors || [];
        if (writeErrors.length) {
          writeErrors.forEach((we) => {
            const idx = we.index ?? we.err?.index;
            const meta = rowMetas[idx] || {};
            invalidRows.push({
              row: meta.row ?? '?',
              name: meta.name ?? '',
              reason: we.errmsg || we.err?.errmsg || bulkErr.message
            });
          });
        } else if (!bulkErr?.insertedDocs) {
          // Unknown failure shape — surface it rather than silently
          // dropping every queued row.
          invalidRows.push({ row: 'batch', name: '', reason: bulkErr.message });
        }
      }
    }

    res.status(201).json({
      success: true,
      total: rawLeads.length,
      createdCount: createdLeads.length,
      duplicateCount: duplicates.length,
      invalidCount: invalidRows.length,
      createdLeads,
      duplicates,
      invalidRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/leads/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Lead not found' });
    const current = await StudentLead.findById(req.params.id);
    if (!current) return res.status(404).json({ error: 'Lead not found' });
    if (!ownsLead(req, current)) return res.status(403).json(NOT_YOURS);
    const body = { ...(req.body || {}) };
    delete body.admittedStudentId; // set only when the student record is created
    delete body.addedBy; delete body.addedByBranch; delete body.addedVia; // set once, when the lead is added
    // Re-allocation to another counsellor → LMS certification check
    let gate = null;
    const newOwner = body.allocatedTo || body.counselorAssigned;
    if (newOwner && normName(newOwner) !== normName(leadOwner(current))) {
      gate = await lmsGate(newOwner, body.course || current.course);
      if (gate?.blocked) return res.status(403).json({ error: gate.message, code: 'LMS_NOT_CERTIFIED' });
      // counselorAssigned wins over allocatedTo, so keep the two in step
      body.counselorAssigned = newOwner;
      body.allocatedTo = newOwner;
    }
    const updated = await StudentLead.findByIdAndUpdate(current._id, { $set: body }, { new: true });
    await creditReferralReward(updated);
    res.json(gate ? { ...updated.toObject(), lmsWarning: gate.message } : updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/leads/:id', async (req, res) => {
  try {
    const lead = mongoose.isValidObjectId(req.params.id) ? await StudentLead.findById(req.params.id) : null;
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!ownsLead(req, lead)) return res.status(403).json(NOT_YOURS);
    await lead.deleteOne();
    res.json({ message: 'Lead deleted successfully' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET WhatsApp conversation history for a lead
router.get('/leads/:id/whatsapp', async (req, res) => {
  try {
    const lead = await StudentLead.findById(req.params.id);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!ownsLead(req, lead)) return res.status(403).json(NOT_YOURS);

    // If first time, initialize with authentic initial student inquiry
    if (!lead.whatsappMessages || lead.whatsappMessages.length === 0) {
      const course = lead.course || 'CPC - Certified Professional Coder';
      const initialMsgs = [
        {
          id: `wa-init-${Date.now()}`,
          sender: 'student',
          senderName: lead.fullName || 'Student',
          text: `Hi ThoughtFlows Academy, I am interested in joining the ${course} course. Can you please share the syllabus, fees, and next batch timings?`,
          time: new Date(Date.now() - 3600000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read',
          createdAt: new Date(Date.now() - 3600000)
        }
      ];
      lead.whatsappMessages = initialMsgs;
      await lead.save();
    }

    res.json({ messages: lead.whatsappMessages, student: lead });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST send WhatsApp message in modal & get intelligent student reply
router.post('/leads/:id/whatsapp', async (req, res) => {
  try {
    const lead = await StudentLead.findById(req.params.id);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!ownsLead(req, lead)) return res.status(403).json(NOT_YOURS);

    const { text, mediaUrl, mediaType, mediaName, sender = 'counselor', senderName = 'Counselor' } = req.body;
    if (!text && !mediaUrl) {
      return res.status(400).json({ error: 'Message text or media is required' });
    }

    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const newMsg = {
      id: `wa-${Date.now()}`,
      sender,
      senderName,
      text: text || '',
      time: timeStr,
      status: 'sent',
      mediaUrl: mediaUrl || '',
      mediaType: mediaType || '',
      mediaName: mediaName || '',
      createdAt: now
    };

    if (!lead.whatsappMessages) lead.whatsappMessages = [];
    lead.whatsappMessages.push(newMsg);

    await lead.save();

    res.json({
      success: true,
      sentMessage: newMsg,
      messages: lead.whatsappMessages
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Legacy pipeline route for backwards compatibility
router.get('/leads/pipeline', async (req, res) => {
  try {
    // First call → placement, counted from the real lead and student records
    const [openLeads, students] = await Promise.all([
      StudentLead.countDocuments({ stage: { $nin: ['admitted', 'closed'] } }),
      Student.find().select('handoverStatus syllabusCompleted certified statusGroup placementStatus placementStage').lean()
    ]);
    const certified = (s) => /certified/i.test(s.certified || '') && !/non/i.test(s.certified || '');
    const placed = (s) => s.statusGroup === 'placed' || /placed/i.test(s.placementStatus || '') || Number(s.placementStage) >= 7;
    const stages = [
      { key: 'first_call', label: '1. First Call & Counseling', count: openLeads, color: '#14b8a6' },
      { key: 'enrolled', label: '2. Enrolled & Onboarded', count: students.length, color: '#06b6d4' },
      { key: 'in_training', label: '3. In Training', count: students.filter((s) => s.handoverStatus === 'Sent to Training' && !s.syllabusCompleted).length, color: '#3b82f6' },
      { key: 'cpc_exam_passed', label: '4. Certified', count: students.filter(certified).length, color: '#10b981' },
      { key: 'placed', label: '5. Placed & Joined', count: students.filter(placed).length, color: '#8b5cf6' }
    ];
    res.json({ stages });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to convert time string like "6:00 AM", "17:00", "2:30 PM" to minutes from midnight
function parseTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const s = timeStr.trim().toLowerCase();

  // 12-hour format with AM/PM (e.g., "6:00 AM", "2:30 PM", "9 AM")
  const ampmMatch = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (ampmMatch) {
    let hours = parseInt(ampmMatch[1], 10);
    const mins = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
    const period = ampmMatch[3];
    if (period === 'pm' && hours < 12) hours += 12;
    if (period === 'am' && hours === 12) hours = 0;
    return hours * 60 + mins;
  }

  // 24-hour format (e.g., "17:00", "09:30")
  const h24Match = s.match(/^(\d{1,2}):(\d{2})$/);
  if (h24Match) {
    const hours = parseInt(h24Match[1], 10);
    const mins = parseInt(h24Match[2], 10);
    return hours * 60 + mins;
  }

  // Embedded time substring (e.g., "Today 11:00 AM", "17:00")
  const embeddedMatch = s.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
  if (embeddedMatch) {
    let hours = parseInt(embeddedMatch[1], 10);
    const mins = embeddedMatch[2] ? parseInt(embeddedMatch[2], 10) : 0;
    const period = embeddedMatch[3];
    if (period === 'pm' && hours < 12) hours += 12;
    if (period === 'am' && hours === 12) hours = 0;
    return hours * 60 + mins;
  }

  return null;
}

// Helper to extract { startMin, endMin } from slot string like "6:00–8:00 AM", "4:00–6:00 PM"
function parseSlotToRange(slotStr) {
  if (!slotStr) return null;
  const s = slotStr.replace(/[–—]/g, '-').trim();
  const parts = s.split('-');
  if (parts.length === 2) {
    let startPart = parts[0].trim();
    let endPart = parts[1].trim();

    const endHasAmPm = /am|pm/i.test(endPart);
    if (endHasAmPm && !/am|pm/i.test(startPart)) {
      const period = endPart.toLowerCase().includes('pm') ? 'PM' : 'AM';
      const startHour = parseInt(startPart, 10);
      const endHour = parseInt(endPart, 10);
      if (period === 'PM' && startHour > endHour && startHour !== 12) {
        startPart = `${startPart} AM`;
      } else {
        startPart = `${startPart} ${period}`;
      }
    }

    const startMin = parseTimeToMinutes(startPart);
    const endMin = parseTimeToMinutes(endPart);
    if (startMin !== null && endMin !== null) {
      return { startMin, endMin };
    }
  }

  const singleMin = parseTimeToMinutes(slotStr);
  if (singleMin !== null) {
    return { startMin: singleMin, endMin: singleMin + 60 };
  }

  return null;
}

// ==========================================
// DEMO TRAINER ROSTER — persisted in Mongo (Trainer model), not in-memory.
// Each trainer carries the fields the demo-booking notification rule needs:
// languages taught, home branchName, the "Experienced in Demo" / "Demo
// Trainer" flag, and an active/eligible switch. Admins manage these through
// GET/PUT /api/trainer/settings.
// ==========================================
// Do two slot ranges (e.g. "10:00–11:30 AM" and "11:00 AM–1:00 PM") overlap?
function slotsOverlap(slotA, slotB) {
  const a = parseSlotToRange(slotA);
  const b = parseSlotToRange(slotB);
  if (!a || !b) return slotA === slotB; // fall back to exact string match
  return Math.max(a.startMin, b.startMin) < Math.min(a.endMin, b.endMin);
}

const norm = (s = '') => String(s).trim().toLowerCase();

/**
 * Demo Booking Notification Requirement — a trainer is eligible ONLY when
 * ALL of the following hold:
 *   1. Same Language   — trainer teaches in the student's selected language
 *   2. Same Location   — trainer's branch matches the student's selected branch
 *   3. Free at the Time — demo slot is inside the trainer's shift, does not
 *                          overlap one of their scheduled classes, and does not
 *                          overlap another booked/confirmed demo
 * (Only inactive trainers are skipped. Course is a ranking preference only.)
 * Returns { eligible: Trainer[], reason } where `reason` explains a zero
 * match (used to populate Demo.noEligibleTrainerReason).
 */
// Does a class with days like "Mon,Wed,Fri" run on this YYYY-MM-DD? (no days / no date = yes)
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function classRunsOn(days, date) {
  const list = String(days || '').split(',').map((d) => d.trim().slice(0, 3)).filter(Boolean);
  if (!list.length || !/^\d{4}-\d{2}-\d{2}/.test(String(date || ''))) return true;
  const wd = WEEKDAYS[new Date(`${String(date).slice(0, 10)}T12:00:00Z`).getUTCDay()];
  return list.includes(wd);
}

// Trainer marked this date (YYYY-MM-DD) as leave / unavailable
function trainerOnLeave(t, date) {
  const d = String(date || '').slice(0, 10);
  if (!d) return false;
  return (t.leaves || []).some((l) => l.from && l.status !== 'rejected' && d >= l.from && d <= (l.to || l.from));
}

export function isSpecialtyCourse(course) {
  if (!course) return false;
  const c = String(course).toLowerCase();
  if (c.includes('fresher') || c.includes('beginner') || c.includes('foundation')) {
    return false;
  }
  const specialtyKeys = [
    'surgery', 'cgsc', 'cpma', 'auditing', 'emergency', 'ed profee', 'ed facility',
    'em ip', 'cedc', 'cemc', 'e/m', 'ed&e/m', 'cpc+ed', 'cpc+e/m', 'ip-drg', 'ipdrg',
    'ip specialty', 'ccs', 'hcc', 'crc', 'risk adjustment', 'ivr', 'radiology',
    'anesthesia', 'canpc', 'cobgc', 'cpcd', 'cardiology', 'orthopedic', 'pediatrics',
    'specialty', 'exp in ipdrg'
  ];
  return specialtyKeys.some((k) => c.includes(k));
}

export const DEMO_GROUP_CAPACITY = 6; // Up to 6 demo students conducted together in one group session

async function findEligibleTrainers({ language, location, preferredDate, timeSlot, course, excludeDemoId }) {
  const langNorm = norm(language);
  const locNorm = norm(location);
  const courseNorm = norm(course);
  const specialty = isSpecialtyCourse(course);

  // Leader roster records (Head / Manager / TL) only get demos when marked Demo Trainer
  const roster = (await Trainer.find({ active: { $ne: false } })).filter((t) => !t.leaderAccount || t.demoTrainer);

  // 1. Language & Location matching
  const languageLocationMatched = roster.filter((t) => {
    const languageOk = !langNorm || (t.languages || []).some((l) => norm(l) === langNorm);
    const locationOk = !locNorm || norm(t.branchName) === locNorm || norm(t.branchName).includes(locNorm) || locNorm.includes(norm(t.branchName));
    return languageOk && locationOk;
  });

  if (languageLocationMatched.length === 0) {
    return {
      eligible: [],
      reason: `No demo expert found for language "${language}" at "${location}".`
    };
  }

  // 2. Specialty vs Fresher pool filter
  let pool = languageLocationMatched;
  if (specialty) {
    // For specialty course demos: require trainers who specialize in this course/subject
    const specialtyTrainers = pool.filter((t) => {
      const matchCourse = (t.courseKey && courseNorm.includes(norm(t.courseKey))) ||
                          (t.expertCourse && (norm(t.expertCourse).includes(courseNorm) || courseNorm.includes(norm(t.expertCourse)))) ||
                          (t.specialization && (norm(t.specialization).includes(courseNorm) || courseNorm.includes(norm(t.specialization)))) ||
                          (t.skills || []).some((s) => norm(s.name).includes(courseNorm) || courseNorm.includes(norm(s.name)));
      return matchCourse;
    });

    if (specialtyTrainers.length > 0) {
      pool = specialtyTrainers;
    } else {
      return {
        eligible: [],
        reason: `No specialty demo expert found for "${course}" matching language "${language}" at "${location}".`
      };
    }
  }

  // 3. Available Timings:
  // - Fresher demo experts should be available throughout the day.
  // - Specialty course demos may be scheduled according to trainer availability.
  const slot = parseSlotToRange(timeSlot);
  const freeBySchedule = pool.filter((t) => {
    if (trainerOnLeave(t, preferredDate)) return false; // on leave that day

    // If it's a fresher course demo: fresher demo experts are available throughout the day
    if (!specialty) {
      return true;
    }

    // Specialty course demo: scheduled strictly according to trainer availability (shift & non-class slots)
    if (!slot) return true; // unparseable slot → can't judge, don't exclude
    const shiftStart = Number.isFinite(t.shiftStartMin) ? t.shiftStartMin : 0;
    const shiftEnd = Number.isFinite(t.shiftEndMin) ? t.shiftEndMin : 1440;
    const inShift = shiftEnd > shiftStart
      ? slot.startMin >= shiftStart && slot.endMin <= shiftEnd
      : slot.startMin >= shiftStart || slot.endMin <= shiftEnd; // overnight shift
    if (!inShift) return false;

    const inClass = (t.scheduledClasses || []).some((c) => {
      if (!classRunsOn(c.days, preferredDate)) return false; // class not held that weekday
      const r = Number.isFinite(c.startMin) && Number.isFinite(c.endMin)
        ? { startMin: c.startMin, endMin: c.endMin }
        : parseSlotToRange(c.timeSlot);
      return r && Math.max(r.startMin, slot.startMin) < Math.min(r.endMin, slot.endMin);
    });
    return !inClass;
  });

  if (freeBySchedule.length === 0) {
    if (specialty) {
      return {
        eligible: [],
        reason: `Specialty demo expert for "${course}" at "${location}" is unavailable at ${timeSlot} on ${preferredDate} (trainer shift/class schedule). Please schedule according to trainer availability.`
      };
    }
    return {
      eligible: [],
      reason: `Fresher demo expert(s) matching language "${language}" and location "${location}" are on leave on ${preferredDate}.`
    };
  }

  // 4. Group session capacity check at the exact slot & date
  const busyQuery = {
    preferredDate,
    trainerId: { $in: freeBySchedule.map((t) => t.trainerId) },
    status: { $in: ['booked', 'confirmed'] }
  };
  if (excludeDemoId) busyQuery._id = { $ne: excludeDemoId };
  const sameDayDemos = await Demo.find(busyQuery).select('trainerId timeSlot');

  const trainerSlotCounts = {};
  sameDayDemos.forEach((d) => {
    if (slotsOverlap(d.timeSlot, timeSlot)) {
      trainerSlotCounts[d.trainerId] = (trainerSlotCounts[d.trainerId] || 0) + 1;
    }
  });

  const busyTrainerIds = new Set(
    Object.keys(trainerSlotCounts).filter((tId) => trainerSlotCounts[tId] >= DEMO_GROUP_CAPACITY)
  );

  const eligible = freeBySchedule.filter((t) => !busyTrainerIds.has(t.trainerId));

  if (eligible.length === 0) {
    return {
      eligible: [],
      reason: `Demo expert(s) matching language "${language}" and location "${location}" have reached maximum group capacity (${DEMO_GROUP_CAPACITY} students) at ${timeSlot} on ${preferredDate}.`
    };
  }

  return { eligible, reason: '' };
}

// Department Head of Training list (Trainers with head/lead/chief roles + Branch Head of Trainers + Department Head)
export const HEAD_OF_TRAINERS_MASTER = [
  {
    id: 'HOT_MANOJ',
    name: 'Manoj',
    role: 'Department Head of Training · Tamil Nadu',
    zone: 'Tamil Nadu',
    state: 'Tamil Nadu',
    branch: 'Tamil Nadu (Coimbatore, Salem, Trichy, Theni)',
    email: 'manojs@thoughtflows.in',
    branches: ['Tamil Nadu', 'Coimbatore', 'Saravanampatti', 'Gandhipuram', 'Hopes', 'Salem', 'Trichy', 'Theni', 'Madurai', 'Erode', 'Tiruppur']
  },
  {
    id: 'HOT_KEERTHIKA',
    name: 'Keerthika',
    role: 'Department Head of Training · Online',
    zone: 'Online',
    state: 'Online',
    branch: 'Online / Virtual Batches',
    email: 'keerthika@thoughtflows.in',
    branches: ['Online', 'Virtual', 'All Branches', 'Remote']
  },
  {
    id: 'HOT_VAISHNA',
    name: 'Vaishna',
    role: 'Department Head of Training · Kerala',
    zone: 'Kerala',
    state: 'Kerala',
    branch: 'Kerala (Kochi, Trivandrum)',
    email: 'vaishna@thoughtflows.in',
    branches: ['Kerala', 'Kochi', 'Trivandrum', 'Calicut', 'Kollam']
  },
  {
    id: 'HOT_PAVITHRA',
    name: 'Pavithra',
    role: 'Department Head of Training · Telangana & Andhra',
    zone: 'Telangana & Andhra',
    state: 'Telangana & Andhra',
    branch: 'Telangana & Andhra (Hyderabad, Ameerpet, Dilsukhnagar, Tirupati, Vizag)',
    email: 'pavithra@thoughtflows.in',
    branches: ['Telangana', 'Andhra', 'Telangana & Andhra', 'Hyderabad', 'Ameerpet', 'Dilsukhnagar', 'Tirupati', 'Vizag', 'Vijayawada']
  }
];

router.get('/trainer/heads', async (req, res) => {
  try {
    res.json(HEAD_OF_TRAINERS_MASTER);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Trainer Settings Endpoints — the admin-editable demo trainer roster
router.get('/trainer/settings', async (req, res) => {
  try {
    let trainers = await Trainer.find().sort({ trainerName: 1 }).lean();
    if (isIndividualTrainerUser(req)) {
      trainers = trainers.filter((t) => t.trainerId === req.user.trainerId || (req.user.email && t.email === req.user.email));
    } else if (isTrainerTLUser(req) || isTrainerManagerUser(req)) {
      const allowed = req.user.supervisedTrainers || [];
      if (allowed.length) {
        trainers = trainers.filter((t) => allowed.includes(t.trainerId));
      }
    }
    res.json(trainers);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/trainer/settings/:id', async (req, res) => {
  try {
    const { id } = req.params;
    // This upserts the full trainer record, including pay/incentive fields, so it must be
    // restricted to Admin/Leadership/a designated Head of Trainer, or the trainer's own record.
    const u = req.user || {};
    const isSelf = u.trainerId && String(u.trainerId) === String(id);
    if (!isSelf) {
      const privileged = isTrainerHeadUser(req) || isTrainerManagerUser(req) || (await isHeadOfTrainerUser(req));
      if (!privileged) {
        return res.status(403).json({ error: 'You do not have permission to edit this trainer record.' });
      }
    }
    const filter = mongoose.isValidObjectId(id)
      ? { $or: [{ trainerId: id }, { _id: id }] }
      : { trainerId: id };

    const existing = await Trainer.findOne(filter);
    const trainerIdToUse = existing?.trainerId || req.body.trainerId || id;

    const updated = await Trainer.findOneAndUpdate(
      filter,
      { $set: { trainerId: trainerIdToUse, ...req.body } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Trainer leave / unavailable days (trainer edits their own; admin & leadership any)
const canEditTrainer = (req, trainerId) => ['admin', 'leadership'].includes(req.user?.department)
  || (req.user?.department === 'training' && (!req.user?.trainerId || req.user.trainerId === trainerId));

router.post('/trainer/settings/:id/leaves', async (req, res) => {
  try {
    const { id } = req.params;
    if (!canEditTrainer(req, id)) return res.status(403).json({ error: 'You can only change your own leave.' });
    const { from, to = '', reason = '' } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from || ''))) return res.status(400).json({ error: 'Pick a start date' });
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : from;
    if (end < from) return res.status(400).json({ error: 'End date is before start date' });
    const trainer = await Trainer.findOne({ trainerId: id });
    if (!trainer) return res.status(404).json({ error: 'Trainer not found' });
    // Clash check: accepted demos inside the leave window
    const clashes = await Demo.find({ trainerId: id, preferredDate: { $gte: from, $lte: end }, status: { $in: ['booked', 'confirmed', 'Booked', 'Confirmed'] } })
      .select('candidateName preferredDate timeSlot bookedBy');
    const decidedByLeader = !(req.user?.trainerId && req.user.trainerId === id) && isTrainerLeaveApprover(req);
    trainer.leaves.push({
      from, to: end, reason: String(reason).slice(0, 200),
      status: decidedByLeader ? 'approved' : 'pending',
      decidedBy: decidedByLeader ? (req.user?.name || '') : '',
      decidedAt: decidedByLeader ? new Date() : undefined
    });
    await trainer.save();
    if (!decidedByLeader) await notifyTrainerLeaveApprovers(trainer, { from, to: end, reason });
    for (const d of clashes) {
      await pushNotification({
        audience: 'hr', recipientName: d.bookedBy || '', type: 'demo',
        title: `Trainer on leave: reschedule ${d.candidateName}`,
        message: `${trainer.trainerName} is on leave ${from}${end !== from ? ` → ${end}` : ''}. The demo on ${d.preferredDate} ${d.timeSlot} needs a new trainer or slot.`,
        demoId: String(d._id), createdBy: trainer.trainerName
      });
    }
    res.status(201).json({ trainer, clashes: clashes.length });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Who may approve / reject a trainer's leave: Department Head, Trainer Manager,
// Training Team Lead (plus Admin & Leadership)
function isTrainerLeaveApprover(req) {
  const u = req.user || {};
  return ['admin', 'leadership'].includes(u.department) || ['Admin', 'Super Admin'].includes(u.role)
    || isTrainerHeadUser(req) || isTrainerManagerUser(req) || isTrainerTLUser(req)
    || ['head', 'manager', 'tl', 'trainer_head', 'trainer_manager'].includes(String(req.headers?.['x-trainer-role'] || '').toLowerCase());
}

// Bell notification to the trainer's TL, Manager and every Department Head of Training
async function notifyTrainerLeaveApprovers(trainer, { from, to, reason }) {
  const names = new Set();
  if (trainer.teamLeadName) names.add(trainer.teamLeadName.trim());
  if (trainer.managerName) names.add(trainer.managerName.trim());
  try {
    const heads = await User.find({ role: /department head of training|head of training|head of trainer|trainer head|training head|chief trainer/i }).select('name').lean();
    heads.forEach((h) => h.name && names.add(h.name.trim()));
  } catch (_) { /* best effort */ }
  const tb = String(trainer.branchName || trainer.branch || '').toLowerCase();
  const zonal = HEAD_OF_TRAINERS_MASTER.filter((h) => tb && (h.branches || []).some((b) => tb.includes(String(b).toLowerCase())));
  (zonal.length ? zonal : HEAD_OF_TRAINERS_MASTER).forEach((h) => h.name && names.add(h.name.trim()));
  const period = `${from}${to && to !== from ? ` → ${to}` : ''}`;
  for (const recipientName of names) {
    await pushNotification({
      audience: 'trainer', recipientName, type: 'approval',
      title: `Leave request: ${trainer.trainerName}`,
      message: `${trainer.trainerName} applied for leave ${period}${reason ? ` · ${String(reason).slice(0, 140)}` : ''}. Open Leave Requests to approve or reject.`,
      createdBy: trainer.trainerName
    });
  }
}

// GET all trainer leave requests (leaders) — flattened, newest first
router.get('/trainer/leave-requests', async (req, res) => {
  try {
    if (!isTrainerLeaveApprover(req)) return res.status(403).json({ error: 'Only the Department Head, Manager or Team Lead can view leave requests.' });
    const trainers = await Trainer.find({ 'leaves.0': { $exists: true } }).select('trainerId trainerName branchName teamLeadId teamLeadName managerId managerName leaves').lean();
    const out = [];
    trainers.forEach((t) => (t.leaves || []).forEach((l) => out.push({
      ...l, status: l.status || 'approved', trainerId: t.trainerId, trainerName: t.trainerName, branchName: t.branchName || '',
      teamLeadId: t.teamLeadId || '', teamLeadName: t.teamLeadName || '', managerId: t.managerId || '', managerName: t.managerName || ''
    })));
    out.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    res.json(out);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Approve / reject a trainer's leave (Head, Manager, TL)
router.patch('/trainer/settings/:id/leaves/:leaveId/decision', async (req, res) => {
  try {
    const { id, leaveId } = req.params;
    if (!isTrainerLeaveApprover(req)) return res.status(403).json({ error: 'Only the Department Head, Manager or Team Lead can decide leave.' });
    if (req.user?.trainerId && req.user.trainerId === id && !['admin', 'leadership'].includes(req.user?.department)) {
      return res.status(403).json({ error: 'You cannot approve your own leave.' });
    }
    const { action, note = '' } = req.body || {};
    if (!['approved', 'rejected', 'pending'].includes(action)) return res.status(400).json({ error: 'Decision must be approved, rejected or pending' });
    const trainer = await Trainer.findOne({ trainerId: id });
    if (!trainer) return res.status(404).json({ error: 'Trainer not found' });
    const leave = trainer.leaves.id(leaveId);
    if (!leave) return res.status(404).json({ error: 'Leave request not found' });
    const decidedBy = req.user?.name || req.body?.decidedBy || '';
    leave.status = action;
    leave.decidedBy = action === 'pending' ? '' : decidedBy;
    leave.decidedAt = action === 'pending' ? undefined : new Date();
    leave.decisionNote = String(note).slice(0, 200);
    await trainer.save();
    if (action !== 'pending') {
      await pushNotification({
        audience: 'trainer', recipientName: trainer.trainerName, type: 'approval',
        title: `Leave ${action}: ${leave.from}${leave.to && leave.to !== leave.from ? ` → ${leave.to}` : ''}`,
        message: `${decidedBy ? `Decided by ${decidedBy}` : 'Decision recorded'}${leave.decisionNote ? ` · ${leave.decisionNote}` : ''}`,
        createdBy: decidedBy
      });
    }
    res.json({ trainer, leave });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- Trainer Manager & Team Lead leave → approved only by the Department Head of Training ----
const TRAINING_HEAD_ROLE_RX = /department head of training|head of training|head of trainer|trainer head|training head|chief trainer|chief faculty/i;
function isStrictTrainingHead(req) {
  const u = req.user || {};
  if (['admin', 'leadership'].includes(u.department) || ['Admin', 'Super Admin'].includes(u.role)) return true;
  if (u.trainerRole === 'head') return true;
  const email = String(u.email || '').toLowerCase().trim();
  if (email && HEAD_OF_TRAINERS_MASTER.some((h) => String(h.email || '').toLowerCase() === email)) return true;
  return TRAINING_HEAD_ROLE_RX.test(String(u.role || ''));
}
function trainingLeaderRole(req) {
  if (isTrainerTLUser(req)) return 'tl';
  const u = req.user || {};
  const role = String(u.role || '').toLowerCase();
  if (u.trainerRole === 'manager' || u.trainerRole === 'trainer_manager' || /trainer manager|training manager|training team manager/.test(role) || String(u.email || '').toLowerCase().includes('.manager@')) return 'manager';
  return '';
}

router.get('/trainer/leader-leaves', async (req, res) => {
  try {
    const q = { refType: 'trainer_leader_leave' };
    if (!isStrictTrainingHead(req)) {
      if (!trainingLeaderRole(req)) return res.status(403).json({ error: 'Not allowed.' });
      q.requestedBy = exactNameRx(req.user?.name || '');
    }
    if (req.query.status) q.status = String(req.query.status).toLowerCase();
    res.json(await Approval.find(q).sort({ createdAt: -1 }).limit(500).lean());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/trainer/leader-leaves', async (req, res) => {
  try {
    const role = trainingLeaderRole(req);
    if (!role) return res.status(403).json({ error: 'Only a Trainer Manager or Team Lead can apply here.' });
    const name = req.user?.name || '';
    if (!name) return res.status(400).json({ error: 'Your login has no name on it.' });
    const { from, to = '', reason = '', leaveType = 'Casual Leave' } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from || ''))) return res.status(400).json({ error: 'Pick a start date' });
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : from;
    if (end < from) return res.status(400).json({ error: 'End date is before start date' });
    if (!String(reason).trim()) return res.status(400).json({ error: 'Please give a reason' });
    const roleLabel = role === 'tl' ? 'Training Team Lead' : 'Trainer Manager';
    const period = `${from}${end !== from ? ` → ${end}` : ''}`;
    const created = await Approval.create({
      title: `Leave Request: ${name} (${roleLabel})`,
      description: `${leaveType} · ${period} · ${String(reason).slice(0, 200)}`,
      kind: 'Leave Approval', priority: 'medium', status: 'pending',
      departmentCode: 'ACAD', branchName: req.user?.branch || '',
      requestedBy: name, refType: 'trainer_leader_leave',
      leaveFrom: from, leaveTo: end, leaveType: String(leaveType).slice(0, 60), requesterRole: role
    });
    // Notify the Department Head(s) of Training only
    const heads = new Set();
    try {
      (await User.find({ role: TRAINING_HEAD_ROLE_RX }).select('name').lean()).forEach((h) => h.name && heads.add(h.name.trim()));
    } catch (_) { /* best effort */ }
    const myBranch = String(req.user?.branch || '').toLowerCase();
    const zonal = HEAD_OF_TRAINERS_MASTER.filter((h) => myBranch && (h.branches || []).some((b) => myBranch.includes(String(b).toLowerCase())));
    (zonal.length ? zonal : HEAD_OF_TRAINERS_MASTER).forEach((h) => h.name && heads.add(h.name.trim()));
    heads.delete(name.trim());
    for (const recipientName of heads) {
      await pushNotification({
        audience: 'trainer', recipientName, type: 'approval',
        title: `Leave request: ${name} (${roleLabel})`,
        message: `${leaveType} · ${period} · ${String(reason).slice(0, 140)}. Open Leave Requests to approve or reject.`,
        createdBy: name
      });
    }
    res.status(201).json(created);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.patch('/trainer/leader-leaves/:id/decision', async (req, res) => {
  try {
    if (!isStrictTrainingHead(req)) return res.status(403).json({ error: 'Only the Department Head of Training can decide Manager / TL leave.' });
    const { action, note = '' } = req.body || {};
    if (!['approved', 'rejected', 'pending'].includes(action)) return res.status(400).json({ error: 'Decision must be approved, rejected or pending' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Leave request not found' });
    const ap = await Approval.findOne({ _id: req.params.id, refType: 'trainer_leader_leave' });
    if (!ap) return res.status(404).json({ error: 'Leave request not found' });
    const decidedBy = req.user?.name || '';
    if (decidedBy && ap.requestedBy && decidedBy.trim().toLowerCase() === ap.requestedBy.trim().toLowerCase()) {
      return res.status(403).json({ error: 'You cannot approve your own leave.' });
    }
    ap.status = action;
    ap.decidedBy = action === 'pending' ? '' : decidedBy;
    ap.decidedAt = action === 'pending' ? null : new Date();
    if (note) ap.description = `${ap.description} · Note: ${String(note).slice(0, 200)}`;
    await ap.save();
    await applyApprovalDecision(ap);
    res.json(ap);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/trainer/settings/:id/leaves/:leaveId', async (req, res) => {
  try {
    const { id, leaveId } = req.params;
    if (!canEditTrainer(req, id)) return res.status(403).json({ error: 'You can only change your own leave.' });
    const trainer = await Trainer.findOneAndUpdate({ trainerId: id }, { $pull: { leaves: { _id: leaveId } } }, { new: true });
    if (!trainer) return res.status(404).json({ error: 'Trainer not found' });
    res.json({ trainer });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Live preview for the booking form: which trainers would be notified for a
// given language + location + date + time + course?
router.get('/demos/eligible-trainers', async (req, res) => {
  try {
    const { language, location, preferredDate, timeSlot, course } = req.query;
    const isSpecialty = isSpecialtyCourse(course);
    const { eligible, reason } = await findEligibleTrainers({
      language,
      location,
      preferredDate: preferredDate || todayStr(),
      timeSlot: timeSlot || '',
      course: course || ''
    });
    const courseNorm = norm(course);
    const ranked = courseNorm
      ? [...eligible].sort((a, b) => (norm(b.courseKey) === courseNorm) - (norm(a.courseKey) === courseNorm))
      : eligible;
    res.json({
      count: ranked.length,
      isSpecialty,
      courseType: isSpecialty ? 'specialty' : 'fresher',
      reason,
      trainers: ranked.map((t) => ({
        trainerId: t.trainerId,
        trainerName: t.trainerName,
        specialization: t.specialization,
        courseKey: t.courseKey,
        branchName: t.branchName,
        languages: t.languages,
        experienceLevel: t.experienceLevel
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// REAL DEMOS API WITH EXPERT TRAINER ROUTING & NOTIFICATION RULES
// ==========================================
router.get('/demos', async (req, res) => {
  try {
    await ensureStaffNamesLoaded();
    const { status, counselor: qCounselor, branch: qBranch } = req.query;
    const isBM = isScopedBranchManager(req);
    const targetBranch = isBM ? getBranchManagerBranch(req) : qBranch;
    const andConditions = [];
    if (status && status !== 'all') {
      andConditions.push({ status });
    }

    if (isIndividualTrainerUser(req)) {
      const tId = req.user.trainerId;
      const tName = req.user.name || req.user.userName;
      const conds = [{ trainerId: tId }];
      if (tName) {
        const rx = new RegExp(escapeRegex(tName), 'i');
        conds.push({ trainer: rx }, { trainerMapping: rx });
      }
      andConditions.push({ $or: conds });
    } else if (isTrainerTLUser(req) || isTrainerManagerUser(req)) {
      const allowedTrainers = req.user.supervisedTrainers || [];
      const allowedBranches = (req.user.branches || []).map((b) => new RegExp(escapeRegex(b), 'i'));
      const scopeConds = [];
      if (allowedTrainers.length) scopeConds.push({ trainerId: { $in: allowedTrainers } });
      if (allowedBranches.length) scopeConds.push({ branch: { $in: allowedBranches } }, { location: { $in: allowedBranches } });
      if (scopeConds.length) andConditions.push({ $or: scopeConds });
    }

    if (isBM && targetBranch) {
      const bRx = new RegExp(escapeRegex(targetBranch), 'i');
      andConditions.push({ $or: [{ location: bRx }, { branch: bRx }] });
    } else if (isScopedHr(req) || req.hrTeamNames || (qCounselor && qCounselor !== 'all')) {
      const names = req.hrTeamNames
        ? pickTeamNames(req.hrTeamNames, qCounselor)
        : [isScopedHr(req) ? (req.user?.name || req.user?.userName) : qCounselor].filter(Boolean);
      if (names.length) {
        const branchHint = isScopedHr(req) ? (req.user?.branch || '') : (qBranch && qBranch !== 'all' ? qBranch : '');
        const demoConds = names.flatMap((n) => ownerSingleBranchConditions(n, branchHint, DEMO_OWNER_FIELDS, BRANCH_FIELDS_LEAD));
        const leadConds = names.flatMap((n) => ownerSingleBranchConditions(n, branchHint, LEAD_OWNER_FIELDS, BRANCH_FIELDS_LEAD));
        const myLeads = await StudentLead.find(leadConds.length === 1 ? leadConds[0] : { $or: leadConds })
          .select('phone whatsappNumber').sort({ createdAt: -1 }).limit(1500).lean();
        const myPhones = Array.from(new Set(
          myLeads.map((l) => phoneDigits(l.phone || l.whatsappNumber)).filter((p) => p.length === 10)
        ));
        if (myPhones.length > 0) {
          // Exact phone variants use the { phone: 1 } index instead of scanning thousands of suffix regexes
          const phoneVariants = myPhones.flatMap((p) => [p, `+91${p}`, `91${p}`, `0${p}`]);
          demoConds.push({ phone: { $in: phoneVariants } });
        }
        andConditions.push(demoConds.length === 1 ? demoConds[0] : { $or: demoConds });
      }
    } else if (targetBranch && targetBranch !== 'all') {
      const userBranch = branchShort(targetBranch);
      if (userBranch) {
        const bRx = new RegExp(escapeRegex(userBranch), 'i');
        andConditions.push({ $or: [{ location: bRx }, { branch: bRx }] });
      }
    }

    const query = andConditions.length > 0 ? { $and: andConditions } : {};
    const limitNum = req.query.limit ? Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 200)) : 0;
    let q = Demo.find(query).sort({ createdAt: -1 });
    if (limitNum) q = q.limit(limitNum);
    let demos = await q.lean();
    res.json(demos);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Stub dispatcher — swap this for a real email/SMS/push provider. It is the
// one place a notification actually goes out to a trainer.
function notifyTrainer(trainer, demo) {
  pushNotification({
    audience: 'trainer', recipientId: trainer.trainerId, recipientName: trainer.trainerName, type: 'demo',
    title: `New demo booked: ${demo.candidateName}`,
    message: `${demo.course || ''} · ${demo.language} · ${demo.location} · ${demo.preferredDate} ${demo.timeSlot}`,
    createdBy: demo.bookedBy || ''
  });
  console.log(
    `[DEMO NOTIFICATION] -> ${trainer.trainerName} (${trainer.trainerId}) : ` +
    `New demo booked by ${demo.candidateName} · ${demo.language} · ${demo.location} · ` +
    `${demo.preferredDate} ${demo.timeSlot}`
  );
}

// Creates a demo booking with all the side effects (Head/Manager notified,
// lead moved to Demo Booked). Used by POST /demos and by public booking links.
async function createDemoRecord(rawData = {}, req = {}) {
    const course = rawData.course || rawData.subject || 'CPC';
    const language = rawData.language || 'Tamil';
    const location = rawData.location || rawData.branchName || '';
    const preferredDate = rawData.preferredDate || todayStr();
    const demoSlot = rawData.timeSlot || rawData.time || '10:00–11:30 AM';
    const isSpecialty = isSpecialtyCourse(course);

    const bookedByName = rawData.bookedBy || rawData.counselor || req.user?.name || '';
    const demoBranch = rawData.branch || location || '';

    // Demos are moved directly to Trainer Head / Trainer Manager to assign available trainers.
    // If a trainer was explicitly passed (e.g. admin override), use it; otherwise leave unassigned.
    const explicitTrainer = (rawData.trainer || rawData.faculty || '').trim();
    const explicitTrainerId = (rawData.trainerId || '').trim();

    const enrichedPayload = {
      ...rawData,
      candidateName: rawData.candidateName || rawData.studentName || rawData.name || 'Prospective Student',
      phone: rawData.phone || rawData.mobile || '',
      course,
      language,
      location,
      branch: demoBranch,
      counselor: bookedByName,
      bookedBy: bookedByName,
      preferredDate,
      timeSlot: demoSlot,
      trainer: explicitTrainer,
      trainerId: explicitTrainerId,
      trainerRole: rawData.trainerRole || '',
      expertCourse: rawData.expertCourse || '',
      isExpertMatched: Boolean(explicitTrainer),
      isSpecialty,
      courseType: isSpecialty ? 'specialty' : 'fresher',

      // Demo routing: moved to Trainer Head / Manager for trainer assignment
      isExperienced: false,
      shiftTiming: '',
      notificationSent: false,
      notifiedTrainerIds: [],
      notifiedTrainerNames: [],
      notificationSentTo: explicitTrainerId || null,
      notificationSentToName: explicitTrainer || null,
      notificationSentAt: null,
      notificationRead: false,
      notificationBlockReason: '',
      noEligibleTrainerReason: '',
      hasConflict: false,
      conflictReason: '',
      priority: 'Standard - Moved to Trainer Head / Manager for Assignment',

      trainerMapping: explicitTrainer || 'Pending Trainer Head / Manager Assignment',
      status: String(rawData.status || 'booked').toLowerCase()
    };
    if (!enrichedPayload.phone) { const err = new Error('Candidate phone number is required'); err.status = 400; throw err; }

    // Group demo session: if another student already has an active meeting in this trainer's slot, share it!
    if (explicitTrainerId && preferredDate && demoSlot) {
      try {
        const existingSession = await Demo.findOne({
          trainerId: explicitTrainerId,
          preferredDate,
          timeSlot: demoSlot,
          zoomMeetingId: { $exists: true, $ne: '' }
        }).select('zoomMeetingId link zoomHostEmail');
        if (existingSession?.zoomMeetingId) {
          enrichedPayload.zoomMeetingId = existingSession.zoomMeetingId;
          enrichedPayload.link = existingSession.link;
          enrichedPayload.zoomHostEmail = existingSession.zoomHostEmail;
        }
      } catch (_) {}
    }

    // Which trainers speak this language and are free at this date + slot.
    // Worked out here (never trusted from the client) and sent to Trainer Head &
    // Manager with the demo — the Head still assigns.
    delete enrichedPayload.availableTrainersAtBooking;
    delete enrichedPayload.noTrainerAvailable;
    let freeTrainers = [];
    if (!explicitTrainerId) {
      try {
        const match = await matchDemoTrainers({ date: preferredDate, slots: [demoSlot], language, course, branch: demoBranch });
        freeTrainers = (match.slots?.[demoSlot]?.available || []).slice(0, 15);
        enrichedPayload.availableTrainersAtBooking = freeTrainers;
        enrichedPayload.noTrainerAvailable = freeTrainers.length === 0;
        enrichedPayload.trainerCheckedAt = new Date();
        if (!freeTrainers.length) {
          enrichedPayload.noEligibleTrainerReason = `No ${language} trainer free on ${preferredDate} at ${demoSlot}`;
        }
      } catch (e) { console.warn('demo trainer availability check failed:', e.message); }
    }
    const suggestedId = String(rawData.suggestedTrainerId || '').trim();
    const suggested = suggestedId ? freeTrainers.find((t) => t.trainerId === suggestedId) : null;
    enrichedPayload.hrSuggestedTrainerId = suggested ? suggested.trainerId : '';
    enrichedPayload.hrSuggestedTrainerName = suggested ? suggested.trainerName : '';
    delete enrichedPayload.suggestedTrainerId;
    delete enrichedPayload.suggestedTrainerName;

    const newDemo = new Demo(enrichedPayload);
    await newDemo.save();

    // Notify Trainer Head & Trainer Managers to assign — with who is free (or that nobody is)
    const freeText = explicitTrainerId
      ? ''
      : freeTrainers.length
        ? ` Free ${language} trainers: ${freeTrainers.slice(0, 6).map((t) => `${t.trainerName}${t.branchName ? ` (${t.branchName})` : ''}`).join(', ')}${freeTrainers.length > 6 ? ` +${freeTrainers.length - 6} more` : ''}.${suggested ? ` HR prefers ${suggested.trainerName}.` : ''}`
        : ` ⚠ No ${language} trainer is free at this time — please arrange a trainer or reschedule.`;
    await pushNotification({
      audience: 'training',
      type: !explicitTrainerId && !freeTrainers.length ? 'demo_no_trainer_available' : 'demo_assignment_pending',
      title: `${!explicitTrainerId && !freeTrainers.length ? '⚠ No trainer free — ' : 'New Demo to Assign: '}${newDemo.candidateName}`,
      message: `${course} · ${language} · ${newDemo.branch || newDemo.location} · ${preferredDate} ${demoSlot}. Booked by ${bookedByName || 'HR'}.${freeText}`,
      createdBy: bookedByName
    });

    await pushNotification({
      audience: 'trainer',
      recipientId: '',
      recipientName: '',
      type: 'demo_assignment_pending',
      title: `New Demo to Assign: ${newDemo.candidateName}`,
      message: `${course} · ${language} · ${newDemo.branch || newDemo.location} · ${preferredDate} ${demoSlot}. Awaiting trainer assignment by Trainer Head / Manager.`,
      createdBy: bookedByName
    });

    // Demo Requests Outside Fixed Timings — no trainer is auto-notified here;
    // the respective Head is flagged to coordinate and handle this manually.
    if (newDemo.outsideFixedTiming) {
      await pushNotification({
        audience: 'hr', type: 'demo_outside_timing',
        title: `⏰ Demo Outside Fixed Timings: ${newDemo.candidateName}`,
        message: `${newDemo.candidateName} requested a demo at ${newDemo.customTimeRequested || newDemo.timeSlot} on ${newDemo.preferredDate} (${newDemo.branch || newDemo.location}, ${newDemo.language}). No trainer was auto-notified — the respective Head should coordinate and handle this request.`,
        createdBy: newDemo.bookedBy || ''
      });
    }

    // Booking a demo moves the candidate's lead to "Demo Booked"
    try {
      const lead = await findLeadByContact({ leadId: rawData.leadId, email: newDemo.email, phone: newDemo.phone }, { $in: ['new', 'contacted'] });
      if (lead) {
        if (!newDemo.bookedBy && (lead.counselorAssigned || lead.allocatedTo)) {
          newDemo.bookedBy = lead.counselorAssigned || lead.allocatedTo;
          newDemo.counselor = newDemo.bookedBy;
        }
        if (!newDemo.branch && lead.branch) {
          newDemo.branch = lead.branch;
        }
        if (['new', 'contacted'].includes(lead.stage)) {
          lead.stage = 'demo_booked';
          lead.demoBookedDate = newDemo.preferredDate || '';
          await lead.save();
        }
        await newDemo.save();
      }
    } catch (e) { console.warn('demo → lead stage sync failed:', e.message); }

    return newDemo;
}

router.post('/demos', async (req, res) => {
  try {
    const newDemo = await createDemoRecord(req.body || {}, req);
    res.status(201).json(newDemo);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: `That trainer has reached maximum group capacity (${DEMO_GROUP_CAPACITY} students) at this date and time slot.` });
    }
    res.status(err.status || 400).json({ error: err.message });
  }
});

// When a demo is marked Attended, move the matching lead to the "Demo Attended" pipeline stage
async function advanceLeadAfterDemo(demo) {
  const email = String(demo.email || '').trim().toLowerCase();
  const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
  const early = { $in: ['new', 'contacted', 'demo_booked'] };
  let lead = email ? await StudentLead.findOne({ email: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), stage: early }) : null;
  if (!lead && digits(demo.phone).length === 10) {
    const candidates = await StudentLead.find({ stage: early });
    lead = candidates.find(l => digits(l.phone) === digits(demo.phone)) || null;
  }
  if (lead) {
    lead.stage = 'demo_attended';
    await lead.save();
  }
  return lead;
}

// Before a demo is CONFIRMED, make sure its trainer hasn't exceeded the group
// demo capacity (up to DEMO_GROUP_CAPACITY students taken together at the same time).
async function assertTrainerFreeToConfirm({ trainerId, preferredDate, timeSlot, excludeId }) {
  if (!trainerId || !preferredDate || !timeSlot) return;
  const clashQuery = { trainerId, preferredDate, status: 'confirmed' };
  if (excludeId) clashQuery._id = { $ne: excludeId };
  const sameDay = await Demo.find(clashQuery).select('timeSlot candidateName');
  const overlapping = sameDay.filter((d) => slotsOverlap(d.timeSlot, timeSlot));
  if (overlapping.length >= DEMO_GROUP_CAPACITY) {
    const err = new Error(`Trainer already has ${overlapping.length} confirmed demo students (maximum group capacity of ${DEMO_GROUP_CAPACITY}) at ${timeSlot} on ${preferredDate}.`);
    err.statusCode = 409;
    throw err;
  }
}

// Tell the HR who booked the demo what the trainer did with it
async function notifyHrOfDemo(demo, what) {
  // HR is told only when a candidate actually attended (after the trainer marks
  // them Present at the end of the meeting) — and only once per demo, however
  // many times End / Save is clicked. Slot acceptance is a separate one-off.
  const labels = {
    confirmed: 'accepted the demo slot',
    attended: 'completed the demo — candidate was present, lead moved to Demo Attended'
  };
  if (!labels[what]) return;
  const already = await Notification.exists({ audience: 'hr', demoId: String(demo._id), title: `Demo ${what}: ${demo.candidateName}` }).catch(() => null);
  if (already) return;
  await pushNotification({
    audience: 'hr', recipientName: demo.bookedBy || '', type: 'demo',
    title: `Demo ${what}: ${demo.candidateName}`,
    message: `${demo.trainer || 'Trainer'} ${labels[what]} (${demo.course} · ${demo.preferredDate} ${demo.timeSlot}).`,
    demoId: String(demo._id), createdBy: demo.trainer || ''
  });
}

router.put('/demos/:id', async (req, res) => {
  try {
    const existing = await Demo.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Demo not found' });
    if (!ownsDemo(req, existing)) return res.status(403).json(NOT_YOURS);

    if (req.body && req.body.status) req.body.status = String(req.body.status).toLowerCase();
    const { updatedBy, ...demoUpdate } = req.body || {};
    req.body = demoUpdate;
    const willConfirm = String(req.body?.status || '').toLowerCase() === 'confirmed';
    if (willConfirm) {
      await assertTrainerFreeToConfirm({
        trainerId: req.body.trainerId || existing.trainerId,
        preferredDate: req.body.preferredDate || existing.preferredDate,
        timeSlot: req.body.timeSlot || existing.timeSlot,
        excludeId: existing._id
      });
    }

    const prevStatus = String(existing.status || '').toLowerCase();
    // A real outcome (Attended, rescheduled, etc.) replaces the system's auto "missed" mark
    if (req.body.status && req.body.status !== 'missed') {
      Object.assign(req.body, { autoMissed: false, missedAt: null, missedReason: '', disabledForStart: false });
    }
    const updated = await Demo.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Demo not found' });
    const statusChanged = Boolean(req.body.status) && req.body.status !== prevStatus;
    if (statusChanged && String(updated.status || '').toLowerCase() === 'attended') {
      try { await advanceLeadAfterDemo(updated); } catch (e) { console.warn('advanceLeadAfterDemo failed:', e.message); }
    }
    // Only outcomes set from the trainer desk notify HR (HR's own clicks don't notify themselves),
    // and only when the status really changed (repeat clicks don't re-notify)
    if (updatedBy === 'trainer' && statusChanged) await notifyHrOfDemo(updated, req.body.status);
    res.json(updated);
  } catch (err) {
    if (err.code === 11000 || err.statusCode === 409) {
      return res.status(409).json({ error: err.message || 'That trainer is already confirmed for another demo at this exact slot.' });
    }
    res.status(400).json({ error: err.message });
  }
});

router.put('/demos/:id/acknowledge', async (req, res) => {
  try {
    const existing = await Demo.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Demo not found' });
    await assertTrainerFreeToConfirm({
      trainerId: req.body?.trainerId || existing.trainerId,
      preferredDate: existing.preferredDate,
      timeSlot: existing.timeSlot,
      excludeId: existing._id
    });

    const updated = await Demo.findByIdAndUpdate(
      req.params.id,
      { $set: { notificationRead: true, status: 'confirmed', acknowledgedAt: new Date(), ...(req.body?.trainerId ? { trainerId: req.body.trainerId, trainer: req.body.trainerName || existing.trainer } : {}) } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Demo not found' });
    await notifyHrOfDemo(updated, 'confirmed');
    res.json(updated);
  } catch (err) {
    if (err.code === 11000 || err.statusCode === 409) {
      return res.status(409).json({ error: err.message || 'That trainer is already confirmed for another demo at this exact slot.' });
    }
    res.status(400).json({ error: err.message });
  }
});

// Reassign ONE demo to a different trainer — e.g. the original trainer went on
// leave. Only the Head of Trainer may do this. The current trainerId/trainer
// fields always point at whoever is CURRENTLY responsible; originalTrainerId/
// originalTrainerName are captured once (on the first reassignment) and never
// overwritten again, so both dashboards and the Head of Trainer can always see
// who a demo was booked for vs who is actually taking it.
async function reassignOneDemo(demo, { toTrainerId, reason, by }) {
  const toTrainer = await Trainer.findOne({ trainerId: toTrainerId }).lean();
  if (!toTrainer) {
    const err = new Error('That trainer was not found.');
    err.status = 404;
    throw err;
  }
  if (String(toTrainer.trainerId) === String(demo.trainerId)) {
    const err = new Error('This demo is already assigned to that trainer.');
    err.status = 400;
    throw err;
  }
  const fromTrainerId = demo.trainerId || '';
  const fromTrainerName = demo.trainer || demo.trainerMapping || '';

  if (!demo.reassigned) {
    demo.originalTrainerId = fromTrainerId;
    demo.originalTrainerName = fromTrainerName;
  }
  demo.reassignmentHistory = demo.reassignmentHistory || [];
  demo.reassignmentHistory.push({
    fromTrainerId,
    fromTrainerName,
    toTrainerId: toTrainer.trainerId,
    toTrainerName: toTrainer.trainerName,
    reason: reason || '',
    by: by || '',
    at: new Date()
  });
  demo.reassigned = true;
  demo.reassignedAt = new Date();
  demo.reassignedBy = by || '';
  demo.reassignmentReason = reason || '';
  demo.trainerId = toTrainer.trainerId;
  demo.trainer = toTrainer.trainerName;
  demo.trainerMapping = toTrainer.trainerName;
  demo.trainerRole = toTrainer.role || demo.trainerRole;
  demo.expertCourse = toTrainer.expertCourse || toTrainer.specialization || demo.expertCourse;
  // The old meeting was created under the previous trainer's Zoom account —
  // clear it so the new trainer gets (or shares, if already scheduled) their own.
  demo.zoomMeetingId = '';
  demo.link = '';
  demo.zoomHostEmail = '';
  // A reassigned demo needs a fresh confirmation from its new trainer.
  if (['booked', 'confirmed'].includes(String(demo.status || '').toLowerCase())) {
    demo.status = 'booked';
    demo.notificationRead = false;
  }
  await demo.save();

  if (fromTrainerId) {
    pushNotification({
      audience: 'trainer', recipientId: fromTrainerId, recipientName: fromTrainerName, type: 'demo-reassigned',
      title: `Demo reassigned: ${demo.candidateName}`,
      message: `Your demo with ${demo.candidateName} on ${demo.preferredDate} ${demo.timeSlot || ''} has been reassigned to ${toTrainer.trainerName}${reason ? ` (${reason})` : ''}.`,
      createdBy: by || ''
    }).catch(() => {});
  }
  pushNotification({
    audience: 'trainer', recipientId: toTrainer.trainerId, recipientName: toTrainer.trainerName, type: 'demo-assigned',
    title: `New demo assigned to you: ${demo.candidateName}`,
    message: `${demo.course || ''} · ${demo.language || ''} · ${demo.location || ''} · ${demo.preferredDate} ${demo.timeSlot || ''} — ${fromTrainerId ? `reassigned from ${fromTrainerName}` : `assigned by ${by || 'Training Head / Manager'}`}${reason ? ` (${reason})` : ''}.`,
    createdBy: by || ''
  }).catch(() => {});

  return demo;
}

router.post('/demos/:id/assign', async (req, res) => {
  try {
    const privileged = await isHeadOfTrainerUser(req);
    if (!privileged) {
      return res.status(403).json({ error: 'Only the Trainer Head or Trainer Manager can assign a demo to a trainer.' });
    }
    const demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    const { toTrainerId, reason = '' } = req.body || {};
    if (!toTrainerId) return res.status(400).json({ error: 'toTrainerId is required' });
    const updated = await reassignOneDemo(demo, { toTrainerId, reason, by: req.user?.name || (isTrainerManagerUser(req) ? 'Trainer Manager' : 'Trainer Head') });
    res.json(updated);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/demos/:id/reassign', async (req, res) => {
  try {
    const privileged = await isHeadOfTrainerUser(req);
    if (!privileged) {
      return res.status(403).json({ error: 'Only the Trainer Head or Trainer Manager can assign/reassign a demo to a trainer.' });
    }
    const demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    const { toTrainerId, reason = '' } = req.body || {};
    if (!toTrainerId) return res.status(400).json({ error: 'toTrainerId is required' });
    const updated = await reassignOneDemo(demo, { toTrainerId, reason, by: req.user?.name || (isTrainerManagerUser(req) ? 'Trainer Manager' : 'Trainer Head') });
    res.json(updated);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

// Bulk reassign — e.g. "Trainer A is on leave tomorrow, move all of their
// demos for that date to Trainer B." Scope to a date (recommended) or leave
// it off to move every one of that trainer's not-yet-attended demos.
router.post('/demos/bulk-reassign', async (req, res) => {
  try {
    const privileged = await isHeadOfTrainerUser(req);
    if (!privileged) {
      return res.status(403).json({ error: 'Only the Head of Trainer can reassign demos to another trainer.' });
    }
    const { fromTrainerId, toTrainerId, date = '', reason = '' } = req.body || {};
    if (!fromTrainerId || !toTrainerId) {
      return res.status(400).json({ error: 'fromTrainerId and toTrainerId are required' });
    }
    if (String(fromTrainerId) === String(toTrainerId)) {
      return res.status(400).json({ error: 'Pick a different trainer to reassign to.' });
    }
    const query = { trainerId: fromTrainerId, status: { $nin: ['attended', 'missed', 'cancelled'] } };
    if (date) query.preferredDate = date;
    const demos = await Demo.find(query);
    if (!demos.length) {
      return res.json({ reassigned: 0, demos: [] });
    }
    const by = req.user?.name || 'Head of Trainer';
    const results = [];
    for (const demo of demos) {
      try {
        const updated = await reassignOneDemo(demo, { toTrainerId, reason, by });
        results.push(updated);
      } catch (e) {
        console.warn(`Bulk reassign skipped demo ${demo._id}:`, e.message);
      }
    }
    res.json({ reassigned: results.length, demos: results });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

// Reschedule a demo (typically a missed one) to a new date/time, optionally
// also moving it to a different trainer in the same step. Head of Trainer only.
// Clears the auto-missed/disabled flags so it can be started again, and keeps
// a full before/after record in rescheduleHistory.
router.post('/demos/:id/reschedule', async (req, res) => {
  try {
    const privileged = await isHeadOfTrainerUser(req);
    if (!privileged) {
      return res.status(403).json({ error: 'Only the Head of Trainer can reschedule a demo.' });
    }
    const demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });

    const { preferredDate, timeSlot, toTrainerId = '', reason = '' } = req.body || {};
    if (!preferredDate || !timeSlot) {
      return res.status(400).json({ error: 'preferredDate and timeSlot are required' });
    }
    const by = req.user?.name || 'Head of Trainer';

    if (toTrainerId && String(toTrainerId) !== String(demo.trainerId)) {
      await reassignOneDemo(demo, { toTrainerId, reason, by });
    }

    const fromDate = demo.preferredDate;
    const fromTime = demo.timeSlot || demo.time || '';
    demo.rescheduleHistory = demo.rescheduleHistory || [];
    demo.rescheduleHistory.push({
      fromDate,
      fromTime,
      toDate: preferredDate,
      toTime: timeSlot,
      toTrainerId: demo.trainerId,
      toTrainerName: demo.trainer,
      reason,
      by,
      at: new Date()
    });
    demo.preferredDate = preferredDate;
    demo.timeSlot = timeSlot;
    demo.time = timeSlot;
    demo.status = 'booked';
    demo.autoMissed = false;
    demo.missedAt = null;
    demo.disabledForStart = false;
    demo.notificationRead = false;
    // The old meeting (Zoom or a pasted Meet link) was for the old slot/trainer.
    demo.zoomMeetingId = '';
    demo.link = '';
    demo.zoomHostEmail = '';
    await demo.save();

    if (demo.trainerId) {
      pushNotification({
        audience: 'trainer', recipientId: demo.trainerId, recipientName: demo.trainer, type: 'demo_rescheduled',
        title: `Demo rescheduled: ${demo.candidateName}`,
        message: `${demo.candidateName}'s demo moved from ${fromDate} ${fromTime} to ${preferredDate} ${timeSlot}${reason ? ` · ${reason}` : ''}.`,
        createdBy: by
      }).catch(() => {});
    }

    res.json(demo);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.delete('/demos/:id', async (req, res) => {
  try {
    const demo = await Demo.findById(req.params.id);
    if (!demo) {
      return res.status(404).json({ error: 'Demo not found' });
    }
    await Demo.findByIdAndDelete(req.params.id);

    // If candidate had a lead in 'demo_booked', and no other demos exist for this contact, revert lead stage to 'contacted'
    try {
      const remainingConditions = [];
      if (demo.email) remainingConditions.push({ email: String(demo.email).trim().toLowerCase() });
      if (demo.phone) remainingConditions.push({ phone: demo.phone });

      if (remainingConditions.length > 0) {
        const remainingDemos = await Demo.countDocuments({
          _id: { $ne: demo._id },
          $or: remainingConditions
        });
        if (remainingDemos === 0) {
          const lead = await findLeadByContact({ email: demo.email, phone: demo.phone }, 'demo_booked');
          if (lead) {
            lead.stage = 'contacted';
            lead.demoBookedDate = '';
            await lead.save();
          }
        }
      }
    } catch (e) {
      console.warn('Reverting lead stage on demo deletion notice:', e.message);
    }

    res.json({ message: 'Demo deleted', id: req.params.id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ==========================================
// REAL FEES & COURSE RATES API
// ==========================================
// The master fee sheet is reconciled against the DB once per server process
// instead of on every GET. It used to run one updateOne per course on every
// single request — roughly 20 sequential round-trips before the dashboard
// could render — even though the defaults only ever change on deploy.
let feeRatesSyncedAt = 0;
let feeRatesSyncPromise = null;
const FEE_RATES_SYNC_TTL_MS = 60 * 60 * 1000;

const syncCourseFeeRates = async () => {
  const existing = await CourseFeeRate.find().select('_id code').lean();

  if (!existing.length) {
    await CourseFeeRate.insertMany(DEFAULT_COURSE_FEE_RATES);
    return;
  }

  const byCode = new Map(existing.map((r) => [String(r.code || '').toUpperCase(), r]));
  const missing = DEFAULT_COURSE_FEE_RATES.filter((r) => !byCode.has(r.code.toUpperCase()));
  if (missing.length) await CourseFeeRate.insertMany(missing);

  // One round-trip for all the value refreshes instead of one per course
  const ops = [];
  for (const def of DEFAULT_COURSE_FEE_RATES) {
    const row = byCode.get(def.code.toUpperCase());
    if (!row) continue;
    ops.push({
      updateOne: {
        filter: { _id: row._id },
        update: {
          $set: {
            ...(def.category ? { category: def.category } : {}),
            ...(def.oldFee ? { oldFee: def.oldFee } : {}),
            ...(def.newFeeNoDiscount ? { newFeeNoDiscount: def.newFeeNoDiscount } : {}),
            examFeeText: def.examFeeText,
            examFee: def.examFee || 0,
            ...(def.duration ? { duration: def.duration } : {}),
            ...(def.courseFee ? { courseFee: def.courseFee } : {}),
            ...(def.standardFee ? { standardFee: def.standardFee } : {}),
            ...(def.originalFee ? { originalFee: def.originalFee } : {}),
            ...(def.totalPayable ? { totalPayable: def.totalPayable } : {})
          }
        }
      }
    });
  }
  if (ops.length) await CourseFeeRate.bulkWrite(ops, { ordered: false });
};

const ensureCourseFeeRates = () => {
  if (Date.now() - feeRatesSyncedAt < FEE_RATES_SYNC_TTL_MS) return Promise.resolve();
  if (!feeRatesSyncPromise) {
    feeRatesSyncPromise = syncCourseFeeRates()
      .then(() => { feeRatesSyncedAt = Date.now(); })
      .catch((e) => { console.warn('[fees/rates] sync skipped:', e.message); })
      .finally(() => { feeRatesSyncPromise = null; });
  }
  return feeRatesSyncPromise;
};

router.get('/fees/rates', async (req, res) => {
  try {
    await ensureCourseFeeRates();
    const rates = await CourseFeeRate.find().sort({ createdAt: 1 }).lean();

    // Canonical ordering matching DEFAULT_COURSE_FEE_RATES (AMCT first)
    const orderMap = new Map();
    DEFAULT_COURSE_FEE_RATES.forEach((c, idx) => orderMap.set(c.code.toUpperCase(), idx));
    rates.sort((a, b) => {
      const idxA = orderMap.has((a.code || '').toUpperCase()) ? orderMap.get((a.code || '').toUpperCase()) : 999;
      const idxB = orderMap.has((b.code || '').toUpperCase()) ? orderMap.get((b.code || '').toUpperCase()) : 999;
      return idxA - idxB;
    });
    res.json(rates);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/fees/rates', async (req, res) => {
  try {
    const { code } = req.body;
    const existing = await CourseFeeRate.findOne({ code: code.toUpperCase() });
    if (existing) {
      const updated = await CourseFeeRate.findOneAndUpdate(
        { code: code.toUpperCase() },
        { $set: req.body },
        { new: true }
      );
      return res.json(updated);
    }
    const newRate = new CourseFeeRate({
      ...req.body,
      code: code.toUpperCase()
    });
    await newRate.save();
    res.status(201).json(newRate);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Department Portals Authentication
const DEPARTMENT_PORTALS = {
  hr: {
    id: 'hr',
    code: 'HR',
    name: 'HR & Talent Acquisition',
    title: 'HR Department Portal',
    defaultEmail: 'hr@thoughtflows.in',
    role: 'HR & Academic Counselling Lead',
    userName: 'HR Department Desk',
    branch: '',
    color: '#ef4444',
    description: 'Academic counsellors, lead capture, calls, follow-ups & admissions'
  },
  training: {
    id: 'training',
    code: 'ACAD',
    name: 'Training & Faculty Department',
    title: 'Training Department Portal',
    defaultEmail: 'training@thoughtflows.in',
    role: 'Faculty Lead & Chief Trainer',
    userName: 'Training Department Desk',
    branch: '',
    color: '#0284c7',
    description: '12-branch trainer coordination, batches, daily attendance & mastery tracking'
  },
  cccp: {
    id: 'cccp',
    code: 'CCCP',
    name: 'Corporate Career & Placement Cell (CCCP)',
    title: 'CCCP 3-Cell Portal',
    defaultEmail: 'cccp@thoughtflows.in',
    role: 'Placements & Corporate Relations Head',
    userName: 'CCCP Desk',
    branch: '',
    color: '#059669',
    description: 'Placement Cell · Examination Cell · College & Company Cell'
  },
  marketing: {
    id: 'marketing',
    code: 'MKT',
    name: 'Growth & Digital Marketing',
    title: 'Marketing Department Portal',
    defaultEmail: 'marketing@thoughtflows.in',
    role: 'Head of Growth & Lead Generation',
    userName: 'Marketing Department Desk',
    branch: '',
    color: '#9333ea',
    description: 'Digital campaigns, Meta/Google ads, outdoor billboards & lead conversion'
  },
  leadership: {
    id: 'leadership',
    code: 'LEAD',
    name: 'Leadership & Regional Operations Hub',
    title: 'Leadership Hub Portal',
    defaultEmail: 'leadership@thoughtflows.in',
    role: 'Regional Operations & Branch Director',
    userName: 'Leadership Desk',
    branch: '',
    color: '#ea580c',
    description: 'Operational, Department, Regional & Branch heads oversight'
  },
  student: {
    id: 'student',
    code: 'STU',
    name: 'Student Learning & Exam Portal',
    title: 'Student Portal Login',
    defaultEmail: 'student@thoughtflows.in',
    role: 'AAPC CPC Scholar (Student)',
    userName: 'Student Portal',
    branch: '',
    color: '#0d9488',
    description: 'Syllabus, attendance tracking, mock exam bookings & campus placements'
  },
  admin: {
    id: 'admin',
    code: 'ADM',
    name: 'Admin & Executive Management',
    title: 'Admin Command Bridge',
    defaultEmail: 'admin@thoughtflows.in',
    role: 'Executive Managing Director (Founder)',
    userName: 'Admin Desk',
    branch: '',
    color: '#4338ca',
    description: 'Founders command bridge, back-office operations, strategy & administration'
  },
  wiseapp: {
    id: 'wiseapp',
    code: 'WISE',
    name: 'WiseApp Academy Portal',
    title: 'WiseApp LMS & Practice Hub',
    defaultEmail: 'wiseapp@thoughtflows.in',
    role: 'WiseApp Operations & LMS Coordinator',
    userName: 'WiseApp Desk',
    branch: '',
    color: '#00a65a',
    description: 'Tests, question bank, class schedules, allocations, videos, feedback & reports'
  }
};

// Dedicated Branch Manager Accounts per Branch
const BRANCH_ACCOUNTS = {
  'gandhipuram@thoughtflows.in': { branch: 'Gandhipuram', code: 'CBE-GPM', manager: 'Sindhu S', defaultPass: 'Gandhipuram@123' },
  'cbe.gandhipuram@thoughtflows.in': { branch: 'Gandhipuram', code: 'CBE-GPM', manager: 'Sindhu S', defaultPass: 'Gandhipuram@123' },
  'saravanampatti@thoughtflows.in': { branch: 'Saravanampatti', code: 'CBE-SVM', manager: 'Gayathri B', defaultPass: 'Saravanampatti@123' },
  'cbe.saravanampatti@thoughtflows.in': { branch: 'Saravanampatti', code: 'CBE-SVM', manager: 'Gayathri B', defaultPass: 'Saravanampatti@123' },
  'hopes@thoughtflows.in': { branch: 'Hopes', code: 'CBE-HPS', manager: 'Sruthi G', defaultPass: 'Hopes@123' },
  'salem@thoughtflows.in': { branch: 'Salem', code: 'TND-SLM', manager: 'Salem Manager', defaultPass: 'Salem@123' },
  'tiruppur@thoughtflows.in': { branch: 'Tiruppur', code: 'CBE-TPR', manager: 'Tiruppur Manager', defaultPass: 'Tiruppur@123' },
  'erode@thoughtflows.in': { branch: 'Erode', code: 'CBE-ERD', manager: 'Erode Manager', defaultPass: 'Erode@123' },
  'karur@thoughtflows.in': { branch: 'Karur', code: 'CBE-KRR', manager: 'Karur Manager', defaultPass: 'Karur@123' },
  'kochi@thoughtflows.in': { branch: 'Kochi', code: 'KER-KOC', manager: 'Kochi Manager', defaultPass: 'Kochi@123' },
  'trivandrum@thoughtflows.in': { branch: 'Trivandrum', code: 'KER-TRV', manager: 'Trivandrum Manager', defaultPass: 'Trivandrum@123' },
  'ameerpet@thoughtflows.in': { branch: 'Ameerpet', code: 'HYD-AMP', manager: 'Ameerpet Manager', defaultPass: 'Ameerpet@123' },
  'dilsukhnagar@thoughtflows.in': { branch: 'Dilsukhnagar', code: 'HYD-DSN', manager: 'Dilsukhnagar Manager', defaultPass: 'Dilsukhnagar@123' },
  'vijayawada@thoughtflows.in': { branch: 'Vijayawada', code: 'AND-VJA', manager: 'Vijayawada Manager', defaultPass: 'Vijayawada@123' },
  'vizag@thoughtflows.in': { branch: 'Vizag', code: 'AND-VZG', manager: 'Vizag Manager', defaultPass: 'Vizag@123' },
  'trichy@thoughtflows.in': { branch: 'Trichy', code: 'TND-TRY', manager: 'Trichy Manager', defaultPass: 'Trichy@123' },
  'tirupati@thoughtflows.in': { branch: 'Tirupati', code: 'AND-TPT', manager: 'Tirupati Manager', defaultPass: 'Tirupati@123' },
  'kollapur@thoughtflows.in': { branch: 'Kollapur', code: 'MAH-KLP', manager: 'Kollapur Manager', defaultPass: 'Kollapur@123' },
  'pune@thoughtflows.in': { branch: 'Pune', code: 'MAH-PUN', manager: 'Pune Manager', defaultPass: 'Pune@123' },
  'theni@thoughtflows.in': { branch: 'Theni', code: 'TND-THN', manager: 'Theni Manager', defaultPass: 'Theni@123' }
};

// ==========================================
// DEVELOPMENT ONLY — quick login for developers.


// Short-lived token for file links (downloads, audio, previews)
router.post('/auth/file-token', (req, res) => {
  res.json({ token: signFileToken(req.user), expiresInSeconds: 15 * 60 });
});

router.get('/auth/departments', (req, res) => {
  res.json(DEPARTMENT_PORTALS);
});

router.get('/auth/trainers', async (req, res) => {
  try {
    const trainers = await Trainer.find({ active: { $ne: false } }).lean();
    res.json(trainers);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/auth/trainer-credentials', async (req, res) => {
  try {
    const dbUsers = await User.find({
      $or: [
        { role: /trainer|training|faculty/i },
        { department: /training|faculty/i }
      ]
    }).select('-password').lean();

    const head = dbUsers.filter((u) => /department head of training|head of trainer|trainer head|training head|head of training|chief trainer|chief faculty/i.test(u.role || '')).map((u) => ({
      id: String(u._id),
      leaderId: String(u._id),
      name: u.name,
      userName: u.name,
      email: u.email,
      phone: u.phone || '',
      role: u.role || 'Department Head of Training',
      trainerRole: 'head',
      branch: u.branch || 'All Branches (HQ)',
      branches: u.branch ? [u.branch] : [],
      status: u.status || 'Active',
      color: '#005a9c'
    }));

    const managers = dbUsers.filter((u) => /training team manager|trainer manager|training manager|\bteam manager\b/i.test(u.role || '')).map((u) => ({
      id: String(u._id),
      leaderId: String(u._id),
      name: u.name,
      userName: u.name,
      email: u.email,
      phone: u.phone || '',
      role: u.role || 'Trainer Manager',
      trainerRole: 'manager',
      branch: u.branch || '',
      branches: u.branch ? [u.branch] : [],
      zone: u.branch || 'Zonal Operations',
      zoneLabel: u.branch ? `${u.branch} Region` : 'Assigned Region',
      status: u.status || 'Active',
      color: '#0d9488'
    }));

    const teamLeads = dbUsers.filter((u) => /training team lead|trainer team lead|training tl|trainer tl|\bteam lead\b/i.test(u.role || '')).map((u) => ({
      id: String(u._id),
      leaderId: String(u._id),
      name: u.name,
      userName: u.name,
      email: u.email,
      phone: u.phone || '',
      role: u.role || 'Training Team Lead',
      trainerRole: 'tl',
      branch: u.branch || '',
      branches: u.branch ? [u.branch] : [],
      // Reporting manager set by the Head of Trainer (Managers & TLs → Reports to)
      managerId: u.managerId || '',
      managerName: u.managerName || '',
      zone: u.zone || u.branch || 'Pod Operations',
      zoneLabel: u.zoneLabel || (u.branch ? `${u.branch} Pod` : 'Assigned Pod'),
      status: u.status || 'Active',
      color: '#16a34a'
    }));

    const faculty = dbUsers.filter((u) => !/head|manager|tl|lead/i.test(u.role || '') && (/trainer|faculty|coach/i.test(u.role || '') || /training|faculty/i.test(u.department || ''))).map((u) => ({
      id: String(u._id),
      trainerId: String(u._id),
      name: u.name,
      userName: u.name,
      email: u.email,
      phone: u.phone || '',
      role: u.role || 'Trainer',
      trainerRole: 'trainer',
      branch: u.branch || '',
      status: u.status || 'Active',
      color: '#0284c7'
    }));

    res.json({
      head,
      managers,
      teamLeads,
      faculty
    });
  } catch (err) {
    res.status(500).json({ error: err.message, head: [], managers: [], teamLeads: [], faculty: [] });
  }
});

// Head of Trainer assigns the training org chart: which Manager a Team Lead
// reports to (managerId/managerName), and the zone/state they're responsible
// for. Trainer -> Team Lead assignment is handled by the existing
// PUT /trainer/settings/:id endpoint (it already accepts teamLeadId etc).
router.put('/trainer/role-accounts/:id', async (req, res) => {
  try {
    const authorized = await isHeadOfTrainerUser(req);
    if (!authorized) {
      return res.status(403).json({
        error: 'Access denied: Only the Head of Trainer has the authority to reassign the training team structure.'
      });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        error: 'This record is not a real account yet — ask an admin to create a login for them first before assigning a reporting manager.'
      });
    }

    const { managerId, managerName, zone, zoneLabel } = req.body || {};
    const update = {};
    if (managerId !== undefined) update.managerId = managerId;
    if (managerName !== undefined) update.managerName = managerName;
    if (zone !== undefined) update.zone = zone;
    if (zoneLabel !== undefined) update.zoneLabel = zoneLabel;

    const user = await User.findByIdAndUpdate(id, { $set: update }, { new: true }).select('-password');
    invalidateStaffNames();
    if (!user) {
      return res.status(404).json({ error: 'Team member not found' });
    }
    // A Team Lead's new manager cascades to every trainer in that TL's squad
    if (managerId !== undefined || managerName !== undefined) {
      const squad = [{ teamLeadId: String(user._id) }];
      if (user.name) squad.push({ teamLeadName: exactNameRx(user.name) });
      await Trainer.updateMany({ $or: squad }, { $set: { managerId: update.managerId ?? user.managerId ?? '', managerName: update.managerName ?? user.managerName ?? '' } });
    }
    res.json(user);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

const mapRoleOrDeptToDashboard = (role = '', department = '') => {
  const r = (role || '').toLowerCase();
  const d = (department || '').toLowerCase();

  // Business Lead's desk lives in the HR hub (Business Lead card), whatever
  // department the account was saved under — never the Marketing dashboard.
  if (/business\s*lead/.test(r)) {
    return {
      department: 'hr',
      departmentCode: 'HR',
      departmentName: 'HR & Counseling',
      color: '#ea580c'
    };
  }
  if (r.includes('trainer') || r.includes('training') || r.includes('faculty') || d.includes('faculty') || d.includes('training')) {
    return {
      department: 'training',
      departmentCode: 'ACAD',
      departmentName: 'Training & Faculty Department',
      color: '#0284c7'
    };
  }
  if (r.includes('admin') || d.includes('admin')) {
    return {
      department: 'admin',
      departmentCode: 'ADM',
      departmentName: 'Admin & Management',
      color: '#4338ca'
    };
  }
  if (r.includes('counsel') || r.includes('advisor') || r.includes('hr') || r === 'hr' || d.includes('counsel') || d.includes('admission') || d === 'hr') {
    return {
      department: 'hr',
      departmentCode: 'HR',
      departmentName: 'HR & Counseling',
      color: '#ea580c'
    };
  }
  if (r.includes('placement') || d.includes('placement') || d.includes('cccp')) {
    return {
      department: 'cccp',
      departmentCode: 'CCCP',
      departmentName: 'Corporate Career & Placement Cell (CCCP)',
      color: '#059669'
    };
  }
  if (r.includes('growth') || r.includes('marketing') || d.includes('marketing')) {
    return {
      department: 'marketing',
      departmentCode: 'MKT',
      departmentName: 'Growth & Digital Marketing',
      color: '#9333ea'
    };
  }
  if (r.includes('branch') || r.includes('regional') || r.includes('operations') || r.includes('leadership') || d.includes('leadership')) {
    return {
      department: 'leadership',
      departmentCode: 'LEAD',
      departmentName: 'Leadership & Regional Operations Hub',
      color: '#ea580c'
    };
  }
  if (r.includes('student') || r.includes('scholar') || d.includes('student')) {
    return {
      department: 'student',
      departmentCode: 'STU',
      departmentName: 'Student Learning & Exam Portal',
      color: '#0d9488'
    };
  }
  if (r.includes('wiseapp') || d.includes('wiseapp')) {
    return {
      department: 'wiseapp',
      departmentCode: 'WISE',
      departmentName: 'WiseApp Academy Portal',
      color: '#00a65a'
    };
  }
  return {
    department: 'training',
    departmentCode: 'ACAD',
    departmentName: 'Training Department',
    color: '#0284c7'
  };
};

// ---- Login cards: which card(s) each account is allowed to sign in from ----
//   hr:<desk>        HR Department hub role cards (hr, tl, branch, business, head)
//   training:<desk>  Trainers Department hub role cards (head, manager, tl, part_time, trainer)
//   leadership:branch  branch sign-in inside the Leadership Hub
//   <dashboard>      main landing cards (cccp, marketing, leadership, student, admin, wiseapp)
const LOGIN_CARD_LABELS = {
  'hr:hr': 'HR', 'hr:tl': 'HR Team Lead', 'hr:branch': 'Branch Head / Business Lead', 'hr:business': 'Branch Head / Business Lead', 'hr:head': 'HR Department Head',
  'training:head': 'Department Head of Training', 'training:manager': 'Trainer Manager', 'training:tl': 'Training Team Lead',
  'training:part_time': 'Part Time Trainer', 'training:trainer': 'Trainer',
  cccp: 'CCCP', marketing: 'Marketing', leadership: 'Leadership', 'leadership:branch': 'Branch',
  student: 'Student', admin: 'Admin & Management', wiseapp: 'WiseApp'
};
const LOGIN_CARD_WHERE = {
  'hr:hr': 'the HR card in HR Department', 'hr:tl': 'the HR Team Lead card in HR Department',
  'hr:branch': 'the Branch Head / Business Lead card in HR Department', 'hr:business': 'the Branch Head / Business Lead card in HR Department',
  'hr:head': 'the HR Department Head card in HR Department',
  'training:head': 'the Department Head of Training card in Trainers Department', 'training:manager': 'the Trainer Manager card in Trainers Department',
  'training:tl': 'the Team Lead card in Trainers Department', 'training:part_time': 'the Part Time Trainer card in Trainers Department',
  'training:trainer': 'the Full-Time Trainer card in Trainers Department',
  cccp: 'the CCCP Dashboard card', marketing: 'the Marketing Department card', leadership: 'the Leadership Hub card',
  'leadership:branch': 'the Leadership Hub card', student: 'the Student Dashboard card',
  admin: 'the Admin & Management card', wiseapp: 'the WiseApp Academy Hub card'
};
function loginCardsFor(user = {}) {
  const role = String(user.role || '');
  const dept = String(user.department || '').toLowerCase();
  // Branch Head and Business Lead share one card ('hr:branch'); 'hr:business' kept for older clients
  if (/business\s*lead/i.test(role)) return ['hr:branch', 'hr:business'];
  if (/branch\s*(manager|head)/i.test(role)) return ['hr:branch', 'leadership', 'leadership:branch'];
  if (dept === 'hr') {
    if (/\bhead\b|\bhod\b/i.test(role)) return ['hr:head'];
    if (/\btl\b|team\s*lead/i.test(role)) return ['hr:tl'];
    return ['hr:hr'];
  }
  if (dept === 'training') {
    const tr = String(user.trainerRole || 'trainer').toLowerCase().replace(/[\s-]+/g, '_');
    return [`training:${['head', 'manager', 'tl', 'part_time'].includes(tr) ? tr : 'trainer'}`];
  }
  if (dept === 'leadership') return ['leadership', 'leadership:branch'];
  return [dept];
}

router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Please provide both email and password.' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const deny = (message = 'Invalid email or password.') => res.status(401).json({ success: false, message });
  // Every login card sends `card`; an account may only sign in from its own card(s).
  const card = String(req.body?.card || '').trim().toLowerCase();
  const cardMismatch = (user) => {
    if (!card) return null;
    const home = loginCardsFor(user);
    if (home.includes(card)) return null;
    return `This is a ${LOGIN_CARD_LABELS[home[0]] || 'different'} account. Please sign in from ${LOGIN_CARD_WHERE[home[0]] || 'your own login card'}.`;
  };
  const grant = (user, message) => {
    const mismatch = cardMismatch(user);
    if (mismatch) return res.status(403).json({ success: false, message: mismatch });
    return res.json({ success: true, message, user: { ...user, token: signToken(user) } });
  };

  // Attach the signed-in trainer's roster record (Trainer collection) so the
  // trainer dashboard runs on real shift / course / branch data
  const trainerRosterFields = async (emailStr, nameStr, idStr) => {
    try {
      const or = [{ email: emailStr }, { zoomEmail: emailStr }];
      if (idStr) or.push({ trainerId: idStr });
      if (nameStr) or.push({ trainerName: new RegExp(`^${String(nameStr).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      const t = await Trainer.findOne({ $or: or });
      if (!t) return {};
      return {
        id: t.trainerId,
        trainerId: t.trainerId,
        courseKey: t.courseKey || undefined,
        expertCourse: t.expertCourse || undefined,
        specialization: t.specialization || undefined,
        branch: t.branchName || undefined,
        shift: t.shift || undefined,
        shiftStartMin: t.shiftStartMin,
        shiftEndMin: t.shiftEndMin
      };
    } catch (_) {
      return {};
    }
  };
  const dropUndefined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

  try {
    // 0. Dedicated Branch Manager Accounts per Branch (static or dynamic matching)
    let branchAcc = BRANCH_ACCOUNTS[normalizedEmail];
    if (!branchAcc && normalizedEmail.endsWith('@thoughtflows.in')) {
      const emailPrefix = normalizedEmail.replace('@thoughtflows.in', '').replace(/^(cbe|hyd|ker|tnd|and|mah)\./i, '').trim().toLowerCase();
      const allB = await branchList().catch(() => BRANCH_MASTER);
      const matched = allB.find((b) => {
        const cleanName = String(b.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const cleanCode = String(b.code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const aliases = (b.aliases || []).map((a) => String(a).toLowerCase().replace(/[^a-z0-9]/g, ''));
        return cleanName === emailPrefix || cleanCode === emailPrefix || aliases.includes(emailPrefix);
      });
      if (matched) {
        branchAcc = {
          branch: matched.name,
          code: matched.code || matched.name.slice(0, 3).toUpperCase(),
          manager: matched.manager || `${matched.name} Manager`,
          defaultPass: matched.managerPassword || `${matched.name}@123`
        };
      }
    }
    if (branchAcc) {
      const envKey = `BRANCH_${branchAcc.code.replace(/\W/g, '_').toUpperCase()}_PASSWORD`;
      const expectedPass = process.env[envKey] || branchAcc.defaultPass || `${branchAcc.branch}@123`;
      const { ok } = await checkPassword(password, expectedPass);
      if (!ok) return deny('Invalid password for this branch manager account.');
      return grant({
        id: `usr_bm_${branchAcc.code}`,
        name: `${branchAcc.branch} Branch Manager`,
        userName: `${branchAcc.branch} Branch Manager`,
        email: normalizedEmail,
        role: 'Branch Manager',
        department: 'leadership',
        departmentCode: 'LEAD',
        departmentName: 'Leadership & Operations',
        branch: branchAcc.branch,
        branchCode: branchAcc.code,
        color: '#7c3aed'
      }, `Welcome ${branchAcc.branch} Branch Manager`);
    }

    // 1. Accounts created by Admin / at admission (User collection)
    let dbUser = await User.findOne({
      $or: [{ email: normalizedEmail }, { username: normalizedEmail }]
    });
    if (!dbUser) {
      const rawInput = String(email).trim();
      const tr = await Trainer.findOne({ trainerId: new RegExp(`^${escapeRegex(rawInput)}$`, 'i') });
      if (tr && (tr.zoomEmail || tr.email)) {
        dbUser = await User.findOne({ email: String(tr.zoomEmail || tr.email).toLowerCase() });
      }
      if (!dbUser) {
        dbUser = await User.findOne({ phone: normalizedEmail });
      }
    }
    if (dbUser) {
      if (dbUser.status && /inactive|disabled|suspended|relieved/i.test(dbUser.status)) return deny('This account is disabled or relieved. Contact your admin.');
      const { ok } = await checkPassword(password, dbUser.password);
      if (ok) {
        dbUser.lastLogin = new Date().toLocaleString('en-IN');
        await dbUser.save().catch(() => {});

        const mapping = mapRoleOrDeptToDashboard(dbUser.role, dbUser.department);
        const rosterFields = mapping.department === 'training' ? dropUndefined(await trainerRosterFields(dbUser.email || normalizedEmail, dbUser.name)) : {};
        let studentId;
        if (mapping.department === 'student') {
          // Returning students have several admissions on one email — use the latest
          const st = await Student.findOne(contactFilter(Student, { email: dbUser.email || normalizedEmail })).sort({ createdAt: -1 }).select('studentId');
          studentId = st?.studentId;
        }

        let trainerRole = dbUser.trainerRole;
        if (!trainerRole && mapping.department === 'training') {
          const r = (dbUser.role || '').toLowerCase();
          if (r.includes('head')) trainerRole = 'head';
          else if (r.includes('manager')) trainerRole = 'manager';
          else if (r.includes('tl') || r.includes('lead')) trainerRole = 'tl';
          else if (r.includes('part')) trainerRole = 'part_time';
          else trainerRole = 'trainer';
        }

        const grantedUser = {
          id: dbUser._id.toString(),
          name: dbUser.name,
          userName: dbUser.name,
          username: dbUser.username || '',
          email: dbUser.email,
          phone: dbUser.phone || '',
          role: dbUser.role,
          trainerRole: trainerRole || undefined,
          branch: dbUser.branch || '',
          status: dbUser.status || 'Active',
          department: mapping.department,
          departmentCode: mapping.departmentCode,
          departmentName: mapping.departmentName,
          color: mapping.color,
          ...rosterFields,
          ...(studentId ? { studentId } : {})
        };
        // Wrong login card: refuse before any login attendance is recorded
        const wrongCard = cardMismatch(grantedUser);
        if (wrongCard) return res.status(403).json({ success: false, message: wrongCard });
        // Training staff (Trainer, Part-time, TL, Manager, Head): login = attendance start
        if (mapping.department === 'training') {
          try {
            await applySelfAttendance({ user: grantedUser, body: {}, query: {} }, 'start_work', 'login');
          } catch (err) {
            console.warn('Auto attendance on login failed:', err.message);
          }
        }
        // HR staff: login = record attendance with location
        if ((mapping.department === 'hr' || /hr|counsel/i.test(dbUser.role || '')) && !/business\s*lead/i.test(dbUser.role || '')) {
          try {
            const locBody = req.body?.location ? { location: req.body.location, address: req.body.address } : {};
            await applySelfAttendance({ user: grantedUser, body: locBody, query: {} }, 'start_work', 'login');
          } catch (err) {
            console.warn('Auto HR attendance on login failed:', err.message);
          }
        }
        return grant(grantedUser, `Welcome ${dbUser.name}`);
      }
      const isBuiltIn = normalizedEmail === 'admin' || Object.values(DEPARTMENT_PORTALS).some(d => d.defaultEmail.toLowerCase() === normalizedEmail);
      if (!isBuiltIn) return deny();
    }

    // 2. Built-in department portal accounts (incl. Admin) — enabled only when
    //    their password is set in the server environment
    const deptKey = normalizedEmail === 'admin'
      ? 'admin'
      : Object.keys(DEPARTMENT_PORTALS).find((k) => DEPARTMENT_PORTALS[k].defaultEmail.toLowerCase() === normalizedEmail);
    if (deptKey && deptKey !== 'student') {
      const dept = DEPARTMENT_PORTALS[deptKey];
      const envKey = deptKey === 'admin' ? 'ADMIN_PASSWORD' : `${deptKey.toUpperCase()}_PORTAL_PASSWORD`;
      const fallbackPass = `${deptKey.charAt(0).toUpperCase() + deptKey.slice(1)}@123`;
      const envMatches = process.env[envKey] ? (await checkPassword(password, process.env[envKey])).ok : false;
      const fallbackMatches = (await checkPassword(password, fallbackPass)).ok;
      if (!envMatches && !fallbackMatches) return deny();
      return grant({
        id: `usr_${dept.id}`,
        name: dept.userName,
        userName: dept.userName,
        email: dept.defaultEmail,
        department: dept.id,
        departmentCode: dept.code,
        departmentName: dept.name,
        role: deptKey === 'admin' ? 'Super Admin' : dept.role,
        branch: dept.branch,
        color: dept.color
      }, `Welcome ${dept.userName}`);
    }
  } catch (e) {
    console.error('Login error:', e.message);
    return res.status(500).json({ success: false, message: 'Login failed. Please try again.' });
  }

  return deny('Access denied. This account is not registered in ThoughtFlows ERP.');
});

// Logout — training staff and HR staff: logout = attendance close (latest logout of the day wins)
router.post('/auth/logout', async (req, res) => {
  try {
    const u = req.user || {};
    const isTraining = u.department === 'training' || Boolean(u.trainerRole);
    const isHR = u.department === 'hr' || /hr|counsel/i.test(u.role || '');
    if (!isTraining && !isHR) return res.json({ success: true });
    const rec = await applySelfAttendance(req, 'close_work', 'logout');
    res.json({ success: true, attendance: attendanceView(rec) });
  } catch (e) {
    res.status(e.status || 400).json({ success: false, error: e.message });
  }
});

// Login / logout attendance of training staff, scoped by role:
//   Head (and Admin/Leadership): everyone · Manager: self + their TLs & trainers
//   Team Lead: self + their trainers · Trainer: self only
router.get('/trainer/staff-attendance', async (req, res) => {
  try {
    const u = req.user || {};
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? req.query.from : todayStr();
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? req.query.to : from;
    // Training staff only — never HR / other departments' clock-ins
    const q = {
      date: { $gte: from, $lte: to },
      department: { $nin: ['hr', 'HR', 'cccp', 'marketing', 'admin', 'leadership', 'student'] },
      $or: [{ department: 'training' }, { staffRole: { $in: ['trainer', 'part_time', 'tl', 'manager', 'head'] } }]
    };
    const myName = String(u.name || '').trim();
    const role = isStrictTrainingHead(req) ? 'head' : trainingLeaderRole(req) || 'trainer';
    if (role !== 'head') {
      const names = new Set([myName.toLowerCase()]);
      if (role === 'tl' || role === 'manager') {
        const nameRx = exactNameRx(myName);
        const tq = role === 'tl'
          ? { $or: [{ teamLeadName: nameRx }, ...(u.leaderId ? [{ teamLeadId: u.leaderId }] : []), ...(u.supervisedTrainers?.length ? [{ trainerId: { $in: u.supervisedTrainers } }] : [])] }
          : { $or: [{ managerName: nameRx }, ...(u.leaderId ? [{ managerId: u.leaderId }] : []), ...(u.supervisedTrainers?.length ? [{ trainerId: { $in: u.supervisedTrainers } }] : [])] };
        const team = await Trainer.find(tq).select('trainerName teamLeadName').lean();
        team.forEach((t) => {
          if (t.trainerName) names.add(t.trainerName.trim().toLowerCase());
          if (role === 'manager' && t.teamLeadName) names.add(t.teamLeadName.trim().toLowerCase());
        });
      }
      q.employeeName = { $in: [...names].filter(Boolean).map((n) => exactNameRx(n)) };
    }
    const rows = await Attendance.find(q).sort({ date: -1, employeeName: 1 }).limit(2000);
    const today = todayStr();
    res.json(rows.map((r) => {
      const v = attendanceView(r);
      // A past day still "In Progress" means the person never logged out
      if (v.date < today && !v.workEndTime && v.workStartTime) {
        return { ...v, sessionStatus: 'Logout missing', calculatedWorkingMinutes: 0, durationText: '—' };
      }
      return v;
    }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ==========================================
// REAL ADMIN & MANAGEMENT API
// ==========================================
router.get('/admin/slabs', async (req, res) => {
  try {
    let slabs = await IncentiveSlab.find().sort({ min: 1 }).lean();
    res.json(slabs);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/admin/slabs', async (req, res) => {
  try {
    if (Array.isArray(req.body)) {
      for (const item of req.body) {
        if (item._id || item.slab) {
          await IncentiveSlab.findOneAndUpdate(
            item._id ? { _id: item._id } : { slab: item.slab },
            { $set: item },
            { upsert: true, new: true }
          );
        }
      }
    }
    const updatedSlabs = await IncentiveSlab.find().sort({ min: 1 });
    res.json({ success: true, slabs: updatedSlabs });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Admin → Speed Monitor: how long each API endpoint takes on this server
const isAdminCaller = (req) => /admin|leadership/i.test(String(req.user?.department || '')) || /\badmin\b/i.test(String(req.user?.role || ''));
router.get('/admin/perf-stats', (req, res) => {
  if (!isAdminCaller(req)) return res.status(403).json({ error: 'Admin only' });
  res.json({ ...getPerfStats(), now: new Date(), uptimeSec: Math.round(process.uptime()) });
});
router.post('/admin/perf-stats/reset', (req, res) => {
  if (!isAdminCaller(req)) return res.status(403).json({ error: 'Admin only' });
  resetPerfStats();
  res.json({ success: true });
});

router.get('/admin/audit-logs', async (req, res) => {
  try {
    let logs = await AuditLog.find().sort({ createdAt: -1 }).limit(100).lean();
    res.json(logs);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/admin/audit-logs', async (req, res) => {
  try {
    // Who and where come from the request itself, never from the browser
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const { id, _id, timestamp, ip, ...body } = req.body || {};
    const log = new AuditLog({
      ...body,
      user: req.user?.name || body.user || 'Unknown',
      ip: forwarded || req.ip || ''
    });
    await log.save();
    res.status(201).json(log);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Admin → User Accounts. Only the columns the table shows, and the list is kept in
// memory until any user changes (see userDataVersion) or 2 minutes pass.
let adminUsersCache = null; // { version, at, data }
router.get('/admin/users', async (req, res) => {
  try {
    const version = userDataVersion();
    if (adminUsersCache && adminUsersCache.version === version && Date.now() - adminUsersCache.at < 2 * 60000) {
      return res.json(adminUsersCache.data);
    }
    const users = await User.find()
      .select('name username email password phone role department branch status lastLogin avatarBg managerName createdAt')
      .sort({ createdAt: -1 })
      .lean();
    const formatted = users.map(u => ({
      id: u._id.toString(),
      _id: u._id.toString(),
      name: u.name,
      username: u.username || '',
      email: u.email,
      password: u.password || '',
      phone: u.phone || '',
      hasPassword: Boolean(u.password),
      role: u.role,
      department: u.department,
      branch: u.branch,
      status: u.status || 'Active',
      lastLogin: u.lastLogin || 'Never',
      avatarBg: u.avatarBg || 'bg-indigo-600',
      managerName: u.managerName || ''
    }));
    adminUsersCache = { version, at: Date.now(), data: formatted };
    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/admin/users', async (req, res) => {
  try {
    const { name, username, email, phone, password, role, department, branch, status, avatarBg, managerId, managerName } = req.body;
    const cleanUsername = String(username || '').trim().toLowerCase();
    const isWiseAppUser = /wiseapp/i.test(String(role || '')) || /wiseapp/i.test(String(department || ''));
    const rawEmail = String(email || '').trim().toLowerCase();
    const cleanEmail = rawEmail || (cleanUsername ? `${cleanUsername.replace(/[^a-z0-9._-]/g, '')}@wiseapp.thoughtflows.in` : '');

    if (!cleanEmail) {
      return res.status(400).json({ error: 'Email or Username is required' });
    }
    if (!isWiseAppUser && (!phone || String(phone).trim().length === 0)) {
      return res.status(400).json({ error: 'Mobile number is mandatory for all roles' });
    }
    if (!password || String(password).trim().length === 0) {
      return res.status(400).json({ error: 'Password is required' });
    }
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }
    if (cleanUsername) {
      const existingUsername = await User.findOne({ username: cleanUsername });
      if (existingUsername) {
        return res.status(400).json({ error: 'User with this username already exists' });
      }
    }
    const user = new User({
      name: name || cleanUsername || cleanEmail.split('@')[0],
      username: cleanUsername,
      email: cleanEmail,
      phone: phone || '',
      password: String(password).trim(),
      role: role || 'Staff',
      department: department || 'Medical Coding Faculty',
      branch: branch || '',
      status: status || 'Active',
      lastLogin: 'Never',
      avatarBg: avatarBg || 'bg-indigo-600',
      managerId: managerId || '',
      managerName: managerName || ''
    });
    await user.save();
    res.status(201).json({
      id: user._id.toString(),
      _id: user._id.toString(),
      name: user.name,
      username: user.username || '',
      email: user.email,
      password: user.password,
      phone: user.phone || '',
      role: user.role,
      department: user.department,
      branch: user.branch,
      status: user.status,
      lastLogin: user.lastLogin,
      avatarBg: user.avatarBg
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/admin/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const update = { ...req.body };
    delete update._id;
    if ('password' in update) {
      if (!update.password || String(update.password).trim().length === 0) return res.status(400).json({ error: 'Password cannot be empty' });
      update.password = String(update.password).trim();
    }
    let user;
    if (mongoose.Types.ObjectId.isValid(id)) {
      user = await User.findByIdAndUpdate(id, update, { new: true });
    invalidateStaffNames();
    } else {
      user = await User.findOneAndUpdate({ email: req.body.email }, update, { new: true });
    }
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({
      id: user._id.toString(),
      _id: user._id.toString(),
      name: user.name,
      username: user.username || '',
      email: user.email,
      password: user.password,
      phone: user.phone || '',
      role: user.role,
      department: user.department,
      branch: user.branch,
      status: user.status,
      lastLogin: user.lastLogin,
      avatarBg: user.avatarBg
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/admin/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (mongoose.Types.ObjectId.isValid(id)) {
      await User.findByIdAndDelete(id);
    invalidateStaffNames();
    } else if (req.query.email) {
      await User.findOneAndDelete({ email: req.query.email });
    }
    res.json({ success: true, message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// REAL TRAINER & FACULTY API (MONGODB BACKED)
// ==========================================
const studentKeyOf = (s) => (s?.studentId ? String(s.studentId) : String(s?._id || ''));
const escapeRegex = (v = '') => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const findStudentByAnyId = async (id) => {
  const isObjectId = mongoose.isValidObjectId(id);
  return Student.findOne({ $or: [...(isObjectId ? [{ _id: id }] : []), { studentId: id }] });
};

// Training staff may only act on their own students and records. Other
// departments (Admin, Leadership, HR…) keep their existing access.
const isTrainerReq = (req) => req.user?.department === 'training';
const myTrainerId = (req) => String(req.user?.trainerId || '');
const isTrainerLeader = (req) => {
  const u = req.user;
  if (!u) return false;
  if (['admin', 'leadership'].includes(u.department) || ['Admin', 'Super Admin'].includes(u.role)) return true;
  const role = String(u.role || '').toLowerCase();
  return (
    role.includes('head') ||
    role.includes('manager') ||
    role.includes('lead') ||
    role.includes('chief') ||
    role.includes('director') ||
    role.includes('tl')
  );
};
const trainerOwnsStudent = (req, st) => {
  if (!req.user) return false;
  if (!isTrainerReq(req) || isTrainerLeader(req)) return true;
  if (!st) return false;

  const me = String(req.user?.trainerId || '').trim();
  const myId = String(req.user?._id || req.user?.id || '').trim();
  const myName = String(req.user?.name || req.user?.userName || '').trim().toLowerCase();
  const stTrainerId = String(st.trainerId || '').trim();
  const stTrainerName = String(st.trainerName || st.trainer || '').trim().toLowerCase();

  if (me && stTrainerId && stTrainerId === me) return true;
  if (myId && stTrainerId && stTrainerId === myId) return true;
  if (myName && stTrainerName && (stTrainerName === myName || stTrainerName.includes(myName) || myName.includes(stTrainerName))) return true;
  if (!st.trainerId && st.handoverStatus === 'Sent to Training') return true;

  return false;
};
const trainerOwnsRecord = (req, rec) => {
  if (!req.user) return false;
  if (!isTrainerReq(req) || isTrainerLeader(req)) return true;
  if (!rec) return false;

  const me = String(req.user?.trainerId || '').trim();
  const myId = String(req.user?._id || req.user?.id || '').trim();
  const myName = String(req.user?.name || req.user?.userName || '').trim().toLowerCase();
  const recTrainerId = String(rec.trainerId || '').trim();
  const recTrainerName = String(rec.trainerName || rec.trainer || '').trim().toLowerCase();

  if (me && recTrainerId && recTrainerId === me) return true;
  if (myId && recTrainerId && recTrainerId === myId) return true;
  if (myName && recTrainerName && (recTrainerName === myName || recTrainerName.includes(myName) || myName.includes(recTrainerName))) return true;

  const sessTId = sessionTrainerId(req);
  if (sessTId && recTrainerId && recTrainerId === sessTId) return true;

  return false;
};
const NOT_YOUR_STUDENT = { error: 'This student is not allocated to you.' };
const NOT_YOUR_RECORD = { error: 'This belongs to another trainer.' };

// Single place every cross-department notification is written from
async function pushNotification(payload) {
  try {
    return await Notification.create(payload);
  } catch (e) {
    console.warn('pushNotification failed:', e.message);
    return null;
  }
}

// Student Portal bell: one student (by studentId) or every student of a batch
async function notifyStudent(studentId, payload) {
  if (!studentId) return null;
  return pushNotification({ audience: 'student', ...payload, recipientId: String(studentId), studentId: String(studentId) });
}
async function notifyBatch(batch, payload) {
  if (!batch) return null;
  return pushNotification({ audience: 'student', ...payload, recipientId: '', recipientName: '', batch: String(batch) });
}

// Readiness = average of technical knowledge, assessments, communication, and interview preparation
function computeReadiness(st) {
  const interview = typeof st.interviewPrepScore === 'number'
    ? st.interviewPrepScore
    : (typeof st.mockScore === 'number' ? st.mockScore : null);

  const parts = [
    st.technicalScore,
    st.assessmentScore,
    st.communicationScore,
    interview
  ].filter((v) => typeof v === 'number');

  if (parts.length === 0) return null;
  return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
}

// Doubt SLA: 24h normal. Unreplied past SLA → Overdue.
const DOUBT_SLA_HOURS = 24;
function formatDoubt(d) {
  const created = d.createdAt ? new Date(d.createdAt) : new Date();
  const since = d.lastStudentAt ? new Date(d.lastStudentAt) : created;
  const ageH = (Date.now() - created.getTime()) / 36e5;
  const waitH = (Date.now() - since.getTime()) / 36e5;
  let status = d.resolvedByStudent ? 'Resolved' : (d.status || 'New');
  if (status === 'Pending') status = 'New'; // old default
  if (!['Replied', 'Resolved'].includes(status) && waitH > DOUBT_SLA_HOURS) status = 'Overdue';
  const left = Math.max(0, Math.round(DOUBT_SLA_HOURS - waitH));
  const timeText = ageH < 1 ? `${Math.max(1, Math.round(ageH * 60))} min ago` : ageH < 48 ? `${Math.round(ageH)}h ago` : `${Math.round(ageH / 24)}d ago`;
  return {
    id: d._id.toString(),
    _id: d._id.toString(),
    student: d.student,
    studentName: d.student,
    studentId: d.studentId,
    topic: d.topic,
    course: d.course,
    question: d.question,
    batch: d.batch,
    trainerId: d.trainerId,
    trainerName: d.trainerName,
    status,
    reply: d.reply,
    repliedAt: d.repliedAt,
    createdAt: d.createdAt,
    thread: (d.thread || []).map((m) => ({ by: m.by, name: m.name, text: m.text, at: m.at })),
    resolvedByStudent: Boolean(d.resolvedByStudent),
    resolvedAt: d.resolvedAt || null,
    timeText,
    slaBadge: ['Replied', 'Resolved'].includes(status) ? 'Resolved' : status === 'Overdue' ? `SLA breached · ${DOUBT_SLA_HOURS}h` : `SLA · ${left}h left`
  };
}

// Doubt SLA watchdog — trainers must reply within DOUBT_SLA_HOURS of the
// student's (or follow-up's) message. Nudges the trainer as the deadline
// nears, then escalates to Leadership / Head of Trainer once it's breached.
// Runs on a timer since this is a long-running server (not serverless).
const DOUBT_REMINDER_HOURS = 20; // nudge 4h before the 24h SLA
async function checkDoubtSLAs() {
  try {
    const openDoubts = await TrainerDoubt.find({
      resolvedByStudent: { $ne: true },
      status: { $nin: ['Replied', 'Resolved'] }
    });
    for (const d of openDoubts) {
      const since = d.lastStudentAt || d.createdAt || new Date();
      const waitH = (Date.now() - new Date(since).getTime()) / 36e5;

      if (waitH > DOUBT_SLA_HOURS && !d.escalatedAt) {
        d.escalatedAt = new Date();
        await d.save();
        try {
          await Escalation.create({
            title: `Doubt unanswered 24h+: ${d.student}`,
            description: `${d.student}'s doubt on "${d.topic}" has been open ${Math.round(waitH)}h with no trainer reply (24h SLA).${d.trainerName ? ` Routed to ${d.trainerName}.` : ' No trainer was assigned.'}`,
            type: 'Doubt SLA Breach',
            priority: 'urgent',
            departmentCode: 'training',
            raisedBy: 'System',
            studentId: d.studentId || ''
          });
        } catch (e) { console.warn('Doubt SLA escalation create failed:', e.message); }
        if (d.trainerId) {
          await pushNotification({
            audience: 'trainer', recipientId: d.trainerId, recipientName: d.trainerName, type: 'doubt_overdue',
            title: `SLA breached: reply to ${d.student}'s doubt`,
            message: `"${d.topic}" has been open ${Math.round(waitH)}h — past the 24h reply SLA. Escalated to the Head of Trainer.`,
            studentId: d.studentId
          });
        }
      } else if (waitH > DOUBT_REMINDER_HOURS && !d.reminderSentAt && !d.escalatedAt) {
        d.reminderSentAt = new Date();
        await d.save();
        if (d.trainerId) {
          await pushNotification({
            audience: 'trainer', recipientId: d.trainerId, recipientName: d.trainerName, type: 'doubt_overdue',
            title: `Reply due soon: ${d.student}'s doubt`,
            message: `"${d.topic}" needs a reply within ${Math.max(0, Math.round(DOUBT_SLA_HOURS - waitH))}h to stay inside the 24h SLA.`,
            studentId: d.studentId
          });
        }
      }
    }
  } catch (e) {
    console.warn('checkDoubtSLAs failed:', e.message);
  }
}
setInterval(checkDoubtSLAs, 15 * 60 * 1000);
setTimeout(checkDoubtSLAs, 30 * 1000);

// A demo whose scheduled slot has passed, still 'booked'/'confirmed' (i.e.
// never started/confirmed-attended/already-missed), is auto-marked 'missed'
// and the matching Head of Trainer is notified. A grace window after the
// scheduled START time avoids flagging a trainer who started a minute or two
// late; anything already 'attended' or 'missed' (or cancelled) is left alone,
// per "only mark as missed if it has not actually started or been conducted."
const DEMO_MISSED_GRACE_MINUTES = 30;

function demoScheduledStart(demo) {
  if (!demo.preferredDate) return null;
  const range = parseSlotToRange(demo.timeSlot || demo.time || '');
  if (!range) return null;
  const h = Math.floor(range.startMin / 60);
  const m = range.startMin % 60;
  const local = `${demo.preferredDate}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
  const t = new Date(`${local}+05:30`); // academy runs on IST
  return isNaN(t.getTime()) ? null : t;
}

// Find the Head of Trainer for a demo's branch/location, falling back to every
// head when no zone match is found (safer to over-notify than to drop it).
function headsForDemo(demo) {
  const text = `${demo.location || ''} ${demo.branch || ''}`.toLowerCase();
  const matched = HEAD_OF_TRAINERS_MASTER.filter((h) =>
    (h.branches || []).some((b) => text.includes(String(b).toLowerCase()))
  );
  return matched.length ? matched : HEAD_OF_TRAINERS_MASTER;
}

async function checkMissedDemos() {
  try {
    const candidates = await Demo.find({
      status: { $in: ['booked', 'confirmed'] },
      preferredDate: { $ne: '' }
    });
    for (const demo of candidates) {
      const start = demoScheduledStart(demo);
      if (!start) continue;
      const deadline = new Date(start.getTime() + DEMO_MISSED_GRACE_MINUTES * 60000);
      if (Date.now() < deadline.getTime()) continue;

      demo.status = 'missed';
      demo.autoMissed = true;
      demo.missedAt = new Date();
      demo.missedReason = 'Scheduled time passed without the demo being started or conducted.';
      demo.disabledForStart = true;
      await demo.save();

      const heads = headsForDemo(demo);
      for (const head of heads) {
        try {
          const headTrainer = head.email ? await Trainer.findOne({ email: head.email }).lean() : null;
          await pushNotification({
            audience: 'trainer',
            recipientId: headTrainer?.trainerId || head.id,
            recipientName: head.name,
            type: 'demo_missed',
            title: `Demo missed: ${demo.candidateName}`,
            message: `${demo.trainer || 'The assigned trainer'}'s demo with ${demo.candidateName} was scheduled for ${demo.preferredDate} ${demo.timeSlot || demo.time || ''} and was not started/conducted. Reassign or reschedule it.`,
            createdBy: 'System'
          });
        } catch (e) { console.warn('Missed-demo notify failed:', e.message); }
      }

      try {
        await Escalation.create({
          title: `Demo missed: ${demo.candidateName}`,
          description: `${demo.trainer || 'The assigned trainer'} did not start/conduct ${demo.candidateName}'s ${demo.course || ''} demo scheduled for ${demo.preferredDate} ${demo.timeSlot || demo.time || ''}.`,
          type: 'Demo Missed',
          priority: 'urgent',
          departmentCode: 'ACAD',
          raisedBy: 'System'
        });
      } catch (e) { console.warn('Missed-demo escalation create failed:', e.message); }
    }
  } catch (e) {
    console.warn('checkMissedDemos failed:', e.message);
  }
}
setInterval(checkMissedDemos, 5 * 60 * 1000);
setTimeout(checkMissedDemos, 45 * 1000);

// Trainer profile — the Trainer roster record attached to the signed-in user
router.get('/trainer/me', async (req, res) => {
  try {
    const { trainerId, email, name } = req.query;
    const or = [];
    if (trainerId) or.push({ trainerId });
    if (email) {
      const e = String(email).trim().toLowerCase();
      or.push({ email: e }, { zoomEmail: e });
    }
    if (name) or.push({ trainerName: new RegExp(`^${escapeRegex(String(name).trim())}$`, 'i') });
    if (!or.length) return res.status(400).json({ error: 'trainerId, email or name is required' });

    // This endpoint returns pay/incentive fields, so it may only be used to fetch the
    // caller's OWN trainer record (by their own trainerId/email/name) — never someone
    // else's — unless the caller is Admin/Leadership or a designated Head of Trainer.
    const u = req.user || {};
    const isSelf =
      (trainerId && u.trainerId && String(trainerId) === String(u.trainerId)) ||
      (email && u.email && String(email).trim().toLowerCase() === String(u.email).trim().toLowerCase()) ||
      (name && (u.name || u.userName) && String(name).trim().toLowerCase() === String(u.name || u.userName).trim().toLowerCase());
    if (!isSelf) {
      const privileged = await isHeadOfTrainerUser(req);
      if (!privileged) {
        return res.status(403).json({ error: 'You can only view your own trainer profile.' });
      }
    }

    const trainer = await Trainer.findOne({ $or: or });
    if (!trainer) return res.status(404).json({ error: 'No trainer roster record found for this account' });
    res.json(trainer);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET Doubts (optionally only the ones routed to one trainer)
router.get('/trainer/doubts', async (req, res) => {
  try {
    const { trainerId, studentId } = req.query;
    const query = {};
    if (isIndividualTrainerUser(req)) {
      query.trainerId = req.user.trainerId;
    } else if (isTrainerTLUser(req) || isTrainerManagerUser(req)) {
      const allowedTrainers = req.user.supervisedTrainers || [];
      if (allowedTrainers.length) {
        query.trainerId = { $in: allowedTrainers };
      }
    } else if (trainerId) {
      query.trainerId = trainerId;
    }
    if (studentId) query.studentId = studentId;
    const doubts = await TrainerDoubt.find(query).sort({ createdAt: -1 }).lean();
    res.json(doubts.map(formatDoubt));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST New Doubt — accepts the student portal's field names and routes the
// doubt to the student's allocated trainer (set by HR at handover)
router.post('/trainer/doubts', async (req, res) => {
  try {
    const b = req.body || {};
    const student = b.studentId ? await findStudentByAnyId(b.studentId) : null;
    // A student's doubt always goes to their allocated trainer
    const fromStudent = req.user?.department === 'student';
    let trainerId = (!fromStudent && b.trainerId) || student?.trainerId || '';
    let trainerName = (!fromStudent && b.trainerName) || student?.trainerName || '';
    if (!trainerId && !fromStudent && b.trainer) {
      const t = await Trainer.findOne({ trainerName: new RegExp(`^${escapeRegex(b.trainer)}$`, 'i') });
      if (t) { trainerId = t.trainerId; trainerName = t.trainerName; }
    }
    const newDoubt = await TrainerDoubt.create({
      student: b.student || b.studentName || student?.name || 'Student',
      studentId: b.studentId || student?.studentId || '',
      topic: b.topic || b.chapter || b.subject || 'General',
      course: b.course || b.subject || student?.course || '',
      question: b.question,
      batch: b.batch || student?.batchName || student?.course || '',
      trainerId,
      trainerName,
      status: 'New',
      reply: ''
    });
    if (trainerId) {
      await pushNotification({
        audience: 'trainer', recipientId: trainerId, recipientName: trainerName, type: 'doubt',
        title: `New doubt from ${newDoubt.student}`, message: newDoubt.question, studentId: newDoubt.studentId
      });
    }
    res.status(201).json(formatDoubt(newDoubt));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// PUT Reply to Doubt
router.put('/trainer/doubts/:id/reply', async (req, res) => {
  try {
    const { reply, trainerId, trainerName } = req.body || {};
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid doubt id' });
    if (!String(reply || '').trim()) return res.status(400).json({ error: 'Reply is empty' });
    if (isTrainerReq(req)) {
      const doubt = await TrainerDoubt.findById(req.params.id).select('trainerId studentId');
      if (!doubt) return res.status(404).json({ error: 'Doubt not found' });
      let allowed = true;
      if (doubt.trainerId) allowed = doubt.trainerId === myTrainerId(req);
      else if (doubt.studentId) allowed = trainerOwnsStudent(req, await findStudentByAnyId(doubt.studentId));
      if (!allowed) return res.status(403).json(NOT_YOUR_RECORD);
    }
    const setFields = { reply, status: 'Replied', repliedAt: new Date(), reminderSentAt: null, escalatedAt: null };
    const tId = isTrainerReq(req) ? myTrainerId(req) : (trainerId || req.user?.trainerId || req.user?.id);
    const tName = isTrainerReq(req) ? (trainerName || req.user?.name) : (trainerName || req.user?.name);
    if (tId) setFields.trainerId = tId;
    if (tName) setFields.trainerName = tName;
    const updated = await TrainerDoubt.findByIdAndUpdate(
      req.params.id,
      { $set: { ...setFields, resolvedByStudent: false }, $push: { thread: { by: 'trainer', name: setFields.trainerName || tName || 'Trainer', text: String(reply).trim(), at: setFields.repliedAt } } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Doubt not found' });
    await notifyStudent(updated.studentId, {
      type: 'doubt', title: `${updated.trainerName || 'Your trainer'} replied to your doubt`,
      message: `${updated.topic ? `${updated.topic}: ` : ''}${String(reply || '').slice(0, 200)}`, createdBy: updated.trainerName || ''
    });
    res.json(formatDoubt(updated));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

const formatAssessment = (t) => {
  const obj = t.toObject();
  return {
    ...obj,
    id: t._id.toString(),
    _id: t._id.toString(),
    scores: obj.scores instanceof Map ? Object.fromEntries(obj.scores) : (obj.scores || {})
  };
};

// Each student's assessmentScore = average % across every test they were scored in
async function recomputeAssessmentScores(studentKeys) {
  const keys = [...new Set(studentKeys.filter(Boolean))];
  if (!keys.length) return;
  // Only the scores and totals are needed here — not the questions / rationale text
  const tests = await TrainerAssessment.find({ $or: keys.map((k) => ({ [`scores.${k}`]: { $exists: true } })) }).select('scores totalMarks').lean();
  for (const key of keys) {
    const pcts = [];
    tests.forEach((t) => {
      const v = t.scores?.get ? t.scores.get(key) : t.scores?.[key];
      if (typeof v === 'number' && t.totalMarks > 0) pcts.push((v / t.totalMarks) * 100);
    });
    const st = await findStudentByAnyId(key);
    if (!st) continue;
    st.assessmentScore = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
    st.readinessScore = computeReadiness(st);
    await st.save();
  }
}

// GET Assessments
router.get('/trainer/assessments', async (req, res) => {
  try {
    const query = req.query.trainerId ? { trainerId: req.query.trainerId } : {};
    const list = await TrainerAssessment.find(query).sort({ createdAt: -1 });
    res.json(list.map(formatAssessment));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST Create Assessment
router.post('/trainer/assessments', async (req, res) => {
  try {
    const { id, _id, ...body } = req.body || {};
    if (isTrainerReq(req)) {
      body.trainerId = myTrainerId(req);
      body.trainerName = body.trainerName || req.user?.name || '';
    }
    const newTest = await TrainerAssessment.create({ status: 'Active', scores: {}, ...body });
    await notifyBatch(newTest.batch, {
      type: 'assessment', title: `New ${newTest.type || 'test'}: ${newTest.name}`,
      message: [newTest.topic, newTest.date && `on ${newTest.date}`, newTest.totalMarks && `${newTest.totalMarks} marks`].filter(Boolean).join(' · '),
      createdBy: newTest.trainerName || ''
    });
    res.status(201).json(formatAssessment(newTest));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// PUT Update Assessment Scores → also refreshes each student's assessment average & readiness
router.put('/trainer/assessments/:id/scores', async (req, res) => {
  try {
    const item = await TrainerAssessment.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Assessment not found' });
    if (item.trainerId && !trainerOwnsRecord(req, item)) return res.status(403).json(NOT_YOUR_RECORD);
    const currentScores = item.scores instanceof Map ? Object.fromEntries(item.scores) : (item.scores || {});
    const incoming = {};
    const removed = [];
    const max = Number(item.totalMarks) || 0;
    for (const [k, v] of Object.entries(req.body.scores || {})) {
      // null / '' clears a score that was entered by mistake
      if (v === null || v === '') { if (k in currentScores) removed.push(k); continue; }
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || (max > 0 && n > max)) return res.status(400).json({ error: `Each score must be between 0 and ${max || 'the total marks'}` });
      incoming[k] = n;
    }
    if (isTrainerReq(req)) {
      for (const k of Object.keys(incoming)) {
        if (!trainerOwnsStudent(req, await findStudentByAnyId(k))) return res.status(403).json({ error: `Student ${k} is not allocated to you` });
      }
    }
    const merged = { ...currentScores, ...incoming };
    removed.forEach((k) => { delete merged[k]; });
    item.scores = merged;
    if (Object.keys(merged).length) { if (item.status === 'Active') item.status = 'Scored'; }
    else if (item.status === 'Scored') item.status = 'Active';
    await item.save();
    await recomputeAssessmentScores([...Object.keys(incoming), ...removed]);
    for (const key of Object.keys(incoming)) {
      const st = await findStudentByAnyId(key);
      if (st) {
        await notifyStudent(st.studentId, {
          type: 'score', title: `Score published: ${item.name}`,
          message: `You scored ${incoming[key]}/${item.totalMarks || '—'}.`, createdBy: item.trainerName || ''
        });
      }
    }
    res.json(formatAssessment(item));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// PUT Update Assessment Rationale
router.put('/trainer/assessments/:id/rationale', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const item = await TrainerAssessment.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Assessment not found' });
    if (item.trainerId && !trainerOwnsRecord(req, item)) return res.status(403).json(NOT_YOUR_RECORD);
    item.rationale = req.body.rationale;
    await item.save();
    res.json(formatAssessment(item));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Recompute Student.attendancePct from every recorded class; notify HR when a
// student falls below 75% for the first time
const ATTENDANCE_RISK_PCT = 75;
async function recomputeAttendance(studentKeys) {
  for (const key of [...new Set(studentKeys.filter(Boolean))]) {
    const sessions = await ClassAttendance.find({ [`records.${key}`]: { $exists: true } }).select('records');
    if (!sessions.length) continue;
    let attended = 0;
    sessions.forEach((sess) => {
      const v = sess.records?.get ? sess.records.get(key) : sess.records?.[key];
      if (v === 'Present' || v === 'Late') attended += 1;
    });
    const pct = Math.round((attended / sessions.length) * 100);
    const st = await findStudentByAnyId(key);
    if (!st) continue;
    const prev = st.attendancePct;
    st.attendancePct = pct;
    await st.save();
    if (pct < ATTENDANCE_RISK_PCT && (typeof prev !== 'number' || prev >= ATTENDANCE_RISK_PCT)) {
      await pushNotification({
        audience: 'hr', recipientName: st.hrName || '', type: 'attendance',
        title: `Attendance alert: ${st.name}`,
        message: `${st.name} (${st.studentId}) dropped to ${pct}% attendance in ${st.trainerName || 'training'}'s class. Please follow up.`,
        studentId: st.studentId, createdBy: st.trainerName || ''
      });
      await notifyStudent(st.studentId, {
        type: 'attendance', title: `Your attendance is ${pct}%`,
        message: `Attendance below ${ATTENDANCE_RISK_PCT}% can hold back your certification and placement. Please attend the upcoming classes.`,
        createdBy: st.trainerName || ''
      });
    }
  }
}

// GET Attendance — filter by trainer / batch / date
router.get('/trainer/attendance', async (req, res) => {
  try {
    const { trainerId, batch, date, from } = req.query;
    const query = {};
    if (isIndividualTrainerUser(req)) {
      query.trainerId = req.user.trainerId;
    } else if (isTrainerTLUser(req) || isTrainerManagerUser(req)) {
      const allowedTrainers = req.user.supervisedTrainers || [];
      if (allowedTrainers.length) {
        query.trainerId = { $in: allowedTrainers };
      }
    } else if (trainerId) {
      query.trainerId = trainerId;
    }
    if (batch) query.batch = batch;
    if (date) query.date = date;
    if (from) query.date = { $gte: from };
    const list = await ClassAttendance.find(query).sort({ date: -1 });
    res.json(
      list.map((a) => {
        const obj = a.toObject();
        let records = obj.records || {};
        if (records instanceof Map) {
          records = Object.fromEntries(records);
        } else if (Array.isArray(records)) {
          records = Object.fromEntries(records);
        }
        return { ...obj, id: a._id.toString(), records };
      })
    );
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Batches are keyed by their exact name everywhere (materials, tests, live
// classes, notifications), so "CPC · 7PM" and "cpc - 7 pm" must resolve to one.
const batchMatchKey = (name = '') => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
const tidyBatchName = (name = '') => String(name).replace(/\s+/g, ' ').trim();
const courseKeyForSyllabus = (name = '') => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');

function parseTimeSlotMinutes(slot = '') {
  const m = String(slot || '').match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*[-–to]+\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!m) return { startMin: null, endMin: null };
  const toMin = (hStr, minStr, ampm) => {
    let h = parseInt(hStr, 10);
    const min = parseInt(minStr || '0', 10);
    const ap = (ampm || '').toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  };
  const endAp = m[6] || m[3] || '';
  const startAp = m[3] || (parseInt(m[1], 10) > parseInt(m[4], 10) ? 'AM' : endAp);
  return {
    startMin: toMin(m[1], m[2], startAp),
    endMin: toMin(m[4], m[5], endAp)
  };
}

async function syncTrainerScheduledClass(trainerDoc, { batchName, course, scheduledTime, days = 'Weekdays' }) {
  if (!trainerDoc || !batchName || !scheduledTime) return;
  const { startMin, endMin } = parseTimeSlotMinutes(scheduledTime);
  const existing = Array.isArray(trainerDoc.scheduledClasses) ? trainerDoc.scheduledClasses : [];
  const bKey = batchMatchKey(batchName);
  const idx = existing.findIndex((c) => batchMatchKey(c.batch || '') === bKey);
  const entry = {
    name: course || existing[idx]?.name || 'Class',
    timeSlot: scheduledTime,
    startMin: startMin ?? existing[idx]?.startMin ?? 0,
    endMin: endMin ?? existing[idx]?.endMin ?? 0,
    batch: batchName,
    days: days || existing[idx]?.days || trainerDoc.workingDays || 'Weekdays'
  };
  if (idx >= 0) {
    trainerDoc.scheduledClasses[idx] = { ...(trainerDoc.scheduledClasses[idx]?.toObject?.() || trainerDoc.scheduledClasses[idx]), ...entry };
  } else {
    trainerDoc.scheduledClasses.push(entry);
  }
  await trainerDoc.save().catch(() => {});
}

async function ensureBatchSyllabusDoc(batchName, course, trainerId = '', trainerName = '') {
  const cleanBatch = tidyBatchName(batchName);
  if (!cleanBatch) return null;
  const bKey = batchMatchKey(cleanBatch);
  let doc = await BatchSyllabus.findOne({ batchKey: bKey });
  if (doc) return doc;
  const courseDoc = course ? await CourseSyllabus.findOne({ courseKey: courseKeyForSyllabus(course) }) : null;
  const masterModules = (courseDoc?.modules || []).map((m) => ({
    name: m.name,
    done: false,
    doneAt: null,
    doneBy: ''
  }));
  doc = await BatchSyllabus.create({
    batch: cleanBatch,
    batchKey: bKey,
    course: course || '',
    trainerId: trainerId || '',
    trainerName: trainerName || '',
    modules: masterModules
  });
  return doc;
}

async function generateBatchCode(course = 'BATCH') {
  const prefix = String(course || 'BATCH').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'BATCH';
  const count = await Batch.countDocuments();
  let seq = count + 1;
  while (seq < count + 500) {
    const code = `B-${prefix}-${String(seq).padStart(3, '0')}`;
    const exists = await Batch.exists({ batchCode: code });
    if (!exists) return code;
    seq += 1;
  }
  return `B-${prefix}-${Date.now().toString().slice(-5)}`;
}

async function totalSyllabusModuleCount(batchName, course) {
  const bKey = batchMatchKey(batchName || '');
  const batchSyl = bKey ? await BatchSyllabus.findOne({ batchKey: bKey }).select('modules').lean() : null;
  if (batchSyl?.modules?.length) return batchSyl.modules.length;
  const cKey = courseKeyForSyllabus(course || '');
  const courseSyl = cKey ? await CourseSyllabus.findOne({ courseKey: cKey }).select('modules').lean() : null;
  if (courseSyl?.modules?.length) return courseSyl.modules.length;
  return 5;
}

function applyStudentModuleProgress(st, { moduleName, done = true, doneBy = '', source = 'attendance', totalModules = 5 }) {
  const cleanMod = String(moduleName || '').trim();
  if (!cleanMod) return;
  const list = Array.isArray(st.studentModuleProgress) ? [...st.studentModuleProgress] : [];
  const norm = cleanMod.toLowerCase();
  const idx = list.findIndex((m) => String(m.moduleName || '').trim().toLowerCase() === norm);
  if (idx >= 0) {
    list[idx].done = Boolean(done);
    list[idx].doneAt = done ? (list[idx].doneAt || new Date()) : null;
    list[idx].doneBy = done ? (doneBy || list[idx].doneBy || '') : '';
    list[idx].source = source || list[idx].source || 'attendance';
  } else {
    list.push({
      moduleName: cleanMod,
      done: Boolean(done),
      doneAt: done ? new Date() : null,
      doneBy: done ? doneBy : '',
      source
    });
  }
  st.studentModuleProgress = list;

  const completedSet = new Set(Array.isArray(st.completedModules) ? st.completedModules : []);
  if (done) {
    completedSet.add(cleanMod);
    st.syllabusModule = cleanMod;
  } else {
    for (const item of completedSet) {
      if (String(item).trim().toLowerCase() === norm) completedSet.delete(item);
    }
  }
  st.completedModules = [...completedSet];

  const denom = Math.max(1, Number(totalModules) || 5);
  const doneCount = list.filter((m) => m.done).length;
  const effectiveDone = Math.max(doneCount, st.completedModules.length);
  st.syllabusProgressPct = st.syllabusCompleted ? 100 : Math.min(100, Math.round((effectiveDone / denom) * 100));
}

// POST Record Attendance — merges marks into that day's class record
router.post('/trainer/attendance', async (req, res) => {
  try {
    const { trainerId: bodyTrainerId = '', trainerName = '', batch, date, topic, records: rawRecords = {}, isOnline, sessionId } = req.body || {};
    if (!batch) return res.status(400).json({ error: 'batch is required' });
    const trainerId = isTrainerReq(req) ? myTrainerId(req) : bodyTrainerId;
    const records = {};
    for (const [k, v] of Object.entries(rawRecords || {})) {
      if (!['Present', 'Late', 'Absent'].includes(v)) continue;
      if (isTrainerReq(req) && !trainerOwnsStudent(req, await findStudentByAnyId(k))) continue;
      records[k] = v;
    }
    if (Object.keys(rawRecords || {}).length && !Object.keys(records).length) return res.status(403).json(NOT_YOUR_STUDENT);
    const day = date || todayStr();

    // Check if there is an online session linked or conducted for this batch today
    let liveSession = null;
    if (sessionId && mongoose.isValidObjectId(sessionId)) {
      liveSession = await LiveClassSession.findById(sessionId);
    } else {
      const dayStart = new Date(`${day}T00:00:00.000Z`);
      const dayEnd = new Date(`${day}T23:59:59.999Z`);
      liveSession = await LiveClassSession.findOne({
        batch: tidyBatchName(batch),
        startedAt: { $gte: dayStart, $lte: dayEnd }
      }).sort({ startedAt: -1 });
    }

    // Online Attendance Rule: For online sessions, option to mark attendance as present
    // should become available only after the student attends at least 1 hour and 45 minutes (105 min).
    const isOnlineSession = Boolean(isOnline || liveSession);
    for (const [k, v] of Object.entries(records)) {
      if (v === 'Present') {
        const student = await findStudentByAnyId(k);
        const studentIsOnline = isOnlineSession || student?.mode === 'Online';
        if (studentIsOnline && liveSession) {
          const join = (liveSession.joins || []).find((j) => j.studentId === student?.studentId || j.name === student?.name);
          const attendedMins = join?.durationMinutes ?? (join?.joinedAt ? Math.max(0, Math.round(((join.lastJoinAt || liveSession.endedAt || new Date()) - new Date(join.joinedAt)) / 60000)) : 0);
          if (attendedMins < 105) {
            return res.status(400).json({
              error: `For online sessions, the option to mark attendance as Present is available only after attending at least 1 hour and 45 minutes (105 mins). ${student?.name || k} attended ${attendedMins} mins.`
            });
          }
        }
      }
    }

    const set = { trainerName };
    if (topic) set.topic = topic;
    Object.entries(records).forEach(([k, v]) => { set[`records.${k}`] = v; });
    const doc = await ClassAttendance.findOneAndUpdate(
      { trainerId, batch, date: day },
      { $set: set },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    await recomputeAttendance(Object.keys(records));

    // Syllabus Tracker: Automatically tick off the matching module (from the
    // course's Head-of-Trainer-managed master list) for the corresponding session,
    // and track batch progress INDIVIDUALLY for each student based on attendance.
    let updatedSyllabus = null;
    if (topic && String(topic).trim()) {
      const cleanTopic = String(topic).trim();
      const bKey = batchMatchKey(batch);
      let sylDoc = await BatchSyllabus.findOne({ batchKey: bKey });
      const existingIndex = sylDoc ? (sylDoc.modules || []).findIndex(
        (m) => m.name.toLowerCase() === cleanTopic.toLowerCase() ||
               cleanTopic.toLowerCase().includes(m.name.toLowerCase()) ||
               m.name.toLowerCase().includes(cleanTopic.toLowerCase())
      ) : -1;
      const by = trainerName || req.user?.name || 'Trainer';
      let matchedModuleName = cleanTopic;
      if (sylDoc && existingIndex >= 0) {
        matchedModuleName = sylDoc.modules[existingIndex].name;
        sylDoc.modules[existingIndex].done = true;
        sylDoc.modules[existingIndex].doneAt = new Date();
        sylDoc.modules[existingIndex].doneBy = by;
        sylDoc.updatedBy = by;
        if (trainerId) sylDoc.trainerId = trainerId;
        if (trainerName) sylDoc.trainerName = trainerName;
        await sylDoc.save();
        updatedSyllabus = sylDoc;
      }

      // Track individual progress per student: Present/Late students get this module credited;
      // Absent students do NOT get automatic credit until they catch up.
      const totalMods = await totalSyllabusModuleCount(batch, sylDoc?.course);
      for (const [k, status] of Object.entries(records)) {
        const st = await findStudentByAnyId(k);
        if (!st) continue;
        if (status === 'Present' || status === 'Late') {
          applyStudentModuleProgress(st, {
            moduleName: matchedModuleName,
            done: true,
            doneBy: by,
            source: 'attendance',
            totalModules: totalMods
          });
          await st.save().catch(() => {});
        }
      }

      // Notify the batch about the syllabus update — only when the topic actually
      // matched a module on the course's master syllabus and progress was saved.
      if (updatedSyllabus) {
        const doneCount = updatedSyllabus.modules.filter((m) => m.done).length;
        const pct = updatedSyllabus.modules.length ? Math.round((doneCount / updatedSyllabus.modules.length) * 100) : 0;
        await notifyBatch(batch, {
          type: 'module',
          title: `Syllabus updated: ${cleanTopic}`.slice(0, 180),
          message: `Session completed and tracked in syllabus tracker (${doneCount} of ${updatedSyllabus.modules.length} modules covered, ${pct}%).`,
          createdBy: by
        }).catch(() => {});
      }
    }

    res.json({
      success: true,
      data: { ...doc.toObject(), records: Object.fromEntries(doc.records || []) },
      syllabus: updatedSyllabus
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// HR → TRAINING HANDOVER  and  TRAINING → HR PROGRESS
// ==========================================
async function canonicalBatchName(name, trainerId) {
  const clean = tidyBatchName(name);
  if (!clean) return '';
  const key = batchMatchKey(clean);
  const existingBatch = await Batch.findOne({ batchKey: key }).select('batchName').lean();
  if (existingBatch?.batchName) return existingBatch.batchName;
  const existing = await Student.distinct('batchName', trainerId ? { trainerId } : {});
  return existing.find((b) => b && batchMatchKey(b) === key) || clean;
}

// ==========================================
// UTILIZATION DASHBOARD: HOURLY WORK PLANNING & REPORTING
// ==========================================

// Helper: Normalize date string to YYYY-MM-DD in IST
function getTodayIST() {
  const d = new Date();
  const utc = d.getTime() + d.getTimezoneOffset() * 60000;
  const istDate = new Date(utc + 3600000 * 5.5);
  const y = istDate.getFullYear();
  const m = String(istDate.getMonth() + 1).padStart(2, '0');
  const day = String(istDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Branch scope: a Manager / TL also covers staff in their assigned branch(es) —
// the same rule the Trainer Manager / TL dashboards use for their trainer lists.
function utilCallerBranches(caller) {
  return [...(Array.isArray(caller?.branches) ? caller.branches : []), caller?.branch]
    .filter(Boolean).map((b) => String(b).trim().toLowerCase()).filter(Boolean);
}
function utilInMyBranches(caller, branchName) {
  const mine = utilCallerBranches(caller);
  const b = String(branchName || '').trim().toLowerCase();
  return Boolean(b) && mine.some((m) => b.includes(m) || m.includes(b));
}

// Helper: Get user's effective role and identity for utilization
// Manager may plan for: their TLs, trainers whose manager is them, and trainers
// under any TL that reports to them (manager set on the TL only).
async function managerCanPlanFor(caller, { userId, managerId, managerName, teamLeadId }) {
  const ids = [caller.leaderId, caller.id].filter(Boolean).map((v) => String(v).toLowerCase());
  const myName = String(caller.name || '').trim().toLowerCase();
  const isMine = (mid, mname) => (mid && ids.includes(String(mid).toLowerCase())) || (myName && String(mname || '').trim().toLowerCase() === myName);
  if (isMine(managerId, managerName)) return true;
  const tr = await Trainer.findOne({
    $or: [
      { trainerId: new RegExp(`^${escapeRegex(String(userId))}$`, 'i') },
      ...(mongoose.isValidObjectId(userId) ? [{ _id: userId }] : [])
    ]
  }).lean();
  if (tr && isMine(tr.managerId, tr.managerName)) return true;
  const tlId = tr?.teamLeadId || teamLeadId || (mongoose.isValidObjectId(userId) ? userId : '');
  if (tlId) {
    if (mongoose.isValidObjectId(tlId)) {
      const tlUser = await User.findById(tlId).select('managerId managerName').lean();
      if (tlUser && isMine(tlUser.managerId, tlUser.managerName)) return true;
    }
    const tlTr = await Trainer.findOne({ trainerId: new RegExp(`^${escapeRegex(String(tlId))}$`, 'i') }).select('managerId managerName').lean();
    if (tlTr && isMine(tlTr.managerId, tlTr.managerName)) return true;
  }
  if (mongoose.isValidObjectId(userId)) {
    const usr = await User.findById(userId).select('managerId managerName branch role').lean();
    if (usr && isMine(usr.managerId, usr.managerName)) return true;
    // TL in one of my branches
    if (usr && /lead|\btl\b/i.test(usr.role || '') && utilInMyBranches(caller, usr.branch)) return true;
  }
  // Trainer in one of my branches
  if (tr && utilInMyBranches(caller, tr.branchName || tr.branch)) return true;
  return false;
}

// Every id a leader / trainer may appear under in hourly-work records
// (roster trainerId, leader id, login id) — compared case-insensitively.
function utilCallerIds(req, caller) {
  const u = req.user || {};
  return new Set([u.trainerId, u.leaderId, u.id, u._id, caller?.id, caller?.leaderId]
    .filter(Boolean).map((v) => String(v).trim().toLowerCase()));
}
const utilIsSelf = (req, caller, userId) => utilCallerIds(req, caller).has(String(userId || '').trim().toLowerCase());

// TL may manage trainers reporting to them (per the saved work plan or the roster)
async function tlCanManage(req, caller, userId, teamLeadIdHint = '', teamLeadNameHint = '') {
  const mine = utilCallerIds(req, caller);
  const myName = String(caller?.name || '').trim().toLowerCase();
  if (teamLeadIdHint && mine.has(String(teamLeadIdHint).toLowerCase())) return true;
  if (teamLeadNameHint && myName && String(teamLeadNameHint).trim().toLowerCase() === myName) return true;
  const tr = await Trainer.findOne({
    $or: [
      { trainerId: new RegExp(`^${escapeRegex(String(userId))}$`, 'i') },
      ...(mongoose.isValidObjectId(userId) ? [{ _id: userId }] : [])
    ]
  }).select('teamLeadId teamLeadName branchName branch').lean();
  if (tr?.teamLeadId && mine.has(String(tr.teamLeadId).toLowerCase())) return true;
  if (tr && !tr.teamLeadId && !tr.teamLeadName && utilInMyBranches(caller, tr.branchName || tr.branch)) return true;
  if (myName && tr?.teamLeadName && String(tr.teamLeadName).trim().toLowerCase() === myName) return true;
  if (mongoose.isValidObjectId(userId)) {
    const usr = await User.findById(userId).select('teamLeadId teamLeadName leaderId').lean();
    if (usr?.teamLeadId && mine.has(String(usr.teamLeadId).toLowerCase())) return true;
    if (myName && usr?.teamLeadName && String(usr.teamLeadName).trim().toLowerCase() === myName) return true;
  }
  return false;
}

function getUtilizationUserIdentity(req) {
  const u = req.user || {};
  const query = req.query || {};
  const body = req.body || {};

  const id = u.trainerId || u.leaderId || u.id || u._id || query.callerId || body.callerId || '';
  const name = u.name || u.userName || query.callerName || body.callerName || '';
  let role = u.trainerRole || query.callerRole || body.callerRole || '';

  if (!role) {
    const rawRole = String(u.role || '').toLowerCase();
    if (/department head of training|head of trainer|chief trainer|chief faculty|training head/i.test(rawRole) || u.department === 'leadership') role = 'head';
    else if (/manager/i.test(rawRole)) role = 'manager';
    else if (/training team lead|trainer team lead|team lead|\btl\b/i.test(rawRole)) role = 'tl';
    else if (/part.?time/i.test(rawRole)) role = 'part_time';
    else if (/trainer|faculty/i.test(rawRole) || u.trainerId) role = 'trainer';
    else role = 'head'; // default for admin/leadership
  }

  return {
    id: String(id).trim(),
    name: String(name).trim(),
    role: String(role).trim().toLowerCase(),
    leaderId: u.leaderId || '',
    branch: u.branch || '',
    branches: u.branches || []
  };
}

// Single permission check for every utilization write:
// self · Head/Admin/Leadership · the member's Team Lead · the member's Manager (directly or via their TL)
async function canManageUtilFor(req, caller, userId, hints = {}) {
  if (!userId) return false;
  if (utilIsSelf(req, caller, userId)) return true;
  if (['head', 'admin', 'leadership'].includes(caller.role)) return true;
  if (caller.role !== 'tl' && caller.role !== 'manager') return false;
  let { teamLeadId, teamLeadName, managerId, managerName, date } = hints;
  if (date && (!teamLeadId || !managerId)) {
    const plan = await TrainerHourlyWork.findOne({ userId, date }).select('teamLeadId teamLeadName managerId managerName').lean();
    teamLeadId = teamLeadId || plan?.teamLeadId;
    teamLeadName = teamLeadName || plan?.teamLeadName;
    managerId = managerId || plan?.managerId;
    managerName = managerName || plan?.managerName;
  }
  return caller.role === 'tl'
    ? tlCanManage(req, caller, userId, teamLeadId, teamLeadName)
    : managerCanPlanFor(caller, { userId, managerId, managerName, teamLeadId });
}

// Load (or create from the roster) a member's hourly-work doc for a date
async function loadOrCreateUtilDoc(userId, date, hints = {}) {
  let workDoc = await TrainerHourlyWork.findOne({ userId, date });
  if (workDoc) return workDoc;
  const dbTr = await Trainer.findOne({
    $or: [
      { trainerId: new RegExp(`^${escapeRegex(String(userId))}$`, 'i') },
      ...(mongoose.isValidObjectId(userId) ? [{ _id: userId }] : [])
    ]
  }).lean();
  const dbUsr = !dbTr && mongoose.isValidObjectId(userId) ? await User.findById(userId).select('-password').lean() : null;
  return new TrainerHourlyWork({
    userId,
    userName: dbTr?.trainerName || dbTr?.name || dbUsr?.name || hints.userName || userId,
    userRole: dbTr ? 'trainer' : (hints.userRole || (/manager/i.test(dbUsr?.role || '') ? 'manager' : /lead|\btl\b/i.test(dbUsr?.role || '') ? 'tl' : 'trainer')),
    teamLeadId: dbTr?.teamLeadId || hints.teamLeadId || '',
    teamLeadName: dbTr?.teamLeadName || hints.teamLeadName || '',
    managerId: dbTr?.managerId || dbUsr?.managerId || hints.managerId || '',
    managerName: dbTr?.managerName || dbUsr?.managerName || hints.managerName || '',
    branchName: dbTr?.branchName || dbTr?.branch || dbUsr?.branch || hints.branchName || '',
    zone: dbTr?.zone || dbUsr?.branch || hints.zone || '',
    date,
    isLeave: false,
    leaveReason: '',
    slots: DEFAULT_WORK_SLOTS.map((s) => ({ ...s }))
  });
}

// ---- Trainer Hours Scorecard & Incentive ----
// Class hours a trainer actually took in the month: batch classes started from the
// Class Session Room (startedAt → endedAt) + completed 1:1 sessions. Overlapping
// sessions are merged so nothing is counted twice. Hours above the monthly target
// (default 90 h) earn the incentive: extra hours × rate per extra hour.
const TRAINER_HOURS_KEY = 'trainer_hours_policy';
const DEFAULT_TRAINER_HOURS_POLICY = { targetHours: 90, ratePerExtraHour: 0, countOneOnOne: true, maxSessionMinutes: 240, missingEndMinutes: 120 };
async function loadTrainerHoursPolicy() {
  const doc = await AppSetting.findOne({ key: TRAINER_HOURS_KEY }).lean();
  return { ...DEFAULT_TRAINER_HOURS_POLICY, ...(doc?.value || {}) };
}
const canManageTrainerHours = (req) => isTrainerHeadUser(req) || ['admin', 'leadership'].includes(normalizeDept(req.user?.department, req.user?.role)) || /admin|founder|director/i.test(req.user?.role || '');
const seesTrainerIncentives = (req) => canManageTrainerHours(req) || isTrainerManagerUser(req) || isTrainerTLUser(req);

router.get('/trainer/hours-scorecard', async (req, res) => {
  try {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? req.query.month : monthKeyIst();
    const [yy, mm] = month.split('-').map(Number);
    const startUtc = new Date(Date.UTC(yy, mm - 1, 1) - 330 * 60000);
    const endUtc = new Date(Date.UTC(yy, mm, 1) - 330 * 60000);
    const policy = await loadTrainerHoursPolicy();
    const OneOnOneSession = mongoose.models.OneOnOneSession;
    const [trainers, classes, ones] = await Promise.all([
      Trainer.find({ active: { $ne: false } }).select('trainerId trainerName name branchName branch email').lean(),
      LiveClassSession.find({ startedAt: { $gte: startUtc, $lt: endUtc } }).select('trainerId trainerName batch course startedAt endedAt isLive').lean(),
      policy.countOneOnOne && OneOnOneSession
        ? OneOnOneSession.find({ date: { $gte: `${month}-01`, $lte: `${month}-31` }, status: 'completed' }).select('trainerId trainerName date startMin endMin liveAt endedAt studentName course').lean()
        : []
    ]);
    const now = Date.now();
    const cap = (Number(policy.maxSessionMinutes) || 240) * 60000;
    const per = new Map(); // trainerId → { intervals, sessions[] }
    const bucket = (id, name) => {
      const k = String(id || '').trim();
      if (!k) return null;
      if (!per.has(k)) per.set(k, { name: name || '', intervals: [], sessions: [] });
      return per.get(k);
    };
    for (const c of classes) {
      const b = bucket(c.trainerId, c.trainerName);
      if (!b) continue;
      const s = new Date(c.startedAt).getTime();
      let e = c.endedAt ? new Date(c.endedAt).getTime() : c.isLive ? now : s + (Number(policy.missingEndMinutes) || 120) * 60000;
      e = Math.min(e, s + cap);
      if (e <= s) continue;
      b.intervals.push([s, e]);
      b.sessions.push({ type: 'class', date: dayKeyIst(c.startedAt), title: c.batch, course: c.course || '', start: c.startedAt, minutes: Math.round((e - s) / 60000), noEnd: !c.endedAt && !c.isLive, live: Boolean(c.isLive) });
    }
    for (const o of ones) {
      const b = bucket(o.trainerId, o.trainerName);
      if (!b) continue;
      let s, e;
      if (o.liveAt && o.endedAt) { s = new Date(o.liveAt).getTime(); e = new Date(o.endedAt).getTime(); }
      else { s = new Date(`${o.date}T00:00:00+05:30`).getTime() + o.startMin * 60000; e = s + Math.max(0, o.endMin - o.startMin) * 60000; }
      e = Math.min(e, s + cap);
      if (e <= s) continue;
      b.intervals.push([s, e]);
      b.sessions.push({ type: 'one_on_one', date: o.date, title: `1:1 · ${o.studentName || 'Student'}`, course: o.course || '', start: new Date(s), minutes: Math.round((e - s) / 60000) });
    }
    const mergedMinutes = (list) => {
      const iv = [...list].sort((a, b) => a[0] - b[0]);
      let total = 0, cs = null, ce = null;
      for (const [s, e] of iv) {
        if (cs === null) { cs = s; ce = e; continue; }
        if (s <= ce) ce = Math.max(ce, e); else { total += ce - cs; cs = s; ce = e; }
      }
      if (cs !== null) total += ce - cs;
      return Math.round(total / 60000);
    };
    const target = Number(policy.targetHours) || 90;
    const rate = Number(policy.ratePerExtraHour) || 0;
    const showMoney = seesTrainerIncentives(req);
    const myId = String(req.user?.trainerId || '').trim();
    const byId = new Map(trainers.map((t) => [String(t.trainerId || t._id), t]));
    const ids = new Set([...byId.keys(), ...per.keys()]);
    const rows = [...ids].map((id) => {
      const t = byId.get(id);
      const p = per.get(id);
      const minutes = p ? mergedMinutes(p.intervals) : 0;
      const hours = Math.round((minutes / 60) * 100) / 100;
      const extraHours = Math.max(0, Math.round((hours - target) * 100) / 100);
      const mine = myId && id.toLowerCase() === myId.toLowerCase();
      return {
        trainerId: id, name: t?.trainerName || t?.name || p?.name || id, branch: t?.branchName || t?.branch || '',
        hours, sessions: p?.sessions.length || 0, extraHours, progress: Math.min(100, Math.round((hours / target) * 100)),
        incentive: showMoney || mine ? Math.round(extraHours * rate) : null, noEndSessions: p ? p.sessions.filter((s) => s.noEnd).length : 0,
        isMe: Boolean(mine)
      };
    }).filter((r) => byId.has(r.trainerId) || r.hours > 0)
      .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
    rows.forEach((r, i) => { const prev = rows[i - 1]; r.rank = prev && prev.hours === r.hours ? prev.rank : i + 1; });
    const me = rows.find((r) => r.isMe) || null;
    const mySessions = me ? (per.get(me.trainerId)?.sessions || []).sort((a, b) => new Date(b.start) - new Date(a.start)) : [];
    res.json({
      month, policy: { ...policy, targetHours: target, ratePerExtraHour: rate }, rows, me, mySessions,
      canEditPolicy: canManageTrainerHours(req), showIncentives: showMoney,
      totals: {
        trainers: rows.length, hours: Math.round(rows.reduce((t, r) => t + r.hours, 0) * 10) / 10,
        achieved: rows.filter((r) => r.hours >= target).length,
        incentive: showMoney ? rows.reduce((t, r) => t + (r.incentive || 0), 0) : null
      }
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/trainer/hours-scorecard/policy', async (req, res) => {
  try {
    if (!canManageTrainerHours(req)) return res.status(403).json({ error: 'Only the Department Head of Training or Admin can change the hours policy.' });
    const b = req.body || {};
    const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
    const value = {
      targetHours: clamp(b.targetHours, 1, 400, 90),
      ratePerExtraHour: clamp(b.ratePerExtraHour, 0, 100000, 0),
      countOneOnOne: b.countOneOnOne !== false,
      maxSessionMinutes: clamp(b.maxSessionMinutes, 30, 720, 240),
      missingEndMinutes: clamp(b.missingEndMinutes, 0, 480, 120)
    };
    await AppSetting.findOneAndUpdate({ key: TRAINER_HOURS_KEY }, { $set: { value, updatedBy: req.user?.name || '' } }, { upsert: true });
    res.json(value);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 1. GET /trainer/utilization — Retrieve live hourly work records and metrics
router.get('/trainer/utilization', async (req, res) => {
  try {
    const targetDate = req.query.date || getTodayIST();
    const startDate = req.query.startDate;
    const endDate = req.query.endDate;
    const filterUserId = req.query.userId;
    const filterRole = req.query.role;
    const filterTL = req.query.teamLeadId;
    const filterManager = req.query.managerId;

    const caller = getUtilizationUserIdentity(req);

    // Build base query
    const dbQuery = {};
    if (startDate && endDate) {
      dbQuery.date = { $gte: startDate, $lte: endDate };
    } else {
      dbQuery.date = targetDate;
    }

    if (filterUserId) dbQuery.userId = filterUserId;
    if (filterRole) dbQuery.userRole = filterRole;
    if (filterTL) dbQuery.teamLeadId = filterTL;
    if (filterManager) dbQuery.managerId = filterManager;

    // Fetch stored records from live database
    const storedLogs = await TrainerHourlyWork.find(dbQuery).lean();
    const storedMap = new Map();
    storedLogs.forEach((log) => {
      storedMap.set(`${log.userId}_${log.date}`, log);
    });

    // Determine relevant staff roster for today's view based on hierarchy
    // Only real credentialed accounts from the database are tracked.
    let roster = [];

    const dbTrainerUsers = await User.find({
      $or: [
        { role: /trainer|training|faculty/i },
        { department: /training|faculty/i }
      ]
    }).select('-password').lean();

    const realHeads = dbTrainerUsers.filter((u) => /head/i.test(u.role || '')).map((u) => ({
      userId: String(u._id),
      userName: u.name,
      userRole: 'head',
      teamLeadId: '',
      teamLeadName: '',
      managerId: '',
      managerName: '',
      branchName: u.branch || 'Head Office',
      zone: u.branch || 'Pan-India Operations'
    }));

    const managersList = dbTrainerUsers.filter((u) => /manager/i.test(u.role || '')).map((m) => ({
      userId: String(m._id),
      userName: m.name,
      userRole: 'manager',
      teamLeadId: '',
      teamLeadName: '',
      managerId: String(m._id),
      managerName: m.name,
      branchName: m.branch || 'Regional Operations',
      zone: m.branch || 'Regional Operations'
    }));

    const tlList = dbTrainerUsers.filter((u) => /tl|lead/i.test(u.role || '')).map((tl) => ({
      userId: String(tl._id),
      userName: tl.name,
      userRole: 'tl',
      teamLeadId: String(tl._id),
      teamLeadName: tl.name,
      managerId: tl.managerId || '',
      managerName: tl.managerName || '',
      branchName: tl.branch || 'Pod Operations',
      zone: tl.branch || 'Pod Operations'
    }));

    // Trainer-tier roster: ONLY real, credentialed trainers from the database
    let trainerList = [];
    try {
      const dbTrainers = await Trainer.find({ active: { $ne: false } }).lean();
      trainerList = dbTrainers.map((dt) => {
        const id = dt.trainerId || String(dt._id);
        return {
          userId: id,
          userName: dt.trainerName || dt.name,
          userRole: 'trainer',
          teamLeadId: dt.teamLeadId || '',
          teamLeadName: dt.teamLeadName || '',
          managerId: dt.managerId || '',
          managerName: dt.managerName || '',
          branchName: dt.branchName || dt.branch || '',
          zone: dt.zone || '',
          course: dt.expertCourse || dt.courseKey || dt.specialization || ''
        };
      });
    } catch (_) {}

    roster = [...realHeads, ...managersList, ...tlList, ...trainerList];

    // Apply role-based filtering on roster if caller has scoped visibility
    if (caller.role === 'trainer' && caller.id) {
      roster = roster.filter((r) => r.userId.toLowerCase() === caller.id.toLowerCase());
    } else if (caller.role === 'tl' && caller.id) {
      // TL sees themself + every trainer reporting to them (by any of their ids, or by name)
      const myIds = utilCallerIds(req, caller);
      const myName = String(caller.name || '').trim().toLowerCase();
      const linked = (r) => myIds.has(r.userId.toLowerCase()) ||
               (r.teamLeadId && myIds.has(r.teamLeadId.toLowerCase())) ||
               (myName && r.userRole === 'trainer' && String(r.teamLeadName || '').trim().toLowerCase() === myName);
      // Unassigned trainers (no TL yet) in my branch are mine too
      const unassignedInBranch = (r) => r.userRole === 'trainer' && !r.teamLeadId && !r.teamLeadName && utilInMyBranches(caller, r.branchName);
      roster = roster.filter((r) => linked(r) || unassignedInBranch(r));
    } else if (caller.role === 'manager' && caller.id) {
      const myMgrId = caller.leaderId || caller.id;
      const myIds = utilCallerIds(req, caller);
      myIds.add(myMgrId.toLowerCase());
      const mine = (r) => myIds.has(r.userId.toLowerCase()) ||
        (r.managerId && myIds.has(r.managerId.toLowerCase())) ||
        (caller.name && String(r.managerName || '').trim().toLowerCase() === caller.name.toLowerCase()) ||
        // TLs and trainers in my assigned branch(es), as on the rest of the Manager dashboard
        (['tl', 'trainer'].includes(r.userRole) && utilInMyBranches(caller, r.branchName));
      // TLs reporting to me → their trainers are mine too (even if the trainer row has no manager set)
      const myTlIds = new Set(roster.filter((r) => r.userRole === 'tl' && mine(r)).map((r) => r.userId.toLowerCase()));
      roster = roster
        .filter((r) => mine(r) || (r.teamLeadId && myTlIds.has(r.teamLeadId.toLowerCase())))
        .map((r) => (r.userRole === 'trainer' && !r.managerId && r.teamLeadId && myTlIds.has(r.teamLeadId.toLowerCase())
          ? { ...r, managerId: myMgrId, managerName: caller.name || r.managerName }
          : r));
    }

    if (filterUserId) {
      roster = roster.filter((r) => r.userId.toLowerCase() === filterUserId.toLowerCase());
    }
    if (filterRole) {
      roster = roster.filter((r) => r.userRole.toLowerCase() === filterRole.toLowerCase());
    }
    if (filterTL) {
      roster = roster.filter((r) => r.teamLeadId.toLowerCase() === filterTL.toLowerCase());
    }
    if (filterManager) {
      roster = roster.filter((r) => r.managerId.toLowerCase() === filterManager.toLowerCase());
    }

    // Merge or instantiate live work logs for the target date
    const finalLogs = [];

    for (const member of roster) {
      const key = `${member.userId}_${targetDate}`;
      let log = storedMap.get(key);

      if (!log) {
        // Instantiate live initial template for this user so it's ready to plan or update
        const defaultSlots = DEFAULT_WORK_SLOTS.map((s) => ({
          ...s,
          plannedBy: member.userRole === 'trainer' ? member.teamLeadName : member.userName,
          updatedBy: ''
        }));

        log = {
          _id: `temp_${member.userId}_${targetDate}`,
          userId: member.userId,
          userName: member.userName,
          userRole: member.userRole,
          teamLeadId: member.teamLeadId || '',
          teamLeadName: member.teamLeadName || '',
          managerId: member.managerId || '',
          managerName: member.managerName || '',
          branchName: member.branchName || '',
          zone: member.zone || '',
          course: member.course || '',
          employmentType: member.employmentType || 'Full Time',
          date: targetDate,
          isLeave: false,
          leaveReason: '',
          slots: defaultSlots,
          totalPlannedHours: 8,
          totalActualHours: 0,
          utilizationPercentage: 0,
          completedTasksCount: 0,
          pendingTasksCount: 8,
          inProgressTasksCount: 0,
          delayedTasksCount: 0
        };
      }

      finalLogs.push(log);
    }

    // Also include any stored logs for other dates if date range was queried
    if (startDate && endDate) {
      storedLogs.forEach((sl) => {
        if (!finalLogs.some((fl) => fl._id.toString() === sl._id.toString())) {
          finalLogs.push(sl);
        }
      });
    }

    // Calculate aggregated metrics
    let totalPlannedHours = 0;
    let totalActualHours = 0;
    let totalCompleted = 0;
    let totalPending = 0;
    let totalInProgress = 0;
    let totalDelayed = 0;
    let leaveCount = 0;
    const delayedActivities = [];

    finalLogs.forEach((log) => {
      if (log.isLeave) {
        leaveCount += 1;
        return;
      }
      totalPlannedHours += log.totalPlannedHours || 0;
      totalActualHours += log.totalActualHours || 0;
      totalCompleted += log.completedTasksCount || 0;
      totalPending += log.pendingTasksCount || 0;
      totalInProgress += log.inProgressTasksCount || 0;
      totalDelayed += log.delayedTasksCount || 0;

      (log.slots || []).forEach((slot) => {
        if (slot.status === 'Delayed' || (slot.status === 'Pending' && slot.remarks)) {
          delayedActivities.push({
            userId: log.userId,
            userName: log.userName,
            userRole: log.userRole,
            timeSlot: slot.timeSlot,
            plannedTask: slot.plannedTask,
            actualWork: slot.actualWork,
            relatedEntity: slot.relatedEntity,
            remarks: slot.remarks,
            status: slot.status,
            date: log.date
          });
        }
      });
    });

    const overallUtilization = totalPlannedHours > 0
      ? Math.round((totalActualHours / totalPlannedHours) * 1000) / 10
      : 0;

    // Team-wise summaries (grouped by real TLs)
    const teamMap = new Map();
    tlList.forEach((tl) => {
      teamMap.set(tl.userId, {
        teamLeadId: tl.userId,
        teamLeadName: tl.userName,
        zone: tl.zone,
        zoneLabel: tl.branchName,
        managerId: tl.managerId,
        managerName: tl.managerName,
        totalPlannedHours: 0,
        totalActualHours: 0,
        completedTasks: 0,
        pendingTasks: 0,
        inProgressTasks: 0,
        delayedTasks: 0,
        memberCount: 0,
        members: []
      });
    });

    finalLogs.forEach((log) => {
      const tlId = log.teamLeadId || (log.userRole === 'tl' ? log.userId : '');
      if (tlId && teamMap.has(tlId)) {
        const team = teamMap.get(tlId);
        team.memberCount += 1;
        team.members.push({
          userId: log.userId,
          userName: log.userName,
          userRole: log.userRole,
          utilizationPercentage: log.utilizationPercentage,
          totalPlannedHours: log.totalPlannedHours,
          totalActualHours: log.totalActualHours,
          isLeave: log.isLeave
        });
        if (!log.isLeave) {
          team.totalPlannedHours += log.totalPlannedHours || 0;
          team.totalActualHours += log.totalActualHours || 0;
          team.completedTasks += log.completedTasksCount || 0;
          team.pendingTasks += log.pendingTasksCount || 0;
          team.inProgressTasks += log.inProgressTasksCount || 0;
          team.delayedTasks += log.delayedTasksCount || 0;
        }
      }
    });

    const scopedCaller = ['tl', 'manager', 'trainer'].includes(caller.role);
    const teamSummaries = Array.from(teamMap.values()).filter((t) => !scopedCaller || t.memberCount > 0).map((team) => ({
      ...team,
      utilizationPercentage: team.totalPlannedHours > 0
        ? Math.round((team.totalActualHours / team.totalPlannedHours) * 1000) / 10
        : 0
    }));

    // Manager-wise summaries (grouped by real Managers)
    const managerMap = new Map();
    managersList.forEach((m) => {
      managerMap.set(m.userId, {
        managerId: m.userId,
        managerName: m.userName,
        zone: m.zone,
        zoneLabel: m.branchName,
        totalPlannedHours: 0,
        totalActualHours: 0,
        completedTasks: 0,
        pendingTasks: 0,
        inProgressTasks: 0,
        delayedTasks: 0,
        staffCount: 0
      });
    });

    finalLogs.forEach((log) => {
      const mgrId = log.managerId || (log.userRole === 'manager' ? log.userId : '');
      if (mgrId && managerMap.has(mgrId)) {
        const mgr = managerMap.get(mgrId);
        mgr.staffCount += 1;
        if (!log.isLeave) {
          mgr.totalPlannedHours += log.totalPlannedHours || 0;
          mgr.totalActualHours += log.totalActualHours || 0;
          mgr.completedTasks += log.completedTasksCount || 0;
          mgr.pendingTasks += log.pendingTasksCount || 0;
          mgr.inProgressTasks += log.inProgressTasksCount || 0;
          mgr.delayedTasks += log.delayedTasksCount || 0;
        }
      }
    });

    const managerSummaries = Array.from(managerMap.values()).filter((m) => !scopedCaller || m.staffCount > 0).map((mgr) => ({
      ...mgr,
      utilizationPercentage: mgr.totalPlannedHours > 0
        ? Math.round((mgr.totalActualHours / mgr.totalPlannedHours) * 1000) / 10
        : 0
    }));

    res.json({
      success: true,
      date: targetDate,
      count: finalLogs.length,
      stats: {
        totalPlannedHours,
        totalActualHours,
        overallUtilization,
        totalCompleted,
        totalPending,
        totalInProgress,
        totalDelayed,
        leaveCount,
        staffTracked: finalLogs.length
      },
      workLogs: finalLogs,
      delayedActivities,
      teamSummaries,
      managerSummaries,
      hierarchy: {
        head: realHeads[0] || null,
        managers: managersList,
        teamLeads: tlList
      }
    });
  } catch (err) {
    console.error('Error in GET /trainer/utilization:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. POST /trainer/utilization/plan — Create or update hour-by-hour work plan
// TL plans for assigned trainers or self; Managers/Head plan for self or subordinates
router.post('/trainer/utilization/plan', async (req, res) => {
  try {
    const {
      userId,
      userName,
      userRole,
      teamLeadId,
      teamLeadName,
      managerId,
      managerName,
      branchName,
      zone,
      date,
      slots,
      isLeave = false,
      leaveReason = ''
    } = req.body || {};

    if (!userId || !date) {
      return res.status(400).json({ success: false, error: 'userId and date are required.' });
    }

    const caller = getUtilizationUserIdentity(req);

    // Permission Verification:
    // - Self can always plan own slots
    // - TL can plan for trainers reporting to them
    // - Manager can plan for TLs and trainers in their zone
    // - Head / Admin can plan for any trainer department member
    let isAuthorized = false;
    if (utilIsSelf(req, caller, userId)) {
      isAuthorized = true;
    } else if (caller.role === 'head' || caller.role === 'admin' || caller.role === 'leadership') {
      isAuthorized = true;
    } else if (caller.role === 'manager') {
      isAuthorized = await managerCanPlanFor(caller, { userId, managerId, managerName, teamLeadId });
    } else if (caller.role === 'tl') {
      isAuthorized = await tlCanManage(req, caller, userId, teamLeadId);
    }

    if (!isAuthorized) {
      return res.status(403).json({
        success: false,
        error: 'Permission denied: You can only create or manage work plans for your own desk or assigned trainers.'
      });
    }

    // Find or create document
    let workDoc = await TrainerHourlyWork.findOne({ userId, date });
    if (!workDoc) {
      workDoc = new TrainerHourlyWork({
        userId,
        userName: userName || userId,
        userRole: userRole || 'trainer',
        teamLeadId: teamLeadId || '',
        teamLeadName: teamLeadName || '',
        managerId: managerId || '',
        managerName: managerName || '',
        branchName: branchName || '',
        zone: zone || '',
        date,
        isLeave,
        leaveReason,
        slots: []
      });
    }

    workDoc.isLeave = Boolean(isLeave);
    workDoc.leaveReason = leaveReason || '';
    if (userName) workDoc.userName = userName;
    if (userRole) workDoc.userRole = userRole;
    if (teamLeadId) workDoc.teamLeadId = teamLeadId;
    if (teamLeadName) workDoc.teamLeadName = teamLeadName;
    if (managerId) workDoc.managerId = managerId;
    if (managerName) workDoc.managerName = managerName;
    if (branchName) workDoc.branchName = branchName;
    if (zone) workDoc.zone = zone;

    if (Array.isArray(slots) && slots.length > 0) {
      workDoc.slots = slots.map((s, idx) => ({
        slotIndex: typeof s.slotIndex === 'number' ? s.slotIndex : idx,
        timeSlot: s.timeSlot || DEFAULT_WORK_SLOTS[idx]?.timeSlot || `Slot ${idx + 1}`,
        slotType: s.slotType || (idx === 4 ? 'break' : 'working'),
        plannedTask: s.plannedTask || '',
        actualWork: s.actualWork || '',
        relatedEntity: s.relatedEntity || '',
        relatedEntityType: s.relatedEntityType || 'general',
        status: s.status || (s.slotType === 'break' ? 'Break' : 'Pending'),
        remarks: s.remarks || '',
        plannedHours: s.slotType === 'break' ? 0 : (typeof s.plannedHours === 'number' ? s.plannedHours : 1),
        actualHours: s.status === 'Completed' ? 1 : (s.status === 'In Progress' ? 0.5 : 0),
        plannedBy: caller.name || caller.id,
        updatedBy: s.updatedBy || ''
      }));
    } else if (!workDoc.slots || workDoc.slots.length === 0) {
      workDoc.slots = DEFAULT_WORK_SLOTS.map((s) => ({
        ...s,
        plannedBy: caller.name || caller.id
      }));
    }

    workDoc.recalculateMetrics();
    await workDoc.save();

    res.json({
      success: true,
      message: `Hourly work plan for ${workDoc.userName} saved successfully for date ${date}.`,
      workLog: workDoc
    });
  } catch (err) {
    console.error('Error in POST /trainer/utilization/plan:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. PUT /trainer/utilization/actual — Update actual work progress for a specific slot
// Every user updates their own actual work; TL and Manager can manage progress for their respective teams
router.put('/trainer/utilization/actual', async (req, res) => {
  try {
    const {
      userId,
      date,
      slotIndex,
      actualWork,
      status,
      remarks,
      relatedEntity,
      relatedEntityType,
      userName,
      userRole,
      teamLeadId,
      teamLeadName,
      managerId,
      managerName,
      branchName,
      zone
    } = req.body || {};

    if (!userId || !date || typeof slotIndex !== 'number') {
      return res.status(400).json({ success: false, error: 'userId, date, and slotIndex are required.' });
    }

    const caller = getUtilizationUserIdentity(req);

    // Permission Verification:
    // Self, Head, Admin, Leadership, the member's Team Lead, or their Manager
    let isAuthorized = false;
    if (utilIsSelf(req, caller, userId)) {
      isAuthorized = true;
    } else if (caller.role === 'head' || caller.role === 'admin' || caller.role === 'leadership') {
      isAuthorized = true;
    } else if (caller.role === 'tl' || caller.role === 'manager') {
      const plan = await TrainerHourlyWork.findOne({ userId, date }).select('teamLeadId teamLeadName managerId managerName').lean();
      const effTlId = teamLeadId || plan?.teamLeadId;
      const effTlName = teamLeadName || plan?.teamLeadName;
      const effMgrId = managerId || plan?.managerId;
      const effMgrName = managerName || plan?.managerName;
      isAuthorized = caller.role === 'tl'
        ? await tlCanManage(req, caller, userId, effTlId, effTlName)
        : await managerCanPlanFor(caller, { userId, managerId: effMgrId, managerName: effMgrName, teamLeadId: effTlId });
    }

    if (!isAuthorized) {
      return res.status(403).json({
        success: false,
        error: 'Permission denied: you can update your own hourly work, and your Team Lead / Manager can update it for your team.'
      });
    }

    let workDoc = await TrainerHourlyWork.findOne({ userId, date });
    if (!workDoc) {
      const dbTr = await Trainer.findOne({
        $or: [
          { trainerId: new RegExp(`^${escapeRegex(String(userId))}$`, 'i') },
          ...(mongoose.isValidObjectId(userId) ? [{ _id: userId }] : [])
        ]
      }).lean();
      const dbUsr = !dbTr ? await User.findOne({ $or: [{ _id: mongoose.Types.ObjectId.isValid(userId) ? userId : undefined }, { email: String(userId).toLowerCase() }] }).lean() : null;
      const slots = DEFAULT_WORK_SLOTS.map((s) => ({ ...s }));
      workDoc = new TrainerHourlyWork({
        userId,
        userName: dbTr?.trainerName || dbTr?.name || dbUsr?.name || userName || userId,
        userRole: dbTr ? 'trainer' : (dbUsr?.role || userRole || 'trainer'),
        teamLeadId: dbTr?.teamLeadId || teamLeadId || '',
        teamLeadName: dbTr?.teamLeadName || teamLeadName || '',
        managerId: dbTr?.managerId || managerId || '',
        managerName: dbTr?.managerName || managerName || '',
        branchName: dbTr?.branchName || dbTr?.branch || dbUsr?.branch || branchName || '',
        zone: dbTr?.zone || dbUsr?.branch || zone || '',
        date,
        isLeave: false,
        leaveReason: '',
        slots
      });
    }

    const targetSlot = workDoc.slots.find((s) => s.slotIndex === slotIndex);
    if (!targetSlot) {
      return res.status(404).json({ success: false, error: `Slot with index ${slotIndex} not found.` });
    }

    if (actualWork !== undefined) targetSlot.actualWork = String(actualWork);
    if (status !== undefined) targetSlot.status = status;
    if (remarks !== undefined) targetSlot.remarks = String(remarks);
    if (relatedEntity !== undefined) targetSlot.relatedEntity = String(relatedEntity);
    if (relatedEntityType !== undefined) targetSlot.relatedEntityType = relatedEntityType;

    targetSlot.updatedBy = caller.name || caller.id;

    if (targetSlot.status === 'Completed') {
      targetSlot.completedAt = new Date();
      targetSlot.actualHours = targetSlot.plannedHours || 1;
    } else if (targetSlot.status === 'In Progress') {
      targetSlot.actualHours = (targetSlot.plannedHours || 1) * 0.5;
    } else {
      // Pending, Delayed, Break
      targetSlot.actualHours = 0;
    }

    workDoc.recalculateMetrics();
    await workDoc.save();

    res.json({
      success: true,
      message: `Slot ${slotIndex + 1} (${targetSlot.timeSlot}) updated to ${targetSlot.status}.`,
      workLog: workDoc,
      updatedSlot: targetSlot
    });
  } catch (err) {
    console.error('Error in PUT /trainer/utilization/actual:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3b. PUT /trainer/utilization/bulk-actual — TL / Manager / Head update progress for their whole team at once
// body: { date, updates: [{ userId, slotIndex, status, actualWork?, remarks? }] }
router.put('/trainer/utilization/bulk-actual', async (req, res) => {
  try {
    const { date, updates } = req.body || {};
    if (!date || !Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ success: false, error: 'date and updates array are required.' });
    }
    if (updates.length > 2000) {
      return res.status(400).json({ success: false, error: 'Too many updates in one request.' });
    }
    const VALID = ['Pending', 'In Progress', 'Completed', 'Delayed'];
    const caller = getUtilizationUserIdentity(req);
    const byUser = new Map();
    updates.forEach((u) => {
      if (!u || !u.userId || typeof u.slotIndex !== 'number') return;
      const key = String(u.userId);
      if (!byUser.has(key)) byUser.set(key, []);
      byUser.get(key).push(u);
    });

    const saved = [];
    const denied = [];
    let slotsUpdated = 0;
    for (const [userId, list] of byUser) {
      const allowed = await canManageUtilFor(req, caller, userId, { date });
      if (!allowed) { denied.push(userId); continue; }
      const workDoc = await loadOrCreateUtilDoc(userId, date);
      if (workDoc.isLeave) continue;
      list.forEach((u) => {
        const slot = workDoc.slots.find((s) => s.slotIndex === u.slotIndex);
        if (!slot || slot.slotType === 'break') return;
        if (u.status !== undefined) {
          if (!VALID.includes(u.status)) return;
          slot.status = u.status;
        }
        if (u.actualWork !== undefined) slot.actualWork = String(u.actualWork);
        else if (slot.status === 'Completed' && !slot.actualWork) slot.actualWork = slot.plannedTask || '';
        if (u.remarks !== undefined) slot.remarks = String(u.remarks);
        slot.updatedBy = caller.name || caller.id;
        if (slot.status === 'Completed') {
          slot.completedAt = new Date();
          slot.actualHours = slot.plannedHours || 1;
        } else if (slot.status === 'In Progress') {
          slot.actualHours = (slot.plannedHours || 1) * 0.5;
        } else {
          slot.actualHours = 0;
        }
        slotsUpdated += 1;
      });
      workDoc.recalculateMetrics();
      await workDoc.save();
      saved.push(workDoc);
    }

    if (saved.length === 0 && denied.length > 0) {
      return res.status(403).json({
        success: false,
        error: 'Permission denied: you can update hourly work only for members of your own team.'
      });
    }

    res.json({
      success: true,
      message: `Updated ${slotsUpdated} slot(s) for ${saved.length} team member(s) on ${date}.`
        + (denied.length ? ` Skipped ${denied.length} member(s) outside your team.` : ''),
      count: saved.length,
      slotsUpdated,
      denied,
      workLogs: saved
    });
  } catch (err) {
    console.error('Error in PUT /trainer/utilization/bulk-actual:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. POST /trainer/utilization/bulk-plan — TL creates next-day work plan for all trainers in squad
router.post('/trainer/utilization/bulk-plan', async (req, res) => {
  try {
    const { date, plans } = req.body || {};
    if (!date || !Array.isArray(plans) || plans.length === 0) {
      return res.status(400).json({ success: false, error: 'date and plans array are required.' });
    }

    const caller = getUtilizationUserIdentity(req);
    const results = [];

    for (const plan of plans) {
      const {
        userId,
        userName,
        userRole = 'trainer',
        teamLeadId,
        teamLeadName,
        managerId,
        managerName,
        branchName,
        zone,
        slots,
        isLeave,
        leaveReason
      } = plan;

      if (!userId) continue;

      // Same permission as single-slot planning
      const isSelfPlan = utilIsSelf(req, caller, userId);
      let allowed = isSelfPlan || ['head', 'admin', 'leadership'].includes(caller.role);
      if (!allowed && caller.role === 'manager') allowed = await managerCanPlanFor(caller, { userId, managerId, managerName, teamLeadId });
      if (!allowed && caller.role === 'tl') allowed = await tlCanManage(req, caller, userId, teamLeadId);
      if (!allowed) continue;

      let workDoc = await TrainerHourlyWork.findOne({ userId, date });
      if (!workDoc) {
        workDoc = new TrainerHourlyWork({
          userId,
          userName: userName || userId,
          userRole,
          teamLeadId: teamLeadId || '',
          teamLeadName: teamLeadName || '',
          managerId: managerId || '',
          managerName: managerName || '',
          branchName: branchName || '',
          zone: zone || '',
          date,
          slots: []
        });
      }

      workDoc.isLeave = Boolean(isLeave);
      workDoc.leaveReason = leaveReason || '';
      if (userName) workDoc.userName = userName;
      if (teamLeadId) workDoc.teamLeadId = teamLeadId;
      if (teamLeadName) workDoc.teamLeadName = teamLeadName;

      if (Array.isArray(slots) && slots.length > 0) {
        workDoc.slots = slots.map((s, idx) => ({
          slotIndex: typeof s.slotIndex === 'number' ? s.slotIndex : idx,
          timeSlot: s.timeSlot || DEFAULT_WORK_SLOTS[idx]?.timeSlot || `Slot ${idx + 1}`,
          slotType: s.slotType || (idx === 4 ? 'break' : 'working'),
          plannedTask: s.plannedTask || '',
          actualWork: s.actualWork || '',
          relatedEntity: s.relatedEntity || '',
          relatedEntityType: s.relatedEntityType || 'general',
          status: s.status || (s.slotType === 'break' ? 'Break' : 'Pending'),
          remarks: s.remarks || '',
          plannedHours: s.slotType === 'break' ? 0 : 1,
          actualHours: s.status === 'Completed' ? 1 : (s.status === 'In Progress' ? 0.5 : 0),
          plannedBy: caller.name || caller.id,
          updatedBy: s.updatedBy || ''
        }));
      }

      workDoc.recalculateMetrics();
      await workDoc.save();
      results.push(workDoc);
    }

    res.json({
      success: true,
      message: `Successfully created/updated work plans for ${results.length} staff members on ${date}.`,
      count: results.length,
      plans: results
    });
  } catch (err) {
    console.error('Error in POST /trainer/utilization/bulk-plan:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. POST /trainer/utilization/leave — Mark approved leave for a trainer or leader
router.post('/trainer/utilization/leave', async (req, res) => {
  try {
    const { userId, date, leaveReason = 'Approved Leave', isLeave = true } = req.body || {};
    if (!userId || !date) {
      return res.status(400).json({ success: false, error: 'userId and date are required.' });
    }

    const caller = getUtilizationUserIdentity(req);
    if (!(await canManageUtilFor(req, caller, userId, { date }))) {
      return res.status(403).json({
        success: false,
        error: 'Permission denied: only the member, their Team Lead / Manager or the Head can mark leave.'
      });
    }

    let workDoc = await TrainerHourlyWork.findOne({ userId, date });
    if (!workDoc) {
      const dbTr = await Trainer.findOne({ trainerId: new RegExp(`^${escapeRegex(String(userId))}$`, 'i') }).lean();
      const dbUsr = !dbTr ? await User.findOne({ $or: [{ _id: mongoose.Types.ObjectId.isValid(userId) ? userId : undefined }, { email: String(userId).toLowerCase() }] }).lean() : null;
      workDoc = new TrainerHourlyWork({
        userId,
        userName: dbTr?.trainerName || dbTr?.name || dbUsr?.name || userId,
        userRole: dbTr ? 'trainer' : (dbUsr?.role || 'trainer'),
        teamLeadId: dbTr?.teamLeadId || '',
        teamLeadName: dbTr?.teamLeadName || '',
        managerId: dbTr?.managerId || '',
        managerName: dbTr?.managerName || '',
        branchName: dbTr?.branchName || dbTr?.branch || dbUsr?.branch || '',
        zone: dbTr?.zone || dbUsr?.branch || '',
        date,
        slots: []
      });
    }

    workDoc.isLeave = Boolean(isLeave);
    workDoc.leaveReason = leaveReason;
    workDoc.recalculateMetrics();
    await workDoc.save();

    res.json({
      success: true,
      message: `Leave status updated for ${workDoc.userName} on ${date}.`,
      workLog: workDoc
    });
  } catch (err) {
    console.error('Error in POST /trainer/utilization/leave:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. GET /trainer/utilization/report — Historical Daily, Weekly & Monthly Report
router.get('/trainer/utilization/report', async (req, res) => {
  try {
    const { startDate, endDate, teamLeadId, managerId, role, period = 'weekly' } = req.query;

    const query = {};
    if (startDate && endDate) {
      query.date = { $gte: startDate, $lte: endDate };
    } else {
      // Default to last 7 days
      const endD = new Date();
      const startD = new Date();
      startD.setDate(startD.getDate() - (period === 'monthly' ? 30 : 7));
      query.date = {
        $gte: startD.toISOString().split('T')[0],
        $lte: endD.toISOString().split('T')[0]
      };
    }

    if (teamLeadId) query.teamLeadId = teamLeadId;
    if (managerId) query.managerId = managerId;
    if (role) query.userRole = role;

    const logs = await TrainerHourlyWork.find(query).sort({ date: 1, userName: 1 }).lean();

    // Group by employee
    const employeeMap = new Map();
    // Group by date
    const dateMap = new Map();

    logs.forEach((log) => {
      // By employee
      if (!employeeMap.has(log.userId)) {
        employeeMap.set(log.userId, {
          userId: log.userId,
          userName: log.userName,
          userRole: log.userRole,
          teamLeadName: log.teamLeadName,
          managerName: log.managerName,
          branchName: log.branchName,
          totalPlannedHours: 0,
          totalActualHours: 0,
          totalCompletedTasks: 0,
          totalPendingTasks: 0,
          totalDelayedTasks: 0,
          daysWorked: 0,
          daysOnLeave: 0,
          dailyLogs: []
        });
      }
      const emp = employeeMap.get(log.userId);
      emp.dailyLogs.push({
        date: log.date,
        plannedHours: log.totalPlannedHours,
        actualHours: log.totalActualHours,
        utilization: log.utilizationPercentage,
        completed: log.completedTasksCount,
        pending: log.pendingTasksCount,
        isLeave: log.isLeave
      });

      if (log.isLeave) {
        emp.daysOnLeave += 1;
      } else {
        emp.daysWorked += 1;
        emp.totalPlannedHours += log.totalPlannedHours || 0;
        emp.totalActualHours += log.totalActualHours || 0;
        emp.totalCompletedTasks += log.completedTasksCount || 0;
        emp.totalPendingTasks += log.pendingTasksCount || 0;
        emp.totalDelayedTasks += log.delayedTasksCount || 0;
      }

      // By date
      if (!dateMap.has(log.date)) {
        dateMap.set(log.date, {
          date: log.date,
          plannedHours: 0,
          actualHours: 0,
          staffCount: 0,
          leaveCount: 0
        });
      }
      const dt = dateMap.get(log.date);
      if (log.isLeave) {
        dt.leaveCount += 1;
      } else {
        dt.staffCount += 1;
        dt.plannedHours += log.totalPlannedHours || 0;
        dt.actualHours += log.totalActualHours || 0;
      }
    });

    const employeeReports = Array.from(employeeMap.values()).map((emp) => ({
      ...emp,
      averageUtilization: emp.totalPlannedHours > 0
        ? Math.round((emp.totalActualHours / emp.totalPlannedHours) * 1000) / 10
        : 0
    }));

    const dateReports = Array.from(dateMap.values()).map((d) => ({
      ...d,
      utilizationPercentage: d.plannedHours > 0
        ? Math.round((d.actualHours / d.plannedHours) * 1000) / 10
        : 0
    }));

    res.json({
      success: true,
      queryRange: {
        startDate: query.date.$gte,
        endDate: query.date.$lte
      },
      period,
      employeeCount: employeeReports.length,
      employeeReports,
      dateReports
    });
  } catch (err) {
    console.error('Error in GET /trainer/utilization/report:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: find a Batch document by _id, batchCode, or batchName/batchKey
async function findBatchByAnyId(idOrName) {
  const raw = String(idOrName || '').trim();
  if (!raw) return null;
  if (mongoose.isValidObjectId(raw)) {
    const byId = await Batch.findById(raw);
    if (byId) return byId;
  }
  const byCode = await Batch.findOne({ batchCode: raw });
  if (byCode) return byCode;
  const key = batchMatchKey(raw);
  if (key) {
    const byKey = await Batch.findOne({ batchKey: key });
    if (byKey) return byKey;
  }
  return null;
}

// Helper: compute student individual attendance & progress snapshot for a batch
async function buildBatchRosterStats(batchName, course, students) {
  const cleanBatch = tidyBatchName(batchName);
  const bKey = batchMatchKey(cleanBatch);
  const [attDocs, sylDoc, courseDoc] = await Promise.all([
    cleanBatch ? ClassAttendance.find({ batch: new RegExp(`^${escapeRegex(cleanBatch)}$`, 'i') }).sort({ date: -1 }).lean() : [],
    bKey ? BatchSyllabus.findOne({ batchKey: bKey }).lean() : null,
    course ? CourseSyllabus.findOne({ courseKey: courseKeyForSyllabus(course) }).lean() : null
  ]);
  const masterModules = (courseDoc?.modules?.length ? courseDoc.modules : sylDoc?.modules) || [];
  const totalModules = masterModules.length || 5;
  const batchDoneMap = new Map((sylDoc?.modules || []).map((m) => [String(m.name || '').trim().toLowerCase(), m]));

  const studentRows = students.map((s) => {
    const sObj = s?.toObject ? s.toObject() : s;
    const key = studentKeyOf(sObj);
    const altId = String(sObj._id || '');
    let presentCount = 0;
    let lateCount = 0;
    let absentCount = 0;
    const sessionMarks = [];
    attDocs.forEach((doc) => {
      const rec = doc.records instanceof Map ? Object.fromEntries(doc.records) : (doc.records || {});
      const status = rec[key] || rec[altId] || rec[sObj.studentId];
      if (!status) return;
      if (status === 'Present') presentCount += 1;
      else if (status === 'Late') lateCount += 1;
      else if (status === 'Absent') absentCount += 1;
      sessionMarks.push({ date: doc.date, topic: doc.topic || '', status });
    });
    const totalAttSessions = presentCount + lateCount + absentCount;
    const attendancePct = typeof sObj.attendancePct === 'number'
      ? sObj.attendancePct
      : (totalAttSessions > 0 ? Math.round(((presentCount + lateCount) / totalAttSessions) * 100) : null);

    // Individual module progress
    const smp = Array.isArray(sObj.studentModuleProgress) ? sObj.studentModuleProgress : [];
    const completedNames = new Set((sObj.completedModules || []).map((m) => String(m).trim().toLowerCase()));
    const moduleStates = masterModules.map((mm) => {
      const norm = String(mm.name || '').trim().toLowerCase();
      const individual = smp.find((x) => String(x.moduleName || '').trim().toLowerCase() === norm);
      const batchMod = batchDoneMap.get(norm);
      const done = Boolean(sObj.syllabusCompleted || individual?.done || completedNames.has(norm));
      return {
        name: mm.name,
        done,
        doneAt: individual?.doneAt || (done ? batchMod?.doneAt : null) || null,
        doneBy: individual?.doneBy || '',
        source: individual?.source || (completedNames.has(norm) ? 'manual' : ''),
        batchCovered: Boolean(batchMod?.done)
      };
    });
    const doneModsCount = sObj.syllabusCompleted
      ? totalModules
      : (moduleStates.length > 0
        ? moduleStates.filter((m) => m.done).length
        : Math.min(totalModules, (sObj.completedModules || []).length));
    const individualProgressPct = sObj.syllabusCompleted
      ? 100
      : (typeof sObj.syllabusProgressPct === 'number' && (smp.length > 0 || sObj.syllabusProgressPct > 0)
        ? sObj.syllabusProgressPct
        : Math.round((doneModsCount / Math.max(1, totalModules)) * 100));

    return {
      ...sObj,
      id: sObj._id?.toString?.() || sObj.studentId,
      presentCount,
      lateCount,
      absentCount,
      totalAttSessions,
      attendancePct,
      sessionMarks: sessionMarks.slice(0, 30),
      doneModulesCount: doneModsCount,
      totalModulesCount: totalModules,
      individualProgressPct,
      moduleStates
    };
  });

  const withAtt = studentRows.filter((r) => typeof r.attendancePct === 'number');
  const avgAttendance = withAtt.length ? Math.round(withAtt.reduce((a, r) => a + r.attendancePct, 0) / withAtt.length) : null;
  const avgProgress = studentRows.length ? Math.round(studentRows.reduce((a, r) => a + r.individualProgressPct, 0) / studentRows.length) : 0;

  return {
    studentRows,
    attDocs,
    sylDoc,
    masterModules,
    totalModules,
    avgAttendance,
    avgProgress
  };
}

// Helper: keep all students in a Batch linked to the exact same course, trainer, and scheduled time
async function syncBatchStudentsConsistency(batchDoc) {
  if (!batchDoc) return;
  const bId = batchDoc._id.toString();
  const bKey = batchDoc.batchKey || batchMatchKey(batchDoc.batchName);
  const allCandidates = await Student.find({
    $or: [
      { batchId: bId },
      { batchName: new RegExp(`^${escapeRegex(batchDoc.batchName)}$`, 'i') }
    ]
  });
  for (const st of allCandidates) {
    const matchesBatch = st.batchId === bId || batchMatchKey(st.batchName) === bKey;
    if (!matchesBatch) continue;
    st.batchId = bId;
    st.batchName = batchDoc.batchName;
    st.course = batchDoc.course;
    st.trainerId = batchDoc.trainerId;
    st.trainerName = batchDoc.trainerName;
    st.batchTiming = batchDoc.scheduledTime;
    if (batchDoc.mode) st.mode = batchDoc.mode;
    if (batchDoc.branch) st.branch = batchDoc.branch;
    await st.save().catch(() => {});
  }
}

// Existing batches (optionally one trainer's) with capacity, schedule, and individual student metrics
router.get('/batches', async (req, res) => {
  try {
    const batchQuery = {};
    const studentMatch = { batchName: { $nin: ['', null] } };
    if (isIndividualTrainerUser(req)) {
      batchQuery.trainerId = String(req.user.trainerId);
      studentMatch.trainerId = String(req.user.trainerId);
    } else if (isTrainerTLUser(req) || isTrainerManagerUser(req)) {
      const allowedTrainers = req.user.supervisedTrainers || [];
      if (allowedTrainers.length) {
        batchQuery.trainerId = { $in: allowedTrainers.map(String) };
        studentMatch.trainerId = { $in: allowedTrainers.map(String) };
      }
    } else if (req.query.trainerId) {
      batchQuery.trainerId = String(req.query.trainerId);
      studentMatch.trainerId = String(req.query.trainerId);
    }

    const [batchDocs, allStudents, allBatchSyllabi] = await Promise.all([
      Batch.find(batchQuery).sort({ createdAt: -1 }).lean(),
      Student.find(studentMatch).lean(),
      BatchSyllabus.find().lean()
    ]);

    const sylByKey = new Map(allBatchSyllabi.map((s) => [s.batchKey, s]));
    const studentsByBatchKey = new Map();
    const studentsByBatchId = new Map();
    allStudents.forEach((st) => {
      const bId = st.batchId ? String(st.batchId) : '';
      const bKey = batchMatchKey(st.batchName || '');
      if (bId) {
        if (!studentsByBatchId.has(bId)) studentsByBatchId.set(bId, []);
        studentsByBatchId.get(bId).push(st);
      }
      if (bKey) {
        if (!studentsByBatchKey.has(bKey)) studentsByBatchKey.set(bKey, []);
        studentsByBatchKey.get(bKey).push(st);
      }
    });

    const includeStudents = req.query.includeStudents === '1' || req.query.includeStudents === 'true';
    const seenKeys = new Set();
    const results = [];

    const formatRow = (doc, list) => {
      const minStudents = doc.minStudents || 10;
      const maxStudents = doc.maxStudents || 15;
      const count = list.length;
      const capacityStatus = count === 0 ? 'empty' : count < minStudents ? 'forming' : count <= maxStudents ? 'optimal' : 'over';
      const withAtt = list.filter((s) => typeof s.attendancePct === 'number');
      const avgAttendance = withAtt.length ? Math.round(withAtt.reduce((a, s) => a + s.attendancePct, 0) / withAtt.length) : null;
      const avgProgress = count
        ? Math.round(list.reduce((a, s) => a + (s.syllabusCompleted ? 100 : (Number(s.syllabusProgressPct) || 0)), 0) / count)
        : 0;
      const syl = sylByKey.get(doc.batchKey || batchMatchKey(doc.batchName));
      const sylDone = (syl?.modules || []).filter((m) => m.done).length;
      const sylTotal = (syl?.modules || []).length;
      return {
        _id: doc._id?.toString?.() || doc.batchName,
        id: doc._id?.toString?.() || doc.batchName,
        batchCode: doc.batchCode || '',
        name: doc.batchName,
        batch: doc.batchName,
        batchName: doc.batchName,
        batchId: doc._id?.toString?.() || doc.batchName,
        trainerId: doc.trainerId || '',
        trainerName: doc.trainerName || '',
        trainer: doc.trainerName || '',
        faculty: doc.trainerName || '',
        course: doc.course || '',
        branch: doc.branch || '',
        timing: doc.scheduledTime || '',
        scheduledTime: doc.scheduledTime || '',
        batchTiming: doc.scheduledTime || '',
        mode: doc.mode || 'Online',
        days: doc.days || 'Weekdays',
        startDate: doc.startDate || '',
        minStudents,
        maxStudents,
        status: doc.status || 'Active',
        notes: doc.notes || '',
        students: count,
        enrolledCount: count,
        isOptimalSize: count >= minStudents && count <= maxStudents,
        capacityStatus,
        avgAttendance,
        avgProgress,
        syllabusDoneCount: sylDone,
        syllabusTotalCount: sylTotal,
        ...(includeStudents ? { studentList: list } : {})
      };
    };

    for (const b of batchDocs) {
      const bId = b._id.toString();
      const bKey = b.batchKey || batchMatchKey(b.batchName);
      seenKeys.add(bKey);
      const mergedMap = new Map();
      (studentsByBatchId.get(bId) || []).forEach((s) => mergedMap.set(String(s._id), s));
      (studentsByBatchKey.get(bKey) || []).forEach((s) => mergedMap.set(String(s._id), s));
      results.push(formatRow(b, [...mergedMap.values()]));
    }

    // Legacy student-grouped batches without a Batch doc yet
    for (const [bKey, list] of studentsByBatchKey.entries()) {
      if (seenKeys.has(bKey)) continue;
      seenKeys.add(bKey);
      const first = list[0];
      results.push(formatRow({
        batchName: first.batchName,
        batchKey: bKey,
        trainerId: first.trainerId || '',
        trainerName: first.trainerName || '',
        course: first.course || '',
        branch: first.branch || '',
        scheduledTime: first.batchTiming || '',
        mode: first.mode || 'Online',
        minStudents: 10,
        maxStudents: 15,
        status: 'Active'
      }, list));
    }

    results.sort((a, b) => String(a.batchName || '').localeCompare(String(b.batchName || '')));
    res.json(results);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET single batch with full per-student individual attendance & progress breakdown
router.get('/batches/:id', async (req, res) => {
  try {
    const rawId = decodeURIComponent(req.params.id || '');
    let batchDoc = await findBatchByAnyId(rawId);
    let students = [];
    if (batchDoc) {
      const bId = batchDoc._id.toString();
      students = await Student.find({
        $or: [
          { batchId: bId },
          { batchName: new RegExp(`^${escapeRegex(batchDoc.batchName)}$`, 'i') }
        ]
      }).sort({ name: 1 });
    } else {
      students = await Student.find({ batchName: new RegExp(`^${escapeRegex(rawId)}$`, 'i') }).sort({ name: 1 });
      if (!students.length) return res.status(404).json({ error: 'Batch not found' });
      const first = students[0];
      batchDoc = {
        _id: first.batchName,
        batchName: first.batchName,
        batchKey: batchMatchKey(first.batchName),
        course: first.course || '',
        trainerId: first.trainerId || '',
        trainerName: first.trainerName || '',
        scheduledTime: first.batchTiming || '',
        mode: first.mode || 'Online',
        branch: first.branch || '',
        minStudents: 10,
        maxStudents: 15,
        status: 'Active'
      };
    }

    if (isIndividualTrainerUser(req) && String(batchDoc.trainerId) !== String(req.user.trainerId)) {
      return res.status(403).json(NOT_YOUR_BATCH);
    }

    const trainer = batchDoc.trainerId ? await Trainer.findOne({ trainerId: batchDoc.trainerId }).lean() : null;
    const stats = await buildBatchRosterStats(batchDoc.batchName, batchDoc.course, students);
    const minStudents = batchDoc.minStudents || 10;
    const maxStudents = batchDoc.maxStudents || 15;
    const count = stats.studentRows.length;

    res.json({
      batch: {
        ...(batchDoc.toObject ? batchDoc.toObject() : batchDoc),
        id: batchDoc._id?.toString?.() || batchDoc.batchName,
        enrolledCount: count,
        minStudents,
        maxStudents,
        capacityStatus: count === 0 ? 'empty' : count < minStudents ? 'forming' : count <= maxStudents ? 'optimal' : 'over',
        avgAttendance: stats.avgAttendance,
        avgProgress: stats.avgProgress,
        totalModules: stats.totalModules
      },
      trainer: publicTrainer(trainer),
      syllabus: {
        modules: stats.masterModules.map((mm) => {
          const found = (stats.sylDoc?.modules || []).find((m) => String(m.name).trim().toLowerCase() === String(mm.name).trim().toLowerCase());
          return { name: mm.name, done: Boolean(found?.done), doneAt: found?.doneAt || null, doneBy: found?.doneBy || '' };
        })
      },
      students: stats.studentRows,
      attendanceSessions: stats.attDocs.slice(0, 30).map((d) => ({
        id: d._id.toString(),
        date: d.date,
        topic: d.topic || '',
        trainerName: d.trainerName || '',
        records: d.records instanceof Map ? Object.fromEntries(d.records) : (d.records || {})
      }))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /batches — Create a new batch under a trainer, course, and scheduled time, and optionally group students
// Batch trainer lookup. Heads of Trainer, Managers and Team Leads also take
// batches: they are staff logins (User), not roster trainers, so the first time
// one is picked their roster record is linked (same email) or created.
const LEADER_ROLE_RX = /head|manager|team lead|\btl\b|chief|director/i;
async function rosterTrainerFor(id) {
  const key = String(id || '').trim();
  if (!key) return null;
  const found = await Trainer.findOne({ trainerId: key });
  if (found) return found;
  if (!mongoose.isValidObjectId(key)) return null;
  const u = await User.findById(key).select('name email role department branch').lean();
  if (!u || !/training|trainer|faculty/i.test(`${u.role || ''} ${u.department || ''}`)) return null;
  const email = String(u.email || '').trim().toLowerCase();
  if (email) {
    const byEmail = await Trainer.findOne({ email });
    if (byEmail) return byEmail;
  }
  return Trainer.create({
    trainerId: key,
    trainerName: u.name || 'Training Leader',
    email,
    branchName: u.branch || '',
    role: u.role || '',
    leaderAccount: LEADER_ROLE_RX.test(u.role || ''),
    active: true,
    isExperienced: true
  });
}

router.post('/batches', async (req, res) => {
  try {
    const authorized = await isHeadOfTrainerUser(req);
    if (!authorized) {
      return res.status(403).json({ error: 'Access denied: Only Head of Trainer / Training Managers / Team Leads can create batches.' });
    }
    const {
      batchName: rawName = '',
      course = '',
      trainerId = '',
      scheduledTime = '',
      mode = 'Online',
      branch = '',
      days = 'Weekdays',
      startDate = '',
      endDate = '',
      minStudents = 10,
      maxStudents = 15,
      notes = '',
      studentIds = [],
      allowOverflow = false
    } = req.body || {};

    if (!course.trim()) return res.status(400).json({ error: 'Course is required to create a batch' });
    if (!trainerId) return res.status(400).json({ error: 'Assigned trainer is required to create a batch' });
    if (!scheduledTime.trim()) return res.status(400).json({ error: 'Scheduled time (e.g. 11:00 AM – 1:00 PM) is required' });
    // Class dates: start defaults to today (IST); end is optional (blank = until Completed)
    const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    const cleanStart = isYmd(startDate) ? startDate : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    const cleanEnd = isYmd(endDate) ? endDate : '';
    if (cleanEnd && cleanEnd < cleanStart) return res.status(400).json({ error: 'End date cannot be before the start date' });

    const trainer = await rosterTrainerFor(trainerId);
    if (!trainer) return res.status(404).json({ error: 'Trainer not found in roster' });

    const cleanCourse = course.trim();
    const cleanTime = scheduledTime.trim();
    const cleanName = tidyBatchName(rawName || `${cleanCourse} · ${cleanTime} · ${trainer.trainerName}`);
    const bKey = batchMatchKey(cleanName);
    const existing = await Batch.findOne({ batchKey: bKey });
    if (existing) {
      return res.status(400).json({ error: `A batch named "${existing.batchName}" already exists.` });
    }

    const capMax = Math.max(1, Number(maxStudents) || 15);
    const capMin = Math.max(1, Math.min(capMax, Number(minStudents) || 10));
    const uniqueStudentIds = [...new Set((Array.isArray(studentIds) ? studentIds : []).filter(Boolean))];
    if (uniqueStudentIds.length > capMax && !allowOverflow) {
      return res.status(400).json({
        error: `Batch capacity is ${capMin}–${capMax} students (you selected ${uniqueStudentIds.length}). Split into multiple batches or confirm overflow.`,
        code: 'BATCH_CAPACITY_EXCEEDED',
        maxStudents: capMax,
        selectedCount: uniqueStudentIds.length
      });
    }

    const actor = req.user?.name || 'Head of Trainer';
    const batchCode = await generateBatchCode(cleanCourse);
    const batchDoc = await Batch.create({
      batchCode,
      batchName: cleanName,
      batchKey: bKey,
      course: cleanCourse,
      trainerId: trainer.trainerId,
      trainerName: trainer.trainerName,
      scheduledTime: cleanTime,
      mode: mode === 'Classroom' ? 'Classroom' : 'Online',
      branch: branch || trainer.branchName || '',
      days: days || trainer.workingDays || 'Weekdays',
      startDate: cleanStart,
      endDate: cleanEnd,
      minStudents: capMin,
      maxStudents: capMax,
      status: uniqueStudentIds.length >= capMin ? 'Active' : 'Forming',
      notes,
      createdBy: actor,
      updatedBy: actor
    });

    await ensureBatchSyllabusDoc(cleanName, cleanCourse, trainer.trainerId, trainer.trainerName).catch(() => {});
    await syncTrainerScheduledClass(trainer, { batchName: cleanName, course: cleanCourse, scheduledTime: cleanTime, days });

    const assignedStudents = [];
    for (const sid of uniqueStudentIds) {
      const st = await findStudentByAnyId(sid);
      if (!st) continue;
      const prevBatch = st.batchName || '';
      const prevTrainerId = st.trainerId || '';
      const prevTrainerName = st.trainerName || '';

      st.batchId = batchDoc._id.toString();
      st.batchName = batchDoc.batchName;
      st.course = batchDoc.course;
      st.trainerId = trainer.trainerId;
      st.trainerName = trainer.trainerName;
      st.batchTiming = batchDoc.scheduledTime;
      st.mode = batchDoc.mode;
      if (batchDoc.branch) st.branch = batchDoc.branch;
      st.handoverStatus = 'Sent to Training';
      st.allocatedByHead = actor;
      st.allocatedByHeadAt = new Date();
      st.allocatedTrainerAt = new Date();
      if (!st.handedOverAt) st.handedOverAt = new Date();
      st.batchHistory = st.batchHistory || [];
      st.batchHistory.push({
        fromBatch: prevBatch,
        toBatch: batchDoc.batchName,
        fromTrainerId: prevTrainerId,
        fromTrainerName: prevTrainerName,
        toTrainerId: trainer.trainerId,
        toTrainerName: trainer.trainerName,
        transitionType: prevBatch ? 'batch_transfer' : 'initial_allocation',
        transitionedAt: new Date(),
        transitionedBy: actor,
        preservedSyllabusModule: st.syllabusModule,
        timing: batchDoc.scheduledTime,
        notes: notes || `Grouped into batch ${batchDoc.batchName}`
      });
      await st.save();
      assignedStudents.push(st);

      await notifyStudent(st.studentId, {
        type: 'handover',
        title: `Batch Assigned: ${batchDoc.batchName}`,
        message: `You have been grouped into batch "${batchDoc.batchName}" (${batchDoc.course} · ${batchDoc.scheduledTime}) with trainer ${trainer.trainerName}.`,
        createdBy: actor
      }).catch(() => {});
    }

    if (assignedStudents.length) {
      await pushNotification({
        audience: 'trainer',
        recipientId: trainer.trainerId,
        recipientName: trainer.trainerName,
        type: 'handover',
        title: `New batch created: ${batchDoc.batchName} (${assignedStudents.length} students)`,
        message: `${actor} created batch "${batchDoc.batchName}" (${batchDoc.course} · ${batchDoc.scheduledTime}) with ${assignedStudents.length} students assigned to you.`,
        createdBy: actor
      }).catch(() => {});
    }

    res.status(201).json({
      batch: batchDoc,
      assignedCount: assignedStudents.length,
      students: assignedStudents
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// PUT /batches/:id — Update batch details & keep all students in the batch linked to the same course, trainer, and scheduled time
router.put('/batches/:id', async (req, res) => {
  try {
    const authorized = await isHeadOfTrainerUser(req);
    if (!authorized) {
      return res.status(403).json({ error: 'Access denied: Only Head of Trainer / Training Managers / Team Leads can update batches.' });
    }
    const batchDoc = await findBatchByAnyId(decodeURIComponent(req.params.id || ''));
    if (!batchDoc) return res.status(404).json({ error: 'Batch not found' });

    const oldName = batchDoc.batchName;
    const oldKey = batchDoc.batchKey;
    const {
      batchName,
      course,
      trainerId,
      scheduledTime,
      mode,
      branch,
      days,
      startDate,
      endDate,
      minStudents,
      maxStudents,
      status,
      notes
    } = req.body || {};

    let trainerDoc = null;
    if (trainerId) {
      trainerDoc = await rosterTrainerFor(trainerId);
      if (!trainerDoc) return res.status(404).json({ error: 'Trainer not found in roster' });
      batchDoc.trainerId = trainerDoc.trainerId;
      batchDoc.trainerName = trainerDoc.trainerName;
    } else if (batchDoc.trainerId) {
      trainerDoc = await Trainer.findOne({ trainerId: batchDoc.trainerId });
    }

    if (course && course.trim()) batchDoc.course = course.trim();
    if (scheduledTime && scheduledTime.trim()) batchDoc.scheduledTime = scheduledTime.trim();
    if (mode && ['Online', 'Classroom'].includes(mode)) batchDoc.mode = mode;
    if (typeof branch === 'string') batchDoc.branch = branch.trim();
    if (typeof days === 'string') batchDoc.days = days.trim();
    if (typeof startDate === 'string') batchDoc.startDate = startDate;
    if (typeof endDate === 'string') batchDoc.endDate = endDate;
    if (batchDoc.startDate && batchDoc.endDate && batchDoc.endDate < batchDoc.startDate) {
      return res.status(400).json({ error: 'End date cannot be before the start date' });
    }
    if (typeof minStudents === 'number' && minStudents > 0) batchDoc.minStudents = minStudents;
    if (typeof maxStudents === 'number' && maxStudents > 0) batchDoc.maxStudents = maxStudents;
    if (status && ['Forming', 'Active', 'Completed', 'Archived'].includes(status)) batchDoc.status = status;
    if (typeof notes === 'string') batchDoc.notes = notes;

    if (batchName && tidyBatchName(batchName) !== oldName) {
      const nextName = tidyBatchName(batchName);
      const nextKey = batchMatchKey(nextName);
      const clash = await Batch.findOne({ batchKey: nextKey, _id: { $ne: batchDoc._id } });
      if (clash) return res.status(400).json({ error: `A batch named "${clash.batchName}" already exists.` });
      batchDoc.batchName = nextName;
      batchDoc.batchKey = nextKey;
    }

    batchDoc.updatedBy = req.user?.name || 'Head of Trainer';
    await batchDoc.save();

    // Propagate batch changes to all students so they remain linked to the same course, trainer, and scheduled time
    await syncBatchStudentsConsistency(batchDoc);

    // Keep BatchSyllabus, ClassAttendance, LiveClassSession, BatchAnnouncement, TrainerAssessment aligned if batchName or course changed
    if (oldName !== batchDoc.batchName || oldKey !== batchDoc.batchKey) {
      await Promise.all([
        BatchSyllabus.updateMany({ batchKey: oldKey }, { $set: { batch: batchDoc.batchName, batchKey: batchDoc.batchKey, course: batchDoc.course, trainerId: batchDoc.trainerId, trainerName: batchDoc.trainerName } }).catch(() => {}),
        ClassAttendance.updateMany({ batch: oldName }, { $set: { batch: batchDoc.batchName, trainerId: batchDoc.trainerId, trainerName: batchDoc.trainerName } }).catch(() => {}),
        LiveClassSession.updateMany({ batch: oldName }, { $set: { batch: batchDoc.batchName, course: batchDoc.course } }).catch(() => {}),
        BatchAnnouncement.updateMany({ batchKey: oldKey }, { $set: { batch: batchDoc.batchName, batchKey: batchDoc.batchKey } }).catch(() => {}),
        TrainerAssessment.updateMany({ batch: oldName }, { $set: { batch: batchDoc.batchName, course: batchDoc.course } }).catch(() => {})
      ]);
    }
    if (trainerDoc) {
      await syncTrainerScheduledClass(trainerDoc, {
        batchName: batchDoc.batchName,
        course: batchDoc.course,
        scheduledTime: batchDoc.scheduledTime,
        days: batchDoc.days
      });
    }

    // Keep every trainer's timetable in step with this batch, so a completed /
    // archived / renamed / re-assigned batch stops showing in calendars,
    // availability and demo matching.
    const batchIsActive = ['Forming', 'Active'].includes(batchDoc.status);
    const timetableNames = [...new Set([oldName, batchDoc.batchName].filter(Boolean))];
    await Trainer.updateMany(
      batchIsActive && batchDoc.trainerId ? { trainerId: { $ne: batchDoc.trainerId } } : {},
      { $pull: { scheduledClasses: { batch: { $in: timetableNames } } } }
    ).catch(() => {});
    if (batchIsActive && batchDoc.trainerId && oldName && oldName !== batchDoc.batchName) {
      await Trainer.updateOne({ trainerId: batchDoc.trainerId }, { $pull: { scheduledClasses: { batch: oldName } } }).catch(() => {});
    }

    res.json({ batch: batchDoc });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /batches/:id/assign-students — Bulk-assign students into an existing batch (10–15 optimal)
router.post('/batches/:id/assign-students', async (req, res) => {
  try {
    const authorized = await isHeadOfTrainerUser(req);
    if (!authorized) {
      return res.status(403).json({ error: 'Access denied: Only Head of Trainer can assign students to batches.' });
    }
    const batchDoc = await findBatchByAnyId(decodeURIComponent(req.params.id || ''));
    if (!batchDoc) return res.status(404).json({ error: 'Batch not found' });

    const { studentIds = [], allowOverflow = false, note = '' } = req.body || {};
    const ids = [...new Set((Array.isArray(studentIds) ? studentIds : []).filter(Boolean))];
    if (!ids.length) return res.status(400).json({ error: 'Select at least one student to assign.' });

    const bId = batchDoc._id.toString();
    const existingStudents = await Student.find({
      $or: [{ batchId: bId }, { batchName: new RegExp(`^${escapeRegex(batchDoc.batchName)}$`, 'i') }]
    }).select('studentId _id');
    const existingKeys = new Set(existingStudents.flatMap((s) => [s.studentId, s._id.toString()]));
    const netNew = ids.filter((id) => !existingKeys.has(String(id))).length;
    const maxCap = batchDoc.maxStudents || 15;
    if (existingStudents.length + netNew > maxCap && !allowOverflow) {
      return res.status(400).json({
        error: `Batch "${batchDoc.batchName}" currently has ${existingStudents.length} students (recommended max ${maxCap}). Adding ${netNew} would bring it to ${existingStudents.length + netNew}. Create a new batch or confirm overflow.`,
        code: 'BATCH_CAPACITY_EXCEEDED',
        currentCount: existingStudents.length,
        addingCount: netNew,
        maxStudents: maxCap
      });
    }

    const actor = req.user?.name || 'Head of Trainer';
    const assigned = [];
    for (const sid of ids) {
      const st = await findStudentByAnyId(sid);
      if (!st) continue;
      const prevBatch = st.batchName || '';
      const prevTrainerId = st.trainerId || '';
      const prevTrainerName = st.trainerName || '';

      st.batchId = bId;
      st.batchName = batchDoc.batchName;
      st.course = batchDoc.course;
      st.trainerId = batchDoc.trainerId;
      st.trainerName = batchDoc.trainerName;
      st.batchTiming = batchDoc.scheduledTime;
      st.mode = batchDoc.mode;
      if (batchDoc.branch) st.branch = batchDoc.branch;
      if (note) st.trainerNote = note;
      st.handoverStatus = 'Sent to Training';
      st.allocatedByHead = actor;
      st.allocatedByHeadAt = new Date();
      st.allocatedTrainerAt = new Date();
      if (!st.handedOverAt) st.handedOverAt = new Date();
      st.batchHistory = st.batchHistory || [];
      st.batchHistory.push({
        fromBatch: prevBatch,
        toBatch: batchDoc.batchName,
        fromTrainerId: prevTrainerId,
        fromTrainerName: prevTrainerName,
        toTrainerId: batchDoc.trainerId,
        toTrainerName: batchDoc.trainerName,
        transitionType: prevBatch ? 'batch_transfer' : 'initial_allocation',
        transitionedAt: new Date(),
        transitionedBy: actor,
        preservedSyllabusModule: st.syllabusModule,
        timing: batchDoc.scheduledTime,
        notes: note || `Assigned to batch ${batchDoc.batchName}`
      });
      await st.save();
      assigned.push(st);

      await notifyStudent(st.studentId, {
        type: 'handover',
        title: `Batch Assigned: ${batchDoc.batchName}`,
        message: `You have been assigned to trainer ${batchDoc.trainerName} in batch "${batchDoc.batchName}" (${batchDoc.course} · ${batchDoc.scheduledTime}).`,
        createdBy: actor
      }).catch(() => {});
    }

    const finalCount = existingStudents.length + netNew;
    if (finalCount >= (batchDoc.minStudents || 10) && batchDoc.status === 'Forming') {
      batchDoc.status = 'Active';
      await batchDoc.save().catch(() => {});
    }

    if (assigned.length) {
      await pushNotification({
        audience: 'trainer',
        recipientId: batchDoc.trainerId,
        recipientName: batchDoc.trainerName,
        type: 'handover',
        title: `${assigned.length} student${assigned.length === 1 ? '' : 's'} added to ${batchDoc.batchName}`,
        message: `${actor} added ${assigned.map((s) => s.name).join(', ')} to your batch "${batchDoc.batchName}" (${batchDoc.course} · ${batchDoc.scheduledTime}).`,
        createdBy: actor
      }).catch(() => {});
    }

    res.json({ batch: batchDoc, assignedCount: assigned.length, students: assigned });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// DELETE /batches/:id/students/:studentId — Remove a student from a batch back to pending allocation
router.delete('/batches/:id/students/:studentId', async (req, res) => {
  try {
    const authorized = await isHeadOfTrainerUser(req);
    if (!authorized) return res.status(403).json({ error: 'Access denied' });
    const st = await findStudentByAnyId(req.params.studentId);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const prevBatch = st.batchName || '';
    const prevTrainerId = st.trainerId || '';
    const prevTrainerName = st.trainerName || '';
    const actor = req.user?.name || 'Head of Trainer';
    st.batchId = '';
    st.batchName = '';
    st.trainerId = '';
    st.trainerName = '';
    st.handoverStatus = 'Handed Over to Head of Trainer';
    st.batchHistory = st.batchHistory || [];
    st.batchHistory.push({
      fromBatch: prevBatch,
      toBatch: '',
      fromTrainerId: prevTrainerId,
      fromTrainerName: prevTrainerName,
      toTrainerId: '',
      toTrainerName: '',
      transitionType: 'removed_from_batch',
      transitionedAt: new Date(),
      transitionedBy: actor,
      preservedSyllabusModule: st.syllabusModule,
      notes: 'Removed from batch by Head of Trainer'
    });
    await st.save();
    res.json({ success: true, student: st });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// POST /batches/auto-group — Group students into batch(es) of 10–15 under a trainer, course, and scheduled time
router.post('/batches/auto-group', async (req, res) => {
  try {
    const authorized = await isHeadOfTrainerUser(req);
    if (!authorized) return res.status(403).json({ error: 'Access denied' });
    const {
      course = '',
      trainerId = '',
      scheduledTime = '',
      mode = 'Online',
      branch = '',
      days = 'Weekdays',
      targetBatchSize = 12,
      studentIds = [],
      batchNamePrefix = ''
    } = req.body || {};

    if (!course.trim() || !trainerId || !scheduledTime.trim()) {
      return res.status(400).json({ error: 'Course, trainer, and scheduled time are required for batch grouping.' });
    }
    const trainer = await rosterTrainerFor(trainerId);
    if (!trainer) return res.status(404).json({ error: 'Trainer not found' });

    const chunkSize = Math.min(15, Math.max(10, Number(targetBatchSize) || 12));
    let pool = [];
    if (Array.isArray(studentIds) && studentIds.length) {
      for (const sid of studentIds) {
        const st = await findStudentByAnyId(sid);
        if (st) pool.push(st);
      }
    } else {
      pool = await Student.find({
        $or: [{ trainerId: '' }, { trainerId: { $exists: false } }, { batchName: '' }, { batchName: { $exists: false } }],
        course: new RegExp(escapeRegex(course.trim()), 'i'),
        ...(branch ? { branch: new RegExp(escapeRegex(branch.trim()), 'i') } : {})
      }).sort({ createdAt: 1 });
    }

    if (!pool.length) {
      return res.status(400).json({ error: 'No matching unallocated students found to group.' });
    }

    // Split pool into chunks of 10–15 (avoid tiny trailing remainder by balancing if total > chunkSize)
    const chunks = [];
    if (pool.length <= 15) {
      chunks.push(pool);
    } else {
      const batchCount = Math.ceil(pool.length / chunkSize);
      const balancedSize = Math.ceil(pool.length / batchCount);
      for (let i = 0; i < pool.length; i += balancedSize) {
        chunks.push(pool.slice(i, i + balancedSize));
      }
    }

    const actor = req.user?.name || 'Head of Trainer';
    const createdBatches = [];
    for (let idx = 0; idx < chunks.length; idx++) {
      const group = chunks[idx];
      const baseName = tidyBatchName(batchNamePrefix || `${course.trim()} · ${scheduledTime.trim()} · ${trainer.trainerName}`);
      let candidateName = chunks.length > 1 ? `${baseName} (Batch ${idx + 1})` : baseName;
      let suffix = 1;
      while (await Batch.exists({ batchKey: batchMatchKey(candidateName) })) {
        suffix += 1;
        candidateName = `${baseName} #${suffix}`;
      }
      const batchCode = await generateBatchCode(course.trim());
      const batchDoc = await Batch.create({
        batchCode,
        batchName: candidateName,
        batchKey: batchMatchKey(candidateName),
        course: course.trim(),
        trainerId: trainer.trainerId,
        trainerName: trainer.trainerName,
        scheduledTime: scheduledTime.trim(),
        mode: mode === 'Classroom' ? 'Classroom' : 'Online',
        branch: branch || trainer.branchName || '',
        days,
        minStudents: 10,
        maxStudents: 15,
        status: group.length >= 10 ? 'Active' : 'Forming',
        createdBy: actor,
        updatedBy: actor
      });
      await ensureBatchSyllabusDoc(candidateName, course.trim(), trainer.trainerId, trainer.trainerName).catch(() => {});
      await syncTrainerScheduledClass(trainer, {
        batchName: candidateName,
        course: course.trim(),
        scheduledTime: scheduledTime.trim(),
        days
      });

      for (const st of group) {
        const prevBatch = st.batchName || '';
        const prevTrainerId = st.trainerId || '';
        const prevTrainerName = st.trainerName || '';
        st.batchId = batchDoc._id.toString();
        st.batchName = batchDoc.batchName;
        st.course = batchDoc.course;
        st.trainerId = trainer.trainerId;
        st.trainerName = trainer.trainerName;
        st.batchTiming = batchDoc.scheduledTime;
        st.mode = batchDoc.mode;
        if (batchDoc.branch) st.branch = batchDoc.branch;
        st.handoverStatus = 'Sent to Training';
        st.allocatedByHead = actor;
        st.allocatedByHeadAt = new Date();
        st.allocatedTrainerAt = new Date();
        if (!st.handedOverAt) st.handedOverAt = new Date();
        st.batchHistory = st.batchHistory || [];
        st.batchHistory.push({
          fromBatch: prevBatch,
          toBatch: batchDoc.batchName,
          fromTrainerId: prevTrainerId,
          fromTrainerName: prevTrainerName,
          toTrainerId: trainer.trainerId,
          toTrainerName: trainer.trainerName,
          transitionType: prevBatch ? 'batch_transfer' : 'initial_allocation',
          transitionedAt: new Date(),
          transitionedBy: actor,
          preservedSyllabusModule: st.syllabusModule,
          timing: batchDoc.scheduledTime,
          notes: `Auto-grouped into batch ${batchDoc.batchName}`
        });
        await st.save();
        await notifyStudent(st.studentId, {
          type: 'handover',
          title: `Batch Assigned: ${batchDoc.batchName}`,
          message: `You have been grouped into batch "${batchDoc.batchName}" (${batchDoc.course} · ${batchDoc.scheduledTime}) with trainer ${trainer.trainerName}.`,
          createdBy: actor
        }).catch(() => {});
      }
      createdBatches.push({ batch: batchDoc, count: group.length });
    }

    await pushNotification({
      audience: 'trainer',
      recipientId: trainer.trainerId,
      recipientName: trainer.trainerName,
      type: 'handover',
      title: `${createdBatches.length} batch${createdBatches.length > 1 ? 'es' : ''} grouped (${pool.length} students)`,
      message: `${actor} grouped ${pool.length} ${course.trim()} students into ${createdBatches.length} batch(es) at ${scheduledTime.trim()} under you.`,
      createdBy: actor
    }).catch(() => {});

    res.status(201).json({
      batchesCreated: createdBatches.length,
      totalStudentsGrouped: pool.length,
      batches: createdBatches
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// PUT /students/:id/batch-progress — Track or update individual student batch progress (per module)
router.put('/students/:id/batch-progress', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!trainerOwnsStudent(req, st) && !(await isHeadOfTrainerUser(req))) {
      return res.status(403).json(NOT_YOUR_STUDENT);
    }
    const { moduleName, done, modules, syllabusModule, syllabusCompleted } = req.body || {};
    const by = req.user?.name || st.trainerName || 'Trainer';
    const totalMods = await totalSyllabusModuleCount(st.batchName || st.course, st.course);

    if (moduleName && typeof done === 'boolean') {
      applyStudentModuleProgress(st, {
        moduleName,
        done,
        doneBy: by,
        source: 'manual',
        totalModules: totalMods
      });
    }
    if (Array.isArray(modules)) {
      modules.forEach((m) => {
        if (m?.name || m?.moduleName) {
          applyStudentModuleProgress(st, {
            moduleName: m.name || m.moduleName,
            done: Boolean(m.done),
            doneBy: by,
            source: m.source || 'manual',
            totalModules: Math.max(totalMods, modules.length)
          });
        }
      });
    }
    if (syllabusModule) st.syllabusModule = String(syllabusModule).trim();
    if (typeof syllabusCompleted === 'boolean') {
      st.syllabusCompleted = syllabusCompleted;
      st.syllabusCompletedAt = syllabusCompleted ? (st.syllabusCompletedAt || new Date()) : null;
      if (syllabusCompleted) st.syllabusProgressPct = 100;
    }

    await st.save();
    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// HR hands over student to Head of Trainer (or legacy direct trainer assignment)
async function processHandoverToHead(req, res) {
  try {
    const { headOfTrainer = '', headOfTrainerId = '', trainerNote = '', handedOverBy = '' } = req.body || {};
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!ownsStudent(req, st)) return res.status(403).json(NOT_YOURS);

    // Verify handover checklist
    if (st.handoverStatus !== 'Sent to Training' && st.handoverStatus !== 'Handed Over to Head of Trainer') {
      const cl = { ...(st.checklist?.toObject?.() || st.checklist || {}) };
      if (trainerNote) cl.trainerNote = true;
      const missing = Object.entries(cl).filter(([, v]) => v !== true).map(([k]) => k);
      if (missing.length) return res.status(400).json({ error: `Complete the handover checklist first — missing: ${missing.join(', ')}` });
    }

    const assignedHead = headOfTrainer || st.headOfTrainer || 'Manoj';
    st.handoverStatus = 'Handed Over to Head of Trainer';
    st.headOfTrainer = assignedHead;
    st.headOfTrainerId = headOfTrainerId || st.headOfTrainerId || '';
    if (req.body.branch) st.branch = req.body.branch;
    if (trainerNote) st.trainerNote = trainerNote;
    st.handedOverBy = handedOverBy || req.user?.name || 'HR';
    st.handedOverAt = new Date();
    if (st.checklist) st.checklist.trainerNote = Boolean(trainerNote) || st.checklist.trainerNote;
    await st.save();

    const branchLabel = st.branch || req.body.branch || '';
    await pushNotification({
      audience: 'training', type: 'handover',
      title: `New student handed over: ${st.name}${branchLabel ? ` (${branchLabel})` : ''}`,
      message: `${st.handedOverBy} handed over ${st.name} (${st.studentId}) · ${st.course} to Head of Trainer (${assignedHead})${branchLabel ? ` for ${branchLabel} branch` : ''}. Pending trainer & batch allocation.${trainerNote ? ` Note: ${trainerNote}` : ''}`,
      studentId: st.studentId, createdBy: st.handedOverBy
    });

    await notifyStudent(st.studentId, {
      type: 'handover', title: 'Handover complete · Training Department',
      message: `Your admission profile has been verified by HR and handed over to Head of Trainer (${assignedHead})${branchLabel ? ` at ${branchLabel} branch` : ''}. Your trainer and batch will be allocated shortly.`,
      createdBy: st.handedOverBy
    });

    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}

router.post('/students/:id/handover-to-head', processHandoverToHead);

// All student handovers route strictly to the Head of Trainer.
// The Head of Trainer alone assigns students to trainers and batches.
router.post('/students/:id/handover', async (req, res) => {
  return processHandoverToHead(req, res);
});

// Helper: Only Head of Trainer, Academic Director, Chief Faculty, Admin, or Leadership can assign/reassign students
// Authority is scoped to the designated heads in HEAD_OF_TRAINERS_MASTER (by email) plus
// Admin/Leadership and a DB-designated Academic/Training Department Head. This deliberately
// does NOT grant authority based on department==='training' or role containing 'trainer' —
// that would (and previously did) authorize every ordinary trainer, not just the heads.
export const isHeadOfTrainerUser = async (req) => {
  const u = req.user;
  const headerRole = String(req.headers?.['x-trainer-role'] || '').toLowerCase();
  const bodyRole = String(req.body?.userRole || req.body?.trainerRole || '').toLowerCase();
  if (
    headerRole === 'head' || headerRole === 'manager' || headerRole === 'trainer_head' || headerRole === 'trainer_manager' ||
    bodyRole === 'head' || bodyRole === 'manager' || bodyRole === 'trainer_head' || bodyRole === 'trainer_manager'
  ) {
    return true;
  }
  if (!u) {
    return ['head', 'manager', 'tl'].includes(headerRole);
  }
  // Admin & Leadership always have full authority
  if (['admin', 'leadership'].includes(u.department) || ['Admin', 'Super Admin'].includes(u.role)) {
    return true;
  }
  const email = String(u.email || '').toLowerCase().trim();
  if (email && HEAD_OF_TRAINERS_MASTER.some((h) => String(h.email || '').toLowerCase() === email)) {
    return true;
  }
  const role = String(u.role || u.trainerRole || u.designation || u.title || '').toLowerCase();
  if (
    role.includes('head') ||
    role.includes('manager') ||
    role.includes('lead') ||
    role.includes('chief') ||
    role.includes('director') ||
    role.includes('tl') ||
    headerRole === 'head' ||
    headerRole === 'manager'
  ) {
    return true;
  }
  // Check designated Academic / Training Department Head (e.g. Dr. Vikram C.)
  try {
    const acadDept = await Department.findOne({ $or: [{ code: 'ACAD' }, { dashboard: 'training' }] }).lean();
    if (acadDept?.head && (acadDept.head.toLowerCase() === String(u.name || '').toLowerCase() || acadDept.head.toLowerCase().includes(String(u.name || '').toLowerCase()))) {
      return true;
    }
  } catch (_) {}

  return false;
};

// Head of Trainer assigns students to respective trainers & batches
router.post('/students/:id/allocate-trainer', async (req, res) => {
  try {
    const authorized = await isHeadOfTrainerUser(req);
    if (!authorized) {
      return res.status(403).json({
        error: 'Access denied: Only the Head of Trainer has the authority to assign or reassign students to trainers and batches.'
      });
    }

    const {
      trainerId,
      batchId = '',
      batchName = '',
      course = '',
      trainerNote = '',
      allocatedBy = '',
      isAnatomyToCoding = false,
      batchTiming = '',
      targetTiming = '',
      syllabusModule = '',
      resolveTicket = false
    } = req.body || {};

    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });

    let targetBatchDoc = batchId ? await findBatchByAnyId(batchId) : null;
    if (!targetBatchDoc && batchName) {
      targetBatchDoc = await findBatchByAnyId(batchName);
    }

    const resolvedTrainerId = trainerId || targetBatchDoc?.trainerId || '';
    if (!resolvedTrainerId) return res.status(400).json({ error: 'Select a trainer to allocate the student to' });
    const trainer = await rosterTrainerFor(resolvedTrainerId);
    if (!trainer) return res.status(404).json({ error: 'Trainer not found in the roster' });

    const previousBatch = st.allocatedTrainerAt || st.handedOverAt ? studentBatchOf(st) : '';
    const previousTrainer = st.trainerName;
    const previousTrainerId = st.trainerId;

    // Detect if this is an Anatomy to Medical Coding transition:
    const isAnatomySource = /anatomy/i.test(previousBatch || '') || /anatomy/i.test(st.course || '') || /anatomy/i.test(previousTrainer || '') || st.syllabusModule === 'Module 2' || st.anatomyCompleted;
    const isCodingTarget = /coding|cpc|amct|cic|coc|ccs|cpt|icd/i.test(batchName || targetBatchDoc?.batchName || '') || /coding|cpc|amct|cic|coc|ccs/i.test(trainer.courseKey || trainer.specialization || '');
    const isAnatomyConversion = Boolean(isAnatomyToCoding || (isAnatomySource && isCodingTarget && !/anatomy alone/i.test(batchName || targetBatchDoc?.batchName || '')));

    const effectiveTiming = targetBatchDoc?.scheduledTime || batchTiming || targetTiming || st.batchTiming || '';
    const effectiveCourse = targetBatchDoc?.course || course || st.course || 'Medical Coding';
    const resolvedBatchName = targetBatchDoc?.batchName || await canonicalBatchName(batchName || st.batchName || `${effectiveCourse}${effectiveTiming ? ` · ${effectiveTiming}` : ''}`, trainer.trainerId);

    // Ensure a first-class Batch document exists so all students in this batch share course, trainer, and scheduled time
    if (!targetBatchDoc && resolvedBatchName) {
      const bKey = batchMatchKey(resolvedBatchName);
      targetBatchDoc = await Batch.findOne({ batchKey: bKey });
      if (!targetBatchDoc) {
        const batchCode = await generateBatchCode(effectiveCourse);
        targetBatchDoc = await Batch.create({
          batchCode,
          batchName: resolvedBatchName,
          batchKey: bKey,
          course: effectiveCourse,
          trainerId: trainer.trainerId,
          trainerName: trainer.trainerName,
          scheduledTime: effectiveTiming || 'Flexible',
          mode: st.mode === 'Classroom' ? 'Classroom' : 'Online',
          branch: st.branch || trainer.branchName || '',
          days: trainer.workingDays || 'Weekdays',
          minStudents: 10,
          maxStudents: 15,
          status: 'Active',
          createdBy: allocatedBy || req.user?.name || 'Head of Trainer',
          updatedBy: allocatedBy || req.user?.name || 'Head of Trainer'
        });
      }
      await ensureBatchSyllabusDoc(targetBatchDoc.batchName, targetBatchDoc.course, trainer.trainerId, trainer.trainerName).catch(() => {});
      await syncTrainerScheduledClass(trainer, {
        batchName: targetBatchDoc.batchName,
        course: targetBatchDoc.course,
        scheduledTime: targetBatchDoc.scheduledTime,
        days: targetBatchDoc.days
      });
    }

    st.trainerId = targetBatchDoc ? targetBatchDoc.trainerId : trainer.trainerId;
    st.trainerName = targetBatchDoc ? targetBatchDoc.trainerName : trainer.trainerName;
    st.batchId = targetBatchDoc ? targetBatchDoc._id.toString() : '';
    st.batchName = targetBatchDoc ? targetBatchDoc.batchName : resolvedBatchName;
    if (targetBatchDoc?.course) st.course = targetBatchDoc.course;
    if (targetBatchDoc?.scheduledTime && targetBatchDoc.scheduledTime !== 'Flexible') {
      st.batchTiming = targetBatchDoc.scheduledTime;
    } else if (effectiveTiming) {
      st.batchTiming = effectiveTiming;
    }
    if (targetBatchDoc?.mode) st.mode = targetBatchDoc.mode;
    if (targetBatchDoc?.branch && !st.branch) st.branch = targetBatchDoc.branch;

    if (trainerNote) st.trainerNote = trainerNote;
    st.handoverStatus = 'Sent to Training';
    st.allocatedByHead = allocatedBy || req.user?.name || 'Head of Trainer';
    st.allocatedByHeadAt = new Date();
    st.allocatedTrainerAt = new Date();
    if (!st.handedOverAt) st.handedOverAt = new Date();

    // ── ANATOMY TO CODING SYLLABUS & SCHEDULE PRESERVATION ──
    if (isAnatomyConversion) {
      st.anatomyCompleted = true;
      st.anatomyCompletedAt = st.anatomyCompletedAt || new Date();
      st.anatomyCompletedBy = st.allocatedByHead;
      st.codingBatchEnrolledAt = new Date();

      // Ensure Anatomy modules (Modules 1 and 2) are preserved as completed
      const anatMods = [
        'Module 1 — Foundations & Medical Terminology',
        'Module 2 — Anatomy, Physiology & Body Systems'
      ];
      const existingCompleted = Array.isArray(st.completedModules) ? st.completedModules : [];
      st.completedModules = [...new Set([...existingCompleted, ...anatMods])];

      // Advance active syllabus module into Medical Coding (default: Module 3 - Core Coding Guidelines)
      st.syllabusModule = syllabusModule || (['Module 1', 'Module 2', ''].includes(st.syllabusModule) ? 'Module 3' : st.syllabusModule);

      // Append structured audit log in remedial actions
      st.remedialActions = st.remedialActions || [];
      st.remedialActions.push({
        action: 'Anatomy to Medical Coding Batch Conversion',
        note: `Transitioned from Anatomy (${previousBatch || previousTrainer || 'Anatomy Foundation'}) to Medical Coding (${st.batchName} · Trainer: ${trainer.trainerName}). Schedule: ${st.batchTiming || 'Standard'}. Anatomy Modules 1 & 2 completed, active syllabus set to ${st.syllabusModule}.`,
        by: st.allocatedByHead,
        at: new Date()
      });
    } else if (syllabusModule) {
      st.syllabusModule = syllabusModule;
    }

    // ── RECORD BATCH TRANSITION HISTORY ──
    st.batchHistory = st.batchHistory || [];
    st.batchHistory.push({
      fromBatch: previousBatch,
      toBatch: st.batchName,
      fromTrainerId: previousTrainerId || '',
      fromTrainerName: previousTrainer || '',
      toTrainerId: trainer.trainerId,
      toTrainerName: trainer.trainerName,
      transitionType: isAnatomyConversion ? 'anatomy_to_coding' : (previousBatch ? 'batch_transfer' : 'initial_allocation'),
      transitionedAt: new Date(),
      transitionedBy: st.allocatedByHead,
      preservedSyllabusModule: st.syllabusModule,
      timing: st.batchTiming || '',
      notes: trainerNote || (isAnatomyConversion ? 'Anatomy completed; transitioned to Medical Coding batch.' : '')
    });

    await st.save();

    // ── AUTO-RESOLVE OPEN BATCH CONVERSION TICKETS IF PRESENT ──
    if (isAnatomyConversion || resolveTicket) {
      const openBatchTicket = await Escalation.findOne({
        $and: [
          { $or: [{ studentId: st.studentId }, { raisedBy: new RegExp(escapeRegex(st.studentId), 'i') }] },
          { $or: [{ type: /batch\s*conversion/i }, { category: /batch\s*conversion/i }, { title: /batch\s*conversion/i }] },
          { status: { $in: ['open', 'in-progress'] } }
        ]
      });
      if (openBatchTicket) {
        openBatchTicket.status = 'resolved';
        openBatchTicket.resolvedAt = new Date();
        openBatchTicket.response = `Batch conversion completed by Head of Trainer: transitioned to ${trainer.trainerName} · batch "${st.batchName}" (${st.batchTiming || 'Scheduled'}). Anatomy progress preserved, active module set to ${st.syllabusModule}.`;
        openBatchTicket.respondedBy = st.allocatedByHead;
        await openBatchTicket.save().catch(() => {});
      }
    }

    // Re-link any existing doubts, submissions or requests that had no trainer assigned or mismatched
    await Promise.all([
      StudentSubmission.updateMany(
        { studentId: st.studentId, $or: [{ trainerId: '' }, { trainerId: { $exists: false } }, { trainerId: { $ne: trainer.trainerId } }] },
        { $set: { trainerId: trainer.trainerId, trainerName: trainer.trainerName } }
      ).catch(() => {}),
      TrainerDoubt.updateMany(
        { studentId: st.studentId, $or: [{ trainerId: '' }, { trainerId: { $exists: false } }, { trainerId: { $ne: trainer.trainerId } }] },
        { $set: { trainerId: trainer.trainerId, trainerName: trainer.trainerName } }
      ).catch(() => {}),
      StudentRequest.updateMany(
        { studentId: st.studentId, $or: [{ trainerId: '' }, { trainerId: { $exists: false } }, { trainerId: { $ne: trainer.trainerId } }] },
        { $set: { trainerId: trainer.trainerId, trainerName: trainer.trainerName } }
      ).catch(() => {})
    ]);

    // Notify assigned trainer
    await pushNotification({
      audience: 'trainer', recipientId: trainer.trainerId, recipientName: trainer.trainerName, type: 'handover',
      title: isAnatomyConversion ? `Student Transitioned: ${st.name} (Anatomy → Coding)` : `New student allocated: ${st.name}`,
      message: isAnatomyConversion
        ? `${st.allocatedByHead} (Head of Trainer) transitioned ${st.name} (${st.studentId}) from Anatomy into your Coding batch "${st.batchName}" (${st.batchTiming || 'Scheduled'}). Anatomy modules verified and complete; ready for ${st.syllabusModule}.${st.trainerNote ? ` Note: ${st.trainerNote}` : ''}`
        : `${st.allocatedByHead} (Head of Trainer) allocated ${st.name} (${st.studentId}) · ${st.course} to your batch "${st.batchName}".${previousTrainer && previousTrainer !== trainer.trainerName ? ` Transferred from ${previousTrainer}.` : ''}${st.trainerNote ? ` Note: ${st.trainerNote}` : ''}`,
      studentId: st.studentId, createdBy: st.allocatedByHead
    });

    // Notify student
    await notifyStudent(st.studentId, {
      type: 'handover',
      title: isAnatomyConversion ? 'Batch Transition: Welcome to Medical Coding! 🎯' : `Your trainer is ${trainer.trainerName}`,
      message: isAnatomyConversion
        ? `You've successfully transitioned to Medical Coding with trainer ${trainer.trainerName} · batch "${st.batchName}" (${st.batchTiming || 'Scheduled'}). Your Anatomy progress is preserved and your active module is ${st.syllabusModule}.`
        : `You've been allocated to trainer ${trainer.trainerName} · batch ${st.batchName}. Your classes, materials and tests will appear here.`,
      createdBy: st.allocatedByHead
    });

    // Notify HR counsellor
    if (st.hrName) {
      await pushNotification({
        audience: 'hr', recipientName: st.hrName, type: 'handover',
        title: isAnatomyConversion ? `Batch Converted: ${st.name} (Anatomy → Coding)` : `Trainer allocated: ${st.name}`,
        message: `${st.allocatedByHead} (Head of Trainer) transitioned ${st.name} (${st.studentId}) to trainer ${trainer.trainerName} · batch ${st.batchName}${st.batchTiming ? ` (${st.batchTiming})` : ''}.${isAnatomyConversion ? ' Anatomy progress preserved.' : ''}`,
        studentId: st.studentId, createdBy: st.allocatedByHead
      }).catch(() => {});
    }

    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/students/:id/syllabus-complete', async (req, res) => {
  try {
    const { trainerName = '' } = req.body || {};
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!trainerOwnsStudent(req, st)) return res.status(403).json(NOT_YOUR_STUDENT);
    st.syllabusCompleted = true;
    st.syllabusCompletedAt = new Date();
    st.placementStatus = 'Referred to CCCP';
    await st.save();
    await pushNotification({
      audience: 'hr', recipientName: st.hrName || '', type: 'syllabus',
      title: `Syllabus complete: ${st.name}`,
      message: `${trainerName || st.trainerName || 'Trainer'} marked the full syllabus complete for ${st.name} (${st.studentId}). Sent to CCCP for placement.`,
      studentId: st.studentId, createdBy: trainerName
    });
    await pushNotification({
      audience: 'cccp', type: 'syllabus',
      title: `New for placement: ${st.name}`,
      message: `${trainerName || st.trainerName || 'Trainer'} completed the syllabus for ${st.name} (${st.studentId}) · ${st.course}${typeof st.readinessScore === 'number' ? ` · readiness ${st.readinessScore}%` : ''}${st.trainerRecommendation ? ` · ${st.trainerRecommendation}` : ''}.`,
      studentId: st.studentId, createdBy: trainerName
    });
    await notifyStudent(st.studentId, {
      type: 'syllabus', title: 'Syllabus completed 🎉',
      message: 'Your trainer marked your syllabus complete. The placement (CCCP) team will contact you next.',
      createdBy: trainerName
    });
    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Trainer Approval for Course Completion Certificate & Exam Approval
// Respective trainer must verify syllabus completion, assessments, and overall readiness before approval
router.put('/students/:id/trainer-approval', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!trainerOwnsStudent(req, st)) return res.status(403).json(NOT_YOUR_STUDENT);

    const {
      approveCourseCompletion = false,
      approveExam = false,
      trainerNotes = '',
      trainerName = '',
      decision = 'Approved', // 'Approved' | 'Declined'
      verifySyllabus = true,
      verifyAssessments = true,
      verifyReadiness = true,
      verifySeminar = true
    } = req.body || {};

    const effectiveTrainer = trainerName || st.trainerName || req.user?.name || 'Respective Trainer';
    const now = new Date();

    // Check syllabus modules for this batch
    const batchKey = batchMatchKey(studentBatchOf(st));
    const syllabusDoc = batchKey ? await BatchSyllabus.findOne({ batchKey }) : null;
    const modules = syllabusDoc?.modules || [];
    const doneModulesCount = modules.filter(m => m.done).length;

    // Check assessment records
    const tests = await TrainerAssessment.find({
      $or: [...(st.batchName ? [{ batch: st.batchName }] : []), { [`scores.${studentKeyOf(st)}`]: { $exists: true } }]
    });
    let testAvg = null;
    let passedCount = 0;
    if (tests.length > 0) {
      const scores = tests.map(t => {
        const s = plainMap(t.scores);
        const myScore = typeof s[studentKeyOf(st)] === 'number' ? s[studentKeyOf(st)] : null;
        if (myScore !== null && t.totalMarks > 0) {
          const pct = Math.round((myScore / t.totalMarks) * 100);
          if (myScore >= (t.passMark || 0)) passedCount++;
          return pct;
        }
        return null;
      }).filter(x => x !== null);
      if (scores.length > 0) {
        testAvg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
      }
    }
    if (testAvg === null && typeof st.assessmentScore === 'number') {
      testAvg = st.assessmentScore;
    }

    // Record verification snapshot
    st.trainerApprovalVerification = {
      syllabusVerified: Boolean(verifySyllabus),
      syllabusCompleted: Boolean(st.syllabusCompleted || verifySyllabus),
      modulesCompletedCount: doneModulesCount || (st.syllabusCompleted ? modules.length : 0),
      assessmentsVerified: Boolean(verifyAssessments),
      assessmentAverage: testAvg,
      assessmentsClearedCount: passedCount,
      readinessVerified: Boolean(verifyReadiness),
      readinessScore: st.readinessScore,
      attendancePct: st.attendancePct,
      jobReadyStatus: st.jobReadyStatus || st.trainerRecommendation || '',
      seminarVerified: Boolean(verifySeminar),
      verifiedAt: now,
      verifiedBy: effectiveTrainer
    };

    if (decision === 'Approved') {
      // If syllabus was verified as complete by the trainer, sync syllabusCompleted
      if (verifySyllabus && !st.syllabusCompleted) {
        st.syllabusCompleted = true;
        st.syllabusCompletedAt = now;
        st.placementStatus = 'Referred to CCCP';
      }

      // Mandatory Student Seminar — every student must deliver one before completion
      if (verifySeminar && !st.seminarCompleted) {
        st.seminarCompleted = true;
        st.seminarCompletedAt = now;
        st.seminarEvaluatedBy = effectiveTrainer;
        st.seminarFeedback = trainerNotes || st.seminarFeedback;
      }

      if (approveCourseCompletion) {
        st.courseCompletionApproved = true;
        st.courseCompletionApprovedAt = now;
        st.courseCompletionApprovedBy = effectiveTrainer;
        st.courseCompletionTrainerNotes = trainerNotes;
        st.courseCompletionStatus = 'Approved';
      }

      if (approveExam) {
        st.examApprovedByTrainer = true;
        st.examApprovedAt = now;
        st.examApprovedBy = effectiveTrainer;
        st.examTrainerNotes = trainerNotes;
        st.examApprovalStatus = 'Approved';
      }

      await st.save();

      const approvedItems = [
        approveCourseCompletion ? 'Course Completion Certificate' : '',
        approveExam ? 'Exam Eligibility & Slot' : ''
      ].filter(Boolean).join(' and ') || 'Academic Milestones';

      await pushNotification({
        audience: 'hr', recipientName: st.hrName || '', type: 'trainer_approval',
        title: `Trainer Approval Granted: ${st.name}`,
        message: `${effectiveTrainer} verified syllabus, assessments & readiness and approved ${approvedItems} for ${st.name} (${st.studentId}).${trainerNotes ? ` Note: ${trainerNotes}` : ''}`,
        studentId: st.studentId, createdBy: effectiveTrainer
      });

      if (approveExam) {
        await pushNotification({
          audience: 'cccp', type: 'exam',
          title: `Exam Approved by Trainer: ${st.name}`,
          message: `${effectiveTrainer} approved ${st.name} (${st.studentId}) for AAPC exam. Ready for exam scheduling.`,
          studentId: st.studentId, createdBy: effectiveTrainer
        });
      }

      await notifyStudent(st.studentId, {
        type: 'trainer_approval',
        title: `Trainer Approval Granted! 🎓`,
        message: `Your trainer ${effectiveTrainer} has approved your ${approvedItems} after verifying your syllabus, assessment scores, and readiness.`,
        link: 'certification'
      });

    } else {
      if (approveCourseCompletion) {
        st.courseCompletionApproved = false;
        st.courseCompletionStatus = 'Declined';
        st.courseCompletionTrainerNotes = trainerNotes;
      }
      if (approveExam) {
        st.examApprovedByTrainer = false;
        st.examApprovalStatus = 'Declined';
        st.examTrainerNotes = trainerNotes;
      }
      await st.save();

      await notifyStudent(st.studentId, {
        type: 'trainer_approval',
        title: `Trainer Review Feedback 📋`,
        message: `Your trainer noted improvements needed before course completion/exam approval: ${trainerNotes || 'Please consult your trainer.'}`,
        link: 'certification'
      });
    }

    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

const handleStudentReadinessUpdate = async (req, res) => {
  try {
    const {
      status,
      jobReadyStatus,
      trainerName = '',
      mockScore,
      interviewPrepScore,
      technicalScore,
      communicationScore,
      assessmentScore,
      feedback = '',
      notes = ''
    } = req.body || {};

    const rawStatus = jobReadyStatus || status;
    const allowed = ['Ready', 'Job Ready', 'Needs Revision', 'Not Ready', 'In Progress'];
    if (rawStatus && !allowed.includes(rawStatus)) {
      return res.status(400).json({ error: 'Invalid recommendation or job-ready status' });
    }

    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!trainerOwnsStudent(req, st)) return res.status(403).json(NOT_YOUR_STUDENT);

    // 1. Technical Knowledge
    if (technicalScore !== undefined && technicalScore !== null && technicalScore !== '') {
      st.technicalScore = Math.max(0, Math.min(100, Number(technicalScore)));
    }
    // 2. Assessments
    if (assessmentScore !== undefined && assessmentScore !== null && assessmentScore !== '') {
      st.assessmentScore = Math.max(0, Math.min(100, Number(assessmentScore)));
    }
    // 3. Communication
    if (communicationScore !== undefined && communicationScore !== null && communicationScore !== '') {
      st.communicationScore = Math.max(0, Math.min(100, Number(communicationScore)));
    }
    // 4. Interview Preparation (kept in sync with mockScore)
    const interviewVal = interviewPrepScore !== undefined && interviewPrepScore !== null && interviewPrepScore !== ''
      ? interviewPrepScore
      : (mockScore !== undefined && mockScore !== null && mockScore !== '' ? mockScore : undefined);

    if (interviewVal !== undefined) {
      const numInterview = Math.max(0, Math.min(100, Number(interviewVal)));
      st.interviewPrepScore = numInterview;
      st.mockScore = numInterview;
    }

    if (feedback || notes) {
      st.readinessFeedback = String(feedback || notes || '').trim();
    }

    // Determine Job-Ready status
    const isReady = rawStatus === 'Ready' || rawStatus === 'Job Ready';
    const isNeedsRevision = rawStatus === 'Needs Revision' || rawStatus === 'In Progress';
    const isNotReady = rawStatus === 'Not Ready';

    if (rawStatus) {
      if (isReady) {
        st.jobReadyStatus = 'Job Ready';
        st.trainerRecommendation = 'Ready';
        st.placementStatus = 'Referred to CCCP';
      } else if (isNeedsRevision) {
        st.jobReadyStatus = 'Needs Revision';
        st.trainerRecommendation = 'Needs Revision';
      } else if (isNotReady) {
        st.jobReadyStatus = 'Not Ready';
        st.trainerRecommendation = 'Not Ready';
      }
    }

    st.readinessScore = computeReadiness(st);
    st.trainerRecommendationAt = new Date();
    st.readinessEvaluatedBy = trainerName || req.user?.name || st.trainerName || 'Trainer';
    st.readinessEvaluatedAt = new Date();

    await st.save();

    const displayStatus = st.jobReadyStatus || st.trainerRecommendation || 'Updated';
    await pushNotification({
      audience: 'hr', recipientName: st.hrName || '', type: 'recommendation',
      title: `Trainer job-ready evaluation: ${st.name} → ${displayStatus}`,
      message: `${trainerName || st.trainerName || 'Trainer'} updated ${st.name}'s readiness as "${displayStatus}"${typeof st.readinessScore === 'number' ? ` · score ${st.readinessScore}%` : ''}.`,
      studentId: st.studentId, createdBy: trainerName
    });

    if (isReady) {
      await pushNotification({
        audience: 'cccp', type: 'recommendation',
        title: `Placement Job-Ready: ${st.name}`,
        message: `${trainerName || st.trainerName || 'Trainer'} marked ${st.name} (${st.studentId}) as Job Ready${typeof st.readinessScore === 'number' ? ` · readiness ${st.readinessScore}%` : ''}.`,
        studentId: st.studentId, createdBy: trainerName
      });
    }

    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};

router.put('/students/:id/recommendation', handleStudentReadinessUpdate);
router.put('/students/:id/readiness', handleStudentReadinessUpdate);

// Update weekly star rating (trainers / academic heads)
router.put('/students/:id/weekly-rating', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const { attendanceScore, assessmentScore, syllabusScore, participationScore, feedback = '', evaluatedBy = '' } = req.body || {};

    const att = Math.max(1, Math.min(5, Number(attendanceScore ?? st.weeklyRating?.attendanceScore ?? 4)));
    const ass = Math.max(1, Math.min(5, Number(assessmentScore ?? st.weeklyRating?.assessmentScore ?? 4)));
    const syl = Math.max(1, Math.min(5, Number(syllabusScore ?? st.weeklyRating?.syllabusScore ?? 4)));
    const part = Math.max(1, Math.min(5, Number(participationScore ?? st.weeklyRating?.participationScore ?? 4)));
    const overall = Number(((att + ass + syl + part) / 4).toFixed(1));

    let tier = 'On-Track Learner';
    if (overall >= 4.5) tier = 'Outstanding Star';
    else if (overall >= 3.8) tier = 'High Performer';
    else if (overall >= 3.0) tier = 'On-Track Learner';
    else if (overall >= 2.0) tier = 'Needs Focus';
    else tier = 'Action Required';

    const now = new Date();
    const history = Array.isArray(st.weeklyRating?.history) ? [...st.weeklyRating.history] : [];
    if (st.weeklyRating?.weekLabel && st.weeklyRating?.stars) {
      history.unshift({
        weekLabel: st.weeklyRating.weekLabel,
        weekNumber: st.weeklyRating.weekNumber,
        year: st.weeklyRating.year,
        stars: st.weeklyRating.stars,
        tier: st.weeklyRating.tier,
        attendanceScore: st.weeklyRating.attendanceScore,
        assessmentScore: st.weeklyRating.assessmentScore,
        syllabusScore: st.weeklyRating.syllabusScore,
        participationScore: st.weeklyRating.participationScore,
        feedback: st.weeklyRating.feedback,
        evaluatedAt: st.weeklyRating.evaluatedAt || new Date(),
        evaluatedBy: st.weeklyRating.evaluatedBy || evaluatedBy || 'Trainer'
      });
    }

    st.weeklyRating = {
      stars: overall,
      tier,
      weekLabel: st.weeklyRating?.weekLabel || `Week (Manual Update)`,
      weekNumber: st.weeklyRating?.weekNumber || 0,
      year: st.weeklyRating?.year || now.getFullYear(),
      attendanceScore: att,
      assessmentScore: ass,
      syllabusScore: syl,
      participationScore: part,
      feedback: String(feedback).trim() || st.weeklyRating?.feedback || '',
      evaluatedAt: now,
      evaluatedBy: evaluatedBy || 'Lead Trainer',
      history: history.slice(0, 12)
    };
    await st.save();

    await pushNotification({
      audience: 'student',
      studentId: st.studentId,
      type: 'rating',
      title: `Weekly Star Rating Updated: ${overall}★ (${tier})`,
      message: `Your trainer updated your weekly performance evaluation across Attendance, Assessment, Syllabus, and Participation.`,
      link: 'dashboard'
    }).catch(() => {});

    res.json(st.weeklyRating);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/students/:id/remedial', async (req, res) => {
  try {
    const { action, note = '', trainerName = '' } = req.body || {};
    if (!action) return res.status(400).json({ error: 'action is required' });
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    if (!trainerOwnsStudent(req, st)) return res.status(403).json(NOT_YOUR_STUDENT);
    st.remedialActions.push({ action, note, by: trainerName, at: new Date() });
    await st.save();
    // Every remedial step is visible to the student's HR; escalations are flagged
    await pushNotification({
      audience: 'hr', recipientName: st.hrName || '', type: action === 'escalate' ? 'escalation' : 'remedial',
      title: action === 'escalate' ? `Counselling needed: ${st.name}` : `Remedial plan started: ${st.name}`,
      message: `${trainerName || 'Trainer'}: ${note || action}`,
      studentId: st.studentId, createdBy: trainerName
    });
    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// NOTIFICATIONS (HR ⇄ TRAINING)
// ==========================================
// Shared notifications (no single recipient) track read state per reader
const readerKey = (req) => String(req.user?.sub || req.user?.email || req.user?.name || '').toLowerCase();
const isSharedNotification = (n) => !n.recipientId && !n.recipientName;
const withReadState = (n, key) => {
  const o = n.toObject ? n.toObject() : { ...n };
  if (isSharedNotification(o)) o.read = (o.readBy || []).includes(key);
  delete o.readBy;
  return o;
};

router.get('/notifications', async (req, res) => {
  try {
    const isStudent = req.user?.department === 'student';
    const { recipientId, recipientName, limit = 50 } = req.query;
    const audience = isStudent ? 'student' : req.query.audience;
    if (!audience) return res.status(400).json({ error: 'audience is required' });
    let who;
    if (audience === 'student') {
      let sid = isStudent ? (req.user?.studentId || '') : String(recipientId || '');
      if (!sid && isStudent) {
        sid = String(recipientId || '');
        if (!sid && req.user?.email) {
          const found = await Student.findOne(contactFilter(Student, { email: req.user.email })).select('studentId');
          if (found?.studentId) sid = found.studentId;
        }
      }
      if (!sid) return res.status(400).json({ error: 'recipientId (studentId) is required' });
      const st = await findStudentByAnyId(sid);
      const batch = studentBatchOf(st);
      who = [{ recipientId: st?.studentId || sid }];
      if (batch) who.push({ recipientId: '', batch });
    } else {
      who = [{ recipientId: '', recipientName: '' }];
      if (recipientId) who.push({ recipientId });
      if (recipientName) who.push({ recipientName: new RegExp(`^${escapeRegex(String(recipientName).trim())}$`, 'i') });
    }
    const key = readerKey(req);
    const list = await Notification.find({ audience, $or: who }).sort({ createdAt: -1 }).limit(Number(limit) || 50).lean();
    res.json(list.map((n) => withReadState(n, key)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

async function markNotificationsRead(ids, req) {
  const key = readerKey(req);
  const isStudent = req.user?.department === 'student';
  const docs = await Notification.find({ _id: { $in: ids } });
  const out = [];
  for (const d of docs) {
    if (isStudent && (d.audience !== 'student' || (d.recipientId && d.recipientId !== req.user.studentId))) continue;
    if (isSharedNotification(d)) {
      if (!d.readBy.includes(key)) d.readBy.push(key);
    } else {
      d.read = true;
    }
    await d.save();
    out.push(d);
  }
  return out;
}

// Leadership / Admin → a staff member's notification bell (Team Performance "Remind")
const AUDIENCE_BY_DEPT_CODE = { 'DEP-HR-001': 'hr', ACAD: 'trainer', CCCP: 'cccp', MKT: 'marketing' };
router.post('/notifications/remind', async (req, res) => {
  try {
    const { name, departmentCode, message } = req.body || {};
    const audience = AUDIENCE_BY_DEPT_CODE[departmentCode];
    if (!name || !String(message || '').trim()) return res.status(400).json({ error: 'Recipient and message are required' });
    if (!audience) return res.status(400).json({ error: 'This department has no notification inbox yet' });
    const created = await pushNotification({
      audience, recipientName: name, type: 'reminder',
      title: `Reminder from ${req.user?.name || 'Leadership'}`,
      message: String(message).trim().slice(0, 500),
      createdBy: req.user?.name || ''
    });
    if (!created) return res.status(500).json({ error: 'Could not send the reminder' });
    res.status(201).json(created);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/notifications/read-all', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((i) => mongoose.isValidObjectId(i)) : [];
    const updated = ids.length ? await markNotificationsRead(ids, req) : [];
    res.json({ success: true, updated: updated.length });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/notifications/:id/read', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const [n] = await markNotificationsRead([req.params.id], req);
    if (!n) return res.status(404).json({ error: 'Notification not found' });
    res.json(withReadState(n, readerKey(req)));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// TRAINING LIBRARY & MATERIALS
// ==========================================
// Training material files live in AWS S3 only — the database holds the metadata
// row and the S3 key, never the bytes. Hard ceiling for one file:
const MAX_S3_MATERIAL_BYTES = 400 * 1024 * 1024;
// Above this, an S3-backed file is never proxied through Node — the client is
// redirected to the bucket so the download/stream uses S3 bandwidth and Range
// requests instead of this process's memory.
const MAX_PROXY_STREAM_BYTES = 12 * 1024 * 1024;

// Only Head of Department (Training) and Trainer Manager (plus Admin/Leadership)
// can upload, download, or delete LMS materials. TL & Trainers have view-only access.
function canManageTrainingMaterials(req) {
  const u = req.user;
  if (!u) return false;
  const dept = normalizeDept(u.department, u.role);
  if (['admin', 'leadership'].includes(dept) || ['Admin', 'Super Admin'].includes(u.role)) return true;

  const tr = String(u.trainerRole || '').toLowerCase().trim();
  if (tr === 'tl' || tr === 'trainer' || tr === 'part_time') return false;
  if (tr === 'head' || tr === 'trainer_head' || tr === 'manager' || tr === 'trainer_manager') return true;

  const r = String(u.role || '').toLowerCase();
  const email = String(u.email || '').toLowerCase();
  if (/\bteam lead\b|\btl\b/.test(r)) return false;
  if (
    u.leaderId === 'manoj' ||
    email === 'manoj.head@thoughtflows.in' ||
    email === 'manoj@thoughtflows.in' ||
    email.includes('.manager@') ||
    /department head of training|head of trainer|head of training|trainer head|training head|chief trainer|chief faculty|trainer manager|training manager|training team manager/i.test(r)
  ) {
    return true;
  }
  return false;
}

// Head / Manager / Admin / Leadership see the whole library; everybody else in
// Training (TLs, trainers, part-time) sees only files allocated to them.
async function canSeeAllTrainingMaterials(req) {
  if (canManageTrainingMaterials(req)) return true;
  try {
    return Boolean(await isHeadOfTrainerUser(req));
  } catch (_) {
    return false;
  }
}

function isMaterialAllocatedToUser(doc, user = {}) {
  const ids = new Set(
    [user.trainerId, user.sub, user.id].map((v) => String(v || '').trim()).filter(Boolean)
  );
  const email = String(user.email || '').trim().toLowerCase();
  const name = String(user.name || '').trim().toLowerCase();
  return (doc?.allocatedTrainers || []).some((a) => {
    if (a.trainerId && ids.has(String(a.trainerId))) return true;
    if (email && String(a.email || '').toLowerCase() === email) return true;
    if (name && String(a.name || '').trim().toLowerCase() === name) return true;
    return false;
  });
}

router.get('/training/materials', async (req, res) => {
  try {
    resumeHtml5Queue().catch(() => {}); // once per server start: finish conversions cut off by a restart
    const { batch } = req.query;
    const query = batch ? { 'assignments.batch': batch } : {};
    let list = await TrainingMaterial.find(query).sort({ createdAt: -1 }).lean();
    if (req.user?.department !== 'student' && !(await canSeeAllTrainingMaterials(req))) {
      list = list.filter((m) => isMaterialAllocatedToUser(m, req.user));
    }
    res.json(list);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/training/materials', async (req, res) => {
  try {
    if (!canManageTrainingMaterials(req)) {
      return res.status(403).json({ error: 'Only Head of Department and Manager can upload PPT or teaching materials.' });
    }
    const { title, description, category, folder, fileName, mimeType, uploadedBy, uploaderId, branch, storageKey, storageUrl } = req.body || {};
    // S3 is the only store. A request carrying inline file bytes comes from a
    // stale client build — reject it rather than writing a multi-megabyte
    // base64 blob into MongoDB.
    if (req.body?.data) {
      return res.status(400).json({
        error: 'Training material files are stored in AWS S3 only. Inline file data is no longer accepted — please reload the dashboard and try again.'
      });
    }
    if (!storageKey && !storageUrl) {
      return res.status(400).json({ error: 'The file must be uploaded to S3 storage before the material can be saved.' });
    }
    if (!fileName) return res.status(400).json({ error: 'A file is required' });
    const cleanFolder = String(folder || '').trim();
    if (cleanFolder) {
      await TrainingFolder.updateOne(
        { name: cleanFolder },
        {
          $setOnInsert: {
            name: cleanFolder,
            createdBy: uploadedBy || req.user?.name || '',
            createdById: String(req.user?.trainerId || req.user?.sub || req.user?.id || uploaderId || '')
          }
        },
        { upsert: true }
      );
    }
    // The bytes never reach this server, so the size the client reports is all
    // we can enforce the library limit against.
    const size = Number(req.body?.fileSize) || 0;
    if (size > MAX_S3_MATERIAL_BYTES) {
      return res.status(413).json({
        error: `This file is ${(size / (1024 * 1024)).toFixed(1)} MB. The limit for one training material is ${Math.round(
          MAX_S3_MATERIAL_BYTES / (1024 * 1024)
        )} MB.`
      });
    }
    const doc = await TrainingMaterial.create({
      title: title || fileName,
      description: description || '',
      category: category || 'General',
      folder: cleanFolder,
      fileName,
      fileFormat: (fileName.split('.').pop() || '').toUpperCase(),
      mimeType: mimeType || 'application/octet-stream',
      fileSize: size,
      storageKey: storageKey || '',
      storageUrl: storageUrl || '',
      storageProvider: 'amplify',
      uploadedBy: uploadedBy || req.user?.name || '',
      uploaderId: String(req.user?.trainerId || req.user?.sub || req.user?.id || uploaderId || ''),
      branch: branch || req.user?.branch || ''
    });
    // Animated HTML5 copy of a PowerPoint, made in the background
    if (await queueHtml5Conversion(doc).catch(() => false)) doc.html5Status = 'pending';
    const obj = doc.toObject();
    delete obj.data;
    res.status(201).json(obj);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Who may open a material (same rules as /file). Returns an error message or ''.
async function materialViewDenied(req, doc) {
  if (req.user?.department === 'student') {
    const st = await findStudentByAnyId(req.user.studentId || '');
    const batch = studentBatchOf(st);
    if (!batch || !(doc.assignments || []).some((a) => a.batch === batch)) return 'This material is not assigned to your batch';
    return '';
  }
  if (!(await canSeeAllTrainingMaterials(req)) && !isMaterialAllocatedToUser(doc, req.user)) {
    return 'This material has not been allocated to you. Please ask your Trainer Head or Manager.';
  }
  return '';
}

// Animated HTML5 slideshow link for a PowerPoint (see utils/materialHtml5.js).
// Returns { status } and, once ready, a path under the API to load in an iframe.
router.get('/training/materials/:id/html5-url', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Material not found' });
    const doc = await TrainingMaterial.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ error: 'Material not found' });
    const denied = await materialViewDenied(req, doc);
    if (denied) return res.status(403).json({ error: denied });
    res.setHeader('Cache-Control', 'no-store');
    if (doc.html5Status !== 'ready' || !doc.html5Prefix || !doc.html5Entry) {
      // Never converted (e.g. uploaded before this feature): start it now, on first open.
      // A failed one is not retried automatically — a manager retries it from the library.
      let status = doc.html5Status || '';
      if (!status && isPresentationMaterial(doc) && await queueHtml5Conversion(doc).catch(() => false)) status = 'pending';
      return res.json({ status, error: doc.html5Error || '', configured: isAsposeConfigured() });
    }
    const token = encodeURIComponent(signMaterialViewToken(req.user, doc._id));
    const entry = doc.html5Entry.split('/').map(encodeURIComponent).join('/');
    res.json({ status: 'ready', path: `/training/materials/${doc._id}/html5/${token}/${entry}` });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Aspose draws slides at their full design size (often wider than the viewer),
// so scale the whole page down to fit the window — slide and its Prev / Next
// buttons — and keep it centred. Re-fits on resize, full screen and navigation.
const SLIDE_FIT_SNIPPET = `
<style id="tf-fit-style">html,body{margin:0!important;padding:0!important;overflow:hidden!important;background:#fff}body{transform-origin:0 0}</style>
<script id="tf-fit-script">(function(){
  // Measure the slideshow's natural size only a few times while it loads (never
  // on clicks — measuring a big deck is slow), then just rescale on resize.
  var b=document.body,d=document.documentElement,W=0,H=0;
  function measure(){
    var t=b.style.transform;b.style.transform='none';
    W=Math.max(d.scrollWidth,b.scrollWidth,1);H=Math.max(d.scrollHeight,b.scrollHeight,1);
    b.style.transform=t;
  }
  function apply(){
    if(!W)return;
    var vw=window.innerWidth,vh=window.innerHeight,s=Math.min(vw/W,vh/H);
    if(s>=1){b.style.transform='none';b.style.width='';return;}
    var x=Math.max(0,(vw-W*s)/2),y=Math.max(0,(vh-H*s)/2);
    b.style.width=W+'px';
    b.style.transform='translate('+x+'px,'+y+'px) scale('+s+')';
  }
  function fit(){measure();apply();}
  if(document.readyState!=='loading')fit();else document.addEventListener('DOMContentLoaded',fit);
  window.addEventListener('load',function(){fit();setTimeout(fit,1500);});
  window.addEventListener('resize',apply);
  document.addEventListener('fullscreenchange',function(){setTimeout(apply,50);});
})();</script>
`;

// Files of the animated slideshow (the token in the path was checked by requireAuth)
router.get('/training/materials/:id/html5/:token/*', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).send('Not found');
    const doc = await TrainingMaterial.findById(req.params.id).select('html5Status html5Prefix').lean();
    if (!doc || doc.html5Status !== 'ready' || !doc.html5Prefix) return res.status(404).send('Slideshow not found');
    const rel = String(req.params[0] || '').replace(/\\/g, '/');
    if (!rel || rel.startsWith('/') || rel.split('/').includes('..')) return res.status(400).send('Bad path');
    if (/\.html?$/i.test(rel)) {
      // Slideshow page: add the fit-to-window script for Aspose slides (iSpring / SCORM has its own responsive player)
      let html = (await getObjectBuffer(doc.html5Prefix + rel)).toString('utf8');
      const isIspringOrScorm = html.includes('ispring') || html.includes('PresentationPlayer') || html.includes('scorm') || html.includes('lms.js');
      if (!isIspringOrScorm) {
        html = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${SLIDE_FIT_SNIPPET}</body>`) : html + SLIDE_FIT_SNIPPET;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      // Same link is reused for the session (viewer keeps it), so let the browser keep the page
      res.setHeader('Cache-Control', 'private, max-age=18000');
      return res.send(html);
    }
    // Images, scripts, fonts, media: send the browser straight to S3 (Mumbai)
    // with a short-lived signed link instead of piping every byte through this
    // server — much faster, and the browser caches it for the session.
    const direct = signedUrlForStoredFile({ storageKey: doc.html5Prefix + rel, expiresIn: 6 * 3600 });
    if (direct) {
      res.setHeader('Cache-Control', 'private, max-age=18000');
      return res.redirect(302, direct);
    }
    await streamS3File(doc.html5Prefix + rel, res, contentTypeFor(rel));
  } catch (e) {
    if (!res.headersSent) res.status(e?.name === 'NoSuchKey' ? 404 : 500).send(e?.name === 'NoSuchKey' ? 'Not found' : e.message);
  }
});

// (Re)make the animated copy of one presentation — Head of Department / Manager
router.post('/training/materials/:id/html5/convert', async (req, res) => {
  try {
    if (!canManageTrainingMaterials(req)) return res.status(403).json({ error: 'Only Head of Department and Manager can do this.' });
    const doc = await TrainingMaterial.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ error: 'Material not found' });
    const ext = String(doc.fileName || '').split('.').pop().toLowerCase();
    if (ext !== 'zip' && !isAsposeConfigured()) {
      return res.status(503).json({ error: 'Animated slides are not set up: add ASPOSE_CLIENT_ID and ASPOSE_CLIENT_SECRET to the server environment.' });
    }
    if (!isPresentationMaterial(doc)) return res.status(400).json({ error: 'Only PowerPoint and presentation ZIP files can be turned into animated slides.' });
    const ok = await queueHtml5Conversion(doc);
    res.json({ queued: ok, status: ok ? 'pending' : doc.html5Status || '' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Make animated copies of every PowerPoint that doesn't have one yet (or failed)
router.post('/training/materials/html5/convert-all', async (req, res) => {
  try {
    if (!canManageTrainingMaterials(req)) return res.status(403).json({ error: 'Only Head of Department and Manager can do this.' });
    if (!isAsposeConfigured()) return res.status(503).json({ error: 'Animated slides are not set up: add ASPOSE_CLIENT_ID and ASPOSE_CLIENT_SECRET to the server environment.' });
    const docs = await TrainingMaterial.find({ $or: [{ html5Status: { $in: ['', 'failed', null] } }, { html5Status: { $exists: false } }] })
      .select('_id fileName').lean();
    let queuedCount = 0;
    for (const d of docs) if (await queueHtml5Conversion(d)) queuedCount += 1;
    res.json({ queued: queuedCount, inQueue: html5QueueLength() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/training/materials/:id/file', async (req, res) => {
  try {
    const doc = await TrainingMaterial.findById(req.params.id).select('+data');
    if (!doc) return res.status(404).json({ error: 'Material not found' });
    // Students may only open material assigned to their own batch
    if (req.user?.department === 'student') {
      const st = await findStudentByAnyId(req.user.studentId || '');
      const batch = studentBatchOf(st);
      if (!batch || !(doc.assignments || []).some((a) => a.batch === batch)) return res.status(403).json({ error: 'This material is not assigned to your batch' });
    } else if (!(await canSeeAllTrainingMaterials(req)) && !isMaterialAllocatedToUser(doc, req.user)) {
      return res.status(403).json({ error: 'This material has not been allocated to you. Please ask your Trainer Head or Manager.' });
    }
    // Training materials are view-only for everyone — downloads are disabled.
    if (req.query.download) {
      return res.status(403).json({ error: 'Downloading training materials is disabled. Please open and view them in the dashboard.' });
    }
    const wantsDownload = false;
    if (doc.storageUrl || doc.storageKey) {
      // The bucket is private: a plain S3 link is always refused (AccessDenied),
      // so hand out a short-lived signed link — for the bucket the file was
      // actually uploaded to (taken from the saved URL).
      const fileUrl = signedUrlForStoredFile({
        storageKey: doc.storageKey, storageUrl: doc.storageUrl, expiresIn: 3600,
        download: wantsDownload, fileName: doc.fileName
      }) || doc.storageUrl;
      if (!fileUrl) return res.status(404).json({ error: 'File not found' });
      // Large files are always handed off to S3 directly: proxying them would
      // pull the whole object into this process's memory and block the event
      // loop, and it would also lose byte-range support for video seeking.
      if (Number(doc.fileSize) > MAX_PROXY_STREAM_BYTES) {
        return res.redirect(fileUrl);
      }
      if (req.query.stream === '1' && !wantsDownload) {
        const remote = await fetch(fileUrl);
        if (!remote.ok) return res.status(502).json({ error: 'Failed to load material from storage' });
        const buf = Buffer.from(await remote.arrayBuffer());
        res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.fileName || 'file')}"`);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(buf);
      }
      return res.redirect(fileUrl);
    }
    // Legacy rows only: materials uploaded before the move to S3-only storage
    // still carry their bytes base64-inline in MongoDB. Nothing writes this any
    // more, but it is still served so older materials keep opening.
    if (!doc.data) return res.status(404).json({ error: 'File not found' });
    const buf = Buffer.from(doc.data, 'base64');
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    const disposition = wantsDownload ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(doc.fileName || 'file')}"`);
    if (!wantsDownload) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }
    res.send(buf);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/training/materials/:id/pin', async (req, res) => {
  try {
    const { trainerId, pinned } = req.body || {};
    if (!trainerId) return res.status(400).json({ error: 'trainerId is required' });
    const doc = await TrainingMaterial.findByIdAndUpdate(
      req.params.id,
      pinned ? { $addToSet: { pinnedBy: trainerId } } : { $pull: { pinnedBy: trainerId } },
      { new: true }
    );
    if (!doc) return res.status(404).json({ error: 'Material not found' });
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/training/materials/:id/assign', async (req, res) => {
  try {
    const { batches = [], module = '', note = '', by = '' } = req.body || {};
    if (!batches.length) return res.status(400).json({ error: 'Select at least one batch' });
    const doc = await TrainingMaterial.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Material not found' });
    batches.forEach((batch) => {
      doc.assignments = doc.assignments.filter((a) => a.batch !== batch);
      doc.assignments.push({ batch, module, note, by, at: new Date() });
    });
    await doc.save();
    for (const batch of batches) {
      await notifyBatch(batch, {
        type: 'material', title: `New material: ${doc.title}`,
        message: [module && `Module: ${module}`, note].filter(Boolean).join(' · ') || 'Open My LMS to view it.',
        createdBy: by
      });
    }
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Trainer Head / Manager decide which trainers can see a file. The body's
// `trainers` list replaces the current allocation (send [] to un-allocate all).
router.put('/training/materials/:id/allocate', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    if (!(await canSeeAllTrainingMaterials(req))) {
      return res.status(403).json({ error: 'Only Trainer Head and Manager can allocate materials to trainers.' });
    }
    const input = Array.isArray(req.body?.trainers) ? req.body.trainers : [];
    const by = req.body?.by || req.user?.name || '';
    const doc = await TrainingMaterial.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Material not found' });
    const previous = new Map((doc.allocatedTrainers || []).map((a) => [String(a.trainerId || a.name), a]));
    const seen = new Set();
    const next = [];
    input.forEach((t) => {
      const trainerId = String(t?.trainerId || '').trim();
      const name = String(t?.name || '').trim();
      const key = trainerId || name;
      if (!key || seen.has(key)) return;
      seen.add(key);
      const prev = previous.get(key);
      next.push({
        trainerId,
        name,
        email: String(t?.email || '').trim().toLowerCase(),
        by: prev?.by || by,
        at: prev?.at || new Date()
      });
    });
    // Only notify trainers with an id: an empty recipientId would broadcast to every trainer.
    const newlyAdded = next.filter((a) => a.trainerId && !previous.has(String(a.trainerId || a.name)));
    doc.allocatedTrainers = next;
    await doc.save();
    if (newlyAdded.length) {
      try {
        await Notification.insertMany(
          newlyAdded.map((a) => ({
            audience: 'trainer',
            recipientId: a.trainerId,
            recipientName: a.name,
            type: 'material',
            title: `New LMS material: ${doc.title}`,
            message: `${by || 'Your Trainer Head'} allocated this file to you. Open LMS · PPT & Course Library to view it.`,
            createdBy: by
          }))
        );
      } catch (_) {
        // notifications are best-effort
      }
    }
    const obj = doc.toObject();
    delete obj.data;
    res.json(obj);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/training/materials/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    if (!canManageTrainingMaterials(req)) {
      return res.status(403).json({ error: 'Only Head of Department and Manager can delete materials.' });
    }
    const deleted = await TrainingMaterial.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Material not found' });
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/training/materials/:id/move', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    if (!canManageTrainingMaterials(req)) {
      return res.status(403).json({ error: 'Only Head of Department and Manager can move materials.' });
    }
    const cleanFolder = String(req.body?.folder || '').trim();
    if (cleanFolder) {
      await TrainingFolder.updateOne(
        { name: cleanFolder },
        {
          $setOnInsert: {
            name: cleanFolder,
            createdBy: req.user?.name || '',
            createdById: String(req.user?.trainerId || req.user?.sub || req.user?.id || '')
          }
        },
        { upsert: true }
      );
    }
    const doc = await TrainingMaterial.findByIdAndUpdate(
      req.params.id,
      { $set: { folder: cleanFolder } },
      { new: true }
    );
    if (!doc) return res.status(404).json({ error: 'Material not found' });
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/training/folders', async (_req, res) => {
  try {
    const folders = await TrainingFolder.find().sort({ name: 1 }).lean();
    res.json(folders);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/training/folders', async (req, res) => {
  try {
    if (!canManageTrainingMaterials(req)) {
      return res.status(403).json({ error: 'Only Head of Department and Manager can create folders.' });
    }
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Folder name is required' });
    const existing = await TrainingFolder.findOne({ name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    if (existing) return res.status(409).json({ error: `Folder "${existing.name}" already exists` });
    const doc = await TrainingFolder.create({
      name,
      description: String(req.body?.description || '').trim(),
      createdBy: req.user?.name || '',
      createdById: String(req.user?.trainerId || req.user?.sub || req.user?.id || '')
    });
    res.status(201).json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/training/folders/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    if (!canManageTrainingMaterials(req)) {
      return res.status(403).json({ error: 'Only Head of Department and Manager can rename folders.' });
    }
    const newName = String(req.body?.name || '').trim();
    if (!newName) return res.status(400).json({ error: 'Folder name is required' });
    const folder = await TrainingFolder.findById(req.params.id);
    if (!folder) return res.status(404).json({ error: 'Folder not found' });
    const duplicate = await TrainingFolder.findOne({
      _id: { $ne: folder._id },
      name: new RegExp(`^${newName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
    });
    if (duplicate) return res.status(409).json({ error: `Folder "${duplicate.name}" already exists` });
    const oldName = folder.name;
    folder.name = newName;
    await folder.save();
    await TrainingMaterial.updateMany({ folder: oldName }, { $set: { folder: newName } });
    res.json(folder);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/training/folders/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    if (!canManageTrainingMaterials(req)) {
      return res.status(403).json({ error: 'Only Head of Department and Manager can delete folders.' });
    }
    const deleted = await TrainingFolder.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Folder not found' });
    await TrainingMaterial.updateMany({ folder: deleted.name }, { $set: { folder: '' } });
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// REAL CCCP (CAMPUS, CORPORATE, PLACEMENT, BILLING, FOLLOW-UPS) API
// ==========================================
// 1. Colleges
// Older records saved 'MOU Signed' / 'In Discussion' — normalise to Signed | Draft | Not Signed
const normaliseMou = (v) => (/signed/i.test(v || '') && !/not/i.test(v || '') ? 'Signed' : /draft/i.test(v || '') ? 'Draft' : 'Not Signed');
const collegeView = (c) => {
  const o = typeof c.toObject === 'function' ? c.toObject() : c;
  return { id: String(o._id), _id: String(o._id), ...o, mouStatus: normaliseMou(o.mouStatus), mou: normaliseMou(o.mouStatus) };
};
// Readable partner codes (CLG-CBE-001 / CMP-HYD-001), unique per prefix
async function nextPartnerCode(Model, prefix, city) {
  const cityCode = (String(city || '').replace(/[^a-z]/gi, '').slice(0, 3) || 'GEN').toUpperCase();
  const base = `${prefix}-${cityCode}-`;
  const taken = new Set((await Model.find({ code: new RegExp(`^${base}`) }).select('code').lean()).map((d) => d.code));
  let n = taken.size + 1;
  while (taken.has(`${base}${String(n).padStart(3, '0')}`)) n += 1;
  return `${base}${String(n).padStart(3, '0')}`;
}

router.get('/cccp/colleges', async (req, res) => {
  try {
    let colleges = await CollegePartner.find().sort({ createdAt: -1 });
    res.json(colleges.map(collegeView));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/cccp/colleges', async (req, res) => {
  try {
    const body = { ...req.body };
    if (!body.name || !String(body.name).trim()) return res.status(400).json({ error: 'College name is required' });
    if (body.mouStatus !== undefined) body.mouStatus = normaliseMou(body.mouStatus);
    if (!body.code) body.code = await nextPartnerCode(CollegePartner, 'CLG', body.city);
    const college = new CollegePartner(body);
    await college.save();
    res.status(201).json(collegeView(college));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/cccp/colleges/:id', async (req, res) => {
  try {
    const body = { ...req.body };
    delete body._id; delete body.id; delete body.mou;
    if (body.mouStatus !== undefined) body.mouStatus = normaliseMou(body.mouStatus);
    const updated = await CollegePartner.findByIdAndUpdate(req.params.id, { $set: body }, { new: true });
    if (!updated) return res.status(404).json({ error: 'College not found' });
    res.json(collegeView(updated));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/cccp/colleges/:id', async (req, res) => {
  try {
    await CollegePartner.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'College removed' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Campus student list → HR lead pool. Rows already in the pool (same phone)
// are skipped; new leads carry source "Campus — <College>".
router.post('/cccp/colleges/:id/handover', async (req, res) => {
  try {
    const college = await CollegePartner.findById(req.params.id);
    if (!college) return res.status(404).json({ error: 'College not found' });
    const rows = Array.isArray(req.body?.students) ? req.body.students : [];
    if (!rows.length) return res.status(400).json({ error: 'Add at least one student' });
    const key = (p) => String(p || '').replace(/\D/g, '').slice(-10);
    const existing = new Set((await StudentLead.find().select('phone').lean()).map((l) => key(l.phone)).filter(Boolean));
    const source = `Campus — ${college.name}`;
    let created = 0;
    const skipped = [];
    for (const r of rows) {
      const fullName = String(r.fullName || r.name || '').trim();
      const k = key(r.phone);
      if (!fullName || k.length < 10) { skipped.push({ name: fullName || '(blank)', reason: 'name or 10-digit phone missing' }); continue; }
      if (existing.has(k)) { skipped.push({ name: fullName, reason: 'already in lead pool' }); continue; }
      await StudentLead.create({
        fullName,
        phone: String(r.phone).trim(),
        email: String(r.email || '').trim(),
        course: String(r.course || '').trim(),
        branch: String(r.branch || req.body.branch || '').trim(),
        location: college.city || '',
        source,
        sourceName: source,
        fetchedBy: req.user?.name || 'CCCP',
        stage: 'new'
      });
      existing.add(k);
      created += 1;
    }
    if (created) {
      college.stage = college.stage === 'MOU Signed' ? college.stage : 'HR Handover Done';
      await college.save();
      await pushNotification({
        audience: 'hr', type: 'campus',
        title: `${created} campus lead${created > 1 ? 's' : ''} from ${college.name}`,
        message: `Handed over by ${req.user?.name || 'CCCP'} · source "${source}" — allocate from the lead pool.`,
        createdBy: req.user?.name || ''
      });
    }
    res.json({ created, skipped, college: collegeView(college) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 2. Corporate Companies
router.get('/cccp/companies', async (req, res) => {
  try {
    let companies = await CorporatePartner.find().sort({ createdAt: -1 }).lean();
    res.json(companies.map((c) => ({ ...c, id: String(c._id) })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/cccp/companies', async (req, res) => {
  try {
    const body = { ...req.body };
    if (!body.name || !String(body.name).trim()) return res.status(400).json({ error: 'Company name is required' });
    if (!body.code) body.code = await nextPartnerCode(CorporatePartner, 'CMP', body.city);
    const company = new CorporatePartner(body);
    await company.save();
    res.status(201).json({ id: company._id.toString(), _id: company._id.toString(), ...company.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/cccp/companies/:id', async (req, res) => {
  try {
    const body = { ...req.body };
    delete body._id; delete body.id;
    const before = await CorporatePartner.findById(req.params.id).select('stage').lean();
    const updated = await CorporatePartner.findByIdAndUpdate(req.params.id, { $set: body }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Corporate partner not found' });
    // Corporate training deal closed → every trainer's bell (Training plans the batch)
    if (updated.stage === 'Training Active' && before?.stage !== 'Training Active') {
      await pushNotification({
        audience: 'trainer', type: 'corporate',
        title: `Corporate training: ${updated.name}`,
        message: [`CCCP closed a corporate training deal${updated.city ? ` (${updated.city})` : ''} — please plan the batch.`, updated.contact && `Contact: ${updated.contact}`, updated.notes].filter(Boolean).join(' · '),
        createdBy: req.user?.name || ''
      });
    }
    res.json({ id: updated._id.toString(), _id: updated._id.toString(), ...updated.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/cccp/companies/:id', async (req, res) => {
  try {
    await CorporatePartner.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Company removed' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 3. Placements
// CCCP placement record status → student pipeline stage (same gates as the
// Student 360 popup). Returns a note when the student can't move yet.
const RECORD_STAGE = [[/join|placed/i, 7], [/select|offer/i, 6], [/interview/i, 5], [/mapped|company/i, 4]];
async function syncStageFromRecord(studentId, status, company = '') {
  const st = await findStudentByAnyId(studentId);
  if (!st) return '';
  const hit = RECORD_STAGE.find(([re]) => re.test(status || ''));
  if (!hit) return '';
  const target = hit[1];
  // Mirror the CCCP outcome on the student record so HR (Placed tab),
  // Leadership and the Student portal read the same status
  const label = target >= 7 ? `Placed${company ? ` — ${company}` : ''}`
    : target === 6 ? `Offer${company ? ` — ${company}` : ''}`
    : target === 5 ? `Interview${company ? ` — ${company}` : ''}`
    : `Mapped${company ? ` — ${company}` : ''}`;
  st.placementStatus = label;
  if (target >= 7) st.statusGroup = 'placed';
  const current = effectiveStage(st);
  if (target <= current) { await st.save(); return ''; }
  // A CCCP record carries the company / interview / offer itself, so the
  // steps in between are implied — only the Talentera gate applies here
  if (autoStage(st) < 3 && current < 4) { await st.save(); return `Student stage not moved. ${blockReason(st, 4)}`; }
  st.placementStage = target;
  await st.save();
  return '';
}

router.get('/cccp/placements', async (req, res) => {
  try {
    let placements = await PlacementRecord.find().sort({ createdAt: -1 }).lean();
    res.json(placements.map((p) => ({ ...p, id: String(p._id) })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/cccp/placements', async (req, res) => {
  try {
    const record = new PlacementRecord(req.body);
    await record.save();
    const stageNote = req.body.studentId ? await syncStageFromRecord(req.body.studentId, record.status || 'Company Mapped', record.company) : '';
    res.status(201).json({ id: record._id.toString(), _id: record._id.toString(), ...record.toObject(), stageNote });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/cccp/placements/:id', async (req, res) => {
  try {
    const updated = await PlacementRecord.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Placement record not found' });
    const stageNote = updated.studentId ? await syncStageFromRecord(updated.studentId, updated.status || 'Interview Scheduled', updated.company) : '';
    res.json({ id: updated._id.toString(), _id: updated._id.toString(), ...updated.toObject(), stageNote });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/cccp/placements/:id', async (req, res) => {
  try {
    await PlacementRecord.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 4. Billing Deals
router.get('/cccp/billing', async (req, res) => {
  try {
    let billing = await BillingDeal.find().sort({ createdAt: -1 }).lean();
    res.json(billing.map((b) => ({ ...b, id: String(b._id) })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/cccp/billing', async (req, res) => {
  try {
    const deal = new BillingDeal(req.body);
    await deal.save();
    res.status(201).json({ id: deal._id.toString(), _id: deal._id.toString(), ...deal.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/cccp/billing/:id', async (req, res) => {
  try {
    const updated = await BillingDeal.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Billing deal not found' });
    res.json({ id: updated._id.toString(), _id: updated._id.toString(), ...updated.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/cccp/billing/:id', async (req, res) => {
  try {
    await BillingDeal.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 5. Follow-ups
router.get('/cccp/followups', async (req, res) => {
  try {
    let followups = await CccpFollowUp.find().sort({ date: 1, time: 1 }).lean();
    res.json(followups.map((f) => ({ ...f, id: String(f._id) })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/cccp/followups', async (req, res) => {
  try {
    const body = { ...req.body };
    if (!body.who || !body.action) return res.status(400).json({ error: 'Who and action are required' });
    const fu = new CccpFollowUp(body);
    await fu.save();
    res.status(201).json({ id: fu._id.toString(), _id: fu._id.toString(), ...fu.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Mark a follow-up done / reschedule it
router.put('/cccp/followups/:id', async (req, res) => {
  try {
    const body = { ...req.body };
    delete body._id; delete body.id;
    const updated = await CccpFollowUp.findByIdAndUpdate(req.params.id, { $set: body }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Follow-up not found' });
    res.json({ id: updated._id.toString(), _id: updated._id.toString(), ...updated.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/cccp/followups/:id', async (req, res) => {
  try {
    await CccpFollowUp.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// REAL MARKETING (CAMPAIGNS, CREATIVES, SOURCES) API
// ==========================================
// ==========================================
// MARKETING — campaigns, creatives, content calendar, branch lead demand
// and lead-source tracking. Lead / admission / revenue figures are always
// counted from StudentLead and Student; only spend & budget are typed in.
// ==========================================
const campaignView = (c, leads, revenueByLead) => {
  const o = typeof c.toObject === 'function' ? c.toObject() : c;
  const mine = leads.filter((l) => (l.campaignCode && l.campaignCode === o.code) || (!l.campaignCode && l.sourceName && l.sourceName === o.name));
  const admitted = mine.filter((l) => l.stage === 'admitted');
  const revenue = admitted.reduce((s, l) => s + (revenueByLead.get(String(l._id)) || 0), 0);
  const spent = Number(o.spent) || 0;
  const cpl = mine.length && spent ? Math.round(spent / mine.length) : null;
  const monthStart = monthStartIST();
  const spentThisMonth = (o.spendLog || []).filter((e) => new Date(e.at) >= monthStart).reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const leadsThisMonth = mine.filter((l) => new Date(l.createdAt) >= monthStart).length;
  return {
    id: String(o._id),
    _id: String(o._id),
    ...o,
    leads: mine.length,
    admissions: admitted.length,
    revenue,
    cpl,
    spentThisMonth,
    leadsThisMonth,
    cplThisMonth: leadsThisMonth && spentThisMonth ? Math.round(spentThisMonth / leadsThisMonth) : null,
    costPerAdmission: admitted.length && spent ? Math.round(spent / admitted.length) : null,
    roi: spent ? `${Math.round(((revenue - spent) / spent) * 100)}%` : null,
    overTargetCpl: Boolean(cpl && o.targetCpl && cpl > o.targetCpl)
  };
};

// Fees collected from each admitted lead (Student.leadId → paidAmount)
async function revenueByLeadId() {
  const students = await Student.find({ leadId: { $nin: ['', null] } }).select('leadId paidAmount').lean();
  return new Map(students.map((s) => [String(s.leadId), Number(s.paidAmount) || 0]));
}
const LEAD_FIELDS_FOR_MARKETING = 'campaignCode sourceName source stage phone branch course callCount createdAt';

router.get('/marketing/campaigns', async (req, res) => {
  try {
    const [campaigns, leads, revenue] = await Promise.all([
      MarketingCampaign.find().sort({ createdAt: -1 }),
      StudentLead.find().select(LEAD_FIELDS_FOR_MARKETING).lean(),
      revenueByLeadId()
    ]);
    res.json(campaigns.map((c) => campaignView(c, leads, revenue)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Only planning inputs are editable — results are computed
const CAMPAIGN_FIELDS = ['code', 'name', 'status', 'channel', 'branch', 'course', 'dailyBudget', 'spent', 'budget', 'targetCpl', 'ctr'];
const pickCampaign = (body = {}) => Object.fromEntries(Object.entries(body).filter(([k]) => CAMPAIGN_FIELDS.includes(k)));

router.post('/marketing/campaigns', async (req, res) => {
  try {
    const data = pickCampaign(req.body);
    if (!data.name) return res.status(400).json({ error: 'Campaign name is required' });
    if (!data.code) data.code = `CAM-TF-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase()}`;
    if (Number(data.spent) > 0) data.spendLog = [{ at: new Date(), amount: Number(data.spent), by: req.user?.name || '' }];
    const campaign = await MarketingCampaign.create(data);
    res.status(201).json(campaignView(campaign, [], new Map()));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/marketing/campaigns/:id', async (req, res) => {
  try {
    const data = pickCampaign(req.body);
    const before = await MarketingCampaign.findById(req.params.id).select('spent').lean();
    if (!before) return res.status(404).json({ error: 'Campaign not found' });
    const update = { $set: data };
    if (data.spent !== undefined) {
      const delta = (Number(data.spent) || 0) - (Number(before.spent) || 0);
      if (delta) update.$push = { spendLog: { at: new Date(), amount: delta, by: req.user?.name || '' } };
    }
    const updated = await MarketingCampaign.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!updated) return res.status(404).json({ error: 'Campaign not found' });
    const [leads, revenue] = await Promise.all([StudentLead.find().select(LEAD_FIELDS_FOR_MARKETING).lean(), revenueByLeadId()]);
    res.json(campaignView(updated, leads, revenue));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/marketing/campaigns/:id', async (req, res) => {
  try {
    await MarketingCampaign.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/marketing/creatives', async (req, res) => {
  try {
    let creatives = await MarketingCreative.find().sort({ createdAt: -1 }).lean();
    res.json(creatives.map((c) => ({ ...c, id: String(c._id) })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// A submitted creative goes to Leadership's Marketing approvals; the decision
// there updates the creative (see applyApprovalDecision)
router.post('/marketing/creatives', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.code) payload.code = `CR-TF-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase()}`;
    if (!payload.author) payload.author = req.user?.name || '';
    payload.status = 'Submitted';
    const creative = new MarketingCreative(payload);
    await creative.save();
    try {
      await Approval.create({
        title: `${creative.format}: ${creative.title}`,
        description: [creative.campaignCode && `Campaign ${creative.campaignCode}`, creative.branch, creative.specs].filter(Boolean).join(' · '),
        kind: 'Creative Release',
        priority: ['low', 'medium', 'high'].includes(creative.priority) ? creative.priority : 'medium',
        departmentCode: 'MKT',
        branchName: creative.branch || 'All Branches',
        requestedBy: creative.author || 'Marketing Team',
        refType: 'creative',
        refId: String(creative._id)
      });
    } catch (appErr) {
      console.warn('Could not create leadership approval for creative:', appErr.message);
    }
    res.status(201).json({ id: creative._id.toString(), _id: creative._id.toString(), ...creative.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Marketing's own decision on a creative closes the matching Leadership approval
const APPROVAL_BY_CREATIVE_STATUS = { Approved: 'approved', 'Needs Correction': 'rejected', Submitted: 'pending' };
router.put('/marketing/creatives/:id', async (req, res) => {
  try {
    const updated = await MarketingCreative.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Creative not found' });
    const decision = APPROVAL_BY_CREATIVE_STATUS[updated.status];
    if (decision && req.body?.status) {
      await Approval.updateMany(
        { refType: 'creative', refId: String(updated._id) },
        decision === 'pending'
          ? { status: 'pending', decidedBy: '', decidedAt: null }
          : { status: decision, decidedBy: req.user?.name || '', decidedAt: new Date() }
      );
    }
    res.json({ id: updated._id.toString(), _id: updated._id.toString(), ...updated.toObject() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/marketing/creatives/:id', async (req, res) => {
  try {
    await MarketingCreative.findByIdAndDelete(req.params.id);
    await Approval.deleteMany({ refType: 'creative', refId: req.params.id, status: 'pending' });
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Content calendar
const CONTENT_FIELDS = ['title', 'channel', 'category', 'dueDate', 'author', 'status', 'description', 'format', 'targetBranch', 'caption'];
const pickContent = (body = {}) => Object.fromEntries(Object.entries(body).filter(([k]) => CONTENT_FIELDS.includes(k)));

router.get('/marketing/content', async (req, res) => {
  try {
    res.json(await ContentPiece.find().sort({ dueDate: 1, createdAt: -1 }).lean());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/marketing/content', async (req, res) => {
  try {
    const data = pickContent(req.body);
    if (!data.title) return res.status(400).json({ error: 'Title is required' });
    const created = await ContentPiece.create({
      ...data,
      code: `CNT-TF-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase()}`,
      author: data.author || req.user?.name || '',
      createdBy: req.user?.name || ''
    });
    res.status(201).json(created);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/marketing/content/:id', async (req, res) => {
  try {
    const updated = await ContentPiece.findByIdAndUpdate(req.params.id, { $set: pickContent(req.body) }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Content item not found' });
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/marketing/content/:id', async (req, res) => {
  try {
    await ContentPiece.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Branch lead demand — delivered = leads for that branch & course created
// since the request was raised
const DEMAND_FIELDS = ['branch', 'course', 'targetLeads', 'priority', 'requester', 'language', 'deadline', 'status', 'campaignCode', 'notes'];
const pickDemand = (body = {}) => Object.fromEntries(Object.entries(body).filter(([k]) => DEMAND_FIELDS.includes(k)));
const courseKeyOf = (v) => String(v || '').toLowerCase().split(/[\s—–-]/)[0];

async function demandViews(demands) {
  const [leads, branches] = await Promise.all([StudentLead.find().select('branch course createdAt campaignCode').lean(), branchList()]);
  return demands.map((d) => {
    const o = typeof d.toObject === 'function' ? d.toObject() : d;
    const target = matchBranch(o.branch, branches);
    const since = new Date(o.createdAt || 0);
    const delivered = leads.filter((l) => {
      if (new Date(l.createdAt) < since) return false;
      if (o.campaignCode && l.campaignCode === o.campaignCode) return true;
      const lb = matchBranch(l.branch, branches);
      const sameBranch = target ? lb && String(lb._id) === String(target._id) : String(l.branch || '').toLowerCase().includes(String(o.branch || '').toLowerCase());
      return sameBranch && (!o.course || courseKeyOf(l.course) === courseKeyOf(o.course));
    }).length;
    return { ...o, id: String(o._id), deliveredLeads: delivered, gap: Math.max(0, (o.targetLeads || 0) - delivered) };
  });
}

router.get('/marketing/demands', async (req, res) => {
  try {
    res.json(await demandViews(await BranchLeadDemand.find().sort({ createdAt: -1 })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/marketing/demands', async (req, res) => {
  try {
    const data = pickDemand(req.body);
    if (!data.branch || !(Number(data.targetLeads) > 0)) return res.status(400).json({ error: 'Branch and a target above 0 are required' });
    const created = await BranchLeadDemand.create({ ...data, requester: data.requester || req.user?.name || '' });
    await pushNotification({
      audience: 'marketing', type: 'demand',
      title: `Lead request: ${created.branch} needs ${created.targetLeads} ${created.course || ''} leads`.trim(),
      message: [created.requester && `Raised by ${created.requester}`, created.deadline && `deadline ${created.deadline}`, created.notes].filter(Boolean).join(' · '),
      createdBy: created.requester || ''
    });
    res.status(201).json((await demandViews([created]))[0]);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/marketing/demands/:id', async (req, res) => {
  try {
    const updated = await BranchLeadDemand.findByIdAndUpdate(req.params.id, { $set: pickDemand(req.body) }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Demand not found' });
    res.json((await demandViews([updated]))[0]);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/marketing/demands/:id', async (req, res) => {
  try {
    await BranchLeadDemand.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Lead sources: volume, duplicates and funnel per source, from StudentLead.
// CPL is shown only where a campaign with recorded spend owns the leads.
router.get('/marketing/sources', async (req, res) => {
  try {
    const [leads, campaigns] = await Promise.all([
      StudentLead.find().select(LEAD_FIELDS_FOR_MARKETING).lean(),
      MarketingCampaign.find().select('code name spent').lean()
    ]);
    const phoneKey = (p) => String(p || '').replace(/\D/g, '').slice(-10);
    const phoneCount = new Map();
    leads.forEach((l) => { const k = phoneKey(l.phone); if (k) phoneCount.set(k, (phoneCount.get(k) || 0) + 1); });

    const map = new Map();
    for (const l of leads) {
      const src = l.sourceName || l.source || 'Unspecified';
      if (!map.has(src)) map.set(src, { source: src, leads: 0, dup: 0, connected: 0, demos: 0, adm: 0, campaignCodes: new Set() });
      const row = map.get(src);
      row.leads += 1;
      if ((phoneCount.get(phoneKey(l.phone)) || 0) > 1) row.dup += 1;
      if (l.stage !== 'new' || (l.callCount || 0) > 0) row.connected += 1;
      if (funnelIdx(l.stage) >= funnelIdx('demo_booked')) row.demos += 1;
      if (l.stage === 'admitted') row.adm += 1;
      if (l.campaignCode) row.campaignCodes.add(l.campaignCode);
    }

    const rows = [...map.values()].map(({ campaignCodes, ...r }) => {
      const spend = campaigns
        .filter((c) => campaignCodes.has(c.code) || c.name === r.source)
        .reduce((s, c) => s + (Number(c.spent) || 0), 0);
      const admRate = r.leads ? r.adm / r.leads : 0;
      const demoRate = r.leads ? r.demos / r.leads : 0;
      const quality = r.leads < 5 ? 'Too few leads'
        : admRate >= 0.05 || demoRate >= 0.25 ? 'High Quality'
        : r.connected / r.leads >= 0.5 ? 'Medium Quality' : 'Low Quality';
      return {
        ...r,
        valid: r.leads - r.dup,
        dupHighlight: r.leads > 0 && r.dup / r.leads > 0.1,
        spend,
        cpl: spend && r.leads ? `₹${Math.round(spend / r.leads).toLocaleString('en-IN')}` : '—',
        quality,
        qualityClass: quality === 'High Quality' ? 'bg-[#ecfdf5] text-[#059669] border border-[#a7f3d0]'
          : quality === 'Medium Quality' ? 'bg-[#fffbeb] text-[#b45309] border border-[#fef3c7]'
          : quality === 'Low Quality' ? 'bg-[#fef2f2] text-[#dc2626] border border-[#fee2e2]'
          : 'bg-slate-100 text-slate-500 border border-slate-200'
      };
    }).sort((a, b) => b.leads - a.leads);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ==========================================
// SHARED SETTINGS & SOP HUB
// ==========================================
// Org-wide settings read by several dashboards (e.g. Admin's incentive policy
// drives HR's target banner)
const SETTING_KEYS = ['incentive_policy', 'hr_google_sheets'];
router.get('/settings/:key', async (req, res) => {
  try {
    if (!SETTING_KEYS.includes(req.params.key)) return res.status(404).json({ error: 'Unknown setting' });
    const doc = await AppSetting.findOne({ key: req.params.key }).lean();
    res.json({ key: req.params.key, value: doc?.value ?? null, updatedBy: doc?.updatedBy || '', updatedAt: doc?.updatedAt || null });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Google Sheet links: Department Head, Branch Head or Admin only (others view)
const canEditHrSheets = (req) => {
  const role = String(req.user?.role || '');
  const dept = String(req.user?.department || '').toLowerCase();
  if (['admin', 'leadership'].includes(dept) || /admin/i.test(role)) return true;
  if (isDeptHeadRole(role)) return true;
  // HR Department Head (not an HR Team Lead)
  if (/\bhead\b|\bhod\b/i.test(role) && !/team\s*lead|\btl\b/i.test(role)) return true;
  return role === 'Branch Manager' || BRANCH_ROLE_RX.test(role) || Boolean(req.user?.isBranchManager);
};

router.put('/settings/:key', async (req, res) => {
  try {
    if (!SETTING_KEYS.includes(req.params.key)) return res.status(404).json({ error: 'Unknown setting' });
    if (req.params.key === 'hr_google_sheets' && !canEditHrSheets(req)) {
      return res.status(403).json({ error: 'Only the Department Head or Branch Head can change the Google Sheet.' });
    }
    const doc = await AppSetting.findOneAndUpdate(
      { key: req.params.key },
      { $set: { value: req.body?.value ?? null, updatedBy: req.user?.name || '' } },
      { upsert: true, new: true }
    );
    res.json({ key: doc.key, value: doc.value, updatedBy: doc.updatedBy, updatedAt: doc.updatedAt });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// GOOGLE SHEET → LEADS IMPORT
// ==========================================
// Reads a Google Sheet as CSV (the sheet must be shared "Anyone with the link
// can view") and hands it back as clean tab-separated text, one row per line,
// so the dashboard can run it through the same parser as Bulk Upload.
// Only docs.google.com sheet IDs are accepted — the server builds the URL itself.
function csvToRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

router.get('/hr/google-sheet/rows', async (req, res) => {
  try {
    const raw = String(req.query.url || '');
    const idMatch = raw.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!idMatch) return res.status(400).json({ error: 'Not a Google Sheets link' });
    const gid = (raw.match(/[#&?]gid=(\d+)/) || [])[1] || String(req.query.gid || '').replace(/\D/g, '');
    const exportUrl = `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let resp;
    try {
      resp = await fetch(exportUrl, { redirect: 'follow', signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    const type = resp.headers.get('content-type') || '';
    if (!resp.ok || /text\/html/i.test(type)) {
      return res.status(403).json({
        error: 'Could not read the sheet. In Google Sheets click Share → General access → "Anyone with the link" (Viewer), then try again.'
      });
    }
    const text = await resp.text();
    const rows = csvToRows(text)
      .map((r) => r.map((c) => String(c || '').replace(/[\t\r\n]+/g, ' ').trim()))
      .filter((r) => r.some((c) => c !== ''));
    res.json({ rowCount: Math.max(0, rows.length - 1), tsv: rows.map((r) => r.join('\t')).join('\n') });
  } catch (e) {
    res.status(500).json({ error: e.name === 'AbortError' ? 'Google Sheets took too long to respond' : e.message });
  }
});

const SOP_FIELDS = ['department', 'title', 'subtitle', 'category', 'content'];
const pickSop = (body = {}) => Object.fromEntries(Object.entries(body).filter(([k]) => SOP_FIELDS.includes(k)));

router.get('/sops', async (req, res) => {
  try {
    const query = req.query.department ? { department: new RegExp(`^${escapeRegex(req.query.department)}$`, 'i') } : {};
    res.json(await SopDocument.find(query).sort({ category: 1, title: 1 }).lean());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/sops', async (req, res) => {
  try {
    const data = pickSop(req.body);
    if (!data.title) return res.status(400).json({ error: 'Title is required' });
    res.status(201).json(await SopDocument.create({ ...data, version: 1, updatedBy: req.user?.name || '' }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Every edit bumps the version
router.put('/sops/:id', async (req, res) => {
  try {
    const updated = await SopDocument.findByIdAndUpdate(
      req.params.id,
      { $set: { ...pickSop(req.body), updatedBy: req.user?.name || '' }, $inc: { version: 1 } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'SOP not found' });
    res.json(updated);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/sops/:id', async (req, res) => {
  try {
    await SopDocument.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Send an SOP to every staff member of its department (their notification bell)
router.post('/sops/:id/assign', async (req, res) => {
  try {
    const sop = await SopDocument.findById(req.params.id);
    if (!sop) return res.status(404).json({ error: 'SOP not found' });
    const audience = AUDIENCE_BY_DEPT_CODE[sop.department];
    if (!audience) return res.status(400).json({ error: 'This department has no notification inbox yet' });
    await pushNotification({
      audience, type: 'sop',
      title: `SOP: ${sop.title} (v${sop.version})`,
      message: `${sop.subtitle ? `${sop.subtitle} — ` : ''}${String(sop.content || '').replace(/\s+/g, ' ').slice(0, 400)}`,
      createdBy: req.user?.name || ''
    });
    res.json({ success: true, audience });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------------- Zoom (Meeting SDK signature + per-demo meetings) ----------------
function signZoom(meetingNumber, role = 0) {
  const { ZOOM_SDK_KEY, ZOOM_SDK_SECRET } = process.env;
  if (!ZOOM_SDK_KEY || !ZOOM_SDK_SECRET) throw new Error('ZOOM_SDK_KEY / ZOOM_SDK_SECRET not set on server');
  const iat = Math.floor(Date.now() / 1000) - 30;
  const exp = iat + 60 * 60 * 2;
  const cleanMn = String(meetingNumber || '').replace(/\D/g, '');
  const mnVal = Number(cleanMn) || cleanMn;
  const signature = jwt.sign(
    { 
      appKey: ZOOM_SDK_KEY, 
      sdkKey: ZOOM_SDK_KEY, 
      mn: mnVal, 
      role: Number(role) || 0, 
      iat, 
      exp, 
      tokenExp: exp 
    },
    ZOOM_SDK_SECRET,
    { algorithm: 'HS256', header: { alg: 'HS256', typ: 'JWT' } }
  );
  return { signature, appKey: ZOOM_SDK_KEY, sdkKey: ZOOM_SDK_KEY };
}

// Server-to-Server OAuth token (needed to create meetings / fetch host ZAK) — cached ~55 min
let zoomTokenCache = { token: '', exp: 0 };
async function zoomApiToken() {
  const { ZOOM_ACCOUNT_ID, ZOOM_S2S_CLIENT_ID, ZOOM_S2S_CLIENT_SECRET } = process.env;
  if (!ZOOM_ACCOUNT_ID || !ZOOM_S2S_CLIENT_ID || !ZOOM_S2S_CLIENT_SECRET) {
    const err = new Error('Zoom API not configured: set ZOOM_ACCOUNT_ID, ZOOM_S2S_CLIENT_ID, ZOOM_S2S_CLIENT_SECRET in server/.env');
    err.status = 501;
    throw err;
  }
  if (zoomTokenCache.token && Date.now() < zoomTokenCache.exp) return zoomTokenCache.token;
  const basic = Buffer.from(`${ZOOM_S2S_CLIENT_ID}:${ZOOM_S2S_CLIENT_SECRET}`).toString('base64');
  const r = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${ZOOM_ACCOUNT_ID}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}` }
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.reason || d.message || 'Zoom auth failed');
  zoomTokenCache = { token: d.access_token, exp: Date.now() + Math.max(60, (d.expires_in || 3600) - 300) * 1000 };
  return d.access_token;
}

async function zoomApi(path, { method = 'GET', body } = {}) {
  const token = await zoomApiToken();
  const r = await fetch(`https://api.zoom.us/v2${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

const sharedZoomHost = () => String(process.env.ZOOM_HOST_EMAIL || '').trim().toLowerCase();

// Each trainer hosts on their OWN Zoom user (Trainer.zoomEmail). Zoom lets one
// user host only one live meeting at a time — a single shared host is what
// causes "Already has other meetings in progress" when two demos overlap.
async function trainerZoomHost(demo) {
  let t = null;
  if (demo.trainerId) t = await Trainer.findOne({ trainerId: demo.trainerId }).lean();
  if (!t?.zoomEmail && demo.trainer) t = await Trainer.findOne({ trainerName: demo.trainer }).lean();
  const host = String(t?.zoomEmail || sharedZoomHost() || 'me').trim().toLowerCase();
  return host;
}

// Create a fresh Zoom meeting for the demo under the given host user
async function createDemoZoomMeeting(demo, host) {
  const hosts = [];
  if (host) hosts.push(host);
  const shared = sharedZoomHost();
  if (shared && !hosts.includes(shared)) hosts.push(shared);
  if (!hosts.includes('me')) hosts.push('me');

  const body = {
    topic: `Demo Class – ${demo.course} – ${demo.candidateName}`,
    type: 2,
    duration: 45,
    timezone: 'Asia/Kolkata',
    settings: {
      join_before_host: true,
      jbh_time: 0,
      waiting_room: false,
      meeting_authentication: false,
      host_video: true,
      participant_video: true
    }
  };
  const start = demoStartTime(demo);
  if (start) body.start_time = start;

  let lastError = null;
  for (const h of hosts) {
    const r = await zoomApi(`/users/${encodeURIComponent(h)}/meetings`, { method: 'POST', body });
    if (r.ok && r.data?.id) {
      demo.link = r.data.join_url;
      demo.zoomMeetingId = String(r.data.id);
      demo.zoomHostEmail = h;
      await demo.save();
      return demo;
    }
    const msg = r.data?.message || `Zoom meeting creation failed for ${h}`;
    lastError = new Error(msg);
    if (r.data?.code === 1001 || msg.toLowerCase().includes('user does not exist')) {
      console.warn(`[zoom-demo] Host '${h}' does not exist in Zoom Account, trying fallback candidate host...`);
      continue;
    }
  }

  const err = new Error(lastError?.message || `Zoom meeting creation failed for ${host}`);
  err.status = 502;
  throw err;
}

// Per-demo lock: concurrent join requests share one creation instead of each making a meeting
const zoomCreateLocks = new Map();
async function createOnce(demo, host) {
  const key = String(demo._id);
  if (!zoomCreateLocks.has(key)) {
    zoomCreateLocks.set(key, (async () => {
      const fresh = await Demo.findById(demo._id);
      if (fresh?.zoomMeetingId && String(fresh.zoomHostEmail || '').toLowerCase() === host && fresh.zoomMeetingId !== demo.zoomMeetingId) return fresh;
      return createDemoZoomMeeting(fresh || demo, host);
    })().finally(() => setTimeout(() => zoomCreateLocks.delete(key), 5000)));
  }
  const d = await zoomCreateLocks.get(key);
  Object.assign(demo, { link: d.link, zoomMeetingId: d.zoomMeetingId, zoomHostEmail: d.zoomHostEmail });
  return demo;
}

// Meetings currently LIVE on this host → { ids, error }
async function liveMeetings(host) {
  try {
    const r = await zoomApi(`/users/${encodeURIComponent(host)}/meetings?type=live&page_size=30`);
    if (!r.ok) return { ids: [], error: `${r.status} ${r.data.message || 'live list failed'}` };
    return { ids: (r.data.meetings || []).map(m => String(m.id)), error: '' };
  } catch (e) { return { ids: [], error: e.message }; }
}

async function endZoomMeeting(meetingId) {
  try { await zoomApi(`/meetings/${meetingId}/status`, { method: 'PUT', body: { action: 'end' } }); } catch (_) {}
}

// ---- Concurrent classes: never let one trainer's start end another's call ----
// Zoom limits LIVE meetings per Zoom USER (1, or 2 on Business+ plans), not
// per account. So every trainer needs their own licensed Zoom user
// (Trainer.zoomEmail); trainers without one are given a free host from
// ZOOM_HOST_POOL (comma-separated licensed users), then ZOOM_HOST_EMAIL.
const zoomHostPool = () => String(process.env.ZOOM_HOST_POOL || '')
  .split(/[\s,;]+/).map((h) => h.trim().toLowerCase()).filter(Boolean);
const zoomMeetingsPerHost = () => Math.max(1, Number(process.env.ZOOM_MEETINGS_PER_HOST) || 1);

// Allocation runs one at a time on this server, so two trainers pressing
// "Start" together can't both be handed the same free host.
let zoomAllocChain = Promise.resolve();
function withZoomAllocLock(fn) {
  const run = zoomAllocChain.then(fn, fn);
  zoomAllocChain = run.catch(() => {});
  return run;
}

const sameTrainer = (rec, me) => {
  if (!rec) return false;
  const id = String(rec.trainerId || '').trim();
  if (id && me.trainerId) return id === me.trainerId;
  const name = String(rec.trainerName || rec.trainer || '').trim().toLowerCase();
  return Boolean(name && me.trainerName && name === me.trainerName);
};

// Who is using a Zoom user right now.
//   others    — meeting ids of OTHER trainers' live classes / demos (never end these)
//   mineStale — this trainer's own left-over meetings (safe to end)
//   unknown   — live on Zoom but not created by this app (someone started it by hand)
async function zoomHostUsage(host, me, { exceptSessionId } = {}) {
  const others = new Set();
  const mineStale = [];
  const unknown = [];
  // Classes already given this host but not started in Zoom yet still count
  const assigned = await LiveClassSession.find({ isLive: true, zoomHostEmail: host, meetingSource: 'zoom_api' })
    .select('trainerId trainerName zoomMeetingId isLive startedAt').lean();
  for (const c of assigned) {
    if (exceptSessionId && String(c._id) === String(exceptSessionId)) continue;
    if (isSessionLive(c) && !sameTrainer(c, me)) others.add(String(c.zoomMeetingId));
  }
  const live = await liveMeetings(host);
  if (live.ids.length) {
    const [classes, demos] = await Promise.all([
      LiveClassSession.find({ zoomMeetingId: { $in: live.ids } }).select('trainerId trainerName zoomMeetingId isLive startedAt').lean(),
      Demo.find({ zoomMeetingId: { $in: live.ids } }).select('trainerId trainer zoomMeetingId').lean()
    ]);
    for (const id of live.ids) {
      const c = classes.find((x) => String(x.zoomMeetingId) === id);
      const ds = demos.filter((x) => String(x.zoomMeetingId) === id);
      if (exceptSessionId && c && String(c._id) === String(exceptSessionId)) continue;
      if (c && isSessionLive(c) && !sameTrainer(c, me)) others.add(id);
      else if (ds.some((d) => !sameTrainer(d, me))) others.add(id);
      else if (c || ds.length) { if (!others.has(id)) mineStale.push(id); }
      else unknown.push(id);
    }
  }
  return { others, mineStale, unknown, listError: live.error };
}

// Meeting ids that must never be force-ended: every class that is live now,
// plus other trainers' demos. Used before cleaning up a trainer's Zoom user.
async function protectedZoomIds(ids, me) {
  if (!ids.length) return new Set();
  const [classes, demos] = await Promise.all([
    LiveClassSession.find({ zoomMeetingId: { $in: ids } }).select('trainerId trainerName zoomMeetingId isLive startedAt').lean(),
    Demo.find({ zoomMeetingId: { $in: ids } }).select('trainerId trainer zoomMeetingId').lean()
  ]);
  const out = new Set();
  classes.forEach((c) => { if (isSessionLive(c)) out.add(String(c.zoomMeetingId)); });
  demos.forEach((d) => { if (!sameTrainer(d, me)) out.add(String(d.zoomMeetingId)); });
  return out;
}

// Parse "Today 17:00" / "4:00 PM" + preferredDate into a Zoom start_time (IST). Returns undefined if unclear/past.
function demoStartTime(demo) {
  const m = String(demo.time || demo.timeSlot || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m || !demo.preferredDate) return undefined;
  let h = parseInt(m[1], 10);
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  const local = `${demo.preferredDate}T${String(h).padStart(2, '0')}:${m[2]}:00`;
  const t = new Date(`${local}+05:30`);
  return isNaN(t) || t < new Date() ? undefined : local;
}

router.post('/zoom-signature', (req, res) => {
  const { meetingNumber, role = 0 } = req.body || {};
  if (!meetingNumber) return res.status(400).json({ error: 'meetingNumber required' });
  try { res.json(signZoom(meetingNumber, role)); } catch (e) { res.status(500).json({ error: e.message }); }
});

// Create or reuse a shared Zoom meeting for a group demo session (hosted by that demo's trainer)
// Manual meeting link (e.g. a Google Meet link the trainer pastes in) for a
// group demo session. One link covers everyone booked at the same trainer +
// date + time slot — the same group-session sharing the Zoom flow below does —
// so students join that external Meet directly while the trainer still runs
// attendance/outcomes entirely from this dashboard.
router.put('/demos/:id/meeting-link', async (req, res) => {
  try {
    const demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    const link = String(req.body?.link || '').trim();
    if (!link) return res.status(400).json({ error: 'A meeting link is required' });
    if (!/^https?:\/\//i.test(link)) {
      return res.status(400).json({ error: 'Enter a valid meeting link starting with http:// or https://' });
    }

    demo.link = link;
    demo.meetingProvider = 'google_meet';
    // The old Zoom meeting (if any) no longer applies once a manual link takes over.
    demo.zoomMeetingId = '';
    demo.zoomHostEmail = '';
    await demo.save();

    if (demo.trainerId && demo.preferredDate && demo.timeSlot) {
      await Demo.updateMany(
        { trainerId: demo.trainerId, preferredDate: demo.preferredDate, timeSlot: demo.timeSlot, _id: { $ne: demo._id } },
        { $set: { link, meetingProvider: 'google_meet', zoomMeetingId: '', zoomHostEmail: '' } }
      ).catch(() => {});
    }

    res.json(demo);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// DEMO CLASSROOM (LiveKit) — no-login join links for demo candidates
//   Each candidate gets /join/demo/<joinCode>: opens on a phone or lab PC,
//   waits until the trainer starts, then joins the shared group-session room.
// ==========================================
const DEMO_LIVE_HOURS = 4;
const JOIN_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const demoClassroomLive = (d) => Boolean(d?.classroomLiveAt && (Date.now() - new Date(d.classroomLiveAt).getTime()) < DEMO_LIVE_HOURS * 36e5);

async function uniqueDemoJoinCode() {
  for (let i = 0; i < 8; i++) {
    let code = '';
    for (let k = 0; k < 10; k++) code += JOIN_CODE_CHARS[cryptoRandomInt(JOIN_CODE_CHARS.length)];
    if (!(await Demo.exists({ joinCode: code }))) return code;
  }
  throw new Error('Could not generate a join link, please try again');
}

// Base URL of the web app for links sent to candidates
function publicAppBase(req) {
  const clean = (u) => String(u || '').trim().replace(/\/+$/, '');
  if (process.env.PUBLIC_APP_URL) return clean(process.env.PUBLIC_APP_URL);
  const origin = clean(req.get('origin') || (() => { try { return new URL(req.get('referer')).origin; } catch (_) { return ''; } })());
  if (/^https?:\/\//i.test(origin)) return origin;
  const first = String(process.env.CLIENT_URL || '').split(',').map(clean).find((u) => /^https?:\/\//i.test(u));
  return first || '';
}

// Gives every candidate in the demo's group session (same trainer, date and
// slot) the shared room and their own join code / link.
async function ensureDemoClassroom(demo, base) {
  const sibs = (demo.trainerId && demo.preferredDate && demo.timeSlot)
    ? await Demo.find({ trainerId: demo.trainerId, preferredDate: demo.preferredDate, timeSlot: demo.timeSlot })
    : [];
  if (!sibs.some((d) => String(d._id) === String(demo._id))) sibs.push(demo);
  const room = demo.demoRoom || (sibs.find((d) => d.demoRoom) || {}).demoRoom || `tf-demo-${demo._id}`;
  for (const d of sibs) {
    const set = {};
    if (d.demoRoom !== room) set.demoRoom = room;
    const joinCode = d.joinCode || await uniqueDemoJoinCode();
    if (!d.joinCode) set.joinCode = joinCode;
    const link = `${base}/join/demo/${joinCode}`;
    if (d.meetingProvider !== 'livekit') Object.assign(set, { meetingProvider: 'livekit', zoomMeetingId: '', zoomHostEmail: '' });
    if (d.link !== link && (base || d.meetingProvider !== 'livekit')) set.link = link;
    if (Object.keys(set).length) {
      await Demo.updateOne({ _id: d._id }, { $set: set });
      Object.assign(d, set);
    }
  }
  return sibs.find((d) => String(d._id) === String(demo._id)) || demo;
}

// Trainer joins (and opens) the demo classroom as host
router.get('/demos/:id/classroom-join', async (req, res) => {
  try {
    if (!livekitConfigured()) return res.status(503).json({ error: LIVEKIT_NOT_CONFIGURED });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid demo' });
    let demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    const joinBase = publicAppBase(req);
    const staleLink = joinBase && demo.link && !String(demo.link).startsWith(joinBase + '/');
    if (demo.meetingProvider !== 'livekit' || !demo.demoRoom || !demo.joinCode || staleLink) demo = await ensureDemoClassroom(demo, joinBase);
    await Demo.updateMany({ demoRoom: demo.demoRoom }, { $set: { classroomLiveAt: new Date() } });
    const token = livekitToken({
      room: demo.demoRoom,
      identity: `trainer-${demo.trainerId || req.user?.id || 'demo'}`,
      name: req.user?.name || demo.trainer || 'Trainer',
      host: true,
      metadata: { demoRoom: demo.demoRoom }
    });
    res.json({ provider: 'livekit', serverUrl: livekitUrl(), token, roomName: demo.demoRoom });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// PUBLIC — what the candidate's join page shows (no login)
router.get('/public/demo/:code', async (req, res) => {
  try {
    const demo = await Demo.findOne({ joinCode: String(req.params.code) })
      .select('candidateName course trainer preferredDate timeSlot time language status classroomLiveAt demoRoom').lean();
    if (!demo) return res.status(404).json({ error: 'This demo link is not valid. Please ask your counsellor for a new link.' });
    res.json({
      candidateName: demo.candidateName,
      course: demo.course,
      trainer: demo.trainer,
      preferredDate: demo.preferredDate,
      timeSlot: demo.timeSlot || demo.time || '',
      language: demo.language || '',
      isLive: Boolean(demo.demoRoom) && demoClassroomLive(demo)
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PUBLIC — candidate joins the live demo (only once the trainer has started it)
router.post('/public/demo/:code/join', async (req, res) => {
  try {
    if (!livekitConfigured()) return res.status(503).json({ error: 'The classroom is temporarily unavailable. Please contact your counsellor.' });
    const demo = await Demo.findOne({ joinCode: String(req.params.code) });
    if (!demo) return res.status(404).json({ error: 'This demo link is not valid. Please ask your counsellor for a new link.' });
    if (!demo.demoRoom || !demoClassroomLive(demo)) {
      return res.status(409).json({ error: 'Your trainer has not started the demo yet. Keep this page open — it will let you in as soon as it starts.', waiting: true });
    }
    if (!demo.classroomJoinedAt) await Demo.updateOne({ _id: demo._id }, { $set: { classroomJoinedAt: new Date() } });
    const token = livekitToken({
      room: demo.demoRoom,
      identity: `demo-${demo._id}`,
      name: demo.candidateName || 'Candidate',
      host: false,
      metadata: { demoId: demo._id.toString() }
    });
    res.json({ provider: 'livekit', serverUrl: livekitUrl(), token, roomName: demo.demoRoom });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/demos/:id/zoom-meeting', async (req, res) => {
  try {
    const demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    // Demos now run in the ThoughtFlows Live Classroom (unless the trainer chose Google Meet)
    if (livekitConfigured() && demo.meetingProvider !== 'google_meet') {
      return res.json(await ensureDemoClassroom(demo, publicAppBase(req)));
    }
    if (demo.zoomMeetingId && demo.link) return res.json(demo);

    if (!zoomApiConfigured() && !demo.link) {
      demo.link = 'https://meet.google.com/new';
      demo.meetingProvider = 'google_meet';
      await demo.save();
      return res.json(demo);
    }

    // Group session reuse: if another candidate in the same trainer's demo slot already has a Zoom meeting, share it!
    if (demo.trainerId && demo.preferredDate && demo.timeSlot) {
      const sibling = await Demo.findOne({
        _id: { $ne: demo._id },
        trainerId: demo.trainerId,
        preferredDate: demo.preferredDate,
        timeSlot: demo.timeSlot,
        zoomMeetingId: { $exists: true, $ne: '' }
      });
      if (sibling && sibling.zoomMeetingId) {
        demo.zoomMeetingId = sibling.zoomMeetingId;
        demo.link = sibling.link;
        demo.zoomHostEmail = sibling.zoomHostEmail;
        await demo.save();
        return res.json(demo);
      }
    }

    await createOnce(demo, await trainerZoomHost(demo));

    // Propagate the shared session Zoom link to all other candidates booked for this group session
    if (demo.trainerId && demo.preferredDate && demo.timeSlot && demo.zoomMeetingId) {
      await Demo.updateMany(
        {
          trainerId: demo.trainerId,
          preferredDate: demo.preferredDate,
          timeSlot: demo.timeSlot,
          _id: { $ne: demo._id }
        },
        {
          $set: {
            zoomMeetingId: demo.zoomMeetingId,
            link: demo.link,
            zoomHostEmail: demo.zoomHostEmail
          }
        }
      ).catch(() => {});
    }

    res.json(demo);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// End the demo's Zoom meeting so the trainer's Zoom user is free for the next one
router.post('/demos/:id/zoom-end', async (req, res) => {
  try {
    const demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    if (demo.demoRoom) {
      await endLivekitRoom(demo.demoRoom);
      await Demo.updateMany({ demoRoom: demo.demoRoom }, { $set: { classroomLiveAt: null } });
    }
    if (demo.zoomMeetingId) await endZoomMeeting(demo.zoomMeetingId);
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Bulk outcome update for group demo session candidates (e.g. marking all attended or no-show at once)
router.post('/demos/bulk-outcome', async (req, res) => {
  try {
    const { ids = [], status = 'attended', updatedBy = 'trainer' } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids array is required' });
    const s = String(status).toLowerCase();
    const updatedList = [];
    for (const id of ids) {
      if (!mongoose.isValidObjectId(id)) continue;
      const before = await Demo.findById(id).select('status autoMissed').lean();
      if (!before) continue;
      const changed = String(before.status || '').toLowerCase() !== s;
      const set = { status: s };
      // A trainer-recorded outcome replaces the system's auto "missed" mark
      if (s !== 'missed') Object.assign(set, { autoMissed: false, missedAt: null, missedReason: '', disabledForStart: false });
      else if (before.autoMissed) set.autoMissed = false; // trainer confirmed a real no-show
      const updated = (changed || before.autoMissed)
        ? await Demo.findByIdAndUpdate(id, { $set: set }, { new: true })
        : await Demo.findById(id);
      if (updated) {
        // Repeat End / Save clicks on an already-marked candidate do nothing
        if (changed && s === 'attended') {
          try { await advanceLeadAfterDemo(updated); } catch (e) { console.warn(e.message); }
        }
        if (changed && updatedBy === 'trainer') {
          await notifyHrOfDemo(updated, s);
        }
        updatedList.push(updated);
      }
    }
    res.json({ success: true, count: updatedList.length, demos: updatedList });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Demos booked for a student (shown as notifications on the student dashboard)
router.get('/demos/mine', async (req, res) => {
  try {
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!email) return res.json([]);
    const demos = await Demo.find({ email }).sort({ createdAt: -1 }).limit(10);
    res.json(demos.map(d => ({
      _id: d._id,
      candidateName: d.candidateName,
      course: d.course,
      trainer: d.trainer,
      time: d.time,
      timeSlot: d.timeSlot,
      mode: d.mode,
      status: d.status,
      hasMeeting: !!d.zoomMeetingId || (Boolean(d.demoRoom) && demoClassroomLive(d)),
      joinLink: d.meetingProvider === 'livekit' ? d.link : '',
      createdAt: d.createdAt
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Email the demo's Zoom join link to the student (Brevo transactional email API)
router.post('/demos/:id/send-link', async (req, res) => {
  try {
    let demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    if (!demo.email) return res.status(400).json({ error: 'No student email on this demo' });
    if (livekitConfigured() && demo.meetingProvider !== 'google_meet' && (demo.meetingProvider !== 'livekit' || !demo.joinCode)) {
      demo = await ensureDemoClassroom(demo, publicAppBase(req));
    }
    if (!demo.link) return res.status(400).json({ error: 'Create the meeting link first' });

    const { BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME } = process.env;
    if (!BREVO_API_KEY || !BREVO_SENDER_EMAIL) {
      return res.status(501).json({ error: 'Email not configured: set BREVO_API_KEY and BREVO_SENDER_EMAIL in server/.env' });
    }

    const esc = (t) => String(t || '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const when = demo.time || demo.timeSlot || 'the booked time';
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: BREVO_SENDER_NAME || 'Thoughtflows Academy', email: BREVO_SENDER_EMAIL },
        to: [{ email: demo.email, name: demo.candidateName }],
        subject: `Your ${demo.course} demo class link – Thoughtflows Academy`,
        textContent: `Hi ${demo.candidateName},\n\nYour ${demo.course} demo class with ${demo.trainer} is scheduled for ${when}.\n\nJoin here (works on mobile or computer, no app or login needed): ${demo.link}\n\nPlease join 5 minutes early.\n\nThoughtflows Medical Coding Academy`,
        htmlContent: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0f172a">
          <h2 style="color:#00897b;margin-bottom:4px">Your demo class is booked</h2>
          <p>Hi ${esc(demo.candidateName)},</p>
          <p>Your <b>${esc(demo.course)}</b> demo class with <b>${esc(demo.trainer)}</b> is scheduled for <b>${esc(when)}</b>.</p>
          <p style="margin:24px 0"><a href="${esc(demo.link)}" style="background:#009688;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Join Demo Class</a></p>
          <p style="font-size:12px;color:#64748b">Or open: ${esc(demo.link)}<br>Works on mobile or computer — no app or login needed. Please join 5 minutes early.</p>
          <p style="font-size:12px;color:#64748b">Thoughtflows Medical Coding Academy</p></div>`
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ error: d.message || 'Brevo could not send the email' });
    res.json({ ok: true, sentTo: demo.email, messageId: d.messageId });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Everything the embedded client needs to join. Trainer joins as HOST of their
// own meeting (ZAK); stale live meetings on that trainer's Zoom user are ended
// first so the SDK never hits "Already has other meetings in progress".
router.get('/demos/:id/zoom-join', async (req, res) => {
  try {
    const demo = await Demo.findById(req.params.id);
    if (!demo) return res.status(404).json({ error: 'Demo not found' });
    const asStudent = req.query.as === 'student';
    if (asStudent) {
      const email = String(req.query.email || '').trim().toLowerCase();
      if (!email || email !== String(demo.email || '').toLowerCase()) {
        return res.status(403).json({ error: 'This demo is not booked for your account' });
      }
      if (!demo.zoomMeetingId) return res.status(409).json({ error: 'Your trainer has not started the demo yet' });
      // The meeting a student is pointed at can go stale (trainer ended it,
      // Zoom auto-closed it after the time limit, it was reassigned/rescheduled
      // elsewhere) without anyone clearing demo.zoomMeetingId. Students never
      // recreate meetings themselves, so catch that here with a friendly
      // message instead of handing them a signature Zoom will reject with a
      // raw "meeting number not found" (errorCode 3707).
      try {
        const m = await zoomApi(`/meetings/${demo.zoomMeetingId}`);
        if (m.status === 404 || m.data?.code === 3001 || m.data?.code === 3000) {
          return res.status(409).json({ error: "Your trainer's session isn't live right now — wait for them to (re)start it, then try joining again." });
        }
      } catch (_) { /* Zoom API hiccup — fall through and let the join attempt itself surface any real error */ }
    }

    let zak;
    const debug = {};
    const noHost = req.query.noHost === '1';
    if (!asStudent) {
      const reset = req.query.reset === '1';
      const host = await trainerZoomHost(demo);
      const dedicated = host !== sharedZoomHost();
      Object.assign(debug, { host, dedicated });
      const currentHost = String(demo.zoomHostEmail || sharedZoomHost()).toLowerCase();

      const live = await liveMeetings(host);
      debug.liveBefore = live.ids;
      if (live.error) debug.liveError = live.error;

      // Close other stuck meetings on the trainer's own Zoom user (never on the shared account)
      const own = String(demo.zoomMeetingId || '');
      const candidates = dedicated ? live.ids.filter(id => id !== own) : [];
      // Never end a batch class that is live right now, or another trainer's demo
      const keep = await protectedZoomIds(candidates, { trainerId: String(demo.trainerId || ''), trainerName: String(demo.trainer || '').toLowerCase() });
      const toEnd = candidates.filter(id => !keep.has(id));
      if (keep.size) debug.keptLive = [...keep];
      if (toEnd.length) {
        await Promise.all(toEnd.map(endZoomMeeting));
        await new Promise(r => setTimeout(r, 2000));
        debug.ended = toEnd;
      }
      // Exactly ONE meeting per demo. Only recreate when Zoom says the saved one is truly gone (404 / 3001).
      let needNew = !demo.zoomMeetingId || currentHost !== host;
      if (!needNew) {
        const m = await zoomApi(`/meetings/${demo.zoomMeetingId}`);
        if (m.status === 404 || m.data.code === 3001) { needNew = true; debug.staleMeeting = demo.zoomMeetingId; }
        else if (!m.ok) debug.meetingCheckError = `${m.status} ${m.data.message || ''}`;
      }
      if (needNew) await createOnce(demo, host);
      debug.meetingId = demo.zoomMeetingId;

      const stillBusy = !dedicated && live.ids.some(id => id !== own);
      // After the SDK itself reports "can't start via token" for this host's
      // account/plan, the client asks us to skip the ZAK entirely and just
      // sign a regular participant join — the meeting still works since
      // join_before_host is on.
      if (!stillBusy && !noHost) {
        try {
          const z = await zoomApi(`/users/${encodeURIComponent(host)}/token?type=zak`);
          if (z.ok) zak = z.data.token; else debug.zakError = `${z.status} ${z.data.message || ''}`;
        } catch (e) { debug.zakError = e.message; }
      } else debug.joinedAsParticipant = true;
      console.log('[zoom-join]', demo._id.toString(), JSON.stringify(debug));
    }

    const meetingNumber = demo.zoomMeetingId || (demo.link.match(/\/j\/(\d+)/) || [])[1];
    if (!meetingNumber) return res.status(400).json({ error: 'No Zoom meeting for this demo yet' });
    const password = (demo.link.match(/[?&]pwd=([^&]+)/) || [])[1] || '';

    const { signature, sdkKey } = signZoom(meetingNumber, zak ? 1 : 0);
    res.json({ signature, sdkKey, meetingNumber: String(meetingNumber), password: decodeURIComponent(password), zak, host: !!zak, hostEmail: demo.zoomHostEmail || '', debug });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});


// ==========================================
// STUDENT PORTAL ⇄ TRAINER DATA FLOW
// Everything the Student Portal shows comes from here — no mock data.
//   Trainer → Student : live class, attendance, assessment scores, materials,
//                       doubt replies, submission reviews, request responses
//   Student → Trainer : doubts, assignment / resume / video submissions,
//                       mock-interview & consultation requests
//   Student → HR      : referrals (leads), fee / payment / profile requests
// ==========================================
const LIVE_CLASS_MAX_HOURS = 6;
const REFERRAL_REWARD_POINTS = 1500;
// Student portal files live in AWS S3 only — the database holds the metadata
// row and the S3 key, never the bytes. Hard ceiling for one file:
const MAX_SUBMISSION_BYTES = 200 * 1024 * 1024;

// A student's batch key is the same one the trainer dashboard groups by
const studentBatchOf = (st) => st?.batchName || st?.course || '';
const plainMap = (m) => (m instanceof Map ? Object.fromEntries(m) : (m || {}));

const isSessionLive = (sess) => Boolean(
  sess?.isLive && sess.startedAt && (Date.now() - new Date(sess.startedAt).getTime()) < LIVE_CLASS_MAX_HOURS * 36e5
);

const publicTrainer = (t) => (t ? {
  trainerId: t.trainerId,
  trainerName: t.trainerName,
  role: t.role || '',
  specialization: t.specialization || '',
  expertCourse: t.expertCourse || '',
  branchName: t.branchName || '',
  shift: t.shift || '',
  workingDays: t.workingDays || '',
  languages: t.languages || [],
  certifications: t.certifications || [],
  experienceLevel: t.experienceLevel || '',
  email: t.email || ''
} : null);

// What a student sees about a live class (meeting credentials come only from /student-portal/live-class/join)
const liveSessionView = (sess) => (isSessionLive(sess) ? {
  isLive: true,
  sessionId: sess._id.toString(),
  trainerId: sess.trainerId,
  trainerName: sess.trainerName,
  batch: sess.batch,
  topic: sess.topic,
  startedAt: sess.startedAt,
  hasMeeting: Boolean(sess.roomName || sess.zoomMeetingId)
} : null);

async function findPortalStudent({ studentId, email }) {
  if (studentId) {
    const st = await findStudentByAnyId(String(studentId));
    if (st) return st;
  }
  if (email) {
    const e = String(email).trim();
    if (e) return Student.findOne(contactFilter(Student, { email: e })).sort({ createdAt: -1 });
  }
  return null;
}

// Credit the referring student once, when a referred lead is admitted
async function creditReferralReward(lead) {
  try {
    if (!lead || lead.stage !== 'admitted' || !lead.referredByStudentId || lead.referralRewarded) return;
    const referrer = await findStudentByAnyId(lead.referredByStudentId);
    if (!referrer) return;
    referrer.rewardPoints = (referrer.rewardPoints || 0) + REFERRAL_REWARD_POINTS;
    await referrer.save();
    lead.referralRewarded = true;
    await lead.save();
    await pushNotification({
      audience: 'hr', recipientName: referrer.hrName || '', type: 'referral',
      title: `Referral reward credited: ${referrer.name}`,
      message: `${lead.fullName} was admitted. ${REFERRAL_REWARD_POINTS} points credited to ${referrer.name} (${referrer.studentId}).`,
      studentId: referrer.studentId
    });
    await notifyStudent(referrer.studentId, {
      type: 'referral',
      title: 'Referral reward credited! 🎉',
      message: `You earned ${REFERRAL_REWARD_POINTS} reward points because ${lead.fullName || 'your referral'} joined Thoughtflows.`,
      link: 'membership'
    });
  } catch (e) {
    console.warn('creditReferralReward failed:', e.message);
  }
}

// ---- Compute Weekly Star Rating for a student based on 4 pillars ----
// Attendance (25%), Assessment Performance (25%), Syllabus Progress (25%), Participation (25%)
export function computeStudentWeeklyRating(st, { attendance = [], assessments = [], syllabus = null, doubts = [], submissions = [], recentClasses = [] } = {}) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  const year = d.getUTCFullYear();

  // Week start (Monday) and end (Sunday)
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const weekLabel = `Week ${weekNumber} (${monday.getDate()} ${monthNames[monday.getMonth()]} - ${sunday.getDate()} ${monthNames[sunday.getMonth()]})`;

  // 1. ATTENDANCE PILLAR (0 - 5.0 stars)
  const mondayStr = monday.toISOString().split('T')[0];
  const sundayStr = sunday.toISOString().split('T')[0];
  const weeklyAttendance = attendance.filter((a) => {
    const dStr = a.date ? String(a.date).slice(0, 10) : '';
    return dStr >= mondayStr && dStr <= sundayStr;
  });

  let attScore = 0;
  let attDetail = '';
  if (weeklyAttendance.length > 0) {
    const attendedCount = weeklyAttendance.filter((a) => a.status === 'Present' || a.status === 'Late').length;
    const rate = Math.round((attendedCount / weeklyAttendance.length) * 100);
    if (rate >= 95) attScore = 5.0;
    else if (rate >= 85) attScore = 4.5;
    else if (rate >= 75) attScore = 4.0;
    else if (rate >= 60) attScore = 3.0;
    else if (rate >= 40) attScore = 2.0;
    else attScore = 1.0;
    attDetail = `${rate}% attendance (${attendedCount}/${weeklyAttendance.length} classes this week)`;
  } else if (attendance.length > 0 || typeof st.attendancePct === 'number') {
    const attendedAll = attendance.filter((a) => a.status === 'Present' || a.status === 'Late').length;
    const rate = typeof st.attendancePct === 'number'
      ? st.attendancePct
      : Math.round((attendedAll / attendance.length) * 100);
    if (rate >= 90) attScore = 5.0;
    else if (rate >= 80) attScore = 4.5;
    else if (rate >= 75) attScore = 4.0;
    else if (rate >= 60) attScore = 3.0;
    else if (rate >= 40) attScore = 2.0;
    else attScore = 1.0;
    attDetail = `${rate}% cumulative attendance rate (target: 75%+)`;
  } else {
    attScore = 0;
    attDetail = st.trainerId
      ? 'No classes logged yet — starts with first session'
      : 'No classes yet — awaiting batch & trainer allocation';
  }

  // 2. ASSESSMENT PERFORMANCE PILLAR (0 - 5.0 stars; 0 = not conducted yet)
  const scoredTests = assessments.filter((t) => typeof t.pct === 'number');
  let assScore = 0;
  let assDetail = '';
  if (scoredTests.length > 0) {
    const avg = Math.round(scoredTests.reduce((acc, t) => acc + t.pct, 0) / scoredTests.length);
    if (avg >= 90) assScore = 5.0;
    else if (avg >= 80) assScore = 4.5;
    else if (avg >= 70) assScore = 3.8;
    else if (avg >= 55) assScore = 3.0;
    else if (avg >= 40) assScore = 2.0;
    else assScore = 1.5;
    assDetail = `${avg}% average across ${scoredTests.length} tests/evaluations`;
  } else if (typeof st.assessmentScore === 'number') {
    const avg = st.assessmentScore;
    if (avg >= 90) assScore = 5.0;
    else if (avg >= 80) assScore = 4.5;
    else if (avg >= 70) assScore = 3.8;
    else if (avg >= 55) assScore = 3.0;
    else if (avg >= 40) assScore = 2.0;
    else assScore = 1.5;
    assDetail = `${avg}% trainer evaluation baseline`;
  } else {
    assScore = 0;
    assDetail = assessments.length > 0
      ? `${assessments.length} assessment(s) assigned — awaiting evaluation`
      : 'No assessments conducted yet';
  }

  // 3. SYLLABUS PROGRESS PILLAR (0 - 5.0 stars; 0 = not started / no modules)
  const modules = syllabus?.modules || [];
  const doneModules = modules.filter((m) => m.done).length;
  const sylPct = modules.length > 0
    ? Math.round((doneModules / modules.length) * 100)
    : (st.syllabusCompleted ? 100 : (typeof st.syllabusProgressPct === 'number' ? st.syllabusProgressPct : 0));
  let sylScore = 0;
  let sylDetail = '';
  if (st.syllabusCompleted || (modules.length > 0 && doneModules === modules.length)) {
    sylScore = 5.0;
    sylDetail = '100% syllabus cleared · Placement ready';
  } else if (modules.length === 0) {
    sylScore = 0;
    sylDetail = st.trainerId
      ? 'Batch syllabus not published yet (0 modules)'
      : '0% · Syllabus starts after batch allocation';
  } else if (doneModules === 0) {
    sylScore = 0;
    sylDetail = `0/${modules.length} modules completed (0% — not started yet)`;
  } else if (sylPct >= 80) {
    sylScore = 4.8;
    sylDetail = `${doneModules}/${modules.length} modules completed (${sylPct}% syllabus progress)`;
  } else if (sylPct >= 60) {
    sylScore = 4.2;
    sylDetail = `${doneModules}/${modules.length} modules completed (${sylPct}% syllabus progress)`;
  } else if (sylPct >= 40) {
    sylScore = 3.6;
    sylDetail = `${doneModules}/${modules.length} modules completed (${sylPct}% syllabus progress)`;
  } else if (sylPct >= 20) {
    sylScore = 3.2;
    sylDetail = `${doneModules}/${modules.length} modules completed (${sylPct}% syllabus progress)`;
  } else {
    sylScore = 2.6;
    sylDetail = `${doneModules}/${modules.length} modules completed (${sylPct}% syllabus progress)`;
  }

  // 4. PARTICIPATION PILLAR (0 - 5.0 stars; 0 = no sessions/doubts/submissions yet)
  const doubtCount = doubts.length;
  const subCount = submissions.length;
  const recentClassParticipation = recentClasses.length;
  let partScore = 0;
  let partDetail = '';

  const activityPoints = (doubtCount * 1.5) + (subCount * 2.5) + (recentClassParticipation * 1.0);
  if (doubtCount === 0 && subCount === 0 && recentClassParticipation === 0) {
    partScore = 0;
    partDetail = 'No sessions, doubts, or submissions recorded yet';
  } else if (activityPoints >= 10 || (doubtCount >= 2 && subCount >= 2)) {
    partScore = 5.0;
    partDetail = `High engagement: ${doubtCount} doubts asked, ${subCount} submissions uploaded`;
  } else if (activityPoints >= 6 || doubtCount >= 1 || subCount >= 1) {
    partScore = 4.4;
    partDetail = `Active learner: ${doubtCount} doubts resolved, ${subCount} submissions uploaded`;
  } else if (activityPoints >= 3) {
    partScore = 3.8;
    partDetail = 'Consistent live class and discussion participation';
  } else {
    partScore = 3.2;
    partDetail = 'Regular listener · Submit assignments and ask doubts to raise rating';
  }

  // OVERALL STAR RATING (Average across active/evaluated pillars; 0 for fresh students)
  const activeScores = [attScore, assScore, sylScore, partScore].filter((s) => s > 0);
  const overall = activeScores.length > 0
    ? Number((activeScores.reduce((a, b) => a + b, 0) / activeScores.length).toFixed(1))
    : 0;
  const roundedStars = Math.round(overall);

  let tier = 'New Student';
  if (activeScores.length === 0) tier = 'Not Evaluated Yet';
  else if (overall >= 4.5) tier = 'Outstanding Star';
  else if (overall >= 3.8) tier = 'High Performer';
  else if (overall >= 3.0) tier = 'On-Track Learner';
  else if (overall >= 2.0) tier = 'Needs Focus';
  else tier = 'Action Required';

  // Actionable tip based on evaluated pillars
  let feedback = '';
  if (activeScores.length === 0) {
    feedback = st.trainerId
      ? 'Your weekly evaluation begins automatically once classes, syllabus modules, and assessments are logged.'
      : 'Welcome! Your attendance, syllabus progress, and weekly evaluation will begin once your trainer and batch are allocated.';
  } else {
    const minScore = Math.min(...activeScores);
    if (attScore > 0 && minScore === attScore && attScore < 4.5) {
      feedback = 'Boost your attendance this week to ensure you comfortably maintain the academy 75%+ eligibility threshold.';
    } else if (assScore > 0 && minScore === assScore && assScore < 4.5) {
      feedback = 'Review recent assessment topics and attempt online practice tests to raise your assessment average.';
    } else if (partScore > 0 && minScore === partScore && partScore < 4.5) {
      feedback = 'Increase your participation rating by submitting assignments on time and asking questions in doubt clearance.';
    } else if (sylScore > 0 && minScore === sylScore && sylScore < 4.5) {
      feedback = 'Stay closely aligned with daily batch syllabus topics to speed up your module clearance pace.';
    } else {
      feedback = 'Strong performance across all recorded activities this week — keep up the momentum!';
    }
  }

  return {
    stars: overall,
    roundedStars,
    tier,
    weekLabel,
    weekNumber,
    year,
    attendanceScore: attScore,
    attendanceDetail: attDetail,
    assessmentScore: assScore,
    assessmentDetail: assDetail,
    syllabusScore: sylScore,
    syllabusDetail: sylDetail,
    participationScore: partScore,
    participationDetail: partDetail,
    feedback,
    evaluatedAt: now,
    evaluatedBy: 'Automated Weekly Audit'
  };
}

// ---- Full portal payload for one student ----
router.get('/student-portal/me', async (req, res) => {
  try {
    const st = await findPortalStudent(req.query);
    if (!st) return res.status(404).json({ error: 'No admitted student record is linked to this login. Please contact your HR counsellor.' });

    const key = studentKeyOf(st);
    const batch = studentBatchOf(st);

    const [trainer, liveSessions, attendanceDocs, assessments, materials, doubts, submissions, requests, referrals, placements, tickets, partners] = await Promise.all([
      st.trainerId ? Trainer.findOne({ trainerId: st.trainerId }) : null,
      // Only the student's own batch — a trainer with several batches must not show another batch's class
      batch ? LiveClassSession.find({ batch, isLive: true }) : [],
      ClassAttendance.find({
        $or: [
          { [`records.${key}`]: { $exists: true } },
          { [`records.${st._id}`]: { $exists: true } }
        ]
      }).sort({ date: -1 }).limit(120),
      // Summary fields only (questions are fetched when a test is opened); questions._id gives the count
      TrainerAssessment.find({ $or: [...(batch ? [{ batch }] : []), { [`scores.${key}`]: { $exists: true } }] })
        .select('name type topic date course timeLimit totalMarks passMark trainerName status rationale mode durationMin createdAt scores questions._id')
        .sort({ createdAt: -1 }),
      batch ? TrainingMaterial.find({ 'assignments.batch': batch }).sort({ createdAt: -1 }) : [],
      TrainerDoubt.find({ studentId: st.studentId }).sort({ createdAt: -1 }),
      StudentSubmission.find({ studentId: st.studentId }).sort({ createdAt: -1 }),
      StudentRequest.find({ studentId: st.studentId }).sort({ createdAt: -1 }),
      StudentLead.find({ referredByStudentId: st.studentId })
        .select('fullName phone course counselorAssigned stage status referralRewarded createdAt')
        .sort({ createdAt: -1 }),
      PlacementRecord.find({ $or: [{ studentId: st.studentId }, { tfId: st.studentId }] }).sort({ createdAt: -1 }),
      Escalation.find({ $or: [{ studentId: st.studentId }, { raisedBy: new RegExp(escapeRegex(st.studentId)) }] }).sort({ createdAt: -1 }).limit(20),
      CorporatePartner.find({ hiring: /hiring/i }).select('name city type activeVacancies').limit(8)
    ]);

    // Auto-sync batchConversionTicketRaised flag if student previously raised one
    if (!st.batchConversionTicketRaised) {
      const foundBatchTicket = tickets.find((t) => /batch\s*conversion/i.test(t?.type || '') || /batch\s*conversion/i.test(t?.category || '') || /batch\s*conversion/i.test(t?.title || ''));
      const foundBatchReq = requests.find((r) => r?.type === 'batch_conversion' || /batch\s*conversion/i.test(r?.subject || ''));
      if (foundBatchTicket || foundBatchReq) {
        st.batchConversionTicketRaised = true;
        st.batchConversionTicketAt = (foundBatchTicket || foundBatchReq).createdAt || new Date();
        st.batchConversionTicketId = (foundBatchTicket?._id || foundBatchReq?._id)?.toString() || '';
        await st.save().catch(() => {});
      }
    }

    // Prefer the allocated trainer's live session, else any live one for the batch
    const live = liveSessions.find((s) => s.trainerId === st.trainerId && isSessionLive(s)) || liveSessions.find(isSessionLive) || null;

    const attendance = attendanceDocs.map((a) => {
      const rec = a.records;
      const val = (rec?.get ? rec.get(key) : rec?.[key])
        || (rec?.get ? rec.get(String(st._id)) : rec?.[String(st._id)])
        || (rec?.get ? rec.get(st.studentId) : rec?.[st.studentId]);
      return {
        id: a._id.toString(),
        date: a.date,
        topic: a.topic || '',
        batch: a.batch,
        trainerName: a.trainerName || '',
        status: val || 'Unmarked'
      };
    });

    const tests = assessments.map((t) => {
      const scores = plainMap(t.scores);
      const myScore = typeof scores[key] === 'number' ? scores[key] : null;
      const pct = myScore !== null && t.totalMarks > 0 ? Math.round((myScore / t.totalMarks) * 100) : null;
      return {
        id: t._id.toString(),
        name: t.name,
        type: t.type,
        topic: t.topic || '',
        date: t.date || '',
        course: t.course || '',
        timeLimit: t.timeLimit,
        totalMarks: t.totalMarks,
        passMark: t.passMark,
        trainerName: t.trainerName || '',
        status: t.status,
        rationale: myScore !== null ? (t.rationale || '') : '',
        myScore,
        pct,
        passed: myScore !== null ? myScore >= (t.passMark || 0) : null,
        mode: t.mode || 'offline',
        questionCount: (t.questions || []).length,
        durationMin: t.durationMin || null,
        attempt: null,
        createdAt: t.createdAt
      };
    });

    const materialList = materials.map((m) => {
      const assignment = (m.assignments || []).find((a) => a.batch === batch) || {};
      return {
        id: m._id.toString(),
        title: m.title,
        description: m.description,
        category: m.category,
        fileName: m.fileName,
        fileFormat: m.fileFormat,
        fileSize: m.fileSize,
        uploadedBy: m.uploadedBy,
        module: assignment.module || '',
        note: assignment.note || '',
        assignedBy: assignment.by || '',
        assignedAt: assignment.at || m.createdAt
      };
    });

    // Notes the trainer shared in recent classes of this batch
    const pastSessions = batch
      ? await LiveClassSession.find({ batch, isLive: false, 'notes.0': { $exists: true } }).sort({ startedAt: -1 }).limit(20).select('topic trainerName startedAt notes')
      : [];
    // Weekly timetable = allocated trainer's scheduled classes for this batch
    const timetable = (trainer?.scheduledClasses || [])
      .filter((c) => !c.batch || c.batch === batch)
      .map((c) => ({ name: c.name, timeSlot: c.timeSlot || '', startMin: c.startMin, endMin: c.endMin, days: c.days || trainer.workingDays || '' }))
      .sort((a, b) => (a.startMin ?? 0) - (b.startMin ?? 0));

    // Recent ended classes the student can rate + feedback already given
    const [recentClasses, myFeedback] = await Promise.all([
      batch ? LiveClassSession.find({ batch, isLive: false }).sort({ startedAt: -1 }).limit(10).select('topic trainerId trainerName startedAt') : [],
      ClassFeedback.find({ studentId: st.studentId }).sort({ createdAt: -1 }).limit(50)
    ]);
    const rateableClasses = recentClasses.map((sess) => {
      const fb = myFeedback.find((f) => f.sessionId === sess._id.toString());
      return { id: sess._id.toString(), topic: sess.topic || '', trainerName: sess.trainerName || '', date: sess.startedAt, myRating: fb?.rating || null };
    });
    const trainerFeedback = myFeedback.find((f) => f.kind === 'trainer' && f.trainerId === st.trainerId) || null;

    // Syllabus checklist, trainer announcements, class recordings, my online-test attempts, batch info
    const bKey = batchMatchKey(batch);
    const [batchDoc, syllabusDoc, announcements, recordingSessions, myAttempts] = await Promise.all([
      st.batchId && mongoose.isValidObjectId(st.batchId)
        ? Batch.findById(st.batchId).lean()
        : (bKey ? Batch.findOne({ batchKey: bKey }).lean() : null),
      bKey ? BatchSyllabus.findOne({ batchKey: bKey }) : null,
      bKey ? BatchAnnouncement.find({ batchKey: bKey }).sort({ createdAt: -1 }).limit(10) : [],
      batch ? LiveClassSession.find({ batch, isLive: false, recordingUrl: { $nin: ['', null] } }).sort({ startedAt: -1 }).limit(20).select('topic trainerName startedAt recordingUrl') : [],
      TestAttempt.find({ studentId: st.studentId }).select('assessmentId status score totalMarks submittedAt endsAt')
    ]);
    const batchMemberCount = batch
      ? await Student.countDocuments({
          $or: [
            ...(batchDoc?._id ? [{ batchId: batchDoc._id.toString() }] : []),
            { batchName: new RegExp(`^${escapeRegex(batch)}$`, 'i') }
          ]
        })
      : 0;
    const batchInfo = batch ? {
      id: batchDoc?._id?.toString?.() || batch,
      batchCode: batchDoc?.batchCode || '',
      batchName: batchDoc?.batchName || batch,
      course: batchDoc?.course || st.course || '',
      trainerId: batchDoc?.trainerId || st.trainerId || '',
      trainerName: batchDoc?.trainerName || st.trainerName || trainer?.trainerName || '',
      scheduledTime: batchDoc?.scheduledTime || st.batchTiming || '',
      mode: batchDoc?.mode || st.mode || 'Online',
      branch: batchDoc?.branch || st.branch || '',
      studentsCount: batchMemberCount,
      minStudents: batchDoc?.minStudents || 10,
      maxStudents: batchDoc?.maxStudents || 15
    } : null;

    tests.forEach((t) => {
      const a = myAttempts.find((x) => x.assessmentId === t.id);
      if (a) t.attempt = { status: a.status, score: a.score, totalMarks: a.totalMarks, submittedAt: a.submittedAt, endsAt: a.endsAt };
    });
    const smp = Array.isArray(st.studentModuleProgress) ? st.studentModuleProgress : [];
    const completedSet = new Set((st.completedModules || []).map((x) => String(x).trim().toLowerCase()));
    const hasIndividualTracking = smp.length > 0 || completedSet.size > 0 || attendance.length > 0;
    const syllabus = syllabusDoc ? {
      modules: (syllabusDoc.modules || []).map((m) => {
        const norm = String(m.name || '').trim().toLowerCase();
        const ind = smp.find((x) => String(x.moduleName || '').trim().toLowerCase() === norm);
        const batchDone = Boolean(m.done);
        const indDone = Boolean(st.syllabusCompleted || ind?.done || completedSet.has(norm));
        return {
          name: m.name,
          batchDone,
          done: hasIndividualTracking ? indDone : batchDone,
          doneAt: ind?.doneAt || (indDone ? m.doneAt : null) || null,
          source: ind?.source || (completedSet.has(norm) ? 'manual' : '')
        };
      }),
      updatedAt: syllabusDoc.updatedAt
    } : null;
    const recordings = recordingSessions.map((sess) => ({ id: sess._id.toString(), topic: sess.topic || '', trainerName: sess.trainerName || '', date: sess.startedAt, url: sess.recordingUrl }));

    const classNotes = pastSessions.map((sess) => ({
      id: sess._id.toString(),
      topic: sess.topic,
      trainerName: sess.trainerName,
      date: sess.startedAt,
      notes: (sess.notes || []).map((n) => ({ text: n.text, at: n.at }))
    }));

    // Compute and sync weekly star rating based on attendance, assessment performance, syllabus progress, and participation
    const computedWeeklyRating = computeStudentWeeklyRating(st, {
      attendance,
      assessments: tests,
      syllabus,
      doubts,
      submissions,
      recentClasses
    });

    let weeklyRating = computedWeeklyRating;
    try {
      const currentLabel = st.weeklyRating?.weekLabel;
      const scoreChanged = Number(st.weeklyRating?.stars ?? -1) !== Number(computedWeeklyRating.stars)
        || String(st.weeklyRating?.tier || '') !== String(computedWeeklyRating.tier || '');
      if (!st.weeklyRating || currentLabel !== computedWeeklyRating.weekLabel || scoreChanged) {
        const history = Array.isArray(st.weeklyRating?.history) ? [...st.weeklyRating.history] : [];
        if (currentLabel && currentLabel !== computedWeeklyRating.weekLabel && st.weeklyRating?.stars) {
          history.unshift({
            weekLabel: st.weeklyRating.weekLabel,
            weekNumber: st.weeklyRating.weekNumber,
            year: st.weeklyRating.year,
            stars: st.weeklyRating.stars,
            tier: st.weeklyRating.tier,
            attendanceScore: st.weeklyRating.attendanceScore,
            assessmentScore: st.weeklyRating.assessmentScore,
            syllabusScore: st.weeklyRating.syllabusScore,
            participationScore: st.weeklyRating.participationScore,
            feedback: st.weeklyRating.feedback,
            evaluatedAt: st.weeklyRating.evaluatedAt || new Date(),
            evaluatedBy: st.weeklyRating.evaluatedBy || 'Automated Weekly Audit'
          });
        }
        st.weeklyRating = {
          stars: computedWeeklyRating.stars,
          tier: computedWeeklyRating.tier,
          weekLabel: computedWeeklyRating.weekLabel,
          weekNumber: computedWeeklyRating.weekNumber,
          year: computedWeeklyRating.year,
          attendanceScore: computedWeeklyRating.attendanceScore,
          assessmentScore: computedWeeklyRating.assessmentScore,
          syllabusScore: computedWeeklyRating.syllabusScore,
          participationScore: computedWeeklyRating.participationScore,
          feedback: computedWeeklyRating.feedback,
          evaluatedAt: computedWeeklyRating.evaluatedAt,
          evaluatedBy: computedWeeklyRating.evaluatedBy,
          history: history.slice(0, 12)
        };
        await st.save().catch(() => {});
      }
      weeklyRating = {
        ...computedWeeklyRating,
        history: st.weeklyRating?.history || []
      };
    } catch (syncErr) {
      console.warn('weeklyRating sync warning:', syncErr.message);
    }

    res.json({
      student: st,
      batch,
      batchInfo,
      trainer: publicTrainer(trainer),
      liveSession: liveSessionView(live),
      classNotes,
      attendance,
      assessments: tests,
      materials: materialList,
      doubts: doubts.map(formatDoubt),
      submissions,
      requests,
      referrals,
      placements,
      tickets,
      hiringPartners: partners,
      timetable,
      rateableClasses,
      trainerFeedback,
      syllabus,
      announcements: announcements.map((a) => ({ id: a._id.toString(), title: a.title, message: a.message, trainerName: a.trainerName, createdAt: a.createdAt })),
      recordings,
      weeklyRating
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---- Student feedback on classes / trainer → HR & Leadership trainer-quality score ----
router.post('/student-portal/:id/feedback', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const { kind = 'class', sessionId = '', rating, comment = '' } = req.body || {};
    const r = Math.round(Number(rating));
    if (!(r >= 1 && r <= 5)) return res.status(400).json({ error: 'Rating must be 1–5' });
    let trainerId = st.trainerId || '';
    let trainerName = st.trainerName || '';
    let topic = '';
    if (kind === 'class') {
      const sess = await LiveClassSession.findById(sessionId).select('batch trainerId trainerName topic joins');
      if (!sess) return res.status(404).json({ error: 'Class not found' });
      const myBatch = (studentBatchOf(st) || '').trim().toLowerCase();
      const sessBatch = (sess.batch || '').trim().toLowerCase();
      const batchMatches = Boolean(myBatch && sessBatch && (myBatch === sessBatch || myBatch.includes(sessBatch) || sessBatch.includes(myBatch)));
      const trainerMatches = Boolean(st.trainerId && sess.trainerId && st.trainerId === sess.trainerId);
      const isJoined = (sess.joins || []).some((j) => j.studentId === st.studentId);
      if (!batchMatches && !trainerMatches && !isJoined) return res.status(404).json({ error: 'Class not found for your batch' });
      trainerId = sess.trainerId; trainerName = sess.trainerName; topic = sess.topic || '';
    } else if (!trainerId) {
      return res.status(400).json({ error: 'No trainer allocated yet' });
    }
    const key = kind === 'class' ? { studentId: st.studentId, sessionId } : { studentId: st.studentId, kind: 'trainer', trainerId };
    const doc = await ClassFeedback.findOneAndUpdate(
      key,
      { $set: { ...key, kind, studentName: st.name, trainerId, trainerName, batch: studentBatchOf(st), topic, rating: r, comment: String(comment).slice(0, 500) } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    if (r <= 2) {
      await pushNotification({
        audience: 'hr', recipientName: st.hrName || '', type: 'feedback',
        title: `Low rating (${r}★) from ${st.name}`,
        message: `${kind === 'class' ? `Class "${topic || 'session'}"` : 'Trainer'} · ${trainerName}${comment ? ` — ${String(comment).slice(0, 160)}` : ''}`,
        studentId: st.studentId, createdBy: st.name
      });
    }
    res.status(201).json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Trainer-quality roll-up (HR, Leadership, Admin, Training)
router.get('/feedback/summary', async (req, res) => {
  try {
    const match = {};
    if (req.query.trainerId) match.trainerId = req.query.trainerId;
    if (req.query.days) match.createdAt = { $gte: new Date(Date.now() - Number(req.query.days) * 864e5) };
    const rows = await ClassFeedback.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: '$trainerId',
          trainerName: { $first: '$trainerName' },
          avg: { $avg: '$rating' },
          count: { $sum: 1 },
          classAvg: { $avg: { $cond: [{ $eq: ['$kind', 'class'] }, '$rating', null] } },
          trainerAvg: { $avg: { $cond: [{ $eq: ['$kind', 'trainer'] }, '$rating', null] } },
          low: { $sum: { $cond: [{ $lte: ['$rating', 2] }, 1, 0] } },
          recent: { $push: { rating: '$rating', comment: '$comment', studentName: '$studentName', topic: '$topic', kind: '$kind', at: '$createdAt' } }
        }
      },
      { $project: { _id: 0, trainerId: '$_id', trainerName: 1, count: 1, low: 1, avg: { $round: ['$avg', 2] }, classAvg: { $round: ['$classAvg', 2] }, trainerAvg: { $round: ['$trainerAvg', 2] }, recent: { $slice: ['$recent', 5] } } },
      { $sort: { avg: -1 } }
    ]);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// One timeline per student: HR, trainer and student actions in date order
router.get('/students/:id/timeline', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const sid = st.studentId;
    const [doubts, submissions, requests, tickets, feedback, placements] = await Promise.all([
      TrainerDoubt.find({ studentId: sid }).sort({ createdAt: -1 }).limit(50),
      StudentSubmission.find({ studentId: sid }).sort({ createdAt: -1 }).limit(50),
      StudentRequest.find({ studentId: sid }).sort({ createdAt: -1 }).limit(50),
      Escalation.find({ $or: [{ studentId: sid }, { raisedBy: new RegExp(escapeRegex(sid)) }] }).sort({ createdAt: -1 }).limit(30),
      ClassFeedback.find({ studentId: sid }).sort({ createdAt: -1 }).limit(30),
      PlacementRecord.find({ $or: [{ studentId: sid }, { tfId: sid }] }).sort({ createdAt: -1 }).limit(20)
    ]);
    const ev = [];
    const add = (at, kind, title, detail = '', by = '', status = '') => at && ev.push({ at, kind, title, detail, by, status });
    add(st.createdAt, 'admission', 'Admitted', `${st.course || ''}${st.batchDate ? ` · batch ${st.batchDate}` : ''}`, st.hrName || '');
    if (st.handedOverAt) {
      add(st.handedOverAt, 'handover', `Handed over to Head of Trainer${st.headOfTrainer ? ` (${st.headOfTrainer})` : ''}`, st.trainerNote || '', st.handedOverBy || 'HR');
    }
    if (st.allocatedTrainerAt && st.trainerName) {
      add(st.allocatedTrainerAt, 'handover', `Allocated to ${st.trainerName}${st.batchName ? ` · ${st.batchName}` : ''}`, '', st.allocatedByHead || 'Head of Trainer');
    } else if (st.trainerName && !st.allocatedTrainerAt && st.handedOverAt) {
      add(st.handedOverAt, 'handover', `Allocated to ${st.trainerName}${st.batchName ? ` · ${st.batchName}` : ''}`, st.trainerNote || '', st.handedOverBy || '');
    }
    (st.remedialActions || []).forEach((r) => add(r.at, 'remedial', `Remedial: ${r.action}`, r.note || '', r.by || ''));
    add(st.syllabusCompletedAt, 'syllabus', 'Syllabus completed', '', st.trainerName || '');
    add(st.trainerRecommendationAt, 'recommendation', `Trainer recommendation: ${st.trainerRecommendation}`, typeof st.readinessScore === 'number' ? `Readiness ${st.readinessScore}%` : '', st.trainerName || '');
    doubts.forEach((d) => {
      add(d.createdAt, 'doubt', `Doubt: ${d.topic}`, d.question, st.name, d.status);
      if (d.repliedAt) add(d.repliedAt, 'doubt', `Doubt answered: ${d.topic}`, d.reply, d.trainerName || '');
    });
    submissions.forEach((s) => {
      add(s.createdAt, 'submission', `Submitted: ${s.title}`, s.note || '', st.name, s.status);
      if (s.reviewedAt) add(s.reviewedAt, 'submission', `Reviewed: ${s.title} → ${s.status}`, [typeof s.score === 'number' && `Score ${s.score}`, s.feedback].filter(Boolean).join(' · '), s.reviewedBy || '');
    });
    requests.forEach((r) => {
      add(r.createdAt, 'request', `Request: ${r.subject || r.type.replace(/_/g, ' ')}`, r.message, st.name, r.status);
      if (r.respondedAt) add(r.respondedAt, 'request', `Request ${r.status}: ${r.subject || r.type.replace(/_/g, ' ')}`, r.response, r.respondedBy || '');
    });
    tickets.forEach((t) => {
      add(t.createdAt, 'ticket', `Ticket: ${t.title}`, t.description || '', t.raisedBy || '', t.status);
      if (t.resolvedAt) add(t.resolvedAt, 'ticket', `Ticket ${t.status}: ${t.title}`, t.response || '', t.respondedBy || '');
    });
    feedback.forEach((f) => add(f.updatedAt || f.createdAt, 'feedback', `Rated ${f.kind === 'class' ? `class "${f.topic || ''}"` : `trainer ${f.trainerName}`}: ${f.rating}★`, f.comment || '', st.name));
    placements.forEach((p) => add(p.createdAt, 'placement', `Placement: ${p.company || p.companyName || 'record'}`, [p.role, p.status || p.stage].filter(Boolean).join(' · ')));
    ev.sort((a, b) => new Date(b.at) - new Date(a.at));
    res.json({ studentId: sid, name: st.name, events: ev });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---- Student-editable profile fields (everything else is HR-verified) ----
router.put('/student-portal/:id/profile', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const { skills, certificates, preferredLocations } = req.body || {};
    const cleanList = (arr) => [...new Set((arr || []).map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 30);
    if (Array.isArray(skills)) st.skills = cleanList(skills);
    if (Array.isArray(preferredLocations)) st.preferredLocations = cleanList(preferredLocations);
    if (Array.isArray(certificates)) {
      st.certificates = certificates
        .filter((c) => c && c.name)
        .slice(0, 30)
        .map((c) => ({
          id: String(c.id || new mongoose.Types.ObjectId()),
          name: String(c.name).trim(),
          issuer: String(c.issuer || '').trim(),
          year: String(c.year || '').trim()
        }));
    }
    await st.save();
    res.json(st);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- Referrals: student refers a friend → a real lead for their HR ----
router.post('/student-portal/:id/referrals', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const { name, phone, course = '', email = '' } = req.body || {};
    const cleanPhone = String(phone || '').replace(/[^\d+]/g, '');
    if (!name || cleanPhone.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: "Your friend's name and a valid 10-digit mobile number are required" });
    }
    const existing = await StudentLead.findOne({ phone: new RegExp(`${escapeRegex(cleanPhone.slice(-10))}$`) });
    if (existing) return res.status(409).json({ error: 'This number is already registered with our admissions team' });
    const lead = await StudentLead.create({
      fullName: String(name).trim(),
      phone: cleanPhone,
      email: String(email || '').trim().toLowerCase(),
      course: course || st.course,
      branch: st.location || '',
      sourceName: 'Student Referral',
      counselorAssigned: st.hrName || '',
      stage: 'new',
      notes: `Referred by ${st.name} (${st.studentId})`,
      referredByStudentId: st.studentId,
      referredByName: st.name
    });
    await pushNotification({
      audience: 'hr', recipientName: st.hrName || '', type: 'referral',
      title: `New referral from ${st.name}`,
      message: `${lead.fullName} · ${lead.phone} · ${lead.course}. Referred by ${st.name} (${st.studentId}).`,
      studentId: st.studentId, createdBy: st.name
    });
    res.status(201).json(lead);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- Submissions: student → trainer ----
router.post('/student-portal/:id/submissions', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const {
      type,
      title,
      note = '',
      link = '',
      materialId = '',
      fileName = '',
      mimeType = '',
      storageKey = '',
      storageUrl = ''
    } = req.body || {};
    if (!type) return res.status(400).json({ error: 'type is required' });
    // S3 is the only store. Inline file bytes come from a stale client build —
    // reject rather than writing a base64 blob into MongoDB.
    if (req.body?.data) {
      return res.status(400).json({
        error: 'Submission files are stored in AWS S3 only. Inline file data is no longer accepted — please reload the portal and try again.'
      });
    }
    if (!link && !storageKey && !storageUrl) return res.status(400).json({ error: 'Attach a file or share a link' });
    // The bytes never reach this server, so the reported size is all we can
    // enforce the limit against.
    const size = Number(req.body?.fileSize) || 0;
    if (size > MAX_SUBMISSION_BYTES) {
      return res.status(413).json({
        error: `This file is ${(size / (1024 * 1024)).toFixed(1)} MB. The limit for one submission is ${Math.round(
          MAX_SUBMISSION_BYTES / (1024 * 1024)
        )} MB.`
      });
    }
    const doc = await StudentSubmission.create({
      studentId: st.studentId,
      studentName: st.name,
      course: st.course,
      batch: studentBatchOf(st),
      trainerId: st.trainerId || '',
      trainerName: st.trainerName || '',
      type,
      title: title || fileName || type,
      note,
      link,
      materialId,
      fileName,
      mimeType: mimeType || (fileName ? 'application/octet-stream' : ''),
      fileSize: size,
      storageKey: storageKey || '',
      storageUrl: storageUrl || '',
      storageProvider: 'amplify'
    });
    if (type === 'resume' || type === 'video_intro') {
      if (type === 'resume') st.resumeStatus = 'Submitted';
      else st.videoIntroStatus = 'Submitted';
      await st.save();
    }
    if (st.trainerId) {
      await pushNotification({
        audience: 'trainer', recipientId: st.trainerId, recipientName: st.trainerName, type: 'submission',
        title: `New submission from ${st.name}`,
        message: `${doc.title}${note ? ` — ${note}` : ''}`,
        studentId: st.studentId, createdBy: st.name
      });
    }
    const obj = doc.toObject();
    delete obj.data;
    res.status(201).json(obj);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// STUDENT DOCUMENTS (Student Portal → My Documents)
//   Student uploads the file straight to S3 (student-documents/<studentId>/…,
//   write-only for the browser), then saves it here. The file is opened only
//   through /file below, after the login check. HR verifies / rejects.
// ==========================================
const STUDENT_DOC_TYPES = {
  photo: { label: 'Passport-size Photo', required: true },
  aadhaar: { label: 'Aadhaar Card', required: true },
  sslc: { label: '10th Marksheet', required: true },
  hsc: { label: '12th Marksheet', required: true },
  degree: { label: 'Degree / Provisional Certificate', required: true },
  degree_marksheets: { label: 'Degree Marksheets', required: false },
  pan: { label: 'PAN Card', required: false },
  other: { label: 'Other Document', required: false }
};
const MAX_STUDENT_DOC_BYTES = 10 * 1024 * 1024;
const STUDENT_DOC_MIME = /^(application\/pdf|image\/(jpeg|jpg|png|webp|heic|heif))$/i;
const studentDocPrefix = (sid) => `student-documents/${String(sid).replace(/[^a-zA-Z0-9_-]/g, '_')}/`;
const studentDocView = (st) => ({
  types: STUDENT_DOC_TYPES,
  documents: (st.documents || []).map((d) => {
    const o = d.toObject ? d.toObject() : d;
    delete o.storageKey;
    return o;
  }).sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
});
// All required documents verified → tick the handover checklist item
const syncDocumentsChecklist = (st) => {
  const verified = new Set((st.documents || []).filter((d) => d.status === 'Verified').map((d) => d.docType));
  const done = Object.entries(STUDENT_DOC_TYPES).filter(([, t]) => t.required).every(([k]) => verified.has(k));
  if (!st.checklist) st.checklist = {};
  st.checklist.documents = done;
};

router.get('/student-portal/:id/documents', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    res.json(studentDocView(st));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Step 1 of an upload: the server picks the S3 key and signs a 15-minute PUT
// link for it. The browser uploads straight to S3 (no Amplify permission or
// file size limit on this server), then calls POST /documents (step 2).
router.post('/student-portal/:id/documents/upload-url', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const docType = String(req.body?.docType || '');
    const mimeType = String(req.body?.mimeType || '');
    const fileSize = Number(req.body?.fileSize) || 0;
    if (!STUDENT_DOC_TYPES[docType]) return res.status(400).json({ error: 'Choose which document this is.' });
    if (!STUDENT_DOC_MIME.test(mimeType)) return res.status(400).json({ error: 'Upload a PDF or a photo (JPG / PNG).' });
    if (fileSize > MAX_STUDENT_DOC_BYTES) return res.status(413).json({ error: `This file is ${(fileSize / 1048576).toFixed(1)} MB. The limit is 10 MB per document.` });
    if (!isS3Configured()) return res.status(503).json({ error: 'File storage is not configured on the server (AWS keys missing).' });
    const safeName = String(req.body?.fileName || 'document').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'document';
    const storageKey = `${studentDocPrefix(st.studentId)}${docType}/${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${safeName}`;
    const uploadUrl = presignPutUrl({ key: storageKey, expiresIn: 900 });
    if (!uploadUrl) return res.status(503).json({ error: 'File storage is not configured on the server (AWS keys missing).' });
    res.json({ uploadUrl, storageKey });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/student-portal/:id/documents', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const { docType = '', label = '', fileName = '', mimeType = '', storageKey = '' } = req.body || {};
    const fileSize = Number(req.body?.fileSize) || 0;
    if (!STUDENT_DOC_TYPES[docType]) return res.status(400).json({ error: 'Choose which document this is.' });
    if (!storageKey || !String(storageKey).startsWith(studentDocPrefix(st.studentId)) || String(storageKey).includes('..')) {
      return res.status(400).json({ error: 'The file upload did not finish — please try again.' });
    }
    if (!STUDENT_DOC_MIME.test(mimeType)) return res.status(400).json({ error: 'Upload a PDF or a photo (JPG / PNG).' });
    if (fileSize > MAX_STUDENT_DOC_BYTES) return res.status(413).json({ error: `This file is ${(fileSize / 1048576).toFixed(1)} MB. The limit is 10 MB per document.` });
    const otherLabel = String(label || '').trim().slice(0, 80);
    if (docType === 'other' && !otherLabel) return res.status(400).json({ error: 'Type a name for this document (e.g. "Experience letter").' });
    if ((st.documents || []).length >= 40) return res.status(400).json({ error: 'Too many documents — remove an old one first.' });

    st.documents.push({
      docType,
      label: docType === 'other' ? otherLabel : STUDENT_DOC_TYPES[docType].label,
      fileName: String(fileName).slice(0, 200),
      mimeType,
      fileSize,
      storageKey,
      status: 'Submitted',
      uploadedAt: new Date()
    });
    syncDocumentsChecklist(st);
    await st.save();
    if (st.hrName) {
      await pushNotification({
        audience: 'hr', recipientName: st.hrName, type: 'document',
        title: `${st.name} uploaded a document`,
        message: `${docType === 'other' ? otherLabel : STUDENT_DOC_TYPES[docType].label} — open the student profile → Documents to verify.`,
        studentId: st.studentId, createdBy: st.name
      });
    }
    res.status(201).json(studentDocView(st));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/student-portal/:id/documents/:docId', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const doc = st.documents.id(req.params.docId);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    const isStudent = req.user?.department === 'student';
    if (isStudent && doc.status === 'Verified') return res.status(409).json({ error: 'This document is already verified by HR, so it cannot be removed. Ask your HR if it needs to change.' });
    const key = doc.storageKey;
    doc.deleteOne();
    syncDocumentsChecklist(st);
    await st.save();
    if (key && isS3Configured()) deleteObjectIn(s3Bucket(), key).catch((err) => console.warn('Student document delete from S3 failed:', err.message));
    res.json(studentDocView(st));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/student-portal/:id/documents/:docId/file', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const doc = st.documents.id(req.params.docId);
    if (!doc?.storageKey) return res.status(404).json({ error: 'Document not found' });
    const url = signedUrlForStoredFile({ storageKey: doc.storageKey, expiresIn: 900, download: Boolean(req.query.download), fileName: doc.fileName });
    if (!url) return res.status(503).json({ error: 'File storage is not configured on the server.' });
    res.redirect(url);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// HR / Placement verify or reject one document
router.put('/students/:id/documents/:docId/review', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const doc = st.documents.id(req.params.docId);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    const status = String(req.body?.status || '');
    if (!['Verified', 'Rejected'].includes(status)) return res.status(400).json({ error: 'status must be Verified or Rejected' });
    const remark = String(req.body?.remark || '').trim().slice(0, 300);
    if (status === 'Rejected' && !remark) return res.status(400).json({ error: 'Tell the student why it was rejected (e.g. "Photo is blurred").' });
    doc.status = status;
    doc.remark = status === 'Rejected' ? remark : '';
    doc.reviewedBy = req.user?.name || '';
    doc.reviewedAt = new Date();
    syncDocumentsChecklist(st);
    await st.save();
    await pushNotification({
      audience: 'student', recipientId: st.studentId, recipientName: st.name, type: 'document',
      title: status === 'Verified' ? `${doc.label} verified` : `${doc.label} needs to be uploaded again`,
      message: status === 'Verified' ? 'HR has verified your document.' : `Reason: ${remark}. Open My Documents to upload it again.`,
      studentId: st.studentId, createdBy: req.user?.name || 'HR'
    });
    res.json(studentDocView(st));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/student-portal/submissions', async (req, res) => {
  try {
    const { trainerId, studentId, status } = req.query;
    const query = {};
    if (studentId) query.studentId = studentId;
    if (status) query.status = status;
    if (trainerId) {
      const studentIds = (await Student.find({ trainerId }).select('studentId')).map((s) => s.studentId).filter(Boolean);
      query.$or = [{ trainerId }, { studentId: { $in: studentIds } }];
    }
    res.json(await StudentSubmission.find(query).sort({ createdAt: -1 }).limit(300).lean());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/student-portal/submissions/:id/file', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const doc = await StudentSubmission.findById(req.params.id).select('+data');
    if (!doc) return res.status(404).json({ error: 'Submission not found' });
    // Students may only open their own submissions
    if (req.user?.department === 'student' && doc.studentId !== req.user.studentId) return res.status(403).json({ error: 'Not allowed' });
    if (doc.storageUrl || doc.storageKey) {
      const fileUrl = signedUrlForStoredFile({ storageKey: doc.storageKey, storageUrl: doc.storageUrl, expiresIn: 3600, download: Boolean(req.query.download), fileName: doc.fileName }) || doc.storageUrl;
      if (fileUrl) return res.redirect(fileUrl);
    }
    if (!doc.data) return res.status(404).json({ error: 'File not found' });
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    const disposition = req.query.download ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(doc.fileName || 'file')}"`);
    res.send(Buffer.from(doc.data, 'base64'));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Trainer reviews a submission. A resume / video intro review is also written
// to the student record (resumeStatus / videoIntroStatus) for HR & CCCP.
router.put('/student-portal/submissions/:id/review', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const { status, score, feedback = '', reviewedBy = '' } = req.body || {};
    if (!['Approved', 'Needs Revision'].includes(status)) return res.status(400).json({ error: 'Status must be Approved or Needs Revision' });
    if (isTrainerReq(req)) {
      const sub = await StudentSubmission.findById(req.params.id).select('trainerId studentId');
      if (!sub) return res.status(404).json({ error: 'Submission not found' });
      const ok = (sub.trainerId && sub.trainerId === myTrainerId(req)) || trainerOwnsStudent(req, await findStudentByAnyId(sub.studentId));
      if (!ok) return res.status(403).json(NOT_YOUR_STUDENT);
    }
    const set = { status, feedback, reviewedBy, reviewedAt: new Date() };
    if (score !== undefined && score !== '' && score !== null) {
      const n = Number(score);
      if (!Number.isFinite(n) || n < 0 || n > 100) return res.status(400).json({ error: 'Score must be between 0 and 100' });
      set.score = n;
    }
    const doc = await StudentSubmission.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
    if (!doc) return res.status(404).json({ error: 'Submission not found' });
    await notifyStudent(doc.studentId, {
      type: 'submission', title: `${doc.title || 'Submission'}: ${status}`,
      message: [typeof set.score === 'number' && `Score ${set.score}`, feedback].filter(Boolean).join(' · ') || `Reviewed by ${reviewedBy || 'your trainer'}.`,
      createdBy: reviewedBy
    });
    if (doc.type === 'resume' || doc.type === 'video_intro') {
      const owner = await findStudentByAnyId(doc.studentId);
      if (owner) {
        if (doc.type === 'resume') { owner.resumeStatus = status; owner.resumeReviewedAt = set.reviewedAt; }
        else { owner.videoIntroStatus = status; owner.videoIntroReviewedAt = set.reviewedAt; }
        await owner.save();
      }
      await pushNotification({
        audience: 'hr', recipientName: owner?.hrName || '', type: 'placement',
        title: `${doc.type === 'resume' ? 'Resume' : 'Video intro'} ${status.toLowerCase()}: ${doc.studentName}`,
        message: `${reviewedBy || 'Trainer'} reviewed ${doc.studentName}'s ${doc.type === 'resume' ? 'resume' : 'video introduction'}${feedback ? ` — ${feedback}` : ''}.`,
        studentId: doc.studentId, createdBy: reviewedBy
      });
    }
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- Requests: student → trainer (academic) or → HR (admin) ----
router.post('/student-portal/:id/requests', async (req, res) => {
  try {
    const st = await findStudentByAnyId(req.params.id);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const { type, subject = '', message = '', preferredDate = '', details = {} } = req.body || {};
    if (!type) return res.status(400).json({ error: 'type is required' });
    const audience = TRAINER_REQUEST_TYPES.includes(type) ? 'trainer' : 'hr';
    if (audience === 'trainer' && !st.trainerId) {
      return res.status(400).json({ error: 'No trainer has been allocated to you yet. Your HR counsellor will allocate one.' });
    }
    if (type === 'redeem_points') {
      const pts = Math.round(Number(details.points || 0));
      // Points already asked for in open / scheduled redemptions are on hold
      const pending = await StudentRequest.find({ studentId: st.studentId, type: 'redeem_points', status: { $in: ['Open', 'Scheduled'] } }).select('details');
      const held = pending.reduce((a, r) => a + (Number(r.details?.points) || 0), 0);
      const available = Math.max(0, (st.rewardPoints || 0) - held);
      if (!(pts > 0) || pts > available) {
        return res.status(400).json({ error: held ? `Only ${available} points available — ${held} are in a pending redemption` : 'Not enough reward points to redeem' });
      }
    }
    if (type === 'batch_conversion' || /batch\s*conversion/i.test(type) || /batch\s*conversion/i.test(subject)) {
      if (st.batchConversionTicketRaised) {
        return res.status(400).json({ error: 'Batch conversion ticket can only be raised once. Repeat batch conversion ticket requests are not permitted.' });
      }
      const existingReq = await StudentRequest.findOne({
        studentId: st.studentId,
        $or: [{ type: 'batch_conversion' }, { subject: /batch\s*conversion/i }]
      });
      const existingEsc = await Escalation.findOne({
        $and: [
          { $or: [{ studentId: st.studentId }, { raisedBy: new RegExp(escapeRegex(st.studentId), 'i') }] },
          { $or: [{ type: /batch\s*conversion/i }, { category: /batch\s*conversion/i }, { title: /batch\s*conversion/i }] }
        ]
      });
      if (existingReq || existingEsc) {
        st.batchConversionTicketRaised = true;
        st.batchConversionTicketAt = (existingReq || existingEsc).createdAt || new Date();
        st.batchConversionTicketId = (existingReq?._id || existingEsc?._id)?.toString() || '';
        await st.save().catch(() => {});
        return res.status(400).json({ error: 'Batch conversion ticket can only be raised once. Repeat batch conversion ticket requests are not permitted.' });
      }
      st.batchConversionTicketRaised = true;
      st.batchConversionTicketAt = new Date();
      await st.save().catch(() => {});
    }

    if (type === 'break_request') {
      const reasonCategory = String(details?.reasonCategory || subject || '').trim();
      const explanation = String(message || details?.explanation || '').trim();
      const startDate = String(details?.startDate || preferredDate || '').trim();
      const endDate = String(details?.endDate || details?.returnDate || '').trim();
      const documentKey = details?.documentKey || '';
      const documentName = details?.documentName || details?.fileName || '';
      if (details?.documentData || details?.data) {
        return res.status(400).json({
          error: 'Supporting documents are stored in AWS S3 only. Inline file data is no longer accepted — please reload the portal and try again.'
        });
      }

      if (!reasonCategory) {
        return res.status(400).json({ error: 'A valid reason category is required for a break request (e.g. Medical, Exams, Emergency, Relocation).' });
      }
      if (!explanation || explanation.length < 5) {
        return res.status(400).json({ error: 'Please provide a valid, detailed explanation for your planned break.' });
      }
      if (!startDate || !endDate) {
        return res.status(400).json({ error: 'Both break start date and return date are required.' });
      }
      if (!documentKey && !documentName) {
        return res.status(400).json({ error: 'Supporting documentation is mandatory for break requests (e.g., medical certificate, exam schedule, employer letter).' });
      }

      // Track pending prior approval on student record
      st.breakStatus = 'pending_approval';
      st.breakStartDate = startDate;
      st.breakEndDate = endDate;
      st.breakReason = reasonCategory;
      await st.save().catch(() => {});
    }

    if (type === 'exam_booking') {
      if (!st.examApprovedByTrainer) {
        return res.status(400).json({
          error: 'AAPC / Certification Exam booking requires prior approval from your respective trainer. Your trainer must verify syllabus completion, assessment performance, and overall readiness before an exam slot request can be submitted.'
        });
      }
    }

    let mockAttemptNumber = 1;
    if (type === 'mock_interview') {
      const existingMocks = await StudentRequest.find({
        studentId: st.studentId,
        type: 'mock_interview',
        status: { $in: ['Open', 'Scheduled', 'Resolved'] }
      }).sort({ createdAt: 1 });

      if (existingMocks.length >= 2) {
        return res.status(400).json({
          error: 'Maximum mock interview allowance reached. Students receive up to two mock interview attempts to assess and improve interview readiness.'
        });
      }

      const activeMock = existingMocks.find(m => ['Open', 'Scheduled'].includes(m.status));
      if (activeMock) {
        return res.status(400).json({
          error: 'You already have an active mock interview request. Please complete your current attempt before scheduling your next attempt.'
        });
      }

      mockAttemptNumber = existingMocks.length + 1; // Attempt 1 (initial assessment) or Attempt 2 (readiness improvement)
      st.mockInterviewAttemptsCount = Math.max(st.mockInterviewAttemptsCount || 0, mockAttemptNumber);
      st.mockInterview = `Attempt ${mockAttemptNumber} Requested`;
      await st.save().catch(() => {});
    }

    const doc = await StudentRequest.create({
      studentId: st.studentId,
      studentName: st.name,
      course: st.course,
      batch: studentBatchOf(st),
      type,
      audience,
      attemptNumber: type === 'mock_interview' ? mockAttemptNumber : 1,
      trainerId: audience === 'trainer' ? st.trainerId : (st.trainerId || ''),
      trainerName: audience === 'trainer' ? st.trainerName : (st.trainerName || ''),
      hrName: st.hrName || '',
      subject: type === 'break_request'
        ? `Break Request: ${details?.reasonCategory || subject || 'Official Break'}`
        : type === 'mock_interview'
        ? `Mock Interview — Attempt ${mockAttemptNumber} of 2 (${mockAttemptNumber === 1 ? 'Initial Assessment' : 'Readiness Improvement'})`
        : subject,
      message,
      preferredDate,
      startDate: details?.startDate || preferredDate || '',
      endDate: details?.endDate || details?.returnDate || '',
      reasonCategory: details?.reasonCategory || subject || '',
      documentName: details?.documentName || details?.fileName || '',
      documentMimeType: details?.documentMimeType || details?.mimeType || '',
      documentKey: details?.documentKey || '',
      documentStorageUrl: details?.documentStorageUrl || '',
      details: {
        ...details,
        ...(type === 'mock_interview' ? {
          attemptNumber: mockAttemptNumber,
          isImprovementAttempt: mockAttemptNumber === 2,
          priorScore: mockAttemptNumber === 2 ? st.mockScore : null
        } : {})
      }
    });

    if (doc.documentName) {
      doc.documentUrl = `/api/student-portal/requests/${doc._id}/document`;
      await doc.save();
    }

    await pushNotification({
      audience,
      recipientId: audience === 'trainer' ? st.trainerId : '',
      recipientName: audience === 'trainer' ? st.trainerName : (st.hrName || ''),
      type: `request_${type}`,
      title: type === 'break_request' ? `Student Break Request: ${st.name}` : `${st.name}: ${subject || type.replace(/_/g, ' ')}`,
      message: type === 'break_request'
        ? `Break planned: ${details?.startDate || preferredDate} to ${details?.endDate || details?.returnDate} (${details?.reasonCategory || subject}). Prior approval required.`
        : [message, preferredDate ? `Preferred: ${preferredDate}` : ''].filter(Boolean).join(' · '),
      studentId: st.studentId, createdBy: st.name
    });
    if (type === 'exam_booking') {
      await pushNotification({
        audience: 'cccp', type: 'exam',
        title: `Exam slot request: ${st.name}`,
        message: [subject, preferredDate ? `Preferred: ${preferredDate}` : '', message].filter(Boolean).join(' · '),
        studentId: st.studentId, createdBy: st.name
      });
    }
    res.status(201).json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/student-portal/requests', async (req, res) => {
  try {
    const { audience, trainerId, studentId, status } = req.query;
    const query = {};
    if (audience) query.audience = audience;
    if (studentId) query.studentId = studentId;
    if (status) query.status = status;
    if (trainerId) {
      const studentIds = (await Student.find({ trainerId }).select('studentId')).map((s) => s.studentId).filter(Boolean);
      query.$or = [{ trainerId }, { studentId: { $in: studentIds } }];
    }
    const reqBranch = requestBranchScope(req);
    if (reqBranch) {
      // Branch Head: requests from their own branch's students only
      const bRx = new RegExp(escapeRegex(reqBranch), 'i');
      const ids = (await Student.find({ $or: [{ branch: bRx }, { leadBranch: bRx }, { location: bRx }] }).select('studentId').lean())
        .map((s) => s.studentId).filter(Boolean);
      query.$and = [{ studentId: { $in: ids } }];
    }
    const docs = await StudentRequest.find(query).sort({ createdAt: -1 }).limit(300);
    res.json(docs.map((d) => {
      const obj = d.toObject();
      obj.hasDocument = Boolean(d.documentName);
      if (d.documentName) {
        obj.documentUrl = `/api/student-portal/requests/${d._id}/document`;
      }
      return obj;
    }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Download / stream supporting document for a student request
router.get('/student-portal/requests/:id/document', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const doc = await StudentRequest.findById(req.params.id).select('+documentData');
    if (!doc) return res.status(404).json({ error: 'Request not found' });
    // Current rows: the document is in S3, so hand the client straight to it.
    if (doc.documentStorageUrl) return res.redirect(doc.documentStorageUrl);
    // Legacy rows only: bytes stored base64-inline before the S3-only move.
    if (!doc.documentData) return res.status(404).json({ error: 'No supporting document attached' });

    const raw = String(doc.documentData);
    const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
    const buf = Buffer.from(base64, 'base64');
    const mime = doc.documentMimeType || 'application/octet-stream';
    const filename = doc.documentName || `supporting-document-${doc.studentId}.pdf`;

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(filename)}"`);
    res.setHeader('Content-Length', buf.length);
    res.send(buf);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/student-portal/requests/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const { status, response = '', scheduledFor = '', respondedBy = '', mockScore } = req.body || {};
    if (!['Open', 'Scheduled', 'Resolved', 'Declined'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    if (mockScore !== undefined && mockScore !== '' && mockScore !== null) {
      const n = Number(mockScore);
      if (!Number.isFinite(n) || n < 0 || n > 100) return res.status(400).json({ error: 'Mock score must be between 0 and 100' });
    }
    const doc = await StudentRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Request not found' });
    if (isTrainerReq(req)) {
      if (doc.audience !== 'trainer') return res.status(403).json({ error: 'Fee, reward-point, break and profile requests are handled by HR.' });
      const ok = (doc.trainerId && doc.trainerId === myTrainerId(req)) || trainerOwnsStudent(req, await findStudentByAnyId(doc.studentId));
      if (!ok) return res.status(403).json(NOT_YOUR_STUDENT);
    }
    const wasResolved = doc.status === 'Resolved';
    if (wasResolved && status !== 'Resolved' && doc.type === 'redeem_points') {
      return res.status(400).json({ error: 'This redemption is already approved and the points were deducted' });
    }
    if (doc.type === 'redeem_points' && status === 'Resolved' && !wasResolved) {
      const owner = await findStudentByAnyId(doc.studentId);
      const pts = Number(doc.details?.points || 0);
      if (owner && pts > (owner.rewardPoints || 0)) {
        return res.status(400).json({ error: `${owner.name} now has only ${owner.rewardPoints || 0} points — decline this request or ask for a smaller redemption` });
      }
    }
    doc.status = status;
    doc.response = response;
    doc.scheduledFor = scheduledFor || doc.scheduledFor;
    doc.respondedBy = respondedBy;
    doc.respondedAt = new Date();
    await doc.save();
    const st = await findStudentByAnyId(doc.studentId);
    if (st) {
      // Mock interview done → reflect on the student record HR & CCCP read with Two Attempts tracking
      if (doc.type === 'mock_interview') {
        const attemptNum = doc.attemptNumber || doc.details?.attemptNumber || 1;
        if (status === 'Scheduled') {
          st.mockInterview = `Attempt ${attemptNum} Scheduled`;
        } else if (status === 'Resolved') {
          st.mockInterview = `Completed (Attempt ${attemptNum}/2)`;
        } else if (status === 'Declined') {
          st.mockInterview = 'Declined';
        }

        const scoreVal = (mockScore !== undefined && mockScore !== '' && mockScore !== null) ? Number(mockScore) : null;
        if (scoreVal !== null) {
          st.mockScore = scoreVal;
          st.interviewPrepScore = scoreVal;
          st.readinessScore = computeReadiness(st);
          doc.details = { ...(doc.details || {}), mockScore: scoreVal, attemptNumber: attemptNum };
          await doc.save();
        }

        // Maintain array of attempts in st.mockInterviewAttempts
        if (!Array.isArray(st.mockInterviewAttempts)) st.mockInterviewAttempts = [];
        const existingAttemptIdx = st.mockInterviewAttempts.findIndex(a => (a.requestId && a.requestId === String(doc._id)) || a.attemptNumber === attemptNum);
        const attemptEntry = {
          attemptNumber: attemptNum,
          requestId: String(doc._id),
          date: new Date(),
          score: scoreVal,
          feedback: response || doc.response || '',
          conductedBy: respondedBy || doc.respondedBy || st.trainerName,
          status: status === 'Resolved' ? 'Completed' : status,
          improvementNotes: req.body?.improvementNotes || ''
        };
        if (existingAttemptIdx >= 0) {
          st.mockInterviewAttempts[existingAttemptIdx] = attemptEntry;
        } else {
          st.mockInterviewAttempts.push(attemptEntry);
        }
        st.mockInterviewAttemptsCount = st.mockInterviewAttempts.filter(a => a.status === 'Completed').length;
        await st.save();

        if (status === 'Resolved') {
          await pushNotification({
            audience: 'student',
            recipientId: st.studentId,
            recipientName: st.name,
            type: 'mock_interview_result',
            title: `Mock Interview ${attemptNum}/2 Completed · Score: ${scoreVal != null ? scoreVal + '%' : 'Graded'}`,
            message: `Your trainer ${respondedBy || st.trainerName || 'Trainer'} has evaluated Attempt ${attemptNum} of 2.${attemptNum === 1 ? ' Review your feedback to prepare for Attempt 2.' : ' Both mock interview attempts are now complete.'}`,
            studentId: st.studentId,
            createdBy: respondedBy || st.trainerName
          }).catch(() => {});
        }
      }
      // AAPC exam slot booked by HR / exam cell → shown on the student record
      if (doc.type === 'exam_booking' && ['Scheduled', 'Resolved'].includes(status)) {
        if (!st.examApprovedByTrainer) {
          return res.status(400).json({
            error: `Cannot schedule AAPC exam for ${st.name}: Respective trainer approval is required. The trainer must verify syllabus completion, assessments, and overall readiness first.`
          });
        }
        st.examStatus = status === 'Resolved' ? 'Exam Booked' : 'Exam Scheduled';
        if (doc.scheduledFor) st.examDate = doc.scheduledFor;
        await st.save();
      }
      // Approved redemption → deduct the points once
      if (doc.type === 'redeem_points' && status === 'Resolved' && !wasResolved) {
        st.rewardPoints = Math.max(0, (st.rewardPoints || 0) - Number(doc.details?.points || 0));
        await st.save();
      }
      // Student Break Request: Prior approval from relevant authority
      if (doc.type === 'break_request') {
        if (status === 'Resolved') {
          st.breakStatus = 'approved';
          st.breakStartDate = doc.startDate;
          st.breakEndDate = doc.endDate;
          st.breakReason = doc.reasonCategory || doc.subject;
          st.breakApprovedBy = respondedBy || req.user?.name || 'Authority';
          st.breakApprovedAt = new Date();
          st.statusGroup = 'on_hold'; // Place on approved break hold
          await st.save();

          if (st.trainerId) {
            await pushNotification({
              audience: 'trainer',
              recipientId: st.trainerId,
              recipientName: st.trainerName,
              type: 'student_break_approved',
              title: `Break Approved: ${st.name}`,
              message: `${st.name} approved for official break from ${doc.startDate} to ${doc.endDate} (${doc.reasonCategory || doc.subject}). Status set to On Hold.`,
              studentId: st.studentId,
              createdBy: respondedBy || 'Authority'
            }).catch(() => {});
          }
        } else if (status === 'Declined') {
          st.breakStatus = 'none';
          if (st.statusGroup === 'on_hold') {
            st.statusGroup = 'in_course';
          }
          await st.save();
        }
      }
    }
    await notifyStudent(doc.studentId, {
      type: 'request', title: `${doc.subject || doc.type.replace(/_/g, ' ')}: ${status === 'Resolved' ? (doc.type === 'break_request' ? 'Break Approved' : 'Resolved') : status}`,
      message: doc.type === 'break_request' && status === 'Resolved'
        ? `Official break from ${doc.startDate} to ${doc.endDate} has been approved by ${respondedBy || 'Authority'}.${response ? ` Note: ${response}` : ''}`
        : [doc.scheduledFor && `Scheduled for ${doc.scheduledFor}`, response].filter(Boolean).join(' · ') || `Updated by ${respondedBy || (doc.audience === 'hr' ? 'your HR' : 'your trainer')}.`,
      createdBy: respondedBy
    });
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// LIVE CLASS — Class Session Room ⇄ Student Portal
//   1. Trainer starts: a fresh Zoom meeting is created on the trainer's own
//      Zoom user (Trainer.zoomEmail, else ZOOM_HOST_EMAIL). Falls back to the
//      trainer's fixed Class Zoom Link when the Zoom API is not configured.
//   2. Trainer joins as HOST (signature role 1 + ZAK) inside the dashboard.
//   3. Students of that batch join from their portal (role 0). Every join is
//      logged so the trainer can mark attendance from it.
//   4. Trainer ends: the Zoom meeting is closed for everyone, and the join
//      log is returned for one-click attendance.
// ==========================================
const LATE_AFTER_MIN = 15;

// The first version kept one row per trainer+batch (unique index). Drop that
// index once so every class session gets its own record.
let liveIndexesSynced = false;
async function ensureLiveIndexes() {
  if (liveIndexesSynced) return;
  liveIndexesSynced = true;
  try { await LiveClassSession.syncIndexes(); } catch (e) { console.warn('LiveClassSession index sync:', e.message); }
}

const sessionTrainerId = (req) => {
  // 'LEADER' was a client placeholder shared by every leader without a trainer
  // id — one leader starting a class then closed another leader's live class.
  const raw = String(req.body?.trainerId || req.query?.trainerId || '').trim();
  const fromBodyOrQuery = raw === 'LEADER' ? '' : raw;
  if (fromBodyOrQuery) return fromBodyOrQuery;

  const fromUser = String(req.user?.trainerId || (isTrainerReq(req) ? myTrainerId(req) : '') || '').trim();
  if (fromUser) return fromUser;

  const fallbackId = String(req.user?._id || req.user?.id || req.user?.userId || '').trim();
  if (fallbackId) return fallbackId;

  const fallbackName = String(req.user?.name || req.user?.userName || req.user?.role || '').trim();
  if (fallbackName) return fallbackName;

  return 'LEADER';
};

// Trainer-facing view (includes the join log and notes)
const trainerSessionView = (sess) => sess && ({
  sessionId: sess._id.toString(),
  isLive: isSessionLive(sess),
  trainerId: sess.trainerId,
  trainerName: sess.trainerName,
  batch: sess.batch,
  topic: sess.topic,
  startedAt: sess.startedAt,
  endedAt: sess.endedAt,
  meetingSource: sess.meetingSource,
  zoomMeetingId: sess.zoomMeetingId,
  roomName: sess.roomName || '',
  joins: (sess.joins || []).map((j) => {
    const dur = typeof j.durationMinutes === 'number' && j.durationMinutes > 0
      ? j.durationMinutes
      : (j.joinedAt ? Math.max(0, Math.round(((j.lastJoinAt || sess.endedAt || (isSessionLive(sess) ? new Date() : sess.updatedAt)) - new Date(j.joinedAt)) / 60000)) : 0);
    return {
      studentId: j.studentId,
      name: j.name,
      joinedAt: j.joinedAt,
      lastJoinAt: j.lastJoinAt,
      durationMinutes: dur,
      eligibleForPresent: dur >= 105,
      late: Boolean(sess.startedAt && j.joinedAt && (new Date(j.joinedAt) - new Date(sess.startedAt)) > LATE_AFTER_MIN * 60000)
    };
  }),
  notes: sess.notes || [],
  attendanceSaved: sess.attendanceSaved
});

const zoomApiConfigured = () => Boolean(process.env.ZOOM_ACCOUNT_ID && process.env.ZOOM_S2S_CLIENT_ID && process.env.ZOOM_S2S_CLIENT_SECRET);

async function classZoomHosts(trainer) {
  const hosts = [];
  const add = (h) => { h = String(h || '').trim().toLowerCase(); if (h && !hosts.includes(h)) hosts.push(h); };
  add(trainer?.zoomEmail);
  zoomHostPool().forEach(add);
  add(sharedZoomHost());
  add('me');
  return hosts;
}

// Create the Zoom meeting for one class session. Picks the trainer's own Zoom
// user, else a FREE host from the pool. A host that is running another
// trainer's class or demo is skipped — it is never ended to make room.
async function createClassZoomMeeting(sess, trainer) {
  return withZoomAllocLock(() => allocateClassZoomMeeting(sess, trainer));
}
async function allocateClassZoomMeeting(sess, trainer) {
  const hosts = await classZoomHosts(trainer);
  const me = {
    trainerId: String(sess.trainerId || trainer?.trainerId || '').trim(),
    trainerName: String(sess.trainerName || trainer?.trainerName || '').trim().toLowerCase()
  };
  const ownHost = String(trainer?.zoomEmail || '').trim().toLowerCase();
  const limit = zoomMeetingsPerHost();
  let lastError = null;
  const busy = [];

  for (const host of hosts) {
    try {
      const usage = await zoomHostUsage(host, me, { exceptSessionId: sess._id });
      // The trainer's own Zoom user is "dedicated" only if no other trainer was given the same email
      const sharedWithOthers = ownHost && host === ownHost
        ? await Trainer.exists({ zoomEmail: exactNameRx(host), trainerId: { $ne: me.trainerId } })
        : false;
      const dedicated = host === ownHost && !sharedWithOthers;
      // On someone else's / a shared user, a meeting we didn't create may be a
      // real class started by hand — treat it as busy, never end it.
      const inUse = usage.others.size + (dedicated ? 0 : usage.unknown.length);
      if (inUse >= limit || (!dedicated && usage.listError)) {
        busy.push(host);
        continue;
      }
      // Clear only this trainer's own left-overs (and, on their own dedicated
      // user, stray meetings) so Zoom lets the new one start.
      const toEnd = dedicated ? [...usage.mineStale, ...usage.unknown] : usage.mineStale;
      if (toEnd.length && inUse + toEnd.length >= limit) {
        await Promise.all(toEnd.map(endZoomMeeting));
        await new Promise((r) => setTimeout(r, 1000));
      }
      const r = await zoomApi(`/users/${encodeURIComponent(host)}/meetings`, {
        method: 'POST',
        body: {
          topic: `${sess.batch}${sess.topic ? ` – ${sess.topic}` : ''}`.slice(0, 190),
          type: 1, // instant meeting
          timezone: 'Asia/Kolkata',
          settings: {
            join_before_host: false, // students wait until the trainer is in
            waiting_room: false,
            meeting_authentication: false,
            host_video: true,
            participant_video: false,
            mute_upon_entry: true
          }
        }
      });
      if (r.ok && r.data?.id) {
        sess.zoomMeetingId = String(r.data.id);
        sess.zoomHostEmail = host;
        sess.zoomJoinUrl = r.data.join_url || '';
        sess.zoomPassword = r.data.password || (r.data.join_url?.match(/[?&]pwd=([^&]+)/) || [])[1] || '';
        sess.meetingSource = 'zoom_api';
        // Saved inside the allocation lock so the next trainer sees this host as taken
        await sess.save();
        if (busy.length) console.warn(`[zoom-class] ${sess.batch}: skipped busy host(s) ${busy.join(', ')} → using ${host}`);
        return;
      }
      const msg = r.data?.message || `Zoom HTTP ${r.status}`;
      lastError = new Error(msg);
      if (r.data?.code === 1001 || msg.toLowerCase().includes('user does not exist')) {
        console.warn(`[zoom-class] Host '${host}' does not exist in Zoom Account, trying fallback host...`);
        continue;
      }
      console.warn(`[zoom-class] Meeting creation failed for host '${host}':`, msg);
    } catch (err) {
      lastError = err;
    }
  }
  if (busy.length && !lastError) {
    lastError = new Error(`Every Zoom host is busy with another trainer's class (${busy.join(', ')}). Give ${sess.trainerName || 'this trainer'} their own licensed Zoom user (Trainer → Zoom email), or add more licensed users to ZOOM_HOST_POOL.`);
    lastError.status = 409;
  }

  // If Zoom API fails for all candidate hosts, check if trainer has fixed classZoomLink
  if (trainer?.classZoomLink) {
    const m = trainer.classZoomLink.match(/\/j\/(\d+)/);
    sess.zoomMeetingId = m ? m[1] : '';
    sess.zoomPassword = decodeURIComponent((trainer.classZoomLink.match(/[?&]pwd=([^&]+)/) || [])[1] || '');
    sess.zoomJoinUrl = trainer.classZoomLink;
    sess.meetingSource = 'class_link';
    return;
  }

  const primaryHost = String(trainer?.zoomEmail || sharedZoomHost() || '').trim().toLowerCase();
  const errMsg = lastError?.message || `Zoom could not create the class meeting`;
  if (errMsg.toLowerCase().includes('user does not exist')) {
    const err = new Error(`Zoom user '${primaryHost}' does not exist in your company Zoom account. Add ${primaryHost} to your Zoom Account users in Zoom Admin Portal, or add a fixed Class Zoom Link on the trainer profile.`);
    err.status = 400;
    throw err;
  }
  const err = new Error(errMsg);
  err.status = lastError?.status || 502;
  throw err;
}

// ---- Class time window ------------------------------------------------------
// A trainer can start a batch's class only until its scheduled slot ends
// (10–11 AM batch → Start Class is closed from 11:00 AM IST). After that the
// day's class shows as "This batch was not taken". All times are IST.
const IST_OFFSET_MIN = 330;
const istNowMinutes = () => { const d = new Date(Date.now() + IST_OFFSET_MIN * 60000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const istTodayStart = () => { const d = new Date(Date.now() + IST_OFFSET_MIN * 60000); d.setUTCHours(0, 0, 0, 0); return new Date(d.getTime() - IST_OFFSET_MIN * 60000); };
const fmtSlotMin = (m) => { const h = Math.floor(m / 60) % 24; const mm = String(m % 60).padStart(2, '0'); return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`; };

async function batchClassWindow(batch, trainerId) {
  const key = batchMatchKey(batch);
  let slot = '';
  const exact = await Batch.findOne({ batchName: batch }).select('scheduledTime').lean();
  if (exact?.scheduledTime) slot = exact.scheduledTime;
  if (!slot && trainerId) {
    const tr = await Trainer.findOne({ trainerId }).select('scheduledClasses').lean();
    slot = (tr?.scheduledClasses || []).find((c) => batchMatchKey(c.batch || '') === key)?.timeSlot || '';
  }
  if (!slot) {
    const st = await Student.findOne({ batchName: batch, batchTiming: { $nin: ['', null] } }).select('batchTiming').lean();
    slot = st?.batchTiming || '';
  }
  const { startMin, endMin } = parseTimeSlotMinutes(slot);
  // No readable time slot → never block (old / one-off batches keep working)
  if (startMin == null || endMin == null || endMin <= startMin) return { slot, state: 'unknown' };
  const now = istNowMinutes();
  const takenToday = await LiveClassSession.exists({ batch, startedAt: { $gte: istTodayStart() } });
  const state = now >= endMin ? (takenToday ? 'completed' : 'not_taken') : now < startMin ? 'upcoming' : 'open';
  return { slot, startMin, endMin, start: fmtSlotMin(startMin), end: fmtSlotMin(endMin), state, takenToday: Boolean(takenToday) };
}

const classWindowError = (w) => (w.state === 'not_taken'
  ? `This batch was not taken today — class time ${w.start} – ${w.end} is over, so the class can no longer be started.`
  : `Today's class time for this batch (${w.start} – ${w.end}) is over — the class can no longer be started.`);

// Start Class screen asks this to show Start / "This batch was not taken"
router.get('/trainer/live-class/window', async (req, res) => {
  try {
    const batch = String(req.query?.batch || '').trim();
    if (!batch) return res.status(400).json({ error: 'batch is required' });
    res.json(await batchClassWindow(batch, sessionTrainerId(req)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET the trainer's live session (with join log)
router.get('/trainer/live-class', async (req, res) => {
  try {
    const trainerId = sessionTrainerId(req);
    const { batch } = req.query;
    if (!trainerId && !batch) return res.status(400).json({ error: 'trainerId or batch is required' });
    const query = { isLive: true };
    if (trainerId) query.trainerId = trainerId;
    if (batch) query.batch = batch;
    const list = await LiveClassSession.find(query).sort({ startedAt: -1 });
    res.json(list.filter(isSessionLive).map(trainerSessionView));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// START a class session
// ---- Automatic full-class recording (LiveKit Egress → S3) -----------------
// Starts when the trainer enters the room, stops at End Class. Trainer, Head of
// Trainer, Managers and TLs watch it from Class Recordings.
async function ensureClassRecording(sessId) {
  if (!classRecordingEnabled() || !isS3Configured()) return;
  // Claim it so two joins (reload / second device) never start two recorders
  const sess = await LiveClassSession.findOneAndUpdate(
    {
      _id: sessId, isLive: true, meetingSource: 'livekit',
      $or: [{ 'classRecording.status': { $in: ['', null] } }, { 'classRecording.status': { $exists: false } },
        { 'classRecording.status': 'failed', 'classRecording.startedAt': { $lt: new Date(Date.now() - 60 * 1000) } }]
    },
    { $set: { 'classRecording.status': 'starting', 'classRecording.startedAt': new Date(), 'classRecording.error': '' } },
    { new: true }
  );
  if (!sess) return;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(sess.startedAt || new Date());
  const safe = (v) => String(v || 'class').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);
  const key = `class-recordings/${safe(sess.batch)}/${day}_${safe(sess.trainerName)}_${sess._id}.mp4`;
  try {
    const { egressId } = await startRoomRecording(sess.roomName, key);
    await LiveClassSession.updateOne({ _id: sess._id }, { $set: { 'classRecording.status': 'recording', 'classRecording.egressId': egressId, 'classRecording.key': key } });
  } catch (e) {
    console.warn('[class-recording] start failed:', sess.batch, e.message);
    await LiveClassSession.updateOne({ _id: sess._id }, { $set: { 'classRecording.status': 'failed', 'classRecording.error': String(e.message).slice(0, 300) } });
  }
}
async function stopClassRecording(s) {
  const st = s?.classRecording?.status;
  if (!['recording', 'starting'].includes(st)) return;
  await stopRoomRecording(s.classRecording.egressId);
  await LiveClassSession.updateOne({ _id: s._id }, { $set: { 'classRecording.status': s.classRecording.key ? 'processing' : 'failed', 'classRecording.stoppedAt': new Date() } });
}
// processing → ready once the MP4 is in S3 (LiveKit uploads it a little after the class ends)
async function refreshClassRecordings(list) {
  const now = Date.now();
  await Promise.all(list.map(async (s) => {
    const cr = s.classRecording || {};
    const ended = !s.isLive || !isSessionLive(s);
    if (!cr.key) return;
    if (!(cr.status === 'processing' || (cr.status === 'recording' && ended))) return;
    const head = await headObject(cr.key);
    const set = {};
    if (head && head.size > 0) Object.assign(set, { 'classRecording.status': 'ready', 'classRecording.readyAt': new Date(), 'classRecording.sizeBytes': head.size });
    else if (now - new Date(cr.stoppedAt || s.endedAt || s.startedAt).getTime() > 6 * 36e5) Object.assign(set, { 'classRecording.status': 'failed', 'classRecording.error': 'Recording file not found' });
    if (Object.keys(set).length) {
      await LiveClassSession.updateOne({ _id: s._id }, { $set: set });
      s.classRecording = { ...cr, status: set['classRecording.status'], sizeBytes: set['classRecording.sizeBytes'] || cr.sizeBytes, error: set['classRecording.error'] || '' };
    }
  }));
}

// Class Recordings list — trainer: own classes · Head / Managers / TLs: all trainers
router.get('/trainer/class-recordings', async (req, res) => {
  try {
    const leader = isTrainerLeader(req);
    const myId = sessionTrainerId(req);
    if (!leader && !myId) return res.status(403).json({ error: 'Trainers only' });
    const q = { meetingSource: 'livekit', 'classRecording.status': { $in: ['recording', 'starting', 'processing', 'ready', 'failed'] } };
    if (!leader) q.trainerId = myId;
    else if (req.query.trainerId && req.query.trainerId !== 'all') q.trainerId = String(req.query.trainerId);
    if (req.query.batch && req.query.batch !== 'all') q.batch = String(req.query.batch);
    const day = (v, end) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? new Date(`${v}T${end ? '23:59:59.999' : '00:00:00'}+05:30`) : null);
    const from = day(req.query.from, false); const to = day(req.query.to, true);
    if (from || to) q.startedAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const [list, total] = await Promise.all([
      LiveClassSession.find(q).sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit)
        .select('trainerId trainerName batch course topic startedAt endedAt isLive joins classRecording').lean(),
      LiveClassSession.countDocuments(q)
    ]);
    await refreshClassRecordings(list);
    res.json({
      total, page, limit,
      recordings: list.map((s) => ({
        sessionId: String(s._id), trainerId: s.trainerId, trainerName: s.trainerName, batch: s.batch, course: s.course, topic: s.topic,
        startedAt: s.startedAt, endedAt: s.endedAt, isLive: isSessionLive(s), students: (s.joins || []).length,
        durationMin: s.endedAt && s.startedAt ? Math.round((new Date(s.endedAt) - new Date(s.startedAt)) / 60000) : null,
        status: s.classRecording?.status || '', sizeMb: s.classRecording?.sizeBytes ? Math.round(s.classRecording.sizeBytes / 1048576) : 0,
        error: s.classRecording?.error || ''
      }))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Watch / download link for one class recording (signed, 3 hours)
router.get('/trainer/class-recordings/:id/url', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid session' });
    const s = await LiveClassSession.findById(req.params.id).select('trainerId trainerName batch startedAt isLive endedAt classRecording').lean();
    if (!s?.classRecording?.key) return res.status(404).json({ error: 'No recording for this class' });
    if (!isTrainerLeader(req) && s.trainerId !== sessionTrainerId(req)) return res.status(403).json(NOT_YOUR_RECORD);
    if (s.classRecording.status !== 'ready') {
      await refreshClassRecordings([s]);
      if (s.classRecording.status !== 'ready') return res.status(409).json({ error: 'The recording is still being saved — try again in a few minutes.' });
    }
    const download = req.query.download === '1';
    const url = signedUrlForStoredFile({ storageKey: s.classRecording.key, expiresIn: 3 * 3600, download, fileName: s.classRecording.key.split('/').pop() });
    if (!url) return res.status(503).json({ error: 'Storage is not configured on the server.' });
    res.json({ url });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/trainer/live-class/start', async (req, res) => {
  try {
    await ensureLiveIndexes();
    const trainerId = sessionTrainerId(req);
    const batch = String(req.body?.batch || req.body?.batchName || req.query?.batch || '').trim();
    const topic = String(req.body?.topic || '').trim();
    if (!trainerId || !batch) return res.status(400).json({ error: 'trainerId and batch are required' });
    if (!livekitConfigured()) return res.status(503).json({ error: LIVEKIT_NOT_CONFIGURED });
    const trainer = await Trainer.findOne({ trainerId });
    const trainerName = trainer?.trainerName || req.user?.name || req.body?.trainerName || '';

    // A batch is run by its own trainer. Leaders watch other trainers' classes
    // from Today's Classes (join as observer) instead of starting them.
    const owner = await Batch.findOne({ batchName: batch }).select('trainerId trainerName').lean();
    if (owner?.trainerId && owner.trainerId !== trainerId) {
      return res.status(403).json({ error: `${batch} belongs to ${owner.trainerName || 'another trainer'}. Only they can start it — you can join it as an observer from Today's Classes once it is live.` });
    }

    // Already live for this batch → resume it (page reload / second device).
    // Old Zoom sessions are not resumed — they are closed below and replaced.
    const existing = await LiveClassSession.findOne({ trainerId, batch, isLive: true }).sort({ startedAt: -1 });
    if (existing && isSessionLive(existing) && existing.meetingSource === 'livekit') return res.json(trainerSessionView(existing));

    // Class time is over → no new class for this batch today
    const win = await batchClassWindow(batch, trainerId);
    if (win.state === 'not_taken' || win.state === 'completed') {
      return res.status(403).json({ error: classWindowError(win), code: win.state === 'not_taken' ? 'BATCH_NOT_TAKEN' : 'CLASS_TIME_OVER', window: win });
    }

    // One live class per trainer: close anything else still open
    const stale = await LiveClassSession.find({ trainerId, isLive: true });
    for (const s of stale) {
      if (s.meetingSource === 'zoom_api' && s.zoomMeetingId) await endZoomMeeting(s.zoomMeetingId);
      if (s.meetingSource === 'livekit') { await stopClassRecording(s); await endLivekitRoom(s.roomName); }
      s.isLive = false;
      s.endedAt = new Date();
      await s.save();
    }

    const sample = await Student.findOne({ trainerId, $or: [{ batchName: batch }, { course: batch }] }).select('course');
    const sess = new LiveClassSession({
      trainerId,
      trainerName,
      batch,
      course: sample?.course || '',
      topic: String(topic).trim(),
      isLive: true,
      startedAt: new Date()
    });

    // ThoughtFlows Live Classroom (LiveKit) — one private room per session
    sess.meetingSource = 'livekit';
    sess.roomName = classRoomName(sess);
    await sess.save();
    await notifyBatch(batch, {
      type: 'live', title: `${trainerName || 'Your trainer'} is live now`,
      message: `${sess.topic || 'Class'} has started — open Live Classes to join.`, createdBy: trainerName
    });
    res.json(trainerSessionView(sess));
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
});

// Trainer joins their own session as HOST
router.get('/trainer/live-class/:id/join', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid session' });
    const sess = await LiveClassSession.findById(req.params.id);
    if (!sess || !isSessionLive(sess)) return res.status(404).json({ error: 'This class is not live any more' });
    if (!trainerOwnsRecord(req, sess)) return res.status(403).json(NOT_YOUR_RECORD);
    if (sess.meetingSource !== 'livekit' || !sess.roomName) {
      return res.status(409).json({ error: 'This class was started on Zoom. End it and click Start Class again to open it in the new classroom.' });
    }
    if (!livekitConfigured()) return res.status(503).json({ error: LIVEKIT_NOT_CONFIGURED });
    const token = livekitToken({
      room: sess.roomName,
      identity: `trainer-${sess.trainerId}`,
      name: sess.trainerName || req.user?.name || 'Trainer',
      host: true,
      metadata: { sessionId: sess._id.toString(), batch: sess.batch }
    });
    // Full-class recording starts in the background (never delays joining)
    ensureClassRecording(sess._id).catch((e) => console.warn('[class-recording]', e.message));
    res.json({ provider: 'livekit', serverUrl: livekitUrl(), token, roomName: sess.roomName, host: true, recording: classRecordingEnabled() && isS3Configured() });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Head / Manager / TL joins another trainer's LIVE class as an observer
// (camera & mic off on join; moderator rights to mute / remove if needed)
router.get('/trainer/live-class/:id/observe', async (req, res) => {
  try {
    if (!isTrainerLeader(req)) return res.status(403).json({ error: 'Only the Head of Trainer, Managers and Team Leads can observe classes.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid session' });
    const sess = await LiveClassSession.findById(req.params.id);
    if (!sess || !isSessionLive(sess)) return res.status(404).json({ error: 'This class is not live any more' });
    if (sess.meetingSource !== 'livekit' || !sess.roomName) return res.status(409).json({ error: 'This class is running on the old Zoom setup and cannot be observed here.' });
    if (!livekitConfigured()) return res.status(503).json({ error: LIVEKIT_NOT_CONFIGURED });
    const who = String(req.user?.name || req.user?.userName || 'Observer');
    const token = livekitToken({
      room: sess.roomName,
      identity: `observer-${String(req.user?.id || req.user?._id || who).replace(/\s+/g, '_')}`,
      name: `${who} (Observer)`,
      host: true,
      metadata: { sessionId: sess._id.toString(), observer: true }
    });
    res.json({ provider: 'livekit', serverUrl: livekitUrl(), token, roomName: sess.roomName, observer: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Leader nudges a trainer whose class has not started on time
router.post('/trainer/live-class/remind', async (req, res) => {
  try {
    if (!isTrainerLeader(req)) return res.status(403).json({ error: 'Only leaders can send reminders.' });
    const trainerId = String(req.body?.trainerId || '').trim();
    const batch = String(req.body?.batch || '').trim();
    if (!trainerId || !batch) return res.status(400).json({ error: 'trainerId and batch are required' });
    const t = await Trainer.findOne({ trainerId }).select('trainerId trainerName').lean();
    const by = String(req.user?.name || 'Your Head of Trainer');
    await pushNotification({
      audience: 'trainer', recipientId: trainerId, recipientName: t?.trainerName || '', type: 'live',
      title: `⏰ ${batch} has not started`,
      message: `${by}: your class ${batch}${req.body?.time ? ` (${req.body.time})` : ''} is due — please start it from Class Session Room.`,
      createdBy: by
    });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Session notes (shared with the batch after class)
router.post('/trainer/live-class/:id/notes', async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Note is empty' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid session' });
    const owned = await LiveClassSession.findById(req.params.id).select('trainerId');
    if (!owned) return res.status(404).json({ error: 'Session not found' });
    if (!trainerOwnsRecord(req, owned)) return res.status(403).json(NOT_YOUR_RECORD);
    const sess = await LiveClassSession.findByIdAndUpdate(req.params.id, { $push: { notes: { text: text.slice(0, 2000), at: new Date() } } }, { new: true });
    if (!sess) return res.status(404).json({ error: 'Session not found' });
    res.json(trainerSessionView(sess));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// END the session — closes Zoom for everyone and returns the join log
router.post('/trainer/live-class/end', async (req, res) => {
  try {
    const trainerId = sessionTrainerId(req);
    const { batch, sessionId } = req.body || {};
    let list = [];

    if (sessionId && mongoose.isValidObjectId(sessionId)) {
      const single = await LiveClassSession.findById(sessionId);
      if (single) {
        if (!isTrainerLeader(req) && !trainerOwnsRecord(req, single)) {
          return res.status(403).json(NOT_YOUR_RECORD);
        }
        list = [single];
      }
    } else {
      const query = { isLive: true };
      if (batch) query.batch = batch;
      if (!isTrainerLeader(req) && trainerId) query.trainerId = trainerId;
      list = await LiveClassSession.find(query);
    }

    if (list.length === 0 && sessionId && mongoose.isValidObjectId(sessionId)) {
      const anyStatus = await LiveClassSession.findById(sessionId);
      if (anyStatus) list = [anyStatus];
    }
    const endedAt = new Date();
    for (const s of list) {
      if (s.meetingSource === 'zoom_api' && s.zoomMeetingId && s.isLive) await endZoomMeeting(s.zoomMeetingId);
      if (s.meetingSource === 'livekit' && s.isLive) { await stopClassRecording(s); await endLivekitRoom(s.roomName); }
      s.isLive = false;
      s.endedAt = s.endedAt || endedAt;
      if (s.joins && s.joins.length > 0) {
        s.joins.forEach((j) => {
          const last = j.lastJoinAt || s.endedAt;
          const mins = Math.max(0, Math.round((new Date(last) - new Date(j.joinedAt)) / 60000));
          j.durationMinutes = Math.max(j.durationMinutes || 0, mins);
        });
      }
      await s.save();
    }
    res.json({ success: true, sessions: list.map(trainerSessionView) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Mark the session's attendance as saved (after the trainer confirms it)
router.put('/trainer/live-class/:id/attendance-saved', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid session' });
    const sess = await LiveClassSession.findById(req.params.id);
    if (!sess) return res.status(404).json({ error: 'Session not found' });
    if (!trainerOwnsRecord(req, sess)) return res.status(403).json(NOT_YOUR_RECORD);
    sess.attendanceSaved = true;
    await sess.save();
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// STUDENT joins the live class of their own batch
// ---- Student's own class notes (typed during the live class) ---------------
const MAX_NOTE_CHARS = 50000;
router.get('/student-portal/class-notes', async (req, res) => {
  try {
    const st = await portalStudentOf(req);
    if (!st) return res.status(403).json({ error: 'Please sign in with your student account.' });
    const q = { studentId: st.studentId };
    if (req.query.sessionId) q.sessionId = String(req.query.sessionId);
    const notes = await StudentClassNote.find(q).sort({ classDate: -1, updatedAt: -1 }).limit(200).lean();
    res.json({ notes });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/student-portal/class-notes/:sessionId', async (req, res) => {
  try {
    const st = await portalStudentOf(req);
    if (!st) return res.status(403).json({ error: 'Please sign in with your student account.' });
    const sessionId = String(req.params.sessionId || '');
    if (!mongoose.isValidObjectId(sessionId)) return res.status(400).json({ error: 'Invalid class' });
    const text = String(req.body?.text ?? '');
    if (text.length > MAX_NOTE_CHARS) return res.status(400).json({ error: `Notes are too long (max ${MAX_NOTE_CHARS.toLocaleString('en-IN')} characters).` });
    const sess = await LiveClassSession.findById(sessionId).select('batch topic trainerName startedAt').lean();
    if (!sess) return res.status(404).json({ error: 'Class not found' });
    const note = await StudentClassNote.findOneAndUpdate(
      { studentId: st.studentId, sessionId },
      {
        $set: { text, studentName: st.name || '', batch: sess.batch || '', topic: sess.topic || '', trainerName: sess.trainerName || '', classDate: sess.startedAt || new Date() }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();
    res.json({ success: true, note: { sessionId: note.sessionId, updatedAt: note.updatedAt } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/student-portal/class-notes/:sessionId', async (req, res) => {
  try {
    const st = await portalStudentOf(req);
    if (!st) return res.status(403).json({ error: 'Please sign in with your student account.' });
    await StudentClassNote.deleteOne({ studentId: st.studentId, sessionId: String(req.params.sessionId || '') });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/student-portal/live-class/join', async (req, res) => {
  try {
    const st = await findPortalStudent({
      studentId: req.user?.studentId || req.body?.studentId,
      email: req.user?.email || req.body?.email
    });
    if (!st) return res.status(404).json({ error: 'Student record not found' });
    const batch = studentBatchOf(st);
    const sessions = batch ? await LiveClassSession.find({ batch, isLive: true }).sort({ startedAt: -1 }) : [];
    const sess = sessions.find((s) => s.trainerId === st.trainerId && isSessionLive(s)) || sessions.find(isSessionLive);
    if (!sess) return res.status(409).json({ error: 'Your trainer has not started the class yet.' });
    if (sess.meetingSource !== 'livekit' || !sess.roomName) return res.status(409).json({ error: 'Your trainer needs to restart the class in the new classroom. Please tell your trainer.' });
    if (!livekitConfigured()) return res.status(503).json({ error: 'The live classroom is temporarily unavailable. Please tell your trainer.' });

    const now = new Date();
    const existing = (sess.joins || []).find((j) => j.studentId === st.studentId);
    if (existing) {
      await LiveClassSession.updateOne({ _id: sess._id, 'joins.studentId': st.studentId }, { $set: { 'joins.$.lastJoinAt': now }, $inc: { 'joins.$.count': 1 } });
    } else {
      await LiveClassSession.updateOne({ _id: sess._id }, { $push: { joins: { studentId: st.studentId, name: st.name, joinedAt: now, lastJoinAt: now, durationMinutes: 0, count: 1 } } });
    }

    const token = livekitToken({
      room: sess.roomName,
      identity: `student-${st.studentId}`,
      name: st.name || 'Student',
      host: false,
      metadata: { studentId: st.studentId, sessionId: sess._id.toString() }
    });
    res.json({ provider: 'livekit', serverUrl: livekitUrl(), token, roomName: sess.roomName, sessionId: sess._id.toString(), topic: sess.topic, trainerName: sess.trainerName });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// STUDENT heartbeat during live class (accumulates attendance duration)
router.post('/student-portal/live-class/heartbeat', async (req, res) => {
  try {
    const st = await findPortalStudent({
      studentId: req.user?.studentId || req.body?.studentId,
      email: req.user?.email || req.body?.email
    });
    if (!st) return res.status(404).json({ error: 'Student record not found' });
    const sessionId = req.body?.sessionId;
    const query = sessionId && mongoose.isValidObjectId(sessionId)
      ? { _id: sessionId }
      : { batch: studentBatchOf(st), isLive: true };
    const sess = await LiveClassSession.findOne(query);
    if (!sess) return res.json({ ok: false, error: 'Live session not active' });

    const now = new Date();
    const existing = (sess.joins || []).find((j) => j.studentId === st.studentId);
    let dur = 0;
    if (existing) {
      const elapsedMins = Math.max(0, Math.round((now - new Date(existing.joinedAt)) / 60000));
      dur = Math.max(existing.durationMinutes || 0, elapsedMins);
      await LiveClassSession.updateOne(
        { _id: sess._id, 'joins.studentId': st.studentId },
        { $set: { 'joins.$.lastJoinAt': now, 'joins.$.durationMinutes': dur } }
      );
    } else {
      await LiveClassSession.updateOne(
        { _id: sess._id },
        { $push: { joins: { studentId: st.studentId, name: st.name, joinedAt: now, lastJoinAt: now, durationMinutes: 0, count: 1 } } }
      );
    }
    res.json({ ok: true, durationMinutes: dur, eligibleForPresent: dur >= 105 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ==========================================
// HR LMS — lesson progress, graded assessments, certification
// ==========================================
const lmsUserKey = (u) => String(u?.email || u?.name || '').trim().toLowerCase();
const lmsModuleOut = (m) => (m ? { completedItems: m.completedItems || [], passed: !!m.passed, bestScore: m.bestScore || 0, lastScore: m.lastScore ?? null, attempts: m.attempts || 0, passedAt: m.passedAt || null } : null);

async function lmsQuestionsFor(moduleKey) {
  if (moduleKey.startsWith('course:')) {
    const rates = await CourseFeeRate.find().lean().catch(() => []);
    return { questions: courseQuestions(moduleKey.slice(7), rates.length ? rates : DEFAULT_COURSE_FEE_RATES), passMark: COURSE_PASS_MARK };
  }
  const questions = QUESTION_BANK[moduleKey];
  return questions ? { questions, passMark: PASS_MARK[moduleKey] || 80 } : null;
}

function lmsSummary(doc) {
  const modules = {};
  (doc?.modules ? [...doc.modules.entries()] : []).forEach(([k, v]) => { modules[k] = lmsModuleOut(v); });
  const mandatoryPassed = MANDATORY_MODULES.filter((k) => modules[k]?.passed);
  const coursesPassed = Object.keys(modules).filter((k) => k.startsWith('course:') && modules[k].passed).map((k) => k.slice(7));
  return {
    userName: doc?.userName || '',
    email: doc?.email || '',
    modules,
    mandatory: MANDATORY_MODULES,
    mandatoryPassed,
    mandatoryComplete: mandatoryPassed.length === MANDATORY_MODULES.length,
    coursesPassed,
    moduleItems: MODULE_ITEMS
  };
}

async function lmsDocFor(req, create = false) {
  const key = lmsUserKey(req.user);
  if (!key) return null;
  let doc = await LmsProgress.findOne({ userKey: key });
  if (!doc && create) doc = new LmsProgress({ userKey: key, userName: req.user?.name || '', email: req.user?.email || '', department: req.user?.department || '' });
  return doc;
}

// Is this counsellor certified to take a lead for this course?
async function lmsCheckCounsellor(name, course) {
  const n = String(name || '').trim();
  if (!n) return { ok: true, missing: [] };
  const doc = await LmsProgress.findOne({ userName: new RegExp(`^${escapeRegex(n)}$`, 'i') });
  const s = lmsSummary(doc);
  const missing = MANDATORY_MODULES.filter((k) => !s.mandatoryPassed.includes(k));
  const mod = courseModuleFor(course);
  if (mod && !s.coursesPassed.includes(mod)) missing.push(`${mod} course module`);
  return { ok: missing.length === 0, missing };
}
// LMS_ENFORCEMENT: 'warn' (default) — allocation goes through with a warning;
// 'block' — allocation refused until certified; 'off' — no check.
const LMS_MODE = () => String(process.env.LMS_ENFORCEMENT || 'warn').toLowerCase();
async function lmsGate(counsellor, course) {
  if (LMS_MODE() === 'off') return null;
  const r = await lmsCheckCounsellor(counsellor, course);
  if (r.ok) return null;
  return { blocked: LMS_MODE() === 'block', message: `${counsellor} has not completed LMS certification: ${r.missing.join(', ')}` };
}

router.get('/hr/lms/progress', async (req, res) => {
  try {
    // Leadership / Admin may look up a counsellor; everyone else sees their own
    if (req.query.userName && ['admin', 'leadership'].includes(req.user?.department)) {
      const doc = await LmsProgress.findOne({ userName: new RegExp(`^${escapeRegex(String(req.query.userName).trim())}$`, 'i') });
      return res.json(lmsSummary(doc));
    }
    res.json(lmsSummary(await lmsDocFor(req)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Certification overview for every counsellor (Leadership / Admin / HR heads)
router.get('/hr/lms/certifications', async (req, res) => {
  try {
    const docs = await LmsProgress.find().sort({ userName: 1 });
    res.json(docs.map((d) => { const s = lmsSummary(d); delete s.modules; delete s.moduleItems; return s; }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/hr/lms/progress/item', async (req, res) => {
  try {
    const { moduleKey, itemId, done = true } = req.body || {};
    if (!moduleKey || !Number.isFinite(Number(itemId))) return res.status(400).json({ error: 'moduleKey and itemId are required' });
    const doc = await lmsDocFor(req, true);
    if (!doc) return res.status(400).json({ error: 'No user on this login' });
    const m = doc.modules.get(moduleKey) || {};
    const set = new Set(m.completedItems || []);
    if (done) set.add(Number(itemId)); else set.delete(Number(itemId));
    doc.modules.set(moduleKey, { ...(m.toObject ? m.toObject() : m), completedItems: [...set].sort((a, b) => a - b) });
    await doc.save();
    res.json(lmsSummary(doc));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Questions without answers
router.get('/hr/lms/assessment/:moduleKey', async (req, res) => {
  try {
    const bank = await lmsQuestionsFor(req.params.moduleKey);
    if (!bank) return res.status(404).json({ error: 'No assessment for this module' });
    res.json({ moduleKey: req.params.moduleKey, passMark: bank.passMark, questions: bank.questions.map((q, i) => ({ id: i, q: q.q, o: q.o })) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Graded on the server; best score kept, pass is permanent
router.post('/hr/lms/assessment/:moduleKey', async (req, res) => {
  try {
    const moduleKey = req.params.moduleKey;
    const bank = await lmsQuestionsFor(moduleKey);
    if (!bank) return res.status(404).json({ error: 'No assessment for this module' });
    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    if (answers.length !== bank.questions.length || answers.some((a) => a === null || a === undefined)) return res.status(400).json({ error: 'Answer every question before submitting' });
    const correct = bank.questions.map((q, i) => Number(answers[i]) === q.a);
    const score = Math.round((correct.filter(Boolean).length / bank.questions.length) * 100);
    const passed = score >= bank.passMark;
    const doc = await lmsDocFor(req, true);
    if (!doc) return res.status(400).json({ error: 'No user on this login' });
    const prev = doc.modules.get(moduleKey);
    const m = prev?.toObject ? prev.toObject() : (prev || {});
    const items = MODULE_ITEMS[moduleKey];
    doc.modules.set(moduleKey, {
      ...m,
      // Passing the test also completes the lesson list
      completedItems: passed && items ? Array.from({ length: items }, (_, i) => i + 1) : (m.completedItems || []),
      attempts: (m.attempts || 0) + 1,
      lastScore: score,
      bestScore: Math.max(m.bestScore || 0, score),
      passed: Boolean(m.passed) || passed,
      passedAt: m.passed ? m.passedAt : (passed ? new Date() : null),
      lastAttemptAt: new Date()
    });
    await doc.save();
    res.json({ score, passed, passMark: bank.passMark, correct, summary: lmsSummary(doc) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ==========================================
// LEARNING FEATURES
//   • Batch syllabus tracker (trainer ticks modules → students see progress)
//   • Batch announcements (trainer → every student of a batch)
//   • Online MCQ tests (timed in the Student Portal, graded by the server)
//   • Class recordings (link added after class → students can replay)
//   • Doubt follow-ups (student replies / marks a doubt resolved)
// ==========================================
const TEST_GRACE_MS = 2 * 60000; // network slack after the timer ends
const MAX_TEST_QUESTIONS = 200;
const minutesOf = (v) => { const n = parseInt(String(v || ''), 10); return Number.isFinite(n) && n > 0 ? n : 45; };
const sameBatch = (a, b) => Boolean(batchMatchKey(a)) && batchMatchKey(a) === batchMatchKey(b);

// Does the signed-in trainer teach this batch? (other departments: yes)
async function trainerTeachesBatch(req, batch) {
  if (!isTrainerReq(req)) return true;
  if (/department head of training|head of trainer|chief trainer|faculty lead|trainer manager|training manager|trainer tl|training tl|training team lead|trainer team lead|team lead|admin|leadership/i.test(req.user?.role || '')) return true;
  const me = myTrainerId(req);
  if (!me || !batch) return false;
  const rows = await Student.find({ trainerId: me }).select('batchName course');
  return rows.some((s) => sameBatch(studentBatchOf(s), batch));
}
const NOT_YOUR_BATCH = { error: 'This batch is not allocated to you.' };

// ---------- Course syllabus (master curriculum — Head of Trainer only) ----------
// The syllabus — the actual list of module/topic names — is defined once per
// COURSE by the Head of Trainer. Trainers never add, rename, remove or reorder
// modules; they can only view this list and tick off which ones their batch has
// covered (that per-batch progress lives in BatchSyllabus, below).
const courseMatchKey = (name = '') => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');

router.get('/training/course-syllabus', async (req, res) => {
  try {
    const course = tidyBatchName(req.query.course || '');
    if (!course) return res.status(400).json({ error: 'course is required' });
    const doc = await CourseSyllabus.findOne({ courseKey: courseMatchKey(course) });
    res.json(doc || { course, modules: [] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/training/course-syllabus/all', async (req, res) => {
  try {
    const docs = await CourseSyllabus.find().sort({ course: 1 }).lean();
    res.json(docs);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/training/course-syllabus', async (req, res) => {
  try {
    const privileged = isTrainerManagerUser(req) || isTrainerHeadUser(req) || (await isHeadOfTrainerUser(req));
    if (!privileged) {
      return res.status(403).json({ error: 'Only Trainer Head and Trainer Managers can add or edit the course syllabus for courses.' });
    }
    const course = tidyBatchName(req.body?.course || '');
    if (!course) return res.status(400).json({ error: 'course is required' });
    const modules = (Array.isArray(req.body?.modules) ? req.body.modules : [])
      .map((m) => String(m?.name || '').trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 200)
      .map((name) => ({ name }));
    const key = courseMatchKey(course);
    const doc = await CourseSyllabus.findOneAndUpdate(
      { courseKey: key },
      { $set: { course, courseKey: key, modules, updatedBy: req.user?.name || req.body?.updatedBy || 'Trainer Manager' } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Syllabus tracker (per-batch progress against the course's master list) ----------
router.get('/training/syllabus', async (req, res) => {
  try {
    const batch = tidyBatchName(req.query.batch || '');
    if (!batch) return res.status(400).json({ error: 'batch is required' });
    const doc = await BatchSyllabus.findOne({ batchKey: batchMatchKey(batch) });
    const course = tidyBatchName(req.query.course || doc?.course || '');
    const courseDoc = course ? await CourseSyllabus.findOne({ courseKey: courseMatchKey(course) }) : null;
    const masterModules = courseDoc?.modules || [];
    // Module NAMES always come from the course's Head-of-Trainer-managed master
    // list; only done/doneAt/doneBy are overlaid from this batch's own progress.
    const doneByName = new Map((doc?.modules || []).map((m) => [String(m.name || '').trim().toLowerCase(), m]));
    const modules = masterModules.map((mm) => {
      const prev = doneByName.get(String(mm.name || '').trim().toLowerCase());
      return {
        _id: prev?._id,
        name: mm.name,
        done: Boolean(prev?.done),
        doneAt: prev?.doneAt || null,
        doneBy: prev?.doneBy || ''
      };
    });
    res.json({ batch, course, modules, hasCourseSyllabus: masterModules.length > 0 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/training/syllabus', async (req, res) => {
  try {
    const batch = tidyBatchName(req.body?.batch || '');
    if (!batch) return res.status(400).json({ error: 'batch is required' });
    if (!(await trainerTeachesBatch(req, batch))) return res.status(403).json(NOT_YOUR_BATCH);
    const course = tidyBatchName(req.body?.course || '');
    const courseDoc = course ? await CourseSyllabus.findOne({ courseKey: courseMatchKey(course) }) : null;
    const masterNames = new Set((courseDoc?.modules || []).map((m) => String(m.name || '').trim().toLowerCase()));
    // Trainers can only toggle done/undone on modules that already exist in the
    // course's master syllabus — any module name submitted that isn't on that
    // list (an attempted add/rename) is silently dropped, never saved.
    const incoming = (Array.isArray(req.body?.modules) ? req.body.modules : [])
      .filter((m) => {
        const name = String(m?.name || '').trim();
        return name && (!masterNames.size || masterNames.has(name.toLowerCase()));
      })
      .slice(0, 200);
    const key = batchMatchKey(batch);
    const doc = (await BatchSyllabus.findOne({ batchKey: key })) || new BatchSyllabus({ batch, batchKey: key });
    const before = new Map((doc.modules || []).map((m) => [String(m.name || '').trim().toLowerCase(), m]));
    const by = req.user?.name || '';
    const newlyDone = [];
    doc.modules = incoming.map((m) => {
      const name = String(m.name).trim().slice(0, 160);
      const prev = before.get(name.toLowerCase());
      const done = Boolean(m.done);
      const wasDone = Boolean(prev?.done);
      if (done && !wasDone) newlyDone.push(name);
      return {
        ...(prev ? { _id: prev._id } : {}),
        name,
        done,
        doneAt: done ? (wasDone ? prev.doneAt : new Date()) : null,
        doneBy: done ? (wasDone ? prev.doneBy : by) : ''
      };
    });
    doc.batch = batch;
    if (course) doc.course = course;
    if (isTrainerReq(req)) doc.trainerId = myTrainerId(req);
    doc.trainerName = by || doc.trainerName;
    doc.updatedBy = by;
    await doc.save();
    if (newlyDone.length) {
      const doneCount = doc.modules.filter((m) => m.done).length;
      const pct = doc.modules.length ? Math.round((doneCount / doc.modules.length) * 100) : 0;
      await notifyBatch(batch, {
        type: 'module', title: `Module completed: ${newlyDone.join(', ')}`.slice(0, 180),
        message: `${doneCount} of ${doc.modules.length} modules covered (${pct}%).`, createdBy: by
      });
    }
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Batch announcements ----------
router.get('/training/announcements', async (req, res) => {
  try {
    const batch = tidyBatchName(req.query.batch || '');
    const query = batch ? { batchKey: batchMatchKey(batch) } : (isTrainerReq(req) ? { trainerId: myTrainerId(req) } : {});
    res.json(await BatchAnnouncement.find(query).sort({ createdAt: -1 }).limit(50).lean());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/training/announcements', async (req, res) => {
  try {
    const batch = tidyBatchName(req.body?.batch || '');
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const message = String(req.body?.message || '').trim().slice(0, 2000);
    if (!batch || !title) return res.status(400).json({ error: 'Batch and title are required' });
    if (!(await trainerTeachesBatch(req, batch))) return res.status(403).json(NOT_YOUR_BATCH);
    const doc = await BatchAnnouncement.create({
      batch, batchKey: batchMatchKey(batch), title, message,
      trainerId: isTrainerReq(req) ? myTrainerId(req) : String(req.body?.trainerId || ''),
      trainerName: req.user?.name || ''
    });
    await notifyBatch(batch, { type: 'announcement', title: `📢 ${title}`, message: message.slice(0, 240), createdBy: doc.trainerName });
    res.status(201).json(doc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/training/announcements/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const doc = await BatchAnnouncement.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Announcement not found' });
    if (!trainerOwnsRecord(req, doc)) return res.status(403).json(NOT_YOUR_RECORD);
    await doc.deleteOne();
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Online tests: shared question cleaning / saving ----------
// Questions can hold formatted HTML from the question editor (bold, lists,
// tables, small inline images). Strip anything executable; the browser also
// whitelists tags when it renders.
const safeHtml = (v, max) => String(v || '')
  .replace(/<\s*(script|style|iframe|object|embed|link|meta|form|input|button|textarea|select)\b[\s\S]*?(<\s*\/\s*\1\s*>|$)/gi, '')
  .replace(/<\s*\/?\s*(script|style|iframe|object|embed|link|meta|form|input|button|textarea|select)\b[^>]*>/gi, '')
  .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript):[^"']*\2/gi, '$1="#"')
  .trim()
  .slice(0, max);
const htmlText = (v) => String(v || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
const hasContent = (v) => Boolean(htmlText(v)) || /<img\b/i.test(String(v || ''));
const QUESTION_HTML_MAX = 400000; // room for a compressed image or two
const QUESTION_DIFFICULTY = ['Easy', 'Medium', 'Hard'];

function cleanQuestionList(raw, oldQuestions = []) {
  if (raw.length > MAX_TEST_QUESTIONS) return { error: `A test can have at most ${MAX_TEST_QUESTIONS} questions` };
  const oldById = Object.fromEntries((oldQuestions || []).map((q) => [String(q._id), q]));
  const num = (v, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : 0; };
  const questions = [];
  for (const [i, q] of raw.entries()) {
    const text = safeHtml(q?.q, QUESTION_HTML_MAX);
    const options = (Array.isArray(q?.options) ? q.options : []).map((o) => safeHtml(o, QUESTION_HTML_MAX));
    const answer = Number(q?.answer);
    if (!hasContent(text)) return { error: `Question ${i + 1}: the question text is empty` };
    if (options.length < 2 || options.length > 6 || options.some((o) => !hasContent(o))) return { error: `Question ${i + 1}: give 2–6 options and fill every option` };
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: `Question ${i + 1}: pick the correct option` };
    const rationale = safeHtml(q?.rationale, QUESTION_HTML_MAX);
    const old = q?._id ? oldById[String(q._id)] : null;
    const out = {
      q: text,
      options,
      answer,
      marks: Math.min(20, Math.max(1, Math.round(Number(q?.marks) || 1))),
      chapter: String(q?.chapter || '').trim().slice(0, 200),
      rationale,
      audioRationaleUrl: String(q?.audioRationaleUrl || '').trim(),
      // read aloud by the student's audio rationale player: plain text only
      audioRationaleText: htmlText(q?.audioRationaleText || rationale).slice(0, 3000),
      qType: q?.qType === 'True/False' ? 'True/False' : 'MCQ',
      negMarks: num(q?.negMarks, 0, 20),
      bonusMarks: num(q?.bonusMarks, 0, 20),
      topic: String(q?.topic || '').trim().slice(0, 200),
      subject: String(q?.subject || '').trim().slice(0, 200),
      language: String(q?.language || 'English').trim().slice(0, 40) || 'English',
      hint: String(q?.hint || '').trim().slice(0, 1000),
      difficulty: QUESTION_DIFFICULTY.includes(q?.difficulty) ? q.difficulty : '',
      font: String(q?.font || '').trim().slice(0, 60),
      passage: safeHtml(q?.passage, QUESTION_HTML_MAX),
      instruction: safeHtml(q?.instruction, QUESTION_HTML_MAX),
      // Reports stay with the question unless staff mark them resolved
      reports: q?.resolveReports ? [] : (old?.reports || [])
    };
    if (q?._id && mongoose.isValidObjectId(q._id)) out._id = q._id;
    questions.push(out);
  }
  return { questions };
}

// Save a cleaned question list on a test: totals, pass mark, duration, and
// re-grade submitted attempts. Saved answers are index-based, so when questions
// are removed / reordered / inserted (matched by _id) every attempt's answers
// are moved to the question's new position.
async function applyTestQuestions(item, questions, { passMark, durationMin } = {}) {
  const oldTotal = Number(item.totalMarks) || 0;
  const oldIds = (item.questions || []).map((q) => String(q._id));
  const newIds = questions.map((q) => (q._id ? String(q._id) : ''));
  const answerMap = newIds.map((id) => (id ? oldIds.indexOf(id) : -1));
  // Remap only when the incoming list carries ids (legacy callers without ids keep the old behaviour)
  const remap = newIds.some(Boolean) && (answerMap.length !== oldIds.length || answerMap.some((m, i) => m !== i));
  item.questions = questions;
  item.mode = questions.length ? 'online' : 'offline';
  if (questions.length) {
    const total = questions.reduce((a, q) => a + q.marks, 0);
    const askedPass = Number(passMark);
    item.passMark = Number.isFinite(askedPass) && askedPass > 0 && askedPass <= total
      ? Math.round(askedPass)
      : Math.min(total, Math.max(1, Math.round(((Number(item.passMark) || 0) / (oldTotal || total)) * total) || Math.ceil(total * 0.7)));
    item.totalMarks = total;
  }
  const dur = Number(durationMin);
  if (Number.isFinite(dur) && dur >= 5 && dur <= 300) {
    item.durationMin = Math.round(dur);
    item.timeLimit = `${item.durationMin} min`;
  } else if (!item.durationMin) {
    item.durationMin = minutesOf(item.timeLimit);
  }
  await item.save();

  // When questions are edited / corrected, re-grade existing attempts automatically
  const existingAttempts = await TestAttempt.find({ assessmentId: item._id.toString() });
  if (existingAttempts.length > 0) {
    const scores = item.scores instanceof Map ? Object.fromEntries(item.scores) : (item.scores || {});
    const touchedKeys = [];
    for (const att of existingAttempts) {
      if (remap) {
        const prev = Array.isArray(att.answers) ? att.answers : [];
        att.answers = answerMap.map((m) => (m >= 0 && Number.isInteger(prev[m]) ? prev[m] : -1));
        att.markModified?.('answers');
      }
      if (att.status === 'submitted') {
        const { score, correct } = scoreAnswers(item.questions, att.answers);
        att.score = score;
        att.correct = correct;
        att.totalMarks = item.totalMarks;
        if (att.studentKey && !item.seriesId) {
          scores[att.studentKey] = score;
          touchedKeys.push(att.studentKey);
        }
      }
      if (att.status === 'submitted' || remap) await att.save();
    }
    item.scores = scores;
    await item.save();
    if (touchedKeys.length > 0) {
      await recomputeAssessmentScores(touchedKeys).catch(() => {});
    }
  }

  if (questions.length && existingAttempts.length === 0 && !item.seriesId) {
    await notifyBatch(item.batch, {
      type: 'assessment', title: `Online test ready: ${item.name}`,
      message: `${questions.length} questions · ${item.durationMin} min${item.date ? ` · opens ${item.date}` : ''}. Open Materials & Tests to take it.`,
      createdBy: item.trainerName || ''
    });
  }
  return item;
}

// ---------- Online tests: trainer side ----------
router.put('/trainer/assessments/:id/questions', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const item = await TrainerAssessment.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Assessment not found' });
    if (item.seriesId && !canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can edit Test Series tests.' });
    if (!item.seriesId && item.trainerId && !trainerOwnsRecord(req, item)) return res.status(403).json(NOT_YOUR_RECORD);

    const raw = Array.isArray(req.body?.questions) ? req.body.questions : [];
    const cleaned = cleanQuestionList(raw, item.questions);
    if (cleaned.error) return res.status(400).json({ error: cleaned.error });
    await applyTestQuestions(item, cleaned.questions, { passMark: req.body?.passMark, durationMin: req.body?.durationMin });
    if (item.seriesId) await mirrorTestToBank(item);
    res.json(formatAssessment(item));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/trainer/assessments/:id/attempts', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const item = await TrainerAssessment.findById(req.params.id).select('trainerId');
    if (!item) return res.status(404).json({ error: 'Assessment not found' });
    if (item.trainerId && !trainerOwnsRecord(req, item)) return res.status(403).json(NOT_YOUR_RECORD);
    res.json(await TestAttempt.find({ assessmentId: req.params.id }).sort({ submittedAt: -1, startedAt: -1 }).lean());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Reallocate exam when a student wishes to take the same exam again (Trainer/Admin side)
router.post('/trainer/assessments/:id/reallocate', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const { studentId, reason = '' } = req.body || {};
    if (!studentId) return res.status(400).json({ error: 'studentId is required' });
    const test = await TrainerAssessment.findById(req.params.id);
    if (!test) return res.status(404).json({ error: 'Assessment not found' });
    if (test.trainerId && !trainerOwnsRecord(req, test)) return res.status(403).json(NOT_YOUR_RECORD);

    const attempt = await TestAttempt.findOne({ assessmentId: req.params.id, studentId });
    if (!attempt) return res.status(404).json({ error: 'No existing attempt found to reallocate' });

    const historyEntry = {
      attemptIteration: attempt.attemptIteration || 1,
      score: attempt.score || 0,
      totalMarks: attempt.totalMarks || test.totalMarks,
      correct: attempt.correct || 0,
      submittedAt: attempt.submittedAt || new Date(),
      chapterScores: attempt.chapterScores || {}
    };

    const nextIteration = (attempt.attemptIteration || 1) + 1;
    attempt.attemptHistory = [...(attempt.attemptHistory || []), historyEntry];
    attempt.attemptIteration = nextIteration;
    attempt.reallocated = true;
    attempt.reallocatedAt = new Date();
    attempt.reallocatedBy = req.user?.name || test.trainerName || 'Trainer';
    attempt.reallocationReason = reason || 'Trainer reallocated exam for retake';
    attempt.status = 'in_progress';
    const now = new Date();
    attempt.startedAt = now;
    attempt.endsAt = new Date(now.getTime() + (test.durationMin || 45) * 60000);
    attempt.answers = (test.questions || []).map(() => -1);
    attempt.score = null;
    attempt.correct = 0;
    attempt.submittedAt = null;
    attempt.autoSubmitted = false;
    attempt.late = false;
    await attempt.save();

    // Reset score entry on test so retake can be fresh
    const key = attempt.studentKey;
    if (key && test.scores) {
      const scores = test.scores instanceof Map ? Object.fromEntries(test.scores) : { ...test.scores };
      delete scores[key];
      test.scores = scores;
      await test.save();
    }

    const st = await findStudentByAnyId(studentId);
    if (st) {
      await notifyStudent(st.studentId, {
        type: 'assessment_reallocated',
        title: `Exam Reallocated: ${test.name}`,
        message: `Your trainer ${test.trainerName || ''} has reallocated "${test.name}" for Attempt ${nextIteration}. You can retake the exam now.`,
        createdBy: test.trainerName || ''
      }).catch(() => {});
    }

    res.json({ message: `Exam successfully reallocated for ${st?.name || studentId} (Attempt ${nextIteration})`, attempt });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Fill phone / email lookup keys on records saved before they existed (once, in the background)
startContactKeyBackfill([Student, StudentLead]);

// ---------- Test Series (course-wide mock / practice tests) ----------
// Head of Trainer / Managers (and Admin / Leadership) build series; every
// admitted student whose course matches sees the published ones in the
// Student Portal → Test Series.
// Same Head / Manager checks the rest of the Trainers dashboard uses; Team Leads view only
const canManageTestSeries = (req) => {
  const u = req.user || {};
  if (['admin', 'leadership'].includes(u.department) || /admin/i.test(u.role || '')) return true;
  if (isTrainerTLUser(req) && !isTrainerHeadUser(req)) return false;
  return isTrainerHeadUser(req) || isTrainerManagerUser(req);
};
const seriesForStudent = (series, st) => {
  const list = (series.courses || []).map(courseMatchKey).filter(Boolean);
  if (!list.length) return true;
  const mine = courseMatchKey(st?.course || '');
  // Exact course, or a variant that starts with it ("CPC" → CPC Fast track, CPC+ED)
  return Boolean(mine) && list.some((k) => mine === k || mine.startsWith(k));
};
const cleanSeriesBody = (b = {}) => {
  const out = {};
  if ('name' in b) out.name = String(b.name || '').trim().slice(0, 140);
  if ('description' in b) out.description = String(b.description || '').trim().slice(0, 2000);
  if ('courses' in b) out.courses = [...new Set((Array.isArray(b.courses) ? b.courses : []).map((c) => String(c || '').trim()).filter(Boolean))].slice(0, 30);
  if ('status' in b) out.status = b.status === 'Published' ? 'Published' : 'Draft';
  return out;
};
// Test window times are IST "YYYY-MM-DDTHH:mm" strings (a date alone = whole day)
const istNowStr = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 16);
const windowStart = (d) => (d ? (d.length <= 10 ? `${d}T00:00` : d) : '');
const windowEnd = (d) => (d ? (d.length <= 10 ? `${d}T23:59` : d) : '');
const seriesTestWindow = (t) => {
  const now = istNowStr();
  if (t.openDate && windowStart(t.openDate) > now) return 'upcoming';
  if (t.closeDate && windowEnd(t.closeDate) < now) return 'closed';
  return 'open';
};
const newTestCode = () => `TST${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
const cleanWindowDate = (v) => {
  const d = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(d) ? d : '';
};
const seriesTestSummary = (t) => ({
  id: t._id.toString(), name: t.name, topic: t.topic || '', seriesOrder: t.seriesOrder || 0,
  testCode: t.testCode || '', openDate: t.openDate || '', closeDate: t.closeDate || '',
  status: t.status === 'Inactive' ? 'Inactive' : 'Active', publishResult: t.publishResult !== false,
  reportedCount: (t.questions || []).filter((q) => (q.reports || []).length).length,
  createdAt: t.createdAt,
  level: t.level || 0, allocatedCount: (t.allocated || []).length,
  questionCount: (t.questions || []).length, totalMarks: t.totalMarks, passMark: t.passMark,
  durationMin: t.durationMin || minutesOf(t.timeLimit), mode: t.mode, timeLimit: t.timeLimit,
  // Full test fields for the question builder (staff only)
  questions: t.questions || []
});

// Staff: all series with their tests and attempt counts
router.get('/test-series', async (req, res) => {
  try {
    // Staff only: this list carries the answer keys
    if (req.user?.department === 'student') return res.status(403).json({ error: 'Not available in the Student Portal.' });
    const [series, tests] = await Promise.all([
      TestSeries.find({}).sort({ createdAt: -1 }).lean(),
      TrainerAssessment.find({ seriesId: { $ne: '' } }).sort({ seriesOrder: 1, createdAt: 1 })
    ]);
    for (const t of tests.filter((x) => !x.testCode)) {
      t.testCode = newTestCode();
      await TrainerAssessment.updateOne({ _id: t._id }, { $set: { testCode: t.testCode } });
    }
    const ids = tests.map((t) => t._id.toString());
    const counts = ids.length ? await TestAttempt.aggregate([
      { $match: { assessmentId: { $in: ids } } },
      { $group: { _id: '$assessmentId', attempts: { $sum: 1 }, submitted: { $sum: { $cond: [{ $eq: ['$status', 'submitted'] }, 1, 0] } }, avg: { $avg: '$score' } } }
    ]) : [];
    const byTest = Object.fromEntries(counts.map((c) => [c._id, c]));
    res.json({
      canManage: canManageTestSeries(req),
      canAllocate: canAllocateLevels(req),
      series: series.map((s) => ({
        ...s,
        id: s._id.toString(),
        tests: tests.filter((t) => t.seriesId === s._id.toString()).map((t) => {
          const c = byTest[t._id.toString()] || {};
          return { ...seriesTestSummary(t), attempts: c.attempts || 0, submitted: c.submitted || 0, avgScore: c.avg != null ? Math.round(c.avg * 10) / 10 : null };
        })
      }))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/test-series', async (req, res) => {
  try {
    if (!canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can create a test series.' });
    const body = cleanSeriesBody(req.body);
    if (!body.name) return res.status(400).json({ error: 'Give the series a name (e.g. "CPC Mock Exam Series").' });
    const doc = await TestSeries.create({ ...body, status: 'Draft', createdBy: req.user?.name || '' });
    res.status(201).json({ ...doc.toObject(), id: doc._id.toString(), tests: [] });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/test-series/:id', async (req, res) => {
  try {
    if (!canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can change a test series.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid series' });
    const doc = await TestSeries.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Series not found' });
    const body = cleanSeriesBody(req.body);
    if ('name' in body && !body.name) return res.status(400).json({ error: 'The series name cannot be empty.' });
    if (body.status === 'Published' && doc.status !== 'Published') {
      const ready = await TrainerAssessment.countDocuments({ seriesId: doc._id.toString(), mode: 'online', 'questions.0': { $exists: true } });
      if (!ready) return res.status(400).json({ error: 'Add at least one test with questions before publishing.' });
    }
    Object.assign(doc, body, { updatedBy: req.user?.name || '' });
    await doc.save();
    res.json({ ...doc.toObject(), id: doc._id.toString() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/test-series/:id', async (req, res) => {
  try {
    if (!canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can delete a test series.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid series' });
    const doc = await TestSeries.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Series not found' });
    const testIds = (await TrainerAssessment.find({ seriesId: doc._id.toString() }).select('_id').lean()).map((t) => t._id.toString());
    if (testIds.length && await TestAttempt.exists({ assessmentId: { $in: testIds } })) {
      return res.status(409).json({ error: 'Students have already taken tests in this series. Unpublish it (set to Draft) instead of deleting, so their results are kept.' });
    }
    await TrainerAssessment.deleteMany({ seriesId: doc._id.toString() });
    if (testIds.length) await BankQuestion.updateMany({ testId: { $in: testIds } }, { $set: { testId: '', order: 0 } });
    await doc.deleteOne();
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Add a test to a series (questions are added with the online test builder)
router.post('/test-series/:id/tests', async (req, res) => {
  try {
    if (!canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can add tests.' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid series' });
    const series = await TestSeries.findById(req.params.id);
    if (!series) return res.status(404).json({ error: 'Series not found' });
    const name = String(req.body?.name || '').trim().slice(0, 140);
    if (!name) return res.status(400).json({ error: 'Give the test a name (e.g. "Mock Test 1").' });
    const dur = Math.round(Number(req.body?.durationMin) || 60);
    if (dur < 5 || dur > 300) return res.status(400).json({ error: 'Duration must be between 5 and 300 minutes.' });
    const count = await TrainerAssessment.countDocuments({ seriesId: series._id.toString() });
    const test = await TrainerAssessment.create({
      name, type: 'Mock Test', topic: String(req.body?.topic || '').trim().slice(0, 200),
      course: (series.courses || []).join(', ').slice(0, 200), batch: '',
      trainerId: '', trainerName: req.user?.name || '',
      timeLimit: `${dur} min`, durationMin: dur, totalMarks: 0, passMark: 0,
      status: 'Active', scores: {}, mode: 'offline', questions: [],
      seriesId: series._id.toString(), seriesOrder: count + 1,
      level: cleanTestLevel(req.body?.level),
      testCode: newTestCode(), openDate: cleanWindowDate(req.body?.openDate), closeDate: cleanWindowDate(req.body?.closeDate),
      publishResult: req.body?.publishResult !== false
    });
    res.status(201).json({ ...seriesTestSummary(test), attempts: 0, submitted: 0, avgScore: null });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Edit a test's details: name, duration, open / close window, status, publish result, move to another series
router.put('/test-series/:id/tests/:testId', async (req, res) => {
  try {
    if (!canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can change tests.' });
    if (!mongoose.isValidObjectId(req.params.testId)) return res.status(400).json({ error: 'Invalid test' });
    const test = await TrainerAssessment.findOne({ _id: req.params.testId, seriesId: req.params.id });
    if (!test) return res.status(404).json({ error: 'Test not found in this series' });
    const b = req.body || {};
    if ('name' in b) {
      const name = String(b.name || '').trim().slice(0, 140);
      if (!name) return res.status(400).json({ error: 'The test name cannot be empty.' });
      test.name = name;
    }
    if ('durationMin' in b) {
      const dur = Math.round(Number(b.durationMin) || 0);
      if (dur < 5 || dur > 300) return res.status(400).json({ error: 'Duration must be between 5 and 300 minutes.' });
      test.durationMin = dur;
      test.timeLimit = `${dur} min`;
    }
    if ('openDate' in b) test.openDate = cleanWindowDate(b.openDate);
    if ('closeDate' in b) test.closeDate = cleanWindowDate(b.closeDate);
    if (test.openDate && test.closeDate && windowEnd(test.closeDate) < windowStart(test.openDate)) {
      return res.status(400).json({ error: 'The close date must be after the open date.' });
    }
    if ('status' in b) test.status = b.status === 'Inactive' ? 'Inactive' : 'Active';
    if ('publishResult' in b) test.publishResult = Boolean(b.publishResult);
    if ('topic' in b) test.topic = String(b.topic || '').trim().slice(0, 200);
    if ('level' in b) test.level = cleanTestLevel(b.level);
    if (b.moveToSeriesId && b.moveToSeriesId !== test.seriesId) {
      if (!mongoose.isValidObjectId(b.moveToSeriesId)) return res.status(400).json({ error: 'Invalid course / series' });
      const target = await TestSeries.findById(b.moveToSeriesId);
      if (!target) return res.status(404).json({ error: 'Course / series not found' });
      test.seriesId = target._id.toString();
      test.course = (target.courses || []).join(', ').slice(0, 200);
      test.seriesOrder = (await TrainerAssessment.countDocuments({ seriesId: test.seriesId })) + 1;
    }
    if (!test.testCode) test.testCode = newTestCode();
    await test.save();
    res.json(seriesTestSummary(test));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Levels: Level 1 Class Practice → Level 2 Exam 1 → Level 3 Exam 2 ----------
// A trainer allocates a levelled test to students one by one (or a whole batch). Level 2 / 3
// can only be allocated to a student who PASSED the level before (any test of that level in
// the same course: best score ≥ that test's pass mark).
const LEVEL_NAMES = { 1: 'Class Practice', 2: 'Exam 1', 3: 'Exam 2' };
function cleanTestLevel(v) {
  const n = Math.round(Number(v) || 0);
  return n >= 1 && n <= 3 ? n : 0;
}
const canAllocateLevels = (req) => {
  if (req.user?.department === 'student') return false;
  if (canManageTestSeries(req) || isTrainerTLUser(req) || isIndividualTrainerUser(req)) return true;
  return normalizeDept(req.user?.department, '') === 'training' || ['admin', 'leadership'].includes(String(req.user?.department || '').toLowerCase());
};
// Best submitted score of each student on these tests → { studentId: { score, passMark, passed, testName } }
async function levelResults(tests, studentIds) {
  const out = {};
  if (!tests.length) return out;
  const attempts = await TestAttempt.find({ assessmentId: { $in: tests.map((t) => t._id.toString()) }, ...(studentIds ? { studentId: { $in: studentIds } } : {}) })
    .select('studentId assessmentId status score attemptHistory').lean();
  const byId = Object.fromEntries(tests.map((t) => [t._id.toString(), t]));
  for (const a of attempts) {
    const t = byId[a.assessmentId];
    const scores = [...(a.status === 'submitted' ? [a.score || 0] : []), ...(a.attemptHistory || []).map((h) => h.score || 0)];
    if (!scores.length) continue;
    const best = Math.max(...scores);
    const passMark = Number(t.passMark) || 0;
    const passed = best >= passMark;
    const prev = out[a.studentId];
    if (!prev || (passed && !prev.passed) || (passed === prev.passed && best > prev.score)) {
      out[a.studentId] = { score: best, passMark, passed, testName: t.name, totalMarks: t.totalMarks };
    }
  }
  return out;
}
async function levelTestOr404(req, res) {
  if (!canAllocateLevels(req)) { res.status(403).json({ error: 'Only trainers and the training team can allocate tests.' }); return null; }
  if (!mongoose.isValidObjectId(req.params.testId)) { res.status(400).json({ error: 'Invalid test' }); return null; }
  const test = await TrainerAssessment.findById(req.params.testId);
  if (!test || !test.seriesId) { res.status(404).json({ error: 'Test not found' }); return null; }
  if (!test.level) { res.status(400).json({ error: 'Set this test\'s Level (Class Practice / Exam 1 / Exam 2) first — tests without a level are open to every student.' }); return null; }
  const series = mongoose.isValidObjectId(test.seriesId) ? await TestSeries.findById(test.seriesId).lean() : null;
  if (!series) { res.status(404).json({ error: 'Course / series not found' }); return null; }
  return { test, series };
}
// Students this trainer may allocate to: admitted students of the series' courses, within the
// trainer's own scope (a trainer: own students · TL / Manager: their trainers / branches · Head: all)
async function levelStudentPool(req, series) {
  const scope = await studentRoleScope(req, {});
  const q = scope.andConditions.length ? { $and: scope.andConditions } : {};
  const list = await Student.find(q).select('studentId name phone course batchName branch trainerName trainer statusGroup').lean();
  return list.filter((st) => st.studentId && !/dropped|discontinued|refund/i.test(st.statusGroup || '') && seriesForStudent(series, st));
}

// Allocation sheet for one levelled test: every student in scope with allocated / previous-level status
router.get('/test-series/tests/:testId/allocation', async (req, res) => {
  try {
    const ok = await levelTestOr404(req, res);
    if (!ok) return;
    const { test, series } = ok;
    const students = await levelStudentPool(req, series);
    const ids = students.map((s) => s.studentId);
    const prevTests = test.level > 1
      ? await TrainerAssessment.find({ seriesId: test.seriesId, level: test.level - 1 }).select('name passMark totalMarks').lean()
      : [];
    const prev = test.level > 1 ? await levelResults(prevTests, ids) : {};
    const mine = await levelResults([test], ids);
    const allocated = new Map((test.allocated || []).map((a) => [a.studentId, a]));
    res.json({
      test: { id: test._id.toString(), name: test.name, level: test.level, levelName: LEVEL_NAMES[test.level], seriesName: series.name, passMark: test.passMark, totalMarks: test.totalMarks },
      previous: test.level > 1 ? { level: test.level - 1, levelName: LEVEL_NAMES[test.level - 1], tests: prevTests.map((t) => t.name) } : null,
      students: students.map((st) => {
        const p = prev[st.studentId];
        const a = allocated.get(st.studentId);
        const r = mine[st.studentId];
        return {
          studentId: st.studentId, name: st.name, phone: st.phone || '', batch: studentBatchOf(st), branch: st.branch || '',
          trainer: st.trainerName || st.trainer || '',
          allocated: Boolean(a), allocatedBy: a?.by || '', allocatedAt: a?.at || null,
          previous: test.level > 1 ? (p ? { status: p.passed ? 'passed' : 'failed', score: p.score, passMark: p.passMark, totalMarks: p.totalMarks } : { status: 'not_taken' }) : null,
          eligible: test.level === 1 || Boolean(p?.passed),
          result: r ? { score: r.score, passed: r.passed } : null
        };
      }).sort((x, y) => String(x.batch).localeCompare(String(y.batch)) || String(x.name).localeCompare(String(y.name)))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Allocate / remove a levelled test for students. Level 2 / 3: only students who passed the level before.
router.post('/test-series/tests/:testId/allocate', async (req, res) => {
  try {
    const ok = await levelTestOr404(req, res);
    if (!ok) return;
    const { test, series } = ok;
    const wanted = [...new Set((Array.isArray(req.body?.studentIds) ? req.body.studentIds : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 2000);
    if (!wanted.length) return res.status(400).json({ error: 'Select at least one student.' });
    const remove = req.body?.action === 'remove';
    const pool = await levelStudentPool(req, series);
    const inScope = new Map(pool.map((s) => [s.studentId, s]));
    const skipped = [];
    let ids = wanted.filter((id) => {
      if (inScope.has(id)) return true;
      skipped.push({ studentId: id, reason: 'Not one of your students for this course' });
      return false;
    });
    if (remove) {
      const before = (test.allocated || []).length;
      test.allocated = (test.allocated || []).filter((a) => !ids.includes(a.studentId));
      await test.save();
      return res.json({ removed: before - test.allocated.length, skipped, allocatedCount: test.allocated.length });
    }
    if (test.level > 1) {
      const prevTests = await TrainerAssessment.find({ seriesId: test.seriesId, level: test.level - 1 }).select('name passMark totalMarks').lean();
      const prev = await levelResults(prevTests, ids);
      ids = ids.filter((id) => {
        if (prev[id]?.passed) return true;
        const st = inScope.get(id);
        skipped.push({
          studentId: id, name: st?.name || '',
          reason: !prevTests.length ? `No Level ${test.level - 1} (${LEVEL_NAMES[test.level - 1]}) test in this course yet`
            : prev[id] ? `Scored ${prev[id].score}/${prev[id].totalMarks || '?'} in Level ${test.level - 1} — pass mark ${prev[id].passMark}`
              : `Has not taken Level ${test.level - 1} (${LEVEL_NAMES[test.level - 1]}) yet`
        });
        return false;
      });
    }
    const have = new Set((test.allocated || []).map((a) => a.studentId));
    const fresh = ids.filter((id) => !have.has(id));
    test.allocated = [...(test.allocated || []), ...fresh.map((studentId) => ({ studentId, by: req.user?.name || '', at: new Date() }))];
    await test.save();
    // Tell each newly allocated student
    for (const id of fresh) {
      pushNotification({
        audience: 'student', recipientId: id, studentId: id, type: 'test',
        title: `New test unlocked: Level ${test.level} · ${LEVEL_NAMES[test.level]}`,
        message: `${test.name} (${series.name}) is now open for you in Test Series.`,
        createdBy: req.user?.name || ''
      }).catch(() => {});
    }
    res.json({ allocated: fresh.length, alreadyAllocated: ids.length - fresh.length, skipped, allocatedCount: test.allocated.length });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Send: notify every admitted student of the series' courses that this test is ready
router.post('/test-series/:id/tests/:testId/notify', async (req, res) => {
  try {
    if (!canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can notify students.' });
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.testId)) return res.status(400).json({ error: 'Invalid test' });
    const [series, test] = await Promise.all([
      TestSeries.findById(req.params.id).lean(),
      TrainerAssessment.findOne({ _id: req.params.testId, seriesId: req.params.id }).lean()
    ]);
    if (!series || !test) return res.status(404).json({ error: 'Test not found in this series' });
    if (series.status !== 'Published') return res.status(400).json({ error: `Publish "${series.name}" first — students can't see a Draft series.` });
    if (test.status === 'Inactive') return res.status(400).json({ error: 'This test is Inactive. Activate it before notifying students.' });
    if (!(test.questions || []).length) return res.status(400).json({ error: 'Add questions to this test before notifying students.' });
    const students = (await Student.find({ studentId: { $nin: [null, ''] } }).select('studentId name course').lean())
      .filter((st) => seriesForStudent(series, st));
    const win = test.openDate ? ` · opens ${test.openDate.replace('T', ' ')}` : '';
    const close = test.closeDate ? ` · closes ${test.closeDate.replace('T', ' ')}` : '';
    if (students.length) {
      await Notification.insertMany(students.map((st) => ({
        audience: 'student', recipientId: String(st.studentId), studentId: String(st.studentId), recipientName: st.name || '',
        type: 'assessment', title: `New test: ${test.name}`,
        message: `${series.name} · ${(test.questions || []).length} questions · ${test.durationMin || minutesOf(test.timeLimit)} min${win}${close}. Open Test Series in your portal to take it.`,
        createdBy: req.user?.name || ''
      })), { ordered: false });
    }
    res.json({ success: true, notified: students.length });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/test-series/:id/tests/:testId', async (req, res) => {
  try {
    if (!canManageTestSeries(req)) return res.status(403).json({ error: 'Only the Head of Trainer and Managers can remove tests.' });
    if (!mongoose.isValidObjectId(req.params.testId)) return res.status(400).json({ error: 'Invalid test' });
    const test = await TrainerAssessment.findOne({ _id: req.params.testId, seriesId: req.params.id });
    if (!test) return res.status(404).json({ error: 'Test not found in this series' });
    if (await TestAttempt.exists({ assessmentId: test._id.toString() })) {
      return res.status(409).json({ error: 'Students have already taken this test, so it cannot be removed (their results would be lost).' });
    }
    await test.deleteOne();
    // its questions stay in the Question Bank (not in any test)
    await BankQuestion.updateMany({ testId: test._id.toString() }, { $set: { testId: '', order: 0 } });
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});


// ---------- Question bank (one document per question, built for 20,000+) ----------
// BankQuestion holds every question (indexed: test, subject/topic, language,
// type, reports, import). A question can sit in the bank only (testId '') or
// belong to one Test Series test; that test's own copy (TrainerAssessment.
// questions, same _id) is rebuilt from the bank whenever it changes, so the
// online test engine, grading and attempts keep working unchanged.
const BANK_MAX_BULK = 500; // questions per bulk request (the browser sends a big file in chunks)
let bankMetaCache = null; // { at, data } — subjects / topics list, refreshed after writes
const bankChanged = () => { bankMetaCache = null; };

function bankCanManage(req, res) {
  if (canManageTestSeries(req)) return true;
  res.status(403).json({ error: 'Only the Head of Trainer and Managers can change questions.' });
  return false;
}
const staffOnly = (req, res) => {
  if (req.user?.department !== 'student') return true;
  res.status(403).json({ error: 'Not available in the Student Portal.' });
  return false;
};

// Clean one incoming question (same rules as the test editor); null + error if invalid
function cleanBankQuestion(raw, label = 'Question') {
  const out = cleanQuestionList([{ ...raw, _id: undefined }]);
  if (out.error) return { error: out.error.replace(/^Question 1/, label) };
  const c = out.questions[0];
  delete c._id;
  delete c.reports;
  delete c.audioRationaleText;
  c.searchText = htmlText([c.q, ...c.options, c.rationale, c.passage].join('\n')).toLowerCase().slice(0, 20000);
  return { question: c };
}

// Bank row → the question object the test engine stores
const engineQuestion = (b) => ({
  _id: b._id, q: b.q, options: b.options, answer: b.answer, marks: b.marks || 1, negMarks: b.negMarks || 0,
  bonusMarks: b.bonusMarks || 0, qType: b.qType || 'MCQ', subject: b.subject || '', topic: b.topic || '',
  language: b.language || 'English', difficulty: b.difficulty || '', hint: b.hint || '', font: b.font || '',
  passage: b.passage || '', instruction: b.instruction || '', rationale: b.rationale || '', chapter: b.chapter || '',
  audioRationaleUrl: b.audioRationaleUrl || '', audioRationaleText: htmlText(b.rationale || '').slice(0, 3000),
  reports: b.reports || []
});

// Rebuild a test's question copy from the bank (re-grades / re-aligns attempts)
async function syncTestFromBank(testId) {
  if (!testId || !mongoose.isValidObjectId(testId)) return null;
  const test = await TrainerAssessment.findById(testId);
  if (!test) return null;
  const rows = await BankQuestion.find({ testId: String(testId) }).sort({ order: 1, createdAt: 1 }).lean();
  await applyTestQuestions(test, rows.map(engineQuestion));
  return test;
}

// Builder / old flows changed a series test's questions directly → copy them into the bank
async function mirrorTestToBank(test) {
  if (!test?.seriesId) return;
  const testId = test._id.toString();
  const ids = [];
  const ops = (test.questions || []).map((q, i) => {
    const o = typeof q.toObject === 'function' ? q.toObject() : q;
    ids.push(o._id);
    const { _id, audioRationaleText, ...rest } = o;
    return {
      updateOne: {
        filter: { _id },
        update: {
          $set: {
            ...rest, testId, order: i + 1, reportCount: (rest.reports || []).length,
            searchText: htmlText([rest.q, ...(rest.options || []), rest.rationale, rest.passage].join('\n')).toLowerCase().slice(0, 20000)
          }
        },
        upsert: true
      }
    };
  });
  if (ops.length) await BankQuestion.bulkWrite(ops, { ordered: false });
  await BankQuestion.deleteMany({ testId, _id: { $nin: ids } });
  bankChanged();
}

// One-time move of questions that were saved inside tests before the bank existed
let bankMigration = null;
function ensureBankMigrated() {
  if (!bankMigration) {
    bankMigration = (async () => {
      const tests = await TrainerAssessment.find({ seriesId: { $nin: ['', null] }, 'questions.0': { $exists: true } }).select('_id').lean();
      for (const t of tests) {
        if (await BankQuestion.exists({ testId: t._id.toString() })) continue;
        const full = await TrainerAssessment.findById(t._id);
        if (full) await mirrorTestToBank(full);
      }
    })().catch((e) => { console.warn('Question bank migration failed:', e.message); bankMigration = null; });
  }
  return bankMigration;
}

const MAX_Q = () => MAX_TEST_QUESTIONS;
async function testRoomLeft(testId) {
  return MAX_Q() - await BankQuestion.countDocuments({ testId: String(testId) });
}
async function nextOrder(testId) {
  const last = await BankQuestion.findOne({ testId: String(testId) }).sort({ order: -1 }).select('order').lean();
  return (last?.order || 0) + 1;
}
async function seriesTestOr404(res, testId) {
  if (!testId) return '';
  if (!mongoose.isValidObjectId(testId)) { res.status(400).json({ error: 'Invalid test' }); return null; }
  const t = await TrainerAssessment.findById(testId).select('_id seriesId name').lean();
  if (!t || !t.seriesId) { res.status(404).json({ error: 'Test not found' }); return null; }
  return t._id.toString();
}

router.get('/question-bank/meta', async (req, res) => {
  try {
    if (!staffOnly(req, res)) return;
    await ensureBankMigrated();
    if (!bankMetaCache || Date.now() - bankMetaCache.at > 5 * 60000) {
      const one = (cond) => ({ $sum: { $cond: [cond, 1, 0] } });
      const [subjects, languages, counts, topicGroups] = await Promise.all([
        BankQuestion.aggregate([{ $group: { _id: '$subject', topics: { $addToSet: '$topic' } } }]),
        BankQuestion.distinct('language'),
        BankQuestion.aggregate([{ $group: { _id: { $cond: [{ $eq: ['$testId', ''] }, 'bank', 'test'] }, n: { $sum: 1 } } }]),
        // Question Bank topic cards: questions per topic (e.g. DIGESTIVE SYSTEM · 120)
        BankQuestion.aggregate([{ $group: {
          _id: { $ifNull: ['$topic', ''] },
          count: { $sum: 1 },
          subjects: { $addToSet: '$subject' },
          easy: one({ $eq: ['$difficulty', 'Easy'] }),
          medium: one({ $eq: ['$difficulty', 'Medium'] }),
          hard: one({ $eq: ['$difficulty', 'Hard'] }),
          reported: one({ $gt: ['$reportCount', 0] }),
          inTests: one({ $and: [{ $ne: ['$testId', ''] }, { $ne: ['$testId', null] }] }),
          updatedAt: { $max: '$updatedAt' }
        } }])
      ]);
      const subjectMap = {};
      subjects.forEach((g) => { if (g._id) subjectMap[g._id] = (g.topics || []).filter(Boolean).sort(); });
      const c = Object.fromEntries(counts.map((x) => [x._id, x.n]));
      const topics = topicGroups
        .map((g) => ({ topic: g._id || '', count: g.count, subjects: (g.subjects || []).filter(Boolean).sort(), easy: g.easy, medium: g.medium, hard: g.hard, reported: g.reported, inTests: g.inTests, updatedAt: g.updatedAt }))
        .sort((a, b) => (!a.topic) - (!b.topic) || a.topic.localeCompare(b.topic));
      bankMetaCache = { at: Date.now(), data: { topics, subjects: subjectMap, languages: [...new Set(['English', ...languages.filter(Boolean)])].sort(), total: (c.bank || 0) + (c.test || 0), unassigned: c.bank || 0 } };
    }
    const [series, tests] = await Promise.all([
      TestSeries.find({}).select('name').lean(),
      TrainerAssessment.find({ seriesId: { $nin: ['', null] } }).select('name testCode seriesId createdAt questions._id').sort({ createdAt: -1 }).lean()
    ]);
    const seriesName = Object.fromEntries(series.map((s) => [s._id.toString(), s.name]));
    res.json({
      ...bankMetaCache.data,
      canManage: canManageTestSeries(req),
      maxPerTest: MAX_Q(),
      tests: tests.map((t) => ({ id: t._id.toString(), name: t.name, testCode: t.testCode || '', seriesId: t.seriesId, seriesName: seriesName[t.seriesId] || '', questionCount: (t.questions || []).length }))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Question List filters (also used to relabel "all matching questions")
function bankFilterQuery(p = {}) {
  const str = (v) => String(v || '').trim();
  const q = {};
  const testId = str(p.testId);
  if (testId === 'none') q.testId = '';
  else if (testId) q.testId = testId;
  if (str(p.subject)) q.subject = str(p.subject);
  if (str(p.topic) === '__none__') q.topic = { $in: ['', null] };
  else if (str(p.topic)) q.topic = str(p.topic);
  if (str(p.difficulty)) q.difficulty = str(p.difficulty);
  if (str(p.importBatch)) q.importBatch = str(p.importBatch);
  if (p.qType === 'True/False') q.qType = 'True/False';
  else if (p.qType === 'MCQ') q.qType = { $ne: 'True/False' };
  const lang = str(p.language);
  if (lang) q.language = lang === 'English' ? { $in: ['English', '', null] } : lang;
  if (p.reported === 'true' || p.reported === true) q.reportCount = { $gt: 0 };
  const search = str(p.search).toLowerCase().slice(0, 100);
  if (search) q.searchText = { $regex: escapeRegex(search) };
  return q;
}

router.get('/question-bank', async (req, res) => {
  try {
    if (!staffOnly(req, res)) return;
    await ensureBankMigrated();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const q = bankFilterQuery(req.query);
    const testId = String(req.query.testId || '').trim();
    const sort = testId && testId !== 'none' ? { order: 1, createdAt: 1 } : { createdAt: -1, _id: -1 };
    const [rows, total] = await Promise.all([
      BankQuestion.find(q).select('-searchText').sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      BankQuestion.countDocuments(q)
    ]);
    const testIds = [...new Set(rows.map((r) => r.testId).filter((id) => mongoose.isValidObjectId(id)))];
    const tests = await TrainerAssessment.find({ _id: { $in: testIds } }).select('name testCode seriesId').lean();
    const seriesIds = [...new Set(tests.map((t) => t.seriesId).filter((id) => mongoose.isValidObjectId(id)))];
    const seriesName = Object.fromEntries((await TestSeries.find({ _id: { $in: seriesIds } }).select('name').lean()).map((s) => [s._id.toString(), s.name]));
    const testById = Object.fromEntries(tests.map((t) => [t._id.toString(), t]));
    res.json({
      total, page, limit,
      rows: rows.map((r) => {
        const t = testById[r.testId];
        return {
          testId: r.testId || '', testName: t?.name || '', testCode: t?.testCode || '', seriesName: t ? (seriesName[t.seriesId] || '') : '',
          index: Math.max(0, (r.order || 1) - 1),
          question: { ...r, _id: String(r._id) }
        };
      })
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Add one question (bank only, or into a test)
router.post('/question-bank', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    await ensureBankMigrated();
    const testId = await seriesTestOr404(res, String(req.body?.testId || ''));
    if (testId === null) return;
    const { question, error } = cleanBankQuestion(req.body?.question || {});
    if (error) return res.status(400).json({ error });
    if (testId && await testRoomLeft(testId) < 1) return res.status(400).json({ error: `This test already has ${MAX_Q()} questions (the most a test can hold). Save it to the bank only, or pick another test.` });
    const doc = await BankQuestion.create({ ...question, testId, order: testId ? await nextOrder(testId) : 0, createdBy: req.user?.name || '' });
    if (testId) await syncTestFromBank(testId);
    bankChanged();
    res.status(201).json({ id: doc._id.toString() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Bulk upload: up to 500 questions per request (the browser sends a 20,000-row file in chunks).
// Each row may carry testCode (e.g. TST2503FBB6) to land in that test; otherwise body.testId or the bank.
router.post('/question-bank/bulk', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    await ensureBankMigrated();
    const list = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (!list.length) return res.status(400).json({ error: 'No questions to upload' });
    if (list.length > BANK_MAX_BULK) return res.status(400).json({ error: `Send at most ${BANK_MAX_BULK} questions per request` });
    const defaultTestId = await seriesTestOr404(res, String(req.body?.testId || ''));
    if (defaultTestId === null) return;
    const importBatch = String(req.body?.importBatch || '').slice(0, 60) || `IMP-${Date.now().toString(36).toUpperCase()}`;

    // test codes used in this chunk → ids
    const codes = [...new Set(list.map((r) => String(r?.testCode || '').trim().toUpperCase()).filter(Boolean))];
    const codeTests = codes.length ? await TrainerAssessment.find({ testCode: { $in: codes }, seriesId: { $nin: ['', null] } }).select('_id testCode').lean() : [];
    const idByCode = Object.fromEntries(codeTests.map((t) => [String(t.testCode).toUpperCase(), t._id.toString()]));

    const errors = [];
    const docs = [];
    const room = {};
    const order = {};
    for (const [i, raw] of list.entries()) {
      const rowNo = Number(raw?.row) || i + 1;
      const code = String(raw?.testCode || '').trim().toUpperCase();
      if (code && !idByCode[code]) { errors.push({ row: rowNo, error: `Test ID ${code} not found` }); continue; }
      const testId = code ? idByCode[code] : defaultTestId;
      const { question, error } = cleanBankQuestion(raw, `Row ${rowNo}`);
      if (error) { errors.push({ row: rowNo, error }); continue; }
      if (testId) {
        if (room[testId] === undefined) { room[testId] = await testRoomLeft(testId); order[testId] = await nextOrder(testId); }
        if (room[testId] < 1) { errors.push({ row: rowNo, error: `Test ${code || ''} is full (${MAX_Q()} questions) — saved nothing for this row` }); continue; }
        room[testId] -= 1;
      }
      docs.push({ ...question, testId: testId || '', order: testId ? order[testId]++ : 0, importBatch, createdBy: req.user?.name || '' });
    }
    if (docs.length) await BankQuestion.insertMany(docs, { ordered: false });
    for (const testId of Object.keys(room)) await syncTestFromBank(testId);
    bankChanged();
    res.status(201).json({ inserted: docs.length, errors, importBatch });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Recent uploads (to check or undo one)
router.get('/question-bank/imports', async (req, res) => {
  try {
    if (!staffOnly(req, res)) return;
    const rows = await BankQuestion.aggregate([
      { $match: { importBatch: { $ne: '' } } },
      { $group: { _id: '$importBatch', count: { $sum: 1 }, at: { $min: '$createdAt' }, by: { $first: '$createdBy' }, tests: { $addToSet: '$testId' } } },
      { $sort: { at: -1 } },
      { $limit: 20 }
    ]);
    res.json(rows.map((r) => ({ importBatch: r._id, count: r.count, at: r.at, by: r.by || '', tests: (r.tests || []).filter(Boolean).length })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Undo a whole upload
router.delete('/question-bank/imports/:batch', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    const batch = String(req.params.batch || '');
    if (!batch) return res.status(400).json({ error: 'Invalid import' });
    const testIds = (await BankQuestion.distinct('testId', { importBatch: batch })).filter(Boolean);
    for (const testId of testIds) {
      if (await TestAttempt.exists({ assessmentId: testId })) {
        return res.status(409).json({ error: 'Students have already taken a test this upload added questions to. Delete those questions one by one instead.' });
      }
    }
    const out = await BankQuestion.deleteMany({ importBatch: batch });
    for (const testId of testIds) await syncTestFromBank(testId);
    bankChanged();
    res.json({ deleted: out.deletedCount || 0 });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Edit one question; a different testId moves it ('' = bank only)
router.put('/question-bank/:id', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid question' });
    const doc = await BankQuestion.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Question not found' });
    const { question, error } = cleanBankQuestion(req.body?.question || {});
    if (error) return res.status(400).json({ error });
    const oldTest = doc.testId || '';
    const newTest = 'testId' in (req.body || {}) ? await seriesTestOr404(res, String(req.body.testId || '')) : oldTest;
    if (newTest === null) return;
    if (newTest && newTest !== oldTest && await testRoomLeft(newTest) < 1) return res.status(400).json({ error: `That test already has ${MAX_Q()} questions.` });
    Object.assign(doc, question, { updatedBy: req.user?.name || '' });
    if (req.body?.question?.resolveReports) { doc.reports = []; doc.reportCount = 0; }
    if (newTest !== oldTest) { doc.testId = newTest; doc.order = newTest ? await nextOrder(newTest) : 0; }
    await doc.save();
    if (oldTest) await syncTestFromBank(oldTest);
    if (newTest && newTest !== oldTest) await syncTestFromBank(newTest);
    bankChanged();
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/question-bank/:id', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid question' });
    const doc = await BankQuestion.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Question not found' });
    await doc.deleteOne();
    if (doc.testId) await syncTestFromBank(doc.testId);
    bankChanged();
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Many at once: { ids, action: 'delete' | 'assign' | 'unassign', testId }
router.post('/question-bank/bulk-action', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    const action = req.body?.action;
    // Set Topic / Subject / Type on the ticked questions, or on every question matching the list filters
    if (action === 'relabel') {
      const set = {};
      const lab = req.body?.labels || {};
      ['topic', 'subject'].forEach((k) => { const v = String(lab[k] ?? '').trim().slice(0, 200); if (v) set[k] = v; });
      if (lab.qType === 'MCQ' || lab.qType === 'True/False') set.qType = lab.qType;
      if (!Object.keys(set).length) return res.status(400).json({ error: 'Enter a Topic, Subject or Type to set' });
      const pick = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter((id) => mongoose.isValidObjectId(id)).slice(0, 1000);
      const where = pick.length ? { _id: { $in: pick } } : bankFilterQuery(req.body?.filter || {});
      if (!pick.length && !Object.keys(where).length) return res.status(400).json({ error: 'Pick a filter (test, subject, topic, search…) or tick questions first, so the whole bank is not changed by mistake.' });
      const docs = await BankQuestion.find(where).select('_id testId q options rationale subject topic').lean();
      if (docs.length) {
        await BankQuestion.bulkWrite(docs.map((d) => {
          const next = { ...d, ...set };
          const searchText = [next.q, ...(next.options || []), next.rationale, next.subject, next.topic]
            .map((x) => String(x || '').replace(/<[^>]*>/g, ' ')).join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
          return { updateOne: { filter: { _id: d._id }, update: { $set: { ...set, searchText, updatedBy: req.user?.name || '' } } } };
        }));
      }
      for (const testId of new Set(docs.map((d) => d.testId).filter(Boolean))) await syncTestFromBank(testId);
      bankChanged();
      return res.json({ success: true, changed: docs.length });
    }
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter((id) => mongoose.isValidObjectId(id)).slice(0, 1000);
    if (!ids.length) return res.status(400).json({ error: 'Select questions first' });
    const rows = await BankQuestion.find({ _id: { $in: ids } }).select('_id testId createdAt').sort({ createdAt: 1 }).lean();
    const touched = new Set(rows.map((r) => r.testId).filter(Boolean));
    let changed = 0;
    if (action === 'delete') {
      changed = (await BankQuestion.deleteMany({ _id: { $in: rows.map((r) => r._id) } })).deletedCount || 0;
    } else if (action === 'unassign') {
      changed = (await BankQuestion.updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { testId: '', order: 0 } })).modifiedCount || 0;
    } else if (action === 'assign') {
      const testId = await seriesTestOr404(res, String(req.body?.testId || ''));
      if (testId === null) return;
      if (!testId) return res.status(400).json({ error: 'Pick a test' });
      const moving = rows.filter((r) => r.testId !== testId);
      const left = await testRoomLeft(testId);
      if (moving.length > left) return res.status(400).json({ error: `That test has room for ${Math.max(0, left)} more question(s) (max ${MAX_Q()}); you selected ${moving.length}.` });
      let next = await nextOrder(testId);
      await BankQuestion.bulkWrite(moving.map((r) => ({ updateOne: { filter: { _id: r._id }, update: { $set: { testId, order: next++ } } } })));
      changed = moving.length;
      touched.add(testId);
    } else {
      return res.status(400).json({ error: 'Unknown action' });
    }
    for (const testId of touched) await syncTestFromBank(testId);
    bankChanged();
    res.json({ success: true, changed });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Same +marks / -negative marks for every question of a test
router.post('/question-bank/test/:testId/marking', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    const testId = await seriesTestOr404(res, String(req.params.testId || ''));
    if (!testId) return testId === null ? undefined : res.status(400).json({ error: 'Pick a test' });
    const marks = Number(req.body?.marks);
    const negMarks = Number(req.body?.negMarks);
    if (!Number.isFinite(marks) || marks < 1 || marks > 20) return res.status(400).json({ error: 'Marks must be 1–20' });
    if (!Number.isFinite(negMarks) || negMarks < 0 || negMarks > 20) return res.status(400).json({ error: 'Negative marks must be 0–20' });
    await BankQuestion.updateMany({ testId }, { $set: { marks: Math.round(marks), negMarks: Math.round(negMarks * 100) / 100 } });
    await syncTestFromBank(testId);
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/question-bank/:id/resolve', async (req, res) => {
  try {
    if (!bankCanManage(req, res)) return;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid question' });
    const doc = await BankQuestion.findByIdAndUpdate(req.params.id, { $set: { reports: [], reportCount: 0 } }, { new: true });
    if (!doc) return res.status(404).json({ error: 'Question not found' });
    if (doc.testId) {
      await TrainerAssessment.updateOne({ _id: doc.testId, 'questions._id': doc._id }, { $set: { 'questions.$.reports': [] } });
    }
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Student: published series for my course, each test with my progress
router.get('/student-portal/test-series', async (req, res) => {
  try {
    if (req.user?.department !== 'student' || !req.user?.studentId) return res.status(403).json({ error: 'Please sign in with your student account.' });
    const st = await findStudentByAnyId(req.user.studentId);
    if (!st) return res.status(404).json({ error: 'Student not found' });
    const series = (await TestSeries.find({ status: 'Published' }).sort({ createdAt: -1 }).lean()).filter((s) => seriesForStudent(s, st));
    if (!series.length) return res.json([]);
    const tests = await TrainerAssessment.find({ seriesId: { $in: series.map((s) => s._id.toString()) }, mode: 'online', status: { $ne: 'Inactive' }, 'questions.0': { $exists: true } })
      .select('name topic seriesId seriesOrder totalMarks passMark durationMin timeLimit questions.marks createdAt openDate closeDate publishResult status level allocated.studentId')
      .sort({ seriesOrder: 1, createdAt: 1 }).lean();
    const attempts = await TestAttempt.find({ studentId: st.studentId, assessmentId: { $in: tests.map((t) => t._id.toString()) } }).lean();
    const myAtt = Object.fromEntries(attempts.map((a) => [a.assessmentId, a]));
    res.json(series.map((s) => {
      const list = tests.filter((t) => t.seriesId === s._id.toString()).map((t) => {
        const a = myAtt[t._id.toString()];
        const best = a ? Math.max(a.status === 'submitted' ? (a.score || 0) : 0, ...(a.attemptHistory || []).map((h) => h.score || 0)) : null;
        const tookIt = a && (a.status === 'submitted' || (a.attemptHistory || []).length);
        const hidden = t.publishResult === false;
        // Levelled tests open only once a trainer allocated them to this student
        const level = t.level || 0;
        // (a test already taken stays open so the student can still see the result)
        const locked = level > 0 && !a && !(t.allocated || []).some((x) => x.studentId === st.studentId);
        return {
          level, levelName: LEVEL_NAMES[level] || '', locked,
          lockReason: locked ? (level === 1 ? 'Your trainer will unlock this level for you.' : `Unlocks after you pass Level ${level - 1} (${LEVEL_NAMES[level - 1]}) — your trainer allocates it.`) : '',
          availability: seriesTestWindow(t), openDate: t.openDate || '', closeDate: t.closeDate || '', resultHidden: hidden,
          id: t._id.toString(), name: t.name, topic: t.topic || '',
          questionCount: (t.questions || []).length, totalMarks: t.totalMarks, passMark: t.passMark,
          durationMin: t.durationMin || minutesOf(t.timeLimit),
          state: !a ? 'not_started' : a.status === 'in_progress' ? 'in_progress' : 'submitted',
          lastScore: !hidden && a?.status === 'submitted' ? a.score : null,
          bestScore: tookIt && !hidden ? best : null,
          taken: Boolean(tookIt),
          attemptsTaken: a ? (a.attemptHistory || []).length + (a.status === 'submitted' ? 1 : 0) : 0
        };
      });
      const done = list.filter((t) => t.taken).length;
      return { id: s._id.toString(), name: s.name, description: s.description || '', courses: s.courses || [], tests: list, done, total: list.length };
    }).filter((s) => s.total > 0));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------- Online tests: student side ----------
async function portalStudentOf(req) {
  if (req.user?.department !== 'student' || !req.user?.studentId) return null;
  return findStudentByAnyId(req.user.studentId);
}

async function loadStudentTest(req, res) {
  const st = await portalStudentOf(req);
  if (!st) { res.status(403).json({ error: 'Please sign in with your student account.' }); return null; }
  if (!mongoose.isValidObjectId(req.params.id)) { res.status(400).json({ error: 'Invalid test' }); return null; }
  const test = await TrainerAssessment.findById(req.params.id);
  if (!test || test.mode !== 'online' || !(test.questions || []).length) { res.status(404).json({ error: 'This online test is not available.' }); return null; }
  if (test.seriesId) {
    const series = mongoose.isValidObjectId(test.seriesId) ? await TestSeries.findById(test.seriesId).lean() : null;
    if (!series || series.status !== 'Published' || !seriesForStudent(series, st)) { res.status(403).json({ error: 'This test series is not open for your course.' }); return null; }
    if (test.status === 'Inactive') { res.status(404).json({ error: 'This test is not available right now.' }); return null; }
    if (test.level > 0 && !(test.allocated || []).some((a) => a.studentId === st.studentId)
      && !(await TestAttempt.exists({ assessmentId: test._id.toString(), studentId: st.studentId }))) {
      res.status(403).json({ error: `Level ${test.level} (${LEVEL_NAMES[test.level]}) has not been allocated to you yet — your trainer unlocks it after you pass the level before.` });
      return null;
    }
  } else if (!sameBatch(test.batch, studentBatchOf(st))) { res.status(403).json({ error: 'This test is not for your batch.' }); return null; }
  return { st, test };
}

const cleanAnswers = (answers, test) => (test.questions || []).map((q, i) => {
  const a = Number(Array.isArray(answers) ? answers[i] : -1);
  return Number.isInteger(a) && a >= 0 && a < q.options.length ? a : -1;
});

// Score a set of answers: +marks for a correct answer, -negMarks for a wrong
// one (unanswered = 0). A question with bonusMarks > 0 gives everyone those
// marks whatever they answered (used for a wrong / disputed question).
function scoreAnswers(questions, answers) {
  let score = 0;
  let correct = 0;
  (questions || []).forEach((q, i) => {
    const a = Array.isArray(answers) ? answers[i] : -1;
    const right = a === q.answer;
    if (right) correct += 1;
    if ((Number(q.bonusMarks) || 0) > 0) score += Number(q.bonusMarks);
    else if (right) score += q.marks || 1;
    else if (Number.isInteger(a) && a >= 0) score -= Number(q.negMarks) || 0;
  });
  return { score: Math.max(0, Math.round(score * 100) / 100), correct };
}

// Grade, store the score on the test (same place a trainer's manual score
// goes) and refresh the student's test average & readiness
async function gradeAttempt(attempt, test, st, { auto = false } = {}) {
  const answers = cleanAnswers(attempt.answers, test);
  const { score, correct } = scoreAnswers(test.questions, answers);
  attempt.answers = answers;
  attempt.score = score;
  attempt.correct = correct;
  attempt.totalMarks = test.totalMarks;
  attempt.status = 'submitted';
  attempt.submittedAt = new Date();
  attempt.autoSubmitted = auto;
  attempt.late = !auto && Date.now() > new Date(attempt.endsAt).getTime() + TEST_GRACE_MS;

  // Compute and record AAPC-style chapter breakdown on attempt
  const chapterMap = {};
  test.questions.forEach((q, i) => {
    const chap = (q.chapter || test.topic || 'General Medical Coding').trim();
    if (!chapterMap[chap]) chapterMap[chap] = { name: chap, totalQuestions: 0, totalMarks: 0, earnedMarks: 0, correctCount: 0 };
    chapterMap[chap].totalQuestions += 1;
    const qMarks = q.marks || 1;
    chapterMap[chap].totalMarks += qMarks;
    if (answers[i] === q.answer) {
      chapterMap[chap].earnedMarks += qMarks;
      chapterMap[chap].correctCount += 1;
    }
  });
  attempt.chapterScores = chapterMap;
  await attempt.save();

  // Test Series mocks are practice: the attempt keeps the score, but it does not
  // go into the batch test average / readiness
  if (!test.seriesId) {
    const key = attempt.studentKey || studentKeyOf(st);
    const fresh = await TrainerAssessment.findById(test._id);
    const scores = fresh.scores instanceof Map ? Object.fromEntries(fresh.scores) : (fresh.scores || {});
    scores[key] = score;
    fresh.scores = scores;
    if (fresh.status === 'Active') fresh.status = 'Scored';
    await fresh.save();
    await recomputeAssessmentScores([key]);
  }
  await notifyStudent(st.studentId, {
    type: 'score', title: `Score: ${test.name}`,
    message: `You scored ${score}/${test.totalMarks} (${correct} of ${test.questions.length} correct)${auto ? ' — submitted automatically when time ran out' : ''}.`,
    createdBy: test.trainerName || ''
  });
  if (test.trainerId) {
    await pushNotification({
      audience: 'trainer', recipientId: test.trainerId, recipientName: test.trainerName, type: 'submission',
      title: `${st.name} finished ${test.name}`, message: `Score ${score}/${test.totalMarks}${attempt.late ? ' · submitted late' : ''}.`,
      studentId: st.studentId, createdBy: st.name
    });
  }
  return attempt;
}

// Attempts left open past their time are closed with whatever was saved
async function closeIfExpired(attempt, test, st) {
  if (attempt?.status === 'in_progress' && Date.now() > new Date(attempt.endsAt).getTime() + TEST_GRACE_MS) {
    return gradeAttempt(attempt, test, st, { auto: true });
  }
  return attempt;
}

function studentTestView(test, attempt, st) {
  const base = {
    id: test._id.toString(), name: test.name, type: test.type, topic: test.topic || '', date: test.date || '',
    durationMin: test.durationMin || minutesOf(test.timeLimit), totalMarks: test.totalMarks, passMark: test.passMark,
    questionCount: test.questions.length, trainerName: test.trainerName || '',
    opensToday: !test.date || test.date <= todayStr(),
    alreadyScored: !attempt && Object.prototype.hasOwnProperty.call(test.scores instanceof Map ? Object.fromEntries(test.scores) : (test.scores || {}), studentKeyOf(st)),
    attemptIteration: attempt?.attemptIteration || 1,
    reallocated: Boolean(attempt?.reallocated),
    isSeries: Boolean(test.seriesId),
    openDate: test.openDate || '', closeDate: test.closeDate || '',
    availability: test.seriesId ? seriesTestWindow(test) : 'open'
  };
  if (!attempt) return { ...base, state: 'not_started' };
  if (attempt.status === 'in_progress') {
    return {
      ...base, state: 'in_progress', endsAt: attempt.endsAt, serverNow: new Date(),
      answers: cleanAnswers(attempt.answers, test),
      questions: test.questions.map((q) => ({
        q: q.q, options: q.options, marks: q.marks, chapter: q.chapter || '',
        negMarks: q.negMarks || 0, hint: q.hint || '', qType: q.qType || 'MCQ', topic: q.topic || '',
        passage: q.passage || '', instruction: q.instruction || '', font: q.font || ''
      }))
    };
  }
  // Results not published yet: confirm the submission only
  if (test.seriesId && test.publishResult === false) {
    return { ...base, state: 'submitted', resultHidden: true, submittedAt: attempt.submittedAt, autoSubmitted: attempt.autoSubmitted };
  }

  // AAPC-style chapter breakdown calculation
  const chapterMap = {};
  test.questions.forEach((q, i) => {
    const chap = (q.chapter || test.topic || 'General Medical Coding').trim();
    if (!chapterMap[chap]) chapterMap[chap] = { name: chap, totalQuestions: 0, totalMarks: 0, earnedMarks: 0, correctCount: 0 };
    chapterMap[chap].totalQuestions += 1;
    const qMarks = q.marks || 1;
    chapterMap[chap].totalMarks += qMarks;
    if (attempt.answers?.[i] === q.answer) {
      chapterMap[chap].earnedMarks += qMarks;
      chapterMap[chap].correctCount += 1;
    }
  });
  const chapterBreakdown = Object.values(chapterMap).map((c) => {
    const pct = c.totalMarks > 0 ? Math.round((c.earnedMarks / c.totalMarks) * 100) : 0;
    return {
      ...c,
      percentage: pct,
      mastery: pct >= 75 ? 'Strength' : pct >= 60 ? 'Moderate' : 'Improvement Area'
    };
  });

  return {
    ...base,
    state: 'submitted',
    score: attempt.score,
    correct: attempt.correct,
    submittedAt: attempt.submittedAt,
    autoSubmitted: attempt.autoSubmitted,
    rationale: test.rationale || '',
    chapterBreakdown,
    attemptIteration: attempt.attemptIteration || 1,
    reallocated: Boolean(attempt.reallocated),
    review: test.questions.map((q, i) => ({
      q: q.q,
      options: q.options,
      marks: q.marks,
      answer: q.answer,
      yours: attempt.answers?.[i] ?? -1,
      chapter: q.chapter || '',
      rationale: q.rationale || test.rationale || '',
      audioRationaleUrl: q.audioRationaleUrl || '',
      audioRationaleText: q.audioRationaleText || q.rationale || test.rationale || '',
      negMarks: q.negMarks || 0, bonusMarks: q.bonusMarks || 0, hint: q.hint || '',
      passage: q.passage || '', instruction: q.instruction || '', font: q.font || ''
    }))
  };
}

// Leaderboard endpoint for mock exams and practice exams
router.get('/student-portal/tests/:id/leaderboard', async (req, res) => {
  try {
    const test = await TrainerAssessment.findById(req.params.id).select('name topic totalMarks passMark batch mode type seriesId publishResult');
    if (!test) return res.status(404).json({ error: 'Assessment not found' });
    if (req.user?.department === 'student' && test.seriesId && test.publishResult === false) {
      return res.status(403).json({ error: 'Results for this test are not published yet.' });
    }
    const currentStudentId = req.query.studentId || req.user?.studentId || '';

    const attempts = await TestAttempt.find({ assessmentId: req.params.id, status: 'submitted' })
      .sort({ score: -1, submittedAt: 1 })
      .limit(100);

    const MEDALS = ['🥇', '🥈', '🥉'];
    const leaderboard = attempts.map((att, idx) => {
      const timeMs = att.submittedAt && att.startedAt ? Math.max(0, new Date(att.submittedAt).getTime() - new Date(att.startedAt).getTime()) : 0;
      const durationMin = Math.round(timeMs / 60000);
      const totalMarks = att.totalMarks || test.totalMarks || 1;
      const percentage = Math.round(((att.score || 0) / totalMarks) * 100);
      const isCurrent = currentStudentId && att.studentId === currentStudentId;
      return {
        rank: idx + 1,
        medal: MEDALS[idx] || `${idx + 1}`,
        studentId: att.studentId,
        studentName: att.studentName || 'Student',
        score: att.score || 0,
        totalMarks,
        correct: att.correct || 0,
        percentage,
        durationMin,
        submittedAt: att.submittedAt,
        attemptIteration: att.attemptIteration || 1,
        isCurrentUser: Boolean(isCurrent),
        passed: (att.score || 0) >= (test.passMark || Math.ceil(totalMarks * 0.7))
      };
    });

    res.json({
      testName: test.name,
      testType: test.type,
      totalMarks: test.totalMarks,
      passMark: test.passMark,
      totalParticipants: attempts.length,
      leaderboard
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Student side reallocation / retake request
router.post('/student-portal/tests/:id/reallocate', async (req, res) => {
  try {
    const ctx = await loadStudentTest(req, res);
    if (!ctx) return;
    const { st, test } = ctx;
    // Students retake Test Series mocks themselves; batch tests are reallocated by the trainer
    if (!test.seriesId) return res.status(403).json({ error: 'Ask your trainer to reallocate this test if you need to take it again.' });
    if (seriesTestWindow(test) !== 'open') return res.status(409).json({ error: 'This test is not open for attempts right now.' });
    const { reason = 'Retake exam to practice weak chapters and improve score' } = req.body || {};

    const attempt = await TestAttempt.findOne({ assessmentId: req.params.id, studentId: st.studentId });
    if (!attempt || attempt.status !== 'submitted') {
      return res.status(400).json({ error: 'You have not completed an attempt yet to retake.' });
    }

    const historyEntry = {
      attemptIteration: attempt.attemptIteration || 1,
      score: attempt.score || 0,
      totalMarks: attempt.totalMarks || test.totalMarks,
      correct: attempt.correct || 0,
      submittedAt: attempt.submittedAt || new Date(),
      chapterScores: attempt.chapterScores || {}
    };

    const nextIteration = (attempt.attemptIteration || 1) + 1;
    attempt.attemptHistory = [...(attempt.attemptHistory || []), historyEntry];
    attempt.attemptIteration = nextIteration;
    attempt.reallocated = true;
    attempt.reallocatedAt = new Date();
    attempt.reallocatedBy = st.name;
    attempt.reallocationReason = reason;
    const now = new Date();
    attempt.startedAt = now;
    attempt.endsAt = new Date(now.getTime() + (test.durationMin || 45) * 60000);
    attempt.answers = (test.questions || []).map(() => -1);
    attempt.score = null;
    attempt.correct = 0;
    attempt.status = 'in_progress';
    attempt.submittedAt = null;
    attempt.autoSubmitted = false;
    attempt.late = false;
    await attempt.save();

    if (test.trainerId) {
      await pushNotification({
        audience: 'trainer',
        recipientId: test.trainerId,
        recipientName: test.trainerName,
        type: 'exam_retake',
        title: `${st.name} retaking ${test.name} (Attempt ${nextIteration})`,
        message: `${st.name} has reallocated and begun Attempt ${nextIteration} for ${test.name}. Reason: ${reason}`,
        studentId: st.studentId,
        createdBy: st.name
      }).catch(() => {});
    }

    res.json(studentTestView(test, attempt, st));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Student flags a wrong / unclear question (shows in Test Series → Questions → Reported)
router.post('/student-portal/tests/:id/report', async (req, res) => {
  try {
    const ctx = await loadStudentTest(req, res);
    if (!ctx) return;
    const { st, test } = ctx;
    const idx = Number(req.body?.index);
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (!Number.isInteger(idx) || idx < 0 || idx >= test.questions.length) return res.status(400).json({ error: 'Invalid question' });
    if (!reason) return res.status(400).json({ error: 'Tell us what is wrong with this question.' });
    const q = test.questions[idx];
    q.reports = (q.reports || []).filter((r) => r.studentId !== st.studentId);
    q.reports.push({ studentId: st.studentId, studentName: st.name, reason, at: new Date() });
    await test.save();
    if (test.seriesId) {
      await BankQuestion.updateOne({ _id: q._id }, { $set: { reports: q.reports, reportCount: q.reports.length } }).catch(() => {});
    }
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/student-portal/tests/:id', async (req, res) => {
  try {
    const ctx = await loadStudentTest(req, res);
    if (!ctx) return;
    let attempt = await TestAttempt.findOne({ assessmentId: req.params.id, studentId: ctx.st.studentId });
    attempt = await closeIfExpired(attempt, ctx.test, ctx.st);
    res.json(studentTestView(ctx.test, attempt, ctx.st));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/student-portal/tests/:id/start', async (req, res) => {
  try {
    const ctx = await loadStudentTest(req, res);
    if (!ctx) return;
    const { st, test } = ctx;
    let attempt = await TestAttempt.findOne({ assessmentId: req.params.id, studentId: st.studentId });
    if (!attempt || (test.seriesId && attempt.status === 'submitted')) {
      const win = test.seriesId ? seriesTestWindow(test) : 'open';
      if (win === 'upcoming') return res.status(409).json({ error: `This test opens on ${test.openDate.replace('T', ' ')}.` });
      if (win === 'closed' && !attempt) return res.status(409).json({ error: `This test closed on ${test.closeDate.replace('T', ' ')}.` });
    }
    if (!attempt) {
      if (test.date && test.date > todayStr()) return res.status(409).json({ error: `This test opens on ${test.date}.` });
      const view = studentTestView(test, null, st);
      if (view.alreadyScored) return res.status(409).json({ error: 'Your trainer has already entered a score for this test.' });
      const now = new Date();
      try {
        attempt = await TestAttempt.create({
          assessmentId: req.params.id, studentId: st.studentId, studentKey: studentKeyOf(st), studentName: st.name,
          batch: studentBatchOf(st), startedAt: now,
          endsAt: new Date(now.getTime() + (test.durationMin || minutesOf(test.timeLimit)) * 60000),
          answers: test.questions.map(() => -1), totalMarks: test.totalMarks
        });
      } catch (err) {
        if (err?.code !== 11000) throw err; // double click → reuse the attempt just created
        attempt = await TestAttempt.findOne({ assessmentId: req.params.id, studentId: st.studentId });
      }
    }
    attempt = await closeIfExpired(attempt, test, st);
    res.json(studentTestView(test, attempt, st));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Autosave while the student works (keeps answers if the browser closes)
router.post('/student-portal/tests/:id/save', async (req, res) => {
  try {
    const ctx = await loadStudentTest(req, res);
    if (!ctx) return;
    const attempt = await TestAttempt.findOne({ assessmentId: req.params.id, studentId: ctx.st.studentId });
    if (!attempt || attempt.status !== 'in_progress') return res.status(409).json({ error: 'This attempt is closed.' });
    if (Date.now() > new Date(attempt.endsAt).getTime() + TEST_GRACE_MS) return res.status(409).json({ error: 'Time is over.' });
    attempt.answers = cleanAnswers(req.body?.answers, ctx.test);
    await attempt.save();
    res.json({ success: true, savedAt: new Date() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/student-portal/tests/:id/submit', async (req, res) => {
  try {
    const ctx = await loadStudentTest(req, res);
    if (!ctx) return;
    const { st, test } = ctx;
    let attempt = await TestAttempt.findOne({ assessmentId: req.params.id, studentId: st.studentId });
    if (!attempt) return res.status(409).json({ error: 'Start the test first.' });
    if (attempt.status === 'in_progress') {
      // Answers sent after the time (plus grace) are ignored — the saved ones count
      if (Date.now() <= new Date(attempt.endsAt).getTime() + TEST_GRACE_MS) attempt.answers = cleanAnswers(req.body?.answers, test);
      attempt = await gradeAttempt(attempt, test, st);
    }
    res.json(studentTestView(test, attempt, st));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Class recordings ----------
router.get('/trainer/live-class/history', async (req, res) => {
  try {
    const query = { isLive: false };
    if (isTrainerReq(req)) query.trainerId = myTrainerId(req);
    else if (req.query.trainerId) query.trainerId = String(req.query.trainerId);
    if (req.query.batch) query.batch = String(req.query.batch);
    const list = await LiveClassSession.find(query).sort({ startedAt: -1 }).limit(30)
      .select('trainerId trainerName batch topic startedAt endedAt recordingUrl recordingAddedAt joins notes attendanceSaved');
    res.json(list.map((s) => ({
      sessionId: s._id.toString(), batch: s.batch, topic: s.topic, startedAt: s.startedAt, endedAt: s.endedAt,
      recordingUrl: s.recordingUrl || '', joins: (s.joins || []).length, notes: (s.notes || []).length, attendanceSaved: s.attendanceSaved
    })));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/trainer/live-class/:id/recording', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid session' });
    const url = String(req.body?.url || '').trim();
    if (url && (!/^https?:\/\/\S+$/i.test(url) || url.length > 1000)) return res.status(400).json({ error: 'Paste a valid https:// link' });
    const sess = await LiveClassSession.findById(req.params.id);
    if (!sess) return res.status(404).json({ error: 'Session not found' });
    if (!trainerOwnsRecord(req, sess)) return res.status(403).json(NOT_YOUR_RECORD);
    const isNew = url && !sess.recordingUrl;
    sess.recordingUrl = url;
    sess.recordingAddedAt = url ? new Date() : null;
    await sess.save();
    if (isNew) {
      await notifyBatch(sess.batch, {
        type: 'recording', title: `Class recording: ${sess.topic || 'class'}`,
        message: `The recording of ${new Date(sess.startedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}'s class is ready. Open Classes to watch it.`,
        createdBy: sess.trainerName || ''
      });
    }
    res.json({ success: true, recordingUrl: sess.recordingUrl });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Doubt follow-ups (student) ----------
async function loadOwnDoubt(req, res) {
  const st = await portalStudentOf(req);
  if (!st) { res.status(403).json({ error: 'Please sign in with your student account.' }); return null; }
  if (!mongoose.isValidObjectId(req.params.id)) { res.status(400).json({ error: 'Invalid doubt' }); return null; }
  const doubt = await TrainerDoubt.findById(req.params.id);
  if (!doubt || doubt.studentId !== st.studentId) { res.status(404).json({ error: 'Doubt not found' }); return null; }
  return { st, doubt };
}

router.post('/student-portal/doubts/:id/followup', async (req, res) => {
  try {
    const ctx = await loadOwnDoubt(req, res);
    if (!ctx) return;
    const { st, doubt } = ctx;
    const text = String(req.body?.text || '').trim().slice(0, 2000);
    if (!text) return res.status(400).json({ error: 'Write your follow-up question' });
    if (!(doubt.thread || []).length && doubt.reply) {
      // keep the first reply in the conversation
      doubt.thread.push({ by: 'trainer', name: doubt.trainerName || 'Trainer', text: doubt.reply, at: doubt.repliedAt || doubt.updatedAt });
    }
    const now = new Date();
    doubt.thread.push({ by: 'student', name: st.name, text, at: now });
    doubt.status = 'New';
    doubt.lastStudentAt = now;
    doubt.resolvedByStudent = false;
    doubt.resolvedAt = null;
    doubt.reminderSentAt = null;
    doubt.escalatedAt = null;
    await doubt.save();
    if (doubt.trainerId) {
      await pushNotification({
        audience: 'trainer', recipientId: doubt.trainerId, recipientName: doubt.trainerName, type: 'doubt',
        title: `Follow-up from ${st.name}`, message: `${doubt.topic ? `${doubt.topic}: ` : ''}${text.slice(0, 200)}`,
        studentId: st.studentId, createdBy: st.name
      });
    }
    res.json(formatDoubt(doubt));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/student-portal/doubts/:id/resolve', async (req, res) => {
  try {
    const ctx = await loadOwnDoubt(req, res);
    if (!ctx) return;
    ctx.doubt.resolvedByStudent = true;
    ctx.doubt.resolvedAt = new Date();
    await ctx.doubt.save();
    res.json(formatDoubt(ctx.doubt));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Head of Trainer scheduling: Calendar, Availability, Consultations (booking links), 1:1 Sessions
registerSchedulingRoutes(router, {
  createDemoRecord, ensureDemoClassroom, publicAppBase, pushNotification,
  sessionTrainerId, trainerOwnsRecord, isTrainerLeader, NOT_YOUR_RECORD,
  findPortalStudent, studentBatchOf
});

// Attendance & Leave desk for every employee
// One HR's performance over the last few FULL months (IJP / promotion eligibility).
// Targets are the ones their heads set in My Targets (Team Lead / Branch Head /
// Department Head → one HR, or "All HR" of a branch / the organisation): each
// task's achievement = done ÷ target, capped at 100% (target completed = 100%). A month's achievement is the
// average of its tasks; the overall figure is the average of months that had
// targets. Counting follows My Targets, except admissions, which follow the HR's
// own Admitted Students page. Each task is capped at 100% — completing the
// target shows 100%; below it the actual % is compared. "Daily" tasks (any one
// of the head's per-day options) score each working day and average them.
async function hrPerformanceFor({ name, branch = '', months = 3 }) {
  const who = String(name || '').trim();
  if (!who) return null;
  await ensureStaffNamesLoaded();
  const nowKey = monthKeyIst();
  const [cy, cm] = nowKey.split('-').map(Number);
  const monthList = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(cy, cm - 2 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }).reverse();
  const [fy, fm] = monthList[0].split('-').map(Number);
  const startUtc = new Date(Date.UTC(fy, fm - 1, 1) - 330 * 60000);
  const endUtc = new Date(Date.UTC(cy, cm - 1, 1) - 330 * 60000); // start of this month
  const firstDay = `${monthList[0]}-01`;
  const endDay = `${nowKey}-01`;
  const ninetyAgo = new Date(Date.now() - 90 * 86400000);
  const nameHit = new Map();
  const isMine = (n, recBranch = '') => {
    if (!n) return false;
    const k = `${n}\u0001${recBranch}`;
    if (!nameHit.has(k)) nameHit.set(k, namesMatch(who, n, branch, recBranch));
    return nameHit.get(k);
  };
  const bKey = (v) => branchShort(v || '').toLowerCase();

  // Head-set targets that apply to this HR
  const allTasks = await HrTarget.find({ month: { $in: monthList } }).sort({ createdAt: -1 }).lean();
  const tasks = allTasks.filter((t) => {
    const isAll = /^all\s*hr$/i.test(String(t.assignedTo || '').trim());
    if (isAll) return !t.branch || !branch || bKey(t.branch) === bKey(branch);
    return isMine(t.assignedTo, t.branch || '');
  });
  const metrics = new Set(tasks.map((t) => t.metric || 'custom'));
  const ownerStudents = ownerQueryWithBranch(who, branch, STUDENT_OWNER_FIELDS, BRANCH_FIELDS_STUDENT);

  const [admAgg, feeStudents, logs, demos, leads, recs, leaveList] = await Promise.all([
    Student.aggregate([
      { $match: { $and: [ownerStudents, { $expr: { $and: [{ $gte: [STUDENT_ADMISSION_DATE, startUtc] }, { $lt: [STUDENT_ADMISSION_DATE, endUtc] }] } }] } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: STUDENT_ADMISSION_DATE, timezone: 'Asia/Kolkata' } }, n: { $sum: 1 } } }
    ]),
    metrics.has('fees')
      ? Student.find({ $and: [ownerStudents, { $or: [{ 'receipts.0': { $exists: true } }, { createdAt: { $gte: startUtc } }, { registeredAt: { $gte: startUtc } }] }] }).select('receipts paidAmount registeredAt admissionDate createdAt').lean()
      : [],
    CallLog.find({ date: { $gte: firstDay, $lt: endDay } }).select('counselorName date').lean(),
    metrics.has('demos') ? Demo.find({ createdAt: { $gte: startUtc, $lt: endUtc } }).select('bookedBy counselor counselorName hrName allocatedTo branch location createdAt').lean() : [],
    metrics.has('leads') ? StudentLead.find({ createdAt: { $gte: startUtc, $lt: endUtc } }).select('counselorAssigned allocatedTo branch createdAt').lean() : [],
    CallRecording.find({ isDeleted: { $ne: true }, 'ai.status': 'done', 'ai.scored': true, createdAt: { $gte: ninetyAgo } }).select('counselorName ai.score').lean(),
    metrics.has('daily') ? approvedLeaveDays(firstDay, `${monthList[monthList.length - 1]}-31`) : []
  ]);
  // Per-day calls & admissions (for "daily" targets)
  const callsByDay = new Map();
  const admByDay = new Map();
  admAgg.forEach((r) => admByDay.set(r._id, (admByDay.get(r._id) || 0) + r.n));
  logs.forEach((c) => { if (isMine(c.counselorName)) { const d = String(c.date).slice(0, 10); callsByDay.set(d, (callsByDay.get(d) || 0) + 1); } });
  const myLeave = new Set();
  leaveList.forEach((l) => { if (namesMatch(who, l.name)) l.days.forEach((d) => myLeave.add(d)); });

  // Done per metric per month
  const done = new Map(); // `${metric}|${month}` → number
  const bump = (metric, month, n = 1) => { if (monthList.includes(month)) done.set(`${metric}|${month}`, (done.get(`${metric}|${month}`) || 0) + n); };
  admAgg.forEach((r) => bump('admissions', String(r._id).slice(0, 7), r.n));
  logs.forEach((c) => { if (isMine(c.counselorName)) bump('calls', String(c.date).slice(0, 7)); });
  demos.forEach((d) => { if ([d.bookedBy, d.counselor, d.counselorName, d.hrName, d.allocatedTo].some((c) => isMine(c, d.branch || d.location || ''))) bump('demos', String(dayKeyIst(d.createdAt)).slice(0, 7)); });
  leads.forEach((l) => { if ([l.counselorAssigned, l.allocatedTo].some((c) => isMine(c, l.branch || ''))) bump('leads', String(dayKeyIst(l.createdAt)).slice(0, 7)); });
  feeStudents.forEach((st) => {
    const receipts = Array.isArray(st.receipts) ? st.receipts : [];
    if (receipts.length) receipts.forEach((r) => bump('fees', String(dayKeyIst(r.date || r.at)).slice(0, 7), Number(r.amount) || 0));
    else bump('fees', String(dayKeyIst(st.registeredAt || st.admissionDate || st.createdAt)).slice(0, 7), Number(st.paidAmount) || 0);
  });

  const rows = monthList.map((month) => {
    // One target per metric: the HR's own task beats an "All HR" one
    const byMetric = new Map();
    tasks.filter((t) => t.month === month).forEach((t) => {
      const metric = t.metric || 'custom';
      const key = metric === 'custom' ? `custom:${t._id}` : metric;
      const own = !/^all\s*hr$/i.test(String(t.assignedTo || '').trim());
      const cur = byMetric.get(key);
      if (!cur || (own && !cur.own)) byMetric.set(key, { t, own });
    });
    const items = [...byMetric.values()].map(({ t }) => {
      const metric = t.metric || 'custom';
      if (metric === 'daily') {
        const options = cleanDailyOptions(t.options);
        const sc = scoreDailyMonth({ options, month, uptoDay: '', leave: myLeave, callsByDay, admByDay });
        return {
          title: t.title, metric, label: describeDailyOptions(options) ? `Daily: ${describeDailyOptions(options)}` : 'Daily target',
          target: sc.daysCounted, done: sc.daysMet, pct: sc.pct, daily: true, setBy: t.assignedBy || ''
        };
      }
      const target = Number(t.target) || 0;
      const got = metric === 'custom'
        ? (t.entries || []).filter((e) => isMine(e.hr) && String(e.date || '').slice(0, 7) === month).reduce((a, e) => a + (Number(e.count) || 0), 0)
        : (done.get(`${metric}|${month}`) || 0);
      return { title: t.title, metric, label: TARGET_METRICS[metric] || t.title || 'Task', target, done: got, pct: target ? Math.min(100, Math.round((got / target) * 100)) : null, setBy: t.assignedBy || '' };
    }).filter((x) => x.target > 0 || x.daily);
    const pcts = items.map((x) => x.pct).filter((v) => v !== null);
    return {
      month,
      admissions: done.get(`admissions|${month}`) || 0,
      calls: done.get(`calls|${month}`) || 0,
      targets: items,
      pct: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null
    };
  });
  const withTargets = rows.filter((r) => r.pct !== null);
  const myScores = recs.filter((r) => isMine(r.counselorName)).map((r) => Number(r.ai?.score)).filter((n) => Number.isFinite(n));
  return {
    months: rows,
    avgAdmissions: Math.round((rows.reduce((a, r) => a + r.admissions, 0) / months) * 10) / 10,
    targetPct: withTargets.length ? Math.round(withTargets.reduce((a, r) => a + r.pct, 0) / withTargets.length) : null,
    monthsWithTargets: withTargets.length,
    callScore: myScores.length ? Math.round((myScores.reduce((a, b) => a + b, 0) / myScores.length) * 10) / 10 : null,
    scoredCalls: myScores.length
  };
}
registerStaffDeskRoutes(router, { pushNotification, hrPerformanceFor });

router.use('/wiseapp', wiseappRouter);

export default router;

