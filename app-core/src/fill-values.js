// The value beside each field of a fill's record (Reports → Form fills), kept only in the person's own store: never a password, a one-time code or a key (owner, 22 Dec 2026).
// Guarded by desktop/test/guards/safety/fill-values-private.test.js; the Python reader of past fills (src/stores/notion_run_body.py) applies the same two rules.

// Safety floor, any of our languages: a box asking for a secret is never recorded, whatever it holds.
const SECRET_LABEL = /passw|passcode|passwort|kennwort|mot de passe|contraseña|senha|parol|пароль|one.?time|\botp\b|verification code|security code|\bpin\b|secret|token|api.?key|\bcvv\b|\bcvc\b|\biban\b|captcha|passport.{0,4}(?:no\b|num|n°|nr)|identity (?:card|number)|national id|social security|\bssn\b|\bahv\b|\bavs\b|national insurance|tax (?:id|number)|bank (?:account|details)|account number|sort code|routing number|card number|\bbic\b|steuernummer|steuer-?id|sozialversicherung|ausweisnummer|kontonummer|sécurité sociale|numéro de (?:passeport|compte|carte)/i;
const looksLikeKey = text => /^[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?$/.test(text) || /^[A-Za-z0-9_+/=-]{24,}$/.test(text) && /\d/.test(text) && /[A-Za-z]/.test(text);

// The longest a value is kept, the same in extension/page/fill-read.js and src/stores/notion_run_body.py: a long own answer is kept whole (the usual long box takes 1,000-2,000 characters).
// This Mac has no limit of its own; Notion's Data column holds 100 pieces of 1,900, so a record that would not fit has its longest values shortened (extension-run-record.js notionExtras).
export const KEPT_CHARS = 2000;

const hiddenOf = list => new Set((Array.isArray(list) ? list : []).map(label => String(label || '').slice(0, 200)));
/** `run` without the answers its debug data holds for the fields named private (`run.private`, their labels). */
export function withoutPrivate(run) {
  const hidden = hiddenOf(run.private);
  if (!hidden.size || !run.debug?.answers) return run;
  const ids = new Set((run.debug.form || []).filter(field => hidden.has(String(field.label || '').slice(0, 200))).map(field => field.field));
  return { ...run, debug: { ...run.debug, answers: run.debug.answers.map(answer => (ids.has(answer.field) ? { ...answer, value: '' } : answer)) } };
}

/** True when the label asks for a secret (the floor above). */
export const secretLabel = label => SECRET_LABEL.test(String(label || ''));

/** A value fit to keep beside `label`, at most KEPT_CHARS; null for a secret or nothing. */
export function keptValue(label, value) {
  const text = String(value ?? '').trim();
  return !text || SECRET_LABEL.test(String(label || '')) || looksLikeKey(text) ? null : text.slice(0, KEPT_CHARS);
}

/**
 * A fill's rows (run.trace) -> the value of each, in order, or null ("Not recorded"): what the page held after the fill (run.values, [{label, value}]), else the answer the fill gave that
 * field (run.debug.answers, joined to the form's labels). A row left empty has none. Two boxes with one label take their values in page order.
 */
export function valuesOf(run) {
  const queue = new Map(), put = (label, value) => { const key = String(label || '').slice(0, 200); queue.set(key, [...(queue.get(key) || []), value]); };
  for (const each of Array.isArray(run.values) ? run.values : []) put(each?.label, each?.value);
  const given = new Map((run.debug?.answers || []).map(answer => [answer.field, answer.value]));
  const answered = new Map((run.debug?.form || []).filter(field => given.has(field.field)).map(field => [String(field.label || '').slice(0, 200), given.get(field.field)]));
  const hidden = hiddenOf(run.private);
  return (run.trace || []).map(row => {
    const key = String(row.label || '').slice(0, 200), read = queue.get(key)?.shift();
    return row.outcome === 'filled' && !hidden.has(key) ? keptValue(row.label, read ?? (row.type === 'file' ? '' : answered.get(key))) : null;
  });
}

// A voluntary question about the person (the owner's list of private topics, 31 Dec 2026): the privacy floor for a choice they made themselves, read at Send. Only that it was answered is kept.
// A word match in EN, DE, FR and ES, tight on purpose: "European Union", a genetics laboratory or health insurance software are ordinary answers.
const ABOUT_PERSON = new RegExp([
  /gender|\bsex\b|sexual|sexuelle|orientation|pronoun|transgender|ethnic|\brac(?:e|ial)\b|hispanic|latin[oax]\b|disab|veteran|military|geschlecht|behinder|schwerbehind|sexe|handicap|origine ethnique|género|discapacidad/,
  /religi|konfession|philosophical (?:belief|conviction)|weltanschauung|convictions? philosophiques?|(?:creencias|convicciones) filosóficas/,
  /health (?:condition|problem|issue|status)|medical (?:condition|history)|illness|pregnan|gesundheit(?:szustand|liche)|krankheit|schwanger|état de santé|problème de santé|maladie|enceinte|estado de salud|problema de salud|enfermedad|embaraz/,
  /political (?:opinion|view|affiliation|belief|party)|politische (?:meinung|überzeugung|ansicht)|partei(?:mitglied|zugehörigkeit)|opinions? politiques?|parti politique|opini(?:ón|ones) políticas?|afiliación política|partido político/,
  /(?:trade|labou?r)[- ]unions? member|union member|member of (?:a |an |any )?(?:(?:trade|labou?r)[- ])?union\b|gewerkschaft|\bsyndicat\b|syndicale?\b|syndiqué|sindica(?:l\b|to\b)/,
  /criminal (?:record|conviction|offen[cs]e|history)|convicted|felony|vorstrafe|vorbestraft|casier judiciaire|condamn|antecedentes penales|condenad/,
  /genetic (?:data|test|information|condition|disorder)|genetische[nr]? (?:daten|test|untersuchung|erkrankung)|(?:tests?|données|maladies?) génétiques?|(?:pruebas?|datos|enfermedad(?:es)?) genétic|biometric data|biometrische[n]? daten|données biométriques|datos biométricos/,
].map(part => part.source).join('|'), 'i');

/**
 * A fill's kept rows with what the form held at Send (`held`, [{label, value}]): a box read then has that value, one not read keeps the fill's (a form that cleared itself loses nothing),
 * and a box the fill never listed is added as the person's own. The same privacy rules as above.
 */
export function withHeld(rows, held, secret = []) {
  const stood = held.filter(each => typeof each?.accepted === 'boolean');
  if (!stood.length) return heldValues(rows, held, secret);
  const values = held.filter(each => !stood.includes(each));
  return withAccepted(heldValues(rows, values, secret), stood, new Set(values.map(each => String(each?.label || '').slice(0, 200))));
}

/** The source of a row the Consent boxes setting accepted (extension/page/fill-report.js). */
export const CONSENT_SETTING = 'your consent setting';
// What the page said at Send about each statement the setting accepted: still ours = accepted, for certain; taken back or changed = no longer ours, never listed as accepted for the person
// (owner, 23 Dec 2026). A statement the page said nothing about (an earlier step of the form) keeps its row with no `accepted`: it was ticked while filling, and that is all that is known.
function withAccepted(rows, stood, holding) {
  const said = new Map(stood.map(each => [String(each.label || '').slice(0, 2000), each.accepted]));
  return rows.map(row => {
    const still = row.source === CONSENT_SETTING ? said.get(row.label) : undefined;
    if (still === undefined) return row;
    if (still) return {...row, accepted: true};
    return {...row, source: 'you', ...(holding.has(row.label.slice(0, 200)) ? {} : {outcome: 'left', value: ''})};   // another option picked is the person's answer; an unticked box is none
  });
}

function heldValues(rows, held, secret) {
  const queue = new Map(), key = label => String(label || '').slice(0, 200), hidden = hiddenOf(secret);
  for (const each of held.slice(0, 90)) { const value = hidden.has(key(each?.label)) ? null : keptValue(each?.label, each?.value); if (value !== null) queue.set(key(each.label), [...(queue.get(key(each.label)) || []), value]); }
  const next = (rows || []).map(row => { const value = queue.get(key(row.label))?.shift(); return value === undefined || value === row.value ? row : {...row, outcome: 'filled', value: ABOUT_PERSON.test(row.label) ? 'Answered' : value}; });
  const known = new Set(next.map(row => row.value));
  const added = [...queue].flatMap(([label, values]) => values.filter(value => label && !known.has(value)).map(value => ({value: ABOUT_PERSON.test(label) ? 'Answered' : value, label, required: false, source: 'you', outcome: 'filled', confidence: '', reason: ''})));
  return [...next, ...added].slice(0, 90);
}
