// Who belongs to which of the two top desks. Same rules as client/src/utils/leadershipAccess.js:
//   Leadership Hub     the founders' figures: Founder, Director, CEO, Owner (Admin can view it)
//   Operational Head   every other leadership login
// A director of one department (Marketing Director) is not one of the founders.
export const isFounderLogin = (u = {}) => (/founder|\bceo\b|owner/i.test(String(u.role || ''))
  || (/director/i.test(String(u.role || '')) && ['leadership', 'admin'].includes(String(u.department || '').toLowerCase())))
  && !/operation|regional|branch|business\s*lead/i.test(String(u.role || ''));
// May read the Leadership Hub's figures
export const isFounderViewer = (u = {}) => isFounderLogin(u) || /\badmin\b/i.test(String(u.role || ''))
  || (String(u.department || '').toLowerCase() === 'admin' && !/branch|business\s*lead/i.test(String(u.role || '')));
