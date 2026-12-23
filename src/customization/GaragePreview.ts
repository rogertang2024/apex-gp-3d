import * as THREE from 'three';
import { CarCustomization, CarSpec } from '../types';
import { buildFormulaCarMesh, FormulaCarVisuals } from '../vehicles/FormulaCarMesh';
import {
  createCarbonFiberTexture,
  createGarageBannerTexture,
  createGarageFloorTexture,
  createGarageWallScreenTexture,
  createTurntableTexture,
} from '../utils/textures';

const TURNTABLE_TOP_Y = 0.08;

export class GarageShowroom {
  public group = new THREE.Group();
  private turntableGroup = new THREE.Group();
  private carVisuals: FormulaCarVisuals | null = null;

  private camYaw = 0.62;
  private camPitch = 0.21;
  private yawVel = 0;
  private distance = 6.1;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  constructor(scene: THREE.Scene, canvas: HTMLCanvasElement) {
    this.group.position.set(0, -100, 0); // Isolated below race circuit
    scene.add(this.group);

    this.buildGarageEnvironment();
    this.buildRotatingTurntable();
    this.group.add(this.turntableGroup);

    canvas.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.yawVel = 0;
    });
    window.addEventListener('mouseup', () => {
      this.isDragging = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.yawVel = -dx * 0.0085;
      this.camYaw += this.yawVel;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0045, 0.08, 0.44);
    });
  }

  private buildRotatingTurntable(): void {
    // Stationary outer pit-bay plinth collar embedded in the floor
    const outerCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(3.72, 3.84, 0.055, 72),
      new THREE.MeshStandardMaterial({ color: 0x1b202b, metalness: 0.78, roughness: 0.32 })
    );
    outerCollar.position.y = 0.027;
    outerCollar.receiveShadow = true;
    this.group.add(outerCollar);

    // Recessed glowing volt-lime under-lip LED ring around the rotating disc
    const ledUnderRing = new THREE.Mesh(
      new THREE.RingGeometry(3.48, 3.57, 72),
      new THREE.MeshBasicMaterial({ color: 0xd9ff2b, side: THREE.DoubleSide })
    );
    ledUnderRing.rotation.x = -Math.PI / 2;
    ledUnderRing.position.y = 0.058;
    this.group.add(ledUnderRing);

    // Physical rotating machined turntable platform (rotates together with the F1 car!)
    const deckTex = createTurntableTexture();
    const deckMat = new THREE.MeshStandardMaterial({
      map: deckTex,
      roughness: 0.34,
      metalness: 0.58,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x3b4454,
      metalness: 0.88,
      roughness: 0.24,
    });
    const deckDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(3.45, 3.49, TURNTABLE_TOP_Y, 72),
      [rimMat, deckMat, rimMat]
    );
    deckDisc.position.y = TURNTABLE_TOP_Y * 0.5;
    deckDisc.receiveShadow = true;
    this.turntableGroup.add(deckDisc);

    // Subtle machined bevel ring on top edge of rotating disc
    const bevelRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.44, 0.022, 10, 72),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.92, roughness: 0.2 })
    );
    bevelRing.rotation.x = Math.PI / 2;
    bevelRing.position.y = TURNTABLE_TOP_Y;
    this.turntableGroup.add(bevelRing);
  }

  private buildGarageEnvironment(): void {
    const floorTex = createGarageFloorTexture();
    const carbonTex = createCarbonFiberTexture();
    const screenTex = createGarageWallScreenTexture();
    const bannerTex = createGarageBannerTexture('APEX GP  //  PIT BAY 01');

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x12161f, roughness: 0.62, metalness: 0.25 });
    const panelDarkMat = new THREE.MeshStandardMaterial({ map: carbonTex, color: 0x262c38, roughness: 0.45, metalness: 0.35 });
    const trimMetalMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.28 });
    const redCabinetMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.45, roughness: 0.32 });
    const ledCyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const ledLimeMat = new THREE.MeshBasicMaterial({ color: 0xd9ff2b });
    const softboxMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

    // 1. Epoxy Motorsport Pit-Bay Floor (20m × 18m)
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 18),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.26, metalness: 0.42 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Pit-box safety floor stripes framing the turntable bay
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xd9ff2b, transparent: true, opacity: 0.72 });
    for (const sx of [-4.6, 4.6]) {
      const sideStripe = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 11.5), stripeMat);
      sideStripe.rotation.x = -Math.PI / 2;
      sideStripe.position.set(sx, 0.004, -0.4);
      this.group.add(sideStripe);
    }

    // 2. Enclosed F1 Pit Garage Walls (Back, Left, Right, Front behind camera) & Ceiling
    const wallH = 5.0;
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(20, wallH, 0.3), wallMat);
    backWall.position.set(0, wallH / 2, -8.4);
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(20, wallH, 0.3), wallMat);
    frontWall.position.set(0, wallH / 2, 8.6);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, wallH, 17.3), wallMat);
    leftWall.position.set(-9.2, wallH / 2, 0.1);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, wallH, 17.3), wallMat);
    rightWall.position.set(9.2, wallH / 2, 0.1);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(20, 18), new THREE.MeshStandardMaterial({ color: 0x090c12, roughness: 0.85 }));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = wallH;
    this.group.add(backWall, frontWall, leftWall, rightWall, ceiling);

    // 3. Modular Partition Pillars + Recessed Vertical LED Light Columns along Walls
    for (const wx of [-6.4, -3.2, 0, 3.2, 6.4]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.28, wallH, 0.32), panelDarkMat);
      pillar.position.set(wx, wallH / 2, -8.2);
      this.group.add(pillar);

      if (wx !== 0) {
        const ledCol = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.4, 0.05), Math.abs(wx) > 4 ? ledCyanMat : ledLimeMat);
        ledCol.position.set(wx, 2.1, -8.02);
        this.group.add(ledCol);
      }
    }
    for (const wz of [-5.2, -1.6, 2.0, 5.4]) {
      for (const side of [-1, 1]) {
        const sidePillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, wallH, 0.3), panelDarkMat);
        sidePillar.position.set(side * 9.0, wallH / 2, wz);
        const sideLed = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.1, 0.05), side < 0 ? ledCyanMat : ledLimeMat);
        sideLed.position.set(side * 8.82, 2.05, wz);
        this.group.add(sidePillar, sideLed);
      }
    }

    // 4. Illuminated Team Header Banner & Live Telemetry Monitors on Back & Left Walls
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 1.05),
      new THREE.MeshBasicMaterial({ map: bannerTex })
    );
    banner.position.set(0, 4.12, -8.18);
    this.group.add(banner);

    const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
    const backScreenFrame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.85, 0.1), panelDarkMat);
    backScreenFrame.position.set(0, 2.35, -8.2);
    const backScreen = new THREE.Mesh(new THREE.PlaneGeometry(3.42, 1.68), screenMat);
    backScreen.position.set(0, 2.35, -8.14);
    this.group.add(backScreenFrame, backScreen);

    const leftScreenFrame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.7, 3.3), panelDarkMat);
    leftScreenFrame.position.set(-9.0, 2.4, -1.2);
    const leftScreen = new THREE.Mesh(new THREE.PlaneGeometry(3.12, 1.54), screenMat);
    leftScreen.rotation.y = Math.PI / 2;
    leftScreen.position.set(-8.93, 2.4, -1.2);
    this.group.add(leftScreenFrame, leftScreen);

    // 5. Overhead Steel Roof Trusses + Recessed Studio Softbox Light Panels
    for (const tz of [-5.2, -1.8, 1.6, 5.0]) {
      const truss = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.22, 0.22), trimMetalMat);
      truss.position.set(0, wallH - 0.14, tz);
      this.group.add(truss);
    }
    for (const sx of [-2.4, 0, 2.4]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.1, 7.4), panelDarkMat);
      housing.position.set(sx, wallH - 0.22, -0.3);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 7.1), softboxMat);
      panel.rotation.x = Math.PI / 2;
      panel.position.set(sx, wallH - 0.28, -0.3);
      this.group.add(housing, panel);
    }

    // 6. Right-Wall F1 Tire Racks (stacked clean-rubber spare tires + metallic rims)
    const tireRubberMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.82, metalness: 0.05 });
    const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.32, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.33, 14);
    hubGeo.rotateZ(Math.PI / 2);

    const rackGroup = new THREE.Group();
    rackGroup.position.set(7.9, 0, -2.0);
    for (const postZ of [-1.8, 1.8]) {
      for (const postX of [-0.36, 0.36]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.3, 0.06), trimMetalMat);
        post.position.set(postX, 1.15, postZ);
        rackGroup.add(post);
      }
    }
    for (const shelfY of [0.55, 1.45]) {
      const railL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 3.65), trimMetalMat);
      railL.position.set(-0.28, shelfY - 0.25, 0);
      const railR = railL.clone();
      railR.position.x = 0.28;
      rackGroup.add(railL, railR);

      for (let t = 0; t < 6; t++) {
        const tz = -1.35 + t * 0.54;
        const tire = new THREE.Mesh(tireGeo, tireRubberMat);
        tire.rotation.y = Math.PI / 2;
        tire.position.set(0, shelfY, tz);
        const hub = new THREE.Mesh(hubGeo, trimMetalMat);
        hub.rotation.y = Math.PI / 2;
        hub.position.set(0, shelfY, tz);
        rackGroup.add(tire, hub);
      }
    }
    this.group.add(rackGroup);

    // 7. Left-Wall Rolling F1 Tool Chests & Pit Engineering Cart
    for (let i = 0; i < 2; i++) {
      const chest = new THREE.Group();
      chest.position.set(-8.1, 0, -4.4 + i * 2.1);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.05, 1.55), i === 0 ? redCabinetMat : panelDarkMat);
      body.position.y = 0.62;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 1.6), trimMetalMat);
      top.position.y = 1.16;
      chest.add(body, top);
      for (let d = 0; d < 4; d++) {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 1.25), trimMetalMat);
        handle.position.set(0.44, 0.28 + d * 0.22, 0);
        chest.add(handle);
      }
      this.group.add(chest);
    }

    // Back-left pit-wall telemetry stand
    const stand = new THREE.Group();
    stand.position.set(-5.2, 0, -6.5);
    stand.rotation.y = 0.42;
    const standBase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 0.68), panelDarkMat);
    standBase.position.y = 0.55;
    const standScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.58), screenMat);
    standScreen.position.set(0, 1.48, 0.16);
    standScreen.rotation.x = -0.18;
    const standBack = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.64, 0.08), trimMetalMat);
    standBack.position.set(0, 1.48, 0.11);
    standBack.rotation.x = -0.18;
    stand.add(standBase, standBack, standScreen);
    this.group.add(stand);

    // 8. Studio Automotive Launch Lighting Rig (targets anchored inside garage group so lights aim cleanly at turntable!)
    const studioHemi = new THREE.HemisphereLight(0xe2e8f0, 0x1b202b, 0.52);

    const lightTarget = new THREE.Object3D();
    lightTarget.position.set(0, 0.55, 0);
    this.group.add(lightTarget);

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 2.35);
    keyLight.position.set(4.4, 6.2, 4.8);
    keyLight.target = lightTarget;
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -5;
    keyLight.shadow.camera.right = 5;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    keyLight.shadow.bias = -0.0005;

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 1.05);
    fillLight.position.set(-5.8, 3.4, 2.8);
    fillLight.target = lightTarget;

    const rimLight = new THREE.DirectionalLight(0xf8fafc, 1.25);
    rimLight.position.set(-2.2, 3.8, -6.2);
    rimLight.target = lightTarget;

    const overheadSoft = new THREE.PointLight(0xf8fafc, 1.65, 18, 1.4);
    overheadSoft.position.set(0, 4.5, 0);

    this.group.add(studioHemi, keyLight, fillLight, rimLight, overheadSoft);
  }

  public adjustZoom(deltaY: number): void {
    this.distance = THREE.MathUtils.clamp(this.distance + Math.sign(deltaY) * 0.4, 4.1, 7.6);
  }

  public showCar(spec: CarSpec, custom: CarCustomization): void {
    if (this.carVisuals) {
      this.turntableGroup.remove(this.carVisuals.root);
      this.turntableGroup.remove(this.carVisuals.contactShadow);
      this.carVisuals.wheels.forEach((w) => this.turntableGroup.remove(w));
    }

    this.carVisuals = buildFormulaCarMesh(spec);
    this.carVisuals.applyCustomization(custom);
    this.carVisuals.helmetGroup.visible = true;

    // Seat the car using its EXACT GLB axle offsets so wheels stay 100% locked onto suspension wishbones
    // while the tire bottoms touch flush on the rotating turntable top surface!
    const restOffsets = this.carVisuals.wheelRestOffsets;
    const radii = this.carVisuals.wheelRadii;
    const lowestTireBottomLocal = Math.min(
      restOffsets[0].y - radii[0],
      restOffsets[1].y - radii[1],
      restOffsets[2].y - radii[2],
      restOffsets[3].y - radii[3]
    );
    const carRootY = TURNTABLE_TOP_Y - lowestTireBottomLocal;

    this.carVisuals.root.position.set(0, carRootY, 0);
    this.turntableGroup.add(this.carVisuals.root);

    this.carVisuals.contactShadow.position.set(0, TURNTABLE_TOP_Y + 0.004, 0);
    this.carVisuals.contactShadow.rotation.set(-Math.PI / 2, 0, 0);
    this.turntableGroup.add(this.carVisuals.contactShadow);

    this.carVisuals.wheels.forEach((w, i) => {
      w.position.set(restOffsets[i].x, restOffsets[i].y + carRootY, restOffsets[i].z);
      w.quaternion.identity();
      this.turntableGroup.add(w);
    });
  }

  public applyCustomization(custom: CarCustomization): void {
    this.carVisuals?.applyCustomization(custom);
  }

  public updateCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    if (!this.isDragging) {
      // Smooth physical rotation of the turntable platform & car inside the stationary F1 garage
      this.turntableGroup.rotation.y += dt * 0.24;
      if (Math.abs(this.yawVel) > 0.0002) {
        this.camYaw += this.yawVel;
        this.yawVel *= Math.pow(0.06, dt);
      }
    }

    const center = this.group.position;
    const horiz = Math.cos(this.camPitch) * this.distance;
    const vert = Math.sin(this.camPitch) * this.distance;
    camera.position.set(
      center.x + Math.sin(this.camYaw) * horiz,
      center.y + 0.68 + vert,
      center.z + Math.cos(this.camYaw) * horiz
    );
    camera.lookAt(center.x, center.y + 0.42, center.z);
    camera.fov = 44;
    camera.updateProjectionMatrix();
  }
}
