import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  getBuilderTest, updateBuilderItem, orderBuilderItems, addBuilderQuestion, updateBuilderQuestion, deleteBuilderQuestions, bulkAddBuilderQuestions, getBuilderBankTopics, copyBankQuestions
} from '../../services/api';
import RichText, { htmlToText } from '../RichText';
import SolutionVoice from '../SolutionVoice';
import { Btn, IconBtn, LETTERS, Loading, Modal, Note, TIME_MODES, errOf, field, plural, resolveDurationMin, testTimeLabel, timeStateOf } from './ui';

const RELEASE = [['answers', 'Score and answers after every attempt'], ['passed', 'Score. Answers after passing or the last attempt'], ['score', 'Score only'], ['hidden', 'Nothing for now']];
const settingsOf = (d) => ({ ...timeStateOf(d.durationMin), passPct: String(d.passPct), maxAttempts: d.maxAttempts ? String(d.maxAttempts) : '', release: d.release, shuffle: d.shuffle, instructions: d.instructions });
const BLANK_SET = { timeMode: 'auto', durationMin: '', passPct: '', maxAttempts: '', release: 'answers', shuffle: false, instructions: '' };

// One topic's test: settings and questions (add, edit, order, delete, import, copy from the question bank)
export default function TestQuestions({ testId, title, head, startUpload = false, canEdit = true, onCount, onClose }) {
  const [t, setT] = useState(null);
  const [edit, setEdit] = useState(null); // question being edited, {} = new
  const [importing, setImporting] = useState(startUpload && canEdit);
  const [picked, setPicked] = useState(new Set());
  const [set, setSet] = useState(BLANK_SET);
  const [why, setWhy] = useState(''); // question whose rationale is open
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const counted = useRef(onCount);
  counted.current = onCount;
  const load = useCallback(async () => {
    const d = await getBuilderTest(testId);
    setT(d); setPicked(new Set()); setSet(settingsOf(d)); counted.current?.(d.questions.length);
  }, [testId]);
  useEffect(() => { load().catch((e) => setError(errOf(e))); }, [load]);
  const run = async (fn, done) => {
    setBusy(true); setError(''); setMessage('');
    try { const r = await fn(); await load(); setMessage(typeof done === 'function' ? done(r) : done || ''); } catch (e) { setError(errOf(e)); }
    setBusy(false);
  };
  const remove = (ids) => { if (window.confirm(`Delete ${plural(ids.length, 'question')}? Results of students who already took the test do not change.`)) run(() => deleteBuilderQuestions(testId, ids), (r) => `${plural(r.deleted, 'question')} deleted.`); };
  const settingsChanged = t && JSON.stringify(set) !== JSON.stringify(settingsOf(t));
  const saveSettings = () => {
    const durationMin = resolveDurationMin(set.timeMode, set.durationMin);
    if (durationMin === null) { setError('Enter a time between 1 and 300 minutes.'); return; }
    const { timeMode: _tm, ...rest } = set;
    run(() => updateBuilderItem('tests', testId, { ...rest, durationMin, passPct: Number(set.passPct), maxAttempts: Number(set.maxAttempts || 0) }), 'Test settings saved.');
  };
  const move = (i, by) => { const ids = t.questions.map((q) => q.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; run(() => orderBuilderItems('tests', testId, ids)); };
  const close = () => { if (!settingsChanged || window.confirm('Close without saving the test settings?')) onClose(); };

  if (edit) {
    return <QuestionForm testId={testId} question={edit} onClose={() => { setEdit(null); load().catch((e) => setError(errOf(e))); }}
      onSaved={() => { setEdit(null); run(async () => {}, 'Question saved.'); }} />;
  }
  if (importing) return <ImportQuestions testId={testId} topicName={title || ''} onClose={() => setImporting(false)} onDone={(text) => { setImporting(false); run(async () => {}, text); }} />;
  const noWhy = t ? t.questions.filter((q) => !q.rationale || q.whyWrong.some((w, i) => i !== q.answer && !w)).length : 0;
  return (
    <Modal title={title || t?.name || 'Test'} head={head} onClose={close} wide busy={busy} footer={<Btn tone="main" onClick={close} disabled={busy}>Done</Btn>}>
      <Note>{error}</Note><Note tone="ok">{message}</Note>
      {!t && !error && <Loading />}
      {t && (
        <>
          <div><h4 className="text-sm font-extrabold text-slate-900">{t.name}</h4><p className="text-xs text-slate-600 mt-0.5">{plural(t.questions.length, 'question')} · {plural(t.totalMarks, 'mark')} · {testTimeLabel(t)} · pass {t.passPct}%{t.published ? '' : ' · closed to students'}</p></div>
          {canEdit && <div className="flex flex-wrap items-end gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <label className="text-xs font-bold text-slate-700">Time duration<select value={set.timeMode} onChange={(e) => setSet({ ...set, timeMode: e.target.value })} className={`${field} mt-1`}>{TIME_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            {set.timeMode === 'custom' && <label className="text-xs font-bold text-slate-700">Minutes<input type="number" min="1" max="300" value={set.durationMin} placeholder="1–300" onChange={(e) => setSet({ ...set, durationMin: e.target.value })} className={`${field} mt-1 !w-28`} /></label>}
            <label className="text-xs font-bold text-slate-700">Pass mark (%)<input type="number" min="1" max="100" value={set.passPct} onChange={(e) => setSet({ ...set, passPct: e.target.value })} className={`${field} mt-1 !w-28`} /></label>
            <label className="text-xs font-bold text-slate-700">Attempts allowed<input type="number" min="1" max="50" value={set.maxAttempts} placeholder="No limit" onChange={(e) => setSet({ ...set, maxAttempts: e.target.value })} className={`${field} mt-1 !w-32`} /></label>
            <label className="text-xs font-bold text-slate-700">Students see after the test<select value={set.release} onChange={(e) => setSet({ ...set, release: e.target.value })} className={`${field} mt-1`}>{RELEASE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="w-full text-xs font-bold text-slate-700">Instructions for students (optional)<textarea rows={2} maxLength={2000} value={set.instructions} onChange={(e) => setSet({ ...set, instructions: e.target.value })} className={`${field} mt-1`} /></label>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 pb-2 cursor-pointer"><input type="checkbox" checked={set.shuffle} onChange={(e) => setSet({ ...set, shuffle: e.target.checked })} className="w-4 h-4 accent-teal-700" />Mix the question order for each student</label>
            <Btn disabled={busy || !settingsChanged} onClick={saveSettings}>Save settings</Btn>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 pb-2 cursor-pointer"><input type="checkbox" checked={t.published} disabled={busy} onChange={(e) => { const on = e.target.checked; run(() => updateBuilderItem('tests', testId, { published: on })); }} className="w-4 h-4 accent-teal-700" />Test open to students</label>
          </div>}
          {canEdit && <div className="flex flex-wrap items-center gap-2">
            <Btn tone="main" onClick={() => { setMessage(''); setEdit({}); }}><Plus className="w-4 h-4" />Add question</Btn>
            <Btn onClick={() => { setMessage(''); setImporting(true); }}><Upload className="w-4 h-4" />Bulk upload questions</Btn>
            {t.questions.length > 0 && <label className="flex items-center gap-2 text-xs font-bold ml-auto cursor-pointer"><input type="checkbox" checked={picked.size === t.questions.length} onChange={(e) => setPicked(new Set(e.target.checked ? t.questions.map((q) => q.id) : []))} className="w-4 h-4 accent-teal-700" />Select all</label>}
            {picked.size > 0 && <Btn tone="danger" disabled={busy} onClick={() => remove([...picked])}><Trash2 className="w-4 h-4" />Delete {picked.size}</Btn>}
          </div>}
          {canEdit && noWhy > 0 && <Note tone="warn">{`${plural(noWhy, 'question')} without a rationale, or without a reason for every wrong option. Edit them to complete.`}</Note>}
          {!t.questions.length && <p className="text-sm text-slate-600 text-center py-6">No questions yet. Add them one by one, or use Bulk upload.</p>}
          <ol className="space-y-2">
            {t.questions.map((q, i) => (
              <li key={q.id} className="border border-slate-200 rounded-xl p-3 flex gap-2.5">
                {canEdit && <input type="checkbox" aria-label={`Select question ${i + 1}`} checked={picked.has(q.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(q.id); else n.delete(q.id); return n; })} className="w-4 h-4 mt-0.5 accent-teal-700" />}
                <div className="flex-1 min-w-0 text-sm">
                  <div className="flex gap-1.5 font-semibold text-slate-900"><span>{i + 1}.</span><RichText html={q.q} className="min-w-0" /><span className="ml-auto pl-2 shrink-0 text-xs font-semibold text-slate-600">{plural(q.marks, 'mark')}</span></div>
                  <ul className="mt-1.5 grid sm:grid-cols-2 gap-x-4 gap-y-0.5 text-xs">{q.options.map((o, k) => <li key={k} className={`flex gap-1 ${k === q.answer ? 'font-bold text-emerald-700' : 'text-slate-700'}`}><span>{LETTERS[k]}.</span><RichText html={o} as="span" />{k === q.answer && <span> (correct)</span>}</li>)}</ul>
                  {(q.rationale || q.whyWrong.some(Boolean)) && <button type="button" aria-expanded={why === q.id} onClick={() => setWhy(why === q.id ? '' : q.id)} className="mt-2 text-xs font-bold text-teal-800 underline underline-offset-2 cursor-pointer">{why === q.id ? 'Hide rationale' : 'Rationale and voice'}</button>}
                  {why === q.id && q.rationale && <div className="mt-2 text-xs text-slate-700"><b>Explanation: </b><RichText html={q.rationale} as="span" /></div>}
                  {why === q.id && q.whyWrong.map((w, k) => w && <div key={k} className="mt-0.5 text-xs text-slate-600"><b>Why {LETTERS[k]} is wrong: </b><RichText html={w} as="span" /></div>)}
                  {why === q.id && <SolutionVoice question={{ source: 'topic', id: q.id }} solution={q.rationale} />}
                </div>
                {canEdit && <div className="shrink-0 grid grid-cols-2 self-start"><IconBtn label={`Move question ${i + 1} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-4 h-4" /></IconBtn><IconBtn label={`Move question ${i + 1} down`} disabled={busy || i === t.questions.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-4 h-4" /></IconBtn><IconBtn label={`Edit question ${i + 1}`} onClick={() => { setMessage(''); setEdit(q); }}><Pencil className="w-4 h-4" /></IconBtn><IconBtn label={`Delete question ${i + 1}`} disabled={busy} onClick={() => remove([q.id])}><Trash2 className="w-4 h-4" /></IconBtn></div>}
              </li>
            ))}
          </ol>
        </>
      )}
    </Modal>
  );
}

const BLANK = { q: '', options: ['', '', '', ''], answer: null, rationale: '', whyWrong: ['', '', '', ''], marks: 1 };
function QuestionForm({ testId, question, onClose, onSaved }) {
  const [orig] = useState({ ...BLANK, ...question });
  // Shown as plain text; a text that was not touched is saved back with its own formatting
  const [first] = useState({ ...orig, q: htmlToText(orig.q), options: orig.options.map(htmlToText), rationale: htmlToText(orig.rationale), whyWrong: [0, 1, 2, 3].map((i) => htmlToText(orig.whyWrong[i] || '')) });
  const [f, setF] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const keep = (now, was, source) => (now === was ? source : now);
  const save = async (again) => {
    setBusy(true); setError(''); setMessage('');
    const body = {
      answer: f.answer, marks: Number(f.marks) || 1, q: keep(f.q, first.q, orig.q), rationale: keep(f.rationale, first.rationale, orig.rationale),
      options: f.options.map((o, i) => keep(o, first.options[i], orig.options[i])), whyWrong: f.whyWrong.map((w, i) => keep(w, first.whyWrong[i], orig.whyWrong[i] || ''))
    };
    try {
      await (question.id ? updateBuilderQuestion(question.id, body) : addBuilderQuestion(testId, body));
      if (!again) { onSaved(); return; }
      setF({ ...BLANK }); setMessage('Question saved. Add the next one.');
    } catch (e) { setError(errOf(e)); }
    setBusy(false);
  };
  const setAt = (key, i, v) => setF({ ...f, [key]: f[key].map((x, k) => (k === i ? v : x)) });
  const close = () => { if (JSON.stringify(f) === JSON.stringify(question.id ? first : { ...first, ...BLANK }) || window.confirm('Close without saving this question?')) onClose(); };
  return (
    <Modal title={question.id ? 'Edit question' : 'Add question'} onClose={close} wide busy={busy}
      footer={<><Btn onClick={close} disabled={busy}>Cancel</Btn>{!question.id && <Btn disabled={busy} onClick={() => save(true)}>Save and add another</Btn>}<Btn tone="main" disabled={busy} onClick={() => save(false)}>{busy ? 'Saving…' : 'Save question'}</Btn></>}>
      <Note>{error}</Note><Note tone="ok">{message}</Note>
      <label className="block text-xs font-bold text-slate-700">Question<textarea autoFocus rows={3} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} className={`${field} mt-1`} /></label>
      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-slate-700 mb-1">Options. Mark the correct one, and say why each other option is wrong.</legend>
        {f.options.map((o, i) => (
          <div key={i} className={`border rounded-xl p-3 space-y-2 ${f.answer === i ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200'}`}>
            <div className="flex items-center gap-2.5">
              <label className="flex items-center gap-1.5 text-sm font-extrabold cursor-pointer"><input type="radio" name="answer" aria-label={`${LETTERS[i]} is correct`} checked={f.answer === i} onChange={() => setF({ ...f, answer: i })} className="w-4 h-4 accent-emerald-700" />{LETTERS[i]}</label>
              <input value={o} onChange={(e) => setAt('options', i, e.target.value)} aria-label={`Option ${LETTERS[i]}`} className={field} />
            </div>
            {f.answer === i ? <div className="text-xs font-bold text-emerald-800">Correct answer</div> : <input value={f.whyWrong[i]} onChange={(e) => setAt('whyWrong', i, e.target.value)} placeholder={`Why ${LETTERS[i]} is wrong`} aria-label={`Why ${LETTERS[i]} is wrong`} className={field} />}
          </div>
        ))}
      </fieldset>
      <label className="block text-xs font-bold text-slate-700">Marks<input type="number" min="1" max="20" value={f.marks} onChange={(e) => setF({ ...f, marks: e.target.value })} className={`${field} mt-1 !w-24`} /></label>
      <label className="block text-xs font-bold text-slate-700">Detailed rationale for the correct answer<textarea rows={4} value={f.rationale} onChange={(e) => setF({ ...f, rationale: e.target.value })} className={`${field} mt-1`} /></label>
    </Modal>
  );
}

const TEMPLATE = 'Question,Option A,Option B,Option C,Option D,Answer,Marks,Rationale,Why A Wrong,Why B Wrong,Why C Wrong,Why D Wrong\n"The phalanx is a:",Ligament,Tendon,Bone,Muscle,C,1,"A phalanx is a bone of the fingers and toes.","A ligament joins bone to bone.","A tendon joins muscle to bone.",,"A muscle contracts to move bones."\n';
const PASTE = 'Question 1\nQ: The phalanx is a:\nA. Ligament\nB. Tendon\nC. Bone\nD. Muscle\nCorrect Answer: C\nMarks: 1\nDetailed Rationale: …\nWhy Other Options Are Wrong:\nA: …\nB: …\nD: …';
const listOf = (skipped, max) => `${skipped.slice(0, max).map((s) => `${s.row ? `No. ${s.row}: ` : ''}${s.error}`).join('\n')}${skipped.length > max ? `\nand ${skipped.length - max} more` : ''}`;
function ImportQuestions({ testId, topicName, onClose, onDone }) {
  const [from, setFrom] = useState('file');
  const [text, setText] = useState('');
  const [found, setFound] = useState(null); // { questions, skipped }
  const [bank, setBank] = useState(null);
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState('50');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (from === 'bank' && !bank) getBuilderBankTopics().then((list) => { setBank(list); setTopic((x) => x || list.find((b) => b.topic.trim().toLowerCase() === topicName.trim().toLowerCase())?.topic || ''); }).catch((e) => setError(errOf(e))); }, [from, bank, topicName]);

  // The same readers as Question Bank → Bulk Upload
  const read = async (fn) => {
    setBusy(true); setError(''); setFound(null);
    try {
      const r = await fn(await import('../TestQuestionBank'));
      if (r.headerError) throw new Error(r.headerError);
      if (!r.questions.length && !r.skipped.length) throw new Error('No questions were recognised. Check the layout, or use the Excel template.');
      setFound({ questions: r.questions, skipped: [...r.skipped, ...(r.notes || []).map((n) => ({ error: n }))] });
    } catch (e) { setError(errOf(e)); }
    setBusy(false);
  };
  const readFile = (file) => file && read(async (m) => {
    if (/\.docx?$/i.test(file.name)) return m.readWordFileQuestions(file);
    if (/\.txt$/i.test(file.name)) return m.checkAnswers(m.parseAnyQuestionText(await file.text()));
    const { readSpreadsheet } = await import('../spreadsheetReader');
    return m.rowsToQuestions((await readSpreadsheet(file)).rows);
  });
  const add = async () => {
    setBusy(true); setError('');
    const skipped = [...(found?.skipped || [])];
    let added = 0;
    try {
      if (from === 'bank') added = (await copyBankQuestions(testId, { topic, count: Number(count) || 50 })).added;
      else {
        for (let i = 0; i < found.questions.length; i += 200) {
          const r = await bulkAddBuilderQuestions(testId, found.questions.slice(i, i + 200).map((q, k) => ({ row: q.row || i + k + 1, q: q.q, options: q.options, answer: q.answer, rationale: q.rationale, whyWrong: q.whyWrong, marks: q.marks })));
          added += r.added; skipped.push(...r.skipped);
        }
      }
      onDone(`${plural(added, 'question')} added.${skipped.length ? `\n${skipped.length} not added:\n${listOf(skipped, 15)}` : ''}`);
    } catch (e) { setError(`${added ? `${plural(added, 'question')} added before this problem. ` : ''}${errOf(e)}`); setBusy(false); }
  };
  const template = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`\uFEFF${TEMPLATE}`], { type: 'text/csv;charset=utf-8' }));
    a.download = 'topic-test-questions.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const ready = from === 'bank' ? Boolean(topic) : Boolean(found?.questions.length);
  return (
    <Modal title={topicName ? `Bulk upload questions: ${topicName}` : 'Bulk upload questions'} sub="Questions need exactly four options and a marked answer. Repeated questions are left out." onClose={onClose} wide busy={busy}
      footer={<><Btn onClick={onClose} disabled={busy}>Back</Btn><Btn tone="main" disabled={busy || !ready} onClick={add}>{busy ? 'Working…' : from === 'bank' ? 'Copy questions' : found ? `Add ${plural(found.questions.length, 'question')}` : 'Add questions'}</Btn></>}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Import from">{[['file', 'File'], ['paste', 'Paste text'], ['bank', 'Question Bank']].map(([k, l]) => <button key={k} type="button" aria-pressed={from === k} disabled={busy} onClick={() => { setFrom(k); setFound(null); setError(''); }} className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${from === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'}`}>{l}</button>)}</div>
      <Note>{error}</Note>
      {from === 'file' && (
        <div className="space-y-2">
          <label className="block text-xs font-bold text-slate-700">Word, Excel, CSV or text file<input type="file" accept=".docx,.doc,.xlsx,.csv,.tsv,.txt" disabled={busy} onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} className="block mt-1.5 text-sm" /></label>
          <button type="button" onClick={template} className="text-xs font-bold text-teal-800 underline underline-offset-2 cursor-pointer">Download the Excel template</button>
        </div>
      )}
      {from === 'paste' && (
        <div className="space-y-2">
          <textarea rows={11} value={text} onChange={(e) => { setText(e.target.value); setFound(null); }} aria-label="Questions" placeholder={PASTE} className={`${field} font-mono !text-xs`} />
          <Btn disabled={busy || !text.trim()} onClick={() => read(async (m) => m.checkAnswers(m.parseAnyQuestionText(text)))}>Read questions</Btn>
        </div>
      )}
      {from === 'bank' && (
        <div className="flex flex-wrap gap-3">
          <label className="text-xs font-bold text-slate-700 flex-1 min-w-[220px]">Topic in the Question Bank<select value={topic} onChange={(e) => setTopic(e.target.value)} className={`${field} mt-1`}><option value="">{bank ? (bank.length ? 'Choose a topic' : 'No topics in the bank') : 'Loading…'}</option>{(bank || []).map((b) => <option key={b.topic} value={b.topic}>{b.topic} ({b.count})</option>)}</select></label>
          <label className="text-xs font-bold text-slate-700">How many<input type="number" min="1" max="200" value={count} onChange={(e) => setCount(e.target.value)} className={`${field} mt-1 !w-28`} /></label>
          <p className="w-full text-xs text-slate-600">Copies the questions. The Question Bank stays as it is.</p>
        </div>
      )}
      {found && from !== 'bank' && (
        <div className="space-y-2">
          {found.questions.length > 0 && <Note tone="ok">{`${plural(found.questions.length, 'question')} read. Check the first ones, then add.`}</Note>}
          {found.skipped.length > 0 && <Note tone="warn">{`${found.skipped.length} cannot be added:\n${listOf(found.skipped, 10)}`}</Note>}
          {found.questions.slice(0, 3).map((q, i) => <div key={i} className="border border-slate-200 rounded-xl p-3 text-xs"><b>{htmlToText(q.q)}</b>{q.options.map((o, k) => <div key={k} className={k === q.answer ? 'font-bold text-emerald-700' : ''}>{'ABCDEF'[k]}. {htmlToText(o)}</div>)}</div>)}
        </div>
      )}
    </Modal>
  );
}
