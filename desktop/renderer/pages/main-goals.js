// Strategy → Main goals (owner, 18 Oct 2026, UI redesign B, mockup 03 + decisions 1, 2 and 4): three tiles, Target roles · Target level · Minimum salary
// (Work mode was one until 14 Dec 2026: the Locations card's first question is where it is asked; page-parts.js summaryTiles: one column, a fact per row, owner 25 Oct 2026; the salary with its currency and period said), a "From Your details" row with
// Languages and Work eligibility as recorded there (page-parts.js referenceRow: read-only, never goals), and one editor behind Edit: the roles list, then each
// goal with its kind's control (goal-kinds.js). Saved by Strategy's page bar (strategy-cards.js): roles to Search settings, goals to the Profile
// (lib/goals.js; Target level also sets the search's level, lib/goal-level.js). Guarded by test/unit/renderer/main-goals.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {editRows} from '../card-shell.js';
import {referenceRow, summaryTiles} from '../page-parts.js';
import {answerControl} from '../question-control.js';
import {formatFor} from '../question-kind.js';
import {GOAL_KINDS} from '../goal-kinds.js';
import {goalNote, roleFamilies, salaryWords, detailsLine} from '../strategy-parts.js';
import {$} from './core.js';
import {openSetting} from './settings.js';
import {titleCase} from './strategy-review.js';
import {inDraft} from '../strategy-sink.js';
import {strategyState} from './strategy-state.js';
import {GOAL_LABELS, cardHeader, changed, drafts, isOpen} from './strategy-cards.js';
import {draftEntries, listChips} from './strategy-targets.js';

const TILES = [['roles', 'briefcase', t('pagesStrategy.targetRoles')], ['seniority', 'user', t('pagesExtraLabels.targetLevel')], ['minimum_salary', 'coins', t('pagesExtraLabels.minimumSalary')]];
const TONES = {roles: 'violet', seniority: 'info', minimum_salary: 'warn'};

// The saved goals, a Profile written before the goals rows standing in with its Compensation line and the search's level.
function savedGoals() {
  const data = strategyState.lastStrategy || {};
  return {...(data.goals || {}), minimum_salary: data.goals?.minimum_salary || data.compensation || '',
    seniority: data.goals?.seniority || (data.level ? titleCase(data.level) : '')};
}
const goalNow = key => (key in (strategyState.goalEdits || {}) ? strategyState.goalEdits[key] : savedGoals()[key] || '');

// Target roles as read: the role families' first titles, the draft included, "+N more" for the rest.
function rolesValue() {
  const titles = roleFamilies(draftEntries('roles')).flatMap(family => family.entries.map(entry => titleCase(entry.label)));
  if (!titles.length) return {text: '', note: t('pagesAuditSecond.a135')};
  return {text: titles.slice(0, 3).join(' · '), more: titles.length > 3 ? t('pagesShortReady.m231', {"value1": titles.length - 3}) : '', title: titles.join(', ')};
}
function tileValue(key) {
  if (key === 'roles') return rolesValue();
  const {text, note} = goalNote(key, goalNow(key));
  // A status beside the value, its words on hover (owner: no lone grey line under a value).
  if (key === 'minimum_salary') {
    const words = salaryWords(text);
    if (note === 'estimated') return {text: words.text, badge: {text: t('pagesStrategy.estimated'), title: t('pagesStrategy.estimateConfirm')}};
    return {text: words.text, ...(words.note ? {badge: {text: t('pagesStrategy.asWritten'), tone: 'neutral', title: words.note}} : {})};
  }
  const shown = GOAL_KINDS[key]?.read && text ? GOAL_KINDS[key].read(text) || text : text;
  return {text: shown};
}

const tiles = () => summaryTiles(TILES.map(([key, glyph, label]) => {
  const {text, note, title, more, badge} = tileValue(key);
  return {key, icon: glyph, tone: TONES[key], label, value: text, note, title, more, badge};
}), {divided: true});

// Languages and Work eligibility as Your details recorded them (owner, 18 Oct 2026: "Show the actual recorded eligibility without inferring broader work
// rights"): the shared reference row (page-parts.js), the one link to where they are edited.
function fromDetails() {
  const details = strategyState.lastStrategy?.details, words = detailsLine(details, savedGoals().languages);
  if (!words) return null;
  const section = details?.languages?.length || savedGoals().languages ? 'languages' : 'eligibility';   // the first fact the line names
  const row = referenceRow({text: words, open: () => openSetting(section)});
  if (inDraft()) row.querySelector('button')?.remove();   // setup: the draft's languages, no Your details to open yet
  return row;
}

function editor() {
  const rows = [{label: t('pagesStrategy.targetRoles'), control: listChips('roles', t('pagesExtraLabels.addTitle')), hint: t('pagesStrategy.roleHelp')}];
  for (const [key, , label] of TILES.slice(1)) {
    const kind = GOAL_KINDS[key], saved = savedGoals()[key] || '';
    const format = formatFor({marked: {kind: kind.kind, options: kind.options || []}});
    const now = goalNow(key), shown = kind.read ? kind.read(now) || now : now;
    const control = answerControl(format, shown, next => {
      if (String(next || '').trim() && String(next).trim() !== saved) drafts().goalEdits[key] = String(next).trim(); else delete drafts().goalEdits[key];
      changed();
    }, {ariaLabel: GOAL_LABELS[key] || label, chips: kind.chips});
    rows.push({label, control, hint: key === 'seniority' ? t('pagesStrategy.levelHelp') : ''});
  }
  const box = el('div', 'card-editor');
  box.append(editRows(rows));
  return box;
}

export function renderMainGoals() {
  const host = $('strategy-main-goals');
  if (!host) return;
  const card = el('section', `card main-goals${isOpen('goals') ? ' is-editing' : ''}`);
  card.dataset.card = 'goals';
  const read = el('div', 'card-read');
  read.append(tiles(), ...[fromDetails()].filter(Boolean));
  card.append(cardHeader('goals', 'target', 'signal', t('pagesCommon.mainGoals'), t('pagesStrategy.scoredAgainst'), card), read, ...(isOpen('goals') ? [editor()] : []));
  host.replaceChildren(card);
}
