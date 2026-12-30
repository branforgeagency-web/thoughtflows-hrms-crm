import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { ArrowRight, Eye, EyeOff, Lock, Mail, X } from 'lucide-react';

/**
 * Sign-in for one Leadership Hub card (Operational Head / Founders Hub).
 * `tier` is the card that was clicked; `isAllowed(user)` decides whether the
 * account may open that card. Only leadership accounts are accepted by the server.
 */
export default function LeadershipRoleLoginModal({ tier, gradient, isAllowed, onClose, onLoginSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setError('');
  }, [tier?.key]);

  if (!tier) return null;
  const Icon = tier.icon;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await axios.post('/api/auth/login', {
        email: email.trim().toLowerCase(),
        password,
        department: 'leadership',
        card: 'leadership' // only leadership accounts may sign in here
      });
      const user = res.data?.user;
      if (!res.data?.success || !user) {
        setError(res.data?.message || 'Login failed. Please check your email and password.');
      } else if (!isAllowed(user)) {
        setError(`This account (${user.role || 'no role'}) cannot open ${tier.name}.`);
      } else {
        onLoginSuccess(user);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || 'Could not reach the login server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const inputCls = 'w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 font-medium outline-none transition-all';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-label={`${tier.name} sign in`} className="relative w-full max-w-[460px] bg-white rounded-[28px] p-6 sm:p-8 shadow-2xl border border-slate-100 my-auto text-left">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3.5 mb-6 pr-8">
          <span className="w-[52px] h-[52px] rounded-2xl grid place-items-center text-white shadow-md shrink-0" style={{ background: gradient }}>
            <Icon className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <h2 className="text-xl font-black text-slate-900 tracking-tight leading-tight">{tier.name} Sign In</h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">Leadership Hub · use your leadership account</p>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="leadership-login-email" className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 mb-1.5 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-slate-400" /> Email or username
            </label>
            <input
              id="leadership-login-email"
              type="text"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email or username"
              required
              autoFocus
              autoComplete="username"
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor="leadership-login-password" className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 mb-1.5 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-400" /> Password
            </label>
            <div className="relative">
              <input
                id="leadership-login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                required
                autoComplete="current-password"
                className={`${inputCls} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-5 rounded-xl text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all active:scale-[0.98] cursor-pointer disabled:opacity-70"
            style={{ background: gradient }}
          >
            <span>{loading ? 'Signing in…' : `Open ${tier.name}`}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
