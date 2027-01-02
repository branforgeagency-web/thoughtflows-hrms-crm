import React, { useCallback, useState } from 'react';
import { BarChart3, CheckCheck, Home, IndianRupee, LogOut, ReceiptText, RefreshCw, ShoppingBag, Wallet } from 'lucide-react';
import MyProfileButton from './staffdesk/MyProfileButton';
import { MenuButton, useSideMenu } from './SideMenu';
import { ApprovalsPage, ExpensesPage, FeesPage, HomePage, PayrollPage, ReceiptsPage, ReportsPage, START } from './accounts/Pages';
import { Loading, RING, Trouble, useAccounts } from './accounts/ui';

// Accounts dashboard: fees, receipts, expenses, salaries and profit for every branch.
// The Accounts Manager works here; Admin opens the same pages and approves.
// This file is the page around it. Pages: accounts/Pages.jsx, forms: accounts/forms.jsx,
// figures and rules: server/src/routes/accounts.js.
const TABS = [
  { key: 'home', label: 'Home', icon: Home, Page: HomePage },
  { key: 'fees', label: 'Student fees', icon: IndianRupee, Page: FeesPage },
  { key: 'receipts', label: 'Receipts', icon: ReceiptText, Page: ReceiptsPage },
  { key: 'expenses', label: 'Expenses', icon: ShoppingBag, Page: ExpensesPage },
  { key: 'payroll', label: 'Payroll', icon: Wallet, Page: PayrollPage },
  { key: 'approvals', label: 'Approvals', icon: CheckCheck, Page: ApprovalsPage },
  { key: 'reports', label: 'Reports', icon: BarChart3, Page: ReportsPage }
];

export default function AccountsDashboard({ currentUser, onLogout }) {
  const [tab, setTab] = useState({ key: 'home', first: null, n: 0 });
  const [filters, setFilters] = useState(START);
  const [reload, setReload] = useState(0);
  const side = useSideMenu(1024);
  const { data: options, error, again } = useAccounts('options', undefined, reload);
  const { data: waiting } = useAccounts('waiting', undefined, reload);
  const go = useCallback((key, first = null) => { setTab((t) => ({ key, first, n: t.n + 1 })); document.getElementById('accounts-main')?.scrollTo({ top: 0 }); }, []);
  const { Page } = TABS.find((t) => t.key === tab.key);
  const button = `tf-item tf-center inline-flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-left text-sm font-bold cursor-pointer ${RING}`;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#eff4f6] font-sans text-[#12262f] lg:flex lg:overflow-hidden">
      <aside className={`tf-side ${side.mini ? 'tf-mini' : ''} border-b border-[#d5e0e6] bg-white lg:h-full lg:w-[248px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r`}>
        <div className="tf-pad flex flex-col gap-4 p-4 lg:min-h-full">
          <div className="tf-center flex items-center gap-2">{side.wide && <MenuButton menu={side} />}<img src="/thoughtflows-logo.png" alt="Thoughtflows" className="tf-label h-8 w-auto object-contain" /></div>
          <div className="tf-label px-1"><h1 className="break-words text-lg font-extrabold leading-tight">{currentUser?.name || 'Accounts'}</h1><p className="text-sm font-medium text-[#536a75]">{String(currentUser?.department).toLowerCase() === 'accounts' ? 'Accounts Manager' : currentUser?.role}</p></div>
          <nav aria-label="Accounts pages" className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {TABS.map((t) => (
              <button key={t.key} type="button" title={side.mini ? t.label : undefined} aria-current={tab.key === t.key ? 'page' : undefined} onClick={() => go(t.key)} className={`${button} shrink-0 ${tab.key === t.key ? 'bg-[#0f4f6b] text-white' : 'text-[#234551] hover:bg-[#e6eef2]'}`}>
                <t.icon className="h-5 w-5 shrink-0" aria-hidden="true" /><span className="tf-label whitespace-nowrap">{t.label}</span>
                {t.key === 'approvals' && waiting?.waiting > 0 && <span className="tf-badge ml-auto rounded-full bg-[#f2b94b] px-2 text-xs font-extrabold leading-5 text-[#12262f]">{waiting.waiting}</span>}
              </button>
            ))}
          </nav>
          <div className="flex gap-1 lg:mt-auto lg:flex-col">
            <MyProfileButton currentUser={currentUser} faceClass="h-5 w-5" className={`${button} text-[#234551] hover:bg-[#e6eef2]`} />
            <button type="button" title="Refresh" onClick={() => setReload((n) => n + 1)} className={`${button} text-[#234551] hover:bg-[#e6eef2]`}><RefreshCw className="h-5 w-5" /><span className="tf-label">Refresh</span></button>
            <button type="button" title="Logout" onClick={onLogout} className={`${button} text-[#862514] hover:bg-[#fbe2dc]`}><LogOut className="h-5 w-5" /><span className="tf-label">Logout</span></button>
          </div>
        </div>
      </aside>
      <main id="accounts-main" className="p-4 pb-24 sm:p-6 sm:pb-24 lg:h-full lg:min-w-0 lg:flex-1 lg:overflow-y-auto 2xl:p-8 2xl:pb-24">
        <Trouble error={!options && error} again={again} />
        {!options && !error && <Loading rows={4} />}
        {options && <Page key={`${tab.key}${tab.n}-${reload}`} filters={filters} onFilters={setFilters} options={options} first={tab.first} go={go} />}
      </main>
    </div>
  );
}
