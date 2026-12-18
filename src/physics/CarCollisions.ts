import * as THREE from 'three';
import { BARRIER_OFFSET, CircuitBuildResult, TRACK_SAMPLES } from '../tracks/CircuitBuilder';

// Match the physical F1 car GLB envelope (5.50m nose-to-tail, 2.04m outer tire width)
export const CAR_HALF_WIDTH = 1.02;
export const CAR_HALF_LENGTH = 2.75;
export const CAR_VISUAL_FWD_OFFSET = 0.25;

export const MIN_CAR_LONGITUDINAL_GAP = CAR_HALF_LENGTH * 2 + 0.14; // 5.64m center-to-center
export const MIN_CAR_LATERAL_GAP = CAR_HALF_WIDTH * 2 + 0.10;     // 2.14m side-by-side
const REAR_CORRIDOR_HALF_WIDTH = CAR_HALF_WIDTH * 1.32;           // ~1.35m tail-impact corridor
const CLEAR_NOSE_PAST_THRESHOLD = CAR_HALF_LENGTH * 1.65;         // ~4.54m nearly inline nose-to-tail

export interface CollisionCarState {
  id: string;
  isPlayer: boolean;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  vel: THREE.Vector3;
  trackIdx: number;
}

export interface CarCollisionContact {
  carAId: string;
  carBId: string;
  involvesPlayer: boolean;
  closingSpeedMs: number;
  contactPoint: THREE.Vector3;
  isRearEnd: boolean;
}

interface Obb2D {
  cx: number;
  cz: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
}

function makeObb2D(car: CollisionCarState): Obb2D {
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quat);
  fwd.y = 0;
  const fLen = Math.hypot(fwd.x, fwd.z) || 1;
  const fx = fwd.x / fLen;
  const fz = fwd.z / fLen;
  // Right axis (+X local) perpendicular to forward in XZ plane (0,0,1 rotated -90 around Y is -1,0,0 -> wait: right = fwd x up)
  // For (0,0,1) with identity quat: fwd = (0,0,1), up = (0,1,0), fwd x up = (-1,0,0); up x fwd = (1,0,0).
  const rx = fz;
  const rz = -fx;
  return {
    cx: car.pos.x + fx * CAR_VISUAL_FWD_OFFSET,
    cz: car.pos.z + fz * CAR_VISUAL_FWD_OFFSET,
    fx,
    fz,
    rx,
    rz,
  };
}

function projectHalfExtent(obb: Obb2D, ax: number, az: number): number {
  return (
    Math.abs(obb.fx * ax + obb.fz * az) * CAR_HALF_LENGTH +
    Math.abs(obb.rx * ax + obb.rz * az) * CAR_HALF_WIDTH
  );
}

/**
 * Exact 2D Separating Axis Theorem (SAT) overlap test for two rotated F1 car footprints.
 * Returns minimum penetration depth (> 0 if overlapping) or 0 if separated.
 */
export function computeObbOverlap2D(carA: CollisionCarState, carB: CollisionCarState): number {
  const a = makeObb2D(carA);
  const b = makeObb2D(carB);
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;

  const axes: [number, number][] = [
    [a.fx, a.fz],
    [a.rx, a.rz],
    [b.fx, b.fz],
    [b.rx, b.rz],
  ];

  let minPen = Infinity;
  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    const radiusSum = projectHalfExtent(a, ax, az) + projectHalfExtent(b, ax, az);
    const overlap = radiusSum - dist;
    if (overlap <= 0) return 0;
    if (overlap < minPen) minPen = overlap;
  }
  return minPen;
}

function clampInsideBarriers(
  pos: THREE.Vector3,
  trackPtPos: THREE.Vector3,
  trackNormal: THREE.Vector3,
  maxLateral: number
): void {
  const relX = pos.x - trackPtPos.x;
  const relZ = pos.z - trackPtPos.z;
  const lat = relX * trackNormal.x + relZ * trackNormal.z;
  if (Math.abs(lat) > maxLateral) {
    const excess = lat - Math.sign(lat) * maxLateral;
    pos.x -= trackNormal.x * excess;
    pos.z -= trackNormal.z * excess;
  }
}

/**
 * Resolves all car-to-car overlaps (Player-vs-AI and AI-vs-AI) with solid physical collision
 * feedback and strict rear-car blocking:
 * - Cars never overlap visually or physically.
 * - When a rear car collides/overlaps a car in front, the rear car is pushed cleanly back
 *   and its forward velocity is capped below the front car so it cannot overtake through collision.
 * - Side-by-side contact separates cars laterally within barriers and prevents collision barges.
 */
export function resolveCarCollisions(
  cars: CollisionCarState[],
  circuit: Pick<CircuitBuildResult, 'points' | 'querySurface'>,
  maxLateralOffset = BARRIER_OFFSET - 1.15,
  iterations = 3
): CarCollisionContact[] {
  const contacts: CarCollisionContact[] = [];
  const recordedPairs = new Set<string>();
  const n = cars.length;
  if (n < 2) return contacts;

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const carA = cars[i];
        const carB = cars[j];

        // Fast broadphase reject in XZ before SAT
        const dx = carB.pos.x - carA.pos.x;
        const dz = carB.pos.z - carA.pos.z;
        if (dx * dx + dz * dz > 42) continue;

        const overlap = computeObbOverlap2D(carA, carB);
        if (overlap <= 0) continue;

        // Track tangent & normal at the collision midpoint
        const midX = (carA.pos.x + carB.pos.x) * 0.5;
        const midZ = (carA.pos.z + carB.pos.z) * 0.5;
        const surf = circuit.querySurface(midX, midZ, carA.trackIdx);
        const tangent = surf.point.tangent;
        const normal = surf.point.normal;

        const tx = tangent.x;
        const tz = tangent.z;
        const nx = normal.x;
        const nz = normal.z;

        // Determine who is in front along the track forward tangent
        const alongTrackAB = dx * tx + dz * tz;
        const front = alongTrackAB >= 0 ? carB : carA;
        const back = alongTrackAB >= 0 ? carA : carB;

        const relFBx = front.pos.x - back.pos.x;
        const relFBz = front.pos.z - back.pos.z;
        const longGap = relFBx * tx + relFBz * tz;
        const latSigned = relFBx * nx + relFBz * nz;
        const absLat = Math.abs(latSigned);

        const vFrontFwd = front.vel.x * tx + front.vel.z * tz;
        const vBackFwd = back.vel.x * tx + back.vel.z * tz;
        const vFrontLat = front.vel.x * nx + front.vel.z * nz;
        const vBackLat = back.vel.x * nx + back.vel.z * nz;

        // Only classify as rear-end if the trailing car is inside the front car's rear corridor
        // (or almost directly in-line behind it). Side-by-side grazing pushes laterally so passing works!
        const isRearEnd = absLat < REAR_CORRIDOR_HALF_WIDTH || longGap >= CLEAR_NOSE_PAST_THRESHOLD;
        const closingFwd = vBackFwd - vFrontFwd;
        const closingLat = latSigned >= 0 ? vBackLat - vFrontLat : vFrontLat - vBackLat;
        const closingSpeed = Math.max(0, isRearEnd ? closingFwd : Math.max(closingFwd, closingLat));

        const pairKey = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (iter === 0 && !recordedPairs.has(pairKey)) {
          recordedPairs.add(pairKey);
          contacts.push({
            carAId: carA.id,
            carBId: carB.id,
            involvesPlayer: carA.isPlayer || carB.isPlayer,
            closingSpeedMs: closingSpeed,
            contactPoint: new THREE.Vector3(midX, (carA.pos.y + carB.pos.y) * 0.5 + 0.15, midZ),
            isRearEnd,
          });
        }

        if (isRearEnd) {
          // 1. Rear-end / tail-clip collision:
          // Strictly push the BACK car behind the FRONT car so it cannot pass through or overtake!
          const pushBackNeeded = Math.max(overlap + 0.08, MIN_CAR_LONGITUDINAL_GAP - longGap);
          if (pushBackNeeded > 0) {
            back.pos.x -= tx * pushBackNeeded;
            back.pos.z -= tz * pushBackNeeded;
          }

          // Gently shunt front car slightly forward on hard rear impact (never backward!)
          if (closingFwd > 2) {
            const frontNudge = Math.min(0.18, closingFwd * 0.004);
            front.pos.x += tx * frontNudge;
            front.pos.z += tz * frontNudge;
          }

          // Enforce no-overtake velocity rule: back car drops below front car's forward speed
          const maxAllowedBackSpeed = Math.max(0, vFrontFwd * 0.86 - 1.5);
          if (vBackFwd > maxAllowedBackSpeed) {
            const drop = vBackFwd - maxAllowedBackSpeed;
            back.vel.x -= tx * drop;
            back.vel.z -= tz * drop;
          }
          // Dampen excessive sideways bounce on rear-ender
          const latDiffVel = vBackLat - vFrontLat;
          back.vel.x -= nx * latDiffVel * 0.25;
          back.vel.z -= nz * latDiffVel * 0.25;

          // Modest forward impulse to front car (preserves lead car advantage)
          if (closingFwd > 1.5) {
            const frontBoost = Math.min(4.5, closingFwd * 0.18);
            front.vel.x += tx * frontBoost;
            front.vel.z += tz * frontBoost;
          }
        } else {
          // 2. Side-by-side wheel/sidepod rub:
          // Separate laterally with wall awareness and cap trailing car's surge so bumping never passes.
          const sign = latSigned >= 0 ? 1 : -1; // front is at +sign*normal relative to back
          const latPushTotal = Math.max(overlap + 0.05, MIN_CAR_LATERAL_GAP - absLat);
          const halfPush = latPushTotal * 0.5;

          // Shift back away from front (-sign) and front away from back (+sign)
          back.pos.x -= nx * sign * halfPush;
          back.pos.z -= nz * sign * halfPush;
          front.pos.x += nx * sign * halfPush;
          front.pos.z += nz * sign * halfPush;

          // Keep both inside barriers; if one hits the barrier, push the other clear so they stay separated
          clampInsideBarriers(front.pos, surf.point.pos, normal, maxLateralOffset);
          clampInsideBarriers(back.pos, surf.point.pos, normal, maxLateralOffset);

          const postLat = (front.pos.x - back.pos.x) * nx + (front.pos.z - back.pos.z) * nz;
          if (Math.abs(postLat) < MIN_CAR_LATERAL_GAP) {
            const deficit = MIN_CAR_LATERAL_GAP - Math.abs(postLat);
            const fLat = (front.pos.x - surf.point.pos.x) * nx + (front.pos.z - surf.point.pos.z) * nz;
            const bLat = (back.pos.x - surf.point.pos.x) * nx + (back.pos.z - surf.point.pos.z) * nz;
            if (Math.abs(fLat) >= maxLateralOffset - 0.15) {
              back.pos.x -= nx * sign * deficit;
              back.pos.z -= nz * sign * deficit;
            } else if (Math.abs(bLat) >= maxLateralOffset - 0.15) {
              front.pos.x += nx * sign * deficit;
              front.pos.z += nz * sign * deficit;
            }
          }

          // Rebound lateral velocities apart
          const relLat = vFrontLat - vBackLat;
          if (relLat * sign < 0) {
            const latImpulse = (-relLat * sign * 0.55 + 1.2) * sign;
            front.vel.x += nx * latImpulse;
            front.vel.z += nz * latImpulse;
            back.vel.x -= nx * latImpulse;
            back.vel.z -= nz * latImpulse;
          }

          // Brief speed-match during side-pod contact so bumping doesn't cheat-pass; once separated, faster car pulls cleanly ahead
          if (longGap > 0.2 && vBackFwd > vFrontFwd) {
            const trim = vBackFwd - Math.max(0, vFrontFwd);
            back.vel.x -= tx * trim;
            back.vel.z -= tz * trim;
          }
        }

        // Update trackIdx hints & keep inside barriers
        clampInsideBarriers(front.pos, surf.point.pos, normal, maxLateralOffset);
        clampInsideBarriers(back.pos, surf.point.pos, normal, maxLateralOffset);
        front.trackIdx = (surf.index + TRACK_SAMPLES) % TRACK_SAMPLES;
        back.trackIdx = (surf.index + TRACK_SAMPLES) % TRACK_SAMPLES;
      }
    }
  }

  return contacts;
}
