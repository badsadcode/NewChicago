#!/usr/bin/env node
// VehicleGen CLI: batch-export game-ready vehicles as .glb (+ metadata .json).
//
//   node cli/vehiclegen.js --type sedan --seed 42
//   node cli/vehiclegen.js --type all --count 5 --lods --out ./vehicles
//   node cli/vehiclegen.js --list

import fs from 'node:fs';
import path from 'node:path';
import { generateVehicle, VEHICLE_TYPES, ARCHETYPES, PAINTS, RIM_STYLES, LIVERIES } from '../src/index.js';

const HELP = `
VehicleGen: procedural, engine-agnostic, game-ready vehicles (glTF 2.0 .glb)

Usage: vehiclegen [options]

  --type <name|all>     ${VEHICLE_TYPES.join(', ')}  (default: sedan)
  --seed <value>        seed for the first vehicle (default: random)
  --count <n>           vehicles per type (seeds continue: seed, seed+1, ...)
  --lod <0|1|2>         detail level (default 0)
  --lods                export LOD0, LOD1 and LOD2 for each vehicle
  --livery <name>       ${LIVERIES.join(', ')} (where the type allows it)
  --paint <name|#hex>   force paint colour
  --rims <style>        ${RIM_STYLES.join(', ')}
  --drive-side <l|r>    driver seat socket side (default: left)
  --colliders           also export collider boxes as mesh nodes (COL_*)
  --openable            doors, hood, trunk/tailgate as separate hinged nodes (+ interior)
  --atlas               one material + palette atlas texture: 1 draw call per mesh
  --no-detail-uvs       with --atlas: drop the TEXCOORD_1 detail UVs (smaller files)
  --atlas-png           with --atlas: also write the atlas PNGs next to the .glb
  --no-json             skip the metadata sidecar
  --out <dir>           output directory (default: ./out)
  --list                list types, paints and liveries
  -h, --help
`;

function parseArgs(argv) {
  const a = { type: 'sedan', count: 1, lod: 0, out: 'out', json: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], next = () => argv[++i];
    switch (k) {
      case '--type': a.type = next(); break;
      case '--seed': a.seed = next(); break;
      case '--count': a.count = Math.max(1, parseInt(next(), 10)); break;
      case '--lod': a.lod = parseInt(next(), 10); break;
      case '--lods': a.lods = true; break;
      case '--livery': a.livery = next(); break;
      case '--paint': a.paint = next(); break;
      case '--rims': a.rimStyle = next(); break;
      case '--drive-side': a.driveSide = next().startsWith('r') ? 'right' : 'left'; break;
      case '--colliders': a.colliderMeshes = true; break;
      case '--openable': a.openable = true; break;
      case '--atlas': a.materialMode = 'atlas'; break;
      case '--no-detail-uvs': a.detailUVs = false; break;
      case '--atlas-png': a.atlasPng = true; break;
      case '--no-json': a.json = false; break;
      case '--out': a.out = next(); break;
      case '--list': a.list = true; break;
      case '-h': case '--help': a.help = true; break;
      default: throw new Error(`Unknown option ${k}. See --help.`);
    }
  }
  return a;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) return console.log(HELP);
  if (a.list) {
    console.log('Types:');
    for (const t of VEHICLE_TYPES) console.log(`  ${t.padEnd(10)} ${ARCHETYPES[t].label.padEnd(14)} liveries: ${Object.keys(ARCHETYPES[t].liveries).join(', ')}`);
    console.log(`Paints: ${PAINTS.map((p) => p[0]).join(', ')} (or any #rrggbb)`);
    console.log(`Rims:   ${RIM_STYLES.join(', ')}`);
    return;
  }
  const types = a.type === 'all' ? VEHICLE_TYPES : a.type.split(',');
  const baseSeed = a.seed ?? String(Math.floor(Math.random() * 1e6));
  const numeric = /^-?\d+$/.test(baseSeed);
  fs.mkdirSync(a.out, { recursive: true });
  const lods = a.lods ? [0, 1, 2] : [a.lod];
  let files = 0;
  for (const type of types) {
    for (let i = 0; i < a.count; i++) {
      const seed = numeric ? String(BigInt(baseSeed) + BigInt(i)) : a.count > 1 ? `${baseSeed}-${i}` : baseSeed;
      for (const lod of lods) {
        const v = generateVehicle({ ...a, type, seed, lod });
        const base = `${type}_${seed}${a.lods ? `_LOD${lod}` : ''}`;
        fs.writeFileSync(path.join(a.out, `${base}.glb`), v.glb);
        if (a.atlasPng && v.scene.images && lod === lods[0]) {
          for (const img of v.scene.images) fs.writeFileSync(path.join(a.out, `${type}_${seed}_${img.name.replace('VehicleAtlas_', 'atlas_')}.png`), img.bytes);
        }
        if (a.json && lod === lods[0]) fs.writeFileSync(path.join(a.out, `${type}_${seed}.json`), JSON.stringify(v.meta, null, 2));
        files++;
        console.log(`${base}.glb  ${v.meta.livery}/${v.meta.paint}  ${v.stats.triangles} tris  ${v.stats.drawCalls} draws  ${(v.stats.bytes / 1024).toFixed(0)} KB`);
      }
    }
  }
  console.log(`\n${files} file(s) written to ${path.resolve(a.out)}`);
}

try { main(); } catch (e) { console.error(`vehiclegen: ${e.message}`); process.exit(1); }
