export const num = (n) => (n == null ? '–' : Number(n).toLocaleString('en-IN'));
export const inrFull = (n) => (n == null ? '–' : `${n < 0 ? '-' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`);
export const inr = (n) => {
  if (n == null) return '–';
  const v = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (v >= 10000000) return `${sign}₹${(v / 10000000).toFixed(2)} Cr`;
  if (v >= 100000) return `${sign}₹${(v / 100000).toFixed(2)} L`;
  return inrFull(n);
};
export const dayText = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : d || '–');
// short: for cards and chart labels · full: for tables
export const show = (v, f, full = false) => (v == null || v === '' ? '–' : f === 'inr' ? (full ? inrFull(v) : inr(v)) : f === 'pct' ? `${v}%` : f === 'day' ? dayText(v) : typeof v === 'number' ? num(v) : v);
export const isNumber = (f) => ['num', 'inr', 'pct'].includes(f);

export const PANEL = 'rounded-2xl border border-[#d6ddec] bg-white';
export const RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#21409a]';
export const SERIES = ['#2b50b8', '#bd861c', '#c5cee2']; // the third is only ever "everything else"
