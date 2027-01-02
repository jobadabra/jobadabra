// A moved account's iPhone "Apply": looks at what waits in the account, takes one press at our site, starts it as the app's own Apply (lib/phone-apply.js) and says what became of it.
// (jobadabra-web shared/store/phone-apply.js keeps the presses; only one computer of the account can take one. Owner, 2 Jan 2027: a tap on Apply may start filling that job's form in the background on this computer.)
// Invariants: nothing starts unless the account's copy was just read and our site says the press is this computer's; only Background automation, so nothing is ever sent from here; no answer, no start.
// Guard: test/unit/main/phone-apply-account.test.js.
import {log as appLog} from './log.js';
import * as engine from './store/engine.js';
import {asThisComputer, movedHere} from './store/device.js';
import {phoneApplyFor, phoneCanApply} from './phone-apply.js';
import * as pipeline from './pipeline.js';
import {recall} from './view-cache.js';

const PATH = '/api/app/phone/apply';
export const LOOK_MS = 60_000;
const SAY_MS = 86400_000;   // the site forgets a computer that has been quiet for 14 days; told again daily and at every change

/** -> look(): one look. `ready()`: this app can fill now. `jobs(code)`: the Jobs row, read again when the kept list lacks it; null when the list cannot be read. */
export function phoneApplyAccount(storage, {call = asThisComputer, store = engine.call, ready = phoneCanApply, apply = phoneApplyFor(storage), moved = movedHere, now = Date.now,
  cached = () => recall(storage, 'jobs')?.result?.jobs, fresh = async () => (await pipeline.jobs(storage, 5000))?.jobs, log = appLog} = {}) {
  let said = null, busy = false;
  const tell = async () => {
    const can = !!ready();
    if (said && said.can === can && now() - said.at < SAY_MS) return;
    if ((await call(storage, PATH, {body: {ready: can}})).ok) said = {can, at: now()};
  };
  const one = async ({job: code, at}, find) => {
    const job = await find(code);
    if (job === null) return;   // the list cannot be read: asked again at the next look
    let taken = false;
    const claim = async () => {
      const got = await call(storage, PATH, {body: {claim: code, at}});
      if (!got.ok || typeof got.mine !== 'boolean') return 'unknown';
      taken ||= got.mine;
      return got.mine;
    };
    const result = await apply(job, Date.parse(at), claim).catch(() => 'later');
    if (result === 'elsewhere' || (result === 'later' && !taken)) return;
    await call(storage, PATH, {body: {answer: code, at, result}});
    log('phone', 'apply looked at', {result});
  };
  return async () => {
    if (busy || !moved(storage)) return;
    busy = true;
    try {
      await tell();
      const got = await call(storage, PATH, {method: 'GET'});
      if (!got.ok || !got.asks?.length) return;
      if (await store(storage, 'sync', 'refresh') !== true) return;   // stages and statuses as they stand now, also what another computer wrote
      let list = cached(), read = false;
      const find = async code => {
        const known = list?.find(each => each.code === code);
        if (known || read) return list ? known : null;
        read = true;
        list = await fresh().catch(() => null) ?? null;
        return list ? list.find(each => each.code === code) : null;
      };
      for (const ask of got.asks) await one(ask, find);
    } finally { busy = false; }
  };
}

/** Looks every minute while the app is open. */
export function startPhoneApply(storage, {DEMO = false, setTimer = setInterval, look = phoneApplyAccount(storage), log = appLog} = {}) {
  if (DEMO) return;
  const run = () => look().catch(error => log('phone', 'apply not looked at', {error: error.name}));
  setTimer(run, LOOK_MS)?.unref?.();
}
