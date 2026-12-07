import { useState, useEffect, useRef, useCallback } from 'react';
import {
  getMyAttendance,
  startMyWork,
  closeMyWork,
  updateMyAttendanceLocation,
  onDataUpdate
} from '../services/api';
import { fetchCurrentLocation } from '../utils/geolocation';
import { localDateKey } from '../utils/dateUtils';

export const formatWorkTimeDisplay = (timeVal) => {
  if (!timeVal) return '';
  if (typeof timeVal === 'string' && (timeVal.includes('AM') || timeVal.includes('PM') || /^\d{1,2}:\d{2}$/.test(timeVal))) {
    return timeVal;
  }
  try {
    const d = new Date(timeVal);
    if (isNaN(d.getTime())) return String(timeVal);
    return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  } catch {
    return String(timeVal);
  }
};

/**
 * Shared work session, attendance, break sync, and login/logout confirmation
 * state for staff dashboards (Training & HR).
 */
export function useWorkSession({
  enabled = true,
  userName = '',
  branch = '',
  onLogout,
  onClose,
  showToast
}) {
  const userKey = String(userName || 'anon').trim().toLowerCase().replace(/\s+/g, '_');
  const breakStartKey = `thoughtflows_break_start_${userKey}`;

  const [todayKey, setTodayKey] = useState(() => localDateKey());
  useEffect(() => {
    const t = setInterval(() => setTodayKey(localDateKey()), 60000);
    return () => clearInterval(t);
  }, []);

  // Break timer state synced with <BreakControl />
  const [breakStartTime, setBreakStartTime] = useState(() => {
    try {
      const saved = localStorage.getItem(breakStartKey);
      return saved ? parseInt(saved, 10) : null;
    } catch { return null; }
  });
  const [breakSeconds, setBreakSeconds] = useState(0);
  const [accumulatedBreak, setAccumulatedBreak] = useState(() => {
    try {
      const saved = localStorage.getItem(`thoughtflows_break_acc_${userKey}_${localDateKey()}`);
      return saved ? parseInt(saved, 10) : 0;
    } catch { return 0; }
  });
  const [isOnBreak, setIsOnBreak] = useState(() => Boolean(breakStartTime));

  const breakDayRef = useRef(localDateKey());
  useEffect(() => {
    if (breakDayRef.current === todayKey) return;
    breakDayRef.current = todayKey;
    if (!isOnBreak) setAccumulatedBreak(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey]);

  useEffect(() => {
    if (!isOnBreak) {
      setBreakSeconds(0);
      return undefined;
    }
    let start = breakStartTime;
    if (!start) {
      start = Date.now();
      setBreakStartTime(start);
      try { localStorage.setItem(breakStartKey, String(start)); } catch (_) {}
    }
    const tick = () => {
      setBreakSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isOnBreak, breakStartTime, breakStartKey]);

  // Official work session & attendance state
  const [attendanceRecord, setAttendanceRecord] = useState(null);
  const [sessionStatus, setSessionStatus] = useState('Not Started'); // 'Not Started' | 'In Progress' | 'Completed'
  const [workStartTime, setWorkStartTime] = useState(null);
  const [workEndTime, setWorkEndTime] = useState(null);
  const [workingDurationText, setWorkingDurationText] = useState('0 hrs 0 mins');
  const [workingMinutes, setWorkingMinutes] = useState(0);

  const [showStartWorkModal, setShowStartWorkModal] = useState(false);
  const [showCloseWorkModal, setShowCloseWorkModal] = useState(false);
  const [workModalLoading, setWorkModalLoading] = useState(false);

  const loadAttendance = useCallback(async (promptIfNew = true) => {
    if (!enabled || !userName) return;
    try {
      const rec = await getMyAttendance(branch);
      if (!rec) return;
      setAttendanceRecord(rec);
      const sStatus = rec.sessionStatus || (rec.workEndTime ? 'Completed' : rec.workStartTime ? 'In Progress' : 'Not Started');
      setSessionStatus(sStatus);
      setWorkStartTime(rec.workStartTime || null);
      setWorkEndTime(rec.workEndTime || null);
      setWorkingMinutes(rec.calculatedWorkingMinutes || rec.workingMinutes || 0);
      setWorkingDurationText(rec.durationText || '0 hrs 0 mins');

      if (rec.status === 'break' && rec.breakStartedAt && !isOnBreak) {
        const start = new Date(rec.breakStartedAt).getTime();
        setBreakStartTime(start);
        try { localStorage.setItem(breakStartKey, String(start)); } catch (_) {}
        setIsOnBreak(true);
      } else if (rec.status === 'in' && isOnBreak) {
        try { localStorage.removeItem(breakStartKey); } catch (_) {}
        setBreakStartTime(null);
        setIsOnBreak(false);
      }
      if (typeof rec?.breakMinutes === 'number' && rec.breakMinutes * 60 > accumulatedBreak) {
        setAccumulatedBreak(rec.breakMinutes * 60);
      }

      const dismissedKey = `thoughtflows_start_work_dismissed_${userKey}_${localDateKey()}`;
      let dismissed = false;
      try { dismissed = sessionStorage.getItem(dismissedKey) === 'true'; } catch (_) {}
      if (promptIfNew && sStatus === 'Not Started' && !dismissed) {
        setShowStartWorkModal(true);
      }

      if (!rec.loginLocation && (sStatus === 'In Progress' || rec.workStartTime)) {
        fetchCurrentLocation({ timeoutMs: 4000 })
          .then((loc) => {
            if (loc?.success) {
              updateMyAttendanceLocation(loc)
                .then((updated) => { if (updated) setAttendanceRecord(updated); })
                .catch(() => {});
            }
          })
          .catch(() => {});
      }
    } catch (e) {
      console.warn('Failed to fetch attendance state:', e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, userName, branch, userKey, breakStartKey]);

  useEffect(() => {
    loadAttendance(true);
  }, [loadAttendance]);

  // Keep synced if BreakControl or another tab updates attendance
  useEffect(() => {
    if (!enabled) return undefined;
    return onDataUpdate((entity) => {
      if (entity === 'attendance') loadAttendance(false);
    });
  }, [enabled, loadAttendance]);

  // Live Working Hours Duration timer while session is 'In Progress'
  useEffect(() => {
    if (sessionStatus !== 'In Progress' || !workStartTime) return undefined;
    const calcDuration = () => {
      try {
        const startMs = new Date(workStartTime).getTime();
        if (isNaN(startMs)) return;
        const diffMins = Math.max(0, Math.floor((Date.now() - startMs) / 60000));
        const netMins = Math.max(
          0,
          diffMins - Math.floor(accumulatedBreak / 60) - (isOnBreak ? Math.floor(breakSeconds / 60) : 0)
        );
        setWorkingMinutes(netMins);
        const hours = Math.floor(netMins / 60);
        const mins = netMins % 60;
        setWorkingDurationText(`${hours} hr${hours === 1 ? '' : 's'} ${mins} min${mins === 1 ? '' : 's'}`);
      } catch (_) {}
    };
    calcDuration();
    const interval = setInterval(calcDuration, 30000);
    return () => clearInterval(interval);
  }, [sessionStatus, workStartTime, accumulatedBreak, isOnBreak, breakSeconds]);

  const handleConfirmStartWork = async (passedLocation) => {
    setWorkModalLoading(true);
    try {
      const loc = passedLocation || (await fetchCurrentLocation({ timeoutMs: 3500 }).catch(() => null));
      const res = await startMyWork(branch, loc);
      setAttendanceRecord(res);
      setSessionStatus('In Progress');
      setWorkStartTime(res.workStartTime || new Date().toISOString());
      setWorkEndTime(res.workEndTime || null);
      if (typeof res?.breakMinutes === 'number' && res.breakMinutes * 60 > accumulatedBreak) {
        setAccumulatedBreak(res.breakMinutes * 60);
      }
      setWorkingDurationText(res.durationText || '0 hrs 1 min');
      setShowStartWorkModal(false);
      const locNote = res.loginAddress || res.loginLocation?.address ? ` · 📍 ${res.loginAddress || res.loginLocation?.address}` : '';
      showToast?.(`✓ Work started at ${res.checkIn || formatWorkTimeDisplay(res.workStartTime)}${locNote}!`);
    } catch (err) {
      showToast?.(`⚠ Could not record start work: ${err?.response?.data?.error || err.message}`);
    } finally {
      setWorkModalLoading(false);
    }
  };

  const handleCancelStartWork = () => {
    setShowStartWorkModal(false);
    try {
      sessionStorage.setItem(`thoughtflows_start_work_dismissed_${userKey}_${localDateKey()}`, 'true');
    } catch (_) {}
    showToast?.('Work session not started. Click "Start Work" when you are ready.');
  };

  const signOutNow = useCallback((skipCloseWork = false) => {
    if (onLogout) onLogout({ skipCloseWork });
    else if (onClose) onClose();
  }, [onLogout, onClose]);

  const handleLogoutClick = () => {
    if (!enabled) { signOutNow(false); return; }
    if (sessionStatus === 'In Progress') setShowCloseWorkModal(true);
    else signOutNow(true);
  };

  const handleCancelCloseWork = () => {
    setShowCloseWorkModal(false);
    showToast?.('Work session remains active.');
  };

  const handleConfirmCloseWork = async (_summaryOverride, passedLocation) => {
    setWorkModalLoading(true);
    try {
      const loc = passedLocation || (await fetchCurrentLocation({ timeoutMs: 3500 }).catch(() => null));
      const res = await closeMyWork(branch, loc);
      setAttendanceRecord(res);
      setSessionStatus('Completed');
      setWorkEndTime(res.workEndTime || new Date().toISOString());
      setWorkingDurationText(res.durationText || workingDurationText);
      setShowCloseWorkModal(false);
      try { localStorage.removeItem(breakStartKey); } catch (_) {}
      setBreakStartTime(null);
      setIsOnBreak(false);
      const locNote = res.logoutAddress || res.logoutLocation?.address ? ` (📍 ${res.logoutAddress || res.logoutLocation?.address})` : '';
      showToast?.(`✓ Today's work closed successfully! Total Duration: ${res.durationText || workingDurationText}${locNote}`);
      setTimeout(() => signOutNow(true), 700);
    } catch (err) {
      showToast?.(`⚠ Error closing work: ${err?.response?.data?.error || err.message}`);
    } finally {
      setWorkModalLoading(false);
    }
  };

  const breakRef = useRef(null);
  const onBreakState = useCallback(({ onBreak, startedAt, accumulatedSecs }) => {
    setIsOnBreak(onBreak);
    setBreakStartTime(onBreak ? startedAt : null);
    if (!onBreak) setBreakSeconds(0);
    setAccumulatedBreak(accumulatedSecs || 0);
    try {
      if (onBreak && startedAt) localStorage.setItem(breakStartKey, String(startedAt));
      else localStorage.removeItem(breakStartKey);
      localStorage.setItem(`thoughtflows_break_acc_${userKey}_${localDateKey()}`, String(accumulatedSecs || 0));
    } catch (_) {}
  }, [breakStartKey, userKey]);

  return {
    attendanceRecord,
    sessionStatus,
    workStartTime,
    workEndTime,
    workingDurationText,
    workingMinutes,
    isOnBreak,
    breakRef,
    onBreakState,
    showStartWorkModal,
    setShowStartWorkModal,
    showCloseWorkModal,
    setShowCloseWorkModal,
    workModalLoading,
    handleConfirmStartWork,
    handleCancelStartWork,
    handleLogoutClick,
    handleCancelCloseWork,
    handleConfirmCloseWork,
    signOutNow
  };
}
