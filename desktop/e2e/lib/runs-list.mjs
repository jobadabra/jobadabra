/* global document */
// Job: wait on state
// Open Reports → Run history, where the run list lives (Actions → Runs from 25 Oct 2026 to 4 Dec 2026; the drawer shows one run), with every row loaded.
// The Reports menu item may not be revealed yet (renderer/menu-reveal.js): a DOM click opens the page the way ⌘K does.
export async function openRunsList(page, {all = true} = {}) {
  await page.evaluate(() => document.querySelector('.nav[data-view="reports"]').click());
  await page.click('[data-reports-tab="runs"]');
  await page.waitForFunction(() => !document.getElementById('actions-runs')?.hidden && !!document.querySelector('#actions-runs #activity-recent'), null, {timeout: 10000});
  for (let i = 0; all && i < 10 && await page.locator('#activity-all:visible').count(); i++) await page.click('#activity-all');
}

// In a narrow window a picked run shows alone (list → run, "Back to runs"): bring the list back before the next row is clicked (the Windows runner's window is narrower than the Mac's).
export async function backToList(page) {
  if (await page.locator('#activity-back:visible').count()) await page.click('#activity-back');
}
