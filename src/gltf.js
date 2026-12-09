// Minimal, dependency-free glTF 2.0 binary (.glb) writer.
// Input is a tiny scene description; output is a Uint8Array.
//
// scene = {
//   name, extras,
//   materials: [{ name, pbrMetallicRoughness, emissiveFactor? }],
//   meshes:    [{ name, primitives: [{ material: index, positions, normals, uvs, indices }] }],
//   nodes:     [{ name, mesh?, translation?, rotation?, children?: [index], extras? }],
//   images?:   [{ name, mimeType, bytes: Uint8Array }],   // embedded in the BIN chunk
//   textures?: [{ source, sampler }], samplers?: [{ magFilter, minFilter, wrapS, wrapT }],
//   roots:     [index]
// }

const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126, UNSIGNED_SHORT = 5123, UNSIGNED_INT = 5125;

const pad4 = (n) => (n + 3) & ~3;

export function writeGLB(scene, { generator = 'vehiclegen' } = {}) {
  const chunks = []; // { bytes: Uint8Array, offset }
  let byteLength = 0;
  const bufferViews = [], accessors = [];

  const addView = (typed, target) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const offset = byteLength;
    chunks.push({ bytes, offset });
    byteLength = pad4(offset + bytes.byteLength);
    const view = { buffer: 0, byteOffset: offset, byteLength: bytes.byteLength };
    if (target) view.target = target;
    bufferViews.push(view);
    return bufferViews.length - 1;
  };

  const addAccessor = (typed, type, target, withBounds = false) => {
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
    const view = addView(typed, target);
    const acc = {
      bufferView: view,
      componentType: typed instanceof Float32Array ? FLOAT : typed instanceof Uint32Array ? UNSIGNED_INT : UNSIGNED_SHORT,
      count: typed.length / comps,
      type,
    };
    if (withBounds) {
      const min = new Array(comps).fill(Infinity), max = new Array(comps).fill(-Infinity);
      for (let i = 0; i < typed.length; i++) {
        const k = i % comps;
        // glTF bounds must match the stored float32 values exactly.
        if (typed[i] < min[k]) min[k] = typed[i];
        if (typed[i] > max[k]) max[k] = typed[i];
      }
      acc.min = min; acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  };

  const meshes = scene.meshes.map((m) => ({
    name: m.name,
    primitives: m.primitives.map((p) => {
      const prim = {
        attributes: {
          POSITION: addAccessor(p.positions, 'VEC3', ARRAY_BUFFER, true),
          NORMAL: addAccessor(p.normals, 'VEC3', ARRAY_BUFFER),
          TEXCOORD_0: addAccessor(p.uvs, 'VEC2', ARRAY_BUFFER),
          ...(p.uvs2 ? { TEXCOORD_1: addAccessor(p.uvs2, 'VEC2', ARRAY_BUFFER) } : {}),
        },
        indices: addAccessor(p.indices, 'SCALAR', ELEMENT_ARRAY_BUFFER, true),
        mode: 4,
      };
      if (p.material !== undefined && p.material !== null) prim.material = p.material;
      return prim;
    }),
  }));

  const images = (scene.images ?? []).map((img) => ({ name: img.name, mimeType: img.mimeType, bufferView: addView(img.bytes) }));

  const nodes = scene.nodes.map((n) => {
    const out = { name: n.name };
    if (n.mesh !== undefined) out.mesh = n.mesh;
    if (n.translation && n.translation.some((v) => v !== 0)) out.translation = n.translation.map(roundF);
    if (n.rotation) out.rotation = n.rotation;
    if (n.children?.length) out.children = n.children;
    if (n.extras) out.extras = n.extras;
    return out;
  });

  const json = {
    asset: { version: '2.0', generator },
    scene: 0,
    scenes: [{ name: scene.name, nodes: scene.roots }],
    nodes,
    meshes,
    materials: scene.materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
  };
  if (images.length) {
    json.images = images;
    json.textures = scene.textures;
    json.samplers = scene.samplers;
  }
  if (scene.extras) json.scenes[0].extras = scene.extras;

  // Assemble: header(12) + JSON chunk(8 + n) + BIN chunk(8 + m)
  const enc = new TextEncoder();
  let jsonBytes = enc.encode(JSON.stringify(json));
  const jsonLen = pad4(jsonBytes.length);
  const binLen = pad4(byteLength);
  const total = 12 + 8 + jsonLen + 8 + binLen;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonBytes, 20);
  for (let i = jsonBytes.length; i < jsonLen; i++) out[20 + i] = 0x20; // pad with spaces
  const binStart = 20 + jsonLen;
  dv.setUint32(binStart, binLen, true);
  dv.setUint32(binStart + 4, 0x004e4942, true); // 'BIN'
  for (const c of chunks) out.set(c.bytes, binStart + 8 + c.offset);
  return out;
}

const roundF = (v) => Math.round(v * 1e6) / 1e6;
