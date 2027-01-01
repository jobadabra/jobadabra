// A tailored PDF's pictures (lib/pdf-edit/photos.js): reduced to 300 dpi at their printed size, lossless; anything not certain stays byte for byte.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PDFDocument, PDFName, concatTransformationMatrix, decodePDFRawStream, drawObject, popGraphicsState, pushGraphicsState} from 'pdf-lib';
import {compact} from '../../../lib/pdf-edit/compact.js';

const name = key => PDFName.of(key);
const contentOf = pdf => page => {
  const contents = page.node.Contents(), streams = contents.asArray ? contents.asArray().map(ref => pdf.context.lookup(ref)) : [contents];
  return new Uint8Array(Buffer.concat(streams.map(stream => Buffer.concat([Buffer.from(stream.getUnencodedContents ? stream.getUnencodedContents() : decodePDFRawStream(stream).decode()), Buffer.from('\n')]))));
};
// Left half black, right half white: an average keeps the edge and both tones.
const halves = (side, n) => Uint8Array.from({length: side * side * n}, (_, i) => (Math.floor(i / n) % side < side / 2 ? 0 : 255));
const image = (pdf, side, extra = {}, n = 3) => pdf.context.register(pdf.context.flateStream(halves(side, n),
  {Type: 'XObject', Subtype: 'Image', Width: side, Height: side, ColorSpace: n === 3 ? 'DeviceRGB' : 'DeviceGray', BitsPerComponent: 8, ...extra}));

async function drawn(ref, pdf, ...points) {
  const page = pdf.addPage([595, 842]);
  page.node.setXObject(name('Im1'), ref);
  for (const size of points) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(size, 0, 0, size, 100, 100), drawObject('Im1'), popGraphicsState());
  await compact(pdf, contentOf(pdf));
  const picture = pdf.context.lookup(ref);
  return {picture, width: picture.dict.lookup(name('Width')).asNumber(), bytes: () => decodePDFRawStream(picture).decode()};
}

test('a photo sharper than 300 dpi where it prints is reduced to that, and looks the same', async () => {
  const pdf = await PDFDocument.create(), ref = image(pdf, 1400), before = pdf.context.lookup(ref).sizeInBytes();
  const {picture, width, bytes} = await drawn(ref, pdf, 85);
  assert.equal(width, 355);
  assert.ok(picture.sizeInBytes() < before);
  assert.deepEqual([bytes().length, bytes()[0], bytes()[354 * 3]], [355 * 355 * 3, 0, 255]);
});

test('drawn at two sizes, the larger one decides', async () => {
  const pdf = await PDFDocument.create();
  assert.equal((await drawn(image(pdf, 1400), pdf, 40, 170)).width, 709);
});

test('its own transparency shrinks with it', async () => {
  const pdf = await PDFDocument.create(), mask = image(pdf, 1000, {}, 1);
  await drawn(image(pdf, 1000, {SMask: mask}), pdf, 72);
  assert.equal(pdf.context.lookup(mask).dict.lookup(name('Width')).asNumber(), 300);
});

test('clear pixels do not darken a see-through picture', async () => {
  const pdf = await PDFDocument.create(), side = 600;
  // Every other pixel is clear black, the rest solid white: it draws as white, and must stay white.
  const picture = (bytes, extra, space) => pdf.context.register(pdf.context.flateStream(bytes, {Type: 'XObject', Subtype: 'Image', Width: side, Height: side, ColorSpace: space, BitsPerComponent: 8, ...extra}));
  const dots = Uint8Array.from({length: side * side}, (_, i) => ((i % side + Math.floor(i / side)) % 2 ? 255 : 0));
  const mask = picture(dots, {}, 'DeviceGray');
  const {width, bytes} = await drawn(picture(Uint8Array.from(dots), {SMask: mask}, 'DeviceGray'), pdf, 72);
  assert.deepEqual([width, Math.min(...bytes())], [300, 255]);
});

test('what cannot be read for certain stays byte for byte, and so does a small picture', async () => {
  for (const [label, side, extra] of [['a predictor', 900, {DecodeParms: {Predictor: 12}}], ['a colour key', 900, {Mask: [0, 0, 0, 0, 0, 0]}], ['already small', 300, {}]]) {
    const pdf = await PDFDocument.create(), ref = image(pdf, side, extra), before = Buffer.from(pdf.context.lookup(ref).getContents());
    const {picture} = await drawn(ref, pdf, 72);
    assert.deepEqual([label, Buffer.from(picture.getContents()).equals(before)], [label, true]);
  }
});

test('a picture that is also another one\'s transparency keeps its size', async () => {
  const pdf = await PDFDocument.create(), mask = image(pdf, 1000, {}, 1), parent = image(pdf, 1000, {SMask: mask});
  const page = pdf.addPage([595, 842]);
  page.node.setXObject(name('Mk1'), mask);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(36, 0, 0, 36, 10, 10), drawObject('Mk1'), popGraphicsState());
  await drawn(parent, pdf, 72);
  assert.equal(pdf.context.lookup(mask).dict.lookup(name('Width')).asNumber(), 1000);
});

test('page instructions that close more than they open leave every picture', async () => {
  const pdf = await PDFDocument.create(), ref = image(pdf, 900);
  const page = pdf.addPage([595, 842]);
  page.pushOperators(popGraphicsState());
  assert.equal((await drawn(ref, pdf, 72)).width, 900);
});

test('nested content leaves every picture: its printed size is not known from the page', async () => {
  const pdf = await PDFDocument.create(), ref = image(pdf, 900);
  const form = pdf.context.register(pdf.context.flateStream('', {Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1]}));
  const page = pdf.addPage([595, 842]);
  page.node.setXObject(name('Fm1'), form);
  page.pushOperators(drawObject('Fm1'));
  assert.equal((await drawn(ref, pdf, 72)).width, 900);
});
