import React, { useCallback, useRef, useState } from 'react';

// Long lists: the first rows are drawn at once and the next ones just before the person scrolls
// to them. Drawing thousands of rows together froze the page for seconds. Totals and filters
// still work on the whole list; only the drawing is spread out.
//   const { shown, more } = useMoreRows(list);
//   {shown.map(…)}{more}            more = the "load more" line, null when all rows are drawn
//   useMoreRows(list, { columns: 7 }) inside a <tbody>
export function useMoreRows(list, { step = 60, columns = 0 } = {}) {
  const [count, setCount] = useState(step);
  const watcher = useRef(null);
  const next = useCallback(() => setCount((c) => c + step), [step]);
  const watch = useCallback((el) => {
    watcher.current?.disconnect();
    watcher.current = null;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    watcher.current = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) next(); }, { rootMargin: '600px' });
    watcher.current.observe(el);
  }, [next]);
  const left = list.length - count;
  if (left <= 0) return { shown: list, more: null };
  // key: a new line after each step, so it is watched again even when it never left the screen
  const button = (
    <button type="button" onClick={next} className="w-full py-2 text-[11px] font-bold text-teal-700 hover:underline cursor-pointer">
      Show more ({left.toLocaleString('en-IN')} left)
    </button>
  );
  return {
    shown: list.slice(0, count),
    more: columns
      ? <tr key={`more-${count}`} ref={watch}><td colSpan={columns}>{button}</td></tr>
      : <div key={`more-${count}`} ref={watch}>{button}</div>
  };
}
