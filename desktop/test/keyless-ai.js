// Writes the AI state an install saved before 11 Dec 2026, when a card click switched to an API key AI with no key (setAiEngine refuses it now): the guard still meets it.
import {keepPrevious} from '../lib/ai-needed.js';
import {leave} from '../lib/ai-free.js';

export function keyless(storage, engine) {
  keepPrevious(storage, engine);
  if (engine === 'api') leave(storage);
  storage.saveSettings({aiEngine: engine});
}
