import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CarSpec, ControlSettings, SurfaceType } from '../types';

export interface VehicleTelemetry {
  speedMs: number;
  speedKmh: number;
  gear: number; // 0 = N, 1..8
  gearLabel: string;
  gearChanged: boolean;
  rpm: number;
  rpmRatio: number;
  throttle: number;
  brake: number;
  steerAngle: number;
  drsActive: boolean;
  ersActive: boolean;
  ersPct: number;
  latG: number;
  longG: number;
  lateralSlipSpeed: number;
  tireTempC: number;
  tireWearPct: number;
  fuelPct: number;
  surface: SurfaceType;
  wheelRotations: [number, number, number, number];
  wheelPositionsY: [number, number, number, number];
  wheelGroundY: [number, number, number, number];
  frontWingDamage: number;
  rearWingDamage: number;
  chassisDamage: number;
  integrityPct: number;
}

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  steer: number;    // -1..1 (left = +1, right = -1)
  drsRequested: boolean;
  ersBoost?: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

const SURFACE_GRIP: Record<SurfaceType, number> = {
  asphalt: 1.0,
  wet_asphalt: 0.78,
  curb: 0.94,
  concrete: 0.90,
  gravel: 0.48,
  grass: 0.44,
};

const SURFACE_DRAG: Record<SurfaceType, number> = {
  asphalt: 0.0,
  wet_asphalt: 0.14,
  curb: 0.04,
  concrete: 0.02,
  gravel: 4.2,
  grass: 2.6,
};

const GEAR_SPEED_THRESHOLDS_KMH = [0, 72, 118, 162, 206, 248, 286, 318, 360];
const WHEELBASE_M = 3.1;

// Open-wheel keyboard steering curve timing (silky-smooth S-curve entry + high sensitivity)
const KB_LOW_SPEED_MS = 55 / 3.6;
const KB_HIGH_SPEED_MS = 230 / 3.6;
const KB_RISE_TIME_S = 0.16;
const KB_RETURN_TIME_S = 0.14;

export class RapierVehicle {
  public body: RAPIER.RigidBody;
  public collider: RAPIER.Collider;
  public spec: CarSpec;

  private world: RAPIER.World;
  private wheelOffsets: THREE.Vector3[] = [
    new THREE.Vector3(-0.84, 0.05, 1.55),   // FR (-X)
    new THREE.Vector3(0.84, 0.05, 1.55),    // FL (+X)
    new THREE.Vector3(-0.84, 0.05, -1.55),  // RR (-X)
    new THREE.Vector3(0.84, 0.05, -1.55),   // RL (+X)
  ];
  private wheelRadius = 0.355;
  private restLength = 0.30;

  private steerRamp = 0;         // -1..1 linear keyboard ramp
  private steerAngle = 0;        // road-wheel angle (rad, + = left, - = right)
  private throttleSmoothed = 0;
  private brakeSmoothed = 0;
  private wheelSpin = 0;
  private wheelPositionsY: [number, number, number, number] = [-0.22, -0.22, -0.22, -0.22];
  private wheelGroundY: [number, number, number, number] = [0.03, 0.03, 0.03, 0.03];

  private gear = 1;
  private prevGear = 1;
  private prevVel = new THREE.Vector3();
  private latG = 0;
  private longG = 0;
  private tireTempC = 72;
  private tireWearPct = 100;
  private fuelPct = 100;
  private drsActive = false;
  private ersPct = 100;
  private ersActive = false;

  public frontWingDamage = 0; // 0..1
  public rearWingDamage = 0;  // 0..1
  public chassisDamage = 0;   // 0..1

  constructor(world: RAPIER.World, spec: CarSpec, startPos: THREE.Vector3, startHeadingRad: number) {
    this.world = world;
    this.spec = spec;

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(startPos.x, startPos.y + 0.62, startPos.z)
      .setLinearDamping(0.008)
      .setAngularDamping(0.45); // Nimble chassis turn-in instead of heavy boat damping

    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), startHeadingRad);
    bodyDesc.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });

    this.body = world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.cuboid(1.0, 0.25, 2.7)
      .setTranslation(0, 0.16, 0.25)
      .setMass(spec.weightKg)
      .setFriction(0.15)
      .setRestitution(0.22);

    this.collider = world.createCollider(colliderDesc, this.body);
  }

  public resetTo(pos: THREE.Vector3, headingRad: number): void {
    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingRad);
    this.body.setTranslation({ x: pos.x, y: pos.y + 0.60, z: pos.z }, true);
    this.body.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steerRamp = 0;
    this.steerAngle = 0;
    this.throttleSmoothed = 0;
    this.brakeSmoothed = 0;
    this.gear = 1;
    this.prevGear = 1;
    this.prevVel.set(0, 0, 0);
    this.latG = 0;
    this.longG = 0;
    this.drsActive = false;
    this.ersActive = false;
    // Car damage is permanent for the entire race session (resetting to track does NOT repair damage)
  }

  /**
   * Full pit-crew service restoring damage, tires, and fuel to 100%.
   */
  public pitRepair(): void {
    this.repairBodyOnly();
    this.changeTires();
    this.refuel();
  }

  public repairBodyOnly(): void {
    this.frontWingDamage = 0;
    this.rearWingDamage = 0;
    this.chassisDamage = 0;
  }

  public changeTires(): void {
    this.tireWearPct = 100;
    this.tireTempC = 82;
  }

  public refuel(): void {
    this.fuelPct = 100;
  }

  public rechargeErs(): void {
    this.ersPct = 100;
  }

  public setResources(fuelPct: number, tireWearPct: number, ersPct?: number): void {
    this.fuelPct = THREE.MathUtils.clamp(fuelPct, 0, 100);
    this.tireWearPct = THREE.MathUtils.clamp(tireWearPct, 0, 100);
    if (typeof ersPct === 'number') {
      this.ersPct = THREE.MathUtils.clamp(ersPct, 0, 100);
    }
  }

  public getErsPct(): number {
    return Math.round(this.ersPct);
  }

  public getTireWearPct(): number {
    return Math.round(this.tireWearPct);
  }

  public getFuelPct(): number {
    return Math.round(this.fuelPct);
  }

  /**
   * Partial checkpoint repair: restores integrity by up to +15% (default 0.15)
   * proportionally across front wing, rear wing, and chassis damage.
   */
  public partialRepair(restoreFrac = 0.15): void {
    const currentDmg =
      this.frontWingDamage * 0.42 +
      this.rearWingDamage * 0.26 +
      this.chassisDamage * 0.32;
    if (currentDmg <= 0.0001) return;
    const targetDmg = Math.max(0, currentDmg - restoreFrac);
    const scale = targetDmg / currentDmg;
    this.frontWingDamage *= scale;
    this.rearWingDamage *= scale;
    this.chassisDamage *= scale;
  }

  public getIntegrityPct(): number {
    const weighted = this.frontWingDamage * 0.42 + this.rearWingDamage * 0.26 + this.chassisDamage * 0.32;
    return Math.max(0, Math.round((1 - THREE.MathUtils.clamp(weighted, 0, 1)) * 100));
  }

  public applyImpactDamage(
    closingSpeedMs: number,
    zone: 'front' | 'rear' | 'side'
  ): { addedDmg: number; wingBroken: boolean } {
    if (closingSpeedMs <= 3.8) {
      return { addedDmg: 0, wingBroken: false };
    }
    const prevFront = this.frontWingDamage;
    const prevRear = this.rearWingDamage;
    // Reduced overall damage levels so grazing contacts don't shred cars and normal bumps take many hits to smoke/fire
    const baseSev = THREE.MathUtils.clamp((closingSpeedMs - 3.8) / 135.0, 0.008, 0.105) / 1.15;
    const extremeBonus = closingSpeedMs > 45 ? Math.min(0.18, (closingSpeedMs - 45) / 185.0) : 0;
    const severity = baseSev + extremeBonus;

    if (zone === 'front') {
      this.frontWingDamage = THREE.MathUtils.clamp(this.frontWingDamage + severity * 0.85, 0, 1);
      this.chassisDamage = THREE.MathUtils.clamp(this.chassisDamage + severity * 0.48, 0, 1);
      this.rearWingDamage = THREE.MathUtils.clamp(this.rearWingDamage + severity * 0.22, 0, 1);
    } else if (zone === 'rear') {
      this.rearWingDamage = THREE.MathUtils.clamp(this.rearWingDamage + severity * 0.94, 0, 1);
      this.chassisDamage = THREE.MathUtils.clamp(this.chassisDamage + severity * 0.62, 0, 1);
      this.frontWingDamage = THREE.MathUtils.clamp(this.frontWingDamage + severity * 0.36, 0, 1);
    } else {
      this.chassisDamage = THREE.MathUtils.clamp(this.chassisDamage + severity * 0.72, 0, 1);
      this.frontWingDamage = THREE.MathUtils.clamp(this.frontWingDamage + severity * 0.40, 0, 1);
      this.rearWingDamage = THREE.MathUtils.clamp(this.rearWingDamage + severity * 0.36, 0, 1);
    }

    const crossedFrontSnap =
      (prevFront < 0.48 && this.frontWingDamage >= 0.48) ||
      (prevFront < 0.76 && this.frontWingDamage >= 0.76);
    const crossedRearSnap = prevRear < 0.75 && this.rearWingDamage >= 0.75;
    return {
      addedDmg: severity,
      wingBroken: crossedFrontSnap || crossedRearSnap,
    };
  }

  /**
   * S-curve input shaping + peak-slip-aware steering limit + self-aligning return
   * so full key hold always sits right on the front tyres' peak grip without washing out.
   */
  private computeAssistedSteerAngle(
    dt: number,
    rawSteer: number,
    forwardSpeed: number,
    vLatBody: number,
    yawRateY: number,
    surfaceGrip: number,
    sensitivity: number
  ): number {
    const absSpeed = Math.abs(forwardSpeed);

    // 1. Speed-shaped ramp: brisk hairpin response, silky-smooth high-speed arcs
    const u = THREE.MathUtils.clamp(
      (absSpeed - KB_LOW_SPEED_MS) / (KB_HIGH_SPEED_MS - KB_LOW_SPEED_MS),
      0,
      1
    );
    const s = u * u * (3 - 2 * u);
    const speedRateMult = 1.45 * Math.pow(0.84 / 1.45, s);
    const sensBoost = THREE.MathUtils.clamp(sensitivity, 0.5, 2.5);

    if (Math.abs(rawSteer) < 0.01) {
      // Silky-smooth S-curve return to center (zero snap)
      const returnStep = (dt / KB_RETURN_TIME_S) * Math.max(0.75, speedRateMult);
      if (Math.abs(this.steerRamp) <= returnStep) {
        this.steerRamp = 0;
      } else {
        this.steerRamp -= Math.sign(this.steerRamp) * returnStep;
      }
    } else {
      const isCounter = rawSteer * this.steerRamp < -0.02;
      const riseStep = (dt / KB_RISE_TIME_S) * (isCounter ? 2.1 : speedRateMult) * (0.8 + 0.25 * sensBoost);
      const diff = rawSteer - this.steerRamp;
      if (Math.abs(diff) <= riseStep) {
        this.steerRamp = rawSteer;
      } else {
        this.steerRamp += Math.sign(diff) * riseStep;
      }
    }

    // Double-eased quintic S-curve shaping for ultra-smooth onset & zero twitch
    const rAbs = Math.abs(this.steerRamp);
    const sCurved = Math.sign(this.steerRamp) * (rAbs * rAbs * rAbs * (rAbs * (rAbs * 6 - 15) + 10));

    // 2. Peak-slip-aware steering limit with higher responsive sensitivity
    const maxLockRad = 0.62; // 35.5 deg lock for effortless tight corners
    const frontSlipLat = vLatBody + yawRateY * (WHEELBASE_M * 0.5);
    const rearSlipLat = vLatBody - yawRateY * (WHEELBASE_M * 0.5);

    const speedFade = forwardSpeed > 0 ? THREE.MathUtils.clamp((absSpeed - 5) / 14, 0, 1) : 0;
    const frontTravelAngle = absSpeed > 3 ? Math.atan2(frontSlipLat, absSpeed) : 0;
    const rearTravelAngle = absSpeed > 3 ? Math.atan2(rearSlipLat, absSpeed) : 0;

    // Responsive peak slip target scaled by sensitivity
    const optimalSlipRad = THREE.MathUtils.degToRad(
      THREE.MathUtils.lerp(15.5, 10.5, THREE.MathUtils.clamp(absSpeed / 80, 0, 1))
    ) * (1.18 * THREE.MathUtils.clamp(sensBoost, 0.7, 2.2));

    let desiredSteer: number;
    if (Math.abs(sCurved) > 0.003) {
      const steerSign = Math.sign(sCurved);
      const gripLimitAngle = THREE.MathUtils.clamp(
        steerSign * frontTravelAngle + optimalSlipRad,
        0.11,
        maxLockRad
      );
      const lowSpeedAngle = Math.min(maxLockRad, maxLockRad * (0.9 + 0.1 * sensBoost));
      const effectiveLimit = THREE.MathUtils.lerp(lowSpeedAngle, gripLimitAngle, speedFade);

      const maxLatAccel = (38 + 0.011 * absSpeed * absSpeed) * surfaceGrip * (this.spec.handling / 90);
      const maxYawRate = (1.35 * maxLatAccel) / Math.max(7.0, absSpeed);
      const yawExcess = Math.max(0, steerSign * yawRateY - maxYawRate);
      const guardedLimit = Math.max(0.10, effectiveLimit - yawExcess * 0.16);

      desiredSteer = sCurved * guardedLimit;
    } else {
      // Gentle self-aligning return when keys released
      const selfAlign = THREE.MathUtils.clamp(rearTravelAngle * 0.68 - yawRateY * 0.055, -0.32, 0.32);
      desiredSteer = selfAlign * speedFade;
    }

    return THREE.MathUtils.clamp(desiredSteer, -maxLockRad, maxLockRad);
  }

  public step(
    dt: number,
    input: VehicleInput,
    surface: SurfaceType,
    controls: ControlSettings,
    canDrive: boolean,
    drsAllowed: boolean,
    wakeDragMultiplier = 1.0,
    wakeDownforceMultiplier = 1.0,
    wetness = 0,
    snowiness = 0
  ): VehicleTelemetry {
    const gas = canDrive ? input.throttle : 0;
    const brk = canDrive ? input.brake : 0;
    const rawSteer = canDrive ? THREE.MathUtils.clamp(input.steer, -1, 1) : 0;

    this.throttleSmoothed += (gas - this.throttleSmoothed) * Math.min(1, dt * 12);
    this.brakeSmoothed += (brk - this.brakeSmoothed) * Math.min(1, dt * 15);

    const t = this.body.translation();
    const r = this.body.rotation();
    const lv = this.body.linvel();
    const av = this.body.angvel();
    const pos = new THREE.Vector3(t.x, t.y, t.z);
    const quat = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const vel = new THREE.Vector3(lv.x, lv.y, lv.z);

    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat).normalize();

    const speedMs = vel.length();
    const speedKmh = speedMs * 3.6;
    const forwardSpeed = vel.dot(forward);
    const vLatBody = vel.dot(right);
    const lateralSlipSpeed = Math.abs(vLatBody);

    // Smooth G-force telemetry
    const accelVec = vel.clone().sub(this.prevVel).divideScalar(Math.max(0.001, dt));
    this.prevVel.copy(vel);
    const rawLongG = accelVec.dot(forward) / 9.81;
    const rawLatG = accelVec.dot(right) / 9.81;
    this.longG += (THREE.MathUtils.clamp(rawLongG, -6, 6) - this.longG) * Math.min(1, dt * 10);
    this.latG += (THREE.MathUtils.clamp(rawLatG, -6, 6) - this.latG) * Math.min(1, dt * 10);

    // DRS activation
    if (canDrive && input.drsRequested && drsAllowed && speedKmh > 120 && brk < 0.1) {
      this.drsActive = true;
    } else if (brk > 0.15 || !drsAllowed || speedKmh < 90) {
      this.drsActive = false;
    }

    // ERS MGU-K Overtake Boost deployment (Space / Shift) & kinetic braking harvest
    const wantsErs = Boolean(canDrive && input.ersBoost && gas > 0.25 && brk < 0.1);
    if (wantsErs && this.ersPct > 2) {
      this.ersActive = true;
      this.ersPct = Math.max(0, this.ersPct - 16.5 * dt);
    } else {
      this.ersActive = false;
      if (brk > 0.18 && speedKmh > 25) {
        this.ersPct = Math.min(100, this.ersPct + 24 * brk * dt);
      } else if (canDrive) {
        this.ersPct = Math.min(100, this.ersPct + 3.8 * dt);
      }
    }

    // Gearbox (Auto or Manual — braking stops the car without reversing)
    this.prevGear = this.gear;
    if (controls.transmission === 'manual') {
      if (input.shiftUp && this.gear < 8) this.gear++;
      if (input.shiftDown && this.gear > 1) this.gear--;
    } else {
      if (speedKmh < 4 && gas < 0.05) {
        this.gear = 1;
      } else {
        let targetG = 1;
        for (let g = 1; g <= 8; g++) {
          if (speedKmh >= GEAR_SPEED_THRESHOLDS_KMH[g - 1]) targetG = g;
        }
        this.gear = targetG;
      }
    }
    const gearChanged = this.gear !== this.prevGear;

    // Surface, tire wear & heavy smoke/fire handling degradation multiplier
    const integrity = this.getIntegrityPct();
    const isSmoking = integrity <= 68 && integrity >= 15;
    const isOnFire = integrity < 15;
    const smokeFireGripMult = isOnFire ? 0.80 : isSmoking ? 0.92 : 1.0;
    const smokeFirePowerMult = isOnFire ? 0.82 : isSmoking ? 0.93 : 1.0;
    const smokeFireBrakeMult = isOnFire ? 0.85 : isSmoking ? 0.94 : 1.0;

    const wearFactor = 0.85 + (this.tireWearPct / 100) * 0.15;
    const modeAssist = controls.physicsMode === 'arcade' ? 1.18 : 1.0;
    // Rain makes the road slippery; snow adds slushy slip AND extra rolling friction below
    const weatherGripMult = (1 - wetness * 0.24) * (1 - snowiness * 0.16);
    const surfaceGrip = SURFACE_GRIP[surface] * (this.spec.tireGrip / 90) * wearFactor * modeAssist * smokeFireGripMult * weatherGripMult;

    // Assisted steering computation with silky-smooth rack filtering
    const targetSteerAngle = this.computeAssistedSteerAngle(
      dt,
      rawSteer,
      forwardSpeed,
      vLatBody,
      av.y,
      surfaceGrip,
      controls.steeringSensitivity
    );
    this.steerAngle += (targetSteerAngle - this.steerAngle) * Math.min(1, dt * 13.5);

    // 4-Wheel Raycast Suspension Pass 1
    const downWorld = up.clone().negate();
    const springK = 36000;
    const damperC = 4800;
    const compressions: [number, number, number, number] = [0, 0, 0, 0];
    const inContact: [boolean, boolean, boolean, boolean] = [false, false, false, false];
    const worldAttaches: THREE.Vector3[] = [];
    let wheelsOnGround = 0;

    for (let i = 0; i < 4; i++) {
      const localOffset = this.wheelOffsets[i];
      const worldAttach = localOffset.clone().applyQuaternion(quat).add(pos);
      worldAttaches.push(worldAttach);

      const ray = new RAPIER.Ray(
        { x: worldAttach.x, y: worldAttach.y, z: worldAttach.z },
        { x: downWorld.x, y: downWorld.y, z: downWorld.z }
      );
      const maxRayDist = this.restLength + this.wheelRadius;
      const hit = this.world.castRay(ray, maxRayDist, true, undefined, undefined, this.collider);

      if (hit && hit.timeOfImpact <= maxRayDist) {
        inContact[i] = true;
        wheelsOnGround++;
        const suspLen = Math.max(0.05, hit.timeOfImpact - this.wheelRadius);
        compressions[i] = this.restLength - suspLen;
        this.wheelPositionsY[i] = localOffset.y - suspLen;
        this.wheelGroundY[i] = Math.max(0.03, worldAttach.y - hit.timeOfImpact + 0.03);
      } else {
        this.wheelPositionsY[i] = localOffset.y - this.restLength;
        this.wheelGroundY[i] = Math.max(0.03, worldAttach.y - maxRayDist + 0.03);
      }
    }

    // Anti-roll bar balance
    const arbFront = (compressions[0] - compressions[1]) * 12000;
    const arbRear = (compressions[2] - compressions[3]) * 12500;
    const arbTransfer = [arbFront, -arbFront, arbRear, -arbRear];

    this.body.resetForces(true);
    this.body.resetTorques(true);

    // 4-Wheel Forces Pass 2
    const comRaw = typeof this.body.worldCom === 'function' ? this.body.worldCom() : pos;
    for (let i = 0; i < 4; i++) {
      if (!inContact[i]) continue;
      const worldAttach = worldAttaches[i];
      const rx = worldAttach.x - comRaw.x;
      const ry = worldAttach.y - comRaw.y;
      const rz = worldAttach.z - comRaw.z;
      const wVel = new THREE.Vector3(
        vel.x + (av.y * rz - av.z * ry),
        vel.y + (av.z * rx - av.x * rz),
        vel.z + (av.x * ry - av.y * rx)
      );

      const suspVel = wVel.dot(up);
      let suspForce = springK * compressions[i] - damperC * suspVel + arbTransfer[i];
      if (surface === 'curb' && speedKmh > 40) {
        suspForce += Math.sin(performance.now() * 0.08 + i) * 420;
      }
      suspForce = Math.max(0, suspForce);

      const suspVec = up.clone().multiplyScalar(suspForce);
      this.body.addForceAtPoint(
        { x: suspVec.x, y: suspVec.y, z: suspVec.z },
        { x: worldAttach.x, y: worldAttach.y, z: worldAttach.z },
        true
      );

      // Tire axes (front wheels steer with Ackermann geometry)
      const isFront = i < 2;
      const wForward = forward.clone();
      const wRight = right.clone();
      if (isFront) {
        const ackermann = i === 0 ? (this.steerAngle < 0 ? 1.07 : 0.93) : (this.steerAngle > 0 ? 1.07 : 0.93);
        const steerQuat = new THREE.Quaternion().setFromAxisAngle(up, this.steerAngle * ackermann);
        wForward.applyQuaternion(steerQuat);
        wRight.applyQuaternion(steerQuat);
      }

      const vLong = wVel.dot(wForward);
      const vLat = wVel.dot(wRight);

      // High-grip F1 cornering curve (front wing damage & worn tires degrade grip realistically)
      const handlingScale = this.spec.handling / 90;
      const dmgGripFactor = isFront
        ? 1 - this.frontWingDamage * 0.24 - this.chassisDamage * 0.06
        : 1 - this.rearWingDamage * 0.14 - this.chassisDamage * 0.06;
      const tireHealthFrac = THREE.MathUtils.clamp(this.tireWearPct / 100, 0, 1);
      const tireGripFactor =
        tireHealthFrac >= 0.4
          ? 0.90 + ((tireHealthFrac - 0.4) / 0.6) * 0.10
          : 0.58 + (tireHealthFrac / 0.4) * 0.32;
      const peakGrip =
        Math.max(3600, suspForce) * (isFront ? 2.55 : 2.48) * surfaceGrip * handlingScale * dmgGripFactor * tireGripFactor;
      let latForce: number;
      if (Math.abs(vLong) < 3.0) {
        latForce = THREE.MathUtils.clamp(-vLat * 1100 * surfaceGrip, -peakGrip, peakGrip);
      } else {
        const slipAngle = Math.atan2(vLat, Math.abs(vLong));
        // Broad plateau Pacejka curve so front end keeps biting cleanly through apexes
        const pacejka = Math.sin(1.28 * Math.atan(7.5 * slipAngle));
        latForce = -pacejka * peakGrip;
      }

      // Longitudinal drive & brake force (with slipstream/overtake tow & ERS MGU-K electric boost)
      let longForce = 0;
      const wakeAdvantage = Math.max(0, 1.0 - wakeDragMultiplier);
      const ersTopBonus = this.ersActive ? 18 : 0;
      const maxSpeedMs =
        ((this.spec.maxSpeedKmh + (this.drsActive ? 20 : 0) + ersTopBonus + wakeAdvantage * 45) / 3.6) *
        (1 - snowiness * 0.20);

      if (gas > 0) {
        if (forwardSpeed < -0.25) {
          // Pressing accelerate while reversing brakes smoothly back to standstill first
          const brakePower = (this.spec.braking / 90) * (controls.abs ? 4600 : 5000);
          longForce += Math.min(brakePower * this.throttleSmoothed, -forwardSpeed * 2000);
        } else if (!isFront && forwardSpeed < maxSpeedMs) {
          const powerScale = (this.spec.powerHp / 1000) * (this.spec.acceleration / 90);
          const speedFrac = THREE.MathUtils.clamp(Math.max(0, forwardSpeed) / maxSpeedMs, 0, 1);
          const taper = Math.max(0.44, 1 - 0.52 * speedFrac);
          const tcFactor = controls.tractionControl && surfaceGrip < 0.75 ? 0.78 : 1.0;
          const slipstreamPull = 1.0 + wakeAdvantage * 0.6;
          const ersPull = this.ersActive ? 1.24 : 1.0;
          const fuelMult = this.fuelPct <= 0.1 ? 0.18 : 1.0; // Empty tank drops into limp mode
          const engineHealth = (1.0 - this.chassisDamage * 0.14) * smokeFirePowerMult * fuelMult;
          longForce += 12400 * powerScale * taper * this.throttleSmoothed * tcFactor * slipstreamPull * ersPull * engineHealth;
        }
      }

      if (brk > 0) {
        const brakePower = (this.spec.braking / 90) * (controls.abs ? 4600 : 5000) * smokeFireBrakeMult;
        if (forwardSpeed > 0.55) {
          // Moving forward: brake hard down to zero
          longForce -= Math.min(brakePower * this.brakeSmoothed, forwardSpeed * 1900);
        } else if (!isFront && canDrive && gas < 0.1) {
          // Stopped or already moving backwards: drive in Reverse (up to ~68 km/h)
          const maxReverseMs = 19.0;
          if (forwardSpeed > -maxReverseMs) {
            const revFrac = THREE.MathUtils.clamp(-Math.min(0, forwardSpeed) / maxReverseMs, 0, 1);
            const revTaper = Math.max(0.32, 1 - 0.65 * revFrac);
            longForce -= 6800 * revTaper * this.brakeSmoothed;
          }
        }
      }

      // Rolling resistance + surface drag (snow adds heavy slush/friction drag so car moves slower!)
      longForce -= vLong * (2.2 + SURFACE_DRAG[surface] * 65 + snowiness * 44);

      const forcePoint = worldAttach.clone();
      forcePoint.y = THREE.MathUtils.lerp(worldAttach.y, pos.y + 0.08, 0.72);
      const totalWheelForce = wForward.multiplyScalar(longForce).add(wRight.multiplyScalar(latForce));
      this.body.addForceAtPoint(
        { x: totalWheelForce.x, y: totalWheelForce.y, z: totalWheelForce.z },
        { x: forcePoint.x, y: forcePoint.y, z: forcePoint.z },
        true
      );
    }

    // Crisp & Silky-Smooth F1 Bicycle Yaw Authority (works cleanly both forward and in reverse!)
    const absFwdSpeed = Math.abs(forwardSpeed);
    if (wheelsOnGround >= 2 && absFwdSpeed > 0.8) {
      const sensScale = 0.85 + 0.35 * THREE.MathUtils.clamp(controls.steeringSensitivity, 0.5, 2.5);
      const handlingBalance = (this.spec.handling / 90) * surfaceGrip * sensScale;
      const maxLatAccel = (38 + 0.0115 * absFwdSpeed * absFwdSpeed) * handlingBalance * (controls.physicsMode === 'arcade' ? 1.2 : 1.0);
      const maxYawRate = maxLatAccel / Math.max(5.5, absFwdSpeed);

      const idealYawRate = THREE.MathUtils.clamp(
        (forwardSpeed / WHEELBASE_M) * Math.tan(this.steerAngle) * 1.62,
        -maxYawRate,
        maxYawRate
      );
      const yawError = idealYawRate - av.y;
      const yawGain = controls.physicsMode === 'arcade' ? 10500 : 8800;
      const instabilityWobble = isOnFire
        ? Math.sin(performance.now() * 0.012) * 1400
        : isSmoking
        ? Math.sin(performance.now() * 0.008) * 600
        : 0;
      const yawTorque = THREE.MathUtils.clamp(yawError * yawGain + instabilityWobble, -26000, 26000);
      this.body.addTorque({ x: 0, y: yawTorque, z: 0 }, true);
    }

    // Ground-effect Aerodynamic Downforce & Drag (wing & bodywork damage reduces downforce and adds aero drag)
    if (wheelsOnGround > 0) {
      const aeroHealth = 1.0 - this.frontWingDamage * 0.18 - this.rearWingDamage * 0.15;
      const downforceCoeff = (this.spec.downforce / 90) * (this.drsActive ? 0.90 : 1.22) * wakeDownforceMultiplier * aeroHealth;
      const downforce = Math.min(32000, speedMs * speedMs * 3.8 * downforceCoeff);
      const dfVec = up.clone().multiplyScalar(-downforce);
      this.body.addForce({ x: dfVec.x, y: dfVec.y, z: dfVec.z }, true);
    }

    const dmgDragMult = 1.0 + this.frontWingDamage * 0.08 + this.rearWingDamage * 0.16 + this.chassisDamage * 0.12;
    const dragCoeff = (this.drsActive ? 0.19 : 0.26) * wakeDragMultiplier * dmgDragMult;
    const aeroDrag = vel.clone().multiplyScalar(-speedMs * dragCoeff);
    this.body.addForce({ x: aeroDrag.x, y: aeroDrag.y, z: aeroDrag.z }, true);

    // Gentle standstill damping only when no throttle or reverse/brake input is held
    const postLv = this.body.linvel();
    const postVel = new THREE.Vector3(postLv.x, postLv.y, postLv.z);
    const postForwardSpeed = postVel.dot(forward);
    if (gas < 0.05 && brk < 0.05 && Math.abs(postForwardSpeed) < 0.15) {
      this.body.setLinvel(
        { x: postLv.x * 0.82, y: postLv.y, z: postLv.z * 0.82 },
        true
      );
    }

    // Keep pitch/roll smoothly upright
    if (up.y < 0.72) {
      this.body.setAngvel({ x: 0, y: av.y, z: 0 }, true);
    }

    // Wheel spin visual
    this.wheelSpin += (forwardSpeed / this.wheelRadius) * dt;

    // Tire wear (~1.5 laps = ~5,100m) & fuel (~2.0 laps = ~6,800m) simulation
    const targetTemp = 68 + Math.min(48, speedKmh * 0.14 + Math.abs(this.steerRamp) * 14);
    this.tireTempC += (targetTemp - this.tireTempC) * dt * 0.25;
    if (canDrive && speedMs > 1.5) {
      const distStepM = speedMs * dt;
      const tireDistM = 10200; // 3.0 laps per set of tires
      const fuelDistM = 10200; // 3.0 laps per full tank
      const offTrackMult = surface === 'gravel' || surface === 'grass' ? 2.2 : 1.0;
      const tireWearDrop = (distStepM / tireDistM) * (90 + Math.abs(this.steerRamp) * 28) * offTrackMult;
      const fuelDrop = (distStepM / fuelDistM) * (70 + this.throttleSmoothed * 50);
      this.tireWearPct = Math.max(0, this.tireWearPct - tireWearDrop);
      this.fuelPct = Math.max(0, this.fuelPct - fuelDrop);
    }

    // RPM calculation
    let rpmRatio = 0.14;
    if (speedKmh > 2) {
      const gMin = GEAR_SPEED_THRESHOLDS_KMH[this.gear - 1] || 0;
      const gMax = GEAR_SPEED_THRESHOLDS_KMH[this.gear] || 340;
      rpmRatio = THREE.MathUtils.clamp(0.32 + ((speedKmh - gMin) / Math.max(20, gMax - gMin)) * 0.66, 0.16, 0.99);
    } else if (gas > 0.1 && !canDrive) {
      rpmRatio = 0.68 + Math.sin(performance.now() * 0.04) * 0.06;
    }

    const isReversing = forwardSpeed < -0.35 || (forwardSpeed <= 0.15 && brk > 0.1 && gas < 0.05 && canDrive);
    if (isReversing) {
      rpmRatio = THREE.MathUtils.clamp(0.24 + (Math.abs(forwardSpeed) / 19.0) * 0.62, 0.20, 0.92);
    }
    const rpm = Math.round(3500 + rpmRatio * 11500);
    const gearLabel = isReversing ? 'R' : this.gear === 0 ? 'N' : String(this.gear);

    return {
      speedMs,
      speedKmh: Math.round(speedKmh),
      gear: this.gear,
      gearLabel,
      gearChanged,
      rpm,
      rpmRatio,
      throttle: this.throttleSmoothed,
      brake: this.brakeSmoothed,
      steerAngle: this.steerAngle,
      drsActive: this.drsActive,
      ersActive: this.ersActive,
      ersPct: Math.round(this.ersPct),
      latG: this.latG,
      longG: this.longG,
      lateralSlipSpeed,
      tireTempC: Math.round(this.tireTempC),
      tireWearPct: Math.round(this.tireWearPct),
      fuelPct: Math.round(this.fuelPct),
      surface,
      wheelRotations: [this.wheelSpin, this.wheelSpin, this.wheelSpin, this.wheelSpin],
      wheelPositionsY: [...this.wheelPositionsY] as [number, number, number, number],
      wheelGroundY: [...this.wheelGroundY] as [number, number, number, number],
      frontWingDamage: this.frontWingDamage,
      rearWingDamage: this.rearWingDamage,
      chassisDamage: this.chassisDamage,
      integrityPct: this.getIntegrityPct(),
    };
  }
}
