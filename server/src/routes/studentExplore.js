import Student from '../models/Student.js';
import TestAttempt from '../models/TestAttempt.js';
import StudentRequest from '../models/StudentRequest.js';
import CourseFeeRate from '../models/CourseFeeRate.js';
import CommunityPost from '../models/CommunityPost.js';
import crypto from 'crypto';
import { isS3Configured, putObjectBuffer, signedUrlForStoredFile } from '../utils/s3Storage.js';
import { reminderChannels, DEFAULT_FEE_REMINDERS } from '../utils/feeReminders.js';
import AppSetting from '../models/AppSetting.js';
import Branch from '../models/Branch.js';
import BankQuestion from '../models/BankQuestion.js';
import ClassAttendance from '../models/ClassAttendance.js';
import ExpertProfile from '../models/ExpertProfile.js';
import StudentDirectMessage from '../models/StudentDirectMessage.js';

// ============================================================================
// STUDENT PORTAL — EXPLORE
//   GET  /student-portal/explore              course store, rankings, success wall,
//                                              community, convocation, Grow with TF
//   PUT  /student-portal/:id/prefs            privacy, fee reminders, notebook
//   POST /student-portal/community/:id/rsvp   RSVP / cancel for an event
//   *    /community-posts                     HR / CCCP / Training publish events,
//                                              convocation dates and expert openings
// Every student action that needs a person (enrol in a course, register for
// convocation, verify a job, publish a story …) is a StudentRequest on the
// student's HR desk — see HR_REQUEST_TYPES.
// ============================================================================

// Rewards a student can buy with reward points (redeem_reward requests).
// Program rules, not student data — the server prices every request from here.
export const PORTAL_REWARDS = [
  { id: 'qbank', title: 'Extra question-bank practice pack', points: 500 },
  { id: 'mock', title: 'Extra mock interview slot', points: 800 },
  { id: 'masterclass', title: 'Masterclass seat', points: 1000 },
  { id: 'coupon500', title: '₹500 coupon on your next course', points: 1200 }
];

// ---- Student Portal settings (Admin → Student Portal) ----
export const PORTAL_SETTINGS_KEY = 'student_portal';
// Student modules Admin can switch off (Dashboard and Student Account always stay on)
export const PORTAL_MODULES = {
  classes: 'All India Classes', library: 'Learning Library', practice: 'Practice & Examinations', performance: 'Academic Performance',
  trainers: 'Trainer Management', connect: 'TF Connect', messages: 'Personal messages', career: 'Career Readiness',
  certification: 'Career & Certification', codivia: 'Codivia Live Charts', payments: 'Fees & Payments', store: 'Course Store', membership: 'Membership & Referrals',
  merit: 'Merit Rewards', rankings: 'Rankings & Success Wall', community: 'Alumni Community', convocation: 'Convocation',
  grow: 'Grow with ThoughtFlows', partners: 'Franchise & Partnerships', support: 'Student Support'
};
// Which module a student request belongs to (blocked while the module is off)
export const REQUEST_MODULE = {
  course_enrollment: 'store', redeem_reward: 'merit', convocation_registration: 'convocation', employment_verification: 'certification',
  success_story: 'community', alumni_connect: 'community', expert_application: 'grow', franchise_application: 'partners', chat_report: 'messages'
};
export const DEFAULT_PORTAL_SETTINGS = {
  disabledModules: [],
  agreement: { version: '', title: 'Student agreement', text: '' },
  // Merit points per achievement (academic rewards, not cash)
  merit: { present: 10, late: 5, test: 20, testHigh: 30, syllabus: 200, mock: 100, certified: 1000, practiceCorrect: 1, practiceCap: 500 },
  // Achievement coupons (₹ off the next course; HR applies them at enrolment)
  coupons: { certified: 2000, placed: 1000 },
  // Configurable Weekly Star Rating weights (%)
  starWeights: { attendance: 20, assessment: 25, practice: 25, progress: 15, participation: 15 },
  // Configurable portal thresholds
  thresholds: { referralReward: 1500, readinessTarget: 80, attendanceTarget: 75 }
};
let settingsCache = { at: 0, value: null };
export async function loadPortalSettings(fresh = false) {
  if (!fresh && settingsCache.value && Date.now() - settingsCache.at < 60000) return settingsCache.value;
  const doc = await AppSetting.findOne({ key: PORTAL_SETTINGS_KEY }).lean().catch(() => null);
  const v = doc?.value || {};
  const value = {
    disabledModules: Array.isArray(v.disabledModules) ? v.disabledModules.filter((m) => PORTAL_MODULES[m]) : [],
    agreement: { ...DEFAULT_PORTAL_SETTINGS.agreement, ...(v.agreement || {}) },
    merit: { ...DEFAULT_PORTAL_SETTINGS.merit, ...(v.merit || {}) },
    coupons: { ...DEFAULT_PORTAL_SETTINGS.coupons, ...(v.coupons || {}) },
    starWeights: { ...DEFAULT_PORTAL_SETTINGS.starWeights, ...(v.starWeights || {}) },
    thresholds: { ...DEFAULT_PORTAL_SETTINGS.thresholds, ...(v.thresholds || {}) }
  };
  settingsCache = { at: Date.now(), value };
  return value;
}
export const moduleOff = async (module) => Boolean(module) && (await loadPortalSettings()).disabledModules.includes(module);

// Achievement coupons a student has earned (derived from their record)
export function achievementCoupons(st, settings, isCertified, isPlaced) {
  const tail = String(st.studentId || '').replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase();
  const list = [];
  if (isCertified(st) && settings.coupons.certified > 0) list.push({ code: `TFCERT-${tail}`, value: settings.coupons.certified, reason: 'Certification cleared' });
  if (isPlaced(st) && settings.coupons.placed > 0) list.push({ code: `TFJOB-${tail}`, value: settings.coupons.placed, reason: 'First job' });
  return list;
}

// Merit points: earned from the student's own academic record (so nothing can
// be credited twice), minus rewards already approved or waiting with HR.
export async function computeMerit(st, settings, isCertified) {
  const M = settings.merit;
  const key = st.studentId ? String(st.studentId) : String(st._id);
  const [att, attempts, rewardReqs] = await Promise.all([
    ClassAttendance.find({ $or: [{ [`records.${key}`]: { $exists: true } }, { [`records.${st._id}`]: { $exists: true } }] })
      .select(`records.${key} records.${st._id}`).lean(),
    TestAttempt.find({ studentId: st.studentId, status: 'submitted' }).select('score totalMarks').lean(),
    StudentRequest.find({ studentId: st.studentId, type: 'redeem_reward', status: { $in: ['Open', 'Scheduled', 'Resolved'] } }).select('status details').lean()
  ]);
  const statusOf = (a) => (a.records || {})[key] || (a.records || {})[String(st._id)];
  const present = att.filter((a) => statusOf(a) === 'Present').length;
  const late = att.filter((a) => statusOf(a) === 'Late').length;
  const tests = attempts.length;
  const high = attempts.filter((a) => a.totalMarks > 0 && a.score / a.totalMarks >= 0.85).length;
  const mocks = (st.mockInterviewAttempts || []).filter((m) => m.status === 'Completed').length;
  const practiceCorrect = Object.values(st.practiceStats || {}).reduce((n, x) => n + (Number(x?.correct) || 0), 0);
  const lines = [
    ['Classes attended on time', present, M.present],
    ['Classes attended late', late, M.late],
    ['Online tests submitted', tests, M.test],
    ['Tests scored 85% or more', high, M.testHigh],
    ['Mock interviews completed', mocks, M.mock],
    ['Syllabus completed', st.syllabusCompleted ? 1 : 0, M.syllabus],
    ['Certification cleared', isCertified(st) ? 1 : 0, M.certified]
  ].map(([label, count, each]) => ({ label, count, each, points: count * each }));
  lines.push({ label: 'Correct practice answers', count: practiceCorrect, each: M.practiceCorrect, points: Math.min(M.practiceCap, practiceCorrect * M.practiceCorrect), cap: M.practiceCap });
  const earned = lines.reduce((a, l) => a + l.points, 0);
  const spent = rewardReqs.filter((r) => r.status === 'Resolved').reduce((a, r) => a + (Number(r.details?.points) || 0), 0);
  const held = rewardReqs.filter((r) => r.status !== 'Resolved').reduce((a, r) => a + (Number(r.details?.points) || 0), 0);
  return { lines, earned, spent, held, available: Math.max(0, earned - spent - held) };
}

const PRIVACY_KEYS = ['wall', 'rank', 'dir', 'alumni', 'offers', 'dm'];
const REMINDER_KEYS = ['app', 'email', 'whatsapp'];
const DEFAULT_PRIVACY = { wall: true, rank: true, dir: true, alumni: true, offers: false, dm: true };
const DEFAULT_REMINDERS = DEFAULT_FEE_REMINDERS;

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const courseKey = (c = '') => {
  const m = String(c).toUpperCase().match(/\b(CPC|CIC|COC|CPB|CPMA|CRC|CIRCC|CCS|RHIT|CCA|AMCT|RCM)\b/);
  return m ? m[1] : String(c).trim().toUpperCase();
};
const branchOf = (st) => clean(st?.location || st?.branch || '', 80);
const privacyOf = (st) => ({ ...DEFAULT_PRIVACY, ...((st?.portalPrefs || {}).privacy || {}) });
const balanceOf = (st) => {
  if (typeof st?.pendingBalance === 'number' && st.pendingBalance > 0) return st.pendingBalance;
  return Math.max(0, Number(st?.courseFee || 0) - Number(st?.paidAmount || 0));
};
const firstName = (n = '') => String(n).trim().split(/\s+/).slice(0, 2).join(' ');
const forStudent = (post, st, isCertified) => {
  const okCourse = !post.course || courseKey(post.course) === courseKey(st?.course);
  const okBranch = !post.branch || post.branch.toLowerCase() === branchOf(st).toLowerCase();
  const okCert = !post.certifiedOnly || (isCertified ? isCertified(st) : false);
  return okCourse && okBranch && okCert;
};
const posterUrlOf = (p) => (p?.poster?.key ? signedUrlForStoredFile({ storageKey: p.poster.key, expiresIn: 6 * 3600 }) : '');
const galleryUrlsOf = (p) => {
  const keys = [];
  const seen = new Set();
  if (p?.poster?.key && !seen.has(p.poster.key)) { seen.add(p.poster.key); keys.push(p.poster.key); }
  for (const g of p?.gallery || []) {
    if (g?.key && !seen.has(g.key)) { seen.add(g.key); keys.push(g.key); }
  }
  return keys.map((k) => signedUrlForStoredFile({ storageKey: k, expiresIn: 6 * 3600 })).filter(Boolean);
};
// What every dashboard shows about an event (popup, events lists, announcement boards)
const eventView = (p, st) => {
  const images = galleryUrlsOf(p);
  return {
    id: String(p._id), kind: p.kind, category: p.category || 'event', title: p.title, date: p.date, endDate: p.endDate || '', time: p.time, venue: p.venue,
    details: p.details, company: p.company || '', salary: p.salary || '', contact: p.contact || '', eligibility: p.eligibility || '',
    certifiedOnly: Boolean(p.certifiedOnly), showPopup: p.showPopup !== false, poster: images[0] || '', images,
    course: p.course || '', branch: p.branch || '',
    going: st ? (p.rsvps || []).some((r) => r.studentId === st.studentId) : false,
    rsvpCount: (p.rsvps || []).length
  };
};

export function registerStudentExploreRoutes(router, deps) {
  const { findPortalStudent, findStudentByAnyId, perfIsCertified, perfIsPlaced, perfExamWritten, escapeRegex } = deps;
  const isStudent = (req) => req.user?.department === 'student';
  const staffOnly = (req, res) => {
    if (isStudent(req)) { res.status(403).json({ error: 'Not allowed' }); return false; }
    return true;
  };

  // Who the portal belongs to: the signed-in student, or (staff "view as") ?studentId
  const portalStudent = (req) => (isStudent(req)
    ? findPortalStudent({ studentId: req.user?.studentId, email: req.user?.email })
    : findPortalStudent({ studentId: req.query.studentId, email: req.query.email }));

  router.get('/student-portal/explore', async (req, res) => {
    try {
      const st = await portalStudent(req);
      if (!st) return res.status(404).json({ error: 'Student record not found' });
      const myKey = courseKey(st.course);
      const myBranch = branchOf(st);
      const myBatch = st.batchName || '';
      const today = istToday();
      const yearAgo = new Date(Date.now() - 365 * 864e5);

      const settings = await loadPortalSettings();
      const [rates, agg, certifiedDocs, examDocs, batchDocs, alumniDocs, stories, posts, branches, pastConv, expert] = await Promise.all([
        CourseFeeRate.find().select('code name category duration installments courseFee standardFee newFeeNoDiscount').lean(),
        TestAttempt.aggregate([
          { $match: { status: 'submitted', totalMarks: { $gt: 0 }, score: { $ne: null } } },
          { $group: { _id: '$studentId', avg: { $avg: { $divide: ['$score', '$totalMarks'] } }, n: { $sum: 1 }, last: { $max: '$submittedAt' } } }
        ]),
        Student.find({ $and: [{ certified: /certified/i }, { certified: { $not: /non[\s-]?certified/i } }] }).select('studentId name location branch course certified examDate updatedAt portalPrefs').sort({ updatedAt: -1 }).limit(300).lean(),
        Student.find({ updatedAt: { $gte: yearAgo }, $or: [{ $and: [{ certified: /certified/i }, { certified: { $not: /non[\s-]?certified/i } }] }, { examStatus: { $nin: ['', 'Not Booked', null] } }] })
          .select('location branch certified examStatus').lean(),
        (st.batchId || myBatch)
          ? Student.find({
              _id: { $ne: st._id },
              $or: [
                ...(st.batchId ? [{ batchId: st.batchId }] : []),
                ...(myBatch ? [{ batchName: new RegExp(`^${escapeRegex(myBatch)}$`, 'i') }] : [])
              ]
            }).select('studentId name location branch course batchName portalPrefs').limit(120).lean()
          : Promise.resolve([]),
        Student.find({ $or: [{ statusGroup: 'placed' }, { placementStage: 7 }, { placementStatus: /placed|joined/i }] })
          .select('studentId name location branch course placementCompany placementRole placementStatus placementStage statusGroup createdAt portalPrefs')
          .sort({ updatedAt: -1 }).limit(300).lean(),
        StudentRequest.find({ type: 'success_story', status: 'Resolved' }).sort({ respondedAt: -1 }).limit(24).select('studentId studentName course message respondedAt').lean(),
        CommunityPost.find({ active: true, $or: [{ date: '' }, { date: { $gte: today } }] }).sort({ date: 1 }).limit(100).lean(),
        Branch.find().select('name city state aliases').lean().catch(() => []),
        CommunityPost.find({ kind: 'convocation', date: { $lt: today, $ne: '' } }).sort({ date: -1 }).limit(10).lean(),
        (st.email || String(st.phone || '').replace(/\D/g, '').length >= 10)
          ? ExpertProfile.findOne({
              $or: [
                ...(st.email ? [{ email: String(st.email).toLowerCase() }] : []),
                ...(String(st.phone || '').replace(/\D/g, '').length >= 10 ? [{ phone: new RegExp(`${String(st.phone).replace(/\D/g, '').slice(-10)}$`) }] : [])
              ]
            }).select('engagements').lean().catch(() => null)
          : Promise.resolve(null)
      ]);
      // Branch → state (branch master; also matches its alternate spellings)
      const stateBy = new Map();
      branches.forEach((b) => [b.name, b.city, ...(b.aliases || [])].forEach((n) => n && b.state && stateBy.set(String(n).trim().toLowerCase(), b.state)));
      const stateOf = (br) => stateBy.get(String(br || '').trim().toLowerCase()) || '';
      const myState = stateOf(myBranch);

      // ---- Course store (live fee master) ----
      const courses = rates.map((r) => ({
        code: r.code,
        name: r.name,
        category: r.category || 'Other Training Programmes',
        duration: r.duration || '',
        installments: r.installments || '',
        fee: Number(r.courseFee || r.standardFee || r.newFeeNoDiscount || 0),
        current: courseKey(r.code) === myKey || courseKey(r.name) === myKey
      })).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

      // ---- Rankings: average % across submitted online tests, same course family ----
      const ids = agg.map((a) => a._id).filter(Boolean);
      const people = ids.length
        ? await Student.find({ studentId: { $in: ids } }).select('studentId name location branch course batchName portalPrefs').lean()
        : [];
      const byId = new Map(people.map((p) => [p.studentId, p]));
      const ranked = agg
        .map((a) => ({ a, p: byId.get(a._id) }))
        .filter(({ p }) => p && courseKey(p.course) === myKey)
        .map(({ a, p }) => ({
          me: p.studentId === st.studentId,
          hidden: privacyOf(p).rank === false,
          name: firstName(p.name),
          branch: branchOf(p),
          state: stateOf(branchOf(p)),
          batch: p.batchName || '',
          score: Math.round(a.avg * 100),
          tests: a.n,
          last: a.last ? new Date(a.last).getTime() : 0
        }))
        .sort((x, y) => y.score - x.score || y.tests - x.tests || x.last - y.last);
      const board = (list) => {
        const visible = list.filter((r) => r.me || !r.hidden).map((r, i) => ({ ...r, rank: i + 1 }));
        const mine = visible.find((r) => r.me) || null;
        return {
          total: visible.length,
          myRank: mine ? mine.rank : null,
          rows: visible.slice(0, 25).concat(mine && mine.rank > 25 ? [mine] : []).map(({ last, hidden, ...r }) => r)
        };
      };
      const rankings = {
        course: myKey,
        all: board(ranked),
        branch: board(ranked.filter((r) => r.branch && r.branch.toLowerCase() === myBranch.toLowerCase())),
        batch: board(ranked.filter((r) => myBatch && r.batch.toLowerCase() === myBatch.toLowerCase())),
        state: board(ranked.filter((r) => myState && r.state === myState)),
        stateName: myState,
        myScore: ranked.find((r) => r.me)?.score ?? null,
        myTests: ranked.find((r) => r.me)?.tests ?? 0
      };

      // ---- Success wall: verified certifications, with consent ----
      const successWall = certifiedDocs
        .filter((s) => perfIsCertified(s) && privacyOf(s).wall !== false)
        .slice(0, 18)
        .map((s) => ({ name: firstName(s.name), branch: branchOf(s), cert: courseKey(s.course) || s.course, when: s.examDate || s.updatedAt, me: s.studentId === st.studentId }));

      // ---- Branch results: certified ÷ exams written, last 12 months ----
      const br = {};
      examDocs.forEach((s) => {
        if (!perfExamWritten(s)) return;
        const b = branchOf(s) || 'Other';
        br[b] = br[b] || { branch: b, written: 0, certified: 0 };
        br[b].written += 1;
        if (perfIsCertified(s)) br[b].certified += 1;
      });
      const branchResults = Object.values(br)
        .filter((b) => b.written > 0)
        .map((b) => ({ ...b, pct: Math.round((b.certified / b.written) * 100) }))
        .sort((a, b) => b.pct - a.pct || b.written - a.written)
        .slice(0, 16);

      // ---- Community ----
      const batchmates = batchDocs
        .filter((s) => privacyOf(s).dir !== false)
        .map((s) => ({ id: s.studentId, name: firstName(s.name), branch: branchOf(s), course: courseKey(s.course) }));
      const alumni = alumniDocs
        .filter((s) => perfIsPlaced(s) && privacyOf(s).alumni !== false && s.studentId !== st.studentId)
        .slice(0, 150)
        .map((s) => ({
          id: s.studentId,
          name: firstName(s.name),
          branch: branchOf(s),
          course: courseKey(s.course),
          year: s.createdAt ? new Date(s.createdAt).getFullYear() : '',
          role: s.placementRole || '',
          company: s.placementCompany || ''
        }));
      const storyList = stories.map((r) => ({ id: String(r._id), name: firstName(r.studentName), course: courseKey(r.course), text: r.message, at: r.respondedAt, me: r.studentId === st.studentId }));

      const mine = posts.filter((p) => forStudent(p, st, perfIsCertified)).map((p) => ({
        ...eventView(p, st),
        hours: p.hours,
        pay: p.pay
      }));

      // ---- Convocation eligibility (same records HR / trainers maintain) ----
      const docs = st.documents || [];
      const verifiedDocs = docs.filter((x) => x.status === 'Verified').length;
      const balance = balanceOf(st);
      const convocation = {
        next: mine.find((p) => p.kind === 'convocation') || null,
        eligibility: [
          { key: 'syllabus', label: 'Course syllabus completed', ok: Boolean(st.syllabusCompleted || st.courseCompletionApproved), detail: st.syllabusCompleted ? 'Completed' : `${typeof st.syllabusProgressPct === 'number' ? st.syllabusProgressPct : 0}% done` },
          { key: 'trainer', label: 'Course completion approved by trainer', ok: Boolean(st.courseCompletionApproved), detail: st.courseCompletionStatus || 'Pending Approval' },
          { key: 'documents', label: 'Documents verified by HR', ok: docs.length > 0 && verifiedDocs === docs.length, detail: docs.length ? `${verifiedDocs} of ${docs.length} verified` : 'No documents uploaded' },
          { key: 'fees', label: 'Fees cleared', ok: balance === 0, detail: balance === 0 ? 'All paid' : `₹${balance.toLocaleString('en-IN')} pending` }
        ]
      };
      convocation.eligible = convocation.eligibility.every((e) => e.ok);

      // ---- Merit rewards, achievement coupons, agreements, convocation records, expert earnings ----
      const merit = await computeMerit(st, settings, perfIsCertified);
      const myReqs = await StudentRequest.find({ studentId: st.studentId, type: { $in: ['convocation_registration', 'course_enrollment'] } }).select('type status details').lean();
      const usedCoupons = new Set(myReqs.filter((r) => r.type === 'course_enrollment' && r.status === 'Resolved').map((r) => String(r.details?.coupon || '').toUpperCase()));
      const coupons = achievementCoupons(st, settings, perfIsCertified, perfIsPlaced).map((c) => ({ ...c, used: usedCoupons.has(c.code) }));
      const ag = settings.agreement;
      const accepted = (st.agreements || []).map((a) => ({ version: a.version, title: a.title, acceptedAt: a.acceptedAt }));
      const convocationRecords = pastConv.map((p) => {
        const reg = myReqs.find((r) => r.type === 'convocation_registration' && r.details?.postId === String(p._id));
        return { id: String(p._id), title: p.title, date: p.date, venue: p.venue, registered: Boolean(reg), status: reg?.status || '' };
      }).filter((r) => r.registered);
      const eng = (expert?.engagements || []).filter((x) => x.status !== 'cancelled');
      const earnings = {
        sessions: eng.filter((x) => ['done', 'paid'].includes(x.status)).length,
        hours: eng.filter((x) => ['done', 'paid'].includes(x.status)).reduce((a, x) => a + (Number(x.hours) || 0), 0),
        paid: eng.filter((x) => x.status === 'paid').reduce((a, x) => a + (Number(x.amount) || 0), 0),
        pending: eng.filter((x) => x.status === 'done').reduce((a, x) => a + (Number(x.amount) || 0), 0),
        upcoming: eng.filter((x) => x.status === 'planned').map((x) => ({ date: x.date, topic: x.topic, batch: x.batch, hours: x.hours }))
      };

      res.json({
        disabledModules: settings.disabledModules,
        starWeights: settings.starWeights,
        thresholds: settings.thresholds,
        merit,
        coupons,
        agreement: {
          current: ag.version && ag.text ? { version: ag.version, title: ag.title, text: ag.text } : null,
          accepted,
          needsAcceptance: Boolean(ag.version && ag.text) && !accepted.some((a) => a.version === ag.version)
        },
        convocationRecords,
        earnings,
        alumniMember: perfIsPlaced(st) || Boolean(st.courseCompletionApproved),
        courses,
        rankings,
        successWall,
        branchResults,
        batchmates,
        alumni,
        stories: storyList,
        events: mine.filter((p) => p.kind === 'event'),
        opportunities: mine.filter((p) => p.kind === 'opportunity'),
        convocation,
        rewards: PORTAL_REWARDS,
        prefs: {
          privacy: privacyOf(st),
          feeReminders: { ...DEFAULT_REMINDERS, ...((st.portalPrefs || {}).feeReminders || {}) },
          notebook: (st.portalPrefs || {}).notebook || '',
          codivia: (st.portalPrefs || {}).codivia || { nda: false, charts: null }
        },
        feeReminders: {
          channels: reminderChannels(),
          nextDueDate: st.nextDueDate || '',
          balance: balanceOf(st),
          sent: (st.feeReminderLog || []).slice(-10).reverse().map((r) => ({ due: r.due, stage: r.stage, balance: r.balance, at: r.at, channels: r.channels || [] }))
        },
        workspaces: {
          student: true,
          alumni: perfIsPlaced(st) || Boolean(st.courseCompletionApproved),
          certified: perfIsCertified(st)
        }
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Privacy, fee-reminder channels and the personal notebook
  router.put('/student-portal/:id/prefs', async (req, res) => {
    try {
      const st = await findStudentByAnyId(req.params.id);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      if (isStudent(req) && st.studentId !== req.user?.studentId) return res.status(403).json({ error: 'Not allowed' });
      const { privacy, feeReminders, notebook, codivia } = req.body || {};
      const prefs = { ...(st.portalPrefs || {}) };
      if (privacy && typeof privacy === 'object') {
        prefs.privacy = { ...DEFAULT_PRIVACY, ...(prefs.privacy || {}) };
        PRIVACY_KEYS.forEach((k) => { if (typeof privacy[k] === 'boolean') prefs.privacy[k] = privacy[k]; });
      }
      if (feeReminders && typeof feeReminders === 'object') {
        prefs.feeReminders = { ...DEFAULT_REMINDERS, ...(prefs.feeReminders || {}) };
        REMINDER_KEYS.forEach((k) => { if (typeof feeReminders[k] === 'boolean') prefs.feeReminders[k] = feeReminders[k]; });
      }
      if (typeof notebook === 'string') prefs.notebook = notebook.slice(0, 20000);
      if (codivia && typeof codivia === 'object') {
        const cur = prefs.codivia || { nda: false, charts: null };
        prefs.codivia = {
          nda: typeof codivia.nda === 'boolean' ? codivia.nda : Boolean(cur.nda),
          charts: Array.isArray(codivia.charts) ? codivia.charts.slice(0, 50) : cur.charts
        };
      }
      st.portalPrefs = prefs;
      st.markModified('portalPrefs');
      await st.save();
      res.json({ privacy: privacyOf(st), feeReminders: { ...DEFAULT_REMINDERS, ...(prefs.feeReminders || {}) }, notebook: prefs.notebook || '', codivia: prefs.codivia || { nda: false, charts: null } });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // RSVP toggle (events only)
  router.post('/student-portal/community/:postId/rsvp', async (req, res) => {
    try {
      const st = await portalStudent(req);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const post = await CommunityPost.findById(req.params.postId).catch(() => null);
      if (!post || !post.active || post.kind !== 'event' || !forStudent(post, st)) return res.status(404).json({ error: 'Event not found' });
      const i = (post.rsvps || []).findIndex((r) => r.studentId === st.studentId);
      if (i >= 0) post.rsvps.splice(i, 1);
      else post.rsvps.push({ studentId: st.studentId, name: st.name, branch: branchOf(st), at: new Date() });
      await post.save();
      res.json({ going: i < 0, rsvpCount: post.rsvps.length });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // ---- Signed agreements ----
  router.post('/student-portal/agreements/accept', async (req, res) => {
    try {
      const st = await portalStudent(req);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const ag = (await loadPortalSettings(true)).agreement;
      if (!ag.version || !ag.text || String(req.body?.version) !== ag.version) return res.status(400).json({ error: 'This agreement version is no longer current. Reload and try again.' });
      if (!(st.agreements || []).some((a) => a.version === ag.version)) {
        st.agreements = [...(st.agreements || []), {
          version: ag.version, title: ag.title, text: ag.text, acceptedAt: new Date(),
          ip: String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().slice(0, 60)
        }];
        await st.save();
      }
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  router.get('/student-portal/agreements/:version', async (req, res) => {
    try {
      const st = await portalStudent(req);
      const a = (st?.agreements || []).find((x) => x.version === req.params.version);
      if (!a) return res.status(404).json({ error: 'Agreement not found' });
      res.json({ version: a.version, title: a.title, text: a.text, acceptedAt: a.acceptedAt, name: st.name, studentId: st.studentId });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // ---- Chapter-wise practice from the question bank ----
  let topicCache = { at: 0, list: [] };
  const practiceKey = (subject, topic) => `${subject || 'General'}::${topic || 'General'}`.replace(/[.$]/g, '_').slice(0, 150);
  const dailyChecks = new Map(); // studentId → { day, n }
  const practiceOff = async (res) => { if (await moduleOff('practice')) { res.status(403).json({ error: 'Practice is switched off by the academy.' }); return true; } return false; };

  router.get('/student-portal/practice/topics', async (req, res) => {
    try {
      if (await practiceOff(res)) return;
      const st = await portalStudent(req);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      if (Date.now() - topicCache.at > 10 * 60000) {
        const rows = await BankQuestion.aggregate([
          { $match: { qType: /mcq/i, 'options.1': { $exists: true } } },
          { $group: { _id: { subject: '$subject', topic: '$topic' }, count: { $sum: 1 } } },
          { $sort: { '_id.subject': 1, '_id.topic': 1 } }
        ]);
        topicCache = { at: Date.now(), list: rows.map((r) => ({ subject: r._id.subject || 'General', topic: r._id.topic || 'General', count: r.count })) };
      }
      const stats = st.practiceStats || {};
      res.json(topicCache.list.map((t) => {
        const s = stats[practiceKey(t.subject, t.topic)] || {};
        return { ...t, done: s.done || 0, correct: s.correct || 0 };
      }));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/practice/questions', async (req, res) => {
    try {
      if (await practiceOff(res)) return;
      const n = Math.min(20, Math.max(5, Number(req.query.n) || 10));
      const match = { qType: /mcq/i, 'options.1': { $exists: true } };
      const subject = clean(req.query.subject, 120);
      const topic = clean(req.query.topic, 120);
      if (subject) match.subject = subject === 'General' ? { $in: ['', 'General', null] } : subject;
      if (topic) match.topic = topic === 'General' ? { $in: ['', 'General', null] } : topic;
      const qs = await BankQuestion.aggregate([{ $match: match }, { $sample: { size: n } }, { $project: { q: 1, options: 1, passage: 1, instruction: 1, subject: 1, topic: 1, chapter: 1, difficulty: 1 } }]);
      res.json(qs.map((q) => ({ id: String(q._id), q: q.q, options: q.options, passage: q.passage || '', instruction: q.instruction || '', subject: q.subject || 'General', topic: q.topic || 'General', chapter: q.chapter || '', difficulty: q.difficulty || '' })));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/student-portal/practice/check', async (req, res) => {
    try {
      if (await practiceOff(res)) return;
      const st = await portalStudent(req);
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const day = istToday();
      const c = dailyChecks.get(st.studentId);
      const count = c && c.day === day ? c.n : 0;
      if (count >= 400) return res.status(429).json({ error: 'Daily practice limit reached (400 questions). Come back tomorrow!' });
      dailyChecks.set(st.studentId, { day, n: count + 1 });
      const q = await BankQuestion.findById(req.body?.id).select('answer rationale subject topic options').lean().catch(() => null);
      if (!q) return res.status(404).json({ error: 'Question not found' });
      const rawChoice = req.body?.choice;
      const choice = rawChoice === null || rawChoice === undefined || rawChoice === '' ? NaN : Number(rawChoice);
      if (!Number.isInteger(choice) || choice < 0) return res.status(400).json({ error: 'Select an option' });
      const correct = choice === q.answer;
      const k = practiceKey(q.subject, q.topic);
      await Student.updateOne({ _id: st._id }, { $inc: { [`practiceStats.${k}.done`]: 1, [`practiceStats.${k}.correct`]: correct ? 1 : 0 } });
      res.json({ correct, answer: q.answer, rationale: q.rationale || '' });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // ---- Admin → Student Portal: module switches, agreement, merit & coupons, activity ----
  router.get('/admin/student-portal', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try { res.json({ settings: await loadPortalSettings(true), modules: PORTAL_MODULES }); } catch (e) { res.status(500).json({ error: e.message }); }
  });
  router.put('/admin/student-portal', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try {
      const cur = await loadPortalSettings(true);
      const b = req.body || {};
      const numObj = (src, base) => Object.fromEntries(Object.keys(base).map((k) => [k, Math.max(0, Math.round(Number(src?.[k] ?? base[k]) || 0))]));
      const next = {
        disabledModules: Array.isArray(b.disabledModules) ? [...new Set(b.disabledModules.filter((m) => PORTAL_MODULES[m]))] : cur.disabledModules,
        agreement: b.agreement ? {
          version: clean(b.agreement.version, 20),
          title: clean(b.agreement.title, 120) || 'Student agreement',
          text: String(b.agreement.text || '').slice(0, 30000)
        } : cur.agreement,
        merit: b.merit ? numObj(b.merit, DEFAULT_PORTAL_SETTINGS.merit) : cur.merit,
        coupons: b.coupons ? numObj(b.coupons, DEFAULT_PORTAL_SETTINGS.coupons) : cur.coupons,
        starWeights: b.starWeights ? numObj(b.starWeights, DEFAULT_PORTAL_SETTINGS.starWeights) : cur.starWeights,
        thresholds: b.thresholds ? numObj(b.thresholds, DEFAULT_PORTAL_SETTINGS.thresholds) : cur.thresholds
      };
      await AppSetting.findOneAndUpdate({ key: PORTAL_SETTINGS_KEY }, { $set: { value: next, updatedBy: clean(req.user?.name || '', 80) } }, { upsert: true });
      res.json({ settings: await loadPortalSettings(true), modules: PORTAL_MODULES });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  router.get('/admin/student-portal/activity', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try {
      const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
      const since = new Date(Date.now() - days * 864e5);
      const [byType, dms, reports, reminders, rsvps, practice] = await Promise.all([
        StudentRequest.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } }]),
        StudentDirectMessage.countDocuments({ createdAt: { $gte: since } }),
        StudentDirectMessage.countDocuments({ reportedAt: { $gte: since } }),
        Student.aggregate([{ $match: { 'feeReminderLog.at': { $gte: since } } }, { $unwind: '$feeReminderLog' }, { $match: { 'feeReminderLog.at': { $gte: since } } }, { $count: 'n' }]),
        CommunityPost.aggregate([{ $match: { kind: 'event' } }, { $unwind: '$rsvps' }, { $match: { 'rsvps.at': { $gte: since } } }, { $count: 'n' }]),
        Student.countDocuments({ practiceStats: { $exists: true, $ne: {} } })
      ]);
      const requests = {};
      byType.forEach((r) => {
        const t = r._id.type;
        requests[t] = requests[t] || { type: t, total: 0, open: 0, resolved: 0, declined: 0 };
        requests[t].total += r.n;
        if (['Open', 'Scheduled'].includes(r._id.status)) requests[t].open += r.n;
        if (r._id.status === 'Resolved') requests[t].resolved += r.n;
        if (r._id.status === 'Declined') requests[t].declined += r.n;
      });
      res.json({
        days,
        requests: Object.values(requests).sort((a, b) => b.total - a.total),
        messages: dms, reportedMessages: reports,
        feeReminders: reminders[0]?.n || 0, rsvps: rsvps[0]?.n || 0, studentsPractising: practice
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // ---- Staff: publish and manage Explore content ----
  const cleanPost = (b = {}) => ({
    kind: ['event', 'convocation', 'opportunity'].includes(b.kind) ? b.kind : 'event',
    title: clean(b.title, 160),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : '',
    endDate: /^\d{4}-\d{2}-\d{2}$/.test(String(b.endDate || '')) ? b.endDate : '',
    time: clean(b.time, 40),
    venue: clean(b.venue, 160),
    details: clean(b.details, 2000),
    course: clean(b.course, 80),
    branch: clean(b.branch, 80),
    hours: clean(b.hours, 80),
    pay: clean(b.pay, 80),
    active: b.active !== false,
    category: ['event', 'placement_drive', 'placement_post', 'webinar', 'workshop', 'cpc_cleared', 'office_highlight'].includes(b.category) ? b.category : 'event',
    company: clean(b.company, 120),
    salary: clean(b.salary, 60),
    contact: clean(b.contact, 40),
    eligibility: clean(b.eligibility, 160),
    certifiedOnly: Boolean(b.certifiedOnly),
    showPopup: b.showPopup !== false,
    showToStaff: b.showToStaff !== false
  });
  router.get('/community-posts', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try {
      const filter = req.query.kind ? { kind: String(req.query.kind) } : {};
      res.json(await CommunityPost.find(filter).sort({ active: -1, date: -1, createdAt: -1 }).limit(200).lean());
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  router.post('/community-posts', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try {
      const data = cleanPost(req.body);
      if (!data.title) return res.status(400).json({ error: 'A title is required' });
      const needsDate = data.kind === 'convocation' || (data.kind === 'event' && !['cpc_cleared', 'placement_post', 'office_highlight'].includes(data.category));
      if (needsDate && !data.date) return res.status(400).json({ error: 'A date is required for events and convocations' });
      res.status(201).json(await CommunityPost.create({ ...data, createdBy: clean(req.user?.name || req.user?.userName || '', 80) }));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  router.put('/community-posts/:id', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try {
      const post = await CommunityPost.findById(req.params.id).catch(() => null);
      if (!post) return res.status(404).json({ error: 'Not found' });
      const data = cleanPost({ ...post.toObject(), ...req.body });
      if (!data.title) return res.status(400).json({ error: 'A title is required' });
      Object.assign(post, data);
      await post.save();
      res.json(post);
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  // Poster & gallery images for an event / highlight (JPG / PNG / WebP, sent as data URL(s), max 5 MB each, up to 8 images)
  router.post('/community-posts/:id/poster', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try {
      const post = await CommunityPost.findById(req.params.id).catch(() => null);
      if (!post) return res.status(404).json({ error: 'Not found' });
      if (!isS3Configured()) return res.status(503).json({ error: 'File storage is not set up on the server.' });
      const rawList = Array.isArray(req.body?.dataUrls)
        ? req.body.dataUrls.slice(0, 8)
        : (req.body?.dataUrl ? [req.body.dataUrl] : []);
      if (!rawList.length) return res.status(400).json({ error: 'Upload a JPG, PNG or WebP image.' });
      const uploaded = [];
      for (const raw of rawList) {
        const m = /^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(raw || ''));
        if (!m) return res.status(400).json({ error: 'Upload a JPG, PNG or WebP image.' });
        const buf = Buffer.from(m[3], 'base64');
        if (!buf.length || buf.length > 5 * 1024 * 1024) return res.status(413).json({ error: 'Each image must be under 5 MB.' });
        const ok = (buf[0] === 0xff && buf[1] === 0xd8) || buf.slice(1, 4).toString('ascii') === 'PNG' || (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP');
        if (!ok) return res.status(400).json({ error: 'That file is not a valid image.' });
        const key = `event-posters/${post._id}/${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${m[2] === 'jpeg' ? 'jpg' : m[2]}`;
        await putObjectBuffer(key, buf, m[1]);
        uploaded.push({ key, mime: m[1] });
      }
      post.poster = uploaded[0];
      post.gallery = uploaded;
      await post.save();
      const images = galleryUrlsOf(post);
      res.json({ ok: true, poster: images[0] || '', images });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // Upcoming events + CPC cleared + office highlights for whoever is signed in.
  // Students: posts for their course / branch (certified-only events only if certified).
  // Staff: every active post marked "show to staff".
  router.get('/events/feed', async (req, res) => {
    try {
      const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
      const posts = await CommunityPost.find({
        kind: 'event',
        active: true,
        $or: [
          { date: { $gte: today } },
          { endDate: { $gte: today } },
          { category: { $in: ['cpc_cleared', 'placement_post', 'office_highlight'] } },
          { date: '' }
        ]
      }).sort({ createdAt: -1, date: 1 }).limit(40).lean();
      if (isStudent(req)) {
        const st = await findPortalStudent({ studentId: req.user?.studentId, email: req.user?.email });
        if (!st) return res.json({ events: [] });
        return res.json({ events: posts.filter((p) => forStudent(p, st, perfIsCertified)).map((p) => eventView(p, st)) });
      }
      if (!req.user) return res.status(401).json({ error: 'Please sign in' });
      res.json({ events: posts.filter((p) => p.showToStaff !== false).map((p) => eventView(p, null)) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.delete('/community-posts/:id', async (req, res) => {
    if (!staffOnly(req, res)) return;
    try {
      await CommunityPost.findByIdAndDelete(req.params.id).catch(() => null);
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
}
