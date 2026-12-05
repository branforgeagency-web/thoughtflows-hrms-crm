import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, MessageSquareWarning, TrendingUp, Plus, RefreshCw, X, CheckCircle2, XCircle, Clock, ChevronDown, ChevronUp, Inbox, Send, ArrowRight, Lock, MinusCircle, Settings2 } from 'lucide-react';
import {
  getHrPortalMe, getIjpEligibility, getIjpPolicy, saveIjpPolicy, getIncrementEligibility,
  getHrPortalRequests, createHrPortalRequest, decideHrPortalRequest, cancelHrPortalRequest
} from '../../services/api';
import { errMsg, prettyDate } from './deskUtils';

// HR Portal — every HR desk login (HR, TL, Branch Head, Business Lead, Department Head)
// gets three sidebar sections: IJP (Internal Job Promotion) · Grievance (raising issues) ·
// Increments (applying for salary increment). Pass `section` to show just one.
// Everyone sees their own requests; the HR Department Head and Management
// (Admin / Leadership) also get the Review list of everybody's requests.

const SECTIONS = [
  { key: 'ijp', label: 'IJP', full: 'Internal Job Promotion — apply for promotion', icon: Briefcase, tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  { key: 'grievance', label: 'Grievance', full: 'Raise an issue', icon: MessageSquareWarning, tone: 'text-rose-700 bg-rose-50 border-rose-200' },
  { key: 'increment', label: 'Increments', full: 'Apply for salary increment', icon: TrendingUp, tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' }
];
const STATUS = {
  pending_head: { label: 'Submitted', cls: 'bg-amber-100 text-amber-800' },
  pending_hr: { label: 'Submitted', cls: 'bg-amber-100 text-amber-800' },
  shortlisted: { label: 'Under review', cls: 'bg-sky-100 text-sky-800' },
  selected: { label: 'Selected', cls: 'bg-emerald-100 text-emerald-800' },
  approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Rejected', cls: 'bg-rose-100 text-rose-700' },
  open: { label: 'Open', cls: 'bg-amber-100 text-amber-800' },
  in_review: { label: 'Under review', cls: 'bg-sky-100 text-sky-800' },
  resolved: { label: 'Resolved', cls: 'bg-emerald-100 text-emerald-800' },
  closed: { label: 'Closed', cls: 'bg-slate-200 text-slate-700' },
  cancelled: { label: 'Withdrawn', cls: 'bg-slate-100 text-slate-500' }
};
const OPEN = ['pending_head', 'pending_hr', 'shortlisted', 'open', 'in_review'];
const rupees = (n) => (n || n === 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '—');
const when = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const monthNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

const inputCls = 'w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-200';
const btnGhost = 'px-4 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer';

const Field = ({ label, required, children, hint }) => (
  <label className="block">
    <span className="text-xs font-bold text-slate-600">{label}{required && <span className="text-rose-500"> *</span>}</span>
    <div className="mt-1">{children}</div>
    {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
  </label>
);
const Badge = ({ s }) => <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${STATUS[s]?.cls || 'bg-slate-100 text-slate-600'}`}>{STATUS[s]?.label || s}</span>;
const ErrorBox = ({ msg }) => (msg ? <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{msg}</div> : null);
const Loading = () => <div className="p-6 text-center text-slate-400 text-sm">Loading…</div>;

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90vh] flex flex-col text-left`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
          <div className="text-base font-extrabold text-slate-900">{title}</div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 overflow-y-auto space-y-3">{children}</div>
      </div>
    </div>
  );
}

const Tab = ({ active, onClick, children }) => (
  <button type="button" onClick={onClick} className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${active ? 'bg-[#0e6977] text-white border-[#0e6977]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>{children}</button>
);

// viewAs: { email, name } — Admin viewing an HR's dashboard sees that HR's promotion eligibility
export default function HrPortal({ showToast = () => {}, section: fixedSection = '', viewAs = null }) {
  const [me, setMe] = useState(null);
  const [pickedSection, setSection] = useState('ijp');
  const section = fixedSection || pickedSection;
  // 'growth' = IJP (promotion) and Increments together: Apply asks which one
  const firstMode = (k) => (k === 'growth' ? 'apply' : k === 'ijp' ? 'promotion' : 'mine');
  const [mode, setMode] = useState(firstMode(section)); // apply (growth) / promotion / criteria | mine | review
  const [applyKind, setApplyKind] = useState(''); // growth → 'promotion' | 'increment'
  const [error, setError] = useState('');

  const loadMe = useCallback(() => getHrPortalMe().then((r) => { setMe(r); setError(''); }).catch((e) => setError(errMsg(e))), []);
  useEffect(() => { loadMe(); }, [loadMe]);
  useEffect(() => { if (fixedSection) setMode(firstMode(fixedSection)); }, [fixedSection]);
  const pick = (k) => { setSection(k); setMode(firstMode(k)); };

  if (!me && !error) return <div className="p-8 text-center text-slate-500 text-sm flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" />Loading HR Portal…</div>;
  if (!me) return <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>;

  // Reviewed by the HR Department Head and Management only
  const reviewerFor = () => me.isFinal;
  const pendingFor = (k) => (k === 'growth' ? (me.pending?.ijp || 0) + (me.pending?.increment || 0) : me.pending?.[k] || 0);
  const isGrowth = section === 'growth';

  return (
    <div className="space-y-4 text-left">
      {!fixedSection && <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const active = section === s.key;
          return (
            <button key={s.key} type="button" onClick={() => pick(s.key)}
              className={`relative flex items-center gap-3 p-4 rounded-2xl border text-left transition-all cursor-pointer ${active ? `${s.tone} ring-2 ring-offset-1 ring-teal-300 shadow-sm` : 'bg-white border-slate-200 hover:border-slate-300'}`}>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${s.tone}`}><Icon className="w-5 h-5" /></div>
              <div>
                <div className="font-extrabold text-slate-900">{s.label}</div>
                <div className="text-xs text-slate-500">{s.full}</div>
              </div>
              {reviewerFor(s.key) && pendingFor(s.key) > 0 && (
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">{pendingFor(s.key)} to review</span>
              )}
            </button>
          );
        })}
      </div>}

      <div className="flex flex-wrap items-center gap-2">
        {isGrowth && <Tab active={mode === 'apply'} onClick={() => { setMode('apply'); setApplyKind(''); }}>Apply</Tab>}
        {section === 'ijp' && <Tab active={mode === 'promotion'} onClick={() => setMode('promotion')}>My promotion</Tab>}
        <Tab active={mode === 'mine'} onClick={() => setMode('mine')}>{section === 'grievance' ? 'My grievances' : section === 'ijp' ? 'My promotion requests' : 'My requests'}</Tab>
        {reviewerFor(section) && <Tab active={mode === 'review'} onClick={() => setMode('review')}>All requests (review){pendingFor(section) ? ` · ${pendingFor(section)} open` : ''}</Tab>}
        {(section === 'ijp' || isGrowth) && reviewerFor(section) && <Tab active={mode === 'criteria'} onClick={() => setMode('criteria')}>Eligibility criteria</Tab>}
      </div>

      {isGrowth && mode === 'apply' && (
        <ApplyChooser kind={applyKind} onPick={setApplyKind} me={me} viewAs={viewAs} showToast={showToast}
          onChanged={loadMe} onOpenMine={() => setMode('mine')} />
      )}
      {section === 'ijp' && mode === 'promotion' && <PromotionPanel me={me} viewAs={viewAs} showToast={showToast} onChanged={loadMe} onOpenMine={() => setMode('mine')} />}
      {(section === 'ijp' || isGrowth) && mode === 'criteria' && reviewerFor(section) && <CriteriaEditor showToast={showToast} />}
      {mode === 'mine' && <MyRequests key={`mine-${section}`} kind={section} me={me} showToast={showToast} onChanged={loadMe} />}
      {mode === 'review' && reviewerFor(section) && <ReviewList key={`review-${section}`} kind={section} me={me} showToast={showToast} onChanged={loadMe} />}
    </div>
  );
}

// ---------------------------------------------------------------- IJP: promotion
const CHECK_ICON = {
  pass: <CheckCircle2 className="w-4 h-4 text-emerald-600" />,
  fail: <XCircle className="w-4 h-4 text-rose-600" />,
  na: <MinusCircle className="w-4 h-4 text-slate-400" />
};
const fmtVal = (v, unit) => (v === null || v === undefined ? '—' : unit === '%' ? `${v}%` : unit === '/10' ? `${v}/10` : unit ? `${v} ${unit}` : String(v));
const monthName = (k) => (k ? new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '');

// Both rules must be met to apply (promotion and increment use the same rules).
// 'na' = not on record → counts as not met.
function EligibilityChecks({ checks = [] }) {
  return (
    <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
      {checks.map((c) => (
        <div key={c.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
          {c.status === 'na' ? <XCircle className="w-4 h-4 text-rose-500" /> : CHECK_ICON[c.status]}
          <span className="flex-1 text-slate-700">{c.label}</span>
          <span className={`font-bold ${c.status === 'pass' ? 'text-emerald-700' : 'text-rose-600'}`}>{c.status === 'na' ? 'Not on record' : fmtVal(c.actual, c.unit)}</span>
          <span className="text-xs text-slate-400 w-24 text-right">need {fmtVal(c.need, c.unit)}</span>
          {c.status === 'na' && c.missing && <div className="w-full pl-7 text-[11px] text-rose-600">{c.missing}</div>}
        </div>
      ))}
    </div>
  );
}
const notMet = (checks = []) => checks.filter((c) => c.status !== 'pass').map((c) => (c.status === 'na' ? c.missing || c.label : c.label)).join(' · ');

function PromotionPanel({ me, viewAs, showToast, onChanged, onOpenMine }) {
  const [el, setEl] = useState(null);
  const [error, setError] = useState('');
  const [applying, setApplying] = useState(false);
  const asEmail = viewAs?.email || '';
  const asName = viewAs?.name || '';
  const load = useCallback(() => getIjpEligibility(asEmail || asName ? { email: asEmail || undefined, name: asEmail ? undefined : asName } : undefined)
    .then((r) => { setEl(r); setError(''); }).catch((e) => setError(errMsg(e))), [asEmail, asName]);
  useEffect(() => { load(); }, [load]);
  if (error) return <ErrorBox msg={error} />;
  if (!el) return <Loading />;
  if (el.notApplicable) return <div className="p-6 bg-white rounded-2xl border border-slate-200 text-sm text-slate-600">{el.message}</div>;
  const viewing = Boolean(el.viewing);
  const perf = el.performance;
  const failing = (el.checks || []).filter((c) => c.status === 'fail');

  return (
    <div className="space-y-3">
      {viewing && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
          Viewing {el.viewing.name}{el.viewing.role ? ` · ${el.viewing.role}` : ''}{el.viewing.branch ? ` · ${el.viewing.branch}` : ''} — only they can apply.
        </div>
      )}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-extrabold text-slate-900">Promotion eligibility</div>
            <div className="text-xs text-slate-500">Based only on your time of service at ThoughtFlows and your monthly target achievement. Both must be met.</div>
          </div>
          <div className="text-xs text-slate-500">{el.joinedOn ? `Joined ${prettyDate(el.joinedOn)}` : 'Date of joining not on record'}{el.last ? ` · last promotion ${prettyDate(String(el.last.at || '').slice(0, 10))}` : ''}</div>
        </div>
        <div className="mt-3"><EligibilityChecks checks={el.checks} /></div>

        {el.advantage?.fastTrack && (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-900 font-semibold">
            ⭐ Above target — you achieved {perf?.targetPct}% of your targets, so the time-with-ThoughtFlows requirement is halved.
          </div>
        )}
        {perf && (
          <>
            <div className="mt-4 text-[11px] text-slate-500">
              Monthly targets set by your head in Monthly Tasks · target completed = 100% · otherwise your actual % is compared
            </div>
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
              {perf.months.map((mo) => (
                <div key={mo.month} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="flex items-center justify-between">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">{monthName(mo.month)}</div>
                    <div className={`text-[12px] font-black ${mo.pct === null ? 'text-slate-400' : mo.pct >= 100 ? 'text-emerald-700' : mo.pct >= 70 ? 'text-amber-700' : 'text-rose-600'}`}>
                      {mo.pct === null ? 'No target set' : mo.pct >= 100 ? '100% ✓ Completed' : `${mo.pct}%`}
                    </div>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {(mo.targets || []).map((t, idx) => (
                      <div key={idx} className="flex items-center justify-between text-[11px] text-slate-700 gap-2">
                        <span className="truncate">{t.label}</span>
                        <span className="font-bold whitespace-nowrap">{t.daily ? `${t.pct ?? 0}% · ${t.done}/${t.target} days met` : t.metric === 'fees' ? `₹${Number(t.done).toLocaleString('en-IN')} / ₹${Number(t.target).toLocaleString('en-IN')}` : `${t.done} / ${t.target}`}</span>
                      </div>
                    ))}
                    {(!mo.targets || mo.targets.length === 0) && <div className="text-[11px] text-slate-400">Your head has not set targets for this month.</div>}
                  </div>
                  <div className="flex justify-between text-[10.5px] text-slate-500 mt-1.5 pt-1.5 border-t border-slate-200/70">
                    <span>{mo.calls} calls</span><span>{mo.admissions} admissions</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="mt-4">
          {el.openApplication ? (
            <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sm text-sky-900 flex flex-wrap items-center justify-between gap-2">
              <span>Your promotion request is with Management ({STATUS[el.openApplication.status]?.label || el.openApplication.status}).</span>
              <button type="button" onClick={onOpenMine} className="px-3 py-1 rounded-lg bg-white border border-sky-200 text-xs font-bold text-sky-800 cursor-pointer">View request</button>
            </div>
          ) : el.eligible ? (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-emerald-900 font-semibold">{viewing ? `${el.viewing.name} is` : 'You are'} eligible to apply for promotion.</span>
              {!viewing && <button type="button" onClick={() => setApplying(true)} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Send className="w-4 h-4" />Apply for promotion</button>}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-rose-900"><b>Not eligible yet.</b> {notMet(el.checks)}.</span>
              <button type="button" disabled className="px-4 py-2 rounded-xl bg-slate-300 text-slate-600 text-sm font-bold flex items-center gap-1.5 cursor-not-allowed"><Lock className="w-4 h-4" />Apply</button>
            </div>
          )}
        </div>
      </div>
      {applying && (
        <IjpApplyForm el={el} me={me} onClose={() => setApplying(false)}
          onSaved={() => { setApplying(false); load(); onChanged(); showToast('✓ Promotion request sent to Management'); }} />
      )}
    </div>
  );
}

function IjpApplyForm({ el, me, onClose, onSaved }) {
  const [f, setF] = useState({
    reportingTo: '', notes: '', achievements: '', responsibilities: ''
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      await createHrPortalRequest({
        kind: 'ijp',
        currentDetails: { reportingTo: f.reportingTo, notes: f.notes },
        achievements: f.achievements, responsibilities: f.responsibilities
      });
      onSaved();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Apply for promotion" onClose={onClose} wide>
      <div className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Your details (from records)</div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <Info k="Current designation" v={el.designation || me.role} />
        <Info k="Date of joining" v={el.joinedOn ? prettyDate(el.joinedOn) : ''} />
        <Info k="Target achieved (last 3 months)" v={el.performance?.targetPct != null ? `${el.performance.targetPct}%` : ''} />
      </div>
      <Field label="Reporting to"><input className={inputCls} value={f.reportingTo} onChange={set('reportingTo')} /></Field>
      <Field label="Anything else about your current role"><textarea rows={2} className={inputCls} value={f.notes} onChange={set('notes')} /></Field>
      <Field label="Achievements" required hint="Admissions, targets met, awards — anything you are proud of"><textarea rows={4} className={inputCls} value={f.achievements} onChange={set('achievements')} /></Field>
      <Field label="Current roles & responsibilities" required><textarea rows={4} className={inputCls} value={f.responsibilities} onChange={set('responsibilities')} /></Field>
      <p className="text-[11px] text-slate-500">Your service time and monthly target achievement are attached automatically. Management reviews your performance and decides; you will see the decision here and get a notification.</p>
      <ErrorBox msg={err} />
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
        <button type="button" disabled={busy} onClick={submit} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"><Send className="w-3.5 h-3.5" />{busy ? 'Submitting…' : 'Submit promotion request'}</button>
      </div>
    </Modal>
  );
}

// Management: eligibility rules for promotion and increment. Both rules always
// apply (minimum 1) — an employee must meet both to apply.
const CRITERIA_FIELDS = [
  ['minTenureMonths', 'Months of service required', 'at ThoughtFlows · or since the last approved one'],
  ['minTargetPct', 'Target achieved — min. %', 'average of the last 3 months']
];
function CriteriaEditor({ showToast }) {
  const [policy, setPolicy] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { getIjpPolicy().then((r) => setPolicy(r.policy)).catch((e) => setErr(errMsg(e))); }, []);
  if (err && !policy) return <ErrorBox msg={err} />;
  if (!policy) return <Loading />;
  const rows = [{ key: 'promotion', label: 'Promotion (IJP)' }, { key: 'increment', label: 'Salary increment' }];
  const set = (row, k) => (e) => setPolicy({ ...policy, [row]: { ...policy[row], [k]: e.target.value } });
  const save = async () => {
    setBusy(true); setErr('');
    try { const r = await saveIjpPolicy(policy); setPolicy(r.policy); showToast('✓ Eligibility criteria saved'); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Settings2 className="w-4 h-4 text-indigo-600" />
        <div className="font-extrabold text-slate-900">Promotion &amp; increment eligibility</div>
      </div>
      <p className="text-xs text-slate-500">An employee can apply only when they meet <b>both</b> rules: the time of service at ThoughtFlows (counted from the date of joining, or from their last approved promotion / increment) <b>and</b> the average monthly target achievement over the last 3 months (targets set by their head in Monthly Tasks). If the joining date or targets are not on record, they cannot apply. No promotion roles are set here — Management decides the role when approving.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase text-slate-500">
              <th className="py-2 pr-3">For</th>
              {CRITERIA_FIELDS.map(([k, l, h]) => <th key={k} className="py-2 px-2 font-bold">{l}<div className="normal-case font-normal text-slate-400">{h}</div></th>)}
              <th className="py-2 px-2 font-bold">Max raise %</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.key} className="border-t border-slate-100">
                <td className="py-2 pr-3 font-bold text-slate-800 whitespace-nowrap">{t.label}</td>
                {CRITERIA_FIELDS.map(([k]) => (
                  <td key={k} className="py-2 px-2"><input type="number" min={1} max={k === 'minTargetPct' ? 100 : 240} className={`${inputCls} w-24`} value={policy[t.key]?.[k] ?? ''} onChange={set(t.key, k)} /></td>
                ))}
                <td className="py-2 px-2">{t.key === 'increment'
                  ? <input type="number" min={0} className={`${inputCls} w-24`} value={policy.increment?.maxRaisePct ?? 30} onChange={set('increment', 'maxRaisePct')} />
                  : <span className="text-slate-300">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorBox msg={err} />
      <div className="flex justify-end">
        <button type="button" disabled={busy} onClick={save} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold disabled:opacity-60 cursor-pointer">{busy ? 'Saving…' : 'Save criteria'}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Grievance / Increment forms
function GrievanceForm({ me, onClose, onSaved }) {
  const cats = me.grievanceCategories || ['Other'];
  const [f, setF] = useState({ category: cats[0], subject: '', description: '', priority: 'medium' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setBusy(true); setErr('');
    try { await createHrPortalRequest({ kind: 'grievance', ...f }); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Raise a grievance" onClose={onClose}>
      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">Your grievance goes directly to the HR Department Head and Management.</div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category"><select className={inputCls} value={f.category} onChange={set('category')}>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Priority"><select className={inputCls} value={f.priority} onChange={set('priority')}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></Field>
      </div>
      <Field label="Subject" required><input className={inputCls} value={f.subject} onChange={set('subject')} /></Field>
      <Field label="Describe the issue" required><textarea rows={6} className={inputCls} value={f.description} onChange={set('description')} placeholder="What happened, when, and who is involved" /></Field>
      <ErrorBox msg={err} />
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
        <button type="button" disabled={busy} onClick={submit} className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold disabled:opacity-60 cursor-pointer">{busy ? 'Submitting…' : 'Submit grievance'}</button>
      </div>
    </Modal>
  );
}

function IncrementForm({ me, onClose, onSaved, maxRaisePct = 0 }) {
  const gross = me.salary?.gross || 0;
  const [f, setF] = useState({ currentSalary: gross || '', requestedSalary: '', achievements: '', justification: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const cur = Number(f.currentSalary) || 0;
  const want = Number(f.requestedSalary) || 0;
  const pct = cur && want > cur ? Math.round(((want - cur) / cur) * 1000) / 10 : null;
  const submit = async () => {
    setBusy(true); setErr('');
    try { await createHrPortalRequest({ kind: 'increment', ...f }); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Apply for salary increment" onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Current monthly salary (gross)" hint={gross ? 'From your salary record' : 'Not on record — enter it'}>
          <input type="number" min={0} className={`${inputCls} ${gross ? 'bg-slate-50' : ''}`} value={f.currentSalary} onChange={set('currentSalary')} readOnly={Boolean(gross)} />
        </Field>
        <Field label="Requested monthly salary" required hint={[pct !== null ? `+${pct}% increase` : '', maxRaisePct && cur ? `max ${rupees(Math.round(cur * (1 + maxRaisePct / 100)))} (+${maxRaisePct}%)` : ''].filter(Boolean).join(' · ')}>
          <input type="number" min={0} className={inputCls} value={f.requestedSalary} onChange={set('requestedSalary')} />
        </Field>
      </div>
      <Field label="Achievements" hint="Admissions, targets met, extra responsibilities taken up"><textarea rows={4} className={inputCls} value={f.achievements} onChange={set('achievements')} /></Field>
      <Field label="Why you deserve the increment" required><textarea rows={4} className={inputCls} value={f.justification} onChange={set('justification')} /></Field>
      <p className="text-[11px] text-slate-500">Goes to the HR Department Head for approval.</p>
      <ErrorBox msg={err} />
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
        <button type="button" disabled={busy} onClick={submit} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-60 cursor-pointer">{busy ? 'Submitting…' : 'Submit request'}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Lists
// IJP / Increments: first ask what they are applying for
function ApplyChooser({ kind, onPick, me, viewAs, showToast, onChanged, onOpenMine }) {
  const [incForm, setIncForm] = useState(false);
  const [inc, setInc] = useState(null);
  const [incErr, setIncErr] = useState('');
  const asEmail = viewAs?.email || '';
  const asName = viewAs?.name || '';
  const loadInc = useCallback(() => getIncrementEligibility(asEmail || asName ? { email: asEmail || undefined, name: asEmail ? undefined : asName } : undefined)
    .then((r) => { setInc(r); setIncErr(''); }).catch((e) => setIncErr(errMsg(e))), [asEmail, asName]);
  useEffect(() => { if (kind === 'increment') loadInc(); }, [kind, loadInc]);
  const choice = (k, Icon, title, text, tone) => (
    <button type="button" onClick={() => onPick(k)}
      className={`flex-1 min-w-[220px] text-left p-4 rounded-2xl border transition-all cursor-pointer ${kind === k ? `${tone} ring-2 ring-teal-300 shadow-sm` : 'bg-white border-slate-200 hover:border-slate-300'}`}>
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${tone}`}><Icon className="w-5 h-5" /></div>
        <div>
          <div className="font-extrabold text-slate-900">{title}</div>
          <div className="text-xs text-slate-500">{text}</div>
        </div>
      </div>
    </button>
  );
  return (
    <div className="space-y-3">
      <div className="text-sm font-bold text-slate-700">What would you like to apply for?</div>
      <div className="flex flex-wrap gap-3">
        {choice('promotion', Briefcase, 'Promotion (IJP)', 'Ask Management to consider you for promotion', 'text-indigo-700 bg-indigo-50 border-indigo-200')}
        {choice('increment', TrendingUp, 'Salary increment', 'Ask for a raise in your monthly salary', 'text-emerald-700 bg-emerald-50 border-emerald-200')}
      </div>
      {kind === 'promotion' && <PromotionPanel me={me} viewAs={viewAs} showToast={showToast} onChanged={onChanged} onOpenMine={onOpenMine} />}
      {kind === 'increment' && (
        incErr ? <ErrorBox msg={incErr} /> : !inc ? <Loading /> : inc.notApplicable ? (
          <div className="p-6 bg-white rounded-2xl border border-slate-200 text-sm text-slate-600">{inc.message}</div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            {inc.viewing && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                Viewing {inc.viewing.name}{inc.viewing.role ? ` · ${inc.viewing.role}` : ''} — only they can apply.
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-slate-700">
              <span>Current monthly salary: <b>{inc.currentSalary ? rupees(inc.currentSalary) : 'not on record'}</b></span>
              {inc.lastIncrement && <span>Last increment: <b>{inc.lastIncrement.effectiveFrom || '—'}</b>{inc.lastIncrement.approvedSalary ? ` (${rupees(inc.lastIncrement.approvedSalary)})` : ''}</span>}
              {inc.maxRaisePct > 0 && <span>You can ask for up to <b>{inc.maxRaisePct}%</b> more</span>}
            </div>
            {inc.advantage?.fastTrack && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-900 font-semibold">
                ⭐ Above target — you achieved {inc.performance?.targetPct}% of your targets, so the time requirement is halved.
              </div>
            )}
            <div className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Increment eligibility — both must be met</div>
            <EligibilityChecks checks={inc.checks} />
            {inc.openRequest ? (
              <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sm text-sky-900 flex flex-wrap items-center justify-between gap-2">
                <span>An increment request is already in progress ({STATUS[inc.openRequest.status]?.label || inc.openRequest.status}).</span>
                <button type="button" onClick={onOpenMine} className="px-3 py-1 rounded-lg bg-white border border-sky-200 text-xs font-bold text-sky-800 cursor-pointer">View request</button>
              </div>
            ) : inc.eligible ? (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-emerald-900 font-semibold">{inc.viewing ? `${inc.viewing.name} is` : 'You are'} eligible to apply for a salary increment.</span>
                {!inc.viewing && <button type="button" onClick={() => setIncForm(true)} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"><Plus className="w-4 h-4" />Apply for increment</button>}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-rose-900"><b>Not eligible yet.</b> {notMet(inc.checks)}.</span>
                <button type="button" disabled className="px-4 py-2 rounded-xl bg-slate-300 text-slate-600 text-sm font-bold flex items-center gap-1.5 cursor-not-allowed"><Lock className="w-4 h-4" />Apply</button>
              </div>
            )}
          </div>
        )
      )}
      {incForm && (
        <IncrementForm me={me} onClose={() => setIncForm(false)}
          maxRaisePct={inc?.maxRaisePct || 0}
          onSaved={() => { setIncForm(false); loadInc(); onChanged(); showToast('✓ Increment request submitted'); onOpenMine(); }} />
      )}
    </div>
  );
}

function MyRequests({ kind, me, showToast, onChanged }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(false);
  const load = useCallback(() => getHrPortalRequests({ ...(kind === 'growth' ? {} : { kind }), view: 'mine' })
    .then((r) => { setList((r.requests || []).filter((x) => (kind === 'growth' ? x.kind === 'ijp' || x.kind === 'increment' : true))); setError(''); })
    .catch((e) => setError(errMsg(e))), [kind]);
  useEffect(() => { load(); }, [load]);
  const hasOpenIncrement = kind === 'increment' && (list || []).some((r) => OPEN.includes(r.status));

  const withdraw = async (r) => {
    if (!window.confirm('Withdraw this request?')) return;
    try { await cancelHrPortalRequest(r.id); showToast('Request withdrawn'); load(); onChanged(); } catch (e) { showToast(`⚠ ${errMsg(e)}`); }
  };
  const saved = (msg) => { setForm(false); load(); onChanged(); showToast(msg); };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        {kind === 'grievance' && <button type="button" onClick={() => setForm(true)} className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" />Raise a grievance</button>}
        {kind === 'increment' && <button type="button" disabled={hasOpenIncrement} title={hasOpenIncrement ? 'You already have an increment request in progress' : ''} onClick={() => setForm(true)} className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"><Plus className="w-3.5 h-3.5" />Apply for increment</button>}
      </div>
      {error && <ErrorBox msg={error} />}
      {!list && !error && <Loading />}
      {list && list.length === 0 && <Empty kind={kind} mine />}
      {(list || []).map((r) => <RequestCard key={r.id} r={r} onWithdraw={OPEN.includes(r.status) ? () => withdraw(r) : null} />)}
      {form && kind === 'grievance' && <GrievanceForm me={me} onClose={() => setForm(false)} onSaved={() => saved('✓ Grievance sent to the HR Department Head')} />}
      {form && kind === 'increment' && <IncrementForm me={me} onClose={() => setForm(false)} onSaved={() => saved('✓ Increment request submitted')} />}
    </div>
  );
}

function ReviewList({ kind, me, showToast, onChanged }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('waiting'); // waiting | open | all
  const [acting, setActing] = useState(null); // { r, action }
  const load = useCallback(() => getHrPortalRequests({ ...(kind === 'growth' ? {} : { kind }), view: 'review' })
    .then((r) => { setList((r.requests || []).filter((x) => (kind === 'growth' ? x.kind === 'ijp' || x.kind === 'increment' : true))); setError(''); })
    .catch((e) => setError(errMsg(e))), [kind]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (list || []).filter((r) => (filter === 'waiting' ? r.waitingOnMe : filter === 'open' ? OPEN.includes(r.status) : true)), [list, filter]);
  const waitingCount = (list || []).filter((r) => r.waitingOnMe).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {[['waiting', `Waiting on me${list ? ` (${waitingCount})` : ''}`], ['open', 'All open'], ['all', 'All']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} className={`px-3 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${filter === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{l}</button>
        ))}
        <button type="button" onClick={load} className="ml-auto p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer" title="Refresh"><RefreshCw className="w-3.5 h-3.5 text-slate-500" /></button>
      </div>
      {error && <ErrorBox msg={error} />}
      {!list && !error && <Loading />}
      {list && shown.length === 0 && <Empty kind={kind} />}
      {shown.map((r) => <RequestCard key={r.id} r={r} showOwner actions={r.waitingOnMe ? actionsFor(r, me) : []} onAct={(action) => setActing({ r, action })} />)}
      {acting && <DecisionModal acting={acting} me={me} onClose={() => setActing(null)} onDone={(msg) => { setActing(null); load(); onChanged(); showToast(msg); }} />}
    </div>
  );
}

// Buttons for a request waiting on this reviewer: [action, label, tone]
function actionsFor(r, me) {
  if (r.kind === 'grievance') return [...(r.status === 'open' ? [['review', 'Mark under review', 'sky']] : []), ['resolve', 'Resolve', 'emerald'], ['close', 'Close', 'slate']];
  if (r.kind === 'ijp') return [...(r.status !== 'shortlisted' ? [['review', 'Mark under review', 'sky']] : []), ['approve', 'Approve promotion', 'emerald'], ['reject', 'Reject', 'rose']];
  return [['approve', 'Approve', 'emerald'], ['reject', 'Reject', 'rose']];
}

function DecisionModal({ acting, me, onClose, onDone }) {
  const { r, action } = acting;
  // The HR head's approval of an increment records the approved salary and month
  const finalIncrement = r.kind === 'increment' && action === 'approve' && me.isFinal;
  const noteRequired = (r.kind === 'grievance' && (action === 'resolve' || action === 'close')) || (r.kind === 'ijp' && (action === 'approve' || action === 'reject'));
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState(r.requestedSalary || '');
  const [from, setFrom] = useState(monthNow());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const label = { approve: r.kind === 'ijp' ? 'Approve promotion' : 'Approve', reject: 'Reject', shortlist: 'Shortlist', select: 'Select', review: 'Mark under review', resolve: 'Resolve', close: 'Close' }[action];
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const body = { action, note };
      if (finalIncrement) { body.approvedSalary = amount; body.effectiveFrom = from; }
      await decideHrPortalRequest(r.id, body);
      onDone(`✓ ${label} — ${r.employeeName}`);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={`${label}: ${r.employeeName}`} onClose={onClose}>
      {finalIncrement && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Approved monthly salary" required hint={r.currentSalary ? `Current ${rupees(r.currentSalary)} · asked ${rupees(r.requestedSalary)}` : ''}>
            <input type="number" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Effective from" required><input type="month" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        </div>
      )}
      {r.kind === 'ijp' && (action === 'approve' || action === 'reject') && (
        <p className="text-xs text-slate-600">The employee sees this note in the portal and gets a notification.{action === 'approve' ? ' Mention the new role / designation and when it starts.' : ' Explain the reason and what to work on.'}</p>
      )}
      <Field label={noteRequired ? 'Message to the employee' : 'Note (optional)'} required={noteRequired}>
        <textarea rows={4} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {finalIncrement && <p className="text-[11px] text-slate-500">This records the decision. Update the employee's salary in Payroll from the effective month.</p>}
      <ErrorBox msg={err} />
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
        <button type="button" disabled={busy} onClick={submit} className={`px-4 py-2 rounded-xl text-white text-sm font-bold disabled:opacity-60 cursor-pointer ${action === 'reject' || action === 'close' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#0e6977] hover:bg-[#0a4f5a]'}`}>{busy ? 'Saving…' : label}</button>
      </div>
    </Modal>
  );
}

function Empty({ kind, mine }) {
  const text = mine
    ? { ijp: 'No promotion requests yet. Check "My promotion" to see if you are eligible.', grievance: 'No grievances raised.', increment: 'No increment requests yet.', growth: 'No promotion or increment requests yet. Use "Apply" to start one.' }[kind]
    : 'Nothing here.';
  return <div className="p-10 bg-white rounded-2xl border border-slate-200 text-center text-slate-500 text-sm"><Inbox className="w-8 h-8 mx-auto mb-2 text-slate-300" />{text}</div>;
}

const TONE = { emerald: 'bg-emerald-600 hover:bg-emerald-700 text-white', rose: 'bg-rose-600 hover:bg-rose-700 text-white', sky: 'bg-sky-600 hover:bg-sky-700 text-white', slate: 'bg-slate-700 hover:bg-slate-800 text-white' };
const Info = ({ k, v }) => <div className="p-2 rounded-lg bg-slate-50 border border-slate-100"><div className="text-[10px] font-bold text-slate-400 uppercase">{k}</div><div className="font-semibold text-slate-800">{v || '—'}</div></div>;
const Block = ({ k, v }) => (v ? <div><div className="text-[11px] font-bold text-slate-500 uppercase">{k}</div><p className="text-sm text-slate-800 whitespace-pre-line mt-0.5">{v}</p></div> : null);

function RequestCard({ r, showOwner, actions = [], onAct, onWithdraw }) {
  const [open, setOpen] = useState(false);
  const salaryHidden = r.kind === 'increment' && r.requestedSalary === null; // Team Leads don't see salary figures
  const title = r.kind === 'ijp' ? 'Promotion request' : r.kind === 'grievance' ? r.subject : salaryHidden ? 'Salary increment request' : `Increment to ${rupees(r.requestedSalary)}`;
  const pct = r.currentSalary && r.requestedSalary ? Math.round(((r.requestedSalary - r.currentSalary) / r.currentSalary) * 1000) / 10 : null;
  const sub = r.kind === 'grievance'
    ? `${r.category}${r.priority ? ` · ${r.priority} priority` : ''}`
    : r.kind === 'increment'
      ? (r.currentSalary ? `Current ${rupees(r.currentSalary)}${pct !== null ? ` · +${pct}%` : ''}` : '')
      : (r.currentDetails?.designation ? `Currently ${r.currentDetails.designation}` : '');
  return (
    <div className={`bg-white rounded-2xl border ${r.waitingOnMe ? 'border-amber-300 ring-1 ring-amber-200' : 'border-slate-200'}`}>
      <button type="button" onClick={() => setOpen(!open)} className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer hover:bg-slate-50 rounded-2xl">
        <div className="min-w-0">
          {showOwner && <div className="text-[11px] font-bold text-[#0e6977]">{r.employeeName} · {r.role || '—'}{r.branch ? ` · ${r.branch}` : ''}</div>}
          <div className="font-bold text-slate-900 truncate">{title}</div>
          <div className="text-xs text-slate-500">{[sub, `Submitted ${when(r.createdAt)}`].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="flex items-center gap-2">
          {r.waitingOnMe && <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black flex items-center gap-1"><Clock className="w-3 h-3" />Your action</span>}
          <Badge s={r.status} />
          {open ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </div>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-3 text-sm">
          {r.kind === 'ijp' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <Info k="Designation" v={r.currentDetails?.designation} />
                <Info k="Joined" v={r.currentDetails?.joiningDate ? prettyDate(r.currentDetails.joiningDate) : ''} />
                <Info k="Experience" v={r.currentDetails?.experience} />
                <Info k="Reporting to" v={r.currentDetails?.reportingTo} />
              </div>
              {r.performance && (
                <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 space-y-2">
                  <div className="text-[11px] font-bold text-indigo-800 uppercase">Performance when applied</div>
                  {Array.isArray(r.performance.months) && (
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {r.performance.months.map((mo) => <Info key={mo.month} k={monthName(mo.month)} v={`${mo.pct === null || mo.pct === undefined ? 'No target' : `${mo.pct}% of target`} · ${mo.admissions} adm. · ${mo.calls ?? 0} calls`} />)}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                    {(r.performance.checks || []).map((c) => <span key={c.key} className="flex items-center gap-1">{CHECK_ICON[c.status]}{c.label.replace(/ \(.*\)$/, '')}: <b>{c.status === 'na' ? 'not on record' : fmtVal(c.actual, c.unit)}</b> (need {fmtVal(c.need, c.unit)})</span>)}
                  </div>
                </div>
              )}
              {['approved', 'selected', 'rejected'].includes(r.status) && r.hrDecision && (
                <div className={`p-3 rounded-xl border ${r.status === 'rejected' ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'}`}>
                  <div className={`text-[11px] font-bold uppercase ${r.status === 'rejected' ? 'text-rose-800' : 'text-emerald-800'}`}>
                    Management's decision · {r.status === 'rejected' ? 'Rejected' : 'Approved'} by {r.hrDecision.by}{r.hrDecision.at ? ` · ${when(r.hrDecision.at)}` : ''}
                  </div>
                  {r.hrDecision.note && <p className="text-sm text-slate-800 whitespace-pre-line mt-1">{r.hrDecision.note}</p>}
                </div>
              )}
              <Block k="About current role" v={r.currentDetails?.notes} />
              <Block k="Achievements" v={r.achievements} />
              <Block k="Roles & responsibilities" v={r.responsibilities} />
            </>
          )}
          {r.kind === 'grievance' && (
            <>
              <Block k="Issue" v={r.description} />
              {r.response && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[11px] font-bold text-emerald-800 uppercase">Response from HR</div>
                  <p className="text-sm text-emerald-900 whitespace-pre-line mt-1">{r.response}</p>
                </div>
              )}
            </>
          )}
          {r.kind === 'increment' && (
            <>
              {!salaryHidden && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <Info k="Current" v={r.currentSalary ? rupees(r.currentSalary) : ''} />
                  <Info k="Requested" v={rupees(r.requestedSalary)} />
                  {r.status === 'approved' && <Info k="Approved" v={rupees(r.approvedSalary)} />}
                  {r.status === 'approved' && <Info k="Effective from" v={r.effectiveFrom} />}
                </div>
              )}
              {r.performance && Array.isArray(r.performance.checks) && (
                <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-1.5">
                  <div className="text-[11px] font-bold text-emerald-800 uppercase">Performance when applied</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                    {r.performance.checks.map((c) => <span key={c.key} className="flex items-center gap-1">{CHECK_ICON[c.status]}{c.label.replace(/ \(.*\)$/, '')}: <b>{c.status === 'na' ? 'not on record' : fmtVal(c.actual, c.unit)}</b> (need {fmtVal(c.need, c.unit)})</span>)}
                  </div>
                </div>
              )}
              <Block k="Achievements" v={r.achievements} />
              <Block k="Justification" v={r.justification} />
            </>
          )}
          {(r.history || []).length > 0 && (
            <div className="text-xs text-slate-500 space-y-1 pt-1">
              {r.history.map((h, i) => (
                <div key={i} className="flex gap-2"><span className="text-slate-400 whitespace-nowrap">{when(h.at)}</span><span><b className="text-slate-700">{h.by}</b> · {h.action}{h.note ? ` — ${h.note}` : ''}</span></div>
              ))}
            </div>
          )}
          {(actions.length > 0 || onWithdraw) && (
            <div className="flex flex-wrap gap-2 pt-1">
              {actions.map(([a, l, t]) => (
                <button key={a} type="button" onClick={() => onAct(a)} className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${TONE[t]}`}>
                  {a === 'reject' || a === 'close' ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}{l}
                </button>
              ))}
              {onWithdraw && <button type="button" onClick={onWithdraw} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">Withdraw</button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
