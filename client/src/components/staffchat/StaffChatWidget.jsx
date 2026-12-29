import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import StaffChatPanel from './StaffChatPanel';
import { getStaffChatUnread } from '../../services/api';

// "Messages" button on every staff dashboard (HR, Training, CCCP, Marketing, Admin,
// Leadership). Opens Team Chat: founders can message anyone, HR and trainers can message each other.
// openTeamChat({ name, about }) opens it from another screen, on that person and subject.
// Not shown to students. Checks for new messages every 30 s and shows a small toast.
export const openTeamChat = (detail = {}) => window.dispatchEvent(new CustomEvent('tf-open-team-chat', { detail }));

export default function StaffChatWidget() {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(null); // { name, about } asked for by another screen
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState('');
  const lastUnread = useRef(null);

  const poll = useCallback(async () => {
    if (document.hidden) return;
    try {
      const r = await getStaffChatUnread();
      const n = r?.unread || 0;
      if (lastUnread.current !== null && n > lastUnread.current && !open) {
        setToast(`💬 ${n - lastUnread.current} new message${n - lastUnread.current === 1 ? '' : 's'} in Team Chat`);
        setTimeout(() => setToast(''), 8000);
      }
      lastUnread.current = n;
      setUnread(n);
    } catch (_) { /* not a staff account, or offline */ }
  }, [open]);
  useEffect(() => { poll(); const t = setInterval(poll, 30000); return () => clearInterval(t); }, [poll]);
  // Other screens (e.g. the trainer top bar chat icon) can open Team Chat
  useEffect(() => { const h = (e) => { setStart(e?.detail?.name ? e.detail : null); setOpen(true); }; window.addEventListener('tf-open-team-chat', h); return () => window.removeEventListener('tf-open-team-chat', h); }, []);

  return (
    <>
      {toast && !open && (
        <button type="button" onClick={() => { setOpen(true); setToast(''); }}
          className="fixed bottom-[76px] right-20 z-[85] px-4 py-2.5 rounded-2xl bg-slate-900 text-white text-xs font-bold shadow-xl cursor-pointer">{toast}</button>
      )}
      {open && (
        <div className="fixed inset-0 z-[90] bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={() => setOpen(false)}>
          <div className="w-full max-w-4xl relative" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between bg-[#0f242d] text-white px-4 py-2.5 rounded-t-2xl">
              <span className="text-sm font-extrabold inline-flex items-center gap-2"><MessageCircle className="w-4 h-4" />Team Chat</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1 rounded-lg hover:bg-white/10"><X className="w-4 h-4" /></button>
            </div>
            <StaffChatPanel key={start ? `${start.name}|${start.about}` : 'chat'} startWith={start} height={Math.min(620, typeof window !== 'undefined' ? window.innerHeight - 140 : 560)} onUnreadChange={(n) => { setUnread(n); lastUnread.current = n; }} />
          </div>
        </div>
      )}
      <button type="button" onClick={() => { setStart(null); setOpen(true); }} title="Team Chat"
        className="fixed bottom-4 right-5 z-[70] flex items-center gap-2 bg-[#0f766e] hover:bg-teal-800 text-white font-bold text-xs py-2.5 px-4 rounded-2xl shadow-lg cursor-pointer">
        <MessageCircle className="w-4 h-4" />Messages
        {unread > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">{unread}</span>}
      </button>
    </>
  );
}
