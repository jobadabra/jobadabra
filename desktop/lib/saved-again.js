// A write of something that already happened outside the app (the site confirmed the Send), asked again when the store does not take it: the fact does not go away, so one failed call must not lose it.
const WAITS_MS = [2000, 8000];

/** `write()` until it answers without throwing and `took(answer)`, at most once more after each of `waits`. -> its last answer; throws its last error. Only for a write that may run twice. */
export async function savedAgain(write, {took = () => true, waits = WAITS_MS, wait = ms => new Promise(done => setTimeout(done, ms)), failed = () => {}} = {}) {
  for (let i = 0; ; i++) {
    let answer, error = null;
    try { answer = await write(); } catch (thrown) { error = thrown; }
    if (!error && took(answer)) return answer;
    if (i >= waits.length) { if (error) throw error; return answer; }
    failed(error || answer, i + 1);
    await wait(waits[i]);
  }
}
