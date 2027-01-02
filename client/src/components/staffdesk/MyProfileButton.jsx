import React, { useContext, useEffect, useState } from 'react';
import { UserCircle } from 'lucide-react';
import { getMyProfile } from '../../services/api';
import { ViewingDashboard } from '../../utils/viewingDashboard';

const MyProfileModal = React.lazy(() => import('./MyProfileModal'));

// "My Profile" button for a dashboard's header or side menu. Opens the signed-in
// person's own profile; not shown while Admin or a founder is only viewing the dashboard.
// children: what stands beside the photo (default: "My Profile").
export default function MyProfileButton({ currentUser, className = '', faceClass = 'h-6 w-6', onSaved, children }) {
  const viewing = useContext(ViewingDashboard);
  const allowed = Boolean(currentUser) && !viewing && !currentUser.visiting;
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState('');
  const who = currentUser?.email || currentUser?.name || '';

  useEffect(() => {
    if (!allowed) return undefined;
    let live = true;
    getMyProfile().then((r) => live && setPhoto(r?.photo || '')).catch(() => {});
    return () => { live = false; };
  }, [allowed, who]);

  if (!allowed) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="My Profile: update your personal details and photo" aria-label="My Profile" className={`cursor-pointer ${className}`}>
        {photo
          ? <img src={photo} alt="" className={`${faceClass} shrink-0 rounded-full object-cover`} />
          : <UserCircle aria-hidden="true" className={`${faceClass} shrink-0`} />}
        {children || <span className="tf-label whitespace-nowrap">My Profile</span>}
      </button>
      {open && (
        <React.Suspense fallback={null}>
          <MyProfileModal onClose={() => setOpen(false)} onSaved={(u) => { if (u && 'photo' in u) setPhoto(u.photo || ''); onSaved?.(u); }} />
        </React.Suspense>
      )}
    </>
  );
}
