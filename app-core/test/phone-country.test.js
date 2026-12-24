// The country menu beside a phone box takes the prefix of the number in the box, whatever a kit, an earlier fill or the site's preset says; only the person's own pick wins.
// Why (A301, 24 Dec 2026, seen live on 0.9.109, not sent): the kit's "Country" (where the person lives) was picked in the phone's menu, so a Romanian number stood under +41 and nobody could have called it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom(), skip = JSDOM ? false : 'jsdom is not installed here';
const NUMBER = '+40 721 555 012', profile = { phone: NUMBER };
// A menu that draws its choice as a chip beside its search box, as a hosted form's phone group does.
const menu = (id, shown = '') => `<div class="select__container"><label for="${id}">Country</label><div class="select__control">${shown ? `<div class="select__single-value">${shown}</div>` : ''}<input id="${id}" role="combobox" aria-expanded="false"></div></div>`;
const phone = (value = '') => `<label for="phone">Phone</label><input id="phone" type="tel" value="${value}">`;
const GROUP = (shown, value) => `<form><label for="mail">Email</label><input id="mail" type="email"><fieldset><legend>Phone</legend>${menu('cc', shown)}${phone(value)}</fieldset></form>`;
const kit = (field, value = 'Switzerland') => ({ field, value, question: 'Country', source: 'kit', use: 'fill', confidence: 'high' });

async function fill(html, answers, { kept = null } = {}, t) {
  const window = openPage(JSDOM, html, { url: 'https://forms.example.test/apply' });
  t.after(() => window.close());
  window.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  window.__jobadabraSuggest = { lostOnBlur: async () => [] };
  const result = await window.__jobadabraExtensionFill(answers, profile, kept ? { keptAnswers: kept } : null);
  assert.equal(result.error, undefined);
  const badge = (id) => window.document.getElementById(id).closest('.select__container').querySelector('.jobadabra-badge')?.textContent || '';
  return { window, result, badge, state: (id) => window.__jobadabraReadBack.stateOf(window.document.getElementById(id)) };
}

test('the kit says where the person lives: the phone\'s menu still takes the number\'s country', { skip }, async (t) => {
  const { window, badge, result } = await fill(GROUP(), [kit('cc')], {}, t);
  assert.match(badge('cc'), /Romania/);
  assert.equal(result.trace.find((row) => row.label === 'Country').source, 'your details (phone prefix)');
  assert.deepEqual({ ...window.__jobadabraPhone }, { field: 'phone', national: '721555012' });
});

test('the site preset another country: it is not an answer, and it is changed', { skip }, async (t) => {
  const { badge, state } = await fill(GROUP('+41'), [], {}, t);
  assert.match(badge('cc'), /Romania/);
  assert.equal(state('cc'), 'mismatch', 'never read as filled while it shows another code');
});

test('it already shows the number\'s code: nothing is pressed again', { skip }, async (t) => {
  const { badge, state } = await fill(GROUP('+40'), [kit('cc')], {}, t);
  assert.deepEqual([badge('cc'), state('cc')], ['', 'committed']);
});

test('a right country the site had already chosen counts as our answer, so the send check takes it, also on a restored form', { skip }, async (t) => {
  const own = ({ window }) => window.__jobadabraReadBack.ownPick(window.document.getElementById('cc'));
  assert.equal(own(await fill(GROUP('🇷🇴 +40'), [kit('cc')], {}, t)), true);
  assert.equal(own(await fill(GROUP('+40', NUMBER), [], { kept: [{ field: 'phone', label: 'Phone', value: NUMBER, mine: false }] }, t)), true);
  const button = (shown) => `<form><fieldset><legend>Phone</legend><div class="select__container"><button type="button" id="cc" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-label="Country">${shown}</button></div>${phone()}</fieldset></form>`;
  const drawn = await fill(button('RO (+40)'), [], {}, t);
  assert.deepEqual([own(drawn), drawn.badge('cc')], [true, ''], 'a menu drawn as a button');
  assert.equal(own(await fill(GROUP('+41'), [], {}, t)), false, 'another code is never ours');
});

test('a restored form keeps only the number: its country is still set', { skip }, async (t) => {
  const kept = [{ field: 'phone', label: 'Phone', value: '0721 555 012', mine: false }];
  assert.match((await fill(GROUP('+41'), [], { kept }, t)).badge('cc'), /Romania/);
});

test('a number of the person\'s own decides the country', { skip }, async (t) => {
  assert.equal((await fill(GROUP('+41'), [], { kept: [{ field: 'phone', label: 'Phone', value: '079 555 01 23', mine: true }] }, t)).badge('cc'), '', 'another number of theirs: the saved prefix says nothing of it');
  assert.match((await fill(GROUP('+41'), [], { kept: [{ field: 'phone', label: 'Phone', value: '+49 30 5550123', mine: true }] }, t)).badge('cc'), /Germany/, 'a number of theirs that names its code');
});

test('a kept country never outranks the number: the site\'s guess from the visitor\'s address is corrected, also when the kept copy calls it theirs', { skip }, async (t) => {
  const kept = [{ field: 'cc', label: 'Country', value: '+62', mine: true }, { field: 'phone', label: 'Phone', value: NUMBER, mine: true }];
  for (const [shown, note] of [['+62', 'the site guessed it again'], ['', 'an empty menu, the kept value comes first']]) {
    const { badge, state } = await fill(GROUP(shown), [], { kept }, t);
    assert.match(badge('cc'), /Romania/, note);
    assert.notEqual(state('cc'), 'committed');
  }
  // A menu that shows names only, labelled as the phone's, beside a number box in no named group.
  const names = `<form><label for="mail">Email</label><input id="mail"><div>${menu('cc', 'Indonesia').replace('>Country<', '>Phone country code<')}${phone(NUMBER)}</div></form>`;
  assert.match((await fill(names, [], { kept: [{ field: 'cc', label: 'Phone country code', value: 'Indonesia', mine: true }] }, t)).badge('cc'), /Romania/);
  const select = `<form><label for="mail">Email</label><input id="mail"><fieldset><legend>Phone</legend><label for="cc">Phone country code</label><select id="cc"><option>Indonesia</option><option>Romania</option><option>Switzerland</option></select>${phone(NUMBER)}</fieldset></form>`;
  assert.equal((await fill(select, [], { kept: [{ field: 'cc', label: 'Phone country code', value: 'Indonesia', mine: true }] }, t)).window.document.getElementById('cc').value, 'Romania');
});

test('the person presses another country on the page: that one stays', { skip }, async (t) => {
  const { window, badge } = await fill(GROUP('+40'), [], {}, t), box = window.document.getElementById('cc'), option = window.document.createElement('div');
  option.setAttribute('role', 'option'); option.textContent = 'Switzerland +41'; window.document.body.append(option);
  box.setAttribute('aria-expanded', 'true');
  const press = new window.MouseEvent('mousedown', { bubbles: true, composed: true }); press.__jpTrusted = true; option.dispatchEvent(press);
  box.setAttribute('aria-expanded', 'false'); option.remove();
  window.document.querySelector('.select__single-value').textContent = '+41';
  await window.__jobadabraExtensionFill([kit('cc', 'Romania')], profile, null);
  assert.deepEqual([badge('cc'), window.__jobadabraReadBack.stateOf(box)], ['', 'committed']);
});

test('a Country question that is not the phone\'s keeps its own answer', { skip }, async (t) => {
  const { badge } = await fill(`<form>${menu('home')}<label for="city">City</label><input id="city"><fieldset><legend>Phone</legend>${menu('cc')}${phone()}</fieldset></form>`, [kit('home')], {}, t);
  assert.deepEqual([/Switzerland/.test(badge('home')), /Romania/.test(badge('cc'))], [true, true]);
  const beside = await fill(`<form><label for="mail">Email</label><input id="mail"><div>${menu('home')}${phone()}</div></form>`, [kit('home')], {}, t);
  assert.match(beside.badge('home'), /Switzerland/, 'side by side only, no code seen and no phone group: it may be where they live');
});

test('a menu that turns out to list codes once picked is corrected before the fill ends', { skip }, async (t) => {
  const { window, badge } = await fill(`<form><label for="mail">Email</label><input id="mail"><div>${menu('cc')}${phone()}</div></form>`, [kit('cc')], {}, t);
  const control = window.document.querySelector('.select__control');
  window.document.querySelector('[data-jobadabra-armed]').__jobadabraDisarm();
  control.insertAdjacentHTML('afterbegin', '<div class="select__single-value">+41</div>');   // the kit's Switzerland was picked, and the menu shows a code
  window.HTMLElement.prototype.scrollIntoView = () => {};
  assert.equal((await window.__jobadabraNextCombo([]))?.label, 'Country');
  assert.match(badge('cc'), /Romania/);
  assert.deepEqual({ ...window.__jobadabraPhoneCheck() }, { country: 'other', number: 'match', corrected: true }, 'the log says it in code words, never the number');
});

test('the site sets the right country from the number we typed: confirmed as ours and never pressed', { skip }, async (t) => {
  const { window, badge } = await fill(GROUP(), [kit('cc')], {}, t);
  const box = window.document.getElementById('cc'), draw = (shown) => { window.document.querySelector('.select__single-value')?.remove(); window.document.querySelector('.select__control').insertAdjacentHTML('afterbegin', `<div class="select__single-value">${shown}</div>`); };
  draw('+41');
  assert.deepEqual([window.__jobadabraArmedCount(), window.__jobadabraReadBack.ownPick(box)], [1, false], 'another code: still to be picked');
  draw('+40');
  assert.deepEqual([window.__jobadabraArmedCount(), window.__jobadabraReadBack.ownPick(box), badge('cc')], [0, true, ''], 'nothing left to press, and the send check takes it');
  assert.equal(window.__jobadabraPhone, null, 'the number the site read is not typed again');
});

test('a list we opened, to pick or only to read it, is found and closed while it stands open; one the person opened is not ours', { skip }, async (t) => {
  const { window } = await fill(GROUP(), [kit('cc')], {}, t), box = window.document.getElementById('cc');
  window.__jobadabraPicking = false;
  box.setAttribute('aria-expanded', 'true');
  assert.equal(await window.__jobadabraLeftOpen(), null, 'not opened by us');
  box.setAttribute('data-jobadabra-menu-read', '1');
  const stuck = await window.__jobadabraLeftOpen();
  assert.deepEqual([stuck.label, stuck.closed, typeof stuck.x], ['Country', false, 'number'], 'where a real press closes it');
  box.addEventListener('blur', () => box.setAttribute('aria-expanded', 'false'));
  assert.equal((await window.__jobadabraLeftOpen()).closed, true, 'the cursor in and out is enough for most');
  assert.equal(await window.__jobadabraLeftOpen(), null);
});
