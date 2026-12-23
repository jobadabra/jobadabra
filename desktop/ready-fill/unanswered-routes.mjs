// Every route the extension may call that our server's stand-in does not answer, each with why. A route that is neither answered nor listed fails test/unit/ready-fill/stand-in-routes.test.js.
// Why (23 Dec 2026): twice a missing answer looked like the page's fault: no page kind read as "no form", no choice as "no option matched" on required menus.
const ACCOUNT = 'no account is made or used on our server', PERSON = 'the person\'s own tabs, typing and browsing: nobody is at our server', LINKEDIN = 'LinkedIn never runs on our server';
const LEARNING = 'learning and problem reports are not kept from a server fill', NOT_WIRED = 'not wired yet: may cost a field or a page';

export const UNANSWERED = {
  '/extension/account-code': ACCOUNT, '/extension/site-password': ACCOUNT,
  '/extension/account-judge': 'only a scheduled send judges a form this way (auto-night.mjs answers it)', '/extension/confirmation': 'only a scheduled send confirms (auto-night.mjs answers it)',
  '/extension/linkedin-pending': LINKEDIN, '/extension/linkedin-refresh': LINKEDIN, '/extension/linkedin-session': LINKEDIN,
  '/extension/focus': PERSON, '/extension/join': PERSON, '/extension/open': PERSON, '/extension/tabs': PERSON, '/extension/ready-handoff': PERSON, '/extension/remember': PERSON,
  '/extension/review-answer': PERSON, '/extension/posting': PERSON, '/extension/ticket': PERSON,
  '/extension/refused-done': PERSON, '/extension/refused-judge': PERSON, '/extension/refused-outcome': PERSON, '/extension/refused-pending': PERSON, '/extension/refused-queue': PERSON,
  '/extension/visit-done': PERSON, '/extension/visit-filters': PERSON, '/extension/visit-jobpage': PERSON, '/extension/visit-read': PERSON, '/extension/visit-recipe': PERSON,
  '/extension/visit-state': PERSON, '/extension/visit-unblock': PERSON, '/extension/visit-understand': PERSON, '/extension/visit-waiting': PERSON,
  '/extension/answer-chain': LEARNING, '/extension/controls': LEARNING, '/extension/learned': LEARNING, '/extension/misses': LEARNING, '/extension/report-form': LEARNING, '/extension/log': LEARNING,
  '/extension/aliases': NOT_WIRED, '/extension/recipes': NOT_WIRED, '/extension/escalate': NOT_WIRED, '/extension/dismiss-popup': NOT_WIRED, '/extension/pick-upload': NOT_WIRED,
};
