import * as THREE from 'three';
import { CameraMode } from '../types';

export class CameraController {
  public mode: CameraMode = 'chase';
  private smoothPos = new THREE.Vector3();
  private smoothLook = new THREE.Vector3();
  private chaseDistance = 6.2;
  private frontDistance = 6.0;
  private topHeight = 36;
  private cockpitFov = 68;
  private initialized = false;
  private shakeIntensity = 0;
  private smoothRoll = 0;

  public triggerShake(intensity: number): void {
    this.shakeIntensity = Math.min(0.45, Math.max(this.shakeIntensity, intensity));
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'cockpit', 'front', 'top'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    return this.mode;
  }

  public setCockpitFov(fov: number): void {
    this.cockpitFov = THREE.MathUtils.clamp(fov, 52, 90);
  }

  public adjustZoom(deltaY: number): void {
    const step = Math.sign(deltaY);
    if (this.mode === 'chase') {
      this.chaseDistance = THREE.MathUtils.clamp(this.chaseDistance + step * 0.5, 4.0, 11.0);
    } else if (this.mode === 'front') {
      this.frontDistance = THREE.MathUtils.clamp(this.frontDistance + step * 0.6, 3.8, 12.0);
    } else if (this.mode === 'top') {
      this.topHeight = THREE.MathUtils.clamp(this.topHeight + step * 3.0, 16, 75);
    } else {
      this.cockpitFov = THREE.MathUtils.clamp(this.cockpitFov + step * 2, 52, 90);
    }
  }

  public snapTo(carPos: THREE.Vector3, carQuat: THREE.Quaternion): void {
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(carQuat).normalize();
    this.smoothPos.copy(carPos).addScaledVector(forward, -this.chaseDistance).add(new THREE.Vector3(0, 2.2, 0));
    this.smoothLook.copy(carPos).addScaledVector(forward, 10).add(new THREE.Vector3(0, 0.6, 0));
    this.initialized = true;
  }

  public update(
    camera: THREE.PerspectiveCamera,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    speedMs: number,
    throttle: number,
    brake: number,
    dt: number,
    latG = 0,
    longG = 0,
    onCurb = false,
    ersActive = false
  ): void {
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(carQuat).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(carQuat).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(carQuat).normalize();

    if (!this.initialized) {
      this.snapTo(carPos, carQuat);
    }

    // Decay collision shake smoothly & compute curb rumble vibration
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.45);
    const nowT = performance.now();
    const curbJolt = onCurb && speedMs > 12 ? Math.sin(nowT * 0.24) * 0.022 * Math.min(1, speedMs / 50) : 0;
    const shakeX = this.shakeIntensity > 0.002 ? (Math.sin(nowT * 0.19) * 0.16 * this.shakeIntensity) : 0;
    const shakeY = this.shakeIntensity > 0.002 ? (Math.cos(nowT * 0.27) * 0.14 * this.shakeIntensity) : 0;

    // Smooth dynamic G-force cornering roll
    const targetRoll = THREE.MathUtils.clamp(latG * 0.011, -0.042, 0.042);
    this.smoothRoll += (targetRoll - this.smoothRoll) * Math.min(1, dt * 8);

    if (this.mode === 'chase') {
      const speedPullback = Math.min(1.35, (speedMs / 90) * 1.35) + (ersActive ? 0.38 : 0);
      const roadBuzz = speedMs > 8 ? Math.sin(nowT * 0.065) * 0.006 * Math.min(1, speedMs / 70) : 0;
      const gShiftLat = THREE.MathUtils.clamp(-latG * 0.19, -0.62, 0.62);
      const brakeDiveY = THREE.MathUtils.clamp(-longG * 0.045, -0.15, 0.13);
      const desiredPos = carPos.clone()
        .addScaledVector(forward, -(this.chaseDistance + speedPullback))
        .addScaledVector(right, gShiftLat + shakeX)
        .add(new THREE.Vector3(0, 1.62 + roadBuzz + curbJolt + brakeDiveY + shakeY, 0));
      const desiredLook = carPos.clone()
        .addScaledVector(forward, 12.5)
        .addScaledVector(right, -gShiftLat * 0.42)
        .add(new THREE.Vector3(0, 0.46 + brakeDiveY * 0.5, 0));

      this.smoothPos.lerp(desiredPos, Math.min(1, dt * 8.5));
      this.smoothLook.lerp(desiredLook, Math.min(1, dt * 12));
      camera.position.copy(this.smoothPos);
      camera.lookAt(this.smoothLook);
      camera.rotateZ(this.smoothRoll * 1.1);

      const targetFov = 60 + Math.min(14, (speedMs / 90) * 14) + (ersActive ? 5.0 : 0);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 7);
      camera.updateProjectionMatrix();
      return;
    }

    if (this.mode === 'cockpit') {
      // Driver visor/eye height cleanly above Halo arch with dynamic G-force head sway & curb rattle
      const gOffsetZ = (brake - throttle) * 0.032 + THREE.MathUtils.clamp(-longG * 0.012, -0.04, 0.04);
      const gOffsetX = THREE.MathUtils.clamp(-latG * 0.014, -0.055, 0.055);
      const roadBuzz = speedMs > 8 ? Math.sin(nowT * 0.075) * 0.0035 * Math.min(1, speedMs / 75) : 0;
      const desiredPos = carPos.clone()
        .addScaledVector(forward, 0.16 + gOffsetZ)
        .addScaledVector(right, gOffsetX + shakeX * 0.35)
        .addScaledVector(up, 0.52 + roadBuzz + curbJolt * 0.75 + shakeY * 0.35);
      const desiredLook = carPos.clone()
        .addScaledVector(forward, 22)
        .addScaledVector(right, -gOffsetX * 12)
        .addScaledVector(up, -0.45 + curbJolt * 2.0);

      camera.position.copy(desiredPos);
      camera.lookAt(desiredLook);
      camera.rotateZ(this.smoothRoll * 0.85);

      const targetFov = this.cockpitFov + Math.min(8, (speedMs / 90) * 8) + (ersActive ? 4.0 : 0);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
      return;
    }

    if (this.mode === 'front') {
      const desiredPos = carPos.clone()
        .addScaledVector(forward, this.frontDistance)
        .add(new THREE.Vector3(0, 1.65, 0));
      const desiredLook = carPos.clone()
        .addScaledVector(forward, 0.4)
        .add(new THREE.Vector3(0, 0.45, 0));

      this.smoothPos.lerp(desiredPos, Math.min(1, dt * 10));
      this.smoothLook.lerp(desiredLook, Math.min(1, dt * 14));
      camera.position.copy(this.smoothPos);
      camera.lookAt(this.smoothLook);

      camera.fov += (56 - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
      return;
    }

    // Top View
    const desiredPos = carPos.clone()
      .addScaledVector(forward, 6.0)
      .add(new THREE.Vector3(0, this.topHeight, 0));
    const desiredLook = carPos.clone().addScaledVector(forward, 8.0);

    this.smoothPos.lerp(desiredPos, Math.min(1, dt * 8));
    this.smoothLook.lerp(desiredLook, Math.min(1, dt * 12));
    camera.position.copy(this.smoothPos);
    camera.lookAt(this.smoothLook);

    camera.fov += (54 - camera.fov) * Math.min(1, dt * 8);
    camera.updateProjectionMatrix();
  }
}
