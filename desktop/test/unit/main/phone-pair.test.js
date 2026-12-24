// Guard: privacy, safety — without it a phone or a server in the middle could be allowed with keys that are not the ones on the person's own iPhone, and open their job lists.
// Every key and byte here is made up; the phone is a stand-in with the same steps as jobadabra-phone lib/pair.mjs.
import assert from 'node:assert/strict';
import {createDecipheriv, createECDH, createHash, createHmac, hkdfSync, randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {checked, codeText, lockFor, newHello, newSecret} from '../../../lib/phone-pair.js';

const hash = (...parts) => createHash('sha256').update(Buffer.concat(parts.map(part => Buffer.from(part)))).digest();
function phone(secret, hello) {
  const agree = createECDH('prime256v1'), sign = createECDH('prime256v1'), shown = Buffer.concat([agree.generateKeys(), sign.generateKeys(), randomBytes(32)]);
  const proof = createHmac('sha256', Buffer.from(secret, 'base64url')).update('jobadabra proof 1').update(Buffer.from(hello, 'base64')).update(shown).digest();
  return {agree, shown, pledge: hash('jobadabra pledge 1', shown).toString('base64'), keys: Buffer.concat([shown, proof]).toString('base64')};
}
function open(lock, {agree, hello, id, name, secret}) {
  const about = Buffer.from(`jobadabra lock 1 ${id} ${name}`), all = Buffer.from(lock, 'base64'), key = Buffer.from(hkdfSync('sha256', agree.computeSecret(hello, 'base64'), Buffer.from(secret, 'base64url'), about, 32));
  const cipher = createDecipheriv('aes-256-gcm', key, all.subarray(0, 12)).setAAD(about).setAuthTag(all.subarray(-16));
  return Buffer.concat([cipher.update(all.subarray(12, -16)), cipher.final()]);
}

test('the phone that scanned the code is taken, with a number of six digits', () => {
  const secret = newSecret(), {hello} = newHello(), one = phone(secret, hello), got = checked({...one, hello, secret});
  assert.match(got.number, /^\d{3} \d{3}$/);
  assert.equal(got.agree, one.agree.getPublicKey('base64'));
  assert.match(codeText(newSecret(), secret), /^jobadabra-form:\/\/connect#[\w-]{43}\.[\w-]{43}$/);
});
test('keys that changed after the pledge, another code\'s secret, or a key swapped on the way are refused', () => {
  const secret = newSecret(), {hello} = newHello(), one = phone(secret, hello), other = phone(secret, hello);
  assert.equal(checked({...one, pledge: other.pledge, hello, secret}), null, 'the pledge');
  assert.equal(checked({...one, hello, secret: newSecret()}), null, 'the secret');
  assert.equal(checked({...one, hello: newHello().hello, secret}), null, 'the phone was shown another computer key');
  for (const keys of ['', 'eA==', null, `${one.keys.slice(0, -8)}`]) assert.equal(checked({...one, keys, hello, secret}), null);
});
test('without the code\'s secret (the e-mail link) a swapped key still gives two different numbers', () => {
  const real = newHello(), swapped = newHello(), one = phone(newSecret(), swapped.hello);
  assert.notEqual(checked({...one, hello: real.hello, secret: ''}).number, checked({...one, hello: swapped.hello, secret: ''}).number);
});
test('only the allowed phone opens the copy\'s key, and only under its own name', () => {
  const secret = newSecret(), {hello, priv} = newHello(), one = phone(secret, hello), other = phone(secret, hello), copyKey = randomBytes(32), {agree} = checked({...one, hello, secret});
  const lock = lockFor({id: 'phone-1', name: 'key-0001', copyKey, priv, agree, secret}), about = {hello, secret, id: 'phone-1', name: 'key-0001'};
  assert.deepEqual(open(lock, {...about, agree: one.agree}), copyKey);
  assert.throws(() => open(lock, {...about, agree: other.agree}));
  assert.throws(() => open(lock, {...about, agree: one.agree, name: 'key-0002'}));
  assert.throws(() => open(lock, {...about, agree: one.agree, id: 'phone-2'}));
  assert.throws(() => open(lock, {...about, agree: one.agree, secret: newSecret()}));
});
test('every request has its own keys', () => assert.notEqual(newHello().hello, newHello().hello));
// The same made-up bytes and the same three values as jobadabra-phone test/connect.test.mjs: change both or neither.
test('the made-up pair both apps are checked with gives the same number', () => {
  const shown = Buffer.from(Array.from({length: 162}, (_, at) => at)), hello = Buffer.from(Array.from({length: 65}, (_, at) => (at ? 200 - at : 4))), secret = Buffer.alloc(32, 9).toString('base64url');
  shown[0] = 4; shown[65] = 4;   // both apps' keys begin so
  const pledge = hash('jobadabra pledge 1', shown).toString('base64'), proof = createHmac('sha256', Buffer.alloc(32, 9)).update('jobadabra proof 1').update(hello).update(shown).digest();
  assert.deepEqual([pledge, checked({pledge, keys: Buffer.concat([shown, proof]).toString('base64'), hello: hello.toString('base64'), secret}).number], ['KDfoNln9btM9lDYPWBUNxawi8uXou5EW3tC2DTYbqCA=', '545 297']);
});
