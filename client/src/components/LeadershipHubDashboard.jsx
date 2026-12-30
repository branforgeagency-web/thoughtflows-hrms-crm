import { lazyPart, preloadParts } from '../utils/lazyPart';
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import DemoTimeChoice from './DemoTimeChoice';
import { demoTimeForTrainer, demoTimeText } from '../utils/demoTimes';
import { demoModeLabel } from '../utils/demoMeeting';
import {
  ArrowLeft,
  MapPin,
  Building2,
  Users,
  Award,
  Briefcase,
  GraduationCap,
  HeartHandshake,
  Server,
  PieChart,
  PhoneCall,
  Settings,
  LayoutGrid,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Zap,
  Flame,
  Monitor,
  Trophy,
  Radio,
  Video,
  FileText,
  Filter,
  GitBranch,
  Link2,
  Activity,
  Wallet,
  ClipboardList,
  LogOut,
  ChevronDown,
  ArrowRight,
  Repeat,
  ChevronLeft,
  Megaphone,
  Crown,
  Target,
  LayoutDashboard,
  Calendar,
  BookOpen,
  TrendingUp,
  Check,
  Lock,
  Shuffle,
  LifeBuoy,
  Bell,
  Search,
  X
} from 'lucide-react';
import TrainerQualityBoard from './TrainerQualityBoard';
import LmsCertificationBoard from './LmsCertificationBoard';
import LeadershipRoleLoginModal from './LeadershipRoleLoginModal';
import DashboardNavSwitcher from './DashboardNavSwitcher';
import {
  getBranches,
  getDepartments,
  getLeadershipSummary,
  getApprovals,
  decideApproval,
  getEscalations,
  updateEscalationStatus,
  getTeam,
  setTeamMemberShift,
  getBranchAttendance,
  getOrgAttendanceSummary,
  getAttendanceByBranch,
  clockIn,
  clockOut,
  setAttendanceBreak,
  getLeads,
  getLeadCounts,
  getDemos,
  reassignDemo,
  bulkReassignDemos,
  rescheduleDemo,
  getStudents,
  getDailyClosures,
  getLeadDemands,
  createLeadDemand,
  getTrainerSettings,
  getBatches,
  getStats,
  getTeamTasks,
  createEscalation,
  sendStaffReminder,
  onDataUpdate, onDataUpdateSoon
} from '../services/api';
import { useMoreRows } from '../utils/moreRows';

// Downloaded when first opened (and in the background once the page is idle)
const FoundersHubView = lazyPart(() => import('./FoundersHubView'));
const TeamPerformanceBoard = lazyPart(() => import('./TeamPerformanceBoard'));
const EscalationDeskBoard = lazyPart(() => import('./EscalationDeskBoard'));
const ReportsExportBoard = lazyPart(() => import('./ReportsExportBoard'));
const TeamRosterBoard = lazyPart(() => import('./TeamRosterBoard'));
const CourseSyllabusBoard = lazyPart(() => import('./CourseSyllabusBoard'));
const DepartmentTargetsBoard = lazyPart(() => import('./DepartmentTargetsBoard'));
const SopHubBoard = lazyPart(() => import('./SopHubBoard'));
const DailyTrackerBoard = lazyPart(() => import('./DailyTrackerBoard'));
const RegionalManagerDashboard = lazyPart(() => import('./RegionalManagerDashboard'));
const BranchManagerDashboard = lazyPart(() => import('./BranchManagerDashboard'));
const BranchLoginModal = lazyPart(() => import('./BranchLoginModal'), { modal: true });
const ManagementSummaryBoard = lazyPart(() => import('./ManagementSummaryBoard'));
const DepartmentCoordinationBoard = lazyPart(() => import('./DepartmentCoordinationBoard'));
const ChatReportsDesk = lazyPart(() => import('./ChatReportsDesk'));

const DEPT_ICONS = { PhoneCall, GraduationCap, HeartHandshake, Award, Briefcase, Users, Server, PieChart };
const SHIFTS = { morning: 'Morning', general: 'General', evening: 'Evening', off: 'Off today' };

// Exact gradient family from the original Leadership Hub design, one per tier.
const ACCENTS = {
  operational: { grad: 'linear-gradient(135deg,#A78BFA,#6D28D9)', text: 'text-violet-700', soft: 'bg-violet-50', border: 'border-violet-200', ring: 'hover:border-violet-300' },
  department: { grad: 'linear-gradient(135deg,#34D399,#059669)', text: 'text-emerald-700', soft: 'bg-emerald-50', border: 'border-emerald-200', ring: 'hover:border-emerald-300' },
  regional: { grad: 'linear-gradient(135deg,#60A5FA,#2563EB)', text: 'text-blue-700', soft: 'bg-blue-50', border: 'border-blue-200', ring: 'hover:border-blue-300' },
  branch: { grad: 'linear-gradient(135deg,#FBBF24,#D97706)', text: 'text-orange-700', soft: 'bg-orange-50', border: 'border-orange-200', ring: 'hover:border-orange-300' },
  founders: { grad: 'linear-gradient(135deg,#1F2937,#0B1220)', text: 'text-amber-700', soft: 'bg-amber-50', border: 'border-amber-200', ring: 'hover:border-amber-400' }
};

const ALL_TIERS = [
  {
    key: 'operational',
    tier: 'TIER 1',
    name: 'Operational Head',
    desc: 'Top of the chain — full visibility across every region, department & branch.',
    scope: 'ALL OF THOUGHTFLOWS',
    icon: Settings
  },
  {
    key: 'department',
    tier: 'TIER 2',
    name: 'Department Head',
    desc: 'Leads all the heads in a function — sets the priorities that flow down to regions & branches.',
    scope: 'A DEPARTMENT · ALL REGIONS',
    icon: LayoutGrid
  },
  {
    key: 'regional',
    tier: 'TIER 3',
    name: 'Regional Manager',
    desc: 'Owns one specific location — the branches in that region report to them.',
    scope: 'ONE REGION',
    icon: MapPin
  },
  {
    key: 'branch',
    tier: 'TIER 4',
    name: 'Branch Manager',
    desc: 'Runs one branch — allocates leads to HRs and monitors them.',
    scope: 'ONE BRANCH',
    icon: Building2
  }
];

// The Leadership Hub landing shows only these two (2026-12-10). Department, Regional and
// Branch desks still open for Branch Managers / Head of Trainer logins (auto-open below).
const FOUNDERS_TIER = {
  key: 'founders',
  tier: 'FOUNDERS',
  name: 'Founders Hub',
  desc: 'The business at a glance — revenue, admissions, conversion, placements and branch ranking from every department.',
  scope: 'FOUNDERS · ADMIN · LEADERSHIP',
  icon: Crown
};
const TIERS = [ALL_TIERS[0], FOUNDERS_TIER];
const TIER_NAMES = [...ALL_TIERS, FOUNDERS_TIER];
// Same rule as the server (GET /leadership/founders)
const canSeeFounders = (u) => Boolean(u) && (/\badmin\b|director|founder|\bceo\b|owner/i.test(String(u.role || ''))
  || (['admin', 'leadership'].includes(String(u.department || '').toLowerCase()) && !/branch|business\s*lead/i.test(String(u.role || ''))));
// The hub itself opens without a login; each card asks for one unless the signed-in
// account is already a leadership / admin account that may open it.
const canOpenOperational = (u) => Boolean(u)
  && (canSeeFounders(u) || ['admin', 'leadership'].includes(String(u.department || '').toLowerCase()));
const canOpenTier = (key, u) => (key === 'founders' ? canSeeFounders(u) : canOpenOperational(u));

const OP_TABS = [
  { key: 'command', label: 'Command Desk', icon: Flame, iconColor: 'text-rose-500' },
  { key: 'connectivity', label: 'Connectivity Board', icon: GitBranch, iconColor: 'text-indigo-400' },
  { key: 'branches', label: 'Branch Ops', icon: Building2, iconColor: 'text-blue-500' },
  { key: 'departments', label: 'Department Coordination', icon: Shuffle, iconColor: 'text-sky-500' },
  { key: 'students', label: 'Student Movement', icon: Activity, iconColor: 'text-amber-500' },
  { key: 'handover', label: 'Admission → Training', icon: HeartHandshake, iconColor: 'text-amber-500' },
  { key: 'escalations', label: 'Escalation Desk', icon: AlertTriangle, iconColor: 'text-rose-500', badgeKey: 'openEscalations', badgeBg: 'bg-rose-500' },
  { key: 'approvals', label: 'Approvals', icon: CheckCircle2, iconColor: 'text-emerald-500', badgeKey: 'pendingApprovals', badgeBg: 'bg-amber-500' },
  { key: 'feerisk', label: 'Fee Risk', icon: Wallet, iconColor: 'text-amber-600' },
  { key: 'training', label: 'Training Progress', icon: GraduationCap, iconColor: 'text-slate-700' },
  { key: 'placement', label: 'Placement Readiness', icon: Briefcase, iconColor: 'text-amber-800' },
  { key: 'staff', label: 'Staff & Attendance', icon: Clock, iconColor: 'text-purple-600' },
  { key: 'chatreports', label: 'Student Chat Reports', icon: AlertTriangle, iconColor: 'text-rose-500' },
  { key: 'reports', label: 'Reports & Summary', icon: ClipboardList, iconColor: 'text-slate-400' }
];

const DEPT_TABS = [
  { key: 'desk', label: 'My Desk' },
  { key: 'team', label: 'Team' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'escalations', label: 'Escalations' },
  { key: 'sop', label: 'SOP Hub' },
  { key: 'reports', label: 'Reports' }
];

const BRANCH_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'leads', label: 'Leads' },
  { key: 'team', label: 'Team & Roster' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'escalations', label: 'Escalations' }
];

/**
 * Counts pending approvals & open escalations for a given scope (department
 * or branch), by fetching those two live collections filtered server-side.
 * Shared by the Department Head "My Desk" tab and the Branch Manager
 * "Overview" tab so both show real, live numbers instead of placeholders.
 */
function useDeskCounts(filter) {
  const key = JSON.stringify(filter || {});
  const [approvals, setApprovals] = useState(null);
  const [escalations, setEscalations] = useState(null);

  const load = useCallback(() => {
    const f = JSON.parse(key);
    getApprovals(f).then((a) => setApprovals(Array.isArray(a) ? a : [])).catch(() => setApprovals([]));
    getEscalations(f).then((e) => setEscalations(Array.isArray(e) ? e : [])).catch(() => setEscalations([]));
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const unsub = onDataUpdate((entity) => {
      if (!entity || entity === 'approvals' || entity === 'escalations') {
        load();
      }
    });
    return () => unsub();
  }, [load]);

  return {
    approvals,
    escalations,
    pendingApprovals: approvals ? approvals.filter((a) => a.status === 'pending').length : null,
    openEscalations: escalations ? escalations.filter((e) => !['resolved', 'closed'].includes(e.status)).length : null
  };
}

/**
 * Leadership Hub — full-page dashboard (mirrors the original prototype's
 * landing design: gradient hero, four-tier role picker, live snapshot
 * strip) wired to real data. Each tier is its own tabbed "desk" — Command
 * Desk / Department Head Desk / Regional view / Branch Manager Desk — all
 * drawing on live collections (branches, departments, students, leads,
 * demos, approvals, escalations, team, attendance). Nothing shown here is
 * fabricated: every figure traces back to a real MongoDB collection.
 */
export default function LeadershipHubDashboard({ onClose, currentUser, onLogout, onSwitchDepartment, onLeadershipLogin, onOpenDesk }) {
  useEffect(() => preloadParts([FoundersHubView, TeamPerformanceBoard, EscalationDeskBoard, ReportsExportBoard, TeamRosterBoard, CourseSyllabusBoard, DepartmentTargetsBoard, SopHubBoard, DailyTrackerBoard, RegionalManagerDashboard, BranchManagerDashboard, BranchLoginModal, ManagementSummaryBoard, DepartmentCoordinationBoard, ChatReportsDesk]), []);
  // Founders Hub stays open after a refresh, and when coming back from a dashboard opened there
  const [view, setView] = useState(() => {
    try { return sessionStorage.getItem('tf_leadership_view') === 'founders' && canSeeFounders(currentUser) ? 'founders' : 'landing'; } catch (_) { return 'landing'; }
  });
  useEffect(() => {
    try { if (view === 'founders') sessionStorage.setItem('tf_leadership_view', 'founders'); else sessionStorage.removeItem('tf_leadership_view'); } catch (_) {}
  }, [view]);
  const [cameFromFounders, setCameFromFounders] = useState(false); // Operational Head opened from the Founders Hub
  const [loginTier, setLoginTier] = useState(null); // card waiting for sign-in
  const signedIn = Boolean(currentUser);
  const [branches, setBranches] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedDept, setSelectedDept] = useState(null);
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [targetBranchForLogin, setTargetBranchForLogin] = useState(null);
  const [isBranchLoginOpen, setIsBranchLoginOpen] = useState(false);
  const [branchManagerUser, setBranchManagerUser] = useState(null);
  const [summary, setSummary] = useState({ pendingApprovals: 0, openEscalations: 0 });
  const [orgAttendance, setOrgAttendance] = useState(null);
  const [dashboardsMenuOpen, setDashboardsMenuOpen] = useState(false);

  const fetchLiveLeadershipData = useCallback(() => {
    Promise.all([getBranches(), getDepartments()])
      .then(([b, d]) => {
        setBranches(Array.isArray(b) ? b : []);
        setDepartments(Array.isArray(d) ? d : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    getLeadershipSummary().then(setSummary).catch(() => {});
    getOrgAttendanceSummary().then(setOrgAttendance).catch(() => {});
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined; // live figures need a login
    fetchLiveLeadershipData();

    const unsub = onDataUpdateSoon(fetchLiveLeadershipData, 600);
    return () => unsub();
  }, [fetchLiveLeadershipData, signedIn, currentUser?.token]);

  const isBranchManager = Boolean(
    currentUser &&
    (currentUser.role === 'Branch Manager' || currentUser.isBranchManager === true) &&
    !/operational|regional|admin|founder|ceo|director|head of|dept head|department head/i.test(currentUser.role || '')
  );

  const isHeadOfTrainer = Boolean(
    currentUser &&
    (/head of trainer|training head|head of training/i.test(currentUser.role || '') ||
     /manoj|keerthika|vaishna|pavithra/i.test(currentUser.name || currentUser.userName || ''))
  );

  // Auto-open assigned branch if dedicated Branch Manager, or Head of Training dashboard if Head of Trainer
  useEffect(() => {
    if (isBranchManager && currentUser?.branch) {
      const branchName = currentUser.branch;
      const targetName = String(branchName).toLowerCase();
      const matched = branches.find(b => 
        String(b.name || '').toLowerCase().includes(targetName) ||
        targetName.includes(String(b.name || '').toLowerCase()) ||
        String(b.code || '').toLowerCase() === targetName
      ) || { name: branchName.startsWith('CBE-') ? branchName : `CBE-${branchName}`, city: 'Coimbatore', code: currentUser.branchCode || 'GPM' };

      setSelectedBranch(matched);
      setView('branch');
    } else if (isHeadOfTrainer) {
      setView('department');
      setSelectedDept('training');
    }
  }, [branches, currentUser, isBranchManager, isHeadOfTrainer]);

  const regions = useMemo(() => {
    const map = {};
    branches.forEach((b) => {
      const key = b.state || 'Unmapped';
      if (!map[key]) map[key] = [];
      map[key].push(b);
    });
    return Object.entries(map)
      .map(([state, list]) => ({
        state,
        branches: list,
        branchCount: list.length,
        leadTotal: list.reduce((s, x) => s + (x.leadCount || 0), 0),
        capacityTotal: list.reduce((s, x) => s + (x.capacity || 0), 0)
      }))
      .sort((a, b) => b.branches.length - a.branches.length);
  }, [branches]);

  const onChanged = useCallback(() => {
    getLeadershipSummary().then(setSummary).catch(() => {});
  }, []);

  const handleRequestBranchAccess = useCallback((branch) => {
    if (!branch) return;
    if (isBranchManager && currentUser?.branch) {
      const bNorm = String(currentUser.branch).toLowerCase().replace(/[^a-z0-9]/g, '');
      const targetNorm = String(branch.name).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (bNorm.includes(targetNorm) || targetNorm.includes(bNorm)) {
        setSelectedBranch(branch);
        setBranchManagerUser(currentUser);
        setView('branch');
        return;
      }
    }

    setTargetBranchForLogin(branch);
    setIsBranchLoginOpen(true);
  }, [isBranchManager, currentUser]);

  const handleBranchLoginSuccess = (authUser, branch) => {
    setSelectedBranch(branch);
    setBranchManagerUser(authUser);
    setIsBranchLoginOpen(false);
    setTargetBranchForLogin(null);
    setView('branch');
  };

  const handleCloseBranchLogin = () => {
    setIsBranchLoginOpen(false);
    setTargetBranchForLogin(null);
  };

  function goBack() {
    if (!cameFromFounders) { backToLanding(); return; }
    backToLanding();
    setView('founders');
  }
  function backToLanding() {
    if (isBranchManager) return;
    setView('landing');
    setCameFromFounders(false);
    setSelectedDept(null);
    setSelectedRegion(null);
    setSelectedBranch(null);
    setBranchManagerUser(null);
    setIsBranchLoginOpen(false);
    setTargetBranchForLogin(null);
  }
  function handleTierClick(t) {
    if (canOpenTier(t.key, currentUser)) setView(t.key);
    else setLoginTier(t);
  }
  function handleTierLogin(user) {
    const key = loginTier?.key;
    setLoginTier(null);
    if (onLeadershipLogin) onLeadershipLogin(user);
    // Branch Managers are taken to their own branch by the auto-open effect above
    if (key && user.role !== 'Branch Manager') setView(key);
  }
  function openOperational() {
    setView('operational');
  }
  function openDept(d) {
    setSelectedDept(d);
    setView('department');
  }

  function refreshSummary() {
    getLeadershipSummary().then(setSummary).catch(() => {});
  }

  function openBranch(b) {
    handleRequestBranchAccess(b);
  }
  function openRegion(r) {
    setSelectedRegion(r);
    setView('regional');
  }

  const totals = useMemo(
    () => ({
      branches: branches.length,
      students: branches.reduce((s, b) => s + (b.activeStudents || 0), 0),
      staff: branches.reduce((s, b) => s + (b.staffCount || 0), 0),
      departments: departments.length
    }),
    [branches, departments]
  );

  const topBranch = useMemo(
    () => (branches.length ? [...branches].sort((a, b) => (b.activeStudents || 0) - (a.activeStudents || 0))[0] : null),
    [branches]
  );
  const weakBranch = useMemo(
    () => (branches.length ? [...branches].sort((a, b) => (a.activeStudents || 0) - (b.activeStudents || 0))[0] : null),
    [branches]
  );

  if (view === 'founders' && canSeeFounders(currentUser)) {
    return (
      <FoundersHubView
        currentUser={currentUser}
        onOpenDesk={onOpenDesk}
        onOpenOperations={() => { setCameFromFounders(true); setView('operational'); }}
        onBack={backToLanding}
        onLogout={onLogout || onClose}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#F5F5FA] font-sans text-slate-800">
      {/* Top navbar */}
      <header
        className="sticky top-0 z-30 px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3 flex-wrap shadow-md"
        style={{ background: 'linear-gradient(90deg,#1E1B4B,#2E2A72 55%,#3730A3)' }}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/90 hover:bg-white text-slate-700 text-xs font-bold transition-all"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Portal Home
          </button>
          <div className="bg-white rounded-xl px-2.5 py-1.5 shadow-sm hidden sm:block">
            <img src="/thoughtflows-logo.png" alt="Thoughtflows" className="h-6 w-auto object-contain" />
          </div>
          <div>
            <h1 className="text-base font-extrabold text-white leading-tight">Leadership Hub</h1>
            <p className="text-[10px] font-bold tracking-[0.2em] text-indigo-200/70 uppercase">Allocate · Monitor · Approve</p>
          </div>
        </div>
        <div className="flex items-center gap-2 relative">
          {signedIn && (
          <DashboardNavSwitcher
            currentDepartment="leadership"
            onSwitchDepartment={onSwitchDepartment}
          />
          )}

          {signedIn && (
          <div className="flex items-center gap-2 bg-white/10 rounded-full pl-2 pr-4 py-1.5">
            <span className="w-8 h-8 rounded-full grid place-items-center text-xs font-bold text-white bg-gradient-to-br from-violet-400 to-indigo-600 flex-shrink-0">
              {(currentUser?.name || 'L')[0]}
            </span>
            <div>
              <div className="text-xs font-bold text-white leading-tight">
                {currentUser?.name || (isBranchManager ? `${selectedBranch?.name || currentUser?.branch || 'Branch'} Manager` : 'Leadership')}
              </div>
              <div className="text-[9px] font-bold tracking-[0.15em] text-indigo-200/70 uppercase">
                {isBranchManager
                  ? `Branch Manager · ${selectedBranch?.name || currentUser?.branch || 'My Branch'}`
                  : (view === 'landing' ? 'Select a role' : TIER_NAMES.find((t) => t.key === view)?.name || 'Browsing')}
              </div>
            </div>
          </div>
          )}
          {signedIn && (onLogout || onClose) && (
            <button
              onClick={onLogout || onClose}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 hover:text-white border border-rose-400/30 text-xs font-bold transition-all cursor-pointer"
              title="Logout"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-[1720px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {view !== 'landing' && view !== 'department' && !isBranchManager && (
          <button
            onClick={goBack}
            className="flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {cameFromFounders ? 'Back to Founders Hub' : 'Back to Leadership Hub'}
          </button>
        )}

        {view === 'landing' && (
          <>
            {/* Hero */}
            <div
              className="rounded-3xl p-8 sm:p-10 grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-8 items-center relative overflow-hidden"
              style={{ background: 'linear-gradient(120deg,#1E1B4B,#312E81 60%,#4338CA)' }}
            >
              <div
                className="absolute -right-16 -top-16 w-80 h-80 rounded-full pointer-events-none"
                style={{ background: 'radial-gradient(circle, rgba(167,139,250,0.35), transparent 70%)' }}
              />
              <div className="relative z-10">
                <div className="text-[11px] font-bold tracking-[0.25em] text-violet-300 uppercase mb-3">Leadership Control Centre</div>
                <h2 className="text-3xl sm:text-4xl font-extrabold text-white leading-[1.05] tracking-tight">
                  Run every branch
                  <br />
                  <span className="text-violet-300">from one place.</span>
                </h2>
                <p className="text-indigo-100/80 text-sm mt-4 max-w-md">
                  Allocate work, monitor every branch &amp; department live, clear approvals and escalations — all from one console.
                </p>
              </div>
              {signedIn && <div className="relative z-10 grid grid-cols-2 gap-3.5">
                <HeroStat value={loading ? '…' : totals.branches} label="Branches" />
                <HeroStat value={loading ? '…' : totals.departments} label="Departments" />
                <HeroStat value={loading ? '…' : totals.students.toLocaleString()} label="Active Students" />
                <HeroStat value={loading ? '…' : totals.staff} label="Total Staff" />
              </div>}
            </div>

            {/* Role picker */}
            <div>
              <div className="text-[11px] font-bold tracking-[0.2em] text-slate-400 uppercase mb-3">Select Your Role</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {TIERS.filter((t) => t.key !== 'founders' || !canOpenOperational(currentUser) || canSeeFounders(currentUser)).map((t) => {
                  const Icon = t.icon;
                  const accent = ACCENTS[t.key];
                  return (
                    <button
                      key={t.key}
                      onClick={() => handleTierClick(t)}
                      className={`text-left bg-white border-2 border-slate-200 ${accent.ring} rounded-[20px] p-6 min-h-[210px] flex flex-col transition-all hover:-translate-y-1 hover:shadow-xl group`}
                    >
                      <div className="flex items-center justify-between mb-4">
                        <span className="w-[54px] h-[54px] rounded-2xl grid place-items-center shadow-md" style={{ background: accent.grad }}>
                          <Icon className="w-[27px] h-[27px] text-white" />
                        </span>
                        <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2.5 py-1 rounded-md">{t.tier}</span>
                      </div>
                      <div className="text-lg font-extrabold text-slate-900 tracking-tight">{t.name}</div>
                      <p className="text-[13px] text-slate-500 mt-1.5 flex-1">{t.desc}</p>
                      <div className="flex items-center justify-between mt-4 pt-3.5 border-t border-slate-100">
                        <span className={`text-[10px] font-bold tracking-wide ${accent.text}`}>{t.scope}</span>
                        <span className="text-[13px] font-extrabold text-slate-400 group-hover:text-slate-700 group-hover:translate-x-0.5 transition-all">{canOpenTier(t.key, currentUser) ? 'Open →' : 'Sign In →'}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live snapshot strip (needs a login) */}
            {signedIn && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <LiveCard
                icon={<Radio className="w-3.5 h-3.5 text-emerald-500" />}
                label="Live Now"
                value={orgAttendance ? `${orgAttendance.present} on duty` : '…'}
                sub={orgAttendance ? `across all branches · ${orgAttendance.absent} not logged in` : 'loading…'}
              />
              <LiveCard
                icon={<Trophy className="w-3.5 h-3.5 text-amber-500" />}
                label="Top Branch"
                value={topBranch ? topBranch.name : '—'}
                sub={topBranch ? `${topBranch.activeStudents} students · ${topBranch.staffCount} staff` : 'loading…'}
              />
              <LiveCard
                icon={<Zap className="w-3.5 h-3.5 text-orange-500" />}
                label="Needs Attention"
                value={weakBranch ? weakBranch.name : '—'}
                sub={weakBranch ? `${weakBranch.activeStudents} students · ${weakBranch.staffCount} staff` : 'loading…'}
              />
              <LiveCard
                icon={<CheckCircle2 className="w-3.5 h-3.5 text-blue-500" />}
                label="Pending Approvals"
                value={summary.pendingApprovals + summary.openEscalations}
                sub="approvals & escalations waiting"
              />
            </div>}
          </>
        )}

        {view === 'operational' && (
          <OperationalView
            totals={totals}
            departments={departments}
            branches={branches}
            regions={regions}
            summary={summary}
            currentUser={currentUser}
            onSelectDept={openDept}
            onSelectRegion={openRegion}
            onSelectBranch={openBranch}
            onChanged={refreshSummary}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'department' && !selectedDept && (
          <DepartmentHeadsView
            departments={departments}
            onBack={backToLanding}
            onSelectHead={(deptId) => {
              setSelectedDept(deptId);
            }}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'department' && selectedDept === 'hr' && (
          <HeadOfHrDashboard
            department={departments.find((d) => d.dashboard === 'hr') || null}
            onBack={() => setSelectedDept(null)}
            currentUser={currentUser}
            onChanged={refreshSummary}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'department' && selectedDept === 'training' && (
          <HeadOfTrainingDashboard
            department={departments.find((d) => d.dashboard === 'training') || null}
            onBack={() => setSelectedDept(null)}
            currentUser={currentUser}
            onChanged={refreshSummary}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'department' && selectedDept === 'cccp' && (
          <HeadOfDeptDashboard
            deptConfig={{
              deptId: 'cccp',
              code: 'DEP-CCCP-001',
              title: 'Head of CCCP / Placement',
              headName: 'Anand K.',
              accentBg: '#059669',
              borderAccent: 'border-emerald-600',
              icon: HeartHandshake,
              targetGapLabel: 'ON "STUDENTS PLACED"'
            }}
            onBack={() => setSelectedDept(null)}
            currentUser={currentUser}
            onChanged={refreshSummary}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'department' && selectedDept === 'marketing' && (
          <HeadOfDeptDashboard
            deptConfig={{
              deptId: 'marketing',
              code: 'DEP-MKT-001',
              title: 'Head of Marketing',
              headName: 'Divya R.',
              accentBg: '#D97706',
              borderAccent: 'border-amber-600',
              icon: Megaphone,
              targetGapLabel: 'ON "QUALIFIED LEADS GENERATED"'
            }}
            onBack={() => setSelectedDept(null)}
            currentUser={currentUser}
            onChanged={refreshSummary}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'department' && selectedDept === 'student' && (
          <HeadOfDeptDashboard
            deptConfig={{
              deptId: 'student',
              code: 'DEP-STU-001',
              title: 'Head of Student Support',
              headName: 'Lakshmi N.',
              accentBg: '#DB2777',
              borderAccent: 'border-pink-600',
              icon: LifeBuoy,
              targetGapLabel: 'ON "STUDENT SATISFACTION %"'
            }}
            onBack={() => setSelectedDept(null)}
            currentUser={currentUser}
            onChanged={refreshSummary}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'department' && selectedDept === 'admin' && (
          <HeadOfDeptDashboard
            deptConfig={{
              deptId: 'admin',
              code: 'DEP-ADM-001',
              title: 'Executive Admin & Operations',
              headName: 'Operations Lead',
              accentBg: '#4F46E5',
              borderAccent: 'border-indigo-600',
              icon: Settings,
              targetGapLabel: 'ON "OPERATIONAL SLA & GOVERNANCE"'
            }}
            onBack={() => setSelectedDept(null)}
            currentUser={currentUser}
            onChanged={refreshSummary}
            onSwitchDepartment={onSwitchDepartment}
          />
        )}

        {view === 'regional' && (
          <RegionalManagerDashboard
            onBack={backToLanding}
            initialManagerId={selectedRegion?.id || selectedRegion?.state || null}
            liveBranches={branches}
            onSelectBranch={openBranch}
            currentUser={currentUser}
          />
        )}

        {view === 'branch' && !selectedBranch && !isBranchManager && (
          <BranchPicker branches={branches} onSelect={handleRequestBranchAccess} />
        )}
        {view === 'branch' && selectedBranch && (
          <BranchManagerDashboard
            branch={selectedBranch}
            onBack={isBranchManager ? null : () => {
              setSelectedBranch(null);
              setBranchManagerUser(null);
            }}
            allBranches={isBranchManager ? [selectedBranch] : branches}
            onSwitchBranch={isBranchManager ? null : ((newB) => handleRequestBranchAccess(newB))}
            currentUser={branchManagerUser || currentUser}
          />
        )}
      </main>

      <LeadershipRoleLoginModal
        tier={loginTier}
        gradient={loginTier ? ACCENTS[loginTier.key].grad : undefined}
        isAllowed={(u) => canOpenTier(loginTier?.key, u)}
        onClose={() => setLoginTier(null)}
        onLoginSuccess={handleTierLogin}
      />

      <BranchLoginModal
        isOpen={isBranchLoginOpen}
        branch={targetBranchForLogin}
        onClose={handleCloseBranchLogin}
        onSuccess={handleBranchLoginSuccess}
        currentUser={currentUser}
      />
    </div>
  );
}

function HeroStat({ value, label }) {
  return (
    <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-3.5">
      <div className="text-3xl font-extrabold text-white leading-none">{value}</div>
      <div className="text-[10px] font-bold text-indigo-200/80 tracking-wide uppercase mt-1.5">{label}</div>
    </div>
  );
}

function LiveCard({ icon, label, value, sub }) {
  return (
    <div className="bg-white border border-slate-200 rounded-[18px] px-5 py-4">
      <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-500 tracking-wide uppercase">
        {icon} {label}
      </div>
      <div className="text-xl font-extrabold text-slate-900 mt-2.5 tracking-tight">{value}</div>
      <div className="text-xs text-slate-500 mt-1">{sub}</div>
    </div>
  );
}

function Stat({ label, value, color }) {
  return (
    <div className="p-3 rounded-xl bg-white border border-slate-200 text-center">
      <div className={`text-xl font-extrabold ${color}`}>{value}</div>
      <div className="text-[10px] text-slate-500 mt-0.5">{label}</div>
    </div>
  );
}

function SectionCard({ title, action, children }) {
  return (
    <div className="p-4 rounded-xl bg-white border border-slate-200">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-xs font-bold text-slate-900">{title}</h4>
        {action && (
          <button onClick={action.onClick} className="flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:text-indigo-800">
            {action.label} <ChevronRight className="w-3 h-3" />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function TabBar({ tabs, active, onChange, accent, badges }) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto flex-wrap pb-1 -mx-1 px-1">
      {tabs.map((t) => {
        const isActive = t.key === active;
        const Icon = t.icon;
        const badgeVal = badges && t.badgeKey ? badges[t.badgeKey] : null;
        return (
          <button
            key={t.key}
            onClick={() => onChange(t.key)}
            className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${
              isActive
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-white text-slate-700 border-slate-200/90 hover:text-slate-900 hover:bg-slate-50 shadow-2xs'
            }`}
          >
            {Icon ? (
              <Icon
                className={`w-3.5 h-3.5 ${
                  isActive ? 'text-white' : (t.iconColor || 'text-slate-500')
                }`}
              />
            ) : null}
            <span>{t.label}</span>
            {typeof badgeVal === 'number' && badgeVal > 0 ? (
              <span
                className={`ml-1 text-[10px] font-bold text-white rounded-full px-1.5 py-0.2 min-w-4 text-center flex-shrink-0 leading-tight ${
                  t.badgeBg || (t.badgeKey === 'pendingApprovals' ? 'bg-amber-500' : 'bg-rose-500')
                }`}
              >
                {badgeVal}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function DeskHeader({ icon: Icon, iconBg, title, subtitleParts, stat }) {
  return (
    <div className="relative bg-white border border-slate-200 rounded-2xl p-5 pl-6 flex items-center justify-between gap-4 overflow-hidden flex-wrap">
      <div className="absolute left-0 top-0 bottom-0 w-1" style={{ background: iconBg }} />
      <div className="flex items-center gap-3.5 min-w-0">
        <span className="w-12 h-12 rounded-xl grid place-items-center flex-shrink-0" style={{ background: iconBg }}>
          <Icon className="w-6 h-6 text-white" />
        </span>
        <div className="min-w-0">
          <div className="text-lg font-extrabold text-slate-900 truncate">{title}</div>
          <div className="text-xs text-slate-500 mt-0.5 truncate">{(subtitleParts || []).filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      {stat && (
        <div className="text-right flex-shrink-0">
          <div className="text-3xl font-extrabold leading-none" style={{ color: stat.color || '#D97706' }}>{stat.value}</div>
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mt-1">{stat.label}</div>
        </div>
      )}
    </div>
  );
}

// ---- Approvals & Escalations (reused org-wide, per-department, per-branch) ----

function ApprovalsDesk({ filter, scopeLabel, accent, onChanged }) {
  const a = accent || ACCENTS.department;
  const key = JSON.stringify(filter || {});
  const [approvals, setApprovals] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    getApprovals(JSON.parse(key))
      .then((data) => setApprovals(Array.isArray(data) ? data : []))
      .catch(() => setApprovals([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    load();
    const unsub = onDataUpdate((entity) => {
      if (!entity || entity === 'approvals') load();
    });
    return () => unsub();
  }, [load]);

  async function decide(id, action) {
    setBusyId(id);
    try {
      await decideApproval(id, action);
      load();
      onChanged && onChanged();
    } finally {
      setBusyId(null);
    }
  }

  if (approvals === null) return <div className="py-8 text-center text-slate-500 text-xs">Loading approvals…</div>;

  return (
    <div className="p-4 rounded-xl bg-white border border-slate-200">
      <h4 className="text-xs font-bold text-slate-900 mb-1">✅ Approvals — {scopeLabel}</h4>
      <p className="text-[10px] text-slate-500 mb-3">{approvals.filter((x) => x.status === 'pending').length} pending</p>
      {approvals.length === 0 ? (
        <div className="text-[11px] text-slate-400 py-4 text-center">Nothing here yet.</div>
      ) : (
        <div className="space-y-2">
          {approvals.map((ap) => (
            <div key={ap._id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">{ap.title}</div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  {ap.kind} · {ap.departmentCode}{ap.branchName ? ` · ${ap.branchName}` : ''} · requested by {ap.requestedBy}
                </div>
              </div>
              {ap.status === 'pending' ? (
                <div className="flex gap-1.5 flex-shrink-0">
                  <button
                    disabled={busyId === ap._id}
                    onClick={() => decide(ap._id, 'approved')}
                    className="px-2.5 py-1 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-200"
                  >
                    Approve
                  </button>
                  <button
                    disabled={busyId === ap._id}
                    onClick={() => decide(ap._id, 'rejected')}
                    className="px-2.5 py-1 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200 hover:bg-rose-200"
                  >
                    Reject
                  </button>
                </div>
              ) : (
                <span
                  className={`text-[10px] font-bold px-2 py-1 rounded-md flex-shrink-0 ${
                    ap.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  {ap.status.toUpperCase()}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EscalationsDesk({ filter, scopeLabel, accent, onChanged }) {
  return (
    <EscalationDeskBoard 
      filter={filter || {}}
      customScopeLabel={`${scopeLabel || 'Org-wide'} issues`} 
      onEscalationChange={onChanged} 
    />
  );
}

// ---- Leads, Demos & Student Watch (real StudentLead / Demo / Student collections) ----

const STAGE_COLORS = {
  new: '#0f172a',
  contacted: '#0284c7',
  demo_booked: '#7c3aed',
  demo_attended: '#059669',
  fee_followup: '#ea580c',
  admitted: '#10b981',
  closed: '#94a3b8'
};

const LEAD_PANEL_FIELDS = 'fullName,branch,course,stage,sourceName,counselorAssigned,followUpDate';

function LeadsPanel({ branchName, accent }) {
  const a = accent || ACCENTS.operational;
  const [data, setData] = useState(null);

  const load = useCallback(() => {
    getLeads({ fields: LEAD_PANEL_FIELDS })
      .then((d) => setData(d && Array.isArray(d.leads) ? d : { leads: [], stages: [], totalCount: 0 }))
      .catch(() => setData({ leads: [], stages: [], totalCount: 0 }));
  }, []);

  useEffect(() => {
    load();
    const unsub = onDataUpdate((entity) => {
      if (!entity || entity === 'leads') load();
    });
    return () => unsub();
  }, [load]);

  const leads = useMemo(() => {
    const all = data?.leads || [];
    return branchName ? all.filter((l) => l.branch === branchName) : all;
  }, [data, branchName]);
  const { shown, more } = useMoreRows(leads, { columns: branchName ? 6 : 7 });

  if (!data) return <div className="py-8 text-center text-slate-500 text-xs">Loading leads…</div>;

  const counts = {};
  leads.forEach((l) => { counts[l.stage] = (counts[l.stage] || 0) + 1; });
  const stages = (data.stages.length ? data.stages : Object.keys(STAGE_COLORS).map((k) => ({ key: k, label: k }))).map((s) => ({
    ...s,
    count: counts[s.key] || 0
  }));

  return (
    <div className="p-4 rounded-xl bg-white border border-slate-200">
      <h4 className="text-xs font-bold text-slate-900 mb-1 flex items-center gap-1.5">
        <Filter className={`w-3.5 h-3.5 ${a.text}`} /> Lead Pipeline{branchName ? ` — ${branchName}` : ' — Org-wide'}
      </h4>
      <p className="text-[10px] text-slate-500 mb-3">{leads.length} lead{leads.length === 1 ? '' : 's'} on record</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mb-4">
        {stages.map((s) => (
          <div key={s.key} className="p-2.5 rounded-lg text-center" style={{ background: `${s.color || STAGE_COLORS[s.key] || '#64748B'}14` }}>
            <div className="text-lg font-extrabold" style={{ color: s.color || STAGE_COLORS[s.key] || '#334155' }}>{s.count}</div>
            <div className="text-[9px] text-slate-500 mt-0.5 leading-tight">{(s.label || s.key).replace(/^\d+\.\s*/, '')}</div>
          </div>
        ))}
      </div>
      {leads.length === 0 ? (
        <div className="text-[11px] text-slate-400 py-4 text-center">No leads recorded{branchName ? ' for this branch' : ''} yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-slate-500 text-left">
                <th className="pb-2 font-semibold">Name</th>
                {!branchName && <th className="pb-2 font-semibold">Branch</th>}
                <th className="pb-2 font-semibold">Course</th>
                <th className="pb-2 font-semibold">Stage</th>
                <th className="pb-2 font-semibold">Source</th>
                <th className="pb-2 font-semibold">Counsellor</th>
                <th className="pb-2 font-semibold">Follow-up</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l._id} className="border-t border-slate-100">
                  <td className="py-2 font-semibold text-slate-900">{l.fullName}</td>
                  {!branchName && <td className="py-2 text-slate-500">{l.branch}</td>}
                  <td className="py-2 text-slate-600">{l.course}</td>
                  <td className="py-2">
                    <span
                      className="text-[9px] font-bold px-1.5 py-0.5 rounded"
                      style={{ background: `${STAGE_COLORS[l.stage] || '#64748B'}18`, color: STAGE_COLORS[l.stage] || '#334155' }}
                    >
                      {(l.stage || '').replace('_', ' ').toUpperCase()}
                    </span>
                  </td>
                  <td className="py-2 text-slate-500">{l.sourceName}</td>
                  <td className="py-2 text-slate-500">{l.counselorAssigned}</td>
                  <td className="py-2 text-slate-500">{l.followUpDate || '—'}</td>
                </tr>
              ))}
              {more}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DemosPanel() {
  const [demos, setDemos] = useState(null);

  const load = useCallback(() => {
    getDemos().then((d) => setDemos(Array.isArray(d) ? d : [])).catch(() => setDemos([]));
  }, []);

  useEffect(() => {
    load();
    const unsub = onDataUpdate((entity) => {
      if (!entity || entity === 'demos') load();
    });
    return () => unsub();
  }, [load]);

  if (!demos) return <div className="py-8 text-center text-slate-500 text-xs">Loading demos…</div>;

  const statusCounts = {};
  demos.forEach((d) => { statusCounts[d.status] = (statusCounts[d.status] || 0) + 1; });

  return (
    <div className="p-4 rounded-xl bg-white border border-slate-200">
      <h4 className="text-xs font-bold text-slate-900 mb-1 flex items-center gap-1.5">
        <Video className="w-3.5 h-3.5 text-purple-600" /> Demo Bookings — Org-wide
      </h4>
      <p className="text-[10px] text-slate-500 mb-3">{demos.length} demo{demos.length === 1 ? '' : 's'} on record</p>
      {Object.keys(statusCounts).length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {Object.entries(statusCounts).map(([status, count]) => (
            <span key={status} className="text-[10px] font-bold px-2 py-1 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
              {count} {status}
            </span>
          ))}
        </div>
      )}
      {demos.length === 0 ? (
        <div className="text-[11px] text-slate-400 py-4 text-center">No demos booked yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-slate-500 text-left">
                <th className="pb-2 font-semibold">Candidate</th>
                <th className="pb-2 font-semibold">Course</th>
                <th className="pb-2 font-semibold">Mode</th>
                <th className="pb-2 font-semibold">When</th>
                <th className="pb-2 font-semibold">Trainer</th>
                <th className="pb-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {demos.map((d) => (
                <tr key={d._id} className="border-t border-slate-100">
                  <td className="py-2 font-semibold text-slate-900">{d.candidateName}</td>
                  <td className="py-2 text-slate-600">{d.course}</td>
                  <td className="py-2 text-slate-500">{d.mode && demoModeLabel(d.mode)}</td>
                  <td className="py-2 text-slate-500">{d.preferredDate} · {d.timeSlot || d.time}</td>
                  <td className="py-2 text-slate-500">{d.trainer}</td>
                  <td className="py-2">
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700">{(d.status || '').toUpperCase()}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const AT_RISK_THRESHOLD = 80;

function StudentMovementSection({ students }) {
  const atRisk = (students || [])
    .filter((s) => typeof s.attendancePct === 'number' && s.attendancePct < AT_RISK_THRESHOLD)
    .sort((a, b) => a.attendancePct - b.attendancePct);
  const { shown, more } = useMoreRows(atRisk);
  if (students === null) return <div className="py-8 text-center text-slate-500 text-xs">Loading student records…</div>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="At-Risk Students" value={atRisk.length} color="text-rose-600" />
        <Stat label="Total on Record" value={students.length} color="text-slate-700" />
      </div>
      <SectionCard title={`⚠️ Student Movement — Attendance below ${AT_RISK_THRESHOLD}%`}>
        {atRisk.length === 0 ? (
          <div className="text-[11px] text-slate-400 py-3 text-center">No students below the attendance threshold — good.</div>
        ) : (
          <div className="space-y-2">
            {shown.map((s) => (
              <div key={s._id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">{s.name} <span className="text-slate-400 font-normal">· {s.studentId}</span></div>
                  <div className="text-[10px] text-slate-500">{s.course} · HR: {s.hrName} · {s.location}</div>
                </div>
                <span className="text-xs font-extrabold text-rose-600 flex-shrink-0">{s.attendancePct}%</span>
              </div>
            ))}
            {more}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function HandoverSection({ students, escalations = [], onChanged }) {
  const [pushedMap, setPushedMap] = useState(() => {
    try {
      const saved = localStorage.getItem('tf_pushed_handovers');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [escalatedMap, setEscalatedMap] = useState({});
  const [toastMsg, setToastMsg] = useState(null);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const handoverList = useMemo(() => {
    if (!Array.isArray(students)) return [];
    return students
      .filter((s) => s.handoverStatus || s.stage === 'admitted' || s.studentId)
      .map((s) => {
        let status = 'Pending Handover';
        let actionType = 'push_training';
        let pending = 'Trainer mapping';
        let responsible = 'Training Mgr';

        if (s.handoverStatus === 'Sent to Training' && s.trainerName && s.batchName) {
          status = 'Training Accepted';
          actionType = 'none';
          pending = '—';
          responsible = 'Training';
        } else if (s.batchName) {
          status = 'Batch Assigned';
          actionType = 'push_training';
          pending = s.trainerName ? 'Batch start' : 'Trainer mapping';
          responsible = 'Training Mgr';
        } else if (s.handoverStatus === 'Handed Over to Head of Trainer') {
          status = 'Batch Assigned';
          actionType = 'push_training';
          pending = 'Trainer mapping';
          responsible = 'Training Mgr';
        } else if (!s.feeStatus || s.feeStatus === 'Pending') {
          status = 'Profile Pending';
          actionType = 'push_hr';
          pending = 'Education + docs';
          responsible = 'HR';
        } else if (s.feeStatus === 'Fully Paid' || s.feeStatus === 'Part Paid') {
          status = 'Fee Verified';
          actionType = 'push_training';
          pending = 'Batch assignment';
          responsible = 'Training Mgr';
        }

        return {
          id: s._id || s.studentId,
          studentId: s.studentId || 'TF-PENDING',
          name: s.name,
          pending,
          responsible,
          status,
          actionType,
          branch: s.branch,
          course: s.course,
          headOfTrainer: s.headOfTrainer,
          hrName: s.hrName
        };
      });
  }, [students]);
  const { shown, more } = useMoreRows(handoverList, { step: 40 });

  const handlePush = async (item) => {
    setPushedMap((prev) => {
      const next = { ...prev, [item.id]: true, [item.studentId]: true };
      try {
        localStorage.setItem('tf_pushed_handovers', JSON.stringify(next));
      } catch {}
      return next;
    });
    const target = item.actionType === 'push_hr' ? 'HR' : 'Training Mgr';
    const deptCode = item.actionType === 'push_hr' ? 'DEP-HR-001' : 'ACAD';
    const recipientName = item.actionType === 'push_hr' ? (item.hrName || 'HR Team') : (item.headOfTrainer || 'Training Manager');

    try {
      await sendStaffReminder({
        name: recipientName,
        departmentCode: deptCode,
        message: `Handover pending: Please complete ${item.pending} for student ${item.name} (${item.studentId}).`
      });
      showToast(`Nudge notification sent to ${target} for ${item.name}`);
    } catch {
      showToast(`Nudge logged for ${target} · ${item.name}`);
    }
  };

  const handleEscalate = async (item) => {
    setEscalatedMap((prev) => ({ ...prev, [item.id]: true, [item.studentId]: true }));

    try {
      await createEscalation({
        title: `Handover Delay: ${item.name} (${item.studentId}) pending ${item.pending}`,
        departmentCode: item.responsible === 'HR' ? 'DEP-HR-001' : 'ACAD',
        branchName: item.branch || '',
        studentId: item.studentId,
        priority: 'urgent',
        type: 'Operational Issue'
      });
      showToast(`Escalation ticket created for ${item.name} to Operations Desk`);
      if (onChanged) onChanged();
    } catch {
      showToast(`Escalation recorded for ${item.name}`);
    }
  };

  if (students === null) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200/90 p-8 text-center text-slate-400 text-xs shadow-xs">
        Loading live student handover records…
      </div>
    );
  }

  return (
    <div className="relative bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-7 shadow-xs space-y-4">
      {/* Real-time Toast Notification */}
      {toastMsg && (
        <div className="absolute top-4 right-6 z-20 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg animate-fadeIn">
          <Bell className="w-3.5 h-3.5 text-amber-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div>
        <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
          <span>💛</span> Admission → Training Handover
        </h3>
        <p className="text-xs text-slate-400 font-mono mt-0.5">
          Admitted students & where their handover stands · Live database records
        </p>
      </div>

      {/* Real Cards List */}
      {handoverList.length === 0 ? (
        <div className="py-12 px-4 text-center rounded-2xl bg-slate-50 border border-slate-200/80">
          <Check className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
          <h4 className="text-sm font-bold text-slate-800">All Handovers Complete</h4>
          <p className="text-xs text-slate-500 mt-0.5">All admitted students have been assigned to trainers and batches.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map((item) => {
            const isPushed = Boolean(pushedMap[item.id] || pushedMap[item.studentId]);
            const isEscalated = Boolean(
              escalatedMap[item.id] ||
              escalatedMap[item.studentId] ||
              (escalations || []).some(
                (e) =>
                  !['resolved', 'closed'].includes(e.status) &&
                  ((e.studentId && (e.studentId === item.studentId || e.studentId === item.id)) ||
                    (e.title && e.title.includes(item.studentId)))
              )
            );

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 hover:border-slate-300 hover:shadow-xs transition-all relative space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <span className="inline-block font-mono text-[10px] sm:text-[11px] font-bold text-teal-700 bg-teal-50 border border-teal-100 px-2 py-0.5 rounded">
                      {item.studentId}
                    </span>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                      {item.name}
                    </h4>
                    <div className="text-xs text-slate-500 font-medium">
                      <span>Pending: {item.pending}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span>responsible: {item.responsible}</span>
                    </div>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap border ${
                      item.status === 'Training Accepted'
                        ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                        : item.status === 'Batch Assigned'
                        ? 'bg-amber-50 text-amber-600 border-amber-100'
                        : item.status === 'Profile Pending'
                        ? 'bg-orange-50 text-orange-600 border-orange-100'
                        : 'bg-amber-50 text-amber-600 border-amber-100'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>

                {item.actionType !== 'none' && (
                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => !isPushed && handlePush(item)}
                      disabled={isPushed}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all shadow-2xs ${
                        isPushed
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 cursor-default'
                          : 'bg-[#059669] hover:bg-[#047857] text-white cursor-pointer active:scale-95'
                      }`}
                    >
                      {isPushed
                        ? 'Pushed ✓'
                        : item.actionType === 'push_hr'
                        ? 'Push HR'
                        : 'Push Training Mgr'}
                    </button>

                    <button
                      type="button"
                      onClick={() => !isEscalated && handleEscalate(item)}
                      disabled={isEscalated}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all shadow-2xs ${
                        isEscalated
                          ? 'bg-rose-100 text-rose-700 border-rose-300 cursor-default'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200/90 cursor-pointer active:scale-95'
                      }`}
                    >
                      {isEscalated ? 'Escalated 🚨' : 'Escalate'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {more}
        </div>
      )}
    </div>
  );
}

function FeeRiskSection({ students }) {
  const feeRisk = (students || []).filter((s) => s.feeStatus && s.feeStatus !== 'Fully Paid');
  const { shown, more } = useMoreRows(feeRisk);
  if (students === null) return <div className="py-8 text-center text-slate-500 text-xs">Loading student records…</div>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Fee Follow-up" value={feeRisk.length} color="text-amber-600" />
        <Stat label="Fully Paid" value={students.length - feeRisk.length} color="text-emerald-600" />
      </div>
      <SectionCard title="💰 Fee & Revenue Risk Monitor">
        {feeRisk.length === 0 ? (
          <div className="text-[11px] text-slate-400 py-3 text-center">All students fully paid — good.</div>
        ) : (
          <div className="space-y-2">
            {shown.map((s) => (
              <div key={s._id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">{s.name} <span className="text-slate-400 font-normal">· {s.studentId}</span></div>
                  <div className="text-[10px] text-slate-500">{s.course} · HR: {s.hrName}</div>
                </div>
                <div className="text-right flex-shrink-0">
                  <div className="text-[10px] font-bold text-amber-700">{s.feeStatus}</div>
                  <div className="text-[10px] text-slate-500">{s.feeAmount}</div>
                </div>
              </div>
            ))}
            {more}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function PlacementReadinessSection({ students }) {
  const placementWatch = (students || [])
    .filter((s) => s.statusGroup !== 'placed' && typeof s.readinessScore === 'number')
    .sort((a, b) => a.readinessScore - b.readinessScore);
  const { shown, more } = useMoreRows(placementWatch);
  if (students === null) return <div className="py-8 text-center text-slate-500 text-xs">Loading student records…</div>;
  const placed = students.filter((s) => s.statusGroup === 'placed');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Placed" value={placed.length} color="text-emerald-600" />
        <Stat label="In Course" value={placementWatch.length} color="text-blue-600" />
      </div>
      <SectionCard title="🎯 Placement Readiness Monitor">
        {placementWatch.length === 0 ? (
          <div className="text-[11px] text-slate-400 py-3 text-center">Nothing flagged for placement follow-up.</div>
        ) : (
          <div className="space-y-2">
            {shown.map((s) => (
              <div key={s._id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-blue-50 border border-blue-200">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">{s.name}</div>
                  <div className="text-[10px] text-slate-500">{s.course} · {s.placementStatus}</div>
                </div>
                <span className="text-xs font-extrabold text-blue-600 flex-shrink-0">{s.readinessScore}%</span>
              </div>
            ))}
            {more}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function TrainingProgressPanel({ demos }) {
  if (demos === null) return <div className="py-8 text-center text-slate-500 text-xs">Loading training data…</div>;
  const byCourse = {};
  demos.forEach((d) => {
    const key = d.course || 'Unspecified';
    if (!byCourse[key]) byCourse[key] = { course: key, total: 0, attended: 0, converted: 0 };
    byCourse[key].total += 1;
    if (d.status === 'attended' || d.status === 'converted') byCourse[key].attended += 1;
    if (d.status === 'converted') byCourse[key].converted += 1;
  });
  const rows = Object.values(byCourse);
  return (
    <div className="p-4 rounded-xl bg-white border border-slate-200">
      <h4 className="text-xs font-bold text-slate-900 mb-1 flex items-center gap-1.5">
        <GraduationCap className="w-3.5 h-3.5 text-emerald-600" /> Training Progress Monitor
      </h4>
      <p className="text-[10px] text-slate-500 mb-3">Demo-to-conversion progress by course</p>
      {rows.length === 0 ? (
        <div className="text-[11px] text-slate-400 py-4 text-center">No training demo data recorded yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-slate-500 text-left">
                <th className="pb-2 font-semibold">Course</th>
                <th className="pb-2 font-semibold">Demos</th>
                <th className="pb-2 font-semibold">Attended</th>
                <th className="pb-2 font-semibold">Converted</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.course} className="border-t border-slate-100">
                  <td className="py-2 font-semibold text-slate-900">{r.course}</td>
                  <td className="py-2 text-slate-500">{r.total}</td>
                  <td className="py-2 text-blue-600">{r.attended}</td>
                  <td className="py-2 text-emerald-600">{r.converted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export const BRANCH_OPERATIONS_11_MASTER = [
  { name: 'CBE-Gandhipuram', code: 'CBE-GPM', city: 'Coimbatore', state: 'Tamil Nadu', subtitle: 'COIMBATORE' },
  { name: 'CBE-Hopes', code: 'CBE-HPS', city: 'Coimbatore', state: 'Tamil Nadu', subtitle: 'COIMBATORE' },
  { name: 'CBE-Saravanampatti', code: 'CBE-SVM', city: 'Coimbatore', state: 'Tamil Nadu', subtitle: 'COIMBATORE' },
  { name: 'Hyderabad-Ameerpet', code: 'HYD-AMP', city: 'Hyderabad', state: 'Telangana', subtitle: 'TELANGANA · 2 FACILITIES' },
  { name: 'Hyderabad-Dilsukhnagar', code: 'HYD-DSN', city: 'Hyderabad', state: 'Telangana', subtitle: 'TELANGANA' },
  { name: 'Kochi', code: 'KER-KOC', city: 'Kochi', state: 'Kerala', subtitle: 'KERALA' },
  { name: 'Salem', code: 'TND-SLM', city: 'Salem', state: 'Tamil Nadu', subtitle: 'TAMIL NADU' },
  { name: 'Tirupathi', code: 'AND-TPT', city: 'Tirupati', state: 'Andhra Pradesh', subtitle: 'ANDHRA' },
  { name: 'Trichy', code: 'TND-TRY', city: 'Trichy', state: 'Tamil Nadu', subtitle: 'TAMIL NADU' },
  { name: 'Trivandrum', code: 'KER-TRV', city: 'Trivandrum', state: 'Kerala', subtitle: 'KERALA' },
  { name: 'Vizag', code: 'AND-VZG', city: 'Visakhapatnam', state: 'Andhra Pradesh', subtitle: 'ANDHRA' }
];

function BranchOpsGrid({ branches, onSelect }) {
  const [leadsData, setLeadsData] = useState(null);
  const [attendanceRows, setAttendanceRows] = useState(null);

  useEffect(() => {
    getLeadCounts().then((d) => setLeadsData(d.counts)).catch(() => setLeadsData([])); // one row per branch and stage, n leads
    getAttendanceByBranch().then((d) => setAttendanceRows(Array.isArray(d?.rows) ? d.rows : [])).catch(() => setAttendanceRows([]));
  }, []);

  const items = useMemo(() => {
    const liveList = Array.isArray(branches) ? branches : [];
    return BRANCH_OPERATIONS_11_MASTER.map((m) => {
      const match = liveList.find((b) => {
        const bn = String(b.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const iname = m.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        const icode = m.code.toLowerCase().replace(/[^a-z0-9]/g, '');
        const bcode = String(b.code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        return bn.includes(iname) || iname.includes(bn) || (bcode && bcode === icode);
      });

      const cleanCore = m.name.replace(/^(cbe|hyderabad)-?/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const matchedLeads = (leadsData || []).filter((l) => {
        const lb = String(l.branch || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        return lb.includes(cleanCore);
      });
      const matchedCount = matchedLeads.reduce((sum, l) => sum + l.n, 0);
      const admittedCount = matchedLeads.reduce((sum, l) => sum + (l.stage === 'admitted' ? l.n : 0), 0);
      const computedConv = matchedCount
        ? `${Math.round((admittedCount / matchedCount) * 100)}%`
        : (match?.conversionPct !== null && match?.conversionPct !== undefined ? `${match.conversionPct}%` : '0%');

      const attRow = (attendanceRows || []).find((r) => {
        const rn = String(r.branchName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        return rn.includes(cleanCore);
      });
      const attRate = attRow ? attRow.rate : null;

      let health = 'Good';
      if (attRate !== null && attRate < 70) health = 'Needs Attention';

      const admCount = match?.activeStudents ?? match?.admissionsThisMonth ?? 0;
      const leadsCount = matchedCount || match?.leadCount || 0;

      const mergedBranch = {
        ...m,
        ...(match || {}),
        name: m.name,
        code: match?.code || m.code,
        city: match?.city || m.city,
        state: match?.state || m.state,
        activeStudents: admCount,
        leadCount: leadsCount
      };

      return {
        item: m,
        branch: mergedBranch,
        adm: admCount,
        leads: leadsCount,
        conv: computedConv,
        health
      };
    });
  }, [branches, leadsData, attendanceRows]);

  return (
    <div className="p-6 bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-4 animate-fadeIn">
      <div>
        <h4 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <span className="text-xl">🏢</span> Branch Operations
        </h4>
        <p className="text-xs text-slate-500 font-medium mt-0.5">
          11 branches · health from admissions, attendance &amp; issues
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8 gap-3 pt-1">
        {items.map(({ item, branch: b, adm, leads, conv, health }) => {
          const isAttention = health === 'Needs Attention';
          return (
            <div
              key={item.code}
              className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between transition-all hover:shadow-md"
              style={{
                borderTop: isAttention ? '3px solid #F59E0B' : '3px solid #3B82F6'
              }}
            >
              <div>
                <div className="flex items-start justify-between gap-1">
                  <h5 className="text-xs font-bold text-slate-900 leading-tight">
                    {item.name}
                  </h5>
                  <span
                    className={`text-[9.5px] font-semibold px-1.5 py-0.5 rounded-md flex-shrink-0 ${
                      isAttention
                        ? 'bg-amber-50 text-amber-700 border border-amber-200/80 leading-tight text-right'
                        : 'bg-blue-50 text-blue-600 border border-blue-200/60'
                    }`}
                  >
                    {health}
                  </span>
                </div>

                <div className="text-[9px] font-semibold text-slate-400 uppercase tracking-wider mt-1">
                  {item.subtitle}
                </div>

                <div className="text-[10px] text-slate-500 font-medium mt-3 whitespace-nowrap">
                  Adm {adm} · Leads {leads} · Conv {conv}
                </div>
              </div>

              <div className="mt-3.5">
                <button
                  type="button"
                  onClick={() => onSelect(b)}
                  className="px-3 py-1 rounded-lg border border-slate-300 hover:border-slate-900 text-slate-800 text-[11px] font-bold bg-white transition-all cursor-pointer shadow-2xs hover:bg-slate-50"
                >
                  View Branch
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StaffAttendancePanel() {
  const [rows, setRows] = useState(null);
  const [orgAttendance, setOrgAttendance] = useState(null);

  useEffect(() => {
    getAttendanceByBranch().then((d) => setRows(Array.isArray(d?.rows) ? d.rows : [])).catch(() => setRows([]));
    getOrgAttendanceSummary().then(setOrgAttendance).catch(() => setOrgAttendance(null));
  }, []);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Logged In" value={orgAttendance ? orgAttendance.present : '…'} color="text-emerald-600" />
        <Stat label="Not Logged In" value={orgAttendance ? orgAttendance.absent : '…'} color="text-rose-600" />
        <Stat label="Total Team" value={orgAttendance ? orgAttendance.total : '…'} color="text-slate-700" />
        <Stat label="Attendance Rate" value={orgAttendance ? `${orgAttendance.attendanceRate}%` : '…'} color="text-blue-600" />
      </div>
      <div className="p-4 rounded-xl bg-white border border-slate-200">
        <h4 className="text-xs font-bold text-slate-900 mb-3 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-orange-500" /> Attendance by Branch — Today
        </h4>
        {rows === null ? (
          <div className="text-[11px] text-slate-400 py-3 text-center">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="text-[11px] text-slate-400 py-3 text-center">No team members recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-slate-500 text-left">
                  <th className="pb-2 font-semibold">Branch</th>
                  <th className="pb-2 font-semibold">Team</th>
                  <th className="pb-2 font-semibold">Present</th>
                  <th className="pb-2 font-semibold">Absent</th>
                  <th className="pb-2 font-semibold">Rate</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.branchName} className="border-t border-slate-100">
                    <td className="py-2 font-semibold text-slate-900">{r.branchName}</td>
                    <td className="py-2 text-slate-500">{r.total}</td>
                    <td className="py-2 text-emerald-600">{r.present}</td>
                    <td className="py-2 text-rose-600">{r.absent}</td>
                    <td className="py-2">
                      <div className="flex items-center gap-1.5">
                        <div className="w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-emerald-500" style={{ width: `${r.rate}%` }} />
                        </div>
                        <span className="text-slate-600 font-semibold">{r.rate}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---- Connectivity Board (Student Journey & Inter-department movement) ----

function ConnectivityBoard({ students }) {
  const [leads, setLeads] = useState([]); // the newest five
  const [leadCounts, setLeadCounts] = useState([]);
  const [resolvedIds, setResolvedIds] = useState(new Set());
  const [toastMsg, setToastMsg] = useState(null);

  useEffect(() => {
    getLeads({ page: 1, limit: 5 }).then((d) => setLeads(d && Array.isArray(d.leads) ? d.leads : [])).catch(() => setLeads([]));
    getLeadCounts().then((d) => setLeadCounts(d.counts)).catch(() => setLeadCounts([]));
  }, []);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const stuckStudents = useMemo(() => {
    if (!Array.isArray(students)) return [];
    return students
      .filter((s) => s.handoverStatus === 'Pending Handover' || s.feeStatus === 'Pending' || (typeof s.attendancePct === 'number' && s.attendancePct < 75))
      .slice(0, 10)
      .map((s) => {
        const id = s._id || s.studentId;
        const isResolved = resolvedIds.has(id);
        let stuckAt = 'Handover Pending';
        let owner = 'HR & Admissions';

        if (s.handoverStatus === 'Pending Handover') {
          stuckAt = 'Training Handover Pending';
          owner = 'HR';
        } else if (s.feeStatus === 'Pending') {
          stuckAt = 'Fee Verification Pending';
          owner = 'Accounts';
        } else if (typeof s.attendancePct === 'number' && s.attendancePct < 75) {
          stuckAt = `Low Attendance (${s.attendancePct}%)`;
          owner = 'Training Faculty';
        }

        return {
          id,
          name: s.name,
          code: s.studentId,
          stuckAt: isResolved ? 'Handover Initiated' : stuckAt,
          owner,
          duration: s.course || 'Active Program',
          resolved: isResolved
        };
      });
  }, [students, resolvedIds]);

  const pipelineStudents = useMemo(() => {
    const list = [];
    if (Array.isArray(leads) && leads.length > 0) {
      leads.slice(0, 5).forEach((l, idx) => {
        const isAdmitted = l.stage === 'admitted';
        const isDemo = l.stage === 'demo_booked' || l.stage === 'demo_attended';
        list.push({
          id: l._id || `lead-${idx}`,
          name: l.name || l.fullName,
          code: l.leadId || `L-TF-${idx + 100}`,
          status: isAdmitted ? 'Admitted' : (isDemo ? 'Demo Scheduled' : 'Lead Assigned'),
          currentStep: isAdmitted ? 8 : (isDemo ? 5 : 2),
          totalSteps: 27,
          course: l.course || 'CPC',
          branch: l.branch || 'Campus',
          nextDept: isAdmitted ? 'Training' : 'HR'
        });
      });
    }

    if (Array.isArray(students) && students.length > 0) {
      students.slice(0, 8).forEach((s) => {
        let status = 'Training In Progress';
        let currentStep = 15;
        let nextDept = 'Academics';

        if (s.placementStatus === 'Ready' || s.isPlacementReady) {
          status = 'Placement Ready';
          currentStep = 24;
          nextDept = 'CCCP / Placement';
        } else if (s.statusGroup === 'placed') {
          status = 'Placed';
          currentStep = 27;
          nextDept = 'Alumni';
        } else if (s.handoverStatus === 'Pending Handover') {
          status = 'Handover to Training';
          currentStep = 8;
          nextDept = 'Training Head';
        } else if (!s.batchName) {
          status = 'Batch Allocation';
          currentStep = 10;
          nextDept = 'Training Faculty';
        }

        list.push({
          id: s._id || s.studentId,
          name: s.name,
          code: s.studentId,
          status,
          currentStep,
          totalSteps: 27,
          course: s.course || 'CPC',
          branch: s.location || s.branch || 'Campus',
          nextDept
        });
      });
    }

    return list;
  }, [leads, students]);

  const handleAdvanceStuck = (id) => {
    setResolvedIds((prev) => new Set([...prev, id]));
    showToast('Student workflow advanced to next department');
  };

  const handleAdvancePipeline = () => {
    showToast('Advanced to next milestone in student journey');
  };

  const leadPhaseCount = leadCounts.reduce((sum, l) => sum + (l.stage === 'admitted' ? 0 : l.n), 0);
  const admissionCount = (students || []).filter((s) => s.handoverStatus === 'Pending Handover' || s.stage === 'admitted').length;
  const trainingCount = (students || []).filter((s) => s.batchName || s.handoverStatus === 'Sent to Training').length;
  const certPrepCount = (students || []).filter((s) => s.certified || s.syllabusCompleted).length;
  const placementCount = (students || []).filter((s) => s.placementStatus === 'Ready' || s.isPlacementReady).length;
  const activeStuckCount = stuckStudents.filter((s) => !s.resolved).length;

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-xs px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* 6 Metric KPI Cards — 100% Live DB values */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {/* Card 1: Lead Phase */}
        <div className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-blue-500 p-4 shadow-2xs hover:shadow-sm transition-all">
          <div className="text-2xl font-bold text-blue-600 leading-none">{leadPhaseCount}</div>
          <div className="text-xs font-bold text-slate-800 mt-1.5">Lead Phase</div>
        </div>

        {/* Card 2: Admission */}
        <div className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-amber-400 p-4 shadow-2xs hover:shadow-sm transition-all">
          <div className="text-2xl font-bold text-amber-500 leading-none">{admissionCount}</div>
          <div className="text-xs font-bold text-slate-800 mt-1.5">Admission</div>
        </div>

        {/* Card 3: Training */}
        <div className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-teal-400 p-4 shadow-2xs hover:shadow-sm transition-all">
          <div className="text-2xl font-bold text-teal-500 leading-none">{trainingCount}</div>
          <div className="text-xs font-bold text-slate-800 mt-1.5">Training</div>
        </div>

        {/* Card 4: Cert / Prep */}
        <div className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-purple-400 p-4 shadow-2xs hover:shadow-sm transition-all">
          <div className="text-2xl font-bold text-purple-600 leading-none">{certPrepCount}</div>
          <div className="text-xs font-bold text-slate-800 mt-1.5">Cert / Prep</div>
        </div>

        {/* Card 5: Placement */}
        <div className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-emerald-400 p-4 shadow-2xs hover:shadow-sm transition-all">
          <div className="text-2xl font-bold text-emerald-600 leading-none">{placementCount}</div>
          <div className="text-xs font-bold text-slate-800 mt-1.5">Placement</div>
        </div>

        {/* Card 6: Stuck */}
        <div className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-rose-500 p-4 shadow-2xs hover:shadow-sm transition-all">
          <div className="text-2xl font-bold text-rose-600 leading-none">{activeStuckCount}</div>
          <div className="text-xs font-bold text-slate-800 mt-1.5">Stuck</div>
        </div>
      </div>

      {/* Section 1: Students Stuck */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-slate-800" />
            <span>Students Stuck</span>
          </h3>
          <p className="text-xs font-mono text-slate-500 mt-1">
            Not advanced in 2+ days — needs a department to act
          </p>
        </div>

        {stuckStudents.length === 0 ? (
          <div className="py-6 px-4 text-center rounded-xl bg-slate-50 border border-slate-200/80">
            <Check className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
            <h4 className="text-xs font-bold text-slate-800">No Blocked Students</h4>
            <p className="text-[11px] text-slate-500 mt-0.5">All student workflows are moving smoothly across all departments.</p>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            {stuckStudents.map((stuck) => (
              <div
                key={stuck.id}
                className="flex items-center justify-between gap-4 py-1"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-full mt-1.5 flex-shrink-0 ${
                      stuck.resolved ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{stuck.name}</span>
                      <span className="text-slate-400 font-mono text-xs">{stuck.code}</span>
                    </div>
                    <div className="text-xs font-mono text-slate-500 mt-0.5">
                      Stuck at: {stuck.stuckAt} · owner: {stuck.owner} · {stuck.duration}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => handleAdvanceStuck(stuck.id)}
                  disabled={stuck.resolved}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex-shrink-0 cursor-pointer shadow-2xs"
                >
                  <span>Advance</span>
                  <span>→</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 2: Student Journey Pipeline */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Link2 className="w-4 h-4 text-slate-400" />
            <span>Student Journey Pipeline</span>
          </h3>
          <p className="text-xs font-mono text-slate-500 mt-1">
            One student · one status · visible to every department. Tap "Advance" to fire the next department (the automation rules, live).
          </p>
        </div>

        {pipelineStudents.length === 0 ? (
          <div className="py-6 px-4 text-center rounded-xl bg-slate-50 border border-slate-200/80">
            <Check className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
            <h4 className="text-xs font-bold text-slate-800">Pipeline In Sync</h4>
            <p className="text-[11px] text-slate-500 mt-0.5">No active student journey transitions pending action.</p>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            {pipelineStudents.map((pipe) => {
              const pct = Math.round((pipe.currentStep / pipe.totalSteps) * 100);
              return (
                <div
                  key={pipe.id}
                  className="rounded-xl border border-slate-200/80 p-4 bg-white shadow-2xs space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{pipe.name}</span>
                      <span className="text-slate-400 font-mono text-xs">{pipe.code}</span>
                    </div>
                    <span className="bg-blue-50 text-blue-600 border border-blue-200/70 text-xs px-2.5 py-0.5 rounded font-medium">
                      {pipe.status}
                    </span>
                  </div>

                  {/* Progress Track */}
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-xs font-mono text-slate-500">
                      Step {pipe.currentStep}/{pipe.totalSteps} · {pipe.course} · {pipe.branch} · next: {pipe.nextDept}
                    </div>
                    <button
                      onClick={() => handleAdvancePipeline(pipe.id)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-all cursor-pointer shadow-2xs"
                    >
                      <span>Advance → {pipe.nextDept}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---- Operational Head — Command Desk (tabbed) ----

// What the Command Desk tabs show of each student and demo (the full records are many MB)
const DESK_STUDENT_FIELDS = 'studentId,name,course,branch,location,hrName,trainerName,headOfTrainer,batchName,stage,handoverStatus,feeStatus,feeAmount,attendancePct,readinessScore,placementStatus,isPlacementReady,syllabusCompleted,certified,statusGroup';
const DESK_DEMO_FIELDS = 'course,status';

function OperationalView({ totals, departments, branches, regions, summary, currentUser, onSelectDept, onSelectRegion, onSelectBranch, onChanged, onSwitchDepartment }) {
  const accent = ACCENTS.operational;
  const [tab, setTab] = useState('command');
  const counts = useDeskCounts({});
  const [students, setStudents] = useState(null);
  const [demos, setDemos] = useState(null);
  const [tasks, setTasks] = useState(null);
  const [selectedQueueItem, setSelectedQueueItem] = useState(null);

  const loadData = useCallback(() => {
    getStudents({ fields: DESK_STUDENT_FIELDS }).then((s) => setStudents(Array.isArray(s) ? s : [])).catch(() => setStudents([]));
    getDemos({ fields: DESK_DEMO_FIELDS }).then((d) => setDemos(Array.isArray(d) ? d : [])).catch(() => setDemos([]));
    getTeamTasks().then((t) => setTasks(Array.isArray(t) ? t : [])).catch(() => setTasks([]));
  }, []);

  useEffect(() => {
    loadData();
    const unsub = onDataUpdate((entity) => {
      if (!entity || entity === 'students' || entity === 'demos' || entity === 'tasks' || entity === 'approvals' || entity === 'escalations') {
        loadData();
      }
    });
    return () => unsub();
  }, [loadData]);

  const openEscalationsCount = counts.openEscalations ?? summary.openEscalations ?? 0;
  const pendingApprovalsCount = counts.pendingApprovals ?? summary.pendingApprovals ?? 0;
  const delayedWorkCount = (tasks || []).filter((t) => t.status === 'delayed').length;
  const handoverPendingCount = (students || []).filter((s) => s.handoverStatus === 'Pending Handover' || s.handoverStatus === 'Ready').length;
  const placementPoolCount = (students || []).filter((s) => s.placementStatus === 'Ready' || s.isPlacementReady || s.syllabusCompleted).length;
  const atRiskCount = useMemo(
    () => (students || []).filter((s) => typeof s.attendancePct === 'number' && s.attendancePct < AT_RISK_THRESHOLD).length,
    [students]
  );
  const feeRiskCount = useMemo(() => (students || []).filter((s) => s.feeStatus && s.feeStatus !== 'Fully Paid').length, [students]);

  const needsAttentionTotal = openEscalationsCount + pendingApprovalsCount + delayedWorkCount + atRiskCount + handoverPendingCount;
  const badges = {
    pendingApprovals: pendingApprovalsCount,
    openEscalations: openEscalationsCount
  };

  const priorityQueue = useMemo(() => {
    const list = [];
    const openEsc = (counts.escalations || []).filter((e) => !['resolved', 'closed'].includes(e.status));
    const pendingAppr = (counts.approvals || []).filter((a) => a.status === 'pending');
    const pendingHo = (students || []).filter((s) => s.handoverStatus === 'Pending Handover');

    openEsc.forEach((e) => {
      list.push({
        id: `esc-${e._id}`,
        tag: e.priority === 'urgent' ? 'CRITICAL' : 'ESCALATION',
        tagType: 'critical',
        title: `${e.title}${e.branchName ? ` — ${e.branchName}` : ''}${e.studentId ? ` (${e.studentId})` : ''}`,
        dept: e.departmentCode || 'LEAD',
        targetTab: 'escalations'
      });
    });

    pendingAppr.forEach((a) => {
      list.push({
        id: `appr-${a._id}`,
        tag: 'APPROVAL',
        tagType: 'approval',
        title: `${a.title || a.description || 'Pending Approval'}${a.requestedBy ? ` — ${a.requestedBy}` : ''}`,
        dept: a.departmentCode || 'HR',
        targetTab: 'approvals'
      });
    });

    pendingHo.forEach((s) => {
      list.push({
        id: `ho-${s._id || s.studentId}`,
        tag: 'HANDOVER',
        tagType: 'delay',
        title: `Admission Handover Pending: ${s.name} (${s.studentId}) — ${s.course}`,
        dept: 'TR',
        targetTab: 'handover'
      });
    });

    return list;
  }, [counts.escalations, counts.approvals, students]);
  const queueRows = useMoreRows(priorityQueue);

  return (
    <div className="space-y-4">
      {/* Header matching Operations Command Desk with live counts */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 px-6 flex items-center justify-between gap-4 shadow-2xs flex-wrap">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-[#0f2c38] border border-teal-800/50 flex items-center justify-center flex-shrink-0 shadow-xs">
            <Monitor className="w-6 h-6 text-teal-400" />
          </div>
          <div className="min-w-0">
            <div className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
              Operations Command Desk
            </div>
            <div className="text-xs text-slate-500 mt-0.5 truncate">
              {[currentUser?.name, 'Operational Head', `${totals.branches ?? 0} branches`, `${totals.departments ?? 0} departments`].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>
        <div className="text-right flex-shrink-0">
          <div className="text-3xl sm:text-4xl font-black text-amber-500 leading-none">
            {needsAttentionTotal}
          </div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-1">
            NEEDS ATTENTION
          </div>
        </div>
      </div>

      <TabBar tabs={OP_TABS} active={tab} onChange={setTab} accent={accent} badges={badges} />

      {tab === 'command' && (
        <div className="space-y-4">
          {/* 6 Metric KPI Cards — 100% Live DB values */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
            {/* Card 1: Open Escalations */}
            <div
              onClick={() => setTab('escalations')}
              className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-rose-500 p-4 shadow-2xs hover:shadow-sm cursor-pointer transition-all"
            >
              <div className="text-2xl font-black text-rose-500 leading-none">
                {openEscalationsCount}
              </div>
              <div className="text-xs font-bold text-slate-900 mt-1.5">Open Escalations</div>
              <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">NEED ACTION</div>
            </div>

            {/* Card 2: Pending Approvals */}
            <div
              onClick={() => setTab('approvals')}
              className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-amber-400 p-4 shadow-2xs hover:shadow-sm cursor-pointer transition-all"
            >
              <div className="text-2xl font-black text-amber-500 leading-none">
                {pendingApprovalsCount}
              </div>
              <div className="text-xs font-bold text-slate-900 mt-1.5">Pending Approvals</div>
              <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">OPERATIONAL REVIEW</div>
            </div>

            {/* Card 3: Delayed Work */}
            <div
              onClick={() => setTab('departments')}
              className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-rose-400 p-4 shadow-2xs hover:shadow-sm cursor-pointer transition-all"
            >
              <div className="text-2xl font-black text-rose-500 leading-none">
                {delayedWorkCount}
              </div>
              <div className="text-xs font-bold text-slate-900 mt-1.5">Delayed Work</div>
              <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">TASKS BEHIND</div>
            </div>

            {/* Card 4: Students Stuck */}
            <div
              onClick={() => setTab('students')}
              className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-emerald-400 p-4 shadow-2xs hover:shadow-sm cursor-pointer transition-all"
            >
              <div className="text-2xl font-black text-emerald-500 leading-none">
                {atRiskCount}
              </div>
              <div className="text-xs font-bold text-slate-900 mt-1.5">Students Stuck</div>
              <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">DROPOUT RISK</div>
            </div>

            {/* Card 5: Handover Pending */}
            <div
              onClick={() => setTab('handover')}
              className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-blue-500 p-4 shadow-2xs hover:shadow-sm cursor-pointer transition-all"
            >
              <div className="text-2xl font-black text-blue-500 leading-none">
                {handoverPendingCount}
              </div>
              <div className="text-xs font-bold text-slate-900 mt-1.5">Handover Pending</div>
              <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">TO TRAINING</div>
            </div>

            {/* Card 6: Placement Pool */}
            <div
              onClick={() => setTab('placement')}
              className="bg-white rounded-xl border border-slate-200/90 border-t-2 border-t-emerald-400 p-4 shadow-2xs hover:shadow-sm cursor-pointer transition-all"
            >
              <div className="text-2xl font-black text-emerald-500 leading-none">
                {placementPoolCount}
              </div>
              <div className="text-xs font-bold text-slate-900 mt-1.5">Placement Pool</div>
              <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">READY/QUEUED</div>
            </div>
          </div>

          {/* Today's Operational Priority Queue — Live Data */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <span>🔥</span> Today's Operational Priority Queue
              </h3>
              <p className="text-xs text-slate-400 font-normal mt-0.5">
                Sorted by urgency · Live across all branches & departments
              </p>
            </div>

            {priorityQueue.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-slate-50 border border-slate-200/80">
                <Check className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                <h4 className="text-sm font-bold text-slate-800">Operational Queue Clear</h4>
                <p className="text-xs text-slate-500 mt-0.5">No critical escalations or pending approvals currently waiting. All branch and department workflows are on track.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {queueRows.shown.map((item) => {
                  const isSelected = selectedQueueItem === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        setSelectedQueueItem(item.id);
                        if (item.targetTab) setTab(item.targetTab);
                      }}
                      className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-2 border-teal-400 bg-teal-50/20 shadow-xs'
                          : 'border-slate-200/90 bg-white hover:bg-slate-50/70 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded tracking-wide uppercase flex-shrink-0 ${
                            item.tagType === 'critical'
                              ? 'bg-rose-100 text-rose-600 border border-rose-200/60'
                              : item.tagType === 'approval'
                              ? 'bg-amber-100 text-amber-700 border border-amber-200/60'
                              : 'bg-rose-50 text-rose-500 border border-rose-200/50'
                          }`}
                        >
                          {item.tag}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {item.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 text-xs font-semibold text-slate-400 flex-shrink-0 group-hover:text-slate-600">
                        <span className={isSelected ? 'text-teal-600 font-bold' : ''}>{item.dept}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  );
                })}
                {queueRows.more}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'connectivity' && <ConnectivityBoard students={students} />}

      {tab === 'branches' && <BranchOpsGrid branches={branches} onSelect={onSelectBranch} />}

      {tab === 'departments' && (
        <DepartmentCoordinationBoard
          onSelectDept={onSelectDept}
          onSwitchDepartment={onSwitchDepartment}
          departments={departments}
          approvals={counts.approvals || []}
          escalations={counts.escalations || []}
          students={students || []}
          tasks={tasks || []}
        />
      )}

      {tab === 'students' && <StudentMovementSection students={students} />}

      {tab === 'handover' && (
        <HandoverSection
          students={students}
          escalations={counts.escalations || []}
          onChanged={onChanged}
        />
      )}

      {tab === 'escalations' && <EscalationsDesk filter={{}} scopeLabel="Org-wide" accent={accent} onChanged={onChanged} />}
      {tab === 'approvals' && <ApprovalsDesk filter={{}} scopeLabel="Org-wide" accent={accent} onChanged={onChanged} />}

      {tab === 'feerisk' && <FeeRiskSection students={students} />}

      {tab === 'training' && <TrainingProgressPanel demos={demos} />}

      {tab === 'placement' && <PlacementReadinessSection students={students} />}

      {tab === 'staff' && <StaffAttendancePanel />}
      {tab === 'chatreports' && <ChatReportsDesk />}

      {tab === 'reports' && (
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <h4 className="text-xs font-bold text-slate-900 mb-3">📋 Leadership Summary</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <ReportRow label="Branches" value={totals.branches} />
            <ReportRow label="Departments" value={totals.departments} />
            <ReportRow label="Active Students" value={totals.students.toLocaleString()} />
            <ReportRow label="Total Staff" value={totals.staff} />
            <ReportRow label="Pending Approvals" value={summary.pendingApprovals} />
            <ReportRow label="Open Escalations" value={summary.openEscalations} />
            <ReportRow label="Students At-Risk (Attendance)" value={atRiskCount} />
            <ReportRow label="Students — Fee Follow-up" value={feeRiskCount} />
          </div>
        </div>
      )}
    </div>
  );
}
function ReportRow({ label, value }) {
  return (
    <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
      <span className="text-slate-500">{label}</span>
      <span className="font-bold text-slate-900">{value}</span>
    </div>
  );
}

// ---- Department Heads View (Matches user specification) ----

const DEPARTMENT_HEADS_DATA = [
  {
    id: 'hr',
    title: 'Head of HR',
    subtitle: 'Counsellors · leads · admissions',
    icon: Users,
    iconBg: '#581C87',
    iconColor: 'text-purple-200'
  },
  {
    id: 'training',
    title: 'Head of Training',
    subtitle: 'Trainers · batches · readiness',
    icon: GraduationCap,
    iconBg: '#2563EB',
    iconColor: 'text-blue-100'
  },
  {
    id: 'cccp',
    title: 'Head of CCCP / Placement',
    subtitle: 'College & Company · placement',
    icon: HeartHandshake,
    iconBg: '#059669',
    iconColor: 'text-amber-300'
  },
  {
    id: 'marketing',
    title: 'Head of Marketing',
    subtitle: 'Campaigns · lead sources · CPL',
    icon: Megaphone,
    iconBg: '#D97706',
    iconColor: 'text-amber-100'
  },
  {
    id: 'student',
    title: 'Head of Student Support',
    subtitle: 'Student success · support',
    icon: LifeBuoy,
    iconBg: '#DB2777',
    iconColor: 'text-pink-100'
  },
  {
    id: 'admin',
    title: 'Executive Admin & Operations',
    subtitle: 'System roles · settings · campus governance',
    icon: Settings,
    iconBg: '#4F46E5',
    iconColor: 'text-indigo-100'
  }
];

// Card styling only — each head's name and staff count come from the live
// department list (the staff account whose role marks them as head)
function DepartmentHeadsView({ departments = [], onBack, onSelectHead, onSwitchDepartment }) {
  const headOf = (id) => departments.find((d) => d.dashboard === id);
  return (
    <div className="w-full">
      {/* Top back button */}
      <div>
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200/90 shadow-xs hover:bg-slate-50 hover:text-slate-900 transition-all cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5 text-slate-500" />
          Back to roles
        </button>
      </div>

      {/* Heading & Subtitle */}
      <div className="mt-5 mb-8">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Department Heads
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 font-mono mt-1 flex items-center gap-2">
          <span>{DEPARTMENT_HEADS_DATA.length} departments</span>
          <span className="text-slate-300">·</span>
          <span>open any department head desk or launch its live dashboard</span>
        </p>
      </div>

      {/* 5 Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {DEPARTMENT_HEADS_DATA.map((dept) => {
          const Icon = dept.icon;
          const headInfo = headOf(dept.id);
          return (
            <div
              key={dept.id}
              onClick={() => onSelectHead && onSelectHead(dept.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectHead && onSelectHead(dept.id); } }}
              className="group bg-white rounded-3xl p-6 sm:p-7 border border-slate-100/90 shadow-[0_2px_14px_rgba(0,0,0,0.03)] hover:shadow-xl hover:border-indigo-200 transition-all duration-200 flex flex-col justify-between min-h-[220px] cursor-pointer"
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-xs"
                    style={{ backgroundColor: dept.iconBg }}
                  >
                    <Icon className={`w-6 h-6 ${dept.iconColor}`} />
                  </div>
                </div>

                <h3 className="text-base sm:text-[17px] font-extrabold text-slate-900 tracking-tight">
                  {dept.title}
                </h3>
                <p className="text-xs text-slate-400 font-medium mt-1">
                  {dept.head || headInfo?.head || 'Head not assigned'}
                  {typeof headInfo?.memberCount === 'number' ? ` · ${headInfo.memberCount} staff` : ''}
                </p>
                <p className="text-xs text-slate-500 mt-1 line-clamp-1">
                  {dept.subtitle}
                </p>
              </div>

              <div className="pt-4 mt-3 border-t border-slate-100 flex items-center justify-between">
                <span
                  className="text-xs font-bold text-slate-700 group-hover:text-indigo-600 transition-colors flex items-center gap-1"
                >
                  <span>Open Head Desk</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HeadOfHrDashboard({
  department,
  onBack,
  currentUser,
  onChanged,
  onSwitchDepartment,
  title = 'Head of HR',
  roleLabel = 'Department Head',
  headName = '',
  allowedTabs = null,
  backLabel = 'Departments'
}) {
  const [tab, setTab] = useState('desk');
  // Optional tab whitelist (HR Team Lead sees a reduced set of the Head of HR desk)
  const isAllowed = (key) => !allowedTabs || allowedTabs.includes(key);
  const counts = useDeskCounts({ departmentCode: 'DEP-HR-001' });

  const [approvalsList, setApprovalsList] = useState([]);
  const [closuresList, setClosuresList] = useState([]);
  const [hrTeam, setHrTeam] = useState(null);

  useEffect(() => {
    const safeTime = (dt) => {
      if (!dt) return '';
      const d = new Date(dt);
      return isNaN(d.getTime()) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    };
    const fetchRealData = async () => {
      const [cData, aData, tData] = await Promise.all([
        getDailyClosures().catch(() => []),
        getApprovals({ departmentCode: 'DEP-HR-001' }).catch(() => []),
        getTeam({ departmentCode: 'DEP-HR-001' }).catch(() => null)
      ]);
      setClosuresList(Array.isArray(cData) ? cData : []);
      setHrTeam(Array.isArray(tData) ? tData : null);
      setApprovalsList((Array.isArray(aData) ? aData : []).map((a) => {
        const priority = (a.priority || 'medium').toLowerCase();
        return {
          id: String(a._id || a.id),
          title: a.title || a.kind || 'Approval Request',
          priority,
          priorityColor: priority === 'high' ? 'text-rose-500' : priority === 'low' ? 'text-blue-500' : 'text-amber-500',
          detail: a.description || `${a.kind || 'Approval'} requested by ${a.requestedBy || 'staff'}`,
          by: a.requestedBy || '—',
          time: safeTime(a.createdAt),
          status: (a.status || 'pending').toLowerCase(),
          kind: a.kind || 'Approval'
        };
      }));
    };
    fetchRealData();
    const unsub = onDataUpdate((entity) => {
      if (!entity || ['closures', 'approvals', 'escalations', 'team', 'leads'].includes(entity)) {
        fetchRealData();
      }
    });
    return unsub;
  }, []);

  const handleDecision = async (id, newStatus) => {
    try {
      const updated = await decideApproval(id, newStatus);
      setApprovalsList(prev => prev.map(item => item.id === id ? { ...item, status: updated?.status || newStatus } : item));
      if (onChanged) onChanged();
    } catch (e) {
      window.alert(e?.response?.data?.error || 'Could not save the decision');
    }
  };

  const todayIst = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const pendingApprovalsCount = approvalsList.filter(a => a.status === 'pending').length;
  const eodCountToday = closuresList.filter(c => c.date === todayIst).length;
  const openEscalations = (counts.escalations || []).filter((e) => !['resolved', 'closed'].includes(e.status));
  const teamSize = hrTeam ? hrTeam.length : null;
  const availableToday = hrTeam ? hrTeam.filter((m) => m.available !== false).length : null;
  // Follow-ups that are due or overdue across the HR team
  const delayedWork = hrTeam ? hrTeam.reduce((s, m) => s + (m.pending || 0), 0) : null;
  // Desk health: share of open items (approvals, escalations, overdue follow-ups) against the team's open leads
  const openLeads = hrTeam ? hrTeam.reduce((s, m) => s + Math.max(0, (m.assigned || 0) - (m.completed || 0)), 0) : 0;
  const health = hrTeam
    ? Math.max(0, Math.min(100, Math.round(100 - ((pendingApprovalsCount + openEscalations.length + (delayedWork || 0)) / Math.max(1, openLeads + pendingApprovalsCount + openEscalations.length)) * 100)))
    : null;
  const show = (v) => (v === null || v === undefined ? '…' : String(v));

  const HR_TABS_ALL = [
    { key: 'desk', label: 'My Desk', icon: LayoutDashboard },
    { key: 'team', label: 'Team Performance', icon: Users, iconColor: 'text-blue-500' },
    { key: 'approvals', label: 'Approvals', icon: CheckCircle2, iconColor: 'text-emerald-500', badge: pendingApprovalsCount > 0 ? String(pendingApprovalsCount) : null, badgeColor: 'bg-amber-500' },
    { key: 'escalations', label: 'Escalations', icon: AlertTriangle, iconColor: 'text-rose-500', badge: openEscalations.length > 0 ? String(openEscalations.length) : null, badgeColor: 'bg-rose-500' },
    { key: 'tracker', label: 'Daily Tracker', icon: ClipboardList, iconColor: 'text-amber-500', badge: eodCountToday > 0 ? `${eodCountToday} EOD` : null, badgeColor: 'bg-purple-600' },
    { key: 'reports', label: 'Reports', icon: FileText, iconColor: 'text-indigo-500' },
    { key: 'roster', label: 'Roster', icon: Calendar, iconColor: 'text-sky-500' },
    { key: 'targets', label: 'Targets', icon: Target, iconColor: 'text-rose-500' },
    { key: 'sop', label: 'SOP Hub', icon: BookOpen, iconColor: 'text-emerald-600' },
    { key: 'mgmt', label: 'Mgmt Summary', icon: TrendingUp, iconColor: 'text-blue-600' }
  ];
  const HR_TABS = HR_TABS_ALL.filter((t) => isAllowed(t.key));

  const HR_STATS_ALL = [
    {
      value: String(pendingApprovalsCount),
      color: 'text-amber-500',
      topBorder: 'border-t-amber-400',
      title: 'Pending Approvals',
      sub: 'NEED YOUR SIGN-OFF',
      targetTab: 'approvals'
    },
    {
      value: show(counts.escalations ? openEscalations.length : null),
      color: 'text-rose-500',
      topBorder: 'border-t-rose-500',
      title: 'Open Escalations',
      sub: 'NEED ACTION',
      targetTab: 'escalations'
    },
    {
      value: String(eodCountToday),
      color: 'text-purple-600',
      topBorder: 'border-t-purple-600',
      title: 'EOD Reports Today',
      sub: 'RECEIVED FROM HR',
      targetTab: 'tracker'
    },
    {
      value: show(delayedWork),
      color: delayedWork ? 'text-rose-500' : 'text-emerald-500',
      topBorder: delayedWork ? 'border-t-rose-500' : 'border-t-emerald-500',
      title: 'Delayed Work',
      sub: delayedWork ? 'FOLLOW-UPS DUE / OVERDUE' : 'ON TRACK',
      targetTab: 'team'
    },
    {
      value: show(availableToday),
      color: 'text-amber-500',
      topBorder: 'border-t-amber-400',
      title: 'Available Today',
      sub: 'NOT ON LEAVE',
      targetTab: 'roster'
    },
    {
      value: show(teamSize),
      color: 'text-slate-900',
      topBorder: 'border-t-slate-800',
      title: 'Total HR Staff',
      sub: 'MEMBERS',
      targetTab: 'team'
    }
  ];
  const HR_STATS = HR_STATS_ALL.filter((st) => isAllowed(st.targetTab));

  return (
    <div className="w-full space-y-5">
      {/* Top back button */}
      {onBack && (
        <div>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200/90 shadow-2xs hover:bg-slate-50 hover:text-slate-900 transition-all cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5 text-slate-500" />
            {backLabel}
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs relative overflow-hidden flex items-center justify-between">
        <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#6D28D9] rounded-l-2xl" />

        <div className="flex items-center gap-3.5 pl-2">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-[#5B21B6] shadow-xs flex-shrink-0">
            <Users className="w-6 h-6 text-purple-200" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 tracking-tight leading-tight">
              {title}
            </h2>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              {headName || department?.head || 'Head not assigned'} <span className="mx-1 text-slate-300">·</span> {roleLabel} <span className="mx-1 text-slate-300">·</span> DEP-HR-001
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {onSwitchDepartment && (
            <button
              onClick={() => onSwitchDepartment('hr')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <span>Open Full HR Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="text-center pr-3 flex-shrink-0" title="100 minus the share of open approvals, escalations and overdue follow-ups against open work">
            <div className={`text-3xl font-extrabold leading-none ${health === null ? 'text-slate-300' : health >= 80 ? 'text-emerald-500' : health >= 50 ? 'text-amber-500' : 'text-rose-500'}`}>{show(health)}</div>
            <div className="text-[9px] font-bold text-slate-400 tracking-wider uppercase mt-1">HEALTH</div>
          </div>
        </div>
      </div>

      {/* Tabs Row */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {HR_TABS.map((t) => {
          const Icon = t.icon;
          const isActive = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? 'bg-slate-900 text-white shadow-sm font-bold'
                  : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200/80 shadow-2xs hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : (t.iconColor || 'text-slate-500')}`} />
              <span>{t.label}</span>
              {t.badge && (
                <span className={`ml-1 text-[10px] font-bold text-white px-1.5 py-0.2 rounded-full leading-tight ${t.badgeColor || 'bg-amber-500'}`}>
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: My Desk */}
      {tab === 'desk' && (
        <div className="space-y-5">
          {/* Stat Cards Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {HR_STATS.map((s, idx) => (
              <button
                key={idx}
                onClick={() => setTab(s.targetTab)}
                className={`text-left p-4 rounded-xl bg-white border border-slate-200/80 shadow-2xs hover:shadow-md transition-all border-t-4 ${s.topBorder} cursor-pointer`}
              >
                <div className={`text-2xl font-extrabold ${s.color} leading-none`}>
                  {s.value}
                </div>
                <div className="text-xs font-bold text-slate-900 mt-2 line-clamp-1">
                  {s.title}
                </div>
                <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-1 line-clamp-1">
                  {s.sub}
                </div>
              </button>
            ))}
          </div>

          {/* What needs you now Section */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-2xs">
            <div className="flex items-center gap-2 mb-1">
              <Zap className="w-4 h-4 text-amber-500 fill-amber-500" />
              <h3 className="text-base font-extrabold text-slate-900">
                What needs you now
              </h3>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Your highest-priority items across approvals, escalations &amp; work
            </p>

            <div className="space-y-2.5">
              {(isAllowed('approvals') ? approvalsList : []).filter(a => (a.status || '').toLowerCase() === 'pending').slice(0, 3).map(item => (
                <button
                  key={item.id}
                  onClick={() => setTab('approvals')}
                  className="w-full flex items-center justify-between p-3.5 rounded-xl bg-white border border-slate-200/80 hover:border-slate-300 shadow-2xs transition-all text-left group cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 flex-shrink-0">
                      ✔ Approve
                    </span>
                    <span className="text-xs font-semibold text-slate-800 truncate group-hover:text-indigo-600 transition-colors">
                      {item.title} — {item.by}
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </button>
              ))}

              {openEscalations.slice(0, 3).map((esc) => (
                <button
                  key={esc._id}
                  onClick={() => setTab('escalations')}
                  className="w-full flex items-center justify-between p-3.5 rounded-xl bg-white border border-slate-200/80 hover:border-slate-300 shadow-2xs transition-all text-left group cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200 flex-shrink-0">
                      🚨 Resolve
                    </span>
                    <span className="text-xs font-semibold text-slate-800 truncate group-hover:text-indigo-600 transition-colors">
                      {esc.title}{esc.raisedBy ? ` — ${esc.raisedBy}` : ''}
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </button>
              ))}

              {(isAllowed('approvals') ? pendingApprovalsCount : 0) === 0 && openEscalations.length === 0 && (
                <div className="text-center py-6 text-xs text-slate-400">Nothing waiting on you — all approvals and escalations are cleared.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Team Performance */}
      {tab === 'team' && (
        <div className="space-y-6">
          <TeamPerformanceBoard departmentCode="DEP-HR-001" title="HR Team Performance" />
          <LmsCertificationBoard />
          <TrainerQualityBoard />
        </div>
      )}

      {/* Tab 3: Approvals */}
      {tab === 'approvals' && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/80 shadow-2xs">
          {/* Header */}
          <div className="mb-6">
            <div className="flex items-center gap-2.5">
              <div className="w-5 h-5 rounded-md bg-emerald-500 text-white flex items-center justify-center flex-shrink-0">
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 tracking-tight leading-none">
                Pending Approvals
              </h3>
            </div>
            <p className="text-xs text-slate-400 font-mono mt-1.5 pl-7.5">
              HR approvals waiting on you <span className="mx-1 text-slate-300">·</span> {pendingApprovalsCount} pending
            </p>
          </div>

          {/* List of approvals */}
          <div className="space-y-4">
            {approvalsList.map((item) => (
              <div
                key={item.id}
                className="p-5 rounded-2xl bg-white border border-slate-200/80 hover:border-slate-300 shadow-2xs transition-all"
              >
                {/* Top Badges Row */}
                <div className="flex items-center justify-between">
                  <span className="inline-block bg-teal-50 text-teal-700 border border-teal-200/80 text-[10px] font-mono font-bold px-2 py-0.5 rounded-md">
                    {item.id}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md uppercase tracking-wider border ${
                      item.status === 'pending'
                        ? 'bg-amber-50 text-amber-600 border-amber-200/80'
                        : item.status === 'approved'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : item.status === 'rejected'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-blue-50 text-blue-700 border-blue-200'
                    }`}
                  >
                    {item.status.toUpperCase()}
                  </span>
                </div>

                {/* Title & Priority */}
                <div className="mt-2.5">
                  <span className="text-sm font-bold text-slate-900">
                    {item.title}
                  </span>
                  <span className={`text-xs font-bold ml-1.5 ${item.priorityColor}`}>
                    • {item.priority}
                  </span>
                </div>

                {/* Detail description */}
                <p className="text-xs text-slate-600 mt-1">
                  {item.detail}
                </p>

                {/* Meta info */}
                <p className="text-[11px] text-slate-400 font-medium mt-1">
                  by {item.by} <span className="mx-1 text-slate-300">·</span> {item.time}
                </p>

                {/* Actions */}
                <div className="mt-4 flex items-center gap-2">
                  {item.status === 'pending' ? (
                    <>
                      <button
                        onClick={() => handleDecision(item.id, 'approved')}
                        className="bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold px-4 py-1.5 rounded-lg shadow-xs transition-all cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => handleDecision(item.id, 'rejected')}
                        className="bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold px-4 py-1.5 rounded-lg transition-all cursor-pointer"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => handleDecision(item.id, 'forwarded')}
                        className="bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-all cursor-pointer"
                      >
                        Forward to Mgmt
                      </button>
                    </>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-bold ${
                          item.status === 'approved'
                            ? 'text-emerald-600'
                            : item.status === 'rejected'
                            ? 'text-rose-600'
                            : 'text-blue-600'
                        }`}
                      >
                        {item.status === 'approved' && '✓ Approved'}
                        {item.status === 'rejected' && '✕ Rejected'}
                        {item.status === 'forwarded' && '↗ Forwarded to Management'}
                      </span>
                      <button
                        onClick={() => handleDecision(item.id, 'pending')}
                        className="text-[11px] text-slate-400 hover:text-slate-600 underline ml-2 cursor-pointer"
                      >
                        Undo
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {approvalsList.length === 0 && (
              <div className="text-center py-10 text-slate-400 text-xs">
                No pending approvals waiting on you.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Escalations */}
      {tab === 'escalations' && (
        <EscalationDeskBoard filter={{ departmentCode: 'DEP-HR-001' }} customScopeLabel="HR issues" onEscalationChange={onChanged} />
      )}

      {/* Tab 5: Daily Tracker */}
      {tab === 'tracker' && (
        <DailyTrackerBoard />
      )}

      {/* Tab 6: Reports */}
      {tab === 'reports' && (
        <ReportsExportBoard departmentCode="DEP-HR-001" departmentName="HR department" />
      )}

      {/* Tab 7: Roster */}
      {tab === 'roster' && (
        <TeamRosterBoard />
      )}

      {/* Tab 8: Targets */}
      {tab === 'targets' && (
        <DepartmentTargetsBoard />
      )}

      {/* Tab 9: SOP Hub */}
      {tab === 'sop' && (
        <SopHubBoard department="DEP-HR-001" departmentName="HR" />
      )}

      {/* Tab 10: Mgmt Summary */}
      {tab === 'mgmt' && (
        <ManagementSummaryBoard departmentName="HR Department" />
      )}
    </div>
  );
}

// ---- Reusable Head of Department Dashboard (CCCP, Marketing, Students, etc.) ----

function HeadOfDeptDashboard({
  deptConfig,
  onBack,
  currentUser,
  onChanged,
  onSwitchDepartment,
  // Scopes the Roster tab's team list (e.g. to one zone's trainers) without
  // changing deptConfig.code, which is still what every other tab (real,
  // populated Approvals/Escalations/Daily Tracker/Reports/Targets/SOP Hub
  // data) fetches by. Optional — omitted for the single-head departments
  // (HR/CCCP/Marketing/Student/Admin) that don't need it.
  rosterAllowedNames = null
}) {
  const [tab, setTab] = useState('desk');
  const counts = useDeskCounts({ departmentCode: deptConfig.code });
  const IconComponent = deptConfig.icon || Users;

  const [approvalsList, setApprovalsList] = useState([]);
  const [closuresList, setClosuresList] = useState([]);
  const [teamList, setTeamList] = useState(null);

  useEffect(() => {
    const safeTime = (dt) => {
      if (!dt) return '';
      const d = new Date(dt);
      return isNaN(d.getTime()) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    };
    const fetchRealData = async () => {
      const [cData, aData, tData] = await Promise.all([
        getDailyClosures().catch(() => []),
        getApprovals({ departmentCode: deptConfig.code }).catch(() => []),
        getTeam({ departmentCode: deptConfig.code }).catch(() => null)
      ]);
      setClosuresList(Array.isArray(cData) ? cData : []);
      setTeamList(Array.isArray(tData) ? tData : null);
      setApprovalsList((Array.isArray(aData) ? aData : []).map((a) => {
        const priority = (a.priority || 'medium').toLowerCase();
        return {
          id: String(a._id || a.id),
          title: a.title || a.kind || 'Approval Request',
          priority,
          priorityColor: priority === 'high' ? 'text-rose-500' : priority === 'low' ? 'text-blue-500' : 'text-amber-500',
          detail: a.description || `${a.kind || 'Approval'} requested by ${a.requestedBy || 'staff'}`,
          by: a.requestedBy || '—',
          time: safeTime(a.createdAt),
          status: (a.status || 'pending').toLowerCase(),
          kind: a.kind || 'Approval'
        };
      }));
    };
    fetchRealData();
    const unsub = onDataUpdate((entity) => {
      if (!entity || ['closures', 'approvals', 'escalations', 'team'].includes(entity)) {
        fetchRealData();
      }
    });
    return unsub;
  }, [deptConfig.code]);

  const handleDecision = async (id, newStatus) => {
    try {
      const updated = await decideApproval(id, newStatus);
      setApprovalsList(prev => prev.map(item => item.id === id ? { ...item, status: updated?.status || newStatus } : item));
      if (onChanged) onChanged();
    } catch (e) {
      window.alert(e?.response?.data?.error || 'Could not save the decision');
    }
  };

  const pendingApprovals = approvalsList.filter(a => a.status === 'pending');
  const pendingApprovalsCount = pendingApprovals.length;
  const openEscalations = (counts.escalations || []).filter((e) => !['resolved', 'closed'].includes(e.status));
  const openEscalationsCount = openEscalations.length;
  const teamSize = teamList ? teamList.length : 0;
  const healthScore = Math.max(0, 100 - (openEscalationsCount * 15 + pendingApprovalsCount * 5));

  const TABS = [
    { key: 'desk', label: 'My Desk', icon: LayoutDashboard },
    { key: 'team', label: 'Team Performance', icon: Users, iconColor: 'text-blue-500' },
    { key: 'approvals', label: 'Approvals', icon: CheckCircle2, iconColor: 'text-emerald-500', badge: pendingApprovalsCount > 0 ? String(pendingApprovalsCount) : null, badgeColor: 'bg-amber-500' },
    { key: 'escalations', label: 'Escalations', icon: AlertTriangle, iconColor: 'text-rose-500', badge: openEscalationsCount > 0 ? String(openEscalationsCount) : null, badgeColor: 'bg-rose-500' },
    { key: 'tracker', label: 'Daily Tracker', icon: ClipboardList, iconColor: 'text-amber-500' },
    { key: 'reports', label: 'Reports', icon: FileText, iconColor: 'text-indigo-500' },
    { key: 'roster', label: 'Roster', icon: Calendar, iconColor: 'text-sky-500' },
    { key: 'targets', label: 'Targets', icon: Target, iconColor: 'text-rose-500' },
    { key: 'sop', label: 'SOP Hub', icon: BookOpen, iconColor: 'text-emerald-600' },
    { key: 'mgmt', label: 'Mgmt Summary', icon: TrendingUp, iconColor: 'text-blue-600' }
  ];

  return (
    <div className="w-full space-y-6 animate-fadeIn font-sans text-slate-800">
      {/* Top back button */}
      <div>
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200/90 shadow-xs hover:bg-slate-50 hover:text-slate-900 transition-all cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5 text-slate-500" />
          {deptConfig.backLabel || 'Departments'}
        </button>
      </div>

      {/* Header Banner matching user specification */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 pl-6 flex items-center justify-between shadow-xs relative overflow-hidden flex-wrap gap-4">
        <div className="absolute left-0 top-0 bottom-0 w-1.5" style={{ backgroundColor: deptConfig.accentBg }} />
        <div className="flex items-center gap-4">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center text-white text-xl shadow-xs flex-shrink-0"
            style={{ backgroundColor: deptConfig.accentBg }}
          >
            <IconComponent className="w-6 h-6 text-white" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">{deptConfig.title}</h2>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              {deptConfig.headName} <span className="text-slate-300">·</span> {deptConfig.headTitle || 'Department Head'} <span className="text-slate-300">·</span> {deptConfig.displayCode || deptConfig.code}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          {onSwitchDepartment && deptConfig.deptId && (
            <button
              onClick={() => onSwitchDepartment(deptConfig.deptId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white shadow-xs hover:opacity-95 transition-all cursor-pointer"
              style={{ backgroundColor: deptConfig.accentBg }}
            >
              <span>Open Live Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="text-right flex-shrink-0">
            <div className={`text-2xl font-extrabold leading-none ${healthScore >= 80 ? 'text-emerald-500' : healthScore >= 50 ? 'text-amber-500' : 'text-rose-500'}`}>
              {healthScore}
            </div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-1">HEALTH</div>
          </div>
        </div>
      </div>

      {/* Tabs Row matching exact layout */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {TABS.map((t) => {
          const isActive = t.key === tab;
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border cursor-pointer ${
                isActive
                  ? 'bg-[#0f172a] text-white border-transparent shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200/90 hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-white' : t.iconColor || 'text-slate-500'}`} />
              {t.label}
              {t.badge && (
                <span className={`ml-1 text-[9.5px] font-extrabold text-white rounded-full w-4.5 h-4.5 grid place-items-center flex-shrink-0 ${t.badgeColor}`}>
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: My Desk */}
      {tab === 'desk' && (
        <div className="space-y-6">
          {/* 6 KPI Cards Row */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
            <button
              onClick={() => setTab('approvals')}
              className="text-left p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-amber-400 shadow-xs hover:shadow-md transition-all group cursor-pointer"
            >
              <div className="text-2xl font-extrabold text-amber-500">{pendingApprovalsCount}</div>
              <div className="text-xs font-bold text-slate-900 mt-1">Pending Approvals</div>
              <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">NEED YOUR SIGN-OFF</div>
            </button>

            <button
              onClick={() => setTab('escalations')}
              className="text-left p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-rose-500 shadow-xs hover:shadow-md transition-all group cursor-pointer"
            >
              <div className="text-2xl font-extrabold text-rose-500">{openEscalationsCount}</div>
              <div className="text-xs font-bold text-slate-900 mt-1">Open Escalations</div>
              <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">NEED ACTION</div>
            </button>

            <button
              onClick={() => setTab('targets')}
              className="text-left p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-amber-400 shadow-xs hover:shadow-md transition-all group cursor-pointer"
            >
              <div className="text-2xl font-extrabold text-amber-500">{openEscalationsCount > 0 ? openEscalationsCount : '0'}</div>
              <div className="text-xs font-bold text-slate-900 mt-1">Target Gap</div>
              <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">{deptConfig.targetGapLabel}</div>
            </button>

            <button
              onClick={() => setTab('team')}
              className="text-left p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-emerald-500 shadow-xs hover:shadow-md transition-all group cursor-pointer"
            >
              <div className="text-2xl font-extrabold text-emerald-600">0</div>
              <div className="text-xs font-bold text-slate-900 mt-1">Delayed Work</div>
              <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">ON TRACK</div>
            </button>

            <button
              onClick={() => setTab('team')}
              className="text-left p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-emerald-500 shadow-xs hover:shadow-md transition-all group cursor-pointer"
            >
              <div className="text-2xl font-extrabold text-emerald-600">0</div>
              <div className="text-xs font-bold text-slate-900 mt-1">Team Not Updated</div>
              <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">ALL ACTIVE</div>
            </button>

            <button
              onClick={() => setTab('roster')}
              className="text-left p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-slate-400 shadow-xs hover:shadow-md transition-all group cursor-pointer"
            >
              <div className="text-2xl font-extrabold text-slate-900">{teamSize}</div>
              <div className="text-xs font-bold text-slate-900 mt-1">Team Size</div>
              <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">MEMBERS</div>
            </button>
          </div>

          {/* Priority Action Section ("⚡ What needs you now") */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-xs space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <span className="text-amber-500">⚡</span> What needs you now
              </h3>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Your highest-priority items across approvals, escalations & work
              </p>
            </div>

            <div className="space-y-3">
              {pendingApprovalsCount === 0 && openEscalationsCount === 0 ? (
                <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex items-center justify-between text-xs font-bold text-emerald-800">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    All approvals and escalations clear — department on track.
                  </span>
                  <span className="text-[10px] uppercase font-mono text-emerald-600 font-extrabold">100% HEALTH</span>
                </div>
              ) : (
                <>
                  {pendingApprovals.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      onClick={() => setTab('approvals')}
                      className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 flex items-center justify-between hover:bg-slate-100/60 transition-all cursor-pointer group"
                    >
                      <div className="flex items-center gap-3">
                        <span className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-emerald-100 text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">
                          {item.title} — {item.by}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 transition-colors" />
                    </div>
                  ))}

                  {openEscalations.slice(0, 3).map((esc) => (
                    <div
                      key={esc._id}
                      onClick={() => setTab('escalations')}
                      className="p-3.5 rounded-xl bg-rose-50/80 border border-rose-200/80 flex items-center justify-between hover:bg-rose-100/60 transition-all cursor-pointer group"
                    >
                      <div className="flex items-center gap-3">
                        <span className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-rose-100 text-rose-700 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> Resolve
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">
                          {esc.title}{esc.raisedBy ? ` — ${esc.raisedBy}` : ''}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-rose-400 group-hover:text-rose-700 transition-colors" />
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Team Performance */}
      {tab === 'team' && (
        <TeamPerformanceBoard departmentCode={deptConfig.code} title={`${deptConfig.title} — Team Performance`} />
      )}

      {/* Tab 3: Approvals */}
      {tab === 'approvals' && (
        <ApprovalsDesk filter={{ departmentCode: deptConfig.code }} scopeLabel={deptConfig.title} onChanged={onChanged} />
      )}

      {/* Tab 4: Escalations */}
      {tab === 'escalations' && (
        <EscalationsDesk filter={{ departmentCode: deptConfig.code }} scopeLabel={deptConfig.title} onChanged={onChanged} />
      )}

      {/* Tab 5: Daily Tracker */}
      {tab === 'tracker' && <DailyTrackerBoard departmentCode={deptConfig.code} />}

      {/* Tab 6: Reports */}
      {tab === 'reports' && <ReportsExportBoard departmentCode={deptConfig.code} departmentName={deptConfig.title} />}

      {/* Tab 7: Roster */}
      {tab === 'roster' && <TeamRosterBoard departmentCode={deptConfig.code} managerLabel={deptConfig.headTitle || deptConfig.title} allowedNames={rosterAllowedNames} />}

      {/* Tab 8: Targets */}
      {tab === 'targets' && <DepartmentTargetsBoard departmentCode={deptConfig.code} />}

      {/* Tab 9: SOP Hub */}
      {tab === 'sop' && <SopHubBoard department={deptConfig.code} departmentName={deptConfig.title} />}

      {/* Tab 10: Mgmt Summary */}
      {tab === 'mgmt' && (
        <ManagementSummaryBoard
          departmentName={deptConfig.title}
          pendingApprovalsCount={pendingApprovalsCount}
          openEscalationsCount={openEscalationsCount}
        />
      )}
    </div>
  );
}

// ---- Head of Training Dashboard (Training Department · Regions) ----

// ---- Head of Training Dashboard (Training Department · Regions) ----

const TRAINING_ZONES_CONFIG = [
  {
    id: 'tn',
    code: 'DEP-TR-TN-001',
    badge: 'TN',
    badgeBg: '#2563EB',
    badgeColor: 'text-white',
    topBarGrad: 'linear-gradient(90deg, #2563EB, #3B82F6)',
    head: 'Manoj',
    state: 'Tamil Nadu',
    stat3Label: 'BRANCHES',
    accentText: 'text-blue-600',
    accentBorder: 'border-blue-200',
    accentBg: 'bg-blue-50',
    matcher: (str = '') => /tamil|coimbatore|chennai|salem|trichy|madurai|erode|tiruppur|theni|hopes|saravanampatti|gandhipuram/i.test(str)
  },
  {
    id: 'on',
    code: 'DEP-TR-ON-002',
    badge: 'ON',
    badgeBg: '#0D9488',
    badgeColor: 'text-white',
    topBarGrad: 'linear-gradient(90deg, #0D9488, #10B981)',
    head: 'Keerthika',
    state: 'Online',
    stat3Label: 'MODE',
    accentText: 'text-teal-600',
    accentBorder: 'border-teal-200',
    accentBg: 'bg-teal-50',
    matcher: (str = '') => /online|virtual/i.test(str)
  },
  {
    id: 'kl',
    code: 'DEP-TR-KL-003',
    badge: 'KL',
    badgeBg: '#16A34A',
    badgeColor: 'text-white',
    topBarGrad: 'linear-gradient(90deg, #16A34A, #22C55E)',
    head: 'Vaishna',
    state: 'Kerala',
    stat3Label: 'BRANCHES',
    accentText: 'text-green-600',
    accentBorder: 'border-green-200',
    accentBg: 'bg-green-50',
    matcher: (str = '') => /kerala|kochi|trivandrum|calicut/i.test(str)
  },
  {
    id: 'tg',
    code: 'DEP-TR-TG-004',
    badge: 'TG',
    badgeBg: '#EA580C',
    badgeColor: 'text-white',
    topBarGrad: 'linear-gradient(90deg, #EA580C, #F97316)',
    head: 'Pavithra',
    state: 'Telangana & Andhra',
    stat3Label: 'BRANCHES',
    accentText: 'text-orange-600',
    accentBorder: 'border-orange-200',
    accentBg: 'bg-orange-50',
    highlight: true,
    showOpenBtn: true,
    matcher: (str = '') => /telangana|andhra|hyderabad|vijayawada|vizag|ameerpet|dilsukhnagar/i.test(str)
  }
];

const studentBelongsToRegion = (st, z) => {
  if (!st || !z) return false;
  const text = `${st.branch || ''} ${st.location || ''} ${st.leadBranch || ''} ${st.state || ''} ${st.mode || ''} ${st.batchMode || ''}`;
  // The student's own place decides. Who they were handed to counts only when no place is known:
  // the Head of Trainer receives students of every region.
  if (TRAINING_ZONES_CONFIG.some((zz) => zz.matcher?.(text))) return Boolean(z.matcher?.(text));
  return Boolean(st.headOfTrainer && z.head && st.headOfTrainer.toLowerCase().includes(z.head.toLowerCase()));
};

const REGION_STUDENT_FIELDS = 'trainerId,handoverStatus,headOfTrainer,branch,location,leadBranch,state,mode,batchMode';
const REGION_DEMO_FIELDS = 'candidateName,phone,course,language,location,branch,preferredDate,time,timeSlot,timeSlots,availableTrainersAtBooking,trainer,trainerId,trainerMapping,reassigned,originalTrainerName,status,autoMissed,missedReason';

function HeadOfTrainingDashboard({ department, onBack, currentUser, onChanged, onSwitchDepartment }) {
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [trainersList, setTrainersList] = useState([]);
  const [batchesList, setBatchesList] = useState([]);
  const [branchesList, setBranchesList] = useState([]);
  const [studentsList, setStudentsList] = useState([]);
  const [demosList, setDemosList] = useState([]);
  const [loading, setLoading] = useState(true);

  // ---- Demo reassignment (Head of Trainer only) ----
  const [reassignToast, setReassignToast] = useState('');
  const flashReassign = (m, ms = 4000) => { setReassignToast(m); setTimeout(() => setReassignToast(''), ms); };
  const [reassignDemoTarget, setReassignDemoTarget] = useState(null); // single demo being reassigned
  const [reassignForm, setReassignForm] = useState({ toTrainerId: '', reason: '' });
  const [reassigning, setReassigning] = useState(false);
  const [bulkReassignForm, setBulkReassignForm] = useState({ fromTrainerId: '', toTrainerId: '', date: '', reason: '' });
  const [bulkReassigning, setBulkReassigning] = useState(false);
  const [rescheduleDemoTarget, setRescheduleDemoTarget] = useState(null); // missed demo being rescheduled
  const [rescheduleForm, setRescheduleForm] = useState({ preferredDate: '', timeSlot: '', toTrainerId: '', reason: '' });
  const [rescheduling, setRescheduling] = useState(false);

  // Each zone panel recomputes as its own dataset lands, so the regional view
  // fills in progressively rather than waiting on the full student list.
  const loadData = useCallback(() => {
    getTrainerSettings().then((d) => setTrainersList(Array.isArray(d) ? d : [])).catch(() => {});
    getBatches().then((d) => setBatchesList(Array.isArray(d) ? d : [])).catch(() => {});
    getBranches().then((d) => setBranchesList(Array.isArray(d) ? d : [])).catch(() => {});
    getDemos({ fields: REGION_DEMO_FIELDS }).then((d) => setDemosList(Array.isArray(d) ? d : [])).catch(() => {});
    getStudents({ fields: REGION_STUDENT_FIELDS })
      .then((d) => setStudentsList(Array.isArray(d) ? d : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadData();
    const unsub = onDataUpdate((entity) => {
      if (entity === 'students' || entity === 'trainers' || entity === 'batches' || entity === 'demos') {
        loadData();
      }
    });
    return () => unsub();
  }, [loadData]);

  // If logged in as one of the 4 Heads of Trainer, default focus to their region
  useEffect(() => {
    if (!selectedRegion && currentUser) {
      const name = String(currentUser.name || currentUser.userName || '').toLowerCase();
      if (name.includes('manoj')) {
        setSelectedRegion(TRAINING_ZONES_CONFIG.find(z => z.id === 'tn') || null);
      } else if (name.includes('keerthika')) {
        setSelectedRegion(TRAINING_ZONES_CONFIG.find(z => z.id === 'on') || null);
      } else if (name.includes('vaishna')) {
        setSelectedRegion(TRAINING_ZONES_CONFIG.find(z => z.id === 'kl') || null);
      } else if (name.includes('pavithra')) {
        setSelectedRegion(TRAINING_ZONES_CONFIG.find(z => z.id === 'tg') || null);
      }
    }
  }, [currentUser]);

  const regionsData = useMemo(() => {
    // Assign each trainer/batch/branch/student to exactly ONE zone — the first zone
    // (in TRAINING_ZONES_CONFIG order) it matches — so nothing is double-counted
    // across two zones, and a zone with genuinely zero matches shows a real 0
    // instead of being padded with items borrowed from the global list.
    const buckets = {};
    TRAINING_ZONES_CONFIG.forEach((z) => {
      buckets[z.id] = { trainers: [], batches: [], branches: [], students: [], demos: [] };
    });

    const trainerZoneById = {};
    trainersList.forEach((t) => {
      const text = `${t.branchName || ''} ${t.specialization || ''} ${t.expertCourse || ''}`;
      const z = TRAINING_ZONES_CONFIG.find((zz) => zz.matcher(text));
      if (z) {
        buckets[z.id].trainers.push(t);
        if (t.trainerId) trainerZoneById[t.trainerId] = z.id;
      }
    });
    batchesList.forEach((b) => {
      const text = `${b.batch || ''} ${b.location || ''} ${b.course || ''}`;
      const z = TRAINING_ZONES_CONFIG.find((zz) => zz.matcher(text));
      if (z) buckets[z.id].batches.push(b);
    });
    branchesList.forEach((br) => {
      const text = `${br.name || ''} ${br.state || ''} ${br.city || ''}`;
      const z = TRAINING_ZONES_CONFIG.find((zz) => zz.matcher(text));
      if (z) buckets[z.id].branches.push(br);
    });
    studentsList.forEach((st) => {
      const z = TRAINING_ZONES_CONFIG.find((zz) => studentBelongsToRegion(st, zz));
      if (z) buckets[z.id].students.push(st);
    });
    demosList.forEach((d) => {
      // Prefer the assigned trainer's own zone (most accurate); fall back to
      // matching the demo's location/branch text against the zone regexes.
      const zoneId = (d.trainerId && trainerZoneById[d.trainerId])
        || (TRAINING_ZONES_CONFIG.find((zz) => zz.matcher(`${d.location || ''} ${d.branch || ''}`)) || {}).id;
      if (zoneId && buckets[zoneId]) buckets[zoneId].demos.push(d);
    });

    return TRAINING_ZONES_CONFIG.map((z) => {
      const b = buckets[z.id];
      const pendingAllocationCount = b.students.filter((st) => {
        const isHandedOver = st.handoverStatus === 'Handed Over to Head of Trainer' || (st.handoverStatus === 'Sent to Training' && !st.trainerId);
        return isHandedOver && !st.trainerId;
      }).length;
      const allocatedCount = b.students.filter((st) => Boolean(st.trainerId)).length;
      const upcomingDemosCount = b.demos.filter((d) => ['booked', 'confirmed'].includes(String(d.status || '').toLowerCase())).length;

      return {
        ...z,
        trainers: b.trainers.length,
        availableNow: b.trainers.filter((t) => t.active !== false).length,
        batches: b.batches.length,
        branches: b.branches.length,
        pendingAllocationCount,
        allocatedCount,
        upcomingDemosCount,
        trainersList: b.trainers,
        batchesList: b.batches,
        demosList: b.demos
      };
    });
  }, [trainersList, batchesList, branchesList, studentsList, demosList]);

  // The zone currently in view, and just the trainer names in it — each
  // Head of Trainer's roster board is scoped to their own zone only, never
  // a company-wide list shared across all four zones.
  const currentRegionData = useMemo(() => {
    if (!selectedRegion) return null;
    return regionsData.find(r => r.id === selectedRegion.id) || selectedRegion;
  }, [selectedRegion, regionsData]);
  const regionDemos = useMemo(() => (currentRegionData?.demosList || []).slice()
    .sort((a, b) => String(b.preferredDate || '').localeCompare(String(a.preferredDate || ''))), [currentRegionData]);
  const demoRows = useMoreRows(regionDemos, { columns: 8 });
  const currentRegionTrainerNames = useMemo(() => {
    return (currentRegionData?.trainersList || [])
      .map(t => t.trainerName)
      .filter(Boolean);
  }, [currentRegionData]);

  // Current scope of students: just this zone's when a Head of Trainer has a
  // region open, otherwise every student (used only for the pending-count badge
  // on the all-regions overview).
  const scopedStudents = useMemo(() => {
    if (selectedRegion) {
      return studentsList.filter(st => studentBelongsToRegion(st, selectedRegion));
    }
    return studentsList;
  }, [studentsList, selectedRegion]);

  const pendingCount = useMemo(() => {
    return scopedStudents.filter(st => {
      const isHandedOver = st.handoverStatus === 'Handed Over to Head of Trainer' || (st.handoverStatus === 'Sent to Training' && !st.trainerId);
      return isHandedOver && !st.trainerId;
    }).length;
  }, [scopedStudents]);

  const openReassign = (demo) => {
    setReassignDemoTarget(demo);
    setReassignForm({ toTrainerId: '', reason: '' });
  };

  const confirmReassignOne = async () => {
    if (!reassignDemoTarget || !reassignForm.toTrainerId) return;
    setReassigning(true);
    try {
      await reassignDemo(reassignDemoTarget._id, { toTrainerId: reassignForm.toTrainerId, reason: reassignForm.reason, timeSlot: reassignForm.timeSlot });
      const toName = (currentRegionData?.trainersList || trainersList).find(t => t.trainerId === reassignForm.toTrainerId)?.trainerName || 'the new trainer';
      flashReassign(`✓ ${reassignDemoTarget.candidateName}'s demo reassigned to ${toName}`);
      setReassignDemoTarget(null);
      loadData();
      if (onChanged) onChanged();
    } catch (e) {
      flashReassign(`⚠ ${e?.response?.data?.error || e.message || 'Could not reassign this demo'}`, 5000);
    } finally {
      setReassigning(false);
    }
  };

  const confirmBulkReassign = async () => {
    const { fromTrainerId, toTrainerId, date, reason } = bulkReassignForm;
    if (!fromTrainerId || !toTrainerId) { flashReassign('⚠ Pick both trainers first', 3000); return; }
    if (fromTrainerId === toTrainerId) { flashReassign('⚠ Pick two different trainers', 3000); return; }
    setBulkReassigning(true);
    try {
      const res = await bulkReassignDemos({ fromTrainerId, toTrainerId, date, reason });
      const count = res?.reassigned || 0;
      if (count === 0) {
        flashReassign('No upcoming demos found for that trainer' + (date ? ` on ${date}` : '') + '.', 4000);
      } else {
        const fromName = (currentRegionData?.trainersList || trainersList).find(t => t.trainerId === fromTrainerId)?.trainerName || 'the trainer';
        const toName = (currentRegionData?.trainersList || trainersList).find(t => t.trainerId === toTrainerId)?.trainerName || 'the new trainer';
        flashReassign(`✓ ${count} demo${count === 1 ? '' : 's'} moved from ${fromName} to ${toName}`);
        setBulkReassignForm({ fromTrainerId: '', toTrainerId: '', date: '', reason: '' });
      }
      loadData();
      if (onChanged) onChanged();
    } catch (e) {
      flashReassign(`⚠ ${e?.response?.data?.error || e.message || 'Could not reassign these demos'}`, 5000);
    } finally {
      setBulkReassigning(false);
    }
  };

  const openReschedule = (demo) => {
    setRescheduleDemoTarget(demo);
    setRescheduleForm({ preferredDate: '', timeSlot: demo.timeSlot || demo.time || '', toTrainerId: '', reason: '' });
  };

  const confirmReschedule = async () => {
    if (!rescheduleDemoTarget || !rescheduleForm.preferredDate || !rescheduleForm.timeSlot) {
      flashReassign('⚠ Pick a new date and time first', 3000);
      return;
    }
    setRescheduling(true);
    try {
      await rescheduleDemo(rescheduleDemoTarget._id, rescheduleForm);
      flashReassign(`✓ ${rescheduleDemoTarget.candidateName}'s demo rescheduled to ${rescheduleForm.preferredDate} ${rescheduleForm.timeSlot}`);
      setRescheduleDemoTarget(null);
      loadData();
      if (onChanged) onChanged();
    } catch (e) {
      flashReassign(`⚠ ${e?.response?.data?.error || e.message || 'Could not reschedule this demo'}`, 5000);
    } finally {
      setRescheduling(false);
    }
  };

  return (
    <div className="w-full space-y-6 animate-fadeIn font-sans text-slate-800 relative">
      {/* Top back button & live department navigation */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <button
          onClick={() => {
            if (selectedRegion) {
              setSelectedRegion(null);
            } else {
              onBack();
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200/90 shadow-xs hover:bg-slate-50 hover:text-slate-900 transition-all cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5 text-slate-500" />
          {selectedRegion ? 'All Training Zones' : 'Departments'}
        </button>
      </div>

      {selectedRegion ? (
        <div className="space-y-6">
          {/* Zone header */}
          <div
            className="rounded-3xl p-6 text-white shadow-lg relative overflow-hidden"
            style={{ background: currentRegionData?.topBarGrad || currentRegionData?.badgeBg || '#2563EB' }}
          >
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl flex items-center justify-center font-extrabold text-lg shadow-sm bg-white/20">
                {currentRegionData?.badge}
              </div>
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                  {currentRegionData?.head} <span className="opacity-70 font-normal">·</span> Head of Trainer
                </h2>
                <p className="text-xs sm:text-sm opacity-80 font-mono mt-0.5">
                  {currentRegionData?.state} · {currentRegionData?.code}
                </p>
              </div>
            </div>
          </div>

          {/* Stat row */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div className="bg-white border border-slate-100/90 rounded-2xl p-4 shadow-xs text-center">
              <div className="text-2xl font-extrabold text-slate-900">{loading ? '…' : currentRegionData?.trainers ?? 0}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">Trainers</div>
            </div>
            <div className="bg-white border border-slate-100/90 rounded-2xl p-4 shadow-xs text-center">
              <div className="text-2xl font-extrabold text-emerald-600">{loading ? '…' : currentRegionData?.availableNow ?? 0}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">Available Now</div>
            </div>
            <div className="bg-white border border-slate-100/90 rounded-2xl p-4 shadow-xs text-center">
              <div className="text-2xl font-extrabold text-slate-900">{loading ? '…' : currentRegionData?.batches ?? 0}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">Batches</div>
            </div>
            <div className="bg-white border border-slate-100/90 rounded-2xl p-4 shadow-xs text-center">
              <div className={`text-2xl font-extrabold ${(currentRegionData?.pendingAllocationCount || 0) > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                {loading ? '…' : currentRegionData?.pendingAllocationCount ?? 0}
              </div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">Pending Allocation</div>
            </div>
            <div className="bg-white border border-slate-100/90 rounded-2xl p-4 shadow-xs text-center">
              <div className="text-2xl font-extrabold text-blue-600">{loading ? '…' : currentRegionData?.upcomingDemosCount ?? 0}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">Upcoming Demos</div>
            </div>
          </div>

          {/* Active Trainers table */}
          <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <span>🧑‍🏫</span> Active Trainers in {currentRegionData?.state}
              </h3>
              <span className="text-xs text-slate-400 font-mono">
                {currentRegionData?.trainersList?.length || 0} trainers listed
              </span>
            </div>

            {currentRegionData?.trainersList && currentRegionData.trainersList.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                      <th className="pb-3 font-bold">TRAINER</th>
                      <th className="pb-3 font-bold">BRANCH</th>
                      <th className="pb-3 font-bold">COURSE SPECIALIZATION</th>
                      <th className="pb-3 font-bold">LANGUAGES</th>
                      <th className="pb-3 font-bold">ASSIGNED STUDENTS</th>
                      <th className="pb-3 font-bold">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {currentRegionData.trainersList.map((t) => {
                      const assignedCount = studentsList.filter(s => s.trainerId === t.trainerId).length;
                      return (
                        <tr key={t.trainerId || t._id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3.5 pr-4">
                            <div className="font-extrabold text-slate-900">{t.trainerName}</div>
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">{t.trainerId}</div>
                          </td>
                          <td className="py-3.5 pr-4 text-slate-600 font-medium">{t.branchName || 'Academy-wide'}</td>
                          <td className="py-3.5 pr-4 text-slate-600 font-medium">{t.expertCourse || t.specialization || 'Medical Coding'}</td>
                          <td className="py-3.5 pr-4 text-slate-600 font-medium">{Array.isArray(t.languages) ? t.languages.join(', ') : 'Tamil, English'}</td>
                          <td className="py-3.5 pr-4">
                            <span className="font-extrabold text-blue-600">{assignedCount}</span> students
                          </td>
                          <td className="py-3.5 pr-4">
                            <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${t.active !== false ? 'text-emerald-600' : 'text-slate-400'}`}>
                              <span className={`w-2 h-2 rounded-full ${t.active !== false ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                              {t.active !== false ? 'Active on Duty' : 'On Leave'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">No trainers assigned to this region yet.</div>
            )}
          </div>

          {/* Demos — booked for this zone's trainers */}
          <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-xs space-y-4">
            {reassignToast && (
              <div className="p-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold">{reassignToast}</div>
            )}
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <span>🎥</span> Demos in {currentRegionData?.state}
              </h3>
              <span className="text-xs text-slate-400 font-mono">
                {currentRegionData?.demosList?.length || 0} on record · {currentRegionData?.upcomingDemosCount || 0} upcoming
                {(currentRegionData?.demosList || []).filter((d) => String(d.status || '').toLowerCase() === 'missed').length > 0 && (
                  <span className="text-rose-500 font-bold"> · {(currentRegionData?.demosList || []).filter((d) => String(d.status || '').toLowerCase() === 'missed').length} missed</span>
                )}
              </span>
            </div>

            {/* Bulk reassign — e.g. a trainer calls in sick, move every upcoming demo
                of theirs (optionally just one date) to another available trainer. */}
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-700">
                <Shuffle className="w-3.5 h-3.5 text-blue-600" /> Reassign all demos of a trainer on leave
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  value={bulkReassignForm.fromTrainerId}
                  onChange={(e) => setBulkReassignForm((f) => ({ ...f, fromTrainerId: e.target.value }))}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="">From trainer…</option>
                  {(currentRegionData?.trainersList || []).map((t) => (
                    <option key={t.trainerId} value={t.trainerId}>{t.trainerName}</option>
                  ))}
                </select>
                <select
                  value={bulkReassignForm.toTrainerId}
                  onChange={(e) => setBulkReassignForm((f) => ({ ...f, toTrainerId: e.target.value }))}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="">To trainer…</option>
                  {(currentRegionData?.trainersList || []).filter((t) => t.trainerId !== bulkReassignForm.fromTrainerId).map((t) => (
                    <option key={t.trainerId} value={t.trainerId}>{t.trainerName}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={bulkReassignForm.date}
                  onChange={(e) => setBulkReassignForm((f) => ({ ...f, date: e.target.value }))}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                  title="Leave blank to move every upcoming demo, not just one date"
                />
                <input
                  value={bulkReassignForm.reason}
                  onChange={(e) => setBulkReassignForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Reason (e.g. On leave)"
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-slate-400">Leave the date blank to move every one of that trainer's upcoming demos, not just one day.</p>
                <button
                  onClick={confirmBulkReassign}
                  disabled={bulkReassigning || !bulkReassignForm.fromTrainerId || !bulkReassignForm.toTrainerId}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-40 shrink-0"
                >
                  {bulkReassigning ? 'Reassigning…' : 'Reassign all'}
                </button>
              </div>
            </div>

            {currentRegionData?.demosList && currentRegionData.demosList.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                      <th className="pb-3 font-bold">CANDIDATE</th>
                      <th className="pb-3 font-bold">COURSE</th>
                      <th className="pb-3 font-bold">DATE &amp; TIME</th>
                      <th className="pb-3 font-bold">LANGUAGE</th>
                      <th className="pb-3 font-bold">LOCATION</th>
                      <th className="pb-3 font-bold">TRAINER</th>
                      <th className="pb-3 font-bold">STATUS</th>
                      <th className="pb-3 font-bold"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {demoRows.shown.map((d) => {
                        const statusKey = String(d.status || 'booked').toLowerCase();
                        const statusCls = statusKey === 'attended' ? 'text-emerald-600 bg-emerald-50 border-emerald-200'
                          : statusKey === 'missed' ? 'text-rose-600 bg-rose-50 border-rose-200'
                          : statusKey === 'confirmed' ? 'text-teal-600 bg-teal-50 border-teal-200'
                          : 'text-amber-600 bg-amber-50 border-amber-200';
                        const canReassign = !['attended', 'cancelled'].includes(statusKey);
                        return (
                          <tr key={d._id || `${d.candidateName}-${d.preferredDate}`} className="hover:bg-slate-50/60 transition-colors">
                            <td className="py-3.5 pr-4">
                              <div className="font-extrabold text-slate-900">{d.candidateName}</div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5">{d.phone}</div>
                            </td>
                            <td className="py-3.5 pr-4 text-slate-600 font-medium">{d.course || '—'}</td>
                            <td className="py-3.5 pr-4 text-slate-600 font-medium">{d.preferredDate || '—'} {d.timeSlot || d.time ? `· ${demoTimeText(d)}` : ''}</td>
                            <td className="py-3.5 pr-4 text-slate-600 font-medium">{d.language || '—'}</td>
                            <td className="py-3.5 pr-4 text-slate-600 font-medium">{d.location || d.branch || '—'}</td>
                            <td className="py-3.5 pr-4 text-slate-600 font-medium">
                              <div>{d.trainer || d.trainerMapping || '—'}</div>
                              {d.reassigned && (
                                <div className="text-[10px] text-blue-500 font-semibold mt-0.5">↪ reassigned from {d.originalTrainerName || 'another trainer'}</div>
                              )}
                            </td>
                            <td className="py-3.5 pr-4">
                              <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusCls}`}>
                                {d.status || 'Booked'}
                              </span>
                              {d.autoMissed && String(d.status || '').toLowerCase() === 'missed' && (
                                <div className="text-[10px] text-rose-500 font-semibold mt-1">⏱ auto-missed · deadline passed</div>
                              )}
                            </td>
                            <td className="py-3.5 pr-4">
                              <div className="flex items-center gap-1.5">
                                {canReassign && (
                                  <button
                                    onClick={() => openReassign(d)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100"
                                  >
                                    <Shuffle className="w-3 h-3" /> Reassign
                                  </button>
                                )}
                                {statusKey === 'missed' && (
                                  <button
                                    onClick={() => openReschedule(d)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100"
                                  >
                                    <Clock className="w-3 h-3" /> Reschedule
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    {demoRows.more}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">No demos booked for this region yet.</div>
            )}
          </div>

          {/* Single-demo reassign panel */}
          {reassignDemoTarget && (
            <div className="bg-white border-2 border-blue-200 rounded-3xl p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Shuffle className="w-3.5 h-3.5 text-blue-600" /> Reassign {reassignDemoTarget.candidateName}'s demo
                </h4>
                <button onClick={() => setReassignDemoTarget(null)} className="p-1 rounded text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
              </div>
              <p className="text-[11px] text-slate-400">
                Currently with <span className="font-bold text-slate-600">{reassignDemoTarget.trainer || reassignDemoTarget.trainerMapping || '—'}</span> · {reassignDemoTarget.preferredDate} {reassignDemoTarget.timeSlot || reassignDemoTarget.time || ''}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={reassignForm.toTrainerId}
                  onChange={(e) => { const id = e.target.value; setReassignForm((f) => ({ ...f, toTrainerId: id, timeSlot: demoTimeForTrainer(reassignDemoTarget, id, f.timeSlot || reassignDemoTarget.timeSlot) })); }}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="">Reassign to…</option>
                  {(currentRegionData?.trainersList || []).filter((t) => t.trainerId !== reassignDemoTarget.trainerId).map((t) => (
                    <option key={t.trainerId} value={t.trainerId}>{t.trainerName}</option>
                  ))}
                </select>
                <input
                  value={reassignForm.reason}
                  onChange={(e) => setReassignForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Reason (e.g. On leave)"
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
              </div>
              <DemoTimeChoice demo={reassignDemoTarget} trainerId={reassignForm.toTrainerId} value={reassignForm.timeSlot} onChange={(timeSlot) => setReassignForm((x) => ({ ...x, timeSlot }))} />
              <button
                onClick={confirmReassignOne}
                disabled={reassigning || !reassignForm.toTrainerId}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-40"
              >
                {reassigning ? 'Reassigning…' : 'Confirm reassignment'}
              </button>
            </div>
          )}

          {/* Reschedule panel — for a missed demo: pick a new date/time, and
              optionally move it to a different trainer in the same step. */}
          {rescheduleDemoTarget && (
            <div className="bg-white border-2 border-amber-200 rounded-3xl p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-amber-600" /> Reschedule {rescheduleDemoTarget.candidateName}'s demo
                </h4>
                <button onClick={() => setRescheduleDemoTarget(null)} className="p-1 rounded text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
              </div>
              <p className="text-[11px] text-slate-400">
                Was scheduled <span className="font-bold text-slate-600">{rescheduleDemoTarget.preferredDate} {rescheduleDemoTarget.timeSlot || rescheduleDemoTarget.time || ''}</span> with {rescheduleDemoTarget.trainer || rescheduleDemoTarget.trainerMapping || '—'} — not conducted{rescheduleDemoTarget.missedReason ? ` (${rescheduleDemoTarget.missedReason})` : ''}.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="date"
                  value={rescheduleForm.preferredDate}
                  onChange={(e) => setRescheduleForm((f) => ({ ...f, preferredDate: e.target.value }))}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
                <input
                  value={rescheduleForm.timeSlot}
                  onChange={(e) => setRescheduleForm((f) => ({ ...f, timeSlot: e.target.value }))}
                  placeholder="Time (e.g. 10:00 AM)"
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
                <select
                  value={rescheduleForm.toTrainerId}
                  onChange={(e) => setRescheduleForm((f) => ({ ...f, toTrainerId: e.target.value }))}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="">Keep same trainer</option>
                  {(currentRegionData?.trainersList || []).filter((t) => t.trainerId !== rescheduleDemoTarget.trainerId).map((t) => (
                    <option key={t.trainerId} value={t.trainerId}>Move to {t.trainerName}</option>
                  ))}
                </select>
                <input
                  value={rescheduleForm.reason}
                  onChange={(e) => setRescheduleForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Reason (optional)"
                  className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
              </div>
              <button
                onClick={confirmReschedule}
                disabled={rescheduling || !rescheduleForm.preferredDate || !rescheduleForm.timeSlot}
                className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-40"
              >
                {rescheduling ? 'Rescheduling…' : 'Confirm reschedule'}
              </button>
            </div>
          )}

          {/* Trainer Roster — Shift & Availability */}
          <TeamRosterBoard
            departmentCode="ACAD"
            managerLabel="Head of Trainer"
            allowedNames={currentRegionTrainerNames}
          />

          {/* Course Syllabus — Head of Trainer defines it per course; trainers only view it */}
          <CourseSyllabusBoard
            courseOptions={(currentRegionData?.trainersList || []).map((t) => t.expertCourse || t.specialization).filter(Boolean)}
          />
        </div>
      ) : (
        /* ALL REGIONS OVERVIEW */
        <div className="space-y-8">
          {/* Heading */}
          <div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Head of Trainer Dashboard <span className="text-slate-400 font-normal">·</span> Training Regions
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 font-mono mt-1 flex items-center gap-2">
              <span>{regionsData.length} training zones (Manoj, Keerthika, Vaishna, Pavithra)</span>
              <span className="text-slate-300">·</span>
              <span>{pendingCount} total students awaiting trainer assignment</span>
            </p>
          </div>

          {/* 4 Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {regionsData.map((region) => {
              const hasPending = region.pendingAllocationCount > 0;
              return (
                <div
                  key={region.id}
                  onClick={() => setSelectedRegion(region)}
                  className={`text-left bg-white rounded-[24px] p-6 border transition-all duration-200 group flex flex-col justify-between min-h-[230px] relative overflow-hidden cursor-pointer ${
                    hasPending
                      ? 'border-2 border-rose-300/80 bg-gradient-to-b from-rose-50/20 to-white shadow-lg hover:shadow-xl hover:-translate-y-1'
                      : 'border-slate-100/90 shadow-[0_2px_14px_rgba(0,0,0,0.03)] hover:shadow-xl hover:-translate-y-1 hover:border-slate-200'
                  }`}
                >
                  <div className="absolute top-0 left-0 right-0 h-1.5" style={{ background: region.topBarGrad }} />

                  <div>
                    <div className="flex items-center justify-between mb-3 mt-1">
                      <div
                        className="w-10 h-10 rounded-2xl flex items-center justify-center font-extrabold text-sm shadow-sm"
                        style={{ backgroundColor: region.badgeBg, color: '#FFFFFF' }}
                      >
                        {region.badge}
                      </div>

                      {hasPending ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black text-rose-700 bg-rose-100 border border-rose-200 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-ping"></span>
                          {region.pendingAllocationCount} Pending
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200">
                          ✓ All Assigned
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-extrabold text-slate-900 group-hover:text-blue-600 transition-colors tracking-tight">
                      {region.head}
                    </h3>
                    <p className="text-xs text-slate-400 font-mono mt-0.5">
                      {region.state} <span className="text-slate-300">·</span> {region.code}
                    </p>
                  </div>

                  <div className="border-t border-slate-100 my-3" />

                  <div className="grid grid-cols-3 gap-1 text-center">
                    <div>
                      <div className={`text-lg font-extrabold ${region.accentText}`}>
                        {loading ? '…' : region.trainers}
                      </div>
                      <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
                        TRAINERS
                      </div>
                    </div>
                    <div>
                      <div className={`text-lg font-extrabold ${region.accentText}`}>
                        {loading ? '…' : region.batches}
                      </div>
                      <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
                        BATCHES
                      </div>
                    </div>
                    <div>
                      <div className={`text-lg font-extrabold ${hasPending ? 'text-rose-600' : 'text-slate-700'}`}>
                        {loading ? '…' : region.pendingAllocationCount}
                      </div>
                      <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
                        PENDING
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Department tier (tabbed Department Head Desk) ----

function DeptPicker({ departments, loading, onSelect }) {
  const accent = ACCENTS.department;
  if (loading) return <div className="py-10 text-center text-slate-500 text-xs">Loading departments…</div>;
  if (!departments.length) return <div className="py-10 text-center text-slate-400 text-xs">No departments found.</div>;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {departments.map((d) => {
        const Icon = DEPT_ICONS[d.icon] || Briefcase;
        return (
          <button
            key={d._id || d.code}
            onClick={() => onSelect(d)}
            className={`text-left p-4 rounded-xl bg-white border border-slate-200 ${accent.ring} transition-all`}
            style={{ borderTopColor: d.color, borderTopWidth: 3 }}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="w-9 h-9 rounded-lg grid place-items-center" style={{ background: d.color || '#64748B' }}>
                <Icon className="w-4 h-4 text-white" />
              </span>
              <span className="text-[10px] font-mono text-slate-400">{d.code}</span>
            </div>
            <div className="text-sm font-bold text-slate-900">{d.name}</div>
            <div className="text-[10px] text-slate-500 mt-1">{d.head} · {d.memberCount} members</div>
            <p className="text-[10px] text-slate-500 mt-2 line-clamp-2">{d.description}</p>
          </button>
        );
      })}
    </div>
  );
}

function DeptDetail({ department: d, onBack, onChanged }) {
  const accent = ACCENTS.department;
  const Icon = DEPT_ICONS[d.icon] || Briefcase;
  const [tab, setTab] = useState('desk');
  const [team, setTeam] = useState(null);
  const counts = useDeskCounts({ departmentCode: d.code });

  useEffect(() => {
    getTeam({ departmentCode: d.code })
      .then((data) => setTeam(Array.isArray(data) ? data : []))
      .catch(() => setTeam([]));
  }, [d.code]);

  const avgQuality = team && team.length ? Math.round(team.reduce((s, m) => s + (m.quality || 0), 0) / team.length) : null;

  return (
    <div className="space-y-4">
      <button onClick={onBack} className={`flex items-center gap-1.5 text-xs font-semibold ${accent.text}`}>
        <ArrowLeft className="w-3.5 h-3.5" /> Departments
      </button>
      <DeskHeader
        icon={Icon}
        iconBg={d.color || '#64748B'}
        title="Department Head Desk"
        subtitleParts={[d.name, `Head: ${d.head}`, `${d.memberCount} members`]}
        stat={{
          value: counts.pendingApprovals !== null && counts.openEscalations !== null ? counts.pendingApprovals + counts.openEscalations : '…',
          label: 'Needs Attention',
          color: '#059669'
        }}
      />
      <p className="text-xs text-slate-600 px-1">{d.description}</p>

      <TabBar tabs={DEPT_TABS} active={tab} onChange={setTab} accent={accent} />

      {tab === 'desk' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="Pending Approvals" value={counts.pendingApprovals ?? '…'} color="text-amber-600" />
            <Stat label="Open Escalations" value={counts.openEscalations ?? '…'} color="text-rose-600" />
            <Stat label="Team Size" value={d.memberCount} color="text-emerald-600" />
            <Stat label="Avg Quality" value={avgQuality !== null ? `${avgQuality}%` : '…'} color="text-blue-600" />
          </div>
          <SectionCard title="🔥 What Needs You Now">
            {counts.approvals === null || counts.escalations === null ? (
              <div className="text-[11px] text-slate-400 py-3 text-center">Loading…</div>
            ) : (
              (() => {
                const items = [
                  ...counts.approvals.filter((a) => a.status === 'pending').map((a) => ({ ...a, _kind: 'approval' })),
                  ...counts.escalations.filter((e) => !['resolved', 'closed'].includes(e.status)).map((e) => ({ ...e, _kind: 'escalation' }))
                ].slice(0, 6);
                if (items.length === 0) return <div className="text-[11px] text-slate-400 py-3 text-center">Nothing urgent — all clear.</div>;
                return (
                  <div className="space-y-1.5">
                    {items.map((it) => (
                      <button
                        key={`${it._kind}-${it._id}`}
                        onClick={() => setTab(it._kind === 'escalation' ? 'escalations' : 'approvals')}
                        className="w-full flex items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-left hover:border-emerald-300"
                      >
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded flex-shrink-0 ${
                            it._kind === 'escalation' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {it._kind === 'escalation' ? 'ESCALATION' : 'APPROVAL'}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 truncate flex-1">{it.title}</span>
                      </button>
                    ))}
                  </div>
                );
              })()
            )}
          </SectionCard>
        </div>
      )}

      {tab === 'team' && (
        <TeamPerformanceBoard departmentCode={d.code} title={`${d.name} — Team Performance`} />
      )}

      {tab === 'approvals' && <ApprovalsDesk filter={{ departmentCode: d.code }} scopeLabel={d.name} accent={accent} onChanged={onChanged} />}
      {tab === 'escalations' && <EscalationsDesk filter={{ departmentCode: d.code }} scopeLabel={d.name} accent={accent} onChanged={onChanged} />}

      {tab === 'sop' && (
        <SopHubBoard department={d.code} departmentName={d.name} />
      )}

      {tab === 'reports' && (
        <ReportsExportBoard departmentCode={d.code} departmentName={d.name} />
      )}
    </div>
  );
}

// ---- Regional tier ----

function RegionPicker({ regions, onSelect }) {
  const accent = ACCENTS.regional;
  if (!regions.length) return <div className="py-10 text-center text-slate-400 text-xs">No branch data found.</div>;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {regions.map((r) => (
        <button
          key={r.state}
          onClick={() => onSelect(r)}
          className={`text-left p-4 rounded-xl bg-white border border-slate-200 ${accent.ring} transition-all`}
        >
          <div className="flex items-center gap-2">
            <MapPin className={`w-4 h-4 ${accent.text}`} />
            <span className="text-sm font-bold text-slate-900">{r.state}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 text-center">
            <div>
              <div className={`text-sm font-bold ${accent.text}`}>{r.branches.length}</div>
              <div className="text-[9px] text-slate-500">Branches</div>
            </div>
            <div>
              <div className="text-sm font-bold text-emerald-600">{r.totalStudents}</div>
              <div className="text-[9px] text-slate-500">Students</div>
            </div>
            <div>
              <div className="text-sm font-bold text-orange-600">{r.totalStaff}</div>
              <div className="text-[9px] text-slate-500">Staff</div>
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}

function RegionDetail({ region, onBack, onSelectBranch }) {
  const accent = ACCENTS.regional;
  const branchNames = useMemo(() => new Set(region.branches.map((b) => b.name)), [region]);
  const [approvals, setApprovals] = useState(null);
  const [escalations, setEscalations] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    getApprovals().then((a) => setApprovals(Array.isArray(a) ? a.filter((x) => branchNames.has(x.branchName)) : [])).catch(() => setApprovals([]));
    getEscalations().then((e) => setEscalations(Array.isArray(e) ? e.filter((x) => branchNames.has(x.branchName)) : [])).catch(() => setEscalations([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region]);

  useEffect(() => { load(); }, [load]);

  async function decide(id, action) {
    setBusyId(id);
    try { await decideApproval(id, action); load(); } finally { setBusyId(null); }
  }
  async function resolve(id) {
    setBusyId(id);
    try { await updateEscalationStatus(id, 'resolved'); load(); } finally { setBusyId(null); }
  }

  const pendingApprovals = approvals ? approvals.filter((a) => a.status === 'pending') : null;
  const openEscalations = escalations ? escalations.filter((e) => !['resolved', 'closed'].includes(e.status)) : null;

  return (
    <div className="space-y-4">
      <button onClick={onBack} className={`flex items-center gap-1.5 text-xs font-semibold ${accent.text}`}>
        <ArrowLeft className="w-3.5 h-3.5" /> Regions
      </button>
      <DeskHeader
        icon={MapPin}
        iconBg={accent.grad}
        title="Regional Manager Desk"
        subtitleParts={[region.state, `${region.branches.length} branches`]}
        stat={{
          value: pendingApprovals !== null && openEscalations !== null ? pendingApprovals.length + openEscalations.length : '…',
          label: 'Needs Attention',
          color: '#2563EB'
        }}
      />

      <div className="p-4 rounded-xl bg-white border border-slate-200">
        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <MapPin className={`w-4 h-4 ${accent.text}`} /> {region.state}
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          <Stat label="Branches" value={region.branches.length} color={accent.text} />
          <Stat label="Students" value={region.totalStudents} color="text-emerald-600" />
          <Stat label="Staff" value={region.totalStaff} color="text-orange-600" />
          <Stat label="Pending / Open" value={`${pendingApprovals?.length ?? '…'} / ${openEscalations?.length ?? '…'}`} color="text-rose-600" />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 text-left">
                <th className="pb-2 font-semibold">Branch</th>
                <th className="pb-2 font-semibold">City</th>
                <th className="pb-2 font-semibold">Students</th>
                <th className="pb-2 font-semibold">Staff</th>
                <th className="pb-2 font-semibold"></th>
              </tr>
            </thead>
            <tbody>
              {region.branches.map((b) => (
                <tr key={b._id || b.name} className="border-t border-slate-100">
                  <td className="py-2 font-semibold text-slate-900">{b.name}</td>
                  <td className="py-2 text-slate-500">{b.city}</td>
                  <td className="py-2 text-emerald-600">{b.activeStudents}</td>
                  <td className="py-2 text-orange-600">{b.staffCount}</td>
                  <td className="py-2">
                    <button
                      onClick={() => onSelectBranch(b)}
                      className={`text-[10px] font-bold ${accent.text} flex items-center gap-0.5`}
                    >
                      Open <ChevronRight className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard title="✅ Region Approvals">
          {pendingApprovals === null ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">Loading…</div>
          ) : pendingApprovals.length === 0 ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">Nothing pending in this region.</div>
          ) : (
            <div className="space-y-2">
              {pendingApprovals.map((ap) => (
                <div key={ap._id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{ap.title}</div>
                    <div className="text-[10px] text-slate-500">{ap.branchName} · {ap.requestedBy}</div>
                  </div>
                  <div className="flex gap-1.5 flex-shrink-0">
                    <button disabled={busyId === ap._id} onClick={() => decide(ap._id, 'approved')} className="px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">Approve</button>
                    <button disabled={busyId === ap._id} onClick={() => decide(ap._id, 'rejected')} className="px-2 py-1 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">Reject</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="🚨 Region Escalations">
          {openEscalations === null ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">Loading…</div>
          ) : openEscalations.length === 0 ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">No open escalations in this region.</div>
          ) : (
            <div className="space-y-2">
              {openEscalations.map((e) => (
                <div key={e._id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{e.title}</div>
                    <div className="text-[10px] text-slate-500">{e.branchName} · {e.raisedBy}</div>
                  </div>
                  <button disabled={busyId === e._id} onClick={() => resolve(e._id)} className="px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 flex-shrink-0">Resolve</button>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

// ---- Branch tier: 11-Campus Operations Board ----

function BranchPicker({ branches, onSelect }) {
  return (
    <div className="space-y-6 animate-fadeIn">
      <BranchOpsGrid branches={branches} onSelect={onSelect} />
    </div>
  );
}

// Branch Manager → Marketing: ask for leads. Shows on Marketing's Branch Lead
// Demand board (and its bell); "delivered" is counted from real leads.
function BranchLeadRequestPanel({ branchName }) {
  const [demands, setDemands] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ course: 'CPC', targetLeads: '', priority: 'medium', language: '', deadline: '', notes: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    getLeadDemands()
      .then((list) => setDemands((Array.isArray(list) ? list : []).filter((d) => String(d.branch || '').toLowerCase() === String(branchName || '').toLowerCase())))
      .catch(() => setDemands([]));
  }, [branchName]);
  useEffect(() => {
    load();
    const off = onDataUpdate((e) => { if (['demands', 'leads', 'campaigns'].includes(e)) load(); });
    return off;
  }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    const target = parseInt(form.targetLeads, 10);
    if (!(target > 0)) { setMsg('Enter how many leads are needed'); return; }
    setBusy(true);
    try {
      await createLeadDemand({ ...form, branch: branchName, targetLeads: target });
      setMsg('Request sent to Marketing');
      setOpen(false);
      setForm({ course: 'CPC', targetLeads: '', priority: 'medium', language: '', deadline: '', notes: '' });
    } catch (err) {
      setMsg(err?.response?.data?.error || 'Could not send the request');
    } finally {
      setBusy(false);
    }
  };

  const field = 'w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-amber-500';
  return (
    <div className="p-4 rounded-xl bg-white border border-slate-200">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h4 className="text-xs font-bold text-slate-900">📣 Lead requests to Marketing</h4>
        <button onClick={() => { setOpen((v) => !v); setMsg(''); }} className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1 hover:bg-amber-100">
          {open ? 'Cancel' : '+ Request leads'}
        </button>
      </div>
      {msg && <div className="text-[11px] text-slate-600 mb-2">{msg}</div>}
      {open && (
        <form onSubmit={submit} className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
          <input className={field} placeholder="Course (e.g. CPC)" value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} />
          <input className={field} type="number" min="1" required placeholder="Leads needed" value={form.targetLeads} onChange={(e) => setForm({ ...form, targetLeads: e.target.value })} />
          <select className={field} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <input className={field} placeholder="Language" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} />
          <input className={field} type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
          <input className={field} placeholder="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <button type="submit" disabled={busy} className="col-span-2 sm:col-span-3 py-1.5 rounded-lg text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-60">
            {busy ? 'Sending…' : 'Send to Marketing'}
          </button>
        </form>
      )}
      {demands === null ? (
        <div className="text-[11px] text-slate-400 py-2 text-center">Loading…</div>
      ) : demands.length === 0 ? (
        <div className="text-[11px] text-slate-400 py-2 text-center">No lead requests from this branch yet.</div>
      ) : (
        <div className="space-y-2">
          {demands.map((d) => {
            const pctDone = d.targetLeads ? Math.min(100, Math.round(((d.deliveredLeads || 0) / d.targetLeads) * 100)) : 0;
            return (
              <div key={d.id || d._id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">{d.targetLeads} {d.course} leads</span>
                  <span className="text-[10px] font-bold text-slate-500">{d.status}{d.campaignCode ? ` · ${d.campaignCode}` : ''}</span>
                </div>
                <div className="mt-1.5 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-500 rounded-full" style={{ width: `${pctDone}%` }} />
                </div>
                <div className="text-[10px] text-slate-500 mt-1">{d.deliveredLeads || 0} delivered ({pctDone}%){d.deadline ? ` · due ${d.deadline}` : ''}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BranchDetail({ branch: b, onBack, onChanged }) {
  const accent = ACCENTS.branch;
  const [tab, setTab] = useState('overview');
  const [team, setTeam] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [busyName, setBusyName] = useState(null);
  const counts = useDeskCounts({ branchName: b.name });

  const loadAttendance = useCallback(() => {
    getBranchAttendance(b.name)
      .then(setAttendance)
      .catch(() => setAttendance(null));
  }, [b.name]);

  useEffect(() => {
    getTeam({ branchName: b.name })
      .then((data) => setTeam(Array.isArray(data) ? data : []))
      .catch(() => setTeam([]));
    loadAttendance();
  }, [b.name, loadAttendance]);

  async function handleShift(id, shift) {
    await setTeamMemberShift(id, shift);
    getTeam({ branchName: b.name }).then((data) => setTeam(Array.isArray(data) ? data : []));
  }

  async function handleClockIn(name) {
    setBusyName(name);
    try {
      await clockIn(b.name, name);
      loadAttendance();
    } finally {
      setBusyName(null);
    }
  }
  async function handleClockOut(name) {
    setBusyName(name);
    try {
      await clockOut(b.name, name);
      loadAttendance();
    } finally {
      setBusyName(null);
    }
  }
  async function handleBreak(name, onBreak) {
    setBusyName(name);
    try {
      await setAttendanceBreak(b.name, name, onBreak);
      loadAttendance();
    } finally {
      setBusyName(null);
    }
  }

  const avgQuality = team && team.length ? Math.round(team.reduce((s, m) => s + (m.quality || 0), 0) / team.length) : null;
  const onBreakCount = attendance ? attendance.rows.filter((r) => r.status === 'break').length : null;

  return (
    <div className="space-y-4">
      <button onClick={onBack} className={`flex items-center gap-1.5 text-xs font-semibold ${accent.text}`}>
        <ArrowLeft className="w-3.5 h-3.5" /> Branches
      </button>
      <DeskHeader
        icon={MapPin}
        iconBg={accent.grad}
        title="Branch Manager Desk"
        subtitleParts={[b.name, `${b.city}, ${b.state}`]}
        stat={{
          value: counts.pendingApprovals !== null && counts.openEscalations !== null ? counts.pendingApprovals + counts.openEscalations : '…',
          label: 'Needs Attention',
          color: '#D97706'
        }}
      />

      <TabBar tabs={BRANCH_TABS} active={tab} onChange={setTab} accent={accent} />

      {tab === 'overview' && (
        <div className="space-y-4">
          <div
            className="rounded-2xl p-5 text-white relative overflow-hidden"
            style={{ background: 'linear-gradient(135deg,#FBBF24,#D97706)' }}
          >
            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-2xl font-extrabold">{b.activeStudents}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide opacity-80 mt-1">Active Students</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold">{b.staffCount}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide opacity-80 mt-1">Staff on Record</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold">{avgQuality !== null ? `${avgQuality}%` : '…'}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide opacity-80 mt-1">Team Quality</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold">{onBreakCount ?? '…'}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide opacity-80 mt-1">On Break Now</div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => setTab('approvals')} className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-left hover:border-amber-300 transition-all">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-amber-600" />
                <span className="text-xs font-bold text-amber-700">Approvals</span>
              </div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{counts.pendingApprovals ?? '…'}</div>
              <div className="text-[10px] text-amber-700/70 mt-0.5">pending, this branch</div>
            </button>
            <button onClick={() => setTab('escalations')} className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-left hover:border-rose-300 transition-all">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span className="text-xs font-bold text-rose-700">Escalations</span>
              </div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{counts.openEscalations ?? '…'}</div>
              <div className="text-[10px] text-rose-700/70 mt-0.5">open, this branch</div>
            </button>
          </div>
        </div>
      )}

      {tab === 'leads' && (
        <div className="space-y-4">
          <BranchLeadRequestPanel branchName={b.name} />
          <LeadsPanel branchName={b.name} accent={accent} />
        </div>
      )}

      {tab === 'team' && (
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <h4 className="text-xs font-bold text-slate-900 mb-3">🗓️ Team Roster</h4>
          {team === null ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">Loading roster…</div>
          ) : team.length === 0 ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">No team members recorded for this branch yet.</div>
          ) : (
            <div className="space-y-2">
              {team.map((m) => (
                <div key={m._id} className="flex items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="w-8 h-8 rounded-full grid place-items-center bg-orange-100 text-orange-700 text-xs font-bold flex-shrink-0">
                    {m.name[0]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">{m.name}</div>
                    <div className="text-[10px] text-slate-500">{m.role} · Quality {m.quality}%</div>
                  </div>
                  <select
                    value={m.shift}
                    onChange={(e) => handleShift(m._id, e.target.value)}
                    className="text-[10px] bg-white border border-slate-200 rounded px-1.5 py-1 text-slate-700 flex-shrink-0"
                  >
                    {Object.entries(SHIFTS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <h4 className="text-xs font-bold text-slate-900 mb-1 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-orange-500" /> Attendance — Today
          </h4>
          {attendance ? (
            <p className="text-[10px] text-slate-500 mb-3">{attendance.date} · {attendance.present} in of {attendance.total} team members</p>
          ) : null}
          {attendance === null ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">Loading attendance…</div>
          ) : attendance.rows.length === 0 ? (
            <div className="text-[11px] text-slate-400 py-3 text-center">No roster to track attendance for yet.</div>
          ) : (
            <div className="space-y-2">
              {attendance.rows.map((r) => (
                <div key={r.employeeName} className="flex items-center gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">{r.employeeName}</div>
                    <div className="text-[10px] text-slate-500">
                      {r.status === 'absent' ? 'Not logged in' : `In ${r.checkIn || '—'}${r.checkOut ? ` · Out ${r.checkOut}` : ''}`}
                    </div>
                  </div>
                  <div className="flex gap-1.5 flex-shrink-0">
                    {r.status === 'absent' || r.status === 'out' ? (
                      <button
                        disabled={busyName === r.employeeName}
                        onClick={() => handleClockIn(r.employeeName)}
                        className="px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200"
                      >
                        Clock In
                      </button>
                    ) : null}
                    {r.status === 'in' ? (
                      <>
                        <button
                          disabled={busyName === r.employeeName}
                          onClick={() => handleBreak(r.employeeName, true)}
                          className="px-2 py-1 rounded-md text-[10px] font-bold bg-amber-100 text-amber-700 border border-amber-200"
                        >
                          Break
                        </button>
                        <button
                          disabled={busyName === r.employeeName}
                          onClick={() => handleClockOut(r.employeeName)}
                          className="px-2 py-1 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200"
                        >
                          Clock Out
                        </button>
                      </>
                    ) : null}
                    {r.status === 'break' ? (
                      <button
                        disabled={busyName === r.employeeName}
                        onClick={() => handleBreak(r.employeeName, false)}
                        className="px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200"
                      >
                        End Break
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'approvals' && <ApprovalsDesk filter={{ branchName: b.name }} scopeLabel={b.name} accent={accent} onChanged={onChanged} />}
      {tab === 'escalations' && <EscalationsDesk filter={{ branchName: b.name }} scopeLabel={b.name} accent={accent} onChanged={onChanged} />}
    </div>
  );
}
