// Which boxes of a page take one code the site sent (one box a letter, or one marked as a one-time code), told by their shape alone: no words, no site. They count as one question (page-fields.mjs), and what
// they hold is never read, kept or logged (form-answers.mjs, live.mjs). Why (owner, 23 Dec 2026): eight boxes were counted as "8 things left", and each letter was read as the answer to a question.
// The extension's page scripts carry the same function (extension/page/code-boxes.js). Guard: test/guards/safety/code-never-kept.test.js, integration/extension/code-step.test.mjs.

/** In the page. `controls`: its boxes in page order. -> [[box, …]], each group one code: 4 to 12 one-letter boxes in a row, or one box marked one-time-code. */
export function codeGroups(controls) {
  const typed = e => e.tagName === 'INPUT' && ['text', 'tel', 'number', 'password'].includes(e.type) && e.getAttribute('role') !== 'combobox';
  const at = e => e.getBoundingClientRect(), once = e => String(e.autocomplete || '').split(' ').includes('one-time-code');
  // A box drawn for one letter and holding no more than one, whatever its length limit says: the first of a row often takes the whole code when it is pasted.
  const narrow = e => { const {width} = at(e); return width > 0 && width <= 80 && String(e.value).length <= 1; };
  const beside = (a, b) => a.form === b.form && a.getRootNode() === b.getRootNode() && ((a.maxLength === 1 && b.maxLength === 1) || (Math.abs(at(a).top - at(b).top) < 4 && Math.abs(at(a).width - at(b).width) < 4));
  const groups = [];
  let row = [];
  const end = () => { if (row.length >= 4 && row.length <= 12) groups.push(row); row = []; };
  for (const e of controls) {
    if (!typed(e) || !(e.maxLength === 1 || narrow(e))) { end(); continue; }
    if (row.length && !beside(row.at(-1), e)) end();
    row.push(e);
  }
  end();
  for (const e of controls) if (typed(e) && once(e) && !groups.some(group => group.includes(e))) groups.push([e]);
  return groups;
}
