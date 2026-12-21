// Downloads an update to a file and says how far it is, so the window can show it (lib/updater.js install, lib/app-updates.js).
// Why (21 Dec 2026, owner: "Let the click on this yellow button, open a popup and show the download progress, or the error"; approved "Yes, as shown (Recommended)", the 2-minute stop named): the file was read
// whole in one call, so a download could stand still for 7 minutes with nothing said. Invariants: 15 s without a byte is said, 2 min ends it; a stop leaves no request, timer or half file behind; a file
// shorter than the server announced is never installed. Silence is counted in ticks of our own timer, never by the clock: a Mac that slept is not a download that stood still. Guard: test/unit/main/update-download.test.js.
import fs from 'node:fs';

export const QUIET_S = 15, GIVE_UP_S = 120;
const REPORT_MS = 500;

/** The person asked for a new start: not a failure, nothing to tell. */
export const stopped = error => error?.stopped === true;
const lost = error => Object.assign(new Error(error?.message || String(error)), {why: 'lost'});

/**
 * Write `response`-to-be of `url` into `file`. `size`: the announced size when the server sends none; `signal`: ends it at once (error.stopped); `onProgress({bytes, total, quiet})`: at most twice a second, and
 * once a second while nothing arrives (`quiet`: for how many seconds, 0 while bytes come). `refused(status)`: the error for a server that answers no. Throws {why: 'lost'} when the connection ended or stood still.
 */
export async function downloadTo(file, url, {fetcher = globalThis.fetch, size = 0, signal, onProgress = () => {}, refused = status => new Error(`Download failed (${status})`)} = {}) {
  const request = new AbortController(), ended = Promise.withResolvers();
  ended.promise.catch(() => {});
  const end = error => { ended.reject(error); request.abort(error); };
  const stop = () => end(Object.assign(new Error('stopped by the person'), {stopped: true}));
  let bytes = 0, total = size, silent = 0, reported = -Infinity;
  const report = () => { reported = Date.now(); onProgress({bytes, total, quiet: silent >= QUIET_S ? silent : 0}); };
  const watch = setInterval(() => {
    silent += 1;
    if (silent >= GIVE_UP_S) end(lost(new Error(`no data for ${GIVE_UP_S} s`)));
    else if (silent >= QUIET_S) report();
  }, 1000);
  // What the network does, or the end asked for meanwhile, whichever is first: a read that never answers holds nothing.
  const net = work => Promise.race([work.catch(error => { throw lost(error); }), ended.promise]);
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, {once: true});
  let out = null, whole = false;
  try {
    const response = await net(Promise.resolve(fetcher(url, {signal: request.signal})));
    if (!response.ok) throw refused(response.status);
    total = Number(response.headers?.get?.('content-length')) || size;
    out = await fs.promises.open(file, 'w');
    const reader = response.body.getReader();
    for (;;) {
      const {done, value} = await net(reader.read());
      if (done) break;
      await out.appendFile(value);
      const back = silent >= QUIET_S;
      bytes += value.length; silent = 0;
      if (back || Date.now() - reported >= REPORT_MS) report();
    }
    if (total && bytes < total) throw lost(new Error(`the download ended at ${bytes} of ${total} bytes`));
    if (request.signal.aborted) await ended.promise;   // a stop in the very last moment still counts
    report();
    whole = true;
  } finally {
    clearInterval(watch);
    signal?.removeEventListener('abort', stop);
    await out?.close();
    if (!whole) { request.abort(); fs.rmSync(file, {force: true}); }
  }
}
