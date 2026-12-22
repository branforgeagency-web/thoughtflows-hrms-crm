import React, { useState } from 'react';
import { RegisterTab, TodayTab, LogTab } from './AttendanceLeaveDesk';

// Admin & Management → Employee Directory → Attendance Sheet: every employee's
// attendance (same register the HR attendance and Payroll use). View and Excel only.
const VIEWS = [
  ['month', 'Monthly sheet', RegisterTab],
  ['today', 'Day view', TodayTab],
  ['log', 'Login / Logout', LogTab]
];

export default function AdminAttendanceSheet() {
  const [view, setView] = useState('month');
  const View = VIEWS.find(([k]) => k === view)[2];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Employee Attendance Sheet</h2>
          <p className="text-xs text-slate-500 font-medium mt-1">All departments and branches. Filled automatically from login, logout, roster and approved leave.</p>
        </div>
        <div className="flex gap-1 p-1 bg-white rounded-xl border border-slate-200">
          {VIEWS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${view === k ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>
          ))}
        </div>
      </div>
      <View />
    </div>
  );
}
