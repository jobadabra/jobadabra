// "Which of this menu's choices means the answer?" on our server: the Mac's own picker (lib/option-pick.js) with the night's AI. Without it every such menu was left, "clicked, but no option matched".
import {pickOption} from '../lib/option-pick.js';

/**
 * The stand-in's /extension/pick-choice for a fill night. -> (body) => {ok, choice, searches?}; choice '' when none fits, the AI did not answer, or the body asks for a consent the person's switch
 * does not clearly allow. `client`: the night's model client; `contact`: the batch's (it carries the "Consent boxes" switch). Kept answers live in memory, for this night only. Never throws.
 */
export function menuChoiceAnswer(client, contact = {}) {
  const files = new Map(), memory = {readText: name => files.get(name) || '', writeText: (name, text) => { files.set(name, text); }};
  return async body => {
    const consent = body?.consent === true, searchable = body?.searchable === true;
    if (consent && contact.acceptConsents !== true) return {ok: true, choice: ''};
    const clean = (list, size, most) => (Array.isArray(list) ? list : []).map(text => String(text).replace(/\s+/g, ' ').trim().slice(0, size)).filter(Boolean).slice(0, most);
    const options = clean(body?.options, 120, 60);
    const found = await pickOption(memory, {label: String(body?.label || '').slice(0, 80), value: String(body?.value || '').slice(0, 80), options, searchable, tried: clean(body?.tried, 80, 3), consent}, {client});
    return {ok: true, choice: options.includes(found.choice) ? found.choice : '', ...(searchable ? {searches: found.searches || []} : {})};
  };
}
