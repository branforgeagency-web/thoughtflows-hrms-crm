import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  FileText, 
  Send, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  ShieldCheck, 
  Edit3, 
  Eye, 
  User, 
  Calendar, 
  PhoneCall, 
  Target, 
  Award, 
  Building2, 
  RefreshCw,
  Play,
  LogOut,
  Sparkles
} from 'lucide-react';
import { getDailyClosures, reviewDailyClosure, getEodAuto, onDataUpdate } from '../services/api';
import { HrEodSheetView, withTotals } from './HrEodSheet';
import HrEodDashboardView from './HrEodDashboardView';
import { FeelingTag, feelingOf } from './EmojiRating';

export default function HrEodReportSection({
  currentUser,
  userName = '',
  branchName = '',
  todayKey = '',
  todayDisplay = '',
  attendanceRecord = null,
  sessionStatus = 'Not Started',
  workStartTimeFormatted = '',
  workEndTimeFormatted = '',
  workingDurationText = '',
  closureMetrics = null,
  computedDailyMetrics = null,
  customMetrics = null,
  setCustomMetrics = null,
  closureSubmitted = false,
  closureSubmittedAt = '',
  eodSummaryText = '',
  setEodSummaryText = null,
  onSubmitEod = null,
  onStartWorkClick = null,
  onCloseWorkClick = null,
  isElevatedUser = false, // may see the EODs of their team / branch
  canReview = false, // may mark them reviewed
  isBranchHead = false, // Branch Head / Business Lead: their EOD is the whole branch's report
  showToast = () => {}
}) {
  // One-line summary of a stored EOD (HR sheet or branch report)
  const eodLine = (sh) => (sh?.kind === 'branch'
    ? `Branch EOD · enquiries ${sh.production?.enquiries ?? 0} · production calls ${sh.production?.productionCalls ?? 0} · students admitted ${(sh.admissions || []).length} · fees ₹${(((sh.feeTotals?.newAmt) || 0) + ((sh.feeTotals?.oldAmt) || 0)).toLocaleString('en-IN')}`
    : `Calls ${sh?.calls?.totalCalls ?? 0} (valid ${sh?.calls?.validCalls ?? 0}) · Demo/walk-in ${sh?.demo?.total ?? 0} · Enquiries ${sh?.productionTotal ?? 0} · Fees ₹${(((sh?.feeTotals?.newAmt) || 0) + ((sh?.feeTotals?.oldAmt) || 0)).toLocaleString('en-IN')}`);
  const [submitting, setSubmitting] = useState(false);
  const [reviewMode, setReviewMode] = useState(false);
  const [editingMetric, setEditingMetric] = useState(null);

  // ---- Automatic EOD: built by the server from today's calls, leads, demos, fee
  // receipts, exam slots and requests — the HR does not type or edit anything ----
  const [sheet, setSheet] = useState(null);
  // "Other work" — the only part of the EOD the HR types (everything else is automatic)
  const [otherWork, setOtherWork] = useState(() => (/^Auto EOD/.test(eodSummaryText || '') ? '' : (eodSummaryText || '')));
  useEffect(() => {
    if (eodSummaryText && !/^Auto EOD/.test(eodSummaryText) && !otherWork) setOtherWork(eodSummaryText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eodSummaryText]);
  const [refreshingSheet, setRefreshingSheet] = useState(false);

  // ---- My past EOD reports (every HR sees their own history, month by month) ----
  const [historyMonth, setHistoryMonth] = useState(() => String(todayKey || '').slice(0, 7));
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [openReport, setOpenReport] = useState(null);
  useEffect(() => {
    if (!historyMonth) return;
    let alive = true;
    setLoadingHistory(true);
    getDailyClosures({ mine: 1, month: historyMonth })
      .then((rows) => { if (alive) setHistory(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (alive) setHistory([]); })
      .finally(() => { if (alive) setLoadingHistory(false); });
    return () => { alive = false; };
  }, [historyMonth, closureSubmitted, closureSubmittedAt]);
  const [sheetError, setSheetError] = useState('');
  const loadAutoSheet = async () => {
    setRefreshingSheet(true);
    try {
      setSheet(await getEodAuto({ date: todayKey, ...(isBranchHead ? { branch_eod: 1, branch: branchName } : {}) }));
      setSheetError('');
    } catch (e) {
      setSheetError(e?.response?.data?.error || 'Could not build today\'s EOD');
    } finally {
      setRefreshingSheet(false);
    }
  };
  useEffect(() => {
    if (!userName || !todayKey) return undefined;
    loadAutoSheet();
    // Live: rebuilt the moment a call / enquiry / demo / admission / fee is saved here,
    // and every 30 s (Branch Head: 45 s) for work saved by others on their own screens
    let pending = null;
    const off = onDataUpdate((entity) => {
      if (!['leads', 'students', 'demos', 'recordings', 'calls', 'closures', 'requests'].includes(entity)) return;
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => { pending = null; loadAutoSheet(); }, 800);
    });
    const t = setInterval(() => { if (typeof document === 'undefined' || !document.hidden) loadAutoSheet(); }, isBranchHead ? 45000 : 30000);
    return () => { clearInterval(t); off(); if (pending) clearTimeout(pending); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userName, todayKey]);


  // For HR Head / Admin / Leadership: switch between My EOD and Team EOD Submissions
  const [elevatedTab, setElevatedTab] = useState('my-eod'); // 'my-eod' | 'history' | 'team-submissions' (heads only)
  const [teamClosures, setTeamClosures] = useState([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [teamDate, setTeamDate] = useState('');
  const [teamError, setTeamError] = useState('');
  const teamDay = teamDate || todayKey;

  const loadTeamClosures = async () => {
    if (!isElevatedUser) return;
    setLoadingTeam(true);
    try {
      const data = await getDailyClosures({ date: teamDay });
      const me = String(userName || '').trim().toLowerCase();
      if (Array.isArray(data)) setTeamClosures(data.filter((c) => String(c.counselorName || '').trim().toLowerCase() !== me));
      setTeamError('');
    } catch (err) {
      console.warn('Failed to load team closures:', err);
      setTeamError(err?.response?.data?.error || 'Could not load the EODs. Press Refresh.');
    } finally {
      setLoadingTeam(false);
    }
  };

  useEffect(() => {
    if (isElevatedUser && teamDay) loadTeamClosures();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isElevatedUser, elevatedTab, teamDay]);

  const handleReviewTeamClosure = async (closureId) => {
    try {
      const updated = await reviewDailyClosure(closureId);
      setTeamClosures(prev => prev.map(c => ((c._id || c.id) === closureId ? updated : c)));
      showToast('✓ EOD report marked reviewed by HR Head');
    } catch (e) {
      showToast(e?.response?.data?.error || 'Could not mark the report reviewed');
    }
  };

  // HR EOD: calls are counted ONLY from today's uploaded call recordings — none uploaded, no EOD
  const recordingsToday = Number(sheet?.calls?.recordingsUploaded) || 0;
  const needsRecordings = !isBranchHead && Boolean(sheet) && sheet.kind !== 'branch' && recordingsToday === 0;

  const handleSubmit = async () => {
    if (needsRecordings) { showToast('⚠ Upload today\'s call recordings first — your EOD calls are counted from them.'); return; }
    setSubmitting(true);
    try {
      if (onSubmitEod) {
        // The server rebuilds the EOD from today's records when it is submitted
        const c = sheet?.calls || {};
        const note = otherWork.trim();
        const summary = note
          || `Auto EOD · Calls ${c.totalCalls || 0} (valid ${c.validCalls || 0}) · Demo/walk-in ${sheet?.demo?.total || 0} · Enquiries ${sheet?.productionTotal || 0}`;
        if (setEodSummaryText) setEodSummaryText(note);
        await onSubmitEod(summary, null, { otherWork: note });
        loadAutoSheet();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  // Word count & character count
  const wordCount = useMemo(() => {
    const trimmed = (eodSummaryText || '').trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [eodSummaryText]);

  const charCount = (eodSummaryText || '').length;

  // ---- Headline numbers from today's live EOD ----
  const inrFmt = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
  const kpis = useMemo(() => {
    if (!sheet) return [];
    if (sheet.kind === 'branch') {
      const p = sheet.production || {};
      return [
        { label: 'Total calls', value: p.totalCalls || 0, tone: 'indigo' },
        { label: 'Valid calls', value: p.validCalls || 0, tone: 'violet' },
        { label: 'Other calls', value: p.otherCalls || 0, tone: 'rose' },
        { label: 'Enquiries', value: p.enquiries || 0, tone: 'sky' },
        { label: 'Follow-ups', value: p.followUps || 0, tone: 'emerald' },
        { label: 'Students admitted today', value: (p.leadsOffline || 0) + (p.leadsOnline || 0), tone: 'emerald' },
        { label: 'Fees collected', value: inrFmt((sheet.feeTotals?.newAmt || 0) + (sheet.feeTotals?.oldAmt || 0)), tone: 'amber' },
        { label: 'EODs submitted', value: `${sheet.reportsSubmitted || 0}/${sheet.reportsExpected || 0}`, tone: 'rose' }
      ];
    }
    const t = withTotals(sheet);
    return [
      { label: 'Total calls', value: t.calls.totalCalls, tone: 'indigo' },
      { label: 'Valid calls', value: t.calls.validCalls, tone: 'violet' },
      { label: 'Demo / walk-in', value: t.demoTotal, tone: 'sky' },
      { label: 'Enquiries', value: t.productionTotal, tone: 'emerald' },
      { label: 'Fees collected', value: inrFmt(t.feeTotals.newAmt + t.feeTotals.oldAmt), tone: 'amber' },
      { label: 'Slots booked', value: (t.slots || []).length, tone: 'rose' }
    ];
  }, [sheet]);
  const KPI_TONE = {
    indigo: { text: 'text-indigo-600', bar: 'bg-indigo-500' },
    violet: { text: 'text-violet-600', bar: 'bg-violet-500' },
    sky: { text: 'text-sky-600', bar: 'bg-sky-500' },
    emerald: { text: 'text-emerald-600', bar: 'bg-emerald-500' },
    amber: { text: 'text-amber-600', bar: 'bg-amber-500' },
    rose: { text: 'text-rose-600', bar: 'bg-rose-500' }
  };
  // Report view: dashboard with charts (default) or the full tables
  const [reportView, setReportView] = useState(() => {
    try { return localStorage.getItem('tf_eod_report_view') || 'charts'; } catch (_) { return 'charts'; }
  });
  const pickReportView = (v) => { setReportView(v); try { localStorage.setItem('tf_eod_report_view', v); } catch (_) {} };
  const updatedAt = sheet?.generatedAt ? new Date(sheet.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
  const TABS = [
    { key: 'my-eod', label: "Today's EOD", icon: Sparkles },
    { key: 'history', label: 'Past reports', icon: Calendar },
    ...(isElevatedUser ? [{ key: 'team-submissions', label: `Team (${teamClosures.length})`, icon: User }] : [])
  ];

  return (
    <div className="w-full space-y-5 text-left">
      {/* ===== Hero header ===== */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-700 via-violet-600 to-fuchsia-600 text-white p-6 sm:p-7 shadow-lg shadow-indigo-900/10">
        <div className="pointer-events-none absolute -right-20 -top-24 w-72 h-72 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -left-10 -bottom-24 w-56 h-56 rounded-full bg-fuchsia-300/20 blur-2xl" />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap text-[11px] font-semibold text-indigo-100">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 ring-1 ring-white/20">
                <FileText className="w-3.5 h-3.5" /> End-of-Day Report
              </span>
              <span>{todayDisplay}</span>
              {updatedAt && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" /> Live · updated {updatedAt}
                </span>
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-2 truncate">
              {isBranchHead ? `${branchName || 'Branch'} · Branch EOD` : (userName ? `${userName}'s day` : 'My day')}
            </h2>
            <p className="text-sm text-indigo-100/90 mt-1 max-w-xl">
              {isBranchHead
                ? "Your branch HRs' and trainers' work today plus your own calls — built live, nothing to type except Other works."
                : 'Built live from your calls, enquiries, demos, admissions and fee receipts — nothing to type except Other work.'}
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-3 shrink-0">
            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ring-1 ${
              closureSubmitted ? 'bg-emerald-400/20 ring-emerald-200/50 text-emerald-50' : 'bg-amber-300/20 ring-amber-200/50 text-amber-50'
            }`}>
              {closureSubmitted ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
              {closureSubmitted ? `Submitted · ${closureSubmittedAt || 'today'}` : 'Not submitted yet'}
            </span>
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-white/10 ring-1 ring-white/15">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = elevatedTab === t.key;
                return (
                  <button key={t.key} type="button" onClick={() => setElevatedTab(t.key)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      active ? 'bg-white text-indigo-700 shadow-sm' : 'text-white/85 hover:bg-white/10'
                    }`}>
                    <Icon className="w-3.5 h-3.5" /> {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ELEVATED VIEW: Review Team Submissions */}
      {isElevatedUser && elevatedTab === 'team-submissions' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                HR Team EOD Submissions
              </h3>
              <p className="text-xs text-slate-500">
                End-of-Day reports of the HRs in your team or branch
              </p>
            </div>
            <div className="flex items-center gap-2">
            <input type="date" aria-label="EOD date" value={teamDay} max={todayKey} onChange={(e) => setTeamDate(e.target.value)} className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700" />
            <button
              onClick={loadTeamClosures}
              disabled={loadingTeam}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTeam ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            </div>
          </div>
          {teamError && <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-semibold text-rose-700">{teamError}</div>}

          {teamClosures.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-10 text-center space-y-2">
              <FileText className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="text-sm font-bold text-slate-700">{teamDay === todayKey ? 'No EOD reports submitted yet today' : 'No EOD reports for this day'}</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                When your HRs submit their EOD, it appears here.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {teamClosures.map((c, idx) => {
                const isAck = Boolean(c.reviewedAt);
                const timeLabel = c.submittedAt 
                  ? new Date(c.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : 'Today EOD';

                return (
                  <div
                    key={c._id || c.id || idx}
                    className="bg-white border border-slate-200/90 hover:border-indigo-300 rounded-2xl p-5 shadow-2xs transition-all space-y-4"
                  >
                    {/* Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-800 font-bold flex items-center justify-center text-sm">
                          {(c.counselorName || 'HR')[0]}
                        </div>
                        <div>
                          <div className="text-base font-extrabold text-slate-900 leading-tight flex items-center gap-2 flex-wrap">
                            {c.counselorName || 'HR Executive'} <FeelingTag feeling={feelingOf(c.mood)} prefix="Today: " />
                          </div>
                          <div className="text-xs text-slate-400 font-mono mt-0.5">
                            {c.branch || 'Branch not set'} &middot; Submitted at {timeLabel} &middot; Date: {c.date}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isAck ? (
                          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            Reviewed{c.reviewedBy ? ` by ${c.reviewedBy}` : ''}
                          </span>
                        ) : canReview && (
                          <button
                            onClick={() => handleReviewTeamClosure(c._id)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-1.5 rounded-full shadow-2xs transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Mark Reviewed</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Work Session Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/90 border border-slate-200/70 rounded-xl px-4 py-2.5 text-xs">
                      <div className="flex items-center gap-4 flex-wrap">
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <Clock className="w-3.5 h-3.5 text-indigo-600" />
                          <span className="font-medium text-slate-500">Work Session:</span>
                          <span className="font-bold text-slate-900">{c.workStartTime || 'Not Recorded'}</span>
                          <span className="text-slate-400">→</span>
                          <span className="font-bold text-slate-900">{c.workEndTime || (c.workSessionStatus === 'Completed' ? 'Completed' : 'In Progress')}</span>
                        </div>
                        {Boolean(c.workingHoursText || c.workingMinutes) && (
                          <div className="flex items-center gap-1.5 text-slate-700">
                            <span className="font-medium text-slate-500">Duration:</span>
                            <span className="font-extrabold text-indigo-700 bg-indigo-100/70 px-2 py-0.5 rounded-md font-mono">
                              {c.workingHoursText || `${Math.floor((c.workingMinutes || 0) / 60)}h ${(c.workingMinutes || 0) % 60}m`}
                            </span>
                          </div>
                        )}
                      </div>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                        c.workSessionStatus === 'Completed'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : c.workSessionStatus === 'In Progress'
                            ? 'bg-cyan-50 text-cyan-700 border-cyan-200 animate-pulse'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}>
                        {c.workSessionStatus || (c.workEndTime ? 'Completed' : 'In Progress')}
                      </span>
                    </div>

                    {/* HR Executive EOD sheet */}
                    {c.eodSheet && (
                      <details className="group rounded-xl border border-slate-200 bg-slate-50/60" open={teamClosures.length <= 3}>
                        <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-extrabold text-slate-800 flex items-center justify-between">
                          <span>{eodLine(c.eodSheet)}</span>
                          <span className="text-[11px] text-indigo-700 group-open:hidden">Show</span>
                        </summary>
                        <div className="p-3 pt-0"><HrEodSheetView sheet={c.eodSheet} /></div>
                      </details>
                    )}

                    {/* Detailed Summary */}
                    {!c.eodSheet && (c.summary || c.notes) && (
                      <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 text-xs space-y-1.5">
                        <div className="font-bold text-indigo-950 flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-indigo-700" />
                          <span>Detailed Work Completed Summary:</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed text-slate-800 bg-white/80 p-3 rounded-lg border border-indigo-100 font-sans">
                          {c.summary || c.notes}
                        </p>
                      </div>
                    )}

                    {/* CRM Metrics */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1 text-center">
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <div className="text-[10px] text-slate-500 font-semibold">Calls Made</div>
                        <div className="text-base font-black text-slate-900 mt-0.5">{c.callsMade || 0}</div>
                        <div className="text-[9px] text-indigo-600 font-medium">{c.connected || 0} conn</div>
                      </div>
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <div className="text-[10px] text-slate-500 font-semibold">Demos Booked</div>
                        <div className="text-base font-black text-amber-600 mt-0.5">{c.demosBooked || 0}</div>
                      </div>
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <div className="text-[10px] text-slate-500 font-semibold">Admissions</div>
                        <div className="text-base font-black text-emerald-600 mt-0.5">{c.admissions || 0}</div>
                      </div>
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 sm:col-span-2">
                        <div className="text-[10px] text-slate-500 font-semibold">Fees Collected</div>
                        <div className="text-base font-black text-purple-700 mt-0.5">₹{(c.feesCollected || 0).toLocaleString('en-IN')}</div>
                      </div>
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <div className="text-[10px] text-slate-500 font-semibold">Pending FUs</div>
                        <div className="text-base font-black text-rose-500 mt-0.5">{c.pendingFus || 0}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : elevatedTab === 'history' ? (
        /* MY PAST EOD REPORTS (every HR) */
        <>
          {/* 5. My past EOD reports */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">My past EOD reports</h3>
                <p className="text-xs text-slate-500 mt-0.5">Every report you submitted, with the full EOD sheet. Pick a month.</p>
              </div>
              <input type="month" value={historyMonth} max={String(todayKey || '').slice(0, 7)} onChange={(e) => setHistoryMonth(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700" />
            </div>
            {loadingHistory ? (
              <div className="py-6 text-center text-xs text-slate-400 font-semibold">Loading…</div>
            ) : !history.length ? (
              <div className="py-6 text-center text-xs text-slate-400 font-semibold">No EOD reports for this month.</div>
            ) : (
              <div className="space-y-2">
                {history.map((c) => {
                  const id = c._id || c.date;
                  const open = openReport === id;
                  const sh = c.eodSheet;
                  return (
                    <div key={id} className="rounded-2xl border border-slate-200 overflow-hidden">
                      <button type="button" onClick={() => setOpenReport(open ? null : id)}
                        className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/80 hover:bg-slate-100 text-left">
                        <div className="text-xs font-extrabold text-slate-900">
                          {new Date(`${c.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                          <span className="ml-2 font-semibold text-slate-500">
                            {sh ? eodLine(sh)
                              : `Calls ${c.callsMade || 0} · Demos ${c.demosBooked || 0} · Admissions ${c.admissions || 0}`}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-bold">
                          <FeelingTag feeling={feelingOf(c.mood)} />
                          {c.workingHoursText && <span className="text-indigo-700">{c.workingHoursText}</span>}
                          {c.reviewedAt
                            ? <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">Reviewed{c.reviewedBy ? ` · ${c.reviewedBy}` : ''}</span>
                            : <span className="text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">Submitted</span>}
                          <span className="text-indigo-700">{open ? 'Hide' : 'View'}</span>
                        </div>
                      </button>
                      {open && (
                        <div className="p-3 space-y-2">
                          {(c.workStartTime || c.workEndTime) && (
                            <div className="text-[11px] text-slate-500">Work session: <b className="text-slate-800">{c.workStartTime || '—'}</b> → <b className="text-slate-800">{c.workEndTime || '—'}</b></div>
                          )}
                          {sh ? <HrEodSheetView sheet={sh} /> : (
                            <p className="text-xs whitespace-pre-wrap text-slate-800 bg-slate-50 border border-slate-200 rounded-xl p-3">{c.summary || c.notes || '—'}</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        /* STANDARD VIEW: today's live EOD */
        <>
          {/* Call recordings are required for the EOD */}
          {!isBranchHead && sheet && sheet.kind !== 'branch' && (
            <div className={`rounded-2xl border px-4 py-3 flex items-start gap-3 ${needsRecordings ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'}`}>
              {needsRecordings
                ? <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                : <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />}
              <div className="text-xs leading-relaxed">
                <div className={`font-extrabold text-sm ${needsRecordings ? 'text-rose-700' : 'text-emerald-800'}`}>
                  {needsRecordings
                    ? 'You must upload your today\'s call recordings to submit the EOD'
                    : `${recordingsToday} call recording${recordingsToday === 1 ? '' : 's'} uploaded today`}
                </div>
                <div className={needsRecordings ? 'text-rose-700/90' : 'text-emerald-800/80'}>
                  Calls in your EOD are counted only from the call recordings you upload today: every recording = 1 call,
                  connected calls = valid calls (after AI analysis), the same student again = repeat call. Upload all of today&apos;s recordings before you submit.
                </div>
              </div>
            </div>
          )}

          {/* Headline numbers */}
          <div className={`grid grid-cols-2 sm:grid-cols-3 gap-3 ${sheet?.kind === 'branch' ? 'xl:grid-cols-4' : 'xl:grid-cols-6'}`}>
            {(kpis.length ? kpis : Array.from({ length: 6 }, (_, i) => ({ label: '—', value: '…', tone: 'indigo', key: i }))).map((k, i) => {
              const tone = KPI_TONE[k.tone] || KPI_TONE.indigo;
              return (
                <div key={k.label + i} className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className={`text-[10.5px] font-bold uppercase tracking-wider ${tone.text}`}>{k.label}</div>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1.5 font-mono tracking-tight">{k.value}</div>
                  <div className={`mt-3 h-1 w-10 rounded-full ${tone.bar}`} />
                </div>
              );
            })}
          </div>

          <div className="grid gap-5 xl:grid-cols-3 items-start">
            {/* ---- Report (left) ---- */}
            <div className="xl:col-span-2 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{isBranchHead ? 'Branch report' : 'Today\'s report'}</h3>
                  <p className="text-xs text-slate-500">Read-only · updates by itself as work is saved</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center p-1 rounded-xl bg-slate-100 text-xs font-bold">
                    {[['charts', 'Charts'], ['table', 'Table']].map(([k, label]) => (
                      <button key={k} type="button" onClick={() => pickReportView(k)}
                        className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${reportView === k ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={loadAutoSheet} disabled={refreshingSheet}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 shadow-sm">
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingSheet ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                </div>
              </div>
              {sheetError && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-semibold text-rose-700">{sheetError}</div>}
              {!sheet ? (
                <div className="rounded-2xl bg-white border border-dashed border-slate-300 py-16 text-center text-xs text-slate-400 font-semibold">
                  <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-indigo-400" />
                  Building today&apos;s EOD from your work…
                </div>
              ) : reportView === 'charts' ? (
                <HrEodDashboardView sheet={sheet} />
              ) : (
                <HrEodSheetView sheet={sheet} hideOtherWork />
              )}
            </div>

            {/* ---- Side column (right) ---- */}
            <aside className="space-y-4 xl:sticky xl:top-4">
              {/* Work session */}
              <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Clock className="w-4 h-4 text-indigo-600" /> Work session</h3>
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold ${
                    sessionStatus === 'Completed' ? 'bg-emerald-50 text-emerald-700' : sessionStatus === 'In Progress' ? 'bg-indigo-50 text-indigo-700' : 'bg-amber-50 text-amber-700'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${sessionStatus === 'Completed' ? 'bg-emerald-500' : sessionStatus === 'In Progress' ? 'bg-indigo-500 animate-pulse' : 'bg-amber-400'}`} />
                    {sessionStatus}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Started</div>
                    <div className="text-sm font-extrabold text-slate-900 font-mono mt-0.5">{workStartTimeFormatted || '—'}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 px-3 py-2.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Closed</div>
                    <div className="text-sm font-extrabold text-slate-900 font-mono mt-0.5">{workEndTimeFormatted || (sessionStatus === 'In Progress' ? 'Working…' : '—')}</div>
                  </div>
                </div>
                <div className="rounded-xl bg-gradient-to-r from-indigo-50 to-violet-50 px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-700">{sessionStatus === 'In Progress' ? 'Working (live)' : 'Working hours'}</span>
                  <span className="text-base font-extrabold text-indigo-800 font-mono">{workingDurationText || '0 hrs 0 mins'}</span>
                </div>
                {sessionStatus === 'Not Started' && onStartWorkClick && (
                  <button type="button" onClick={onStartWorkClick}
                    className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 cursor-pointer">
                    <Play className="w-3.5 h-3.5 fill-white stroke-none" /> Start work
                  </button>
                )}
                {sessionStatus === 'In Progress' && onCloseWorkClick && (
                  <button type="button" onClick={onCloseWorkClick}
                    className="w-full py-2.5 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 cursor-pointer">
                    <LogOut className="w-3.5 h-3.5" /> Close work
                  </button>
                )}
                {sessionStatus === 'Completed' && (
                  <div className="text-center text-xs font-bold text-emerald-700 bg-emerald-50 rounded-xl py-2">✓ Shift completed for today</div>
                )}
              </div>

              {/* Other work — written by the HR */}
              <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Edit3 className="w-4 h-4 text-violet-600" /> {isBranchHead ? 'Other works' : 'Other work'}</h3>
                  <span className="text-[10.5px] font-semibold text-slate-400">{otherWork.length}/5000</span>
                </div>
                <textarea value={otherWork} onChange={(e) => setOtherWork(e.target.value)} rows={6} maxLength={5000}
                  placeholder="Meetings, college coordination, social media, admin work…"
                  className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-violet-400 focus:ring-4 focus:ring-violet-100 p-3 text-xs sm:text-sm outline-none leading-relaxed transition-all" />
                <p className="text-[11px] text-slate-400">The only part you write — everything else is counted from the app.</p>
              </div>

              {/* Submit */}
              <div className="rounded-2xl bg-slate-900 text-white p-5 shadow-lg space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className={`w-5 h-5 ${closureSubmitted ? 'text-emerald-400' : 'text-indigo-300'}`} />
                  <h4 className="text-sm font-bold">{closureSubmitted ? 'EOD submitted' : 'Ready to submit?'}</h4>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {closureSubmitted
                    ? `Sent at ${closureSubmittedAt}. Re-submit before closing work to send the latest numbers.`
                    : `Your EOD${isBranchHead ? '' : ' and shift timings'} go to the ${isBranchHead ? 'HR Head' : 'HR Head, your Branch Head and your Team Lead'}.`}
                </p>
                {needsRecordings && (
                  <p className="text-[11px] font-bold text-rose-300">Upload today&apos;s call recordings to unlock Submit EOD.</p>
                )}
                <button type="button" onClick={handleSubmit} disabled={submitting || needsRecordings}
                  className={`w-full py-3 rounded-xl font-bold text-xs transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2 disabled:opacity-70 ${
                    closureSubmitted ? 'bg-emerald-500 hover:bg-emerald-400 text-white' : 'bg-gradient-to-r from-indigo-500 to-violet-500 hover:from-indigo-400 hover:to-violet-400 text-white'
                  }`}>
                  {submitting
                    ? <><span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" /> Submitting…</>
                    : <><Send className="w-4 h-4" /> {closureSubmitted ? 'Update & re-submit' : 'Submit EOD'}</>}
                </button>
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
