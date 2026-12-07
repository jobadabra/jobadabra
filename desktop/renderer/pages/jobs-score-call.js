// Jobs' scores-to-refresh surface (owner, 2 Nov 2026; moved 5 Nov 2026: "let's move this into this card"): the old-scores notice and its Re-score button are a row of the Jobs bar
// (rescore-entry.js, drawn by pages/focus-suggestions.js); "N jobs are not scored yet" is one too since 8 Dec 2026 (renderer/jobs-notices.js), and a re-score has its own card
// (#rescore-card, drawn while <body data-rescoring> shows it). The count and the running state are pages/rescore-run.js's, the words rescore-words.js's: the same as Strategy's notice.
// Guarded by test/unit/renderer/rescore-call.test.js and desktop/integration/app/screen-jobs-rescore.test.js.
import '../../i18n/screens-pages.js';
import {el} from '../components.js';
import {$} from './core.js';
import {rescoringLead, rescoringTitle} from '../rescore-words.js';
import {rescoring} from './rescore-run.js';
import {setNoticeCount} from '../jobs-notices.js';

/** Set the not-scored item and draw the re-score card from the state. unscored: how many open jobs have no score yet; searching: the Find jobs card is on "Finding jobs…". */
export function paintScoreCall(unscored, searching) {
  const running = rescoring();
  setNoticeCount('unscored', unscored >= 5 && !searching && !running ? unscored : 0);   // while a search runs they are being scored: the card on top says so
  const card = $('rescore-card');
  if (running) {
    const head = el('div', 'find-head');
    head.append(Object.assign(el('span', 'spinner'), {ariaHidden: 'true'}), el('h3', 'find-title', rescoringTitle(running.count)));
    card.replaceChildren(head, el('p', 'muted find-lead', rescoringLead));
  } else card.replaceChildren();
}
