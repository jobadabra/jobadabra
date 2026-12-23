// Whether the worker is still at work on a page: asked by our server's run, which must not judge "no form" while a read, a fill or a page move is under way.
import {workingTabs} from './apply-state.js';

let running = 0;
const more = [];

/** `fn` with every call counted as under way until it ends. */
export const counted = fn => (...args) => busyWhile(() => fn(...args));

/** Count another owner's own record of work: `probe` answers whether it has any now. */
export const alsoBusy = probe => { more.push(probe); };

/** Run `work` counted as under way until it ends, failed or not. */
export async function busyWhile(work) {
  running++;
  try { return await work(); } finally { running--; }
}

// A read or fill in flight, a tab whose Apply has no verdict yet, or a page still loading (the gap between one page's read and the next one's).
export async function isBusy() {
  if (running > 0 || workingTabs().length > 0 || more.some(probe => probe())) return true;
  return (await globalThis.chrome?.tabs?.query?.({status: 'loading'}).catch(() => []))?.length > 0;
}
globalThis.jobadabraBusy = isBusy;   // the server run reads it from outside the worker
