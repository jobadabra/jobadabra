// The ask after a detector trips: when the window sees an application in a state that cannot be (state-checks.js), one toast names what it saw and offers "Report this", which opens that application's own report.
// Why (owner, 21 Dec 2026: "very easy ways (buttons, popups) for users to to report bugs"; 22 Dec 2026, asked via AskUserQuestion through coordinator 27, on the picture: "A toast (Recommended)",
// "At most once a day (Recommended)"): the person is asked at the moment the app itself noticed, never blocked. Invariants: at most one ask a calendar day; a check whose ask was closed with × ("not now")
// is never asked about again; only checks about one application ask (a tab's number has nothing to report on); showing or failing to show it never breaks the watcher. Guard: test/unit/renderer/problem-ask.test.js.
const KEY = 'jobadabra.problem-ask';
/** The checks that ask, and the key (pagesReport) of the sentence that says what was seen. */
export const ASKS = {'ready-open-question': 'askReadyOpen', 'sent-asked-no-press': 'askSentNoPress', 'step-without-page': 'askStepNoPage', 'two-states': 'askTwoStates', 'filling-nobody': 'askFillingNobody'};

const dayOf = now => new Date(now).toISOString().slice(0, 10);
// A store that cannot be read throws on purpose: with nothing remembered the ask would come back at every problem, so then nothing is asked.
function read(store) {
  const text = store.getItem(KEY);
  let kept = {};
  try { kept = JSON.parse(text || '{}') || {}; } catch { kept = {}; }   // a damaged note starts over
  return {day: String(kept.day || ''), no: Array.isArray(kept.no) ? kept.no : []};
}

/**
 * `deps`: {store (localStorage), now(), say({check, words, report(), notNow()}) shows the toast, report(sessionId)}. -> ask({check, key}): whether it asked. `key` is the session's id (state-watch.js);
 * a row without one (a tab, a cancelled job) is not asked about.
 */
export function createProblemAsk({store, now = Date.now, say, report}) {
  return function ask({check, key}) {
    try {
      const kept = read(store), today = dayOf(now());
      if (!ASKS[check] || !key || /^(tab|cancelled):/.test(key) || kept.day === today || kept.no.includes(check)) return false;
      store.setItem(KEY, JSON.stringify({...kept, day: today}));
      say({check, words: ASKS[check], report: () => report(key), notNow: () => store.setItem(KEY, JSON.stringify({day: today, no: [...new Set([...read(store).no, check])]}))});
      return true;
    } catch (error) { console.warn(`problem-ask: ${error.message}`); return false; }
  };
}
