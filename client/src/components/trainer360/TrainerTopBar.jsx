import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, MapPin, ChevronDown, MessageCircle, Inbox, Zap, Video, CalendarPlus, Plus, Ticket,
  HelpCircle, FileText, Moon, Sun, User, LogOut, ArrowLeft, GraduationCap, Layers, BookOpen, LayoutGrid
} from 'lucide-react';
import { getStaffChatUnread, getStudentRequests, getTrainerClassRequests, onDataUpdate } from '../../services/api';

// Trainer dashboard top bar pieces: global search, clock, branch, Team Chat, inbox,
// quick actions, dark mode and the avatar menu. Navigation goes through onOpen(nav).

const useOutside = (ref, onOut) => {
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onOut(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [ref, onOut]);
};
const iconBtn = 'relative w-10 h-10 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer shrink-0';
export const Badge = ({ n }) => (n > 0 ? <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center">{n > 99 ? '99+' : n}</span> : null);

// ---- Search: students, batches, PPTs & materials, screens ---------------------
export function TrainerGlobalSearch({ students = [], batches = [], materials = [], screens = [], onOpen, onStudent }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false));
  useEffect(() => {
    const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.querySelector('input')?.focus(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const term = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (term.length < 2) return [];
    const hit = (...v) => v.some((x) => String(x || '').toLowerCase().includes(term));
    return [
      ...screens.filter((s) => hit(s.label)).slice(0, 5).map((s) => ({ key: `s-${s.id}`, group: 'Screens', icon: LayoutGrid, title: s.label, sub: 'Open section', go: () => onOpen(s.id) })),
      ...students.filter((s) => hit(s.name, s.studentId, s.batchName, s.phone)).slice(0, 6).map((s) => ({ key: `st-${s._id || s.studentId}`, group: 'Students', icon: GraduationCap, title: s.name, sub: [s.studentId, s.batchName || s.course].filter(Boolean).join(' · '), go: () => (onStudent ? onStudent(s) : onOpen('students')) })),
      ...batches.filter((b) => hit(b.name, b.course)).slice(0, 5).map((b) => ({ key: `b-${b.id}`, group: 'Batches', icon: Layers, title: b.name, sub: [b.course, `${(b.students || []).length} students`, b.timing].filter(Boolean).join(' · '), go: () => onOpen('batches') })),
      ...materials.filter((m) => hit(m.title, m.category, m.fileFormat)).slice(0, 5).map((m) => ({ key: `m-${m._id}`, group: 'PPTs & materials', icon: BookOpen, title: m.title, sub: [m.fileFormat, m.category].filter(Boolean).join(' · '), go: () => onOpen('library') }))
    ];
  }, [term, students, batches, materials, screens, onOpen, onStudent]);
  let lastGroup = '';
  return (
    <div ref={ref} className="relative flex-1 min-w-0 max-w-xl">
      <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { results[0].go(); setOpen(false); setQ(''); } if (e.key === 'Escape') setOpen(false); }}
        placeholder="Search students, batches, PPTs, screens…" aria-label="Search"
        className="w-full pl-10 pr-14 py-2.5 rounded-xl bg-slate-100/80 border border-slate-200 text-sm focus:outline-none focus:bg-white focus:border-teal-500" />
      <span className="hidden md:block absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 border border-slate-200 rounded px-1.5 py-0.5">Ctrl K</span>
      {open && term.length >= 2 && (
        <div className="absolute left-0 right-0 mt-2 max-h-[420px] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 py-1">
          {results.length === 0 ? <div className="px-4 py-6 text-center text-xs text-slate-400">Nothing found for “{q}”.</div> : results.map((r) => {
            const head = r.group !== lastGroup ? (lastGroup = r.group) : null;
            const Icon = r.icon;
            return (
              <React.Fragment key={r.key}>
                {head && <div className="px-4 pt-2.5 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400">{head}</div>}
                <button type="button" onClick={() => { r.go(); setOpen(false); setQ(''); }} className="w-full flex items-center gap-3 px-4 py-2 text-left hover:bg-teal-50 cursor-pointer">
                  <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 grid place-items-center shrink-0"><Icon className="w-4 h-4" /></span>
                  <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900 truncate">{r.title}</span>{r.sub && <span className="block text-[11px] text-slate-500 truncate">{r.sub}</span>}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---- Clock ---------------------------------------------------------------------
export function TopClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  return (
    <div className="hidden xl:block text-right leading-tight shrink-0">
      <div className="text-sm font-black text-slate-700 tabular-nums">{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
      <div className="text-[11px] font-semibold text-slate-400">{now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</div>
    </div>
  );
}

// ---- Branch: my branch + where my students study --------------------------------
export function BranchPill({ branch, students = [] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false));
  const counts = useMemo(() => {
    const m = new Map();
    students.forEach((s) => { const b = String(s.branch || s.location || '').trim() || 'Not set'; m.set(b, (m.get(b) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [students]);
  return (
    <div ref={ref} className="relative hidden lg:block shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} className="h-10 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-sm font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer">
        <MapPin className="w-4 h-4 text-teal-700" /><span className="max-w-[140px] truncate">{branch || 'Branch'}</span><ChevronDown className="w-3.5 h-3.5 text-slate-400" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 p-2">
          <div className="px-2 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">Your branch</div>
          <div className="px-2 py-1.5 text-sm font-bold text-slate-900">{branch || 'Not set'}</div>
          {counts.length > 0 && <div className="px-2 pt-2.5 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 border-t border-slate-100 mt-1">Your students by branch</div>}
          {counts.map(([b, n]) => (
            <div key={b} className="flex justify-between px-2 py-1.5 text-xs"><span className="text-slate-700">{b}</span><b className="text-slate-900">{n}</b></div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- Team Chat (opens the Messages panel) ----------------------------------------
export function ChatButton() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const poll = () => { if (!document.hidden) getStaffChatUnread().then((r) => setN(r?.unread || 0)).catch(() => {}); };
    poll();
    const t = setInterval(poll, 30000);
    return () => clearInterval(t);
  }, []);
  return (
    <button type="button" title="Team Chat" className={iconBtn} onClick={() => window.dispatchEvent(new CustomEvent('tf-open-team-chat'))}>
      <MessageCircle className="w-4 h-4" /><Badge n={n} />
    </button>
  );
}

// ---- Inbox: open student requests + class-join requests ----------------------------
export function InboxButton({ trainerId, onOpen }) {
  const [counts, setCounts] = useState({ requests: 0, joins: 0 });
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false));
  useEffect(() => {
    if (!trainerId) return undefined;
    const load = async () => {
      if (document.hidden) return;
      const [r, j] = await Promise.allSettled([getStudentRequests({ audience: 'trainer', trainerId }), getTrainerClassRequests({ status: 'pending' })]);
      setCounts({
        requests: r.status === 'fulfilled' ? (Array.isArray(r.value) ? r.value : r.value?.requests || []).filter((x) => x.status === 'Open').length : 0,
        joins: j.status === 'fulfilled' ? (Array.isArray(j.value) ? j.value : []).filter((x) => x.status === 'pending').length : 0
      });
    };
    load();
    const t = setInterval(load, 60000);
    const unsub = onDataUpdate((e) => { if (['requests', 'class_requests', 'student_requests'].includes(e)) load(); });
    return () => { clearInterval(t); unsub && unsub(); };
  }, [trainerId]);
  const total = counts.requests + counts.joins;
  const go = (nav) => { setOpen(false); onOpen(nav); };
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" title="Inbox — student requests" className={iconBtn} onClick={() => setOpen((v) => !v)}><Inbox className="w-4 h-4" /><Badge n={total} /></button>
      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 py-2">
          <div className="px-4 py-1.5 text-xs font-extrabold text-slate-900">Inbox</div>
          <button type="button" onClick={() => go('student_desk')} className="w-full flex justify-between items-center px-4 py-2.5 hover:bg-slate-50 text-left cursor-pointer"><span className="text-sm text-slate-700">Student submissions & requests</span><b className="text-sm text-slate-900">{counts.requests}</b></button>
          <button type="button" onClick={() => go('session_room')} className="w-full flex justify-between items-center px-4 py-2.5 hover:bg-slate-50 text-left cursor-pointer"><span className="text-sm text-slate-700">Requests to join your class</span><b className="text-sm text-slate-900">{counts.joins}</b></button>
        </div>
      )}
    </div>
  );
}

// ---- Quick actions -------------------------------------------------------------------
export function QuickActions({ onOpen, onAnswerOldestDoubt }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false));
  const items = [
    [Video, 'Start next class', () => onOpen('session_room')],
    [CalendarPlus, 'Schedule a class', () => onOpen('my_calendar')],
    [Plus, 'Add a task to today', () => onOpen('utilization')],
    [Ticket, 'Raise an issue ticket', () => onOpen('trainer_requests')],
    [HelpCircle, 'Answer oldest doubt', () => (onAnswerOldestDoubt ? onAnswerOldestDoubt() : onOpen('doubts'))],
    [FileText, 'Open EOD report', () => onOpen('trainer_eod')]
  ];
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)}
        className={`h-10 px-3.5 rounded-xl border-2 text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer ${open ? 'border-teal-700 bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'}`}>
        <Zap className="w-4 h-4" /><span className="hidden sm:inline">Quick</span>
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 p-2">
          <div className="px-3 py-2 text-sm font-extrabold text-slate-900">Quick actions</div>
          {items.map(([Icon, label, fn]) => (
            <button key={label} type="button" onClick={() => { setOpen(false); fn(); }} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-teal-50 text-left text-sm font-semibold text-slate-800 cursor-pointer border-b border-slate-50 last:border-0">
              <Icon className="w-4 h-4 text-slate-700" />{label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- Dark mode (trainer dashboard only, remembered on this device) ---------------------
const DARK_KEY = 'tf_trainer_dark';
const DARK_CSS = `
.tf-trainer-dark { filter: invert(0.92) hue-rotate(180deg); background: #fff; }
.tf-trainer-dark img, .tf-trainer-dark video, .tf-trainer-dark canvas, .tf-trainer-dark iframe, .tf-trainer-dark .lk-room-container { filter: invert(1) hue-rotate(180deg); }
`;
export function useTrainerDarkMode() {
  const [dark, setDark] = useState(() => { try { return localStorage.getItem(DARK_KEY) === '1'; } catch (_) { return false; } });
  useEffect(() => {
    if (!document.getElementById('tf-trainer-dark-css')) {
      const s = document.createElement('style'); s.id = 'tf-trainer-dark-css'; s.textContent = DARK_CSS; document.head.appendChild(s);
    }
    try { localStorage.setItem(DARK_KEY, dark ? '1' : '0'); } catch (_) {}
  }, [dark]);
  return [dark, setDark];
}
export function DarkToggle({ dark, setDark }) {
  return (
    <button type="button" title={dark ? 'Light mode' : 'Dark mode'} className={iconBtn} onClick={() => setDark((v) => !v)}>
      {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}

// ---- Avatar menu ----------------------------------------------------------------------
export function AvatarMenu({ name, sub, onProfile, onBackToRoles, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false));
  const initials = String(name || 'T').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const item = 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-50 text-left text-sm font-semibold cursor-pointer';
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} title={name} className="w-10 h-10 rounded-full bg-[#0f5d6b] text-white text-sm font-black flex items-center justify-center border-2 border-white shadow cursor-pointer">{initials}</button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 p-2">
          <div className="px-3 py-2 border-b border-slate-100 mb-1"><div className="text-sm font-extrabold text-slate-900 truncate">{name}</div>{sub && <div className="text-[11px] text-slate-500 truncate">{sub}</div>}</div>
          {onProfile && <button type="button" className={`${item} text-slate-800`} onClick={() => { setOpen(false); onProfile(); }}><User className="w-4 h-4" />My Profile</button>}
          {onBackToRoles && <button type="button" className={`${item} text-slate-800`} onClick={() => { setOpen(false); onBackToRoles(); }}><ArrowLeft className="w-4 h-4" />Trainer Roles</button>}
          <button type="button" className={`${item} text-rose-600`} onClick={() => { setOpen(false); onLogout(); }}><LogOut className="w-4 h-4" />Logout</button>
        </div>
      )}
    </div>
  );
}
