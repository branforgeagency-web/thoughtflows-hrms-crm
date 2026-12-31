import { detectBranchFromText } from '../constants/branches.js';

export const normHrName = (v) =>
  String(v || '')
    .replace(/[.\-_]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

export const normalizeBranchKey = (v) => {
  const raw = String(v || '').trim();
  if (!raw || /^not\s*mentioned$/i.test(raw)) return '';
  const detected = detectBranchFromText(raw) || raw;
  return detected
    .toLowerCase()
    .replace(/\s*(branch|\(.*\)|hq)\b/gi, '')
    .replace(/[^a-z0-9]/g, '');
};

export const branchesCompatible = (b1, b2) => {
  const k1 = normalizeBranchKey(b1);
  const k2 = normalizeBranchKey(b2);
  if (!k1 || !k2) return true;
  return k1 === k2 || k1.includes(k2) || k2.includes(k1);
};

// First names two HR staff share, given at sign-in. null = not known (signed in before this existed).
let sharedFrom = ''; let sharedNames = null;
const sharedHrNames = () => {
  try {
    const raw = sessionStorage.getItem('thoughtflows_user') || '';
    if (raw !== sharedFrom) {
      sharedFrom = raw;
      const list = JSON.parse(raw || 'null')?.sharedHrNames;
      sharedNames = Array.isArray(list) ? new Set(list) : null;
    }
  } catch (_) { sharedNames = null; }
  return sharedNames;
};

/**
 * Match a record/sheet owner name against a dashboard user/member name,
 * disambiguating shared short/first names (e.g. "Pavithra" vs "Pavithra N")
 * by their branch when both branches are known.
 */
export const matchesHrOwnerName = (
  candidateName,
  loggedInName,
  candidateBranch = '',
  loggedInBranch = ''
) => {
  if (!candidateName || !loggedInName) return false;
  const c = normHrName(candidateName);
  const m = normHrName(loggedInName);
  if (!c || !m) return false;

  const cNoSpace = c.replace(/\s+/g, '');
  const mNoSpace = m.replace(/\s+/g, '');
  const cWords = c.split(' ').filter(Boolean);
  const mWords = m.split(' ').filter(Boolean);

  // Exact full multi-word match ("Pavithra N" === "Pavithra N") identifies the exact counselor
  if ((c === m || cNoSpace === mNoSpace) && Math.max(cWords.length, mWords.length) > 1) {
    return true;
  }

  let nameMatched = c === m || cNoSpace === mNoSpace;
  // The very same one-word name, and no other HR has it: theirs, whichever branch the student is in
  // (Sindhu of Gandhipuram admitting a student to Ameerpet).
  if (nameMatched) {
    const shared = sharedHrNames();
    if (shared && !shared.has(cWords[0])) return true;
  }
  // A shorter name stands for a longer one only as its whole first word(s): "Pavithra" ↔ "Pavithra N",
  // "Sindhu" ↔ "Sindhu S". Letters alone are not enough: "Sindhu" (Gandhipuram) is not the beginning of
  // "Sindhuja" (Ameerpet), and "Priyanka" is not "Bhanu Priyanka".
  if (!nameMatched) {
    const [short, long] = cWords.length <= mWords.length ? [cWords, mWords] : [mWords, cWords];
    nameMatched = short.join('').length >= 3 && short.every((w, k) => w === long[k]);
  }
  if (!nameMatched) return false;

  // For single-word / partial matches ("Pavithra" vs "Pavithra N", or two "Pavithra"s
  // across branches), check branch compatibility when both branches are known.
  return branchesCompatible(candidateBranch, loggedInBranch);
};
