// The app-wide "The AI isn't working" pop-up (renderer/pages/ai-needed-ask.js) as a step sees it after it broke the AI on purpose: its words are checked, then it is closed.
// Owner, 17 Dec 2026 ("Tests expect it (Recommended)"): a suite that arms a final AI failure (no credit, a refused key) expects the pop-up instead of being blocked by it,
// so the step also proves the pop-up. A stub that only declines a call answers "no stored answer" (lib/ai-proxy.mjs FAILURES['no-answer']) and never opens it.
// Job: serve stored answers

const TITLE = /The AI isn't working/;

/** If the stop pop-up is open: check it is the stop pop-up, press Fix in Settings and wait until it is closed. -> its title, or '' when none was open. Throws on another AI dialog. */
export async function closeAiStop(page) {
  const dialog = page.getByRole('dialog').filter({has: page.getByRole('heading', {name: TITLE})});
  if (!(await dialog.isVisible())) {
    const other = page.locator('dialog#ai-switch-guard[open]');
    if (await other.isVisible()) throw new Error(`an AI question is open, not the stop pop-up: "${(await other.innerText()).slice(0, 120)}"`);
    return '';
  }
  const title = (await dialog.getByRole('heading').innerText()).trim();
  await dialog.getByRole('button', {name: 'Fix in Settings'}).click();
  await dialog.waitFor({state: 'hidden'});
  return title;
}
