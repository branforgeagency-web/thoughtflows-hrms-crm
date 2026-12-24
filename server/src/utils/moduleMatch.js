// Links a class topic / completed-module text to the right module of a syllabus.
// Exact name wins. Otherwise whole words are compared, so "ICD – Chapter 19" never
// matches "ICD – Chapter 1", nor "Mock Exam 10" "Mock Exam 1".
const words = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
const phrase = (s) => ` ${words(s).join(' ')} `;
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function moduleMatcher(names = []) {
  const list = names.map((name) => ({ name, key: squash(name), text: phrase(name) }));

  // Every module the text may refer to (a test on "Digestive System" covers Part 1 and Part 2)
  const all = (text) => {
    const key = squash(text);
    if (!key) return [];
    const exact = list.find((m) => m.key === key);
    if (exact) return [exact.name];
    const t = phrase(text);
    return list.filter((m) => (m.key.length >= 3 && t.includes(m.text)) || (key.length >= 3 && m.text.includes(t))).map((m) => m.name);
  };

  // The one module the text means; '' when it could be several, so nothing is ticked by guesswork
  const one = (text) => {
    const hits = all(text);
    if (hits.length <= 1) return hits[0] || '';
    const t = phrase(text);
    const inside = hits.filter((n) => t.includes(phrase(n))).sort((a, b) => b.length - a.length);
    return inside[0] || '';
  };
  return { all, one };
}
