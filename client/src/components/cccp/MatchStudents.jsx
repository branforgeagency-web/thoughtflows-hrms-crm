import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Link2, Loader2, RefreshCw, Search, Trash2, Undo2, X } from 'lucide-react';
import PaginationBar from '../PaginationBar';
import { StudentPicker } from './CccpStudents';
import { applyTrackerMatch, deleteTrackerRow, getTrackerMatch, getTrackerUnmatched, linkTrackerRow, runTrackerMatch, undoTrackerMatch } from '../../services/api';

// Placement Tracker → Match Students. The sheets have no student ID, so rows are linked to
// the portal's students first; then the student records are marked placed / certified.

const card = 'bg-white rounded-2xl border border-slate-200 shadow-sm';
const btnMain = 'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-bold text-white bg-[#102a45] hover:bg-[#1d3d60] disabled:opacity-50 whitespace-nowrap';
const btnPlain = 'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap';
const errText = (e) => e?.response?.data?.error || e?.message || 'Something went wrong. Please try again.';
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function Dialog({ title, children, footer, onClose }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={title}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100"><h3 className="text-base font-bold text-slate-900">{title}</h3><button type="button" aria-label="Close" onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button></div>
        <div className="px-5 py-4 text-sm text-slate-700 space-y-3">{children}</div>
        <div className="px-5 py-3 border-t border-slate-100 flex justify-end gap-2">{footer}</div>
      </div>
    </div>
  );
}

function MatchCard({ title, d }) {
  const pct = d.entries ? Math.round((d.linked / d.entries) * 100) : 0;
  return (
    <div className={`${card} p-4`}>
      <div className="flex justify-between items-baseline gap-2"><h4 className="text-sm font-bold text-slate-900">{title}</h4><span className="text-xs text-slate-500">{num(d.entries)} entries, {num(d.people)} people</span></div>
      <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-2 bg-teal-600" style={{ width: `${pct}%` }} /></div>
      <div className="mt-2 flex justify-between text-xs"><span className="text-slate-700"><b className="text-teal-700 text-base">{num(d.linked)}</b> matched ({num(d.students)} students)</span><span className="text-slate-700"><b className="text-base text-amber-700">{num(d.entries - d.linked)}</b> not matched</span></div>
    </div>
  );
}

export default function MatchStudents({ notify }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [opts, setOpts] = useState({ placed: true, offers: 'offer', cleared: true, sheetCertified: true });
  const [ask, setAsk] = useState('');
  const [kind, setKind] = useState('placed');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [list, setList] = useState(null);
  const [listErr, setListErr] = useState('');
  const [find, setFind] = useState(null);
  const [picked, setPicked] = useState(null);
  const [del, setDel] = useState(null);
  const run = useRef(0);
  const acted = useRef(0); // actions done here; a slower background answer must not replace their totals

  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [text]);
  const loadList = useCallback(async () => {
    const mine = ++run.current;
    setListErr('');
    try { const r = await getTrackerUnmatched({ kind, q, page, limit }); if (mine === run.current) { setList(r); if (page > r.pages) setPage(r.pages); } } catch (e) { if (mine === run.current) setListErr(errText(e)); }
  }, [kind, q, page, limit]);

  // One action at a time; each answers with fresh totals
  const act = async (name, fn, done) => {
    acted.current += 1;
    setBusy(name); setErr('');
    try { const r = await fn(); if (r.placed) setData(r); if (done) notify(done(r)); await loadList(); return true; } catch (e) { setErr(errText(e)); return false; } finally { setBusy(''); }
  };
  useEffect(() => {
    let live = true;
    getTrackerMatch().then((r) => {
      if (!live) return;
      setData(r);
      // Shown at once from the last reading; the newest totals follow quietly
      if (r.old) { const at = acted.current; getTrackerMatch({ fresh: 1 }).then((n) => { if (live && at === acted.current) setData(n); }).catch(() => {}); }
    }).catch((e) => { if (live) setErr(errText(e)); });
    return () => { live = false; };
  }, []);
  useEffect(() => { loadList(); }, [loadList]);

  const link = async (row, studentId, name) => {
    const ok = await act(`link-${row._id}`, async () => { await linkTrackerRow({ kind, id: row._id, studentId }); return getTrackerMatch(); }, () => `${row.name} linked to ${name} (${studentId})`);
    if (ok) { setFind(null); setPicked(null); }
  };

  if (!data) return <div className={`${card} p-10 text-center text-xs text-slate-500`}>{err ? <span className="font-semibold text-rose-700">{err}</span> : 'Loading…'}</div>;
  const c = data.changes;
  const offers = c.offers + (opts.offers === 'placed' ? c.offersDone : 0); // already "Offer Released" ones only change if Placed is chosen
  const total = (opts.placed ? c.placed : 0) + (opts.offers ? offers : 0) + (opts.cleared ? c.cleared : 0) + (opts.sheetCertified ? c.sheetCertified : 0);
  const Check = ({ k, n, title, note }) => (
    <label className="flex items-start gap-3 py-2.5 cursor-pointer"><input type="checkbox" className="mt-0.5" checked={opts[k]} onChange={(e) => setOpts({ ...opts, [k]: e.target.checked })} /><span className="flex-1 min-w-0"><span className="block text-xs font-bold text-slate-800">{title}</span><span className="block text-[11px] text-slate-500">{note}</span></span><b className="text-sm tabular-nums">{num(n)}</b></label>
  );
  return (
    <div className="space-y-4">
      {err && <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600 max-w-2xl">The sheets have no student ID. Each entry is matched to a student record by mobile number or email, and the name must agree. The student ID is then saved on the entry.</p>
        <button type="button" className={btnMain} disabled={Boolean(busy)} onClick={() => act('run', runTrackerMatch, (r) => (r.linked ? `${num(r.linked)} more entries matched` : 'No more entries could be matched by themselves'))}>{busy === 'run' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}Match students</button>
      </div>
      <div className="grid md:grid-cols-3 gap-3"><MatchCard title="Placed students" d={data.placed} /><MatchCard title="Certification cleared" d={data.certs} /><MatchCard title="Interview schedule" d={data.schedules} /></div>

      <section className={card}>
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="text-sm font-bold text-slate-900">Update student records</h3><p className="text-xs text-slate-500 mt-0.5">Student records now: {num(data.records.total)} students, {num(data.records.placed)} placed, {num(data.records.certified)} certified.</p></div>
          {data.last && <button type="button" className={btnPlain} disabled={Boolean(busy)} onClick={() => setAsk('undo')}><Undo2 className="w-3.5 h-3.5" />Undo last update</button>}
        </div>
        <div className="px-5 py-2 divide-y divide-slate-100">
          <Check k="placed" n={c.placed} title="Mark as Placed" note={`Matched students in the placed list who are Joined or have no joining status. ${num(c.placedDone)} are already marked.`} />
          <div className="flex flex-wrap items-center gap-3 py-2.5"><span className="flex-1 min-w-[200px]"><span className="block text-xs font-bold text-slate-800">Will join / Waiting for offer</span><span className="block text-[11px] text-slate-500">They have not joined yet, so choose how to show them.</span></span>
            <select aria-label="Will join or waiting for offer" value={opts.offers} onChange={(e) => setOpts({ ...opts, offers: e.target.value })} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"><option value="offer">Offer Released</option><option value="placed">Placed</option><option value="">Do not change</option></select><b className="text-sm tabular-nums">{num(offers)}</b></div>
          <Check k="cleared" n={c.cleared} title="Mark as Certified (Certification Cleared list)" note={`Saved with the certification name, such as CPC. ${num(c.clearedDone)} are already certified.`} />
          <Check k="sheetCertified" n={c.sheetCertified} title="Mark as Certified (placed list says Certified)" note="The placed list does not say which certification, so it is saved as Certified." />
          {c.notJoined > 0 && <p className="py-2.5 text-[11px] text-slate-500">{num(c.notJoined)} matched students are marked Not joined. Their placement is not changed.</p>}
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex justify-end"><button type="button" className={btnMain} disabled={!total || Boolean(busy)} onClick={() => setAsk('apply')}>{busy === 'apply' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{total ? 'Update student records' : 'Student records are up to date'}</button></div>
      </section>

      <section className={`${card} overflow-hidden`}>
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="text-sm font-bold text-slate-900">Not matched yet ({num(list?.total)})</h3><p className="text-xs text-slate-500 mt-0.5">{list?.likely ? `${num(list.likely)} have a likely student. Check the details, then press Link.` : 'Use Find student to link an entry by hand.'}</p></div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="List" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); setList(null); }} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold"><option value="placed">Placed students</option><option value="certs">Certification cleared</option></select>
            <div className="relative"><Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" /><input aria-label="Search entries" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, mobile, branch" className="h-9 pl-8 pr-3 w-52 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-teal-500" /></div>
          </div>
        </div>
        <div className="overflow-x-auto"><table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] text-slate-500"><tr><th className="px-4 py-2.5">From the sheet</th><th className="px-4 py-2.5">{kind === 'placed' ? 'Company' : 'Certification'}</th><th className="px-4 py-2.5">Likely student record</th><th className="px-4 py-2.5 text-right">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {(list?.items || []).map((r) => (
              <tr key={r._id} className="align-top">
                <td className="px-4 py-3"><b className="block text-slate-900">{r.name}</b><span className="text-slate-500">{[r.phone, r.branch, r.course].filter(Boolean).join(' · ')}</span></td>
                <td className="px-4 py-3"><span className="font-semibold text-slate-800">{r.company || r.certification || '—'}</span><span className="block text-slate-500">{r.month ? `${MONTHS[r.month - 1]} ${r.year}` : r.year}</span></td>
                <td className="px-4 py-3 space-y-2">{r.suggestions.length ? r.suggestions.map((s) => (
                  <div key={s.studentId} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2"><span className="min-w-0"><b className="block text-slate-800">{s.name} · {s.studentId}</b><span className="block text-slate-500">{[s.phone, s.branch].filter(Boolean).join(' · ')}</span><span className="block text-[11px] font-semibold text-amber-700">{s.why}</span></span>
                    <button type="button" disabled={Boolean(busy)} onClick={() => link(r, s.studentId, s.name)} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-bold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 disabled:opacity-50"><Link2 className="w-3.5 h-3.5" />Link</button></div>
                )) : <span className="text-slate-500">No student record found</span>}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap"><button type="button" className={btnPlain} onClick={() => { setPicked(null); setFind(r); }}>Find student</button><button type="button" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => setDel(r)} className="ml-1 p-2 rounded-lg align-middle text-rose-600 hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5" /></button></td>
              </tr>
            ))}
            {!list?.items?.length && <tr><td colSpan={4} className="py-10 text-center text-slate-500">{listErr ? <span className="font-semibold text-rose-700">{listErr}</span> : !list ? 'Loading…' : q ? 'No entries match this search.' : <span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600" />Every entry is matched.</span>}</td></tr>}
          </tbody></table></div>
        <div className="p-3"><PaginationBar page={page} totalPages={list?.pages || 1} totalCount={list?.total || 0} limit={limit} onPageChange={setPage} onLimitChange={(n) => { setLimit(n); setPage(1); }} itemLabel="entries" /></div>
      </section>

      {find && <Dialog title="Find student" onClose={() => setFind(null)} footer={<><button type="button" className={btnPlain} onClick={() => setFind(null)}>Cancel</button><button type="button" className={btnMain} disabled={!picked?.studentId || Boolean(busy)} onClick={() => link(find, picked.studentId, picked.name)}>Link</button></>}>
        <p className="text-xs text-slate-600">Entry: <b className="text-slate-900">{find.name}</b> {[find.phone, find.branch].filter(Boolean).join(' · ')}</p>
        <div className="min-h-[230px]"><StudentPicker value={picked} onChange={setPicked} /></div>
        {err && <p role="alert" className="text-xs font-semibold text-rose-700">{err}</p>}
      </Dialog>}
      {del && <Dialog title="Delete this entry?" onClose={() => setDel(null)} footer={<><button type="button" className={btnPlain} onClick={() => setDel(null)}>Keep</button><button type="button" className={`${btnMain} !bg-rose-600 hover:!bg-rose-700`} disabled={Boolean(busy)} onClick={async () => { await act('delete', async () => { await deleteTrackerRow(kind, del._id); return getTrackerMatch(); }, () => 'Entry deleted'); setDel(null); }}>Delete</button></>}>
        <p><b>{del.name}</b>{del.company || del.certification ? ` · ${del.company || del.certification}` : ''}. This cannot be undone, and the next sheet import will not bring it back.</p>
      </Dialog>}
      {ask === 'apply' && <Dialog title="Update student records?" onClose={() => setAsk('')} footer={<><button type="button" className={btnPlain} onClick={() => setAsk('')}>Cancel</button><button type="button" className={btnMain} disabled={Boolean(busy)} onClick={async () => { await act('apply', () => applyTrackerMatch(opts), (r) => `${num(r.updated)} student records updated`); setAsk(''); }}>{busy === 'apply' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Update</button></>}>
        <ul className="list-disc pl-5 text-xs space-y-1">
          {opts.placed && c.placed > 0 && <li>{num(c.placed)} marked Placed</li>}
          {opts.offers && offers > 0 && <li>{num(offers)} marked {opts.offers === 'placed' ? 'Placed' : 'Offer Released'}</li>}
          {opts.cleared && c.cleared > 0 && <li>{num(c.cleared)} marked Certified with the certification name</li>}
          {opts.sheetCertified && c.sheetCertified > 0 && <li>{num(c.sheetCertified)} marked Certified from the placed list</li>}
        </ul>
        <p className="text-xs">HR, trainers and the Student portal will see the new status. Placed students leave the trainers' active lists. You can undo this update.</p>
      </Dialog>}
      {ask === 'undo' && <Dialog title="Undo the last update?" onClose={() => setAsk('')} footer={<><button type="button" className={btnPlain} onClick={() => setAsk('')}>Keep it</button><button type="button" className={btnMain} disabled={Boolean(busy)} onClick={async () => { await act('undo', undoTrackerMatch, (r) => `${num(r.undone)} student records put back`); setAsk(''); }}>Undo</button></>}>
        <p className="text-xs">{num(data.last?.count)} student records updated by {data.last?.by} will go back to their earlier status. Records changed after that are left as they are.</p>
      </Dialog>}
    </div>
  );
}
