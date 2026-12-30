import React, { forwardRef, Suspense, useState } from 'react';

/**
 * A dashboard section or pop-up whose code is downloaded separately from the dashboard.
 *
 *   const HrDemoDesk = lazyPart(() => import('./HrDemoDesk'));
 *   const MyRevision = lazyPart(() => import('./RevisionRecoveryDesk'), { name: 'MyRevision' });
 *   const AddLeadModal = lazyPart(() => import('./AddLeadModal'), { modal: true });
 *
 * - The dashboard shows without waiting for sections nobody has opened yet.
 * - Once the page is idle, preloadParts() downloads the rest in the background, so opening a
 *   tab needs no wait. A part already downloaded is drawn at once, without a skeleton.
 * - A closed pop-up (isOpen / open is false) downloads and draws nothing until first opened;
 *   after that it stays mounted, exactly as a normal import would.
 */
export function lazyPart(loader, { name = 'default', modal = false, fallback } = {}) {
  let Loaded = null;
  let promise = null;
  const load = () => {
    if (!promise) {
      promise = loader().then(
        (m) => { Loaded = m[name]; return { default: Loaded }; },
        (err) => { promise = null; throw err; } // a failed download can be tried again
      );
    }
    return promise;
  };
  const Lazy = React.lazy(load);

  const Part = forwardRef(function LazyPart(props, ref) {
    const closed = modal && (('isOpen' in props && !props.isOpen) || ('open' in props && !props.open));
    // Chosen on first show and kept: changing it later would remount the part and lose its state
    const [picked, setPicked] = useState(() => (closed ? null : { C: Loaded || Lazy }));
    if (!picked) {
      if (closed) return null;
      setPicked({ C: Loaded || Lazy });
      return null;
    }
    const { C } = picked;
    const withRef = ref ? { ...props, ref } : props;
    return <Suspense fallback={fallback || (modal ? null : <PartSkeleton />)}><C {...withRef} /></Suspense>;
  });
  Part.preload = load;
  return Part;
}

function PartSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4 motion-safe:animate-pulse">
      <div className="h-10 w-1/3 rounded-xl bg-slate-400/20" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-slate-400/20" />)}</div>
      <div className="h-64 rounded-2xl bg-slate-400/20" />
    </div>
  );
}

const idle = (fn) => (typeof window.requestIdleCallback === 'function'
  ? window.requestIdleCallback(fn, { timeout: 3000 })
  : setTimeout(fn, 300));

/**
 * Download parts one after another while the browser is idle. Skipped when the person asked to
 * save data or is on a very slow connection: there each part is fetched when it is opened.
 * Returns a function that stops it (use as an effect clean-up).
 */
export function preloadParts(parts, delayMs = 2500) {
  const net = typeof navigator !== 'undefined' ? navigator.connection : null;
  if (net?.saveData || /(^|-)2g$/.test(net?.effectiveType || '')) return () => {};
  let stopped = false;
  const queue = [...parts];
  const next = () => {
    if (stopped || !queue.length) return;
    idle(() => {
      if (stopped) return;
      Promise.resolve(queue.shift()?.preload?.()).catch(() => {}).finally(next);
    });
  };
  const t = setTimeout(next, delayMs);
  return () => { stopped = true; clearTimeout(t); };
}
