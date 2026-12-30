import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import PdfPages from '../PdfPages';
import { Btn, Loading, Modal, Note, errOf } from './ui';

// One PDF or video on the screen. `open` asks the server for the link, which is made after the
// permission check and ends by itself. `save` (students only) records what was opened and watched.
export default function ContentViewer({ item, open, save, onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const video = useRef(null);
  const reach = useRef(0); // seconds really watched, without skipped parts
  const sentAt = useRef(0);
  const saver = useRef(save);
  saver.current = save;

  const load = useCallback(() => {
    setD(null); setError('');
    open(item.id).then((r) => { setD(r); saver.current?.(item.id, { opened: true }).catch(() => {}); }).catch((e) => setError(errOf(e)));
  }, [item.id, open]);
  useEffect(() => { load(); }, [load]);

  const send = useCallback(() => {
    const v = video.current;
    if (!v || !v.duration || !saver.current) return undefined;
    sentAt.current = Date.now();
    return saver.current(item.id, { pct: Math.min(100, (reach.current / v.duration) * 100), position: v.ended ? 0 : v.currentTime }).catch(() => {});
  }, [item.id]);
  const onTime = () => {
    const v = video.current;
    if (v.currentTime > reach.current && v.currentTime - reach.current < 3) reach.current = v.currentTime; // skipping ahead is not watching
    if (Date.now() - sentAt.current > 10000) send();
  };
  const close = async () => { await Promise.race([send(), new Promise((done) => { setTimeout(done, 1500); })]); onClose(); }; // the page behind shows the new progress
  const pdf = item.kind === 'pdf';
  return (
    <Modal title={item.title} sub={item.description} onClose={close} wide
      footer={<>{d?.downloadUrl && <a href={d.downloadUrl} className="px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border border-slate-300 text-slate-700 hover:bg-slate-50"><Download className="w-4 h-4" />Download PDF</a>}<Btn tone="main" onClick={close}>Close</Btn></>}>
      <Note>{error}</Note>
      {error && <Btn onClick={load}>Try again</Btn>}
      {!d && !error && <Loading />}
      {d && !error && pdf && <div className="h-[68vh] rounded-xl overflow-hidden"><PdfPages url={d.url} onError={(e) => setError(e?.name === 'PasswordException' ? 'This PDF has a password and cannot be opened here.' : 'The PDF could not be opened. Check your internet and try again.')} /></div>}
      {d && !error && !pdf && d.type === 'embed' && <iframe src={d.url} title={item.title} allow="fullscreen; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="block w-full aspect-video rounded-xl bg-slate-900" />}
      {d && !error && !pdf && d.type === 'file' && (
        <video ref={video} src={d.url} controls controlsList="nodownload" playsInline onContextMenu={(e) => e.preventDefault()} className="block w-full max-h-[68vh] rounded-xl bg-slate-900"
          onLoadedMetadata={() => { const v = video.current; reach.current = ((item.pct || 0) / 100) * v.duration; sentAt.current = Date.now(); if (d.position > 5 && d.position < v.duration - 10) v.currentTime = d.position; }}
          onTimeUpdate={onTime} onPause={send} onEnded={send} onError={() => setError('The video could not be played. Check your internet and try again.')} />
      )}
      {d && !error && save && !pdf && d.type === 'file' && <p className="text-xs text-slate-600">The video is completed when you have watched 90% of it. Parts you skip are not counted.</p>}
    </Modal>
  );
}
