// 純離線 ISO/IEC 18004 QR Code Model 2 產生器（EC Level M，支援版本 1~10，最多約 213 UTF-8 位元組）
// 無需任何外部網路或 CDN，即可於離線環境產生標準可掃描 QR Code

window.OfflineQR = (function () {
  // GF(256) 指數與對數表（多項式 0x11D）
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEC(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j++) {
        rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
      }
      rem[ecLen - 1] = gfMul(gen[ecLen], factor);
    }
    return rem;
  }

  // EC Level M 版本規格表（v1 ~ v10）
  // blocks: [[groupCount, dataCodewordsPerBlock], ...], ecPerBlock
  const VERSIONS_M = {
    1:  { dataBytes: 16,  ecPerBlock: 10, blocks: [[1, 16]],          align: [] },
    2:  { dataBytes: 28,  ecPerBlock: 16, blocks: [[1, 28]],          align: [6, 18] },
    3:  { dataBytes: 44,  ecPerBlock: 26, blocks: [[1, 44]],          align: [6, 22] },
    4:  { dataBytes: 64,  ecPerBlock: 18, blocks: [[2, 32]],          align: [6, 26] },
    5:  { dataBytes: 86,  ecPerBlock: 24, blocks: [[2, 43]],          align: [6, 30] },
    6:  { dataBytes: 108, ecPerBlock: 16, blocks: [[4, 27]],          align: [6, 34] },
    7:  { dataBytes: 124, ecPerBlock: 18, blocks: [[4, 31]],          align: [6, 22, 38] },
    8:  { dataBytes: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
    9:  { dataBytes: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
    10: { dataBytes: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] }
  };

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return out;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const countBits = v <= 9 ? 8 : 16;
      const overheadBits = 4 + countBits;
      const capBits = VERSIONS_M[v].dataBytes * 8;
      if (overheadBits + byteLen * 8 <= capBits) return v;
    }
    return 10;
  }

  function buildCodewords(bytes, version) {
    const spec = VERSIONS_M[version];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    const countBits = version <= 9 ? 8 : 16;
    const maxBytes = Math.floor((spec.dataBytes * 8 - 4 - countBits) / 8);
    const trimmed = bytes.slice(0, maxBytes);

    // Byte mode indicator (0100)
    pushBits(0b0100, 4);
    pushBits(trimmed.length, countBits);
    trimmed.forEach((b) => pushBits(b, 8));

    // Terminator (up to 4 zeros)
    const totalDataBits = spec.dataBytes * 8;
    const termLen = Math.min(4, totalDataBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);

    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);

    // Convert to bytes
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }

    // Pad codewords 0xEC, 0x11
    let padToggle = true;
    while (data.length < spec.dataBytes) {
      data.push(padToggle ? 0xEC : 0x11);
      padToggle = !padToggle;
    }

    // Split into blocks & compute Reed-Solomon EC
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    spec.blocks.forEach(([numBlocks, blockDataLen]) => {
      for (let b = 0; b < numBlocks; b++) {
        const slice = data.slice(offset, offset + blockDataLen);
        offset += blockDataLen;
        dataBlocks.push(slice);
        ecBlocks.push(rsComputeEC(slice, spec.ecPerBlock));
      }
    });

    // Interleave data codewords
    const finalBytes = [];
    const maxBlockLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxBlockLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) finalBytes.push(dataBlocks[b][i]);
      }
    }
    // Interleave EC codewords
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        finalBytes.push(ecBlocks[b][i]);
      }
    }
    return finalBytes;
  }

  function makeFormatBits(maskPattern) {
    // EC Level M = 00
    const data = (0b00 << 3) | (maskPattern & 7);
    let rem = data << 10;
    for (let i = 4; i >= 0; i--) {
      if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function makeVersionBits(version) {
    let rem = version << 12;
    for (let i = 5; i >= 0; i--) {
      if ((rem >> (i + 12)) & 1) rem ^= 0x1F25 << i;
    }
    return (version << 12) | rem;
  }

  function createMatrix(version, codewords) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(r, c, dark) {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      modules[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    }

    // Finder patterns + separators
    function drawFinder(top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inOuter && (border || inner));
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    const align = VERSIONS_M[version].align;
    for (let i = 0; i < align.length; i++) {
      for (let j = 0; j < align.length; j++) {
        const r = align[i];
        const c = align[j];
        if (isFunc[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r + dr, c + dc, dist !== 1);
          }
        }
      }
    }

    // Dark module & reserve format info areas
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        setFunc(8, i, false);
        setFunc(i, 8, false);
      }
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, false);
      setFunc(size - 1 - i, 8, false);
    }

    // Version info (v >= 7)
    if (version >= 7) {
      const vBits = makeVersionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = ((vBits >> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    // Place data bits in zig-zag order
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (!isFunc[r][c]) {
            let dark = 0;
            if (bitIdx < totalBits) {
              dark = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            modules[r][c] = dark;
          }
        }
      }
      upward = !upward;
    }

    // Choose best mask (0..7)
    const maskFn = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function applyFormat(mat, mask) {
      const fmt = makeFormatBits(mask);
      // Top-left horizontal & vertical
      for (let i = 0; i <= 5; i++) mat[8][i] = (fmt >> (14 - i)) & 1;
      mat[8][7] = (fmt >> 8) & 1;
      mat[8][8] = (fmt >> 7) & 1;
      mat[7][8] = (fmt >> 6) & 1;
      for (let i = 0; i <= 5; i++) mat[5 - i][8] = (fmt >> (5 - i)) & 1;

      // Bottom-left vertical & top-right horizontal
      for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) mat[8][size - 8 + i] = (fmt >> (7 - i)) & 1;
    }

    function penaltyScore(mat) {
      let score = 0;
      // N1: runs of 5+
      for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
          if (mat[r][c] === mat[r][c - 1]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
          if (mat[r][c] === mat[r - 1][c]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      // N2: 2x2 blocks
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const v = mat[r][c];
          if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
        }
      }
      // N4: balance
      let darkCount = 0;
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (mat[r][c]) darkCount++;
      const ratio = Math.abs((darkCount * 100) / (size * size) - 50);
      score += Math.floor(ratio / 5) * 10;
      return score;
    }

    let bestMat = null;
    let bestScore = Infinity;

    for (let m = 0; m < 8; m++) {
      const cand = modules.map((row) => Uint8Array.from(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && maskFn[m](r, c)) {
            cand[r][c] ^= 1;
          }
        }
      }
      applyFormat(cand, m);
      const sc = penaltyScore(cand);
      if (sc < bestScore) {
        bestScore = sc;
        bestMat = cand;
      }
    }

    return bestMat;
  }

  function encode(text) {
    const bytes = utf8Bytes(text || "");
    const version = pickVersion(bytes.length);
    const codewords = buildCodewords(bytes, version);
    return createMatrix(version, codewords);
  }

  function drawToCanvas(canvas, text, opts) {
    const options = opts || {};
    const size = options.size || 220;
    const margin = options.margin !== undefined ? options.margin : 3;
    const mat = encode(text);
    const n = mat.length;
    const total = n + margin * 2;
    const cell = Math.floor(size / total);
    const actualSize = cell * total;

    canvas.width = actualSize;
    canvas.height = actualSize;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, actualSize, actualSize);
    ctx.fillStyle = "#111827";

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c]) {
          ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
        }
      }
    }
  }

  return { encode, drawToCanvas };
})();
