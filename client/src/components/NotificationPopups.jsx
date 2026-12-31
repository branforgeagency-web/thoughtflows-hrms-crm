import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { getNotificationPopups, markNotificationRead } from '../services/api';

// Corner popups for EVERY dashboard (HR desks, Training, Student Portal, CCCP,
// Marketing). Each new notification for the signed-in user pops up at the
// top-left, stays ~12 s (paused while hovered) and is shown only once.
// Meeting invites / meeting-live alerts stay until acted on and offer Open Meetings / Join now
// (dashboards listen for the 'tf-open-section' event to switch to Meetings).

const TYPE_ICON = {
  doubt: '💬', doubt_overdue: '⏰', assessment: '📝', score: '🏅', material: '📚', live: '🔴', handover: '👩‍🏫', syllabus: '🎓',
  submission: '📤', request: '📨', ticket: '🎫', attendance: '⚠️', recommendation: '✅', feedback: '⭐', feedback_request: '⭐',
  demo: '🖥️', 'demo-assigned': '🖥️', 'demo-reassigned': '🖥️', demo_rescheduled: '🖥️', demo_missed: '⚠️', demand: '🏢', creative: '🎨',
  approval: '✔️', corporate: '🏭', campus: '🎓', exam: '📝', placement: '💼', meeting: '📅', reminder: '🔔', alert: '🚨',
  class: '🏫', class_request: '🙋', topic_class: '🧩', schedule: '🗓️', break: '☕', fee: '💰', payslip: '🧾', logout_reminder: '⏰', followup: '📞', leave: '🌴'
};
const SHOW_MS = 12000;
const MAX_STACK = 4;

export default function NotificationPopups({ userKey = '', skipTypes = [] }) {
  const sticky = (n) => n.type === 'meeting' || n.type === 'logout_reminder';
  const [items, setItems] = useState([]);
  const seenKey = `tf_popups_seen_${userKey}`;
  const seen = useRef(null);
  const first = useRef(true);
  const timers = useRef({});
  const hovered = useRef(new Set());

  if (seen.current === null) {
    try { seen.current = new Set(JSON.parse(localStorage.getItem(seenKey) || '[]')); } catch (_) { seen.current = new Set(); }
  }
  const remember = (id) => {
    seen.current.add(id);
    try { localStorage.setItem(seenKey, JSON.stringify([...seen.current].slice(-300))); } catch (_) { /* private mode */ }
  };

  const dismiss = useCallback((id, markRead = false) => {
    clearTimeout(timers.current[id]);
    delete timers.current[id];
    setItems((cur) => cur.filter((x) => x.id !== id));
    if (markRead) markNotificationRead(id).catch(() => {});
  }, []);

  const arm = useCallback((id) => {
    clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(() => { if (!hovered.current.has(id)) dismiss(id); else arm(id); }, SHOW_MS);
  }, [dismiss]);

  const poll = useCallback(async () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      // First look after sign-in: only the last 30 min, so an old backlog doesn't flood the screen
      const list = await getNotificationPopups({ sinceMin: first.current ? 30 : 360 });
      first.current = false;
      const fresh = (Array.isArray(list) ? list : [])
        .filter((n) => !seen.current.has(n.id) && !skipTypes.includes(n.type))
        .slice(0, MAX_STACK)
        .reverse();
      if (!fresh.length) return;
      fresh.forEach((n) => remember(n.id));
      // A newer logout reminder replaces the older one
      const newestLogout = fresh.filter((n) => n.type === 'logout_reminder').pop();
      const keep = (n) => n.type !== 'logout_reminder' || !newestLogout || n.id === newestLogout.id;
      setItems((cur) => [...fresh.reverse(), ...cur.filter((c) => !fresh.some((f) => f.id === c.id))].filter(keep).slice(0, MAX_STACK));
      fresh.filter((n) => !sticky(n)).forEach((n) => arm(n.id));
    } catch (_) { /* offline / signed out */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arm, skipTypes.join(',')]);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 20000);
    const onVis = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); Object.values(timers.current).forEach(clearTimeout); };
  }, [poll]);

  if (!items.length) return null;
  return (
    <div className="fixed top-20 left-4 z-[130] flex flex-col gap-2 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none" aria-live="polite">
      {items.map((n) => (
        <div key={n.id} role="status"
          onMouseEnter={() => hovered.current.add(n.id)} onMouseLeave={() => { hovered.current.delete(n.id); if (!sticky(n)) arm(n.id); }}
          className={`pointer-events-auto rounded-2xl shadow-2xl border bg-white p-3.5 ${n.type === 'meeting' && /live now|started/i.test(n.title) ? 'border-rose-300' : 'border-teal-200'}`}>
          <div className="flex items-start gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 flex items-center justify-center text-base shrink-0">{TYPE_ICON[n.type] || <Bell className="w-4 h-4 text-[#00897b]" />}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-extrabold text-slate-900 leading-snug">{n.title}</div>
              {n.message && <div className="text-[11.5px] text-slate-600 mt-0.5 whitespace-pre-line line-clamp-6">{n.message}</div>}
              <div className="flex items-center justify-between gap-2 mt-1.5">
                <span className="text-[10px] text-slate-400 truncate">{n.from ? `From ${n.from}` : 'ThoughtFlows'}</span>
                {n.type === 'logout_reminder' ? (
                  <button type="button" onClick={() => { dismiss(n.id, true); window.dispatchEvent(new CustomEvent('tf-close-work')); }}
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer">Log out</button>
                ) : n.type === 'meeting' ? (
                  <button type="button" onClick={() => { dismiss(n.id, true); window.dispatchEvent(new CustomEvent('tf-open-section', { detail: 'meetings' })); }}
                    className={`px-3 py-1 rounded-lg text-white text-[11px] font-bold cursor-pointer ${/live now|started/i.test(n.title) ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#00897b] hover:bg-[#00796b]'}`}>{/live now|started/i.test(n.title) ? 'Join now' : 'Open Meetings'}</button>
                ) : n.type === 'followup' ? (
                  <button type="button" onClick={() => { dismiss(n.id, true); window.dispatchEvent(new CustomEvent('tf-open-section', { detail: 'followups' })); }}
                    className="px-3 py-1 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white text-[11px] font-bold cursor-pointer">Open follow-ups</button>
                ) : (
                  <button type="button" onClick={() => dismiss(n.id, true)} className="text-[11px] font-bold text-[#00897b] hover:underline cursor-pointer">Mark as read</button>
                )}
              </div>
            </div>
            <button type="button" onClick={() => dismiss(n.id)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Close"><X className="w-3.5 h-3.5 text-slate-400" /></button>
          </div>
        </div>
      ))}
    </div>
  );
}
