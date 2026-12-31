// The panel's report to the app (review.js sends it; lib/review.js reads it): what is left, filled, proposed and optional, as labels and fixed words only, never an answer the person typed.
// The panel's report to the app (review.js sends it; lib/review.js reads it): what is left, filled, proposed and optional, as labels and fixed words; the only answer text is our own unread draft (A205), never what the person typed.
// Page world, loaded with the panel (background.js). Guard: app-core/test/review-payload.test.js.
(() => {
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  // The text of a draft of ours that nobody has touched: the person's first edit ends its mark (page/fill-marks.js). An outline keeps its mark while a line is still to complete, so until then it may hold their words and
  // stays in the page. Why-changed (A297, 24 Dec 2026, seen live): no outline's text was sent, so the drawer showed an empty box for a question the form had our text in.
  const ourText = ({draft, el}) => { const text = String(el?.value || ''); return draft && text.length <= 4000 && !(draft === 'outline' && /^\s*•\s*Add:/m.test(text)) ? text : ''; };
  window.__jobadabraReviewPayload = (state, watch, {agree, find}) => {
    const cut = window.__jobadabraCut || String;   // required-mark.js (A231)
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const personalChoice = f => ['preference', 'office_commitment'].includes(f.category);
    // Why (A166, owner live on 0.9.89, 22 Dec 2026): the site's own check is no question with an answer: it goes as one fixed word, `check`, so the app shows its own step.
    const siteCheck = f => window.__jobadabraPanelForm?.isSyntheticCaptcha?.(f) === true;   // words-ok: the panel reader's own field identity, not page knowledge
    const asked = state.list.filter(f => !siteCheck(f));
    const letterGiven = state.list.some(f => f.el?.getAttribute('data-jobadabra-letter') === '1' && f.filled);
    const letterFailed = !letterGiven && (state.list.some(f => f.el?.hasAttribute('data-jobadabra-letter-error') && !f.filled) || Array.from(D.all('[data-jobadabra-letter-manual][data-jobadabra-letter-error]')).some(visible));
    return {letterFailed, letterAsked: state.list.some(f => f.el?.getAttribute('data-jobadabra-letter') === '1') || Array.from(D.all('[data-jobadabra-letter-manual]')).some(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'), letterGiven: state.list.some(f => f.el?.getAttribute('data-jobadabra-letter') === '1' && f.filled), url: location.href, title: document.title, page: (mark => mark || 'reading')(document.documentElement.getAttribute('data-jobadabra-page') || ''), left: state.left, total: state.total, count: state.count || null, letterMissing: state.count?.letter === true, needs: state.needsYou || document.documentElement.getAttribute('data-jobadabra-needs') || '',   // the AI's veto of "ready" (form-ready.js)
        manual: (state.manual || []).slice(0, 30).map(field => cut(String(field.label || ''))).filter(Boolean),
        check: state.list.some(f => siteCheck(f) && !f.filled),
        missing: asked.filter(f => f.required && !f.filled).slice(0, 30).map(f => cut(String(f.label || 'A required field'))),
        // What is filled, so the app can tick each field off as it happens (it keeps the time it first saw each one).
        // What is left, counted as the ring counts it: required, or an answer Claude wrote that is empty again.
        drafts: state.list.filter(f => f.draft).slice(0, 30).map(f => ({label: cut(String(f.label || '')), outline: f.draft === 'outline', ...(ourText(f) ? {text: ourText(f)} : {})})),   // text: ours only, the person's first edit ends the draft mark (A205)
          // typed by us, not yet read by the person: counted as left, said as drafted
        pending: asked.filter(f => (f.required || f.ai || f.draft) && !f.filled).slice(0, 30).map(f => cut(String(f.label || 'A required field'))),
        busy: !!state.busy, over: !!state.over, account: !!state.account, /* optional: the session page's "Optional questions" card, never a consent (owner, 9 Oct 2026) */ optional: state.list.filter(f => !f.required && !f.ai && !f.filled && !(agree.test(f.label) || f.category === 'legal')).slice(0, 30).map(f => cut(String(f.label || ''))).filter(Boolean), proposals: state.list.filter(f => !f.filled && (f.suggested || f.wants) && !(state.manual || []).includes(f) && (f.required || f.ai || !(agree.test(f.label) || f.category === 'legal'))).filter(f => !personalChoice(f)).slice(0, 30).map(f => ({label: cut(String(f.label || '')), value: String(f.suggested || '').slice(0, 200), key: f.wants || '', guess: !!f.guess, options: (() => { try { return JSON.parse(f.options || '[]').slice(0, 60).map(o => String(o).slice(0, 80)); } catch { return []; } })()})),
        filled: state.list.filter(f => (f.required || f.ai) && f.filled).slice(0, 40).map(f => cut(String(f.label || 'A required field'))), ours: state.list.filter(f => (f.required || f.ai) && f.filled && f.byUs).slice(0, 40).map(f => cut(String(f.label || 'A required field'))), knockouts: state.list.filter(f => f.category === 'knockout').slice(0, 30).map(f => cut(String(f.label || ''))),   // ours: what the extension filled itself, whenever (the account step's passwords come after the fill); knockouts: the AI's reading, any language
        personalChoices: state.list.filter(f => !f.filled && personalChoice(f)).slice(0, 30).map(f => cut(String(f.label || ''))),
        // Why (19 Dec 2026, owner's 0.9.71 retest A07): an empty choice field's own options (panel-form.js), so a detail the app proposes for it must be one of them; its label is cut as every other (A231), so the two match. Up to 300 of them (31 Dec 2026: cut at 60, a country past the letter D was never offered).
        choices: state.list.filter(f => !f.filled && Array.isArray(f.choices) && f.choices.length > 1).slice(0, 30).map(f => ({label: cut(String(f.label || '')), options: f.choices.slice(0, 300).map(o => String(o).slice(0, 80))})),
        asks: window.__jobadabraOpenAsks?.(state.list, label => agree.test(label)) || [],   // each open question as the form draws it (page/open-asks.js)
        watch: watch.map(({id, label}) => { const field = find(label, state.list); return {id, filled: field ? field.filled : null}; }),
      // Why each left control is left, as fixed words: the fill's cause (page/ marks it, ladder/control-marks.js), the attempt log's give-up, an unread question; the app turns them into the reason class (lib/review.js).
      why: asked.filter(f => (f.required || f.ai) && !f.filled && !f.draft).slice(0, 30).map(f => ({label: cut(String(f.label || 'A required field')), cause: f.cause || '', ...(f.differs ? {differs: true} : {}), tries: !!f.gaveUp, unread: !!f.unread, ...(f.waits && !state.list.some(x => x.filled && x.label === f.waits) ? {waits: f.waits} : {})}))};
  };
})();
