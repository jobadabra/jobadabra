// The answers a newer one replaced, or that joined a fact already saying the same, kept word for word (settings.factHistory): no answer the person gave is lost when a fact becomes one line.
// Why (A307, owner, 24 Dec 2026: "Let's make sure all the knowledge is preserved."): a line written again under its own words dropped the older value, and nothing said what it had been.
// On this computer only, never in a log or a report. Written before the line changes, so a failed save loses nothing. Guard: test/unit/main/fact-join.test.js.
const words = value => String(value || '').trim();
const isAnswer = value => Boolean(words(value)) && !/^❓/.test(words(value));

/** Every kept answer, oldest first: [{question, value, fact, at, folded}]; `fact`: the label of the line that holds the fact now; `folded`: checked to say the same as that line (lib/same-answer.js). */
export const history = storage => storage.settings().factHistory || [];

/** Keeps `entries` [{question, value, fact, folded}]; an open question is no answer, and the same words kept last for that question are not written twice. */
export function keepGiven(storage, entries, now = new Date()) {
  const kept = [...history(storage)];
  for (const {question, value, fact = question, folded = false} of entries.filter(each => isAnswer(each.value))) {
    if (kept.findLast(each => each.question === question)?.value !== words(value)) kept.push({question, value: words(value), fact, at: now.toISOString(), ...(folded ? {folded} : {})});
  }
  if (kept.length !== history(storage).length) storage.saveSettings({factHistory: kept});
}
/** Marks `entries` of the history as looked at (lib/fact-unfold.js), so none is brought back twice. */
export function markFolded(storage, entries) {
  storage.saveSettings({factHistory: history(storage).map(each => (entries.some(done => done.question === each.question && done.at === each.at && done.value === each.value) ? {...each, folded: true} : each))});
}
