// Demos run in the ThoughtFlows Live Classroom. Demos booked earlier may still have the
// old mode name or an old link saved — these helpers keep both off the screen.
export const DEMO_ONLINE_MODE = 'Online (Live Classroom)';
export const demoModeLabel = (mode) => (!mode || /zoom/i.test(mode) ? DEMO_ONLINE_MODE : mode);
export const demoLinkOf = (demo) => {
  const link = String(demo?.link || '').trim();
  return /zoom\.(us|com)/i.test(link) ? '' : link;
};
