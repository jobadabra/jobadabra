// The counts that leave with the technical reports (lib/telemetry.js, kinds "application" and "learning"): only what the /privacy paragraph names.
// Why (owner, 23 Dec 2026: "Yes, build it with this text"): how reliably we apply and how many questions we answer, per installation. A new field needs the owner's yes and the paragraph.
// Fields are picked by name, never a whole object, so a count added elsewhere cannot leave by itself. Unknown is absent, never 0. Guard: test/unit/main/application-counts.test.js.

// The paragraph's word -> the name it is counted under here (lib/learning-counts.js). Guessed, unjudged, changed and conflicts of one form are not in the paragraph: they stay.
const ABOUT = {profile: 'fields_from_profile', needed: 'fields_needed_person', again: 'asks_again', had: 'asks_source_had'};
const LEARNED = {gained: 'learned_gained', widened: 'learned_widened', matched: 'learned_matched', merged: 'learned_merged', added: 'asks_added'};
const HELD = {confirmed: 'records_confirmed', fresh: 'records_new', guess: 'records_guess', contradiction: 'records_conflict'};
const picked = (from, names) => Object.fromEntries(Object.entries(names).filter(([, name]) => Number.isInteger(from?.[name])).map(([word, name]) => [word, from[name]]));
const some = (name, group) => (Object.keys(group).length ? {[name]: group} : {});

function learningOf(form) {
  if (!form) return {};
  // Nothing judged is unknown, never "0 of 0": the form then counts for nothing about the person.
  const unjudged = !form.fields_from_profile && !form.fields_needed_person && form.fields_unjudged > 0;
  const fields = unjudged ? {} : {...form, ...form.fields_needed_why};
  const about = picked(fields, {...ABOUT, not_known: 'not_known', proposed: 'proposed', click_failed: 'click_failed'});
  return {...some('about', about), ...some('learned', picked(form, LEARNED))};
}

/** What the profile holds, at most once a UTC day, only with Technical reports on. A page that cannot be read is tried again later, never sent as 0. Never throws. */
export async function sendHeld({storage, enabled, record, recordsHeld, now = Date.now()}) {
  const day = new Date(now).toISOString().slice(0, 10);
  try {
    if (!enabled() || storage.settings().heldSentDay === day) return;
    const counted = await recordsHeld(storage);
    record('learning', {...some('held', picked(counted, HELD)), ...(Number.isInteger(counted.asks_open) ? {open: counted.asks_open} : {})});
    storage.saveSettings({heldSentDay: day});
  } catch { /* tried again at the next look */ }
}

/** Looks a minute after the app start and every 6 hours. */
export function startHeldCounts(deps) {
  for (const timer of [setTimeout(() => sendHeld(deps), 60_000), setInterval(() => sendHeld(deps), 6 * 3600_000)]) timer.unref?.();
}

/** facts: the job's record (lib/reliability-records.js outcome); mode: lib/application-report.js MODES; chain: chainCounts (lib/answer-chain.js) or null; form: formCounts (lib/learning-counts.js) or null. -> the report's fields, or null. */
export function applicationFields({facts, mode, chain, form}) {
  if (!facts?.job) return null;
  const counted = chain ? {filled: chain.filled, corrected: chain.corrected, from: chain.from, held: chain.held} : {};
  return {job: facts.job, mode: mode === 'apply-for-me' ? 'full-automation' : mode, step: facts.step, problems: facts.problems, ...counted, ...learningOf(form)};
}
