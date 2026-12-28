import React from 'react';
import {
  Home, PlayCircle, Users, BookOpen, User, Presentation, CalendarDays, ClipboardCheck, Star, UserPlus, BarChart3, GraduationCap,
  MessageSquare, Mic, Trophy, ListChecks, FolderOpen, FileQuestion, Network, Briefcase, Wallet, Send, Clock, TrendingUp, Megaphone, Settings
} from 'lucide-react';

// Sidebar menu of every trainer dashboard (Trainer, Part-time, Team Lead, Manager, Head):
// Home, Classes, Students, Teaching, Me. The open section shows its pages below it.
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
  return (
    <nav aria-label="Trainer menu" className="flex-1 overflow-y-auto px-3 py-2 space-y-1 text-[13.5px]">
      {sections.map((sec) => {
        const items = sec.items.filter((it) => !it.hidden);
        if (!items.length) return null;
        const Icon = sec.icon;
        const open = items.some((it) => it.id === current);
        const single = items.length === 1;
        const waiting = items.reduce((n, it) => n + (Number(it.alert) || 0), 0);
        return (
          <div key={sec.key}>
            <button
              type="button"
              aria-current={open && single ? 'page' : undefined}
              aria-expanded={single ? undefined : open}
              onClick={() => onSelect(items[0].id, { section: !single })}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-semibold text-left transition-colors cursor-pointer ${
                open ? 'bg-[#00897b] text-white shadow-md shadow-[#00897b]/30' : 'text-[#92afb4] hover:text-white hover:bg-[#152a36]'
              }`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" /><span className="truncate">{sec.label}</span>
              {(!open || single) && <Badge n={waiting} on={open} />}
            </button>
            {open && !single && (
              <div className="mt-1 mb-2 space-y-0.5">
                {items.map((it) => {
                  const active = it.id === current;
                  const ItemIcon = it.icon;
                  return (
                    <button key={it.id} type="button" aria-current={active ? 'page' : undefined} onClick={() => onSelect(it.id, {})}
                      className={`w-full flex items-center gap-2.5 pl-7 pr-3 py-2 rounded-xl font-semibold text-left transition-colors cursor-pointer ${active ? 'trainer-subnav-on' : 'text-[#92afb4] hover:text-white hover:bg-[#152a36]'}`}>
                      <ItemIcon className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="truncate">{it.label}</span><Badge n={Number(it.alert) || 0} />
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
