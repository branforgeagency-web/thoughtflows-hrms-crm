// Files that can be added to the LMS (library upload and the trainers' approval queue)
export const PDF_MAX_MB = 400;
export const VIDEO_MAX_MB = 2048;
export const VIDEO_ACCEPT = '.mp4,.m4v,.mov,.webm,video/mp4,video/webm,video/quicktime';
export const extOf = (name) => String(name || '').split('.').pop().toLowerCase();
export const isVideoFile = (name) => ['mp4', 'm4v', 'mov', 'webm'].includes(extOf(name));
const MIME = { pdf: 'application/pdf', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', /* same format inside; browsers refuse the name "quicktime" */ webm: 'video/webm' };
export const mimeOf = (file) => MIME[extOf(file.name)] || file.type || 'application/octet-stream';

// Some phone and editor videos (HEVC, old AVI-style codecs) can't be played by browsers.
// Better to say so now than after a long upload. → '' or the reason
function videoProblem(file) {
  return new Promise((done) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const end = (r) => { clearTimeout(t); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); done(r); };
    const t = setTimeout(() => end(''), 15000); // can't tell: let it through
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => end(v.videoWidth ? '' : 'has no picture this browser can play');
    v.onerror = () => end('can\'t be played in a browser');
    v.src = url;
  });
}
// kind: 'pdf' | 'video' → '' when the file can be uploaded, else what is wrong
export async function fileProblem(file, kind) {
  const mb = file.size / 1048576;
  if (!file.size) return `"${file.name}" is empty.`;
  if (kind === 'pdf') {
    if (extOf(file.name) !== 'pdf') return `"${file.name}" is not a PDF.`;
    if (mb > PDF_MAX_MB) return `"${file.name}" is ${Math.round(mb)} MB. The limit for a PDF is ${PDF_MAX_MB} MB.`;
    const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
    return head.includes('%PDF-') ? '' : `"${file.name}" is not a real PDF file. Export it as PDF again.`;
  }
  if (!isVideoFile(file.name)) return `"${file.name}" is not an MP4, MOV or WebM video.`;
  if (mb > VIDEO_MAX_MB) return `"${file.name}" is ${(mb / 1024).toFixed(1)} GB. The limit for a video is ${VIDEO_MAX_MB / 1024} GB.`;
  const why = await videoProblem(file);
  return why ? `"${file.name}" ${why}. Convert it to MP4 (H.264) and try again.` : '';
}
// Length of a video in seconds, 0 when it can't be read
export const videoSeconds = (file) => new Promise((done) => {
  const v = document.createElement('video');
  const url = URL.createObjectURL(file);
  const end = (n) => { clearTimeout(t); URL.revokeObjectURL(url); done(Number.isFinite(n) ? Math.round(n) : 0); };
  const t = setTimeout(() => end(0), 10000);
  v.preload = 'metadata';
  v.onloadedmetadata = () => end(v.duration);
  v.onerror = () => end(0);
  v.src = url;
});
// Straight from the browser to S3 with a signed link. abort: { current } gets a function that stops it
export const sendToS3 = (url, file, onProgress, abort) => new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest();
  xhr.open('PUT', url);
  xhr.setRequestHeader('Content-Type', mimeOf(file));
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
  xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`File storage refused the upload (HTTP ${xhr.status}). Try again.`)));
  xhr.onerror = () => reject(new Error('The upload stopped. Check your internet and try again.'));
  xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }));
  if (abort) abort.current = () => xhr.abort();
  xhr.send(file);
});
