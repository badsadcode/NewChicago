import test from 'node:test';
import assert from 'node:assert/strict';
import { generateVehicle, VEHICLE_TYPES, ARCHETYPES } from '../src/index.js';

test('same seed => byte-identical GLB', () => {
  for (const type of VEHICLE_TYPES) {
    const a = generateVehicle({ type, seed: 'determinism' });
    const b = generateVehicle({ type, seed: 'determinism' });
    assert.deepEqual(a.glb, b.glb, type);
  }
});

test('different seeds => different vehicles', () => {
  const a = generateVehicle({ type: 'sedan', seed: 1 });
  const b = generateVehicle({ type: 'sedan', seed: 2 });
  assert.notDeepEqual(a.glb, b.glb);
});

test('LODs get cheaper', () => {
  for (const type of VEHICLE_TYPES) {
    const t = [0, 1, 2].map((lod) => generateVehicle({ type, seed: 7, lod }).stats.triangles);
    assert.ok(t[0] > t[1] && t[1] > t[2], `${type}: ${t}`);
    assert.ok(t[0] < 15000, `${type} LOD0 budget: ${t[0]}`);
  }
});

test('conventions: ground origin, wheels on the ground, fits the arches', () => {
  for (const type of VEHICLE_TYPES) for (let s = 0; s < 15; s++) {
    const { meta } = generateVehicle({ type, seed: s });
    const b = meta.dimensions.bounds;
    assert.ok(b.min[1] > 0 && b.min[1] < 0.5, `${type}/${s} body floats or sinks: ${b.min[1]}`);
    assert.equal(meta.wheels.length, 4);
    for (const w of meta.wheels) {
      assert.ok(Math.abs(w.position[1] - w.radius) < 1e-3, 'wheel touches ground');
      assert.ok(Math.abs(w.position[0]) + w.width / 2 <= meta.dimensions.width / 2 + 0.06, `${type}/${s} wheel sticks out`);
    }
    assert.ok(meta.wheels.filter((w) => w.steer).every((w) => w.position[2] > 0), 'front wheels steer, at +Z');
    assert.ok(meta.sockets.some((x) => x.name === 'Seat_Driver'), 'driver socket');
    const len = meta.dimensions.length;
    assert.ok(len > 3.5 && len < 13, `${type} length ${len}`);
  }
});

test('liveries and overrides', () => {
  const p = generateVehicle({ type: 'sedan', seed: 1, livery: 'police' });
  assert.equal(p.meta.livery, 'police');
  assert.ok(p.meta.materials.includes('LightRed'));
  const t = generateVehicle({ type: 'sedan', seed: 1, livery: 'taxi' });
  assert.ok(t.meta.materials.includes('TaxiSign'));
  assert.equal(generateVehicle({ type: 'coupe', seed: 1, paint: 'lime' }).meta.paint, 'lime');
  assert.throws(() => generateVehicle({ type: 'coupe', livery: 'police' }), /not available/);
  assert.throws(() => generateVehicle({ type: 'hovercraft' }), /Unknown vehicle type/);
  assert.ok(Object.keys(ARCHETYPES).length >= 10);
});

test('GLB passes the Khronos glTF validator with no errors', async (t) => {
  let validator;
  try { validator = await import('gltf-validator'); } catch { return t.skip('gltf-validator not installed (npm i)'); }
  for (const type of VEHICLE_TYPES) for (const lod of [0, 2]) {
    const v = generateVehicle({ type, seed: 'validate', lod, colliderMeshes: true });
    const report = await validator.default.validateBytes(v.glb);
    const errors = report.issues.messages.filter((m) => m.severity === 0);
    assert.equal(report.issues.numErrors, 0, `${type} LOD${lod}: ${JSON.stringify(errors.slice(0, 3))}`);
  }
});

// ---------- atlas mode ----------

function readGLBJson(glb) {
  const dv = new DataView(glb.buffer, glb.byteOffset);
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)));
}

test('atlas mode: one material, one primitive per mesh, three embedded PNGs', () => {
  for (const type of VEHICLE_TYPES) {
    const v = generateVehicle({ type, seed: 11, materialMode: 'atlas' });
    const json = readGLBJson(v.glb);
    assert.equal(json.materials.length, 1, type);
    assert.equal(json.images.length, 3);
    for (const m of json.meshes) assert.equal(m.primitives.length, 1, `${type} ${m.name}`);
    assert.ok(json.meshes[0].primitives[0].attributes.TEXCOORD_1 !== undefined, 'detail UVs kept');
    assert.equal(v.stats.drawCalls, 1 + 2 * 2, type); // body + 4 wheels
    for (const img of v.scene.images) assert.deepEqual([...img.bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  }
});

test('atlas mode: fixed layout and determinism', () => {
  const a = generateVehicle({ type: 'sedan', seed: 3, materialMode: 'atlas' });
  const b = generateVehicle({ type: 'bus', seed: 8, materialMode: 'atlas' });
  assert.deepEqual(a.meta.atlas.cells.Paint.uv, b.meta.atlas.cells.Paint.uv, 'same cell on every vehicle');
  assert.deepEqual(a.glb, generateVehicle({ type: 'sedan', seed: 3, materialMode: 'atlas' }).glb);
  const slim = generateVehicle({ type: 'sedan', seed: 3, materialMode: 'atlas', detailUVs: false });
  assert.equal(readGLBJson(slim.glb).meshes[0].primitives[0].attributes.TEXCOORD_1, undefined);
  assert.ok(slim.stats.bytes < a.stats.bytes);
  assert.throws(() => generateVehicle({ materialMode: 'vertexcolors' }), /Unknown materialMode/);
});

test('atlas GLB passes the Khronos glTF validator with no errors or warnings', async (t) => {
  let validator;
  try { validator = await import('gltf-validator'); } catch { return t.skip('gltf-validator not installed (npm i)'); }
  for (const type of VEHICLE_TYPES) for (const detailUVs of [true, false]) {
    const v = generateVehicle({ type, seed: 'atlas', materialMode: 'atlas', detailUVs, lod: detailUVs ? 0 : 2 });
    const r = await validator.default.validateBytes(v.glb);
    assert.equal(r.issues.numErrors, 0, `${type}: ${JSON.stringify(r.issues.messages.slice(0, 3))}`);
    assert.equal(r.issues.numWarnings, 0, `${type} warnings: ${JSON.stringify(r.issues.messages.slice(0, 3))}`);
  }
});

// ---------- openable panels ----------

test('openable: hinged panels with sane axes, angles and hinge positions', () => {
  const expect = { sedan: ['Door_FL', 'Door_FR', 'Hood', 'Trunk'], wagon: ['Hood', 'Tailgate'], pickup: ['Door_FL', 'Hood', 'Tailgate'] };
  for (const type of VEHICLE_TYPES) for (let seed = 0; seed < 6; seed++) {
    const v = generateVehicle({ type, seed, openable: true });
    const names = v.meta.panels.map((p) => p.name);
    for (const n of expect[type] ?? []) assert.ok(names.includes(n), `${type}/${seed} missing ${n}: ${names}`);
    if (type === 'bus') assert.equal(names.length, 0);
    const json = readGLBJson(v.glb);
    for (const p of v.meta.panels) {
      assert.equal(Math.hypot(...p.axis), 1);
      const node = json.nodes.find((n) => n.name === p.name);
      assert.ok(node && node.mesh !== undefined, `${p.name} node`);
      assert.deepEqual(node.translation.map((x) => +x.toFixed(3)), p.hinge, `${p.name} pivot = hinge`);
      if (p.kind === 'door') {
        assert.equal(Math.sign(p.hinge[0]), p.name.endsWith('L') ? 1 : -1, 'left door on +X');
        assert.equal(Math.sign(p.openAngleDeg), p.name.endsWith('L') ? -1 : 1, 'swings outward');
      }
      if (p.kind === 'hood') assert.ok(p.openAngleDeg < 0, 'hood front goes up');
    }
  }
});

test('openable is opt-in and deterministic', () => {
  const plain = generateVehicle({ type: 'sedan', seed: 4 });
  assert.equal(plain.meta.panels.length, 0);
  const a = generateVehicle({ type: 'sedan', seed: 4, openable: true });
  assert.deepEqual(a.glb, generateVehicle({ type: 'sedan', seed: 4, openable: true }).glb);
  assert.ok(a.stats.triangles > plain.stats.triangles, 'interior + inner skins add triangles');
  const at = generateVehicle({ type: 'sedan', seed: 4, openable: true, materialMode: 'atlas' });
  assert.equal(at.stats.drawCalls, 5 + at.meta.panels.length, 'atlas: one draw call per panel too');
});

test('openable GLB passes the Khronos glTF validator', async (t) => {
  let validator;
  try { validator = await import('gltf-validator'); } catch { return t.skip('gltf-validator not installed (npm i)'); }
  for (const type of VEHICLE_TYPES) for (const materialMode of ['pbr', 'atlas']) {
    const v = generateVehicle({ type, seed: 'doors', openable: true, materialMode });
    const r = await validator.default.validateBytes(v.glb);
    assert.equal(r.issues.numErrors, 0, `${type}/${materialMode}: ${JSON.stringify(r.issues.messages.slice(0, 3))}`);
    assert.equal(r.issues.numWarnings, 0, `${type}/${materialMode} warnings: ${JSON.stringify(r.issues.messages.slice(0, 3))}`);
  }
});
