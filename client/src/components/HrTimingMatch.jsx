import React from 'react';
import { Clock } from 'lucide-react';
import { batchesForStudent, hrTimingText, slotKey } from '../utils/hrBatchTiming';

// Allocate window: the timing HR selected, and running batches at that time to pick from
export default function HrTimingMatch({ students = [], batches = [], selectedId = '', onPick }) {
  if (!students.length) return null;
  const groups = new Map(); // same time → { text, students }
  students.forEach((s) => {
    const text = hrTimingText(s);
    const key = slotKey(text) || text;
    if (!groups.has(key)) groups.set(key, { text, students: [] });
    groups.get(key).students.push(s);
  });
  const list = [...groups.values()].sort((a, b) => b.students.length - a.students.length);
  const one = list.length === 1 ? list[0] : null;
  const matches = one?.text ? batchesForStudent(one.students[0], batches).slice(0, 4) : [];

  return (
    <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-slate-800 space-y-2">
      <div className="flex items-start gap-2">
        <Clock className="w-4 h-4 mt-0.5 text-sky-700 flex-shrink-0" />
        <div>
          <div className="font-bold text-sky-900">Batch timing selected by HR</div>
          {list.map((g) => (
            <div key={g.text || 'none'} className="text-sm font-extrabold text-slate-900">{g.text || <span className="font-semibold text-slate-600">Not selected by HR</span>}{students.length > 1 && <span className="ml-1.5 text-xs font-semibold text-slate-600">{g.students.length} student{g.students.length === 1 ? '' : 's'}</span>}</div>
          ))}
        </div>
      </div>
      {list.length > 1 && <p className="font-semibold text-amber-800">These students have different timings. Use the timing filter in the list to group one timing at a time.</p>}
      {one?.text && !matches.length && <p className="text-slate-700">No running batch at this time in your list. The time is filled in below for a new batch.</p>}
      {matches.length > 0 && (
        <div className="space-y-1.5">
          <div className="font-semibold text-slate-700">Running batches at this time</div>
          {matches.map(({ batch, id, sameCourse, sameBranch }) => (
            <button key={id} type="button" aria-pressed={selectedId === id} onClick={() => onPick(id)}
              className={`w-full text-left px-3 py-2 rounded-lg border cursor-pointer ${selectedId === id ? 'bg-white border-sky-600 ring-1 ring-sky-600' : 'bg-white border-slate-200 hover:border-sky-400'}`}>
              <span className="block font-bold">{batch.batchName}</span>
              <span className="block text-slate-600">{[batch.trainerName || batch.trainer, batch.branch, batch.mode, `${batch.enrolledCount || 0}/${batch.maxStudents || 15} students`].filter(Boolean).join(' · ')}</span>
              {(!sameCourse || !sameBranch) && <span className="block font-semibold text-amber-800">{[!sameCourse && `Different course (${batch.course})`, !sameBranch && 'Different branch'].filter(Boolean).join(' · ')}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
