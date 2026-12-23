// Where each office-days or declaration line was used, counted in this computer's settings. Imports nothing, so the fill's server can count without loading the Profile's stores (a cycle).

// Where each kept line was used: its label -> the forms' addresses, in this computer's settings (addresses only, never an answer).
export const useKey = label => String(label || '').trim().toLocaleLowerCase();

/** A form's answers as typed (the fill's own call): each that rests on a kept line is counted for it, once per form. */
export function noteUse(storage, url, answers) {
  const uses = storage.settings().declarationUses;
  if (!uses || !url) return;
  const address = String(url).replace(/[#?].*/, ''), next = {...uses};
  let changed = false;
  for (const answer of answers || []) {
    const key = useKey(String(answer?.source || '').replace(/^\s*[-*•]\s*/, '').split(':')[0]);
    if (answer?.use !== 'fill' || answer.value === '' || !next[key] || next[key].includes(address)) continue;
    next[key] = [...next[key], address].slice(-200);
    changed = true;
  }
  if (changed) storage.saveSettings({declarationUses: next});
}

/** The sections as the screen shows them: each declarations line with the number of forms it was used on. */
export function withUses(storage, found) {
  const uses = storage.settings().declarationUses || {};
  return {...found, declarations: (found.declarations || []).map(line => ({...line, used: uses[useKey(line.label)]?.length || 0}))};
}
