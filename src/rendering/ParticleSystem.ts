import * as THREE from 'three';
import { createSoftPuffTexture } from '../utils/textures';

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

interface FireParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
  seed: number;
  layer: number; // 0 = white-hot core, 1 = whipping flame tongue, 2 = flying glowing ember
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

export class ParticleSystem {
  private puffs: PuffParticle[] = [];
  private maxPuffs = 360;
  private puffPositions: Float32Array;
  private puffColors: Float32Array;
  private puffGeo: THREE.BufferGeometry;
  private puffPoints: THREE.Points;
  private nextPuffIdx = 0;

  private pebbles: PebbleParticle[] = [];
  private maxPebbles = 140;
  private pebbleInst: THREE.InstancedMesh;
  private nextPebbleIdx = 0;

  private sparks: PebbleParticle[] = [];
  private maxSparks = 110;
  private sparkInst: THREE.InstancedMesh;
  private nextSparkIdx = 0;

  private debris: PebbleParticle[] = [];
  private maxDebris = 90;
  private debrisInst: THREE.InstancedMesh;
  private nextDebrisIdx = 0;

  private fires: FireParticle[] = [];
  private maxFires = 280;
  private firePositions: Float32Array;
  private fireScales: Float32Array;
  private fireLives: Float32Array;
  private fireSeeds: Float32Array;
  private fireGeo: THREE.BufferGeometry;
  private fireMat: THREE.ShaderMaterial;
  private firePoints: THREE.Points;
  private nextFireIdx = 0;
  private elapsedTime = 0;
  private drawSize = new THREE.Vector2();

  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // 1. Soft organic dust / tire smoke / water spray puffs (radial alpha texture, zero squares)
    this.puffPositions = new Float32Array(this.maxPuffs * 3);
    this.puffColors = new Float32Array(this.maxPuffs * 3);

    for (let i = 0; i < this.maxPuffs; i++) {
      this.puffPositions[i * 3 + 1] = -999;
      this.puffs.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, r: 1, g: 1, b: 1 });
    }

    this.puffGeo = new THREE.BufferGeometry();
    this.puffGeo.setAttribute('position', new THREE.BufferAttribute(this.puffPositions, 3));
    this.puffGeo.setAttribute('color', new THREE.BufferAttribute(this.puffColors, 3));

    const puffMat = new THREE.PointsMaterial({
      size: 1.85,
      map: createSoftPuffTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      alphaTest: 0.01,
      depthWrite: false,
      sizeAttenuation: true,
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

    // 4. Flying carbon-fiber aero shards on barricade & car-to-car impacts
    const debrisGeo = new THREE.BoxGeometry(0.15, 0.016, 0.21);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0x1e232d,
      roughness: 0.38,
      metalness: 0.25,
    });
    this.debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, this.maxDebris);
    this.debrisInst.name = 'carbon-debris';
    this.debrisInst.frustumCulled = false;
    for (let i = 0; i < this.maxDebris; i++) {
      this.debris.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, scale: 0, life: 0 });
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.debrisInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.debrisInst.instanceMatrix.needsUpdate = true;
    scene.add(this.debrisInst);

    // 5. Realistic multi-layered turbulent flames & flying embers when car integrity drops under 15%
    this.firePositions = new Float32Array(this.maxFires * 3);
    this.fireScales = new Float32Array(this.maxFires);
    this.fireLives = new Float32Array(this.maxFires);
    this.fireSeeds = new Float32Array(this.maxFires);
    for (let i = 0; i < this.maxFires; i++) {
      this.firePositions[i * 3 + 1] = -999;
      this.fires.push({
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.3,
        baseScale: 0.8,
        seed: 0.5,
        layer: 1,
      });
    }
    this.fireGeo = new THREE.BufferGeometry();
    this.fireGeo.setAttribute('position', new THREE.BufferAttribute(this.firePositions, 3));
    this.fireGeo.setAttribute('aScale', new THREE.BufferAttribute(this.fireScales, 1));
    this.fireGeo.setAttribute('aLife', new THREE.BufferAttribute(this.fireLives, 1));
    this.fireGeo.setAttribute('aSeed', new THREE.BufferAttribute(this.fireSeeds, 1));
    this.fireMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uViewportHeight: { value: 1080 },
      },
      vertexShader: `
        attribute float aScale;
        attribute float aLife;
        attribute float aSeed;
        uniform float uViewportHeight;
        varying float vLife;
        varying float vSeed;
        void main() {
          vLife = aLife;
          vSeed = aSeed;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aLife > 0.001
            ? clamp((0.5 * uViewportHeight * projectionMatrix[1][1] * aScale) / max(0.15, -mvPos.z), 0.0, 340.0)
            : 0.0;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying float vLife;
        varying float vSeed;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 3; i++) {
            v += amp * vnoise(p);
            p = p * 2.03 + vec2(1.7, 9.2);
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          if (vLife <= 0.001) discard;

          if (vSeed >= 2.0) {
            vec2 d = (gl_PointCoord - 0.5) * 2.0;
            float r = length(vec2(d.x * 1.4, d.y * 0.85));
            float flicker = 0.65 + 0.35 * sin(uTime * 44.0 + vSeed * 37.0);
            float core = smoothstep(0.45, 0.0, r);
            float halo = smoothstep(1.0, 0.0, r) * 0.55;
            float alpha = clamp((core + halo) * vLife * flicker, 0.0, 1.0);
            if (alpha < 0.02) discard;
            vec3 emberCol = mix(vec3(2.1, 0.65, 0.08), vec3(2.8, 1.35, 0.22), core);
            gl_FragColor = vec4(emberCol, alpha);
            return;
          }

          float y = 1.0 - gl_PointCoord.y;
          float x = (gl_PointCoord.x - 0.5) * 2.0;
          vec2 q = vec2(
            x * 1.85 + sin(y * 5.2 + vSeed * 6.283) * 0.25,
            y * 2.5 - uTime * 6.4 - vSeed * 17.3
          );
          float sway = (fbm(q) - 0.5) * (0.35 + y * 1.05);
          float halfWidth = mix(0.60, 0.06, pow(y, 0.76)) * mix(0.48, 1.0, vLife);
          float radial = abs(x + sway) / max(0.05, halfWidth);
          float turb = fbm(q * 1.7 + vec2(2.3, -uTime * 3.8)) * 0.65
            + fbm(q * 3.4 - vec2(1.4, uTime * 7.1)) * 0.35;
          float baseMask = smoothstep(0.0, 0.16, y);
          float tipMask = 1.0 - smoothstep(0.36 + turb * 0.52, 0.98, y);
          float isCore = step(vSeed, 0.5);
          float heat = clamp((1.0 - radial * 0.86) * baseMask * tipMask * (0.58 + turb * 0.86), 0.0, 1.4)
            * smoothstep(0.0, 0.20, vLife) * (1.0 + isCore * 0.28);
          if (heat < 0.09) discard;

          vec3 col = mix(vec3(0.48, 0.05, 0.01), vec3(1.55, 0.34, 0.03), smoothstep(0.09, 0.42, heat));
          col = mix(col, vec3(2.25, 1.28, 0.18), smoothstep(0.42, 0.78, heat));
          col = mix(col, vec3(2.85, 2.55, 1.85), smoothstep(0.78, 1.12, heat));
          float alpha = clamp(smoothstep(0.09, 0.34, heat) * mix(0.88, 0.96, isCore), 0.0, 0.96);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.firePoints = new THREE.Points(this.fireGeo, this.fireMat);
    this.firePoints.name = 'engine-fire';
    this.firePoints.frustumCulled = false;
    this.firePoints.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(this.drawSize);
      this.fireMat.uniforms.uViewportHeight.value = Math.max(1, this.drawSize.y);
    };
    scene.add(this.firePoints);
  }

  public emit(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    kind: 'smoke' | 'gravel' | 'spray' | 'spark' | 'debris' | 'damage_smoke' | 'fire',
    count = 2
  ): void {
    if (kind === 'fire') {
      for (let i = 0; i < count; i++) {
        const idx = this.nextFireIdx;
        this.nextFireIdx = (this.nextFireIdx + 1) % this.maxFires;
        const f = this.fires[idx];
        const layer = i === 0 ? 0 : Math.random() < 0.22 ? 2 : 1;
        f.layer = layer;
        if (layer === 0) {
          // Hot anchored core locked tightly to the damaged surface
          f.x = pos.x + (Math.random() - 0.5) * 0.44;
          f.y = pos.y + 0.02 + Math.random() * 0.07;
          f.z = pos.z + (Math.random() - 0.5) * 0.44;
          f.vx = vel.x * 0.62 + (Math.random() - 0.5) * 0.45;
          f.vy = 1.0 + Math.random() * 0.9;
          f.vz = vel.z * 0.62 + (Math.random() - 0.5) * 0.45;
          f.maxLife = 0.15 + Math.random() * 0.10;
          f.baseScale = 0.52 + Math.random() * 0.24;
          f.seed = Math.random() * 0.48;
        } else if (layer === 1) {
          // Whipping turbulent flame tongue
          f.x = pos.x + (Math.random() - 0.5) * 0.68;
          f.y = pos.y + 0.04 + Math.random() * 0.11;
          f.z = pos.z + (Math.random() - 0.5) * 0.68;
          f.vx = vel.x * 0.44 + (Math.random() - 0.5) * 2.3;
          f.vy = 1.8 + Math.random() * 1.9;
          f.vz = vel.z * 0.44 + (Math.random() - 0.5) * 2.3;
          f.maxLife = 0.24 + Math.random() * 0.20;
          f.baseScale = 0.82 + Math.random() * 0.52;
          f.seed = 0.52 + Math.random() * 1.4;
        } else {
          // Flying glowing ember
          f.x = pos.x + (Math.random() - 0.5) * 0.60;
          f.y = pos.y + 0.08 + Math.random() * 0.14;
          f.z = pos.z + (Math.random() - 0.5) * 0.60;
          f.vx = vel.x * 0.30 + (Math.random() - 0.5) * 5.6;
          f.vy = 3.0 + Math.random() * 3.4;
          f.vz = vel.z * 0.30 + (Math.random() - 0.5) * 5.6;
          f.maxLife = 0.42 + Math.random() * 0.38;
          f.baseScale = 0.14 + Math.random() * 0.12;
          f.seed = 2.1 + Math.random() * 3.0;
        }
        f.life = f.maxLife;
      }
      return;
    }
    if (kind === 'debris') {
      for (let i = 0; i < count; i++) {
        const idx = this.nextDebrisIdx;
        this.nextDebrisIdx = (this.nextDebrisIdx + 1) % this.maxDebris;
        const db = this.debris[idx];
        db.x = pos.x + (Math.random() - 0.5) * 0.75;
        db.y = Math.max(0.12, pos.y + 0.1 + Math.random() * 0.3);
        db.z = pos.z + (Math.random() - 0.5) * 0.75;
        db.vx = vel.x * 0.32 + (Math.random() - 0.5) * 7.5;
        db.vy = 2.2 + Math.random() * 4.5;
        db.vz = vel.z * 0.32 + (Math.random() - 0.5) * 7.5;
        db.rx = Math.random() * Math.PI * 2;
        db.ry = Math.random() * Math.PI * 2;
        db.scale = 0.65 + Math.random() * 0.95;
        db.life = 1.15 + Math.random() * 0.65;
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
        this.puffPositions[i * 3] = p.x;
        this.puffPositions[i * 3 + 1] = p.life > 0 ? p.y : -999;
        this.puffPositions[i * 3 + 2] = p.z;

        this.puffColors[i * 3] = p.r * fade;
        this.puffColors[i * 3 + 1] = p.g * fade;
        this.puffColors[i * 3 + 2] = p.b * fade;
      }
    }
    this.puffGeo.attributes.position.needsUpdate = true;
    this.puffGeo.attributes.color.needsUpdate = true;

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

    let debrisDirty = false;
    for (let i = 0; i < this.maxDebris; i++) {
      const db = this.debris[i];
      if (db.life > 0) {
        debrisDirty = true;
        db.life -= dt;
        db.x += db.vx * dt;
        db.y += db.vy * dt;
        db.z += db.vz * dt;
        db.vy -= 13.5 * dt;
        db.rx += 11.0 * dt;
        db.ry += 9.5 * dt;
        if (db.y < 0.03 && db.vy < 0) {
          db.y = 0.03;
          db.vy *= -0.38;
          db.vx *= 0.72;
          db.vz *= 0.72;
        }
        if (db.life <= 0) {
          db.life = 0;
          this.dummy.position.set(0, -999, 0);
          this.dummy.scale.setScalar(0.001);
        } else {
          this.dummy.position.set(db.x, db.y, db.z);
          this.dummy.rotation.set(db.rx, db.ry, db.rx * 0.6);
          this.dummy.scale.setScalar(db.scale);
        }
        this.dummy.updateMatrix();
        this.debrisInst.setMatrixAt(i, this.dummy.matrix);
      }
    }
    if (debrisDirty) {
      this.debrisInst.instanceMatrix.needsUpdate = true;
    }

    this.elapsedTime += dt;
    this.fireMat.uniforms.uTime.value = this.elapsedTime;
    let fireDirty = false;
    for (let i = 0; i < this.maxFires; i++) {
      const f = this.fires[i];
      if (f.life > 0) {
        fireDirty = true;
        f.life -= dt;
        const drag = Math.max(0, 1 - dt * (f.layer === 0 ? 1.5 : 2.8));
        f.vx *= drag;
        f.vz *= drag;
        f.vy += (f.layer === 2 ? 1.2 : 3.8) * dt;
        const curl = f.layer === 2 ? 3.6 : 1.65;
        f.x += (f.vx + Math.sin(this.elapsedTime * 15.0 + f.seed * 19.0) * curl) * dt;
        f.y += f.vy * dt;
        f.z += (f.vz + Math.cos(this.elapsedTime * 13.0 + f.seed * 23.0) * curl) * dt;

        const ratio = Math.max(0, f.life / f.maxLife);
        if (ratio <= 0.001) {
          f.life = 0;
          this.firePositions[i * 3 + 1] = -999;
          this.fireLives[i] = 0;
          this.fireScales[i] = 0;
        } else {
          const env =
            f.layer === 2
              ? ratio
              : Math.pow(Math.sin(Math.min(1, (1 - ratio) * 2.6) * Math.PI * 0.5), 0.5) *
                Math.pow(ratio, 0.42);
          this.firePositions[i * 3] = f.x;
          this.firePositions[i * 3 + 1] = f.y;
          this.firePositions[i * 3 + 2] = f.z;
          this.fireScales[i] = f.baseScale * env;
          this.fireLives[i] = ratio;
          this.fireSeeds[i] = f.seed;
        }
      }
    }
    if (fireDirty) {
      this.fireGeo.attributes.position.needsUpdate = true;
      this.fireGeo.attributes.aScale.needsUpdate = true;
      this.fireGeo.attributes.aLife.needsUpdate = true;
      this.fireGeo.attributes.aSeed.needsUpdate = true;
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

    for (let i = 0; i < this.maxDebris; i++) {
      this.debris[i].life = 0;
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.debrisInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.debrisInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxFires; i++) {
      this.fires[i].life = 0;
      this.firePositions[i * 3 + 1] = -999;
      this.fireLives[i] = 0;
      this.fireScales[i] = 0;
    }
    this.fireGeo.attributes.position.needsUpdate = true;
    this.fireGeo.attributes.aLife.needsUpdate = true;
    this.fireGeo.attributes.aScale.needsUpdate = true;
  }
}
