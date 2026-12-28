import * as THREE from 'three';
import { CircuitBuildResult, TRACK_SAMPLES } from '../tracks/CircuitBuilder';
import {
  createBrakeMarkerTexture,
  createCloudPuffTexture,
  createConcreteWallTexture,
  createPitBuildingFacadeTexture,
  createSkyscraperFacadeTexture,
  createSponsorBannerTexture,
} from '../utils/textures';

export interface EnvironmentController {
  update: (timeSec: number, playerPos: THREE.Vector3, nightMode: boolean, cloudCover?: number) => void;
  setCrowdDensity: (density: number) => void;
  setSnowiness: (snowiness: number) => void;
}

function createOrganicFoliageGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const wave =
      Math.sin(x * 3.7 + y * 2.9) * 0.13 +
      Math.cos(z * 4.1 - x * 2.3) * 0.11 +
      Math.sin(y * 5.2 + z * 3.1) * 0.08;
    const s = 1.0 + wave;
    pos.setXYZ(i, x * s, y * s * 0.88, z * s);
  }
  geo.computeVertexNormals();
  return geo;
}

function createCirrusSkyLayer(): { mesh: THREE.Mesh; uniforms: { uTime: { value: number }; uOpacity: { value: number } } } {
  const uniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0.42 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = p * 2.08 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        if (vDir.y < 0.03) discard;
        // Project dome ray onto flat high-altitude cloud plane
        vec2 uv = vDir.xz / (vDir.y + 0.18);
        vec2 drift = vec2(uTime * 0.008, uTime * 0.003);
        float c1 = fbm(uv * 1.1 + drift);
        float c2 = fbm(uv * 2.6 - drift * 0.7 + vec2(4.2, 1.3));
        float wisps = smoothstep(0.48, 0.82, c1 * 0.72 + c2 * 0.38);
        float horizonFade = smoothstep(0.04, 0.24, vDir.y);
        float alpha = wisps * horizonFade * uOpacity;
        vec3 col = mix(vec3(0.84, 0.90, 0.96), vec3(1.0, 0.99, 0.96), wisps);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3200, 32, 20), mat);
  mesh.name = 'cirrus-sky-layer';
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

export function buildEnvironment(
  scene: THREE.Scene,
  circuit: CircuitBuildResult,
  crowdDensity = 0.85
): EnvironmentController {
  const pts = circuit.points;
  const sf = pts[circuit.startIdx];
  const sfAngle = Math.atan2(sf.tangent.x, sf.tangent.z);

  const isClearOfTrack = (x: number, z: number, minMargin: number): boolean => {
    const minSq = minMargin * minMargin;
    for (let k = 0; k < TRACK_SAMPLES; k += 3) {
      const pt = pts[k].pos;
      const dx = x - pt.x;
      const dz = z - pt.z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  };

  const isStandFootprintClear = (center: THREE.Vector3, rotY: number, length: number, minMargin: number): boolean => {
    const sampleOffsets: [number, number][] = [
      [-1.5, -length * 0.48],
      [-1.5, 0],
      [-1.5, length * 0.48],
      [6.0, -length * 0.48],
      [6.0, 0],
      [6.0, length * 0.48],
      [13.0, -length * 0.48],
      [13.0, 0],
      [13.0, length * 0.48],
    ];
    for (const [lx, lz] of sampleOffsets) {
      const w = new THREE.Vector3(lx, 0, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY).add(center);
      if (!isClearOfTrack(w.x, w.z, minMargin)) return false;
    }
    return true;
  };

  // 1. Grandstands set well back behind catch fence, facing toward track, with strict footprint clearance
  const standConfigs = [
    { idx: circuit.startIdx, side: 1, dist: 34, length: 76 },
    { idx: Math.floor(TRACK_SAMPLES * 0.22), side: -1, dist: 36, length: 58 },
    { idx: Math.floor(TRACK_SAMPLES * 0.56), side: 1, dist: 36, length: 62 },
  ];

  const concreteMat = new THREE.MeshStandardMaterial({
    map: createConcreteWallTexture(),
    roughness: 0.84,
    metalness: 0.05,
  });
  const seatRowMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.22 });
  const roofSnowMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.92, metalness: 0.0 });
  const roofSnowCaps: THREE.Mesh[] = [];
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.32 });

  interface PersonSlot {
    x: number;
    y: number;
    z: number;
    rotY: number;
    phase: number;
    scale: number;
    hasCap: boolean;
    seated: boolean;
    shirt: THREE.Color;
    skin: THREE.Color;
    hairOrCap: THREE.Color;
    pants: THREE.Color;
  }

  const personSlots: PersonSlot[] = [];
  const shirtPalette = [
    new THREE.Color(0xb91c1c), // Team red
    new THREE.Color(0x1d4ed8), // Team blue
    new THREE.Color(0xe2e8f0), // Off-white polo
    new THREE.Color(0xea580c), // Papaya orange
    new THREE.Color(0x0f766e), // Teal
    new THREE.Color(0x1f2937), // Charcoal jacket
    new THREE.Color(0x334155), // Slate hoodie
    new THREE.Color(0x15803d), // Racing green
    new THREE.Color(0xa16207), // Mustard
  ];
  const skinPalette = [
    new THREE.Color(0xf1c27d),
    new THREE.Color(0xe0ac69),
    new THREE.Color(0xc68642),
    new THREE.Color(0x8d5524),
    new THREE.Color(0xf7d2b4),
  ];
  const hairPalette = [
    new THREE.Color(0x18181b),
    new THREE.Color(0x3b2314),
    new THREE.Color(0x6b4423),
    new THREE.Color(0x9a7b4f),
    new THREE.Color(0x52525b),
  ];
  const capPalette = [
    new THREE.Color(0xdc2626),
    new THREE.Color(0x1e3a8a),
    new THREE.Color(0x0f172a),
    new THREE.Color(0xf8fafc),
    new THREE.Color(0xea580c),
  ];
  const pantsPalette = [
    new THREE.Color(0x1e293b),
    new THREE.Color(0x1f2937),
    new THREE.Color(0x27272a),
    new THREE.Color(0x1e3a5f),
    new THREE.Color(0x44403c),
  ];

  for (const cfg of standConfigs) {
    const p = pts[cfg.idx];
    const angle = Math.atan2(p.tangent.x, p.tangent.z);

    // Try preferred side first, then opposite side if a nearby corner sits on the preferred side
    let chosenSide = cfg.side;
    let center = p.pos.clone().addScaledVector(p.normal, chosenSide * cfg.dist);
    let rotY = angle + (chosenSide > 0 ? Math.PI : 0);
    if (!isStandFootprintClear(center, rotY, cfg.length, 19.5)) {
      chosenSide = -cfg.side;
      center = p.pos.clone().addScaledVector(p.normal, chosenSide * cfg.dist);
      rotY = angle + (chosenSide > 0 ? Math.PI : 0);
      if (!isStandFootprintClear(center, rotY, cfg.length, 19.5)) continue;
    }

    const group = new THREE.Group();
    group.position.set(center.x, center.y, center.z);
    group.rotation.y = rotY;

    // Low concrete retaining wall at the front (closest to track); tiers rise UP and AWAY from track
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.3, cfg.length), concreteMat);
    frontWall.position.set(-1.3, 0.65, 0);
    frontWall.castShadow = true;
    frontWall.receiveShadow = true;
    group.add(frontWall);

    const faceTrackYaw = Math.atan2(-p.normal.x * chosenSide, -p.normal.z * chosenSide);

    for (let tier = 0; tier < 6; tier++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.95, cfg.length), concreteMat);
      step.position.set(tier * 2.1, 0.48 + tier * 0.95, 0);
      step.castShadow = true;
      step.receiveShadow = true;
      group.add(step);

      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, cfg.length - 1.2), seatRowMat);
      bench.position.set(tier * 2.1 - 0.15, 1.02 + tier * 0.95, 0);
      group.add(bench);

      const countAlong = Math.floor(cfg.length / 1.25);
      for (let s = 0; s < countAlong; s++) {
        if ((s * 7 + tier * 13) % 11 === 0) continue;
        const localZ = -cfg.length * 0.47 + (s / countAlong) * cfg.length * 0.94;
        const localPos = new THREE.Vector3(tier * 2.1 - 0.12, 1.09 + tier * 0.95, localZ);
        localPos.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
        localPos.add(center);

        const hasCap = Math.random() < 0.42;
        personSlots.push({
          x: localPos.x,
          y: localPos.y,
          z: localPos.z,
          rotY: faceTrackYaw + (Math.random() - 0.5) * 0.14,
          phase: Math.random() * Math.PI * 2,
          scale: 0.94 + Math.random() * 0.12,
          hasCap,
          seated: true,
          shirt: shirtPalette[(Math.random() * shirtPalette.length) | 0],
          skin: skinPalette[(Math.random() * skinPalette.length) | 0],
          hairOrCap: (hasCap ? capPalette : hairPalette)[(Math.random() * (hasCap ? capPalette.length : hairPalette.length)) | 0],
          pants: pantsPalette[(Math.random() * pantsPalette.length) | 0],
        });
      }
    }

    const fasciaMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.58, metalness: 0.35 });
    for (let col = -1; col <= 1; col++) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 9.2, 8), steelMat);
      pillar.position.set(11.4, 4.6, col * (cfg.length * 0.42));
      pillar.castShadow = true;
      group.add(pillar);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.45, 8), concreteMat);
      collar.position.set(11.4, 0.22, col * (cfg.length * 0.42));
      group.add(collar);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.45, cfg.length + 2), roofMat);
    roof.position.set(6.4, 9.2, 0);
    roof.rotation.z = -0.06;
    roof.castShadow = true;
    group.add(roof);
    const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.28, cfg.length + 1.9), roofSnowMat);
    roofSnow.position.set(6.42, 9.56, 0);
    roofSnow.rotation.z = -0.06;
    roofSnow.receiveShadow = true;
    roofSnow.visible = false;
    group.add(roofSnow);
    roofSnowCaps.push(roofSnow);
    const frontFascia = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.62, cfg.length + 2.1), fasciaMat);
    frontFascia.position.set(-1.35, 9.66, 0);
    group.add(frontFascia);
    scene.add(group);
  }

  // 2. Anatomically Articulated Instanced People (Grandstand spectators only — no roadside standing people)
  const maxPeople = personSlots.length;
  const clothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.02 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.0 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.75 });

  // Torso geometry anchored at waist/hip (y=0 -> y=0.46) with natural shoulder-to-waist taper
  const torsoGeo = new THREE.CylinderGeometry(0.168, 0.132, 0.46, 10);
  torsoGeo.translate(0, 0.23, 0);

  const neckGeo = new THREE.CylinderGeometry(0.046, 0.056, 0.09, 8);
  neckGeo.translate(0, 0.045, 0);

  const headGeo = new THREE.SphereGeometry(0.105, 12, 10);
  headGeo.scale(0.88, 1.08, 0.94);

  const hairGeo = new THREE.SphereGeometry(0.111, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  hairGeo.scale(0.90, 1.04, 0.96);

  // Cap visor brim mesh (shown only for cap wearers)
  const brimGeo = new THREE.CylinderGeometry(0.11, 0.115, 0.018, 10, 1, false, -0.75, 1.5);
  brimGeo.translate(0, 0.025, 0.05);

  // Arm geometry anchored directly at the shoulder joint (origin at top y=0, hanging down to -0.44)
  const armGeo = new THREE.CapsuleGeometry(0.044, 0.34, 5, 8);
  armGeo.translate(0, -0.20, 0);

  // Leg geometries
  const thighGeo = new THREE.CapsuleGeometry(0.062, 0.24, 5, 8);
  const calfGeo = new THREE.CapsuleGeometry(0.050, 0.28, 5, 8);
  const shoeGeo = new THREE.BoxGeometry(0.095, 0.07, 0.20);

  const torsoInst = new THREE.InstancedMesh(torsoGeo, clothMat, maxPeople);
  const neckInst = new THREE.InstancedMesh(neckGeo, skinMat, maxPeople);
  const headInst = new THREE.InstancedMesh(headGeo, skinMat, maxPeople);
  const hairInst = new THREE.InstancedMesh(hairGeo, clothMat, maxPeople);
  const brimInst = new THREE.InstancedMesh(brimGeo, clothMat, maxPeople);
  const leftArmInst = new THREE.InstancedMesh(armGeo, clothMat, maxPeople);
  const rightArmInst = new THREE.InstancedMesh(armGeo, clothMat, maxPeople);
  const leftThighInst = new THREE.InstancedMesh(thighGeo, clothMat, maxPeople);
  const rightThighInst = new THREE.InstancedMesh(thighGeo, clothMat, maxPeople);
  const leftCalfInst = new THREE.InstancedMesh(calfGeo, clothMat, maxPeople);
  const rightCalfInst = new THREE.InstancedMesh(calfGeo, clothMat, maxPeople);
  const leftShoeInst = new THREE.InstancedMesh(shoeGeo, shoeMat, maxPeople);
  const rightShoeInst = new THREE.InstancedMesh(shoeGeo, shoeMat, maxPeople);

  const allPersonMeshes = [
    torsoInst, neckInst, headInst, hairInst, brimInst,
    leftArmInst, rightArmInst,
    leftThighInst, rightThighInst, leftCalfInst, rightCalfInst, leftShoeInst, rightShoeInst,
  ];
  allPersonMeshes.forEach((m) => {
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  });

  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ'; // Apply Y yaw (facing) outermost, then local X pitch, then Z roll
  const qRotY = new THREE.Quaternion();
  const qLean = new THREE.Quaternion();
  const qTorso = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);
  const tmpVec = new THREE.Vector3();

  // Initialize static colors & leg/shoe poses
  for (let i = 0; i < maxPeople; i++) {
    const sp = personSlots[i];
    torsoInst.setColorAt(i, sp.shirt);
    leftArmInst.setColorAt(i, sp.shirt);
    rightArmInst.setColorAt(i, sp.shirt);
    neckInst.setColorAt(i, sp.skin);
    headInst.setColorAt(i, sp.skin);
    hairInst.setColorAt(i, sp.hairOrCap);
    brimInst.setColorAt(i, sp.hairOrCap);
    leftThighInst.setColorAt(i, sp.pants);
    rightThighInst.setColorAt(i, sp.pants);
    leftCalfInst.setColorAt(i, sp.pants);
    rightCalfInst.setColorAt(i, sp.pants);

    const sc = sp.scale;
    const cosY = Math.cos(sp.rotY);
    const sinY = Math.sin(sp.rotY);
    const placeLocal = (localX: number, localY: number, localZ: number, rx: number, ry: number, inst: THREE.InstancedMesh, sx = 1, sy = 1, sz = 1) => {
      const wx = sp.x + (localX * cosY + localZ * sinY) * sc;
      const wy = sp.y + localY * sc;
      const wz = sp.z + (-localX * sinY + localZ * cosY) * sc;
      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(rx, sp.rotY + ry, 0);
      dummy.scale.set(sc * sx, sc * sy, sc * sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    };

    if (sp.seated) {
      // Seated thighs extend forward (+Z local) over bench; calves drop down (-Y) to step
      placeLocal(-0.095, 0.07, 0.16, Math.PI / 2 - 0.08, 0.04, leftThighInst);
      placeLocal(0.095, 0.07, 0.16, Math.PI / 2 - 0.08, -0.04, rightThighInst);
      placeLocal(-0.10, -0.14, 0.33, 0.08, 0, leftCalfInst);
      placeLocal(0.10, -0.14, 0.33, 0.08, 0, rightCalfInst);
      placeLocal(-0.10, -0.32, 0.37, 0, 0.04, leftShoeInst);
      placeLocal(0.10, -0.32, 0.37, 0, -0.04, rightShoeInst);
    } else {
      // Standing track marshal legs (hip height ~0.82m above ground)
      placeLocal(-0.095, 0.63, 0.0, 0, 0, leftThighInst);
      placeLocal(0.095, 0.63, 0.0, 0, 0, rightThighInst);
      placeLocal(-0.095, 0.25, 0.0, 0, 0, leftCalfInst);
      placeLocal(0.095, 0.25, 0.0, 0, 0, rightCalfInst);
      placeLocal(-0.095, 0.04, 0.05, 0, 0, leftShoeInst);
      placeLocal(0.095, 0.04, 0.05, 0, 0, rightShoeInst);
    }
  }

  allPersonMeshes.forEach((m) => {
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  [leftThighInst, rightThighInst, leftCalfInst, rightCalfInst, leftShoeInst, rightShoeInst].forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
  });

  let activePeople = Math.floor(maxPeople * crowdDensity);
  allPersonMeshes.forEach((m) => {
    m.count = activePeople;
  });

  // 3. Animated Trackside Racing Flags (strictly clear of all road segments)
  const flags: THREE.Mesh[] = [];
  const flagMat = new THREE.MeshLambertMaterial({ color: 0xe10600, side: THREE.DoubleSide });
  for (let i = 20; i < TRACK_SAMPLES; i += 80) {
    const p = pts[i];
    const fPos = p.pos.clone().addScaledVector(p.normal, 20);
    if (!isClearOfTrack(fPos.x, fPos.z, 16)) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6, 6), steelMat);
    pole.position.set(fPos.x, fPos.y + 3, fPos.z);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.3), flagMat);
    flag.position.set(fPos.x + 1.1, fPos.y + 5.2, fPos.z);
    scene.add(pole, flag);
    flags.push(flag);
  }

  // 4. VIP Hospitality & Medical Ambulance aligned to Start/Finish Straight (only if clear of track)
  const vipMat = new THREE.MeshStandardMaterial({
    map: createPitBuildingFacadeTexture(),
    roughness: 0.38,
    metalness: 0.35,
  });
  const vipPos = sf.pos.clone().addScaledVector(sf.normal, -52);
  if (isClearOfTrack(vipPos.x, vipPos.z, 26)) {
    const vip = new THREE.Mesh(new THREE.BoxGeometry(14, 7, 28), vipMat);
    vip.position.set(vipPos.x, vipPos.y + 3.5, vipPos.z);
    vip.rotation.y = sfAngle;
    vip.castShadow = true;
    scene.add(vip);
  }

  const ambPos = sf.pos.clone().addScaledVector(sf.normal, -22).addScaledVector(sf.tangent, 42);
  if (isClearOfTrack(ambPos.x, ambPos.z, 16)) {
    const ambulance = new THREE.Group();
    const ambBody = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 2.0, 5.2),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
    );
    ambBody.position.y = 1.0;
    const ambStripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.24, 0.35, 5.22),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    ambStripe.position.y = 1.0;
    ambulance.add(ambBody, ambStripe);
    ambulance.position.set(ambPos.x, ambPos.y, ambPos.z);
    ambulance.rotation.y = sfAngle;
    scene.add(ambulance);
  }

  // 5. F1 Stadium Floodlight Towers (alternating sides, bright warm-white lighting in Night mode)
  const floodLights: THREE.PointLight[] = [];
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
  const lampHaloMat = new THREE.MeshBasicMaterial({
    color: 0xfff8d6,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lampHalos: THREE.Mesh[] = [];
  let towerCount = 0;
  for (let i = 0; i < TRACK_SAMPLES; i += 48) {
    const p = pts[i];
    const side = towerCount % 2 === 0 ? -1 : 1;
    let towerPos = p.pos.clone().addScaledVector(p.normal, side * 19);
    if (!isClearOfTrack(towerPos.x, towerPos.z, 14.5)) {
      towerPos = p.pos.clone().addScaledVector(p.normal, -side * 19);
      if (!isClearOfTrack(towerPos.x, towerPos.z, 14.5)) continue;
    }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 16, 6), steelMat);
    mast.position.set(towerPos.x, towerPos.y + 8, towerPos.z);
    const head = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.35, 0.75), lampHeadMat);
    head.position.set(towerPos.x, towerPos.y + 16, towerPos.z);
    head.rotation.y = Math.atan2(p.normal.x, p.normal.z);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 3.6), lampHaloMat);
    halo.position.set(towerPos.x, towerPos.y + 16, towerPos.z);
    halo.rotation.y = head.rotation.y;
    halo.visible = false;
    scene.add(mast, head, halo);
    lampHalos.push(halo);

    // Real PointLights every other tower (~10-12 active lights for smooth FPS + full-track coverage)
    if (towerCount % 2 === 0) {
      const light = new THREE.PointLight(0xfff6d6, 0, 240, 1.0);
      light.position.set(towerPos.x, towerPos.y + 15.5, towerPos.z);
      scene.add(light);
      floodLights.push(light);
    }
    towerCount++;
  }

  // 6. Realistic Multi-Cluster Broadleaf Trees around all circuits for lush green framing
  const biome = circuit.definition.biome;
  const treePositions: Array<{ x: number; y: number; z: number; scale: number; rotY: number }> = [];
  {
    const step = biome === 'street_harbor' ? 24 : biome === 'desert' ? 18 : 12;
    for (let i = 0; i < TRACK_SAMPLES; i += step) {
      const p = pts[i];
      const side = i % (step * 2) === 0 ? 1 : -1;
      const dist = 30 + (i % 11) * 5.0;
      const tx = p.pos.x + p.normal.x * side * dist;
      const tz = p.pos.z + p.normal.z * side * dist;
      if (Math.abs(tx - sf.pos.x) < 105 && Math.abs(tz - sf.pos.z) < 62) continue;
      if (!isClearOfTrack(tx, tz, 25)) continue;
      treePositions.push({
        x: tx,
        y: p.pos.y,
        z: tz,
        scale: 0.85 + (i % 5) * 0.2,
        rotY: (i * 1.7) % (Math.PI * 2),
      });
    }
  }

  // 6b. Per-Circuit Realistic Sculpted 3D Horizon Terrain (Continuous FBM Mountains, Dunes & Hills — Zero Cones/Pyramids)
  const horizonGroup = new THREE.Group();

  const hash2D = (ix: number, iz: number): number => {
    const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const valueNoise2D = (x: number, z: number): number => {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = hash2D(ix, iz);
    const b = hash2D(ix + 1, iz);
    const c = hash2D(ix, iz + 1);
    const d = hash2D(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };
  const fbm2D = (x: number, z: number, octaves = 5): number => {
    let v = 0;
    let amp = 0.5;
    let freq = 1.0;
    for (let o = 0; o < octaves; o++) {
      v += amp * valueNoise2D(x * freq, z * freq);
      freq *= 2.04;
      amp *= 0.5;
    }
    return v;
  };
  const ridgedFbm2D = (x: number, z: number, octaves = 5): number => {
    let v = 0;
    let amp = 0.55;
    let freq = 1.0;
    for (let o = 0; o < octaves; o++) {
      const n = valueNoise2D(x * freq, z * freq);
      const r = 1.0 - Math.abs(n * 2.0 - 1.0);
      v += amp * r * r;
      freq *= 2.12;
      amp *= 0.48;
    }
    return v;
  };

  const buildHorizonTerrainRing = (opts: {
    innerR: number;
    outerR: number;
    maxHeight: number;
    freqScale: number;
    mode: 'alpine' | 'desert' | 'hills' | 'coastal';
    seedOffset: number;
    angleStart?: number;
    angleEnd?: number;
  }): THREE.Mesh => {
    const segA = 180;
    const segR = 18;
    const aStart = opts.angleStart ?? 0;
    const aEnd = opts.angleEnd ?? Math.PI * 2;
    const fullLoop = Math.abs(aEnd - aStart - Math.PI * 2) < 0.01;

    const vertCount = (segA + 1) * (segR + 1);
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    for (let ir = 0; ir <= segR; ir++) {
      const tR = ir / segR; // 0 = inner edge (ground), 1 = outer edge
      const rad = opts.innerR + (opts.outerR - opts.innerR) * tR;
      // Smooth bell envelope: 0 at inner edge so terrain rises organically from the flat ground, tapers down at far outer edge
      const edgeFade = Math.sin(Math.min(1, tR * 1.15) * Math.PI * 0.85);
      const envelope = Math.pow(Math.max(0, edgeFade), 1.35) * (1 - 0.25 * Math.pow(tR, 3));

      for (let ia = 0; ia <= segA; ia++) {
        const tA = ia / segA;
        const angle = fullLoop && ia === segA ? aStart : aStart + (aEnd - aStart) * tA;
        const wx = Math.cos(angle) * rad;
        const wz = Math.sin(angle) * rad;

        const nx = (wx + opts.seedOffset) * opts.freqScale;
        const nz = (wz - opts.seedOffset * 0.7) * opts.freqScale;

        let hNorm = 0;
        if (opts.mode === 'alpine') {
          const ridge = ridgedFbm2D(nx, nz, 5);
          const broad = fbm2D(nx * 0.45, nz * 0.45, 3);
          hNorm = Math.pow(Math.max(0, ridge * 0.78 + broad * 0.35 - 0.12), 1.35);
        } else if (opts.mode === 'desert') {
          // Sweeping wind-carved sand dune ripples (erg waves)
          const warp = fbm2D(nx * 0.6, nz * 0.6, 3) * 2.2;
          const wave = 0.5 + 0.5 * Math.sin(nx * 2.8 + nz * 1.1 + warp);
          const crest = Math.pow(wave, 1.45);
          const swell = fbm2D(nx * 0.45, nz * 0.45, 4);
          hNorm = crest * 0.48 + swell * 0.52;
        } else if (opts.mode === 'coastal') {
          const ridge = ridgedFbm2D(nx * 0.85, nz * 0.85, 4);
          const soft = fbm2D(nx * 0.5, nz * 0.5, 4);
          hNorm = ridge * 0.55 + soft * 0.45;
        } else {
          // Soft organic rolling parkland hills
          const soft = fbm2D(nx * 0.65, nz * 0.65, 4);
          const detail = fbm2D(nx * 1.8, nz * 1.8, 2);
          hNorm = Math.pow(soft, 1.25) * 0.85 + detail * 0.15;
        }

        const arcFade = fullLoop ? 1 : Math.sin(tA * Math.PI);
        const y = -0.22 + hNorm * envelope * arcFade * opts.maxHeight;

        const vIdx = (ir * (segA + 1) + ia) * 3;
        positions[vIdx] = wx;
        positions[vIdx + 1] = y;
        positions[vIdx + 2] = wz;
      }
    }

    for (let ir = 0; ir < segR; ir++) {
      for (let ia = 0; ia < segA; ia++) {
        const a = ir * (segA + 1) + ia;
        const b = a + 1;
        const c = (ir + 1) * (segA + 1) + ia;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    // Realistic altitude + slope-based vertex coloring (forest -> granite cliff -> snow; sunlit sand -> amber dune)
    const normals = geo.attributes.normal as THREE.BufferAttribute;
    const colTmp = new THREE.Color();
    const cLow = new THREE.Color();
    const cMid = new THREE.Color();
    const cHigh = new THREE.Color();
    const cCliff = new THREE.Color();

    if (opts.mode === 'alpine') {
      cLow.setHex(0x28422b);   // Deep pine forest
      cMid.setHex(0x4c5850);   // Alpine scrub & scree
      cCliff.setHex(0x5b6470); // Weathered granite rock
      cHigh.setHex(0xeef4fa);  // Sunlit snow peaks
    } else if (opts.mode === 'desert') {
      cLow.setHex(0xc8a474);   // Warm desert floor sand
      cMid.setHex(0xdcb884);   // Sunlit dune crest
      cCliff.setHex(0xa87c4b); // Shaded amber slip-face / sandstone
      cHigh.setHex(0xe9cba0);  // Bright wind-blown ridge
    } else if (opts.mode === 'coastal') {
      cLow.setHex(0x3a5234);   // Mediterranean scrub
      cMid.setHex(0x6e6a60);   // Coastal limestone
      cCliff.setHex(0x888175); // Sunlit cliff rock
      cHigh.setHex(0x9ca3af);  // High rocky ridge
    } else {
      cLow.setHex(0x2d4f28);   // Lush valley meadow
      cMid.setHex(0x3e6633);   // Sunlit rolling hills
      cCliff.setHex(0x274025); // Deep wooded slopes
      cHigh.setHex(0x4c733d);  // Highland pasture
    }

    for (let i = 0; i < vertCount; i++) {
      const y = positions[i * 3 + 1];
      const ny = normals.getY(i); // 1 = flat, 0 = vertical cliff
      const steepness = THREE.MathUtils.clamp(1.0 - ny, 0, 1);
      const hFrac = THREE.MathUtils.clamp(y / Math.max(1, opts.maxHeight * 0.72), 0, 1);

      colTmp.copy(cLow).lerp(cMid, THREE.MathUtils.smoothstep(hFrac, 0.08, 0.55));
      // Blend rocky cliff / amber slip-face on steeper slopes
      colTmp.lerp(cCliff, THREE.MathUtils.smoothstep(steepness, 0.14, 0.48) * 0.78);
      if (opts.mode === 'alpine') {
        // Snow clings to high ridges & flatter ledges, leaving sheer cliffs rocky
        const snowMask = THREE.MathUtils.smoothstep(hFrac, 0.52, 0.82) * (1.0 - THREE.MathUtils.smoothstep(steepness, 0.36, 0.62));
        colTmp.lerp(cHigh, snowMask);
      } else {
        colTmp.lerp(cHigh, THREE.MathUtils.smoothstep(hFrac, 0.65, 1.0) * 0.55);
      }

      colors[i * 3] = colTmp.r;
      colors[i * 3 + 1] = colTmp.g;
      colors[i * 3 + 2] = colTmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: opts.mode === 'desert' ? 0.92 : 0.90,
      metalness: 0.02,
      flatShading: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  };

  if (biome === 'street_harbor') {
    // Shimmering ocean / harbor basin along the seaward side + architectural glass skyline + coastal hillside behind
    const harborMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b3a66,
      roughness: 0.14,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const harborPlane = new THREE.Mesh(new THREE.RingGeometry(480, 1400, 56, 1, 0, Math.PI * 1.1), harborMat);
    harborPlane.rotation.x = -Math.PI / 2;
    harborPlane.position.y = -0.10;
    horizonGroup.add(harborPlane);

    const facadeTex = createSkyscraperFacadeTexture();
    const skyMat = new THREE.MeshStandardMaterial({
      map: facadeTex,
      roughness: 0.28,
      metalness: 0.55,
    });
    for (let b = 0; b < 44; b++) {
      const angle = (b / 44) * Math.PI * 2;
      const rad = 520 + (b % 5) * 44;
      const bw = 24 + (b % 4) * 10;
      const bd = 22 + ((b * 3) % 4) * 9;
      const bh = 55 + ((b * 17) % 130);
      const tower = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), skyMat);
      tower.position.set(Math.cos(angle) * rad, bh * 0.5 - 0.2, Math.sin(angle) * rad);
      tower.rotation.y = -angle;
      horizonGroup.add(tower);
    }

    // Coastal limestone cliffs / hillside rising behind the city (like Monaco's Mont Agel)
    horizonGroup.add(
      buildHorizonTerrainRing({
        innerR: 620,
        outerR: 1280,
        maxHeight: 175,
        freqScale: 0.0022,
        mode: 'coastal',
        seedOffset: 240,
        angleStart: Math.PI * 1.05,
        angleEnd: Math.PI * 2.05,
      })
    );
  } else if (biome === 'desert') {
    // Sweeping wind-carved sand dune ridges (inner erg waves + distant horizon dunes)
    horizonGroup.add(
      buildHorizonTerrainRing({
        innerR: 510,
        outerR: 980,
        maxHeight: 54,
        freqScale: 0.0024,
        mode: 'desert',
        seedOffset: 120,
      }),
      buildHorizonTerrainRing({
        innerR: 860,
        outerR: 1520,
        maxHeight: 92,
        freqScale: 0.0017,
        mode: 'desert',
        seedOffset: 780,
      })
    );
  } else if (biome === 'alpine') {
    // Continuous multi-layered alpine mountain ranges (forested foothills + towering snow-capped peaks)
    horizonGroup.add(
      buildHorizonTerrainRing({
        innerR: 520,
        outerR: 1020,
        maxHeight: 155,
        freqScale: 0.0023,
        mode: 'alpine',
        seedOffset: 310,
      }),
      buildHorizonTerrainRing({
        innerR: 880,
        outerR: 1580,
        maxHeight: 265,
        freqScale: 0.0016,
        mode: 'alpine',
        seedOffset: 940,
      })
    );
  } else {
    // European / Parkland continuous rolling green hills + distant ridge + observation tower
    horizonGroup.add(
      buildHorizonTerrainRing({
        innerR: 515,
        outerR: 1020,
        maxHeight: 62,
        freqScale: 0.0020,
        mode: 'hills',
        seedOffset: 430,
      }),
      buildHorizonTerrainRing({
        innerR: 900,
        outerR: 1540,
        maxHeight: 112,
        freqScale: 0.0014,
        mode: 'hills',
        seedOffset: 1120,
      })
    );

    const facadeTex = createSkyscraperFacadeTexture();
    const stadiumTowerMat = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.4, metalness: 0.35 });
    const obsAngle = sfAngle + 0.8;
    const obsBase = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 6.5, 68, 12), stadiumTowerMat);
    obsBase.position.set(Math.cos(obsAngle) * 510, 34, Math.sin(obsAngle) * 510);
    const obsDeck = new THREE.Mesh(new THREE.CylinderGeometry(16, 12, 8, 16), roofMat);
    obsDeck.position.set(Math.cos(obsAngle) * 510, 68, Math.sin(obsAngle) * 510);
    horizonGroup.add(obsBase, obsDeck);
  }
  scene.add(horizonGroup);

  const clustersPerTree = 5;
  const trunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.18, 0.34, 3.8, 8),
    new THREE.MeshStandardMaterial({ color: 0x543c2a, roughness: 0.95 }),
    treePositions.length
  );
  const foliageGeo = createOrganicFoliageGeometry();
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0 });
  const canopyInst = new THREE.InstancedMesh(foliageGeo, foliageMat, treePositions.length * clustersPerTree);
  trunkInst.castShadow = true;
  canopyInst.castShadow = true;
  canopyInst.receiveShadow = true;

  const leafPalette = [
    new THREE.Color(0x1f4b23),
    new THREE.Color(0x2a5e2b),
    new THREE.Color(0x346b2f),
    new THREE.Color(0x234f24),
    new THREE.Color(0x3f702d),
    new THREE.Color(0x1a3f1e),
  ];

  const boughOffsets = [
    { x: 0.0, y: 5.5, z: 0.0, sx: 2.35, sy: 2.05, sz: 2.35 },
    { x: 1.35, y: 4.4, z: 0.75, sx: 1.75, sy: 1.45, sz: 1.75 },
    { x: -1.3, y: 4.5, z: 0.85, sx: 1.68, sy: 1.5, sz: 1.72 },
    { x: 0.6, y: 4.3, z: -1.35, sx: 1.8, sy: 1.48, sz: 1.7 },
    { x: -0.95, y: 4.7, z: -1.1, sx: 1.65, sy: 1.45, sz: 1.65 },
  ];

  let cIdx = 0;
  treePositions.forEach((tp, idx) => {
    dummy.position.set(tp.x, tp.y + 1.85 * tp.scale, tp.z);
    dummy.rotation.set(0.03 * Math.sin(idx), tp.rotY, 0.03 * Math.cos(idx));
    dummy.scale.setScalar(tp.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    const cosR = Math.cos(tp.rotY);
    const sinR = Math.sin(tp.rotY);
    for (let b = 0; b < clustersPerTree; b++) {
      const bo = boughOffsets[b];
      const rx = bo.x * cosR - bo.z * sinR;
      const rz = bo.x * sinR + bo.z * cosR;
      dummy.position.set(tp.x + rx * tp.scale, tp.y + bo.y * tp.scale, tp.z + rz * tp.scale);
      dummy.rotation.set(b * 0.7, tp.rotY + b * 1.2, b * 0.4);
      dummy.scale.set(bo.sx * tp.scale, bo.sy * tp.scale, bo.sz * tp.scale);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(cIdx, dummy.matrix);
      canopyInst.setColorAt(cIdx, leafPalette[(idx + b) % leafPalette.length]);
      cIdx++;
    }
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  scene.add(trunkInst, canopyInst);

  // 7. Realistic Volumetric-Style Cumulus Cloud Banks (Multi-Puff FBM Sprites) + High-Altitude Cirrus Layer
  const cirrus = createCirrusSkyLayer();
  scene.add(cirrus.mesh);

  const cloudTex = createCloudPuffTexture();
  const cloudFormations: Array<{ group: THREE.Group; speed: number; baseSprites: THREE.Sprite[]; topSprites: THREE.Sprite[] }> = [];

  for (let c = 0; c < 26; c++) {
    const cg = new THREE.Group();
    const baseSprites: THREE.Sprite[] = [];
    const topSprites: THREE.Sprite[] = [];

    const angle = (c / 26) * Math.PI * 2 + (c % 3) * 0.14;
    const dist = 240 + (c % 5) * 155;
    const altitude = 155 + (c % 4) * 28;
    cg.position.set(Math.cos(angle) * dist, altitude, Math.sin(angle) * dist);

    const cloudScale = 0.85 + (c % 4) * 0.25;
    // 4 cool-shaded flat-bottom base puffs
    for (let b = 0; b < 4; b++) {
      const mat = new THREE.SpriteMaterial({
        map: cloudTex,
        color: 0xb7c6d8,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        fog: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.set((b - 1.5) * 26 * cloudScale, -6 * cloudScale, (b % 2 - 0.5) * 14 * cloudScale);
      sp.scale.set(82 * cloudScale, 36 * cloudScale, 1);
      cg.add(sp);
      baseSprites.push(sp);
    }

    // 6 bright sunlit billowy crown puffs
    for (let t = 0; t < 6; t++) {
      const mat = new THREE.SpriteMaterial({
        map: cloudTex,
        color: 0xfffef8,
        transparent: true,
        opacity: 0.90,
        depthWrite: false,
        fog: false,
      });
      const sp = new THREE.Sprite(mat);
      const px = (t - 2.5) * 18 * cloudScale + Math.sin(t * 2.1 + c) * 6;
      const py = (8 + Math.sin((t / 5) * Math.PI) * 16) * cloudScale;
      const pz = Math.cos(t * 1.7 + c) * 12 * cloudScale;
      const puffW = (54 + Math.sin((t / 5) * Math.PI) * 26) * cloudScale;
      const puffH = (38 + Math.sin((t / 5) * Math.PI) * 18) * cloudScale;
      sp.position.set(px, py, pz);
      sp.scale.set(puffW, puffH, 1);
      cg.add(sp);
      topSprites.push(sp);
    }

    scene.add(cg);
    cloudFormations.push({
      group: cg,
      speed: 0.45 + (c % 4) * 0.18,
      baseSprites,
      topSprites,
    });
  }

  // Track Realism Pack: 150m / 100m / 50m brake boards, stacked corner tire walls & sponsor banners
  const segLengths = new Float32Array(TRACK_SAMPLES);
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    segLengths[i] = pts[i].pos.distanceTo(pts[(i + 1) % TRACK_SAMPLES].pos) || 1;
  }
  const stepBackMeters = (startIdx: number, meters: number): number => {
    let acc = 0;
    let idx = startIdx;
    for (let guard = 0; guard < 180 && acc < meters; guard++) {
      idx = (idx - 1 + TRACK_SAMPLES) % TRACK_SAMPLES;
      acc += segLengths[idx];
    }
    return idx;
  };

  // Detect sharp corner peaks for braking markers and stacked tire walls
  const cornerPeaks: { idx: number; side: number; curv: number }[] = [];
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const absC = Math.abs(pts[i].curvature);
    if (absC < 0.0085) continue;
    let isPeak = true;
    for (let o = -18; o <= 18; o++) {
      if (o === 0) continue;
      if (Math.abs(pts[(i + o + TRACK_SAMPLES) % TRACK_SAMPLES].curvature) > absC) {
        isPeak = false;
        break;
      }
    }
    if (isPeak && !cornerPeaks.some((pk) => {
      const d = Math.abs(pk.idx - i);
      return Math.min(d, TRACK_SAMPLES - d) < 42;
    })) {
      cornerPeaks.push({ idx: i, side: pts[i].curvature > 0 ? -1 : 1, curv: absC });
    }
  }

  const brakeBoardMats: Record<150 | 100 | 50, THREE.MeshStandardMaterial> = {
    150: new THREE.MeshStandardMaterial({ map: createBrakeMarkerTexture(150), roughness: 0.58, metalness: 0.08 }),
    100: new THREE.MeshStandardMaterial({ map: createBrakeMarkerTexture(100), roughness: 0.58, metalness: 0.08 }),
    50: new THREE.MeshStandardMaterial({ map: createBrakeMarkerTexture(50), roughness: 0.58, metalness: 0.08 }),
  };
  const boardBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.35 });
  const boardGeo = new THREE.BoxGeometry(1.55, 1.15, 0.08);
  const boardMats = [boardBackMat, boardBackMat, boardBackMat, boardBackMat, brakeBoardMats[100], boardBackMat];
  const postGeo = new THREE.CylinderGeometry(0.05, 0.055, 1.75, 6);

  for (const pk of cornerPeaks) {
    // Place 150 / 100 / 50 boards on the outside of the upcoming turn
    const outerSide = pk.side;
    for (const distM of [150, 100, 50] as const) {
      const bIdx = stepBackMeters(pk.idx, distM);
      if (circuit.isInsideRepairOpening(bIdx, outerSide)) continue;
      const bp = pts[bIdx];
      const pos = bp.pos.clone().addScaledVector(bp.normal, outerSide * 12.25);
      if (!isClearOfTrack(pos.x, pos.z, 11.2)) continue;
      const boardGroup = new THREE.Group();
      boardGroup.position.set(pos.x, 0, pos.z);
      // Face oncoming traffic (opposite of track tangent), slightly angled inward
      const faceYaw = Math.atan2(-bp.tangent.x, -bp.tangent.z) - outerSide * 0.14;
      boardGroup.rotation.y = faceYaw;

      const mats = boardMats.slice();
      mats[4] = brakeBoardMats[distM];
      const panel = new THREE.Mesh(boardGeo, mats);
      panel.position.y = 1.68;
      panel.castShadow = true;
      boardGroup.add(panel);

      const postL = new THREE.Mesh(postGeo, steelMat);
      postL.position.set(-0.56, 0.88, 0);
      const postR = new THREE.Mesh(postGeo, steelMat);
      postR.position.set(0.56, 0.88, 0);
      boardGroup.add(postL, postR);
      scene.add(boardGroup);
    }
  }

  // Stacked rubber tire walls cleanly tucked outside barriers on sharp corner exits
  const tireStackGeo = new THREE.TorusGeometry(0.36, 0.15, 7, 14);
  tireStackGeo.rotateX(Math.PI / 2);
  const tireStackMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.90, metalness: 0.04 });
  const tireMatrices: THREE.Matrix4[] = [];
  const tireColors: THREE.Color[] = [];
  const tirePalette = [new THREE.Color(0xdc2626), new THREE.Color(0xf1f5f9), new THREE.Color(0x18181b)];
  const tDummy = new THREE.Object3D();

  for (const pk of cornerPeaks) {
    const outerSide = pk.side;
    for (let offset = -12; offset <= 16; offset += 2) {
      const sIdx = (pk.idx + offset + TRACK_SAMPLES) % TRACK_SAMPLES;
      if (circuit.isInsideRepairOpening(sIdx, outerSide)) continue;
      const tp = pts[sIdx];
      const pos = tp.pos.clone().addScaledVector(tp.normal, outerSide * 12.18);
      if (!isClearOfTrack(pos.x, pos.z, 11.4)) continue;
      const stackColor = tirePalette[Math.floor((offset + 12) / 4) % tirePalette.length];
      for (let h = 0; h < 3; h++) {
        tDummy.position.set(pos.x, 0.16 + h * 0.30, pos.z);
        tDummy.rotation.set(0, Math.sin(sIdx * 1.7 + h) * 0.25, 0);
        tDummy.scale.set(1, 1, 1);
        tDummy.updateMatrix();
        tireMatrices.push(tDummy.matrix.clone());
        tireColors.push(stackColor);
      }
    }
  }
  if (tireMatrices.length > 0) {
    const tireWallInst = new THREE.InstancedMesh(tireStackGeo, tireStackMat, tireMatrices.length);
    for (let i = 0; i < tireMatrices.length; i++) {
      tireWallInst.setMatrixAt(i, tireMatrices[i]);
      tireWallInst.setColorAt(i, tireColors[i]);
    }
    tireWallInst.castShadow = true;
    tireWallInst.receiveShadow = true;
    if (tireWallInst.instanceColor) tireWallInst.instanceColor.needsUpdate = true;
    scene.add(tireWallInst);
  }

  // Trackside sponsor wall banners mounted cleanly along straight barrier faces
  const sponsorDefs = [
    { brand: 'APEX GP', sub: 'WORLD CHAMPIONSHIP', bg: '#0f172a', accent: '#ef4444', fg: '#f8fafc' },
    { brand: 'VELOCE', sub: 'MOTORSPORT FUEL', bg: '#1e293b', accent: '#f59e0b', fg: '#fef3c7' },
    { brand: 'AERO·X', sub: 'CARBON SYSTEMS', bg: '#0b192c', accent: '#38bdf8', fg: '#e0f2fe' },
    { brand: 'CHRONO', sub: 'OFFICIAL TIMING', bg: '#111827', accent: '#22c55e', fg: '#f0fdf4' },
    { brand: 'TORQUE', sub: 'POWERTRAIN TECH', bg: '#1f2937', accent: '#fb7185', fg: '#fff1f2' },
  ];
  const sponsorMats = sponsorDefs.map(
    (s) =>
      new THREE.MeshStandardMaterial({
        map: createSponsorBannerTexture(s.brand, s.sub, s.bg, s.accent, s.fg),
        roughness: 0.48,
        metalness: 0.08,
      })
  );
  const bannerGeo = new THREE.PlaneGeometry(7.2, 1.55);
  let bannerIdx = 0;
  for (let i = 0; i < TRACK_SAMPLES; i += 28) {
    if (Math.abs(pts[i].curvature) > 0.0042) continue;
    for (const side of [1, -1] as const) {
      if (circuit.isInsideRepairOpening(i, side)) continue;
      if ((i + (side > 0 ? 14 : 0)) % 56 !== 0) continue;
      const bp = pts[i];
      const pos = bp.pos.clone().addScaledVector(bp.normal, side * 11.24);
      const banner = new THREE.Mesh(bannerGeo, sponsorMats[bannerIdx % sponsorMats.length]);
      banner.position.set(pos.x, 1.25, pos.z);
      banner.rotation.y = Math.atan2(-bp.normal.x * side, -bp.normal.z * side);
      scene.add(banner);
      bannerIdx++;
    }
  }

  function update(timeSec: number, playerPos: THREE.Vector3, nightMode: boolean, cloudCover = 0): void {
    // Update FK articulated spectators & marshals
    for (let i = 0; i < activePeople; i++) {
      const sp = personSlots[i];
      const sc = sp.scale;
      const dx = playerPos.x - sp.x;
      const dz = playerPos.z - sp.z;
      const distSq = dx * dx + dz * dz;
      const nearCar = distSq < 4600;
      const sway = Math.sin(timeSec * (nearCar ? 5.6 : 1.9) + sp.phase);
      const lean = sp.seated ? (nearCar ? 0.11 + sway * 0.07 : 0.04 + sway * 0.025) : sway * 0.025;

      // Hip pivot at seat level (seated) or waist level 0.78m (standing marshal)
      const hipY = sp.y + (sp.seated ? 0.08 : 0.78) * sc;

      qRotY.setFromAxisAngle(yAxis, sp.rotY);
      qLean.setFromAxisAngle(xAxis, lean);
      qTorso.multiplyQuaternions(qRotY, qLean);

      // 1. Waist-pivoted Torso
      dummy.position.set(sp.x, hipY, sp.z);
      dummy.quaternion.copy(qTorso);
      dummy.scale.set(1.20 * sc, sc, 0.72 * sc);
      dummy.updateMatrix();
      torsoInst.setMatrixAt(i, dummy.matrix);

      // 2. Neck attached directly to top of leaning torso
      tmpVec.set(0, 0.45 * sc, 0).applyQuaternion(qTorso);
      dummy.position.set(sp.x + tmpVec.x, hipY + tmpVec.y, sp.z + tmpVec.z);
      dummy.quaternion.copy(qTorso);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      neckInst.setMatrixAt(i, dummy.matrix);

      // 3. Head tracks passing race car smoothly within natural neck angle
      const targetAngle = Math.atan2(dx, dz);
      let relYaw = targetAngle - sp.rotY;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      const headYaw = nearCar ? THREE.MathUtils.clamp(relYaw, -0.65, 0.65) : sway * 0.08;

      tmpVec.set(0, 0.575 * sc, 0.01 * sc).applyQuaternion(qTorso);
      dummy.position.set(sp.x + tmpVec.x, hipY + tmpVec.y, sp.z + tmpVec.z);
      dummy.rotation.set(lean * 0.5, sp.rotY + headYaw, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);

      // 4. Hair / Baseball Cap + Visor Brim (hidden if no cap)
      dummy.position.set(sp.x + tmpVec.x, hipY + tmpVec.y + 0.01 * sc, sp.z + tmpVec.z);
      dummy.rotation.set(lean * 0.5 - 0.08, sp.rotY + headYaw, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      hairInst.setMatrixAt(i, dummy.matrix);

      if (sp.hasCap) {
        dummy.scale.set(sc, sc, sc);
      } else {
        dummy.scale.set(0.0001, 0.0001, 0.0001);
      }
      dummy.updateMatrix();
      brimInst.setMatrixAt(i, dummy.matrix);

      // 5. Left & Right Arms pivoted strictly from Shoulder Sockets
      const cheering = nearCar && (i % 3 !== 0); // ~67% raise arms cheering, others lean & watch
      const lShoulderLocal = new THREE.Vector3(-0.205 * sc, 0.405 * sc, 0);
      const rShoulderLocal = new THREE.Vector3(0.205 * sc, 0.405 * sc, 0);

      lShoulderLocal.applyQuaternion(qTorso);
      rShoulderLocal.applyQuaternion(qTorso);

      // Left arm (negative X pitch raises forward & up in local space)
      dummy.position.set(sp.x + lShoulderLocal.x, hipY + lShoulderLocal.y, sp.z + lShoulderLocal.z);
      const lPitch = cheering ? -2.35 + sway * 0.35 : sp.seated ? -0.32 : 0.08;
      const lRoll = cheering ? -0.22 : -0.10;
      dummy.rotation.set(lPitch + lean * 0.5, sp.rotY, lRoll);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      leftArmInst.setMatrixAt(i, dummy.matrix);

      // Right arm
      dummy.position.set(sp.x + rShoulderLocal.x, hipY + rShoulderLocal.y, sp.z + rShoulderLocal.z);
      const rPitch = cheering ? -2.25 - sway * 0.35 : sp.seated ? -0.35 : 0.08;
      const rRoll = cheering ? 0.22 : 0.10;
      dummy.rotation.set(rPitch + lean * 0.5, sp.rotY, rRoll);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      rightArmInst.setMatrixAt(i, dummy.matrix);
    }

    torsoInst.instanceMatrix.needsUpdate = true;
    neckInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    hairInst.instanceMatrix.needsUpdate = true;
    brimInst.instanceMatrix.needsUpdate = true;
    leftArmInst.instanceMatrix.needsUpdate = true;
    rightArmInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < flags.length; i++) {
      flags[i].rotation.y = Math.sin(timeSec * 4.5 + i) * 0.35;
    }

    // Cirrus sky wisps + cumulus clouds (hidden on crystal-clear sunny days, fade in with cloudCover)
    cirrus.uniforms.uTime.value = timeSec;
    cirrus.uniforms.uOpacity.value = nightMode ? 0.06 * cloudCover : 0.38 * cloudCover;

    const showClouds = cloudCover > 0.08;
    const topTint = nightMode ? 0x1e293b : 0xfffef8;
    const baseTint = nightMode ? 0x0f172a : 0xb7c6d8;
    for (const cf of cloudFormations) {
      cf.group.visible = showClouds;
      if (!showClouds) continue;
      cf.group.position.x += cf.speed * 0.016;
      if (cf.group.position.x > 1050) cf.group.position.x = -1050;
      for (const sp of cf.topSprites) {
        sp.material.color.setHex(topTint);
        sp.material.opacity = (nightMode ? 0.35 : 0.85) * cloudCover;
      }
      for (const sp of cf.baseSprites) {
        sp.material.color.setHex(baseTint);
        sp.material.opacity = (nightMode ? 0.30 : 0.72) * cloudCover;
      }
    }

    const targetIntensity = nightMode ? 185 : 0;
    for (const fl of floodLights) {
      fl.intensity = targetIntensity;
    }
    lampHeadMat.color.setHex(nightMode ? 0xfffff2 : 0x94a3b8);
    for (const h of lampHalos) {
      h.visible = nightMode;
    }
  }

  function setCrowdDensity(density: number): void {
    activePeople = Math.floor(maxPeople * THREE.MathUtils.clamp(density, 0.1, 1.0));
    allPersonMeshes.forEach((m) => {
      m.count = activePeople;
    });
  }

  function setSnowiness(snowiness: number): void {
    const show = snowiness > 0.05;
    for (let i = 0; i < roofSnowCaps.length; i++) {
      roofSnowCaps[i].visible = show;
    }
  }

  return { update, setCrowdDensity, setSnowiness };
}
