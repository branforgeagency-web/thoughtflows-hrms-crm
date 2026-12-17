import React, { useState } from 'react';
import { CheckCircle2, Lock, Circle, XCircle } from 'lucide-react';
import { getTrainerExams } from '../../../services/api';
import { Btn, Pill, Tabs } from '../ui';
import { Tile, Bar, DataTable, ErrorBox, useAcademicData, scopeParams, fmtDay, dash } from './shared';

// Mock Examination (full-length exam before the certification exam) and
// Practice Examination (Level 1 Class Practice · Level 2 Exam 1 · Level 3 Exam 2,
// plus daily / weekly / module practice tests). Online attempts + offline scores.

const LEVEL_ICON = {
  passed: [CheckCircle2, 'text-emerald-600', 'Passed'],
  not_passed: [XCircle, 'text-rose-600', 'Not passed'],
  allocated: [Circle, 'text-sky-600', 'Allocated'],
  locked: [Lock, 'text-slate-300', 'Locked']
};

function LevelChips({ levels }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {levels.map((l) => {
        const [Icon, tone, label] = LEVEL_ICON[l.status];
        return (
          <span key={l.level} title={`Level ${l.level}: ${label}${l.best !== null ? ` · best ${l.best}%` : ''}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[10.5px] font-bold text-slate-700">
            <Icon className={`w-3 h-3 ${tone}`} />L{l.level}{l.best !== null ? ` · ${l.best}%` : ''}
          </span>
        );
      })}
    </div>
  );
}

export default function ExamsPanel({ kind = 'practice', team = false, onOpen }) {
  const mock = kind === 'mock';
  const [tab, setTab] = useState('students');
  const { data, error, loading, reload } = useAcademicData(() => getTrainerExams({ kind, ...scopeParams(team) }), [kind, team], ['assessments', 'test_series', 'students']);
  const s = data?.stats || {};
  const passPct = s.passPct || 60;

  const studentCols = [
    { key: 'name', label: 'Student', render: (r) => <div><div className="font-bold text-sky-800">{r.name}</div><div className="text-[10.5px] text-slate-500">{r.batch || r.course}</div></div> },
    { key: 'progress', label: 'Syllabus', render: (r) => <div className="w-24"><div className="text-[11px] font-bold mb-1">{r.progress}%</div><Bar value={r.progress} /></div>, csv: (r) => `${r.progress}%` },
    ...(mock ? [] : [{ key: 'levels', label: 'Levels', render: (r) => <LevelChips levels={r.levels} />, csv: (r) => r.levels.map((l) => `L${l.level}: ${LEVEL_ICON[l.status][2]}${l.best !== null ? ` ${l.best}%` : ''}`).join(' | ') }]),
    { key: 'taken', label: mock ? 'Mocks taken' : 'Tests taken' },
    { key: 'latestPct', label: 'Latest', render: (r) => dash(r.latestPct, '%') },
    { key: 'bestPct', label: 'Best', render: (r) => <span className={r.bestPct !== null && r.bestPct >= passPct ? 'font-bold text-emerald-600' : r.bestPct !== null ? 'font-bold text-rose-600' : ''}>{dash(r.bestPct, '%')}</span>, csv: (r) => dash(r.bestPct, '%') },
    { key: 'avgPct', label: 'Average', render: (r) => dash(r.avgPct, '%') },
    { key: 'lastDate', label: 'Last taken', render: (r) => (r.lastDate ? fmtDay(r.lastDate) : '—'), csv: (r) => r.lastDate },
    ...(mock ? [{
      key: 'result', label: 'Result',
      render: (r) => (r.result === 'passed' ? <Pill tone="green">{r.ready ? 'Passed · exam ready' : 'Passed'}</Pill> : r.result === 'not_passed' ? <Pill tone="red">Not passed</Pill> : r.progress >= 70 ? <Pill tone="amber">Due · not taken</Pill> : <Pill>Not taken</Pill>),
      csv: (r) => r.result
    }] : [])
  ];
  const testCols = [
    { key: 'name', label: 'Test', render: (r) => <div><div className="font-bold text-slate-900">{r.name}</div><div className="text-[10.5px] text-slate-500">{[r.levelName || r.type, r.batch].filter(Boolean).join(' · ')}</div></div> },
    { key: 'date', label: 'Date', render: (r) => (r.date ? fmtDay(r.date) : '—'), csv: (r) => r.date },
    { key: 'questions', label: 'Questions' },
    { key: 'passPct', label: 'Pass mark', render: (r) => `${r.passPct}%` },
    ...(mock ? [] : [{ key: 'allocated', label: 'Allocated', render: (r) => (r.level ? r.allocated : '—') }]),
    { key: 'attempted', label: 'Attempted' },
    { key: 'avgPct', label: 'Average', render: (r) => dash(r.avgPct, '%') },
    { key: 'passRate', label: 'Pass rate', render: (r) => <span className={r.passRate !== null && r.passRate < 50 ? 'font-bold text-rose-600' : 'font-bold text-emerald-700'}>{dash(r.passRate, '%')}</span>, csv: (r) => dash(r.passRate, '%') }
  ];

  return (
    <div className="space-y-4">
      <ErrorBox>{error}</ErrorBox>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Tile label={mock ? 'Mock exams' : 'Practice tests'} value={dash(s.tests)} hint={`${dash(s.attempts)} results`} />
        <Tile label="Students taken" value={`${dash(s.studentsTaken)}/${dash(s.students)}`} />
        <Tile label="Average score" value={dash(s.avgPct, '%')} />
        <Tile label="Pass rate" value={dash(s.passRate, '%')} tone="text-emerald-700" hint={`Pass mark ${passPct}% unless the test sets its own`} />
        {mock
          ? <Tile label="Due · not taken" value={dash(s.notTakenNearCompletion)} tone={s.notTakenNearCompletion ? 'text-amber-600' : 'text-slate-900'} hint="70%+ syllabus, no mock yet" />
          : <Tile label="Level 1 · 2 · 3 passed" value={(s.levelPassed || []).join(' · ') || '—'} hint={`Allocated ${(s.levelAllocated || []).join(' · ')}`} active />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'students', label: 'Students', count: data?.students?.length }, { id: 'tests', label: mock ? 'Mock exams' : 'Tests', count: data?.tests?.length }]} />
        <div className="flex gap-2">
          {onOpen && <Btn tone="light" onClick={() => onOpen(mock ? 'assessments' : 'test_series')}>{mock ? 'Create a mock exam' : 'Allocate levels in Test Series'}</Btn>}
          <Btn tone="light" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Btn>
        </div>
      </div>
      {tab === 'students'
        ? <DataTable columns={studentCols} rows={data?.students || []} searchKeys={['name', 'studentId', 'batch', 'course']} placeholder="Search students…" filename={mock ? 'mock-examination' : 'practice-examination'} empty={loading ? 'Loading…' : 'No results yet.'} />
        : <DataTable columns={testCols} rows={data?.tests || []} searchKeys={['name', 'type', 'batch', 'levelName']} placeholder="Search tests…" filename={mock ? 'mock-exams' : 'practice-tests'} empty={loading ? 'Loading…' : 'No tests yet.'} />}
      <p className="text-[11px] text-slate-500">
        {mock
          ? 'Mock exam = a full-length test taken before the certification exam (type "Full Mock Exam", or a name with Mock / Full-length / Grand test, or 50+ questions). Students at 60%+ syllabus or with a mock result are listed.'
          : 'Practice = Level 1 Class Practice, Level 2 Exam 1, Level 3 Exam 2 (a level opens only after the previous one is passed) plus daily, weekly and module tests.'}
      </p>
    </div>
  );
}
