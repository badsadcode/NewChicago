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
