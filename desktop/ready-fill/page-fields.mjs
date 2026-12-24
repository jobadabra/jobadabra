// The fields of an application page as the live view reads them, run inside the page: which boxes make one question, which are required, which hold an answer, and each question's own words.
// One text for its two readers, so they never disagree: the facts beside the picture (live.mjs PAGE_FACTS) and the phone's list (live-fields.mjs). Guards: test/unit/ready-fill/live-view.test.js,
// integration/extension/live-facts.test.mjs, integration/extension/live-fields.test.mjs.
import {codeGroups} from './code-boxes.mjs';

export const FIELD_UNITS = `  const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const all = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),select,textarea')].filter(e => !e.disabled && shown(e));
  // The boxes of one code are one question (code-boxes.mjs): counted once, full only when every box is.
  const codes = (${codeGroups.toString()})(all), units = [], radios = new Map();
  for (const e of all) { const code = codes.find(group => group.includes(e)); if (code) { if (code[0] === e) units.push(code); } else if (e.type === 'radio' && e.name) { if (!radios.has(e.name)) { radios.set(e.name, []); units.push(radios.get(e.name)); } radios.get(e.name).push(e); } else units.push([e]); }
  const required = u => u.some(e => e.required || e.getAttribute('aria-required') === 'true' || globalThis.__jobadabraRequired?.owed?.(e) || (globalThis.__jobadabraRequired?.untied?.(e) && globalThis.__jobadabraRequired.marked(e)));   // a star drawn over a label tied to no box (A145)
  // Why (A244 and A259, 23 Dec 2026, seen live: "Ready to submit" beside "Finish the form"): a list may show its choice beside its own empty box, so a list is read as the panel reads it (extension/page/read-back.js);
  // and a box's grey hint was given as its name ("Start typing..." is not a label on the open form): the title before it is, or none.
  // A259 (23 Dec 2026, seen live: such a choice asked again, and Send refused): a reader that fails says not filled, never a guess; so does a choice the site marks wrong, and text typed in a list still open (A147).
  const read = globalThis.__jobadabraReadBack, listed = e => e.getAttribute('role') === 'combobox', typed = e => String(e.value).trim() !== '';
  const says = e => { try { return read.stateOf(e) === 'committed' && (e.type === 'file' || e.getAttribute('aria-invalid') !== 'true'); } catch { return false; } };
  const holds = e => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.type === 'file' ? e.files.length > 0 || says(e) : listed(e) ? (read ? says(e) : typed(e) && e.getAttribute('aria-expanded') !== 'true') : typed(e) || (e.tagName === 'INPUT' && says(e)));
  const filled = u => (codes.includes(u) ? u.every(typed) : u.some(holds));
  const why = u => (['checkbox', 'radio'].includes(u[0].type) ? 'unticked' : u[0].type === 'file' ? 'no-file' : typed(u[0]) ? 'typed' : u[0].getAttribute('aria-invalid') === 'true' ? 'invalid' : 'empty');   // for the app's log: a reason, never what the field holds
  const labelOf = e => { const l = e.labels?.[0]?.cloneNode(true); l?.querySelectorAll('select,option,input,textarea,button').forEach(x => x.remove()); return (l?.textContent || e.getAttribute('aria-label') || globalThis.__jobadabraLabelBefore?.(e) || e.name || '').replace(/\\s+/g, ' ').trim().slice(0, 120); };   // 120: the cut the page's finder knows (background-session.mjs namedField)
  const unitLabel = u => (u.length > 1 && u[0].closest('fieldset')?.querySelector('legend')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120)) || labelOf(u[0]);   // a radio group: its question
`;

// The person's pick, set the way a page hears it: the native value setter (a framework's own setter would swallow it), then input and change.
export const CHOOSE = "function (value) { if (![...this.options].some(o => o.value === value && !o.disabled)) return false; this.focus(); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(this, value); if (value === '') (globalThis.__jobadabraByHand ||= new WeakSet()).add(this); (globalThis.__jobadabraTouched ||= new Set()).add(this.id || this.name || ''); this.dispatchEvent(new Event('input', {bubbles: true})); this.dispatchEvent(new Event('change', {bubbles: true})); return true; }";
