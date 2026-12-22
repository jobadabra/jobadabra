/* global document */
// Reports → Form fills in the app's demo window (fictional fills): a row opens wherever it is clicked, one row per job with its tries, and where the job is now beside the fill's result.
// Why (owner, 22 Dec 2026: "clicking anywhere here should open the item." · "when I enter an item, I see only some learnings.. What I would expect is to see a key map: field -> value...").
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({picture: 'form-fills', timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('reports');
    (await kit.until(() => [...document.querySelectorAll('button')].find(one => one.textContent.trim() === 'Form fills' && one.offsetParent), 'the tab')).click();
    const rows = await kit.until(() => { const found = [...document.querySelectorAll('.ff-list tbody tr')]; return found.length ? found : null; }, 'the list');
    const list = rows.map(row => [...row.cells].map(cell => cell.innerText.replace(/\s+/g, ' ').trim()));
    rows[0].cells[rows[0].cells.length - 1].click();   // the last cell, far from the name
    await kit.until(() => document.querySelector('.ff-tries'), 'the job\'s tries');
    const tries = [...document.querySelectorAll('.ff-try')].length;
    const fields = [...document.querySelectorAll('.insight-section .data-table tbody tr')].map(row => row.cells[0].innerText.split('\n')[0]);
    const shown = [...document.querySelectorAll('.insight-section .data-table tbody tr')].map(row => row.cells[1].innerText.trim());
    [...document.querySelectorAll('button')].find(one => one.textContent.includes('All form fills')).click();
    await kit.until(() => document.querySelector('.ff-list tbody tr'), 'the list again');
    return {list, tries, fields, shown, severe: kit.severe('reports')};
  }}).result;
});

test('one row per job; the whole row opens it, with its tries and its fields', live, () => {
  assert.equal(screen.list.length, 3);
  assert.match(screen.list[0][4], /6 of 7 · 1 optional left/);
  assert.match(screen.list[2][1], /Applied/, 'a fill that saw the form sent says so under Now');
  assert.equal(screen.tries, 2);
  assert.ok(screen.fields.includes('Work authorization in Switzerland'), screen.fields.join());
  assert.ok(screen.shown.some(text => text.startsWith('alex.martin@example.com')), `each field says its value: ${screen.shown.join()}`);
  assert.deepEqual(screen.severe, []);
});
