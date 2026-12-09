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
import { HrEodSheetView } from './HrEodSheet';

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
  isElevatedUser = false,
  isBranchHead = false, // Branch Head / Business Lead: their EOD is the whole branch's report
  showToast = () => {}
}) {
  // One-line summary of a stored EOD (HR sheet or branch report)
  const eodLine = (sh) => (sh?.kind === 'branch'
    ? `Branch EOD · enquiries ${sh.production?.enquiries ?? 0} · production calls ${sh.production?.productionCalls ?? 0} · admissions ${(sh.admissions || []).length} · fees ₹${(((sh.feeTotals?.newAmt) || 0) + ((sh.feeTotals?.oldAmt) || 0)).toLocaleString('en-IN')}`
    : `Calls ${sh?.calls?.totalCalls ?? 0} (valid ${sh?.calls?.validCalls ?? 0}) · Demo/walk-in ${sh?.demo?.total ?? 0} · Leads ${sh?.productionTotal ?? 0} · Fees ₹${(((sh?.feeTotals?.newAmt) || 0) + ((sh?.feeTotals?.oldAmt) || 0)).toLocaleString('en-IN')}`);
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

  const loadTeamClosures = async () => {
    if (!isElevatedUser) return;
    setLoadingTeam(true);
    try {
      const data = await getDailyClosures({ date: todayKey });
      if (Array.isArray(data)) {
        setTeamClosures(data);
      }
    } catch (err) {
      console.warn('Failed to load team closures:', err);
    } finally {
      setLoadingTeam(false);
    }
  };

  useEffect(() => {
    if (isElevatedUser && elevatedTab === 'team-submissions') {
      loadTeamClosures();
    }
  }, [isElevatedUser, elevatedTab, todayKey]);

  const handleReviewTeamClosure = async (closureId) => {
    try {
      const updated = await reviewDailyClosure(closureId);
      setTeamClosures(prev => prev.map(c => ((c._id || c.id) === closureId ? updated : c)));
      showToast('✓ EOD report marked reviewed by HR Head');
    } catch (e) {
      showToast(e?.response?.data?.error || 'Could not mark the report reviewed');
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      if (onSubmitEod) {
        // The server rebuilds the EOD from today's records when it is submitted
        const c = sheet?.calls || {};
        const note = otherWork.trim();
        const summary = note
          || `Auto EOD · Calls ${c.totalCalls || 0} (valid ${c.validCalls || 0}) · Demo/walk-in ${sheet?.demo?.total || 0} · Leads ${sheet?.productionTotal || 0}`;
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

  return (
    <div className="w-full space-y-6 text-left">
      {/* Top Banner / Header */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-7 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#0e6977]/10 text-[#0e6977] border border-[#0e6977]/20 flex items-center justify-center flex-shrink-0 shadow-2xs">
              <FileText className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0e6977] bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-full">
                  Official End-of-Day
                </span>
                <span className="text-xs font-mono text-slate-400 font-semibold">
                  {todayDisplay} ({todayKey})
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight mt-1">
                HR Daily EOD Report &amp; Work Session
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Record your work summary and submit directly to the <strong>HR Head</strong> for review.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(
              <div className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-bold border border-slate-200">
                <button
                  type="button"
                  onClick={() => setElevatedTab('my-eod')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    elevatedTab === 'my-eod' ? 'bg-white text-[#0e6977] shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  📝 Today&apos;s EOD
                </button>
                <button
                  type="button"
                  onClick={() => setElevatedTab('history')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    elevatedTab === 'history' ? 'bg-white text-[#0e6977] shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  📂 My Past Reports
                </button>
                {isElevatedUser && <button
                  type="button"
                  onClick={() => setElevatedTab('team-submissions')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    elevatedTab === 'team-submissions' ? 'bg-white text-[#0e6977] shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  👥 Team Submissions ({teamClosures.length})
                </button>}
              </div>
            )}

            {closureSubmitted ? (
              <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-300/80 px-3.5 py-2 rounded-2xl text-xs font-bold text-emerald-800 shadow-2xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>Submitted to HR Head ({closureSubmittedAt || 'Today'})</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-amber-50 border border-amber-300/80 px-3.5 py-2 rounded-2xl text-xs font-bold text-amber-800 shadow-2xs">
                <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                <span>Pending EOD Submission</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ELEVATED VIEW: Review Team Submissions */}
      {isElevatedUser && elevatedTab === 'team-submissions' ? (
        <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-7 shadow-xs space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                HR Team EOD Submissions
              </h3>
              <p className="text-xs text-slate-500">
                Live End-of-Day reports submitted by HR counsellors and executives to the Head of HR
              </p>
            </div>
            <button
              onClick={loadTeamClosures}
              disabled={loadingTeam}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTeam ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {teamClosures.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-10 text-center space-y-2">
              <FileText className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="text-sm font-bold text-slate-700">No EOD Reports Submitted Yet Today</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                When HR team members click &ldquo;Submit EOD to HR Head&rdquo;, their reports and work session info will appear here.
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
                    className="bg-white border border-slate-200/90 hover:border-teal-300 rounded-2xl p-5 shadow-2xs transition-all space-y-4"
                  >
                    {/* Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-teal-100 text-teal-800 font-bold flex items-center justify-center text-sm">
                          {(c.counselorName || 'HR')[0]}
                        </div>
                        <div>
                          <div className="text-base font-extrabold text-slate-900 leading-tight">
                            {c.counselorName || 'HR Executive'}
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
                        ) : (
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
                          <Clock className="w-3.5 h-3.5 text-teal-600" />
                          <span className="font-medium text-slate-500">Work Session:</span>
                          <span className="font-bold text-slate-900">{c.workStartTime || 'Not Recorded'}</span>
                          <span className="text-slate-400">→</span>
                          <span className="font-bold text-slate-900">{c.workEndTime || (c.workSessionStatus === 'Completed' ? 'Completed' : 'In Progress')}</span>
                        </div>
                        {Boolean(c.workingHoursText || c.workingMinutes) && (
                          <div className="flex items-center gap-1.5 text-slate-700">
                            <span className="font-medium text-slate-500">Duration:</span>
                            <span className="font-extrabold text-[#0e6977] bg-teal-100/70 px-2 py-0.5 rounded-md font-mono">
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
                          <span className="text-[11px] text-teal-700 group-open:hidden">Show</span>
                        </summary>
                        <div className="p-3 pt-0"><HrEodSheetView sheet={c.eodSheet} /></div>
                      </details>
                    )}

                    {/* Detailed Summary */}
                    {!c.eodSheet && (c.summary || c.notes) && (
                      <div className="bg-teal-50/50 border border-teal-100 rounded-xl p-4 text-xs space-y-1.5">
                        <div className="font-bold text-teal-950 flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-teal-700" />
                          <span>Detailed Work Completed Summary:</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed text-slate-800 bg-white/80 p-3 rounded-lg border border-teal-100 font-sans">
                          {c.summary || c.notes}
                        </p>
                      </div>
                    )}

                    {/* CRM Metrics */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1 text-center">
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <div className="text-[10px] text-slate-500 font-semibold">Calls Made</div>
                        <div className="text-base font-black text-slate-900 mt-0.5">{c.callsMade || 0}</div>
                        <div className="text-[9px] text-teal-600 font-medium">{c.connected || 0} conn</div>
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
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-7 shadow-xs space-y-4">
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
                          {c.workingHoursText && <span className="text-teal-700">{c.workingHoursText}</span>}
                          {c.reviewedAt
                            ? <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">Reviewed{c.reviewedBy ? ` · ${c.reviewedBy}` : ''}</span>
                            : <span className="text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">Submitted</span>}
                          <span className="text-teal-700">{open ? 'Hide' : 'View'}</span>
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
        /* STANDARD VIEW: My EOD Report Form & Work Session Card */
        <>
          {/* 1. Official Work Session Information Card */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-[#0e6977]" />
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  Today&apos;s Work Session &amp; Attendance Details
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 font-medium">Session Status:</span>
                <span className={`px-3 py-1 rounded-full text-xs font-extrabold uppercase border flex items-center gap-1.5 ${
                  sessionStatus === 'Completed'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : sessionStatus === 'In Progress'
                      ? 'bg-teal-50 text-teal-800 border-teal-300 ring-2 ring-teal-200/60'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}>
                  <span className={`w-2 h-2 rounded-full ${
                    sessionStatus === 'Completed' ? 'bg-emerald-500' : sessionStatus === 'In Progress' ? 'bg-teal-500 animate-ping' : 'bg-amber-400'
                  }`} />
                  {sessionStatus}
                </span>
              </div>
            </div>

            {/* 4 Detail Metric Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {/* Card 1: Work Start Time */}
              <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 text-center">
                <div className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider">
                  Work Start Time
                </div>
                <div className="text-lg sm:text-xl font-black text-slate-900 mt-1 font-mono">
                  {workStartTimeFormatted || 'Not Started'}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Confirmed Check-in
                </div>
              </div>

              {/* Card 2: Work End Time */}
              <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 text-center">
                <div className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider">
                  Work End Time
                </div>
                <div className={`text-lg sm:text-xl font-black mt-1 font-mono ${
                  workEndTimeFormatted ? 'text-slate-900' : sessionStatus === 'In Progress' ? 'text-teal-600' : 'text-slate-400'
                }`}>
                  {workEndTimeFormatted || (sessionStatus === 'In Progress' ? 'In Progress' : '--:--')}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Confirmed Logout
                </div>
              </div>

              {/* Card 3: Total Working Hours & Minutes */}
              <div className="bg-teal-50/60 border border-teal-200/80 rounded-2xl p-4 text-center">
                <div className="text-[10.5px] font-extrabold text-[#0e6977] uppercase tracking-wider">
                  Working Hours
                </div>
                <div className="text-lg sm:text-xl font-black text-[#0e6977] mt-1 font-mono">
                  {workingDurationText || '0 hrs 0 mins'}
                </div>
                <div className="text-[10px] text-teal-600 mt-0.5 font-medium">
                  {sessionStatus === 'In Progress' ? 'Live duration' : 'Total duration'}
                </div>
              </div>

              {/* Card 4: Quick Action */}
              <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3 flex flex-col justify-center items-center gap-2">
                {sessionStatus === 'Not Started' && onStartWorkClick && (
                  <button
                    type="button"
                    onClick={onStartWorkClick}
                    className="w-full py-2.5 rounded-xl bg-[#0e6977] hover:bg-[#0a4f5a] text-white text-xs font-bold shadow-xs active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-white stroke-none" />
                    <span>Start Work</span>
                  </button>
                )}
                {sessionStatus === 'In Progress' && onCloseWorkClick && (
                  <button
                    type="button"
                    onClick={onCloseWorkClick}
                    className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Close Work</span>
                  </button>
                )}
                {sessionStatus === 'Completed' && (
                  <div className="text-center">
                    <span className="text-xs font-bold text-emerald-700 bg-emerald-100/70 px-3 py-1 rounded-full">
                      ✓ Work Closed
                    </span>
                    <p className="text-[10px] text-slate-400 mt-1">Shift completed for today</p>
                  </div>
                )}
              </div>
            </div>

            <p className="text-[11px] text-slate-500 italic pl-1">
              * Working hours are automatically calculated strictly between confirmed <strong>Start Work</strong> and <strong>Close Work</strong> timestamps.
            </p>
          </div>

          {/* 2. HR Executive EOD — automatic, read-only */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-7 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">{isBranchHead ? `Branch EOD${branchName ? ` · ${branchName}` : ''}` : 'HR Executive EOD'}</h3>
                  <span className="text-[10px] font-extrabold uppercase text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">Auto · no editing</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {todayDisplay} · {userName}{branchName ? ` · ${branchName}` : ''} — {isBranchHead ? 'made from your branch HRs\' and trainers\' work today, plus your own calls.' : 'made from your calls, leads, demos, fee receipts and requests today.'}
                </p>
              </div>
              <button type="button" onClick={loadAutoSheet} disabled={refreshingSheet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingSheet ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
            {sheetError && <div className="text-xs font-semibold text-rose-700">{sheetError}</div>}
            {!sheet ? (
              <div className="py-10 text-center text-xs text-slate-400 font-semibold">Building today&apos;s EOD from your work…</div>
            ) : (
              <HrEodSheetView sheet={sheet} hideOtherWork />
            )}

            {/* Other work — written by the HR */}
            <div className="rounded-2xl border border-slate-300 overflow-hidden">
              <div className="px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-center bg-yellow-300 text-slate-900">{isBranchHead ? 'Other works' : 'Other work'} · write your own</div>
              <textarea value={otherWork} onChange={(e) => setOtherWork(e.target.value)} rows={5} maxLength={5000}
                placeholder="Describe any other work you did today (meetings, college coordination, social media, admin work…)"
                className="w-full p-3 text-xs sm:text-sm outline-none bg-white leading-relaxed" />
            </div>
          </div>

          {/* 4. Submission Bar to HR Head */}
          <div className="bg-gradient-to-r from-teal-900 via-[#0e6977] to-teal-950 text-white rounded-3xl p-5 sm:p-6 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-teal-300" />
                <h4 className="text-base font-extrabold text-white">
                  {closureSubmitted ? 'EOD Report Submitted' : 'Ready to Submit to HR Head?'}
                </h4>
              </div>
              <p className="text-xs text-teal-100/80 max-w-lg leading-relaxed">
                {closureSubmitted 
                  ? `Report delivered to the HR Head on ${closureSubmittedAt}. Re-submit before closing work to send the latest numbers.`
                  : 'Your automatic EOD (calls, leads, demos, fees, exam slots, requests) and shift timings go to the HR Head for daily review.'}
              </p>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className={`px-6 py-3 rounded-2xl font-extrabold text-xs shadow-md transition-all active:scale-[0.98] cursor-pointer flex items-center gap-2 ${
                  closureSubmitted 
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white ring-2 ring-emerald-400/40' 
                    : 'bg-white hover:bg-teal-50 text-[#073734]'
                }`}
              >
                {submitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-teal-900 border-t-transparent rounded-full animate-spin" />
                    <span>Submitting EOD...</span>
          
        </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>{closureSubmitted ? 'Update & Re-Submit to HR Head' : 'Submit EOD to HR Head'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
