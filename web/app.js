// Preview app. Every vehicle shown here is loaded from the exact GLB bytes the
// generator exports, so the preview is the asset, not a lookalike.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { generateVehicle, VEHICLE_TYPES, ARCHETYPES, PAINTS, RIM_STYLES } from '../src/index.js';

const $ = (id) => document.getElementById(id);
const view = $('view');

// ---------- three.js setup ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 400);
camera.position.set(6.5, 3.2, 7.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.8, 0);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;

const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 10, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 40 });
scene.add(sun);
const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x3a3328, 0.5);
scene.add(hemi);

const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(60, 60, 0x3a3f48, 0x30343b);
grid.position.y = 0.002;
scene.add(grid);

function setNight(on) {
  scene.background = new THREE.Color(on ? 0x07080b : 0x1b1e24);
  scene.environmentIntensity = on ? 0.15 : 1;
  sun.intensity = on ? 0.15 : 2.2;
  hemi.intensity = on ? 0.08 : 0.5;
  renderer.toneMappingExposure = on ? 1.4 : 1;
  scene.traverse((o) => {
    if (o.isMesh && o.material?.emissive && o.userData.baseEmissive === undefined) o.userData.baseEmissive = o.material.emissiveIntensity;
    if (o.isMesh && o.material?.emissive) o.material.emissiveIntensity = (o.userData.baseEmissive ?? 1) * (on ? 4 : 1);
  });
}

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);

// ---------- UI ----------
for (const t of VEHICLE_TYPES) $('type').add(new Option(ARCHETYPES[t].label, t));
$('paint').add(new Option('random', ''));
for (const p of PAINTS) $('paint').add(new Option(p[0], p[0]));
$('rims').add(new Option('random', ''));
for (const r of RIM_STYLES) $('rims').add(new Option(r, r));

function refreshLiveries() {
  const cur = $('livery').value;
  $('livery').innerHTML = '';
  $('livery').add(new Option('random', ''));
  for (const l of Object.keys(ARCHETYPES[$('type').value].liveries)) $('livery').add(new Option(l, l));
  if ([...$('livery').options].some((o) => o.value === cur)) $('livery').value = cur;
}

// URL hash keeps the current vehicle shareable: #type=suv&seed=77
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('type') && VEHICLE_TYPES.includes(h.get('type'))) $('type').value = h.get('type');
  if (h.get('seed')) $('seed').value = h.get('seed');
}
readHash();
refreshLiveries();

const loader = new GLTFLoader();
let current = null; // { root, vehicle, wheels }
let parade = [];

function options() {
  return {
    type: $('type').value,
    seed: $('seed').value || '1',
    lod: +$('lod').value,
    livery: $('livery').value || undefined,
    paint: $('paint').value || undefined,
    rimStyle: $('rims').value || undefined,
    materialMode: $('mats').value,
    openable: $('openable').checked,
    colliderMeshes: true,
  };
}

function loadGLB(bytes) {
  return new Promise((res, rej) => loader.parse(bytes.slice().buffer, '', res, rej));
}

function prepare(root) {
  const wheelNodes = [], socketNodes = [];
  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    if (/^Wheel_[A-Z]+[LR]$/.test(o.name)) wheelNodes.push(o);
    if (o.name.startsWith('Socket_')) socketNodes.push(o);
  });
  for (const o of socketNodes) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0x33e0ff, depthTest: false }));
    m.renderOrder = 10;
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 0.35, 0x33e0ff, 0.08, 0.05);
    m.userData.socketMarker = true; arrow.userData.socketMarker = true;
    o.add(m, arrow);
  }
  return wheelNodes;
}

function applyToggles() {
  for (const v of [current, ...parade].filter(Boolean)) {
    v.root.traverse((o) => {
      if (o.isMesh && o.material && !o.userData.socketMarker) o.material.wireframe = $('wire').checked;
      if (o.userData.socketMarker) o.visible = $('sockets').checked;
      if (o.name === 'Colliders') o.visible = $('cols').checked;
      if (/^COL_/.test(o.name)) {
        o.traverse((m) => { if (m.isMesh) { m.material = new THREE.MeshBasicMaterial({ color: 0x33ff88, wireframe: true }); m.castShadow = false; } });
      }
    });
  }
  setNight($('night').checked);
}

function fmt(n) { return n.toLocaleString('en-US'); }

function showStats(v) {
  const m = v.meta, d = m.dimensions;
  const rows = [
    ['Vehicle', `${m.label}`], ['Livery / paint', `${m.livery} · ${m.paint}`], ['Rims', `${m.rim.style} · ${m.rim.color}`],
    ['Triangles', fmt(m.stats.triangles)], ['Materials / draw calls', `${m.stats.materials} / ${m.stats.drawCalls}`], ['File size', `${(m.stats.bytes / 1024).toFixed(0)} KB`],
    ['Length × width × height', `${d.length} × ${d.width} × ${d.height} m`], ['Wheelbase / track', `${d.wheelbase} / ${d.track} m`],
    ...(m.panels.length ? [['Openable panels', m.panels.map((p) => p.name.replace('Door_', '')).join(' · ')]] : []),
    ['Mass (suggested)', `${fmt(m.physics.massKg)} kg · ${m.physics.drivetrain}`], ['Wheels', `${m.wheels.length} · r ${m.wheels[0].radius} m`],
  ];
  $('stats').innerHTML = rows.map(([k, val]) => `<div><span>${k}</span><b>${val}</b></div>`).join('');
  const img = v.scene.images?.[0];
  $('atlas-thumb').style.display = img ? 'block' : 'none';
  if (img) {
    if ($('atlas-img').src) URL.revokeObjectURL($('atlas-img').src);
    $('atlas-img').src = URL.createObjectURL(new Blob([img.bytes], { type: 'image/png' }));
  }
}

function clearScene() {
  for (const v of [current, ...parade].filter(Boolean)) scene.remove(v.root);
  current = null; parade = [];
}

async function regenerate() {
  $('err').textContent = '';
  try {
    const opts = options();
    const vehicle = generateVehicle(opts);
    const gltf = await loadGLB(vehicle.glb);
    clearScene();
    const root = gltf.scene;
    const wheels = prepare(root);
    scene.add(root);
    current = { root, vehicle, wheels };
    showStats(vehicle);
    applyToggles();
    history.replaceState(null, '', `#type=${opts.type}&seed=${encodeURIComponent(opts.seed)}`);
    const L = vehicle.meta.dimensions.length;
    controls.target.set(0, vehicle.meta.dimensions.height * 0.42, 0);
    if (!regenerate.framed || regenerate.framedType !== opts.type) {
      const dist = Math.max(6, L * 1.45);
      camera.position.set(dist * 0.7, dist * 0.32, dist * 0.8);
      regenerate.framed = true; regenerate.framedType = opts.type;
    }
  } catch (e) {
    $('err').textContent = String(e.stack || e);
    console.error(e);
  }
}

async function showParade() {
  clearScene();
  const seedBase = $('seed').value || '1';
  let x = 0;
  const items = [];
  for (const [i, t] of VEHICLE_TYPES.entries()) {
    const vehicle = generateVehicle({ type: t, seed: `${seedBase}-${i}`, lod: +$('lod').value, materialMode: $('mats').value });
    const gltf = await loadGLB(vehicle.glb);
    const root = gltf.scene;
    const wheels = prepare(root);
    const w = Math.max(vehicle.meta.dimensions.width, 1.8);
    root.position.x = x + w / 2;
    x += w + 0.9;
    items.push({ root, vehicle, wheels });
  }
  const off = x / 2;
  for (const it of items) { it.root.position.x -= off; it.root.rotation.y = 0.0; scene.add(it.root); }
  parade = items;
  applyToggles();
  controls.target.set(0, 1.2, 0);
  camera.position.set(off * 0.55, 6.5, 16 + off * 0.5);
  $('spin').checked = false;
  $('stats').innerHTML = `<div><span>Parade</span><b>${items.length} vehicles</b></div><div><span>Total triangles</span><b>${fmt(items.reduce((s, it) => s + it.vehicle.meta.stats.triangles, 0))}</b></div>`;
  regenerate.framed = false;
}

function download(bytes, name, mime) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('openable').addEventListener('change', () => { $('open').disabled = !$('openable').checked; if (!$('openable').checked) $('open').checked = false; regenerate(); });
for (const id of ['type', 'livery', 'lod', 'paint', 'rims', 'mats']) $(id).addEventListener('change', () => { if (id === 'type') refreshLiveries(); regenerate(); });
$('seed').addEventListener('change', regenerate);
$('roll').addEventListener('click', () => { $('seed').value = String(Math.floor(Math.random() * 99999)); regenerate(); });
for (const id of ['wire', 'sockets', 'cols', 'night']) $(id).addEventListener('change', applyToggles);
$('dl-glb').addEventListener('click', () => {
  if (!current) return;
  const { meta } = current.vehicle;
  download(current.vehicle.glb, `${meta.type}_${meta.seed}_lod${meta.lod}.glb`, 'model/gltf-binary');
});
$('dl-json').addEventListener('click', () => {
  if (!current) return;
  const { meta } = current.vehicle;
  download(JSON.stringify(meta, null, 2), `${meta.type}_${meta.seed}.json`, 'application/json');
});
$('parade').addEventListener('click', showParade);
window.addEventListener('keydown', (e) => { if (e.key === 'r' && e.target.tagName !== 'INPUT') $('roll').click(); });

// ---------- loop ----------
const clock = new THREE.Clock();
let openT = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (current && $('spin').checked) current.root.rotation.y += dt * 0.35;
  if ($('roll-wheels').checked) {
    for (const v of [current, ...parade].filter(Boolean)) {
      const r = v.vehicle.meta.wheels[0].radius;
      for (const w of v.wheels) w.rotation.x += (dt * 6) / r; // 6 m/s, positive about local +X rolls forward
    }
  }
  // Openable panels: glTF extras arrive as userData.panel = { axis, openAngleDeg }.
  openT += (($('open').checked ? 1 : 0) - openT) * Math.min(1, dt * 3);
  for (const v of [current, ...parade].filter(Boolean)) {
    v.root.traverse((o) => {
      const p = o.userData.panel;
      if (p) o.quaternion.setFromAxisAngle(new THREE.Vector3(...p.axis), THREE.MathUtils.degToRad(p.openAngleDeg) * openT);
    });
  }
  controls.update();
  renderer.render(scene, camera);
});

resize();
setNight(false);
regenerate();
window.__vehiclegen = { regenerate, showParade, camera, controls, get current() { return current; } };
