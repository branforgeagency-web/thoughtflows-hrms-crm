// Shared by the Pongal and Christmas boards, so every desk counts the same way.
import { matchesHrOwnerName, normHrName } from './hrNameMatch';
import { offerCoversBranch, offerBranchLabel } from '../constants/festivalOffers';

const sameName = (a, b) => normHrName(a) === normHrName(b);

// Is this admission the HR's? The server names ONE owner per admission (`owner`),
// so an admission is never counted for two HRs, nor lost when it is in another branch.
export function admissionOwnedBy(s, hr) {
  if (s.owner !== undefined) return sameName(s.owner, hr.name);
  // Older server without `owner`
  return matchesHrOwnerName(s.hrName, normHrName(hr.name), s.branch || s.leadBranch || s.location || '', hr.branch || '');
}

// HR's own admission target, else "All HR" of their branch, else organisation-wide
// "All HR", else Admin's default. Another branch's "All HR" target is never used.
export function festivalTargetFor(offer, targets, hr, policyTarget) {
  const rows = targets.filter((t) => (!t.metric || t.metric === 'custom' ? /admission|enrol/i.test(t.title || '') : t.metric === 'admissions'));
  const isAll = (t) => /^all\b/i.test(String(t.assignedTo || '').trim());
  const named = rows.filter((t) => !isAll(t));
  const pick = named.find((t) => sameName(t.assignedTo, hr.name))
    || named.find((t) => matchesHrOwnerName(t.assignedTo, normHrName(hr.name), t.branch || '', hr.branch || ''))
    || rows.find((t) => isAll(t) && t.branch && offerCoversBranch(offer, t.branch) && offerBranchLabel(offer, t.branch) === offerBranchLabel(offer, hr.branch))
    || rows.find((t) => isAll(t) && !t.branch);
  return pick && Number(pick.target) > 0 ? Number(pick.target) : policyTarget;
}
