// Which study files open in the viewer (LmsMaterialViewer)
export const PRESENTATION_EXTS = new Set(['pptx', 'ppt', 'ppsx', 'pps', 'potx']);
export const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'm4v']);
export const AUDIO_EXTS = new Set(['mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus']);
export const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

// Word, Excel and other files have no viewer
export const opensInViewer = (m) => {
  const e = String(m?.fileName || '').split('.').pop().toLowerCase();
  return e === 'pdf' || e === 'zip' || PRESENTATION_EXTS.has(e) || VIDEO_EXTS.has(e) || AUDIO_EXTS.has(e) || IMAGE_EXTS.has(e);
};
