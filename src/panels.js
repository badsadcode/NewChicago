// Openable panels: doors, hood, trunk, tailgates.
//
// 1. panelLayout(spec)          decides WHERE panels are (z ranges), before any geometry,
//                               so the lofts can put stations exactly on panel edges.
// 2. geometry code tags triangles with the panel name while building (MeshBuilder.tag).
// 3. resolveHinges(...)         computes hinge points once the body shape exists.
// 4. extractPanels(body, ...)   moves tagged triangles into hinge-local meshes and gives
//                               them an inside skin, so an open door isn't paper-thin.
// 5. addInterior(...)           dark cabin / engine bay / trunk cavities so you don't see
//                               through the car when something is open.
//
// Convention: each panel node sits at its hinge. Rotate it about `axis` (local space,
// right-hand rule) by `openAngleDeg` to open it fully. Closed = identity rotation.

import { MeshBuilder } from './mesh.js';

const deg = (d) => d;

/** Panel z-ranges from the spec alone. Returns [{ name, kind, side?, z: [z0, z1] }]. */
export function panelLayout(spec) {
  const C = spec.cabin;
  if (!C || spec.style === 'bus') return [];
  const out = [];
  const st = spec.style;

  // ---- doors ----
  const doorFront = Math.min(C.zA0 + 0.02, spec.zFA - spec.archR - 0.06);
  let frontRear = null, rear = null;
  const p0 = C.pillars[0];
  if (st === 'van') frontRear = C.zA1 - 0.85 + 0.06;
  else if (st === 'truck') frontRear = C.zC0 + 0.12;
  else if (p0) {
    frontRear = p0.z + p0.w / 2;
    if (spec.doors === 4) {
      const rearEdge = Math.max(spec.zRA + spec.archR * 0.75, C.zC1 - 0.05);
      if (rearEdge < p0.z - 0.5) rear = [rearEdge, p0.z - p0.w / 2];
    }
  } else if (st === 'pickup') frontRear = C.zC0 + 0.05;
  if (frontRear !== null && doorFront - frontRear >= 0.55) {
    out.push({ name: 'Door_FL', kind: 'door', side: 'L', z: [frontRear, doorFront] });
    out.push({ name: 'Door_FR', kind: 'door', side: 'R', z: [frontRear, doorFront] });
  }
  if (rear && rear[1] - rear[0] >= 0.45) {
    out.push({ name: 'Door_RL', kind: 'door', side: 'L', z: rear });
    out.push({ name: 'Door_RR', kind: 'door', side: 'R', z: rear });
  }

  // ---- hood ----
  const hood = [C.zA0 + 0.06, spec.lower.zEnd - 0.1];
  if (hood[1] - hood[0] >= 0.35) out.push({ name: 'Hood', kind: 'hood', z: hood });

  // ---- trunk / tailgates ----
  if (st === 'notch' || st === 'fast') {
    const trunk = [spec.zRear + 0.1, C.zC0 - 0.03];
    if (trunk[1] - trunk[0] >= 0.25) out.push({ name: 'Trunk', kind: 'trunk', z: trunk });
  } else if (['hatch', 'wagon', 'suv', 'van'].includes(st)) {
    out.push({ name: 'Tailgate', kind: 'liftgate', z: [C.zC0 - 0.01, C.zC1 + 0.005] });
  } else if (st === 'pickup') {
    out.push({ name: 'Tailgate', kind: 'dropgate', z: [spec.zRear, spec.zRear + 0.06] });
  }
  return out;
}

/** z-values every loft must have a station at, so panel edges are real mesh edges. */
export function panelStations(panels) {
  return panels.flatMap((p) => p.z);
}

/** Which panel (if any) a lower-body / cabin face belongs to. side: 'L' (+x) | 'R' (-x) | null (top). */
export function panelAt(panels, z, region, side) {
  for (const p of panels) {
    if (z < p.z[0] || z > p.z[1]) continue;
    if (p.kind === 'door' && region === 'side' && p.side === side) return p.name;
    if ((p.kind === 'hood' || p.kind === 'trunk') && region === 'top') return p.name;
    if (p.kind === 'liftgate' && region === 'cabin') return p.name;
  }
  return null;
}

/** Hinge point, axis and opening angle for every panel. */
export function resolveHinges(panels, shape, spec) {
  const C = spec.cabin;
  for (const p of panels) {
    switch (p.kind) {
      case 'door': {
        const z = p.z[1];
        const x = shape.halfW(z) + shape.flare(z) + 0.005;
        p.hinge = [p.side === 'L' ? x : -x, shape.lowerTop(z) - 0.2, z];
        p.axis = [0, 1, 0];
        p.openAngleDeg = deg(p.side === 'L' ? -68 : 68); // rear edge swings outward
        break;
      }
      case 'hood':
        p.hinge = [0, shape.lowerTop(p.z[0]) + spec.lower.crown, p.z[0]];
        p.axis = [1, 0, 0];
        p.openAngleDeg = -50; // front edge goes up
        break;
      case 'trunk':
        p.hinge = [0, shape.lowerTop(p.z[1]) + spec.lower.crown, p.z[1]];
        p.axis = [1, 0, 0];
        p.openAngleDeg = 55; // rear edge goes up
        break;
      case 'liftgate':
        p.hinge = [0, shape.cabinTop(C.zC1) + C.crown, C.zC1];
        p.axis = [1, 0, 0];
        p.openAngleDeg = 72; // swings up and back
        break;
      case 'dropgate':
        p.hinge = [0, spec.bed.floor - 0.02, spec.zRear];
        p.axis = [1, 0, 0];
        p.openAngleDeg = -88; // folds down and back
        break;
    }
  }
  return panels;
}

/** Material seen from inside a panel. */
const innerMat = (m) => (m === 'Glass' ? 'Glass' : 'Interior');

/**
 * Pull tagged triangles out of the body into one hinge-local MeshBuilder per panel.
 * Each panel gets a flipped inner skin (same positions; back-face culling means
 * no z-fighting), so it has an inside when it swings open.
 */
export function extractPanels(body, panels, smoothAngle = 38) {
  body.bakeNormals(smoothAngle); // shade as one piece, then cut
  const byName = new Map(panels.map((p) => [p.name, { panel: p, mb: new MeshBuilder(p.name) }]));
  const keep = [];
  for (const t of body.tris) {
    const e = t.tag ? byName.get(t.tag) : null;
    if (!e) { keep.push(t); continue; }
    const h = e.panel.hinge;
    e.mb.tris.push({ ...t, p: t.p.map((q) => [q[0] - h[0], q[1] - h[1], q[2] - h[2]]) });
  }
  body.tris = keep;
  const out = [];
  for (const e of byName.values()) {
    if (!e.mb.tris.length) continue;
    e.mb.group = Math.max(0, ...e.mb.tris.map((t) => t.group)) + 1;
    const inner = e.mb.tris.map((t) => ({
      p: [t.p[0], t.p[2], t.p[1]], mat: innerMat(t.mat), group: t.group + e.mb.group, tag: null,
      n: t.n ? [t.n[0], t.n[2], t.n[1]].map((v) => [-v[0], -v[1], -v[2]]) : undefined,
    }));
    e.mb.tris.push(...inner);
    out.push(e);
  }
  return out;
}

/** A box whose faces point inward: visible only from inside (through an opening). */
function innerBox(mb, center, size, mat) {
  const b = new MeshBuilder();
  b.box(center, size, mat);
  mb.merge(b, undefined, { flip: true });
}

/**
 * Inward-facing cabin shell that follows the body: belt-height sides, then the
 * greenhouse (tumblehome, windshield and rear-glass slopes) on top. A plain box
 * would poke out through sloped glass, and its inward faces would show outside.
 */
function innerTub(mb, shape, spec, z0, z1, y0) {
  const C = spec.cabin;
  const cz0 = C.topKeys[0][0], cz1 = C.topKeys[C.topKeys.length - 1][0];
  const n = 32, dz = (z1 - z0) / n, rings = [];
  // Raw shell top/width at z: greenhouse where it has real height, else just under the belt.
  const raw = (z) => {
    const xh = shape.shoulderX(z) - 0.04, yBelt = shape.lowerTop(z) - 0.03;
    if (z > cz0 && z < cz1) {
      const sec = shape.cabinSection(z);
      if (sec.h > 0.12) {
        const yTop = sec.top - 0.05;
        return { xh, yBelt, yTop, xTop: Math.min(xh, sec.wb - (yTop - sec.base) * C.tumble - 0.03) };
      }
    }
    return { xh, yBelt, yTop: yBelt, xTop: xh };
  };
  for (let i = 0; i <= n; i++) {
    const z = z0 + dz * i;
    // Conservative: the lowest/narrowest of this station and its neighbours, so the
    // straight edges between stations never cut through curved glass or hood.
    const r = [raw(z - dz), raw(z), raw(z + dz)];
    const xh = Math.min(...r.map((q) => q.xh)), yBelt = Math.min(...r.map((q) => q.yBelt));
    const yTop = Math.min(...r.map((q) => q.yTop)), xTop = Math.min(...r.map((q) => q.xTop));
    const ring = [[xh, y0], [xh, yBelt], [xTop, Math.max(yTop, yBelt)], [-xTop, Math.max(yTop, yBelt)], [-xh, yBelt], [-xh, y0]]; // CCW
    rings.push(ring.map(([x, y]) => [x, y, z]));
  }
  const t = new MeshBuilder();
  t.loft(rings.map((r) => [...r].reverse()), () => 'Interior', { closed: true }); // CW => faces inward
  t.newGroup();
  t.polygon([...rings[n]].reverse(), 'Interior'); // front wall, faces -z (inward)
  t.newGroup();
  t.polygon(rings[0], 'Interior'); // back wall, faces +z (inward)
  mb.merge(t);
}

/** Cabin tub with seats and dash, engine bay with an engine, trunk cavity. */
export function addInterior(mb, shape, spec, panels) {
  const C = spec.cabin;
  const prevTag = mb.tag;
  mb.tag = null;
  const has = (k) => panels.some((p) => p.kind === k);
  const doors = panels.filter((p) => p.kind === 'door');

  if (doors.length || has('liftgate')) {
    let z0 = Math.min(...doors.map((d) => d.z[0]), Infinity) - 0.03;
    const z1 = Math.max(...doors.map((d) => d.z[1]), C.zC1 + 0.4) + 0.03;
    if (has('liftgate')) z0 = spec.zRear + 0.06;
    const zm = (z0 + z1) / 2;
    const y0 = spec.gc + 0.1;
    innerTub(mb, shape, spec, z0, z1, y0);
    const xh = shape.shoulderX(zm) - 0.04;

    // Seats, dashboard, steering wheel.
    const belt = shape.lowerTop(zm);
    const seatW = Math.min(0.52, xh * 0.8);
    const seat = (x, z, w) => {
      mb.box([x, y0 + 0.22, z], [w, 0.14, 0.5], 'Trim');
      mb.box([x, y0 + 0.55, z - 0.25], [w, 0.6, 0.1], 'Trim');
    };
    const zFrontSeat = Math.min(C.zA1 - 0.35, (doors[0]?.z[0] ?? C.zA1 - 0.6) + 0.45);
    const sx = xh * 0.48;
    seat(sx, zFrontSeat, seatW);
    seat(-sx, zFrontSeat, seatW);
    const rearDoor = doors.find((d) => d.name === 'Door_RL');
    if (rearDoor) seat(0, (rearDoor.z[0] + rearDoor.z[1]) / 2, xh * 1.6);
    // Dash sits entirely behind the windshield base and under the belt line.
    const zDash = Math.min(C.zA0, doors[0]?.z[1] ?? C.zA0) - 0.27;
    const beltDash = shape.lowerTop(zDash + 0.17);
    mb.box([0, beltDash - 0.15, zDash], [2 * xh - 0.04, 0.22, 0.3], 'Trim');
    const dx = (spec.detailCfg.driveSide === 'right' ? -1 : 1) * sx;
    mb.cylinderZ(dx, beltDash + 0.0, zDash - 0.22, zDash - 0.19, 0.16, 14, 'Trim');
  }

  const hood = panels.find((p) => p.kind === 'hood');
  if (hood) {
    const [z0, z1] = hood.z, zm = (z0 + z1) / 2;
    const y1 = Math.min(shape.lowerTop(z0), shape.lowerTop(z1)) - 0.03;
    const y0 = Math.min(spec.wheel.r + spec.archR + 0.02, y1 - 0.1);
    const xh = Math.min(shape.shoulderX(z0), shape.shoulderX(z1)) - 0.03;
    innerBox(mb, [0, (y0 + y1) / 2, zm], [2 * xh, y1 - y0, z1 - z0 + 0.04], 'Interior');
    const eh = Math.min(0.28, (y1 - y0) * 0.75);
    mb.box([0, y0 + eh / 2, zm], [Math.min(0.7, xh * 1.1), eh, Math.min(0.55, (z1 - z0) * 0.6)], 'Brake');
    mb.box([0, y0 + eh + 0.015, zm], [Math.min(0.5, xh * 0.8), 0.03, Math.min(0.35, (z1 - z0) * 0.4)], 'Chrome');
  }

  const trunk = panels.find((p) => p.kind === 'trunk');
  if (trunk) {
    const [z0, z1] = trunk.z, zm = (z0 + z1) / 2;
    const y1 = shape.lowerTop(zm);
    const y0 = shape.bottomBase(zm) + 0.12;
    const xh = shape.shoulderX(zm) - 0.05;
    innerBox(mb, [0, (y0 + y1) / 2, zm], [2 * xh, y1 - y0, z1 - z0 + 0.04], 'Interior');
  }
  mb.tag = prevTag;
}
