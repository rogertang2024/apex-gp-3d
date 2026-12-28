import * as THREE from 'three';
import { createFireFlipbookTexture, createSmokeFlipbookTexture, createSoftPuffTexture } from '../utils/textures';

interface PuffParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
}

interface PebbleParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  scale: number;
  life: number;
}

interface DebrisPartState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  scale: number;
  life: number;
  partType: number; // 0 = wing endplate, 1 = curved aero flap, 2 = jagged bodywork shard, 3 = suspension strut
  localIdx: number;
}

function createWingEndplateGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.15, -0.06);
  s.lineTo(0.16, -0.075);
  s.lineTo(0.14, 0.085);
  s.quadraticCurveTo(0.02, 0.115, -0.10, 0.055);
  s.lineTo(-0.17, -0.01);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

function createAeroFlapGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.20, -0.018);
  s.quadraticCurveTo(0.0, 0.042, 0.21, 0.006);
  s.lineTo(0.20, -0.026);
  s.quadraticCurveTo(0.0, 0.012, -0.19, -0.042);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.095,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 1,
  });
  geo.center();
  geo.rotateX(Math.PI / 2);
  return geo;
}

function createBodyShardGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.13, -0.07);
  s.lineTo(0.08, -0.09);
  s.lineTo(0.15, 0.01);
  s.lineTo(0.04, 0.095);
  s.lineTo(-0.07, 0.065);
  s.lineTo(-0.11, 0.005);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: false,
  });
  geo.center();
  geo.rotateX(Math.PI / 2);
  return geo;
}

function createSuspensionStrutGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.012, 0.016, 0.42, 6);
  geo.rotateZ(Math.PI / 2);
  return geo;
}

export class ParticleSystem {
  private puffs: PuffParticle[] = [];
  private maxPuffs = 360;
  private puffPositions: Float32Array;
  private puffColors: Float32Array;
  private puffFrames: Float32Array;
  private puffRots: Float32Array;
  private puffSizes: Float32Array;
  private puffGeo: THREE.BufferGeometry;
  private puffPoints: THREE.Points;
  private nextPuffIdx = 0;

  private pebbles: PebbleParticle[] = [];
  private maxPebbles = 140;
  private pebbleInst: THREE.InstancedMesh;
  private nextPebbleIdx = 0;

  private sparks: PebbleParticle[] = [];
  private maxSparks = 220;
  private sparkInst: THREE.InstancedMesh;
  private nextSparkIdx = 0;

  private debris: DebrisPartState[] = [];
  private debrisPerType = 28;
  private debrisInsts: THREE.InstancedMesh[] = [];
  private nextDebrisIdx = [0, 0, 0, 0];
  private tmpColor = new THREE.Color();

  private fires: PuffParticle[] = [];
  private maxFires = 180;
  private firePositions: Float32Array;
  private fireColors: Float32Array;
  private fireFrames: Float32Array;
  private fireRots: Float32Array;
  private fireSizes: Float32Array;
  private fireGeo: THREE.BufferGeometry;
  private firePoints: THREE.Points;
  private nextFireIdx = 0;

  private nitros: PuffParticle[] = [];
  private maxNitros = 110;
  private nitroPositions: Float32Array;
  private nitroColors: Float32Array;
  private nitroGeo: THREE.BufferGeometry;
  private nitroPoints: THREE.Points;
  private nextNitroIdx = 0;

  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // 1. Animated 4x4 flipbook billowing smoke / dust / spray (organic curling wisps, zero flat circles)
    this.puffPositions = new Float32Array(this.maxPuffs * 3);
    this.puffColors = new Float32Array(this.maxPuffs * 3);
    this.puffFrames = new Float32Array(this.maxPuffs);
    this.puffRots = new Float32Array(this.maxPuffs);
    this.puffSizes = new Float32Array(this.maxPuffs);

    for (let i = 0; i < this.maxPuffs; i++) {
      this.puffPositions[i * 3 + 1] = -999;
      this.puffSizes[i] = 1.8;
      this.puffs.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, r: 1, g: 1, b: 1 });
    }

    this.puffGeo = new THREE.BufferGeometry();
    this.puffGeo.setAttribute('position', new THREE.BufferAttribute(this.puffPositions, 3));
    this.puffGeo.setAttribute('color', new THREE.BufferAttribute(this.puffColors, 3));
    this.puffGeo.setAttribute('aFrame', new THREE.BufferAttribute(this.puffFrames, 1));
    this.puffGeo.setAttribute('aRot', new THREE.BufferAttribute(this.puffRots, 1));
    this.puffGeo.setAttribute('aSize', new THREE.BufferAttribute(this.puffSizes, 1));

    const puffMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: createSmokeFlipbookTexture() },
        uOpacity: { value: 0.72 },
      },
      vertexShader: `
        attribute vec3 color;
        attribute float aFrame;
        attribute float aRot;
        attribute float aSize;
        varying vec3 vColor;
        varying float vFrame;
        varying float vRot;
        void main() {
          vColor = color;
          vFrame = aFrame;
          vRot = aRot;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (340.0 / max(1.0, -mvPos.z)), 2.0, 220.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vFrame;
        varying float vRot;
        vec4 sampleFlipbook(float idx, vec2 localUv) {
          float f = mod(floor(idx), 16.0);
          float col = mod(f, 4.0);
          float row = floor(f / 4.0);
          vec2 uv = (vec2(col, row) + clamp(localUv, 0.02, 0.98)) * 0.25;
          return texture2D(uMap, uv);
        }
        void main() {
          vec2 centered = gl_PointCoord - 0.5;
          float c = cos(vRot);
          float s = sin(vRot);
          vec2 rotUv = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + 0.5;
          float f0 = floor(vFrame);
          float blend = fract(vFrame);
          vec4 t0 = sampleFlipbook(f0, rotUv);
          vec4 t1 = sampleFlipbook(f0 + 1.0, rotUv);
          vec4 tex = mix(t0, t1, blend);
          float alpha = tex.a * uOpacity;
          if (alpha < 0.015) discard;
          gl_FragColor = vec4(tex.rgb * vColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.puffPoints = new THREE.Points(this.puffGeo, puffMat);
    this.puffPoints.frustumCulled = false;
    scene.add(this.puffPoints);

    // 2. Ballistic 3D rounded gravel/mud pebbles kicked up by tires off-track
    const pebbleGeo = new THREE.DodecahedronGeometry(0.055, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0x8a7456,
      roughness: 0.92,
      metalness: 0.0,
    });
    this.pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, this.maxPebbles);
    this.pebbleInst.name = 'gravel-pebbles';
    this.pebbleInst.frustumCulled = false;
    for (let i = 0; i < this.maxPebbles; i++) {
      this.pebbles.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, scale: 0, life: 0 });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.pebbleInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.pebbleInst.instanceMatrix.needsUpdate = true;
    scene.add(this.pebbleInst);

    // 3. Additive titanium skid-block floor sparks
    const sparkGeo = new THREE.BoxGeometry(0.035, 0.035, 0.28);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, this.maxSparks);
    this.sparkInst.name = 'floor-sparks';
    this.sparkInst.frustumCulled = false;
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, scale: 0, life: 0 });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    scene.add(this.sparkInst);

    // 4. Multi-part sculpted F1 crash debris (wing endplates, curved aero flaps, jagged bodywork shards, suspension struts)
    // Base material color MUST stay white (0xffffff) so per-instance car livery colors multiply cleanly.
    const paintedAeroMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.14,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
    });
    const carbonStrutMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.52,
      metalness: 0.22,
    });
    const debrisDefs: Array<{ name: string; geo: THREE.BufferGeometry; mat: THREE.Material }> = [
      { name: 'debris-endplate', geo: createWingEndplateGeometry(), mat: paintedAeroMat },
      { name: 'debris-flap', geo: createAeroFlapGeometry(), mat: paintedAeroMat },
      { name: 'debris-shard', geo: createBodyShardGeometry(), mat: paintedAeroMat },
      { name: 'debris-strut', geo: createSuspensionStrutGeometry(), mat: carbonStrutMat },
    ];
    for (let t = 0; t < debrisDefs.length; t++) {
      const def = debrisDefs[t];
      const inst = new THREE.InstancedMesh(def.geo, def.mat, this.debrisPerType);
      inst.name = def.name;
      inst.frustumCulled = false;
      this.tmpColor.set(t === 3 ? 0x262b35 : 0xdc2626);
      for (let i = 0; i < this.debrisPerType; i++) {
        this.debris.push({
          x: 0,
          y: -999,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          rx: 0,
          ry: 0,
          rz: 0,
          avx: 0,
          avy: 0,
          avz: 0,
          scale: 0,
          life: 0,
          partType: t,
          localIdx: i,
        });
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
        inst.setColorAt(i, this.tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.debrisInsts.push(inst);
      scene.add(inst);
    }

    // 5. Animated 4x4 flipbook additive engine-fire flames (curling yellow -> orange -> crimson)
    this.firePositions = new Float32Array(this.maxFires * 3);
    this.fireColors = new Float32Array(this.maxFires * 3);
    this.fireFrames = new Float32Array(this.maxFires);
    this.fireRots = new Float32Array(this.maxFires);
    this.fireSizes = new Float32Array(this.maxFires);
    for (let i = 0; i < this.maxFires; i++) {
      this.firePositions[i * 3 + 1] = -999;
      this.fireSizes[i] = 1.65;
      this.fires.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4, r: 1, g: 0.6, b: 0.1 });
    }
    this.fireGeo = new THREE.BufferGeometry();
    this.fireGeo.setAttribute('position', new THREE.BufferAttribute(this.firePositions, 3));
    this.fireGeo.setAttribute('color', new THREE.BufferAttribute(this.fireColors, 3));
    this.fireGeo.setAttribute('aFrame', new THREE.BufferAttribute(this.fireFrames, 1));
    this.fireGeo.setAttribute('aRot', new THREE.BufferAttribute(this.fireRots, 1));
    this.fireGeo.setAttribute('aSize', new THREE.BufferAttribute(this.fireSizes, 1));
    const fireMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: createFireFlipbookTexture() },
        uOpacity: { value: 0.96 },
      },
      vertexShader: `
        attribute vec3 color;
        attribute float aFrame;
        attribute float aRot;
        attribute float aSize;
        varying vec3 vColor;
        varying float vFrame;
        varying float vRot;
        void main() {
          vColor = color;
          vFrame = aFrame;
          vRot = aRot;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (360.0 / max(1.0, -mvPos.z)), 2.0, 220.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vFrame;
        varying float vRot;
        vec4 sampleFlipbook(float idx, vec2 localUv) {
          float f = mod(floor(idx), 16.0);
          float col = mod(f, 4.0);
          float row = floor(f / 4.0);
          vec2 uv = (vec2(col, row) + clamp(localUv, 0.02, 0.98)) * 0.25;
          return texture2D(uMap, uv);
        }
        void main() {
          vec2 centered = gl_PointCoord - 0.5;
          float c = cos(vRot);
          float s = sin(vRot);
          vec2 rotUv = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + 0.5;
          float f0 = floor(vFrame);
          float blend = fract(vFrame);
          vec4 t0 = sampleFlipbook(f0, rotUv);
          vec4 t1 = sampleFlipbook(f0 + 1.0, rotUv);
          vec4 tex = mix(t0, t1, blend);
          float alpha = tex.a * uOpacity;
          if (alpha < 0.015) discard;
          gl_FragColor = vec4(tex.rgb * vColor * 1.25, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.firePoints = new THREE.Points(this.fireGeo, fireMat);
    this.firePoints.name = 'engine-fire';
    this.firePoints.frustumCulled = false;
    scene.add(this.firePoints);

    // 6. Electric-blue/cyan additive nitro boost jet (distinct from orange engine fire)
    this.nitroPositions = new Float32Array(this.maxNitros * 3);
    this.nitroColors = new Float32Array(this.maxNitros * 3);
    for (let i = 0; i < this.maxNitros; i++) {
      this.nitroPositions[i * 3 + 1] = -999;
      this.nitros.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.16, r: 0.15, g: 0.85, b: 1.0 });
    }
    this.nitroGeo = new THREE.BufferGeometry();
    this.nitroGeo.setAttribute('position', new THREE.BufferAttribute(this.nitroPositions, 3));
    this.nitroGeo.setAttribute('color', new THREE.BufferAttribute(this.nitroColors, 3));
    const nitroMat = new THREE.PointsMaterial({
      size: 1.15,
      map: createSoftPuffTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      alphaTest: 0.01,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.nitroPoints = new THREE.Points(this.nitroGeo, nitroMat);
    this.nitroPoints.name = 'nitro-boost-jet';
    this.nitroPoints.frustumCulled = false;
    scene.add(this.nitroPoints);
  }

  public emit(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    kind: 'smoke' | 'gravel' | 'spray' | 'spark' | 'debris' | 'damage_smoke' | 'fire' | 'nitro',
    count = 2,
    palette?: (string | number)[]
  ): void {
    if (kind === 'nitro') {
      for (let i = 0; i < count; i++) {
        const idx = this.nextNitroIdx;
        this.nextNitroIdx = (this.nextNitroIdx + 1) % this.maxNitros;
        const n = this.nitros[idx];
        n.x = pos.x + (Math.random() - 0.5) * 0.14;
        n.y = pos.y + (Math.random() - 0.5) * 0.09;
        n.z = pos.z + (Math.random() - 0.5) * 0.14;
        n.vx = vel.x + (Math.random() - 0.5) * 0.9;
        n.vy = vel.y + (Math.random() - 0.5) * 0.4;
        n.vz = vel.z + (Math.random() - 0.5) * 0.9;
        n.maxLife = 0.11 + Math.random() * 0.09;
        n.life = n.maxLife;
        // Core flashes white-cyan -> outer stream electric blue
        const core = Math.random();
        n.r = 0.25 + core * 0.55;
        n.g = 0.78 + core * 0.22;
        n.b = 1.0;
      }
      return;
    }
    if (kind === 'fire') {
      for (let i = 0; i < count; i++) {
        const idx = this.nextFireIdx;
        this.nextFireIdx = (this.nextFireIdx + 1) % this.maxFires;
        const f = this.fires[idx];
        f.x = pos.x + (Math.random() - 0.5) * 0.34;
        f.y = pos.y + 0.06 + Math.random() * 0.14;
        f.z = pos.z + (Math.random() - 0.5) * 0.38;
        // Inherit more car speed so the fire plume hugs the burning car smoothly in top view too
        f.vx = vel.x * 0.58 + (Math.random() - 0.5) * 1.35;
        f.vy = 1.45 + Math.random() * 1.65;
        f.vz = vel.z * 0.58 + (Math.random() - 0.5) * 1.35;
        f.maxLife = 0.26 + Math.random() * 0.20;
        f.life = f.maxLife;
        // Randomize hot yellow-orange core color
        const heat = Math.random();
        f.r = 1.0;
        f.g = 0.45 + heat * 0.48;
        f.b = 0.06 + heat * 0.20;
      }
      return;
    }
    if (kind === 'debris') {
      const colors =
        palette && palette.length > 0 ? palette : ['#d1d5db', '#9ca3af', '#242933'];
      for (let i = 0; i < count; i++) {
        // Weighted mix: mostly painted wing/body parts & occasional carbon wishbone strut
        const r = Math.random();
        const partType = r < 0.24 ? 0 : r < 0.50 ? 1 : r < 0.80 ? 2 : 3;
        const localIdx = this.nextDebrisIdx[partType];
        this.nextDebrisIdx[partType] = (localIdx + 1) % this.debrisPerType;
        const db = this.debris[partType * this.debrisPerType + localIdx];
        db.x = pos.x + (Math.random() - 0.5) * 0.72;
        db.y = Math.max(0.14, pos.y + 0.12 + Math.random() * 0.30);
        db.z = pos.z + (Math.random() - 0.5) * 0.72;
        db.vx = vel.x * 0.32 + (Math.random() - 0.5) * 7.8;
        db.vy = 2.4 + Math.random() * 4.8;
        db.vz = vel.z * 0.32 + (Math.random() - 0.5) * 7.8;
        db.rx = Math.random() * Math.PI * 2;
        db.ry = Math.random() * Math.PI * 2;
        db.rz = Math.random() * Math.PI * 2;
        db.avx = (Math.random() - 0.5) * 18.0;
        db.avy = (Math.random() - 0.5) * 16.0;
        db.avz = (Math.random() - 0.5) * 18.0;
        db.scale = 0.68 + Math.random() * 0.62;
        db.life = 1.25 + Math.random() * 0.75;

        const inst = this.debrisInsts[partType];
        if (partType === 3) {
          // Carbon/titanium suspension wishbone rod
          this.tmpColor.set(Math.random() < 0.3 ? 0x525866 : 0x22262f);
        } else {
          // Painted livery panels & occasional dark carbon backing shard
          const picked = colors[Math.floor(Math.random() * colors.length)];
          this.tmpColor.set(picked);
        }
        inst.setColorAt(localIdx, this.tmpColor);
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
      return;
    }
    if (kind === 'spark') {
      for (let i = 0; i < count; i++) {
        const idx = this.nextSparkIdx;
        this.nextSparkIdx = (this.nextSparkIdx + 1) % this.maxSparks;
        const sp = this.sparks[idx];
        sp.x = pos.x + (Math.random() - 0.5) * 0.6;
        sp.y = pos.y + 0.05;
        sp.z = pos.z + (Math.random() - 0.5) * 0.6;
        sp.vx = -vel.x * 0.25 + (Math.random() - 0.5) * 4.5;
        sp.vy = 0.8 + Math.random() * 2.2;
        sp.vz = -vel.z * 0.25 + (Math.random() - 0.5) * 4.5;
        sp.rx = Math.atan2(sp.vy, Math.hypot(sp.vx, sp.vz));
        sp.ry = Math.atan2(sp.vx, sp.vz);
        sp.scale = 0.7 + Math.random() * 0.7;
        sp.life = 0.22 + Math.random() * 0.16;
      }
      return;
    }
    const baseColor =
      kind === 'gravel'
        ? new THREE.Color(0xb89f78)
        : kind === 'spray'
        ? new THREE.Color(0xcbdcf0)
        : kind === 'damage_smoke'
        ? new THREE.Color(0x2b313c)
        : new THREE.Color(0xdbe2ea);

    for (let i = 0; i < count; i++) {
      const idx = this.nextPuffIdx;
      this.nextPuffIdx = (this.nextPuffIdx + 1) % this.maxPuffs;
      const p = this.puffs[idx];

      // Emit tightly from the damaged surface for damage_smoke, or left/right rear tire tracks otherwise
      const side = kind === 'damage_smoke' ? 0 : (i % 2 === 0 ? -1 : 1) * 0.72;
      p.x = pos.x + side + (Math.random() - 0.5) * (kind === 'damage_smoke' ? 0.30 : 0.45);
      p.y = pos.y + (kind === 'damage_smoke' ? 0.14 : 0.12) + Math.random() * (kind === 'damage_smoke' ? 0.18 : 0.22);
      p.z = pos.z + (Math.random() - 0.5) * (kind === 'damage_smoke' ? 0.30 : 0.55);
      p.vx = vel.x * 0.16 + (Math.random() - 0.5) * (kind === 'damage_smoke' ? 2.6 : 2.2);
      p.vy = (kind === 'damage_smoke' ? 1.85 : 0.85) + Math.random() * 1.65;
      p.vz = vel.z * 0.16 + (Math.random() - 0.5) * (kind === 'damage_smoke' ? 2.6 : 2.2);
      p.maxLife = kind === 'damage_smoke' ? 1.45 : kind === 'smoke' ? 0.75 : 0.62;
      p.life = p.maxLife;
      const shade = 0.86 + Math.random() * 0.2;
      p.r = baseColor.r * shade;
      p.g = baseColor.g * shade;
      p.b = baseColor.b * shade;

      // Also kick up 3D rounded gravel/mud pebbles when off-track
      if (kind === 'gravel') {
        const pidx = this.nextPebbleIdx;
        this.nextPebbleIdx = (this.nextPebbleIdx + 1) % this.maxPebbles;
        const pb = this.pebbles[pidx];
        pb.x = p.x;
        pb.y = pos.y + 0.14;
        pb.z = p.z;
        pb.vx = -vel.x * 0.12 + (Math.random() - 0.5) * 3.8;
        pb.vy = 2.4 + Math.random() * 3.2;
        pb.vz = -vel.z * 0.12 + (Math.random() - 0.5) * 3.8;
        pb.rx = Math.random() * Math.PI;
        pb.ry = Math.random() * Math.PI;
        pb.scale = 0.7 + Math.random() * 0.8;
        pb.life = 0.55 + Math.random() * 0.35;
      }
    }
  }

  public update(dt: number): void {
    for (let i = 0; i < this.maxPuffs; i++) {
      const p = this.puffs[i];
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        // Soft air drag & gentle billowing rise
        p.vx *= Math.max(0, 1 - dt * 2.2);
        p.vz *= Math.max(0, 1 - dt * 2.2);
        p.vy = Math.max(0.15, p.vy - 1.4 * dt);

        const fade = Math.max(0, p.life / p.maxLife);
        const age = 1.0 - fade;
        this.puffPositions[i * 3] = p.x;
        this.puffPositions[i * 3 + 1] = p.life > 0 ? p.y : -999;
        this.puffPositions[i * 3 + 2] = p.z;

        this.puffColors[i * 3] = p.r * fade;
        this.puffColors[i * 3 + 1] = p.g * fade;
        this.puffColors[i * 3 + 2] = p.b * fade;
        this.puffFrames[i] = age * 15.0;
        this.puffRots[i] = i * 0.7 + age * 1.4;
        this.puffSizes[i] = 1.45 + age * 2.15;
      }
    }
    this.puffGeo.attributes.position.needsUpdate = true;
    this.puffGeo.attributes.color.needsUpdate = true;
    this.puffGeo.attributes.aFrame.needsUpdate = true;
    this.puffGeo.attributes.aRot.needsUpdate = true;
    this.puffGeo.attributes.aSize.needsUpdate = true;

    let pebblesDirty = false;
    for (let i = 0; i < this.maxPebbles; i++) {
      const pb = this.pebbles[i];
      if (pb.life > 0) {
        pebblesDirty = true;
        pb.life -= dt;
        pb.x += pb.vx * dt;
        pb.y += pb.vy * dt;
        pb.z += pb.vz * dt;
        pb.vy -= 12.5 * dt;
        pb.rx += 8 * dt;
        pb.ry += 6 * dt;

        if (pb.life <= 0 || pb.y < 0.02) {
          pb.life = 0;
          this.dummy.position.set(0, -999, 0);
          this.dummy.scale.setScalar(0.001);
        } else {
          this.dummy.position.set(pb.x, pb.y, pb.z);
          this.dummy.rotation.set(pb.rx, pb.ry, 0);
          this.dummy.scale.setScalar(pb.scale);
        }
        this.dummy.updateMatrix();
        this.pebbleInst.setMatrixAt(i, this.dummy.matrix);
      }
    }
    if (pebblesDirty) {
      this.pebbleInst.instanceMatrix.needsUpdate = true;
    }

    let sparksDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const sp = this.sparks[i];
      if (sp.life > 0) {
        sparksDirty = true;
        sp.life -= dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        sp.vy -= 14.0 * dt;
        if (sp.y < 0.03 && sp.vy < 0) {
          sp.y = 0.03;
          sp.vy *= -0.45; // Spark bounce off asphalt
        }

        if (sp.life <= 0) {
          sp.life = 0;
          this.dummy.position.set(0, -999, 0);
          this.dummy.scale.setScalar(0.001);
        } else {
          this.dummy.position.set(sp.x, sp.y, sp.z);
          this.dummy.rotation.set(Math.atan2(-sp.vy, Math.hypot(sp.vx, sp.vz) + 0.01), sp.ry, 0);
          this.dummy.scale.setScalar(sp.scale * (sp.life / 0.38));
        }
        this.dummy.updateMatrix();
        this.sparkInst.setMatrixAt(i, this.dummy.matrix);
      }
    }
    if (sparksDirty) {
      this.sparkInst.instanceMatrix.needsUpdate = true;
    }

    const debrisDirty = [false, false, false, false];
    for (let i = 0; i < this.debris.length; i++) {
      const db = this.debris[i];
      if (db.life > 0) {
        debrisDirty[db.partType] = true;
        db.life -= dt;
        db.x += db.vx * dt;
        db.y += db.vy * dt;
        db.z += db.vz * dt;
        db.vy -= 13.5 * dt;
        db.rx += db.avx * dt;
        db.ry += db.avy * dt;
        db.rz += db.avz * dt;
        if (db.y < 0.035 && db.vy < 0) {
          db.y = 0.035;
          db.vy *= -0.36;
          db.vx *= 0.70;
          db.vz *= 0.70;
          db.avx *= 0.62;
          db.avy *= 0.62;
          db.avz *= 0.62;
        }
        if (db.life <= 0) {
          db.life = 0;
          this.dummy.position.set(0, -999, 0);
          this.dummy.scale.setScalar(0.001);
        } else {
          this.dummy.position.set(db.x, db.y, db.z);
          this.dummy.rotation.set(db.rx, db.ry, db.rz);
          this.dummy.scale.setScalar(db.scale);
        }
        this.dummy.updateMatrix();
        this.debrisInsts[db.partType].setMatrixAt(db.localIdx, this.dummy.matrix);
      }
    }
    for (let t = 0; t < this.debrisInsts.length; t++) {
      if (debrisDirty[t]) {
        this.debrisInsts[t].instanceMatrix.needsUpdate = true;
      }
    }

    let fireDirty = false;
    for (let i = 0; i < this.maxFires; i++) {
      const f = this.fires[i];
      if (f.life > 0) {
        fireDirty = true;
        f.life -= dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z += f.vz * dt;
        f.vx *= Math.max(0, 1 - dt * 3.0);
        f.vz *= Math.max(0, 1 - dt * 3.0);
        f.vy += 1.2 * dt;

        const ratio = Math.max(0, f.life / f.maxLife);
        const age = 1.0 - ratio;
        this.firePositions[i * 3] = f.x;
        this.firePositions[i * 3 + 1] = f.life > 0 ? f.y : -999;
        this.firePositions[i * 3 + 2] = f.z;

        // Fade hot white-yellow -> blazing orange -> deep crimson as flame rises
        this.fireColors[i * 3] = f.r * Math.min(1, ratio * 1.45);
        this.fireColors[i * 3 + 1] = f.g * ratio * ratio;
        this.fireColors[i * 3 + 2] = f.b * ratio * ratio * ratio;
        this.fireFrames[i] = (age * 16.0 + (i % 4) * 3.0) % 16.0;
        this.fireRots[i] = i * 1.1 + age * 2.4;
        this.fireSizes[i] = 2.45 * (0.65 + ratio * 0.65);
      }
    }
    if (fireDirty) {
      this.fireGeo.attributes.position.needsUpdate = true;
      this.fireGeo.attributes.color.needsUpdate = true;
      this.fireGeo.attributes.aFrame.needsUpdate = true;
      this.fireGeo.attributes.aRot.needsUpdate = true;
      this.fireGeo.attributes.aSize.needsUpdate = true;
    }

    let nitroDirty = false;
    for (let i = 0; i < this.maxNitros; i++) {
      const n = this.nitros[i];
      if (n.life > 0) {
        nitroDirty = true;
        n.life -= dt;
        n.x += n.vx * dt;
        n.y += n.vy * dt;
        n.z += n.vz * dt;
        const ratio = Math.max(0, n.life / n.maxLife);
        this.nitroPositions[i * 3] = n.x;
        this.nitroPositions[i * 3 + 1] = n.life > 0 ? n.y : -999;
        this.nitroPositions[i * 3 + 2] = n.z;
        // Fade white-cyan -> electric blue -> deep cobalt (stays cool nitro blue!)
        this.nitroColors[i * 3] = n.r * ratio * ratio * ratio;
        this.nitroColors[i * 3 + 1] = n.g * ratio * ratio;
        this.nitroColors[i * 3 + 2] = n.b * Math.min(1, ratio * 1.25);
      }
    }
    if (nitroDirty) {
      this.nitroGeo.attributes.position.needsUpdate = true;
      this.nitroGeo.attributes.color.needsUpdate = true;
    }
  }

  public clear(): void {
    for (let i = 0; i < this.maxPuffs; i++) {
      this.puffs[i].life = 0;
      this.puffPositions[i * 3 + 1] = -999;
    }
    this.puffGeo.attributes.position.needsUpdate = true;

    for (let i = 0; i < this.maxPebbles; i++) {
      this.pebbles[i].life = 0;
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.pebbleInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.pebbleInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks[i].life = 0;
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.debris.length; i++) {
      const db = this.debris[i];
      db.life = 0;
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.debrisInsts[db.partType].setMatrixAt(db.localIdx, this.dummy.matrix);
    }
    for (let t = 0; t < this.debrisInsts.length; t++) {
      this.debrisInsts[t].instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < this.maxFires; i++) {
      this.fires[i].life = 0;
      this.firePositions[i * 3 + 1] = -999;
    }
    this.fireGeo.attributes.position.needsUpdate = true;

    for (let i = 0; i < this.maxNitros; i++) {
      this.nitros[i].life = 0;
      this.nitroPositions[i * 3 + 1] = -999;
    }
    this.nitroGeo.attributes.position.needsUpdate = true;
  }
}
