import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CarCustomization, CarSpec, DecalStyle, PaintFinish } from '../types';
import {
  createAutoPaintMicroTexture,
  createCarbonBumpTexture,
  createCarbonFiberTexture,
  createCarContactShadowTexture,
  createCarSideDecalTexture,
  createCarTopDecalTexture,
  createCleanTireTextures,
  createNumberDecalTexture,
  createWheelBlurTexture,
  createWheelBrandTexture,
  createWingBrandTexture,
} from '../utils/textures';

export interface FormulaCarVisuals {
  root: THREE.Group;
  wheels: THREE.Group[];
  wheelRestOffsets: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  wheelRadii: [number, number, number, number];
  contactShadow: THREE.Mesh;
  helmetGroup: THREE.Group;
  steeringWheel: THREE.Group;
  drsFlap: THREE.Mesh;
  brakeLightMat: THREE.MeshStandardMaterial;
  setBrakeGlow: (heat: number) => void;
  setWheelBlur: (speedKmh: number) => void;
  applyCustomization: (custom: CarCustomization) => void;
  updateCockpitDash: (kmh: number, gear: string, rpmRatio: number, drsActive: boolean) => void;
  setDrsOpen: (open: boolean) => void;
  setDamageState: (frontDmg: number, rearDmg: number, bodyDmg: number) => void;
}

type GlbKey = 'f226' | 'f222';

const GLB_URLS: Record<GlbKey, string> = {
  f226: '/models/cars/f226.glb',
  f222: '/models/cars/f222.glb',
};

const glbRawCache = new Map<GlbKey, THREE.Group>();
const glbPending = new Map<GlbKey, Promise<void>>();
let sharedLoader: GLTFLoader | null = null;

// Lazily created shared PBR detail maps so all cars reuse GPU textures efficiently
let cachedCarbonTex: THREE.CanvasTexture | null = null;
let cachedCarbonBump: THREE.CanvasTexture | null = null;
let cachedTireTextures: { roughnessMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null = null;
let cachedAutoPaintMicro: { roughnessMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null = null;
let cachedContactShadowTex: THREE.CanvasTexture | null = null;
let cachedWheelBlurTex: THREE.CanvasTexture | null = null;

function getSharedTextures() {
  if (!cachedCarbonTex) cachedCarbonTex = createCarbonFiberTexture();
  if (!cachedCarbonBump) cachedCarbonBump = createCarbonBumpTexture();
  if (!cachedTireTextures) cachedTireTextures = createCleanTireTextures();
  if (!cachedAutoPaintMicro) cachedAutoPaintMicro = createAutoPaintMicroTexture();
  if (!cachedContactShadowTex) cachedContactShadowTex = createCarContactShadowTexture();
  if (!cachedWheelBlurTex) cachedWheelBlurTex = createWheelBlurTexture();
  return {
    carbonTex: cachedCarbonTex,
    carbonBump: cachedCarbonBump,
    tireTextures: cachedTireTextures,
    autoPaintMicro: cachedAutoPaintMicro,
    contactShadowTex: cachedContactShadowTex,
    wheelBlurTex: cachedWheelBlurTex,
  };
}

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

export function loadGlbKey(key: GlbKey): Promise<void> {
  if (glbRawCache.has(key)) return Promise.resolve();
  const existing = glbPending.get(key);
  if (existing) return existing;

  const promise = MeshoptDecoder.ready
    .then(
      () =>
        new Promise<void>((resolve) => {
          getLoader().load(
            GLB_URLS[key],
            (gltf) => {
              glbRawCache.set(key, gltf.scene);
              resolve();
            },
            undefined,
            () => resolve()
          );
        })
    )
    .catch(() => undefined);

  glbPending.set(key, promise);
  return promise;
}

export async function preloadActiveCarFirst(spec: CarSpec): Promise<void> {
  const primaryKey = pickGlbKeyForSpec(spec);
  await loadGlbKey(primaryKey);
  for (const key of Object.keys(GLB_URLS) as GlbKey[]) {
    if (key !== primaryKey) {
      void loadGlbKey(key);
    }
  }
}

export async function ensureCarModelForSpec(spec: CarSpec): Promise<void> {
  await loadGlbKey(pickGlbKeyForSpec(spec));
}

function configureFinish(
  mat: THREE.MeshPhysicalMaterial,
  finish: PaintFinish,
  carbonTex: THREE.CanvasTexture,
  carbonBump: THREE.CanvasTexture,
  autoPaintMicro: { roughnessMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }
): void {
  mat.map = null;
  mat.roughnessMap = null;
  mat.bumpMap = null;
  mat.bumpScale = 0;
  mat.ior = 1.56;
  mat.specularIntensity = 1.0;
  mat.envMapIntensity = 2.05;

  switch (finish) {
    case 'glossy':
      // Multi-coat F1 automotive metallic-satin lacquer under high-gloss clearcoat
      mat.roughness = 0.24;
      mat.metalness = 0.30;
      mat.roughnessMap = autoPaintMicro.roughnessMap;
      mat.bumpMap = autoPaintMicro.bumpMap;
      mat.bumpScale = 0.0016;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.035;
      mat.iridescence = 0;
      break;
    case 'matte':
      // Modern F1 satin-matte aero paint (Ferrari/Red Bull style)
      mat.roughness = 0.48;
      mat.metalness = 0.16;
      mat.roughnessMap = autoPaintMicro.roughnessMap;
      mat.bumpMap = autoPaintMicro.bumpMap;
      mat.bumpScale = 0.0012;
      mat.clearcoat = 0.22;
      mat.clearcoatRoughness = 0.34;
      mat.envMapIntensity = 1.45;
      mat.iridescence = 0;
      break;
    case 'metallic':
      mat.roughness = 0.20;
      mat.metalness = 0.84;
      mat.roughnessMap = autoPaintMicro.roughnessMap;
      mat.bumpMap = autoPaintMicro.bumpMap;
      mat.bumpScale = 0.0018;
      mat.clearcoat = 0.98;
      mat.clearcoatRoughness = 0.04;
      mat.envMapIntensity = 2.2;
      mat.iridescence = 0;
      break;
    case 'carbon':
      mat.map = carbonTex;
      mat.bumpMap = carbonBump;
      mat.bumpScale = 0.008;
      mat.roughness = 0.32;
      mat.metalness = 0.24;
      mat.clearcoat = 0.78;
      mat.clearcoatRoughness = 0.10;
      mat.envMapIntensity = 1.65;
      mat.iridescence = 0;
      break;
    case 'pearlescent':
      mat.roughness = 0.18;
      mat.metalness = 0.44;
      mat.roughnessMap = autoPaintMicro.roughnessMap;
      mat.bumpMap = autoPaintMicro.bumpMap;
      mat.bumpScale = 0.0015;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.03;
      mat.envMapIntensity = 2.15;
      mat.iridescence = 0.92;
      mat.iridescenceIOR = 1.45;
      break;
    case 'chrome':
      mat.roughness = 0.04;
      mat.metalness = 1.0;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.02;
      mat.envMapIntensity = 2.4;
      mat.iridescence = 0;
      break;
  }
  mat.needsUpdate = true;
}

interface BodyShaderUniforms {
  uPrimary: { value: THREE.Color };
  uSecondary: { value: THREE.Color };
  uStyle: { value: number };
  uSideDecal: { value: THREE.Texture };
  uTopDecal: { value: THREE.Texture };
  uDamageScuff: { value: number };
}

function attachBodyLiveryShader(
  mat: THREE.MeshPhysicalMaterial,
  restMatrix: THREE.Matrix4,
  uniforms: BodyShaderUniforms
): void {
  const uRest = { value: restMatrix.clone() };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRest = uRest;
    shader.uniforms.uPrimary = uniforms.uPrimary;
    shader.uniforms.uSecondary = uniforms.uSecondary;
    shader.uniforms.uStyle = uniforms.uStyle;
    shader.uniforms.uSideDecal = uniforms.uSideDecal;
    shader.uniforms.uTopDecal = uniforms.uTopDecal;
    shader.uniforms.uDamageScuff = uniforms.uDamageScuff;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform mat4 uRest;
         varying vec3 vRestPos;
         varying vec3 vRestNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vRestPos = (uRest * vec4(position, 1.0)).xyz;
         vRestNormal = normalize(mat3(uRest) * normal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uPrimary;
         uniform vec3 uSecondary;
         uniform float uStyle;
         uniform sampler2D uSideDecal;
         uniform sampler2D uTopDecal;
         uniform float uDamageScuff;
         varying vec3 vRestPos;
         varying vec3 vRestNormal;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Rest-pose coordinates of GLB: x along car (-3.0 nose to +2.4 tail), y up (0..1.1), z across (-0.95..+0.95)
         vec3 paintCol = uPrimary;
         float absZ = abs(vRestPos.z);
         if (uStyle > 0.5 && uStyle < 1.5) {
           // Racing Stripe: crisp center band + lower undercut carbon accent
           float stripeMask = 1.0 - smoothstep(0.085, 0.095, absZ);
           float pinMask = smoothstep(0.115, 0.122, absZ) * (1.0 - smoothstep(0.132, 0.140, absZ));
           float lowerMask = 1.0 - smoothstep(0.20, 0.22, vRestPos.y);
           paintCol = mix(paintCol, uSecondary, max(stripeMask, pinMask));
           paintCol = mix(paintCol, vec3(0.045, 0.052, 0.068), lowerMask * 0.90);
         } else if (uStyle >= 1.5 && uStyle < 2.5) {
           // Chevron: diagonal sweeping sidepod flash + spine stripe
           float diag = vRestPos.x * 0.45 + vRestPos.y * 1.1;
           float band = smoothstep(-0.08, -0.06, diag) * (1.0 - smoothstep(0.22, 0.24, diag));
           float spine = 1.0 - smoothstep(0.045, 0.055, absZ);
           paintCol = mix(paintCol, uSecondary, max(band, spine));
         } else if (uStyle >= 2.5) {
           // Apex Split: two-tone horizontal aero split rising from nose to sidepods
           float splitY = 0.25 + clamp((vRestPos.x + 3.0) / 3.5, 0.0, 1.0) * 0.18;
           float isLower = 1.0 - smoothstep(splitY - 0.01, splitY + 0.01, vRestPos.y);
           paintCol = mix(paintCol, uSecondary, isLower);
         }

         // Tri-planar projected high-res F1 sponsor brand decals (sidepods, nose, engine cover)
         vec3 rn = normalize(vRestNormal);
         float topWeight = smoothstep(0.56, 0.80, rn.y);
         float sideWeight = smoothstep(0.32, 0.62, abs(rn.z)) * (1.0 - topWeight * 0.80);

         float uCar = (vRestPos.x + 2.75) / 4.80;
         float vSide = vRestPos.y / 0.98;
         if (sideWeight > 0.01 && uCar > 0.005 && uCar < 0.995 && vSide > 0.01 && vSide < 0.99) {
           vec4 sDecal = texture2D(uSideDecal, vec2(uCar, vSide));
           paintCol = mix(paintCol, sDecal.rgb, sDecal.a * sideWeight);
         }

         float vTop = (vRestPos.z + 0.85) / 1.70;
         if (topWeight > 0.01 && uCar > 0.005 && uCar < 0.995 && vTop > 0.01 && vTop < 0.99) {
           vec4 tDecal = texture2D(uTopDecal, vec2(uCar, vTop));
           paintCol = mix(paintCol, tDecal.rgb, tDecal.a * topWeight);
         }

         // Subtle precision panel seams (nosecone + engine cover joins) & sidepod cooling louvers
         float seamNose = 1.0 - smoothstep(0.004, 0.011, abs(vRestPos.x + 1.62));
         float seamCover = 1.0 - smoothstep(0.004, 0.011, abs(vRestPos.x - 0.12));
         float louverZone = smoothstep(0.15, 0.25, vRestPos.x) * (1.0 - smoothstep(0.85, 0.95, vRestPos.x))
           * smoothstep(0.24, 0.30, absZ) * (1.0 - smoothstep(0.56, 0.62, absZ))
           * smoothstep(0.32, 0.38, vRestPos.y);
         float louverSlits = smoothstep(0.68, 0.88, sin(vRestPos.x * 78.0)) * louverZone;
         float detailDarken = 1.0 - max(max(seamNose, seamCover) * 0.44, louverSlits * 0.56);

         // Collision paint scrape & exposed raw carbon-fiber scuff marks on nose and outer sidepods
         if (uDamageScuff > 0.02) {
           float scrapeWave = sin(vRestPos.x * 34.0 + vRestPos.y * 52.0) * cos(vRestPos.x * 21.0 - vRestPos.z * 41.0);
           float edgeZone = max(smoothstep(0.42, 0.72, absZ), 1.0 - smoothstep(-2.75, -1.75, vRestPos.x));
           float scuffMask = smoothstep(0.32, 0.78, scrapeWave * 0.5 + 0.5) * edgeZone * clamp(uDamageScuff * 1.15, 0.0, 0.92);
           paintCol = mix(paintCol, vec3(0.08, 0.09, 0.11), scuffMask);
         }

         // Sculpted cavity / floor undercut ambient occlusion to eliminate flat plastic look
         float underAO = mix(0.66, 1.0, smoothstep(0.03, 0.29, vRestPos.y));
         float downwardAO = mix(0.78, 1.0, smoothstep(-0.55, 0.15, rn.y));
         diffuseColor.rgb = paintCol * underAO * downwardAO * detailDarken;`
      );
  };
  mat.customProgramCacheKey = () => 'apexgp-body-livery-v6';
}

function decalStyleToIndex(style: DecalStyle): number {
  switch (style) {
    case 'racing_stripe':
      return 1;
    case 'chevron':
      return 2;
    case 'apex_split':
      return 3;
    default:
      return 0;
  }
}

function pickGlbKeyForSpec(spec: CarSpec): GlbKey {
  if (spec.id === 'silverarrow-w26' || spec.id === 'emerald-amr26') return 'f222';
  return 'f226';
}

function createCockpitDashboard(): {
  steeringWheel: THREE.Group;
  dashMaterial: THREE.MeshBasicMaterial;
  updateCockpitDash: (kmh: number, gear: string, rpmRatio: number, drsActive: boolean) => void;
} {
  const { carbonTex, carbonBump } = getSharedTextures();
  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: carbonTex,
    bumpMap: carbonBump,
    bumpScale: 0.006,
    roughness: 0.36,
    metalness: 0.20,
    clearcoat: 0.5,
  });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.86 });

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.20, 0.68);
  steeringWheel.rotation.x = -0.25;

  const swBody = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.028), carbonMat);
  const swGripLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.135, 10), rubberMat);
  swGripLeft.position.set(-0.13, 0, 0);
  const swGripRight = swGripLeft.clone();
  swGripRight.position.x = 0.13;

  // Articulated Driver Racing Gloves & Nomex Forearms gripping the steering wheel
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.72, metalness: 0.08 });
  const gloveTrimMat = new THREE.MeshStandardMaterial({ color: 0xd9ff2b, roughness: 0.45 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.85 });
  for (const side of [-1, 1]) {
    const handGroup = new THREE.Group();
    handGroup.position.set(side * 0.136, -0.005, -0.015);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.082, 0.056), gloveMat);
    const knuckleTrim = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.018, 0.048), gloveTrimMat);
    knuckleTrim.position.set(0, 0.014, -0.008);
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.038, 0.26, 10), sleeveMat);
    forearm.rotation.x = Math.PI / 2 - 0.18;
    forearm.rotation.z = side * 0.22;
    forearm.position.set(side * 0.03, -0.055, -0.14);
    handGroup.add(palm, knuckleTrim, forearm);
    steeringWheel.add(handGroup);
  }

  // Tactile anodized rotary dials on wheel face
  const dialColors = [0xd9ff2b, 0xef4444, 0x38bdf8];
  for (let i = 0; i < 3; i++) {
    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.01, 10),
      new THREE.MeshStandardMaterial({ color: dialColors[i], metalness: 0.65, roughness: 0.25 })
    );
    dial.rotation.x = Math.PI / 2;
    dial.position.set((i - 1) * 0.045, -0.044, -0.016);
    steeringWheel.add(dial);
  }

  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 256;
  dashCanvas.height = 128;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  const dashMaterial = new THREE.MeshBasicMaterial({ map: dashTex });

  const swScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.08), dashMaterial);
  swScreen.rotation.y = Math.PI;
  swScreen.position.set(0, 0.01, -0.016);

  steeringWheel.add(swBody, swGripLeft, swGripRight, swScreen);

  let lastDashUpdate = 0;
  function updateCockpitDash(kmh: number, gear: string, rpmRatio: number, drsActive: boolean): void {
    const now = performance.now();
    if (now - lastDashUpdate < 45) return;
    lastDashUpdate = now;

    dashCtx.fillStyle = '#070a10';
    dashCtx.fillRect(0, 0, 256, 128);

    const leds = 12;
    const lit = Math.round(rpmRatio * leds);
    for (let i = 0; i < leds; i++) {
      dashCtx.fillStyle = i < lit ? (i < 5 ? '#38bdf8' : i < 9 ? '#d9ff2b' : '#ef4444') : '#1e293b';
      dashCtx.fillRect(10 + i * 20, 8, 16, 14);
    }

    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = 'bold 64px Consolas, monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(gear, 128, 86);

    dashCtx.fillStyle = '#38bdf8';
    dashCtx.font = 'bold 28px Consolas, monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(String(kmh).padStart(3, ' '), 12, 74);
    dashCtx.font = 'bold 13px sans-serif';
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.fillText('KM/H', 14, 94);

    dashCtx.fillStyle = drsActive ? '#d9ff2b' : '#334155';
    dashCtx.fillRect(184, 52, 60, 26);
    dashCtx.fillStyle = drsActive ? '#05080c' : '#94a3b8';
    dashCtx.font = 'bold 16px sans-serif';
    dashCtx.textAlign = 'center';
    dashCtx.fillText('DRS', 214, 70);

    dashTex.needsUpdate = true;
  }

  return { steeringWheel, dashMaterial, updateCockpitDash };
}

function buildFromGlb(template: THREE.Group, spec: CarSpec): FormulaCarVisuals {
  const root = new THREE.Group();
  const { carbonTex, carbonBump, tireTextures, autoPaintMicro, contactShadowTex, wheelBlurTex } = getSharedTextures();
  const { steeringWheel, dashMaterial, updateCockpitDash } = createCockpitDashboard();
  root.add(steeringWheel);

  const model = template.clone(true);
  model.updateMatrixWorld(true);

  let currentTeamName = spec.defaultCustomization.teamName || spec.team || 'APEX GP';
  let sideDecalTex = createCarSideDecalTexture(currentTeamName);
  let topDecalTex = createCarTopDecalTexture(currentTeamName);

  const bodyUniforms: BodyShaderUniforms = {
    uPrimary: { value: new THREE.Color(spec.defaultCustomization.primaryColor) },
    uSecondary: { value: new THREE.Color(spec.defaultCustomization.secondaryColor) },
    uStyle: { value: decalStyleToIndex(spec.defaultCustomization.decalStyle) },
    uSideDecal: { value: sideDecalTex },
    uTopDecal: { value: topDecalTex },
    uDamageScuff: { value: 0 },
  };

  interface RestMeshPose {
    mesh: THREE.Mesh;
    pos: THREE.Vector3;
    rot: THREE.Euler;
  }
  const frontWingParts: RestMeshPose[] = [];
  const frontEndplateParts: RestMeshPose[] = [];
  const rearWingParts: RestMeshPose[] = [];
  const rearEndplateParts: RestMeshPose[] = [];

  const bodyMaterials: THREE.MeshPhysicalMaterial[] = [];
  const frontWingMat = new THREE.MeshPhysicalMaterial({
    color: spec.defaultCustomization.frontWingColor,
    roughness: 0.24,
    metalness: 0.28,
    roughnessMap: autoPaintMicro.roughnessMap,
    bumpMap: autoPaintMicro.bumpMap,
    bumpScale: 0.0014,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.56,
    envMapIntensity: 1.95,
    side: THREE.DoubleSide,
  });
  const rearWingMat = new THREE.MeshPhysicalMaterial({
    color: spec.defaultCustomization.rearWingColor,
    roughness: 0.24,
    metalness: 0.28,
    roughnessMap: autoPaintMicro.roughnessMap,
    bumpMap: autoPaintMicro.bumpMap,
    bumpScale: 0.0014,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.56,
    envMapIntensity: 1.95,
    side: THREE.DoubleSide,
  });
  const secondaryWingMat = new THREE.MeshPhysicalMaterial({
    color: spec.defaultCustomization.secondaryColor,
    roughness: 0.24,
    metalness: 0.28,
    roughnessMap: autoPaintMicro.roughnessMap,
    bumpMap: autoPaintMicro.bumpMap,
    bumpScale: 0.0014,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.56,
    envMapIntensity: 1.95,
    side: THREE.DoubleSide,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e222a,
    map: carbonTex,
    bumpMap: carbonBump,
    bumpScale: 0.008,
    roughness: 0.35,
    metalness: 0.18,
    clearcoat: 0.62,
    clearcoatRoughness: 0.13,
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
    shadowSide: THREE.FrontSide,
  });
  const rimCoverMat = new THREE.MeshPhysicalMaterial({
    color: spec.defaultCustomization.rimColor,
    metalness: 0.88,
    roughness: 0.20,
    clearcoat: 0.65,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.55,
    side: THREE.DoubleSide,
    shadowSide: THREE.FrontSide,
  });
  const metalMat = new THREE.MeshPhysicalMaterial({
    color: 0xcfd6e0,
    metalness: 0.94,
    roughness: 0.17,
    envMapIntensity: 1.75,
    side: THREE.DoubleSide,
  });
  const exhaustMat = new THREE.MeshPhysicalMaterial({
    color: 0x9b8e80,
    metalness: 0.94,
    roughness: 0.22,
    envMapIntensity: 1.85,
    side: THREE.DoubleSide,
  });
  const mirrorGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6edf5,
    metalness: 1.0,
    roughness: 0.03,
    clearcoat: 1.0,
    envMapIntensity: 2.1,
    side: THREE.DoubleSide,
  });
  // Clean solid vulcanized F1 slick tire rubber — zero stripes, rings, or shader patterns
  const cleanTyreMat = new THREE.MeshPhysicalMaterial({
    color: 0x16181d,
    roughness: 0.78,
    metalness: 0.03,
    clearcoat: 0.06,
    clearcoatRoughness: 0.62,
    specularIntensity: 0.32,
    roughnessMap: tireTextures.roughnessMap,
    bumpMap: tireTextures.bumpMap,
    bumpScale: 0.004,
    envMapIntensity: 0.85,
    side: THREE.DoubleSide,
    shadowSide: THREE.FrontSide,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x550c0c,
    emissive: 0xe10600,
    emissiveIntensity: 0.8,
    roughness: 0.30,
  });

  // Order matches physics indices: 0 = Front(-X / Right), 1 = Front(+X / Left), 2 = Rear(-X / Right), 3 = Rear(+X / Left)
  const wheelNodeNames = [
    'front-right-wheel',
    'front-left-wheel',
    'rear-right-wheel',
    'rear-left-wheel',
  ];
  const wheelNodes = wheelNodeNames.map((n) => model.getObjectByName(n) || null);
  const wheelNodeSet = new Set<THREE.Object3D>();
  wheelNodes.forEach((wn) => {
    if (wn) wn.traverse((o) => wheelNodeSet.add(o));
  });

  // Assign authentic PBR materials across all meshes in rest pose
  model.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const oldMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const matName = (oldMat?.name || '').toLowerCase();

    let ancestorName = '';
    let cur: THREE.Object3D | null = mesh;
    while (cur && cur !== model) {
      if (cur.name && !cur.name.startsWith('Object_')) {
        ancestorName = cur.name.toLowerCase();
        break;
      }
      cur = cur.parent;
    }

    if (wheelNodeSet.has(mesh)) {
      if (matName.includes('cover')) {
        mesh.material = rimCoverMat;
      } else if (matName.includes('metal')) {
        mesh.material = metalMat;
      } else if (matName.includes('tyre')) {
        mesh.material = cleanTyreMat;
      } else {
        // Carbon brake ducts, inner vanes & wheel fairings (no patterns!)
        mesh.material = carbonMat;
      }
      return;
    }

    if (matName.includes('redlight') || ancestorName === 'rain-light') {
      mesh.material = brakeLightMat;
    } else if (matName.includes('screen')) {
      mesh.material = dashMaterial;
    } else if (ancestorName === 'exhaust') {
      mesh.material = exhaustMat;
    } else if (matName.includes('metal')) {
      mesh.material = metalMat;
    } else if (ancestorName === 'mirrors') {
      if (matName.includes('cover') || matName.includes('material_0')) {
        mesh.material = mirrorGlassMat;
      } else if (matName.includes('carbon')) {
        mesh.material = carbonMat;
      } else {
        const bMat = new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: 0.16,
          metalness: 0.10,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.65,
          side: THREE.DoubleSide,
          shadowSide: THREE.FrontSide,
        });
        attachBodyLiveryShader(bMat, mesh.matrixWorld, bodyUniforms);
        bodyMaterials.push(bMat);
        mesh.material = bMat;
      }
    } else if (matName.includes('frontwing') || ancestorName === 'front-wing') {
      const pose: RestMeshPose = { mesh, pos: mesh.position.clone(), rot: mesh.rotation.clone() };
      if (matName.includes('endplate')) {
        frontEndplateParts.push(pose);
      } else {
        frontWingParts.push(pose);
      }
      if (matName.includes('carbon')) {
        mesh.material = carbonMat;
      } else if (matName.includes('endplate')) {
        mesh.material = secondaryWingMat;
      } else {
        mesh.material = frontWingMat;
      }
    } else if (matName.includes('rearwing') || matName.includes('rearendplate') || ancestorName === 'rear-wing') {
      const pose: RestMeshPose = { mesh, pos: mesh.position.clone(), rot: mesh.rotation.clone() };
      if (matName.includes('endplate')) {
        rearEndplateParts.push(pose);
      } else {
        rearWingParts.push(pose);
      }
      if (matName.includes('carbon')) {
        mesh.material = carbonMat;
      } else if (matName.includes('endplate')) {
        mesh.material = secondaryWingMat;
      } else {
        mesh.material = rearWingMat;
      }
    } else if (matName.includes('aerolivery')) {
      mesh.material = secondaryWingMat;
    } else if (
      matName.includes('bodylivery') ||
      matName.includes('livery-pearl') ||
      matName.includes('frontendplate') ||
      ancestorName === 'bodywork' ||
      ancestorName === 'chassis' ||
      ancestorName === 'engine-cover' ||
      ancestorName === 'left-sidepod' ||
      ancestorName === 'right-sidepod'
    ) {
      const bMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.14,
        metalness: 0.10,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        ior: 1.54,
        envMapIntensity: 1.65,
        side: THREE.DoubleSide,
        shadowSide: THREE.FrontSide,
      });
      attachBodyLiveryShader(bMat, mesh.matrixWorld, bodyUniforms);
      bodyMaterials.push(bMat);
      mesh.material = bMat;
    } else {
      // Floor, diffuser, halo, cockpit, suspension wishbones, cameras
      mesh.material = carbonMat;
    }
  });

  // Orient chassis from GLB space (-X forward, y=0 tire bottom) to Physics Car space (+Z forward, y=-0.51 ground-effect stance)
  const chassisHolder = new THREE.Group();
  chassisHolder.rotation.y = Math.PI / 2;
  chassisHolder.position.y = -0.51;
  chassisHolder.add(model);
  root.add(chassisHolder);
  root.updateMatrixWorld(true);

  // Extract the 4 real GLB wheel nodes into centered pivot groups so they spin around X and steer around Y
  const fallbackOffsets: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.76, -0.14, 1.70),
    new THREE.Vector3(0.76, -0.14, 1.70),
    new THREE.Vector3(-0.76, -0.14, -1.70),
    new THREE.Vector3(0.76, -0.14, -1.70),
  ];
  const wheelRestOffsets: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    fallbackOffsets[0].clone(),
    fallbackOffsets[1].clone(),
    fallbackOffsets[2].clone(),
    fallbackOffsets[3].clone(),
  ];
  const wheelRadii: [number, number, number, number] = [0.365, 0.365, 0.365, 0.365];

  // Recessed carbon-ceramic brake discs + solid sealed wheel-rim barrel inside each wheel hub
  const brakeDiscMat = new THREE.MeshStandardMaterial({
    color: 0x2a2e36,
    emissive: 0xff4500,
    emissiveIntensity: 0,
    metalness: 0.72,
    roughness: 0.38,
  });
  const discGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.032, 18);
  discGeo.rotateZ(Math.PI / 2);
  const innerRimBarrelMat = new THREE.MeshStandardMaterial({
    color: 0x1c2028,
    metalness: 0.75,
    roughness: 0.32,
  });
  const innerRimBarrelGeo = new THREE.CylinderGeometry(0.252, 0.252, 0.30, 28);
  innerRimBarrelGeo.rotateZ(Math.PI / 2);
  const wheelBlurMat = new THREE.MeshBasicMaterial({
    map: wheelBlurTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const wheelBlurGeo = new THREE.PlaneGeometry(0.54, 0.54);

  let wheelBrandTex = createWheelBrandTexture(currentTeamName);
  const wheelBrandMat = new THREE.MeshStandardMaterial({
    map: wheelBrandTex,
    transparent: true,
    alphaTest: 0.08,
    roughness: 0.55,
    metalness: 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const wheels: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    const wn = wheelNodes[i];
    let tireHalfWidth = i < 2 ? 0.165 : 0.195;
    if (wn) {
      // Measure pivot center & tire radius from the actual Tyre submesh (excluding offset brake ducts/fairings)
      let tyreObj: THREE.Object3D = wn;
      wn.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === cleanTyreMat) {
          tyreObj = o;
        }
      });
      const worldBox = new THREE.Box3().setFromObject(tyreObj);
      const worldCenter = worldBox.getCenter(new THREE.Vector3());
      const worldSize = worldBox.getSize(new THREE.Vector3());
      wheelRestOffsets[i].copy(worldCenter);
      wheelRadii[i] = Math.max(0.30, worldSize.y * 0.5);
      tireHalfWidth = Math.max(0.14, worldSize.x * 0.5);

      pivot.position.copy(worldCenter);
      root.add(pivot);
      root.updateMatrixWorld(true);
      pivot.attach(wn);
      root.remove(pivot);
    }
    const barrelMesh = new THREE.Mesh(innerRimBarrelGeo, innerRimBarrelMat);
    const discMesh = new THREE.Mesh(discGeo, brakeDiscMat);
    discMesh.position.x = i % 2 === 0 ? 0.04 : -0.04;
    const blurDisc = new THREE.Mesh(wheelBlurGeo, wheelBlurMat);
    blurDisc.rotation.y = Math.PI / 2;
    blurDisc.position.x = i % 2 === 0 ? -(tireHalfWidth + 0.008) : (tireHalfWidth + 0.008);

    // Flush outer tire sidewall brand lettering (spins with the wheel)
    const brandDiam = wheelRadii[i] * 1.94;
    const brandDisc = new THREE.Mesh(new THREE.PlaneGeometry(brandDiam, brandDiam), wheelBrandMat);
    brandDisc.rotation.y = i % 2 === 0 ? -Math.PI / 2 : Math.PI / 2;
    brandDisc.position.x = i % 2 === 0 ? -(tireHalfWidth + 0.003) : (tireHalfWidth + 0.003);

    pivot.add(barrelMesh, discMesh, blurDisc, brandDisc);
    wheels.push(pivot);
  }

  // Soft underbody + 4-tire ground contact shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.35, 5.45),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;

  // Detailed Driver Suit Shoulders, HANS Collar & Helmet with Tinted Iridescent Visor
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: spec.defaultCustomization.helmetColor,
    roughness: 0.12,
    metalness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.6,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b101b,
    roughness: 0.04,
    metalness: 0.45,
    clearcoat: 1.0,
    iridescence: 0.85,
    iridescenceIOR: 1.38,
    envMapIntensity: 1.9,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.78,
    metalness: 0.05,
  });
  const helmetGroup = new THREE.Group();
  helmetGroup.position.set(0, 0.16, 0.18);

  const driverShoulders = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.22), suitMat);
  driverShoulders.position.set(0, -0.14, -0.02);
  const hansCollar = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.024, 8, 16, Math.PI * 1.2), carbonMat);
  hansCollar.rotation.set(Math.PI / 2 - 0.15, 0, Math.PI * 0.9);
  hansCollar.position.set(0, -0.07, -0.01);

  const helmetShell = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 16), helmetMat);
  helmetShell.scale.set(0.95, 1.02, 1.08);
  helmetShell.castShadow = true;
  const helmetVisor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.148, 0.148, 0.062, 18, 1, false, -0.75, 1.5),
    visorMat
  );
  helmetVisor.position.set(0, 0.012, 0.015);
  helmetGroup.add(driverShoulders, hansCollar, helmetShell, helmetVisor);
  root.add(helmetGroup);

  // Nose Racing Number Decal
  const numberMat = new THREE.MeshBasicMaterial({
    map: createNumberDecalTexture(spec.defaultCustomization.racingNumber),
    transparent: true,
    depthWrite: false,
  });
  const noseNumber = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), numberMat);
  noseNumber.rotation.x = -Math.PI / 2 + 0.18;
  noseNumber.position.set(0, 0.01, 1.92);
  root.add(noseNumber);

  // Rear Wing Sponsor Brand Plaque (crisp motorsport branding on rear wing flap)
  let wingBrandTex = createWingBrandTexture(currentTeamName);
  const wingBrandMat = new THREE.MeshStandardMaterial({
    map: wingBrandTex,
    roughness: 0.34,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const rearWingBrand = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.22), wingBrandMat);
  rearWingBrand.position.set(0, 0.49, -2.26);
  rearWingBrand.rotation.x = -0.14;
  root.add(rearWingBrand);

  const drsFlapDummy = new THREE.Mesh();

  function applyCustomization(custom: CarCustomization): void {
    bodyUniforms.uPrimary.value.set(custom.primaryColor);
    bodyUniforms.uSecondary.value.set(custom.secondaryColor);
    bodyUniforms.uStyle.value = decalStyleToIndex(custom.decalStyle);

    const nextTeam = custom.teamName || spec.team || 'APEX GP';
    if (nextTeam !== currentTeamName) {
      currentTeamName = nextTeam;
      const nextSide = createCarSideDecalTexture(currentTeamName);
      const nextTop = createCarTopDecalTexture(currentTeamName);
      const nextWing = createWingBrandTexture(currentTeamName);
      const nextWheelBrand = createWheelBrandTexture(currentTeamName);
      sideDecalTex.dispose();
      topDecalTex.dispose();
      wingBrandTex.dispose();
      wheelBrandTex.dispose();
      sideDecalTex = nextSide;
      topDecalTex = nextTop;
      wingBrandTex = nextWing;
      wheelBrandTex = nextWheelBrand;
      bodyUniforms.uSideDecal.value = sideDecalTex;
      bodyUniforms.uTopDecal.value = topDecalTex;
      wingBrandMat.map = wingBrandTex;
      wingBrandMat.needsUpdate = true;
      wheelBrandMat.map = wheelBrandTex;
      wheelBrandMat.needsUpdate = true;
    }

    for (const bMat of bodyMaterials) {
      configureFinish(bMat, custom.paintFinish, carbonTex, carbonBump, autoPaintMicro);
    }

    frontWingMat.color.set(custom.frontWingColor);
    rearWingMat.color.set(custom.rearWingColor);
    secondaryWingMat.color.set(custom.secondaryColor);
    rimCoverMat.color.set(custom.rimColor);
    helmetMat.color.set(custom.helmetColor);

    const nextTex = createNumberDecalTexture(custom.racingNumber);
    numberMat.map?.dispose();
    numberMat.map = nextTex;
    numberMat.needsUpdate = true;
  }

  function setDrsOpen(_open: boolean): void {
    // Rear wing geometry is integrated in the GLB mesh
  }

  applyCustomization(spec.defaultCustomization);

  function setBrakeGlow(heat: number): void {
    brakeDiscMat.emissiveIntensity = THREE.MathUtils.clamp(heat, 0, 1) * 3.8;
  }

  function setWheelBlur(speedKmh: number): void {
    wheelBlurMat.opacity = THREE.MathUtils.clamp((speedKmh - 55) / 145, 0, 0.78);
  }

  function setDamageState(frontDmg: number, rearDmg: number, bodyDmg: number): void {
    const f = THREE.MathUtils.clamp(frontDmg, 0, 1);
    const r = THREE.MathUtils.clamp(rearDmg, 0, 1);
    const b = THREE.MathUtils.clamp(bodyDmg, 0, 1);
    bodyUniforms.uDamageScuff.value = Math.max(b, f * 0.65, r * 0.5);

    // Front wing droop/tilt & progressive endplate detachment on hard front impacts
    for (let i = 0; i < frontWingParts.length; i++) {
      const p = frontWingParts[i];
      const sign = i % 2 === 0 ? 1 : -1;
      p.mesh.visible = f < 0.92 || i === 0;
      p.mesh.position.set(p.pos.x, p.pos.y - f * 0.055, p.pos.z);
      p.mesh.rotation.set(p.rot.x + sign * f * 0.14, p.rot.y + sign * f * 0.07, p.rot.z - f * 0.11);
    }
    for (let i = 0; i < frontEndplateParts.length; i++) {
      const p = frontEndplateParts[i];
      const snapThreshold = i % 2 === 0 ? 0.48 : 0.76;
      p.mesh.visible = f < snapThreshold;
      p.mesh.position.set(p.pos.x, p.pos.y - f * 0.06, p.pos.z);
      p.mesh.rotation.set(p.rot.x + (i % 2 === 0 ? 1 : -1) * f * 0.22, p.rot.y, p.rot.z - f * 0.15);
    }

    // Rear wing skew & endplate detachment on rear/wall impacts
    for (let i = 0; i < rearWingParts.length; i++) {
      const p = rearWingParts[i];
      p.mesh.position.set(p.pos.x, p.pos.y - r * 0.035, p.pos.z);
      p.mesh.rotation.set(p.rot.x + r * 0.16, p.rot.y - r * 0.08, p.rot.z + r * 0.09);
    }
    for (let i = 0; i < rearEndplateParts.length; i++) {
      const p = rearEndplateParts[i];
      p.mesh.visible = i % 2 === 0 ? r < 0.75 : true;
      p.mesh.rotation.set(p.rot.x + r * 0.18, p.rot.y, p.rot.z + r * 0.10);
    }
    rearWingBrand.visible = r < 0.85;
    rearWingBrand.position.set(0, 0.49 - r * 0.035, -2.26);
    rearWingBrand.rotation.set(-0.14 + r * 0.12, 0, r * 0.15);
  }

  return {
    root,
    wheels,
    wheelRestOffsets,
    wheelRadii,
    contactShadow,
    helmetGroup,
    steeringWheel,
    drsFlap: drsFlapDummy,
    brakeLightMat,
    setBrakeGlow,
    setWheelBlur,
    applyCustomization,
    updateCockpitDash,
    setDrsOpen,
    setDamageState,
  };
}

function buildProceduralFallback(spec: CarSpec): FormulaCarVisuals {
  const root = new THREE.Group();
  const { carbonTex, carbonBump, tireTextures, autoPaintMicro, contactShadowTex } = getSharedTextures();
  const { steeringWheel, updateCockpitDash } = createCockpitDashboard();
  root.add(steeringWheel);

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: spec.defaultCustomization.primaryColor,
    roughness: 0.16,
    clearcoat: 1.0,
    envMapIntensity: 1.6,
  });
  const secondaryMat = new THREE.MeshPhysicalMaterial({ color: spec.defaultCustomization.secondaryColor, roughness: 0.22, clearcoat: 0.85 });
  const frontWingMat = new THREE.MeshPhysicalMaterial({ color: spec.defaultCustomization.frontWingColor, roughness: 0.25, clearcoat: 0.7 });
  const rearWingMat = new THREE.MeshPhysicalMaterial({ color: spec.defaultCustomization.rearWingColor, roughness: 0.25, clearcoat: 0.7 });
  const rimMat = new THREE.MeshStandardMaterial({ color: spec.defaultCustomization.rimColor, metalness: 0.88, roughness: 0.2 });
  const helmetMat = new THREE.MeshPhysicalMaterial({ color: spec.defaultCustomization.helmetColor, roughness: 0.14, clearcoat: 1.0 });
  const carbonMat = new THREE.MeshPhysicalMaterial({ map: carbonTex, bumpMap: carbonBump, bumpScale: 0.008, roughness: 0.36, metalness: 0.2, clearcoat: 0.55 });
  const rubberMat = new THREE.MeshPhysicalMaterial({
    color: 0x16181d,
    roughness: 0.78,
    metalness: 0.03,
    roughnessMap: tireTextures.roughnessMap,
    bumpMap: tireTextures.bumpMap,
    bumpScale: 0.004,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({ color: 0x550c0c, emissive: 0xe10600, emissiveIntensity: 0.8 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.38, 4.4), primaryMat);
  body.castShadow = true;
  const fw = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.45), frontWingMat);
  fw.position.set(0, -0.1, 2.4);
  const drsFlap = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.32), rearWingMat);
  drsFlap.position.set(0, 0.55, -2.0);
  const helmetGroup = new THREE.Group();
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), helmetMat);
  helmet.position.set(0, 0.35, 0.1);
  helmetGroup.add(helmet);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 3.3), carbonMat);
  floor.position.set(0, -0.16, -0.1);
  root.add(body, fw, drsFlap, helmetGroup, floor);

  const wheels: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.34, 24), rubberMat);
    tire.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.35, 16), rimMat);
    rim.rotation.z = Math.PI / 2;
    wg.add(tire, rim);
    wheels.push(wg);
  }

  function applyCustomization(custom: CarCustomization): void {
    configureFinish(primaryMat, custom.paintFinish, carbonTex, carbonBump, autoPaintMicro);
    primaryMat.color.set(custom.primaryColor);
    secondaryMat.color.set(custom.secondaryColor);
    frontWingMat.color.set(custom.frontWingColor);
    rearWingMat.color.set(custom.rearWingColor);
    rimMat.color.set(custom.rimColor);
    helmetMat.color.set(custom.helmetColor);
  }

  function setDrsOpen(open: boolean): void {
    drsFlap.rotation.x = open ? -0.04 : -0.35;
  }

  const wheelRestOffsets: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.84, -0.15, 1.46),
    new THREE.Vector3(0.84, -0.15, 1.46),
    new THREE.Vector3(-0.84, -0.15, -1.42),
    new THREE.Vector3(0.84, -0.15, -1.42),
  ];
  const wheelRadii: [number, number, number, number] = [0.35, 0.35, 0.35, 0.35];
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.35, 5.45),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  const setBrakeGlow = (_heat: number): void => {};
  const setWheelBlur = (_speedKmh: number): void => {};
  const setDamageState = (frontDmg: number, rearDmg: number, _bodyDmg: number): void => {
    fw.visible = frontDmg < 0.8;
    fw.rotation.z = frontDmg * 0.16;
    drsFlap.rotation.z = rearDmg * 0.15;
  };
  applyCustomization(spec.defaultCustomization);
  return { root, wheels, wheelRestOffsets, wheelRadii, contactShadow, helmetGroup, steeringWheel, drsFlap, brakeLightMat, setBrakeGlow, setWheelBlur, applyCustomization, updateCockpitDash, setDrsOpen, setDamageState };
}

export function buildFormulaCarMesh(spec: CarSpec): FormulaCarVisuals {
  const key = pickGlbKeyForSpec(spec);
  const template = glbRawCache.get(key) || glbRawCache.get('f226') || glbRawCache.get('f222');
  if (template) {
    return buildFromGlb(template, spec);
  }
  return buildProceduralFallback(spec);
}
