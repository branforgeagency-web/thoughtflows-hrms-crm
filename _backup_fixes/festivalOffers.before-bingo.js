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
  }
];

const istDayKey = (d = new Date()) => {
  const x = new Date(d);
  if (isNaN(x.getTime())) return '';
  return new Date(x.getTime() + 330 * 60000).toISOString().slice(0, 10);
};
export { istDayKey };

// Live (or recently finished) challenge for this branch, or null.
export function activeFestivalOffer(branch, now = new Date()) {
  const today = istDayKey(now);
  const b = String(branch || '');
  if (!b) return null;
  return FESTIVAL_OFFERS.find((o) => today >= o.start && today <= (o.showUntil || o.end)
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
  return FESTIVAL_OFFERS.filter((o) => today >= o.start && today <= (o.showUntil || o.end));
}

export const offerCoversBranch = (offer, branch) => !!branch && offer.branches.some((x) => x.match.test(String(branch)));
export const offerBranchLabel = (offer, branch) => (offer.branches.find((x) => x.match.test(String(branch || ''))) || {}).label || branch || '—';
