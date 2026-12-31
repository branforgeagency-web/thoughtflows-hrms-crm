import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

const clean = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Every typed word must be found in the page's name or its section. Names that start with the
// typed text come first. A page listed twice (item and its first tab) is shown once.
export function findPages(items, query) {
  const q = clean(query);
  if (!q) return [];
  const words = q.split(' ');
  const seen = new Set();
  return items
    .map((it, i) => {
      const name = clean(it.label);
      const all = `${name} ${clean(it.section)}`;
      if (!words.every((w) => all.includes(w))) return null;
      const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : words.every((w) => name.includes(w)) ? 2 : 3;
      return { it, rank, i };
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((r) => r.it)
    .filter((it) => !seen.has(it.id) && seen.add(it.id));
}

// Search box above the side menu of every dashboard. While something is typed, the matching pages
// take the place of the menu (children). Enter opens the first one, Esc clears.
//   items: [{ id, label, section?, icon? }] · onPick(id) · dark: for a menu on a dark colour
//   mini / onExpand: with icons only, a 🔍 icon is shown that brings the names back first
export default function MenuSearch({ items, onPick, mini = false, onExpand, dark = false, className = '', listClass = '', children }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const focusNext = useRef(false);
  const results = useMemo(() => findPages(items, query), [items, query]);

  useEffect(() => {
    if (mini) { setQuery(''); return; }
    if (focusNext.current) { focusNext.current = false; inputRef.current?.focus(); }
  }, [mini]);

  const pick = (id) => { setQuery(''); onPick(id); };

  if (mini) {
    return (
      <>
        <div className={className}>
          <button type="button" title="Search menu" aria-label="Search menu" onClick={() => { focusNext.current = true; onExpand?.(); }}
            className={`w-full h-10 rounded-xl flex items-center justify-center cursor-pointer ${dark ? 'text-slate-300 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100'}`}>
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </>
    );
  }

  const typing = Boolean(clean(query));
  return (
    <>
      <div className={className}>
        <div className={`flex items-center gap-2 h-9 px-2.5 rounded-xl border ${dark
          ? 'bg-white/10 border-white/15 text-white focus-within:border-white/50'
          : 'bg-slate-50 border-slate-200 text-slate-800 focus-within:border-slate-400 focus-within:bg-white'}`}>
          <Search className={`w-3.5 h-3.5 shrink-0 ${dark ? 'text-slate-300' : 'text-slate-400'}`} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length) { e.preventDefault(); pick(results[0].id); }
              if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); }
            }}
            placeholder="Search menu"
            aria-label="Search menu"
            autoComplete="off"
            className={`flex-1 min-w-0 bg-transparent border-0 outline-none p-0 text-xs font-medium ${dark ? 'placeholder:text-slate-300' : 'placeholder:text-slate-400'}`}
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); inputRef.current?.focus(); }} className="p-0.5 rounded shrink-0 opacity-60 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {typing ? (
        <div className={listClass} role="group" aria-label="Menu search results">
          {results.map((it, i) => {
            const Icon = it.icon;
            return (
              <button key={it.id} type="button" onClick={() => pick(it.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left cursor-pointer ${dark
                  ? `text-white hover:bg-white/15 ${i === 0 ? 'bg-white/10' : ''}`
                  : `text-slate-700 hover:bg-slate-100 ${i === 0 ? 'bg-slate-100' : ''}`}`}>
                {Icon && <Icon className="w-4 h-4 shrink-0 opacity-70" aria-hidden="true" />}
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold leading-tight">{it.label}</span>
                  {it.section && <span className="block text-[10.5px] opacity-65 leading-tight mt-0.5">{it.section}</span>}
                </span>
              </button>
            );
          })}
          {!results.length && <p className={`px-3 py-4 text-xs ${dark ? 'text-slate-300' : 'text-slate-500'}`}>No page found for “{query.trim()}”.</p>}
        </div>
      ) : children}
    </>
  );
}
