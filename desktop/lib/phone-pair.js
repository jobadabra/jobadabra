// The computer's side of connecting an iPhone (jobadabra-phone): the code, the six digits both screens show, and the lock only that phone can open. Pure but for randomness; the calls to our site are not here.
// The phone's side, byte for byte: jobadabra-phone lib/pair.mjs and modules/phone-keys. The steps and why the number is safe: jobadabra-web docs/superpowers/specs/2026-12-24-phone-copy-design.md.
// Invariants: a new pair of keys for EVERY request (a kept one would let our site try numbers until two agree); no number is shown, and no key is locked, before `checked` has said yes.
// Guard: test/unit/main/phone-pair.test.js.
import {createCipheriv, createECDH, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual} from 'node:crypto';

const CURVE = 'prime256v1', POINT = 65, SHOWN = 2 * POINT + 32, PROOF = 32;
const sha256 = (...parts) => createHash('sha256').update(Buffer.concat(parts.map(part => Buffer.from(part)))).digest();
const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);

/** -> a new secret for one code, 32 random bytes as text: the half our site never sees, only ever on this screen and in the phone's camera. */
export const newSecret = () => randomBytes(32).toString('base64url');
/** -> the text drawn as the QR code: the site's one-time `link` and the `secret`. */
export const codeText = (link, secret) => `jobadabra-form://connect#${link}.${secret}`;

/** The computer's keys for one request -> {hello: what the site passes on, priv: kept here, to lock later keys for this phone}. */
export function newHello() {
  const pair = createECDH(CURVE), hello = pair.generateKeys('base64');
  return {hello, priv: pair.getPrivateKey('base64')};
}

/**
 * What the phone sent, checked against its pledge and the QR code's secret (`secret` empty: it came by the e-mail link, where the number is the only check).
 * -> {number: '482 913', agree, sign} (its two public keys, base64) or null: somebody else's keys, so nothing is shown and nothing can be allowed.
 */
export function checked({pledge, keys, hello, secret}) {
  const all = Buffer.from(String(keys || ''), 'base64'), shown = all.subarray(0, SHOWN), ours = Buffer.from(hello, 'base64');
  if (all.length !== SHOWN + PROOF || shown[0] !== 4 || shown[POINT] !== 4) return null;
  if (!same(sha256('jobadabra pledge 1', shown), Buffer.from(String(pledge || ''), 'base64'))) return null;
  if (secret && !same(createHmac('sha256', Buffer.from(secret, 'base64url')).update('jobadabra proof 1').update(ours).update(shown).digest(), all.subarray(SHOWN))) return null;
  const digits = String(sha256('jobadabra number 1', ours, shown).readUInt32BE(0) % 1e6).padStart(6, '0');
  return {number: `${digits.slice(0, 3)} ${digits.slice(3)}`, agree: shown.subarray(0, POINT).toString('base64'), sign: shown.subarray(POINT, 2 * POINT).toString('base64')};
}

/** The copy's key (32 bytes), locked for one phone: another phone, or the same phone told another key's name, cannot open it. `secret`: of the code it scanned, for its first lock only: that proves this computer's key to the phone, and later locks rest on the key. */
export function lockFor({id, name, copyKey, priv, agree, secret = ''}) {
  const pair = createECDH(CURVE), about = Buffer.from(`jobadabra lock 1 ${id} ${name}`), iv = randomBytes(12);
  pair.setPrivateKey(priv, 'base64');
  const key = Buffer.from(hkdfSync('sha256', pair.computeSecret(agree, 'base64'), Buffer.from(secret, 'base64url'), about, 32));
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(about);
  return Buffer.concat([iv, cipher.update(copyKey), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
