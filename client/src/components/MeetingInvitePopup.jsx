import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, Video, X } from 'lucide-react';
import { getMeetingAlerts, markNotificationRead } from '../services/api';

// Top-left popup whenever a meeting is shared with you (invite) or goes live.
// Polls every 20 s; a popup stays until you open Meetings or dismiss it.
const SEEN_KEY = 'tf_meeting_popups_seen';
const loadSeen = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch (_) { return new Set(); } };
const saveSeen = (set) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-200))); } catch (_) { /* private mode */ } };

export default function MeetingInvitePopup({ onOpenMeetings }) {
  const [items, setItems] = useState([]);
  const seen = useRef(loadSeen());

  const poll = useCallback(async () => {
    try {
      const list = await getMeetingAlerts();
      const fresh = (Array.isArray(list) ? list : []).filter((n) => !seen.current.has(n.id));
      if (fresh.length) setItems((cur) => [...fresh.filter((n) => !cur.some((c) => c.id === n.id)), ...cur].slice(0, 4));
    } catch (_) { /* offline or signed out */ }
  }, []);
  useEffect(() => {
    poll();
    const t = setInterval(poll, 20000);
    return () => clearInterval(t);
  }, [poll]);

  const close = (n, open = false) => {
    seen.current.add(n.id); saveSeen(seen.current);
    setItems((cur) => cur.filter((x) => x.id !== n.id));
    markNotificationRead(n.id).catch(() => {});
    if (open && onOpenMeetings) onOpenMeetings();
  };

  if (!items.length) return null;
  return (
    <div className="fixed top-4 left-4 z-[120] flex flex-col gap-2 w-[340px] max-w-[calc(100vw-2rem)]">
      {items.map((n) => {
        const live = /live now|started/i.test(n.title);
        return (
          <div key={n.id} role="alert" className={`rounded-2xl shadow-2xl border bg-white p-3.5 animate-[fadeIn_.25s_ease-out] ${live ? 'border-rose-300' : 'border-teal-300'}`}>
            <div className="flex items-start gap-2.5">
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${live ? 'bg-rose-50 text-rose-600' : 'bg-teal-50 text-[#00897b]'}`}>
                {live ? <Video className="w-4.5 h-4.5" /> : <CalendarClock className="w-4.5 h-4.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-extrabold text-slate-900 leading-snug">{n.title}</div>
                <div className="text-[11.5px] text-slate-600 mt-0.5 line-clamp-3">{n.message}</div>
                <div className="flex gap-1.5 mt-2">
                  <button type="button" onClick={() => close(n, true)} className={`px-3 py-1.5 rounded-lg text-white text-[11px] font-bold cursor-pointer ${live ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#00897b] hover:bg-[#00796b]'}`}>{live ? 'Join now' : 'Open Meetings'}</button>
                  <button type="button" onClick={() => close(n)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-bold hover:bg-slate-50 cursor-pointer">Dismiss</button>
                </div>
              </div>
              <button type="button" onClick={() => close(n)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Close"><X className="w-3.5 h-3.5 text-slate-400" /></button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
