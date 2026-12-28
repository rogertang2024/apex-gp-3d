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
 * Sleek, smoothly contoured 3D F1 recovery tow truck built with beveled
 * ExtrudeGeometry profiles (curved aerodynamic cab, sloped hood, roof fairing,
 * flared wheel arches, twin exhausts, dual rear wheels, hydraulic boom & winch).
 */
export function buildTowTruckMesh(): TowTruckVisuals {
  const root = new THREE.Group();
  root.name = 'tow-truck';
  root.visible = false;

  const safetyYellowMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    roughness: 0.20,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x181d26,
    roughness: 0.52,
    metalness: 0.42,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.26,
    metalness: 0.88,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe5ebf2,
    roughness: 0.12,
    metalness: 0.96,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.36,
    metalness: 0.24,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    roughness: 0.05,
    metalness: 0.65,
    clearcoat: 1.0,
    envMapIntensity: 1.7,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.88,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.20,
    metalness: 0.92,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3c4,
    emissiveIntensity: 2.6,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 2.1,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    roughness: 0.32,
  });

  // Helper: extrude a 2D side-profile (Z along length, Y along height) centered across X width
  const makeSideExtrude = (
    shape: THREE.Shape,
    width: number,
    bevel = 0.08,
    segments = 4
  ): THREE.BufferGeometry => {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: segments,
      curveSegments: 16,
    });
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(Math.PI / 2); // Map shape X -> world Z (with sign checked below)
    return geo;
  };

  // Heavy-duty rounded under-chassis frame
  const frameShape = new THREE.Shape();
  frameShape.moveTo(-2.75, 0.46);
  frameShape.lineTo(2.75, 0.46);
  frameShape.quadraticCurveTo(2.85, 0.46, 2.85, 0.56);
  frameShape.lineTo(2.85, 0.78);
  frameShape.lineTo(-2.85, 0.78);
  frameShape.lineTo(-2.85, 0.56);
  frameShape.quadraticCurveTo(-2.85, 0.46, -2.75, 0.46);
  const chassis = new THREE.Mesh(makeSideExtrude(frameShape, 1.82, 0.04, 2), darkTrimMat);
  chassis.castShadow = true;
  root.add(chassis);

  // Smooth sculpted aerodynamic cab & sloped hood side-profile (X in shape = -world Z, Y = world Y)
  const cabShape = new THREE.Shape();
  cabShape.moveTo(-2.55, 0.76); // front nose bottom (world +Z = 2.55)
  cabShape.quadraticCurveTo(-2.68, 1.16, -2.42, 1.44); // curved nose + headlight cheek
  cabShape.quadraticCurveTo(-1.95, 1.56, -1.52, 1.62); // smooth sloped hood
  cabShape.lineTo(-1.05, 2.34); // raked aerodynamic windshield
  cabShape.quadraticCurveTo(-0.82, 2.52, -0.35, 2.52); // curved roof crown
  cabShape.lineTo(0.08, 2.48); // rear roof edge
  cabShape.quadraticCurveTo(0.24, 2.46, 0.24, 2.28); // rounded rear corner
  cabShape.lineTo(0.24, 0.76); // vertical cab back
  cabShape.closePath();

  const cabGeo = makeSideExtrude(cabShape, 1.98, 0.14, 4);
  const cab = new THREE.Mesh(cabGeo, safetyYellowMat);
  cab.castShadow = true;
  cab.receiveShadow = true;
  root.add(cab);

  // Smooth curved windshield inset hugging the raked A-pillar
  const windGeo = new THREE.BoxGeometry(1.78, 0.74, 0.10);
  const windshield = new THREE.Mesh(windGeo, glassMat);
  windshield.position.set(0, 1.98, 1.36);
  windshield.rotation.x = -0.56;
  root.add(windshield);

  // Contoured side cab windows + aerodynamic mirrors + recessed chrome door handles + steps
  const winShape = new THREE.Shape();
  winShape.moveTo(-1.26, 1.68);
  winShape.lineTo(-0.92, 2.22);
  winShape.quadraticCurveTo(-0.76, 2.32, -0.22, 2.32);
  winShape.lineTo(-0.08, 2.28);
  winShape.lineTo(-0.08, 1.68);
  winShape.closePath();
  const sideWinGeo = makeSideExtrude(winShape, 0.06, 0.015, 2);

  for (const sx of [-1, 1]) {
    const sw = new THREE.Mesh(sideWinGeo, glassMat);
    sw.position.x = sx * 1.12;
    root.add(sw);

    // Aerodynamic swept side mirrors
    const mirrorArm = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.30, 8), darkTrimMat);
    mirrorArm.rotation.z = Math.PI / 2;
    mirrorArm.position.set(sx * 1.22, 1.88, 1.18);
    const mirrorPod = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), darkTrimMat);
    mirrorPod.scale.set(0.65, 1.25, 0.85);
    mirrorPod.position.set(sx * 1.36, 1.88, 1.16);
    root.add(mirrorArm, mirrorPod);

    // Chrome side step tube
    const step = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.22, 10), chromeMat);
    step.rotation.x = Math.PI / 2;
    step.position.set(sx * 1.12, 0.56, 0.68);
    root.add(step);

    // Rounded chrome door handle
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.18), chromeMat);
    handle.position.set(sx * 1.14, 1.44, 0.25);
    root.add(handle);
  }

  // Smoothly rounded front chrome bumper + recessed slatted grille + twin red shackles
  const frontBumper = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.18, 14), chromeMat);
  frontBumper.rotation.z = Math.PI / 2;
  frontBumper.position.set(0, 0.62, 2.66);
  frontBumper.scale.set(1.0, 1.0, 1.15);
  frontBumper.castShadow = true;
  root.add(frontBumper);

  const grilleFrame = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.50, 0.12), darkTrimMat);
  grilleFrame.position.set(0, 1.10, 2.64);
  root.add(grilleFrame);
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.22, 8), chromeMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 0.94 + i * 0.11, 2.70);
    root.add(bar);
  }
  for (const sx of [-0.72, 0.72]) {
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.024, 8, 14), hazardMat);
    hook.position.set(sx, 0.56, 2.86);
    root.add(hook);
  }

  // Twin curved vertical chrome exhaust stacks behind the cab
  for (const sx of [-0.94, 0.94]) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 1.85, 14), chromeMat);
    stack.position.set(sx, 1.72, -0.34);
    stack.castShadow = true;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.24, 14), chromeMat);
    tip.position.set(sx, 2.68, -0.42);
    tip.rotation.x = -0.58;
    root.add(stack, tip);
  }

  // Sleek beveled rear recovery flatbed deck + tapered side fairings
  const deckShape = new THREE.Shape();
  deckShape.moveTo(0.32, 0.88);
  deckShape.lineTo(2.90, 0.88);
  deckShape.quadraticCurveTo(3.04, 0.88, 3.04, 1.02);
  deckShape.lineTo(2.98, 1.18);
  deckShape.lineTo(0.32, 1.18);
  deckShape.closePath();
  const deck = new THREE.Mesh(makeSideExtrude(deckShape, 2.18, 0.08, 3), safetyYellowMat);
  deck.castShadow = true;
  deck.receiveShadow = true;
  root.add(deck);

  // Curved brushed-steel side safety rails + contoured toolboxes + accent stripes
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.52, 10), steelMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(sx * 1.10, 1.38, -1.66);
    root.add(rail);
    for (const pz of [-0.65, -1.65, -2.65]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.24, 8), steelMat);
      post.position.set(sx * 1.10, 1.26, pz);
      root.add(post);
    }

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 2.58), stripeMat);
    stripe.position.set(sx * 1.18, 1.05, -1.66);
    root.add(stripe);

    const toolbox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 1.02), darkTrimMat);
    toolbox.position.set(sx * 0.90, 0.72, -0.78);
    root.add(toolbox);
  }

  // Sculpted tubular A-frame hydraulic recovery boom + chrome pistons + winch drum
  const boomTop = new THREE.Vector3(0, 2.38, -2.92);
  const boomUp = new THREE.Vector3(0, 1, 0);
  const addCylBetween = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.15, len, 12), mat);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(boomUp, dir.normalize());
    mesh.castShadow = true;
    root.add(mesh);
  };
  for (const sx of [-0.58, 0.58]) {
    addCylBetween(new THREE.Vector3(sx, 1.16, -0.68), boomTop, 0.088, steelMat);
    addCylBetween(new THREE.Vector3(sx * 0.85, 1.08, -1.62), new THREE.Vector3(sx * 0.45, 1.88, -2.02), 0.052, chromeMat);
  }
  const boomCap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), hazardMat);
  boomCap.position.copy(boomTop);
  root.add(boomCap);

  const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.76, 16), darkTrimMat);
  winchDrum.rotation.z = Math.PI / 2;
  winchDrum.position.set(0, 1.28, -1.08);
  root.add(winchDrum);

  // Rear rounded hazard bumper
  const rearBumper = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.26, 12), darkTrimMat);
  rearBumper.rotation.z = Math.PI / 2;
  rearBumper.position.set(0, 0.62, -2.96);
  root.add(rearBumper);
  for (let i = -3; i <= 3; i++) {
    const chev = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.06), i % 2 === 0 ? hazardMat : stripeMat);
    chev.position.set(i * 0.28, 0.62, -3.08);
    root.add(chev);
  }

  // Smooth rounded headlights & rear taillights
  for (const sx of [-0.82, 0.82]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), headlightMat);
    hl.scale.set(1.25, 0.75, 0.45);
    hl.position.set(sx, 1.10, 2.66);
    const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.42, 10), tailLightMat);
    tl.rotation.z = Math.PI / 2;
    tl.position.set(sx, 0.90, -2.98);
    root.add(hl, tl);
  }

  // Aerodynamic flashing amber roof lightbar + rounded beacons
  const beaconBar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.48, 12), darkTrimMat);
  beaconBar.rotation.z = Math.PI / 2;
  beaconBar.position.set(0, 2.68, 0.48);
  root.add(beaconBar);

  const beacons: THREE.MeshStandardMaterial[] = [];
  for (const sx of [-0.56, 0.56]) {
    const bMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 3.2,
      roughness: 0.12,
    });
    beacons.push(bMat);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), bMat);
    dome.scale.set(1.0, 1.15, 1.0);
    dome.position.set(sx, 2.80, 0.48);
    root.add(dome);
  }

  const beaconLight = new THREE.PointLight(0xff8c00, 0, 18, 1.4);
  beaconLight.position.set(0, 3.15, 0.48);
  root.add(beaconLight);

  // Curved semi-circular wheel-arch fenders + chunky tires with deep alloy rims (dual rear wheels!)
  const archGeo = new THREE.TorusGeometry(0.56, 0.09, 10, 16, Math.PI);
  archGeo.rotateY(Math.PI / 2);
  const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.34, 24);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.36, 18);
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.40, 12);
  hubGeo.rotateZ(Math.PI / 2);

  const wheels: THREE.Mesh[] = [];
  const wheelPositions: Array<[number, number, boolean]> = [
    [-1.10, 1.72, false],
    [1.10, 1.72, false],
    [-1.06, -1.78, true],
    [1.06, -1.78, true],
  ];
  for (const [wx, wz, isDualRear] of wheelPositions) {
    const arch = new THREE.Mesh(archGeo, darkTrimMat);
    arch.position.set(wx, 0.50, wz);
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

  // Steel tow cable extending rearward from rear hitch to rescued car nose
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
