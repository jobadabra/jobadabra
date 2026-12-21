// The watch's read of the page after a Submit: the title, headings and fields of the top document, and the text with what is NEW since the press first, from every frame it can read.
// Why: see panel-after.js. A page with nothing new reads exactly as the snapshot taken at the press does, so "unchanged" still means unchanged.
const NEW_LIMIT = 1200, PAGE_LIMIT = 1500;

/** Runs inside each frame (executeScript): it names nothing from this module. */
export function frameRead() {
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const headings = [...document.querySelectorAll('h1, h2')].map(el => clean(el.innerText)).filter(Boolean).slice(0, 6);
  const inputs = [...document.querySelectorAll('input, textarea, select')].filter(el => el.type !== 'hidden' && el.getClientRects().length).length;
  const since = window.__jobadabraAfterPress?.read() || {marked: false, now: [], gone: []};
  return {title: clean(document.title).slice(0, 180), headings, text: clean(document.body?.innerText).slice(0, 4000), inputs, since, born: performance.timeOrigin};
}

const joined = lines => [...new Set(lines)].join(' | ');
/** Pure: the frames' reads as one reading. `frames`: [{frameId, result}]; the top document is frameId 0; `pressAt` when the Submit was pressed. */
export function composeReading(frames, pressAt) {
  const top = frames.find(frame => frame.frameId === 0)?.result || frames[0]?.result;
  if (!top) return null;
  const others = frames.map(frame => frame.result).filter(one => one && one !== top);
  // A frame where the press was made says what is new in it. One whose document began after the press is new as a whole. One that was already there and saw no press says nothing: its text is not news.
  const framed = others.flatMap(one => (one.since?.marked ? one.since.now.concat(one.since.gone) : one.born > pressAt ? [one.text] : []).filter(Boolean));
  const fresh = joined([...(top.since?.now || []), ...framed, ...(top.since?.gone || [])]).slice(0, NEW_LIMIT);
  const page = String(top.text || '').slice(0, PAGE_LIMIT);
  return {title: top.title, headings: top.headings, inputs: top.inputs, text: fresh ? `NEW SINCE THE PRESS: ${fresh} || THE PAGE: ${page.slice(0, PAGE_LIMIT - 300)}` : page};
}

/** The tab's reading after a press, or null when no frame could be read. */
export async function readAfterPress(tabId, pressAt) {
  const read = allFrames => chrome.scripting.executeScript({target: {tabId, allFrames}, func: frameRead}).catch(() => []);
  let frames = (await read(true)).filter(frame => frame?.result);
  // Review on #5109: a frame the browser may not read can refuse the whole injection; the top page is then read alone, as before.
  if (!frames.length) frames = (await read(false)).filter(frame => frame?.result);
  return composeReading(frames, pressAt);
}
