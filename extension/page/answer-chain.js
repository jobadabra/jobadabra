// Collects, during a fill, how each field's answer was chosen on the page: every answer offered for it, in order, and why one was taken, only shown or refused (desktop/lib/answer-chain.js keeps it).
// Why (owner, 23 Dec 2026, via coordinator 27): the fill's table keeps one source per field, so a refused answer, or the first source behind "the earlier fill", was lost.
// Invariants: it only records, and never throws into the fill; it holds values, so it leaves the page once, by __jobadabraTakeChain, for the app on this computer (extension/answer-chain.js), never in the fill's result.
// Guard: app-core/test/answer-chain-fill.test.js.
(() => {
  if (window.__jobadabraChainLoaded) return;
  window.__jobadabraChainLoaded = true;
  const YOU = 'you';
  let rows = new Map();   // field -> {question, field, type, required, looked, won}
  const rowOf = field => { if (!rows.has(field)) rows.set(field, {field, looked: [], won: null}); return rows.get(field); };
  const stepOf = (answer, result, reason = '') => ({place: answer.source || (answer.consent === true ? 'your consent setting' : 'kit'), result, reason, value: String(answer.value ?? ''), fact: answer.fact || '',
    category: answer.category || '', confidence: answer.confidence || '', quote: answer.quote || '', note: answer.note || (answer.computed ? `worked out by the app: ${answer.computed}` : '')});
  const add = (field, step) => { const row = rowOf(field), key = JSON.stringify(step); if (!row.looked.some(each => JSON.stringify(each) === key)) row.looked.push(step); };
  const quiet = work => (...given) => { try { work(...given); } catch { /* the record is a bonus: the fill goes on without it */ } };

  /** The answers of one pass: `given` as offered, `all` as they stand after the person's own and the earlier fill's came first (page/fill-theirs.js personFirst), `held`: the fields those hold, `stopped`: holdValues' [{field, source, reason}]. `first`: a new fill, so the last one's record goes. */
  const offered = ({given, all, held, stopped, first}) => {
    if (first) rows = new Map();
    const stands = answer => all.find(each => each.field === answer.field && (each.source || '') === (answer.source || ''));
    const theirs = all.filter(each => [YOU, 'the earlier fill'].includes(each.source) && held.has(each.field) && !(given || []).includes(each));
    for (const each of theirs) add(each.field, stepOf(each, 'found'));
    for (const field of held) if (!theirs.some(each => each.field === field)) add(field, {place: YOU, result: 'rejected', reason: (window.__jobadabraTheirs || []).some(each => each.cleared && [each.field, `radio:${each.field}`].includes(field)) ? 'cleared' : 'your own choice on the form stays'});
    for (const each of stopped || []) add(each.field, {place: each.source || 'kit', result: 'rejected', reason: each.reason});
    for (const answer of given || []) {
      const now = stands(answer);
      if ((stopped || []).some(each => each.field === answer.field && each.source === (answer.source || ''))) continue;
      if (!now) add(answer.field, stepOf(answer, 'rejected', 'your own answer or the earlier fill came first'));
      else if (now.use === 'kind') add(answer.field, stepOf(answer, 'nothing', `left for you: ${answer.category || 'your choice'}`));
      else add(answer.field, stepOf(answer, 'found', now.use === 'propose' ? 'shown to you, not typed' : ''));
    }
  };

  /** The boxes the saved details fill (page/fill-plan.js planContact): [{field, value, fromCv?}]. */
  const details = contact => { for (const each of contact) add(each.field, {place: each.fromCv ? 'your CV' : 'your details', result: 'found', value: String(each.value ?? '')}); };

  /** One audited row (page/fill-report.js traceRow): what the control is, the source that filled it, or none. */
  const settled = ({row, label, type, answer, source, outcome, known}) => {
    const mine = rowOf(row.field);
    Object.assign(mine, {question: label, type, required: !!row.required, known: known || ''});
    if (outcome !== 'filled' || !source) return;
    let step = [...mine.looked].reverse().find(each => each.place === source && each.result === 'found');
    if (!step && answer) { step = {...stepOf(answer, 'found'), place: source}; mine.looked.push(step); }
    if (step) mine.won = {...step, reason: ''};
  };

  /** The record of this fill, once: [{question, field, type, required, known, looked, won}]. */
  window.__jobadabraTakeChain = () => { const out = [...rows.values()].filter(row => row.question); rows = new Map(); return out; };
  Object.assign(window.__jobadabraFillKit, {chain: {offered: quiet(offered), details: quiet(details), settled: quiet(settled)}});
})();
