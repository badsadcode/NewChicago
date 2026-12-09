// Palette atlas: every named material becomes a flat-colour cell in three
// small textures (baseColor, metallicRoughness, emissive). Meshes then need
// ONE material and bake into ONE primitive each, i.e. one draw call per mesh.
//
// The layout is FIXED and identical for every vehicle, so a game can:
//   * repaint a car by rewriting the Paint cell (or tinting it in a shader),
//   * share one atlas texture across many vehicles of the same colour scheme,
//   * light up brake lights by brightening the Taillight cell in the emissive map.

import { encodePNG } from './png.js';

/** Fixed cell order. Append only, never reorder: shipped UVs depend on it. */
export const ATLAS_LAYOUT = [
  'Paint', 'Paint2', 'Roof', 'Glass', 'Trim', 'Grille', 'Chrome', 'Rubber',
  'Rim', 'Brake', 'Underbody', 'Bed', 'Plate', 'Cargo', 'Headlight', 'Taillight',
  'Indicator', 'TaxiSign', 'LightRed', 'LightBlue', 'DestSign', 'Interior',
];

export const ATLAS_COLS = 8, ATLAS_ROWS = 4, ATLAS_CELL = 8; // 64 x 32 px
const W = ATLAS_COLS * ATLAS_CELL, H = ATLAS_ROWS * ATLAS_CELL;

/** UV of the centre of a material's cell (glTF UV origin = top-left). */
export function atlasCellUV(name) {
  const i = ATLAS_LAYOUT.indexOf(name);
  if (i < 0) throw new Error(`Material "${name}" has no atlas cell. Add it to ATLAS_LAYOUT.`);
  return [((i % ATLAS_COLS) + 0.5) / ATLAS_COLS, (Math.floor(i / ATLAS_COLS) + 0.5) / ATLAS_ROWS];
}

const toSRGB8 = (x) => {
  x = Math.max(0, Math.min(1, x));
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
};

/**
 * Build the three PNGs from a material library (name -> glTF material).
 * Unused cells are magenta in the base map, so a wrong UV is obvious, not subtle.
 */
export function buildAtlas(lib) {
  const base = new Uint8Array(W * H * 4), mr = new Uint8Array(W * H * 4), em = new Uint8Array(W * H * 4);
  const fill = (buf, i, rgba) => {
    const cx = (i % ATLAS_COLS) * ATLAS_CELL, cy = Math.floor(i / ATLAS_COLS) * ATLAS_CELL;
    for (let y = cy; y < cy + ATLAS_CELL; y++) for (let x = cx; x < cx + ATLAS_CELL; x++) buf.set(rgba, (y * W + x) * 4);
  };
  for (let i = 0; i < ATLAS_COLS * ATLAS_ROWS; i++) {
    const m = lib[ATLAS_LAYOUT[i]];
    if (!m) { fill(base, i, [255, 0, 255, 255]); fill(mr, i, [255, 255, 0, 255]); fill(em, i, [0, 0, 0, 255]); continue; }
    const p = m.pbrMetallicRoughness, c = p.baseColorFactor, e = m.emissiveFactor ?? [0, 0, 0];
    fill(base, i, [toSRGB8(c[0]), toSRGB8(c[1]), toSRGB8(c[2]), 255]);
    // glTF metallicRoughness: G = roughness, B = metallic (linear). R unused (255).
    fill(mr, i, [255, Math.round(p.roughnessFactor * 255), Math.round(p.metallicFactor * 255), 255]);
    fill(em, i, [toSRGB8(e[0]), toSRGB8(e[1]), toSRGB8(e[2]), 255]);
  }
  return {
    width: W, height: H,
    baseColor: encodePNG(W, H, base),
    metallicRoughness: encodePNG(W, H, mr),
    emissive: encodePNG(W, H, em),
  };
}

/** The single glTF material that samples the atlas (texture indices 0, 1, 2). */
export function atlasMaterial() {
  return {
    name: 'VehicleAtlas',
    pbrMetallicRoughness: {
      baseColorTexture: { index: 0 },
      metallicRoughnessTexture: { index: 1 },
      metallicFactor: 1, roughnessFactor: 1,
    },
    emissiveTexture: { index: 2 },
    emissiveFactor: [1, 1, 1],
  };
}
