import { AsyncLocalStorage } from 'async_hooks';

// Counted data kept in memory for the Founders Desk ("facts": every student, every lead count …).
//
// A page never waits for the database: it is worked out from the facts in memory, and a fact that
// is older than freshMs is counted again in the background. The answer says old: true while that
// happens, and the page asks again a moment later. Nothing in memory yet → NotReady.
//
//   fact(name, build, freshMs)   → () => Promise of the data
//   reading(fn, { wait })        → runs fn, and tells how old the facts it used are
export class NotReady extends Error {}

const ctx = new AsyncLocalStorage();
const kept = new Map(); // name → { at, data, dirty, building, failed }
const SLOW_MS = 1500;

function build(name, e, make) {
  if (e.building) return e.building;
  const startedAt = Date.now();
  e.dirty = false; // anything saved from now on marks it again
  // What a fact is built from must itself be up to date, whoever asked for it
  e.building = ctx.run({ wait: true, old: false, at: startedAt }, () => make(e.data))
    .then((data) => { Object.assign(e, { data, at: startedAt, took: Date.now() - startedAt, failed: null }); return data; })
    .catch((err) => { e.failed = { at: Date.now(), err }; e.dirty = true; throw err; })
    .finally(() => {
      e.building = null;
      const ms = Date.now() - startedAt;
      if (ms > SLOW_MS) console.log(`[founders-desk] ${name} counted in ${(ms / 1000).toFixed(1)}s`);
    });
  return e.building;
}

export function fact(name, make, freshMs = 60000) {
  const e = { at: 0, data: undefined, dirty: false, building: null, failed: null };
  kept.set(name, e);
  return async () => {
    const c = ctx.getStore() || { wait: true };
    const fresh = e.data !== undefined && !e.dirty && Date.now() - e.at < freshMs + (e.took || 0);
    if (!fresh) {
      if (c.wait) await build(name, e, make);
      else {
        // A count that just failed is not started again at once, and its error is shown if there is nothing else
        const justFailed = e.failed && Date.now() - e.failed.at < 10000;
        if (!justFailed) build(name, e, make).catch((err) => console.warn('[founders-desk]', name, err.message));
        if (e.data === undefined) throw justFailed ? e.failed.err : new NotReady(name);
        c.old = true;
      }
    }
    c.at = Math.min(c.at ?? Infinity, e.at);
    return e.data;
  };
}

// Something was saved in the portal: what is in memory is still shown, but counted again when next asked for
export const markStale = (only) => kept.forEach((e, name) => { if (!only || only.includes(name)) e.dirty = true; });

export async function reading(fn, { wait = false } = {}) {
  const c = { wait, old: false, at: undefined };
  const data = await ctx.run(c, fn);
  return { data, old: c.old, at: c.at && Number.isFinite(c.at) ? c.at : Date.now() };
}
