// The extension's real presses and typing in the page browser: which of them the app passes on, and as what.
// Invariant: code never presses a robot check. A check sits in another site's frame, and a frame inside a closed part of a page cannot be told apart, so while the page holds ANY frame of another site
// every press and key of the extension is refused. This stops more than it must (an analytics frame too); it is narrowed before a real site is opened (spec 4/4), never by letting a check through.
const MOUSE = {mouseMoved: 'mouseMove', mousePressed: 'mouseDown', mouseReleased: 'mouseUp', mouseWheel: 'mouseWheel'};
const KEY = {rawKeyDown: 'rawKeyDown', keyDown: 'keyDown', keyUp: 'keyUp', char: 'char'};
const HELD = [[1, 'alt'], [2, 'control'], [4, 'meta'], [8, 'shift']];
const siteOf = url => { try { return new URL(url).host; } catch { return ''; } };

// A frame the page writes itself. One with no address yet is not here: it may be a check that is still loading.
const OWN = /^about:(blank|srcdoc)\b/;
/** Pure: whether a frame of another site is in the page, or a frame whose site is not known yet. `frames`: [{url}], the page's own first. */
export const holdsOtherSite = frames => frames.slice(1).some(frame => !OWN.test(frame.url) && siteOf(frame.url) !== siteOf(frames[0]?.url));

/** Pure: the extension's command -> {insert: text} or {events: […]} for the engine; null for anything that is not a press, a key or a text. */
export function inputOf(method, params = {}) {
  if (method === 'Input.insertText') return {insert: String(params.text ?? '')};
  if (method === 'Input.dispatchMouseEvent' && MOUSE[params.type]) {
    return {events: [{type: MOUSE[params.type], x: Math.round(Number(params.x) || 0), y: Math.round(Number(params.y) || 0), button: params.button === 'right' ? 'right' : 'left', clickCount: params.type === 'mouseMoved' ? 0 : Number(params.clickCount) || 1,
      ...(params.type === 'mouseWheel' ? {deltaX: -(Number(params.deltaX) || 0), deltaY: -(Number(params.deltaY) || 0)} : {})}]};
  }
  if (method === 'Input.dispatchKeyEvent' && KEY[params.type]) {
    if ((params.commands || []).includes('selectAll')) return {selectAll: true};
    const keyCode = params.key || params.text || '', modifiers = HELD.filter(([bit]) => (params.modifiers || 0) & bit).map(([, name]) => name);
    // One key down with a text is two events here: the key, then its character.
    return {events: [{type: KEY[params.type], keyCode, modifiers}, ...(params.type === 'keyDown' && params.text ? [{type: 'char', keyCode: params.text, modifiers}] : [])]};
  }
  return null;
}
