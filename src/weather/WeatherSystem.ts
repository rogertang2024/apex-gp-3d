import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { TimeOfDay, WeatherType } from '../types';
import { createRainStreakTexture, createSoftPuffTexture } from '../utils/textures';

function createSunGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
  g.addColorStop(0.0, 'rgba(255, 255, 245, 1.0)');
  g.addColorStop(0.14, 'rgba(255, 246, 214, 0.96)');
  g.addColorStop(0.32, 'rgba(255, 224, 155, 0.45)');
  g.addColorStop(0.65, 'rgba(255, 195, 110, 0.10)');
  g.addColorStop(1.0, 'rgba(255, 180, 90, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WeatherSystem {
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private pmrem: THREE.PMREMGenerator;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private sky: Sky;

  // Visible 3D Sun disc + atmospheric glow sprite during daytime
  private sunGroup = new THREE.Group();
  private sunDisc: THREE.Mesh;
  private sunGlow: THREE.Sprite;
  private sunDirection = new THREE.Vector3(0.55, 0.42, -0.72).normalize();

  private skyEnvTarget: THREE.WebGLRenderTarget | null = null;
  private studioEnvTexture: THREE.Texture;

  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;
  private rainCount = 2400;

  private snowPoints: THREE.Points;
  private snowPositions: Float32Array;
  private snowCount = 2600;
  private snowTime = 0;

  // Thick glowing 3D lightning bolts + outer halo + storm sky flash (only during thunderstorm)
  private lightningGroup = new THREE.Group();
  private lightningSegments: THREE.Mesh[] = [];
  private lightningHalos: THREE.Mesh[] = [];
  private lightningLight: THREE.PointLight;
  private lightningTimer = 0.9;
  private lightningFlash = 0;
  private baseHemiIntensity = 0.28;
  private baseSunIntensity = 1.0;
  private baseStormBg = new THREE.Color(0x0b1220);
  private flashStormBg = new THREE.Color(0x334d73);
  private tmpSegUp = new THREE.Vector3(0, 1, 0);
  private tmpSegDir = new THREE.Vector3();
  private tmpSegMid = new THREE.Vector3();

  private weather: WeatherType = 'sunny';
  private timeOfDay: TimeOfDay = 'afternoon';
  private wetness = 0;
  private dynamicTimer = 0;

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    pmrem: THREE.PMREMGenerator,
    studioEnvTexture: THREE.Texture,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight
  ) {
    this.scene = scene;
    this.renderer = renderer;
    this.pmrem = pmrem;
    this.studioEnvTexture = studioEnvTexture;
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;

    // Rain particle pool (soft streaks)
    const geo = new THREE.BufferGeometry();
    this.rainPositions = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 140;
      this.rainPositions[i * 3 + 1] = Math.random() * 45;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 0.72,
      map: createRainStreakTexture(),
      transparent: true,
      opacity: 0.65,
      alphaTest: 0.01,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(geo, mat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    scene.add(this.rainPoints);

    // Snow particle pool (soft white drifting flakes)
    const snowGeo = new THREE.BufferGeometry();
    this.snowPositions = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * 130;
      this.snowPositions[i * 3 + 1] = Math.random() * 38;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 130;
    }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.78,
      map: createSoftPuffTexture(),
      transparent: true,
      opacity: 0.95,
      alphaTest: 0.02,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    scene.add(this.snowPoints);

    // Thick glowing 3D lightning bolt segments (10 main trunk + 8 branch segments = 18 total)
    // Uses CylinderGeometry + fog:false + toneMapped:false so bolts cut dramatically through dark storm fog!
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      fog: false,
      toneMapped: false,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const coreGeo = new THREE.CylinderGeometry(0.55, 0.85, 1.0, 6);
    const haloGeo = new THREE.CylinderGeometry(1.9, 2.8, 1.0, 6);
    for (let i = 0; i < 18; i++) {
      const core = new THREE.Mesh(coreGeo, coreMat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      this.lightningSegments.push(core);
      this.lightningHalos.push(halo);
      this.lightningGroup.add(core, halo);
    }
    this.lightningLight = new THREE.PointLight(0xdbeafe, 0, 420, 1.1);
    this.lightningGroup.name = 'thunderstorm-lightning';
    this.lightningGroup.frustumCulled = false;
    this.lightningGroup.visible = false;
    this.lightningGroup.add(this.lightningLight);
    scene.add(this.lightningGroup);

    // Physical atmospheric Sky dome
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    this.sky.name = 'atmospheric-sky';
    this.sky.visible = false;
    this.sky.material.uniforms['sunPosition'].value.copy(this.sunDirection);
    scene.add(this.sky);

    // Visible radiant Sun disc + atmospheric corona in the sky
    this.sunGroup.name = 'daytime-sun';
    this.sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(24, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xfffdf2, fog: false })
    );
    const glowMat = new THREE.SpriteMaterial({
      map: createSunGlowTexture(),
      color: 0xfff2cc,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.sunGlow = new THREE.Sprite(glowMat);
    this.sunGlow.scale.set(175, 175, 1);
    this.sunGroup.add(this.sunDisc, this.sunGlow);
    this.sunGroup.visible = false;
    scene.add(this.sunGroup);
  }

  public getSunDirection(): THREE.Vector3 {
    return this.sunDirection;
  }

  public setMenuMode(inMenu: boolean): void {
    if (inMenu) {
      this.sky.visible = false;
      this.sunGroup.visible = false;
      this.rainPoints.visible = false;
      this.snowPoints.visible = false;
      this.lightningGroup.visible = false;
      this.lightningFlash = 0;
      this.scene.fog = null;
      this.scene.background = new THREE.Color(0x0d1320);
      this.scene.environment = this.studioEnvTexture;
      this.scene.environmentIntensity = 0.95;
      this.sunLight.intensity = 0.0;
      this.hemiLight.intensity = 0.15;
    }
  }

  public configure(weather: WeatherType, timeOfDay: TimeOfDay, drawDistance: number): void {
    this.weather = weather;
    this.timeOfDay = timeOfDay;
    this.applyLighting(drawDistance);
  }

  public isNight(): boolean {
    return this.timeOfDay === 'night';
  }

  public getCloudCover(): number {
    switch (this.weather) {
      case 'sunny':
        return 0.0;
      case 'dynamic':
        return 0.25;
      case 'cloudy':
        return 0.6;
      case 'foggy':
        return 0.45;
      case 'overcast':
        return 0.85;
      case 'light_rain':
      case 'heavy_rain':
      case 'thunderstorm':
        return 1.0;
      case 'snow':
        return 0.9;
    }
  }

  public getWetness(): number {
    return this.wetness;
  }

  public getSnowiness(): number {
    return this.weather === 'snow' ? 1.0 : 0;
  }

  public isRaining(): boolean {
    return this.weather === 'light_rain' || this.weather === 'heavy_rain' || this.weather === 'thunderstorm';
  }

  public isThunderstorm(): boolean {
    return this.weather === 'thunderstorm';
  }

  public isSnowing(): boolean {
    return this.weather === 'snow';
  }

  private bakeSkyEnvironment(
    turbidity: number,
    rayleigh: number,
    sunDir: THREE.Vector3,
    isNight: boolean
  ): void {
    if (isNight) {
      this.scene.environment = this.studioEnvTexture;
      this.scene.environmentIntensity = 0.14;
      return;
    }

    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(100);
    const u = envSky.material.uniforms;
    u['turbidity'].value = turbidity;
    u['rayleigh'].value = rayleigh;
    u['mieCoefficient'].value = 0.003;
    u['mieDirectionalG'].value = 0.85;
    u['sunPosition'].value.copy(sunDir);
    envScene.add(envSky);

    // Add realistic sunlit tarmac ground bounce hemisphere so metallic/clearcoat sidepods never reflect black void
    const envGround = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 220),
      new THREE.MeshBasicMaterial({ color: 0x383e48, side: THREE.DoubleSide })
    );
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -2.0;
    envScene.add(envGround);

    this.skyEnvTarget?.dispose();
    this.skyEnvTarget = this.pmrem.fromScene(envScene, 0.03);
    this.scene.environment = this.skyEnvTarget.texture;
    // Match showroom reflection richness so car paint, rims, and clearcoat look consistent on track
    this.scene.environmentIntensity = this.weather === 'sunny' ? 0.92 : 0.85;
  }

  private applyLighting(drawDistance: number): void {
    let skyColor = 0x7ec0ee;
    let sunColor = 0xfff4d6;
    let sunIntensity = 3.6;
    let hemiSky = 0x7cb8ff;
    let hemiGround = 0x262420;
    let hemiIntensity = 0.34;
    let elevationDeg = 27; // Scenic visible angle that creates crisp sun vs shadow sides on the car!
    let azimuthDeg = 32;
    let turbidity = 3.2;
    let rayleigh = 1.65;

    switch (this.timeOfDay) {
      case 'sunrise':
        skyColor = 0xf4a261;
        sunColor = 0xff9a44;
        sunIntensity = 3.1;
        hemiSky = 0xfdba74;
        hemiGround = 0x261d1a;
        hemiIntensity = 0.32;
        elevationDeg = 10;
        azimuthDeg = 68;
        turbidity = 8.0;
        rayleigh = 3.2;
        break;
      case 'morning':
        skyColor = 0x7bc2f5;
        sunColor = 0xfff8e6;
        sunIntensity = 4.1;
        hemiSky = 0x9bd0ff;
        hemiGround = 0x1b1e24;
        hemiIntensity = 0.30;
        elevationDeg = 26;
        azimuthDeg = 52;
        turbidity = 1.6;
        rayleigh = 1.35;
        break;
      case 'afternoon':
        skyColor = 0x5eb2f0;
        sunColor = 0xfff8e8;
        sunIntensity = 4.55;
        hemiSky = 0x8ec8ff;
        hemiGround = 0x1b1e24;
        hemiIntensity = 0.28;
        elevationDeg = 34;
        azimuthDeg = 28;
        turbidity = 1.35;
        rayleigh = 1.2;
        break;
      case 'sunset':
        skyColor = 0xd96b43;
        sunColor = 0xff7b3a;
        sunIntensity = 3.2;
        hemiSky = 0xfb923c;
        hemiGround = 0x1f181a;
        hemiIntensity = 0.30;
        elevationDeg = 9;
        azimuthDeg = -45;
        turbidity = 9.5;
        rayleigh = 3.4;
        break;
      case 'night':
        skyColor = 0x060a14;
        sunColor = 0x93c5fd;
        sunIntensity = 0.45;
        hemiSky = 0x1e293b;
        hemiGround = 0x090c12;
        hemiIntensity = 0.22;
        elevationDeg = 35;
        azimuthDeg = -30;
        break;
    }

    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    this.sunDirection.setFromSphericalCoords(1, phi, theta).normalize();

    let fogNear = drawDistance * 0.36;
    let fogFar = drawDistance;

    if (this.weather === 'cloudy') {
      skyColor = this.timeOfDay === 'night' ? 0x090d16 : 0x94a3b8;
      sunIntensity *= 0.65;
      hemiIntensity += 0.14;
      turbidity = 9.0;
      this.wetness = 0;
    } else if (this.weather === 'overcast') {
      skyColor = this.timeOfDay === 'night' ? 0x090d16 : 0x64748b;
      sunIntensity *= 0.42;
      hemiIntensity += 0.22;
      fogFar *= 0.78;
      turbidity = 12.0;
      this.wetness = 0.15;
    } else if (this.weather === 'light_rain') {
      skyColor = this.timeOfDay === 'night' ? 0x090d16 : 0x475569;
      sunIntensity *= 0.38;
      hemiIntensity += 0.18;
      fogFar *= 0.68;
      this.wetness = 0.6;
    } else if (this.weather === 'heavy_rain') {
      skyColor = this.timeOfDay === 'night' ? 0x05080f : 0x334155;
      sunIntensity *= 0.25;
      hemiIntensity += 0.14;
      fogFar *= 0.52;
      this.wetness = 1.0;
    } else if (this.weather === 'thunderstorm') {
      skyColor = 0x0b1220;
      sunColor = 0x94a3b8;
      sunIntensity = 0.28;
      hemiSky = 0x1e293b;
      hemiGround = 0x090c12;
      hemiIntensity = 0.18;
      fogFar *= 0.45;
      turbidity = 14.0;
      this.wetness = 1.0;
    } else if (this.weather === 'snow') {
      skyColor = this.timeOfDay === 'night' ? 0x111827 : 0xdbe6f0;
      sunColor = 0xeff6ff;
      sunIntensity *= 0.58;
      hemiSky = 0xe2e8f0;
      hemiGround = 0x94a3b8;
      hemiIntensity += 0.32;
      fogFar *= 0.62;
      turbidity = 11.0;
      this.wetness = 0.15;
    } else if (this.weather === 'foggy') {
      skyColor = this.timeOfDay === 'night' ? 0x0f172a : 0xcbd5e1;
      sunIntensity *= 0.45;
      hemiIntensity += 0.2;
      fogNear = 30;
      fogFar = Math.min(drawDistance, 210);
      this.wetness = 0.2;
    } else {
      this.wetness = 0;
    }

    // Zero near/midground fog on clear sunny days (only distant mountains 560m+ pick up horizon air perspective);
    // reserve exponential mist for rain, overcast, and foggy weather.
    let hazeColor = skyColor;
    if (this.weather === 'sunny' || this.weather === 'dynamic') {
      if (this.timeOfDay === 'afternoon') hazeColor = 0xbde0fa;
      else if (this.timeOfDay === 'morning') hazeColor = 0xc5e4fb;
      else if (this.timeOfDay === 'sunrise' || this.timeOfDay === 'sunset') hazeColor = 0xe8a87c;
    }

    this.scene.background = new THREE.Color(skyColor);
    if (this.weather === 'sunny' || this.weather === 'cloudy' || this.weather === 'dynamic') {
      const clearNear = this.weather === 'cloudy' ? 320 : 560;
      const clearFar = Math.max(1650, drawDistance * 2.4);
      this.scene.fog = new THREE.Fog(hazeColor, clearNear, clearFar);
    } else {
      const fogDensity =
        this.weather === 'foggy'
          ? 0.0052
          : this.weather === 'thunderstorm'
          ? 0.0028
          : this.weather === 'heavy_rain'
          ? 0.0024
          : this.weather === 'snow'
          ? 0.0018
          : 0.00145;
      this.scene.fog = new THREE.FogExp2(hazeColor, fogDensity);
    }
    void fogNear;
    void fogFar;
    this.sunLight.color.setHex(sunColor);
    this.sunLight.intensity = sunIntensity;
    this.hemiLight.color.setHex(hemiSky);
    this.hemiLight.groundColor.setHex(hemiGround);
    this.hemiLight.intensity = hemiIntensity;
    this.baseHemiIntensity = hemiIntensity;
    this.baseSunIntensity = sunIntensity;

    // Show physical Sky dome + visible glowing Sun during daytime
    const isDaytime = this.timeOfDay !== 'night';
    const showSkyDome =
      isDaytime &&
      this.weather !== 'heavy_rain' &&
      this.weather !== 'thunderstorm' &&
      this.weather !== 'foggy';
    this.sky.visible = showSkyDome;
    if (showSkyDome) {
      const uniforms = this.sky.material.uniforms;
      uniforms['turbidity'].value = turbidity;
      uniforms['rayleigh'].value = rayleigh;
      uniforms['mieCoefficient'].value = this.weather === 'sunny' ? 0.002 : 0.0055;
      uniforms['mieDirectionalG'].value = 0.88;
      uniforms['sunPosition'].value.copy(this.sunDirection);
    }

    const showSunDisc = isDaytime && (this.weather === 'sunny' || this.weather === 'cloudy' || this.weather === 'dynamic');
    this.sunGroup.visible = showSunDisc;
    if (showSunDisc) {
      (this.sunDisc.material as THREE.MeshBasicMaterial).color.setHex(
        this.timeOfDay === 'sunset' || this.timeOfDay === 'sunrise' ? 0xffb366 : 0xfffef2
      );
      (this.sunGlow.material as THREE.SpriteMaterial).color.setHex(
        this.timeOfDay === 'sunset' || this.timeOfDay === 'sunrise' ? 0xff8c42 : 0xfff0c2
      );
      (this.sunGlow.material as THREE.SpriteMaterial).opacity = this.weather === 'sunny' ? 0.96 : 0.48;
    }

    // Bake realistic directional sky IBL into scene.environment
    this.bakeSkyEnvironment(turbidity, rayleigh, this.sunDirection, !isDaytime);

    this.rainPoints.visible = this.isRaining();
    this.snowPoints.visible = this.isSnowing();
    if (!this.isThunderstorm()) {
      this.lightningGroup.visible = false;
      this.lightningFlash = 0;
    } else {
      this.lightningTimer = 0.7;
    }
    void this.renderer;
  }

  private placeBoltSegment(index: number, a: THREE.Vector3, b: THREE.Vector3, thickness: number): void {
    const core = this.lightningSegments[index];
    const halo = this.lightningHalos[index];
    this.tmpSegDir.subVectors(b, a);
    const len = this.tmpSegDir.length();
    if (len < 0.01) return;
    this.tmpSegMid.addVectors(a, b).multiplyScalar(0.5);
    core.position.copy(this.tmpSegMid);
    halo.position.copy(this.tmpSegMid);
    this.tmpSegDir.multiplyScalar(1 / len);
    core.quaternion.setFromUnitVectors(this.tmpSegUp, this.tmpSegDir);
    halo.quaternion.copy(core.quaternion);
    core.scale.set(thickness, len, thickness);
    halo.scale.set(thickness * 1.15, len, thickness * 1.15);
    core.visible = true;
    halo.visible = true;
  }

  private triggerLightningBolt(
    focusPos: THREE.Vector3,
    trackDistFn?: (x: number, z: number) => number,
    forwardDir?: THREE.Vector3
  ): void {
    // Prefer striking in the visible forward sky (within ±62° of camera/car heading),
    // always strictly clear of the road, barriers, garages, grandstands/spectators, and cars (>= 54m from track).
    const baseYaw = forwardDir ? Math.atan2(forwardDir.x, forwardDir.z) : Math.random() * Math.PI * 2;
    let sx = focusPos.x + Math.sin(baseYaw) * 145;
    let sz = focusPos.z + Math.cos(baseYaw) * 145;
    let found = false;

    for (let attempt = 0; attempt < 28; attempt++) {
      const spread = attempt < 18 ? (Math.random() - 0.5) * 2.15 : Math.random() * Math.PI * 2;
      const ang = attempt < 18 ? baseYaw + spread : spread;
      const dist = 95 + Math.random() * 145;
      const cx = focusPos.x + Math.sin(ang) * dist;
      const cz = focusPos.z + Math.cos(ang) * dist;
      const roadDist = trackDistFn ? trackDistFn(cx, cz) : 999;
      if (roadDist > 54) {
        sx = cx;
        sz = cz;
        found = true;
        break;
      }
    }

    if (!found) {
      // Fallback: still fire a bright overhead sky-flash even if surrounded by tight corners
      this.lightningFlash = 0.7;
      for (let i = 0; i < this.lightningSegments.length; i++) {
        this.lightningSegments[i].visible = false;
        this.lightningHalos[i].visible = false;
      }
      return;
    }

    const topY = 145;
    const trunkPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const jitter = i === 0 || i === 10 ? 0 : 14.0;
      trunkPts.push(
        new THREE.Vector3(
          sx + (Math.random() - 0.5) * jitter,
          topY * (1 - t),
          sz + (Math.random() - 0.5) * jitter
        )
      );
    }

    let segIdx = 0;
    for (let i = 0; i < 10; i++) {
      this.placeBoltSegment(segIdx++, trunkPts[i], trunkPts[i + 1], 1.15 - i * 0.04);
    }

    // Branch 1 off trunk node 3
    let prev = trunkPts[3].clone();
    for (let i = 1; i <= 4; i++) {
      const next = prev.clone().add(
        new THREE.Vector3(8 + (Math.random() - 0.5) * 9, -15 - Math.random() * 6, (Math.random() - 0.5) * 14)
      );
      this.placeBoltSegment(segIdx++, prev, next, 0.62 - i * 0.08);
      prev = next;
    }

    // Branch 2 off trunk node 5
    prev = trunkPts[5].clone();
    for (let i = 1; i <= 4; i++) {
      const next = prev.clone().add(
        new THREE.Vector3(-8 + (Math.random() - 0.5) * 9, -14 - Math.random() * 6, (Math.random() - 0.5) * 14)
      );
      this.placeBoltSegment(segIdx++, prev, next, 0.56 - i * 0.08);
      prev = next;
    }

    this.lightningLight.position.set(sx, 62, sz);
    this.lightningGroup.visible = true;
    this.lightningFlash = 1.0;
  }

  public update(
    dt: number,
    focusPos: THREE.Vector3,
    drawDistance: number,
    trackDistFn?: (x: number, z: number) => number,
    forwardDir?: THREE.Vector3
  ): void {
    // Anchor visible Sun infinitely far relative to player camera so it stays fixed on the sky dome
    if (this.sunGroup.visible) {
      this.sunGroup.position.copy(focusPos).addScaledVector(this.sunDirection, 850);
    }

    // Move directional sunlight & tight high-res shadow frustum to track the player car!
    this.sunLight.target.position.set(focusPos.x, focusPos.y, focusPos.z);
    this.sunLight.position.copy(focusPos).addScaledVector(this.sunDirection, 140);
    this.sunLight.target.updateMatrixWorld();

    if (this.weather === 'dynamic') {
      this.dynamicTimer += dt;
      if (this.dynamicTimer > 28) {
        this.dynamicTimer = 0;
        const cycle: WeatherType[] = ['sunny', 'cloudy', 'light_rain', 'overcast'];
        const next = cycle[Math.floor(Math.random() * cycle.length)];
        this.weather = next;
        this.applyLighting(drawDistance);
      }
    }

    if (this.rainPoints.visible) {
      const speed = this.weather === 'thunderstorm' ? 52 : this.weather === 'heavy_rain' ? 42 : 28;
      for (let i = 0; i < this.rainCount; i++) {
        let y = this.rainPositions[i * 3 + 1] - speed * dt;
        if (y < 0) {
          y = 42;
          this.rainPositions[i * 3] = focusPos.x + (Math.random() - 0.5) * 120;
          this.rainPositions[i * 3 + 2] = focusPos.z + (Math.random() - 0.5) * 120;
        }
        this.rainPositions[i * 3 + 1] = y;
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }

    if (this.isThunderstorm()) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 2.2 + Math.random() * 2.8;
        this.triggerLightningBolt(focusPos, trackDistFn, forwardDir);
      }
      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.0);
        const flicker =
          this.lightningFlash > 0.52 ||
          (this.lightningFlash > 0.18 && this.lightningFlash < 0.36);
        this.lightningGroup.visible = flicker;
        this.lightningLight.intensity = flicker ? this.lightningFlash * 32 : 0;
        this.hemiLight.intensity = this.baseHemiIntensity + (flicker ? this.lightningFlash * 2.2 : 0);
        this.sunLight.intensity = this.baseSunIntensity + (flicker ? this.lightningFlash * 1.9 : 0);
        if (this.scene.background instanceof THREE.Color) {
          this.scene.background
            .copy(this.baseStormBg)
            .lerp(this.flashStormBg, flicker ? this.lightningFlash : 0);
        }
      } else {
        this.lightningGroup.visible = false;
        this.hemiLight.intensity = this.baseHemiIntensity;
        this.sunLight.intensity = this.baseSunIntensity;
        if (this.scene.background instanceof THREE.Color) {
          this.scene.background.copy(this.baseStormBg);
        }
      }
    }

    if (this.snowPoints.visible) {
      this.snowTime += dt;
      const span = 120;
      const half = span * 0.5;
      const maxH = 34;
      for (let i = 0; i < this.snowCount; i++) {
        let x = this.snowPositions[i * 3] + Math.sin(this.snowTime * 1.6 + i * 0.37) * 2.2 * dt;
        let y = this.snowPositions[i * 3 + 1] - (5.2 + (i % 5) * 0.65) * dt;
        let z = this.snowPositions[i * 3 + 2] + Math.cos(this.snowTime * 1.3 + i * 0.51) * 1.8 * dt;
        // Modulo-wrap around the car so dense snowfall never thins out or stops at high speed!
        if (y < 0) y += maxH;
        const dx = x - focusPos.x;
        const dz = z - focusPos.z;
        if (dx < -half) x += span;
        else if (dx > half) x -= span;
        if (dz < -half) z += span;
        else if (dz > half) z -= span;
        this.snowPositions[i * 3] = x;
        this.snowPositions[i * 3 + 1] = y;
        this.snowPositions[i * 3 + 2] = z;
      }
      this.snowPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
