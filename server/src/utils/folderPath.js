// LMS folders inside folders. A folder is saved with its full path as its name:
//   "CPC › Surgery › Digestive"
// so the same name can be used in different folders, and folders made before this (no "›") are
// simply top-level folders. The "›" can't be typed as part of one folder's name.
// (Same rules in client/src/utils/folderPath.js.)
export const SEP = ' › ';
export const partsOf = (path) => String(path || '').split('›').map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
export const cleanPath = (path) => partsOf(path).join(SEP);
export const parentOf = (path) => partsOf(path).slice(0, -1).join(SEP);
export const isInside = (path, folder) => String(path || '').startsWith(folder + SEP); // at any depth, not the folder itself
