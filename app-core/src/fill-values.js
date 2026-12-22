// The value beside each field of a fill's record (Reports → Form fills), kept only in the person's own store: never a password, a one-time code or a key (owner, 22 Dec 2026).
// Guarded by desktop/test/guards/safety/fill-values-private.test.js; the Python reader of past fills (src/stores/notion_run_body.py) applies the same two rules.

// Safety floor, any of our languages: a box asking for a secret is never recorded, whatever it holds.
const SECRET_LABEL = /passw|passcode|passwort|kennwort|mot de passe|contraseña|senha|parol|пароль|one.?time|\botp\b|verification code|security code|\bpin\b|secret|token|api.?key|\bcvv\b|\bcvc\b|\biban\b|captcha|passport.{0,4}(?:no\b|num|n°|nr)|identity (?:card|number)|national id|social security|\bssn\b|\bahv\b|\bavs\b|national insurance|tax (?:id|number)|bank (?:account|details)|account number|sort code|routing number|card number|\bbic\b|steuernummer|steuer-?id|sozialversicherung|ausweisnummer|kontonummer|sécurité sociale|numéro de (?:passeport|compte|carte)/i;
const looksLikeKey = text => /^[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?$/.test(text) || /^[A-Za-z0-9_+/=-]{24,}$/.test(text) && /\d/.test(text) && /[A-Za-z]/.test(text);

/** A value fit to keep beside `label`, at most 300 characters; null for a secret or nothing. */
export function keptValue(label, value) {
  const text = String(value ?? '').trim();
  return !text || SECRET_LABEL.test(String(label || '')) || looksLikeKey(text) ? null : text.slice(0, 300);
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
  return (run.trace || []).map(row => {
    const key = String(row.label || '').slice(0, 200), read = queue.get(key)?.shift();
    return row.outcome === 'filled' ? keptValue(row.label, read ?? (row.type === 'file' ? '' : answered.get(key))) : null;
  });
}

// A voluntary question about the person (gender, origin, disability, veteran status): the privacy floor for a choice they made themselves, read at Send. Only that it was answered is kept.
const ABOUT_PERSON = /gender|\bsex\b|sexual|orientation|pronoun|transgender|ethnic|\brac(?:e|ial)\b|hispanic|latin[oax]\b|disab|veteran|military|religio|geschlecht|behinder|schwerbehind|sexe|handicap|origine ethnique|género|discapacidad/i;

/**
 * A fill's kept rows with what the form held at Send (`held`, [{label, value}]): a box read then has that value, one not read keeps the fill's (a form that cleared itself loses nothing),
 * and a box the fill never listed is added as the person's own. The same privacy rules as above.
 */
export function withHeld(rows, held) {
  const queue = new Map(), key = label => String(label || '').slice(0, 200);
  for (const each of held.slice(0, 90)) { const value = keptValue(each?.label, each?.value); if (value !== null) queue.set(key(each.label), [...(queue.get(key(each.label)) || []), value]); }
  const next = (rows || []).map(row => { const value = queue.get(key(row.label))?.shift(); return value === undefined || value === row.value ? row : {...row, outcome: 'filled', value: ABOUT_PERSON.test(row.label) ? 'Answered' : value}; });
  const known = new Set(next.map(row => row.value));
  const added = [...queue].flatMap(([label, values]) => values.filter(value => label && !known.has(value)).map(value => ({value: ABOUT_PERSON.test(label) ? 'Answered' : value, label, required: false, source: 'you', outcome: 'filled', confidence: '', reason: ''})));
  return [...next, ...added].slice(0, 90);
}
