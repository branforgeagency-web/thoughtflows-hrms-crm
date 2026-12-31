import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getBuilderStudents, setBuilderStudents } from '../../services/api';
import { Btn, Modal, Note, dayText, errOf, field, plural } from './ui';
import StudentFilters, { NO_FILTER, STATUS_OPTIONS, StatusChip, cleanFilter } from './StudentFilters';
import StudentProgress from './StudentProgress';

// Who has a course (given by the fee paid), how far each one is, and suspend, revoke, give back or dates
export default function CourseStudents({ course, onClose }) {
  const [show, setShow] = useState('all');
  const [filter, setFilter] = useState(NO_FILTER);
  const [lists, setLists] = useState(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [dates, setDates] = useState({ startsOn: '', expiresOn: '' });
  const [open, setOpen] = useState(''); // student whose progress is open
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const latest = useRef(0);
  const haveLists = useRef(false);
  const load = useCallback(async () => {
    latest.current += 1;
    const n = latest.current;
    try {
      const d = await getBuilderStudents(course.id, { show, page, ...cleanFilter(filter), ...(haveLists.current ? {} : { lists: 1 }) });
      if (d.filters) { haveLists.current = true; setLists(d.filters); }
      if (n !== latest.current) return; // a newer search is on its way
      setData(d); setError('');
    } catch (e) { if (n === latest.current) setError(errOf(e)); }
  }, [course.id, show, filter, page]);
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [load]);
  const change = (fn) => { fn(); setPage(1); setPicked(new Set()); };
  const turn = (n) => { setPage(n); setPicked(new Set()); };

  const DONE = { suspend: 'Suspended for', activate: 'Active again for', revoke: 'Taken back from', dates: 'Dates saved for', restore: 'Given back to' };
  const save = async (body, ask) => {
    if (ask && !window.confirm(ask)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const r = await setBuilderStudents(course.id, body);
      setMessage(`${DONE[body.action]} ${plural(r.changed, 'student')}.${body.action === 'restore' && r.changed < body.studentIds.length ? ' The others get it when their fee reaches the first step.' : ''}`);
      setPicked(new Set());
      await load();
    } catch (e) { setError(errOf(e)); }
    setBusy(false);
  };
  if (open) return <StudentProgress courseId={course.id} studentId={open} onClose={() => setOpen('')} />;
  const rows = data?.students || [];
  const chosen = rows.filter((s) => picked.has(s.studentId));
  const has = (s) => s.status && !['revoked', 'waiting'].includes(s.status);
  const back = chosen.filter((s) => s.status === 'revoked');
  const have = chosen.filter(has);
  const on = (list) => list.map((s) => s.studentId);
  const suspend = have.filter((s) => s.status !== 'suspended'), activate = have.filter((s) => s.status === 'suspended');
  const allOn = rows.length > 0 && rows.every((s) => picked.has(s.studentId));
  return (
    <Modal title={`Students: ${course.name}`} sub={`${plural(data?.assignedCount || 0, 'student')} have it now. Students of this course get it by themselves from the fee they paid.`} onClose={onClose} wide busy={busy}
      footer={<>
        <span className="mr-auto text-xs font-bold text-slate-700">{chosen.length ? `${plural(chosen.length, 'student')} selected` : 'Tick students to suspend, revoke or set dates'}</span>
        {have.length > 0 && <>
          <Btn tone="danger" disabled={busy} onClick={() => save({ action: 'revoke', studentIds: on(have) }, `Take this course back from ${plural(have.length, 'student')}? They will no longer see it. Their results are kept.`)}>Revoke {have.length}</Btn>
          {suspend.length > 0 && <Btn disabled={busy} onClick={() => save({ action: 'suspend', studentIds: on(suspend) }, `Suspend this course for ${plural(suspend.length, 'student')}? They cannot open it until you activate it again.`)}>Suspend {suspend.length}</Btn>}
          {activate.length > 0 && <Btn disabled={busy} onClick={() => save({ action: 'activate', studentIds: on(activate) })}>Activate {activate.length}</Btn>}
          <Btn disabled={busy} onClick={() => save({ action: 'dates', studentIds: on(have), ...dates }, dates.startsOn || dates.expiresOn ? '' : `Remove the start and expiry dates of ${plural(have.length, 'student')}?`)}>Set dates for {have.length}</Btn>
        </>}
        {back.length > 0 && <Btn disabled={busy} onClick={() => save({ action: 'restore', studentIds: on(back) })}>Give back to {back.length}</Btn>}
        <Btn tone="main" disabled={busy} onClick={onClose}>Close</Btn>
      </>}>
      {!course.published && <Note tone="warn">This course is a draft. Students get it by their fees after it is published.</Note>}
      <p className="text-xs text-slate-600">Fully automatic: Class Practice opens at 50% of the fee, Assessment Level 1 at 75% and every folder at 100%. A course without exam folders opens at 100%. A student you revoke stays without it until you give it back.</p>
      <Note>{error}</Note><Note tone="ok">{message}</Note>
      <StudentFilters value={filter} lists={lists} onChange={(f) => change(() => setFilter(f))}>
        <select value={show} onChange={(e) => change(() => setShow(e.target.value))} aria-label="Who has it" className={`${field} !w-auto`}><option value="all">All students</option><option value="none">Do not have it</option><option value="assigned">Have it</option>{STATUS_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </StudentFilters>
      {have.length > 0 && <div className="flex flex-wrap items-end gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
        <label className="text-xs font-bold text-slate-700">Start date (optional)<input type="date" value={dates.startsOn} onChange={(e) => setDates({ ...dates, startsOn: e.target.value })} className={`${field} mt-1 !w-auto`} /></label>
        <label className="text-xs font-bold text-slate-700">Expiry date (optional)<input type="date" value={dates.expiresOn} min={dates.startsOn || undefined} onChange={(e) => setDates({ ...dates, expiresOn: e.target.value })} className={`${field} mt-1 !w-auto`} /></label>
        <p className="flex-1 min-w-[200px] text-xs text-slate-600">For the ticked students. Empty means: open now, never expires.</p>
      </div>}
      <div className="border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="pl-3 py-2 w-8"><input type="checkbox" aria-label="Select everyone on this page" checked={allOn} onChange={(e) => setPicked(new Set(e.target.checked ? rows.map((s) => s.studentId) : []))} className="w-4 h-4 accent-teal-700" /></th>{['Student', 'Batch and trainer', 'Course', 'Fee paid', 'Progress'].map((h) => <th key={h} className="text-left px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.studentId} className="border-t border-slate-100 align-top">
                <td className="pl-3 py-2"><input type="checkbox" aria-label={`Select ${s.name}`} checked={picked.has(s.studentId)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(s.studentId); else n.delete(s.studentId); return n; })} className="w-4 h-4 accent-teal-700" /></td>
                <td className="px-3 py-2"><b>{s.name}</b><span className="block text-xs text-slate-600 break-words">{[s.studentId, s.phone, s.email].filter(Boolean).join(' · ')}</span></td>
                <td className="px-3 py-2 text-xs text-slate-700">{[s.batch, s.trainer].filter(Boolean).join(' · ') || '—'}<span className="block text-slate-600">{[s.course, s.branch].filter(Boolean).join(' · ')}</span></td>
                <td className="px-3 py-2 text-xs"><StatusChip status={s.status} />{has(s) && <span className="block text-slate-600 mt-0.5">{[s.startsOn ? `from ${dayText(s.startsOn)}` : `since ${dayText(s.assignedAt)}`, s.expiresOn ? `until ${dayText(s.expiresOn)}` : ''].filter(Boolean).join(' ')}</span>}</td>
                <td className="px-3 py-2 text-xs"><b>{s.feePct}%</b>{has(s) && <span className="block text-slate-600 mt-0.5">{s.openFolders.length ? `Open: ${s.openFolders.join(', ')}` : 'All folders locked'}</span>}</td>
                <td className="px-3 py-2 text-xs">{s.progress ? <button type="button" onClick={() => setOpen(s.studentId)} aria-label={`Progress of ${s.name}`} className="font-bold text-teal-800 underline underline-offset-2 cursor-pointer text-left">{s.progress.topicsDone} of {plural(s.progress.topicsTotal, 'topic')}</button> : '—'}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-600">{data ? 'No students found.' : 'Loading…'}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pages data={data} page={page} turn={turn} />
    </Modal>
  );
}
export const Pages = ({ data, page, turn }) => (data?.pages > 1 ? <div className="flex items-center justify-center gap-3 text-xs font-semibold"><Btn disabled={page <= 1} onClick={() => turn(page - 1)}>Previous</Btn>Page {page} of {data.pages}<Btn disabled={page >= data.pages} onClick={() => turn(page + 1)}>Next</Btn></div> : null);
