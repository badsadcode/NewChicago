# VehicleGen 🚗

*Bad Ideas Works · where bad ideas receive suspiciously serious engineering.*

Procedural, **game-ready**, **engine-agnostic** 3D vehicle generator. One seed in, one
glTF 2.0 `.glb` out, ready for Unity, Unreal, Godot, Blender, three.js, Babylon, or anything
else that reads glTF. Pure JavaScript and zero runtime dependencies: the same code runs in Node (CLI/batch)
and in the browser (live preview).

![front lineup](docs/lineup-front.png)
![rear lineup](docs/lineup-rear.png)

## Quick start

```bash
node cli/vehiclegen.js --type all --count 3 --lods --out ./vehicles
```

```bash
node cli/serve.js
```
then open <http://localhost:8080/web/> for the live preview: seeds, liveries, paints, rims,
LODs, wireframe, sockets, colliders, night mode, "drive" mode, a traffic parade and GLB download.
The preview loads the *exported GLB bytes*, so what you see is exactly what your engine gets.

```js
import { generateVehicle } from './src/index.js';
const v = generateVehicle({ type: 'pickup', seed: 42, lod: 0, livery: 'civilian' });
fs.writeFileSync('pickup.glb', v.glb);                     // Uint8Array
fs.writeFileSync('pickup.json', JSON.stringify(v.meta, null, 2));
```

## Vehicle types

`sedan` · `coupe` · `hatchback` · `wagon` · `suv` · `sports` · `muscle` · `pickup` · `van` · `boxtruck` · `bus`

Liveries: `civilian`, `taxi` (sedan/hatchback/wagon/van), `police` (sedan/suv).
Every dimension is sampled from real-world ranges in meters (a sedan is ~4.5–4.9 m, a bus ~11–12 m).

## Asset conventions (the "game-ready" part)

| | |
|---|---|
| Format | glTF 2.0 binary (`.glb`), validated with the Khronos glTF-Validator in CI tests |
| Units / axes | meters, **+Y up**, **+Z forward**, +X = vehicle's left (glTF standard) |
| Origin | on the ground, midway between front and rear axle |
| Wheels | separate nodes `Wheel_FL/FR/RL/RR`, pivot at hub center, identity rotation. **Rolling forward = positive rotation about local +X** on every wheel (right-side meshes are true mirrors, not negative scales). Steer = rotate about local Y. |
| Sockets | empty nodes under `Sockets`: `Seat_Driver`, `Headlight_L/R`, `Taillight_L/R` (face −Z), `Exhaust`, `Siren` (police) |
| Colliders | compound boxes in metadata (`physics.colliders`); `--colliders` also exports `COL_*` box mesh nodes |
| Materials | default: plain PBR metallic-roughness, no textures (or **atlas mode**, below). Named materials so you can swap them: `Paint`, `Paint2`, `Roof`, `Glass`, `Trim`, `Chrome`, `Rubber`, `Rim`, `Headlight`, `Taillight`, `Indicator`, ... Light materials are emissive, so a script can boost `Taillight` for brake lights. Identical paints are merged to save draw calls (typically 12–14 materials). |
| Glass | opaque dark glass, so there are no transparency-sorting problems and no interior is needed |
| UVs | box-projected at 1 UV unit = 1 m, so tiling grime/detail textures just work |
| Normals | auto-smoothed by angle (38°), welded, indexed |
| LODs | `lod: 0/1/2` ≈ 7.5k / 5k / 3k triangles for a car (wheels included) |
| Deterministic | same seed + options = byte-identical file |

### Openable panels: doors, hood, trunk, tailgates

```bash
node cli/vehiclegen.js --type sedan --seed 1 --openable
```

![doors open](docs/doors-open.png)

`openable: true` (CLI `--openable`) cuts the doors, hood and trunk/tailgate out of the body
as **separate nodes, each with its origin on its hinge**. To open one, rotate it about its
local `axis` by `openAngleDeg` (right-hand rule). Closed is identity rotation, so animating a
door is one quaternion. The data is in each node's glTF `extras.panel` and in `meta.panels`:

```json
{ "name": "Door_FL", "kind": "door", "hinge": [0.93, 0.79, 1.04], "axis": [0, 1, 0], "openAngleDeg": -68 }
```

| Kind | Nodes | Hinge | Opens |
|---|---|---|---|
| `door` | `Door_FL/FR` (+ `Door_RL/RR` on 4-doors) | front edge, vertical axis | rear edge swings out |
| `hood` | `Hood` | rear edge (cowl), X axis | front goes up |
| `trunk` | `Trunk` (sedans, coupes, muscle) | front edge, X axis | rear goes up; spoilers ride along |
| `liftgate` | `Tailgate` (hatchback, wagon, SUV, van) | roof rear edge | swings up and back |
| `dropgate` | `Tailgate` (pickup) | bed floor | folds down |

- **Closed = identical.** Normals are computed on the whole body *before* the panels are cut out,
  so a closed openable car renders the same as a plain one (checked pixel by pixel), and swapping
  between them causes no visual pop.
- **Not paper-thin.** Panels get an inside skin, and the body gets a body-shaped dark cabin shell with
  seats, dash and steering wheel, an engine bay with an engine, and a trunk or cargo cavity.
  These are only visible when something is open.
- **Draw calls:** one more per panel (in atlas mode, exactly one per panel).
- Off by default. Buses have no openable panels (yet).

### Atlas mode: one material, one draw call per mesh

```bash
node cli/vehiclegen.js --type all --count 10 --atlas
```

`materialMode: 'atlas'` (CLI `--atlas`) bakes every named material into a **64×32 palette atlas**
(three embedded PNGs: base colour, metallic-roughness, emissive) and merges each mesh into a
**single primitive with a single material**. A whole vehicle (body + 4 wheels) goes from ~27 draw
calls to **5**, and it renders the same as PBR mode to within 8-bit colour rounding.

| sedan, seed 1 | draw calls | size |
|---|---|---|
| PBR (default) | 27 | 220 KB |
| `--atlas` | 5 | 274 KB |
| `--atlas --no-detail-uvs` | 5 | 232 KB |

- **Fixed layout.** Every material always lives in the same cell (`ATLAS_LAYOUT` in `src/atlas.js`;
  cell UVs are also in `meta.atlas.cells`). So you can:
  - repaint a car by rewriting the `Paint` cell, or tint it in a shader;
  - share one atlas texture across a fleet;
  - switch on brake lights by brightening the `Taillight` cell of the emissive map.
- **UV sets:** `TEXCOORD_0` points at atlas cell centres; `TEXCOORD_1` keeps the box-projected
  UVs (1 unit = 1 m) for grime and detail textures. Drop it with `--no-detail-uvs`.
- **Sampling:** nearest filtering with clamp, so cells stay crisp. UVs sit at cell centres, so mipmapping is
  safe down to 1 px per cell. Unused cells are magenta, so a wrong UV is obvious.
- `--atlas-png` also writes the three PNGs next to the `.glb`, so artists can edit them.

### Metadata (`.json` sidecar, also embedded in the GLB as `scenes[0].extras.vehicle`)

Dimensions, wheelbase, track, wheel positions/radius/width with steer & drive flags, suggested
mass, center of mass, drivetrain, colliders, sockets, paint/livery and triangle stats: enough
to configure a vehicle controller (Unity WheelCollider, Godot VehicleBody3D, Unreal Chaos
Vehicle, your own raycast car) without opening the model.

### Engine notes

- **Unity**: import with glTFast or UnityGLTF. Wheel nodes map 1:1 onto WheelColliders; position colliders from `meta.wheels`.
- **Unreal**: Interchange glTF importer. For Chaos Vehicles, rig the wheel bones from the `Wheel_*` node positions.
- **Godot 4**: drop the `.glb` in; make `Wheel_*` nodes `VehicleWheel3D` children of a `VehicleBody3D`.
- **Blender / three.js / Babylon**: native glTF.

## CLI

```
--type <name|all>   --seed <v>   --count <n>   --lod <0|1|2>   --lods
--livery <name>     --paint <name|#hex>   --rims <spokes|dish|mesh|steel|turbine>
--drive-side <left|right>   --colliders   --no-json   --out <dir>   --list
--openable   --atlas   --no-detail-uvs   --atlas-png
```

## How it works (for whichever AI inherits this mess)

- `src/archetypes.js`: **all randomness lives here.** Each type turns a seeded RNG into a numeric spec (dimensions and silhouette keyframes).
- `src/body.js`: the lower hull is a loft of 16-point cross-sections along Z with real wheel wells (notched sections around each axle). The greenhouse is a second loft whose faces are tagged glass / pillar / trim / roof per band and station.
- `src/details.js`: lights, grilles, bumpers, plates, mirrors, door lines, spoilers, racks, beds, cargo boxes. Lights are *conforming panels* that follow the body's own facets, so they wrap around corners.
- `src/wheels.js`: lathe-built tire and rim with 5 rim styles.
- `src/mesh.js`: MeshBuilder (angle-based smoothing, welding, UVs, atlas baking). `src/gltf.js`: dependency-free GLB writer (with embedded textures).
- `src/panels.js`: openable panels. Layout comes first (so lofts put stations on panel edges); geometry tags triangles while building; then hinges are resolved and panels cut into hinge-local meshes; interiors added.
- `src/atlas.js`: fixed palette-atlas layout and textures. `src/png.js`: tiny synchronous PNG encoder (Node + browser).
- `src/livery.js`: paints (weighted like real traffic), liveries, PBR materials.

Adding a vehicle type means adding an entry in `ARCHETYPES`; most types are 30 lines of numbers.

```bash
npm install
```
```bash
npm test
```
`npm install` installs only the dev-only validator; `npm test` checks determinism, LODs, conventions and validator-clean output for every type.
