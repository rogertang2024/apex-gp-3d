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
    uVignette: { value: 0.24 },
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

      // Broadcast AgX color grading: clean shadow depth, natural filmic saturation, & gentle vignette
      float luma = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
      // Subtle cool shadow balance + warm daylight midtones (broadcast camera look)
      vec3 shadowTint = vec3(0.965, 0.985, 1.025);
      vec3 highTint = vec3(1.015, 1.005, 0.985);
      col.rgb *= mix(shadowTint, highTint, smoothstep(0.15, 0.78, luma));
      // Natural vibrance lift without clipping reds
      col.rgb = mix(vec3(luma), col.rgb, 1.08);
      // Gentle S-curve micro-contrast
      col.rgb = mix(col.rgb, smoothstep(0.0, 1.0, col.rgb), 0.07);
      float vig = 1.0 - smoothstep(0.46, 1.12, dist) * uVignette;
      col.rgb *= vig;
      gl_FragColor = col;
    }
  `,
};

export function createBroadcastPostFxPass(): ShaderPass {
  return new ShaderPass(BroadcastSpeedShader);
}
