import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, ChevronDown, FileSignature, History, Link2, Plus, RefreshCw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import {
  getStudentPolicies, acceptStudentAgreement, getAcceptedAgreement,
  getStudentNotifyPrefs, saveStudentNotifyPrefs, getStudentConnected,
  getAdminStudentPolicies, saveAdminStudentPolicies, saveAdminStudentAgreement
} from '../services/api';
import { printPage } from './ScreenGuard';

// Student Portal — the items that were missing from sections 25–27.
//   StudentPolicies       (25) digital agreement (read + accept), course terms & dates, all policies, acceptance history
//   NotificationSettings  (26) one switch per reminder / notification type (automatic reminders run on the server)
//   ConnectedPortals      (27) which departments the student is connected to and their live status
//   AdminStudentPolicies       Admin / Head of Trainer: edit the agreement text and the policy wording

const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const fmtDay = (v) => { if (!v) return '—'; const d = new Date(String(v).length <= 10 ? `${v}T00:00:00` : v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
const fmtWhen = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const Box = ({ title, icon: Icon, right, children, className = '' }) => (
  <div className={`bg-white border border-slate-200/80 rounded-3xl p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] ${className}`}>
    {(title || right) && <div className="flex items-center justify-between gap-2 mb-3"><h3 className="text-sm font-black text-slate-900 flex items-center gap-2">{Icon && <Icon className="w-4 h-4 text-[#0d9488]" />}{title}</h3>{right}</div>}
    {children}
  </div>
);
const Btn = ({ children, onClick, disabled, tone = 'teal', className = '' }) => (
  <button type="button" onClick={onClick} disabled={disabled}
    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 ${tone === 'teal' ? 'bg-[#0d9488] hover:bg-[#0f766e] text-white' : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50'} ${className}`}>{children}</button>
);
const Row = ({ k, v }) => <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100 last:border-0 text-[12px]"><span className="text-slate-500">{k}</span><b className="text-slate-800 text-right">{v || '—'}</b></div>;

// ---------------------------------------------------------------- 25
export function StudentPolicies({ showToast }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState('');
  const [copy, setCopy] = useState(null);
  const load = useCallback(() => { setErr(''); getStudentPolicies().then(setData).catch((e) => setErr(errOf(e))); }, []);
  useEffect(() => { load(); }, [load]);
  const toast = (m) => (showToast ? showToast(m) : null);

  const accept = async () => {
    const ag = data?.agreement?.current;
    if (!ag || !agreed) return;
    setBusy(true);
    try { await acceptStudentAgreement(ag.version); toast('Agreement accepted — a copy is saved under Acceptance history.'); setAgreed(false); load(); } catch (e) { toast(errOf(e)); } finally { setBusy(false); }
  };
  const viewCopy = async (version) => {
    try { setCopy(await getAcceptedAgreement(version)); } catch (e) { toast(errOf(e)); }
  };

  if (err) return <Box title="Agreements & Policies" icon={ShieldCheck}><p className="text-xs text-rose-600">{err}</p><Btn tone="white" onClick={load} className="mt-2"><RefreshCw className="w-3 h-3" />Retry</Btn></Box>;
  if (!data) return <Box title="Agreements & Policies" icon={ShieldCheck}><p className="text-xs text-slate-400">Loading…</p></Box>;
  const { terms, policies = [], agreement = {} } = data;
  const cur = agreement.current;

  return (
    <div className="space-y-5">
      {agreement.needsAcceptance && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-[12px] font-bold text-amber-900">📝 Please read and accept the current student agreement ({cur.version}) below.</div>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Box title="My enrolment terms" icon={FileSignature}>
          <Row k="Student ID" v={terms.studentId} />
          <Row k="Course" v={[terms.course, terms.mode].filter(Boolean).join(' · ')} />
          <Row k="Batch" v={terms.batch} />
          <Row k="Admission date" v={fmtDay(terms.admittedOn)} />
          <Row k="Course commencement" v={fmtDay(terms.commencement)} />
          <Row k="Course completion" v={terms.completed ? `Completed${terms.completion ? ` · ${fmtDay(terms.completion)}` : ''}` : (terms.completion ? `Expected ${fmtDay(terms.completion)}` : 'In progress')} />
          <Row k="Attendance required" v={`${terms.attendanceRequired}% for exam & certificate eligibility`} />
          <p className="mt-2 text-[10.5px] text-slate-400">Dates come from your admission and batch records. Ask your HR if anything looks wrong.</p>
        </Box>
        <Box title="Digital student agreement" icon={ShieldCheck} right={cur ? <span className="text-[10.5px] font-bold text-slate-500">Version {cur.version}</span> : null}>
          {!cur ? <p className="text-xs text-slate-400 py-3">The academy hasn’t published a digital agreement yet. Your signed admission agreement applies.</p> : (
            <>
              <h4 className="text-[12.5px] font-black text-slate-800 mb-2">{cur.title}</h4>
              <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-slate-50 border border-slate-100 p-3 text-[11.5px] leading-relaxed text-slate-700">{cur.text}</div>
              {agreement.needsAcceptance ? (
                <div className="mt-3 space-y-2">
                  <label className="flex items-start gap-2 text-[11.5px] text-slate-700 cursor-pointer"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5" />I have read and agree to this agreement.</label>
                  <Btn onClick={accept} disabled={!agreed || busy}><CheckCircle2 className="w-3.5 h-3.5" />{busy ? 'Saving…' : 'Accept agreement'}</Btn>
                </div>
              ) : <p className="mt-3 text-[11.5px] font-bold text-emerald-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />You have accepted this version.</p>}
            </>
          )}
        </Box>
      </div>

      <Box title="Academy policies" icon={FileSignature} right={data.policiesUpdatedAt ? <span className="text-[10.5px] text-slate-400">Updated {fmtDay(data.policiesUpdatedAt)}</span> : null}>
        <div className="divide-y divide-slate-100">
          {policies.map((p) => (
            <div key={p.key}>
              <button type="button" onClick={() => setOpen(open === p.key ? '' : p.key)} className="w-full flex items-center justify-between py-2.5 text-left cursor-pointer">
                <span className="text-[12.5px] font-bold text-slate-800">{p.title}</span>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open === p.key ? 'rotate-180' : ''}`} />
              </button>
              {open === p.key && <p className="pb-3 text-[11.5px] leading-relaxed text-slate-600 whitespace-pre-wrap">{p.text}</p>}
            </div>
          ))}
        </div>
      </Box>

      <Box title="Acceptance history" icon={History}>
        {!agreement.accepted?.length ? <p className="text-xs text-slate-400 py-2">No digital agreements accepted yet.</p> : (
          <div className="space-y-2">
            {agreement.accepted.slice().reverse().map((a) => (
              <div key={a.version} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 px-3 py-2">
                <div><p className="text-[12px] font-bold text-slate-800">{a.title || 'Student agreement'} · {a.version}</p><p className="text-[10.5px] text-slate-500">Accepted {fmtWhen(a.acceptedAt)}</p></div>
                <Btn tone="white" onClick={() => viewCopy(a.version)}>View copy</Btn>
              </div>
            ))}
          </div>
        )}
      </Box>

      {copy && (
        <div className="fixed inset-0 z-[80] bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setCopy(null)}>
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-black text-slate-900">{copy.title} · {copy.version}</h3>
            <p className="text-[11px] text-slate-500 mb-3">Accepted by {copy.name} ({copy.studentId}) on {fmtWhen(copy.acceptedAt)}</p>
            <div className="whitespace-pre-wrap text-[12px] leading-relaxed text-slate-700">{copy.text}</div>
            <div className="mt-4 flex justify-end gap-2"><Btn tone="white" onClick={printPage}>Print</Btn><Btn onClick={() => setCopy(null)}>Close</Btn></div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 26
const LOCKED = { fee: 'Fee reminders are always on — choose WhatsApp / email channels under Fees & Payments.' };
export function NotificationSettings({ showToast }) {
  const [kinds, setKinds] = useState(null);
  const [prefs, setPrefs] = useState({});
  const [saving, setSaving] = useState('');
  useEffect(() => { getStudentNotifyPrefs().then((d) => { setKinds(d.kinds); setPrefs(d.prefs); }).catch((e) => showToast?.(errOf(e))); }, [showToast]);
  const toggle = async (k) => {
    if (LOCKED[k]) return;
    const next = !prefs[k];
    setPrefs((p) => ({ ...p, [k]: next })); setSaving(k);
    try { const d = await saveStudentNotifyPrefs({ [k]: next }); setPrefs(d.prefs); } catch (e) { setPrefs((p) => ({ ...p, [k]: !next })); showToast?.(errOf(e)); } finally { setSaving(''); }
  };
  return (
    <Box title="Notifications & reminders" icon={Bell}>
      <p className="text-[11px] text-slate-500 mb-3">Reminders arrive as pop-ups in the corner and in the bell. Class reminders come 30 minutes before class; mock interview reminders the evening before and 1 hour before; test and certification exam reminders in the evening.</p>
      {!kinds ? <p className="text-xs text-slate-400">Loading…</p> : (
        <div className="grid sm:grid-cols-2 gap-2">
          {Object.entries(kinds).map(([k, label]) => (
            <label key={k} title={LOCKED[k] || ''} className={`flex items-center justify-between gap-3 rounded-2xl border border-slate-100 px-3 py-2 ${LOCKED[k] ? 'opacity-70' : 'cursor-pointer hover:bg-slate-50'}`}>
              <span className="text-[12px] font-bold text-slate-700">{label}{LOCKED[k] && <span className="block text-[10px] font-medium text-slate-400">Always on</span>}</span>
              <input type="checkbox" aria-label={label} checked={prefs[k] !== false} disabled={Boolean(LOCKED[k]) || saving === k} onChange={() => toggle(k)} className="w-4 h-4 accent-[#0d9488]" />
            </label>
          ))}
        </div>
      )}
    </Box>
  );
}

// ---------------------------------------------------------------- 27
export function ConnectedPortals({ go }) {
  const [list, setList] = useState(null);
  useEffect(() => { getStudentConnected().then((d) => setList(d.portals || [])).catch(() => setList([])); }, []);
  if (!list?.length) return null;
  return (
    <Box title="Your connected departments" icon={Link2}>
      <p className="text-[11px] text-slate-500 mb-3">Everything in this portal is shared live with these teams — no need to repeat your details.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {list.map((p) => (
          <button key={p.key} type="button" onClick={() => go?.(p.go)} className="text-left rounded-2xl border border-slate-100 px-3 py-2.5 hover:bg-slate-50 cursor-pointer">
            <p className="text-[12px] font-black text-slate-800">{p.name}</p>
            <p className="text-[10.5px] text-slate-500 leading-snug">{p.role}</p>
            <p className="mt-1 text-[10.5px] font-bold text-[#0d9488]">{p.contact ? `${p.contact} · ` : ''}{p.status}</p>
          </button>
        ))}
      </div>
    </Box>
  );
}

// ---------------------------------------------------------------- Admin editor
export function AdminStudentPolicies() {
  const [policies, setPolicies] = useState(null);
  const [agreement, setAgreement] = useState({ version: '', title: '', text: '' });
  const [meta, setMeta] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setMsg('');
    getAdminStudentPolicies().then((d) => {
      setPolicies(d.policies || []);
      setAgreement({ version: d.agreement?.version || '', title: d.agreement?.title || 'Student agreement', text: d.agreement?.text || '' });
      setMeta(d.updatedBy ? `Policies last saved by ${d.updatedBy}${d.updatedAt ? ` on ${fmtWhen(d.updatedAt)}` : ''}` : '');
    }).catch((e) => setMsg(errOf(e)));
  }, []);
  useEffect(() => { load(); }, [load]);
  const setP = (i, k, v) => setPolicies((list) => list.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const savePolicies = async () => {
    setBusy(true); setMsg('');
    try { const d = await saveAdminStudentPolicies(policies); setPolicies(d.policies); setMsg('Policies saved — students see them now.'); } catch (e) { setMsg(errOf(e)); } finally { setBusy(false); }
  };
  const saveAgreement = async () => {
    if (!agreement.version.trim() || !agreement.text.trim()) { setMsg('Give the agreement a version (e.g. 2026-12) and text.'); return; }
    setBusy(true); setMsg('');
    try { await saveAdminStudentAgreement({ version: agreement.version.trim(), title: agreement.title.trim(), text: agreement.text }); setMsg(`Agreement ${agreement.version.trim()} published. Students who haven’t accepted this version will be asked to accept it.`); } catch (e) { setMsg(errOf(e)); } finally { setBusy(false); }
  };
  const inp = 'w-full rounded-xl border border-slate-200 px-3 py-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-teal-200';
  if (!policies) return <Box title="Student agreements & policies">{msg ? <p className="text-xs text-rose-600">{msg}</p> : <p className="text-xs text-slate-400">Loading…</p>}</Box>;
  return (
    <div className="space-y-5">
      {msg && <div className="rounded-2xl bg-slate-900 text-white px-4 py-2.5 text-[12px] font-semibold">{msg}</div>}
      <Box title="Digital student agreement" icon={ShieldCheck} right={<Btn onClick={saveAgreement} disabled={busy}><Save className="w-3.5 h-3.5" />Publish</Btn>}>
        <p className="text-[11px] text-slate-500 mb-3">Change the version whenever the text changes — every student is then asked to accept the new version, and each acceptance is kept with its date, time and IP.</p>
        <div className="grid sm:grid-cols-[140px_1fr] gap-2 mb-2">
          <input className={inp} placeholder="Version e.g. 2026-12" value={agreement.version} onChange={(e) => setAgreement((a) => ({ ...a, version: e.target.value }))} />
          <input className={inp} placeholder="Title" value={agreement.title} onChange={(e) => setAgreement((a) => ({ ...a, title: e.target.value }))} />
        </div>
        <textarea className={`${inp} min-h-[220px] font-mono text-[11.5px]`} placeholder="Full agreement text" value={agreement.text} onChange={(e) => setAgreement((a) => ({ ...a, text: e.target.value }))} />
      </Box>
      <Box title="Policies shown to students" icon={FileSignature} right={<div className="flex gap-2"><Btn tone="white" onClick={load}><RefreshCw className="w-3 h-3" />Reload</Btn><Btn onClick={savePolicies} disabled={busy}><Save className="w-3.5 h-3.5" />Save policies</Btn></div>}>
        {meta && <p className="text-[10.5px] text-slate-400 mb-3">{meta}</p>}
        <div className="space-y-3">
          {policies.map((p, i) => (
            <div key={`${p.key}-${i}`} className="rounded-2xl border border-slate-100 p-3 space-y-2">
              <div className="flex gap-2">
                <input className={inp} value={p.title} onChange={(e) => setP(i, 'title', e.target.value)} />
                {String(p.key).startsWith('custom_') && <Btn tone="white" onClick={() => setPolicies((l) => l.filter((_, j) => j !== i))}><Trash2 className="w-3.5 h-3.5" /></Btn>}
              </div>
              <textarea className={`${inp} min-h-[80px]`} value={p.text} onChange={(e) => setP(i, 'text', e.target.value)} />
            </div>
          ))}
        </div>
        <Btn tone="white" className="mt-3" onClick={() => setPolicies((l) => [...l, { key: `custom_${Date.now() % 1e6}`, title: 'New policy', text: '' }])}><Plus className="w-3.5 h-3.5" />Add policy</Btn>
      </Box>
    </div>
  );
}
