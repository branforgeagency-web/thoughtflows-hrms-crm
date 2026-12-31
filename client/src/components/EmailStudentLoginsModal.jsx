import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mail, X } from 'lucide-react';
import { getAuthToken, getStudentLoginEmails, sendStudentLoginEmails, sendTestLoginEmail } from '../services/api';

const PER_CALL = 10; // small groups, so Stop works quickly
const SHOWN = 100;
const errOf = (e, fallback) => e?.response?.data?.error || fallback;
// An older server does not know this page and answers 404 "Student not found"
const loadErr = (e) => (e?.response?.status === 404
  ? 'The server is still running an older version that does not have Email Logins. Wait for the server deployment to finish, then try again.'
  : e?.response ? errOf(e, `The server could not load the students (error ${e.response.status}).`) : 'The server took too long or did not answer. Please try again.');
const when = (v) => new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

// The last list of this login, shown at once when the window is opened again, while the new one loads
let lastList = { token: '', data: null };

// Email current students their dashboard link, with a one-time link to set a password.
// Certified, placed and on-hold students are left out, and only a limited number goes out per
// day (set on the server). Goes in small groups with a progress bar; Stop is safe, the rest stay "to send".
export default function EmailStudentLoginsModal({ onClose, defaultTestEmail = '' }) {
  const [data, setData] = useState(() => (lastList.data && lastList.token === getAuthToken() ? lastList.data : null));
  const [error, setError] = useState('');
  const [again, setAgain] = useState(false);
  const [tab, setTab] = useState('send');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => new Set()); // ticked students: only they get the email
  const [confirming, setConfirming] = useState(false);
  const [run, setRun] = useState(null); // { total, done, sent, failed: [], stopped, running }
  const [testTo, setTestTo] = useState(defaultTestEmail);
  const [test, setTest] = useState({ busy: false, ok: '', error: '' });
  const stopRef = useRef(false);
  const alive = useRef(true);

  const [updating, setUpdating] = useState(false);
  // The server sends the list of last time at once; then the current one is asked for
  const load = (fresh = false) => getStudentLoginEmails(fresh)
    .then((d) => {
      lastList = { token: getAuthToken(), data: d };
      if (!alive.current) return undefined;
      setData(d); setError(''); setUpdating(Boolean(d.old));
      return d.old && !fresh ? load(true) : undefined;
    })
    .catch((e) => { if (alive.current) { setUpdating(false); setError(loadErr(e)); } });
  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; stopRef.current = true; };
  }, []);

  const { toSend, sent, problems } = useMemo(() => {
    const picked = data?.students || [];
    return {
      toSend: picked.filter((s) => !s.problem && (again || !s.sentAt)),
      sent: picked.filter((s) => s.sentAt),
      problems: picked.filter((s) => s.problem)
    };
  }, [data, again]);
  const leftToday = data?.leftToday || 0;
  // Ticked students (from "To send" or "Already emailed"); nobody ticked = everyone under "To send"
  const chosen = useMemo(() => (data?.students || []).filter((s) => !s.problem && selected.has(s.id)), [data, selected]);
  // While too many emails bounce, only addresses that already took an email may get one again
  const onHold = Boolean(data?.bounceStats?.stop);
  const resendOnly = onHold && Boolean(data.bounceStats.resendOk);
  const wanted = chosen.length ? chosen : toSend;
  const target = resendOnly ? wanted.filter((s) => s.proven) : wanted;
  const heldBack = wanted.length - target.length;
  const now = target.slice(0, leftToday); // the ones that go out today
  const allWord = now.length < target.length ? 'the first ' : 'all ';
  const chosenAgain = (chosen.length ? target : []).filter((s) => s.sentAt).length;
  const pick = (ids, on) => { setConfirming(false); setSelected((prev) => { const next = new Set(prev); ids.forEach((id) => (on ? next.add(id) : next.delete(id))); return next; }); };
  const leftOut = data?.leftOut || {};
  const leftOutText = [['certified', 'certified'], ['placed', 'placed'], ['on_hold', 'on hold']].filter(([k]) => leftOut[k]).map(([k, l]) => `${leftOut[k]} ${l}`).join(', ');

  const lists = { send: toSend, sent, problems };
  // Why a list is empty, in words
  const all = data?.students?.length || 0;
  const emptyText = () => {
    if (search.trim()) return 'No student matches your search.';
    if (!all) return 'The server found no current students for your login. HR staff see only their own students; Admin sees everyone.';
    if (tab === 'send') return [sent.length ? `${sent.length} already emailed` : '', problems.length ? `${problems.length} can't be emailed (open “Can't send” to see why)` : ''].filter(Boolean).join(', ') + '. Nobody is waiting for an email.';
    return tab === 'sent' ? 'Nobody has been emailed yet.' : 'No problems. Every student here can be emailed.';
  };
  const q = search.trim().toLowerCase();
  const list = lists[tab].filter((s) => !q || `${s.name} ${s.studentId} ${s.email}`.toLowerCase().includes(q));
  const running = Boolean(run?.running);
  const pickable = tab === 'problems' ? [] : list.slice(0, SHOWN);
  const allPicked = pickable.length > 0 && pickable.every((s) => selected.has(s.id));

  const start = async () => {
    setConfirming(false);
    stopRef.current = false;
    const againBefore = new Date().toISOString();
    // Only students shown as already emailed are mailed again. The others go separately, so one
    // that a colleague emailed a moment ago does not get it twice.
    const groups = [];
    [now.filter((s) => !s.sentAt), now.filter((s) => s.sentAt)].forEach((part, isAgain) => {
      for (let i = 0; i < part.length; i += PER_CALL) groups.push({ ids: part.slice(i, i + PER_CALL).map((s) => s.id), againBefore: isAgain ? againBefore : '' });
    });
    const fromTicks = chosen.length > 0;
    const names = new Map(now.map((s) => [s.id, s]));
    const r = { total: now.length, fromTicks, done: 0, sent: 0, failed: [], stopped: '', running: true };
    setRun({ ...r });
    for (const g of groups) {
      if (stopRef.current) { r.stopped = 'You stopped the sending.'; break; }
      try {
        const out = await sendStudentLoginEmails(g.ids, g.againBefore);
        out.results.forEach((x) => {
          if (x.sent) r.sent += 1;
          else if (!x.already) r.failed.push({ ...names.get(x.id), reason: x.reason });
        });
        r.done += out.results.length;
        if (alive.current) pick(out.results.map((x) => x.id), false); // finished ones are unticked, the rest stay ticked
        if (out.stop) r.stopped = `Sending stopped: ${String(out.stop).replace(/[.\s]+$/, '')}.`;
        else if (out.limitReached) r.stopped = "Today's limit is reached. Continue tomorrow.";
      } catch (e) {
        r.stopped = errOf(e, 'The connection to the server was lost.');
      }
      if (!alive.current) return;
      setRun({ ...r });
      if (r.stopped) break;
    }
    r.running = false;
    if (!alive.current) return;
    setRun({ ...r });
    setAgain(false);
    load(true);
  };

  const sendTest = async () => {
    setTest({ busy: true, ok: '', error: '' });
    try {
      const r = await sendTestLoginEmail(testTo.trim());
      setTest({ busy: false, ok: `${r.provider || 'The email service'} accepted the test email to ${testTo.trim()}${r.sender ? `, sent from ${r.sender}` : ''}. Check the inbox and the Spam folder.`, error: '' });
    } catch (e) {
      setTest({ busy: false, ok: '', error: errOf(e, 'Could not send the test email.') });
    }
  };

  const freeSender = /@(gmail|yahoo|outlook|hotmail)\./i.test(data?.sender || '');
  const tabBtn = (k, label, n) => (
    <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${tab === k ? 'bg-[#00897b] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{label} ({n})</button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/50" role="dialog" aria-modal="true" aria-label="Email student logins">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-2xl text-slate-800">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <Mail className="w-5 h-5 text-[#00897b] shrink-0" />
            <div>
              <h3 className="font-extrabold text-base">Email student logins</h3>
              <p className="text-xs text-slate-500">Current students get their dashboard link and a one-time link to set their own password.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={running} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-40"><X className="w-4 h-4" /></button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4 text-xs">
          {error && <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold px-3 py-2">{error} <button type="button" onClick={() => load()} className="underline cursor-pointer">Try again</button></div>}
          {!data && !error && <div className="py-10 text-center text-slate-500">Loading students…</div>}
          {data && (
            <>
              {!data.configured && <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2">Email is not set up on this server. {data.setup}</div>}
              {data.configured && freeSender && <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">The emails go from <b>{data.sender}</b>. Emails sent this way from a free address often land in Spam. Use an address on your own domain for the best result.</div>}

              {data.configured && data.provider === 'Amazon SES' && !freeSender && <div className="rounded-lg bg-slate-50 border border-slate-200 text-slate-700 px-3 py-2">Sent through <b>Amazon SES</b> from <b>{data.sender}</b>.</div>}

              {data.bounceListError && <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2">Nothing can be sent from here yet. {data.bounceListError}.</div>}
              {/amplifyapp\.com/i.test(data.portalUrl || '') && <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">The link in the email opens an amplifyapp.com address, which can look like a fake email. Use your own domain: set STUDENT_PORTAL_URL on the server.</div>}
              <div className="rounded-lg bg-slate-50 border border-slate-200 text-slate-700 px-3 py-2"><b>{leftToday}</b> of {data.dailyLimit} emails left today, for all HRs together. The limit keeps Amazon from pausing our emails.{leftOutText && ` Not in this list: ${leftOutText}.`}{data.bounceStats?.sent > 0 && ` Last ${data.bounceStats.days} days, all emails: ${data.bounceStats.sent} sent, ${data.bounceStats.bounced} bounced (${data.bounceStats.bouncePct}%).`}</div>
              {data.bounceStats?.stop && <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2">{resendOnly ? <><b>New addresses are on hold.</b> {data.bounceStats.stop}. You can still send again to students whose address already received an email.</> : <>Sending is stopped. {data.bounceStats.stop}.</>}</div>}

              <div className="grid sm:grid-cols-[1fr_auto] gap-2 items-end rounded-xl border border-slate-200 p-3">
                <label className="block">
                  <span className="font-bold text-slate-700">See the email first: send a test to</span>
                  <input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="your email address" className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-[#00897b]" />
                </label>
                <button type="button" onClick={sendTest} disabled={test.busy || !testTo.trim() || !data.configured} className="px-4 py-2 rounded-lg border border-[#00897b] text-[#00695c] font-bold hover:bg-teal-50 cursor-pointer disabled:opacity-50">{test.busy ? 'Sending…' : 'Send test'}</button>
                {(test.ok || test.error) && <div className={`sm:col-span-2 font-semibold ${test.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{test.ok || test.error}</div>}
                <div className="sm:col-span-2 text-slate-500 break-all">Dashboard link in the email: {data.portalUrl}</div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {(sent.length > 0 || again) && (
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" disabled={running} checked={again} onChange={(e) => { setConfirming(false); setAgain(e.target.checked); }} className="w-4 h-4 accent-teal-600" />
                    Send again to everyone already emailed
                  </label>
                )}
              </div>

              {run && (
                <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 space-y-2" aria-live="polite">
                  <div className="font-bold text-teal-900">{running ? `Sending… ${run.done} of ${run.total}. Keep this window open.` : `${run.sent} email${run.sent === 1 ? '' : 's'} sent${run.failed.length ? `, ${run.failed.length} not sent` : ''}.`}</div>
                  <div className="h-2 rounded-full bg-white overflow-hidden"><div className="h-full bg-[#00897b] transition-all" style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} /></div>
                  {run.stopped && <div className="font-semibold text-rose-700">{run.stopped} {run.fromTicks ? 'The students left are still ticked, so you can continue later.' : 'The students left are still under “To send”, so you can continue later.'}</div>}
                  {run.failed.length > 0 && <div className="max-h-28 overflow-y-auto text-rose-800">{run.failed.map((f) => <div key={f.id}>{f.name} ({f.email}): {f.reason}</div>)}</div>}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {tabBtn('send', 'To send', toSend.length)}
                  {tabBtn('sent', 'Already emailed', sent.length)}
                  {tabBtn('problems', "Can't send", problems.length)}
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, ID or email" className="flex-1 min-w-[160px] border border-slate-300 rounded-lg px-3 py-1.5 outline-none focus:border-[#00897b]" />
                </div>
                {tab !== 'problems' && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <label className="flex items-center gap-2 pl-3 font-bold text-slate-700 cursor-pointer">
                      <input type="checkbox" checked={allPicked} disabled={running || !pickable.length} onChange={(e) => pick(pickable.map((s) => s.id), e.target.checked)} className="w-4 h-4 accent-teal-600" />
                      Select {q ? 'these' : 'all shown'} ({pickable.length})
                    </label>
                    <span className="text-slate-500" aria-live="polite">{updating ? 'Updating the list…' : 'Tick students to email only them.'}</span>
                  </div>
                )}
                {chosen.length > 0 && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <b className="text-teal-900" aria-live="polite">{chosen.length} student{chosen.length === 1 ? '' : 's'} selected</b>
                      <button type="button" disabled={running} onClick={() => pick([...selected], false)} className="font-bold text-teal-800 underline cursor-pointer disabled:opacity-50">Clear</button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                      {chosen.slice(0, 30).map((s) => (
                        <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-white border border-teal-200 pl-2.5 pr-1 py-0.5 text-slate-700">
                          {s.name || s.email}
                          <button type="button" disabled={running} onClick={() => pick([s.id], false)} aria-label={`Remove ${s.name || s.email}`} className="p-0.5 rounded-full hover:bg-slate-100 cursor-pointer disabled:opacity-50"><X className="w-3 h-3" /></button>
                        </span>
                      ))}
                      {chosen.length > 30 && <span className="py-0.5 text-slate-600">and {chosen.length - 30} more</span>}
                    </div>
                  </div>
                )}
                <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {list.slice(0, SHOWN).map((s) => {
                    const Row = s.problem ? 'div' : 'label'; // a click anywhere on the row ticks it
                    return (
                    <Row key={s.id} className={`flex items-center justify-between gap-3 px-3 py-2 ${s.problem ? '' : 'cursor-pointer hover:bg-slate-50'} ${selected.has(s.id) ? 'bg-teal-50/60' : ''}`}>
                      {!s.problem && <input type="checkbox" checked={selected.has(s.id)} disabled={running} onChange={(e) => pick([s.id], e.target.checked)} aria-label={`Select ${s.name || s.email}`} className="w-4 h-4 shrink-0 accent-teal-600" />}
                      <div className="min-w-0 flex-1"><div className="font-bold truncate">{s.name || 'No name'}</div><div className="text-slate-500 truncate">{[s.studentId, s.email].filter(Boolean).join(' · ')}</div></div>
                      <div className={`shrink-0 max-w-[45%] text-right ${s.problem ? 'text-rose-700' : 'text-slate-500'}`}>{s.problem || (s.sentAt ? `Emailed ${when(s.sentAt)}` : '')}</div>
                    </Row>
                    );
                  })}
                  {!list.length && <div className="px-3 py-6 text-center text-slate-500">{emptyText()}</div>}
                  {list.length > SHOWN && <div className="px-3 py-2 text-center text-slate-500">Showing {SHOWN} of {list.length}. Type a name to find a student.</div>}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 text-xs">
          {running ? (
            <button type="button" onClick={() => { stopRef.current = true; }} className="px-4 py-2 rounded-lg bg-rose-600 text-white font-bold cursor-pointer">Stop</button>
          ) : confirming ? (
            <>
              <span className="mr-auto font-bold">Send login emails to {chosen.length ? '' : allWord}{now.length}{chosen.length ? ' selected' : ''} student{now.length === 1 ? '' : 's'} now?{chosenAgain ? ` ${chosenAgain} of the selected already got one and will get it again.` : ''}{target.length > now.length ? ` ${target.length - now.length} stay for the next days.` : ''}{heldBack ? ` ${heldBack} on hold (new address).` : ''}</span>
              <button type="button" onClick={() => setConfirming(false)} className="px-4 py-2 rounded-lg border border-slate-300 font-bold cursor-pointer">Cancel</button>
              <button type="button" onClick={start} className="px-4 py-2 rounded-lg bg-[#00897b] text-white font-bold cursor-pointer">Yes, send</button>
            </>
          ) : (
            <>
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 font-bold cursor-pointer">Close</button>
              <button type="button" onClick={() => setConfirming(true)} disabled={!data?.configured || Boolean(data?.bounceListError || (onHold && !resendOnly)) || !now.length} className="px-4 py-2 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white font-bold cursor-pointer disabled:opacity-50">{data ? (target.length && !leftToday ? "Today's limit is reached" : chosen.length ? `Send to ${now.length} selected` : `Send to ${allWord}${now.length}`) : 'Send'}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
