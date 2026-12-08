// Festival incentive challenges for HRs. Add a new entry for the next festival
// (Onam, Diwali…) — the HR "My Targets & Earnings" page picks up whichever one
// is live for the HR's branch.
//
// How a challenge pays:
//   additional admissions = admissions in [start, end] − the HR's monthly target
//   regular incentive     = additional × perAdmission
//   festival bonus        = regular × bonusPct of the highest tier reached
//   total                 = regular + festival bonus
export const FESTIVAL_OFFERS = [
  {
    id: 'pongal-2027',
    title: 'Pongal Cash Back Challenge',
    tagline: 'Double Your Incentive This Pongal!',
    region: 'Tamil Nadu Branches',
    // Matched against the HR's branch text ("Saravanampatti (CBE)", "SVM", …)
    branches: [
      { label: 'SVM', match: /saravanampatti|\bsvm\b/i },
      { label: 'Hopes', match: /hopes/i },
      { label: 'Gandhipuram', match: /gandhipuram|\bgpm\b/i },
      { label: 'Trichy', match: /trichy|tiruchi/i },
      { label: 'Salem', match: /salem/i }
    ],
    start: '2026-12-01', // inclusive, IST
    end: '2027-01-12',   // inclusive, IST
    showUntil: '2027-01-31', // keeps the final result visible after the period
    perAdmission: 750,
    tiers: [
      { minAdditional: 10, bonusPct: 25 },
      { minAdditional: 20, bonusPct: 50 },
      { minAdditional: 30, bonusPct: 75 },
      { minAdditional: 40, bonusPct: 100 }
    ]
  },
  // Kerala: Christmas & New Year Bingo Reward Challenge — 9 tasks, reward by tasks done
  {
    id: 'kerala-xmas-ny-2027',
    type: 'bingo',
    title: 'Christmas & New Year Bingo Reward Challenge',
    tagline: 'Complete the Challenge – Unlock Your Rewards – Celebrate Your Success!',
    region: 'Kerala Branches',
    branches: [
      { label: 'Kochi', match: /kochi|cochin|ernakulam|\bekm\b/i },
      { label: 'Trivandrum', match: /trivandrum|thiruvananthapuram|\btvm\b/i }
    ],
    start: '2026-12-01', // inclusive, IST
    end: '2026-12-31',   // inclusive, IST
    showUntil: '2027-01-15',
    // metric keys are worked out in utils/festivalBingo.js
    tasks: [
      { key: 'dayAdmissions', label: '5 Admissions', sub: 'in a single day', goal: 5, unit: 'count', icon: 'Users' },
      { key: 'newFee', label: '₹1,50,000', sub: 'new fee collection', goal: 150000, unit: 'inr', icon: 'Coins' },
      { key: 'fullFee', label: '5 Full-Fee', sub: 'admissions', goal: 5, unit: 'count', icon: 'FileCheck2' },
      { key: 'referral', label: '5 Referral', sub: 'admissions', goal: 5, unit: 'count', icon: 'UserPlus' },
      { key: 'target100', label: '100%', sub: 'individual target', goal: 100, unit: 'pct', icon: 'Target' },
      { key: 'pendingFee', label: '₹75,000', sub: 'pending fee collection', goal: 75000, unit: 'inr', icon: 'IndianRupee' },
      { key: 'streak', label: '10 Admissions', sub: 'in 5 consecutive days', goal: 10, unit: 'count', icon: 'CalendarCheck' },
      { key: 'target150', label: '150%', sub: 'individual target', goal: 150, unit: 'pct', icon: 'TrendingUp' },
      { key: 'totalFee', label: '₹3,00,000', sub: 'total fee collection', goal: 300000, unit: 'inr', icon: 'Wallet' }
    ],
    // Highest level reached pays (not added together)
    rewards: [
      { tasks: 3, amount: 5000, label: 'Any 3 Tasks' },
      { tasks: 5, amount: 8000, label: 'Any 5 Tasks' },
      { tasks: 9, amount: 15000, label: 'All 9 Tasks' }
    ]
  }
];

const istDayKey = (d = new Date()) => {
  const x = new Date(d);
  if (isNaN(x.getTime())) return '';
  return new Date(x.getTime() + 330 * 60000).toISOString().slice(0, 10);
};
export { istDayKey };

// Live (or recently finished) challenge for this branch, or null.
// (Cash-back challenges only — Bingo challenges have their own helpers below.)
export function activeFestivalOffer(branch, now = new Date()) {
  const today = istDayKey(now);
  const b = String(branch || '');
  if (!b) return null;
  return FESTIVAL_OFFERS.find((o) => o.type !== 'bingo' && today >= o.start && today <= (o.showUntil || o.end)
    && o.branches.some((x) => x.match.test(b))) || null;
}

export function festivalPayout(offer, admissions, target) {
  const additional = Math.max(0, (Number(admissions) || 0) - (Number(target) || 0));
  const regular = additional * offer.perAdmission;
  const tier = [...offer.tiers].reverse().find((t) => additional >= t.minAdditional) || null;
  const bonusPct = tier ? tier.bonusPct : 0;
  const bonus = Math.round((regular * bonusPct) / 100);
  const nextTier = offer.tiers.find((t) => additional < t.minAdditional) || null;
  return { additional, regular, bonusPct, bonus, total: regular + bonus, tier, nextTier };
}

// Every challenge live today (for the HR Department Head, who sees all branches)
export function liveFestivalOffers(now = new Date()) {
  const today = istDayKey(now);
  return FESTIVAL_OFFERS.filter((o) => o.type !== 'bingo' && today >= o.start && today <= (o.showUntil || o.end));
}

// Bingo challenge live (or just finished) for this branch, or null
export function activeBingoOffer(branch, now = new Date()) {
  const today = istDayKey(now);
  const b = String(branch || '');
  if (!b) return null;
  return FESTIVAL_OFFERS.find((o) => o.type === 'bingo' && today >= o.start && today <= (o.showUntil || o.end)
    && o.branches.some((x) => x.match.test(b))) || null;
}
export function liveBingoOffers(now = new Date()) {
  const today = istDayKey(now);
  return FESTIVAL_OFFERS.filter((o) => o.type === 'bingo' && today >= o.start && today <= (o.showUntil || o.end));
}

export const offerCoversBranch = (offer, branch) => !!branch && offer.branches.some((x) => x.match.test(String(branch)));
export const offerBranchLabel = (offer, branch) => (offer.branches.find((x) => x.match.test(String(branch || ''))) || {}).label || branch || '—';
