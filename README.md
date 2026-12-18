# APEX GP 3D — Formula 1 Racing Simulator

A browser-based 3D Formula 1 racing simulator built with **Three.js**, **TypeScript**, **Rapier 3D Physics**, **Vite**, and the **Web Audio API**.

## Startup Instructions

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
3. Open `http://localhost:5173` in your browser.

### Scripts
- `npm run dev` — Start Vite dev server
- `npm run build` — Typecheck (`tsc --noEmit`) and build production bundle (`dist/`)
- `npm run test` — Run Vitest unit & physics tests

## Controls
- `W` / `↑` — Accelerate
- `S` / `↓` — Brake / Reverse
- `A` / `D` or `←` / `→` — Steer
- `E` / `Q` — Shift Up / Down (Manual transmission)
- `F` — Activate DRS (when available)
- `1` — Cockpit View · `2` — Front View · `3` — Top View · `C` — Cycle Camera
- `Mouse Wheel` — Adjust camera zoom / FOV (or Garage zoom)
- `M` — Toggle Mini-map · `R` — Reset car to track · `P` / `Esc` — Pause Menu
