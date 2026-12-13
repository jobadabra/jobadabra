// The one page save bar (renderer/save-bar.js; owner, 18 Oct 2026, UI redesign D2): counts drafts across tabs and names them, dots on those tabs, Discard all
// asks when drafts sit on more than one tab, a failed check saves nothing and names tab + field, a part-way failure keeps the failed drafts, leaving asks.
import '../../../i18n/screens-helpers.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {pageSaveBar, scopeText, countText, anyUnsaved} = await import('../../../renderer/save-bar.js');
const {el} = await import('../../../renderer/components.js');
const {bindSettingToast} = await import('../../../renderer/setting-save.js');

const TABS = {details: 'Your details', experience: 'Experience', answers: 'Application answers'};
function setup() {
  const host = el('div'), buttons = Object.fromEntries(Object.keys(TABS).map(key => [key, el('button')]));
  const opened = [];
  const bar = pageSaveBar({host, tabs: TABS, tabButton: key => buttons[key], openTab: key => opened.push(key), words: 'Used from the next form.', target: {view: 'strategy'}});
  // A card's drafts: a Map of field → value; save() clears them unless told to fail.
  const card = (id, tab, label, {fail = '', invalid = null} = {}) => {
    const drafts = new Map();
    const source = {id, tab, label, count: () => drafts.size, discard: () => drafts.clear(), revealed: [],
      reveal: field => source.revealed.push(field),
      validate: invalid ? () => ({ok: false, ...invalid}) : undefined,
      save: async () => { if (fail) return {ok: false, error: fail}; drafts.clear(); return {ok: true}; }};
    const handle = bar.register(source);
    return {source, edit: (field, value) => { drafts.set(field, value); handle.changed(); }};
  };
  return {host, bar, buttons, opened, card, title: () => bar.node.querySelector('.save-bar-title').textContent, note: () => bar.node.querySelector('.message').textContent};
}

test('scope and count words', () => {
  assert.equal(scopeText(['Your details']), 'Your details');
  assert.equal(scopeText(['Your details', 'Experience']), 'Your details and Experience');
  assert.equal(scopeText(['CV', 'Your details', 'Experience', 'CV']), 'CV, Your details and Experience');
  assert.equal(countText(1), '1 unsaved change');
  assert.equal(countText(3), '3 unsaved changes');
});

test('the bar hides with no drafts; with drafts it names every tab and dots them; its buttons say "all"', () => {
  const {bar, buttons, card, title} = setup();
  assert.equal(bar.node.hidden, true);
  const contact = card('contact', 'details', 'Contact'), summary = card('summary', 'experience', 'Summary');
  contact.edit('email', 'a@b.c'); contact.edit('phone', '1'); summary.edit('text', 'x');
  assert.equal(bar.node.hidden, false);
  assert.equal(title(), '3 unsaved changes in Your details and Experience');
  assert.equal(buttons.details.classList.contains('has-drafts'), true);
  assert.equal(buttons.experience.classList.contains('has-drafts'), true);
  assert.equal(buttons.answers.classList.contains('has-drafts'), false);
  assert.deepEqual(bar.node.querySelectorAll('button').map(node => node.textContent), ['Discard all', 'Save all changes']);
  assert.equal(anyUnsaved(), true, 'the window close guard sees the drafts');
});

test('Save all saves every tab, then says Saved and clears the dots', async () => {
  const {bar, buttons, card, note} = setup();
  card('contact', 'details', 'Contact').edit('email', 'a@b.c');
  card('summary', 'experience', 'Summary').edit('text', 'x');
  const result = await bar.saveAll();
  assert.equal(result.ok, true);
  assert.equal(bar.count(), 0);
  assert.equal(note(), 'Saved ✓');
  assert.equal(buttons.details.classList.contains('has-drafts'), false);
});

test('while "Saved ✓" shows, the bar title no longer says anything is unsaved (#3225, owner scenario: Strategy → Save)', async () => {
  const {bar, card, note, title} = setup();
  card('salary', 'details', 'Strategy').edit('minSalary', '140000');
  assert.equal(title(), '1 unsaved change in Your details');
  await bar.saveAll();
  assert.equal(note(), 'Saved ✓');
  assert.equal(bar.node.hidden, false, 'the bar is still shown for the "Saved" moment');
  assert.equal(title(), '', 'no "unsaved change" text next to "Saved ✓"');
});

test('a failed check saves nothing, keeps every draft and names the tab and field', async () => {
  const {bar, opened, card, note} = setup();
  const contact = card('contact', 'details', 'Contact', {invalid: {field: 'Email', error: 'not an e-mail address'}});
  const summary = card('summary', 'experience', 'Summary');
  contact.edit('email', 'nope'); summary.edit('text', 'x');
  const result = await bar.saveAll();
  assert.equal(result.ok, false);
  assert.equal(bar.count(), 2, 'no draft is lost');
  assert.match(note(), /^Nothing saved\. Your details · Contact · Email: not an e-mail address$/);
  assert.deepEqual(opened, ['details']);
  assert.deepEqual(contact.source.revealed, ['Email']);
});

test('a save that fails part-way keeps the failed drafts, names them and never says Saved', async () => {
  const {bar, card, note, title} = setup();
  card('contact', 'details', 'Contact').edit('email', 'a@b.c');
  card('summary', 'experience', 'Summary', {fail: 'Notion is busy'}).edit('text', 'x');
  const result = await bar.saveAll();
  assert.equal(result.ok, false);
  assert.deepEqual(result.failed.map(item => item.id), ['summary']);
  assert.equal(bar.count(), 1);
  assert.equal(title(), '1 unsaved change in Experience');
  assert.match(note(), /Experience · Summary: Notion is busy \(the other change was saved\)/);
  assert.doesNotMatch(note(), /Saved ✓/);
});

test('Discard all asks first when drafts sit on more than one tab; one tab discards at once', () => {
  const {bar, card} = setup();
  const asked = [];
  globalThis.confirm = text => { asked.push(text); return false; };
  card('contact', 'details', 'Contact').edit('email', 'a@b.c');
  assert.equal(bar.discardAll(), true, 'one tab: no question');
  assert.equal(asked.length, 0);
  card('links', 'details', 'Links').edit('github', 'x');
  card('summary', 'experience', 'Summary').edit('text', 'x');
  assert.equal(bar.discardAll(), false, 'said no');
  assert.deepEqual(asked, ['Discard your unsaved changes in Your details and Experience?']);
  assert.equal(bar.count(), 2);
  globalThis.confirm = () => true;
  assert.equal(bar.discardAll(), true);
  assert.equal(bar.count(), 0);
  delete globalThis.confirm;
});

test('leaving the page: free with no drafts, held (and asked) with drafts', () => {
  const {bar, card} = setup();
  let went = 0;
  assert.equal(bar.leave(() => went++), true);
  card('contact', 'details', 'Contact').edit('email', 'a@b.c');
  assert.equal(bar.leave(() => went++), false, 'held: the dialog asks Keep editing / Discard all / Save all changes');
  assert.equal(went, 0);
});

// Owner, 14 Dec 2026: "I press Cmd + K to go on other page. It asks me whether I want to save. I say yes. And it keeps going in a loop" · "Actually it went only 2 times in a loop".
function slowSave() {
  const {bar, note, buttons} = setup();
  let drafts = 1, answer, saves = 0, went = [];
  const handle = bar.register({id: 'places', tab: 'details', label: 'Locations', count: () => drafts, discard() { drafts = 0; },
    save: () => { saves++; return new Promise(resolve => { answer = result => { if (result.ok) drafts = 0; resolve(result); }; }); }});
  handle.changed();
  const dialog = () => globalThis.document.body.querySelectorAll('dialog').at(-1), tick = () => new Promise(resolve => setImmediate(resolve));
  return {bar, note, buttons, went, dialog, tick, saves: () => saves, edit: () => { drafts = 1; handle.changed(); }, answer: async result => { answer(result); await tick(); }, leave: to => bar.leave(() => went.push(to))};
}

test('leave question → Save: asked for a page again while "Saving…", it never asks twice; one save, then one move, to the page asked for last', async () => {
  const s = slowSave();
  assert.equal(s.leave('jobs'), false);
  s.dialog().close('save');
  await s.tick();
  assert.equal(s.note(), 'Saving…');
  assert.equal(s.leave('reports'), false, 'held until the save is done');
  assert.equal(s.dialog().open, false, 'the question does not come back');
  assert.deepEqual(s.went, [], 'nobody leaves before the save is done');
  await s.answer({ok: true});
  assert.equal(s.saves(), 1);
  assert.deepEqual(s.went, ['reports']);
});

test("the bar's own Save, then another page: no question either, the move waits for that save", async () => {
  const s = slowSave();
  const saving = s.bar.saveAll();
  await s.tick();
  assert.equal(s.leave('jobs'), false);
  assert.notEqual(s.dialog()?.open, true);
  await s.answer({ok: true});
  assert.equal((await saving).ok, true);
  assert.deepEqual(s.went, ['jobs']);
});

test('a second Save during a save is the same save: its answer is the real one, never an early yes', async () => {
  const s = slowSave();
  const first = s.bar.saveAll(), second = s.bar.saveAll();
  await s.tick();
  await s.answer({ok: false, error: 'Notion is busy'});
  assert.equal((await first).ok, false);
  assert.equal((await second).ok, false);
  assert.equal(s.saves(), 1);
});

test('leave question → Save refused: the person stays, a toast says why, the question is closed, and the next leave asks again', async () => {
  const s = slowSave(), toasts = [];
  bindSettingToast(toast => { toasts.push(toast); return {remove() {}}; });
  s.leave('jobs');
  s.dialog().close('save');
  await s.tick();
  await s.answer({ok: false, error: 'Notion is busy'});
  assert.deepEqual(s.went, []);
  assert.equal(s.dialog().open, false);
  assert.equal(toasts.length, 1);
  assert.deepEqual(toasts[0].target, {view: 'strategy'}, 'a click opens the page it is about');
  assert.match(toasts[0].body, /Locations: Notion is busy/);
  s.leave('jobs');
  assert.equal(s.dialog().open, true);
  s.dialog().close('discard');
  assert.deepEqual(s.went, ['jobs'], 'only this leave moves; the refused one is forgotten');
});

test('saveLabel names the scope on the bar and in the leave question (Strategy: "Save strategy changes")', () => {
  const host = el('div');
  const bar = pageSaveBar({host, tabs: {targets: 'Targets'}, saveLabel: 'Save strategy changes'});
  const drafts = new Map();
  const handle = bar.register({id: 'targets', tab: 'targets', label: 'Targets', count: () => drafts.size, save: async () => ({ok: true}), discard: () => drafts.clear()});
  drafts.set('role', 'x'); handle.changed();
  assert.deepEqual(bar.node.querySelectorAll('button').map(node => node.textContent), ['Discard all', 'Save strategy changes']);
  assert.equal(bar.leave(() => {}), false);
  const dialog = globalThis.document.body.querySelectorAll('dialog').at(-1);
  assert.ok(dialog?.querySelectorAll('button').map(node => node.textContent).includes('Save strategy changes'), 'the leave question says it too');
});

test('a source must say how to count, save and discard', () => {
  const {bar} = setup();
  assert.throws(() => bar.register({id: 'x', count: () => 0}), /needs save/);
});

test('one card that cannot count its changes does not freeze the bar: it counts as one, the bar says so, Save names it, Discard drops it (fx, 3 Nov 2026)', async () => {
  const {bar, card, title, note} = setup();
  const good = card('profile-summary', 'experience', 'Summary');
  good.edit('Text', 'new');
  let broken = true;
  const drafts = [];
  bar.register({id: 'profile-education', tab: 'experience', label: 'Education', count: () => { if (broken) throw new TypeError('x.map is not a function'); return drafts.length; },
    save: async () => { throw new TypeError('x.map is not a function'); }, discard: () => { broken = false; }});
  assert.equal(bar.count(), 2, 'the broken card counts as one change, the good one as one');
  assert.match(note(), /Experience · Education: couldn't read its changes \(x\.map is not a function\)/);
  assert.match(title(), /^2 unsaved changes/);
  const saved = await bar.saveAll();
  assert.equal(saved.ok, false);
  assert.match(note(), /Experience · Education: x\.map is not a function/, 'Save names the failed card instead of going silent');
  assert.equal(bar.count(), 1, 'the good card was still saved or kept; the broken one still counts');
  assert.equal(bar.discardAll({ask: false}), true);
  assert.equal(bar.count(), 0, 'Discard all answers and drops the broken card');
  assert.equal(note(), '');
});

test('a card whose count() still throws after Discard all is dropped, not stuck on the bar', () => {
  const {bar, note} = setup();
  let discarded = 0;
  const handle = bar.register({id: 'x', tab: 'experience', label: 'Education', count: () => { throw new TypeError('x.map is not a function'); }, save: async () => ({ok: true}), discard: () => { discarded++; }});
  assert.equal(bar.count(), 1);
  assert.equal(bar.discardAll({ask: false}), true);
  assert.equal(discarded, 1);
  assert.equal(bar.count(), 0, 'the person asked for it gone');
  handle.changed();
  assert.equal(bar.count(), 1, 'a new edit after the discard counts again (Gitar, #3031)');
  assert.match(note(), /couldn't read its changes/);
});

test('a card whose discard throws says so on the bar instead of swallowing it', () => {
  const {bar, card, note} = setup();
  const one = card('x', 'experience', 'Education');
  one.edit('Text', 'new');
  one.source.discard = () => { throw new Error('boom'); };
  bar.discardAll({ask: false});
  assert.match(note(), /Couldn't discard: Experience · Education: boom/);
});

test('a card whose count() AND discard() throw keeps the bar up with the error (Gitar, #3031)', () => {
  const {bar, note} = setup();
  bar.register({id: 'x', tab: 'experience', label: 'Education', count: () => { throw new TypeError('count broke'); }, save: async () => ({ok: true}), discard: () => { throw new Error('discard broke'); }});
  bar.discardAll({ask: false});
  assert.equal(bar.count(), 1, 'still counted: nothing was discarded');
  assert.equal(bar.node.hidden, false, 'the bar stays up');
  assert.match(note(), /Couldn't discard: Experience · Education: discard broke/);
});

test('Romanian and Russian save bars pluralize drafts and keep their save/discard behavior', async () => {
  const {setLocale} = await import('../../../i18n/index.js');
  try {
    setLocale('ro');
    assert.equal(countText(1), '1 modificare nesalvată');
    assert.equal(countText(2), '2 modificări nesalvate');
    assert.equal(countText(20), '20 de modificări nesalvate');
    setLocale('ru');
    assert.equal(countText(1), '1 несохранённое изменение');
    assert.equal(countText(2), '2 несохранённых изменения');
    assert.equal(countText(5), '5 несохранённых изменений');
    const {bar, card, title, note} = setup();
    card('contact', 'details', 'Contact').edit('email', 'alex@example.test');
    assert.match(title(), /^1 несохранённое изменение/);
    assert.deepEqual(bar.node.querySelectorAll('button').map(node => node.textContent), ['Отменить всё', 'Сохранить все изменения']);
    assert.equal((await bar.saveAll()).ok, true);
    assert.equal(title(), '');
    assert.equal(note(), 'Сохранено ✓');
  } finally { setLocale('en'); }
});
