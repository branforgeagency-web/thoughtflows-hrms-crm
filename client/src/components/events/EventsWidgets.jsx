import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Clock, MapPin, IndianRupee, Phone, Award, X, Building2, ChevronLeft, ChevronRight, Images } from 'lucide-react';
import { getEventsFeed, toggleCommunityRsvp, onDataUpdate } from '../../services/api';

// Events, CPC cleared achievers & office highlights on every dashboard:
//   EventsPopup        — each new upcoming event pops up once per person (poster + details)
//   UpcomingEventsCard — interactive picture slider for announcements / home / community
// Data: GET /events/feed (students get only posts for their course / branch / certification).

export const fmtEventDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fmtEventRange = (d, end) => (d && end ? `${new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${new Date(`${end}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : fmtEventDate(d));
const CATEGORY = {
  cpc_cleared: 'CPC Cleared',
  placement_post: 'Placement Post',
  placement_drive: 'Job Drive',
  event: 'Event',
  office_highlight: 'Activity / Office',
  webinar: 'Webinar',
  workshop: 'Workshop'
};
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
      {e.date && <div className={row}><CalendarDays className="w-4 h-4 text-sky-700 shrink-0" /><b>{fmtEventRange(e.date, e.endDate)}</b></div>}
      {e.time && <div className={row}><Clock className="w-4 h-4 text-sky-700 shrink-0" />{e.time}</div>}
      {e.venue && <div className={row}><MapPin className="w-4 h-4 text-sky-700 shrink-0" />{e.venue}</div>}
      {e.company && <div className={row}><Building2 className="w-4 h-4 text-sky-700 shrink-0" />{e.company}</div>}
      {e.salary && <div className={row}><IndianRupee className="w-4 h-4 text-sky-700 shrink-0" />{e.salary}</div>}
      {e.eligibility && <div className={row}><Award className="w-4 h-4 text-sky-700 shrink-0" />{e.eligibility}</div>}
      {e.contact && <div className={row}><Phone className="w-4 h-4 text-sky-700 shrink-0" /><a href={`tel:${e.contact.replace(/\s+/g, '')}`} className="font-semibold text-sky-800 hover:underline">{e.contact}</a></div>}
    </div>
  );
}

// Full event / highlight view with multi-photo slider + multi-event slide navigation
export function EventModal({ event: e, onClose, isStudent, onRsvp, busy, eventIndex = 0, eventCount = 1, onPrevEvent, onNextEvent }) {
  const [slide, setSlide] = useState(0);
  useEffect(() => { setSlide(0); }, [e?.id]);
  useEffect(() => {
    if (!e) return undefined;
    const onKey = (ev) => {
      if (ev.key === 'Escape') onClose?.();
      if (eventCount > 1 && ev.key === 'ArrowLeft') onPrevEvent?.();
      if (eventCount > 1 && ev.key === 'ArrowRight') onNextEvent?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [e, eventCount, onClose, onPrevEvent, onNextEvent]);
  if (!e) return null;
  const imgs = (Array.isArray(e.images) && e.images.length) ? e.images : (e.poster ? [e.poster] : []);
  const activeImg = imgs[slide] || imgs[0] || '';
  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/75 flex items-center justify-center p-3 sm:p-10" onClick={onClose}>
      {eventCount > 1 && (
        <>
          <button type="button" onClick={(ev) => { ev.stopPropagation(); onPrevEvent?.(); }} aria-label="Previous event"
            className="fixed left-2 sm:left-5 top-1/2 -translate-y-1/2 z-[96] w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 hover:bg-white shadow-xl grid place-items-center text-slate-800 cursor-pointer border border-slate-200">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button type="button" onClick={(ev) => { ev.stopPropagation(); onNextEvent?.(); }} aria-label="Next event"
            className="fixed right-2 sm:right-5 top-1/2 -translate-y-1/2 z-[96] w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 hover:bg-white shadow-xl grid place-items-center text-slate-800 cursor-pointer border border-slate-200">
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}
      <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[92vh] overflow-y-auto relative grid grid-cols-1 md:grid-cols-2 shadow-2xl" onClick={(x) => x.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-white/90 hover:bg-white shadow grid place-items-center text-slate-600 cursor-pointer"><X className="w-5 h-5" /></button>
        {activeImg ? (
          <div className="relative bg-slate-900 md:rounded-l-3xl rounded-t-3xl md:rounded-tr-none flex flex-col justify-center overflow-hidden min-h-[260px]">
            <img src={activeImg} alt={`${e.title} picture ${slide + 1}`} className="w-full h-full max-h-[75vh] object-contain" />
            {imgs.length > 1 && (
              <>
                <button type="button" onClick={() => setSlide((s) => (s - 1 + imgs.length) % imgs.length)} aria-label="Previous photo"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 hover:bg-white shadow grid place-items-center text-slate-800 cursor-pointer">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => setSlide((s) => (s + 1) % imgs.length)} aria-label="Next photo"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 hover:bg-white shadow grid place-items-center text-slate-800 cursor-pointer">
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div className="absolute bottom-2.5 inset-x-0 flex items-center justify-center gap-1.5">
                  {imgs.map((_, i) => (
                    <button key={i} type="button" onClick={() => setSlide(i)} aria-label={`Slide ${i + 1}`}
                      className={`h-2 rounded-full transition-all cursor-pointer ${i === slide ? 'w-5 bg-white' : 'w-2 bg-white/50 hover:bg-white/80'}`} />
                  ))}
                </div>
              </>
            )}
          </div>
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
          {eventCount > 1 && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={onPrevEvent}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer">
                <ChevronLeft className="w-3.5 h-3.5" />Prev
              </button>
              <span className="text-xs font-bold text-slate-500">{eventIndex + 1} of {eventCount}</span>
              <button type="button" onClick={onNextEvent}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer">
                Next<ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {!isStudent && e.rsvpCount > 0 && <p className="text-xs text-slate-500">{e.rsvpCount} student{e.rsvpCount === 1 ? '' : 's'} attending so far.</p>}
        </div>
      </div>
    </div>
  );
}

// Pops all new upcoming events/posts once per signed-in person as a slideable modal
export function EventsPopup({ userKey = '', isStudent = false }) {
  const [events, , setEvents] = useEventsFeed();
  const [queue, setQueue] = useState([]);
  const [idx, setIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const seenKey = `tf_events_seen_${userKey}`;
  const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(seenKey) || '[]')); } catch (_) { return new Set(); } };
  useEffect(() => {
    if (!events || queue.length) return;
    const s = seen();
    const popupEvents = events.filter((e) => e.showPopup);
    const firstUnseen = popupEvents.findIndex((e) => !s.has(e.id));
    if (firstUnseen !== -1) {
      setQueue(popupEvents);
      setIdx(firstUnseen);
    }
  }, [events, queue.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    if (queue.length) {
      const s = seen();
      queue.forEach((e) => s.add(e.id));
      try { localStorage.setItem(seenKey, JSON.stringify([...s].slice(-200))); } catch (_) {}
    }
    setQueue([]);
    setIdx(0);
  };
  const rsvp = async (e) => {
    setBusy(true);
    try {
      const r = await toggleCommunityRsvp(e.id);
      const going = typeof r?.going === 'boolean' ? r.going : !e.going;
      setQueue((q) => q.map((x) => (x.id === e.id ? { ...x, going } : x)));
      setEvents((list) => (list || []).map((x) => (x.id === e.id ? { ...x, going } : x)));
    } catch (_) { /* keep */ } finally { setBusy(false); }
  };
  const current = queue[idx] || null;
  return (
    <EventModal
      event={current}
      onClose={close}
      isStudent={isStudent}
      onRsvp={rsvp}
      busy={busy}
      eventIndex={idx}
      eventCount={queue.length}
      onPrevEvent={() => setIdx((i) => (i - 1 + queue.length) % queue.length)}
      onNextEvent={() => setIdx((i) => (i + 1) % queue.length)}
    />
  );
}

// Horizontal picture slider for CPC cleared posts, office highlights, and events
export function UpcomingEventsCard({ isStudent = false, title = 'Upcoming events', compact = false }) {
  const [events, , setEvents, error] = useEventsFeed();
  const [openIdx, setOpenIdx] = useState(null);
  const [busy, setBusy] = useState(false);
  const [catFilter, setCatFilter] = useState('all');
  const railRef = useRef(null);

  const cats = useMemo(() => {
    const set = new Set((events || []).map((e) => e.category || 'event'));
    return [...set];
  }, [events]);

  const list = useMemo(() => {
    if (!events) return [];
    if (catFilter === 'all') return events;
    return events.filter((e) => (e.category || 'event') === catFilter);
  }, [events, catFilter]);

  const slideBy = (dir) => {
    const el = railRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(280, el.clientWidth * 0.75), behavior: 'smooth' });
  };

  const rsvp = async (e) => {
    setBusy(true);
    try {
      const r = await toggleCommunityRsvp(e.id);
      const going = typeof r?.going === 'boolean' ? r.going : !e.going;
      setEvents((prev) => (prev || []).map((x) => (x.id === e.id ? { ...x, going } : x)));
    } catch (_) { /* keep */ } finally { setBusy(false); }
  };
  if (!events || (compact && events.length === 0 && !error)) return null;
  return (
    <section className="bg-white rounded-2xl border border-sky-100 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Images className="w-4 h-4 text-sky-700" />
          <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
          <span className="text-[11px] font-bold text-slate-400">{list.length}</span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {cats.length > 1 && (
            <div className="flex items-center gap-1 flex-wrap mr-1">
              <button type="button" onClick={() => setCatFilter('all')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition ${catFilter === 'all' ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                All
              </button>
              {cats.map((c) => (
                <button key={c} type="button" onClick={() => setCatFilter(c)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition ${catFilter === c ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                  {CATEGORY[c] || c}
                </button>
              ))}
            </div>
          )}
          {list.length > 1 && (
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => slideBy(-1)} aria-label="Slide left"
                className="w-7 h-7 rounded-full border border-slate-200 bg-white hover:bg-slate-50 grid place-items-center text-slate-700 cursor-pointer shadow-2xs">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => slideBy(1)} aria-label="Slide right"
                className="w-7 h-7 rounded-full border border-slate-200 bg-white hover:bg-slate-50 grid place-items-center text-slate-700 cursor-pointer shadow-2xs">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {error ? <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">⚠ {error}</p>
        : list.length === 0 ? <p className="text-xs text-slate-500 py-2">No posts or upcoming events right now.</p> : (
        <div ref={railRef} className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-2">
          {list.map((e, i) => {
            const imgs = (Array.isArray(e.images) && e.images.length) ? e.images : (e.poster ? [e.poster] : []);
            const cover = imgs[0] || '';
            return (
              <button key={e.id} type="button" onClick={() => setOpenIdx(i)}
                className="text-left rounded-2xl border border-slate-200 hover:border-sky-400 hover:shadow-md overflow-hidden bg-white cursor-pointer flex flex-col shrink-0 w-[230px] sm:w-[250px] snap-start transition-all">
                <div className="relative aspect-[4/5] w-full bg-slate-900 overflow-hidden">
                  {cover ? (
                    <img src={cover} alt={e.title} className="w-full h-full object-contain" />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-sky-700 to-cyan-500 text-white grid place-items-center text-center px-4">
                      <div>
                        <span className="block text-2xl font-black leading-none">{e.date ? new Date(`${e.date}T00:00:00`).getDate() : '★'}</span>
                        <span className="block text-[11px] font-bold uppercase mt-1">{e.date ? new Date(`${e.date}T00:00:00`).toLocaleDateString('en-IN', { month: 'short' }) : (CATEGORY[e.category] || 'Highlight')}</span>
                      </div>
                    </div>
                  )}
                  <span className="absolute top-2.5 left-2.5 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-900/75 text-white backdrop-blur-xs">
                    {CATEGORY[e.category] || 'Event'}{daysLeft(e.date) ? ` · ${daysLeft(e.date)}` : ''}
                  </span>
                  {imgs.length > 1 && (
                    <span className="absolute bottom-2 right-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900/75 text-white">
                      1/{imgs.length} photos
                    </span>
                  )}
                </div>
                <div className="p-3.5 min-w-0 flex-1 flex flex-col justify-between">
                  <div>
                    <span className="block text-sm font-extrabold text-slate-900 line-clamp-2 leading-snug">{e.title}</span>
                    {e.details && <span className="block text-[11.5px] text-slate-500 line-clamp-2 mt-1">{e.details}</span>}
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate">{e.date ? fmtEventRange(e.date, e.endDate) : (e.branch || 'ThoughtFlows')}{e.time ? ` · ${e.time}` : ''}</span>
                    {isStudent && e.going && <span className="font-bold text-emerald-700 shrink-0">✓ Going</span>}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      <EventModal
        event={openIdx !== null ? (list[openIdx] || null) : null}
        onClose={() => setOpenIdx(null)}
        isStudent={isStudent}
        onRsvp={rsvp}
        busy={busy}
        eventIndex={openIdx ?? 0}
        eventCount={list.length}
        onPrevEvent={() => setOpenIdx((i) => (i - 1 + list.length) % list.length)}
        onNextEvent={() => setOpenIdx((i) => (i + 1) % list.length)}
      />
    </section>
  );
}
