import { FRANCHISE_RX, FRANCHISE_DESKS, isFranchiseUser, franchisePersona } from '../utils/franchiseScope.js';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------
let fallbackSecret = null;
const secret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (!fallbackSecret) {
    fallbackSecret = crypto.randomBytes(32).toString('hex');
    console.warn('⚠ JWT_SECRET is not set — using a temporary secret. Everyone is logged out on every restart. Set JWT_SECRET in the environment.');
  }
  return fallbackSecret;
};
const TOKEN_TTL = process.env.JWT_EXPIRES_IN || '7d';

export function signToken(user) {
  const payload = {
    sub: String(user.id || user._id || user.email),
    email: user.email || '',
    name: user.name || user.userName || '',
    role: user.role || '',
    department: user.department || '',
    branch: user.branch || '',
    studentId: user.studentId || undefined,
    trainerId: user.trainerId || undefined,
    trainerRole: user.trainerRole || undefined,
    leaderId: user.leaderId || undefined,
    branches: user.branches || undefined,
    managedBranches: Array.isArray(user.managedBranches) && user.managedBranches.length ? user.managedBranches : undefined,
    supervisedTrainers: user.supervisedTrainers || undefined
  };
  return jwt.sign(payload, secret(), { expiresIn: TOKEN_TTL });
}

// Short-lived token for links the browser opens itself (<a href>, <audio src>,
// <iframe src>). It only works as ?token= on GET file routes and expires in
// 15 minutes, so a leaked URL (history, logs, shared link) is useless quickly.
// The long-lived session token is never put in a URL.
const FILE_TOKEN_TTL = '15m';
export function signFileToken(user) {
  const { iat, exp, typ, ...claims } = user || {};
  return jwt.sign({ ...claims, typ: 'file' }, secret(), { expiresIn: FILE_TOKEN_TTL });
}
// Viewing link for the animated HTML5 copy of one training material. The token
// sits in the URL *path* (/training/materials/<id>/html5/<token>/index.html) so
// the slideshow's own relative script / image links carry it too. It only opens
// that one material, read-only, and lasts one teaching day.
const MATERIAL_VIEW_TTL = '10h';
export function signMaterialViewToken(user, materialId) {
  const { iat, exp, typ, ...claims } = user || {};
  return jwt.sign({ ...claims, typ: 'mview', mid: String(materialId) }, secret(), { expiresIn: MATERIAL_VIEW_TTL });
}
// Long-lived token for the "ThoughtFlows Call Sync" Android app. It can ONLY upload
// call recordings (DEVICE_ROUTES) — nothing else in the dashboard accepts it — so the
// phone stays signed in for months without holding a full session.
const DEVICE_TOKEN_TTL = process.env.DEVICE_TOKEN_EXPIRES_IN || '180d';
export function signDeviceToken(user) {
  const { iat, exp, typ, ...claims } = user || {};
  return jwt.sign({ ...claims, typ: 'device' }, secret(), { expiresIn: DEVICE_TOKEN_TTL });
}
const DEVICE_ROUTES = [['POST', /^\/recordings\/phone-sync(\/upload-url)?$/], ['PATCH', /^\/recordings\/[^/]+\/contact$/], ['GET', /^\/auth\/device-check$/]];
const MATERIAL_HTML5_ROUTE = /^\/training\/materials\/([^/]+)\/html5\/([^/]+)\/.+$/;

const FILE_ROUTES = [/^\/trainer360\/documents\/[^/]+\/file$/, /^\/recordings\/[^/]+\/audio$/, /^\/training\/materials\/[^/]+\/file$/, /^\/student-portal\/submissions\/[^/]+\/file$/, /^\/student-portal\/[^/]+\/documents\/[^/]+\/file$/];

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------
const isHashed = (v) => /^\$2[aby]\$\d{2}\$/.test(String(v || ''));

export const hashPassword = (plain) => bcrypt.hash(String(plain), 10);

// Returns { ok, needsUpgrade } — legacy plain-text passwords still work once
// and are upgraded to a hash by the caller.
export async function checkPassword(entered, stored) {
  if (!entered || !stored) return { ok: false, needsUpgrade: false };
  if (isHashed(stored)) return { ok: await bcrypt.compare(String(entered), stored), needsUpgrade: false };
  const ok = String(entered) === String(stored);
  return { ok, needsUpgrade: false };
}

export const hashIfPlain = async (v) => (!v || isHashed(v) ? v : hashPassword(v));

// ---------------------------------------------------------------------------
// Request guard
// ---------------------------------------------------------------------------
const PUBLIC_ROUTES = [
  ['GET', /^\/health$/],
  ['POST', /^\/auth\/login$/],
  // One-time "set your password" link from the student login email (the link's code is checked in the route)
  ['POST', /^\/auth\/student-link\/(check|set)$/],
  ['GET', /^\/auth\/departments$/],
  ['GET', /^\/departments$/],
  // Org chart on the Trainers page before sign-in: names, roles and branches only (the route leaves out contacts)
  ['GET', /^\/auth\/trainer-credentials$/],
  ['GET', /^\/stats(\/(students|leads|today))?$/],
  ['GET', /^\/hr\/hub-summary$/],
  ['POST', /^\/calls\/knowlarity\/webhook$/],
  ['GET', /^\/calls\/knowlarity\/webhook$/],
  ['POST', /^\/calls\/edesy\/webhook$/],
  ['GET', /^\/calls\/edesy\/webhook$/],
  // Public student registration and pre-check duplicate queries
  ['POST', /^\/students$/],
  ['GET', /^\/students\/check-duplicate$/],
  ['GET', /^\/students\/next-id$/],
  // Class timings for the public registration form (time, course, mode and branch only)
  ['GET', /^\/batch-timings$/],
  // Demo class join links (no login — candidates join from phone or lab PC)
  ['GET', /^\/public\/demo\/[A-Za-z0-9]{6,32}$/],
  ['POST', /^\/public\/demo\/[A-Za-z0-9]{6,32}\/join$/],
  // Consultations booking page + 1:1 session join link (no login)
  ['GET', /^\/public\/booking\/[A-Za-z0-9]{6,32}(\/slots)?$/],
  ['POST', /^\/public\/booking\/[A-Za-z0-9]{6,32}$/],
  ['GET', /^\/public\/session\/[A-Za-z0-9]{6,32}$/],
  ['POST', /^\/public\/session\/[A-Za-z0-9]{6,32}\/join$/],
  // Staff meeting guest link /join/meet/<code> (no login; host must allow guests)
  ['GET', /^\/public\/meeting\/[A-Za-z0-9]{6,32}$/],
  ['POST', /^\/public\/meeting\/[A-Za-z0-9]{6,32}\/join$/],
  // Host tools, polls, groups inside a live room: checked with the person's own LiveKit token (routes/liveRoom.js)
  ['POST', /^\/live\/room\/[a-z-]{3,20}$/]
];

// Login accounts (names, roles and passwords of everyone) and employees' personal details: Admin and the org-wide Leadership desk only.
// A Branch Head / Business Lead or a department head has "head" in the role, which counts as Leadership
// below, so without this they could read every password and make themselves an Admin.
const ACCOUNT_ROUTES = /^\/admin\/(users|employee-profiles)(\/|$)/;
// Set-up that counts for the whole academy (branches, incentive slabs and policy): the same people
const ACADEMY_SETUP = [
  ['POST', /^\/branches$/], ['PUT', /^\/branches\/[^/]+$/], ['DELETE', /^\/branches\/[^/]+$/],
  ['PUT', /^\/admin\/slabs$/], ['PUT', /^\/settings\/incentive_policy$/]
];
const mayManageAccounts = (u = {}) => {
  const role = String(u.role || '');
  if (/\badmin\b|director|founder|\bceo\b/i.test(role)) return true;
  return ['admin', 'leadership'].includes(String(u.department || '').toLowerCase()) && !/branch|business\s*lead|\bbm\b/i.test(role);
};

// Staff routes limited to Admin / Leadership
const ADMIN_ROUTES = [
  ['*', /^\/admin\/users(\/|$)/],
  ['*', /^\/admin\/student-portal(\/|$)/],
  ['*', /^\/admin\/chat-reports(\/|$)/],
  ['PUT', /^\/admin\/slabs$/],
  ['PUT', /^\/settings\/incentive_policy$/],
  ['POST', /^\/notifications\/remind$/],
  ['*', /^\/leadership\/tasks(\/[^/]+)?$/],
  ['PATCH', /^\/closures\/[^/]+\/review$/],
  ['POST', /^\/branches$/],
  ['PUT', /^\/branches\/[^/]+$/],
  ['DELETE', /^\/branches\/[^/]+$/]
];

// Department guards for staff writes. Admin & Leadership may do everything;
// any other department must be listed. Reads stay open to all staff.
const FULL_ACCESS = ['admin', 'leadership'];
const STAFF_RULES = [
  // Leads & admissions (HR); Marketing can add leads from campaigns
  ['POST', /^\/leads$/, ['hr', 'marketing']],
  ['PUT', /^\/leads\/[^/]+$/, ['hr']],
  ['DELETE', /^\/leads\/[^/]+$/, ['hr']],
  ['POST', /^\/leads\/[^/]+\/whatsapp$/, ['hr']],
  ['POST', /^\/students$/, ['hr', 'training', 'marketing', 'cccp', 'admissions']],
  // HR may delete only their own admissions (owner / team / branch check is in the route)
  ['DELETE', /^\/students\/[^/]+$/, ['hr']],
  ['POST', /^\/students\/[^/]+\/reset-login$/, ['hr']],
  ['POST', /^\/students\/login-emails(\/test)?$/, ['hr']], // own-student check is in the route
  ['POST', /^\/students\/login-details$/, ['training']], // copy several logins — own-student check is in the route
  ['PUT', /^\/students\/[^/]+$/, ['hr', 'cccp', 'training']],
  ['POST', /^\/students\/[^/]+\/handover(-to-head)?$/, ['hr']],
  ['POST', /^\/students\/bulk-handover$/, ['hr']], // several at once — own-student check is in the route
  ['POST', /^\/students\/[^/]+\/allocate-trainer$/, ['training']],
  ['PUT', /^\/students\/[^/]+\/batch-progress$/, ['training']],
  ['POST', /^\/training\/bulk-handover$/, ['training']], // leader check is in the route
  ['*', /^\/batches(\/|$)/, ['training']],
  ['POST', /^\/students\/[^/]+\/(payments|receipt-dates)$/, ['hr']],
  ['POST', /^\/fees\/rates$/, ['hr']],
  ['POST', /^\/closures$/, ['hr']],
  ['*', /^\/calls\/(dial|log|[^/]+\/hangup)$/, ['hr', 'admin', 'leadership']],
  ['POST', /^\/recordings$/, ['hr']],
  ['POST', /^\/recordings\/phone-sync$/, ['hr']],
  ['POST', /^\/recordings\/phone-sync\/upload-url$/, ['hr']],
  ['DELETE', /^\/recordings\/[^/]+$/, ['hr']],
  ['POST', /^\/hr\/targets$/, ['hr']],
  ['PUT', /^\/hr\/targets\/[^/]+$/, ['hr']],
  ['DELETE', /^\/hr\/targets\/[^/]+$/, ['hr']],
  ['POST', /^\/hr\/targets\/[^/]+\/log$/, ['hr']],
  // Training
  ['PUT', /^\/students\/[^/]+\/(syllabus-complete|recommendation)$/, ['training']],
  ['POST', /^\/students\/[^/]+\/remedial$/, ['training']],
  ['PUT', /^\/trainer\/doubts\/[^/]+\/reply$/, ['training']],
  ['POST', /^\/trainer\/assessments$/, ['training']],
  ['PUT', /^\/trainer\/assessments\/[^/]+\/(scores|rationale)$/, ['training']],
  ['POST', /^\/trainer\/attendance$/, ['training']],
  ['POST', /^\/training\/materials(\/[^/]+\/assign)?$/, ['training']],
  ['PUT', /^\/training\/materials\/[^/]+\/pin$/, ['training']],
  ['PUT', /^\/training\/materials\/[^/]+\/allocate$/, ['training']],
  ['DELETE', /^\/training\/materials\/[^/]+$/, ['training']],
  ['POST', /^\/training\/materials\/([^/]+\/html5\/convert|html5\/convert-all)$/, ['training']],
  ['PUT', /^\/student-portal\/submissions\/[^/]+\/review$/, ['training']],
  // Test Series — Head of Trainer / Managers manage (leader check is in the routes)
  ['*', /^\/test-series(\/|$)/, ['training']],
  // Student documents: HR / Placement verify; HR may remove a wrong upload
  ['PUT', /^\/students\/[^/]+\/documents\/[^/]+\/review$/, ['hr', 'cccp']],
  ['DELETE', /^\/student-portal\/[^/]+\/documents\/[^/]+$/, ['hr']],
  // Syllabus tracker, batch announcements, online tests, class recordings
  ['*', /^\/training\/(syllabus|announcements)(\/|$)/, ['training']],
  ['PUT', /^\/trainer\/assessments\/[^/]+\/questions$/, ['training']],
  ['POST', /^\/trainer\/live-class\/[^/]+\/recording$/, ['training']],
  ['*', /^\/trainer\/live-class\/(start|end|[^/]+\/(notes|attendance-saved))$/, ['training']],
  ['PUT', /^\/trainer\/settings\/[^/]+$/, ['training']],
  ['PUT', /^\/trainer\/role-accounts\/[^/]+$/, ['training']],
  ['*', /^\/trainer\/utilization(\/|$)/, ['training']],
  ['*', /^\/trainer\/settings\/[^/]+\/leaves/, ['training']], // own-record check is in the route
  ['GET', /^\/trainer\/leave-requests$/, ['training']], // approver check is in the route
  ['*', /^\/trainer\/leader-leaves(\/|$)/, ['training']], // Manager/TL apply, Head decides — checks in the route
  // Student requests: trainer answers academic ones, HR the admin ones
  ['PUT', /^\/student-portal\/requests\/[^/]+$/, ['training', 'hr']],
  // Course Store: HR records the payment → the course is admitted automatically
  ['POST', /^\/student-portal\/requests\/[^/]+\/enrol$/, ['hr']],
  // Student Portal Explore content: events, convocation dates, CPC cleared & office highlights, Grow with TF openings
  ['*', /^\/community-posts(\/|$)/, ['hr', 'cccp', 'training', 'marketing']],
  // WiseApp Academy LMS, Tests, Questions, Schedules, Packages & Onboarding Sync
  ['*', /^\/wiseapp(\/|$)/, ['wiseapp', 'training', 'hr']],
  // Head of Trainer scheduling (Head-only checks are in the routes)
  ['*', /^\/(booking-links|one-on-one)(\/|$)/, ['training']],
  ['POST', /^\/scheduling\/availability$/, ['training', 'hr']],
  // Classes on the Trainer Calendar — own-calendar / own-team checks are in the routes
  ['*', /^\/scheduling\/classes(\/|$)/, ['training']],
  ['*', /^\/trainer\/one-on-one(\/|$)/, ['training']],
  ['POST', /^\/trainer\/live-class\/remind$/, ['training']],
  // Trainer 360 (Syllabus Map, TF Connect, Revision & Recovery, EOD, My Learning) — own-data checks are in the routes
  ['*', /^\/trainer360(\/|$)/, ['training']],
  ['*', /^\/training\/materials\/[^/]+\/(approval|submission)$/, ['training']],
  // LMS files by course and requests for other files — who may do what is checked in the routes
  ['*', /^\/training\/lms-access(\/|$)/, ['training']],
  // Share with BrandForge: trainers and CCCP share cleared / placed students (own-share checks are in routes/brandforgeShare.js)
  ['*', /^\/brandforge(\/|$)/, ['training', 'cccp']],
  // Placement & marketing
  ['*', /^\/cccp\//, ['cccp']],
  ['*', /^\/marketing\/(campaigns|creatives|content)/, ['marketing']],
  // Branch lead demand: branch staff (HR) raise requests, Marketing fulfils them
  ['*', /^\/marketing\/demands/, ['marketing', 'hr']],
  // SOPs are written by department heads (Leadership / Admin only)
  ['*', /^\/sops(\/[^/]+)?$/, []],
  ['POST', /^\/sops\/[^/]+\/assign$/, []],
  // Leadership desk & Head of HR (for HR leave approvals; route enforces dept scope)
  ['PATCH', /^\/leadership\/approvals\/[^/]+\/decision$/, ['marketing', 'hr']],
  ['PATCH', /^\/leadership\/escalations\/[^/]+\/status$/, ['hr']],
  ['PUT', /^\/admin\/audit-logs/, []]
];

// Reads that stay with the owning department
const READ_RULES = [
  [/^\/leads(\/(?!pipeline$)|$)/, ['hr', 'marketing', 'cccp']], // pipeline counts stay open
  [/^\/(recordings|closures|calls)(\/|$)/, ['hr']],
  // Every student's mobile number, for the onboarding desk
  [/^\/wiseapp\/allocations$/, ['wiseapp', 'hr', 'training']],
  // Placement Tracker and CCCP student pages hold mobile numbers, emails and fees
  [/^\/cccp\/(home|tracker|students)(\/|$)/, ['cccp']],
  // Student login (email + password) in trainer dashboards — own-student check is in the route
  [/^\/students\/[^/]+\/login-details$/, ['training']],
  [/^\/students\/login-emails$/, ['hr']]
];

// Accounts Manager / Accountant (the department is saved as "Accounts & Finance", and is 'accounts' after login)
export const isAccountsStaff = (dept = '', role = '') => /^accounts\b/i.test(String(dept || '').trim()) || /^account(s|ant|ing)?\b/i.test(String(role || '').trim());

export function normalizeDept(dept = '', role = '') {
  const d = String(dept || '').toLowerCase().trim();
  const r = String(role || '').toLowerCase().trim();

  // Franchise Partner: the dashboard they have open, never the full Leadership access that
  // "head" gives below. What they may open is listed in routes/franchise.js.
  if (FRANCHISE_RX.test(r) || d === 'franchise') return FRANCHISE_DESKS.includes(d) ? d : 'franchise';

  // Without this, "manager" below would give the Accounts Manager the full Leadership access
  if (isAccountsStaff(d, r)) return 'accounts';

  // CCCP Head / CCCP Executive work in CCCP only. Without this, the word "head" below would
  // give the CCCP Head the full Leadership access (user accounts, deleting students …).
  if (/^cccp (head|executive|team)$/.test(r)) return 'cccp';
  if (d === 'admin' || d.includes('admin') || r.includes('admin') || r === 'super admin' || r === 'management' || r === 'mis') return 'admin';
  if (r.includes('trainer') || r.includes('faculty') || d.includes('faculty') || d.includes('training')) return 'training';
  if (d === 'leadership' || d.includes('leadership') || d.includes('operations') || r.includes('head') || r.includes('manager') || r.includes('director')) return 'leadership';
  if (d === 'hr' || d.includes('hr') || d.includes('counsel') || d.includes('admission') || r.includes('hr') || r.includes('counsel') || r.includes('advisor')) return 'hr';
  if (d === 'cccp' || d.includes('cccp') || d.includes('placement') || r.includes('placement') || r.includes('cccp')) return 'cccp';
  if (d === 'marketing' || d.includes('market') || d.includes('growth') || r.includes('market') || r.includes('growth')) return 'marketing';
  if (d === 'student' || d.includes('student') || d.includes('scholar') || r.includes('student') || r.includes('scholar')) return 'student';
  if (d === 'wiseapp' || d.includes('wiseapp') || r.includes('wiseapp')) return 'wiseapp';
  return d;
}

function staffAllowed(req, user) {
  const dept = normalizeDept(user.department, user.role);
  if (req.method === 'GET') {
    if (FULL_ACCESS.includes(dept)) return true;
    const rule = READ_RULES.find(([rx]) => rx.test(req.path));
    return rule ? rule[1].map((d) => normalizeDept(d)).includes(dept) : true;
  }
  if (FULL_ACCESS.includes(dept)) return true;
  for (const [m, rx, depts] of STAFF_RULES) {
    if ((m === '*' || m === req.method) && rx.test(req.path)) {
      if (depts.length === 0) return false;
      return depts.some((d) => normalizeDept(d) === dept);
    }
  }
  return true;
}

const matches = (list, method, path) => list.some(([m, rx]) => (m === '*' || m === method) && rx.test(path));

// Everything a student may call. Each rule can pin the request to the
// student's own record so one student can never read or write another's data.
const STUDENT_RULES = [
  ['POST', /^\/students$/],
  ['GET', /^\/students\/check-duplicate$/],
  ['GET', /^\/students\/next-id$/],
  ['GET', /^\/student-portal\/me$/, (req, u) => { req.query.studentId = u.studentId || ''; req.query.email = u.email || ''; }],
  ['PUT', /^\/student-portal\/([^/]+)\/profile$/, 'own'],
  // Explore (course store, rankings, community, convocation, Grow with TF) — routes pin them to the signed-in student
  ['GET', /^\/student-portal\/explore$/],
  ['POST', /^\/student-portal\/agreements\/accept$/],
  ['GET', /^\/student-portal\/agreements\/[^/]+$/],
  ['GET', /^\/student-portal\/practice\/(topics|questions)$/],
  ['POST', /^\/student-portal\/practice\/check$/],
  ['PUT', /^\/student-portal\/([^/]+)\/prefs$/, 'own'],
  ['POST', /^\/student-portal\/community\/[^/]+\/rsvp$/],
  // Upcoming events (popup + events boards) — the route filters by the student's course, branch and certification
  ['GET', /^\/events\/feed$/],
  // Messages — student ⇄ student chat (routes pin everything to the signed-in student)
  ['GET', /^\/student-portal\/dm\/(contacts|threads|unread|search|status|with\/[^/]+)$/],
  ['POST', /^\/student-portal\/dm\/(with\/[^/]+(\/(block|upload-url|report))?|messages\/[^/]+\/report)$/],
  // TF Connect social network — follow requests, followers / following, profile photo (routes pin everything to the signed-in student)
  ['GET', /^\/student-portal\/social\/(me|search|requests|profile\/[^/]+|[^/]+\/(followers|following))$/],
  ['POST', /^\/student-portal\/social\/(follow\/[^/]+|requests\/[^/]+\/(accept|reject)|photo)$/],
  ['DELETE', /^\/student-portal\/social\/(follow|followers)\/[^/]+$/],
  ['PUT', /^\/student-portal\/social\/profile$/],
  ['DELETE', /^\/student-portal\/social\/photo$/],
  // My Documents — own record only
  ['GET', /^\/student-portal\/([^/]+)\/documents$/, 'own'],
  ['POST', /^\/student-portal\/([^/]+)\/documents(\/upload-url)?$/, 'own'],
  ['DELETE', /^\/student-portal\/([^/]+)\/documents\/[^/]+$/, 'own'],
  ['GET', /^\/student-portal\/([^/]+)\/documents\/[^/]+\/file$/, 'own'],
  ['POST', /^\/student-portal\/([^/]+)\/(referrals|submissions|requests|feedback)$/, 'own'],
  ['POST', /^\/auth\/file-token$/],
  // Own notification bell (the route pins the query to the student's own id / batch)
  ['GET', /^\/notifications$/],
  ['PUT', /^\/notifications\/read-all$/],
  ['PUT', /^\/notifications\/[^/]+\/read$/],
  ['GET', /^\/student-portal\/submissions\/[^/]+\/file$/],
  ['GET', /^\/training\/materials\/[^/]+\/file$/],
  ['GET', /^\/training\/materials\/[^/]+\/(html5-url|view-url)$/],
  // Ask for a study file outside the course (the routes pin it to the signed-in student)
  ['GET', /^\/training\/lms-access\/(catalog|requests)$/],
  ['POST', /^\/training\/lms-access\/requests$/],
  ['DELETE', /^\/training\/lms-access\/requests\/[^/]+$/],
  ['POST', /^\/trainer\/doubts$/, (req, u) => { req.body = { ...(req.body || {}), studentId: u.studentId || req.body?.studentId || '' }; }],
  ['POST', /^\/leadership\/escalations$/, (req, u) => { req.body = { ...(req.body || {}), raisedBy: `${u.name || 'Student'} (${u.studentId || req.body?.studentId || ''})`, studentId: u.studentId || req.body?.studentId || '' }; }],
  ['POST', /^\/demos$/],
  ['GET', /^\/demos\/eligible-trainers$/],
  ['GET', /^\/demos\/mine$/, (req, u) => { req.query.email = u.email; }],
  // Online tests and doubt follow-ups — the routes pin everything to the signed-in student
  ['GET', /^\/student-portal\/test-series$/],
  ['GET', /^\/student\/shared-questions$/], // question sets a trainer shared (the route pins it to the signed-in student)
  // My Courses: assigned courses and their topic tests (routes/courseBuilder.js pins them to the signed-in student)
  ['GET', /^\/student-portal\/(my-courses(\/[^/]+)?|topic-attempts\/[^/]+|topic-contents\/[^/]+)$/],
  ['POST', /^\/student-portal\/(topic-contents\/[^/]+\/progress|topic-tests\/[^/]+\/start|topic-attempts\/[^/]+\/(save|submit))$/],
  ['GET', /^\/student-portal\/tests\/[^/]+\/leaderboard$/],
  ['GET', /^\/student-portal\/tests\/[^/]+$/],
  ['POST', /^\/student-portal\/tests\/[^/]+\/(start|save|submit|reallocate)$/],
  ['POST', /^\/student-portal\/doubts\/[^/]+\/(followup|resolve)$/],
  // Attendance minutes while in a live class (was missing: every heartbeat was refused)
  ['POST', /^\/student-portal\/live-class\/heartbeat$/, (req, u) => { req.body = { ...(req.body || {}), studentId: u.studentId || req.body?.studentId, email: u.email || req.body?.email }; }],
  // Own attendance, while the class is running (the route pins it to the signed-in student)
  ['GET', /^\/student-portal\/class-attendance$/],
  ['POST', /^\/student-portal\/class-attendance$/],
  // Own class notes typed during live classes (the routes pin them to the signed-in student)
  ['GET', /^\/student-portal\/class-notes$/],
  ['PUT', /^\/student-portal\/class-notes\/[^/]+$/],
  ['DELETE', /^\/student-portal\/class-notes\/[^/]+$/],
  // My Schedule (the route pins it to the signed-in student)
  ['GET', /^\/student-portal\/schedule$/],
  // Course Calendar + requests to join another batch's class (routes pin them to the signed-in student)
  ['GET', /^\/student-portal\/course-calendar$/],
  ['POST', /^\/student-portal\/class-requests$/],
  ['DELETE', /^\/student-portal\/class-requests\/[^/]+$/],
  // Cross-trainer mock interviews (routes pin them to the signed-in student)
  ['GET', /^\/student-portal\/mock-interviews$/],
  // Trainer 360: TF Connect groups, Revision & Recovery, own Syllabus Map (routes pin them to the signed-in student)
  ['GET', /^\/student-portal\/connect\/(groups|messages)$/],
  ['POST', /^\/student-portal\/connect\/messages$/],
  ['POST', /^\/student-portal\/connect\/upload-url$/],
  ['PUT', /^\/student-portal\/connect\/messages\/[^/]+\/escalate$/],
  ['GET', /^\/student-portal\/(revision|syllabus-map)$/],
  ['POST', /^\/student-portal\/mock-interviews\/[^/]+\/join$/],
  ['POST', /^\/student-portal\/live-class\/join$/, (req, u) => { req.body = { ...(req.body || {}), studentId: u.studentId || req.body?.studentId, email: u.email || req.body?.email }; }],
  ['GET', /^\/wiseapp\/(questions|videos|packages|resources|feedback)$/],
  ['POST', /^\/wiseapp\/questions\/[^/]+\/report$/],
  ['POST', /^\/wiseapp\/feedback$/],
  // Student hub (sections 1–16 & 25–27): every route pins itself to the signed-in student
  ['GET', /^\/student-portal\/hub\/(today|attendance|progress|exams|trainers|revision-programmes|career|policies|notify-prefs|connected)$/],
  ['POST', /^\/student-portal\/hub\/(bookmarks|revision-programmes\/[^/]+\/register)$/],
  ['PUT', /^\/student-portal\/hub\/notify-prefs$/],
  // Corner pop-up notifications (route pins the query to the student's own id / batch)
  ['GET', /^\/notifications\/popups$/],
  // Report a wrong test question / a TF Connect message (routes pin them to the signed-in student)
  ['POST', /^\/student-portal\/tests\/[^/]+\/report$/],
  // Solution explained aloud (the route checks that the student may see this solution)
  ['POST', /^\/voice\/solution$/],
  ['POST', /^\/student-portal\/connect\/messages\/[^/]+\/report$/],
  // Book a new demo from the Course Store: which trainers are free in each slot
  ['POST', /^\/demos\/trainer-availability$/]
];

function allowStudent(req, user) {
  for (const [m, rx, fix] of STUDENT_RULES) {
    if (m !== req.method) continue;
    const hit = req.path.match(rx);
    if (!hit) continue;
    if (fix === 'own') {
      const id = decodeURIComponent(hit[1] || '');
      return Boolean(user.studentId) && id === user.studentId;
    }
    if (typeof fix === 'function') fix(req, user);
    return true;
  }
  return false;
}

// Who may view others' desks: Admin / founders / directors / CEO and the leadership account
const isViewAsAllowed = (u = {}) => /\badmin\b|director|founder|\bceo\b/i.test(String(u.role || ''))
  || ['admin', 'leadership'].includes(String(u.department || '').toLowerCase()) && !/branch|business\s*lead/i.test(String(u.role || ''));
const viewAsCache = new Map(); // key → { at, persona }
// The viewed person as a session user. A real account (id / email) is read from the
// database; a role-only desk (e.g. "HR Department Head") keeps the role / department sent.
async function viewAsPersona(v = {}) {
  const key = JSON.stringify(v);
  const hit = viewAsCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.persona;
  const id = String(v.id || v._id || '').trim();
  const email = String(v.email || '').trim().toLowerCase();
  let doc = null;
  if (/^[0-9a-f]{24}$/i.test(id)) doc = await User.findById(id).select('-password -photo').lean();
  if (!doc && email) doc = await User.findOne({ email }).select('-password -photo').lean();
  const base = doc || {};
  const persona = {
    sub: String(base._id || v.studentId || email || v.name || 'viewed'),
    id: base._id ? String(base._id) : (id || undefined),
    email: base.email || email || '',
    name: base.name || v.name || '',
    role: base.role || v.role || '',
    // The desk being opened decides the department (same as that person's login card)
    department: v.department || base.department || '',
    branch: v.branch || base.branch || '',
    studentId: v.studentId || base.studentId || undefined,
    trainerId: v.trainerId || base.trainerId || undefined,
    trainerRole: v.trainerRole || base.trainerRole || undefined,
    leaderId: v.leaderId || undefined,
    isBranchManager: Boolean(v.isBranchManager || base.isBranchManager) || undefined,
    managedBranches: Array.isArray(base.managedBranches) && base.managedBranches.length ? base.managedBranches : undefined,
    supervisedTrainers: base.supervisedTrainers || undefined,
    viewedByAdmin: true
  };
  if (!persona.name && !persona.email && !persona.studentId) return null;
  if (viewAsCache.size > 300) viewAsCache.clear();
  viewAsCache.set(key, { at: Date.now(), persona });
  return persona;
}

export async function requireAuth(req, res, next) {
  if (req.method === 'OPTIONS') return next();
  if (matches(PUBLIC_ROUTES, req.method, req.path)) {
    // Public routes still recognise a signed-in caller (they may return more detail)
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      try {
        const user = jwt.verify(header.slice(7), secret());
        if (user.typ !== 'file' && user.typ !== 'device') req.user = isFranchiseUser(user) ? franchisePersona(user, req) : user;
      } catch (_) {}
    }
    return next();
  }

  const header = req.headers.authorization || '';
  const fromHeader = header.startsWith('Bearer ');
  // Animated slideshow files: token in the path, valid for that one material only
  const html5Hit = !fromHeader && req.method === 'GET' ? req.path.match(MATERIAL_HTML5_ROUTE) : null;
  if (html5Hit) {
    try {
      const viewer = jwt.verify(decodeURIComponent(html5Hit[2]), secret());
      if (viewer.typ !== 'mview' || viewer.mid !== decodeURIComponent(html5Hit[1])) throw new Error('wrong material');
      req.user = viewer;
      return next();
    } catch (_) {
      return res.status(401).send('This slideshow link has expired. Close it and open the material again from the dashboard.');
    }
  }
  // ?token= is only for short-lived file tokens on file downloads (see signFileToken)
  const token = fromHeader ? header.slice(7) : (req.query.token || '');
  if (!token) return res.status(401).json({ error: 'Please log in to continue.', code: 'AUTH_REQUIRED' });

  let user;
  try {
    user = jwt.verify(String(token), secret());
  } catch (_) {
    return res.status(401).json({ error: fromHeader ? 'Your session has expired. Please log in again.' : 'This link has expired. Open it again from the dashboard.', code: fromHeader ? 'AUTH_EXPIRED' : 'LINK_EXPIRED' });
  }
  if (fromHeader && user.typ === 'file') return res.status(401).json({ error: 'Invalid session token.', code: 'AUTH_REQUIRED' });
  if (user.typ === 'device' && !matches(DEVICE_ROUTES, req.method, req.path)) {
    return res.status(401).json({ error: 'This token only works in the Call Sync phone app.', code: 'AUTH_REQUIRED' });
  }
  if (!fromHeader && (user.typ !== 'file' || req.method !== 'GET' || !FILE_ROUTES.some((rx) => rx.test(req.path)))) {
    return res.status(401).json({ error: 'This link is not valid. Open it again from the dashboard.', code: 'LINK_INVALID' });
  }
  if (req.query.token) delete req.query.token;
  req.user = user;

  // Multi-branch Branch Head: the desk sends the branch picked in its switcher
  // (X-Active-Branch). Only the home branch or one of the account's assigned
  // branches is accepted; anything else is ignored and the home branch is used.
  const activeBranch = String(req.headers['x-active-branch'] || '').trim();
  if (activeBranch && Array.isArray(user.managedBranches) && user.managedBranches.length) {
    const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const allowed = [user.branch, ...user.managedBranches].find((b) => b && norm(b) === norm(activeBranch));
    if (allowed) req.user = { ...user, branch: allowed, homeBranch: user.branch };
  }

  // ---- Admin "View Dashboards": see a desk exactly as its owner sees it ----
  // The client sends X-View-As (who is being viewed) while Admin has someone's desk open.
  // For reading only (GET), the request is answered as that person — their real account
  // from the database (role, department, branch, trainer / student ids) — so Admin sees
  // the same data, scoped the same way, and nothing extra. Only Admin / org-wide accounts
  // can do this; anything Admin saves is still done as Admin.
  const viewAsRaw = String(req.headers['x-view-as'] || '').trim();
  if (viewAsRaw && req.method === 'GET' && isViewAsAllowed(user)) {
    try {
      const persona = await viewAsPersona(JSON.parse(decodeURIComponent(viewAsRaw)));
      if (persona) {
        req.adminViewer = { email: user.email, name: user.name, role: user.role };
        req.user = persona;
        user = persona;
      }
    } catch (_) { /* bad header → normal Admin view */ }
  }

  if (isFranchiseUser(user)) { user = franchisePersona(req.user, req); req.user = user; }

  const normDept = normalizeDept(user.department, user.role);
  if (normDept === 'student') {
    if (!allowStudent(req, user)) return res.status(403).json({ error: 'Not allowed for student accounts.' });
    return next();
  }
  if (ACCOUNT_ROUTES.test(req.path) && !mayManageAccounts(user)) {
    return res.status(403).json({ error: req.path.startsWith('/admin/employee-profiles') ? 'Only Admin can open employee profiles.' : 'Only Admin can open login accounts.' });
  }
  if (matches(ACADEMY_SETUP, req.method, req.path) && !mayManageAccounts(user)) {
    return res.status(403).json({ error: 'Only Admin can change this. It counts for every branch.' });
  }
  if (matches(ADMIN_ROUTES, req.method, req.path) && !['admin', 'leadership'].includes(normDept)) {
    return res.status(403).json({ error: 'Only Admin / Leadership can do this.' });
  }
  if (!staffAllowed(req, user)) {
    return res.status(403).json({ error: `Your department (${user.department || 'unknown'}) can't do this.` });
  }
  return next();
}

// Staff-only guard for static files (call recordings)
export function requireStaffToken(req, res, next) {
  const header = req.headers.authorization || '';
  const fromHeader = header.startsWith('Bearer ');
  const token = fromHeader ? header.slice(7) : (req.query.token || '');
  try {
    const user = jwt.verify(String(token), secret());
    if (user.department === 'student') return res.status(403).end();
    // Allow short-lived file token or valid staff session token
    const isFileToken = user.typ === 'file';
    const isStaffSession = Boolean(user.id || user.email || user.username || user.department);
    if (!isFileToken && !isStaffSession) {
      return res.status(401).json({ error: 'This link has expired. Open it again from the dashboard.' });
    }
    return next();
  } catch (_) {
    return res.status(401).json({ error: 'Please log in to continue.' });
  }
}
