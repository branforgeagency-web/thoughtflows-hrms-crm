import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Long tables: draw one page of rows at a time. Thousands of rows at once froze the page.
//   const pager = useRowPager(list, 'filters as text');  pager.rows.map(…)  <RowPager {...pager} />
// Goes back to page 1 when the filters (resetKey) change, not when the list is refreshed.
export function useRowPager(list, resetKey = '', size = 50) {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [resetKey]);
  const pages = Math.max(1, Math.ceil(list.length / size));
  const now = Math.min(page, pages);
  const from = (now - 1) * size;
  return { rows: list.slice(from, from + size), page: now, pages, total: list.length, from, setPage, size };
}

export default function RowPager({ rows, page, pages, total, from, setPage }) {
  if (pages < 2) return null;
  const btn = 'inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-default';
  return (
    <nav aria-label="Table pages" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs text-slate-600">
      <span>{(from + 1).toLocaleString('en-IN')}–{(from + rows.length).toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</span>
      <span className="flex items-center gap-2">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="w-3.5 h-3.5" />Previous</button>
        <span>Page {page} of {pages}</span>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next<ChevronRight className="w-3.5 h-3.5" /></button>
      </span>
    </nav>
  );
}
