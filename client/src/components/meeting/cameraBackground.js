import { useCallback, useEffect, useRef, useState } from 'react';
import { Track } from 'livekit-client';

// Blurred camera background, academy colours or an own picture. The code and its person-finding
// model (from cdn.jsdelivr.net and storage.googleapis.com) are loaded only when someone uses it.
const KEY = 'tf_camera_background'; // blur | colours (an own picture is kept only for this call)
const saved = () => { try { return localStorage.getItem(KEY) || ''; } catch (_) { return ''; } };
function coloursPicture() {
  const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1280, 720);
  g.addColorStop(0, '#0f766e'); g.addColorStop(1, '#0c4a6e');
  x.fillStyle = g; x.fillRect(0, 0, 1280, 720);
  x.fillStyle = 'rgba(255,255,255,.08)';
  [[180, 140, 220], [1120, 600, 280], [980, 90, 120]].forEach(([a, b, r]) => { x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); });
  return c.toDataURL('image/jpeg', 0.9);
}

export default function useCameraBackground({ localParticipant, camOn, say }) {
  const [kind, setKind] = useState(saved); // '' | blur | colours | picture
  const picture = useRef('');
  const run = useRef(Promise.resolve());
  const apply = useCallback(async (want) => {
    const track = localParticipant?.getTrackPublication(Track.Source.Camera)?.track;
    if (!track) return;
    const now = track.getProcessor();
    if (!want) { if (now) await track.stopProcessor(); return; }
    const lib = await import('@livekit/track-processors');
    if (!lib.supportsBackgroundProcessors()) throw new Error('unsupported');
    const o = want === 'blur' ? { mode: 'background-blur', blurRadius: 14 } : { mode: 'virtual-background', imagePath: want === 'picture' ? picture.current : coloursPicture() };
    if (now?.switchTo) await now.switchTo(o);
    else await track.setProcessor(lib.BackgroundProcessor(o));
  }, [localParticipant]);
  useEffect(() => {
    if (!camOn) return;
    run.current = run.current.then(() => apply(kind)).catch(() => {
      setKind('');
      say('The background could not be changed on this device.');
    });
  }, [camOn, kind, apply, say]);
  const choose = (k, file) => {
    if (k === 'picture') {
      if (!file?.type?.startsWith('image/')) return;
      if (picture.current) URL.revokeObjectURL(picture.current);
      picture.current = URL.createObjectURL(file);
      run.current = run.current.then(() => (kind === 'picture' && camOn ? apply('picture') : undefined)).catch(() => {});
    }
    try { if (k === 'picture') localStorage.removeItem(KEY); else localStorage.setItem(KEY, k); } catch (_) { /* storage off */ }
    setKind(k);
    if (!camOn) say('Your background is used when you start your video.');
  };
  return { kind, choose };
}
