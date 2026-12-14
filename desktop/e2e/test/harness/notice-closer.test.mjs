// Guard: release — an error of the notice closer belongs to no step and turns a whole suite red: run 49389617274 held beta 0.9.58 although every step that ran had passed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {closeNoticesBeforeAPress} from '../../lib/notice-closer.mjs';

// A stand-in window that keeps the handler, as Playwright does, so the test can start it while the press on × fails.
async function closerWhen(evaluate) {
  const said = [];
  let handler;
  const page = {locator: () => ({first: () => 'the first notice'}), addLocatorHandler: async (_, run) => { handler = run; }, evaluate};
  await closeNoticesBeforeAPress(page, line => said.push(line));
  return {run: () => handler(), said};
}

test('the app quit, or its window loaded again, while a notice was being closed: no error, and the log says so', async () => {
  for (const message of ['page.evaluate: Target page, context or browser has been closed', 'page.evaluate: Execution context was destroyed, most likely because of a navigation']) {
    const closer = await closerWhen(async () => { throw new Error(message); });
    await closer.run();
    assert.equal(closer.said.length, 1);
    assert.match(closer.said[0], /went away while a notice was being closed/);
  }
});

test('any other error of the closer still fails the run', async () => {
  for (const message of ['page.evaluate: Target crashed', 'page.evaluate: TypeError: close.click is not a function']) {
    const closer = await closerWhen(async () => { throw new Error(message); });
    await assert.rejects(closer.run(), error => error.message === message);
    assert.deepEqual(closer.said, []);
  }
});
