// Which button of a popup closes it without agreeing to anything (owner, 9 Oct 2026: "it should close/handle any popup, no matter what flow or scenario").
// The page's structure finds the popup (extension/popup-page.js); Claude sees its text and its own buttons and answers with one of them, or none:
// none for a popup that is part of the task (a form, a choice that must be made, a sign-in) or when no button just closes it. The answer is kept per
// popup text and set of buttons. No AI, or none: nothing is pressed. Guarded by test/unit/main/popup-pick.test.js.
import {forget, keep, keptValue, readKept} from './kept-decisions.js';
import {distinct, reasonOf, twins} from './ai/schema.js';
export const MODEL = 'claude-haiku-5-5';
export const FILE = 'popup-picks.json';
const EFFECTS = ['closes_only', 'accepts_cookies', 'declines_consent', 'deletes_or_leaves', 'other'];
const norm = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();

const INSTRUCTIONS = `A popup is in the way of a web page the applicant is using to apply for a job. You see its text and its buttons. Return the one button that
gets rid of it WITHOUT agreeing to, accepting, subscribing to, signing in to, submitting or sending anything: a close or dismiss button ("No thanks",
"Not now", "x", "Close"), or, on a cookie notice, the button that refuses optional cookies or keeps only the necessary ones, never one that accepts
or allows cookies: a notice that offers no such refusal is left to the applicant. Copy the button exactly. Return "" when the popup is part of the task (an application form or question that
needs the person's answer, a sign-in, a robot check) or when no button simply closes it. A dialog that asks whether to continue with something that would replace or overwrite what the applicant already typed or attached ("your fields may be replaced, continue?") is closed with its cancel or close button, never its continue button. Never pick a button that agrees to terms, a privacy policy or the
processing of application data.
Also say what pressing that button does: "closes_only" (it just closes the popup, or refuses optional cookies on a cookie notice), "accepts_cookies" (it accepts or allows cookies), "declines_consent" (it declines or refuses a privacy statement, terms or the processing of application data),
"deletes_or_leaves" (it deletes or removes an account or data, withdraws or cancels an application, or signs out) or "other". Only a button that "closes_only" is ever pressed; when none does, return "".`;

const keyOf = (text, choices) => `${norm(text).slice(0, 120)}|${choices.map(item => norm(String(item).trim())).filter(Boolean).sort().join('|')}`;
// The page contradicted the kept answer (the popup is still there after its button was pressed): dropped, asked again next time.
export const forgetDismiss = (storage, {text = '', buttons = []}) => forget(storage, FILE, keyOf(text, (buttons || []).map(String).filter(item => item.trim()).slice(0, 20)));
// → {button, how: 'ai' | 'kept' | 'none'}; button '' when none is right (or no AI to ask).
export async function pickDismiss(storage, {text = '', buttons = []}, {client, log = () => {}} = {}) {
  const choices = (buttons || []).map(String).map(item => item.trim()).filter(Boolean).slice(0, 20);
  if (!choices.length) return {button: '', how: 'none'};
  const kept = readKept(storage, FILE), key = keyOf(text, choices), texts = distinct(choices);
  const sole = button => {   // the button to press, or '' when another reads the same
    if (!button || !twins(choices, button)) return button || '';
    log('extension', 'popup: two buttons share the same text: left alone', {buttons: choices.length});
    return '';
  };
  const known = keptValue(kept, key);   // young answers only; a contradicted one was forgotten (lib/kept-decisions.js)
  // A pick kept before the 'closes_only' floor (c8e0113), or while a cookie notice could be accepted here (A253, 23 Dec 2026), is not trusted, asked again (and kept anew with its effect).
  if (known.found && (!known.value || (kept[key]?.e === 'closes_only' && kept[key].floor === 2))) return {button: sole(choices.includes(known.value) ? known.value : ''), how: 'kept'};
  if (!client) return {button: '', how: 'none'};
  const started = Date.now();
  try {
    const response = await client.messages.create({model: MODEL, max_tokens: 8000, system: INSTRUCTIONS,
      messages: [{role: 'user', content: JSON.stringify({popup: String(text).slice(0, 600), buttons: texts})}],
      output_config: {format: {type: 'json_schema', schema: {type: 'object', additionalProperties: false, required: ['button', 'effect'],
        properties: {button: {type: 'string', enum: [...texts, '']}, effect: {type: 'string', enum: EFFECTS}}}}}});
    if (response.stop_reason === 'max_tokens') throw new Error('answer cut short');
    const answer = JSON.parse(response.content?.find(block => block.type === 'text')?.text || '{}');
    const picked = sole(choices.includes(answer.button) && answer.effect === 'closes_only' ? answer.button : '');   // the floor: a pick whose effect is not a plain close is not pressed, and not kept
    keep(storage, FILE, kept, key, picked, Date.now(), {e: answer.effect, floor: 2});
    log('extension', picked ? 'popup: a button closes it' : 'popup: left alone', {buttons: choices.length, ms: Date.now() - started});
    return {button: picked, how: 'ai'};
  } catch (error) {
    log('extension', `popup button not picked: ${reasonOf(error)}`, {buttons: choices.length});
    return {button: '', how: 'none'};
  }
}

// What each button of a cookie banner does (extension/consent.js, in any language): the page lists the banner's own buttons, Claude names one fixed effect for each, and the extension takes the least
// consent on offer: decline, else the settings, else close; accepting only where every button was judged and none of those exists (A253, 23 Dec 2026: "Manage preferences" and "Allow all" got "Allow all").
// Why one question for the whole banner: asked "which one rejects?", the menu picker (option-pick.js) named a settings, save or Back button in 4 of 8 banners. Labels only, kept per set of
// buttons for 30 days. No AI, or an answer that skips a button: not answered, and nothing is accepted. Guard: test/unit/main/cookie-buttons.test.js.
const COOKIE_FILE = 'cookie-buttons.json';
const COOKIE_EFFECTS = ['decline', 'settings', 'save', 'close', 'accept', 'other'];
const oneLine = text => String(text || '').replace(/\s+/g, ' ').trim();

const COOKIE_INSTRUCTIONS = `You see the labels of all buttons of one cookie banner on a web page, in any language. For each label say what pressing it does:
"decline": it refuses the cookies that are not necessary, or keeps only the necessary ones ("Reject all", "Only necessary", "Continue without accepting").
"settings": it opens the cookie settings, where each kind of cookie can be chosen ("Manage preferences", "Customise", "Options").
"save": it saves the choices as they are set now ("Confirm my choices", "Save settings", "Allow selection").
"close": it only closes the banner without choosing ("x", "Close").
"accept": it accepts cookies, or only agrees with the notice ("Accept", "Allow all", "OK", "Got it").
"other": anything else: more information, a policy, a list of partners, a language, back, a tab, a button of the page that is not about cookies.
A label that both accepts all and closes is "accept". When you are unsure between "accept" and anything else, say "accept". Return every label once, copied exactly.`;

const labelsOf = buttons => [...new Set((Array.isArray(buttons) ? buttons : []).map(oneLine).filter(Boolean))].slice(0, 40);
const bannerKey = choices => choices.map(item => item.toLowerCase()).sort().join('|');
// The page contradicted the kept answer (the banner is still there after its button was pressed): dropped, asked again next time.
export const forgetCookieButtons = (storage, buttons) => forget(storage, COOKIE_FILE, bannerKey(labelsOf(buttons)));
/** Checked here: every button judged once, with a known effect. -> {label: effect} or null. */
function effectsOf(choices, said) {
  const rows = new Map((Array.isArray(said?.buttons) ? said.buttons : []).map(row => [oneLine(row?.label), row?.does]));
  return choices.every(label => COOKIE_EFFECTS.includes(rows.get(label))) ? Object.fromEntries(choices.map(label => [label, rows.get(label)])) : null;
}
/** -> {does: {label: effect}, how: 'ai' | 'kept' | 'none'}; 'none': not answered, `does` is empty. */
export async function readCookieButtons(storage, {buttons = []}, {client, log = () => {}} = {}) {
  const choices = labelsOf(buttons);
  if (!choices.length) return {does: {}, how: 'none'};
  const kept = readKept(storage, COOKIE_FILE), key = bannerKey(choices), known = keptValue(kept, key);
  if (known.found) { const does = effectsOf(choices, JSON.parse(known.value)); if (does) return {does, how: 'kept'}; }
  if (!client) return {does: {}, how: 'none'};
  const started = Date.now();
  try {
    const response = await client.messages.create({model: MODEL, max_tokens: 8000, system: COOKIE_INSTRUCTIONS, messages: [{role: 'user', content: JSON.stringify({buttons: choices})}],
      output_config: {format: {type: 'json_schema', schema: {type: 'object', additionalProperties: false, required: ['buttons'], properties: {buttons: {type: 'array', items: {type: 'object', additionalProperties: false,
        required: ['label', 'does'], properties: {label: {type: 'string', enum: choices}, does: {type: 'string', enum: COOKIE_EFFECTS}}}}}}}}});
    if (response.stop_reason === 'max_tokens') throw new Error('answer cut short');
    const does = effectsOf(choices, JSON.parse(response.content?.find(block => block.type === 'text')?.text || '{}'));
    if (!does) throw new Error('a button was not judged');
    keep(storage, COOKIE_FILE, kept, key, JSON.stringify({buttons: choices.map(label => ({label, does: does[label]}))}));
    log('extension', 'cookie banner: buttons read', {buttons: choices.length, ms: Date.now() - started});
    return {does, how: 'ai'};
  } catch (error) {
    log('extension', `cookie banner not read: ${String(error?.message || error).slice(0, 160)}`, {buttons: choices.length});
    return {does: {}, how: 'none'};
  }
}
/** The route's answer (/extension/cookie-buttons), the same on the Mac and on our server. -> {ok, does, unanswered?} or {ok, forgotten}. */
export async function cookieButtonsAnswer(storage, body, options) {
  if (body?.forget) return {ok: true, forgotten: forgetCookieButtons(storage, body?.buttons)};
  const {does, how} = await readCookieButtons(storage, {buttons: body?.buttons}, options);
  return {ok: true, does, ...(how === 'none' ? {unanswered: true} : {})};
}
