// MeshBuilder: collects triangles tagged with a material and a smoothing group,
// then bakes them into indexed, per-material primitives with auto-smoothed
// normals and box-projected UVs. Pure data in, typed arrays out; no engine needed.

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

const EPS_AREA = 1e-9;

/** Shoelace area of a 2D outline; positive = counter-clockwise in (u, v). */
export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/** Rounded rectangle outline in the (u, v) plane, CCW. rLo rounds the v0 corners, rHi the v1 corners. */
export function roundedRect(u0, u1, v0, v1, rLo, rHi, n = 4) {
  const pts = [];
  const lim = (r) => Math.max(0, Math.min(r, (u1 - u0) / 2 - 1e-4, (v1 - v0) / 2 - 1e-4));
  const arc = (cu, cv, r, a0) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (Math.PI / 2);
      pts.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r]);
    }
  };
  const lo = lim(rLo), hi = lim(rHi);
  const corner = (u, v, r, cu, cv, a0) => (r < 1e-3 ? pts.push([u, v]) : arc(cu, cv, r, a0));
  corner(u1, v0, lo, u1 - lo, v0 + lo, -Math.PI / 2);
  corner(u1, v1, hi, u1 - hi, v1 - hi, 0);
  corner(u0, v1, hi, u0 + hi, v1 - hi, Math.PI / 2);
  corner(u0, v0, lo, u0 + lo, v0 + lo, Math.PI);
  return pts;
}

export class MeshBuilder {
  constructor(name = 'Mesh') {
    this.name = name;
    this.tris = []; // { p: [a,b,c], mat, group, tag }
    this.group = 0;
    /** Current panel tag (e.g. 'Door_FL', 'Hood'); null = fixed body. Stamped on every new triangle. */
    this.tag = null;
  }

  /** Start a new smoothing group: normals never blend across groups. */
  newGroup() { return ++this.group; }

  /** Counter-clockwise when seen from the outside. Degenerate triangles are dropped. */
  tri(a, b, c, mat) {
    const n = v3.cross(v3.sub(b, a), v3.sub(c, a));
    if (v3.len(n) < EPS_AREA) return;
    this.tris.push({ p: [a, b, c], mat, group: this.group, tag: this._tagOverride !== undefined ? this._tagOverride : this.tag });
  }

  /** a,b,c,d counter-clockwise from outside. Splits along the shorter diagonal. */
  quad(a, b, c, d, mat) {
    const d1 = v3.len(v3.sub(a, c)), d2 = v3.len(v3.sub(b, d));
    if (d1 <= d2) { this.tri(a, b, c, mat); this.tri(a, c, d, mat); }
    else { this.tri(a, b, d, mat); this.tri(b, c, d, mat); }
  }

  /** Convex-ish polygon, fanned from its centroid. pts CCW from outside. */
  polygon(pts, mat) {
    if (pts.length < 3) return;
    if (pts.length === 3) return this.tri(pts[0], pts[1], pts[2], mat);
    const c = pts.reduce((s, p) => v3.add(s, p), [0, 0, 0]).map((x) => x / pts.length);
    for (let i = 0; i < pts.length; i++) this.tri(c, pts[i], pts[(i + 1) % pts.length], mat);
  }

  /**
   * Loft through a list of rings (each ring: array of [x,y,z], same length).
   * ring order runs "forward", points within a ring run so that
   * (ring[i] -> ring[i+1]) x (ring[i] -> nextRing[i]) points outward.
   * matFn(segment, band) -> material name.
   */
  loft(rings, matFn, { closed = false, tagFn = null } = {}) {
    const n = rings[0].length;
    const bands = closed ? n : n - 1;
    for (let s = 0; s < rings.length - 1; s++) {
      const r0 = rings[s], r1 = rings[s + 1];
      for (let i = 0; i < bands; i++) {
        const j = (i + 1) % n;
        if (tagFn) this._tagOverride = tagFn(s, i) ?? this.tag;
        this.quad(r0[i], r0[j], r1[j], r1[i], matFn(s, i));
      }
    }
    delete this._tagOverride;
  }

  /** Axis-aligned box. */
  box(center, size, mat) {
    const [cx, cy, cz] = center, [sx, sy, sz] = size.map((s) => s / 2);
    const P = (x, y, z) => [cx + x * sx, cy + y * sy, cz + z * sz];
    this.newGroup();
    this.quad(P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1), mat); // +x
    this.quad(P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), P(-1, -1, -1), mat); // -x
    this.quad(P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), mat); // +y
    this.quad(P(-1, -1, 1), P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), mat); // -y
    this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), mat); // +z
    this.quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), mat); // -z
  }

  /**
   * Prism: a 2D outline in the XZ plane (CCW seen from +Y) extruded from y0 to y1.
   * Gives rounded-corner bumpers, roof boxes, cargo boxes and so on.
   */
  prismY(outline, y0, y1, mat, { capTop = true, capBottom = true, sideMat = mat } = {}) {
    if (signedArea(outline) < 0) outline = [...outline].reverse();
    this.newGroup();
    const lo = outline.map(([x, z]) => [x, y0, z]);
    const hi = outline.map(([x, z]) => [x, y1, z]);
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      this.quad(lo[j], lo[i], hi[i], hi[j], sideMat);
    }
    if (capTop) this.polygon([...hi].reverse(), mat);
    if (capBottom) this.polygon(lo, mat);
  }

  /** Same idea, outline in the YZ plane (CCW seen from +X), extruded along X. */
  prismX(outline, x0, x1, mat) {
    if (signedArea(outline) < 0) outline = [...outline].reverse();
    this.newGroup();
    const a = outline.map(([y, z]) => [x0, y, z]);
    const b = outline.map(([y, z]) => [x1, y, z]);
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      this.quad(a[i], a[j], b[j], b[i], mat);
    }
    this.polygon(b, mat);
    this.polygon([...a].reverse(), mat);
  }

  /** Cylinder along Z (exhausts, light bars, rails). */
  cylinderZ(cx, cy, z0, z1, r, segs, mat, { capStart = true, capEnd = true } = {}) {
    this.newGroup();
    const ring = (z) => Array.from({ length: segs }, (_, i) => {
      const a = (i / segs) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    });
    const r0 = ring(z0), r1 = ring(z1);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      this.quad(r0[i], r0[j], r1[j], r1[i], mat);
    }
    this.newGroup();
    if (capEnd) this.polygon(r1, mat);
    if (capStart) this.polygon([...r0].reverse(), mat);
  }

  /**
   * Lathe around the X axis: profile = [[radius, x], ...] traced so the
   * surface faces outward when the profile runs from -x to +x along the outside.
   */
  latheX(profile, segs, mat, { phase = 0 } = {}) {
    const rings = [];
    for (let i = 0; i <= segs; i++) {
      const a = phase + (i / segs) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      rings.push(profile.map(([r, x]) => [x, c * r, s * r]));
    }
    const m = typeof mat === 'function' ? mat : () => mat;
    // ring order follows the angle; profile order runs along x.
    for (let s = 0; s < segs; s++) {
      const r0 = rings[s], r1 = rings[s + 1];
      for (let i = 0; i < profile.length - 1; i++) {
        this.quad(r0[i], r1[i], r1[i + 1], r0[i + 1], m(i));
      }
    }
  }

  /** Append another builder's triangles, optionally transformed by fn(p). */
  /** tag: undefined keeps the source tags (or this builder's current tag if they have none); a value overrides. */
  merge(other, fn = (p) => p, { flip = false, tag } = {}) {
    const base = this.group;
    let maxG = 0;
    for (const t of other.tris) {
      const p = t.p.map(fn);
      if (flip) [p[1], p[2]] = [p[2], p[1]];
      this.tris.push({ p, mat: t.mat, group: base + t.group + 1, tag: tag !== undefined ? tag : t.tag ?? this.tag });
      maxG = Math.max(maxG, t.group + 1);
    }
    this.group = base + maxG + 1;
  }

  /** Mirrored copy (x -> -x) with corrected winding. */
  mirroredX() {
    const m = new MeshBuilder(this.name);
    m.merge(this, ([x, y, z]) => [-x, y, z], { flip: true });
    return m;
  }

  get triangleCount() { return this.tris.length; }

  bounds() {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const t of this.tris) for (const p of t.p) for (let k = 0; k < 3; k++) {
      if (p[k] < min[k]) min[k] = p[k];
      if (p[k] > max[k]) max[k] = p[k];
    }
    return { min, max };
  }

  /**
   * Bake to primitives: [{ material, positions, normals, uvs, indices }].
   * smoothAngle: faces meeting at less than this angle share normals.
   */
  /**
   * Compute auto-smoothed corner normals now and store them on each triangle (t.n).
   * Used before cutting panels out of the body, so a closed door shades exactly
   * like the uncut body did: no seams when you swap an openable car for a plain one.
   */
  bakeNormals(smoothAngle = 35) {
    const cosT = Math.cos((smoothAngle * Math.PI) / 180) - 1e-6;
    const q = (x) => Math.round(x * 1e5);
    const pkey = (p, g) => `${g}|${q(p[0])},${q(p[1])},${q(p[2])}`;
    const faces = this.tris.map((t) => {
      const c = v3.cross(v3.sub(t.p[1], t.p[0]), v3.sub(t.p[2], t.p[0]));
      const area = v3.len(c);
      return { n: v3.scale(c, 1 / area), area };
    });
    const adj = new Map();
    this.tris.forEach((t, fi) => {
      for (const p of t.p) {
        const k = pkey(p, t.group);
        let l = adj.get(k);
        if (!l) adj.set(k, (l = []));
        l.push(fi);
      }
    });
    this.tris.forEach((t, fi) => {
      const fn = faces[fi].n;
      t.n = t.p.map((p) => {
        let n = [0, 0, 0];
        for (const fj of adj.get(pkey(p, t.group))) {
          const f = faces[fj];
          if (v3.dot(f.n, fn) >= cosT) n = v3.add(n, v3.scale(f.n, f.area));
        }
        return v3.len(n) > 1e-12 ? v3.norm(n) : fn;
      });
    });
    return this;
  }

  /**
   * atlasUV: optional (materialName) => [u, v]. When given, everything bakes into
   * ONE primitive: TEXCOORD_0 points at the material's atlas cell and the
   * box-projected UVs move to TEXCOORD_1 (uvs2) for detail/grime textures.
   */
  build({ smoothAngle = 35, uvScale = 1, atlasUV = null } = {}) {
    const cosT = Math.cos((smoothAngle * Math.PI) / 180) - 1e-6; // a face always smooths with itself
    const q = (x) => Math.round(x * 1e5);
    const pkey = (p, g) => `${g}|${q(p[0])},${q(p[1])},${q(p[2])}`;

    // Face normals & areas
    const faces = this.tris.map((t) => {
      const c = v3.cross(v3.sub(t.p[1], t.p[0]), v3.sub(t.p[2], t.p[0]));
      const area = v3.len(c);
      return { n: v3.scale(c, 1 / area), area };
    });

    // position -> list of face indices (within a smoothing group)
    const adj = new Map();
    this.tris.forEach((t, fi) => {
      for (const p of t.p) {
        const k = pkey(p, t.group);
        let l = adj.get(k);
        if (!l) adj.set(k, (l = []));
        l.push(fi);
      }
    });

    const prims = new Map();
    const getPrim = (mat) => {
      let p = prims.get(mat);
      if (!p) prims.set(mat, (p = { material: mat, pos: [], nrm: [], uv: [], uv2: [], idx: [], map: new Map() }));
      return p;
    };

    this.tris.forEach((t, fi) => {
      const fn = faces[fi].n;
      const prim = getPrim(atlasUV ? 'Atlas' : t.mat);
      let corner = 0;
      const cell = atlasUV ? atlasUV(t.mat) : null;
      // Box projection: pick the dominant axis of the face normal.
      const ax = Math.abs(fn[0]), ay = Math.abs(fn[1]), az = Math.abs(fn[2]);
      for (const p of t.p) {
        let n;
        if (t.n) n = t.n[corner++]; // pre-baked (see bakeNormals)
        else {
          n = [0, 0, 0];
          for (const fj of adj.get(pkey(p, t.group))) {
            const f = faces[fj];
            if (v3.dot(f.n, fn) >= cosT) n = v3.add(n, v3.scale(f.n, f.area));
          }
          n = v3.len(n) > 1e-12 ? v3.norm(n) : fn;
        }
        let uv;
        if (ax >= ay && ax >= az) uv = [p[2] * Math.sign(fn[0] || 1), -p[1]];
        else if (ay >= az) uv = [p[0], p[2] * Math.sign(fn[1] || 1)];
        else uv = [-p[0] * Math.sign(fn[2] || 1), -p[1]];
        uv = [uv[0] * uvScale, uv[1] * uvScale];
        const key = `${q(p[0])},${q(p[1])},${q(p[2])}|${Math.round(n[0] * 1e3)},${Math.round(n[1] * 1e3)},${Math.round(n[2] * 1e3)}|${q(uv[0])},${q(uv[1])}${cell ? `|${cell[0]},${cell[1]}` : ''}`;
        let vi = prim.map.get(key);
        if (vi === undefined) {
          vi = prim.pos.length / 3;
          prim.map.set(key, vi);
          prim.pos.push(p[0], p[1], p[2]);
          prim.nrm.push(n[0], n[1], n[2]);
          if (cell) { prim.uv.push(cell[0], cell[1]); prim.uv2.push(uv[0], uv[1]); }
          else prim.uv.push(uv[0], uv[1]);
        }
        prim.idx.push(vi);
      }
    });

    return [...prims.values()].map((p) => ({
      material: p.material,
      positions: new Float32Array(p.pos),
      normals: new Float32Array(p.nrm),
      uvs: new Float32Array(p.uv),
      uvs2: p.uv2.length ? new Float32Array(p.uv2) : null,
      indices: p.pos.length / 3 > 65535 ? new Uint32Array(p.idx) : new Uint16Array(p.idx),
    }));
  }
}
