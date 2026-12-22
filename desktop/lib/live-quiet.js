// Tells a frozen live view from a page that is simply still (A108): Chrome sends a picture only when the page changes, so silence alone proves nothing.
// It keeps a hash of how the page read at the last picture; the hash stays in memory and nothing of the page is logged. Guard: test/unit/main/live-quiet.test.js.
// A change that shows in no text, field or scroll (a colour, a picture) is not seen here.
const READ = `(() => {const text = location.href + '|' + scrollX + ',' + scrollY + '|' + (document.body?.innerText || '') + '|' + Array.from(document.querySelectorAll('input:not([type=password]),textarea,select'), e => e.value + (e.checked ? 1 : 0)).join('|'); let h = 0; for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0; return h + ':' + text.length;})()`;

/**
 * Listens to the pictures of one open view. check(quietMs) -> {sentSince, pageChanged}: whether Chrome sent a picture while the screen painted none for `quietMs`,
 * and whether the page reads differently than at the last picture (false when it cannot be read). stop() ends its timer.
 */
export function watchPictures(cdp, {delay = 300, now = Date.now} = {}) {
  let last = 0, mark = null, timer = null;
  const read = () => cdp.send('Runtime.evaluate', {expression: READ, returnByValue: true}).then(out => out?.result?.value ?? null, () => null);
  const settle = () => { timer ||= setTimeout(async () => { timer = null; mark = await read(); }, delay); timer.unref?.(); };
  cdp.on?.('Page.screencastFrame', () => { last = now(); settle(); });
  settle();
  return {
    async check(quietMs) {
      const is = await read();
      return {sentSince: last > 0 && now() - last < quietMs - 1000, pageChanged: mark !== null && is !== null && is !== mark};
    },
    stop: () => clearTimeout(timer),
  };
}
