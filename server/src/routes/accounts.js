import mongoose from 'mongoose';
import Student from '../models/Student.js';
import Payslip from '../models/Payslip.js';
import AccountEntry from '../models/AccountEntry.js';
import AuditLog from '../models/AuditLog.js';
import { periodOf } from './foundersDesk.js';
import { isPayrollAdmin } from './payroll.js';
import { fact, reading, NotReady } from '../utils/liveFacts.js';
import { toXlsx, toPdf } from '../utils/foundersExport.js';
import { isFounderLogin } from '../utils/leadershipAccess.js';

// ============================================================================
// ACCOUNTS — fees received, money going out, salaries paid and profit.
//
//   GET   /accounts/options                       branches, categories, what this login may do
//   GET   /accounts/summary                       figures, charts and reports of a period
//   GET   /accounts/fees | /receipts | /entries   lists, one page at a time
//   GET   /accounts/students/:sid                 one student with every receipt
//   POST  /accounts/students/:sid/payments        record a fee payment
//   POST  /accounts/receipts/:sid/:i/check        tick a receipt as seen in the bank
//   PATCH /accounts/receipts/:sid/:i              correct a receipt
//   POST  /accounts/receipts/:sid/:i/cancel       cancel a receipt
//   POST  /accounts/entries                       expense | petty cash | refund | salary payment
//   POST  /accounts/entries/:id/withdraw | /decision
//   GET   /accounts/payroll, /accounts/payroll/:id
//   GET   /accounts/export                        ?format=xlsx|pdf &list=… or &report=…
//
// Who: the Accounts Manager (every branch). Admin and Founders can open it and approve.
// Without approval: fee payments, receipt corrections and cancellations.
// With approval:    expenses, petty cash, refunds, marking salaries paid.
//
// Fee money lives only in the student's receipts, as everywhere else in the portal. A receipt is
// never deleted: a correction, a cancellation or a refund adds its own line (plus or minus), so
// HR reports, the Leadership Hub and this page always add up to the same total.
// ============================================================================

const LIMIT = 100;
const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));
const sum = (rows, f) => rows.reduce((t, r) => t + (Number(typeof f === 'function' ? f(r) : r[f]) || 0), 0);
const rupees = (n) => `${n < 0 ? '-' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;
const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const dayText = (d) => (isDay(d) ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const monthText = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const refKey = (v) => text(v).replace(/\s+/g, '').toLowerCase();
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

export const HEAD_OFFICE = 'Head office';
export const EXPENSE_CATEGORIES = ['Rent', 'Electricity and water', 'Internet and phone', 'Advertising', 'Software and hosting', 'Exam fees paid', 'Study material and printing', 'Office supplies', 'Furniture and equipment', 'Repairs and maintenance', 'Travel', 'Food and events', 'Staff welfare', 'PF, ESI and TDS paid', 'Professional fees', 'Bank charges', 'Other'];
export const PAY_MODES = ['Cash', 'UPI', 'Bank transfer', 'Card', 'Cheque'];
const PETTY = 'Petty cash';

export const isAccountsLogin = (u = {}) => String(u.department || '').toLowerCase() === 'accounts';
export const mayApproveAccounts = (u = {}) => isPayrollAdmin(u) || isFounderLogin(u);

const C = {
  text: (k, label) => ({ k, label }), n: (k, label) => ({ k, label, f: 'num' }), inr: (k, label) => ({ k, label, f: 'inr' }), day: (k, label) => ({ k, label, f: 'day' })
};

export function registerAccountsRoutes(router, d) {
  const today = () => d.todayStr();
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (!e.status) console.error('[accounts]', e);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Try again.' });
    }
  };
  const audit = (req, action, details) => AuditLog.create({ user: req.user?.name || 'Accounts', action, category: 'Accounts', details: text(details, 500) }).catch(() => {});
  const who = (req) => text(req.user?.name || req.user?.email, 80);

  router.use('/accounts', (req, res, next) => {
    if (!isAccountsLogin(req.user) && !mayApproveAccounts(req.user)) return res.status(403).json({ error: 'The Accounts dashboard is for the Accounts Manager and Admin only.' });
    return next();
  });

  // ==== fees: one small row per student, kept in memory ==============================
  // All students are read once; after that only those changed since, as students records are large.
  // Older corrections carry only their mode or a minus amount
  const typeOf = (r) => (r.refund ? 'refund' : r.correction || /^correction$/i.test(text(r.mode)) || num(r.amount) < 0 ? 'correction' : 'payment');
  const FIELDS = 'studentId name phone branch leadBranch location course courseFee paidAmount pendingBalance nextDueDate hrName receipts';
  const FULL_MS = 60 * 60000;
  const rowOf = (s, branches) => {
    const fee = num(s.courseFee); const paid = num(s.paidAmount);
    return {
      id: String(s._id), sid: text(s.studentId), name: text(s.name), phone: text(s.phone, 30), hr: text(s.hrName, 80), course: text(s.course, 80),
      branch: d.matchBranch(d.studentBranchText(s), branches)?.name || text(d.studentBranchText(s), 60) || 'Not set',
      fee, paid, bal: s.pendingBalance != null && s.pendingBalance !== '' ? Math.max(0, num(s.pendingBalance)) : Math.max(0, fee - paid),
      due: isDay(String(s.nextDueDate || '').slice(0, 10)) ? String(s.nextDueDate).slice(0, 10) : '',
      receipts: (Array.isArray(s.receipts) ? s.receipts : []).map((r, i) => ({
        i, no: text(r.receiptNo, 60), day: d.dayKeyIst(r.date || r.at), amount: num(r.amount), mode: text(r.mode, 40), ref: text(r.reference, 80), label: text(r.label, 200), by: text(r.recordedBy, 80),
        type: typeOf(r),
        of: text(r.reverses, 60), checked: r.checkedBy || '', checkedAt: r.checkedAt || null, cancelled: r.cancelledBy || '', why: text(r.cancelReason, 200)
      }))
    };
  };
  let live = null; // the rows in memory, so a change made here shows at once
  const students = fact('accounts-students', async () => {
    const at = Date.now();
    const branches = await d.branchList();
    const full = !live || at - live.fullAt > FULL_MS;
    const [changed, ids] = await Promise.all([
      Student.find(full ? {} : { updatedAt: { $gte: new Date(live.at - 60000) } }).select(FIELDS).lean(),
      full ? null : Student.find({}).select('_id').hint({ _id: 1 }).lean()
    ]);
    const byId = new Map();
    const fresh = new Map(changed.map((s) => [String(s._id), rowOf(s, branches)]));
    if (full) fresh.forEach((v, k) => byId.set(k, v));
    else {
      const missing = [];
      for (const { _id } of ids) { const k = String(_id); const r = fresh.get(k) || live.byId.get(k); if (r) byId.set(k, r); else missing.push(_id); }
      if (missing.length) (await Student.find({ _id: { $in: missing } }).select(FIELDS).lean()).forEach((s) => byId.set(String(s._id), rowOf(s, branches)));
    }
    live = { byId, at, fullAt: full ? at : live.fullAt };
    return live;
  });
  const show = async (st) => { const row = rowOf(st.toObject ? st.toObject() : st, await d.branchList()); if (live) live.byId.set(row.id, row); return row; };
  const ready = async (fn) => {
    try { return (await reading(fn)).data; } catch (e) { if (!(e instanceof NotReady)) throw e; }
    return (await reading(fn, { wait: true })).data;
  };
  const page = async (fn) => {
    try { const { data, old, at } = await reading(fn); return { ...data, old, at }; } catch (e) { if (!(e instanceof NotReady)) throw e; return { preparing: true, old: true }; }
  };

  // The same transaction ID on two receipts: likely one payment entered twice
  const sameRefs = (list) => {
    const seen = new Map();
    for (const s of list) for (const r of s.receipts) if (r.type === 'payment' && !r.cancelled && refKey(r.ref).length > 5) { const k = refKey(r.ref); seen.set(k, [...(seen.get(k) || []), `${s.name} (${r.no || s.sid})`]); }
    return seen;
  };

  // ==== filters ========================================================================
  const readPeriod = (q) => {
    const t = today();
    if (q.range === 'fy' || q.range === 'lastFy') { // April to March
      const y = Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < 4 ? 1 : 0) - (q.range === 'lastFy' ? 1 : 0);
      return { key: q.range, from: `${y}-04-01`, to: `${y + 1}-03-31`, label: `Financial year ${y}-${String(y + 1).slice(2)}` };
    }
    return periodOf(q, t);
  };
  const inside = (p, day) => !p.from || (Boolean(day) && day >= p.from && day <= p.to);
  const dayFilter = (p) => (p.from ? { day: { $gte: p.from, $lte: p.to } } : {});
  const branchNames = async () => (await d.branchList()).map((b) => b.name);
  const branchName = async (v, { headOffice = true } = {}) => {
    const s = text(v, 60);
    if (!s || s === HEAD_OFFICE) { if (headOffice) return ''; throw bad('Choose the branch.'); }
    const hit = (await branchNames()).find((b) => b === s);
    if (!hit) throw bad('Choose a branch from the list.');
    return hit;
  };
  const pickBranch = async (v) => (!v ? null : v === HEAD_OFFICE ? '' : branchName(v)); // null = every branch

  // ==== petty cash =====================================================================
  async function pettyBalances(except) {
    const rows = await AccountEntry.aggregate([
      { $match: { status: { $in: ['approved', 'pending'] }, ...(except ? { _id: { $ne: except } } : {}), $or: [{ kind: 'petty' }, { kind: 'expense', mode: PETTY }] } },
      { $group: { _id: { b: '$branch', k: '$kind', s: '$status' }, amount: { $sum: '$amount' } } }
    ]);
    const by = new Map();
    for (const { _id, amount } of rows) {
      const x = by.get(_id.b) || { branch: _id.b, given: 0, spent: 0, waiting: 0 };
      if (_id.k === 'petty') { if (_id.s === 'approved') x.given += amount; } else if (_id.s === 'approved') x.spent += amount; else x.waiting += amount;
      by.set(_id.b, x);
    }
    return [...by.values()].map((x) => ({ ...x, name: x.branch || HEAD_OFFICE, balance: x.given - x.spent })).sort((a, b) => a.name.localeCompare(b.name));
  }

  // ==== the figures of a period ==========================================================
  const MONTHS_NOTE = 'The financial year, April to March, that the chosen period ends in.';
  async function summary(q) {
    const p = readPeriod(q);
    const t = today();
    const branch = await pickBranch(text(q.branch, 60));
    const fyEnd = p.to && p.to < t ? p.to : t;
    const fyStart = `${Number(fyEnd.slice(0, 4)) - (Number(fyEnd.slice(5, 7)) < 4 ? 1 : 0)}-04`;
    const months = Array.from({ length: 12 }, (_, i) => addMonths(fyStart, i));
    const branches = await d.branchList();
    const [st, entries, slips, petty, waiting] = await Promise.all([
      students(),
      AccountEntry.find({ kind: { $in: ['expense'] }, status: 'approved' }).select('day amount branch category').lean(),
      Payslip.find({ status: 'paid' }).select('paidOn net branch month').lean(),
      pettyBalances(),
      AccountEntry.aggregate([{ $match: { status: 'pending' } }, { $group: { _id: '$kind', n: { $sum: 1 }, amount: { $sum: '$amount' } } }])
    ]);
    const at = (b) => branch === null || b === branch;
    const mine = [...st.byId.values()].filter((s) => at(s.branch));
    const blank = (name) => ({ name, fees: 0, refunds: 0, expenses: 0, salaries: 0 });
    const byMonth = new Map(months.map((m) => [m, blank(monthText(m))]));
    const byBranch = new Map(); const byCat = new Map(); const byMode = new Map();
    const total = blank('');
    const add = (day, b, key, amount) => {
      if (day && byMonth.has(day.slice(0, 7))) byMonth.get(day.slice(0, 7))[key] += amount;
      if (!inside(p, day)) return false;
      const name = b || HEAD_OFFICE;
      if (!byBranch.has(name)) byBranch.set(name, blank(name));
      byBranch.get(name)[key] += amount; total[key] += amount;
      return true;
    };
    let receipts = 0; let undated = 0; let unchecked = 0; let uncheckedAmount = 0; let todayFees = 0;
    for (const s of mine) for (const r of s.receipts) {
      if (!r.day) undated += 1;
      if (r.day === t && r.type !== 'refund') todayFees += r.amount;
      if (!add(r.day, s.branch, r.type === 'refund' ? 'refunds' : 'fees', r.type === 'refund' ? -r.amount : r.amount)) continue;
      if (r.type !== 'payment') continue;
      receipts += 1;
      if (!r.checked && !r.cancelled) { unchecked += 1; uncheckedAmount += r.amount; }
      if (!r.cancelled) { const k = r.mode || 'Not entered'; const x = byMode.get(k) || { name: k, receipts: 0, amount: 0 }; x.receipts += 1; x.amount += r.amount; byMode.set(k, x); }
    }
    for (const e of entries) if (at(e.branch) && add(e.day, e.branch, 'expenses', e.amount)) { const x = byCat.get(e.category) || { name: e.category, count: 0, amount: 0 }; x.count += 1; x.amount += e.amount; byCat.set(e.category, x); }
    for (const x of slips) { const b = d.matchBranch(x.branch, branches)?.name || ''; if (at(b)) add(d.dayKeyIst(x.paidOn) || `${x.month}-28`, b, 'salaries', num(x.net)); }
    const done = (x) => ({ ...x, out: x.refunds + x.expenses + x.salaries, profit: x.fees - x.refunds - x.expenses - x.salaries });
    const all = done(total);
    const owing = mine.filter((s) => s.bal > 0); const overdue = owing.filter((s) => s.due && s.due < t);
    const money = (label) => [C.text('name', label), C.inr('fees', 'Fees received'), C.inr('refunds', 'Refunds'), C.inr('expenses', 'Expenses'), C.inr('salaries', 'Salaries paid'), C.inr('profit', 'Profit')];
    const monthRows = [...byMonth.values()].map(done);
    return {
      period: p.label, months: monthRows,
      figures: {
        ...all, receipts, todayFees, unchecked, uncheckedAmount, pending: sum(owing, 'bal'), owing: owing.length, overdue: sum(overdue, 'bal'), overdueStudents: overdue.length,
        petty: sum(petty.filter((x) => at(x.branch)), 'balance'), waiting: sum(waiting, 'n'), waitingAmount: sum(waiting, 'amount')
      },
      petty: petty.filter((x) => at(x.branch)),
      notes: undated ? [`${undated.toLocaleString('en-IN')} receipts have no date, so they count only under All time.`] : [],
      reports: [
        { key: 'months', title: 'Profit by month', note: MONTHS_NOTE, columns: money('Month'), rows: monthRows, total: done(monthRows.reduce((a, r) => { for (const k of ['fees', 'refunds', 'expenses', 'salaries']) a[k] += r[k]; return a; }, blank('Total'))) },
        { key: 'branches', title: 'Profit by branch', columns: money('Branch'), rows: [...byBranch.values()].map(done).sort((a, b) => b.profit - a.profit), total: { ...all, name: 'Total' } },
        { key: 'categories', title: 'Expenses by type', columns: [C.text('name', 'Type'), C.n('count', 'Entries'), C.inr('amount', 'Amount')], rows: [...byCat.values()].sort((a, b) => b.amount - a.amount), total: { name: 'Total', count: sum([...byCat.values()], 'count'), amount: total.expenses } },
        { key: 'modes', title: 'Fees by payment mode', note: 'Cancelled receipts, corrections and refunds are not included.', columns: [C.text('name', 'Payment mode'), C.n('receipts', 'Receipts'), C.inr('amount', 'Amount')], rows: [...byMode.values()].sort((a, b) => b.amount - a.amount), total: { name: 'Total', receipts: sum([...byMode.values()], 'receipts'), amount: sum([...byMode.values()], 'amount') } },
        { key: 'petty', title: 'Petty cash', note: 'Balance today. The dates above do not change it.', columns: [C.text('name', 'Branch'), C.inr('given', 'Given'), C.inr('spent', 'Spent'), C.inr('waiting', 'Spent, waiting for approval'), C.inr('balance', 'Balance')], rows: petty.filter((x) => at(x.branch)), total: null }
      ]
    };
  }

  // ==== lists ============================================================================
  const KIND_LABEL = { expense: 'Expense', petty: 'Petty cash given', refund: 'Refund', salary: 'Salaries' };
  const STATUS_LABEL = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };
  const entryView = (e) => ({
    id: String(e._id), kind: e.kind, kindLabel: KIND_LABEL[e.kind], status: e.status, statusLabel: STATUS_LABEL[e.status], day: e.day, amount: e.amount, branch: e.kind === 'salary' || e.kind === 'refund' ? e.branch : e.branch || HEAD_OFFICE,
    category: e.category, paidTo: e.kind === 'refund' ? `${e.studentName} (${e.studentId})` : e.paidTo, mode: e.mode, ref: e.reference, note: e.note, month: e.month, slips: e.slips,
    requestedBy: e.requestedBy, decidedBy: e.decidedBy, decidedAt: e.decidedAt, decisionNote: e.decisionNote
  });
  async function list(kind, q, skip, limit) {
    const find = text(q.q, 60).toLowerCase();
    const branch = await pickBranch(text(q.branch, 60));
    const t = today();
    if (kind === 'fees') {
      const state = ['owing', 'overdue', 'paid', 'all'].includes(q.state) ? q.state : 'owing';
      const rows = [...(await students()).byId.values()].filter((s) => (branch === null || s.branch === branch)
        && (state === 'all' || (state === 'paid' ? s.bal === 0 && s.paid > 0 : s.bal > 0 && (state === 'owing' || (s.due && s.due < t))))
        && (!find || [s.name, s.sid, s.phone].some((v) => v.toLowerCase().includes(find))))
        .sort(state === 'overdue' ? (a, b) => a.due.localeCompare(b.due) : (a, b) => b.bal - a.bal || a.name.localeCompare(b.name));
      return {
        title: { owing: 'Pending fees', overdue: 'Overdue fees', paid: 'Fully paid students', all: 'Student fees' }[state], total: rows.length,
        totals: { fee: sum(rows, 'fee'), paid: sum(rows, 'paid'), bal: sum(rows, 'bal') },
        columns: [C.text('name', 'Student'), C.text('sid', 'Student ID'), C.text('phone', 'Phone'), C.text('branch', 'Branch'), C.text('course', 'Course'), C.text('hr', 'HR'), C.inr('fee', 'Course fee'), C.inr('paid', 'Paid'), C.inr('bal', 'Pending'), C.day('due', 'Due date')],
        rows: rows.slice(skip, skip + limit).map(({ receipts, ...s }) => ({ ...s, late: Boolean(s.bal > 0 && s.due && s.due < t) }))
      };
    }
    if (kind === 'receipts') {
      const p = readPeriod(q);
      const all = [...(await students()).byId.values()];
      const refs = sameRefs(all);
      const state = ['unchecked', 'checked', 'cancelled', 'changes', 'twice'].includes(q.state) ? q.state : 'all';
      const rows = [];
      for (const s of all) {
        if (branch !== null && s.branch !== branch) continue;
        for (const r of s.receipts) {
          if (!inside(p, r.day)) continue;
          const twins = r.type === 'payment' && !r.cancelled ? refs.get(refKey(r.ref)) : null;
          const twice = twins && twins.length > 1 ? twins.filter((x) => x !== `${s.name} (${r.no || s.sid})`).slice(0, 2).join(', ') || 'another receipt of this student' : '';
          const ok = state === 'all' || (state === 'changes' ? r.type !== 'payment' : state === 'twice' ? twice : r.type === 'payment' && (state === 'cancelled' ? r.cancelled : !r.cancelled && Boolean(r.checked) === (state === 'checked')));
          if (!ok || (find && ![s.name, s.sid, s.phone, r.no, r.ref].some((v) => v.toLowerCase().includes(find)))) continue;
          rows.push({
            ...r, key: `${s.id}:${r.i}`, sid: s.sid, name: s.name, branch: s.branch, twice,
            state: r.type === 'refund' ? 'Refund' : r.type === 'correction' ? 'Correction' : r.cancelled ? 'Cancelled' : r.checked ? 'Checked' : 'Not checked'
          });
        }
      }
      rows.sort((a, b) => b.day.localeCompare(a.day) || b.no.localeCompare(a.no));
      return {
        title: { all: 'Receipts', unchecked: 'Receipts not checked', checked: 'Receipts checked', cancelled: 'Cancelled receipts', changes: 'Corrections and refunds', twice: 'Same transaction ID used twice' }[state], range: p.label,
        total: rows.length, totals: { amount: sum(rows, 'amount') },
        columns: [C.day('day', 'Date'), C.text('no', 'Receipt'), C.text('name', 'Student'), C.text('sid', 'Student ID'), C.text('branch', 'Branch'), C.text('mode', 'Mode'), C.text('ref', 'Transaction ID'), C.text('label', 'For'), C.text('by', 'Entered by'), C.text('state', 'Status'), C.inr('amount', 'Amount')],
        rows: rows.slice(skip, skip + limit)
      };
    }
    if (kind === 'entries') {
      const p = readPeriod(q);
      const status = Object.hasOwn(STATUS_LABEL, q.status) ? q.status : '';
      // What waits for approval is shown whatever its date
      const match = {
        ...(status === 'pending' ? {} : dayFilter(p)), ...(status ? { status } : {}),
        ...(Object.hasOwn(KIND_LABEL, q.kind) ? { kind: q.kind } : q.kind === 'spend' ? { kind: { $in: ['expense', 'petty'] } } : {}),
        ...(branch === null ? {} : { branch }), ...(EXPENSE_CATEGORIES.includes(q.category) ? { category: q.category } : {})
      };
      if (find) { const rx = new RegExp(d.escapeRegex(find), 'i'); match.$or = ['paidTo', 'reference', 'note', 'studentName', 'studentId', 'category'].map((k) => ({ [k]: rx })); }
      const [rows, tot] = await Promise.all([
        AccountEntry.find(match).sort({ day: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
        AccountEntry.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: status ? '$amount' : { $cond: [{ $in: ['$status', ['approved', 'pending']] }, '$amount', 0] } } } }])
      ]);
      return {
        title: q.kind === 'refund' ? 'Refunds' : q.kind === 'salary' ? 'Salary payments' : q.kind === 'spend' || q.kind === 'expense' ? 'Expenses' : 'Accounts entries', range: status === 'pending' ? 'Waiting for approval' : p.label, note: status ? '' : 'The total leaves out rejected and withdrawn entries.',
        total: tot[0]?.n || 0, totals: { amount: tot[0]?.amount || 0 },
        columns: [C.day('day', 'Date'), C.text('kindLabel', 'Entry'), C.text('branch', 'Branch'), C.text('category', 'Type'), C.text('paidTo', 'Paid to'), C.text('mode', 'Mode'), C.text('ref', 'Reference'), C.text('note', 'Note'), C.text('requestedBy', 'Entered by'), C.text('statusLabel', 'Status'), C.inr('amount', 'Amount')],
        rows: rows.map(entryView)
      };
    }
    if (kind === 'payroll') {
      const out = await payroll(q);
      return { title: `Salaries ${monthText(out.month)}`, range: monthText(out.month), total: out.rows.length, totals: { net: sum(out.rows, 'net') }, columns: [C.text('name', 'Employee'), C.text('code', 'Employee code'), C.text('branch', 'Branch'), C.text('designation', 'Designation'), C.inr('gross', 'Gross'), C.inr('deductions', 'Deductions'), C.inr('net', 'Net pay'), C.text('stateLabel', 'Status'), C.day('paidOn', 'Paid on'), C.text('ref', 'Reference')], rows: out.rows.slice(skip, skip + limit) };
    }
    throw bad('Unknown list', 404);
  }

  // ==== payroll ==========================================================================
  // Only payslips Admin has already approved reach Accounts
  async function payroll(q) {
    const month = isMonth(q.month) ? q.month : addMonths(today().slice(0, 7), -1);
    const branch = await pickBranch(text(q.branch, 60));
    const branches = await d.branchList();
    const [slips, asked, notReady] = await Promise.all([
      Payslip.find({ month, status: { $in: ['approved', 'paid'] } }).select('employeeName employeeCode branch designation role gross totalDeductions net status paidOn paymentRef').lean(),
      AccountEntry.find({ kind: 'salary', status: 'pending', month }).select('slips.id').lean(),
      Payslip.countDocuments({ month, status: { $in: ['draft', 'submitted'] } })
    ]);
    const waiting = new Set(asked.flatMap((e) => (e.slips || []).map((s) => s.id)));
    const rows = slips.map((s) => {
      const id = String(s._id);
      const state = s.status === 'paid' ? 'paid' : waiting.has(id) ? 'waiting' : 'topay';
      return { id, name: s.employeeName, code: s.employeeCode, branch: d.matchBranch(s.branch, branches)?.name || s.branch || '', designation: s.designation || s.role, gross: num(s.gross), deductions: num(s.totalDeductions), net: num(s.net), state, stateLabel: { paid: 'Paid', waiting: 'Waiting for approval', topay: 'To pay' }[state], paidOn: s.paidOn || '', ref: s.paymentRef || '' };
    }).filter((r) => branch === null || r.branch === branch).sort((a, b) => a.branch.localeCompare(b.branch) || a.name.localeCompare(b.name));
    const of = (s) => rows.filter((r) => r.state === s);
    return { month, rows, notReady, totals: Object.fromEntries(['topay', 'waiting', 'paid'].map((s) => [s, { n: of(s).length, amount: sum(of(s), 'net') }])) };
  }

  // ==== reading ============================================================================
  router.get('/accounts/options', wrap(async (req, res) => {
    res.json({ branches: await branchNames(), headOffice: HEAD_OFFICE, categories: EXPENSE_CATEGORIES, modes: PAY_MODES, petty: PETTY, canApprove: mayApproveAccounts(req.user), today: today() });
  }));
  router.get('/accounts/summary', wrap(async (req, res) => { res.json(await page(() => summary(req.query))); }));
  router.get('/accounts/waiting', wrap(async (_req, res) => { res.json({ waiting: await AccountEntry.countDocuments({ status: 'pending' }) }); }));
  for (const kind of ['fees', 'receipts', 'entries']) router.get(`/accounts/${kind}`, wrap(async (req, res) => {
    const limit = Math.min(LIMIT, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const at = Math.max(1, parseInt(req.query.page, 10) || 1);
    res.json(await page(async () => { const out = await list(kind, req.query, (at - 1) * limit, limit); return { ...out, page: at, pages: Math.max(1, Math.ceil(out.total / limit)) }; }));
  }));
  router.get('/accounts/payroll', wrap(async (req, res) => { res.json(await payroll(req.query)); }));
  router.get('/accounts/payroll/:id', wrap(async (req, res) => {
    const s = mongoose.isValidObjectId(req.params.id) ? await Payslip.findOne({ _id: req.params.id, status: { $in: ['approved', 'paid'] } }).lean() : null;
    if (!s) throw bad('Payslip not found', 404);
    res.json({ id: String(s._id), month: s.month, name: s.employeeName, code: s.employeeCode, branch: s.branch, designation: s.designation || s.role, earnings: s.earnings, deductions: s.deductions, lop: s.lopAmount, gross: s.gross, totalDeductions: s.totalDeductions, net: s.net, status: s.status, paidOn: s.paidOn, ref: s.paymentRef });
  }));
  const findStudent = async (sid) => { const st = await d.findStudentByAnyId(String(sid)); if (!st) throw bad('Student not found', 404); return st; };
  router.get('/accounts/students/:sid', wrap(async (req, res) => {
    const st = await findStudent(req.params.sid);
    const row = await show(st);
    res.json({ ...row, refunds: (await AccountEntry.find({ kind: 'refund', status: 'pending', studentId: row.sid }).lean()).map(entryView) });
  }));

  router.get('/accounts/export', wrap(async (req, res) => {
    const q = req.query;
    const pdf = q.format === 'pdf';
    const max = pdf ? 3000 : 20000;
    let out;
    if (q.list) out = await ready(() => list(String(q.list), q, 0, max));
    else {
      const body = await ready(() => summary(q));
      const r = body.reports.find((x) => x.key === q.report);
      if (!r) throw bad('Unknown report', 404);
      out = { ...r, range: r.key === 'petty' ? dayText(today()) : r.key === 'months' ? 'April to March' : body.period, total: r.rows.length, rows: r.total ? [...r.rows, r.total] : r.rows };
    }
    const lines = [
      `${out.range ? `Period: ${out.range}   |   ` : ''}${q.branch ? `Branch: ${text(q.branch, 60)}` : 'All branches'}`,
      ...(out.note ? [out.note] : []), ...(out.totals ? [Object.entries(out.totals).map(([k, v]) => `Total ${out.columns.find((c) => c.k === k)?.label.toLowerCase() || k}: ${rupees(v)}`).join('   |   ')] : []),
      `Made on ${dayText(today())} by ${who(req)}${out.total > max ? `   |   First ${max.toLocaleString('en-IN')} of ${out.total.toLocaleString('en-IN')} rows` : ''}`
    ];
    const rows = out.rows.map((r) => Object.fromEntries(out.columns.map((c) => [c.k, c.f === 'day' ? dayText(r[c.k]) : r[c.k]])));
    res.setHeader('Content-Type', pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Accounts.${pdf ? 'pdf' : 'xlsx'}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send((pdf ? toPdf : toXlsx)({ title: out.title, lines, columns: out.columns, rows, brand: 'ThoughtFlows Accounts' }));
  }));

  // ==== fees: allowed without approval ========================================================
  const needDay = (v, label = 'date') => { const s = text(v, 10) || today(); if (!isDay(s)) throw bad(`Enter a valid ${label}.`); if (s > today()) throw bad(`The ${label} can't be in the future.`); return s; };
  const needRef = (mode, ref) => { if (!/cash/i.test(mode) && !ref) throw bad(`Enter the transaction ID for ${mode}.`); };

  router.post('/accounts/students/:sid/payments', wrap(async (req, res) => {
    const b = req.body || {};
    if (!PAY_MODES.includes(b.mode)) throw bad('Choose how it was paid.');
    const st = await findStudent(req.params.sid);
    await d.recordStudentPayment(st, { ...b, date: needDay(b.date), reference: text(b.reference, 80) }, who(req));
    audit(req, 'Fee payment added', `${st.name} (${st.studentId}) ${rupees(Number(b.amount))} by ${b.mode}`);
    res.status(201).json(await show(st));
  }));

  // One payment receipt of a student. The page sends the receipt number it saw, so a list that
  // changed meanwhile can never point at a different receipt.
  const findReceipt = async (req) => {
    const st = await findStudent(req.params.sid);
    const i = Number(req.params.i);
    const r = Number.isInteger(i) ? (st.receipts || [])[i] : null;
    if (!r || text(r.receiptNo, 60) !== text(req.body?.no, 60)) throw bad('This receipt has changed. Refresh and try again.', 409);
    if (typeOf(r) !== 'payment') throw bad('Only a payment receipt can be changed.');
    if (r.cancelledBy) throw bad('This receipt is already cancelled.', 409);
    return { st, i, r };
  };
  const needWhy = (v) => { const s = text(v); if (s.length < 3) throw bad('Enter the reason.'); return s; };
  const saveReceipts = async (st, receipts) => { st.receipts = receipts; st.markModified('receipts'); await st.save(); return show(st); };
  // What a receipt is worth now: its amount with its own corrections
  const worth = (st, r) => num(r.amount) + sum((st.receipts || []).filter((x) => x.reverses && x.reverses === r.receiptNo), (x) => num(x.amount));
  const extraLine = (st, n, line) => { const no = `RC-${st.studentId}-${String(n + 1).padStart(2, '0')}`; return { id: no, receiptNo: no, date: today(), at: new Date(), ...line }; };
  const movePaid = (st, diff) => {
    const paid = (Number(st.paidAmount) || 0) + diff; const fee = Number(st.courseFee) || 0;
    if (paid < 0) throw bad("The student's paid amount would become less than zero. Check the student's fee record first.");
    if (diff > 0 && fee > 0 && paid > fee) throw bad(`The total paid would be more than the course fee (${rupees(fee)}).`);
    st.paidAmount = paid; d.applyFeeTotals(st);
  };

  router.post('/accounts/receipts/:sid/:i/check', wrap(async (req, res) => {
    const { st, i } = await findReceipt(req);
    const on = req.body?.checked !== false;
    res.json(await saveReceipts(st, st.receipts.map((r, n) => (n === i ? { ...r, checkedBy: on ? who(req) : '', checkedAt: on ? new Date() : null } : r))));
  }));

  router.patch('/accounts/receipts/:sid/:i', wrap(async (req, res) => {
    const { st, i, r } = await findReceipt(req);
    const b = req.body || {};
    const reason = needWhy(b.reason);
    const mode = text(b.mode, 40); const reference = text(b.reference, 80);
    if (!PAY_MODES.includes(mode) && mode !== text(r.mode, 40)) throw bad('Choose how it was paid.');
    if (mode) needRef(mode, reference);
    const date = needDay(b.date);
    const amount = Math.round(Number(b.amount));
    if (!(amount > 0)) throw bad('Enter an amount greater than 0. To remove a receipt, cancel it.');
    if (reference && st.receipts.some((x, n) => n !== i && !x.cancelledBy && !x.correction && refKey(x.reference) === refKey(reference))) throw bad('This transaction ID is already on another receipt of this student.', 409);
    if (!text(r.receiptNo) && amount !== num(r.amount)) throw bad('This old receipt has no number, so its amount can only be corrected by cancelling it and adding the payment again.');
    const was = worth(st, r); const diff = amount - was;
    const before = d.feeSnapshot(st);
    if (diff) movePaid(st, diff);
    const list = st.receipts.map((x, n) => (n === i ? { ...x, mode, reference, date, checkedBy: '', checkedAt: null, edits: [...(x.edits || []), { by: who(req), at: new Date(), reason, mode: x.mode || '', reference: x.reference || '', date: x.date || '' }].slice(-20) } : x));
    if (diff) list.push(extraLine(st, list.length, { label: `Correction of ${r.receiptNo} (${rupees(was)} to ${rupees(amount)}): ${reason}`.slice(0, 200), amount: diff, mode: 'Correction', reference: '', correction: true, reverses: r.receiptNo, recordedBy: who(req) }));
    const row = await saveReceipts(st, list);
    if (diff) d.notifyPackagesOpened(before, st);
    audit(req, 'Receipt corrected', `${r.receiptNo} of ${st.name}: ${rupees(was)} ${r.mode || ''} ${r.reference || ''} to ${rupees(amount)} ${mode} ${reference}. ${reason}`);
    res.json(row);
  }));

  router.post('/accounts/receipts/:sid/:i/cancel', wrap(async (req, res) => {
    const { st, i, r } = await findReceipt(req);
    const reason = needWhy(req.body?.reason);
    const value = worth(st, r);
    movePaid(st, -value);
    const list = st.receipts.map((x, n) => (n === i ? { ...x, cancelledBy: who(req), cancelledAt: new Date(), cancelReason: reason } : x));
    if (value) list.push(extraLine(st, list.length, { label: `Cancelled ${r.receiptNo || 'receipt'}: ${reason}`.slice(0, 200), amount: -value, mode: 'Correction', reference: '', correction: true, reverses: r.receiptNo || '', recordedBy: who(req) }));
    const row = await saveReceipts(st, list);
    audit(req, 'Receipt cancelled', `${r.receiptNo} of ${st.name} (${rupees(value)}). ${reason}`);
    res.json(row);
  }));

  // ==== money going out: needs approval ========================================================
  const pettyCheck = async (branch, amount, except) => {
    const x = (await pettyBalances(except)).find((b) => b.branch === branch);
    const left = x ? x.balance - x.waiting : 0;
    if (amount > left) throw bad(`Petty cash at ${branch || HEAD_OFFICE} has only ${rupees(Math.max(0, left))} left.`);
  };
  const pendingRefunds = async (sid, except) => sum(await AccountEntry.find({ kind: 'refund', status: 'pending', studentId: sid, ...(except ? { _id: { $ne: except } } : {}) }).select('amount').lean(), 'amount');

  async function readEntry(b) {
    const kind = b.kind;
    const day = needDay(b.day);
    const note = text(b.note, 300); const reference = text(b.reference, 80);
    if (kind === 'salary') {
      const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))].filter((id) => mongoose.isValidObjectId(id)).slice(0, 1000);
      const slips = ids.length ? await Payslip.find({ _id: { $in: ids }, status: 'approved' }).select('employeeName branch net month').lean() : [];
      if (!slips.length || slips.length !== ids.length) throw bad(ids.length ? 'Some of these payslips are not approved any more. Refresh and choose again.' : 'Choose the employees first.', ids.length ? 409 : 400);
      if (new Set(slips.map((s) => s.month)).size > 1) throw bad('Choose payslips of one month.');
      if (await AccountEntry.exists({ kind: 'salary', status: 'pending', 'slips.id': { $in: ids } })) throw bad('Some of these are already waiting for approval. Refresh and choose again.', 409);
      if (!reference) throw bad('Enter the bank reference of the salary transfer.');
      const amount = sum(slips, (s) => num(s.net));
      if (!(amount > 0)) throw bad('The net pay of these payslips is zero.');
      return { kind, day, note, reference, mode: 'Bank transfer', month: slips[0].month, category: 'Salary', paidTo: `${slips.length} ${slips.length === 1 ? 'employee' : 'employees'}, ${monthText(slips[0].month)}`, amount, slips: slips.map((s) => ({ id: String(s._id), name: s.employeeName, branch: s.branch, net: num(s.net) })) };
    }
    const amount = Math.round(Number(b.amount));
    if (!(amount > 0) || amount > 1e9) throw bad('Enter an amount greater than 0.');
    const mode = text(b.mode, 40);
    if (!PAY_MODES.includes(mode) && !(kind === 'expense' && mode === PETTY)) throw bad('Choose how it was paid.');
    needRef(mode, reference);
    if (kind === 'refund') {
      const st = await findStudent(b.studentId);
      if (!note) throw bad('Enter the reason for the refund.');
      const left = (Number(st.paidAmount) || 0) - await pendingRefunds(st.studentId);
      if (amount > left) throw bad(`${st.name} has paid ${rupees(Number(st.paidAmount) || 0)}, so at most ${rupees(Math.max(0, left))} can be refunded.`);
      return { kind, day, note, reference, mode, amount, category: 'Refund', studentId: st.studentId, studentName: text(st.name), branch: d.matchBranch(d.studentBranchText(st), await d.branchList())?.name || '' };
    }
    if (kind === 'petty') return { kind, day, note, reference, mode, amount, category: 'Petty cash', branch: await branchName(b.branch), paidTo: text(b.paidTo, 120) };
    if (kind !== 'expense') throw bad('Unknown entry.');
    if (!EXPENSE_CATEGORIES.includes(b.category)) throw bad('Choose the type of expense.');
    const branch = await branchName(b.branch);
    const paidTo = text(b.paidTo, 120);
    if (!paidTo) throw bad('Enter who was paid.');
    if (mode === PETTY) await pettyCheck(branch, amount);
    return { kind, day, note, reference, mode, amount, category: b.category, branch, paidTo };
  }

  // What an approval does in the rest of the portal
  async function apply(e, by) {
    if (e.kind === 'expense' && e.mode === PETTY) {
      const x = (await pettyBalances(e._id)).find((b) => b.branch === e.branch);
      if (e.amount > (x?.balance || 0)) throw bad(`Petty cash at ${e.branch || HEAD_OFFICE} has only ${rupees(x?.balance || 0)} left.`);
    }
    if (e.kind === 'refund') {
      const st = await findStudent(e.studentId);
      if (e.amount > (Number(st.paidAmount) || 0)) throw bad(`${st.name} has now paid only ${rupees(Number(st.paidAmount) || 0)}, so this refund is too much.`);
      const list = [...(st.receipts || [])];
      list.push(extraLine(st, list.length, { date: e.day, label: `Refund: ${e.note}`.slice(0, 200), amount: -e.amount, mode: e.mode, reference: e.reference, refund: true, entryId: String(e._id), recordedBy: e.requestedBy }));
      // The course fee comes down with it, so the student is not asked to pay the refund again
      st.paidAmount = (Number(st.paidAmount) || 0) - e.amount;
      if (Number(st.courseFee) > 0) st.courseFee = Math.max(0, Number(st.courseFee) - e.amount);
      d.applyFeeTotals(st);
      await saveReceipts(st, list);
      d.notifyStudent(st.studentId, { type: 'payment', title: `Refund of ${rupees(e.amount)}`, message: `Paid by ${e.mode} on ${dayText(e.day)}.`, createdBy: by });
    }
    if (e.kind === 'salary') {
      const ids = e.slips.map((s) => s.id);
      const slips = await Payslip.find({ _id: { $in: ids }, status: 'approved' }).select('employeeName department net month').lean();
      const same = slips.length === ids.length && slips.every((s) => num(s.net) === e.slips.find((x) => x.id === String(s._id)).net);
      if (!same) throw bad('Some of these payslips were changed after this was sent. Reject it, so Accounts can send it again.', 409);
      await Payslip.updateMany({ _id: { $in: ids }, status: 'approved' }, { $set: { status: 'paid', paidOn: e.day, paymentRef: e.reference }, $push: { history: { by, at: new Date(), action: 'paid', note: `Accounts: ${e.requestedBy}` } } });
      for (const s of slips) if (['hr', 'cccp', 'marketing'].includes(s.department)) d.pushNotification({ audience: s.department, recipientName: s.employeeName, type: 'payroll', title: `Salary paid for ${s.month}`, message: `Net ${rupees(num(s.net))} paid on ${dayText(e.day)}.`, createdBy: by });
    }
  }
  async function decide(req, id, approve, note = '') {
    const by = who(req);
    const action = approve ? 'approved' : 'rejected';
    // Taken first, so two people pressing Approve can never do it twice
    const e = await AccountEntry.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { status: action, decidedBy: by, decidedAt: new Date(), decisionNote: note }, $push: { history: { by, at: new Date(), action, note } } }, { new: true });
    if (!e) throw bad('This is not waiting for approval any more. Refresh the page.', 409);
    if (approve) {
      try { await apply(e, by); } catch (err) {
        await AccountEntry.updateOne({ _id: e._id }, { $set: { status: 'pending', decidedBy: '', decidedAt: null, decisionNote: '' }, $pop: { history: 1 } });
        throw err;
      }
    }
    audit(req, `${KIND_LABEL[e.kind]} ${action}`, `${rupees(e.amount)} ${e.category} ${e.paidTo || e.studentName} ${e.branch}. ${note}`);
    return e;
  }

  router.post('/accounts/entries', wrap(async (req, res) => {
    const data = await readEntry(req.body || {});
    const by = who(req);
    let e = await AccountEntry.create({ ...data, requestedBy: by, history: [{ by, at: new Date(), action: 'entered' }] });
    // Admin's own entry needs nobody else
    if (mayApproveAccounts(req.user)) {
      try { e = await decide(req, e._id, true); } catch (err) { await AccountEntry.deleteOne({ _id: e._id }); throw err; }
    }
    res.status(201).json(entryView(e));
  }));
  const needId = (req) => { if (!mongoose.isValidObjectId(req.params.id)) throw bad('Entry not found', 404); return req.params.id; };
  router.post('/accounts/entries/:id/withdraw', wrap(async (req, res) => {
    const e = await AccountEntry.findOneAndUpdate({ _id: needId(req), status: 'pending' }, { $set: { status: 'withdrawn' }, $push: { history: { by: who(req), at: new Date(), action: 'withdrawn' } } }, { new: true });
    if (!e) throw bad('This is not waiting for approval any more. Refresh the page.', 409);
    res.json(entryView(e));
  }));
  router.post('/accounts/entries/:id/decision', wrap(async (req, res) => {
    if (!mayApproveAccounts(req.user)) throw bad('Only Admin or a Founder can approve this.', 403);
    const approve = req.body?.approve === true;
    const note = text(req.body?.note, 300);
    if (!approve && note.length < 3) throw bad('Enter the reason for rejecting it.');
    res.json(entryView(await decide(req, needId(req), approve, note)));
  }));

  // Count once after the server starts, so the first person to open it does not wait
  async function warmUp(tries = 0) {
    if (mongoose.connection.readyState !== 1) { if (tries < 60) setTimeout(() => warmUp(tries + 1), 2000).unref(); return; }
    try { await reading(students, { wait: true }); } catch (e) { if (tries < 5) setTimeout(() => warmUp(tries + 1), 30000).unref(); }
  }
  setTimeout(warmUp, 12000).unref();
}
