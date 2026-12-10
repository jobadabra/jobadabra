// Apply with an AI that cannot run (owner, 8 Dec 2026, AI switch point 5), registered by journeys.test.js so the shared scenario file stays within its size limit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as aiFree from '../lib/ai-free.js';
import {aiNeed, keepPrevious} from '../lib/ai-needed.js';
import {createStorage} from '../lib/storage.js';

test('scenario: on Built-in AI the API key card is clicked, then Apply: the press answers "the Claude API key is missing" with Built-in AI to go back to; going back needs no sign-in', async () => {
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ai-need-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({aiFree: true, aiEngine: 'api'}); storage.setSecret('ANTHROPIC_API_KEY', 'JPF1.inst.tok');
  assert.equal(aiNeed(storage), null, 'Built-in AI runs');
  keepPrevious(storage, 'api'); aiFree.leave(storage, {}); storage.saveSettings({aiEngine: 'api'});   // the card's click (lib/setup-handlers.js setAiEngine)
  assert.deepEqual([aiNeed(storage).needsAi, aiNeed(storage).reason, aiNeed(storage).previous], [true, 'the Claude API key is missing', 'free']);
  assert.equal((await aiFree.start(storage, {})).ok, true, 'Switch back: the kept token, no website call');
  assert.equal(aiNeed(storage), null);
});
