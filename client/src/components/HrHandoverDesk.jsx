import React, { useState, useEffect, useMemo } from 'react';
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

import { getStudents, updateStudent, getHeadOfTrainers, getTrainerSettings, handoverStudentToHead, onDataUpdate } from '../services/api';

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

export const DEFAULT_HEADS_OF_TRAINER = [
  {
    id: 'HOT_MANOJ',
    name: 'Manoj',
    role: 'Department Head of Training · Tamil Nadu',
    zone: 'Tamil Nadu',
    branch: 'Tamil Nadu (Coimbatore, Salem, Trichy, Theni)',
    branches: ['Tamil Nadu', 'Coimbatore', 'Saravanampatti', 'Gandhipuram', 'Hopes', 'Salem', 'Trichy', 'Theni', 'Madurai', 'Erode', 'Tiruppur']
  },
  {
    id: 'HOT_KEERTHIKA',
    name: 'Keerthika',
    role: 'Department Head of Training · Online',
    zone: 'Online',
    branch: 'Online / Virtual Batches',
    branches: ['Online', 'Virtual', 'All Branches', 'Remote']
  },
  {
    id: 'HOT_VAISHNA',
    name: 'Vaishna',
    role: 'Department Head of Training · Kerala',
    zone: 'Kerala',
    branch: 'Kerala (Kochi, Trivandrum)',
    branches: ['Kerala', 'Kochi', 'Trivandrum', 'Calicut', 'Kollam']
  },
  {
    id: 'HOT_PAVITHRA',
    name: 'Pavithra',
    role: 'Department Head of Training · Telangana & Andhra',
    zone: 'Telangana & Andhra',
    branch: 'Telangana & Andhra (Hyderabad, Ameerpet, Dilsukhnagar, Tirupati, Vizag)',
    branches: ['Telangana', 'Andhra', 'Telangana & Andhra', 'Hyderabad', 'Ameerpet', 'Dilsukhnagar', 'Tirupati', 'Vizag', 'Vijayawada']
  }
];

export const matchHeadOfTrainerForStudent = (stu, heads = DEFAULT_HEADS_OF_TRAINER) => {
  const list = heads && heads.length > 0 ? heads : DEFAULT_HEADS_OF_TRAINER;

  // 1. If student already has an assigned head that exists in list
  if (stu?.headOfTrainer) {
    const existing = list.find(h => h.name.toLowerCase() === stu.headOfTrainer.toLowerCase());
    if (existing) return existing;
  }

  const mode = String(stu?.batchMode || stu?.mode || '').toLowerCase();
  const loc = `${stu?.branch || ''} ${stu?.location || ''} ${stu?.leadBranch || ''} ${stu?.state || ''} ${stu?.zone || ''}`.toLowerCase();

  // Mode check for Online / Virtual
  if (mode.includes('online') || mode.includes('virtual') || loc.includes('online') || loc.includes('virtual')) {
    const onlineHead = list.find(h => /keerthika/i.test(h.name) || /online|virtual/i.test(h.zone || h.branch || ''));
    if (onlineHead) return onlineHead;
  }

  // Kerala check
  if (/kerala|kochi|cochin|trivandrum|thiruvananthapuram|calicut|kozhikode|kollam/i.test(loc)) {
    const keralaHead = list.find(h => /vaishna/i.test(h.name) || /kerala/i.test(h.zone || h.branch || ''));
    if (keralaHead) return keralaHead;
  }

  // Telangana & Andhra check
  if (/telangana|andhra|hyderabad|ameerpet|dilsukhnagar|tirupati|vizag|visakhapatnam|vijayawada/i.test(loc)) {
    const telanganaHead = list.find(h => /pavithra/i.test(h.name) || /telangana|andhra/i.test(h.zone || h.branch || ''));
    if (telanganaHead) return telanganaHead;
  }

  // Tamil Nadu check
  if (/tamil|coimbatore|saravanampatti|gandhipuram|hopes|salem|trichy|theni|madurai|erode|tiruppur/i.test(loc)) {
    const tnHead = list.find(h => /manoj/i.test(h.name) || /tamil/i.test(h.zone || h.branch || ''));
    if (tnHead) return tnHead;
  }

  // Fallback to Manoj or first
  return list.find(h => /manoj/i.test(h.name)) || list[0];
};

export default function HrHandoverDesk({ students: propStudents, onRefreshStudents, currentUser, loadingAll = false }) {
  const [toastMsg, setToastMsg] = useState(null);
  const [activeTabFilter, setActiveTabFilter] = useState('ALL'); // ALL, PENDING, READY, SENT
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(30); // cards drawn at a time (the list can hold every student)
  const [editingStudent, setEditingStudent] = useState(null);
  const [students, setStudents] = useState(propStudents || []);
  const [headsOfTrainer, setHeadsOfTrainer] = useState(DEFAULT_HEADS_OF_TRAINER);
  const [trainers, setTrainers] = useState([]);
  const [assigning, setAssigning] = useState(null); // student being handed over to Trainer / Head of Trainer
  const [assignForm, setAssignForm] = useState({ selectedTarget: '', headOfTrainer: '', headOfTrainerId: '', trainerId: '', trainerName: '', trainerNote: '' });

  useEffect(() => {
    getHeadOfTrainers()
      .then(res => {
        const list = Array.isArray(res) && res.length > 0 ? res : DEFAULT_HEADS_OF_TRAINER;
        setHeadsOfTrainer(list);
      })
      .catch(() => {
        setHeadsOfTrainer(DEFAULT_HEADS_OF_TRAINER);
      });
    getTrainerSettings()
      .then(res => {
        const list = Array.isArray(res) ? res.filter(t => t && t.active !== false && t.trainerName) : [];
        setTrainers(list);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (propStudents !== undefined) {
      setStudents(propStudents);
    } else {
      const params = currentUser?.name ? { hrName: currentUser.name } : undefined;
      getStudents(params).then(res => {
        if (Array.isArray(res)) setStudents(res);
      }).catch(err => console.error('Error fetching students for handover:', err));
    }
  }, [propStudents, currentUser?.name]);

  useEffect(() => {
    const unsub = onDataUpdate((entity) => {
      if (entity === 'students') {
        if (onRefreshStudents) {
          onRefreshStudents();
        } else {
          const params = currentUser?.name ? { hrName: currentUser.name } : undefined;
          getStudents(params).then(res => {
            if (Array.isArray(res)) setStudents(res);
          }).catch(() => {});
        }
      }
    });
    return () => unsub();
  }, [onRefreshStudents, currentUser?.name]);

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

  const openHandover = (stu) => {
    const studentBranch = stu.branch || stu.location || stu.leadBranch || '';
    const defaultHead = matchHeadOfTrainerForStudent(stu, headsOfTrainer);
    const headName = stu.headOfTrainer || defaultHead?.name || 'Manoj';

    setAssignForm({
      selectedTarget: stu.trainerId ? `trainer:${stu.trainerId}` : `head:${headName}`,
      headOfTrainer: headName,
      headOfTrainerId: stu.headOfTrainerId || defaultHead?.id || '',
      headOfTrainerBranch: defaultHead?.branch || studentBranch || 'Tamil Nadu',
      trainerId: stu.trainerId || '',
      trainerName: stu.trainerName || '',
      branch: studentBranch,
      trainerNote: stu.trainerNote || ''
    });
    setAssigning(stu);
  };

  const handleSendToHead = async () => {
    if (!assigning) return;
    try {
      const studentBranch = assigning.branch || assigning.location || assigning.leadBranch || assignForm.branch || '';
      const updated = await handoverStudentToHead(studentKey(assigning), {
        ...assignForm,
        branch: studentBranch,
        handedOverBy: currentUser?.name || currentUser?.userName || 'HR'
      });
      setStudents(prev => prev.map(s => (isSameStudent(s, assigning) ? { ...s, ...updated } : s)));
      if (onRefreshStudents) onRefreshStudents();
      const targetLabel = assignForm.trainerName || assignForm.headOfTrainer || 'Department Head of Training';
      showToast(`✓ ${assigning.name} handed over to ${targetLabel} (${assignForm.headOfTrainerBranch || studentBranch || 'Branch'})`);
      setAssigning(null);
      setEditingStudent(null);
    } catch (err) {
      showToast(err?.response?.data?.error || 'Error handing over student');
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
      if (onRefreshStudents) onRefreshStudents();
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
      if (onRefreshStudents) onRefreshStudents();
      showToast('✓ All 10 checklist items verified');
    } catch (err) {
      console.error('Failed to persist checklist:', err);
    }
  };

  // Normalize status accessor
  const isHandedOver = (s) => s.handoverStatus === 'Handed Over to Department Head of Training' || s.handoverStatus === 'Handed Over to Head of Trainer' || s.handoverStatus === 'Sent to Training';
  const getStudentStatus = (s) => s.handoverStatus || 'Pending Handover';
  const allGreen = (s) => CHECKLIST_KEYS.every(k => Boolean((s?.checklist || {})[k.key] === true));

  // Metrics calculation
  const pendingCount = students.filter(s => getStudentStatus(s) === 'Pending Handover').length;
  const readyCount = students.filter(s => getStudentStatus(s) === 'Ready').length;
  const sentCount = students.filter(s => isHandedOver(s)).length;

  // Filter students based on activeTabFilter and searchQuery
  const filteredStudents = useMemo(() => {
    return students.filter(s => {
      const status = getStudentStatus(s);
      if (activeTabFilter === 'PENDING' && status !== 'Pending Handover') return false;
      if (activeTabFilter === 'READY' && status !== 'Ready') return false;
      if (activeTabFilter === 'SENT' && !isHandedOver(s)) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.studentId || s.id || '').toLowerCase().includes(q) ||
        (s.course || '').toLowerCase().includes(q) ||
        (s.branch || '').toLowerCase().includes(q) ||
        (s.trainerName || '').toLowerCase().includes(q) ||
        (s.headOfTrainer || '').toLowerCase().includes(q) ||
        String(s.phone || '').includes(q) ||
        (s.hrName || '').toLowerCase().includes(q) ||
        (s.batchName || '').toLowerCase().includes(q)
      );
    });
  }, [students, activeTabFilter, searchQuery]);
  useEffect(() => { setVisibleCount(30); }, [activeTabFilter, searchQuery]);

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
          Complete the student checklist to hand over admitted students to the Department Head of Training. The Department Head of Training will assign respective trainers and batches.
        </p>
      </div>

      {/* 3 Metric Cards in a Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Card 1: Pending Handover */}
        <button
          type="button"
          onClick={() => setActiveTabFilter(prev => prev === 'PENDING' ? 'ALL' : 'PENDING')}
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
          onClick={() => setActiveTabFilter(prev => prev === 'READY' ? 'ALL' : 'READY')}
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
          onClick={() => setActiveTabFilter(prev => prev === 'SENT' ? 'ALL' : 'SENT')}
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
            { id: 'ALL', label: 'All Students', count: students.length },
            { id: 'PENDING', label: 'Pending Checklist', count: pendingCount },
            { id: 'READY', label: 'Ready for Handover', count: readyCount },
            { id: 'SENT', label: 'Handed Over', count: sentCount }
          ].map(tab => {
            const isActive = activeTabFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTabFilter(tab.id)}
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
          Showing <b className="text-slate-800">{Math.min(visibleCount, filteredStudents.length)}</b> of <b className="text-slate-800">{filteredStudents.length}</b> students
          {filteredStudents.length !== students.length ? ` (${students.length} in total)` : ''}
        </span>
        {loadingAll && <span className="font-semibold text-teal-700">Loading every student…</span>}
      </div>
      <div className="space-y-4">
        {filteredStudents.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-12 text-center text-slate-400 space-y-2">
            <div className="text-3xl">📋</div>
            <div className="font-bold text-sm text-slate-700">No students found matching this criteria</div>
            <p className="text-xs text-slate-400">
              {searchQuery ? `No results for "${searchQuery}". Clear your search.` : 'No admitted students in this handover bucket.'}
            </p>
          </div>
        ) : (
          filteredStudents.slice(0, visibleCount).map((stu) => {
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
                        ? 'Handed Over to Head of Trainer'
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
                {(stu.admissionDate || stu.batchDate) && <span>Joined: <b className="text-slate-800">{String(stu.admissionDate || stu.batchDate).slice(0, 10)}</b></span>}
                {(stu.mode || stu.batchTiming) && <span>{[stu.mode, stu.batchTiming].filter(Boolean).join(' · ')}</span>}
                {stu.batchName && <span>Batch: <b className="text-slate-800">{stu.batchName}</b></span>}
                {Number(stu.courseFee) > 0 && (
                  <span>Fees: <b className="text-slate-800">₹{Number(stu.paidAmount || 0).toLocaleString('en-IN')} / ₹{Number(stu.courseFee).toLocaleString('en-IN')}</b>
                    {Number(stu.pendingBalance) > 0 && <b className="text-amber-700"> · ₹{Number(stu.pendingBalance).toLocaleString('en-IN')} due</b>}
                  </span>
                )}
                {stu.headOfTrainer && <span>Handed to: <b className="text-slate-800">{stu.headOfTrainer}</b></span>}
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
                            Assigned by Head of Trainer{stu.allocatedByHead ? ` (${stu.allocatedByHead})` : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 bg-purple-50 px-4 py-2 rounded-xl border border-purple-200">
                            <Clock className="w-4 h-4 text-purple-600" />
                            <span>Handed Over to Department Head of Training{stu.headOfTrainer ? ` (${stu.headOfTrainer})` : ''}</span>
                          </div>
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-200/70">
                            Awaiting trainer allocation by Department Head of Training
                          </span>
                        </>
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
                    <span>Handover to Department Head of Training →</span>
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
        {filteredStudents.length > visibleCount && (
          <div className="flex items-center justify-center gap-2 pt-1">
            <button type="button" onClick={() => setVisibleCount((n) => n + 30)} className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700">
              Show 30 more ({filteredStudents.length - visibleCount} left)
            </button>
            <button type="button" onClick={() => setVisibleCount(filteredStudents.length)} className="px-4 py-2 rounded-xl bg-[#005a54] hover:bg-[#00473f] text-white text-xs font-bold">
              Show all {filteredStudents.length}
            </button>
          </div>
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
                <h3 className="font-extrabold text-slate-900 text-base">Handover to Department Head of Training</h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">{assigning.name} · {assigning.studentId} · {assigning.course}</p>
              </div>
              <button onClick={() => setAssigning(null)} className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center text-xs font-bold">✕</button>
            </div>

            <div className="bg-teal-50/70 border border-teal-200/80 rounded-2xl p-3 text-xs text-teal-900 leading-relaxed">
              <div className="font-bold flex items-center gap-1.5 mb-1 text-teal-800">
                <CheckCircle2 className="w-4 h-4 text-teal-600" />
                Handover Protocol · {assigning.branch || assigning.location || 'Branch'} Head of Trainer
              </div>
              The student will be transferred to the Head of Trainer for <strong>{assigning.branch || assigning.location || 'this branch'}</strong>. The Head of Trainer will review the profile and allocate the student to designated faculty trainers and batches.
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Trainer / Head of Trainer ({assigning.branch || assigning.location || 'Branch'}) <span className="text-rose-500">*</span>
                </label>
                <select
                  value={assignForm.selectedTarget || `head:${assignForm.headOfTrainer}`}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith('trainer:')) {
                      const tid = val.slice('trainer:'.length);
                      const tr = trainers.find(t => t.trainerId === tid);
                      const defaultHead = matchHeadOfTrainerForStudent(assigning, headsOfTrainer);
                      setAssignForm(prev => ({
                        ...prev,
                        selectedTarget: val,
                        trainerId: tr?.trainerId || tid,
                        trainerName: tr?.trainerName || '',
                        headOfTrainer: prev.headOfTrainer || defaultHead?.name || 'Manoj',
                        headOfTrainerId: prev.headOfTrainerId || defaultHead?.id || '',
                        headOfTrainerBranch: tr?.branchName || defaultHead?.branch || ''
                      }));
                    } else {
                      const hName = val.replace(/^head:/, '');
                      const selected = headsOfTrainer.find(h => h.name === hName);
                      setAssignForm(prev => ({
                        ...prev,
                        selectedTarget: val,
                        trainerId: '',
                        trainerName: '',
                        headOfTrainer: hName,
                        headOfTrainerId: selected?.id || '',
                        headOfTrainerBranch: selected?.branch || ''
                      }));
                    }
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-medium"
                >
                  {trainers.length > 0 && (() => {
                    const sBranch = assigning.branch || assigning.location || assigning.leadBranch || assignForm.branch || '';
                    const ranked = trainers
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
                  <optgroup label="Department Heads of Training">
                    {headsOfTrainer.map(h => {
                      const matched = matchHeadOfTrainerForStudent(assigning, headsOfTrainer);
                      const isMatch = matched?.name === h.name;
                      return (
                        <option key={h.id || h.name} value={`head:${h.name}`}>
                          {isMatch ? '★ [Zone Match] ' : ''}{h.name} · {h.role || 'Head of Trainer'}{h.branch ? ` (${h.branch})` : ''}
                        </option>
                      );
                    })}
                  </optgroup>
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

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
              <button onClick={() => setAssigning(null)} className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs">
                Cancel
              </button>
              <button onClick={handleSendToHead} className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white font-bold text-xs shadow-sm">
                Confirm Handover to Head of Trainer →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
