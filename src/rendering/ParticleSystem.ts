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

  private fires: PuffParticle[] = [];
  private maxFires = 180;
  private firePositions: Float32Array;
  private fireColors: Float32Array;
  private fireGeo: THREE.BufferGeometry;
  private firePoints: THREE.Points;
  private nextFireIdx = 0;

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

    // 5. Additive engine-fire flames (glowing yellow -> orange -> red) when car integrity drops under 15%
    this.firePositions = new Float32Array(this.maxFires * 3);
    this.fireColors = new Float32Array(this.maxFires * 3);
    for (let i = 0; i < this.maxFires; i++) {
      this.firePositions[i * 3 + 1] = -999;
      this.fires.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4, r: 1, g: 0.6, b: 0.1 });
    }
    this.fireGeo = new THREE.BufferGeometry();
    this.fireGeo.setAttribute('position', new THREE.BufferAttribute(this.firePositions, 3));
    this.fireGeo.setAttribute('color', new THREE.BufferAttribute(this.fireColors, 3));
    const fireMat = new THREE.PointsMaterial({
      size: 1.45,
      map: createSoftPuffTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      alphaTest: 0.01,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.firePoints = new THREE.Points(this.fireGeo, fireMat);
    this.firePoints.name = 'engine-fire';
    this.firePoints.frustumCulled = false;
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
        f.x = pos.x + (Math.random() - 0.5) * 0.48;
        f.y = pos.y + 0.08 + Math.random() * 0.20;
        f.z = pos.z + (Math.random() - 0.5) * 0.56;
        f.vx = vel.x * 0.28 + (Math.random() - 0.5) * 1.9;
        f.vy = 1.65 + Math.random() * 2.1;
        f.vz = vel.z * 0.28 + (Math.random() - 0.5) * 1.9;
        f.maxLife = 0.24 + Math.random() * 0.22;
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
        this.firePositions[i * 3] = f.x;
        this.firePositions[i * 3 + 1] = f.life > 0 ? f.y : -999;
        this.firePositions[i * 3 + 2] = f.z;

        // Fade hot white-yellow -> blazing orange -> deep crimson as flame rises
        this.fireColors[i * 3] = f.r * Math.min(1, ratio * 1.45);
        this.fireColors[i * 3 + 1] = f.g * ratio * ratio;
        this.fireColors[i * 3 + 2] = f.b * ratio * ratio * ratio;
      }
    }
    if (fireDirty) {
      this.fireGeo.attributes.position.needsUpdate = true;
      this.fireGeo.attributes.color.needsUpdate = true;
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
    }
    this.fireGeo.attributes.position.needsUpdate = true;
  }
}
