import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, ChevronDown, Clock, X } from 'lucide-react';
import { getMySyllabusMap, onDataUpdateSoon } from '../../services/api';
import SyllabusSections, { DayTag, groupModules } from './SyllabusSections';

// Student Portal → My Syllabus: every topic of the course, section by section, with this student's
// own status. "Covered" is the same record the dashboard % uses; missed / in progress come from
// the class dates and attendance.
const STATUS = {
  covered: { label: 'Covered', text: 'text-emerald-700', mark: 'bg-emerald-600 text-white', Icon: Check },
  missed: { label: 'Missed', text: 'text-rose-700', mark: 'bg-rose-600 text-white', Icon: X },
  progress: { label: 'In progress', text: 'text-sky-700', mark: 'bg-sky-600 text-white', Icon: Clock },
  upcoming: { label: 'Not started', text: 'text-slate-500', mark: 'border-2 border-slate-300 bg-white', Icon: null }
};
const day = (d) => { if (!d) return ''; const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };

export default function MySyllabus({ modules = [], pct = 0, course = '', batch = '', trainerName = '', go }) {
  const [map, setMap] = useState(null);
  const [filter, setFilter] = useState('all');
  const [openTopics, setOpenTopics] = useState({});
  useEffect(() => {
    let alive = true;
    const load = () => getMySyllabusMap().then((d) => { if (alive) setMap(d); }).catch(() => {});
    load();
    const off = onDataUpdateSoon(load);
    return () => { alive = false; if (typeof off === 'function') off(); };
  }, []);

  const rows = useMemo(() => modules.map((m) => {
    const cell = map?.cells?.[m.name] || {};
    let status = 'upcoming';
    let note = '';
    if (m.done) {
      status = 'covered';
      note = day(m.doneAt || cell.date);
    } else if (cell.status === 'missed') {
      status = 'missed';
      note = 'You were absent. Ask your trainer for a recovery class.';
    } else if (cell.waiting) {
      status = 'progress';
      note = 'Taught in class. It is completed here once you are marked present.';
    } else if (m.batchDone) {
      status = 'missed';
      note = 'Taught in class but not marked for you. Ask your trainer.';
    } else if (cell.status === 'in_progress') {
      status = 'progress';
    }
    return { ...m, status, note, revise: Boolean(cell.revision) };
  }), [modules, map]);

  if (!modules.length) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-2xl font-montserrat">
        <BookOpen className="w-8 h-8 text-teal-600 mx-auto" />
        <h3 className="text-base font-bold text-slate-900 mt-3">Your syllabus is not published yet</h3>
        <p className="text-sm text-slate-600 mt-1">{course ? `It will appear here as soon as the training team publishes the ${course} syllabus.` : 'It will appear here as soon as the training team publishes it for your course.'}</p>
      </div>
    );
  }

  const count = (s) => rows.filter((r) => r.status === s).length;
  const covered = count('covered');
  const next = rows.find((r) => r.status === 'progress') || rows.find((r) => r.status === 'upcoming');
  const all = groupModules(rows.map((r) => r.name));
  const groups = filter === 'all' ? all : all.map((g) => ({ ...g, items: g.items.filter((i) => rows[i.index].status === filter) })).filter((g) => g.items.length);
  const nextSection = next ? all.find((g) => g.items.some((i) => i.name === next.name))?.section : '';

  return (
    <div className="space-y-5 pb-12 max-w-5xl font-montserrat">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{course || 'My course'}</h2>
            <p className="text-sm text-slate-600 mt-0.5">{[batch && batch !== course && batch, trainerName && `Trainer: ${trainerName}`].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="text-right">
            <div className="text-3xl font-extrabold text-slate-900 st-tabular">{pct}%</div>
            <div className="text-sm text-slate-600">{covered} of {rows.length} topics covered</div>
          </div>
        </div>
        <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden mt-4"><div className="h-full rounded-full bg-[#0d9488]" style={{ width: `${Math.min(100, pct)}%` }} /></div>
        {next && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 bg-teal-50 border border-teal-100 rounded-xl px-4 py-3">
            <div className="min-w-0"><div className="text-xs font-semibold text-teal-800">{next.status === 'progress' ? 'In progress now' : 'Next topic'}</div><div className="text-sm font-bold text-slate-900">{next.name}</div></div>
            {go && <button type="button" onClick={() => go('schedule')} className="px-3.5 py-2 rounded-lg bg-white border border-teal-200 text-teal-800 text-xs font-bold hover:bg-teal-100 cursor-pointer">See class schedule</button>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Show topics by status">
        {[['all', 'All topics', rows.length], ...Object.entries(STATUS).map(([k, v]) => [k, v.label, count(k)])].filter(([k, , n]) => k === 'all' || k === filter || n > 0).map(([k, label, n]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={`px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer ${filter === k ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'}`}>
            {label} <span className={filter === k ? 'text-slate-300' : 'text-slate-500'}>{n}</span>
          </button>
        ))}
      </div>

      {!groups.length && <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600 text-center">No topics here right now.</div>}
      <SyllabusSections
        key={`${filter}-${nextSection}`}
        groups={groups}
        openFirst={filter === 'all' ? nextSection : ''}
        forceOpen={filter === 'missed' || filter === 'progress'}
        isDone={filter === 'all' ? (i) => rows[i.index].status === 'covered' : undefined}
        columns={filter !== 'missed'}
        renderItem={(item) => {
          const r = rows[item.index];
          const s = STATUS[r.status];
          const topics = Array.isArray(r.topics) ? r.topics : [];
          const doneTopicSet = new Set((r.completedTopics || []).map((t) => String(t?.name || t || '').trim().toLowerCase()));
          const topicsOpen = Boolean(openTopics[r.name]);
          return (
            <div className="py-2.5">
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 w-5 h-5 rounded-full shrink-0 flex items-center justify-center ${s.mark}`}>{s.Icon && <s.Icon className="w-3 h-3" strokeWidth={3} />}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 leading-snug">{item.title}</div>
                  <DayTag m={r} />
                  <div className={`text-xs mt-0.5 ${s.text}`}>{s.label}{r.note ? (r.status === 'covered' ? ` on ${r.note}` : `. ${r.note}`) : ''}</div>
                  {r.revise && <div className="text-xs mt-0.5 text-amber-700">Revise this topic: your test score was low</div>}
                  {topics.length > 0 && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        aria-expanded={topicsOpen}
                        onClick={() => setOpenTopics((prev) => ({ ...prev, [r.name]: !prev[r.name] }))}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-200 text-xs font-semibold text-slate-700 hover:text-teal-800 cursor-pointer transition-colors"
                      >
                        <span>{topics.length} {topics.length === 1 ? 'topic' : 'topics'}</span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${topicsOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {topicsOpen && (
                        <ul className="mt-2 pl-2 border-l-2 border-teal-200 space-y-1">
                          {topics.map((tp, ti) => {
                            const tpDone = r.status === 'covered' || doneTopicSet.has(String(tp).trim().toLowerCase());
                            return (
                              <li key={ti} className="flex items-center gap-2 text-xs py-0.5">
                                <span className={`w-3.5 h-3.5 rounded-full shrink-0 flex items-center justify-center ${tpDone ? 'bg-emerald-600 text-white' : 'border border-slate-300 bg-white'}`}>
                                  {tpDone && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                                </span>
                                <span className={tpDone ? 'text-slate-700 font-medium' : 'text-slate-600'}>{tp}</span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        }}
      />
    </div>
  );
}
