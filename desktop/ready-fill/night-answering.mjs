// What a server run's stand-in answers with the night's AI: the form's answers, what a page is, and which of a menu's choices is meant. One place, so no kind of run misses one (23 Dec 2026).
import {answererFor, siteClient} from './night-ai.mjs';
import {bannerAnswer, menuChoiceAnswer, popupAnswer} from './menu-choice.mjs';
import {pageKindAnswer} from './read-night.mjs';

/** -> {answer, pageKind, pickChoice, dismissPopup, cookieButtons} for createStandIn, from the batch's facts and the site's AI. `client` and `answer` when the caller already made them. Never throws for a batch without facts. */
export async function answeringFor({batch, site, token, fetchImpl = fetch, client = siteClient({site, token, fetchImpl}), answer = null}) {
  return {answer: answer || await answererFor({batch, site, token, fetchImpl}), pageKind: pageKindAnswer(client), pickChoice: menuChoiceAnswer(client, batch.contact), dismissPopup: popupAnswer(client), cookieButtons: bannerAnswer(client)};
}
