import * as THREE from 'three';
import { SurfaceType } from '../types';

const MAX_QUADS = 1400; // 700 pairs of left+right tire mark segments

export class TireMarkSystem {
  private geometry: THREE.BufferGeometry;
  private positions: Float32Array;
  private colors: Float32Array;
  private mesh: THREE.Mesh;

  private quadIdx = 0;
  private prevLeft: THREE.Vector3 | null = null;
  private prevRight: THREE.Vector3 | null = null;
  private prevRightVec: THREE.Vector3 | null = null;
  private dirtyTireTimer = 0;

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(MAX_QUADS * 4 * 3);
    this.colors = new Float32Array(MAX_QUADS * 4 * 3);
    const indices = new Uint32Array(MAX_QUADS * 6);

    for (let i = 0; i < MAX_QUADS; i++) {
      const v = i * 4;
      const idx = i * 6;
      indices[idx] = v;
      indices[idx + 1] = v + 1;
      indices[idx + 2] = v + 2;
      indices[idx + 3] = v + 1;
      indices[idx + 4] = v + 3;
      indices[idx + 5] = v + 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.name = 'tire-marks';
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  private writeQuad(
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    sideVec: THREE.Vector3,
    halfWidth: number,
    r: number,
    g: number,
    b: number
  ): void {
    const baseV = this.quadIdx * 4;
    const baseP = baseV * 3;

    const sx = sideVec.x * halfWidth;
    const sy = sideVec.y * halfWidth;
    const sz = sideVec.z * halfWidth;

    // 4 corners: p0-side, p0+side, p1-side, p1+side
    this.positions[baseP] = p0.x - sx;
    this.positions[baseP + 1] = p0.y - sy;
    this.positions[baseP + 2] = p0.z - sz;

    this.positions[baseP + 3] = p0.x + sx;
    this.positions[baseP + 4] = p0.y + sy;
    this.positions[baseP + 5] = p0.z + sz;

    this.positions[baseP + 6] = p1.x - sx;
    this.positions[baseP + 7] = p1.y - sy;
    this.positions[baseP + 8] = p1.z - sz;

    this.positions[baseP + 9] = p1.x + sx;
    this.positions[baseP + 10] = p1.y + sy;
    this.positions[baseP + 11] = p1.z + sz;

    for (let k = 0; k < 4; k++) {
      const cIdx = baseP + k * 3;
      this.colors[cIdx] = r;
      this.colors[cIdx + 1] = g;
      this.colors[cIdx + 2] = b;
    }

    this.quadIdx = (this.quadIdx + 1) % MAX_QUADS;
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    roadHeightY: number,
    speedKmh: number,
    brake: number,
    steerAngle: number,
    surface: SurfaceType
  ): void {
    // Track dirtiness from off-track gravel/grass for sandy rejoin tracks
    if (surface === 'gravel' || surface === 'grass') {
      this.dirtyTireTimer = 2.0;
    } else if (this.dirtyTireTimer > 0) {
      this.dirtyTireTimer = Math.max(0, this.dirtyTireTimer - dt);
    }

    // Only emit marks when moving on a drivable surface
    const canMark = speedKmh > 14 && surface !== 'grass';
    if (!canMark) {
      this.prevLeft = null;
      this.prevRight = null;
      this.prevRightVec = null;
      return;
    }

    const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(carQuat).normalize();
    const markY = roadHeightY + 0.055;

    // Rear left & rear right contact patch world positions
    const currLeft = new THREE.Vector3(0.76, 0, -1.66).applyQuaternion(carQuat).add(carPos);
    const currRight = new THREE.Vector3(-0.76, 0, -1.66).applyQuaternion(carQuat).add(carPos);
    currLeft.y = markY;
    currRight.y = markY;

    if (!this.prevLeft || !this.prevRight || !this.prevRightVec) {
      this.prevLeft = currLeft;
      this.prevRight = currRight;
      this.prevRightVec = rightVec;
      return;
    }

    const dist = currLeft.distanceTo(this.prevLeft);
    // Break trail if car teleported / reset
    if (dist > 6.0) {
      this.prevLeft = currLeft;
      this.prevRight = currRight;
      this.prevRightVec = rightVec;
      return;
    }

    // Emit segment every ~0.65m of travel for crisp continuous curves
    if (dist < 0.65) return;

    const hardAction =
      brake > 0.3 ||
      Math.abs(steerAngle) > 0.09 ||
      speedKmh > 140 ||
      this.dirtyTireTimer > 0;

    // Shade: deep dark rubber under braking/cornering, dusty brown after gravel, subtle grey-black on normal pass
    let r = 0.11;
    let g = 0.12;
    let b = 0.14;
    let halfW = 0.18;

    if (surface === 'gravel' || this.dirtyTireTimer > 0) {
      const dirt = surface === 'gravel' ? 1.0 : this.dirtyTireTimer / 2.0;
      r = THREE.MathUtils.lerp(0.08, 0.42, dirt);
      g = THREE.MathUtils.lerp(0.08, 0.35, dirt);
      b = THREE.MathUtils.lerp(0.09, 0.24, dirt);
      halfW = 0.21;
    } else if (brake > 0.35 || Math.abs(steerAngle) > 0.13) {
      // Heavy black rubber skid marks
      r = 0.03;
      g = 0.03;
      b = 0.04;
      halfW = 0.22;
    } else if (hardAction) {
      r = 0.07;
      g = 0.075;
      b = 0.085;
      halfW = 0.18;
    }

    this.writeQuad(this.prevLeft, currLeft, rightVec, halfW, r, g, b);
    this.writeQuad(this.prevRight, currRight, rightVec, halfW, r, g, b);

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;

    this.prevLeft = currLeft;
    this.prevRight = currRight;
    this.prevRightVec = rightVec;
  }

  public clear(): void {
    this.positions.fill(0);
    this.colors.fill(0);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.quadIdx = 0;
    this.prevLeft = null;
    this.prevRight = null;
    this.prevRightVec = null;
    this.dirtyTireTimer = 0;
  }
}
