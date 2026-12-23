// While the drawer's live view shows a held form, our own panel on that page is out of the picture: the drawer beside it lists the same questions (27, 23 Dec 2026).
// Why a beat and not a mark: a view that fails, an app that quits or a page that reloads must bring the panel back by itself, so the page is told "still shown" every BEAT_MS and the panel
// (extension/panel-yield.js __jobadabraPanelAway) returns when it hears nothing for AWAY_MS. An event, never an attribute: the page's own watchers read every attribute change as a change of the page.
export const BEAT_MS = 1000;

const tell = (cdp, shown) => cdp.send?.('Runtime.evaluate', {expression: `document.dispatchEvent(new Event('jobadabra-live-${shown ? 'shown' : 'over'}'))`})?.catch?.(() => {});
/** The view of this page (its CDP session) is shown in the drawer from now on -> over(): it no longer is. Neither throws. */
export function keepPanelAway(cdp, {setTimer = setInterval, clearTimer = clearInterval} = {}) {
  tell(cdp, true);
  const beat = setTimer(() => tell(cdp, true), BEAT_MS);
  beat?.unref?.();
  return () => { clearTimer(beat); tell(cdp, false); };
}
