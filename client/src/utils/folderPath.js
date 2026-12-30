// LMS folders inside folders: a folder's name is its full path, "CPC › Surgery › Digestive".
// (Same rules in server/src/utils/folderPath.js.)
export const SEP = ' › ';
export const partsOf = (path) => String(path || '').split('›').map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
export const leafOf = (path) => partsOf(path).pop() || '';
export const parentOf = (path) => partsOf(path).slice(0, -1).join(SEP);
export const joinPath = (...paths) => paths.flatMap(partsOf).join(SEP);
export const isInside = (path, folder) => String(path || '').startsWith(folder + SEP); // at any depth, not the folder itself
export const isInOrUnder = (path, folder) => path === folder || isInside(path, folder);
// A folder's sub-folders come right after it
export const byPath = (a, b) => {
  const x = partsOf(a), y = partsOf(b);
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) { const d = x[i].localeCompare(y[i], undefined, { numeric: true }); if (d) return d; }
  return x.length - y.length;
};
// The courses a folder's files show to by themselves: its own setting, else the nearest folder above.
// folders: Map(full path → folder record). (Same rule in server/src/routes/lmsAccess.js.)
export const accessOf = (path, folders) => {
  for (let p = partsOf(path).join(SEP); p; p = parentOf(p)) {
    const f = folders.get(p);
    if (Array.isArray(f?.courses)) return { courses: f.courses, forStudents: Boolean(f.forStudents) };
  }
  return { courses: [], forStudents: false };
};
// For a <select>: deeper folders are pushed to the right
export const optionLabel = (path) => `${'\u00A0\u00A0\u00A0\u00A0'.repeat(partsOf(path).length - 1)}📁 ${leafOf(path)}`;
