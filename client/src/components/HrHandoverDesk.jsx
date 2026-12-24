import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Send,
  Sparkles,
  AlertCircle,
  FileText,
  User,
  X,
  Plus,
  Search,
  Filter,
  Building2
} from 'lucide-react';

import PaginationBar from './PaginationBar';
import HrBulkHandover from './HrBulkHandover';
import { getHandoverDesk, updateStudent, getHeadOfTrainers, getTrainerSettings, handoverStudentToHead, onDataUpdate } from '../services/api';

const fmtMin = (m) => {
  const n = Number(m);
  if (!Number.isFinite(n) || n < 0 || n > 1440) return '';
  const hh = Math.floor(n / 60) % 24;
  const mm = n % 60;
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`;
};
const LANG_LIST = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;/]/))
  .map((s) => String(s).trim().toLowerCase()).filter(Boolean);

// Parses a batch label such as '9:00 AM – 11:00 AM · Trainer: …' into minutes from midnight
const parseBatchRange = (label) => {
  const m = String(label || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)\s*[–-]\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  const toMin = (h, mi, ap) => ((Number(h) % 12) + (/pm/i.test(ap) ? 12 : 0)) * 60 + Number(mi);
  return { start: toMin(m[1], m[2], m[3]), end: toMin(m[4], m[5], m[6]) };
};

// How well a trainer fits a student: language overlap, same branch, batch inside the trainer's shift
const trainerMatch = (t, stu, studentBranch) => {
  const stuLangs = LANG_LIST(stu?.preferredLanguages);
  const trLangs = LANG_LIST(t?.languages);
  const langHit = stuLangs.length > 0 && stuLangs.some((l) => trLangs.includes(l));
  const br = String(studentBranch || '').toLowerCase();
  const tb = String(t?.branchName || '').toLowerCase();
  const branchHit = !!br && !!tb && (br.includes(tb) || tb.includes(br));
  const range = parseBatchRange(stu?.batchTiming);
  const endMin = Number(t?.shiftEndMin);
  const hasShift = Number(t?.shiftStartMin) > 0 || (endMin > 0 && endMin < 1440);
  const timingHit = !!range && hasShift && range.start >= Number(t.shiftStartMin) && range.end <= endMin;
  return { langHit, branchHit, timingHit, score: (langHit ? 1 : 0) + (branchHit ? 1 : 0) + (timingHit ? 1 : 0) };
};

const fmtTrainerTiming = (t) => {
  if (!t) return '';
  if (t.shift && String(t.shift).trim()) return String(t.shift).trim();
  const hasRange = (Number(t.shiftStartMin) > 0 || (Number(t.shiftEndMin) > 0 && Number(t.shiftEndMin) < 1440));
  if (hasRange) return `${fmtMin(t.shiftStartMin)} – ${fmtMin(t.shiftEndMin)}`;
  return 'Flexible / Full Day';
};

// Used only until the real list (from the logins) has loaded
const DEFAULT_LEADERS = [{ id: 'HOT_MANOJ', name: 'Manoj', kind: 'head', role: 'Head of Trainer', branch: '' }];
const LEADER_GROUPS = [['head', 'Head of Trainer'], ['manager', 'Trainer Managers'], ['tl', 'Team Leads']];

// The leader a student was handed to ("Manoj" saved earlier = Manoj S now)
const leaderOf = (stu, leaders) => {
  const id = String(stu?.headOfTrainerId || '');
  const nm = String(stu?.headOfTrainer || '').trim().toLowerCase();
  if (!id && !nm) return null;
  const same = leaders.filter((l) => l.name.toLowerCase().split(/\s+/)[0] === nm.split(/\s+/)[0]);
  return leaders.find((l) => id && l.id === id) || leaders.find((l) => l.name.toLowerCase() === nm) || (nm && same.length === 1 ? same[0] : null);
};

export default function HrHandoverDesk({ scope, onCounts, currentUser }) {
  const [toastMsg, setToastMsg] = useState(null);
  const [activeTabFilter, setActiveTabFilter] = useState('ALL'); // ALL, PENDING, READY, SENT
  const [searchQuery, setSearchQuery] = useState('');
  const [query, setQuery] = useState(''); // searchQuery, once typing has paused
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [info, setInfo] = useState(null); // { counts, total, totalPages } of the whole desk
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const latest = useRef(0);
  const [editingStudent, setEditingStudent] = useState(null);
  const [students, setStudents] = useState([]); // the page being looked at
  const [headsOfTrainer, setHeadsOfTrainer] = useState(DEFAULT_LEADERS);
  const [trainers, setTrainers] = useState([]);
  const [assigning, setAssigning] = useState(null); // student being handed over to Trainer / Head of Trainer
  const [changing, setChanging] = useState(false); // …or already allocated, and the trainer is being changed
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignError, setAssignError] = useState('');
  const [assignForm, setAssignForm] = useState({ selectedTarget: '', headOfTrainer: '', headOfTrainerId: '', trainerId: '', trainerName: '', trainerNote: '' });

  const [picked, setPicked] = useState([]); // students ticked for bulk handover (kept across pages)

  useEffect(() => {
    getHeadOfTrainers()
      .then(res => { if (Array.isArray(res) && res.length > 0) setHeadsOfTrainer(res); })
      .catch(() => {});
    getTrainerSettings()
      .then(res => {
        const list = Array.isArray(res) ? res.filter(t => t && t.active !== false && t.trainerName) : [];
        setTrainers(list);
      })
      .catch(() => {});
  }, []);

  // The server sends this page of cards and the counts of every student on the desk
  const scopeKey = JSON.stringify(scope || {});
  const load = useCallback(async (quiet = false) => {
    const mine = ++latest.current;
    if (!quiet) setLoading(true);
    try {
      const r = await getHandoverDesk({ ...JSON.parse(scopeKey), tab: activeTabFilter, q: query, page, limit });
      if (mine !== latest.current) return;
      setStudents(r.students || []);
      setInfo({ counts: r.counts, total: r.total, totalPages: r.totalPages, canChangeTrainer: r.canChangeTrainer });
      setLoadError('');
      if (page > r.totalPages) setPage(r.totalPages);
      onCounts?.(r.counts);
    } catch (err) {
      if (mine === latest.current && !quiet) setLoadError(err?.response?.data?.error || 'Could not load the students. Check your internet and try again.');
    } finally {
      if (mine === latest.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, activeTabFilter, query, page, limit]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPicked([]); }, [scopeKey]); // another desk: start again
  useEffect(() => {
    const t = setTimeout(() => { setQuery(searchQuery.trim()); if (searchQuery.trim() !== query) setPage(1); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);
  const pickTab = (tab) => { setActiveTabFilter(tab); setPage(1); };

  // Something was saved (a checklist here, or anywhere else): bring this page up to date
  useEffect(() => {
    let timer = null;
    const unsub = onDataUpdate((entity) => {
      if (entity !== 'students') return;
      clearTimeout(timer);
      timer = setTimeout(() => load(true), 400);
    });
    return () => { clearTimeout(timer); unsub(); };
  }, [load]);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const CHECKLIST_KEYS = [
    { key: 'course', label: 'Course' },
    { key: 'branch', label: 'Branch' },
    { key: 'batchMode', label: 'Batch mode' },
    { key: 'paymentStatus', label: 'Payment status' },
    { key: 'studentId', label: 'Student ID' },
    { key: 'language', label: 'Language' },
    { key: 'education', label: 'Education' },
    { key: 'careerGoal', label: 'Career goal' },
    { key: 'trainerNote', label: 'Trainer note' },
    { key: 'documents', label: 'Documents' }
  ];

  // Handover action: HR hands over student to Head of Trainer.
  // Head of Trainer will subsequently assign the student to their respective trainer & batch.
  const studentKey = (s) => s?._id || s?.studentId;
  // Match one student only. Never compare fields that may be missing on both
  // records (undefined === undefined would match every student in the list).
  const isSameStudent = (a, b) => {
    const ka = String(studentKey(a) || '');
    const kb = String(studentKey(b) || '');
    return Boolean(ka) && ka === kb;
  };

  const openHandover = (stu, change = false) => {
    setChanging(change);
    setAssignError('');
    const studentBranch = stu.branch || stu.location || stu.leadBranch || '';
    // Handed to the Head of Trainer unless HR picks someone else
    const leader = leaderOf(stu, headsOfTrainer) || headsOfTrainer[0];

    setAssignForm({
      selectedTarget: change ? '' : stu.trainerId ? `trainer:${stu.trainerId}` : `head:${leader.id}`,
      headOfTrainer: leader.name,
      headOfTrainerId: leader.id,
      trainerId: change ? '' : stu.trainerId || '',
      trainerName: change ? '' : stu.trainerName || '',
      branch: studentBranch,
      trainerNote: change ? '' : stu.trainerNote || ''
    });
    setAssigning(stu);
  };

  const handleSendToHead = async () => {
    if (!assigning || assignSaving) return;
    if (!assignForm.selectedTarget) { setAssignError('Choose who the student should go to.'); return; }
    setAssignSaving(true);
    setAssignError('');
    try {
      const studentBranch = assigning.branch || assigning.location || assigning.leadBranch || assignForm.branch || '';
      const updated = await handoverStudentToHead(studentKey(assigning), {
        ...assignForm,
        changeTrainer: changing,
        branch: studentBranch,
        handedOverBy: currentUser?.name || currentUser?.userName || 'HR'
      });
      setStudents(prev => prev.map(s => (isSameStudent(s, assigning) ? { ...s, ...updated } : s)));
      const targetLabel = assignForm.trainerName || assignForm.headOfTrainer || 'Head of Trainer';
      showToast(`✓ ${assigning.name} ${changing ? 'moved' : 'handed over'} to ${targetLabel}${studentBranch ? ` (${studentBranch})` : ''}`);
      setAssigning(null);
      setEditingStudent(null);
    } catch (err) {
      setAssignError(err?.response?.data?.error || 'Could not save. Check your internet and try again.');
    } finally {
      setAssignSaving(false);
    }
  };

  // Toggle checklist item
  const handleToggleChecklist = async (itemKey) => {
    if (!editingStudent) return;
    const currentChecklist = editingStudent.checklist || {};
    const updatedChecklist = {
      ...currentChecklist,
      [itemKey]: !currentChecklist[itemKey]
    };
    const isAllGreen = CHECKLIST_KEYS.every(k => Boolean(updatedChecklist[k.key] === true));
    const newStatus = isAllGreen ? 'Ready' : 'Pending Handover';
    const updatedStudent = {
      ...editingStudent,
      checklist: updatedChecklist,
      handoverStatus: newStatus,
      status: newStatus
    };
    setEditingStudent(updatedStudent);
    setStudents(prev => prev.map(s => (isSameStudent(s, updatedStudent) ? updatedStudent : s)));

    try {
      await updateStudent(editingStudent._id || editingStudent.studentId || editingStudent.id, {
        checklist: updatedChecklist,
        handoverStatus: newStatus
      });
    } catch (err) {
      console.error('Failed to persist checklist:', err);
    }
  };

  // Verify all 10 checklist items in one click
  const handleVerifyAllChecklist = async () => {
    if (!editingStudent) return;
    const verifiedChecklist = {};
    CHECKLIST_KEYS.forEach(k => {
      verifiedChecklist[k.key] = true;
    });
    const updatedStudent = {
      ...editingStudent,
      checklist: verifiedChecklist,
      handoverStatus: 'Ready',
      status: 'Ready'
    };
    setEditingStudent(updatedStudent);
    setStudents(prev => prev.map(s => (isSameStudent(s, updatedStudent) ? updatedStudent : s)));

    try {
      await updateStudent(editingStudent._id || editingStudent.studentId || editingStudent.id, {
        checklist: verifiedChecklist,
        handoverStatus: 'Ready'
      });
      showToast('✓ All 10 checklist items verified');
    } catch (err) {
      console.error('Failed to persist checklist:', err);
    }
  };

  const isHandedOver = (s) => s.handoverStatus === 'Handed Over to Department Head of Training' || s.handoverStatus === 'Handed Over to Head of Trainer' || s.handoverStatus === 'Sent to Training';
  const allGreen = (s) => CHECKLIST_KEYS.every(k => Boolean((s?.checklist || {})[k.key] === true));

  const handedTo = (stu) => {
    const l = leaderOf(stu, headsOfTrainer);
    return l ? `${l.name} (${l.role})` : (stu.headOfTrainer || 'Head of Trainer');
  };

  const isPicked = (s) => picked.some((p) => isSameStudent(p, s));
  const togglePick = (s) => setPicked((prev) => (prev.some((p) => isSameStudent(p, s)) ? prev.filter((p) => !isSameStudent(p, s)) : [...prev, s]));

  // Counts cover the whole desk, not just this page
  const num = (n) => (info ? Number(n || 0).toLocaleString('en-IN') : '…');
  const pendingCount = num(info?.counts?.pending);
  const readyCount = num(info?.counts?.ready);
  const sentCount = num(info?.counts?.sent);

  return (
    <div className="w-full space-y-5 pb-16">
      {/* Toast */}
      {toastMsg && (
        <div className="fixed top-20 right-8 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-xl border border-teal-400 text-xs font-semibold flex items-center gap-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-teal-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Page Title & Subtitle */}
      <div className="pt-1">
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
          Student <span className="text-[#00897b]">Handover Desk</span>
        </h1>
        <p className="text-xs sm:text-[13px] text-slate-500 font-medium mt-1 font-mono">
          Complete the student checklist to hand over admitted students to the Head of Trainer, who will assign the trainer and batch.
        </p>
      </div>

      {/* 3 Metric Cards in a Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Card 1: Pending Handover */}
        <button
          type="button"
          onClick={() => pickTab(activeTabFilter === 'PENDING' ? 'ALL' : 'PENDING')}
          className={`bg-white rounded-2xl p-5 border shadow-xs border-l-4 border-l-amber-500 flex flex-col justify-between text-left transition-all cursor-pointer hover:shadow-md ${
            activeTabFilter === 'PENDING' ? 'ring-2 ring-amber-400 border-amber-300' : 'border-slate-200/90'
          }`}
        >
          <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 font-mono">
            PENDING HANDOVER
          </div>
          <div className="text-3xl sm:text-4xl font-black text-amber-600 mt-2">
            {pendingCount}
          </div>
          <div className="text-xs text-slate-400 font-mono font-medium mt-0.5">
            incomplete profile · click to filter
          </div>
        </button>

        {/* Card 2: Ready to Handover */}
        <button
          type="button"
          onClick={() => pickTab(activeTabFilter === 'READY' ? 'ALL' : 'READY')}
          className={`bg-white rounded-2xl p-5 border shadow-xs border-l-4 border-l-teal-500 flex flex-col justify-between text-left transition-all cursor-pointer hover:shadow-md ${
            activeTabFilter === 'READY' ? 'ring-2 ring-teal-500 border-teal-300' : 'border-slate-200/90'
          }`}
        >
          <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 font-mono">
            READY FOR HANDOVER
          </div>
          <div className="text-3xl sm:text-4xl font-black text-slate-900 mt-2">
            {readyCount}
          </div>
          <div className="text-xs text-slate-400 font-mono font-medium mt-0.5">
            checklist verified · click to filter
          </div>
        </button>

        {/* Card 3: Handed Over */}
        <button
          type="button"
          onClick={() => pickTab(activeTabFilter === 'SENT' ? 'ALL' : 'SENT')}
          className={`bg-white rounded-2xl p-5 border shadow-xs border-l-4 border-l-emerald-500 flex flex-col justify-between text-left transition-all cursor-pointer hover:shadow-md ${
            activeTabFilter === 'SENT' ? 'ring-2 ring-emerald-500 border-emerald-300' : 'border-slate-200/90'
          }`}
        >
          <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 font-mono">
            HANDED OVER
          </div>
          <div className="text-3xl sm:text-4xl font-black text-emerald-600 mt-2">
            {sentCount}
          </div>
          <div className="text-xs text-slate-400 font-mono font-medium mt-0.5">
            with head of trainer · click to filter
          </div>
        </button>
      </div>

      {/* Filter Pills & Search Input Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {[
            { id: 'ALL', label: 'All Students', count: num(info?.counts?.all) },
            { id: 'PENDING', label: 'Pending Checklist', count: pendingCount },
            { id: 'READY', label: 'Ready for Handover', count: readyCount },
            { id: 'SENT', label: 'Handed Over', count: sentCount }
          ].map(tab => {
            const isActive = activeTabFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => pickTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#00897b] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                  isActive ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-700'
                }`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative min-w-[240px] max-w-xs w-full sm:w-auto">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student, ID, course..."
            className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-8 py-1.5 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-[#00897b] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Student Handover Cards List */}
      <div className="flex items-center justify-between text-xs text-slate-500 px-1">
        <span>
          {info && <>Showing <b className="text-slate-800">{students.length ? `${(page - 1) * limit + 1}–${(page - 1) * limit + students.length}` : 0}</b> of <b className="text-slate-800">{num(info.total)}</b> students</>}
        </span>
        {loading && <span className="font-semibold text-teal-700">Loading…</span>}
      </div>
      {loadError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          <span>{loadError}</span>
          <button type="button" onClick={() => load()} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 font-bold">Try again</button>
        </div>
      )}
      {activeTabFilter !== 'SENT' && (
        <HrBulkHandover
          pageStudents={students.filter((s) => !isHandedOver(s))}
          // a ticked student on this page may have changed since it was ticked
          picked={picked.map((p) => students.find((s) => isSameStudent(s, p)) || p).filter((s) => !isHandedOver(s))}
          setPicked={setPicked}
          isComplete={allGreen}
          leaders={headsOfTrainer}
          leaderGroups={LEADER_GROUPS}
          trainers={trainers}
          listParams={{ ...JSON.parse(scopeKey), tab: activeTabFilter, q: query }}
        />
      )}
      <div className={`space-y-4 transition-opacity ${loading && students.length ? 'opacity-60' : ''}`}>
        {students.length === 0 && (loading || loadError) ? (
          !loadError && <div className="bg-white rounded-2xl border border-slate-200/90 p-12 text-center text-xs text-slate-500">Loading students…</div>
        ) : students.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-12 text-center text-slate-400 space-y-2">
            <div className="text-3xl">📋</div>
            <div className="font-bold text-sm text-slate-700">No students found matching this criteria</div>
            <p className="text-xs text-slate-400">
              {searchQuery ? `No results for "${searchQuery}". Clear your search.` : 'No admitted students in this handover bucket.'}
            </p>
          </div>
        ) : (
          students.map((stu) => {
          const isAllGreen = allGreen(stu);
          const isSent = isHandedOver(stu);

          return (
            <div
              key={studentKey(stu)}
              className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-xs space-y-4 hover:border-slate-300 transition-all"
            >
              {/* Header Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 flex-wrap">
                  {!isSent && (
                    <input type="checkbox" checked={isPicked(stu)} onChange={() => togglePick(stu)} aria-label={`Select ${stu.name} for bulk handover`} className="w-4 h-4 accent-teal-600 cursor-pointer" />
                  )}
                  <h3 className="font-black text-sm sm:text-base text-slate-900 tracking-tight">
                    {stu.name}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-md bg-[#005a54] text-white font-mono text-[11px] font-bold">
                    {stu.studentId}
                  </span>
                  <span className="text-xs font-bold text-slate-600">
                    {stu.course}
                  </span>
                </div>

                <div>
                  <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                    stu.trainerName
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : isSent
                        ? 'bg-purple-50 text-purple-700 border border-purple-200'
                        : isAllGreen
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}>
                    {stu.trainerName
                      ? `Allocated: ${stu.trainerName}`
                      : isSent
                        ? 'Handed Over'
                        : isAllGreen
                          ? 'Ready for Handover'
                          : 'Pending Handover'}
                  </span>
                </div>
              </div>

              {/* Student details */}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
                {stu.phone && <span>📞 <b className="text-slate-800">{stu.phone}</b></span>}
                {(stu.branch || stu.location) && <span>Branch: <b className="text-slate-800">{stu.branch || stu.location}</b></span>}
                {stu.hrName && <span>HR: <b className="text-slate-800">{stu.hrName}</b></span>}
                {(stu.batchDate || stu.registeredAt) && <span>Joined: <b className="text-slate-800">{String(stu.batchDate || stu.registeredAt).slice(0, 10)}</b></span>}
                {(stu.mode || stu.batchTiming) && <span>{[stu.mode, stu.batchTiming].filter(Boolean).join(' · ')}</span>}
                {stu.batchName && <span>Batch: <b className="text-slate-800">{stu.batchName}</b></span>}
                {Number(stu.courseFee) > 0 && (
                  <span>Fees: <b className="text-slate-800">₹{Number(stu.paidAmount || 0).toLocaleString('en-IN')} / ₹{Number(stu.courseFee).toLocaleString('en-IN')}</b>
                    {Number(stu.pendingBalance) > 0 && <b className="text-amber-700"> · ₹{Number(stu.pendingBalance).toLocaleString('en-IN')} due</b>}
                  </span>
                )}
                {stu.headOfTrainer && <span>Handed to: <b className="text-slate-800">{handedTo(stu)}</b></span>}
              </div>

              {/* Checklist Badges Row (10 items) */}
              <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5 sm:gap-2">
                {CHECKLIST_KEYS.map((item) => {
                  const isChecked = Boolean((stu.checklist || {})[item.key]);
                  return (
                    <div
                      key={item.key}
                      onClick={() => !isSent && setEditingStudent(stu)}
                      title={!isSent ? 'Click to view / edit checklist' : undefined}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-[11px] font-semibold border transition-all ${
                        isChecked
                          ? 'bg-[#ecfdf5] border-emerald-200/80 text-[#047857]'
                          : 'bg-slate-50 border-slate-200 text-slate-400 cursor-pointer hover:border-amber-300'
                      }`}
                    >
                      {isChecked ? (
                        <Check className="w-3 h-3 text-emerald-600 stroke-[3] flex-shrink-0" />
                      ) : (
                        <div className="w-2 h-2 rounded-full bg-slate-300 flex-shrink-0" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Action Button Row */}
              <div className="pt-1">
                {isSent ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {stu.trainerName ? (
                        <>
                          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 px-4 py-2 rounded-xl border border-emerald-200">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>With {stu.trainerName}{stu.batchName ? ` · ${stu.batchName}` : ''}</span>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                            Assigned by {stu.allocatedByHead || 'Head of Trainer'}
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 bg-purple-50 px-4 py-2 rounded-xl border border-purple-200">
                            <Clock className="w-4 h-4 text-purple-600" />
                            <span>Handed over to {handedTo(stu)}</span>
                          </div>
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-200/70">
                            Awaiting trainer allocation
                          </span>
                        </>
                      )}
                      {(info?.canChangeTrainer || !(stu.batchId || stu.batchName)) && (
                        <button type="button" onClick={() => openHandover(stu, true)}
                          className="text-xs font-bold text-[#005a54] bg-white hover:bg-teal-50 px-4 py-2 rounded-xl border border-teal-300 transition-all cursor-pointer">
                          {stu.trainerName ? 'Change trainer' : 'Change handover'}
                        </button>
                      )}
                    </div>
                    {/* Live training progress written by the trainer */}
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                      <span className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-600">Attendance: {typeof stu.attendancePct === 'number' ? `${stu.attendancePct}%` : '—'}</span>
                      <span className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-600">Tests: {typeof stu.assessmentScore === 'number' ? `${stu.assessmentScore}%` : '—'}</span>
                      <span className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-600">Readiness: {typeof stu.readinessScore === 'number' ? `${stu.readinessScore}%` : '—'}</span>
                      {stu.trainerRecommendation && <span className="px-2 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700">Trainer: {stu.trainerRecommendation}</span>}
                      {stu.syllabusCompleted && <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">Syllabus complete → CCCP</span>}
                      {(stu.remedialActions || []).length > 0 && <span className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">{stu.remedialActions.length} remedial action(s)</span>}
                    </div>
                  </div>
                ) : isAllGreen ? (
                  <button
                    onClick={() => openHandover(stu)}
                    className="bg-[#00897b] hover:bg-[#00796b] text-white font-bold text-xs px-4 py-2 rounded-xl shadow-xs transition-all active:scale-[0.98] flex items-center gap-1.5"
                  >
                    <span>Handover to Head of Trainer →</span>
                  </button>
                ) : (
                  <button
                    onClick={() => setEditingStudent(stu)}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 font-bold text-xs px-4 py-2 rounded-xl transition-all cursor-pointer"
                  >
                    Complete profile to send
                  </button>
                )}
              </div>
            </div>
          );
        }))}
        {info && info.total > 0 && (
          <PaginationBar page={page} totalPages={info.totalPages} totalCount={info.total} limit={limit} onPageChange={setPage} onLimitChange={(n) => { setLimit(n); setPage(1); }} itemLabel="students" />
        )}
      </div>

      {/* Checklist Completion Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">
                  {editingStudent.name} · Handover Checklist
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  {editingStudent.studentId || editingStudent.id} · {editingStudent.course}
                </p>
              </div>
              <button
                onClick={() => setEditingStudent(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Verify all 10 requirements below before handing over the student record to the Head of Trainer.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {CHECKLIST_KEYS.map((item) => {
                const isChecked = Boolean((editingStudent.checklist || {})[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleToggleChecklist(item.key)}
                    className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-all ${
                      isChecked
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900 font-bold'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-amber-300'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className={`w-5 h-5 rounded-lg flex items-center justify-center text-xs font-bold ${
                      isChecked
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-300 bg-white text-transparent'
                    }`}>
                      ✓
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleVerifyAllChecklist}
                className="px-3.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-xs transition-all border border-teal-200 cursor-pointer"
                title="Mark all 10 checklist requirements as verified"
              >
                ✓ Verify All 10
              </button>
              <button
                onClick={() => setEditingStudent(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer"
              >
                Close
              </button>
              {allGreen(editingStudent) && !isHandedOver(editingStudent) && (
                <button
                  onClick={() => openHandover(editingStudent)}
                  className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white font-bold text-xs transition-all shadow-sm cursor-pointer"
                >
                  Handover to Head of Trainer →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Handover to Head of Trainer Modal */}
      {assigning && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">{changing ? (assigning.trainerName ? 'Change trainer' : 'Change handover') : 'Handover to Training'}</h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">{assigning.name} · {assigning.studentId} · {assigning.course}</p>
              </div>
              <button onClick={() => setAssigning(null)} className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center text-xs font-bold">✕</button>
            </div>

            <div className="bg-teal-50/70 border border-teal-200/80 rounded-2xl p-3 text-xs text-teal-900 leading-relaxed">
              <div className="font-bold flex items-center gap-1.5 mb-1 text-teal-800">
                <CheckCircle2 className="w-4 h-4 text-teal-600" />
                <span>{changing && assigning.trainerName && <>Now with {assigning.trainerName}. </>}{!assignForm.selectedTarget ? 'Choose who the student should go to.' : <>Student goes to {assignForm.trainerId ? `trainer ${assignForm.trainerName}` : `${assignForm.headOfTrainer} (${headsOfTrainer.find((h) => h.id === assignForm.headOfTrainerId)?.role || 'Head of Trainer'})`}</>}</span>
              </div>
              {assignForm.trainerId ? 'The student is given to this trainer directly.' : 'They will review the profile and allocate the student to a trainer and batch.'} The Head of Trainer sees every handed-over student, whoever is picked here.
              {changing && (assigning.batchName || assigning.trainerName) && <div className="mt-1.5 font-semibold text-amber-800">{assigning.batchName ? `The student is taken out of the batch "${assigning.batchName}" and must be added to a batch of the new trainer.` : 'The student is taken away from the present trainer.'} Attendance, tests and syllabus progress are kept.</div>}
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Hand over to <span className="text-rose-500">*</span>
                </label>
                <select
                  value={assignForm.selectedTarget}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith('trainer:')) {
                      const tid = val.slice('trainer:'.length);
                      const tr = trainers.find(t => t.trainerId === tid);
                      setAssignForm(prev => ({
                        ...prev,
                        selectedTarget: val,
                        trainerId: tr?.trainerId || tid,
                        trainerName: tr?.trainerName || '',
                        headOfTrainer: headsOfTrainer[0].name,
                        headOfTrainerId: headsOfTrainer[0].id
                      }));
                    } else {
                      const selected = headsOfTrainer.find(h => `head:${h.id}` === val) || headsOfTrainer[0];
                      setAssignForm(prev => ({
                        ...prev,
                        selectedTarget: val,
                        trainerId: '',
                        trainerName: '',
                        headOfTrainer: selected.name,
                        headOfTrainerId: selected.id
                      }));
                    }
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-medium"
                >
                  {changing && <option value="">— Choose —</option>}
                  {LEADER_GROUPS.map(([kind, title]) => {
                    const people = headsOfTrainer.filter((h) => h.kind === kind);
                    return people.length > 0 && (
                      <optgroup key={kind} label={title}>
                        {people.map((h) => <option key={h.id} value={`head:${h.id}`}>{h.name} · {h.role}{kind !== 'head' && h.branch ? ` · ${h.branch}` : ''}</option>)}
                      </optgroup>
                    );
                  })}
                  {trainers.length > 0 && (() => {
                    const sBranch = assigning.branch || assigning.location || assigning.leadBranch || assignForm.branch || '';
                    const isLeader = (t) => t.trainerId !== assigning.trainerId && headsOfTrainer.some((h) => h.id === t.trainerId || (h.email && h.email === String(t.email || '').toLowerCase()));
                    const ranked = trainers.filter((t) => !isLeader(t) && !(changing && t.trainerId === assigning.trainerId))
                      .map((t) => ({ t, m: trainerMatch(t, assigning, sBranch) }))
                      .sort((a, b) => b.m.score - a.m.score);
                    const best = ranked.filter((r) => r.m.score > 0);
                    const rest = ranked.filter((r) => r.m.score === 0);
                    const label = (t, m) => `${t.trainerName} · ${fmtTrainerTiming(t)}${t.branchName ? ` · ${t.branchName}` : ''}${t.expertCourse ? ` · ${t.expertCourse}` : ''}${m.langHit ? ' · 🗣 language' : ''}${m.timingHit ? ' · 🕒 timing' : ''}`;
                    return (
                      <>
                        {best.length > 0 && (
                          <optgroup label={`⭐ Best match for this student (${best.length})`}>
                            {best.map(({ t, m }) => (
                              <option key={`best-${t.trainerId}`} value={`trainer:${t.trainerId}`}>{label(t, m)}</option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label={`All other trainers (${rest.length})`}>
                          {rest.map(({ t, m }) => (
                            <option key={`tr-${t.trainerId}`} value={`trainer:${t.trainerId}`}>{label(t, m)}</option>
                          ))}
                        </optgroup>
                      </>
                    );
                  })()}
                </select>
                {assignForm.trainerId && (() => {
                  const sel = trainers.find(t => t.trainerId === assignForm.trainerId);
                  if (!sel) return null;
                  return (
                    <div className="mt-2 p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold">{sel.trainerName}</span>
                        {sel.branchName ? <span className="text-sky-700"> · {sel.branchName}</span> : null}
                        {sel.expertCourse ? <span className="text-sky-700"> · {sel.expertCourse}</span> : null}
                      </div>
                      <span className="font-bold bg-white text-sky-800 px-2 py-0.5 rounded-md border border-sky-200">
                        🕒 {fmtTrainerTiming(sel)}{sel.workingDays ? ` (${sel.workingDays})` : ''}
                      </span>
                    </div>
                  );
                })()}
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Student Preferences & Handover Note
                </label>
                <textarea
                  rows={4}
                  value={assignForm.trainerNote}
                  onChange={(e) => setAssignForm(prev => ({ ...prev, trainerNote: e.target.value }))}
                  placeholder="Learning pace, language preference, preferred timings, background or special instructions for the Head of Trainer to assign the best trainer..."
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] text-slate-500 space-y-1">
                <div className="flex justify-between items-center">
                  <span className="flex items-center gap-1"><Building2 className="w-3.5 h-3.5 text-slate-400" /> Student Branch:</span>
                  <span className="font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">{assigning.branch || assigning.location || assigning.leadBranch || 'Headquarters'}</span>
                </div>
                <div className="flex justify-between">
                  <span>Admitted By:</span>
                  <span className="font-semibold text-slate-700">{assigning.hrName || currentUser?.name || 'HR'}</span>
                </div>
                <div className="flex justify-between">
                  <span>Batch Mode:</span>
                  <span className="font-semibold text-slate-700">{assigning.batchTiming || assigning.mode || 'Regular'}</span>
                </div>
              </div>
            </div>

            {assignError && <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{assignError}</p>}

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
              <button onClick={() => setAssigning(null)} className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs">
                Cancel
              </button>
              <button onClick={handleSendToHead} disabled={assignSaving || !assignForm.selectedTarget} className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] disabled:opacity-50 text-white font-bold text-xs shadow-sm">
                {assignSaving ? 'Saving…' : changing ? 'Confirm change →' : 'Confirm Handover →'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
