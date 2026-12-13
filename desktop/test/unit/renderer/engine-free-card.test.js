// The Free card is its own full-width card under both engine families, in the wizard and in Settings (owner, 13 and 16 Oct 2026).
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const read = rel => readScreenSource(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

test('Free leads as one big card, then small logo cards, one per company (owner, 16 Oct 2026; Google and OpenRouter 14 Dec 2026)', () => {
  const src = read('../../../renderer/pages/ai-engine.js');
  const family = src.split('\n').find(l => l.includes('choiceCards(ids.map('));
  assert.ok(family && !family.includes("'free'"), 'Free is not one of the family cards');
  assert.match(src, /id: 'free', icon: 'sparkle', title: builtIn\.title, size: 'hero'/);
  assert.match(src, /logo: COMPANY_LOGO\[id\][^\n]*size: 'compact'/);
  assert.ok(src.indexOf("parts.push(free,") > 0 && src.indexOf("parts.push(free,") < src.indexOf('if (aboutCli) parts.push('), 'Free comes first');
  assert.match(src, /classList\.add\('is-single'\)/);
  const css = read('../../../renderer/components.css');
  assert.match(css, /\.ui-choices\.is-single \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(css, /\.ui-choice\.is-hero/);
});

test('every provider mark is in the repo, drawn as a mask so it follows the text colour', () => {
  for (const name of ['anthropic', 'openai', 'gemini', 'openrouter']) {
    assert.match(read(`../../../renderer/assets/ai/${name}.svg`), /^<svg[^>]*viewBox="0 0 24 24"/);
    assert.match(read('../../../renderer/components.css'), new RegExp(`\\.ui-logo-${name} \\{[^}]*assets/ai/${name}\\.svg`));
  }
});

test('with Free picked, no plan status block is drawn', () => {
  assert.match(read('../../../renderer/pages/ai-engine.js'), /const aboutCli = !!CLI_OF\[family\] && \(trying \|\| picked\) === CLI_OF\[family\]/);
});

// Owner, 16 Oct 2026: Free preselected; the subscription card first (left), the API key second; technical detail folded until asked.
test('Free is preselected for a new user, and each family lists its subscription card before its API key', async () => {
  const view = await import('../../../renderer/ai-engine-view.js');
  assert.equal(view.chosen({}, false, 'wizard'), 'free');
  assert.equal(view.chosen({aiEngine: 'cli'}, false, 'wizard'), 'cli', 'a pick already made stays');
  assert.deepEqual(view.FAMILY_CARDS, {claude: ['cli', 'api'], openai: ['codex', 'openai'], google: ['antigravity', 'gemini'], openrouter: ['openrouter']});
  const src = read('../../../renderer/pages/ai-engine.js');
  assert.match(src, /<summary|'summary', 'small', 'More about this'/, 'the technical rest is folded');
  assert.doesNotMatch(src, /offerCard\(\)\)/, 'no "New: run on your own Claude Code" banner');
  for (const text of [view.TEXT.cli.title, view.TEXT.codex.title, view.TEXT.api.title, view.TEXT.cli.text, view.TEXT.codex.text]) assert.doesNotMatch(text, /Anthropic|ChatGPT|CLI/, 'the cards inside a family stay plain');
  assert.deepEqual(Object.values(view.TEXT.families), ['Claude (Anthropic)', 'ChatGPT (OpenAI)', 'Gemini (Google)', 'OpenRouter'], 'each family card names the product and the company, with the company\'s logo')
});
