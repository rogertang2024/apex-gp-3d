# Asset Licenses & Attribution

## 1. Audit of `https://f1.honkpop.com/` (Browser GP)
Per the project requirement to **only use third-party models if they are open source**, `https://f1.honkpop.com/` ("Browser GP") and its client bundle were audited for public source repositories or open-source asset license grants. Browser GP is a closed-source web application without an open-source license or CC redistribution grant on its bundled `/car.glb` and `/cars/*.glb` files, so **no models or assets were copied from `f1.honkpop.com`**.

## 2. Openly Licensed 3D Formula 1 Car Models Integrated (`CC BY 4.0` / `MIT`)
Three distinct high-detail open-wheel Formula 1 3D `.glb` models are bundled locally in `public/models/cars/`:

1. **`public/models/cars/f226.glb`** (49,836 vertices, 58 meshes)
   - **Original Model**: ["Formula F226"](https://sketchfab.com/3d-models/formula-f226-a4dd03155ab64a6a9b7c677af189c1a1) by **CarlosCG31**
   - **License**: [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
   - **Modifications**: Grouped by part, Meshopt-compressed via [BadCodesGG/interactive-f1](https://github.com/BadCodesGG/interactive-f1) (MIT License, Copyright 2026 Layth Abdelqader), with wheel nodes detached into dynamic steering/spinning axles and real-time GLSL PBR clearcoat livery, carbon-fiber weave, brushed alloy wheel covers, and Pirelli-style radial compound sidewall shaders applied in `src/vehicles/FormulaCarMesh.ts`.

2. **`public/models/cars/f222.glb`**
   - **Original Model**: ["Formula F222 Ultimate"](https://sketchfab.com/3d-models/formula-f222-ultimate-de780743451748d6b5567b1e190c7908) by **CarlosCG31**
   - **License**: [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
   - **Modifications**: Grouped by part, Meshopt-compressed via [BadCodesGG/interactive-f1](https://github.com/BadCodesGG/interactive-f1) (MIT License), with detached spinning/steering axles and real-time GLSL PBR livery and tire shaders applied in `src/vehicles/FormulaCarMesh.ts`.

3. **`public/models/cars/f1-2026.glb`** (112,720 vertices, 16 named part nodes)
   - **Original Model**: ["F1 2026 concept"](https://sketchfab.com/3d-models/ea3bde709b1e4dc9b0ec8557d106ed42) by **Qvist_Designs**, part-split following ["F1 2026 Car Details (APEX)"](https://github.com/filan214/F1---2026-Car-Details) by **filan214**, compressed in [BadCodesGG/interactive-f1](https://github.com/BadCodesGG/interactive-f1)
   - **License**: [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
   - **Modifications**: Detached spinning/steering wheel pivots, procedural 5-spoke rim + radial tire compound shader, and real-time GLSL PBR clearcoat livery shader applied in `src/vehicles/FormulaCarMesh.ts`.

## 3. External Libraries (MIT / Apache-2.0)
- **Three.js** (`three`, MIT License) — WebGL 2 PBR rendering, `Sky` atmospheric scattering, `EffectComposer` / `UnrealBloomPass` HDR post-processing, `GLTFLoader` + `MeshoptDecoder`.
- **Rapier 3D** (`@dimforge/rapier3d-compat`, Apache-2.0 License) — Fixed-timestep rigid-body and 4-wheel raycast vehicle physics.
- **TypeScript** (`typescript`, Apache-2.0 License) & **Vite** (`vite`, MIT License) — Type-safe compilation and bundling.

## 4. Open-Source F1 Engine Audio Samples (`AGPL-3.0`)
Five multi-band Formula 1 V6 engine loop samples are bundled locally in `public/audio/`:
- `public/audio/f1_real_v6_low.wav`
- `public/audio/f1_real_mid_bark.wav`
- `public/audio/f1_real_high_roar.wav`
- `public/audio/f1_real_top_scream.wav`
- `public/audio/f1_real_overrun.wav`

- **Source**: [librecorsa/librecorsa](https://github.com/librecorsa/librecorsa) (`public/audio/f1_real_*.wav`, RPM crossfade architecture inspired by `src/lib/sim/CarAudio.ts`)
- **License**: GNU Affero General Public License v3.0 (`AGPL-3.0`)
- **Integration**: Equal-power 5-band RPM + throttle-load crossfading, dynamic exhaust low-pass resonance, first-order turbo lag, and transmission whine implemented in `src/audio/SoundEngine.ts`.

## 5. Openly Licensed Photographic PBR Surface Textures (`CC0 1.0`)
High-resolution 1K photographic PBR texture maps are bundled locally in `public/textures/pbr/`:
- `asphalt_diff.jpg`, `asphalt_nor.jpg`, `asphalt_rough.jpg` — ["Asphalt 02"](https://polyhaven.com/a/asphalt_02) from **Poly Haven** (`CC0 1.0 Public Domain`)
- `aerial_grass_diff.jpg`, `aerial_grass_nor.jpg`, `aerial_grass_rough.jpg` — ["Aerial Grass Rock"](https://polyhaven.com/a/aerial_grass_rock) from **Poly Haven** (`CC0 1.0 Public Domain`)
- `grass_diff.jpg` — ["Coast Sand Rocks 02"](https://polyhaven.com/a/coast_sand_rocks_02) from **Poly Haven** (`CC0 1.0 Public Domain`)

## 6. Procedural Environment & Auxiliary Audio Assets
Circuits, 3D dynamic braking line, grandstands, instanced animated spectators, trackside buildings, procedural decals/micro-flake paint maps (`src/utils/textures.ts`), and auxiliary Web Audio API environmental/impact cues (`src/audio/SoundEngine.ts`) are procedurally generated at runtime.
