// Call Allocate → the enquiry in the chosen HR's pipeline.
// Decides what to do with the number that was allocated:
//   create   — not in the CRM: a new enquiry in the HR's New column
//   assign   — an enquiry nobody owns: given to this HR
//   update   — already this HR's enquiry: note added, follow-up due today, reopened if finished
//   other    — another HR's enquiry: left with them (moving it is Transfer's job)
//   student  — already admitted: no enquiry is made
const FINISHED_STAGES = ['done', 'closed', 'admitted'];
const FINISHED_FU = ['done', 'no_followup_needed', 'not_interested'];
const FINISHED_NOTE = /No Follow-up Needed - Done|Not Interested - Done|\[Follow-up Done/;
const low = (v) => String(v || '').toLowerCase();

// Same rule as the pipeline's Done column
export const isFinishedLead = (l) => FINISHED_STAGES.includes(low(l.stage)) || low(l.status) === 'completed'
  || FINISHED_FU.includes(low(l.followUpStatus)) || /follow-up done|no follow|not interest/.test(low(l.decisionStatus))
  || FINISHED_NOTE.test(String(l.followUpNote || l.notes || ''));

export function planCallLead({ student, lead, owner = '', isMine = false }) {
  if (student || lead?.admittedStudentId) return 'student';
  if (!lead) return 'create';
  if (!owner) return 'assign';
  return isMine ? 'update' : 'other';
}

// Changes to an enquiry that is already in the CRM ('assign' / 'update')
export function callLeadChanges(lead, { hrName, note, today, assign }) {
  const finished = isFinishedLead(lead);
  // The words that mark a card as finished must not keep a reopened one in Done
  const old = String(lead.followUpNote || lead.notes || '')
    .replace(/(No Follow-up Needed|Not Interested) - Done/g, '$1 (earlier)').replace(/\[Follow-up Done/g, '[Earlier follow-up done');
  const set = { followUpNote: [note, old].filter(Boolean).join(' | ').slice(0, 2000) };
  if (assign) { set.counselorAssigned = hrName; set.allocatedTo = hrName; }
  if (finished) Object.assign(set, { stage: 'new', status: 'pending', followUpStatus: '', decisionStatus: '' });
  // A follow-up already planned for a later day is kept
  if (finished || !lead.followUpDate || lead.followUpDate < today) { set.followUpDate = today; set.followUpTime = ''; }
  return set;
}
