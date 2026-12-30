// Everyone's name, role, department, branch and status, kept in memory.
//
// A user record also holds the person's photo, so reading "all users" makes the database read
// every photo as well, even when only names are asked for. A dozen pages did that separately.
// They now share this one list. It is read again at once after any change to those fields
// (see staffDataVersion in models/User.js), and once a minute in the background otherwise.
import User, { staffDataVersion } from '../models/User.js';

const FIELDS = 'name email role department branch status active';
// From the index "user_list" alone; the slower way only while that index is still being built.
// An index gives null for a missing field: left out again, as the record itself would.
export async function readUserList(fields) {
  const find = () => User.find({}, Object.fromEntries(fields.split(' ').map((f) => [f, 1]))).lean();
  const rows = await find().hint('user_list').catch(() => find());
  rows.forEach((u) => Object.keys(u).forEach((k) => { if (u[k] === null) delete u[k]; }));
  return rows;
}
const FRESH_MS = 60 * 1000;
const MAX_MS = 10 * 60 * 1000;
let kept = null; // { at, version, rows }
let reading = null; // { version, promise }

function read() {
  const version = staffDataVersion();
  if (reading?.version === version) return reading.promise; // people asking together share one read
  const entry = { version };
  entry.promise = readUserList(FIELDS)
    .then((rows) => {
      if (!kept || version >= kept.version) kept = { at: Date.now(), version, rows };
      return rows;
    })
    .finally(() => { if (reading === entry) reading = null; });
  reading = entry;
  return entry.promise;
}

/** Every user (students' logins too), as plain copies. where: optional test on one user. */
export async function allUsers(where = null) {
  const age = kept && kept.version === staffDataVersion() ? Date.now() - kept.at : Infinity;
  let rows;
  if (age < MAX_MS) {
    rows = kept.rows;
    if (age > FRESH_MS) read().catch((e) => console.warn('[staff list]', e.message));
  } else rows = await read();
  const out = [];
  for (const u of rows) if (!where || where(u)) out.push({ ...u });
  return out;
}

// The same tests the database queries used: a missing field never matches a pattern
export const has = (rx, v) => typeof v === 'string' && rx.test(v);
export const isActiveUser = (u) => !has(/inactive|disabled|suspended|relieved/i, u.status);
export const isHrStaffUser = (u) => has(/\bhr\b|counsel/i, u.role) || has(/counsel|admission|^hr$/i, u.department);
