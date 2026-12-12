// A journey scenario of Tailor CV after the CV was replaced (#4603), loaded by unit/main/journeys.test.js (which sits at the 500-line limit).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as atUpload from '../lib/cv-import-at-upload.js';
import * as cvlib from '../lib/cv.js';
import {createStorage} from '../lib/storage.js';

test('scenario: the CV is replaced while the AI is down, then Tailor CV: the new CV is read and tailored, never the old one', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-replaced-cv-'));
  const storage = createStorage(path.join(folder, 'data'), {encrypt: v => v, decrypt: v => v});
  fs.mkdirSync(storage.path('.'), {recursive: true});
  const cvOf = summary => ({name: 'Ada Example', summary, links: [], education: [], jobs: [{company: 'Acme', roles: [{title: 'SRE', period: '2024', place: 'Zurich', bullets: ['Ran incidents.'], skills: ''}]}]});
  const asked = [];
  const ai = answer => ({messages: {create: async request => { asked.push(JSON.stringify(request.messages)); return {stop_reason: 'end_turn', usage: {}, content: [{type: 'text', text: JSON.stringify(answer)}]}; }}});
  const down = {messages: {create: async () => { throw new Error('the AI is down'); }}};
  const pick = (name, client) => { const file = path.join(folder, name); fs.writeFileSync(file, `%PDF ${name}`); return atUpload.setCv(storage, file, name, {client, key: ''}).done; };
  await pick('old.pdf', ai(cvOf('The old CV.')));
  await pick('new.pdf', down);
  assert.equal(cvlib.baseCv(storage).summary, 'The old CV.', 'the old facts are still on disk');
  await assert.rejects(atUpload.currentCv(storage, {client: down, key: ''}), /the AI is down/, 'still down: Tailor says so');
  const {cv} = await atUpload.currentCv(storage, {client: ai(cvOf('The new CV.')), key: ''});
  asked.length = 0;
  await cvlib.tailor(storage, {title: 'SRE', company: 'Kestrel', description: 'On call.'}, '', {client: ai({summary: 'S', jobs: [], changes: []}), base: cv, about: {parts: {}, lacked: []}});
  assert.match(asked[0], /The new CV\./);
  assert.doesNotMatch(asked[0], /The old CV\./);
});
