// Settings → Profile's tabs (index.html + pages/profile.js): Application answers (the standard answers + Form knowledge,
// merged 16 Oct 2026) and Strategy's Job preferences are drawn from their texts' outlines on every store; no textarea; every Notion button is Notion-only.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const read = path => readScreenSource(new URL(path, import.meta.url), 'utf8');
const html = read('../../../renderer/index.html'), profile = read('../../../renderer/pages/profile.js');
const page = html.slice(html.indexOf('data-settings-page="profile"'), html.indexOf('data-settings-page="automation"'));

test('the tabs: About you opens the outline of the answers too, under the old names as well; the old Preferences name opens Strategy; Form knowledge is a section, its old tab name still lands there', () => {
  assert.doesNotMatch(html, /data-profile-tab="profiletext"/, 'the Preferences tab is gone');
  assert.match(html, /data-profile-tab="details">About you</);
  assert.doesNotMatch(html, /data-profile-tab="knowledge"/);
  assert.match(profile, /if \(\['knowledge', 'answers'\]\.includes\(name\)\) name = 'details';/);
  assert.match(profile, /if \(name === 'details'\) \{ openKnown\(\); loadApplicationAnswers\(\); \}/, 'no Profile facts used in forms card (owner, 28 Oct 2026)');
  assert.match(profile, /if \(name === 'profiletext'\) \{ openJobPreferences\(\); return; \}/, 'its old name opens Strategy → Job preferences');
  for (const [file, texts] of [['application-answers', '\\[TEXT\\]'], ['job-preferences', '\\[TEXT\\]']]) {   // site rules are not drawn on Profile (owner, 28 Oct 2026)
    assert.match(read(`../../../renderer/pages/${file}.js`), new RegExp(`outlineTab\\('\\w+', ${texts}`), file);
  }
});

test('no textarea anywhere on the Profile page\'s texts (owner, 16 Oct 2026)', () => {
  for (const file of ['outline-tab', 'application-answers', 'form-controls', 'job-preferences', 'experience-profile']) {
    assert.doesNotMatch(read(`../../../renderer/pages/${file}.js`), /'textarea'/, file);
  }
  assert.doesNotMatch(page.slice(page.indexOf('id="setting-answers"'), page.indexOf('id="setting-letter-style"')), /<textarea/);
});

test('the Profile page has no Notion button or menu (owner, 3 Dec 2026: "Remove all link to Notion")', () => {
  assert.deepEqual([...page.matchAll(/<button[^>]*>[^<]*Notion[^<]*<\/button>/g)].map(match => match[0]), []);
  assert.doesNotMatch(page, /id="answers-review"/, 'Application answers\' ⋯ held only "View source in Notion": gone');
  assert.doesNotMatch(page, /<(span|b)(?![^>]*data-store-saved)[^>]*>Saved in Notion</, 'where it is saved is said by the store');
});
