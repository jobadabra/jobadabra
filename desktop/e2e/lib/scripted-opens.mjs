// How the scripted posting of forms.mjs opens its form (its address's ?open=): the window features the page passes, after a request first, or behind a dialog's second button.
// Its part in the harness (one of the fixed names tools/e2e-reliability-check.mjs accepts): pages served from here, never a live site.
// Job: serve stored answers
// Why (13 Dec 2026, live): a job board that sends on to the employer's site stopped as "no form"; no fixture opened a tab with noopener or put a dialog or a check before it.
export const OPENS = {plain: {}, noopener: {features: 'noopener'}, both: {features: 'noopener,noreferrer'}, fetched: {step: 'fetch'}, fetchedNoopener: {features: 'noopener', step: 'fetch'},
  dialog: {step: 'dialog'}, dialogNoopener: {features: 'noopener', step: 'dialog'}, dialogCheck: {step: 'dialog', check: true},
  madeLink: {link: true}, madeLinkFetched: {link: true, step: 'fetch'}, madeLinkAmongOthers: {link: true, others: true}};   // 21 Dec 2026, live: a job board counts the press, then makes a new-tab link in memory and clicks it by script
const clickNew = url => `Object.assign(document.createElement('a'), {target: '_blank', href: '${url}'}).click()`;
// others: a link that is no web address before it and a second web link after it; only the form's may take the tab.
const opening = ({features = '', link = false, others = false}, formUrl) => (link ? [...(others ? [clickNew('data:text/plain,x')] : []), clickNew(formUrl), ...(others ? [clickNew('/elsewhere')] : [])].join('; ') : `window.open('${formUrl}', '_blank'${features ? `, '${features}'` : ''})`);
const CHECK = "document.getElementById('gate').innerHTML = '<h2>Just making sure you are human.</h2><button type=button disabled>Continue</button>'";   // never passed: its Continue stays off

/** The Apply button's onclick for one of OPENS (an unknown or missing name: the plain way). */
export function openScript(how, formUrl) {
  const way = OPENS[how] || OPENS.plain;
  if (way.step === 'dialog') return "document.getElementById('gate').showModal()";
  return way.step === 'fetch' ? `fetch('/favicon.ico').finally(() => ${opening(way, formUrl)})` : opening(way, formUrl);
}

/** The dialog that stands before the form, '' when this way has none. */
export function gateOf(how, formUrl) {
  const way = OPENS[how] || OPENS.plain;
  return way.step === 'dialog' ? `<dialog id="gate"><h2>How do you want to apply?</h2><button type="button" onclick="${way.check ? CHECK : opening(way, formUrl)}">Continue without an account</button></dialog>` : '';
}
/** The same page drawn by its own script `ms` after the load, empty until then (a posting portal's app shell: EURES, 18 Dec 2026); 'never': it stays empty. Nothing for ms: the page as it is. */
export const drawnLate = (html, ms) => (!ms ? html : `<!doctype html><title>Job portal</title><body><div id="app"></div>${ms === 'never' ? '' : `<script>setTimeout(() => { document.getElementById('app').innerHTML = ${JSON.stringify(html.replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/g, '')).replace(/</g, '\\u003c')}; }, ${Number(ms) || 0});</script>`}</body>`);
