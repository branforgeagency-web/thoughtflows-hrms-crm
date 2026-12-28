import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import DemoTimeChoice from './DemoTimeChoice';
import { demoTimeForTrainer, demoTimeOpen, demoTimeText } from '../utils/demoTimes';
import { demoLinkOf } from '../utils/demoMeeting';
import HeadSidebarNav from './HeadSidebarNav';
import { handedOverOnly } from '../utils/handover';
import StudentLoginDetails from './StudentLoginDetails';
import CopyStudentLogins, { StudentLoginSelectBar } from './CopyStudentLogins';
import { weakStatusOf, WEAK_PASS } from '../utils/weakStudents';
import {
  LayoutDashboard as MenuOverviewIcon, PlayCircle as MenuLiveIcon, CalendarRange as MenuCalendarIcon,
  UserPlus as MenuHandoverIcon, CalendarX as MenuLeaveIcon, Presentation as MenuDemoIcon, MessageCircleQuestion as MenuDoubtIcon,
  Laptop as MenuAvailIcon, Link2 as MenuLinkIcon, UserCheck as MenuOneIcon, Clock as MenuShiftIcon,
  Network as MenuMappingIcon, ClipboardCheck as MenuAttendanceIcon, Gauge as MenuUtilIcon, Briefcase as MenuManagersIcon,
  Building2 as MenuBranchIcon, Layers as MenuBatchIcon, AlertTriangle as MenuWeakIcon, ListChecks as MenuSyllabusIcon, BookOpen as MenuLmsIcon,
  FileQuestion as MenuSeriesIcon, Trophy as MenuHoursIcon
} from 'lucide-react';
import TrainerHoursScorecard from './TrainerHoursScorecard';
import TrainerPerformanceRanking from './TrainerPerformanceRanking';
import SchedulingCalendar from './scheduling/SchedulingCalendar';
import AvailabilityFinder from './scheduling/AvailabilityFinder';
import LiveClassMonitor from './scheduling/LiveClassMonitor';
import LeaveCoverModal from './scheduling/LeaveCoverModal';
import {
  Home,
  UserCheck,
  Building2,
  Layers,
  AlertTriangle,
  ListChecks,
  Users,
  Calendar,
  AtSign,
  MessageSquare,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  ArrowLeft,
  LogOut,
  Bell,
  Sparkles,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Shuffle,
  ShieldCheck,
  X,
  Phone,
  Mail,
  GraduationCap,
  BookOpen,
  Award,
  Check,
  Menu,
  RefreshCw,
  Crown,
  Briefcase,
  Network,
  MapPin,
  BadgePercent,
  CheckCircle,
  ChevronUp,
  Play,
  Video,
  CalendarCheck,
  PhoneCall,
  UserPlus,
  Lock,
  Trash2
} from 'lucide-react';
import {
  getStudents,
  getBatches,
  getBranches,
  getTrainerSettings,
  getTrainerAttendance,
  getDemos,
  getTrainerDoubts,
  getTrainerCredentials,
  assignDemo,
  reassignDemo,
  bulkReassignDemos,
  allocateTrainerToStudent,
  assignStudentsToBatch,
  createBatch,
  onDataUpdate,
  getTrainingMaterials,
  updateDemo,
  deleteDemo,
  createDemoMeeting,
  setDemoMeetingLink,
  rescheduleDemo,
  acknowledgeDemo,
  getTeam,
  updateTrainerSettings,
  updateTrainerRoleAccount,
  decideTrainerLeave,
  getLeaderLeaves,
  applyLeaderLeave,
  decideLeaderLeave
} from '../services/api';
import TrainerOrgHierarchyChart from './TrainerOrgHierarchyChart';
import { redirectToWhatsAppWeb } from '../utils/whatsapp';
import CourseSyllabusBoard from './CourseSyllabusBoard';
import ModuleHandoverBoard from './ModuleHandoverBoard';
import MeetingsPanel from './MeetingsPanel';
import TeamMeetingsPanel from './trainer360/TeamMeetingsPanel';
import ClassJoinRequestsPanel from './ClassJoinRequestsPanel';
import MockInterviewDesk from './MockInterviewDesk';
import ClassSessionRoom from './ClassSessionRoom';
import TeamRosterBoard from './TeamRosterBoard';
import UtilizationDashboard from './UtilizationDashboard';
import StaffLoginAttendance from './StaffLoginAttendance';
import HrAttendanceLeavesSection from './HrAttendanceLeavesSection';
import NotificationBell from './NotificationBell';
import BreakControl from './BreakControl';
import WorkSessionCard, { WorkSessionStatusPill } from './WorkSessionCard';
import { StartWorkConfirmationModal, CloseWorkConfirmationModal } from './WorkSessionModals';
import { useWorkSession, formatWorkTimeDisplay } from '../hooks/useWorkSession';
import TrainingLibraryMaterials from './TrainingLibraryMaterials';
import TestSeriesManager from './TestSeriesManager';
import TestQuestionBank from './TestQuestionBank';
import '../styles/trainerTheme.css';
import { CreateBatchModal, AutoGroupBatchModal, BatchDetailModal } from './BatchManagementModals';
import { rosterWeekOf, getWeekRangeString, localDateKey } from '../utils/dateUtils';
import ClassRecordingsPanel from './ClassRecordingsPanel';
import StudentSyllabusMap from './trainer360/StudentSyllabusMap';
import TfConnect from './trainer360/TfConnect';
import RevisionRecoveryDesk from './trainer360/RevisionRecoveryDesk';
import TrainerEodPanel from './trainer360/TrainerEodPanel';
import TopicAllocationPanel from './trainer360/TopicAllocationPanel';
import TopicClassesPanel from './trainer360/TopicClassesPanel';
import NationalCalendarPanel from './trainer360/NationalCalendarPanel';
import { TrainingModulesHome, TrainerMasterPanel, StudentMasterPanel, StudentAttendancePanel, MasteryLabPanel, AcademicAnalyticsPanel, DemoRegionsCard } from './trainer360/TrainingModules';
import TrainerCodiviaPanel from './trainer360/TrainerCodiviaPanel';
import BrandforgeSharePanel from './BrandforgeSharePanel';
import { Share2 as BfShareIcon } from 'lucide-react';
import MyLearning from './trainer360/MyLearning';
import MaterialApprovalQueue from './trainer360/MaterialApprovalQueue';
import { getMaterialApprovals } from '../services/api';
import TrainerRequestsDesk from './trainer360/TrainerRequestsDesk';
import TrainerTeamDesk from './trainer360/TrainerTeamDesk';
import IncentivePayouts from './trainer360/IncentivePayouts';
import AnnouncementsBoard from './trainer360/AnnouncementsBoard';
import QuestionSubmissions from './trainer360/QuestionSubmissions';
import SubjectPods from './trainer360/SubjectPods';
import ExpertNetwork from './trainer360/ExpertNetwork';
import PolicyConfig from './trainer360/PolicyConfig';
import TrainerDocuments from './trainer360/TrainerDocuments';
import { getTrainer360Policy } from '../services/api';
import { setWeakPass } from '../utils/weakStudents';
import { UserCircle2 } from 'lucide-react';
import TrainerHomeOverview from './trainer360/TrainerHomeOverview';
import TodayBatchesCard from './TodayBatchesCard';
import BulkTrainerAllocationModal from './BulkTrainerAllocationModal';
import HrTimingMatch from './HrTimingMatch';
import { hrTimingText, hrTimingClock, slotKey, batchesForStudent, clearBatchFor } from '../utils/hrBatchTiming';
import { Upload as SheetUploadIcon } from 'lucide-react';
import {
  Hourglass as AcLifecycleIcon, BadgeCheck as AcCompletionIcon, CalendarPlus as AcRequestIcon, Repeat as AcRepeatIcon,
  Library as AcMaterialsIcon, FileCheck2 as AcMockIcon, ClipboardCheck as AcPracticeIcon, Medal as AcCertIcon,
  ScrollText as AcAuditIcon, Gauge as AcScoreIcon, Trophy as AcLifetimeIcon
} from 'lucide-react';
import StudentLifecyclePanel from './trainer360/academics/StudentLifecyclePanel';
import TrainingCompletionPanel from './trainer360/academics/TrainingCompletionPanel';
import ClassRequestsPanel from './trainer360/academics/ClassRequestsPanel';
import RepeatedClassesPanel from './trainer360/academics/RepeatedClassesPanel';
import StudyMaterialsPanel from './trainer360/academics/StudyMaterialsPanel';
import ExamsPanel from './trainer360/academics/ExamsPanel';
import CertificationPanel from './trainer360/academics/CertificationPanel';
import SessionAuditPanel from './trainer360/academics/SessionAuditPanel';
import MyScorecardPanel from './trainer360/academics/MyScorecardPanel';
import LifetimeAchievementPanel from './trainer360/academics/LifetimeAchievementPanel';
import { DeadlineBadge } from './trainer360/DeadlineChip';
import { fmtShortDate as fmtDeadline, useCourseDurations, courseDaysFrom, batchEndFor } from '../utils/courseDeadline';
import { TrainerGlobalSearch, TopClock, BranchPill, ChatButton, InboxButton, QuickActions, DarkToggle, AvatarMenu, useTrainerDarkMode } from './trainer360/TrainerTopBar';
import { countStudentsByMode, isClassroomStudent } from '../constants/studentMode';
const MyProfileModal = React.lazy(() => import('./staffdesk/MyProfileModal'));

// Trainer-dashboard section ids (quick actions, My Home cards) → the same pages here
const TRAINER_TO_HEAD_NAV = {
  home: 'overview', students: 'branches', my_calendar: 'national_calendar', scorecard: 'performance_ranking',
  incentives: 'hours_scorecard', placement: 'mastery_lab', student_desk: 'doubts', library: 'lms_library',
  assessments: 'question_bank', attendance: 'trainer_attendance', batch_desk: 'syllabus'
};

export default function TrainerHeadDashboard({
  roleType = 'head', // 'head' | 'manager' | 'tl'
  initialLeaderId = null,
  onBack,
  currentUser,
  onLogout,
  onSwitchDepartment,
  onClose
}) {
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const saved = sessionStorage.getItem(`thoughtflows_trainer_tab_${roleType}`) || 'overview';
      // removed sections open the Overview instead
      if (saved === 'my_home') return 'overview';
      return ['sched_consultations', 'training_modules', 'trainer_master', 'student_master', 'student_attendance', 'academic_analytics', 'training_alerts', 'operational_waste'].includes(saved) ? 'overview' : saved;
    } catch (_) {
      return 'overview';
    }
  });

  // Old links to the separate Question Bank page open Test Series (it has the Question Bank tab)
  useEffect(() => {
    if (activeTab === 'question_bank' && roleType !== 'tl') setActiveTab('test_series');
  }, [activeTab, roleType]);

  // Corner popups (meeting invites) ask to open Meetings
  useEffect(() => {
    const open = (e) => { if (e?.detail === 'meetings') setActiveTab('meetings'); };
    window.addEventListener('tf-open-section', open);
    return () => window.removeEventListener('tf-open-section', open);
  }, []);

  useEffect(() => {
    try {
      if (activeTab) {
        sessionStorage.setItem(`thoughtflows_trainer_tab_${roleType}`, activeTab);
      }
    } catch (_) {}
  }, [activeTab, roleType]);
  const isHeadRole = roleType === 'head';
  const isManagerRole = roleType === 'manager' || currentUser?.trainerRole === 'manager' || /trainer manager|training manager/i.test(currentUser?.role || '') || String(currentUser?.email || '').toLowerCase().includes('.manager@');
  const isTlRole = roleType === 'tl' || currentUser?.trainerRole === 'tl' || /training team lead|trainer team lead|team lead|trainer tl|training tl/i.test(currentUser?.role || '');
  const canManageSyllabus = isHeadRole || isManagerRole || isTlRole;
  // Department Head and Trainer Manager both map trainers to Team Leads and
  // allocate handed-over students to trainers (a manager within their own scope)
  const canMapTrainers = isHeadRole || roleType === 'manager';
  const [syllabusSubTab, setSyllabusSubTab] = useState('progress'); // 'progress' | 'handover'
  const [navOpen, setNavOpen] = useState(false);
  // Weak-student pass mark from Trainer 360 → Policy configuration
  useEffect(() => { getTrainer360Policy().then((p) => setWeakPass(p?.academic?.weakPassMark)).catch(() => {}); }, []);
  // Trainer 360: PPTs waiting for approval (Head / Manager)
  const [pendingPptCount, setPendingPptCount] = useState(0);
  useEffect(() => {
    if (!(isHeadRole || isManagerRole)) return undefined;
    const load = () => getMaterialApprovals().then((d) => setPendingPptCount((d?.items || []).filter((m) => m.approvalStatus === 'pending').length)).catch(() => {});
    load();
    const t = setInterval(load, 120000);
    return () => clearInterval(t);
  }, [isHeadRole, isManagerRole, activeTab]);

  // Active Leader Selection
  const [activeLeaderId, setActiveLeaderId] = useState(() => {
    if (initialLeaderId) return initialLeaderId;
    return currentUser?._id || currentUser?.id || currentUser?.leaderId || '';
  });

  // Live Connected Data State
  const [students, setStudents] = useState([]);
  const [batches, setBatches] = useState([]);
  const [branches, setBranches] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [demos, setDemos] = useState([]);
  const [doubts, setDoubts] = useState([]);
  const [trainerCredentials, setTrainerCredentials] = useState(null);
  const [teamMembers, setTeamMembers] = useState([]);
  const [loading, setLoading] = useState(true);

  // Current user's shift and weekly roster details
  const currentUserName = currentUser?.name || currentUser?.userName || '';
  const myRosterRecord = useMemo(() => {
    if (!currentUserName || !teamMembers.length) return null;
    const uNorm = currentUserName.toLowerCase().trim();
    const uFirst = uNorm.split(' ')[0];
    return teamMembers.find((m) => (m.name || '').toLowerCase().trim() === uNorm) ||
      teamMembers.find((m) => (m.name || '').toLowerCase().trim().startsWith(uFirst)) ||
      null;
  }, [currentUserName, teamMembers]);

  const myWeeklySchedule = useMemo(() => {
    return rosterWeekOf(myRosterRecord);
  }, [myRosterRecord]);

  // Global & Local Filters
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [selectedBatch, setSelectedBatch] = useState('all');
  const [selectedTrainer, setSelectedTrainer] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [doubtStatusFilter, setDoubtStatusFilter] = useState('all'); // 'all' | 'pending' | 'resolved'
  const [leadershipViewMode, setLeadershipViewMode] = useState('cards'); // 'cards' | 'chart'
  const [mappingManagerFilter, setMappingManagerFilter] = useState('all');
  const [mappingTLFilter, setMappingTLFilter] = useState('all');

  // Table Column Filters
  // 1. Branch-Wise Students Table Filters
  const [studentCourseFilter, setStudentCourseFilter] = useState('all');
  const [studentAttendanceFilter, setStudentAttendanceFilter] = useState('all'); // 'all' | 'risk' | 'good'
  const [studentSyllabusFilter, setStudentSyllabusFilter] = useState('all'); // 'all' | 'completed' | 'pending'
  const [studentCertifiedFilter, setStudentCertifiedFilter] = useState('all'); // 'all' | 'certified' | 'uncertified'
  const [studentPlacementFilter, setStudentPlacementFilter] = useState('all'); // 'all' | 'placed' | 'in_course'
  const [studentHandoverFilter, setStudentHandoverFilter] = useState('all'); // 'all' | 'pending' | 'allocated'
  const [studentModeFilter, setStudentModeFilter] = useState('all'); // 'all' | 'online' | 'classroom'

  // Allocation Desk State & Filters
  const [allocationTabFilter, setAllocationTabFilter] = useState('pending'); // 'pending' | 'allocated' | 'all'
  const [allocationBranchFilter, setAllocationBranchFilter] = useState('all');
  const [allocationSearch, setAllocationSearch] = useState('');
  const [allocatingStudent, setAllocatingStudent] = useState(null);
  const [allocationTargetTrainer, setAllocationTargetTrainer] = useState('');
  const [allocationTargetBatch, setAllocationTargetBatch] = useState('');
  const [allocationTargetTiming, setAllocationTargetTiming] = useState('');
  const [allocationTargetBatchId, setAllocationTargetBatchId] = useState('');
  const [allocationBatchMode, setAllocationBatchMode] = useState('existing'); // 'existing' | 'new'
  const [selectedAllocationIds, setSelectedAllocationIds] = useState([]);
  const [loginSelectedIds, setLoginSelectedIds] = useState([]); // Students by Branch: ticked for Copy logins
  const [bulkAllocatingOpen, setBulkAllocatingOpen] = useState(false);
  const [sheetAllocOpen, setSheetAllocOpen] = useState(false);
  const [showCreateBatchModal, setShowCreateBatchModal] = useState(false);
  const [showAutoGroupModal, setShowAutoGroupModal] = useState(false);
  const [inspectBatchTarget, setInspectBatchTarget] = useState(null);
  const [allocationNote, setAllocationNote] = useState('');
  const [allocationSaving, setAllocationSaving] = useState(false);

  // 2. Trainer Attendance & Shift Records Filters
  const [attBranchFilter, setAttBranchFilter] = useState('all');
  const [attShiftFilter, setAttShiftFilter] = useState('all');
  const [attStatusFilter, setAttStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [attPctFilter, setAttPctFilter] = useState('all'); // 'all' | 'high' | 'moderate' | 'low'
  const [attSearch, setAttSearch] = useState('');

  // 3. Trainer & Batch Mapping Filters
  const [mappingBranchFilter, setMappingBranchFilter] = useState('all');
  const [mappingCourseFilter, setMappingCourseFilter] = useState('all');
  const [mappingBatchFilter, setMappingBatchFilter] = useState('all');
  const [mappingSearch, setMappingSearch] = useState('');

  // 4. Batch-Wise Syllabus Progress Breakdown Filters
  const [syllabusBranchFilter, setSyllabusBranchFilter] = useState('all');
  const [syllabusCourseFilter, setSyllabusCourseFilter] = useState('all');
  const [syllabusFacultyFilter, setSyllabusFacultyFilter] = useState('all');
  const [syllabusProgressFilter, setSyllabusProgressFilter] = useState('all'); // 'all' | 'completed' | 'in_progress' | 'zero'
  const [syllabusSearch, setSyllabusSearch] = useState('');

  // 5. Weak Students Report Filters
  const [weakBranchFilter, setWeakBranchFilter] = useState('all');
  const [weakBatchFilter, setWeakBatchFilter] = useState('all');
  const [weakFacultyFilter, setWeakFacultyFilter] = useState('all');
  const [weakReasonFilter, setWeakReasonFilter] = useState('all'); // 'all' | 'assessment' | 'mock' | 'critical'
  const [weakSearch, setWeakSearch] = useState('');

  // 6. Demo Details Table Filters
  const [demoBranchFilter, setDemoBranchFilter] = useState('all');
  const [demoCourseFilter, setDemoCourseFilter] = useState('all');
  const [demoFacultyFilter, setDemoFacultyFilter] = useState('all');
  const [demoStatusFilter, setDemoStatusFilter] = useState('all');
  const [demoSearch, setDemoSearch] = useState('');

  // 7. Leadership Matrix Table Filters
  const [matrixRoleFilter, setMatrixRoleFilter] = useState('all'); // 'all' | 'manager' | 'tl'
  const [matrixZoneFilter, setMatrixZoneFilter] = useState('all');
  const [matrixStatusFilter, setMatrixStatusFilter] = useState('all');
  const [matrixSearch, setMatrixSearch] = useState('');

  // 8. Batches Grid Filters
  const [batchBranchFilter, setBatchBranchFilter] = useState('all');
  const [batchCourseFilter, setBatchCourseFilter] = useState('all');
  const [batchFacultyFilter, setBatchFacultyFilter] = useState('all');
  const [batchSearch, setBatchSearch] = useState('');

  // Reassignment Modal State
  const [reassignDemoTarget, setReassignDemoTarget] = useState(null);
  // Move all of one trainer's upcoming demos to another (e.g. trainer on leave) — Head & Manager
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkMoveForm, setBulkMoveForm] = useState({ fromTrainerId: '', toTrainerId: '', date: '', reason: '' });
  const [bulkMoving, setBulkMoving] = useState(false);
  const [reassignForm, setReassignForm] = useState({ toTrainerId: '', reason: '' });
  const [materials, setMaterials] = useState([]);
  const [demoFilterTab, setDemoFilterTab] = useState('all'); // 'all' | 'mine' | 'scheduled' | 'completed'
  const [demoOutcomeTarget, setDemoOutcomeTarget] = useState(null);
  const [demoOutcomeForm, setDemoOutcomeForm] = useState({ status: 'attended', notes: '' });
  const [savingDemoOutcome, setSavingDemoOutcome] = useState(false);
  const [reassigning, setReassigning] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const flashToast = useCallback((msg, ms = 4000) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), ms);
  }, []);

  // A franchise partner is not staff: no start / close work, breaks or attendance of their own
  const hasSignedInUser = Boolean(currentUser?.name || currentUser?.userName || currentUser?.email) && !currentUser?.franchise;
  // My Profile (trainer details: branch, course, languages, shift, working days, demo availability)
  const [profileOpen, setProfileOpen] = useState(false);
  const workSession = useWorkSession({
    enabled: hasSignedInUser,
    userName: currentUserName,
    branch: currentUser?.branch || '',
    onLogout,
    onClose,
    showToast: flashToast
  });

  // Close mobile navigation drawer on tab switch
  useEffect(() => { setNavOpen(false); }, [activeTab]);

  // Reset selected branch filter when active leader changes
  useEffect(() => { setSelectedBranch('all'); }, [activeLeaderId, roleType]);

  // Load Real Data from Backend
  // Data loads in two waves instead of one all-or-nothing Promise.all, which
  // used to hold the whole dashboard behind the slowest of ten requests.
  // Wave 1 is everything the first screen needs; wave 2 fills in behind it.
  const loadDashboardData = useCallback(() => {
    // --- Wave 1: trainers, batches, branches, students -> first paint ---
    Promise.all([
      // null = failed: what is on screen stays (an empty list closed a running class)
      getStudents({ scope: 'training' }).catch(() => null),
      getBatches().catch(() => null),
      getBranches().catch(() => null),
      getTrainerSettings().catch(() => null)
    ])
      .then(([stData, bData, brData, trData]) => {
        // Pure Real Data: Use trainers returned directly from database / API
        const realTrainers = [...(Array.isArray(trData) ? trData : [])];
        const knownNames = new Set(realTrainers.map((t) => String(t.trainerName || t.name || '').toLowerCase()).filter(Boolean));

        // Supplement with any faculty handling active batches/students in the database if not in trainer collection
        (Array.isArray(bData) ? bData : []).forEach((b) => {
          const bTrName = b.trainer || b.faculty || b.trainerName;
          if (bTrName && !knownNames.has(bTrName.toLowerCase())) {
            knownNames.add(bTrName.toLowerCase());
            realTrainers.push({
              trainerId: b.trainerId || `tr_${bTrName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
              trainerName: bTrName,
              branchName: b.branch || '',
              courseKey: b.course || '',
              role: 'Faculty Trainer',
              active: true
            });
          }
        });

        // Only students HR has handed over to training (or already allocated)
        if (stData) setStudents(handedOverOnly(stData));
        if (Array.isArray(bData)) setBatches(bData);
        if (Array.isArray(brData)) setBranches(brData);
        if (trData) setTrainers(realTrainers);
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    // --- Wave 2: secondary panels, each applied the moment it arrives ---
    getTrainerAttendance().then((d) => setAttendanceRecords(Array.isArray(d) ? d : [])).catch(() => {});
    getDemos().then((d) => setDemos(Array.isArray(d) ? d : [])).catch(() => {});
    getTrainerDoubts().then((d) => setDoubts(Array.isArray(d) ? d : [])).catch(() => {});
    getTrainerCredentials().then((d) => { if (d) setTrainerCredentials(d); }).catch(() => {});
    getTrainingMaterials().then((d) => { if (Array.isArray(d)) setMaterials(d); }).catch(() => {});
    getTeam({ departmentCode: 'ACAD' }).then((d) => { if (Array.isArray(d)) setTeamMembers(d); }).catch(() => {});
  }, []);

  useEffect(() => {
    loadDashboardData();
    const unsub = onDataUpdate((entity) => {
      if (['students', 'batches', 'trainers', 'demos', 'doubts', 'trainer_attendance', 'team', 'trainer_settings', 'materials'].includes(entity)) {
        loadDashboardData();
      }
    });
    return () => unsub();
  }, [loadDashboardData]);

  // ================= HEAD OF TRAINER: TEAM STRUCTURE ASSIGNMENT =================
  const [savingAssignment, setSavingAssignment] = useState('');

  // Reassign which Manager a Team Lead reports to
  const handleAssignTlManager = async (tl, managerIdValue) => {
    const manager = trainerManagersList.find((m) => String(m.id) === String(managerIdValue));
    setSavingAssignment(`tl_${tl.id}`);
    try {
      await updateTrainerRoleAccount(tl.id, {
        managerId: manager ? manager.id : '',
        managerName: manager ? manager.name : '',
        zone: manager ? manager.zone : tl.zone,
        zoneLabel: manager ? manager.zoneLabel : tl.zoneLabel
      });
      flashToast(manager ? `${tl.name} now reports to ${manager.name}.` : `Removed ${tl.name}'s reporting manager.`);
      loadDashboardData();
    } catch (err) {
      flashToast(err?.response?.data?.error || `Could not update ${tl.name}'s reporting manager.`);
    } finally {
      setSavingAssignment('');
    }
  };

  // Reassign which Team Lead a Trainer reports to (manager/zone cascade from the TL)
  const handleAssignTrainerTl = async (trainer, tlIdValue) => {
    const tl = trainerTLsList.find((t) => String(t.id) === String(tlIdValue));
    const trainerKey = trainer.trainerId || trainer.id;
    setSavingAssignment(`trainer_${trainerKey}`);
    try {
      await updateTrainerSettings(trainerKey, {
        teamLeadId: tl ? tl.id : '',
        teamLeadName: tl ? tl.name : '',
        managerId: tl ? tl.managerId : '',
        managerName: tl ? tl.managerName : '',
        zone: tl ? tl.zone : '',
        zoneLabel: tl ? tl.zoneLabel : ''
      });
      flashToast(tl ? `${trainer.trainerName} now reports to ${tl.name}.` : `Removed ${trainer.trainerName}'s Team Lead.`);
      loadDashboardData();
    } catch (err) {
      flashToast(err?.response?.data?.error || `Could not update ${trainer.trainerName}'s Team Lead.`);
    } finally {
      setSavingAssignment('');
    }
  };

  // Managing Manager from the Trainer ↔ Batch mapping table: a trainer with a
  // Team Lead takes the TL's manager (so this re-points the whole TL squad);
  // a trainer without a TL gets the manager directly.
  const findTrainerTl = (trainer) => trainerTLsList.find((tl) => trainer.teamLeadId && (String(tl.id) === String(trainer.teamLeadId) || tl.name === trainer.teamLeadId))
    || trainerTLsList.find((tl) => trainer.teamLeadName && tl.name.toLowerCase() === String(trainer.teamLeadName).toLowerCase());
  const handleAssignTrainerManager = async (trainer, managerIdValue) => {
    const tl = findTrainerTl(trainer);
    if (tl) {
      const manager = trainerManagersList.find((m) => String(m.id) === String(managerIdValue));
      if (!window.confirm(`${trainer.trainerName} reports to Team Lead ${tl.name}. Set ${manager ? manager.name : 'no manager'} as the manager for ${tl.name} and all of ${tl.name}'s trainers?`)) return;
      await handleAssignTlManager(tl, managerIdValue);
      return;
    }
    const manager = trainerManagersList.find((m) => String(m.id) === String(managerIdValue));
    const trainerKey = trainer.trainerId || trainer.id;
    setSavingAssignment(`trainer_${trainerKey}`);
    try {
      await updateTrainerSettings(trainerKey, { managerId: manager ? manager.id : '', managerName: manager ? manager.name : '' });
      flashToast(manager ? `${trainer.trainerName} now reports to ${manager.name}.` : `Removed ${trainer.trainerName}'s manager.`);
      loadDashboardData();
    } catch (err) {
      flashToast(err?.response?.data?.error || `Could not update ${trainer.trainerName}'s manager.`);
    } finally {
      setSavingAssignment('');
    }
  };

  // ================= SCOPING LOGIC BASED ON ROLE =================
  // 1. Scoped Trainers
  const scopedTrainers = useMemo(() => {
    let list = trainers;
    const userBranches = (currentUser?.branches || (currentUser?.branch ? [currentUser.branch] : [])).map((b) => String(b).toLowerCase().trim()).filter(Boolean);
    const targetLeaderId = activeLeaderId || currentUser?._id || currentUser?.id;

    if (roleType === 'manager') {
      if (targetLeaderId || userBranches.length > 0) {
        const filtered = list.filter((t) => {
          if (targetLeaderId && (t.managerId === targetLeaderId || t.reportingManagerId === targetLeaderId)) return true;
          if (userBranches.length > 0) {
            const tb = String(t.branchName || t.branch || '').toLowerCase();
            return userBranches.some((b) => tb.includes(b));
          }
          return false;
        });
        if (filtered.length > 0) list = filtered;
      }
    } else if (roleType === 'tl') {
      if (targetLeaderId || userBranches.length > 0) {
        const filtered = list.filter((t) => {
          if (targetLeaderId && (t.teamLeadId === targetLeaderId || t.reportingTLId === targetLeaderId)) return true;
          if (userBranches.length > 0) {
            const tb = String(t.branchName || t.branch || '').toLowerCase();
            return userBranches.some((b) => tb.includes(b));
          }
          return false;
        });
        if (filtered.length > 0) list = filtered;
      }
    }
    return list;
  }, [trainers, roleType, activeLeaderId, currentUser]);

  const scopedTrainerNames = useMemo(() => {
    return scopedTrainers.map((t) => t.trainerName || t.name).filter(Boolean);
  }, [scopedTrainers]);

  const scopedTrainerIds = useMemo(() => {
    return scopedTrainers.map((t) => t.trainerId || t.id).filter(Boolean);
  }, [scopedTrainers]);

  // ================= TRAINER LEAVE REQUESTS (HEAD, MANAGER, TL) =================
  const [leaveFilter, setLeaveFilter] = useState('pending');
  const [leaveDecidingId, setLeaveDecidingId] = useState('');
  const [coverLeave, setCoverLeave] = useState(null); // approved leave → transfer its classes to free trainers
  const scopedLeaveRequests = useMemo(() => {
    const out = [];
    scopedTrainers.forEach((t) => (t.leaves || []).forEach((l) => out.push({
      ...l,
      status: l.status || 'approved',
      trainerId: t.trainerId || t.id,
      trainerName: t.trainerName || t.name,
      branchName: t.branchName || t.branch || '',
      teamLeadName: t.teamLeadName || '',
      managerName: t.managerName || ''
    })));
    return out.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [scopedTrainers]);
  // Manager / TL own leave → decided only by the Department Head of Training
  const [leaderLeaves, setLeaderLeaves] = useState([]);
  const [leaderLeaveForm, setLeaderLeaveForm] = useState({ leaveType: 'Casual Leave', from: '', to: '', reason: '' });
  const [leaderLeaveBusy, setLeaderLeaveBusy] = useState(false);
  const loadLeaderLeaves = useCallback(() => {
    getLeaderLeaves().then((d) => setLeaderLeaves(Array.isArray(d) ? d : [])).catch(() => setLeaderLeaves([]));
  }, []);
  useEffect(() => {
    loadLeaderLeaves();
    const unsub = onDataUpdate((entity) => { if (entity === 'leader_leaves' || entity === 'approvals') loadLeaderLeaves(); });
    return () => unsub();
  }, [loadLeaderLeaves, roleType]);
  const submitLeaderLeave = async () => {
    if (!leaderLeaveForm.from) { flashToast('Pick a start date'); return; }
    if (!leaderLeaveForm.reason.trim()) { flashToast('Please give a reason'); return; }
    setLeaderLeaveBusy(true);
    try {
      await applyLeaderLeave(leaderLeaveForm);
      setLeaderLeaveForm({ leaveType: 'Casual Leave', from: '', to: '', reason: '' });
      flashToast('✓ Leave request sent to the Department Head of Training.');
      loadLeaderLeaves();
    } catch (err) {
      flashToast(err?.response?.data?.error || 'Could not send the leave request.');
    } finally {
      setLeaderLeaveBusy(false);
    }
  };
  const handleLeaderLeaveDecision = async (ap, action) => {
    let note = '';
    if (action === 'rejected') note = window.prompt(`Reason for rejecting ${ap.requestedBy}'s leave (optional):`, '') || '';
    setLeaveDecidingId(ap._id);
    try {
      await decideLeaderLeave(ap._id, action, note);
      flashToast(action === 'approved' ? `Approved ${ap.requestedBy}'s leave.` : action === 'rejected' ? `Rejected ${ap.requestedBy}'s leave.` : 'Moved back to pending.');
      loadLeaderLeaves();
    } catch (err) {
      flashToast(err?.response?.data?.error || 'Could not update the leave request.');
    } finally {
      setLeaveDecidingId('');
    }
  };
  const pendingLeaderLeaveCount = isHeadRole ? leaderLeaves.filter((a) => a.status === 'pending').length : 0;
  const pendingLeaveCount = scopedLeaveRequests.filter((l) => l.status === 'pending').length + pendingLeaderLeaveCount;
  const visibleLeaveRequests = leaveFilter === 'all' ? scopedLeaveRequests : scopedLeaveRequests.filter((l) => l.status === leaveFilter);
  const handleLeaveDecision = async (leave, action) => {
    if (!leave?._id || !leave.trainerId) return;
    let note = '';
    if (action === 'rejected') {
      note = window.prompt(`Reason for rejecting ${leave.trainerName}'s leave (optional):`, '') || '';
    }
    setLeaveDecidingId(leave._id);
    try {
      const res = await decideTrainerLeave(leave.trainerId, leave._id, action, note);
      if (res?.trainer) {
        setTrainers((prev) => prev.map((t) => ((t.trainerId || t.id) === leave.trainerId ? { ...t, leaves: res.trainer.leaves } : t)));
      }
      flashToast(action === 'approved' ? `Approved ${leave.trainerName}'s leave.` : action === 'rejected' ? `Rejected ${leave.trainerName}'s leave.` : 'Moved back to pending.');
      // Approved: ask straight away who takes this trainer's classes during the leave
      if (action === 'approved') setCoverLeave(leave);
    } catch (err) {
      flashToast(err?.response?.data?.error || 'Could not update the leave request.');
    } finally {
      setLeaveDecidingId('');
    }
  };

  // 2. Scoped Branches — Derived 100% dynamically from real database records and user scope
  const scopedBranchNames = useMemo(() => {
    // Collect all real branches present in the database
    const allDbBranches = new Set();
    branches.forEach((b) => {
      const bName = b.name || b.branchName || b.branch;
      if (bName) allDbBranches.add(bName);
    });
    students.forEach((s) => {
      const sBranch = s.branch || s.location || s.leadBranch;
      if (sBranch) allDbBranches.add(sBranch);
    });
    batches.forEach((b) => {
      if (b.branch) allDbBranches.add(b.branch);
    });
    trainers.forEach((t) => {
      const tBranch = t.branchName || t.branch;
      if (tBranch) allDbBranches.add(tBranch);
    });

    if (roleType === 'head') {
      return Array.from(allDbBranches).filter(Boolean).sort();
    }

    // For Manager / TL: strictly filter to their authorized branches
    const userBranches = new Set();
    if (currentUser?.branches && Array.isArray(currentUser.branches)) {
      currentUser.branches.forEach((b) => b && userBranches.add(b));
    }
    if (currentUser?.branch) {
      userBranches.add(currentUser.branch);
    }
    // Also include branches of faculty assigned to this leader
    scopedTrainers.forEach((t) => {
      const tb = t.branchName || t.branch;
      if (tb) userBranches.add(tb);
    });

    // If user has specific branch assignments, return only those that exist
    if (userBranches.size > 0) {
      return Array.from(userBranches).filter(Boolean).sort();
    }

    return Array.from(allDbBranches).filter(Boolean).sort();
  }, [roleType, branches, students, batches, trainers, scopedTrainers, currentUser]);

  // Active Leader Config — Dynamically derived 100% from authenticated profile (placed after scopedTrainers and scopedBranchNames)
  const currentLeader = useMemo(() => {
    const rawName = currentUser?.name || currentUser?.userName || '';
    const userRole = currentUser?.role || currentUser?.trainerRole || '';
    const userBranch = currentUser?.branch || '';
    const initialBadge = rawName ? rawName.slice(0, 2).toUpperCase() : (roleType === 'head' ? 'HT' : roleType === 'manager' ? 'TM' : 'TL');

    if (roleType === 'head') {
      return {
        id: currentUser?._id || currentUser?.id || 'head',
        name: rawName || 'Department Head',
        roleTitle: 'Head of Training Department',
        roleCategory: 'TRAINER HEAD',
        badge: initialBadge,
        scopeLabel: `Consolidated Academy · ${scopedBranchNames.length} Branches · ${scopedTrainers.length} Faculty`,
        zone: 'All Regions Nationwide'
      };
    }
    if (roleType === 'manager') {
      return {
        id: currentUser?._id || currentUser?.id || 'manager',
        name: rawName || 'Training Manager',
        roleTitle: userRole || 'Training Manager',
        roleCategory: 'TRAINER MANAGER',
        badge: initialBadge,
        scopeLabel: `${scopedBranchNames.length} Assigned Branches · ${scopedTrainers.length} Faculty`,
        zone: scopedBranchNames.length ? scopedBranchNames.join(', ') : 'Assigned Region'
      };
    }
    return {
      id: currentUser?._id || currentUser?.id || 'tl',
      name: rawName || 'Team Lead',
      roleTitle: userRole || 'Trainer Team Lead',
      roleCategory: 'TRAINER TEAM LEAD',
      badge: initialBadge,
      scopeLabel: `${scopedBranchNames.length} Pod Branches · ${scopedTrainers.length} Faculty`,
      zone: userBranch || (scopedBranchNames.length ? scopedBranchNames.join(', ') : 'Assigned Pod')
    };
  }, [roleType, currentUser, scopedBranchNames, scopedTrainers]);

  // 3. Scoped Batches (batches handled by scoped trainers or in scoped branches)
  // Batches this leader created or teaches always belong to their own view
  const myBatchKeys = useMemo(() => {
    const ids = [currentUser?._id, currentUser?.id, currentUser?.trainerId, currentUser?.leaderId, activeLeaderId].filter(Boolean).map(String);
    const name = String(currentUser?.name || currentUser?.userName || '').trim().toLowerCase();
    return { ids, name };
  }, [currentUser, activeLeaderId]);
  const isMyBatch = useCallback((b) => {
    if (b.trainerId && myBatchKeys.ids.includes(String(b.trainerId))) return true;
    const by = String(b.createdBy || '').trim().toLowerCase();
    return Boolean(myBatchKeys.name && by && by === myBatchKeys.name);
  }, [myBatchKeys]);
  // Manager / TL batch screen: "My team" (default) or "All batches"
  const [batchScopeAll, setBatchScopeAll] = useState(false);

  const scopedBatches = useMemo(() => {
    // Franchise partner: the server already sent only their branch
    if (roleType === 'head' || currentUser?.franchise) return batches;
    return batches.filter((b) => {
      if (isMyBatch(b)) return true;
      const bTrainer = String(b.trainer || b.faculty || '').toLowerCase();
      if (scopedTrainerNames.some((stn) => bTrainer.includes(stn.toLowerCase()))) return true;
      if (b.trainerId && scopedTrainerIds.includes(b.trainerId)) return true;
      const bBranch = String(b.branch || '').toLowerCase();
      return scopedBranchNames.some((sbn) => sbn.toLowerCase() === bBranch);
    });
  }, [batches, roleType, scopedTrainerNames, scopedTrainerIds, scopedBranchNames, isMyBatch, currentUser]);

  // 4. Scoped Students (students handled by scoped trainers or in scoped batches/branches)
  // Who "me" is for a handover: HR picks a Department Head of Training / Manager
  // by name (headOfTrainer) and sometimes id (headOfTrainerId)
  const myLeaderKeys = useMemo(() => {
    const ids = [currentUser?._id, currentUser?.id, currentUser?.leaderId, activeLeaderId].filter(Boolean).map((v) => String(v).toLowerCase());
    const nm = String(currentUser?.name || currentUser?.userName || '').trim().toLowerCase();
    return { ids, name: nm, first: nm.split(/\s+/)[0] || '' };
  }, [currentUser, activeLeaderId]);
  const isHandedToMe = useCallback((s) => {
    const hid = String(s.headOfTrainerId || '').toLowerCase();
    if (hid && myLeaderKeys.ids.includes(hid)) return true;
    const h = String(s.headOfTrainer || '').trim().toLowerCase();
    if (!h || !myLeaderKeys.name) return false;
    const hFirst = h.split(/\s+/)[0];
    return h === myLeaderKeys.name || myLeaderKeys.name.includes(h) || h.includes(myLeaderKeys.name) || (hFirst.length >= 4 && hFirst === myLeaderKeys.first);
  }, [myLeaderKeys]);

  const scopedStudents = useMemo(() => {
    if (roleType === 'head' || currentUser?.franchise) return students;
    return students.filter((s) => {
      // Students HR handed over to this Manager / TL by name
      if (isHandedToMe(s)) return true;
      if (s.trainerId && scopedTrainerIds.includes(s.trainerId)) return true;
      const sTrainer = String(s.trainer || s.faculty || '').toLowerCase();
      if (scopedTrainerNames.some((stn) => sTrainer.includes(stn.toLowerCase()))) return true;
      const sBatch = String(s.batch || s.batchName || s.batchId || '').toLowerCase();
      if (scopedBatches.some((sb) => String(sb.name || sb.batchId || '').toLowerCase() === sBatch)) return true;
      // Branch can sit in branch, location or leadBranch, and be written short or long
      // ("Ameerpet" vs "Hyderabad - Ameerpet")
      const sBranches = [s.branch, s.location, s.leadBranch].map((b) => String(b || '').trim().toLowerCase()).filter(Boolean);
      return scopedBranchNames.some((sbn) => {
        const b = String(sbn || '').trim().toLowerCase();
        return b && sBranches.some((x) => x === b || x.includes(b) || b.includes(x));
      });
    });
  }, [students, roleType, scopedTrainerIds, scopedTrainerNames, scopedBatches, scopedBranchNames, isHandedToMe, currentUser]);

  // Milestone Status Classifiers
  const isStudentPlaced = useCallback((s) => {
    if (!s) return false;
    if (s.statusGroup === 'placed') return true;
    if (s.isPlaced === true || s.placementStage === 7) return true;
    const pl = String(s.placementStatus || '').toLowerCase();
    return pl.includes('placed') || pl.includes('joined') || pl.includes('offer');
  }, []);

  const isStudentCertified = useCallback((s) => {
    if (!s) return false;
    if (s.isCertified === true || Boolean(s.certifiedAt)) return true;
    const c = String(s.certified || '').toLowerCase();
    return c.includes('certified') && !c.includes('non');
  }, []);

  const isStudentSyllabusCompleted = useCallback((s) => {
    if (!s) return false;
    if (s.syllabusCompleted === true || Boolean(s.syllabusCompletedAt)) return true;
    if (Number(s.syllabusPercentage ?? 0) >= 100) return true;
    const sys = String(s.syllabusStatus || '').toLowerCase();
    return sys === 'completed' || sys === 'done';
  }, []);

  const isStudentHandedOver = useCallback((st) => {
    if (!st) return false;
    const h = String(st.handoverStatus || '');
    return (
      h === 'Handed Over to Department Head of Training' ||
      h === 'Handed Over to Head of Trainer' ||
      (h === 'Sent to Training' && !st.trainerId) ||
      Boolean(st.headOfTrainer && !st.trainerId)
    );
  }, []);

  // "Active" = currently in training, which only applies once HR has actually
  // handed the student over to the Training department (not just admitted/enrolled).
  const isStudentActive = useCallback((s) => {
    if (!s) return false;
    if (isStudentPlaced(s)) return false;
    const st = String(s.status || s.statusGroup || '').toLowerCase();
    if (['discontinued', 'dropped', 'inactive', 'cancelled', 'withdrawn'].includes(st)) return false;
    const handedOverToTraining = isStudentHandedOver(s) || s.handoverStatus === 'Sent to Training' || Boolean(s.headOfTrainer);
    return handedOverToTraining;
  }, [isStudentPlaced, isStudentHandedOver]);

  const pendingAllocationStudents = useMemo(() => {
    return scopedStudents.filter((st) => isStudentHandedOver(st) && !st.trainerId);
  }, [scopedStudents, isStudentHandedOver]);

  const allocatedStudents = useMemo(() => {
    return scopedStudents.filter((st) => Boolean(st.trainerId || st.trainer || st.faculty));
  }, [scopedStudents]);

  const allHandedOverStudents = useMemo(() => {
    return scopedStudents.filter((st) => isStudentHandedOver(st) || st.handoverStatus === 'Sent to Training' || Boolean(st.headOfTrainer));
  }, [scopedStudents, isStudentHandedOver]);

  // Timings HR selected, for the filter: same time however it was typed
  const [allocationTimingFilter, setAllocationTimingFilter] = useState('all');
  const allocationTabList = allocationTabFilter === 'pending' ? pendingAllocationStudents : allocationTabFilter === 'allocated' ? allocatedStudents : allHandedOverStudents;
  const allocationTimingOptions = useMemo(() => {
    const by = new Map();
    allocationTabList.forEach((st) => {
      const key = slotKey(hrTimingText(st)) || 'none';
      const row = by.get(key) || { key, label: key === 'none' ? 'Timing not selected' : hrTimingClock(st), n: 0 };
      row.n += 1;
      by.set(key, row);
    });
    return [...by.values()].sort((a, b) => (a.key === 'none') - (b.key === 'none') || parseInt(a.key, 10) - parseInt(b.key, 10));
  }, [allocationTabList]);

  // Open the allocate window for one or more students, starting from the timing HR selected
  const openAllocation = (list, single = true) => {
    const first = list[0];
    if (!first) return;
    const sameTime = list.every((s) => slotKey(hrTimingText(s)) === slotKey(hrTimingText(first)));
    const fits = !first.batchId && sameTime ? list.map((s) => clearBatchFor(s, scopedBatches)) : [];
    const match = fits.length && fits.every((f) => f && f.id === fits[0]?.id) ? fits[0].id : '';
    const batchId = (single && first.batchId) || match;
    setAllocatingStudent(single ? first : null);
    setBulkAllocatingOpen(!single);
    setAllocationBatchMode(batchId || (sameTime && batchesForStudent(first, scopedBatches).length) ? 'existing' : 'new');
    setAllocationTargetBatchId(batchId || '');
    setAllocationTargetTrainer(first.trainerId || '');
    setAllocationTargetBatch(single ? (first.batchName || first.batch || '') : '');
    setAllocationTargetTiming(sameTime ? hrTimingClock(first) : '');
    setAllocationNote(single ? (first.trainerNote || first.handoverNote || '') : '');
  };
  const allocationTargets = bulkAllocatingOpen
    ? scopedStudents.filter((s) => selectedAllocationIds.includes(s.studentId || s._id))
    : (allocatingStudent ? [allocatingStudent] : []);

  const displayedAllocationList = useMemo(() => {
    let list = [];
    if (allocationTabFilter === 'pending') {
      list = pendingAllocationStudents;
    } else if (allocationTabFilter === 'allocated') {
      list = allocatedStudents;
    } else {
      list = allHandedOverStudents;
    }

    if (allocationBranchFilter !== 'all') {
      const bFilter = allocationBranchFilter.toLowerCase();
      list = list.filter((st) => {
        const b = String(st.branch || st.location || st.leadBranch || '').toLowerCase();
        return b === bFilter || b.includes(bFilter) || bFilter.includes(b);
      });
    }

    if (allocationTimingFilter !== 'all') list = list.filter((st) => (slotKey(hrTimingText(st)) || 'none') === allocationTimingFilter);

    if (allocationSearch.trim()) {
      const q = allocationSearch.toLowerCase();
      list = list.filter((st) => {
        return (
          String(st.name || '').toLowerCase().includes(q) ||
          String(st.studentId || '').toLowerCase().includes(q) ||
          String(st.phone || '').includes(q) ||
          String(st.course || '').toLowerCase().includes(q) ||
          String(st.trainerNote || st.handoverNote || '').toLowerCase().includes(q)
        );
      });
    }

    return list;
  }, [allocationTabFilter, pendingAllocationStudents, allocatedStudents, allHandedOverStudents, allocationBranchFilter, allocationTimingFilter, allocationSearch]);

  const handleConfirmAllocation = async () => {
    const isBulk = bulkAllocatingOpen && selectedAllocationIds.length > 0;
    const targets = isBulk ? selectedAllocationIds : (allocatingStudent ? [allocatingStudent.studentId || allocatingStudent._id] : []);
    if (!targets.length) return;
    if (allocationBatchMode === 'existing' && !allocationTargetBatchId) {
      flashToast('⚠ Select an existing batch or switch to Create New Batch');
      return;
    }
    if (allocationBatchMode === 'new' && !allocationTargetTrainer) {
      flashToast('⚠ Select a trainer');
      return;
    }
    if (allocationBatchMode === 'new' && targets.length > 1 && !allocationTargetTiming.trim()) {
      flashToast('⚠ Enter the batch time');
      return;
    }
    setAllocationSaving(true);
    try {
      if (allocationBatchMode === 'existing') {
        await assignStudentsToBatch(allocationTargetBatchId, {
          studentIds: targets,
          allowOverflow: true,
          note: allocationNote
        });
        const chosenBatch = scopedBatches.find((b) => (b._id || b.id || b.batchName) === allocationTargetBatchId);
        flashToast(`✓ Grouped ${targets.length} student(s) into "${chosenBatch?.batchName || allocationTargetBatchId}"`);
      } else if (targets.length > 1) {
        const firstStudent = scopedStudents.find((s) => (s.studentId || s._id) === targets[0]);
        const tr = scopedTrainers.find((t) => (t.trainerId || t.id) === allocationTargetTrainer);
        const courseVal = firstStudent?.course || 'CPC';
        const timeVal = allocationTargetTiming || hrTimingClock(firstStudent);
        await createBatch({
          batchName: allocationTargetBatch || `${courseVal} · ${timeVal} · ${tr?.trainerName || tr?.name || 'Trainer'}`,
          course: courseVal,
          trainerId: allocationTargetTrainer,
          scheduledTime: timeVal,
          mode: firstStudent?.mode || 'Online',
          branch: firstStudent?.branch || tr?.branchName || '',
          studentIds: targets,
          allowOverflow: true,
          notes: allocationNote
        });
        flashToast(`✓ Created batch with ${targets.length} student(s) under ${tr?.trainerName || tr?.name || 'Faculty'}`);
      } else {
        const tr = scopedTrainers.find((t) => (t.trainerId || t.id) === allocationTargetTrainer);
        await allocateTrainerToStudent(targets[0], {
          trainerId: allocationTargetTrainer,
          trainerName: tr?.trainerName || tr?.name || 'Faculty',
          batchName: allocationTargetBatch || allocatingStudent?.batchName || `${allocatingStudent?.course || 'CPC'} · ${allocationTargetTiming || allocatingStudent?.batchTiming || 'Regular'}`,
          batchTiming: allocationTargetTiming || allocatingStudent?.batchTiming || '',
          trainerNote: allocationNote || allocatingStudent?.trainerNote || '',
          allocatedBy: currentUserName || (isHeadRole ? 'Department Head of Training' : 'Trainer Manager')
        });
        flashToast(`✓ ${allocatingStudent?.name || 'Student'} allocated to ${tr?.trainerName || tr?.name || 'Faculty'}`);
      }
      setAllocatingStudent(null);
      setBulkAllocatingOpen(false);
      setSelectedAllocationIds([]);
      setAllocationTargetTrainer('');
      setAllocationTargetBatch('');
      setAllocationTargetTiming('');
      setAllocationTargetBatchId('');
      setAllocationNote('');
      loadDashboardData();
    } catch (err) {
      flashToast(err?.response?.data?.error || `Allocation failed: ${err.message}`);
    } finally {
      setAllocationSaving(false);
    }
  };

  // Scoped Overall 5 Milestone Metrics (Head: all branches; Manager: their branches; TL: their branches)
  const studentMilestoneStats = useMemo(() => {
    const total = scopedStudents.length;
    const active = scopedStudents.filter(isStudentActive).length;
    const syllabusDone = scopedStudents.filter(isStudentSyllabusCompleted).length;
    const certified = scopedStudents.filter(isStudentCertified).length;
    const placed = scopedStudents.filter(isStudentPlaced).length;

    return {
      total,
      active,
      syllabusDone,
      certified,
      placed
    };
  }, [scopedStudents, isStudentActive, isStudentSyllabusCompleted, isStudentCertified, isStudentPlaced]);

  // Online vs Classroom split (scoped like the milestone counts above)
  const studentModeStats = useMemo(() => {
    const all = countStudentsByMode(scopedStudents);
    const activeList = scopedStudents.filter(isStudentActive);
    const activeClassroom = activeList.filter(isClassroomStudent).length;
    return {
      online: all.online,
      classroom: all.classroom,
      activeOnline: activeList.length - activeClassroom,
      activeClassroom
    };
  }, [scopedStudents, isStudentActive]);

  // Selected Branch Milestones
  const selectedBranchMilestones = useMemo(() => {
    const list = selectedBranch === 'all'
      ? scopedStudents
      : scopedStudents.filter((s) => {
          const sBranch = String(s.branch || s.location || s.leadBranch || '').toLowerCase();
          return sBranch === selectedBranch.toLowerCase() || sBranch.includes(selectedBranch.toLowerCase());
        });

    return {
      total: list.length,
      active: list.filter(isStudentActive).length,
      syllabusDone: list.filter(isStudentSyllabusCompleted).length,
      certified: list.filter(isStudentCertified).length,
      placed: list.filter(isStudentPlaced).length,
    };
  }, [selectedBranch, scopedStudents, isStudentActive, isStudentSyllabusCompleted, isStudentCertified, isStudentPlaced]);

  // 1. Branch-Wise Computed Stats
  const branchWiseReport = useMemo(() => {
    return scopedBranchNames.map((branchName) => {
      const branchStudents = scopedStudents.filter((s) => {
        const sBranch = String(s.branch || s.location || s.leadBranch || '').toLowerCase();
        return sBranch === branchName.toLowerCase() || sBranch.includes(branchName.toLowerCase());
      });
      const branchBatches = scopedBatches.filter(
        (b) => String(b.branch || '').toLowerCase() === branchName.toLowerCase()
      );
      const branchTrainers = scopedTrainers.filter(
        (t) => String(t.branchName || t.branch || '').toLowerCase() === branchName.toLowerCase()
      );
      const weakCount = branchStudents.filter((s) => weakStatusOf(s).isWeak).length;

      const totalStudents = branchStudents.length;
      const { online: onlineStudents, classroom: classroomStudents } = countStudentsByMode(branchStudents);
      const activeStudents = branchStudents.filter(isStudentActive).length;
      const syllabusCompleted = branchStudents.filter(isStudentSyllabusCompleted).length;
      const certified = branchStudents.filter(isStudentCertified).length;
      const placed = branchStudents.filter(isStudentPlaced).length;

      return {
        branchName,
        totalStudents,
        onlineStudents,
        classroomStudents,
        activeStudents,
        syllabusCompleted,
        certified,
        placed,
        totalBatches: branchBatches.length,
        totalTrainers: branchTrainers.length,
        weakCount,
        syllabusDoneCount: syllabusCompleted,
        students: branchStudents
      };
    });
  }, [scopedBranchNames, scopedStudents, scopedBatches, scopedTrainers, isStudentActive, isStudentSyllabusCompleted, isStudentCertified, isStudentPlaced]);

  // 2. Batch-Wise Details
  const batchWiseReport = useMemo(() => {
    const source = roleType !== 'head' && batchScopeAll ? batches : scopedBatches;
    const pool = roleType !== 'head' && batchScopeAll ? students : scopedStudents;
    return source.map((b) => {
      const bKey = String(b.name || b.batchName || b.batchId || '').toLowerCase();
      const bObjId = String(b._id || b.id || '');
      const batchStudents = pool.filter(
        (s) => (bObjId && s.batchId === bObjId) || String(s.batch || s.batchName || s.batchId || '').toLowerCase() === bKey
      );
      const studentsWithAtt = batchStudents.filter((s) => s.attendancePct != null || s.attendancePercentage != null || s.attendance != null);
      const avgAttendance = studentsWithAtt.length
        ? Math.round(
            studentsWithAtt.reduce(
              (acc, s) => acc + Number(s.attendancePct ?? s.attendancePercentage ?? s.attendance),
              0
            ) / studentsWithAtt.length
          )
        : (b.avgAttendance ?? null);

      const studentsWithScore = batchStudents.filter((s) => s.assessmentScore != null || s.averageScore != null || s.score != null);
      const avgScore = studentsWithScore.length
        ? Math.round(
            studentsWithScore.reduce((acc, s) => acc + Number(s.assessmentScore ?? s.averageScore ?? s.score), 0) /
              studentsWithScore.length
          )
        : null;
      const weakInBatch = batchStudents.filter((s) => weakStatusOf(s).isWeak);
      const completedSyllabusCount = batchStudents.filter(
        (s) => Boolean(s.syllabusCompleted) || Number(s.syllabusProgressPct ?? s.syllabusPercentage ?? 0) >= 100 || s.syllabusStatus === 'Completed'
      ).length;
      const avgProgress = batchStudents.length
        ? Math.round(
            batchStudents.reduce((acc, s) => acc + (s.syllabusCompleted ? 100 : Number(s.syllabusProgressPct ?? s.syllabusPercentage ?? 0)), 0) / batchStudents.length
          )
        : (b.avgProgress ?? 0);

      return {
        ...b,
        batchName: b.name || b.batchName || b.batchId,
        enrolledCount: batchStudents.length || b.enrolledCount || (typeof b.students === 'number' ? b.students : 0),
        createdByMe: isMyBatch(b),
        students: batchStudents,
        avgAttendance,
        avgProgress,
        avgScore,
        weakCount: weakInBatch.length,
        weakStudents: weakInBatch,
        completedSyllabusCount,
        pendingSyllabusCount: Math.max(0, batchStudents.length - completedSyllabusCount)
      };
    });
  }, [scopedBatches, scopedStudents, batches, students, batchScopeAll, roleType, isMyBatch]);

  // 3. Weak Students Report
  // Weak = assessment average or mock interview score below the pass mark (utils/weakStudents.js)
  const allWeakStudents = useMemo(() => {
    return scopedStudents
      .map((s) => ({ s, w: weakStatusOf(s) }))
      .filter(({ w }) => w.isWeak)
      .map(({ s, w }) => ({
        ...s,
        weak: w,
        assessmentPct: w.assessment,
        mockPct: w.mock,
        weakLevel: w.level,
        learningProgress: s.completedModules || s.currentModule || '',
        attentionReason: w.reason
      }))
      .sort((a, b) => (a.weakLevel === b.weakLevel ? 0 : a.weakLevel === 'critical' ? -1 : 1));
  }, [scopedStudents]);

  // 4. Syllabus Completion Report
  // Syllabus pace per batch: where the batch should be today (start → start + course days) vs its students' average progress
  const courseDurations = useCourseDurations();
  const batchPace = useMemo(() => {
    const key = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const prog = new Map();
    scopedStudents.forEach((s) => {
      const k = key(s.batchName || s.batch);
      if (!k) return;
      const v = s.syllabusCompleted ? 100 : Number(s.syllabusProgressPct ?? s.syllabusPercentage ?? 0) || 0;
      const cur = prog.get(k) || { t: 0, n: 0 };
      prog.set(k, { t: cur.t + v, n: cur.n + 1 });
    });
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    return (b) => {
      const days = courseDaysFrom(courseDurations, b.course);
      const start = /^\d{4}-\d{2}-\d{2}$/.test(String(b.startDate || '')) ? b.startDate : '';
      const end = b.endDate || batchEndFor(start, days);
      const p = prog.get(key(b.batchName || b.name));
      const actual = typeof b.avgProgress === 'number' && (b.students?.length || 0) > 0 ? b.avgProgress : (p && p.n ? Math.round(p.t / p.n) : null);
      if (!start || !end || end < start) return { days, start, end, expected: null, actual, status: 'unknown' };
      const total = (new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000 + 1;
      const gone = (new Date(`${today}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000 + 1;
      const expected = Math.round(Math.max(0, Math.min(100, (gone / total) * 100)));
      const status = actual === null ? 'unknown' : actual >= 100 ? 'done' : today > end ? 'overdue' : actual < expected - 20 ? 'behind' : 'on_pace';
      return { days, start, end, expected, actual, status };
    };
  }, [scopedStudents, courseDurations]);

  const syllabusReport = useMemo(() => {
    const completedStudents = scopedStudents.filter(
      (s) => Number(s.syllabusPercentage ?? 0) >= 100 || s.syllabusStatus === 'Completed'
    );
    const pendingStudents = scopedStudents.filter(
      (s) => !completedStudents.some((c) => (c.studentId || c._id) === (s.studentId || s._id))
    );

    return {
      completedCount: completedStudents.length,
      pendingCount: pendingStudents.length,
      totalCount: scopedStudents.length,
      completionRate: scopedStudents.length
        ? Math.round((completedStudents.length / scopedStudents.length) * 100)
        : 0,
      completedStudents,
      pendingStudents
    };
  }, [scopedStudents]);

  // Detailed Trainer Managers list (derived strictly from real user credentials)
  const trainerManagersList = useMemo(() => {
    const rawList = trainerCredentials?.managers?.length ? trainerCredentials.managers : [];

    const managers = rawList.map((m) => {
      const mBranches = (m.branches?.length ? m.branches : (m.branch ? [m.branch] : [])).map((b) => String(b).toLowerCase().trim());
      const mId = m.id || m.leaderId;

      const reportingTLs = (trainerCredentials?.teamLeads?.length ? trainerCredentials.teamLeads : []).filter((tl) => {
        if (tl.managerId && (tl.managerId === mId || tl.managerId === m.name)) return true;
        if (mBranches.length > 0 && tl.branches) {
          const tlBranches = tl.branches.map((b) => String(b).toLowerCase().trim());
          return tlBranches.some((tb) => mBranches.includes(tb));
        }
        return false;
      });

      const supervisedTrainers = trainers.filter((t) => {
        if (t.managerId && (t.managerId === mId || t.managerId === m.name)) return true;
        if (mBranches.length > 0) {
          const tb = String(t.branchName || t.branch || '').toLowerCase();
          if (mBranches.some((mb) => tb.includes(mb))) return true;
        }
        return reportingTLs.some((tl) => {
          const tlId = tl.id || tl.leaderId;
          return t.teamLeadId && (t.teamLeadId === tlId || t.teamLeadId === tl.name);
        });
      });

      const managerBatches = batches.filter((b) => {
        const bBranch = String(b.branch || '').toLowerCase();
        if (mBranches.length > 0 && mBranches.some((mb) => bBranch.includes(mb))) return true;
        const bTr = String(b.trainer || b.faculty || '').toLowerCase();
        return supervisedTrainers.some((st) => String(st.trainerName || st.name || '').toLowerCase().includes(bTr));
      });

      const managerStudents = students.filter((s) => {
        const sBranch = String(s.branch || s.location || s.leadBranch || '').toLowerCase();
        if (mBranches.length > 0 && mBranches.some((mb) => sBranch.includes(mb))) return true;
        const sTr = String(s.trainer || s.faculty || '').toLowerCase();
        return supervisedTrainers.some((st) => String(st.trainerName || st.name || '').toLowerCase().includes(sTr));
      });

      return {
        id: mId,
        name: m.name,
        role: m.role || 'Trainer Manager',
        zone: m.zone || m.branch || 'Assigned Zone',
        zoneLabel: m.zoneLabel || (m.branch ? `${m.branch} Operations` : 'Regional Operations'),
        color: m.color || '#0d9488',
        badge: 'TM',
        email: m.email || '—',
        phone: m.phone || '—',
        branches: m.branches?.length ? m.branches : (m.branch ? [m.branch] : []),
        teamLeads: reportingTLs,
        trainers: supervisedTrainers,
        trainersCount: supervisedTrainers.length,
        batchesCount: managerBatches.length,
        studentsCount: managerStudents.length,
        status: m.status || 'Active · On Duty'
      };
    });

    return managers;
  }, [trainers, batches, students, trainerCredentials]);

  // Detailed Trainer Team Leads (TLs) list (derived strictly from real user credentials)
  const trainerTLsList = useMemo(() => {
    const rawList = trainerCredentials?.teamLeads?.length ? trainerCredentials.teamLeads : [];

    const tls = rawList.map((tl) => {
      const tlId = tl.id || tl.leaderId;
      const tlBranches = (tl.branches?.length ? tl.branches : (tl.branch ? [tl.branch] : [])).map((b) => String(b).toLowerCase().trim());

      const squadTrainers = trainers.filter((t) => {
        if (t.teamLeadId && (t.teamLeadId === tlId || t.teamLeadId === tl.name)) return true;
        if (tlBranches.length > 0) {
          const tb = String(t.branchName || t.branch || '').toLowerCase();
          return tlBranches.some((b) => tb.includes(b));
        }
        return false;
      });

      const squadBatches = batches.filter((b) => {
        const bTr = String(b.trainer || b.faculty || '').toLowerCase();
        return squadTrainers.some((st) => String(st.trainerName || st.name || '').toLowerCase().includes(bTr));
      });

      const squadStudents = students.filter((s) => {
        const sTr = String(s.trainer || s.faculty || '').toLowerCase();
        return squadTrainers.some((st) => String(st.trainerName || st.name || '').toLowerCase().includes(sTr));
      });

      const allBranches = Array.from(new Set(
        (tl.branches || []).concat(squadTrainers.map((t) => t.branchName || t.branch).filter(Boolean))
      ));

      return {
        id: tlId,
        name: tl.name,
        role: tl.role || 'Trainer Team Lead',
        zone: tl.zone || tl.branch || 'Assigned Pod',
        zoneLabel: tl.zoneLabel || (tl.branch ? `${tl.branch} Pod` : 'Regional Pod'),
        managerId: tl.managerId || '',
        managerName: tl.managerName || '',
        color: tl.color || '#16a34a',
        badge: 'TL',
        email: tl.email || '—',
        phone: tl.phone || '—',
        branches: allBranches.length ? allBranches : (tl.branch ? [tl.branch] : []),
        trainers: squadTrainers,
        trainersCount: squadTrainers.length,
        batchesCount: squadBatches.length,
        studentsCount: squadStudents.length,
        status: tl.status || 'Active · On Duty'
      };
    });

    return tls;
  }, [trainers, batches, students, trainerCredentials]);

  // Team Leads offered in the Trainer Mapping dropdown: all for the Department
  // Head; for a Trainer Manager only the TLs who report to them (all, if none are linked yet)
  const mappingTlOptions = useMemo(() => {
    if (isHeadRole) return trainerTLsList;
    const mine = trainerTLsList.filter((tl) => (
      (tl.managerId && myLeaderKeys.ids.includes(String(tl.managerId).toLowerCase()))
      || (tl.managerName && myLeaderKeys.name && String(tl.managerName).trim().toLowerCase() === myLeaderKeys.name)
    ));
    return mine.length ? mine : trainerTLsList;
  }, [isHeadRole, trainerTLsList, myLeaderKeys]);

  // 5. Trainer and Batch Mapping
  const trainerBatchMapping = useMemo(() => {
    return scopedTrainers
      .filter((t) => {
        const mName = t.managerName || (trainerManagersList.find((m) => m.id === t.managerId || (m.branches && m.branches.includes(t.branchName || t.branch)))?.name) || '';
        const tlName = t.teamLeadName || (trainerTLsList.find((tl) => tl.id === t.teamLeadId || (tl.branches && tl.branches.includes(t.branchName || t.branch)))?.name) || '';
        if (mappingManagerFilter !== 'all' && !mName.toLowerCase().includes(mappingManagerFilter.toLowerCase())) return false;
        if (mappingTLFilter !== 'all' && !tlName.toLowerCase().includes(mappingTLFilter.toLowerCase())) return false;
        return true;
      })
      .map((t) => {
        const tName = String(t.trainerName || t.name || '').toLowerCase();
        const tId = t.trainerId || t.id;

        const handledBatches = scopedBatches.filter((b) => {
          const bTrainer = String(b.trainer || b.faculty || '').toLowerCase();
          return bTrainer.includes(tName) || (tId && b.trainerId === tId);
        });

        const handledStudents = scopedStudents.filter((s) => {
          if (s.trainerId && s.trainerId === tId) return true;
          const sTrainer = String(s.trainer || s.faculty || '').toLowerCase();
          if (sTrainer && sTrainer.includes(tName)) return true;
          return handledBatches.some(
            (hb) => String(s.batch || s.batchName || '').toLowerCase() === String(hb.name || hb.batchId || '').toLowerCase()
          );
        });

        const matchedManager = trainerManagersList.find((m) => m.id === t.managerId || (m.branches && m.branches.includes(t.branchName || t.branch)));
        const matchedTL = trainerTLsList.find((tl) => tl.id === t.teamLeadId || (tl.branches && tl.branches.includes(t.branchName || t.branch)));

        return {
          ...t,
          trainerName: t.trainerName || t.name,
          teamLeadName: t.teamLeadName || matchedTL?.name || '—',
          managerName: t.managerName || matchedManager?.name || '—',
          zone: t.zone || matchedTL?.zone || matchedManager?.zone || t.branchName || t.branch || '—',
          branch: t.branchName || t.branch || '—',
          course: t.courseKey || t.course || t.expertCourse || '—',
          batchesCount: handledBatches.length,
          batches: handledBatches,
          studentsCount: handledStudents.length,
          students: handledStudents
        };
      });
  }, [scopedTrainers, scopedBatches, scopedStudents, mappingManagerFilter, mappingTLFilter]);

  // 6. Trainer Attendance Details
  const trainerAttendanceReport = useMemo(() => {
    return scopedTrainers.map((t) => {
      const tId = t.trainerId || t.id;
      const tName = String(t.trainerName || t.name || '').toLowerCase();

      const trainerRecords = attendanceRecords.filter((ar) => {
        if (ar.trainerId && ar.trainerId === tId) return true;
        return String(ar.trainerName || '').toLowerCase().includes(tName);
      });

      // Distinct dates on which this trainer conducted / recorded class attendance
      const distinctSessionDates = Array.from(
        new Set(
          trainerRecords
            .map((ar) => ar.date || (ar.createdAt ? String(ar.createdAt).slice(0, 10) : ''))
            .filter(Boolean)
        )
      );

      const sessionsLogged = trainerRecords.length;
      const presentDays = distinctSessionDates.length;
      const absentDays = trainerRecords.filter((ar) => ar.status === 'Absent' || ar.absent === true).length;
      const totalDays = presentDays + absentDays;
      const attendancePct = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : (sessionsLogged > 0 ? 100 : 0);

      return {
        ...t,
        trainerName: t.trainerName || t.name || 'Faculty Trainer',
        branch: t.branchName || t.branch || '—',
        presentDays,
        absentDays,
        attendancePct,
        sessionsLogged,
        shift: t.shift || 'Flexible Shift',
        isActive: t.active !== false
      };
    });
  }, [scopedTrainers, attendanceRecords]);

  // 7. Demo Details
  const scopedDemos = useMemo(() => {
    if (roleType === 'head' || currentUser?.franchise) return demos;
    return demos.filter((d) => {
      // Unassigned demos: Trainer Manager should see unassigned demos in their branches (or all if not branch restricted)
      const isUnassigned = !d.trainer || d.trainer === 'Unassigned' || !d.trainerId;
      const dBranch = String(d.branch || d.location || '').toLowerCase();
      const matchesBranch = scopedBranchNames.length === 0 || scopedBranchNames.some((sbn) => sbn.toLowerCase() === dBranch || dBranch.includes(sbn.toLowerCase()) || sbn.toLowerCase().includes(dBranch));
      if (isUnassigned && matchesBranch) return true;

      if (d.trainerId && scopedTrainerIds.includes(d.trainerId)) return true;
      const tName = String(d.trainer || d.trainerMapping || '').toLowerCase();
      if (scopedTrainerNames.some((stn) => tName.includes(stn.toLowerCase()))) return true;
      return matchesBranch;
    });
  }, [demos, roleType, scopedTrainerIds, scopedTrainerNames, scopedBranchNames, currentUser]);

  const unassignedDemos = useMemo(() => {
    return scopedDemos.filter((d) => !d.trainer || d.trainer === 'Unassigned' || !d.trainerId);
  }, [scopedDemos]);

  const demoReport = useMemo(() => {
    const scheduled = scopedDemos.filter((d) =>
      ['booked', 'confirmed', 'scheduled'].includes(String(d.status || '').toLowerCase()) && d.trainer && d.trainer !== 'Unassigned'
    );
    const unassigned = scopedDemos.filter((d) =>
      !d.trainer || d.trainer === 'Unassigned' || !d.trainerId
    );
    const completed = scopedDemos.filter((d) =>
      ['completed', 'converted', 'attended'].includes(String(d.status || '').toLowerCase())
    );
    const missed = scopedDemos.filter((d) =>
      ['missed', 'cancelled', 'no_show'].includes(String(d.status || '').toLowerCase())
    );

    return {
      total: scopedDemos.length,
      scheduled,
      unassigned,
      completed,
      missed,
      conversionRate: scopedDemos.length > 0 ? Math.round((completed.length / scopedDemos.length) * 100) : 0
    };
  }, [scopedDemos]);

  // 8. Doubt Box Details
  const scopedDoubts = useMemo(() => {
    if (roleType === 'head' || currentUser?.franchise) return doubts;
    return doubts.filter((d) => {
      if (d.trainerId && scopedTrainerIds.includes(d.trainerId)) return true;
      const tName = String(d.trainerName || d.trainer || '').toLowerCase();
      return scopedTrainerNames.some((stn) => tName.includes(stn.toLowerCase()));
    });
  }, [doubts, roleType, scopedTrainerIds, scopedTrainerNames, currentUser]);

  const doubtsReport = useMemo(() => {
    const resolved = scopedDoubts.filter((d) => Boolean(d.reply || d.status === 'resolved' || d.answer));
    const pending = scopedDoubts.filter((d) => !d.reply && !d.answer && d.status !== 'resolved');

    return {
      total: scopedDoubts.length,
      resolved,
      pending,
      resolutionRate: scopedDoubts.length ? Math.round((resolved.length / scopedDoubts.length) * 100) : 0
    };
  }, [scopedDoubts]);

  // Leader Identity & Live Session Room Helpers
  const currentLeaderTrainerId = useMemo(() => {
    return currentUser?.trainerId || currentUser?._id || currentUser?.id || activeLeaderId || 'LEADER';
  }, [currentUser, activeLeaderId]);

  // A franchise partner has no classes of their own: Home shows their whole branch
  const leaderHasOwnHome = !currentUser?.franchise && Boolean(currentLeaderTrainerId) && currentLeaderTrainerId !== 'LEADER';

  const currentLeaderTrainerName = useMemo(() => {
    return currentUser?.userName || currentUser?.name || (roleType === 'head' ? 'Department Head of Training' : roleType === 'manager' ? 'Trainer Manager' : 'Training Team Lead');
  }, [currentUser, roleType]);

  const formattedBatchesForSessionRoom = useMemo(() => {
    const map = {};

    scopedBatches.forEach((b) => {
      const bName = b.batch || b.name || b.batchId || b.batchName || 'Active Batch';
      map[bName] = {
        id: b._id || b.id || bName.toLowerCase().replace(/[^a-z0-9]/g, '-'),
        name: bName,
        course: b.course || b.courseName || '',
        timing: b.timing || b.batchTiming || 'General',
        mode: b.mode || b.courseType || 'Online',
        branch: b.branch || '',
        module: b.module || b.currentModule || 'Orientation',
        trainerId: b.trainerId || '',
        trainerName: b.trainerName || b.trainer || '',
        students: []
      };
    });

    scopedStudents.forEach((st) => {
      const key = st.batchName || st.batch || st.course;
      if (!key) return;
      if (!map[key]) {
        map[key] = {
          id: key.toLowerCase().replace(/[^a-z0-9]/g, '-'),
          name: key,
          course: st.course || '',
          timing: st.batchTiming || 'General',
          mode: st.mode || 'Online',
          branch: st.branch || '',
          module: st.syllabusModule || 'Orientation',
          trainerId: st.trainerId || '',
          trainerName: st.trainerName || '',
          students: []
        };
      }
      map[key].students.push(st);
    });

    return Object.values(map);
  }, [scopedBatches, scopedStudents]);

  // People who can take a batch: roster trainers plus the Head of Trainer,
  // Managers and Team Leads (their roster record is created on first use).
  const batchTrainerOptions = useMemo(() => {
    const groupOfRole = (role = '') => (/head|chief|director/i.test(role) ? 'Head of Trainer' : /manager/i.test(role) ? 'Managers' : 'Team Leads');
    // Part-time trainers take classes for any branch, so every one of them can be picked,
    // also when their own branch is not one of this Manager's / Team Lead's branches.
    const shown = new Set(scopedTrainers.map((t) => String(t.trainerId || t.id)));
    const otherPartTime = currentUser?.franchise ? [] : trainers.filter((t) => t.partTime && !shown.has(String(t.trainerId || t.id)));
    const list = [...scopedTrainers, ...otherPartTime].map((t) => ({ ...t, group: t.leaderAccount ? groupOfRole(t.role) : t.partTime ? 'Part Time Trainers' : 'Trainers' }));
    const add = (people, group, label) => (people || []).forEach((l) => {
      const id = String(l.id || l.leaderId || '');
      const email = String(l.email || '').trim().toLowerCase();
      const existing = list.find((t) => String(t.trainerId) === id || (email && String(t.email || '').toLowerCase() === email));
      if (existing) { existing.group = group; return; }
      if (!id) return;
      list.push({ trainerId: id, trainerName: l.name || l.userName, courseKey: label, branchName: l.branch || '', email, group });
    });
    // A franchise partner gives batches to themselves or to their branch's trainers only
    if (currentUser?.franchise) {
      add([{ id: currentUser._id || currentUser.id, name: currentUser.name, email: currentUser.email, branch: currentUser.branch }], 'Franchise Partner', 'Franchise Partner');
      return list;
    }
    add(trainerCredentials?.head, 'Head of Trainer', 'Head of Trainer');
    add(trainerCredentials?.managers, 'Managers', 'Manager');
    add(trainerCredentials?.teamLeads, 'Team Leads', 'Team Lead');
    return list;
  }, [scopedTrainers, trainers, trainerCredentials, currentUser]);

  // Leaders start only their OWN batches; other trainers' classes are watched
  // from Today's Classes (Wise-style) instead of being started by the leader.
  const myBatchesForSessionRoom = useMemo(() => {
    // A franchise partner may take any batch of their own branch (not those at other branches
    // that their students attend)
    if (currentUser?.franchise) {
      const mine = String(currentUser.branch || '').trim().toLowerCase();
      const ids = [...scopedTrainerIds.map(String), String(currentLeaderTrainerId || '')];
      return formattedBatchesForSessionRoom.filter((b) => ids.includes(String(b.trainerId || '')) || (mine && String(b.branch || '').toLowerCase().includes(mine)));
    }
    const myId = String(currentLeaderTrainerId || '');
    const myName = String(currentLeaderTrainerName || '').trim().toLowerCase();
    return formattedBatchesForSessionRoom.filter((b) => {
      const tid = String(b.trainerId || '');
      const tname = String(b.trainerName || '').trim().toLowerCase();
      return (tid && tid === myId) || (myName && tname && tname === myName);
    });
  }, [formattedBatchesForSessionRoom, currentLeaderTrainerId, currentLeaderTrainerName, currentUser, scopedTrainerIds]);

  // Once shown, the class room stays: taking it off the page would end the trainer's call
  const roomShown = useRef(false);
  if (myBatchesForSessionRoom.length > 0) roomShown.current = true;

  const myAssignedDemos = useMemo(() => {
    const leaderName = currentLeaderTrainerName.toLowerCase();
    const leaderId = String(currentLeaderTrainerId);
    return scopedDemos.filter((d) => {
      const dTr = String(d.trainer || d.faculty || d.trainerMapping || '').toLowerCase();
      const dTrId = String(d.trainerId || '');
      return dTrId === leaderId || (leaderName && (dTr.includes(leaderName) || leaderName.includes(dTr)));
    });
  }, [scopedDemos, currentLeaderTrainerId, currentLeaderTrainerName]);

  const displayedDemos = useMemo(() => {
    if (demoFilterTab === 'unassigned') return unassignedDemos;
    if (demoFilterTab === 'mine') return myAssignedDemos;
    if (demoFilterTab === 'scheduled') return scopedDemos.filter((d) => ['booked', 'confirmed'].includes(String(d.status || '').toLowerCase()) && d.trainer && d.trainer !== 'Unassigned');
    if (demoFilterTab === 'completed') return scopedDemos.filter((d) => ['attended', 'completed', 'enrolled'].includes(String(d.status || '').toLowerCase()));
    return scopedDemos;
  }, [demoFilterTab, unassignedDemos, myAssignedDemos, scopedDemos]);

  const handleSelfAssignDemo = async (demoId) => {
    try {
      await updateDemo(demoId, {
        trainer: currentLeaderTrainerName,
        trainerId: currentLeaderTrainerId,
        status: 'confirmed'
      });
      flashToast(`✓ Demo assigned to you (${currentLeaderTrainerName})`);
      loadDashboardData();
    } catch (err) {
      flashToast(`⚠ Could not self-assign: ${err.message}`);
    }
  };

  const handleStartDemoMeeting = async (demo) => {
    if (demoLinkOf(demo)) {
      window.open(demoLinkOf(demo), '_blank');
      return;
    }
    try {
      const updated = await createDemoMeeting(demo._id || demo.id);
      if (updated?.link) {
        window.open(updated.link, '_blank');
      } else {
        flashToast('✓ Meeting room prepared');
      }
      loadDashboardData();
    } catch (err) {
      const enteredLink = window.prompt(
        `Could not open the live classroom: ${err?.response?.data?.error || err.message}\n\nEnter a Google Meet link for this demo session (or click OK to open Google Meet):\n`,
        'https://meet.google.com/new'
      );
      if (enteredLink !== null) {
        const linkToUse = enteredLink.trim() || 'https://meet.google.com/new';
        try {
          await setDemoMeetingLink(demo._id || demo.id, linkToUse);
          window.open(linkToUse, '_blank');
          flashToast('✓ Demo meeting link set & opened');
          loadDashboardData();
        } catch (_) {
          window.open(linkToUse, '_blank');
        }
      }
    }
  };

  const handleSaveDemoOutcome = async () => {
    if (!demoOutcomeTarget) return;
    setSavingDemoOutcome(true);
    try {
      await updateDemo(demoOutcomeTarget._id || demoOutcomeTarget.id, {
        status: demoOutcomeForm.status,
        trainerNotes: demoOutcomeForm.notes,
        outcomeUpdatedBy: currentLeaderTrainerName
      });
      flashToast(`✓ Demo status marked as "${demoOutcomeForm.status}"`);
      setDemoOutcomeTarget(null);
      loadDashboardData();
    } catch (err) {
      flashToast(`⚠ Error saving outcome: ${err.message}`);
    } finally {
      setSavingDemoOutcome(false);
    }
  };



  // Real Average Faculty Attendance Percentage (Only computed across trainers with logged sessions)
  const realAverageAttendancePct = useMemo(() => {
    const activeWithLogs = trainerAttendanceReport.filter((tr) => tr.sessionsLogged > 0);
    if (activeWithLogs.length === 0) return 0;
    const sum = activeWithLogs.reduce((acc, tr) => acc + tr.attendancePct, 0);
    return Math.round(sum / activeWithLogs.length);
  }, [trainerAttendanceReport]);

  // Real Percentage of Batches Mapped to Faculty
  const realBatchMappingStats = useMemo(() => {
    if (scopedBatches.length === 0) return { pct: 0, mapped: 0, total: 0 };
    const mapped = scopedBatches.filter((b) => b.trainer || b.faculty || b.trainerId || b.trainerName).length;
    return {
      pct: Math.round((mapped / scopedBatches.length) * 100),
      mapped,
      total: scopedBatches.length
    };
  }, [scopedBatches]);

  // Filtered Students (used in Branch-Wise Student view) with full column filtering
  const studentUniqueCourses = useMemo(() => Array.from(new Set(scopedStudents.map((s) => s.course).filter(Boolean))).sort(), [scopedStudents]);
  const studentUniqueBatches = useMemo(() => Array.from(new Set(scopedStudents.map((s) => s.batch || s.batchName).filter(Boolean))).sort(), [scopedStudents]);
  const studentUniqueTrainers = useMemo(() => Array.from(new Set(scopedStudents.map((s) => s.trainer || s.faculty).filter(Boolean))).sort(), [scopedStudents]);

  const filteredStudentsAllModes = useMemo(() => {
    return scopedStudents.filter((s) => {
      if (selectedBranch !== 'all' && String(s.branch || s.location || s.leadBranch || '').toLowerCase() !== selectedBranch.toLowerCase()) {
        return false;
      }
      if (selectedBatch !== 'all' && String(s.batch || s.batchName || s.batchId || '').toLowerCase() !== selectedBatch.toLowerCase()) {
        return false;
      }
      if (selectedTrainer !== 'all' && String(s.trainer || s.faculty || s.trainerId || '').toLowerCase() !== selectedTrainer.toLowerCase()) {
        return false;
      }
      if (studentCourseFilter !== 'all' && String(s.course || s.courseKey || '').toLowerCase() !== studentCourseFilter.toLowerCase()) {
        return false;
      }
      if (studentAttendanceFilter !== 'all') {
        const att = Math.round(Number(s.attendancePercentage ?? s.attendance ?? 85));
        if (studentAttendanceFilter === 'risk' && att >= 75) return false;
        if (studentAttendanceFilter === 'good' && att < 75) return false;
      }
      if (studentSyllabusFilter !== 'all') {
        const isDone = isStudentSyllabusCompleted(s);
        if (studentSyllabusFilter === 'completed' && !isDone) return false;
        if (studentSyllabusFilter === 'pending' && isDone) return false;
      }
      if (studentCertifiedFilter !== 'all') {
        const isCert = isStudentCertified(s);
        if (studentCertifiedFilter === 'certified' && !isCert) return false;
        if (studentCertifiedFilter === 'uncertified' && isCert) return false;
      }
      if (studentPlacementFilter !== 'all') {
        const isPlaced = isStudentPlaced(s);
        if (studentPlacementFilter === 'placed' && !isPlaced) return false;
        if (studentPlacementFilter === 'in_course' && isPlaced) return false;
      }
      if (studentHandoverFilter !== 'all') {
        const isPending = isStudentHandedOver(s) && !s.trainerId;
        if (studentHandoverFilter === 'pending' && !isPending) return false;
        if (studentHandoverFilter === 'allocated' && !s.trainerId) return false;
      }
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matchesName = String(s.name || '').toLowerCase().includes(q);
        const matchesId = String(s.studentId || '').toLowerCase().includes(q);
        const matchesPhone = String(s.phone || '').includes(q);
        const matchesBranch = String(s.branch || s.location || '').toLowerCase().includes(q);
        const matchesCourse = String(s.course || '').toLowerCase().includes(q);
        const matchesBatch = String(s.batch || s.batchName || '').toLowerCase().includes(q);
        const matchesFaculty = String(s.trainer || s.faculty || '').toLowerCase().includes(q);
        if (!matchesName && !matchesId && !matchesPhone && !matchesBranch && !matchesCourse && !matchesBatch && !matchesFaculty) return false;
      }
      return true;
    });
  }, [
    scopedStudents, selectedBranch, selectedBatch, selectedTrainer, 
    studentCourseFilter, studentAttendanceFilter, studentSyllabusFilter, 
    studentCertifiedFilter, studentPlacementFilter, studentHandoverFilter,
    isStudentHandedOver, searchQuery
  ]);

  // Online / Classroom split of the student table (counts follow the other filters)
  const filteredModeCounts = useMemo(() => countStudentsByMode(filteredStudentsAllModes), [filteredStudentsAllModes]);
  const filteredStudents = useMemo(() => {
    if (studentModeFilter === 'all') return filteredStudentsAllModes;
    const wantClassroom = studentModeFilter === 'classroom';
    return filteredStudentsAllModes.filter((s) => isClassroomStudent(s) === wantClassroom);
  }, [filteredStudentsAllModes, studentModeFilter]);

  // Filtered Trainer Attendance Report
  const attUniqueBranches = useMemo(() => Array.from(new Set(trainerAttendanceReport.map(t => t.branch).filter(Boolean))).sort(), [trainerAttendanceReport]);
  const attUniqueShifts = useMemo(() => Array.from(new Set(trainerAttendanceReport.map(t => t.shift).filter(Boolean))).sort(), [trainerAttendanceReport]);

  const filteredAttendanceReport = useMemo(() => {
    return trainerAttendanceReport.filter((tr) => {
      if (attBranchFilter !== 'all' && String(tr.branch || '').toLowerCase() !== attBranchFilter.toLowerCase()) {
        return false;
      }
      if (attShiftFilter !== 'all' && String(tr.shift || '').toLowerCase() !== attShiftFilter.toLowerCase()) {
        return false;
      }
      if (attStatusFilter !== 'all') {
        if (attStatusFilter === 'active' && !tr.isActive) return false;
        if (attStatusFilter === 'inactive' && tr.isActive) return false;
      }
      if (attPctFilter !== 'all') {
        const pct = Number(tr.attendancePct) || 0;
        if (attPctFilter === 'high' && pct < 90) return false;
        if (attPctFilter === 'moderate' && (pct < 75 || pct >= 90)) return false;
        if (attPctFilter === 'low' && pct >= 75) return false;
      }
      if (attSearch) {
        const q = attSearch.toLowerCase();
        const matchesName = String(tr.trainerName || '').toLowerCase().includes(q);
        const matchesBranch = String(tr.branch || '').toLowerCase().includes(q);
        const matchesShift = String(tr.shift || '').toLowerCase().includes(q);
        if (!matchesName && !matchesBranch && !matchesShift) return false;
      }
      return true;
    });
  }, [trainerAttendanceReport, attBranchFilter, attShiftFilter, attStatusFilter, attPctFilter, attSearch]);

  // Filtered Trainer & Batch Mapping
  const mappingUniqueBranches = useMemo(() => Array.from(new Set(trainerBatchMapping.map(t => t.branch).filter(Boolean))).sort(), [trainerBatchMapping]);
  const mappingUniqueCourses = useMemo(() => Array.from(new Set(trainerBatchMapping.map(t => t.course).filter(Boolean))).sort(), [trainerBatchMapping]);
  const mappingUniqueBatches = useMemo(() => {
    const list = [];
    trainerBatchMapping.forEach(t => t.batches.forEach(b => {
      const name = b.batchName || b.name || b.batchId;
      if (name && !list.includes(name)) list.push(name);
    }));
    return list.sort();
  }, [trainerBatchMapping]);

  const filteredBatchMapping = useMemo(() => {
    return trainerBatchMapping.filter((tr) => {
      if (mappingBranchFilter !== 'all' && !String(tr.branch || tr.zone || '').toLowerCase().includes(mappingBranchFilter.toLowerCase())) {
        return false;
      }
      if (mappingCourseFilter !== 'all' && String(tr.course || '').toLowerCase() !== mappingCourseFilter.toLowerCase()) {
        return false;
      }
      if (mappingBatchFilter !== 'all') {
        const hasBatch = tr.batches.some(b => String(b.batchName || b.name || b.batchId || '').toLowerCase() === mappingBatchFilter.toLowerCase());
        if (!hasBatch) return false;
      }
      if (mappingSearch) {
        const q = mappingSearch.toLowerCase();
        const matchesName = String(tr.trainerName || '').toLowerCase().includes(q);
        const matchesBranch = String(tr.branch || tr.zone || '').toLowerCase().includes(q);
        const matchesCourse = String(tr.course || '').toLowerCase().includes(q);
        const matchesTL = String(tr.teamLeadName || '').toLowerCase().includes(q);
        const matchesMgr = String(tr.managerName || '').toLowerCase().includes(q);
        if (!matchesName && !matchesBranch && !matchesCourse && !matchesTL && !matchesMgr) return false;
      }
      return true;
    });
  }, [trainerBatchMapping, mappingBranchFilter, mappingCourseFilter, mappingBatchFilter, mappingSearch]);

  // Filtered Batch-Wise Syllabus Progress Breakdown
  const syllabusUniqueBranches = useMemo(() => Array.from(new Set(batchWiseReport.map(b => b.branch).filter(Boolean))).sort(), [batchWiseReport]);
  const syllabusUniqueCourses = useMemo(() => Array.from(new Set(batchWiseReport.map(b => b.course).filter(Boolean))).sort(), [batchWiseReport]);
  const syllabusUniqueFaculty = useMemo(() => Array.from(new Set(batchWiseReport.map(b => b.trainer || b.faculty || b.trainerName).filter(Boolean))).sort(), [batchWiseReport]);

  const filteredSyllabusBatches = useMemo(() => {
    return batchWiseReport.filter((b) => {
      if (syllabusBranchFilter !== 'all' && String(b.branch || '').toLowerCase() !== syllabusBranchFilter.toLowerCase()) {
        return false;
      }
      if (syllabusCourseFilter !== 'all' && String(b.course || '').toLowerCase() !== syllabusCourseFilter.toLowerCase()) {
        return false;
      }
      if (syllabusFacultyFilter !== 'all' && !String(b.trainer || b.faculty || b.trainerName || '').toLowerCase().includes(syllabusFacultyFilter.toLowerCase())) {
        return false;
      }
      if (syllabusProgressFilter !== 'all') {
        const pct = b.enrolledCount > 0 ? Math.round((b.completedSyllabusCount / b.enrolledCount) * 100) : 0;
        if (syllabusProgressFilter === 'completed' && pct < 100) return false;
        if (syllabusProgressFilter === 'in_progress' && (pct === 0 || pct === 100)) return false;
        if (syllabusProgressFilter === 'zero' && pct > 0) return false;
      }
      if (syllabusSearch) {
        const q = syllabusSearch.toLowerCase();
        const matchesBatch = String(b.batchName || b.name || '').toLowerCase().includes(q);
        const matchesCourse = String(b.course || '').toLowerCase().includes(q);
        const matchesBranch = String(b.branch || '').toLowerCase().includes(q);
        const matchesFaculty = String(b.trainer || b.faculty || b.trainerName || '').toLowerCase().includes(q);
        if (!matchesBatch && !matchesCourse && !matchesBranch && !matchesFaculty) return false;
      }
      return true;
    });
  }, [batchWiseReport, syllabusBranchFilter, syllabusCourseFilter, syllabusFacultyFilter, syllabusProgressFilter, syllabusSearch]);

  // Filtered Weak Students Report
  const weakUniqueBranches = useMemo(() => Array.from(new Set(allWeakStudents.map(s => s.branch).filter(Boolean))).sort(), [allWeakStudents]);
  const weakUniqueBatches = useMemo(() => Array.from(new Set(allWeakStudents.map(s => s.batch).filter(Boolean))).sort(), [allWeakStudents]);
  const weakUniqueFaculty = useMemo(() => Array.from(new Set(allWeakStudents.map(s => s.trainer || s.faculty).filter(Boolean))).sort(), [allWeakStudents]);

  const filteredWeakStudents = useMemo(() => {
    return allWeakStudents.filter((st) => {
      if (weakBranchFilter !== 'all' && String(st.branch || '').toLowerCase() !== weakBranchFilter.toLowerCase()) {
        return false;
      }
      if (weakBatchFilter !== 'all' && String(st.batch || '').toLowerCase() !== weakBatchFilter.toLowerCase()) {
        return false;
      }
      if (weakFacultyFilter !== 'all' && !String(st.trainer || st.faculty || '').toLowerCase().includes(weakFacultyFilter.toLowerCase())) {
        return false;
      }
      if (weakReasonFilter !== 'all') {
        const reason = String(st.attentionReason || '').toLowerCase();
        if (weakReasonFilter === 'assessment' && !st.weak?.lowAssessment) return false;
        if (weakReasonFilter === 'mock' && !st.weak?.lowMock) return false;
        if (weakReasonFilter === 'critical' && st.weakLevel !== 'critical') return false;
      }
      if (weakSearch) {
        const q = weakSearch.toLowerCase();
        const matchesName = String(st.name || '').toLowerCase().includes(q);
        const matchesId = String(st.studentId || '').toLowerCase().includes(q);
        const matchesBranch = String(st.branch || '').toLowerCase().includes(q);
        const matchesBatch = String(st.batch || '').toLowerCase().includes(q);
        const matchesFaculty = String(st.trainer || st.faculty || '').toLowerCase().includes(q);
        if (!matchesName && !matchesId && !matchesBranch && !matchesBatch && !matchesFaculty) return false;
      }
      return true;
    });
  }, [allWeakStudents, weakBranchFilter, weakBatchFilter, weakFacultyFilter, weakReasonFilter, weakSearch]);

  // Filtered Demo Details
  const demoUniqueBranches = useMemo(() => Array.from(new Set(scopedDemos.map(d => d.branch).filter(Boolean))).sort(), [scopedDemos]);
  const demoUniqueCourses = useMemo(() => Array.from(new Set(scopedDemos.map(d => d.course).filter(Boolean))).sort(), [scopedDemos]);
  const demoUniqueFaculty = useMemo(() => Array.from(new Set(scopedDemos.map(d => d.trainer || d.trainerMapping).filter(Boolean))).sort(), [scopedDemos]);
  const demoUniqueStatuses = useMemo(() => Array.from(new Set(scopedDemos.map(d => String(d.status || '').toLowerCase()).filter(Boolean))).sort(), [scopedDemos]);

  const filteredDemosList = useMemo(() => {
    return displayedDemos.filter((dm) => {
      if (demoBranchFilter !== 'all' && String(dm.branch || '').toLowerCase() !== demoBranchFilter.toLowerCase()) {
        return false;
      }
      if (demoCourseFilter !== 'all' && String(dm.course || '').toLowerCase() !== demoCourseFilter.toLowerCase()) {
        return false;
      }
      if (demoFacultyFilter !== 'all' && !String(dm.trainer || dm.trainerMapping || '').toLowerCase().includes(demoFacultyFilter.toLowerCase())) {
        return false;
      }
      if (demoStatusFilter !== 'all' && String(dm.status || '').toLowerCase() !== demoStatusFilter.toLowerCase()) {
        return false;
      }
      if (demoSearch) {
        const q = demoSearch.toLowerCase();
        const matchesCand = String(dm.candidateName || '').toLowerCase().includes(q);
        const matchesPhone = String(dm.phone || '').includes(q);
        const matchesCourse = String(dm.course || '').toLowerCase().includes(q);
        const matchesBranch = String(dm.branch || '').toLowerCase().includes(q);
        const matchesFaculty = String(dm.trainer || dm.trainerMapping || '').toLowerCase().includes(q);
        if (!matchesCand && !matchesPhone && !matchesCourse && !matchesBranch && !matchesFaculty) return false;
      }
      return true;
    });
  }, [displayedDemos, demoBranchFilter, demoCourseFilter, demoFacultyFilter, demoStatusFilter, demoSearch]);

  // Filtered Complete Training Leadership Matrix
  const combinedLeadershipList = useMemo(() => {
    return [
      ...trainerManagersList.map(m => ({ ...m, roleTier: 'manager' })),
      ...trainerTLsList.map(tl => ({ ...tl, roleTier: 'tl' }))
    ];
  }, [trainerManagersList, trainerTLsList]);

  const matrixUniqueZones = useMemo(() => Array.from(new Set(combinedLeadershipList.map(l => l.zone).filter(Boolean))).sort(), [combinedLeadershipList]);

  const filteredLeadershipList = useMemo(() => {
    return combinedLeadershipList.filter((ldr) => {
      if (matrixRoleFilter !== 'all' && ldr.roleTier !== matrixRoleFilter) return false;
      if (matrixZoneFilter !== 'all' && !String(ldr.zone || '').toLowerCase().includes(matrixZoneFilter.toLowerCase())) return false;
      if (matrixStatusFilter !== 'all' && !String(ldr.status || '').toLowerCase().includes(matrixStatusFilter.toLowerCase())) return false;
      if (matrixSearch) {
        const q = matrixSearch.toLowerCase();
        const matchesName = String(ldr.name || '').toLowerCase().includes(q);
        const matchesEmail = String(ldr.email || '').toLowerCase().includes(q);
        const matchesPhone = String(ldr.phone || '').includes(q);
        const matchesZone = String(ldr.zone || '').toLowerCase().includes(q);
        if (!matchesName && !matchesEmail && !matchesPhone && !matchesZone) return false;
      }
      return true;
    });
  }, [combinedLeadershipList, matrixRoleFilter, matrixZoneFilter, matrixStatusFilter, matrixSearch]);

  // Filtered Batches List
  const batchUniqueBranches = useMemo(() => Array.from(new Set(batchWiseReport.map(b => b.branch).filter(Boolean))).sort(), [batchWiseReport]);
  const batchUniqueCourses = useMemo(() => Array.from(new Set(batchWiseReport.map(b => b.course).filter(Boolean))).sort(), [batchWiseReport]);
  const batchUniqueFaculty = useMemo(() => Array.from(new Set(batchWiseReport.map(b => b.trainer || b.faculty || b.trainerName).filter(Boolean))).sort(), [batchWiseReport]);

  const filteredBatchList = useMemo(() => {
    return batchWiseReport.filter((b) => {
      if (batchBranchFilter !== 'all' && String(b.branch || '').toLowerCase() !== batchBranchFilter.toLowerCase()) {
        return false;
      }
      if (batchCourseFilter !== 'all' && String(b.course || '').toLowerCase() !== batchCourseFilter.toLowerCase()) {
        return false;
      }
      if (batchFacultyFilter !== 'all' && !String(b.trainer || b.faculty || b.trainerName || '').toLowerCase().includes(batchFacultyFilter.toLowerCase())) {
        return false;
      }
      if (batchSearch) {
        const q = batchSearch.toLowerCase();
        const matchesName = String(b.batchName || b.name || '').toLowerCase().includes(q);
        const matchesCourse = String(b.course || '').toLowerCase().includes(q);
        const matchesBranch = String(b.branch || '').toLowerCase().includes(q);
        const matchesFaculty = String(b.trainer || b.faculty || b.trainerName || '').toLowerCase().includes(q);
        if (!matchesName && !matchesCourse && !matchesBranch && !matchesFaculty) return false;
      }
      return true;
    });
  }, [batchWiseReport, batchBranchFilter, batchCourseFilter, batchFacultyFilter, batchSearch]);

  // Assign / Reassign demo handler
  const handleBulkMoveDemos = async () => {
    const { fromTrainerId, toTrainerId, date, reason } = bulkMoveForm;
    if (!fromTrainerId || !toTrainerId) { flashToast('⚠ Pick both trainers first'); return; }
    if (fromTrainerId === toTrainerId) { flashToast('⚠ Pick two different trainers'); return; }
    const nameOf = (id) => {
      const t = scopedTrainers.find((x) => (x.trainerId || x.id) === id) || trainers.find((x) => (x.trainerId || x.id) === id);
      return t?.trainerName || t?.name || 'the trainer';
    };
    if (!window.confirm(`Move ${date ? `${date}'s` : 'all upcoming'} demos of ${nameOf(fromTrainerId)} to ${nameOf(toTrainerId)}? Both trainers are notified.`)) return;
    setBulkMoving(true);
    try {
      const res = await bulkReassignDemos({ fromTrainerId, toTrainerId, date, reason });
      const count = res?.reassigned || 0;
      if (!count) {
        flashToast(`No upcoming demos found for ${nameOf(fromTrainerId)}${date ? ` on ${date}` : ''}.`);
      } else {
        flashToast(`✓ ${count} demo${count === 1 ? '' : 's'} moved from ${nameOf(fromTrainerId)} to ${nameOf(toTrainerId)}`);
        setBulkMoveForm({ fromTrainerId: '', toTrainerId: '', date: '', reason: '' });
        setBulkMoveOpen(false);
      }
      loadDashboardData();
    } catch (err) {
      flashToast(`⚠ ${err?.response?.data?.error || err.message || 'Could not move the demos'}`);
    } finally {
      setBulkMoving(false);
    }
  };

  const handleConfirmReassign = async () => {
    if (!reassignDemoTarget || !reassignForm.toTrainerId) return;
    setReassigning(true);
    try {
      const isInitialAssign = !reassignDemoTarget.trainer || reassignDemoTarget.trainer === 'Unassigned' || !reassignDemoTarget.trainerId;
      if (isInitialAssign) {
        await assignDemo(reassignDemoTarget._id, {
          toTrainerId: reassignForm.toTrainerId,
          reason: reassignForm.reason,
          timeSlot: reassignForm.timeSlot
        });
      } else {
        await reassignDemo(reassignDemoTarget._id, {
          toTrainerId: reassignForm.toTrainerId,
          reason: reassignForm.reason,
          timeSlot: reassignForm.timeSlot
        });
      }
      const toTrainer = scopedTrainers.find((t) => (t.trainerId || t.id) === reassignForm.toTrainerId) || trainers.find((t) => (t.trainerId || t.id) === reassignForm.toTrainerId);
      flashToast(isInitialAssign
        ? `✓ Demo for ${reassignDemoTarget.candidateName} successfully assigned to ${toTrainer?.trainerName || toTrainer?.name || 'Faculty'}`
        : `✓ Demo for ${reassignDemoTarget.candidateName} successfully reassigned to ${toTrainer?.trainerName || toTrainer?.name || 'Faculty'}`
      );
      setReassignDemoTarget(null);
      loadDashboardData();
    } catch (err) {
      flashToast(`⚠ Assignment failed: ${err?.response?.data?.error || err.message}`);
    } finally {
      setReassigning(false);
    }
  };

  // Nav Title Helper
  // Sidebar (merged 2026-12-16): one item per area, extra sections open as tabs at the top.
  // Removed from the menu: Training Modules hub, Trainer Master, Student Master,
  // Student Participation and Academic Analytics. tabs: [id, label, hidden?]
  const [darkMode, setDarkMode] = useTrainerDarkMode();
  const headNavSections = [
    // Same 20 sections as the trainer dashboard (team-wide data for leaders)…
    { id: 'workspace', title: 'Workspace', items: [
      // One Home, same as the trainer dashboard (no Team Overview / My Home sub-tabs)
      { id: 'overview', label: 'Home', icon: MenuOverviewIcon, hint: 'My home' },
      { id: 'national_calendar', label: currentUser?.franchise ? 'Classes & Calendar' : 'All India Classes & Calendar', icon: MenuCalendarIcon, hint: 'Every class across India · scheduling', tabs: [['national_calendar', 'All India Classes'], ['sched_calendar', 'Scheduling Calendar', !isHeadRole]] },
      { id: 'utilization', label: 'Work Plan & Utilization', icon: MenuUtilIcon, hint: "Today's plan · tomorrow's plan · EOD", tabs: [['utilization', "Today's Plan"], ['plan_tomorrow', "Tomorrow's Plan"], ['trainer_eod', 'Trainer EOD']] },
      { id: 'session_room', label: 'Class Session Room', icon: MenuLiveIcon, hint: "Today's classes · observe live · recordings · topic classes", tabs: [['session_room', 'Live Classes'], ['class_recordings', 'Class Recordings'], ['topic_allocation', 'Topic Allocation']] },
      { id: 'batches', label: 'Student Allocation & Batches', icon: MenuBatchIcon, alert: canMapTrainers ? pendingAllocationStudents.length : 0, count: scopedBatches.length, hint: 'Batches · students · handover', tabs: [['batches', 'Batches'], ['branches', 'Students by Branch'], ['allocation', 'Student Handover', !canMapTrainers]] },
      { id: 'syllabus_map', label: 'Student Syllabus Map', icon: MenuSyllabusIcon, hint: 'Each student × each module' },
      { id: 'course_syllabus', label: 'Course Syllabus', icon: MenuLmsIcon, hint: 'Make and publish the syllabus of every course · batch progress', tabs: [['course_syllabus', canManageSyllabus ? 'Create & Publish' : 'Published Syllabi'], ['syllabus', `Batch Progress · ${syllabusReport.completionRate}%`]] },
      { id: 'trainer_attendance', label: 'Attendance', icon: MenuAttendanceIcon, hint: 'Trainer attendance · shifts & week-offs', tabs: [['trainer_attendance', 'Trainer Attendance'], ['shift_availability', 'Shifts & Week-offs']] },
      { id: 'lms_library', label: 'LMS – PPT & Materials', icon: MenuLmsIcon, alert: pendingPptCount, count: materials.length, hint: 'Materials · PPT approvals', tabs: [['lms_library', 'Materials'], ['ppt_approval', 'PPT Approvals']] },
      // The Question Bank is a tab inside Test Series; Team Leads have no Test Series, so they open it here
      roleType === 'tl'
        ? { id: 'question_bank', label: 'Assessments & Question Bank', icon: MenuSeriesIcon, hint: 'Question bank · question approvals', tabs: [['question_bank', 'Question Bank'], ['question_approval', 'Question Approvals']] }
        : { id: 'test_series', label: 'Assessments & Question Bank', icon: MenuSeriesIcon, hint: 'Test series · question bank · packages · question approvals', tabs: [['test_series', 'Test Series'], ['question_approval', 'Question Approvals']] },
      { id: 'mastery_lab', label: 'Student Performance', icon: MenuWeakIcon, hint: 'TF Mastery Lab · practice and assessment progress' },
      { id: 'tf_connect', label: 'TF Connect & Doubts', icon: MenuDoubtIcon, alert: doubtsReport.pending.length, hint: 'Groups · doubt box', tabs: [['tf_connect', 'TF Connect'], ['doubts', 'Student Doubts']] },
      { id: 'revision', label: 'Revision & Interview Excellence', icon: MenuWeakIcon, hint: 'Recovery plans · missed-topic classes' },
      { id: 'mock_interviews', label: 'Mock Interviews', icon: Users, hint: 'Cross-trainer mock interviews' },
      { id: 'demos', label: 'Demo Desk', icon: MenuDemoIcon, alert: unassignedDemos.length, count: scopedDemos.length, hint: 'Demo details · amber = awaiting a trainer' },
      { id: 'codivia', label: 'Codivia', icon: MenuSyllabusIcon, hint: 'Assigned charts · accuracy · audit feedback' },
      { id: 'brandforge_share', label: 'Share with BrandForge', icon: BfShareIcon, hint: 'CPC cleared & placed students with photos → BrandForge' },
      { id: 'my_learning', label: 'My Learning', icon: MenuHoursIcon, hint: 'Learning & development · documents · pods · experts', tabs: [['my_learning', 'Learning & Development'], ['trainer_docs', 'Trainer Documents'], ['pods', 'Subject Pods'], ['experts', 'Expert Network']] },
      { id: 'performance_ranking', label: 'Scorecard & Rankings', icon: MenuHoursIcon, hint: 'Performance score & ranking of trainers' },
      { id: 'hours_scorecard', label: 'Hours & Incentives', icon: MenuShiftIcon, hint: 'Class hours vs target · incentive payouts', tabs: [['hours_scorecard', 'Hours Scorecard'], ['incentives', 'Incentive Payouts']] },
      { id: 'meetings', label: 'Meetings & Announcements', icon: Users, hint: 'My meetings · team meetings · announcements', tabs: [['meetings', 'My Meetings'], ['team_meetings', 'Team Meetings'], ['announcements', 'Announcements']] },
      { id: 'leave_requests', label: 'Requests & Leave', icon: MenuLeaveIcon, alert: pendingLeaveCount, alertTone: 'rose', hint: 'Leave · trainer requests · availability', tabs: [['leave_requests', 'Leave Requests'], ['trainer_requests', 'Trainer Requests'], ['sched_availability', 'Availability', !isHeadRole]] },
      { id: 'my_profile', label: 'My Profile', icon: UserCircle2, hidden: !hasSignedInUser, hint: 'Your profile' }
    ] },
    // Student success & academics — team-wide for leaders (components/trainer360/academics)
    { id: 'academics', title: 'Student Success & Academics', items: [
      { id: 'student_lifecycle', label: 'Student Lifecycle & Deadlines', icon: AcLifecycleIcon, hint: 'Deadlines · forecast · priority plan' },
      { id: 'training_completion', label: 'Training Completion', icon: AcCompletionIcon, hint: '5 requirements · verify completion' },
      { id: 'class_requests', label: 'Additional Class Requests', icon: AcRequestIcon, hint: 'Requests to join another batch' },
      { id: 'repeat_classes', label: 'Repeated Classes', icon: AcRepeatIcon, hint: 'Repeat / remedial sessions · pre → post score' },
      { id: 'study_materials', label: 'Study Materials', icon: AcMaterialsIcon, hint: 'Materials per batch & module' },
      { id: 'mock_exams', label: 'Mock Examination', icon: AcMockIcon, hint: 'Full-length mock exams' },
      { id: 'practice_exams', label: 'Practice Examination', icon: AcPracticeIcon, hint: 'Level 1 · 2 · 3 and practice tests' },
      { id: 'certification', label: 'Certification Excellence', icon: AcCertIcon, hint: 'Quota · pipeline · results' },
      { id: 'session_audit', label: 'Academic Audit', icon: AcAuditIcon, hint: 'Session audit of every class' }
    ] },
    { id: 'achievements', title: 'My Achievements', items: [
      { id: 'my_scorecard', label: 'My ScoreCard', icon: AcScoreIcon, hint: 'Targets · score · rank · hours' },
      { id: 'lifetime_achievement', label: 'Lifetime Achievement', icon: AcLifetimeIcon, hint: 'Lifetime totals · badges' }
    ] },
    // …plus what only leaders do (same access rules as before)
    { id: 'leadership', title: 'Leadership', items: [
      { id: 'mapping', label: 'Trainer Mapping', icon: MenuMappingIcon, count: scopedTrainers.length, hint: 'Trainer & batch mapping · trainer team', tabs: [['mapping', 'Trainer Mapping'], ['trainer_team', 'Trainer Team']] },
      { id: 'managers_tls', label: 'Managers & TLs', icon: MenuManagersIcon, hidden: !isHeadRole, count: `${trainerManagersList.length} · ${trainerTLsList.length}`, hint: `${trainerManagersList.length} managers · ${trainerTLsList.length} team leads` },
      { id: 'policy', label: 'Policy Configuration', icon: MenuUtilIcon, hidden: !isHeadRole, hint: 'Hours target · scorecard weights · pass marks · trainer targets' }
    ] }
  ];
  const headNavIds = (it) => [it.id, ...(it.tabs || []).map(([id]) => id)];
  const headNavItem = headNavSections.flatMap((sec) => sec.items).find((it) => headNavIds(it).includes(activeTab)) || null;
  const headNavPrimary = headNavItem ? headNavItem.id : activeTab;
  const headNavTabs = (headNavItem?.tabs || []).filter(([, , hidden]) => !hidden);
  // Screens the top-bar search can open
  const headSearchScreens = headNavSections.flatMap((sec) => sec.items.filter((it) => !it.hidden)).flatMap((it) => [
    { id: it.id, label: it.label },
    ...(it.tabs || []).filter(([id, , hidden]) => id !== it.id && !hidden).map(([id, label]) => ({ id, label: `${label} · ${it.label}` }))
  ]);

  const getNavTitle = () => {
    switch (activeTab) {
      case 'overview': return 'Home';
      case 'allocation': return 'Student Handover & Trainer Allocation Desk';
      case 'branches': return 'Branch-Wise Student Details';
      case 'batches': return 'Batch-Wise Details & Performance';
      case 'syllabus': return 'Syllabus Completion Report';
      case 'course_syllabus': return 'Course Syllabus';
      case 'meetings': return 'Meetings';
      case 'team_meetings': return 'Team Meetings';
      case 'mock_interviews': return 'Cross-Trainer Mock Interviews';
      case 'syllabus_map': return 'Student Syllabus Map';
      case 'tf_connect': return 'TF Connect · Batch & Study Groups';
      case 'revision': return 'Revision, Recovery & Interview Excellence';
      case 'codivia': return 'Codivia · Live Chart Coding';
      case 'trainer_eod': return 'Trainer Daily EOD';
      case 'operational_waste': return 'Six Sigma · DMAIC';
      case 'topic_allocation': return 'Topic-based Allocation';
      case 'training_modules': return 'Training Department — Essential Modules';
      case 'national_calendar': return 'National Academic Calendar';
      case 'training_alerts': return 'Automatic Alerts & Decision Rules';
      case 'trainer_master': return 'Trainer Master';
      case 'student_master': return 'Student Master';
      case 'student_attendance': return 'Attendance — Student Participation';
      case 'mastery_lab': return 'TF Mastery Lab';
      case 'academic_analytics': return 'Academic Analytics';
      case 'my_learning': return 'Learning & Development';
      case 'ppt_approval': return 'PPT & Material Approval Queue';
      case 'question_approval': return 'Question Approval Queue';
      case 'trainer_requests': return 'Trainer Requests';
      case 'announcements': return 'Announcements & Guideline Updates';
      case 'trainer_team': return 'Trainer Team per Student';
      case 'incentives': return 'Incentive Approval & Payouts';
      case 'pods': return 'Subject Pods';
      case 'experts': return 'Freelancer & Expert Network';
      case 'trainer_docs': return 'Trainer Documents';
      case 'policy': return 'Policy Configuration';
      case 'performance_ranking': return 'Trainer Scorecard & Performance Ranking';
      case 'mapping': return 'Trainer and Batch Mapping';
      case 'trainer_attendance': return 'Trainer Attendance & Shift Details';
      case 'demos': return 'Demo Sessions & Conversion Tracker';
      case 'doubts': return 'Student Doubt Box & Escalations';
      case 'lms_library': return 'LMS · PPT & Course Library';
      case 'class_recordings': return 'Class Recordings · All Trainers';
      case 'test_series': return 'Test Series · Mock & Practice Tests';
      case 'question_bank': return 'Question Bank · Question List';
      case 'utilization': return "Today's Plan · Work Plan & Utilization";
      case 'plan_tomorrow': return "Tomorrow's Plan · Work Plan & Utilization";
      case 'my_home': return 'Home';
      case 'student_lifecycle': return 'Student Lifecycle & Deadlines';
      case 'training_completion': return 'Training Completion';
      case 'class_requests': return 'Additional Class Requests';
      case 'repeat_classes': return 'Repeated Classes';
      case 'study_materials': return 'Study Materials';
      case 'mock_exams': return 'Mock Examination';
      case 'practice_exams': return 'Practice Examination';
      case 'certification': return 'Certification Excellence';
      case 'session_audit': return 'Academic Audit · Session Audit';
      case 'my_scorecard': return 'My ScoreCard';
      case 'lifetime_achievement': return 'Lifetime Achievement';
      default: return 'Trainer Portal';
    }
  };

  return (
    <div className={`trainer-theme fixed inset-0 z-50 flex bg-[#0d1a24] text-slate-100 font-sans antialiased overflow-hidden animate-fadeIn ${darkMode ? 'tf-trainer-dark' : ''}`}>
      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed top-4 right-4 z-[999] px-4 py-3 rounded-2xl bg-slate-900 border border-teal-500/50 text-white text-xs font-bold shadow-2xl animate-bounce flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-teal-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Mobile Drawer Overlay */}
      {navOpen && (
        <div
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden"
        />
      )}

      {/* ================= LEFT SIDEBAR (Standard Dark Theme #0b1720) ================= */}
      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 z-50 w-64 bg-[#0b1720] border-r border-[#152a36] shrink-0 flex flex-col transition-transform duration-300 ${
          navOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 border-b border-[#152a36] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/thoughtflows-logo.png"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
              alt="Thoughtflows"
              className="h-7 w-auto object-contain"
            />
            <div className="leading-tight">
              <div className="text-white text-xs font-black tracking-wider">THOUGHTFLOWS</div>
              <div className="text-[9.5px] text-[#00897b] font-bold tracking-widest uppercase">
                {currentLeader.roleCategory}
              </div>
            </div>
          </div>
          <button
            onClick={() => setNavOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Back Button: All Trainer Roles */}
        {onBack && (
          <div className="px-3 pt-3 pb-1">
            <button
              type="button"
              onClick={onBack}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-xs font-semibold transition-all cursor-pointer shadow-xs active:scale-95"
              title="Back to all Trainer Department roles"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-teal-400" />
              <span>All Trainer Roles</span>
            </button>
          </div>
        )}

        {/* Role Identity Card with Regional / Pod Switcher */}
        <div className="px-3 py-2">
          <div className="bg-[#162734] border border-[#213a4d] rounded-2xl p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-white text-[11px] font-bold">
                {roleType === 'head' ? 'Department Head of Training' : roleType === 'manager' ? 'Training Manager' : 'Training Team Lead'}
              </span>
              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-[#00897b]/20 text-[#00897b] border border-[#00897b]/30">
                {roleType === 'head' ? 'EXECUTIVE' : roleType === 'manager' ? 'MANAGEMENT' : 'LEAD'}
              </span>
            </div>

            {roleType === 'head' ? (
              <div className="flex items-center gap-2.5 bg-[#0c1921] border border-[#213a4d] rounded-xl p-2.5">
                <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-black text-sm flex items-center justify-center shadow-xs">
                  {(currentUser?.name || 'H')[0].toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-white text-xs font-bold truncate">{currentUser?.name || 'Department Head of Training'}</div>
                  <div className="text-[#649297] text-[10px] font-medium truncate">{currentUser?.email || 'All 12 Branches · Department Head of Training'}</div>
                </div>
              </div>
            ) : roleType === 'manager' ? (
              <div className="flex items-center gap-2.5 bg-[#0c1921] border border-[#213a4d] rounded-xl p-2.5">
                <div className="w-9 h-9 rounded-full text-white font-black text-sm flex items-center justify-center shadow-xs" style={{ backgroundColor: currentLeader.color || '#0d9488' }}>
                  {(currentLeader.name || 'M')[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-white text-xs font-bold truncate">{currentLeader.name}</div>
                  <div className="text-[#649297] text-[10px] font-medium truncate">
                    {currentLeader.zoneLabel || currentLeader.zone} · {scopedTrainers.length} Faculty
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 bg-[#0c1921] border border-[#213a4d] rounded-xl p-2.5">
                <div className="w-9 h-9 rounded-full text-white font-black text-sm flex items-center justify-center shadow-xs" style={{ backgroundColor: currentLeader.color || '#16a34a' }}>
                  {(currentLeader.name || 'T')[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-white text-xs font-bold truncate">{currentLeader.name}</div>
                  <div className="text-[#649297] text-[10px] font-medium truncate">
                    {currentLeader.zoneLabel || currentLeader.zone} Squad · {scopedTrainers.length} Faculty
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Grouped, collapsible menu (HeadSidebarNav) */}
        <HeadSidebarNav
          activeTab={headNavPrimary}
          onSelect={(id) => (id === 'my_profile' ? setProfileOpen(true) : setActiveTab(id))}
          sections={headNavSections}
        />

        {/* Logout Bottom Action */}
        <div className="p-3 border-t border-[#172d3b]">
          <button
            type="button"
            onClick={workSession.handleLogoutClick}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-950/40 border border-rose-800/50 text-rose-300 hover:text-white hover:bg-rose-900/60 transition-all text-xs font-semibold cursor-pointer shadow-xs"
            title="Sign Out of Trainer Portal"
          >
            <LogOut className="w-3.5 h-3.5 text-rose-400" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* ================= MAIN CONTENT AREA ================= */}
      <main className="flex-1 min-w-0 bg-[#f4f7f8] text-slate-900 overflow-y-auto flex flex-col">
        {/* TOP BAR — same as the trainer dashboard */}
        <header className="px-3 sm:px-6 py-3 border-b border-slate-200/80 bg-white/85 backdrop-blur-sm sticky top-0 z-30 flex items-center gap-2 text-slate-900">
          <button type="button" onClick={() => setNavOpen(true)} className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 shrink-0" aria-label="Open menu"><Menu className="w-5 h-5" /></button>
          <TrainerGlobalSearch
            students={scopedStudents}
            batches={formattedBatchesForSessionRoom}
            materials={materials}
            screens={headSearchScreens}
            onOpen={(id) => (id === 'my_profile' ? setProfileOpen(true) : setActiveTab(id))}
          />
          <div className="flex items-center gap-2 ml-auto">
            <TopClock />
            <BranchPill branch={currentUser?.branch || currentLeader?.zoneLabel || currentLeader?.zone || ''} students={scopedStudents} />
            {(isHeadRole || isManagerRole) && hasSignedInUser && (
              <NotificationBell
                audience="trainer"
                recipientId={currentLeader?.id || ''}
                recipientName={currentUserName}
                onOpenItem={(n) => {
                  if (n?.type === 'approval') setActiveTab('leave_requests');
                  else if (n?.demoId || String(n?.type || '').includes('demo')) setActiveTab('demos');
                }}
              />
            )}
            <ChatButton />
            {currentLeaderTrainerId && currentLeaderTrainerId !== 'LEADER' && <InboxButton trainerId={currentLeaderTrainerId} onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)} />}
            <QuickActions onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)} />
            <button type="button" onClick={loadDashboardData} title="Refresh live data" className="w-10 h-10 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"><RefreshCw className="w-4 h-4" /></button>
            {hasSignedInUser && (
              <>
                <BreakControl
                  ref={workSession.breakRef}
                  branch={currentUser?.branch || ''}
                  onState={workSession.onBreakState}
                />
                <WorkSessionStatusPill
                  sessionStatus={workSession.sessionStatus}
                  workingDurationText={workSession.workingDurationText}
                  onStartClick={() => workSession.setShowStartWorkModal(true)}
                />
              </>
            )}
            <DarkToggle dark={darkMode} setDark={setDarkMode} />
            <AvatarMenu
              name={currentLeader?.name || currentUserName || 'Leader'}
              sub={currentLeader?.roleTitle || ''}
              onProfile={hasSignedInUser ? () => setProfileOpen(true) : null}
              onBackToRoles={onBack || null}
              onLogout={workSession.handleLogoutClick}
            />
            {profileOpen && (
              <React.Suspense fallback={null}>
                <MyProfileModal onClose={() => setProfileOpen(false)} />
              </React.Suspense>
            )}
          </div>
        </header>

        {/* Page title */}
        {activeTab !== 'overview' && (
        <div className="px-4 sm:px-6 pt-4">
          <h1 className="text-xl font-extrabold text-[#0f242d] tracking-tight truncate">{getNavTitle()}</h1>
          <p className="text-xs text-slate-500 font-medium truncate">Thoughtflows Medical Coding Academy · {currentLeader.name} ({currentLeader.roleTitle})</p>
        </div>
        )}

        {/* Merged sections: one sidebar item, several tabs */}
        {headNavTabs.length > 1 && (
          <div className="px-4 sm:px-6 pt-4 flex flex-wrap gap-2">
            {headNavTabs.map(([id, label]) => (
              <button key={id} type="button" onClick={() => setActiveTab(id)}
                className={`px-4 py-2 rounded-full text-xs font-bold border transition cursor-pointer ${
                  activeTab === id ? 'bg-[#0f242d] text-white border-[#0f242d]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}>{label}</button>
            ))}
          </div>
        )}

        {/* Content Body */}
        <div className={`px-4 sm:px-6 lg:px-8 pb-4 sm:pb-6 lg:pb-8 ${activeTab === 'overview' ? 'pt-2 sm:pt-3' : 'pt-4 sm:pt-6 lg:pt-8'} space-y-6 max-w-[1720px] w-full mx-auto`}>
          {/* ================= SECTION: LIVE CLASS SESSION ROOM ================= */}
          <div
            className={activeTab === 'session_room' ? 'space-y-6 animate-fadeIn' : 'fixed top-0 -left-[4000px] w-[1100px] pointer-events-none'}
            aria-hidden={activeTab !== 'session_room'}
          >
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs flex items-center justify-between flex-wrap gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  <h3 className="text-base font-extrabold text-slate-900">Live Class Session &amp; Attendance Room</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  See every trainer's class today, join live classes as an observer, and run your own batches as {currentLeaderTrainerName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('batches')}
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                View All Batches ({scopedBatches.length})
              </button>
            </div>
            <LiveClassMonitor
              trainerIds={isHeadRole ? null : scopedTrainers.map((t) => t.trainerId).filter(Boolean)}
              scopeLabel={isHeadRole ? 'all trainers' : 'your team'}
            />
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-extrabold text-slate-900">{currentUser?.franchise ? "Take a class" : 'My own classes'}</h3>
                <span className="text-[11px] text-slate-500">{currentUser?.franchise ? 'Batches of your branch' : 'Batches allocated to you'} ({myBatchesForSessionRoom.length})</span>
              </div>
              {myBatchesForSessionRoom.length > 0 && <ClassJoinRequestsPanel compact trainerId={currentLeaderTrainerId && currentLeaderTrainerId !== 'LEADER' ? currentLeaderTrainerId : ''} />}
              {roomShown.current ? (
                <ClassSessionRoom
                  trainerId={currentLeaderTrainerId}
                  trainerName={currentLeaderTrainerName}
                  batches={myBatchesForSessionRoom}
                  materials={materials}
                  canDownload={roleType !== 'tl' && (isHeadRole || isManagerRole)}
                  onAttendanceSaved={loadDashboardData}
                />
              ) : (
                <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  No batch is allocated to you, so there is nothing for you to start. Trainers start their own classes — watch them live from Today's Classes above.
                </div>
              )}
            </div>
          </div>

          {/* ================= SECTION 0: EXECUTIVE OVERVIEW ================= */}
          {(activeTab === 'overview' || activeTab === 'my_home') && (
            <div className="space-y-6">
              {hasSignedInUser && (
                <WorkSessionCard
                  sessionStatus={workSession.sessionStatus}
                  attendanceRecord={workSession.attendanceRecord}
                  workStartTime={workSession.workStartTime}
                  workEndTime={workSession.workEndTime}
                  workingDurationText={workSession.workingDurationText}
                  workModalLoading={workSession.workModalLoading}
                  onStartWorkClick={() => workSession.setShowStartWorkModal(true)}
                  onCloseWorkClick={() => workSession.setShowCloseWorkModal(true)}
                  onResumeWorkClick={workSession.handleConfirmStartWork}
                />
              )}
              <TodayBatchesCard scope="all" title={currentUser?.franchise ? "Today's Batches" : "Today's Batches · All India"} onlyBranch={currentUser?.franchise ? currentUser.branch : ''} />
              <TrainerHomeOverview
                team={!leaderHasOwnHome || isHeadRole}
                trainerId={currentLeaderTrainerId}
                trainerName={currentLeader?.name || currentUserName}
                onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)}
              />
            </div>
          )}

          {/* Fallback when there is no personal trainer record (e.g. generic leader view) */}
          {false && activeTab === 'overview' && !leaderHasOwnHome && (
            <div className="space-y-6">
              {hasSignedInUser && (
                <WorkSessionCard
                  sessionStatus={workSession.sessionStatus}
                  attendanceRecord={workSession.attendanceRecord}
                  workStartTime={workSession.workStartTime}
                  workEndTime={workSession.workEndTime}
                  workingDurationText={workSession.workingDurationText}
                  workModalLoading={workSession.workModalLoading}
                  onStartWorkClick={() => workSession.setShowStartWorkModal(true)}
                  onCloseWorkClick={() => workSession.setShowCloseWorkModal(true)}
                  onResumeWorkClick={workSession.handleConfirmStartWork}
                />
              )}

              {/* 5 Core Milestone Counts (Requested: Total Students, Active Students, Syllabus Completed, Certified, Placed) */}
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <GraduationCap className="w-4 h-4 text-[#00897b]" />
                      <span>Academic &amp; Placement Performance Metrics</span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      {roleType === 'head'
                        ? 'Consolidated counts across all 12 academy branches nationwide'
                        : `${currentLeader.name} · Branch counts across your assigned locations: ${scopedBranchNames.join(', ')}`}
                    </p>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                    {roleType === 'head' ? 'All Branches Scope' : `${scopedBranchNames.length} Branches Scoped`}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 pt-1">
                  {/* 1. Total Student Count */}
                  <div
                    onClick={() => setActiveTab('branches')}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 hover:border-slate-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">Total Students</span>
                      <Users className="w-4 h-4 text-slate-600 group-hover:scale-110 transition-transform" />
                    </div>
                    <div className="text-2xl font-black text-slate-900">{studentMilestoneStats.total}</div>
                    <div className="text-[11px] text-slate-500 font-medium mt-1">
                      {roleType === 'head' ? 'All branches combined' : `In ${scopedBranchNames.length} assigned branches`}
                    </div>
                  </div>

                  {/* 2. Active Students */}
                  <div
                    onClick={() => setActiveTab('branches')}
                    className="p-4 rounded-xl border border-blue-200/80 bg-blue-50/40 hover:bg-blue-50/70 hover:border-blue-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10.5px] font-bold text-blue-700 uppercase tracking-wider">Active Students</span>
                      <UserCheck className="w-4 h-4 text-blue-600 group-hover:scale-110 transition-transform" />
                    </div>
                    <div className="text-2xl font-black text-blue-900">{studentMilestoneStats.active}</div>
                    <div className="text-[11px] text-blue-700 font-medium mt-1">
                      Currently in training
                    </div>
                  </div>

                  {/* 3. Syllabus Completed */}
                  <div
                    onClick={() => setActiveTab('syllabus')}
                    className="p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40 hover:bg-emerald-50/70 hover:border-emerald-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10.5px] font-bold text-emerald-700 uppercase tracking-wider">Syllabus Completed</span>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 group-hover:scale-110 transition-transform" />
                    </div>
                    <div className="text-2xl font-black text-emerald-900">{studentMilestoneStats.syllabusDone}</div>
                    <div className="text-[11px] text-emerald-700 font-medium mt-1">
                      100% curriculum cleared
                    </div>
                  </div>

                  {/* 4. Certified */}
                  <div
                    onClick={() => setActiveTab('branches')}
                    className="p-4 rounded-xl border border-purple-200/80 bg-purple-50/40 hover:bg-purple-50/70 hover:border-purple-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10.5px] font-bold text-purple-700 uppercase tracking-wider">Certified</span>
                      <Award className="w-4 h-4 text-purple-600 group-hover:scale-110 transition-transform" />
                    </div>
                    <div className="text-2xl font-black text-purple-900">{studentMilestoneStats.certified}</div>
                    <div className="text-[11px] text-purple-700 font-medium mt-1">
                      AAPC / Exam certified
                    </div>
                  </div>

                  {/* 5. Placed */}
                  <div
                    onClick={() => setActiveTab('branches')}
                    className="p-4 rounded-xl border border-teal-200/80 bg-teal-50/40 hover:bg-teal-50/70 hover:border-teal-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10.5px] font-bold text-teal-800 uppercase tracking-wider">Placed</span>
                      <Briefcase className="w-4 h-4 text-teal-700 group-hover:scale-110 transition-transform" />
                    </div>
                    <div className="text-2xl font-black text-teal-950">{studentMilestoneStats.placed}</div>
                    <div className="text-[11px] text-teal-800 font-medium mt-1">
                      Job offer &amp; joined
                    </div>
                  </div>
                </div>

                {/* Online vs Classroom students — shown separately */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div
                    onClick={() => { setStudentModeFilter('online'); setActiveTab('branches'); }}
                    className="p-4 rounded-xl border border-sky-200 bg-sky-50/60 hover:bg-sky-100/60 hover:border-sky-300 transition-all cursor-pointer flex items-center gap-4"
                  >
                    <div className="w-11 h-11 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0"><Video className="w-5 h-5" /></div>
                    <div className="flex-1">
                      <div className="text-[10.5px] font-bold text-sky-700 uppercase tracking-wider">Online Students</div>
                      <div className="text-2xl font-black text-sky-900">{studentModeStats.online}</div>
                      <div className="text-[11px] text-sky-700 font-medium">{studentModeStats.activeOnline} currently in training</div>
                    </div>
                  </div>
                  <div
                    onClick={() => { setStudentModeFilter('classroom'); setActiveTab('branches'); }}
                    className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-100/60 hover:border-emerald-300 transition-all cursor-pointer flex items-center gap-4"
                  >
                    <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0"><Building2 className="w-5 h-5" /></div>
                    <div className="flex-1">
                      <div className="text-[10.5px] font-bold text-emerald-700 uppercase tracking-wider">Classroom Students</div>
                      <div className="text-2xl font-black text-emerald-900">{studentModeStats.classroom}</div>
                      <div className="text-[11px] text-emerald-700 font-medium">{studentModeStats.activeClassroom} currently in training</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Handover & Allocation Alert for Department Head / Trainer Manager */}
              {canMapTrainers && (
                <div
                  onClick={() => setActiveTab('allocation')}
                  className={`border-2 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs transition-all cursor-pointer ${
                    pendingAllocationStudents.length > 0
                      ? 'bg-amber-50/90 border-amber-300 hover:bg-amber-100/80'
                      : 'bg-emerald-50/70 border-emerald-200 hover:bg-emerald-100/60'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-lg shrink-0 ${
                      pendingAllocationStudents.length > 0 ? 'bg-amber-500 text-white' : 'bg-emerald-500 text-white'
                    }`}>
                      {pendingAllocationStudents.length > 0 ? '⏳' : '✓'}
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                        <span>
                          {pendingAllocationStudents.length > 0
                            ? `${pendingAllocationStudents.length} Student${pendingAllocationStudents.length > 1 ? 's' : ''} Handed Over — Pending Faculty Allocation`
                            : 'All Handed Over Students Allocated to Faculty'}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          pendingAllocationStudents.length > 0 ? 'bg-amber-200 text-amber-900' : 'bg-emerald-200 text-emerald-900'
                        }`}>
                          {pendingAllocationStudents.length > 0 ? 'Action Required' : 'Up to date'}
                        </span>
                      </h4>
                      <p className="text-xs text-slate-600 font-medium mt-0.5">
                        {pendingAllocationStudents.length > 0
                          ? 'Admitted students received from HR counsellors awaiting faculty & batch assignment.'
                          : `${allocatedStudents.length} total students actively assigned across training batches.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 shadow-2xs hover:bg-[#00897b] hover:text-white transition-colors">
                      Open Handover &amp; Allocation Desk →
                    </span>
                  </div>
                </div>
              )}

              {/* Operational KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div
                  onClick={() => setActiveTab('batches')}
                  className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Active Batches
                    </span>
                    <Layers className="w-5 h-5 text-blue-600 group-hover:scale-110 transition-transform" />
                  </div>
                  <div className="text-2xl font-black text-slate-900">{scopedBatches.length}</div>
                  <div className="text-xs text-blue-700 font-semibold mt-1">
                    Mapped to {scopedTrainers.length} faculty trainers →
                  </div>
                </div>

                <div
                  onClick={() => setActiveTab('mapping')}
                  className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Faculty Mapping</span>
                    <Users className="w-4 h-4 text-purple-600 group-hover:scale-110 transition-transform" />
                  </div>
                  <div className="text-2xl font-black text-slate-900">{scopedTrainers.length} Trainers</div>
                  <div className="text-xs text-purple-700 font-semibold mt-1">100% Batches Mapped →</div>
                </div>

                <div
                  onClick={() => setActiveTab('trainer_attendance')}
                  className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Faculty Attendance</span>
                    <Calendar className="w-4 h-4 text-emerald-600 group-hover:scale-110 transition-transform" />
                  </div>
                  <div className="text-2xl font-black text-slate-900">95% Average</div>
                  <div className="text-xs text-emerald-700 font-semibold mt-1">Live Shift Adherence →</div>
                </div>

                <div
                  onClick={() => setActiveTab('shift_availability')}
                  className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Shift &amp; Availability</span>
                    <Clock className="w-4 h-4 text-amber-500 group-hover:scale-110 transition-transform" />
                  </div>
                  <div className="text-2xl font-black text-slate-900">
                    {isHeadRole ? 'Roster Allocator' : 'My Shift & Roster'}
                  </div>
                  <div className="text-xs text-amber-700 font-semibold mt-1">
                    {isHeadRole ? 'Manage shifts & week offs →' : 'View shift & weekly roster →'}
                  </div>
                </div>

                <div
                  onClick={() => setActiveTab('revision')}
                  className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Revision &amp; Recovery
                    </span>
                    <AlertTriangle className="w-5 h-5 text-rose-500 group-hover:scale-110 transition-transform" />
                  </div>
                  <div className="text-2xl font-black text-rose-600">{allWeakStudents.length}</div>
                  <div className="text-xs text-rose-600 font-semibold mt-1">
                    Attendance &lt; 75% or Low Score →
                  </div>
                </div>
              </div>

              {/* Unassigned Demos Alert for Trainer Head & Manager */}
              {unassignedDemos.length > 0 && (
                <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-black text-lg shrink-0">
                      ⚠️
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold text-amber-950 flex items-center gap-2">
                        <span>{unassignedDemos.length} Demo{unassignedDemos.length > 1 ? 's' : ''} Awaiting Trainer Assignment</span>
                        <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900">Action Required</span>
                      </h4>
                      <p className="text-xs text-amber-800 font-medium mt-0.5">
                        Booked by HR counselors and waiting for {roleType === 'manager' ? 'Trainer Manager' : 'Department Head of Training'} to assign available faculty.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setActiveTab('demos'); setDemoFilterTab('unassigned'); }}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-xs transition-all cursor-pointer shrink-0"
                  >
                    Assign Trainers Now ({unassignedDemos.length}) →
                  </button>
                </div>
              )}

              {/* Bottom Operational Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div
                  onClick={() => setActiveTab('utilization')}
                  className="bg-white p-4 rounded-2xl border border-teal-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group bg-gradient-to-br from-white to-teal-50/40"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] font-bold text-teal-800 uppercase">Hourly Utilization</span>
                    <Clock className="w-4 h-4 text-teal-600" />
                  </div>
                  <div className="text-xl font-black text-slate-900">8-Hour Workday</div>
                  <div className="text-[11px] text-teal-700 font-semibold mt-0.5">Track Hour-by-Hour Progress →</div>
                </div>
                <div
                  onClick={() => setActiveTab('demos')}
                  className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] font-bold text-slate-400 uppercase">Demos Tracked</span>
                    <Video className="w-4 h-4 text-cyan-600" />
                  </div>
                  <div className="text-xl font-black text-slate-900">{scopedDemos.length} Total</div>
                  <div className="text-[11px] text-cyan-700 font-medium mt-0.5">
                    {unassignedDemos.length > 0 ? (
                      <span className="text-amber-700 font-extrabold">⚠️ {unassignedDemos.length} Awaiting Assignment · </span>
                    ) : null}
                    {demoReport.scheduled.length} Scheduled →
                  </div>
                </div>

                <div
                  onClick={() => setActiveTab('doubts')}
                  className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] font-bold text-slate-400 uppercase">Student Doubts</span>
                    <MessageSquare className="w-4 h-4 text-amber-500" />
                  </div>
                  <div className="text-xl font-black text-slate-900">{doubtsReport.pending.length} Pending</div>
                  <div className="text-[11px] text-amber-700 font-medium mt-0.5">{doubtsReport.resolved.length} Resolved →</div>
                </div>
              </div>

              {/* Training Leadership: Trainer Managers & Team Leads Quick Cards (Head Command) */}
              {isHeadRole && (
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-6 space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                        <Briefcase className="w-4 h-4 text-[#00897b]" />
                        <span>Training Operations: Managers &amp; Team Leads ({trainerManagersList.length} Managers · {trainerTLsList.length} TLs)</span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Zonal managers and squad team leads overseeing faculty, batch allocation, and student curriculum nationwide.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('managers_tls')}
                      className="text-xs font-bold text-[#00897b] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>View All Managers &amp; TL Details →</span>
                    </button>
                  </div>

                  {/* 2 Managers + 3 Team Leads Overview Row */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5">
                    {/* Trainer Managers */}
                    {trainerManagersList.map((m) => (
                      <div
                        key={m.id}
                        onClick={() => setActiveTab('managers_tls')}
                        className="p-4 rounded-xl border border-teal-200/80 bg-teal-50/30 hover:bg-teal-50/70 hover:border-teal-400 transition-all cursor-pointer shadow-2xs group flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-2">
                            <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-teal-100 text-teal-900">
                              TRAINER MANAGER
                            </span>
                            <span className="text-[10px] font-bold text-teal-700">{m.zone}</span>
                          </div>
                          <div className="text-base font-black text-slate-900 group-hover:text-teal-800 transition-colors">
                            {m.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                            {m.zoneLabel}
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-teal-100 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                          <span>{m.teamLeads?.length || 2} Reporting TLs</span>
                          <span className="text-teal-700 font-black">{m.trainersCount} Faculty</span>
                        </div>
                      </div>
                    ))}

                    {/* Team Leads */}
                    {trainerTLsList.map((tl) => (
                      <div
                        key={tl.id}
                        onClick={() => setActiveTab('managers_tls')}
                        className="p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/30 hover:bg-emerald-50/70 hover:border-emerald-400 transition-all cursor-pointer shadow-2xs group flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-2">
                            <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900">
                              TEAM LEAD (TL)
                            </span>
                            <span className="text-[10px] font-bold text-emerald-700">{tl.zone}</span>
                          </div>
                          <div className="text-base font-black text-slate-900 group-hover:text-emerald-800 transition-colors">
                            {tl.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                            Reports to: {tl.managerName}
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-emerald-100 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                          <span>{tl.batchesCount} Batches</span>
                          <span className="text-emerald-700 font-black">{tl.trainersCount} Squad</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Branch Overview Grid */}
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      {roleType === 'head' ? 'Branch Academic & Placement Overview' : `${currentLeader.name}'s Branches Overview`}
                    </h3>
                    <p className="text-xs text-slate-400">Total, active, syllabus completion, certification and placement counts per branch.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('branches')}
                    className="text-xs font-bold text-[#00897b] hover:underline"
                  >
                    View All Student Lists →
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                  {branchWiseReport.map((b) => (
                    <div
                      key={b.branchName}
                      onClick={() => {
                        setSelectedBranch(b.branchName);
                        setStudentModeFilter('all');
                        setActiveTab('branches');
                      }}
                      className="p-4 rounded-xl border border-slate-200 bg-white hover:bg-teal-50/40 hover:border-teal-300 transition-all cursor-pointer shadow-2xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-slate-900">{b.branchName}</span>
                        <span className="text-[10.5px] font-extrabold text-[#00897b] bg-teal-50 px-2 py-0.5 rounded-md border border-teal-200/60">
                          {b.totalStudents} Students
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 mt-2 text-[10.5px] font-bold">
                        <span
                          onClick={(e) => { e.stopPropagation(); setSelectedBranch(b.branchName); setStudentModeFilter('online'); setActiveTab('branches'); }}
                          className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100"
                        >
                          Online {b.onlineStudents}
                        </span>
                        <span
                          onClick={(e) => { e.stopPropagation(); setSelectedBranch(b.branchName); setStudentModeFilter('classroom'); setActiveTab('branches'); }}
                          className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                        >
                          Classroom {b.classroomStudents}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 mt-3 pt-2.5 border-t border-slate-100 text-[11px]">
                        <div>
                          <span className="text-slate-400 block text-[9.5px] font-bold uppercase">Active</span>
                          <span className="font-extrabold text-blue-700">{b.activeStudents}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] font-bold uppercase">Syllabus Done</span>
                          <span className="font-extrabold text-emerald-700">{b.syllabusCompleted}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] font-bold uppercase">Certified</span>
                          <span className="font-extrabold text-purple-700">{b.certified}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] font-bold uppercase">Placed</span>
                          <span className="font-extrabold text-teal-800">{b.placed}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================= SECTION: TRAINER MANAGERS & TEAM LEADS ================= */}
          {activeTab === 'managers_tls' && (
            <div className="space-y-6 animate-fadeIn">
              {/* Top Command Banner with View Mode Switch */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider font-extrabold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                      TRAINING LEADERSHIP DIRECTORY
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs font-bold text-slate-500">Pan-India Operations</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                    Trainer Managers &amp; Trainer Team Leads
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                    Supervisory chain of command: Zonal Training Managers oversee regional pod Team Leads, who directly mentor and allocate faculty trainers across batches and branches.
                  </p>
                </div>

                {/* View Switcher: Cards vs Chart */}
                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 self-stretch sm:self-auto justify-center">
                  <button
                    type="button"
                    onClick={() => setLeadershipViewMode('cards')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      leadershipViewMode === 'cards'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5 text-teal-600" />
                    <span>Leadership Profiles</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeadershipViewMode('chart')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      leadershipViewMode === 'chart'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Network className="w-3.5 h-3.5 text-blue-600" />
                    <span>Org Hierarchy Tree</span>
                  </button>
                </div>
              </div>

              {/* View 1: Visual Hierarchy Chart */}
              {leadershipViewMode === 'chart' ? (
                <div className="space-y-4">
                  <TrainerOrgHierarchyChart
                    head={trainerCredentials?.head}
                    managers={trainerManagersList}
                    teamLeads={trainerTLsList}
                    faculty={trainers}
                    onSelectNode={(node) => {
                      if (node?.roleType === 'manager') {
                        flashToast(`Filtered to Trainer Manager: ${node.name}`);
                      } else if (node?.roleType === 'tl') {
                        flashToast(`Filtered to Training Team Lead: ${node.name}`);
                      }
                    }}
                  />
                </div>
              ) : (
                /* View 2: Detailed Leadership Cards & Tables */
                <div className="space-y-6">
                  {/* Executive Metric Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    <div className="bg-white rounded-2xl p-4 border border-teal-200/90 shadow-2xs">
                      <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-teal-800 font-mono">
                        Trainer Managers
                      </div>
                      <div className="text-3xl font-black text-slate-900 my-1">
                        {trainerManagersList.length}
                      </div>
                      <div className="text-[11px] text-teal-700 font-medium">
                        TN/KL &amp; AP/TS Zonal Managers
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-4 border border-emerald-200/90 shadow-2xs">
                      <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-emerald-800 font-mono">
                        Trainer Team Leads
                      </div>
                      <div className="text-3xl font-black text-slate-900 my-1">
                        {trainerTLsList.length}
                      </div>
                      <div className="text-[11px] text-emerald-700 font-medium">
                        Regional Pod Squad Leaders
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-4 border border-blue-200/90 shadow-2xs">
                      <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-blue-800 font-mono">
                        Faculty Supervised
                      </div>
                      <div className="text-3xl font-black text-slate-900 my-1">
                        {scopedTrainers.length}
                      </div>
                      <div className="text-[11px] text-blue-700 font-medium">
                        Active Faculty in Squads
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-4 border border-purple-200/90 shadow-2xs">
                      <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-purple-800 font-mono">
                        Batches &amp; Students
                      </div>
                      <div className="text-3xl font-black text-slate-900 my-1">
                        {scopedBatches.length} <span className="text-base text-slate-400 font-normal">/ {scopedStudents.length}</span>
                      </div>
                      <div className="text-[11px] text-purple-700 font-medium">
                        Live Batches / Enrolled Scholars
                      </div>
                    </div>
                  </div>

                  {/* Section 1: TRAINER MANAGERS DETAILS */}
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-6 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-teal-100 text-teal-800 flex items-center justify-center shadow-xs">
                          <Briefcase className="w-5 h-5 text-teal-700" />
                        </div>
                        <div>
                          <h3 className="text-base font-extrabold text-slate-900">
                            Trainer Managers ({trainerManagersList.length})
                          </h3>
                          <p className="text-xs text-slate-500">
                            Zonal managers reporting directly to Head of Training. Responsible for multi-branch faculty shifts, syllabus approvals &amp; TL oversight.
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold px-3 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                        Level 2 Leadership Tier
                      </span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
                      {trainerManagersList.length === 0 ? (
                        <div className="col-span-full p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
                          <Briefcase className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                          <p className="text-sm font-bold text-slate-700">No Trainer Managers Created Yet</p>
                          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                            User accounts created with the &quot;TRAINING TEAM MANAGER&quot; or &quot;Trainer Manager&quot; role in Admin Management will automatically populate here.
                          </p>
                        </div>
                      ) : (
                        trainerManagersList.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-2xl border border-teal-200/90 bg-gradient-to-br from-white via-teal-50/20 to-teal-50/40 p-5 shadow-xs hover:shadow-md transition-all space-y-4"
                        >
                          {/* Manager Header */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3.5">
                              <div
                                className="w-12 h-12 rounded-2xl text-white font-black text-lg flex items-center justify-center shadow-md shrink-0"
                                style={{ backgroundColor: m.color || '#0d9488' }}
                              >
                                {m.badge || 'TM'}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <h4 className="text-lg font-black text-slate-900 tracking-tight">{m.name}</h4>
                                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 border border-teal-200">
                                    {m.role}
                                  </span>
                                </div>
                                <div className="text-xs font-bold text-teal-800 flex items-center gap-1.5 mt-0.5">
                                  <span>{m.zone}</span>
                                  <span>·</span>
                                  <span className="text-slate-500 font-medium">{m.zoneLabel}</span>
                                </div>
                              </div>
                            </div>

                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10.5px] font-bold text-emerald-700 shrink-0">
                              <CheckCircle className="w-3 h-3 text-emerald-600" />
                              <span>{m.status}</span>
                            </span>
                          </div>

                          {/* Contact Info Row */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-white/80 p-3 rounded-xl border border-teal-100">
                            <div className="flex items-center gap-2 text-slate-600 truncate">
                              <Mail className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                              <a href={`mailto:${m.email}`} className="hover:text-teal-800 hover:underline truncate font-medium">
                                {m.email}
                              </a>
                            </div>
                            <div className="flex items-center gap-2 text-slate-600">
                              <Phone className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                              <a href={`tel:${m.phone}`} className="hover:text-teal-800 font-medium">
                                {m.phone}
                              </a>
                              {m.phone && m.phone !== '—' && (
                                <button
                                  type="button"
                                  onClick={() => redirectToWhatsAppWeb(m.phone, `Hello ${m.name}, this is Head of Training reaching out regarding your training operations.`)}
                                  className="ml-auto text-[10px] font-extrabold text-emerald-700 hover:underline px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200"
                                >
                                  WhatsApp
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Reporting Team Leads under this Manager */}
                          <div>
                            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                              Reporting Team Leads (TLs)
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(m.teamLeads || []).map((tl) => (
                                <span
                                  key={tl.id}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800"
                                >
                                  <Users className="w-3 h-3 text-emerald-600" />
                                  <span>{tl.name} ({tl.zone})</span>
                                </span>
                              ))}
                              {(!m.teamLeads || m.teamLeads.length === 0) && (
                                <span className="text-xs text-slate-400 italic">Direct Zonal Lead</span>
                              )}
                            </div>
                          </div>

                          {/* Assigned Branches */}
                          <div>
                            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                              Assigned Regional Branches ({m.branches?.length || 0})
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {(m.branches || []).map((br) => (
                                <span
                                  key={br}
                                  className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-semibold border border-slate-200"
                                >
                                  {br}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Leadership Metrics Bar */}
                          <div className="pt-3 border-t border-teal-100 grid grid-cols-3 gap-2 text-center bg-white/70 p-2.5 rounded-xl border border-teal-100">
                            <div>
                              <div className="text-[10px] text-slate-400 font-bold uppercase">Supervised Faculty</div>
                              <div className="text-base font-black text-teal-800">{m.trainersCount} Faculty</div>
                            </div>
                            <div>
                              <div className="text-[10px] text-slate-400 font-bold uppercase">Active Batches</div>
                              <div className="text-base font-black text-blue-700">{m.batchesCount} Batches</div>
                            </div>
                            <div>
                              <div className="text-[10px] text-slate-400 font-bold uppercase">Students Handled</div>
                              <div className="text-base font-black text-slate-900">{m.studentsCount} Students</div>
                            </div>
                          </div>
                        </div>
                      ))
                      )}
                    </div>
                  </div>

                  {/* Section 2: TRAINER TEAM LEADS (TLs) DETAILS */}
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-6 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shadow-xs">
                          <Users className="w-5 h-5 text-emerald-700" />
                        </div>
                        <div>
                          <h3 className="text-base font-extrabold text-slate-900">
                            Trainer Team Leads (TLs) ({trainerTLsList.length})
                          </h3>
                          <p className="text-xs text-slate-500">
                            Pod leaders overseeing daily faculty squad operations, live classroom monitoring, and doubt resolutions.
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                        Level 3 Leadership Tier
                      </span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 pt-1">
                      {trainerTLsList.length === 0 ? (
                        <div className="col-span-full p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
                          <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                          <p className="text-sm font-bold text-slate-700">No Training Team Leads Created Yet</p>
                          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                            User accounts created with the &quot;TRAINING TEAM LEAD&quot; or &quot;Training Team Lead&quot; role in Admin Management will automatically populate here.
                          </p>
                        </div>
                      ) : (
                        trainerTLsList.map((tl) => (
                        <div
                          key={tl.id}
                          className="rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-white via-emerald-50/20 to-emerald-50/30 p-5 shadow-xs hover:shadow-md transition-all space-y-4 flex flex-col justify-between"
                        >
                          <div className="space-y-3.5">
                            {/* TL Header */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-3">
                                <div
                                  className="w-11 h-11 rounded-2xl text-white font-black text-base flex items-center justify-center shadow-md shrink-0"
                                  style={{ backgroundColor: tl.color || '#16a34a' }}
                                >
                                  {tl.badge || 'TL'}
                                </div>
                                <div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <h4 className="text-base font-black text-slate-900 tracking-tight">{tl.name}</h4>
                                    <span className="text-[9.5px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-200">
                                      {tl.badge}
                                    </span>
                                  </div>
                                  <div className="text-[11px] font-bold text-emerald-800">
                                    {tl.zoneLabel} ({tl.zone})
                                  </div>
                                </div>
                              </div>

                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                                <CheckCircle className="w-2.5 h-2.5 text-emerald-600" />
                                <span>{tl.status}</span>
                              </span>
                            </div>

                            {/* Reporting Manager — Head of Trainer can reassign */}
                            {isHeadRole ? (
                              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-teal-50 border border-teal-200 w-full">
                                <Briefcase className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                <span className="text-[10px] font-bold text-teal-900 shrink-0">Reports to:</span>
                                <select
                                  value={tl.managerId || ''}
                                  disabled={savingAssignment === `tl_${tl.id}`}
                                  onChange={(e) => handleAssignTlManager(tl, e.target.value)}
                                  className="flex-1 min-w-0 text-xs font-bold text-teal-900 bg-white border border-teal-200 rounded-lg px-1.5 py-1 outline-none cursor-pointer disabled:opacity-50"
                                >
                                  <option value="">— Unassigned —</option>
                                  {trainerManagersList.map((m) => (
                                    <option key={m.id} value={m.id}>{m.name}</option>
                                  ))}
                                </select>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-teal-50 border border-teal-200 text-xs font-bold text-teal-900 w-full">
                                <Briefcase className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                <span>Reports to: <strong>{tl.managerName}</strong></span>
                              </div>
                            )}

                            {/* Contact Info */}
                            <div className="space-y-1.5 text-xs bg-white/80 p-3 rounded-xl border border-emerald-100">
                              <div className="flex items-center gap-2 text-slate-600 truncate">
                                <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <a href={`mailto:${tl.email}`} className="hover:text-emerald-800 hover:underline truncate font-medium">
                                  {tl.email}
                                </a>
                              </div>
                              <div className="flex items-center gap-2 text-slate-600">
                                <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <a href={`tel:${tl.phone}`} className="hover:text-emerald-800 font-medium">
                                  {tl.phone}
                                </a>
                                {tl.phone && tl.phone !== '—' && (
                                  <button
                                    type="button"
                                    onClick={() => redirectToWhatsAppWeb(tl.phone, `Hello ${tl.name}, this is Head of Training contacting you regarding your faculty squad.`)}
                                    className="ml-auto text-[10px] font-extrabold text-emerald-700 hover:underline px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200"
                                  >
                                    WhatsApp
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Supervised Faculty Squad */}
                            <div>
                              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                                <span>Faculty Squad</span>
                                <span className="text-emerald-700 font-black">{tl.trainersCount} Trainers</span>
                              </div>
                              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-1">
                                {(tl.trainers || []).map((tr) => (
                                  <span
                                    key={tr.id || tr.trainerId || tr.name}
                                    className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-medium text-slate-700"
                                  >
                                    {tr.name || tr.trainerName}
                                  </span>
                                ))}
                              </div>
                            </div>

                            {/* Assigned Pod Branches */}
                            <div>
                              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                                Pod Branches
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {(tl.branches || []).map((br) => (
                                  <span
                                    key={br}
                                    className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium"
                                  >
                                    {br}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>

                          {/* TL Metrics Footer */}
                          <div className="pt-3 border-t border-emerald-100 grid grid-cols-2 gap-2 text-center bg-white/70 p-2.5 rounded-xl border border-emerald-100">
                            <div>
                              <div className="text-[10px] text-slate-400 font-bold uppercase">Squad Batches</div>
                              <div className="text-sm font-black text-blue-700">{tl.batchesCount} Batches</div>
                            </div>
                            <div>
                              <div className="text-[10px] text-slate-400 font-bold uppercase">Students Handled</div>
                              <div className="text-sm font-black text-slate-900">{tl.studentsCount} Students</div>
                            </div>
                          </div>
                        </div>
                      )))}
                    </div>
                  </div>

                  {/* Section 3: COMPLETE LEADERSHIP MASTER MATRIX TABLE */}
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-6 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Complete Training Leadership Matrix
                        </h3>
                        <p className="text-xs text-slate-500">
                          Consolidated roster showing reporting line, zone, branch footprint, and direct faculty count for each manager and team lead.
                        </p>
                      </div>
                      <span className="text-xs font-bold text-[#00897b]">
                        Showing {filteredLeadershipList.length} of {trainerManagersList.length + trainerTLsList.length} Leaders
                      </span>
                    </div>

                    {/* Column Filters for Leadership Matrix */}
                    <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Role Tier</label>
                          <select
                            value={matrixRoleFilter}
                            onChange={(e) => setMatrixRoleFilter(e.target.value)}
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                          >
                            <option value="all">All Role Tiers</option>
                            <option value="manager">Trainer Managers ({trainerManagersList.length})</option>
                            <option value="tl">Trainer Team Leads ({trainerTLsList.length})</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Assigned Zone</label>
                          <select
                            value={matrixZoneFilter}
                            onChange={(e) => setMatrixZoneFilter(e.target.value)}
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                          >
                            <option value="all">All Zones</option>
                            {matrixUniqueZones.map((z) => (
                              <option key={z} value={z}>{z}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Status</label>
                          <select
                            value={matrixStatusFilter}
                            onChange={(e) => setMatrixStatusFilter(e.target.value)}
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                          >
                            <option value="all">All Statuses</option>
                            <option value="active">Active · On Duty</option>
                            <option value="inactive">Inactive / On Leave</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Search Leader</label>
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={matrixSearch}
                              onChange={(e) => setMatrixSearch(e.target.value)}
                              placeholder="Name, email, phone, zone..."
                              className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 placeholder-slate-400 outline-none focus:border-teal-500"
                            />
                          </div>
                        </div>
                      </div>

                      {(matrixRoleFilter !== 'all' || matrixZoneFilter !== 'all' || matrixStatusFilter !== 'all' || matrixSearch) && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMatrixRoleFilter('all');
                              setMatrixZoneFilter('all');
                              setMatrixStatusFilter('all');
                              setMatrixSearch('');
                            }}
                            className="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
                          >
                            ✕ Reset Filters
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                          <tr>
                            <th className="py-3 px-3">Role Tier</th>
                            <th className="py-3 px-3">Leader Name</th>
                            <th className="py-3 px-3">Reporting To</th>
                            <th className="py-3 px-3">Assigned Zone</th>
                            <th className="py-3 px-3">Branch Footprint</th>
                            <th className="py-3 px-3">Supervised Faculty</th>
                            <th className="py-3 px-3">Batches</th>
                            <th className="py-3 px-3">Email Address</th>
                            <th className="py-3 px-3">Contact Phone</th>
                            <th className="py-3 px-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {filteredLeadershipList.length === 0 && (
                            <tr>
                              <td colSpan={10} className="py-8 text-center text-slate-400">
                                No training leaders match the selected filters.
                              </td>
                            </tr>
                          )}
                          {filteredLeadershipList.map((ldr) => (
                            <tr key={`${ldr.roleTier}-${ldr.id}`} className={ldr.roleTier === 'manager' ? 'hover:bg-teal-50/30' : 'hover:bg-emerald-50/30'}>
                              <td className="py-3 px-3">
                                {ldr.roleTier === 'manager' ? (
                                  <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 font-black text-[10px] uppercase border border-teal-200">
                                    Trainer Manager
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-black text-[10px] uppercase border border-emerald-200">
                                    Trainer Team Lead
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 font-black text-slate-900">{ldr.name}</td>
                              <td className="py-3 px-3 font-semibold text-blue-700">
                                {ldr.roleTier === 'manager'
                                  ? (trainerCredentials?.head?.[0]?.name ? `Head of Training (${trainerCredentials.head[0].name})` : 'Head of Training')
                                  : (ldr.managerName ? `${ldr.managerName} (Manager)` : 'Training Manager')}
                              </td>
                              <td className="py-3 px-3 font-medium text-teal-800">{ldr.zone} ({ldr.zoneLabel})</td>
                              <td className="py-3 px-3 text-[11px] max-w-[180px] truncate">{ldr.branches?.join(', ') || (ldr.roleTier === 'manager' ? 'All Zone Branches' : 'Pod Branches')}</td>
                              <td className="py-3 px-3 font-black text-slate-900">{ldr.trainersCount} Trainers</td>
                              <td className="py-3 px-3 font-bold text-blue-700">{ldr.batchesCount} Batches</td>
                              <td className="py-3 px-3 font-mono text-[11px] text-slate-500">{ldr.email}</td>
                              <td className="py-3 px-3 font-mono text-[11px]">{ldr.phone}</td>
                              <td className="py-3 px-3">
                                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10px] border border-emerald-200">
                                  {ldr.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= SECTION 1: BRANCH-WISE STUDENT DETAILS ================= */}
          {activeTab === 'branches' && (
            <div className="space-y-6">
              {/* Branch Filter Pills */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                    Select Branch ({scopedBranchNames.length}):
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search student by name, ID or phone..."
                      className="bg-slate-50 border border-slate-200 text-xs rounded-xl px-3 py-1.5 outline-none focus:border-[#00897b] w-64"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedBranch('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      selectedBranch === 'all'
                        ? 'bg-[#00897b] text-white shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    All {roleType === 'head' ? 'Academy Branches' : 'Your Branches'} ({scopedStudents.length})
                  </button>
                  {scopedBranchNames.map((bName) => {
                    const count = scopedStudents.filter(
                      (s) => String(s.branch || s.location || '').toLowerCase() === bName.toLowerCase()
                    ).length;
                    return (
                      <button
                        key={bName}
                        type="button"
                        onClick={() => setSelectedBranch(bName)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          selectedBranch === bName
                            ? 'bg-[#00897b] text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {bName} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5 Milestone Cards for Selected Branch */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Students</span>
                    <Users className="w-4 h-4 text-slate-500" />
                  </div>
                  <div className="text-2xl font-black text-slate-900">{selectedBranchMilestones.total}</div>
                  <div className="text-[10.5px] text-slate-400 font-medium mt-0.5 truncate">
                    {selectedBranch === 'all' ? (roleType === 'head' ? 'All 12 Branches' : `${scopedBranchNames.length} Branches`) : selectedBranch}
                  </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-blue-200/80 shadow-2xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Active Students</span>
                    <UserCheck className="w-4 h-4 text-blue-600" />
                  </div>
                  <div className="text-2xl font-black text-blue-900">{selectedBranchMilestones.active}</div>
                  <div className="text-[10.5px] text-blue-600 font-medium mt-0.5">In active training</div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-2xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Syllabus Completed</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="text-2xl font-black text-emerald-900">{selectedBranchMilestones.syllabusDone}</div>
                  <div className="text-[10.5px] text-emerald-600 font-medium mt-0.5">100% curriculum done</div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-purple-200/80 shadow-2xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider">Certified</span>
                    <Award className="w-4 h-4 text-purple-600" />
                  </div>
                  <div className="text-2xl font-black text-purple-900">{selectedBranchMilestones.certified}</div>
                  <div className="text-[10.5px] text-purple-600 font-medium mt-0.5">AAPC certified</div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-teal-200/80 shadow-2xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-teal-800 uppercase tracking-wider">Placed</span>
                    <Briefcase className="w-4 h-4 text-teal-700" />
                  </div>
                  <div className="text-2xl font-black text-teal-950">{selectedBranchMilestones.placed}</div>
                  <div className="text-[10.5px] text-teal-700 font-medium mt-0.5">Placed in career</div>
                </div>
              </div>

              {/* Detailed Student Table */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Students in {selectedBranch === 'all' ? (roleType === 'head' ? 'All Academy Branches' : 'Your Assigned Branches') : selectedBranch} ({filteredStudents.length})
                    </h3>
                    <p className="text-xs text-slate-400">Complete student enrollment profile, batch mapping, and attendance status.</p>
                  </div>
                </div>

                {/* Column Filters Bar for Branch-Wise Students Table */}
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                    <span className="font-bold text-slate-600 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <Filter className="w-3.5 h-3.5 text-teal-600" /> Filter Table Columns:
                    </span>
                    <span className="font-bold text-slate-400 text-[11px]">
                      Showing {filteredStudents.length} of {scopedStudents.length} students
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {/* Branch Filter */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Branch</label>
                      <select
                        value={selectedBranch}
                        onChange={(e) => setSelectedBranch(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Branches ({scopedStudents.length})</option>
                        {scopedBranchNames.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    {/* Course Filter */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Course</label>
                      <select
                        value={studentCourseFilter}
                        onChange={(e) => setStudentCourseFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Courses ({scopedStudents.length})</option>
                        {studentUniqueCourses.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    {/* Batch Filter */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Batch</label>
                      <select
                        value={selectedBatch}
                        onChange={(e) => setSelectedBatch(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Batches</option>
                        {studentUniqueBatches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    {/* Faculty Filter */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Faculty</label>
                      <select
                        value={selectedTrainer}
                        onChange={(e) => setSelectedTrainer(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Faculty</option>
                        {studentUniqueTrainers.map((tr) => (
                          <option key={tr} value={tr}>{tr}</option>
                        ))}
                      </select>
                    </div>

                    {/* Attendance Filter */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Attendance</label>
                      <select
                        value={studentAttendanceFilter}
                        onChange={(e) => setStudentAttendanceFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Attendance</option>
                        <option value="good">Good (≥75%)</option>
                        <option value="risk">At Risk (&lt;75%)</option>
                      </select>
                    </div>

                    {/* Placement Filter */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Placement</label>
                      <select
                        value={studentPlacementFilter}
                        onChange={(e) => setStudentPlacementFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Placement</option>
                        <option value="placed">Placed</option>
                        <option value="in_course">In Course</option>
                      </select>
                    </div>
                  </div>

                  {/* Secondary Filter Row: Search, Syllabus, Certification & Reset */}
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search student ID, name, phone, course, batch, faculty..."
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 placeholder-slate-400 outline-none focus:border-teal-500"
                      />
                    </div>

                    <select
                      value={studentSyllabusFilter}
                      onChange={(e) => setStudentSyllabusFilter(e.target.value)}
                      className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                    >
                      <option value="all">Syllabus: All</option>
                      <option value="completed">100% Completed</option>
                      <option value="pending">In Progress</option>
                    </select>

                    <select
                      value={studentCertifiedFilter}
                      onChange={(e) => setStudentCertifiedFilter(e.target.value)}
                      className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                    >
                      <option value="all">Certified: All</option>
                      <option value="certified">Certified</option>
                      <option value="uncertified">Not Certified</option>
                    </select>

                    <select
                      value={studentHandoverFilter}
                      onChange={(e) => setStudentHandoverFilter(e.target.value)}
                      className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                    >
                      <option value="all">Handover: All</option>
                      <option value="pending">⏳ Handover Pending ({pendingAllocationStudents.length})</option>
                      <option value="allocated">✓ Allocated to Faculty</option>
                    </select>

                    {(selectedBranch !== 'all' || selectedBatch !== 'all' || selectedTrainer !== 'all' || studentCourseFilter !== 'all' || studentAttendanceFilter !== 'all' || studentSyllabusFilter !== 'all' || studentCertifiedFilter !== 'all' || studentPlacementFilter !== 'all' || studentHandoverFilter !== 'all' || studentModeFilter !== 'all' || searchQuery) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBranch('all');
                          setSelectedBatch('all');
                          setSelectedTrainer('all');
                          setStudentCourseFilter('all');
                          setStudentAttendanceFilter('all');
                          setStudentSyllabusFilter('all');
                          setStudentCertifiedFilter('all');
                          setStudentPlacementFilter('all');
                          setStudentHandoverFilter('all');
                          setStudentModeFilter('all');
                          setSearchQuery('');
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
                      >
                        ✕ Reset Filters
                      </button>
                    )}
                  </div>
                </div>

                {/* Online / Classroom tabs */}
                <div className="flex items-center gap-2 flex-wrap">
                  {[
                    { id: 'all', label: 'All Students', count: filteredModeCounts.online + filteredModeCounts.classroom, on: 'bg-slate-800 text-white border-slate-800', off: 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50' },
                    { id: 'online', label: 'Online Students', count: filteredModeCounts.online, on: 'bg-sky-600 text-white border-sky-600', off: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100' },
                    { id: 'classroom', label: 'Classroom Students', count: filteredModeCounts.classroom, on: 'bg-emerald-600 text-white border-emerald-600', off: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100' }
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setStudentModeFilter(t.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${studentModeFilter === t.id ? t.on : t.off}`}
                    >
                      {t.label} <span className="ml-1 opacity-80">({t.count})</span>
                    </button>
                  ))}
                </div>

                <StudentLoginSelectBar visibleIds={filteredStudents.map((s) => s.studentId || s._id)} selected={loginSelectedIds} onChange={setLoginSelectedIds} />

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3 w-8"><span className="sr-only">Select</span></th>
                        <th className="py-3 px-3">Student ID</th>
                        <th className="py-3 px-3">Student Name</th>
                        <th className="py-3 px-3">Mode</th>
                        <th className="py-3 px-3">Contact</th>
                        <th className="py-3 px-3">Student Login</th>
                        <th className="py-3 px-3">Branch</th>
                        <th className="py-3 px-3">Course</th>
                        <th className="py-3 px-3">Batch</th>
                        <th className="py-3 px-3">Assigned Faculty</th>
                        <th className="py-3 px-3">Attendance</th>
                        <th className="py-3 px-3">Syllabus</th>
                        <th className="py-3 px-3">Course Deadline</th>
                        <th className="py-3 px-3">Certified</th>
                        <th className="py-3 px-3">Placement</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {filteredStudents.map((st) => {
                        const att = Math.round(Number(st.attendancePercentage ?? st.attendance ?? 85));
                        const isRisk = att < 75;
                        return (
                          <tr key={st.studentId || st._id} className="hover:bg-slate-50">
                            <td className="py-3 px-3">
                              <input
                                type="checkbox"
                                aria-label={`Select ${st.name}`}
                                checked={loginSelectedIds.includes(st.studentId || st._id)}
                                onChange={(e) => {
                                  const id = st.studentId || st._id;
                                  const on = e.target.checked;
                                  setLoginSelectedIds((prev) => (on ? [...prev, id] : prev.filter((x) => x !== id)));
                                }}
                                className="w-4 h-4 accent-teal-600 cursor-pointer"
                              />
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-[#00897b]">{st.studentId || 'ID-N/A'}</td>
                            <td className="py-3 px-3">
                              <div className="font-extrabold text-slate-900">{st.name}</div>
                              {(st.trainerNote || st.handoverNote) && (
                                <div className="text-[10px] text-amber-800 font-medium bg-amber-50 border border-amber-200/60 rounded px-1.5 py-0.5 mt-0.5 inline-block">
                                  HR Note: {st.trainerNote || st.handoverNote}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              {isClassroomStudent(st) ? (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-200">Classroom</span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-sky-100 text-sky-800 border border-sky-200">Online</span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px] text-slate-500">{st.phone || 'N/A'}</td>
                            <td className="py-3 px-3"><StudentLoginDetails student={st} inTable /></td>
                            <td className="py-3 px-3">{st.branch || st.location || st.leadBranch || '—'}</td>
                            <td className="py-3 px-3 font-semibold text-teal-700">{st.course || '—'}</td>
                            <td className="py-3 px-3">{st.batch || st.batchName || 'General'}</td>
                            <td className="py-3 px-3">
                              {st.trainer || st.faculty ? (
                                <span className="font-medium text-slate-900">{st.trainer || st.faculty}</span>
                              ) : isStudentHandedOver(st) ? (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold text-[10px] bg-amber-100 text-amber-800 border border-amber-200">
                                    ⏳ Handover Pending
                                  </span>
                                  {isHeadRole && (
                                    <button
                                      type="button"
                                      onClick={() => openAllocation([st])}
                                      className="px-2 py-0.5 rounded-md bg-[#00897b] hover:bg-[#00796b] text-white text-[10px] font-bold shadow-2xs cursor-pointer"
                                    >
                                      Allocate
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400 italic">Faculty</span>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                                  isRisk ? 'bg-rose-100 text-rose-700 border border-rose-200' : 'bg-emerald-100 text-emerald-700'
                                }`}
                              >
                                {att}% {isRisk ? '(Risk)' : ''}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              {isStudentSyllabusCompleted(st) ? (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  ✓ Completed
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-slate-100 text-slate-700">
                                  {Math.round(Number(st.syllabusPercentage ?? st.syllabusProgressPct ?? 0))}%
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {st.trainingDeadline ? (
                                <div className="flex flex-col items-start gap-0.5">
                                  <DeadlineBadge student={st} />
                                  <span className="text-[10px] text-slate-500">{st.courseDays}d course · due {fmtDeadline(st.trainingDeadline)}</span>
                                </div>
                              ) : st.courseDays ? (
                                <span className="text-[10px] text-slate-400">{st.courseDays}d course · not allocated</span>
                              ) : <span className="text-[10px] text-slate-300">—</span>}
                            </td>
                            <td className="py-3 px-3">
                              {isStudentCertified(st) ? (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-purple-100 text-purple-800 border border-purple-200">
                                  ★ Certified
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-slate-100 text-slate-500">
                                  Non-certified
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              {isStudentPlaced(st) ? (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-teal-100 text-teal-800 border border-teal-200">
                                  Placed
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-blue-50 text-blue-700 border border-blue-200">
                                  {st.placementStatus || 'In course'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredStudents.length === 0 && (
                        <tr>
                          <td colSpan={15} className="py-8 text-center text-xs text-slate-400">
                            No students match the selected filter criteria.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= SECTION 2: BATCH-WISE DETAILS ================= */}
          {activeTab === 'batches' && (
            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      {roleType === 'head' || batchScopeAll ? 'All Academy Batches' : `${currentLeader.name}'s Batches`} ({filteredBatchList.length})
                    </h3>
                    {roleType !== 'head' && (
                      <div className="inline-flex mt-1.5 bg-slate-100 rounded-lg p-0.5 text-[11px] font-bold">
                        <button type="button" onClick={() => setBatchScopeAll(false)} className={`px-2.5 py-1 rounded-md ${!batchScopeAll ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>My team ({scopedBatches.length})</button>
                        <button type="button" onClick={() => setBatchScopeAll(true)} className={`px-2.5 py-1 rounded-md ${batchScopeAll ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>All batches ({batches.length})</button>
                      </div>
                    )}
                    <p className="text-xs text-slate-400">
                      Batch-wise student grouping (10–15 students per batch) linked to a common course, trainer, and scheduled time with individual attendance &amp; progress tracking.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAutoGroupModal(true)}
                      className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition-all cursor-pointer"
                    >
                      Auto-Group Pending (10–15)
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreateBatchModal(true)}
                      className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                    >
                      + Create Batch (10–15)
                    </button>
                  </div>
                </div>

                {/* Filter Bar for Batches */}
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                    <span className="font-bold text-slate-600 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <Filter className="w-3.5 h-3.5 text-teal-600" /> Filter Batches:
                    </span>
                    <span className="font-bold text-slate-400 text-[11px]">
                      Showing {filteredBatchList.length} of {batchWiseReport.length} batches
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Branch</label>
                      <select
                        value={batchBranchFilter}
                        onChange={(e) => setBatchBranchFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Branches ({batchWiseReport.length})</option>
                        {batchUniqueBranches.map(b => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Course</label>
                      <select
                        value={batchCourseFilter}
                        onChange={(e) => setBatchCourseFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Courses</option>
                        {batchUniqueCourses.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Faculty</label>
                      <select
                        value={batchFacultyFilter}
                        onChange={(e) => setBatchFacultyFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Faculty</option>
                        {batchUniqueFaculty.map(f => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Search</label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={batchSearch}
                          onChange={(e) => setBatchSearch(e.target.value)}
                          placeholder="Search batch, course, faculty..."
                          className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 placeholder-slate-400 outline-none focus:border-teal-500"
                        />
                      </div>
                    </div>
                  </div>

                  {(batchBranchFilter !== 'all' || batchCourseFilter !== 'all' || batchFacultyFilter !== 'all' || batchSearch) && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setBatchBranchFilter('all');
                          setBatchCourseFilter('all');
                          setBatchFacultyFilter('all');
                          setBatchSearch('');
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
                      >
                        ✕ Reset Filters
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredBatchList.map((b) => {
                    const capMin = b.minStudents || 10;
                    const capMax = b.maxStudents || 15;
                    const isOptimal = b.enrolledCount >= capMin && b.enrolledCount <= capMax;
                    const isOver = b.enrolledCount > capMax;
                    return (
                    <div key={b._id || b.batchId || b.name} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-sm font-black text-slate-900 block">{b.batchName}</span>
                          {b.batchCode && (
                            <span className="text-[10px] font-mono text-slate-400">{b.batchCode}</span>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="px-2.5 py-0.5 rounded-md text-[10.5px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
                            {b.course || '—'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isOver
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : isOptimal
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {b.enrolledCount}/{capMax} {isOver ? 'Over Cap' : isOptimal ? 'Optimal 10–15' : 'Forming'}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 space-y-1">
                        <div><strong>Assigned Faculty:</strong> {b.trainer || b.faculty || b.trainerName || 'Unassigned'}</div>
                        <div><strong>Branch:</strong> {b.branch || '—'}</div>
                        <div><strong>Schedule / Timing:</strong> {b.scheduledTime || b.timing || b.batchTiming || 'Flexible / As Scheduled'}</div>
                      </div>

                      <div className="pt-2 border-t border-slate-200 grid grid-cols-4 gap-1.5 text-center">
                        <div className="bg-white p-2 rounded-xl border border-slate-100">
                          <div className="text-[9.5px] text-slate-400 font-bold uppercase">Enrolled</div>
                          <div className="text-sm font-black text-slate-900">{b.enrolledCount}</div>
                        </div>
                        <div className="bg-white p-2 rounded-xl border border-slate-100">
                          <div className="text-[9.5px] text-slate-400 font-bold uppercase">Avg Att.</div>
                          <div className="text-sm font-black text-emerald-600">{b.avgAttendance}%</div>
                        </div>
                        <div className="bg-white p-2 rounded-xl border border-slate-100">
                          <div className="text-[9.5px] text-slate-400 font-bold uppercase">Avg Prog.</div>
                          <div className="text-sm font-black text-indigo-600">{b.avgProgress ?? 0}%</div>
                        </div>
                        <div className="bg-white p-2 rounded-xl border border-slate-100">
                          <div className="text-[9.5px] text-slate-400 font-bold uppercase">Weak</div>
                          <div className="text-sm font-black text-rose-600">{b.weakCount}</div>
                        </div>
                      </div>

                      <div className="pt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setInspectBatchTarget(b._id || b.id || b.batchName)}
                          className="flex-1 py-2 px-3 rounded-xl bg-white border border-slate-200 hover:border-teal-300 hover:bg-teal-50/40 text-slate-800 text-xs font-bold transition-all cursor-pointer"
                        >
                          Roster &amp; Progress
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('session_room')}
                          className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-[#00897b] to-[#00796b] text-white text-xs font-bold hover:shadow-md hover:brightness-105 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Live Session</span>
                        </button>
                      </div>
                    </div>
                    );
                  })}
                  {batchWiseReport.length === 0 && (
                    <div className="col-span-full py-8 text-center text-xs text-slate-400">
                      No active batches found.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================= SECTION 4: SYLLABUS COMPLETION REPORT ================= */}
          {activeTab === 'course_syllabus' && (
            <CourseSyllabusBoard
              roleType={roleType}
              readOnly={!canManageSyllabus}
              courseOptions={Array.from(new Set(scopedBatches.map((b) => b.course).filter(Boolean)))}
            />
          )}
          {activeTab === 'syllabus' && (
            <div className="space-y-6">
              {/* Sub-tab Switcher: Batch Progress vs Module Handover */}
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <button
                  type="button"
                  onClick={() => setSyllabusSubTab('progress')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    syllabusSubTab === 'progress'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Batch Completion Breakdown
                </button>
                <button
                  type="button"
                  onClick={() => setSyllabusSubTab('handover')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    syllabusSubTab === 'handover'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Module Handover & Trainer Records
                </button>
              </div>

              {syllabusSubTab === 'handover' ? (
                <ModuleHandoverBoard batches={scopedBatches} trainers={trainers} branches={branches} />
              ) : (
                <>
                  {/* Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Syllabus Completed</div>
                  <div className="text-3xl font-black text-emerald-600 mt-1">{syllabusReport.completedCount}</div>
                  <div className="text-xs text-emerald-700 font-medium mt-1">100% Modules Finished</div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Pending Portions</div>
                  <div className="text-3xl font-black text-amber-600 mt-1">{syllabusReport.pendingCount}</div>
                  <div className="text-xs text-amber-700 font-medium mt-1">Modules Underway</div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Overall Completion Rate</div>
                  <div className="text-3xl font-black text-[#00897b] mt-1">{syllabusReport.completionRate}%</div>
                  <div className="text-xs text-teal-700 font-medium mt-1">Across Your Students</div>
                </div>
              </div>

              {/* Batch-Wise Syllabus Progress Table */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
                  <h3 className="text-base font-extrabold text-slate-900">
                    Batch-Wise Syllabus Progress Breakdown ({filteredSyllabusBatches.length} of {batchWiseReport.length})
                  </h3>
                </div>

                {/* Column Filters for Syllabus Progress */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Branch</label>
                      <select
                        value={syllabusBranchFilter}
                        onChange={(e) => setSyllabusBranchFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Branches</option>
                        {syllabusUniqueBranches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Course</label>
                      <select
                        value={syllabusCourseFilter}
                        onChange={(e) => setSyllabusCourseFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Courses</option>
                        {syllabusUniqueCourses.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Faculty</label>
                      <select
                        value={syllabusFacultyFilter}
                        onChange={(e) => setSyllabusFacultyFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Faculty</option>
                        {syllabusUniqueFaculty.map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Completion</label>
                      <select
                        value={syllabusProgressFilter}
                        onChange={(e) => setSyllabusProgressFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Progress</option>
                        <option value="completed">100% Completed</option>
                        <option value="in_progress">In Progress (1-99%)</option>
                        <option value="zero">Not Started (0%)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Search</label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={syllabusSearch}
                          onChange={(e) => setSyllabusSearch(e.target.value)}
                          placeholder="Batch, course, branch..."
                          className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 placeholder-slate-400 outline-none focus:border-teal-500"
                        />
                      </div>
                    </div>
                  </div>

                  {(syllabusBranchFilter !== 'all' || syllabusCourseFilter !== 'all' || syllabusFacultyFilter !== 'all' || syllabusProgressFilter !== 'all' || syllabusSearch) && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSyllabusBranchFilter('all');
                          setSyllabusCourseFilter('all');
                          setSyllabusFacultyFilter('all');
                          setSyllabusProgressFilter('all');
                          setSyllabusSearch('');
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
                      >
                        ✕ Reset Filters
                      </button>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Batch</th>
                        <th className="py-3 px-3">Course</th>
                        <th className="py-3 px-3">Branch</th>
                        <th className="py-3 px-3">Faculty</th>
                        <th className="py-3 px-3">Total Students</th>
                        <th className="py-3 px-3">Completed Students</th>
                        <th className="py-3 px-3">Pending Students</th>
                        <th className="py-3 px-3">Progress</th>
                        <th className="py-3 px-3">Course Pace</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {filteredSyllabusBatches.map((b) => {
                        const pct = b.enrolledCount > 0 ? Math.round((b.completedSyllabusCount / b.enrolledCount) * 100) : 0;
                        return (
                          <tr key={b.batchId || b.name} className="hover:bg-slate-50">
                            <td className="py-3 px-3 font-extrabold text-slate-900">{b.batchName}</td>
                            <td className="py-3 px-3 font-semibold text-teal-700">{b.course || '—'}</td>
                            <td className="py-3 px-3">{b.branch || '—'}</td>
                            <td className="py-3 px-3 font-medium text-slate-900">{b.trainer || b.faculty || 'Faculty'}</td>
                            <td className="py-3 px-3 font-bold">{b.enrolledCount}</td>
                            <td className="py-3 px-3 font-bold text-emerald-600">{b.completedSyllabusCount}</td>
                            <td className="py-3 px-3 font-bold text-amber-600">{b.pendingSyllabusCount}</td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <div className="w-24 bg-slate-200 rounded-full h-2">
                                  <div className="bg-[#00897b] h-2 rounded-full" style={{ width: `${pct}%` }} />
                                </div>
                                <span className="font-bold text-[11px] text-slate-700">{pct}%</span>
                              </div>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {(() => {
                                const pc = batchPace(b);
                                const tone = { on_pace: 'bg-emerald-50 text-emerald-700 border-emerald-200', behind: 'bg-orange-50 text-orange-700 border-orange-200', overdue: 'bg-rose-50 text-rose-700 border-rose-200', done: 'bg-sky-50 text-sky-700 border-sky-200', unknown: 'bg-slate-50 text-slate-500 border-slate-200' }[pc.status];
                                const label = { on_pace: 'On pace', behind: 'Behind', overdue: 'Past end date', done: 'Syllabus done', unknown: pc.days ? 'No start date' : 'No course length' }[pc.status];
                                return (
                                  <div className="flex flex-col items-start gap-0.5">
                                    <span className={`px-2 py-0.5 rounded-md border font-bold text-[10px] ${tone}`}>{label}</span>
                                    {pc.expected !== null && <span className="text-[10px] text-slate-500">should be {pc.expected}% · is {pc.actual ?? 0}%</span>}
                                    {pc.end && <span className="text-[10px] text-slate-400">{pc.days ? `${pc.days}d course · ` : ''}ends {fmtDeadline(pc.end)}</span>}
                                  </div>
                                );
                              })()}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredSyllabusBatches.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                            No batches match the selected syllabus filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================= SECTION 5: TRAINER AND BATCH MAPPING ================= */}
          {activeTab === 'mapping' && (
            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Trainer and Batch Mapping Matrix ({filteredBatchMapping.length} of {trainerBatchMapping.length})
                    </h3>
                    <p className="text-xs text-slate-400">
                      Shows which trainer is assigned to which batch, reporting Team Lead, and managing Trainer Manager.
                      {isHeadRole
                        ? ' As Department Head of Training, change the Reporting Team Lead dropdown to reassign a trainer — their Manager updates automatically.'
                        : canMapTrainers ? ' As Trainer Manager, change the Reporting Team Lead dropdown to move a trainer between your Team Leads.' : ''}
                    </p>
                  </div>
                </div>

                {/* Column Filters for Trainer & Batch Mapping */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Branch / Zone</label>
                      <select
                        value={mappingBranchFilter}
                        onChange={(e) => setMappingBranchFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Branches</option>
                        {mappingUniqueBranches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Course</label>
                      <select
                        value={mappingCourseFilter}
                        onChange={(e) => setMappingCourseFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Courses</option>
                        {mappingUniqueCourses.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Batch</label>
                      <select
                        value={mappingBatchFilter}
                        onChange={(e) => setMappingBatchFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Batches</option>
                        {mappingUniqueBatches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Team Lead (TL)</label>
                      <select
                        value={mappingTLFilter}
                        onChange={(e) => setMappingTLFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Team Leads</option>
                        {trainerTLsList.map((tl) => (
                          <option key={tl.id} value={tl.name}>{tl.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Trainer Manager</label>
                      <select
                        value={mappingManagerFilter}
                        onChange={(e) => setMappingManagerFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Managers</option>
                        {trainerManagersList.map((m) => (
                          <option key={m.id} value={m.name}>{m.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Search</label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={mappingSearch}
                          onChange={(e) => setMappingSearch(e.target.value)}
                          placeholder="Trainer, branch..."
                          className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 placeholder-slate-400 outline-none focus:border-teal-500"
                        />
                      </div>
                    </div>
                  </div>

                  {(mappingBranchFilter !== 'all' || mappingCourseFilter !== 'all' || mappingBatchFilter !== 'all' || mappingTLFilter !== 'all' || mappingManagerFilter !== 'all' || mappingSearch) && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMappingBranchFilter('all');
                          setMappingCourseFilter('all');
                          setMappingBatchFilter('all');
                          setMappingTLFilter('all');
                          setMappingManagerFilter('all');
                          setMappingSearch('');
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
                      >
                        ✕ Reset Filters
                      </button>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Trainer Name</th>
                        <th className="py-3 px-3">Zone / Branch</th>
                        <th className="py-3 px-3">Assigned Course</th>
                        <th className="py-3 px-3">Assigned Batch(es)</th>
                        <th className="py-3 px-3">Students Handled</th>
                        <th className="py-3 px-3">Reporting TL</th>
                        <th className="py-3 px-3">Managing Manager</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {filteredBatchMapping.map((tr) => (
                        <tr key={tr.trainerId || tr.id} className="hover:bg-slate-50">
                          <td className="py-3 px-3 font-extrabold text-slate-900">{tr.trainerName}</td>
                          <td className="py-3 px-3">{tr.zone ? `${tr.zone} · ` : ''}{tr.branch || '—'}</td>
                          <td className="py-3 px-3 font-semibold text-teal-700">{tr.course}</td>
                          <td className="py-3 px-3">
                            {tr.batches.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {tr.batches.map((b) => (
                                  <span key={b.batchId || b.name} className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold text-[10px] border border-blue-200">
                                    {b.name || b.batchId}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">No batches assigned</span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-black text-slate-900">{tr.studentsCount} Students</td>
                          <td className="py-3 px-3">
                            {canMapTrainers ? (
                              <select
                                value={tr.teamLeadId || ''}
                                disabled={savingAssignment === `trainer_${tr.trainerId || tr.id}`}
                                onChange={(e) => handleAssignTrainerTl(tr, e.target.value)}
                                className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-1 outline-none cursor-pointer disabled:opacity-50"
                              >
                                <option value="">— Unassigned —</option>
                                {/* keep the current TL selectable even if they report to another manager */}
                                {tr.teamLeadId && !mappingTlOptions.some((tl) => String(tl.id) === String(tr.teamLeadId)) && (
                                  <option value={tr.teamLeadId}>{tr.teamLeadName || tr.teamLeadId}</option>
                                )}
                                {mappingTlOptions.map((tl) => (
                                  <option key={tl.id} value={tl.id}>{tl.name}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                {tr.teamLeadName || '—'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            {(() => {
                              const tlRec = findTrainerTl(tr);
                              const mgrId = tr.managerId || tlRec?.managerId || '';
                              const mgrName = tr.managerName || tlRec?.managerName || '';
                              if (!isHeadRole) {
                                return (
                                  <span className="inline-flex items-center gap-1 font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                                    {mgrName || '—'}
                                  </span>
                                );
                              }
                              return (
                                <select
                                  value={trainerManagersList.some((m) => String(m.id) === String(mgrId)) ? mgrId : ''}
                                  disabled={savingAssignment === `trainer_${tr.trainerId || tr.id}` || (tlRec && savingAssignment === `tl_${tlRec.id}`)}
                                  onChange={(e) => handleAssignTrainerManager(tr, e.target.value)}
                                  title={tlRec ? `Sets the manager for TL ${tlRec.name} and their whole squad` : 'Sets this trainer\'s manager'}
                                  className="text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded px-1.5 py-1 outline-none cursor-pointer disabled:opacity-50"
                                >
                                  <option value="">— Unassigned —</option>
                                  {trainerManagersList.map((m) => (
                                    <option key={m.id} value={m.id}>{m.name}</option>
                                  ))}
                                </select>
                              );
                            })()}
                          </td>
                        </tr>
                      ))}
                      {filteredBatchMapping.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                            No trainers or batch mappings match the selected filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= SECTION: SHIFT & AVAILABILITY (HEAD, MANAGER, TL) ================= */}
          {/* Head of Trainer scheduling (Wise-style) */}
          {isHeadRole && activeTab === 'sched_calendar' && <SchedulingCalendar />}
          <div className={activeTab === 'meetings' ? '' : 'hidden'}>
            <MeetingsPanel roster={trainers} myKey={currentLeaderTrainerId} />
          </div>
          {activeTab === 'mock_interviews' && <MockInterviewDesk leader myStudents={scopedStudents} roster={trainers} myKey={currentLeaderTrainerId} />}
          {isHeadRole && activeTab === 'sched_availability' && <AvailabilityFinder />}
          {/* Consultations (booking links) removed from the menu */}

          {activeTab === 'shift_availability' && (
            <div className="space-y-6">
              {/* My Shift & Availability Hero Card */}
              <div className="bg-[#0f212d] text-white rounded-3xl p-6 sm:p-7 border border-[#1b3446] shadow-sm space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                        {currentUserName || 'Staff Member'}
                      </h2>
                      <span className={`text-xs font-bold px-3 py-1 rounded-full border ${
                        isHeadRole
                          ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                          : isManagerRole
                            ? 'bg-teal-500/20 text-teal-300 border-teal-500/40'
                            : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      }`}>
                        {roleType === 'head' ? 'Department Head of Training' : roleType === 'manager' ? 'Trainer Manager' : 'Training Team Lead'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 font-medium font-mono">
                      {[
                        currentUser?.email,
                        currentUser?.branch || currentUser?.zone || 'All Branches (HQ)',
                        `Shift: ${myRosterRecord?.shift || '10:00 AM – 7:00 PM (General Shift)'}`
                      ].filter(Boolean).join(' · ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`px-3 py-1.5 rounded-xl font-bold border ${
                      myRosterRecord?.status === 'On Leave'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    }`}>
                      {myRosterRecord?.status === 'On Leave' ? '🏖️ On Leave' : '💼 Available · On Duty'}
                    </span>
                    {isHeadRole ? (
                      <span className="px-3 py-1.5 rounded-xl font-bold border bg-amber-500/20 text-amber-300 border-amber-500/40 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>Head Command · All Rosters Updated by Head Only</span>
                      </span>
                    ) : (
                      <span className="px-3 py-1.5 rounded-xl font-bold border bg-slate-800 text-slate-300 border-slate-600 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Read-Only · All Rosters Updated by Department Head of Training Only</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* 7-Day Personal Schedule Calendar */}
                <div className="bg-[#152a36] rounded-2xl p-4 sm:p-5 border border-[#213f52] space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                        <span>📅</span>
                        <span>My Assigned Shift Roster &middot; Week of {getWeekRangeString()}</span>
                      </h4>
                      <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {isHeadRole
                          ? 'Your personal executive shift. As Department Head of Training, you can allocate and update all rosters below.'
                          : 'Weekly schedule set by Department Head of Training. All training rosters are updated exclusively by Department Head of Training.'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5 sm:gap-2 pt-1">
                    {myWeeklySchedule.map((shift, idx) => {
                      const isOff = shift.type === 'off' || shift.timing === 'Week Off' || shift.timing === 'On Leave' || shift.isOff;
                      return (
                        <div
                          key={idx}
                          className={`rounded-xl p-2 sm:p-2.5 text-center border transition-all flex flex-col justify-between min-h-[64px] sm:min-h-[72px] ${
                            shift.isToday
                              ? 'border-2 border-teal-400 bg-teal-950/80 text-teal-200 shadow-md shadow-teal-900/30 ring-1 ring-teal-400/50'
                              : isOff
                                ? 'bg-rose-950/40 text-rose-300 border-rose-900/50 font-bold'
                                : 'bg-[#0e1d26] border-slate-700/60 text-slate-300'
                          }`}
                        >
                          <div className="text-[10px] sm:text-[11px] font-extrabold tracking-wider font-mono">
                            {shift.day || shift.dayName}
                            {shift.isToday && (
                              <span className="block text-[8px] uppercase tracking-widest text-teal-300 font-black">
                                Today
                              </span>
                            )}
                          </div>
                          <div className={`text-xs sm:text-sm font-black mt-1 ${
                            shift.isToday
                              ? 'text-teal-200'
                              : isOff
                                ? 'text-rose-400'
                                : 'text-white'
                          }`}>
                            {shift.timing || (isOff ? 'Week Off' : '10–7')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Training Roster Board */}
              <TeamRosterBoard
                departmentCode="ACAD"
                managerLabel="Department Head of Training"
                readOnly={!isHeadRole}
                readOnlyNotice="All training shift rosters and availability are updated exclusively by the Department Head of Training."
                editorRole={roleType}
                currentUser={currentUser}
                showRoleFilter={true}
                onRosterChange={loadDashboardData}
              />
            </div>
          )}

          {/* ================= SECTION: TRAINER LEAVE REQUESTS (HEAD, MANAGER, TL) ================= */}
          {coverLeave && (
            <LeaveCoverModal trainerId={coverLeave.trainerId} trainerName={coverLeave.trainerName} from={coverLeave.from} to={coverLeave.to || coverLeave.from}
              leaveId={coverLeave._id || ''} onClose={() => setCoverLeave(null)} onSaved={() => flashToast('Class transferred.')} />
          )}
          {activeTab === 'leave_requests' && (
            <div className="space-y-6">
              {/* Manager / TL: apply for own leave (goes to the Department Head only) */}
              {!isHeadRole && (
                <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
                  <div>
                    <h2 className="text-lg font-black text-slate-900">My Leave</h2>
                    <p className="text-xs text-slate-500">Your leave as {roleType === 'manager' ? 'Trainer Manager' : 'Training Team Lead'} is approved by the Department Head of Training.</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                    <select value={leaderLeaveForm.leaveType} onChange={(e) => setLeaderLeaveForm((f) => ({ ...f, leaveType: e.target.value }))} className="px-3 py-2 rounded-xl border border-slate-200">
                      {['Casual Leave', 'Sick Leave', 'Earned Leave', 'Half Day', 'Comp Off', 'Long Break', 'Other'].map((t) => <option key={t}>{t}</option>)}
                    </select>
                    <input type="date" value={leaderLeaveForm.from} onChange={(e) => setLeaderLeaveForm((f) => ({ ...f, from: e.target.value }))} className="px-3 py-2 rounded-xl border border-slate-200" aria-label="From" />
                    <input type="date" value={leaderLeaveForm.to} min={leaderLeaveForm.from || undefined} onChange={(e) => setLeaderLeaveForm((f) => ({ ...f, to: e.target.value }))} className="px-3 py-2 rounded-xl border border-slate-200" aria-label="To" />
                    <input value={leaderLeaveForm.reason} onChange={(e) => setLeaderLeaveForm((f) => ({ ...f, reason: e.target.value }))} placeholder="Reason" className="px-3 py-2 rounded-xl border border-slate-200" />
                  </div>
                  <button type="button" disabled={leaderLeaveBusy} onClick={submitLeaderLeave} className="px-4 py-2 rounded-xl bg-[#0f212d] text-white text-xs font-bold disabled:opacity-50">{leaderLeaveBusy ? 'Sending…' : 'Apply for leave'}</button>
                  {leaderLeaves.length > 0 && (
                    <div className="divide-y divide-slate-100 text-xs">
                      {leaderLeaves.map((a) => (
                        <div key={a._id} className="py-2 flex flex-wrap items-center gap-2">
                          <b>{a.leaveFrom}{a.leaveTo && a.leaveTo !== a.leaveFrom ? ` → ${a.leaveTo}` : ''}</b>
                          <span className="text-slate-500">{a.description}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  a.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : a.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                                }`}>{a.status}</span>
                          {a.decidedBy && <span className="text-[10px] text-slate-500">by {a.decidedBy}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Head: Manager & TL leave requests */}
              {isHeadRole && (
                <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
                  <div>
                    <h2 className="text-lg font-black text-slate-900">Manager &amp; Team Lead Leave Requests</h2>
                    <p className="text-xs text-slate-500">Only the Department Head of Training can approve these.</p>
                  </div>
                  {(() => {
                    const rows = leaveFilter === 'all' ? leaderLeaves : leaderLeaves.filter((a) => a.status === leaveFilter);
                    if (!rows.length) return <div className="text-center text-xs text-slate-500 py-6">{leaveFilter === 'pending' ? 'No Manager / TL leave waiting for a decision.' : 'No Manager / TL leave here.'}</div>;
                    return (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-slate-500 border-b border-slate-100">
                              <th className="py-2 pr-3 font-bold">Name</th>
                              <th className="py-2 pr-3 font-bold">Role</th>
                              <th className="py-2 pr-3 font-bold">Dates</th>
                              <th className="py-2 pr-3 font-bold">Details</th>
                              <th className="py-2 pr-3 font-bold">Status</th>
                              <th className="py-2 font-bold text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {rows.map((a) => {
                              const busy = leaveDecidingId === a._id;
                              return (
                                <tr key={a._id} className="align-top">
                                  <td className="py-2.5 pr-3 font-bold text-slate-900">{a.requestedBy}{a.branchName ? <div className="text-[10px] font-normal text-slate-500">{a.branchName}</div> : null}</td>
                                  <td className="py-2.5 pr-3">{a.requesterRole === 'tl' ? 'Team Lead' : 'Manager'}</td>
                                  <td className="py-2.5 pr-3 font-semibold whitespace-nowrap">{a.leaveFrom}{a.leaveTo && a.leaveTo !== a.leaveFrom ? ` → ${a.leaveTo}` : ''}</td>
                                  <td className="py-2.5 pr-3 text-slate-600 max-w-[260px]">{a.description}</td>
                                  <td className="py-2.5 pr-3">
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  a.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : a.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                                }`}>{a.status}</span>
                                    {a.decidedBy && <div className="text-[10px] text-slate-500 mt-1">by {a.decidedBy}</div>}
                                  </td>
                                  <td className="py-2.5 text-right whitespace-nowrap">
                                    {a.status === 'pending' ? (
                                      <div className="inline-flex gap-1.5">
                                        <button type="button" disabled={busy} onClick={() => handleLeaderLeaveDecision(a, 'approved')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50">Approve</button>
                                        <button type="button" disabled={busy} onClick={() => handleLeaderLeaveDecision(a, 'rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold disabled:opacity-50">Reject</button>
                                      </div>
                                    ) : (
                                      <button type="button" disabled={busy} onClick={() => handleLeaderLeaveDecision(a, 'pending')} className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 font-bold disabled:opacity-50">Undo</button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>
              )}

              <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black text-slate-900">Trainer Leave Requests</h2>
                    <p className="text-xs text-slate-500">
                      Leave applied by trainers {roleType === 'head' ? 'across the academy' : roleType === 'manager' ? 'reporting to you' : 'in your pod'}. Approve or reject; the trainer is notified.
                    </p>
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {['pending', 'approved', 'rejected', 'all'].map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setLeaveFilter(f)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize border ${leaveFilter === f ? 'bg-[#0f212d] text-white border-[#0f212d]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                      >
                        {f}{f === 'pending' && pendingLeaveCount ? ` (${pendingLeaveCount})` : ''}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleLeaveRequests.length === 0 ? (
                  <div className="text-center text-xs text-slate-500 py-10">
                    {leaveFilter === 'pending' ? 'No leave requests waiting for a decision.' : 'No leave requests here.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-slate-500 border-b border-slate-100">
                          <th className="py-2 pr-3 font-bold">Trainer</th>
                          <th className="py-2 pr-3 font-bold">Dates</th>
                          <th className="py-2 pr-3 font-bold">Reason</th>
                          <th className="py-2 pr-3 font-bold">TL / Manager</th>
                          <th className="py-2 pr-3 font-bold">Applied</th>
                          <th className="py-2 pr-3 font-bold">Status</th>
                          <th className="py-2 font-bold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleLeaveRequests.map((l) => {
                          const busy = leaveDecidingId === l._id;
                          return (
                            <tr key={`${l.trainerId}-${l._id || l.from}`} className="align-top">
                              <td className="py-2.5 pr-3">
                                <div className="font-bold text-slate-900">{l.trainerName}</div>
                                {l.branchName && <div className="text-[10px] text-slate-500">{l.branchName}</div>}
                              </td>
                              <td className="py-2.5 pr-3 font-semibold whitespace-nowrap">{l.from}{l.to && l.to !== l.from ? ` → ${l.to}` : ''}</td>
                              <td className="py-2.5 pr-3 text-slate-600 max-w-[220px]">{l.reason || '—'}</td>
                              <td className="py-2.5 pr-3 text-slate-600">{[l.teamLeadName, l.managerName].filter(Boolean).join(' / ') || '—'}</td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{l.createdAt ? new Date(l.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</td>
                              <td className="py-2.5 pr-3">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  l.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : l.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                                }`}>{l.status}</span>
                                {l.decidedBy && <div className="text-[10px] text-slate-500 mt-1">by {l.decidedBy}</div>}
                                {l.decisionNote && <div className="text-[10px] text-slate-500">{l.decisionNote}</div>}
                              </td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                {l._id && l.status === 'pending' ? (
                                  <div className="inline-flex gap-1.5">
                                    <button type="button" disabled={busy} onClick={() => handleLeaveDecision(l, 'approved')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50">Approve</button>
                                    <button type="button" disabled={busy} onClick={() => handleLeaveDecision(l, 'rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold disabled:opacity-50">Reject</button>
                                  </div>
                                ) : l._id ? (
                                  <div className="inline-flex gap-1.5">
                                    {l.status === 'approved' && (
                                      <button type="button" onClick={() => setCoverLeave(l)} className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold">Transfer classes</button>
                                    )}
                                    <button type="button" disabled={busy} onClick={() => handleLeaveDecision(l, 'pending')} className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 font-bold disabled:opacity-50">Undo</button>
                                  </div>
                                ) : null}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= SECTION 6: TRAINER ATTENDANCE DETAILS ================= */}
          {activeTab === 'trainer_attendance' && (
            <div className="space-y-6">
              {/* Same attendance & leave desk as HR: login / logout, week off & leave from the
                  roster, leave types; leave marked here goes onto the trainer's roster */}
              <HrAttendanceLeavesSection
                dept="training"
                scopeKind="all"
                scopeLabel={roleType === 'head' ? 'All Trainers' : roleType === 'manager' ? 'Your Team Leads & Trainers' : 'Your Trainers'}
                canDecideLeaves
              />
              <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Trainer Attendance &amp; Shift Records ({filteredAttendanceReport.length} of {trainerAttendanceReport.length})
                    </h3>
                    <p className="text-xs text-slate-400">Present days, absent days, and monthly attendance summaries for your faculty.</p>
                  </div>
                </div>

                {/* Column Filters for Trainer Attendance */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Branch</label>
                      <select
                        value={attBranchFilter}
                        onChange={(e) => setAttBranchFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Branches</option>
                        {attUniqueBranches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Shift</label>
                      <select
                        value={attShiftFilter}
                        onChange={(e) => setAttShiftFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Shifts</option>
                        {attUniqueShifts.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Attendance %</label>
                      <select
                        value={attPctFilter}
                        onChange={(e) => setAttPctFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Attendance %</option>
                        <option value="high">High (≥ 90%)</option>
                        <option value="moderate">Moderate (75% – 89%)</option>
                        <option value="low">Attention Needed (&lt; 75%)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Status</label>
                      <select
                        value={attStatusFilter}
                        onChange={(e) => setAttStatusFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Statuses</option>
                        <option value="active">Active Faculty</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Search</label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={attSearch}
                          onChange={(e) => setAttSearch(e.target.value)}
                          placeholder="Trainer, branch, shift..."
                          className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 placeholder-slate-400 outline-none focus:border-teal-500"
                        />
                      </div>
                    </div>
                  </div>

                  {(attBranchFilter !== 'all' || attShiftFilter !== 'all' || attPctFilter !== 'all' || attStatusFilter !== 'all' || attSearch) && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAttBranchFilter('all');
                          setAttShiftFilter('all');
                          setAttPctFilter('all');
                          setAttStatusFilter('all');
                          setAttSearch('');
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
                      >
                        ✕ Reset Filters
                      </button>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Trainer Name</th>
                        <th className="py-3 px-3">Branch</th>
                        <th className="py-3 px-3">Shift Timing</th>
                        <th className="py-3 px-3">Present Days</th>
                        <th className="py-3 px-3">Absent Days</th>
                        <th className="py-3 px-3">Attendance %</th>
                        <th className="py-3 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {filteredAttendanceReport.map((tr) => (
                        <tr key={tr.trainerId || tr.id} className="hover:bg-slate-50">
                          <td className="py-3 px-3 font-extrabold text-slate-900">{tr.trainerName}</td>
                          <td className="py-3 px-3">{tr.branch}</td>
                          <td className="py-3 px-3 text-slate-500 font-mono text-[11px]">{tr.shift}</td>
                          <td className="py-3 px-3 font-bold text-emerald-600">{tr.presentDays} Days ({tr.sessionsLogged} sessions)</td>
                          <td className="py-3 px-3 font-bold text-rose-600">{tr.absentDays} Days</td>
                          <td className="py-3 px-3 font-black text-slate-900">{tr.attendancePct}%</td>
                          <td className="py-3 px-3">
                            <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${tr.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                              {tr.isActive ? 'Active Faculty' : 'Inactive'}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {filteredAttendanceReport.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                            No trainer attendance records match the selected filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= SECTION 7: DEMO DETAILS & TAKE DEMOS ================= */}
          {activeTab === 'demos' && (
            <div className="space-y-6">
              <DemoRegionsCard />
              {/* Demo KPI Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[10.5px] font-bold text-slate-400 uppercase">Total Demos</div>
                  <div className="text-2xl font-black text-slate-900 mt-0.5">{scopedDemos.length}</div>
                </div>
                <div 
                  onClick={() => setDemoFilterTab('unassigned')}
                  className={`p-4 rounded-2xl border shadow-2xs transition-all cursor-pointer flex flex-col justify-between ${
                    demoFilterTab === 'unassigned'
                      ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-300'
                      : 'bg-white border-slate-200/90 hover:border-amber-300'
                  } border-l-4 border-l-amber-500`}
                >
                  <div className="flex items-center justify-between">
                    <div className="text-[10.5px] font-bold text-amber-800 uppercase flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      <span>Awaiting Faculty</span>
                    </div>
                    {unassignedDemos.length > 0 && (
                      <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 animate-pulse">ACTION</span>
                    )}
                  </div>
                  <div className="text-2xl font-black text-amber-700 mt-0.5">{unassignedDemos.length}</div>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[10.5px] font-bold text-emerald-600 uppercase flex items-center gap-1">
                    <Video className="w-3 h-3" />
                    <span>My Assigned Demos</span>
                  </div>
                  <div className="text-2xl font-black text-emerald-600 mt-0.5">{myAssignedDemos.length}</div>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[10.5px] font-bold text-slate-400 uppercase">Scheduled / Upcoming</div>
                  <div className="text-2xl font-black text-cyan-600 mt-0.5">{demoReport.scheduled.length}</div>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[10.5px] font-bold text-slate-400 uppercase">Conversion Rate</div>
                  <div className="text-2xl font-black text-[#00897b] mt-0.5">{demoReport.conversionRate}%</div>
                </div>
              </div>

              {/* Alert: Demos Pending Assignment */}
              {unassignedDemos.length > 0 && (
                <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-black text-lg shrink-0">
                      ⚠️
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold text-amber-950 flex items-center gap-2">
                        <span>{unassignedDemos.length} Demo{unassignedDemos.length > 1 ? 's' : ''} Awaiting Trainer Assignment</span>
                        <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900">Action Required</span>
                      </h4>
                      <p className="text-xs text-amber-800 font-medium mt-0.5">
                        New demos booked by HR counselors have been routed to you for faculty assignment. Click below to assign available trainers.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDemoFilterTab('unassigned')}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-xs transition-all cursor-pointer shrink-0"
                  >
                    Assign Trainers Now ({unassignedDemos.length}) →
                  </button>
                </div>
              )}

              {/* Bulk move: one trainer's upcoming demos → another trainer (Head & Manager) */}
              {canMapTrainers && bulkMoveOpen && (() => {
                const pool = ((scopedTrainers && scopedTrainers.length > 0) ? scopedTrainers : trainers).filter((tr) => tr.status !== 'Inactive');
                const opt = (tr) => (
                  <option key={tr.trainerId || tr.id} value={tr.trainerId || tr.id}>
                    {tr.trainerName || tr.name}{tr.branchName || tr.branch ? ` — ${tr.branchName || tr.branch}` : ''}
                  </option>
                );
                return (
                  <div className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">Move demos between trainers</h4>
                      <p className="text-[11px] text-slate-600">For a trainer on leave or unavailable — every demo of theirs that is not yet attended / missed / cancelled moves to the trainer you pick. Leave the date empty to move all upcoming demos.</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="font-bold text-slate-600">From trainer</span>
                        <select value={bulkMoveForm.fromTrainerId} onChange={(e) => setBulkMoveForm((f) => ({ ...f, fromTrainerId: e.target.value }))}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold">
                          <option value="">Select trainer…</option>
                          {pool.map(opt)}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold text-slate-600">To trainer</span>
                        <select value={bulkMoveForm.toTrainerId} onChange={(e) => setBulkMoveForm((f) => ({ ...f, toTrainerId: e.target.value }))}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold">
                          <option value="">Select trainer…</option>
                          {pool.filter((tr) => (tr.trainerId || tr.id) !== bulkMoveForm.fromTrainerId).map(opt)}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold text-slate-600">Date (optional)</span>
                        <input type="date" value={bulkMoveForm.date} onChange={(e) => setBulkMoveForm((f) => ({ ...f, date: e.target.value }))}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold" />
                      </label>
                      <label className="space-y-1">
                        <span className="font-bold text-slate-600">Reason</span>
                        <input value={bulkMoveForm.reason} onChange={(e) => setBulkMoveForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. On leave"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold" />
                      </label>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setBulkMoveOpen(false)} className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600">Cancel</button>
                      <button type="button" onClick={handleBulkMoveDemos} disabled={bulkMoving}
                        className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-60">
                        {bulkMoving ? 'Moving…' : 'Move demos'}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Demos Management Table & Actions */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                      <Video className="w-4 h-4 text-[#00897b]" />
                      <span>Live Candidate Demos &amp; Conduction Desk</span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      Assign faculty to candidate demos, take sessions directly, open the live classroom, and log candidate outcomes.
                    </p>
                    {canMapTrainers && (
                      <button
                        type="button"
                        onClick={() => setBulkMoveOpen((v) => !v)}
                        className="mt-2 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold cursor-pointer"
                      >
                        ⇄ Move a trainer's demos to another trainer
                      </button>
                    )}
                  </div>

                  {/* Filter Sub-Tabs */}
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold flex-wrap">
                    <button
                      type="button"
                      onClick={() => setDemoFilterTab('all')}
                      className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                        demoFilterTab === 'all'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      All Demos ({scopedDemos.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoFilterTab('unassigned')}
                      className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                        demoFilterTab === 'unassigned'
                          ? 'bg-amber-600 text-white shadow-2xs font-black'
                          : 'text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100 font-bold'
                      }`}
                    >
                      <span>⚠️ Awaiting Assignment</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20">
                        {unassignedDemos.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoFilterTab('mine')}
                      className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                        demoFilterTab === 'mine'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-emerald-700 hover:text-emerald-900'
                      }`}
                    >
                      <span>My Demos to Conduct</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20">
                        {myAssignedDemos.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoFilterTab('scheduled')}
                      className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                        demoFilterTab === 'scheduled'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Scheduled ({demoReport.scheduled.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoFilterTab('completed')}
                      className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                        demoFilterTab === 'completed'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Completed ({demoReport.completed.length})
                    </button>
                  </div>
                </div>

                {/* Column Filters for Demos */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Branch</label>
                      <select
                        value={demoBranchFilter}
                        onChange={(e) => setDemoBranchFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Branches</option>
                        {demoUniqueBranches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Course</label>
                      <select
                        value={demoCourseFilter}
                        onChange={(e) => setDemoCourseFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Courses</option>
                        {demoUniqueCourses.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Faculty</label>
                      <select
                        value={demoFacultyFilter}
                        onChange={(e) => setDemoFacultyFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Faculty</option>
                        {demoUniqueFaculty.map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Status</label>
                      <select
                        value={demoStatusFilter}
                        onChange={(e) => setDemoStatusFilter(e.target.value)}
                        className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500"
                      >
                        <option value="all">All Statuses</option>
                        {demoUniqueStatuses.map((s) => (
                          <option key={s} value={s} className="capitalize">{s}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Search Candidate</label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={demoSearch}
                          onChange={(e) => setDemoSearch(e.target.value)}
                          placeholder="Candidate, phone, course..."
                          className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 placeholder-slate-400 outline-none focus:border-teal-500"
                        />
                      </div>
                    </div>
                  </div>

                  {(demoBranchFilter !== 'all' || demoCourseFilter !== 'all' || demoFacultyFilter !== 'all' || demoStatusFilter !== 'all' || demoSearch) && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDemoBranchFilter('all');
                          setDemoCourseFilter('all');
                          setDemoFacultyFilter('all');
                          setDemoStatusFilter('all');
                          setDemoSearch('');
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
                      >
                        ✕ Reset Filters
                      </button>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Candidate</th>
                        <th className="py-3 px-3">Phone</th>
                        <th className="py-3 px-3">Course &amp; Branch</th>
                        <th className="py-3 px-3">Date &amp; Slot</th>
                        <th className="py-3 px-3">Assigned Faculty</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-3 text-right">Conduct / Manage Demo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {filteredDemosList.map((dm) => {
                        const leaderName = currentLeaderTrainerName.toLowerCase();
                        const leaderId = String(currentLeaderTrainerId);
                        const dTr = String(dm.trainer || dm.faculty || dm.trainerMapping || '').toLowerCase();
                        const dTrId = String(dm.trainerId || '');
                        const isAssignedToMe = dTrId === leaderId || (leaderName && (dTr.includes(leaderName) || leaderName.includes(dTr)));
                        // Demo already finished (attended / missed / enrolled …) → no Start / Take / Assign / Reassign
                        const isDemoClosed = ['attended', 'completed', 'enrolled', 'converted', 'missed', 'no-show', 'no_show', 'cancelled', 'canceled'].includes(String(dm.status || '').toLowerCase());

                        return (
                          <tr key={dm._id || dm.id} className={`hover:bg-slate-50 ${isAssignedToMe ? 'bg-emerald-50/30' : ''}`}>
                            <td className="py-3 px-3 font-extrabold text-slate-900">
                              <div className="flex items-center gap-1.5">
                                <span>{dm.candidateName || 'Candidate'}</span>
                                {isAssignedToMe && (
                                  <span className="px-1.5 py-0.2 rounded text-[9.5px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                                    YOU
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px] text-slate-500">{dm.phone || 'N/A'}</td>
                            <td className="py-3 px-3">
                              <span className="font-semibold text-teal-700">{dm.course || '—'}</span>
                              {dm.branch && <span className="text-[10px] text-slate-400 block">{dm.branch}</span>}
                            </td>
                            <td className="py-3 px-3">
                              <span className="font-bold text-slate-900">{dm.preferredDate || 'TBD'}</span>
                              <span className="text-[10px] text-slate-400 block max-w-[190px] whitespace-normal">{demoTimeText(dm)}</span>
                              {dm.language && <span className="text-[10px] text-slate-400 block">{dm.language}</span>}
                            </td>
                            <td className="py-3 px-3">
                              {dm.trainer && dm.trainer !== 'Unassigned' && dm.trainerId ? (
                                <div>
                                  <div className="font-extrabold text-slate-900">{dm.trainer}</div>
                                  <div className="text-[10px] text-slate-400 font-mono">{dm.trainerId}</div>
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <span className="px-2.5 py-1 rounded-lg text-[10.5px] font-black bg-amber-100 text-amber-800 border border-amber-300 inline-flex items-center gap-1 animate-pulse">
                                    <span>⚠️</span>
                                    <span>Awaiting Assignment</span>
                                  </span>
                                  {/* Who was free when the HR booked it */}
                                  {Array.isArray(dm.availableTrainersAtBooking) && dm.availableTrainersAtBooking.length > 0 ? (
                                    <div className="text-[10px] text-emerald-700 font-semibold max-w-[220px] whitespace-normal" title={dm.availableTrainersAtBooking.map((t) => `${t.trainerName}${t.branchName ? ` (${t.branchName})` : ''}`).join(', ')}>
                                      ✓ Free at booking: {dm.availableTrainersAtBooking.slice(0, 3).map((t) => t.trainerName).join(', ')}{dm.availableTrainersAtBooking.length > 3 ? ` +${dm.availableTrainersAtBooking.length - 3}` : ''}
                                      {dm.hrSuggestedTrainerName && <span className="block text-emerald-900">★ HR prefers {dm.hrSuggestedTrainerName}</span>}
                                    </div>
                                  ) : dm.noTrainerAvailable ? (
                                    <div className="text-[10px] text-rose-600 font-bold">No {dm.language || ''} trainer was free at booking</div>
                                  ) : null}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold capitalize ${
                                  ['attended', 'completed', 'enrolled'].includes(String(dm.status || '').toLowerCase())
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : ['confirmed', 'booked'].includes(String(dm.status || '').toLowerCase())
                                    ? 'bg-cyan-100 text-cyan-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {dm.status || 'booked'}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {!isDemoClosed && (!dm.trainer || dm.trainer === 'Unassigned' || !dm.trainerId) ? (
                                  <>
                                    {/* Primary Action for Trainer Head & Manager: Assign Trainer */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReassignDemoTarget(dm);
                                        setReassignForm({ toTrainerId: dm.hrSuggestedTrainerId || '', reason: '', timeSlot: demoTimeForTrainer(dm, dm.hrSuggestedTrainerId, dm.timeSlot) });
                                      }}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                                      title="Assign an available trainer to this demo"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" />
                                      <span>Assign Trainer</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        // Several possible times: pick one in the dialog, with myself as the trainer
                                        if (demoTimeOpen(dm)) {
                                          setReassignDemoTarget(dm);
                                          setReassignForm({ toTrainerId: currentLeaderTrainerId || '', reason: '', timeSlot: demoTimeForTrainer(dm, currentLeaderTrainerId, dm.timeSlot) });
                                        } else handleSelfAssignDemo(dm._id || dm.id);
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 font-bold text-xs border border-teal-200 transition-all cursor-pointer"
                                      title="Take this demo session personally"
                                    >
                                      Take Demo
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    {/* Start Demo button */}
                                    {!isDemoClosed && (
                                    <button
                                      type="button"
                                      onClick={() => handleStartDemoMeeting(dm)}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 shadow-2xs transition-all cursor-pointer"
                                      title="Open the live classroom"
                                    >
                                      <Video className="w-3 h-3" />
                                      <span>Start Demo</span>
                                    </button>
                                    )}

                                    {/* Self-assign button if not already assigned to leader */}
                                    {!isAssignedToMe && !isDemoClosed && (
                                      <button
                                        type="button"
                                        onClick={() => handleSelfAssignDemo(dm._id || dm.id)}
                                        className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 font-bold text-xs border border-teal-200 transition-all cursor-pointer"
                                        title="Take this demo session personally"
                                      >
                                        Take Demo
                                      </button>
                                    )}

                                    {/* Mark outcome button */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDemoOutcomeTarget(dm);
                                        setDemoOutcomeForm({
                                          status: dm.status || 'attended',
                                          notes: dm.trainerNotes || ''
                                        });
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold text-xs border border-purple-200 transition-all cursor-pointer"
                                      title="Record completion status and feedback notes"
                                    >
                                      Outcome
                                    </button>

                                    {/* Reassign button */}
                                    {!isDemoClosed && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReassignDemoTarget(dm);
                                        setReassignForm({ toTrainerId: '', reason: '' });
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs border border-blue-200 transition-all cursor-pointer"
                                      title="Reassign to another faculty"
                                    >
                                      Reassign
                                    </button>
                                    )}

                                    {/* Delete Demo */}
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        if (!window.confirm(`Delete demo booking for "${dm.candidateName}"? This action cannot be undone.`)) return;
                                        try {
                                          await deleteDemo(dm._id || dm.id);
                                          setDemos((prev) => prev.filter((d) => (d._id || d.id) !== (dm._id || dm.id)));
                                        } catch (e) {
                                          console.error('Delete demo failed:', e);
                                          alert(e?.response?.data?.error || 'Failed to delete demo');
                                        }
                                      }}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 transition-all cursor-pointer"
                                      title="Delete demo booking"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredDemosList.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                            {displayedDemos.length === 0 && demoFilterTab === 'mine'
                              ? 'No demos currently assigned to you. Click "Take Demo" on any scheduled demo to assign it to yourself!'
                              : 'No demo sessions match the selected filters.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= SECTION 8: DOUBT BOX DETAILS ================= */}
          {activeTab === 'doubts' && (
            <div className="space-y-6">
              {/* Doubts KPI Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[10.5px] font-bold text-slate-400 uppercase">Total Doubts Raised</div>
                  <div className="text-2xl font-black text-slate-900 mt-0.5">{scopedDoubts.length}</div>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[10.5px] font-bold text-slate-400 uppercase">Pending Doubts</div>
                  <div className="text-2xl font-black text-amber-600 mt-0.5">{doubtsReport.pending.length}</div>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="text-[10.5px] font-bold text-slate-400 uppercase">Resolved Doubts</div>
                  <div className="text-2xl font-black text-emerald-600 mt-0.5">{doubtsReport.resolved.length}</div>
                </div>
              </div>

              {/* Doubts List */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">Student Doubts Raised &amp; Faculty Responsibility</h3>
                    <p className="text-xs text-slate-400">Track questions asked by students and the corresponding trainer responsible for resolution.</p>
                  </div>
                  <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setDoubtStatusFilter('all')}
                      className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                        doubtStatusFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      All ({scopedDoubts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDoubtStatusFilter('pending')}
                      className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                        doubtStatusFilter === 'pending' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Pending ({doubtsReport.pending.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDoubtStatusFilter('resolved')}
                      className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                        doubtStatusFilter === 'resolved' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Resolved ({doubtsReport.resolved.length})
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {scopedDoubts
                    .filter((d) => {
                      if (doubtStatusFilter === 'pending') return !d.reply && d.status !== 'resolved';
                      if (doubtStatusFilter === 'resolved') return Boolean(d.reply || d.status === 'resolved');
                      return true;
                    })
                    .map((d) => (
                      <div key={d._id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-black text-slate-900">{d.studentName || 'Student'}</span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
                              {d.course || '—'}
                            </span>
                            <span className="text-xs text-slate-500">
                              · Responsible Faculty: <strong>{d.trainerName || d.trainer || 'Assigned Faculty'}</strong>
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                              d.reply || d.status === 'resolved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {d.reply || d.status === 'resolved' ? 'Resolved' : 'Pending Response'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-800 font-medium">{d.question || d.doubtText}</p>
                        {d.reply && (
                          <div className="p-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900">
                            <strong>Faculty Resolution:</strong> {d.reply}
                          </div>
                        )}
                      </div>
                    ))}
                  {scopedDoubts.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-400">
                      No doubts raised yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {/* ================= SECTION: TEST SERIES (course-wide mock tests) ================= */}
          {activeTab === 'test_series' && <TestSeriesManager />}
          {activeTab === 'question_bank' && <TestQuestionBank />}
          {activeTab === 'class_recordings' && <ClassRecordingsPanel leaderView />}
          {activeTab === 'syllabus_map' && <StudentSyllabusMap isLeader />}
          {activeTab === 'tf_connect' && <TfConnect isLeader myStudents={scopedStudents} />}
          {activeTab === 'revision' && <RevisionRecoveryDesk isLeader myStudents={scopedStudents} />}
          {activeTab === 'codivia' && <TrainerCodiviaPanel isLeader myStudents={scopedStudents} />}
          {activeTab === 'brandforge_share' && <BrandforgeSharePanel team="trainer" />}
          {activeTab === 'trainer_eod' && <TrainerEodPanel isLeader />}
          {/* Six Sigma · DMAIC removed from the dashboard (2026-12-17) */}
          {activeTab === 'training_modules' && (
            <TrainingModulesHome isLeader onOpen={setActiveTab} routes={{
              trainer_master: 'trainer_master', academic_calendar: 'national_calendar', syllabus_tracker: 'syllabus_map',
              student_master: 'student_master', batch_management: 'batches', smart_allocation: 'topic_allocation', trainer_utilisation: 'utilization',
              attendance: 'student_attendance', mastery_lab: 'mastery_lab', pending_syllabus: 'revision', demo_management: 'demos', academic_analytics: 'academic_analytics'
            }} />
          )}
          {activeTab === 'national_calendar' && <NationalCalendarPanel />}
          {/* Alerts & Decisions removed from the dashboard (2026-12-17) */}
          {activeTab === 'trainer_master' && <TrainerMasterPanel />}
          {activeTab === 'student_master' && <StudentMasterPanel />}
          {activeTab === 'student_attendance' && <StudentAttendancePanel />}
          {activeTab === 'mastery_lab' && <MasteryLabPanel />}
          {activeTab === 'academic_analytics' && <AcademicAnalyticsPanel isLeader />}
          {activeTab === 'topic_allocation' && <div className="space-y-6"><TopicAllocationPanel /><TopicClassesPanel /></div>}
          {activeTab === 'my_learning' && <MyLearning isLeader />}
          {activeTab === 'student_lifecycle' && <StudentLifecyclePanel team onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)} />}
          {activeTab === 'training_completion' && <TrainingCompletionPanel team />}
          {activeTab === 'class_requests' && <ClassRequestsPanel team />}
          {activeTab === 'repeat_classes' && <RepeatedClassesPanel team />}
          {activeTab === 'study_materials' && <StudyMaterialsPanel team onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)} />}
          {activeTab === 'mock_exams' && <ExamsPanel kind="mock" team onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)} />}
          {activeTab === 'practice_exams' && <ExamsPanel kind="practice" team onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)} />}
          {activeTab === 'certification' && <CertificationPanel team />}
          {activeTab === 'session_audit' && <SessionAuditPanel team />}
          {activeTab === 'my_scorecard' && <MyScorecardPanel team={!leaderHasOwnHome || isHeadRole} trainerId={leaderHasOwnHome ? currentLeaderTrainerId : ''} onOpen={(nav) => setActiveTab(TRAINER_TO_HEAD_NAV[nav] || nav)} />}
          {activeTab === 'lifetime_achievement' && <LifetimeAchievementPanel team={!leaderHasOwnHome || isHeadRole} trainerId={leaderHasOwnHome ? currentLeaderTrainerId : ''} />}
          {activeTab === 'question_approval' && <QuestionSubmissions />}
          {activeTab === 'trainer_requests' && <TrainerRequestsDesk isLeader />}
          {activeTab === 'team_meetings' && <TeamMeetingsPanel />}
          {activeTab === 'announcements' && <AnnouncementsBoard isLeader />}
          {activeTab === 'trainer_team' && <TrainerTeamDesk isLeader />}
          {activeTab === 'incentives' && <IncentivePayouts isLeader />}
          {activeTab === 'pods' && <SubjectPods isLeader />}
          {activeTab === 'experts' && <ExpertNetwork />}
          {activeTab === 'trainer_docs' && <TrainerDocuments isLeader />}
          {activeTab === 'policy' && <PolicyConfig />}
          {activeTab === 'ppt_approval' && <MaterialApprovalQueue currentUser={{ name: currentLeader?.name, branch: currentUser?.branch || '' }} />}
          {/* ================= SECTION: LMS PPT & MATERIAL LIBRARY ================= */}
          {activeTab === 'lms_library' && (
            <TrainingLibraryMaterials
              currentUser={{
                name: currentLeaderTrainerName,
                id: currentLeaderTrainerId,
                branch: currentUser?.branch || '',
                role: currentUser?.role || roleType,
                trainerRole: roleType
              }}
              canManage={roleType !== 'tl' && (isHeadRole || isManagerRole)}
              batches={formattedBatchesForSessionRoom}
              materials={materials}
              onChanged={loadDashboardData}
            />
          )}

          {/* ================= TRAINER HOURS SCORECARD (90 h target → incentive) ================= */}
          {activeTab === 'hours_scorecard' && (
            <TrainerHoursScorecard teamView />
          )}
          {activeTab === 'performance_ranking' && (
            <TrainerPerformanceRanking teamView />
          )}

          {/* ================= SECTION 9: UTILIZATION & HOURLY WORK TRACKER ================= */}
          {(activeTab === 'utilization' || activeTab === 'plan_tomorrow') && (
            <div className="space-y-6">
              <UtilizationDashboard
                key={activeTab}
                fixedDay={activeTab === 'plan_tomorrow' ? 'tomorrow' : 'today'}
                roleType={roleType}
                currentUser={currentUser}
                currentLeader={currentLeader}
                scopedTrainers={scopedTrainers}
                batches={batches}
                students={students}
              />
            </div>
          )}

          {/* ================= SECTION: STUDENT HANDOVER & TRAINER ALLOCATION ================= */}
          {activeTab === 'allocation' && (
            <div className="space-y-6">
              {canMapTrainers && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-sky-50 to-white border border-sky-200 rounded-2xl px-5 py-4">
                  <div>
                    <div className="text-sm font-extrabold text-sky-900">Bulk allocate from sheet</div>
                    <div className="text-xs text-slate-600 mt-0.5">Upload the allocation sheet — each row is matched to the HR-admitted student and allocated to the trainer in &ldquo;BATCH ALLOCATED TO&rdquo;.</div>
                  </div>
                  <button
                    onClick={() => setSheetAllocOpen(true)}
                    className="flex items-center gap-1.5 bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-sm"
                  >
                    <SheetUploadIcon className="w-4 h-4" /> Bulk Upload Allocation
                  </button>
                </div>
              )}
              {/* Metric Overview Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Awaiting Allocation</span>
                    <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold text-sm">⏳</span>
                  </div>
                  <div className="text-3xl font-black text-slate-900 mt-2">{pendingAllocationStudents.length}</div>
                  <div className="text-xs text-slate-500 font-medium mt-1">Handed over by HR counselors</div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Allocated to Faculty</span>
                    <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold text-sm">✓</span>
                  </div>
                  <div className="text-3xl font-black text-slate-900 mt-2">{allocatedStudents.length}</div>
                  <div className="text-xs text-slate-500 font-medium mt-1">Active in faculty batches</div>
                </div>

                <div className="bg-white rounded-2xl border border-teal-200 p-5 shadow-2xs bg-gradient-to-br from-white to-teal-50/30">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800">Total Handed Over</span>
                    <span className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-sm">📋</span>
                  </div>
                  <div className="text-3xl font-black text-teal-950 mt-2">{allHandedOverStudents.length}</div>
                  <div className="text-xs text-teal-700 font-medium mt-1">Total student handovers received</div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">Available Faculty</span>
                    <span className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-sm">👥</span>
                  </div>
                  <div className="text-3xl font-black text-slate-900 mt-2">{scopedTrainers.filter(t => t.active !== false).length}</div>
                  <div className="text-xs text-slate-500 font-medium mt-1">Trainers ready for batch assignment</div>
                </div>
              </div>

              {/* Main Container Card */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-5 h-5 text-teal-700" />
                      <h2 className="text-base font-extrabold text-slate-900">Student Handover &amp; Trainer Allocation Desk</h2>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Review admitted students handed over by HR counsellors, check HR notes, and assign respective faculty and batches.
                    </p>
                  </div>

                  {/* Filter Tabs: Pending vs Allocated vs All */}
                  <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setAllocationTabFilter('pending')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        allocationTabFilter === 'pending'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Pending ({pendingAllocationStudents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllocationTabFilter('allocated')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        allocationTabFilter === 'allocated'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Allocated ({allocatedStudents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllocationTabFilter('all')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        allocationTabFilter === 'all'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All ({allHandedOverStudents.length})
                    </button>
                  </div>
                </div>

                {/* Filters Row: Branch selector & Search */}
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex-1 min-w-[240px] relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={allocationSearch}
                      onChange={(e) => setAllocationSearch(e.target.value)}
                      placeholder="Search student by name, ID, phone, course..."
                      className="w-full bg-slate-50 border border-slate-200 text-xs rounded-xl pl-8 pr-3 py-2 outline-none focus:border-[#00897b]"
                    />
                  </div>

                  <select
                    value={allocationBranchFilter}
                    onChange={(e) => setAllocationBranchFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  >
                    <option value="all">All Branches</option>
                    {scopedBranchNames.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>

                  <select
                    aria-label="Batch timing selected by HR"
                    value={allocationTimingFilter}
                    onChange={(e) => setAllocationTimingFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  >
                    <option value="all">All timings (HR selected)</option>
                    {allocationTimingFilter !== 'all' && !allocationTimingOptions.some((o) => o.key === allocationTimingFilter) && <option value={allocationTimingFilter}>Selected timing (0)</option>}
                    {allocationTimingOptions.map((o) => <option key={o.key} value={o.key}>{o.label} ({o.n})</option>)}
                  </select>
                </div>

                {selectedAllocationIds.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs">
                    <div className="font-bold text-teal-900">
                      {selectedAllocationIds.length} student(s) selected for batch grouping
                      {selectedAllocationIds.length >= 10 && selectedAllocationIds.length <= 15
                        ? ' · Optimal batch size (10–15)'
                        : selectedAllocationIds.length > 15
                        ? ' · Exceeds 15-student target (consider splitting)'
                        : ' · Recommended: 10–15 per batch'}
                    </div>
                    <div className="flex flex-wrap items-start gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedAllocationIds([])}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
                      >
                        Clear
                      </button>
                      <CopyStudentLogins ids={selectedAllocationIds} />
                      <button
                        type="button"
                        onClick={() => openAllocation(scopedStudents.filter((s) => selectedAllocationIds.includes(s.studentId || s._id)), false)}
                        className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold shadow-xs cursor-pointer"
                      >
                        Group Selected into Batch
                      </button>
                    </div>
                  </div>
                )}

                {/* Table of Handover Students */}
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3 w-8">
                          <input
                            type="checkbox"
                            checked={
                              displayedAllocationList.length > 0 &&
                              displayedAllocationList.every((st) =>
                                selectedAllocationIds.includes(st.studentId || st._id)
                              )
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedAllocationIds(
                                  displayedAllocationList.map((st) => st.studentId || st._id)
                                );
                              } else {
                                setSelectedAllocationIds([]);
                              }
                            }}
                            className="rounded border-slate-300 accent-teal-600 cursor-pointer"
                          />
                        </th>
                        <th className="py-3 px-3">Student ID</th>
                        <th className="py-3 px-3">Student Name</th>
                        <th className="py-3 px-3">Course</th>
                        <th className="py-3 px-3">Branch</th>
                        <th className="py-3 px-3">Student Login</th>
                        <th className="py-3 px-3">Handover Info</th>
                        <th className="py-3 px-3">HR Handover Note</th>
                        <th className="py-3 px-3">Assigned Faculty</th>
                        <th className="py-3 px-3">Batch</th>
                        <th className="py-3 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {displayedAllocationList.map((st) => {
                        const isPending = isStudentHandedOver(st) && !st.trainerId;
                        const hrNote = st.trainerNote || st.handoverNote || '';
                        const rowKey = st.studentId || st._id;
                        const isChecked = selectedAllocationIds.includes(rowKey);
                        return (
                          <tr key={rowKey} className={`hover:bg-slate-50/80 ${isChecked ? 'bg-teal-50/40' : ''}`}>
                            <td className="py-3 px-3">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedAllocationIds((prev) =>
                                      prev.includes(rowKey) ? prev : [...prev, rowKey]
                                    );
                                  } else {
                                    setSelectedAllocationIds((prev) => prev.filter((id) => id !== rowKey));
                                  }
                                }}
                                className="rounded border-slate-300 accent-teal-600 cursor-pointer"
                              />
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-[#00897b]">
                              {st.studentId || 'ID-N/A'}
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-extrabold text-slate-900">{st.name}</div>
                              <div className="text-[11px] font-mono text-slate-400">{st.phone || 'No phone'}</div>
                            </td>
                            <td className="py-3 px-3 font-semibold text-teal-700">
                              {st.course || 'Medical Coding'}
                            </td>
                            <td className="py-3 px-3">
                              {st.branch || st.location || st.leadBranch || '—'}
                            </td>
                            <td className="py-3 px-3"><StudentLoginDetails student={st} inTable /></td>
                            <td className="py-3 px-3">
                              <div className="text-[11px] text-slate-600">
                                {st.headOfTrainer ? (
                                  <span>To: <strong>{st.headOfTrainer}</strong></span>
                                ) : (
                                  <span>Head of Trainer</span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {st.handedOverBy ? `By: ${st.handedOverBy}` : 'By HR'}
                                {st.handedOverAt ? ` · ${new Date(st.handedOverAt).toLocaleDateString()}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-3 max-w-[220px]">
                              {hrNote ? (
                                <div className="p-2 rounded-lg bg-amber-50 border border-amber-200/70 text-[11px] text-amber-900 leading-snug">
                                  {hrNote}
                                </div>
                              ) : (
                                <span className="text-slate-400 italic text-[11px]">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              {st.trainerName || st.trainer || st.faculty ? (
                                <span className="inline-flex items-center gap-1 font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                  ✓ {st.trainerName || st.trainer || st.faculty}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                  ⏳ Awaiting Allocation
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              {st.batchId || (st.trainerId && st.batchName) ? (
                                <>
                                  <span className="font-medium text-slate-800">{st.batchName || st.batch}</span>
                                  {st.batchTiming ? <div className="text-[10px] text-slate-500">{hrTimingText(st)}</div> : null}
                                </>
                              ) : hrTimingText(st) ? (
                                <div className="inline-block px-2 py-1 rounded-lg bg-sky-50 border border-sky-200">
                                  <div className="text-[10px] font-semibold text-sky-800">HR selected</div>
                                  <div className="font-bold text-slate-900">{hrTimingText(st)}</div>
                                </div>
                              ) : <span className="text-slate-500">Timing not selected</span>}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => openAllocation([st], true)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer ${
                                  isPending
                                    ? 'bg-[#00897b] hover:bg-[#00796b] text-white'
                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                }`}
                              >
                                {isPending ? 'Allocate Trainer' : 'Reassign'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {displayedAllocationList.length === 0 && (
                        <tr>
                          <td colSpan={11} className="py-10 text-center text-slate-400">
                            No students match the selected allocation filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* ================= MODAL: DEMO OUTCOME & FEEDBACK ================= */}
      {demoOutcomeTarget && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 text-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-extrabold text-slate-900">Record Demo Outcome &amp; Feedback</h3>
              <button
                type="button"
                onClick={() => setDemoOutcomeTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 space-y-1 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div><strong>Candidate:</strong> {demoOutcomeTarget.candidateName}</div>
              <div><strong>Course:</strong> {demoOutcomeTarget.course}</div>
              <div><strong>Slot:</strong> {demoOutcomeTarget.preferredDate} · {demoOutcomeTarget.timeSlot || 'General'}</div>
              <div><strong>Conducted By:</strong> {currentLeaderTrainerName}</div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Outcome Status</label>
              <select
                value={demoOutcomeForm.status}
                onChange={(e) => setDemoOutcomeForm((p) => ({ ...p, status: e.target.value }))}
                className="w-full bg-slate-50 border border-slate-200 text-xs font-bold rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
              >
                <option value="attended">Attended (Candidate participated)</option>
                <option value="completed">Completed (Full demo delivered)</option>
                <option value="enrolled">Enrolled / Ready for Admission</option>
                <option value="missed">Missed / No-Show</option>
                <option value="rescheduled">Needs Rescheduling</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Session Notes &amp; Candidate Feedback</label>
              <textarea
                rows={3}
                value={demoOutcomeForm.notes}
                onChange={(e) => setDemoOutcomeForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Candidate background, interest level, questions asked, readiness to join..."
                className="w-full bg-slate-50 border border-slate-200 text-xs rounded-xl p-3 outline-none focus:border-[#00897b]"
              />
            </div>
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDemoOutcomeTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingDemoOutcome}
                onClick={handleSaveDemoOutcome}
                className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {savingDemoOutcome ? 'Saving...' : 'Save Demo Outcome'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ASSIGN / REASSIGN DEMO ================= */}
      {reassignDemoTarget && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 text-slate-800 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[#00897b]" />
                <span>
                  {reassignDemoTarget.trainer && reassignDemoTarget.trainer !== 'Unassigned'
                    ? 'Reassign Demo Session'
                    : 'Assign Demo to Available Trainer'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setReassignDemoTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Candidate & Demo Details Summary */}
            <div className="text-xs text-slate-700 space-y-1.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div className="flex items-center justify-between">
                <div><strong>Candidate:</strong> <span className="font-bold text-slate-900">{reassignDemoTarget.candidateName}</span></div>
                <span className="font-mono text-[11px] text-slate-500">{reassignDemoTarget.phone || 'N/A'}</span>
              </div>
              <div><strong>Course:</strong> <span className="font-semibold text-teal-800">{reassignDemoTarget.course}</span></div>
              <div className="flex items-center justify-between">
                <div><strong>Scheduled Slot:</strong> {reassignDemoTarget.preferredDate} · {demoTimeText(reassignDemoTarget)}</div>
                <span className="text-[10px] text-slate-500">{reassignDemoTarget.mode || 'Online'}</span>
              </div>
              <div><strong>Branch &amp; Language:</strong> {reassignDemoTarget.branch || reassignDemoTarget.location || 'All Branches'} · {reassignDemoTarget.language || 'English'}</div>
              <div className="pt-1 border-t border-slate-200/80 flex items-center justify-between">
                <span className="font-medium text-slate-500">Current Faculty:</span>
                {reassignDemoTarget.trainer && reassignDemoTarget.trainer !== 'Unassigned' ? (
                  <span className="font-extrabold text-slate-900">{reassignDemoTarget.trainer}</span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300">
                    ⚠️ Unassigned (Pending Allocation)
                  </span>
                )}
              </div>
            </div>

            {/* Smart Matching Recommendation Tip */}
            <div className="bg-teal-50 border border-teal-200 rounded-xl p-2.5 text-[11px] text-teal-900 flex items-start gap-2">
              <span className="text-xs shrink-0 mt-0.5">💡</span>
              <div className="leading-tight">
                <strong>Allocation tip:</strong> Preferred Branch is <b>{reassignDemoTarget.branch || reassignDemoTarget.location || 'Any Branch'}</b> &amp; Language is <b>{reassignDemoTarget.language || 'Tamil'}</b>. Selecting an active faculty available for this time slot is recommended.
              </div>
            </div>

            {/* Trainers free when the HR booked this demo */}
            {Array.isArray(reassignDemoTarget.availableTrainersAtBooking) && reassignDemoTarget.availableTrainersAtBooking.length > 0 ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-[11px] text-emerald-900 space-y-1.5">
                <div className="font-extrabold">✓ Free {reassignDemoTarget.language || ''} trainers when booked — tap to select</div>
                <div className="flex flex-wrap gap-1.5">
                  {reassignDemoTarget.availableTrainersAtBooking.map((t) => (
                    <button
                      key={t.trainerId}
                      type="button"
                      onClick={() => setReassignForm((p) => ({ ...p, toTrainerId: t.trainerId, timeSlot: demoTimeForTrainer(reassignDemoTarget, t.trainerId, p.timeSlot || reassignDemoTarget.timeSlot) }))}
                      className={`px-2 py-1 rounded-lg border font-bold cursor-pointer ${reassignForm.toTrainerId === t.trainerId ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-100'}`}
                    >
                      {reassignDemoTarget.hrSuggestedTrainerId === t.trainerId ? '★ ' : ''}{t.trainerName}{t.branchName ? ` · ${t.branchName}` : ''}
                      {demoTimeOpen(reassignDemoTarget) && t.slots?.length > 0 && <span className="block text-[9.5px] font-semibold opacity-80">{t.slots.join(', ')}</span>}
                    </button>
                  ))}
                </div>
                <div className="text-[10px] text-emerald-700">★ = HR's preferred trainer. Checked at booking time — confirm they are still free.</div>
              </div>
            ) : reassignDemoTarget.noTrainerAvailable ? (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-[11px] text-rose-800 font-semibold">
                ⚠ No {reassignDemoTarget.language || ''} trainer was free for this slot when the HR booked it — arrange a trainer or reschedule.
              </div>
            ) : null}

            {/* Faculty Selection Dropdown */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                <span>{reassignDemoTarget.trainer && reassignDemoTarget.trainer !== 'Unassigned' ? 'Reassign to Faculty' : 'Select Faculty to Assign *'}</span>
                <span className="text-[10px] text-slate-400 font-normal">Active faculty only</span>
              </label>
              <select
                value={reassignForm.toTrainerId}
                onChange={(e) => { const id = e.target.value; setReassignForm((p) => ({ ...p, toTrainerId: id, timeSlot: demoTimeForTrainer(reassignDemoTarget, id, p.timeSlot || reassignDemoTarget.timeSlot) })); }}
                className="w-full bg-slate-50 border border-slate-200 text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:border-[#00897b] cursor-pointer"
              >
                <option value="">Select available faculty...</option>
                {((scopedTrainers && scopedTrainers.length > 0) ? scopedTrainers : trainers)
                  .filter((tr) => tr.status !== 'Inactive')
                  .map((tr) => (
                    <option key={tr.trainerId || tr.id} value={tr.trainerId || tr.id}>
                      {tr.trainerName || tr.name}{tr.branchName || tr.branch ? ` — ${tr.branchName || tr.branch}` : ''}{tr.specialization || tr.expertCourse ? ` (${tr.specialization || tr.expertCourse})` : ''}
                    </option>
                  ))}
              </select>
            </div>

            <DemoTimeChoice demo={reassignDemoTarget} trainerId={reassignForm.toTrainerId} value={reassignForm.timeSlot} onChange={(timeSlot) => setReassignForm((p) => ({ ...p, timeSlot }))} />

            {/* Optional Reason Input */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                {reassignDemoTarget.trainer && reassignDemoTarget.trainer !== 'Unassigned' ? 'Reason for Reassignment' : 'Assignment Note (Optional)'}
              </label>
              <input
                type="text"
                value={reassignForm.reason}
                onChange={(e) => setReassignForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder={reassignDemoTarget.trainer && reassignDemoTarget.trainer !== 'Unassigned' ? 'e.g. Schedule conflict / Faculty leave' : 'e.g. Subject matter expert / Available slot'}
                className="w-full bg-slate-50 border border-slate-200 text-xs rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
              />
            </div>

            {/* Modal Action Buttons */}
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReassignDemoTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reassigning || !reassignForm.toTrainerId}
                onClick={handleConfirmReassign}
                className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {reassigning 
                  ? 'Assigning...' 
                  : (reassignDemoTarget.trainer && reassignDemoTarget.trainer !== 'Unassigned' 
                    ? 'Confirm Reassign' 
                    : 'Confirm & Assign Trainer')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ================= MODAL: ALLOCATE STUDENT(S) TO TRAINER & BATCH ================= */}
      <BulkTrainerAllocationModal
        isOpen={sheetAllocOpen}
        onClose={() => setSheetAllocOpen(false)}
        onDone={() => loadDashboardData()}
      />
      {(allocatingStudent || bulkAllocatingOpen) && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 text-slate-800 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-teal-700" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  {bulkAllocatingOpen
                    ? `Group ${selectedAllocationIds.length} Selected Students into Batch`
                    : 'Allocate Faculty & Batch'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAllocatingStudent(null);
                  setBulkAllocatingOpen(false);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Student Summary Card */}
            {bulkAllocatingOpen ? (
              <div className="p-3 bg-teal-50/70 rounded-xl border border-teal-200 text-xs space-y-1">
                <div className="font-extrabold text-teal-900">
                  {selectedAllocationIds.length} students selected for batch assignment
                </div>
                <div className="text-[11px] text-teal-800">
                  All selected students will be linked to the exact same course, trainer, and scheduled time, with individual attendance &amp; module progress tracking.
                </div>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-900 text-sm">{allocatingStudent.name}</span>
                  <span className="font-mono font-bold text-[#00897b]">{allocatingStudent.studentId || 'ID-N/A'}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-slate-600 pt-1">
                  <div><strong>Course:</strong> {allocatingStudent.course || 'Medical Coding'}</div>
                  <div><strong>Branch:</strong> {allocatingStudent.branch || allocatingStudent.location || 'Coimbatore'}</div>
                  <div><strong>Phone:</strong> {allocatingStudent.phone || 'N/A'}</div>
                  <div><strong>Handed Over By:</strong> {allocatingStudent.handedOverBy || 'HR'}</div>
                </div>
                {(allocatingStudent.trainerNote || allocatingStudent.handoverNote) && (
                  <div className="pt-1.5 border-t border-slate-200/80 mt-1.5 text-amber-800">
                    <strong>HR Handover Note:</strong> {allocatingStudent.trainerNote || allocatingStudent.handoverNote}
                  </div>
                )}
              </div>
            )}

            {allocationTargets.some((s) => !s.batchId) && (
              <HrTimingMatch
                students={allocationTargets.filter((s) => !s.batchId)}
                batches={scopedBatches}
                selectedId={allocationBatchMode === 'existing' ? String(allocationTargetBatchId) : ''}
                onPick={(id) => { setAllocationBatchMode('existing'); setAllocationTargetBatchId(id); }}
              />
            )}

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setAllocationBatchMode('existing')}
                className={`py-2 rounded-lg transition-all cursor-pointer ${
                  allocationBatchMode === 'existing'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Add to Existing Batch
              </button>
              <button
                type="button"
                onClick={() => setAllocationBatchMode('new')}
                className={`py-2 rounded-lg transition-all cursor-pointer ${
                  allocationBatchMode === 'new'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {bulkAllocatingOpen ? 'Create New Batch' : 'Set Trainer & Batch'}
              </button>
            </div>

            {/* Form Fields */}
            {allocationBatchMode === 'existing' ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Select Batch *</label>
                  <select
                    value={allocationTargetBatchId}
                    onChange={(e) => setAllocationTargetBatchId(e.target.value)}
                    className="w-full bg-white border border-slate-200 text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  >
                    <option value="">Choose a batch...</option>
                    {scopedBatches.map((b) => {
                      const val = b._id || b.id || b.batchName;
                      return (
                        <option key={val} value={val}>
                          {b.batchName} — {b.course || 'CPC'} · {b.trainer || b.trainerName || 'Trainer'} · {b.scheduledTime || b.timing || 'Scheduled'} ({b.enrolledCount || 0}/{b.maxStudents || 15})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Allocation Note (Optional)</label>
                  <input
                    type="text"
                    value={allocationNote}
                    onChange={(e) => setAllocationNote(e.target.value)}
                    placeholder="Instructions for faculty trainer..."
                    className="w-full bg-white border border-slate-200 text-xs rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Assign to Faculty *</label>
                  <select
                    value={allocationTargetTrainer}
                    onChange={(e) => setAllocationTargetTrainer(e.target.value)}
                    className="w-full bg-white border border-slate-200 text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  >
                    <option value="">Select a trainer...</option>
                    {scopedTrainers.map((tr) => (
                      <option key={tr.trainerId || tr.id} value={tr.trainerId || tr.id}>
                        {tr.trainerName || tr.name} ({tr.courseKey || tr.course || 'CPC'} · {tr.branchName || tr.branch || 'TN'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Batch Name</label>
                  <input
                    type="text"
                    value={allocationTargetBatch}
                    onChange={(e) => setAllocationTargetBatch(e.target.value)}
                    placeholder="e.g. CPC · 11:00 AM - 1:00 PM · Batch 1"
                    className="w-full bg-white border border-slate-200 text-xs rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Scheduled Time</label>
                  <input
                    type="text"
                    value={allocationTargetTiming}
                    onChange={(e) => setAllocationTargetTiming(e.target.value)}
                    placeholder="e.g. 11:00 AM - 1:00 PM"
                    className="w-full bg-white border border-slate-200 text-xs rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Allocation Note (Optional)</label>
                  <input
                    type="text"
                    value={allocationNote}
                    onChange={(e) => setAllocationNote(e.target.value)}
                    placeholder="Instructions for faculty trainer..."
                    className="w-full bg-white border border-slate-200 text-xs rounded-xl px-3 py-2 outline-none focus:border-[#00897b]"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setAllocatingStudent(null);
                  setBulkAllocatingOpen(false);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  allocationSaving ||
                  (allocationBatchMode === 'existing' ? !allocationTargetBatchId : !allocationTargetTrainer)
                }
                onClick={handleConfirmAllocation}
                className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {allocationSaving
                  ? 'Saving...'
                  : bulkAllocatingOpen
                  ? `Assign ${selectedAllocationIds.length} Students`
                  : 'Confirm Allocation'}
              </button>
            </div>
          </div>
        </div>
      )}

      <CreateBatchModal
        isOpen={showCreateBatchModal}
        onClose={() => setShowCreateBatchModal(false)}
        trainers={batchTrainerOptions}
        students={scopedStudents}
        branches={scopedBranchNames}
        onCreated={loadDashboardData}
        flashToast={flashToast}
      />
      <AutoGroupBatchModal
        isOpen={showAutoGroupModal}
        onClose={() => setShowAutoGroupModal(false)}
        trainers={batchTrainerOptions}
        students={scopedStudents}
        onCreated={loadDashboardData}
        flashToast={flashToast}
      />
      <BatchDetailModal
        batchIdOrName={inspectBatchTarget}
        isOpen={Boolean(inspectBatchTarget)}
        onClose={() => setInspectBatchTarget(null)}
        canManage={true}
        trainers={batchTrainerOptions}
        onUpdated={loadDashboardData}
        flashToast={flashToast}
      />

      <StartWorkConfirmationModal
        isOpen={workSession.showStartWorkModal && hasSignedInUser}
        onClose={workSession.handleCancelStartWork}
        onConfirmStart={workSession.handleConfirmStartWork}
        loading={workSession.workModalLoading}
        userName={currentUserName}
        branchName={currentUser?.branch || ''}
        departmentLabel="Training"
      />

      <CloseWorkConfirmationModal
        isOpen={workSession.showCloseWorkModal && hasSignedInUser}
        onClose={workSession.handleCancelCloseWork}
        onConfirmClose={workSession.handleConfirmCloseWork}
        loading={workSession.workModalLoading}
        userName={currentUserName}
        workStartTime={workSession.workStartTime}
        workStartTimeFormatted={workSession.attendanceRecord?.checkIn || formatWorkTimeDisplay(workSession.workStartTime)}
        workingDurationText={workSession.workingDurationText}
        showEodSection={false}
        onSignOutOnly={() => {
          workSession.setShowCloseWorkModal(false);
          workSession.signOutNow(true);
        }}
      />
    </div>
  );
}
