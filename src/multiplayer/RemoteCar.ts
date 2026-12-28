import * as THREE from 'three';
import { buildFormulaCarMesh, FormulaCarVisuals } from '../vehicles/FormulaCarMesh';
import { buildTowTruckMesh, TowTruckVisuals } from '../vehicles/TowTruckMesh';
import { getCarSpecById } from '../vehicles/CarCatalog';
import { CarSnapshot, NetPlayerInfo, unpackSnapshot } from './protocol';

const UP = new THREE.Vector3(0, 1, 0);
const WHEEL_AXIS = new THREE.Vector3(1, 0, 0);

/**
 * A friend's car driven over the network. Snapshots arrive ~20 Hz; between them we extrapolate along
 * the car's velocity and smooth toward the target so the car glides instead of stuttering.
 */
export class RemoteCar {
  public readonly peerId: string;
  public readonly name: string;
  public readonly color: string;
  public readonly visuals: FormulaCarVisuals;

  public position = new THREE.Vector3();
  public quaternion = new THREE.Quaternion();
  public speedMs = 0;
  public totalProgress = 0;
  public lap = 1;
  public finished = false;
  public finishTimeSec = 0;
  public hasState = false;
  public frontDamage = 0;
  public rearDamage = 0;
  public bodyDamage = 0;
  public totalDamage = 0;
  public tireWearPct = 100;
  public isTowed = false;

  private readonly scene: THREE.Scene;
  private towTruck: TowTruckVisuals | null = null;
  private towWheelSpin = 0;
  private target = new THREE.Vector3();
  private targetQuat = new THREE.Quaternion();
  private targetSteer = 0;
  private steer = 0;
  private wheelSpin = 0;
  private lastSnapMs = 0;
  private fwd = new THREE.Vector3();

  constructor(scene: THREE.Scene, info: NetPlayerInfo, spawn: THREE.Vector3, heading: number) {
    this.scene = scene;
    this.peerId = info.peerId;
    this.name = info.name;
    this.color = info.customization.primaryColor;
    this.visuals = buildFormulaCarMesh(getCarSpecById(info.carId));
    this.visuals.applyCustomization(info.customization);
    this.visuals.helmetGroup.visible = true;
    scene.add(this.visuals.root);
    scene.add(this.visuals.contactShadow);
    this.visuals.wheels.forEach((w) => scene.add(w));

    this.position.copy(spawn);
    this.target.copy(spawn);
    this.quaternion.setFromAxisAngle(UP, heading);
    this.targetQuat.copy(this.quaternion);
    this.syncMeshes();
  }

  applySnapshot(packed: number[], nowMs: number): void {
    const s: CarSnapshot | null = unpackSnapshot(packed);
    if (!s) return;
    this.target.set(s.px, s.py, s.pz);
    this.targetQuat.set(s.qx, s.qy, s.qz, s.qw).normalize();
    this.speedMs = s.speed;
    this.totalProgress = s.prog;
    this.lap = s.lap;
    this.targetSteer = s.steer;
    this.frontDamage = s.frontDmg ?? 0;
    this.rearDamage = s.rearDmg ?? 0;
    this.bodyDamage = s.bodyDmg ?? 0;
    this.totalDamage = this.frontDamage * 0.42 + this.rearDamage * 0.26 + this.bodyDamage * 0.32;
    this.visuals.setDamageState(this.frontDamage, this.rearDamage, this.bodyDamage);
    this.tireWearPct = s.tireWear ?? 100;
    this.visuals.setTireWearVisual(this.tireWearPct, this.totalDamage);
    this.isTowed = Boolean(s.towed);
    this.lastSnapMs = nowMs;
    if (!this.hasState) {
      // First packet: snap so the car doesn't slide in from the spawn point.
      this.position.copy(this.target);
      this.quaternion.copy(this.targetQuat);
      this.hasState = true;
    }
  }

  update(dt: number, nowMs: number): void {
    if (this.hasState) {
      // Extrapolate up to 250 ms past the last packet along the car's heading.
      const ageSec = Math.min(0.25, Math.max(0, (nowMs - this.lastSnapMs) / 1000));
      this.fwd.set(0, 0, 1).applyQuaternion(this.targetQuat);
      const predicted = this.target.clone().addScaledVector(this.fwd, this.speedMs * ageSec);

      // Teleport if hopelessly far (reset to track, big lag spike); otherwise smooth toward prediction.
      if (this.position.distanceToSquared(predicted) > 30 * 30) {
        this.position.copy(predicted);
        this.quaternion.copy(this.targetQuat);
      } else {
        const k = 1 - Math.exp(-dt * 14);
        this.position.lerp(predicted, k);
        this.quaternion.slerp(this.targetQuat, k);
      }
      this.steer += (this.targetSteer - this.steer) * Math.min(1, dt * 12);
    }
    this.wheelSpin += (this.speedMs / 0.355) * dt;
    this.visuals.setWheelBlur(Math.abs(this.speedMs) * 3.6);
    this.visuals.brakeLightMat.emissiveIntensity = this.speedMs < -0.4 ? 2.6 : 0.65;
    if (this.isTowed) {
      if (!this.towTruck) {
        this.towTruck = buildTowTruckMesh();
        this.scene.add(this.towTruck.root);
      }
      this.towTruck.setVisible(true);
      this.fwd.set(0, 0, 1).applyQuaternion(this.quaternion);
      this.fwd.y = 0;
      const fLen = Math.hypot(this.fwd.x, this.fwd.z) || 1;
      const fx = this.fwd.x / fLen;
      const fz = this.fwd.z / fLen;
      this.towTruck.root.position.set(this.position.x + fx * 6.4, 0, this.position.z + fz * 6.4);
      this.towTruck.root.rotation.y = Math.atan2(fx, fz);
      this.towTruck.cable.position.set(0, 0.44, -3.55);
      this.towTruck.cable.scale.set(1, 1, 1.85);
      this.towWheelSpin += (Math.max(0, this.speedMs) / 0.48) * dt;
      this.towTruck.updateBeacon(nowMs * 0.001, this.towWheelSpin);
    } else if (this.towTruck) {
      this.towTruck.setVisible(false);
    }
    this.syncMeshes();
  }

  setVisible(visible: boolean): void {
    this.visuals.root.visible = visible;
    this.visuals.contactShadow.visible = visible;
    this.visuals.wheels.forEach((w) => (w.visible = visible));
    if (this.towTruck) this.towTruck.setVisible(visible && this.isTowed);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.visuals.root);
    scene.remove(this.visuals.contactShadow);
    this.visuals.wheels.forEach((w) => scene.remove(w));
    if (this.towTruck) {
      scene.remove(this.towTruck.root);
      this.towTruck = null;
    }
  }

  private syncMeshes(): void {
    const v = this.visuals;
    v.root.position.copy(this.position);
    v.root.quaternion.copy(this.quaternion);

    const yaw = new THREE.Euler().setFromQuaternion(this.quaternion, 'YXZ').y;
    v.contactShadow.position.set(this.position.x, 0.036, this.position.z);
    v.contactShadow.rotation.set(-Math.PI / 2, 0, yaw);

    const spinQ = new THREE.Quaternion().setFromAxisAngle(WHEEL_AXIS, this.wheelSpin);
    const steerQ = new THREE.Quaternion().setFromAxisAngle(UP, this.steer);
    for (let i = 0; i < 4; i++) {
      const wPos = v.wheelRestOffsets[i].clone().applyQuaternion(this.quaternion).add(this.position);
      wPos.y = 0.03 + v.wheelRadii[i];
      v.wheels[i].position.copy(wPos);
      const q = this.quaternion.clone();
      if (i < 2) q.multiply(steerQ); // front wheels steer
      const camberQ = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        v.wheelDamageCamber[i]
      );
      v.wheels[i].quaternion.copy(q).multiply(camberQ).multiply(spinQ);
    }
  }
}
