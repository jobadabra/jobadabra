// Scrolls a held form's page to its own sending button, for "Review and submit" in the app's live view. Read and scroll only: nothing is filled or pressed.
// The button is found by the form's structure (the submit control of the form with the most fields), never by its words, so any language and any site.
const SHOW = `(() => {
  const shown = el => el.getClientRects().length > 0 && !el.closest('[id^=jobadabra]');
  const sends = form => [...form.querySelectorAll('button:not([type=button]):not([type=reset]), input[type=submit], input[type=image]')].filter(shown);
  const forms = [...document.forms].filter(form => sends(form).length);
  const fields = form => [...form.elements].filter(el => !['hidden', 'submit', 'button', 'reset'].includes(el.type)).length;
  const form = forms.sort((a, b) => fields(b) - fields(a))[0];
  const button = form && fields(form) > 1 ? sends(form).at(-1) : null;
  button?.scrollIntoView({block: 'center', behavior: 'instant'});
  return !!button;
})()`;
/** -> true when the page, or one of its frames in another process (`targets`, lib/frame-targets.js list), has a form's sending button, now in the middle of the view. */
export async function showSend(cdp, {targets = async () => []} = {}) {
  for (const target of [cdp, ...(await targets().catch(() => [])).map(each => each.cdp)]) {
    const found = await target.send('Runtime.evaluate', {expression: SHOW, returnByValue: true}).then(out => out?.result?.value === true, () => false);
    if (found) return true;
  }
  return false;
}
