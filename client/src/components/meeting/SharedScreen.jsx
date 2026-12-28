import React, { useCallback, useEffect, useRef, useState } from 'react';
import { VideoTrack, useParticipantAttributes, useRoomContext } from '@livekit/components-react';
import { Maximize2, Minimize2, PenLine, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import useBackGuard from '../../utils/backGuard';
import { DRAW, sendData, toneOf, useSize } from './meetingUtils';

// The trainer's screen as everyone else sees it: pinch / wheel / buttons to zoom (the zoom stays
// when the slide changes), drag to move, rotate, and "slides only" full screen for phones.
// Zooming makes the video element itself larger, not only its picture, so the call
// (adaptiveStream) asks the server for the sharpest copy.
const MAX = 5;
const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const touchDevice = () => window.matchMedia?.('(pointer: coarse)').matches;
const sideways = () => touchDevice() && window.innerWidth > window.innerHeight && window.innerHeight < 500;

// keep: a ref of the parent. When the internet drops, the shared screen goes away for a few seconds;
// zoom, rotation and full screen are put back when it returns.
export default function SharedScreen({ track, controls, keep }) {
  const last = keep.current || {};
  const [boxRef, { w, h }] = useSize();
  const el = useRef(null);
  const [view, setView] = useState(last.view || { z: 1, x: 0, y: 0 });
  const [rot, setRot] = useState(last.rot || 0);
  const [big, setBig] = useState(() => last.big || sideways()); // slides only, over everything else
  const [bar, setBar] = useState(true);
  const hides = big || !touchDevice(); // there the buttons lie over the slide, so they hide after a while
  const ownFull = useRef(Boolean(last.full)); // we opened the browser's full screen
  const pointers = useRef(new Map());
  const tap = useRef({ at: 0, moved: false });

  // Zoom keeping the point (px,py from the middle of the box) where it is
  const zoomTo = useCallback((next, px = 0, py = 0) => setView((v) => {
    const z = Math.max(1, Math.min(MAX, typeof next === 'function' ? next(v.z) : next));
    const k = z / v.z;
    return { z, x: clamp(px - (px - v.x) * k, ((z - 1) * w) / 2), y: clamp(py - (py - v.y) * k, ((z - 1) * h) / 2) };
  }), [w, h]);
  const fromMiddle = (e) => { const r = el.current.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
  useEffect(() => { keep.current = { ...keep.current, view, rot, big, full: ownFull.current }; });
  useEffect(() => { if (w && h) setView((v) => ({ ...v, x: clamp(v.x, ((v.z - 1) * w) / 2), y: clamp(v.y, ((v.z - 1) * h) / 2) })); }, [w, h]);

  // React's wheel listener can't stop the page from scrolling
  useEffect(() => {
    const node = el.current;
    const onWheel = (e) => { e.preventDefault(); const [px, py] = fromMiddle(e); zoomTo((z) => z * Math.exp(-e.deltaY * 0.0015), px, py); };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [zoomTo]);

  // ---- writing on the trainer's board, when the trainer allows it
  const room = useRoomContext();
  const { attributes } = useParticipantAttributes({ participant: track.participant });
  const mayDraw = attributes?.tfBoard === 'draw';
  const [writing, setWriting] = useState(false);
  const draws = mayDraw && writing;
  const line = useRef(null);
  const [mine, setMine] = useState([]); // my last lines, shown until they come back in the picture
  const onSlide = (e) => { // where on the picture, 0..1
    const v = el.current.querySelector('video');
    const [mx, my] = fromMiddle(e);
    const a = (-rot * Math.PI) / 180, dx = mx - view.x, dy = my - view.y;
    const W = (rot % 180 ? h : w) * view.z, H = (rot % 180 ? w : h) * view.z;
    const k = Math.min(W / (v?.videoWidth || 16), H / (v?.videoHeight || 9));
    const q = [(dx * Math.cos(a) - dy * Math.sin(a)) / (k * (v?.videoWidth || 16)) + 0.5, (dx * Math.sin(a) + dy * Math.cos(a)) / (k * (v?.videoHeight || 9)) + 0.5];
    return q.every((n) => n >= 0 && n <= 1) ? q.map((n) => Math.round(n * 1e4) / 1e4) : null;
  };
  const flush = () => { const l = line.current; if (l?.out.length) { sendData(room, DRAW, { id: l.id, p: l.out.slice(0, 200) }, track.participant.identity); l.out = l.out.slice(200); } };
  useEffect(() => { if (!draws) return undefined; const t = setInterval(flush, 90); return () => clearInterval(t); }, [draws]); // eslint-disable-line react-hooks/exhaustive-deps
  const draw = (e, start) => {
    const q = onSlide(e);
    if (start) line.current = { id: Math.random().toString(36).slice(2, 10), pointer: e.pointerId, out: [], all: [] };
    const l = line.current;
    if (!q || !l || l.pointer !== e.pointerId) return;
    l.out.push(q); l.all.push(q);
    setMine((m) => [...m.filter((x) => x.id !== l.id), { id: l.id, pts: [...l.all] }]);
  };
  const drawEnd = () => {
    const l = line.current;
    if (!l) return;
    while (l.out.length) flush();
    line.current = null;
    setTimeout(() => setMine((m) => m.filter((x) => x.id !== l.id)), 1500);
  };

  const down = (e) => {
    if (e.target.closest('button')) return;
    if (draws) { e.currentTarget.setPointerCapture?.(e.pointerId); if (!line.current) draw(e, true); return; }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 1) tap.current.moved = false; else tap.current.moved = true;
  };
  const move = (e) => {
    if (e.pointerType === 'mouse' && !bar) setBar(true);
    if (draws) { if (line.current) draw(e); return; }
    const p = pointers.current;
    const was = p.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1];
    if (p.size === 1) {
      if (!tap.current.moved && Math.hypot(dx, dy) < 6) return;
      tap.current.moved = true;
      p.set(e.pointerId, [e.clientX, e.clientY]);
      setView((v) => ({ ...v, x: clamp(v.x + dx, ((v.z - 1) * w) / 2), y: clamp(v.y + dy, ((v.z - 1) * h) / 2) }));
      return;
    }
    const other = [...p].find(([id]) => id !== e.pointerId)[1];
    const before = Math.hypot(was[0] - other[0], was[1] - other[1]);
    p.set(e.pointerId, [e.clientX, e.clientY]);
    const after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
    const [px, py] = fromMiddle({ clientX: (e.clientX + other[0]) / 2, clientY: (e.clientY + other[1]) / 2 });
    if (before > 0) zoomTo((z) => (z * after) / before, px, py);
  };
  const up = (e) => {
    if (line.current) { if (line.current.pointer === e.pointerId) drawEnd(); return; }
    if (!pointers.current.delete(e.pointerId) || pointers.current.size || tap.current.moved || e.type === 'pointercancel') return;
    if (Date.now() - tap.current.at < 320) { // double tap: close up on that spot / whole slide
      tap.current.at = 0;
      const [px, py] = fromMiddle(e);
      zoomTo((z) => (z > 1.05 ? 1 : 2.2), px, py);
    } else { tap.current.at = Date.now(); if (e.pointerType !== 'mouse') setBar((b) => !b); }
  };

  const openFull = async () => { await document.documentElement.requestFullscreen(); ownFull.current = true; };
  const leaveBig = useCallback(() => {
    setBig(false);
    setRot(0);
    try { window.screen.orientation?.unlock?.(); } catch (_) { /* not locked */ }
    if (ownFull.current) { ownFull.current = false; if (fsElement()) document.exitFullscreen?.().catch(() => {}); }
  }, []);
  const enterBig = () => { setBig(true); setBar(true); openFull().catch(() => { /* iPhone: the page itself is enough */ }); };
  const rotate = async () => {
    if (!touchDevice()) { setRot((r) => (r + 90) % 360); setView({ z: 1, x: 0, y: 0 }); return; }
    if (big && (rot || ownFull.current)) { leaveBig(); return; }
    setBig(true);
    setBar(true);
    // Android turns the whole screen. iPhone doesn't let a page do that: turn the slide itself.
    try { await openFull(); await window.screen.orientation.lock('landscape'); await new Promise((done) => { setTimeout(done, 600); }); } catch (_) { /* can't be turned */ }
    if (window.innerHeight > window.innerWidth) setRot(90);
  };
  useBackGuard(big, leaveBig);
  useEffect(() => {
    clearTimeout(keep.current?.timer);
    return () => {
      const { full } = keep.current;
      // Not back after 15 seconds: the trainer stopped sharing
      keep.current.timer = setTimeout(() => {
        keep.current = null;
        try { window.screen.orientation?.unlock?.(); } catch (_) { /* not locked */ }
        if (full && fsElement()) document.exitFullscreen?.().catch(() => {});
      }, 15000);
    };
  }, [keep]);

  // Phone held sideways → slides only; upright again → the normal class screen
  useEffect(() => {
    let was = sideways();
    const onResize = () => { const now = sideways(); if (now !== was) { was = now; if (now) { setRot(0); setBig(true); setBar(true); } else if (!ownFull.current) leaveBig(); } };
    const onFs = () => { if (!fsElement() && ownFull.current) leaveBig(); };
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [leaveBig]);
  useEffect(() => {
    if (!hides || !bar) return undefined;
    const t = setTimeout(() => setBar(false), 5000);
    return () => clearTimeout(t);
  }, [hides, bar, view, rot]);

  const turned = rot % 180 !== 0;
  const btn = 'grid h-10 w-10 place-items-center rounded-lg hover:bg-white/20 disabled:opacity-40 sm:h-9 sm:w-9';
  const hidden = hides && !bar;
  return (
    <div ref={(n) => { boxRef(n); el.current = n; }} data-stage="screen" data-big={big || undefined}
      onFocus={() => setBar(true)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ touchAction: 'none', cursor: draws ? 'crosshair' : view.z > 1 ? 'grab' : 'default' }}
      className={`select-none overflow-hidden bg-black ${big ? 'fixed inset-0 z-[60]' : 'relative min-h-0 min-w-0 flex-1 rounded-xl'}`}>
      <div className="absolute left-1/2 top-1/2" style={{
        width: (turned ? h : w) * view.z, height: (turned ? w : h) * view.z,
        transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${rot}deg)`
      }}>
        <VideoTrack trackRef={track} style={{ width: '100%', height: '100%', maxWidth: 'none', objectFit: 'contain', pointerEvents: 'none' }} />
        {mine.length > 0 && <MyLines lines={mine} color={toneOf(room.localParticipant)} video={el.current?.querySelector('video')} />}
      </div>
      <div role="toolbar" aria-label="Slide view" className={`absolute bottom-2 left-1/2 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-0.5 rounded-xl bg-black/75 p-1 text-white transition-opacity ${hidden ? 'pointer-events-none opacity-0' : ''}`}>
        <button type="button" className={btn} aria-label="Zoom out" title="Zoom out" disabled={view.z <= 1} onClick={() => zoomTo((z) => z / 1.35)}><ZoomOut className="h-5 w-5" /></button>
        <button type="button" className="h-10 min-w-[46px] rounded-lg px-1 text-xs font-bold hover:bg-white/20 sm:h-9" aria-label="Show the whole slide" title="Show the whole slide" onClick={() => zoomTo(1)}>{Math.round(view.z * 100)}%</button>
        <button type="button" className={btn} aria-label="Zoom in" title="Zoom in" disabled={view.z >= MAX} onClick={() => zoomTo((z) => z * 1.35)}><ZoomIn className="h-5 w-5" /></button>
        {mayDraw && <button type="button" className={`${btn} ${draws ? 'bg-[#0b5cff]' : ''}`} aria-pressed={draws} aria-label="Write on the slide" title="Write on the slide" onClick={() => setWriting(!writing)}><PenLine className="h-5 w-5" /></button>}
        <button type="button" className={btn} aria-label="Rotate" title="Rotate the slides" onClick={rotate}><RotateCw className="h-5 w-5" /></button>
        <button type="button" className={btn} aria-label={big ? 'Exit full screen' : 'Full screen slides'} title={big ? 'Exit full screen' : 'Full screen slides'} onClick={big ? leaveBig : enterBig}>{big ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}</button>
        {big && controls?.(btn)}
      </div>
    </div>
  );
}

// My own lines straight away, before they come back from the trainer's board
function MyLines({ lines, color, video }) {
  const vw = video?.videoWidth || 1600, vh = video?.videoHeight || 900;
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${vw} ${vh}`} preserveAspectRatio="xMidYMid meet">
      {lines.map((l) => <polyline key={l.id} points={l.pts.map(([x, y]) => `${x * vw},${y * vh}`).join(' ')} fill="none" stroke={color} strokeWidth={(4 * vw) / 1280} strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
  );
}
