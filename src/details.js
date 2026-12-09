// Detail pass: lights, grille, bumpers, plates, mirrors, handles, door lines,
// spoilers, racks, roof signs, light bars, beds, cargo boxes, exhausts.
// Most surface details are "conforming panels": thin quads that follow the
// body surface a few millimetres out, so lights wrap around corners instead
// of floating like stickers.

import { MeshBuilder, roundedRect } from './mesh.js';

const OFF = 0.006; // decal offset from the surface

/** Mirror a +x-side builder into both sides of the target. */
function bothSides(target, part) {
  target.merge(part);
  target.merge(part.mirroredX());
}

/** Panel on the +x body side between z0..z1, y0..y1, following the surface. */
function sidePanel(shape, z0, z1, y0, y1, mat, { off = OFF, nz = 2, ny = 4 } = {}) {
  const m = new MeshBuilder();
  const P = [];
  for (let j = 0; j <= ny; j++) {
    const y = y0 + ((y1 - y0) * j) / ny, row = [];
    for (let i = 0; i <= nz; i++) {
      const z = z0 + ((z1 - z0) * i) / nz;
      row.push([shape.surfaceX(z, y) + off, y, z]);
    }
    P.push(row);
  }
  m.newGroup();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nz; i++) m.quad(P[j][i], P[j + 1][i], P[j + 1][i + 1], P[j][i + 1], mat);
  return m;
}

/**
 * Panel on the front (end='front') or rear fascia, from x=xIn outward and then
 * `wrap` metres around the corner onto the side. +x side only.
 */
function endWrapPanel(shape, end, xIn, wrap, y0, y1, mat, { ny = 2 } = {}) {
  const front = end === 'front';
  const zE = front ? shape.z1 : shape.z0;
  const dir = front ? 1 : -1;
  const m = new MeshBuilder();
  const P = [];
  for (let j = 0; j <= ny; j++) {
    const y = y0 + ((y1 - y0) * j) / ny;
    const xJ = shape.surfaceX(zE, y);
    const xa = Math.min(xIn, xJ - 0.02);
    const row = [];
    for (let t = 0; t <= 2; t++) row.push([xa + ((xJ - xa) * t) / 2, y, zE + dir * OFF]);
    if (wrap > 0.01) {
      // Follow the body's own stations so the panel never cuts a facet.
      const zs = shape.stations.filter((z) => (front ? z < zE - 1e-4 && z > zE - wrap : z > zE + 1e-4 && z < zE + wrap));
      const ordered = front ? zs.sort((a, b) => b - a) : zs.sort((a, b) => a - b);
      for (const z of [...ordered, zE - dir * wrap]) row.push([shape.surfaceX(z, y) + OFF, y, z]);
    }
    P.push(row);
  }
  m.newGroup();
  for (let j = 0; j < ny; j++) for (let i = 0; i < P[j].length - 1; i++) {
    if (front) m.quad(P[j][i], P[j][i + 1], P[j + 1][i + 1], P[j + 1][i], mat);
    else m.quad(P[j][i], P[j + 1][i], P[j + 1][i + 1], P[j][i + 1], mat);
  }
  return m;
}

/** Flat quad facing +z (dir=1) or -z (dir=-1). */
function panelZ(mb, x0, x1, y0, y1, z, dir, mat) {
  mb.newGroup();
  const q = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
  mb.quad(...(dir > 0 ? q : q.reverse()), mat);
}

export function addDetails({ mb, shape, spec, lod, rng, sockets, livery }) {
  const s = spec, C = s.cabin, D = s.detailCfg;
  const zF = shape.z1, zR = shape.z0;
  const big = s.style === 'bus' || s.style === 'truck';
  const fineDetail = lod === 0;

  // ---------- front fascia ----------
  {
    const top = shape.lowerTop(zF), base = shape.bottomBase(zF);
    const hwCap = shape.surfaceX(zF, (top + base) / 2);
    const bumperH = big ? 0.32 : rng.range(0.15, 0.22);
    const bumperY0 = base - 0.03, bumperY1 = bumperY0 + bumperH;
    const prot = big ? 0.08 : rng.range(0.03, 0.07);

    // Bumper
    const bMat = D.bumperMat;
    const depth = Math.min(0.3, s.lower.cornerF + 0.05);
    const bx = shape.halfW(zF - depth) + 0.004;
    mb.prismY(roundedRect(-bx, bx, zF - depth, zF + prot, 0, Math.min(s.lower.cornerF + prot, bx * 0.9), lod === 2 ? 2 : 4), bumperY0, bumperY1, bMat);

    // Headlights
    const hs = D.headlight;
    const lh = s.style === 'bus' ? 0.16 : hs === 'slim' ? rng.range(0.06, 0.09) : rng.range(0.1, 0.16);
    const ly1 = s.style === 'bus' ? bumperY1 + 0.3 : top - rng.range(0.03, 0.07);
    const ly0 = Math.max(bumperY1 + 0.05, ly1 - lh);
    const hlY = (ly0 + ly1) / 2;
    let hlX;
    if (hs === 'round' && !big) {
      const rr = Math.min(0.09, (ly1 - ly0) / 2 + 0.02);
      const cx = hwCap - rr - 0.06;
      const part = new MeshBuilder();
      part.cylinderZ(cx, hlY, zF - 0.05, zF + 0.012, rr, lod === 2 ? 8 : 16, 'Headlight', { capStart: false });
      part.cylinderZ(cx, hlY, zF - 0.05, zF + 0.016, rr + 0.012, lod === 2 ? 8 : 16, 'Chrome', { capStart: false, capEnd: false });
      bothSides(mb, part);
      hlX = cx;
    } else {
      const lw = hs === 'slim' ? hwCap * rng.range(0.42, 0.55) : hwCap * rng.range(0.3, 0.42);
      const xIn = hwCap - lw;
      const wrap = Math.min(s.lower.cornerF * 0.6, hs === 'slim' ? 0.28 : 0.18);
      bothSides(mb, endWrapPanel(shape, 'front', xIn, wrap, ly0, ly1, 'Headlight'));
      hlX = (xIn + hwCap) / 2;
    }
    sockets.push({ name: 'Headlight_L', t: [hlX, hlY, zF + 0.02] }, { name: 'Headlight_R', t: [-hlX, hlY, zF + 0.02] });

    // Indicators (small amber strips under the headlights)
    if (fineDetail && !big) {
      const iy1 = Math.max(bumperY1 + 0.03, ly0 - 0.015);
      if (iy1 - 0.035 > bumperY1 + 0.01) bothSides(mb, endWrapPanel(shape, 'front', hwCap - 0.12, 0.05, iy1 - 0.035, iy1, 'Indicator', { ny: 1 }));
    }

    // Grille: 'band' (slim, between the lights), 'tall' (classic/truck), 'split', 'lower' (sports: intake only), 'none'
    const gs = D.grille;
    const xIn = hs === 'round' ? hlX - 0.13 : 2 * hlX - hwCap;
    const gx = Math.max(0.12, xIn - 0.04);
    let gy0 = bumperY1 + 0.01, gy1 = Math.min(ly1 - 0.01, top - 0.04);
    if (gs === 'band') { gy0 = Math.max(gy0, ly0 + 0.005); gy1 = ly1 - 0.012; }
    if (gs === 'split') gy0 = Math.max(gy0, (gy0 + gy1) / 2 - 0.06);
    const grillePanel = (x0, x1) => {
      if (D.chromeGrille) panelZ(mb, x0 - 0.022, x1 + 0.022, gy0 - 0.02, gy1 + 0.02, zF + 0.004, 1, 'Chrome');
      panelZ(mb, x0, x1, gy0, gy1, zF + 0.007, 1, 'Grille');
      if (fineDetail && D.grilleSlats) {
        const n = Math.max(2, Math.floor((gy1 - gy0) / 0.035));
        for (let i = 1; i < n; i++) {
          const y = gy0 + ((gy1 - gy0) * i) / n;
          panelZ(mb, x0, x1, y - 0.005, y + 0.005, zF + 0.009, 1, D.chromeGrille ? 'Chrome' : 'Trim');
        }
      }
    };
    if (gy1 - gy0 > 0.03 && gs !== 'lower' && gs !== 'none') {
      if (gs === 'split') { grillePanel(-gx, -0.04); grillePanel(0.04, gx); }
      else grillePanel(-gx, gx);
    }
    // Lower intake in the bumper
    const big3 = gs === 'lower';
    panelZ(mb, -bx * (big3 ? 0.7 : 0.45), bx * (big3 ? 0.7 : 0.45), bumperY0 + bumperH * (big3 ? 0.1 : 0.2), bumperY0 + bumperH * (big3 ? 0.75 : 0.55), zF + prot + 0.003, 1, 'Grille');
    // Front plate
    if (D.frontPlate && !big) panelZ(mb, -0.155, 0.155, bumperY0 + bumperH * 0.58, bumperY0 + bumperH * 0.58 + 0.155, zF + prot + 0.006, 1, 'Plate');
    if (s.style === 'bus') {
      panelZ(mb, -0.155, 0.155, bumperY0 + 0.06, bumperY0 + 0.215, zF + prot + 0.006, 1, 'Plate');
    }
  }

  // ---------- rear fascia ----------
  {
    const top = shape.lowerTop(zR), base = shape.bottomBase(zR);
    const hwCap = shape.surfaceX(zR, (top + base) / 2);
    const bumperH = big ? 0.3 : rng.range(0.15, 0.22);
    const bumperY0 = base - 0.03, bumperY1 = bumperY0 + bumperH;
    const prot = big ? 0.1 : rng.range(0.03, 0.06);
    const depth = Math.min(0.3, s.lower.cornerR + 0.05);
    const truckBack = s.cargoBox;

    if (!truckBack) {
      const bx = shape.halfW(zR + depth) + 0.004;
      mb.prismY(roundedRect(-bx, bx, zR - prot, zR + depth, Math.min(s.lower.cornerR + prot, bx * 0.9), 0, lod === 2 ? 2 : 4), bumperY0, bumperY1, D.bumperMat);
      // Taillights
      const vertical = D.taillight === 'vertical';
      const ty1 = top - 0.04;
      const ty0 = vertical ? Math.max(bumperY1 + 0.05, ty1 - 0.32) : Math.max(bumperY1 + 0.04, ty1 - rng.range(0.08, 0.14));
      const tw = vertical ? 0.1 : hwCap * rng.range(0.25, 0.4);
      if (s.bed) {
        // Pickup: tall lights on the bed wall ends.
        const wy0 = s.bed.floor + 0.08, wy1 = s.bed.wallTop - 0.05;
        const xo = shape.halfW(zR + 0.01) - 0.01;
        const part = new MeshBuilder();
        panelZ(part, xo - 0.075, xo, wy0, wy1, zR - 0.012, -1, 'Taillight');
        bothSides(mb, part);
        sockets.push({ name: 'Taillight_L', t: [xo - 0.04, (wy0 + wy1) / 2, zR - 0.02], r: [0, 1, 0, 0] }, { name: 'Taillight_R', t: [-(xo - 0.04), (wy0 + wy1) / 2, zR - 0.02], r: [0, 1, 0, 0] });
      } else if (ty1 - ty0 > 0.04) {
        bothSides(mb, endWrapPanel(shape, 'rear', hwCap - tw, Math.min(s.lower.cornerR * 0.6, 0.12), ty0, ty1, 'Taillight'));
        const tx = hwCap - tw / 2;
        sockets.push({ name: 'Taillight_L', t: [tx, (ty0 + ty1) / 2, zR - 0.02], r: [0, 1, 0, 0] }, { name: 'Taillight_R', t: [-tx, (ty0 + ty1) / 2, zR - 0.02], r: [0, 1, 0, 0] });
        if (D.lightBarRear && !vertical) panelZ(mb, -(hwCap - tw), hwCap - tw, ty1 - 0.03, ty1 - 0.012, zR - OFF, -1, 'Taillight');
      }
      // Rear plate: on the panel if it fits, else on the bumper.
      const py0 = bumperY1 + 0.03;
      if (py0 + 0.155 < top - 0.05) panelZ(mb, -0.155, 0.155, py0, py0 + 0.155, zR - OFF, -1, 'Plate');
      else panelZ(mb, -0.155, 0.155, bumperY0 + 0.02, bumperY0 + 0.175, zR - prot - 0.004, -1, 'Plate');
    }

    // Exhausts
    const n = D.exhaust;
    if (n > 0 && !truckBack) {
      const er = big ? 0.06 : rng.range(0.028, 0.042);
      const ey = bumperY0 + er + 0.015;
      const hx = shape.halfW(zR);
      const xs = n === 1 ? [-hx * 0.55] : n === 2 ? (D.exhaustSplit ? [hx * 0.55, -hx * 0.55] : [-hx * 0.45, -hx * 0.62]) : [hx * 0.45, hx * 0.6, -hx * 0.45, -hx * 0.6];
      const z0 = zR - prot - 0.03;
      for (const x of xs) {
        mb.cylinderZ(x, ey, z0, zR + 0.3, er, lod === 2 ? 6 : 12, 'Chrome', { capStart: false });
        mb.newGroup();
        const disc = Array.from({ length: lod === 2 ? 6 : 12 }, (_, i) => {
          const a = (i / (lod === 2 ? 6 : 12)) * Math.PI * 2;
          return [x + Math.cos(a) * er * 0.8, ey + Math.sin(a) * er * 0.8, z0 + 0.01];
        });
        mb.polygon(disc.reverse(), 'Underbody');
      }
      sockets.push({ name: 'Exhaust', t: [xs[xs.length - 1], ey, z0], r: [0, 1, 0, 0] });
    }
  }

  // ---------- mirrors, handles, door lines ----------
  if (C) {
    const scale = big || s.style === 'van' ? 1.6 : 1;
    const zm = s.style === 'bus' ? zF - 0.25 : C.zA0 - 0.14 * scale;
    const yb = shape.lowerTop(zm);
    const sx = shape.surfaceX(zm, yb - 0.03);
    const part = new MeshBuilder();
    const ym = s.style === 'bus' ? yb + 0.9 : yb + 0.1 * scale;
    part.box([sx + 0.04 * scale, ym - 0.02 * scale, zm], [0.1 * scale, 0.03 * scale, 0.05 * scale], 'Trim');
    part.box([sx + 0.12 * scale, ym, zm], [0.1 * scale, 0.11 * scale, 0.07 * scale], D.mirrorMat);
    panelZ(part, sx + 0.08 * scale, sx + 0.16 * scale, ym - 0.045 * scale, ym + 0.045 * scale, zm - 0.036 * scale, -1, 'Chrome');
    bothSides(mb, part);

    if (fineDetail && ['notch', 'fast', 'hatch', 'wagon', 'suv', 'pickup', 'van'].includes(s.style)) {
      const doorFront = Math.min(C.zA0 + 0.02, s.zFA - s.archR - 0.06);
      const edges = [doorFront];
      const handles = [];
      const p0 = C.pillars[0];
      if (p0) {
        edges.push(p0.z + p0.w / 2);
        handles.push(p0.z + p0.w / 2 + 0.16);
        if (s.doors === 4 && s.style !== 'van') {
          edges.push(p0.z - p0.w / 2);
          const rearEdge = Math.max(s.zRA + s.archR * 0.75, C.zC1 - 0.05);
          if (rearEdge < p0.z - 0.5) { edges.push(rearEdge); handles.push(rearEdge + 0.16); }
        }
      } else if (s.style === 'pickup' || s.style === 'van') {
        const e = s.style === 'pickup' ? C.zC0 + 0.05 : C.zA1 - 0.85;
        edges.push(e); handles.push(e + 0.16);
      }
      const lines = new MeshBuilder();
      for (const z of edges) {
        const top = shape.lowerTop(z) - 0.03;
        const bot = Math.max(shape.archY(z) + 0.04, shape.bottomBase(z) + 0.06);
        if (top - bot > 0.15) lines.merge(sidePanel(shape, z - 0.004, z + 0.004, bot, top, 'Trim', { off: 0.003, nz: 1 }));
      }
      for (const z of handles) {
        const y = shape.lowerTop(z) - 0.09;
        lines.merge(sidePanel(shape, z - 0.07, z, y - 0.012, y + 0.012, D.handleMat, { off: 0.008, nz: 1, ny: 1 }));
      }
      bothSides(mb, lines);
    }
  }

  // ---------- pickup bed ----------
  if (s.bed) {
    const { z0, z1, floor, wallTop } = s.bed;
    const t = 0.055, n = lod === 2 ? 4 : 10;
    const outer = [], inner = [];
    for (let i = 0; i <= n; i++) {
      const z = z0 + ((z1 - z0) * i) / n;
      const x = shape.halfW(z) - 0.004;
      outer.push([x, z]); inner.push([x - t, z]);
    }
    const wall = new MeshBuilder();
    wall.prismY([...outer, ...inner.reverse()], floor - 0.02, wallTop, 'Paint');
    bothSides(mb, wall);
    const hx = shape.halfW(z0 + 0.05) - t;
    mb.box([0, (floor + wallTop) / 2 - 0.01, z0 + 0.03], [2 * hx, wallTop - floor - 0.02, 0.06], 'Paint');
    if (fineDetail) panelZ(mb, -0.15, 0.15, wallTop - 0.12, wallTop - 0.08, z0 - 0.003, -1, D.handleMat);
  }

  // ---------- box truck cargo + frame ----------
  if (s.cargoBox) {
    const b = s.cargoBox, f = s.frame;
    mb.prismY(roundedRect(-b.halfW, b.halfW, b.z0, b.z1, 0.04, 0.04, 2), b.y0, b.y1, 'Cargo');
    mb.box([0, b.y0 - 0.03, (b.z0 + b.z1) / 2], [b.halfW * 2 - 0.1, 0.06, b.z1 - b.z0 - 0.05], 'Trim');
    for (const sx of [1, -1]) mb.box([sx * (f.halfW - 0.05), (f.y0 + f.y1) / 2, (f.z0 + f.z1) / 2], [0.1, f.y1 - f.y0, f.z1 - f.z0], 'Underbody');
    // Rear doors, bumper bar, lights
    panelZ(mb, -0.006, 0.006, b.y0 + 0.05, b.y1 - 0.05, b.z0 - 0.004, -1, 'Trim');
    for (const sx of [0.08, -0.08]) panelZ(mb, sx - 0.015, sx + 0.015, b.y0 + 0.8, b.y0 + 1.2, b.z0 - 0.006, -1, 'Chrome');
    mb.box([0, b.y0 - 0.35, b.z0 + 0.12], [b.halfW * 1.7, 0.12, 0.12], 'Trim');
    const lightP = new MeshBuilder();
    panelZ(lightP, b.halfW - 0.2, b.halfW - 0.05, b.y0 + 0.1, b.y0 + 0.3, b.z0 - 0.006, -1, 'Taillight');
    panelZ(lightP, b.halfW - 0.2, b.halfW - 0.05, b.y0 + 0.32, b.y0 + 0.4, b.z0 - 0.006, -1, 'Indicator');
    bothSides(mb, lightP);
    sockets.push({ name: 'Taillight_L', t: [b.halfW - 0.12, b.y0 + 0.2, b.z0 - 0.02], r: [0, 1, 0, 0] }, { name: 'Taillight_R', t: [-(b.halfW - 0.12), b.y0 + 0.2, b.z0 - 0.02], r: [0, 1, 0, 0] });
    // Exhaust stack behind the cab
    const ex = -(f.halfW + 0.15);
    mb.newGroup();
    mb.cylinderZ(ex, f.y0 + 0.05, b.z1 - 0.6, b.z1 - 0.1, 0.05, 10, 'Chrome');
    sockets.push({ name: 'Exhaust', t: [ex, f.y0 + 0.05, b.z1 - 0.6], r: [0, 1, 0, 0] });
    // Side fenders over the rear wheels
    for (const a of s.axles.filter((ax) => ax.z < b.z1)) {
      const fw = s.wheel.width + 0.06, x = s.track / 2;
      const part = new MeshBuilder();
      part.box([x, b.y0 - 0.02, a.z], [fw, 0.03, s.archR * 2.2], 'Trim');
      bothSides(mb, part);
    }
  }

  // ---------- roof stuff ----------
  if (C) {
    const zMid = (C.zA1 + C.zC1) / 2;
    const roofY = (z) => shape.cabinTop(z) + C.crown;
    const roofHalf = (z) => shape.cabinSection(z).wt;

    if (D.roofRack) {
      const za = C.zC1 + 0.12, zb = C.zA1 - 0.08;
      const x = roofHalf(zMid) * 0.78;
      const part = new MeshBuilder();
      const y = roofY(zMid) + 0.05;
      part.box([x, y, (za + zb) / 2], [0.035, 0.03, zb - za], 'Trim');
      for (const z of [za + 0.05, zb - 0.05]) part.box([x, y - 0.03, z], [0.04, 0.05, 0.06], 'Trim');
      bothSides(mb, part);
      if (D.roofBars) for (const z of [za + 0.3, zb - 0.3]) mb.box([0, y + 0.02, z], [2 * x, 0.025, 0.04], 'Trim');
    }
    if (livery.taxiSign) {
      const y = roofY(zMid);
      mb.box([0, y + 0.02, zMid], [0.5, 0.04, 0.2], 'Trim');
      mb.prismX([[y + 0.04, zMid - 0.14], [y + 0.04, zMid + 0.14], [y + 0.2, zMid + 0.09], [y + 0.2, zMid - 0.09]], -0.33, 0.33, 'TaxiSign');
    }
    if (livery.lightBar) {
      const z = Math.min(C.zA1 - 0.3, zMid + 0.2);
      const y = roofY(z);
      mb.box([0, y + 0.03, z], [1.1, 0.06, 0.26], 'Trim');
      mb.box([0.27, y + 0.1, z], [0.52, 0.08, 0.22], 'LightRed');
      mb.box([-0.27, y + 0.1, z], [0.52, 0.08, 0.22], 'LightBlue');
      sockets.push({ name: 'Siren', t: [0, y + 0.1, z] });
    }
    // Bus: destination sign above the windshield.
    if (s.style === 'bus') {
      const secF = shape.cabinSection(C.zA0);
      const y1 = secF.top - 0.05, y0 = y1 - 0.15;
      const hx = secF.wb - (y1 - secF.base) * C.tumble - 0.15;
      panelZ(mb, -hx, hx, y0, y1, C.zA0 + 0.008, 1, 'DestSign');
      // Doors on the curb side (right = -X), glass panels on the lower body.
      for (const zc of [s.zFA + s.archR + 0.65, (s.zFA + s.zRA) / 2 + 0.3]) {
        const dz0 = zc - 0.55, dz1 = zc + 0.55;
        const y0d = shape.bottomBase(zc) + 0.08, y1d = shape.lowerTop(zc) - 0.02;
        const door = sidePanel(shape, dz0, dz1, y0d, y1d, 'Glass', { off: 0.005, nz: 1 });
        mb.merge(door.mirroredX());
        mb.merge(sidePanel(shape, zc - 0.012, zc + 0.012, y0d, y1d, 'Trim', { off: 0.007, nz: 1 }).mirroredX());
      }
    }
  }

  // ---------- spoiler / scoop ----------
  if (D.spoiler && s.style !== 'truck' && s.style !== 'bus') {
    const zw = zR + rng.range(0.12, 0.2);
    const yd = shape.lowerTop(zw) + s.lower.crown;
    const span = shape.halfW(zw) - 0.06;
    if (D.spoiler === 'wing') {
      const h = rng.range(0.1, 0.22), c = rng.range(0.2, 0.28);
      const y = yd + h;
      mb.prismX([[y, zw - c / 2], [y + 0.055, zw - c / 2 - 0.01], [y + 0.03, zw + c / 2], [y - 0.01, zw + c / 2 - 0.02]], -span, span, D.spoilerMat);
      const post = new MeshBuilder();
      post.box([span * 0.62, yd + h / 2, zw], [0.03, h + 0.02, 0.09], D.spoilerMat);
      bothSides(mb, post);
      for (const sx of [span, -span]) mb.box([sx, y + 0.02, zw - 0.01], [0.012, 0.11, c + 0.04], D.spoilerMat);
    } else {
      mb.prismX([[yd - 0.02, zR + 0.02], [yd + 0.06, zR + 0.01], [yd - 0.02, zR + 0.2]], -span, span, D.spoilerMat);
    }
  }
  if (D.scoop) {
    const zs = (C.zA0 + zF) / 2 + 0.05;
    const ys = shape.lowerTop(zs) + s.lower.crown - 0.01;
    mb.prismY(roundedRect(-0.22, 0.22, zs - 0.35, zs + 0.15, 0.05, 0.08, 2), ys - 0.02, ys + 0.06, 'Paint');
    panelZ(mb, -0.18, 0.18, ys + 0.0, ys + 0.05, zs + 0.152, 1, 'Grille');
  }

  // ---------- driver seat socket ----------
  if (C) {
    const zs = C.zA1 - 0.35;
    const x = (shape.cabinSection(zs).wb * 0.5) * (D.driveSide === 'right' ? -1 : 1);
    sockets.push({ name: 'Seat_Driver', t: [x, shape.lowerTop(zs) - 0.25, zs] });
  }
}
