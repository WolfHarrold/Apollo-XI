// Shared lunar terrain height function: GLSL (GPU) + JS mirror (CPU, for collision and placement).
// Units are meters. LM sits at the origin.

export const CM_POS = [-17.5, 13.0];
// The NASA LM model is ~71% of true size (5.01 m tall). LM_S brings it to the real 7.04 m,
// with footpads ~9 m apart. LM_PAD is the footpad ring radius at that scale.
export const LM_S = 1.405;
export const LM_PAD = 3.21 * LM_S;
export const LADDER_BASE = LM_PAD + 1.4; // where the ladder trail starts, just off the pad
export const MOON_R = 1737400;
// Little West crater: ~33 m across, ~60 m east of the LM (+X is east, toward the morning sun)
export const LW = { x: 60.0, z: -4.0, R: 16.5, dep: 4.2, rim: 0.85 };

const OCT = 20;          // fbm octaves, wavelength 1600m / 2^i
const FRAG_OCT_END = 23; // fragment-only micro detail down to ~0.2mm
const CS = [180, 60, 20, 6.5, 2.2, 0.75, 0.25, 0.085, 0.03];

// ---------------- JS ----------------
function hsh(x) {
  x >>>= 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16; return x >>> 0;
}
function hcell(cx, cy, s) {
  return hsh((Math.imul(cx | 0, 0x8da6b343) ^ hsh((Math.imul(cy | 0, 0xd8163841) ^ s) >>> 0)) >>> 0);
}
const u01 = (x) => (x >>> 8) / 16777216;
export { hsh, hcell, u01 };

function noised(x, y, seed, out) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const dux = 6 * fx * (1 - fx), duy = 6 * fy * (1 - fy);
  const a = u01(hcell(ix, iy, seed)) * 2 - 1;
  const b = u01(hcell(ix + 1, iy, seed)) * 2 - 1;
  const c = u01(hcell(ix, iy + 1, seed)) * 2 - 1;
  const d = u01(hcell(ix + 1, iy + 1, seed)) * 2 - 1;
  const k = a - b - c + d;
  out[0] = a + (b - a) * ux + (c - a) * uy + k * ux * uy;
  out[1] = dux * ((b - a) + k * uy);
  out[2] = duy * ((c - a) + k * ux);
  return out;
}
const smooth = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const lodw = (lam, d) => 1 - smooth(6 * lam, 12 * lam, d);

// footprints
export const prints = []; // [x,z,angle,depth]
export const PC_N = 128;  // cells of 1m, covering [-64,64)
export const cellStart = new Float32Array(PC_N * PC_N * 4);
let cellLists = null;

export function buildFootprints(ladderAngle) {
  // trails: from the ladder base to a few places, plus scuffed area
  const rnd = (() => { let s = 12345; return () => (s = hsh(s + 0x9e3779b9)) / 4294967296; })();
  const la = ladderAngle;
  const base = [Math.cos(la) * LADDER_BASE, Math.sin(la) * LADDER_BASE];
  const targets = [
    [Math.cos(la + 0.6) * 9, Math.sin(la + 0.6) * 9],        // flag
    [Math.cos(la - 0.9) * 12, Math.sin(la - 0.9) * 12],      // experiment spot
    [CM_POS[0] * 0.82, CM_POS[1] * 0.82],                    // toward the CM
    [Math.cos(la + 2.4) * (LM_PAD + 3.2), Math.sin(la + 2.4) * (LM_PAD + 3.2)], // around the LM
    [Math.cos(la - 2.2) * 15, Math.sin(la - 2.2) * 15],      // a crater rim walk
    [Math.cos(la - 0.75) * 15.5, Math.sin(la - 0.75) * 15.5], // seismometer
    [Math.cos(la + 1.6) * 18, Math.sin(la + 1.6) * 18],      // TV camera
    [LW.x - LW.R - 0.8, LW.z + 1.5],                          // Armstrong's run to Little West
  ];
  const addTrail = (a, b, wob) => {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const n = Math.floor(len / 0.62);
    let side = 1;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const bend = Math.sin(t * Math.PI) * wob;
      const px = a[0] + dx * t - dz / len * bend;
      const pz = a[1] + dz * t + dx / len * bend;
      const ang = Math.atan2(dz, dx) + Math.cos(t * Math.PI) * wob / len * 2 + (rnd() - 0.5) * 0.25;
      const lat = 0.1 * side;
      prints.push([px - Math.sin(ang) * lat + (rnd() - 0.5) * 0.06, pz + Math.cos(ang) * lat + (rnd() - 0.5) * 0.06, ang, 0.014 + rnd() * 0.016]);
      side = -side;
    }
  };
  for (const t of targets) { addTrail(base, t, (rnd() - 0.5) * 3); addTrail(t, base, (rnd() - 0.5) * 3); }
  for (let i = 0; i < 90; i++) {
    const r = LM_PAD + 0.4 + rnd() * 3.5, a = la + (rnd() - 0.5) * 2.2;
    prints.push([Math.cos(a) * r, Math.sin(a) * r, rnd() * 6.28, 0.01 + rnd() * 0.015]);
  }
  // first print (the hero print) just off the ladder pad
  prints.unshift([base[0] + Math.cos(la) * 0.7, base[1] + Math.sin(la) * 0.7, la, 0.03]);
  // cell lists
  cellLists = Array.from({ length: PC_N * PC_N }, () => []);
  prints.forEach((p, i) => {
    const R = 0.23;
    for (let cx = Math.floor(p[0] - R); cx <= Math.floor(p[0] + R); cx++)
      for (let cz = Math.floor(p[1] - R); cz <= Math.floor(p[1] + R); cz++) {
        const gx = cx + 64, gz = cz + 64;
        if (gx < 0 || gz < 0 || gx >= PC_N || gz >= PC_N) continue;
        const L = cellLists[gz * PC_N + gx];
        if (L.length < 8) L.push(i);
      }
  });
  // flatten: reorder prints into per-cell contiguous lists (duplicates allowed)
  const flat = [];
  for (let c = 0; c < PC_N * PC_N; c++) {
    const L = cellLists[c];
    cellStart[c * 4] = flat.length; cellStart[c * 4 + 1] = L.length;
    for (const i of L) flat.push(prints[i]);
  }
  const W = 256, H = Math.max(1, Math.ceil(flat.length / W));
  const plist = new Float32Array(W * H * 4);
  flat.forEach((p, i) => plist.set(p, i * 4));
  return { cells: cellStart, plist, W, H, flatCount: flat.length };
}

function bootprint(px, pz, pr, out) {
  const ca = Math.cos(pr[2]), sa = Math.sin(pr[2]);
  const qx = px - pr[0], qz = pz - pr[1];
  const u = ca * qx + sa * qz, v = -sa * qx + ca * qz;
  const r = 0.05, bx = 0.155 - r, by = 0.062 - r;
  const dx = Math.abs(u) - bx, dy = Math.abs(v) - by;
  let sd, gu, gv;
  if (dx > 0 || dy > 0) {
    const mx = Math.max(dx, 0), my = Math.max(dy, 0), l = Math.hypot(mx, my) || 1e-9;
    sd = l - r; gu = mx / l * Math.sign(u); gv = my / l * Math.sign(v);
  } else {
    sd = Math.max(dx, dy) - r;
    if (dx > dy) { gu = Math.sign(u); gv = 0; } else { gu = 0; gv = Math.sign(v); }
  }
  if (sd > 0.06) return out;
  const ww = 0.011, dep = pr[3];
  let t = (ww - sd) / (2 * ww); t = t < 0 ? 0 : t > 1 ? 1 : t;
  const s = t * t * (3 - 2 * t);
  const ds = (t > 0 && t < 1) ? 6 * t * (1 - t) * (-1 / (2 * ww)) : 0;
  let h = -dep * s, dhu = -dep * ds * gu, dhv = -dep * ds * gv;
  const ti = smooth(0.0, -0.014, sd);
  const k = 6.2831853 / 0.022;
  h += 0.0035 * Math.sin(u * k) * ti; dhu += 0.0035 * k * Math.cos(u * k) * ti;
  const e = sd / 0.016, gr = Math.exp(-e * e) * (sd > 0 ? 1 : 0.0);
  h += 0.006 * gr; const dr = 0.006 * gr * (-2 * e / 0.016); dhu += dr * gu; dhv += dr * gv;
  out[0] += h; out[1] += ca * dhu - sa * dhv; out[2] += sa * dhu + ca * dhv;
  return out;
}

const _n = [0, 0, 0];
export function heightCPU(x, z, out = [0, 0, 0]) {
  let h = 0, gx = 0, gz = 0;
  const mk = smooth(6, 30, Math.hypot(x, z)) * smooth(3, 10, Math.hypot(x - CM_POS[0], z - CM_POS[1]));
  for (let i = 0; i < OCT; i++) {
    const lam = 1600 / Math.pow(2, i);
    const a = lam * 0.012 * (lam > 1.5 ? 0.08 + 0.92 * mk : 1);
    noised(x / lam + i * 17.31, z / lam - i * 9.7, i * 7919 + 13, _n);
    h += a * _n[0]; gx += a * _n[1] / lam; gz += a * _n[2] / lam;
  }
  for (let L = 0; L < CS.length; L++) {
    const C = CS[L];
    const mL = C >= 6 ? mk : 1;
    if (mL <= 0) continue;
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const hh = hcell(cx + j, cz + k, 1000 + L * 31);
      if (u01(hh) > 0.55) continue;
      const h2 = hsh(hh + 1), h3 = hsh(hh + 2), h4 = hsh(hh + 3), h5 = hsh(hh + 4);
      const ctx = (cx + j + u01(h2)) * C, ctz = (cz + k + u01(h3)) * C;
      const rr = u01(h4), R = C * (0.1 + 0.32 * rr * rr);
      const ag = u01(h5), age = 0.22 + 0.78 * ag * ag * ag;
      const dpx = x - ctx, dpz = z - ctz;
      const dl = Math.hypot(dpx, dpz), r = dl / R;
      if (r > 2.2) continue;
      const dep = 0.42 * R * age, rim = 0.11 * R * age;
      let hc = 0, dhdr = 0;
      if (r < 1) { const t = 1 - r * r; hc = -dep * t * t; dhdr = dep * 4 * r * t; }
      const e = (r - 1) / 0.32, g = Math.exp(-e * e);
      hc += rim * g; dhdr += rim * g * (-2 * e / 0.32);
      h += mL * hc;
      if (dl > 1e-7) { gx += mL * dhdr / R * dpx / dl; gz += mL * dhdr / R * dpz / dl; }
    }
  }
  {
    const dpx = x - LW.x, dpz = z - LW.z, dl = Math.hypot(dpx, dpz), r = dl / LW.R;
    if (r < 2.6) {
      let hc = 0, dhdr = 0;
      if (r < 1) { const t = 1 - r * r; hc = -LW.dep * t * t; dhdr = LW.dep * 4 * r * t; }
      const e = (r - 1) / 0.32, g = Math.exp(-e * e);
      hc += LW.rim * g; dhdr += LW.rim * g * (-2 * e / 0.32);
      h += hc; if (dl > 1e-7) { gx += dhdr / LW.R * dpx / dl; gz += dhdr / LW.R * dpz / dl; }
    }
  }
  out[0] = h; out[1] = gx; out[2] = gz;
  // footprints
  const gxi = Math.floor(x) + 64, gzi = Math.floor(z) + 64;
  if (cellLists && gxi >= 0 && gzi >= 0 && gxi < PC_N && gzi < PC_N) {
    for (const i of cellLists[gzi * PC_N + gxi]) bootprint(x, z, prints[i], out);
  }
  return out;
}

// ---------------- GLSL ----------------
export const GLSL_COMMON = /* glsl */`
uniform vec3 uCam;
uniform float uAlt;
uniform sampler2D uPC;
uniform sampler2D uPL;
float gTreadW = 1.0;
const float CS[9] = float[9](${CS.map((c) => c.toFixed(4)).join(',')});
uint hsh(uint x){ x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
uint hcell(ivec2 c, uint s){ return hsh((uint(c.x) * 0x8da6b343u) ^ hsh((uint(c.y) * 0xd8163841u) ^ s)); }
float u01(uint x){ return float(x >> 8u) * (1.0 / 16777216.0); }
vec3 noised(vec2 x, uint seed){
  vec2 fi = floor(x); ivec2 i = ivec2(fi); vec2 f = x - fi;
  vec2 u = f * f * (3.0 - 2.0 * f); vec2 du = 6.0 * f * (1.0 - f);
  float a = u01(hcell(i, seed)) * 2.0 - 1.0;
  float b = u01(hcell(i + ivec2(1, 0), seed)) * 2.0 - 1.0;
  float c = u01(hcell(i + ivec2(0, 1), seed)) * 2.0 - 1.0;
  float d = u01(hcell(i + ivec2(1, 1), seed)) * 2.0 - 1.0;
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}
float lodw(float lam, float d){ return 1.0 - smoothstep(6.0 * lam, 12.0 * lam, d); }
float lodDist(vec2 p){ vec2 q = p - uCam.xz; return sqrt(dot(q, q) + uAlt * uAlt); }

vec3 bootprint(vec2 p, vec4 pr){
  float ca = cos(pr.z), sa = sin(pr.z);
  vec2 q = p - pr.xy;
  float u = ca * q.x + sa * q.y, v = -sa * q.x + ca * q.y;
  float r = 0.05; vec2 b = vec2(0.155 - r, 0.062 - r);
  vec2 d = abs(vec2(u, v)) - b;
  float sd; vec2 gq;
  if (d.x > 0.0 || d.y > 0.0) { vec2 m = max(d, 0.0); float l = max(length(m), 1e-9); sd = l - r; gq = m / l * sign(vec2(u, v)); }
  else { sd = max(d.x, d.y) - r; gq = d.x > d.y ? vec2(sign(u), 0.0) : vec2(0.0, sign(v)); }
  if (sd > 0.06) return vec3(0.0);
  float ww = 0.011, dep = pr.w;
  float t = clamp((ww - sd) / (2.0 * ww), 0.0, 1.0);
  float s = t * t * (3.0 - 2.0 * t);
  float ds = (t > 0.0 && t < 1.0) ? 6.0 * t * (1.0 - t) * (-1.0 / (2.0 * ww)) : 0.0;
  float h = -dep * s; vec2 dh = -dep * ds * gq;
  float ti = smoothstep(0.0, -0.014, sd);
  float k = 6.2831853 / 0.022;
  ti *= gTreadW;
  h += 0.0035 * sin(u * k) * ti; dh.x += 0.0035 * k * cos(u * k) * ti;
  float e = sd / 0.016; float gr = exp(-e * e) * (sd > 0.0 ? 1.0 : 0.0);
  h += 0.006 * gr; dh += 0.006 * gr * (-2.0 * e / 0.016) * gq;
  return vec3(h, ca * dh.x - sa * dh.y, sa * dh.x + ca * dh.y);
}
vec3 printsH(vec2 p){
  vec3 r = vec3(0.0);
  vec2 cp = floor(p) + 64.0;
  if (cp.x < 0.0 || cp.y < 0.0 || cp.x >= ${PC_N}.0 || cp.y >= ${PC_N}.0) return r;
  vec4 c = texelFetch(uPC, ivec2(cp), 0);
  int st = int(c.x + 0.5), n = int(c.y + 0.5);
  for (int i = 0; i < 8; i++) {
    if (i >= n) break;
    int id = st + i;
    r += bootprint(p, texelFetch(uPL, ivec2(id % 256, id / 256), 0));
  }
  return r;
}

// returns (h, dh/dx, dh/dz); alb receives albedo modulation
vec3 terrainH(vec2 p, float d, out float alb){
  float h = 0.0; vec2 g = vec2(0.0);
  float mk = smoothstep(6.0, 30.0, length(p)) * smoothstep(3.0, 10.0, length(p - vec2(${CM_POS[0].toFixed(3)}, ${CM_POS[1].toFixed(3)})));
  for (int i = 0; i < ${OCT}; i++) {
    float lam = 1600.0 / exp2(float(i));
    float w = lodw(lam, d);
    if (w <= 0.0) continue;
    float a = lam * 0.012 * w * (lam > 1.5 ? 0.08 + 0.92 * mk : 1.0);
    vec3 n = noised(p / lam + vec2(float(i) * 17.31, -float(i) * 9.7), uint(i * 7919 + 13));
    h += a * n.x; g += a * n.yz / lam;
  }
  alb = 1.0 + 0.10 * noised(p / 61.0, 77u).x + 0.06 * noised(p / 7.3, 78u).x;
  for (int L = 0; L < 9; L++) {
    float C = CS[L];
    float mL = C >= 6.0 ? mk : 1.0;
    float wl = lodw(C * 0.84, d) * mL;
    if (wl <= 0.0) continue;
    ivec2 ci = ivec2(floor(p / C));
    for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
      ivec2 cc = ci + ivec2(j, k);
      uint hh = hcell(cc, uint(1000 + L * 31));
      if (u01(hh) > 0.55) continue;
      uint h2 = hsh(hh + 1u), h3 = hsh(hh + 2u), h4 = hsh(hh + 3u), h5 = hsh(hh + 4u);
      vec2 ctr = (vec2(cc) + vec2(u01(h2), u01(h3))) * C;
      float rr = u01(h4); float R = C * (0.1 + 0.32 * rr * rr);
      float ag = u01(h5); float age = 0.22 + 0.78 * ag * ag * ag;
      vec2 dp = p - ctr; float dl = length(dp); float r = dl / R;
      if (r > 2.6) continue;
      float w2 = lodw(2.0 * R, d) * mL;
      float ej = exp(-pow((r - 1.15) / 0.75, 2.0)) * age * age;
      alb += 0.32 * ej * lodw(R, d * 0.2);
      if (r > 2.2 || w2 <= 0.0) continue;
      float dep = 0.42 * R * age, rim = 0.11 * R * age;
      float hc = 0.0, dhdr = 0.0;
      if (r < 1.0) { float t = 1.0 - r * r; hc = -dep * t * t; dhdr = dep * 4.0 * r * t; }
      float e = (r - 1.0) / 0.32; float gg = exp(-e * e);
      hc += rim * gg; dhdr += rim * gg * (-2.0 * e / 0.32);
      h += w2 * hc;
      if (dl > 1e-7) g += w2 * dhdr / R * dp / dl;
      if (r < 1.0) alb -= 0.05 * (1.0 - r) * (1.0 - age);
    }
  }
  {
    // Little West crater (named, fixed)
    vec2 dp = p - vec2(${LW.x.toFixed(3)}, ${LW.z.toFixed(3)}); float dl = length(dp); float r = dl / ${LW.R.toFixed(3)};
    if (r < 2.6) {
      float hc = 0.0, dhdr = 0.0;
      if (r < 1.0) { float t = 1.0 - r * r; hc = -${LW.dep.toFixed(3)} * t * t; dhdr = ${LW.dep.toFixed(3)} * 4.0 * r * t; }
      float e = (r - 1.0) / 0.32; float gg = exp(-e * e);
      hc += ${LW.rim.toFixed(3)} * gg; dhdr += ${LW.rim.toFixed(3)} * gg * (-2.0 * e / 0.32);
      h += hc; if (dl > 1e-7) g += dhdr / ${LW.R.toFixed(3)} * dp / dl;
      alb += 0.10 * exp(-pow((r - 1.2) / 0.6, 2.0));
    }
    // descent-engine blast zone: swept, slightly brighter soil with radial streaks
    float rb = length(p);
    if (rb < 12.0) {
      float ang = atan(p.y, p.x);
      float streak = noised(vec2(ang * 9.0, rb * 0.15), 91u).x;
      float fade = smoothstep(12.0, 2.0, rb);
      alb += fade * (0.07 + 0.05 * streak) - 0.06 * smoothstep(2.25, 0.0, rb);
    }
  }
  return vec3(h, g);
}

// micro-detail gradient for the fragment shader
vec2 microGrad(vec2 p, float dv, float df){
  vec2 g = vec2(0.0);
  for (int i = 9; i < ${FRAG_OCT_END}; i++) {
    float lam = 1600.0 / exp2(float(i));
    float wf = (1.0 - lodw(lam, dv)) * (1.0 - smoothstep(140.0 * lam, 280.0 * lam, df));
    if (i >= ${OCT}) wf = 1.0 - smoothstep(140.0 * lam, 280.0 * lam, df);
    if (wf <= 0.0) continue;
    float a = lam * 0.012 * wf;
    vec3 n = noised(p / lam + vec2(float(i) * 17.31, -float(i) * 9.7), uint(i * 7919 + 13));
    g += a * n.yz / lam;
  }
  return g;
}
`;
