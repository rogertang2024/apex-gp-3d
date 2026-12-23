import * as THREE from 'three';

interface WindStreak {
  ox: number; // local lateral offset around car
  oy: number; // local vertical offset
  oz: number; // local longitudinal progress (+forward -> -rear)
  speedScale: number;
  lengthBase: number;
}

const VORTEX_SEGMENTS = 22;

export class SpeedWindEffect {
  private group = new THREE.Group();

  // 1. Passing 3D wind streaks around car & camera
  private streakCount = 72;
  private streaks: WindStreak[] = [];
  private streakPositions: Float32Array;
  private streakGeo: THREE.BufferGeometry;
  private streakMat: THREE.LineBasicMaterial;
  private streakLines: THREE.LineSegments;

  // 2. Twin F1 rear wingtip aero vortex ribbons
  private leftTrail: THREE.Vector3[] = [];
  private rightTrail: THREE.Vector3[] = [];
  private leftRibbonGeo: THREE.BufferGeometry;
  private rightRibbonGeo: THREE.BufferGeometry;
  private vortexMat: THREE.MeshBasicMaterial;
  private leftRibbon: THREE.Mesh;
  private rightRibbon: THREE.Mesh;
  private sampleAccum = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'speed-wind-effect';
    scene.add(this.group);

    // Initialize passing wind streaks
    this.streakPositions = new Float32Array(this.streakCount * 2 * 3);
    for (let i = 0; i < this.streakCount; i++) {
      this.streaks.push(this.spawnStreak(true));
    }
    this.streakGeo = new THREE.BufferGeometry();
    this.streakGeo.setAttribute('position', new THREE.BufferAttribute(this.streakPositions, 3));
    this.streakMat = new THREE.LineBasicMaterial({
      color: 0xe2f1ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.streakLines = new THREE.LineSegments(this.streakGeo, this.streakMat);
    this.streakLines.frustumCulled = false;
    this.group.add(this.streakLines);

    // Initialize rear wingtip vortex ribbons
    this.vortexMat = new THREE.MeshBasicMaterial({
      color: 0xeef7ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.leftRibbonGeo = this.createRibbonGeo();
    this.rightRibbonGeo = this.createRibbonGeo();
    this.leftRibbon = new THREE.Mesh(this.leftRibbonGeo, this.vortexMat);
    this.rightRibbon = new THREE.Mesh(this.rightRibbonGeo, this.vortexMat);
    this.leftRibbon.frustumCulled = false;
    this.rightRibbon.frustumCulled = false;
    this.group.add(this.leftRibbon, this.rightRibbon);
  }

  private spawnStreak(randomZ: boolean): WindStreak {
    // Ring around the car (keep clear of the dead center of the windshield)
    const angle = Math.random() * Math.PI * 2;
    const radius = 1.35 + Math.random() * 4.4;
    return {
      ox: Math.cos(angle) * radius,
      oy: Math.max(0.22, 0.55 + Math.sin(angle) * radius * 0.48),
      oz: randomZ ? -8 + Math.random() * 24 : 11 + Math.random() * 7,
      speedScale: 0.85 + Math.random() * 0.45,
      lengthBase: 1.4 + Math.random() * 2.2,
    };
  }

  private createRibbonGeo(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(VORTEX_SEGMENTS * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < VORTEX_SEGMENTS - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  }

  private updateRibbonGeo(
    geo: THREE.BufferGeometry,
    trail: THREE.Vector3[],
    up: THREE.Vector3,
    halfWidth: number
  ): void {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    if (trail.length < 2) {
      arr.fill(0);
      pos.needsUpdate = true;
      return;
    }

    for (let i = 0; i < VORTEX_SEGMENTS; i++) {
      const pt = trail[Math.min(i, trail.length - 1)];
      const t = i / (VORTEX_SEGMENTS - 1);
      // Taper width smoothly as vortex dissipates
      const w = halfWidth * (1 - t * 0.85);
      const base = i * 6;
      arr[base] = pt.x + up.x * w;
      arr[base + 1] = pt.y + up.y * w;
      arr[base + 2] = pt.z + up.z * w;
      arr[base + 3] = pt.x - up.x * w;
      arr[base + 4] = pt.y - up.y * w;
      arr[base + 5] = pt.z - up.z * w;
    }
    pos.needsUpdate = true;
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    speedKmh: number,
    wetness: number,
    showStreaks = true
  ): void {
    // Wind streaks appear smoothly above 105 km/h (hidden in top-down camera view)
    const windIntensity = showStreaks ? THREE.MathUtils.clamp((speedKmh - 105) / 185, 0, 1) : 0;
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(carQuat).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(carQuat).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(carQuat).normalize();

    this.streakLines.visible = windIntensity > 0.01;
    if (this.streakLines.visible) {
      this.streakMat.opacity = 0.08 + windIntensity * 0.34;
      const speedMs = speedKmh / 3.6;

      for (let i = 0; i < this.streakCount; i++) {
        const s = this.streaks[i];
        s.oz -= speedMs * s.speedScale * dt * 1.35;
        if (s.oz < -10) {
          const fresh = this.spawnStreak(false);
          s.ox = fresh.ox;
          s.oy = fresh.oy;
          s.oz = fresh.oz;
          s.speedScale = fresh.speedScale;
          s.lengthBase = fresh.lengthBase;
        }

        const len = s.lengthBase * (0.65 + windIntensity * 1.9);
        const headX = carPos.x + right.x * s.ox + up.x * s.oy + forward.x * s.oz;
        const headY = carPos.y + right.y * s.ox + up.y * s.oy + forward.y * s.oz;
        const headZ = carPos.z + right.z * s.ox + up.z * s.oy + forward.z * s.oz;

        const base = i * 6;
        this.streakPositions[base] = headX;
        this.streakPositions[base + 1] = headY;
        this.streakPositions[base + 2] = headZ;
        this.streakPositions[base + 3] = headX - forward.x * len;
        this.streakPositions[base + 4] = headY - forward.y * len;
        this.streakPositions[base + 5] = headZ - forward.z * len;
      }
      this.streakGeo.attributes.position.needsUpdate = true;
    }

    // Rear wingtip vortices appear above 140 km/h (stronger in humid/wet air)
    const vortexIntensity = THREE.MathUtils.clamp((speedKmh - 140) / 160, 0, 1);
    const showVortex = vortexIntensity > 0.02;
    this.leftRibbon.visible = showVortex;
    this.rightRibbon.visible = showVortex;

    if (!showVortex) {
      this.leftTrail.length = 0;
      this.rightTrail.length = 0;
      return;
    }

    this.vortexMat.opacity = vortexIntensity * (0.16 + wetness * 0.22);

    this.sampleAccum += dt;
    if (this.sampleAccum >= 1 / 60) {
      this.sampleAccum = 0;
      const leftTip = new THREE.Vector3(0.58, 0.56, -2.28).applyQuaternion(carQuat).add(carPos);
      const rightTip = new THREE.Vector3(-0.58, 0.56, -2.28).applyQuaternion(carQuat).add(carPos);

      this.leftTrail.unshift(leftTip);
      this.rightTrail.unshift(rightTip);
      if (this.leftTrail.length > VORTEX_SEGMENTS) this.leftTrail.pop();
      if (this.rightTrail.length > VORTEX_SEGMENTS) this.rightTrail.pop();
    }

    this.updateRibbonGeo(this.leftRibbonGeo, this.leftTrail, up, 0.065);
    this.updateRibbonGeo(this.rightRibbonGeo, this.rightTrail, up, 0.065);
  }

  public clear(): void {
    this.leftTrail.length = 0;
    this.rightTrail.length = 0;
    this.streakLines.visible = false;
    this.leftRibbon.visible = false;
    this.rightRibbon.visible = false;
  }
}
