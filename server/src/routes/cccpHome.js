import CollegePartner from '../models/CollegePartner.js';
import CorporatePartner from '../models/CorporatePartner.js';
import BillingDeal from '../models/BillingDeal.js';
import CccpFollowUp from '../models/CccpFollowUp.js';
import PlacementRecord from '../models/PlacementRecord.js';
import Escalation from '../models/Escalation.js';
import { JobOpening, InterviewSchedule, PlacedStudent, CertificationCleared } from '../models/PlacementTracker.js';
import { PENDING_STATUSES } from './placementTracker.js';

// ============================================================================
// GET /cccp/home — everything CCCP Master Home shows, in one small reply: totals counted by
// MongoDB plus only the rows on screen (6 follow-ups, 6 stuck items, the newest student requests).
// The full lists are loaded by their own pages when those are opened.
// ============================================================================

const SHOW = 6;
const TICKETS = 5; // ?tickets= asks for more ("Show more")
const DAY = 86400000;
// Days before an item counts as stuck — same as SLA_DAYS in client CccpDashboard.jsx
const SLA = { college: 7, billing: 15 };
const COLLEGE_CONTACTED = ['Contacted', 'Decision-Maker Connected'];
const BILLING_OPEN = ['Payment Pending', 'Invoice Raised'];

const oneOf = (field, values) => ({ $sum: { $cond: [{ $in: [`$${field}`, values] }, 1, 0] } });
const totals = async (Model, fields) => {
  const [r] = await Model.aggregate([{ $group: { _id: null, total: { $sum: 1 }, ...fields } }]);
  const { _id, ...rest } = r || {};
  return { total: 0, ...Object.fromEntries(Object.keys(fields).map((k) => [k, 0])), ...rest };
};
const text = (f) => ({ $convert: { input: `$${f}`, to: 'string', onError: '', onNull: '' } });
const withId = (d) => ({ ...d, id: String(d._id) });
const days = (d) => Math.floor((Date.now() - new Date(d).getTime()) / DAY);

export function registerCccpHomeRoute(router, { studentSummary, lookupStudents, todayStr, escapeRegex, isScopedBranchManager, branchShort, deptHeadNameSet, normName }) {
  // Open requests from the Student portal for this cell (certificate release, placement questions)
  async function openTickets(req) {
    const max = Math.min(200, Math.max(1, parseInt(req.query.tickets, 10) || TICKETS));
    const isBM = isScopedBranchManager(req);
    const query = {
      status: { $in: ['open', 'in-progress'] },
      studentId: { $nin: ['', null] },
      $or: [{ departmentCode: /^cccp$/i }, { type: /certificate|placement/i }, { title: /certificate|placement/i }],
      ...(isBM ? { branchName: new RegExp(escapeRegex(branchShort(req.user.branch)), 'i') } : {})
    };
    if (!isBM) {
      const [items, count] = await Promise.all([Escalation.find(query).sort({ createdAt: -1 }).limit(max).lean(), Escalation.countDocuments(query)]);
      return { items, count };
    }
    const heads = await deptHeadNameSet();
    const list = (await Escalation.find(query).sort({ createdAt: -1 }).lean()).filter((e) => !heads.has(normName(e.raisedBy)) && !heads.has(normName(e.hrName)));
    return { items: list.slice(0, max), count: list.length };
  }

  router.get('/cccp/home', async (req, res) => {
    try {
      const today = todayStr();
      const month = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
      const due = { status: { $ne: 'Done' }, $or: [{ date: { $in: ['', null] } }, { date: { $lte: today } }] };
      const late = { status: { $ne: 'Done' }, date: { $gt: '', $lt: today } };
      const quietCollege = { stage: { $in: COLLEGE_CONTACTED }, updatedAt: { $lte: new Date(Date.now() - (SLA.college + 1) * DAY) } };
      const noOutcome = { status: 'Interview Scheduled', interviewDate: { $lt: new Date(today) } };
      const quietBilling = { status: { $in: BILLING_OPEN }, updatedAt: { $lte: new Date(Date.now() - (SLA.billing + 1) * DAY) } };
      const few = (Model, q, sort = { createdAt: -1 }) => Promise.all([Model.find(q).sort(sort).limit(SHOW).lean(), Model.countDocuments(q)]);
      const byTime = { date: 1, time: 1 };

      const [students, colleges, companies, placements, billing, dueRows, stuckC, stuckP, stuckB, stuckF, tickets, open, interviews, pending, followUp, placed, certified] = await Promise.all([
        studentSummary(req),
        totals(CollegePartner, {
          signed: { $sum: { $cond: [{ $or: [{ $eq: ['$stage', 'MOU Signed'] }, { $and: [{ $regexMatch: { input: text('mouStatus'), regex: 'signed', options: 'i' } }, { $not: [{ $regexMatch: { input: text('mouStatus'), regex: 'not', options: 'i' } }] }] }] }, 1, 0] } },
          contacted: oneOf('stage', COLLEGE_CONTACTED), appointment: oneOf('stage', ['Appointment Fixed', 'Visit Completed']), workshop: oneOf('stage', ['Workshop Completed', 'Student Data Collected', 'HR Handover Done'])
        }),
        totals(CorporatePartner, { contacted: oneOf('stage', ['Contacted', 'Decision-Maker Connected']), meeting: oneOf('stage', ['Meeting Fixed', 'Meeting Done']), requirement: oneOf('stage', ['Requirement Received']), training: oneOf('stage', ['Training Active']) }),
        totals(PlacementRecord, { mapped: { $sum: { $cond: [{ $in: [text('company'), ['', '—', '— unmapped —']] }, 0, 1] } }, interview: oneOf('status', ['Interview Scheduled']), selected: oneOf('status', ['Selected']), joined: oneOf('status', ['Joined']) }),
        BillingDeal.countDocuments({ status: { $in: BILLING_OPEN } }),
        few(CccpFollowUp, due, byTime), few(CollegePartner, quietCollege), few(PlacementRecord, noOutcome), few(BillingDeal, quietBilling), few(CccpFollowUp, late, byTime),
        openTickets(req),
        JobOpening.countDocuments({ status: 'Open' }), InterviewSchedule.countDocuments(month), InterviewSchedule.countDocuments({ ...month, status: { $in: PENDING_STATUSES } }),
        InterviewSchedule.countDocuments({ status: { $in: PENDING_STATUSES }, followUpDate: { $gt: '', $lte: today } }), PlacedStudent.countDocuments(month), CertificationCleared.countDocuments(month)
      ]);

      const stuck = [
        ...stuckC[0].map((c) => ({ key: `clg-${c._id}`, label: `${c.name} — no response`, tag: `${days(c.updatedAt)}d`, title: `${c.name} - response pending`, item: withId(c), nav: 'campus' })),
        ...stuckP[0].map((p) => ({ key: `plc-${p._id}`, label: `${p.name} — interview outcome missing`, tag: p.interview || 'Past', title: `${p.name} - ${p.company}`, item: withId(p), nav: 'placement' })),
        ...stuckB[0].map((b) => ({ key: `bil-${b._id}`, label: `${b.deal} — ${String(b.status).toLowerCase()}`, tag: `${days(b.updatedAt)}d`, title: b.deal, item: withId(b), nav: 'billing' })),
        ...stuckF[0].map((f) => ({ key: `fu-${f._id}`, label: `${f.who}: ${f.action}`, tag: 'Overdue', title: f.action, item: withId(f), nav: 'calendar' }))
      ].slice(0, SHOW);

      res.json({
        students, colleges, companies, placements, billing: { pending: billing },
        followUps: { due: dueRows[1], items: dueRows[0].map(withId) },
        stuck: { count: stuckC[1] + stuckP[1] + stuckB[1] + stuckF[1], items: stuck },
        tickets: { ...tickets, students: tickets.items.length ? await lookupStudents(req, tickets.items.map((t) => t.studentId)) : [] },
        tracker: { open, interviews, pending, due: followUp, placed, certified }
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}
