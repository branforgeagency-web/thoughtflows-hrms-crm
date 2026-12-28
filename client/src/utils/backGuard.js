import { useEffect, useRef } from 'react';

// The dashboards live on one page, so the phone / browser Back button used to leave the whole
// site: the class dropped, and in a tab opened from WhatsApp the login was gone too.
// While anything here is active, one extra history entry catches Back and the newest handler
// decides what it does. A handler that returns false lets the NEXT Back really leave.
const handlers = [];
let armed = false;

const arm = () => {
  if (armed || !handlers.length) return;
  try {
    window.history.pushState({ ...(window.history.state || {}), tfGuard: true }, '', window.location.href);
    armed = true;
  } catch (_) { /* history not available */ }
};

if (typeof window !== 'undefined') {
  armed = Boolean(window.history.state?.tfGuard); // the entry is still there after a refresh
  window.addEventListener('popstate', () => {
    if (window.history.state?.tfGuard) { armed = true; return; } // Forward
    if (!armed) return;
    armed = false;
    const top = handlers[handlers.length - 1];
    if (top && top() !== false) arm();
  });
  // Browsers ignore history entries added without a tap or key press, so add it on those
  window.addEventListener('click', arm, true);
  window.addEventListener('keydown', arm, true);
}

export default function useBackGuard(active, onBack) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) return undefined;
    const fn = () => ref.current?.();
    handlers.push(fn);
    arm();
    return () => { handlers.splice(handlers.indexOf(fn), 1); };
  }, [active]);
}
