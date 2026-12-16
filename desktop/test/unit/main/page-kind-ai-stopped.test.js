// The page-kind route of an AI that cannot answer at all: the extension is told (it stops the fill) and the app keeps "AI paused" for the AI in use, the line Jobs and Focus draw.
// Owner, 16 Dec 2026: "There should have been a stoppage in the desktop app, but also in the browser". Guards lib/server-pages.js decidePageKind, lib/ladder/rung2-sketch.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {AiLimit, AiUnavailable} from '../../../lib/ai/contract.js';
import {pageKind, pageKindCache} from '../../../lib/page-kind.js';
import {decidePageKind} from '../../../lib/server-pages.js';
import {logTo} from '../../../lib/log.js';

const page = {url: 'https://jobs.example.test/acme/1/application', title: 'Engineer', headings: ['Engineer'], controls: [{type: 'text', label: 'Name'}], buttons: ['Submit'], frames: []};
const failing = error => ({messages: {create: async () => { throw error; }}});
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-stopped-'));

test('a key over its quota is a stop; a short outage is not', async () => {
  const cache = pageKindCache(path.join(folder(), 'page-kinds.json'));
  const quota = await pageKind(failing(new AiLimit('Gemini: your Google API key has no credit left or reached its quota', {final: true})), page, cache);
  assert.equal(quota.aiStopped, 'limit');
  const busy = await pageKind(failing(new AiUnavailable('Gemini: HTTP 503 UNAVAILABLE')), page, cache);
  assert.equal(busy.aiStopped, undefined);
});

test('the route tells the extension and keeps "AI paused" for the AI in use; a later good answer is not touched here', async () => {
  const dir = folder();
  logTo(dir);
  let settings = {aiEngine: 'gemini'};
  const storage = {path: name => path.join(dir, name), settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }, secret: () => ''};
  const decide = async () => ({error: 'Gemini: your Google API key has no credit left or reached its quota', shape: 'jobs.example.test/acme/*/application|f1', aiStopped: 'limit'});
  const answer = await decidePageKind(storage, {url: page.url, controls: []}, {decide, client: null});
  assert.deepEqual([answer.kind, answer.aiStopped], ['', {reason: 'limit'}]);
  assert.deepEqual([settings.aiPaused?.engine, settings.aiPaused?.reason], ['gemini', 'limit']);
  logTo(path.join(os.tmpdir(), 'jp-ai-stopped-off'));
});
