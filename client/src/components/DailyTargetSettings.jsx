import React, { useEffect, useMemo, useState } from 'react';
import { Target, Save, Loader2, User, Users, RotateCcw } from 'lucide-react';
import { getDailyTargetConfig, saveRoleDailyTarget, savePersonDailyTarget } from '../services/api';

// Management: daily targets by role, with individual overrides.
// The employee's combined % = Σ min(done, target) ÷ Σ target (server routes/dailyTargets.js).
const describe = (items, metrics) => Object.entries(items || {}).filter(([, v]) => v > 0)
  .map(([k, v]) => `${v} ${String(metrics[k] || k).toLowerCase()}`).join(' + ');

function ItemsEditor({ metrics, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {Object.entries(metrics).map(([k, label]) => (
        <label key={k} className="flex flex-col text-[10.5px] font-bold text-slate-500 uppercase">
          {label}
          <input
            type="number" min={0} value={value?.[k] ?? ''} placeholder="0"
            onChange={(e) => onChange({ ...(value || {}), [k]: e.target.value === '' ? '' : Number(e.target.value) })}
            className="mt-0.5 w-24 px-2 py-1.5 rounded-lg border border-slate-200 text-sm font-semibold text-slate-800 normal-case focus:outline-none focus:border-[#0e6977]"
          />
        </label>
      ))}
    </div>
  );
}

export default function DailyTargetSettings({ showToast = () => {} }) {
  const [cfg, setCfg] = useState(null);
  const [error, setError] = useState('');
  const [roleEdits, setRoleEdits] = useState({});
  const [personEdit, setPersonEdit] = useState(null); // { person, items }
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');

  const load = () => getDailyTargetConfig()
    .then((r) => { setCfg(r); setRoleEdits(Object.fromEntries(r.roles.map((x) => [x.key, x.items]))); setError(''); })
    .catch((e) => setError(e?.response?.data?.error || e.message));
  useEffect(() => { load(); }, []);

  const staff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (cfg?.staff || []).filter((s) => !q || `${s.name} ${s.role} ${s.branch}`.toLowerCase().includes(q));
  }, [cfg, search]);

  if (error) return <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>;
  if (!cfg) return <div className="p-6 text-center text-slate-400 text-sm"><Loader2 className="w-4 h-4 animate-spin inline" /> Loading daily targets…</div>;
  const metrics = cfg.metrics;

  const saveRole = async (r) => {
    setBusy(`role:${r.key}`);
    try { await saveRoleDailyTarget(r.label, roleEdits[r.key] || {}); showToast(`✓ Daily target saved for ${r.label}`); await load(); }
    catch (e) { showToast(`⚠ ${e?.response?.data?.error || e.message}`); } finally { setBusy(''); }
  };
  const savePerson = async (items) => {
    const p = personEdit.person;
    setBusy(`person:${p.name}`);
    try { await savePersonDailyTarget(p, items); showToast(`✓ ${Object.keys(items).length ? 'Individual target saved' : 'Individual target removed'} for ${p.name}`); setPersonEdit(null); await load(); }
    catch (e) { showToast(`⚠ ${e?.response?.data?.error || e.message}`); } finally { setBusy(''); }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-5 text-left">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#0e6977] text-white grid place-items-center"><Target className="w-5 h-5" /></div>
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Daily targets — by role &amp; by person</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Each employee sees one combined % on their home page: everything done ÷ everything targeted
            (each activity counted up to its target). An individual target replaces the role target for that person.
            Leave all boxes empty to remove a target.
          </p>
        </div>
      </div>

      {cfg.canSetRoles && (
        <div className="space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" />By role</div>
          {cfg.roles.length === 0 && <p className="text-sm text-slate-500">No HR roles found among active staff.</p>}
          {cfg.roles.map((r) => (
            <div key={r.key} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col lg:flex-row lg:items-end gap-3">
              <div className="lg:w-48">
                <div className="font-bold text-slate-900">{r.label}</div>
                <div className="text-[11px] text-slate-500">{r.staff} staff{r.setBy ? ` · set by ${r.setBy}` : ''}</div>
              </div>
              <div className="flex-1"><ItemsEditor metrics={metrics} value={roleEdits[r.key]} onChange={(v) => setRoleEdits({ ...roleEdits, [r.key]: v })} /></div>
              <button type="button" disabled={busy === `role:${r.key}`} onClick={() => saveRole(r)}
                className="px-3 py-2 rounded-lg bg-[#0e6977] hover:bg-[#0b5560] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer self-start lg:self-auto">
                {busy === `role:${r.key}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}Save
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"><User className="w-3.5 h-3.5" />By person</div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, role, branch…"
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs w-60 focus:outline-none focus:border-[#0e6977]" />
        </div>
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
                {['Employee', 'Role', 'Branch', 'Daily target that applies', ''].map((h) => <th key={h} className="text-left px-3 py-2 font-extrabold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.email || s.name} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-bold text-slate-900">{s.name}</td>
                  <td className="px-3 py-2 text-slate-600">{s.role || '—'}</td>
                  <td className="px-3 py-2 text-slate-600">{s.branch || '—'}</td>
                  <td className="px-3 py-2">
                    {s.applies ? (
                      <span>
                        {describe(s.applies.items, metrics)}
                        <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${s.applies.source === 'individual' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>
                          {s.applies.source === 'individual' ? 'Individual' : 'Role'}
                        </span>
                      </span>
                    ) : <span className="text-rose-600 font-semibold">No target</span>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => setPersonEdit({ person: s, items: s.individual || s.applies?.items || {} })}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 font-bold text-slate-700 cursor-pointer">
                      {s.individual ? 'Edit individual' : 'Set individual'}
                    </button>
                  </td>
                </tr>
              ))}
              {!staff.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">No staff found</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {personEdit && (
        <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setPersonEdit(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div>
              <div className="font-extrabold text-slate-900">Individual daily target · {personEdit.person.name}</div>
              <div className="text-xs text-slate-500">{personEdit.person.role}{personEdit.person.branch ? ` · ${personEdit.person.branch}` : ''} — replaces the role target for this person only.</div>
            </div>
            <ItemsEditor metrics={metrics} value={personEdit.items} onChange={(v) => setPersonEdit({ ...personEdit, items: v })} />
            <div className="flex flex-wrap justify-between gap-2">
              {personEdit.person.individual ? (
                <button type="button" onClick={() => savePerson({})} className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 flex items-center gap-1.5 cursor-pointer">
                  <RotateCcw className="w-3.5 h-3.5" />Remove — use role target
                </button>
              ) : <span />}
              <div className="flex gap-2">
                <button type="button" onClick={() => setPersonEdit(null)} className="px-3 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">Cancel</button>
                <button type="button" disabled={Boolean(busy)} onClick={() => savePerson(Object.fromEntries(Object.entries(personEdit.items || {}).filter(([, v]) => Number(v) > 0)))}
                  className="px-4 py-2 rounded-lg bg-[#0e6977] text-white text-xs font-bold disabled:opacity-60 cursor-pointer">Save</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
