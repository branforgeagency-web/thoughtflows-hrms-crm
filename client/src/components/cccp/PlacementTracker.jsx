import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, FileSpreadsheet, Loader2, Pencil, Plus, Search, Trash2, Upload, UserPlus, X } from 'lucide-react';
import PaginationBar from '../PaginationBar';
import MatchStudents from './MatchStudents';
import { readSheetFile } from '../staffdesk/sheetReader';
import { parsePlacementWorkbook, SCHEDULE_STATUSES } from '../../utils/placementSheet';
import {
  getTrackerOverview, getTrackerOptions, getTrackerList, saveTrackerRow, deleteTrackerRow, bulkTrackerSchedules, importTrackerRows, runTrackerMatch, searchTrackerStudents, onDataUpdate, notifyDataUpdate
} from '../../services/api';

// CCCP → Placement Tracker. Job opening → candidates sent → status → placed → joining.
// Replaces the "Scheduled List" and "Placed Data" sheets; every total is worked out from the entries.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TABS = [['overview', 'Overview'], ['openings', 'Job Openings'], ['schedules', 'Interview Schedule'], ['placed', 'Placed Students'], ['certs', 'Certification Cleared'], ['match', 'Match Students'], ['import', 'Import from Sheet']];
const REASONS = ['Assessment', 'Technical', 'Anatomy', 'Group discussion', 'HR round', 'Manager round', 'Screening', 'Communication'];
const BRANCHES = ['Online', 'Saravanampatti', 'Hopes', 'Gandhipuram', 'Trichy', 'Salem', 'Ameerpet', 'Dilsukhnagar', 'Vizag', 'Tirupati', 'Trivandrum', 'Kochi', 'Theni', 'Pune', 'Kollapur'];
const YES = ['Yes', 'No'];
const errText = (e) => e?.response?.data?.error || e?.message || 'Something went wrong. Please try again.';
const day = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${m[3]} ${MONTHS[m[2] - 1]} ${m[1]}` : v || '—'; };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const inputCls = 'w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100';
const btnMain = 'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-bold text-white bg-[#102a45] hover:bg-[#1d3d60] disabled:opacity-50 whitespace-nowrap';
const btnPlain = 'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap';
const card = 'bg-white rounded-2xl border border-slate-200 shadow-sm';
const th = 'px-3 py-2.5 text-left text-[11px] font-bold text-slate-500 whitespace-nowrap';
const td = 'px-3 py-2.5 align-top text-xs text-slate-700';

const TONE = {
  Selected: 'bg-emerald-50 text-emerald-700 border-emerald-200', Joined: 'bg-emerald-600 text-white border-emerald-600', 'Waiting for offer': 'bg-teal-50 text-teal-700 border-teal-200', 'Will join': 'bg-teal-50 text-teal-700 border-teal-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200', 'Not attended': 'bg-orange-50 text-orange-700 border-orange-200', 'Not joined': 'bg-orange-50 text-orange-700 border-orange-200', 'Selected, not joined': 'bg-orange-50 text-orange-700 border-orange-200',
  Scheduled: 'bg-sky-50 text-sky-700 border-sky-200', 'Waiting for result': 'bg-indigo-50 text-indigo-700 border-indigo-200', 'On hold': 'bg-amber-50 text-amber-700 border-amber-200', 'No response': 'bg-amber-50 text-amber-700 border-amber-200', Open: 'bg-emerald-50 text-emerald-700 border-emerald-200'
};
const Pill = ({ v }) => (v ? <span className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap ${TONE[v] || 'bg-slate-50 text-slate-600 border-slate-200'}`}>{v}</span> : <span className="text-slate-400">—</span>);
const Tick = ({ v }) => (v === 'Yes' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-label="Yes" /> : <span className="text-slate-400">{v === 'No' ? 'No' : '—'}</span>);
const Pick = ({ value, onChange, options, all, label, className = '' }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputCls} ${className}`}>
    {all !== undefined && <option value="">{all}</option>}
    {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>))}
  </select>
);

function Modal({ title, sub, onClose, children, footer, wide }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-4xl' : 'max-w-2xl'} max-h-[92vh] flex flex-col`}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <div className="min-w-0"><h3 className="text-base font-bold text-slate-900">{title}</h3>{sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-5 py-4 overflow-y-auto flex-1">{children}</div>
        <div className="px-5 py-3 border-t border-slate-100 flex flex-wrap justify-end gap-2">{footer}</div>
      </div>
    </div>
  );
}
const Field = ({ label, need, children, full }) => (
  <label className={`block ${full ? 'sm:col-span-2' : ''}`}><span className="block text-[11px] font-bold text-slate-600 mb-1">{label}{need && <span className="text-rose-600"> *</span>}</span>{children}</label>
);

// ---- what each list holds: [field, label, type, options] ----
const PERSON = [['name', 'Name', 'text', null, true], ['phone', 'Mobile number', 'tel']];
const FORMS = {
  openings: { title: 'job opening', fields: [['company', 'Company', 'company', null, true], ['location', 'Location'], ['speciality', 'Speciality'], ['status', 'Status', 'pick', ['Open', 'On hold', 'Closed']], ['openings', 'Number of openings'], ['salary', 'Salary'], ['experience', 'Fresher / Experience', 'pick', ['Fresher', 'Experienced', 'Both']], ['stream', 'Life science', 'pick', ['Life Science', 'Non Life Science', 'Both']], ['certified', 'Certified', 'pick', ['Certified', 'Non Certified', 'Both']], ['mode', 'Interview mode', 'pick', ['Direct walk-in', 'Virtual', 'Both']], ['interviewDate', 'Interview date'], ['interviewTime', 'Interview time'], ['venue', 'Interview location'], ['shift', 'Shift'], ['bond', 'Bond'], ['deadline', 'Deadline'], ['taName', 'Company contact (TA)'], ['date', 'Opening date', 'date'], ['description', 'Description', 'area']] },
  schedules: { title: 'candidate', fields: [...PERSON, ['email', 'Email'], ['company', 'Company', 'company', null, true], ['location', 'Location'], ['interviewDate', 'Interview date', 'date'], ['status', 'Status', 'pick', SCHEDULE_STATUSES], ['rejectReason', 'Rejected in', 'pick', REASONS], ['followUpDate', 'Next follow-up', 'date'], ['spokenBy', 'Spoken by', 'team'], ['branch', 'Branch', 'pick', BRANCHES], ['course', 'Course'], ['qualification', 'Qualification'], ['passedOut', 'Year of passing'], ['stream', 'Life science', 'pick', ['Life Science', 'Non Life Science']], ['certified', 'Certified', 'pick', ['Certified', 'Non Certified']], ['resume', 'Resume received', 'pick', YES], ['statusNote', 'Note', 'area']] },
  placed: { title: 'placed student', fields: [...PERSON, ['company', 'Company', 'company', null, true], ['date', 'Placed date', 'date'], ['branch', 'Branch', 'pick', BRANCHES], ['joiningStatus', 'Joining status', 'pick', ['Waiting for offer', 'Will join', 'Joined', 'Not joined']], ['placedBy', 'Placed by', 'pick', ['TF', 'Own']], ['certified', 'Certified', 'pick', ['Certified', 'Non Certified']], ['experience', 'Fresher / Experience', 'pick', ['Fresher', 'Experienced']], ['course', 'Course'], ['hrName', 'HR name'], ['taName', 'TA name', 'team'], ['photo', 'Photo received', 'pick', YES], ['review', 'Review received', 'pick', YES], ['post', 'Posted', 'pick', YES], ['canva', 'Canva updated', 'pick', YES], ['instaId', 'Instagram ID'], ['joiningNote', 'Joining note', 'area']] },
  certs: { title: 'certification', fields: [...PERSON, ['certification', 'Certification', 'pick', ['CPC', 'CCS', 'CIC', 'CRC', 'CPMA', 'COC', 'CPB'], true], ['percentage', 'Percentage', 'number'], ['date', 'Date cleared', 'date'], ['branch', 'Branch', 'pick', BRANCHES], ['course', 'Course'], ['hrName', 'HR name'], ['experience', 'Fresher / Experience', 'pick', ['Fresher', 'Experienced']], ['instaId', 'Instagram ID']] }
};

function RowModal({ kind, row, options, onClose, onSaved }) {
  const form = FORMS[kind];
  const [f, setF] = useState(() => ({ ...(row?._id ? {} : { ...(kind === 'openings' ? { status: 'Open' } : {}), ...(kind !== 'schedules' ? { date: today() } : {}) }), ...(row || {}) }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try {
      // Send only what changed, so an old mobile number format is never touched
      const out = Object.fromEntries(form.fields.map(([k]) => [k, f[k] ?? '']).filter(([k, v]) => !row?._id || v !== (row[k] ?? '')));
      const r = await saveTrackerRow(kind, row?._id, out);
      onSaved(r.note ? `Saved. ${r.note}` : 'Saved');
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Modal title={`${row?._id ? 'Edit' : 'Add'} ${form.title}`} onClose={onClose}
      footer={<><button type="button" className={btnPlain} onClick={onClose}>Cancel</button><button type="button" className={btnMain} disabled={busy} onClick={save}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Save</button></>}>
      {err && <p role="alert" className="mb-3 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        {form.fields.filter(([k]) => k !== 'rejectReason' || f.status === 'Rejected').map(([k, label, type = 'text', opts, need]) => {
          const set = (v) => setF((p) => ({ ...p, [k]: v }));
          const v = f[k] ?? '';
          return (
            <Field key={k} label={label} need={need} full={type === 'area'}>
              {type === 'pick' ? <Pick label={label} value={v} onChange={set} all={k === 'status' ? undefined : 'Not entered'} options={v && !opts.includes(v) ? [v, ...opts] : k === 'status' && !v ? [['', 'Shortlisted'], ...opts.slice(1)] : opts} />
                : type === 'area' ? <textarea value={v} onChange={(e) => set(e.target.value)} rows={3} className={`${inputCls} h-auto py-2`} />
                  : <input value={v} onChange={(e) => set(e.target.value)} type={['date', 'tel', 'number'].includes(type) ? type : 'text'} list={type === 'company' ? 'tracker-companies' : type === 'team' ? 'tracker-team' : undefined} className={inputCls} />}
            </Field>
          );
        })}
      </div>
      <NameLists options={options} />
    </Modal>
  );
}
const NameLists = ({ options }) => (<><datalist id="tracker-companies">{(options.companies || []).map((c) => <option key={c} value={c} />)}</datalist><datalist id="tracker-team">{(options.team || []).filter((t) => !t.includes('/')).map((c) => <option key={c} value={c} />)}</datalist></>);

// Send candidates to one company: portal students by search, or typed in
function ScheduleModal({ opening, options, me, onClose, onSaved }) {
  const [d, setD] = useState({ company: opening?.company || '', location: opening?.location || '', interviewDate: /^\d{4}-\d{2}-\d{2}$/.test(opening?.interviewDate || '') ? opening.interviewDate : '', spokenBy: me || '', followUpDate: '', openingId: opening?._id || '' });
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [finding, setFinding] = useState(false);
  const [typed, setTyped] = useState({ name: '', phone: '', branch: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    let live = true;
    const t = setTimeout(async () => { setFinding(true); try { const r = await searchTrackerStudents(q.trim()); if (live) setFound(r); } catch (e) { if (live) setErr(errText(e)); } finally { if (live) setFinding(false); } }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const add = (c) => setList((l) => (l.some((x) => x.phone === c.phone) ? l : [...l, c]));
  const addTyped = () => {
    const phone = typed.phone.replace(/\D/g, '').slice(-10);
    if (!typed.name.trim() || phone.length !== 10) { setErr('Enter the name and a 10-digit mobile number'); return; }
    setErr(''); add({ ...typed, name: typed.name.trim(), phone }); setTyped({ name: '', phone: '', branch: typed.branch });
  };
  const save = async () => {
    if (!d.company.trim()) { setErr('Company is required'); return; }
    setBusy(true); setErr('');
    try {
      const r = await bulkTrackerSchedules({ details: { ...d, status: d.interviewDate ? 'Scheduled' : 'Shortlisted' }, candidates: list });
      onSaved(`${r.done} candidate${r.done === 1 ? '' : 's'} added to ${d.company}${r.already?.length ? `. Already in process there: ${r.already.join(', ')}` : ''}`);
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Modal wide title="Schedule candidates" sub={opening ? [opening.company, opening.location, opening.speciality].filter(Boolean).join(' · ') : 'Send one or more candidates to a company'} onClose={onClose}
      footer={<><button type="button" className={btnPlain} onClick={onClose}>Cancel</button><button type="button" className={btnMain} disabled={busy || !list.length} onClick={save}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Add {list.length || ''} candidate{list.length === 1 ? '' : 's'}</button></>}>
      {err && <p role="alert" className="mb-3 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <Field label="Company" need><input className={inputCls} list="tracker-companies" value={d.company} onChange={set('company')} disabled={Boolean(opening)} /></Field>
        <Field label="Location"><input className={inputCls} value={d.location} onChange={set('location')} /></Field>
        <Field label="Interview date"><input type="date" className={inputCls} value={d.interviewDate} onChange={set('interviewDate')} /></Field>
        <Field label="Next follow-up"><input type="date" className={inputCls} value={d.followUpDate} onChange={set('followUpDate')} /></Field>
        <Field label="Spoken by"><input className={inputCls} list="tracker-team" value={d.spokenBy} onChange={set('spokenBy')} /></Field>
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-4">
        <div className="space-y-3 min-w-0">
          <Field label="Find a portal student">
            <div className="relative"><Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" /><input className={`${inputCls} pl-8`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile or student ID" /></div>
          </Field>
          {finding && <p className="text-xs text-slate-500">Searching…</p>}
          {!finding && q.trim().length >= 2 && !found.length && <p className="text-xs text-slate-500">No student found. You can type the details below.</p>}
          {found.length > 0 && (
            <ul className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
              {found.map((s) => { const has = list.some((x) => x.phone === s.phone); return (
                <li key={s.studentId}><button type="button" disabled={has || s.phone.length !== 10} onClick={() => add(s)} className="w-full text-left px-3 py-2 hover:bg-slate-50 disabled:opacity-50 flex items-center justify-between gap-2">
                  <span className="min-w-0"><span className="block text-xs font-bold text-slate-800 truncate">{s.name}</span><span className="block text-[11px] text-slate-500 truncate">{[s.studentId, s.phone || 'No mobile', s.branch].filter(Boolean).join(' · ')}</span></span>
                  {has ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <Plus className="w-4 h-4 text-slate-500 shrink-0" />}
                </button></li>); })}
            </ul>
          )}
          <div>
            <span className="block text-[11px] font-bold text-slate-600 mb-1">Or type the details</span>
            <div className="grid grid-cols-2 gap-2">
              <input aria-label="Name" className={inputCls} placeholder="Name" value={typed.name} onChange={(e) => setTyped({ ...typed, name: e.target.value })} />
              <input aria-label="Mobile number" className={inputCls} placeholder="Mobile number" inputMode="tel" value={typed.phone} onChange={(e) => setTyped({ ...typed, phone: e.target.value })} />
              <Pick label="Branch" value={typed.branch} onChange={(v) => setTyped({ ...typed, branch: v })} all="Branch" options={BRANCHES} />
              <button type="button" className={btnPlain} onClick={addTyped}><Plus className="w-3.5 h-3.5" />Add to list</button>
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <span className="block text-[11px] font-bold text-slate-600 mb-1">Candidates to add ({list.length})</span>
          <ul className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-80 overflow-y-auto min-h-[120px]">
            {!list.length && <li className="px-3 py-8 text-center text-xs text-slate-500">Choose students on the left.</li>}
            {list.map((c) => <li key={c.phone} className="px-3 py-2 flex items-center justify-between gap-2"><span className="min-w-0"><span className="block text-xs font-bold text-slate-800 truncate">{c.name}</span><span className="block text-[11px] text-slate-500">{[c.phone, c.branch].filter(Boolean).join(' · ')}</span></span>
              <button type="button" aria-label={`Remove ${c.name}`} onClick={() => setList((l) => l.filter((x) => x.phone !== c.phone))} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-3.5 h-3.5" /></button></li>)}
          </ul>
        </div>
      </div>
      <NameLists options={options} />
    </Modal>
  );
}

function BulkStatusModal({ count, onClose, onSave }) {
  const [c, setC] = useState({ status: '', rejectReason: '', followUpDate: '', statusNote: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => { setBusy(true); setErr(''); try { await onSave(c); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return (
    <Modal title={`Update ${count} candidate${count === 1 ? '' : 's'}`} onClose={onClose} footer={<><button type="button" className={btnPlain} onClick={onClose}>Cancel</button><button type="button" className={btnMain} disabled={!c.status || busy} onClick={save}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Update</button></>}>
      {err && <p role="alert" className="mb-3 text-xs font-semibold text-rose-700">{err}</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Status" need><Pick label="Status" value={c.status} onChange={(v) => setC({ ...c, status: v })} all="Choose status" options={SCHEDULE_STATUSES} /></Field>
        {c.status === 'Rejected' && <Field label="Rejected in"><Pick label="Rejected in" value={c.rejectReason} onChange={(v) => setC({ ...c, rejectReason: v })} all="Not entered" options={REASONS} /></Field>}
        <Field label="Next follow-up"><input type="date" className={inputCls} value={c.followUpDate} onChange={(e) => setC({ ...c, followUpDate: e.target.value })} /></Field>
        <Field label="Note" full><textarea rows={2} className={`${inputCls} h-auto py-2`} value={c.statusNote} onChange={(e) => setC({ ...c, statusNote: e.target.value })} /></Field>
      </div>
      {['Selected', 'Waiting for offer', 'Joined'].includes(c.status) && <p className="mt-3 text-xs text-slate-600">They will also be added to Placed Students.</p>}
    </Modal>
  );
}

const Who = ({ r }) => (<div className="min-w-[150px]"><div className="font-bold text-slate-900">{r.name}</div><div className="text-[11px] text-slate-500">{r.phone || 'No mobile'}{r.altPhone ? ` / ${r.altPhone}` : ''}</div>{r.studentId && <div className="text-[11px] font-semibold text-teal-700">{r.studentId}</div>}</div>);
const Two = ({ a, b, w = 'min-w-[110px]' }) => (<div className={w}><div>{a || '—'}</div>{b && <div className="text-[11px] text-slate-500">{b}</div>}</div>);
const ym = (r) => (r.month ? `${MONTHS[r.month - 1]} ${r.year}` : String(r.year));
const COLUMNS = {
  openings: [['Company', (r) => <div className="min-w-[160px]"><div className="font-bold text-slate-900">{r.company}</div><div className="text-[11px] text-slate-500">{r.location}</div></div>], ['Speciality', (r) => <div className="min-w-[130px] max-w-[220px]">{r.speciality || '—'}</div>], ['For', (r) => <Two a={r.experience} b={[r.certified, r.stream].filter(Boolean).join(' · ')} />], ['Interview', (r) => <Two a={day(r.interviewDate)} b={[r.interviewTime, r.mode].filter(Boolean).join(' · ')} />], ['Openings', (r) => r.openings || '—'], ['Salary', (r) => <div className="min-w-[90px] max-w-[160px]">{r.salary || '—'}</div>], ['Contact', (r) => r.taName || '—'], ['Added', (r) => <span className="whitespace-nowrap">{day(r.date)}</span>], ['Sent / Selected', (r) => `${r.sent || 0} / ${r.selected || 0}`], ['Status', (r) => <Pill v={r.status} />]],
  placed: [['Student', (r) => <Who r={r} />], ['Company', (r) => <span className="font-semibold">{r.company || '—'}</span>], ['Placed', (r) => <Two a={r.date ? day(r.date) : ym(r)} b={r.placedBy === 'Own' ? 'Own' : r.placedBy ? 'By TF' : ''} />], ['Branch', (r) => r.branch || '—'], ['Course', (r) => <Two a={r.course} b={r.certified} />], ['HR / TA', (r) => <Two a={r.hrName} b={r.taName} />], ['Joining', (r) => <div className="min-w-[110px]"><Pill v={r.joiningStatus} />{r.joiningNote && r.joiningNote.toLowerCase() !== r.joiningStatus.toLowerCase() && <div className="text-[11px] text-slate-500 mt-1">{r.joiningNote}</div>}</div>], ['Photo', (r) => <Tick v={r.photo} />], ['Review', (r) => <Tick v={r.review} />], ['Post', (r) => <Tick v={r.post} />], ['Canva', (r) => <Tick v={r.canva} />]],
  certs: [['Student', (r) => <Who r={r} />], ['Certification', (r) => <span className="font-semibold">{r.certification || '—'}</span>], ['Percentage', (r) => (r.percentage === null || r.percentage === undefined ? '—' : `${r.percentage}%`)], ['Date', (r) => <span className="whitespace-nowrap">{r.date ? day(r.date) : ym(r)}</span>], ['Branch', (r) => r.branch || '—'], ['Course', (r) => r.course || '—'], ['HR', (r) => r.hrName || '—'], ['Fresher / Exp', (r) => r.experience || '—'], ['Instagram', (r) => r.instaId || '—']]
};

function ListTab({ kind, scope, filters, setFilters, options, me, notify, version }) {
  const [data, setData] = useState({ items: [], total: 0, pages: 1 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [state, setState] = useState('loading');
  const [picked, setPicked] = useState(() => new Set());
  const [edit, setEdit] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [bulk, setBulk] = useState(false);
  const [del, setDel] = useState(null);
  const [busyId, setBusyId] = useState('');
  const run = useRef(0);
  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const params = useMemo(() => ({ ...scope, ...filters, openingName: undefined, ...(filters.openingId ? { year: '', month: '' } : {}), q: search, limit }), [scope, filters, search, limit]);
  useEffect(() => { setPage(1); setPicked(new Set()); }, [params]);
  const load = useCallback(async () => {
    const mine = ++run.current;
    setState('loading');
    try { const r = await getTrackerList(kind, { ...params, page }); if (mine !== run.current) return; setData(r); setState('ok'); if (page > r.pages) setPage(r.pages); } catch (e) { if (mine === run.current) setState(errText(e)); }
  }, [kind, params, page]);
  useEffect(() => { load(); }, [load, version]);
  const done = (msg) => { setEdit(null); setSchedule(null); setBulk(false); setDel(null); setPicked(new Set()); notify(msg); };
  const quick = async (r, status) => {
    setBusyId(r._id);
    try { const x = await saveTrackerRow(kind, r._id, { status }); notify(`${r.name}: ${status}${status === 'Selected' ? '. Added to Placed Students' : ''}${x.note ? `. ${x.note}` : ''}`); } catch (e) { notify(errText(e)); } finally { setBusyId(''); }
  };
  const setF = (k) => (v) => setFilters({ ...filters, [k]: v });
  const cols = kind === 'schedules' ? [
    ['Candidate', (r) => <Who r={r} />], ['Company', (r) => <div className="min-w-[130px]"><div className="font-semibold">{r.company}</div><div className="text-[11px] text-slate-500">{[r.location, r.interviewDate && day(r.interviewDate)].filter(Boolean).join(' · ')}</div></div>],
    ['Branch', (r) => <Two a={r.branch} b={r.course} />], ['Education', (r) => <Two a={r.qualification} b={[r.passedOut, r.stream].filter(Boolean).join(' · ')} />], ['Certified', (r) => <span className="whitespace-nowrap">{r.certified || '—'}</span>],
    ['Status', (r) => <div className="w-[165px]"><select aria-label={`Status of ${r.name}`} disabled={busyId === r._id} value={r.status} onChange={(e) => quick(r, e.target.value)} className={`w-full h-8 px-2 rounded-lg border text-[11px] font-bold ${TONE[r.status] || 'bg-slate-50 text-slate-700 border-slate-200'}`}>{SCHEDULE_STATUSES.map((s) => <option key={s} value={s} className="bg-white text-slate-800">{s}</option>)}</select>
      {(r.rejectReason || (r.statusNote && r.statusNote.toLowerCase() !== r.status.toLowerCase())) && <div className="text-[11px] text-slate-500 mt-1 break-words">{r.statusNote && r.statusNote.toLowerCase() !== r.status.toLowerCase() ? r.statusNote : `Rejected in ${r.rejectReason}`}</div>}</div>],
    ['Updated', (r) => <Two a={r.statusDate ? day(r.statusDate) : ym(r)} b={r.followUpDate ? `Follow up ${day(r.followUpDate)}` : ''} />], ['Spoken by', (r) => r.spokenBy || '—'], ['Resume', (r) => <Tick v={r.resume} />]
  ] : COLUMNS[kind];
  const active = Object.values(filters).some(Boolean) || search;
  return (
    <div className="space-y-3">
      <div className={`${card} p-3 flex flex-wrap items-center gap-2`}>
        <div className="relative flex-1 min-w-[190px]"><Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" /><input aria-label="Search" className={`${inputCls} pl-8`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'openings' ? 'Company, location or speciality' : 'Name, mobile, student ID or company'} /></div>
        {kind !== 'certs' && <Pick className="!w-44" label="Company" value={filters.company || ''} onChange={setF('company')} all="All companies" options={options.companies || []} />}
        {kind === 'openings' && <Pick className="!w-32" label="Status" value={filters.status || ''} onChange={setF('status')} all="All status" options={['Open', 'On hold', 'Closed']} />}
        {kind === 'schedules' && <>
          <Pick className="!w-40" label="Show" value={filters.view || ''} onChange={setF('view')} all="All candidates" options={[['due', 'Follow-up due'], ['pending', 'Still in process']]} />
          {!filters.view && <Pick className="!w-44" label="Status" value={filters.status || ''} onChange={setF('status')} all="All status" options={SCHEDULE_STATUSES} />}
          <Pick className="!w-36" label="Spoken by" value={filters.spokenBy || ''} onChange={setF('spokenBy')} all="All team" options={(options.team || []).filter((t) => !t.includes('/'))} />
        </>}
        {kind === 'placed' && <>
          <Pick className="!w-40" label="Joining status" value={filters.joiningStatus || ''} onChange={setF('joiningStatus')} all="Any joining status" options={['Waiting for offer', 'Will join', 'Joined', 'Not joined']} />
          <Pick className="!w-40" label="Show" value={filters.view || ''} onChange={setF('view')} all="All placed" options={[['photo', 'Photo pending'], ['review', 'Review pending'], ['post', 'Post pending']]} />
        </>}
        {active && <button type="button" className="text-xs font-bold text-teal-700 px-2 h-9" onClick={() => { setFilters({}); setQ(''); }}>Clear</button>}
        <div className="flex gap-2 ml-auto">
          {kind === 'schedules' ? <button type="button" className={btnMain} onClick={() => setSchedule({})}><UserPlus className="w-3.5 h-3.5" />Schedule candidates</button>
            : <button type="button" className={btnMain} onClick={() => setEdit({})}><Plus className="w-3.5 h-3.5" />Add {FORMS[kind].title}</button>}
        </div>
      </div>
      {filters.openingId && <p className="text-xs text-slate-600 px-1">Candidates sent for <b>{filters.openingName}</b></p>}
      {picked.size > 0 && <div className="flex items-center gap-3 px-4 py-2 rounded-xl bg-teal-50 border border-teal-200 text-xs font-bold text-teal-900">{picked.size} selected<button type="button" className={btnMain} onClick={() => setBulk(true)}>Update status</button><button type="button" className="font-bold text-teal-700" onClick={() => setPicked(new Set())}>Clear selection</button></div>}
      <div className={`${card} overflow-hidden`}>
        <div className="overflow-x-auto" aria-busy={state === 'loading'}>
          <table className="w-full border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200"><tr>
              {kind === 'schedules' && <th className={`${th} w-9`}><input type="checkbox" aria-label="Select all on this page" checked={data.items.length > 0 && data.items.every((r) => picked.has(r._id))} onChange={(e) => setPicked(e.target.checked ? new Set(data.items.map((r) => r._id)) : new Set())} /></th>}
              {cols.map(([h]) => <th key={h} className={th}>{h}</th>)}<th className={`${th} text-right sticky right-0 bg-slate-50`}>Actions</th></tr></thead>
            <tbody className={`divide-y divide-slate-100 ${state === 'loading' ? 'opacity-50' : ''}`}>
              {data.items.map((r) => (
                <tr key={r._id} className="group hover:bg-slate-50">
                  {kind === 'schedules' && <td className={td}><input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r._id)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(r._id)) n.delete(r._id); else n.add(r._id); return n; })} /></td>}
                  {cols.map(([h, show]) => <td key={h} className={td}>{show(r)}</td>)}
                  <td className={`${td} text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50`}>
                    {kind === 'openings' && r.status !== 'Closed' && <button type="button" className="inline-flex items-center gap-1 h-8 px-2.5 mr-1 rounded-lg text-[11px] font-bold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100" onClick={() => setSchedule(r)}><UserPlus className="w-3.5 h-3.5" />Schedule</button>}
                    {kind === 'openings' && r.sent > 0 && <button type="button" className="h-8 px-2 mr-1 text-[11px] font-bold text-slate-700 hover:underline" onClick={() => setFilters({ openingId: r._id, openingName: r.company }, 'schedules')}>Candidates</button>}
                    <button type="button" aria-label="Edit" title="Edit" className="p-2 rounded-lg text-slate-600 hover:bg-slate-100" onClick={() => setEdit(r)}><Pencil className="w-3.5 h-3.5" /></button>
                    <button type="button" aria-label="Delete" title="Delete" className="p-2 rounded-lg text-rose-600 hover:bg-rose-50" onClick={() => setDel(r)}><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && <div className="py-12 px-4 text-center text-xs text-slate-500">{state === 'loading' ? 'Loading…' : state !== 'ok' ? <span className="text-rose-700 font-semibold">{state} <button type="button" className="underline" onClick={load}>Try again</button></span> : active ? 'Nothing matches these filters.' : 'No entries for this period yet.'}</div>}
          {data.items.length > 0 && !['ok', 'loading'].includes(state) && <p className="px-4 py-2 text-xs font-semibold text-rose-700">{state}</p>}
        </div>
      </div>
      <PaginationBar page={page} totalPages={data.pages} totalCount={data.total} limit={limit} onPageChange={setPage} onLimitChange={(n) => { setLimit(n); setPage(1); }} loading={state === 'loading'} itemLabel={kind === 'openings' ? 'openings' : kind === 'schedules' ? 'candidates' : 'students'} />
      {edit && <RowModal kind={kind} row={edit._id ? edit : null} options={options} onClose={() => setEdit(null)} onSaved={done} />}
      {schedule && <ScheduleModal opening={schedule._id ? schedule : null} options={options} me={me} onClose={() => setSchedule(null)} onSaved={done} />}
      {bulk && <BulkStatusModal count={picked.size} onClose={() => setBulk(false)} onSave={async (change) => { const r = await bulkTrackerSchedules({ ids: [...picked], change }); done(`${r.done} updated${r.notes?.length ? `. ${r.notes[0]}` : ''}`); }} />}
      {del && <Modal title="Delete this entry?" onClose={() => setDel(null)} footer={<><button type="button" className={btnPlain} onClick={() => setDel(null)}>Keep</button><button type="button" disabled={busyId === del._id} className={`${btnMain} !bg-rose-600 hover:!bg-rose-700`} onClick={async () => { setBusyId(del._id); try { await deleteTrackerRow(kind, del._id); done('Entry deleted'); } catch (e) { setDel(null); notify(errText(e)); } finally { setBusyId(''); } }}>Delete</button></>}><p className="text-sm text-slate-700"><b>{del.name || del.company}</b>{del.name && del.company ? ` · ${del.company}` : ''}. This cannot be undone.</p></Modal>}
    </div>
  );
}

function Overview({ data, scope, setMonth, go }) {
  const [allCo, setAllCo] = useState(false);
  const s = data.schedule, p = data.placed;
  const count = (n) => s.byStatus.find((x) => x.name === n)?.count || 0;
  const Tile = ({ label, value, sub, onClick }) => <button type="button" onClick={onClick} className={`${card} p-4 text-left hover:border-teal-400`}><div className="text-xs font-semibold text-slate-500">{label}</div><div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{value.toLocaleString('en-IN')}</div><div className="text-[11px] text-slate-500 mt-0.5">{sub}</div></button>;
  const Section = ({ title, children, right }) => <section className={`${card} overflow-hidden`}><div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-900">{title}</h3>{right}</div>{children}</section>;
  const num = 'px-3 py-2 text-xs text-right tabular-nums text-slate-700';
  const Break = ({ rows, field, first }) => (
    <div className="overflow-x-auto"><table className="w-full"><thead className="bg-slate-50"><tr><th className={th}>{first}</th>{['Sent', 'Selected', 'Rejected', 'Not attended', 'In process', 'Other'].map((h) => <th key={h} className={`${th} text-right`}>{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map((r) => <tr key={r.name}><td className="px-3 py-2 text-xs font-semibold">{r.name === 'Not entered' ? <span className="text-slate-500">{r.name}</span> : <button type="button" className="text-left text-slate-800 hover:underline" onClick={() => go('schedules', { [field]: r.name })}>{r.name}</button>}</td><td className={`${num} font-bold`}>{r.total}</td><td className={`${num} text-emerald-700 font-semibold`}>{r.selected}</td><td className={num}>{r.rejected}</td><td className={num}>{r.notAttended}</td><td className={num}>{r.pending}</td><td className={num}>{r.other}</td></tr>)}</tbody></table></div>
  );
  const totals = Array.from({ length: 13 }, (_, i) => p.grid.reduce((a, b) => a + b.months[i], 0));
  if (!s.total && !p.grid.length && !data.certs.total && !data.openings.open) {
    return <div className={`${card} p-10 text-center`}><FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400" /><p className="mt-3 text-sm font-bold text-slate-800">No entries for {scope.year} yet</p><p className="text-xs text-slate-500 mt-1">Bring in the Scheduled List and Placed Data sheets, or add a job opening.</p><div className="mt-4 flex justify-center gap-2"><button type="button" className={btnMain} onClick={() => go('import')}>Import from sheet</button><button type="button" className={btnPlain} onClick={() => go('openings')}>Add job opening</button></div></div>;
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Tile label="Open jobs" value={data.openings.open} sub={`${data.openings.hold} on hold`} onClick={() => go('openings', { status: 'Open' }, { all: true })} />
        <Tile label="Interviews scheduled" value={s.total} sub={`${s.people.toLocaleString('en-IN')} candidates`} onClick={() => go('schedules')} />
        <Tile label="Still in process" value={data.pending} sub={`${count('Waiting for result')} waiting for result`} onClick={() => go('schedules', { view: 'pending' })} />
        <Tile label="Follow-up due" value={data.due} sub="Today or earlier" onClick={() => go('schedules', { view: 'due' })} />
        <Tile label="Placed" value={p.total} sub={`${p.own} by own`} onClick={() => go('placed')} />
        <Tile label="Certification cleared" value={data.certs.total} sub={data.certs.branches[0] ? `Most: ${data.certs.branches[0].name}` : ''} onClick={() => go('certs')} />
      </div>
      <Section title={`Placed students by month, ${data.year}`}>
        <div className="overflow-x-auto"><table className="w-full"><thead className="bg-slate-50"><tr><th className={th}>Branch</th>{MONTHS.map((m, i) => <th key={m} className={`${th} text-right`}><button type="button" onClick={() => setMonth(data.month === i + 1 ? '' : i + 1)} className={data.month === i + 1 ? 'text-teal-700 underline' : 'hover:underline'}>{m}</button></th>)}<th className={`${th} text-right`}>Total</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{p.grid.map((b) => <tr key={b.name}><td className="px-3 py-2 text-xs font-semibold text-slate-800">{b.name}</td>{b.months.slice(1).map((n, i) => <td key={i} className={`${num} ${data.month === i + 1 ? 'bg-teal-50 font-bold' : ''} ${n ? '' : 'text-slate-300'}`}>{n || '–'}</td>)}<td className={`${num} font-bold`}>{b.total}</td></tr>)}
            <tr className="bg-slate-50 font-bold"><td className="px-3 py-2 text-xs">All branches</td>{totals.slice(1).map((n, i) => <td key={i} className={`${num} font-bold`}>{n || '–'}</td>)}<td className={`${num} font-black`}>{totals.reduce((a, b) => a + b, 0)}</td></tr></tbody></table></div>
      </Section>
      <div className="grid xl:grid-cols-3 gap-4 items-start">
        <div className="xl:col-span-2 space-y-4 min-w-0">
          <Section title="Company-wise" right={s.companies.length > 12 && <button type="button" className="text-xs font-bold text-teal-700" onClick={() => setAllCo(!allCo)}>{allCo ? 'Show fewer' : `Show all ${s.companies.length}`}</button>}><Break rows={allCo ? s.companies : s.companies.slice(0, 12)} field="company" first="Company" /></Section>
          <Section title="Team-wise"><Break rows={s.team.slice(0, 15)} field="spokenBy" first="Spoken by" /></Section>
        </div>
        <div className="space-y-4 min-w-0">
          <Section title="Interview status"><ul className="p-4 space-y-2">{s.byStatus.map((x) => <li key={x.name}><button type="button" onClick={() => go('schedules', { status: x.name })} className="w-full text-left"><span className="flex justify-between text-xs"><span className="text-slate-700">{x.name}</span><b className="tabular-nums">{x.count}</b></span><span className="block h-1.5 mt-1 rounded-full bg-slate-100"><span className="block h-1.5 rounded-full bg-teal-600" style={{ width: `${Math.max(1, (x.count / s.byStatus[0].count) * 100)}%` }} /></span></button></li>)}</ul></Section>
          {s.rejectReasons.length > 0 && <Section title="Rejected in"><ul className="p-4 space-y-1.5">{s.rejectReasons.map((x) => <li key={x.name} className="flex justify-between text-xs text-slate-700"><span>{x.name}</span><b className="tabular-nums">{x.count}</b></li>)}</ul></Section>}
          {p.total > 0 && <Section title="After placement"><ul className="p-4 space-y-1.5 text-xs text-slate-700">
            {p.joining.map((x) => <li key={x.name} className="flex justify-between"><button type="button" className="hover:underline" onClick={() => go('placed', { joiningStatus: x.name })}>{x.name}</button><b className="tabular-nums">{x.count}</b></li>)}
            {[['photo', 'Photo pending', p.noPhoto], ['review', 'Review pending', p.noReview], ['post', 'Post pending', p.noPost]].map(([v, l, n]) => <li key={v} className="flex justify-between"><button type="button" className="hover:underline" onClick={() => go('placed', { view: v })}>{l}</button><b className="tabular-nums">{n}</b></li>)}
          </ul></Section>}
          {data.missed.length > 0 && <Section title="Missed 3 or more interviews"><ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">{data.missed.map((x) => <li key={x.phone} className="px-4 py-2 flex justify-between gap-3 text-xs"><span className="min-w-0"><b className="block text-slate-800 truncate">{x.name}</b><span className="block text-[11px] text-slate-500">{[x.phone, x.branch].filter(Boolean).join(' · ')}</span></span><b className="text-orange-700 whitespace-nowrap">{x.count} missed</b></li>)}</ul></Section>}
        </div>
      </div>
    </div>
  );
}

const KIND_LABEL = { openings: 'Job openings', schedules: 'Interview schedule', placed: 'Placed students', certs: 'Certification cleared' };
function ImportTab({ notify, years, onMatch }) {
  const now = Number(today().slice(0, 4));
  const [year, setYear] = useState(now);
  const [files, setFiles] = useState([]); // [{ name, data | error }]
  const [reading, setReading] = useState(false);
  const [run, setRun] = useState(null); // { done, total }
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const raw = useRef([]);
  const parse = (list, y) => list.map(({ name, sheets, error }) => { if (error) return { name, error }; const data = parsePlacementWorkbook(sheets, y); return Object.keys(KIND_LABEL).some((k) => data[k].length) ? { name, data } : { name, error: 'No scheduled list or placed data tabs were found in this file.' }; });
  const choose = async (e) => {
    const list = [...(e.target.files || [])];
    e.target.value = '';
    if (!list.length) return;
    setReading(true); setResult(null); setErr('');
    const out = [];
    for (const f of list) { try { out.push({ name: f.name, sheets: await readSheetFile(f) }); } catch (x) { out.push({ name: f.name, error: x.message || 'This file could not be read.' }); } }
    raw.current = out;
    try { setFiles(parse(out, year)); } catch (x) { setErr(x.message); }
    setReading(false);
  };
  const totals = useMemo(() => Object.keys(KIND_LABEL).map((k) => [k, files.flatMap((f) => f.data?.[k] || [])]).filter(([, r]) => r.length), [files]);
  const start = async () => {
    const total = totals.reduce((a, [, r]) => a + r.length, 0);
    const sum = { added: 0, updated: 0, kept: 0, skipped: 0 };
    let done = 0;
    setErr(''); setRun({ done, total });
    try {
      for (const [kind, rows] of totals) for (let i = 0; i < rows.length; i += 400) {
        const part = rows.slice(i, i + 400);
        const r = await importTrackerRows(kind, part);
        for (const k of Object.keys(sum)) sum[k] += r[k] || 0;
        done += part.length; setRun({ done, total });
      }
      // Rows are in; link them to student records. If this step fails it can be run from Match Students.
      sum.match = await runTrackerMatch().catch(() => null);
      setResult(sum); setFiles([]); raw.current = [];
      notify('Import finished');
    } catch (e) { setErr(`${errText(e)} ${done} of ${total} rows were saved. You can press Import again; saved rows are not added twice.`); } finally { setRun(null); notifyDataUpdate('cccp-tracker'); }
  };
  const rep = files.reduce((a, f) => a + (f.data?.repeated || 0), 0), twice = files.reduce((a, f) => a + (f.data?.twicePlaced || 0), 0);
  return (
    <div className="space-y-4 max-w-4xl">
      <div className={`${card} p-5 space-y-4`}>
        <div><h3 className="text-sm font-bold text-slate-900">Bring in the Google Sheets</h3><p className="text-xs text-slate-600 mt-1">In Google Sheets choose File → Download → Microsoft Excel (.xlsx) for the Scheduled List and the Placed Data sheet. Then choose both files here.</p></div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Sheet year"><Pick label="Sheet year" className="!w-28" value={String(year)} onChange={(v) => { const y = Number(v); setYear(y); if (raw.current.length) setFiles(parse(raw.current, y)); }} options={[...new Set([now + 1, now, now - 1, now - 2, ...years])].sort((a, b) => b - a).map(String)} /></Field>
          <label className={`${btnMain} cursor-pointer focus-within:ring-2 focus-within:ring-teal-400 ${reading || run ? 'opacity-50 pointer-events-none' : ''}`}><Upload className="w-3.5 h-3.5" />{reading ? 'Reading…' : 'Choose .xlsx files'}<input type="file" accept=".xlsx" multiple className="sr-only" onChange={choose} disabled={reading || Boolean(run)} /></label>
        </div>
        <p className="text-[11px] text-slate-500">You can import again any time. Rows already here are updated, not repeated, and rows changed or deleted in this dashboard are left as they are. Aadhaar and PAN columns are not read.</p>
        {err && <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}
        {files.filter((f) => f.error).map((f) => <p key={f.name} role="alert" className="text-xs text-rose-700"><b>{f.name}</b>: {f.error}</p>)}
      </div>
      {totals.length > 0 && (
        <div className={`${card} p-5 space-y-4`}>
          <h3 className="text-sm font-bold text-slate-900">Check before importing</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{totals.map(([k, r]) => <div key={k} className="rounded-xl border border-slate-200 p-3"><div className="text-[11px] font-semibold text-slate-500">{KIND_LABEL[k]}</div><div className="text-xl font-black text-slate-900 tabular-nums">{r.length.toLocaleString('en-IN')}</div></div>)}</div>
          {(rep > 0 || twice > 0) && <ul className="text-xs text-slate-600 list-disc pl-4 space-y-1">{rep > 0 && <li>{rep} candidates were in both a month tab and a company drive tab. Each is counted once.</li>}{twice > 0 && <li>{twice} placed entries repeat the same student and company in another place. They are kept as in the sheet; delete the extra ones from Placed Students.</li>}</ul>}
          {files.map((f) => f.data && <details key={f.name} className="text-xs"><summary className="cursor-pointer font-bold text-slate-700">{f.name}</summary><ul className="mt-2 grid sm:grid-cols-2 gap-x-6 gap-y-1">{f.data.tabs.map((t) => <li key={t.name} className="flex justify-between border-b border-slate-100 py-1"><span>{t.name}</span><span className="text-slate-500">{t.kind ? `${t.rows} rows` : 'Not imported'}</span></li>)}</ul></details>)}
          <button type="button" className={btnMain} disabled={Boolean(run)} onClick={start}>{run ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Importing {run.done.toLocaleString('en-IN')} of {run.total.toLocaleString('en-IN')}</> : `Import ${totals.reduce((a, [, r]) => a + r.length, 0).toLocaleString('en-IN')} rows`}</button>
        </div>
      )}
      {result && <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-xs text-emerald-900" role="status"><p className="text-sm font-bold flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />Import finished</p><p className="mt-1">{result.added.toLocaleString('en-IN')} added, {result.updated.toLocaleString('en-IN')} updated, {result.kept.toLocaleString('en-IN')} left as changed or deleted in the dashboard{result.skipped ? `, ${result.skipped} skipped because details were missing` : ''}. {result.match ? `${result.match.placed.linked.toLocaleString('en-IN')} of ${result.match.placed.entries.toLocaleString('en-IN')} placed and ${result.match.certs.linked.toLocaleString('en-IN')} of ${result.match.certs.entries.toLocaleString('en-IN')} certified entries are matched to a student record.` : 'Open Match Students to link them to student records.'}</p><button type="button" className={`${btnPlain} mt-3`} onClick={onMatch}>Match and update student records</button></div>}
    </div>
  );
}

export default function PlacementTracker({ currentUser }) {
  const [tab, setTab] = useState('overview');
  const [year, setYear] = useState(Number(today().slice(0, 4)));
  const [month, setMonth] = useState('');
  const [branch, setBranch] = useState('');
  const [filters, setFilterMap] = useState({});
  const [options, setOptions] = useState({});
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => onDataUpdate((e) => { if (e === 'cccp-tracker') setVersion((v) => v + 1); }), []);
  useEffect(() => { getTrackerOptions().then(setOptions).catch(() => {}); }, [version]);
  useEffect(() => {
    if (tab !== 'overview') return undefined;
    let live = true;
    setErr('');
    getTrackerOverview({ year, month, branch }).then((r) => { if (live) setData(r); }).catch((e) => { if (live) setErr(errText(e)); });
    return () => { live = false; };
  }, [tab, year, month, branch, version]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t); }, [toast]);
  const go = (t, f = {}, { all } = {}) => { setFilterMap((m) => ({ ...m, [t]: f })); if (all) setMonth(''); setTab(t); };
  const scope = useMemo(() => ({ year, month, ...(tab === 'openings' ? {} : { branch }) }), [year, month, branch, tab]);
  const listFilters = filters[tab];
  const stable = useMemo(() => listFilters || {}, [listFilters]);
  const years = options.years || [year];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-xl font-black text-slate-900">Placement Tracker</h1><p className="text-xs text-slate-500 mt-0.5">Job openings, interviews, placed students and certifications in one place.</p></div>
        {!['import', 'match'].includes(tab) && <div className="flex flex-wrap gap-2">
          <Pick label="Year" className="!w-24" value={String(year)} onChange={(v) => setYear(Number(v))} options={[...new Set([year, ...years])].sort((a, b) => b - a).map(String)} />
          <Pick label="Month" className="!w-32" value={String(month)} onChange={(v) => setMonth(v ? Number(v) : '')} all="All months" options={MONTHS.map((m, i) => [String(i + 1), m])} />
          {tab !== 'openings' && !currentUser?.franchise && <Pick label="Branch" className="!w-40" value={branch} onChange={setBranch} all="All branches" options={options.branches?.length ? options.branches : BRANCHES} />}
        </div>}
      </div>
      <div role="tablist" aria-label="Placement tracker" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.filter(([k]) => !currentUser?.franchise || !['import', 'match'].includes(k)).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)} className={`px-3.5 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 -mb-px ${tab === k ? 'border-[#102a45] text-[#102a45]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>)}
      </div>
      {tab === 'overview' && (err ? <div className={`${card} p-6 text-xs font-semibold text-rose-700 flex items-center gap-2`}><AlertTriangle className="w-4 h-4" />{err}<button type="button" className="underline" onClick={() => setVersion((v) => v + 1)}>Try again</button></div>
        : data ? <Overview data={data} scope={scope} setMonth={setMonth} go={go} /> : <div className={`${card} p-10 text-center text-xs text-slate-500`}>Loading…</div>)}
      {['openings', 'schedules', 'placed', 'certs'].includes(tab) && <ListTab key={tab} kind={tab} scope={scope} filters={stable} setFilters={(f, t = tab) => { setFilterMap((m) => ({ ...m, [t]: f })); if (t !== tab) setTab(t); }} options={options} me={currentUser?.name || ''} notify={setToast} version={version} />}
      {tab === 'import' && <ImportTab notify={setToast} years={years} onMatch={() => setTab('match')} />}
      {tab === 'match' && <MatchStudents notify={setToast} />}
      {toast && <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[90] max-w-[92vw] bg-[#102a45] text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-lg">{toast}</div>}
    </div>
  );
}

// Home: this month's figures (they come with GET /cccp/home)
export function PlacementTrackerStrip({ data: d, onOpen }) {
  if (!d) return null;
  const items = [['Open jobs', d.open], ['Interviews this month', d.interviews], ['Still in process', d.pending], ['Follow-up due', d.due], ['Placed this month', d.placed], ['Certified this month', d.certified]];
  return (
    <section className={`${card} p-4`}>
      <div className="flex items-center justify-between gap-2 mb-3"><h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><CalendarClock className="w-4 h-4 text-teal-700" />Placement Tracker</h3><button type="button" onClick={onOpen} className={btnPlain}>Open tracker</button></div>
      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">{items.map(([l, v]) => <div key={l} className="rounded-xl bg-slate-50 px-3 py-2"><dt className="text-[11px] text-slate-500">{l}</dt><dd className="text-xl font-black text-slate-900 tabular-nums">{v.toLocaleString('en-IN')}</dd></div>)}</dl>
    </section>
  );
}
