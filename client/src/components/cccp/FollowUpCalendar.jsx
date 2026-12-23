import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';

// CCCP → Follow-up Calendar: one month at a time, follow-ups shown as events inside their day.
// A click on an event opens it; a click on the day opens everything planned for that day.

const pad = (n) => String(n).padStart(2, '0');
const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const atDay = (key) => new Date(`${key}T00:00:00`);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const VERTICALS = {
  Campus: { label: 'Campus', dot: 'bg-teal-500', chip: 'bg-teal-50 text-teal-900 border-teal-200' },
  Corporate: { label: 'Corporate', dot: 'bg-blue-500', chip: 'bg-blue-50 text-blue-900 border-blue-200' },
  Cert: { label: 'Certification', dot: 'bg-indigo-500', chip: 'bg-indigo-50 text-indigo-900 border-indigo-200' },
  Placement: { label: 'Placement', dot: 'bg-purple-500', chip: 'bg-purple-50 text-purple-900 border-purple-200' }
};
const styleOf = (v) => VERTICALS[v] || VERTICALS.Placement;
// '14:30' → '2:30 PM'; anything typed another way in older entries is shown as it is
export const timeText = (t) => {
  const m = /^(\d{2}):(\d{2})$/.exec(t || '');
  return m ? `${((+m[1] + 11) % 12) + 1}:${m[2]} ${+m[1] < 12 ? 'AM' : 'PM'}` : t || '';
};
const byTime = (a, b) => String(a.time || '').padStart(5, '0').localeCompare(String(b.time || '').padStart(5, '0'));

export default function FollowUpCalendar({ items, today, emptyText, onAdd, onDone, onEdit, onDelete }) {
  const [month, setMonth] = useState(() => ({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 }));
  const [popup, setPopup] = useState(null); // { day, id } — id: one event, without it the whole day
  const [vertical, setVertical] = useState('');

  const shown = useMemo(() => (vertical ? items.filter((f) => (f.vertical || 'Placement') === vertical) : items), [items, vertical]);
  const byDay = useMemo(() => {
    const map = new Map();
    shown.forEach((f) => { if (f.date) map.set(f.date, [...(map.get(f.date) || []), f]); });
    map.forEach((list) => list.sort((a, b) => (a.status === 'Done') - (b.status === 'Done') || byTime(a, b)));
    return map;
  }, [shown]);
  const undated = shown.filter((f) => !f.date);

  // Whole weeks, Monday first, that cover the month
  const cells = useMemo(() => {
    const lead = (new Date(month.y, month.m, 1).getDay() + 6) % 7;
    const last = new Date(month.y, month.m + 1, 0).getDate();
    return Array.from({ length: Math.ceil((lead + last) / 7) * 7 }, (_, i) => {
      const d = new Date(month.y, month.m, i - lead + 1);
      return { key: keyOf(d.getFullYear(), d.getMonth(), d.getDate()), n: d.getDate(), inMonth: d.getMonth() === month.m };
    });
  }, [month]);
  const monthKey = `${month.y}-${pad(month.m + 1)}`;
  const inMonth = [...byDay].filter(([k]) => k.startsWith(monthKey)).reduce((n, [, l]) => n + l.length, 0);
  // Empty month: offer the closest day that has something
  const nearest = useMemo(() => {
    if (inMonth || !byDay.size) return '';
    const mid = new Date(month.y, month.m, 15).getTime();
    return [...byDay.keys()].sort((a, b) => Math.abs(atDay(a) - mid) - Math.abs(atDay(b) - mid))[0];
  }, [byDay, inMonth, month]);

  const move = (step) => { const d = new Date(month.y, month.m + step, 1); setMonth({ y: d.getFullYear(), m: d.getMonth() }); };
  const goTo = (key) => setMonth({ y: +key.slice(0, 4), m: +key.slice(5, 7) - 1 });
  const idOf = (f) => f._id || f.id;
  const isLate = (f) => f.status !== 'Done' && f.date && f.date < today;
  const dayList = popup ? byDay.get(popup.day) || [] : [];
  const list = popup?.id ? dayList.filter((f) => idOf(f) === popup.id) : dayList;
  // The opened event was deleted or moved to another day
  const gone = Boolean(popup?.id) && !list.length;
  useEffect(() => { if (gone) setPopup(null); }, [gone]);
  useEffect(() => {
    if (!popup) return undefined;
    // Escape closes the edit / delete window on top first
    const esc = (e) => { if (e.key === 'Escape' && document.querySelectorAll('[role="dialog"]').length === 1) setPopup(null); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [popup]);
  const navBtn = 'h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50';

  const Row = ({ f }) => (
    <li className="px-4 py-3">
      <div className="flex items-start gap-2.5">
        <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${styleOf(f.vertical).dot}`} />
        <div className="min-w-0 flex-1">
          <div className={`text-sm font-bold break-words ${f.status === 'Done' ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{f.action || f.title}</div>
          <div className="text-xs text-slate-600 break-words">{f.who || f.targetName}</div>
          <div className="mt-0.5 text-xs text-slate-500">{[timeText(f.time), styleOf(f.vertical).label].filter(Boolean).join(' · ')}{isLate(f) && <b className="ml-1.5 text-rose-700">Overdue</b>}{f.status === 'Done' && <b className="ml-1.5 text-emerald-700">Done</b>}</div>
          {f.notes && <div className="mt-1 text-xs text-slate-500 break-words">{f.notes}</div>}
        </div>
      </div>
      <div className="mt-2 pl-4 flex items-center gap-1">
        {f.status !== 'Done' && <button type="button" onClick={() => onDone(f)} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"><Check className="w-3.5 h-3.5" />Mark done</button>}
        <button type="button" aria-label={`Edit ${f.action}`} title="Edit" onClick={() => onEdit(f)} className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"><Pencil className="w-4 h-4" /></button>
        <button type="button" aria-label={`Delete ${f.action}`} title="Delete" onClick={() => onDelete(f)} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
      </div>
    </li>
  );

  return (
    <div className="space-y-4">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Previous month" className={navBtn} onClick={() => move(-1)}><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" aria-label="Next month" className={navBtn} onClick={() => move(1)}><ChevronRight className="w-4 h-4" /></button>
            <h3 aria-live="polite" className="ml-1 text-lg font-bold text-slate-900">{new Date(month.y, month.m, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h3>
            <button type="button" onClick={() => goTo(today)} className="ml-1 h-9 px-3 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">Today</button>
          </div>
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
            {[['', { label: 'All', dot: '' }], ...Object.entries(VERTICALS)].map(([k, v]) => (
              <button key={v.label} type="button" aria-pressed={vertical === k} onClick={() => setVertical(k)} className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border text-xs font-semibold ${vertical === k ? 'bg-[#102a45] border-[#102a45] text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400'}`}>{v.dot && <span className={`w-2 h-2 rounded-full ${v.dot}`} />}{v.label}</button>
            ))}
          </div>
        </div>
        {!inMonth && (
          <p className="px-4 py-2 text-xs text-slate-600 bg-slate-50 border-b border-slate-200">
            {emptyText || 'No follow-ups in this month.'}{' '}
            {nearest && <button type="button" onClick={() => goTo(nearest)} className="font-bold text-teal-700 hover:underline">Go to {atDay(nearest).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</button>}
          </p>
        )}
        <div className="overflow-x-auto"><div className="min-w-[760px]">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">{DAYS.map((d) => <div key={d} className="py-2 text-center text-xs font-semibold text-slate-500">{d}</div>)}</div>
          <div className="grid grid-cols-7">
            {cells.map((c, i) => {
              const all = byDay.get(c.key) || [];
              const max = all.length > 4 ? 3 : 4;
              const long = atDay(c.key).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
              return (
                <div key={c.key} onClick={() => setPopup({ day: c.key })}
                  className={`group min-w-0 min-h-[128px] p-1.5 flex flex-col gap-1 cursor-pointer border-slate-200 ${i % 7 < 6 ? 'border-r' : ''} ${i < cells.length - 7 ? 'border-b' : ''} ${c.inMonth ? 'bg-white' : 'bg-slate-50'}`}>
                  <div className="flex items-center justify-between">
                    <button type="button" aria-label={`${long}, ${all.length} follow-up${all.length === 1 ? '' : 's'}`} onClick={(e) => { e.stopPropagation(); setPopup({ day: c.key }); }}
                      className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${c.key === today ? 'bg-[#102a45] text-white' : c.inMonth ? 'text-slate-700 hover:bg-slate-100' : 'text-slate-400 hover:bg-slate-100'}`}>{c.n}</button>
                    <button type="button" aria-label={`Add follow-up on ${long}`} title="Add follow-up" onClick={(e) => { e.stopPropagation(); onAdd(c.key); }}
                      className="p-1 rounded-md text-slate-500 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-slate-100"><Plus className="w-4 h-4" /></button>
                  </div>
                  {all.slice(0, max).map((f) => (
                    <button key={idOf(f)} type="button" onClick={(e) => { e.stopPropagation(); setPopup({ day: c.key, id: idOf(f) }); }}
                      title={[timeText(f.time), f.action || f.title, f.who || f.targetName].filter(Boolean).join(' · ')}
                      className={`w-full min-w-0 text-left rounded-lg border px-2 py-1.5 hover:shadow-sm transition-shadow ${f.status === 'Done' ? 'bg-slate-50 text-slate-500 border-slate-200' : isLate(f) ? 'bg-rose-50 text-rose-900 border-rose-200' : styleOf(f.vertical).chip}`}>
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold"><span className={`w-1.5 h-1.5 rounded-full shrink-0 ${f.status === 'Done' ? 'bg-slate-400' : isLate(f) ? 'bg-rose-500' : styleOf(f.vertical).dot}`} /><span className="truncate">{timeText(f.time) || 'Any time'}</span>{f.status === 'Done' && <Check className="w-3 h-3 ml-auto shrink-0 text-emerald-600" />}</span>
                      <span className={`block text-xs font-bold leading-snug line-clamp-2 break-words ${f.status === 'Done' ? 'line-through' : ''}`}>{f.action || f.title}</span>
                      <span className="block text-[11px] leading-snug truncate opacity-80">{f.who || f.targetName}</span>
                    </button>
                  ))}
                  {all.length > max && <button type="button" onClick={(e) => { e.stopPropagation(); setPopup({ day: c.key }); }} className="self-start px-1.5 py-0.5 rounded-md text-xs font-bold text-slate-700 hover:bg-slate-100">+{all.length - max} more</button>}
                </div>
              );
            })}
          </div>
        </div></div>
      </section>

      <div>
        {undated.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <h3 className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-slate-900">Without a date ({undated.length})</h3>
            <ul className="divide-y divide-slate-100 max-h-72 overflow-y-auto">{undated.map((f) => <Row key={f._id || f.id} f={f} />)}</ul>
          </section>
        )}
      </div>

      {popup && !gone && (
        <div className="fixed inset-0 z-[60] bg-slate-950/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={popup.id ? 'Follow-up' : 'Follow-ups of the day'} onClick={(e) => { if (e.target === e.currentTarget) setPopup(null); }}>
          <div className="bg-white rounded-2xl w-full max-w-md max-h-[85vh] shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="flex items-start justify-between gap-2 px-4 py-3 border-b border-slate-200">
              <div><h3 className="text-base font-bold text-slate-900">{atDay(popup.day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
                {popup.id && dayList.length > 1 ? <button type="button" onClick={() => setPopup({ day: popup.day })} className="text-xs font-bold text-teal-700 hover:underline">See all {dayList.length} of this day</button>
                  : <p className="text-xs text-slate-500">{list.length ? `${list.length} follow-up${list.length === 1 ? '' : 's'}` : 'Nothing planned'}</p>}</div>
              <button type="button" aria-label="Close" onClick={() => setPopup(null)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button>
            </div>
            <ul className="divide-y divide-slate-100 overflow-y-auto">{list.map((f) => <Row key={idOf(f)} f={f} />)}</ul>
            <div className="px-4 py-3 border-t border-slate-200 flex justify-end">
              <button type="button" onClick={() => { const { day } = popup; setPopup(null); onAdd(day); }} className="inline-flex items-center gap-1 h-9 px-3 rounded-lg text-xs font-bold text-white bg-[#102a45] hover:bg-[#1d3d60]"><Plus className="w-3.5 h-3.5" />Add on this day</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
