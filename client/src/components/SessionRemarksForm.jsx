import React from 'react';

// Trainer's remarks on a class session, written after the class ends.
// Controlled: value = { coverage, tags, remarks, nextPlan, shareWithStudents }
export const REMARK_COVERAGE = [
  { v: 'completed', label: 'Topic completed', on: 'bg-emerald-600 text-white border-emerald-600' },
  { v: 'partial', label: 'Partly covered', on: 'bg-amber-500 text-white border-amber-500' },
  { v: 'not_covered', label: 'Not covered', on: 'bg-rose-600 text-white border-rose-600' }
];
export const REMARK_COVERAGE_LABEL = Object.fromEntries(REMARK_COVERAGE.map((c) => [c.v, c.label]));
export const REMARK_TAGS = [
  'Students engaged', 'Good doubt clearing', 'Practice done', 'Low participation',
  'Many students late', 'Low attendance', 'Revision needed', 'Audio / network issue'
];

export const emptyRemarks = (r) => ({
  coverage: r?.coverage || '',
  tags: Array.isArray(r?.tags) ? [...r.tags] : [],
  remarks: r?.remarks || '',
  nextPlan: r?.nextPlan || '',
  shareWithStudents: Boolean(r?.shareWithStudents)
});
export const hasRemarks = (v) => Boolean(v && (v.coverage || (v.tags || []).length || String(v.remarks || '').trim() || String(v.nextPlan || '').trim()));

const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white';

export default function SessionRemarksForm({ value, onChange, compact = false }) {
  const v = value || emptyRemarks();
  const set = (patch) => onChange({ ...v, ...patch });
  const toggleTag = (t) => set({ tags: v.tags.includes(t) ? v.tags.filter((x) => x !== t) : [...v.tags, t] });
  return (
    <div className="space-y-3">
      <div>
        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Session topic</div>
        <div className="flex flex-wrap gap-1.5">
          {REMARK_COVERAGE.map((c) => (
            <button key={c.v} type="button" onClick={() => set({ coverage: v.coverage === c.v ? '' : c.v })}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${v.coverage === c.v ? c.on : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">How the class went</div>
        <div className="flex flex-wrap gap-1.5">
          {REMARK_TAGS.map((t) => {
            const on = v.tags.includes(t);
            return (
              <button key={t} type="button" onClick={() => toggleTag(t)}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition ${on ? 'bg-teal-50 border-teal-500 text-teal-800' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                {on ? '✓ ' : ''}{t}
              </button>
            );
          })}
        </div>
      </div>
      <label className="block">
        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1.5">Remarks</span>
        <textarea rows={compact ? 2 : 3} maxLength={2000} value={v.remarks} onChange={(e) => set({ remarks: e.target.value })}
          placeholder="What was covered, how students did, anything to follow up…" className={inputCls} />
      </label>
      <label className="block">
        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1.5">Plan for next class (optional)</span>
        <input maxLength={500} value={v.nextPlan} onChange={(e) => set({ nextPlan: e.target.value })}
          placeholder="e.g. Revise E/M levels, then start Modifiers" className={inputCls} />
      </label>
      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
        <input type="checkbox" checked={v.shareWithStudents} onChange={(e) => set({ shareWithStudents: e.target.checked })} className="accent-teal-600 w-4 h-4" />
        Share remarks &amp; next-class plan with the batch <span className="text-slate-400">(otherwise only you and the training heads see them)</span>
      </label>
    </div>
  );
}
