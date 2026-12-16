import React, { useEffect, useRef, useState } from 'react';
import { X, ShoppingCart, Trophy, Users, GraduationCap, Sprout, Search, ChevronRight, ExternalLink } from 'lucide-react';
import { toggleCommunityRsvp, updateStudentPortalPrefs } from '../services/api';
import { UpcomingEventsCard } from './events/EventsWidgets';

// ============================================================================
// Student Portal — Explore sections and the extras that sit inside existing
// pages. Everything a person must act on is a StudentRequest on the student's
// HR desk (course_enrollment, redeem_reward, convocation_registration,
// employment_verification, success_story, alumni_connect, expert_application,
// franchise_application). Read-only data comes from GET /student-portal/explore.
// ============================================================================

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const fmtDate = (d) => {
  if (!d) return '';
  const dt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? `${d}T00:00:00` : d);
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
const errMsg = (e, f) => e?.response?.data?.error || e?.message || f;
const initials = (n = '') => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'S';
const OPEN = ['Open', 'Scheduled'];

// ---- UI pieces (same look as the rest of the portal) ----
const PILL = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  indigo: 'bg-indigo-50 text-[#483ec7] border-indigo-200',
  slate: 'bg-slate-50 text-slate-600 border-slate-200'
};
export const Card = ({ children, className = '' }) => (
  <div className={`st-card rounded-2xl p-5 sm:p-6 ${className}`}>{children}</div>
);
const CardTitle = ({ icon, title, right, sub }) => (
  <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 mb-4 flex-wrap">
    <div>
      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">{icon && <span className="text-lg">{icon}</span>}{title}</h3>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
    </div>
    {right}
  </div>
);
const Pill = ({ tone = 'slate', children }) => (
  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${PILL[tone]}`}>{children}</span>
);
const Empty = ({ icon = '📭', title, text }) => (
  <div className="text-center py-8 px-4">
    <div className="text-2xl mb-2">{icon}</div>
    <div className="text-sm font-semibold text-slate-600">{title}</div>
    {text && <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">{text}</p>}
  </div>
);
const PageHeader = ({ title, sub, right }) => (
  <div className="st-card rounded-2xl p-5 sm:p-6 text-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">{title}</h2>
      {sub && <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl">{sub}</p>}
    </div>
    {right}
  </div>
);
const HeaderStat = ({ label, value }) => (
  <div className="bg-white border border-slate-200 rounded-2xl px-4 py-2.5 text-right shadow-2xs">
    <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">{label}</div>
    <div className="text-lg font-black text-[#0d9488]">{value}</div>
  </div>
);
const Btn = ({ children, onClick, tone = 'dark', type = 'button', disabled, className = '' }) => {
  const tones = {
    dark: 'bg-slate-900 hover:bg-slate-800 text-white shadow-xs',
    teal: 'bg-[#0d9488] hover:bg-[#0f766e] text-white shadow-xs',
    light: 'bg-white hover:bg-slate-50 border border-slate-200 text-slate-700',
    indigo: 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs'
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 ${tones[tone]} ${className}`}>
      {children}
    </button>
  );
};
const Modal = ({ title, sub, onClose, children }) => (
  <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
    <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 relative" onClick={(e) => e.stopPropagation()}>
      <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
      <h3 className="text-base font-bold text-slate-900 pr-8">{title}</h3>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
      <div className="mt-5 space-y-3">{children}</div>
    </div>
  </div>
);
const Field = ({ label, children }) => (
  <label className="block text-xs">
    <span className="font-semibold text-slate-700 block mb-1">{label}</span>
    {children}
  </label>
);
const inputCls = 'w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 text-xs focus:outline-none focus:border-[#483ec7]';
const Tabs = ({ value, onChange, items }) => (
  <div className="flex flex-wrap gap-2">
    {items.map(([k, label]) => (
      <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
        className={`px-3.5 py-2 rounded-full text-xs font-bold border cursor-pointer ${value === k ? 'bg-[#221f3f] text-white border-[#221f3f]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>{label}</button>
    ))}
  </div>
);
const Check = ({ ok, label, detail }) => (
  <div className="flex items-start gap-3 py-2.5 border-b border-slate-100 last:border-0">
    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black flex-shrink-0 mt-0.5 ${ok ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'}`}>{ok ? '✓' : ''}</span>
    <div className="flex-1 min-w-0"><div className="text-sm font-semibold text-slate-800">{label}</div>{detail && <div className="text-[11px] text-slate-500">{detail}</div>}</div>
  </div>
);
const Loading = () => <div className="text-center text-xs text-slate-500 py-16">Loading…</div>;
const reqTone = (s) => (s === 'Resolved' ? 'green' : s === 'Declined' ? 'red' : 'amber');

// ============================================================================
// Dashboard: explore cards
// ============================================================================
export function ExploreGrid({ explore, go, onBookDemo }) {
  const r = explore?.rankings;
  const cards = [
    ['store', '🛒', 'Course store', explore ? `${explore.courses.length} courses · add CPC, CCS, CPMA and more` : 'Add another certification'],
    ['rankings', '🏆', 'Rankings', r?.all?.myRank ? `You are #${r.all.myRank} of ${r.all.total} in ${r.course}` : 'Take a test to get ranked'],
    ['community', '🤝', 'TF Community', explore ? `${explore.batchmates.length} batchmates · ${explore.alumni.length} alumni` : 'Batchmates, alumni and events'],
    ['codivia', '🩺', 'Codivia', 'Live chart coding and earn while you learn'],
    ['convocation', '🎓', 'Convocation', explore?.convocation?.next ? `Next ceremony ${fmtDate(explore.convocation.next.date)}` : 'Eligibility and registration'],
    ['grow', '🌱', 'Grow with TF', explore ? `${explore.opportunities.length} open opportunities` : 'Teach, mentor or partner with us']
  ];
  return (
    <Card>
      <CardTitle icon="🧭" title="Explore your ThoughtFlows ecosystem" right={onBookDemo && <Btn tone="light" onClick={onBookDemo}>Book a course demo</Btn>} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {cards.map(([id, ic, t, s]) => (
          <button key={id} type="button" onClick={() => go(id)} className="flex items-center gap-3 text-left p-4 rounded-2xl border border-slate-200 hover:border-[#483ec7] hover:bg-indigo-50/40 transition cursor-pointer">
            <span className="text-2xl">{ic}</span>
            <span className="flex-1 min-w-0"><span className="block text-sm font-bold text-slate-900">{t}</span><span className="block text-[11px] text-slate-500 truncate">{s}</span></span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
        ))}
      </div>
    </Card>
  );
}

// ============================================================================
// COURSE STORE — cart becomes an enrolment request on the HR desk
// ============================================================================
export function CourseStore({ explore, st, requests, sendRequest, busy, onBookDemo }) {
  const cartKey = `tf-course-cart-${st.studentId}`;
  const wishKey = `tf-course-wish-${st.studentId}`;
  const [tab, setTab] = useState('all');
  const [cat, setCat] = useState('All');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState(() => { try { return JSON.parse(localStorage.getItem(cartKey) || '[]'); } catch (_) { return []; } });
  const [wish, setWish] = useState(() => { try { return JSON.parse(localStorage.getItem(wishKey) || '[]'); } catch (_) { return []; } });
  const [detailCourse, setDetailCourse] = useState(null);
  const [form, setForm] = useState({ coupon: '', useWallet: false, mode: st.mode || 'Online', timing: 'Flexible', callback: true, note: '' });
  useEffect(() => { try { localStorage.setItem(cartKey, JSON.stringify(cart)); } catch (_) {} }, [cart, cartKey]);
  useEffect(() => { try { localStorage.setItem(wishKey, JSON.stringify(wish)); } catch (_) {} }, [wish, wishKey]);
  if (!explore) return <Loading />;

  const toggleWish = (code) => setWish((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
  const pendingRedeem = requests.filter((r) => r.type === 'redeem_points' && OPEN.includes(r.status)).reduce((a, r) => a + Number(r.details?.points || 0), 0);
  const walletAmt = Math.max(0, Number(st.rewardPoints || 0) - pendingRedeem);

  const enrolReqs = requests.filter((r) => r.type === 'course_enrollment');
  const statusOf = (name) => {
    const r = enrolReqs.find((x) => (x.details?.courses || []).some((c) => String(c.name).toLowerCase() === String(name).toLowerCase()) && x.status !== 'Declined');
    return r ? r.status : null;
  };
  const courses = explore.courses;
  const cats = ['All', ...new Set(courses.map((c) => c.category))];
  const shown = courses.filter((c) => (cat === 'All' || c.category === cat) && (`${c.name} ${c.code}`.toLowerCase().includes(q.toLowerCase())));
  const inCart = courses.filter((c) => cart.includes(c.code));
  const total = inCart.reduce((a, c) => a + c.fee, 0);

  const checkout = async () => {
    const ok = await sendRequest({
      type: 'course_enrollment',
      subject: `Course application (${inCart.length}): ${inCart.map((c) => c.name).join(', ')}`,
      message: form.note,
      details: {
        courses: inCart.map((c) => ({ code: c.code, name: c.name, fee: c.fee })),
        coupon: form.coupon.trim().toUpperCase(),
        useWallet: Boolean(form.useWallet && walletAmt > 0),
        walletRequested: form.useWallet ? Math.min(walletAmt, total) : 0,
        mode: form.mode,
        timing: form.timing,
        callbackRequested: form.callback
      }
    }, `✓ Course application sent to ${st.hrName || 'your HR'} for review & discussion`);
    if (ok) {
      setCart([]);
      setForm({ coupon: '', useWallet: false, mode: st.mode || 'Online', timing: 'Flexible', callback: true, note: '' });
      setTab('mine');
    }
  };

  const applySingleCourse = (c) => {
    if (!cart.includes(c.code)) setCart([...cart, c.code]);
    setTab('cart');
  };

  const action = (c) => {
    if (c.current) return <Pill tone="green">Your course</Pill>;
    const s = statusOf(c.name);
    if (s === 'Resolved') return <Pill tone="green">Enrolled</Pill>;
    if (s) return <Pill tone="amber">{s === 'Scheduled' ? 'HR discussing / Payment' : 'Applied to HR'}</Pill>;
    if (cart.includes(c.code)) {
      return (
        <div className="flex items-center gap-2 flex-wrap">
          <Btn tone="teal" onClick={() => setTab('cart')}>Review & Apply to HR →</Btn>
          <Btn tone="light" onClick={() => setCart(cart.filter((x) => x !== c.code))}>Remove</Btn>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2 flex-wrap">
        <Btn tone="teal" onClick={() => setCart([...cart, c.code])}>Add to cart</Btn>
        <Btn tone="light" onClick={() => applySingleCourse(c)}>Apply to HR</Btn>
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-12">
      <PageHeader title="Course store" sub="Every ThoughtFlows course in one place. Add another certification to the same student ID — your HR confirms the fee and batch." right={<HeaderStat label="In cart" value={cart.length} />} />
      <Tabs value={tab} onChange={setTab} items={[['all', 'All courses'], ['wish', `Wishlist (${wish.length})`], ['cart', `Cart (${cart.length})`], ['mine', 'My courses']]} />

      {tab === 'all' && (
        <>
          {inCart.length > 0 && (
            <div className="bg-gradient-to-r from-[#0e2a30] to-[#123a40] text-white rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
              <div>
                <div className="text-sm font-extrabold">{inCart.length} course{inCart.length > 1 ? 's' : ''} in your cart · {inr(total)}</div>
                <div className="text-[11px] text-teal-100/85">Add more courses or apply to {st.hrName || 'your HR'} so they can analyse eligibility and discuss batch & fees with you.</div>
              </div>
              <Btn tone="teal" onClick={() => setTab('cart')}>Review Cart & Apply to HR ({inCart.length}) →</Btn>
            </div>
          )}
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative"><Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search courses" aria-label="Search courses" className={`${inputCls} pl-8 w-56`} /></div>
            <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category" className={`${inputCls} w-auto`}>{cats.map((c) => <option key={c}>{c}</option>)}</select>
            {onBookDemo && <Btn tone="light" onClick={onBookDemo}>Book a free demo</Btn>}
          </div>
          {shown.length === 0 ? <Card><Empty icon="📚" title="No courses match" /></Card> : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {shown.map((c) => (
                <Card key={c.code} className="!p-5 flex flex-col">
                  <div className="flex items-center justify-between gap-2"><Pill tone="indigo">{c.category}</Pill><span className="text-[11px] text-slate-500">{c.duration}</span></div>
                  <h4 className="text-sm font-bold text-slate-900 mt-3">{c.name}</h4>
                  <div className="text-[11px] font-mono text-slate-400">{c.code}</div>
                  <div className="text-xl font-black text-slate-900 mt-2">{c.fee ? inr(c.fee) : 'Ask your HR'}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5 flex-1">{c.installments || 'Instalments available'} · GST as per invoice</p>
                  <div className="mt-4 flex items-center justify-between gap-2 flex-wrap">
                    <div>{action(c)}</div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => setDetailCourse(c)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">Details</button>
                      <button type="button" onClick={() => toggleWish(c.code)} className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${wish.includes(c.code) ? 'bg-amber-50 text-amber-700 border-amber-300' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{wish.includes(c.code) ? '★ Saved' : '☆ Save'}</button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
          <p className="text-[11px] text-slate-400">Fees come from the academy's live fee master. Offers and coupons are confirmed by your HR before you pay.</p>
        </>
      )}

      {tab === 'wish' && (
        wish.length === 0 ? <Card><Empty icon="⭐" title="Your wishlist is empty" text="Save courses you want to take next." /></Card> : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {courses.filter((c) => wish.includes(c.code)).map((c) => (
              <Card key={c.code} className="!p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2"><Pill tone="indigo">{c.category}</Pill><span className="text-[11px] text-slate-500">{c.duration}</span></div>
                <h4 className="text-sm font-bold text-slate-900 mt-3">{c.name}</h4>
                <div className="text-xl font-black text-slate-900 mt-2">{c.fee ? inr(c.fee) : 'Ask your HR'}</div>
                <div className="mt-4 flex items-center justify-between gap-2 flex-wrap">
                  <div>{action(c)}</div>
                  <button type="button" onClick={() => toggleWish(c.code)} className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-700 text-[11px] font-bold cursor-pointer">Remove</button>
                </div>
              </Card>
            ))}
          </div>
        )
      )}

      {tab === 'cart' && (inCart.length === 0 ? <Card><Empty icon="🛒" title="Your cart is empty" text="Add a course from All courses." /></Card> : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7">
            <CardTitle icon="🛒" title="Your cart" />
            <div className="divide-y divide-slate-100">
              {inCart.map((c) => (
                <div key={c.code} className="py-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0"><div className="text-sm font-bold text-slate-900">{c.name}</div><div className="text-[11px] text-slate-500">{c.duration} · its own batch, validity and certificate</div></div>
                  <div className="text-sm font-bold">{c.fee > 0 ? inr(c.fee) : 'Ask your HR'}</div>
                  <button type="button" onClick={() => setCart(cart.filter((x) => x !== c.code))} className="text-xs font-bold text-rose-600 hover:underline cursor-pointer">Remove</button>
                </div>
              ))}
            </div>
          </Card>
          <div className="lg:col-span-5 bg-gradient-to-br from-[#0b3842] via-[#0e4a55] to-[#062126] rounded-3xl p-6 text-white space-y-3">
            <h3 className="font-bold">Apply to HR for review & discussion</h3>
            <div className="flex justify-between text-sm"><span className="text-teal-100/80">Listed fee</span><b>{inr(total)}</b></div>
            <label className="block text-xs"><span className="text-teal-100/80 block mb-1">Coupon code (optional)</span><input value={form.coupon} onChange={(e) => setForm({ ...form, coupon: e.target.value })} className="w-full p-2.5 rounded-xl bg-white text-slate-900 text-xs" placeholder="HR verifies the code" /></label>
            {walletAmt > 0 && (
              <label className="flex items-center gap-2 text-xs text-teal-100/90 cursor-pointer">
                <input type="checkbox" checked={form.useWallet} onChange={(e) => setForm({ ...form, useWallet: e.target.checked })} className="w-4 h-4 accent-teal-400" />
                Apply referral wallet ({inr(walletAmt)} available)
              </label>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs"><span className="text-teal-100/80 block mb-1">Preferred mode</span><select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className="w-full p-2.5 rounded-xl bg-white text-slate-900 text-xs"><option>Online</option><option>Classroom</option></select></label>
              <label className="block text-xs"><span className="text-teal-100/80 block mb-1">Preferred timing</span><select value={form.timing} onChange={(e) => setForm({ ...form, timing: e.target.value })} className="w-full p-2.5 rounded-xl bg-white text-slate-900 text-xs"><option>Flexible</option><option>Morning</option><option>Afternoon</option><option>Evening</option><option>Weekend</option></select></label>
            </div>
            <label className="block text-xs"><span className="text-teal-100/80 block mb-1">Questions / note for your HR</span><textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} rows={2} className="w-full p-2.5 rounded-xl bg-white text-slate-900 text-xs" placeholder="Ask about instalments, batch dates, prerequisites…" /></label>
            <label className="flex items-center gap-2 text-xs text-teal-100/90 cursor-pointer"><input type="checkbox" checked={form.callback} onChange={(e) => setForm({ ...form, callback: e.target.checked })} className="w-4 h-4 accent-teal-400" />Request HR call to analyse & discuss this course</label>
            <Btn tone="teal" className="w-full py-3" disabled={busy} onClick={checkout}>Apply & send to HR</Btn>
            <p className="text-[11px] text-teal-100/70">Next: {st.hrName || 'your HR'} analyses your profile, discusses fee/instalment options with you, and maps your batch and trainer. Nothing is charged here.</p>
          </div>
        </div>
      ))}

      {tab === 'mine' && (
        <Card>
          <CardTitle icon="🎓" title="My courses" sub="Each course has its own batch, validity and certificate under your student ID" />
          <div className="divide-y divide-slate-100">
            <div className="py-3 flex items-center gap-3"><div className="flex-1"><div className="text-sm font-bold">{st.course}</div><div className="text-[11px] text-slate-500">{[st.batchName, st.mode].filter(Boolean).join(' · ') || 'Batch allocation in progress'}</div></div><Pill tone="green">{st.statusGroup === 'on_hold' ? 'On hold' : 'Active'}</Pill></div>
            {enrolReqs.flatMap((r) => (r.details?.courses || []).map((c) => (
              <div key={`${r._id}-${c.name}`} className="py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0"><div className="text-sm font-bold">{c.name}</div><div className="text-[11px] text-slate-500">Requested {fmtDate(r.createdAt)}{r.response ? ` · ${r.response}` : ''}</div></div>
                <Pill tone={reqTone(r.status)}>{{ Open: 'Sent to HR · Under analysis', Scheduled: 'HR discussing · Payment pending', Resolved: 'Enrolled', Declined: 'Not approved' }[r.status]}</Pill>
              </div>
            )))}
          </div>
        </Card>
      )}

      {detailCourse && (
        <Modal title={detailCourse.name} sub={`${detailCourse.category} · ${detailCourse.code}`} onClose={() => setDetailCourse(null)}>
          <div className="divide-y divide-slate-100 text-xs">
            <div className="py-2 flex justify-between gap-2"><span className="text-slate-500">Duration</span><b>{detailCourse.duration || 'Per batch'}</b></div>
            <div className="py-2 flex justify-between gap-2"><span className="text-slate-500">Fee</span><b>{detailCourse.fee ? inr(detailCourse.fee) : 'Ask your HR'}</b></div>
            <div className="py-2 flex justify-between gap-2"><span className="text-slate-500">Instalments</span><b>{detailCourse.installments || 'Available'}</b></div>
            <div className="py-2 flex justify-between gap-2"><span className="text-slate-500">Modes &amp; Languages</span><b>Online &amp; Classroom · English / Regional</b></div>
            <div className="py-2 flex justify-between gap-2"><span className="text-slate-500">Eligibility</span><b>Medical coding students &amp; alumni (same TF ID)</b></div>
            <div className="py-2 flex justify-between gap-2"><span className="text-slate-500">Curriculum &amp; Validity</span><b>Course syllabus, LMS access &amp; certification prep</b></div>
          </div>
          <div className="flex gap-2 pt-2">
            {!detailCourse.current && <Btn tone="teal" className="flex-1" onClick={() => { applySingleCourse(detailCourse); setDetailCourse(null); }}>Apply to HR</Btn>}
            <Btn tone="light" onClick={() => setDetailCourse(null)}>Close</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ============================================================================
// RANKINGS & SUCCESS WALL
// ============================================================================
export function Rankings({ explore }) {
  const [scope, setScope] = useState('batch');
  if (!explore) return <Loading />;
  const R = explore.rankings;
  const L = R[scope];
  const rk = (b) => (b.myRank ? `#${b.myRank}` : '—');
  return (
    <div className="space-y-6 pb-12">
      <PageHeader title="Rankings and success wall" sub={`Average score across your online tests, compared with other ${R.course} students`} right={<HeaderStat label="All India rank" value={rk(R.all)} />} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[['Batch rank', rk(R.batch)], ['Branch rank', rk(R.branch)], ['All India rank', rk(R.all)], ['Your average', R.myScore !== null ? `${R.myScore}% · ${R.myTests} test${R.myTests === 1 ? '' : 's'}` : 'No tests yet']].map(([l, v]) => (
          <div key={l} className="bg-white border border-slate-200/80 rounded-3xl p-5 text-center"><div className="text-xl font-black text-slate-900">{v}</div><div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mt-1">{l}</div></div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <CardTitle icon="🏆" title="Leaderboard" right={<Tabs value={scope} onChange={setScope} items={[['batch', 'My batch'], ['branch', 'My branch'], ['all', 'All India']]} />} />
          {L.rows.length === 0 ? <Empty icon="📝" title="No ranked students yet" text="Rankings appear once tests are submitted." /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-[11px] text-slate-400 uppercase"><th className="text-left py-2">Rank</th><th className="text-left">Student</th><th className="text-left">Branch</th><th className="text-right">Avg</th></tr></thead>
              <tbody>{L.rows.map((x) => (
                <tr key={`${x.rank}-${x.name}`} className={`border-t border-slate-100 ${x.me ? 'bg-indigo-50' : ''}`}>
                  <td className="py-2.5 font-black">{x.rank <= 3 ? ['🥇', '🥈', '🥉'][x.rank - 1] : x.rank}</td>
                  <td><b>{x.name}</b>{x.me && <span className="text-[#483ec7] font-bold"> (you)</span>}<div className="text-[11px] text-slate-400">{x.batch} · {x.tests} test{x.tests === 1 ? '' : 's'}</div></td>
                  <td className="text-xs text-slate-600">{x.branch}</td>
                  <td className="text-right font-bold">{x.score}%</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <p className="text-[11px] text-slate-400 mt-3">Ranked by average score across submitted online tests (at least one test). Ties go to more tests taken, then to whoever finished first. Hide yourself in My Profile → Privacy.</p>
        </Card>
        <Card className="lg:col-span-5">
          <CardTitle icon="🏫" title="Branch results" sub="Certified ÷ exams written, last 12 months" />
          {explore.branchResults.length === 0 ? <Empty icon="📊" title="No exam results yet" /> : (
            <div className="space-y-2.5">{explore.branchResults.map((b) => (
              <div key={b.branch} className="grid grid-cols-[100px_1fr_70px] gap-2 items-center text-xs">
                <span className="font-semibold truncate">{b.branch}</span>
                <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-teal-500 rounded-full" style={{ width: `${b.pct}%` }} /></div>
                <span className="text-right font-bold">{b.pct}% <span className="text-slate-400 font-medium">({b.certified}/{b.written})</span></span>
              </div>
            ))}</div>
          )}
        </Card>
      </div>
      <Card>
        <CardTitle icon="🎉" title="Certification success wall" sub="Verified passes, shown only with the student's consent" />
        {explore.successWall.length === 0 ? <Empty icon="🎓" title="No verified certifications to show yet" /> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{explore.successWall.map((w, i) => (
            <div key={i} className={`rounded-2xl p-4 ${w.me ? 'bg-indigo-50 border border-indigo-200' : 'bg-teal-50/60'}`}>
              <Pill tone="green">Cleared {w.cert}</Pill>
              <div className="text-sm font-bold text-slate-900 mt-2">{w.name}{w.me && ' (you)'}</div>
              <div className="text-[11px] text-slate-500">{w.branch} · {fmtDate(w.when)}</div>
            </div>
          ))}</div>
        )}
      </Card>
    </div>
  );
}

// ============================================================================
// TF COMMUNITY — batchmates, alumni, events, success stories
// ============================================================================
export function Community({ explore, st, requests, sendRequest, busy, reloadExplore, showToast, go, onMessage }) {
  const [tab, setTab] = useState('mates');
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState(null);
  const [askText, setAskText] = useState('');
  const [story, setStory] = useState('');
  if (!explore) return <Loading />;
  const asked = (id) => requests.find((r) => r.type === 'alumni_connect' && r.details?.alumniId === id && r.status !== 'Declined');
  const myStory = requests.find((r) => r.type === 'success_story' && OPEN.includes(r.status));
  const alumni = explore.alumni.filter((a) => `${a.name} ${a.branch} ${a.role} ${a.company} ${a.year} ${a.course}`.toLowerCase().includes(q.toLowerCase()));

  const rsvp = async (e) => {
    try {
      const r = await toggleCommunityRsvp(e.id);
      showToast(r.going ? '✓ You are going. See you there!' : 'RSVP cancelled');
      reloadExplore();
    } catch (err) { showToast(`⚠ ${errMsg(err, 'Could not update RSVP')}`); }
  };
  const sendAsk = async () => {
    const ok = await sendRequest({ type: 'alumni_connect', subject: `Alumni guidance: ${ask.name}`, message: askText, details: { alumniId: ask.id, alumniName: ask.name, role: ask.role, company: ask.company } }, `✓ ${st.hrName || 'Your HR'} will introduce you to ${ask.name}`);
    if (ok) { setAsk(null); setAskText(''); }
  };
  const sendStory = async () => {
    const ok = await sendRequest({ type: 'success_story', subject: 'Success story for the community wall', message: story }, '✓ Story sent for review');
    if (ok) setStory('');
  };

  return (
    <div className="space-y-6 pb-12">
      <PageHeader title="TF Community" sub="Your batchmates, ThoughtFlows alumni, events and success stories" right={<HeaderStat label="In your network" value={explore.batchmates.length + explore.alumni.length} />} />
      <Tabs value={tab} onChange={setTab} items={[['mates', `Batchmates (${explore.batchmates.length})`], ['alumni', 'Alumni directory'], ['events', `Events (${explore.events.length})`], ['stories', 'Success stories']]} />

      {tab === 'mates' && (
        <Card>
          <CardTitle icon="👥" title={`My batchmates${st.batchName ? ` · ${st.batchName}` : ''}`} right={<Btn tone="light" onClick={() => go('connect')}>Open batch group</Btn>} />
          {explore.batchmates.length === 0 ? <Empty icon="👥" title="No batchmates listed yet" text="Batchmates appear once your batch is allocated (and only those who opt in)." /> : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{explore.batchmates.map((p) => (
              <div key={p.id} className="flex items-center gap-3 p-3 rounded-2xl border border-slate-100">
                <span className="w-10 h-10 rounded-full bg-indigo-50 text-[#483ec7] font-black flex items-center justify-center text-xs">{initials(p.name)}</span>
                <div className="min-w-0 flex-1"><div className="text-sm font-bold truncate">{p.name}</div><div className="text-[11px] text-slate-500">{p.course} · {p.branch}</div></div>
                {onMessage && <Btn tone="light" onClick={() => onMessage(p.id)}>Message</Btn>}
              </div>
            ))}</div>
          )}
          <p className="text-[11px] text-slate-400 mt-3">Only students who opt in appear here. Phone numbers stay private — message privately or talk in your TF Connect batch group.</p>
        </Card>
      )}

      {tab === 'alumni' && (
        <Card>
          <CardTitle icon="🎓" title="Alumni directory" sub="Placed ThoughtFlows students who opted in" right={<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, branch, role, company or year" aria-label="Search alumni" className={`${inputCls} w-64`} />} />
          {alumni.length === 0 ? <Empty icon="🔎" title="No alumni match" /> : (
            <div className="divide-y divide-slate-100">{alumni.map((a) => {
              const r = asked(a.id);
              return (
                <div key={a.id} className="py-3 flex items-center gap-3 flex-wrap">
                  <span className="w-10 h-10 rounded-xl bg-teal-600 text-white font-black flex items-center justify-center text-xs">{initials(a.name)}</span>
                  <div className="flex-1 min-w-[180px]"><div className="text-sm font-bold">{a.name} <span className="text-slate-400 font-medium">· batch of {a.year}</span></div><div className="text-[11px] text-slate-500">{[a.role, a.company].filter(Boolean).join(' at ') || 'Placed'} · {a.course} · {a.branch}</div></div>
                  {r ? <Pill tone={reqTone(r.status)}>{r.status === 'Resolved' ? 'Introduced' : 'Requested'}</Pill> : <Btn tone="light" onClick={() => setAsk(a)}>Ask for guidance</Btn>}
                </div>
              );
            })}</div>
          )}
          <p className="text-[11px] text-slate-400 mt-3">Your HR introduces you, so contact details are shared only with the alum's consent.</p>
        </Card>
      )}

      {tab === 'events' && <UpcomingEventsCard isStudent title="Events, webinars & placement drives" />}
      {tab === 'events' && false && (
        <Card>
          <CardTitle icon="📅" title="Events and webinars" sub="Alumni meets, webinars and resume clinics" />
          {explore.events.length === 0 ? <Empty icon="📅" title="No upcoming events" text="New events posted by the academy appear here." /> : (
            <div className="divide-y divide-slate-100">{explore.events.map((e) => (
              <div key={e.id} className="py-3 flex items-center gap-3 flex-wrap">
                <div className="flex-1 min-w-[200px]"><div className="text-sm font-bold">{e.title}</div><div className="text-[11px] text-slate-500">{fmtDate(e.date)}{e.time ? ` · ${e.time}` : ''}{e.venue ? ` · ${e.venue}` : ''} · {e.rsvpCount} going</div>{e.details && <p className="text-xs text-slate-600 mt-1">{e.details}</p>}</div>
                <Btn tone={e.going ? 'light' : 'teal'} onClick={() => rsvp(e)}>{e.going ? 'Going · cancel' : 'RSVP'}</Btn>
              </div>
            ))}</div>
          )}
        </Card>
      )}

      {tab === 'stories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7">
            <CardTitle icon="🌟" title="Success stories" sub="Published after the academy reviews them" />
            {explore.stories.length === 0 ? <Empty icon="🌟" title="No stories published yet" /> : explore.stories.map((s) => (
              <div key={s.id} className="py-3 border-b border-slate-100 last:border-0"><p className="text-sm text-slate-700">“{s.text}”</p><div className="text-[11px] text-slate-500 mt-1 font-semibold">{s.name} · {s.course}</div></div>
            ))}
          </Card>
          <Card className="lg:col-span-5">
            <CardTitle icon="✍️" title="Share your story" />
            {myStory ? <p className="text-xs text-slate-600">Your story is with {st.hrName || 'the academy'} for review. <Pill tone="amber">{myStory.status === 'Open' ? 'In review' : 'Scheduled'}</Pill></p> : (
              <>
                <textarea value={story} onChange={(e) => setStory(e.target.value)} rows={5} className={inputCls} placeholder="What helped you most on the way to certification or your first job?" />
                <Btn tone="teal" className="mt-3 w-full" disabled={busy || story.trim().length < 30} onClick={sendStory}>Submit for review</Btn>
              </>
            )}
          </Card>
        </div>
      )}

      {ask && (
        <Modal title={`Ask ${ask.name} for guidance`} sub="Your HR passes this on and introduces you" onClose={() => setAsk(null)}>
          <Field label="What would you like to ask?"><textarea value={askText} onChange={(e) => setAskText(e.target.value)} rows={4} className={inputCls} placeholder="For example: how did you prepare for the E/M interview round?" /></Field>
          <Btn tone="teal" className="w-full" disabled={busy || askText.trim().length < 5} onClick={sendAsk}>Send request</Btn>
        </Modal>
      )}
    </div>
  );
}

// ============================================================================
// CONVOCATION
// ============================================================================
export function Convocation({ explore, st, requests, sendRequest, busy, go }) {
  if (!explore) return <Loading />;
  const C = explore.convocation;
  const reg = requests.find((r) => r.type === 'convocation_registration' && r.status !== 'Declined');
  const certified = /certified/i.test(st.certified || '') && !/non/i.test(st.certified || '');
  const register = () => sendRequest({
    type: 'convocation_registration',
    subject: `Convocation registration${C.next ? `: ${fmtDate(C.next.date)}` : ''}`,
    details: { postId: C.next?.id || '', date: C.next?.date || '' }
  }, '✓ Registered. Your invitation follows from the academy.');
  const fix = { syllabus: 'classes', trainer: 'trainers', documents: 'documents', fees: 'payments' };
  return (
    <div className="space-y-6 pb-12">
      <PageHeader title="Convocation" sub="The ceremony for students who complete their course" right={<HeaderStat label="Next convocation" value={C.next ? fmtDate(C.next.date) : 'To be announced'} />} />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <CardTitle icon="✅" title="Eligibility" right={<Pill tone={C.eligible ? 'green' : 'amber'}>{C.eligible ? 'Eligible' : 'Not yet eligible'}</Pill>} />
          {C.eligibility.map((e) => (
            <div key={e.key} className="flex items-center gap-2">
              <div className="flex-1"><Check ok={e.ok} label={e.label} detail={e.detail} /></div>
              {!e.ok && <button type="button" onClick={() => go(fix[e.key])} className="text-[11px] font-bold text-[#483ec7] hover:underline cursor-pointer">Open ›</button>}
            </div>
          ))}
          <div className="mt-4">
            {reg ? <Pill tone={reqTone(reg.status)}>{reg.status === 'Resolved' ? 'Registration confirmed' : 'Registered · awaiting confirmation'}</Pill>
              : <Btn tone="teal" disabled={!C.eligible || !C.next || busy} onClick={register}>Register for convocation</Btn>}
            {!reg && C.eligible && !C.next && <p className="text-[11px] text-slate-500 mt-2">Registration opens when the academy announces the next date.</p>}
          </div>
        </Card>
        <div className="lg:col-span-5 bg-gradient-to-br from-[#1e1b4b] to-[#312e81] rounded-3xl p-6 text-white">
          <h3 className="font-bold mb-3">Event details</h3>
          {C.next ? (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-3"><span className="text-indigo-200">Date</span><b>{fmtDate(C.next.date)}{C.next.time ? `, ${C.next.time}` : ''}</b></div>
              {C.next.venue && <div className="flex justify-between gap-3"><span className="text-indigo-200">Venue</span><b className="text-right">{C.next.venue}</b></div>}
              {C.next.title && <div className="flex justify-between gap-3"><span className="text-indigo-200">Ceremony</span><b className="text-right">{C.next.title}</b></div>}
              {C.next.details && <p className="text-xs text-indigo-100/90 pt-2 whitespace-pre-line">{C.next.details}</p>}
            </div>
          ) : <p className="text-xs text-indigo-100/80">The academy hasn't announced the next ceremony yet. You'll see the date, venue and dress code here.</p>}
        </div>
      </div>
      <Card>
        <CardTitle icon="📜" title="Certificates" />
        <Check ok={Boolean(st.courseCompletionApproved)} label={`${st.course} course completion certificate`} detail={st.courseCompletionApproved ? 'Approved by your trainer · issued with a QR code employers can verify' : 'Issued after your trainer approves course completion'} />
        <Check ok={certified} label="AAPC certification achievement" detail={certified ? `${st.certified} · verified` : 'Appears after your certification result is verified'} />
      </Card>
    </div>
  );
}

// ============================================================================
// GROW WITH TF — expert openings, availability, partnerships
// ============================================================================
const FRANCHISE_MODELS = ['Branch franchise', 'College collaboration', 'Corporate training', 'Referral partner'];
export function GrowWithTf({ explore, st, requests, sendRequest, busy }) {
  const [apply, setApply] = useState(null);
  const [note, setNote] = useState('');
  const [avail, setAvail] = useState({ days: ['Sat', 'Sun'], from: '10:00', to: '13:00', expertise: '', mode: 'Online', pref: 'Paid sessions' });
  const [fr, setFr] = useState({ model: FRANCHISE_MODELS[0], city: '', investment: 'Under ₹5 lakh', note: '' });
  if (!explore) return <Loading />;
  const expertReqs = requests.filter((r) => r.type === 'expert_application');
  const appFor = (id) => expertReqs.find((r) => r.details?.postId === id && r.status !== 'Declined');
  const availReq = expertReqs.find((r) => r.details?.kind === 'availability' && r.status !== 'Declined');
  const franchise = requests.find((r) => r.type === 'franchise_application' && r.status !== 'Declined') || requests.find((r) => r.type === 'franchise_application');
  const approvedExpert = expertReqs.filter((r) => r.status === 'Resolved').length;

  const sendApply = async () => {
    const ok = await sendRequest({ type: 'expert_application', subject: `Grow with TF: ${apply.title}`, message: note, details: { postId: apply.id, title: apply.title } }, '✓ Application sent to the Head of Training');
    if (ok) { setApply(null); setNote(''); }
  };
  const sendAvail = () => sendRequest({
    type: 'expert_application',
    subject: 'Grow with TF: availability to teach or mentor',
    message: `${avail.days.join(', ')}, ${avail.from} to ${avail.to} · ${avail.expertise} · ${avail.mode} · ${avail.pref}`,
    details: { kind: 'availability', ...avail }
  }, '✓ Availability shared with the Head of Training');
  const sendFranchise = () => sendRequest({
    type: 'franchise_application',
    subject: `Partnership: ${fr.model} in ${fr.city}`,
    message: fr.note,
    details: { model: fr.model, city: fr.city, investment: fr.investment }
  }, '✓ Sent to the business expansion team');
  const fStage = !franchise ? -1 : franchise.status === 'Open' ? 1 : franchise.status === 'Scheduled' ? 2 : franchise.status === 'Resolved' ? 3 : 0;

  return (
    <div className="space-y-6 pb-12">
      <PageHeader title="Grow with ThoughtFlows" sub="Learn with us, then earn with us: teach, mentor, review content or partner with us" right={<HeaderStat label="Approved assignments" value={approvedExpert} />} />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <CardTitle icon="🌱" title="Expert opportunity board" sub="Open to certified students and alumni · the Head of Training approves each one" />
          {explore.opportunities.length === 0 ? <Empty icon="🌱" title="No open opportunities right now" text="Share your availability and you'll be considered when one opens." /> : (
            <div className="divide-y divide-slate-100">{explore.opportunities.map((o) => {
              const a = appFor(o.id);
              return (
                <div key={o.id} className="py-3 flex items-center gap-3 flex-wrap">
                  <div className="flex-1 min-w-[200px]"><div className="text-sm font-bold">{o.title}</div><div className="text-[11px] text-slate-500">{[o.hours, o.venue, o.pay, o.date && `from ${fmtDate(o.date)}`].filter(Boolean).join(' · ')}</div>{o.details && <p className="text-xs text-slate-600 mt-1">{o.details}</p>}</div>
                  {a ? <Pill tone={reqTone(a.status)}>{a.status === 'Resolved' ? 'Approved' : 'Applied'}</Pill> : <Btn onClick={() => setApply(o)}>Apply</Btn>}
                </div>
              );
            })}</div>
          )}
        </Card>
        <Card className="lg:col-span-5">
          <CardTitle icon="🗓" title="Share your availability" />
          {availReq ? (
            <div className="text-xs text-slate-700 space-y-2"><p>{availReq.message}</p><Pill tone={reqTone(availReq.status)}>{availReq.status === 'Resolved' ? 'Accepted' : 'With the Head of Training'}</Pill></div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((dd) => (
                <button key={dd} type="button" aria-pressed={avail.days.includes(dd)} onClick={() => setAvail({ ...avail, days: avail.days.includes(dd) ? avail.days.filter((x) => x !== dd) : [...avail.days, dd] })}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${avail.days.includes(dd) ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-slate-600 border-slate-200'}`}>{dd}</button>
              ))}</div>
              <div className="grid grid-cols-2 gap-2"><Field label="From"><input type="time" value={avail.from} onChange={(e) => setAvail({ ...avail, from: e.target.value })} className={inputCls} /></Field><Field label="To"><input type="time" value={avail.to} onChange={(e) => setAvail({ ...avail, to: e.target.value })} className={inputCls} /></Field></div>
              <Field label="Expertise"><input value={avail.expertise} onChange={(e) => setAvail({ ...avail, expertise: e.target.value })} className={inputCls} placeholder="For example: E/M coding, Telugu" /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Mode"><select value={avail.mode} onChange={(e) => setAvail({ ...avail, mode: e.target.value })} className={inputCls}><option>Online</option><option>Offline</option><option>Either</option></select></Field>
                <Field label="Preference"><select value={avail.pref} onChange={(e) => setAvail({ ...avail, pref: e.target.value })} className={inputCls}><option>Paid sessions</option><option>Voluntary mentoring</option><option>Both</option></select></Field>
              </div>
              <Btn tone="teal" className="w-full" disabled={busy || !avail.days.length || !avail.expertise.trim()} onClick={sendAvail}>Submit availability</Btn>
            </div>
          )}
        </Card>
      </div>
      <Card>
        <CardTitle icon="🤝" title="Franchise and partnerships" sub="From student to business partner" />
        {fStage >= 1 ? (
          <div className="space-y-1">
            {['Application submitted', 'Review by the expansion team', 'Consultation call', 'Approved'].map((s, i) => (
              <Check key={s} ok={i < fStage || (i === 3 && fStage === 3)} label={s} detail={i === 0 ? `${franchise.details?.model} · ${franchise.details?.city} · ${franchise.details?.investment}` : (i === fStage && franchise.response) || ''} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2 text-xs text-slate-600">
              {[['Branch franchise', 'Run a ThoughtFlows training centre in your city'], ['College collaboration', 'Medical coding programmes inside colleges'], ['Corporate training', 'Upskill coding teams at healthcare companies'], ['Referral partner', 'Earn for every admission you refer']].map(([a, b]) => (
                <div key={a} className="p-3 rounded-xl bg-slate-50"><b className="text-slate-800">{a}</b><div>{b}</div></div>
              ))}
              {fStage === 0 && <p className="text-rose-600 font-semibold">Your last application was not approved{franchise?.response ? `: ${franchise.response}` : ''}. You can apply again.</p>}
            </div>
            <div className="space-y-3">
              <Field label="Model"><select value={fr.model} onChange={(e) => setFr({ ...fr, model: e.target.value })} className={inputCls}>{FRANCHISE_MODELS.map((m) => <option key={m}>{m}</option>)}</select></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="City"><input value={fr.city} onChange={(e) => setFr({ ...fr, city: e.target.value })} className={inputCls} /></Field>
                <Field label="Investment range"><select value={fr.investment} onChange={(e) => setFr({ ...fr, investment: e.target.value })} className={inputCls}><option>Under ₹5 lakh</option><option>₹5 to 15 lakh</option><option>Above ₹15 lakh</option><option>Not applicable</option></select></Field>
              </div>
              <Field label="Anything else"><textarea value={fr.note} onChange={(e) => setFr({ ...fr, note: e.target.value })} rows={2} className={inputCls} /></Field>
              <Btn tone="teal" className="w-full" disabled={busy || !fr.city.trim()} onClick={sendFranchise}>Apply</Btn>
            </div>
          </div>
        )}
      </Card>
      {apply && (
        <Modal title={`Apply: ${apply.title}`} sub={[apply.hours, apply.venue, apply.pay].filter(Boolean).join(' · ')} onClose={() => setApply(null)}>
          <Field label="Why you're a good fit"><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} className={inputCls} placeholder="Certification, experience, languages, availability" /></Field>
          <Btn tone="teal" className="w-full" disabled={busy || note.trim().length < 5} onClick={sendApply}>Send application</Btn>
        </Modal>
      )}
    </div>
  );
}

// ============================================================================
// MEMBERSHIP: rewards store (spends reward points; HR approves)
// ============================================================================
export function RewardsStore({ explore, st, requests, sendRequest, busy }) {
  if (!explore) return null;
  const available = Math.max(0, Number(explore.merit?.available ?? 0));
  const mine = requests.filter((r) => r.type === 'redeem_reward');
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <Card className="lg:col-span-7">
        <CardTitle icon="🎁" title="Rewards store" sub={`Spend merit points on academic rewards · ${available.toLocaleString('en-IN')} points available`} />
        <div className="divide-y divide-slate-100">{explore.rewards.map((r) => (
          <div key={r.id} className="py-3 flex items-center gap-3">
            <div className="flex-1"><div className="text-sm font-bold">{r.title}</div><div className="text-[11px] text-slate-500">{r.points.toLocaleString('en-IN')} points</div></div>
            <Btn tone="light" disabled={busy || available < r.points} onClick={() => sendRequest({ type: 'redeem_reward', subject: `Reward: ${r.title}`, details: { rewardId: r.id } }, '✓ Reward request sent to HR')}>Redeem</Btn>
          </div>
        ))}</div>
      </Card>
      <Card className="lg:col-span-5">
        <CardTitle icon="🧾" title="My reward requests" />
        {mine.length === 0 ? <Empty icon="🎁" title="No rewards redeemed yet" text="HR approves each request; points are deducted on approval." /> : mine.map((r) => (
          <div key={r._id} className="py-2.5 flex items-center justify-between gap-2 border-b border-slate-100 last:border-0">
            <div className="min-w-0"><div className="text-sm font-semibold truncate">{r.details?.rewardTitle || r.subject}</div><div className="text-[11px] text-slate-500">{fmtDate(r.createdAt)} · {Number(r.details?.points || 0).toLocaleString('en-IN')} pts{r.response ? ` · ${r.response}` : ''}</div></div>
            <Pill tone={reqTone(r.status)}>{r.status === 'Resolved' ? 'Approved' : r.status}</Pill>
          </div>
        ))}
      </Card>
    </div>
  );
}

// ============================================================================
// CLASSES: missed classes + personal notebook
// ============================================================================
export function ClassesExtras({ explore, st, attendance, recordings, go, showToast }) {
  const [text, setText] = useState(null);
  const timer = useRef(null);
  const pendingRef = useRef(null);
  const saved = explore?.prefs?.notebook ?? '';
  const value = text ?? saved;
  const onType = (v) => {
    setText(v);
    pendingRef.current = v;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pendingRef.current = null;
      updateStudentPortalPrefs(st.studentId, { notebook: v }).catch((e) => showToast(`⚠ ${errMsg(e, 'Notebook not saved')}`));
    }, 800);
  };
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (pendingRef.current !== null) {
      updateStudentPortalPrefs(st.studentId, { notebook: pendingRef.current }).catch(() => {});
    }
  }, [st.studentId]);
  const ymd = (d) => { const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10); };
  const missed = attendance.filter((a) => a.status === 'Absent').slice(0, 12);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-12">
      <Card className="lg:col-span-6">
        <CardTitle icon="⏪" title="Missed classes" sub="Catch up from the recording or join the same topic in another batch" />
        {missed.length === 0 ? <Empty icon="✅" title="No missed classes" /> : missed.map((a) => {
          const rec = recordings.find((r) => ymd(r.date) === a.date || (a.topic && r.topic === a.topic));
          return (
            <div key={a.id} className="py-2.5 flex items-center gap-2 flex-wrap border-b border-slate-100 last:border-0">
              <div className="flex-1 min-w-[150px]"><div className="text-sm font-semibold">{a.topic || 'Class'}</div><div className="text-[11px] text-slate-500">{fmtDate(a.date)} · {a.trainerName}</div></div>
              {rec ? <a href={rec.url} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-xl text-xs font-bold bg-[#0d9488] text-white">Watch recording</a> : null}
              <Btn tone="light" onClick={() => go('course-calendar')}>Find a repeat class</Btn>
            </div>
          );
        })}
      </Card>
      <Card className="lg:col-span-6">
        <CardTitle icon="📓" title="My notebook" sub="Goals, reminders, codes to remember · saves as you type" />
        <textarea value={value} onChange={(e) => onType(e.target.value)} rows={10} className={inputCls} placeholder="Only you can see this notebook." aria-label="My notebook" />
      </Card>
    </div>
  );
}

// ============================================================================
// PAYMENTS: fee policy
// ============================================================================
const FEE_POLICY = [
  ['Fee commitment', 'Your agreed course fee, any offer and your instalment dates are recorded by your HR at admission and shown in your fee ledger.'],
  ['Payment modes', 'Pay by UPI / GPay (with the transaction ID) or cash at your branch. Every payment gets a receipt in this portal.'],
  ['Due dates', 'Your next due date is set by your HR and shown above. Raise a fee query if you need more time — Accounts decides and updates your schedule.'],
  ['Payment verification', 'Your balance changes only when your HR records a verified payment. Report anything that does not match with a fee query.'],
  ['Refunds and cancellation', 'Refund eligibility, deductions and timelines follow the academy policy in your signed admission agreement.'],
  ['Exam fees', 'AAPC exam fees are separate from the course fee unless your admission included them.']
];
const STAGE_LABEL = (s) => (s > 0 ? `${s} day${s === 1 ? '' : 's'} before` : s === 0 ? 'On the due date' : `${-s} days overdue`);
const CHANNELS = [['app', 'In the student portal', 'Bell notification here'], ['whatsapp', 'WhatsApp', 'To your WhatsApp number'], ['email', 'Email', 'To your registered email']];
export function FeeReminders({ explore, st, showToast }) {
  const [prefs, setPrefs] = useState(null);
  if (!explore?.feeReminders) return null;
  const R = explore.feeReminders;
  const p = prefs || explore.prefs.feeReminders;
  const toggle = async (k) => {
    const next = { ...p, [k]: !p[k] };
    setPrefs(next);
    try {
      await updateStudentPortalPrefs(st.studentId, { feeReminders: { [k]: next[k] } });
      showToast('✓ Reminder preference saved');
    } catch (e) { setPrefs(p); showToast(`⚠ ${errMsg(e, 'Could not save')}`); }
  };
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
      <Card className="lg:col-span-6">
        <CardTitle icon="⏰" title="Fee reminders" sub="Sent 7, 3 and 1 day before your due date, on the due date, and while overdue. They stop once your payment is recorded." />
        {CHANNELS.map(([k, label, sub]) => {
          const live = R.channels[k];
          return (
            <label key={k} className={`flex items-center gap-3 py-2.5 border-b border-slate-100 last:border-0 ${live ? 'cursor-pointer' : 'opacity-60'}`}>
              <input type="checkbox" disabled={!live} checked={live && Boolean(p[k])} onChange={() => toggle(k)} className="w-4 h-4 accent-teal-600" />
              <span className="flex-1"><span className="block text-sm font-semibold text-slate-800">{label}</span><span className="block text-[11px] text-slate-500">{live ? sub : 'Not available yet — the academy is setting this up'}</span></span>
            </label>
          );
        })}
        <p className="text-[11px] text-slate-500 mt-3">{R.balance > 0 ? (R.nextDueDate ? `Next due date: ${fmtDate(R.nextDueDate)} · pending ${inr(R.balance)}` : `Pending ${inr(R.balance)} · your HR hasn't set a due date yet`) : 'No pending balance — no reminders needed.'}</p>
      </Card>
      <Card className="lg:col-span-6">
        <CardTitle icon="📨" title="Reminders sent" />
        {R.sent.length === 0 ? <Empty icon="📭" title="No reminders sent yet" /> : R.sent.map((r, i) => (
          <div key={i} className="py-2.5 flex items-center justify-between gap-2 border-b border-slate-100 last:border-0">
            <div><div className="text-sm font-semibold">{STAGE_LABEL(r.stage)} · due {fmtDate(r.due)}</div><div className="text-[11px] text-slate-500">{fmtDate(r.at)} · {inr(r.balance)} · {(r.channels || []).filter((c) => !c.includes(':')).join(', ') || 'in-app'}</div></div>
            <Pill tone={r.stage < 0 ? 'red' : 'amber'}>{r.stage < 0 ? 'Overdue' : 'Reminder'}</Pill>
          </div>
        ))}
      </Card>
    </div>
  );
}

export function FeePolicy() {
  return (
    <div className="pb-12">
      <Card>
        <CardTitle icon="📘" title="Fee policy" sub="Summary — your signed admission agreement is the final word" />
        {FEE_POLICY.map(([a, b]) => (
          <details key={a} className="py-2.5 border-b border-slate-100 last:border-0 group">
            <summary className="cursor-pointer text-sm font-bold text-slate-800 list-none flex justify-between">{a}<span className="text-slate-400 group-open:rotate-90 transition">›</span></summary>
            <p className="text-xs text-slate-600 mt-1.5">{b}</p>
          </details>
        ))}
      </Card>
    </div>
  );
}

// ============================================================================
// PROFILE: privacy, workspaces, course validity
// ============================================================================
const PRIVACY = [
  ['wall', 'Show my verified result on the success wall'],
  ['rank', 'Show me on leaderboards'],
  ['dir', 'Show me in the batchmate network and in student search'],
  ['alumni', 'Show me in the alumni directory after placement'],
  ['dm', 'Let ThoughtFlows students send me private messages'],
  ['offers', 'Send me course offers on WhatsApp']
];
export function ProfileExtras({ explore, st, requests, reloadExplore, showToast, go }) {
  const [priv, setPriv] = useState(null);
  const p = priv || explore?.prefs?.privacy;
  if (!explore || !p) return null;
  const toggle = async (k) => {
    const next = { ...p, [k]: !p[k] };
    setPriv(next);
    try {
      await updateStudentPortalPrefs(st.studentId, { privacy: { [k]: next[k] } });
      showToast('✓ Privacy setting saved');
      reloadExplore();
    } catch (e) { setPriv(p); showToast(`⚠ ${errMsg(e, 'Could not save')}`); }
  };
  const W = explore.workspaces;
  const expert = requests.some((r) => r.type === 'expert_application' && r.status === 'Resolved');
  const partner = requests.some((r) => r.type === 'franchise_application' && r.status === 'Resolved');
  const enrolled = requests.filter((r) => r.type === 'course_enrollment' && r.status === 'Resolved').flatMap((r) => r.details?.courses || []);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pb-12">
      <Card>
        <CardTitle icon="🔒" title="Privacy settings" />
        {PRIVACY.map(([k, l]) => (
          <label key={k} className="flex items-center gap-3 py-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input type="checkbox" checked={Boolean(p[k])} onChange={() => toggle(k)} className="w-4 h-4 accent-teal-600" />{l}
          </label>
        ))}
      </Card>
      <Card>
        <CardTitle icon="⏳" title="Course validity" />
        <div className="py-2 flex justify-between gap-2"><div><div className="text-sm font-bold">{st.course}</div><div className="text-[11px] text-slate-500">{st.batchName || 'Batch allocation in progress'}</div></div><Pill tone="green">{st.statusGroup === 'on_hold' ? 'On hold' : 'Active'}</Pill></div>
        {enrolled.map((c) => <div key={c.name} className="py-2 flex justify-between gap-2 border-t border-slate-100"><div className="text-sm font-bold">{c.name}</div><Pill tone="green">Enrolled</Pill></div>)}
        <Btn tone="light" className="mt-3" onClick={() => go('store')}>Add a course</Btn>
      </Card>
      <Card>
        <CardTitle icon="🧩" title="My workspaces" sub="One student ID, several roles" />
        {[['Student', true, 'Active'], ['Alumni', W.alumni, 'Opens on course completion or placement'], ['Expert', expert, 'After approval in Grow with TF'], ['Partner', partner, 'After partnership approval']].map(([a, on, b]) => (
          <div key={a} className="py-2 flex items-center justify-between gap-2 border-b border-slate-100 last:border-0"><div><div className="text-sm font-bold">{a}</div><div className="text-[11px] text-slate-500">{on ? 'Active' : b}</div></div><Pill tone={on ? 'green' : 'slate'}>{on ? 'On' : 'Locked'}</Pill></div>
        ))}
      </Card>
    </div>
  );
}

// ============================================================================
// CERTIFICATE & PLACEMENT: employment history (CCCP verifies)
// ============================================================================
export function EmploymentHistory({ requests, sendRequest, busy }) {
  const [f, setF] = useState({ company: '', role: '', from: '' });
  const jobs = requests.filter((r) => r.type === 'employment_verification');
  const add = async () => {
    const ok = await sendRequest({ type: 'employment_verification', subject: `Employment: ${f.role} at ${f.company}`, details: { ...f } }, '✓ Added. The placement team will verify it.');
    if (ok) setF({ company: '', role: '', from: '' });
  };
  return (
    <div className="pb-12">
      <Card>
        <CardTitle icon="💼" title="Employment history" sub="Student → certified coder → experienced professional → mentor. Salary stays private." />
        {jobs.length === 0 ? <p className="text-xs text-slate-500 mb-3">No jobs added yet.</p> : jobs.map((r) => (
          <div key={r._id} className="py-2.5 flex items-center justify-between gap-2 border-b border-slate-100">
            <div><div className="text-sm font-bold">{r.details?.role} at {r.details?.company}</div><div className="text-[11px] text-slate-500">{r.details?.from ? `From ${r.details.from}` : ''}{r.response ? ` · ${r.response}` : ''}</div></div>
            <Pill tone={reqTone(r.status)}>{r.status === 'Resolved' ? 'Verified' : r.status === 'Declined' ? 'Not verified' : 'Awaiting verification'}</Pill>
          </div>
        ))}
        <div className="flex flex-wrap gap-2 mt-3">
          <input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} placeholder="Company" aria-label="Company" className={`${inputCls} flex-1 min-w-[150px]`} />
          <input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="Role" aria-label="Role" className={`${inputCls} flex-1 min-w-[130px]`} />
          <input type="month" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="Start month" className={`${inputCls} w-40`} />
          <Btn disabled={busy || !f.company.trim() || !f.role.trim()} onClick={add}>Add job</Btn>
        </div>
      </Card>
    </div>
  );
}

export const EXPLORE_ICONS = { store: ShoppingCart, rankings: Trophy, community: Users, convocation: GraduationCap, grow: Sprout };
