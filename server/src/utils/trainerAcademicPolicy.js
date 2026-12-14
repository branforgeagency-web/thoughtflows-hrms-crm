import AppSetting from '../models/AppSetting.js';

// Academic policy the Head of Training sets in Trainer 360 → Policy configuration.
//   weakPassMark   — assessment / mock % below which a student is "weak" (Trainer 360 sections, weak lists)
//   revisionMark   — topic test % below which a student needs revision on that topic
//   doubtSlaHours  — shown on dashboards as the doubt reply target
export const ACADEMIC_POLICY_KEY = 'trainer_academic_policy';
export const DEFAULT_ACADEMIC_POLICY = { weakPassMark: 60, revisionMark: 60, doubtSlaHours: 24, recoveryTargetScore: 70 };

let cache = { at: 0, value: DEFAULT_ACADEMIC_POLICY };
export async function loadAcademicPolicy(force = false) {
  if (!force && Date.now() - cache.at < 60000) return cache.value;
  try {
    const doc = await AppSetting.findOne({ key: ACADEMIC_POLICY_KEY }).lean();
    cache = { at: Date.now(), value: { ...DEFAULT_ACADEMIC_POLICY, ...(doc?.value || {}) } };
  } catch (_) { cache.at = Date.now(); }
  return cache.value;
}
export function clearAcademicPolicyCache() { cache.at = 0; }
