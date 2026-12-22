import { useEffect, useMemo, useState } from 'react';
import { getBatchTimings } from '../services/api';
import { withLiveSlots, getAvailableTimingSlots, otherTimingSlots } from '../constants/batchTimings';

// Batch timings for the enquiry / registration forms: the printed timetable plus every
// running batch trainers have in the app (so a new batch shows here by itself).
const TTL_MS = 60 * 1000;
let cache = null; // { at, promise }
function loadLive() {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.promise;
  const entry = { at: Date.now(), promise: getBatchTimings() };
  cache = entry;
  entry.promise.catch(() => { if (cache === entry) cache = null; });
  return entry.promise;
}

export default function useTimingSlots({ course = '', mode = '', branch = '' } = {}) {
  const [live, setLive] = useState([]);
  useEffect(() => {
    let alive = true;
    // If it cannot load, the forms still work with the printed timetable
    loadLive().then((rows) => { if (alive && Array.isArray(rows)) setLive(rows); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const allSlots = useMemo(() => withLiveSlots(live), [live]);
  const availableSlots = useMemo(() => getAvailableTimingSlots({ course, mode, branch, slots: allSlots }), [course, mode, branch, allSlots]);
  const otherSlots = useMemo(() => otherTimingSlots(allSlots, availableSlots, branch), [allSlots, availableSlots, branch]);
  return { availableSlots, otherSlots, allSlots };
}
