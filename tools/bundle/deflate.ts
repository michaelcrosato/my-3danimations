// A zlib compressor without Node (WP-7.4, WP-F.26): m3a.js has no node:zlib, so its host compresses a tool's images
// (a sheet, a filmstrip) with this before @m3a/sensors' encodePng makes them PNG bytes. One zlib stream (RFC 1950)
// holding one deflate block (RFC 1951) of the fixed Huffman codes over greedy LZ77 matches found through a hash chain:
// no Node built-in, the same bytes for the same input every run, any inflater reads it (node:zlib, a browser's
// DecompressionStream, a PNG viewer). Larger than node:zlib's level 9 (a contact sheet's flat background compresses
// either way), far smaller than storing the pixels.

/** `code`'s low `len` bits in reverse order: deflate writes a Huffman code from its first bit, the bit stream from
 *  each byte's lowest. */
const reversed = (code: number, len: number): number => {
  let r = 0;
  for (let i = 0; i < len; i++, code >>>= 1) r = (r << 1) | (code & 1);
  return r;
};
/** The fixed literal/length codes (RFC 1951 §3.2.6), reversed, with their lengths. */
const LIT: readonly (readonly [number, number])[] = Array.from({ length: 288 }, (_, v) =>
  v < 144 ? [reversed(0x30 + v, 8), 8] : v < 256 ? [reversed(0x190 + v - 144, 9), 9] : v < 280 ? [reversed(v - 256, 7), 7] : [reversed(0xc0 + v - 280, 8), 8],
);
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
/** The code (an index into LEN_BASE) of each match length, 3 to 258; 258 has its own (285), not 284's last. */
const LEN_CODE = (() => {
  const out = new Uint8Array(259);
  for (let c = 0; c < 28; c++) for (let l = LEN_BASE[c]!; l < LEN_BASE[c]! + (1 << LEN_EXTRA[c]!) && l < 258; l++) out[l] = c;
  out[258] = 28;
  return out;
})();
/** The code (an index into DIST_BASE) of a match distance, 1 to 32768. */
const distCode = (d: number): number => {
  let c = 29;
  while (DIST_BASE[c]! > d) c--;
  return c;
};

/** The window deflate's distances reach (32 KB), the longest and shortest match, and how many earlier places with
 *  the same next three bytes are tried for each. */
const WINDOW = 32768, MAX_MATCH = 258, MIN_MATCH = 3, CHAIN = 48;

/** `buf` copied into a longer array of `n` bytes. */
function grown(buf: Uint8Array, n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  out.set(buf);
  return out;
}

/** The Adler-32 a zlib stream ends with. */
function adler32(data: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < data.length; ) {
    for (const end = Math.min(data.length, i + 5552); i < end; i++) b += a += data[i]!;
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/**
 * `raw` as a zlib stream (RFC 1950): header 78 01, one final deflate block of the fixed Huffman codes, its matches
 * found greedily (the longest of the last CHAIN places its next three bytes were seen, within 32 KB), then the
 * Adler-32. What @m3a/sensors' encodePng takes as its `deflate`, in place of node:zlib's.
 */
export function zlib(raw: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.ceil((raw.length * 9) / 8) + 64), at = 0, bits = 0, nbits = 0;
  const put = (value: number, n: number) => {
    bits |= value << nbits;
    nbits += n;
    while (nbits >= 8) {
      if (at === out.length) out = grown(out, out.length * 2);
      out[at++] = bits & 0xff;
      bits >>>= 8;
      nbits -= 8;
    }
  };
  const code = (v: number) => put(LIT[v]![0], LIT[v]![1]);
  out[at++] = 0x78;
  out[at++] = 0x01;
  put(1, 1); // the final block
  put(1, 2); // of the fixed codes
  const head = new Int32Array(1 << 15).fill(-1), prev = new Int32Array(WINDOW), hash = (i: number) => ((raw[i]! << 10) ^ (raw[i + 1]! << 5) ^ raw[i + 2]!) & 0x7fff;
  const insert = (i: number) => {
    if (i + MIN_MATCH > raw.length) return;
    const h = hash(i);
    prev[i % WINDOW] = head[h]!;
    head[h] = i;
  };
  for (let i = 0; i < raw.length; ) {
    let best = 0, dist = 0;
    if (i + MIN_MATCH <= raw.length) {
      const most = Math.min(MAX_MATCH, raw.length - i);
      for (let j = head[hash(i)]!, tries = CHAIN; j >= 0 && i - j <= WINDOW && tries-- > 0; j = prev[j % WINDOW]!) {
        let n = 0;
        while (n < most && raw[j + n] === raw[i + n]) n++;
        if (n > best) [best, dist] = [n, i - j];
        if (n === most) break;
      }
    }
    if (best < MIN_MATCH) {
      code(raw[i]!);
      insert(i++);
      continue;
    }
    const lc = LEN_CODE[best]!, dc = distCode(dist);
    code(257 + lc);
    put(best - LEN_BASE[lc]!, LEN_EXTRA[lc]!);
    put(reversed(dc, 5), 5);
    put(dist - DIST_BASE[dc]!, DIST_EXTRA[dc]!);
    for (const end = i + best; i < end; ) insert(i++);
  }
  code(256); // the block's end
  if (nbits) put(0, 8 - nbits); // to a byte's end
  const sum = adler32(raw);
  if (at + 4 > out.length) out = grown(out, at + 4);
  for (const s of [24, 16, 8, 0]) out[at++] = (sum >>> s) & 0xff;
  return out.slice(0, at);
}
