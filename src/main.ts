import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  CameraMode,
  CarCustomization,
  DifficultyLevel,
  GameMode,
  GraphicsQuality,
  TimeOfDay,
  WeatherType,
} from './types';
import { CAR_CATALOG, getCarSpecById } from './vehicles/CarCatalog';
import {
  buildFormulaCarMesh,
  ensureCarModelForSpec,
  FormulaCarVisuals,
  preloadActiveCarFirst,
} from './vehicles/FormulaCarMesh';
import { buildTowTruckMesh } from './vehicles/TowTruckMesh';
import { RapierVehicle, VehicleTelemetry } from './physics/RapierVehicle';
import { evaluateSlipstreamWake } from './physics/AeroWake';
import { CollisionCarState, resolveCarCollisions } from './physics/CarCollisions';
import { BARRIER_OFFSET, buildCircuit, CIRCUIT_CATALOG, CircuitBuildResult, RepairStopZone, TRACK_SAMPLES } from './tracks/CircuitBuilder';
import { buildEnvironment, EnvironmentController } from './environment/EnvironmentBuilder';
import { CameraController } from './cameras/CameraController';
import { WeatherSystem } from './weather/WeatherSystem';
import { ParticleSystem } from './rendering/ParticleSystem';
import { SpeedWindEffect } from './rendering/SpeedWindEffect';
import { TireMarkSystem } from './rendering/TireMarkSystem';
import { createBroadcastPostFxPass } from './rendering/PostFxPass';
import { SoundEngine } from './audio/SoundEngine';
import { InputManager } from './controls/InputManager';
import { GarageShowroom } from './customization/GaragePreview';
import { AiRacer, createAiRacers, PlayerObstructionTarget } from './ai/AiDriver';
import { ReplayRecorder } from './replay/ReplayRecorder';
import { UPDATE_LOG_ENTRIES } from './data/updateLog';
import {
  applyCarUpgrades,
  calculateRaceTokens,
  getPitServiceCosts,
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  UpgradeKey,
} from './data/economy';
import { getPresetGraphics, StorageManager } from './storage/StorageManager';
import { NetSession } from './multiplayer/NetSession';
import { RemoteCar } from './multiplayer/RemoteCar';
import {
  clampAiCountForPlayers,
  gridSlotForPlayer,
  NET_SEND_HZ,
  NetPlayerInfo,
  NetRaceSettings,
  normalizeRoomCode,
  packSnapshot,
  rankRacers,
  sanitizePlayerName,
  unpackSnapshot,
} from './multiplayer/protocol';

type AppState = 'loading' | 'menu' | 'racing' | 'paused' | 'replay';

// --- DOM Helpers ---
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game-canvas');
const minimapCanvas = $<HTMLCanvasElement>('minimap-canvas');
const minimapCtx = minimapCanvas.getContext('2d')!;
let ersChargePct = 100;

const loadingScreen = $('loading-screen');
const loadingProgress = $('loading-progress');
const loadingStatus = $('loading-status');
const menuScreen = $('menu-screen');
const hud = $('hud');
const pauseOverlay = $('pause-overlay');
const resultsOverlay = $('results-overlay');
const replayBar = $('replay-bar');

const lightsGantry = $('lights-gantry');
const lightBulbs = [1, 2, 3, 4, 5].map((n) => $(`light-${n}`));

// Build 15 angled RPM shift LEDs
const rpmLedsContainer = $('rpm-leds');
const rpmLeds: HTMLDivElement[] = [];
for (let i = 0; i < 15; i++) {
  const led = document.createElement('div');
  led.className = 'rpm-led';
  rpmLedsContainer.appendChild(led);
  rpmLeds.push(led);
}

// --- Settings & Persistent State ---
let graphics = StorageManager.getGraphicsSettings();
let audioSettings = StorageManager.getAudioSettings();
let controlSettings = StorageManager.getControlSettings();
let selectedCarId = StorageManager.getSelectedCarId(CAR_CATALOG[0].id);
let currentCustomization: CarCustomization = StorageManager.getCarCustomization(
  selectedCarId,
  getCarSpecById(selectedCarId).defaultCustomization
);

let selectedCircuitId = CIRCUIT_CATALOG[0].id;
let selectedMode: GameMode = 'grandprix';
let raceLaps = 3;
let aiCount = 7;
let difficulty: DifficultyLevel = 'intermediate';
let weatherType: WeatherType = 'sunny';
let timeOfDay: TimeOfDay = 'afternoon';

// --- Three.js Renderer & Scene ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: graphics.antiAliasing, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * graphics.renderScale);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = graphics.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.28;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const studioEnvTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = studioEnvTexture;
scene.environmentIntensity = 1.05;

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.15, 1600);

// HDR Post-processing (RenderPass + GTAO contact AO + subtle UnrealBloomPass + AgX OutputPass + Broadcast Grade)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtaoPass.output = GTAOPass.OUTPUT.Default;
gtaoPass.updateGtaoMaterial({
  radius: 0.42,
  distanceExponent: 1.8,
  thickness: 1.4,
  scale: 1.0,
  samples: 12,
  distanceFallOff: 0.9,
});
gtaoPass.updatePdMaterial({
  lumaPhi: 10,
  depthPhi: 2,
  normalPhi: 3,
  radius: 4,
  radiusExponent: 1,
  rings: 2,
  samples: 8,
});
// GTAO contact AO is expensive on integrated GPUs — enable only on Ultra preset for smooth FPS everywhere
gtaoPass.enabled = graphics.quality === 'ultra';
// Exclude sprites, sky dome, particles, and transparent billboards (clouds, sun glow, fences, decals)
// from GTAO's overrideMaterial depth/normal pre-pass so they never cast dark rectangular AO boxes!
const origGtaoRender = gtaoPass.render.bind(gtaoPass);
gtaoPass.render = (rend, writeBuffer, readBuffer, deltaTime, maskActive) => {
  const hidden: THREE.Object3D[] = [];
  scene.traverse((obj) => {
    if (!obj.visible) return;
    if ((obj as THREE.Sprite).isSprite || (obj as THREE.Points).isPoints || obj.name === 'atmospheric-sky') {
      obj.visible = false;
      hidden.push(obj);
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (mat && (mat.transparent || mat.depthWrite === false)) {
        obj.visible = false;
        hidden.push(obj);
      }
    }
  });
  try {
    origGtaoRender(rend, writeBuffer, readBuffer, deltaTime, maskActive);
  } finally {
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
  }
};
composer.addPass(gtaoPass);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.045,
  0.24,
  1.35
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const postFxPass = createBroadcastPostFxPass();
composer.addPass(postFxPass);

const hemiLight = new THREE.HemisphereLight(0x85beff, 0x262420, 0.35);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff5dc, 3.6);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(graphics.quality === 'ultra' ? 2048 : 1024, graphics.quality === 'ultra' ? 2048 : 1024);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 300;
const shadowBounds = 44; // Tight 88m×88m frustum tracking the car (~4cm crisp shadows!)
sunLight.shadow.camera.left = -shadowBounds;
sunLight.shadow.camera.right = shadowBounds;
sunLight.shadow.camera.top = shadowBounds;
sunLight.shadow.camera.bottom = -shadowBounds;
sunLight.shadow.bias = -0.0004;
sunLight.shadow.normalBias = 0.025;
scene.add(sunLight, sunLight.target);

const fireLight = new THREE.PointLight(0xff6a14, 0, 9.0, 1.6);
fireLight.name = 'car-fire-light';
scene.add(fireLight);

const towTruck = buildTowTruckMesh();
scene.add(towTruck.root);

function pickDamageEmitLocalOffset(frontDmg: number, rearDmg: number, bodyDmg: number): THREE.Vector3 {
  if (rearDmg > frontDmg + 0.15) {
    // Car was primarily rear-ended: emit from rear bodywork / exhaust cover
    return new THREE.Vector3(
      (Math.random() - 0.5) * 0.38,
      0.08 + Math.random() * 0.08,
      -1.05 - Math.random() * 0.55
    );
  }
  if (bodyDmg > 0.68 && Math.random() < 0.18) {
    // Secondary damaged front-sidepod radiator wisp
    return new THREE.Vector3(
      (Math.random() < 0.5 ? -1 : 1) * (0.38 + Math.random() * 0.16),
      0.02 + Math.random() * 0.06,
      0.25 + Math.random() * 0.65
    );
  }
  // Default & forward/wall/bumper collisions: emit directly from the smashed front nosecone & front bulkhead
  const zFront = 1.28 + Math.random() * 0.82;
  const yFront = THREE.MathUtils.lerp(0.06, -0.13, (zFront - 1.28) / 0.82);
  const xFront = (Math.random() - 0.5) * (zFront < 1.65 ? 0.46 : 0.30);
  return new THREE.Vector3(xFront, yFront, zFront);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// --- Subsystems ---
const cameraController = new CameraController();
cameraController.setCockpitFov(controlSettings.cockpitFov);
const weatherSystem = new WeatherSystem(scene, renderer, pmrem, studioEnvTexture, sunLight, hemiLight);
const particleSystem = new ParticleSystem(scene);
const speedWindEffect = new SpeedWindEffect(scene);
const tireMarkSystem = new TireMarkSystem(scene);
const soundEngine = new SoundEngine(audioSettings);
const garageShowroom = new GarageShowroom(scene, canvas);
const replayRecorder = new ReplayRecorder();

let rapierReadyPromise: Promise<void> | null = null;
function ensureRapierReady(): Promise<void> {
  if (!rapierReadyPromise) {
    rapierReadyPromise = RAPIER.init();
  }
  return rapierReadyPromise;
}
let appState: AppState = 'loading';
let rapierWorld: RAPIER.World | null = null;
let circuit: CircuitBuildResult | null = null;
let envController: EnvironmentController | null = null;
let playerVehicle: RapierVehicle | null = null;
let playerVisuals: FormulaCarVisuals | null = null;
let aiRacers: AiRacer[] = [];
let remoteCars = new Map<string, RemoteCar>();
let pendingAiSnapshots: number[][] | null = null;
let lastNetSendMs = 0;
let localRaceFinished = false;
let localFinishTimeSec = 0;
let mpDriverName = sanitizePlayerName(
  (typeof localStorage !== 'undefined' && localStorage.getItem('apexgp_mp_name')) ||
    currentCustomization.teamName ||
    'Driver'
);
let ghostVisuals: FormulaCarVisuals | null = null;
let bestLapGhostFrames: Array<{ px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number }> = [];
let currentLapGhostBuffer: typeof bestLapGhostFrames = [];

// Race Timing State
let canDrive = false;
let lightTimers: number[] = [];
let raceElapsedSec = 0;
let lap = 1;
let lapTime = 0;
let bestLap: number | null = null;
let lastLap: number | null = null;
let lastLapValid = true;
let lapValid = true;
let maxSector = 0;
let nearestIdx = 0;
let playerTotalProgress = 0;
let brakeHeat = 0;
let lastGearNum = 1;
let slipstreamActive = false;
let wrongDirection = false;
let wrongDirectionTimer = 0;
let stuckTimer = 0;
let lastRaceRank = 99;
let lastCollisionDamageMs = 0;
const aiCollisionDamageMs = new Map<string, number>();
let localOnFireAnnounced = false;
let activeRepairStop: RepairStopZone | null = null;
let pitMenuOpen = false;
let garagePitOpen = false;
let pitChoices = { fuel: true, tires: true, repair: true, ers: true };
let towMandatory = { fuel: false, tires: false, repair: false };
let pitServiceActive = false;
let repairTimerSec = 0;
let repairCooldownSec = 0;
let repairToastAccum = 0;
let lowFuelWarned = false;
let lowTireWarned = false;
let towActive = false;
let towTargetStop: RepairStopZone | null = null;
let towProgressFloat = 0;
let towLateralOffset = 0;
let towWheelSpin = 0;
let towToastAccum = 0;
let towReason = '';
let triggeredCheckpoints = new Set<number>();
let broadcastToastTimer: number | null = null;

function getEffectiveCarSpec(carId: string) {
  const base = getCarSpecById(carId);
  return applyCarUpgrades(base, StorageManager.getCarUpgrades(carId));
}

function updateTokenDisplays(): void {
  const bal = String(StorageManager.getTokens());
  const menuEl = document.getElementById('menu-token-count');
  const garageEl = document.getElementById('garage-token-count');
  const pitEl = document.getElementById('pit-token-count');
  if (menuEl) menuEl.textContent = bal;
  if (garageEl) garageEl.textContent = bal;
  if (pitEl) pitEl.textContent = bal;
}

function getCurrentPitStats(): { fuel: number; tires: number; integrity: number; ers: number } {
  if (garagePitOpen || !playerVehicle) {
    const res = StorageManager.getPersistedResources();
    const dmg = Math.min(1, res.frontDmg * 0.42 + res.rearDmg * 0.26 + res.bodyDmg * 0.32);
    return {
      fuel: Math.round(res.fuelPct),
      tires: Math.round(res.tireWearPct),
      integrity: Math.round((1 - dmg) * 100),
      ers: Math.round(res.ersPct),
    };
  }
  return {
    fuel: playerVehicle.getFuelPct(),
    tires: playerVehicle.getTireWearPct(),
    integrity: playerVehicle.getIntegrityPct(),
    ers: playerVehicle.getErsPct(),
  };
}

function getEffectivePitCosts(fuel: number, tires: number, integrity: number, ers: number) {
  const base = getPitServiceCosts(fuel, tires, integrity, ers);
  if (!garagePitOpen) return base;
  // Garage Pit Stop is 2× cheaper than trackside pit stops!
  return {
    fuel: base.fuel > 0 ? Math.max(1, Math.ceil(base.fuel / 2)) : 0,
    tires: base.tires > 0 ? Math.max(1, Math.ceil(base.tires / 2)) : 0,
    repair: base.repair > 0 ? Math.max(1, Math.ceil(base.repair / 2)) : 0,
    ers: base.ers > 0 ? Math.max(1, Math.ceil(base.ers / 2)) : 0,
  };
}

function refreshPitStopMenuUi(): void {
  updateTokenDisplays();
  const fOpt = $('pit-opt-fuel');
  const tOpt = $('pit-opt-tires');
  const rOpt = $('pit-opt-repair');
  const eOpt = $('pit-opt-ers');
  const stats = getCurrentPitStats();
  const curFuel = stats.fuel;
  const curTire = stats.tires;
  const curInt = stats.integrity;
  const curErs = stats.ers;
  const costs = getEffectivePitCosts(curFuel, curTire, curInt, curErs);

  // Lock any mandatory 0% services required after a tow rescue
  if (towMandatory.fuel) pitChoices.fuel = true;
  if (towMandatory.tires) pitChoices.tires = true;
  if (towMandatory.repair) pitChoices.repair = true;
  const hasMandatory = towMandatory.fuel || towMandatory.tires || towMandatory.repair;

  fOpt.classList.toggle('selected', pitChoices.fuel);
  tOpt.classList.toggle('selected', pitChoices.tires);
  rOpt.classList.toggle('selected', pitChoices.repair);
  eOpt.classList.toggle('selected', pitChoices.ers);
  fOpt.classList.toggle('locked', towMandatory.fuel);
  tOpt.classList.toggle('locked', towMandatory.tires);
  rOpt.classList.toggle('locked', towMandatory.repair);

  $('pit-stat-fuel').textContent = `${curFuel}% → 100%`;
  $('pit-stat-tires').textContent = `${curTire}% → 100%`;
  $('pit-stat-repair').textContent = `${curInt}% → 100%`;
  $('pit-stat-ers').textContent = `${curErs}% → 100%`;

  $('pit-cost-fuel').textContent = towMandatory.fuel
    ? `REQUIRED · 🪙 ${costs.fuel} TOK`
    : costs.fuel > 0 ? `🪙 ${costs.fuel} TOK` : 'FULL';
  $('pit-cost-tires').textContent = towMandatory.tires
    ? `REQUIRED · 🪙 ${costs.tires} TOK`
    : costs.tires > 0 ? `🪙 ${costs.tires} TOK` : 'FULL';
  $('pit-cost-repair').textContent = towMandatory.repair
    ? `REQUIRED · 🪙 ${costs.repair} TOK`
    : costs.repair > 0 ? `🪙 ${costs.repair} TOK` : 'FULL';
  $('pit-cost-ers').textContent = costs.ers > 0 ? `🪙 ${costs.ers} TOK` : 'FULL';

  const cancelBtn = $<HTMLButtonElement>('pit-cancel-btn');
  cancelBtn.disabled = hasMandatory;
  cancelBtn.classList.toggle('hidden', hasMandatory);

  const anySelected = pitChoices.fuel || pitChoices.tires || pitChoices.repair || pitChoices.ers;
  const totalSec = anySelected ? 1.0 : 0;
  const totalCost =
    (pitChoices.fuel ? costs.fuel : 0) +
    (pitChoices.tires ? costs.tires : 0) +
    (pitChoices.repair ? costs.repair : 0) +
    (pitChoices.ers ? costs.ers : 0);
  const balance = StorageManager.getTokens();
  const canAfford = balance >= totalCost;

  $('pit-total-time').textContent = `${totalSec.toFixed(1)}s`;
  $('pit-total-cost').textContent = `${totalCost} TOK`;
  const confirmBtn = $<HTMLButtonElement>('pit-confirm-btn');
  confirmBtn.disabled = !anySelected || !canAfford;
  if (!anySelected) {
    confirmBtn.textContent = 'Select a Service';
  } else if (!canAfford) {
    confirmBtn.textContent = `Need ${totalCost - balance} More Tokens`;
  } else {
    confirmBtn.textContent = totalCost > 0
      ? `Start Service (${totalCost} TOK · 1.0s)`
      : 'Start Pit Service (1.0s)';
  }
}

function openGaragePitStop(): void {
  activeRepairStop = null;
  garagePitOpen = true;
  pitMenuOpen = true;
  pitServiceActive = false;
  towMandatory = { fuel: false, tires: false, repair: false };
  const stats = getCurrentPitStats();
  const anyNeeded = stats.fuel < 95 || stats.tires < 95 || stats.integrity < 95 || stats.ers < 95;
  pitChoices = anyNeeded
    ? { fuel: stats.fuel < 95, tires: stats.tires < 95, repair: stats.integrity < 95, ers: stats.ers < 95 }
    : { fuel: true, tires: true, repair: true, ers: true };
  $('pitstop-kicker').textContent = 'GARAGE PIT STOP · 2× CHEAPER SERVICE';
  refreshPitStopMenuUi();
  $('pitstop-overlay').classList.remove('hidden');
}

function openPitStopMenu(stop: RepairStopZone, fromTow = false): void {
  garagePitOpen = false;
  activeRepairStop = stop;
  pitMenuOpen = true;
  pitServiceActive = false;
  const curFuel = playerVehicle ? playerVehicle.getFuelPct() : 100;
  const curTire = playerVehicle ? playerVehicle.getTireWearPct() : 100;
  const curInt = playerVehicle ? playerVehicle.getIntegrityPct() : 100;
  const curErs = playerVehicle ? playerVehicle.getErsPct() : 100;
  towMandatory = fromTow
    ? {
        fuel: curFuel <= 0,
        tires: curTire <= 0,
        repair: curInt <= 0,
      }
    : { fuel: false, tires: false, repair: false };
  // Auto-preselect whatever needs attention (or all 4 if everything is at 100% so user can easily inspect/toggle)
  const anyNeeded = curFuel < 95 || curTire < 95 || curInt < 95 || curErs < 95;
  pitChoices = anyNeeded
    ? {
        fuel: towMandatory.fuel || curFuel < 95,
        tires: towMandatory.tires || curTire < 95,
        repair: towMandatory.repair || curInt < 95,
        ers: curErs < 95,
      }
    : { fuel: true, tires: true, repair: true, ers: true };
  $('pitstop-kicker').textContent = fromTow
    ? 'TOW RESCUE · MANDATORY SERVICE FOR 0% ITEMS'
    : stop.isMainPit
    ? 'PIT LANE · START/FINISH PIT STOP'
    : 'PIT LANE · TRACKSIDE REPAIR STOP';
  refreshPitStopMenuUi();
  $('pitstop-overlay').classList.remove('hidden');
  inputManager.resetTouch();
}

function confirmPitStop(): void {
  if (!pitMenuOpen) return;
  if (!garagePitOpen && !activeRepairStop) return;
  const anySelected = pitChoices.fuel || pitChoices.tires || pitChoices.repair || pitChoices.ers;
  if (!anySelected) return;

  const stats = getCurrentPitStats();
  const costs = getEffectivePitCosts(stats.fuel, stats.tires, stats.integrity, stats.ers);
  const totalCost =
    (pitChoices.fuel ? costs.fuel : 0) +
    (pitChoices.tires ? costs.tires : 0) +
    (pitChoices.repair ? costs.repair : 0) +
    (pitChoices.ers ? costs.ers : 0);

  if (totalCost > 0 && !StorageManager.spendTokens(totalCost)) {
    refreshPitStopMenuUi();
    showBroadcastToast('INSUFFICIENT TOKENS', `NEED ${totalCost} TOK FOR PIT SERVICE`, 'amber', 2200);
    return;
  }
  updateTokenDisplays();

  if (garagePitOpen) {
    const res = StorageManager.getPersistedResources();
    StorageManager.setPersistedResources(
      pitChoices.fuel ? 100 : res.fuelPct,
      pitChoices.tires ? 100 : res.tireWearPct,
      pitChoices.ers ? 100 : res.ersPct,
      pitChoices.repair ? 0 : res.frontDmg,
      pitChoices.repair ? 0 : res.rearDmg,
      pitChoices.repair ? 0 : res.bodyDmg
    );
    garagePitOpen = false;
    pitMenuOpen = false;
    $('pitstop-overlay').classList.add('hidden');
    soundEngine.playBeep(720, 0.14, 0.14);
    showBroadcastToast('GARAGE SERVICE COMPLETE', totalCost > 0 ? `SERVICED · -${totalCost} TOK (50% OFF)` : 'CAR READY', 'green', 2200);
    return;
  }

  const totalSec = 1.0;
  pitMenuOpen = false;
  pitServiceActive = true;
  towMandatory = { fuel: false, tires: false, repair: false };
  repairTimerSec = totalSec;
  repairToastAccum = 0.25;
  $('pitstop-overlay').classList.add('hidden');
  showBroadcastToast(
    'PIT SERVICE',
    totalCost > 0 ? `SERVICING · -${totalCost} TOK` : 'SERVICING CAR · 1.0s',
    'green',
    900
  );
}

function cancelPitStop(): void {
  if (garagePitOpen) {
    garagePitOpen = false;
    pitMenuOpen = false;
    $('pitstop-overlay').classList.add('hidden');
    return;
  }
  if (!activeRepairStop) return;
  if (towMandatory.fuel || towMandatory.tires || towMandatory.repair) {
    showBroadcastToast('REQUIRED SERVICE', 'MUST RESTORE 0% ITEMS TO 100%', 'amber', 1800);
    return;
  }
  const stop = activeRepairStop;
  const qStop = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), stop.heading);
  pitMenuOpen = false;
  pitServiceActive = false;
  activeRepairStop = null;
  repairCooldownSec = 6.0;
  $('pitstop-overlay').classList.add('hidden');
  if (playerVehicle) {
    playerVehicle.resetTo(stop.rejoinPos, stop.heading);
    cameraController.snapTo(stop.rejoinPos, qStop);
  }
}

function showBroadcastToast(
  kicker: string,
  title: string,
  variant: 'red' | 'purple' | 'green' | 'amber' = 'red',
  durationMs = 2600
): void {
  const el = $('broadcast-toast');
  $('bt-kicker').textContent = kicker;
  $('bt-title').textContent = title;
  el.className = `broadcast-toast ${variant}`;
  if (broadcastToastTimer) window.clearTimeout(broadcastToastTimer);
  broadcastToastTimer = window.setTimeout(() => {
    el.classList.add('hidden');
  }, durationMs);
}

// Replay Playback State
let replayPlaying = true;
let replayIndex = 0;
let replaySpeed = 1;
let replayTargetCarIdx = 0;
const replayWheelSpins: number[] = [];

function updateReplayCarLabel(): void {
  const el = document.getElementById('rep-car-label');
  if (!el) return;
  if (replayTargetCarIdx <= 0) {
    el.textContent = 'YOU';
  } else {
    const ai = aiRacers[replayTargetCarIdx - 1];
    el.textContent = ai ? ai.name.toUpperCase() : `CAR ${replayTargetCarIdx}`;
  }
}

// FPS Counter
let fpsFrames = 0;
let fpsLastTime = performance.now();
let currentFps = 60;

// --- Input Manager ---
const inputManager = new InputManager({
  onCameraCycle: () => {
    if (appState === 'racing' || appState === 'replay') {
      const m = cameraController.cycleMode();
      $('cam-mode-label').textContent = m.toUpperCase();
    }
  },
  onCameraSelect: (idx) => {
    if (appState === 'racing' || appState === 'replay') {
      const modes: CameraMode[] = ['cockpit', 'front', 'top', 'chase'];
      cameraController.setMode(modes[idx]);
      $('cam-mode-label').textContent = modes[idx].toUpperCase();
    }
  },
  onResetCar: () => {
    if (appState === 'racing' && playerVehicle && circuit) {
      const pt = circuit.points[nearestIdx];
      const heading = Math.atan2(pt.tangent.x, pt.tangent.z);
      playerVehicle.resetTo(pt.pos, heading);
    }
  },
  onToggleMinimap: () => {
    controlSettings.showMinimap = !controlSettings.showMinimap;
    $('minimap-panel').classList.toggle('hidden', !controlSettings.showMinimap);
    StorageManager.setControlSettings(controlSettings);
  },
  onToggleRacingLine: () => {
    if (circuit) {
      circuit.racingLineMesh.visible = !circuit.racingLineMesh.visible;
    }
  },
  onTogglePause: () => {
    if (appState === 'racing') {
      if (netSession.isActive && !localRaceFinished) {
        // Online race: toggle pause drawer overlay without freezing simulation/network sync
        const opening = pauseOverlay.classList.contains('hidden');
        pauseOverlay.classList.toggle('hidden', !opening);
      } else {
        appState = 'paused';
        pauseOverlay.classList.remove('hidden');
        soundEngine.update(0.1, 0, 0, 'asphalt', false, false);
      }
    } else if (appState === 'paused' && !localRaceFinished) {
      appState = 'racing';
      pauseOverlay.classList.add('hidden');
    }
  },
});

canvas.addEventListener('wheel', (e) => {
  if (appState === 'menu') {
    garageShowroom.adjustZoom(e.deltaY);
  } else if (appState === 'racing' || appState === 'replay') {
    cameraController.adjustZoom(e.deltaY);
  }
}, { passive: true });

// --- World & Session Management ---
function clearRaceObjects(): void {
  if (rapierWorld && playerVehicle) {
    rapierWorld.removeRigidBody(playerVehicle.body);
  }
  playerVehicle = null;
  if (playerVisuals) {
    scene.remove(playerVisuals.root);
    scene.remove(playerVisuals.contactShadow);
    playerVisuals.wheels.forEach((w) => scene.remove(w));
    playerVisuals = null;
  }
  if (ghostVisuals) {
    scene.remove(ghostVisuals.root);
    ghostVisuals.wheels.forEach((w) => scene.remove(w));
    ghostVisuals = null;
  }
  aiRacers.forEach((ai) => ai.dispose(scene, rapierWorld));
  aiRacers = [];
  remoteCars.forEach((rc) => rc.dispose(scene));
  remoteCars.clear();
  pendingAiSnapshots = null;
  particleSystem.clear();
  speedWindEffect.clear();
  tireMarkSystem.clear();
  lightTimers.forEach((t) => clearTimeout(t));
  lightTimers = [];
  fireLight.intensity = 0;
  aiCollisionDamageMs.clear();
  towActive = false;
  towTargetStop = null;
  towTruck.setVisible(false);
}

function buildWorldForCircuit(circuitId: string): void {
  // Rebuild fresh Rapier world & Three.js circuit objects
  const toKeep = new Set<THREE.Object3D>([hemiLight, sunLight, sunLight.target, fireLight, towTruck.root, garageShowroom.group]);
  const keepNames = new Set([
    'atmospheric-sky',
    'daytime-sun',
    'speed-wind-effect',
    'tire-marks',
    'gravel-pebbles',
    'floor-sparks',
    'debris-endplate',
    'debris-flap',
    'debris-shard',
    'debris-strut',
    'engine-fire',
    'tow-truck',
    'thunderstorm-lightning',
  ]);
  for (let i = scene.children.length - 1; i >= 0; i--) {
    const child = scene.children[i];
    if (!toKeep.has(child) && !(child instanceof THREE.Points) && !keepNames.has(child.name)) {
      scene.remove(child);
    }
  }

  rapierWorld = new RAPIER.World({ x: 0, y: -9.82, z: 0 });
  const def = CIRCUIT_CATALOG.find((c) => c.id === circuitId) || CIRCUIT_CATALOG[0];
  circuit = buildCircuit(scene, rapierWorld, def);
  envController = buildEnvironment(scene, circuit, graphics.crowdDensity);
}

function computeGridSlotPose(
  circ: CircuitBuildResult,
  gridSlot: number,
  multiCarGrid: boolean
): { pos: THREE.Vector3; heading: number; startIdx: number; initialProgress: number } {
  const row = Math.floor(gridSlot / 2);
  const col = gridSlot % 2 === 0 ? -1 : 1;
  const stagger = multiCarGrid && col > 0 ? -1 : 0;
  const startIdx = (circ.startIdx - 3 - row * 3 + stagger + TRACK_SAMPLES) % TRACK_SAMPLES;
  const gp = circ.points[startIdx];
  const pos = gp.pos.clone().addScaledVector(gp.normal, multiCarGrid ? col * 3.2 : 0);
  const heading = Math.atan2(gp.tangent.x, gp.tangent.z);
  const initialProgress = -(row * 3 + (multiCarGrid && col > 0 ? 0.5 : 0));
  return { pos, heading, startIdx, initialProgress };
}

function getLocalMpProfile() {
  return {
    name: mpDriverName,
    carId: selectedCarId,
    customization: { ...currentCustomization },
  };
}

function buildCurrentNetSettings(): NetRaceSettings {
  return {
    circuitId: selectedCircuitId,
    laps: raceLaps,
    aiCount,
    difficulty,
    weather: weatherType,
    timeOfDay,
  };
}

function setMpStatus(text: string, isError = false): void {
  const el = document.getElementById('mp-status');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('error', Boolean(isError));
}

function syncMultiplayerLobbyUi(): void {
  const setupEl = document.getElementById('mp-setup');
  const roomEl = document.getElementById('mp-room');
  if (!setupEl || !roomEl) return;

  if (!netSession.isActive) {
    setupEl.classList.remove('hidden');
    roomEl.classList.add('hidden');
    return;
  }

  setupEl.classList.add('hidden');
  roomEl.classList.remove('hidden');
  $('mp-room-code').textContent = netSession.roomCode || '-----';

  const s = netSession.settings || buildCurrentNetSettings();
  const circ = CIRCUIT_CATALOG.find((c) => c.id === s.circuitId) || CIRCUIT_CATALOG[0];
  const effAi = clampAiCountForPlayers(s.aiCount, Math.max(1, netSession.players.length));
  $('mp-settings-summary').innerHTML = `<strong>${circ.name}</strong> • ${s.laps} Laps • ${effAi} AI (${s.difficulty}) • ${s.weather.replace('_', ' ')} (${s.timeOfDay})`;

  const listEl = $('mp-player-list');
  listEl.innerHTML = netSession.players
    .map((p, idx) => {
      const car = getCarSpecById(p.carId);
      const isYou = p.peerId === netSession.localId;
      const tags = [
        idx === 0 ? '<span class="mp-tag host">HOST</span>' : '',
        isYou ? '<span class="mp-tag you">YOU</span>' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<div class="saved-item"><span><span class="mp-player-dot" style="background:${p.customization.primaryColor}"></span><strong>${p.name}</strong> <span style="color:#94a3b8;font-size:11px;">• ${car.name}</span></span><span class="row-gap">${tags}</span></div>`;
    })
    .join('');

  const startBtn = $<HTMLButtonElement>('mp-start-btn');
  if (netSession.isHost) {
    startBtn.disabled = false;
    startBtn.textContent = `Start Online Race (${netSession.players.length}P)`;
  } else {
    startBtn.disabled = true;
    startBtn.textContent = 'Waiting for Host…';
  }
}

function persistCurrentResourcesAndReplay(): void {
  if (playerVehicle) {
    StorageManager.setPersistedResources(playerVehicle.getFuelPct(), playerVehicle.getTireWearPct(), playerVehicle.getErsPct(), playerVehicle.frontWingDamage, playerVehicle.rearWingDamage, playerVehicle.chassisDamage);
  }
  if (replayRecorder.getFrameCount() >= 5) {
    const spec = getCarSpecById(selectedCarId);
    replayRecorder.saveCurrentRace({
      circuitName: circuit?.definition.name || 'Circuit',
      carName: spec.name,
      mode: selectedMode,
      durationSec: raceElapsedSec,
    });
    renderReplayList();
  }
}

function renderReplayList(): void {
  const listEl = document.getElementById('replay-list');
  if (!listEl) return;
  const saved = replayRecorder.getSavedReplays();
  if (saved.length === 0) {
    listEl.innerHTML = '<div style="color:#64748b;font-size:12px;">No saved replays yet. Race to record up to your last 5 races!</div>';
    return;
  }
  listEl.innerHTML = '';
  saved.forEach((rep, idx) => {
    const row = document.createElement('div');
    row.className = 'saved-item';
    row.innerHTML = `
      <div>
        <strong>#${idx + 1} · ${rep.circuitName}</strong>
        <div style="font-size:11px;color:#94a3b8;">${rep.carName} • ${rep.mode} • ${formatTime(rep.durationSec)} • ${rep.date}</div>
      </div>
      <button type="button" class="btn-secondary" style="padding:5px 12px;font-size:11px;">Watch</button>
    `;
    const watchBtn = row.querySelector('button');
    watchBtn?.addEventListener('click', () => {
      if (replayRecorder.loadSavedReplay(rep.id)) {
        startReplayPlayback();
      }
    });
    listEl.appendChild(row);
  });
}

function returnToMenuOverlay(openPanelId: string | null = null): void {
  persistCurrentResourcesAndReplay();
  appState = 'menu';
  canDrive = false;
  $('app').classList.remove('in-race');
  garageShowroom.group.visible = true;
  weatherSystem.setMenuMode(true);
  pauseOverlay.classList.add('hidden');
  resultsOverlay.classList.add('hidden');
  $('pitstop-overlay').classList.add('hidden');
  pitMenuOpen = false;
  pitServiceActive = false;
  activeRepairStop = null;
  inputManager.resetTouch();
  replayBar.classList.add('hidden');
  lightsGantry.classList.add('hidden');
  hud.classList.add('hidden');
  menuScreen.classList.remove('hidden');
  soundEngine.update(0.1, 0, 0, 'asphalt', false, false);
  fireLight.intensity = 0;
  towActive = false;
  towTargetStop = null;
  towTruck.setVisible(false);
  garageShowroom.showCar(getCarSpecById(selectedCarId), currentCustomization);
  syncMultiplayerLobbyUi();
  openMenuPanel(openPanelId);
}

const netSession = new NetSession(getLocalMpProfile(), {
  onLobbyChanged: () => {
    syncMultiplayerLobbyUi();
  },
  onRaceStart: (players, settings) => {
    startOnlineRaceSession(players, settings);
  },
  onRemoteState: (peerId, packed) => {
    remoteCars.get(peerId)?.applySnapshot(packed, performance.now());
  },
  onAiState: (cars) => {
    pendingAiSnapshots = cars;
  },
  onRemoteFinished: (peerId, prog, timeSec) => {
    const rc = remoteCars.get(peerId);
    if (rc && !rc.finished) {
      rc.finished = true;
      rc.finishTimeSec = timeSec;
      rc.totalProgress = Math.max(rc.totalProgress, prog);
      showBroadcastToast('CHEQUERED FLAG', `${rc.name.toUpperCase()} FINISHED!`, 'amber', 2400);
    }
  },
  onPlayerLeft: (peerId, name) => {
    const rc = remoteCars.get(peerId);
    if (rc) {
      rc.dispose(scene);
      remoteCars.delete(peerId);
    }
    showBroadcastToast('DRIVER DISCONNECTED', `${name.toUpperCase()} LEFT`, 'amber', 2200);
  },
  onRaceEnded: () => {
    if (appState !== 'menu') {
      returnToMenuOverlay('panel-multiplayer');
      setMpStatus('Host returned the lobby to menu. Ready for next race.');
    }
  },
  onStatus: (text, isError) => {
    setMpStatus(text, isError);
    syncMultiplayerLobbyUi();
  },
  onDisconnected: (reason) => {
    clearRaceObjects();
    if (appState !== 'menu') {
      returnToMenuOverlay('panel-multiplayer');
    } else {
      syncMultiplayerLobbyUi();
    }
    setMpStatus(reason, true);
  },
});

function startOnlineRaceSession(players: NetPlayerInfo[], settings: NetRaceSettings): void {
  selectedCircuitId = settings.circuitId;
  selectedMode = 'grandprix';
  raceLaps = settings.laps;
  difficulty = settings.difficulty;
  weatherType = settings.weather;
  timeOfDay = settings.timeOfDay;
  updateMenuSummary();
  renderCircuitList();

  void (async () => {
    const uniqueSpecs = new Map<string, ReturnType<typeof getCarSpecById>>();
    uniqueSpecs.set(selectedCarId, getCarSpecById(selectedCarId));
    for (const p of players) {
      uniqueSpecs.set(p.carId, getCarSpecById(p.carId));
    }
    await Promise.all([
      ensureRapierReady(),
      ...Array.from(uniqueSpecs.values()).map((sp) => ensureCarModelForSpec(sp)),
    ]);
    startRaceSessionReady(players, settings);
  })();
}

function startRaceSession(): void {
  if (netSession.isActive) {
    if (netSession.isHost) {
      netSession.setSettings(buildCurrentNetSettings());
      netSession.startRace();
    } else {
      openMenuPanel('panel-multiplayer');
      setMpStatus('Waiting for the host to start the online race…');
    }
    return;
  }
  void (async () => {
    await Promise.all([
      ensureRapierReady(),
      ensureCarModelForSpec(getCarSpecById(selectedCarId)),
    ]);
    startRaceSessionReady();
  })();
}

function startRaceSessionReady(onlinePlayers?: NetPlayerInfo[], onlineSettings?: NetRaceSettings): void {
  soundEngine.playStartup();
  garageShowroom.group.visible = false; // Prevent garage DirectionalLights from illuminating the race circuit!
  $('app').classList.add('in-race');
  menuScreen.classList.add('hidden');
  resultsOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  replayBar.classList.add('hidden');
  hud.classList.remove('hidden');

  if (!circuit || circuit.definition.id !== selectedCircuitId || !rapierWorld) {
    buildWorldForCircuit(selectedCircuitId);
  }

  clearRaceObjects();

  const world = rapierWorld!;
  const circ = circuit!;
  const spec = getEffectiveCarSpec(selectedCarId);

  weatherSystem.configure(weatherType, timeOfDay, graphics.drawDistance);
  const raceSnowiness = weatherSystem.getSnowiness();
  circ.setWetness(weatherSystem.getWetness());
  circ.setSnowiness(raceSnowiness);
  envController?.setSnowiness(raceSnowiness);

  const isOnline = Boolean(onlinePlayers && onlinePlayers.length > 0);
  const humanCount = isOnline ? onlinePlayers!.length : 1;
  const activeAiCount = isOnline
    ? clampAiCountForPlayers(onlineSettings?.aiCount ?? aiCount, humanCount)
    : selectedMode === 'practice' || selectedMode === 'timetrial' || selectedMode === 'qualifying'
    ? 0
    : aiCount;
  const multiCarGrid = activeAiCount + humanCount > 1;

  const meInfo = isOnline
    ? onlinePlayers!.find((p) => p.peerId === netSession.localId) || onlinePlayers![0]
    : null;
  const myGridSlot = isOnline ? gridSlotForPlayer(meInfo!.index, activeAiCount) : activeAiCount;
  const mySpawn = computeGridSlotPose(circ, myGridSlot, multiCarGrid);
  const startPos = mySpawn.pos;
  const startHeading = mySpawn.heading;
  const startIdx = mySpawn.startIdx;

  playerVehicle = new RapierVehicle(world, spec, startPos, startHeading);
  // Carry over fuel, tire health, DRS/ERS boost charge & damage from the previous race
  const savedRes = StorageManager.getPersistedResources();
  playerVehicle.setResources(savedRes.fuelPct, savedRes.tireWearPct, savedRes.ersPct);
  playerVehicle.frontWingDamage = savedRes.frontDmg;
  playerVehicle.rearWingDamage = savedRes.rearDmg;
  playerVehicle.chassisDamage = savedRes.bodyDmg;
  playerVisuals = buildFormulaCarMesh(spec);
  playerVisuals.applyCustomization(currentCustomization);
  playerVisuals.setTireWearVisual(savedRes.tireWearPct, Math.min(1, savedRes.frontDmg * 0.42 + savedRes.rearDmg * 0.26 + savedRes.bodyDmg * 0.32));
  playerVisuals.setDamageState(savedRes.frontDmg, savedRes.rearDmg, savedRes.bodyDmg);
  playerVisuals.setSnowiness(raceSnowiness);
  scene.add(playerVisuals.root);
  scene.add(playerVisuals.contactShadow);
  playerVisuals.wheels.forEach((w) => scene.add(w));

  // Spawn remote human friends on their assigned grid slots
  if (isOnline && onlinePlayers) {
    for (const p of onlinePlayers) {
      if (p.peerId === netSession.localId) continue;
      const slot = gridSlotForPlayer(p.index, activeAiCount);
      const pose = computeGridSlotPose(circ, slot, multiCarGrid);
      const spawnElevated = pose.pos.clone();
      spawnElevated.y += 0.55;
      const rc = new RemoteCar(scene, p, spawnElevated, pose.heading);
      rc.visuals.setSnowiness(raceSnowiness);
      rc.totalProgress = pose.initialProgress;
      remoteCars.set(p.peerId, rc);
    }
  }

  // Ghost car for Time Trial
  if (!isOnline && selectedMode === 'timetrial' && bestLapGhostFrames.length > 0) {
    ghostVisuals = buildFormulaCarMesh(spec);
    ghostVisuals.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = (obj as THREE.Mesh).material as THREE.Material;
        m.transparent = true;
        m.opacity = 0.38;
      }
    });
    scene.add(ghostVisuals.root);
  }

  // AI Racers (with kinematic Rapier colliders)
  if (activeAiCount > 0) {
    aiRacers = createAiRacers(
      scene,
      circ,
      CAR_CATALOG,
      activeAiCount,
      difficulty,
      world,
      selectedMode === 'championship'
    );
    for (const ai of aiRacers) ai.visuals.setSnowiness(raceSnowiness);
  }

  // Reset timing
  raceElapsedSec = 0;
  lap = 1;
  lapTime = 0;
  bestLap = StorageManager.getBestLap(circ.definition.id);
  lastLap = null;
  lastLapValid = true;
  lapValid = true;
  maxSector = 0;
  nearestIdx = startIdx;
  playerTotalProgress = mySpawn.initialProgress;
  localRaceFinished = false;
  localFinishTimeSec = 0;
  lastNetSendMs = 0;
  brakeHeat = 0;
  lastGearNum = 1;
  ersChargePct = savedRes.ersPct;
  slipstreamActive = false;
  wrongDirection = false;
  wrongDirectionTimer = 0;
  stuckTimer = 0;
  localOnFireAnnounced = false;
  activeRepairStop = null;
  pitMenuOpen = false;
  pitServiceActive = false;
  repairTimerSec = 0;
  repairCooldownSec = 0;
  repairToastAccum = 0;
  lowFuelWarned = false;
  lowTireWarned = false;
  towActive = false;
  towTargetStop = null;
  towTruck.setVisible(false);
  triggeredCheckpoints.clear();
  $('pitstop-overlay').classList.add('hidden');
  $('wrong-direction-sign').classList.add('hidden');
  $('stuck-banner').classList.add('hidden');
  currentLapGhostBuffer = [];
  replayRecorder.clear();

  $('hud-mode-badge').textContent = isOnline ? `ONLINE · ${netSession.roomCode}` : selectedMode.toUpperCase();
  $('hud-map-title').textContent = circ.definition.name.toUpperCase();
  $('minimap-panel').classList.toggle('hidden', !controlSettings.showMinimap);
  cameraController.snapTo(startPos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), startHeading));
  $('cam-mode-label').textContent = cameraController.mode.toUpperCase();

  appState = 'racing';

  if (!isOnline && selectedMode === 'practice') {
    canDrive = true;
    lightsGantry.classList.add('hidden');
  } else {
    runLightsCountdown(isOnline);
  }
}

function runLightsCountdown(deterministic = false): void {
  canDrive = false;
  lightBulbs.forEach((b) => b.classList.remove('on'));
  lightsGantry.classList.remove('hidden');

  for (let i = 0; i < 5; i++) {
    const id = window.setTimeout(() => {
      lightBulbs[i].classList.add('on');
      soundEngine.playBeep(420, 0.14, 0.12);
    }, (i + 1) * 550);
    lightTimers.push(id);
  }

  const holdDelay = deterministic ? 650 : 450 + Math.random() * 550;
  const goId = window.setTimeout(() => {
    lightBulbs.forEach((b) => b.classList.remove('on'));
    soundEngine.playBeep(780, 0.25, 0.16);
    canDrive = true;
    lastRaceRank = aiRacers.length + remoteCars.size + 1;
    showBroadcastToast(
      netSession.isActive ? 'ONLINE GRAND PRIX' : 'GRAND PRIX START',
      'LIGHTS OUT AND AWAY WE GO!',
      'red',
      2400
    );
    const hideId = window.setTimeout(() => lightsGantry.classList.add('hidden'), 550);
    lightTimers.push(hideId);
  }, 5 * 550 + holdDelay);
  lightTimers.push(goId);
}

function finishSession(position: number): void {
  canDrive = false;
  localRaceFinished = true;
  localFinishTimeSec = raceElapsedSec;
  if (!netSession.isActive) {
    appState = 'paused';
  }
  soundEngine.update(0.1, 0, 0, 'asphalt', false, false);

  const spec = getEffectiveCarSpec(selectedCarId);
  const circName = circuit?.definition.name || 'Circuit';
  persistCurrentResourcesAndReplay();

  const totalCars = Math.max(1, aiRacers.length + remoteCars.size + 1);
  const earnedTokens = calculateRaceTokens(
    position,
    totalCars,
    difficulty,
    selectedMode,
    netSession.isActive
  );
  const newBalance = StorageManager.addTokens(earnedTokens);
  updateTokenDisplays();

  if (bestLap !== null) {
    StorageManager.addLeaderboardEntry({
      id: `${Date.now()}`,
      playerName: currentCustomization.teamName || 'Player',
      carName: spec.name,
      circuitName: circName,
      fastestLapSec: bestLap,
      totalTimeSec: raceElapsedSec,
      position,
      difficulty,
      weather: weatherType,
      date: new Date().toLocaleDateString(),
    });
  }

  if (selectedMode === 'championship') {
    const ptsTable = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
    const earned = ptsTable[position - 1] || 0;
    const standings = StorageManager.getChampionshipStandings();
    const existing = standings.find((s) => s.isPlayer);
    if (existing) existing.points += earned;
    else standings.push({ name: 'You', team: currentCustomization.teamName, points: earned, isPlayer: true });
    standings.sort((a, b) => b.points - a.points);
    StorageManager.setChampionshipStandings(standings);
  }

  $('results-title').textContent = selectedMode === 'grandprix' || selectedMode === 'championship'
    ? `Finished P${position}`
    : 'Session Complete';
  $('results-summary').innerHTML = `
    <div><strong>Car:</strong> ${spec.name}</div>
    <div><strong>Circuit:</strong> ${circName}</div>
    <div><strong>Position:</strong> P${position} / ${totalCars} (${difficulty})</div>
    <div><strong>Fastest Lap:</strong> ${formatTime(bestLap)}</div>
    <div><strong>Total Time:</strong> ${formatTime(raceElapsedSec)}</div>
    <div class="token-reward-line mono"><strong>Tokens Earned:</strong> +${earnedTokens} TOK &nbsp;·&nbsp; Balance: ${newBalance} TOK</div>
  `;
  resultsOverlay.classList.remove('hidden');
}

function formatTime(sec: number | null): string {
  if (sec === null) return '--:--.---';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  const whole = Math.floor(s);
  const ms = Math.floor((s - whole) * 1000);
  return `${m}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

// --- Menu & UI Wiring ---
function updateMenuSummary(): void {
  const spec = getEffectiveCarSpec(selectedCarId);
  updateTokenDisplays();
  const circ = CIRCUIT_CATALOG.find((c) => c.id === selectedCircuitId) || CIRCUIT_CATALOG[0];
  $('menu-summary-car').textContent = `Car: ${spec.name}`;
  $('menu-summary-mode').textContent = `${circ.name} • ${selectedMode.toUpperCase()} (${raceLaps}L)`;
  $('menu-summary-weather').textContent = `${weatherType.replace('_', ' ')} • ${timeOfDay}`;
  if (netSession.isHost) {
    netSession.setSettings(buildCurrentNetSettings());
    syncMultiplayerLobbyUi();
  }

  $('hero-car-name').textContent = spec.name;
  $('hero-team-name').textContent = currentCustomization.teamName || spec.team;
  $('hero-number').textContent = currentCustomization.racingNumber || '1';
  $('hero-car-desc').textContent = spec.description;
  $('hero-stats-mini').innerHTML = `
    <div class="hero-kpi"><span class="kpi-k">POWER</span><strong class="kpi-v mono">${spec.powerHp} HP</strong></div>
    <div class="hero-kpi"><span class="kpi-k">TOP SPEED</span><strong class="kpi-v mono">${Math.round(spec.maxSpeedKmh * 0.621371)} MPH</strong></div>
    <div class="hero-kpi"><span class="kpi-k">HANDLING</span><strong class="kpi-v mono">${spec.handling}</strong></div>
    <div class="hero-kpi"><span class="kpi-k">DOWNFORCE</span><strong class="kpi-v mono">${spec.downforce}</strong></div>
  `;
}

function renderCarList(): void {
  const listEl = $('car-list');
  listEl.innerHTML = '';
  for (const car of CAR_CATALOG) {
    const card = document.createElement('div');
    card.className = `select-card ${car.id === selectedCarId ? 'selected' : ''}`;
    card.innerHTML = `<strong>${car.name}</strong><div style="font-size:11px;color:#94a3b8;">${car.team} • ${car.powerHp} HP</div>`;
    card.onclick = () => {
      selectedCarId = car.id;
      StorageManager.setSelectedCarId(car.id);
      currentCustomization = StorageManager.getCarCustomization(car.id, car.defaultCustomization);
      syncCustomizationInputs();
      renderCarList();
      renderCarStats(car);
      updateMenuSummary();
      netSession.updateProfile(getLocalMpProfile());
      syncMultiplayerLobbyUi();
      void ensureCarModelForSpec(car).then(() => {
        if (selectedCarId === car.id) {
          garageShowroom.showCar(car, currentCustomization);
        }
      });
    };
    listEl.appendChild(card);
  }
  renderCarStats(getCarSpecById(selectedCarId));
}

function renderCarStats(car: typeof CAR_CATALOG[0]): void {
  const upgrades = StorageManager.getCarUpgrades(car.id);
  const eff = applyCarUpgrades(car, upgrades);
  const balance = StorageManager.getTokens();
  updateTokenDisplays();

  const rows: Array<{ key: UpgradeKey; label: string; val: string; pct: number }> = [
    { key: 'topSpeed', label: 'Top Speed', val: `${Math.round(eff.maxSpeedKmh * 0.621371)} mph`, pct: Math.min(100, (eff.maxSpeedKmh / 380) * 100) },
    { key: 'acceleration', label: 'Acceleration', val: `${eff.acceleration}`, pct: Math.min(100, (eff.acceleration / 120) * 100) },
    { key: 'braking', label: 'Braking', val: `${eff.braking}`, pct: Math.min(100, (eff.braking / 120) * 100) },
    { key: 'handling', label: 'Handling', val: `${eff.handling}`, pct: Math.min(100, (eff.handling / 120) * 100) },
    { key: 'downforce', label: 'Downforce', val: `${eff.downforce}`, pct: Math.min(100, (eff.downforce / 120) * 100) },
    { key: 'tireGrip', label: 'Tire Grip', val: `${eff.tireGrip}`, pct: Math.min(100, (eff.tireGrip / 120) * 100) },
  ];

  const statsEl = $('car-stats');
  statsEl.innerHTML = `
    <p style="font-size:12px;color:#cbd5e1;margin-bottom:10px;">${car.description} (${eff.weightKg} kg · ${eff.powerHp} HP)</p>
    ${rows.map((r) => {
      const lvl = upgrades[r.key] || 0;
      const isMax = lvl >= MAX_UPGRADE_LEVEL;
      const cost = getUpgradeCost(lvl);
      const canBuy = !isMax && balance >= cost;
      return `
        <div class="stat-bar-row upgrade-row">
          <span>${r.label}</span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${r.pct}%"></div></div>
          <span class="mono" style="width:70px;text-align:right;">${r.val}</span>
          <span class="upgrade-lvl mono">Lv ${lvl}/${MAX_UPGRADE_LEVEL}</span>
          <button type="button" class="upgrade-btn mono" data-upgrade-key="${r.key}" ${canBuy ? '' : 'disabled'}>
            ${isMax ? 'MAX' : `▲ ${cost}`}
          </button>
        </div>
      `;
    }).join('')}
  `;

  statsEl.querySelectorAll<HTMLButtonElement>('[data-upgrade-key]').forEach((btn) => {
    btn.onclick = () => {
      const key = btn.dataset.upgradeKey as UpgradeKey;
      const curUp = StorageManager.getCarUpgrades(car.id);
      const curLvl = curUp[key] || 0;
      if (curLvl >= MAX_UPGRADE_LEVEL) return;
      const cost = getUpgradeCost(curLvl);
      if (!StorageManager.spendTokens(cost)) return;
      curUp[key] = curLvl + 1;
      StorageManager.setCarUpgrades(car.id, curUp);
      soundEngine.playBeep(660, 0.08, 0.14);
      renderCarStats(car);
      updateMenuSummary();
    };
  });
}

function syncCustomizationInputs(): void {
  $<HTMLInputElement>('cust-primary').value = currentCustomization.primaryColor;
  $<HTMLInputElement>('cust-primary-hex').value = currentCustomization.primaryColor;
  $<HTMLInputElement>('cust-secondary').value = currentCustomization.secondaryColor;
  $<HTMLInputElement>('cust-fwing').value = currentCustomization.frontWingColor;
  $<HTMLInputElement>('cust-rwing').value = currentCustomization.rearWingColor;
  $<HTMLInputElement>('cust-rim').value = currentCustomization.rimColor;
  $<HTMLInputElement>('cust-helmet').value = currentCustomization.helmetColor;
  $<HTMLInputElement>('cust-number').value = currentCustomization.racingNumber;
  $<HTMLInputElement>('cust-team').value = currentCustomization.teamName;
  $<HTMLSelectElement>('cust-finish').value = currentCustomization.paintFinish;
  $<HTMLSelectElement>('cust-decal').value = currentCustomization.decalStyle;
}

function applyAndSaveCustomization(): void {
  StorageManager.setCarCustomization(selectedCarId, currentCustomization);
  garageShowroom.applyCustomization(currentCustomization);
  updateMenuSummary();
  netSession.updateProfile(getLocalMpProfile());
  syncMultiplayerLobbyUi();
}

function renderSavedDesigns(): void {
  const container = $('saved-designs-list');
  const designs = StorageManager.getSavedDesigns();
  if (designs.length === 0) {
    container.innerHTML = '<div style="font-size:12px;color:#64748b;">No saved designs yet.</div>';
    return;
  }
  container.innerHTML = '';
  designs.forEach((d) => {
    const row = document.createElement('div');
    row.className = 'saved-item';
    row.innerHTML = `<span>${d.name} (${d.customization.paintFinish})</span>`;
    const loadBtn = document.createElement('button');
    loadBtn.className = 'btn-secondary';
    loadBtn.textContent = 'Load';
    loadBtn.onclick = () => {
      if (d.carId && d.carId !== selectedCarId) {
        selectedCarId = d.carId;
        StorageManager.setSelectedCarId(selectedCarId);
        renderCarList();
      }
      currentCustomization = { ...d.customization };
      syncCustomizationInputs();
      applyAndSaveCustomization();
      const spec = getCarSpecById(selectedCarId);
      void ensureCarModelForSpec(spec).then(() => {
        if (selectedCarId === spec.id) {
          garageShowroom.showCar(spec, currentCustomization);
        }
      });
    };
    row.appendChild(loadBtn);
    container.appendChild(row);
  });
}

function buildCircuitMiniSvg(controlPoints: THREE.Vector3[]): string {
  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.5);
  const pts = curve.getSpacedPoints(72);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const pt of pts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }
  const w = 96;
  const h = 58;
  const pad = 7;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
  const ox = (w - spanX * scale) * 0.5 - minX * scale;
  const oz = (h - spanZ * scale) * 0.5 - minZ * scale;

  const d = pts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${(pt.x * scale + ox).toFixed(1)},${(pt.z * scale + oz).toFixed(1)}`)
    .join(' ') + ' Z';
  const start = pts[4];
  const sx = (start.x * scale + ox).toFixed(1);
  const sy = (start.z * scale + oz).toFixed(1);
  return `<svg class="circuit-mini-svg" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" /><circle cx="${sx}" cy="${sy}" r="3.2" /></svg>`;
}

function renderCircuitList(): void {
  const el = $('circuit-list');
  el.innerHTML = '';
  CIRCUIT_CATALOG.forEach((c, idx) => {
    const card = document.createElement('div');
    card.className = `select-card circuit-card ${c.id === selectedCircuitId ? 'selected' : ''}`;
    card.innerHTML = `
      <div class="circuit-card-top">
        <div class="circuit-card-info">
          <div class="circuit-round mono">R${String(idx + 1).padStart(2, '0')} · ${c.country.toUpperCase()}</div>
          <strong>${c.name}</strong>
          <div class="circuit-meta">${c.lengthLabel} • ${c.turns} Turns</div>
          <div class="circuit-insp">Modeled off ${c.inspiration}</div>
        </div>
        ${buildCircuitMiniSvg(c.controlPoints)}
      </div>
    `;
    card.onclick = () => {
      selectedCircuitId = c.id;
      renderCircuitList();
      updateMenuSummary();
    };
    el.appendChild(card);
  });
}

function renderLeaderboard(): void {
  const entries = StorageManager.getLeaderboard();
  const lbEl = $('leaderboard-table');
  if (entries.length === 0) {
    lbEl.innerHTML = '<p style="font-size:12px;color:#94a3b8;">No recorded laps yet. Complete a Time Trial or Race!</p>';
  } else {
    lbEl.innerHTML = entries.slice(0, 8).map((e, i) => `
      <div class="saved-item">
        <span>#${i + 1} ${e.playerName} • ${e.carName}</span>
        <span class="mono">${formatTime(e.fastestLapSec)}</span>
      </div>
    `).join('');
  }

  const champs = StorageManager.getChampionshipStandings();
  $('championship-table').innerHTML = champs.length === 0
    ? '<p style="font-size:12px;color:#94a3b8;">No championship points yet.</p>'
    : champs.map((s, i) => `<div class="saved-item"><span>#${i + 1} ${s.name} (${s.team})</span><strong>${s.points} PTS</strong></div>`).join('');
}

function openMenuPanel(panelId: string | null): void {
  document.querySelectorAll('.menu-panel').forEach((p) => p.classList.add('hidden'));
  document.querySelectorAll('#menu-nav .nav-btn').forEach((b) => b.classList.remove('active'));

  const heroEl = $('home-hero');
  if (!panelId) {
    heroEl.classList.remove('hidden');
    return;
  }

  heroEl.classList.add('hidden');
  $(panelId).classList.remove('hidden');
  const navMatch = document.querySelector(`#menu-nav .nav-btn[data-panel="${panelId}"]`);
  navMatch?.classList.add('active');

  if (panelId === 'panel-leaderboard') renderLeaderboard();
  if (panelId === 'panel-replay') {
    $('replay-info').textContent = replayRecorder.getFrameCount() > 0
      ? `Recorded ${replayRecorder.getFrameCount()} frames ready for playback.`
      : 'Drive a session first to record a replay.';
  }
}

// Menu Navigation
document.querySelectorAll('#menu-nav .nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = (btn as HTMLElement).dataset.action;
    if (action === 'start-race') {
      startRaceSession();
      return;
    }
    const panelId = (btn as HTMLElement).dataset.panel;
    if (!panelId) return;
    const alreadyOpen = !$(panelId).classList.contains('hidden');
    openMenuPanel(alreadyOpen ? null : panelId);
  });
});

document.querySelectorAll('[data-close-panel]').forEach((btn) => {
  btn.addEventListener('click', () => openMenuPanel(null));
});

$('btn-hero-start').addEventListener('click', () => startRaceSession());
$('hero-action-cars').addEventListener('click', () => openMenuPanel('panel-cars'));
$('hero-action-customize').addEventListener('click', () => openMenuPanel('panel-customize'));
$('hero-action-circuit').addEventListener('click', () => openMenuPanel('panel-circuit'));

// Customization listeners
$('cust-primary').addEventListener('input', (e) => {
  const val = (e.target as HTMLInputElement).value;
  currentCustomization.primaryColor = val;
  $<HTMLInputElement>('cust-primary-hex').value = val;
  applyAndSaveCustomization();
});
$('cust-primary-hex').addEventListener('change', (e) => {
  const val = (e.target as HTMLInputElement).value;
  if (/^#[0-9a-fA-F]{6}$/.test(val)) {
    currentCustomization.primaryColor = val;
    $<HTMLInputElement>('cust-primary').value = val;
    applyAndSaveCustomization();
  }
});
const bindColor = (id: string, key: keyof CarCustomization) => {
  $(id).addEventListener('input', (e) => {
    (currentCustomization[key] as string) = (e.target as HTMLInputElement).value;
    applyAndSaveCustomization();
  });
};
bindColor('cust-secondary', 'secondaryColor');
bindColor('cust-fwing', 'frontWingColor');
bindColor('cust-rwing', 'rearWingColor');
bindColor('cust-rim', 'rimColor');
bindColor('cust-helmet', 'helmetColor');

$('cust-number').addEventListener('input', (e) => {
  currentCustomization.racingNumber = (e.target as HTMLInputElement).value;
  applyAndSaveCustomization();
});
$('cust-team').addEventListener('input', (e) => {
  currentCustomization.teamName = (e.target as HTMLInputElement).value;
  applyAndSaveCustomization();
});
$('cust-finish').addEventListener('change', (e) => {
  currentCustomization.paintFinish = (e.target as HTMLSelectElement).value as CarCustomization['paintFinish'];
  applyAndSaveCustomization();
});
$('cust-decal').addEventListener('change', (e) => {
  currentCustomization.decalStyle = (e.target as HTMLSelectElement).value as CarCustomization['decalStyle'];
  applyAndSaveCustomization();
});
$('btn-restore-livery').addEventListener('click', () => {
  currentCustomization = { ...getCarSpecById(selectedCarId).defaultCustomization };
  syncCustomizationInputs();
  applyAndSaveCustomization();
});
$('btn-save-design').addEventListener('click', () => {
  StorageManager.saveDesign({
    id: `${Date.now()}`,
    name: `${currentCustomization.teamName} #${currentCustomization.racingNumber}`,
    carId: selectedCarId,
    customization: { ...currentCustomization },
    createdAt: Date.now(),
  });
  renderSavedDesigns();
});
$('btn-garage-pitstop').addEventListener('click', openGaragePitStop);
$('btn-preview-engine').addEventListener('click', () => soundEngine.playStartup());

// Mode & Weather listeners
$('mode-select').addEventListener('change', (e) => { selectedMode = (e.target as HTMLSelectElement).value as GameMode; updateMenuSummary(); });
$('mode-laps').addEventListener('change', (e) => { raceLaps = Math.max(1, Math.min(20, Number((e.target as HTMLInputElement).value))); updateMenuSummary(); });
$('mode-ai-count').addEventListener('change', (e) => { aiCount = Math.max(0, Math.min(19, Number((e.target as HTMLInputElement).value))); updateMenuSummary(); });
$('mode-difficulty').addEventListener('change', (e) => { difficulty = (e.target as HTMLSelectElement).value as DifficultyLevel; updateMenuSummary(); });
$('mode-weather').addEventListener('change', (e) => { weatherType = (e.target as HTMLSelectElement).value as WeatherType; updateMenuSummary(); });
$('mode-time').addEventListener('change', (e) => { timeOfDay = (e.target as HTMLSelectElement).value as TimeOfDay; updateMenuSummary(); });

// Online Multiplayer Lobby listeners
$<HTMLInputElement>('mp-name').value = mpDriverName;
$('mp-name').addEventListener('input', (e) => {
  mpDriverName = sanitizePlayerName((e.target as HTMLInputElement).value);
  try {
    localStorage.setItem('apexgp_mp_name', mpDriverName);
  } catch {
    /* ignore storage quota */
  }
  netSession.updateProfile(getLocalMpProfile());
  syncMultiplayerLobbyUi();
});

$('mp-host-btn').addEventListener('click', () => {
  netSession.updateProfile(getLocalMpProfile());
  netSession.host(buildCurrentNetSettings());
  syncMultiplayerLobbyUi();
});

const joinFromInput = (): void => {
  const raw = $<HTMLInputElement>('mp-code-input').value;
  const code = normalizeRoomCode(raw);
  if (!code) {
    setMpStatus('Enter a valid 4–8 character room code (no 0/O or 1/I/L).', true);
    return;
  }
  netSession.updateProfile(getLocalMpProfile());
  netSession.join(code);
  syncMultiplayerLobbyUi();
};

$('mp-join-btn').addEventListener('click', joinFromInput);
$('mp-code-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinFromInput();
});

$('mp-copy-btn').addEventListener('click', () => {
  if (!netSession.roomCode) return;
  void navigator.clipboard?.writeText(netSession.roomCode);
  setMpStatus(`Copied room code ${netSession.roomCode} to clipboard!`);
});

$('mp-start-btn').addEventListener('click', () => {
  if (netSession.isHost) {
    netSession.setSettings(buildCurrentNetSettings());
    netSession.startRace();
  }
});

$('mp-leave-btn').addEventListener('click', () => {
  netSession.leave();
  setMpStatus('Left multiplayer room.');
  syncMultiplayerLobbyUi();
});

// Settings & Controls listeners
$<HTMLSelectElement>('set-quality').value = graphics.quality;
$<HTMLInputElement>('set-scale').value = String(graphics.renderScale);
$<HTMLInputElement>('set-crowd').value = String(graphics.crowdDensity);
$<HTMLInputElement>('set-draw').value = String(graphics.drawDistance);
$<HTMLInputElement>('aud-master').value = String(audioSettings.master);
$<HTMLInputElement>('aud-engine').value = String(audioSettings.engine);
$<HTMLInputElement>('aud-env').value = String(audioSettings.environment);

$('set-quality').addEventListener('change', (e) => {
  graphics = getPresetGraphics((e.target as HTMLSelectElement).value as GraphicsQuality);
  StorageManager.setGraphicsSettings(graphics);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * graphics.renderScale);
  renderer.shadowMap.enabled = graphics.shadows;
  gtaoPass.enabled = graphics.quality === 'ultra';
  envController?.setCrowdDensity(graphics.crowdDensity);
});
$('set-scale').addEventListener('input', (e) => {
  graphics.renderScale = Number((e.target as HTMLInputElement).value);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * graphics.renderScale);
  StorageManager.setGraphicsSettings(graphics);
});
$('set-crowd').addEventListener('input', (e) => {
  graphics.crowdDensity = Number((e.target as HTMLInputElement).value);
  envController?.setCrowdDensity(graphics.crowdDensity);
  StorageManager.setGraphicsSettings(graphics);
});
$('set-draw').addEventListener('input', (e) => {
  graphics.drawDistance = Number((e.target as HTMLInputElement).value);
  StorageManager.setGraphicsSettings(graphics);
});

const VOL_ARC_LENGTH = 113.1;
let lastNonZeroVolume = Math.max(0.25, audioSettings.master || 0.75);

function syncVolumeDialUi(): void {
  const v = THREE.MathUtils.clamp(audioSettings.master, 0, 1);
  const pct = Math.round(v * 100);
  const arc = document.getElementById('vol-dial-arc');
  if (arc) {
    arc.style.strokeDashoffset = (VOL_ARC_LENGTH * (1 - v)).toFixed(2);
  }
  const knob = $('vol-dial-knob');
  knob.style.transform = `rotate(${(-135 + v * 270).toFixed(1)}deg)`;
  $('vol-dial-pct').textContent = `${pct}%`;
  $('vol-dial-control').setAttribute('aria-valuenow', String(pct));
  const muted = v <= 0.005;
  $('volume-dial-widget').classList.toggle('muted', muted);
  $('vol-mute-btn').textContent = muted ? '🔇' : v < 0.45 ? '🔉' : '🔊';
  $<HTMLInputElement>('aud-master').value = v.toFixed(2);
}

function setMasterVolume(nextVol: number): void {
  const clamped = THREE.MathUtils.clamp(Math.round(nextVol * 100) / 100, 0, 1);
  if (clamped > 0.01) lastNonZeroVolume = clamped;
  audioSettings.master = clamped;
  soundEngine.init();
  soundEngine.setSettings(audioSettings);
  StorageManager.setAudioSettings(audioSettings);
  syncVolumeDialUi();
}

const updateAud = () => {
  audioSettings.master = Number($<HTMLInputElement>('aud-master').value);
  if (audioSettings.master > 0.01) lastNonZeroVolume = audioSettings.master;
  audioSettings.engine = Number($<HTMLInputElement>('aud-engine').value);
  audioSettings.environment = Number($<HTMLInputElement>('aud-env').value);
  soundEngine.setSettings(audioSettings);
  StorageManager.setAudioSettings(audioSettings);
  syncVolumeDialUi();
};
$('aud-master').addEventListener('input', updateAud);
$('aud-engine').addEventListener('input', updateAud);
$('aud-env').addEventListener('input', updateAud);

// Interactive rotary Volume Dial (drag up/down, mouse wheel, keyboard arrows, or click mute)
const volDialControl = $('vol-dial-control');
let volDragging = false;
let volDragStartY = 0;
let volDragStartVal = audioSettings.master;

volDialControl.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).id === 'vol-mute-btn') return;
  e.preventDefault();
  e.stopPropagation();
  volDragging = true;
  volDragStartY = e.clientY;
  volDragStartVal = audioSettings.master;
  volDialControl.setPointerCapture(e.pointerId);
});
volDialControl.addEventListener('pointermove', (e) => {
  if (!volDragging) return;
  const dy = volDragStartY - e.clientY;
  setMasterVolume(volDragStartVal + dy * 0.006);
});
volDialControl.addEventListener('pointerup', (e) => {
  if (!volDragging) return;
  volDragging = false;
  if (volDialControl.hasPointerCapture(e.pointerId)) {
    volDialControl.releasePointerCapture(e.pointerId);
  }
});
$('volume-dial-widget').addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    e.stopPropagation();
    setMasterVolume(audioSettings.master - Math.sign(e.deltaY) * 0.05);
  },
  { passive: false }
);
$('vol-mute-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  setMasterVolume(audioSettings.master > 0.01 ? 0 : lastNonZeroVolume);
});
volDialControl.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
    e.preventDefault();
    setMasterVolume(audioSettings.master + 0.05);
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
    e.preventDefault();
    setMasterVolume(audioSettings.master - 0.05);
  }
});
syncVolumeDialUi();

$('btn-fullscreen').addEventListener('click', () => {
  if (!document.fullscreenElement) void document.documentElement.requestFullscreen();
  else void document.exitFullscreen();
});
$('btn-reset-storage').addEventListener('click', () => {
  StorageManager.resetAll();
  renderCarList();
  renderSavedDesigns();
  renderLeaderboard();
  updateMenuSummary();
});

$<HTMLSelectElement>('ctrl-physics').value = controlSettings.physicsMode;
$<HTMLSelectElement>('ctrl-trans').value = controlSettings.transmission;
$<HTMLInputElement>('ctrl-tc').checked = controlSettings.tractionControl;
$<HTMLInputElement>('ctrl-abs').checked = controlSettings.abs;
$<HTMLInputElement>('ctrl-steer').value = String(controlSettings.steeringSensitivity);
$<HTMLInputElement>('ctrl-fov').value = String(controlSettings.cockpitFov);

const saveControls = () => {
  controlSettings.physicsMode = $<HTMLSelectElement>('ctrl-physics').value as 'arcade' | 'simulation';
  controlSettings.transmission = $<HTMLSelectElement>('ctrl-trans').value as 'auto' | 'manual';
  controlSettings.tractionControl = $<HTMLInputElement>('ctrl-tc').checked;
  controlSettings.abs = $<HTMLInputElement>('ctrl-abs').checked;
  controlSettings.steeringSensitivity = Number($<HTMLInputElement>('ctrl-steer').value);
  controlSettings.cockpitFov = Number($<HTMLInputElement>('ctrl-fov').value);
  cameraController.setCockpitFov(controlSettings.cockpitFov);
  StorageManager.setControlSettings(controlSettings);
};
['ctrl-physics', 'ctrl-trans', 'ctrl-tc', 'ctrl-abs', 'ctrl-steer', 'ctrl-fov'].forEach((id) => {
  $(id).addEventListener('change', saveControls);
});

// Pit Stop Service Menu listeners + keyboard shortcuts
$('pit-opt-fuel').addEventListener('click', () => {
  if (towMandatory.fuel) return;
  pitChoices.fuel = !pitChoices.fuel;
  refreshPitStopMenuUi();
});
$('pit-opt-tires').addEventListener('click', () => {
  if (towMandatory.tires) return;
  pitChoices.tires = !pitChoices.tires;
  refreshPitStopMenuUi();
});
$('pit-opt-repair').addEventListener('click', () => {
  if (towMandatory.repair) return;
  pitChoices.repair = !pitChoices.repair;
  refreshPitStopMenuUi();
});
$('pit-opt-ers').addEventListener('click', () => {
  pitChoices.ers = !pitChoices.ers;
  refreshPitStopMenuUi();
});
$('pit-confirm-btn').addEventListener('click', confirmPitStop);
$('pit-cancel-btn').addEventListener('click', cancelPitStop);
window.addEventListener('keydown', (e) => {
  if (!pitMenuOpen) return;
  if (e.key === '1') {
    if (towMandatory.fuel) return;
    pitChoices.fuel = !pitChoices.fuel;
    refreshPitStopMenuUi();
  } else if (e.key === '2') {
    if (towMandatory.tires) return;
    pitChoices.tires = !pitChoices.tires;
    refreshPitStopMenuUi();
  } else if (e.key === '3') {
    if (towMandatory.repair) return;
    pitChoices.repair = !pitChoices.repair;
    refreshPitStopMenuUi();
  } else if (e.key === '4') {
    pitChoices.ers = !pitChoices.ers;
    refreshPitStopMenuUi();
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    confirmPitStop();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    cancelPitStop();
  }
});

// Pause, Results & Replay Buttons
$('pause-resume').addEventListener('click', () => {
  appState = 'racing';
  pauseOverlay.classList.add('hidden');
});
$('pause-restart').addEventListener('click', () => {
  if (netSession.isActive && !netSession.isHost) {
    showBroadcastToast('ONLINE LOBBY', 'ONLY THE HOST CAN RESTART', 'amber', 2200);
    return;
  }
  startRaceSession();
});
$('pause-cam').addEventListener('click', () => {
  const m = cameraController.cycleMode();
  $('cam-mode-label').textContent = m.toUpperCase();
});
$('pause-menu').addEventListener('click', () => {
  if (netSession.isActive) {
    if (netSession.isHost) {
      netSession.endRace();
      returnToMenuOverlay('panel-multiplayer');
    } else {
      netSession.leave();
      returnToMenuOverlay(null);
    }
    return;
  }
  returnToMenuOverlay(null);
});

$('results-restart').addEventListener('click', () => {
  if (netSession.isActive && !netSession.isHost) {
    showBroadcastToast('ONLINE LOBBY', 'WAITING FOR HOST TO START NEXT RACE', 'amber', 2400);
    return;
  }
  startRaceSession();
});
$('results-menu').addEventListener('click', () => {
  if (netSession.isActive) {
    if (netSession.isHost) {
      netSession.endRace();
      returnToMenuOverlay('panel-multiplayer');
    } else {
      netSession.leave();
      returnToMenuOverlay(null);
    }
    return;
  }
  returnToMenuOverlay(null);
});

const startReplayPlayback = () => {
  if (replayRecorder.getFrameCount() === 0) return;
  appState = 'replay';
  replayIndex = 0;
  replayPlaying = true;
  replayTargetCarIdx = 0;
  replayWheelSpins.length = 0;
  updateReplayCarLabel();
  resultsOverlay.classList.add('hidden');
  menuScreen.classList.add('hidden');
  hud.classList.add('hidden');
  replayBar.classList.remove('hidden');
  particleSystem.clear();
  fireLight.intensity = 0;
  $<HTMLInputElement>('rep-scrubber').max = String(replayRecorder.getFrameCount() - 1);
};
$('btn-launch-replay').addEventListener('click', startReplayPlayback);
$('results-replay').addEventListener('click', startReplayPlayback);
$('rep-play-pause').addEventListener('click', () => {
  replayPlaying = !replayPlaying;
  $('rep-play-pause').textContent = replayPlaying ? 'Pause' : 'Play';
});
$('rep-speed').addEventListener('click', () => {
  replaySpeed = replaySpeed === 1 ? 2 : replaySpeed === 2 ? 0.5 : 1;
  $('rep-speed').textContent = `${replaySpeed}x`;
});
$('rep-cam').addEventListener('click', () => cameraController.cycleMode());
$('rep-prev-car').addEventListener('click', () => {
  const f = replayRecorder.getFrameAt(replayIndex);
  const count = Math.max(1, f ? Math.min(f.cars.length, 1 + aiRacers.length) : 1);
  replayTargetCarIdx = (replayTargetCarIdx - 1 + count) % count;
  updateReplayCarLabel();
});
$('rep-next-car').addEventListener('click', () => {
  const f = replayRecorder.getFrameAt(replayIndex);
  const count = Math.max(1, f ? Math.min(f.cars.length, 1 + aiRacers.length) : 1);
  replayTargetCarIdx = (replayTargetCarIdx + 1) % count;
  updateReplayCarLabel();
});
$('rep-scrubber').addEventListener('input', (e) => {
  replayIndex = Number((e.target as HTMLInputElement).value);
});
$('rep-exit').addEventListener('click', () => {
  appState = 'menu';
  weatherSystem.setMenuMode(true);
  replayBar.classList.add('hidden');
  menuScreen.classList.remove('hidden');
});

// --- Minimap & HUD Update ---
function drawMinimap(): void {
  if (!circuit || !controlSettings.showMinimap) return;
  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  minimapCtx.clearRect(0, 0, w, h);

  const { minX, maxX, minZ, maxZ } = circuit.bounds;
  const pad = 18;
  const scale = Math.min((w - pad * 2) / (maxX - minX), (h - pad * 2) / (maxZ - minZ));
  const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
  const oz = (h - (maxZ - minZ) * scale) / 2 - minZ * scale;

  const pts = circuit.points;
  const n = pts.length;
  const sIdx = circuit.startIdx;

  // Subtle radar-grid crosshair lines for broadcast telemetry polish
  minimapCtx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  minimapCtx.lineWidth = 1;
  for (let gx = 40; gx < w; gx += 48) {
    minimapCtx.beginPath();
    minimapCtx.moveTo(gx, 0);
    minimapCtx.lineTo(gx, h);
    minimapCtx.stroke();
  }
  for (let gy = 34; gy < h; gy += 44) {
    minimapCtx.beginPath();
    minimapCtx.moveTo(0, gy);
    minimapCtx.lineTo(w, gy);
    minimapCtx.stroke();
  }

  // 1. Soft outer rim & dark asphalt casing
  minimapCtx.lineJoin = 'round';
  minimapCtx.lineCap = 'round';
  minimapCtx.beginPath();
  for (let i = 0; i < n; i++) {
    const p = pts[i].pos;
    const mx = p.x * scale + ox;
    const mz = p.z * scale + oz;
    if (i === 0) minimapCtx.moveTo(mx, mz);
    else minimapCtx.lineTo(mx, mz);
  }
  minimapCtx.closePath();
  minimapCtx.strokeStyle = 'rgba(226, 232, 240, 0.20)';
  minimapCtx.lineWidth = 10.5;
  minimapCtx.stroke();

  minimapCtx.strokeStyle = '#070a11';
  minimapCtx.lineWidth = 8.2;
  minimapCtx.stroke();

  // 2. Color-coded FIA Track Sectors (S1 Coral-Red, S2 Cyan, S3 Gold)
  const drawTrackArc = (fracStart: number, fracEnd: number, color: string, width: number, normalOffset = 0) => {
    const i0 = Math.floor(fracStart * n);
    const i1 = Math.ceil(fracEnd * n);
    minimapCtx.beginPath();
    for (let step = i0; step <= i1; step++) {
      const sample = pts[(sIdx + step) % n];
      const mx = (sample.pos.x + sample.normal.x * normalOffset) * scale + ox;
      const mz = (sample.pos.z + sample.normal.z * normalOffset) * scale + oz;
      if (step === i0) minimapCtx.moveTo(mx, mz);
      else minimapCtx.lineTo(mx, mz);
    }
    minimapCtx.strokeStyle = color;
    minimapCtx.lineWidth = width;
    minimapCtx.stroke();
  };

  drawTrackArc(0.0, 0.334, '#fb7185', 4.0);
  drawTrackArc(0.333, 0.667, '#38bdf8', 4.0);
  drawTrackArc(0.666, 1.0, '#facc15', 4.0);

  // 3. Bright Emerald DRS Zone outer rails
  drawTrackArc(0.02, 0.14, 'rgba(34, 197, 94, 0.92)', 1.8, 16);
  drawTrackArc(0.50, 0.64, 'rgba(34, 197, 94, 0.92)', 1.8, 16);

  // 4. Crisp perpendicular Start / Finish chequered gate
  const sf = pts[sIdx];
  const sfx = sf.pos.x * scale + ox;
  const sfz = sf.pos.z * scale + oz;
  const nx = sf.normal.x;
  const nz = sf.normal.z;
  minimapCtx.save();
  minimapCtx.strokeStyle = '#ffffff';
  minimapCtx.lineWidth = 2.6;
  minimapCtx.beginPath();
  minimapCtx.moveTo(sfx - nx * 7, sfz - nz * 7);
  minimapCtx.lineTo(sfx + nx * 7, sfz + nz * 7);
  minimapCtx.stroke();
  minimapCtx.strokeStyle = '#e10600';
  minimapCtx.lineWidth = 2.6;
  minimapCtx.beginPath();
  minimapCtx.moveTo(sfx - nx * 2.5, sfz - nz * 2.5);
  minimapCtx.lineTo(sfx + nx * 2.5, sfz + nz * 2.5);
  minimapCtx.stroke();
  minimapCtx.restore();

  // 4b. Auto-Repair Checkpoints (25%, 50%, 75%) as crisp cyan diamonds
  for (const cp of circuit.checkpoints) {
    const cx = cp.pos.x * scale + ox;
    const cz = cp.pos.z * scale + oz;
    minimapCtx.save();
    minimapCtx.translate(cx, cz);
    minimapCtx.rotate(Math.PI / 4);
    minimapCtx.fillStyle = '#38bdf8';
    minimapCtx.strokeStyle = '#05080f';
    minimapCtx.lineWidth = 1.4;
    minimapCtx.fillRect(-3.6, -3.6, 7.2, 7.2);
    minimapCtx.strokeRect(-3.6, -3.6, 7.2, 7.2);
    minimapCtx.restore();
  }

  // 4c. Trackside Repair Stop Bays ('P' emerald marker badge)
  for (const stop of circuit.repairStops) {
    const sx = stop.center.x * scale + ox;
    const sz = stop.center.z * scale + oz;
    minimapCtx.fillStyle = '#22c55e';
    minimapCtx.strokeStyle = '#05080f';
    minimapCtx.lineWidth = 1.6;
    minimapCtx.beginPath();
    minimapCtx.arc(sx, sz, 5.2, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.stroke();
    minimapCtx.font = '900 7px "Arial Black", sans-serif';
    minimapCtx.fillStyle = '#05080f';
    minimapCtx.textAlign = 'center';
    minimapCtx.textBaseline = 'middle';
    minimapCtx.fillText('P', sx, sz + 0.5);
  }
  minimapCtx.textBaseline = 'alphabetic';

  // 5. AI Opponent Dots (dark-ringed cyan)
  for (const ai of aiRacers) {
    const ax = ai.position.x * scale + ox;
    const az = ai.position.z * scale + oz;
    minimapCtx.fillStyle = '#38bdf8';
    minimapCtx.strokeStyle = '#05080f';
    minimapCtx.lineWidth = 1.6;
    minimapCtx.beginPath();
    minimapCtx.arc(ax, az, 3.4, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.stroke();
  }

  // 6. Online Friends (volt-lime dot + 3-letter driver tag)
  for (const rc of remoteCars.values()) {
    const rx = rc.position.x * scale + ox;
    const rz = rc.position.z * scale + oz;
    minimapCtx.fillStyle = '#d9ff2b';
    minimapCtx.strokeStyle = '#05080f';
    minimapCtx.lineWidth = 1.8;
    minimapCtx.beginPath();
    minimapCtx.arc(rx, rz, 4.4, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.stroke();

    minimapCtx.font = '800 9px "JetBrains Mono", Consolas, monospace';
    minimapCtx.fillStyle = '#d9ff2b';
    minimapCtx.textAlign = 'center';
    minimapCtx.fillText(driverCode(rc.name), rx, rz - 7);
  }

  // 7. Local Player Directional Heading Chevron + Radar Halo
  if (playerVehicle) {
    const pos = playerVehicle.body.translation();
    const rot = playerVehicle.body.rotation();
    const px = pos.x * scale + ox;
    const pz = pos.z * scale + oz;

    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(
      new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w)
    );
    const angle = Math.atan2(fwd.z, fwd.x);

    minimapCtx.fillStyle = 'rgba(225, 6, 0, 0.28)';
    minimapCtx.beginPath();
    minimapCtx.arc(px, pz, 9.5, 0, Math.PI * 2);
    minimapCtx.fill();

    minimapCtx.save();
    minimapCtx.translate(px, pz);
    minimapCtx.rotate(angle);
    minimapCtx.beginPath();
    minimapCtx.moveTo(6.8, 0);
    minimapCtx.lineTo(-4.8, 4.6);
    minimapCtx.lineTo(-2.4, 0);
    minimapCtx.lineTo(-4.8, -4.6);
    minimapCtx.closePath();
    minimapCtx.fillStyle = '#e10600';
    minimapCtx.strokeStyle = '#ffffff';
    minimapCtx.lineWidth = 1.6;
    minimapCtx.fill();
    minimapCtx.stroke();
    minimapCtx.restore();
  }
}

let lastTowerUpdateMs = 0;
const TOWER_COLORS = ['#e10600', '#38bdf8', '#f59e0b', '#22c55e', '#a855f7', '#f97316', '#06b6d4', '#ec4899'];

function driverCode(name: string): string {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] || name;
  return last.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'DRV';
}

function computeCombinedRaceStandings() {
  return rankRacers([
    {
      id: 'local',
      isPlayer: true,
      prog: playerTotalProgress,
      finished: localRaceFinished,
      finishTimeSec: localFinishTimeSec,
      code: netSession.isActive ? driverCode(mpDriverName) : 'YOU',
      color: currentCustomization.primaryColor,
    },
    ...Array.from(remoteCars.values()).map((rc) => ({
      id: rc.peerId,
      isPlayer: false,
      prog: rc.totalProgress,
      finished: rc.finished,
      finishTimeSec: rc.finishTimeSec,
      code: driverCode(rc.name),
      color: rc.color,
    })),
    ...aiRacers.map((a, idx) => ({
      id: a.id,
      isPlayer: false,
      prog: a.totalProgress,
      finished: false,
      finishTimeSec: undefined,
      code: driverCode(a.name),
      color: TOWER_COLORS[idx % TOWER_COLORS.length],
    })),
  ]);
}

function updateHudTelemetry(tel: VehicleTelemetry, onTrack: boolean, drsZone: boolean): void {
  const sortedRacers = computeCombinedRaceStandings();
  const posRank = sortedRacers.findIndex((r) => r.isPlayer) + 1;
  if (canDrive && raceElapsedSec > 2.5 && (aiRacers.length > 0 || remoteCars.size > 0) && posRank < lastRaceRank) {
    showBroadcastToast('POSITION GAINED', `OVERTAKE · P${posRank} ▲`, 'green', 2000);
  }
  if (canDrive && raceElapsedSec > 1.5) {
    lastRaceRank = posRank;
  }

  $('hud-pos').textContent = `P${posRank} / ${sortedRacers.length}`;
  $('hud-lap').textContent = selectedMode === 'practice' ? `${lap}` : `${Math.min(lap, raceLaps)} / ${raceLaps}`;
  $('hud-current-time').textContent = formatTime(lapTime);
  $('hud-best-time').textContent = formatTime(bestLap);
  $('hud-last-time').textContent = lastLap !== null ? `${formatTime(lastLap)}${lastLapValid ? '' : ' *'}` : '--:--.---';
  $('hud-fps').textContent = `${currentFps} FPS`;

  // Update Live F1 Broadcast Timing Tower at ~4 Hz
  const nowMs = performance.now();
  if (nowMs - lastTowerUpdateMs > 250) {
    lastTowerUpdateMs = nowMs;
    const towerEl = $('hud-tower-list');
    if (sortedRacers.length <= 1) {
      towerEl.innerHTML = '';
    } else {
      const leadProg = sortedRacers[0].prog;
      const refSpeed = Math.max(30, tel.speedMs);
      towerEl.innerHTML = sortedRacers
        .slice(0, 8)
        .map((r, i) => {
          const gapSec = ((leadProg - r.prog) * 3.5) / refSpeed;
          const gapLabel = i === 0 ? 'LEAD' : `+${gapSec.toFixed(1)}s`;
          return `<div class="tower-driver-row${r.isPlayer ? ' is-player' : ''}"><span class="td-pos mono">${i + 1}</span><span class="td-stripe" style="background:${r.color}"></span><span class="td-code">${r.code}</span><span class="td-gap mono">${gapLabel}</span></div>`;
        })
        .join('');
    }
  }

  for (let i = 0; i < 3; i++) {
    $(`sector-${i + 1}`).classList.toggle('done', maxSector > i);
  }

  const tsEl = $('track-status');
  if (!onTrack) {
    tsEl.textContent = 'OFF TRACK';
    tsEl.className = 'track-status invalid';
    $('offtrack-banner').classList.remove('hidden');
  } else if (!lapValid) {
    tsEl.textContent = 'LAP INVALIDATED';
    tsEl.className = 'track-status invalid';
    $('offtrack-banner').classList.add('hidden');
  } else {
    tsEl.textContent = 'ON TRACK';
    tsEl.className = 'track-status clean';
    $('offtrack-banner').classList.add('hidden');
  }

  $('hud-drs').textContent = tel.drsActive ? 'ACTIVE' : drsZone ? 'AVAILABLE' : 'CLOSED';
  const wdEl = $('wrong-direction-sign');
  wdEl.classList.toggle('hidden', !wrongDirection);
  if (wrongDirection) {
    const remaining = Math.max(0, 5 - wrongDirectionTimer).toFixed(1);
    const textEl = wdEl.querySelector('.wd-text');
    if (textEl) textEl.textContent = `WRONG DIRECTION — TURNING AROUND IN ${remaining}s`;
  }
  const stuckEl = $('stuck-banner');
  const showStuck = stuckTimer > 0.5;
  stuckEl.classList.toggle('hidden', !showStuck);
  if (showStuck) {
    const rem = Math.max(0, 1.8 - stuckTimer).toFixed(1);
    stuckEl.textContent = `CAR STUCK — RECOVERING TO TRACK IN ${rem}s`;
  }
  $('slipstream-badge').classList.toggle('hidden', !slipstreamActive || wrongDirection);
  $('hud-speed').textContent = String(Math.round(tel.speedKmh * 0.621371));
  $('hud-gear').textContent = tel.gearLabel;

  // Best-lap sector/progress delta + sliding delta bar
  const deltaEl = $('hud-delta');
  const deltaFillEl = $('hud-delta-fill');
  if (bestLap !== null && lapTime > 0.5) {
    const prog = ((nearestIdx - (circuit?.startIdx ?? 0) + TRACK_SAMPLES) % TRACK_SAMPLES) / TRACK_SAMPLES;
    const expectedTime = prog * bestLap;
    const delta = lapTime - expectedTime;
    const sign = delta >= 0 ? '+' : '-';
    deltaEl.textContent = `${sign}${Math.abs(delta).toFixed(3)}`;
    deltaEl.className = `delta-value mono ${delta <= 0 ? 'delta-fast' : 'delta-slow'}`;

    const mag = THREE.MathUtils.clamp(Math.abs(delta) / 2.5, 0, 1) * 50;
    if (delta <= 0) {
      deltaFillEl.style.left = `${50 - mag}%`;
      deltaFillEl.style.width = `${mag}%`;
      deltaFillEl.style.background = '#4ade80';
    } else {
      deltaFillEl.style.left = '50%';
      deltaFillEl.style.width = `${mag}%`;
      deltaFillEl.style.background = '#ef4444';
    }
  } else {
    deltaEl.textContent = '--.---';
    deltaEl.className = 'delta-value mono';
    deltaFillEl.style.left = '50%';
    deltaFillEl.style.width = '0%';
  }

  // Live ERS MGU-K battery & DRS status
  ersChargePct = tel.ersPct;
  $('hud-ers-val').innerHTML = `${tel.ersPct}<small>%</small>`;
  const ersBar = $('hud-ers-bar');
  ersBar.style.width = `${tel.ersPct}%`;
  ersBar.classList.toggle('deploying', tel.ersActive);
  $('hud-drs').textContent = tel.ersActive ? 'ERS BOOST' : tel.drsActive ? 'ACTIVE' : drsZone ? 'READY' : 'CLOSED';

  // Live Fuel % & Tire Health % (each lasts ~2 laps; pit for more!)
  const fuelPct = THREE.MathUtils.clamp(tel.fuelPct, 0, 100);
  $('hud-fuel-val').innerHTML = `${fuelPct}<small>%</small>`;
  const fuelBar = $('hud-fuel-bar');
  fuelBar.style.width = `${fuelPct}%`;
  fuelBar.classList.toggle('warn', fuelPct <= 35 && fuelPct > 15);
  fuelBar.classList.toggle('low', fuelPct <= 15);
  const fuelSec = $('hud-fuel-sec');
  fuelSec.classList.toggle('warn', fuelPct <= 35 && fuelPct > 15);
  fuelSec.classList.toggle('low', fuelPct <= 15);
  if (fuelPct <= 15 && !lowFuelWarned && canDrive) {
    lowFuelWarned = true;
    showBroadcastToast('LOW FUEL', 'PIT FOR MORE FUEL!', 'amber', 2600);
  } else if (fuelPct > 30) {
    lowFuelWarned = false;
  }

  const tirePct = THREE.MathUtils.clamp(tel.tireWearPct, 0, 100);
  $('hud-tire-val').innerHTML = `${tirePct}<small>%</small>`;
  const tireBar = $('hud-tire-bar');
  tireBar.style.width = `${tirePct}%`;
  tireBar.classList.toggle('warn', tirePct <= 35 && tirePct > 15);
  tireBar.classList.toggle('low', tirePct <= 15);
  const tireSec = $('hud-tire-sec');
  tireSec.classList.toggle('warn', tirePct <= 35 && tirePct > 15);
  tireSec.classList.toggle('low', tirePct <= 15);
  if (tirePct <= 15 && !lowTireWarned && canDrive) {
    lowTireWarned = true;
    showBroadcastToast('WORN TIRES', 'PIT FOR NEW TIRES!', 'amber', 2600);
  } else if (tirePct > 30) {
    lowTireWarned = false;
  }

  // Car Damage HUD indicator (only visible when damaged < 99%)
  const showDmg = tel.integrityPct < 99;
  $('hud-dmg-divider').classList.toggle('hidden', !showDmg);
  const dmgSec = $('hud-dmg-sec');
  dmgSec.classList.toggle('hidden', !showDmg);
  if (showDmg) {
    const isOnFire = tel.integrityPct < 15;
    dmgSec.classList.toggle('critical', tel.integrityPct < 62);
    $('hud-dmg-label').textContent = isOnFire
      ? 'ON FIRE'
      : tel.frontWingDamage >= 0.45 || tel.rearWingDamage >= 0.45
      ? 'WING DMG'
      : 'DAMAGE';
    $('hud-dmg-val').textContent = `${tel.integrityPct}%`;
  }

  // MFD Relative status (closest rival gap)
  let closestDiffProg = Infinity;
  let closestAhead = true;
  for (const ai of aiRacers) {
    const diff = ai.totalProgress - playerTotalProgress;
    if (Math.abs(diff) < Math.abs(closestDiffProg)) {
      closestDiffProg = diff;
      closestAhead = diff >= 0;
    }
  }
  const approxSecGap = Math.abs(closestDiffProg) * (3.4 / Math.max(18, tel.speedMs));
  $('hud-mfd-text').textContent =
    aiRacers.length > 0 && approxSecGap < 2.2
      ? `RELATIVE ${closestAhead ? 'Ahead' : 'Behind'} ${approxSecGap.toFixed(1)}s`
      : 'RELATIVE Clear';

  const lit = Math.round(tel.rpmRatio * 15);
  for (let i = 0; i < 15; i++) {
    rpmLeds[i].className = i < lit ? (i < 6 ? 'rpm-led green' : i < 11 ? 'rpm-led red' : 'rpm-led blue') : 'rpm-led';
  }
}

// --- Main Animation Loop ---
let lastTime = performance.now();
let physicsAccum = 0;

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  fpsFrames++;
  if (now - fpsLastTime >= 500) {
    currentFps = Math.round((fpsFrames * 1000) / (now - fpsLastTime));
    fpsFrames = 0;
    fpsLastTime = now;
  }

  if (appState === 'menu') {
    postFxPass.uniforms.uBlurStrength.value = 0;
    postFxPass.uniforms.uVignette.value = 0.16;
    garageShowroom.updateCamera(camera, dt);
    if (graphics.bloom) composer.render();
    else renderer.render(scene, camera);
    return;
  }

  if (appState === 'racing' && rapierWorld && circuit && playerVehicle && playerVisuals) {
    const pos = playerVehicle.body.translation();
    const prevIdx = nearestIdx;
    const surf = circuit.querySurface(pos.x, pos.z, prevIdx);
    nearestIdx = surf.index;

    // Detect if player turned around and is heading backwards relative to track direction
    const rotNow = playerVehicle.body.rotation();
    const carQuatNow = new THREE.Quaternion(rotNow.x, rotNow.y, rotNow.z, rotNow.w);
    const carFwdNow = new THREE.Vector3(0, 0, 1).applyQuaternion(carQuatNow);
    carFwdNow.y = 0;
    carFwdNow.normalize();
    const dirDot = carFwdNow.dot(surf.point.tangent);
    wrongDirection = canDrive && dirDot < -0.25;

    if (wrongDirection) {
      wrongDirectionTimer += dt;
      if (wrongDirectionTimer >= 5.0) {
        // Automatically turn the car around cleanly to face forward along the track
        const forwardHeading = Math.atan2(surf.point.tangent.x, surf.point.tangent.z);
        const turnPos = surf.point.pos.clone();
        playerVehicle.resetTo(turnPos, forwardHeading);
        cameraController.snapTo(
          turnPos,
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), forwardHeading)
        );
        wrongDirection = false;
        wrongDirectionTimer = 0;
        physicsAccum = 0;
      }
    } else {
      wrongDirectionTimer = 0;
    }

    if ((!surf.onTrack || wrongDirection) && canDrive) {
      lapValid = false;
    }

    const rawInput = inputManager.poll(controlSettings.controllerSensitivity);
    const overlayBlockingDrive = !pauseOverlay.classList.contains('hidden') || localRaceFinished || activeRepairStop !== null;
    const input = overlayBlockingDrive
      ? { ...rawInput, throttle: 0, brake: localRaceFinished ? 0.65 : activeRepairStop !== null ? 0 : 0.25, steer: 0, boost: false }
      : rawInput;
    let telemetry: VehicleTelemetry | null = null;

    // Smoothly advance remote friend cars & client-synced AI snapshots
    for (const rc of remoteCars.values()) {
      rc.update(dt, now);
    }
    if (netSession.role === 'client' && pendingAiSnapshots && aiRacers.length > 0) {
      for (let i = 0; i < aiRacers.length && i < pendingAiSnapshots.length; i++) {
        const snap = unpackSnapshot(pendingAiSnapshots[i]);
        if (snap) {
          aiRacers[i].applyNetState(
            new THREE.Vector3(snap.px, snap.py, snap.pz),
            new THREE.Quaternion(snap.qx, snap.qy, snap.qz, snap.qw),
            snap.speed,
            snap.prog,
            snap.lap,
            dt,
            snap.frontDmg ?? 0,
            snap.rearDmg ?? 0,
            snap.bodyDmg ?? 0
          );
        }
      }
    }

    // Evaluate aerodynamic slipstream & dirty-air wake from AI + online opponents
    const pVecNow = new THREE.Vector3(pos.x, pos.y, pos.z);
    const playerLatM = pVecNow.clone().sub(surf.point.pos).dot(surf.point.normal);
    const lvNow = playerVehicle.body.linvel();
    const remoteWakeSources = Array.from(remoteCars.values()).map((rc) => {
      const rs = circuit!.querySurface(rc.position.x, rc.position.z);
      const rLat =
        (rc.position.x - rs.point.pos.x) * rs.point.normal.x +
        (rc.position.z - rs.point.pos.z) * rs.point.normal.z;
      return { progressIdx: rs.index, lateralOffset: rLat, speedMs: rc.speedMs };
    });
    const wake = evaluateSlipstreamWake(
      nearestIdx,
      playerLatM,
      Math.hypot(lvNow.x, lvNow.z),
      TRACK_SAMPLES,
      [...aiRacers, ...remoteWakeSources]
    );
    slipstreamActive = wake.wakeIntensity > 0.25;

    // Fixed 60Hz physics step + strict car-to-car & barrier containment
    const fixedDt = 1 / 60;
    let tickImpactSpeed = 0;
    let tickImpactPos: THREE.Vector3 | null = null;

    const runCarCollisionPass = (applyToPlayer: boolean): void => {
      if (!playerVehicle || !circuit || (aiRacers.length === 0 && remoteCars.size === 0)) return;
      const bt = playerVehicle.body.translation();
      const rt = playerVehicle.body.rotation();
      const lv = playerVehicle.body.linvel();
      const pState: CollisionCarState = {
        id: 'player',
        isPlayer: true,
        pos: new THREE.Vector3(bt.x, bt.y, bt.z),
        quat: new THREE.Quaternion(rt.x, rt.y, rt.z, rt.w),
        vel: new THREE.Vector3(lv.x, lv.y, lv.z),
        trackIdx: nearestIdx,
      };
      const aiStates: CollisionCarState[] = aiRacers.map((ai) => {
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(ai.quaternion);
        return {
          id: ai.id,
          isPlayer: false,
          pos: ai.position.clone(),
          quat: ai.quaternion.clone(),
          vel: fwd.multiplyScalar(ai.speedMs),
          trackIdx: ai.progressIdx,
        };
      });
      const remoteStates: CollisionCarState[] = Array.from(remoteCars.values()).map((rc) => {
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rc.quaternion);
        const rs = circuit!.querySurface(rc.position.x, rc.position.z);
        return {
          id: rc.peerId,
          isPlayer: false,
          pos: rc.position.clone(),
          quat: rc.quaternion.clone(),
          vel: fwd.multiplyScalar(rc.speedMs),
          trackIdx: rs.index,
        };
      });

      const contacts = resolveCarCollisions([pState, ...aiStates, ...remoteStates], circuit, BARRIER_OFFSET - 1.15);
      if (contacts.length === 0) return;

      const findCarState = (id: string): CollisionCarState | undefined => {
        if (id === 'player') return pState;
        return aiStates.find((a) => a.id === id) || remoteStates.find((r) => r.id === id);
      };

      for (const c of contacts) {
        const carAObj = findCarState(c.carAId);
        const carBObj = findCarState(c.carBId);
        const absSpdA = carAObj ? Math.hypot(carAObj.vel.x, carAObj.vel.z) : 0;
        const absSpdB = carBObj ? Math.hypot(carBObj.vel.x, carBObj.vel.z) : 0;
        const maxAbsSpd = Math.max(absSpdA, absSpdB);
        // Any contact at 200+ km/h (55+ m/s) transmits real shockwave damage even when relative closing speed is small
        const effectiveImpactSpeed =
          maxAbsSpd > 38
            ? Math.max(c.closingSpeedMs, 5.5 + (maxAbsSpd - 38) * 0.16)
            : c.closingSpeedMs;

        if (c.involvesPlayer && effectiveImpactSpeed > tickImpactSpeed) {
          tickImpactSpeed = effectiveImpactSpeed;
          tickImpactPos = c.contactPoint;
        }
        if (effectiveImpactSpeed > 2.2) {
          // Apply damage to BOTH cars in lockstep with the exact same effectiveImpactSpeed and cooldown!
          const hitA = c.carAId === 'player' ? playerVehicle : null;
          const hitB = c.carBId === 'player' ? playerVehicle : null;
          const involvesP = Boolean(hitA || hitB);
          const playerCooldownOk = involvesP && now - lastCollisionDamageMs > 380;

          if (playerCooldownOk) {
            lastCollisionDamageMs = now;
            const pFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(pState.quat);
            const toHit = c.contactPoint.clone().sub(pState.pos).normalize();
            const fDot = pFwd.x * toHit.x + pFwd.z * toHit.z;
            const zone: 'front' | 'rear' | 'side' = fDot > 0.45 ? 'front' : fDot < -0.45 ? 'rear' : 'side';
            const res = playerVehicle.applyImpactDamage(effectiveImpactSpeed, zone);
            playerVisuals?.setDamageState(
              playerVehicle.frontWingDamage,
              playerVehicle.rearWingDamage,
              playerVehicle.chassisDamage
            );
            if (res.wingBroken) {
              showBroadcastToast('COLLISION DAMAGE', 'AERO WING BROKEN!', 'amber', 2600);
            }
          }
          // Apply identical effectiveImpactSpeed damage to hit AI cars (always in lockstep when player is involved!)
          if (netSession.role !== 'client') {
            for (const ai of aiRacers) {
              if (c.carAId === ai.id || c.carBId === ai.id) {
                const lastAiMs = aiCollisionDamageMs.get(ai.id) ?? 0;
                const shouldHitAi = involvesP ? playerCooldownOk : now - lastAiMs > 380;
                if (shouldHitAi) {
                  aiCollisionDamageMs.set(ai.id, now);
                  const aiFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(ai.quaternion);
                  const toHitAi = c.contactPoint.clone().sub(ai.position).normalize();
                  const aiDot = aiFwd.x * toHitAi.x + aiFwd.z * toHitAi.z;
                  const aiZone: 'front' | 'rear' | 'side' = aiDot > 0.45 ? 'front' : aiDot < -0.45 ? 'rear' : 'side';
                  ai.applyImpactDamage(effectiveImpactSpeed, aiZone);
                }
              }
            }
          }
        }
      }

      if (applyToPlayer) {
        playerVehicle.body.setTranslation({ x: pState.pos.x, y: pState.pos.y, z: pState.pos.z }, true);
        playerVehicle.body.setLinvel({ x: pState.vel.x, y: pState.vel.y, z: pState.vel.z }, true);
      }

      // Only the host (or offline) mutates authoritative AI trajectories from collisions
      if (netSession.role !== 'client') {
        for (let i = 0; i < aiRacers.length; i++) {
          const ai = aiRacers[i];
          const st = aiStates[i];
          if (!st.pos.equals(ai.position)) {
            const aiFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(ai.quaternion);
            const newSpeed = Math.max(0, st.vel.x * aiFwd.x + st.vel.z * aiFwd.z);
            const aiSurf = circuit.querySurface(st.pos.x, st.pos.z, ai.progressIdx);
            if (aiSurf.dist >= BARRIER_OFFSET - 1.35 && ai.speedMs > 6.0) {
              ai.applyImpactDamage(ai.speedMs * 0.45, 'side');
            }
            ai.applyCollisionState(st.pos, newSpeed);
          }
        }
      }
    };

    physicsAccum += dt;
    while (physicsAccum >= fixedDt) {
      telemetry = playerVehicle.step(
        fixedDt,
        input,
        surf.surface,
        controlSettings,
        canDrive && !localRaceFinished,
        surf.drsZone,
        wake.dragMultiplier,
        wake.downforceMultiplier,
        weatherSystem.getWetness(),
        weatherSystem.getSnowiness()
      );

      // Update AI opponents in lockstep 60Hz (pause AI during offline pit stops & tow rescues so the field doesn't fly past!)
      const holdAiForPit = !netSession.isActive && (Boolean(activeRepairStop) || towActive);
      if (aiRacers.length > 0 && !holdAiForPit) {
        if (netSession.role !== 'client') {
          const btPre = playerVehicle.body.translation();
          const lvPre = playerVehicle.body.linvel();
          const surfPre = circuit.querySurface(btPre.x, btPre.z, nearestIdx);
          const playerLatNow =
            (btPre.x - surfPre.point.pos.x) * surfPre.point.normal.x +
            (btPre.z - surfPre.point.pos.z) * surfPre.point.normal.z;
          const playerTarget: PlayerObstructionTarget = {
            position: new THREE.Vector3(btPre.x, btPre.y, btPre.z),
            speedMs: Math.hypot(lvPre.x, lvPre.z),
            lateralOffset: playerLatNow,
            progressIdx: surfPre.index,
          };
          const extraTargets: PlayerObstructionTarget[] = Array.from(remoteCars.values()).map((rc) => {
            const rs = circuit!.querySurface(rc.position.x, rc.position.z);
            const rLat =
              (rc.position.x - rs.point.pos.x) * rs.point.normal.x +
              (rc.position.z - rs.point.pos.z) * rs.point.normal.z;
            return {
              position: rc.position.clone(),
              speedMs: rc.speedMs,
              lateralOffset: rLat,
              progressIdx: rs.index,
            };
          });
          for (const ai of aiRacers) {
            ai.update(
              fixedDt,
              canDrive,
              aiRacers,
              weatherSystem.getWetness(),
              playerTarget,
              extraTargets,
              weatherSystem.getSnowiness()
            );
          }
          runCarCollisionPass(false);
        }
        for (const ai of aiRacers) {
          ai.syncKinematicCollider();
        }
      }

      const preStepLv = playerVehicle.body.linvel();
      const preVx = preStepLv.x;
      const preVz = preStepLv.z;
      const preSpeed = Math.hypot(preVx, preVz);

      rapierWorld.step();

      // Catch catastrophic high-speed (e.g. 200-330+ km/h) wall/collider stops where Rapier zeroes velocity
      // BEFORE the post-step barrier clamp runs (prevents "stuck with zero damage" on direct hits!)
      const postStepLv = playerVehicle.body.linvel();
      const postSpeed = Math.hypot(postStepLv.x, postStepLv.z);
      const speedDrop = preSpeed - postSpeed;

      // Strict guardrail clamp so car can NEVER tunnel through the barricades off-track at 330+ km/h
      // (widened cleanly across open drive-in Repair Stop bay entries!)
      const bt = playerVehicle.body.translation();
      const sCheck = circuit.querySurface(bt.x, bt.z, nearestIdx);
      const latSign =
        (bt.x - sCheck.point.pos.x) * sCheck.point.normal.x +
          (bt.z - sCheck.point.pos.z) * sCheck.point.normal.z >=
        0
          ? 1
          : -1;
      const inRepairOpening = circuit.isInsideRepairOpening(sCheck.index, latSign);
      const maxAllowedDist = inRepairOpening ? BARRIER_OFFSET + 6.0 : BARRIER_OFFSET - 1.15;
      const nearWallAfterStop = sCheck.dist >= maxAllowedDist - 1.8 && preSpeed > 28 && speedDrop > 14;

      if (sCheck.dist > maxAllowedDist || nearWallAfterStop) {
        const dx = bt.x - sCheck.point.pos.x;
        const dz = bt.z - sCheck.point.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = dx / len;
        const nz = dz / len;
        if (sCheck.dist > maxAllowedDist) {
          playerVehicle.body.setTranslation(
            {
              x: sCheck.point.pos.x + nx * maxAllowedDist,
              y: Math.max(0.35, bt.y),
              z: sCheck.point.pos.z + nz * maxAllowedDist,
            },
            true
          );
        }
        const lv = playerVehicle.body.linvel();
        const outVel = lv.x * nx + lv.z * nz;
        const preOutVel = preVx * nx + preVz * nz;
        const effOutVel = Math.max(outVel, preOutVel);
        if (effOutVel > 0 || speedDrop > 16) {
          const totalSpd = Math.max(Math.hypot(lv.x, lv.z), preSpeed);
          const wallImpactSpeed = Math.max(effOutVel * 1.15 + totalSpd * 0.18, speedDrop * 1.05);
          const rNow = playerVehicle.body.rotation();
          const qNow = new THREE.Quaternion(rNow.x, rNow.y, rNow.z, rNow.w);
          const fwdRebound = new THREE.Vector3(0, 0, 1).applyQuaternion(qNow);

          if (wallImpactSpeed > tickImpactSpeed) {
            tickImpactSpeed = wallImpactSpeed;
            tickImpactPos = new THREE.Vector3(
              sCheck.point.pos.x + nx * (maxAllowedDist + 0.55),
              bt.y + 0.25,
              sCheck.point.pos.z + nz * (maxAllowedDist + 0.55)
            );
          }

          if (wallImpactSpeed > 5.0 && now - lastCollisionDamageMs > 380) {
            lastCollisionDamageMs = now;
            const noseIntoBarrier = fwdRebound.x * nx + fwdRebound.z * nz;
            const wallZone: 'front' | 'rear' | 'side' =
              noseIntoBarrier > 0.42 ? 'front' : noseIntoBarrier < -0.42 ? 'rear' : 'side';
            const res = playerVehicle.applyImpactDamage(wallImpactSpeed, wallZone);
            playerVisuals.setDamageState(
              playerVehicle.frontWingDamage,
              playerVehicle.rearWingDamage,
              playerVehicle.chassisDamage
            );
            if (res.wingBroken) {
              showBroadcastToast('BARRIER IMPACT', 'WING ENDPLATE BROKEN!', 'amber', 2600);
            }
          }

          // Physical barrier rebound + dramatic high-speed crash hop/launch + spin kick
          const baseVx = effOutVel > outVel ? preVx : lv.x;
          const baseVz = effOutVel > outVel ? preVz : lv.z;
          const bounceRestitution = effOutVel > 5.0 ? 1.48 : 1.25;
          const scrapeDamp = effOutVel > 18.0 ? 0.58 : effOutVel > 6.0 ? 0.68 : 0.78;
          const rx = (baseVx - bounceRestitution * Math.max(0, effOutVel) * nx) * scrapeDamp;
          const rz = (baseVz - bounceRestitution * Math.max(0, effOutVel) * nz) * scrapeDamp;
          const fwdDot = rx * fwdRebound.x + rz * fwdRebound.z;
          const clampRev = input.brake > 0.05 ? 0 : fwdDot < 0 ? -fwdDot : 0;
          const launchVy =
            wallImpactSpeed > 52
              ? Math.min(2.2, 0.8 + (wallImpactSpeed - 52) * 0.04)
              : Math.min(lv.y, 0.25);
          playerVehicle.body.setLinvel(
            {
              x: rx + fwdRebound.x * clampRev,
              y: launchVy,
              z: rz + fwdRebound.z * clampRev,
            },
            true
          );
          if (wallImpactSpeed > 4.5) {
            const avNow = playerVehicle.body.angvel();
            const crossYaw = fwdRebound.x * nz - fwdRebound.z * nx;
            const yawKick = Math.min(6.2, Math.max(0.8, wallImpactSpeed * 0.14));
            playerVehicle.body.setAngvel(
              {
                x: wallImpactSpeed > 38 ? (Math.random() - 0.5) * 1.4 : avNow.x,
                y: avNow.y - crossYaw * yawKick,
                z: avNow.z,
              },
              true
            );
          }
        }
      }

      // Glancing wall-deflection: if pressed nose-first against a barrier while driving, steer away toward track tangent
      const wallProximityDist = BARRIER_OFFSET - 2.6;
      if (sCheck.dist > wallProximityDist && canDrive && input.throttle > 0.1) {
        const wdx = bt.x - sCheck.point.pos.x;
        const wdz = bt.z - sCheck.point.pos.z;
        const wlen = Math.hypot(wdx, wdz) || 1;
        const wnx = wdx / wlen;
        const wnz = wdz / wlen;
        const rNow = playerVehicle.body.rotation();
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(
          new THREE.Quaternion(rNow.x, rNow.y, rNow.z, rNow.w)
        );
        const noseIntoWall = fwd.x * wnx + fwd.z * wnz;
        if (noseIntoWall > 0.25) {
          // Cross product (fwd × tangent) gives yaw sign to point cleanly down the track
          const yawSign = fwd.z * sCheck.point.tangent.x - fwd.x * sCheck.point.tangent.z >= 0 ? 1 : -1;
          const av = playerVehicle.body.angvel();
          playerVehicle.body.setAngvel({ x: av.x, y: yawSign * 2.2, z: av.z }, true);
        }
      }

      // Enforce zero car-to-car overlap and prevent rear car overtaking on collision
      runCarCollisionPass(true);

      physicsAccum -= fixedDt;
    }

    if (tickImpactPos && tickImpactSpeed > 1.0) {
      soundEngine.playCollision(tickImpactSpeed);
      cameraController.triggerShake(Math.min(0.48, tickImpactSpeed / 22));
      const sparkCount = Math.min(34, 12 + Math.floor(tickImpactSpeed * 1.15));
      particleSystem.emit(tickImpactPos, new THREE.Vector3(0, 2.5, 0), 'spark', sparkCount);
      particleSystem.emit(
        tickImpactPos.clone().add(new THREE.Vector3(0, 0.16, 0)),
        new THREE.Vector3((Math.random() - 0.5) * 4, 3.2, (Math.random() - 0.5) * 4),
        'spark',
        Math.min(18, 6 + Math.floor(tickImpactSpeed * 0.6))
      );
      if (tickImpactSpeed > 2.6) {
        const shardCount = Math.min(10, 2 + Math.floor(tickImpactSpeed * 0.32));
        particleSystem.emit(
          tickImpactPos,
          new THREE.Vector3(0, 2.8, 0),
          'debris',
          shardCount,
          [
            currentCustomization.primaryColor,
            currentCustomization.secondaryColor,
            currentCustomization.frontWingColor,
            currentCustomization.rearWingColor,
            '#222730',
          ]
        );
      }
    }

    if (repairCooldownSec > 0) {
      repairCooldownSec = Math.max(0, repairCooldownSec - dt);
    }

    // Trigger Tow Truck Rescue at 100 km/h whenever fuel OR tire health reaches 0%
    if (
      !towActive &&
      !activeRepairStop &&
      canDrive &&
      !localRaceFinished &&
      (playerVehicle.getFuelPct() <= 0 || playerVehicle.getTireWearPct() <= 0)
    ) {
      let bestStop = circuit.repairStops[0];
      let bestDelta = Infinity;
      for (const stop of circuit.repairStops) {
        const d = (stop.sampleIdx - nearestIdx + TRACK_SAMPLES) % TRACK_SAMPLES;
        if (d > 8 && d < bestDelta) {
          bestDelta = d;
          bestStop = stop;
        }
      }
      towActive = true;
      towTargetStop = bestStop;
      towProgressFloat = nearestIdx;
      const btNow = playerVehicle.body.translation();
      towLateralOffset =
        (btNow.x - surf.point.pos.x) * surf.point.normal.x +
        (btNow.z - surf.point.pos.z) * surf.point.normal.z;
      towToastAccum = 0.6;
      towReason = playerVehicle.getFuelPct() <= 0 ? 'OUT OF FUEL' : 'BLOWN TIRES';
      towTruck.setVisible(true);
      // Charge 20-token tow truck dispatch penalty (clamped at 0 balance so player still gets rescued)
      const prevBal = StorageManager.getTokens();
      const paidPenalty = Math.min(20, prevBal);
      StorageManager.addTokens(-20);
      updateTokenDisplays();
      showBroadcastToast(
        'TOW TRUCK · 62 MPH',
        `${towReason} · -${paidPenalty} TOK PENALTY`,
        'amber',
        2600
      );
    }

    // Drive Tow Truck + rescued car smoothly along the centerline at 100 km/h right into the pit stop bay!
    if (towActive && towTargetStop) {
      const TOW_SPEED_MS = 100 / 3.6; // Exact 100 km/h tow speed
      const approxTrackLen = 3400;
      const idxAdvance = ((TOW_SPEED_MS * dt) / approxTrackLen) * TRACK_SAMPLES;
      towProgressFloat = (towProgressFloat + idxAdvance) % TRACK_SAMPLES;
      const currIdx = Math.floor(towProgressFloat);
      const nextIdx = (currIdx + 1) % TRACK_SAMPLES;
      const alpha = towProgressFloat - currIdx;
      const currPt = circuit.points[currIdx];
      const nextPt = circuit.points[nextIdx];

      const remIdx = (towTargetStop.sampleIdx - towProgressFloat + TRACK_SAMPLES) % TRACK_SAMPLES;
      const baseDesiredLat = remIdx < 35 ? towTargetStop.side * 3.5 : 0;

      // Steer the tow truck smoothly out of the way of any AI or multiplayer cars ahead or alongside
      let desiredLat = baseDesiredLat;
      const obstacles: Array<{ lat: number; distAhead: number }> = [];
      const truckCenter = currPt.pos.clone().lerp(nextPt.pos, alpha);
      const collectObstacle = (ox: number, oz: number): void => {
        const dx = ox - truckCenter.x;
        const dz = oz - truckCenter.z;
        const along = dx * currPt.tangent.x + dz * currPt.tangent.z;
        if (along > -10 && along < 34) {
          const lat = dx * currPt.normal.x + dz * currPt.normal.z;
          obstacles.push({ lat, distAhead: along });
        }
      };
      for (const ai of aiRacers) collectObstacle(ai.position.x, ai.position.z);
      for (const rc of remoteCars.values()) collectObstacle(rc.position.x, rc.position.z);

      if (obstacles.length > 0) {
        const minClearance = (candLat: number): number => {
          let minD = 99;
          for (const ob of obstacles) {
            const d = Math.abs(candLat - ob.lat);
            if (d < minD) minD = d;
          }
          return minD;
        };
        if (minClearance(baseDesiredLat) < 3.6) {
          const candidateLanes = [-6.8, -4.6, -2.4, 0, 2.4, 4.6, 6.8];
          let bestLane = baseDesiredLat;
          let bestScore = -999;
          for (const lane of candidateLanes) {
            const clear = minClearance(lane);
            const score = Math.min(clear, 6.5) - Math.abs(lane - towLateralOffset) * 0.22 - Math.abs(lane - baseDesiredLat) * 0.08;
            if (score > bestScore) {
              bestScore = score;
              bestLane = lane;
            }
          }
          desiredLat = bestLane;
        }
      }

      const dodgeRate = desiredLat !== baseDesiredLat ? 4.2 : 2.6;
      towLateralOffset += (desiredLat - towLateralOffset) * Math.min(1, dt * dodgeRate);

      const carGroundPos = currPt.pos.clone().lerp(nextPt.pos, alpha).addScaledVector(currPt.normal, towLateralOffset);
      const carHeading = Math.atan2(currPt.tangent.x, currPt.tangent.z);
      const qCar = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), carHeading);

      playerVehicle.body.setTranslation({ x: carGroundPos.x, y: carGroundPos.y + 0.56, z: carGroundPos.z }, true);
      playerVehicle.body.setRotation({ x: qCar.x, y: qCar.y, z: qCar.z, w: qCar.w }, true);
      playerVehicle.body.setLinvel({ x: currPt.tangent.x * TOW_SPEED_MS, y: 0, z: currPt.tangent.z * TOW_SPEED_MS }, true);
      playerVehicle.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      physicsAccum = 0;

      // Place tow truck 6.4m ahead of the car along the track tangent with cable stretched between hitch & nose
      const truckPos = carGroundPos.clone().addScaledVector(currPt.tangent, 6.4);
      towTruck.root.position.set(truckPos.x, carGroundPos.y, truckPos.z);
      towTruck.root.rotation.y = carHeading;
      towTruck.cable.position.set(0, 0.44, -3.55);
      towTruck.cable.scale.set(1, 1, 1.85);
      towWheelSpin += (TOW_SPEED_MS / 0.48) * dt;
      towTruck.updateBeacon(now * 0.001, towWheelSpin);

      // Keep real car-to-car collisions and damage active even while being towed
      runCarCollisionPass(false);
      // Also deflect any AI car that clips into the tow truck itself
      if (netSession.role !== 'client') {
        for (const ai of aiRacers) {
          const dxT = ai.position.x - truckPos.x;
          const dzT = ai.position.z - truckPos.z;
          const distT = Math.hypot(dxT, dzT);
          if (distT < 3.1 && distT > 0.001) {
            const nxT = dxT / distT;
            const nzT = dzT / distT;
            const pushPos = ai.position.clone();
            pushPos.x = truckPos.x + nxT * 3.15;
            pushPos.z = truckPos.z + nzT * 3.15;
            ai.applyCollisionState(pushPos, Math.max(0, ai.speedMs * 0.72));
            if (now - (aiCollisionDamageMs.get(ai.id) ?? 0) > 380) {
              aiCollisionDamageMs.set(ai.id, now);
              ai.applyImpactDamage(Math.max(8, Math.abs(ai.speedMs - TOW_SPEED_MS) * 0.9), 'front');
              particleSystem.emit(pushPos.clone().setY(0.5), new THREE.Vector3(nxT * 4, 2, nzT * 4), 'spark', 6);
            }
          }
        }
      }

      if (telemetry) {
        telemetry.speedMs = TOW_SPEED_MS;
        telemetry.speedKmh = 100;
        telemetry.gearLabel = 'N';
      }

      towToastAccum += dt;
      if (towToastAccum >= 0.85) {
        towToastAccum = 0;
        showBroadcastToast('TOW TRUCK · 62 MPH', `${towReason} — HEADING TO PIT STOP`, 'amber', 1000);
      }

      if (remIdx <= 3.5 || remIdx > TRACK_SAMPLES - 6) {
        const destStop = towTargetStop;
        towActive = false;
        towTargetStop = null;
        towTruck.setVisible(false);
        // Grant emergency tow assistance tokens so the player can always afford needed pit stop services
        const towCosts = getPitServiceCosts(
          playerVehicle.getFuelPct(),
          playerVehicle.getTireWearPct(),
          playerVehicle.getIntegrityPct(),
          playerVehicle.getErsPct()
        );
        const neededTokens = towCosts.fuel + towCosts.tires + towCosts.repair + towCosts.ers;
        if (neededTokens > 0) {
          StorageManager.addTokens(neededTokens);
          updateTokenDisplays();
          showBroadcastToast('TOW ASSISTANCE', `+${neededTokens} TOK FOR PIT SERVICE`, 'green', 2400);
        }
        openPitStopMenu(destStop, true);
      }
    }

    // Check entry into any trackside Pit / Repair Stop Bay (including the Main Pit Stop at the start!)
    if (!towActive && !activeRepairStop && repairCooldownSec <= 0 && canDrive && !localRaceFinished) {
      const btPit = playerVehicle.body.translation();
      for (const stop of circuit.repairStops) {
        const dx = btPit.x - stop.center.x;
        const dz = btPit.z - stop.center.z;
        const along = Math.abs(dx * stop.tangent.x + dz * stop.tangent.z);
        const across = (dx * stop.normal.x + dz * stop.normal.z) * stop.side;
        if (along < 10.5 && across > -3.8 && across < 3.6) {
          openPitStopMenu(stop);
          break;
        }
      }
    }

    // Hold car cleanly in bay while choosing services or while pit crew performs the selected services
    if (activeRepairStop) {
      const stop = activeRepairStop;
      const qStop = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), stop.heading);
      playerVehicle.body.setTranslation(
        { x: stop.center.x, y: stop.center.y + 0.56, z: stop.center.z },
        true
      );
      playerVehicle.body.setRotation({ x: qStop.x, y: qStop.y, z: qStop.z, w: qStop.w }, true);
      playerVehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      playerVehicle.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      physicsAccum = 0;

      if (pitServiceActive) {
        repairTimerSec -= dt;
        repairToastAccum += dt;
        if (repairToastAccum >= 0.2 && repairTimerSec > 0) {
          repairToastAccum = 0;
          showBroadcastToast('PIT SERVICE', `SERVICING CAR · ${repairTimerSec.toFixed(1)}s`, 'green', 600);
        }

        // Emit occasional wrench/impact-gun repair sparks around the car
        if (Math.random() < 0.35) {
          const sp = stop.center.clone().add(
            new THREE.Vector3((Math.random() - 0.5) * 2.1, 0.35, (Math.random() - 0.5) * 4.2).applyQuaternion(qStop)
          );
          particleSystem.emit(sp, new THREE.Vector3(0, 1.5, 0), 'spark', 2);
        }

        if (repairTimerSec <= 0) {
          const doneLabels: string[] = [];
          if (pitChoices.fuel) {
            playerVehicle.refuel();
            lowFuelWarned = false;
            doneLabels.push('FUEL 100%');
          }
          if (pitChoices.tires) {
            playerVehicle.changeTires();
            playerVisuals.setTireWearVisual(100);
            lowTireWarned = false;
            doneLabels.push('NEW TIRES');
          }
          if (pitChoices.repair) {
            playerVehicle.repairBodyOnly();
            playerVisuals.setDamageState(0, 0, 0);
            localOnFireAnnounced = false;
            doneLabels.push('REPAIRED');
          }
          if (pitChoices.ers) {
            playerVehicle.rechargeErs();
            doneLabels.push('DRS/ERS 100%');
          }
          StorageManager.setPersistedResources(playerVehicle.getFuelPct(), playerVehicle.getTireWearPct(), playerVehicle.getErsPct(), playerVehicle.frontWingDamage, playerVehicle.rearWingDamage, playerVehicle.chassisDamage);
          playerVehicle.resetTo(stop.rejoinPos, stop.heading);
          cameraController.snapTo(stop.rejoinPos, qStop);
          activeRepairStop = null;
          pitServiceActive = false;
          repairCooldownSec = 6.0;
          showBroadcastToast('PIT STOP COMPLETE', doneLabels.join(' · ') || 'BACK ON TRACK', 'green', 2600);
        }
      }
    }

    // Animate pit crew mechanics across all Repair Stop Bays (sprint to car while repairing, return home when idle)
    for (const stop of circuit.repairStops) {
      const isWorking = activeRepairStop === stop;
      for (const cm of stop.crew) {
        const target = isWorking ? cm.workPos : cm.homePos;
        cm.group.position.lerp(target, Math.min(1, dt * (isWorking ? 5.5 : 3.2)));
        // Always face directly toward the car center (0, 0, 0) in bay-local space
        const targetYaw = isWorking ? cm.workYaw : cm.homeYaw;
        let yawDiff = targetYaw - cm.group.rotation.y;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        cm.group.rotation.y += yawDiff * Math.min(1, dt * 10);
        if (isWorking) {
          cm.group.position.y = Math.abs(Math.sin(now * 0.016 + cm.phase)) * 0.08;
          cm.leftArm.rotation.x = -0.85 + Math.sin(now * 0.028 + cm.phase) * 0.45;
          cm.rightArm.rotation.x = -0.85 - Math.sin(now * 0.028 + cm.phase) * 0.45;
        } else {
          cm.group.position.y = 0;
          cm.leftArm.rotation.x = Math.sin(now * 0.003 + cm.phase) * 0.08;
          cm.rightArm.rotation.x = -Math.sin(now * 0.003 + cm.phase) * 0.08;
        }
      }
    }

    // Automatic unstuck detection: if trying to drive/turn while pinned at < 5 km/h for 1.8s, recover onto track
    if (telemetry && !activeRepairStop) {
      const tryingToMove = canDrive && (input.throttle > 0.1 || Math.abs(input.steer) > 0.1);
      if (tryingToMove && telemetry.speedKmh < 5) {
        stuckTimer += dt;
        if (stuckTimer >= 1.8) {
          const forwardHeading = Math.atan2(surf.point.tangent.x, surf.point.tangent.z);
          const recoverPos = surf.point.pos.clone();
          playerVehicle.resetTo(recoverPos, forwardHeading);
          cameraController.snapTo(
            recoverPos,
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), forwardHeading)
          );
          stuckTimer = 0;
          wrongDirection = false;
          wrongDirectionTimer = 0;
          physicsAccum = 0;
        }
      } else {
        stuckTimer = 0;
      }
    }

    if (telemetry) {
      const t = playerVehicle.body.translation();
      const r = playerVehicle.body.rotation();
      const pVec = new THREE.Vector3(t.x, t.y, t.z);
      const pQuat = new THREE.Quaternion(r.x, r.y, r.z, r.w);

      const restOffsets = playerVisuals.wheelRestOffsets;
      const wheelRadii = playerVisuals.wheelRadii;
      const lowestTireBottomLocal = Math.min(
        restOffsets[0].y - wheelRadii[0],
        restOffsets[1].y - wheelRadii[1],
        restOffsets[2].y - wheelRadii[2],
        restOffsets[3].y - wheelRadii[3]
      );
      const avgGroundY =
        (telemetry.wheelGroundY[0] +
          telemetry.wheelGroundY[1] +
          telemetry.wheelGroundY[2] +
          telemetry.wheelGroundY[3]) *
        0.25;
      // Lock chassis ride height to the exact same GLB wheel-to-wishbone stance as the Garage Showroom!
      pVec.y = avgGroundY - lowestTireBottomLocal;

      // Sync player car visuals, ground contact shadow, brake disc glow, steering wheel & flush road-seated wheels
      playerVisuals.root.position.copy(pVec);
      playerVisuals.root.quaternion.copy(pQuat);
      const yawOnly = new THREE.Euler().setFromQuaternion(pQuat, 'YXZ');
      playerVisuals.contactShadow.position.set(pVec.x, 0.036, pVec.z);
      playerVisuals.contactShadow.rotation.set(-Math.PI / 2, 0, yawOnly.y);

      playerVisuals.helmetGroup.visible = cameraController.mode !== 'cockpit';
      playerVisuals.steeringWheel.rotation.z = telemetry.steerAngle * 2.2;
      playerVisuals.setDrsOpen(telemetry.drsActive);
      playerVisuals.brakeLightMat.emissiveIntensity = telemetry.brake > 0.15 ? 3.2 : 0.65;

      const heatInput = telemetry.brake > 0.15 && telemetry.speedKmh > 75 ? (telemetry.speedKmh / 300) * telemetry.brake : 0;
      brakeHeat = THREE.MathUtils.clamp(brakeHeat + (heatInput * 2.4 - 0.35) * dt, 0, 1);
      playerVisuals.setBrakeGlow(brakeHeat);
      playerVisuals.setWheelBlur(telemetry.speedKmh);
      playerVisuals.setTireWearVisual(telemetry.tireWearPct, (100 - telemetry.integrityPct) / 100);
      playerVisuals.updateCockpitDash(telemetry.speedKmh, telemetry.gearLabel, telemetry.rpmRatio, telemetry.drsActive);

      // Console-style radial speed motion blur above 120 km/h + subtle broadcast vignette
      const speedBlur = graphics.motionBlur ? THREE.MathUtils.clamp((telemetry.speedKmh - 120) / 210, 0, 1) : 0;
      postFxPass.uniforms.uBlurStrength.value += (speedBlur - postFxPass.uniforms.uBlurStrength.value) * Math.min(1, dt * 8);
      postFxPass.uniforms.uVignette.value = 0.22 + speedBlur * 0.14;

      if (telemetry.gear !== lastGearNum) {
        if (canDrive) soundEngine.playGearShift(telemetry.gear > lastGearNum);
        lastGearNum = telemetry.gear;
      }

      for (let i = 0; i < 4; i++) {
        const localW = new THREE.Vector3(restOffsets[i].x, restOffsets[i].y, restOffsets[i].z);
        const wPos = localW.applyQuaternion(pQuat).add(pVec);
        // Seat every tire cleanly on the road surface (never hovering above the asphalt)
        wPos.y = telemetry.wheelGroundY[i] + wheelRadii[i];
        playerVisuals.wheels[i].position.copy(wPos);
        const steerQ = i < 2 ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), telemetry.steerAngle) : new THREE.Quaternion();
        const camberQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), playerVisuals.wheelDamageCamber[i]);
        const spinQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), telemetry.wheelRotations[i]);
        playerVisuals.wheels[i].quaternion.copy(pQuat).multiply(steerQ).multiply(camberQ).multiply(spinQ);
      }

      // Particles (gravel, rain spray, tire smoke, titanium skid-block floor sparks)
      const lv = playerVehicle.body.linvel();
      const velVec = new THREE.Vector3(lv.x, lv.y, lv.z);
      if (telemetry.speedKmh > 30) {
        if (surf.surface === 'gravel' || surf.surface === 'grass') {
          particleSystem.emit(pVec, velVec, 'gravel', 2);
        } else if (telemetry.brake > 0.7 && telemetry.speedKmh > 110) {
          particleSystem.emit(pVec, velVec, 'smoke', 1);
        }
        if ((surf.onCurb && telemetry.speedKmh > 165) || (telemetry.speedKmh > 255 && Math.random() < 0.25)) {
          particleSystem.emit(pVec, velVec, 'spark', 2);
        }
        // Exhaust flame & spark jet shooting out the back of the car while ERS Boost is active!
        if (input.ersBoost && telemetry.ersPct > 1 && telemetry.speedKmh > 12) {
          const boostJetPos = new THREE.Vector3(0, 0.28, -2.18).applyQuaternion(pQuat).add(pVec);
          const jetVel = new THREE.Vector3(0, 0.2, -12).applyQuaternion(pQuat).add(velVec.clone().multiplyScalar(0.55));
          particleSystem.emit(boostJetPos, jetVel, 'fire', 3);
          if (Math.random() < 0.55) {
            particleSystem.emit(boostJetPos, jetVel, 'spark', 2);
          }
        }
      }
      // Heavy car damage (<= 68% integrity) billows continuous dark smoke from the actual damaged zone (front/side/rear)
      // Once integrity drops under 15%, the car catches fire with turbulent flames, embers & flickering firelight!
      const localTotalDmg = (100 - telemetry.integrityPct) / 100;
      const localOnFire = telemetry.integrityPct < 15;
      const pFrontDmg = playerVehicle.frontWingDamage;
      const pRearDmg = playerVehicle.rearWingDamage;
      const pBodyDmg = playerVehicle.chassisDamage;
      if (localOnFire && !localOnFireAnnounced) {
        localOnFireAnnounced = true;
        showBroadcastToast('CRITICAL DAMAGE', 'CAR ON FIRE! FIND REPAIR STOP', 'red', 3200);
      }
      if (localTotalDmg >= 0.32) {
        const smokeSeverity = THREE.MathUtils.clamp((localTotalDmg - 0.32) / 0.45, 0, 1);
        if (Math.random() < 0.55 + smokeSeverity * 0.45) {
          const engSmokePos = pickDamageEmitLocalOffset(pFrontDmg, pRearDmg, pBodyDmg).applyQuaternion(pQuat).add(pVec);
          const puffCount = localOnFire ? 4 : smokeSeverity > 0.65 ? 3 : smokeSeverity > 0.3 ? 2 : 1;
          particleSystem.emit(engSmokePos, velVec, 'damage_smoke', puffCount);
        }
      }
      if (localOnFire) {
        const firePos = pickDamageEmitLocalOffset(pFrontDmg, pRearDmg, pBodyDmg).applyQuaternion(pQuat).add(pVec);
        particleSystem.emit(firePos, velVec, 'fire', 4);
        if (Math.random() < 0.45) {
          particleSystem.emit(firePos, velVec, 'spark', 1);
        }
        const lightLocal =
          pRearDmg > pFrontDmg + 0.15
            ? new THREE.Vector3(0, 0.38, -1.25)
            : new THREE.Vector3(0, 0.32, 1.68);
        fireLight.position.copy(lightLocal.applyQuaternion(pQuat).add(pVec));
        fireLight.intensity = 3.2 + Math.sin(now * 0.033) * 0.95 + Math.sin(now * 0.079) * 0.55;
      } else {
        fireLight.intensity = 0;
      }
      for (const rc of remoteCars.values()) {
        if (rc.totalDamage >= 0.32) {
          const rcSev = THREE.MathUtils.clamp((rc.totalDamage - 0.32) / 0.45, 0, 1);
          const rcOnFire = rc.totalDamage > 0.85;
          if (Math.random() < 0.5 + rcSev * 0.45) {
            const rcFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rc.quaternion);
            const rcVel = rcFwd.multiplyScalar(rc.speedMs);
            const rcSmokePos = pickDamageEmitLocalOffset(rc.frontDamage, rc.rearDamage, rc.bodyDamage)
              .applyQuaternion(rc.quaternion)
              .add(rc.position);
            particleSystem.emit(rcSmokePos, rcVel, 'damage_smoke', rcOnFire ? 3 : rcSev > 0.5 ? 2 : 1);
            if (rcOnFire) {
              const rcFirePos = pickDamageEmitLocalOffset(rc.frontDamage, rc.rearDamage, rc.bodyDamage)
                .applyQuaternion(rc.quaternion)
                .add(rc.position);
              particleSystem.emit(rcFirePos, rcVel, 'fire', 3);
            }
          }
        }
      }
      for (const ai of aiRacers) {
        const aiTotalDmg = ai.frontDamage * 0.42 + ai.rearDamage * 0.26 + ai.bodyDamage * 0.32;
        if (aiTotalDmg >= 0.32 && ai.position.distanceToSquared(pVec) < 22500) {
          const aiSev = THREE.MathUtils.clamp((aiTotalDmg - 0.32) / 0.45, 0, 1);
          const aiOnFire = aiTotalDmg > 0.85;
          if (Math.random() < 0.75 + aiSev * 0.25) {
            const aiFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(ai.quaternion);
            const aiVel = aiFwd.multiplyScalar(ai.speedMs);
            const aiSmokePos = pickDamageEmitLocalOffset(ai.frontDamage, ai.rearDamage, ai.bodyDamage)
              .applyQuaternion(ai.quaternion)
              .add(ai.position);
            particleSystem.emit(aiSmokePos, aiVel, 'damage_smoke', aiOnFire ? 4 : aiSev > 0.45 ? 3 : 2);
            if (aiOnFire) {
              const aiFirePos = pickDamageEmitLocalOffset(ai.frontDamage, ai.rearDamage, ai.bodyDamage)
                .applyQuaternion(ai.quaternion)
                .add(ai.position);
              particleSystem.emit(aiFirePos, aiVel, 'fire', 4);
            }
          }
        }
      }

      // Sync AI visuals + rain brake light pulse (no water spray line behind cars)
      const rainingNow = weatherSystem.isRaining();
      const rainPulse = rainingNow ? (Math.sin(now * 0.018) > 0 ? 2.8 : 0.3) : 0.5;
      for (const ai of aiRacers) {
        ai.syncVisuals();
        ai.visuals.setWheelBlur(ai.speedMs * 3.6);
        ai.visuals.brakeLightMat.emissiveIntensity = rainPulse;
      }

      // Lap & Sector progression
      if (canDrive) {
        raceElapsedSec += dt;
        lapTime += dt;

        const prevProg = ((prevIdx - circuit.startIdx + TRACK_SAMPLES) % TRACK_SAMPLES) / TRACK_SAMPLES;
        const currProg = ((nearestIdx - circuit.startIdx + TRACK_SAMPLES) % TRACK_SAMPLES) / TRACK_SAMPLES;
        const deltaIdx = (nearestIdx - prevIdx + TRACK_SAMPLES) % TRACK_SAMPLES;
        if (deltaIdx < TRACK_SAMPLES / 2) playerTotalProgress += deltaIdx;

        // Auto-repair checkpoints at 25%, 50%, and 75% of the lap (restores +15% integrity)
        for (const cp of circuit.checkpoints) {
          if (!triggeredCheckpoints.has(cp.pct) && prevProg < cp.pct && currProg >= cp.pct && currProg - prevProg < 0.2) {
            triggeredCheckpoints.add(cp.pct);
            const beforePct = playerVehicle.getIntegrityPct();
            playerVehicle.partialRepair(0.15);
            const afterPct = playerVehicle.getIntegrityPct();
            playerVisuals.setDamageState(
              playerVehicle.frontWingDamage,
              playerVehicle.rearWingDamage,
              playerVehicle.chassisDamage
            );
            if (afterPct >= 15) localOnFireAnnounced = false;
            soundEngine.playBeep(660, 0.14, 0.11);
            const gained = afterPct - beforePct;
            showBroadcastToast(
              `CHECKPOINT ${Math.round(cp.pct * 100)}%`,
              gained > 0 ? `+${gained}% REPAIRED · NOW ${afterPct}%` : 'CAR AT 100% INTEGRITY',
              'green',
              2600
            );
          }
        }

        if (maxSector === 0 && currProg >= 0.33 && currProg < 0.66) maxSector = 1;
        else if (maxSector === 1 && currProg >= 0.66 && currProg < 0.95) maxSector = 2;
        else if (maxSector === 2 && currProg >= 0.90) maxSector = 3;

        if (maxSector === 3 && prevProg > 0.85 && currProg < 0.15) {
          lastLap = lapTime;
          lastLapValid = lapValid;
          if (lapValid && (bestLap === null || lapTime < bestLap)) {
            bestLap = lapTime;
            StorageManager.setBestLap(circuit.definition.id, bestLap);
            showBroadcastToast('NEW PERSONAL BEST', `FASTEST LAP · ${formatTime(bestLap)}`, 'purple', 3000);
            if (currentLapGhostBuffer.length > 10) {
              bestLapGhostFrames = [...currentLapGhostBuffer];
            }
          }
          currentLapGhostBuffer = [];
          lap++;
          lapTime = 0;
          lapValid = true;
          maxSector = 0;
          triggeredCheckpoints.clear();

          if (selectedMode !== 'practice' && selectedMode !== 'timetrial' && lap === raceLaps && raceLaps > 1) {
            showBroadcastToast('WHITE FLAG', 'FINAL LAP — PUSH NOW!', 'amber', 3200);
          }

          if (selectedMode !== 'practice' && selectedMode !== 'timetrial' && lap > raceLaps) {
            localRaceFinished = true;
            localFinishTimeSec = raceElapsedSec;
            if (netSession.isActive) {
              netSession.sendFinished(playerTotalProgress, raceElapsedSec);
            }
            const standings = computeCombinedRaceStandings();
            const rank = standings.findIndex((s) => s.isPlayer) + 1;
            showBroadcastToast('CHEQUERED FLAG', `FINISHED P${rank}`, 'red', 3000);
            finishSession(rank);
          }
        }

        // Ghost car playback & recording
        if (selectedMode === 'timetrial') {
          currentLapGhostBuffer.push({ px: t.x, py: t.y, pz: t.z, qx: r.x, qy: r.y, qz: r.z, qw: r.w });
          if (ghostVisuals && bestLapGhostFrames.length > 0) {
            const gIdx = Math.min(bestLapGhostFrames.length - 1, Math.floor(lapTime * 60));
            const gf = bestLapGhostFrames[gIdx];
            ghostVisuals.root.position.set(gf.px, gf.py, gf.pz);
            ghostVisuals.root.quaternion.set(gf.qx, gf.qy, gf.qz, gf.qw);
          }
        }

        // Replay recording (store exact damage & visual chassis height so replay matches live race)
        replayRecorder.record(dt, raceElapsedSec, [
          {
            id: 'player',
            px: pVec.x,
            py: pVec.y,
            pz: pVec.z,
            qx: pQuat.x,
            qy: pQuat.y,
            qz: pQuat.z,
            qw: pQuat.w,
            steer: telemetry.steerAngle,
            wheelRot: telemetry.wheelRotations[0],
            speedKmh: telemetry.speedKmh,
            frontDmg: telemetry.frontWingDamage,
            rearDmg: telemetry.rearWingDamage,
            bodyDmg: telemetry.chassisDamage,
          },
          ...aiRacers.map((a) => ({
            id: a.id,
            px: a.position.x,
            py: a.position.y,
            pz: a.position.z,
            qx: a.quaternion.x,
            qy: a.quaternion.y,
            qz: a.quaternion.z,
            qw: a.quaternion.w,
            steer: 0,
            wheelRot: a.wheelSpin,
            speedKmh: Math.round(a.speedMs * 3.6),
            frontDmg: a.frontDamage,
            rearDmg: a.rearDamage,
            bodyDmg: a.bodyDamage,
          })),
        ]);
      }

      // Broadcast local car snapshot (& host AI snapshots) at 20 Hz during online races
      if (netSession.isActive && now - lastNetSendMs >= 1000 / NET_SEND_HZ) {
        lastNetSendMs = now;
        const signedFwdSpeed = velVec.dot(new THREE.Vector3(0, 0, 1).applyQuaternion(pQuat));
        netSession.sendLocalState(
          packSnapshot({
            px: t.x,
            py: t.y,
            pz: t.z,
            qx: r.x,
            qy: r.y,
            qz: r.z,
            qw: r.w,
            speed: signedFwdSpeed,
            prog: playerTotalProgress,
            lap,
            steer: telemetry.steerAngle,
            frontDmg: telemetry.frontWingDamage,
            rearDmg: telemetry.rearWingDamage,
            bodyDmg: telemetry.chassisDamage,
            tireWear: telemetry.tireWearPct,
            towed: towActive,
          })
        );
        if (netSession.isHost && aiRacers.length > 0) {
          netSession.sendAi(
            aiRacers.map((ai) =>
              packSnapshot({
                px: ai.position.x,
                py: ai.position.y,
                pz: ai.position.z,
                qx: ai.quaternion.x,
                qy: ai.quaternion.y,
                qz: ai.quaternion.z,
                qw: ai.quaternion.w,
                speed: ai.speedMs,
                prog: ai.totalProgress,
                lap: ai.lap,
                steer: 0,
                frontDmg: ai.frontDamage,
                rearDmg: ai.rearDamage,
                bodyDmg: ai.bodyDamage,
              })
            )
          );
        }
      }

      const cloudCover = weatherSystem.getCloudCover();
      envController?.update(now * 0.001, pVec, weatherSystem.isNight(), cloudCover);
      circuit?.updateAtmosphere?.(now * 0.001, cloudCover);
      weatherSystem.update(
        dt,
        pVec,
        graphics.drawDistance,
        (x, z) => (circuit ? circuit.querySurface(x, z).dist : 999),
        new THREE.Vector3(0, 0, 1).applyQuaternion(pQuat)
      );
      particleSystem.update(dt);
      speedWindEffect.update(
        dt,
        pVec,
        pQuat,
        telemetry.speedKmh,
        weatherSystem.getWetness(),
        cameraController.mode !== 'top'
      );
      tireMarkSystem.update(
        dt,
        pVec,
        pQuat,
        surf.point.pos.y,
        telemetry.speedKmh,
        telemetry.brake,
        telemetry.steerAngle,
        surf.surface
      );
      // Rival passing Doppler whoosh
      if (canDrive && aiRacers.length > 0 && telemetry.speedMs > 18) {
        for (const ai of aiRacers) {
          const dSq = ai.position.distanceToSquared(pVec);
          if (dSq < 34) {
            const relSpeed = Math.abs(telemetry.speedMs - ai.speedMs);
            if (relSpeed > 4.5) {
              soundEngine.playPassWhoosh(relSpeed + 12);
            }
            break;
          }
        }
      }

      // Grandstand crowd roar proximity (strongest blasting past main grandstands at start/finish)
      const sfDist = pVec.distanceTo(circuit.points[circuit.startIdx].pos);
      const crowdProx = THREE.MathUtils.clamp(1 - sfDist / 135, 0, 1);

      soundEngine.update(
        telemetry.rpmRatio,
        telemetry.throttle,
        telemetry.speedMs,
        surf.surface,
        weatherSystem.isRaining(),
        true,
        telemetry.lateralSlipSpeed,
        telemetry.ersActive,
        crowdProx
      );
      cameraController.update(
        camera,
        pVec,
        pQuat,
        telemetry.speedMs,
        telemetry.throttle,
        telemetry.brake,
        dt,
        telemetry.latG,
        telemetry.longG,
        surf.onCurb,
        telemetry.ersActive
      );
      updateHudTelemetry(telemetry, surf.onTrack, surf.drsZone);
      drawMinimap();
    }
  } else if (appState === 'replay' && playerVisuals) {
    const totalFrames = replayRecorder.getFrameCount();
    if (replayPlaying && totalFrames > 1) {
      replayIndex = (replayIndex + dt * 30 * replaySpeed) % totalFrames;
      $<HTMLInputElement>('rep-scrubber').value = String(Math.floor(replayIndex));
    }
    const idxA = Math.floor(replayIndex);
    const idxB = totalFrames > 1 ? Math.min(totalFrames - 1, idxA + 1) : idxA;
    const alpha = Math.max(0, Math.min(1, replayIndex - idxA));
    const frameA = replayRecorder.getFrameAt(idxA);
    const frameB = replayRecorder.getFrameAt(idxB);
    if (frameA && frameB && frameA.cars.length > 0) {
      const syncReplayCar = (
        vis: FormulaCarVisuals,
        carSlot: number,
        cfA: (typeof frameA.cars)[number],
        cfB: (typeof frameB.cars)[number] | undefined,
        emitFx: boolean,
        isPlayerCar: boolean
      ): { pos: THREE.Vector3; quat: THREE.Quaternion; speedMs: number } => {
        const b = cfB && cfB.id === cfA.id ? cfB : cfA;
        const pos = new THREE.Vector3(cfA.px, cfA.py, cfA.pz).lerp(
          new THREE.Vector3(b.px, b.py, b.pz),
          alpha
        );
        const quat = new THREE.Quaternion(cfA.qx, cfA.qy, cfA.qz, cfA.qw).slerp(
          new THREE.Quaternion(b.qx, b.qy, b.qz, b.qw),
          alpha
        );
        const steer = THREE.MathUtils.lerp(cfA.steer, b.steer, alpha);
        const speedKmh = THREE.MathUtils.lerp(cfA.speedKmh, b.speedKmh, alpha);
        const speedMs = speedKmh / 3.6;
        const fDmg = cfA.frontDmg ?? 0;
        const rDmg = cfA.rearDmg ?? 0;
        const bDmg = cfA.bodyDmg ?? 0;

        // Smooth continuous forward wheel spin eliminates the 30Hz wagon-wheel backwards illusion!
        const prevSpin = replayWheelSpins[carSlot] ?? 0;
        const nextSpin = replayPlaying ? prevSpin + (speedMs / 0.355) * dt * replaySpeed : prevSpin;
        replayWheelSpins[carSlot] = nextSpin;

        vis.root.position.copy(pos);
        vis.root.quaternion.copy(quat);
        const yawOnly = new THREE.Euler().setFromQuaternion(quat, 'YXZ');
        vis.contactShadow.position.set(pos.x, 0.036, pos.z);
        vis.contactShadow.rotation.set(-Math.PI / 2, 0, yawOnly.y);
        vis.setDamageState(fDmg, rDmg, bDmg);
        vis.setTireWearVisual(100, fDmg * 0.42 + rDmg * 0.26 + bDmg * 0.32);
        vis.setWheelBlur(Math.abs(speedKmh));
        vis.steeringWheel.rotation.z = steer * 2.2;
        for (let w = 0; w < 4; w++) {
          const wLocal = vis.wheelRestOffsets[w].clone();
          const wPos = wLocal.applyQuaternion(quat).add(pos);
          vis.wheels[w].position.copy(wPos);
          const steerQ = w < 2 ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), steer) : new THREE.Quaternion();
          const camberQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), vis.wheelDamageCamber[w]);
          const spinQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), nextSpin);
          vis.wheels[w].quaternion.copy(quat).multiply(steerQ).multiply(camberQ).multiply(spinQ);
        }

        if (emitFx) {
          const totalDmg = fDmg * 0.42 + rDmg * 0.26 + bDmg * 0.32;
          const onFire = totalDmg > 0.85;
          const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
          const vel = fwd.multiplyScalar(speedMs);
          if (totalDmg >= 0.32) {
            const sev = THREE.MathUtils.clamp((totalDmg - 0.32) / 0.45, 0, 1);
            if (Math.random() < 0.65 + sev * 0.35) {
              const sPos = pickDamageEmitLocalOffset(fDmg, rDmg, bDmg).applyQuaternion(quat).add(pos);
              particleSystem.emit(sPos, vel, 'damage_smoke', onFire ? 4 : sev > 0.45 ? 3 : 2);
            }
          }
          if (onFire) {
            const fPos = pickDamageEmitLocalOffset(fDmg, rDmg, bDmg).applyQuaternion(quat).add(pos);
            particleSystem.emit(fPos, vel, 'fire', isPlayerCar ? 4 : 3);
            if (isPlayerCar) {
              const lightLocal =
                rDmg > fDmg + 0.15 ? new THREE.Vector3(0, 0.38, -1.25) : new THREE.Vector3(0, 0.32, 1.68);
              fireLight.position.copy(lightLocal.applyQuaternion(quat).add(pos));
              fireLight.intensity = 3.2 + Math.sin(now * 0.033) * 0.95 + Math.sin(now * 0.079) * 0.55;
            }
          } else if (isPlayerCar) {
            fireLight.intensity = 0;
          }
        }
        return { pos, quat, speedMs };
      };

      const poses: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion; speedMs: number }> = [];
      poses.push(syncReplayCar(playerVisuals, 0, frameA.cars[0], frameB.cars[0], replayPlaying, true));
      for (let i = 1; i < frameA.cars.length && i - 1 < aiRacers.length; i++) {
        poses.push(syncReplayCar(aiRacers[i - 1].visuals, i, frameA.cars[i], frameB.cars[i], replayPlaying, false));
      }

      const maxSlot = poses.length - 1;
      if (replayTargetCarIdx > maxSlot) {
        replayTargetCarIdx = 0;
        updateReplayCarLabel();
      }
      const focusPose = poses[replayTargetCarIdx] || poses[0];

      // Hide helmet only on the car currently being watched in Cockpit camera mode
      playerVisuals.helmetGroup.visible = !(replayTargetCarIdx === 0 && cameraController.mode === 'cockpit');
      for (let i = 0; i < aiRacers.length; i++) {
        aiRacers[i].visuals.helmetGroup.visible = !(replayTargetCarIdx === i + 1 && cameraController.mode === 'cockpit');
      }

      cameraController.update(camera, focusPose.pos, focusPose.quat, focusPose.speedMs, 0, 0, dt);

      if (replayPlaying) {
        particleSystem.update(dt * replaySpeed);
      }
      const cloudCover = weatherSystem.getCloudCover();
      envController?.update(now * 0.001, focusPose.pos, weatherSystem.isNight(), cloudCover);
      circuit?.updateAtmosphere?.(now * 0.001, cloudCover);
      weatherSystem.update(
        dt,
        focusPose.pos,
        graphics.drawDistance,
        (x, z) => (circuit ? circuit.querySurface(x, z).dist : 999),
        new THREE.Vector3(0, 0, 1).applyQuaternion(focusPose.quat)
      );
      sunLight.position.set(focusPose.pos.x + 55, focusPose.pos.y + 85, focusPose.pos.z + 35);
      sunLight.target.position.copy(focusPose.pos);
    }
  }

  if (graphics.bloom) composer.render();
  else renderer.render(scene, camera);
}

// --- Bootstrap ---
function renderUpdateLog(): void {
  const listEl = document.getElementById('update-log-list');
  if (!listEl) return;
  const nonEmptyDays = UPDATE_LOG_ENTRIES.filter((day) => day.updates.length > 0);
  listEl.innerHTML = nonEmptyDays
    .map(
      (day) => `
      <div class="update-day-card">
        <div class="update-day-header">
          <strong>${day.label}</strong>
          <span class="update-day-count mono">${day.updates.length} ${day.updates.length === 1 ? 'UPDATE' : 'UPDATES'}</span>
        </div>
        <ul class="update-items">
          ${day.updates.map((u) => `<li>${u}</li>`).join('')}
        </ul>
      </div>`
    )
    .join('');
}

function initTouchControls(): void {
  const container = document.getElementById('touch-controls');
  if (!container) return;
  const isTouchDevice =
    (typeof window !== 'undefined' &&
      ('ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        window.matchMedia?.('(pointer: coarse)').matches ||
        window.innerWidth <= 900));
  container.classList.toggle('hidden', !isTouchDevice);
  document.getElementById('app')?.classList.toggle('has-touch', isTouchDevice);

  const bindHold = (
    id: string,
    control: 'throttle' | 'brake' | 'left' | 'right' | 'boost'
  ): void => {
    const el = document.getElementById(id);
    if (!el) return;
    const setDown = (e: Event) => {
      e.preventDefault();
      el.classList.add('pressed');
      inputManager.setTouchState(control, true);
    };
    const setUp = (e: Event) => {
      e.preventDefault();
      el.classList.remove('pressed');
      inputManager.setTouchState(control, false);
    };
    el.addEventListener('pointerdown', setDown);
    el.addEventListener('pointerup', setUp);
    el.addEventListener('pointercancel', setUp);
    el.addEventListener('pointerleave', setUp);
    el.addEventListener('touchstart', setDown, { passive: false });
    el.addEventListener('touchend', setUp, { passive: false });
    el.addEventListener('touchcancel', setUp, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };

  bindHold('tc-gas', 'throttle');
  bindHold('tc-brake', 'brake');
  bindHold('tc-left', 'left');
  bindHold('tc-right', 'right');
  bindHold('tc-boost', 'boost');

  const bindTap = (id: string, fn: () => void): void => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', (e) => {
      e.preventDefault();
      fn();
    });
  };

  bindTap('tc-shift-up', () => inputManager.triggerShiftUp());
  bindTap('tc-shift-down', () => inputManager.triggerShiftDown());
  bindTap('tc-drs', () => {
    const on = inputManager.toggleDrs();
    document.getElementById('tc-drs')?.classList.toggle('active', on);
  });
  bindTap('tc-cam', () => inputManager.triggerCameraCycle());
  bindTap('tc-line', () => inputManager.triggerToggleRacingLine());
  bindTap('tc-map', () => inputManager.triggerToggleMinimap());
  bindTap('tc-reset', () => inputManager.triggerResetCar());
  bindTap('tc-pause', () => inputManager.triggerTogglePause());
}

async function bootstrap(): Promise<void> {
  weatherSystem.setMenuMode(true);
  loadingProgress.style.width = '40%';
  loadingStatus.textContent = 'Loading Formula 1 3D Car...';

  // Kick off Rapier WASM in background without blocking initial 3D car preview!
  void ensureRapierReady();

  const initialSpec = getCarSpecById(selectedCarId);
  // Load ONLY the active car GLB (~450 KB) before showing the garage so the showroom & race always use the exact same 3D GLB model,
  // while preloading remaining car models silently in the background.
  await ensureCarModelForSpec(initialSpec);
  void preloadActiveCarFirst(initialSpec);

  loadingProgress.style.width = '90%';
  renderCarList();
  syncCustomizationInputs();
  renderSavedDesigns();
  renderCircuitList();
  updateMenuSummary();
  renderUpdateLog();
  renderReplayList();
  initTouchControls();

  garageShowroom.showCar(initialSpec, currentCustomization);

  loadingProgress.style.width = '100%';
  loadingScreen.classList.add('hidden');
  menuScreen.classList.remove('hidden');
  appState = 'menu';

  requestAnimationFrame(animate);
}

void bootstrap();
