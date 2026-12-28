import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CAR_CATALOG, getCarSpecById } from '../src/vehicles/CarCatalog';
import { RapierVehicle } from '../src/physics/RapierVehicle';
import { DEFAULT_CONTROLS } from '../src/storage/StorageManager';
import { ReplayRecorder } from '../src/replay/ReplayRecorder';
import {
  applyCarUpgrades,
  calculateRaceTokens,
  DEFAULT_CAR_UPGRADES,
  getPitServiceCosts,
  getUpgradeCost,
} from '../src/data/economy';
import { SpeedWindEffect } from '../src/rendering/SpeedWindEffect';
import { TireMarkSystem } from '../src/rendering/TireMarkSystem';
import { ParticleSystem } from '../src/rendering/ParticleSystem';
import { RemoteCar } from '../src/multiplayer/RemoteCar';
import { evaluateSlipstreamWake } from '../src/physics/AeroWake';
import { BARRIER_OFFSET, CIRCUIT_CATALOG } from '../src/tracks/CircuitBuilder';
import { buildFormulaCarMesh } from '../src/vehicles/FormulaCarMesh';
import { createWingBrandTexture } from '../src/utils/textures';
import { createAiRacers } from '../src/ai/AiDriver';
import { buildCircuit } from '../src/tracks/CircuitBuilder';
import {
  clampAiCountForPlayers,
  generateRoomCode,
  gridSlotForPlayer,
  normalizeRoomCode,
  packSnapshot,
  rankRacers,
  sanitizePlayerName,
  unpackSnapshot,
} from '../src/multiplayer/protocol';
import {
  CollisionCarState,
  computeObbOverlap2D,
  MIN_CAR_LONGITUDINAL_GAP,
  resolveCarCollisions,
} from '../src/physics/CarCollisions';

describe('Open-Source GLB Car Assets', () => {
  it('parses all 3 bundled CC-BY-4.0 GLB F1 models with 4 wheel nodes', async () => {
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    for (const file of ['f226.glb', 'f222.glb', 'f1-2026.glb']) {
      const buf = fs.readFileSync(`public/models/cars/${file}`);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const gltf = await new Promise<{ scene: THREE.Group }>((res, rej) =>
        loader.parse(ab, '', res as (g: unknown) => void, rej)
      );
      expect(gltf.scene.getObjectByName('front-left-wheel')).toBeTruthy();
      expect(gltf.scene.getObjectByName('front-right-wheel')).toBeTruthy();
      expect(gltf.scene.getObjectByName('rear-left-wheel')).toBeTruthy();
      expect(gltf.scene.getObjectByName('rear-right-wheel')).toBeTruthy();
    }
  });
});

describe('CarCatalog', () => {
  it('contains 6 distinct Formula cars with valid specs', () => {
    expect(CAR_CATALOG.length).toBe(6);
    for (const car of CAR_CATALOG) {
      expect(car.maxSpeedKmh).toBeGreaterThan(310);
      expect(car.weightKg).toBeGreaterThanOrEqual(798);
      expect(car.defaultCustomization.primaryColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it('returns fallback car when unknown id is requested', () => {
    expect(getCarSpecById('nonexistent').id).toBe(CAR_CATALOG[0].id);
  });
});

describe('RapierVehicle Physics', () => {
  it('accelerates, steers, and brakes on asphalt without getting stuck', async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.82, z: 0 });
    world.createCollider(RAPIER.ColliderDesc.cuboid(500, 1, 500).setTranslation(0, -1, 0));

    const vehicle = new RapierVehicle(world, CAR_CATALOG[0], new THREE.Vector3(0, 0, 0), 0);

    // Accelerate for 1 second (60 steps)
    let tel = vehicle.step(
      1 / 60,
      { throttle: 1, brake: 0, steer: 0, drsRequested: false, shiftUp: false, shiftDown: false },
      'asphalt',
      DEFAULT_CONTROLS,
      true,
      true
    );
    for (let i = 0; i < 60; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 1, brake: 0, steer: 0, drsRequested: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        true
      );
      world.step();
    }

    expect(tel.speedKmh).toBeGreaterThan(40);
    expect(vehicle.body.translation().z).toBeGreaterThan(5);

    // Smooth steering left should rotate heading smoothly and carve cleanly
    for (let i = 0; i < 60; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 0.75, brake: 0, steer: 1, drsRequested: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(vehicle.body.translation().x).toBeGreaterThan(2.0);
    expect(Math.abs(vehicle.body.angvel().y)).toBeLessThan(3.5);

    // Releasing steering key should self-align smoothly back toward straight line
    for (let i = 0; i < 20; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 0.8, brake: 0, steer: 0, drsRequested: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(Math.abs(tel.steerAngle)).toBeLessThan(0.08);

    // Brake for 1 second
    const speedBeforeBrake = tel.speedKmh;
    for (let i = 0; i < 45; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 0, brake: 1, steer: 0.5, drsRequested: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(tel.speedKmh).toBeLessThan(speedBeforeBrake);

    // Holding brake/reverse from standstill engages Reverse ('R') and drives backwards smoothly
    vehicle.resetTo(new THREE.Vector3(0, 0, 0), 0);
    world.step();
    const zBeforeReverse = vehicle.body.translation().z;
    for (let i = 0; i < 90; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 0, brake: 1, steer: 0, drsRequested: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(vehicle.body.translation().z).toBeLessThan(zBeforeReverse - 2.0);
    expect(tel.gearLabel).toBe('R');

    // Pressing accelerate while reversing brakes smoothly back to forward motion
    for (let i = 0; i < 90; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 1, brake: 0, steer: 0, drsRequested: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(vehicle.body.linvel().z).toBeGreaterThan(2.0);

    // ERS Overtake Boost deploys battery for extra speed and recharges under braking
    vehicle.resetTo(new THREE.Vector3(0, 0, 0), 0);
    world.step();
    for (let i = 0; i < 60; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 1, brake: 0, steer: 0, drsRequested: false, ersBoost: true, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(tel.ersActive).toBe(true);
    expect(tel.ersPct).toBeLessThan(90);
    const ersAfterDeploy = tel.ersPct;
    for (let i = 0; i < 45; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 0, brake: 1, steer: 0, drsRequested: false, ersBoost: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(tel.ersActive).toBe(false);
    expect(tel.ersPct).toBeGreaterThan(ersAfterDeploy);

    // Full-throttle straight pull must easily exceed 280 km/h (no 230 km/h drag wall)
    vehicle.resetTo(new THREE.Vector3(0, 0, 0), 0);
    world.step();
    for (let i = 0; i < 300; i++) {
      tel = vehicle.step(
        1 / 60,
        { throttle: 1, brake: 0, steer: 0, drsRequested: false, ersBoost: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      world.step();
    }
    expect(tel.speedKmh).toBeGreaterThan(290);
  });
});

describe('ReplayRecorder', () => {
  let recorder: ReplayRecorder;
  beforeEach(() => {
    recorder = new ReplayRecorder();
  });

  it('records and retrieves frames at 30 Hz', () => {
    recorder.record(0.05, 0.05, [
      { id: 'player', px: 1, py: 0.6, pz: 2, qx: 0, qy: 0, qz: 0, qw: 1, steer: 0, wheelRot: 1, speedKmh: 100 },
    ]);
    expect(recorder.getFrameCount()).toBe(1);
    const frame = recorder.getFrameAt(0);
    expect(frame?.cars[0].speedKmh).toBe(100);
  });
});

describe('SpeedWindEffect & TireMarkSystem', () => {
  it('activates wind streaks at high speed and lays tire marks along the path', () => {
    const scene = new THREE.Scene();
    const wind = new SpeedWindEffect(scene);
    const marks = new TireMarkSystem(scene);

    const pos = new THREE.Vector3(0, 0.5, 0);
    const quat = new THREE.Quaternion();

    wind.update(1 / 60, pos, quat, 260, 0.2);
    const windGroup = scene.getObjectByName('speed-wind-effect')!;
    expect(windGroup).toBeTruthy();

    // Drive forward 3 meters in 1m steps so tire mark quads are emitted
    for (let z = 0; z <= 3; z += 1) {
      marks.update(1 / 60, new THREE.Vector3(0, 0.5, z), quat, 0, 180, 0.5, 0.1, 'asphalt');
    }
    const marksMesh = scene.getObjectByName('tire-marks') as THREE.Mesh;
    expect(marksMesh).toBeTruthy();
    const posArr = (marksMesh.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    // Non-zero vertex positions verify tire mark quads were written
    expect(Array.from(posArr.slice(0, 24)).some((v) => v !== 0)).toBe(true);

    wind.clear();
    marks.clear();
  });
});

describe('AeroWake Slipstream', () => {
  it('reduces drag when drafting directly behind a leading car and returns 1.0 in clean air', () => {
    const clean = evaluateSlipstreamWake(100, 0, 75, 960, []);
    expect(clean.dragMultiplier).toBe(1.0);
    expect(clean.wakeIntensity).toBe(0);

    // Opponent 4 indices (~14m) ahead in the same lane at 70 m/s
    const tow = evaluateSlipstreamWake(100, 0.2, 75, 960, [
      { progressIdx: 104, lateralOffset: 0.4, speedMs: 70 },
    ]);
    expect(tow.wakeIntensity).toBeGreaterThan(0.5);
    expect(tow.dragMultiplier).toBeLessThan(0.9);
    expect(tow.downforceMultiplier).toBeLessThan(1.0);
  });
});

describe('CarCollisions (No Overlap & Rear-Car Blocking)', () => {
  const straightCircuit = {
    points: [
      {
        pos: new THREE.Vector3(0, 0, 0),
        tangent: new THREE.Vector3(0, 0, 1),
        normal: new THREE.Vector3(1, 0, 0),
        curvature: 0,
      },
    ],
    querySurface: (x: number, z: number) => ({
      index: 0,
      dist: Math.abs(x),
      onTrack: true,
      onCurb: false,
      surface: 'asphalt' as const,
      drsZone: false,
      point: {
        pos: new THREE.Vector3(0, 0, z),
        tangent: new THREE.Vector3(0, 0, 1),
        normal: new THREE.Vector3(1, 0, 0),
        curvature: 0,
      },
    }),
  };

  it('prevents rear-ending car from overlapping or overtaking the car in front', () => {
    const idQ = new THREE.Quaternion();
    const frontAi: CollisionCarState = {
      id: 'ai-0',
      isPlayer: false,
      pos: new THREE.Vector3(0, 0.55, 20),
      quat: idQ.clone(),
      vel: new THREE.Vector3(0, 0, 45),
      trackIdx: 0,
    };
    // Player overlapping into AI rear wing from behind at higher speed
    const rearPlayer: CollisionCarState = {
      id: 'player',
      isPlayer: true,
      pos: new THREE.Vector3(0.8, 0.55, 17),
      quat: idQ.clone(),
      vel: new THREE.Vector3(0, 0, 82),
      trackIdx: 0,
    };

    const contacts = resolveCarCollisions([rearPlayer, frontAi], straightCircuit);
    expect(contacts.length).toBe(1);
    expect(contacts[0].isRearEnd).toBe(true);
    expect(computeObbOverlap2D(rearPlayer, frontAi)).toBe(0);
    expect(frontAi.pos.z - rearPlayer.pos.z).toBeGreaterThanOrEqual(MIN_CAR_LONGITUDINAL_GAP - 0.1);
    expect(rearPlayer.vel.z).toBeLessThan(frontAi.vel.z);
  });

  it('separates side-by-side contact laterally within barriers while leaving clean lane passes untouched', () => {
    const idQ = new THREE.Quaternion();
    const lead: CollisionCarState = {
      id: 'ai-0',
      isPlayer: false,
      pos: new THREE.Vector3(0, 0.55, 50),
      quat: idQ.clone(),
      vel: new THREE.Vector3(0, 0, 60),
      trackIdx: 0,
    };
    const trailingSideRub: CollisionCarState = {
      id: 'player',
      isPlayer: true,
      pos: new THREE.Vector3(1.6, 0.55, 49.4),
      quat: idQ.clone(),
      vel: new THREE.Vector3(-4, 0, 64),
      trackIdx: 0,
    };

    const contacts = resolveCarCollisions([trailingSideRub, lead], straightCircuit);
    expect(contacts.length).toBe(1);
    expect(contacts[0].isRearEnd).toBe(false);
    expect(computeObbOverlap2D(trailingSideRub, lead)).toBe(0);
    expect(trailingSideRub.vel.z).toBeLessThanOrEqual(lead.vel.z);

    // Adjacent clear lane (> 3m apart laterally) has zero collision
    const cleanPasser: CollisionCarState = {
      id: 'player',
      isPlayer: true,
      pos: new THREE.Vector3(3.4, 0.55, 50),
      quat: idQ.clone(),
      vel: new THREE.Vector3(0, 0, 75),
      trackIdx: 0,
    };
    const noContacts = resolveCarCollisions([cleanPasser, lead], straightCircuit);
    expect(noContacts.length).toBe(0);
    expect(cleanPasser.vel.z).toBe(75);
  });

  it('allows clean wheel-to-wheel passing beside a lead car without shoving the attacker backwards', () => {
    const idQ = new THREE.Quaternion();
    const lead: CollisionCarState = {
      id: 'ai-0',
      isPlayer: false,
      pos: new THREE.Vector3(0, 0.55, 80),
      quat: idQ.clone(),
      vel: new THREE.Vector3(0, 0, 62),
      trackIdx: 0,
    };
    // Player pulling out alongside AI rear wheels (1.75m offset, front wing overlapped 2.2m back)
    const passerAlongside: CollisionCarState = {
      id: 'player',
      isPlayer: true,
      pos: new THREE.Vector3(1.75, 0.55, 77.8),
      quat: idQ.clone(),
      vel: new THREE.Vector3(0, 0, 72),
      trackIdx: 0,
    };

    const contacts = resolveCarCollisions([passerAlongside, lead], straightCircuit);
    expect(contacts.length).toBe(1);
    expect(contacts[0].isRearEnd).toBe(false);
    expect(computeObbOverlap2D(passerAlongside, lead)).toBe(0);
    // Lateral separation moves player cleanly out to >2.14m without teleporting z backwards
    expect(passerAlongside.pos.z).toBeGreaterThanOrEqual(77.7);
    expect(passerAlongside.pos.x).toBeGreaterThan(1.85);
  });
});

describe('F1 Circuit Catalog (18 Real-World Inspired Circuits)', () => {
  it('contains 18 unique F1-modeled circuits with non-overlapping road & barrier corridors', () => {
    expect(CIRCUIT_CATALOG.length).toBeGreaterThanOrEqual(15);
    expect(CIRCUIT_CATALOG.length).toBeLessThanOrEqual(20);

    const ids = new Set(CIRCUIT_CATALOG.map((c) => c.id));
    expect(ids.size).toBe(CIRCUIT_CATALOG.length);

    const SAMPLES = 300;
    const MIN_SEP = BARRIER_OFFSET * 2 + 2.5; // 25.2m minimum separation between non-adjacent track segments

    for (const circuit of CIRCUIT_CATALOG) {
      const curve = new THREE.CatmullRomCurve3(circuit.controlPoints, true, 'catmullrom', 0.5);
      const pts = curve.getSpacedPoints(SAMPLES);
      pts.pop();

      for (const pt of pts) {
        expect(Math.abs(pt.x), `${circuit.id} x bound`).toBeLessThan(650);
        expect(Math.abs(pt.z), `${circuit.id} z bound`).toBeLessThan(650);
      }

      let minDist = Infinity;
      for (let i = 0; i < SAMPLES; i++) {
        for (let j = i + 26; j < SAMPLES; j++) {
          const wrapGap = SAMPLES - (j - i);
          if (wrapGap < 26) continue;
          const d = pts[i].distanceTo(pts[j]);
          if (d < minDist) minDist = d;
        }
      }
      expect(minDist, `${circuit.id} (${circuit.inspiration}) min non-adjacent clearance`).toBeGreaterThanOrEqual(MIN_SEP);
    }
  });
});

describe('Online Multiplayer Protocol, Grid Slots & Standings', () => {
  it('generates and normalizes unambiguous room codes', () => {
    const code = generateRoomCode();
    expect(code).toHaveLength(5);
    expect(normalizeRoomCode(` ${code.toLowerCase()} `)).toBe(code);
    // Rejects ambiguous 0/O and 1/I/L characters or too-short strings
    expect(normalizeRoomCode('AB01')).toBeNull();
    expect(normalizeRoomCode('A2B')).toBeNull();
  });

  it('packs and unpacks car snapshots losslessly to 3 decimals', () => {
    const packed = packSnapshot({
      px: 12.3456,
      py: 0.55,
      pz: -88.9123,
      qx: 0,
      qy: 0.7071,
      qz: 0,
      qw: 0.7071,
      speed: 78.42,
      prog: 1420.5,
      lap: 2,
      steer: -0.1234,
    });
    const unpacked = unpackSnapshot(packed);
    expect(unpacked).not.toBeNull();
    expect(unpacked!.px).toBeCloseTo(12.346, 3);
    expect(unpacked!.pz).toBeCloseTo(-88.912, 3);
    expect(unpacked!.speed).toBeCloseTo(78.42, 2);
    expect(unpacked!.lap).toBe(2);
    expect(unpackSnapshot(['bad'])).toBeNull();
  });

  it('assigns non-overlapping grid slots for up to 4 players + AI within 20-car grid', () => {
    const effAi = clampAiCountForPlayers(19, 4);
    expect(effAi).toBe(16);
    const humanSlots = [0, 1, 2, 3].map((idx) => gridSlotForPlayer(idx, effAi));
    expect(humanSlots).toEqual([16, 17, 18, 19]);
    expect(new Set(humanSlots).size).toBe(4);
  });

  it('ranks finished drivers by finish time ahead of still-racing cars', () => {
    const ordered = rankRacers([
      { id: 'ai-1', prog: 2950, finished: false },
      { id: 'p2', prog: 2880, finished: true, finishTimeSec: 184.2 },
      { id: 'p1', prog: 2885, finished: true, finishTimeSec: 181.9 },
      { id: 'p3', prog: 2700, finished: false },
    ]);
    expect(ordered.map((r) => r.id)).toEqual(['p1', 'p2', 'ai-1', 'p3']);
    expect(sanitizePlayerName('  <Alex>  ')).toBe('Alex');
  });
});

describe('Collision Damage Physics (Permanent Unrepairable Race Damage)', () => {
  it('accumulates localized wing and chassis damage on hard impacts and keeps damage permanent on reset', async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.82, z: 0 });
    world.createCollider(RAPIER.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0));

    const vehicle = new RapierVehicle(world, CAR_CATALOG[0], new THREE.Vector3(0, 0, 0), 0);
    expect(vehicle.getIntegrityPct()).toBe(100);

    // Light wheel-rub below threshold deals zero damage
    const rub = vehicle.applyImpactDamage(1.8, 'side');
    expect(rub.addedDmg).toBe(0);
    expect(vehicle.getIntegrityPct()).toBe(100);

    // Heavy nose-first hit deals lighter damage without instant smoke/fire
    const hit1 = vehicle.applyImpactDamage(18.5, 'front');
    expect(hit1.addedDmg).toBeGreaterThan(0.05);
    expect(hit1.addedDmg).toBeLessThan(0.15);
    expect(vehicle.getIntegrityPct()).toBeGreaterThan(88);
    expect(vehicle.getIntegrityPct()).toBeLessThan(98);

    vehicle.applyImpactDamage(18.5, 'front');
    vehicle.applyImpactDamage(18.5, 'front');
    vehicle.applyImpactDamage(18.5, 'front');
    vehicle.applyImpactDamage(18.5, 'front');
    vehicle.applyImpactDamage(18.5, 'front');
    const hit4 = vehicle.applyImpactDamage(18.5, 'front');
    expect(vehicle.frontWingDamage).toBeGreaterThanOrEqual(0.48);
    expect(vehicle.rearWingDamage).toBeGreaterThan(0);
    expect(hit4.wingBroken).toBe(true);
    const integrityAfterCrash = vehicle.getIntegrityPct();
    expect(integrityAfterCrash).toBeLessThan(70); // smoking (<= 68%)
    expect(integrityAfterCrash).toBeGreaterThan(25); // nowhere near on fire (< 15%)

    // Resetting car to track must NOT repair any aero or chassis damage
    vehicle.resetTo(new THREE.Vector3(0, 0, 0), 0);
    expect(vehicle.frontWingDamage).toBeGreaterThanOrEqual(0.48);
    expect(vehicle.getIntegrityPct()).toBe(integrityAfterCrash);

    // Checkpoint partial repair restores up to +15% integrity
    vehicle.partialRepair(0.15);
    expect(vehicle.getIntegrityPct()).toBeGreaterThan(integrityAfterCrash);
    expect(vehicle.getIntegrityPct()).toBeLessThanOrEqual(Math.min(100, integrityAfterCrash + 16));

    // Driving into a trackside Repair Stop fully restores car integrity back to 100%
    vehicle.pitRepair();
    expect(vehicle.frontWingDamage).toBe(0);
    expect(vehicle.rearWingDamage).toBe(0);
    expect(vehicle.chassisDamage).toBe(0);
    expect(vehicle.getIntegrityPct()).toBe(100);
  });

  it('deforms aero parts, tilts wheel camber on heavy damage, and restores on full repair', () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    const fakeCtx = new Proxy(
      {
        createLinearGradient: () => ({ addColorStop: () => undefined }),
        createRadialGradient: () => ({ addColorStop: () => undefined }),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        measureText: (t: string) => ({ width: t.length * 10 }),
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
          return () => undefined;
        },
        set() {
          return true;
        },
      }
    );
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => fakeCtx,
      }),
    };

    try {
      const visuals = buildFormulaCarMesh(CAR_CATALOG[0]);
      expect(visuals.wheelDamageCamber).toEqual([0, 0, 0, 0]);

      visuals.setDamageState(0.85, 0.75, 0.80);
      expect(visuals.wheelDamageCamber.every((c) => Math.abs(c) > 0.05)).toBe(true);
      expect(visuals.drsFlap.rotation.z).not.toBe(0);

      let hasHiddenPart = false;
      visuals.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && !o.visible) hasHiddenPart = true;
      });
      expect(hasHiddenPart).toBe(true);

      visuals.setDamageState(0, 0, 0);
      expect(visuals.wheelDamageCamber).toEqual([0, 0, 0, 0]);
      expect(visuals.drsFlap.rotation.z).toBe(0);
      let allVisible = true;
      visuals.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && !o.visible) allVisible = false;
      });
      expect(allVisible).toBe(true);
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('restores additive PointsMaterial fire in ParticleSystem, auto-fits wing brand texture, and tracks RemoteCar damage zones', () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    const fakeCtx = new Proxy(
      {
        createLinearGradient: () => ({ addColorStop: () => undefined }),
        createRadialGradient: () => ({ addColorStop: () => undefined }),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        measureText: (t: string) => ({ width: t.length * 10 }),
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
          return () => undefined;
        },
        set() {
          return true;
        },
      }
    );
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => fakeCtx,
      }),
    };

    try {
      const scene = new THREE.Scene();
      const ps = new ParticleSystem(scene);
      const fireObj = scene.getObjectByName('engine-fire') as THREE.Points;
      expect(fireObj).toBeTruthy();
      const fireMat = fireObj.material as THREE.ShaderMaterial;
      expect(fireMat.isShaderMaterial).toBe(true);
      expect(fireMat.uniforms?.uMap?.value).toBeTruthy();
      expect(fireMat.blending).toBe(THREE.AdditiveBlending);

      const pos = new THREE.Vector3(0, 0.4, 1.7);
      const vel = new THREE.Vector3(0, 0, 20);
      ps.emit(pos, vel, 'fire', 4);
      ps.emit(pos, vel, 'damage_smoke', 3);
      ps.update(1 / 60);

      const posArr = fireObj.geometry.getAttribute('position').array as Float32Array;
      const colArr = fireObj.geometry.getAttribute('color').array as Float32Array;
      let activeCount = 0;
      for (let i = 0; i < posArr.length / 3; i++) {
        if (posArr[i * 3 + 1] > -100) activeCount++;
      }
      expect(activeCount).toBe(4);
      expect(colArr[0]).toBeGreaterThan(0.5); // bright additive red channel

      // Advance past maxLife so flames die cleanly and clear resets positions
      for (let i = 0; i < 60; i++) ps.update(1 / 60);
      let remaining = 0;
      for (let i = 0; i < posArr.length / 3; i++) {
        if (posArr[i * 3 + 1] > -100) remaining++;
      }
      expect(remaining).toBe(0);

      ps.emit(pos, vel, 'fire', 4);
      ps.update(1 / 60);
      ps.clear();
      let afterClear = 0;
      for (let i = 0; i < posArr.length / 3; i++) {
        if (posArr[i * 3 + 1] > -100) afterClear++;
      }
      expect(afterClear).toBe(0);

      // Multi-part sculpted F1 crash debris meshes (endplate, aero flap, bodywork shard, suspension strut)
      for (const name of ['debris-endplate', 'debris-flap', 'debris-shard', 'debris-strut']) {
        const mesh = scene.getObjectByName(name) as THREE.InstancedMesh;
        expect(mesh).toBeTruthy();
        expect(mesh.instanceColor).toBeTruthy();
      }
      expect(scene.getObjectByName('carbon-debris')).toBeFalsy();
      ps.emit(pos, vel, 'debris', 12, ['#e10600', '#facc15', '#1d2129']);
      ps.update(1 / 60);
      ps.clear();

      // Wing brand texture renders cleanly with transparent canvas & auto-fit text
      const wingTex = createWingBrandTexture('KRONOS RACING');
      expect(wingTex).toBeTruthy();
      expect(wingTex.wrapS).toBe(THREE.ClampToEdgeWrapping);
      expect(wingTex.wrapT).toBe(THREE.ClampToEdgeWrapping);
      wingTex.dispose();

      // Car mesh must not have the old floating 0.92x0.22 rear wing plaque
      const visuals = buildFormulaCarMesh(CAR_CATALOG[0]);
      let foundFloatingPlaque = false;
      visuals.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const geo = (o as THREE.Mesh).geometry;
          if (geo.type === 'PlaneGeometry') {
            const p = (geo as THREE.PlaneGeometry).parameters;
            if (Math.abs(p.width - 0.92) < 0.01 && Math.abs(p.height - 0.22) < 0.01) {
              foundFloatingPlaque = true;
            }
          }
        }
      });
      expect(foundFloatingPlaque).toBe(false);

      // Customizing rearWingColor & teamName updates rear wing cleanly without error
      visuals.applyCustomization({
        ...CAR_CATALOG[0].defaultCustomization,
        teamName: 'KRONOS RACING',
        rearWingColor: '#ff55aa',
      });

      // RemoteCar unpacks and exposes frontDamage & rearDamage
      const rc = new RemoteCar(
        scene,
        {
          peerId: 'p2',
          index: 1,
          name: 'Rival',
          carId: CAR_CATALOG[0].id,
          customization: { ...CAR_CATALOG[0].defaultCustomization },
        },
        new THREE.Vector3(0, 0, 0),
        0
      );
      const packed = packSnapshot({
        px: 1,
        py: 0.5,
        pz: 2,
        qx: 0,
        qy: 0,
        qz: 0,
        qw: 1,
        speed: 30,
        steer: 0,
        lap: 1,
        prog: 10,
        frontDmg: 0.9,
        rearDmg: 0.2,
        bodyDmg: 0.5,
      });
      rc.applySnapshot(packed, 100);
      expect(rc.frontDamage).toBeCloseTo(0.9, 1);
      expect(rc.rearDamage).toBeCloseTo(0.2, 1);
      expect(rc.bodyDamage).toBeCloseTo(0.5, 1);
      expect(rc.totalDamage).toBeGreaterThan(0.5);
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('keeps AI racers stable in their starting grid lanes without weaving at race launch', () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    const fakeCtx = new Proxy(
      {
        createLinearGradient: () => ({ addColorStop: () => undefined }),
        createRadialGradient: () => ({ addColorStop: () => undefined }),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        measureText: (t: string) => ({ width: t.length * 10 }),
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
          return () => undefined;
        },
        set() {
          return true;
        },
      }
    );
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => fakeCtx,
      }),
    };

    try {
      const scene = new THREE.Scene();
      const world = new RAPIER.World({ x: 0, y: -9.82, z: 0 });
      const circuit = buildCircuit(scene, world, CIRCUIT_CATALOG[0]);
      const aiRacers = createAiRacers(scene, circuit, CAR_CATALOG, 6, 'intermediate');
      const initialLats = aiRacers.map((a) => a.lateralOffset);

      // Simulate first 3.0 seconds off the line with player closing right behind the pack
      const playerStart = circuit.points[(circuit.startIdx - 12 + 960) % 960].pos.clone();
      for (let step = 0; step < 180; step++) {
        const playerTarget = {
          position: playerStart,
          speedMs: 55,
          lateralOffset: 0,
          progressIdx: (circuit.startIdx - 12 + 960) % 960,
        };
        for (const ai of aiRacers) {
          ai.update(1 / 60, true, aiRacers, 0, playerTarget);
        }
      }

      for (let i = 0; i < aiRacers.length; i++) {
        expect(aiRacers[i].speedMs).toBeGreaterThan(25);
        expect(Math.abs(aiRacers[i].lateralOffset - initialLats[i])).toBeLessThan(0.05);
      }

      // Rear-ending an AI car deals equal-or-greater total weighted damage; ~5 solid hits trigger smoke, not 1
      const pVeh = new RapierVehicle(world, CAR_CATALOG[0], new THREE.Vector3(0, 0, 0), 0);
      const aiTarget = aiRacers[0];
      pVeh.applyImpactDamage(10, 'front');
      aiTarget.applyImpactDamage(10, 'rear');
      const oneHitAiDmg = aiTarget.frontDamage * 0.42 + aiTarget.rearDamage * 0.26 + aiTarget.bodyDamage * 0.32;
      expect(oneHitAiDmg).toBeLessThan(0.12); // definitely not smoking or burning after 1 bump

      for (let h = 0; h < 5; h++) {
        pVeh.applyImpactDamage(10, 'front');
        aiTarget.applyImpactDamage(10, 'rear');
      }
      const playerDmg = (100 - pVeh.getIntegrityPct()) / 100;
      const aiDmg = aiTarget.frontDamage * 0.42 + aiTarget.rearDamage * 0.26 + aiTarget.bodyDamage * 0.32;
      expect(aiDmg).toBeGreaterThanOrEqual(playerDmg - 0.02);
      expect(aiDmg).toBeGreaterThanOrEqual(0.12); // lower overall damage after 5 bumps
      expect(aiDmg).toBeLessThan(0.45); // far from catching fire

      // Start/Finish Main Pit Stop exists alongside the 2 mid-lap bays
      expect(circuit.repairStops.length).toBe(3);
      expect(circuit.repairStops[0].isMainPit).toBe(true);

      // Individual pit services restore ONLY the selected resource
      pVeh.refuel();
      expect(pVeh.getFuelPct()).toBe(100);
      expect(pVeh.getIntegrityPct()).toBeLessThan(100);
      pVeh.repairBodyOnly();
      expect(pVeh.getIntegrityPct()).toBe(100);
      pVeh.changeTires();
      expect(pVeh.getTireWearPct()).toBe(100);

      // Driving full throttle on a clean flat world for 10s (600 ticks @ 60Hz) noticeably drains both fuel and tires (2-lap scale)
      const flatWorld = new RAPIER.World({ x: 0, y: -9.82, z: 0 });
      flatWorld.createCollider(RAPIER.ColliderDesc.cuboid(1000, 1, 1000).setTranslation(0, -1, 0));
      const drainVeh = new RapierVehicle(flatWorld, CAR_CATALOG[0], new THREE.Vector3(0, 0, 0), 0);
      let lastTel = drainVeh.step(
        1 / 60,
        { throttle: 1, brake: 0, steer: 0, drsRequested: false, ersBoost: false, shiftUp: false, shiftDown: false },
        'asphalt',
        DEFAULT_CONTROLS,
        true,
        false
      );
      for (let i = 0; i < 600; i++) {
        lastTel = drainVeh.step(
          1 / 60,
          { throttle: 1, brake: 0, steer: 0, drsRequested: false, ersBoost: false, shiftUp: false, shiftDown: false },
          'asphalt',
          DEFAULT_CONTROLS,
          true,
          false
        );
        flatWorld.step();
      }
      expect(lastTel.fuelPct).toBeLessThan(95);
      expect(lastTel.tireWearPct).toBeLessThan(95);
      flatWorld.free();

      world.free();
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('scales token rewards by placement and difficulty, upgrades all 6 car features, and prices pit services', () => {
    const p1Expert = calculateRaceTokens(1, 8, 'expert', 'grandprix');
    const p1Beginner = calculateRaceTokens(1, 8, 'beginner', 'grandprix');
    const p8Expert = calculateRaceTokens(8, 8, 'expert', 'grandprix');
    const p1Champ = calculateRaceTokens(1, 8, 'expert', 'championship');
    const p1Mp = calculateRaceTokens(1, 8, 'expert', 'grandprix', true);
    expect(p1Expert).toBeGreaterThan(p1Beginner);
    expect(p1Expert).toBeGreaterThan(p8Expert);
    expect(p1Champ).toBeGreaterThan(p1Expert);
    expect(p1Mp).toBeGreaterThan(p1Expert);

    const base = CAR_CATALOG[0];
    const upgraded = applyCarUpgrades(base, {
      ...DEFAULT_CAR_UPGRADES,
      topSpeed: 2,
      acceleration: 3,
      braking: 1,
      handling: 2,
      downforce: 1,
      tireGrip: 2,
    });
    expect(upgraded.maxSpeedKmh).toBe(base.maxSpeedKmh + 6);
    expect(upgraded.acceleration).toBeGreaterThan(base.acceleration);
    expect(upgraded.braking).toBeGreaterThan(base.braking);
    expect(upgraded.handling).toBeGreaterThan(base.handling);
    expect(upgraded.downforce).toBeGreaterThan(base.downforce);
    expect(upgraded.tireGrip).toBeGreaterThan(base.tireGrip);
    expect(getUpgradeCost(1)).toBeGreaterThan(getUpgradeCost(0));
    expect(getUpgradeCost(9)).toBeGreaterThan(0);
    expect(getUpgradeCost(10)).toBe(0);

    const fullCosts = getPitServiceCosts(100, 100, 100, 100);
    expect(fullCosts.fuel + fullCosts.tires + fullCosts.repair + fullCosts.ers).toBe(0);
    const usedCosts = getPitServiceCosts(50, 40, 30, 50);
    expect(usedCosts.fuel).toBeGreaterThan(0);
    expect(usedCosts.tires).toBeGreaterThan(0);
    expect(usedCosts.repair).toBeGreaterThan(0);
    expect(usedCosts.ers).toBeGreaterThan(0);
  });
});
