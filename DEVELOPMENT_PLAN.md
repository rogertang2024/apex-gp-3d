# Apex GP 3D — Development Plan

## 1. Architecture & Technology Stack
- **Rendering**: Three.js (WebGL 2, ACES Filmic tone mapping, PCFSoftShadowMap, PMREM HDR environment lighting, instanced meshes, LOD)
- **Language & Build**: TypeScript (`strict: true`) + Vite
- **Physics**: Rapier 3D (`@dimforge/rapier3d-compat`) fixed-timestep (60 Hz) rigid-body & raycast suspension vehicle simulation with surface-dependent friction
- **Audio**: Web Audio API procedural multi-oscillator V6 turbo-hybrid engine, gearshifts, tire screech, gravel, rain, wind, and spatialized opponent/crowd audio
- **Persistence**: `localStorage` for settings, car customization, saved liveries, leaderboard, and championship standings

## 2. Directory Structure
```text
d:\racing\
├── public/
│   ├── models/
│   └── textures/
├── src/
│   ├── main.ts
│   ├── game/
│   ├── physics/
│   ├── vehicles/
│   ├── cameras/
│   ├── tracks/
│   ├── environment/
│   ├── rendering/
│   ├── ai/
│   ├── audio/
│   ├── weather/
│   ├── customization/
│   ├── replay/
│   ├── storage/
│   ├── controls/
│   ├── ui/
│   └── utils/
├── tests/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── ASSET_LICENSES.md
├── DEVELOPMENT_PLAN.md
└── README.md
```

## 3. Phased Implementation Plan
1. **Phase 1 — Core Game**: TypeScript + Vite + Rapier3D setup, high-detail PBR Formula 1 car with cockpit steering wheel & digital dash, Silverstone/Spa-inspired F1 circuit (elevation, curbs, pit lane, barriers, gravel traps), fixed-timestep Rapier vehicle physics, and 3 switchable cameras (`1` Cockpit, `2` Front, `3` Top, `C` cycle, mouse wheel zoom).
2. **Phase 2 — Realistic Environment**: Grandstands, instanced animated spectators waving flags, pit garages, race control tower, pedestrian bridge, trackside vehicles, trees, hills, animated clouds, shadows, and ambient audio.
3. **Phase 3 — Cars & Customization**: 6 distinct Formula-style cars with unique stats, interactive 3D garage preview (orbit/zoom, finish & engine preview), full color/finish/decal/number/helmet customization persisted to `localStorage`.
4. **Phase 4 — Racing Features**: AI opponents (up to 19, 4 difficulty levels) with racing-line following and overtaking, Free Practice, Time Trial (with ghost car), Grand Prix, Qualifying, Championship, and full F1 broadcast HUD + mini-map.
5. **Phase 5 — Advanced Graphics & Audio**: Weather (Sunny, Cloudy, Overcast, Light/Heavy Rain, Foggy, Dynamic), Time of Day (Sunrise, Morning, Afternoon, Sunset, Night with floodlights), Graphics presets (Low/Medium/High/Ultra), particle systems (tire smoke, rain spray, gravel), spatial audio, and race replay system with timeline scrubbing.
6. **Phase 6 — Testing & Optimization**: Unit tests for physics/lap timing/storage, production build verification, performance/LOD tuning, and documentation (`ASSET_LICENSES.md`, `README.md`).
