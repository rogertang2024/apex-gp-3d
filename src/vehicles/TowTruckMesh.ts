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
 * Clean 3D F1 trackside recovery tow truck with flashing amber beacons,
 * tow boom, and steel recovery cable that attaches to the rescued car's nose.
 */
export function buildTowTruckMesh(): TowTruckVisuals {
  const root = new THREE.Group();
  root.name = 'tow-truck';
  root.visible = false;

  const safetyYellowMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    roughness: 0.28,
    metalness: 0.22,
    clearcoat: 0.7,
    clearcoatRoughness: 0.14,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    roughness: 0.62,
    metalness: 0.35,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.32,
    metalness: 0.85,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.08,
    metalness: 0.6,
    clearcoat: 1.0,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15181d,
    roughness: 0.86,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3c4,
    emissiveIntensity: 2.0,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 1.8,
  });

  // Heavy-duty chassis frame
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.55, 5.4), darkTrimMat);
  chassis.position.set(0, 0.68, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  root.add(chassis);

  // Rear flatbed deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.22, 3.0), safetyYellowMat);
  deck.position.set(0, 1.04, -1.05);
  deck.castShadow = true;
  root.add(deck);

  // Forward cab (+Z is forward)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.22, 1.42, 2.05), safetyYellowMat);
  cab.position.set(0, 1.66, 1.35);
  cab.castShadow = true;
  root.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.72, 0.12), glassMat);
  windshield.position.set(0, 1.84, 2.36);
  root.add(windshield);

  const sideWinGeo = new THREE.BoxGeometry(2.26, 0.58, 1.15);
  const sideWins = new THREE.Mesh(sideWinGeo, glassMat);
  sideWins.position.set(0, 1.86, 1.42);
  root.add(sideWins);

  // Angled A-frame recovery boom rising from the rear deck
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.30, 2.6), steelMat);
  boom.position.set(0, 1.82, -1.65);
  boom.rotation.x = 0.48;
  boom.castShadow = true;
  root.add(boom);

  // Rear hitch bar
  const hitch = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 0.32), steelMat);
  hitch.position.set(0, 0.52, -2.85);
  root.add(hitch);

  // High-visibility safety stripe along flatbed sides
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const stripeGeo = new THREE.BoxGeometry(2.40, 0.12, 2.95);
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.position.set(0, 1.05, -1.05);
  root.add(stripe);

  // Front headlights & rear taillights
  for (const sx of [-0.78, 0.78]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.1), headlightMat);
    hl.position.set(sx, 1.05, 2.42);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.20, 0.1), tailLightMat);
    tl.position.set(sx, 0.92, -2.68);
    root.add(hl, tl);
  }

  // Flashing amber roof lightbar beacons
  const beaconBar = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.10, 0.32), darkTrimMat);
  beaconBar.position.set(0, 2.42, 1.45);
  root.add(beaconBar);

  const beacons: THREE.MeshStandardMaterial[] = [];
  for (const sx of [-0.52, 0.52]) {
    const bMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 3.0,
      roughness: 0.18,
    });
    beacons.push(bMat);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.18, 12), bMat);
    dome.position.set(sx, 2.55, 1.45);
    root.add(dome);
  }

  const beaconLight = new THREE.PointLight(0xff8c00, 0, 16, 1.4);
  beaconLight.position.set(0, 2.95, 1.45);
  root.add(beaconLight);

  // 4 chunky truck wheels
  const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.38, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels: THREE.Mesh[] = [];
  for (const [wx, wz] of [
    [-1.12, 1.55],
    [1.12, 1.55],
    [-1.12, -1.55],
    [1.12, -1.55],
  ] as const) {
    const wm = new THREE.Mesh(wheelGeo, tireMat);
    wm.position.set(wx, 0.48, wz);
    wm.castShadow = true;
    root.add(wm);
    wheels.push(wm);
  }

  // Steel tow cable extending rearward from truck hitch (-2.85) to rescued car nose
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
      const pulseA = Math.sin(timeSec * 14.0) > 0 ? 4.2 : 0.35;
      const pulseB = Math.sin(timeSec * 14.0 + Math.PI) > 0 ? 4.2 : 0.35;
      beacons[0].emissiveIntensity = pulseA;
      beacons[1].emissiveIntensity = pulseB;
      beaconLight.intensity = 2.4 + Math.max(pulseA, pulseB) * 0.6;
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
