// A SpaceX-style lunar base around the Starship launch site, built at real scale from procedural
// geometry: landed Starships used as habitats, stainless domes joined by tunnels, two landing
// pads (one with a cargo Starship on it), a propellant farm piped to the launch mount, a vertical
// solar array farm cabled to the domes, a dish aimed at Earth, rovers, a regolith mine, graded
// roads, and a ring of markers keeping 75 m clear around the Apollo 11 landing site.
// Everything here is world-space; main.js merges it into one mesh per material.
import * as THREE from 'three';
import { LAUNCH } from './launchsite.js';

export const BASE = {
  hub: { x: -190, z: 205 },        // domes
  habs: [{ x: -152, z: 178 }, { x: -222, z: 250 }], // landed Starship habitats
  pads: [{ x: -390, z: 40, ship: true }, { x: -410, z: 220, ship: false }],
  props: { x: -228, z: 52 },       // propellant tank farm
  solar: { x: -95, z: 300 },       // vertical solar arrays
  mine: { x: -330, z: 370 },       // regolith excavation
  heritageR: 75,                   // Apollo 11 keep-out ring
};

export function makeLunarBase({ groundAt, maxGround, useLunarEnv, sunDir, earthDir }) {
  const grp = new THREE.Group();
  const keep = []; // [x, z, r] footprints that big rocks must avoid
  const roads = []; // polylines

  const M = {
    stainless: new THREE.MeshStandardMaterial({ color: 0xcfd2d4, roughness: 0.26, metalness: 1 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8e9196, roughness: 0.5, metalness: 0.75 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.55, metalness: 0.7 }),
    white: new THREE.MeshStandardMaterial({ color: 0xe9e7e2, roughness: 0.55, metalness: 0.05 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.06, metalness: 0.9 }),
    lit: new THREE.MeshStandardMaterial({ color: 0x221a10, emissive: 0xffc98a, emissiveIntensity: 3.2, roughness: 0.4 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0x300, emissive: 0xff3b2a, emissiveIntensity: 4, roughness: 0.4 }),
    cells: new THREE.MeshStandardMaterial({ color: 0x0f1a33, roughness: 0.22, metalness: 0.6 }),
    pad: new THREE.MeshStandardMaterial({ color: 0x7c7973, roughness: 0.95, metalness: 0 }),
    road: new THREE.MeshStandardMaterial({ color: 0x6f6b65, roughness: 1, metalness: 0 }),
    berm: new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 1, metalness: 0 }),
    cable: new THREE.MeshStandardMaterial({ color: 0x1d1d1d, roughness: 0.7 }),
    tank: new THREE.MeshStandardMaterial({ color: 0xdedcd6, roughness: 0.4, metalness: 0.3 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x5a5852, roughness: 0.9, metalness: 0.3 }),
  };
  const noEnv = new Set([M.pad, M.road, M.berm, M.lit, M.beacon]);

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const add = (geo, mat, x, y, z, ry = 0, parent = grp) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; parent.add(m); return m; };
  const at = (x, z, r, ry = 0) => { const g = new THREE.Group(); g.position.set(x, maxGround(x, z, r, 12), z); g.rotation.y = ry; grp.add(g); return g; };
  const rodBetween = (a, b, r, mat, parent = grp, seg = 8) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
    m.position.addVectors(a, b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); parent.add(m); return m;
  };
  const slab = (x, z, R, sides = 8) => { // level apron over rolling ground
    let gMax = -1e9, gMin = 1e9;
    for (let r = 0; r <= R + 2; r += 3) for (let a = 0; a < 20; a++) { const t = a / 20 * Math.PI * 2, y = groundAt(x + Math.cos(t) * r, z + Math.sin(t) * r); gMax = Math.max(gMax, y); gMin = Math.min(gMin, y); }
    const top = gMax + 0.3, depth = top - gMin + 1;
    const s = add(new THREE.CylinderGeometry(R, R + depth * 3, depth, sides), M.pad, x, top - depth / 2, z, Math.PI / sides);
    s.userData.ground = true; keep.push([x, z, R + 3]); return top;
  };

  // ---------- Starship (HLS-style lunar ship): 9 m x 50 m, no flaps or heat shield ----------
  const starship = (x, z, ry, baseY, lit) => {
    const g = new THREE.Group(); g.position.set(x, baseY, z); g.rotation.y = ry; grp.add(g);
    const R = 4.5, H = 50, LEG = 3.2;
    const pts = [V(R, 0, 0), V(R, H - 13, 0)];
    for (let i = 1; i <= 14; i++) { const t = i / 14; pts.push(V(R * Math.sqrt(Math.max(0, 1 - t * t)) * (1 - 0.06 * t), H - 13 + 13 * t, 0)); }
    pts.push(V(0, H, 0));
    add(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p.x, p.y)), 64), M.stainless, 0, LEG, 0, 0, g);
    add(new THREE.CylinderGeometry(R + 0.02, R + 0.02, 5, 64, 1, true), M.white, 0, LEG + H - 16, 0, 0, g); // white cabin band
    for (let i = 0; i < 16; i++) { // landing thrusters ring
      const t = i / 16 * Math.PI * 2; if (i % 4) continue;
      add(new THREE.BoxGeometry(1.6, 2.4, 1.2), M.dark, Math.cos(t) * (R + 0.4), LEG + H - 21, Math.sin(t) * (R + 0.4), -t, g);
    }
    for (let i = 0; i < 6; i++) { // landing legs
      const t = i / 6 * Math.PI * 2 + 0.3;
      rodBetween(V(Math.cos(t) * (R - 0.4), LEG + 7, Math.sin(t) * (R - 0.4)), V(Math.cos(t) * (R + 2.6), 0.3, Math.sin(t) * (R + 2.6)), 0.38, M.steel, g);
      add(new THREE.CylinderGeometry(1.1, 1.3, 0.35, 16), M.dark, Math.cos(t) * (R + 2.6), 0.18, Math.sin(t) * (R + 2.6), 0, g);
    }
    // window rows (warm-lit when crewed) and the airlock with its elevator rail down to the surface
    const win = lit ? M.lit : M.glass;
    for (const y of [H - 17.5, H - 14.5, H - 26]) for (let i = 0; i < 18; i++) {
      const t = i / 18 * Math.PI * 2; if (lit && y === H - 26 && i % 3) continue;
      add(new THREE.BoxGeometry(0.06, 0.8, 0.55), win, Math.cos(t) * (R + 0.02), LEG + y, Math.sin(t) * (R + 0.02), -t, g);
    }
    add(new THREE.BoxGeometry(0.3, 3.2, 2.6), M.dark, R + 0.1, LEG + H - 24, 0, 0, g);
    rodBetween(V(R + 0.6, 0, -1), V(R + 0.6, LEG + H - 23, -1), 0.12, M.steel, g);
    rodBetween(V(R + 0.6, 0, 1), V(R + 0.6, LEG + H - 23, 1), 0.12, M.steel, g);
    add(new THREE.BoxGeometry(2.4, 0.15, 2.6), M.steel, R + 1.4, lit ? 0.3 : LEG + H - 25.5, 0, 0, g); // elevator platform
    add(new THREE.SphereGeometry(0.25, 8, 6), M.beacon, 0, LEG + H + 0.2, 0, 0, g);
    keep.push([x, z, R + 6]);
    return g;
  };

  // ---------- habitat hub: three stainless domes with tunnels and a regolith berm ----------
  {
    const { x, z } = BASE.hub;
    const top = slab(x, z, 34, 10);
    const domes = [[0, 0, 11], [20, -6, 8], [-8, 19, 8]];
    for (const [dx, dz, R] of domes) {
      add(new THREE.SphereGeometry(R, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2), M.stainless, x + dx, top, z + dz);
      for (let i = 0; i < 12; i++) { // ribs
        const rib = add(new THREE.TorusGeometry(R + 0.06, 0.09, 4, 32, Math.PI), M.steel, x + dx, top, z + dz, i / 12 * Math.PI);
        rib.rotation.order = 'YXZ';
      }
      for (let i = 0; i < 10; i++) { // lit window band
        const t = i / 10 * Math.PI * 2, el = 0.35, rr = R * Math.cos(el) + 0.02;
        const w = add(new THREE.BoxGeometry(0.08, 0.9, 1.6), M.lit, x + dx + Math.cos(t) * rr, top + R * Math.sin(el), z + dz + Math.sin(t) * rr, -t);
        w.rotateZ(el);
      }
      add(new THREE.SphereGeometry(0.22, 8, 6), M.beacon, x + dx, top + R + 0.2, z + dz);
    }
    // tunnels between domes
    rodBetween(V(x, top + 1.8, z), V(x + 20, top + 1.8, z - 6), 1.7, M.stainless, grp, 20);
    rodBetween(V(x, top + 1.8, z), V(x - 8, top + 1.8, z + 19), 1.7, M.stainless, grp, 20);
    // radiation berm: a low ring of piled regolith around the cluster
    const berm = add(new THREE.TorusGeometry(31, 2.2, 6, 64), M.berm, x + 4, top - 0.9, z + 4);
    berm.rotation.x = Math.PI / 2; berm.scale.set(1, 1, 0.75); berm.userData.ground = true;
    // floodlight masts
    for (const [dx, dz] of [[24, 14], [-20, -12], [10, 28]]) {
      rodBetween(V(x + dx, top, z + dz), V(x + dx, top + 12, z + dz), 0.15, M.steel);
      add(new THREE.BoxGeometry(1.4, 0.6, 0.5), M.lit, x + dx, top + 12.2, z + dz, Math.atan2(-dx, -dz));
    }
    // comms dish aimed at Earth
    {
      const dx = -26, dz = -4, gy = top, R = 4, f = 2.2;
      const pts = []; for (let i = 0; i <= 12; i++) { const r = R * i / 12; pts.push(new THREE.Vector2(r, r * r / (4 * f))); }
      const dish = new THREE.Group(); dish.position.set(x + dx, gy + 7, z + dz); grp.add(dish);
      const bowl = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), M.white); bowl.material.side = THREE.DoubleSide; dish.add(bowl);
      rodBetween(V(0, 0, 0), V(0, f, 0), 0.06, M.steel, dish);
      dish.quaternion.setFromUnitVectors(V(0, 1, 0), earthDir.clone().normalize());
      rodBetween(V(x + dx, gy, z + dz), V(x + dx, gy + 7, z + dz), 0.35, M.steel);
      add(new THREE.BoxGeometry(2.2, 1.6, 2.2), M.dark, x + dx, gy + 0.8, z + dz);
    }
  }

  // ---------- landed Starship habitats ----------
  for (const h of BASE.habs) { const y = slab(h.x, h.z, 14); starship(h.x, h.z, Math.atan2(BASE.hub.z - h.z, h.x - BASE.hub.x) + Math.PI, y, true); }

  // ---------- landing pads ----------
  for (const p of BASE.pads) {
    const y = slab(p.x, p.z, 30, 12);
    // pad markings: a ring of edge lights
    for (let i = 0; i < 16; i++) { const t = i / 16 * Math.PI * 2; add(new THREE.BoxGeometry(0.5, 0.25, 0.5), M.lit, p.x + Math.cos(t) * 27, y + 0.12, p.z + Math.sin(t) * 27); }
    const ring = add(new THREE.RingGeometry(11, 12, 64), M.white, p.x, y + 0.02, p.z); ring.rotation.x = -Math.PI / 2;
    if (p.ship) starship(p.x, p.z, 0.4, y, false);
  }

  // ---------- propellant farm: LOX and methane spheres piped to the launch mount ----------
  {
    const { x, z } = BASE.props, y = slab(x, z, 26, 8);
    const tanks = [[-9, -8, 6], [9, -8, 6], [-9, 8, 6], [9, 8, 6], [0, 0, 4]];
    for (const [dx, dz, R] of tanks) {
      add(new THREE.SphereGeometry(R, 32, 20), M.tank, x + dx, y + R + 2.5, z + dz);
      for (let i = 0; i < 4; i++) { const t = i / 4 * Math.PI * 2 + 0.78; rodBetween(V(x + dx + Math.cos(t) * R * 0.7, y, z + dz + Math.sin(t) * R * 0.7), V(x + dx + Math.cos(t) * R * 0.55, y + R + 2.5, z + dz + Math.sin(t) * R * 0.55), 0.25, M.steel); }
    }
    // pipes on short stands to the mount (centre of the launch apron)
    const a = V(x, y + 1.2, z), b = V(LAUNCH.x + 12, groundAt(LAUNCH.x + 12, LAUNCH.z) + 1.2, LAUNCH.z);
    for (const off of [-0.8, 0.8]) {
      const d = new THREE.Vector3().subVectors(b, a), n = V(-d.z, 0, d.x).normalize().multiplyScalar(off);
      const pts = []; for (let i = 0; i <= 40; i++) { const p = a.clone().lerp(b, i / 40).add(n); p.y = Math.max(p.y, groundAt(p.x, p.z) + 1.0); pts.push(p); }
      grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.35, 8), M.steel));
    }
  }

  // ---------- vertical solar arrays: 4 x 5 towers, panels turned to face the low sun ----------
  {
    const { x, z } = BASE.solar, face = Math.atan2(sunDir.x, sunDir.z);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) {
      const px = x + (i - 1.5) * 16, pz = z + (j - 2) * 22, g = at(px, pz, 1.5, face);
      add(new THREE.CylinderGeometry(0.25, 0.35, 20, 8), M.steel, 0, 10, 0, 0, g);
      add(new THREE.BoxGeometry(10, 12, 0.12), M.cells, 0, 13.5, 0.3, 0, g);
      add(new THREE.BoxGeometry(10.3, 0.25, 0.25), M.steel, 0, 19.6, 0.3, 0, g);
      add(new THREE.BoxGeometry(10.3, 0.25, 0.25), M.steel, 0, 7.4, 0.3, 0, g);
      add(new THREE.BoxGeometry(1.8, 0.7, 1.8), M.dark, 0, 0.35, 0, 0, g);
      add(new THREE.SphereGeometry(0.16, 6, 4), M.beacon, 0, 20.2, 0, 0, g);
      keep.push([px, pz, 3]);
    }
  }
  // power cables from the solar farm to the hub, lying on the ground
  for (const off of [-1.2, 1.2]) {
    const a = V(BASE.solar.x - 30, 0, BASE.solar.z - 40 + off), b = V(BASE.hub.x + 30, 0, BASE.hub.z + 12 + off);
    const pts = []; for (let i = 0; i <= 80; i++) { const t = i / 80, p = a.clone().lerp(b, t); p.x += Math.sin(t * 7) * 1.5; p.y = groundAt(p.x, p.z) + 0.06; pts.push(p); }
    grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 300, 0.07, 6), M.cable));
  }

  // ---------- regolith mine: excavator, spoil heaps and a processing plant ----------
  {
    const { x, z } = BASE.mine;
    for (const [dx, dz, R, H] of [[14, 6, 9, 5], [24, -8, 6, 3.5]]) { const m = add(new THREE.ConeGeometry(R, H, 24), M.berm, x + dx, groundAt(x + dx, z + dz) + H / 2 - 0.4, z + dz); m.userData.ground = true; keep.push([x + dx, z + dz, R]); }
    const ex = at(x - 6, z, 4, 0.6);
    add(new THREE.BoxGeometry(4, 2.2, 6), M.stainless, 0, 1.9, 0, 0, ex);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(1.1, 1.4, 7), M.dark, s * 2.4, 0.7, 0, 0, ex);
    rodBetween(V(0, 3, 2.5), V(0, 6.5, 7), 0.35, M.steel, ex); rodBetween(V(0, 6.5, 7), V(0, 1.2, 10), 0.3, M.steel, ex);
    add(new THREE.BoxGeometry(2.4, 1.4, 1.6), M.dark, 0, 1.1, 10.2, 0, ex);
    const pl = at(x - 26, z - 16, 8, 0.2), py = 0;
    add(new THREE.BoxGeometry(14, 6, 9), M.stainless, 0, py + 3, 0, 0, pl);
    for (const [dx, H] of [[-4, 14], [0, 11], [4, 16]]) add(new THREE.CylinderGeometry(1.4, 1.4, H, 20), M.tank, dx, py + H / 2, -6.5, 0, pl);
    rodBetween(V(7, 6, 0), V(16, 1, 14), 0.5, M.steel, pl); // conveyor
    add(new THREE.SphereGeometry(0.2, 6, 4), M.beacon, 4, py + 16.3, -6.5, 0, pl);
    keep.push([x - 6, z, 8], [x - 26, z - 16, 12]);
  }

  // ---------- rovers ----------
  const rover = (x, z, ry) => {
    const g = at(x, z, 3, ry);
    const sh = new THREE.Shape(); // angular stainless cab, side profile (length along x)
    sh.moveTo(-3.6, 0.9); sh.lineTo(3.6, 0.9); sh.lineTo(3.6, 2.0); sh.lineTo(0.4, 3.2); sh.lineTo(-3.4, 2.6); sh.lineTo(-3.6, 0.9);
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 3, bevelEnabled: false }), M.stainless); body.position.z = -1.5; g.add(body);
    const ws = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.6), M.glass); ws.position.set(2.05, 2.62, 0); ws.rotation.set(0, Math.PI / 2, 0); ws.rotateX(-1.18); g.add(ws);
    for (const wx of [-2.4, 0, 2.4]) for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.5, 18), M.tire); w.rotation.x = Math.PI / 2; w.position.set(wx, 0.75, s * 1.75); g.add(w); }
    add(new THREE.BoxGeometry(0.5, 0.25, 0.3), M.lit, 3.62, 1.6, 1.0, 0, g); add(new THREE.BoxGeometry(0.5, 0.25, 0.3), M.lit, 3.62, 1.6, -1.0, 0, g);
  };
  rover(BASE.hub.x + 40, BASE.hub.z - 26, 2.2);
  rover(BASE.hub.x - 38, BASE.hub.z - 30, -0.9);
  rover(BASE.mine.x + 4, BASE.mine.z - 22, 0.3);

  // ---------- graded roads ----------
  const H = BASE.hub, L = LAUNCH;
  roads.push([[H.x, H.z], [L.x + 20, L.z + 40]]);
  roads.push([[L.x - 40, L.z - 20], [BASE.pads[0].x + 28, BASE.pads[0].z + 8]]);
  roads.push([[L.x - 44, L.z + 14], [BASE.pads[1].x + 26, BASE.pads[1].z - 12]]);
  roads.push([[H.x - 20, H.z + 25], [BASE.mine.x + 20, BASE.mine.z - 20]]);
  roads.push([[H.x + 30, H.z + 20], [BASE.solar.x - 30, BASE.solar.z - 30]]);
  roads.push([[L.x + 30, L.z - 30], [BASE.props.x - 20, BASE.props.z + 20]]);
  roads.push([[H.x + 25, H.z - 25], [-62, 58]]); // toward the Apollo 11 heritage ring (stops outside it)
  for (const r of roads) {
    const [a, b] = r, len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(len / 2));
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len, W = 3.2;
    const pos = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const cx = a[0] + (b[0] - a[0]) * i / n, cz = a[1] + (b[1] - a[1]) * i / n;
      for (const [s, lift] of [[-1, 0.02], [-0.7, 0.14], [0.7, 0.14], [1, 0.02]]) {
        const px = cx - dz * W * s, pz = cz + dx * W * s;
        pos.push(px, groundAt(px, pz) + 0.02 + lift, pz);
      }
      if (i < n) for (let k = 0; k < 3; k++) { const q = i * 4 + k, r2 = q + 4; idx.push(q, q + 1, r2, q + 1, r2 + 1, r2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    const m = new THREE.Mesh(g, M.road); m.userData.ground = true; grp.add(m);
  }

  // ---------- Apollo 11 heritage ring: small posts every 10 m at 75 m ----------
  for (let i = 0; i < 48; i++) {
    const t = i / 48 * Math.PI * 2, px = Math.cos(t) * BASE.heritageR, pz = Math.sin(t) * BASE.heritageR;
    if (Math.hypot(px - 60, pz + 4) < 20) continue; // Little West rim
    add(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6), M.white, px, groundAt(px, pz) + 0.45, pz);
    add(new THREE.BoxGeometry(0.12, 0.12, 0.12), M.beacon, px, groundAt(px, pz) + 1.0, pz);
  }

  grp.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = !o.userData.ground && !noEnv.has(o.material) || o.material === M.berm;
    o.receiveShadow = true;
  });
  for (const m of Object.values(M)) if (!noEnv.has(m)) useLunarEnv(m, 1);

  // big rocks keep off pads, buildings and roads
  const segs = roads.map(([a, b]) => [a[0], a[1], b[0], b[1]]);
  const clear = (x, z) => {
    for (const k of keep) if ((x - k[0]) ** 2 + (z - k[1]) ** 2 < k[2] * k[2]) return true;
    for (const s of segs) {
      const vx = s[2] - s[0], vz = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * vx + (z - s[1]) * vz) / (vx * vx + vz * vz)));
      if ((x - s[0] - vx * t) ** 2 + (z - s[1] - vz * t) ** 2 < 16) return true;
    }
    return false;
  };
  return { grp, clear, noCast: new Set([M.pad, M.road, M.lit, M.beacon]) };
}
