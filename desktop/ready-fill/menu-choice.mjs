// "Which of this menu's choices means the answer?" on our server: the Mac's own picker (lib/option-pick.js) with the night's AI. Without it every such menu was left, "clicked, but no option matched".
import {forgetOption, pickOption} from '../../desktop/lib/option-pick.js';
import {cookieButtonsAnswer, forgetDismiss, pickDismiss} from '../../desktop/lib/popup-pick.js';

// The pickers keep their answers through a storage: here for this run only.
const memory = () => { const files = new Map(); return {readText: name => files.get(name) || '', writeText: (name, text) => { files.set(name, text); }}; };

// Why (23 Dec 2026): the pickers ran here with no log at all, so a refused question left no reason in a server run.
const say = (area, message, data = {}) => console.log(`[${area}] ${message}`, JSON.stringify(data));

/**
 * The stand-in's /extension/pick-choice for a fill night. -> (body) => {ok, choice, catchAll?, unanswered?, searches?} (catchAll: the list's own "Other", never a match by itself: A244; unanswered: the AI did not answer, so '' is not its word); choice '' when none fits, the AI did not answer, or the body asks for a consent the person's switch
 * does not clearly allow. `client`: the night's model client; `contact`: the batch's (it carries the "Consent boxes" switch). Kept answers live in memory, for this night only. Never throws.
 */
export function menuChoiceAnswer(client, contact = {}, log = say) {
  const kept = memory();
  return async body => {
    const consent = body?.consent === true, searchable = body?.searchable === true;
    if (consent && contact.acceptConsents !== true) return {ok: true, choice: ''};
    const clean = (list, size, most) => (Array.isArray(list) ? list : []).map(text => String(text).replace(/\s+/g, ' ').trim().slice(0, size)).filter(Boolean).slice(0, most);
    const options = clean(body?.options, 120, 60);
    const value = String(body?.value || '').slice(0, 80), label = String(body?.label || '').slice(0, 80);
    if ((!options.length && !searchable) || !value) return {ok: true, choice: ''};
    if (body?.forget) return {ok: true, forgotten: forgetOption(kept, {label, value, options})};   // the button was pressed and its box is still there: the kept answer was wrong
    const found = await pickOption(kept, {label, value, options, searchable, tried: clean(body?.tried, 80, 3), consent}, {client, log});
    return {ok: true, choice: options.includes(found.choice) ? found.choice : '', ...(found.catchAll ? {catchAll: true} : {}), ...(found.how === 'none' ? {unanswered: true} : {}), ...(searchable ? {searches: found.searches || []} : {})};
  };
}

/** The night's /extension/dismiss-popup: which button only closes the box over the form (lib/popup-pick.js presses nothing that agrees or sends). -> (body) => {ok, button}; '' when unsure or the AI failed. */
export function popupAnswer(client, log = say) {
  const kept = memory();
  return async body => {
    const asked = {text: String(body?.text || '').slice(0, 600), buttons: Array.isArray(body?.buttons) ? body.buttons.slice(0, 20) : []};
    if (body?.forget) return {ok: true, forgotten: forgetDismiss(kept, asked)};
    return {ok: true, button: (await pickDismiss(kept, asked, {client, log})).button};
  };
}

/** The night's /extension/cookie-buttons: what each button of a cookie banner does (lib/popup-pick.js). -> (body) => {ok, does, unanswered?}. */
export function bannerAnswer(client) {
  const kept = memory();
  return body => cookieButtonsAnswer(kept, body, {client});
}
