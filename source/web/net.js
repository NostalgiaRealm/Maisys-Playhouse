// Game downloads that survive a web host with a request limit (HTTP 429, or 503 when busy).
// Adapted from A2 Racer 4's source/fetch-retry.js; see docs/hosting.md, Request limits.
//
// - Every answer is checked before it is used: status, Content-Range and length. An error page
//   is never stored, cached or decoded as game data.
// - One gate for the page and the game worker: the time until which all downloads wait lives in
//   a shared Int32Array slot, so a refusal seen by either side pauses both.
// - Waits honour Retry-After (seconds or a date), otherwise 1, 2, 4, 8, 16 and 30 s.
// - The player sees that loading waits; after the last attempt they can retry without losing
//   progress (the game thread simply stays blocked on the read until they choose).

const BUSY = new Set([429, 503]);
const ROUNDS = 7;              // refusals in a row before giving the choice to the player
const MAX_WAIT_MS = 30000;
const SLOT_RESUME = 9;         // ctrl[9]: ms after `epoch` until which nobody may send
let shared = null;
let epoch = 0;
let localResume = 0;
let rounds = 0;
let notice = () => {};         // notice(ms, url): waiting
let giveUp = async () => false; // giveUp(url, status) -> true: try again
export const stats = { requests: 0, refused: 0, bytes: 0 };

/** ctrl: the shared Int32Array; epochMs: Date.now() of the page when it was made. */
export function useSharedGate(ctrl, epochMs) {
  shared = ctrl;
  epoch = epochMs;
}
export function onWaiting(fn) { notice = fn; }
export function onGiveUp(fn) { giveUp = fn; }

const resumeAt = () => (shared ? epoch + Atomics.load(shared, SLOT_RESUME) : localResume);
const setResume = (t) => {
  if (shared) {
    const v = Math.max(0, Math.round(t - epoch));
    for (;;) {
      const old = Atomics.load(shared, SLOT_RESUME);
      if (old >= v || Atomics.compareExchange(shared, SLOT_RESUME, old, v) === old) break;
    }
  } else localResume = Math.max(localResume, t);
};
function waitTime(retryAfter, attempt) {
  let asked = 0;
  if (retryAfter) asked = /^\s*\d+\s*$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
  return Math.min(MAX_WAIT_MS, Math.max(Math.min(MAX_WAIT_MS, 1000 * 2 ** attempt), asked > 0 ? asked : 0));
}
const refusal = (url, status, retryAfter, at) => {
  stats.refused++;
  // answers to requests sent before the current pause began belong to the same refusal
  if (at >= resumeAt()) {
    const ms = waitTime(retryAfter, rounds++);
    setResume(Date.now() + ms);
    notice(ms, url);
  }
};
const exhausted = () => rounds >= ROUNDS;

/** fetch that only returns a good, complete answer. expectSize: the file's length, when known; whole(body): false when part is missing. */
export async function fetchOk(url, { expectSize, whole = () => true } = {}) {
  for (let again = false; ; again = true) {
    for (let left = resumeAt() - Date.now(); left > 0; left = resumeAt() - Date.now()) await new Promise((r) => setTimeout(r, left));
    const at = Date.now();
    stats.requests++;
    let r;
    try {
      // again: past the browser's cache, which may have kept a body that ended early
      r = await fetch(url, again ? { cache: 'reload' } : {});
    } catch (e) {
      r = { ok: false, status: 0, headers: new Headers() };
    }
    if (r.ok && r.status === 200) {
      let body = null;
      try { body = new Uint8Array(await r.arrayBuffer()); } catch (e) { if (!(e instanceof TypeError)) throw e; }   // the connection broke
      const announced = r.headers.get('Content-Encoding') ? 0 : Number(r.headers.get('Content-Length'));
      if (body && (expectSize === undefined ? body.length >= announced : body.length === expectSize) && whole(body)) {
        rounds = 0;
        stats.bytes += body.length;
        return body;
      }
      refusal(url, 0, null, at);                       // truncated or substituted answer: wait and repeat
    } else if (BUSY.has(r.status) || r.status === 0) refusal(url, r.status, r.headers.get('Retry-After'), at);
    else throw new Error(`${url}: HTTP ${r.status}`);
    if (exhausted()) {
      if (!(await giveUp(url, r.status))) throw new Error(`${url}: HTTP ${r.status}`);
      rounds = 0;
    }
  }
}

/**
 * The address for asking again after a short answer: a synchronous request cannot pass the cache in every browser
 * (WebKit and Firefox may hand back the short body they kept), another address does. Servers ignore the addition.
 */
const askAgain = (url) => `${url}${String(url).includes('?') ? '&' : '?'}retry=${Date.now().toString(36)}`;

/**
 * A synchronous byte range for the game worker, which may block (the page stays responsive).
 * Accepts an exact 206 for the range, or a complete 200 of the whole file (a host without range
 * support, or one whose validators changed), from which the range is cut.
 */
export function syncRange(url, start, len, size) {
  const cell = new Int32Array(new SharedArrayBuffer(4));
  const sleep = (ms) => { if (ms > 0) Atomics.wait(cell, 0, 0, ms); };
  for (let again = false; ; again = true) {
    for (let left = resumeAt() - Date.now(); left > 0; left = resumeAt() - Date.now()) sleep(left);
    const at = Date.now();
    stats.requests++;
    const x = new XMLHttpRequest();
    let status = 0;
    try {
      x.open('GET', again ? askAgain(url) : url, false);
      x.responseType = 'arraybuffer';
      x.setRequestHeader('Range', `bytes=${start}-${start + len - 1}`);
      x.send();
      status = x.status;
    } catch (e) {
      status = 0;
    }
    if (status === 206) {
      const body = new Uint8Array(x.response);
      const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(x.getResponseHeader('Content-Range') || '');
      if (m && Number(m[1]) === start && Number(m[2]) === start + len - 1 && (m[3] === '*' || Number(m[3]) === size) && body.length === len) {
        rounds = 0;
        stats.bytes += len;
        return body;
      }
      refusal(url, 0, null, at);
    } else if (status === 200) {
      const body = new Uint8Array(x.response);
      if (body.length === size) {
        rounds = 0;
        stats.bytes += body.length;
        return body.slice(start, start + len);
      }
      refusal(url, 0, null, at);
    } else if (BUSY.has(status) || status === 0) refusal(url, status, x.getResponseHeader && status ? x.getResponseHeader('Retry-After') : null, at);
    else throw new Error(`${url}: HTTP ${status}`);
    if (exhausted()) {
      if (!giveUp(url, status)) throw new Error(`${url}: HTTP ${status}`);
      rounds = 0;
    }
  }
}
