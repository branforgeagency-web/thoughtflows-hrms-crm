import React from 'react';
import { CalendarClock } from 'lucide-react';
import { DEADLINE_STATUS, fmtShortDate, daysLeftText } from '../../utils/courseDeadline';

// Course deadline of one student: trainer allocation date + course length.
// The fields (trainingDeadline, trainingDaysLeft, trainingStatus, courseDays,
// trainingExpectedPct) come from the server on the training student lists.
export function DeadlineBadge({ student }) {
  const st = DEADLINE_STATUS[student?.trainingStatus];
  if (!st || student.trainingStatus === 'no_deadline') return null;
  const late = student.trainingStatus === 'overdue';
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.cls}`}
      title={student.trainingDeadline ? `${student.courseDays}-day course · deadline ${fmtShortDate(student.trainingDeadline)}` : ''}>
      <CalendarClock className="w-2.5 h-2.5" />
      {st.label}{!['completed', 'on_break', 'not_started'].includes(student.trainingStatus) && student.trainingDaysLeft !== null && student.trainingDaysLeft !== undefined
        ? ` · ${late ? `${-student.trainingDaysLeft}d late` : `${student.trainingDaysLeft}d left`}` : ''}
    </span>
  );
}

// One line: "45-day course · started 1 Dec · deadline 14 Jan · 12 days left · expected 62% now"
export function DeadlineLine({ student, className = '' }) {
  if (!student?.courseDays) return null;
  if (!student.trainingDeadline) {
    return <div className={`text-[11px] text-slate-400 ${className}`}>{student.courseDays}-day course · deadline starts when a trainer is allocated</div>;
  }
  const late = student.trainingStatus === 'overdue';
  const done = student.trainingStatus === 'completed';
  return (
    <div className={`text-[11px] ${late ? 'text-rose-600' : 'text-slate-500'} ${className}`}>
      {student.courseDays}-day course · from {fmtShortDate(student.trainingStart)} · deadline <b className={late ? 'text-rose-700' : 'text-slate-700'}>{fmtShortDate(student.trainingDeadline)}</b>
      {!done && <> · {daysLeftText(student.trainingDaysLeft)}</>}
      {!done && typeof student.trainingExpectedPct === 'number' && <> · should be at {student.trainingExpectedPct}%</>}
    </div>
  );
}
