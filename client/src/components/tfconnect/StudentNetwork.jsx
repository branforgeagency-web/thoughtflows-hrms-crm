import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Trash2, Pencil, Search, Camera, X, UserPlus, UserCheck, Clock, MessageCircle, Check, Loader2, Users, AlertTriangle, MapPin, BookOpen, UserMinus } from 'lucide-react';
import SocialAvatar from './SocialAvatar';
import {
  getSocialMe, searchSocialStudents, getSocialProfile, followStudent, unfollowStudent,
  getSocialRequests, respondFollowRequest, removeFollower, getSocialList, uploadSocialPhoto, updateSocialProfile, removeSocialPhoto
} from '../../services/api';

// TF Connect → Network: Instagram-style student network.
//   Discover   search every ThoughtFlows student by name or Student ID (all branches)
//   Followers / Following / Requests   with follow, unfollow, accept, reject, remove
//   Profile    photo, name, Student ID, branch, counts, Follow button, Message (only once connected)
// All data is real (TF Connect routes); the server decides who can see / do what.

const errMsg = (e, f) => e?.response?.data?.error || e?.message || f;

// Square-crop and shrink a photo in the browser before upload (≤ 480 px JPEG)
async function toSquareJpeg(file) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error('Choose a JPG, PNG or WebP photo');
  if (file.size > 15 * 1024 * 1024) throw new Error('That photo is too large (max 15 MB)');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Could not read that photo')); i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const out = Math.min(480, side);
    const c = document.createElement('canvas');
    c.width = out; c.height = out;
    c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    return c.toDataURL('image/jpeg', 0.86);
  } finally { URL.revokeObjectURL(url); }
}

function FollowButton({ person, busy, onFollow, onUnfollow, onAccept, onReject, small = false }) {
  const r = person.relation || {};
  const cls = small ? 'px-3 py-1.5 text-[11px]' : 'px-4 py-2 text-xs';
  if (r.following === 'self') return null;
  if (r.followsYou === 'requested' && r.following !== 'accepted') {
    return (
      <span className="flex gap-1.5">
        <button type="button" disabled={busy} onClick={onAccept} className={`${cls} rounded-xl font-bold bg-[#0d9488] hover:bg-teal-700 text-white cursor-pointer disabled:opacity-50`}>Accept</button>
        <button type="button" disabled={busy} onClick={onReject} className={`${cls} rounded-xl font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer disabled:opacity-50`}>Reject</button>
      </span>
    );
  }
  if (r.following === 'accepted') {
    return <button type="button" disabled={busy} onClick={onUnfollow} className={`${cls} rounded-xl font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50`}><UserCheck className="w-3.5 h-3.5" />Following</button>;
  }
  if (r.following === 'requested') {
    return <button type="button" disabled={busy} onClick={onUnfollow} title="Cancel request" className={`${cls} rounded-xl font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50`}><Clock className="w-3.5 h-3.5" />Requested</button>;
  }
  return <button type="button" disabled={busy} onClick={onFollow} className={`${cls} rounded-xl font-bold bg-[#0d9488] hover:bg-teal-700 text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50`}><UserPlus className="w-3.5 h-3.5" />{r.followsYou === 'accepted' ? 'Follow back' : 'Follow'}</button>;
}

function PersonRow({ p, busy, actions, onOpen, extra }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 last:border-0">
      <button type="button" onClick={() => onOpen(p.id)} className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer">
        <SocialAvatar photo={p.photo} gender={p.gender} name={p.name} size={46} />
        <span className="min-w-0">
          <span className="block text-sm font-bold text-slate-900 truncate">{p.name}</span>
          <span className="block text-[11px] text-slate-500 truncate">{p.id}{p.branch ? ` · ${p.branch}` : ''}</span>
          {p.relation?.followsYou === 'accepted' && p.relation?.following !== 'accepted' && <span className="text-[10px] font-bold text-teal-700">Follows you</span>}
        </span>
      </button>
      {extra}
      <FollowButton person={p} busy={busy === p.id} small {...actions(p)} />
    </div>
  );
}

export default function StudentNetwork({ showToast, onMessage, onCountsChange }) {
  const [meInfo, setMeInfo] = useState(null);
  const [view, setView] = useState('discover'); // discover | followers | following | requests
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [list, setList] = useState([]);
  const [requests, setRequests] = useState({ incoming: [], sent: [] });
  const [listLoading, setListLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [profileId, setProfileId] = useState('');
  const [profile, setProfile] = useState(null);
  const [profileList, setProfileList] = useState(null); // { kind, items }
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState(null); // { bio, gender }
  const [savingProfile, setSavingProfile] = useState(false);
  const fileRef = useRef(null);
  const toast = (m) => showToast?.(m);

  const loadMe = useCallback(async () => {
    try { const m = await getSocialMe(); setMeInfo(m); onCountsChange?.(m.counts); } catch (e) { toast(`⚠ ${errMsg(e, 'Could not load TF Connect')}`); }
  }, [onCountsChange]); // eslint-disable-line react-hooks/exhaustive-deps

  const runSearch = useCallback(async (term) => {
    setSearching(true);
    try { setResults(await searchSocialStudents(term)); } catch (_) { setResults([]); } finally { setSearching(false); }
  }, []);

  const loadView = useCallback(async (v = view) => {
    if (v === 'discover') return;
    setListLoading(true);
    try {
      if (v === 'requests') setRequests(await getSocialRequests());
      else setList(await getSocialList('me', v));
    } catch (e) { toast(`⚠ ${errMsg(e, 'Could not load')}`); } finally { setListLoading(false); }
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadProfile = useCallback(async (id) => {
    if (!id) return;
    try { setProfile(await getSocialProfile(id)); } catch (e) { toast(`⚠ ${errMsg(e, 'Could not open the profile')}`); setProfileId(''); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadMe(); }, [loadMe]);
  useEffect(() => {
    if (view !== 'discover') return undefined;
    const t = setTimeout(() => runSearch(q.trim().length >= 2 ? q.trim() : ''), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q, view, runSearch]);
  useEffect(() => { loadView(view); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setProfile(null); setProfileList(null); if (profileId) loadProfile(profileId); }, [profileId, loadProfile]);
  // New requests / accepts arrive while the page is open
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) { loadMe(); if (view === 'requests') loadView('requests'); } }, 30000);
    return () => clearInterval(t);
  }, [loadMe, loadView, view]);

  const refreshAll = async () => {
    await loadMe();
    if (view === 'discover') runSearch(q.trim().length >= 2 ? q.trim() : '');
    else loadView(view);
    if (profileId) loadProfile(profileId);
  };

  const act = async (id, fn, ok) => {
    setBusy(id);
    try { await fn(); if (ok) toast(ok); await refreshAll(); }
    catch (e) {
      if (e?.response?.data?.code === 'PHOTO_REQUIRED') toast('⚠ Add your profile picture first — tap the camera on your profile');
      else toast(`⚠ ${errMsg(e, 'Could not update')}`);
    } finally { setBusy(''); }
  };
  const actions = (p) => ({
    onFollow: () => act(p.id, () => followStudent(p.id), `✓ Follow request sent to ${p.name}`),
    onUnfollow: () => {
      const r = p.relation || {};
      const msg = r.following === 'accepted' ? `Unfollow ${p.name}?` : `Cancel your follow request to ${p.name}?`;
      if (!window.confirm(msg)) return;
      act(p.id, () => unfollowStudent(p.id), r.following === 'accepted' ? `Unfollowed ${p.name}` : 'Request cancelled');
    },
    onAccept: () => act(p.id, () => respondFollowRequest(p.id, 'accept'), `✓ ${p.name} now follows you — you can message each other`),
    onReject: () => act(p.id, () => respondFollowRequest(p.id, 'reject'), 'Request rejected')
  });

  const onPickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await toSquareJpeg(file);
      await uploadSocialPhoto(dataUrl);
      toast('✓ Profile picture updated');
      await refreshAll();
    } catch (err) { toast(`⚠ ${errMsg(err, 'Could not upload the photo')}`); } finally { setUploading(false); }
  };

  const removePhoto = async () => {
    if (!window.confirm('Remove your profile picture? Other students will see a default avatar, and you can\'t send new follow requests until you add a photo again.')) return;
    setUploading(true);
    try { await removeSocialPhoto(); toast('Profile picture removed'); await refreshAll(); }
    catch (e) { toast(`⚠ ${errMsg(e, 'Could not remove the photo')}`); } finally { setUploading(false); }
  };

  const saveProfile = async () => {
    if (!editing) return;
    const body = {};
    if ((editing.bio || '').trim() !== (meInfo?.profile?.bio || '')) body.bio = editing.bio;
    if (!meInfo?.genderOnRecord && editing.gender && editing.gender !== meInfo?.profile?.gender) body.gender = editing.gender;
    if (!Object.keys(body).length) { setEditing(null); return; }
    setSavingProfile(true);
    try {
      await updateSocialProfile(body);
      toast('✓ Profile updated');
      setEditing(null);
      await refreshAll();
    } catch (e) { toast(`⚠ ${errMsg(e, 'Could not save your profile')}`); } finally { setSavingProfile(false); }
  };

  const openProfileList = async (kind) => {
    if (!profile) return;
    try { setProfileList({ kind, items: await getSocialList(profile.id, kind) }); }
    catch (e) { toast(`⚠ ${errMsg(e, 'Could not load')}`); }
  };

  const me = meInfo?.profile;
  const counts = meInfo?.counts || { followers: 0, following: 0, requestsIn: 0, requestsOut: 0 };
  const tabs = [
    ['discover', 'Discover', 0],
    ['followers', `Followers · ${counts.followers}`, 0],
    ['following', `Following · ${counts.following}`, 0],
    ['requests', 'Requests', counts.requestsIn]
  ];

  return (
    <div className="space-y-5">
      {/* My profile */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-5">
        <div className="relative w-fit">
          {me ? <SocialAvatar photo={me.photo} gender={me.gender} name={me.name} size={92} ring /> : <div className="w-[92px] h-[92px] rounded-full bg-slate-100 animate-pulse" />}
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading || !meInfo}
            title={me?.photo ? 'Change profile picture' : 'Add profile picture'}
            className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-[#0d9488] hover:bg-teal-700 text-white flex items-center justify-center border-4 border-white cursor-pointer disabled:opacity-60">
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPickPhoto} />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-xl font-black text-slate-900 truncate">{me?.name || 'Loading…'}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{[me?.id, me?.branch, me?.course].filter(Boolean).join(' · ')}</p>
          {me?.bio && <p className="text-sm text-slate-700 mt-2 whitespace-pre-wrap break-words">{me.bio}</p>}
          <div className="flex gap-6 mt-3">
            <button type="button" onClick={() => setView('followers')} className="text-left cursor-pointer"><b className="block text-lg font-black text-slate-900">{counts.followers}</b><span className="text-[11px] text-slate-500 font-semibold">Followers</span></button>
            <button type="button" onClick={() => setView('following')} className="text-left cursor-pointer"><b className="block text-lg font-black text-slate-900">{counts.following}</b><span className="text-[11px] text-slate-500 font-semibold">Following</span></button>
            <button type="button" onClick={() => setView('requests')} className="text-left cursor-pointer"><b className={`block text-lg font-black ${counts.requestsIn ? 'text-teal-700' : 'text-slate-900'}`}>{counts.requestsIn}</b><span className="text-[11px] text-slate-500 font-semibold">Requests</span></button>
          </div>
        </div>
        <div className="flex sm:flex-col gap-2 sm:self-start">
          <button type="button" disabled={!meInfo} onClick={() => setEditing({ bio: me?.bio || '', gender: me?.gender || '' })}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"><Pencil className="w-3.5 h-3.5" />Edit profile</button>
          <button type="button" disabled={!meInfo} onClick={() => setProfileId(me?.id || '')}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer disabled:opacity-50">View as others see it</button>
        </div>
      </div>

      {meInfo && !meInfo.profileComplete && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-bold text-amber-900">Complete your profile — add a profile picture</p>
            <p className="text-xs text-amber-800 mt-0.5">A profile picture is required before you can send follow requests. Until then other students see a default avatar.</p>
          </div>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer shrink-0">Add photo</button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map(([id, label, badge]) => (
          <button key={id} type="button" onClick={() => setView(id)}
            className={`px-4 py-2 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer ${view === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
            {label}{badge > 0 && <span className="px-1.5 rounded-full text-[10px] bg-teal-600 text-white">{badge}</span>}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden">
        {view === 'discover' && (
          <>
            <div className="p-4 border-b border-slate-100">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search students by name or Student ID" aria-label="Search students"
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-teal-500" />
              </div>
              <p className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wide mt-3">{q.trim().length >= 2 ? (searching ? 'Searching all branches…' : 'Students across all ThoughtFlows branches') : 'Suggested — your batch and branch'}</p>
            </div>
            {results.map((p) => <PersonRow key={p.id} p={p} busy={busy} actions={actions} onOpen={setProfileId} />)}
            {!searching && results.length === 0 && <p className="text-xs text-slate-500 p-8 text-center">{q.trim().length >= 2 ? 'No student found. Some students hide themselves from search in My Account → Privacy.' : 'Type a name or Student ID to find any ThoughtFlows student.'}</p>}
          </>
        )}

        {(view === 'followers' || view === 'following') && (
          <>
            {listLoading && <p className="text-xs text-slate-500 p-6 text-center">Loading…</p>}
            {!listLoading && list.map((p) => (
              <PersonRow key={p.id} p={p} busy={busy} actions={actions} onOpen={setProfileId}
                extra={view === 'followers' ? (
                  <button type="button" disabled={busy === p.id} title="Remove this follower"
                    onClick={() => { if (window.confirm(`Remove ${p.name} from your followers?`)) act(p.id, () => removeFollower(p.id), `${p.name} removed from your followers`); }}
                    className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"><UserMinus className="w-4 h-4" /></button>
                ) : null} />
            ))}
            {!listLoading && list.length === 0 && <p className="text-xs text-slate-500 p-8 text-center">{view === 'followers' ? 'No followers yet.' : 'You are not following anyone yet — find students in Discover.'}</p>}
          </>
        )}

        {view === 'requests' && (
          <>
            <p className="px-4 pt-4 pb-1 text-[10.5px] font-bold text-slate-400 uppercase tracking-wide">Follow requests for you</p>
            {requests.incoming.map((p) => <PersonRow key={p.id} p={p} busy={busy} actions={actions} onOpen={setProfileId} />)}
            {!listLoading && requests.incoming.length === 0 && <p className="text-xs text-slate-500 px-4 py-4">No pending requests.</p>}
            <p className="px-4 pt-4 pb-1 text-[10.5px] font-bold text-slate-400 uppercase tracking-wide border-t border-slate-100">Requests you sent</p>
            {requests.sent.map((p) => <PersonRow key={p.id} p={p} busy={busy} actions={actions} onOpen={setProfileId} />)}
            {!listLoading && requests.sent.length === 0 && <p className="text-xs text-slate-500 px-4 py-4">No requests waiting.</p>}
          </>
        )}
      </div>

      {/* Edit my profile */}
      {editing && (
        <div className="fixed inset-0 z-[75] bg-slate-900/60 flex items-center justify-center p-4" onClick={() => !savingProfile && setEditing(null)}>
          <div className="bg-white rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 relative space-y-4" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setEditing(null)} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
            <h3 className="text-base font-black text-slate-900">Edit profile</h3>
            <div className="flex items-center gap-3 flex-wrap">
              <SocialAvatar photo={me?.photo} gender={editing.gender || me?.gender} name={me?.name} size={72} />
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-teal-50 hover:bg-teal-100 text-teal-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}{me?.photo ? 'Change profile picture' : 'Add profile picture'}
              </button>
              {me?.photo && (
                <button type="button" onClick={removePhoto} disabled={uploading}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                  <Trash2 className="w-3.5 h-3.5" />Remove photo
                </button>
              )}
            </div>
            <label className="block">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Bio</span>
              <textarea value={editing.bio} maxLength={150} rows={3} onChange={(e) => setEditing((x) => ({ ...x, bio: e.target.value }))}
                placeholder="e.g. CPC aspirant · Love anatomy · Happy to share notes"
                className="mt-1 w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-teal-500" />
              <span className="flex justify-between text-[10.5px] text-slate-400"><span>No phone numbers, emails or links.</span><span>{(editing.bio || '').length}/150</span></span>
            </label>
            {!meInfo?.genderOnRecord && (
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Gender</span>
                <select value={editing.gender} onChange={(e) => setEditing((x) => ({ ...x, gender: e.target.value }))}
                  className="mt-1 w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm">
                  <option value="">Choose…</option><option value="female">Female</option><option value="male">Male</option>
                </select>
                <span className="text-[10.5px] text-slate-400">Not on your admission record yet — used for your default avatar. Once saved, only HR can change it.</span>
              </label>
            )}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div className="flex justify-between gap-3"><span className="text-slate-500">Name</span><b className="text-slate-800 text-right">{me?.name}</b></div>
              <div className="flex justify-between gap-3"><span className="text-slate-500">Student ID</span><b className="text-slate-800">{me?.id}</b></div>
              <div className="flex justify-between gap-3"><span className="text-slate-500">Branch</span><b className="text-slate-800">{me?.branch || '—'}</b></div>
              <div className="flex justify-between gap-3"><span className="text-slate-500">Course</span><b className="text-slate-800">{me?.course || '—'}</b></div>
              <p className="text-[10.5px] text-slate-400 pt-1">These come from your admission record. If something is wrong, ask your HR to correct it.</p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} disabled={savingProfile} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
              <button type="button" onClick={saveProfile} disabled={savingProfile} className="px-5 py-2 rounded-xl text-xs font-bold bg-[#0d9488] hover:bg-teal-700 text-white disabled:opacity-50">{savingProfile ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Student profile */}
      {profileId && (
        <div className="fixed inset-0 z-[70] bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setProfileId('')}>
          <div className="bg-white rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto relative" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setProfileId('')} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 z-10"><X className="w-5 h-5" /></button>
            {!profile ? <div className="p-10 text-center text-xs text-slate-500">Loading…</div> : profileList ? (
              <div>
                <div className="flex items-center gap-2 px-5 py-4 border-b border-slate-100">
                  <button type="button" onClick={() => setProfileList(null)} className="text-xs font-bold text-teal-700 cursor-pointer">← {profile.name}</button>
                  <span className="text-sm font-black text-slate-900 capitalize">· {profileList.kind}</span>
                </div>
                {profileList.items.map((p) => <PersonRow key={p.id} p={p} busy={busy} actions={actions} onOpen={(id) => setProfileId(id)} />)}
                {profileList.items.length === 0 && <p className="text-xs text-slate-500 p-8 text-center">Nobody here yet.</p>}
              </div>
            ) : (
              <div className="p-6 text-center">
                <div className="flex justify-center"><SocialAvatar photo={profile.photo} gender={profile.gender} name={profile.name} size={110} ring /></div>
                <h3 className="text-xl font-black text-slate-900 mt-4">{profile.name}</h3>
                <p className="text-xs font-bold text-slate-500 mt-0.5">{profile.id}</p>
                {profile.bio && <p className="text-sm text-slate-700 mt-2 whitespace-pre-wrap break-words">{profile.bio}</p>}
                <div className="flex items-center justify-center gap-3 mt-2 text-[11px] text-slate-600 flex-wrap">
                  {profile.branch && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-teal-600" />{profile.branch}</span>}
                  {profile.course && <span className="inline-flex items-center gap-1"><BookOpen className="w-3.5 h-3.5 text-teal-600" />{profile.course}</span>}
                </div>
                <div className="flex justify-center gap-10 mt-5">
                  <button type="button" disabled={!profile.canSeeLists} onClick={() => openProfileList('followers')} className="cursor-pointer disabled:cursor-default"><b className="block text-lg font-black">{profile.counts.followers}</b><span className="text-[11px] text-slate-500 font-semibold">Followers</span></button>
                  <button type="button" disabled={!profile.canSeeLists} onClick={() => openProfileList('following')} className="cursor-pointer disabled:cursor-default"><b className="block text-lg font-black">{profile.counts.following}</b><span className="text-[11px] text-slate-500 font-semibold">Following</span></button>
                </div>
                {profile.relation?.followsYou === 'accepted' && profile.relation?.following !== 'accepted' && !profile.self && <p className="text-[11px] font-bold text-teal-700 mt-3">Follows you</p>}
                {profile.self ? (
                  <p className="text-xs text-slate-500 mt-5">This is how other students see your profile.</p>
                ) : (
                  <div className="flex justify-center gap-2 mt-5 flex-wrap">
                    <FollowButton person={profile} busy={busy === profile.id} {...actions(profile)} />
                    {profile.relation?.canMessage ? (
                      <button type="button" onClick={() => { setProfileId(''); onMessage?.(profile.id); }}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1 cursor-pointer"><MessageCircle className="w-3.5 h-3.5" />Message</button>
                    ) : (
                      <p className="w-full text-[11px] text-slate-400 mt-1">Messaging opens once a follow request between you is accepted.</p>
                    )}
                  </div>
                )}
                {!profile.self && !profile.canSeeLists && <p className="text-[10.5px] text-slate-400 mt-3 inline-flex items-center gap-1"><Users className="w-3 h-3" />Follow {profile.name.split(' ')[0]} to see their followers and following</p>}
                {profile.self && <button type="button" onClick={() => { setProfileId(''); fileRef.current?.click(); }} className="mt-3 px-4 py-2 rounded-xl text-xs font-bold bg-teal-50 text-teal-800 inline-flex items-center gap-1 cursor-pointer"><Check className="w-3.5 h-3.5" />Change picture</button>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
