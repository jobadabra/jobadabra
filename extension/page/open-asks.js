// The panel's report of each question still open, with what the app needs to draw it as the form does (review-payload.js `asks`; desktop/lib/review.js keeps it): its type and own choices, whether it
// takes several, and for an agreement its whole wording and links. Why (19 Dec 2026, owner's 0.9.72 test): labels alone were sent, so an agreement was drawn as a text box.
// Invariants: read only; the form's own order; two fields with one label are two rows with their own `key`; options are whole or [] (never a cut list); an agreement's text is the page's whole
// wording or '' when that cannot be told; no answer of the person is ever in a row. Guard: desktop/integration/extension/menu-lists.test.mjs.
(() => {
  if (window.__jobadabraOpenAsks) return;
  const LIMIT = {count: 300, name: 500}, MAX_TEXT = 8000;
  const CONTROL = 'input:not([type=hidden]), select, textarea, [role=combobox], [role=radiogroup], [role=switch], [contenteditable=true]';
  const PRESS = 'button, input[type=submit], [role=button]';
  // The key lives on the control itself: a page that draws the control anew loses it, so an old key finds nothing, never a neighbour.
  let next = 0;
  const run = Math.random().toString(36).slice(2, 8);
  const keyOf = el => {
    if (!el.dataset.jobadabraKey) el.dataset.jobadabraKey = `${run}-${++next}`;
    return el.dataset.jobadabraKey;
  };
  // Why (A232, 23 Dec 2026, seen live on 0.9.100): two legal statements, each a field set around ONE real checkbox, were reported as questions that take several answers, so the drawer offered no tick for them.
  /** A field set around one real checkbox: one box to tick, not a choice of several (page/tick-ask.js asks the same). */
  window.__jobadabraLoneBox = field => field.group?.options?.length === 1 && field.group.options[0].matches('input[type=checkbox]');
  const typeOf = field => {
    const el = field.control || field.el;
    if (window.__jobadabraLoneBox(field)) return 'checkbox';
    if (field.group) return el.type === 'radio' ? 'radio' : 'checkbox-group';
    if (el.tagName === 'SELECT') return 'select';
    if (el.tagName === 'TEXTAREA') return 'textarea';
    if (el.tagName === 'INPUT') return el.getAttribute('role') === 'combobox' ? 'combobox' : el.type || 'text';
    if (el.matches('[role=combobox], [aria-haspopup=listbox]')) return 'combobox';
    return field.choices ? 'radio' : '';   // a group of pressable options; '' : the app knows no such control
  };
  const visible = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  // The nearest heading above the field that no nearer field set replaces.
  const sectionOf = el => {
    const words = node => String(node?.innerText || node?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const legend = el.closest('fieldset')?.querySelector(':scope > legend');
    if (legend && !legend.contains(el) && !window.__jobadabraOptionGroups?.groupOf(el)) return words(legend);
    const above = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading]')].filter(head => visible(head) && head.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    return words(above.at(-1));
  };
  // The agreement's own block: the widest box around the control (four up at most, never the form) that holds no other question and no button of its own.
  const blockOf = (el, parts) => {
    const others = box => [...box.querySelectorAll(`${CONTROL}, ${PRESS}`)].some(other => other !== el && !parts.includes(other) && !el.contains(other) && !other.contains(el));
    let block = null;
    for (let box = el.parentElement, up = 0; box && up < 5 && !box.matches('form, body, main'); box = box.parentElement, up++) { if (others(box)) break; block = box; }
    return block;
  };
  // Its whole wording and links. '' when the page folds a part of it away or the words of its question are not in the block: what is sent is then not the whole text.
  const wordingOf = (field, el) => {
    const none = {text: '', links: []}, block = blockOf(el, field.group?.options || []);
    if (!block || block.querySelector('details:not([open])')) return none;
    const own = el.matches('input, select, textarea') ? '' : String(el.innerText || '').trim();
    const lines = String(block.innerText || '').split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line && line !== own);
    const text = lines.join('\n'), flat = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!text || text.length > MAX_TEXT || !flat(text).includes(flat(field.label).slice(0, 200))) return none;
    const links = [...block.querySelectorAll('a[href]')].filter(link => visible(link) && /^https?:$/.test(link.protocol))
      .map(link => ({text: link.innerText.replace(/\s+/g, ' ').trim(), url: link.href})).filter(link => link.text);
    return {text, links};
  };
  // Why (owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)"): a several-choice question is answered in the drawer only where each option is a real checkbox that can be
  // set, read back and found again on a reopened form (desktop/lib/kept-boxes.js): its own name, and an id or name with a value no other box has. Any other one (a multiple select, a menu, drawn boxes) is the page's.
  const MAX_PICKS = 100;
  /** The boxes of a several-choice question as [{name: the option as the app shows it, box}], or null when they cannot be answered from the app. */
  window.__jobadabraPickBoxes = field => {
    const boxes = field.group?.options || [], names = boxes.length > 1 && boxes.length <= MAX_PICKS ? window.__jobadabraPanelForm.choicesOf(boxes[0], field.group, LIMIT) || [] : [];
    if (!names.length || names.length !== boxes.length || !boxes.every(box => box.matches('input[type=checkbox]') && !box.disabled && (box.id || box.name))) return null;   // fewer names than boxes: two read the same
    const idOf = box => `${box.id || box.name}\n${box.value}`, all = (window.__jobadabraDeep?.all('input[type=checkbox]') || [...document.querySelectorAll('input[type=checkbox]')]).map(idOf);
    return boxes.every(box => all.filter(id => id === idOf(box)).length === 1) ? boxes.map((box, at) => ({name: names[at], box})) : null;
  };
  /** The open questions of the panel's list -> [{key, label, section, required, type, options, multiple, pickable, agreement, text?, links?}], in the form's order. agrees(label): the panel's agreement words. */
  window.__jobadabraOpenAsks = (list, agrees) => list.filter(field => !field.filled && !field.draft && field.el?.isConnected && field.label)
    .sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1)).slice(0, 40).map(field => {
      const el = field.control || field.el, type = typeOf(field);
      const known = window.__jobadabraPanelForm.choicesOf(el, field.group, LIMIT) || field.choices || [];
      const searched = !known.length && el.matches('input[role=combobox]') ? window.__jobadabraReadBack.listed(el) : [], options = known.length ? known : searched;
      const agreement = field.category === 'legal' || field.category === 'consent' || agrees(field.label);
      const agreeing = [el, ...(field.group?.options || [])].map(node => node.dataset?.jobadabraAgrees).find(Boolean);   // marked on the radio the answer call named (page/categories.js)
      return {key: keyOf(el), label: (window.__jobadabraCut || String)(field.label), section: sectionOf(el), required: !!field.required, type, options: [...options], ...(searched.length ? {search: true} : {}),
        multiple: type === 'checkbox-group' || (el.matches('select') ? el.multiple : !!window.__jobadabraReadBack.takesSeveral(el)), pickable: !agreement && type === 'checkbox-group' && !!window.__jobadabraPickBoxes(field), agreement, ...(agreement && type === 'radio' && field.group?.options?.length === options.length && options.length > 1 ? {chooseable: true, ...(options.length === 2 && [...options].includes(agreeing) ? {agrees: agreeing} : {})} : {}), ...(agreement ? wordingOf(field, el) : {})};
    });
})();
