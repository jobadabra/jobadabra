// What a handed-back form's row says in Ready to send (renderer/handed-words.js): "filled" only when its form was filled.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SUPPORTED_LOCALES, getLocale, setLocale} from '../../../i18n/index.js';
import {handedWords} from '../../../renderer/handed-words.js';

// Why (13 Dec 2026, live check): a job whose form was never found (no_form) said "its filled form waits for you".
test('in every language a row says its form is filled only when it was; else why nothing is filled', t => {
  const before = getLocale();
  t.after(() => setLocale(before));
  const said = {};
  for (const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    const filled = handedWords({reason: 'incomplete_or_uncertain', readyAt: 1000}), found = ['no_form', 'posting_gone', 'captcha_preflight', 'sign_in_required'].map(reason => handedWords({reason}));
    for (const words of [filled, ...found]) assert.ok(words && !/pages|helper|\./.test(words), `${locale}: ${words}`);
    assert.equal(new Set([filled, ...found]).size, 5, `${locale}: five different words`);
    for (const reason of ['incomplete_or_uncertain', 'captcha_runtime', 'server_needs_you']) assert.equal(handedWords({reason}), filled, `${reason}: judged with its form on the page`);   // words-ok: our own hand-off reason ids
    assert.equal(handedWords({reason: 'stopped', readyAt: 1000}), filled);
    assert.equal(handedWords({reason: 'stopped'}), '', 'stopped before anything was judged: nothing is claimed');
    assert.equal(handedWords({reason: 'no_form', readyAt: 1000}), found[0], 'the reason wins');
    said[locale] = found[0];
  }
  assert.equal(new Set(Object.values(said)).size, SUPPORTED_LOCALES.length);
  setLocale('en');
  assert.equal(handedWords({reason: 'no_form'}), 'no form found');
});

// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost"; 27's report: eight rows said "its filled form waits for you" after a restart had closed every form).
test('a run handed over for a quit or an update says its form was closed, in every language, even when it had been filled', t => {
  const before = getLocale();
  t.after(() => setLocale(before));
  for (const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    const waits = handedWords({reason: 'stopped', readyAt: 1000});
    for (const reason of ['app_closed', 'app_updated']) {   // words-ok: our own hand-off reason ids
      const words = handedWords({reason, readyAt: 1000});
      assert.ok(words && words !== waits && !/pages|helper/.test(words), `${locale} ${reason}: ${words}`);
    }
  }
  setLocale('en');
  assert.equal(handedWords({reason: 'app_closed', readyAt: 1000}), 'its form was closed');
});
