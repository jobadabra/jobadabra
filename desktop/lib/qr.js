// A QR code from a short text (up to 213 bytes), without a package: byte mode, error correction M, the smallest of versions 1 to 10. Pure. ISO/IEC 18004.
// Used for the code that connects an iPhone (lib/phone-pair.js): its text is a secret, so it is drawn here and never sent to a drawing service. Guard: test/unit/main/qr.test.js.
const TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346], CHECK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];   // per version, level M
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = [], LOG = [];
for (let n = 0, x = 1; n < 255; n++) { EXP[n] = x; LOG[x] = n; x = x << 1 ^ (x > 127 ? 0x11d : 0); }
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** The check bytes of one block (Reed-Solomon). */
function checkBytes(data, count) {
  let poly = [1];
  for (let n = 0; n < count; n++) poly = [...poly, 0].map((value, at) => value ^ times(poly[at - 1] || 0, EXP[n]));
  const rest = [...data, ...Array(count).fill(0)];
  for (let at = 0; at < data.length; at++) { const lead = rest[at]; if (lead) poly.forEach((value, n) => { rest[at + n] ^= times(value, lead); }); }
  return rest.slice(data.length);
}
/** The text as the code's bytes, in the order they are drawn. */
function bytesOf(text, version) {
  const bytes = Buffer.from(text), room = TOTAL[version - 1] - CHECK[version - 1] * BLOCKS[version - 1], bits = [];
  const put = (value, length) => { for (let n = length - 1; n >= 0; n--) bits.push(value >> n & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16); for (const byte of bytes) put(byte, 8);
  put(0, Math.min(4, room * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let at = 0; at < bits.length; at += 8) data.push(parseInt(bits.slice(at, at + 8).join(''), 2));
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);
  const count = BLOCKS[version - 1], short = Math.floor(room / count), longer = room % count, blocks = [];
  for (let n = 0, at = 0; n < count; n++) { const size = short + (n >= count - longer ? 1 : 0); blocks.push(data.slice(at, at += size)); }
  const checks = blocks.map(block => checkBytes(block, CHECK[version - 1])), out = [];
  for (let n = 0; n <= short; n++) for (const block of blocks) if (n < block.length) out.push(block[n]);
  for (let n = 0; n < CHECK[version - 1]; n++) for (const block of checks) out.push(block[n]);
  return out;
}
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
const remainder = (value, poly, length) => { let rest = value << length; const top = 31 - Math.clz32(poly); for (let n = 31 - Math.clz32(rest); n >= top; n = 31 - Math.clz32(rest)) rest ^= poly << (n - top); return rest; };

/** Sets one square, or nothing outside the drawing. */
const setter = grid => (x, y, on) => { if (grid[y]?.[x] !== undefined) grid[y][x] = on ? 1 : 0; };
/** The dotted lines, the small aligning squares and the three corner squares. */
function drawMarks(set, size, version) {
  const square = (cx, cy, reach, on) => { for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) set(cx + x, cy + y, on(Math.max(Math.abs(x), Math.abs(y)))); };
  for (let n = 0; n < size; n++) { set(n, 6, n % 2 === 0); set(6, n, n % 2 === 0); }
  const at = ALIGN[version - 1], corners = [`6 6`, `6 ${at.at(-1)}`, `${at.at(-1)} 6`];
  for (const [x, y] of at.flatMap(a => at.map(b => [a, b]))) if (!corners.includes(`${x} ${y}`)) square(x, y, 2, far => far !== 1);
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, far => far !== 2 && far !== 4);
}
/** Where bit n of the format goes beside the top left corner square. */
const formatSpot = n => { if (n < 6) return [8, n]; if (n < 8) return [8, n + 1]; return n === 8 ? [7, 8] : [14 - n, 8]; };
/** Which level, mask and version the drawing has, each written twice. */
function drawFacts(set, size, version, mask) {
  const format = ((mask << 10) | remainder(mask, 0x537, 10)) ^ 0x5412;   // level M is 00
  for (let n = 0; n < 15; n++) { const on = format >> n & 1; set(...(n < 8 ? [size - 1 - n, 8] : [8, size - 15 + n]), on); set(...formatSpot(n), on); }
  set(8, size - 8, 1);
  if (version < 7) return;
  const info = version << 12 | remainder(version, 0x1f25, 12);
  for (let n = 0; n < 18; n++) { const a = size - 11 + n % 3, b = Math.floor(n / 3), on = info >> n & 1; set(a, b, on); set(b, a, on); }
}
/** Every square in the order the bits are read: two columns at a time from the right, up then down, never the dotted column. */
function* readingOrder(size) {
  let up = true;
  for (let right = size - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++) { const y = up ? size - 1 - n : n; yield [right, y]; yield [right - 1, y]; }
  }
}
/** The whole drawing with one mask: the marks, the facts, then the bytes in every square still free. */
function draw(bytes, version, mask) {
  const size = 17 + 4 * version, grid = Array.from({length: size}, () => Array(size).fill(null)), set = setter(grid);
  drawMarks(set, size, version); drawFacts(set, size, version, mask);
  let bit = 0;
  for (const [x, y] of readingOrder(size)) {
    if (grid[y][x] !== null) continue;
    const on = bytes[bit >> 3] >> (7 - bit % 8) & 1; bit++;   // past the last byte: 0
    grid[y][x] = on ^ (MASKS[mask](x, y) === 0 ? 1 : 0);
  }
  return grid;
}
/** How hard a drawing is to read: long runs, blocks, shapes like the corner squares, too dark or too light. */
function trouble(grid) {
  const size = grid.length, lines = [...grid, ...grid.map((_, x) => grid.map(row => row[x]))].map(line => line.join(''));
  let sum = 0;
  for (const line of lines) { for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) sum += run.length - 2; sum += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length; }
  for (let y = 1; y < size; y++) for (let x = 1; x < size; x++) if (grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) sum += 3;
  return sum + 10 * Math.floor(Math.abs(grid.flat().filter(Boolean).length / size ** 2 * 100 - 50) / 5);
}

/** -> rows of 0 and 1 (1 = dark), without the white edge it needs around it (4 squares). Throws when the text is too long. */
export function qr(text) {
  const length = Buffer.byteLength(text), version = TOTAL.findIndex((total, at) => length <= total - CHECK[at] * BLOCKS[at] - (at < 9 ? 2 : 3)) + 1;
  if (!version) throw new Error('too long for this code');   // never the text itself: it is a secret
  const bytes = bytesOf(text, version);
  return MASKS.map((_, mask) => draw(bytes, version, mask)).map(grid => ({grid, sum: trouble(grid)})).sort((a, b) => a.sum - b.sum)[0].grid;
}
