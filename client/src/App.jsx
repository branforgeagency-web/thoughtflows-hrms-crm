import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import PortalHero from './components/PortalHero';
import SevenDashboardsSection from './components/SevenDashboardsSection';
import ConstellationCanvas from './components/ConstellationCanvas';
import FloatingStaffDots from './components/FloatingStaffDots';
import DepartmentsModal from './components/DepartmentsModal';
import DashboardModal, { preloadDashboard, preloadAdminViewDesks } from './components/DashboardModal';
import LoginModal from './components/LoginModal';
import ScreenGuard from './components/ScreenGuard';
import useBackGuard from './utils/backGuard';
import GlobalApiLoader from './components/GlobalApiLoader';
import { Eye, ArrowLeft } from 'lucide-react';
import axios from 'axios';
import { recordTrainingLogout, prewarmCommonData } from './services/api';
import NotificationPopups from './components/NotificationPopups';
import { warmStorage } from './services/amplifyStorage';
import { isTopDesk, mayOpenTopDesk, topDeskOf } from './utils/leadershipAccess';

// Not needed to show the first page: each is downloaded when it is first shown
const quiet = (loader) => { const C = React.lazy(loader); return (props) => <React.Suspense fallback={null}><C {...props} /></React.Suspense>; };
const CourseCatalogWidget = quiet(() => import('./components/CourseCatalogWidget'));
const StudentRegistrationPage = quiet(() => import('./components/StudentRegistrationPage'));
const HrTopperPopup = quiet(() => import('./components/HrTopperPopup'));
const StaffChatWidget = quiet(() => import('./components/staffchat/StaffChatWidget'));
const EventsPopup = quiet(() => import('./components/events/EventsWidgets').then((m) => ({ default: m.EventsPopup })));

// Page refreshed while signed in: start fetching that dashboard now, before anything is drawn
(() => {
  try {
    const u = JSON.parse(sessionStorage.getItem('thoughtflows_user') || 'null');
    if (!u) return;
    const role = sessionStorage.getItem('thoughtflows_trainer_role');
    const dept = sessionStorage.getItem('thoughtflows_hr_role') ? 'hr' : (!u.department || u.trainerRole === 'head' ? 'training' : u.department);
    preloadDashboard(dept, { ...u, trainerRole: u.trainerRole || role || undefined });
  } catch (_) {}
})();

export default function App() {
  const [isRegistrationRoute, setIsRegistrationRoute] = useState(() => {
    if (typeof window === 'undefined') return false;
    const path = (window.location.pathname || '').toLowerCase();
    const search = new URLSearchParams(window.location.search);
    return (
      path === '/register' ||
      path === '/registration' ||
      path.startsWith('/register/') ||
      search.get('register') === 'true' ||
      search.has('register')
    );
  });

  useEffect(() => {
    const handlePopState = () => {
      const path = (window.location.pathname || '').toLowerCase();
      const search = new URLSearchParams(window.location.search);
      setIsRegistrationRoute(
        path === '/register' ||
        path === '/registration' ||
        path.startsWith('/register/') ||
        search.get('register') === 'true' ||
        search.has('register')
      );
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [isDepartmentsOpen, setIsDepartmentsOpen] = useState(false);
  // ?login=student (the link in the student login email) opens the student sign-in directly
  const [studentLoginLink] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('login') === 'student' && !sessionStorage.getItem('thoughtflows_user'); } catch { return false; }
  });
  const [isLoginOpen, setIsLoginOpen] = useState(studentLoginLink);
  const [loginDepartment, setLoginDepartment] = useState(studentLoginLink ? 'student' : 'hr');
  const [showLoginDeptSelector, setShowLoginDeptSelector] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState(null);
  const [backendHealth, setBackendHealth] = useState(null);

  // Department card reference
  const DEPT_CARDS = [
    { id: 'hr', title: 'HR Department', status: 'LIVE', description: 'Academic counsellors who turn enquiries into futures · lead capture, calls, follow-ups & admissions' },
    { id: 'training', title: 'Trainers Department', status: '5 ROLES', description: 'Trainers across 12 branches · Department Head of Training, Manager, Team Lead, Part-Time & Full-Time Trainers' },
    { id: 'cccp', title: 'CCCP Dashboard', status: '8 TODAY', description: 'Placement Cell · Examination Cell · College & Company Cell — three cells, one career path' },
    { id: 'marketing', title: 'Marketing Department', status: 'ACTIVE', description: 'Digital, outdoor & campaigns driving 100+ lead sources every month across all branches' },
    { id: 'leadership', title: 'Leadership Hub', status: 'FOUNDERS', description: 'The founders’ view of the whole business — income, admissions, staff and placements from live department data.' },
    { id: 'operations', title: 'Operational Head', status: 'LIVE', description: 'Run every branch and department — work allocation, approvals, escalations and daily operations.' },
    { id: 'accounts', title: 'Accounts', status: 'LIVE', description: 'Student fees and receipts, expenses, refunds, salary payments and profit, for every branch.' },
    { id: 'student', title: 'Student Dashboard', status: '247 ONLINE', description: 'Students log in here to track attendance, syllabus, exam slot bookings, assignments & placement opportunities' },
    { id: 'admin', title: 'Admin & Management', status: '3 ALERTS', description: "Founders' command bridge · back-office operations · strategy, red-line alerts & administration" },
    { id: 'wiseapp', title: 'WiseApp Academy Hub', status: 'LMS LIVE', description: 'WiseApp-style LMS · tests, question bank, class schedules, allocations, videos, feedback & reports' },
    { id: 'franchise', title: 'Franchise Dashboard', status: 'PARTNERS', description: 'Franchise partners — own branch counts with HR, Trainer and CCCP dashboards' }
  ];

  // Clear any old long-lived localStorage auth so past sessions cannot leak across window close
  useEffect(() => {
    try {
      localStorage.removeItem('thoughtflows_user');
      localStorage.removeItem('thoughtflows_dashboard');
    } catch (_) {}
  }, []);

  // Session-scoped user state: automatically cleared by the browser when the window/tab is closed
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = sessionStorage.getItem('thoughtflows_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const isBusinessLeadUser = (u) => /business\s*lead/i.test(String(u?.role || ''));

  const isHeadOfTrainerUser = (u) => {
    if (!u) return false;
    const role = String(u.role || '').toLowerCase();
    const dept = String(u.department || '').toLowerCase();
    return /department head of training|head of trainer|trainer head|training head|chief trainer|chief faculty/i.test(role) || (role.includes('head') && (role.includes('trainer') || dept.includes('training')));
  };

  const [selectedDashboard, setSelectedDashboard] = useState(() => {
    try {
      // A session opened from the HR hub (HR / HR TL / Branch Head / Business Lead / HR Dept Head) reopens the HR hub
      if (sessionStorage.getItem('thoughtflows_hr_role')) {
        const hrCard = DEPT_CARDS.find(c => c.id === 'hr');
        if (hrCard) return hrCard;
      }
      const userSaved = sessionStorage.getItem('thoughtflows_user');
      if (userSaved) {
        const u = JSON.parse(userSaved);
        let dept = u.department;
        if (isHeadOfTrainerUser(u)) dept = 'training';
        else if (!dept || dept === 'Medical Coding Faculty') dept = 'training';
        else if (dept === 'leadership') dept = topDeskOf(u);
        const matched = DEPT_CARDS.find(c => c.id === dept);
        if (matched) return matched;
      }
      const trainerSaved = sessionStorage.getItem('thoughtflows_trainer_user');
      const trainerRoleSaved = sessionStorage.getItem('thoughtflows_trainer_role');
      if (trainerSaved || trainerRoleSaved) {
        const matched = DEPT_CARDS.find(c => c.id === 'training');
        if (matched) return matched;
      }
      const saved = sessionStorage.getItem('thoughtflows_dashboard');
      if (saved) return JSON.parse(saved);
      return null;
    } catch {
      return null;
    }
  });

  const [isDashboardOpen, setIsDashboardOpen] = useState(() => {
    try {
      const userSaved = sessionStorage.getItem('thoughtflows_user');
      const trainerSaved = sessionStorage.getItem('thoughtflows_trainer_user');
      const trainerRoleSaved = sessionStorage.getItem('thoughtflows_trainer_role');
      // If user is actively logged in within this tab session, remain open across refreshes
      return !!(userSaved || trainerSaved || trainerRoleSaved);
    } catch {
      return false;
    }
  });

  // File uploads need the AWS library: fetch it quietly a little after a dashboard opens
  useEffect(() => {
    if (!currentUser || !isDashboardOpen) return undefined;
    const t = setTimeout(warmStorage, 8000);
    return () => clearTimeout(t);
  }, [Boolean(currentUser), isDashboardOpen]);

  // Back button on a dashboard: stay, and leave only when pressed twice (like phone apps)
  const [backHint, setBackHint] = useState(false);
  useBackGuard(isDashboardOpen, () => { setBackHint(true); return false; });
  useEffect(() => {
    if (!backHint) return undefined;
    const t = setTimeout(() => setBackHint(false), 3000);
    return () => clearTimeout(t);
  }, [backHint]);

  // Admin "View Dashboards": which dashboard / desk Admin is viewing (null = not viewing).
  // Kept in memory only — a refresh returns Admin to the Admin & Management dashboard.
  const [adminView, setAdminView] = useState(null);
  // Room for the "Back to Admin" bar, so the "Syncing…" message sits above it
  useEffect(() => {
    if (!adminView) return undefined;
    document.documentElement.style.setProperty('--tf-admin-bar', '52px');
    return () => document.documentElement.style.removeProperty('--tf-admin-bar');
  }, [Boolean(adminView)]);

  // Which HR hub desk is open ('hr' | 'tl' | 'branch' (Branch Head / Business Lead) | 'head' | null)
  const [hrRole, setHrRole] = useState(() => {
    try { return sessionStorage.getItem('thoughtflows_hr_role') || null; } catch { return null; }
  });

  // Clay 3D theme removed – the classic flat theme is the only theme
  const theme = 'classic';
  const handleToggleTheme = () => {};

  useEffect(() => {
    // Check backend health on initial load
    axios.get('/api/health')
      .then(res => setBackendHealth(res.data))
      .catch(err => {
        console.log('Backend starting up or running in offline mode');
      });
  }, []);

  const handleNodeClick = (node) => {
    setSelectedStaff(node);
  };

  const handleSelectDashboard = (card) => {
    setSelectedDashboard(card);
    sessionStorage.setItem('thoughtflows_dashboard', JSON.stringify(card));
    // Start downloading this dashboard's code chunk now, while the user is
    // still reading the card or typing their password.
    preloadDashboard(card.id);
    // Already signed in: open only the dashboard this account belongs to.
    // Any other card asks for that card's own login.
    const ownDashboard = currentUser && (/business\s*lead/i.test(String(currentUser.role || '')) ? 'hr' : currentUser.department);
    if (currentUser && (isTopDesk(card.id) ? mayOpenTopDesk(card.id, currentUser) : card.id === ownDashboard || card.id === 'training' || card.id === 'hr')) {
      setIsDashboardOpen(true);
    } else if (card.id === 'training' || card.id === 'hr') {
      // Training & HR open straight into their role-desk hub;
      // each role card there has its own login.
      setIsDashboardOpen(true);
    } else {
      // Require department-specific login
      setLoginDepartment(card.id);
      setShowLoginDeptSelector(false);
      setIsLoginOpen(true);
    }
  };

  const handleLoginSuccess = (user) => {
    try { sessionStorage.removeItem('tf_active_branch'); sessionStorage.removeItem('tf_franchise_desk'); } catch (_) {} // new sign-in starts on the home branch
    setCurrentUser(user);
    sessionStorage.setItem('thoughtflows_user', JSON.stringify(user));
    if (user?.trainerRole || user?.trainerId || user?.department === 'training') {
      sessionStorage.setItem('thoughtflows_trainer_user', JSON.stringify(user));
      if (user?.trainerRole) sessionStorage.setItem('thoughtflows_trainer_role', user.trainerRole);
      if (user?.leaderId) sessionStorage.setItem('thoughtflows_trainer_leader_id', user.leaderId);
    }
    try {
      localStorage.removeItem('thoughtflows_user');
      localStorage.removeItem('thoughtflows_dashboard');
    } catch (_) {}
    setIsLoginOpen(false);

    // Open dashboard corresponding to the authenticated department
    let targetDept = user.department;
    if (user.hrRole) {
      // Signed in from an HR role in the portal login — open that role's own desk in the HR hub
      targetDept = 'hr';
      sessionStorage.setItem('thoughtflows_hr_user', JSON.stringify(user));
      sessionStorage.setItem('thoughtflows_hr_role', user.hrRole);
      setHrRole(user.hrRole);
    } else if (isBusinessLeadUser(user)) {
      // Business Lead lands on the shared Branch Head / Business Lead desk in the HR hub
      targetDept = 'hr';
      sessionStorage.setItem('thoughtflows_hr_user', JSON.stringify({ ...user, hrRole: 'branch' }));
      sessionStorage.setItem('thoughtflows_hr_role', 'branch');
      setHrRole('branch');
    } else if (isHeadOfTrainerUser(user)) targetDept = 'training';
    else if (!targetDept || targetDept === 'Medical Coding Faculty') targetDept = 'training';
    else if (targetDept === 'leadership') targetDept = topDeskOf(user);
    if (isTopDesk(targetDept)) {
      // Drop any HR / Trainer desk session first, so a refresh returns to this dashboard
      ['thoughtflows_hr_user', 'thoughtflows_hr_role', 'thoughtflows_trainer_user', 'thoughtflows_trainer_role', 'thoughtflows_trainer_leader_id']
        .forEach((k) => sessionStorage.removeItem(k));
      setHrRole(null);
    }
    const matchedCard = DEPT_CARDS.find(c => c.id === targetDept) || DEPT_CARDS[0];
    preloadDashboard(matchedCard.id, user);
    // Warm the shared reference data (branches, departments, stats) that every
    // dashboard asks for, so the first open reads it straight from cache.
    prewarmCommonData();
    setSelectedDashboard(matchedCard);
    sessionStorage.setItem('thoughtflows_dashboard', JSON.stringify(matchedCard));
    setIsDashboardOpen(true);
  };

  const handleSignOut = () => {
    recordTrainingLogout();
    sessionStorage.removeItem('thoughtflows_user');
    sessionStorage.removeItem('thoughtflows_dashboard');
    sessionStorage.removeItem('thoughtflows_trainer_user');
    sessionStorage.removeItem('thoughtflows_trainer_role');
    sessionStorage.removeItem('thoughtflows_trainer_leader_id');
    sessionStorage.removeItem('thoughtflows_trainer_selected_user');
    sessionStorage.removeItem('thoughtflows_trainer_faculty_nav');
    sessionStorage.removeItem('thoughtflows_trainer_tab_head');
    sessionStorage.removeItem('thoughtflows_trainer_tab_manager');
    sessionStorage.removeItem('thoughtflows_trainer_tab_tl');
    sessionStorage.removeItem('tf_picked_trainer_identity');
    sessionStorage.removeItem('thoughtflows_hr_user');
    sessionStorage.removeItem('thoughtflows_hr_role');
    sessionStorage.removeItem('thoughtflows_hr_active_tab');
    sessionStorage.removeItem('tf_franchise_desk');
    setHrRole(null);
    setAdminView(null);
    try {
      localStorage.removeItem('thoughtflows_user');
      localStorage.removeItem('thoughtflows_dashboard');
      localStorage.removeItem('thoughtflows_hr_active_tab');
    } catch (_) {}
    setCurrentUser(null);
    setSelectedDashboard(null);
    setIsDashboardOpen(false);
  };

  const handleOpenMyDashboardHero = () => {
    if (currentUser) {
      setIsDashboardOpen(true);
    } else {
      setLoginDepartment('hr');
      setShowLoginDeptSelector(true);
      setIsLoginOpen(true);
    }
  };

  // Admin dashboard open → quietly download the other dashboards' code for "View Dashboards"
  const adminDashOpen = isDashboardOpen && (selectedDashboard?.id || selectedDashboard) === 'admin';
  useEffect(() => {
    if (!adminDashOpen) return undefined;
    const run = () => preloadAdminViewDesks();
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      return () => window.cancelIdleCallback && window.cancelIdleCallback(id);
    }
    const t = setTimeout(run, 2500);
    return () => clearTimeout(t);
  }, [adminDashOpen]);

  const adminCard = () => DEPT_CARDS.find(c => c.id === 'admin') || { id: 'admin', title: 'Admin & Management' };

  // Admin opens any dashboard / role desk to view & check it (stays signed in as Admin)
  const handleAdminView = (view) => {
    if (!view?.dept) return;
    try { sessionStorage.removeItem('tf_franchise_desk'); } catch (_) {}
    if (view.home !== 'founders' && adminView?.home === 'founders') {
      // Moving on from a dashboard a founder has open: "Back" still leads to the Leadership Hub.
      // From Admin & Management it leads back to Admin first.
      view = { ...view, home: 'founders', prev: adminView.dept === 'admin' ? adminView : adminView.prev };
    } else if (view.home === 'founders') {
      view = { ...view, prev: adminView || null };
    }
    if (view.home === 'founders') {
      // Admin came here from their own dashboard: go back to it instead of opening a second one
      if (view.dept === 'admin' && String(currentUser?.department || '').toLowerCase() === 'admin') {
        setAdminView(null);
        setSelectedDashboard(adminCard());
        return;
      }
      // A role-only head desk is opened under the founder's own name, without staff attendance prompts
      if (view.as?.name === 'Admin (viewing)') view = { ...view, as: { ...view.as, name: currentUser?.name || 'Founder', visiting: true } };
      if (view.viewScope && /^\s*founder\s*$/i.test(String(currentUser?.role || ''))) view = { ...view, viewScope: { ...view.viewScope, founder: true } };
    }
    const card = DEPT_CARDS.find(c => c.id === view.dept) || { id: view.dept, title: view.label || view.dept };
    preloadDashboard(view.dept);
    setAdminView(view);
    setSelectedDashboard(card);
    setIsDashboardOpen(true);
    window.scrollTo({ top: 0 });
  };

  const handleExitAdminView = () => {
    if (adminView?.home === 'founders') {
      const prev = adminView.prev || null;
      const id = prev?.dept || 'leadership';
      const card = DEPT_CARDS.find(c => c.id === id) || { id, title: id };
      setAdminView(prev);
      setSelectedDashboard(card);
      if (!prev) sessionStorage.setItem('thoughtflows_dashboard', JSON.stringify(card));
      setIsDashboardOpen(true);
      return;
    }
    setAdminView(null);
    const card = adminCard();
    setSelectedDashboard(card);
    sessionStorage.setItem('thoughtflows_dashboard', JSON.stringify(card));
    setIsDashboardOpen(true);
  };

  const handleSwitchDepartment = (targetDeptId) => {
    // While Admin is viewing, the dashboard switcher keeps Admin in view mode
    if (adminView && targetDeptId) {
      if (targetDeptId === 'admin' && adminView.home === 'founders') {
        if (adminView.dept !== 'admin') handleAdminView({ dept: 'admin', label: 'Admin & Management' });
        return;
      }
      if (targetDeptId === 'leadership' && adminView.home === 'founders' && !adminView.prev) { handleExitAdminView(); return; }
      if (targetDeptId === 'admin') { handleExitAdminView(); return; }
      if (targetDeptId === 'hr') {
        handleAdminView({ dept: 'hr', desk: 'head', label: 'HR Department Head · All Branches', as: { name: 'Admin (viewing)', role: 'HR Department Head', department: 'hr' }, viewScope: { mode: 'all', label: 'All Branches · All HRs' } });
        return;
      }
      if (targetDeptId === 'training') {
        handleAdminView({ dept: 'training', desk: 'head', label: 'Department Head of Training', as: { name: 'Admin (viewing)', role: 'Department Head of Training', department: 'training', trainerRole: 'head' } });
        return;
      }
      if (targetDeptId === 'student') { handleExitAdminView(); return; } // a student must be picked first
      const card = DEPT_CARDS.find(c => c.id === targetDeptId);
      handleAdminView({ dept: targetDeptId, label: card?.title || targetDeptId });
      return;
    }
    if (isTopDesk(targetDeptId) && !mayOpenTopDesk(targetDeptId, currentUser)) return;
    if (targetDeptId) {
      const matchedCard = DEPT_CARDS.find(c => c.id === targetDeptId) || { id: targetDeptId, title: targetDeptId };
      setSelectedDashboard(matchedCard);
      sessionStorage.setItem('thoughtflows_dashboard', JSON.stringify(matchedCard));
      setIsDashboardOpen(true);
      return;
    }
    setIsDashboardOpen(false);
    setLoginDepartment(currentUser?.department || 'hr');
    setIsLoginOpen(true);
  };

  const handleExploreDepartments = () => {
    const el = document.getElementById('dashboards-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    } else {
      setIsDepartmentsOpen(true);
    }
  };

  if (isRegistrationRoute) {
    return (
      <>
        <GlobalApiLoader />
        <StudentRegistrationPage
          onBack={() => {
            if (window.history?.pushState) {
              window.history.pushState({}, '', '/');
            } else {
              window.location.href = '/';
            }
            setIsRegistrationRoute(false);
          }}
        />
      </>
    );
  }

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#f4fcfb] selection:bg-teal-200 selection:text-teal-950 font-sans flex flex-col justify-between">
      <GlobalApiLoader />
      {/* Background Gradient Mesh matching the exact bright mint aesthetic in screenshot */}
      <div 
        className="fixed inset-0 pointer-events-none z-0"
        style={{
          background: `
            radial-gradient(circle at 20% 25%, rgba(255, 255, 255, 0.95) 0%, rgba(235, 252, 249, 0.8) 40%, transparent 75%),
            radial-gradient(circle at 88% 15%, rgba(175, 241, 234, 0.5) 0%, transparent 55%),
            radial-gradient(circle at 5% 90%, rgba(195, 244, 238, 0.6) 0%, transparent 50%),
            linear-gradient(135deg, #f6fdfc 0%, #ebf9f6 38%, #daf4f0 75%, #c8efe8 100%)
          `
        }}
      />

      {/* Banner Section (Navbar + Hero) */}
      <div 
        id="banner-section"
        className="relative z-20 w-full min-h-screen flex flex-col justify-between bg-no-repeat bg-cover bg-[position:82%_center] lg:bg-[position:right_center]"
        style={{
          backgroundImage: `url('/hero-banner-bg.webp')`,
        }}
      >
        {/* Top Navigation */}
        <Navbar
          onSignInClick={() => {
            if (currentUser) {
              setIsDashboardOpen(true);
            } else {
              setLoginDepartment(currentUser?.department || 'hr');
              setShowLoginDeptSelector(true);
              setIsLoginOpen(true);
            }
          }}
          onHomeClick={() => {
            setIsDepartmentsOpen(false);
            setIsDashboardOpen(false);
            if (adminView) { setAdminView(null); setSelectedDashboard(adminCard()); }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          currentUser={currentUser}
          onSignOut={handleSignOut}
          onSwitchDepartment={handleSwitchDepartment}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />

        {/* Main Hero View */}
        <main className="relative flex-1 flex flex-col justify-between">
          <PortalHero
            onOpenDashboard={handleOpenMyDashboardHero}
            onExploreDepartments={handleExploreDepartments}
            theme={theme}
          />
        </main>
      </div>

      {/* Second Section: Seven Dashboards. One Mission. */}
      <SevenDashboardsSection
        paused={isDashboardOpen}
        onSelectDashboard={handleSelectDashboard}
        currentUser={currentUser}
        theme={theme}
      />

      {/* Footer */}
      <footer className={`relative z-20 py-8 px-6 text-center border-t transition-all ${
        theme === 'clay' 
          ? 'bg-white/70 border-white shadow-[0_-8px_24px_rgba(7,55,52,0.03)] backdrop-blur-md' 
          : 'border-teal-500/15 bg-white/40 backdrop-blur-sm'
      } mt-12`}>
        <div className="max-w-[1360px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-[11px] font-semibold tracking-[0.25em] text-[#6b9691] uppercase select-none">
            PEOPLE &nbsp;&nbsp;|&nbsp;&nbsp; PROCESS &nbsp;&nbsp;|&nbsp;&nbsp; POSSIBILITIES
          </p>
          <p className="text-xs text-[#557b77]">
            Thoughtflows Medical Coding Academy • Internal Operations & ERP
          </p>
        </div>
      </footer>

      {/* Selected Staff Quick Drawer / Toast */}
      {selectedStaff && (
        <div className="fixed bottom-6 left-6 z-40 p-4 rounded-xl bg-slate-900/90 border border-teal-500/40 backdrop-blur-md shadow-2xl flex items-center gap-3 animate-fadeIn text-white">
          <div className="w-10 h-10 rounded-full bg-teal-500/30 border border-teal-400/50 flex items-center justify-center font-bold text-teal-200">
            {selectedStaff.initials}
          </div>
          <div>
            <div className="text-sm font-bold text-white">{selectedStaff.name}</div>
            <div className="text-xs text-teal-300">{selectedStaff.dept}</div>
          </div>
          <button
            onClick={() => setSelectedStaff(null)}
            className="ml-4 text-xs text-slate-400 hover:text-white px-2 py-1 rounded bg-white/5 hover:bg-white/10"
          >
            ✕
          </button>
        </div>
      )}

      {backHint && isDashboardOpen && (
        <div role="status" className="fixed bottom-24 left-1/2 z-[300] w-max max-w-[90vw] -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-2xl">Press Back again to leave ThoughtFlows</div>
      )}

      {/* Modals */}
      <DepartmentsModal
        isOpen={isDepartmentsOpen}
        onClose={() => setIsDepartmentsOpen(false)}
        theme={theme}
      />

      <DashboardModal
        isOpen={isDashboardOpen}
        onClose={adminView ? handleExitAdminView : handleSignOut}
        selectedDashboard={selectedDashboard}
        currentUser={currentUser}
        onSwitchDepartment={handleSwitchDepartment}
        onSignOut={adminView ? handleExitAdminView : handleSignOut}
        adminView={adminView}
        onExitAdminView={handleExitAdminView}
        onAdminView={handleAdminView}
        onTrainerLogout={() => setCurrentUser(null)}
        onHrAuth={(user, role) => {
          setCurrentUser(user || null);
          setHrRole(role || null);
        }}
        onHrRoleChange={(role) => setHrRole(role || null)}
        theme={theme}
      />

      <LoginModal
        isOpen={isLoginOpen}
        onClose={() => setIsLoginOpen(false)}
        initialDepartment={loginDepartment}
        showDepartmentSelector={showLoginDeptSelector}
        onLoginSuccess={handleLoginSuccess}
        theme={theme}
      />

      {/* HR, Trainer and Student dashboards only (not when Admin is viewing one) */}
      <ScreenGuard active={Boolean(isDashboardOpen && !adminView && ['hr', 'training', 'student'].includes(selectedDashboard?.id || currentUser?.department))} />

      {/* Admin "View Dashboards" bar — always visible while Admin is viewing another dashboard */}
      {adminView && isDashboardOpen && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[80] flex items-center gap-2 sm:gap-3 pl-3 pr-1.5 py-1.5 rounded-full bg-slate-900/95 text-white shadow-2xl border border-indigo-400/40 backdrop-blur-md max-w-[94vw]">
          <Eye className="w-4 h-4 text-indigo-300 shrink-0" />
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-200 hidden sm:inline">{adminView.home === 'founders' ? 'Founder view' : 'Admin view'}</span>
          <span className="text-xs font-bold truncate max-w-[42vw] sm:max-w-[360px]" title={adminView.label}>{adminView.label}</span>
          <button
            type="button"
            onClick={handleExitAdminView}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {adminView.home === 'founders' && adminView.prev?.dept !== 'admin' ? 'Back to Leadership Hub' : 'Back to Admin'}
          </button>
        </div>
      )}

      {/* 🔔 Corner popups for every new notification — HR, Training, Student Portal, CCCP, Marketing */}
      {currentUser && isDashboardOpen && !adminView && (
        <NotificationPopups key={currentUser.email || currentUser.name || 'me'} userKey={String(currentUser.email || currentUser.name || '').toLowerCase()} />
      )}

      {/* 📅 Events & placement drives — each new upcoming event pops up once (students and staff) */}
      {currentUser && isDashboardOpen && !adminView && (
        <EventsPopup
          key={`events-${currentUser.email || currentUser.name || 'me'}`}
          userKey={String(currentUser.email || currentUser.studentId || currentUser.name || '').toLowerCase()}
          isStudent={String(currentUser.department || '').toLowerCase() === 'student'}
        />
      )}

      {/* 💬 Team Chat — founders ⇄ employees, on every staff dashboard (never for students) */}
      {currentUser && isDashboardOpen && !adminView && String(currentUser.department || '').toLowerCase() !== 'student' && !currentUser.studentId && (
        <StaffChatWidget key={`chat-${currentUser.email || currentUser.name || 'me'}`} />
      )}

      {/* 🏆 Topper of the Day popup — every HR dashboard (HR, TL, Branch Head, Business Lead, HR Head), once per topper per day */}
      {currentUser && isDashboardOpen && (selectedDashboard?.id || selectedDashboard) === 'hr' && (
        <HrTopperPopup currentUser={currentUser} />
      )}

      {/* Course Catalog — every HR portal desk (HR, TL, Branch Head, Business Lead, HR Head) */}
      <CourseCatalogWidget
        hidden={
          !currentUser ||
          !isDashboardOpen ||
          (selectedDashboard?.id !== 'hr' && selectedDashboard !== 'hr')
        }
      />
    </div>
  );
}

