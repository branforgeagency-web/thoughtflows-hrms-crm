import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Award, BadgeCheck, BarChart3, Briefcase, Building2, CalendarCheck, ChevronRight, Clock, FileSignature, GraduationCap, IndianRupee, Percent,
  PhoneCall, PhoneForwarded, PhoneMissed, Repeat, SlidersHorizontal, UserPlus, Users, Wallet, X
} from 'lucide-react';
import { getAuthToken, getFoundersOptions, getFoundersSection, onDataUpdateSoon } from '../../services/api';
import ChartCard from './Charts';
import { DetailPanel, ReportTables } from './Tables';
import { PANEL, RING, show } from './format';

// The figures of the Founders Desk (server: routes/foundersDesk.js). Every section comes as
// { kpis, charts, tables, notes }, so this file only draws what the server worked out.

const RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['lastMonth', 'Last month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom dates']];
const LISTS = [['branch', 'Branch', 'All branches', 'branches'], ['employee', 'Employee', 'All employees', 'employees'], ['trainer', 'Trainer', 'All trainers', 'trainers'], ['college', 'College', 'All colleges', 'colleges'], ['company', 'Company', 'All companies', 'companies'], ['exam', 'Exam', 'All exams', 'exams']];
export const TITLES = { overview: 'Business overview', leads: 'Admissions and leads', income: 'Income', payroll: 'Payroll', calls: 'Employee calls', trainers: 'Trainer performance', cccp: 'CCCP: exams, placements and partners' };
const ICONS = {
  leads: Users, admissions: UserPlus, conversion: Percent, pending: Clock, overdue: AlertTriangle, income: IndianRupee, today: CalendarCheck, month: CalendarCheck, year: CalendarCheck, payroll: Wallet, gross: Wallet, paid: BadgeCheck, employer: Building2, people: Users,
  calls: PhoneCall, total: PhoneCall, answered: PhoneCall, missed: PhoneMissed, follow: PhoneForwarded, repeat: Repeat, demos: GraduationCap, conducted: GraduationCap, joined: UserPlus, tests: BarChart3, booked: CalendarCheck, cleared: Award, pass: Percent, placed: Briefcase,
  companies: Building2, opportunity: Briefcase, colleges: GraduationCap, mous: FileSignature
};
const REFRESH_MS = 2 * 60 * 1000;

// Sections already seen in this visit, shown at once while they refresh. In memory only.
const seen = new Map();
const keyOf = (section, params) => `${getAuthToken()}|${section}|${JSON.stringify(params)}`;

function FilterBar({ filters, onChange, options, error }) {
  const [more, setMore] = useState(false);
  const chosen = LISTS.filter(([k]) => filters[k]);
  const control = `h-10 w-full rounded-lg border bg-white px-3 text-sm font-semibold text-[#101a36] cursor-pointer ${RING}`;
  return (
    <section aria-label="Filters" className={`${PANEL} p-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period">
          {RANGES.map(([k, label]) => <button key={k} type="button" aria-pressed={filters.range === k} onClick={() => onChange({ range: k })} className={`h-9 rounded-lg px-3 text-[13px] font-bold cursor-pointer ${RING} ${filters.range === k ? 'bg-[#12265f] text-white' : 'bg-[#eef1f8] text-[#36405c] hover:bg-[#e0e5f0]'}`}>{label}</button>)}
        </div>
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d6ddec] px-3 text-[13px] font-bold text-[#21409a] md:hidden cursor-pointer ${RING}`}><SlidersHorizontal className="h-4 w-4" />Filters{chosen.length ? ` (${chosen.length})` : ''}</button>
      </div>
      {filters.range === 'custom' && (
        <div className="mt-3 flex flex-wrap items-end gap-3 text-[13px] font-semibold text-[#36405c]">
          <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => onChange({ from: e.target.value })} className={`${control} mt-1 border-[#cad3e6]`} /></label>
          <label>To<input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => onChange({ to: e.target.value })} className={`${control} mt-1 border-[#cad3e6]`} /></label>
          {!(filters.from && filters.to) && <p className="pb-2.5 font-medium text-[#566079]">Choose both dates. Until then, this month is shown.</p>}
        </div>
      )}
      <div className={`${more ? 'grid' : 'hidden'} mt-3 gap-3 sm:grid-cols-2 md:grid lg:grid-cols-6`}>
        {LISTS.map(([k, label, all, list]) => (
          <label key={k} className="text-[13px] font-semibold text-[#36405c]">{label}
            <select value={filters[k]} disabled={!options} onChange={(e) => onChange({ [k]: e.target.value })} className={`${control} mt-1 ${filters[k] ? 'border-[#c9a45c] bg-[#fdfaf3]' : 'border-[#cad3e6]'}`}>
              <option value="">{all}</option>
              {(options?.[list] || []).map((o) => <option key={o.key} value={o.key}>{o.name}{o.branch ? ` (${o.branch})` : ''}</option>)}
            </select>
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-[13px] font-semibold text-[#b3261e]">{error}</p>}
      {chosen.length > 0 && <button type="button" onClick={() => onChange(Object.fromEntries(LISTS.map(([k]) => [k, ''])))} className={`mt-3 inline-flex items-center gap-1 rounded text-[13px] font-bold text-[#21409a] hover:underline cursor-pointer ${RING}`}><X className="h-3.5 w-3.5" />Clear {chosen.map(([, label]) => label.toLowerCase()).join(', ')}</button>}
    </section>
  );
}

function Kpi({ k, big, onClick }) {
  const Icon = ICONS[k.key] || BarChart3;
  const Tag = onClick && k.value != null ? 'button' : 'div';
  const look = big === 'navy' ? 'bg-gradient-to-br from-[#0b1a45] to-[#21409a] text-white' : big === 'gold' ? 'bg-gradient-to-br from-[#f0d999] to-[#cfa44a] text-[#101a36]' : `${PANEL} text-[#101a36]`;
  return (
    <Tag {...(Tag === 'button' ? { type: 'button', onClick } : {})} className={`flex w-full items-start justify-between gap-3 rounded-2xl text-left ${big ? 'p-6' : 'p-5'} ${look} ${Tag === 'button' ? `transition-shadow hover:shadow-[0_8px_22px_rgba(16,26,54,0.14)] cursor-pointer ${RING}` : ''}`}>
      <span className="min-w-0">
        <span className={`block text-sm font-semibold ${big === 'navy' ? 'text-[#dce3f5]' : big ? '' : 'text-[#36405c]'}`}>{k.label}</span>
        <span className={`mt-1.5 block font-extrabold leading-tight tracking-tight tabular-nums ${big ? 'text-4xl' : 'text-[28px]'}`}>{show(k.value, k.f)}</span>
        {k.note && <span className={`mt-1 block text-xs ${big === 'navy' ? 'text-[#dce3f5]' : big ? '' : 'text-[#566079]'}`}>{k.note}</span>}
      </span>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border ${big === 'navy' ? 'border-[#c9a45c] text-[#ecd6a4]' : big ? 'border-[#101a36]/40' : 'border-[#c9a45c] bg-[#fbf7ee] text-[#21409a]'}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
    </Tag>
  );
}

function Loading() {
  const b = 'rounded-2xl bg-[#d6ddec] motion-safe:animate-pulse';
  return (
    <div role="status" className="space-y-4"><span className="sr-only">Adding up the figures</span>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <div key={i} className={`${b} h-[124px]`} />)}</div>
      <div className="grid gap-5 lg:grid-cols-2"><div className={`${b} h-[320px]`} /><div className={`${b} h-[320px]`} /></div>
    </div>
  );
}

export const EMPTY_FILTERS = { range: 'month', from: '', to: '', branch: '', employee: '', trainer: '', college: '', company: '', exam: '' };

export default function FoundersDesk({ section, filters, onFilters, onSection, reload, onState }) {
  const params = useMemo(() => {
    const { range, from, to, ...rest } = filters;
    const ready = range !== 'custom' || (from && to);
    return Object.fromEntries(Object.entries({ range: ready ? range : 'month', ...(range === 'custom' && ready ? { from, to } : {}), ...rest }).filter(([, v]) => v));
  }, [filters]);
  const key = keyOf(section, params);
  const [shown, setShown] = useState({ key: '', data: null });
  const [failed, setFailed] = useState({ key: '', text: '' });
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [table, setTable] = useState('');
  const [ask, setAsk] = useState(null);
  const turn = useRef(0);
  const tell = useRef(onState);
  tell.current = onState;

  const data = shown.key === key ? shown.data : seen.get(key) || null;
  const error = failed.key === key ? failed.text : '';

  const load = useCallback(async () => {
    const mine = ++turn.current; // an answer for filters that were changed meanwhile is not shown
    const put = (d) => { if (d.preparing) return; if (seen.size > 60) seen.delete(seen.keys().next().value); seen.set(key, d); if (mine === turn.current) { setShown({ key, data: d }); setFailed({ key: '', text: '' }); } };
    tell.current({ loading: true });
    try {
      const d = await getFoundersSection(section, params, put, () => mine === turn.current);
      put(d);
      if (mine === turn.current) tell.current({ loading: false, at: d.generatedAt });
    } catch (e) {
      if (mine === turn.current) { setFailed({ key, text: e?.response?.data?.error || 'The figures could not be loaded. Check the connection and try again.' }); tell.current({ loading: false }); }
    }
  }, [key, section, params]);

  useEffect(() => { load(); }, [load, reload]);
  useEffect(() => {
    const off = onDataUpdateSoon(load, 1500);
    const t = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => { off(); clearInterval(t); };
  }, [load]);
  useEffect(() => () => { turn.current += 1; }, []); // closed: stop asking for newer figures
  useEffect(() => {
    let on = true;
    const put = (o) => { if (on && !o.preparing) { setOptions(o); setOptionsError(''); } };
    getFoundersOptions(put, () => on).then(put).catch(() => on && setOptionsError('The filter names could not be loaded. Use Refresh to try again.'));
    return () => { on = false; };
  }, [reload]);
  useEffect(() => { setTable(''); setAsk(null); }, [section]);

  const open = (d) => {
    if (d.table) { setTable(d.table); setTimeout(() => document.getElementById('founders-reports')?.scrollIntoView({ behavior: 'smooth' }), 50); return; }
    setAsk(d);
  };
  const click = (k) => (k.go ? () => onSection(k.go) : k.d ? () => open(k.d) : undefined);
  const home = section === 'overview';
  const big = home ? { income: 'navy', pending: 'gold' } : {};
  const kpis = data ? [...data.kpis.filter((k) => big[k.key]), ...data.kpis.filter((k) => !big[k.key])] : [];
  // A lone last chart takes the whole row; the hour-by-employee grid always does
  const charts = data?.charts || [];
  const wide = (c, i) => c.type === 'heat' || (charts.filter((x) => x.type !== 'heat').length % 2 === 1 && charts.filter((x) => x.type !== 'heat').indexOf(c) === charts.filter((x) => x.type !== 'heat').length - 1 && i >= 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-2xl font-extrabold tracking-tight">{TITLES[section]}</h2>
        {data && <p className="text-sm font-semibold text-[#566079]">{data.range.label}</p>}
      </header>
      <FilterBar filters={filters} options={options} error={optionsError} onChange={(c) => onFilters({ ...filters, ...c })} />
      {error && <p role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#fdecea] px-4 py-3 text-sm font-semibold text-[#8c1d18]"><AlertTriangle className="h-4 w-4 shrink-0" />{data ? `These are the last loaded figures. ${error}` : error}<button type="button" onClick={load} className="underline cursor-pointer">Try again</button></p>}
      {!data && !error && <Loading />}
      {data && (
        <>
          {data.unused?.length > 0 && <p className="rounded-xl border border-[#c9a45c] bg-[#fdfaf3] px-4 py-3 text-sm text-[#36405c]"><b>Not used here:</b> {data.unused.join(', ')}. These records do not hold that detail, so that filter does not change this page.</p>}
          <div className={`grid gap-4 sm:grid-cols-2 ${home ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>{kpis.map((k) => <div key={k.key} className={`flex ${big[k.key] ? 'xl:col-span-2' : ''}`}><Kpi k={k} big={big[k.key]} onClick={click(k)} /></div>)}</div>
          {home && (data.attention.length > 0 || data.trends.length > 0) && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className={`${PANEL} p-5 sm:p-6`}>
                <h3 className="text-lg font-extrabold tracking-tight">Needs your attention</h3>
                {data.attention.length ? (
                  <ul className="mt-2 divide-y divide-[#e0e5f0]">{data.attention.map((a) => {
                    const body = <><span><span className="block text-sm font-semibold">{a.text}</span><span className="block text-[13px] text-[#566079]">{a.note}</span></span>{a.d && <ChevronRight className="h-4 w-4 shrink-0 text-[#566079]" />}</>;
                    return <li key={a.text}>{a.d ? <button type="button" onClick={() => open(a.d)} className={`flex w-full items-center justify-between gap-3 rounded-lg py-3 text-left hover:bg-[#f5f7fc] cursor-pointer ${RING}`}>{body}</button> : <div className="flex items-center justify-between gap-3 py-3">{body}</div>}</li>;
                  })}</ul>
                ) : <p className="mt-3 text-sm text-[#566079]">Nothing is waiting for you.</p>}
              </section>
              <section className={`${PANEL} p-5 sm:p-6`}>
                <h3 className="text-lg font-extrabold tracking-tight">Business trends</h3>
                {data.trends.length ? <ul className="mt-2 divide-y divide-[#e0e5f0]">{data.trends.map((t) => <li key={t} className="py-3 text-sm leading-relaxed text-[#36405c]">{t}</li>)}</ul> : <p className="mt-3 text-sm text-[#566079]">Trends appear once there are two complete months of records.</p>}
              </section>
            </div>
          )}
          <div className="grid gap-5 lg:grid-cols-2">{charts.map((c, i) => <ChartCard key={c.key} chart={c} open={open} className={wide(c, i) ? 'lg:col-span-2' : ''} />)}</div>
          <ReportTables tables={data.tables} section={section} params={params} picked={table} onPick={setTable} open={open} />
          {data.lists?.length > 0 && (
            <div className={`${PANEL} p-5 sm:p-6`}><h3 className="text-lg font-extrabold tracking-tight">Detailed records</h3>
              <div className="mt-3 flex flex-wrap gap-2">{data.lists.map(({ title, ...d }) => <button key={title} type="button" onClick={() => open(d)} className={`inline-flex h-11 items-center gap-2 rounded-lg border border-[#d6ddec] px-4 text-sm font-bold text-[#21409a] hover:bg-[#f5f7fc] cursor-pointer ${RING}`}>{title}<ChevronRight className="h-4 w-4" /></button>)}</div>
            </div>
          )}
          {data.notes?.length > 0 && <section className="px-1 text-[13px] leading-relaxed text-[#566079]"><h3 className="font-bold text-[#36405c]">How these figures are counted</h3><ul className="mt-1 space-y-1">{data.notes.map((n) => <li key={n}>{n}</li>)}</ul></section>}
        </>
      )}
      {ask && <DetailPanel key={JSON.stringify(ask)} ask={ask} filters={params} onClose={() => setAsk(null)} onChanged={load} />}
    </div>
  );
}
