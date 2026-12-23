import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { updateBillingDeal, updateCccpFollowUp, updateCollege, updateCompany, updatePlacement } from '../../services/api';

// Edit one row of the Campus, Corporate, Student Movement, Billing or Follow-up table.
// Only the boxes that were changed are saved.

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const dayOf = (v) => (v ? new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');
const VERTICALS = ['Campus', ['Cert', 'Certification'], 'Corporate', 'Placement'];
const COLLEGE_STAGES = ['College Identified', 'Contacted', 'Decision-Maker Connected', 'Appointment Fixed', 'Visit Completed', 'Workshop Completed', 'Student Data Collected', 'HR Handover Done', 'MOU Signed'];
const COMPANY_STAGES = ['Identified', 'Contacted', 'Decision-Maker Connected', 'Meeting Fixed', 'Meeting Done', 'Requirement Received', 'Training Active'];

// fields: [key, label, type, options]; need = must not be empty; prepare = extra values that go with a change
const FORMS = {
  college: {
    label: 'college', save: updateCollege, need: ['name'],
    read: (r) => ({ ...r, mouStatus: r.mouStatus || r.mou || 'Not Signed' }),
    fields: [['name', 'College name'], ['city', 'City / District'], ['type', 'Type', 'pick', ['Arts & Science', 'Engineering', 'Nursing', 'Pharmacy', 'Allied Health']], ['decisionMaker', 'Principal / HOD'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['studentStrength', 'Total student strength', 'number'], ['mouStatus', 'MOU status', 'pick', ['Not Signed', 'Draft', 'Signed']], ['stage', 'Stage', 'pick', COLLEGE_STAGES], ['notes', 'Notes', 'area']]
  },
  company: {
    label: 'company', save: updateCompany, need: ['name'],
    fields: [['name', 'Company name'], ['city', 'City / State'], ['type', 'Type', 'pick', ['Medical Coding', 'RCM', 'Billing', 'AR', 'Hospital', 'BPO', 'KPO']], ['contact', 'HR / Contact person'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['hiring', 'Hiring status', 'pick', ['Actively Hiring', 'Paused', 'Not Hiring']], ['trainingInterest', 'Training interest', 'pick', ['No', 'Yes']], ['stage', 'Stage', 'pick', COMPANY_STAGES], ['notes', 'Notes', 'area']]
  },
  placement: {
    label: 'placement entry', save: updatePlacement, need: [],
    read: (r) => ({ ...r, interviewDate: dayOf(r.interviewDate) }),
    fields: [['company', 'Company', 'company'], ['role', 'Role', 'pick', ['Medical Coder', 'AR Executive', 'Billing Specialist', 'Auditor', 'RCM Analyst']], ['interviewDate', 'Interview date', 'date'], ['status', 'Status', 'pick', ['Not Ready', 'Company Mapped', 'Interview Scheduled', 'Selected', 'Joined']]],
    check: (f) => (f.status === 'Interview Scheduled' && !f.interviewDate ? 'Enter the interview date' : f.status !== 'Not Ready' && !String(f.company || '').trim() ? 'Choose a company' : ''),
    prepare: (p) => ('interviewDate' in p ? { interviewDate: p.interviewDate || null, interview: p.interviewDate ? new Date(p.interviewDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—' } : {}),
    note: "Changing the status to Selected or Joined also updates the student's own record. Moving it back here does not."
  },
  billing: {
    label: 'billing entry', save: updateBillingDeal, need: ['deal'],
    fields: [['deal', 'Deal description'], ['type', 'Vertical', 'pick', VERTICALS], ['status', 'Status', 'pick', ['Payment Pending', 'Invoice Raised', 'Advance Received', 'Payment Completed', 'Not Billable']], ['invoiceDate', 'Invoice date', 'date'], ['paidDate', 'Paid date', 'date'], ['notes', 'Notes', 'area']],
    prepare: (p, f) => (p.status === 'Payment Completed' && !f.paidDate ? { paidDate: today() } : p.status === 'Invoice Raised' && !f.invoiceDate ? { invoiceDate: today() } : {})
  },
  followUp: {
    label: 'follow-up', save: updateCccpFollowUp, need: ['who', 'action'],
    read: (r) => ({ ...r, action: r.action || r.title || '', who: r.who || r.targetName || '', time: /^\d:\d{2}$/.test(r.time || '') ? `0${r.time}` : r.time }),
    fields: [['who', 'Who (student, college or company)'], ['action', 'Action required'], ['date', 'Due date', 'date'], ['time', 'Time', 'time'], ['vertical', 'Vertical', 'pick', VERTICALS], ['status', 'Status', 'pick', ['Upcoming', 'Done']], ['notes', 'Notes', 'area']],
    prepare: (p) => ({ ...('action' in p ? { title: p.action } : {}), ...('who' in p ? { targetName: p.who } : {}), ...('vertical' in p ? { type: p.vertical } : {}) })
  }
};
const cls = 'w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100';

export default function EditRowModal({ kind, row, companies = [], onClose, onSaved }) {
  const form = FORMS[kind];
  const [start] = useState(() => { const r = form.read ? form.read(row) : row; return Object.fromEntries(form.fields.map(([k]) => [k, r[k] ?? ''])); });
  const [f, setF] = useState(start);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const save = async (e) => {
    e.preventDefault();
    const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
    const missing = form.need.find((k) => !clean[k]);
    const problem = missing ? `${form.fields.find(([k]) => k === missing)[1]} is required` : form.check?.(clean);
    if (problem) { setErr(problem); return; }
    let patch = Object.fromEntries(Object.entries(clean).filter(([k, v]) => String(v) !== String(start[k])));
    if (!Object.keys(patch).length) { onClose(); return; }
    patch = { ...patch, ...(form.prepare?.(patch, clean) || {}) };
    if ('studentStrength' in patch) patch.studentStrength = patch.studentStrength === '' ? null : Number(patch.studentStrength);
    setBusy(true); setErr('');
    try {
      onSaved(kind, row, await form.save(row._id || row.id, patch));
    } catch (x) {
      setErr(x?.response?.data?.error || 'Could not save. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Edit ${form.label}`}>
      <form onSubmit={save} className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] shadow-2xl border border-slate-200 flex flex-col">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
          <div className="min-w-0"><h3 className="text-base font-bold text-slate-900">Edit {form.label}</h3>{kind === 'placement' && <p className="text-xs text-slate-500 mt-0.5">{row.name} · {row.studentId || row.tfId}</p>}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-6 py-4 overflow-y-auto">
          {err && <p role="alert" className="mb-3 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</p>}
          <div className="grid sm:grid-cols-2 gap-3">
            {form.fields.map(([k, label, type = 'text', opts]) => {
              const v = f[k];
              const set = (e) => setF((p) => ({ ...p, [k]: e.target.value }));
              const list = type === 'company' ? [...new Set(companies.map((c) => c.name).filter(Boolean))] : opts;
              const known = (list || []).some((o) => (Array.isArray(o) ? o[0] : o) === v);
              return (
                <label key={k} className={`block ${type === 'area' ? 'sm:col-span-2' : ''}`}>
                  <span className="block text-xs font-bold text-slate-600 mb-1">{label}{form.need.includes(k) && <span className="text-rose-600"> *</span>}</span>
                  {list ? (
                    <select value={v} onChange={set} className={cls}>
                      {!known && <option value={v}>{v || 'Not entered'}</option>}
                      {list.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>))}
                    </select>
                  ) : type === 'area' ? <textarea value={v} onChange={set} rows={3} className={`${cls} h-auto py-2`} />
                    : <input type={type} min={type === 'number' ? 0 : undefined} value={v} onChange={set} className={cls} />}
                </label>
              );
            })}
          </div>
          {form.note && <p className="mt-3 text-xs text-slate-500">{form.note}</p>}
        </div>
        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">Cancel</button>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#102a45] hover:bg-[#1d3d60] text-white disabled:opacity-50">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Save changes</button>
        </div>
      </form>
    </div>
  );
}
