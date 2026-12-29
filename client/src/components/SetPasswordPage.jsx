import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Eye, EyeOff } from 'lucide-react';
import { API_BASE } from '../services/api';

// Opened from the student login email (?login=student#set-password=<code>). No login: the
// code works once. The student chooses a password, then signs in with it.
const errOf = (e) => e?.response?.data?.error || 'Could not reach the server. Check your internet and try again.';
const goToLogin = () => { window.location.assign('/?login=student'); };

export default function SetPasswordPage({ token }) {
  const [who, setWho] = useState(null);
  const [linkError, setLinkError] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const check = () => {
    setLinkError('');
    axios.post(`${API_BASE}/auth/student-link/check`, { token }).then((r) => setWho(r.data)).catch((e) => setLinkError(errOf(e)));
  };
  useEffect(check, [token]);

  const save = async (e) => {
    e.preventDefault();
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== again) return setError('The two passwords are not the same.');
    setBusy(true);
    setError('');
    try {
      await axios.post(`${API_BASE}/auth/student-link/set`, { token, password });
      setDone(true);
    } catch (err) {
      setError(errOf(err));
    }
    setBusy(false);
  };

  const input = 'mt-1 w-full border border-slate-300 rounded-lg px-3 py-2.5 text-base outline-none focus:border-[#00897b]';
  const button = 'w-full py-3 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white font-bold cursor-pointer disabled:opacity-50';
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f4fcfb] text-slate-800 font-sans">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-5">
        <img src="/thoughtflows-logo.png" alt="ThoughtFlows Medical Coding Academy" className="h-12 w-auto" />
        {done ? (
          <>
            <div role="status">
              <h1 className="text-xl font-extrabold">Your password is saved</h1>
              <p className="mt-1 text-sm text-slate-600">Sign in with <b className="break-all">{who?.email}</b> and your new password.</p>
            </div>
            <button type="button" onClick={goToLogin} className={button}>Sign in</button>
          </>
        ) : linkError ? (
          <>
            <div role="alert">
              <h1 className="text-xl font-extrabold">This link did not open</h1>
              <p className="mt-1 text-sm text-slate-600">{linkError}</p>
            </div>
            <button type="button" onClick={goToLogin} className={button}>Go to sign in</button>
            <button type="button" onClick={check} className="w-full text-sm font-bold text-[#00695c] underline cursor-pointer">Try again</button>
          </>
        ) : !who ? <p className="text-sm text-slate-500">Opening your link…</p> : (
          <form onSubmit={save} className="space-y-4">
            <div>
              <h1 className="text-xl font-extrabold">Choose your password</h1>
              <p className="mt-1 text-sm text-slate-600">Hi {who.name}. This is for your Student Dashboard login, <b className="break-all">{who.email}</b>.</p>
            </div>
            <input type="email" autoComplete="username" value={who.email} readOnly hidden />
            <label className="block text-sm font-bold">New password (at least 8 characters)
              <input type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} required />
            </label>
            <label className="block text-sm font-bold">Type it again
              <input type={show ? 'text' : 'password'} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={input} required />
            </label>
            <button type="button" onClick={() => setShow((v) => !v)} className="flex items-center gap-1.5 text-sm font-semibold text-slate-600 cursor-pointer">
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}{show ? 'Hide password' : 'Show password'}
            </button>
            {error && <p role="alert" className="text-sm font-semibold text-rose-700">{error}</p>}
            <button type="submit" disabled={busy} className={button}>{busy ? 'Saving…' : 'Save password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
