import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronRight, Layers, X, XCircle } from 'lucide-react';
import { getStudentSharedQuestions } from '../services/api';
import RichText from './RichText';
import SolutionVoice from './SolutionVoice';

const LETTERS = 'ABCDEF';

export default function SharedQuestionBankSets() {
  const [sets, setSets] = useState([]);
  const [activeSet, setActiveSet] = useState(null);
  const [picked, setPicked] = useState({});

  useEffect(() => {
    getStudentSharedQuestions()
      .then((res) => setSets(Array.isArray(res?.sets) ? res.sets : []))
      .catch(() => {});
  }, []);

  if (!sets.length) return null;

  return (
    <div className="st-card rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">Shared Question Bank Practice</h3>
            <p className="text-[11px] text-slate-500">Selected questions shared to you by your trainer, organised by level</p>
          </div>
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold">
          {sets.length} set{sets.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {sets.map((s) => (
          <div key={s.id} className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#0f766e] border border-teal-200/80 text-[10px] font-bold">
                  {s.course}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-[10px] font-bold inline-flex items-center gap-1">
                  <Layers className="w-3 h-3" /> Level {s.level} · {s.levelName}
                </span>
              </div>
              <div className="text-xs font-extrabold text-slate-900">{s.title}</div>
              {s.notes && <div className="text-[11px] text-slate-600 mt-1">{s.notes}</div>}
              <div className="text-[10.5px] text-slate-400 mt-1.5">
                Shared by {s.sharedBy || 'Trainer'} · {s.questions.length} question{s.questions.length === 1 ? '' : 's'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => { setActiveSet(s); setPicked({}); }}
              className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <span>Practice {s.questions.length} Question{s.questions.length === 1 ? '' : 's'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {activeSet && (
        <div className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
              <div>
                <div className="text-sm font-extrabold text-slate-900">{activeSet.title}</div>
                <div className="text-[11px] text-slate-500">
                  {activeSet.course} · Level {activeSet.level} ({activeSet.levelName}) · {activeSet.questions.length} selected questions
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSet(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {activeSet.questions.map((q, idx) => {
                const chosen = picked[q._id];
                const answered = chosen !== undefined;
                return (
                  <div key={q._id} className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-extrabold text-slate-800">Question {idx + 1}</span>
                      <div className="flex items-center gap-1.5">
                        {q.topic && <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold">{q.topic}</span>}
                        {q.difficulty && <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 font-semibold">{q.difficulty}</span>}
                      </div>
                    </div>

                    {q.instruction && <RichText html={q.instruction} className="text-xs text-slate-500 italic" />}
                    {q.passage && <RichText html={q.passage} className="text-xs text-slate-700 p-2.5 rounded-lg bg-slate-50 border border-slate-200" />}
                    <RichText html={q.q} className="text-xs sm:text-sm font-semibold text-slate-900 leading-relaxed" />

                    <div className="space-y-1.5">
                      {(q.options || []).map((opt, oi) => {
                        const isPicked = chosen === oi;
                        const isCorrect = q.answer === oi;
                        let cls = 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800';
                        if (answered) {
                          if (isCorrect) cls = 'border-emerald-400 bg-emerald-50 text-emerald-950';
                          else if (isPicked) cls = 'border-rose-400 bg-rose-50 text-rose-950';
                        }
                        return (
                          <button
                            key={oi}
                            type="button"
                            onClick={() => setPicked((p) => ({ ...p, [q._id]: oi }))}
                            className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs flex items-start gap-2.5 transition cursor-pointer ${cls}`}
                          >
                            <span className="font-bold shrink-0">{LETTERS[oi]}.</span>
                            <RichText html={opt} className="flex-1" />
                            {answered && isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                            {answered && isPicked && !isCorrect && <XCircle className="w-4 h-4 text-rose-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                    {answered && q.rationale && (
                      <div className="rounded-xl bg-teal-50/70 border border-teal-200/80 p-3 text-xs text-teal-950">
                        <div className="font-bold mb-1">Rationale</div>
                        <RichText html={q.rationale} />
                        <SolutionVoice question={{ source: 'bank', id: q._id }} solution={q.rationale} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
