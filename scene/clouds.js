// The sea of clouds below the room, plus a thin layer of high wisps above.
import * as THREE from "three";
import { NOISE } from "./noise.glsl.js";

export const CLOUD_Y = -140;

export function createClouds() {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 0.2, -1) },
    uLit: { value: new THREE.Color() },
    uShadow: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunUp: { value: 1 },
    uNight: { value: 0 },
    uTime: { value: 0 },
  };
  // The cloud sea is drawn as stacked shells: each layer keeps only the denser
  // parts of the same noise, so together they read as rounded billows.
  const SHELLS = 9, THICK = 70;
  const vertexShader = /* glsl */ `
    varying vec3 vWorld;
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const fragmentShader = /* glsl */ `
    uniform vec3 uSunDir, uLit, uShadow, uSunColor, uHorizon;
    uniform float uSunUp, uNight, uTime, uH, uBase;
    varying vec3 vWorld;
    ${NOISE}
    void main() {
      vec2 p = vWorld.xz * 0.0026 + vec2(uTime * 0.0035, uTime * 0.001);
      vec2 q = vec2(fbm(p * 0.5 + uTime * 0.002), fbm(p * 0.5 + vec2(5.2, 1.3)));
      float d = fbm(p + q * 1.3);
      float th = 0.36 + uH * 0.36;
      float a = uBase > 0.5 ? 1.0 : smoothstep(th, th + 0.05, d);
      if (a < 0.01) discard;

      vec2 sunXZ = normalize(uSunDir.xz + 1e-4);
      float d2 = fbm(p + sunXZ * 0.07 + q * 1.3);
      float diff = clamp((d - d2) * 6.0 + 0.5, 0.0, 1.0);
      float sunAmt = clamp(uSunDir.y * 4.0 + 0.5, 0.0, 1.0);
      float lightAmt = mix(0.12, 1.0, pow(uH, 0.8)) * mix(0.75, 0.55 + 0.6 * diff, sunAmt);
      vec3 col = mix(uShadow * 0.8, uLit, clamp(lightAmt, 0.0, 1.0));

      vec3 view = normalize(vWorld - cameraPosition);
      float fwd = pow(max(dot(view, uSunDir), 0.0), 8.0);
      col += uSunColor * fwd * (0.25 + 0.6 * (1.0 - a) + 0.4 * uH) * uSunUp;   // glowing edges towards the sun
      col += vec3(1.0, 0.42, 0.18) * uNight * 0.07 * (1.0 - uH);                // city glow from below at night

      float dist = length(vWorld.xz - cameraPosition.xz);
      float fog = 1.0 - exp(-pow(dist * 0.00017, 1.5));
      col = mix(col, uHorizon, clamp(fog, 0.0, 1.0));
      col += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
      gl_FragColor = vec4(col, a);
    }`;
  const sea = new THREE.Group();
  const shellMaterials = [];
  for (let i = 0; i < SHELLS; i++) {
    const h = i / (SHELLS - 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uH: { value: h }, uBase: { value: i === 0 ? 1 : 0 } },
      vertexShader, fragmentShader, fog: false,
      transparent: i > 0, depthWrite: i === 0,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = CLOUD_Y - THICK + h * THICK;
    m.scale.setScalar(70000);
    m.frustumCulled = false;
    m.renderOrder = -9 + i * 0.01;
    sea.add(m);
    shellMaterials.push(m);
  }
  function setShells(n) { shellMaterials.forEach((m, i) => { m.visible = i === 0 || i % Math.ceil(SHELLS / n) === 0 || i === SHELLS - 1; }); }

  const wisps = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      vertexShader,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir, uLit, uSunColor, uHorizon;
        uniform float uSunUp, uTime;
        varying vec3 vWorld;
        ${NOISE}
        void main() {
          vec2 p = vWorld.xz * vec2(0.0007, 0.0021) + vec2(uTime * 0.004, 0.0);
          float d = fbm(p + fbm(p * 2.0) * 0.6);
          float a = smoothstep(0.52, 0.85, d) * 0.55;
          vec3 view = normalize(vWorld - cameraPosition);
          vec3 col = mix(uHorizon, uLit, 0.45) + uSunColor * pow(max(dot(view, uSunDir), 0.0), 6.0) * 0.8 * uSunUp;
          float dist = length(vWorld.xz - cameraPosition.xz);
          a *= exp(-dist * 0.00012) * smoothstep(0.0, 600.0, dist);
          gl_FragColor = vec4(col, a);
        }`,
    }),
  );
  wisps.rotation.x = -Math.PI / 2;
  wisps.position.y = 460;
  wisps.scale.setScalar(40000);
  wisps.frustumCulled = false;
  wisps.renderOrder = -8;

  const group = new THREE.Group();
  group.add(sea, wisps);
  return { group, uniforms, setShells, base: shellMaterials[0] };
}
