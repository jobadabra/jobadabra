// Reduces a tailored PDF's pictures to 300 dpi at the size they are printed, lossless; one that cannot be read or placed with certainty stays as it is.
// A 1400 px photo drawn 3 cm wide made the CV 2.65 MB (1 Jan 2027). Guard: test/unit/cv/pdf-edit-photos.test.js.
import {PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, decodePDFRawStream} from 'pdf-lib';
import {lex} from './lex.js';

const DPI = 300;
const name = key => PDFName.of(key);
const get = (dict, key) => dict?.get(name(key));
const lookup = (dict, key) => dict?.lookup(name(key));

// The largest printed size, in points, of each picture a page's own content draws, into `sizes` (ref -> [width, height]). -> false when the content cannot be followed.
function placed(sizes, xobjects, content) {
  const stack = [];
  let m = [1, 0, 0, 1];
  for (const op of lex(content)) {
    if (op.op === 'BI…EI') return false;   // inline bytes can be mistaken for an end marker (compact.js)
    if (op.op === 'q') stack.push(m);
    else if (op.op === 'Q') { if (!stack.length) return false; m = stack.pop(); }   // more closes than opens: the size is not known
    else if (op.op === 'cm') {
      const [a, b, c, d] = op.operands.map(each => each.num);
      if (![a, b, c, d].every(Number.isFinite)) return false;
      m = [a * m[0] + b * m[2], a * m[1] + b * m[3], c * m[0] + d * m[2], c * m[1] + d * m[3]];
    } else if (op.op === 'Do') {
      const ref = get(xobjects, op.operands[0]?.name);
      if (!(ref instanceof PDFRef)) continue;
      const [w, h] = sizes.get(ref) || [0, 0];
      sizes.set(ref, [Math.max(w, Math.hypot(m[0], m[1])), Math.max(h, Math.hypot(m[2], m[3]))]);
    }
  }
  return true;
}

// Channels of a colour space that can be averaged, else 0 (indexed, separation, CMYK and the like stay).
function channels(space) {
  if (space === name('DeviceRGB')) return 3;
  if (space === name('DeviceGray')) return 1;
  if (!(space instanceof PDFArray) || space.lookup(0) !== name('ICCBased')) return 0;
  const n = space.lookup(1)?.dict?.lookup(name('N'))?.asNumber();
  return n === 1 || n === 3 ? n : 0;
}

// A picture's pixels, only when they can be read for certain: 8 bits, Flate alone with no predictor, no colour-key or remapping. -> {stream, width, height, n, bytes} | null
function pixels(stream) {
  if (!(stream instanceof PDFRawStream)) return null;
  const dict = stream.dict;
  let filter = lookup(dict, 'Filter');
  if (filter instanceof PDFArray && filter.size() === 1) filter = filter.lookup(0);
  const params = lookup(dict, 'DecodeParms');
  if (filter !== name('FlateDecode') || lookup(dict, 'Subtype') !== name('Image') || ['Mask', 'Decode', 'ImageMask', 'Matte', 'SMaskInData'].some(key => get(dict, key))) return null;
  if (params && (!(params instanceof PDFDict) || (lookup(params, 'Predictor')?.asNumber() ?? 1) !== 1)) return null;
  const width = lookup(dict, 'Width')?.asNumber(), height = lookup(dict, 'Height')?.asNumber(), n = channels(lookup(dict, 'ColorSpace'));
  if (!width || !height || !n || lookup(dict, 'BitsPerComponent')?.asNumber() !== 8) return null;
  let bytes;
  try { bytes = decodePDFRawStream(stream).decode(); } catch { return null; }   // a damaged stream keeps its original bytes
  return bytes.length === width * height * n ? {stream, width, height, n, bytes} : null;
}

// Each new pixel is the average of the old ones it covers, parts of a pixel counted by their part. With `seen` (the picture's transparency), a pixel counts by how much
// of it shows: the colour hidden under a clear one must not darken its neighbours.
function shrink({bytes, width, height, n}, toWidth, toHeight, seen = null) {
  const spans = (from, to) => Array.from({length: to}, (_, i) => {
    const start = i * from / to, end = (i + 1) * from / to, span = [];
    for (let p = Math.floor(start); p < end && p < from; p++) span.push([p, (Math.min(end, p + 1) - Math.max(start, p)) / (end - start)]);
    return span;
  });
  const columns = spans(width, toWidth), rows = spans(height, toHeight), out = new Uint8Array(toWidth * toHeight * n);
  let at = 0;
  for (const row of rows) for (const column of columns) for (let c = 0; c < n; c++) {
    let sum = 0, shown = 0, any = 0;
    for (const [y, wy] of row) for (const [x, wx] of column) {
      const value = bytes[(y * width + x) * n + c], part = wx * wy, weight = part * (seen ? seen[y * width + x] : 1);
      sum += value * weight; shown += weight; any += value * part;
    }
    out[at++] = Math.min(255, Math.round(shown ? sum / shown : any));
  }
  return out;
}

function replace(context, ref, picture, toWidth, toHeight, seen) {
  const kept = {};
  for (const [key, value] of picture.stream.dict.entries()) if (!['Filter', 'DecodeParms', 'Length', 'Width', 'Height'].includes(key.decodeText())) kept[key.decodeText()] = value;
  const smaller = context.flateStream(shrink(picture, toWidth, toHeight, seen), {...kept, Width: toWidth, Height: toHeight});
  if (smaller.sizeInBytes() < picture.stream.sizeInBytes()) context.assign(ref, smaller);
}

function reduce(context, ref, [pointsWide, pointsHigh], maskUsers, drawnRefs) {
  const picture = pixels(context.lookup(ref));
  if (!picture) return;
  const scale = Math.max(Math.ceil(pointsWide * DPI / 72) / picture.width, Math.ceil(pointsHigh * DPI / 72) / picture.height);
  if (!(scale > 0) || scale > 0.95) return;   // already about as sharp as it prints, or not measurable
  const maskRef = get(picture.stream.dict, 'SMask'), mask = maskRef && pixels(context.lookup(maskRef));
  const size = from => [Math.max(1, Math.round(from.width * scale)), Math.max(1, Math.round(from.height * scale))];
  // A see-through picture is shrunk only with its transparency, which must be readable, its own size and this picture's alone: its colours are averaged by it.
  const own = mask && maskUsers.get(maskRef) === 1 && !drawnRefs.has(maskRef) && mask.n === 1 && mask.width === picture.width && mask.height === picture.height;
  if (maskRef && !own) return;
  replace(context, ref, picture, ...size(picture), mask?.bytes);
  if (mask) replace(context, maskRef, mask, ...size(mask));
}

/** Shrinks the pictures the pages draw. Any nested content or a page unit of its own leaves every picture as it is: its printed size cannot be told from the page alone. */
export function shrinkPictures(pdf, dicts, contentOf) {
  if ([...dicts].some(dict => ['Form', 'Type3'].some(subtype => lookup(dict, 'Subtype') === name(subtype)) || get(dict, 'PatternType') || get(dict, 'UserUnit'))) return;
  const sizes = new Map(), maskUsers = new Map();
  try {
    for (const page of pdf.getPages()) if (!placed(sizes, lookup(page.node.Resources(), 'XObject'), contentOf(page))) return;
  } catch { return; }   // an unreadable content stream leaves the pictures intact
  for (const dict of dicts) { const mask = get(dict, 'SMask'); if (mask instanceof PDFRef) maskUsers.set(mask, (maskUsers.get(mask) || 0) + 1); }
  // A picture that is also another's transparency keeps its size: where it draws as that, its printed size is not the one measured here.
  for (const [ref, size] of sizes) if (!maskUsers.has(ref)) reduce(pdf.context, ref, size, maskUsers, sizes);
}
