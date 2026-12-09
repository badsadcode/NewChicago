// Wheels are built in their own local frame: origin at the hub, axle along X,
// outer face toward +X. The right-side mesh is a true mirror (winding fixed),
// so every wheel node has identity rotation and "roll forward" is always a
// positive rotation about local +X. Engines and vehicle controllers like that.

import { MeshBuilder } from './mesh.js';

const RIM_STYLES = ['spokes', 'dish', 'mesh', 'steel', 'turbine'];
export { RIM_STYLES };

/** Rotate a point about the X axis. */
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return ([x, y, z]) => [x, c * y - s * z, s * y + c * z]; };

export function buildWheel(wheel, lod) {
  const { r, width: w, rimRatio, rimStyle, spokes = 5 } = wheel;
  const segs = [28, 18, 10][lod];
  const mb = new MeshBuilder('Wheel');
  const rimR = r * rimRatio;
  const sr = Math.min(0.045, (r - rimR) * 0.4); // sidewall roundness
  const hw = w / 2;

  // Tire (rubber): inner sidewall -> tread -> outer sidewall.
  mb.newGroup();
  mb.latheX([
    [rimR * 0.97, -hw + 0.012],
    [r - sr, -hw],
    [r - sr * 0.25, -hw + sr * 0.6],
    [r, -hw + sr * 1.2],
    [r, hw - sr * 1.2],
    [r - sr * 0.25, hw - sr * 0.6],
    [r - sr, hw],
    [rimR * 0.97, hw - 0.012],
  ], segs, 'Rubber');

  // Rim: lip, barrel, face. Depth of the face is the "dish".
  const deep = rimStyle === 'spokes' || rimStyle === 'mesh' || rimStyle === 'turbine';
  const faceX = hw - (deep ? 0.07 : 0.035);
  const hubR = rimR * (rimStyle === 'steel' ? 0.42 : 0.24);
  mb.newGroup();
  mb.latheX([
    [rimR, hw - 0.03],
    [rimR, hw - 0.006],
    [rimR * 0.94, hw],
    [rimR * 0.9, faceX + 0.01],
    [rimR * 0.86, faceX],
  ], segs, 'Rim');

  mb.newGroup();
  if (deep) {
    // Dark inner face + brake disc, spokes stand in front of it.
    mb.latheX([[rimR * 0.86, faceX], [rimR * 0.82, faceX - 0.03], [0.001, faceX - 0.03]], segs, 'Brake');
    mb.newGroup();
    mb.latheX([[hubR, faceX + 0.025], [hubR * 0.7, faceX + 0.035], [0.001, faceX + 0.036]], Math.max(8, segs / 2), 'Rim');
    const n = rimStyle === 'mesh' ? Math.max(spokes, 10) : spokes;
    const sw = rimStyle === 'mesh' ? 0.012 : rimStyle === 'turbine' ? 0.05 : Math.min(0.05, (rimR * 2.2) / n);
    const twist = rimStyle === 'turbine' ? 0.5 : rimStyle === 'mesh' ? 0.18 : 0;
    for (let i = 0; i < n; i++) {
      const spoke = new MeshBuilder();
      // A tapered spoke from hub to barrel, in the plane facing +X.
      const y0 = hubR * 0.85, y1 = rimR * 0.88;
      const x0 = faceX + 0.03, x1 = faceX + 0.005, back = faceX - 0.015;
      const t0 = sw * 0.7, t1 = sw * 0.45;
      const P = [
        [x0, y0, -t0], [x0, y0, t0], [x1, y1, t1 + twist * 0.05], [x1, y1, -t1 + twist * 0.05], // front face (+x)
        [back, y0, -t0], [back, y0, t0], [back, y1, t1 + twist * 0.05], [back, y1, -t1 + twist * 0.05],
      ];
      spoke.quad(P[0], P[3], P[2], P[1], 'Rim'); // front
      spoke.quad(P[1], P[2], P[6], P[5], 'Rim'); // +z side
      spoke.quad(P[0], P[4], P[7], P[3], 'Rim'); // -z side
      spoke.quad(P[0], P[1], P[5], P[4], 'Rim'); // hub end
      mb.merge(spoke, rotX((i / n) * Math.PI * 2));
      if (rimStyle === 'mesh' && i % 2 === 0) mb.merge(spoke, rotX((i / n) * Math.PI * 2 + Math.PI / n), {});
    }
  } else {
    // Solid face. Dish: shallow cone. Steel: flat with a raised hub cap.
    const profile = rimStyle === 'steel'
      ? [[rimR * 0.86, faceX], [rimR * 0.7, faceX - 0.01], [hubR, faceX - 0.01], [hubR * 0.95, faceX + 0.02], [hubR * 0.5, faceX + 0.03], [0.001, faceX + 0.032]]
      : [[rimR * 0.86, faceX], [rimR * 0.5, faceX + 0.012], [hubR, faceX + 0.02], [hubR * 0.8, faceX + 0.03], [0.001, faceX + 0.032]];
    mb.latheX(profile, segs, 'Rim');
    if (lod === 0) {
      // Vents/lug pockets as dark slots.
      const n = rimStyle === 'steel' ? 6 : spokes;
      for (let i = 0; i < n; i++) {
        const slot = new MeshBuilder();
        const y = (rimR * 0.86 + hubR) / 2 + 0.01, hl = (rimR * 0.86 - hubR) * 0.28, ht = rimR * 0.1;
        const x = faceX + (rimStyle === 'steel' ? -0.006 : 0.016);
        slot.quad([x, y - hl, -ht], [x, y + hl, -ht], [x, y + hl, ht], [x, y - hl, ht], 'Brake');
        mb.merge(slot, rotX(((i + 0.5) / n) * Math.PI * 2));
      }
    }
  }

  // Inner cover so you can't see through the wheel from the car side.
  mb.newGroup();
  mb.latheX([[0.001, -hw + 0.02], [rimR * 0.97, -hw + 0.012]], segs, 'Underbody');
  return mb;
}
