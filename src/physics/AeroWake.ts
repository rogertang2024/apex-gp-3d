import * as THREE from 'three';

export interface WakeTarget {
  progressIdx: number;
  lateralOffset: number;
  speedMs: number;
}

export interface AeroWakeResult {
  dragMultiplier: number;       // 0.78..1.0 (lower = stronger slipstream tow)
  downforceMultiplier: number;  // 0.78..1.0 (lower = dirty air in corners)
  wakeIntensity: number;        // 0..1
}

const MAX_WAKE_DIST_M = 135;
const TRACK_APPROX_LENGTH_M = 3400;

/**
 * Computes aerodynamic slipstream drag reduction and dirty-air downforce deficit
 * when trailing behind leading cars on the circuit.
 */
export function evaluateSlipstreamWake(
  playerIdx: number,
  playerLatM: number,
  playerSpeedMs: number,
  totalSamples: number,
  opponents: WakeTarget[]
): AeroWakeResult {
  if (playerSpeedMs < 18 || opponents.length === 0) {
    return { dragMultiplier: 1.0, downforceMultiplier: 1.0, wakeIntensity: 0 };
  }

  let bestWake = 0;

  for (const opp of opponents) {
    if (opp.speedMs < 12) continue;
    const idxDelta = (opp.progressIdx - playerIdx + totalSamples) % totalSamples;
    const distAheadM = (idxDelta / totalSamples) * TRACK_APPROX_LENGTH_M;
    if (distAheadM < 1.5 || distAheadM > MAX_WAKE_DIST_M) continue;

    // Generous slipstream corridor so pulling out alongside preserves overtaking momentum
    const halfWidth = 2.4 + distAheadM * 0.045;
    const latDiff = Math.abs(opp.lateralOffset - playerLatM);
    const latFactor = Math.exp(-(latDiff * latDiff) / (2 * halfWidth * halfWidth));
    if (latFactor < 0.05) continue;

    // Longitudinal decay from bumper-to-bumper out to 135m
    const longFactor = Math.exp(-Math.max(0, distAheadM - 12) / 52);
    const speedFade = THREE.MathUtils.clamp((opp.speedMs - 10) / 14, 0, 1);
    const wake = longFactor * latFactor * speedFade;
    if (wake > bestWake) bestWake = wake;
  }

  return {
    dragMultiplier: 1.0 - bestWake * 0.34,
    downforceMultiplier: 1.0 - bestWake * 0.05,
    wakeIntensity: THREE.MathUtils.clamp(bestWake, 0, 1),
  };
}
