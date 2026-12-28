// A demo can be booked with several possible times. The Trainer Head fixes one of them
// (timeSlot) when a trainer is assigned; until then every choice is shown.
export const demoTimeOptions = (d) => {
  const list = (d?.timeSlots || []).filter(Boolean);
  return list.length > 1 ? list : [];
};
export const demoTimeOpen = (d) => !d?.trainerId && demoTimeOptions(d).length > 0;
export const demoTimeText = (d, fallback = 'General') => (demoTimeOpen(d) ? demoTimeOptions(d).join(' or ') : d?.timeSlot || d?.time || fallback);

// The best time for a trainer: the one already picked when they are free then, else their first free one
export const demoTimeForTrainer = (d, trainerId, picked) => {
  const free = (d?.availableTrainersAtBooking || []).find((t) => t.trainerId === trainerId)?.slots || [];
  return !free.length || free.includes(picked) ? picked : free[0];
};
