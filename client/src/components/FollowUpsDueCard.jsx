import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Phone } from 'lucide-react';
import { getFollowUpsDue, onDataUpdate } from '../services/api';

// HR Home: the follow-ups dated today that are still pending, and the overdue ones.
// One leaves the list when it gets a new date or is marked done.
const FIRST = 6;
const dayLabel = (ymd) => {
  const d = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

export default function FollowUpsDueCard({ onOpenLead, onViewAll, hideWhenNone = false }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState('today');
  const [all, setAll] = useState(false);

  const load = useCallback(() => getFollowUpsDue()
    .then((r) => { setData(r); setFailed(false); })
    .catch(() => setFailed(true)), []);
  useEffect(() => {
    load();
    let wait = null;
    const off = onDataUpdate((e) => {
      if (!['leads', 'calls', 'students'].includes(e)) return;
      clearTimeout(wait);
      wait = setTimeout(load, 500);
    });
    const t = setInterval(() => { if (!document.hidden) load(); }, 120000);
    return () => { off(); clearTimeout(wait); clearInterval(t); };
  }, [load]);

  if (!data) {
    if (hideWhenNone || !failed) return null;
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-4 text-xs text-slate-600">
        Could not load today&apos;s follow-ups. <button type="button" onClick={load} className="font-bold text-[#0e6977] underline cursor-pointer">Try again</button>
      </div>
    );
  }
  const total = { today: data.todayCount || 0, overdue: data.overdueCount || 0 };
  if (hideWhenNone && !total.today && !total.overdue) return null;
  const list = data[tab] || [];
  const shown = all ? list : list.slice(0, FIRST);

  return (
    <section className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs text-left" aria-label="Pending follow-ups">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <h3 className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-slate-900">
          <CalendarClock className="w-5 h-5 text-[#0e6977]" /> Pending follow-ups
        </h3>
        <div className="flex items-center gap-1.5">
          {[['today', 'Today'], ['overdue', 'Overdue']].map(([k, label]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setAll(false); }}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${tab === k ? (k === 'overdue' ? 'bg-rose-600 text-white' : 'bg-[#0e6977] text-white') : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
              {label} ({total[k]})
            </button>
          ))}
          <button type="button" onClick={onViewAll} className="px-2 py-1 text-xs font-bold text-[#0e6977] hover:underline cursor-pointer">View all</button>
        </div>
      </div>
      {!list.length ? (
        <p className="pt-4 text-xs text-slate-500">{tab === 'today' ? 'No follow-ups pending for today.' : 'No overdue follow-ups.'}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {shown.map((l) => (
            <li key={l._id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 truncate">
                  {l.fullName}
                  <span className={`ml-2 font-semibold ${tab === 'overdue' ? 'text-rose-700' : 'text-amber-700'}`}>
                    {tab === 'overdue' ? dayLabel(l.followUpDate) : l.followUpTime || 'Today'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  <Phone className="inline w-3 h-3 mr-1" />{[l.phone, l.course, l.followUpNote || l.notes].filter(Boolean).join(' · ')}
                </div>
              </div>
              <button type="button" onClick={() => onOpenLead(l)}
                className="shrink-0 px-3 py-1.5 rounded-lg border border-[#0e6977] text-[#0e6977] hover:bg-[#0e6977] hover:text-white text-[11px] font-bold cursor-pointer">Student Form</button>
            </li>
          ))}
        </ul>
      )}
      {!all && list.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-xs font-bold text-[#0e6977] hover:underline cursor-pointer">Show {list.length - FIRST} more</button>
      )}
      {(all || list.length <= FIRST) && total[tab] > list.length && (
        <p className="mt-2 text-[11px] text-slate-500">Showing {list.length} of {total[tab]}. Open View all for the rest.</p>
      )}
    </section>
  );
}
