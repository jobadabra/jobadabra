// A permit question held until the form's own place is chosen: asked again with that place, and only that one field filled (A157).
// Why (22 Dec 2026, met live on 0.9.93; via coordinator 27): a posting in three countries with the form's Location unanswered left the question held, and picking Location asked nothing again.
// Invariants: only the one held field is ever written, never a refill; an answer that is not the one we wrote is the person's and is never touched; nothing while their cursor is in a field.

const KEY = tabId => `permitWait:${tabId}`;

/**
 * `deps`: read(tab, ids) -> {id: shown value}; ask(tab, {fields, filled_fields}) -> {answers}; fill(tab, label, value) -> {ok}; clear(tab, field) -> true once the field is empty again (clearOne); typing(tab) -> true while their cursor is in a field; store: {get(key), set(key, value)}.
 */
export function permitWait({read, ask, fill, clear, typing, store}) {
  const running = new Set();
  // One held question: asked again when its place is new and the field holds nothing, or only our own answer.
  async function renew(tab, one, shown) {
    const place = shown[one.on] || '', now = shown[one.row.field] || '';
    if (!place || place === one.seen || (now && now !== one.ours)) return;
    const reply = await ask(tab, {fields: [one.row], filled_fields: [{field: one.on, label: one.onLabel, value: place}]});
    const answer = (reply?.answers || []).find(a => a.field === one.row.field);
    if (await typing(tab)) return;
    one.seen = place;
    const value = answer?.use === 'fill' && answer.computed === 'work_table' ? answer.value || '' : '';
    if (value && value === now) return;
    // Our answer for the place before is wrong for this one, and the fill never writes over a value: emptied first. No answer for this place leaves it the person's.
    if (now) { if (!await clear(tab, one.row.field)) return; one.ours = ''; }
    if (value && (await fill(tab, one.row.label, value))?.ok) one.ours = value;
  }
  return {
    /** The held questions of an answer call: `rows`: the questions asked; `labels`: {field: label} of the form's questions. Each such answer gets `waits_label`, which the page shows on the row (page/categories.js). */
    async note(tab, answers, rows, labels) {
      for (const a of answers || []) if (labels[a.waits_on]) a.waits_label = labels[a.waits_on];
      const held = (answers || []).filter(a => a.waits_on && labels[a.waits_on]).map(a => ({row: rows.find(r => r.field === a.field), on: a.waits_on, onLabel: labels[a.waits_on], seen: '', ours: ''})).filter(one => one.row);
      if (!held.length) return;
      const kept = (await store.get(KEY(tab.id)) || []).filter(one => !held.some(h => h.row.field === one.row.field));
      await store.set(KEY(tab.id), [...kept, ...held]);
    },
    /** After a fill, or once the person let go of their edit: ask what a chosen or changed place now answers. */
    async again(tab) {
      if (running.has(tab.id)) return;
      running.add(tab.id);
      try {
        const list = await store.get(KEY(tab.id)) || [];
        if (!list.length || await typing(tab)) return;
        const shown = await read(tab, list.flatMap(one => [one.on, one.row.field]));
        for (const one of list) await renew(tab, one, shown);
        await store.set(KEY(tab.id), list);
      } finally { running.delete(tab.id); }
    },
  };
}

/** Runs in the page (MAIN world): empties one native control that holds our answer -> true; false for a control of the page's own making, which is left as it is. */
export function clearOne(field) {
  const name = String(field).replace(/^(radio|group):/, ''), D = window.__jobadabraDeep;
  const el = D.byId(field) || D.one(`[name="${CSS.escape(name)}"]`);
  if (!el) return false;
  const toggles = el.type === 'radio' || el.type === 'checkbox';
  if (!toggles && !['SELECT', 'INPUT', 'TEXTAREA'].includes(el.tagName)) return false;
  if (!toggles && el.getAttribute('role') === 'combobox') return false;
  for (const one of toggles && el.name ? D.all(`[name="${CSS.escape(el.name)}"]`) : [el]) {
    if (toggles) one.checked = false; else if (one.tagName === 'SELECT') one.selectedIndex = -1;
    else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(one), 'value').set.call(one, '');
    for (const type of ['input', 'change']) one.dispatchEvent(new Event(type, {bubbles: true}));
  }
  return true;
}
