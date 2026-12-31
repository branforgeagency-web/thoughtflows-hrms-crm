import React, { createContext, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Menu, X } from 'lucide-react';
import MenuSearch from './MenuSearch';
import '../styles/sideMenu.css';

// ☰ button of every dashboard: one click leaves only the icons in the side menu, another click
// brings the names back. The choice is remembered on this computer, for all dashboards.
const KEY = 'tf_side_mini';
const readPref = () => {
  try { return (localStorage.getItem(KEY) ?? localStorage.getItem('hr_side_collapsed')) === '1'; } catch (_) { return false; }
};
const isWide = (px) => typeof window === 'undefined' || window.matchMedia(`(min-width: ${px}px)`).matches;

// minWidth: from this screen width the menu stands beside the page. On smaller screens it is a
// drawer with names, so it is never icons-only there.
export function useSideMenu(minWidth = 1024) {
  const [pref, setPref] = useState(readPref);
  const [wide, setWide] = useState(() => isWide(minWidth));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${minWidth}px)`);
    const on = () => { setWide(mq.matches); if (mq.matches) setOpen(false); };
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [minWidth]);
  const setMini = (next) => {
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch (_) {}
    setPref(next);
  };
  return { mini: pref && wide, wide, open, setOpen, setMini };
}

// onOpenDrawer: what to do on a small screen, for a dashboard that has its own drawer
export function MenuButton({ menu, onOpenDrawer, className = '' }) {
  const label = !menu.wide ? 'Open menu' : menu.mini ? 'Show menu names' : 'Show only menu icons';
  return (
    <button
      type="button"
      onClick={() => (menu.wide ? menu.setMini(!menu.mini) : (onOpenDrawer || (() => menu.setOpen(true)))())}
      title={label}
      aria-label={label}
      aria-expanded={menu.wide ? !menu.mini : undefined}
      className={`p-2 rounded-xl shrink-0 cursor-pointer ${className || 'text-slate-600 hover:bg-slate-100'}`}
    >
      <Menu className="w-5 h-5" aria-hidden="true" />
    </button>
  );
}

const Inside = createContext(false);

// Side menu + page, for dashboards whose pages were a row of tabs on top.
//   items: [{ key, label, icon, iconColor?, badge?, badgeBg? }]
//   menu:  pass useSideMenu() when the ☰ button is in the dashboard's own header; without it the
//          button is drawn on top of the menu
//   top:   space kept above the menu while the page scrolls (height of a sticky header)
export default function SideMenuLayout({ items, active, onChange, label = 'Menu', menu: given, top = 16, className = 'space-y-4', children }) {
  const own = useSideMenu();
  const menu = given || own;
  const nested = useContext(Inside);

  const pages = items.map((t) => ({ id: t.key, label: t.label, icon: t.icon }));
  const list = (mini, after) => items.map((t) => {
    const Icon = t.icon;
    const on = t.key === active;
    return (
      <button
        key={t.key}
        type="button"
        title={mini ? t.label : undefined}
        aria-current={on ? 'page' : undefined}
        onClick={() => { onChange(t.key); after?.(); }}
        className={`tf-item tf-center w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-left transition-colors cursor-pointer ${
          on ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'}`}
      >
        {Icon && <Icon className={`w-4 h-4 shrink-0 ${on ? 'text-white' : t.iconColor || 'text-slate-500'}`} aria-hidden="true" />}
        <span className="tf-label min-w-0">{t.label}</span>
        {t.badge ? <span className={`tf-badge ml-auto min-w-[18px] px-1.5 rounded-full text-[10px] font-bold leading-[18px] text-center text-white ${t.badgeBg || 'bg-amber-500'}`}>{t.badge}</span> : null}
      </button>
    );
  });

  // A desk opened inside another desk keeps its pages on top: two side menus would crowd the page
  if (nested) {
    return (
      <>
        <nav aria-label={label} className="flex flex-wrap items-center gap-1.5 [&>button]:w-auto [&>button]:border [&>button]:border-slate-200">{list(false)}</nav>
        {children}
      </>
    );
  }

  return (
    <Inside.Provider value>
      <div className="lg:flex lg:items-start lg:gap-5">
        {menu.wide ? (
          <aside className={`tf-side ${menu.mini ? 'tf-mini' : ''} w-60 shrink-0 sticky overflow-y-auto bg-white border border-slate-200/90 rounded-2xl p-2.5 shadow-sm`}
            style={{ top, maxHeight: `calc(100vh - ${top + 16}px)`, scrollbarWidth: 'thin' }}>
            {!given && (
              <div className="tf-center flex items-center gap-1 pb-1.5 mb-1.5 border-b border-slate-100">
                <MenuButton menu={menu} />
                <span className="tf-label text-[10px] font-black uppercase tracking-widest text-slate-400">Menu</span>
              </div>
            )}
            <MenuSearch mini={menu.mini} onExpand={() => menu.setMini(false)} items={pages} onPick={onChange} className="pb-2" listClass="space-y-1">
              <nav aria-label={label} className="space-y-1">{list(menu.mini)}</nav>
            </MenuSearch>
          </aside>
        ) : !given && (
          <div className="mb-3 inline-flex items-center rounded-xl bg-white border border-slate-200 pr-3 text-xs font-bold text-slate-700">
            <MenuButton menu={menu} />{items.find((t) => t.key === active)?.label || 'Menu'}
          </div>
        )}
        <div className={`min-w-0 flex-1 ${className}`}>{children}</div>
      </div>
      {!menu.wide && menu.open && createPortal(
        <div className="fixed inset-0 z-[90] font-sans">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => menu.setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white p-3 overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-1 pb-2">
              <span className="text-xs font-black uppercase tracking-widest text-slate-400">Menu</span>
              <button type="button" aria-label="Close menu" onClick={() => menu.setOpen(false)} className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <MenuSearch items={pages} onPick={(key) => { onChange(key); menu.setOpen(false); }} className="pb-2" listClass="space-y-1">
              <nav aria-label={label} className="space-y-1">{list(false, () => menu.setOpen(false))}</nav>
            </MenuSearch>
          </aside>
        </div>, document.body)}
    </Inside.Provider>
  );
}
