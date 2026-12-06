// Towers rising out of the clouds, aircraft lights and beacons.
import * as THREE from "three";
import { CLOUD_Y } from "./clouds.js";

function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

function facadeTextures() {
  const W = 128, H = 512;
  const base = document.createElement("canvas"); base.width = W; base.height = H;
  const glow = document.createElement("canvas"); glow.width = W; glow.height = H;
  const b = base.getContext("2d"), g = glow.getContext("2d");
  b.fillStyle = "#7d8696"; b.fillRect(0, 0, W, H);
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  const r = rng(7);
  const rows = 64, cols = 16, ch = H / rows, cw = W / cols;
  for (let y = 0; y < rows; y++) {
    b.fillStyle = "#4a5260"; b.fillRect(0, y * ch + ch * 0.25, W, ch * 0.6); // glazing band
    const floorLit = r() < 0.55;
    for (let x = 0; x < cols; x++) {
      if (floorLit && r() < 0.6) {
        const warm = r() < 0.75;
        g.fillStyle = warm ? `hsl(${30 + r() * 15},90%,${55 + r() * 20}%)` : `hsl(${190 + r() * 20},70%,${70 + r() * 15}%)`;
        g.globalAlpha = 0.5 + r() * 0.5;
        g.fillRect(x * cw + 1, y * ch + ch * 0.3, cw - 2, ch * 0.5);
      }
    }
  }
  g.globalAlpha = 1;
  const tb = new THREE.CanvasTexture(base), tg = new THREE.CanvasTexture(glow);
  tb.colorSpace = tg.colorSpace = THREE.SRGBColorSpace;
  for (const t of [tb, tg]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { tb, tg };
}

export function glowSprite(color) {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d");
  const grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.15, "rgba(255,255,255,.9)");
  grd.addColorStop(0.4, "rgba(255,255,255,.25)"); grd.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = grd; x.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  return new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
}

export function createCity() {
  const group = new THREE.Group();
  const { tb, tg } = facadeTextures();
  const materials = [];
  const shared = { uCloudY: { value: CLOUD_Y }, uCloudTint: { value: new THREE.Color() } };
  const beacons = [];
  const rand = rng(42);

  // Towers fade fully into the cloud colour just below the cloud tops, so the cloud layers
  // (stacked translucent shells) don't cut hard lines across them where they meet.
  function cloudFade(m) {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, shared);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vWorldY;")
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorldY = (modelMatrix * vec4(transformed, 1.0)).y;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vWorldY;\nuniform float uCloudY;\nuniform vec3 uCloudTint;")
        .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n"
          // dissolve into the cloud tops with a fine, stable dither, so the clouds show through
          + "float cloudK = smoothstep(uCloudY + 70.0, uCloudY - 6.0, vWorldY);\n"
          + "if (cloudK > 0.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < cloudK) discard;")
        .replace("#include <fog_fragment>", "#include <fog_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, uCloudTint, smoothstep(uCloudY + 160.0, uCloudY, vWorldY) * 0.6);");
    };
    return m;
  }
  function facadeMat(w, h, tint = 0xb8c0cc) {
    const map = tb.clone(), emissiveMap = tg.clone();
    for (const t of [map, emissiveMap]) { t.repeat.set(Math.max(1, w / 60), h / 260); t.offset.set(rand(), rand()); t.needsUpdate = true; }
    const m = cloudFade(new THREE.MeshStandardMaterial({ color: tint, map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, metalness: 0.65, roughness: 0.32 }));
    materials.push(m);
    return m;
  }
  const trimMat = cloudFade(new THREE.MeshStandardMaterial({ color: 0x1b1f27, metalness: 0.9, roughness: 0.25, emissive: 0x9fe2ff, emissiveIntensity: 0 }));
  materials.push(trimMat);

  const BASE = -760;
  function addBeacon(x, y, z, scale) {
    const s = new THREE.Sprite(glowSprite(0xff3b2f));
    s.position.set(x, y, z); s.scale.setScalar(scale);
    s.userData.phase = rand() * Math.PI * 2;
    group.add(s); beacons.push(s);
  }

  function tower(x, z, top, w, type) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rand() * Math.PI;
    const h = top - BASE;
    if (type === 0) { // stepped spire
      let y = BASE, ww = w, tiers = 3 + Math.floor(rand() * 3);
      for (let i = 0; i < tiers; i++) {
        const th = h * (i === 0 ? 0.55 : 0.45 / (tiers - 1));
        const m = new THREE.Mesh(new THREE.BoxGeometry(ww, th, ww * (0.7 + rand() * 0.4)), facadeMat(ww, th));
        m.position.y = y + th / 2; g.add(m);
        const band = new THREE.Mesh(new THREE.BoxGeometry(ww * 1.04, 3, ww * 1.04), trimMat);
        band.position.y = y + th; g.add(band);
        y += th; ww *= 0.72;
      }
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, h * 0.12, 6), trimMat);
      ant.position.y = y + h * 0.06; g.add(ant);
      addBeacon(x, y + h * 0.12, z, w * 0.25);
    } else if (type === 1) { // cylinder with rings
      const m = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.42, w * 0.5, h, 32, 1, true), facadeMat(w * 3, h));
      m.position.y = BASE + h / 2; g.add(m);
      for (let y = top - 30; y > CLOUD_Y - 40; y -= 70 + rand() * 60) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.62, w * 0.62, 2.5, 48), trimMat);
        ring.position.y = y; g.add(ring);
      }
      const cap = new THREE.Mesh(new THREE.SphereGeometry(w * 0.42, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), trimMat);
      cap.scale.y = 0.35; cap.position.y = top; g.add(cap);
      addBeacon(x, top + w * 0.16, z, w * 0.22);
    } else if (type === 2) { // tapered square obelisk
      const m = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.18, w * 0.75, h, 4, 1), facadeMat(w * 2, h));
      m.position.y = BASE + h / 2; m.rotation.y = Math.PI / 4; g.add(m);
      addBeacon(x, top + 4, z, w * 0.2);
    } else { // slab with a crown
      const d = w * 0.32;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMat(w, h));
      m.position.y = BASE + h / 2; g.add(m);
      const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.15, h * 0.08, d * 1.6), trimMat);
      crown.position.set(w * 0.35, top + h * 0.04, 0); g.add(crown);
      const fin = new THREE.Mesh(new THREE.BoxGeometry(w * 1.1, 2.5, d * 1.3), trimMat);
      fin.position.y = top - 12; g.add(fin);
    }
    group.add(g);
  }

  // A few hand-placed hero towers, then a scattered skyline.
  const heroes = [[-28, 950, 620, 110, 0], [24, 1500, 760, 150, 1], [4, 3200, 1150, 220, 2], [-60, 2100, 420, 120, 3], [62, 2600, 560, 150, 0]];
  for (const [deg, r, top, w, type] of heroes) {
    const a = THREE.MathUtils.degToRad(deg);
    tower(Math.sin(a) * r, -Math.cos(a) * r, top, w, type);
  }
  for (let i = 0; i < 46; i++) {
    const a = THREE.MathUtils.degToRad(-115 + rand() * 230);
    const r = 1300 + Math.pow(rand(), 1.4) * 7000;
    const top = CLOUD_Y + 60 + Math.pow(rand(), 1.6) * (300 + r * 0.12);
    const w = 60 + rand() * 120 + r * 0.01;
    tower(Math.sin(a) * r, -Math.cos(a) * r, top, w, Math.floor(rand() * 4));
  }

  // Aircraft: slow lights drifting across the sky.
  const craft = [];
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Sprite(glowSprite(i % 3 ? 0xfff2dc : 0xbfe6ff));
    const blink = new THREE.Sprite(glowSprite(0xff4030));
    s.add(blink); blink.position.set(0.0, 0, 0);
    group.add(s);
    craft.push({ s, blink, reset: true });
  }
  function resetCraft(c) {
    const a = THREE.MathUtils.degToRad(-80 + rand() * 160);
    c.r = 700 + rand() * 3000;
    c.a = a; c.speed = (rand() < 0.5 ? -1 : 1) * (4 + rand() * 8) / c.r; // radians/sec
    c.y = CLOUD_Y + 80 + rand() * 450;
    c.life = 0; c.max = 40 + rand() * 60;
    c.s.scale.setScalar(4 + c.r * 0.004);
    c.reset = false;
  }

  function update(t, dt, p) {
    for (const m of materials) m.emissiveIntensity = (m === trimMat ? 0.25 : 1.4) * p.night + (m === trimMat ? 0 : 0.03);
    shared.uCloudTint.value.copy(p.shadow).lerp(p.lit, 0.5);
    for (const b of beacons) b.material.opacity = (0.25 + 0.75 * p.night) * (Math.sin(t * 2.2 + b.userData.phase) > 0.2 ? 1 : 0.08);
    for (const c of craft) {
      if (c.reset) resetCraft(c);
      c.life += dt; c.a += c.speed * dt;
      if (c.life > c.max || Math.abs(c.a) > 1.6) c.reset = true;
      c.s.position.set(Math.sin(c.a) * c.r, c.y + Math.sin(c.life * 0.3) * 5, -Math.cos(c.a) * c.r);
      const fade = Math.min(1, c.life / 4, (c.max - c.life) / 4);
      c.s.material.opacity = fade * (0.25 + 0.75 * p.night);
      c.blink.material.opacity = fade * (Math.sin(c.life * 6) > 0.6 ? 1 : 0);
    }
  }
  return { group, update, kit: { facadeMat, trimMat } };
}
