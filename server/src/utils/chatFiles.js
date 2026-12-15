import crypto from 'crypto';
import { isS3Configured, presignPutUrl, signedUrlForStoredFile } from './s3Storage.js';

// File sharing in TF Connect groups and student Messages. The browser uploads
// straight to S3 with a signed PUT link; the message stores only the key.
export const CHAT_FILE_MIME = /^(application\/pdf|image\/(jpeg|jpg|png|webp|gif)|audio\/(webm|ogg|mpeg|mp4|mp3|wav|x-m4a|aac)(;.*)?|text\/plain|application\/(msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|vnd\.ms-excel|vnd\.ms-powerpoint))$/i;
export const MAX_CHAT_FILE_BYTES = 15 * 1024 * 1024;

export function chatUploadUrl(prefix, { fileName, mimeType, fileSize }) {
  const mime = String(mimeType || '');
  const size = Number(fileSize) || 0;
  if (!CHAT_FILE_MIME.test(mime)) throw Object.assign(new Error('Share a PDF, photo, voice note, Word, Excel, PowerPoint or text file.'), { status: 400 });
  if (size > MAX_CHAT_FILE_BYTES) throw Object.assign(new Error(`This file is ${(size / 1048576).toFixed(1)} MB. The limit is 15 MB.`), { status: 413 });
  if (!isS3Configured()) throw Object.assign(new Error('File storage is not configured on the server.'), { status: 503 });
  const safe = String(fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'file';
  const storageKey = `${prefix}${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${safe}`;
  return { uploadUrl: presignPutUrl({ key: storageKey, expiresIn: 900 }), storageKey };
}

// Accept an attachment only if its key was issued for this chat's prefix
export function cleanAttachment(a, prefix) {
  if (!a || typeof a !== 'object') return null;
  const key = String(a.key || a.storageKey || '');
  if (!key.startsWith(prefix)) return null;
  if (!CHAT_FILE_MIME.test(String(a.mime || a.mimeType || ''))) return null;
  return {
    key,
    name: String(a.name || a.fileName || key.split('/').pop()).slice(0, 140),
    mime: String(a.mime || a.mimeType),
    size: Math.max(0, Number(a.size || a.fileSize) || 0)
  };
}

export const attachmentView = (a) => (a && a.key ? {
  name: a.name, mime: a.mime, size: a.size,
  url: signedUrlForStoredFile({ storageKey: a.key, expiresIn: 3600, fileName: a.name })
} : null);
