import { createContext } from 'react';

// True inside a dashboard that Admin or a founder has open only to view it
// (set in DashboardModal.jsx). My Profile is never saved from there.
export const ViewingDashboard = createContext(false);
