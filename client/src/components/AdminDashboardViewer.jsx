import React, { useEffect, useMemo, useState } from 'react';
import {
  Eye, Store, Crown, Users, GraduationCap, BookOpen, Search, ArrowRight, ShieldCheck
} from 'lucide-react';
import { getAccounts, getStudents, getHrMyTeam } from '../services/api';

// ---------------------------------------------------------------------------
// Admin & Management → "View Dashboards"
// Lets Admin open (view & check) every dashboard and every role desk in the
// app without signing out of Admin. The chosen view is handed to App via
// onOpenView(view); App shows a "Back to Admin" bar while it is open.
//
// view = { dept, desk?, label, as?, viewScope?, leaderId? }
// ---------------------------------------------------------------------------

const isActive = (u) => !/inactive|disabled|suspended|relieved/i.test(String(u?.status || ''));
const roleOf = (u) => String(u?.role || '');
const deptOf = (u) => String(u?.department || '').toLowerCase();
const branchShort = (b) => String(b || '').replace(/\s*branch\b.*$/i, '').trim();

const isTrainingUser = (u) => /trainer|faculty/i.test(roleOf(u)) || /faculty|training/.test(deptOf(u));
const isHrStaff = (u) => !isTrainingUser(u) && (deptOf(u) === 'hr' || /counsel|admission/.test(deptOf(u)) || /\bhr\b|counsel|advisor/i.test(roleOf(u)));
const isBranchLead = (u) => /branch\s*(head|manager)|business\s*(lead|head)|\bbm\b/i.test(roleOf(u));
const isFranchise = (u) => /franchise/i.test(roleOf(u));
const isHrTl = (u) => isHrStaff(u) && /\btl\b|team\s*lead/i.test(roleOf(u)) && !/\bhead\b|\bhod\b/i.test(roleOf(u));
const isHrPlain = (u) => isHrStaff(u) && !isBranchLead(u) && !/\btl\b|team\s*lead|\bhead\b|\bhod\b|manager/i.test(roleOf(u));
const isTrainerManager = (u) => isTrainingUser(u) && /trainer manager|training (team )?manager|\bmanager\b/i.test(roleOf(u));
const isTrainingTl = (u) => isTrainingUser(u) && /team lead|\btl\b/i.test(roleOf(u)) && !isTrainerManager(u);
const isPlainTrainer = (u) => isTrainingUser(u) && !/head|manager|team lead|\btl\b|chief/i.test(roleOf(u));

const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
const idOf = (u) => String(u?._id || u?.id || '');

function Picker({ value, onChange, options, placeholder }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500 focus:bg-white"
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

function OpenButton({ disabled, onClick, children = 'View Dashboard' }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-extrabold text-white transition-all hover:bg-indigo-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
    >
      <Eye className="h-3.5 w-3.5" /> {children} <ArrowRight className="h-3.5 w-3.5" />
    </button>
  );
}

function Section({ icon: Icon, accent, title, subtitle, children }) {
  return (
    <div className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6">
      <div className="mb-4 flex items-center gap-3">
        <span className={`grid h-10 w-10 place-items-center rounded-xl text-white ${accent}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <h3 className="text-base font-black tracking-tight text-slate-900">{title}</h3>
          <p className="text-[11.5px] font-medium text-slate-500">{subtitle}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">{children}</div>
    </div>
  );
}

function Desk({ title, hint, children }) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
      <div>
        <div className="text-sm font-extrabold text-slate-900">{title}</div>
        <p className="mt-0.5 text-[11px] font-medium leading-relaxed text-slate-500">{hint}</p>
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

export default function AdminDashboardViewer({ users = [], branches = [], onOpenView }) {
  const staff = useMemo(() => users.filter(isActive), [users]);
  const [waiting, setWaiting] = useState(0); // accounts entries to approve
  useEffect(() => { getAccounts('waiting').then((d) => setWaiting(d.waiting || 0)).catch(() => {}); }, []);

  const hrPeople = useMemo(() => staff.filter(isHrPlain).sort(byName), [staff]);
  const hrTls = useMemo(() => staff.filter(isHrTl).sort(byName), [staff]);
  const branchLeads = useMemo(() => staff.filter(isBranchLead).sort(byName), [staff]);
  const partners = useMemo(() => staff.filter(isFranchise).sort(byName), [staff]);
  const trainerManagers = useMemo(() => staff.filter(isTrainerManager).sort(byName), [staff]);
  const trainingTls = useMemo(() => staff.filter(isTrainingTl).sort(byName), [staff]);
  const trainers = useMemo(() => staff.filter(isPlainTrainer).sort(byName), [staff]);

  const branchNames = useMemo(() => {
    const set = new Set();
    branches.forEach((b) => { const n = b?.name || b?.branchName || b; if (n && typeof n === 'string') set.add(n); });
    branchLeads.forEach((u) => { if (u.branch) set.add(u.branch); });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [branches, branchLeads]);

  const [hrPick, setHrPick] = useState('');
  const [tlPick, setTlPick] = useState('');
  const [branchPick, setBranchPick] = useState('');
  const [partnerPick, setPartnerPick] = useState('');
  const [mgrPick, setMgrPick] = useState('');
  const [ttlPick, setTtlPick] = useState('');
  const [trainerPick, setTrainerPick] = useState('');

  // Student picker — searched on the server (hundreds of students)
  const [studentQuery, setStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState([]);
  const [studentPick, setStudentPick] = useState('');
  const [studentLoading, setStudentLoading] = useState(false);
  useEffect(() => {
    const q = studentQuery.trim();
    if (q.length < 2) { setStudentResults([]); return undefined; }
    let alive = true;
    setStudentLoading(true);
    const t = setTimeout(() => {
      getStudents({ search: q, page: 1, limit: 15 })
        .then((res) => {
          if (!alive) return;
          const rows = Array.isArray(res) ? res : (Array.isArray(res?.students) ? res.students : []);
          setStudentResults(rows.filter((s) => s.studentId || s.email));
        })
        .catch(() => { if (alive) setStudentResults([]); })
        .finally(() => { if (alive) setStudentLoading(false); });
    }, 350);
    return () => { alive = false; clearTimeout(t); };
  }, [studentQuery]);

  const find = (list, id) => list.find((u) => idOf(u) === id);
  const opt = (list) => list.map((u) => ({ value: idOf(u), label: `${u.name}${u.branch ? ` · ${branchShort(u.branch)}` : ''}` }));
  const open = (view) => onOpenView && onOpenView(view);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 p-6 sm:flex-row sm:items-center">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-black tracking-tight text-slate-900">
            <Eye className="h-5 w-5 text-indigo-600" /> View All Dashboards
          </h2>
          <p className="mt-1 max-w-3xl text-xs font-medium text-slate-600">
            Open any department dashboard or any person's desk to view and check it. You stay signed in as Admin —
            use the <b>Back to Admin</b> bar at the top to return here.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-white px-3 py-1.5 text-[11px] font-extrabold text-indigo-700 shadow-2xs sm:self-auto">
          <ShieldCheck className="h-3.5 w-3.5" /> Admin access
        </span>
      </div>

      <Section icon={Crown} accent="bg-indigo-600" title="Department Dashboards" subtitle="Open the whole department dashboard">
        <Desk title="Leadership Hub" hint="The founders' view of the whole business">
          <OpenButton onClick={() => open({ dept: 'leadership', label: 'Leadership Hub' })} />
        </Desk>
        <Desk title="Operational Head" hint="Branches, departments & approvals">
          <OpenButton onClick={() => open({ dept: 'operations', label: 'Operational Head' })} />
        </Desk>
        <Desk title="Accounts" hint={waiting ? `${waiting} waiting for your approval` : 'Fees, expenses, salaries & profit'}>
          <OpenButton onClick={() => open({ dept: 'accounts', label: 'Accounts' })} />
        </Desk>
        <Desk title="CCCP & Placement" hint="Colleges, companies & hiring">
          <OpenButton onClick={() => open({ dept: 'cccp', label: 'CCCP & Placement' })} />
        </Desk>
        <Desk title="Marketing & Growth" hint="Campaigns, ads, creatives & CPL ROI">
          <OpenButton onClick={() => open({ dept: 'marketing', label: 'Marketing & Growth' })} />
        </Desk>
      </Section>

      <Section icon={Users} accent="bg-rose-600" title="HR & Admissions" subtitle="Every HR role desk — all branches, one branch, a team or one HR">
        <Desk title="HR Department Head" hint="All branches · all HRs">
          <OpenButton
            onClick={() => open({
              dept: 'hr', desk: 'head', label: 'HR Department Head · All Branches',
              as: { name: 'Admin (viewing)', role: 'HR Department Head', department: 'hr' },
              viewScope: { mode: 'all', label: 'All Branches · All HRs' }
            })}
          />
        </Desk>
        <Desk title="Branch Head / Business Lead" hint="Pick a branch to see that branch's desk">
          <Picker value={branchPick} onChange={setBranchPick} placeholder="Select branch…" options={branchNames.map((b) => ({ value: b, label: b }))} />
          <OpenButton
            disabled={!branchPick}
            onClick={() => {
              const lead = branchLeads.find((u) => branchShort(u.branch).toLowerCase() === branchShort(branchPick).toLowerCase());
              open({
                dept: 'hr', desk: 'branch', label: `Branch Desk · ${branchShort(branchPick)}${lead ? ` (${lead.name})` : ''}`,
                as: { ...(lead || { name: 'Admin (viewing)', role: 'Branch Head' }), branch: branchPick, isBranchManager: true },
                viewScope: { mode: 'branch', branch: branchPick, label: `${branchShort(branchPick)} Branch · All HRs` }
              });
            }}
          />
        </Desk>
        <Desk title="HR Team Lead" hint="Pick a Team Lead to see their team's desk">
          <Picker value={tlPick} onChange={setTlPick} placeholder={hrTls.length ? 'Select Team Lead…' : 'No HR Team Leads found'} options={opt(hrTls)} />
          <OpenButton
            disabled={!find(hrTls, tlPick)}
            onClick={() => {
              const u = find(hrTls, tlPick);
              // The Team Lead's HRs (same rule as their own login: "Reports to", else their branch)
              getHrMyTeam({ name: u.name, branch: u.branch || '', id: idOf(u) })
                .catch(() => ({ members: [] }))
                .then((d) => {
                  const names = (d?.members || []).map((m) => m.name).filter(Boolean);
                  open({
                    dept: 'hr', desk: 'tl', label: `HR Team Lead · ${u.name}`, as: u,
                    teamNames: names,
                    teamLabel: names.length ? `${u.name}'s Team (${names.length} HR${names.length === 1 ? '' : 's'})` : `${u.name}'s Team · no HRs report to them yet`
                  });
                });
            }}
          />
        </Desk>
        <Desk title="HR Counsellor" hint="Pick an HR to see exactly their desk">
          <Picker value={hrPick} onChange={setHrPick} placeholder={hrPeople.length ? 'Select HR…' : 'No HR accounts found'} options={opt(hrPeople)} />
          <OpenButton
            disabled={!find(hrPeople, hrPick)}
            onClick={() => {
              const u = find(hrPeople, hrPick);
              open({ dept: 'hr', desk: 'hr', label: `HR Desk · ${u.name}`, as: u, viewScope: {} });
            }}
          />
        </Desk>
      </Section>

      <Section icon={GraduationCap} accent="bg-sky-600" title="Training & Faculty" subtitle="Head of Training, Managers, Team Leads and each trainer's desk">
        <Desk title="Department Head of Training" hint="All regions · all trainers & batches">
          <OpenButton
            onClick={() => open({
              dept: 'training', desk: 'head', label: 'Department Head of Training',
              as: { name: 'Admin (viewing)', role: 'Department Head of Training', department: 'training', trainerRole: 'head' }
            })}
          />
        </Desk>
        <Desk title="Trainer Manager" hint="Pick a manager to see their trainers">
          <Picker value={mgrPick} onChange={setMgrPick} placeholder={trainerManagers.length ? 'Select manager…' : 'No Trainer Managers found'} options={opt(trainerManagers)} />
          <OpenButton
            disabled={!find(trainerManagers, mgrPick)}
            onClick={() => {
              const u = find(trainerManagers, mgrPick);
              open({ dept: 'training', desk: 'manager', label: `Trainer Manager · ${u.name}`, as: { ...u, trainerRole: 'manager', leaderId: idOf(u) }, leaderId: idOf(u) });
            }}
          />
        </Desk>
        <Desk title="Training Team Lead" hint="Pick a Team Lead to see their squad">
          <Picker value={ttlPick} onChange={setTtlPick} placeholder={trainingTls.length ? 'Select Team Lead…' : 'No Training Team Leads found'} options={opt(trainingTls)} />
          <OpenButton
            disabled={!find(trainingTls, ttlPick)}
            onClick={() => {
              const u = find(trainingTls, ttlPick);
              open({ dept: 'training', desk: 'tl', label: `Training Team Lead · ${u.name}`, as: { ...u, trainerRole: 'tl', leaderId: idOf(u) }, leaderId: idOf(u) });
            }}
          />
        </Desk>
        <Desk title="Trainer / Part Time Trainer" hint="Pick a trainer to see their own desk">
          <Picker value={trainerPick} onChange={setTrainerPick} placeholder={trainers.length ? 'Select trainer…' : 'No trainer accounts found'} options={opt(trainers)} />
          <OpenButton
            disabled={!find(trainers, trainerPick)}
            onClick={() => {
              const u = find(trainers, trainerPick);
              open({ dept: 'training', desk: 'trainer', label: `Trainer Desk · ${u.name}`, as: { ...u, trainerRole: /part.?time/i.test(roleOf(u)) ? 'part_time' : 'trainer' } });
            }}
          />
        </Desk>
      </Section>

      <Section icon={Store} accent="bg-amber-700" title="Franchise" subtitle="See the dashboard exactly as one franchise partner sees it">
        <Desk title="Franchise Partner" hint="Pick a partner to see their branch counts and dashboards">
          <Picker value={partnerPick} onChange={setPartnerPick} placeholder={partners.length ? 'Select partner…' : 'No franchise partners found'} options={opt(partners)} />
          <OpenButton
            disabled={!find(partners, partnerPick)}
            onClick={() => {
              const u = find(partners, partnerPick);
              open({ dept: 'franchise', label: `Franchise Partner · ${u.name}`, as: { ...u, department: 'franchise' } });
            }}
          />
        </Desk>
      </Section>

      <Section icon={BookOpen} accent="bg-teal-600" title="Student Portal" subtitle="See the portal exactly as one student sees it">
        <Desk title="Student Portal" hint="Search by name, student ID, mobile or email">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={studentQuery}
              onChange={(e) => { setStudentQuery(e.target.value); setStudentPick(''); }}
              placeholder="Type at least 2 letters…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500 focus:bg-white"
            />
          </div>
          <Picker
            value={studentPick}
            onChange={setStudentPick}
            placeholder={studentLoading ? 'Searching…' : studentResults.length ? 'Select student…' : 'No students yet — search above'}
            options={studentResults.map((s) => ({ value: String(s._id || s.studentId), label: `${s.name || 'Student'}${s.studentId ? ` · ${s.studentId}` : ''}${s.course ? ` · ${s.course}` : ''}` }))}
          />
          <OpenButton
            disabled={!studentPick}
            onClick={() => {
              const s = studentResults.find((x) => String(x._id || x.studentId) === studentPick);
              if (!s) return;
              open({ dept: 'student', label: `Student Portal · ${s.name || s.studentId}`, as: { name: s.name, studentId: s.studentId || '', email: s.email || '', department: 'student', role: 'Student' } });
            }}
          />
        </Desk>
      </Section>
    </div>
  );
}

