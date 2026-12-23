// Notification Settings catalogs keep source English fallback, six real translations and explicit Windows device variants.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SUPPORTED_LOCALES} from '../../../i18n/index.js';
const catalogs = Object.fromEntries(await Promise.all(SUPPORTED_LOCALES.map(async locale => [locale, (await import(`../../../i18n/catalogs/notification-notices/${locale}.js`)).default])));

test('six translated catalogs align all Settings notices without duplicating canonical English', () => {
  const keys = Object.keys(catalogs.de).sort();
  // Every delivery line deliveryText() can ask for, each with its Mac and PC wording. Named, not counted: a count went red on main when two lines were added to all catalogues (#5337).
  const delivery = ['where', 'whereAlways', 'whereDaily'];
  for (const when of delivery) for (const device of ['Mac', 'Pc']) assert.ok(keys.includes(when + device), when + device);
  assert.deepEqual(Object.keys(catalogs.en).sort(), keys);
  assert.ok(Object.values(catalogs.en).every(value => value === null), 'English explicitly inherits canonical diagnostics without duplicating templates');
  for (const locale of SUPPORTED_LOCALES.filter(locale => locale !== 'en')) {
    assert.deepEqual(Object.keys(catalogs[locale]).sort(), keys, locale);
    for (const key of keys) { assert.equal(typeof catalogs[locale][key], 'string'); assert.doesNotMatch(catalogs[locale][key], /\{[A-Za-z]/); }
    for (const when of delivery) {
      assert.notEqual(catalogs[locale][`${when}Pc`], catalogs[locale][`${when}Mac`], `${locale} ${when}`);
      assert.doesNotMatch(catalogs[locale][`${when}Pc`], /Mac/, `${locale} ${when}`);
    }
  }
});
