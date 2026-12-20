// Compacts a tailored PDF's live objects and subsets flat-page TrueType fonts without changing character codes or glyph IDs.
import {createHash} from 'node:crypto';
import {PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {lex, SHOW} from './lex.js';

const name = key => PDFName.of(key);
const get = (dict, key) => dict?.get(name(key));
const lookup = (dict, key) => dict?.lookup(name(key));
const is = (dict, key, value) => lookup(dict, key) === name(value);
const refsOf = (context, aliases = new Map()) => {
  const refs = new Set(), dicts = new Set();
  const visit = value => {
    if (value instanceof PDFRef) {
      const ref = aliases.get(value) || value;
      if (!refs.has(ref)) { refs.add(ref); visit(context.lookup(ref)); }
      return ref;
    }
    const dict = value instanceof PDFStream ? value.dict : value;
    if (dict instanceof PDFDict && !dicts.has(dict)) {
      dicts.add(dict);
      for (const [key, child] of dict.entries()) dict.set(key, visit(child));
    }
    if (value instanceof PDFArray) value.asArray().forEach((child, index) => value.set(index, visit(child)));
    return value;
  };
  Object.values(context.trailerInfo).forEach(visit);
  return {refs, dicts};
};

function duplicateStreams(context, refs, dicts) {
  const programs = new Set([...dicts].flatMap(dict => ['FontFile', 'FontFile2', 'FontFile3'].map(key => get(dict, key))));
  const seen = new Map(), aliases = new Map();
  for (const ref of refs) {
    const stream = context.lookup(ref), dict = stream?.dict;
    if (!(stream instanceof PDFRawStream) || (!programs.has(ref) && (!is(dict, 'Subtype', 'Image') || get(dict, 'StructParent')))) continue;
    const entries = dict.entries().filter(([key]) => key !== name('Length')).map(([key, value]) => [key.toString(), value.toString()]);
    const sig = createHash('sha256').update(JSON.stringify(entries.sort())).update(stream.getContents()).digest('hex');
    if (seen.has(sig)) aliases.set(ref, seen.get(sig));
    else seen.set(sig, ref);
  }
  return aliases;
}

function usedCodes(pdf, contentOf) {
  const used = new Map();
  for (const page of pdf.getPages()) {
    const fonts = lookup(page.node.Resources(), 'Font');
    const stack = [];
    let font;
    for (const op of lex(contentOf(page))) {
      if (op.op === 'BI…EI') return null; // Why (20 Dec 2026): arbitrary inline bytes can be mistaken for an end marker by the text lexer.
      if (op.op === 'q') stack.push(font);
      if (op.op === 'Q') font = stack.pop();
      if (op.op === 'Tf') font = lookup(fonts, op.operands[0]?.name);
      if (!SHOW.has(op.op) || !is(font, 'Subtype', 'Type0')) continue;
      if (!used.has(font)) used.set(font, new Set());
      for (const {str} of op.operands) {
        if (!str) continue;
        if (str.length % 2) return null;
        for (let i = 0; i < str.length; i += 2) used.get(font).add(str[i] * 256 + str[i + 1]);
      }
    }
  }
  return used;
}

const descendants = font => lookup(font, 'DescendantFonts')?.lookup?.(0);
function glyphsOf(cidFont, codes) {
  const map = lookup(cidFont, 'CIDToGIDMap');
  if (!map || map === name('Identity')) return codes;
  const data = Buffer.from(decodePDFRawStream(map).decode());
  return [...codes].map(code => code * 2 + 1 < data.length ? data.readUInt16BE(code * 2) : 0);
}

function checksum(bytes) {
  let sum = 0;
  for (let offset = 0; offset < bytes.length; offset += 4) sum = (sum + bytes.readUInt32BE(offset)) >>> 0;
  return sum;
}

function subsetTrueType(bytes, glyphs) {
  if (bytes.readUInt32BE(0) !== 0x00010000) return null;
  const count = bytes.readUInt16BE(4), tables = new Map();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16, tag = bytes.toString('ascii', at, at + 4), start = bytes.readUInt32BE(at + 8), length = bytes.readUInt32BE(at + 12);
    if (start + length > bytes.length) return null;
    tables.set(tag, bytes.subarray(start, start + length));
  }
  // Why (20 Dec 2026): retain GIDs, metrics and hinting for PDF renderers, and leave signed, variable, bitmap and color fonts intact.
  if (['DSIG', 'fvar', 'gvar', 'COLR', 'SVG ', 'sbix', 'CBDT', 'EBDT', 'bdat'].some(tag => tables.has(tag))) return null;
  if ((tables.get('OS/2')?.readUInt16BE(8) || 0) & 0x100) return null; // font embedding license forbids subsetting
  const font = fontkit.create(bytes), original = tables.get('glyf');
  if (!original || !font.loca || glyphs.size >= font.numGlyphs) return null;
  for (const gid of glyphs) {
    if (gid >= font.numGlyphs) return null;
    for (const component of font.getGlyph(gid)._decode()?.components || []) glyphs.add(component.glyphID);
  }

  const head = Buffer.from(tables.get('head')), loca = Buffer.alloc((font.numGlyphs + 1) * 4);
  head.writeUInt32BE(0, 8);
  head.writeInt16BE(1, 50);
  const outlines = [];
  let length = 0;
  for (let gid = 0; gid < font.numGlyphs; gid++) {
    loca.writeUInt32BE(length, gid * 4);
    if (!glyphs.has(gid)) continue;
    const glyph = original.subarray(font.loca.offsets[gid], font.loca.offsets[gid + 1]);
    outlines.push(glyph);
    length += glyph.length;
  }
  loca.writeUInt32BE(length, font.numGlyphs * 4);
  tables.set('head', head).set('loca', loca).set('glyf', Buffer.concat(outlines, length));
  const padded = size => Math.ceil(size / 4) * 4;
  let offset = 12 + count * 16, headAt = 0;
  const result = Buffer.alloc(offset + [...tables.values()].reduce((total, table) => total + padded(table.length), 0));
  bytes.copy(result, 0, 0, 12);
  let entry = 12;
  for (const [tag, table] of tables) {
    result.write(tag, entry, 4, 'ascii');
    table.copy(result, offset);
    result.writeUInt32BE(checksum(result.subarray(offset, offset + padded(table.length))), entry + 4);
    result.writeUInt32BE(offset, entry + 8);
    result.writeUInt32BE(table.length, entry + 12);
    if (tag === 'head') headAt = offset;
    offset += padded(table.length);
    entry += 16;
  }
  result.writeUInt32BE((0xb1b0afba - checksum(result)) >>> 0, headAt + 8);
  return result;
}

function subsetPrograms(pdf, dicts, contentOf) {
  // Why (20 Dec 2026): glyph use in nested content or an appearance can't be inferred from operators on the page.
  if ([...dicts].some(dict => ['Form', 'Type3'].some(subtype => is(dict, 'Subtype', subtype)) || get(dict, 'PatternType') ||
    get(dict, 'AcroForm') || lookup(dict, 'Font') instanceof PDFArray)) return;
  let used;
  try { used = usedCodes(pdf, contentOf); } catch { return; } // An unreadable content stream leaves all font programs intact.
  if (!used) return;
  const parents = new Map(), programs = new Map(), supported = new Set();
  for (const dict of dicts) {
    const child = descendants(dict);
    if (child) parents.set(child, [...(parents.get(child) || []), dict]);
    const descriptor = lookup(dict, 'FontDescriptor'), ref = get(descriptor, 'FontFile2');
    if (ref instanceof PDFRef) {
      programs.set(ref, [...(programs.get(ref) || []), dict]);
      supported.add(descriptor);
    }
  }
  for (const dict of dicts) if (!supported.has(dict)) programs.delete(get(dict, 'FontFile2'));
  for (const [ref, fonts] of programs) {
    const stream = pdf.context.lookup(ref);
    if (!(stream instanceof PDFRawStream) || fonts.some(font => !is(font, 'Subtype', 'CIDFontType2') || !parents.has(font) ||
      parents.get(font).some(parent => !is(parent, 'Encoding', 'Identity-H') || !get(parent, 'ToUnicode')))) continue;
    try {
      const glyphs = new Set([0]);
      for (const font of fonts) for (const parent of parents.get(font)) for (const gid of glyphsOf(font, used.get(parent) || [])) glyphs.add(gid);
      const reduced = subsetTrueType(Buffer.from(decodePDFRawStream(stream).decode()), glyphs);
      if (!reduced) continue;
      const packed = pdf.context.flateStream(reduced, {Length1: reduced.length});
      if (packed.sizeInBytes() < stream.sizeInBytes()) pdf.context.assign(ref, packed);
    } catch {
      // Why (20 Dec 2026): a font program with unsupported tables or damaged offsets keeps its original bytes.
    }
  }
}

/** Keeps only trailer-reachable objects and reduces provably equivalent resources before saving the tailored copy. */
export async function compact(pdf, contentOf) {
  await pdf.flush();
  const {refs, dicts} = refsOf(pdf.context);
  const aliases = duplicateStreams(pdf.context, refs, dicts);
  const live = refsOf(pdf.context, aliases);
  subsetPrograms(pdf, live.dicts, contentOf);
  for (const [ref] of pdf.context.enumerateIndirectObjects()) if (!live.refs.has(ref)) pdf.context.delete(ref);
}
