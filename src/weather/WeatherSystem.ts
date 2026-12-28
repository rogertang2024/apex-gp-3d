import * as THREE from 'three';
import { TimeOfDay, WeatherType } from '../types';
import { createRainStreakTexture, createSoftPuffTexture } from '../utils/textures';
import { applySkyPreset, createPhotorealSkyDome, SkyDomeUniforms, SkyPresetParams } from '../utils/skyboxes';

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
  private skyMesh: THREE.Mesh;
  private skyUniforms: SkyDomeUniforms;
  private skyElapsed = 0;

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
  private baseStormBg = new THREE.Color(0x1b273a);
  private flashStormBg = new THREE.Color(0x52719c);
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

    // Atmospheric HDR-range Skybox Dome with layered clouds, horizon scattering & night stars
    const skyDome = createPhotorealSkyDome(4200);
    this.skyMesh = skyDome.mesh;
    this.skyUniforms = skyDome.uniforms;
    this.skyMesh.visible = false;
    scene.add(this.skyMesh);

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
      this.skyMesh.visible = false;
      this.sunGroup.visible = false;
      this.rainPoints.visible = false;
      this.snowPoints.visible = false;
      this.lightningGroup.visible = false;
      this.lightningFlash = 0;
      this.scene.fog = null;
      this.scene.background = new THREE.Color(0x0d1320);
      this.scene.environment = this.studioEnvTexture;
      this.scene.environmentIntensity = 1.18;
      this.sunLight.intensity = 0.0;
      this.hemiLight.intensity = 0.26;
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

  private getSkyPreset(): SkyPresetParams {
    if (this.weather === 'thunderstorm') {
      const nightStorm = this.timeOfDay === 'night';
      return {
        zenith: nightStorm ? 0x162235 : 0x3b4d63,
        horizon: nightStorm ? 0x344a66 : 0x6f849c,
        ground: nightStorm ? 0x1a222d : 0x374151,
        sun: nightStorm ? 0xa4c0e0 : 0xdbe7f5,
        cloud: nightStorm ? 0x4c627e : 0x8ea2b8,
        cloudShadow: nightStorm ? 0x1c2a3e : 0x3c4e63,
        cloudCoverage: 0.92,
        cloudSharpness: 0.65,
        stars: 0.0,
      };
    }
    if (this.weather === 'heavy_rain') {
      return {
        zenith: 0x1f2b3a,
        horizon: 0x475569,
        ground: 0x1a202c,
        sun: 0xcbd5e1,
        cloud: 0x64748b,
        cloudShadow: 0x243040,
        cloudCoverage: 0.92,
        cloudSharpness: 0.65,
        stars: 0.0,
      };
    }
    if (this.weather === 'snow') {
      return {
        zenith: this.timeOfDay === 'night' ? 0x111827 : 0x9fb5cc,
        horizon: this.timeOfDay === 'night' ? 0x1e293b : 0xe2eaf2,
        ground: 0xcbd5e1,
        sun: 0xf8fafc,
        cloud: 0xeef3f8,
        cloudShadow: 0x8ea3b8,
        cloudCoverage: 0.84,
        cloudSharpness: 0.45,
        stars: this.timeOfDay === 'night' ? 0.35 : 0.0,
      };
    }
    if (this.timeOfDay === 'night') {
      return {
        zenith: 0x040710,
        horizon: 0x14223a,
        ground: 0x090d16,
        sun: 0x93c5fd,
        cloud: 0x1b273c,
        cloudShadow: 0x090f1d,
        cloudCoverage: this.weather === 'cloudy' ? 0.55 : 0.16,
        cloudSharpness: 0.45,
        stars: this.weather === 'sunny' || this.weather === 'dynamic' ? 1.0 : 0.25,
      };
    }
    if (this.timeOfDay === 'sunset' || this.timeOfDay === 'sunrise') {
      const isSunset = this.timeOfDay === 'sunset';
      return {
        zenith: isSunset ? 0x1e3562 : 0x29528a,
        horizon: isSunset ? 0xee8544 : 0xf4a969,
        ground: 0x2e211b,
        sun: isSunset ? 0xff9a4a : 0xffbb73,
        cloud: isSunset ? 0xffb37d : 0xffd2a6,
        cloudShadow: isSunset ? 0x5c3645 : 0x62506b,
        cloudCoverage: this.weather === 'sunny' ? 0.24 : 0.62,
        cloudSharpness: 0.60,
        stars: 0.0,
      };
    }
    if (this.weather === 'overcast' || this.weather === 'light_rain' || this.weather === 'foggy') {
      return {
        zenith: 0x4b5f78,
        horizon: 0x94a3b8,
        ground: 0x2c323a,
        sun: 0xe2e8f0,
        cloud: 0xcbd5e1,
        cloudShadow: 0x5b6b7f,
        cloudCoverage: 0.80,
        cloudSharpness: 0.55,
        stars: 0.0,
      };
    }
    if (this.weather === 'cloudy') {
      return {
        zenith: 0x286cb8,
        horizon: 0xc2daf0,
        ground: 0x353b42,
        sun: 0xfff3d6,
        cloud: 0xf8fafc,
        cloudShadow: 0x7c90a8,
        cloudCoverage: 0.56,
        cloudSharpness: 0.62,
        stars: 0.0,
      };
    }
    // Crisp clear morning / afternoon skybox (deep vibrant azure, clean bright horizon)
    return {
      zenith: this.timeOfDay === 'morning' ? 0x1668d6 : 0x0f5ec4,
      horizon: this.timeOfDay === 'morning' ? 0xc2e2ff : 0xbde0ff,
      ground: 0x3b4450,
      sun: 0xfff8e2,
      cloud: 0xffffff,
      cloudShadow: 0x8ea9c8,
      cloudCoverage: this.weather === 'dynamic' ? 0.28 : 0.16,
      cloudSharpness: 0.58,
      stars: 0.0,
    };
  }

  private bakeSkyEnvironment(preset: SkyPresetParams, sunDir: THREE.Vector3, isNight: boolean): void {
    const envScene = new THREE.Scene();
    const envDome = createPhotorealSkyDome(120);
    applySkyPreset(envDome.uniforms, preset, sunDir);
    envScene.add(envDome.mesh);

    this.skyEnvTarget?.dispose();
    this.skyEnvTarget = this.pmrem.fromScene(envScene, 0.025);
    this.scene.environment = this.skyEnvTarget.texture;
    // Rich clearcoat, rim, and wet-asphalt reflections matched to current sky & weather
    this.scene.environmentIntensity = isNight
      ? 0.34
      : this.weather === 'thunderstorm'
      ? this.timeOfDay === 'night'
        ? 0.82
        : 1.02
      : this.isRaining()
      ? 0.96
      : this.weather === 'sunny'
      ? 1.08
      : 0.94;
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
        skyColor = 0x5eb4f7;
        sunColor = 0xfff9ec;
        sunIntensity = 4.6;
        hemiSky = 0x8fd0ff;
        hemiGround = 0x22262e;
        hemiIntensity = 0.34;
        elevationDeg = 28;
        azimuthDeg = 52;
        turbidity = 1.4;
        rayleigh = 1.25;
        break;
      case 'afternoon':
        skyColor = 0x4ca6f2;
        sunColor = 0xfff8ea;
        sunIntensity = 5.1;
        hemiSky = 0x82c4ff;
        hemiGround = 0x22262e;
        hemiIntensity = 0.34;
        elevationDeg = 35;
        azimuthDeg = 28;
        turbidity = 1.25;
        rayleigh = 1.15;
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
      const nightStorm = this.timeOfDay === 'night';
      skyColor = nightStorm ? 0x1b273a : 0x5c7088;
      sunColor = nightStorm ? 0xb8cbe0 : 0xe2ecf8;
      sunIntensity = nightStorm ? 1.1 : 2.65;
      hemiSky = nightStorm ? 0x526b8c : 0x9ab0c9;
      hemiGround = nightStorm ? 0x1e2530 : 0x38424f;
      hemiIntensity = nightStorm ? 0.68 : 1.15;
      this.baseStormBg.setHex(skyColor);
      this.flashStormBg.setHex(nightStorm ? 0x52719c : 0xaac4e2);
      fogFar *= 0.72;
      turbidity = 11.0;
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
      const clearNear = this.weather === 'cloudy' ? 620 : 950;
      const clearFar = Math.max(2800, drawDistance * 3.8);
      this.scene.fog = new THREE.Fog(hazeColor, clearNear, clearFar);
    } else {
      const fogDensity =
        this.weather === 'foggy'
          ? 0.0044
          : this.weather === 'thunderstorm'
          ? this.timeOfDay === 'night'
            ? 0.0014
            : 0.00095
          : this.weather === 'heavy_rain'
          ? 0.0018
          : this.weather === 'snow'
          ? 0.0014
          : 0.0011;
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

    // Show photoreal atmospheric Skybox Dome across all weather & times of day
    const isDaytime = this.timeOfDay !== 'night';
    const preset = this.getSkyPreset();
    this.skyMesh.visible = true;
    applySkyPreset(this.skyUniforms, preset, this.sunDirection);
    void turbidity;
    void rayleigh;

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

    // Bake realistic skybox clouds, horizon scattering & ground bounce into scene.environment IBL
    this.bakeSkyEnvironment(preset, this.sunDirection, !isDaytime);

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
    forwardDir?: THREE.Vector3,
    onLightning?: () => void
  ): void {
    // Keep skybox centered on car and animate drifting clouds / storm flashes
    this.skyElapsed += dt;
    this.skyMesh.position.copy(focusPos);
    this.skyUniforms.uTime.value = this.skyElapsed;
    this.skyUniforms.uFlash.value = this.isThunderstorm() ? this.lightningFlash * 0.65 : 0;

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
        onLightning?.();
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
