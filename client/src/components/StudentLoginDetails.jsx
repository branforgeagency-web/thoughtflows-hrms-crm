import React, { useState } from 'react';
import { KeyRound, Eye, EyeOff, Copy, Check } from 'lucide-react';
import { getStudentLoginDetails } from '../services/api';
import { redirectToWhatsAppWeb } from '../utils/whatsapp';

// Student Portal login (email + password) of a handed-over student, for trainer dashboards.
// The password is fetched only when "Show login" is clicked. The server decides who may
// see it: a trainer for their own allocated students; Head / Manager / TL for all handed over.
// inTable: keep the email and the buttons on one line each (the table scrolls sideways).
export default function StudentLoginDetails({ student, inTable = false }) {
  const [login, setLogin] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const show = async () => {
    setBusy(true);
    setError('');
    try {
      setLogin(await getStudentLoginDetails(student._id || student.studentId));
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not load the login. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const text = login ? `Email: ${login.email}\nPassword: ${login.password}` : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (_) {
      setError('Could not copy. Please select the text and copy it.');
    }
  };
  const btn = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer disabled:opacity-50';

  if (!login) {
    return (
      <div className="text-[11px]">
        <button type="button" onClick={show} disabled={busy} className={`${btn} border-teal-200 bg-teal-50 text-[#00897b] hover:bg-teal-100 whitespace-nowrap`}>
          {busy ? <KeyRound className="w-3 h-3" /> : <Eye className="w-3 h-3" />}{busy ? 'Loading…' : 'Show login'}
        </button>
        {error && <div className="text-rose-700 mt-1 max-w-[240px] whitespace-normal">{error}</div>}
      </div>
    );
  }
  return (
    <div className={`${inTable ? 'w-max' : 'w-fit max-w-full'} rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] space-y-1.5`}>
      <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 items-baseline">
        <span className="text-slate-500">Email</span>
        <b className={`font-mono text-slate-900 select-all ${inTable ? 'whitespace-nowrap' : 'break-all'}`}>{login.email}</b>
        <span className="text-slate-500">Password</span>
        {login.password
        ? <b className="font-mono text-slate-900 select-all">{login.password}</b>
        : <span className="text-amber-700">Can't be shown. Ask HR to use Reset login.</span>}
      </div>
      {!login.active && <div className="font-semibold text-rose-700">This login is switched off.</div>}
      <div className={`flex gap-1.5 ${inTable ? 'flex-nowrap' : 'flex-wrap'}`}>
        {login.password && (
          <>
            <button type="button" onClick={copy} className={`${btn} border-slate-200 bg-white text-slate-700 hover:bg-slate-100`}>
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}{copied ? 'Copied' : 'Copy'}
            </button>
            {student.phone && (
              <button type="button" onClick={() => redirectToWhatsAppWeb(student.phone, `Hi ${student.name}, your ThoughtFlows Student Portal login\n${text}`)} className={`${btn} border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}>WhatsApp</button>
            )}
          </>
        )}
        <button type="button" onClick={() => setLogin(null)} className={`${btn} border-slate-200 bg-white text-slate-600 hover:bg-slate-100`}><EyeOff className="w-3 h-3" />Hide</button>
      </div>
      {error && <div className="text-rose-700">{error}</div>}
    </div>
  );
}
