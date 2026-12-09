// Public API.
//
//   import { generateVehicle } from './src/index.js';
//   const v = generateVehicle({ type: 'sedan', seed: 42 });
//   fs.writeFileSync('car.glb', v.glb);          // Uint8Array
//   fs.writeFileSync('car.json', JSON.stringify(v.meta, null, 2));
//
// Works unchanged in Node and in the browser (no dependencies).

import { RNG } from './rng.js';
import { MeshBuilder } from './mesh.js';
import { ARCHETYPES, VEHICLE_TYPES, buildSpec } from './archetypes.js';
import { BodyShape, buildLowerBody, buildCabin } from './body.js';
import { buildWheel, RIM_STYLES } from './wheels.js';
import { addDetails } from './details.js';
import { resolveLivery, materialLibrary, materialAliases, PAINTS } from './livery.js';
import { writeGLB } from './gltf.js';
import { panelLayout, resolveHinges, extractPanels, addInterior } from './panels.js';
import { ATLAS_LAYOUT, ATLAS_COLS, ATLAS_ROWS, ATLAS_CELL, atlasCellUV, buildAtlas, atlasMaterial } from './atlas.js';

export { VEHICLE_TYPES, ARCHETYPES, PAINTS, RIM_STYLES, ATLAS_LAYOUT };
export const MATERIAL_MODES = ['pbr', 'atlas'];
export const LIVERIES = ['civilian', 'taxi', 'police'];
export const VERSION = '1.0.0';

const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);

/** Roll the "detail" dice: which lights, bumpers, spoilers, ... */
function detailConfig(arch, spec, rng, opts) {
  const d = arch.details;
  const cfg = {
    headlight: rng.choice(d.headlight),
    taillight: ['wagon', 'suv', 'van', 'hatch'].includes(spec.style) && rng.chance(0.5) ? 'vertical' : 'horizontal',
    bumperMat: rng.chance(d.bumper ?? 0.5) ? 'Paint' : rng.chance(d.chromeBumper ?? 0.1) ? 'Chrome' : 'Trim',
    chromeGrille: rng.chance(spec.type === 'pickup' || spec.type === 'muscle' || spec.type === 'boxtruck' ? 0.6 : 0.15),
    grilleSlats: rng.chance(0.7),
    frontPlate: rng.chance(0.5),
    lightBarRear: rng.chance(0.25),
    mirrorMat: rng.chance(0.6) ? 'Paint' : 'Trim',
    handleMat: rng.chance(0.3) ? 'Chrome' : 'Trim',
    exhaust: rng.int(d.exhaust[0], d.exhaust[1]),
    exhaustSplit: rng.chance(0.6),
    grille: d.grille ? rng.choice(d.grille) : rng.weighted([['band', 4], ['tall', 2], ['split', 1]]),
    spoiler: rng.chance(d.spoiler ?? 0) && !opts._serviceLivery ? (spec.type === 'muscle' && rng.chance(0.5) ? 'ducktail' : 'wing') : null,
    spoilerMat: rng.chance(0.5) ? 'Paint' : 'Trim',
    roofRack: rng.chance(d.roofRack ?? 0),
    roofBars: rng.chance(0.4),
    scoop: rng.chance(d.scoop ?? 0),
    rimStyle: opts.rimStyle ?? rng.choice(d.rims),
    spokes: rng.choice([5, 5, 6, 7, 10]),
    driveSide: opts.driveSide ?? 'left',
  };
  if (cfg.exhaust === 3) cfg.exhaust = 4;
  return cfg;
}

/**
 * Generate one vehicle.
 * @param {object} opts
 * @param {string} [opts.type='sedan']   one of VEHICLE_TYPES
 * @param {string|number} [opts.seed]    same seed + options => identical output
 * @param {0|1|2} [opts.lod=0]           0 = high, 1 = medium, 2 = low
 * @param {string} [opts.livery]         civilian | taxi | police (where the type allows it)
 * @param {string} [opts.paint]          paint name or #hex
 * @param {string} [opts.rimStyle]       spokes | dish | mesh | steel | turbine
 * @param {'left'|'right'} [opts.driveSide='left']
 * @param {boolean} [opts.colliderMeshes=false] also export collider boxes as hidden-able mesh nodes
 * @param {'pbr'|'atlas'} [opts.materialMode='pbr'] 'pbr': named materials, no textures.
 *        'atlas': ONE material + a 64x32 palette atlas, one primitive (draw call) per mesh.
 * @param {boolean} [opts.openable=false] doors, hood, trunk/tailgate as separate hinged nodes (+ interior)
 * @param {boolean} [opts.detailUVs=true] atlas mode: keep box-projected UVs as TEXCOORD_1
 * @returns {{ glb: Uint8Array, meta: object, scene: object, stats: object }}
 */
export function generateVehicle(opts = {}) {
  const type = opts.type ?? 'sedan';
  const seed = String(opts.seed ?? Math.floor(Math.random() * 1e9));
  const lod = Math.max(0, Math.min(2, opts.lod ?? 0));
  const arch = ARCHETYPES[type];
  if (!arch) throw new Error(`Unknown vehicle type "${type}". Try one of: ${VEHICLE_TYPES.join(', ')}`);

  const rng = new RNG(`${type}:${seed}`);
  const spec = buildSpec(type, rng);
  const livery = resolveLivery(spec, arch, rng.fork('livery'), opts);
  spec.detailCfg = detailConfig(arch, spec, rng.fork('details'), { ...opts, _serviceLivery: livery.kind !== 'civilian' });
  spec.wheel.rimStyle = spec.detailCfg.rimStyle;
  spec.wheel.spokes = spec.detailCfg.spokes;
  if (livery.kind === 'police') spec.paint2Zone = [spec.zRA + spec.archR + 0.04, spec.zFA - spec.archR - 0.04];
  if (spec.type === 'bus' && livery.paint2) spec.paint2Zone = [spec.zRear, spec.zFront];

  // ---- geometry ----
  spec.panels = panelLayout(spec); // always: shut lines + station layout stay identical either way
  const shape = new BodyShape(spec);
  const body = new MeshBuilder('Body');
  buildLowerBody(body, shape, lod);
  if (spec.cabin) buildCabin(body, shape, lod);
  const sockets = [];
  addDetails({ mb: body, shape, spec, lod, rng: rng.fork('detailgeo'), sockets, livery });

  // Openable panels: hinge them, cut them out of the body, add something to look at inside.
  let panelMeshes = [];
  if (opts.openable && spec.panels.length) {
    resolveHinges(spec.panels, shape, spec);
    addInterior(body, shape, spec, spec.panels);
    panelMeshes = extractPanels(body, spec.panels);
  }

  const wheelL = buildWheel(spec.wheel, lod);
  const wheelR = wheelL.mirroredX();

  // ---- materials ----
  // pbr:   only the materials in use; aliases merge identical paints.
  // atlas: one material; each named material is a cell in a fixed palette atlas.
  const materialMode = opts.materialMode ?? 'pbr';
  if (!MATERIAL_MODES.includes(materialMode)) throw new Error(`Unknown materialMode "${materialMode}". Use ${MATERIAL_MODES.join(' or ')}.`);
  const atlasMode = materialMode === 'atlas';
  const lib = materialLibrary(livery, spec);
  const alias = atlasMode ? {} : materialAliases(livery);
  const usedNames = [];
  const matIndex = (name) => {
    const n = alias[name] ?? name;
    let i = usedNames.indexOf(n);
    if (i < 0) { usedNames.push(n); i = usedNames.length - 1; }
    return i;
  };
  const bake = (mb, name) => {
    if (atlasMode) {
      for (const t of mb.tris) if (!usedNames.includes(t.mat)) usedNames.push(t.mat);
      const prims = mb.build({ smoothAngle: 38, atlasUV: atlasCellUV });
      const keepDetail = opts.detailUVs !== false;
      return { name, primitives: prims.map((p) => ({ ...p, uvs2: keepDetail ? p.uvs2 : null, material: 0 })) };
    }
    // Re-tag aliased materials before baking so they merge into one primitive.
    for (const t of mb.tris) t.mat = alias[t.mat] ?? t.mat;
    const prims = mb.build({ smoothAngle: 38 });
    return { name, primitives: prims.map((p) => ({ ...p, material: matIndex(p.material) })) };
  };

  const meshes = [bake(body, 'Body'), bake(wheelL, 'Wheel_L'), bake(wheelR, 'Wheel_R')];
  const panelMeshIndex = panelMeshes.map((e) => { meshes.push(bake(e.mb, e.panel.name)); return meshes.length - 1; });

  // ---- colliders (simple compound boxes; engine-agnostic) ----
  const colliders = [];
  const lowTop = Math.max(...spec.lower.topKeys.map((k) => k[1]));
  const lz0 = spec.lower.zStart, lz1 = spec.lower.zEnd;
  colliders.push({ name: 'COL_Lower', center: [0, (spec.gc + lowTop) / 2, (lz0 + lz1) / 2], size: [spec.W, lowTop - spec.gc, lz1 - lz0] });
  if (spec.cabin) {
    const C = spec.cabin;
    const cz0 = C.topKeys[0][0], cz1 = C.topKeys[C.topKeys.length - 1][0];
    const roofMax = Math.max(...C.topKeys.map((k) => k[1]));
    const w = 2 * shape.cabinSection((cz0 + cz1) / 2).wb;
    colliders.push({ name: 'COL_Cabin', center: [0, (lowTop + roofMax) / 2, (cz0 + cz1) / 2], size: [w, roofMax - lowTop, cz1 - cz0] });
  }
  if (spec.cargoBox) {
    const b = spec.cargoBox;
    colliders.push({ name: 'COL_Cargo', center: [0, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2], size: [2 * b.halfW, b.y1 - b.y0, b.z1 - b.z0] });
  }

  // ---- node graph ----
  const nodes = [];
  const add = (n) => { nodes.push(n); return nodes.length - 1; };
  const children = [];
  children.push(add({ name: 'Body', mesh: 0 }));
  const wheels = [];
  for (const a of spec.axles) {
    for (const side of ['L', 'R']) {
      const x = (side === 'L' ? 1 : -1) * spec.track / 2;
      const name = `Wheel_${a.name}${side}`;
      wheels.push({ name, position: r3([x, spec.wheel.r, a.z]), radius: +spec.wheel.r.toFixed(3), width: +spec.wheel.width.toFixed(3), steer: a.steer, drive: null, side });
      children.push(add({ name, mesh: side === 'L' ? 1 : 2, translation: [x, spec.wheel.r, a.z], extras: { wheel: true, steer: a.steer, radius: spec.wheel.r } }));
    }
  }
  const panelsMeta = panelMeshes.map((e, i) => {
    const p = e.panel;
    const extras = { panel: { kind: p.kind, axis: p.axis, openAngleDeg: p.openAngleDeg } };
    children.push(add({ name: p.name, mesh: panelMeshIndex[i], translation: p.hinge, extras }));
    return { name: p.name, kind: p.kind, hinge: r3(p.hinge), axis: p.axis, openAngleDeg: p.openAngleDeg };
  });
  const socketRoot = [];
  for (const s of sockets) socketRoot.push(add({ name: `Socket_${s.name}`, translation: s.t, rotation: s.r, extras: { socket: s.name } }));
  if (socketRoot.length) children.push(add({ name: 'Sockets', children: socketRoot }));
  if (opts.colliderMeshes) {
    const colNodes = colliders.map((c, i) => {
      const cm = new MeshBuilder(c.name);
      cm.box([0, 0, 0], c.size, 'Collider');
      const prims = cm.build({ smoothAngle: 0 }).map((p) => ({ ...p, material: null }));
      meshes.push({ name: c.name, primitives: prims });
      return add({ name: c.name, mesh: meshes.length - 1, translation: c.center, extras: { collider: 'box', size: c.size } });
    });
    children.push(add({ name: 'Colliders', children: colNodes }));
  }

  // Drivetrain suggestion (gameplay hint only).
  const drive = { sports: 'RWD', muscle: 'RWD', pickup: '4WD', suv: 'AWD', boxtruck: 'RWD', bus: 'RWD', van: 'RWD', coupe: 'RWD' }[type] ?? 'FWD';
  for (const w of wheels) w.drive = drive === 'AWD' || drive === '4WD' || (drive === 'FWD' ? w.steer : !w.steer);

  const bodyBounds = body.bounds();
  const meta = {
    generator: `vehiclegen ${VERSION}`,
    type, label: spec.label, seed, lod,
    units: 'meters', upAxis: '+Y', forwardAxis: '+Z', leftAxis: '+X',
    origin: 'ground plane, midway between front and rear axle',
    livery: livery.kind,
    paint: livery.paint.name,
    rim: { style: spec.wheel.rimStyle, color: livery.rim.name },
    dimensions: {
      length: +spec.L.toFixed(3), width: +spec.W.toFixed(3),
      height: +(bodyBounds.max[1]).toFixed(3),
      wheelbase: +spec.wheelbase.toFixed(3), track: +spec.track.toFixed(3),
      groundClearance: +spec.gc.toFixed(3),
      bounds: { min: r3(bodyBounds.min), max: r3(bodyBounds.max) },
    },
    physics: {
      massKg: spec.massKg,
      centerOfMass: r3([0, spec.gc + (Math.min(bodyBounds.max[1], spec.roof) - spec.gc) * 0.38, spec.wheelbase * 0.04]),
      drivetrain: drive,
      colliders: colliders.map((c) => ({ name: c.name, shape: 'box', center: r3(c.center), size: r3(c.size) })),
    },
    wheels,
    panels: panelsMeta,
    sockets: sockets.map((s) => ({ name: s.name, position: r3(s.t), facing: s.r ? '-Z' : '+Z' })),
    materialMode,
    materials: atlasMode ? ['VehicleAtlas'] : usedNames,
  };
  let atlas = null;
  if (atlasMode) {
    atlas = buildAtlas(lib);
    meta.atlas = {
      size: [atlas.width, atlas.height], grid: [ATLAS_COLS, ATLAS_ROWS], cellPx: ATLAS_CELL,
      uvSet: opts.detailUVs === false ? 'TEXCOORD_0 = atlas cell' : 'TEXCOORD_0 = atlas cell, TEXCOORD_1 = box-projected detail UVs (1 unit = 1 m)',
      cells: Object.fromEntries(ATLAS_LAYOUT.map((n) => [n, { uv: atlasCellUV(n).map((v) => +v.toFixed(5)), used: usedNames.includes(n) }])),
    };
  }

  const scene = {
    name: `${type}_${seed}`,
    extras: { vehicle: meta },
    materials: atlasMode ? [atlasMaterial()] : usedNames.map((n) => lib[n] ?? { name: n }),
    ...(atlasMode ? {
      images: [
        { name: 'VehicleAtlas_BaseColor', mimeType: 'image/png', bytes: atlas.baseColor },
        { name: 'VehicleAtlas_MetallicRoughness', mimeType: 'image/png', bytes: atlas.metallicRoughness },
        { name: 'VehicleAtlas_Emissive', mimeType: 'image/png', bytes: atlas.emissive },
      ],
      // NEAREST + clamp keeps cells crisp. Mipmaps stay clean down to 1 px per cell.
      samplers: [{ magFilter: 9728, minFilter: 9984, wrapS: 33071, wrapT: 33071 }],
      textures: [0, 1, 2].map((i) => ({ source: i, sampler: 0 })),
    } : {}),
    meshes,
    nodes,
    roots: [],
  };
  const root = add({ name: `Vehicle_${type}_${seed}`, children, extras: { vehicle: { type, seed, lod } } });
  scene.roots = [root];

  const glb = writeGLB(scene, { generator: `vehiclegen ${VERSION}` });
  const tri = (m) => m.primitives.reduce((s, p) => s + p.indices.length / 3, 0);
  const stats = {
    triangles: tri(meshes[0]) + tri(meshes[1]) * spec.axles.length + tri(meshes[2]) * spec.axles.length
      + panelMeshIndex.reduce((sum, i) => sum + tri(meshes[i]), 0),
    bodyTriangles: tri(meshes[0]), wheelTriangles: tri(meshes[1]),
    materials: atlasMode ? 1 : usedNames.length,
    drawCalls: meshes[0].primitives.length + (meshes[1].primitives.length + meshes[2].primitives.length) * spec.axles.length
      + panelMeshIndex.reduce((sum, i) => sum + meshes[i].primitives.length, 0),
    bytes: glb.byteLength,
  };
  meta.stats = stats;
  return { glb, meta, scene, stats, spec };
}
