// Real form reads and panel rows localize only private synthetic CAPTCHA identities, never employer labels or matcher payloads.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {catalogs} from '../../extension/locales.js';

const JSDOM = await loadJsdom();
const read = file => fs.readFileSync(new URL(`../../extension/${file}`, import.meta.url), 'utf8');
const canonical = 'Confirm you are not a robot';
const html = `<form><label for="employer">${canonical}</label><input id="employer" required>
  <div id="robot"><iframe title="Fictional robot check"></iframe><textarea name="g-recaptcha-response" hidden></textarea></div>
  <button type="submit">Submit</button></form>`;

test('synthetic CAPTCHA row uses the selected language while identical employer prose and canonical field objects stay unchanged', async () => {
  assert.ok(JSDOM, 'the existing jsdom dependency is required; never install during a task');
  const {window} = openPage(JSDOM, html), {document} = window;
  const forbidden = [], messages = [], flashes = [];
  let locale = 'en', change;
  try {
    window.fetch = () => {forbidden.push('network'); throw new Error('unexpected network');};
    document.querySelector('form').addEventListener('submit', event => {event.preventDefault(); forbidden.push('submit');});
    document.querySelector('iframe').addEventListener('click', () => forbidden.push('captcha interaction'));
    window.chrome = {runtime: {sendMessage: async message => {
      messages.push(message.type);
      if (message.type !== 'panelLocale') {forbidden.push('transport'); throw new Error('unexpected request');}
      return {locale, messages: catalogs[locale], english: catalogs.en};
    }}, storage: {onChanged: {addListener: fn => {change = fn;}}}};
    for (const file of ['i18n-format.js', 'panel-i18n.js', 'panel-form.js', 'panel-review-view.js']) window.eval(read(file));
    await window.__jobadabraPanelI18n.ready;
    const form = window.__jobadabraPanelForm;
    const fields = form.fields(), employer = fields.find(f => f.el.id === 'employer'), synthetic = fields.find(f => f.el.tagName === 'IFRAME');
    assert.equal(fields.length, 2); assert.ok(employer && synthetic);
    const before = fields.map(field => JSON.stringify({...field, el: field.el.tagName}));
    const keys = Reflect.ownKeys(synthetic);
    const root = document.createElement('div'); root.innerHTML = '<section class="left"><h4></h4><p class="knock"></p><div class="list"></div></section>';
    const view = window.__jobadabraPanelView({$: selector => root.querySelector(selector), KNOCKOUT: form.KNOCKOUT, AGREE: form.AGREE,
      flash: el => flashes.push(el), written: {review: () => forbidden.push('answer review')}});
    for (const chosen of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
      locale = chosen; change({extensionLanguage: {newValue: chosen}}, 'local');
      await new Promise(resolve => setImmediate(resolve));
      view.renderRemaining({pageMark: '', moved: false, shown: fields, state: {left: 2, busy: false, over: true}});
      const rows = root.querySelectorAll('.list .item');
      assert.equal(rows.length, 2);
      assert.equal(rows[0].children[1].textContent, canonical, 'employer lookalike stays byte-exact');
      assert.equal(rows[1].children[1].textContent, catalogs[chosen]['panel.syntheticCaptcha']);
      if (chosen !== 'en') assert.notEqual(rows[1].children[1].textContent, canonical);
      assert.equal(form.isSyntheticCaptcha(synthetic), true); assert.equal(form.isSyntheticCaptcha(employer), false);
      assert.equal(form.isSyntheticCaptcha({...synthetic}), false, 'a copied DTO has no private identity');
      assert.equal(synthetic.label, canonical); assert.equal(form.find(canonical, [synthetic]), synthetic);
      assert.equal(form.find(canonical, [employer]), employer);
      assert.deepEqual(fields.map(field => JSON.stringify({...field, el: field.el.tagName})), before);
      assert.deepEqual(Reflect.ownKeys(synthetic), keys);
      assert.equal(synthetic.required, true); assert.equal(synthetic.filled, false); assert.equal(synthetic.ai, false); assert.equal(synthetic.byUs, false);
      rows[0].onclick(); rows[1].onclick();
      assert.equal(flashes.at(-2), employer.el); assert.equal(flashes.at(-1), synthetic.el);
    }
    assert.equal(messages.length, 8, 'only display bundles are fetched');
    assert.deepEqual(forbidden, [], 'no fill, submit, captcha interaction or app request occurs');
  } finally { window.close(); }
});

test('fresh synthetic reads retain response-box readiness and private identity without adding payload keys', () => {
  assert.ok(JSDOM);
  for (const response of ['<textarea name="g-recaptcha-response" hidden></textarea>', '<textarea name="h-captcha-response" hidden></textarea>', '<input name="cf-turnstile-response" type="hidden">']) {
    const fixture = html.replace('<textarea name="g-recaptcha-response" hidden></textarea>', response);
    const {window} = openPage(JSDOM, fixture);
    try {
      window.eval(read('panel-form.js'));
      const form = window.__jobadabraPanelForm, before = form.fields().find(f => f.el.tagName === 'IFRAME');
      assert.equal(before.filled, false);
      window.document.querySelector('[name$="captcha-response"], [name="cf-turnstile-response"]').value = 'fictional-existing-widget-response';
      const after = form.fields().find(f => f.el.tagName === 'IFRAME');
      assert.equal(after.filled, true); assert.equal(after.required, true); assert.equal(after.label, canonical);
      assert.equal(after.el, before.el); assert.equal(form.isSyntheticCaptcha(after), true);
      assert.deepEqual(Reflect.ownKeys(after).sort(), ['ai', 'byUs', 'el', 'filled', 'label', 'required']);
      assert.equal(form.find(canonical, [after]), after);
    } finally { window.close(); }
  }
});

// A166 (owner, live on 0.9.89, 22 Dec 2026: a "Verify you are human" box above Submit was never listed, and the drawer said the form would send by itself):
// the check's own frame sits in a closed shadow root, so no iframe is found beside its response box; the box's visible container stands for it.
test('a site check whose frame is hidden in a closed shadow root is still a field the person must do', async () => {
  const page = `<form><input id="name" required><div id="check"><input type="hidden" name="cf-turnstile-response" value=""></div><button type="submit">Submit</button></form>`;
  const {window} = openPage(JSDOM, page), {document} = window;
  try {
    const shadow = document.getElementById('check').attachShadow({mode: 'closed'});
    shadow.innerHTML = '<iframe title="Fictional check"></iframe>';
    window.chrome = {runtime: {sendMessage: async () => ({locale: 'en', messages: catalogs.en, english: catalogs.en})}, storage: {onChanged: {addListener: () => {}}}};
    for (const file of ['i18n-format.js', 'panel-i18n.js', 'panel-form.js']) window.eval(read(file));
    const form = window.__jobadabraPanelForm, check = form.fields().find(form.isSyntheticCaptcha);
    assert.ok(check, 'the check is a field');
    assert.deepEqual([check.el.id, check.required, check.filled], ['check', true, false]);
    document.querySelector('input[name="cf-turnstile-response"]').value = 'token';
    assert.equal(form.fields().find(form.isSyntheticCaptcha).filled, true, 'done once the site wrote its answer');
    window.eval(read('page/review-payload.js'));
    const sent = window.__jobadabraReviewPayload({list: form.fields()}, [], {agree: /^$/, find: () => null});
    assert.deepEqual([sent.check, sent.missing.length], [false, 1], 'a done check is not open; the check is never a question');
    document.querySelector('input[name="cf-turnstile-response"]').value = '';
    const open = window.__jobadabraReviewPayload({list: form.fields()}, [], {agree: /^$/, find: () => null});
    assert.equal(open.check, true, 'an open check goes as the fixed flag');
    assert.equal(open.missing.length, 1, 'only the real question is asked');
    document.getElementById('check').remove();
    document.querySelector('form').insertAdjacentHTML('afterbegin', '<input type="hidden" name="cf-turnstile-response" value="">');
    assert.equal(form.fields().find(form.isSyntheticCaptcha), undefined, 'a response box loose in the form, with no check drawn, is no field');
  } finally { window.close(); }
});

// Owner live, 22 Dec 2026 (0.9.93): the drawer listed the check as question 4, "Confirm you are not a robot", with no check step. The next page of a tab injects the panel's files again into the same
// document: the panel (review.js) keeps the reader it first took, while its payload asks window.__jobadabraPanelForm, the new one, whether a row is the check.
test('a second injection of the reader still knows the check the first reader listed', () => {
  assert.ok(JSDOM);
  const {window} = openPage(JSDOM, html);
  try {
    window.eval(read('panel-form.js'));
    const {fields} = window.__jobadabraPanelForm;
    window.eval(read('panel-form.js'));
    const check = fields().find(f => f.el.tagName === 'IFRAME');
    assert.equal(window.__jobadabraPanelForm.isSyntheticCaptcha(check), true);
  } finally { window.close(); }
});

// Why (23 Dec 2026, A221; owner: "Yes, ignore the badge (Recommended)"): an invisible check's corner badge was listed as a check to solve, so a filled form could never be Ready.
const badge = '<iframe title="Fictional robot check"></iframe><textarea name="g-recaptcha-response" style="display:none"></textarea>';
test('only an invisible check\'s corner badge is no check: a visible widget, one in a pinned apply dialog and a pinned box that says or asks something all count', () => {
  const listed = body => {
    const {window} = openPage(JSDOM, `<form><label for="name">Name</label><input id="name" required></form>${body}`);
    try {
      for (const file of ['i18n-format.js', 'panel-i18n.js', 'panel-form.js']) window.eval(read(file));
      const form = window.__jobadabraPanelForm;
      return form.fields().filter(form.isSyntheticCaptcha).length;
    } finally { window.close(); }
  };
  assert.equal(listed(`<div style="position: fixed; right: -186px; bottom: 14px"><div></div><div></div>${badge}</div>`), 0, 'the corner badge');
  assert.equal(listed(`<div>${badge}</div>`), 1, 'a widget in the page');
  assert.equal(listed(`<div style="position: fixed"><input id="email"><div>${badge}</div></div>`), 1, 'in a pinned apply dialog');
  assert.equal(listed(`<div style="position: fixed"><div>${badge}</div><button>Continue</button></div>`), 1, 'a pinned box with a button');
  assert.equal(listed(`<div style="position: fixed"><p>Confirm you are a person</p><div>${badge}</div></div>`), 1, 'a pinned box with words');
});
