import React, { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Camera, Trash2, User, Phone, MapPin, HeartPulse, GraduationCap, RefreshCw, Save, Presentation } from 'lucide-react';
import { getMyProfile, saveMyProfile, setStaffPhoto, getEmployeeProfile, saveEmployeeProfile } from '../../services/api';
import { ViewingDashboard } from '../../utils/viewingDashboard';
import { HR_BRANCH_FILTERS } from '../../constants/branches';
import { SHIFT_OPTIONS } from '../../utils/dateUtils';

const TEACH_LANGUAGES = ['English', 'Tamil', 'Telugu', 'Malayalam', 'Hindi', 'Kannada'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// "My Profile" — opened from every staff dashboard. Admin opens the same form for an
// employee (employeeId) from Employee Directory → Employee Profiles. The employee keeps their
// own personal details and photo up to date. The login name is not changed here
// (leads, admissions and targets are matched on it); "Full name" is the name as
// on their documents.

const errMsg = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const inputCls = 'w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-200';

// Square-crop and shrink a picked image to a small JPEG data URL
const resizeImage = (file, size = 360) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('Could not read the image'));
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => reject(new Error('This file is not an image'));
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const side = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

const Field = ({ label, children, hint, wide }) => (
  <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
    <span className="text-xs font-bold text-slate-600">{label}</span>
    <div className="mt-1">{children}</div>
    {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
  </label>
);
const Section = ({ icon: Icon, title, children }) => (
  <div className="space-y-3">
    <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 uppercase tracking-wider">
      <Icon className="w-4 h-4 text-teal-600" />{title}
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
  </div>
);

const TRAINER_KEYS = ['branchName', 'course', 'specialization', 'languages', 'shift', 'workingDays', 'demoAvailable'];
// Only what was changed on the form, so details the employee saved meanwhile are not overwritten
const changesOf = (now, before, keys) => Object.fromEntries(keys.filter((k) => JSON.stringify(now?.[k] ?? '') !== JSON.stringify(before?.[k] ?? '')).map((k) => [k, now[k]]));

export default function MyProfileModal({ onClose, onSaved, employeeId = '' }) {
  // Admin looking at someone's dashboard: saving would change Admin's own profile, so it is view only
  const viewOnly = useContext(ViewingDashboard) && !employeeId;
  const [data, setData] = useState(null);
  const [f, setF] = useState({});
  const [phone, setPhone] = useState('');
  const [tr, setTr] = useState(null); // trainer details (trainers only)
  const setT = (patch) => { setTr((x) => ({ ...(x || {}), ...patch })); setOk(''); };
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    (employeeId ? getEmployeeProfile(employeeId) : getMyProfile())
      .then((r) => {
        setData(r);
        setF(employeeId ? { ...r.profile } : { ...r.profile, fullName: r.profile.fullName || r.name, dateOfJoining: r.profile.dateOfJoining || r.payrollJoiningDate || '' });
        setPhone(r.phone || '');
        setTr(r.trainer || null);
        setPhoto(r.photo || '');
      })
      .catch((e) => setErr(errMsg(e)));
  }, [employeeId]);

  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setOk(''); };

  const savePhoto = (url) => (employeeId ? saveEmployeeProfile(employeeId, { photo: url }) : setStaffPhoto(url));
  const pickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true); setErr('');
    try {
      const url = await resizeImage(file);
      await savePhoto(url);
      setPhoto(url);
      onSaved?.({ photo: url });
    } catch (ex) { setErr(errMsg(ex)); } finally { setPhotoBusy(false); }
  };
  const removePhoto = async () => {
    setPhotoBusy(true); setErr('');
    try { await savePhoto(''); setPhoto(''); onSaved?.({ photo: '' }); } catch (ex) { setErr(errMsg(ex)); } finally { setPhotoBusy(false); }
  };

  const save = async () => {
    setBusy(true); setErr(''); setOk('');
    try {
      if (employeeId) {
        const profile = changesOf(f, data.profile, Object.keys(data.profile));
        const trainer = tr ? changesOf(tr, data.trainer, TRAINER_KEYS) : {};
        const body = {
          ...(Object.keys(profile).length ? { profile } : {}),
          ...(phone !== (data.phone || '') ? { phone } : {}),
          ...(Object.keys(trainer).length ? { trainer } : {})
        };
        if (!Object.keys(body).length) { setOk('Nothing to save: no details were changed'); return; }
        const r = await saveEmployeeProfile(employeeId, body);
        setData((d) => ({ ...d, ...r }));
        setF({ ...r.profile });
        setPhone(r.phone || '');
        if (r.trainer) setTr(r.trainer);
        setOk('Profile saved');
        onSaved?.(r);
        return;
      }
      const trainer = tr ? {
        branchName: tr.branchName, course: tr.course, specialization: tr.specialization, languages: tr.languages,
        shift: tr.shift, workingDays: tr.workingDays, demoAvailable: tr.demoAvailable
      } : undefined;
      const r = await saveMyProfile({ phone, profile: f, ...(trainer ? { trainer } : {}) });
      if (r.trainer) setTr(r.trainer);
      setData((d) => ({ ...d, ...r }));
      setOk('Profile saved');
      onSaved?.({ photo, profile: r.profile });
    } catch (ex) { setErr(errMsg(ex)); } finally { setBusy(false); }
  };

  // Rendered on <body> so it always covers the whole screen (a dashboard header with its
  // own layer, e.g. the trainer desk's, would otherwise squeeze it into the header)
  return createPortal(
    <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col text-left text-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
          <div className="text-base font-extrabold">{employeeId ? 'Edit employee profile' : 'My Profile'}</div>
          <button type="button" aria-label="Close" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        {!data && !err && <div className="p-10 text-center text-sm text-slate-500 flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" />Loading…</div>}
        {!data && err && <div className="m-5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{err}</div>}

        {data && (
          <>
            <div className="p-5 overflow-y-auto space-y-6">
              {/* Photo + login details */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="relative w-24 h-24 shrink-0">
                  {photo
                    ? <img src={photo} alt="" className="w-24 h-24 rounded-2xl object-cover border border-slate-200" />
                    : <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-teal-400 to-emerald-600 text-white text-3xl font-black flex items-center justify-center">{(data.name || '?')[0]}</div>}
                  {photoBusy && <div className="absolute inset-0 rounded-2xl bg-white/70 flex items-center justify-center"><RefreshCw className="w-5 h-5 animate-spin text-teal-600" /></div>}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-lg font-extrabold truncate">{data.name}</div>
                  <div className="text-xs text-slate-500">{[data.designation || data.role, data.branch, data.email].filter(Boolean).join(' · ')}</div>
                  {data.managerName && <div className="text-xs text-slate-500">Reports to {data.managerName}</div>}
                  {!viewOnly && <div className="flex flex-wrap gap-2 mt-2">
                    <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickPhoto} />
                    <button type="button" disabled={photoBusy} onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"><Camera className="w-3.5 h-3.5" />{photo ? 'Change photo' : 'Upload photo'}</button>
                    {photo && <button type="button" disabled={photoBusy} onClick={removePhoto} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"><Trash2 className="w-3.5 h-3.5" />Remove</button>}
                  </div>}
                </div>
              </div>

              <Section icon={User} title="Personal details">
                <Field label="Full name (as on documents)" hint={employeeId ? `The login name "${data.name}" is changed in User Accounts` : `Login name stays "${data.name}" — ask Admin to change it`}><input className={inputCls} value={f.fullName || ''} onChange={set('fullName')} /></Field>
                <Field label="Date of joining (DOJ)" hint={employeeId ? (!f.dateOfJoining && data.payrollJoiningDate ? `Payroll has ${data.payrollJoiningDate}` : 'Used to count months with ThoughtFlows for IJP promotion') : 'Used to count your months with ThoughtFlows for IJP promotion'}><input type="date" className={inputCls} value={f.dateOfJoining || ''} onChange={set('dateOfJoining')} /></Field>
                <Field label="Date of birth"><input type="date" className={inputCls} value={f.dob || ''} onChange={set('dob')} /></Field>
                <Field label="Native place"><input className={inputCls} value={f.nativePlace || ''} onChange={set('nativePlace')} placeholder="e.g. Madurai" /></Field>
                <Field label="Gender">
                  <select className={inputCls} value={f.gender || ''} onChange={set('gender')}>
                    <option value="">—</option><option>Female</option><option>Male</option><option>Other</option>
                  </select>
                </Field>
                <Field label="Blood group">
                  <select className={inputCls} value={f.bloodGroup || ''} onChange={set('bloodGroup')}>
                    <option value="">—</option>{['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((g) => <option key={g}>{g}</option>)}
                  </select>
                </Field>
                <Field label="Marital status">
                  <select className={inputCls} value={f.maritalStatus || ''} onChange={set('maritalStatus')}>
                    <option value="">—</option><option>Single</option><option>Married</option><option>Other</option>
                  </select>
                </Field>
                <Field label="Father's name"><input className={inputCls} value={f.fatherName || ''} onChange={set('fatherName')} /></Field>
              </Section>

              <Section icon={Phone} title="Contact">
                <Field label="Mobile number"><input className={inputCls} value={phone} onChange={(e) => { setPhone(e.target.value); setOk(''); }} /></Field>
                <Field label="Alternate number"><input className={inputCls} value={f.alternatePhone || ''} onChange={set('alternatePhone')} /></Field>
                <Field label="Personal email" wide><input type="email" className={inputCls} value={f.personalEmail || ''} onChange={set('personalEmail')} /></Field>
              </Section>

              {data.isTrainer && (
                tr ? (
                  <Section icon={Presentation} title="Trainer details">
                    <Field label="Trainer ID"><input className={`${inputCls} bg-slate-50`} value={tr.trainerId || ''} readOnly /></Field>
                    <Field label="Official login email ID"><input className={`${inputCls} bg-slate-50`} value={data.email || tr.email || ''} readOnly /></Field>
                    <Field label="Branch">
                      <select className={inputCls} value={tr.branchName || ''} onChange={(e) => setT({ branchName: e.target.value })}>
                        <option value="">Select branch</option>
                        {HR_BRANCH_FILTERS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                        {tr.branchName && !HR_BRANCH_FILTERS.some((b) => b.value === tr.branchName) && <option value={tr.branchName}>{tr.branchName}</option>}
                      </select>
                    </Field>
                    <Field label="Course"><input className={inputCls} value={tr.course || ''} onChange={(e) => setT({ course: e.target.value })} placeholder="e.g. CPC, CCS, CPB" /></Field>
                    <Field label="Specialization" wide><input className={inputCls} value={tr.specialization || ''} onChange={(e) => setT({ specialization: e.target.value })} placeholder="e.g. Surgery coding, E/M, Radiology" /></Field>
                    <Field label={employeeId ? 'Languages for teaching' : 'Languages you can teach in'} wide>
                      <div className="flex flex-wrap gap-1.5">
                        {[...new Set([...TEACH_LANGUAGES, ...(tr.languages || [])])].map((l) => {
                          const on = (tr.languages || []).includes(l);
                          return <button key={l} type="button" onClick={() => setT({ languages: on ? tr.languages.filter((x) => x !== l) : [...(tr.languages || []), l] })}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${on ? 'bg-[#0e6977] text-white border-[#0e6977]' : 'bg-white text-slate-600 border-slate-300'}`}>{l}</button>;
                        })}
                      </div>
                    </Field>
                    <Field label="Shift timing">
                      <select className={inputCls} value={tr.shift || ''} onChange={(e) => setT({ shift: e.target.value })}>
                        <option value="">Select shift</option>
                        {SHIFT_OPTIONS.map((o) => <option key={o.val} value={o.val}>{o.label}</option>)}
                      </select>
                    </Field>
                    <Field label="Available for demo classes">
                      <div className="flex gap-1.5">
                        {[[true, 'Yes'], [false, 'No']].map(([v, l]) => (
                          <button key={l} type="button" onClick={() => setT({ demoAvailable: v })}
                            className={`px-4 py-2 rounded-lg text-xs font-bold border ${tr.demoAvailable === v ? (v ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-rose-600 text-white border-rose-600') : 'bg-white text-slate-600 border-slate-300'}`}>{l}</button>
                        ))}
                      </div>
                    </Field>
                    <Field label="Working days" wide hint={`Week off: ${DAYS.filter((d) => !(tr.workingDays || []).includes(d)).join(', ') || 'none'}`}>
                      <div className="flex flex-wrap gap-1.5">
                        {DAYS.map((d) => {
                          const on = (tr.workingDays || []).includes(d);
                          return <button key={d} type="button" onClick={() => setT({ workingDays: on ? tr.workingDays.filter((x) => x !== d) : DAYS.filter((x) => x === d || (tr.workingDays || []).includes(x)) })}
                            className={`w-12 py-1 rounded-lg text-xs font-bold border ${on ? 'bg-[#0e6977] text-white border-[#0e6977]' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>{d}</button>;
                        })}
                      </div>
                    </Field>
                    <Field label="Current batches" wide hint="Batches are assigned by the Training Head / Manager.">
                      {(tr.batches || []).length ? (
                        <div className="rounded-lg border border-slate-200 overflow-hidden">
                          <table className="w-full text-xs">
                            <thead className="bg-slate-50 text-slate-500"><tr><th className="text-left px-2 py-1.5">Batch</th><th className="text-left px-2 py-1.5">Class timing</th><th className="text-left px-2 py-1.5">Days</th></tr></thead>
                            <tbody>
                              {tr.batches.map((b, i) => (
                                <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1.5 font-semibold">{b.batchName}{b.course ? <span className="text-slate-400"> · {b.course}</span> : ''}</td><td className="px-2 py-1.5">{b.timing || '—'}</td><td className="px-2 py-1.5">{b.days || '—'}</td></tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : <div className="text-xs text-slate-400 italic">No batches assigned yet</div>}
                    </Field>
                  </Section>
                ) : (
                  <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    {employeeId ? 'This employee has no trainer record yet. Once the Training Head adds it, the trainer details appear here.' : "Your trainer record isn't set up yet — ask the Training Head to add you, then your trainer details appear here."}
                  </div>
                )
              )}

              <Section icon={MapPin} title="Address">
                <Field label="Current address" wide><textarea rows={2} className={inputCls} value={f.currentAddress || ''} onChange={set('currentAddress')} /></Field>
                <Field label="Permanent address" wide><textarea rows={2} className={inputCls} value={f.permanentAddress || ''} onChange={set('permanentAddress')} /></Field>
              </Section>

              <Section icon={GraduationCap} title="Education & experience">
                <Field label="Highest qualification"><input className={inputCls} value={f.qualification || ''} onChange={set('qualification')} placeholder="e.g. B.Sc Nursing" /></Field>
                <Field label="Languages known"><input className={inputCls} value={f.languages || ''} onChange={set('languages')} placeholder="e.g. Tamil, English, Malayalam" /></Field>
                <Field label="Previous experience" wide><textarea rows={2} className={inputCls} value={f.previousExperience || ''} onChange={set('previousExperience')} placeholder="Company, role, years" /></Field>
              </Section>

              <Section icon={HeartPulse} title="Emergency contact">
                <Field label="Name"><input className={inputCls} value={f.emergencyContactName || ''} onChange={set('emergencyContactName')} /></Field>
                <Field label="Relation"><input className={inputCls} value={f.emergencyContactRelation || ''} onChange={set('emergencyContactRelation')} placeholder="e.g. Father" /></Field>
                <Field label="Phone"><input className={inputCls} value={f.emergencyContactPhone || ''} onChange={set('emergencyContactPhone')} /></Field>
              </Section>
            </div>

            <div className="px-5 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {err ? <span className="text-rose-600 font-semibold">{err}</span>
                  : viewOnly ? 'View only. To edit this person, open Admin → Employee Directory → Employee Profiles.'
                  : ok ? <span className="text-emerald-700 font-semibold">✓ {ok}</span>
                    : data.profileUpdatedAt ? `Last updated ${new Date(data.profileUpdatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Photo saves as soon as you pick it'}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Close</button>
                {!viewOnly && <button type="button" disabled={busy} onClick={save} className="px-4 py-2 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white text-sm font-bold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"><Save className="w-4 h-4" />{busy ? 'Saving…' : 'Save profile'}</button>}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  , document.body);
}
