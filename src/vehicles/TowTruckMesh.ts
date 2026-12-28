import * as THREE from 'three';

export interface TowTruckVisuals {
  root: THREE.Group;
  wheels: THREE.Mesh[];
  cable: THREE.Mesh;
  beacons: THREE.MeshStandardMaterial[];
  beaconLight: THREE.PointLight;
  updateBeacon: (timeSec: number, wheelSpin: number) => void;
  setVisible: (visible: boolean) => void;
}

/**
 * Detailed 3D F1 trackside recovery tow truck with sculpted cab, chrome grille,
 * wheel arches, toolboxes, side mirrors, exhaust stacks, dual rear wheels,
 * hydraulic A-frame recovery boom, winch drum, alloy rims, and flashing amber beacons.
 */
export function buildTowTruckMesh(): TowTruckVisuals {
  const root = new THREE.Group();
  root.name = 'tow-truck';
  root.visible = false;

  const safetyYellowMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    roughness: 0.24,
    metalness: 0.24,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f28,
    roughness: 0.58,
    metalness: 0.38,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.28,
    metalness: 0.88,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.14,
    metalness: 0.96,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.4,
    metalness: 0.2,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    roughness: 0.06,
    metalness: 0.65,
    clearcoat: 1.0,
    envMapIntensity: 1.6,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.88,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.9,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3c4,
    emissiveIntensity: 2.4,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 2.0,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    roughness: 0.35,
  });

  // Heavy-duty ladder chassis frame rails + crossmembers
  for (const sx of [-0.62, 0.62]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 5.5), darkTrimMat);
    rail.position.set(sx, 0.60, -0.05);
    rail.castShadow = true;
    root.add(rail);
  }
  const underBody = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.28, 4.9), darkTrimMat);
  underBody.position.set(0, 0.72, -0.05);
  root.add(underBody);

  // Heavy front steel bumper + twin tow shackles + skid plate
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.36, 0.38), chromeMat);
  frontBumper.position.set(0, 0.66, 2.74);
  frontBumper.castShadow = true;
  root.add(frontBumper);
  for (const sx of [-0.72, 0.72]) {
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.024, 6, 12), hazardMat);
    hook.position.set(sx, 0.62, 2.94);
    root.add(hook);
  }

  // Sculpted forward engine hood (+Z forward) + sloped nose cap
  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.74, 1.32), safetyYellowMat);
  hood.position.set(0, 1.20, 2.02);
  hood.castShadow = true;
  root.add(hood);
  const hoodSlope = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.20, 1.28), safetyYellowMat);
  hoodSlope.position.set(0, 1.56, 1.98);
  hoodSlope.rotation.x = 0.09;
  hoodSlope.castShadow = true;
  root.add(hoodSlope);

  // Chrome front grille with recessed horizontal bars
  const grilleBack = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.56, 0.08), darkTrimMat);
  grilleBack.position.set(0, 1.18, 2.68);
  root.add(grilleBack);
  for (let i = 0; i < 4; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.05, 0.11), chromeMat);
    slat.position.set(0, 1.0 + i * 0.12, 2.69);
    root.add(slat);
  }
  const grilleFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.62, 0.05), chromeMat);
  grilleFrame.position.set(0, 1.18, 2.67);
  root.add(grilleFrame);

  // Molded main cab + sloped roof cap + sun visor
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.20, 1.48, 1.62), safetyYellowMat);
  cab.position.set(0, 1.66, 0.88);
  cab.castShadow = true;
  cab.receiveShadow = true;
  root.add(cab);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.14, 1.50), safetyYellowMat);
  roofCap.position.set(0, 2.44, 0.86);
  roofCap.castShadow = true;
  root.add(roofCap);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.09, 0.34), darkTrimMat);
  visor.position.set(0, 2.38, 1.72);
  visor.rotation.x = 0.24;
  root.add(visor);

  // Raked front windshield + side cab windows + door handles + side mirrors
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.68, 0.12), glassMat);
  windshield.position.set(0, 1.98, 1.66);
  windshield.rotation.x = -0.18;
  root.add(windshield);

  for (const sx of [-1.11, 1.11]) {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 1.02), glassMat);
    sideWin.position.set(sx, 1.96, 0.92);
    const doorSeam = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.18, 0.03), darkTrimMat);
    doorSeam.position.set(sx, 1.48, 0.36);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.18), chromeMat);
    handle.position.set(sx * 1.01, 1.46, 0.56);
    // Extended heavy-duty tow mirror arms + housings
    const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.05), darkTrimMat);
    mirrorArm.position.set(sx * 1.13, 1.92, 1.38);
    const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.32, 0.16), darkTrimMat);
    mirrorHead.position.set(sx * 1.28, 1.92, 1.38);
    // Chrome step bar under cab doors
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 1.12), chromeMat);
    step.position.set(sx * 1.02, 0.58, 0.88);
    root.add(sideWin, doorSeam, handle, mirrorArm, mirrorHead, step);
  }

  // Twin vertical chrome exhaust stacks behind the cab
  for (const sx of [-0.94, 0.94]) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.82, 12), chromeMat);
    stack.position.set(sx, 1.72, 0.02);
    stack.castShadow = true;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.22, 12), chromeMat);
    tip.position.set(sx, 2.66, -0.05);
    tip.rotation.x = -0.55;
    root.add(stack, tip);
  }

  // Rear flatbed deck + raised side rails + side storage toolboxes
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.22, 2.95), safetyYellowMat);
  deck.position.set(0, 1.04, -1.42);
  deck.castShadow = true;
  deck.receiveShadow = true;
  root.add(deck);

  for (const sx of [-1.14, 1.14]) {
    const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.28, 2.92), steelMat);
    sideRail.position.set(sx, 1.28, -1.42);
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 2.90), stripeMat);
    sideStripe.position.set(sx * 1.04, 1.06, -1.42);
    const toolbox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 1.28), darkTrimMat);
    toolbox.position.set(sx * 0.86, 0.72, -0.68);
    const boxLatch = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.18), chromeMat);
    boxLatch.position.set(sx * 1.07, 0.74, -0.68);
    root.add(sideRail, sideStripe, toolbox, boxLatch);
  }

  // Protective headache rack behind cab
  const rackFrame = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.92, 0.12), darkTrimMat);
  rackFrame.position.set(0, 1.62, -0.02);
  root.add(rackFrame);

  // Sculpted A-frame hydraulic recovery boom + winch drum + twin hydraulic cylinders
  for (const sx of [-0.46, 0.46]) {
    const boomLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 2.65), steelMat);
    boomLeg.position.set(sx * 0.65, 1.76, -1.72);
    boomLeg.rotation.x = 0.50;
    boomLeg.rotation.y = sx > 0 ? 0.18 : -0.18;
    boomLeg.castShadow = true;
    root.add(boomLeg);

    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.25, 10), chromeMat);
    piston.position.set(sx * 0.72, 1.44, -1.25);
    piston.rotation.x = 0.78;
    root.add(piston);
  }
  const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.72, 14), darkTrimMat);
  winchDrum.rotation.z = Math.PI / 2;
  winchDrum.position.set(0, 1.28, -1.18);
  root.add(winchDrum);

  const boomTip = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.34), hazardMat);
  boomTip.position.set(0, 2.40, -2.86);
  root.add(boomTip);

  // Rear safety bumper with hazard chevron accents + hitch crossbar
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.28, 0.28), darkTrimMat);
  rearBumper.position.set(0, 0.62, -2.88);
  root.add(rearBumper);
  for (let i = -3; i <= 3; i++) {
    const chev = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.20, 0.05), i % 2 === 0 ? hazardMat : stripeMat);
    chev.position.set(i * 0.28, 0.62, -3.02);
    root.add(chev);
  }

  // Front headlights (with housings) & rear triple taillights
  for (const sx of [-0.84, 0.84]) {
    const hlHousing = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.24, 0.14), darkTrimMat);
    hlHousing.position.set(sx, 1.12, 2.66);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.08), headlightMat);
    hl.position.set(sx, 1.12, 2.71);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.08), tailLightMat);
    tl.position.set(sx, 0.90, -2.92);
    root.add(hlHousing, hl, tl);
  }

  // Flashing amber roof lightbar beacons
  const beaconBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.10, 0.36), darkTrimMat);
  beaconBar.position.set(0, 2.54, 0.92);
  root.add(beaconBar);

  const beacons: THREE.MeshStandardMaterial[] = [];
  for (const sx of [-0.56, 0.56]) {
    const bMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 3.0,
      roughness: 0.16,
    });
    beacons.push(bMat);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.20, 14), bMat);
    dome.position.set(sx, 2.68, 0.92);
    root.add(dome);
  }

  const beaconLight = new THREE.PointLight(0xff8c00, 0, 18, 1.4);
  beaconLight.position.set(0, 3.05, 0.92);
  root.add(beaconLight);

  // Molded 3D wheel arches + chunky tires with metallic alloy rims & hubcaps (dual rear tires!)
  const archGeo = new THREE.BoxGeometry(0.44, 0.16, 1.16);
  const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.34, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.36, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.40, 10);
  hubGeo.rotateZ(Math.PI / 2);

  const wheels: THREE.Mesh[] = [];
  const wheelPositions: Array<[number, number, boolean]> = [
    [-1.12, 1.78, false],
    [1.12, 1.78, false],
    [-1.08, -1.68, true],
    [1.08, -1.68, true],
  ];
  for (const [wx, wz, isDualRear] of wheelPositions) {
    const arch = new THREE.Mesh(archGeo, darkTrimMat);
    arch.position.set(wx, 1.00, wz);
    root.add(arch);

    const wg = new THREE.Mesh(wheelGeo, tireMat);
    wg.position.set(wx, 0.48, wz);
    wg.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const hub = new THREE.Mesh(hubGeo, darkTrimMat);
    wg.add(rim, hub);

    if (isDualRear) {
      const innerTire = new THREE.Mesh(wheelGeo, tireMat);
      innerTire.position.set(wx > 0 ? -0.36 : 0.36, 0, 0);
      wg.add(innerTire);
    }

    root.add(wg);
    wheels.push(wg);
  }

  // Steel tow cable extending rearward from truck hitch (-2.95) to rescued car nose
  const cableGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.0, 8);
  cableGeo.rotateX(Math.PI / 2);
  const cable = new THREE.Mesh(cableGeo, steelMat);
  cable.visible = false;
  root.add(cable);

  return {
    root,
    wheels,
    cable,
    beacons,
    beaconLight,
    updateBeacon(timeSec: number, wheelSpin: number) {
      const pulseA = Math.sin(timeSec * 14.0) > 0 ? 4.4 : 0.35;
      const pulseB = Math.sin(timeSec * 14.0 + Math.PI) > 0 ? 4.4 : 0.35;
      beacons[0].emissiveIntensity = pulseA;
      beacons[1].emissiveIntensity = pulseB;
      beaconLight.intensity = 2.6 + Math.max(pulseA, pulseB) * 0.6;
      for (const wm of wheels) {
        wm.rotation.x = wheelSpin;
      }
    },
    setVisible(visible: boolean) {
      root.visible = visible;
      cable.visible = visible;
      if (!visible) {
        beaconLight.intensity = 0;
      }
    },
  };
}
