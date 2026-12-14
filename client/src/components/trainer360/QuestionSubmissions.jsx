import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { getQuestionSubmissions, submitQuestion, decideQuestionSubmission } from '../../services/api';
import { Card, Btn, Pill, Empty, Tabs, Reload, Modal, useFlash, errOf, fmtWhen, inputCls, labelCls } from './ui';

// Question approval queue — trainers propose questions; the Head of Trainer /
// Trainer Manager reviews (can edit) and approves them into the Question Bank.
const TONE = { pending: 'amber', approved: 'green', rejected: 'red' };
const L = ['A', 'B', 'C', 'D', 'E', 'F'];
const blank = () => ({ q: '', options: ['', '', '', ''], answer: 0, rationale: '', subject: '', topic: '', difficulty: 'Medium' });
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '');

function QuestionForm({ value, onChange }) {
  const v = value;
  const set = (k, x) => onChange({ ...v, [k]: x });
  return (
    <div className="space-y-3">
      <div><label className={labelCls}>Question</label><textarea rows={3} className={inputCls} value={v.q} onChange={(e) => set('q', e.target.value)} /></div>
      {v.options.map((o, i) => (
        <div key={i} className="flex items-center gap-2">
          <input type="radio" name="ans" checked={v.answer === i} onChange={() => set('answer', i)} title="Correct answer" />
          <span className="text-xs font-black w-4">{L[i]}</span>
          <input className={inputCls} value={o} onChange={(e) => set('options', v.options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${L[i]}`} />
        </div>
      ))}
      <p className="text-[10.5px] text-slate-500">Select the radio button of the correct answer.</p>
      <div><label className={labelCls}>Rationale (why it is correct)</label><textarea rows={2} className={inputCls} value={v.rationale} onChange={(e) => set('rationale', e.target.value)} /></div>
      <div className="grid grid-cols-3 gap-2">
        <div><label className={labelCls}>Subject</label><input className={inputCls} value={v.subject} onChange={(e) => set('subject', e.target.value)} placeholder="ANATOMY AND PHYSIOLOGY" /></div>
        <div><label className={labelCls}>Topic</label><input className={inputCls} value={v.topic} onChange={(e) => set('topic', e.target.value)} placeholder="DIGESTIVE SYSTEM" /></div>
        <div><label className={labelCls}>Difficulty</label><select className={inputCls} value={v.difficulty} onChange={(e) => set('difficulty', e.target.value)}><option>Easy</option><option>Medium</option><option>Hard</option></select></div>
      </div>
    </div>
  );
}

export default function QuestionSubmissions() {
  const [data, setData] = useState({ canDecide: false, items: [] });
  const [tab, setTab] = useState('pending');
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(null);
  const [review, setReview] = useState(null);
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => { setLoading(true); try { setData(await getQuestionSubmissions()); } catch (e) { flash(errOf(e), 'err'); } setLoading(false); }, [flash]);
  useEffect(() => { load(); }, [load]);
  const by = (s) => data.items.filter((x) => x.status === s);
  const submit = async () => {
    try { await submitQuestion({ ...form, options: form.options.map((o) => o.trim()).filter(Boolean) }); setForm(null); flash('Sent for approval'); load(); } catch (e) { flash(errOf(e), 'err'); }
  };
  const decide = async (decision) => {
    try {
      await decideQuestionSubmission(review.item._id, { decision, note: review.note, edit: decision === 'approved' ? { ...review.edit, options: review.edit.options.filter((o) => String(o).trim()) } : undefined });
      setReview(null); flash(decision === 'approved' ? 'Added to the Question Bank' : 'Sent back'); load();
    } catch (e) { flash(errOf(e), 'err'); }
  };

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'pending', label: 'Awaiting approval', count: by('pending').length }, { id: 'rejected', label: 'Changes needed', count: by('rejected').length }, { id: 'approved', label: 'Approved', count: by('approved').length }]} />
        <div className="flex gap-2"><Reload onClick={load} loading={loading} /><Btn tone="teal" onClick={() => setForm(blank())}><Plus className="w-3.5 h-3.5" />Propose a question</Btn></div>
      </div>
      <Card title={data.canDecide ? 'Question approval queue' : 'My proposed questions'} sub={data.canDecide ? 'Questions trainers proposed. Approve to add them to the Question Bank.' : 'Your Head of Trainer / Trainer Manager approves them into the Question Bank'}>
        {by(tab).length ? by(tab).map((x) => (
          <div key={x._id} className="py-3 border-b border-sky-50 last:border-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]"><Pill tone={TONE[x.status]}>{x.status}</Pill>{x.subject && <Pill tone="blue">{x.subject}</Pill>}{x.topic && <Pill>{x.topic}</Pill>}{x.difficulty && <Pill>{x.difficulty}</Pill>}<span className="text-slate-400">{data.canDecide ? `${x.trainerName} · ` : ''}{fmtWhen(x.createdAt)}</span></div>
            <div className="text-xs font-bold text-slate-800 mt-1.5">{strip(x.q)}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 mt-1">{x.options.map((o, i) => <div key={i} className={`text-xs ${i === x.answer ? 'text-emerald-700 font-bold' : 'text-slate-600'}`}>{L[i]}. {strip(o)}{i === x.answer ? ' ✓' : ''}</div>)}</div>
            {x.rationale && <div className="text-[11px] text-slate-500 mt-1">Rationale: {strip(x.rationale)}</div>}
            {x.note && <div className="text-[11px] text-rose-700 mt-1">{x.decidedBy}: {x.note}</div>}
            <div className="flex gap-2 mt-2">
              {data.canDecide && x.status === 'pending' && <Btn tone="light" onClick={() => setReview({ item: x, note: '', edit: { q: x.q, options: [...x.options, ...Array(Math.max(0, 4 - x.options.length)).fill('')], answer: x.answer, rationale: x.rationale, subject: x.subject, topic: x.topic, difficulty: x.difficulty || 'Medium' } })}>Review</Btn>}
              {!data.canDecide && x.status !== 'approved' && <Btn tone="danger" onClick={() => decideQuestionSubmission(x._id, { decision: 'withdraw' }).then(load).catch((e) => flash(errOf(e), 'err'))}>Withdraw</Btn>}
              {!data.canDecide && x.status === 'rejected' && <Btn tone="light" onClick={() => setForm({ q: x.q, options: [...x.options, ...Array(Math.max(0, 4 - x.options.length)).fill('')], answer: x.answer, rationale: x.rationale, subject: x.subject, topic: x.topic, difficulty: x.difficulty || 'Medium' })}>Edit &amp; resubmit</Btn>}
            </div>
          </div>
        )) : <Empty>{loading ? 'Loading…' : 'Nothing here.'}</Empty>}
      </Card>
      {form && (
        <Modal title="Propose a question" onClose={() => setForm(null)} wide>
          <QuestionForm value={form} onChange={setForm} />
          <div className="flex justify-end mt-3"><Btn tone="teal" onClick={submit}>Send for approval</Btn></div>
        </Modal>
      )}
      {review && (
        <Modal title={`Review · from ${review.item.trainerName}`} onClose={() => setReview(null)} wide>
          <QuestionForm value={review.edit} onChange={(edit) => setReview({ ...review, edit })} />
          <label className={`${labelCls} mt-3`}>Note to the trainer</label>
          <input className={inputCls} value={review.note} onChange={(e) => setReview({ ...review, note: e.target.value })} placeholder="Required when sending back" />
          <div className="flex justify-end gap-2 mt-3"><Btn tone="danger" onClick={() => decide('rejected')}>Send back</Btn><Btn tone="teal" onClick={() => decide('approved')}>Approve into Question Bank</Btn></div>
        </Modal>
      )}
    </div>
  );
}
