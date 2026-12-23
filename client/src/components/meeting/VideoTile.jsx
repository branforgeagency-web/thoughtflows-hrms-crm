import React from 'react';
import { VideoTrack } from '@livekit/components-react';
import { MicOff, Pin, SignalLow, Star } from 'lucide-react';
import { hasVideo, initialsOf, nameOf, toneOf } from './meetingUtils';

// One person: their camera, or their initials when the camera is off
export default function VideoTile({ tile, isMe, hand, reaction, pinned, spotlight, host, menu, small, style, className = '', onDoubleClick }) {
  const p = tile.participant;
  const video = hasVideo(tile);
  const talking = p.isSpeaking && p.isMicrophoneEnabled;
  return (
    <div style={style} onDoubleClick={onDoubleClick} data-person={p.identity} data-video={video ? 'on' : 'off'}
      className={`group relative shrink-0 overflow-hidden rounded-xl bg-[#1f2329] ${className}`}>
      {video
        ? <VideoTrack trackRef={tile} style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000', ...(isMe ? { transform: 'scaleX(-1)' } : {}) }} />
        : (
          <div className="grid h-full w-full place-items-center">
            <span className={`grid aspect-square place-items-center rounded-full font-bold text-white ${small ? 'h-[46%] text-sm' : 'h-[38%] max-h-32 text-xl sm:text-3xl'}`} style={{ background: toneOf(p) }}>{initialsOf(p)}</span>
          </div>
        )}
      {/* Who is talking: green border, drawn above the picture */}
      <span aria-hidden="true" className={`pointer-events-none absolute inset-0 rounded-xl border-[3px] ${talking ? 'border-[#7ddc4a]' : 'border-transparent'}`} />
      {reaction && <span className={`pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 animate-bounce ${small ? 'text-2xl' : 'text-5xl'}`}>{reaction}</span>}
      {hand && <span title="Hand raised" className={`absolute left-1.5 top-1.5 rounded-lg bg-amber-400 px-1.5 ${small ? 'text-sm' : 'text-lg'}`}>✋</span>}
      <span className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-12px)] items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">
        {!p.isMicrophoneEnabled && <MicOff className="h-3 w-3 shrink-0 text-rose-400" aria-label="Muted" />}
        {pinned && <Pin className="h-3 w-3 shrink-0 text-sky-300" aria-label="Pinned" />}
        {spotlight && <Star className="h-3 w-3 shrink-0 fill-amber-300 text-amber-300" aria-label="Spotlight" />}
        {p.connectionQuality === 'poor' && <SignalLow className="h-3 w-3 shrink-0 text-amber-300" aria-label="Weak internet" />}
        <span className="truncate">{nameOf(p)}{isMe ? ' (You)' : ''}{host && !small ? ' · Host' : ''}</span>
      </span>
      {menu && <div className="absolute right-1.5 top-1.5">{menu}</div>}
    </div>
  );
}
