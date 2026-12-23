// A picture of the window for a report never shows a code the site e-mailed: its box and the live page are blank while the picture is taken (pages/report.js, pages/app-feedback.js). Guard: test/guards/safety/code-never-kept.test.js.

/** Runs `work` (the taking of the picture) with the code step blanked, when one is on screen. -> work's own answer. */
export async function withoutCode(work) {
  const root = document.documentElement;
  if (!document.querySelector('.code-step')) return work();
  root.classList.add('hides-code');
  await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); setTimeout(done, 150); });   // painted once; a hidden window paints nothing and is not waited for
  try { return await work(); } finally { root.classList.remove('hides-code'); }
}
