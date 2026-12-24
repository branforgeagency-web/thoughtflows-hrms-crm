// Loads the syllabi of the "All Courses" sheet (CPC, AMCT, CPB) and the brochures (CCS, CIC, IP-DRG) into the Course Syllabus board as DRAFTS.
//
//   npm run import:syllabus              → dry run: shows what would change
//   npm run import:syllabus -- --apply   → saves the drafts (the old records are backed up first)
//
// Published syllabi, batches and student progress are NOT touched here. After --apply, open
// Course Syllabus in the Trainer Head / Manager dashboard, check the draft and click Publish.
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const sec = (prefix, list) => list.map((n) => `${prefix} – ${n}`);
const mocks = Array.from({ length: 10 }, (_, i) => `Mock Exam ${i + 1}`);

// The section is part of the name because the same subject is taught twice (Urinary System in
// Anatomy and again in CPT) and the app allows each module name only once per course.
const CPT = sec('CPT', [
  'Intro & Modifiers',
  'Integumentary System (10,000 series) Part 1', 'Integumentary System (10,000 series) Part 2',
  'Musculoskeletal System Part 1', 'Musculoskeletal System Part 2',
  'Respiratory System',
  'Cardiovascular System Part 1', 'Cardiovascular System Part 2',
  'Digestive System Part 1', 'Digestive System Part 2',
  'Urinary System', 'Reproductive System',
  'Endocrine & Nervous System Part 1', 'Nervous System Part 2',
  'Eye & Ear', 'Anesthesia', 'E/M Part 1', 'E/M Part 2', 'Radiology Part 1',
  'Pathology Part 1', 'Pathology Part 2', 'Medicine Part 1', 'Medicine Part 2',
  'Category II & Category III Coding Guidelines'
]);

const ANATOMY = sec('Anatomy', [
  'Digestive System Part 1', 'Digestive System Part 2',
  'Respiratory System Part 1', 'Respiratory System Part 2',
  'Cardiovascular System Part 1', 'Cardiovascular System Part 2',
  'Musculoskeletal System Part 1', 'Musculoskeletal System Part 2',
  'Nervous System Part 1', 'Nervous System Part 2',
  'Urinary System', 'Female Reproductive System', 'Male Reproductive System',
  'Eye', 'ENT', 'Blood & Lymphatic System', 'Endocrine System',
  'Integumentary System Part 1', 'Integumentary System Part 2'
]);
const CAREER = sec('Career Development', ['Communication', 'Self Introduction', 'Corporate Ethics', 'Resume', 'Group Discussions (LinkedIn Profile)']);
const PRACTICE = ['Practice Exam A & B', 'Practice Exam C & D', 'Practice Exam E & F'];

// Shared by the inpatient courses (CCS, CIC, IP-DRG brochures)
const IP_LAUNCHPAD = sec('Launchpad', [
  'Your Inpatient Coding Journey Begins', 'PCS Intro: Know your PCS Coding Books', 'ICD-10-CM Intro', 'IP Chart Coding and DRG Overview'
]);
const TERMINOLOGY = sec('Launchpad', ['Medical Terminology Part 1', 'Medical Terminology Part 2']);
const BILLING_INTRO = 'Launchpad – Medical Billing Basics and Talentera Portal';
const IP_ICD = sec('ICD-10-CM', [
  'Conventions and General Guidelines', 'Inpatient Diagnosis Rules, POA and Coding Clinic', 'Infections and Sepsis (Chapter 1)',
  'Neoplasms (Chapter 2)', 'Blood, Endocrine and Diabetes (Chapters 3 and 4)',
  'Mental Health, Nervous System, Eye and Ear (Chapters 5 to 8)', 'Heart and Circulation (Chapter 9)',
  'Lungs and Breathing (Chapter 10)', 'Digestive and Kidney-Urinary (Chapters 11 and 14)', 'Skin, Bones and Joints (Chapters 12 and 13)',
  'Pregnancy and Delivery (Chapter 15)', 'Newborn and Congenital Conditions (Chapters 16 and 17)',
  'Injuries, Burns, Poisoning and Adverse Effects (Chapter 19)', 'Complications of Care (Chapter 19)',
  'Symptoms, Z Codes and External Causes (Chapters 18, 20, 21, 22)', 'Pharmacology for Inpatient Coders', 'Inpatient Diagnosis Case Studies'
]);
const IP_PCS = sec('ICD-10-PCS', [
  'PCS Intro: The Book and the Seven Characters', 'The 31 Root Operations', 'PCS Conventions, Approaches, Devices and Qualifiers',
  'Medical and Surgical: Skin and Breast', 'Medical and Surgical: Digestive System', 'Medical and Surgical: Musculoskeletal System',
  'Medical and Surgical: Respiratory System', 'Medical and Surgical: Cardiovascular System', 'Medical and Surgical: Nervous System',
  'Medical and Surgical: Genitourinary System', 'Medical and Surgical: EENT System',
  'Medical and Surgical: Endocrine, Vessels, Lymphatic and remaining systems', 'Section 1: Obstetrics',
  'Sections 2 to 6: Placement to Extracorporeal Therapies', 'Sections 7 to 9: Osteopathic, Other Procedures, Chiropractic',
  'Sections B to D: Imaging, Nuclear Medicine, Radiation Therapy',
  'Sections F to X: Rehabilitation, Mental Health, Substance Abuse, New Technology', 'PCS Appendices',
  'PCS Operative Report Practice 1', 'PCS Operative Report Practice 2'
]);
const IP_DRG_CORE = sec('Reimbursement', [
  'How Hospitals Get Paid: IPPS and MS-DRG Basics', 'CC, MCC and the DRG Hierarchy',
  'DRG Payment Adjustments: Length of Stay, Transfers and Outliers', 'Inpatient Billing Rules: Two-Midnight Rule, 72-Hour Rule and UB-04',
  'APR-DRG: Severity of Illness and Risk of Mortality', 'MS-DRG Grouper Practice', 'DRG Validation: Checking the DRG Step by Step',
  'DRG Validation Workshop on Live Charts'
]);
const IP_DRG_EXTRA = sec('Reimbursement', [
  'Outpatient Payment: OPPS and APC Basics', 'APC Packaging, Status Indicators and DRG versus APC',
  'Other Inpatient Settings: Rehab, Long-Term, Psychiatric and Skilled Nursing'
]);
const IP_COMPLIANCE = sec('Compliance', [
  'HIPAA: Privacy, Security and Breach Rules', 'Ethical Coding, UHDDS and Coding Policies',
  'HAC, POA Payment Rules and Patient Safety Indicators', 'Payer Rules and Audits: LCD and NCD, ABN, RAC, MAC and Appeals'
]);
const IP_TECH = sec('Coding Technology', ['EHR and the Digital Health Record', 'Encoder, Grouper and Computer-Assisted Coding']);
const IP_DOCS = sec('Documentation', [
  'Reading the Inpatient Record', 'Health Record Standards: Joint Commission, Timely Documentation and Corrections',
  'Provider Queries: Rules and Formats', 'Query Writing Workshop'
]);
const IP_SCENARIOS = sec('IP Scenario', [
  'Cardiology: MI, Heart Failure and Cardiac Cath', 'Cardiovascular Surgery: CABG, Valve and Pacemaker',
  'Respiratory: Respiratory Failure, COPD and Ventilation', 'Infectious Disease: Sepsis and Pneumonia',
  'Endocrine and Renal: Diabetes, DKA, AKI and Dialysis', 'Gastroenterology: GI Bleed, Cirrhosis and Bowel Resection',
  'Oncology: Primary, Metastatic and Chemotherapy Admissions', 'Orthopedics and Trauma: Joint Replacement, Spinal Fusion and Fractures',
  'Obstetrics: High-Risk Pregnancy and Cesarean', 'Neurology and Neurosurgery: Stroke and Craniotomy'
]);
const LIVE_CHARTS = [
  'Live Chart Coding 1: Medical Admissions on Codivia', 'Live Chart Coding 2: Surgical Admissions on Codivia',
  'Live Chart Coding 3: Mixed Charts with DRG and Queries'
];
const EXAM_STRATEGY = 'Exam Strategy: Tips, Tricks and Time Plan';

// The sheet's CPC tab, used by CPC (without Anatomy) and AMCT (with Anatomy)
const CPC_LAUNCHPAD = [
  ...sec('Launchpad', [
    'Your Coding Journey Begins (TF Student Dashboard, AAPC Login)',
    'Medical Terminology Part 1', 'Medical Terminology Part 2',
    'CPT Introduction to Procedure Coding', 'ICD-10-CM Introduction to Diagnosis Coding',
    'HCPCS Level II, Medical Billing Basics & Talentera Portal',
    'Healthcare Departments, Medical Charts & Codivia Tool'
  ]),
];
const CPC_CORE = [
  ...CPT,
  ...sec('ICD', [
    'Conventions', 'Chapter 1', 'Chapter 2', 'Chapters 3 & 4', 'Chapters 5, 6, 7 & 8', 'Chapter 9',
    'Chapters 10 & 11', 'Chapters 12, 13 & 14', 'Chapters 15 & 16', 'Chapters 17 & 18', 'Chapter 19',
    'Chapters 20, 21 & 22', 'Case Studies'
  ]),
  'HCPCS',
  'Medical Billing',
  ...sec('Case Studies', ['E/M Chart Coding', 'ED Chart Coding', 'Surgery Chart Coding', 'Auditing', 'Codivia & Talentera Portals']),
  ...CAREER
];

export const SYLLABI = [
  {
    course: 'CPC', // no Anatomy: the same course with Anatomy is AMCT
    aliases: ['CPC – Certified Professional Coder', 'CPC - CPC – Certified Professional Coder', 'CPC Course', 'CPC Only'],
    modules: [
      ...CPC_LAUNCHPAD, ...CPC_CORE,
      'CPC Revision', 'Interview Excellence', ...PRACTICE, ...mocks, 'Final AAPC Exam'
    ]
  },
  {
    course: 'AMCT', // CPC with Anatomy. Beginner and Advanced have their own scope, so they are not included
    aliases: ['AMCT Intermediate (Classroom)', 'AMCT Intermediate (Online)', 'AMCT Intermediate'],
    modules: [
      ...CPC_LAUNCHPAD, ...ANATOMY, ...CPC_CORE,
      'AMCT Revision', 'Interview Excellence', ...PRACTICE, ...mocks, 'Final AAPC Exam'
    ]
  },
  {
    course: 'CCS', // CCS Syllabus Brochure (replaces the older CCS tab of the sheet)
    aliases: ['CCS – Certified Coding Specialist (AHIMA)', 'CCS - CCS – Certified Coding Specialist (AHIMA)'],
    modules: [
      ...IP_LAUNCHPAD, ...TERMINOLOGY, BILLING_INTRO, 'Launchpad – CPT Intro',
      ...ANATOMY, ...IP_ICD, ...IP_PCS, ...IP_DRG_CORE, ...IP_DRG_EXTRA, ...IP_COMPLIANCE, ...IP_TECH, ...IP_DOCS,
      ...IP_SCENARIOS, ...LIVE_CHARTS, ...CPT,
      ...sec('OP Scenario', [
        'Outpatient Surgery', 'Endoscopy and Pain Management', 'Interventional Radiology and Cardiology',
        'Emergency Department', 'Observation and Infusion'
      ]),
      EXAM_STRATEGY, ...CAREER, 'CCS Revision', 'Interview Excellence', ...PRACTICE, ...mocks, 'Final AHIMA CCS Exam'
    ]
  },
  {
    course: 'CIC', // CIC Syllabus Brochure
    aliases: ['CIC – Certified Inpatient Coder', 'CIC - CIC – Certified Inpatient Coder'],
    modules: [
      ...IP_LAUNCHPAD, ...TERMINOLOGY, BILLING_INTRO,
      ...ANATOMY, ...IP_ICD, ...IP_PCS, ...IP_DRG_CORE, ...IP_DRG_EXTRA, ...IP_COMPLIANCE, ...IP_TECH, ...IP_DOCS,
      ...IP_SCENARIOS, ...LIVE_CHARTS,
      EXAM_STRATEGY, ...CAREER, 'CIC Revision', 'Interview Excellence', ...PRACTICE, ...mocks, 'Final AAPC CIC Exam'
    ]
  },
  {
    course: 'IP-DRG', // IP-DRG Syllabus Brochure. Its anatomy add-on is optional per candidate, so it is not listed
    aliases: ['IP-DRG (Inpatient Diagnosis Related Groups)', 'IP-DRG - IP-DRG (Inpatient Diagnosis Related Groups)'],
    modules: [
      ...IP_LAUNCHPAD, BILLING_INTRO,
      ...IP_ICD, ...IP_PCS, ...IP_DRG_CORE, IP_COMPLIANCE[2], IP_TECH[1], IP_DOCS[0], IP_DOCS[2], IP_DOCS[3],
      ...IP_SCENARIOS, ...LIVE_CHARTS,
      ...CAREER, 'IP-DRG Revision', 'Interview Preparation', 'Final Assessment: Chart Coding and DRG Validation'
    ]
  },
  {
    course: 'CPB',
    aliases: ['CPB – Certified Professional Biller', 'CPB - CPB – Certified Professional Biller'],
    modules: [
      'Introduction to US Healthcare & Medical Billing', 'Revenue Cycle Management',
      'HIPAA, Healthcare Laws & Billing Compliance', 'Health Insurance Fundamentals', 'Types of Health Insurance Plans',
      'Government Insurance Carriers', 'Commercial Insurance & Other Payers', 'Patient Registration & Demographic Entry',
      'Eligibility & Benefits Verification', 'Prior Authorization & Referrals', 'Medical Terminology & Coding Fundamentals',
      'ICD-10-CM Concepts', 'CPT, HCPCS & Modifiers', 'Medical Necessity & Billing Regulations', 'Medical Claim Forms',
      'Charge Entry & Claim Submission', 'Payment Posting & Reimbursement', 'Accounts Receivable & AR Calling',
      'Denial Management & Appeals', 'Patient Collections, Reporting & RCM Performance'
    ]
  }
];

const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); // same rule as courseMatchKey in api.js
const low = (s) => String(s || '').trim().toLowerCase();

export async function run(db, { apply = false, backupDir, log = console.log }) {
  const col = db.collection('coursesyllabuses');
  const [docs, batches, students, batchSyl] = await Promise.all([
    col.find({}).toArray(),
    db.collection('batches').find({ status: { $nin: ['Archived'] } }).project({ batchName: 1, batchKey: 1, course: 1 }).toArray(),
    db.collection('students').find({ batchName: { $nin: ['', null] } }).project({ batchName: 1, course: 1 }).toArray(),
    db.collection('batchsyllabuses').find({}).project({ batch: 1, batchKey: 1, modules: 1 }).toArray()
  ]);
  const sylByBatch = new Map(batchSyl.map((b) => [b.batchKey, b]));

  // Every course name in use → its running batches (same sources the Publish button uses)
  const inUse = new Map();
  const use = (course, batch) => {
    const k = keyOf(course);
    if (!k) return;
    if (!inUse.has(k)) inUse.set(k, { course: String(course).replace(/\s+/g, ' ').trim(), batches: new Set() });
    if (batch) inUse.get(k).batches.add(keyOf(batch));
  };
  batches.forEach((b) => use(b.course, b.batchName));
  students.forEach((s) => use(s.course, s.batchName));
  const docByKey = new Map(docs.map((d) => [d.courseKey, d]));

  const plan = [];
  for (const s of SYLLABI) {
    const names = [s.course, ...s.aliases];
    const seen = new Set();
    names.forEach((name, i) => {
      const k = keyOf(name);
      // The short code always; other spellings only when the app already uses them
      if (seen.has(k) || (i > 0 && !inUse.has(k) && !docByKey.has(k))) return;
      seen.add(k);
      plan.push({ key: k, course: docByKey.get(k)?.course || inUse.get(k)?.course || name, modules: s.modules, doc: docByKey.get(k) || null });
    });
  }

  for (const p of plan) {
    p.same = (p.doc?.draftModules || []).map((m) => m.name).join('|') === p.modules.join('|');
    if (p.same) { log(`\n${p.course}: draft already matches (${p.modules.length} modules), nothing to save`); continue; }
    const next = new Set(p.modules.map(low));
    const published = (p.doc?.modules || []).map((m) => m.name);
    const running = [...(inUse.get(p.key)?.batches || [])];
    log(`\n${p.course}: ${p.modules.length} modules for the draft (published now: ${published.length}, running batches: ${running.length})`);
    const dropped = published.filter((n) => !next.has(low(n)));
    if (dropped.length) log(`  Published modules with no same-named module in the new list: ${dropped.length}\n    ${dropped.join('\n    ')}`);
    const lost = running.map((k) => sylByBatch.get(k)).filter(Boolean)
      .map((b) => ({ batch: b.batch, n: (b.modules || []).filter((m) => m.done && !next.has(low(m.name))).length })).filter((x) => x.n);
    if (lost.length) {
      log(`  ⚠ If you PUBLISH, ${lost.length} batch(es) lose completed ticks (module name changed):`);
      lost.forEach((x) => log(`    ${x.batch}: ${x.n} completed module(s)`));
    }
    const draft = p.doc?.draftModules;
    if (Array.isArray(draft) && draft.map((m) => m.name).join('|') !== published.join('|') && draft.map((m) => m.name).join('|') !== p.modules.join('|')) {
      log(`  ⚠ An unpublished draft of ${draft.length} modules is already saved here and will be replaced`);
    }
  }

  const planned = new Set(plan.map((p) => p.key));
  const none = [...inUse.entries()].filter(([k, v]) => v.batches.size && !planned.has(k) && !(docByKey.get(k)?.modules || []).length);
  if (none.length) {
    log('\nRunning batches whose course has no published syllabus and is not in this import:');
    none.sort((a, b) => b[1].batches.size - a[1].batches.size).forEach(([, v]) => log(`  ${v.course}: ${v.batches.size} batch(es)`));
  }

  if (!apply) {
    log('\nDry run only — nothing changed. Run again with --apply to save the drafts.\n');
    return plan;
  }
  fs.mkdirSync(backupDir, { recursive: true });
  const file = path.join(backupDir, `course-syllabus-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(docs, null, 2));
  const now = new Date();
  const todo = plan.filter((p) => !p.same);
  for (const p of todo) {
    await col.updateOne({ courseKey: p.key }, {
      $set: { course: p.course, courseKey: p.key, draftModules: p.modules.map((name) => ({ name })), updatedBy: 'Syllabus import', updatedAt: now },
      $setOnInsert: { modules: [], status: 'draft', publishedAt: null, publishedBy: '', publishedVersion: 0, createdAt: now }
    }, { upsert: true });
  }
  log(`\n✓ Saved ${todo.length} draft(s): ${todo.map((p) => p.course).join(', ')}`);
  log(`Backup of the old syllabus records: ${file}`);
  log('Trainers still see the old syllabus until you open Course Syllabus and click Publish.\n');
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('dotenv/config');
  const { default: mongoose } = await import('mongoose');
  const { connectDB } = await import('../src/config/db.js');
  if (!(await connectDB())) process.exit(1);
  const here = path.dirname(fileURLToPath(import.meta.url));
  await run(mongoose.connection.db, { apply: process.argv.includes('--apply'), backupDir: path.join(here, '../scratch/syllabus-backups') });
  await mongoose.disconnect();
  process.exit(0);
}
