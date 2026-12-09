// Body geometry: a lofted lower hull (with real wheel wells) plus a lofted
// greenhouse (cabin) whose faces are tagged glass / pillar / trim / roof.
//
// Both lofts are a stack of cross-section rings along Z. The shape functions
// live in BodyShape so the detail pass (lights, mirrors, ...) can ask
// "how wide / how tall is the body at z?" and stick parts onto the surface.

import { panelStations, panelAt } from './panels.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** Monotone cubic (Fritsch–Carlson) through [[x, y], ...]: smooth, never overshoots. */
export function monotone(keys) {
  const k = [...keys].sort((a, b) => a[0] - b[0]);
  const n = k.length;
  if (n === 1) return () => k[0][1];
  const xs = k.map((p) => p[0]), ys = k.map((p) => p[1]);
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-9, xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Sorted unique values, merging anything closer than eps. */
function uniqSorted(values, eps = 0.004) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  const out = [];
  for (const x of v) if (!out.length || x - out[out.length - 1] > eps) out.push(x);
  return out;
}

const inRange = (z, r) => r && z >= r[0] && z <= r[1];

export class BodyShape {
  constructor(spec) {
    this.spec = spec;
    const L = spec.lower;
    this.z0 = L.zStart;
    this.z1 = L.zEnd;
    this.lowerTopFn = monotone(L.topKeys);
    this.cabinTopFn = spec.cabin ? monotone(spec.cabin.topKeys) : null;
    this.tubHalf = spec.track / 2 - spec.wheel.width / 2 - 0.035;
  }

  lowerTop(z) { return this.lowerTopFn(z); }

  /** Plan-view half width with superellipse-rounded corners front and rear. */
  halfW(z) {
    const s = this.spec, L = s.lower;
    let hw = s.W / 2;
    const corner = (d, R) => {
      if (d >= R) return 0;
      const u = (R - Math.max(0, d)) / R;
      return R * (1 - Math.pow(1 - Math.pow(u, L.cornerPow), 1 / L.cornerPow));
    };
    hw -= corner(this.z1 - z, L.cornerF);
    hw -= corner(z - this.z0, L.cornerR);
    return hw;
  }

  /** Fender flare amount at z (bulges the body side around the wheels). */
  flare(z) {
    const s = this.spec;
    if (!s.lower.flare) return 0;
    let f = 0;
    for (const a of s.axles) f = Math.max(f, 1 - smooth01((Math.abs(z - a.z) - s.archR * 0.9) / 0.25));
    return f * s.lower.flare;
  }

  bottomBase(z) {
    const s = this.spec, L = s.lower;
    const eF = 0.4, eR = 0.35;
    return s.gc + L.liftF * Math.pow(smooth01((z - (this.z1 - eF)) / eF), 1.5)
      + L.liftR * Math.pow(smooth01(((this.z0 + eR) - z) / eR), 1.5);
  }

  /** Height of the wheel-well ceiling at z (or bottomBase outside the arches). */
  archY(z) {
    const s = this.spec;
    let y = this.bottomBase(z);
    for (const a of s.axles) {
      const dz = Math.abs(z - a.z);
      if (dz < s.archR) y = Math.max(y, s.wheel.r + Math.sqrt(s.archR * s.archR - dz * dz));
    }
    return Math.min(y, this.lowerTop(z) - 0.08);
  }

  /** Lower-hull cross-section at z: 18 points, CCW in (x, y). */
  lowerSection(z) {
    const s = this.spec, L = s.lower;
    const hw = this.halfW(z);
    const top = this.lowerTop(z);
    const base = Math.min(this.bottomBase(z), top - 0.1);
    const ay = clamp(this.archY(z), base, top - 0.06);
    const fl = this.flare(z);
    const ri = L.rockerInset;
    const tub = Math.min(this.tubHalf, hw - ri - 0.02);
    const sh = Math.min(L.shoulder, hw * 0.1), sr = Math.min(L.shoulderR, (top - ay) * 0.3);
    const crown = L.crown;
    const half = [
      [tub, base],
      [tub, ay],
      [hw - ri + fl * 0.5, ay],
      // sill line: doors end here, the rocker (or cladding) sits below
      [hw - ri + fl * 0.5 + (ri + fl * 0.5) * 0.35, ay + (top - ay) * 0.14],
      [hw + fl, ay + (top - ay) * 0.45],
      [hw - sh + fl * 0.3, top - sr],
      [hw - sh - sr * 1.2, top],
      [hw * 0.45, top + crown * 0.8],
    ];
    const ring = [[0, base], ...half, [0, top + crown], ...half.slice().reverse().map(([x, y]) => [-x, y])];
    return ring.map(([x, y]) => [x, y, z]);
  }

  /** x of the shoulder line (where the greenhouse may start). */
  shoulderX(z) {
    const L = this.spec.lower;
    const hw = this.halfW(z), top = this.lowerTop(z), ay = this.archY(z);
    const sh = Math.min(L.shoulder, hw * 0.1), sr = Math.min(L.shoulderR, (top - ay) * 0.3);
    return hw - sh - sr * 1.2;
  }

  /** x of the outer body surface on the +x side at height y (clamped to the side band). */
  surfaceX(z, y) {
    const r = this.lowerSection(z);
    const pts = [r[3], r[4], r[5], r[6], r[7]]; // rocker -> sill -> widest -> shoulder -> top edge
    if (y <= pts[0][1]) return pts[0][0];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (y <= b[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / Math.max(1e-6, b[1] - a[1]);
    }
    return pts[pts.length - 1][0];
  }

  cabinTop(z) { return this.cabinTopFn ? this.cabinTopFn(z) : null; }

  /** Greenhouse cross-section at z: 13 points, open at the bottom, +x base -> over roof -> -x base. */
  cabinSection(z) {
    const C = this.spec.cabin;
    const base = this.lowerTop(z) - 0.012;
    const top = Math.max(base, this.cabinTop(z));
    const h = top - base;
    const wb = this.shoulderX(z) - C.sideInset;
    const x = (y) => wb - (y - base) * C.tumble;
    const trimLow = Math.min(0.06, 0.18 * h);
    const rail = Math.min(0.05, 0.12 * h);
    const rr = Math.min(0.07, 0.2 * h);
    const crown = C.crown * Math.min(1, h / 0.2);
    const wt = x(top);
    const half = [
      [wb, base],
      [x(base + trimLow), base + trimLow],
      [x(top - rr - rail), top - rr - rail],
      [wt, top - rr],
      [wt - rr, top],
      [wt * 0.5, top + crown * 0.75],
    ];
    const ring = [...half, [0, top + crown], ...half.slice().reverse().map(([px, py]) => [-px, py])];
    return { ring: ring.map(([px, py]) => [px, py, z]), h, base, top, wb, wt };
  }
}

// Lower hull band indices (see lowerSection): which faces are which.
//  0 bottom | 1 well wall | 2 well ceiling | 3 rocker | 4 door low | 5 door high | 6 shoulder
//  7..10 top (hood / roof base / deck) | 11..17 mirror of 6..0 on the -x side
const UNDER = new Set([0, 1, 2, 15, 16, 17]);
const ROCKER = new Set([3, 14]);
const SIDE = new Set([4, 5, 12, 13]);
const TOP = new Set([7, 8, 9, 10]);
const DOOR_L = new Set([4, 5, 6]), DOOR_R = new Set([11, 12, 13]);

/** Station z-values for a loft: uniform + every key + dense around arches & corners. */
function lowerStations(shape, lod) {
  const s = shape.spec, L = s.lower;
  const n = [44, 28, 16][lod];
  const z = [];
  for (let i = 0; i <= n; i++) z.push(shape.z0 + ((shape.z1 - shape.z0) * i) / n);
  for (const k of L.topKeys) z.push(k[0]);
  const archN = [12, 8, 5][lod];
  for (const a of s.axles) for (let i = 0; i <= archN; i++) z.push(a.z - s.archR * Math.cos((i / archN) * Math.PI));
  for (const a of s.axles) z.push(a.z - s.archR - 0.002, a.z + s.archR + 0.002);
  const cornerN = [6, 4, 2][lod];
  for (let i = 1; i <= cornerN; i++) {
    const t = 1 - Math.cos((i / cornerN) * (Math.PI / 2));
    z.push(shape.z1 - L.cornerF * t, shape.z0 + L.cornerR * t);
  }
  if (s.paint2Zone) z.push(...s.paint2Zone);
  if (s.bed) z.push(s.bed.z1, s.bed.z1 - 0.01);
  z.push(...panelStations(s.panels ?? []));
  return uniqSorted(z).filter((v) => v >= shape.z0 - 1e-6 && v <= shape.z1 + 1e-6);
}

export function buildLowerBody(mb, shape, lod) {
  const s = shape.spec;
  const zs = lowerStations(shape, lod);
  shape.stations = zs; // details reuse these so conforming panels match the facets
  const rings = zs.map((z) => shape.lowerSection(z));
  const mid = (i) => (zs[i] + zs[i + 1]) / 2;
  const sidePaint = (z) => (inRange(z, s.paint2Zone) ? 'Paint2' : 'Paint');

  mb.newGroup();
  mb.loft(rings, (seg, band) => {
    const z = mid(seg);
    if (UNDER.has(band)) return 'Underbody';
    if (ROCKER.has(band)) return s.lower.cladding ? 'Trim' : sidePaint(z);
    if (SIDE.has(band)) return sidePaint(z);
    if (s.bed && TOP.has(band) && z < s.bed.z1 - 0.005) return 'Bed';
    return 'Paint';
  }, {
    closed: true,
    tagFn: (seg, band) => {
      const z = mid(seg), P = s.panels ?? [];
      if (DOOR_L.has(band)) return panelAt(P, z, 'side', 'L');
      if (DOOR_R.has(band)) return panelAt(P, z, 'side', 'R');
      if (TOP.has(band)) return panelAt(P, z, 'top');
      return null;
    },
  });

  // End caps (front fascia / rear panel). Fan from centroid.
  mb.newGroup();
  mb.polygon(rings[rings.length - 1], 'Paint');
  mb.newGroup();
  mb.polygon([...rings[0]].reverse(), 'Paint');
  return { zs };
}

function cabinStations(shape, lod) {
  const C = shape.spec.cabin;
  const z0 = C.topKeys[0][0], z1 = C.topKeys[C.topKeys.length - 1][0];
  const n = [36, 22, 12][lod];
  const z = [];
  for (let i = 0; i <= n; i++) z.push(z0 + ((z1 - z0) * i) / n);
  for (const k of C.topKeys) z.push(k[0]);
  for (const p of C.pillars) z.push(p.z - p.w / 2, p.z + p.w / 2);
  if (C.sideGlass) z.push(...C.sideGlass);
  if (C.sunroof) z.push(...C.sunroof);
  for (const g of C.glassTop) z.push(...g);
  z.push(...panelStations(shape.spec.panels ?? []));
  return uniqSorted(z).filter((v) => v >= z0 - 1e-6 && v <= z1 + 1e-6);
}

export function buildCabin(mb, shape, lod) {
  const s = shape.spec, C = s.cabin;
  const zs = cabinStations(shape, lod);
  const secs = zs.map((z) => shape.cabinSection(z));
  const mid = (i) => (zs[i] + zs[i + 1]) / 2;
  const inPillar = (z) => C.pillars.some((p) => Math.abs(z - p.z) <= p.w / 2);
  const glassTop = (z) => C.glassTop.some((g) => inRange(z, g));

  mb.newGroup();
  mb.loft(secs.map((x) => x.ring), (seg, band) => {
    const z = mid(seg);
    const sideGlassHere = inRange(z, C.sideGlass);
    switch (band) {
      case 1: case 10: // side glass band
        if (!sideGlassHere) return 'Paint';
        if (inPillar(z)) return C.pillarMat;
        return 'Glass';
      case 0: case 11: case 2: case 9: // window surround
        if (!sideGlassHere) return 'Paint';
        return inPillar(z) && C.pillarMat === 'Paint' ? 'Paint' : 'Trim';
      case 3: case 8:
        return 'Roof';
      case 5: case 6:
        if (glassTop(z)) return 'Glass';
        if (inRange(z, C.sunroof)) return 'Glass';
        return 'Roof';
      default: // 4, 7
        return glassTop(z) ? 'Glass' : 'Roof';
    }
  }, {
    tagFn: (seg, band) => {
      const z = mid(seg), P = s.panels ?? [];
      // window frame + glass ride with the door; at the very back they ride with a liftgate
      if (band <= 2) return panelAt(P, z, 'side', 'L') ?? panelAt(P, z, 'cabin');
      if (band >= 9) return panelAt(P, z, 'side', 'R') ?? panelAt(P, z, 'cabin');
      return panelAt(P, z, 'cabin');
    },
  });

  // Caps where the greenhouse ends with real height (wagon tailgates, bus faces, pickup cab backs).
  const capSide = (sec, front) => {
    if (sec.h < 0.03) return;
    const ring = sec.ring;
    const closed = [...ring]; // already spans +x base -> -x base; bottom edge closes implicitly
    mb.newGroup();
    mb.polygon(front ? closed : [...closed].reverse(), 'Paint');
    if (front ? C.frontCapGlass : C.rearCapGlass) {
      const zOff = front ? 0.004 : -0.004;
      const border = 0.065;
      const bTop = s.style === 'bus' && front ? 0.22 : 0.06; // room for a destination sign
      const yLo = sec.base + Math.min(border, sec.h * 0.15);
      const yHi = sec.top - Math.min(bTop, sec.h * 0.25);
      if (yHi - yLo < 0.08) return;
      const xAt = (y) => sec.wb - (y - sec.base) * C.tumble - border;
      const glass = [[xAt(yLo), yLo], [xAt(yHi), yHi], [-xAt(yHi), yHi], [-xAt(yLo), yLo]]
        .map(([x, y]) => [x, y, sec.ring[0][2] + zOff]);
      mb.newGroup();
      mb.polygon(front ? glass : [...glass].reverse(), 'Glass');
      sec.capGlass = { yLo, yHi, halfW: xAt(yHi), z: sec.ring[0][2] + zOff };
    }
  };
  const prevTag = mb.tag;
  if ((s.panels ?? []).some((p) => p.kind === 'liftgate')) mb.tag = 'Tailgate';
  capSide(secs[0], false);
  mb.tag = prevTag;
  capSide(secs[secs.length - 1], true);
  return { zs, secs };
}
