/* global document, window */
// ⌘F over the live page shown large: the real stage and styles in real Chrome, asked what is on top at each of the strip's buttons. It sits in this folder because only this layer's CI job has a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const DESKTOP = fileURLToPath(new URL('../..', import.meta.url));
const TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2'};
const INDEX = fs.readFileSync(path.join(DESKTOP, 'renderer/index.html'), 'utf8');
const STYLES = [...INDEX.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => `<link rel="stylesheet" href="${match[1]}">`).join('');
const BAR = INDEX.match(/<div class="find-bar"[\s\S]*?\n<\/div>/)[0];

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('A245: with the live page large, the find bar covers none of its buttons', async () => {
  for (const width of [900, 1400]) {
    const page = await browser.newPage({viewport: {width, height: 800}});
    await page.route('**/*', route => {
      const name = decodeURIComponent(new URL(route.request().url()).pathname), file = path.join(DESKTOP, name);
      if (name === '/renderer/find.html') return route.fulfill({contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">${STYLES}<body>${BAR}</body>`});
      return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file)}) : route.fulfill({status: 404, body: ''});
    });
    await page.goto('http://app.example/renderer/find.html');
    const covered = await page.evaluate(async () => {
      window.pilot = {uiLog: async () => {}};
      const {buildStage} = await import('/renderer/pages/live-stage.js');
      const extra = ['Small', 'Own window', 'Hide'].map(text => Object.assign(document.createElement('button'), {className: 'secondary live-zoom', textContent: text}));
      const view = buildStage({id: 'x', buttons: extra, takes: () => false, streams: () => false});
      view.root.classList.add('is-watching', 'is-expanded');
      document.body.append(view.root);
      document.getElementById('find-bar').hidden = false;
      return [...view.root.querySelectorAll('.live-strip button')].filter(button => {
        const box = button.getBoundingClientRect();
        return !box.width || document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) !== button;
      }).map(button => button.textContent);
    });
    assert.deepEqual(covered, [], `${width} wide`);
    await page.close();
  }
});
