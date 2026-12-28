import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CarSpec, DifficultyLevel } from '../types';
import { CircuitBuildResult, TRACK_SAMPLES } from '../tracks/CircuitBuilder';
import { buildFormulaCarMesh, FormulaCarVisuals } from '../vehicles/FormulaCarMesh';

const DIFFICULTY_SPEED_SCALE: Record<DifficultyLevel, number> = {
  beginner: 0.92,
  intermediate: 1.08,
  professional: 1.18,
  expert: 1.28,
};

export interface PlayerObstructionTarget {
  position: THREE.Vector3;
  speedMs: number;
  lateralOffset: number;
  progressIdx: number;
}

export interface AiRacer {
  id: string;
  name: string;
  team: string;
  visuals: FormulaCarVisuals;
  body?: RAPIER.RigidBody;
  progressIdx: number;
  lateralOffset: number;
  targetLateralOffset: number;
  speedMs: number;
  lap: number;
  totalProgress: number;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  wheelSpin: number;
  mistakeTimer: number;
  frontDamage: number;
  rearDamage: number;
  bodyDamage: number;
  applyImpactDamage: (closingSpeedMs: number, zone: 'front' | 'rear' | 'side') => void;
  update: (
    dt: number,
    canDrive: boolean,
    allRacers: AiRacer[],
    wetness: number,
    playerTarget?: PlayerObstructionTarget,
    extraTargets?: PlayerObstructionTarget[],
    snowiness?: number
  ) => void;
  /** Multiplayer clients: place this AI car exactly where the host simulated it. */
  applyNetState: (
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    speedMs: number,
    totalProgress: number,
    lap: number,
    dt: number,
    frontDmg?: number,
    rearDmg?: number,
    bodyDmg?: number
  ) => void;
  syncKinematicCollider: () => void;
  applyCollisionState: (newPos: THREE.Vector3, newSpeedMs: number) => void;
  syncVisuals: () => void;
  dispose: (scene: THREE.Scene, world?: RAPIER.World | null) => void;
}

const AI_NAMES = [
  'L. Hamilton', 'M. Verstappen', 'C. Leclerc', 'L. Norris', 'F. Alonso',
  'O. Piastri', 'G. Russell', 'C. Sainz', 'S. Perez', 'Y. Tsunoda',
  'P. Gasly', 'E. Ocon', 'A. Albon', 'N. Hulkenberg', 'V. Bottas',
  'L. Stroll', 'K. Magnussen', 'G. Zhou', 'F. Colapinto',
];

export function createAiRacers(
  scene: THREE.Scene,
  circuit: CircuitBuildResult,
  specs: CarSpec[],
  count: number,
  difficulty: DifficultyLevel,
  world?: RAPIER.World,
  isChampionship = false
): AiRacer[] {
  const racers: AiRacer[] = [];
  // Championship rounds boost AI race pace significantly for a fierce title challenge
  const diffScale = DIFFICULTY_SPEED_SCALE[difficulty] * (isChampionship ? 1.10 : 1.0);

  for (let i = 0; i < count; i++) {
    const spec = specs[i % specs.length];
    const visuals = buildFormulaCarMesh(spec);
    const custom = {
      ...spec.defaultCustomization,
      racingNumber: String(10 + i),
    };
    visuals.applyCustomization(custom);
    scene.add(visuals.root);
    scene.add(visuals.contactShadow);
    visuals.wheels.forEach((w) => scene.add(w));

    // Slots 0..count-1 belong strictly to AI so Player at slot `count` never overlaps at start
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? -1 : 1;
    const stagger = col > 0 ? -1 : 0;
    const startIdx = (circuit.startIdx - 3 - row * 3 + stagger + TRACK_SAMPLES) % TRACK_SAMPLES;
    const pt = circuit.points[startIdx];

    const lateralOffset = col * 3.2;
    const position = pt.pos.clone().addScaledVector(pt.normal, lateralOffset);
    position.y += 0.55;

    const heading = Math.atan2(pt.tangent.x, pt.tangent.z);
    const quaternion = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);

    let body: RAPIER.RigidBody | undefined;
    if (world) {
      const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(position.x, position.y, position.z)
        .setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
      body = world.createRigidBody(bodyDesc);
      const colliderDesc = RAPIER.ColliderDesc.cuboid(1.0, 0.25, 2.7)
        .setTranslation(0, 0.16, 0.25)
        .setFriction(0.18)
        .setRestitution(0.22);
      world.createCollider(colliderDesc, body);
    }

    const skillJitter = 0.97 + (i % 5) * 0.014;
    let progressFloat = startIdx;
    let launchDelay = 0.04 + (i % 4) * 0.035;
    let raceTime = 0;
    let lateralVel = 0;
    let laneChangeCooldown = 0;
    const gridLane = lateralOffset;
    const LAUNCH_HOLD_SEC = 3.5;

    const racer: AiRacer = {
      id: `ai-${i}`,
      name: AI_NAMES[i % AI_NAMES.length],
      team: spec.team,
      visuals,
      body,
      progressIdx: startIdx,
      lateralOffset,
      targetLateralOffset: lateralOffset,
      speedMs: 0,
      lap: 1,
      totalProgress: -(row * 3 + (col > 0 ? 0.5 : 0)),
      position,
      quaternion,
      wheelSpin: 0,
      mistakeTimer: 10 + Math.random() * 16,
      frontDamage: 0,
      rearDamage: 0,
      bodyDamage: 0,
      applyImpactDamage(closingSpeedMs: number, zone: 'front' | 'rear' | 'side') {
        if (closingSpeedMs <= 3.8) return;
        // Reduced overall damage parity with player car
        const sev = THREE.MathUtils.clamp((closingSpeedMs - 3.8) / 135.0, 0.008, 0.105);
        if (zone === 'front') {
          this.frontDamage = THREE.MathUtils.clamp(this.frontDamage + sev * 0.85, 0, 1);
          this.bodyDamage = THREE.MathUtils.clamp(this.bodyDamage + sev * 0.48, 0, 1);
          this.rearDamage = THREE.MathUtils.clamp(this.rearDamage + sev * 0.22, 0, 1);
        } else if (zone === 'rear') {
          this.rearDamage = THREE.MathUtils.clamp(this.rearDamage + sev * 0.94, 0, 1);
          this.bodyDamage = THREE.MathUtils.clamp(this.bodyDamage + sev * 0.62, 0, 1);
          this.frontDamage = THREE.MathUtils.clamp(this.frontDamage + sev * 0.36, 0, 1);
        } else {
          this.bodyDamage = THREE.MathUtils.clamp(this.bodyDamage + sev * 0.72, 0, 1);
          this.frontDamage = THREE.MathUtils.clamp(this.frontDamage + sev * 0.40, 0, 1);
          this.rearDamage = THREE.MathUtils.clamp(this.rearDamage + sev * 0.36, 0, 1);
        }
        this.visuals.setDamageState(this.frontDamage, this.rearDamage, this.bodyDamage);
      },
      update(
        dt: number,
        canDrive: boolean,
        allRacers: AiRacer[],
        wetness: number,
        playerTarget?: PlayerObstructionTarget,
        extraTargets?: PlayerObstructionTarget[],
        snowiness = 0
      ) {
        if (!canDrive) {
          syncAiMeshes(this);
          return;
        }

        raceTime += dt;
        if (laneChangeCooldown > 0) {
          laneChangeCooldown = Math.max(0, laneChangeCooldown - dt);
        }

        // Realistic grid reaction stagger before AI drops the clutch
        if (launchDelay > 0) {
          launchDelay = Math.max(0, launchDelay - dt);
          syncAiMeshes(this);
          return;
        }

        const inLaunchPhase = raceTime < LAUNCH_HOLD_SEC;

        // Look ahead for corner curvature with realistic high-downforce F1 cornering speeds
        const lookAheadIdx = (Math.floor(progressFloat) + 18) % TRACK_SAMPLES;
        const aheadCurv = Math.abs(circuit.points[lookAheadIdx].curvature);
        const cornerCapMs = aheadCurv > 0.012 ? 62 : aheadCurv > 0.006 ? 80 : 124;
        const cornerDiffFactor = Math.min(1.22, 0.88 + diffScale * 0.24);
        const wetFactor = (1 - wetness * 0.22) * (1 - snowiness * 0.22);

        // Occasional minor mistake on beginner only (never during launch or when player is attacking)
        const playerNear = playerTarget && playerTarget.position.distanceToSquared(this.position) < 400;
        if (!inLaunchPhase) {
          this.mistakeTimer -= dt;
          if (this.mistakeTimer <= 0) {
            this.mistakeTimer = 14 + Math.random() * 18;
            if (!playerNear && laneChangeCooldown <= 0) {
              if (difficulty === 'beginner') {
                this.targetLateralOffset = THREE.MathUtils.clamp(
                  this.targetLateralOffset + (Math.random() - 0.5) * 3.6,
                  -5.8,
                  5.8
                );
              } else {
                this.targetLateralOffset = (Math.random() - 0.5) * 2.4;
              }
              laneChangeCooldown = 1.4;
            }
          }
        }

        const aiTotalDmg = this.frontDamage * 0.42 + this.rearDamage * 0.26 + this.bodyDamage * 0.32;
        const aiIsOnFire = aiTotalDmg > 0.85;
        const aiIsSmoking = !aiIsOnFire && aiTotalDmg >= 0.32;
        const aiDmgSpeedMult = aiIsOnFire ? 0.68 : aiIsSmoking ? 0.86 : 1.0;
        const aiDmgAccelMult = aiIsOnFire ? 0.66 : aiIsSmoking ? 0.84 : 1.0;
        const aiDmgFactor = (1.0 - (this.frontDamage * 0.09 + this.rearDamage * 0.07 + this.bodyDamage * 0.08)) * aiDmgSpeedMult;
        let targetSpeed = Math.min(
          (spec.maxSpeedKmh / 3.6) * diffScale * skillJitter * wetFactor * aiDmgFactor,
          cornerCapMs * cornerDiffFactor * wetFactor * (1.0 - this.frontDamage * 0.12) * aiDmgSpeedMult
        );

        // Single-threat obstacle avoidance + lead-car braking + clean racing room (zero ping-pong weaving)
        const currPtSample = circuit.points[Math.floor(progressFloat) % TRACK_SAMPLES];
        const currTangent = currPtSample.tangent;
        const currNormal = currPtSample.normal;

        let closestAheadDist = Infinity;
        let closestAheadLat = 0;
        let closestAheadSpeed = 0;
        let hasAheadBlocker = false;
        let sideClearLeft = true;
        let sideClearRight = true;

        const scanObstacle = (
          otherPos: THREE.Vector3,
          otherSpeedMs: number,
          otherLat: number,
          isPlayerCar: boolean
        ): void => {
          const dx = otherPos.x - this.position.x;
          const dz = otherPos.z - this.position.z;
          const distSq = dx * dx + dz * dz;
          if (distSq > 484) return; // > 22m away

          const longAhead = dx * currTangent.x + dz * currTangent.z;
          const latSigned = otherLat - this.lateralOffset;
          const latDiff = Math.abs(latSigned);

          // Track cars directly alongside so we never swerve sideways into them
          if (longAhead > -5.5 && longAhead < 6.0 && latDiff > 0.6 && latDiff < 3.8) {
            if (latSigned > 0) sideClearRight = false;
            else sideClearLeft = false;
          }

          // Strictly slow down when directly behind another car so AI never drives through it
          if (longAhead > 0.5 && longAhead < 9.5 && latDiff < 2.15) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, otherSpeedMs * 0.92 - 0.8));
          }

          // Pick ONLY the closest car blocking ahead in our lane
          if (longAhead > 1.2 && longAhead < 14.5 && latDiff < 2.4 && longAhead < closestAheadDist) {
            closestAheadDist = longAhead;
            closestAheadLat = otherLat;
            closestAheadSpeed = otherSpeedMs;
            hasAheadBlocker = true;
          }

          // Player overtake courtesy (only after initial grid launch phase & only when genuinely close/faster)
          if (isPlayerCar && !inLaunchPhase && longAhead < 4.5 && longAhead > -14.0) {
            const playerFaster = otherSpeedMs > this.speedMs + 2.5;
            const playerAlongside = longAhead > -5.5;
            if ((playerFaster || playerAlongside) && latDiff < 3.4) {
              if (laneChangeCooldown <= 0) {
                const preferRight = this.lateralOffset >= otherLat;
                let desiredLane = otherLat + (preferRight ? 3.5 : -3.5);
                if (Math.abs(desiredLane) > 5.8 || (preferRight ? !sideClearRight : !sideClearLeft)) {
                  const altLane = otherLat + (preferRight ? -3.5 : 3.5);
                  if (Math.abs(altLane) <= 5.8 && (preferRight ? sideClearLeft : sideClearRight)) {
                    desiredLane = altLane;
                  } else {
                    desiredLane = this.targetLateralOffset;
                  }
                }
                if (Math.abs(desiredLane - this.targetLateralOffset) > 0.6) {
                  this.targetLateralOffset = THREE.MathUtils.clamp(desiredLane, -5.8, 5.8);
                  laneChangeCooldown = 1.1;
                }
              }
              if (playerAlongside && difficulty === 'beginner') {
                targetSpeed = Math.min(targetSpeed, Math.max(18, otherSpeedMs * 0.94));
              }
            }
          }
        };

        for (const other of allRacers) {
          if (other === this) continue;
          scanObstacle(other.position, other.speedMs, other.lateralOffset, false);
        }
        if (playerTarget) {
          scanObstacle(playerTarget.position, playerTarget.speedMs, playerTarget.lateralOffset, true);
        }
        if (extraTargets) {
          for (const t of extraTargets) {
            scanObstacle(t.position, t.speedMs, t.lateralOffset, true);
          }
        }

        if (inLaunchPhase) {
          // Hold assigned grid column cleanly during the start instead of weaving left-to-right!
          this.targetLateralOffset = gridLane;
          // Only nudge slightly around a stalled car directly in front after the first second
          if (hasAheadBlocker && closestAheadSpeed < this.speedMs - 6.0 && closestAheadDist < 10.0) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, closestAheadSpeed * 0.92));
          }
        } else if (hasAheadBlocker && laneChangeCooldown <= 0 && closestAheadSpeed < targetSpeed - 1.0) {
          // Choose one clear side once and hold it for the cooldown window (zero flip-flopping)
          const goRightFirst = this.lateralOffset >= closestAheadLat;
          let passLane = closestAheadLat + (goRightFirst ? 3.2 : -3.2);
          const firstClear = goRightFirst ? sideClearRight : sideClearLeft;
          const secondClear = goRightFirst ? sideClearLeft : sideClearRight;
          if (Math.abs(passLane) > 5.8 || !firstClear) {
            const altLane = closestAheadLat + (goRightFirst ? -3.2 : 3.2);
            if (Math.abs(altLane) <= 5.8 && secondClear) {
              passLane = altLane;
            } else {
              passLane = this.targetLateralOffset;
            }
          }
          if (Math.abs(passLane - this.targetLateralOffset) > 0.6) {
            this.targetLateralOffset = THREE.MathUtils.clamp(passLane, -5.8, 5.8);
            laneChangeCooldown = 1.05;
          }
        }

        // Damaged AI cars weave/struggle to hold their racing line when smoking or on fire
        const aiWeave = aiIsOnFire
          ? Math.sin(progressFloat * 0.35 + i * 2.1) * 1.9
          : aiIsSmoking
          ? Math.sin(progressFloat * 0.22 + i * 1.7) * 0.85
          : 0;
        const desiredLat = THREE.MathUtils.clamp(this.targetLateralOffset + aiWeave, -7.2, 7.2);

        // Smooth critically-damped lateral motion with capped side-to-side velocity (no jerky crabbing)
        const maxLatSpeed = inLaunchPhase ? 1.4 : aiIsOnFire ? 2.2 : aiIsSmoking ? 2.5 : 3.0;
        const latError = desiredLat - this.lateralOffset;
        const targetLatVel = THREE.MathUtils.clamp(latError * 2.6, -maxLatSpeed, maxLatSpeed);
        const latAccelRate = inLaunchPhase ? 4.0 : 6.0;
        lateralVel += (targetLatVel - lateralVel) * Math.min(1, dt * latAccelRate);
        this.lateralOffset = THREE.MathUtils.clamp(this.lateralOffset + lateralVel * dt, -7.2, 7.2);

        const accelScale = (spec.acceleration / 88) * (0.90 + diffScale * 0.25) * aiDmgAccelMult;
        const launchAccel = (this.speedMs < 35 ? 26.0 + (this.speedMs / 35) * 11.0 : 37.0) * accelScale;
        const accel = this.speedMs < targetSpeed ? launchAccel : -44;
        this.speedMs = THREE.MathUtils.clamp(this.speedMs + accel * dt, 0, 112);

        const prevIdx = Math.floor(progressFloat) % TRACK_SAMPLES;
        const approxTrackLen = 3400;
        const idxAdvance = (this.speedMs * dt / approxTrackLen) * TRACK_SAMPLES;
        progressFloat = (progressFloat + idxAdvance) % TRACK_SAMPLES;
        const currIdx = Math.floor(progressFloat);

        if (prevIdx > TRACK_SAMPLES * 0.85 && currIdx < TRACK_SAMPLES * 0.15) {
          this.lap += 1;
        }

        this.progressIdx = currIdx;
        this.totalProgress += idxAdvance;

        const currPt = circuit.points[currIdx];
        const nextPt = circuit.points[(currIdx + 1) % TRACK_SAMPLES];
        const alpha = progressFloat - Math.floor(progressFloat);

        const interpPos = currPt.pos.clone().lerp(nextPt.pos, alpha);
        interpPos.addScaledVector(currPt.normal, this.lateralOffset);
        interpPos.y += 0.55;

        // Point the nose naturally into any lane change instead of sliding sideways
        const headingVec = currPt.tangent
          .clone()
          .addScaledVector(currPt.normal, THREE.MathUtils.clamp(lateralVel / Math.max(16, this.speedMs), -0.14, 0.14));
        const targetYaw = Math.atan2(headingVec.x, headingVec.z);
        const targetQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), targetYaw);

        this.position.copy(interpPos);
        this.quaternion.slerp(targetQuat, Math.min(1, dt * 8));
        this.wheelSpin += (this.speedMs / 0.355) * dt;
      },
      syncKinematicCollider() {
        if (!this.body) return;
        this.body.setNextKinematicTranslation({
          x: this.position.x,
          y: this.position.y,
          z: this.position.z,
        });
        this.body.setNextKinematicRotation({
          x: this.quaternion.x,
          y: this.quaternion.y,
          z: this.quaternion.z,
          w: this.quaternion.w,
        });
      },
      applyNetState(
        pos: THREE.Vector3,
        quat: THREE.Quaternion,
        speedMs: number,
        totalProgress: number,
        lap: number,
        dt: number,
        frontDmg = 0,
        rearDmg = 0,
        bodyDmg = 0
      ) {
        // Smooth toward the host's authoritative pose; snap if it jumped far (e.g. a big lag spike).
        if (this.position.distanceToSquared(pos) > 25 * 25) {
          this.position.copy(pos);
          this.quaternion.copy(quat);
        } else {
          const k = 1 - Math.exp(-dt * 16);
          this.position.lerp(pos, k);
          this.quaternion.slerp(quat, k);
        }
        this.speedMs = speedMs;
        this.totalProgress = totalProgress;
        this.lap = lap;
        if (frontDmg !== this.frontDamage || rearDmg !== this.rearDamage || bodyDmg !== this.bodyDamage) {
          this.frontDamage = frontDmg;
          this.rearDamage = rearDmg;
          this.bodyDamage = bodyDmg;
          this.visuals.setDamageState(frontDmg, rearDmg, bodyDmg);
        }
        const surf = circuit.querySurface(this.position.x, this.position.z, this.progressIdx);
        this.progressIdx = surf.index;
        progressFloat = surf.index;
        this.lateralOffset =
          (this.position.x - surf.point.pos.x) * surf.point.normal.x +
          (this.position.z - surf.point.pos.z) * surf.point.normal.z;
        this.targetLateralOffset = this.lateralOffset;
        this.wheelSpin += (this.speedMs / 0.355) * dt;
      },
      applyCollisionState(newPos: THREE.Vector3, newSpeedMs: number) {
        this.position.set(newPos.x, this.position.y, newPos.z);
        this.speedMs = THREE.MathUtils.clamp(newSpeedMs, 0, 94);

        const surf = circuit.querySurface(newPos.x, newPos.z, Math.floor(progressFloat));
        const nextIdx = (surf.index + 1) % TRACK_SAMPLES;
        const segLen = surf.point.pos.distanceTo(circuit.points[nextIdx].pos) || 1;
        const alongSeg =
          (newPos.x - surf.point.pos.x) * surf.point.tangent.x +
          (newPos.z - surf.point.pos.z) * surf.point.tangent.z;
        const subAlpha = THREE.MathUtils.clamp(alongSeg / segLen, -0.999, 0.999);
        const newProgressFloat = (surf.index + subAlpha + TRACK_SAMPLES) % TRACK_SAMPLES;

        let deltaIdx = newProgressFloat - progressFloat;
        if (deltaIdx > TRACK_SAMPLES * 0.5) deltaIdx -= TRACK_SAMPLES;
        if (deltaIdx < -TRACK_SAMPLES * 0.5) deltaIdx += TRACK_SAMPLES;

        this.totalProgress += deltaIdx;
        progressFloat = newProgressFloat;
        this.progressIdx = surf.index;

        this.lateralOffset = THREE.MathUtils.clamp(
          (newPos.x - surf.point.pos.x) * surf.point.normal.x +
            (newPos.z - surf.point.pos.z) * surf.point.normal.z,
          -9.8,
          9.8
        );
        // Keep separated lane target after collision so AI does not immediately steer back into contact
        this.targetLateralOffset = THREE.MathUtils.clamp(this.lateralOffset, -6.8, 6.8);
        lateralVel = 0;
        laneChangeCooldown = 0.7;

        if (this.body) {
          this.body.setTranslation({ x: this.position.x, y: this.position.y, z: this.position.z }, true);
        }
      },
      syncVisuals() {
        syncAiMeshes(this);
      },
      dispose(s: THREE.Scene, w?: RAPIER.World | null) {
        s.remove(this.visuals.root);
        s.remove(this.visuals.contactShadow);
        this.visuals.wheels.forEach((wheel) => s.remove(wheel));
        if (w && this.body) {
          w.removeRigidBody(this.body);
          this.body = undefined;
        }
      },
    };

    syncAiMeshes(racer);
    racers.push(racer);
  }

  return racers;
}

function syncAiMeshes(racer: AiRacer): void {
  racer.visuals.root.position.copy(racer.position);
  racer.visuals.root.quaternion.copy(racer.quaternion);

  const yawOnly = new THREE.Euler().setFromQuaternion(racer.quaternion, 'YXZ');
  racer.visuals.contactShadow.position.set(racer.position.x, 0.036, racer.position.z);
  racer.visuals.contactShadow.rotation.set(-Math.PI / 2, 0, yawOnly.y);

  const offsets = racer.visuals.wheelRestOffsets;

  for (let i = 0; i < 4; i++) {
    const wPos = offsets[i].clone().applyQuaternion(racer.quaternion).add(racer.position);
    wPos.y = 0.03 + racer.visuals.wheelRadii[i]; // Flush on asphalt
    racer.visuals.wheels[i].position.copy(wPos);
    const spinQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), racer.wheelSpin);
    const camberQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), racer.visuals.wheelDamageCamber[i]);
    racer.visuals.wheels[i].quaternion.copy(racer.quaternion).multiply(camberQ).multiply(spinQ);
  }
}
