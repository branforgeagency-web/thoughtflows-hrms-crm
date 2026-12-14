// Weak students — ONE rule for every training dashboard.
//
// A student is weak when either of these is below the pass mark (60%):
//   • Assessment — average % across every test they were scored in (assessmentScore)
//   • Mock interview — their latest mock interview score (mockScore)
// Critical (red): both are below 60%, or either is below 40%.
// Needs support (amber): one of them is below 60%.
// A student with no assessment and no mock score yet is NOT flagged (no data).
// Attendance, fees or hold status do not decide this list.

// Set by Trainer 360 → Policy configuration (weak-student pass mark); 60 until loaded
export let WEAK_PASS = 60;
export const setWeakPass = (v) => { const n = Number(v); if (Number.isFinite(n) && n >= 30 && n <= 95) WEAK_PASS = n; };
export const WEAK_CRITICAL = 40;

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

export function weakStatusOf(s = {}) {
  const assessment = num(s.assessmentScore);
  const mock = num(s.mockScore);
  const mockAttempts = Number(s.mockInterviewAttemptsCount) || (Array.isArray(s.mockInterviewAttempts) ? s.mockInterviewAttempts.filter((a) => a?.status === 'Completed').length : 0);
  const lowAssessment = assessment !== null && assessment < WEAK_PASS;
  const lowMock = mock !== null && mock < WEAK_PASS;
  const isWeak = lowAssessment || lowMock;
  const critical = isWeak && ((lowAssessment && lowMock) || (lowAssessment && assessment < WEAK_CRITICAL) || (lowMock && mock < WEAK_CRITICAL));
  const reasons = [];
  if (lowAssessment) reasons.push(`Assessment average ${assessment}%`);
  if (lowMock) reasons.push(`Mock interview ${mock}%`);
  // Context only (never flags on its own)
  if (isWeak && mock === null) reasons.push('No mock interview yet');
  if (isWeak && assessment === null) reasons.push('No assessment score yet');
  return {
    isWeak,
    level: !isWeak ? 'ok' : critical ? 'critical' : 'support',
    levelLabel: !isWeak ? 'On track' : critical ? 'Critical' : 'Needs support',
    assessment,
    mock,
    mockAttempts,
    lowAssessment,
    lowMock,
    hasData: assessment !== null || mock !== null,
    reasons,
    reason: reasons.join(' · ')
  };
}

export const isWeakStudent = (s) => weakStatusOf(s).isWeak;
