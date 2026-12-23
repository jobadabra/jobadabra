// What "New in this version" can show, newest first: one line per feature worth telling, added in the PR that ships it. Most releases add none.
// Why (owner, 13 Dec 2026, the feature discovery plan): after an update one card names at most 3 new things, each with "Show me"; a fresh install sees none.
// Pure data: the main process reads the ids (lib/feature-hints.js), the window the rest (pages/whats-new.js). Words: i18n/catalogs/pages/discovery-tours.js news<Id>Title / news<Id>Text.
// An id is never used again for something else: what a person saw is kept by id. Guard: test/unit/renderer/whats-new.test.js.
export const NEWS = [
  // Why (23 Dec 2026): it reaches people whose switch was already on, so it says plainly what is new and where to turn it off.
  {id: 'legalStatements', icon: 'check', view: 'settings', section: 'apply', target: '[id="setting-consent"]'},
  {id: 'applyForMe', icon: 'clock', view: 'settings', section: 'automation', target: '[data-schedule="apply"]'},
  {id: 'readyTab', icon: 'send', view: 'sessions', applying: 'ready', target: '[data-applying-tab="ready"]'},
];
