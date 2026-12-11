// Trainer Performance Score & Ranking (pure functions — no database access).
//
// Five metrics per trainer:
//   1. Demos       — demo sessions conducted (a slot = trainer + date + time; group demos count once)
//   2. Certified   — students who cleared the certification exam
//   3. Mock        — students who attended a mock interview
//   4. Assessment  — students' assessment / online-test scores (average %)
//   5. Placed      — students placed
//
// Each metric gives a 0–100 metric score from two halves:
//   • contribution — the trainer's count compared with the best trainer (volume)
//   • success rate — the share of the trainer's own students who reached it
//     (small groups are pulled toward the academy average, so 1 of 1 ≠ 100%)
// Demos have no success rate, so they are contribution only.
// Performance score = Σ metric score × weight / Σ weights   (0–100)

export const DEFAULT_PERFORMANCE_POLICY = {
  weights: { demos: 15, certified: 25, mock: 15, assessment: 20, placed: 25 },
  contributionShare: 0.5, // rest = success rate
  smoothing: 3 // "virtual students" at the academy average added to each rate
};
export const METRICS = ['demos', 'certified', 'mock', 'assessment', 'placed'];

const lc = (v) => String(v || '').toLowerCase();
export const isCertified = (st) => /certified/i.test(st?.certified || '') && !/non[\s-]?certified/i.test(st?.certified || '');
export const examNotCleared = (st) => /fail|not cleared|retake/.test(lc(st?.examStatus));
export const examWritten = (st) => isCertified(st) || examNotCleared(st) || /written|appeared|result|pass|cleared/.test(lc(st?.examStatus).replace(/not cleared/, ''));
export const isPlaced = (st) => {
  if (!st) return false;
  if (st.statusGroup === 'placed' || Number(st.placementStage) === 7) return true;
  const p = lc(st.placementStatus);
  return /\bplaced\b|joined/.test(p) && !/\bnot\b/.test(p);
};
export const demoConducted = (d) => Boolean(d?.classroomLiveAt) || /attend|complete|convert|admit|fee/.test(lc(d?.status));
export const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

// rate pulled toward `prior` by k virtual students
// No students / no evidence → 0 (a trainer earns success-rate points only from real results)
const smoothRate = (hits, total, prior, k) => (total > 0 ? (hits + prior * k) / (total + k) : 0);

/**
 * rows: [{ trainerId, name, branch, students, demos, demoCandidates, certified, examWritten,
 *          mockAttended, assessed, assessmentAvg, placed }]
 * → same rows + { metrics: {key: {value, rate, contribution, score}}, score, rank } sorted by rank
 */
export function scoreTrainers(rows, policyIn = {}) {
  const policy = { ...DEFAULT_PERFORMANCE_POLICY, ...policyIn, weights: { ...DEFAULT_PERFORMANCE_POLICY.weights, ...(policyIn.weights || {}) } };
  const cShare = Math.min(1, Math.max(0, Number(policy.contributionShare)));
  const k = Math.max(0, Number(policy.smoothing) || 0);
  const max = (f) => Math.max(0, ...rows.map(f));
  const sum = (f) => rows.reduce((t, r) => t + (Number(f(r)) || 0), 0);

  // Academy-wide averages (priors for small groups)
  const prior = {
    certified: sum((r) => r.certified) / Math.max(1, sum((r) => r.examWritten)),
    mock: sum((r) => r.mockAttended) / Math.max(1, sum((r) => r.students)),
    placed: sum((r) => r.placed) / Math.max(1, sum((r) => r.students)),
    assessment: (() => {
      const n = sum((r) => r.assessed);
      return n ? sum((r) => (r.assessmentAvg || 0) * r.assessed) / n / 100 : 0;
    })()
  };
  const tops = {
    demos: max((r) => r.demos),
    certified: max((r) => r.certified),
    mock: max((r) => r.mockAttended),
    assessment: max((r) => r.assessed),
    placed: max((r) => r.placed)
  };
  const W = policy.weights;
  const wSum = METRICS.reduce((t, m) => t + Math.max(0, Number(W[m]) || 0), 0) || 1;

  const out = rows.map((r) => {
    const contrib = (v, top) => (top > 0 ? v / top : 0);
    const metrics = {
      demos: { value: r.demos, extra: r.demoCandidates || 0, contribution: contrib(r.demos, tops.demos), rate: null },
      certified: { value: r.certified, of: r.examWritten, contribution: contrib(r.certified, tops.certified), rate: r.examWritten ? r.certified / r.examWritten : null, adj: smoothRate(r.certified, r.examWritten, prior.certified, k) },
      mock: { value: r.mockAttended, of: r.students, contribution: contrib(r.mockAttended, tops.mock), rate: r.students ? r.mockAttended / r.students : null, adj: smoothRate(r.mockAttended, r.students, prior.mock, k) },
      assessment: { value: r.assessmentAvg, of: r.assessed, contribution: contrib(r.assessed, tops.assessment), rate: r.assessed ? (r.assessmentAvg || 0) / 100 : null, adj: smoothRate(((r.assessmentAvg || 0) / 100) * r.assessed, r.assessed, prior.assessment, k) },
      placed: { value: r.placed, of: r.students, contribution: contrib(r.placed, tops.placed), rate: r.students ? r.placed / r.students : null, adj: smoothRate(r.placed, r.students, prior.placed, k) }
    };
    let total = 0;
    for (const m of METRICS) {
      const x = metrics[m];
      const s = m === 'demos' ? x.contribution : cShare * x.contribution + (1 - cShare) * Math.min(1, x.adj);
      x.score = round1(s * 100);
      x.ratePct = x.rate === null ? null : round1(x.rate * 100);
      total += s * Math.max(0, Number(W[m]) || 0);
    }
    return { ...r, metrics, score: round1((total / wSum) * 100), successRate: round1(((metrics.certified.adj + metrics.mock.adj + metrics.assessment.adj + metrics.placed.adj) / 4) * 100) };
  });
  out.sort((a, b) => b.score - a.score || b.placed - a.placed || b.certified - a.certified || String(a.name).localeCompare(String(b.name)));
  out.forEach((r, i) => { const p = out[i - 1]; r.rank = p && p.score === r.score ? p.rank : i + 1; });
  return { rows: out, policy, priors: Object.fromEntries(Object.entries(prior).map(([m, v]) => [m, round1(v * 100)])) };
}
