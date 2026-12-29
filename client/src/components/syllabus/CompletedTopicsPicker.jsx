import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, ListChecks } from 'lucide-react';
import { getBatchSyllabus } from '../../services/api';

/**
 * Post-class picker for trainers to mark which syllabus topics were completed
 * for the batch during the class that just ended.
 */
export default function CompletedTopicsPicker({ batchName, course = '', sessionTopic = '', selected = [], onChange }) {
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(false);
  const [openMods, setOpenMods] = useState({});

  useEffect(() => {
    if (!batchName) { setModules([]); return undefined; }
    let alive = true;
    setLoading(true);
    getBatchSyllabus(batchName, course)
      .then((res) => {
        if (!alive) return;
        const list = (res?.modules || []).filter((m) => Array.isArray(m.topics) && m.topics.length > 0 && !m.lockedForMe);
        setModules(list);
        // Auto-open the first incomplete module (or any module matching the session topic)
        const normTopic = String(sessionTopic || '').trim().toLowerCase();
        const matchMod = normTopic ? list.find((m) => m.name.toLowerCase().includes(normTopic) || m.topics.some((t) => t.toLowerCase().includes(normTopic))) : null;
        const firstPending = matchMod || list.find((m) => !m.done) || list[0];
        if (firstPending) setOpenMods({ [firstPending.name]: true });
      })
      .catch(() => { if (alive) setModules([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [batchName, course, sessionTopic]);

  if (loading || !modules.length) return null;

  const isSelected = (moduleName, topicName) =>
    selected.some((s) => s.moduleName === moduleName && s.topicName.toLowerCase() === topicName.toLowerCase());

  const toggle = (moduleName, topicName) => {
    if (isSelected(moduleName, topicName)) {
      onChange(selected.filter((s) => !(s.moduleName === moduleName && s.topicName.toLowerCase() === topicName.toLowerCase())));
    } else {
      onChange([...selected, { moduleName, topicName }]);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 font-montserrat">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <ListChecks className="w-4 h-4 text-teal-700" />
          <span>Topics completed in this class</span>
        </div>
        {selected.length > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-teal-700 text-white text-[10px] font-bold">
            {selected.length} selected
          </span>
        )}
      </div>
      <p className="text-[11px] text-slate-600 mb-2.5">
        Tick the topics completed for <b>{batchName}</b> so the batch syllabus tracker updates automatically.
      </p>
      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
        {modules.map((m) => {
          const open = Boolean(openMods[m.name]);
          const doneSet = new Set((m.completedTopics || []).map((t) => String(t?.name || t || '').trim().toLowerCase()));
          const pickedInMod = m.topics.filter((t) => isSelected(m.name, t)).length;
          return (
            <div key={m.name} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenMods((p) => ({ ...p, [m.name]: !p[m.name] }))}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <span className="truncate">{m.name}</span>
                <span className="flex items-center gap-1.5 shrink-0 text-[11px] font-semibold text-slate-500">
                  {pickedInMod > 0 && <span className="text-teal-700 font-bold">+{pickedInMod}</span>}
                  <span>{m.topics.length}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
                </span>
              </button>
              {open && (
                <div className="border-t border-slate-100 px-3 py-2 space-y-1 bg-slate-50/40">
                  {m.topics.map((tp, idx) => {
                    const alreadyDone = m.done || doneSet.has(String(tp).trim().toLowerCase());
                    const checked = isSelected(m.name, tp);
                    return (
                      <label
                        key={idx}
                        className={`flex items-center gap-2 py-1 px-1.5 rounded text-xs ${alreadyDone ? 'opacity-65 cursor-default' : 'hover:bg-white cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          disabled={alreadyDone}
                          checked={alreadyDone || checked}
                          onChange={() => !alreadyDone && toggle(m.name, tp)}
                          className="w-3.5 h-3.5 accent-teal-700 rounded"
                        />
                        <span className={`flex-1 ${alreadyDone ? 'line-through text-slate-500' : 'text-slate-800 font-medium'}`}>{tp}</span>
                        {alreadyDone && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700">
                            <Check className="w-3 h-3" />Done
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
