// Apply triage: turns one form read into the highest apply mode that job can take. Pure, no AI, no I/O.

/**
 * Whether a read is a form whose required questions are read and matched against your saved details: a simple form, or a form that may need a check (its questions still
 * decide whether it can be applied to automatically once the check is done). Why (14 Nov 2026, #4325, owner: "So it doesn't really work"): a "check" read skipped the match, so
 * the drawer never said which answers were missing. The one test every reader of the match uses (lib/triage-read.js, lib/apply-readiness.js, lib/apply-check-first.js, pages/jobs-triage.js). Pure.
 */
export const readsQuestions = read => read?.simple === true || (read?.simple === false && read.why === 'check');
/** Whether a read still has to be matched: it has required questions and nobody compared them with the saved details yet. The one rule of every check (one job, a held batch, the Jobs check). Pure. */
export const needsMatch = read => readsQuestions(read) && read.questions?.length > 0 && !read.match;

/** A read's required questions and the positions of choice controls and consent-capable controls. Every caller of the match builds its input here. */
export const askedOf = (url, read) => ({url, questions: read.questions, ...(read.picks?.length ? {picks: read.picks} : {}), ...(read.consentControls?.length ? {consentControls: read.consentControls} : {})});

/**
 * Whether the person can answer an open item of a check here: not what only the application's own form takes (a consent, a one-job question). The one rule of every
 * "answers needed" count. Why (2 Jan 2027, seen on 0.9.129): one job read "5 answers needed" on Jobs and "1 question" under Applying.
 */
export const answerableHere = item => !item?.formOnly;

/** The two saved settings a consent depends on, read one way: an absent one is on. */
export const consentSettings = settings => ({acceptConsents: settings?.acceptConsents !== false, clickDropdowns: settings?.clickDropdowns !== false});
/**
 * The one rule: whether a stored consent fact `{label, ordinary, control}` is covered by the CURRENT settings. A tick box needs Consent boxes on; a choice (a native select or a custom menu: the read cannot tell them apart, so
 * the person answers a native one too while drop-downs are off) needs it and Click drop-downs on; any other or unknown control, and any consent that is not ordinary, stays the person's. Pure.
 */
export function consentCovered(fact, settings) {
  const {acceptConsents, clickDropdowns} = consentSettings(settings);
  return fact?.ordinary === true && acceptConsents && (fact.control === 'tick' || (fact.control === 'choice' && clickDropdowns));
}
/** A readiness match as the current settings see it: the stored consent facts the rule does not cover join `missing`. Nothing about the settings is ever stored. */
export function consentMatch(match, settings) {
  if (!match?.consents?.length) return match;
  const kept = new Set(match.consents.map(fact => fact.label));   // a consent is either a fact here or an owner-only item in `missing`, never both: an earlier projection is replaced
  const open = match.consents.filter(fact => !consentCovered(fact, settings)).map(({label}) => ({kind: 'answer', label, asked: label, formOnly: true}));
  return {...match, missing: [...match.missing.filter(item => !kept.has(item.label)), ...open]};
}

/** Apply the preference to a fresh or stored check while leaving the form read intact. */
export function consentRead(read, settings) {
  const match = consentMatch(read?.match, settings);
  return match === read?.match ? read : {...read, match};
}

/** Whether a simple form only waits for that comparison: its questions are read, nothing is known to be missing, and the AI has not judged them all (it was busy, or Stop came first). The app asks again by itself (lib/pending-match.js), so the person has nothing to do. Pure. */
export const awaitsMatch = read => read?.questions?.length > 0 && modeOfRead(read).reason === 'answers not checked';

/**
 * The highest apply mode a read form allows, with the reason the chip shows.
 * Order: not eligible is skipped; a captcha, a login wall or an account to create needs the person (Standard); then the read's own verdict:
 * the light look says `simple` (a simple form is Full automation, any other named reason needs the person: the form's shape decides, no answer plan was made, owner 7 Nov 2026);
 * a judge-based read (the demo, an older extension) says allFactsSaved: answers that are not all saved facts go to fill (the person reviews and submits), otherwise Full automation can take it.
 * `read` = {eligible, captcha, login, accountCreation, allFactsSaved, simple?, why?}; a missing flag counts as the unsafe answer.
 * @returns {{mode: 'auto'|'fill'|'check'|'none', reason: string}}
 */
export function modeOfRead(read) {
  read = read || {};   // a failed read (null) is a missing read, so it takes the unsafe answer too
  if (read.unreadable === true) return {mode: 'none', reason: 'unreadable'};   // a read that could not be made is never a mode a batch can take
  if (read.eligible !== true) return {mode: 'none', reason: 'not eligible'};
  if (read.captcha !== false) return {mode: 'check', reason: read.why === 'check' ? 'check' : 'captcha'}; // words-ok: the read's own flag, not a page word list
  if (read.login !== false) return {mode: 'check', reason: 'login wall'}; // words-ok: the read's own flag, not a page word list
  if (read.accountCreation !== false) return {mode: 'check', reason: 'asks you to create an account'};
  // Why (7 Nov 2026, owner, #3519: "to understand if it's a simple form and can be submitted automatically"): the light read has no answer plan, so its own verdict decides here: anything but a simple form needs the person; a simple form is auto only when the check's one match judged every required question (L2b, owner 7 Nov 2026), else fill (details missing, answers not checked).
  // L2b (owner 7 Nov 2026: "Simple form, but can or not be applied automatically"): the check's one match of the form's required questions says what saved details it lacks; no match (AI off, no questions) leaves it as it was.
  if (read.simple === true) {
    if (read.match?.missing?.length) return {mode: 'fill', reason: 'needs your details'};
    if (read.match?.unnamed > 0) return {mode: 'fill', reason: 'a box without a question'};   // a required box the page left unnamed cannot be judged, now or on a re-check
    // Not judged = not read on a guess (review of L2b): a form with required questions that were not all judged (the AI was off or busy, the match never ran, the page refused the label read) is not "can apply automatically".
    const asked = read.questions === null || read.questions?.length > 0;
    if (asked && read.match?.unjudged !== 0) return {mode: 'fill', reason: 'answers not checked'};
    return {mode: 'auto', reason: 'a simple form'};
  }
  if (read.simple === false) return {mode: 'check', reason: read.why || 'not a simple form'};
  if (read.allFactsSaved !== true) return {mode: 'fill', reason: 'answers you have not saved'};
  return {mode: 'auto', reason: 'every answer is a saved fact'};
}

/**
 * What account a job's application asks for, from the same read (owner, 13 Nov 2026: "mark the jobs that requires an account"), drawn as "Account needed" (renderer/account-chip.js).
 * Only an explicit `true` counts: an unknown flag (null, not checked yet) shows nothing, since not judged = not read on a guess (the mode table above reads unknown as unsafe; a chip must not).
 * `route`: the job's apply route (src/desktop_jobs.py row `apply_route`). Why (14 Nov 2026, owner, asked via AskUserQuestion: "LinkedIn Easy Apply"): 'linkedin', LinkedIn's own job page
 * saying Easy Apply (#4173), is the LinkedIn account it needs: that one chip, before any read, since the read of a LinkedIn page is LinkedIn's and the account is the same. Pure.
 * @returns {{kind: 'site', why: 'sign-in'|'create'} | {kind: 'linkedin', why: 'easy-apply'} | null}
 */
export function accountNeed(read, route = '') {
  if (route === 'linkedin') return {kind: 'linkedin', why: 'easy-apply'};   // words-ok: the store's own route key (src/stores/matches_sync.py ROUTES), not a page word
  if (!read || read.unreadable === true) return null;
  if (read.login === true) return {kind: 'site', why: 'sign-in'}; // words-ok: the read's own flag, not a page word list
  if (read.accountCreation === true) return {kind: 'site', why: 'create'};
  return null;
}
