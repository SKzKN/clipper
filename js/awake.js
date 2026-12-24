// A phone puts the page to sleep when its screen goes dark: timers stop, connections are cut (often without a word), and
// after a while the page may be thrown away. So the screen stays on while something is being made, what was cut off is
// started again when the page wakes up, and work that was not finished is remembered until the project is opened again.
import { bus } from './util.js';

const pause = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- the screen
let holding = 0, lock = null, asking = false;
async function hold() {
  if (!holding || lock || asking || document.hidden || !navigator.wakeLock) return;
  asking = true;
  try { const l = lock = await navigator.wakeLock.request('screen'); l.addEventListener('release', () => { if (lock === l) lock = null; }); } catch { /* the phone is saving its battery */ }
  asking = false;
  if (!holding) letGo();
}
const letGo = () => { const l = lock; lock = null; l?.release().catch(() => {}); };
// Keeps the screen on until the returned function is called. The browser lets go whenever the page is hidden, so it is asked again after that.
export function keepAwake() {
  let on = true; holding++; hold();
  return () => { if (!on) return; on = false; if (!--holding) letGo(); };
}

// ---------------------------------------------------------------- waking up
const ASLEEP = 8000; // no sign of life for this long: the page was stopped
let beat = Date.now(), slept = false;
function look() {
  const now = Date.now(); if (now - beat > ASLEEP) slept = true; beat = now;
  if (slept && !document.hidden) { slept = false; hold(); bus.emit('woke'); }
}
setInterval(look, 2000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { hold(); look(); } });
addEventListener('pageshow', look);
export const onWoke = fn => bus.on('woke', fn);

// Resolves when there is a connection again (at once if there is one).
export async function online() { while (navigator.onLine === false) await pause(500); }

// run(signal) → a promise. One that has not come back `grace` ms after the page woke up is given up and run again.
// The first that succeeds counts; a failure counts only when nothing newer is on its way.
export function overSleep(run, grace = 5000) {
  return new Promise((res, rej) => {
    let turn = 0, timer = 0, stop = null;
    const over = fn => v => { clearTimeout(timer); off(); fn(v); };
    const go = () => {
      const me = ++turn; stop?.abort(); stop = new AbortController();
      Promise.resolve().then(() => run(stop.signal)).then(over(res), e => { if (me === turn) over(rej)(e); });
    };
    const off = onWoke(() => { clearTimeout(timer); timer = setTimeout(go, grace); });
    go();
  });
}

// ---------------------------------------------------------------- unfinished work
// One request per project, on this device: { id, at, had, tries, time, text, … } as js/vibe.js needs it to go on.
const KEY = id => 'zhorts.job.' + id;
export function keepJob(pid, job) { try { localStorage.setItem(KEY(pid), JSON.stringify(job)); } catch (e) { console.warn('unfinished work is not remembered', e.message); } return job; }
export function jobOf(pid) { try { return JSON.parse(localStorage.getItem(KEY(pid))); } catch { return null; } }
export function dropJob(pid, id) { if (!id || jobOf(pid)?.id === id) localStorage.removeItem(KEY(pid)); }
// Only one tab works on a project's request → false when another tab is at it.
const mine = new Map();
export async function claimJob(pid) {
  if (mine.has(pid) || !navigator.locks) return true;
  return new Promise(res => navigator.locks.request(KEY(pid), { ifAvailable: true }, l => l ? new Promise(free => { mine.set(pid, free); res(true); }) : res(false)).catch(() => res(true)));
}
export function freeJob(pid) { mine.get(pid)?.(); mine.delete(pid); }
