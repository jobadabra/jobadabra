// The country menu beside a phone box: which menu it is, and that it shows the prefix of the number in the box.
// A menu is the phone's by its place and content, never by a site's name: it shares a group with the number box that holds no other question, and it shows or lists calling codes, or that group is itself named a phone.
// Invariants: only the person's press on an option of this page keeps another country; a kit's, an AI's, an earlier fill's or a kept form's answer and the site's preset never do. A kept one counts for nothing even when it is
// called theirs: a site guesses the country from the visitor's address, and an untouched guess is kept as theirs too (24 Dec 2026, a form reopened abroad). Another number of theirs does change it. A number
// of the person's is never typed over. While the menu shows another code it reads as not filled (data-jobadabra-phone-dial, page/read-back.js), so the form never counts as done.
// Why (A301, 24 Dec 2026, seen live): the kit's "Country", where the person lives, was picked in this menu, so a Romanian number stood under +41 and an employer could not have called it.
// Used by page/fill.js and page/fill-menus.js. Guard: app-core/test/phone-country.test.js.
(() => {
  if (window.__jobadabraPhoneCountryLoaded) return;
  window.__jobadabraPhoneCountryLoaded = true;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const {asksQuestion, PROFILE_LABELS, DIAL, dialOf, phoneParts, armCombo} = window.__jobadabraFillKit;
  const DIAL_MARK = 'data-jobadabra-phone-dial', OWN_MARK = 'data-jobadabra-phone-own', YOU = /^you\b/;
  const PHONE = PROFILE_LABELS.find(([key]) => key === 'phone')[1];
  const elOf = field => D.byId(field) || D.one(`[name="${CSS.escape(field)}"]`);
  const compact = text => String(text ?? '').replace(/[\s().-]/g, '').replace(/^00(?=\d)/, '+');
  const digits = text => compact(text).replace(/\D/g, '');
  const sameNumber = (a, b) => digits(a).length >= 6 && digits(a).slice(-8) === digits(b).slice(-8);
  const codeIn = text => window.__jobadabraReadBack.dialIn(text), shownCode = el => window.__jobadabraReadBack.dialShown(el);

  // The rows that share a group with the phone box and nothing else: the widest ancestor below the form that holds only the menu and the phone's own parts.
  const besidePhone = (form, phoneEl) => {
    const parts = phoneParts(form), others = form.map(row => ({row, el: elOf(row.field)})).filter(({el}) => el && el !== phoneEl);
    const menus = others.filter(({row}) => (row.type === 'combobox' || row.type === 'select') && !row.legal && !asksQuestion(row.label));
    return menus.filter(({el}) => {
      let box = el.parentElement;
      while (box && !box.contains(phoneEl)) box = box.parentElement;
      return !!box && !box.matches('body, html, form') && !others.some(other => other.el !== el && !parts.has(other.row.field) && box.contains(other.el));
    });
  };
  // A group of its own that is named a phone: a fieldset's legend, or the name of a role=group.
  const namedPhone = (el, phoneEl) => {
    const group = el.closest('fieldset, [role=group]');
    if (!group?.contains(phoneEl)) return false;
    const name = group.querySelector(':scope > legend')?.textContent || group.getAttribute('aria-label') || D.byId(group.getAttribute('aria-labelledby') || '')?.textContent || '';
    return PHONE.test(name);
  };
  const listsCodes = row => (row.options?.length || 0) > 1 && row.options.filter(codeIn).length * 2 > row.options.length;

  /** The phone's menu of a form and what it must show, or null: {row, el, dial, country, number, theirs: the number is the person's own, near: the menus beside the phone whose kind is not known yet}. */
  const phonePlan = (form, profile, all, held) => {
    const phoneRow = form.find(row => row.type === 'tel' || (/phone|mobile/i.test(row.label || '') && !asksQuestion(row.label) && phoneParts(form).get(row.field) === 'number'));
    const phoneEl = phoneRow && elOf(phoneRow.field), saved = compact(profile?.phone);
    if (!phoneEl) return null;
    const kept = held.has(phoneRow.field) ? all.find(answer => answer.field === phoneRow.field && answer.use !== 'propose') : null;
    if (held.has(phoneRow.field) && !kept) return null;   // cleared by the person: nothing is chosen for it
    const inBox = [kept?.value, phoneEl.value].find(value => digits(value).length >= 6) || saved;
    const number = sameNumber(inBox, saved) ? saved : compact(inBox), dial = number.startsWith('+') ? dialOf(number) : '';
    if (!dial) return null;   // another number with no code: nothing says which country it is of
    const near = besidePhone(form, phoneEl), found = near.find(({row, el}) => shownCode(el) || listsCodes(row) || PHONE.test(row.label || '') || namedPhone(el, phoneEl));
    return {phone: phoneRow, dial, country: DIAL[dial], number, theirs: YOU.test(kept?.source || ''), near: near.map(({row, el}) => ({row, el})), row: found?.row, el: found?.el};
  };

  // The site already shows the number's own code: that choice is our answer too, marked as a pick is, or the check before a send (page/read-back.js ownPick) reads the menu as empty.
  const noteOurs = el => {
    const back = window.__jobadabraReadBack;
    if (el.matches(back.MENU)) back.notePick(el);
    else if (el.tagName !== 'SELECT') el.setAttribute('data-jobadabra-picked', back.shownFor(el.id || el.name).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 160));
  };

  /**
   * Before any answer is typed: the phone's menu loses every answer but the person's own, and a list the page can fill at once gets the option with the number's code.
   * `answers` is changed in place. -> the plan armPhoneCountry goes by (null: no phone, or nothing to go by).
   */
  const phoneCountryFirst = (form, profile, all, answers, held) => {
    const plan = phonePlan(form, profile, all, held);
    window.__jobadabraPhonePlan = plan;
    if (!plan?.el) return plan;
    for (let i = answers.length - 1; i >= 0; i -= 1) if (answers[i].field === plan.row.field) answers.splice(i, 1);
    if (plan.el.hasAttribute(OWN_MARK)) return {...plan, own: true};
    plan.el.setAttribute(DIAL_MARK, plan.dial.slice(1));
    if (shownCode(plan.el) === plan.dial.slice(1)) noteOurs(plan.el);
    else if (plan.row.type === 'select') {
      const option = (plan.row.options || []).filter(text => codeIn(text) === plan.dial.slice(1));
      plan.row.filled = false;
      answers.push({field: plan.row.field, value: option.find(text => text.includes(plan.country)) || option[0] || plan.country, source: 'your details (phone prefix)', use: 'fill'});
    }
    return plan;
  };
  // The number without its code, typed for real once its country is picked (flow.js); never over a number of the person's.
  const typeAfter = plan => { if (!plan.theirs) window.__jobadabraPhone = {field: plan.phone.field, national: plan.number.slice(plan.dial.length)}; };

  /** Arms the phone's menu with the number's country. `plan`: phoneCountryFirst's. With no menu known as the phone's, the form's first unanswered "Country" menu, as before. */
  const armPhoneCountry = (plan, form, answers, answered, armed, held = new Set()) => {
    window.__jobadabraPhone = null;
    if (!plan || plan.own) return;
    const known = plan.row?.type === 'combobox' ? plan.row : null;
    const row = known || (plan.el || held.has(plan.phone.field) ? null : form.find(each => each.type === 'combobox' && /^\s*country\b/i.test(each.label || '') && !answered.has(each.field)));
    if (!row) return;
    const right = known && shownCode(plan.el) === plan.dial.slice(1), took = right ? 'shown' : armCombo(row.field, plan.country);
    if (!took) return;
    if (!right) armed.push(row.label);
    answers.push({field: row.field, value: plan.country, source: 'your details (phone prefix)'});
    answered.add(row.field);
    if (took === true) typeAfter(plan);
  };

  /**
   * The site may choose the right country by itself once the number is typed: such a menu is confirmed as our answer and no longer waits for a press, which could land on a neighbour (A260).
   * Why (24 Dec 2026, a probe of a public form): the first fill left the menu showing the right code without our mark, and the check before a send read it as empty.
   */
  const confirmPhoneCountry = () => {
    const plan = window.__jobadabraPhonePlan, el = plan?.el;
    if (!el || plan.own || el.hasAttribute(OWN_MARK) || window.__jobadabraPicking || shownCode(el) !== plan.dial.slice(1) || window.__jobadabraReadBack.ownPick(el)) return;
    const armed = el.closest('[data-jobadabra-armed]');
    noteOurs(el);
    if (!armed?.__jobadabraDisarm) return;
    armed.__jobadabraDisarm();
    window.__jobadabraPhone = null;   // the site read the whole number: it is not typed again
  };

  /** Read back once every pick is made: a menu beside the phone that shows another code is armed with the number's country, once a fill. -> whether one was. */
  const recheckPhoneCountry = () => {
    confirmPhoneCountry();
    const plan = window.__jobadabraPhonePlan;
    if (!plan || plan.own || plan.rechecked) return false;
    const wrong = plan.near.find(({el}) => el.isConnected && !el.hasAttribute(OWN_MARK) && shownCode(el) && shownCode(el) !== plan.dial.slice(1));
    if (!wrong) return false;
    plan.rechecked = true;
    wrong.el.setAttribute(DIAL_MARK, plan.dial.slice(1));
    if (armCombo(wrong.row.field, plan.country) !== true) return false;
    typeAfter(plan);
    return true;
  };

  /** How the phone stands once the fill is done, for the log: code words only, never the number or its code. null without a menu known as the phone's. */
  window.__jobadabraPhoneCheck = () => {
    const plan = window.__jobadabraPhonePlan, el = plan?.el || plan?.near.find(each => each.el.hasAttribute(DIAL_MARK))?.el;
    if (!el) return null;
    confirmPhoneCountry();
    const shown = shownCode(el), box = elOf(plan.phone.field);
    return {country: el.hasAttribute(OWN_MARK) || plan.own ? 'theirs' : !shown ? 'no code shown' : shown === plan.dial.slice(1) ? 'match' : 'other', number: !digits(box?.value) ? 'empty' : sameNumber(box.value, plan.number) ? 'match' : 'other', corrected: !!plan.rechecked};
  };

  // The person chooses another country in the page: theirs from then on. A press of the fill's own is marked (data-jobadabra-driving, input-gap.js).
  const byHand = event => event.isTrusted && !document.documentElement.hasAttribute('data-jobadabra-driving');
  // The choice shown once the list has closed counts as an answer, as the fill's own pick does (read-back.js personPick does so only for a box whose text is its choice).
  const own = el => { el.removeAttribute(DIAL_MARK); el.setAttribute(OWN_MARK, ''); el.removeAttribute('data-jobadabra-picked'); setTimeout(() => { if (el.isConnected && el.getAttribute('aria-expanded') !== 'true') noteOurs(el); }, 300); };
  const picked = event => {
    if (!byHand(event) || !(event.type === 'keydown' ? event.key === 'Enter' : event.composedPath()[0]?.closest?.('[role=option], [class*="option"]'))) return;
    for (const {el} of window.__jobadabraPhonePlan?.near || []) if (el.getAttribute('aria-expanded') === 'true') own(el);
  };
  for (const type of ['mousedown', 'keydown']) document.addEventListener?.(type, picked, true);
  document.addEventListener?.('change', event => { const el = event.composedPath()[0]; if (byHand(event) && el?.tagName === 'SELECT' && el.hasAttribute(DIAL_MARK)) own(el); }, true);

  Object.assign(window.__jobadabraFillKit, {phoneCountryFirst, armPhoneCountry, confirmPhoneCountry, recheckPhoneCountry});
})();
