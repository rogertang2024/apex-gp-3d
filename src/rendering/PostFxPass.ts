import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Console-grade lightweight radial speed motion blur + subtle filmic broadcast vignette &
 * micro-contrast pass. Keeps the center apex razor-sharp while blurring outer screen edges
 * proportionally above 120 km/h for an authentic high-speed F1 sensation.
 */
const BroadcastSpeedShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurStrength: { value: 0.0 },
    uVignette: { value: 0.14 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec2 center = vec2(0.5, 0.48);
      vec2 dir = vUv - center;
      float dist = length(dir);

      vec4 col;
      if (uBlurStrength > 0.001 && dist > 0.16) {
        float edgeMask = smoothstep(0.16, 0.72, dist);
        vec2 stepVec = dir * uBlurStrength * edgeMask * 0.018;
        col = texture2D(tDiffuse, vUv) * 0.34
            + texture2D(tDiffuse, vUv - stepVec * 0.5) * 0.24
            + texture2D(tDiffuse, vUv - stepVec * 1.0) * 0.18
            + texture2D(tDiffuse, vUv - stepVec * 1.6) * 0.14
            + texture2D(tDiffuse, vUv - stepVec * 2.3) * 0.10;
      } else {
        col = texture2D(tDiffuse, vUv);
      }

      // AAA motorsport color grading: crisp blacks, rich natural saturation, bright daylight clarity
      float luma = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.955, 0.98, 1.03);
      vec3 highTint = vec3(1.02, 1.01, 0.98);
      col.rgb *= mix(shadowTint, highTint, smoothstep(0.14, 0.80, luma));
      // Selective vibrance lift — brings out rich greens, cobalt skies & team liveries naturally
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float sat = maxC - minC;
      float vib = 1.0 + (1.0 - sat) * 0.22;
      col.rgb = mix(vec3(luma), col.rgb, min(1.26, 1.12 * vib));
      // Crisp filmic S-curve micro-contrast to eliminate greyish haze
      col.rgb = mix(col.rgb, smoothstep(0.0, 1.0, col.rgb), 0.14);
      col.rgb = max(vec3(0.0), (col.rgb - 0.006) * 1.02);
      float vig = 1.0 - smoothstep(0.54, 1.18, dist) * uVignette;
      col.rgb *= vig;
      gl_FragColor = col;
    }
  `,
};

export function createBroadcastPostFxPass(): ShaderPass {
  return new ShaderPass(BroadcastSpeedShader);
}
