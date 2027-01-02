/* global document, window, KeyboardEvent, Event */
// Settings, layer 2: the AI engine panel with each engine chosen, and the ⌘K palette (every page listed, every Settings section and Export/Import reachable, a typed command opens its
// page, Esc closes). Moved from the e2e `settings` suite (1 Nov 2026) to the app's demo window. What STAYS in e2e: every section renders (the smoke journey), Back up now, a due
// backup, and the two export/import round trips (data). The crowding of ⌘K rows per card is test/unit/main/palette-one-row-per-card.test.js.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';
import {at, clocked} from '../../e2e/lib/test-clock.mjs';

const live = {skip: needsElectron.skip};
let seen;

before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    const out = {};
    const section = async (name, read) => { try { out[name] = await read(); } catch (error) { out[name] = {error: error.message}; } };
    await section('engine', async () => {
      await kit.go('settings');
      document.querySelector('[data-settings-go="connections"]').click();
      const services = () => [...document.querySelectorAll('#conn-on .service-card, #conn-off .service-card')].filter(card => card.textContent.includes('Claude or OpenAI'));
      await kit.until(() => services().length, 'the Claude or OpenAI service card');
      const cards = services().length;
      services()[0].querySelector('button').click();
      const card = id => document.querySelector(`#ai-engine-settings [data-choice="${id}"]`);
      await kit.until(() => card('cli')?.offsetParent, 'the engine cards');
      const engine = async () => (await window.pilot.state()).settings.aiEngine;
      const choose = async id => {
        card(id).click();
        await kit.until(() => card(id).getAttribute('aria-checked') === 'true', `the ${id} card to be selected`);
        await kit.until(async () => (await engine()) === id, `${id} to be saved as the engine`);
        return {checked: ['cli', 'api'].filter(other => card(other).getAttribute('aria-checked') === 'true'), saved: await engine(), severe: kit.severe('settings')};
      };
      const cli = await choose('cli');
      // The API key card with no key saved switches nothing (owner, 11 Dec 2026): it is drawn selected with its key box and "Add your key…"; Claude Code stays saved.
      card('api').click();
      await kit.until(() => document.querySelector('#ai-engine-settings .engine-not-yet'), 'the API key card to say "Add your key to use it"');
      const api = {checked: ['cli', 'api'].filter(other => card(other).getAttribute('aria-checked') === 'true'), saved: await engine(), severe: kit.severe('settings'),
        note: document.querySelector('#ai-engine-settings .engine-not-yet').textContent.trim()};
      return {cards, cli, api};
    });
    // Settings sections: every section the page lists is opened as a person does and checked for the layout problems that fail a step (the J17 check, moved from the e2e `settings` suite, 1 Nov 2026).
    await section('sections', async () => {
      const names = () => [...document.querySelectorAll('.settings-nav [data-settings-go]')].map(button => button.dataset.settingsGo);
      await kit.go('settings');
      const sections = names(), layout = [];
      for (const name of sections) {
        // Profile is its own page and hides Settings' list of sections: the next one is reached through the menu's Settings.
        if (!document.querySelector('.settings-nav')?.offsetParent) await kit.go('settings');
        document.querySelector(`.settings-nav [data-settings-go="${name}"]`).click();
        await kit.until(() => document.querySelector(`[data-settings-page="${name}"]:not([hidden])`), `the ${name} section to show`);
        const problems = kit.severe('settings');
        if (problems.length) layout.push(`${name}: ${problems.join(' | ')}`);
      }
      return {sections, layout};
    });
    // Every connection row at the list's width in the narrowest window (about 430 px) and in a 1280 one (860): each state is given the longest words it can hold (a repo name).
    await section('rows', async () => {
      await kit.go('settings');
      document.querySelector('[data-settings-go="connections"]').click();
      const rows = () => [...document.querySelectorAll('#conn-on .service-card, #conn-off .service-card')].filter(row => row.offsetParent);
      await kit.until(() => rows().length > 3, 'the connection rows');
      const read = {};
      for (const width of [430, 860]) {
        read[width] = rows().map(row => {
          row.parentElement.style.width = `${width}px`;
          const state = row.querySelector('.service-state-text') || row.querySelector('.service-state').lastChild, words = state.textContent;
          state.textContent = 'Connected · alexmorgan/jobadabra-personal-always-on';
          const box = node => node.getBoundingClientRect();
          const card = box(row), text = box(row.querySelector('.service-text')), pill = box(row.querySelector('.service-state')), button = box(row.querySelector('button'));
          const apart = (one, other) => one.right <= other.left + 1 || other.right <= one.left + 1 || one.bottom <= other.top + 1 || other.bottom <= one.top + 1;
          const bad = [text.width < 200 && `text ${Math.round(text.width)} px wide`, !apart(text, pill) && 'the state covers the text', !apart(pill, button) && 'the state covers the button',
            !apart(text, button) && 'the button covers the text', Math.max(pill.right, button.right) > card.right && 'past the card'].filter(Boolean);
          state.textContent = words;
          return bad.length ? `${row.dataset.service}: ${bad.join(', ')}` : '';
        }).filter(Boolean);
      }
      for (const row of rows()) row.parentElement.style.width = '';
      return read;
    });
    await section('palette', async () => {
      const press = init => document.dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, ...init}));
      const pages = [...new Map([...document.querySelectorAll('.nav[data-view]')].map(nav => [nav.dataset.view, (nav.getAttribute('aria-label') || nav.title || nav.textContent).trim()])).entries()];
      await kit.go('focus');
      press({key: 'k', metaKey: true, ctrlKey: true});
      await kit.until(() => document.querySelector('#palette[open]'), '⌘K to open the palette');
      const listed = [...document.querySelectorAll('#palette-list [role="option"]')].map(item => item.innerText.replace(/\s+/g, ' ').trim());
      const name = node => node?.textContent.replace(/\s+/g, ' ').trim().replace(/^\P{L}+/u, '');
      const wanted = [
        ...[...new Map([...document.querySelectorAll('[data-settings-go]')].reverse().map(go => [go.dataset.settingsGo, name(go)])).values()].map(page => `Settings → ${page}`),
        ...[...document.querySelectorAll('[data-settings-page] .setting[id]')].filter(one => !one.closest('[hidden]:not(.view):not([data-settings-page])')).map(one => name(one.querySelector('h3') || one.querySelector('h4, summary'))).filter(Boolean),
        'Export and import → Export data', 'Export and import → Import data'];
      document.querySelector('#palette').close();
      await kit.until(() => !document.querySelector('#palette[open]'), 'the palette to close');
      press({key: 'k', metaKey: true, ctrlKey: true});
      await kit.until(() => document.querySelector('#palette[open] input'), '⌘K to open it again');
      const typed = document.querySelector('#palette[open] input');
      typed.value = 'open interviews';
      typed.dispatchEvent(new Event('input', {bubbles: true}));
      await kit.until(() => document.querySelector('#palette-list [role="option"]'), 'the typed command to be listed');
      typed.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
      await kit.until(() => document.querySelector('.view[data-view="interviews"]:not([hidden])'), 'Enter on "open interviews" to open the Interviews page');
      return {pages: pages.length, views: new Set(pages.map(([view]) => view)).size, opens: listed.filter(text => /^Open /.test(text)).length, listed: listed.slice(0, 12), absent: wanted.filter(label => !listed.some(item => item.includes(label))), stayedOpen: !!document.querySelector('#palette[open]')};
    });
    return out;
  }});
});

const facts = name => { const value = seen.result[name]; assert.equal(value?.error, undefined, `${name}: ${value?.error}`); return value; };

test('the AI engine panel is coherent: Claude Code chosen and saved; the API key card with no key saved opens its key box and saves nothing; no layout problems', live, () => {
  const {cards, cli, api} = facts('engine');
  assert.equal(cards, 1, 'expected exactly one Claude or OpenAI service card');
  assert.deepEqual([cli.checked, cli.saved], [['cli'], 'cli']);
  assert.deepEqual([api.checked, api.saved], [['api'], 'cli'], 'the API key card with no key is drawn selected with its key box; nothing is saved: Claude Code stays');
  assert.match(api.note, /Add your key to use it\. Your AI stays Claude Code until then\./);
  assert.deepEqual([...cli.severe, ...api.severe], []);
});

test('every Settings section the page lists opens and has no layout problems', live, () => {
  const {sections, layout} = facts('sections');
  assert.ok(sections.length >= 5, `Settings lists ${sections.length} sections: ${sections.join()}`);
  assert.deepEqual(layout, [], 'layout problems');
});

// Owner, 12 Dec 2026: at a narrow width the "GitHub · Always on" row had one word per line, under its own state.
test('a connection row with a long state keeps its text readable, with nothing on top of anything, narrow and wide', live, () => {
  assert.deepEqual(facts('rows'), {430: [], 860: []});
});

test('⌘K opens the palette: every page is listed, every Settings page and section and Export/Import are reachable, a typed command opens its page', live, () => {
  const {pages, views, opens, listed, absent, stayedOpen} = facts('palette');
  assert.ok(pages >= 5, `only ${pages} pages in the sidebar: this test would test little`);
  assert.ok(opens >= views, `the palette lists ${opens} "Open …" commands for ${views} pages: ${listed.join(' | ')}`);
  assert.deepEqual(absent, [], 'not in ⌘K');
  assert.equal(stayedOpen, false, 'the palette stayed open after running a command');
});

test('a Settings refresh during an engine save never undoes the switch: the saved engine and the shown card agree after the reply', clocked(30000, async t => {
  const {install} = await import('../../test/tiny-dom.js');
  const body = install();
  t.mock.timers.enable({apis: ['setInterval']});
  const addListener = globalThis.addEventListener;
  globalThis.addEventListener = () => {};
  t.after(() => { if (addListener) globalThis.addEventListener = addListener; else delete globalThis.addEventListener; });
  window.dispatchEvent = () => {};
  const saved = {aiEngine: 'api'};
  let latest = saved;   // what main holds: the switch reads the window's state back after its reply (pages/ai-engine.js switched)
  const saving = Promise.withResolvers(), reply = Promise.withResolvers(), switched = Promise.withResolvers();
  const ready = {installed: true, authenticated: true, state: 'ready'};
  window.pilot = {
    state: async () => ({settings: latest, secrets: {}, ownSecrets: {}}),
    claudeCodeStatus: async () => ready, codexStatus: async () => ready, antigravityStatus: async () => ready,
    verifyClaudeCode: async () => ready, claudePrereqs: async () => ({}),
    setAiEngine: id => { saving.resolve(id); return reply.promise; },
  };
  const {shared} = await import('../../renderer/pages/shared.js');
  const {mountEngine} = await import('../../renderer/pages/ai-engine.js');
  const {TEXT} = await import('../../renderer/ai-engine-view.js');
  const box = document.createElement('div');
  body.append(box);
  t.after(() => box.remove());
  const chooser = mountEngine(box, {onChange: picked => { if (picked === 'cli') switched.resolve(); }});   // the chooser reports the new AI once the switch is saved
  const checked = () => [...box.querySelectorAll('[role="radio"]')].filter(card => ['cli', 'api'].includes(card.dataset.choice) && card.getAttribute('aria-checked') === 'true').map(card => card.dataset.choice);
  assert.deepEqual(checked(), ['api']);
  at('picking Claude Code with the save reply held');
  [...box.querySelectorAll('[role="radio"]')].find(card => card.textContent.includes(TEXT.cli.title)).click();
  assert.equal(await saving.promise, 'cli');
  // Owner, 11 Dec 2026: the card being tried is drawn selected; it becomes the AI in use only once its save answers.
  assert.deepEqual(checked(), ['cli'], 'the card being tried is drawn selected before the save answers');
  // Why (3 Dec 2026, PR #4467 CI): loadSettings reads state, awaits secretHints, then refreshes this chooser; its old snapshot can land during setAiEngine.
  chooser.refresh();
  const duringSave = checked();
  at('finishing the save after the stale refresh');
  latest = {...saved, aiEngine: 'cli'};
  reply.resolve(latest);
  await switched.promise;
  assert.equal(shared.state.settings.aiEngine, 'cli');
  assert.deepEqual(checked(), ['cli'], 'the saved engine and shown card agree after the reply');
  assert.deepEqual(duringSave, ['cli'], 'a refresh during the save does not undo the card being tried');
  shared.state.settings = saved;
  chooser.refresh();
  assert.deepEqual(checked(), ['api'], 'an idle chooser still adopts a newly loaded setting');
}));
