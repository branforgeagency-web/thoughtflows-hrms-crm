import React, { useCallback, useEffect, useState } from 'react';
import { Target, RefreshCw } from 'lucide-react';
import { getMyDailyTarget, onDataUpdate } from '../services/api';

// Today's combined daily-target achievement for the signed-in employee:
// one percentage and one progress bar. The target is picked automatically on the
// server (individual assignment → the employee's role → none) and the numbers
// come from today's calls, admissions, follow-ups, demos and enquiries.
const tone = (p) => (p >= 100 ? { bar: 'bg-emerald-500', text: 'text-emerald-700' }
  : p >= 75 ? { bar: 'bg-teal-500', text: 'text-[#0e6977]' }
    : p >= 50 ? { bar: 'bg-amber-500', text: 'text-amber-700' }
      : { bar: 'bg-rose-500', text: 'text-rose-600' });

export default function DailyTargetCard({ hideWhenNone = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    getMyDailyTarget()
      .then((r) => { setData(r); setError(''); })
      .catch((e) => setError(e?.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 2 * 60 * 1000);
    const off = onDataUpdate((e) => { if (['calls', 'leads', 'students', 'demos', 'recordings'].includes(e)) load(); });
    return () => { clearInterval(t); off(); };
  }, [load]);

  if (error) return null; // never block the home page
  if (!data) return <div className="h-[88px] rounded-2xl border border-slate-200 bg-white animate-pulse" />;

  if (!data.plan) {
    if (hideWhenNone) return null;
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-4 flex items-center gap-3 text-left">
        <Target className="w-5 h-5 text-slate-400" />
        <div className="text-xs text-slate-500">
          <span className="font-bold text-slate-700">No daily target set for you yet.</span> Management sets daily targets for each role or person.
        </div>
      </div>
    );
  }

  const pct = data.pct ?? 0;
  const t = tone(pct);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 text-left shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-500">
            <Target className="w-4 h-4 text-[#0e6977]" />Today's target achievement
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">{data.plan.label}</div>
        </div>
        <div className="flex items-center gap-2">
          <div className={`text-3xl font-black font-mono leading-none ${t.text}`}>{pct.toFixed(2)}%</div>
          <button type="button" onClick={load} title="Refresh" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
      <div className="mt-3 h-3 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full transition-all duration-500 ${t.bar}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
        {data.items.map((i) => (
          <span key={i.metric}>
            {i.label}: <b className={i.done >= i.target ? 'text-emerald-700' : 'text-slate-900'}>{i.done}</b><span className="text-slate-400"> / {i.target}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
