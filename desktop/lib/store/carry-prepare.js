// The facts our server prepares an application from (lib/prepare-inputs.js), kept on a moved account's settings row `prepare_inputs` while the person's yes to preparing stands.
// Nothing is written while our site does not offer preparing (404) or holds no yes to these words; the site removes the row when the yes is taken back. Guard: test/unit/main/carry-prepare.test.js.
import {call as atSite} from '../hosted-search.js';
import {prepareInputs} from '../prepare-inputs.js';

const ROUTE = '/api/store/prepare/consent';
export const WORDS_VERSION = 1;   // the words the iPhone shows (jobadabra-web shared/store/consent.js `prepare`)
const facts = value => JSON.stringify(value && {...value, madeAt: undefined}, (key, held) => (held && typeof held === 'object' && !Array.isArray(held) ? Object.fromEntries(Object.entries(held).sort()) : held));

/** -> whether the row was written. `call`: the engine's way to the account's store. */
export async function carryPrepare(storage, {call, ask = () => atSite(storage, ROUTE), build = prepareInputs}) {
  const theirs = await ask();
  if (!theirs?.ok || theirs.agreed !== true || theirs.version !== WORDS_VERSION) return false;
  const mine = await build(storage);
  if (!mine || facts(await call(storage, 'settings', 'get', {id: 'prepare_inputs'})) === facts(mine)) return false;
  await call(storage, 'settings', 'set', {id: 'prepare_inputs', data: JSON.parse(JSON.stringify(mine))});
  return true;
}
