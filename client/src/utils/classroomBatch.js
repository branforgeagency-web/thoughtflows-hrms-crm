// Shared by the class room and the projector screen
export function isClassroomBatch(batch) {
  const list = batch?.students || [];
  if (list.length) {
    const classroom = list.filter((s) => String(s.mode || '').toLowerCase() === 'classroom' || /offline/i.test(s.mode || '')).length;
    return classroom > list.length / 2;
  }
  return String(batch?.mode || '').toLowerCase() === 'classroom';
}
