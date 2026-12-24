// One task can take several hours of the day plan; its hours share a taskId.
// Saving is done by the server (server/src/utils/workTasks.js) — this file only shows it.
export const TASK_HOURS = [1, 2, 3, 4, 6, 8];
export const hoursLabel = (h) => `${h} hr${h === 1 ? '' : 's'}`;
const isOff = (s) => s.slotType === 'break' || s.slotType === 'leave';

export const taskTime = (list) => (list.length < 2
  ? list[0]?.timeSlot || ''
  : `${list[0].timeSlot.split(' - ')[0]} - ${list[list.length - 1].timeSlot.split(' - ').pop()}`);

// One row per task: the first hour of the task, with its full time and number of hours
export function taskRows(slots = []) {
  const rows = [];
  const byId = new Map();
  slots.forEach((s, i) => {
    const slot = { ...s, slotIndex: s.slotIndex ?? i };
    if (slot.taskId && byId.has(slot.taskId)) { byId.get(slot.taskId).hoursList.push(slot); return; }
    const row = { ...slot, hoursList: [slot] };
    if (slot.taskId) byId.set(slot.taskId, row);
    rows.push(row);
  });
  return rows.map((r) => ({ ...r, hours: r.hoursList.length, timeSlot: taskTime(r.hoursList), lastIndex: r.hoursList[r.hoursList.length - 1].slotIndex }));
}

// Working hours a task starting here can take, in order
export const hoursFrom = (slots = [], slotIndex = 0) => slots.filter((s) => s.slotIndex === slotIndex || (s.slotIndex > slotIndex && !isOff(s)));

// Other planned tasks that a task of `hours` hours from here would replace
export function replacedTasks(slots, slotIndex, hours) {
  const covered = new Set(hoursFrom(slots, slotIndex).slice(0, hours).map((s) => s.slotIndex));
  return taskRows(slots).filter((r) => r.slotIndex !== slotIndex && r.plannedTask && r.hoursList.some((s) => covered.has(s.slotIndex)));
}

// Group a full day's hours into tasks of `hours` hours each
export function splitDay(slots, hours) {
  const working = slots.filter((s) => !isOff(s));
  const idOf = new Map();
  for (let i = 0; i < working.length; i += hours) {
    const block = working.slice(i, i + hours);
    block.forEach((s) => idOf.set(s.slotIndex, { taskId: block.length > 1 ? `t${block[0].slotIndex}` : '', no: i / hours + 1 }));
  }
  return slots.map((s) => ({ ...s, taskId: idOf.get(s.slotIndex)?.taskId || '', taskNo: idOf.get(s.slotIndex)?.no || 0 }));
}
