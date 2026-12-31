import Batch from '../models/Batch.js';
import Student from '../models/Student.js';
import ClassAttendance from '../models/ClassAttendance.js';

// ============================================================================
// Batch-wise student attendance (Trainer dashboards → Attendance)
//   GET /training/batch-attendance?month=YYYY-MM            every batch: students, classes, marks, %
//   GET /training/batch-attendance?month=YYYY-MM&batch=…    one batch: each student × each class
// A trainer sees the batches they take (also as a later-stage trainer), a Team Lead / Manager their
// team's, the Head and Admin all. A batch taken over from another trainer keeps its earlier classes.
// Late counts as attended, as in Student.attendancePct.
// ============================================================================

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const LOW = 75;
const markOf = (v) => (v === 'Present' ? 'P' : v === 'Late' ? 'L' : v === 'Absent' ? 'A' : '');
const keyOf = (s) => String(s.studentId || s._id);
const FIELDS = 'studentId name batchId batchName attendancePct mode branch trainerId trainerName';

export function registerBatchAttendanceRoutes(router, { trainerScope, batchMatchKey, todayStr, escapeRegex }) {
  router.get('/training/batch-attendance', async (req, res) => {
    try {
      const today = todayStr();
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? String(req.query.month) : today.slice(0, 7);
      const dates = { $gte: `${month}-01`, $lte: `${month}-31` };
      const scope = await trainerScope(req);
      const all = scope.role === 'head';
      const ids = scope.list.map((t) => t.trainerId).filter(Boolean);
      const mine = all ? {} : { trainerId: { $in: ids } };

      // Batches in reach: their own records, plus names that only students or saved attendance carry
      const [batchDocs, theirStudents, theirClasses] = await Promise.all([
        Batch.find(all ? {} : { $or: [mine, { 'stages.trainerId': { $in: ids } }] })
          .select('batchName batchCode course trainerId trainerName scheduledTime mode branch status').lean(),
        Student.find({ ...mine, batchName: { $nin: ['', null] } }).select(FIELDS).lean(),
        ClassAttendance.find({ ...mine, date: dates }).select('batch trainerName').lean()
      ]);
      const batches = new Map(); // match key → batch
      batchDocs.forEach((b) => batches.set(batchMatchKey(b.batchName), { ...b, id: String(b._id) }));
      const addName = (name, more = {}) => { const k = batchMatchKey(name); if (k && !batches.has(k)) batches.set(k, { batchName: name, ...more }); };
      theirStudents.forEach((s) => addName(s.batchName, { trainerId: s.trainerId, trainerName: s.trainerName }));
      theirClasses.forEach((a) => addName(a.batch, { trainerName: a.trainerName }));

      const wanted = String(req.query.batch || '').trim();
      if (wanted) {
        const b = batches.get(batchMatchKey(wanted));
        if (!b) return res.status(403).json({ error: 'This batch is not allocated to you.' });
        return res.json(await oneBatch(b, month, dates));
      }

      // Whole batches, whoever took the class
      const names = [...new Set([...[...batches.values()].map((b) => b.batchName), ...theirStudents.map((s) => s.batchName)])];
      // Attendance saved under another spelling of the same batch name (extra spaces, dots) counts too
      const classNames = all ? [] : (await ClassAttendance.distinct('batch', { date: dates })).filter((n) => batches.has(batchMatchKey(n)));
      const [classes, students] = await Promise.all([
        ClassAttendance.find({ date: dates, ...(all ? {} : { batch: { $in: classNames } }) }).select('batch date records').lean(),
        all ? theirStudents : Student.find({ $or: [{ batchName: { $in: names } }, { batchId: { $in: batchDocs.map((b) => String(b._id)) } }] }).select(FIELDS).lean()
      ]);
      const rows = new Map([...batches].map(([k, b]) => [k, { ...rowOf(b), students: 0, classes: 0, present: 0, late: 0, absent: 0, lastClass: '', today: null, who: new Map() }]));
      students.forEach((s) => { const r = rows.get(batchMatchKey(s.batchName)); if (r) r.students += 1; });
      classes.forEach((c) => {
        const r = rows.get(batchMatchKey(c.batch));
        if (!r) return;
        r.classes += 1;
        if (c.date > r.lastClass) r.lastClass = c.date;
        for (const [sid, v] of Object.entries(c.records || {})) {
          const m = markOf(v);
          if (!m) continue;
          r[m === 'P' ? 'present' : m === 'L' ? 'late' : 'absent'] += 1;
          const w = r.who.get(sid) || { on: 0, n: 0 };
          w.n += 1; if (m !== 'A') w.on += 1;
          r.who.set(sid, w);
          if (c.date === today) { r.today = r.today || { attended: 0, marked: 0 }; r.today.marked += 1; if (m !== 'A') r.today.attended += 1; }
        }
      });
      const list = [...rows.values()].map(({ who, ...r }) => ({
        ...r, pct: pct(r.present + r.late, r.present + r.late + r.absent), low: [...who.values()].filter((w) => pct(w.on, w.n) < LOW).length
      }))
        // Finished batches only while they have classes in the month
        .filter((r) => r.classes || (r.students && !['Completed', 'Archived'].includes(r.status)))
        .sort((a, b) => Number(!a.classes) - Number(!b.classes) || a.batch.localeCompare(b.batch, undefined, { numeric: true }));
      return res.json({ month, today, role: scope.role, low: LOW, batches: list });
    } catch (e) { return res.status(e.status || 500).json({ error: e.message }); }
  });

  const rowOf = (b) => ({
    batch: b.batchName, code: b.batchCode || '', course: b.course || '', trainerName: b.trainerName || '', time: b.scheduledTime || '',
    mode: b.mode || '', branch: b.branch || '', status: b.status || ''
  });

  async function oneBatch(b, month, dates) {
    const key = batchMatchKey(b.batchName);
    // The name may be typed with other spaces / dots in older records, so it is compared cleaned
    const names = (await ClassAttendance.distinct('batch', { date: dates })).filter((n) => batchMatchKey(n) === key);
    const [classes, current] = await Promise.all([
      ClassAttendance.find({ date: dates, batch: { $in: names } }).select('batch date topic trainerName records').sort({ date: 1, createdAt: 1 }).lean(),
      Student.find({ $or: [...(b.id ? [{ batchId: b.id }] : []), { batchName: new RegExp(`^\\s*${escapeRegex(b.batchName)}\\s*$`, 'i') }] }).select(FIELDS).lean()
    ]);
    const people = new Map(current.map((s) => [keyOf(s), { s, moved: false }]));
    // Attendance saved before a student had an ID is under the record id
    const alias = new Map(current.map((s) => [String(s._id), keyOf(s)]));
    const others = [...new Set(classes.flatMap((c) => Object.keys(c.records || {})))].filter((k) => !people.has(k) && !alias.has(k));
    if (others.length) {
      const objectIds = others.filter((k) => /^[0-9a-f]{24}$/i.test(k));
      const left = await Student.find({ $or: [{ studentId: { $in: others } }, ...(objectIds.length ? [{ _id: { $in: objectIds } }] : [])] }).select(FIELDS).lean();
      left.forEach((s) => { people.set(keyOf(s), { s, moved: true }); alias.set(String(s._id), keyOf(s)); });
    }
    const marks = classes.map((c) => new Map(Object.entries(c.records || {}).map(([k, v]) => [alias.get(k) || k, markOf(v)])));
    const students = [...people].map(([k, { s, moved }]) => {
      const days = marks.map((m) => m.get(k) || '');
      const n = (x) => days.filter((d) => d === x).length;
      const [present, late, absent] = [n('P'), n('L'), n('A')];
      return { id: k, name: s.name || k, mode: s.mode || '', branch: s.branch || '', moved, days, present, late, absent, pct: pct(present + late, present + late + absent), overall: typeof s.attendancePct === 'number' ? s.attendancePct : null };
    }).sort((x, y) => Number(x.moved) - Number(y.moved) || x.name.localeCompare(y.name));
    return {
      month, low: LOW, batch: rowOf(b),
      classes: classes.map((c, i) => ({ date: c.date, topic: c.topic || '', trainerName: c.trainerName || '', attended: [...marks[i].values()].filter((m) => m === 'P' || m === 'L').length, marked: [...marks[i].values()].filter(Boolean).length })),
      students
    };
  }
}
