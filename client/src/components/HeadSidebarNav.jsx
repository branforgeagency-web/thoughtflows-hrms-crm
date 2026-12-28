import React, { useEffect, useRef } from 'react';
import {
  Home, PlayCircle, Users, BookOpen, User, Presentation, CalendarDays, ClipboardCheck, Star, UserPlus, BarChart3, GraduationCap,
  MessageSquare, Mic, Trophy, ListChecks, FolderOpen, FileQuestion, Network, Briefcase, Wallet, Send, Clock, TrendingUp, Megaphone, Settings, ChevronDown
} from 'lucide-react';

// Sidebar menu of every trainer dashboard (Trainer, Part-time, Team Lead, Manager, Head):
// Home, Classes, Students, Teaching, Me. The open section shows its pages below it, along a line.
// Only the page you are on is solid blue (colours: styles/trainerTheme.css, "Menu").
export const NAV_ICONS = {
  home: Home, classes: PlayCircle, students: Users, teaching: BookOpen, me: User,
  myClasses: Presentation, allocation: UserPlus, calendar: CalendarDays, attendance: ClipboardCheck, demos: Star,
  results: BarChart3, progress: GraduationCap, doubts: MessageSquare, revision: Mic, success: Trophy,
  syllabus: ListChecks, materials: FolderOpen, tests: FileQuestion, team: Network, managers: Briefcase,
  pay: Wallet, leave: Send, plan: Clock, growth: TrendingUp, meetings: Megaphone, policy: Settings
};

export const navIdsOf = (it) => [it.id, ...(it.tabs || []).map(([id]) => id)];

const Badge = ({ n, on }) => (n > 0
  ? <span className={`ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[10.5px] font-black flex items-center justify-center ${on ? 'bg-white text-[#00695c]' : 'bg-amber-500 text-slate-900'}`}>{n}</span>
  : null);

// sections: [{ key, label, icon, items: [{ id, label, icon, alert?, hidden?, tabs? }] }]
//   alert = things waiting for action, shown on the page and, while closed, on its section
// current: id of the open item · onSelect(id, { section: true }) when a section was opened
export default function HeadSidebarNav({ sections, current, onSelect }) {
  // On a small screen, bring the opened section and its pages into view
  const openRef = useRef(null);
  const openKey = sections.find((sec) => sec.items.some((it) => !it.hidden && it.id === current))?.key;
  useEffect(() => { openRef.current?.scrollIntoView({ block: 'nearest' }); }, [openKey]);
  return (
    <nav aria-label="Trainer menu" className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-1.5 text-[13.5px]">
      {sections.map((sec) => {
        const items = sec.items.filter((it) => !it.hidden);
        if (!items.length) return null;
        const Icon = sec.icon;
        const open = items.some((it) => it.id === current);
        const single = items.length === 1;
        const waiting = items.reduce((n, it) => n + (Number(it.alert) || 0), 0);
        return (
          <div key={sec.key} ref={open ? openRef : undefined}>
            <button
              type="button"
              aria-current={open && single ? 'page' : undefined}
              aria-expanded={single ? undefined : open}
              onClick={() => onSelect(items[0].id, { section: !single })}
              className={`trainer-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-semibold text-left transition-colors cursor-pointer ${
                open ? (single ? 'is-page' : 'is-open') : ''}`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" /><span className="truncate">{sec.label}</span>
              {(!open || single) && <Badge n={waiting} on={open} />}
              {!single && <ChevronDown className={`w-4 h-4 shrink-0 opacity-60 transition-transform ${!open && waiting ? '' : 'ml-auto'} ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}
            </button>
            {open && !single && (
              <div className="trainer-nav-pages mt-1.5 mb-3 ml-[22px] pl-2.5 space-y-1">
                {items.map((it) => {
                  const active = it.id === current;
                  const ItemIcon = it.icon;
                  return (
                    <button key={it.id} type="button" aria-current={active ? 'page' : undefined} onClick={() => onSelect(it.id, {})}
                      className={`trainer-nav-item w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-medium text-left transition-colors cursor-pointer ${active ? 'is-page' : ''}`}>
                      <ItemIcon className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="truncate">{it.label}</span><Badge n={Number(it.alert) || 0} on={active} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
