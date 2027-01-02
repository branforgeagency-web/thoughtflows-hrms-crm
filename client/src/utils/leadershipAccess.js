// Who belongs to which of the two top desks. Same rules as the server (server/src/utils/leadershipAccess.js):
//   Leadership Hub ('leadership')     the founders' figures: Founder, Director, CEO, Owner
//   Operational Head ('operations')   every other leadership login; a Branch Manager sees only their own branch there
// Admin can open both.
const roleOf = (u) => String(u?.role || '');
const deptOf = (u) => String(u?.department || '').toLowerCase();

const isAdminLogin = (u) => /\badmin\b/i.test(roleOf(u)) || deptOf(u) === 'admin';
// A director of one department (Marketing Director) is not one of the founders
const isFounderLogin = (u) => (/founder|\bceo\b|owner/i.test(roleOf(u)) || (/director/i.test(roleOf(u)) && ['leadership', 'admin'].includes(deptOf(u))))
  && !/operation|regional|branch|business\s*lead/i.test(roleOf(u));
// Branch Heads and Business Leads work in the HR hub
const isBranchDeskLogin = (u) => /branch\s*head|business\s*lead/i.test(roleOf(u));

// The dashboard of a signed-in leadership account ('' for every other department)
export const topDeskOf = (u) => {
  if (deptOf(u) !== 'leadership') return '';
  if (isBranchDeskLogin(u)) return 'hr';
  return isFounderLogin(u) ? 'leadership' : 'operations';
};
export const isTopDesk = (id) => id === 'leadership' || id === 'operations';
export const mayOpenTopDesk = (id, u) => Boolean(u) && (isAdminLogin(u) || topDeskOf(u) === id || (id === 'leadership' && isFounderLogin(u)));
