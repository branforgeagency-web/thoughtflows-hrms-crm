import { lazyPart } from '../utils/lazyPart';
import React, { useState, useEffect, useMemo } from 'react';
import useFileToken from '../hooks/useFileToken';
import {
  PhoneCall,
  Search,
  Filter,
  Download,
  Trash2,
  Play,
  Pause,
  Clock,
  Calendar,
  User,
  Sparkles,
  RefreshCw,
  Volume2,
  AlertCircle,
  Smartphone,
  UploadCloud,
  Loader2,
  HardDrive,
  Pencil,
  X
} from 'lucide-react';
import { getRecordings, deleteRecording, onDataUpdate, recordingUrl, downloadRecordingAudio, syncEdesyRecordings, getStudents, getLeads, analyseRecordingAi, reattachRecordingAudio, checkRecordingStorage, updateRecordingContact } from '../services/api';
import { uploadRecordingFile } from '../services/amplifyStorage';
import CallAiReportModal, { AiScoreBadge } from './CallAiReportModal';
import CallQualityReport from './CallQualityReport';
import CallAuditModal, { AuditBadge } from './CallAuditModal';
import RecordingAudio from './RecordingAudio';
import PhoneRecordingSync from './PhoneRecordingSync';
import { CALL_CATEGORY_OPTIONS, CALL_CATEGORY, recordingCategory, categoryByAi } from '../utils/callCategories';
import PaginationBar from './PaginationBar';

// Downloaded when first opened (and in the background once the page is idle)
const UploadStudentRecordingModal = lazyPart(() => import('./UploadStudentRecordingModal'), { modal: true });

// Every word of the shorter name is a word of the longer one ("Poojitha" / "Kota Poojitha").
// Parts of a word do not count: "Sindhu" is not "Sindhuja".
const sharesWholeName = (a, b) => {
  const words = (v) => String(v || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const [x, y] = [words(a), words(b)];
  if (!x.length || !y.length) return false;
  if (x.join('') === y.join('')) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w) => long.includes(w));
};

export default function HrCallRecordingsTable({ currentUser, students = [], allStudents = [], leads = [], viewAll = false, scopeNames = null, aiReportMode = 'team' }) {
  useFileToken(); // keeps file links (downloads / audio) signed with a fresh short-lived token
  const [recordings, setRecordings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [pageLimit, setPageLimit] = useState(10);
  const pageRef = React.useRef({ page: 1, limit: 10 });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOutcomeFilter, setSelectedOutcomeFilter] = useState('ALL');
  // Call type filter (New enquiry / Follow-up / Fees collection …) — applied on the server
  const [categoryFilter, setCategoryFilter] = useState('');
  const categoryRef = React.useRef('');
  const [toastMsg, setToastMsg] = useState(null);
  const [internalStudents, setInternalStudents] = useState([]);
  const [internalLeads, setInternalLeads] = useState([]);
  const [downloadingId, setDownloadingId] = useState(null);
  // Manual audit by Team Lead / Branch Head / Business Lead
  const [auditRec, setAuditRec] = useState(null);
  const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const isLeaderDesk = aiReportMode === 'team';
  // AI call analysis
  const [aiReportId, setAiReportId] = useState(null);
  // Edit the student name / phone number on a recording
  const [editRec, setEditRec] = useState(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [editError, setEditError] = useState('');
  const openEdit = (rec) => {
    setEditRec(rec);
    setEditName(rec.leadName && !/unknown/i.test(rec.leadName) ? rec.leadName : '');
    setEditPhone(/^\d{10,13}$/.test(String(rec.leadPhone || '').replace(/\D/g, '')) ? String(rec.leadPhone).replace(/\D/g, '').slice(-10) : '');
    setEditError('');
  };
  const saveContact = async () => {
    const digits = editPhone.replace(/\D/g, '');
    if (!editName.trim() && !digits) { setEditError('Enter the student name or phone number.'); return; }
    if (digits && digits.length !== 10) { setEditError('Phone number should have 10 digits.'); return; }
    setSavingContact(true);
    setEditError('');
    try {
      const res = await updateRecordingContact(editRec._id, { leadName: editName.trim(), leadPhone: digits });
      setRecordings((prev) => prev.map((r) => (r._id === editRec._id ? { ...r, ...res.recording } : r)));
      showToast(res.lead ? `Saved — linked to lead ${res.lead.fullName || ''}` : 'Saved');
      setEditRec(null);
    } catch (err) {
      setEditError(err?.response?.data?.error || err.message || 'Could not save');
    } finally {
      setSavingContact(false);
    }
  };
  const [analysingId, setAnalysingId] = useState(null);
  const runAnalysis = async (rec) => {
    setAnalysingId(rec._id);
    try {
      const res = await analyseRecordingAi(rec._id);
      setRecordings((prev) => prev.map((r) => (r._id === rec._id ? { ...r, ai: res.ai } : r)));
      setAiReportId(rec._id);
    } catch (err) {
      const data = err?.response?.data || {};
      if (data.processing || data.busy) {
        // Still running (or queued because Google is busy): show it and check again shortly
        setRecordings((prev) => prev.map((r) => (r._id === rec._id ? { ...r, ai: { ...(r.ai || {}), status: data.processing ? 'processing' : 'pending', error: data.busy ? 'busy' : '' } } : r)));
        showToast(data.error);
        setTimeout(() => loadRecordings(), 45000);
      } else {
        showToast('AI analysis failed: ' + (data.error || err.message));
      }
    } finally {
      setAnalysingId(null);
    }
  };

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  // Audio file missing in storage → "Upload again" attaches a new file to the same recording
  const [missingIds, setMissingIds] = useState([]); // seen failing to play here
  const [reuploadingId, setReuploadingId] = useState(null);
  const isFileMissing = (rec) => Boolean(rec.storageMissing) || missingIds.includes(rec._id) || (!rec.audioUrl && !rec.storageKey);
  const reupload = (rec) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*,.m4a,.mp3,.amr,.aac,.wav,.ogg,.opus,.3gp,.webm,.mp4';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setReuploadingId(rec._id);
      try {
        const up = await uploadRecordingFile(file, 'reupload');
        const saved = await reattachRecordingAudio(rec._id, { storageKey: up.storageKey, storageUrl: up.storageUrl, fileName: file.name });
        setRecordings((prev) => prev.map((r) => (r._id === rec._id ? { ...r, ...saved } : r)));
        setMissingIds((ids) => ids.filter((x) => x !== rec._id));
        showToast('✓ Recording uploaded again — AI analysis will run on the new audio');
      } catch (err) {
        showToast(`Could not upload: ${err.response?.data?.error || err.message}`);
      } finally {
        setReuploadingId(null);
      }
    };
    input.click();
  };
  // Admin / HR leaders: scan every recording's file in storage and flag the missing ones
  const [storageCheck, setStorageCheck] = useState(null); // { checked, missing, running }
  const runStorageCheck = async () => {
    let before = null; let checked = 0; let missing = 0;
    setStorageCheck({ checked: 0, missing: 0, running: true });
    try {
      for (let i = 0; i < 200; i++) {
        const r = await checkRecordingStorage({ before, limit: 100 });
        checked += r.checked; missing += r.missing; before = r.before;
        setStorageCheck({ checked, missing, running: true });
        if (r.done || !r.before) break;
      }
      setStorageCheck({ checked, missing, running: false });
      showToast(missing ? `${missing} of ${checked} recordings have no audio file — marked "File missing"` : `✓ All ${checked} recordings have their audio file`);
      loadRecordings();
    } catch (err) {
      setStorageCheck(null);
      showToast(`Storage check failed: ${err.response?.data?.error || err.message}`);
    }
  };

  const [showPhoneSync, setShowPhoneSync] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);

  // The upload form no longer needs a student / lead list (name + mobile are typed in)

  const activeStudents = (students && students.length > 0) ? students : (allStudents && allStudents.length > 0 ? allStudents : internalStudents);
  const activeLeads = (leads && leads.length > 0) ? leads : internalLeads;

  // While calls on this page are waiting for / under AI analysis, quietly refresh
  // just their AI results every 20s (no table reload / flicker)
  const aiWaiting = recordings.some((r) => {
    const st = r.ai?.status;
    if (st === 'processing' || st === 'pending') return true;
    return !st && (r.audioUrl || r.storageKey) && Date.now() - new Date(r.createdAt || 0).getTime() < 24 * 3600 * 1000;
  });
  useEffect(() => {
    if (!aiWaiting) return undefined;
    const t = setInterval(async () => {
      try {
        const data = await getRecordings({ page, limit: pageLimit });
        const list = Array.isArray(data) ? data : (data?.recordings || []);
        const byId = new Map(list.map((r) => [r._id, r]));
        setRecordings((prev) => prev.map((r) => (byId.has(r._id) ? { ...r, ai: byId.get(r._id).ai } : r)));
      } catch (_) { /* next tick */ }
    }, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiWaiting, page, pageLimit]);

  // Server totals for every recording in scope (the list itself is one page)
  const [serverStats, setServerStats] = useState(null);
  const loadRecordings = async (targetPage = page, targetLimit = pageLimit) => {
    try {
      setLoading(true);
      const data = await getRecordings({ page: targetPage, limit: targetLimit, ...(categoryRef.current ? { category: categoryRef.current } : {}) });
      if (Array.isArray(data)) {
        setRecordings(data);
        setTotalCount(data.length);
        setTotalPages(1);
      } else if (data && Array.isArray(data.recordings)) {
        setRecordings(data.recordings);
        setTotalCount(data.totalCount ?? data.recordings.length);
        setTotalPages(data.totalPages || 1);
        setServerStats(data.stats || null);
      } else {
        setRecordings([]);
      }
      setLoading(false);
    } catch (err) {
      console.error('Error fetching call recordings:', err);
      setLoading(false);
    }
  };

  useEffect(() => {
    pageRef.current = { page, limit: pageLimit };
    categoryRef.current = categoryFilter;
    loadRecordings(page, pageLimit);
  }, [page, pageLimit, categoryFilter]);
  useEffect(() => {
    const unsub = onDataUpdate((entity) => {
      if (entity === 'recordings' || entity === 'leads') {
        loadRecordings(pageRef.current.page, pageRef.current.limit);
      }
    });
    return unsub;
  }, []);

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Are you sure you want to delete the call recording for ${name}?`)) {
      return;
    }
    try {
      await deleteRecording(id);
      setRecordings(prev => prev.filter(r => r._id !== id));
      showToast('✓ Call recording deleted');
    } catch (err) {
      console.error('Failed to delete recording:', err);
      showToast('Could not delete recording');
    }
  };

  // Filter recordings
  const filteredRecordings = useMemo(() => {
    const isElevated = viewAll || currentUser?.role === 'Super Admin' ||
      currentUser?.role === 'Admin' ||
      currentUser?.department === 'admin' ||
      currentUser?.department === 'leadership';
    const myName = (currentUser?.name || '').trim().toLowerCase();

    return recordings.filter(rec => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch = !q ||
        (rec.leadName || '').toLowerCase().includes(q) ||
        (rec.leadPhone || '').includes(q) ||
        (rec.studentId || '').toLowerCase().includes(q) ||
        (rec.counselorName || '').toLowerCase().includes(q) ||
        (rec.outcome || '').toLowerCase().includes(q) ||
        (rec.notes || '').toLowerCase().includes(q);

      const matchesOutcome = selectedOutcomeFilter === 'ALL' ||
        (rec.outcome || '').toLowerCase().includes(selectedOutcomeFilter.toLowerCase());

      const recCounselor = (rec.counselorName || '').trim().toLowerCase();
      const names = scopeNames && scopeNames.length ? scopeNames.map((n) => String(n).trim().toLowerCase()).filter(Boolean) : [myName];
      const matchesCounselor = (isElevated && !(scopeNames && scopeNames.length)) || !myName ||
        !recCounselor || names.some((n) => sharesWholeName(recCounselor, n));

      return matchesSearch && matchesOutcome && matchesCounselor;
    });
  }, [recordings, searchQuery, selectedOutcomeFilter, currentUser, viewAll, scopeNames]);

  // Aggregate Metrics
  const { totalCalls, totalDurationSec, uniqueLeads } = useMemo(() => {
    let dur = 0;
    const leadsSet = new Set();
    recordings.forEach(r => {
      dur += Number(r.durationSeconds) || 0;
      if (r.leadPhone) leadsSet.add(r.leadPhone);
    });
    if (serverStats) {
      return {
        totalCalls: serverStats.totalCount ?? totalCount,
        totalDurationSec: serverStats.totalDurationSec || 0,
        uniqueLeads: serverStats.uniqueLeads || 0
      };
    }
    return {
      totalCalls: Math.max(totalCount || 0, recordings.length),
      totalDurationSec: dur,
      uniqueLeads: leadsSet.size
    };
  }, [recordings, serverStats, totalCount]);

  const formatSec = (sec) => {
    const s = Number(sec) || 0;
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}m ${rem}s`;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  };

  const OUTCOME_BADGES = {
    'whatsapp': 'bg-green-100 text-green-800 border-green-300',
    'inbound': 'bg-cyan-100 text-cyan-800 border-cyan-300',
    'will join': 'bg-emerald-100 text-emerald-800 border-emerald-300',
    'demo booked': 'bg-purple-100 text-purple-800 border-purple-300',
    'follow-up': 'bg-blue-100 text-blue-800 border-blue-300',
    'call back': 'bg-amber-100 text-amber-800 border-amber-300',
    'not reachable': 'bg-slate-100 text-slate-700 border-slate-300',
    'not interested': 'bg-rose-100 text-rose-800 border-rose-300'
  };

  const getBadgeStyle = (outcome) => {
    const o = (outcome || '').toLowerCase();
    for (const [k, v] of Object.entries(OUTCOME_BADGES)) {
      if (o.includes(k)) return v;
    }
    return 'bg-teal-100 text-teal-800 border-teal-300';
  };

  return (
    <div className="space-y-5 pb-16">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-20 right-8 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-xl border border-teal-400 text-xs font-semibold flex items-center gap-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-teal-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1 border-b border-slate-200/80 pb-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <span>Call <span className="text-[#0e6977]">Recordings</span></span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-700 font-extrabold text-xl sm:text-2xl">Audio Logs</span>
          </h1>
          <p className="text-xs sm:text-[13px] text-slate-500 font-medium mt-1">
            Real audio records of student counselling calls. Recorded from start to end with playback and download.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Upload Call Recording</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPhoneSync(true)}
            className="bg-[#0e6977] hover:bg-[#0b5560] text-white font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Sync Phone Recordings</span>
          </button>
          <button
            type="button"
            onClick={loadRecordings}
            className="bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs border border-slate-200 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-600' : ''}`} />
            <span>Refresh Audio Logs</span>
          </button>
          {(isLeaderDesk || viewAll) && (
            <button
              type="button"
              disabled={storageCheck?.running}
              onClick={runStorageCheck}
              title="Check every recording's audio file is in storage and flag the missing ones"
              className="bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs border border-slate-200 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <HardDrive className={`w-3.5 h-3.5 ${storageCheck?.running ? 'animate-pulse text-teal-600' : ''}`} />
              <span>{storageCheck?.running ? `Checking… ${storageCheck.checked}` : storageCheck ? `Storage: ${storageCheck.missing} missing` : 'Check Storage'}</span>
            </button>
          )}
        </div>
        <UploadStudentRecordingModal
          isOpen={showUploadModal}
          onClose={() => setShowUploadModal(false)}
          onUploaded={(rec, sName) => {
            loadRecordings();
            showToast(`✓ Call recording uploaded for ${sName || 'student'}`);
          }}
          currentUser={currentUser}
          students={activeStudents}
          leads={activeLeads}
        />
        <PhoneRecordingSync isOpen={showPhoneSync} onClose={() => setShowPhoneSync(false)} onDone={loadRecordings} />
      </div>

      {/* AI call quality: own feedback for an HR, HR-wise report for leadership */}
      <CallQualityReport mode={aiReportMode} />

      {/* Metric Cards Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-xs border-l-4 border-l-[#0e6977] flex flex-col justify-between">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 font-mono">
            TOTAL CALL RECORDINGS · ALL TIME
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 my-1 font-mono">
            {totalCalls}
          </div>
          <div className="text-xs text-teal-700 font-mono font-medium">
            across {uniqueLeads} students / leads
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-xs border-l-4 border-l-purple-600 flex flex-col justify-between">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 font-mono">
            TOTAL CONVERSATION TIME
          </div>
          <div className="text-2xl sm:text-3xl font-black text-purple-900 my-1 font-mono">
            {formatSec(totalDurationSec)}
          </div>
          <div className="text-xs text-purple-600 font-mono font-medium">
            cumulative audio captured
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-xs border-l-4 border-l-emerald-600 flex flex-col justify-between">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 font-mono">
            ACTIVE COUNSELLORS
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-800 my-1 font-mono">
            {serverStats?.counsellors ? serverStats.counsellors : (currentUser?.name || '')}
          </div>
          <div className="text-xs text-emerald-600 font-mono font-medium">
            {serverStats?.counsellors ? 'HRs with recorded calls' : 'auto-recording on dial & call now'}
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search student, phone, counsellor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#0e6977] focus:bg-white font-medium transition-all"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap self-start md:self-auto">
          {['ALL', 'Will Join', 'Demo Booked', 'Follow-up', 'Call Back'].map((tag) => (
            <button
              key={tag}
              onClick={() => setSelectedOutcomeFilter(tag)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                selectedOutcomeFilter === tag
                  ? 'bg-[#0e6977] text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap -mt-2 px-1">
        <span className="text-[11px] font-extrabold text-slate-500 mr-1">Call type:</span>
        {[{ key: '', label: 'All', emoji: '' }, ...CALL_CATEGORY_OPTIONS].map((c) => (
          <button
            key={c.key || 'all'}
            type="button"
            onClick={() => { setPage(1); setCategoryFilter(c.key); }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
              categoryFilter === c.key ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {c.emoji ? `${c.emoji} ` : ''}{c.label}
          </button>
        ))}
      </div>

      {/* Recordings Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#0e6977]" />
            <span className="font-extrabold text-xs text-slate-900 uppercase tracking-wide">
              Recorded Calls Table
            </span>
            <span className="text-[10px] bg-teal-100 text-teal-900 px-2 py-0.5 rounded font-mono font-bold">
              {totalCount > filteredRecordings.length ? `${filteredRecordings.length} of ${totalCount}` : filteredRecordings.length} Recordings
            </span>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            Click play on any recording to listen
          </span>
        </div>

        {filteredRecordings.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 border border-teal-100 text-teal-600 mx-auto flex items-center justify-center">
              <PhoneCall className="w-7 h-7" />
            </div>
            <div className="text-slate-800 font-extrabold text-sm">No call recordings found</div>
            <p className="text-slate-500 text-xs max-w-sm mx-auto">
              You can upload call recordings for any student, sync phone recordings, or record calls automatically when dialling from the CRM.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowUploadModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Upload Call Recording</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100/75 text-slate-500 font-extrabold uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <th className="py-3 px-4">STUDENT / LEAD</th>
                  <th className="py-3 px-4">PHONE NUMBER</th>
                  <th className="py-3 px-4">HR COUNSELLOR</th>
                  <th className="py-3 px-4">DATE & TIME</th>
                  <th className="py-3 px-4">DURATION</th>
                  <th className="py-3 px-4">OUTCOME / TYPE</th>
                  <th className="py-3 px-4">AI REVIEW</th>
                  <th className="py-3 px-4 min-w-[280px]">AUDIO RECORDING (PLAY)</th>
                  <th className="py-3 px-4 text-center">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecordings.map((rec) => (
                  <tr key={rec._id} className="hover:bg-slate-50/80 transition-colors">
                    {/* Student / Lead Name */}
                    <td className="py-3.5 px-4">
                      <div className="font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <span>{rec.leadName}</span>
                        {rec.leadNameSource === 'phone' && (
                          <span title="Number and name taken from the HR's phone call log" className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 whitespace-nowrap">📱 Call log</span>
                        )}
                        {rec.leadNameSource === 'hr' && (
                          <span title="Name / number corrected by HR" className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 whitespace-nowrap">✏️ Edited</span>
                        )}
                        {rec.leadNameSource === 'ai' && (
                          <span title="Name / number picked up from the call by AI" className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 whitespace-nowrap">✨ AI detected</span>
                        )}
                        {rec.studentId && (
                          <span className="px-1.5 py-0.5 rounded bg-teal-50 text-[#0e6977] border border-teal-200 text-[10px] font-mono font-bold" title={`Student ID: ${rec.studentId}`}>
                            {rec.studentId}
                          </span>
                        )}
                      </div>
                      {rec.notes && (
                        <div className="text-[10.5px] text-slate-400 truncate max-w-[180px] font-normal" title={rec.notes}>
                          {rec.notes}
                        </div>
                      )}
                    </td>

                    {/* Phone Number */}
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-700">
                      {rec.leadPhone}
                    </td>

                    {/* HR Counsellor */}
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-800">{rec.counselorName}</div>
                      <span className="text-[9.5px] text-slate-400 font-mono">
                        {rec.source === 'knowlarity'
                          ? '📞 Knowlarity Bridge'
                          : rec.source === 'edesy'
                          ? '📞 Edesy Bridge'
                          : rec.source === 'exotel'
                          ? '📞 Exotel Bridge (legacy)'
                          : rec.source === 'phone_sync'
                            ? (/whatsapp/i.test(rec.outcome || '') ? '🟢 WhatsApp Call (synced)' : '📱 Phone Call (synced)')
                          : rec.source === 'manual_upload'
                            ? '📤 Uploaded Call'
                          : (rec.source === 'phone_upload' || rec.source === 'uploaded')
                            ? '📤 Uploaded from Phone'
                            : '🎙️ Mic Audio'}
                      </span>
                    </td>

                    {/* Date & Time */}
                    <td className="py-3.5 px-4 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                      {formatDate(rec.recordedAt || rec.createdAt)}
                    </td>

                    {/* Duration */}
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                      <span className="bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                        {formatSec(rec.durationSeconds)}
                      </span>
                    </td>

                    {/* Outcome Badge */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={`text-[10.5px] font-extrabold px-2.5 py-0.5 rounded-lg border ${getBadgeStyle(rec.outcome)}`}>
                        {rec.outcome || 'Logged'}
                      </span>
                      {CALL_CATEGORY[recordingCategory(rec)] && (
                        <div className="mt-1">
                          <span
                            className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${CALL_CATEGORY[recordingCategory(rec)].cls}`}
                            title={categoryByAi(rec) ? 'Call type detected by AI (not chosen on upload)' : 'Call type chosen on upload'}
                          >
                            {CALL_CATEGORY[recordingCategory(rec)].emoji} {CALL_CATEGORY[recordingCategory(rec)].label}{categoryByAi(rec) ? ' · AI' : ''}
                          </span>
                        </div>
                      )}
                    </td>

                    {/* AI review */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <AiScoreBadge
                        ai={rec.ai}
                        analysing={analysingId === rec._id}
                        onClick={() => setAiReportId(rec._id)}
                        onAnalyse={(rec.audioUrl || rec.storageKey) ? () => runAnalysis(rec) : null}
                      />
                    </td>


                    {/* Audio Player (Inline) */}
                    <td className="py-3.5 px-4">
                      {isFileMissing(rec) ? (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                            <AlertCircle className="w-3.5 h-3.5" />File missing
                          </span>
                          <button
                            type="button"
                            disabled={reuploadingId === rec._id}
                            onClick={() => reupload(rec)}
                            title={`Upload the audio for this call again${rec.originalFileName ? ` (${rec.originalFileName})` : ''}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-60"
                          >
                            {reuploadingId === rec._id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                            {reuploadingId === rec._id ? 'Uploading…' : 'Upload again'}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <RecordingAudio
                            controls
                            src={rec.audioUrl}
                            storageKey={rec.storageKey}
                            recording={rec}
                            preload="metadata"
                            className="h-8 w-64 max-w-full accent-[#0e6977]"
                            onError={() => setMissingIds((ids) => (ids.includes(rec._id) ? ids : [...ids, rec._id]))}
                          />
                        </div>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        {(rec.audioUrl || rec.storageKey) && (
                          <button
                            type="button"
                            disabled={downloadingId === rec._id}
                            onClick={async () => {
                              try {
                                setDownloadingId(rec._id);
                                const safeName = (rec.leadName || 'call').replace(/[^a-zA-Z0-9_-]/g, '_');
                                const safePhone = (rec.leadPhone || '').replace(/[^0-9]/g, '');
                                const ext = (rec.fileName && rec.fileName.split('.').pop()) ||
                                  (String(rec.storageKey || rec.audioUrl).split('?')[0].match(/\.(\w+)$/) || [])[1] || 'webm';
                                const filename = `call_${safeName}${safePhone ? `_${safePhone}` : ''}.${ext}`;
                                await downloadRecordingAudio(rec, filename, rec.storageKey);
                              } catch (err) {
                                console.error('Failed to download recording:', err);
                                showToast('Could not download recording: ' + (err.message || 'Error'));
                              } finally {
                                setDownloadingId(null);
                              }
                            }}
                            className="p-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 transition-all cursor-pointer disabled:opacity-50"
                            title="Download Audio Recording"
                          >
                            {downloadingId === rec._id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(rec)}
                          className="p-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 transition-all cursor-pointer"
                          title="Edit student name / phone number"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(rec._id, rec.leadName)}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-all cursor-pointer"
                          title="Delete Recording"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PaginationBar
        page={page}
        totalPages={totalPages}
        totalCount={totalCount}
        limit={pageLimit}
        loading={loading}
        itemLabel="recordings"
        onPageChange={(nextPage) => setPage(nextPage)}
        onLimitChange={(n) => { setPage(1); setPageLimit(n); }}
      />
      {auditRec && (
        <CallAuditModal
          recording={auditRec}
          canAudit={isLeaderDesk && !sameName(auditRec.counselorName, currentUser?.name)}
          isOwner={sameName(auditRec.counselorName, currentUser?.name)}
          onClose={() => setAuditRec(null)}
          onSaved={(audit) => setRecordings((prev) => prev.map((r) => (r._id === auditRec._id ? { ...r, audit } : r)))}
        />
      )}
      {editRec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => !savingContact && setEditRec(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Edit student details</h3>
                <p className="text-xs text-slate-500">Correct the name or number on this call recording.</p>
              </div>
              <button type="button" onClick={() => setEditRec(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" title="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 px-5 py-4">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-600">Student name</span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="e.g. Priya R"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
                  autoFocus
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-600">Phone number</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveContact(); }}
                  placeholder="10-digit mobile number"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
                />
                <span className="mt-1 block text-[11px] text-slate-400">If this number belongs to a lead, the recording is linked to that lead.</span>
              </label>
              {editError && <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{editError}</div>}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" onClick={() => setEditRec(null)} disabled={savingContact} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
                Cancel
              </button>
              <button type="button" onClick={saveContact} disabled={savingContact} className="inline-flex items-center gap-1.5 rounded-xl bg-[#0e6977] px-4 py-2 text-sm font-bold text-white hover:bg-[#0b5560] disabled:opacity-60">
                {savingContact && <Loader2 className="h-4 w-4 animate-spin" />}
                Save
              </button>
            </div>
          </div>
        </div>
      )}
      {aiReportId && (
        <CallAiReportModal
          recordingId={aiReportId}
          onClose={() => setAiReportId(null)}
          onUpdated={(ai) => setRecordings((prev) => prev.map((r) => (r._id === aiReportId ? { ...r, ai } : r)))}
        />
      )}
    </div>
  );
}
