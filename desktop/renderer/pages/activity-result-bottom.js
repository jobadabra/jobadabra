// The bottom of a run's one result card in its run panel: its kind's own view (the jobs a search added, a Gmail check's emails, an insight's finding,
// the kits, the sites read, skeleton bars while its page is read, or the box of a run that saved nothing).
// Moved out of pages/activity-render.js as a pure move (25 Oct 2026). Guarded by the tests that read the activity-*.js sources (desktop/test/activity-source.js),
// desktop/test/unit/renderer/run-result-card.test.js and the e2e activity suites.
import '../../i18n/screens-pages.js';
import {parseRunMessage} from '../run-cards.js';
import {parseVisits} from '../visits-card.js';
import {parseInsight} from '../insight-card.js';
import {parseWeekly} from '../weekly-card.js';
import {parseInterviewReview} from '../interview-review.js';
import {kitsOutcome, parseKitsReady} from '../kits-ready.js';
import {unsavedRun} from '../run-status.js';
import {newJobsCard} from '../new-jobs-card.js';
import {$, show} from './core.js';
import {lastAnswered, pendingMailQuestions} from './focus.js';
import {KITS_CARD, kindOf, mailReportOf} from './activity-basics.js';
import {renderVisitsCard} from './activity-visits.js';
import {renderRunCard, renderCardSkeleton} from './activity-run-card.js';
import {renderMailCard} from './activity-mail.js';
import {renderInsightCard, renderInterviewCard, renderKitsCard, renderWeeklyCard} from './activity-cards.js';
import {WORDS} from '../run-result-card.js';
import {getLocale} from '../../i18n/index.js';
import {applyRunView} from '../apply-run-model.js';
import {renderApplyCard} from './activity-apply.js';

// `lines`: the run's log; `shownText`: its result text (run-cards.js cardText); `tabs`: a live Find jobs using your browser's site rows;
// `readingNow`: its Notion page is being read. Returns which view it drew, and its result in one
// line for the top (`title`, the finding's `headline` element, the questions it `asks`).
// clean-code-ok: Why (23 Dec 2026): an old function that this change makes shorter (a parameter and its branches are gone); splitting it is not this redesign.
export function drawResultBottom({run, lines, shownText, tabs, readingNow}) {
  const apply = applyRunView(run, getLocale());   // an Apply batch or a scheduled Apply run: its own card, nothing below applies
  if (apply) {
    for (const id of ['activity-help', 'activity-result']) show($(id), false);
    show($('activity-card'), renderApplyCard(apply));
    return {apply, title: apply.title, summary: apply.summary, asks: 0};
  }
  const own = kindOf(run) === 'search' ? newJobsCard(run, lines) : null;
  const card = (own?.items.length ? own : null) || (shownText ? parseRunMessage(shownText) : null) || own;
  // A Gmail check's message has no digest header but plenty of structure (the interview it is about, the topics to
  // strengthen, the recruiter's next step): it gets its own card, not its raw lines in a <pre>.
  const mail = !run?.live && !card ? mailReportOf(run) : null;
  // An insight is written to be sent, not read: its card is the finding, the numbers behind it and the one action
  // (the mockup, 30 Sep). Only what the insight carries is drawn — anything else is absent, never an empty slot.
  const insight = !card && !mail && shownText ? parseInsight(shownText) : null;
  // The week's report: the same card, with what worked and what to change in place of the finding's evidence.
  const weekly = !card && !mail && !insight && shownText ? parseWeekly(shownText) : null;
  // An interview review: the same card shape as the others, from the message src/ai/interviews.py wrote.
  const review = !run?.live && !card && !mail && !insight && !weekly && kindOf(run) === 'interview' && run?.message
    ? parseInterviewReview(run.message) : null;
  const kits = !run?.live && !card && !mail && !insight && !weekly && !review && KITS_CARD.has(kindOf(run)) && run?.message ? parseKitsReady(run.message) : null;
  if (kits) kits.outcome = kitsOutcome(kits, run.log);
  const sites = !run?.live && !card && !mail && !insight && !weekly && !review && !kits && run?.message ? parseVisits(run.message) : null;   // Find jobs using your browser
  const reading = readingNow;
  show($('activity-help'), false);   // only a search card with few new jobs fills it
  let drawnCard = null;   // {empty}: a search that added nothing has no bottom (its top says so)
  if (card) drawnCard = renderRunCard(card, run);
  else if (mail) drawnCard = renderMailCard(mail, pendingMailQuestions(), lastAnswered());
  else if (insight) renderInsightCard(insight);
  else if (weekly) renderWeeklyCard(weekly);
  else if (review) renderInterviewCard(review);
  else if (kits) renderKitsCard(kits);
  else if (sites) renderVisitsCard({...sites, since: run.startedAt}, undefined, {list: !tabs});   // the step card above has the sites (parseSiteRows)
  else if (reading) renderCardSkeleton();
  // Nothing saved: no bottom; the panel's title says so and its footer offers Read again (pages/activity-result-top.js drawPlainTop).
  const unsaved = !card && !mail && !insight && !weekly && !review && !kits && !sites && !reading && unsavedRun(run);
  if (card || insight || weekly || mail || review || kits || sites) show($('activity-result'), false);  // the card shows the same, laid out
  show($('activity-card'), ((!!card || !!mail) && !drawnCard?.empty) || !!insight || !!weekly || !!review || !!kits || !!sites || reading);
  // The result in one line, for the card's top (run-result-card.js): a finding's headline moves up there (pages/activity-render.js hides it here when
  // the top shows it), a Gmail check's counts are the top's, an employers or today's-list card says its number.
  const headline = insight || weekly || review || kits ? $('activity-card').querySelector('.insight-head .insight-title') : null;
  const title = card?.kind === 'scout' ? WORDS.scout(card) : card && kindOf(run) === 'today' ? WORDS.today(card) : drawnCard?.title || headline?.textContent || '';
  return {card, mail, insight, weekly, review, kits, sites, reading, unsaved, drawnCard, title, headline, asks: drawnCard?.asks || 0, summary: drawnCard?.summary || ''};
}
