import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { getExperts, createExpert, updateExpert } from '../../services/api';
import { Card, Btn, Pill, Empty, Reload, Modal, useFlash, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';

// Freelancer & expert network — outside experts / freelance trainers, their
// subjects and the sessions they were allocated (hours, amount, paid or not).
const TYPE = { freelancer: 'Freelance trainer', industry_expert: 'Industry expert', guest_faculty: 'Guest faculty' };
const G_TONE = { planned: 'blue', done: 'amber', paid: 'green', cancelled: 'gray' };
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const join = (a) => (a || []).join(', ');

export default function ExpertNetwork() {
  const [data, setData] = useState({ experts: [], canManage: false });
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [open, setOpen] = useState(null);
  const [eng, setEng] = useState(null);
  const [loading, setLoading] = useState(false);
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => { setLoading(true); try { const d = await getExperts(); setData(d); setOpen((o) => (o ? d.experts.find((x) => x._id === o._id) || null : o)); } catch (e) { flash(errOf(e), 'err'); } setLoading(false); }, [flash]);
  useEffect(() => { load(); }, [load]);
  const list = data.experts.filter((x) => !q || `${x.name} ${join(x.subjects)} ${x.city} ${join(x.languages)}`.toLowerCase().includes(q.toLowerCase()));
  const saveProfile = async () => {
    try { if (edit._id) await updateExpert(edit._id, { profile: edit }); else await createExpert(edit); setEdit(null); flash('Saved'); load(); } catch (e) { flash(errOf(e), 'err'); }
  };
  const call = async (body, ok) => { try { await updateExpert(open._id, body); if (ok) flash(ok); load(); } catch (e) { flash(errOf(e), 'err'); } };
  const set = (k) => (e) => setEdit((x) => ({ ...x, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      {flashNode}
      <Card title="Freelancer & expert network" sub="Subject experts you can call in for expert sessions, revision or extra batches"
        right={<div className="flex gap-2"><input className={`${inputCls} !w-52`} placeholder="Search name, subject, city, language" value={q} onChange={(e) => setQ(e.target.value)} /><Reload onClick={load} loading={loading} />{data.canManage && <Btn tone="teal" onClick={() => setEdit({ name: '', type: 'freelancer', subjects: '', languages: '', certifications: '' })}><Plus className="w-3.5 h-3.5" />Add expert</Btn>}</div>}>
        {list.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="bg-sky-50 text-slate-600 text-left"><th className="px-2 py-2">Expert</th><th className="px-2 py-2">Subjects</th><th className="px-2 py-2">Languages</th><th className="px-2 py-2">Availability</th>{data.canManage && <th className="px-2 py-2">Rate / h</th>}<th className="px-2 py-2">Hours</th>{data.canManage && <th className="px-2 py-2">Unpaid</th>}<th /></tr></thead>
              <tbody>{list.map((x) => (
                <tr key={x._id} className="border-t border-sky-50">
                  <td className="px-2 py-1.5"><b>{x.name}</b> <Pill tone="violet">{TYPE[x.type]}</Pill><div className="text-[10px] text-slate-400">{[x.organisation, x.city, join(x.certifications)].filter(Boolean).join(' · ')}{x.rating ? ` · ★ ${x.rating}` : ''}</div></td>
                  <td className="px-2 py-1.5">{join(x.subjects) || '—'}</td><td className="px-2 py-1.5">{join(x.languages) || '—'}</td><td className="px-2 py-1.5 max-w-[180px]">{x.availability || '—'}</td>
                  {data.canManage && <td className="px-2 py-1.5">{inr(x.ratePerHour)}</td>}
                  <td className="px-2 py-1.5">{x.totalHours}</td>
                  {data.canManage && <td className={`px-2 py-1.5 ${x.unpaid ? 'text-rose-600 font-bold' : ''}`}>{inr(x.unpaid)}</td>}
                  <td className="px-2 py-1.5 whitespace-nowrap"><Btn tone="light" onClick={() => setOpen(x)}>Open</Btn></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty>{loading ? 'Loading…' : 'No experts yet.'}</Empty>}
      </Card>

      {open && (
        <Modal title={`${open.name} · ${TYPE[open.type]}`} onClose={() => setOpen(null)} wide>
          {data.canManage && <div className="text-xs text-slate-600 mb-2">{[open.phone, open.email].filter(Boolean).join(' · ')}</div>}
          {open.notes && <p className="text-xs text-slate-600 mb-2">{open.notes}</p>}
          <div className="text-xs font-bold text-slate-800 mb-1">Sessions allocated</div>
          {(open.engagements || []).length ? (
            <table className="w-full text-xs mb-3"><thead><tr className="bg-sky-50 text-left text-slate-600"><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Topic</th><th className="px-2 py-1.5">Batch</th>{data.canManage && <><th className="px-2 py-1.5">Hours</th><th className="px-2 py-1.5">Amount</th></>}<th className="px-2 py-1.5">Status</th></tr></thead>
              <tbody>{[...open.engagements].reverse().map((g, i) => (
                <tr key={g._id || i} className="border-t border-sky-50">
                  <td className="px-2 py-1.5">{fmtDate(g.date)}</td><td className="px-2 py-1.5">{g.topic}{g.feedback ? <div className="text-[10px] text-slate-400">{g.feedback}</div> : null}</td><td className="px-2 py-1.5">{g.batch}</td>
                  {data.canManage && <><td className="px-2 py-1.5">{g.hours}</td><td className="px-2 py-1.5">{inr(g.amount)}</td></>}
                  <td className="px-2 py-1.5">{data.canManage ? (
                    <select className={`${inputCls} !py-1 !w-28`} value={g.status} onChange={(e) => call({ engagementId: g._id, engagementStatus: e.target.value }, 'Updated')}>{['planned', 'done', 'paid', 'cancelled'].map((s) => <option key={s}>{s}</option>)}</select>
                  ) : <Pill tone={G_TONE[g.status]}>{g.status}</Pill>}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <Empty>No sessions yet.</Empty>}
          {data.canManage && (eng ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-xl bg-sky-50/60 border border-sky-100">
              <input type="date" className={inputCls} value={eng.date} onChange={(e) => setEng({ ...eng, date: e.target.value })} />
              <input className={inputCls} placeholder="Topic" value={eng.topic} onChange={(e) => setEng({ ...eng, topic: e.target.value })} />
              <input className={inputCls} placeholder="Batch" value={eng.batch} onChange={(e) => setEng({ ...eng, batch: e.target.value })} />
              <input type="number" className={inputCls} placeholder="Hours" value={eng.hours} onChange={(e) => setEng({ ...eng, hours: e.target.value })} />
              <input type="number" className={inputCls} placeholder={`Amount (default ${inr((Number(eng.hours) || 0) * (open.ratePerHour || 0))})`} value={eng.amount} onChange={(e) => setEng({ ...eng, amount: e.target.value })} />
              <Btn tone="teal" onClick={() => { call({ addEngagement: eng }, 'Session added'); setEng(null); }}>Add session</Btn>
            </div>
          ) : (
            <div className="flex justify-between">
              <Btn tone="light" onClick={() => setEdit({ ...open, subjects: join(open.subjects), languages: join(open.languages), certifications: join(open.certifications) })}>Edit profile</Btn>
              <div className="flex gap-2">
                <Btn tone="danger" onClick={() => { if (window.confirm('Mark inactive?')) { call({ active: false }, 'Marked inactive'); setOpen(null); } }}>Deactivate</Btn>
                <Btn tone="teal" onClick={() => setEng({ date: todayYmd(), topic: '', batch: '', hours: 2, amount: '' })}><Plus className="w-3.5 h-3.5" />Allocate session</Btn>
              </div>
            </div>
          ))}
        </Modal>
      )}
      {edit && (
        <Modal title={edit._id ? 'Edit expert' : 'Add expert'} onClose={() => setEdit(null)} wide>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className={labelCls}>Name</label><input className={inputCls} value={edit.name} onChange={set('name')} /></div>
            <div><label className={labelCls}>Type</label><select className={inputCls} value={edit.type} onChange={set('type')}>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className={labelCls}>Phone</label><input className={inputCls} value={edit.phone || ''} onChange={set('phone')} /></div>
            <div><label className={labelCls}>Email</label><input className={inputCls} value={edit.email || ''} onChange={set('email')} /></div>
            <div><label className={labelCls}>Organisation</label><input className={inputCls} value={edit.organisation || ''} onChange={set('organisation')} /></div>
            <div><label className={labelCls}>City</label><input className={inputCls} value={edit.city || ''} onChange={set('city')} /></div>
            <div><label className={labelCls}>Subjects (comma separated)</label><input className={inputCls} value={edit.subjects} onChange={set('subjects')} placeholder="CPC, E/M, Surgery" /></div>
            <div><label className={labelCls}>Certifications</label><input className={inputCls} value={edit.certifications} onChange={set('certifications')} placeholder="CPC, CIC" /></div>
            <div><label className={labelCls}>Languages</label><input className={inputCls} value={edit.languages} onChange={set('languages')} placeholder="English, Tamil" /></div>
            <div className="grid grid-cols-2 gap-2"><div><label className={labelCls}>Rate per hour (₹)</label><input type="number" className={inputCls} value={edit.ratePerHour || ''} onChange={set('ratePerHour')} /></div><div><label className={labelCls}>Rating (1–5)</label><input type="number" min={1} max={5} className={inputCls} value={edit.rating ?? ''} onChange={set('rating')} /></div></div>
            <div className="sm:col-span-2"><label className={labelCls}>Availability</label><input className={inputCls} value={edit.availability || ''} onChange={set('availability')} placeholder="e.g. Weekends · evenings after 7 PM" /></div>
            <div className="sm:col-span-2"><label className={labelCls}>Notes</label><textarea rows={2} className={inputCls} value={edit.notes || ''} onChange={set('notes')} /></div>
          </div>
          <div className="flex justify-end mt-3"><Btn tone="teal" disabled={!String(edit.name || '').trim()} onClick={saveProfile}>Save</Btn></div>
        </Modal>
      )}
    </div>
  );
}
