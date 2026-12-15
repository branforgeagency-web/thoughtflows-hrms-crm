import React, { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { updateStudentPortalPrefs, fetchMyCodiviaAccount } from '../services/api';

const errMsg = (e, f) => e?.response?.data?.error || e?.message || f;
const PILL = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200'
};
const pillFor = (acc) => (acc >= 90 ? PILL.green : acc >= 75 ? PILL.amber : PILL.rose);
const when = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '');

// Codivia opens in its own browser tab. Its login is the same email + password as the Student Portal
// (the server copies the password to Codivia at every portal sign-in). Scores come from Codivia server to server (server/src/routes/codivia.js).
// `codivia` = GET /codivia/me/progress, loaded by StudentPortalDashboard.
export default function CodiviaLiveCharts({ codivia, loading, reload, st, showToast }) {
  const [saving, setSaving] = useState(false);
  const [openIdx, setOpenIdx] = useState(null);
  const [account, setAccount] = useState(null);
  const [accountErr, setAccountErr] = useState('');

  useEffect(() => {
    let off = false;
    fetchMyCodiviaAccount()
      .then((a) => { if (!off) setAccount(a); })
      .catch((e) => { if (!off) setAccountErr(errMsg(e, 'Could not load your Codivia login')); });
    return () => { off = true; };
  }, []);

  const appUrl = account?.appUrl || 'https://rebuild.d1xc3mg7u5szci.amplifyapp.com';
  const signInUrl = `${appUrl}/sign-in`;

  const signNda = async () => {
    if (!st?.studentId) return;
    setSaving(true);
    try {
      await updateStudentPortalPrefs(st.studentId, { codivia: { nda: true } });
      showToast?.('✓ Confidentiality agreement signed');
      reload?.();
    } catch (e) {
      showToast?.(errMsg(e, 'Could not save'));
    } finally {
      setSaving(false);
    }
  };

  const connected = codivia?.connected !== false;
  const linked = Boolean(codivia?.linked);
  const s = codivia?.summary || {};
  const gate = codivia?.gate || { charts: 50, accuracy: 90, worked: 0, avg: 0 };
  const recent = codivia?.recent || [];
  const depts = (codivia?.departments || []).filter((d) => d.worked > 0 || d.key);
  const certified = Boolean(codivia?.certified);
  const nda = Boolean(codivia?.nda);
  const gates = [
    [`${gate.charts} charts completed`, gate.worked >= gate.charts, `${gate.worked} of ${gate.charts}`],
    [`Accuracy ${gate.accuracy}% or more`, gate.worked > 0 && gate.avg >= gate.accuracy, gate.worked ? `${gate.avg}% average` : 'No charts yet'],
    ['Certification verified', certified, st?.certified || 'Not yet certified'],
    ['Confidentiality agreement signed', nda, nda ? 'Signed' : 'Not signed']
  ];
  const unlocked = gates.every((g) => g[1]);
  const tile = 'bg-white border border-slate-200/80 rounded-3xl p-4 shadow-[0_2px_16px_rgba(0,0,0,0.03)]';

  return (
    <div className="space-y-6 pb-12">
      <div className="bg-gradient-to-r from-[#1e1b4b] via-[#312e81] to-[#1e1b4b] rounded-3xl p-6 sm:p-7 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_8px_30px_rgba(30,27,75,0.2)]">
        <div>
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight">Codivia Live Chart Coding</h2>
          <p className="text-xs sm:text-sm text-indigo-200/90 mt-1 max-w-2xl">
            Code real-format, de-identified charts in Codivia. Your scores and audit feedback show here automatically.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="bg-white/10 border border-white/15 rounded-2xl px-4 py-2.5 text-right">
            <div className="text-[10px] uppercase font-bold text-indigo-200 tracking-wider">Accuracy</div>
            <div className="text-lg font-black text-emerald-300">{s.overallAvg || 0}%</div>
          </div>
          <a href={signInUrl} target="_blank" rel="noopener noreferrer"
            className="px-4 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-2 shadow-sm transition">
            <span>Open Codivia</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-[0_2px_16px_rgba(0,0,0,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            {accountErr ? <span className="text-rose-600 font-semibold">{accountErr}</span> : !account ? 'Loading your Codivia login…' : account.connected === false ? (
              <span>Sign in to Codivia with your Student Portal email and password.</span>
            ) : (
              <span>
                Sign in to Codivia with <b className="text-slate-900">{account.email}</b>
                {account.codiviaId ? <span className="text-slate-400"> · Codivia ID {account.codiviaId}</span> : null}
                {' '}and your Student Portal password.
              </span>
            )}
          </div>
        </div>
      </div>

      {!connected && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-4 text-xs font-semibold">
          Codivia is not connected yet. Your scores will appear here once the academy turns it on.
        </div>
      )}
      {connected && !loading && !linked && (
        <div className="bg-teal-50 border border-teal-200 text-teal-800 rounded-2xl p-4 text-xs font-semibold">
          Click “Open Codivia” and sign in to start. Your trainer gives you access to chart departments; scores show here after you submit charts.
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Charts completed</div><div className="text-2xl font-black text-slate-900 mt-1">{s.totalWorked || 0}</div></div>
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Average accuracy</div><div className="text-2xl font-black text-emerald-700 mt-1">{s.overallAvg || 0}%</div></div>
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Audited by auditor</div><div className="text-2xl font-black text-slate-900 mt-1">{s.audited || 0}</div></div>
        <div className={tile}><div className="text-[11px] text-slate-500 font-semibold">Departments started</div><div className="text-2xl font-black text-[#483ec7] mt-1">{s.started || 0}<span className="text-sm text-slate-400"> / {s.departments || 0}</span></div></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-7 shadow-[0_2px_16px_rgba(0,0,0,0.03)]">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 mb-2 flex-wrap">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><span className="text-lg">🩺</span>Recent charts</h3>
                <p className="text-xs text-slate-500 mt-0.5">Latest score per chart. Open a row to see missed codes and audit feedback.</p>
              </div>
              <button type="button" onClick={() => reload?.(true)} disabled={loading}
                className="text-xs font-bold text-[#0d9488] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50">
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
            {loading && !recent.length ? (
              <div className="py-8 text-center text-xs text-slate-400">Loading your Codivia scores…</div>
            ) : !recent.length ? (
              <div className="py-8 text-center text-xs text-slate-400">No charts submitted yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {recent.map((c, i) => (
                  <div key={`${c.chart}-${c.attempt}`} className="py-3">
                    <button type="button" onClick={() => setOpenIdx(openIdx === i ? null : i)} className="w-full flex items-center justify-between gap-3 text-left cursor-pointer">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-slate-900 truncate">{c.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {c.chart} · {c.dept}{c.difficulty ? ` · ${c.difficulty}` : ''} · {c.correct}/{c.total} codes · {when(c.at)}
                          {c.audited ? ' · Audited' : c.auditRequested ? ' · Audit requested' : ''}
                        </div>
                      </div>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${pillFor(c.accuracy)}`}>{c.accuracy}%</span>
                    </button>
                    {openIdx === i && (
                      <div className="mt-2.5 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-700 space-y-1.5">
                        {c.audited && <div><b>Auditor{c.auditorName ? ` (${c.auditorName})` : ''}:</b> {c.auditVerdict || 'Reviewed'}{c.autoAccuracy != null ? ` · automatic score ${c.autoAccuracy}%` : ''}</div>}
                        {c.auditFeedback && <div><b>Feedback:</b> {String(c.auditFeedback)}</div>}
                        {c.missed?.length > 0 && <div><b>Missed codes:</b> {c.missed.join(', ')}</div>}
                        {c.wrong?.length > 0 && <div><b>Wrong codes:</b> {c.wrong.map((w) => (Array.isArray(w) ? `${w[0]} → ${w[1]}` : String(w))).join(', ')}</div>}
                        {!c.audited && !c.missed?.length && !c.wrong?.length && <div>All codes matched the answer key.</div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {depts.length > 0 && (
            <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_16px_rgba(0,0,0,0.03)]">
              <h3 className="text-base font-bold text-slate-900 mb-3">Accuracy by department</h3>
              <div className="space-y-2.5">
                {depts.map((d) => (
                  <div key={d.key}>
                    <div className="flex justify-between text-xs"><span className="font-semibold text-slate-700">{d.name}</span><span className="text-slate-500">{d.worked} charts · {d.avg}%</span></div>
                    <div className="h-2 bg-slate-100 rounded-full mt-1 overflow-hidden"><div className="h-full bg-[#0d9488] rounded-full" style={{ width: `${Math.min(100, d.avg || 0)}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5">
          <div className="bg-gradient-to-br from-[#0e2a30] to-[#123a40] text-white rounded-3xl p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold">Earn while you learn</h3>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${unlocked ? 'bg-emerald-300 text-slate-950' : 'bg-amber-300 text-slate-950'}`}>
                {unlocked ? 'Unlocked' : 'Locked'}
              </span>
            </div>
            <div className="divide-y divide-white/10">
              {gates.map(([label, ok, detail]) => (
                <div key={label} className="py-2.5 flex items-start gap-3">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black flex-shrink-0 mt-0.5 ${ok ? 'bg-emerald-400 text-slate-950' : 'bg-white/15 text-white/70'}`}>
                    {ok ? '✓' : ''}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white">{label}</div>
                    <div className="text-[11px] text-teal-100/80">{detail}</div>
                  </div>
                </div>
              ))}
            </div>
            {!nda && (
              <button type="button" disabled={saving} onClick={signNda}
                className="w-full px-4 py-2.5 rounded-xl text-xs font-bold bg-[#0d9488] hover:bg-[#0f766e] text-white disabled:opacity-50 cursor-pointer transition">
                Sign confidentiality agreement
              </button>
            )}
            <p className="text-[11px] text-teal-100/75">
              Paid supervised work opens after every quality gate is met.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
