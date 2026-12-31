import React, { useState, useEffect, useMemo } from 'react';
import { 
  Calendar, 
  CalendarOff,
  Search, 
  CheckCircle2, 
  Clock, 
  Sparkles, 
  Save, 
  Check, 
  Lock, 
  Eye, 
  Users, 
  ShieldCheck, 
  Briefcase,
  Filter,
  ChevronLeft,
  ChevronRight,
  Layers,
  SlidersHorizontal,
  Grid
} from 'lucide-react';
import { getTeamRoster, setTeamMemberShift, onDataUpdate, getTrainerSettings, getLeaderLeaves } from '../services/api';
import { getCurrentWeekScheduleDays, localDateKey, getMonthDays, getMonthWeeks, SHIFT_OPTIONS, rosterPatternDay, rosterWeekOf, longBreaksOf, isLongBreakType } from '../utils/dateUtils';
import { WORK_MODES, WorkModeBadge, WorkModePicker, modeFits } from './WorkMode';
import LongBreakModal, { longBreakDate } from './LongBreakModal';

const leaveName = (t) => (isLongBreakType(t) ? 'Long Break' : /medical|\bml\b/i.test(t || '') ? 'Medical Leave' : 'Leave');

// "1 Dec" for a roster day — from the day number or the YYYY-MM-DD date (saved
// rosters only carry fullDate)
const ROSTER_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PART_TIME_DURATIONS = ['2 hrs/day', '3 hrs/day', '4 hrs/day', '5 hrs/day', '9–1', '10–2', '2–6', '6–9'];
const isPartTimeMember = (m) => /part.?time/i.test(String(m?.role || ''));
const rosterDateLabel = (item = {}) => {
  const m = String(item.fullDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${Number(m[3])} ${ROSTER_MONTHS[Number(m[2]) - 1]}`;
  if (item.dateStr) return item.dateStr;
  return item.dayNum ?? item.day ?? '';
};

export default function TeamRosterBoard({ 
  customMembers = null, 
  onRosterChange = null,
  departmentCode = 'DEP-HR-001',
  managerLabel = 'Head of HR',
  onBack = null,
  allowedNames = null,
  readOnly = false,
  readOnlyNotice = '',
  editorRole = 'head',
  currentUser = null,
  showRoleFilter = false,
  readOnlyTitle = 'Training Department Roster & Shifts',
  staffLabel = 'Faculty Trainers',
  editorLabel = 'Head of Trainer'
}) {
  const [members, setMembers] = useState(customMembers || []);
  const allowedNamesKey = useMemo(
    () => (Array.isArray(allowedNames) && allowedNames.length
      ? allowedNames.map(n => String(n || '').trim().toLowerCase()).filter(Boolean).sort().join('|')
      : ''),
    [allowedNames]
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [roleCategoryFilter, setRoleCategoryFilter] = useState('All'); // 'All' | 'Leadership' | 'Trainers'
  const [branchFilter, setBranchFilter] = useState('All');
  const [shiftFilter, setShiftFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('all'); // online (WFH) / offline (academy), trainers only
  const showMode = departmentCode === 'ACAD';
  const [toastMessage, setToastMessage] = useState(null);

  // Month-wise Roster State
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth()); // 0-indexed (0=Jan, 10=Nov)
  // Dates of the current week (Mon–Sun) for the 7-day roster chips
  const thisWeekDays = getCurrentWeekScheduleDays();
  const currentMonthKey = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`;
  const currentMonthName = new Date(selectedYear, selectedMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear(prev => prev - 1);
    } else {
      setSelectedMonth(prev => prev - 1);
    }
  };
  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear(prev => prev + 1);
    } else {
      setSelectedMonth(prev => prev + 1);
    }
  };

  // Modal for Month-wise Roster Allocation / View
  const [scheduleModalMember, setScheduleModalMember] = useState(null);
  const [longBreakMember, setLongBreakMember] = useState(null);
  const [modalYear, setModalYear] = useState(now.getFullYear());
  const [modalMonth, setModalMonth] = useState(now.getMonth());
  const [modalTab, setModalTab] = useState('calendar'); // 'calendar' | 'weeks' | 'bulk'
  const [selectedWeekIdx, setSelectedWeekIdx] = useState(0);
  const [editingMonthDays, setEditingMonthDays] = useState([]);
  const [bulkShift, setBulkShift] = useState('10–7');
  const [bulkOffDays, setBulkOffDays] = useState(['SUN']);
  const [isSaving, setIsSaving] = useState(false);
  const [partTimeDrafts, setPartTimeDrafts] = useState({});
  const [dayDurationDrafts, setDayDurationDrafts] = useState({});

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Helper to initialize month days for a member
  const initMonthDaysForMember = (member, year, monthIdx) => {
    const mKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    const baseDays = getMonthDays(year, monthIdx);
    const existing = member?.monthlySchedule?.[mKey];
    if (Array.isArray(existing) && existing.length) {
      const byDate = new Map(existing.map(d => [d.fullDate, d]));
      return baseDays.map(b => {
        const found = byDate.get(b.fullDate);
        if (found) {
          const isOff = found.timing === 'Week Off' || found.timing === 'On Leave' || found.type === 'off' || found.isOff;
          return {
            ...b,
            timing: found.timing || b.timing,
            type: isOff ? 'off' : 'work',
            isOff,
            // Kept so saving the month doesn't lose the kind of leave / the shift before it
            ...(found.leaveType ? { leaveType: found.leaveType } : {}),
            ...(isOff && found.prevTiming ? { prevTiming: found.prevTiming } : {})
          };
        }
        return b;
      });
    }
    // Fallback: check member.weeklySchedule to project onto day of week
    if (Array.isArray(member?.weeklySchedule) && member.weeklySchedule.length) {
      const byDayKey = new Map(member.weeklySchedule.map(w => [String(w.dayKey || w.day || '').slice(0, 3).toUpperCase(), w]));
      return baseDays.map(b => {
        const matched = rosterPatternDay(byDayKey.get(b.dayKey));
        if (matched) {
          const isOff = matched.timing === 'Week Off' || matched.timing === 'On Leave' || matched.type === 'off' || matched.isOff;
          return {
            ...b,
            timing: matched.timing || b.timing,
            type: isOff ? 'off' : 'work',
            isOff
          };
        }
        return b;
      });
    }
    return baseDays;
  };

  // Load team members from DB
  const loadMembers = async () => {
    try {
      const data = await getTeamRoster({ departmentCode });
      if (Array.isArray(data)) {
        const allowSet = Array.isArray(allowedNames) && allowedNames.length
          ? new Set(allowedNames.map(n => String(n || '').trim().toLowerCase()))
          : null;
        const mapped = data
          .filter(m => !allowSet || allowSet.has(String(m.name || '').trim().toLowerCase()))
          .map(m => ({
            id: m._id || m.id,
            name: m.name,
            role: m.role || 'Staff',
            branchName: m.branchName || '',
            assignedCount: m.assigned || 0,
            pendingCount: m.pending || 0,
            status: m.available !== false ? 'Available' : 'On Leave',
            shift: m.shift || 'General Shift',
            workMode: m.workMode || '',
            weeklySchedule: m.weeklySchedule || null,
            monthlySchedule: m.monthlySchedule || {}
          }));
        setMembers(mapped);
      }
    } catch (e) {
      console.warn('Team roster fetch notice:', e.message);
    }
  };

  useEffect(() => {
    if (!customMembers) {
      loadMembers();
    }
    const unsub = onDataUpdate((entity) => {
      if (entity === 'team' && !customMembers) loadMembers();
    });
    return unsub;
  }, [customMembers, departmentCode, allowedNamesKey]);

  // Sync custom members prop
  useEffect(() => {
    if (customMembers) setMembers(customMembers);
  }, [customMembers]);

  // ---- Today's real availability: week off (roster) and approved leave ----
  const todayKey = localDateKey();
  const todayAbbr = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()];
  const [leaveTodayByName, setLeaveTodayByName] = useState({}); // name(lowercase) → reason
  useEffect(() => {
    // Leave applies to the Training roster (trainer leave + Manager/TL leave)
    if (departmentCode !== 'ACAD') { setLeaveTodayByName({}); return undefined; }
    const covers = (from, to) => from && todayKey >= from && todayKey <= (to || from);
    const load = async () => {
      const map = {};
      const [trainers, leaderLeaves] = await Promise.all([
        getTrainerSettings().catch(() => []),
        getLeaderLeaves({ status: 'approved' }).catch(() => [])
      ]);
      (Array.isArray(trainers) ? trainers : []).forEach((t) => {
        const hit = (t.leaves || []).find((l) => (l.status || 'approved') === 'approved' && covers(l.from, l.to));
        if (hit && t.trainerName) map[t.trainerName.trim().toLowerCase()] = hit.reason || 'Approved leave';
      });
      (Array.isArray(leaderLeaves) ? leaderLeaves : []).forEach((a) => {
        if (a.status === 'approved' && covers(a.leaveFrom, a.leaveTo) && a.requestedBy) map[a.requestedBy.trim().toLowerCase()] = a.leaveType || 'Approved leave';
      });
      setLeaveTodayByName(map);
    };
    load();
    const unsub = onDataUpdate((entity) => { if (['trainers', 'leader_leaves', 'approvals'].includes(entity)) load(); });
    return unsub;
  }, [departmentCode, todayKey]);

  // { available, reason } for today — manual "On Leave" toggle, approved leave, or roster week off
  const todayStatus = (m) => {
    if (m.status === 'On Leave') return { available: false, reason: 'On Leave' };
    if (leaveTodayByName[String(m.name || '').trim().toLowerCase()]) return { available: false, reason: 'On Leave' };
    
    // Check if month-wise schedule has today's date
    const curMonthKey = todayKey.slice(0, 7);
    const mSched = m.monthlySchedule?.[curMonthKey];
    if (Array.isArray(mSched) && mSched.length) {
      const todayDoc = mSched.find((d) => d.fullDate === todayKey);
      if (todayDoc) {
        if (todayDoc.timing === 'On Leave') return { available: false, reason: 'On Leave' };
        if (todayDoc.timing === 'Week Off' || todayDoc.type === 'off' || todayDoc.isOff) return { available: false, reason: 'Week Off' };
      }
    }

    const sched = Array.isArray(m.weeklySchedule) && m.weeklySchedule.length ? m.weeklySchedule : getCurrentWeekScheduleDays();
    const weekDay = sched.find((d) => String(d.day || d.dayName || d.dayKey || '').trim().slice(0, 3).toLowerCase() === todayAbbr);
    const today = weekDay?.fullDate === todayKey ? weekDay : rosterPatternDay(weekDay);
    if (today) {
      if (today.timing === 'On Leave') return { available: false, reason: 'On Leave' };
      if (today.timing === 'Week Off' || today.type === 'off' || today.isOff) return { available: false, reason: 'Week Off' };
    }
    return { available: true, reason: '' };
  };

  // Helper for monthly stats for any member in the selected month
  const getMemberMonthStats = (m) => {
    const mSched = m.monthlySchedule?.[currentMonthKey] || initMonthDaysForMember(m, selectedYear, selectedMonth);
    const workDays = mSched.filter(d => !d.isOff && d.timing !== 'Week Off' && d.timing !== 'On Leave').length;
    const weekOffs = mSched.filter(d => d.timing === 'Week Off' || (d.isOff && d.timing !== 'On Leave')).length;
    return { workDays, weekOffs, days: mSched };
  };

  // Helper for mini week preview of the member
  const getMemberWeekPreview = (m) => {
    const curMonthDays = m.monthlySchedule?.[currentMonthKey];
    if (Array.isArray(curMonthDays) && curMonthDays.length) {
      const weekDays = getCurrentWeekScheduleDays();
      return weekDays.map(w => {
        const found = curMonthDays.find(d => d.fullDate === w.fullDate);
        if (found) {
          return {
            ...w,
            timing: found.timing,
            type: found.type,
            isOff: found.isOff
          };
        }
        return w;
      });
    }
    return Array.isArray(m.weeklySchedule) && m.weeklySchedule.length ? m.weeklySchedule : getCurrentWeekScheduleDays();
  };

  const availableCount = useMemo(() => {
    return members.filter(m => todayStatus(m).available).length;
  }, [members, leaveTodayByName]);

  const onLeaveCount = useMemo(() => {
    return members.filter(m => !todayStatus(m).available).length;
  }, [members, leaveTodayByName]);

  const leadershipCount = useMemo(() => {
    return members.filter(m => /head|manager|team lead|\btl\b/i.test(m.role || '')).length;
  }, [members]);

  const trainersCount = useMemo(() => {
    return members.filter(m => !/head|manager|team lead|\btl\b/i.test(m.role || '')).length;
  }, [members]);

  const uniqueBranches = useMemo(() => {
    return Array.from(new Set(members.map(m => m.branchName).filter(Boolean))).sort();
  }, [members]);

  const uniqueShifts = useMemo(() => {
    return Array.from(new Set(members.map(m => m.shift).filter(Boolean))).sort();
  }, [members]);

  const filteredMembers = useMemo(() => {
    return members.filter(m => {
      const matchSearch = 
        (m.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (m.role || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (m.branchName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (m.shift || '').toLowerCase().includes(searchQuery.toLowerCase());
      
      if (!matchSearch) return false;
      if (showMode && !modeFits(modeFilter, m.workMode)) return false;

      if (statusFilter === 'Available' && !todayStatus(m).available) return false;
      if (statusFilter === 'On Leave' && todayStatus(m).available) return false;

      if (branchFilter !== 'All' && String(m.branchName || '').toLowerCase() !== branchFilter.toLowerCase()) {
        return false;
      }

      if (shiftFilter !== 'All' && String(m.shift || '').toLowerCase() !== shiftFilter.toLowerCase()) {
        return false;
      }

      if (roleCategoryFilter === 'Leadership') {
        return /head|manager|team lead|\btl\b/i.test(m.role || '');
      }
      if (roleCategoryFilter === 'Trainers') {
        return !/head|manager|team lead|\btl\b/i.test(m.role || '');
      }

      return true;
    });
  }, [members, searchQuery, statusFilter, roleCategoryFilter, branchFilter, shiftFilter, modeFilter, showMode, leaveTodayByName]);

  // Open Month-wise Roster Allocation Modal
  const handleOpenScheduleModal = (member) => {
    setScheduleModalMember(member);
    setModalYear(selectedYear);
    setModalMonth(selectedMonth);
    setModalTab('calendar');
    setSelectedWeekIdx(0);
    setEditingMonthDays(initMonthDaysForMember(member, selectedYear, selectedMonth));
  };

  const handleModalMonthChange = (direction) => {
    let nextY = modalYear;
    let nextM = modalMonth;
    if (direction === 'prev') {
      if (modalMonth === 0) { nextM = 11; nextY -= 1; }
      else { nextM -= 1; }
    } else {
      if (modalMonth === 11) { nextM = 0; nextY += 1; }
      else { nextM += 1; }
    }
    setModalYear(nextY);
    setModalMonth(nextM);
    setSelectedWeekIdx(0);
    setEditingMonthDays(initMonthDaysForMember(scheduleModalMember, nextY, nextM));
  };

  const handleWorkMode = async (m, workMode) => {
    if (readOnly) return;
    setIsSaving(true);
    try {
      await setTeamMemberShift(m.id, { workMode });
      setMembers(prev => prev.map(x => (x.id === m.id ? { ...x, workMode } : x)));
      showToast(`✓ ${m.name}: ${WORK_MODES.find(([k]) => k === workMode)?.[1]}`);
    } catch (e) {
      showToast(`Not saved: ${e?.response?.data?.error || e.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePartTimeDurationUpdate = async (m) => {
    if (readOnly) return;
    const raw = (partTimeDrafts[m.id] ?? m.shift ?? '').trim();
    if (!raw) {
      showToast('Please enter or select a duration');
      return;
    }
    try {
      setIsSaving(true);
      await setTeamMemberShift(m.id, { shift: raw });
      setMembers(prev => prev.map(x => (x.id === m.id ? { ...x, shift: raw } : x)));
      if (onRosterChange) onRosterChange();
      showToast(`✓ Updated ${m.name}'s duration to "${raw}"`);
    } catch (e) {
      showToast('Failed to update duration: ' + e.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleMonthDayTimingChange = (fullDate, newTiming) => {
    if (readOnly) return;
    setEditingMonthDays(prev => {
      const isOff = newTiming === 'Week Off' || newTiming === 'On Leave';
      return prev.map(d => {
        if (d.fullDate === fullDate) {
          const { leaveType: _lt, prevTiming: _pt, ...rest } = d;
          return {
            ...rest,
            timing: newTiming,
            type: isOff ? 'off' : 'work',
            isOff
          };
        }
        return d;
      });
    });
  };

  const handleApplyBulkToMonth = () => {
    if (readOnly) return;
    setEditingMonthDays(prev => {
      return prev.map(d => {
        // A long break stays as it is; it is changed with the Long Break button
        if (d.timing === 'On Leave' && isLongBreakType(d.leaveType)) return d;
        const isOff = bulkOffDays.includes(d.dayKey);
        return {
          ...d,
          timing: isOff ? 'Week Off' : bulkShift,
          type: isOff ? 'off' : 'work',
          isOff
        };
      });
    });
    setModalTab('calendar');
    showToast(`✓ Applied ${bulkShift} (with ${bulkOffDays.join(', ')} off) to all days of ${new Date(modalYear, modalMonth, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`);
  };

  const handleSaveMonthSchedule = async (e) => {
    e?.preventDefault();
    if (!scheduleModalMember || readOnly) return;
    setIsSaving(true);
    const mKey = `${modalYear}-${String(modalMonth + 1).padStart(2, '0')}`;
    // Part-time: the person's Duration is their daily hours (salary and logout reminder), so a
    // month save never replaces it. Others: first working shift; none (whole month off) → unchanged.
    const ownShift = scheduleModalMember.shift || 'General Shift';
    const primaryTiming = isPartTimeMember(scheduleModalMember) && ownShift !== 'General Shift'
      ? ownShift
      : editingMonthDays.find(d => !d.isOff && d.timing !== 'Week Off')?.timing || ownShift;

    const currentWeekScheduleDaysDerived = getCurrentWeekScheduleDays().map(w => {
      // The week is saved as the usual pattern: leave on a date is not part of it
      const match = rosterPatternDay(editingMonthDays.find(d => d.fullDate === w.fullDate));
      if (match) {
        return {
          ...w,
          timing: match.timing,
          type: match.type,
          isOff: match.isOff
        };
      }
      return w;
    });

    try {
      await setTeamMemberShift(scheduleModalMember.id, {
        name: scheduleModalMember.name,
        role: scheduleModalMember.role,
        shift: primaryTiming,
        monthKey: mKey,
        monthDays: editingMonthDays,
        weeklySchedule: currentWeekScheduleDaysDerived,
        editorRole: editorRole || 'branch_head'
      });

      setMembers(prev => prev.map(m => {
        if (m.id === scheduleModalMember.id) {
          const curMonthly = (m.monthlySchedule && typeof m.monthlySchedule === 'object') ? { ...m.monthlySchedule } : {};
          curMonthly[mKey] = editingMonthDays;
          return {
            ...m,
            monthlySchedule: curMonthly,
            weeklySchedule: currentWeekScheduleDaysDerived,
            shift: primaryTiming
          };
        }
        return m;
      }));

      showToast(`✓ Month roster saved for ${scheduleModalMember.name} (${new Date(modalYear, modalMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })})`);
      if (onRosterChange) onRosterChange();
      setScheduleModalMember(null);
    } catch (err) {
      console.error('Failed to save roster:', err);
      showToast(`⚠ Could not save the roster: ${err?.response?.data?.error || err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  // Toggle Availability (Head of Trainer only)
  const handleToggleStatus = async (id, currentStatus) => {
    if (readOnly) {
      showToast(`🔒 Read-Only: Availability and rosters can only be updated by the ${editorLabel}.`);
      return;
    }

    const nextStatus = currentStatus === 'Available' ? 'On Leave' : 'Available';
    const nextAvailable = nextStatus === 'Available';

    setMembers(prev => prev.map(m => {
      if (m.id === id) {
        return { ...m, status: nextStatus };
      }
      return m;
    }));

    try {
      await setTeamMemberShift(id, { available: nextAvailable, editorRole: editorRole || 'head' }).catch(() => {});
    } catch (e) {}

    showToast(`Availability status toggled to "${nextStatus}"`);
    if (onRosterChange) onRosterChange();
  };

  const modalMonthName = useMemo(() => {
    return new Date(modalYear, modalMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [modalYear, modalMonth]);

  const monthWeeks = useMemo(() => {
    if (!editingMonthDays || !editingMonthDays.length) return [];
    const weeks = [];
    let currentWeek = [];
    editingMonthDays.forEach((d) => {
      currentWeek.push(d);
      const dObj = new Date(d.fullDate);
      if (dObj.getDay() === 0) {
        weeks.push(currentWeek);
        currentWeek = [];
      }
    });
    if (currentWeek.length > 0) {
      weeks.push(currentWeek);
    }
    return weeks;
  }, [editingMonthDays]);

  const workDaysInMonth = editingMonthDays.filter(d => !d.isOff && d.timing !== 'Week Off' && d.timing !== 'On Leave').length;
  const offDaysInMonth = editingMonthDays.length - workDaysInMonth;

  return (
    <div className="w-full bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-7 shadow-xs">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2 border border-slate-700 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
          <button 
            onClick={() => setToastMessage(null)}
            className="ml-2 text-slate-400 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}

      {/* Authority Notice Banners */}
      {readOnly ? (
        <div className="mb-5 p-3.5 bg-amber-50 border border-amber-200/90 rounded-2xl flex items-center gap-3 text-xs text-amber-900 font-medium shadow-2xs">
          <Lock className="w-4 h-4 text-amber-700 shrink-0" />
          <div className="flex-1">
            <strong className="font-extrabold text-amber-950">Read-Only Roster:</strong> {readOnlyNotice || 'All training shift rosters and availability are updated exclusively by the Head of Trainer. You can view schedules, work shifts, and availability.'}
          </div>
          <span className="text-[10px] font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0">
            Head Managed
          </span>
        </div>
      ) : departmentCode === 'ACAD' ? (
        <div className="mb-5 p-3.5 bg-sky-50 border border-sky-200/90 rounded-2xl flex items-center justify-between gap-3 text-xs text-sky-900 font-medium shadow-2xs flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-600 shrink-0" />
            <span><strong className="font-extrabold text-sky-950">Head of Trainer Exclusive Command:</strong> You have full authority to update shifts, week offs, and availability for all faculty, managers, and team leads.</span>
          </div>
          <span className="text-[10px] font-mono font-bold bg-sky-100 text-sky-900 border border-sky-300 px-2.5 py-1 rounded-full uppercase tracking-wider">
            Edit Authority
          </span>
        </div>
      ) : null}

      {/* Main Header Container */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 mb-2 cursor-pointer"
            >
              ← Back
            </button>
          )}
          <div className="flex items-center gap-2.5">
            <span className="text-xl sm:text-2xl select-none">📅</span>
            <h3 className="text-xl sm:text-2xl font-bold text-[#0f172a] tracking-tight">
              {readOnly ? readOnlyTitle : 'Team Roster & Monthly Schedule Allocator'}
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 font-mono mt-1 font-medium pl-0.5">
            {managerLabel} Console &middot; {readOnly ? 'View daily work shifts and week offs for your team' : 'Allocate work days, shift timings, and week offs month-wise'}
          </p>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
          {/* Month Navigator Pill */}
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200/90 shadow-2xs shrink-0">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-600 transition-all cursor-pointer"
              title="Previous Month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 py-0.5 text-xs font-black text-slate-800 tracking-tight min-w-[105px] text-center select-none font-mono">
              {currentMonthName}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-600 transition-all cursor-pointer"
              title="Next Month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search member, role, branch..."
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all font-sans"
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl border border-slate-200/60 text-xs">
            <button
              onClick={() => setStatusFilter('All')}
              className={`px-3 py-1 rounded-lg font-semibold text-[11px] transition-all cursor-pointer ${
                statusFilter === 'All' 
                  ? 'bg-white text-slate-900 shadow-2xs font-bold' 
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              All ({members.length})
            </button>
            <button
              onClick={() => setStatusFilter('Available')}
              className={`px-3 py-1 rounded-lg font-semibold text-[11px] transition-all cursor-pointer ${
                statusFilter === 'Available' 
                  ? 'bg-white text-emerald-700 shadow-2xs font-bold' 
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Available ({availableCount})
            </button>
            <button
              onClick={() => setStatusFilter('On Leave')}
              className={`px-3 py-1 rounded-lg font-semibold text-[11px] transition-all cursor-pointer ${
                statusFilter === 'On Leave' 
                  ? 'bg-white text-rose-600 shadow-2xs font-bold' 
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Not Available ({onLeaveCount})
            </button>
          </div>
        </div>
      </div>

      {/* Role Category Filter Tabs (For Academics / Training Department) */}
      {(showRoleFilter || departmentCode === 'ACAD') && (
        <div className="flex items-center gap-2 mb-3 overflow-x-auto pb-1 text-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mr-1">Filter Role:</span>
          <button
            type="button"
            onClick={() => setRoleCategoryFilter('All')}
            className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
              roleCategoryFilter === 'All'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            All Staff ({members.length})
          </button>
          <button
            type="button"
            onClick={() => setRoleCategoryFilter('Leadership')}
            className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              roleCategoryFilter === 'Leadership'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/60'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Leadership (Managers &amp; TLs) ({leadershipCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setRoleCategoryFilter('Trainers')}
            className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              roleCategoryFilter === 'Trainers'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200/60'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{staffLabel} ({trainersCount})</span>
          </button>
        </div>
      )}

      {/* Column Filters Bar: Branch, Shift, and Status */}
      <div className="flex items-center gap-2.5 mb-4 flex-wrap bg-slate-50/80 p-2.5 rounded-2xl border border-slate-200/70 text-xs">
        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0 flex items-center gap-1">
          <Filter className="w-3.5 h-3.5 text-slate-400" /> Filter Columns:
        </span>

        {/* Branch Filter Dropdown */}
        <div className="flex items-center gap-1.5">
          <label className="text-[11px] font-bold text-slate-600">Branch:</label>
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="text-xs bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 font-bold text-slate-700 outline-none focus:border-purple-500"
          >
            <option value="All">All Branches ({members.length})</option>
            {uniqueBranches.map(b => (
              <option key={b} value={b}>{b} ({members.filter(m => m.branchName === b).length})</option>
            ))}
          </select>
        </div>

        {/* Shift Filter Dropdown */}
        <div className="flex items-center gap-1.5">
          <label className="text-[11px] font-bold text-slate-600">Shift:</label>
          <select
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value)}
            className="text-xs bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 font-bold text-slate-700 outline-none focus:border-purple-500"
          >
            <option value="All">All Shifts ({members.length})</option>
            {uniqueShifts.map(s => (
              <option key={s} value={s}>{s} ({members.filter(m => m.shift === s).length})</option>
            ))}
          </select>
        </div>

        {showMode && (
          <div className="flex items-center gap-1.5">
            <label htmlFor="roster-work-mode" className="text-[11px] font-bold text-slate-600">Online / Offline:</label>
            <select
              id="roster-work-mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="text-xs bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 font-bold text-slate-700 outline-none focus:border-purple-500"
            >
              {[['all', 'All'], ...WORK_MODES, ['none', 'Not set']].map(([k, label]) => (
                <option key={k} value={k}>{label} ({members.filter(m => modeFits(k, m.workMode)).length})</option>
              ))}
            </select>
          </div>
        )}

        <span className="text-[11px] font-bold text-slate-400 ml-auto mr-1">
          Showing {filteredMembers.length} of {members.length}
        </span>

        {(modeFilter !== 'all' || branchFilter !== 'All' || shiftFilter !== 'All' || roleCategoryFilter !== 'All' || statusFilter !== 'All' || searchQuery) && (
          <button
            type="button"
            onClick={() => {
              setModeFilter('all');
              setBranchFilter('All');
              setShiftFilter('All');
              setRoleCategoryFilter('All');
              setStatusFilter('All');
              setSearchQuery('');
            }}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer"
          >
            ✕ Reset Filters
          </button>
        )}
      </div>

      {/* List of Roster Member Rows */}
      <div className="space-y-3">
        {filteredMembers.length === 0 ? (
          <div className="text-center py-12 bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-1.5">
            <Users className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">
              {members.length === 0 ? 'No credentialed staff found for this department' : 'No team members match the current filter'}
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              {members.length === 0 
                ? 'Only real staff accounts created by an Admin with active credentials will appear in the team roster.'
                : 'Try adjusting your search keywords, role, branch, or shift filters.'}
            </p>
            {members.length > 0 && (
              <button 
                onClick={() => { setModeFilter('all'); setSearchQuery(''); setStatusFilter('All'); setRoleCategoryFilter('All'); setBranchFilter('All'); setShiftFilter('All'); }}
                className="mt-2 text-xs text-purple-600 hover:underline font-bold cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          filteredMembers.map((m) => {
            const today = todayStatus(m);
            const isAvailable = today.available;
            const autoUnavailable = !today.available && m.status === 'Available'; // week off / approved leave, not the manual toggle
            const unavailableLabel = `Not Available · ${today.reason || 'On Leave'}`;
            const isLeadershipRole = /head|manager|team lead|\btl\b/i.test(m.role || '');

            return (
              <div
                key={m.id}
                className="group bg-white border border-slate-200/90 hover:border-slate-300 rounded-2xl p-3.5 sm:p-4 shadow-2xs hover:shadow-xs transition-all duration-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
              >
                {/* Left Side */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span 
                    className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                      isAvailable ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'
                    }`} 
                    title={isAvailable ? 'Available' : unavailableLabel}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm sm:text-base font-bold text-[#0f172a] tracking-tight group-hover:text-purple-900 transition-colors">
                        {m.name}
                      </h4>
                      <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                        isLeadershipRole
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-teal-50 text-teal-700 border-teal-200'
                      }`}>
                        {m.role}
                      </span>
                      {showMode && <WorkModeBadge mode={m.workMode} />}
                      {m.branchName && (
                        <span className="text-[11px] font-medium text-slate-500">
                          📍 {m.branchName}
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-400 font-semibold">
                        Shift: {m.shift}
                      </span>
                      {(() => {
                        const mDays = Array.isArray(m.monthlySchedule?.[currentMonthKey]) ? m.monthlySchedule[currentMonthKey] : null;
                        if (mDays && mDays.length > 0) {
                          const wCount = mDays.filter(d => !d.isOff && d.timing !== 'Week Off' && d.timing !== 'On Leave').length;
                          const oCount = mDays.length - wCount;
                          return (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                              📅 {currentMonthName}: {wCount} Work &middot; {oCount} Off
                            </span>
                          );
                        }
                        return null;
                      })()}
                      {longBreaksOf(m).filter((b) => b.to >= todayKey).map((b) => (
                        <span key={b.from} className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-300">
                          Long break: {longBreakDate(b.from)} to {longBreakDate(b.to)}
                        </span>
                      ))}
                    </div>

                    {/* 7-Day Mini Schedule Preview */}
                    <div className="mt-2 flex items-center gap-1 overflow-x-auto py-0.5">
                      {rosterWeekOf(m).map((dayItem, dIdx) => {
                        const isOff = dayItem.timing === 'Week Off' || dayItem.timing === 'On Leave' || dayItem.type === 'off' || dayItem.isOff;
                        // This week's real date for the day (a saved weekly pattern has no date of its own)
                        const dayShort = String(dayItem.day || dayItem.dayName || '').slice(0, 3).toLowerCase();
                        const cal = thisWeekDays.find((w) => String(w.dayName || '').slice(0, 3).toLowerCase() === dayShort) || thisWeekDays[dIdx];
                        const isTodayChip = cal ? Boolean(cal.isToday) : Boolean(dayItem.isToday);
                        return (
                          <span
                            key={dIdx}
                            className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${
                              isTodayChip
                                ? 'bg-teal-600 text-white border-teal-700 ring-1 ring-teal-400 shadow-2xs'
                                : isOff
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                            title={`${dayItem.day || dayItem.dayName || ''}${cal?.dateStr ? ` ${cal.dateStr}` : ''}: ${dayItem.timing || (isOff ? 'Week Off' : 'Work')}`}
                          >
                            {String(dayItem.day || dayItem.dayName || '').slice(0, 3)}{cal?.dateStr ? ` ${cal.dateStr}` : ''}: {dayItem.timing === 'On Leave' ? 'LEAVE' : isOff ? 'OFF' : (dayItem.timing || '10–7')}
                          </span>
                        );
                      })}
                    </div>

                    {showMode && !readOnly && <div><WorkModePicker value={m.workMode} name={m.name} disabled={isSaving} onPick={(k) => handleWorkMode(m, k)} /></div>}

                    {!readOnly && isPartTimeMember(m) && (
                      <div className="mt-2.5 inline-flex items-center gap-1.5 flex-wrap bg-teal-50/80 border border-teal-200 rounded-xl px-2.5 py-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-teal-800 mr-0.5">Duration:</span>
                        <select
                          value={PART_TIME_DURATIONS.includes(partTimeDrafts[m.id] ?? m.shift) ? (partTimeDrafts[m.id] ?? m.shift) : ''}
                          onChange={(e) => {
                            if (e.target.value) setPartTimeDrafts(prev => ({ ...prev, [m.id]: e.target.value }));
                          }}
                          aria-label={`Select duration for ${m.name}`}
                          className="text-[11px] bg-white border border-teal-200 rounded-lg px-2 py-1 font-bold text-slate-700 outline-none focus:border-teal-500"
                        >
                          <option value="">Select duration</option>
                          {PART_TIME_DURATIONS.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={partTimeDrafts[m.id] ?? (m.shift === 'General Shift' ? '' : m.shift || '')}
                          onChange={(e) => setPartTimeDrafts(prev => ({ ...prev, [m.id]: e.target.value }))}
                          placeholder="Type duration (e.g. 4 hrs, 9–1)"
                          aria-label={`Type duration for ${m.name}`}
                          className="w-40 text-[11px] bg-white border border-teal-200 rounded-lg px-2 py-1 font-semibold text-slate-800 outline-none focus:border-teal-500"
                        />
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handlePartTimeDurationUpdate(m)}
                          className="px-3 py-1 bg-[#0d9488] hover:bg-[#0f766e] text-white rounded-lg text-[11px] font-extrabold cursor-pointer disabled:opacity-50 transition-all"
                        >
                          Update
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Side Actions */}
                <div className="flex items-center gap-2.5 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 flex-wrap justify-end flex-shrink-0">
                  {readOnly ? (
                    /* Read-Only: View Schedule Modal */
                    <button
                      type="button"
                      onClick={() => handleOpenScheduleModal(m)}
                      className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-500" />
                      <span>View Month Roster</span>
                    </button>
                  ) : (
                    /* Head / Branch Head: Allocate Monthly Roster Button */
                    <button
                      type="button"
                      onClick={() => handleOpenScheduleModal(m)}
                      className="px-3.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/90 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-2xs"
                    >
                      <Calendar className="w-3.5 h-3.5 text-purple-600" />
                      <span>Allocate Month Roster</span>
                    </button>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => setLongBreakMember(m)}
                      className="px-3.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-2xs"
                    >
                      <CalendarOff className="w-3.5 h-3.5" />
                      <span>Long Break</span>
                    </button>
                  )}

                  {/* Availability Pill: Toggleable only by Head of Trainer */}
                  {readOnly ? (
                    <span 
                      className={`inline-block text-[11px] sm:text-xs font-semibold px-3.5 py-1 rounded-full tracking-wide select-none ${
                        isAvailable 
                          ? 'bg-[#dcfce7] text-[#16a34a] border border-[#bbf7d0]' 
                          : 'bg-[#ffe4e6] text-[#e11d48] border border-[#fecdd3]'
                      }`}
                      title="Availability set by Head of Trainer"
                    >
                      {isAvailable ? 'Available' : unavailableLabel}
                    </span>
                  ) : autoUnavailable ? (
                    <span
                      className="inline-block bg-[#ffe4e6] text-[#e11d48] border border-[#fecdd3] text-[11px] sm:text-xs font-semibold px-3.5 py-1 rounded-full tracking-wide select-none"
                      title={today.reason === 'Week Off' ? 'Today is a week off in this roster' : 'Approved leave today'}
                    >
                      {unavailableLabel}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(m.id, m.status)}
                      className="cursor-pointer transition-transform active:scale-95"
                      title="Click to toggle availability status"
                    >
                      {isAvailable ? (
                        <span className="inline-block bg-[#dcfce7] text-[#16a34a] border border-[#bbf7d0] text-[11px] sm:text-xs font-semibold px-3.5 py-1 rounded-full tracking-wide">
                          Available
                        </span>
                      ) : (
                        <span className="inline-block bg-[#ffe4e6] text-[#e11d48] border border-[#fecdd3] text-[11px] sm:text-xs font-semibold px-3.5 py-1 rounded-full tracking-wide">
                          Not Available · On Leave
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {longBreakMember && (
        <LongBreakModal
          member={longBreakMember}
          onClose={() => setLongBreakMember(null)}
          onSaved={(r, text) => {
            setMembers((prev) => prev.map((x) => (x.id === longBreakMember.id
              ? { ...x, monthlySchedule: r.member?.monthlySchedule || {}, weeklySchedule: r.member?.weeklySchedule || null }
              : x)));
            setLongBreakMember(null);
            showToast(`✓ ${text}`);
            if (onRosterChange) onRosterChange();
          }}
        />
      )}

      {/* Modal for Allocating / Viewing Month Roster */}
      {scheduleModalMember && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl p-5 sm:p-6 max-w-2xl w-full shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 my-auto max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xl">📅</span>
                  <h3 className="font-extrabold text-slate-900 text-base">
                    {readOnly ? 'Month Roster View' : 'Allocate Month Roster'}
                  </h3>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-100 text-purple-800">
                    {scheduleModalMember.name}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">
                    ({scheduleModalMember.role}{scheduleModalMember.branchName ? ` · ${scheduleModalMember.branchName}` : ''})
                  </span>
                </div>
              </div>

              {/* Month Navigator in Modal */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0 mx-2">
                <button
                  type="button"
                  onClick={() => handleModalMonthChange('prev')}
                  className="w-7 h-7 flex items-center justify-center rounded-lg bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition-all cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-black text-slate-800 min-w-[95px] text-center font-mono select-none">
                  {modalMonthName}
                </span>
                <button
                  type="button"
                  onClick={() => handleModalMonthChange('next')}
                  className="w-7 h-7 flex items-center justify-center rounded-lg bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition-all cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setScheduleModalMember(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center text-xs font-bold cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Read-only / Authority notice & Summary Bar */}
            <div className="flex items-center justify-between gap-3 flex-wrap bg-slate-50 p-2.5 rounded-2xl border border-slate-200/80 text-xs shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-slate-500 font-medium">Month Summary:</span>
                <span className="font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  💼 {workDaysInMonth} Work Days
                </span>
                <span className="font-black text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                  🏝️ {offDaysInMonth} Off / Leave
                </span>
              </div>

              {/* View switcher tabs */}
              <div className="flex items-center gap-1 bg-white p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setModalTab('calendar')}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                    modalTab === 'calendar' ? 'bg-purple-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span>Calendar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalTab('weeks')}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                    modalTab === 'weeks' ? 'bg-purple-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Week-wise</span>
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setModalTab('bulk')}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                      modalTab === 'bulk' ? 'bg-purple-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Quick Apply</span>
                  </button>
                )}
              </div>
            </div>

            {/* Modal Body: Scrollable area */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-3 min-h-[280px] max-h-[420px]">
              {/* TAB 1: CALENDAR VIEW */}
              {modalTab === 'calendar' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-500 font-medium">
                    {readOnly ? 'Viewing full schedule for ' : 'Click to change timings or toggle week offs for any day in '}{modalMonthName}:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {editingMonthDays.map((item, idx) => {
                      const isOff = item.timing === 'Week Off' || item.timing === 'On Leave' || item.type === 'off' || item.isOff;
                      return (
                        <div
                          key={item.fullDate || idx}
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-all ${
                            item.isToday
                              ? 'bg-purple-50/70 border-purple-300 ring-1 ring-purple-300'
                              : isOff
                                ? 'bg-rose-50/50 border-rose-200'
                                : 'bg-slate-50/80 border-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                              <span>{item.dayName}, {rosterDateLabel(item)}</span>
                              {item.isToday && (
                                <span className="text-[9px] bg-purple-600 text-white px-1.5 py-0.2 rounded font-mono">Today</span>
                              )}
                            </div>
                            <div className="text-[10px] font-mono mt-0.5">
                              {isOff ? (
                                item.timing === 'On Leave'
                                  ? <span className="text-red-700 font-bold">🩺 {leaveName(item.leaveType)}</span>
                                  : <span className="text-rose-700 font-bold">🏝️ Week Off</span>
                              ) : (
                                <span className="text-emerald-700 font-bold">💼 {item.timing}</span>
                              )}
                            </div>
                          </div>

                          {!readOnly ? (
                            <div className="flex items-center gap-1 flex-wrap justify-end">
                              {(isPartTimeMember(scheduleModalMember) ? PART_TIME_DURATIONS.slice(0, 4) : SHIFT_OPTIONS.map((o) => o.val)).map((sh) => (
                                <button
                                  key={sh}
                                  type="button"
                                  onClick={() => handleMonthDayTimingChange(item.fullDate, sh)}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition-all ${
                                    item.timing === sh && !isOff
                                      ? 'bg-purple-600 text-white shadow-2xs'
                                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {sh}
                                </button>
                              ))}
                              {isPartTimeMember(scheduleModalMember) && (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    value={dayDurationDrafts[item.fullDate] ?? ''}
                                    onChange={(e) => setDayDurationDrafts(prev => ({ ...prev, [item.fullDate]: e.target.value }))}
                                    placeholder="Custom"
                                    className="w-16 px-1.5 py-0.5 text-[10px] bg-white border border-slate-200 rounded font-semibold"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const v = (dayDurationDrafts[item.fullDate] || '').trim();
                                      if (v) handleMonthDayTimingChange(item.fullDate, v);
                                    }}
                                    className="px-1.5 py-0.5 bg-teal-600 text-white rounded text-[10px] font-extrabold cursor-pointer"
                                  >
                                    Set
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => handleMonthDayTimingChange(item.fullDate, 'Week Off')}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition-all ${
                                  isOff
                                    ? 'bg-rose-600 text-white shadow-2xs'
                                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-rose-50 hover:text-rose-700'
                                }`}
                              >
                                Off
                              </button>
                            </div>
                          ) : (
                            <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                              isOff ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {item.timing === 'On Leave' ? 'LEAVE' : isOff ? 'OFF' : item.timing}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 2: WEEK-BY-WEEK */}
              {modalTab === 'weeks' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {monthWeeks.map((wk, wIdx) => (
                      <button
                        key={wIdx}
                        type="button"
                        onClick={() => setSelectedWeekIdx(wIdx)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                          selectedWeekIdx === wIdx
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        Week {wIdx + 1} ({wk[0]?.dayName?.slice(0, 3)} {wk[0]?.day} - {wk[wk.length - 1]?.dayName?.slice(0, 3)} {wk[wk.length - 1]?.day})
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {(monthWeeks[selectedWeekIdx] || []).map((item) => {
                      const isOff = item.timing === 'Week Off' || item.timing === 'On Leave' || item.type === 'off' || item.isOff;
                      return (
                        <div
                          key={item.fullDate}
                          className={`p-3 rounded-2xl border flex items-center justify-between gap-2.5 transition-all ${
                            isOff ? 'bg-rose-50/70 border-rose-200/80' : 'bg-slate-50 border-slate-200/80'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-black text-slate-900 flex items-center gap-2">
                              <span>{item.dayName}, {rosterDateLabel(item)}</span>
                              {item.isToday && (
                                <span className="text-[9px] bg-purple-600 text-white px-1.5 py-0.2 rounded font-mono">Today</span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono mt-0.5">
                              {isOff ? (
                                item.timing === 'On Leave'
                                  ? <span className="text-red-700 font-bold">🩺 {leaveName(item.leaveType)}</span>
                                  : <span className="text-rose-700 font-bold">🏝️ Week Off</span>
                              ) : (
                                <span className="text-emerald-700 font-bold">💼 Work Day ({item.timing})</span>
                              )}
                            </div>
                          </div>

                          {!readOnly ? (
                            <div className="flex items-center gap-1 flex-wrap justify-end">
                              {(isPartTimeMember(scheduleModalMember) ? PART_TIME_DURATIONS : SHIFT_OPTIONS.map((o) => o.val)).map((sh) => (
                                <button
                                  key={sh}
                                  type="button"
                                  onClick={() => handleMonthDayTimingChange(item.fullDate, sh)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition-all ${
                                    item.timing === sh && !isOff
                                      ? 'bg-purple-600 text-white shadow-2xs'
                                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {sh}
                                </button>
                              ))}
                              {isPartTimeMember(scheduleModalMember) && (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    value={dayDurationDrafts[item.fullDate] ?? ''}
                                    onChange={(e) => setDayDurationDrafts(prev => ({ ...prev, [item.fullDate]: e.target.value }))}
                                    placeholder="Type duration"
                                    className="w-24 px-2 py-1 text-[10px] bg-white border border-slate-200 rounded-lg font-semibold"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const v = (dayDurationDrafts[item.fullDate] || '').trim();
                                      if (v) handleMonthDayTimingChange(item.fullDate, v);
                                    }}
                                    className="px-2 py-1 bg-teal-600 text-white rounded-lg text-[10px] font-extrabold cursor-pointer"
                                  >
                                    Update
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => handleMonthDayTimingChange(item.fullDate, 'Week Off')}
                                className={`px-2 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition-all ${
                                  isOff
                                    ? 'bg-rose-600 text-white shadow-2xs'
                                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-rose-50 hover:text-rose-700'
                                }`}
                              >
                                Week Off
                              </button>
                            </div>
                          ) : (
                            <span className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold ${
                              isOff ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {item.timing === 'On Leave' ? leaveName(item.leaveType) : isOff ? 'Week Off' : item.timing}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 3: QUICK BULK APPLY */}
              {!readOnly && modalTab === 'bulk' && (
                <div className="p-4 bg-purple-50/60 rounded-2xl border border-purple-200/80 space-y-4">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-purple-700" />
                    <h4 className="text-xs font-black text-purple-950 uppercase tracking-wide">
                      Bulk Auto-Apply for {modalMonthName}
                    </h4>
                  </div>
                  <p className="text-xs text-slate-600">
                    Quickly configure the default working shift and weekly off days for {scheduleModalMember.name} across the whole month.
                  </p>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-700">
                      {isPartTimeMember(scheduleModalMember) ? '1. Select or Type Part-Time Duration:' : '1. Select Standard Work Shift:'}
                    </label>
                    <div className="flex items-center gap-2 flex-wrap">
                      {(isPartTimeMember(scheduleModalMember) ? PART_TIME_DURATIONS.map(d => ({ val: d, label: d })) : SHIFT_OPTIONS).map(s => (
                        <button
                          key={s.val}
                          type="button"
                          onClick={() => setBulkShift(s.val)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            bulkShift === s.val
                              ? 'bg-purple-700 text-white shadow-xs'
                              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                    {isPartTimeMember(scheduleModalMember) && (
                      <div className="pt-1.5 flex items-center gap-2">
                        <input
                          type="text"
                          value={bulkShift}
                          onChange={(e) => setBulkShift(e.target.value)}
                          placeholder="Or type custom duration / timing (e.g. 4 hrs/day, 9–1)"
                          className="w-full max-w-sm px-3 py-1.5 rounded-xl bg-white border border-purple-200 text-xs font-semibold text-slate-800 outline-none focus:border-purple-500"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-700">2. Select Regular Weekly Off Days:</label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => {
                        const selected = bulkOffDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              setBulkOffDays(prev => 
                                prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
                              );
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                              selected
                                ? 'bg-rose-600 text-white shadow-xs'
                                : 'bg-white text-slate-600 border border-slate-200 hover:bg-rose-50 hover:text-rose-700'
                            }`}
                          >
                            {day} {selected ? '✓' : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyBulkToMonth}
                    className="w-full py-2.5 bg-purple-700 hover:bg-purple-800 text-white text-xs font-extrabold rounded-xl transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>⚡ Apply Pattern to All Days in {modalMonthName}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center gap-3 pt-3 border-t border-slate-100 shrink-0">
              {readOnly ? (
                <button
                  type="button"
                  onClick={() => setScheduleModalMember(null)}
                  className="w-full py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs transition-all cursor-pointer"
                >
                  Close
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setScheduleModalMember(null)}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSaveMonthSchedule}
                    className="flex-1 py-2.5 bg-purple-700 hover:bg-purple-800 disabled:bg-purple-400 text-white font-extrabold rounded-xl text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSaving ? 'Saving Roster...' : `Save ${modalMonthName} Roster`}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
