import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Track } from 'livekit-client';
import { useRoomContext } from '@livekit/components-react';
import { Eraser, Hand, Highlighter, PenLine, Presentation, Trash2, Undo2, X } from 'lucide-react';
import { DRAW, SHARE_PUBLISH, nameOf, toneOf, useData, useSize } from './meetingUtils';

// ---------------------------------------------------------------------------
// Pen & highlighter for the person sharing, and a whiteboard.
//
// A web page can't draw on top of PowerPoint, so the pen takes a still picture of the shared
// screen, opens it to write on, and sends THAT canvas in the call in place of the screen (same
// video track). So everyone sees the writing, on any phone, and it is in the class recording.
// "Back to live screen" puts the real screen back. When nothing is shared it is a whiteboard.
// ---------------------------------------------------------------------------
const COLORS = [['#e11d48', 'Red'], ['#1d4ed8', 'Blue'], ['#15803d', 'Green'], ['#111827', 'Black'], ['#facc15', 'Yellow'], ['#ffffff', 'White']];
const SIZES = [[3, 'Thin'], [6, 'Medium'], [12, 'Thick']];
const AWAY_MS = 1500;

const makeCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function drawStroke(ctx, s) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.globalAlpha = s.tool === 'marker' ? 0.4 : 1;
  ctx.beginPath();
  const p = s.points;
  ctx.moveTo(p[0][0], p[0][1]);
  if (p.length === 1) ctx.lineTo(p[0][0] + 0.1, p[0][1]);
  for (let i = 1; i < p.length - 1; i += 1) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
  if (p.length > 1) ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
  ctx.stroke();
  if (s.name) { // who wrote it
    const size = Math.round(ctx.canvas.width / 90);
    ctx.font = `bold ${size}px sans-serif`;
    ctx.fillStyle = s.color;
    ctx.fillText(s.name.slice(0, 20), p[0][0] + size / 2, p[0][1] - size / 2);
  }
  ctx.restore();
}

export function useScreenPen({ localParticipant, sharing, say }) {
  const [board, setBoard] = useState(null); // { canvas, frame, kind: 'screen' | 'white' }
  const boardRef = useRef(null);
  boardRef.current = board;
  const video = useRef(null); // plays the shared screen, to take the picture from
  const away = useRef(null); // the shared screen just before the trainer came back to this tab
  const busy = useRef(false);

  const picture = () => {
    const v = video.current;
    if (!v?.videoWidth) return null;
    const c = makeCanvas(v.videoWidth, v.videoHeight);
    c.getContext('2d').drawImage(v, 0, 0);
    return c;
  };

  useEffect(() => {
    const track = sharing && !boardRef.current ? localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track : null;
    if (!track) return undefined;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.srcObject = new MediaStream([track.mediaStreamTrack]);
    v.play().catch(() => {});
    video.current = v;
    // Sharing the whole screen: once this tab is in front, the shared picture is this tab and not
    // the slide. So keep the last picture from while the trainer was in the other window.
    const t = setInterval(() => { if (!boardRef.current && (document.hidden || !document.hasFocus())) away.current = picture() || away.current; }, AWAY_MS);
    return () => { clearInterval(t); v.srcObject = null; video.current = null; away.current = null; };
  }, [sharing, localParticipant]);

  // from: 'room' = the class screen's own button · 'panel' = the floating window / mini panel, used over the slide
  const open = useCallback(async (from = 'room') => {
    if (busy.current || boardRef.current) return;
    busy.current = true;
    let stream;
    try {
      const track = localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track;
      let frame = null;
      if (track) {
        const seesThisTab = from === 'room' && track.getSourceTrackSettings().displaySurface !== 'browser';
        frame = (seesThisTab && away.current) || picture();
        if (!frame) { say('The shared screen is not ready yet. Try the pen again.'); return; }
      }
      const canvas = makeCanvas(frame?.width || 1920, frame?.height || 1080);
      const ctx = canvas.getContext('2d');
      if (frame) ctx.drawImage(frame, 0, 0); else { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      [stream] = canvas.captureStream(12).getVideoTracks();
      stream.contentHint = 'detail';
      const next = { canvas, frame, kind: track ? 'screen' : 'white' };
      boardRef.current = next;
      setBoard(next);
      if (track) await track.setProcessor({ name: 'tf-pen', processedTrack: stream, init: async () => {}, restart: async () => {}, destroy: async () => { stream.stop(); } });
      else await localParticipant.publishTrack(stream, { ...SHARE_PUBLISH, source: Track.Source.ScreenShare, name: 'whiteboard' });
      window.focus();
    } catch (_) {
      stream?.stop();
      boardRef.current = null;
      setBoard(null);
      say('The pen could not be opened. Please try again.');
    } finally { busy.current = false; }
  }, [localParticipant, say]);

  const close = useCallback(async () => {
    const b = boardRef.current;
    if (!b || busy.current) return;
    busy.current = true;
    try {
      if (b.kind === 'white') await localParticipant.setScreenShareEnabled(false);
      else await localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track?.stopProcessor();
    } catch (_) { say('Stop sharing and share your screen again.'); } finally {
      busy.current = false;
      boardRef.current = null;
      setBoard(null);
    }
  }, [localParticipant, say]);

  // Sharing stopped from the browser's own bar, or by the host
  const started = useRef(false);
  useEffect(() => {
    if (!board) { started.current = false; return; }
    if (sharing) started.current = true;
    else if (started.current) { boardRef.current = null; setBoard(null); }
  }, [board, sharing]);

  return { open, close, board, whiteboard: board?.kind === 'white' };
}

// Students write too, when the trainer allows it: their lines come as small messages, the trainer's
// board draws them, and so they reach everyone in the picture itself (and the recording).
export function PenBoard({ board, onClose }) {
  const room = useRoomContext();
  const [open4all, setOpen4all] = useState(false);
  useEffect(() => { room.localParticipant.setAttributes({ tfBoard: open4all ? 'draw' : '' }).catch(() => {}); }, [room, open4all]);
  useEffect(() => () => { room.localParticipant.setAttributes({ tfBoard: '' }).catch(() => {}); }, [room]);
  const { canvas, frame, kind } = board;
  const [tool, setTool] = useState('pen'); // pen | marker | eraser
  const [color, setColor] = useState('#e11d48');
  const [size, setSize] = useState(6);
  const [page, setPage] = useState(frame ? 'slide' : 'white');
  const [count, setCount] = useState(0); // strokes on this page (for the Undo / Clear buttons)
  const pages = useRef({ slide: [], white: [] });
  const now = useRef(null); // the line being drawn
  const base = useRef(null); // slide + finished lines
  const holder = useRef(null);
  const [areaRef, { w, h }] = useSize();
  const [host, setHost] = useState(() => document.fullscreenElement || document.body);
  useEffect(() => {
    const on = () => setHost(document.fullscreenElement || document.body);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const paint = useCallback(() => {
    const ctx = canvas.getContext('2d');
    if (base.current) ctx.drawImage(base.current, 0, 0);
    if (now.current) drawStroke(ctx, now.current);
  }, [canvas]);
  const rebuild = useCallback(() => {
    const c = base.current || (base.current = makeCanvas(canvas.width, canvas.height));
    const ctx = c.getContext('2d');
    if (page === 'slide' && frame) ctx.drawImage(frame, 0, 0);
    else { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    pages.current[page].forEach((s) => drawStroke(ctx, s));
    setCount(pages.current[page].length);
    paint();
  }, [canvas, frame, page, paint]);
  useEffect(() => { rebuild(); }, [rebuild]);
  // A canvas sends nothing while it doesn't change; students who join later need a picture too
  useEffect(() => { const t = setInterval(paint, 500); return () => clearInterval(t); }, [paint]);

  const scale = Math.min(w / canvas.width, h / canvas.height) || 0;
  useEffect(() => { holder.current?.prepend(canvas); }, [canvas, host]);
  useEffect(() => { Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block', borderRadius: '6px' }); }, [canvas]);

  const allow = useRef(false);
  allow.current = open4all;
  const pageNow = useRef(page);
  pageNow.current = page;
  useData(DRAW, useCallback((m, from) => {
    if (!allow.current || !Array.isArray(m?.p) || !m.p.length || m.p.length > 200 || typeof m.id !== 'string') return;
    const pts = m.p.filter((q) => Array.isArray(q) && q.length === 2 && q.every((v) => v >= 0 && v <= 1)).map(([x, y]) => [x * canvas.width, y * canvas.height]);
    if (!pts.length) return;
    const list = pages.current[pageNow.current];
    const id = `${from.identity}:${m.id}`;
    const ctx = base.current.getContext('2d');
    let line = list.find((x) => x.id === id);
    if (!line) {
      if (list.filter((x) => x.by === from.identity).length >= 60) return; // no one can fill the board
      line = { id, by: from.identity, name: nameOf(from), tool: 'pen', color: toneOf(from), width: (4 * canvas.width) / 1280, points: [] };
      list.push(line);
      setCount(list.length);
    }
    if (line.points.length > 4000) return;
    const joined = [...line.points.slice(-1), ...pts];
    line.points.push(...pts);
    drawStroke(ctx, { ...line, name: joined.length === pts.length ? line.name : '', points: joined });
    paint();
  }, [canvas, paint]));

  const at = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height]; };
  const unit = canvas.width / 1280;
  const erase = ([x, y]) => {
    const list = pages.current[page];
    const left = list.filter((s) => !s.points.some(([a, b], i) => {
      const [c, d] = s.points[i + 1] || [a, b];
      const len = (c - a) ** 2 + (d - b) ** 2;
      const k = len ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / len)) : 0;
      return Math.hypot(x - a - k * (c - a), y - b - k * (d - b)) < s.width / 2 + 10 * unit;
    }));
    if (left.length !== list.length) { pages.current[page] = left; rebuild(); }
  };
  const down = (e) => {
    if (e.button > 0 || now.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const width = (tool === 'marker' ? size * 4 : size) * unit;
    now.current = { id: e.pointerId, tool, color, width, points: [at(e)] };
    if (tool === 'eraser') { now.current = null; erase(at(e)); } else paint();
  };
  const move = (e) => {
    if (tool === 'eraser') { if (e.buttons) erase(at(e)); return; }
    if (now.current?.id !== e.pointerId) return;
    const all = e.nativeEvent.getCoalescedEvents?.() || [];
    (all.length ? all : [e]).forEach((x) => now.current.points.push(at(x)));
    paint();
  };
  const up = (e) => {
    if (now.current?.id !== e.pointerId) return;
    pages.current[page].push(now.current);
    drawStroke(base.current.getContext('2d'), now.current);
    now.current = null;
    setCount(pages.current[page].length);
    paint();
  };
  const undo = useCallback(() => { pages.current[page].pop(); rebuild(); }, [page, rebuild]);
  const clear = () => { pages.current[page] = []; rebuild(); };
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose, undo]);

  const btn = (on) => `inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold disabled:opacity-40 ${on ? 'bg-[#0b5cff]' : 'bg-[#33383f] hover:bg-[#424850]'}`;
  const pick = (t, c) => { setTool(t); if (c) setColor(c); };
  return createPortal(
    <div role="dialog" aria-label="Pen" className="tf-capture-ok fixed inset-0 flex flex-col bg-[#111418] text-white" style={{ zIndex: 2147483001 }}>
      <div role="toolbar" aria-label="Pen tools" className="flex flex-wrap items-center justify-center gap-1.5 bg-[#1b1f24] p-2">
        <button type="button" aria-pressed={tool === 'pen'} className={btn(tool === 'pen')} onClick={() => pick('pen', tool === 'marker' ? '#e11d48' : '')}><PenLine className="h-4 w-4" />Pen</button>
        <button type="button" aria-pressed={tool === 'marker'} className={btn(tool === 'marker')} onClick={() => pick('marker', '#facc15')}><Highlighter className="h-4 w-4" />Highlighter</button>
        <button type="button" aria-pressed={tool === 'eraser'} className={btn(tool === 'eraser')} onClick={() => pick('eraser')}><Eraser className="h-4 w-4" />Eraser</button>
        <span className="mx-1 flex gap-1.5">
          {COLORS.map(([c, n]) => <button key={c} type="button" aria-label={n} aria-pressed={color === c} title={n} onClick={() => { setColor(c); if (tool === 'eraser') setTool('pen'); }} className={`h-7 w-7 rounded-full border-2 ${color === c ? 'border-white ring-2 ring-[#0b5cff]' : 'border-white/30'}`} style={{ background: c }} />)}
        </span>
        {SIZES.map(([s, n]) => <button key={s} type="button" aria-label={n} aria-pressed={size === s} title={n} onClick={() => setSize(s)} className={`${btn(size === s)} w-9 justify-center !px-0`}><span className="rounded-full bg-white" style={{ width: s + 2, height: s + 2 }} /></button>)}
        <button type="button" className={btn(false)} disabled={!count} onClick={undo}><Undo2 className="h-4 w-4" />Undo</button>
        <button type="button" className={btn(false)} disabled={!count} onClick={clear}><Trash2 className="h-4 w-4" />Clear</button>
        <button type="button" aria-pressed={open4all} className={btn(open4all)} onClick={() => setOpen4all(!open4all)}><Hand className="h-4 w-4" />{open4all ? 'Students can write' : 'Let students write'}</button>
        {frame && <button type="button" aria-pressed={page === 'white'} className={btn(page === 'white')} onClick={() => setPage(page === 'white' ? 'slide' : 'white')}><Presentation className="h-4 w-4" />{page === 'white' ? 'Back to slide' : 'Whiteboard'}</button>}
        <button type="button" onClick={onClose} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#e02828] px-3 text-xs font-bold hover:bg-[#c81e1e]"><X className="h-4 w-4" />{kind === 'white' ? 'Close whiteboard' : 'Back to live screen'}</button>
      </div>
      <div ref={areaRef} className="m-2 grid min-h-0 flex-1 place-items-center overflow-hidden">
        <div ref={holder} data-pen-area onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          style={{ width: canvas.width * scale, height: canvas.height * scale, touchAction: 'none', cursor: tool === 'eraser' ? 'cell' : 'crosshair' }} />
      </div>
      <p className="pb-2 text-center text-xs text-slate-300">
        {kind === 'white' ? 'Everyone in the class sees this whiteboard.' : 'Everyone sees this slide with your writing. To change the slide, go back to the live screen first.'}
      </p>
    </div>,
    host
  );
}
