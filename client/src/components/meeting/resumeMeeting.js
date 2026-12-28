// Refreshing the page while in a meeting: remember the meeting for this tab, so the page
// goes straight back in instead of asking to join again.
// Only a refresh counts: `leftAt` is stamped while the page unloads with the meeting still open.
// Leaving, the host ending it, or signing out clears it; closing the tab drops sessionStorage.
const KEY = 'tf_meeting_resume';
const MAX_AWAY_MS = 2 * 60 * 1000;
let unloading = false; // the video library also disconnects on unload; that must not count as leaving

export const pageIsClosing = () => unloading;

const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (_) { return null; } };
const write = (v) => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch (_) { /* storage off */ } };

if (typeof window !== 'undefined') {
  let timer;
  const onLeavePage = () => {
    const cur = read();
    if (cur) write({ ...cur, leftAt: Date.now() });
    unloading = true;
    clearTimeout(timer);
    timer = setTimeout(() => { unloading = false; }, 4000); // the page stayed open after all
  };
  window.addEventListener('beforeunload', onLeavePage);
  window.addEventListener('pagehide', onLeavePage);
}

// type: 'staff' (dashboard) | 'guest' (/join/meet link) → { id, minimized, mic, cam, sharing } or null
export function meetingToResume(type, id = '') {
  const cur = read();
  if (!cur || cur.type !== type || (id && cur.id !== id) || !cur.leftAt || Date.now() - cur.leftAt > MAX_AWAY_MS) return null;
  return cur;
}
export function rememberMeeting(type, id, extra = {}) {
  if (unloading) return;
  const cur = read();
  const same = cur?.type === type && cur?.id === id ? cur : {};
  write({ ...same, type, id, ...extra, leftAt: 0 });
}
// Mic / camera / share as they are now (only while a meeting is remembered)
export function rememberMedia(media) {
  if (unloading) return;
  const cur = read();
  if (cur) write({ ...cur, ...media });
}
export function forgetMeeting() {
  if (unloading) return;
  try { sessionStorage.removeItem(KEY); } catch (_) { /* storage off */ }
}
