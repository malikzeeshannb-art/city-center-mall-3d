/* ==========================================================================
   js/qr.js
   Tiny offline QR code generator (no network, no library).
   Byte mode, error correction level M, versions 1-10 (up to 213 bytes,
   plenty for a web address).

   AreaMap.qr.matrix(text)        -> array of rows of booleans (true = dark)
   AreaMap.qr.svg(text, options)  -> SVG markup string
        options: { margin: 4, fg: "#0f172a", bg: "#ffffff", label: "..." }

   How it works (short): text -> bytes -> add padding -> split in blocks and
   add Reed-Solomon error-correction bytes -> place bits in the grid around
   the fixed patterns -> pick the mask with the lowest penalty -> add format
   and version bits.
   ========================================================================== */
(function () {
  "use strict";

  /* Level M tables, index = version - 1 (versions 1..10) */
  const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  const NUM_BLOCKS    = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

  /* ---------- Reed-Solomon over GF(256), polynomial 0x11D ---------- */
  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
    return z;
  }
  function rsGenerator(degree) {
    const r = new Array(degree).fill(0);
    r[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) { r[j] = gfMul(r[j], root); if (j + 1 < degree) r[j] ^= r[j + 1]; }
      root = gfMul(root, 2);
    }
    return r;
  }
  function rsRemainder(data, gen) {
    const r = new Array(gen.length).fill(0);
    data.forEach((b) => {
      const f = b ^ r.shift();
      r.push(0);
      gen.forEach((g, i) => { r[i] ^= gfMul(g, f); });
    });
    return r;
  }

  /* ---------- sizes ---------- */
  function rawModules(ver) {
    let n = (16 * ver + 128) * ver + 64;
    if (ver >= 2) { const a = Math.floor(ver / 7) + 2; n -= (25 * a - 10) * a - 55; if (ver >= 7) n -= 36; }
    return n;
  }
  const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver - 1] * NUM_BLOCKS[ver - 1];

  function toBytes(text) {                                  /* UTF-8 */
    return Array.from(unescape(encodeURIComponent(text)), (c) => c.charCodeAt(0));
  }

  /* ---------- 1. bytes -> final codeword sequence ---------- */
  function buildCodewords(bytes, ver) {
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4);                                              /* byte mode */
    put(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach((b) => put(b, 8));
    const cap = dataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length));                 /* terminator */
    while (bits.length % 8) bits.push(0);
    for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));

    const nb = NUM_BLOCKS[ver - 1], eccLen = ECC_PER_BLOCK[ver - 1];
    const total = Math.floor(rawModules(ver) / 8);
    const shortLen = Math.floor(total / nb), numShort = nb - (total % nb);
    const gen = rsGenerator(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const len = shortLen - eccLen + (i < numShort ? 0 : 1);
      const d = data.slice(k, k + len); k += len;
      blocks.push({ d, e: rsRemainder(d, gen) });
    }
    const out = [];
    for (let i = 0; i <= shortLen - eccLen; i++) blocks.forEach((b) => { if (i < b.d.length) out.push(b.d[i]); });
    for (let i = 0; i < eccLen; i++) blocks.forEach((b) => out.push(b.e[i]));
    return out;
  }

  /* ---------- 2. grid ---------- */
  function makeGrid(ver) {
    const size = ver * 4 + 17;
    const cells = Array.from({ length: size }, () => new Array(size).fill(false));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));    /* function module? */
    const set = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { cells[y][x] = dark; fn[y][x] = true; } };

    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }          /* timing */
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(([cx, cy]) => {                                 /* finders */
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    });
    if (ver > 1) {                                                                                  /* alignment */
      const n = Math.floor(ver / 7) + 2;
      const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
      const pos = [6];
      for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
      pos.forEach((cx, i) => pos.forEach((cy, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }));
    }
    drawFormat(set, size, 0, true);                                                                 /* reserve format area */
    if (ver >= 7) {                                                                                 /* version info */
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const bits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + (i % 3), b = Math.floor(i / 3), dark = ((bits >>> i) & 1) !== 0;
        set(a, b, dark); set(b, a, dark);
      }
    }
    return { size, cells, fn, set };
  }

  /* format bits for ECC level M (00) and a mask number */
  function drawFormat(set, size, mask, reserve) {
    const data = (0 << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const b = (i) => !reserve && ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, b(i));
    set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, b(i));
    set(8, size - 8, true);                                                                          /* always-dark module */
  }

  function placeData(g, codewords) {
    const bits = [];
    codewords.forEach((c) => { for (let i = 7; i >= 0; i--) bits.push((c >>> i) & 1); });
    let k = 0;
    for (let right = g.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < g.size; v++) for (let j = 0; j < 2; j++) {
        const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? g.size - 1 - v : v;
        if (!g.fn[y][x] && k < bits.length) g.cells[y][x] = bits[k++] === 1;
      }
    }
  }

  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
  ];

  function penalty(c, size) {
    let p = 0;
    const run = (line) => {                                   /* rule 1: runs of 5+ and rule 3: finder-like */
      let n = 1;
      for (let i = 1; i <= line.length; i++) {
        if (i < line.length && line[i] === line[i - 1]) n++;
        else { if (n >= 5) p += 3 + (n - 5); n = 1; }
      }
      const s = line.map((v) => (v ? 1 : 0)).join("");
      const m = s.match(/10111010000|00001011101/g);
      if (m) p += 40 * m.length;
    };
    for (let y = 0; y < size; y++) run(c[y]);
    for (let x = 0; x < size; x++) run(c.map((row) => row[x]));
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++)       /* rule 2: 2x2 blocks */
      if (c[y][x] === c[y][x + 1] && c[y][x] === c[y + 1][x] && c[y][x] === c[y + 1][x + 1]) p += 3;
    let dark = 0;
    c.forEach((row) => row.forEach((v) => { if (v) dark++; }));                    /* rule 4: balance */
    p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return p;
  }

  /* ---------- public ---------- */
  function matrix(text) {
    const bytes = toBytes(String(text));
    let ver = 1;
    while (ver <= 10 && bytes.length + (ver < 10 ? 2 : 3) > dataCodewords(ver)) ver++;
    if (ver > 10) throw new Error("QR: text too long (max about 210 characters)");

    const words = buildCodewords(bytes, ver);
    const base = makeGrid(ver);
    placeData(base, words);

    let best = null;
    for (let m = 0; m < 8; m++) {
      const cells = base.cells.map((row, y) => row.map((v, x) => (base.fn[y][x] ? v : v !== MASKS[m](x, y))));
      const g = { size: base.size, cells, set: (x, y, dark) => { if (x >= 0 && y >= 0 && x < base.size && y < base.size) cells[y][x] = dark; } };
      drawFormat(g.set, base.size, m, false);
      const pen = penalty(cells, base.size);
      if (!best || pen < best.pen) best = { pen, cells };
    }
    return best.cells;
  }

  function svg(text, opt) {
    opt = opt || {};
    const margin = opt.margin == null ? 4 : opt.margin;
    const fg = opt.fg || "#0f172a", bg = opt.bg || "#ffffff";
    const m = matrix(text), n = m.length, dim = n + margin * 2;
    let d = "";
    m.forEach((row, y) => {
      for (let x = 0; x < n; x++) {
        if (!row[x]) continue;
        let w = 1;
        while (x + w < n && row[x + w]) w++;                    /* merge horizontal runs: smaller SVG */
        d += `M${x + margin} ${y + margin}h${w}v1h-${w}z`;
        x += w - 1;
      }
    });
    const label = (opt.label || "QR code").replace(/[<>&"]/g, "");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="${label}">` +
      `<rect width="${dim}" height="${dim}" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`;
  }

  (window.AreaMap = window.AreaMap || {}).qr = { matrix, svg };
})();
