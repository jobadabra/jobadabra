// The judges' sketch (account-fill.js accountSketch), taken once the one control reader is in that script world (page/read-back.js and the typed-box rule it uses,
// page/typed-check.js): the panel's world has them, the page's own world has them once a fill ran, a page judged before any fill gets them here, so the form judge, the account
// step and the closer look see each control's state as the panel and the fill do (spec docs/superpowers/specs/2026-10-12-fill-ladder.md, amendment 4). Guard: app-core/test/read-back.test.js.
import {accountSketch} from './account-fill.js';

export const READER_FILES = ['page/deep-dom.js', 'page/typed-check.js', 'page/read-back.js', 'page/required-mark.js', 'page/label-before.js', 'page/coverage.js', 'page/asked-fields.js'];

// One call into the page, with the one control reader loaded first. -> its result, or undefined (the page went away).
async function withReaders(tabId, frameId, world, more) {
  const target = {tabId, frameIds: [frameId ?? 0]}, inWorld = world ? {world} : {};
  const run = what => chrome.scripting.executeScript({target, ...inWorld, ...what}).then(rows => rows?.[0]?.result).catch(() => undefined);
  if (!(await run({func: () => !!window.__jobadabraReadBack && !!window.__jobadabraAsked}))) await run({files: READER_FILES});
  return run(more);
}

// tabId, frameId, world ('MAIN' or none) -> the sketch, or undefined.
export const sketchOf = (tabId, frameId = 0, world) => withReaders(tabId, frameId, world, {func: accountSketch});

/** The required questions a form shows that a list of its inputs does not say (page/asked-fields.js questions): [{label, pick}], or undefined when the page cannot be read. */
export const questionsShown = tabId => withReaders(tabId, 0, undefined, {func: () => window.__jobadabraAsked?.questions()});

/** Waits until every file we attached shows on the page, `ms` at most (page/asked-fields.js filesShown); at once when we attached none. -> {waited, shown}, or undefined when the page cannot be read: the caller goes on. */
export const attachedFilesShown = (tabId, frameId = 0, world, ms) => withReaders(tabId, frameId, world, {func: limit => window.__jobadabraAsked?.filesShown(limit), args: [ms]});
