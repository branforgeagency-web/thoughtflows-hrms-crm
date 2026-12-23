// ============================================================================
// CCCP STUDENT PAGES — the CCCP dashboard used to download every student and count
// them in the browser. MongoDB now does the counting, and each table asks for one page.
//
//   (GET /cccp/home shows the totals per exam and placement stage — see studentSummary below)
//   GET  /cccp/students/certification   exam pool: ?stage= &q= &page= &limit=
//   GET  /cccp/students/from-training   Master Home: finished training, no company yet
//   GET  /cccp/students/ready           trained, not yet mapped to a company: ?q= &page= &limit=
//   POST /cccp/students/lookup          { ids } → the students behind tickets / placement rows
//
// The stage rules mirror examStageOf / studentReadiness in client/src/utils/cccpStudents.js and
// effectiveStage in constants/placement.js. Indexes: cccp_exam_stage, cccp_placement_stage (Student.js).
// ============================================================================

export const EXAM_STAGES = ['Interested', 'Payment Pending', 'Exam-ready', 'Voucher Booked', 'Exam Written', 'Not Cleared', 'Certified'];

const str = (f) => ({ $convert: { input: `$${f}`, to: 'string', onError: '', onNull: '' } });
const has = (f, regex, options = 'i') => ({ $regexMatch: { input: str(f), regex, options } });
const positive = (f) => ({ $and: [{ $isNumber: `$${f}` }, { $gt: [`$${f}`, 0] }] });

const CERTIFIED = { $and: [has('certified', 'certified'), { $not: [has('certified', 'non[\\s-]?certified')] }] };
const TRAINER_READY = { $or: [{ $eq: ['$trainerRecommendation', 'Ready'] }, { $eq: ['$syllabusCompleted', true] }, { $eq: ['$examApprovalStatus', 'Approved'] }, { $eq: ['$examApprovedByTrainer', true] }] };
const READINESS = {
  $switch: {
    branches: [
      { case: positive('readinessScore'), then: '$readinessScore' },
      { case: positive('mockScore'), then: '$mockScore' },
      { case: has('mockInterview', '/'), then: { $convert: { input: { $arrayElemAt: [{ $split: [str('mockInterview'), '/'] }, 0] }, to: 'double', onError: -1, onNull: -1 } } },
      { case: has('mockInterview', 'Cleared', ''), then: 90 },
      { case: has('certified', 'Certified', ''), then: 95 }
    ],
    default: -1
  }
};
export const EXAM_STAGE = {
  $switch: {
    branches: [
      { case: CERTIFIED, then: 'Certified' },
      { case: has('examStatus', 'fail|not cleared|retake'), then: 'Not Cleared' },
      { case: has('examStatus', 'written|appeared|result'), then: 'Exam Written' },
      { case: { $and: [has('examStatus', 'booked|scheduled'), { $not: [has('examStatus', 'not[\\s-]?(booked|scheduled)')] }] }, then: 'Voucher Booked' },
      { case: { $in: ['$feeStatus', ['Part Paid', 'Pending']] }, then: 'Payment Pending' },
      { case: { $or: [TRAINER_READY, { $gte: [READINESS, 79.5] }] }, then: 'Exam-ready' }
    ],
    default: 'Interested'
  }
};
const atLeast = (f, n) => ({ $and: [{ $isNumber: `$${f}` }, { $gte: [`$${f}`, n] }] });
const AUTO_STAGE = {
  $switch: {
    branches: [
      { case: { $or: [{ $eq: [str('studentId'), ''] }, { $ne: ['$handoverStatus', 'Sent to Training'] }] }, then: 0 },
      { case: { $not: [{ $and: [atLeast('attendancePct', 80), { $or: [atLeast('mockScore', 60), { $eq: ['$trainerRecommendation', 'Ready'] }, { $eq: ['$jobReadyStatus', 'Job Ready'] }] }] }] }, then: 1 },
      { case: { $not: [{ $and: [{ $eq: ['$resumeStatus', 'Approved'] }, { $eq: ['$videoIntroStatus', 'Approved'] }] }] }, then: 2 }
    ],
    default: 3
  }
};
export const PLACEMENT_STAGE = { $cond: [atLeast('placementStage', 4), { $min: [7, '$placementStage'] }, AUTO_STAGE] };

const EXAM_FIELDS = { certified: 1, examStatus: 1, feeStatus: 1, trainerRecommendation: 1, syllabusCompleted: 1, examApprovalStatus: 1, examApprovedByTrainer: 1, readinessScore: 1, mockScore: 1, mockInterview: 1, studentId: 1 };
const PLACEMENT_FIELDS = { studentId: 1, placementStage: 1, handoverStatus: 1, attendancePct: 1, mockScore: 1, trainerRecommendation: 1, jobReadyStatus: 1, resumeStatus: 1, videoIntroStatus: 1 };
const NEWEST = { createdAt: -1, _id: -1 };

export function registerCccpStudentRoutes(router, { Student, PlacementRecord, studentRoleScope, fastStudentScope, contactFilter, escapeRegex, getHrCache, setHrCache, FIELDS }) {
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(500).json({ error: e.message }); } };
  // Same rule as GET /students: CCCP sees every branch, a branch login only its own
  const scopeOf = async (req) => fastStudentScope(req, await studentRoleScope(req));
  const cacheKey = (req, part) => `cccp-${part}:${req.user?.department || ''}|${req.user?.role || ''}|${req.user?.branch || ''}|${req.user?.name || ''}|${req.query.branch || ''}|${req.query.hrName || ''}`;
  const all = (conds) => (conds.length ? [{ $match: { $and: conds } }] : []);
  // Read from the index alone; if it is still being built right after a deploy, read the normal way
  async function run(pipeline, hint) {
    if (hint) { try { return await Student.aggregate(pipeline).hint(hint); } catch (e) { if (!/hint/i.test(e.message)) throw e; } }
    return Student.aggregate(pipeline);
  }
  const pageOf = (q) => ({ page: Math.max(1, parseInt(q.page, 10) || 1), limit: Math.min(100, Math.max(1, parseInt(q.limit, 10) || 25)) });
  const searchCond = (raw) => {
    const q = String(raw || '').trim().slice(0, 80);
    if (!q) return null;
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    const digits = q.replace(/\D/g, '');
    return { $or: [...(digits.length >= 10 ? [contactFilter(Student, { phones: [digits] })] : []), ...['name', 'studentId', 'phone', 'email', 'course', 'branch', 'location', 'trainerName', 'hrName', 'preferredLocations'].map((f) => ({ [f]: rx }))] };
  };
  // The ids are chosen first; the full rows are then read for that page only
  async function rowsOf(ids) {
    const rows = await Student.find({ _id: { $in: ids } }).select(FIELDS).lean();
    const byId = new Map(rows.map((r) => [String(r._id), r]));
    return ids.map((id) => byId.get(String(id))).filter(Boolean);
  }

  async function examCounts(req, conds) {
    const key = cacheKey(req, 'exam-stages');
    const hit = getHrCache(key);
    if (hit) return hit;
    const rows = await run([...all(conds), { $project: { _id: 0, ...EXAM_FIELDS } }, { $group: { _id: EXAM_STAGE, n: { $sum: 1 } } }], 'cccp_exam_stage');
    const stages = Object.fromEntries(EXAM_STAGES.map((s) => [s, rows.find((r) => r._id === s)?.n || 0]));
    return setHrCache(key, { stages, total: rows.reduce((a, r) => a + r.n, 0) });
  }

  // The trainer has finished with the student (Ready / syllabus complete / exam approved), and
  // the student is neither placed nor mapped to a company yet
  const fromTraining = (mapped) => [
    { $or: [{ trainerRecommendation: 'Ready' }, { syllabusCompleted: true }, { examApprovalStatus: 'Approved' }, { examApprovedByTrainer: true }] },
    { studentId: { $nin: [...mapped, '', null] } },
    { statusGroup: { $ne: 'placed' } }
  ];

  // Totals per stage (Master Home, page headers)
  async function studentSummary(req) {
    const key = cacheKey(req, 'summary');
    const hit = getHrCache(key);
    if (hit) return hit;
    const conds = await scopeOf(req);
    const mapped = await PlacementRecord.distinct('studentId');
    const [exam, placement, ready] = await Promise.all([
      examCounts(req, conds),
      run([...all(conds), { $project: { _id: 0, ...PLACEMENT_FIELDS } }, { $group: { _id: PLACEMENT_STAGE, n: { $sum: 1 } } }], 'cccp_placement_stage'),
      Student.countDocuments({ $and: [...conds, ...fromTraining(mapped)] })
    ]);
    return setHrCache(key, {
      total: exam.total, stages: exam.stages,
      placementStages: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((s) => [s, placement.filter((r) => Math.floor(r._id) === s).reduce((a, r) => a + r.n, 0)])),
      ready: { count: ready }
    });
  }

  router.get('/cccp/students/certification', wrap(async (req, res) => {
    const conds = await scopeOf(req);
    const { page, limit } = pageOf(req.query);
    const skip = (page - 1) * limit;
    const stage = EXAM_STAGES.includes(req.query.stage) ? req.query.stage : '';
    const search = searchCond(req.query.q);
    let ids, total;
    if (search) {
      const base = [...all([...conds, search]), { $sort: NEWEST }, { $project: { _id: 1, ...EXAM_FIELDS } }, ...(stage ? [{ $match: { $expr: { $eq: [EXAM_STAGE, stage] } } }] : [])];
      const [r] = await run([...base, { $facet: { rows: [{ $skip: skip }, { $limit: limit }, { $project: { _id: 1 } }], count: [{ $count: 'n' }] } }]);
      ids = r.rows.map((x) => x._id);
      total = r.count[0]?.n || 0;
    } else {
      const [rows, counts] = await Promise.all([
        run([...all(conds), { $sort: NEWEST }, { $project: { _id: 1, ...(stage ? EXAM_FIELDS : {}) } }, ...(stage ? [{ $match: { $expr: { $eq: [EXAM_STAGE, stage] } } }] : []), { $skip: skip }, { $limit: limit }, { $project: { _id: 1 } }], 'cccp_exam_stage'),
        examCounts(req, conds)
      ]);
      ids = rows.map((x) => x._id);
      total = stage ? counts.stages[stage] : counts.total;
    }
    res.json({ items: await rowsOf(ids), total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }));

  // Master Home → "ready for placement mapping", newest first
  router.get('/cccp/students/from-training', wrap(async (req, res) => {
    const query = { $and: [...await scopeOf(req), ...fromTraining(await PlacementRecord.distinct('studentId'))] };
    const { page, limit } = pageOf(req.query);
    const [items, total] = await Promise.all([Student.find(query).select(FIELDS).sort(NEWEST).skip((page - 1) * limit).limit(limit).lean(), Student.countDocuments(query)]);
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }));

  router.get('/cccp/students/ready', wrap(async (req, res) => {
    const conds = [...await scopeOf(req), { studentId: { $nin: [...await PlacementRecord.distinct('studentId'), '', null] } }, { statusGroup: { $ne: 'placed' } }];
    const search = searchCond(req.query.q);
    if (search) conds.push(search);
    const { page, limit } = pageOf(req.query);
    const [r] = await run([
      ...all(conds),
      { $project: { _id: 1, stage: PLACEMENT_STAGE, readiness: READINESS, pick: { $or: [CERTIFIED, { $eq: ['$jobReadyStatus', 'Job Ready'] }, { $eq: ['$trainerRecommendation', 'Ready'] }] } } },
      { $match: { $or: [{ stage: { $gte: 2, $lte: 3 } }, { pick: true }] } },
      { $sort: { stage: -1, readiness: -1, _id: -1 } },
      { $facet: { rows: [{ $skip: (page - 1) * limit }, { $limit: limit }], count: [{ $count: 'n' }] } }
    ]);
    const total = r.count[0]?.n || 0;
    res.json({ items: await rowsOf(r.rows.map((x) => x._id)), total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }));

  async function lookupStudents(req, raw) {
    const ids = [...new Set((Array.isArray(raw) ? raw : []).filter((x) => typeof x === 'string' && x))].slice(0, 2000);
    return ids.length ? Student.find({ $and: [...await scopeOf(req), { studentId: { $in: ids } }] }).select(FIELDS).lean() : [];
  }
  router.post('/cccp/students/lookup', wrap(async (req, res) => { res.json(await lookupStudents(req, req.body?.ids)); }));

  return { studentSummary, lookupStudents };
}
