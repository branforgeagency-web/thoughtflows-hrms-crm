// My Learning: subject categories
export const LEARNING_CATEGORIES = [
  ['All', null],
  ['Launchpad', /launch|orientation|foundation|getting started|induction|basics of medical coding/i],
  ['Anatomy', /anatom|physiolog|terminolog|body system/i],
  ['CPT — Procedure Coding', /\bcpt\b|procedure|surgery|e\/?m\b|modifier|radiology|patholog|anesthes/i],
  ['ICD — Diagnosis Coding', /\bicd\b|diagnos|neoplasm|diabet|chapter/i],
  ['HCPCS', /hcpcs|level ii/i],
  ['Medical Billing & RCM', /billing|rcm|revenue cycle|claim|denial|insurance/i],
  ['Live Chart Coding', /chart|case stud|scenario|live coding|codivia/i],
  ['Auditing & Quality', /audit|quality|compliance|cpma|hipaa/i],
  ['Subject PDFs', /\.pdf$|\bpdf\b/i],
  ['Recorded classes', /record|session video|class video/i],
  ['Self-learning videos', /video|mp4|youtube|webinar/i],
  ['Coding guideline updates', /guideline|update|ncci|aha coding clinic|annual change/i]
];
export const matchLearningCategory = (m, cat) => {
  const entry = LEARNING_CATEGORIES.find(([c]) => c === cat);
  if (!entry || !entry[1]) return true;
  const text = `${m.title || ''} ${m.module || ''} ${m.category || ''} ${m.folder || ''} ${m.note || ''} ${m.fileName || ''} ${m.fileFormat || ''} ${m.linkType || ''}`;
  return entry[1].test(text);
};
