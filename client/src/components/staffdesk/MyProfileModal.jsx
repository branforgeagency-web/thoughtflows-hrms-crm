import React, { useEffect, useRef, useState } from 'react';
import { X, Camera, Trash2, User, Phone, MapPin, HeartPulse, GraduationCap, RefreshCw, Save } from 'lucide-react';
import { getMyProfile, saveMyProfile, setStaffPhoto } from '../../services/api';

// "My Profile" — opened from the navbar on every HR desk. The employee keeps their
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

export default function MyProfileModal({ onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [f, setF] = useState({});
  const [phone, setPhone] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    getMyProfile()
      .then((r) => {
        setData(r);
        setF({ ...r.profile, fullName: r.profile.fullName || r.name, dateOfJoining: r.profile.dateOfJoining || r.payrollJoiningDate || '' });
        setPhone(r.phone || '');
        setPhoto(r.photo || '');
      })
      .catch((e) => setErr(errMsg(e)));
  }, []);

  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setOk(''); };

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true); setErr('');
    try {
      const url = await resizeImage(file);
      await setStaffPhoto(url);
      setPhoto(url);
      onSaved?.({ photo: url });
    } catch (ex) { setErr(errMsg(ex)); } finally { setPhotoBusy(false); }
  };
  const removePhoto = async () => {
    setPhotoBusy(true); setErr('');
    try { await setStaffPhoto(''); setPhoto(''); onSaved?.({ photo: '' }); } catch (ex) { setErr(errMsg(ex)); } finally { setPhotoBusy(false); }
  };

  const save = async () => {
    setBusy(true); setErr(''); setOk('');
    try {
      const r = await saveMyProfile({ phone, profile: f });
      setData((d) => ({ ...d, ...r }));
      setOk('Profile saved');
      onSaved?.({ photo, profile: r.profile });
    } catch (ex) { setErr(errMsg(ex)); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col text-left text-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
          <div className="text-base font-extrabold">My Profile</div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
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
                  <div className="flex flex-wrap gap-2 mt-2">
                    <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickPhoto} />
                    <button type="button" disabled={photoBusy} onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"><Camera className="w-3.5 h-3.5" />{photo ? 'Change photo' : 'Upload photo'}</button>
                    {photo && <button type="button" disabled={photoBusy} onClick={removePhoto} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"><Trash2 className="w-3.5 h-3.5" />Remove</button>}
                  </div>
                </div>
              </div>

              <Section icon={User} title="Personal details">
                <Field label="Full name (as on documents)" hint={`Login name stays "${data.name}" — ask Admin to change it`}><input className={inputCls} value={f.fullName || ''} onChange={set('fullName')} /></Field>
                <Field label="Date of joining (DOJ)" hint={data.payrollJoiningDate ? `On payroll record: ${data.payrollJoiningDate}` : ''}><input type="date" className={inputCls} value={f.dateOfJoining || ''} onChange={set('dateOfJoining')} /></Field>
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
                  : ok ? <span className="text-emerald-700 font-semibold">✓ {ok}</span>
                    : data.profileUpdatedAt ? `Last updated ${new Date(data.profileUpdatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Photo saves as soon as you pick it'}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Close</button>
                <button type="button" disabled={busy} onClick={save} className="px-4 py-2 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white text-sm font-bold disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"><Save className="w-4 h-4" />{busy ? 'Saving…' : 'Save profile'}</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
