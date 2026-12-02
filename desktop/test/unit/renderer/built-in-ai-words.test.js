// Built-in AI (owner, 2 Dec 2026): one name on every plan, in the app's language; the card's line says what it costs on this plan.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setLocale, SUPPORTED_LOCALES} from '../../../i18n/index.js';
import {aiName, ai} from '../../../renderer/ai-name.js';
import {NAMES as mainNames} from '../../../lib/ai/names.js';
import {builtInText} from '../../../renderer/ai-engine-view.js';

test('Built-in AI is named in each language, never "Free AI", and the window and the main process agree', t => {
  t.after(() => setLocale('en'));
  const seen = new Set();
  for (const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    const name = aiName('free');
    assert.ok(name && !/free/i.test(name), `${locale}: ${name}`);
    if (locale !== 'en') assert.ok(!/built-in/i.test(name), `${locale} keeps the English "${name}"`);
    assert.equal(mainNames.free, name);
    assert.equal(ai('{AI:big}', 'free'), name);
    seen.add(name);
  }
  assert.equal(seen.size, SUPPORTED_LOCALES.length);
});

test('the Built-in AI card says "free during your trial" off Pro and "included in Pro" on Pro', () => {
  for (const plan of [undefined, 'free', 'trial']) {
    assert.match(builtInText(plan).short, /trial/i);
    assert.doesNotMatch(builtInText(plan).short, /Pro,|Included/);
  }
  assert.match(builtInText('pro').short, /^Included in Pro/);
  assert.match(builtInText('pro').text, /Included in Pro/);
  assert.doesNotMatch(builtInText('pro').text, /no cost|free/i);
  assert.equal(builtInText('pro').title, builtInText().title);
});

test('the Free plan card keeps its plan name; Built-in AI is only the engine (#4452 Gitar)', async () => {
  const {PLAN_CHOICES} = await import('../../../renderer/plan-view.js');
  const free = PLAN_CHOICES.find(each => each.id === 'free');
  assert.equal(free.title, 'Free');
  assert.notEqual(free.title, aiName('free'));
});
