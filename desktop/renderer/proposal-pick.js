import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
// The proposed answer for a field the form still has empty (no DOM: the session page's row asks this, a test feeds it every source).
// In order: what the fill proposed for that field (a value the form did not take); else, when the field asks for a contact detail
// (the extension knew it, or Claude read the label: lib/contact-keys.js), your saved detail, then the CV's (or the Profile's) proposal; else an empty
// box that keeps what you type for every form. null: nothing to propose (the row stays "Open in form"). `source` is one of
// lib/proposal-use.js SOURCES, or fill_knockout (a likely answer to a knockout question, `knockouts`: lib/knockout-counts.js): what the session page counts when the row is shown and used.
const NAMES = {phone: 'helperRest.phone', street: 'helperRest.street', postal_code: 'helperRest.postalCode', location: 'helperRest.town', birth_date: 'helperRest.birthDate',
  place_of_origin: 'helperRest.originPlace', salutation: 'helperRest.salutation', first_name: 'helperRest.firstName', last_name: 'helperRest.lastName', email: 'helperRest.email'};
// Why (19 Dec 2026, owner's 0.9.71 retest A07): Geneva was offered for a yes/no office question the fill reported no proposal for; the field's own choices
// (`choices`, the form's report) now hold any detail proposed for it to the form's options (onChoices, then lib/option-pick.js), whatever named the detail.
export function pickProposal(ask = {}) {
  const reported = (ask.proposals || []).find(item => item.label === ask.label)?.options || [];
  const proposal = proposalOf(ask), options = reported.length ? reported : (ask.choices || []).find(item => item.label === ask.label)?.options || [];
  return proposal && options.length ? {...proposal, options} : proposal;
}
// A menu's row proposes one of the form's own choices (owner, 8 Oct 2026: "Monsieur" was typed into a Madam/Sir menu): the same text is
// taken as it is; `choice` is what lib/option-pick.js found means the same (undefined: not asked yet; '': none does). When none does, the row
// is no longer that detail (key ''): what the person picks answers the question only, never saved as the detail (review of #4928: "Yes" as the town).
export function onChoices(proposal, choice) {
  if (!proposal?.options?.length || !proposal.value) return proposal;
  const same = proposal.options.find(option => option.trim().toLowerCase() === proposal.value.trim().toLowerCase());
  if (same) return {...proposal, value: same};
  if (choice === undefined) return {...proposal, value: '', waiting: true, original: proposal.value};
  return choice ? {...proposal, value: choice, original: proposal.value, from: t('helperRest.proposalFormValue', {from: proposal.from, value: proposal.value})}
    : {...proposal, value: '', key: '', original: proposal.value, from: t('helperRest.proposalNoChoice', {value: proposal.value})};
}
function proposalOf({proposals = [], knockouts = [], label, key = '', contact = {}, cv = []} = {}) {
  const found = proposals.find(proposal => proposal.label === label);
  if (found?.value) return {value: found.value, key: found.key || key || '', source: !found.guess ? 'fill_tried' : knockouts.includes(label) ? 'fill_knockout' : 'fill_guess',
    from: found.guess ? t('helperRest.likelyAnswer') : t('helperRest.fillNotTaken')};
  const wants = found?.key || key;
  if (!wants) return null;
  if (String(contact?.[wants] || '').trim()) return {value: contact[wants], key: wants, source: 'details', from: t('helperRest.fromDetails')};
  const mine = cv.find(proposal => proposal.field === wants);
  if (mine) return {value: mine.value, key: wants, source: mine.source === 'profile' ? 'profile' : 'cv', from: mine.source === 'profile' ? t('helperRest.fromProfileCheck') : mine.sure ? t('helperRest.fromCv') : t('helperRest.fromCvCheck')};
  return {value: '', key: wants, source: 'empty', from: t('helperRest.oneDetail', {detail: t(NAMES[wants] || 'helperRest.detail')})};
}

// What the person has picked or typed in a row's box, kept outside the box: the session page redraws a row many times (proposals,
// contact, the choice lookup arrive late) and a new box starts from the proposal, so a pick made a moment before Use read "" and
// the row said "Write an answer first" (applyflows run 40526061842, 27 Oct 2026). One owner per row key; changed only by the person
// (`note`) or by Use (`forget`, the form has it now).
export function rowPicks() {
  const picked = new Map();
  return {
    note: (key, value) => { if (value) picked.set(key, value); else picked.delete(key); },   // an emptied box goes back to the proposal
    start: (key, fallback) => picked.has(key) ? picked.get(key) : fallback,
    forget: key => { picked.delete(key); },
  };
}

// Which detail each label asks for, asked of Claude once per label (lib/contact-keys.js), the labels of one redraw in one call.
// A label stays "asked" until its answer comes: a redraw while Claude reads it must not pay for it again (8 Oct 2026, the live-test
// twin: "Localité" was sent twice, 0.1 s apart). ask(labels) -> Promise<{label: key}>; onAnswer() redraws.
export function keyAsker(ask, onAnswer = () => {}, delay = 200) {
  const keyOf = new Map(), queued = new Set(), waiting = new Set();
  let timer = null;
  const request = label => {
    if (keyOf.has(label) || queued.has(label) || waiting.has(label) || /^\d+ more fields?$/.test(label)) return;
    queued.add(label);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const labels = [...queued];
      queued.clear();
      for (const one of labels) waiting.add(one);
      const settle = keys => { for (const one of labels) { keyOf.set(one, keys?.[one] || ''); waiting.delete(one); } onAnswer(); };
      Promise.resolve().then(() => ask(labels)).then(settle, () => settle({}));
    }, delay);
  };
  return {request, key: label => keyOf.get(label) || '', known: label => keyOf.has(label)};
}
