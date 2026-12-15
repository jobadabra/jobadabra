// renderer/popup-events.js and lib/analytics.js usageEvent: every pop-up counted by its name, every press, one dismiss, and nothing a person could read travels.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {actionOf, createPopupEvents, popupId} from '../../../renderer/popup-events.js';
import {usageEvent} from '../../../lib/analytics.js';

// A <dialog> and its buttons as the hook sees them: closest(), matches(), dataset, classList.
const dialogOf = (attrs = {}) => ({open: false, isConnected: true, id: attrs.id || '', dataset: attrs.dataset || {}});
const buttonIn = (dialog, {id = '', action = '', value = '', classes = [], close = false} = {}) => ({
  id, value, dataset: action ? {action} : {}, classList: {contains: name => classes.includes(name)},
  closest: selector => (selector === 'button' ? 'self' : selector === 'dialog' ? dialog : null), matches: () => close,
});
const world = () => { const sent = []; let t = 0; const events = createPopupEvents({send: payload => sent.push(payload), now: () => t}); return {sent, events, tick: s => { t += s * 1000; }}; };
const press = (events, button) => events.pressed({closest: selector => (selector === 'button' ? button : null)});

test('shown, then each press by its name, then no dismiss; seconds open are whole', () => {
  const {sent, events, tick} = world(), dialog = dialogOf({id: 'emp-board-dialog'});
  events.opened(dialog); dialog.open = true;
  tick(4.4); press(events, buttonIn(dialog, {id: 'emp-board-go'}));
  tick(2); press(events, buttonIn(dialog, {classes: ['primary']}));
  dialog.open = false; events.closed(dialog);
  assert.deepEqual(sent.map(({how, action, secs}) => [how, action, secs]), [['shown', '', 0], ['button', 'emp-board-go', 4], ['button', 'primary', 6]]);
  assert.ok(sent.every(one => one.kind === 'popup' && one.popup === 'emp-board-dialog'));
});

test('closed with ×, Esc or a click outside: one dismiss', () => {
  const {sent, events, tick} = world(), dialog = dialogOf({dataset: {popup: 'delete-job'}});
  events.opened(dialog); dialog.open = true; tick(3);
  press(events, buttonIn(dialog, {close: true})); dialog.open = false; events.closed(dialog);
  const other = dialogOf({id: 'update-dialog'}); events.opened(other); other.open = true; tick(20); other.open = false; events.closed(other);   // Esc after 20 s
  assert.deepEqual(sent.filter(one => one.how === 'dismiss').map(({popup, action, secs}) => [popup, action, secs]), [['delete-job', 'close', 3], ['update-dialog', '', 20]]);
});

test('names come from the markup only: data-popup or id, data-action, id or value, else the button\'s role', () => {
  assert.equal(popupId(dialogOf({id: 'Some Title'})), 'unnamed');
  assert.equal(popupId(dialogOf({id: 'palette', dataset: {popup: 'own-x'}})), 'own-x');
  assert.equal(actionOf(buttonIn(null, {action: 'yes'})), 'yes');
  assert.equal(actionOf(buttonIn(null, {value: 'Not now, thanks', classes: ['secondary']})), 'secondary', 'a value with words is not a name');
  assert.equal(actionOf(buttonIn(null, {classes: ['danger-outline']})), 'danger-outline', 'a destructive button stays told apart (review of #4784)');
});

test('no free text reaches PostHog: a word on screen as a name, or any extra field, is dropped', () => {
  const ok = {kind: 'popup', popup: 'delete-job', how: 'button', action: 'yes', secs: 2};
  assert.deepEqual(usageEvent({...ok, title: 'Delete Night Nurse at Acme?', company: 'Acme'}), {name: 'popup', props: {popup: 'delete-job', how: 'button', action: 'yes', secs: 2}});
  for (const bad of [{popup: 'Delete Night Nurse?'}, {action: 'Not now'}, {how: 'typed'}, {secs: 9999}, {secs: 1.5}, {action: 'x'.repeat(41)}]) assert.equal(usageEvent({...ok, ...bad}), null, JSON.stringify(bad));
});

test('a pop-up taken out of the page while open counts as closed, once', () => {
  const {sent, events} = world(), dialog = dialogOf({id: 'ai-switch-guard'});
  events.opened(dialog); dialog.open = true;
  events.gone();
  dialog.isConnected = false; events.gone(); events.gone();
  assert.deepEqual(sent.map(one => one.how), ['shown', 'dismiss']);
});
