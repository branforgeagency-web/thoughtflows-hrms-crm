import React, { useEffect, useState } from 'react';

// TF Connect avatar: the student's uploaded photo, otherwise a default avatar by
// their registered gender. If the photo link fails to load (expired, removed,
// offline) it switches to the default — never a broken or empty image.
const svg = (body, bg) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${bg}"/>${body}</svg>`
)}`;

const MALE = svg(
  '<circle cx="60" cy="47" r="22" fill="#f1c7a5"/>'
  + '<path d="M37 44c0-16 11-24 23-24s24 7 24 23c-4-6-9-9-15-9-8 0-14 3-32 10z" fill="#2f3b4c"/>'
  + '<path d="M18 120c3-25 20-38 42-38s39 13 42 38z" fill="#0d9488"/>'
  + '<path d="M50 82l10 14 10-14z" fill="#ffffff"/>',
  '#dff3f1'
);
const FEMALE = svg(
  '<path d="M30 70c-2-30 10-50 30-50s32 20 30 50c-6 6-12 9-18 9H48c-6 0-12-3-18-9z" fill="#3a2a2a"/>'
  + '<circle cx="60" cy="48" r="21" fill="#f1c7a5"/>'
  + '<path d="M38 46c2-14 11-21 22-21s21 7 23 21c-8-2-16-7-21-14-5 7-13 12-24 14z" fill="#3a2a2a"/>'
  + '<path d="M18 120c3-25 20-38 42-38s39 13 42 38z" fill="#db5a8a"/>',
  '#fde8f0'
);
const NEUTRAL = svg(
  '<circle cx="60" cy="47" r="22" fill="#94a3b8"/>'
  + '<path d="M18 120c3-25 20-38 42-38s39 13 42 38z" fill="#94a3b8"/>',
  '#e2e8f0'
);

export const defaultAvatar = (gender) => (gender === 'female' ? FEMALE : gender === 'male' ? MALE : NEUTRAL);

export default function SocialAvatar({ photo, gender, name = '', size = 40, ring = false, className = '' }) {
  const fallback = defaultAvatar(gender);
  const [src, setSrc] = useState(photo || fallback);
  useEffect(() => { setSrc(photo || fallback); }, [photo, fallback]);
  return (
    <img
      src={src}
      alt={name ? `${name}'s profile picture` : 'Profile picture'}
      width={size}
      height={size}
      loading="lazy"
      onError={() => { if (src !== fallback) setSrc(fallback); }}
      className={`rounded-full object-cover bg-slate-100 flex-shrink-0 ${ring ? 'ring-2 ring-offset-2 ring-teal-500' : ''} ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
