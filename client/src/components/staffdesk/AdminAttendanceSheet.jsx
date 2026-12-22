import React, { useCallback, useState } from 'react';
import { RegisterTab, TodayTab, LogTab } from './AttendanceLeaveDesk';
import AttendanceEditModal from './AttendanceEditModal';
import { prettyDate } from './deskUtils';

// Admin & Management → Employee Directory → Attendance Sheet: every employee's
// attendance (same register the HR attendance and Payroll use).
// Admin can correct any day: present / absent, login, logout, break, late.
const VIEWS = [
  ['month', 'Monthly sheet', RegisterTab],
  ['today', 'Day view', TodayTab],
  ['log', 'Login / Logout', LogTab]
];

export default function AdminAttendanceSheet() {
  const [view, setView] = useState('month');
  const [target, setTarget] = useState(null); // { email, name, date } being edited
  const [refreshKey, setRefreshKey] = useState(0);
  const [saved, setSaved] = useState('');
  const close = useCallback(() => setTarget(null), []);
  const onEdit = (t) => { setSaved(''); setTarget(t); };
  const onSaved = (r) => {
    setTarget(null);
    setRefreshKey((k) => k + 1);
    setSaved(`Saved: ${r.employee.name}, ${prettyDate(r.day.date)} is now ${r.day.label || 'without a record'}${r.day.late ? ' (late)' : ''}. ${r.payrollNote}`);
  };
  const View = VIEWS.find(([k]) => k === view)[2];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Employee Attendance Sheet</h2>
          <p className="text-xs text-slate-500 font-medium mt-1">All departments and branches. Filled automatically from login, logout, roster and approved leave. To correct a day, click it in the monthly sheet or press Edit.</p>
        </div>
        <div className="flex gap-1 p-1 bg-white rounded-xl border border-slate-200">
          {VIEWS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${view === k ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>
          ))}
        </div>
      </div>
      {saved && <div role="status" className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">{saved}</div>}
      <View onEdit={onEdit} refreshKey={refreshKey} />
      {target && <AttendanceEditModal target={target} onClose={close} onSaved={onSaved} />}
    </div>
  );
}
