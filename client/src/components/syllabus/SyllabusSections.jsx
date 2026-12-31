import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

// Syllabus modules are named "Section – Topic" ("Anatomy – Urinary System"). These helpers turn
// the flat list into sections. Shared by Course Syllabus, the trainer's batch tracker and My Syllabus.
const PLAIN = ['All modules', 'Other topics', 'Live Chart Coding', 'Revision & Exams'];

export function groupModules(names) {
  const groups = [];
  let prefixed = 0;
  const add = (section, item) => {
    const g = groups.find((x) => x.section === section);
    if (g) g.items.push(item); else groups.push({ section, items: [item] });
  };
  names.forEach((name, i) => {
    const m = String(name).match(/^(.{2,50}?)\s+[\u2013\u2014]\s+(.+)$/);
    if (m) { prefixed += 1; add(m[1].trim(), { index: i, title: m[2].trim(), name }); }
    else if (/^live chart coding/i.test(name)) add('Live Chart Coding', { index: i, title: name, name });
    else if (/^(mock|practice|final)\b|\b(revision|interview|exam)\b/i.test(name)) add('Revision & Exams', { index: i, title: name, name });
    else add('Other topics', { index: i, title: name, name });
  });
  // Names that do not really form sections: one plain list
  if (!prefixed || groups.length === 1 || groups.length > names.length / 2) {
    return names.length ? [{ section: 'All modules', items: names.map((name, i) => ({ index: i, title: name, name })) }] : [];
  }
  return groups;
}
export const moduleName = (section, title) => (PLAIN.includes(section) ? title.trim() : `${section} \u2013 ${title.trim()}`);

// "Day 12 · 2 hrs" under a module, when its syllabus was made with the Course Master
export const DayTag = ({ m }) => (m?.day ? <div className="text-xs font-semibold text-slate-600 tabular-nums mt-0.5">{m.day}{m.hours ? ` · ${m.hours} hrs` : ''}</div> : null);

// Sections that open and close. Only the section in use starts open, so a 149-module course
// fits on one screen. isDone(item) adds "5 of 19 covered" and a progress bar to each section.
export default function SyllabusSections({ groups, renderItem, isDone, openFirst = '', columns = false, renderFooter, doneWord = 'covered', forceOpen = false }) {
  const [toggled, setToggled] = useState({});
  const startOpen = openFirst || groups[0]?.section;
  const isOpen = (s) => forceOpen || (toggled[s] ?? s === startOpen);
  const allOpen = groups.every((g) => isOpen(g.section));

  return (
    <div className="space-y-2 font-montserrat">
      {groups.length > 1 && !forceOpen && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setToggled(Object.fromEntries(groups.map((g) => [g.section, !allOpen])))}
            className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer">{allOpen ? 'Close all sections' : 'Open all sections'}</button>
        </div>
      )}
      {groups.map((g) => {
        const open = isOpen(g.section);
        const done = isDone ? g.items.filter(isDone).length : 0;
        const full = isDone && done === g.items.length;
        return (
          <div key={g.section} className={`rounded-xl border bg-white ${open ? 'border-teal-200' : 'border-slate-200'}`}>
            <button type="button" aria-expanded={open} disabled={forceOpen} onClick={() => setToggled((t) => ({ ...t, [g.section]: !open }))}
              className="w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer disabled:cursor-default">
              <span className="flex-1 min-w-0 text-sm font-bold text-slate-900">{g.section}</span>
              {isDone ? (
                <>
                  <span className="hidden sm:block w-28 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full bg-teal-600" style={{ width: `${(done / g.items.length) * 100}%` }} /></span>
                  <span className={`text-xs font-semibold whitespace-nowrap ${full ? 'text-emerald-700' : 'text-slate-600'}`}>{done} of {g.items.length} {doneWord}</span>
                </>
              ) : (
                <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">{g.items.length} {g.items.length === 1 ? 'module' : 'modules'}</span>
              )}
              {!forceOpen && <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />}
            </button>
            {open && (
              <div className="border-t border-slate-100 px-4 py-2">
                <ul className={columns ? 'grid grid-cols-1 md:grid-cols-2 gap-x-6' : 'divide-y divide-slate-100'}>
                  {g.items.map((item) => <li key={item.index}>{renderItem(item, g)}</li>)}
                </ul>
                {renderFooter && renderFooter(g)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
