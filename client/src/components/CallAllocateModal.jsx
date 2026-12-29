import React, { useEffect, useState } from 'react';
import { X, PhoneCall, MapPin, Languages, UserCheck, Sparkles, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { getBranches, getAvailableHrForCall, allocateHrCall } from '../services/api';

const COMMON_LANGUAGES = ['Tamil', 'English', 'Malayalam', 'Telugu', 'Kannada', 'Hindi'];

export default function CallAllocateModal({ isOpen, onClose, defaultBranch = '', onAllocated }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [branch, setBranch] = useState(defaultBranch || '');
  const [branches, setBranches] = useState([]);
  const [needOtherLang, setNeedOtherLang] = useState(false);
  const [language, setLanguage] = useState('');
  const [notes, setNotes] = useState('');
  const [available, setAvailable] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [selectedHr, setSelectedHr] = useState(null);
  const [loadingHrs, setLoadingHrs] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSuccessMsg('');
    setSelectedHr(null);
    if (defaultBranch && !branch) setBranch(defaultBranch);
    getBranches()
      .then((list) => {
        const arr = Array.isArray(list) ? list : [];
        const activeBranches = arr
          .filter((b) => !b.status || b.status === 'Operational')
          .map((b) => b.name || b.city)
          .filter(Boolean);
        setBranches(activeBranches);
        if (!branch && !defaultBranch && activeBranches.length) {
          setBranch(activeBranches[0]);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  const fetchAvailable = async (targetBranch = branch, targetLang = language) => {
    setLoadingHrs(true);
    setError('');
    try {
      const res = await getAvailableHrForCall({
        branch: targetBranch || '',
        language: targetLang || ''
      });
      const avail = Array.isArray(res?.available) ? res.available : [];
      const sugg = Array.isArray(res?.suggestions) ? res.suggestions : [];
      setAvailable(avail);
      setSuggestions(sugg);
      setSelectedHr((prev) => {
        if (!prev) return null;
        return [...avail, ...sugg].find((h) => h.name === prev.name) || null;
      });
    } catch (e) {
      setError(e?.response?.data?.error || e?.message || 'Failed to load available HR staff');
    } finally {
      setLoadingHrs(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    fetchAvailable(branch, needOtherLang ? language : '');
  }, [isOpen, branch, needOtherLang, language]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const cleanPhone = phone.trim();
    if (!cleanPhone) {
      setError('Please enter the phone number to allocate.');
      return;
    }
    if (!selectedHr) {
      setError('Please select an available HR to allocate this call.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await allocateHrCall({
        phone: cleanPhone,
        name: name.trim(),
        branch: selectedHr.branch || branch,
        targetHrName: selectedHr.name,
        targetHrId: selectedHr.id,
        language: needOtherLang ? language.trim() : '',
        notes: notes.trim()
      });
      const l = res?.lead || {};
      const who = l.name || cleanPhone;
      const where = {
        create: `Added to ${selectedHr.name}'s pipeline (New).`,
        assign: `${who} was not assigned to anyone and is now in ${selectedHr.name}'s pipeline.`,
        update: `${who} is already in ${selectedHr.name}'s pipeline; the call was added to that enquiry.`,
        other: `${who} is ${l.owner}'s enquiry, so it stays in ${l.owner}'s pipeline.`,
        student: `${who} is already an admitted student${l.studentId ? ` (${l.studentId})` : ''}, so no new enquiry was made.`
      }[l.outcome] || '';
      setSuccessMsg(`${where} ${res?.popupSent === false ? 'The popup could not be sent, please tell them.' : `Popup sent to ${selectedHr.name}.`}`.trim());
      if (onAllocated) onAllocated({ phone: cleanPhone, hr: selectedHr });
      setTimeout(() => {
        setPhone('');
        setName('');
        setNotes('');
        setSelectedHr(null);
        setSuccessMsg('');
        onClose();
      }, l.outcome === 'create' && res?.popupSent !== false ? 1800 : 5000);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || 'Failed to allocate call');
    } finally {
      setSubmitting(false);
    }
  };

  const renderHrCard = (hr, isSuggestion = false) => {
    const active = selectedHr?.name === hr.name;
    return (
      <button
        key={`${isSuggestion ? 'sugg' : 'br'}-${hr.id || hr.name}`}
        type="button"
        onClick={() => setSelectedHr(hr)}
        className={`text-left rounded-xl p-3 border transition cursor-pointer flex items-start justify-between gap-2 ${
          active
            ? 'bg-teal-50 border-[#0d9488] ring-2 ring-[#0d9488]/20'
            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Present" />
            <span className="text-xs font-extrabold text-slate-900 truncate">{hr.name}</span>
          </div>
          <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">
            {hr.role || 'HR'}{hr.branchShort || hr.branch ? ` · ${hr.branchShort || hr.branch}` : ''}
          </div>
          {hr.languages && (
            <div className="text-[10px] text-slate-600 mt-1 truncate">
              <span className="font-semibold">Lang:</span> {hr.languages}
            </div>
          )}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          {hr.languageMatch && (
            <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9.5px] font-bold">
              Language match
            </span>
          )}
          {active && <CheckCircle2 className="w-4 h-4 text-[#0d9488]" />}
        </div>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#0d9488] flex items-center justify-center">
              <PhoneCall className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Call Allocate</h3>
              <p className="text-[11px] text-slate-500">Assign a call to a present HR. It goes to their pipeline (New) with a popup</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {successMsg && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Phone + Branch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Phone Number *
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 focus:border-[#0d9488]"
                autoFocus
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Branch *
              </label>
              <div className="relative">
                <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 focus:border-[#0d9488]"
                >
                  <option value="">All Branches</option>
                  {branches.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Candidate Name (Optional)
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="Leave empty if not known"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 focus:border-[#0d9488]"
            />
          </div>

          {/* Other Language Toggle + Language Picker */}
          <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5 space-y-2.5">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <Languages className="w-4 h-4 text-indigo-600" />
                <span>Need another language? (Suggest HRs from other branches)</span>
              </span>
              <input
                type="checkbox"
                checked={needOtherLang}
                onChange={(e) => setNeedOtherLang(e.target.checked)}
                className="w-4 h-4 accent-[#0d9488] rounded cursor-pointer"
              />
            </label>

            {needOtherLang && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_LANGUAGES.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setLanguage(language === lang ? '' : lang)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        language === lang
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  placeholder="Or type any language (e.g. Bengali, Marathi)..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            )}
          </div>

          {/* Available HRs in Selected Branch */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  Available HRs {branch ? `in ${branch}` : '(All Branches)'} · Present only
                </span>
              </span>
              <button
                type="button"
                onClick={() => fetchAvailable(branch, needOtherLang ? language : '')}
                className="text-[11px] font-bold text-[#0d9488] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${loadingHrs ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            <p className="text-[10.5px] text-slate-400 mb-2">
              HRs on break, week off, leave, or not clocked in are automatically hidden.
            </p>

            {loadingHrs ? (
              <div className="py-6 text-center text-xs text-slate-400">Checking live HR attendance…</div>
            ) : available.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[190px] overflow-y-auto pr-1">
                {available.map((hr) => renderHrCard(hr, false))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 py-4 px-3 text-center text-xs text-slate-500">
                No present HR available in {branch || 'this branch'} right now.
                {!needOtherLang && suggestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setNeedOtherLang(true)}
                    className="ml-1.5 font-bold text-[#0d9488] hover:underline cursor-pointer"
                  >
                    See other branch suggestions →
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Suggestions from Other Branches (shown when Need Another Language is checked OR branch has none) */}
          {(needOtherLang || available.length === 0) && suggestions.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600 mb-2">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  Suggested Present HRs in Other Branches{language ? ` (${language})` : ''}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[180px] overflow-y-auto pr-1">
                {suggestions.map((hr) => renderHrCard(hr, true))}
              </div>
            </div>
          )}

          {/* Optional Note */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Note (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Student enquiring about CPC evening batch"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0d9488]/25 focus:border-[#0d9488]"
            />
          </div>

          {/* Footer */}
          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || Boolean(successMsg) || !selectedHr || !phone.trim()}
              className="px-5 py-2 rounded-xl bg-[#0d9488] hover:bg-[#0f766e] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-extrabold shadow-xs transition cursor-pointer flex items-center gap-1.5"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>{submitting ? 'Allocating…' : selectedHr ? `Allocate to ${selectedHr.name}` : 'Allocate Call'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
