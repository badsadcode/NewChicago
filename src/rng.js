// Deterministic, seedable PRNG (sfc32 seeded via a string hash).
// Same seed => same vehicle, on every platform. That is the whole contract.

function hashString(str) {
  // cyrb128-style hash -> four 32-bit words
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

export class RNG {
  constructor(seed) {
    this.seed = String(seed);
    [this.a, this.b, this.c, this.d] = hashString(String(seed));
    for (let i = 0; i < 12; i++) this.next(); // warm up
  }

  /** Uniform float in [0, 1). */
  next() {
    let { a, b, c, d } = this;
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b | 0) + d | 0;
    d = d + 1 | 0;
    a = b ^ (b >>> 9);
    b = c + (c << 3) | 0;
    c = (c << 21) | (c >>> 11);
    c = c + t | 0;
    this.a = a; this.b = b; this.c = c; this.d = d;
    return (t >>> 0) / 4294967296;
  }

  range(min, max) { return min + (max - min) * this.next(); }
  /** Accepts [min, max] or a plain number. */
  pick(r) { return Array.isArray(r) ? this.range(r[0], r[1]) : r; }
  int(min, maxInclusive) { return Math.floor(this.range(min, maxInclusive + 1)); }
  chance(p) { return this.next() < p; }
  choice(arr) { return arr[Math.floor(this.next() * arr.length)]; }

  /** items: [{ weight, ...}] or [[value, weight], ...] */
  weighted(items) {
    const norm = items.map((it) => (Array.isArray(it) ? { value: it[0], weight: it[1] } : { value: it, weight: it.weight ?? 1 }));
    const total = norm.reduce((s, it) => s + it.weight, 0);
    let r = this.next() * total;
    for (const it of norm) { if ((r -= it.weight) <= 0) return it.value; }
    return norm[norm.length - 1].value;
  }

  /** Independent child stream, so adding a feature doesn't reshuffle every other feature. */
  fork(label) { return new RNG(`${this.seed}/${label}`); }
}
