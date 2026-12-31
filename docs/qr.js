// QR codes: byte mode, level M, versions 1 to 20. Tables go by version.
const QR_EC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30,
  22, 22, 24, 24, 28, 28, 26, 26, 26];
const QR_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11,
  13, 14, 16];
const QR_PADS = [0xEC, 0x11];
const QR_QUIET = 4;
const QR_MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2,
  x => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2,
  (x, y) => ((x + y) % 2 + x * y % 3) % 2];
const QR_FINDER_LIKE = ["10111010000", "00001011101"];

function qrTotalCodewords(version) {
  let modules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = Math.floor(version / 7) + 2;
    modules -= (25 * n - 10) * n - 55;
    if (version >= 7) modules -= 36;
  }
  return Math.floor(modules / 8);
}

const qrDataCodewords = version => qrTotalCodewords(version) -
  QR_EC_PER_BLOCK[version] * QR_BLOCKS[version];
const qrCountBits = version => version <= 9 ? 8 : 16;

function qrVersionFor(length) {
  for (let v = 1; v < QR_BLOCKS.length; v++) {
    if (4 + qrCountBits(v) + 8 * length <= 8 * qrDataCodewords(v)) return v;
  }
  throw new Error("That's too long for a QR code");
}

// Mode, count, bytes, terminator and padding, as codewords.
function qrData(bytes, version) {
  const bits = [];
  const put = (value, count) => {
    for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, qrCountBits(version));
  bytes.forEach(byte => put(byte, 8));
  const capacity = qrDataCodewords(version);
  put(0, Math.min(4, capacity * 8 - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) {
    words.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  }
  for (let i = 0; words.length < capacity; i++) words.push(QR_PADS[i % 2]);
  return words;
}

// Product in GF(256) with the polynomial 0x11D.
function qrMultiply(a, b) {
  let product = 0;
  for (let i = 7; i >= 0; i--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11D);
    product ^= ((b >>> i) & 1) * a;
  }
  return product;
}

// The generator polynomial without its leading 1.
function qrDivisor(degree) {
  const divisor = Array(degree).fill(0);
  divisor[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = qrMultiply(divisor[j], root) ^ (divisor[j + 1] ?? 0);
    }
    root = qrMultiply(root, 2);
  }
  return divisor;
}

function qrRemainder(data, divisor) {
  const rest = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    divisor.forEach((c, i) => { rest[i] ^= qrMultiply(c, factor); });
  }
  return rest;
}

// Splits into blocks, adds error correction and interleaves them.
function qrCodewords(data, version) {
  const total = qrTotalCodewords(version);
  const blocks = QR_BLOCKS[version];
  const ecLength = QR_EC_PER_BLOCK[version];
  const shortData = Math.floor(total / blocks) - ecLength;
  const numShort = blocks - total % blocks;
  const divisor = qrDivisor(ecLength);
  const parts = [];
  for (let i = 0, at = 0; i < blocks; i++) {
    const length = shortData + (i < numShort ? 0 : 1);
    const part = data.slice(at, at + length);
    at += length;
    parts.push({ part, ec: qrRemainder(part, divisor) });
  }
  const words = [];
  for (let i = 0; i <= shortData; i++) {
    for (const { part } of parts) if (i < part.length) words.push(part[i]);
  }
  for (let i = 0; i < ecLength; i++) {
    for (const { ec } of parts) words.push(ec[i]);
  }
  return words;
}

// A module that is part of the fixed patterns, not of the data.
function qrSet(grid, x, y, dark) {
  grid.modules[y][x] = Boolean(dark);
  grid.fixed[y][x] = true;
}

// A square of rings around x, y; `light` says which distances are light.
function qrRings(grid, x, y, radius, light) {
  const size = grid.modules.length;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const [px, py] = [x + dx, y + dy];
      if (px < 0 || py < 0 || px >= size || py >= size) continue;
      const far = Math.max(Math.abs(dx), Math.abs(dy));
      qrSet(grid, px, py, !light.includes(far));
    }
  }
}

function qrAlignmentAt(version) {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  const positions = [6];
  for (let at = 17 + 4 * version - 7; positions.length < n; at -= step) {
    positions.splice(1, 0, at);
  }
  return positions;
}

function qrFormat(grid, mask) {
  const size = grid.modules.length;
  let rest = mask;  // level M is 00 in front of the mask
  for (let i = 0; i < 10; i++) {
    rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  }
  const bits = ((mask << 10) | rest) ^ 0x5412;
  const bit = i => (bits >>> i) & 1;
  for (let i = 0; i <= 5; i++) qrSet(grid, 8, i, bit(i));
  qrSet(grid, 8, 7, bit(6));
  qrSet(grid, 8, 8, bit(7));
  qrSet(grid, 7, 8, bit(8));
  for (let i = 9; i < 15; i++) qrSet(grid, 14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) qrSet(grid, size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) qrSet(grid, 8, size - 15 + i, bit(i));
  qrSet(grid, 8, size - 8, true);
}

function qrVersionInfo(grid, version) {
  if (version < 7) return;
  let rest = version;
  for (let i = 0; i < 12; i++) {
    rest = (rest << 1) ^ ((rest >>> 11) * 0x1F25);
  }
  const bits = (version << 12) | rest;
  for (let i = 0; i < 18; i++) {
    const a = grid.modules.length - 11 + i % 3;
    const b = Math.floor(i / 3);
    qrSet(grid, a, b, (bits >>> i) & 1);
    qrSet(grid, b, a, (bits >>> i) & 1);
  }
}

function qrGrid(version) {
  const size = 17 + 4 * version;
  const blank = () => Array.from({ length: size },
    () => Array(size).fill(false));
  const grid = { modules: blank(), fixed: blank() };
  for (let i = 0; i < size; i++) {
    qrSet(grid, 6, i, i % 2 === 0);
    qrSet(grid, i, 6, i % 2 === 0);
  }
  // Finders, each with its light separator.
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    qrRings(grid, x, y, 4, [2, 4]);
  }
  const at = qrAlignmentAt(version);
  const last = at.length - 1;
  at.forEach((x, i) => at.forEach((y, j) => {
    const onFinder = (i === 0 && (j === 0 || j === last)) ||
      (i === last && j === 0);
    if (!onFinder) qrRings(grid, x, y, 2, [1]);
  }));
  qrFormat(grid, 0);  // reserves the modules; written again per mask
  qrVersionInfo(grid, version);
  return grid;
}

// Zigzags up and down in pairs of columns, from the bottom right.
function qrPlace({ modules, fixed }, words) {
  const size = modules.length;
  let next = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;  // the timing column
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (fixed[y][x] || next >= words.length * 8) continue;
        modules[y][x] = Boolean((words[next >>> 3] >>> (7 - next % 8)) & 1);
        next++;
      }
    }
  }
}

function qrMasked(grid, mask) {
  const modules = grid.modules.map((row, y) => row.map((dark, x) =>
    grid.fixed[y][x] ? dark : dark !== (QR_MASKS[mask](x, y) === 0)));
  qrFormat({ modules, fixed: grid.fixed }, mask);
  return modules;
}

// Runs of one colour and finder look-alikes in a row or column.
function qrLinePenalty(line) {
  let [penalty, run] = [0, 0];
  for (let i = 0; i < line.length; i++) {
    run = line[i] === line[i - 1] ? run + 1 : 1;
    if (run === 5) penalty += 3;
    else if (run > 5) penalty += 1;
  }
  for (const pattern of QR_FINDER_LIKE) {
    for (let i = line.indexOf(pattern); i >= 0;
      i = line.indexOf(pattern, i + 1)) penalty += 40;
  }
  return penalty;
}

function qrPenalty(modules) {
  const size = modules.length;
  const text = cells => cells.map(Number).join("");
  let [penalty, dark] = [0, 0];
  for (let i = 0; i < size; i++) {
    penalty += qrLinePenalty(text(modules[i])) +
      qrLinePenalty(text(modules.map(row => row[i])));
    for (let x = 0; x < size; x++) {
      const colour = modules[i][x];
      if (colour) dark++;
      if (i && x && colour === modules[i][x - 1] &&
          colour === modules[i - 1][x] &&
          colour === modules[i - 1][x - 1]) penalty += 3;
    }
  }
  const share = dark * 100 / (size * size);
  return penalty + Math.floor(Math.abs(share - 50) / 5) * 10;
}

// Rows of booleans, true for dark, without the quiet zone.
function qrModules(text) {
  const bytes = new TextEncoder().encode(text);
  const version = qrVersionFor(bytes.length);
  const grid = qrGrid(version);
  qrPlace(grid, qrCodewords(qrData(bytes, version), version));
  let [best, least] = [null, Infinity];
  for (let mask = 0; mask < QR_MASKS.length; mask++) {
    const modules = qrMasked(grid, mask);
    const penalty = qrPenalty(modules);
    if (penalty < least) [best, least] = [modules, penalty];
  }
  return best;
}

// One path for all dark modules, a stroke for each run in a row.
function qrPath(modules) {
  return modules.map((row, y) => {
    let d = "";
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let length = 1;
      while (row[x + length]) length++;
      d += `M${x + QR_QUIET} ${y + QR_QUIET}h${length}v1h-${length}z`;
      x += length;
    }
    return d;
  }).join("");
}

function drawQr(text, label) {
  const modules = qrModules(text);
  const side = modules.length + 2 * QR_QUIET;
  const svg = svgNode("svg", { viewBox: `0 0 ${side} ${side}`, role: "img",
    "aria-label": label, "shape-rendering": "crispEdges" });
  svg.append(svgNode("path", { class: "dark", d: qrPath(modules) }));
  return svg;
}
