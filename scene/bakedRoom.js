// The pre-rendered room: geometry and materials modelled in Blender
// (tools/build_room.py) with two baked lightmaps:
//   room_sky.png   - light from a uniform white sky coming through the window
//   room_lamps.png - light from the room's own lamps at night
// Live, the sky lightmap is tinted by the current sky colour and the lamps
// fade in at dusk. Direct sunlight stays live so the light shafts follow
// the real sun, and reflections come from the live sky.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const BASE = "assets/room/";
const RANGE = 4.0; // must match build_room.py
const SKY_GAIN = 1.3;
const LAMP_GAIN = 1.4;

export async function createBakedRoom() {
  const loader = new GLTFLoader();
  const tl = new THREE.TextureLoader();
  const loadTex = (url) => tl.loadAsync(url).then((t) => {
    t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.channel = 0;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
    return t;
  });
  const [gltf, skyMap, lampMap] = await Promise.all([loader.loadAsync(BASE + "room.glb"), loadTex(BASE + "room_sky.png"), loadTex(BASE + "room_lamps.png")]);

  const shared = {
    uLampMap: { value: lampMap },
    uSkyTint: { value: new THREE.Color(1, 1, 1) },
    uLampI: { value: 0 },
    // reflections: a cube map of the room, parallax-corrected to the room's box
    uBoxMin: { value: new THREE.Vector3(-6.875, -0.45, -2.0) },
    uBoxMax: { value: new THREE.Vector3(6.875, 4.0, 9.175) },
    uCubePos: { value: new THREE.Vector3(0, 1.5, 3.6) },
  };
  const envChunk = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
    "reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );",
    "reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix ); reflectVec = boxProject( reflectVec );");
  if (envChunk === THREE.ShaderChunk.envmap_physical_pars_fragment) console.warn("room reflections: shader chunk changed, box projection off");
  const boxFn = `
uniform vec3 uBoxMin; uniform vec3 uBoxMax; uniform vec3 uCubePos; varying vec3 vBoxPos;
vec3 boxProject( vec3 v ) {
  vec3 n = normalize( v );
  vec3 a = ( uBoxMax - vBoxPos ) / n, b = ( uBoxMin - vBoxPos ) / n;
  vec3 f = max( a, b );
  float t = min( min( f.x, f.y ), f.z );
  return vBoxPos + n * t - uCubePos;
}`;
  const lightmapChunk = THREE.ShaderChunk.lights_fragment_maps
    .replace(
      "vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );\n\t\tvec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;",
      `vec3 skyL = texture2D( lightMap, vLightMapUv ).rgb; skyL = skyL * skyL * ${RANGE.toFixed(1)};
		vec3 lampL = texture2D( uLampMap, vLightMapUv ).rgb; lampL = lampL * lampL * ${RANGE.toFixed(1)};
		vec3 lightMapIrradiance = ( skyL * uSkyTint + lampL * uLampI ) * PI * lightMapIntensity;`)
    .replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "/* diffuse light is baked */");

  const emissive = { strip: [], dome: [], globe: [] };
  const materials = [];
  const group = gltf.scene;
  group.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    // The blurred shapes behind the cabinet's frosted front were baked flush with its face,
    // which z-fights (flickers) as the camera moves. Lift them 2 mm into the room.
    if ([].concat(o.material).some((m) => m.name === "FrostShade") && !o.userData.lifted) {
      o.userData.lifted = true;
      o.geometry.translate(0.002, 0, 0);
    }
    for (const m of [].concat(o.material)) {
      if (m.userData.baked) continue;
      m.userData.baked = true;
      m.lightMap = skyMap;
      m.lightMapIntensity = 1;
      m.envMapIntensity = 1.0;
      // a polished floor and glossy pieces: stronger, sharper reflections than the bake gives
      const gloss = { Floor: [0.06, 2.4], PitFloor: [0.05, 2.4], TableTop: [0.04, 1.6], Leather: [null, 1.4], BrushedAlu: [0.55, 1.0] }[m.name];
      if (gloss) { if (gloss[0] != null) m.roughness = gloss[0]; m.envMapIntensity = gloss[1]; }
      // the gallery board is satin aluminium: mostly its lit colour, with a soft sheen, so prints and text stay readable
      if (m.name === "BrushedAlu") m.metalness = 0.3;
      materials.push(m);
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, shared);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vBoxPos;")
          .replace("#include <project_vertex>", "#include <project_vertex>\nvBoxPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform sampler2D uLampMap;\nuniform vec3 uSkyTint;\nuniform float uLampI;" + boxFn)
          .replace("#include <envmap_physical_pars_fragment>", envChunk)
          .replace("#include <lights_fragment_maps>", lightmapChunk);
      };
      // Most glowing surfaces fade in with the lamps. Their light on the room is already baked,
      // so the surfaces themselves only glow softly here (a high value blooms too much).
      const cap = { LightStripBar: 1.6, FrostShade: 0.12, Frost: 0.3, TunerScale: 0.45 };
      const key = Object.keys(cap).find((k) => m.name.startsWith(k));
      if (/^(LightStrip|Frost|TunerScale)/.test(m.name)) emissive.strip.push(m);
      else if (/^DomeLight/.test(m.name)) emissive.dome.push(m);
      else if (/^Globe/.test(m.name)) emissive.globe.push(m);
      if (m.emissiveIntensity !== undefined && /^(LightStrip|DomeLight|Globe|Frost|TunerScale)/.test(m.name)) m.userData.emissiveBase = Math.min(m.emissiveIntensity, key ? cap[key] : 6);
      m.needsUpdate = true;
    }
  });

  // Live lights: the sun (or moon) with shadows, and the glow of the holograms.
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 90 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  sun.target.position.set(0, 0, 3);
  const holoSpill = new THREE.PointLight(0x9fdcff, 1.2, 0, 2);
  holoSpill.position.set(0, 2.1, -1.2);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 3.1),
    new THREE.MeshPhysicalMaterial({ color: 0xbfd6ff, roughness: 0.04, transparent: true, opacity: 0.07, envMapIntensity: 1.2, depthWrite: false }),
  );
  glass.position.set(0, 2.0, -2.06);
  glass.scale.x = 13 / 12; glass.position.x = -0.5; // runs to the front-left corner
  // the glass that wraps round the corner along the left wall (build_room.py ZW)
  const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(4.15, 3.0), glass.material);
  sideGlass.rotation.y = Math.PI / 2;
  sideGlass.position.set(-6.94, 1.95, 0.075);
  sideGlass.userData.noReflect = true;
  group.add(sun, sun.target, holoSpill, glass, sideGlass);

  const tmp = new THREE.Vector3(), tint = new THREE.Color();
  // The light switch by the door: it overrides the automatic lamps (on after dusk) until the
  // automatic state next changes, so the lamps still come on by themselves the next evening.
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("dash.lights")); } catch {}
  const lights = { override: saved?.override ?? null, autoWas: saved?.autoWas ?? null, level: null, auto: 0, lastT: null };
  const saveLights = () => localStorage.setItem("dash.lights", JSON.stringify({ override: lights.override, autoWas: lights.autoWas }));
  function toggleLights() {
    const on = (lights.override ?? (lights.auto > 0.5 ? 1 : 0)) > 0.5;
    lights.override = on ? 0 : 1;
    lights.autoWas = lights.auto > 0.5;
    saveLights();
    return !on;
  }
  // Sleep mode holds the lamps down to a faint glow without touching the switch's state.
  let sleepCap = null;
  const setSleep = (on) => { sleepCap = on ? 0.06 : null; };
  const lightsOn = () => (lights.override ?? (lights.auto > 0.5 ? 1 : 0)) > 0.5;
  function update(t, sunDir, moonDir, p, moonLight) {
    // Average sky colour seen through the window, plus light bounced up off the clouds.
    tint.copy(p.horizon).multiplyScalar(0.55);
    tint.r += p.zenith.r * 0.3 + p.lit.r * 0.25; tint.g += p.zenith.g * 0.3 + p.lit.g * 0.25; tint.b += p.zenith.b * 0.3 + p.lit.b * 0.25;
    shared.uSkyTint.value.copy(tint).multiplyScalar(SKY_GAIN);
    const n = p.night;
    lights.auto = THREE.MathUtils.smoothstep(n, 0.0, 0.6);
    if (lights.override != null && (lights.auto > 0.5) !== lights.autoWas) { lights.override = null; saveLights(); }
    const target = sleepCap == null ? lights.override ?? lights.auto : Math.min(sleepCap, lights.override ?? lights.auto);
    const dt = lights.lastT == null ? 1 : Math.min(1, Math.max(0, t - lights.lastT));
    lights.lastT = t;
    lights.level = lights.level == null ? target : lights.level + (target - lights.level) * Math.min(1, dt * 7);
    const lv = lights.level;
    shared.uLampI.value = lv * LAMP_GAIN + 0.05;

    const sunUp = THREE.MathUtils.smoothstep(sunDir.y, -0.02, 0.06);
    if (sunUp > 0.001) { sun.color.copy(p.sun); sun.intensity = 4.0 * sunUp; tmp.copy(sunDir); }
    else { sun.color.setHex(0x9fb4e6); sun.intensity = 0.5 * moonLight * THREE.MathUtils.smoothstep(moonDir.y, 0, 0.1); tmp.copy(moonDir); }
    sun.position.copy(sun.target.position).addScaledVector(tmp, 40);

    const lampsOn = 0.02 + 0.98 * lv;
    for (const m of emissive.strip) m.emissiveIntensity = m.userData.emissiveBase * lampsOn;
    for (const m of emissive.dome) m.emissiveIntensity = m.userData.emissiveBase * lampsOn;
    for (const m of emissive.globe) m.emissiveIntensity = m.userData.emissiveBase * lampsOn;
    holoSpill.intensity = 0.6 + 1.4 * n;
  }
  // Live reflections of the room itself: render a cube map from the middle of the room
  // (sky, sun light and lamps included), prefilter it and give it to every room material.
  // Refreshed with the sky environment, so reflections follow the time of day.
  let cube = null, env = null;
  function updateReflections(renderer, scene, pmrem, size = 256) {
    if (!cube) {
      const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
      cube = new THREE.CubeCamera(0.05, 30000, rt);
      cube.position.copy(shared.uCubePos.value);
    }
    const hidden = [];
    scene.traverse((o) => { if (o.userData.noReflect && o.visible) { o.visible = false; hidden.push(o); } });
    cube.update(renderer, scene);
    for (const o of hidden) o.visible = true;
    const next = pmrem.fromCubemap(cube.renderTarget.texture);
    for (const m of materials) { m.envMap = next.texture; m.needsUpdate = m.needsUpdate || !env; }
    env?.dispose(); env = next;
  }
  glass.userData.noReflect = true;
  return { group, update, updateReflections, toggleLights, lightsOn, setSleep, lampLevel: () => lights.level ?? 0 };
}
