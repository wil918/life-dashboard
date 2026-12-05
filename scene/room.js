// The room: a Syd Mead style lounge with a long panoramic window.
// Window wall is at z = -2; the camera sits at z ≈ 4.2 looking down -z.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const WINDOW = { left: -6, right: 6, bottom: 0.45, top: 3.55, z: -2 };

export function createRoom() {
  const group = new THREE.Group();
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const M = {
    wall: std({ color: 0xd9d3ea, roughness: 0.82, envMapIntensity: 0.45 }),
    ceiling: std({ color: 0xcfc9e2, roughness: 0.9, envMapIntensity: 0.35 }),
    floor: std({ color: 0x18213a, roughness: 0.14, metalness: 0.15, envMapIntensity: 1.1 }),
    frame: std({ color: 0x0e1016, roughness: 0.28, metalness: 0.7 }),
    ledge: std({ color: 0xece8f4, roughness: 0.45, envMapIntensity: 0.6 }),
    leather: std({ color: 0x24262f, roughness: 0.38, metalness: 0.05 }),
    seat: std({ color: 0x2f313b, roughness: 0.45 }),
    tan: std({ color: 0xc98a4e, roughness: 0.55 }),
    rust: std({ color: 0xcf6338, roughness: 0.6 }),
    cream: std({ color: 0xe9d9bc, roughness: 0.7 }),
    chrome: std({ color: 0xe2e6ee, roughness: 0.1, metalness: 1 }),
    darkChrome: std({ color: 0x3a3f4a, roughness: 0.2, metalness: 1 }),
    glow: std({ color: 0xf2eef8, emissive: 0xffe0bd, emissiveIntensity: 0 }),
    dome: std({ color: 0xf4f1f8, roughness: 0.35, emissive: 0xffe2bd, emissiveIntensity: 0 }),
  };

  function box(w, h, d, mat, x, y, z, { cast = true, receive = true, rounded = 0 } = {}) {
    const geo = rounded ? new RoundedBoxGeometry(w, h, d, 4, rounded) : new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = receive;
    group.add(m); return m;
  }

  // Shell
  const W = WINDOW, T = 0.3;
  box(14.6, 0.2, 11.6, M.floor, 0, -0.1, 3.6, { cast: false });
  box(14.6, 0.3, 11.6, M.ceiling, 0, 4.15, 3.6);
  box(14.6, 4.3, T, M.wall, 0, 2, 9.25);
  box(T, 4.3, 11.6, M.wall, -7.15, 2, 3.6);
  box(T, 4.3, 11.6, M.wall, 7.15, 2, 3.6);
  box(14.6, W.bottom, T, M.wall, 0, W.bottom / 2, W.z - 0.15);
  box(14.6, 4.3 - W.top, T, M.wall, 0, (4.3 + W.top) / 2 - 0.15, W.z - 0.15);
  box(1, W.top - W.bottom, T, M.wall, -6.5, (W.top + W.bottom) / 2, W.z - 0.15);
  box(1, W.top - W.bottom, T, M.wall, 6.5, (W.top + W.bottom) / 2, W.z - 0.15);

  // Window frame, deep sill ledge and glass
  for (const x of [-6, -2.62, 2.62, 6]) box(0.16, W.top - W.bottom, 0.34, M.frame, x, (W.top + W.bottom) / 2, W.z);
  box(12.3, 0.14, 0.34, M.frame, 0, W.top, W.z);
  box(12.3, 0.1, 0.34, M.frame, 0, W.bottom, W.z);
  box(13.2, 0.08, 0.55, M.ledge, 0, W.bottom - 0.04, W.z + 0.3, { rounded: 0.03 });
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(W.right - W.left, W.top - W.bottom),
    new THREE.MeshPhysicalMaterial({ color: 0xbfd6ff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07, envMapIntensity: 1.2, depthWrite: false }),
  );
  glass.position.set(0, (W.top + W.bottom) / 2, W.z - 0.06);
  group.add(glass);

  // Light strip in the ceiling along the window and at the back
  box(12, 0.04, 0.12, M.glow, 0, 3.99, W.z + 0.6, { cast: false });
  box(12, 0.04, 0.12, M.glow, 0, 3.99, 8.7, { cast: false });

  // The long tufted lounge, facing the view
  const sofa = new THREE.Group(); group.add(sofa);
  const sbox = (w, h, d, mat, x, y, z, r = 0.08) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 5, r), mat);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; sofa.add(m); return m;
  };
  sofa.position.set(-4.6, 0, 2.2);
  sofa.rotation.y = 0.75;
  sbox(5.4, 0.16, 1.5, M.darkChrome, 0, 0.08, 0.05, 0.05);
  for (let i = 0; i < 4; i++) {
    const x = -1.83 + i * 1.22;
    sbox(1.18, 0.2, 1.05, M.seat, x, 0.27, -0.05, 0.09);
    const back = sbox(1.18, 0.62, 0.3, M.leather, x, 0.62, 0.5, 0.13);
    back.rotation.x = 0.16;
    for (const ty of [0.5, 0.74]) { // tufting buttons
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), M.frame);
      b.position.set(x, ty, 0.34 + (ty - 0.62) * 0.16); sofa.add(b);
    }
  }
  sbox(0.32, 0.5, 1.4, M.leather, -2.6, 0.38, 0.05, 0.14);
  sbox(0.32, 0.5, 1.4, M.leather, 2.6, 0.38, 0.05, 0.14);
  const pillows = [[-1.9, M.tan, 0.2], [-1.35, M.rust, -0.15], [0.5, M.cream, 0.1], [1.1, M.tan, -0.2], [2.0, M.rust, 0.25]];
  for (const [x, mat, rot] of pillows) {
    const p = sbox(0.55, 0.4, 0.16, mat, x, 0.55, 0.28, 0.08);
    p.rotation.set(0.35, rot, 0);
  }

  // Round chrome side table
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.22, 0.45, 24), M.chrome);
  stem.position.set(-2.7, 0.225, 1.2); stem.castShadow = true; group.add(stem);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 48),
    new THREE.MeshPhysicalMaterial({ color: 0x9fb7d8, roughness: 0.05, transparent: true, opacity: 0.45 }));
  top.position.set(-2.7, 0.46, 1.2); group.add(top);

  // Mechanical chrome column, right foreground
  const col = new THREE.Group(); col.position.set(6.25, 0, 3.0); group.add(col);
  for (let y = 0, i = 0; y < 4.0; i++) {
    const h = 0.12 + ((i * 37) % 5) * 0.07;
    const r = 0.22 + ((i * 53) % 4) * 0.05;
    const m = new THREE.Mesh(i % 3 === 2 ? new THREE.TorusGeometry(r, 0.05, 12, 40) : new THREE.CylinderGeometry(r, r * 0.92, h, 32), i % 2 ? M.darkChrome : M.chrome);
    if (i % 3 === 2) m.rotation.x = Math.PI / 2;
    m.position.y = y + h / 2; m.castShadow = true; col.add(m);
    y += h + 0.02;
  }
  for (const a of [0, 2.1, 4.2]) { // hoses
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(Math.cos(a) * 0.45, 1.2, Math.sin(a) * 0.45), new THREE.Vector3(Math.cos(a) * 0.3, 2.6, Math.sin(a) * 0.3), new THREE.Vector3(0, 3.95, 0)]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.035, 8), M.frame);
    col.add(tube);
  }

  // Right wall: cluster of dome lights and a porthole
  const domes = [];
  for (let i = 0; i < 10; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.dome);
    d.rotation.z = Math.PI / 2;
    d.position.set(6.99, 2.0 + (i % 3) * 0.3 + (i % 2) * 0.05, 4.4 + Math.floor(i / 3) * 0.32 + (i % 3) * 0.08);
    group.add(d); domes.push(d);
  }
  const port = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 16, 48), M.frame);
  port.rotation.y = Math.PI / 2; port.position.set(6.96, 3.05, 3.3); group.add(port);
  const portFace = new THREE.Mesh(new THREE.CircleGeometry(0.24, 48), M.darkChrome);
  portFace.rotation.y = -Math.PI / 2; portFace.position.set(6.985, 3.05, 3.3); group.add(portFace);

  // Left wall: tall panels with dark seams and a control console
  for (let z = -1.4; z < 9; z += 1.5) box(0.02, 4, 0.03, M.frame, -6.99, 2, z, { cast: false });
  const consoleTex = (() => {
    const c = document.createElement("canvas"); c.width = 128; c.height = 256;
    const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 60; i++) {
      x.fillStyle = ["#ff8a3c", "#7fe3ff", "#ffffff", "#ff4a4a", "#b6ff8a"][i % 5];
      x.globalAlpha = 0.4 + (i * 0.37 % 0.6);
      x.fillRect(10 + (i * 29) % 100, 10 + (i * 47) % 230, 4 + (i % 3) * 6, 3);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const consoleMat = std({ color: 0x0c0e13, roughness: 0.3, metalness: 0.4, emissive: 0xffffff, emissiveMap: consoleTex, emissiveIntensity: 0.6 });
  const cons = box(0.12, 1.7, 0.9, consoleMat, -6.94, 1.55, 5.2);
  cons.castShadow = false;

  // Lights
  const hemi = new THREE.HemisphereLight(0xffffff, 0x2a2640, 1);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 90 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  sun.target.position.set(0, 0, 3);
  group.add(sun, sun.target);
  const lamps = [new THREE.PointLight(0xffc58a, 0, 0, 2), new THREE.PointLight(0xffc58a, 0, 0, 2)];
  lamps[0].position.set(-3.5, 3.7, 3); lamps[1].position.set(3.5, 3.7, 3);
  const holoSpill = new THREE.PointLight(0x9fdcff, 1.2, 0, 2);
  holoSpill.position.set(0, 2.1, -1.2);
  group.add(...lamps, holoSpill);

  const tmp = new THREE.Vector3();
  function update(t, sunDir, moonDir, p, moonLight) {
    hemi.color.copy(p.hemi);
    hemi.intensity = 0.25 + 1.1 * p.daylight;
    const sunUp = THREE.MathUtils.smoothstep(sunDir.y, -0.02, 0.06);
    if (sunUp > 0.001) {
      sun.color.copy(p.sun);
      sun.intensity = 4.2 * sunUp;
      tmp.copy(sunDir);
    } else {
      sun.color.setHex(0x9fb4e6);
      sun.intensity = 0.55 * moonLight * THREE.MathUtils.smoothstep(moonDir.y, 0, 0.1);
      tmp.copy(moonDir);
    }
    sun.position.copy(sun.target.position).addScaledVector(tmp, 40);
    const n = p.night;
    for (const l of lamps) l.intensity = 10 * n;
    M.glow.emissiveIntensity = 2.4 * n;
    M.dome.emissiveIntensity = 0.1 + 1.4 * n;
    holoSpill.intensity = 0.8 + 1.6 * n;
  }
  return { group, update };
}
