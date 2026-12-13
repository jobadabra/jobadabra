// What this install calls itself on the site, for e-mails: the profile ("Alex Example · DevOps Engineer · Geneva": the name, the first role searched for, the city) and the computer's own name.
// Why (13 Dec 2026, owner): "It could be a combination of Profile name … on Igor's MacBook": two profiles on one address must be told apart, in the question and at the foot of each e-mail. Sent only with an address
// (lib/notify-channel.js save and refreshLanguage, lib/email-join.js); the privacy page says so. Guard: test/unit/main/install-names.test.js.
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import {titlesOf} from './target-roles.js';

/** This computer's own name ("Alex's MacBook Pro"), as the person named it; the host name without ".local" elsewhere. */
export function computerName() {
  if (process.platform === 'darwin') { try { return execFileSync('scutil', ['--get', 'ComputerName'], {encoding: 'utf8', timeout: 2000}).trim(); } catch {} }
  return os.hostname().replace(/\.local$/, '');
}

const role = storage => { try { return titlesOf(JSON.parse(storage.readText('config/search.json') || '{}'))[0] || ''; } catch { return ''; } };

let details = async () => ({});
/** Hands in the reader of the person's contact details (lib/contact.js read), once at start (lib/notify-handlers.js): imported here it would be an import cycle through the store. */
export const readDetailsWith = reader => { details = reader; };

const HOUR = 60 * 60 * 1000, WAIT_MS = 2000, read = new WeakMap();   // the profile may live in Notion: read at most once an hour, not on every e-mail
/** {profile, computer} for this install; a part that cannot be read is left out. Never throws, and waits 2 s at most: saving an address never waits for Notion. A slower read is kept for the next call. */
export async function installNames(storage, {computer = computerName, now = Date.now(), waitMs = WAIT_MS} = {}) {
  const known = read.get(storage);
  if (known && now - known.at < HOUR) return known.names;
  const named = person => {
    const name = person.full_name || [person.first_name, person.last_name].filter(Boolean).join(' ');
    return {profile: [name, role(storage), String(person.location || '').split(',')[0].trim()].filter(Boolean).join(' · '), computer: computer()};
  };
  let timer;
  const slow = new Promise(resolve => { timer = setTimeout(() => resolve(null), waitMs); });
  const reading = details(storage).then(person => { const names = named(person || {}); read.set(storage, {at: now, names}); return names; }).catch(() => null);
  const names = await Promise.race([reading, slow]);
  clearTimeout(timer);
  return names || named({});
}
