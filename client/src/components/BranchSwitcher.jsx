import React from 'react';
import { getSwitchableBranches, getActiveBranch, switchActiveBranch } from '../services/api';

// Branch picker for a Branch Head / Business Lead who manages more than one
// branch (Admin → Users → "Also manages branches"). Shows nothing for anyone
// with a single branch. Switching reloads the desk scoped to the chosen branch.
export default function BranchSwitcher({ className = '', dark = false }) {
  const branches = getSwitchableBranches();
  if (branches.length < 2) return null;
  const active = getActiveBranch() || branches[0];
  return (
    <label className={`inline-flex items-center gap-1.5 text-xs font-bold ${className}`} title="You manage more than one branch — pick which one to open">
      <span className={dark ? 'text-white/80' : 'text-slate-500'}>Branch:</span>
      <select
        value={branches.find((b) => b.toLowerCase() === String(active).toLowerCase()) || branches[0]}
        onChange={(e) => switchActiveBranch(e.target.value)}
        className={`rounded-lg px-2 py-1 text-xs font-bold outline-none cursor-pointer border ${
          dark ? 'bg-white/10 border-white/30 text-white' : 'bg-white border-slate-200 text-slate-800'
        }`}
      >
        {branches.map((b, i) => (
          <option key={b} value={b} className="text-slate-900">{b}{i === 0 ? ' (home)' : ''}</option>
        ))}
      </select>
    </label>
  );
}
