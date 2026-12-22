// The values beside an application's recorded answers (renderer/pages/session-form-values.js, A68): matched by the field's label, in order for two fields of one label, null ("Not recorded") for the rest.
import assert from 'node:assert/strict';
import {test} from 'node:test';

globalThis.window ||= {pilot: {}};
globalThis.document ||= {documentElement: {}, getElementById: () => null};
const {valueFinder} = await import('../../../renderer/pages/session-form-values.js');

test('each recorded answer finds its own value', () => {
  const valueFor = valueFinder([{label: 'Email', value: 'alex@example.com'}, {label: 'Link', value: 'one'}, {label: 'Link', value: 'two'}, {label: 'Why us?', value: null}]);
  assert.deepEqual(['Email', 'Link', 'Link', 'Why us?', 'Phone'].map(label => valueFor(label).value), ['alex@example.com', 'one', 'two', null, null]);
});
