// The version this start was updated to, told to the window once, so it can link to what is new in it (pages/whats-new.js).
// Why (owner, 14 Dec 2026: "when the users make the update, can we show them a link to the full changelog?"): the "New in this version" card shows only when a release lists something, so a fixes-only update said nothing.
// Guard: test/unit/main/just-updated.test.js.
import {changelogOf} from '../renderer/changelog-url.js';
import {newer} from './updater.js';

let version = '';
/** Notes lib/analytics.js updateStep's answer at the start: {from, to} or null (a fresh install, the same version). Going back to an older version is no update. */
export function noteUpdate(step) { version = step && newer(step.to, step.from) ? step.to : ''; }
/** -> {version, url} the first time it is asked after an update, else null: a reloaded window says nothing again. */
export function takeUpdate() {
  const now = version;
  version = '';
  return now ? {version: now, url: changelogOf(now)} : null;
}
