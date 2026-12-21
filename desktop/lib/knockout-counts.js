// How often the second reading of a knockout answer (app-core/src/knockout-check.js) agrees, contradicts, is unsure or gives no reply, and whether the person then keeps the answer they were asked about.
// Two PostHog events, per app version: `knockout_check` {engine, agrees, contradicts, unsure, no_reply}, one per form with such a question; `work_table_answer` {engine, answered, asked, and when asked why: no_reading, other_kind, no_country, table_silent, words, no_tick}, one per form with a permit question; `knockout_answer` {act: shown | used | edited}, one per asked answer.
// Why (27, 21 Dec 2026, by the owner's rule "detect all bugs … before they think to report"): a wrong work-permit answer was seen only because the owner read the form. `contradicts` counts the wrong
// answers stopped; `asked` over `answered` + `asked` says how often the person's table could not answer (app-core/src/work-answer.js); `unsure` + `no_reply` over all five, and `used` over `used` + `edited`, say how many right answers are asked needlessly.
// Counts and fixed words only: never a question, an answer, a line or a site. Nothing leaves with Technical reports off (lib/analytics.js). Guard: test/unit/main/knockout-counts.test.js.
import {ANSWER_ENGINES} from './answer-counts.js';
import {ACTS} from './proposal-use.js';

let track = () => {};
/** `fn(name, props)`: PostHog's track; called once at start (lib/telemetry-handlers.js). */
export const startKnockoutCounts = fn => { track = fn; };

const count = value => Math.max(0, Math.min(100, Math.round(Number(value)) || 0));
/** `trace`: one answer call's own counts (app-core/src/extension.js onAnswer). A form with no knockout says nothing. */
export function knockoutsChecked(trace) {
  const {agrees, contradicts, unsure, noReply} = trace?.knockouts || {}, props = {agrees: count(agrees), contradicts: count(contradicts), unsure: count(unsure), no_reply: count(noReply)};
  const {answered, asked, why} = trace?.permits || {}, table = {answered: count(answered), asked: count(asked)}, engine = ANSWER_ENGINES.includes(trace?.engine) ? trace.engine : 'other';
  if (Object.values(props).some(Boolean)) track('knockout_check', {engine, ...props});
  if (Object.values(table).some(Boolean)) track('work_table_answer', {engine, ...table, ...(why ? {no_reading: count(why.noReading), other_kind: count(why.other), no_country: count(why.noCountry), table_silent: count(why.table), words: count(why.words), no_tick: count(why.noTick)} : {})});
}
/** What the person did with a knockout answer shown for them to confirm: an act of lib/proposal-use.js. */
export const knockoutAnswered = act => { if (ACTS.includes(act)) track('knockout_answer', {act}); };
