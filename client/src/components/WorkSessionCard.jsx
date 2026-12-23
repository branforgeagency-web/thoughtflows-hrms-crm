import React from 'react';
import { Clock, LogOut, MapPin, Play } from 'lucide-react';
import { formatWorkTimeDisplay } from '../hooks/useWorkSession';

/**
 * Compact header pill showing current work session status and a quick Start button.
 */
export function WorkSessionStatusPill({ sessionStatus, workingDurationText, onStartClick }) {
  return (
    <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/90 border border-slate-200/80 text-xs shadow-2xs">
      <span
        className={`w-2 h-2 rounded-full ${
          sessionStatus === 'Completed'
            ? 'bg-emerald-500'
            : sessionStatus === 'In Progress'
              ? 'bg-teal-500 animate-pulse'
              : 'bg-amber-400'
        }`}
      />
      <span className="font-extrabold text-slate-800">
        {sessionStatus === 'Completed'
          ? 'Work Completed'
          : sessionStatus === 'In Progress'
            ? `Active • ${workingDurationText}`
            : 'Work: Not Started'}
      </span>
      {sessionStatus === 'Not Started' && onStartClick && (
        <button
          type="button"
          onClick={onStartClick}
          className="ml-1 px-2 py-0.5 rounded-md bg-[#0e6977] hover:bg-[#094c56] text-white text-[10px] font-bold transition-all cursor-pointer"
        >
          Start
        </button>
      )}
    </div>
  );
}

/**
 * Today's Official Work Session & Attendance card (Login/Start Time, Logout/End Time,
 * Total Working Duration, and Start / Close / Resume Work controls).
 */
export default function WorkSessionCard({
  sessionStatus,
  attendanceRecord,
  workStartTime,
  workEndTime,
  workingDurationText,
  workModalLoading = false,
  onStartWorkClick,
  onCloseWorkClick,
  onResumeWorkClick
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200/80 flex items-center justify-center text-teal-700 shadow-2xs">
            <Clock className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
              Today&apos;s Work Session &amp; Attendance
            </h3>
            <p className="text-[11px] text-slate-400">
              Confirmed working hours &bull; Official Shift Check-in &amp; Check-out
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-3 py-1 rounded-full text-xs font-extrabold uppercase border flex items-center gap-1.5 ${
              sessionStatus === 'Completed'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : sessionStatus === 'In Progress'
                  ? 'bg-teal-50 text-teal-800 border-teal-300 ring-2 ring-teal-200/60'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                sessionStatus === 'Completed'
                  ? 'bg-emerald-500'
                  : sessionStatus === 'In Progress'
                    ? 'bg-teal-500 animate-ping'
                    : 'bg-amber-400'
              }`}
            />
            {sessionStatus}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3.5">
        <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-3 text-center flex flex-col justify-between">
          <div>
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Login / Start Time</div>
            <div className="text-base sm:text-lg font-black text-slate-900 mt-1 font-mono">
              {attendanceRecord?.checkIn || formatWorkTimeDisplay(workStartTime) || 'Not Started'}
            </div>
          </div>
          {attendanceRecord?.loginAddress || attendanceRecord?.loginLocation?.address ? (
            <div
              className="mt-1.5 flex items-center justify-center gap-1 text-[10.5px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/70 rounded-lg py-0.5 px-2 max-w-full truncate"
              title={attendanceRecord.loginAddress || attendanceRecord.loginLocation?.address}
            >
              <MapPin className="w-3 h-3 text-emerald-600 flex-shrink-0" />
              <span className="truncate">{attendanceRecord.loginAddress || attendanceRecord.loginLocation?.address}</span>
              {attendanceRecord?.loginLocation?.mapsUrl && (
                <a
                  href={attendanceRecord.loginLocation.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[9.5px] font-bold text-emerald-700 underline flex-shrink-0 ml-0.5"
                  title="View location on Google Maps"
                >
                  ↗
                </a>
              )}
            </div>
          ) : (
            <div className="text-[10px] text-slate-400 mt-0.5">Recorded on Start Work</div>
          )}
        </div>

        <div className="bg-slate-50/80 border border-slate-200/70 rounded-xl p-3 text-center flex flex-col justify-between">
          <div>
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Logout / End Time</div>
            <div
              className={`text-base sm:text-lg font-black mt-1 font-mono ${
                attendanceRecord?.checkOut || workEndTime
                  ? 'text-slate-900'
                  : sessionStatus === 'In Progress'
                    ? 'text-teal-600'
                    : 'text-slate-400'
              }`}
            >
              {attendanceRecord?.checkOut || formatWorkTimeDisplay(workEndTime) || (sessionStatus === 'In Progress' ? 'In Progress' : '--:--')}
            </div>
          </div>
          {attendanceRecord?.logoutAddress || attendanceRecord?.logoutLocation?.address ? (
            <div
              className="mt-1.5 flex items-center justify-center gap-1 text-[10.5px] font-semibold text-rose-800 bg-rose-50 border border-rose-200/70 rounded-lg py-0.5 px-2 max-w-full truncate"
              title={attendanceRecord.logoutAddress || attendanceRecord.logoutLocation?.address}
            >
              <MapPin className="w-3 h-3 text-rose-600 flex-shrink-0" />
              <span className="truncate">{attendanceRecord.logoutAddress || attendanceRecord.logoutLocation?.address}</span>
              {attendanceRecord?.logoutLocation?.mapsUrl && (
                <a
                  href={attendanceRecord.logoutLocation.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[9.5px] font-bold text-rose-700 underline flex-shrink-0 ml-0.5"
                  title="View location on Google Maps"
                >
                  ↗
                </a>
              )}
            </div>
          ) : sessionStatus === 'In Progress' ? (
            <div className="text-[10px] text-teal-600 font-medium mt-0.5">Active session in progress</div>
          ) : (
            <div className="text-[10px] text-slate-400 mt-0.5">Recorded on Close Work</div>
          )}
        </div>

        <div className="bg-teal-50/50 border border-teal-200/70 rounded-xl p-3 text-center">
          <div className="text-[10px] font-extrabold text-[#0e6977] uppercase">Total Working Duration</div>
          <div className="text-base sm:text-lg font-black text-[#0e6977] mt-1 font-mono">
            {workingDurationText || '0 hrs 0 mins'}
          </div>
          <div className="text-[10px] text-teal-600 font-medium mt-0.5">
            {sessionStatus === 'In Progress' ? 'Active live timer' : 'Official duration'}
          </div>
          {attendanceRecord?.partTime && (
            <div className={`text-[11px] font-bold mt-1 ${attendanceRecord.plannedMinutes ? 'text-slate-700' : 'text-amber-700'}`}>
              {attendanceRecord.plannedMinutes
                ? `Counted for salary: up to ${Math.round((attendanceRecord.plannedMinutes / 60) * 100) / 100} hrs a day`
                : 'Daily hours not set. Ask the Head of Training.'}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-center items-center gap-1.5 p-1">
          {sessionStatus === 'Not Started' && (
            <button
              type="button"
              onClick={onStartWorkClick}
              className="w-full py-2.5 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white text-xs font-bold shadow-xs active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-white stroke-none" />
              <span>Start Work</span>
            </button>
          )}
          {sessionStatus === 'In Progress' && (
            <button
              type="button"
              onClick={onCloseWorkClick}
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Close Work</span>
            </button>
          )}
          {sessionStatus === 'Completed' && (
            <button
              type="button"
              onClick={() => onResumeWorkClick?.()}
              disabled={workModalLoading}
              title="Closed the day by mistake or back after a break? Re-open it — the time away counts as break"
              className="w-full py-2.5 rounded-xl bg-white hover:bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume Work</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
