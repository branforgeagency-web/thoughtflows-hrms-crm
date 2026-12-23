import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { getTeamMeetings, onDataUpdate } from '../../services/api';
import { localDateKey } from '../../utils/dateUtils';
import PaginationBar from '../PaginationBar';

// Which trainers / TLs / managers are taking meetings. The server decides whose meetings
// come back: Head → everyone, Manager → their TLs and trainers, TL → their trainers.
const ROLE = { manager: 'Manager', tl: 'Team Lead', trainer: 'Trainer' };
const KIND = { team: 'Team meeting', personal: 'Personal', one_on_one: '1:1', other: 'Other' };
const STATE = {
  live: ['Live now', 'bg-rose-100 text-rose-700'], held: ['Held', 'bg-emerald-100 text-emerald-800'], upcoming: ['Upcoming', 'bg-sky-100 text-sky-800'],
  notHeld: ['Not held', 'bg-amber-100 text-amber-800'], cancelled: ['Cancelled', 'bg-slate-100 text-slate-600']
};
const SCOPE = { head: 'All managers, team leads and trainers', manager: 'Your team leads and trainers', tl: 'Your trainers' };
const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDateKey(d); };
const RANGES = [
  ['today', 'Today', () => [shift(0), shift(0)]], ['7', 'Last 7 days', () => [shift(-6), shift(0)]], ['30', 'Last 30 days', () => [shift(-29), shift(0)]],
  ['next', 'Next 7 days', () => [shift(0), shift(7)]], ['custom', 'Pick dates', null]
];
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : '');
const hours = (min) => (min >= 60 ? `${Math.floor(min / 60)} hr${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);
const field = 'px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700';
const cardCls = 'bg-white rounded-2xl border border-slate-200/90 shadow-sm';

function usePages(rows) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  const at = Math.min(page, totalPages);
  const bar = (label) => rows.length > 10 && (
    <PaginationBar page={at} totalPages={totalPages} totalCount={rows.length} limit={limit} onPageChange={setPage} onLimitChange={(n) => { setLimit(n); setPage(1); }} itemLabel={label} />
  );
  return [rows.slice((at - 1) * limit, at * limit), bar];
}

export default function TeamMeetingsPanel() {
  const [range, setRange] = useState('7');
  const [custom, setCustom] = useState([shift(-6), shift(0)]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [state, setState] = useState('');
  const [person, setPerson] = useState(null); // row clicked in the people table
  const [showIdle, setShowIdle] = useState(false);
  const [open, setOpen] = useState('');
  const [from, to] = range === 'custom' ? custom : RANGES.find((r) => r[0] === range)[2]();

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await getTeamMeetings({ from, to })); setError(''); } catch (e) { setError(e?.response?.data?.error || 'Could not load team meetings. Please try again.'); } finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60000);
    const off = onDataUpdate((x) => { if (x === 'meetings') load(); });
    return () => { clearInterval(t); off?.(); };
  }, [load]);

  const same = (a, b) => a.name === b.name && a.role === b.role && a.branch === b.branch;
  const ql = q.trim().toLowerCase();
  const people = useMemo(() => (data?.people || []).filter((p) => (!role || p.role === role) && (!ql || `${p.name} ${p.branch} ${p.teamLead}`.toLowerCase().includes(ql))), [data, role, ql]);
  const total = (p) => p.live + p.held + p.upcoming + p.notHeld + p.cancelled;
  const active = people.filter((p) => total(p) > 0);
  const idle = people.length - active.length;
  const [peopleRows, peopleBar] = usePages(showIdle ? people : active);
  const meetings = useMemo(() => (data?.meetings || []).filter((m) => (!role || m.hostRole === role) && (!state || m.state === state)
    && (!person || same(person, { name: m.host, role: m.hostRole, branch: m.branch }))
    && (!ql || `${m.title} ${m.host} ${m.branch} ${m.teamLead}`.toLowerCase().includes(ql))), [data, role, state, person, ql]);
  const [meetingRows, meetingBar] = usePages(meetings);
  const sum = (k) => people.reduce((t, p) => t + p[k], 0);
  const roles = [...new Set((data?.people || []).map((p) => p.role))];

  return (
    <div className="space-y-4">
      <div className={`${cardCls} p-5 space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Team Meetings</h2>
            <p className="text-xs text-slate-500 mt-0.5">{data ? SCOPE[data.role] : 'Meetings taken by your team'}</p>
          </div>
          <button type="button" onClick={load} className={`${field} flex items-center gap-1.5 cursor-pointer`}><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {RANGES.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setRange(k)} className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${range === k ? 'bg-[#00897b] text-white border-[#00897b]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>{l}</button>
          ))}
          {range === 'custom' && (
            <>
              <input type="date" aria-label="From date" value={custom[0]} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1] < e.target.value ? e.target.value : custom[1]])} className={field} />
              <input type="date" aria-label="To date" value={custom[1]} min={custom[0]} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} className={field} />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, branch or meeting" className={`${field} w-full pl-8`} />
          </div>
          {roles.length > 1 && (
            <select value={role} onChange={(e) => { setRole(e.target.value); setPerson(null); }} aria-label="Role" className={field}>
              <option value="">All roles</option>{roles.map((r) => <option key={r} value={r}>{ROLE[r]}s</option>)}
            </select>
          )}
        </div>
        {error && <div className="text-xs font-semibold text-rose-700">{error}</div>}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[['People taking meetings', `${people.filter((p) => p.live + p.held > 0).length} of ${people.length}`], ['Live now', sum('live')], ['Held', sum('held')], ['Upcoming', sum('upcoming')], ['Not held', sum('notHeld')], ['Cancelled', sum('cancelled')]].map(([l, v]) => (
              <div key={l} className="rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="text-[11px] font-semibold text-slate-500">{l}</div><div className="text-lg font-black text-slate-900 mt-0.5">{v}</div></div>
            ))}
          </div>
        )}
      </div>

      {!data && !error && <div className={`${cardCls} p-8 text-center text-xs text-slate-500`}>Loading…</div>}
      {data && data.people.length === 0 && <div className={`${cardCls} p-8 text-center text-xs text-slate-500`}>No one is mapped to you yet. The Head of Training can set this in Trainer Mapping.</div>}

      {data && data.people.length > 0 && (
        <div className={`${cardCls} p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-extrabold text-slate-900">Who is taking meetings</h3>
            {idle > 0 && <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer"><input type="checkbox" checked={showIdle} onChange={(e) => setShowIdle(e.target.checked)} className="w-4 h-4 accent-teal-600" />Show {idle} with no meetings</label>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-500 border-b border-slate-200"><tr>
                {['Name', 'Role', 'Branch', 'Team Lead'].map((h) => <th key={h} className="py-2 px-2 font-bold whitespace-nowrap">{h}</th>)}
                {['Held', 'Upcoming', 'Not held', 'Time held', 'Total joined'].map((h) => <th key={h} className="py-2 px-2 font-bold text-right whitespace-nowrap">{h}</th>)}
                <th className="py-2 px-2" />
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {peopleRows.length === 0 && <tr><td colSpan={10} className="py-6 text-center text-slate-500">No meetings in these dates.</td></tr>}
                {peopleRows.map((p, i) => {
                  const on = person && same(person, p);
                  return (
                    <tr key={`${p.name}-${p.branch}-${i}`} className={on ? 'bg-teal-50' : 'hover:bg-slate-50'}>
                      <td className="py-2.5 px-2 font-bold text-slate-900 whitespace-nowrap">{p.name}{p.live > 0 && <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">Live now</span>}</td>
                      <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">{ROLE[p.role]}</td>
                      <td className="py-2.5 px-2 text-slate-600">{p.branch || '—'}</td>
                      <td className="py-2.5 px-2 text-slate-600">{p.teamLead || '—'}</td>
                      <td className="py-2.5 px-2 text-right font-bold text-slate-900">{p.held + p.live}</td>
                      <td className="py-2.5 px-2 text-right">{p.upcoming}</td>
                      <td className={`py-2.5 px-2 text-right ${p.notHeld ? 'font-bold text-amber-700' : ''}`}>{p.notHeld}</td>
                      <td className="py-2.5 px-2 text-right whitespace-nowrap">{p.minutes ? hours(p.minutes) : '—'}</td>
                      <td className="py-2.5 px-2 text-right">{p.joined}</td>
                      <td className="py-2.5 px-2 text-right">{total(p) > 0 && <button type="button" onClick={() => setPerson(on ? null : p)} className="font-bold text-[#00897b] hover:underline cursor-pointer whitespace-nowrap">{on ? 'Show all' : 'See meetings'}</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {peopleBar('people')}
        </div>
      )}

      {data && data.meetings.length > 0 && (
        <div className={`${cardCls} p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-extrabold text-slate-900">Meetings{person ? ` by ${person.name}` : ''} ({meetings.length})</h3>
            <select value={state} onChange={(e) => setState(e.target.value)} aria-label="Status" className={field}><option value="">All statuses</option>{Object.entries(STATE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
          <div className="divide-y divide-slate-100">
            {meetingRows.length === 0 && <div className="py-6 text-center text-xs text-slate-500">No meetings match.</div>}
            {meetingRows.map((m) => (
              <div key={m._id} className="py-3 text-xs">
                <button type="button" onClick={() => setOpen(open === m._id ? '' : m._id)} aria-expanded={open === m._id} className="w-full flex items-start gap-2 text-left cursor-pointer">
                  {open === m._id ? <ChevronDown className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" /> : <ChevronRight className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2"><b className="text-sm text-slate-900">{m.title}</b><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATE[m.state][1]}`}>{STATE[m.state][0]}</span><span className="text-slate-500">{KIND[m.kind] || m.kind}</span></span>
                    <span className="block mt-1 text-slate-600"><b>{m.host}</b> · {ROLE[m.hostRole]}{m.branch ? ` · ${m.branch}` : ''} · {when(m.startedAt || m.scheduledAt)} · {m.minutes !== null ? `ran ${hours(m.minutes)}` : `planned ${hours(m.durationMin)}`} · {m.joined} joined</span>
                  </span>
                </button>
                {open === m._id && (
                  <div className="ml-6 mt-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-slate-700 space-y-1">
                    <div><b>Joined ({m.joined}):</b> {m.people.length ? m.people.map((p) => `${p.name}${p.guest ? ' (guest)' : ''}`).join(', ') : 'No one yet'}</div>
                    {m.invited > 0 && <div><b>Invited:</b> {m.invited}</div>}
                    {m.coHosts.length > 0 && <div><b>Co-hosts:</b> {m.coHosts.join(', ')}</div>}
                  </div>
                )}
              </div>
            ))}
          </div>
          {meetingBar('meetings')}
        </div>
      )}
    </div>
  );
}
