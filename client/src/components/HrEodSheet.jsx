import React from 'react';
import { RefreshCw, Plus, Trash2, Camera, X } from 'lucide-react';
import HrBranchEodView from './HrBranchEodView';

// ============================================================================
// HR Executive daily EOD sheet — same sections as the HR team's EOD sheet:
//   Calls list · Chatting data · Demo / Walk-in data · Production data (leads by
//   branch) · Fee collection data · Companies & colleges · Placements / results
//   (with photo) · Slot booking · Other work (descriptive)
// <HrEodSheet>      editable form (the HR's own EOD)
// <HrEodSheetView>  read-only view (HR Head / Branch Head / TL reviewing a report)
// ============================================================================

export const CALL_ROWS = [
  ['newCalls', 'New calls'],
  ['followUpCalls', 'Follow up calls'],
  ['ownFetchups', 'Own Fetchups'],
  ['productionCalls', 'Total Production calls', true],
  ['unproductiveCalls', 'Total Unproductive calls'],
  ['repeatCalls', 'Repeat calls (same student)'],
  ['aiPendingCalls', 'Awaiting AI analysis'],
  ['pendingFeeCalls', 'Pending fee calls'],
  ['existingStudentCalls', 'Existing student calls'],
  ['collegeCalls', 'College Call'],
  ['collegeVisits', 'No of College Visit'],
  ['collegeSeminars', 'No of College Seminar'],
  ['totalCalls', 'Total calls', true],
  ['validCalls', 'Total Valid calls', true],
  ['slotPaymentCount', 'Slot payment count']
];
export const CHAT_ROWS = [['facebook', 'Face book'], ['linkedin', 'Linked In'], ['insta', 'Insta'], ['fbShares', 'FB Shares'], ['instaPost', 'Insta Post']];
export const DEMO_ROWS = [['newEnquiries', 'New Enquiries'], ['existingEnquiries', 'Existing Enquiries'], ['onlineDemoAttended', 'Online demo - Attended'], ['offlineDemoAttended', 'Offline demo - Attended']];
export const BRANCH_ROWS = ['SVM', 'HOPES', 'TRICHY', 'SALEM', 'AMPT', 'DSNR', 'TVM', 'KOCHI', 'GANDHIPURAM', 'ONLINE', 'TPT', 'VIZAG', 'PUNE', 'THENI', 'KOLLAPUR', 'OTHER'];
const FEE_MODES = ['UPI / GPay / PhonePe', 'Cash', 'Bank Transfer'];

const n = (v) => Math.max(0, Number(v) || 0);
const inr = (v) => `₹${Math.round(n(v)).toLocaleString('en-IN')}`;

export const emptyEodSheet = () => ({
  calls: Object.fromEntries(CALL_ROWS.map(([k]) => [k, 0])),
  chatting: Object.fromEntries(CHAT_ROWS.map(([k]) => [k, { msgs: 0, positive: 0, friends: 0 }])),
  demo: Object.fromEntries(DEMO_ROWS.map(([k]) => [k, 0])),
  production: Object.fromEntries(BRANCH_ROWS.map((b) => [b, 0])),
  leadsTillDate: 0,
  fees: [],
  colleges: [],
  placements: [],
  slots: [],
  otherWork: ''
});

// Totals, same formulas as the sheet:
//   Production = New + Follow up · Valid = Production + Pending fee + Existing student + College
//   Total calls = Valid + Unproductive
export function withTotals(sheet) {
  const s = { ...emptyEodSheet(), ...(sheet || {}) };
  const c = { ...emptyEodSheet().calls, ...(s.calls || {}) };
  c.productionCalls = n(c.newCalls) + n(c.followUpCalls);
  c.validCalls = c.productionCalls + n(c.pendingFeeCalls) + n(c.existingStudentCalls) + n(c.collegeCalls);
  // Total = every call recording uploaded today (valid + unproductive + repeats)
  c.totalCalls = c.validCalls + n(c.unproductiveCalls) + n(c.repeatCalls) + n(c.aiPendingCalls);
  const chatting = { ...emptyEodSheet().chatting, ...(s.chatting || {}) };
  const demo = { ...emptyEodSheet().demo, ...(s.demo || {}) };
  const production = { ...emptyEodSheet().production, ...(s.production || {}) };
  const fees = Array.isArray(s.fees) ? s.fees : [];
  return {
    ...s, calls: c, chatting, demo, production,
    totalChats: CHAT_ROWS.reduce((t, [k]) => t + n(chatting[k]?.msgs), 0),
    demoTotal: DEMO_ROWS.reduce((t, [k]) => t + n(demo[k]), 0),
    productionTotal: BRANCH_ROWS.reduce((t, b) => t + n(production[b]), 0),
    feeTotals: { newAmt: fees.reduce((t, r) => t + n(r.newAmt), 0), oldAmt: fees.reduce((t, r) => t + n(r.oldAmt), 0) }
  };
}

// Applies what the app counted (demo / walk-in, leads by branch, fee receipts) to a sheet
export function applyPrefill(sheet, pre) {
  if (!pre) return sheet;
  const s = { ...emptyEodSheet(), ...(sheet || {}) };
  const production = { ...emptyEodSheet().production };
  Object.entries(pre.production || {}).forEach(([k, v]) => { production[k] = n(v); });
  return {
    ...s,
    demo: { ...s.demo, ...Object.fromEntries(Object.entries(pre.demo || {}).map(([k, v]) => [k, n(v)])) },
    production,
    leadsTillDate: n(pre.leadsTillDate),
    fees: (pre.fees || []).length ? pre.fees.map((r) => ({ ...r })) : (s.fees || []),
    prefilled: { at: new Date().toISOString(), appCalls: n(pre.appCalls) }
  };
}

// Small JPEG data URL from a picked photo (keeps the report light)
const photoToDataUrl = (file, maxSide = 640) => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL('image/jpeg', 0.72));
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image')); };
  img.src = url;
});

// ---- small building blocks ----
const ACCENT = {
  yellow: { bar: 'bg-indigo-500', chip: 'bg-indigo-50 text-indigo-700' },
  teal: { bar: 'bg-violet-500', chip: 'bg-violet-50 text-violet-700' },
  green: { bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700' },
  orange: { bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-700' }
};
const Box = ({ title, tone = 'yellow', children, className = '' }) => (
  <section className={`rounded-2xl border border-slate-200/80 overflow-hidden bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>
    <header className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-100">
      <span className={`w-1.5 h-4 rounded-full ${(ACCENT[tone] || ACCENT.yellow).bar}`} />
      <h4 className="text-[13px] font-bold text-slate-800 tracking-tight">{title}</h4>
    </header>
    {children}
  </section>
);
const Th = ({ children, className = '' }) => <th className={`bg-slate-50/80 text-slate-500 text-[10px] font-bold uppercase tracking-wider px-4 py-2 text-left ${className}`}>{children}</th>;
const Td = ({ children, className = '' }) => <td className={`border-t border-slate-100 px-4 py-1.5 text-xs text-slate-700 ${className}`}>{children}</td>;
const NumIn = ({ value, onChange, disabled }) => (
  <input type="number" min="0" value={value ?? 0} disabled={disabled}
    onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
    className="w-20 text-right font-mono font-bold bg-slate-50 border border-slate-200 rounded-md px-1.5 py-0.5 outline-none focus:border-[#0e6977] focus:bg-white disabled:bg-transparent disabled:border-transparent" />
);
const TextIn = ({ value, onChange, placeholder = '', disabled, className = '' }) => (
  <input value={value ?? ''} disabled={disabled} placeholder={placeholder}
    onChange={(e) => onChange(e.target.value)}
    className={`w-full bg-slate-50 border border-slate-200 rounded-md px-1.5 py-0.5 text-xs outline-none focus:border-[#0e6977] focus:bg-white disabled:bg-transparent disabled:border-transparent ${className}`} />
);
const AddRow = ({ onClick, label }) => (
  <button type="button" onClick={onClick} className="m-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-slate-300 text-[11px] font-bold text-slate-600 hover:bg-slate-50">
    <Plus className="w-3 h-3" /> {label}
  </button>
);
const DelBtn = ({ onClick }) => (
  <button type="button" onClick={onClick} title="Remove row" className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5" /></button>
);

// ============================================================================
export default function HrEodSheet({ sheet, onChange, readOnly = false, onRefreshFromApp = null, refreshing = false, saveState = '', hideOtherWork = false }) {
  const s = withTotals(sheet);
  const set = (patch) => onChange && onChange({ ...(sheet || emptyEodSheet()), ...patch });
  const setCall = (k, v) => set({ calls: { ...s.calls, [k]: v } });
  const setChat = (k, f, v) => set({ chatting: { ...s.chatting, [k]: { ...s.chatting[k], [f]: v } } });
  const setRow = (list, i, patch) => set({ [list]: (s[list] || []).map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const addRow = (list, row) => set({ [list]: [...(s[list] || []), row] });
  const delRow = (list, i) => set({ [list]: (s[list] || []).filter((_, j) => j !== i) });
  const ro = readOnly || Boolean(sheet?.auto);
  // Automatic EOD: sections the app has no record of are left out
  const auto = Boolean(sheet?.auto);
  const AUTO_HIDDEN_CALLS = ['collegeCalls', 'collegeVisits', 'collegeSeminars'];

  const pickPhoto = async (i, file) => {
    if (!file) return;
    try { setRow('placements', i, { photo: await photoToDataUrl(file) }); } catch (e) { alert(e.message); }
  };

  return (
    <div className="space-y-4">
      {!ro && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="text-slate-500">
            Demo / walk-in, leads by branch and fee collection are filled from today&apos;s app records — check and correct them.
            {s.prefilled?.appCalls ? <> The app logged <b>{s.prefilled.appCalls}</b> call(s) today.</> : null}
          </div>
          <div className="flex items-center gap-2">
            {saveState && <span className="font-semibold text-slate-400">{saveState}</span>}
            {onRefreshFromApp && (
              <button type="button" onClick={onRefreshFromApp} disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh from app
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* CALLS LIST */}
        <Box title="Calls list">
          <table className="w-full">
            <thead><tr><Th>Calls list</Th><Th className="text-right">Count</Th></tr></thead>
            <tbody>
              {CALL_ROWS.filter(([k]) => !(auto && AUTO_HIDDEN_CALLS.includes(k))).map(([k, label, computed]) => (
                <tr key={k} className={computed ? 'bg-indigo-50/50 text-indigo-950' : ''}>
                  <Td className={computed ? 'font-extrabold' : ''}>{label}</Td>
                  <Td className="text-right">
                    {computed || ro ? <span className="font-mono font-black">{n(s.calls[k])}</span> : <NumIn value={s.calls[k]} onChange={(v) => setCall(k, v)} />}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>

        <div className="space-y-4">
          {/* CHATTING DATA */}
          {!auto && <Box title="Chatting data">
            <table className="w-full">
              <thead><tr><Th>Social media</Th><Th className="text-right">Msgs</Th><Th className="text-right">Positive response</Th><Th className="text-right">Friends list</Th></tr></thead>
              <tbody>
                {CHAT_ROWS.map(([k, label]) => (
                  <tr key={k}>
                    <Td>{label}</Td>
                    {['msgs', 'positive', 'friends'].map((f) => (
                      <Td key={f} className="text-right">{ro ? <span className="font-mono font-bold">{n(s.chatting[k]?.[f])}</span> : <NumIn value={s.chatting[k]?.[f]} onChange={(v) => setChat(k, f, v)} />}</Td>
                    ))}
                  </tr>
                ))}
                <tr className="bg-indigo-50/50"><Td className="font-extrabold">Total chats</Td><Td className="text-right font-mono font-black">{s.totalChats}</Td><Td /><Td /></tr>
              </tbody>
            </table>
          </Box>}

          {/* DEMO / WALKIN DATA */}
          <Box title="Demo / Walk-in data">
            <table className="w-full">
              <thead><tr><Th>Demo / walk-in</Th><Th className="text-right">Count</Th></tr></thead>
              <tbody>
                {DEMO_ROWS.map(([k, label]) => (
                  <tr key={k}><Td>{label}</Td><Td className="text-right">{ro ? <span className="font-mono font-bold">{n(s.demo[k])}</span> : <NumIn value={s.demo[k]} onChange={(v) => set({ demo: { ...s.demo, [k]: v } })} />}</Td></tr>
                ))}
                <tr className="bg-indigo-50/50"><Td className="font-extrabold">Total</Td><Td className="text-right font-mono font-black">{s.demoTotal}</Td></tr>
              </tbody>
            </table>
          </Box>
        </div>

        {/* PRODUCTION DATA */}
        <Box title="Enquiries by branch (production)">
          <table className="w-full">
            <thead><tr><Th>Enquiries</Th><Th className="text-right">Count</Th></tr></thead>
            <tbody>
              {BRANCH_ROWS.filter((b) => b !== 'OTHER' || n(s.production.OTHER) > 0 || !ro).map((b) => (
                <tr key={b}><Td>{b}</Td><Td className="text-right">{ro ? <span className="font-mono font-bold">{n(s.production[b])}</span> : <NumIn value={s.production[b]} onChange={(v) => set({ production: { ...s.production, [b]: v } })} />}</Td></tr>
              ))}
              <tr className="bg-indigo-50/50"><Td className="font-extrabold">Total</Td><Td className="text-right font-mono font-black">{s.productionTotal}</Td></tr>
              <tr className="bg-indigo-50/50"><Td className="font-extrabold">No of enquiries till date</Td><Td className="text-right">{ro ? <span className="font-mono font-black">{n(s.leadsTillDate)}</span> : <NumIn value={s.leadsTillDate} onChange={(v) => set({ leadsTillDate: v })} />}</Td></tr>
            </tbody>
          </table>
        </Box>

        {/* FEE COLLECTION DATA */}
        <Box title="Fee collection data">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px]">
              <thead><tr><Th>Name</Th><Th>Contact</Th><Th className="text-right">New</Th><Th className="text-right">Old</Th><Th>Mode</Th>{!ro && <Th />}</tr></thead>
              <tbody>
                {(s.fees || []).map((r, i) => (
                  <tr key={i}>
                    <Td>{ro ? r.name : <TextIn value={r.name} onChange={(v) => setRow('fees', i, { name: v })} />}</Td>
                    <Td>{ro ? r.contact : <TextIn value={r.contact} onChange={(v) => setRow('fees', i, { contact: v })} />}</Td>
                    <Td className="text-right">{ro ? <span className="font-mono">{inr(r.newAmt)}</span> : <NumIn value={r.newAmt} onChange={(v) => setRow('fees', i, { newAmt: v })} />}</Td>
                    <Td className="text-right">{ro ? <span className="font-mono">{inr(r.oldAmt)}</span> : <NumIn value={r.oldAmt} onChange={(v) => setRow('fees', i, { oldAmt: v })} />}</Td>
                    <Td>{ro ? r.mode : (
                      <select value={r.mode || ''} onChange={(e) => setRow('fees', i, { mode: e.target.value })} className="bg-slate-50 border border-slate-200 rounded-md px-1 py-0.5 text-xs">
                        <option value="">—</option>
                        {[...new Set([...FEE_MODES, ...(r.mode ? [r.mode] : [])])].map((m) => <option key={m}>{m}</option>)}
                      </select>
                    )}</Td>
                    {!ro && <Td><DelBtn onClick={() => delRow('fees', i)} /></Td>}
                  </tr>
                ))}
                {!(s.fees || []).length && <tr><Td className="text-slate-400 italic">No fee collected today</Td><Td /><Td /><Td /><Td />{!ro && <Td />}</tr>}
                <tr className="bg-indigo-50/50"><Td className="font-extrabold">Total</Td><Td /><Td className="text-right font-mono font-black">{inr(s.feeTotals.newAmt)}</Td><Td className="text-right font-mono font-black">{inr(s.feeTotals.oldAmt)}</Td><Td />{!ro && <Td />}</tr>
              </tbody>
            </table>
          </div>
          {!ro && <AddRow label="Add fee row" onClick={() => addRow('fees', { name: '', contact: '', newAmt: 0, oldAmt: 0, mode: FEE_MODES[0] })} />}
        </Box>
      </div>

      {/* COMPANIES & COLLEGES */}
      {!auto && <Box title="Companies & colleges">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead><tr><Th>Name of the college / company</Th><Th>Contact</Th><Th>Location</Th><Th>Remarks</Th>{!ro && <Th />}</tr></thead>
            <tbody>
              {(s.colleges || []).map((r, i) => (
                <tr key={i}>
                  {['name', 'contact', 'location', 'remarks'].map((f) => <Td key={f}>{ro ? r[f] : <TextIn value={r[f]} onChange={(v) => setRow('colleges', i, { [f]: v })} />}</Td>)}
                  {!ro && <Td><DelBtn onClick={() => delRow('colleges', i)} /></Td>}
                </tr>
              ))}
              {!(s.colleges || []).length && <tr><Td className="text-slate-400 italic">None today</Td><Td /><Td /><Td />{!ro && <Td />}</tr>}
            </tbody>
          </table>
        </div>
        {!ro && <AddRow label="Add college / company" onClick={() => addRow('colleges', { name: '', contact: '', location: '', remarks: '' })} />}
      </Box>}

      {/* PLACEMENTS / RESULTS */}
      {!auto && <Box title="Placements / results" tone="teal">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead><tr><Th>Student name</Th><Th>Contact</Th><Th>Company / percentage</Th><Th>Photo</Th>{!ro && <Th />}</tr></thead>
            <tbody>
              {(s.placements || []).map((r, i) => (
                <tr key={i}>
                  {['studentName', 'contact', 'company'].map((f) => <Td key={f}>{ro ? r[f] : <TextIn value={r[f]} onChange={(v) => setRow('placements', i, { [f]: v })} />}</Td>)}
                  <Td>
                    <div className="flex items-center gap-2">
                      {r.photo && (
                        <a href={r.photo} target="_blank" rel="noopener noreferrer"><img src={r.photo} alt="" className="w-10 h-10 rounded-lg object-cover border border-slate-200" /></a>
                      )}
                      {!ro && (
                        <>
                          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 cursor-pointer hover:bg-slate-50">
                            <Camera className="w-3.5 h-3.5" /> {r.photo ? 'Change' : 'Upload'}
                            <input type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(i, e.target.files?.[0])} />
                          </label>
                          {r.photo && <button type="button" onClick={() => setRow('placements', i, { photo: '' })} title="Remove photo" className="p-1 text-slate-400 hover:text-rose-600"><X className="w-3.5 h-3.5" /></button>}
                        </>
                      )}
                      {ro && !r.photo && <span className="text-slate-400">—</span>}
                    </div>
                  </Td>
                  {!ro && <Td><DelBtn onClick={() => delRow('placements', i)} /></Td>}
                </tr>
              ))}
              {!(s.placements || []).length && <tr><Td className="text-slate-400 italic">None today</Td><Td /><Td /><Td />{!ro && <Td />}</tr>}
            </tbody>
          </table>
        </div>
        {!ro && <AddRow label="Add placement / result" onClick={() => addRow('placements', { studentName: '', contact: '', company: '', photo: '' })} />}
      </Box>}

      {/* SLOT BOOKING */}
      <Box title="Slot booking" tone="teal">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead><tr><Th>First name</Th><Th>Contact</Th><Th>Exam date</Th><Th>Mode</Th><Th className="text-right">Amount</Th>{!ro && <Th />}</tr></thead>
            <tbody>
              {(s.slots || []).map((r, i) => (
                <tr key={i}>
                  <Td>{ro ? r.firstName : <TextIn value={r.firstName} onChange={(v) => setRow('slots', i, { firstName: v })} />}</Td>
                  <Td>{ro ? r.contact : <TextIn value={r.contact} onChange={(v) => setRow('slots', i, { contact: v })} />}</Td>
                  <Td>{ro ? r.examDate : <input type="date" value={r.examDate || ''} onChange={(e) => setRow('slots', i, { examDate: e.target.value })} className="bg-slate-50 border border-slate-200 rounded-md px-1 py-0.5 text-xs" />}</Td>
                  <Td>{ro ? r.mode : <TextIn value={r.mode} placeholder="Online / Offline" onChange={(v) => setRow('slots', i, { mode: v })} />}</Td>
                  <Td className="text-right">{ro ? <span className="font-mono">{inr(r.amount)}</span> : <NumIn value={r.amount} onChange={(v) => setRow('slots', i, { amount: v })} />}</Td>
                  {!ro && <Td><DelBtn onClick={() => delRow('slots', i)} /></Td>}
                </tr>
              ))}
              {!(s.slots || []).length && <tr><Td className="text-slate-400 italic">None today</Td><Td /><Td /><Td /><Td />{!ro && <Td />}</tr>}
            </tbody>
          </table>
        </div>
        {!ro && <AddRow label="Add slot booking" onClick={() => addRow('slots', { firstName: '', contact: '', examDate: '', mode: '', amount: 0 })} />}
      </Box>

      {auto && (
        <p className="text-[11px] text-slate-500">
          Built automatically from today&apos;s calls, enquiries, demos, admitted students, fee receipts and requests{s.generatedAt ? ` · updated ${new Date(s.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}.
          {Array.isArray(s.untracked) && s.untracked.length ? ` Not recorded in the app, so not shown: ${s.untracked.join(', ')}.` : ''}
        </p>
      )}

      {/* OTHER WORK (hidden on the HR's own live EOD — they write it in the box below it) */}
      {!hideOtherWork && <Box title="Other work">
        {ro ? (
          <div className="p-3 space-y-2">
            {s.otherWorkNote ? <p className="text-xs whitespace-pre-wrap text-slate-800 leading-relaxed">{s.otherWorkNote}</p> : null}
            {s.otherWork ? <p className="text-[11px] whitespace-pre-wrap text-slate-500 leading-relaxed">{s.otherWork}</p> : null}
            {!s.otherWorkNote && !s.otherWork && <span className="text-xs text-slate-400 italic">—</span>}
          </div>
        ) : (
          <textarea value={s.otherWork || ''} onChange={(e) => set({ otherWork: e.target.value })} rows={5}
            placeholder="Describe any other work done today (descriptive format)…"
            className="w-full p-3 text-xs sm:text-sm outline-none bg-white leading-relaxed" />
        )}
      </Box>}
    </div>
  );
}

// Read-only report (managers reviewing an HR's EOD)
export function HrEodSheetView({ sheet, hideOtherWork = false }) {
  if (!sheet) return null;
  if (sheet.kind === 'branch') return <HrBranchEodView sheet={sheet} hideOtherWork={hideOtherWork} />;
  return <HrEodSheet sheet={sheet} readOnly hideOtherWork={hideOtherWork} />;
}
