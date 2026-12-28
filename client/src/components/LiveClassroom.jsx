import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, AlertCircle, Video } from 'lucide-react';
import useBackGuard from '../utils/backGuard';
import { liveRoom } from '../services/api';

// ThoughtFlows Live Classroom — replaces the embedded Zoom meeting for live
// classes. The server issues a short-lived LiveKit token for this person:
//   trainer → GET  /trainer/live-class/:id/join       (host / room admin)
//   student → POST /student-portal/live-class/join    (participant, join logged)
const LiveClassroomCall = lazy(() => import('./LiveClassroomCall'));

const errText = (e) => e?.response?.data?.error || e?.message || 'Could not open the classroom';

export default function LiveClassroom({
  // async () => { provider: 'livekit', serverUrl, token }
  getJoinDetails,
  isHost = false,
  // Show the student "Raise hand" button (default: everyone who is not the host).
  // Observers pass false.
  canRaiseHand,
  height = '100%',
  // Meetings: the full meeting screen (meeting/MeetingRoom.jsx). An object of actions for its
  // toolbar: { meeting, onLeave, onManageHosts, onCopyLink, onConnected }, all optional
  meeting = null,
  // Host starts with the camera on? Live classes pass false (screen share only).
  startCamera,
  // Called when the person leaves, or the trainer ends the class for everyone
  onLeft
}) {
  const getJoinRef = useRef(getJoinDetails);
  getJoinRef.current = getJoinDetails;
  const onLeftRef = useRef(onLeft);
  onLeftRef.current = onLeft;
  const runRef = useRef(0);
  const [status, setStatus] = useState('loading'); // loading | waiting | ready | left | error
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');
  // The group (breakout room) this person is in: { token, serverUrl, group: { n, name } }
  const [group, setGroup] = useState(null);

  const join = useCallback(async (asking) => {
    const run = ++runRef.current;
    if (asking !== true) setStatus('loading'); // true = asking again from the waiting room
    setError('');
    setDetails(null);
    setGroup(null);
    try {
      const d = await getJoinRef.current?.();
      if (run !== runRef.current) return;
      if (d?.waiting) { // the host lets people in one by one: ask again until then
        setStatus('waiting');
        setTimeout(() => { if (run === runRef.current) join(true); }, 4000);
        return;
      }
      if (!d?.token || !d?.serverUrl) throw new Error(d?.error || 'The classroom did not return a join token');
      setDetails(d);
      setStatus('ready');
    } catch (e) {
      if (run !== runRef.current) return;
      setError(errText(e));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    join();
    return () => { runRef.current += 1; };
  }, [join]);

  const onLeftMeeting = useRef(false);
  onLeftMeeting.current = Boolean(meeting);
  const groupRef = useRef(null);
  groupRef.current = group;
  const handleDisconnected = useCallback((reason) => {
    // A group was closed: back to the main class. 1 = this person pressed Leave, 4 = removed by the host
    if (groupRef.current && ![1, 4].includes(reason)) { setGroup(null); return; }
    setGroup(null);
    if (reason === 4) { setDetails(null); setError(`The host removed you from this ${onLeftMeeting.current ? 'meeting' : 'class'}.`); setStatus('error'); if (onLeftMeeting.current) onLeftRef.current?.(reason); return; }
    setStatus('left');
    setDetails(null);
    onLeftRef.current?.(reason);
  }, []);

  // Back button during a class: ask, instead of dropping out of the class
  const [askLeave, setAskLeave] = useState(false);
  const inCall = status === 'ready';
  useBackGuard(inCall, () => { setAskLeave(true); });
  useEffect(() => { if (!inCall) setAskLeave(false); }, [inCall]);
  const leave = () => { setAskLeave(false); if (meeting?.onLeave) meeting.onLeave(); else handleDisconnected(1); };
  // Refresh / closing the tab during a class: the browser asks first (meetings go straight back in)
  useEffect(() => {
    if (!inCall || meeting) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [inCall, Boolean(meeting)]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleError = useCallback((e) => {
    setError(errText(e));
    setStatus('error');
  }, []);

  const mainToken = details?.token;
  const groups = useMemo(() => ({
    current: group?.group || null,
    join: async (n) => { setGroup(await liveRoom('groups-join', mainToken, { n })); },
    main: () => setGroup(null)
  }), [group, mainToken]);
  const at = group || details;

  return (
    <div className="relative w-full rounded-2xl overflow-hidden bg-[#030b0f] text-white" style={{ height }}>
      {status === 'ready' && details && (
        <Suspense fallback={<Centered><RefreshCw className="w-6 h-6 animate-spin text-teal-400" /><span>Loading classroom…</span></Centered>}>
          <LiveClassroomCall
            key={at.token}
            serverUrl={at.serverUrl}
            token={at.token}
            groups={groups}
            isHost={isHost}
            startCamera={startCamera}
            canRaiseHand={canRaiseHand}
            meeting={meeting}
            onDisconnected={handleDisconnected}
            onError={handleError}
          />
        </Suspense>
      )}

      {askLeave && createPortal(
        <div className="fixed inset-0 grid place-items-center bg-black/60 p-4" style={{ zIndex: 2147483002 }}>
          <div role="alertdialog" aria-label="Leave the class?" className="w-full max-w-sm rounded-2xl bg-white p-5 text-center text-slate-900 shadow-2xl">
            <p className="text-base font-bold">You are still in the {meeting ? 'meeting' : 'class'}</p>
            <p className="mt-1 text-sm text-slate-600">Do you want to leave it?</p>
            <div className="mt-4 flex gap-2">
              <button type="button" autoFocus onClick={() => setAskLeave(false)} className="flex-1 rounded-xl bg-teal-700 py-3 text-sm font-bold text-white hover:bg-teal-600">Stay</button>
              <button type="button" onClick={leave} className="flex-1 rounded-xl border border-slate-300 py-3 text-sm font-bold text-rose-700 hover:bg-rose-50">Leave</button>
            </div>
          </div>
        </div>,
        document.fullscreenElement || document.body
      )}

      {status === 'waiting' && (
        <Centered>
          <RefreshCw className="w-6 h-6 animate-spin text-teal-400" />
          <span className="font-semibold text-white">Please wait. {meeting ? 'The host' : 'Your trainer'} will let you in soon.</span>
          <span className="text-xs text-slate-400">Keep this page open.</span>
          {onLeft && <button onClick={() => { runRef.current += 1; setStatus('left'); onLeft(1); }} className="mt-1 px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-xs font-bold cursor-pointer">Leave</button>}
        </Centered>
      )}

      {status === 'loading' && (
        <Centered><RefreshCw className="w-6 h-6 animate-spin text-teal-400" /><span>Connecting to the classroom…</span></Centered>
      )}

      {status === 'left' && (
        <Centered>
          <Video className="w-8 h-8 text-teal-400" />
          <span className="font-semibold">You are out of the classroom</span>
          {isHost && <span className="text-xs text-slate-400">The class is still live for students until you click End Class.</span>}
          <button onClick={join} className="mt-1 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-bold cursor-pointer">Rejoin classroom</button>
        </Centered>
      )}

      {status === 'error' && (
        <Centered>
          <AlertCircle className="w-8 h-8 text-rose-400" />
          <span className="font-semibold text-center max-w-md">{error}</span>
          <button onClick={join} className="mt-1 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-bold cursor-pointer">Try again</button>
        </Centered>
      )}
    </div>
  );
}

function Centered({ children }) {
  return <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-slate-300 p-6">{children}</div>;
}
