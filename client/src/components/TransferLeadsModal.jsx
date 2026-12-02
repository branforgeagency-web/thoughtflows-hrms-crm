import React, { useEffect, useMemo, useState } from 'react';
import { X, ArrowRight, Loader2, Search, CheckCircle2, AlertTriangle, Users } from 'lucide-react';
import { getLeadTransferOptions, getLeadTransferPreview, transferLeads, fixStaffNameSpellings } from '../services/api';

const STAGE_LABEL = {
  new: 'New', contacted: 'Contacted', demo_booked: 'Demo Booked', demo_attended: 'Demo Attended',
  fee_followup: 'Fee Discussion', admitted: 'Admitted', closed: 'Closed', not_mentioned: 'Not Mentioned'
};

// Move one HR's enquiries (e.g. a relieved HR) to another HR.
// Branch Head / Business Lead: own branch · HR Team Lead: own team · Dept Head: all.
export default function TransferLeadsModal({ isOpen, onClose, initialFrom = '', onDone }) {
  const [opts, setOpts] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState('');
  const [mode, setMode] = useState('open');
  const [includeDemos, setIncludeDemos] = useState(true);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [search, setSearch] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [fixing, setFixing] = useState(false);
  const [fixMsg, setFixMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setFrom(initialFrom); setTo(''); setMode('open'); setReason(''); setResult(null); setError(''); setConfirming(false);
    setLoadErr('');
    getLeadTransferOptions().then(setOpts).catch((e) => setLoadErr(e?.response?.data?.error || e.message));
  }, [isOpen, initialFrom]);

  // Enquiry list of the chosen HR (for "Choose enquiries")
  useEffect(() => {
    if (!isOpen || !from || mode !== 'selected') return;
    setPreviewLoading(true);
    setSelected(new Set());
    getLeadTransferPreview({ from, mode: 'all' })
      .then(setPreview)
      .catch((e) => setError(e?.response?.data?.error || e.message))
      .finally(() => setPreviewLoading(false));
  }, [isOpen, from, mode]);

  // Match the pre-picked HR to the list even if the name's case / spacing differs
  useEffect(() => {
    if (!opts || !from || opts.hrs.some((h) => h.name === from)) return;
    const key = from.trim().replace(/\s+/g, ' ').toLowerCase();
    const hit = opts.hrs.find((h) => h.name.trim().replace(/\s+/g, ' ').toLowerCase() === key);
    if (hit) setFrom(hit.name);
  }, [opts, from]);

  const fromRow = useMemo(() => (opts?.hrs || []).find((h) => h.name === from), [opts, from]);
  const targets = useMemo(() => (opts?.targets || []).filter((t) => t.name.toLowerCase() !== from.toLowerCase()), [opts, from]);
  const count = mode === 'open' ? (fromRow?.open || 0) : mode === 'all' ? (fromRow?.total || 0) : selected.size;
  const shownLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (preview?.leads || []).filter((l) => !q || `${l.fullName} ${l.phone} ${l.course}`.toLowerCase().includes(q));
  }, [preview, search]);

  if (!isOpen) return null;

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await transferLeads({ from, to, mode, leadIds: mode === 'selected' ? [...selected] : undefined, reason, includeDemos });
      setResult(res);
      setConfirming(false);
      if (onDone) onDone(res);
      getLeadTransferOptions().then(setOpts).catch(() => {});
    } catch (e) {
      setError(e?.response?.data?.error || e.message);
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  };

  const toggle = (id) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShownSelected = shownLeads.length > 0 && shownLeads.every((l) => selected.has(l._id));
  const fmt = (v) => { if (!v) return '—'; const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };

  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] my-auto text-left text-xs" onClick={(e) => e.stopPropagation()}>
        <div className="bg-gradient-to-r from-[#0e6977] to-indigo-600 p-5 text-white flex items-start justify-between">
          <div>
            <h3 className="text-lg font-extrabold flex items-center gap-2"><Users className="w-5 h-5" />Transfer Enquiries</h3>
            <p className="text-[11px] text-teal-50 mt-0.5">Move a relieved / left HR's enquiries to another HR{opts?.scopeLabel ? ` · ${opts.scopeLabel}` : ''}</p>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          {loadErr && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{loadErr}</div>}
          {!opts && !loadErr && <div className="py-8 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin inline" /> Loading HRs…</div>}

          {result && (
            <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 flex-shrink-0" />
              <div className="text-emerald-950">
                <div className="font-extrabold text-sm">{result.moved} enquir{result.moved === 1 ? 'y' : 'ies'} moved to {result.to}</div>
                <p className="mt-0.5">{result.demosMoved ? `${result.demosMoved} upcoming demo${result.demosMoved === 1 ? '' : 's'} moved too. ` : ''}{result.to} has been notified. Follow-up dates and history are kept.</p>
              </div>
            </div>
          )}

          {opts && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-3 items-end">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">From HR *</label>
                  <select value={from} onChange={(e) => { setFrom(e.target.value); setResult(null); }} className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold">
                    <option value="">— Select HR —</option>
                    {opts.hrs.map((h) => (
                      <option key={h.name} value={h.name}>
                        {h.status === 'Relieved' ? '⛔ ' : ''}{h.name}{h.spellings?.length ? ` (+${h.spellings.length} spelling${h.spellings.length === 1 ? '' : 's'})` : ''}{h.branch ? ` · ${h.branch}` : ''} — {h.open} pending / {h.total} total{h.status === 'Relieved' ? ' (Relieved)' : h.status === 'Not a user' ? (h.branchOnly ? ' (login deleted · this branch\'s enquiries)' : ' (no login account)') : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-400 mb-2.5 hidden sm:block" />
                <div>
                  <label className="block font-bold text-slate-600 mb-1">To HR *</label>
                  <select value={to} onChange={(e) => setTo(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold">
                    <option value="">— Select active HR —</option>
                    {targets.map((t) => <option key={t.name} value={t.name}>{t.name}{t.branch ? ` · ${t.branch}` : ''}</option>)}
                  </select>
                </div>
              </div>
              {!opts.hrs.length && <p className="text-slate-500">No HR in {opts.scopeLabel} has enquiries to move.</p>}
              {opts.hrs.length > 0 && (
                <p className="text-[10.5px] text-slate-500 leading-relaxed">
                  <strong>Pending</strong> = enquiries still being followed up (not admitted or closed) · <strong>Total</strong> = all enquiries incl. admitted &amp; closed ·
                  <strong> ⛔ Relieved</strong> = account marked relieved · <strong>+ spellings</strong> = the same person written differently (e.g. "arunashree" / "Aruna Shree"), counted as one · <strong>No login account</strong> = no staff login matches this name.
                </p>
              )}

              {/* Same person written differently on enquiries */}
              {fromRow?.spellings?.length > 0 && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-2">
                  <p className="text-sky-900">
                    <strong>{fromRow.name}</strong> is also written as{' '}
                    {fromRow.spellings.map((x, i) => <span key={x}><code className="px-1 rounded bg-white border border-sky-200">{x}</code>{i < fromRow.spellings.length - 1 ? ', ' : ''}</span>)}
                    {' '}— counted together here as one person.
                  </p>
                  {fromRow.status !== 'Not a user' && (
                    <button
                      type="button"
                      disabled={fixing}
                      onClick={async () => {
                        setFixing(true); setFixMsg(''); setError('');
                        try {
                          const r = await fixStaffNameSpellings(fromRow.name);
                          setFixMsg(`✓ Fixed ${r.updated} record${r.updated === 1 ? '' : 's'} — all now say "${r.name}" (enquiries, admissions, demos and call recordings).`);
                          const o = await getLeadTransferOptions();
                          setOpts(o);
                        } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setFixing(false); }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                    >
                      {fixing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Fix spelling everywhere → "{fromRow.name}"
                    </button>
                  )}
                </div>
              )}
              {fixMsg && <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">{fixMsg}</div>}

              {from && (
                <div className="space-y-2">
                  <label className="block font-bold text-slate-600">Which enquiries?</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      { k: 'open', t: 'Pending enquiries', d: `${fromRow?.open ?? 0} not admitted / closed yet`, rec: true },
                      { k: 'all', t: 'All enquiries', d: `${fromRow?.total ?? 0} incl. admitted & closed` },
                      { k: 'selected', t: 'Choose enquiries', d: 'Pick from the list' }
                    ].map((o) => (
                      <button key={o.k} type="button" onClick={() => setMode(o.k)} className={`text-left p-3 rounded-xl border-2 cursor-pointer ${mode === o.k ? 'border-[#0e6977] bg-teal-50' : 'border-slate-200 hover:border-teal-300'}`}>
                        <div className="font-extrabold text-slate-900">{o.t}{o.rec ? ' (recommended)' : ''}</div>
                        <div className="text-[10.5px] text-slate-500 mt-0.5">{o.d}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {from && mode === 'selected' && (
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border-b border-slate-200">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, course" className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 outline-none" />
                    </div>
                    <span className="font-bold text-slate-600 whitespace-nowrap">{selected.size} selected</span>
                  </div>
                  <div className="max-h-64 overflow-y-auto">
                    {previewLoading ? <div className="p-6 text-center text-slate-400"><Loader2 className="w-4 h-4 animate-spin inline" /> Loading…</div> : (
                      <table className="w-full">
                        <thead className="sticky top-0 bg-white">
                          <tr className="text-[10px] uppercase text-slate-500">
                            <th className="p-2 w-8"><input type="checkbox" checked={allShownSelected} onChange={() => setSelected((prev) => { const n = new Set(prev); shownLeads.forEach((l) => (allShownSelected ? n.delete(l._id) : n.add(l._id))); return n; })} /></th>
                            <th className="p-2 text-left">Enquiry</th><th className="p-2 text-left">Phone</th><th className="p-2 text-left">Course</th><th className="p-2 text-left">Stage</th><th className="p-2 text-left">Follow-up</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shownLeads.map((l) => (
                            <tr key={l._id} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => toggle(l._id)}>
                              <td className="p-2 text-center"><input type="checkbox" checked={selected.has(l._id)} readOnly /></td>
                              <td className="p-2 font-semibold text-slate-900">{l.fullName || '—'}</td>
                              <td className="p-2 font-mono">{l.phone || '—'}</td>
                              <td className="p-2 truncate max-w-[140px]">{l.course || '—'}</td>
                              <td className="p-2">{STAGE_LABEL[l.stage] || l.stage || '—'}</td>
                              <td className="p-2">{fmt(l.followUpDate)}</td>
                            </tr>
                          ))}
                          {!shownLeads.length && <tr><td colSpan={6} className="p-6 text-center text-slate-400">No enquiries</td></tr>}
                        </tbody>
                      </table>
                    )}
                  </div>
                  {preview && preview.total > (preview.leads || []).length && <p className="p-2 text-[10.5px] text-slate-500">Showing first {preview.leads.length} of {preview.total}. Use "Open" or "All" to move every enquiry.</p>}
                </div>
              )}

              {from && (
                <>
                  <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer select-none">
                    <input type="checkbox" checked={includeDemos} onChange={(e) => setIncludeDemos(e.target.checked)} className="accent-[#0e6977]" />
                    Also move their upcoming demos for these enquiries
                  </label>
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Reason (optional)</label>
                    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. HR relieved on 30 Nov" className="w-full px-3 py-2 rounded-xl border border-slate-200" />
                  </div>
                  <p className="text-[10.5px] text-slate-500">Follow-up dates, notes, call history and stage stay as they are. Admissions already credited to {from} are not changed.</p>
                </>
              )}

              {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{error}</div>}
            </>
          )}
        </div>

        {opts && (
          <div className="border-t border-slate-200 bg-slate-50 px-5 py-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            {confirming ? (
              <>
                <span className="font-bold text-slate-800">Move {count} enquir{count === 1 ? 'y' : 'ies'} from <span className="text-rose-700">{from}</span> to <span className="text-emerald-700">{to}</span>?</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setConfirming(false)} className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer">Back</button>
                  <button type="button" onClick={submit} disabled={saving} className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5">
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}Yes, move them
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-slate-500">{from && to ? `${count} enquir${count === 1 ? 'y' : 'ies'} will move` : 'Choose both HRs'}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer">Close</button>
                  <button type="button" disabled={!from || !to || !count} onClick={() => { setError(''); setConfirming(true); }} className="px-5 py-2 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white font-bold cursor-pointer disabled:opacity-50">
                    Transfer {count || ''} Enquiries
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
