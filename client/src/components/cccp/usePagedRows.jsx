import React, { useState } from 'react';
import PaginationBar from '../PaginationBar';

// Page numbers for a list that is already loaded: 10 rows at a time.
// → { rows, bar } — map over `rows`, put `bar` under the table
export default function usePagedRows(list, itemLabel) {
  const [limit, setLimit] = useState(10);
  const [wanted, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(list.length / limit));
  const page = Math.min(wanted, pages); // the last page can disappear after a delete
  return {
    rows: list.slice((page - 1) * limit, page * limit),
    bar: <PaginationBar page={page} totalPages={pages} totalCount={list.length} limit={limit} itemLabel={itemLabel} onPageChange={setPage} onLimitChange={(n) => { setLimit(n); setPage(1); }} />
  };
}
