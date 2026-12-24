// Where code may press in the page browser while the live view is on: the page's own controls, never into or onto another site's frame (every robot check is one), judged at the press.
// Invariant (24 Dec 2026, agreed with the coordinator after the owner's one-minute test, where the blanket rule of input.js kept the extension off a menu beside a passed check):
//   a press, a move and a wheel are refused when their point lies inside any other site's frame or a margin around it; keys and text when another site's frame has the focus;
//   no press when a frame's box cannot be read. The boxes are read again for every event, so a page that scrolls or moves a frame between the aim and the press is judged as it is then.
//   The person's own hand (the live view) is not judged here: they may press a check, code never.

export const MARGIN = 16;   // CSS pixels around a frame: a press on the frame's edge is a press on it
const siteOf = url => { try { return new URL(url).host; } catch { return ''; } };
const OWN = /^about:(blank|srcdoc)\b/;

/** Pure: the frames of another site in a CDP frame tree, each with the frame of the page itself that holds it (its own, or the one around it). */
export function otherSites(tree) {
  const main = tree?.frame, found = [];
  const walk = (node, top) => {
    for (const child of node.childFrames || []) {
      const holder = top || child.frame;
      const url = child.frame.url || '';
      if (!OWN.test(url) && siteOf(url) !== siteOf(main?.url)) found.push({id: child.frame.id, holder: holder.id});
      walk(child, holder);
    }
  };
  if (main) walk(tree, null);
  return found;
}

/** Pure: a CDP border quad -> {x, y, width, height}; null when it is not one. */
export const boxOf = quad => (Array.isArray(quad) && quad.length === 8 && quad.every(Number.isFinite)
  ? (({xs, ys}) => ({x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys)}))({xs: [quad[0], quad[2], quad[4], quad[6]], ys: [quad[1], quad[3], quad[5], quad[7]]})
  : null);

/** Pure: whether a point may be pressed. `boxes`: one per frame of another site, null when its box could not be read. -> {ok} or {ok: false, why}. */
export function pressAt({x, y}, boxes, margin = MARGIN) {
  if (boxes.some(box => box === null)) return {ok: false, why: 'a frame of another site whose place cannot be read'};
  const inside = boxes.some(box => x >= box.x - margin && x <= box.x + box.width + margin && y >= box.y - margin && y <= box.y + box.height + margin);
  return inside ? {ok: false, why: 'on or beside another site\'s frame'} : {ok: true};
}

/** The boxes of every other site's frame now, in the page's view, read through `send` (the engine's own debugger). A frame inside another is placed by the outer one. */
export async function boxesNow(send) {
  const {frameTree} = await send('Page.getFrameTree');
  const holders = [...new Set(otherSites(frameTree).map(each => each.holder))];
  return Promise.all(holders.map(async frameId => {
    try {
      const {backendNodeId} = await send('DOM.getFrameOwner', {frameId});
      return boxOf((await send('DOM.getBoxModel', {backendNodeId}))?.model?.border);
    } catch { return null; }
  }));
}

/** Pure: whether a frame (Electron's) is of another site than the page, or inside one. */
export function inOtherSite(frame, page) {
  for (let at = frame; at && at !== page; at = at.parent) if (!OWN.test(at.url || '') && siteOf(at.url) !== siteOf(page?.url)) return true;
  return false;
}
