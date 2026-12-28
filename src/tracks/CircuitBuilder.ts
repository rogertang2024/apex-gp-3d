import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { SurfaceType } from '../types';
import {
  createAdBoardTexture,
  createAsphaltPBRTextures,
  createCatchFenceTexture,
  createCheckerTexture,
  createCurbTexture,
  createDesertSandTexture,
  createFiaBarrierTexture,
  createFiaRunoffTexture,
  createGrassTexture,
  createPitBuildingFacadeTexture,
  createRepairBayFloorTexture,
  createRepairBaySignTexture,
  createUrbanGroundTexture,
} from '../utils/textures';

export const TRACK_HALF_WIDTH = 9.5;
export const CURB_WIDTH = 1.3;
export const BARRIER_OFFSET = TRACK_HALF_WIDTH + CURB_WIDTH + 0.55; // 11.35m — barricades hug the track edges
export const RUNOFF_WIDTH = BARRIER_OFFSET;
export const TRACK_SAMPLES = 960;
export { CIRCUIT_CATALOG } from './CircuitCatalog';
export type { CircuitDefinition } from './CircuitCatalog';
import type { CircuitDefinition } from './CircuitCatalog';

export interface TrackSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  curvature: number;
}

export interface RepairStopCrewMember {
  group: THREE.Group;
  homePos: THREE.Vector3;
  workPos: THREE.Vector3;
  homeYaw: number;
  workYaw: number;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  phase: number;
}

export interface RepairStopZone {
  id: string;
  sampleIdx: number;
  side: 1 | -1;
  center: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  heading: number;
  rejoinPos: THREE.Vector3;
  isMainPit?: boolean;
  crew: RepairStopCrewMember[];
}

export interface CheckpointZone {
  id: string;
  pct: number; // 0.25, 0.50, 0.75
  sampleIdx: number;
  pos: THREE.Vector3;
}

export interface CircuitBuildResult {
  definition: CircuitDefinition;
  points: TrackSample[];
  startIdx: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  asphaltMat: THREE.MeshStandardMaterial;
  wetOverlayMat: THREE.MeshStandardMaterial;
  racingLineMesh: THREE.Mesh;
  repairStops: RepairStopZone[];
  checkpoints: CheckpointZone[];
  isInsideRepairOpening: (sampleIdx: number, side: number) => boolean;
  querySurface: (x: number, z: number, hintIdx?: number) => {
    index: number;
    dist: number;
    onTrack: boolean;
    onCurb: boolean;
    surface: SurfaceType;
    drsZone: boolean;
    point: TrackSample;
  };
  setWetness: (wetness: number) => void;
  setSnowiness: (snowiness: number) => void;
  updateAtmosphere?: (timeSec: number, cloudCover?: number) => void;
}

const pbrLoader = typeof window !== 'undefined' ? new THREE.TextureLoader() : null;
const pbrTexCache = new Map<string, THREE.Texture>();

function loadPbrTex(
  url: string,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.Texture | null {
  if (!pbrLoader) return null;
  const key = `${url}|${repeatX}|${repeatY}|${isColor ? 'c' : 'd'}`;
  const cached = pbrTexCache.get(key);
  if (cached) return cached;
  const tex = pbrLoader.load(url);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  pbrTexCache.set(key, tex);
  return tex;
}

function buildRibbonMeshData(
  points: TrackSample[],
  innerOffset: number,
  outerOffset: number,
  yOffset: number,
  skipSegment?: (i: number) => boolean
): { geometry: THREE.BufferGeometry; positions: Float32Array; indices: number[] } {
  const n = points.length;
  const posArr: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const p = points[i % n];
    const vCoord = i / n;

    const ix = p.pos.x + p.normal.x * innerOffset;
    const iy = p.pos.y + yOffset;
    const iz = p.pos.z + p.normal.z * innerOffset;

    const ox = p.pos.x + p.normal.x * outerOffset;
    const oy = p.pos.y + yOffset;
    const oz = p.pos.z + p.normal.z * outerOffset;

    posArr.push(ix, iy, iz, ox, oy, oz);
    uvs.push(0, vCoord, 1, vCoord);

    if (i < n && (!skipSegment || !skipSegment(i))) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(posArr);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, positions, indices };
}

export function buildCircuit(
  scene: THREE.Scene,
  world: RAPIER.World,
  definition: CircuitDefinition
): CircuitBuildResult {
  const curve = new THREE.CatmullRomCurve3(definition.controlPoints, true, 'catmullrom', 0.5);
  const rawPts = curve.getSpacedPoints(TRACK_SAMPLES);
  rawPts.pop();

  const points: TrackSample[] = rawPts.map((rawPos, i) => {
    const pos = new THREE.Vector3(rawPos.x, 0, rawPos.z); // Strictly level road — zero hills or grass bleed-through
    const prevRaw = rawPts[(i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES];
    const nextRaw = rawPts[(i + 1) % TRACK_SAMPLES];
    const prev = new THREE.Vector3(prevRaw.x, 0, prevRaw.z);
    const next = new THREE.Vector3(nextRaw.x, 0, nextRaw.z);
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

    const v1 = new THREE.Vector3().subVectors(pos, prev);
    const v2 = new THREE.Vector3().subVectors(next, pos);
    const crossY = v1.x * v2.z - v1.z * v2.x;
    const segLen = (v1.length() + v2.length()) * 0.5 || 1;
    const curvature = crossY / (segLen * segLen);

    return { pos, tangent, normal, curvature };
  });

  // Biome-matched surrounding ground safely below the track plane (lush mowed green turf for European/Alpine)
  const isBrowserPbr = typeof window !== 'undefined' && typeof Image !== 'undefined';
  const groundTex =
    definition.biome === 'desert'
      ? (isBrowserPbr && loadPbrTex('/textures/pbr/grass_diff.jpg', 95, 95, true)) || createDesertSandTexture()
      : definition.biome === 'street_harbor'
      ? createUrbanGroundTexture()
      : createGrassTexture();
  const groundNor = null;
  const groundRough = null;

  const atmosphereUniforms = {
    uWetness: { value: 0.0 },
    uSnowiness: { value: 0.0 },
    uCloudTime: { value: 0.0 },
    uCloudCover: { value: 0.0 },
  };

  const groundGeo = new THREE.PlaneGeometry(2400, 2400);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: definition.biome === 'street_harbor' ? 0.85 : 0.92,
    metalness: 0.0,
    color: definition.biome === 'desert' ? 0xe5cca0 : 0xffffff,
  });
  groundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudTime = atmosphereUniforms.uCloudTime;
    shader.uniforms.uCloudCover = atmosphereUniforms.uCloudCover;
    shader.uniforms.uSnowiness = atmosphereUniforms.uSnowiness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCloudTime;\nuniform float uCloudCover;\nuniform float uSnowiness;\nvarying vec3 vGroundWorld;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Macro terrain variation + drifting cloud shadows only when cloud cover > 0
         vec2 gp = vGroundWorld.xz * 0.0085;
         float macroVar = 0.90 + 0.20 * (sin(gp.x * 1.7 + sin(gp.y * 1.3)) * 0.5 + 0.5);
         vec2 cp = vGroundWorld.xz * 0.0042 + vec2(uCloudTime * 0.018, uCloudTime * 0.009);
         float cloudWave = sin(cp.x * 2.1 + sin(cp.y * 1.7)) * cos(cp.y * 1.9 - sin(cp.x * 1.3));
         float cloudShadow = mix(1.0, mix(0.80, 1.0, smoothstep(-0.18, 0.35, cloudWave)), uCloudCover);
         diffuseColor.rgb *= macroVar * cloudShadow;
         // Full bright winter snow blanket over the entire outside terrain in Snow weather
         if (uSnowiness > 0.01) {
           float drift = 0.92 + 0.08 * sin(gp.x * 4.5 + cos(gp.y * 3.8));
           vec3 snowCol = vec3(0.90, 0.94, 0.98) * drift * cloudShadow;
           diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, clamp(uSnowiness * 0.96, 0.0, 0.96));
         }`
      );
  };
  groundMat.customProgramCacheKey = () => 'apexgp-ground-macro-v3';
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.18;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // Clean flat physics ground slab at y = 0
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(1200, 1, 1200).setTranslation(0, -1.0, 0)
  );

  // FIA Painted Runoff Apron extending right under the barriers (zero grass inside the barriers)
  const runoffMat = new THREE.MeshStandardMaterial({
    map: createFiaRunoffTexture(),
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const shoulderLeft = new THREE.Mesh(
    buildRibbonMeshData(points, -BARRIER_OFFSET - 0.8, -TRACK_HALF_WIDTH, 0.014).geometry,
    runoffMat
  );
  const shoulderRight = new THREE.Mesh(
    buildRibbonMeshData(points, TRACK_HALF_WIDTH, BARRIER_OFFSET + 0.8, 0.014).geometry,
    runoffMat
  );
  shoulderLeft.receiveShadow = true;
  shoulderRight.receiveShadow = true;
  scene.add(shoulderLeft, shoulderRight);

  // Main F1 Asphalt: real CC0 Poly Haven 1K PBR (diffuse + normal + roughness) + dynamic racing groove, wet puddles & cloud shadows
  const asphaltData = buildRibbonMeshData(points, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.03);
  const asphaltPbr = createAsphaltPBRTextures(false);
  const realAsphaltMap = isBrowserPbr ? loadPbrTex('/textures/pbr/asphalt_diff.jpg', 3.5, 220, true) : null;
  const realAsphaltNor = isBrowserPbr ? loadPbrTex('/textures/pbr/asphalt_nor.jpg', 3.5, 220, false) : null;
  const realAsphaltRough = isBrowserPbr ? loadPbrTex('/textures/pbr/asphalt_rough.jpg', 3.5, 220, false) : null;

  const asphaltMat = new THREE.MeshStandardMaterial({
    map: realAsphaltMap || asphaltPbr.map,
    normalMap: realAsphaltNor,
    normalScale: realAsphaltNor ? new THREE.Vector2(1.15, 1.15) : undefined,
    bumpMap: realAsphaltNor ? null : asphaltPbr.bumpMap,
    bumpScale: realAsphaltNor ? 0 : 0.16,
    roughnessMap: realAsphaltRough || asphaltPbr.roughnessMap,
    roughness: 0.86,
    metalness: 0.05,
    envMapIntensity: 1.25,
    color: realAsphaltMap ? 0xa6aeb8 : 0xffffff,
    side: THREE.DoubleSide,
  });
  asphaltMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = atmosphereUniforms.uWetness;
    shader.uniforms.uCloudTime = atmosphereUniforms.uCloudTime;
    shader.uniforms.uCloudCover = atmosphereUniforms.uCloudCover;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTrackWorld;\nvarying vec2 vTrackUv;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvTrackWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTrackUv = uv;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWetness;
         uniform float uCloudTime;
         uniform float uCloudCover;
         varying vec3 vTrackWorld;
         varying vec2 vTrackUv;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Rubbered-in racing line & non-repeating world-space tarmac aggregate variation
         float across = abs(vTrackUv.x - 0.5) * 2.0; // 0 at center, 1 at white lines
         float groove = exp(-pow(across * 2.15, 2.0));
         vec2 wp = vTrackWorld.xz * 0.045;
         float tarmacPatch = sin(wp.x * 1.9 + sin(wp.y * 1.4)) * cos(wp.y * 1.7 - cos(wp.x * 1.1));
         float aggregateVar = 0.92 + 0.12 * (tarmacPatch * 0.5 + 0.5);

         // Wet asphalt darkening + localized puddle pockets (racing groove drains faster)
         vec2 pp = vTrackWorld.xz * 0.075;
         float puddleNoise = sin(pp.x * 2.3 + sin(pp.y * 2.1)) * cos(pp.y * 2.7 - sin(pp.x * 1.8));
         float puddleMask = smoothstep(0.10, 0.55, puddleNoise + (1.0 - groove) * 0.25) * uWetness;

         // Drifting overhead cloud shadows only when weather has clouds
         vec2 cp = vTrackWorld.xz * 0.0042 + vec2(uCloudTime * 0.018, uCloudTime * 0.009);
         float cloudWave = sin(cp.x * 2.1 + sin(cp.y * 1.7)) * cos(cp.y * 1.9 - sin(cp.x * 1.3));
         float cloudShadow = mix(1.0, mix(0.81, 1.0, smoothstep(-0.18, 0.35, cloudWave)), uCloudCover);

         float grooveDark = mix(1.0, 0.78, groove * 0.85);
         float wetDark = mix(1.0, 0.48, clamp(uWetness * 0.85 + puddleMask * 0.45, 0.0, 1.0));
         diffuseColor.rgb *= aggregateVar * grooveDark * wetDark * cloudShadow;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float rAcross = abs(vTrackUv.x - 0.5) * 2.0;
         float rGroove = exp(-pow(rAcross * 2.15, 2.0));
         vec2 rpp = vTrackWorld.xz * 0.075;
         float rPuddleNoise = sin(rpp.x * 2.3 + sin(rpp.y * 2.1)) * cos(rpp.y * 2.7 - sin(rpp.x * 1.8));
         float rPuddle = smoothstep(0.08, 0.52, rPuddleNoise + (1.0 - rGroove) * 0.25) * uWetness;
         // Polished rubber sheen on racing line + mirror-smooth wet puddles
         roughnessFactor *= mix(1.0, 0.76, rGroove * 0.65);
         roughnessFactor = mix(roughnessFactor, 0.24, uWetness * 0.65);
         roughnessFactor = mix(roughnessFactor, 0.04, rPuddle);`
      );
  };
  asphaltMat.customProgramCacheKey = () => 'apexgp-asphalt-puddle-v2';
  const asphaltMesh = new THREE.Mesh(asphaltData.geometry, asphaltMat);
  asphaltMesh.receiveShadow = true;
  scene.add(asphaltMesh);

  // Subtle rubbered-in F1 racing groove down the track (darkened high-grip rubber sheen)
  const grooveMesh = new THREE.Mesh(
    buildRibbonMeshData(points, -2.2, 2.2, 0.033).geometry,
    new THREE.MeshStandardMaterial({
      color: 0x101319,
      roughness: 0.68,
      metalness: 0.08,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  grooveMesh.receiveShadow = true;
  scene.add(grooveMesh);

  // Darkened rubbered braking zones on asphalt approaching heavy corners
  const brakeZoneGeo = buildRibbonMeshData(points, -3.6, 3.6, 0.035).geometry;
  const bzColors = new Float32Array((TRACK_SAMPLES + 1) * 2 * 4);
  for (let i = 0; i <= TRACK_SAMPLES; i++) {
    const idx = i % TRACK_SAMPLES;
    let maxAheadCurv = 0;
    for (let look = 2; look <= 22; look += 2) {
      const c = Math.abs(points[(idx + look) % TRACK_SAMPLES].curvature);
      if (c > maxAheadCurv) maxAheadCurv = c;
    }
    const rubberAlpha = THREE.MathUtils.clamp((maxAheadCurv - 0.0055) / 0.0085, 0, 1) * 0.34;
    const base = i * 8;
    for (let s = 0; s < 2; s++) {
      bzColors[base + s * 4] = 0.035;
      bzColors[base + s * 4 + 1] = 0.038;
      bzColors[base + s * 4 + 2] = 0.045;
      bzColors[base + s * 4 + 3] = rubberAlpha;
    }
  }
  brakeZoneGeo.setAttribute('color', new THREE.BufferAttribute(bzColors, 4));
  const brakeZoneMesh = new THREE.Mesh(
    brakeZoneGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      roughness: 0.52,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    })
  );
  brakeZoneMesh.receiveShadow = true;
  scene.add(brakeZoneMesh);

  // Wet-road reflection overlay
  const wetOverlayMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.08,
    metalness: 0.6,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
  });
  const wetMesh = new THREE.Mesh(asphaltData.geometry, wetOverlayMat);
  wetMesh.position.y = 0.005;
  wetMesh.receiveShadow = true;
  scene.add(wetMesh);

  // White boundary lines
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });
  scene.add(
    new THREE.Mesh(buildRibbonMeshData(points, -TRACK_HALF_WIDTH, -TRACK_HALF_WIDTH + 0.28, 0.04).geometry, lineMat),
    new THREE.Mesh(buildRibbonMeshData(points, TRACK_HALF_WIDTH - 0.28, TRACK_HALF_WIDTH, 0.04).geometry, lineMat)
  );

  // 3D Dynamic Braking / Racing Line Ribbon (Green = throttle, Amber = lift, Red = heavy braking)
  const rlData = buildRibbonMeshData(points, -0.32, 0.32, 0.044);
  const rlColors = new Float32Array((TRACK_SAMPLES + 1) * 2 * 3);
  const colGreen = new THREE.Color(0x22c55e);
  const colAmber = new THREE.Color(0xf59e0b);
  const colRed = new THREE.Color(0xef4444);
  const tmpCol = new THREE.Color();

  for (let i = 0; i <= TRACK_SAMPLES; i++) {
    const idx = i % TRACK_SAMPLES;
    // Look ahead 6..26 samples (~20..90m braking zone before corners)
    let maxAheadCurv = 0;
    for (let look = 4; look <= 26; look += 2) {
      const c = Math.abs(points[(idx + look) % TRACK_SAMPLES].curvature);
      if (c > maxAheadCurv) maxAheadCurv = c;
    }
    const brakeIntensity = THREE.MathUtils.clamp((maxAheadCurv - 0.0025) / 0.011, 0, 1);
    if (brakeIntensity < 0.5) {
      tmpCol.copy(colGreen).lerp(colAmber, brakeIntensity * 2);
    } else {
      tmpCol.copy(colAmber).lerp(colRed, (brakeIntensity - 0.5) * 2);
    }
    const base = i * 6;
    rlColors[base] = tmpCol.r;
    rlColors[base + 1] = tmpCol.g;
    rlColors[base + 2] = tmpCol.b;
    rlColors[base + 3] = tmpCol.r;
    rlColors[base + 4] = tmpCol.g;
    rlColors[base + 5] = tmpCol.b;
  }
  rlData.geometry.setAttribute('color', new THREE.BufferAttribute(rlColors, 3));
  const racingLineMesh = new THREE.Mesh(
    rlData.geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  scene.add(racingLineMesh);

  // Red & white FIA curbs
  const curbMat = new THREE.MeshLambertMaterial({ map: createCurbTexture(), side: THREE.DoubleSide });
  scene.add(
    new THREE.Mesh(buildRibbonMeshData(points, -TRACK_HALF_WIDTH - CURB_WIDTH, -TRACK_HALF_WIDTH, 0.045).geometry, curbMat),
    new THREE.Mesh(buildRibbonMeshData(points, TRACK_HALF_WIDTH, TRACK_HALF_WIDTH + CURB_WIDTH, 0.045).geometry, curbMat)
  );

  // Pick 2 straight-section Repair Stop Bays on the sides of the road (with open barrier entries)
  const startIdx = Math.floor(TRACK_SAMPLES * 0.04);
  const repairStops: RepairStopZone[] = [];
  const circularIdxDist = (a: number, b: number): number => {
    const diff = Math.abs(a - b);
    return Math.min(diff, TRACK_SAMPLES - diff);
  };
  const REPAIR_OPENING_HALF = 5; // Opens ~10 sample segments for a wide, easy drive-in bay

  const isInsideRepairOpening = (sampleIdx: number, side: number): boolean => {
    for (const stop of repairStops) {
      if (stop.side === side && circularIdxDist(sampleIdx, stop.sampleIdx) <= REPAIR_OPENING_HALF) {
        return true;
      }
    }
    return false;
  };

  // Place Main Pit Stop right next to the Start/Finish straight (0.015), plus 2 mid-lap bays (0.28 and 0.68)
  for (const [k, targetFrac, searchRange, isMainPit] of [
    [0, 0.015, 10, true],
    [1, 0.28, 36, false],
    [2, 0.68, 36, false],
  ] as const) {
    const baseIdx = (startIdx + Math.floor(TRACK_SAMPLES * targetFrac)) % TRACK_SAMPLES;
    let bestIdx = baseIdx;
    let bestCurv = Infinity;
    for (let offset = -searchRange; offset <= searchRange; offset++) {
      const cand = (baseIdx + offset + TRACK_SAMPLES) % TRACK_SAMPLES;
      const cVal = Math.abs(points[cand].curvature);
      if (cVal < bestCurv) {
        bestCurv = cVal;
        bestIdx = cand;
      }
    }
    const side: 1 | -1 = k === 2 ? -1 : 1;
    const pt = points[bestIdx];
    const heading = Math.atan2(pt.tangent.x, pt.tangent.z);
    const bayCenter = pt.pos.clone().addScaledVector(pt.normal, side * (BARRIER_OFFSET + 3.4));
    const rejoinPt = points[(bestIdx + 9) % TRACK_SAMPLES];
    const rejoinPos = rejoinPt.pos.clone().addScaledVector(rejoinPt.normal, side * 3.5);
    repairStops.push({
      id: isMainPit ? 'main-pit-stop' : `repair-bay-${k}`,
      sampleIdx: bestIdx,
      side,
      center: bayCenter,
      tangent: pt.tangent.clone(),
      normal: pt.normal.clone(),
      heading,
      rejoinPos,
      isMainPit,
      crew: [],
    });
  }

  // Realistic Multi-Layer Continuous FIA Barricades (with clean drive-in openings at each Repair Stop)
  const buildVerticalRibbon = (
    offsetBottom: number,
    offsetTop: number,
    yBottom: number,
    yTop: number,
    skipSegment?: (i: number) => boolean
  ): THREE.BufferGeometry => {
    const n = points.length;
    const posArr: number[] = [];
    const uvArr: number[] = [];
    const idxArr: number[] = [];
    for (let i = 0; i <= n; i++) {
      const p = points[i % n];
      const u = i / n;
      const bx = p.pos.x + p.normal.x * offsetBottom;
      const bz = p.pos.z + p.normal.z * offsetBottom;
      const tx = p.pos.x + p.normal.x * offsetTop;
      const tz = p.pos.z + p.normal.z * offsetTop;
      posArr.push(bx, yBottom, bz, tx, yTop, tz);
      uvArr.push(u, 0, u, 1);
      if (i < n && (!skipSegment || !skipSegment(i))) {
        const base = i * 2;
        idxArr.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    g.setIndex(idxArr);
    g.computeVertexNormals();
    return g;
  };

  const barrierWallMat = new THREE.MeshStandardMaterial({
    map: createFiaBarrierTexture(),
    roughness: 0.72,
    metalness: 0.14,
    side: THREE.DoubleSide,
  });
  const barrierCapMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.6,
    metalness: 0.35,
    side: THREE.DoubleSide,
  });
  const catchFenceMat = new THREE.MeshStandardMaterial({
    map: createCatchFenceTexture(),
    transparent: true,
    opacity: 0.9,
    roughness: 0.4,
    metalness: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const stanchionMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.78,
    roughness: 0.32,
  });
  const barrierWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });

  for (const side of [-1, 1]) {
    const skipBay = (idx: number) => isInsideRepairOpening(idx, side);
    const innerFoot = side * BARRIER_OFFSET;
    const innerTop = side * (BARRIER_OFFSET + 0.18);
    const outerTop = side * (BARRIER_OFFSET + 0.78);
    const outerFoot = side * (BARRIER_OFFSET + 0.92);

    // Track-facing sloped Jersey/Tecpro barrier face
    const innerWall = new THREE.Mesh(buildVerticalRibbon(innerFoot, innerTop, 0.0, 1.18, skipBay), barrierWallMat);
    innerWall.castShadow = true;
    innerWall.receiveShadow = true;

    // Top steel/concrete cap
    const topCap = new THREE.Mesh(buildRibbonMeshData(points, innerTop, outerTop, 1.18, skipBay).geometry, barrierCapMat);
    topCap.castShadow = true;
    topCap.receiveShadow = true;

    // Outer backing wall
    const outerWall = new THREE.Mesh(buildVerticalRibbon(outerFoot, outerTop, 0.0, 1.18, skipBay), barrierCapMat);
    outerWall.receiveShadow = true;

    // Continuous wire-mesh FIA catch-fence rising above the concrete wall
    const fence = new THREE.Mesh(
      buildVerticalRibbon(side * (BARRIER_OFFSET + 0.48), side * (BARRIER_OFFSET + 0.32), 1.18, 3.45, skipBay),
      catchFenceMat
    );

    scene.add(innerWall, topCap, outerWall, fence);
  }

  // Instanced galvanized I-beam catch-fence stanchions + thick overlapping Rapier barrier colliders
  const barrierStep = 4;
  const stanchionPositions: Array<{ x: number; z: number; angle: number; side: number }> = [];

  for (let i = 0; i < TRACK_SAMPLES; i += barrierStep) {
    const p1 = points[i];
    const p2 = points[(i + barrierStep) % TRACK_SAMPLES];

    for (const side of [-1, 1]) {
      // Leave physical & visual opening at each Repair Stop Bay so player can drive right in
      if (isInsideRepairOpening(i, side) || isInsideRepairOpening((i + 2) % TRACK_SAMPLES, side)) {
        continue;
      }
      const a = p1.pos.clone().addScaledVector(p1.normal, side * (BARRIER_OFFSET + 1.4));
      const b = p2.pos.clone().addScaledVector(p2.normal, side * (BARRIER_OFFSET + 1.4));
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const len = a.distanceTo(b) + 1.2; // Generous overlap prevents high-speed tunneling
      const angle = Math.atan2(b.x - a.x, b.z - a.z);

      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, angle, 0));
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(1.5, 2.2, len * 0.5)
          .setTranslation(mid.x, 1.6, mid.z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setRestitution(0.25)
          .setFriction(0.15)
      );

      if (i % (barrierStep * 3) === 0) {
        const sp = p1.pos.clone().addScaledVector(p1.normal, side * (BARRIER_OFFSET + 0.45));
        stanchionPositions.push({ x: sp.x, z: sp.z, angle, side });
      }
    }
  }

  const postInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.12, 2.55, 0.14),
    stanchionMat,
    stanchionPositions.length
  );
  const overhangInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.65, 0.09, 0.12),
    stanchionMat,
    stanchionPositions.length
  );
  const stDummy = new THREE.Object3D();
  stanchionPositions.forEach((sp, idx) => {
    stDummy.position.set(sp.x, 2.35, sp.z);
    stDummy.rotation.set(0, sp.angle, 0);
    stDummy.updateMatrix();
    postInst.setMatrixAt(idx, stDummy.matrix);

    // Subtle inward-angled FIA catch-fence top arm
    stDummy.position.set(sp.x, 3.55, sp.z);
    stDummy.rotation.set(0, sp.angle, sp.side * 0.28);
    stDummy.updateMatrix();
    overhangInst.setMatrixAt(idx, stDummy.matrix);
  });
  postInst.instanceMatrix.needsUpdate = true;
  overhangInst.instanceMatrix.needsUpdate = true;
  scene.add(postInst, overhangInst);

  // Build 3D Drive-In Repair Stop Bays with Overhead Sign, Tire Racks, Tool Carts & 4 Animated Pit Crew Mechanics
  const repairFloorTex = createRepairBayFloorTexture();
  const repairSignTex = createRepairBaySignTexture();
  const bayApronMat = new THREE.MeshStandardMaterial({
    map: repairFloorTex,
    roughness: 0.72,
    metalness: 0.12,
  });
  const bayWallMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.55, metalness: 0.25 });
  const bayTrimMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.45 });
  const bayRoofMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.65 });
  const baySignMat = new THREE.MeshBasicMaterial({ map: repairSignTex, side: THREE.DoubleSide });
  const entryArrowMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const crewSuitMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.65 });
  const crewHelmetMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.18, metalness: 0.25 });
  const crewVisorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.8 });
  const redBoxMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.45 });
  const tireStackMat = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.88 });

  for (const stop of repairStops) {
    const bayGroup = new THREE.Group();
    bayGroup.position.set(stop.center.x, stop.center.y, stop.center.z);
    bayGroup.rotation.y = stop.heading;
    const sDir = stop.side; // +1 means outer wall is +X in bay-local space

    // Concrete pull-in repair apron connecting seamlessly to the asphalt shoulder
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 28), bayApronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.rotation.z = sDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    apron.position.set(-sDir * 1.4, 0.036, 0);
    apron.receiveShadow = true;
    bayGroup.add(apron);

    // Back wall, angled side pillars & cantilevered pit canopy roof
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.8, 18), bayWallMat);
    backWall.position.set(sDir * 3.8, 1.9, 0);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    bayGroup.add(backWall);

    // Neon green repair-bay frame strip on back wall
    const wallStrip = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 17.8), bayTrimMat);
    wallStrip.position.set(sDir * 3.75, 3.4, 0);
    bayGroup.add(wallStrip);

    // Roof canopy + front overhead REPAIR STOP sign facing oncoming drivers
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 18.4), bayRoofMat);
    roof.position.set(sDir * 0.65, 3.85, 0);
    roof.castShadow = true;
    bayGroup.add(roof);

    for (const pz of [-8.2, 8.2]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.85, 0.35), bayRoofMat);
      col.position.set(-sDir * 2.4, 1.92, pz);
      bayGroup.add(col);
    }

    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.35), baySignMat);
    signBoard.position.set(sDir * 0.4, 4.7, -8.9);
    signBoard.rotation.y = Math.PI;
    const signBack = signBoard.clone();
    signBack.position.z = 8.9;
    signBack.rotation.y = 0;
    bayGroup.add(signBoard, signBack);

    // Pit props: red tool cart + 2 spare F1 tire stacks
    const toolCart = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.05, 2.2), redBoxMat);
    toolCart.position.set(sDir * 2.8, 0.52, -4.8);
    bayGroup.add(toolCart);
    for (let t = 0; t < 3; t++) {
      const spareTire = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.34, 16), tireStackMat);
      spareTire.position.set(sDir * 2.8, 0.17 + t * 0.34, 5.2);
      bayGroup.add(spareTire);
    }

    // Glowing entry chevron arrows leading off the main asphalt into the bay
    for (let a = 0; a < 3; a++) {
      const arrowPt = points[(stop.sampleIdx - 12 + a * 4 + TRACK_SAMPLES) % TRACK_SAMPLES];
      const arrowAngle = Math.atan2(arrowPt.tangent.x, arrowPt.tangent.z);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.1, 3), entryArrowMat);
      arrow.rotation.x = Math.PI / 2;
      arrow.rotation.z = -arrowAngle - stop.side * 0.32;
      arrow.position
        .copy(arrowPt.pos)
        .addScaledVector(arrowPt.normal, stop.side * (TRACK_HALF_WIDTH - 2.2 + a * 2.4));
      arrow.position.y = arrowPt.pos.y + 0.055;
      scene.add(arrow);
    }

    // Rapier solid back wall behind the bay so cars stay contained inside the repair stop
    const bwWorld = stop.center.clone().addScaledVector(stop.normal, sDir * 4.4);
    const bwQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, stop.heading, 0));
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.6, 2.2, 9.5)
        .setTranslation(bwWorld.x, 1.6, bwWorld.z)
        .setRotation({ x: bwQ.x, y: bwQ.y, z: bwQ.z, w: bwQ.w })
        .setRestitution(0.2)
    );

    // 4 articulated Pit Crew Mechanics standing beside the bay (run in when repairing!)
    const crewSpecs = [
      { hx: sDir * 2.2, hz: -2.4, wx: 0.0, wz: 2.85 },  // Front jack / nose wing
      { hx: sDir * 2.2, hz: 2.4, wx: 0.0, wz: -2.95 },  // Rear wing mechanic
      { hx: sDir * 2.2, hz: -0.9, wx: sDir * 1.45, wz: 0.35 },  // Sidepod / wheel outer
      { hx: sDir * 2.2, hz: 0.9, wx: -sDir * 1.45, wz: 0.35 },  // Sidepod / wheel inner
    ];

    crewSpecs.forEach((cs, idx) => {
      const mg = new THREE.Group();
      const legGeo = new THREE.BoxGeometry(0.16, 0.72, 0.16);
      const legL = new THREE.Mesh(legGeo, crewSuitMat);
      legL.position.set(-0.11, 0.36, 0);
      const legR = new THREE.Mesh(legGeo, crewSuitMat);
      legR.position.set(0.11, 0.36, 0);
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.24), crewSuitMat);
      torso.position.set(0, 1.02, 0);
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), crewHelmetMat);
      head.position.set(0, 1.48, 0);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.14), crewVisorMat);
      visor.position.set(0, 1.49, 0.11);

      const armGeo = new THREE.BoxGeometry(0.12, 0.52, 0.12);
      const leftArm = new THREE.Mesh(armGeo, crewSuitMat);
      leftArm.position.set(-0.27, 1.05, 0.12);
      const rightArm = new THREE.Mesh(armGeo, crewSuitMat);
      rightArm.position.set(0.27, 1.05, 0.12);

      mg.add(legL, legR, torso, head, visor, leftArm, rightArm);
      const homePos = new THREE.Vector3(cs.hx, 0, cs.hz);
      const workPos = new THREE.Vector3(cs.wx, 0, cs.wz);
      const homeYaw = Math.atan2(-cs.hx, -cs.hz);
      const workYaw = Math.atan2(-cs.wx, -cs.wz);
      mg.position.copy(homePos);
      // Face inward directly toward the car center (0, 0, 0)
      mg.rotation.y = homeYaw;
      bayGroup.add(mg);

      stop.crew.push({
        group: mg,
        homePos,
        workPos,
        homeYaw,
        workYaw,
        leftArm,
        rightArm,
        phase: idx * 1.4,
      });
    });

    scene.add(bayGroup);
  }

  // Start / Finish Line, Starting Grid & Gantry
  const sf = points[startIdx];
  const sfAngle = Math.atan2(sf.tangent.x, sf.tangent.z);

  // Build glowing Auto-Repair Checkpoints at 25%, 50%, and 75% around the circuit
  const checkpoints: CheckpointZone[] = [];
  const cpPillarMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.35 });
  const cpStripMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  for (const pct of [0.25, 0.5, 0.75]) {
    const cpIdx = (startIdx + Math.floor(TRACK_SAMPLES * pct)) % TRACK_SAMPLES;
    const cp = points[cpIdx];
    const cpAngle = Math.atan2(cp.tangent.x, cp.tangent.z);
    const pctLabel = Math.round(pct * 100);

    // Painted cyan checkpoint line across the asphalt
    const cpLine = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2, 1.45), cpStripMat);
    cpLine.rotation.x = -Math.PI / 2;
    cpLine.rotation.z = cpAngle;
    cpLine.position.set(cp.pos.x, cp.pos.y + 0.048, cp.pos.z);
    scene.add(cpLine);

    // Lightweight overhead Checkpoint arch
    const cpArch = new THREE.Group();
    cpArch.position.set(cp.pos.x, cp.pos.y, cp.pos.z);
    cpArch.rotation.y = cpAngle;

    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6.4, 0.5), cpPillarMat);
    pL.position.set(-TRACK_HALF_WIDTH - 1.4, 3.2, 0);
    const pR = pL.clone();
    pR.position.x = TRACK_HALF_WIDTH + 1.4;

    const cpBannerW = TRACK_HALF_WIDTH * 1.45;
    const cpBannerH = 1.15;
    const cpBoardMat = new THREE.MeshBasicMaterial({
      map: createAdBoardTexture(
        `CHECKPOINT ${pctLabel}%  •  AUTO REPAIR`,
        '#0c4a6e',
        '#38bdf8',
        cpBannerW / cpBannerH
      ),
      side: THREE.DoubleSide,
    });
    const cpBeam = new THREE.Mesh(new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 3.2, 1.35, 0.65), cpPillarMat);
    cpBeam.position.set(0, 6.1, 0);
    const cpFaceBack = new THREE.Mesh(new THREE.PlaneGeometry(cpBannerW, cpBannerH), cpBoardMat);
    cpFaceBack.position.set(0, 6.1, -0.35);
    cpFaceBack.rotation.y = Math.PI;
    const cpFaceFront = cpFaceBack.clone();
    cpFaceFront.position.z = 0.35;
    cpFaceFront.rotation.y = 0;

    cpArch.add(pL, pR, cpBeam, cpFaceBack, cpFaceFront);
    scene.add(cpArch);

    checkpoints.push({
      id: `checkpoint-${pctLabel}`,
      pct,
      sampleIdx: cpIdx,
      pos: cp.pos.clone(),
    });
  }

  const checkerMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2, 3.2),
    new THREE.MeshBasicMaterial({ map: createCheckerTexture() })
  );
  checkerMesh.rotation.x = -Math.PI / 2;
  checkerMesh.rotation.z = sfAngle;
  checkerMesh.position.set(sf.pos.x, sf.pos.y + 0.05, sf.pos.z);
  scene.add(checkerMesh);

  // Starting grid boxes (20 slots)
  const gridBoxMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });
  for (let slot = 0; slot < 20; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const idx = (startIdx - 3 - row * 3 + TRACK_SAMPLES) % TRACK_SAMPLES;
    const gp = points[idx];
    const gAngle = Math.atan2(gp.tangent.x, gp.tangent.z);
    const pos = gp.pos.clone().addScaledVector(gp.normal, col * 3.2);
    const box = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.25, 4), gridBoxMat);
    box.rotation.x = -Math.PI / 2;
    box.rotation.z = gAngle + Math.PI / 4;
    box.position.set(pos.x, pos.y + 0.045, pos.z);
    scene.add(box);
  }

  // Start / Finish Gantry + Digital Lap Display
  const gantry = new THREE.Group();
  gantry.position.set(sf.pos.x, sf.pos.y, sf.pos.z);
  gantry.rotation.y = sfAngle;

  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.35 });
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.2, 0.9), darkSteel);
  leftPillar.position.set(-TRACK_HALF_WIDTH - 2.0, 4.1, 0);
  leftPillar.castShadow = true;
  const rightPillar = leftPillar.clone();
  rightPillar.position.x = TRACK_HALF_WIDTH + 2.0;

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 5, 1.8, 1.4), darkSteel);
  bridge.position.set(0, 7.6, 0);
  bridge.castShadow = true;

  const gantryBannerW = TRACK_HALF_WIDTH * 1.65;
  const gantryBannerH = 1.35;
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(gantryBannerW, gantryBannerH),
    new THREE.MeshBasicMaterial({
      map: createAdBoardTexture('APEX GP  •  FORMULA 1', '#dc1414', '#ffffff', gantryBannerW / gantryBannerH),
    })
  );
  banner.position.set(0, 7.6, -0.72);
  banner.rotation.y = Math.PI;
  const bannerFront = banner.clone();
  bannerFront.position.z = 0.72;
  bannerFront.rotation.y = 0;

  gantry.add(leftPillar, rightPillar, bridge, banner, bannerFront);
  scene.add(gantry);

  // Helper: guarantees no trackside structure ever intrudes onto ANY segment of the circuit
  const isPointClearOfTrack = (x: number, z: number, minDist: number): boolean => {
    const minSq = minDist * minDist;
    for (let k = 0; k < TRACK_SAMPLES; k += 2) {
      const pt = points[k].pos;
      const dx = x - pt.x;
      const dz = z - pt.z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  };

  // Pit Lane & Pit Garages aligned strictly to start/finish tangent & placed only on the clear side
  const pitSide = (() => {
    const testPlus = sf.pos.clone().addScaledVector(sf.normal, 30);
    const testMinus = sf.pos.clone().addScaledVector(sf.normal, -30);
    const plusClear = isPointClearOfTrack(testPlus.x, testPlus.z, BARRIER_OFFSET + 10);
    const minusClear = isPointClearOfTrack(testMinus.x, testMinus.z, BARRIER_OFFSET + 10);
    if (minusClear) return -1;
    if (plusClear) return 1;
    return -1;
  })();

  const pitGroup = new THREE.Group();
  const pitOrigin = sf.pos.clone().addScaledVector(sf.normal, pitSide * 26);
  pitGroup.position.set(pitOrigin.x, pitOrigin.y, pitOrigin.z);
  // Orient local +Z along sf.tangent and local +X away from track along pitSide * sf.normal
  pitGroup.rotation.y = sfAngle + (pitSide > 0 ? Math.PI : 0);

  const localToWorldPit = (lx: number, lz: number): THREE.Vector3 => {
    const v = new THREE.Vector3(lx, 0, lz);
    v.applyAxisAngle(new THREE.Vector3(0, 1, 0), pitGroup.rotation.y);
    v.add(pitOrigin);
    return v;
  };

  const pitFacadeTex = createPitBuildingFacadeTexture();
  const garageMat = new THREE.MeshStandardMaterial({
    map: pitFacadeTex,
    roughness: 0.55,
    metalness: 0.28,
  });
  const garageTrim = new THREE.MeshStandardMaterial({ color: 0xe10600, roughness: 0.35, metalness: 0.25 });
  const pitAsphaltMat = new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.85 });

  for (let g = 0; g < 8; g++) {
    const gz = -48 + g * 13.5;
    const bayWorld = localToWorldPit(6.5, gz);
    const frontCorner = localToWorldPit(1.5, gz);
    if (
      !isPointClearOfTrack(bayWorld.x, bayWorld.z, BARRIER_OFFSET + 9) ||
      !isPointClearOfTrack(frontCorner.x, frontCorner.z, BARRIER_OFFSET + 5)
    ) {
      continue;
    }
    const pad = new THREE.Mesh(new THREE.BoxGeometry(10, 0.05, 13.4), pitAsphaltMat);
    pad.position.set(-2.5, 0.02, gz);
    pad.receiveShadow = true;
    const building = new THREE.Mesh(new THREE.BoxGeometry(9, 5.2, 12.2), garageMat);
    building.position.set(6.5, 2.6, gz);
    building.castShadow = true;
    building.receiveShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.6, 12.4), garageTrim);
    fascia.position.set(6.5, 5.1, gz);
    pitGroup.add(pad, building, fascia);
  }

  // Race Control Tower (placed only if clear of all track segments)
  const towerWorld = localToWorldPit(8.5, 62);
  if (isPointClearOfTrack(towerWorld.x, towerWorld.z, BARRIER_OFFSET + 10)) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(10, 18, 10), garageMat);
    tower.position.set(8.5, 9, 62);
    tower.castShadow = true;
    const towerGlass = new THREE.Mesh(
      new THREE.BoxGeometry(11, 3.2, 11),
      new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.3, clearcoat: 1 })
    );
    towerGlass.position.set(8.5, 16, 62);
    pitGroup.add(tower, towerGlass);
  }
  scene.add(pitGroup);

  // Pedestrian Bridge over back straight (placed only if both pillars stay clear of adjacent segments)
  const bridgeIdx = Math.floor(TRACK_SAMPLES * 0.58);
  const bp = points[bridgeIdx];
  const bAngle = Math.atan2(bp.tangent.x, bp.tangent.z);
  const bLeftW = bp.pos.clone().addScaledVector(bp.normal, -(TRACK_HALF_WIDTH + 3));
  const bRightW = bp.pos.clone().addScaledVector(bp.normal, TRACK_HALF_WIDTH + 3);
  if (
    isPointClearOfTrack(bLeftW.x, bLeftW.z, TRACK_HALF_WIDTH + 1.5) &&
    isPointClearOfTrack(bRightW.x, bRightW.z, TRACK_HALF_WIDTH + 1.5)
  ) {
    const pedBridge = new THREE.Group();
    pedBridge.position.set(bp.pos.x, bp.pos.y, bp.pos.z);
    pedBridge.rotation.y = bAngle;
    const pLeft = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7.5, 3.5), darkSteel);
    pLeft.position.set(-TRACK_HALF_WIDTH - 3, 3.75, 0);
    const pRight = pLeft.clone();
    pRight.position.x = TRACK_HALF_WIDTH + 3;
    const pSpan = new THREE.Mesh(new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 7, 2.2, 3.6), barrierWhiteMat);
    pSpan.position.set(0, 7.2, 0);
    pSpan.castShadow = true;
    const pBannerW = TRACK_HALF_WIDTH * 1.5;
    const pBannerH = 1.5;
    const pBanner = new THREE.Mesh(
      new THREE.PlaneGeometry(pBannerW, pBannerH),
      new THREE.MeshBasicMaterial({
        map: createAdBoardTexture('APEX MOTORSPORT', '#0f172a', '#facc15', pBannerW / pBannerH),
      })
    );
    pBanner.position.set(0, 7.2, -1.85);
    pBanner.rotation.y = Math.PI;
    const pBannerFront = pBanner.clone();
    pBannerFront.position.z = 1.85;
    pBannerFront.rotation.y = 0;
    pedBridge.add(pLeft, pRight, pSpan, pBanner, pBannerFront);
    scene.add(pedBridge);
  }

  // Trackside Advertising Boards (matched 5:1 aspect ratio, strictly clear of all road segments)
  const adConfigs = [
    { text: 'PIRELLI PRO', bg: '#111827', fg: '#facc15' },
    { text: 'APEX TELEMETRY', bg: '#e10600', fg: '#ffffff' },
    { text: 'CHRONO GP', bg: '#0f172a', fg: '#38bdf8' },
  ];
  for (let i = 15; i < TRACK_SAMPLES; i += 48) {
    const p = points[i];
    const cfg = adConfigs[(i / 48) % adConfigs.length | 0];
    const side = (i % 96 === 15) ? 1 : -1;
    const adPos = p.pos.clone().addScaledVector(p.normal, side * (RUNOFF_WIDTH + 2.4));
    if (!isPointClearOfTrack(adPos.x, adPos.z, RUNOFF_WIDTH + 1.4)) continue;
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 2.0, 10),
      new THREE.MeshBasicMaterial({ map: createAdBoardTexture(cfg.text, cfg.bg, cfg.fg, 5) })
    );
    board.position.set(adPos.x, adPos.y + 1.2, adPos.z);
    board.rotation.y = Math.atan2(p.tangent.x, p.tangent.z);
    scene.add(board);
  }

  // FIA Braking Distance Marker Boards (150m / 100m / 50m) before heavy braking zones
  const markerTex150 = createAdBoardTexture('150', '#f8fafc', '#0f172a', 1.4);
  const markerTex100 = createAdBoardTexture('100', '#f8fafc', '#0f172a', 1.4);
  const markerTex50 = createAdBoardTexture('50', '#facc15', '#0f172a', 1.4);
  const markerMats = [
    new THREE.MeshBasicMaterial({ map: markerTex150 }),
    new THREE.MeshBasicMaterial({ map: markerTex100 }),
    new THREE.MeshBasicMaterial({ map: markerTex50 }),
  ];
  const markerGeo = new THREE.BoxGeometry(1.4, 1.0, 0.16);
  let lastBrakeZoneIdx = -999;
  for (let i = 40; i < TRACK_SAMPLES - 30; i += 8) {
    if (Math.abs(points[i].curvature) > 0.011 && i - lastBrakeZoneIdx > 90) {
      lastBrakeZoneIdx = i;
      const side = points[i].curvature >= 0 ? -1 : 1; // Outer edge of braking zone
      const offsets = [24, 16, 8];
      offsets.forEach((backSteps, mIdx) => {
        const idx = (i - backSteps + TRACK_SAMPLES) % TRACK_SAMPLES;
        const pt = points[idx];
        const mPos = pt.pos.clone().addScaledVector(pt.normal, side * (BARRIER_OFFSET + 1.2));
        if (!isPointClearOfTrack(mPos.x, mPos.z, BARRIER_OFFSET + 0.5)) return;
        const board = new THREE.Mesh(markerGeo, markerMats[mIdx]);
        board.position.set(mPos.x, 1.1, mPos.z);
        board.rotation.y = Math.atan2(pt.tangent.x, pt.tangent.z);
        scene.add(board);
      });
    }
  }

  // Bounds for minimap
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of points) {
    if (p.pos.x < minX) minX = p.pos.x;
    if (p.pos.x > maxX) maxX = p.pos.x;
    if (p.pos.z < minZ) minZ = p.pos.z;
    if (p.pos.z > maxZ) maxZ = p.pos.z;
  }

  let currentWetness = 0;

  function querySurface(x: number, z: number, hintIdx = startIdx) {
    let bestIdx = hintIdx;
    let bestDistSq = Infinity;
    const windowRadius = 48;

    for (let offset = -windowRadius; offset <= windowRadius; offset++) {
      const idx = (hintIdx + offset + TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = points[idx].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }

    if (bestDistSq > (RUNOFF_WIDTH + 18) ** 2) {
      for (let i = 0; i < TRACK_SAMPLES; i++) {
        const p = points[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const dist = Math.sqrt(bestDistSq);
    const legalLimit = TRACK_HALF_WIDTH + CURB_WIDTH;
    const onCurb = dist > TRACK_HALF_WIDTH && dist <= legalLimit;
    const onTrack = dist <= legalLimit;

    let surface: SurfaceType = 'grass';
    if (dist <= TRACK_HALF_WIDTH) {
      surface = currentWetness > 0.35 ? 'wet_asphalt' : 'asphalt';
    } else if (onCurb) {
      surface = 'curb';
    } else if (dist <= RUNOFF_WIDTH) {
      surface = 'gravel';
    }

    const prog = ((bestIdx - startIdx + TRACK_SAMPLES) % TRACK_SAMPLES) / TRACK_SAMPLES;
    const drsZone = (prog >= 0.02 && prog <= 0.14) || (prog >= 0.50 && prog <= 0.64);

    return {
      index: bestIdx,
      dist,
      onTrack,
      onCurb,
      surface,
      drsZone,
      point: points[bestIdx],
    };
  }

  const baseGroundColor = new THREE.Color(definition.biome === 'desert' ? 0xe5cca0 : 0xffffff);
  const baseAsphaltColor = new THREE.Color(realAsphaltMap ? 0xa6aeb8 : 0xffffff);
  const baseRunoffColor = new THREE.Color(0xffffff);
  let currentSnowiness = 0;

  function setWetness(wetness: number): void {
    currentWetness = THREE.MathUtils.clamp(wetness, 0, 1);
    atmosphereUniforms.uWetness.value = currentWetness;
    if (currentSnowiness <= 0.01) {
      asphaltMat.envMapIntensity = THREE.MathUtils.lerp(1.25, 2.35, currentWetness);
      wetOverlayMat.color.setHex(0x162032);
      wetOverlayMat.roughness = THREE.MathUtils.lerp(0.18, 0.035, currentWetness);
      wetOverlayMat.metalness = 0.88;
      wetOverlayMat.envMapIntensity = 2.4;
      wetOverlayMat.opacity = currentWetness * 0.34;
    }
  }

  function setSnowiness(snowiness: number): void {
    currentSnowiness = THREE.MathUtils.clamp(snowiness, 0, 1);
    atmosphereUniforms.uSnowiness.value = currentSnowiness;
    if (currentSnowiness > 0.01) {
      // Blankets the track surface, shoulders, and surrounding terrain in crisp winter snow
      groundMat.color.copy(baseGroundColor);
      groundMat.roughness = 0.90;
      runoffMat.color.copy(baseRunoffColor).lerp(new THREE.Color(0xeef5fc), currentSnowiness);
      asphaltMat.color.copy(baseAsphaltColor).lerp(new THREE.Color(0xdbe7f3), currentSnowiness * 0.85);
      asphaltMat.roughness = THREE.MathUtils.lerp(0.86, 0.68, currentSnowiness);
      wetOverlayMat.color.setHex(0xedf4fb);
      wetOverlayMat.roughness = 0.90;
      wetOverlayMat.metalness = 0.02;
      wetOverlayMat.opacity = 0.48 * currentSnowiness;
    } else {
      groundMat.color.copy(baseGroundColor);
      groundMat.roughness = definition.biome === 'street_harbor' ? 0.85 : 0.92;
      runoffMat.color.copy(baseRunoffColor);
      asphaltMat.color.copy(baseAsphaltColor);
      asphaltMat.roughness = 0.86;
      setWetness(currentWetness);
    }
  }

  function updateAtmosphere(timeSec: number, cloudCover = 0): void {
    atmosphereUniforms.uCloudTime.value = timeSec;
    atmosphereUniforms.uCloudCover.value = cloudCover;
  }

  return {
    definition,
    points,
    startIdx,
    bounds: { minX, maxX, minZ, maxZ },
    asphaltMat,
    wetOverlayMat,
    racingLineMesh,
    repairStops,
    checkpoints,
    isInsideRepairOpening,
    querySurface,
    setWetness,
    setSnowiness,
    updateAtmosphere,
  };
}
