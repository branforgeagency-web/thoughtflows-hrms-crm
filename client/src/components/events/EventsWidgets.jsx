import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Clock, MapPin, IndianRupee, Phone, Award, X, Building2 } from 'lucide-react';
import { getEventsFeed, toggleCommunityRsvp, onDataUpdate } from '../../services/api';

// Events & placement drives on every dashboard:
//   EventsPopup        — each new upcoming event pops up once per person (poster + details)
//   UpcomingEventsCard — the list for announcement / events sections
// Data: GET /events/feed (students get only events for their course / branch / certification).

export const fmtEventDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '');
const CATEGORY = { placement_drive: 'Placement drive', webinar: 'Webinar', workshop: 'Workshop', event: 'Event' };
const daysLeft = (d) => {
  if (!d) return '';
  const n = Math.round((new Date(`${d}T00:00:00`) - new Date(new Date().toDateString())) / 864e5);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 ? `In ${n} days` : '';
};

export function useEventsFeed() {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => getEventsFeed()
    .then((r) => { setEvents(r?.events || []); setError(''); })
    .catch((e) => {
      setEvents([]);
      const code = e?.response?.status;
      setError(code === 404 ? 'Events could not load — the server has not been updated yet (restart / redeploy the backend).' : (e?.response?.data?.error || e.message || 'Events could not load'));
      console.warn('[events] feed failed:', code, e?.message);
    }), []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 10 * 60 * 1000);
    const unsub = onDataUpdate((e) => { if (e === 'events') load(); });
    return () => { clearInterval(t); unsub && unsub(); };
  }, [load]);
  return [events, load, setEvents, error];
}

function Facts({ e }) {
  const row = 'flex items-center gap-2 text-sm text-slate-700';
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
      <div className={row}><CalendarDays className="w-4 h-4 text-sky-700 shrink-0" /><b>{fmtEventDate(e.date)}</b></div>
      {e.time && <div className={row}><Clock className="w-4 h-4 text-sky-700 shrink-0" />{e.time}</div>}
      {e.venue && <div className={row}><MapPin className="w-4 h-4 text-sky-700 shrink-0" />{e.venue}</div>}
      {e.company && <div className={row}><Building2 className="w-4 h-4 text-sky-700 shrink-0" />{e.company}</div>}
      {e.salary && <div className={row}><IndianRupee className="w-4 h-4 text-sky-700 shrink-0" />{e.salary}</div>}
      {e.eligibility && <div className={row}><Award className="w-4 h-4 text-sky-700 shrink-0" />{e.eligibility}</div>}
      {e.contact && <div className={row}><Phone className="w-4 h-4 text-sky-700 shrink-0" /><a href={`tel:${e.contact.replace(/\s+/g, '')}`} className="font-semibold text-sky-800 hover:underline">{e.contact}</a></div>}
    </div>
  );
}

// Full event view (popup and "View" from the lists)
export function EventModal({ event: e, onClose, isStudent, onRsvp, busy }) {
  if (!e) return null;
  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/70 flex items-center justify-center p-3 sm:p-6" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[92vh] overflow-y-auto relative grid grid-cols-1 md:grid-cols-2" onClick={(x) => x.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-white/90 hover:bg-white shadow grid place-items-center text-slate-600 cursor-pointer"><X className="w-5 h-5" /></button>
        {e.poster ? (
          <img src={e.poster} alt={`${e.title} poster`} className="w-full h-full max-h-[92vh] object-contain bg-slate-100 md:rounded-l-3xl rounded-t-3xl md:rounded-tr-none" />
        ) : (
          <div className="bg-gradient-to-br from-sky-700 to-cyan-500 text-white p-8 flex flex-col justify-end md:rounded-l-3xl rounded-t-3xl md:rounded-tr-none min-h-[200px]">
            <div className="text-xs font-bold uppercase tracking-widest opacity-80">{CATEGORY[e.category] || 'Event'}</div>
            <div className="text-3xl font-black mt-2 leading-tight">{e.title}</div>
          </div>
        )}
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10.5px] font-black uppercase tracking-wider px-2 py-1 rounded-md bg-sky-50 text-sky-800 border border-sky-100">{CATEGORY[e.category] || 'Event'}</span>
            {daysLeft(e.date) && <span className="text-[10.5px] font-black uppercase tracking-wider px-2 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200">{daysLeft(e.date)}</span>}
            {e.certifiedOnly && <span className="text-[10.5px] font-black uppercase tracking-wider px-2 py-1 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">Certified students only</span>}
          </div>
          <h2 className="text-xl font-black text-slate-900 leading-snug">{e.title}</h2>
          <Facts e={e} />
          {e.details && <p className="text-sm text-slate-600 whitespace-pre-line">{e.details}</p>}
          <div className="flex gap-2 pt-1">
            {isStudent && onRsvp && (
              <button type="button" disabled={busy} onClick={() => onRsvp(e)}
                className={`flex-1 py-2.5 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-50 ${e.going ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-sky-700 hover:bg-sky-800 text-white'}`}>
                {e.going ? "✓ You're attending · cancel" : "I'll attend"}
              </button>
            )}
            <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl text-sm font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer">Close</button>
          </div>
          {!isStudent && e.rsvpCount > 0 && <p className="text-xs text-slate-500">{e.rsvpCount} student{e.rsvpCount === 1 ? '' : 's'} attending so far.</p>}
        </div>
      </div>
    </div>
  );
}

// Pops each new upcoming event once per signed-in person (remembered on this device)
export function EventsPopup({ userKey = '', isStudent = false }) {
  const [events, , setEvents] = useEventsFeed();
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState(false);
  const seenKey = `tf_events_seen_${userKey}`;
  const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(seenKey) || '[]')); } catch (_) { return new Set(); } };
  useEffect(() => {
    if (!events || current) return;
    const s = seen();
    const next = events.find((e) => e.showPopup && !s.has(e.id));
    if (next) setCurrent(next);
  }, [events, current]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    if (current) {
      const s = seen(); s.add(current.id);
      try { localStorage.setItem(seenKey, JSON.stringify([...s].slice(-200))); } catch (_) {}
    }
    setCurrent(null);
  };
  const rsvp = async (e) => {
    setBusy(true);
    try {
      const r = await toggleCommunityRsvp(e.id);
      const going = typeof r?.going === 'boolean' ? r.going : !e.going;
      setCurrent((c) => (c ? { ...c, going } : c));
      setEvents((list) => (list || []).map((x) => (x.id === e.id ? { ...x, going } : x)));
    } catch (_) { /* keep */ } finally { setBusy(false); }
  };
  return <EventModal event={current} onClose={close} isStudent={isStudent} onRsvp={rsvp} busy={busy} />;
}

// List for announcement / events sections
export function UpcomingEventsCard({ isStudent = false, title = 'Upcoming events', compact = false }) {
  const [events, , setEvents, error] = useEventsFeed();
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const rsvp = async (e) => {
    setBusy(true);
    try {
      const r = await toggleCommunityRsvp(e.id);
      const going = typeof r?.going === 'boolean' ? r.going : !e.going;
      setOpen((c) => (c ? { ...c, going } : c));
      setEvents((list) => (list || []).map((x) => (x.id === e.id ? { ...x, going } : x)));
    } catch (_) { /* keep */ } finally { setBusy(false); }
  };
  if (!events || (compact && events.length === 0 && !error)) return null;
  return (
    <section className="bg-white rounded-2xl border border-sky-100 p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-3"><CalendarDays className="w-4 h-4 text-sky-700" /><h3 className="text-sm font-extrabold text-slate-900">{title}</h3><span className="text-[11px] text-slate-400">{events.length}</span></div>
      {error ? <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">⚠ {error}</p>
        : events.length === 0 ? <p className="text-xs text-slate-500 py-2">No upcoming events right now.</p> : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {events.map((e) => (
            <button key={e.id} type="button" onClick={() => setOpen(e)} className="text-left rounded-xl border border-slate-200 hover:border-sky-400 hover:shadow-sm overflow-hidden bg-white cursor-pointer flex">
              {e.poster
                ? <img src={e.poster} alt="" className="w-24 h-28 object-cover bg-slate-100 shrink-0" />
                : <span className="w-24 h-28 shrink-0 bg-gradient-to-br from-sky-700 to-cyan-500 text-white grid place-items-center text-center px-1"><span><span className="block text-2xl font-black leading-none">{e.date ? new Date(`${e.date}T00:00:00`).getDate() : ''}</span><span className="block text-[11px] font-bold uppercase">{e.date ? new Date(`${e.date}T00:00:00`).toLocaleDateString('en-IN', { month: 'short' }) : ''}</span></span></span>}
              <span className="p-3 min-w-0">
                <span className="block text-[10px] font-black uppercase tracking-wider text-sky-700">{CATEGORY[e.category] || 'Event'}{daysLeft(e.date) ? ` · ${daysLeft(e.date)}` : ''}</span>
                <span className="block text-sm font-bold text-slate-900 line-clamp-2">{e.title}</span>
                <span className="block text-[11px] text-slate-500 mt-0.5">{fmtEventDate(e.date)}{e.time ? ` · ${e.time}` : ''}</span>
                {e.venue && <span className="block text-[11px] text-slate-500 truncate">📍 {e.venue}</span>}
                {isStudent && e.going && <span className="block text-[10.5px] font-bold text-emerald-700 mt-0.5">✓ You're attending</span>}
              </span>
            </button>
          ))}
        </div>
      )}
      <EventModal event={open} onClose={() => setOpen(null)} isStudent={isStudent} onRsvp={rsvp} busy={busy} />
    </section>
  );
}
