// Offline Use regression: a reported write can be rejected or overwritten by the employer form.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';

const code = fs.readFileSync(new URL('../../../../extension/page/propose.js', import.meta.url), 'utf8');
function form(retain, valid = true) {
  const input = {isConnected: true, type: 'number', value: '', dataset: {}, validity: {valid},
    getAttribute: () => null, hasAttribute: () => false, closest: () => null};
  const window = {
    __jobadabraRequired: {clean: value => value.trim()},
    __jobadabraReadBack: {answered: el => !!el.value},
    __jobadabraDescribeForm: async () => [{field: 'pay', label: 'Expected pay'}],
    __jobadabraExtensionFill: async ([{value}]) => { input.value = retain(value); return {filled: 1}; },
  };
  const document = {documentElement: {className: ''}, getElementById: () => input, querySelector: () => null};
  vm.runInNewContext(code, {window, document});
  return window.__jobadabraFillOne;
}

test('Use requires the requested value to survive on the actual valid control', async () => {
  assert.equal((await form(() => '')('Expected pay', '68000')).ok, false);
  assert.equal((await form(() => '86000')('Expected pay', '68000')).ok, false);
  assert.equal((await form(value => value, false)('Expected pay', '68000')).ok, false);
  assert.equal((await form(value => value)('Expected pay', '68000')).ok, true);
});
