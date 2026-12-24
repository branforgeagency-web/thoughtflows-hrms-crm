import React, { useEffect } from 'react';

// Screenshot / screen-recording protection for the HR, Trainer and Student dashboards.
// A web page cannot switch off the computer's or phone's own capture, so this hides the page
// whenever a capture is likely:
//   • Print Screen, Win/Cmd + Shift (Snipping Tool, Mac 3/4/5), Ctrl+Shift+S → hidden at once
//   • the window is not in use (Snipping Tool, recorder controls, another app or tab, phone app switcher)
//   • printing, save page, view source, developer tools and the right-click menu are blocked
// Live classes, meetings and classroom sessions stay visible when the trainer or student works in
// another window (anything marked .tf-call or .tf-capture-ok); the capture keys are blocked there too.
// Everything is switched with a class on <html>, not React state, so it paints straight away.

const root = () => document.documentElement;
const IN_CLASS = '.tf-call, .tf-capture-ok';
const HOLD_MS = 2500; // stay hidden this long after a capture key
const PICKERS = ['date', 'time', 'datetime-local', 'month', 'week', 'color'];
const isEditable = (el) => Boolean(el?.closest?.('input, textarea, select, [contenteditable="true"]'));
const signedIn = () => { try { return Boolean(sessionStorage.getItem('thoughtflows_user')); } catch (_) { return false; } };

// For the few pages with their own Print button (the student's signed agreement)
export function printPage() {
  root().classList.add('tf-print-ok');
  try { window.print(); } finally { root().classList.remove('tf-print-ok'); }
}

export default function ScreenGuard({ active }) {
  useEffect(() => {
    if (!active) return undefined;
    let holdUntil = 0;
    let shown = false;
    const show = (on) => { if (on !== shown) { shown = on; root().classList.toggle('tf-shield', on); } };
    const away = () => {
      if (document.hidden) return true;
      if (document.hasFocus()) return false; // also true while a PDF / slide frame inside the page is in use
      return !PICKERS.includes(document.activeElement?.type); // a date picker can take the focus
    };
    const check = () => {
      root().classList.toggle('tf-guard', signedIn());
      show(signedIn() && (Date.now() < holdUntil || (away() && !document.querySelector(IN_CLASS))));
    };
    const capture = () => { if (signedIn()) { holdUntil = Date.now() + HOLD_MS; check(); } };
    // Print Screen has already copied the picture: replace it
    const wipe = () => { try { navigator.clipboard?.writeText('Screenshots are not allowed on this dashboard.')?.catch(() => {}); } catch (_) { /* not allowed */ } };

    const onKeyDown = (e) => {
      if (!signedIn()) return;
      const k = String(e.key || '').toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === 'printscreen') { stop(); wipe(); capture(); return; }
      // The system takes the last key (S, 3, 4, 5), so hide as soon as Win/Cmd + Shift are held
      if (e.metaKey && e.shiftKey) { capture(); return; }
      if (mod && e.shiftKey && k === 's') { stop(); capture(); return; }
      if (k === 'f12' || (mod && !e.altKey && ['p', 's', 'u'].includes(k)) || (mod && (e.shiftKey || e.altKey) && ['i', 'j', 'c'].includes(k))) stop();
    };
    const onKeyUp = (e) => { if (signedIn() && e.key === 'PrintScreen') { wipe(); capture(); } };
    const onMenu = (e) => { if (signedIn() && !isEditable(e.target)) e.preventDefault(); };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    document.addEventListener('contextmenu', onMenu);
    // Leaving from inside a frame gives no blur event, and the hold after a key has to end
    const timer = setInterval(check, 300);
    check();
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      document.removeEventListener('contextmenu', onMenu);
      root().classList.remove('tf-shield', 'tf-guard');
    };
  }, [active]);

  if (!active) return null;
  return (
    <div className="tf-shield-box" role="alert">
      <div style={{ fontSize: 20, fontWeight: 800 }}>Content hidden</div>
      <div style={{ fontSize: 14, color: '#cbd5e1' }}>Screenshots and screen recording are not allowed. Click here to continue.</div>
    </div>
  );
}
