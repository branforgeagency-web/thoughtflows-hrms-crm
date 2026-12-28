import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, ZoomIn, ZoomOut } from 'lucide-react';

// PDF drawn page by page inside the dashboard. The browser's own PDF viewer has a download button,
// and Android phones can't show a PDF inside a page at all.
// The PDF code is loaded only when a PDF is opened. The "legacy" build also runs on older phones.
let lib;
const loadLib = () => {
  lib = lib || Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker')])
    .then(([pdfjs, w]) => ({ pdfjs, Worker: w.default }))
    .catch((e) => { lib = null; throw e; });
  return lib;
};

export default function PdfPages({ url, onError }) {
  const [doc, setDoc] = useState(null);
  const [sizes, setSizes] = useState([]); // page sizes at 100%
  const [percent, setPercent] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(0);
  const box = useRef(null);
  const failed = useRef(onError);
  failed.current = onError;

  useEffect(() => {
    let off = false, task, worker;
    setDoc(null); setPercent(0); setPage(1);
    (async () => {
      const { pdfjs, Worker } = await loadLib();
      if (off) return;
      worker = pdfjs.PDFWorker.fromPort({ port: new Worker() });
      task = pdfjs.getDocument({ url, worker, isEvalSupported: false });
      task.onProgress = ({ loaded, total }) => { if (!off && total) setPercent(Math.min(100, Math.round((loaded / total) * 100))); };
      const d = await task.promise;
      const first = (await d.getPage(1)).getViewport({ scale: 1 });
      if (off) return;
      setSizes(Array.from({ length: d.numPages }, () => ({ w: first.width, h: first.height })));
      setDoc(d);
    })().catch((e) => { if (!off) failed.current?.(e); });
    return () => { off = true; task?.destroy().catch(() => {}); worker?.port?.terminate?.(); };
  }, [url]);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The page in the middle of the screen
  const onScroll = () => {
    const el = box.current;
    const mid = el.scrollTop + el.clientHeight / 2;
    const at = [...el.querySelectorAll('[data-pdf-page]')].findIndex((p) => p.offsetTop + p.offsetHeight > mid);
    setPage(at < 0 ? sizes.length : at + 1);
  };
  const goTo = (n) => { const p = box.current?.querySelectorAll('[data-pdf-page]')[n - 1]; if (p) box.current.scrollTo({ top: p.offsetTop - 8, behavior: 'smooth' }); };
  const setZoomKeep = (z) => { // stay on the same place of the same page
    const el = box.current;
    const at = el.scrollTop / Math.max(1, el.scrollHeight);
    setZoom(z);
    requestAnimationFrame(() => { el.scrollTop = at * el.scrollHeight; });
  };
  const fit = Math.max(200, Math.min(width - 16, 1000)); // page width at 100%
  const btn = 'grid h-10 w-10 place-items-center rounded-lg hover:bg-white/15 disabled:opacity-40 cursor-pointer';

  return (
    <div className="relative flex h-full w-full flex-col bg-slate-900">
      <div ref={box} onScroll={onScroll} tabIndex={0} aria-label="PDF pages" className="relative min-h-0 flex-1 overflow-auto outline-none">
        {!doc && (
          <div className="absolute inset-0 grid place-items-center text-xs font-semibold text-slate-300">
            <span className="flex flex-col items-center gap-3"><Loader2 className="h-8 w-8 animate-spin text-teal-400" />Opening PDF{percent > 0 && percent < 100 ? ` ${percent}%` : '…'}</span>
          </div>
        )}
        {doc && width > 0 && (
          <div className="mx-auto flex w-max min-w-full flex-col items-center gap-2 p-2">
            {sizes.map((s, i) => (
              <Page key={i} doc={doc} n={i + 1} size={s} width={Math.round(fit * zoom)} root={box}
                onSize={(w, h) => setSizes((all) => (Math.abs(all[i].w - w) < 1 && Math.abs(all[i].h - h) < 1 ? all : all.map((x, k) => (k === i ? { w, h } : x))))} />
            ))}
          </div>
        )}
      </div>
      {doc && (
        <div role="toolbar" aria-label="PDF" className="flex items-center justify-center gap-1 border-t border-slate-800 bg-[#09131c] px-2 py-1 text-white">
          <button type="button" className={btn} aria-label="Previous page" disabled={page <= 1} onClick={() => goTo(page - 1)}><ChevronLeft className="h-5 w-5" /></button>
          <span className="min-w-[76px] text-center text-xs font-bold">{page} / {sizes.length}</span>
          <button type="button" className={btn} aria-label="Next page" disabled={page >= sizes.length} onClick={() => goTo(page + 1)}><ChevronRight className="h-5 w-5" /></button>
          <span className="mx-1 h-5 w-px bg-white/20" />
          <button type="button" className={btn} aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoomKeep(Math.max(0.5, zoom / 1.25))}><ZoomOut className="h-5 w-5" /></button>
          <button type="button" className="h-10 min-w-[50px] cursor-pointer rounded-lg text-xs font-bold hover:bg-white/15" aria-label="Fit the width" onClick={() => setZoomKeep(1)}>{Math.round(zoom * 100)}%</button>
          <button type="button" className={btn} aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoomKeep(Math.min(4, zoom * 1.25))}><ZoomIn className="h-5 w-5" /></button>
        </div>
      )}
    </div>
  );
}

// Drawn only near the screen, so a book of 500 pages doesn't fill a phone's memory
function Page({ doc, n, size, width, root, onSize }) {
  const holder = useRef(null);
  const canvas = useRef(null);
  const [near, setNear] = useState(false);
  const report = useRef(onSize);
  report.current = onSize;
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: root.current, rootMargin: '900px 0px' });
    io.observe(holder.current);
    return () => io.disconnect();
  }, [root]);
  useEffect(() => {
    if (!near) return undefined;
    let off = false, task;
    (async () => {
      const page = await doc.getPage(n);
      if (off) return;
      const one = page.getViewport({ scale: 1 });
      report.current(one.width, one.height);
      // Sharp on phones (2-3 dots per pixel), but never above the size phones can draw
      const height = (width * one.height) / one.width;
      const dots = Math.min(window.devicePixelRatio || 1, Math.sqrt(12e6 / (width * height)));
      const view = page.getViewport({ scale: (width / one.width) * dots });
      const c = document.createElement('canvas');
      c.width = Math.floor(view.width);
      c.height = Math.floor(view.height);
      task = page.render({ canvasContext: c.getContext('2d'), viewport: view });
      await task.promise;
      if (off || !canvas.current) return;
      Object.assign(c.style, { width: '100%', height: '100%', display: 'block' });
      canvas.current.replaceChildren(c); // the old picture stays until the new one is ready
    })().catch(() => { /* cancelled by scrolling or zooming */ });
    return () => { off = true; task?.cancel(); };
  }, [near, doc, n, width]);
  useEffect(() => { if (!near) canvas.current?.replaceChildren(); }, [near]);
  return <div ref={holder} data-pdf-page={n} className="shrink-0 bg-white shadow-lg" style={{ width, height: Math.round((width * size.h) / size.w) }}><div ref={canvas} className="h-full w-full" /></div>;
}
