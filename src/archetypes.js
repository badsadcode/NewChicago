// Vehicle archetypes. Each one turns a seeded RNG into a fully numeric "spec":
// real-world dimensions in meters plus silhouette keys. Geometry code never
// rolls dice; everything random happens here (and in livery.js).
//
// Frame: meters, +Y up, +Z forward (glTF convention), +X = vehicle's left.
// Origin on the ground, midway between the front and rear axle.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Sample the dimensions every vehicle has. */
function common(rng, d) {
  const wheelbase = rng.pick(d.wheelbase);
  const fo = rng.pick(d.frontOverhang);
  const ro = rng.pick(d.rearOverhang);
  const W = rng.pick(d.width);
  const r = rng.pick(d.wheelRadius);
  const tw = rng.pick(d.tireWidth);
  const gc = rng.pick(d.groundClearance);
  const zFA = wheelbase / 2, zRA = -wheelbase / 2;
  const zFront = zFA + fo, zRear = zRA - ro;
  const wheelInset = tw / 2 + rng.range(0.02, 0.045);
  const track = W - 2 * wheelInset;
  const archGap = rng.range(0.035, 0.06);
  return {
    wheelbase, W, L: zFront - zRear, zFront, zRear, zFA, zRA, gc, track,
    wheel: { r, width: tw, rimRatio: rng.pick(d.rimRatio ?? [0.6, 0.7]) },
    archR: r + archGap,
    belt: rng.pick(d.belt),
    roof: rng.pick(d.roof),
  };
}

/** Defaults for the lower body; archetypes override bits. */
function lowerDefaults(rng, c, extra = {}) {
  return {
    zStart: c.zRear, zEnd: c.zFront,
    cornerF: rng.range(0.3, 0.45), cornerR: rng.range(0.22, 0.38), cornerPow: rng.range(2.0, 2.6),
    liftF: rng.range(0.08, 0.14), liftR: rng.range(0.06, 0.12),
    rockerInset: rng.range(0.025, 0.05),
    shoulder: rng.range(0.03, 0.06), shoulderR: rng.range(0.04, 0.07),
    crown: rng.range(0.015, 0.035), flare: 0, cladding: false,
    ...extra,
  };
}

function cabinDefaults(rng, extra = {}) {
  return {
    sideInset: rng.range(0.0, 0.03),
    tumble: rng.range(0.16, 0.26),
    crown: rng.range(0.02, 0.04),
    sunroof: null,
    pillars: [],
    pillarMat: rng.chance(0.5) ? 'Trim' : 'Paint',
    frontCapGlass: false, rearCapGlass: false,
    glassTop: [],
    ...extra,
  };
}

function axles(c) {
  return [{ z: c.zFA, steer: true, name: 'F' }, { z: c.zRA, steer: false, name: 'R' }];
}

/** Evenly spaced pillars between z0 and z1 (exclusive), roughly every `spacing` meters. */
function spacedPillars(z0, z1, spacing, w) {
  const n = Math.max(0, Math.round((z1 - z0) / spacing) - 1);
  return Array.from({ length: n }, (_, i) => ({ z: z0 + ((i + 1) * (z1 - z0)) / (n + 1), w }));
}

/** Passenger car with a separate greenhouse: sedan / coupe / muscle / sports / hatch / wagon / suv. */
function car(rng, d, style) {
  const c = common(rng, d);
  const hoodNose = rng.pick(d.hoodNose);
  const deck = c.belt + rng.range(0.0, 0.05);
  const zA0 = c.zFA - rng.pick(d.aBehindAxle); // windshield base
  const ws = rng.pick(d.windshieldRun);
  const zA1 = zA0 - ws; // roof front
  let zC0, zC1, rearTop, cabinKeys, lowerKeys, sideGlass, rearCapGlass = false;

  const front = [[zA0, c.belt], [c.zFront - 0.28, hoodNose + 0.02], [c.zFront, hoodNose - 0.02]];

  if (style === 'notch' || style === 'fast') {
    const roofLen = rng.pick(d.roofLen);
    zC1 = zA1 - roofLen;
    const rg = rng.pick(d.rearGlassRun);
    zC0 = Math.max(zC1 - rg, c.zRear + rng.pick(d.deckMin ?? [0.3, 0.45]));
    cabinKeys = [[zC0, deck], [zC1, c.roof], [(zC1 + zA1) / 2, c.roof + 0.012], [zA1, c.roof], [zA0, c.belt]];
    lowerKeys = [[c.zRear, deck - 0.05], [c.zRear + 0.14, deck], [zC0, deck], ...front];
    sideGlass = [zC1 - (style === 'fast' ? 0.25 : 0.12), zA0];
  } else { // long roof: hatch / wagon / suv
    zC0 = c.zRear + rng.range(0.04, 0.1);
    rearTop = style === 'hatch' ? c.belt + (c.roof - c.belt) * rng.range(0.25, 0.45) : c.roof - rng.range(0.05, 0.1);
    const rg = style === 'hatch' ? rng.range(0.3, 0.5) : rng.range(0.12, 0.22);
    zC1 = zC0 + rg;
    cabinKeys = [[zC0, rearTop], [zC1, c.roof], [(zC1 + zA1) / 2, c.roof + 0.01], [zA1, c.roof], [zA0, c.belt]];
    lowerKeys = [[c.zRear, c.belt - 0.04], [c.zRear + 0.1, c.belt], ...front];
    sideGlass = [zC1 + (style === 'hatch' ? 0.05 : 0.18), zA0];
    rearCapGlass = style !== 'hatch';
  }

  // Pillars: B always; C/D for long roofs.
  const pillarW = rng.range(0.07, 0.11);
  const pillars = [];
  const doors = d.doors ?? 4;
  if (doors === 4) pillars.push({ z: zA1 - (zA1 - zC1) * rng.range(0.42, 0.52), w: pillarW });
  else pillars.push({ z: zA1 - (zA1 - zC1) * rng.range(0.7, 0.8), w: pillarW });
  if (style === 'wagon' || style === 'suv') pillars.push({ z: zC1 + (pillars[0].z - zC1) * rng.range(0.35, 0.5), w: pillarW * 1.2 });

  const glassTop = [[zA1, zA0]];
  if (style === 'notch' || style === 'fast' || style === 'hatch') glassTop.push([zC0, zC1]);

  const roofLen = zA1 - zC1;
  const sunroof = rng.chance(d.sunroofChance ?? 0.25) && roofLen > 0.9
    ? [zA1 - 0.15 - rng.range(0.45, 0.7), zA1 - 0.15] : null;

  return {
    ...c,
    style,
    axles: axles(c),
    lower: lowerDefaults(rng, c, { topKeys: lowerKeys, ...(d.lower ? d.lower(rng) : {}) }),
    cabin: cabinDefaults(rng, {
      topKeys: cabinKeys, pillars, sideGlass, glassTop, sunroof, rearCapGlass,
      zA0, zA1, zC0, zC1, ...(d.cabin ? d.cabin(rng) : {}),
    }),
    doors,
  };
}

export const ARCHETYPES = {
  sedan: {
    label: 'Sedan', massKg: [1350, 1650],
    dims: {
      wheelbase: [2.65, 2.9], frontOverhang: [0.85, 1.0], rearOverhang: [0.95, 1.12], width: [1.76, 1.87],
      wheelRadius: [0.31, 0.335], tireWidth: [0.2, 0.23], groundClearance: [0.13, 0.16],
      belt: [0.92, 0.99], roof: [1.4, 1.48], hoodNose: [0.72, 0.8],
      aBehindAxle: [0.4, 0.6], windshieldRun: [0.68, 0.85], roofLen: [0.95, 1.2], rearGlassRun: [0.45, 0.62],
    },
    build: (rng, d) => car(rng, d, 'notch'),
    details: { headlight: ['rect', 'slim'], bumper: 0.85, spoiler: 0.08, exhaust: [1, 2], rims: ['spokes', 'dish', 'mesh'] },
    liveries: { civilian: 0.84, taxi: 0.08, police: 0.08 },
  },
  coupe: {
    label: 'Coupe', massKg: [1300, 1550],
    dims: {
      wheelbase: [2.6, 2.75], frontOverhang: [0.88, 1.0], rearOverhang: [0.9, 1.05], width: [1.78, 1.88],
      wheelRadius: [0.32, 0.34], tireWidth: [0.22, 0.25], groundClearance: [0.12, 0.14],
      belt: [0.88, 0.95], roof: [1.32, 1.4], hoodNose: [0.7, 0.76],
      aBehindAxle: [0.45, 0.65], windshieldRun: [0.8, 0.95], roofLen: [0.7, 0.9], rearGlassRun: [0.6, 0.8],
      rimRatio: [0.65, 0.72], doors: 2,
    },
    build: (rng, d) => car(rng, d, 'notch'),
    details: { headlight: ['slim', 'rect'], bumper: 0.95, spoiler: 0.25, exhaust: [2, 2], rims: ['spokes', 'mesh'] },
    liveries: { civilian: 1 },
  },
  hatchback: {
    label: 'Hatchback', massKg: [1050, 1300],
    dims: {
      wheelbase: [2.45, 2.62], frontOverhang: [0.75, 0.88], rearOverhang: [0.55, 0.72], width: [1.7, 1.8],
      wheelRadius: [0.29, 0.315], tireWidth: [0.18, 0.21], groundClearance: [0.13, 0.16],
      belt: [0.92, 1.0], roof: [1.43, 1.52], hoodNose: [0.72, 0.8],
      aBehindAxle: [0.3, 0.5], windshieldRun: [0.7, 0.85],
    },
    build: (rng, d) => car(rng, d, 'hatch'),
    details: { headlight: ['rect', 'round'], bumper: 0.8, spoiler: 0.15, exhaust: [1, 1], rims: ['steel', 'dish', 'spokes'] },
    liveries: { civilian: 0.92, taxi: 0.08 },
  },
  wagon: {
    label: 'Station Wagon', massKg: [1450, 1750],
    dims: {
      wheelbase: [2.7, 2.9], frontOverhang: [0.85, 0.98], rearOverhang: [0.95, 1.1], width: [1.78, 1.86],
      wheelRadius: [0.31, 0.335], tireWidth: [0.2, 0.23], groundClearance: [0.13, 0.16],
      belt: [0.93, 1.0], roof: [1.44, 1.52], hoodNose: [0.72, 0.8],
      aBehindAxle: [0.4, 0.58], windshieldRun: [0.68, 0.82],
    },
    build: (rng, d) => car(rng, d, 'wagon'),
    details: { headlight: ['rect'], bumper: 0.6, spoiler: 0, roofRack: 0.5, exhaust: [1, 1], rims: ['dish', 'steel', 'spokes'] },
    liveries: { civilian: 0.9, taxi: 0.1 },
  },
  suv: {
    label: 'SUV', massKg: [1850, 2400],
    dims: {
      wheelbase: [2.7, 2.95], frontOverhang: [0.85, 1.0], rearOverhang: [0.85, 1.05], width: [1.86, 1.98],
      wheelRadius: [0.36, 0.4], tireWidth: [0.24, 0.27], groundClearance: [0.2, 0.25],
      belt: [1.08, 1.18], roof: [1.7, 1.84], hoodNose: [0.95, 1.04],
      aBehindAxle: [0.35, 0.55], windshieldRun: [0.6, 0.75], rimRatio: [0.58, 0.68],
      lower: (rng) => ({ cladding: rng.chance(0.75), flare: rng.range(0.015, 0.04), cornerF: rng.range(0.25, 0.38) }),
    },
    build: (rng, d) => car(rng, d, 'suv'),
    details: { headlight: ['rect', 'slim'], bumper: 0.35, spoiler: 0, roofRack: 0.6, exhaust: [1, 2], rims: ['spokes', 'dish', 'steel'] },
    liveries: { civilian: 0.88, police: 0.12 },
  },
  sports: {
    label: 'Sports Car', massKg: [1250, 1500],
    dims: {
      wheelbase: [2.4, 2.62], frontOverhang: [0.92, 1.05], rearOverhang: [0.82, 0.95], width: [1.88, 1.98],
      wheelRadius: [0.32, 0.345], tireWidth: [0.25, 0.29], groundClearance: [0.1, 0.12],
      belt: [0.78, 0.85], roof: [1.14, 1.24], hoodNose: [0.58, 0.66],
      aBehindAxle: [0.05, 0.3], windshieldRun: [0.85, 1.05], roofLen: [0.5, 0.72], rearGlassRun: [0.95, 1.25],
      deckMin: [0.25, 0.35], rimRatio: [0.68, 0.76], doors: 2, sunroofChance: 0,
      lower: (rng) => ({ flare: rng.range(0.03, 0.055), cornerF: rng.range(0.35, 0.5), liftF: rng.range(0.06, 0.1) }),
      cabin: (rng) => ({ tumble: rng.range(0.28, 0.38), pillarMat: 'Trim' }),
    },
    build: (rng, d) => car(rng, d, 'fast'),
    details: { headlight: ['slim'], grille: ['lower', 'band'], bumper: 1, spoiler: 0.6, exhaust: [2, 4], rims: ['spokes', 'mesh'] },
    liveries: { civilian: 1 },
  },
  muscle: {
    label: 'Muscle Car', massKg: [1500, 1750],
    dims: {
      wheelbase: [2.7, 2.88], frontOverhang: [0.95, 1.1], rearOverhang: [1.0, 1.15], width: [1.85, 1.95],
      wheelRadius: [0.33, 0.35], tireWidth: [0.24, 0.28], groundClearance: [0.12, 0.14],
      belt: [0.84, 0.9], roof: [1.27, 1.35], hoodNose: [0.76, 0.82],
      aBehindAxle: [0.8, 1.0], windshieldRun: [0.72, 0.88], roofLen: [0.8, 1.0], rearGlassRun: [0.6, 0.8],
      doors: 2, sunroofChance: 0,
      lower: (rng) => ({ flare: rng.range(0.01, 0.03), cornerF: rng.range(0.12, 0.22), cornerR: rng.range(0.12, 0.2), cornerPow: 3 }),
    },
    build: (rng, d) => car(rng, d, 'notch'),
    details: { headlight: ['round', 'rect'], grille: ['tall', 'band'], bumper: 0.2, spoiler: 0.45, scoop: 0.6, exhaust: [2, 2], rims: ['steel', 'spokes'] },
    liveries: { civilian: 1 },
  },
  pickup: {
    label: 'Pickup Truck', massKg: [2000, 2600],
    dims: {
      wheelbase: [3.2, 3.6], frontOverhang: [0.9, 1.05], rearOverhang: [1.15, 1.35], width: [1.95, 2.05],
      wheelRadius: [0.38, 0.42], tireWidth: [0.25, 0.28], groundClearance: [0.22, 0.27],
      belt: [1.15, 1.25], roof: [1.85, 1.95], hoodNose: [1.05, 1.14], rimRatio: [0.55, 0.65],
    },
    build(rng, d) {
      const c = common(rng, d);
      const hoodNose = rng.pick(d.hoodNose);
      const zA0 = c.zFA - rng.range(0.45, 0.6);
      const ws = rng.range(0.6, 0.72);
      const zA1 = zA0 - ws;
      const crew = rng.chance(0.6);
      const zCab = zA1 - (crew ? rng.range(1.35, 1.6) : rng.range(0.7, 0.85)) - 0.05;
      const floor = Math.max(2 * c.wheel.r + 0.1, c.belt - 0.5);
      const bedZ1 = zCab - 0.04;
      const pillars = crew ? [{ z: zA1 - (zA1 - zCab) * 0.47, w: 0.1 }] : [];
      return {
        ...c, style: 'pickup', axles: axles(c), doors: crew ? 4 : 2,
        lower: lowerDefaults(rng, c, {
          topKeys: [[c.zRear, floor], [bedZ1 - 0.01, floor], [bedZ1, c.belt], [zA0, c.belt], [c.zFront - 0.15, hoodNose + 0.02], [c.zFront, hoodNose - 0.03]],
          cornerF: rng.range(0.15, 0.25), cornerR: rng.range(0.06, 0.1), cornerPow: 3,
          flare: rng.range(0.02, 0.045), cladding: rng.chance(0.4),
        }),
        bed: { z0: c.zRear, z1: bedZ1, floor, wallTop: c.belt },
        cabin: cabinDefaults(rng, {
          topKeys: [[zCab, c.roof - 0.04], [zCab + 0.06, c.roof], [zA1, c.roof], [zA0, c.belt]],
          pillars, sideGlass: [zCab + 0.12, zA0], glassTop: [[zA1, zA0]], rearCapGlass: true,
          zA0, zA1, zC0: zCab, zC1: zCab + 0.06, tumble: rng.range(0.1, 0.16), pillarMat: 'Trim',
        }),
      };
    },
    details: { headlight: ['rect', 'round'], grille: ['tall'], bumper: 0.1, chromeBumper: 0.5, exhaust: [1, 1], rims: ['steel', 'dish', 'spokes'] },
    liveries: { civilian: 1 },
  },
  van: {
    label: 'Van', massKg: [1900, 2500],
    dims: {
      wheelbase: [3.0, 3.4], frontOverhang: [0.75, 0.92], rearOverhang: [0.8, 1.0], width: [1.92, 2.02],
      wheelRadius: [0.33, 0.36], tireWidth: [0.21, 0.24], groundClearance: [0.17, 0.2],
      belt: [0.96, 1.05], roof: [1.95, 2.3], hoodNose: [0.9, 1.0], rimRatio: [0.55, 0.62],
    },
    build(rng, d) {
      const c = common(rng, d);
      if (rng.chance(0.3)) c.roof += rng.range(0.25, 0.4); // high-roof
      const hoodNose = rng.pick(d.hoodNose);
      const zA0 = c.zFront - rng.range(0.7, 0.95);
      const ws = rng.range(0.55, 0.75);
      const zA1 = zA0 - ws;
      const zC0 = c.zRear + 0.03, zC1 = zC0 + 0.1;
      const cargo = rng.chance(0.5);
      const glassEnd = cargo ? zA1 - rng.range(0.7, 0.9) : zC1 + 0.2;
      const pillars = cargo ? [] : spacedPillars(glassEnd, zA1 - 0.85, 0.95, 0.12);
      if (!cargo) pillars.push({ z: zA1 - 0.85, w: 0.12 });
      return {
        ...c, style: 'van', axles: axles(c), doors: 4, cargo,
        lower: lowerDefaults(rng, c, {
          topKeys: [[c.zRear, c.belt - 0.03], [c.zRear + 0.08, c.belt], [zA0, c.belt], [c.zFront - 0.18, hoodNose + 0.03], [c.zFront, hoodNose - 0.04]],
          cornerF: rng.range(0.3, 0.42), cornerR: rng.range(0.1, 0.18), cladding: rng.chance(0.5),
        }),
        cabin: cabinDefaults(rng, {
          topKeys: [[zC0, c.roof - 0.06], [zC1, c.roof], [zA1, c.roof], [zA0, c.belt]],
          pillars, sideGlass: [glassEnd, zA0], glassTop: [[zA1, zA0]], rearCapGlass: true,
          zA0, zA1, zC0, zC1, tumble: rng.range(0.05, 0.1), pillarMat: 'Trim',
        }),
      };
    },
    details: { headlight: ['rect'], bumper: 0.2, exhaust: [1, 1], rims: ['steel', 'dish'] },
    liveries: { civilian: 0.85, taxi: 0.15 },
  },
  boxtruck: {
    label: 'Box Truck', massKg: [5000, 7500],
    dims: {
      wheelbase: [3.7, 4.4], frontOverhang: [1.0, 1.15], rearOverhang: [1.6, 2.1], width: [2.1, 2.18],
      wheelRadius: [0.45, 0.5], tireWidth: [0.26, 0.3], groundClearance: [0.26, 0.3],
      belt: [1.4, 1.52], roof: [2.4, 2.6], hoodNose: [1.2, 1.32], rimRatio: [0.55, 0.6],
    },
    build(rng, d) {
      const c = common(rng, d);
      const hoodNose = rng.pick(d.hoodNose);
      const zA0 = c.zFront - rng.range(0.65, 0.9);
      const ws = rng.range(0.35, 0.5);
      const zA1 = zA0 - ws;
      const zCab = zA1 - rng.range(1.0, 1.25);
      const boxW = c.W + rng.range(0.15, 0.3);
      const floor = 2 * c.wheel.r + rng.range(0.15, 0.25);
      return {
        ...c, style: 'truck', axles: axles(c), doors: 2,
        lower: lowerDefaults(rng, c, {
          zStart: zCab,
          topKeys: [[zCab, c.belt], [zA0, c.belt], [c.zFront - 0.15, hoodNose + 0.02], [c.zFront, hoodNose - 0.04]],
          cornerF: rng.range(0.2, 0.3), cornerR: 0.03, liftR: 0, cornerPow: 2.5,
        }),
        cabin: cabinDefaults(rng, {
          topKeys: [[zCab, c.roof - 0.05], [zCab + 0.08, c.roof], [zA1, c.roof], [zA0, c.belt]],
          pillars: [], sideGlass: [zCab + 0.3, zA0], glassTop: [[zA1, zA0]], rearCapGlass: false,
          zA0, zA1, zC0: zCab, zC1: zCab + 0.08, tumble: 0.06, pillarMat: 'Trim',
        }),
        cargoBox: { z0: c.zRear, z1: zCab - rng.range(0.08, 0.15), y0: floor, y1: rng.range(3.2, 3.6), halfW: boxW / 2 },
        frame: { z0: c.zRear + 0.05, z1: zCab + 0.2, y0: c.gc + 0.15, y1: floor, halfW: c.track / 2 - c.wheel.width / 2 - 0.12 },
      };
    },
    details: { headlight: ['rect', 'round'], grille: ['tall'], bumper: 0, chromeBumper: 0.5, exhaust: [1, 1], rims: ['steel'] },
    liveries: { civilian: 1 },
  },
  bus: {
    label: 'City Bus', massKg: [11000, 13500],
    dims: {
      wheelbase: [5.6, 6.2], frontOverhang: [2.4, 2.7], rearOverhang: [3.0, 3.4], width: [2.5, 2.55],
      wheelRadius: [0.5, 0.52], tireWidth: [0.29, 0.31], groundClearance: [0.28, 0.32],
      belt: [1.15, 1.28], roof: [3.0, 3.15], hoodNose: [1.15, 1.28], rimRatio: [0.55, 0.6],
    },
    build(rng, d) {
      const c = common(rng, d);
      const zC0 = c.zRear + 0.02, zA0 = c.zFront - 0.02;
      const pillars = spacedPillars(zC0 + 0.6, zA0 - 0.9, rng.range(1.15, 1.4), 0.12);
      pillars.push({ z: zC0 + 0.6, w: 0.12 }, { z: zA0 - 0.9, w: 0.12 });
      return {
        ...c, style: 'bus', axles: axles(c), doors: 2,
        lower: lowerDefaults(rng, c, {
          topKeys: [[c.zRear, c.belt], [c.zFront, c.belt]],
          cornerF: rng.range(0.18, 0.26), cornerR: rng.range(0.12, 0.2), cornerPow: 3,
          liftF: 0.05, liftR: 0.05, crown: 0.01,
        }),
        cabin: cabinDefaults(rng, {
          topKeys: [[zC0, c.roof - 0.12], [zC0 + 0.3, c.roof], [zA0 - 0.35, c.roof], [zA0, c.roof - 0.15]],
          pillars, sideGlass: [zC0 + 0.4, zA0 - 0.2], glassTop: [], frontCapGlass: true, rearCapGlass: true,
          zA0, zA1: zA0 - 0.35, zC0, zC1: zC0 + 0.3, tumble: 0.03, sideInset: 0, pillarMat: 'Trim', crown: 0.03,
        }),
      };
    },
    details: { headlight: ['rect'], grille: ['none'], bumper: 1, exhaust: [1, 1], rims: ['steel'], destSign: 1 },
    liveries: { civilian: 1 },
  },
};

export const VEHICLE_TYPES = Object.keys(ARCHETYPES);

/** Spec = the archetype's numbers + a sanity pass so nothing self-intersects. */
export function buildSpec(type, rng) {
  const a = ARCHETYPES[type];
  if (!a) throw new Error(`Unknown vehicle type "${type}". Try one of: ${VEHICLE_TYPES.join(', ')}`);
  const s = a.build(rng.fork('shape'), a.dims);
  s.type = type;
  s.label = a.label;
  // Hood/deck must clear the wheel arches.
  const archTop = s.wheel.r + s.archR + 0.06;
  for (const k of s.lower.topKeys) if (k[1] < archTop && !(s.bed && k[0] < s.bed.z1)) k[1] = Math.max(k[1], archTop);
  s.belt = Math.max(s.belt, archTop);
  s.lower.cornerF = clamp(s.lower.cornerF, 0.02, s.W / 2 - 0.2);
  s.lower.cornerR = clamp(s.lower.cornerR, 0.02, s.W / 2 - 0.2);
  // mass scales with bounding volume within the archetype's range
  const mr = rng.fork('mass');
  s.massKg = Math.round(mr.pick(a.massKg) / 10) * 10;
  return s;
}
