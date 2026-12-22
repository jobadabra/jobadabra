// Application → Preparation: what the app drafted for the application: the kit (check before sending, lead with, form answers:
// each copyable) and the interview preparation. The cover letter and the tailored CV are in the Documents tab (tab-documents.js). Not drafted yet: a state card.
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {checkPill} from '../no-mark.js';
import {allAnswers} from '../job-page-view.js';
import {answerRow, bullets, columns, copyButton, detailList, group, interviewPrepView, section, signCard} from './parts.js';
import {jobQuestionsView} from './application-questions.js';
import {ownKeyHint} from '../own-key-hint.js';
import {shared} from '../pages/shared.js';

const bare = title => String(title || '').replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '');   // an older kit's own heading, without its emoji

// What the draft was written from, by the kit's own first line (src/ai/kit.py), never the model's name: it says nothing a person acts on.
const madeFrom = intro => (/No form read/.test(intro) ? t('helpers.draftNoForm') : /Form questions read/.test(intro) ? t('helpers.draftFromForm') : t('helpers.draftReview'));

function kitMain(kit) {
  if (kit.groups) return kit.groups.map(part => group(bare(part.title), part.lines));
  const parts = [];
  if (kit.ineligible) parts.push(el('div', 'callout tone-bad', t('helpers.notEligible', {reason: kit.ineligible})));
  if (kit.check.length) { const box = el('div', 'jd-box'); box.append(bullets(kit.check)); parts.push(section(t('helpers.checkSending'), [box])); }
  if (kit.answers.length) parts.push(section(t('helpers.formAnswers'), kit.answers.map(item => answerRow({...item, marks: item.review ? [checkPill()] : []})), copyButton(allAnswers(kit.answers), t('helpers.copyAll'), 'secondary')));
  return parts;
}

// The kit's status card. Sent: the draft is history, and only a record of the form itself (captured "Form") can say what went out.
function kitStatus(kit, submitted, applied) {
  if (!submitted && !applied) return signCard({sign: 'warn', icon: 'edit', title: t('helpers.draftTitle'), text: madeFrom(kit.intro || '')});
  return signCard({icon: 'edit', title: t('helpers.draftKept'), text: t(submitted?.captured === 'Form' ? 'helpers.draftKeptText' : 'helpers.draftsOnly')});
}

/** The Preparation part's nodes, from the drawer's context: `parts` (job-page-view.js pageParts: the kit, the interview preparation, the sent record) and `page` (its application row). Nothing prepared: one "Not prepared" card. */
export function preparationView({job, parts, page}) {
  const kit = parts.kit, main = [...(kit ? kitMain(kit) : []), ...interviewPrepView({groups: {prep: parts.groups.prep.map(part => ({...part, title: bare(part.title)}))}}), ...jobQuestionsView(job)];
  const lead = kit?.lead?.length ? [section(t('helpers.leadWith'), [bullets(kit.lead)])] : [];
  const filled = main.length + lead.length > 0 && (parts.has.application || parts.groups.prep.length > 0);
  if (!filled) return [signCard({icon: 'file', title: t('helpers.notPrepared'), text: t('helpers.notPreparedText')})];
  const about = [[t('helpers.role'), job?.title], [t('helpers.company'), job?.company]].filter(([, value]) => value);
  const status = kit ? [kitStatus(kit, parts.submitted, page?.app?.applied_on)] : [];
  // The kit was written by the engine now in charge: on Free AI, a one-time hint that an own key writes stronger (own-key-hint.js).
  const hint = kit && ownKeyHint(shared.state, {openSettings: () => import('../pages/settings.js').then(({openSetting}) => openSetting('ai'))});
  return [...status, columns(main, [...lead, ...(about.length ? [section(t('helpers.details'), [detailList(about)])] : [])]), ...(hint ? [hint] : [])];
}
