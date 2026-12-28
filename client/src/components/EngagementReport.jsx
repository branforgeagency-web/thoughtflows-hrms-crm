import React, { useEffect, useState } from 'react';
import { getClassEngagement } from '../services/api';

// Who took part in a class: time on the class screen, talking, chat, polls and quizzes.
// `data` is given in the call; after class it is read by sessionId.
const talk = (s) => (s < 60 ? `${s} sec` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} sec` : ''}`);

export default function EngagementReport({ sessionId, data, dark = false }) {
  const [got, setGot] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!sessionId) return undefined;
    let off = false;
    getClassEngagement(sessionId).then((d) => { if (!off) setGot(d); }).catch((e) => { if (!off) setError(e?.response?.data?.error || 'Could not load the engagement report.'); });
    return () => { off = true; };
  }, [sessionId]);
  const d = data || got;
  const soft = dark ? 'text-slate-400' : 'text-slate-500';
  if (error) return <p className="py-3 text-xs text-rose-500">{error}</p>;
  if (!d) return <p className={`py-3 text-xs ${soft}`}>Loading…</p>;
  if (!d.people.length) return <p className={`py-3 text-xs ${soft}`}>No engagement was recorded for this class.</p>;
  const line = dark ? 'border-white/10' : 'border-slate-200';
  return (
    <div className="space-y-3 text-xs">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[430px] text-left">
          <thead className={soft}><tr>{['Student', 'In class', 'On screen', 'Talked', 'Chat', 'Hands', ...(d.polls.length ? ['Polls'] : []), ...(d.quizzes ? ['Right'] : [])].map((h) => <th key={h} className="whitespace-nowrap py-1.5 pr-3 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {d.people.map((p) => (
              <tr key={p.identity} className={`border-t ${line}`}>
                <td className="py-1.5 pr-3 font-bold">{p.name}</td>
                <td className="whitespace-nowrap pr-3">{p.minutes} min</td>
                <td className={`pr-3 font-bold ${p.onScreen === null ? soft : p.onScreen < 50 ? 'text-rose-500' : p.onScreen < 80 ? 'text-amber-500' : 'text-emerald-500'}`}>{p.onScreen === null ? '–' : `${p.onScreen}%`}</td>
                <td className="whitespace-nowrap pr-3">{talk(p.talkSec)}</td>
                <td className="pr-3">{p.chats}</td>
                <td className="pr-3">{p.hands}</td>
                {d.polls.length > 0 && <td className="pr-3">{p.answered}/{p.polls}</td>}
                {d.quizzes > 0 && <td className="pr-3">{p.right}/{d.quizzes}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={soft}>“On screen” is how long the class page was in front. A student who opened another app or tab, or locked the phone, was away.</p>
    </div>
  );
}
