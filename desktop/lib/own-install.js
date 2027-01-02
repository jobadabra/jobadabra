// What belongs to this one computer at our site: its install number, the keys the site gave that number, and the secret it made for itself (lib/device-secret.js).
// An export without keys and the weekly backup leave the keys out (exportTo in lib/reset.js), and an import never makes a computer into another one:
//  - the file brings the number's key and secret in a way that opens (made with keys, or opened where it was made, whose sealed keys open): the number stays, as before. A key that merely stands in an older file's settings
//    proves nothing: that file's secret opens only on the computer that made it, and our site refuses the number without it. For that the export carries the site's keys once more,
//    sealed and naming the machine (SEALED): an own-AI person's key is in the settings only, and after a reset nothing else could bring it back (review of #5547, 31 Dec 2026);
//    What our servers do for that number may have changed since the file was made: its Always on answer is set aside and our site is asked first (lib/hosted-search.js askAfterImport);
//  - the same computer: it keeps its number, and what the file left out is put back, its own Always on answer included;
//  - another computer: it keeps ITS number and keys, and joins the account with a mailed code like any new one. Always on is then off here, and Focus says so (renderer/after-import-model.js).
// Why the number cannot stay without its key: the site gives a number its AI key once (jobadabra-web shared/first-key.js), so the computer would have no Built-in AI and no Always on for good.
// Invariants: the running app hands this computer's own over in OWN_FILE (plain, readable by this user only: on Windows what sealed it does not outlive the swap), read once at the next start and deleted, never exported.
// Guard: test/guards/data/own-install.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import {FREE_BASE, REPO_KEY, TRIAL_KEY} from './ai-free.js';
import {installToken} from './install-token.js';
import {DEVICE_SECRET} from './device-secret.js';
import {machineId} from './store-writer.js';

export const OWN_FILE = 'own-install.json', PHONES_FILE = 'phone-link.sealed', SEALED = 'siteTokensSealed';   // PHONES_FILE: lib/phone-link.js, the iPhones this computer allowed
const TOKENS = ['siteTokens', 'siteTokenWait', 'reportToken', 'recipesToken'];
const TIED = ['telemetryId', ...TOKENS, 'deviceProof', 'plan', 'trialServer', 'ownNumber'];   // what the site gave, or said about, one number
// The address our site keeps for that number. Left as it was, the app would take it for saved and never send it, so a new computer got no code and no mail (lib/notify-channel.js save).
const ADDRESS = ['notifyEmail', 'notifyEmailAt', 'notifyJoin', 'emailConsent'];
// What this computer last said about what our servers do for it. On the same computer a file's older answer never wins: Always on would look off while it runs, or a delete long done would be asked again.
// So does the open question which account it is on (lib/account-move.js): another computer's would hold this one's uploads back.
const ANSWERS = ['hostedSearch', 'phoneTelegram', 'cloudConsent', 'heldCopy', 'alwaysOnGmail', 'accountCheck', 'accountMoved', 'accountLeft'];
const SECRETS = [TRIAL_KEY, REPO_KEY, DEVICE_SECRET], SLOT = 'ANTHROPIC_API_KEY';
const pick = (from, names) => Object.fromEntries(names.filter(name => from[name] !== undefined).map(name => [name, from[name]]));
const keyFor = (key, install) => String(key || '').startsWith(`JPF1.${install}.`);

/** Pure: settings as an export without keys and the backup hold them. A Pro key the person was given is theirs, not this computer's: it stays (nobody without an account e-mail could get it back). */
export const withoutOwnKeys = (settings, sealed = '') => ({...Object.fromEntries(Object.entries(settings).filter(([name]) => name !== SEALED && !TOKENS.includes(name))), ...(sealed ? {[SEALED]: sealed} : {})});

/** The site's keys for this number as an export without keys carries them: only this computer, on this machine, opens them. -> text, or '' when there is none or nothing to seal with. */
export function sealOwnKeys(storage, {machine = machineId} = {}) {
  const settings = storage.settings(), here = machine();
  if (!here || !storage.sealIsReal() || !settings.telemetryId || !settings.siteTokens?.ai) return '';
  try { return storage.seal(JSON.stringify({machine: here, install: settings.telemetryId, tokens: pick(settings, TOKENS)})); } catch { return ''; }
}

// Takes the sealed keys back where they were sealed (-> whether it did), and drops them from the settings. Both must hold: the seal opens, and it names this machine (a seal without a keyring opens on any Linux computer).
function unsealOwnKeys(storage, machine) {
  const settings = storage.settings(), sealed = settings[SEALED];
  if (!sealed) return false;
  let kept = null;
  try { kept = JSON.parse(storage.unseal(sealed)); } catch { /* sealed on another computer */ }
  const ours = !!kept?.machine && kept.machine === machine() && kept.install === settings.telemetryId;
  storage.saveSettings({[SEALED]: undefined, ...(ours ? pick(kept.tokens, TOKENS.filter(name => settings[name] === undefined)) : {})});
  return ours;
}

// The iPhones this computer allowed, for its next start: opened, since on Windows what sealed them does not outlive the swap; as they are when they cannot be opened now.
function phonesOf(storage) {
  const sealed = storage.readText(PHONES_FILE);
  if (!sealed) return null;
  try { return {text: storage.unseal(sealed)}; } catch { return {sealed}; }
}

// A list of phones belongs to one number and opens on one computer: this computer's own stays, one that came with its number stays where it opens, any other would block the phone screen for good (lib/phone-link.js read).
function keepPhones(storage, own, whose) {
  const mine = whose === 'file' ? null : own?.phones, came = whose === 'file' && phonesOf(storage);
  if (mine) storage.writeText(PHONES_FILE, mine.sealed || storage.seal(mine.text));
  else if (!came?.text) fs.rmSync(storage.path(PHONES_FILE), {force: true});
}

/** What this computer takes through an import: {settings, answers, licenseKey, phones, secrets}. Read while the app runs, so its secrets can be opened. */
export function ownInstall(storage) {
  const settings = storage.settings(), secrets = pick(Object.fromEntries(SECRETS.map(name => [name, storage.secret(name) || undefined])), SECRETS), slot = storage.secret(SLOT);
  if (!secrets[TRIAL_KEY] && /^JPF1\./.test(slot || '')) secrets[TRIAL_KEY] = slot;
  return {settings: pick(settings, [...TIED, ...ADDRESS]), answers: pick(settings, ANSWERS), licenseKey: settings.license?.key || '', phones: phonesOf(storage), secrets};
}

const licenseOf = (settings, key) => (key && !settings.license?.key ? {license: {...settings.license, key}} : {});

// The same computer: what the file left out is put back, and its own answers win whole, also where it has none. One exception, the Gmail switch: where this computer has no answer, the file's stays.
function complete(storage, own) {
  const settings = storage.settings();
  storage.saveSettings({...pick(own.settings, TIED.filter(name => settings[name] === undefined)), ...licenseOf(settings, own.licenseKey), ...Object.fromEntries(ANSWERS.map(name => [name, name === 'alwaysOnGmail' && own.answers?.[name] === undefined ? settings[name] : own.answers?.[name]]))});   // undefined: left out of the file. The Gmail switch alone keeps the file's answer where this computer never set it: an import never turns an off one back on
  for (const [name, value] of Object.entries(own.secrets)) if (!storage.secret(name)) { storage.keepUnopened(name); storage.setSecret(name, value); }
}

// Another computer: everything tied to the file's number goes, this computer's own takes its place (nothing yet on a new one: it gets a number like any new computer).
function replace(storage, own) {
  const settings = storage.settings(), theirs = settings.hostedSearch, mine = own?.answers?.hostedSearch;
  const none = Object.fromEntries([...TIED, ...ADDRESS.filter(name => name !== 'emailConsent')].map(name => [name, undefined]));   // undefined: left out of the file. The yes to e-mail is the person's: it stays unless this computer has its own answer
  const stopped = !!theirs?.on && !mine?.on && !mine?.deleteOwed;
  // Reading Gmail from our servers is on until switched off (lib/hosted-gmail.js): off here or off in the file is off.
  const noGmail = [settings, own?.answers].some(from => from?.alwaysOnGmail?.on === false) ? {alwaysOnGmail: {...own?.answers?.alwaysOnGmail, on: false}} : {};
  // A yes to our servers was given for one computer, and our site keeps it for that number: the file's never counts here.
  storage.saveSettings({...none, ...Object.fromEntries(ANSWERS.filter(name => name !== 'hostedSearch').map(name => [name, own?.answers?.[name]])), ...noGmail, ...own?.settings, ...licenseOf(settings, own?.licenseKey),
    ...(theirs || mine ? {hostedSearch: {...theirs, on: false, deleteOwed: false, deletedAt: '', after: 0, copiedAt: '', hoursHeld: 0, ask: undefined, ...mine, email: mine?.email || theirs?.email || ''}} : {}),
    ...(stopped && settings.afterImport ? {afterImport: {...settings.afterImport, always: true}} : {})});
  if (/^JPF1\./.test(storage.secret(SLOT) || '') && !keyFor(storage.secret(SLOT), own?.settings?.telemetryId)) storage.setSecret(SLOT, '');   // older files keep the site's key for their number here; where the seal is worth nothing it opens anywhere
  for (const name of SECRETS) { storage.keepUnopened(name); storage.setSecret(name, own?.secrets[name] || ''); }   // one this computer cannot open would never be made again (lib/device-proof.js made)
}

// What our site holds or does under this computer's number, as far as this computer knows. While any of it stands the number stays: Always on could no longer be turned off from here, a paired phone or the
// kept copy would be left behind, and two computers on one number share its Send locks (jobadabra-web api/ready-lock.js), which is what stops one application going out twice.
const heldThere = storage => {
  const {hostedSearch, cloudConsent, heldCopy, phoneTelegram, storeConsent, cloudRuns, store, serverMove} = storage.settings();
  return !!(hostedSearch?.on || hostedSearch?.ask || hostedSearch?.deleteOwed || cloudConsent || heldCopy || phoneTelegram || storeConsent?.yes || cloudRuns?.entries?.length
    || store === 'server' || (serverMove && serverMove.state !== 'done') || storage.readText(PHONES_FILE));
};

/** Our site refused this computer's secret: its number is another computer's (set up from a copy of it, #5516), so it takes its own, as `replace` above. Once only, and not while anything is held for the old number
 * (heldThere): a computer whose account has moved to our database joins by a mailed code. The new number's key is fetched first: without one nothing is touched. -> whether it took its own. */
export async function takeOwnNumber(storage, {fetcher = globalThis.fetch} = {}) {
  const stays = () => storage.settings().ownNumber !== undefined || heldThere(storage);
  if (stays()) return false;
  const install = crypto.randomUUID(), token = await installToken(storage, install, 'ai', {base: FREE_BASE.replace(/\/api\/ai$/, ''), fetcher});
  if (!token || stays()) return false;   // asked again: the fetch took time
  const usedFree = /^JPF1\./.test(storage.secret(SLOT) || '');
  replace(storage, null);
  storage.saveSettings({telemetryId: install, ownNumber: true});   // ownNumber: Focus says so; false once hidden (renderer/pages/after-import.js), and either way never a second number
  storage.setSecret(TRIAL_KEY, `JPF1.${install}.${token}`);
  if (usedFree) storage.setSecret(SLOT, `JPF1.${install}.${token}`);
  return true;
}

/** At the first start after an import, before anything asks the site and after the file's own keys were taken in. `keys`: they came in plain, the person ticked that; `opened`: a secret sealed in the file opened here. -> 'file' (its number came with its key), 'same' (this computer's own file) or 'own' (this computer stays itself). */
export function settleInstall(storage, {machine = machineId, keys = false, opened = false} = {}) {
  const ours = unsealOwnKeys(storage, machine), real = storage.sealIsReal();
  let own = null;
  try { own = JSON.parse(storage.readText(OWN_FILE)); } catch { /* none was handed over */ }
  const settings = storage.settings(), number = settings.telemetryId || '', kept = settings.siteTokens?.ai;
  const same = !!number && own?.settings?.telemetryId === number;
  const inSettings = kept?.install === number && !!kept.value && (ours || keys || (real && opened)), inSecrets = (keys || real) && [TRIAL_KEY, SLOT].some(name => keyFor(storage.secret(name), number));
  const shut = !storage.secret(DEVICE_SECRET) && storage.unreadableSecrets().includes(DEVICE_SECRET);   // the number is registered with a secret this computer does not have
  const whose = same ? 'same' : number && !shut && (inSettings || inSecrets) ? 'file' : 'own';
  if (whose === 'same') complete(storage, own);
  else if (whose === 'own') replace(storage, own);
  else storage.saveSettings({hostedSearch: {...settings.hostedSearch, on: false, deleteOwed: false, ask: {owed: !!settings.hostedSearch?.deleteOwed}}});
  keepPhones(storage, own, whose);
  return whose;
}
