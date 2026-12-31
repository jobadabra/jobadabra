// What belongs to this one computer at our site: its install number, the keys the site gave that number, and the secret it made for itself (lib/device-secret.js).
// An export without keys and the weekly backup leave the keys out (exportTo in lib/reset.js), and an import never makes a computer into another one:
//  - the file still has the number's key (made with keys, by an older version, or opened where it was made, whose sealed keys open): the number stays, as before;
//  - the same computer: it keeps its number, and what the file left out is put back;
//  - another computer: it keeps ITS number and keys, and joins the account with a mailed code like any new one. Always on is then off here, and Focus says so (renderer/after-import-model.js).
// Why the number cannot stay without its key: the site gives a number its AI key once (jobadabra-web shared/first-key.js), so the computer would have no Built-in AI and no Always on for good.
// Invariants: the running app hands this computer's own over in OWN_FILE (plain, readable by this user only: on Windows what sealed it does not outlive the swap), read once at the next start and deleted, never exported.
// Guard: test/guards/data/own-install.test.js.
import {REPO_KEY, TRIAL_KEY} from './ai-free.js';
import {DEVICE_SECRET} from './device-secret.js';

export const OWN_FILE = 'own-install.json';
const TOKENS = ['siteTokens', 'siteTokenWait', 'reportToken', 'recipesToken'];
const TIED = ['telemetryId', ...TOKENS, 'deviceProof', 'plan', 'trialServer'];   // what the site gave, or said about, one number
const SECRETS = [TRIAL_KEY, REPO_KEY, DEVICE_SECRET], SLOT = 'ANTHROPIC_API_KEY';
const pick = (from, names) => Object.fromEntries(names.filter(name => from[name] !== undefined).map(name => [name, from[name]]));
const keyFor = (key, install) => String(key || '').startsWith(`JPF1.${install}.`);

/** Pure: settings as an export without keys and the backup hold them. A Pro key the person was given is theirs, not this computer's: it stays (nobody without an account e-mail could get it back). */
export const withoutOwnKeys = settings => Object.fromEntries(Object.entries(settings).filter(([name]) => !TOKENS.includes(name)));

/** What this computer takes through an import: {settings, licenseKey, hostedSearch, secrets}. Read while the app runs, so its secrets can be opened. */
export function ownInstall(storage) {
  const settings = storage.settings(), secrets = pick(Object.fromEntries(SECRETS.map(name => [name, storage.secret(name) || undefined])), SECRETS), slot = storage.secret(SLOT);
  if (!secrets[TRIAL_KEY] && /^JPF1\./.test(slot || '')) secrets[TRIAL_KEY] = slot;
  return {settings: pick(settings, TIED), licenseKey: settings.license?.key || '', hostedSearch: settings.hostedSearch || null, secrets};
}

const licenseOf = (settings, key) => (key && !settings.license?.key ? {license: {...settings.license, key}} : {});

// The same computer: only what the file left out is put back.
function complete(storage, own) {
  const settings = storage.settings();
  storage.saveSettings({...pick(own.settings, TIED.filter(name => settings[name] === undefined)), ...licenseOf(settings, own.licenseKey)});
  for (const [name, value] of Object.entries(own.secrets)) if (!storage.secret(name)) { storage.keepUnopened(name); storage.setSecret(name, value); }
}

// Another computer: everything tied to the file's number goes, this computer's own takes its place (nothing yet on a new one: it gets a number like any new computer).
function replace(storage, own) {
  const settings = storage.settings(), theirs = settings.hostedSearch, mine = own?.hostedSearch;
  const none = Object.fromEntries(TIED.map(name => [name, undefined]));   // undefined: left out of the file
  const stopped = !!theirs?.on && !mine?.on;
  storage.saveSettings({...none, ...own?.settings, ...licenseOf(settings, own?.licenseKey),
    ...(theirs || mine ? {hostedSearch: mine?.on ? mine : {...theirs, on: false, deleteOwed: false, after: 0, copiedAt: '', hoursHeld: 0}} : {}),
    ...(stopped && settings.afterImport ? {afterImport: {...settings.afterImport, always: true}} : {})});
  for (const name of SECRETS) { storage.keepUnopened(name); storage.setSecret(name, own?.secrets[name] || ''); }   // one this computer cannot open would never be made again (lib/device-proof.js made)
}

/** At the first start after an import, before anything asks the site and after the file's own keys were taken in. -> 'file' (its number came with its key), 'same' (this computer's own file) or 'own' (this computer stays itself). */
export function settleInstall(storage) {
  let own = null;
  try { own = JSON.parse(storage.readText(OWN_FILE)); } catch { /* none was handed over */ }
  const settings = storage.settings(), number = settings.telemetryId || '', kept = settings.siteTokens?.ai;
  const same = !!number && own?.settings?.telemetryId === number;
  const brought = !!number && ((kept?.install === number && !!kept.value) || [TRIAL_KEY, SLOT].some(name => keyFor(storage.secret(name), number)));
  if (same) complete(storage, own); else if (!brought) replace(storage, own);
  return same ? 'same' : brought ? 'file' : 'own';
}
