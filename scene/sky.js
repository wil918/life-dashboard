// Sky dome: gradient, sun, moon with phase, stars.
import * as THREE from "three";
import { NOISE } from "./noise.glsl.js";

export function createSky() {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 0.2, -1) },
    uMoonDir: { value: new THREE.Vector3(0, 0.3, -1) },
    uMoonPhase: { value: 0.5 },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uHaze: { value: 0.5 },
    uNight: { value: 0 },
    uTime: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // push to far plane
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir, uMoonDir, uZenith, uHorizon, uSunColor;
      uniform float uHaze, uNight, uTime, uMoonPhase;
      varying vec3 vDir;
      ${NOISE}
      void main() {
        vec3 dir = normalize(vDir);
        float y = dir.y;
        float t = pow(clamp(y, 0.0, 1.0), 0.42);
        vec3 col = mix(uHorizon, uZenith, t);
        col = mix(col, uHorizon * 0.6, smoothstep(0.0, -0.25, y));

        // sun glow and warm haze band along the horizon towards the sun
        float cs = max(dot(dir, uSunDir), 0.0);
        vec2 hd = normalize(dir.xz + 1e-5), hs = normalize(uSunDir.xz + 1e-5);
        float band = exp(-abs(y - 0.02) * 9.0) * pow(max(dot(hd, hs) * 0.5 + 0.5, 0.0), 3.0);
        col += uSunColor * (band * 0.55 * uHaze + pow(cs, 9.0) * 0.45 * uHaze + pow(cs, 300.0) * 1.6);
        float disc = smoothstep(0.99955, 0.99975, cs) * smoothstep(-0.04, 0.01, uSunDir.y);
        col += uSunColor * disc * 22.0;

        // moon: lit fraction from phase, soft halo
        float cm = dot(dir, uMoonDir);
        if (cm > 0.995 && uMoonDir.y > -0.05) {
          vec3 up = vec3(0.0, 1.0, 0.0);
          vec3 right = normalize(cross(uMoonDir, up)); vec3 mup = cross(right, uMoonDir);
          vec2 m = vec2(dot(dir - uMoonDir, right), dot(dir - uMoonDir, mup)) / 0.0105;
          float r = length(m);
          if (r < 1.0) {
            float z = sqrt(1.0 - r * r);
            float ph = uMoonPhase * 6.2831853;
            vec3 lightDir = normalize(vec3(sin(ph), 0.0, -cos(ph)));
            float lit = smoothstep(-0.05, 0.1, dot(vec3(m, z), lightDir));
            float maria = 0.82 + 0.18 * vnoise(m * 3.0 + 4.0);
            float edge = smoothstep(1.0, 0.92, r);
            col = mix(col, vec3(1.0, 0.97, 0.9) * (0.06 + lit * 2.2 * maria), edge * (0.25 + 0.75 * uNight));
          }
        }
        col += vec3(0.55, 0.62, 0.8) * pow(max(cm, 0.0), 400.0) * 0.5 * uNight * step(-0.05, uMoonDir.y);

        // stars
        vec3 sp = dir * 380.0;
        vec3 cell = floor(sp);
        float h = hash13(cell);
        if (h > 0.985 && y > 0.0) {
          vec3 jitter = vec3(hash13(cell + 1.3), hash13(cell + 2.7), hash13(cell + 5.1)) - 0.5;
          float d = length(fract(sp) - 0.5 - jitter * 0.6);
          float tw = 0.65 + 0.35 * sin(uTime * (1.0 + h * 4.0) + h * 80.0);
          float mag = pow((h - 0.985) / 0.015, 3.0);
          col += vec3(0.85, 0.9, 1.0) * smoothstep(0.09, 0.0, d) * mag * tw * uNight * smoothstep(0.0, 0.15, y) * 3.0;
        }
        col += (hash12(gl_FragCoord.xy + uTime) - 0.5) / 255.0; // dither
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material);
  mesh.scale.setScalar(12000);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}
