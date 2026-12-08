import React, { useEffect, useMemo, useState } from 'react';
import { getHrTargets, onDataUpdate } from '../services/api';
import { useIncentivePolicy } from '../utils/incentive';
import { matchesHrOwnerName, normHrName } from '../utils/hrNameMatch';
import { activeFestivalOffer, activeBingoOffer, liveBingoOffers, istDayKey } from '../constants/festivalOffers';
import ChristmasBingoBoard from './ChristmasBingoBoard';
import FestivalChallengeCard from './FestivalChallengeCard';
import FestivalTeamBoard from './FestivalTeamBoard';

// Festival challenge on the Home page:
//   HR / HR TL                   → their own Pongal card
//   Branch Head / Department Head → team standings (top 5, "View all" opens My Targets)
// Bingo challenges (e.g. Kerala Christmas & New Year): HR / HR TL get their bingo card,
// Branch Head their branch's standings, Department Head every live bingo challenge.
export function bingoOffersFor(scopeKind, branch, currentUser) {
  if (scopeKind === 'all') return liveBingoOffers();
  const b = scopeKind === 'branch' ? branch : (currentUser?.branch || branch);
  const o = activeBingoOffer(b);
  return o ? [o] : [];
}

export default function FestivalHomeSection(props) {
  const { currentUser, scopeKind, branch = '', onOpen } = props;
  const bingos = bingoOffersFor(scopeKind, branch, currentUser);
  return (
    <>
      {bingos.map((o) => (
        <ChristmasBingoBoard key={o.id} offer={o} currentUser={currentUser} scopeKind={scopeKind}
          branch={scopeKind === 'branch' ? branch : (scopeKind === 'all' ? '' : (currentUser?.branch || branch))}
          compact onOpen={onOpen} />
      ))}
      <CashbackFestivalSection {...props} />
    </>
  );
}

function CashbackFestivalSection({ currentUser, students, scopeKind, branch = '', onOpen }) {
  if (scopeKind === 'branch' || scopeKind === 'all') {
    return <FestivalTeamBoard students={students} scopeKind={scopeKind} branch={branch} compact onOpen={onOpen} />;
  }
  // HR / HR TL: same festive team standings (every HR in the challenge), own row highlighted
  return (
    <FestivalTeamBoard allHrs myName={currentUser?.name || ''} scopeKind={scopeKind}
      branch={currentUser?.branch || branch} compact onOpen={onOpen} />
  );
}
// Kept for reference — the HR's own card now lives in My Targets only
// eslint-disable-next-line no-unused-vars

function MyFestivalCard({ currentUser, students = [] }) {
  const myBranch = currentUser?.branch || '';
  const offer = activeFestivalOffer(myBranch);
  const policy = useIncentivePolicy();
  const myName = normHrName(currentUser?.name);
  const [headTarget, setHeadTarget] = useState(null);

  useEffect(() => {
    if (!offer) return undefined;
    const load = () => getHrTargets({ period: 'month' })
      .then((rows) => {
        const adm = (Array.isArray(rows) ? rows : []).filter((t) => /admission|enrol/i.test(t.title || ''));
        const pick = adm.find((t) => matchesHrOwnerName(t.assignedTo, myName))
          || adm.find((t) => /^all\b/i.test(String(t.assignedTo || '').trim()));
        setHeadTarget(pick && Number(pick.target) > 0 ? Number(pick.target) : null);
      })
      .catch(() => {});
    load();
    return onDataUpdate((e) => { if (e === 'targets') load(); });
  }, [offer, myName]);

  const admissions = useMemo(() => (!offer ? 0 : (students || []).filter((s) => {
    const d = istDayKey(s.registeredAt || s.admissionDate || s.createdAt);
    return d && d >= offer.start && d <= offer.end
      && matchesHrOwnerName(s.hrName, myName, s.branch || s.leadBranch || s.location || '', myBranch);
  }).length), [offer, students, myName, myBranch]);

  if (!offer) return null;
  const target = headTarget || (Number(policy?.defaultTarget) > 0 ? Number(policy.defaultTarget) : null);
  return <FestivalChallengeCard offer={offer} admissions={admissions} target={target} />;
}
