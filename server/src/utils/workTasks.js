// One task can take several hours of the 8-hour work plan (2, 4, 8 … hours). The day is still
// stored hour by hour, so planned / actual hours and utilization % need no special case: the
// hours of one task share a taskId and always have the same plan, status and work done.
// Breaks inside a task are skipped (09:00–06:00 with lunch = 8 hours).
const isOff = (s) => s.slotType === 'break' || s.slotType === 'leave';
const inOrder = (slots) => [...slots].sort((a, b) => a.slotIndex - b.slotIndex);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// Every hour of the task this hour belongs to
export function taskSlots(slots, slotIndex) {
  const slot = slots.find((s) => s.slotIndex === slotIndex);
  if (!slot) return [];
  return slot.taskId ? inOrder(slots.filter((s) => s.taskId === slot.taskId)) : [slot];
}

// "09:00 AM - 10:00 AM" … "12:00 PM - 01:00 PM" → "09:00 AM - 01:00 PM"
export function taskTime(list) {
  if (list.length < 2) return list[0]?.timeSlot || '';
  return `${list[0].timeSlot.split(' - ')[0]} - ${list[list.length - 1].timeSlot.split(' - ').pop()}`;
}

// Ids are only unique inside one day: 't' + first hour. A one-hour task has none.
function renumber(slots) {
  const groups = new Map();
  inOrder(slots).forEach((s) => { if (s.taskId) groups.set(s.taskId, [...(groups.get(s.taskId) || []), s]); });
  groups.forEach((list) => list.forEach((s) => { s.taskId = list.length > 1 ? `t${list[0].slotIndex}` : ''; }));
}

function pick(slots, slotIndex, hours) {
  const current = taskSlots(slots, slotIndex);
  if (!current.length) throw fail(`Slot with index ${slotIndex} not found.`, 404);
  const want = hours === undefined || hours === null ? current.length : Number(hours);
  if (!Number.isInteger(want) || want < 1 || want > 8) throw fail('A task can be 1 to 8 hours.');
  const start = current[0];
  const target = [start, ...inOrder(slots).filter((s) => s.slotIndex > start.slotIndex && !isOff(s))].slice(0, want);
  if (target.length < want) throw fail(`Only ${target.length} working hour(s) are left from ${start.timeSlot.split(' - ')[0]}. Choose fewer hours or start earlier.`);
  return { target, grew: target.some((s) => !current.includes(s)), rest: current.filter((s) => !target.includes(s)) };
}

const clearProgress = (s) => { s.status = 'Pending'; s.actualWork = ''; s.remarks = ''; s.completedAt = undefined; };

// Plan one task of `hours` hours starting at slotIndex
export function planTask(slots, { slotIndex, hours, plannedTask = '', relatedEntity = '', relatedEntityType = 'general', slotType = 'working', by = '' }) {
  const off = slotType === 'break';
  const { target, grew, rest } = pick(slots, slotIndex, off ? 1 : hours);
  target.forEach((s) => {
    const wasOff = isOff(s);
    Object.assign(s, { taskId: 'new', plannedTask, relatedEntity, relatedEntityType, slotType, plannedHours: off ? 0 : 1, plannedBy: by });
    // Hours were added to the task, so what was marked for the shorter one no longer holds
    if (off || grew || wasOff) clearProgress(s);
    if (off) s.status = 'Break';
  });
  rest.forEach((s) => { clearProgress(s); Object.assign(s, { taskId: '', plannedTask: '', relatedEntity: '', relatedEntityType: 'general' }); });
  renumber(slots);
  return target;
}

// Record the work done. With fewer hours than planned, the remaining hours stay as a pending task.
export function updateTask(slots, { slotIndex, hours, status, actualWork, remarks, relatedEntity, relatedEntityType, by = '' }) {
  const { target, rest } = pick(slots, slotIndex, hours);
  const first = target[0];
  const values = {
    plannedTask: first.plannedTask, plannedBy: first.plannedBy, updatedBy: by, taskId: 'new',
    status: status ?? first.status,
    actualWork: String(actualWork ?? first.actualWork ?? ''),
    remarks: String(remarks ?? first.remarks ?? ''),
    relatedEntity: String(relatedEntity ?? first.relatedEntity ?? ''),
    relatedEntityType: relatedEntityType ?? first.relatedEntityType
  };
  target.forEach((s) => Object.assign(s, values, { completedAt: values.status === 'Completed' ? new Date() : undefined }));
  rest.forEach((s) => { clearProgress(s); s.taskId = 'rest'; });
  renumber(slots);
  return target;
}
