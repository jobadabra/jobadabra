// One log line per press in the live view: what was under it, whether a list opened, or why it never reached the page.
// Why (A207, 22 Dec 2026): a list that would not open in the owner's live view could not be told apart from a dropped click, and a fresh copy of the same page opened it.
// Codes and numbers only: never the field's value, the question's words or anything typed (the line goes to app.log).

const LIST_MS = 1000;
const WORD = /^[a-z][a-z0-9-]{0,29}$/;
const word = value => (typeof value === 'string' && WORD.test(value) ? value : '');
const number = value => (Number.isFinite(value) ? Math.round(value * 100) / 100 : 0);

/** Pure: the expression that reads the control under (x, y) of the page's viewport, the open lists and the scroll. */
export const readAt = (x, y) => `(() => {
  let e = document.elementFromPoint(${Number(x) || 0}, ${Number(y) || 0});
  for (let d = e?.shadowRoot?.elementFromPoint(${Number(x) || 0}, ${Number(y) || 0}); d && d !== e; d = e.shadowRoot?.elementFromPoint(${Number(x) || 0}, ${Number(y) || 0})) e = d;
  const c = e?.closest('button,a,input,select,textarea,label,iframe,[role],[aria-haspopup],[aria-expanded]') || e;
  const lists = [...document.querySelectorAll('[role=listbox],[role=menu]')].filter(l => l.getClientRects().length && getComputedStyle(l).visibility !== 'hidden').length;
  return {tag: c?.localName, role: c?.getAttribute('role'), expanded: c?.getAttribute('aria-expanded'), lists, scrollX, scrollY, scale: visualViewport?.scale, pageW: innerWidth, pageH: innerHeight};
})()`;

/**
 * Reads the page under a press at once (the question is sent before the press is, so it sees the page as the press found it).
 * -> done(why, places): call it when the press's fate is known, '' when it went to the page; `report` then gets the one line, after LIST_MS for a sent press.
 */
export function watchPress(cdp, message, report, {wait = ms => new Promise(done => setTimeout(done, ms))} = {}) {
  const read = () => cdp.send('Runtime.evaluate', {expression: readAt(message.x, message.y), returnByValue: true}).then(out => out?.result?.value || null, () => null);
  const before = read();
  const line = async (why, places) => {
    const was = await before;
    const said = {sent: !why, why: word(why), tag: word(was?.tag), role: word(was?.role), expanded: word(was?.expanded)};
    const place = {scrollX: number(was?.scrollX), scrollY: number(was?.scrollY), scale: number(was?.scale), zoom: number(message.zoom), ...(message.picture ? {picture: word(message.picture), ageMs: number(message.ageMs), viewScale: number(message.viewScale)} : {}),
      // Live press (e03f0dca, 24 Dec 2026): where on the page the press went and the two sizes, so a shifted press is told from a stale one. Numbers only.
      x: number(message.x), y: number(message.y), pictureW: number(message.pictureW), pictureH: number(message.pictureH), pageW: number(was?.pageW), pageH: number(was?.pageH)};
    // A226: a dropped press also says where its picture stood and where the page stood, as numbers only.
    if (why) return report({...said, ...place, ...Object.fromEntries(['pictureX', 'pictureY', 'pageX', 'pageY'].filter(key => places && key in places).map(key => [key, number(places[key])]))});
    await wait(LIST_MS);
    const now = await read();
    const opened = was && now ? now.lists > was.lists || (was.expanded !== 'true' && now.expanded === 'true') : null;
    return report({...said, expandedAfter: word(now?.expanded), listOpened: opened, ...place});
  };
  return (why = '', places) => line(why, places).catch(() => {});
}

export const DROPPED_IN_A_ROW = 3;
const HELD = ['filling', 'sending', 'not-taking-input'];
/** One live view's presses, sent against dropped. -> {add(line), summary()}; `alert(why)` is called once, at the third drop with no sent press between. Counts and codes only. */
export function createPressCount(alert = () => {}) {
  let sent = 0, dropped = 0, inARow = 0, told = false;
  return {
    add({sent: went, why}) {
      if (went) { sent += 1; inARow = 0; return; }
      if (why === 'list-drawn-here') return;   // the viewer drew the list itself: nothing was lost
      dropped += 1;
      if (HELD.includes(why)) return;   // the app holds the page on purpose (a fill or a Send runs, the card says so): counted, never an alarm
      inARow += 1;
      if (inARow >= DROPPED_IN_A_ROW && !told) { told = true; alert(why); }
    },
    summary: () => ({sent, dropped}),
  };
}
