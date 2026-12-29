// Which trainers a Trainer Manager looks after (Trainer Manager dashboard).
const low = (v) => String(v || '').toLowerCase().trim();

// A part-time trainer nobody is set for yet: shown to every manager, so they are never missed.
// Their branch does not widen the manager's own branches (students, batches, demos).
export const isUnassignedPartTimer = (t) => Boolean(t.partTime) && !t.managerId && !low(t.managerName) && !t.teamLeadId && !low(t.teamLeadName);

// manager: { id, name, branches: [lower case] } · teamLeads: [{ id, name, managerId, managerName }]
export function managerHasTrainer(t, manager, teamLeads = []) {
  const isMe = (id, name) => Boolean((manager.id && id && String(id) === String(manager.id)) || (manager.name && low(name) && low(name) === low(manager.name)));
  // Set under Trainer Mapping: the trainer's own manager
  if (isMe(t.managerId, t.managerName) || isMe(t.reportingManagerId, '')) return true;
  // … or the manager of the trainer's Team Lead
  const tl = teamLeads.find((x) => (t.teamLeadId && String(x.id) === String(t.teamLeadId)) || (t.teamLeadName && low(x.name) === low(t.teamLeadName)));
  if (tl && isMe(tl.managerId, tl.managerName)) return true;
  const branch = low(t.branchName || t.branch);
  if (branch && (manager.branches || []).some((b) => branch.includes(b))) return true;
  // As soon as a manager or Team Lead is set, only that manager sees them.
  return isUnassignedPartTimer(t);
}
