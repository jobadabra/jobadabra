// Which boxes of a page take one code the site sent, told by their shape alone: what they hold is never read for the fill's record or anything else (page/fill-read.js).
// The same function as desktop/ready-fill/code-boxes.mjs, which says why; desktop/test/guards/safety/code-never-kept.test.js keeps the two alike.
(() => {
  function codeGroups(controls) {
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
  window.__jobadabraCodeGroups = codeGroups;
})();
