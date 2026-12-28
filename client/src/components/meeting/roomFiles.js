import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoomContext } from '@livekit/components-react';

// Files in the chat go straight from person to person through the call: nothing is stored on the
// server, so someone who joins later doesn't get them.
const TOPIC = 'tf-file';
export const FILE_MAX = 10 * 1024 * 1024;
const OK = /\.(pdf|png|jpe?g|webp|gif|docx?|xlsx?|pptx?|csv|txt)$/i;
export const FILE_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt';
const PICTURE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const message = (from, name, blob, extra) => ({ id: `file-${from.identity}-${Date.now()}-${Math.random()}`, from, message: `📎 ${name}`, timestamp: Date.now(), file: { name, size: blob.size, url: URL.createObjectURL(blob), picture: name.split('.').pop().toLowerCase() in PICTURE }, ...extra });

// maySend(identity): checked by everyone who receives, so the rule can't be skipped by the sender
export default function useRoomFiles({ maySend, say }) {
  const room = useRoomContext();
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(0); // 0 = nothing, else percent
  const ok = useRef(maySend);
  ok.current = maySend;
  useEffect(() => {
    if (!room) return undefined;
    const urls = [];
    const add = (m) => { urls.push(m.file.url); setFiles((l) => [...l, m]); };
    room.registerByteStreamHandler(TOPIC, async (reader, { identity }) => {
      const { name = '', size = 0, attributes } = reader.info || {};
      const from = room.remoteParticipants.get(identity);
      if (!from || !ok.current(identity) || !OK.test(name) || !(size > 0 && size <= FILE_MAX)) return;
      try {
        const parts = await reader.readAll();
        const blob = new Blob(parts, { type: PICTURE[name.split('.').pop().toLowerCase()] || 'application/octet-stream' });
        if (blob.size <= FILE_MAX) add(message(from, name.slice(-120), blob, attributes?.private ? { private: 'to you' } : {}));
      } catch (_) { say(`"${name}" did not arrive completely.`); }
    });
    return () => { room.unregisterByteStreamHandler(TOPIC); urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [room, say]);
  const send = useCallback(async (file, to) => {
    if (!file) return;
    if (!OK.test(file.name)) { say('Only PDF, Word, Excel, PowerPoint, text and picture files can be sent.'); return; }
    if (!file.size || file.size > FILE_MAX) { say('The file must be smaller than 10 MB.'); return; }
    setSending(1);
    try {
      await room.localParticipant.sendFile(file, { topic: TOPIC, mimeType: file.type, onProgress: (p) => setSending(Math.max(1, Math.round(p * 100))), ...(to ? { destinationIdentities: [to.identity], attributes: { private: '1' } } : {}) });
      setFiles((l) => [...l, message(room.localParticipant, file.name, file, to ? { private: `to ${to.name || to.identity}` } : {})]);
    } catch (_) { say('The file could not be sent. Please try again.'); } finally { setSending(0); }
  }, [room, say]);
  return { files, send, sending };
}
