import * as THREE from 'three';

export interface SkyDomeUniforms {
  uSunDir: { value: THREE.Vector3 };
  uZenithColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uGroundColor: { value: THREE.Color };
  uSunColor: { value: THREE.Color };
  uCloudColor: { value: THREE.Color };
  uCloudShadowColor: { value: THREE.Color };
  uCloudCoverage: { value: number };
  uCloudSharpness: { value: number };
  uStars: { value: number };
  uTime: { value: number };
  uFlash: { value: number };
}

export interface SkyPresetParams {
  zenith: number;
  horizon: number;
  ground: number;
  sun: number;
  cloud: number;
  cloudShadow: number;
  cloudCoverage: number;
  cloudSharpness: number;
  stars: number;
}

/**
 * High-contrast atmospheric sky dome shader with layered FBM cumulus/cirrus clouds,
 * warm horizon Mie scattering, sunlit cloud silver-lining, and subtle night starfield.
 * Used both as the visible racing skybox AND baked into PMREMGenerator for rich
 * real-time-looking car clearcoat and wet-asphalt reflections.
 */
export function createPhotorealSkyDome(radius = 4200): {
  mesh: THREE.Mesh;
  uniforms: SkyDomeUniforms;
} {
  const uniforms: SkyDomeUniforms = {
    uSunDir: { value: new THREE.Vector3(0.45, 0.5, -0.7).normalize() },
    uZenithColor: { value: new THREE.Color(0x1f6fd4) },
    uHorizonColor: { value: new THREE.Color(0xcce7ff) },
    uGroundColor: { value: new THREE.Color(0x2a2f38) },
    uSunColor: { value: new THREE.Color(0xfff3d1) },
    uCloudColor: { value: new THREE.Color(0xffffff) },
    uCloudShadowColor: { value: new THREE.Color(0x7c8fa8) },
    uCloudCoverage: { value: 0.25 },
    uCloudSharpness: { value: 0.55 },
    uStars: { value: 0.0 },
    uTime: { value: 0.0 },
    uFlash: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunColor;
      uniform vec3 uCloudColor;
      uniform vec3 uCloudShadowColor;
      uniform float uCloudCoverage;
      uniform float uCloudSharpness;
      uniform float uStars;
      uniform float uTime;
      uniform float uFlash;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise2(p);
          p = rot * p * 2.06 + vec2(3.1, 1.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = dir.y;
        vec3 sunD = normalize(uSunDir);
        float sunDot = max(dot(dir, sunD), 0.0);

        // Smooth Rayleigh-style zenith -> horizon gradient
        float upT = pow(clamp(elev, 0.0, 1.0), 0.52);
        vec3 skyCol = mix(uHorizonColor, uZenithColor, upT);

        // Mie forward scattering halo near the sun
        float sunHalo = pow(sunDot, 10.0) * 0.42 + pow(sunDot, 64.0) * 0.65;
        float horizonGlow = exp(-abs(elev) * 4.2) * (0.28 + 0.55 * pow(sunDot, 2.5));
        skyCol += uSunColor * (sunHalo * 0.55 + horizonGlow * 0.32) * (1.0 - uCloudCoverage * 0.65);

        // Subtle night starfield
        if (uStars > 0.01 && elev > 0.03) {
          vec2 sUv = dir.xz / (elev + 0.25) * 190.0;
          float st = hash21(floor(sUv));
          float twinkle = 0.72 + 0.28 * sin(uTime * 2.2 + st * 90.0);
          float starBright = smoothstep(0.9965, 0.9998, st) * smoothstep(0.04, 0.28, elev);
          skyCol += vec3(0.92, 0.95, 1.0) * starBright * uStars * twinkle * 1.4;
        }

        // Layered volumetric-style cloud deck (cumulus + wispy cirrus)
        if (uCloudCoverage > 0.02 && elev > 0.01) {
          vec2 cUv = dir.xz / (elev + 0.22);
          vec2 drift = vec2(uTime * 0.0085, uTime * 0.0032);
          float baseN = fbm(cUv * 1.05 + drift);
          float detailN = fbm(cUv * 2.65 - drift * 0.5 + vec2(4.7, 2.1));
          float shape = baseN * 0.72 + detailN * 0.28;

          float thresh = mix(0.76, 0.26, clamp(uCloudCoverage, 0.0, 1.0));
          float feather = mix(0.28, 0.11, uCloudSharpness);
          float cloudAlpha = smoothstep(thresh, thresh + feather, shape);

          // Sample slightly toward sun for sunlit rim & shadowed base
          vec2 sunStep = sunD.xz * 0.14;
          float litSample = fbm((cUv + sunStep) * 1.05 + drift);
          float lightFactor = clamp((baseN - litSample) * 2.4 + 0.62, 0.0, 1.0);
          float silverLining = pow(sunDot, 6.0) * (1.0 - cloudAlpha * 0.65) * 0.48;

          vec3 cCol = mix(uCloudShadowColor, uCloudColor, lightFactor);
          cCol += uSunColor * silverLining * (1.0 - uCloudCoverage * 0.35);

          float horizonFade = smoothstep(0.01, 0.18, elev);
          skyCol = mix(skyCol, cCol, cloudAlpha * horizonFade * clamp(0.45 + uCloudCoverage * 0.55, 0.0, 0.96));
        }

        // Storm lightning sky illumination
        if (uFlash > 0.001) {
          skyCol += vec3(0.42, 0.58, 0.92) * uFlash * (0.35 + 0.65 * clamp(elev + 0.2, 0.0, 1.0));
        }

        // Lower hemisphere warm/neutral ground bounce (critical for realistic car sidepod reflections)
        if (elev < 0.0) {
          float gT = smoothstep(0.0, -0.35, elev);
          skyCol = mix(uHorizonColor * 0.72, uGroundColor, gT);
        }

        gl_FragColor = vec4(skyCol, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 36, 20), mat);
  mesh.name = 'photoreal-skybox';
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

export function applySkyPreset(uniforms: SkyDomeUniforms, p: SkyPresetParams, sunDir: THREE.Vector3): void {
  uniforms.uSunDir.value.copy(sunDir);
  uniforms.uZenithColor.value.setHex(p.zenith);
  uniforms.uHorizonColor.value.setHex(p.horizon);
  uniforms.uGroundColor.value.setHex(p.ground);
  uniforms.uSunColor.value.setHex(p.sun);
  uniforms.uCloudColor.value.setHex(p.cloud);
  uniforms.uCloudShadowColor.value.setHex(p.cloudShadow);
  uniforms.uCloudCoverage.value = p.cloudCoverage;
  uniforms.uCloudSharpness.value = p.cloudSharpness;
  uniforms.uStars.value = p.stars;
}
