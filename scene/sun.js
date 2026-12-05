// Sun and moon positions (after the SunCalc algorithms by Vladimir Agafonkin, BSD-2)
// plus the colour palette of the sky for a given sun altitude.
import * as THREE from "three";

const rad = Math.PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, e = rad * 23.4397;
const toDays = (date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000;
const ra = (l, b) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const dec = (l, b) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
const az = (H, phi, d) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(d) * Math.cos(phi));
const alt = (H, phi, d) => Math.asin(Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(H));
const sidereal = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;

export const LONDON = { lat: 51.5072, lng: -0.1276 };
export const WINDOW_BEARING = 225; // the window looks south-west

function sunCoords(d) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI;
  return { ra: ra(L, 0), dec: dec(L, 0) };
}
function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M), b = rad * 5.128 * Math.sin(F);
  return { ra: ra(l, b), dec: dec(l, b) };
}
// Returns { altitude (rad), bearing (deg from north, clockwise) }
function position(date, coordsFn, loc = LONDON) {
  const lw = rad * -loc.lng, phi = rad * loc.lat, d = toDays(date);
  const c = coordsFn(d);
  const H = sidereal(d, lw) - c.ra;
  return { altitude: alt(H, phi, c.dec), bearing: (az(H, phi, c.dec) / rad + 180 + 360) % 360 };
}
export const sunPosition = (date) => position(date, sunCoords);
export const moonPosition = (date) => position(date, moonCoords);

// Moon phase: 0 new, 0.5 full (approximate synodic cycle).
export function moonPhase(date) {
  const days = (date.valueOf() - Date.UTC(2000, 0, 6, 18, 14)) / dayMs;
  return ((days % 29.530588) + 29.530588) % 29.530588 / 29.530588;
}

// Direction in scene space: the window looks down -z.
export function toVector(p, out = new THREE.Vector3()) {
  const rel = (p.bearing - WINDOW_BEARING) * rad;
  const ch = Math.cos(p.altitude);
  return out.set(Math.sin(rel) * ch, Math.sin(p.altitude), -Math.cos(rel) * ch);
}

// Sunrise and sunset for the day containing `date` (scans in 2-minute steps).
export function sunTimes(date) {
  const start = new Date(date); start.setHours(0, 0, 0, 0);
  const h0 = -0.833 * rad;
  let prev = sunPosition(start).altitude, rise = null, set = null;
  for (let m = 2; m <= 1440; m += 2) {
    const t = new Date(start.valueOf() + m * 60000);
    const a = sunPosition(t).altitude;
    if (prev < h0 && a >= h0 && !rise) rise = t;
    if (prev >= h0 && a < h0) set = t;
    prev = a;
  }
  return { rise, set };
}

// Palette keyed by sun altitude in degrees. Hand-tuned towards Syd Mead's
// pastel skies: mauve/pink twilight, apricot sunsets, hazy blue days.
const KEYS = [
  { a: -18, zenith: 0x02040c, horizon: 0x0b1024, sun: 0x000000, lit: 0x20263f, shadow: 0x070a17, hemi: 0x0c1020, haze: 0.0 },
  { a: -10, zenith: 0x080c26, horizon: 0x231f4a, sun: 0x2a1030, lit: 0x37355f, shadow: 0x100f28, hemi: 0x18183a, haze: 0.1 },
  { a: -4,  zenith: 0x1a1f55, horizon: 0xb85c7e, sun: 0xff5a5a, lit: 0xd27a92, shadow: 0x3b2c5a, hemi: 0x4a3a6a, haze: 0.6 },
  { a: 0,   zenith: 0x2a3878, horizon: 0xff9470, sun: 0xff6a3a, lit: 0xffaa88, shadow: 0x5a4472, hemi: 0x8a6a8a, haze: 1.0 },
  { a: 5,   zenith: 0x37559c, horizon: 0xffc296, sun: 0xffa060, lit: 0xffdcc0, shadow: 0x7a6e92, hemi: 0xb8a0a8, haze: 0.8 },
  { a: 14,  zenith: 0x3b6cb4, horizon: 0xcbdcee, sun: 0xffeedd, lit: 0xffffff, shadow: 0x8d9bbb, hemi: 0xb8c8e0, haze: 0.35 },
  { a: 40,  zenith: 0x2c63b2, horizon: 0xbad4ee, sun: 0xffffff, lit: 0xffffff, shadow: 0x9eaccb, hemi: 0xc4d4ec, haze: 0.2 },
];
const tmpA = new THREE.Color(), tmpB = new THREE.Color();
const mixHex = (a, b, t, out) => out.copy(tmpA.setHex(a)).lerp(tmpB.setHex(b), t);

export function palette(altDeg) {
  let i = 0;
  while (i < KEYS.length - 2 && altDeg > KEYS[i + 1].a) i++;
  const k0 = KEYS[i], k1 = KEYS[i + 1];
  const t = THREE.MathUtils.clamp((altDeg - k0.a) / (k1.a - k0.a), 0, 1);
  const s = t * t * (3 - 2 * t);
  const p = {};
  for (const key of ["zenith", "horizon", "sun", "lit", "shadow", "hemi"]) p[key] = mixHex(k0[key], k1[key], s, new THREE.Color());
  p.haze = k0.haze + (k1.haze - k0.haze) * s;
  p.night = THREE.MathUtils.clamp((-altDeg - 2) / 10, 0, 1);     // 0 day .. 1 full night
  p.daylight = THREE.MathUtils.clamp((altDeg + 4) / 14, 0, 1);    // 0 night .. 1 day
  return p;
}

export function phaseName(altDeg, rising) {
  if (altDeg < -18) return "Night";
  if (altDeg < -6) return rising ? "Dawn" : "Dusk";
  if (altDeg < 0) return rising ? "Civil dawn" : "Twilight";
  if (altDeg < 8) return rising ? "Sunrise" : "Golden hour";
  return "Daylight";
}
