// Paint, liveries and PBR material definitions.
// Colours are linear-space RGB (what glTF baseColorFactor expects).

const srgb = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return c;
};

/** Real-world-ish paint popularity. [name, hex, weight, metallic] */
export const PAINTS = [
  ['white', '#e9ebec', 22, 0.0], ['pearl', '#f2efe6', 4, 0.4], ['black', '#0d0e10', 18, 0.5],
  ['graphite', '#3a3d42', 9, 0.6], ['grey', '#6b6f75', 7, 0.5], ['silver', '#a8acb1', 14, 0.8],
  ['navy', '#16264d', 4, 0.6], ['blue', '#1f4fa3', 5, 0.6], ['skyblue', '#5c8fc7', 1.5, 0.4],
  ['red', '#a3131a', 6, 0.4], ['maroon', '#5a0f17', 2, 0.6], ['green', '#1f4a2c', 2, 0.5],
  ['teal', '#1b6b6b', 1, 0.5], ['beige', '#b9a682', 2, 0.3], ['brown', '#4c3322', 1.5, 0.5],
  ['orange', '#d6561a', 1.5, 0.2], ['yellow', '#e2b419', 1.5, 0.1], ['purple', '#4b2a6b', 0.8, 0.6],
  ['lime', '#7cb526', 0.5, 0.2],
];
const SPORTY = ['red', 'yellow', 'orange', 'blue', 'black', 'white', 'lime', 'purple', 'silver', 'graphite'];
const BUS = [['#d9a21b', 'white'], ['#1d5fa8', 'white'], ['#b8151f', 'silver'], ['#2a7a3e', 'white'], ['#e9ebec', 'blue']];

const RIM_COLORS = [['silver', '#b8bcc2', 0.95, 0.3, 6], ['black', '#141416', 0.4, 0.5, 3], ['gunmetal', '#3d4147', 0.9, 0.35, 2], ['bronze', '#7a5a2e', 0.9, 0.35, 0.7], ['white', '#dcdcdc', 0.1, 0.4, 0.5], ['chrome', '#e4e6ea', 1.0, 0.08, 1]];

export function paintByName(name) {
  const p = PAINTS.find((x) => x[0] === name);
  if (p) return { name: p[0], color: srgb(p[1]), metallic: p[3] };
  if (/^#?[0-9a-f]{6}$/i.test(name)) return { name, color: srgb(name), metallic: 0.4 };
  throw new Error(`Unknown paint "${name}". Use a name (${PAINTS.map((x) => x[0]).join(', ')}) or a hex colour.`);
}

function pickPaint(rng, type) {
  if (type === 'sports' || type === 'muscle') return paintByName(rng.choice(SPORTY));
  if (type === 'boxtruck') return paintByName(rng.weighted([['white', 6], ['red', 1], ['blue', 1], ['silver', 1], ['black', 1]]));
  return paintByName(rng.weighted(PAINTS.map((p) => [p[0], p[2]])));
}

/**
 * Decide the livery and colours. opts.livery / opts.paint override the dice.
 * Returns { kind, paint, paint2, roof, rim, taxiSign, lightBar, twoTone }.
 */
export function resolveLivery(spec, archetype, rng, opts = {}) {
  const kind = opts.livery ?? rng.weighted(Object.entries(archetype.liveries));
  if (!archetype.liveries[kind] && kind !== 'civilian') throw new Error(`Livery "${kind}" is not available for ${spec.type}. Options: ${Object.keys(archetype.liveries).join(', ')}`);
  let paint, paint2 = null, roof = null, taxiSign = false, lightBar = false;
  if (kind === 'taxi') {
    paint = paintByName(rng.choice(['#e8b10d', '#f0c20f', '#e09c0c']));
    taxiSign = true;
  } else if (kind === 'police') {
    paint = paintByName('black');
    paint2 = paintByName('white');
    roof = paintByName('white');
    lightBar = true;
  } else if (spec.type === 'bus') {
    const [main, second] = rng.choice(BUS);
    paint = paintByName(main);
    paint2 = paintByName(second);
  } else {
    paint = pickPaint(rng, spec.type);
    if (rng.chance(spec.type === 'muscle' || spec.type === 'pickup' ? 0.15 : 0.06)) roof = paintByName(rng.choice(['black', 'white', 'silver']));
  }
  if (opts.paint) paint = paintByName(opts.paint);
  if (opts.paint2) paint2 = paintByName(opts.paint2);
  const rimW = RIM_COLORS.map((r) => [r, r[4]]);
  const rc = rng.weighted(rimW);
  return {
    kind, paint, paint2, roof, taxiSign, lightBar,
    rim: { name: rc[0], color: srgb(rc[1]), metallic: rc[2], roughness: rc[3] },
  };
}

/** Name -> glTF material. Only materials actually used get exported. */
export function materialLibrary(livery, spec) {
  const pbr = (name, color, metallic, roughness, extra = {}) => ({
    name,
    pbrMetallicRoughness: { baseColorFactor: [...color, 1], metallicFactor: metallic, roughnessFactor: roughness },
    ...extra,
  });
  const emissive = (name, base, glow) => pbr(name, base, 0, 0.35, { emissiveFactor: glow });
  const p = livery.paint, p2 = livery.paint2 ?? livery.paint, roof = livery.roof ?? livery.paint;
  const paintRough = (m) => 0.38 - m * 0.12;
  return {
    Paint: pbr('Paint', p.color, p.metallic, paintRough(p.metallic)),
    Paint2: pbr('Paint2', p2.color, p2.metallic, paintRough(p2.metallic)),
    Roof: pbr('Roof', roof.color, roof.metallic, paintRough(roof.metallic)),
    Glass: pbr('Glass', srgb('#1b232b'), 0.2, 0.06),
    Trim: pbr('Trim', srgb('#18191b'), 0.0, 0.6),
    Grille: pbr('Grille', srgb('#0b0b0c'), 0.0, 0.75),
    Chrome: pbr('Chrome', srgb('#d9dce1'), 1.0, 0.12),
    Rubber: pbr('Rubber', srgb('#1a1a1a'), 0.0, 0.92),
    Rim: pbr('Rim', livery.rim.color, livery.rim.metallic, livery.rim.roughness),
    Brake: pbr('Brake', srgb('#2b2c2f'), 0.7, 0.45),
    Underbody: pbr('Underbody', srgb('#0e0e0f'), 0.0, 0.95),
    Bed: pbr('Bed', srgb('#202124'), 0.0, 0.85),
    Interior: pbr('Interior', srgb('#2a2b2e'), 0.0, 0.85),
    Plate: pbr('Plate', srgb('#e8e6dc'), 0.0, 0.5),
    Cargo: pbr('Cargo', srgb(spec.type === 'boxtruck' ? '#eceeee' : '#ffffff'), 0.1, 0.55),
    Headlight: emissive('Headlight', srgb('#f4f4f0'), [1.0, 0.97, 0.88]),
    Taillight: emissive('Taillight', srgb('#8a0d10'), [0.75, 0.02, 0.01]),
    Indicator: emissive('Indicator', srgb('#d97a0c'), [0.6, 0.25, 0.0]),
    TaxiSign: emissive('TaxiSign', srgb('#f6efc8'), [1.0, 0.9, 0.45]),
    LightRed: emissive('LightRed', srgb('#c0141b'), [1.0, 0.04, 0.04]),
    LightBlue: emissive('LightBlue', srgb('#1440c0'), [0.05, 0.2, 1.0]),
    DestSign: emissive('DestSign', srgb('#2a1a05'), [1.0, 0.55, 0.05]),
  };
}

/** Materials that are visually identical get merged to save draw calls. */
export function materialAliases(livery) {
  const a = {};
  if (!livery.paint2) a.Paint2 = 'Paint';
  if (!livery.roof) a.Roof = 'Paint';
  return a;
}
