// A Starship launch site, about 300 m west-northwest of Tranquility Base, built at real scale:
// a ~146 m lattice launch tower with its two catch arms ("chopsticks") and the ship
// quick-disconnect arm, the orbital launch mount, and a full Super Heavy + Starship stack
// (9 m wide, ~121 m tall) standing on it. All geometry is procedural. The tower's struts are
// one InstancedMesh, so the whole lattice costs a single draw call.
import * as THREE from 'three';

export const LAUNCH = { x: -280, z: 120 };

export function makeLaunchSite({ groundAt, useLunarEnv }) {
  const { x: X0, z: Z0 } = LAUNCH;
  const grp = new THREE.Group();

  // ---- pad apron: a level slab over the rolling regolith ----
  const APRON_R = 48;
  let gMax = -1e9, gMin = 1e9;
  for (let r = 0; r <= APRON_R + 2; r += 4) for (let a = 0; a < 24; a++) {
    const t = a / 24 * Math.PI * 2, y = groundAt(X0 + Math.cos(t) * r, Z0 + Math.sin(t) * r);
    gMax = Math.max(gMax, y); gMin = Math.min(gMin, y);
  }
  const top = gMax + 0.35; // apron surface (y of everything below is relative to this)
  grp.position.set(X0, top, Z0);

  const concrete = new THREE.MeshStandardMaterial({ color: 0x8f8b84, roughness: 0.92, metalness: 0 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8e9196, roughness: 0.5, metalness: 0.75 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.55, metalness: 0.7 });
  const stainless = new THREE.MeshStandardMaterial({ color: 0xcfd2d4, roughness: 0.26, metalness: 1 });
  const tiles = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.82, metalness: 0.05 });
  const soot = new THREE.MeshStandardMaterial({ color: 0x2c2a28, roughness: 0.7, metalness: 0.4 });

  {
    const depth = top - gMin + 1.5;
    const slab = new THREE.Mesh(new THREE.CylinderGeometry(APRON_R, APRON_R + depth * 0.6, depth, 8, 1), concrete);
    slab.rotation.y = Math.PI / 8; slab.position.y = -depth / 2;
    slab.receiveShadow = true; grp.add(slab);
    // flame trench scorch under the mount
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(16, 40), new THREE.MeshStandardMaterial({ color: 0x45413c, roughness: 0.95 }));
    scorch.rotation.x = -Math.PI / 2; scorch.position.y = 0.02; scorch.receiveShadow = true; grp.add(scorch);
  }

  // ---- lattice struts (instanced) ----
  const struts = []; // [ax,ay,az,bx,by,bz,thick]
  const strut = (a, b, t) => struts.push([a.x, a.y, a.z, b.x, b.y, b.z, t]);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // tower: 12 m square, 146 m to the top of the main truss, centred 24 m from the mount
  const TX = -24, TZ = 0, TW = 12, TH = 146, BAY = 6;
  const corner = (i, y) => V(TX + (i & 1 ? TW / 2 : -TW / 2), y, TZ + (i & 2 ? TW / 2 : -TW / 2));
  const ring = [0, 1, 3, 2];
  for (let i = 0; i < 4; i++) strut(corner(i, 0), corner(i, TH), 1.3);
  for (let y = 0; y < TH; y += BAY) {
    const y1 = Math.min(TH, y + BAY);
    for (let k = 0; k < 4; k++) {
      const a = ring[k], b = ring[(k + 1) % 4];
      strut(corner(a, y1), corner(b, y1), 0.7);                      // girt
      const flip = (y / BAY) % 2 === 0;                              // K/X bracing, alternating
      strut(corner(a, flip ? y : y1), corner(b, flip ? y1 : y), 0.45);
    }
  }
  // lightning mast and crane-style top cap
  strut(V(TX, TH, TZ), V(TX, TH + 16, TZ), 0.5);
  for (let i = 0; i < 4; i++) strut(corner(i, TH), V(TX, TH + 5, TZ), 0.4);

  // orbital launch mount: six legs carrying a ring table at 20 m
  const OLM_H = 20, OLM_R = 12, OLM_IN = 5.4;
  for (let i = 0; i < 6; i++) {
    const t = i / 6 * Math.PI * 2 + Math.PI / 6, x = Math.cos(t) * (OLM_R - 1.8), z = Math.sin(t) * (OLM_R - 1.8);
    strut(V(x * 1.15, 0, z * 1.15), V(x, OLM_H - 2, z), 3.0);
    const t2 = t + Math.PI / 3, x2 = Math.cos(t2) * (OLM_R - 1.8), z2 = Math.sin(t2) * (OLM_R - 1.8);
    strut(V(x, OLM_H - 3, z), V(x2, OLM_H - 3, z2), 1.2);             // upper ring beam
    strut(V(x * 1.1, 4, z * 1.1), V(x2 * 1.1, 4, z2 * 1.1), 0.9);     // lower ring beam
  }

  // catch arms ("chopsticks"): two trusses on a carriage at 104 m, opened in a V around the booster
  const CARR_Y = 104;
  const arm = (side) => {
    const base = V(TX + TW / 2 + 1.5, CARR_Y, TZ + side * 4.2);
    const ang = side * 0.30; // opened
    const dir = V(Math.cos(ang), 0, Math.sin(ang)), L = 36, up = V(0, 4.2, 0);
    const p = (s, h) => base.clone().addScaledVector(dir, s).addScaledVector(up, h);
    strut(p(0, 0), p(L, 0.6), 1.0); strut(p(0, 1), p(L, 0.9), 1.0);   // bottom and top chords
    for (let s = 0; s < L; s += 4) { strut(p(s, 0), p(s + 4, 1), 0.35); strut(p(s + 4, 0.2), p(s + 4, 1), 0.35); }
    // catch rail on the inner face
    strut(p(10, -0.6), p(L - 1, -0.3), 0.8);
  };
  arm(1); arm(-1);
  // carriage around the tower
  for (const y of [CARR_Y - 6, CARR_Y + 6]) for (let k = 0; k < 4; k++) {
    const a = ring[k], b = ring[(k + 1) % 4], o = (v) => V(TX + (v.x - TX) * 1.22, y, TZ + (v.z - TZ) * 1.22);
    strut(o(corner(a, y)), o(corner(b, y)), 1.0);
  }
  for (let i = 0; i < 4; i++) { const c = corner(i, 0); strut(V(TX + (c.x - TX) * 1.22, CARR_Y - 6, TZ + (c.z - TZ) * 1.22), V(TX + (c.x - TX) * 1.22, CARR_Y + 6, TZ + (c.z - TZ) * 1.22), 0.8); }

  // ship quick-disconnect arm at 128 m, swung onto the ship
  {
    const y = 128, a = V(TX + TW / 2, y, TZ - 2), b = V(-4.8, y + 0.5, -1.0);
    strut(a, b, 1.6); strut(a.clone().setY(y + 3), b.clone().setY(y + 2.5), 0.9);
    for (let s = 0; s < 1; s += 0.2) strut(a.clone().lerp(b, s).setY(y), a.clone().lerp(b, s + 0.2).setY(y + 3 - 0.5 * (s + 0.2)), 0.35);
  }

  {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const inst = new THREE.InstancedMesh(geo, steel, struts.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    struts.forEach((r, i) => {
      const a = V(r[0], r[1], r[2]), b = V(r[3], r[4], r[5]);
      d.subVectors(b, a); const len = d.length(); d.normalize();
      q.setFromUnitVectors(Y, d); c.addVectors(a, b).multiplyScalar(0.5); s.set(r[6], len + r[6] * 0.5, r[6]);
      inst.setMatrixAt(i, m.compose(c, q, s));
    });
    inst.castShadow = true; inst.receiveShadow = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  }

  // OLM table: a thick ring with the booster hold-down clamps
  {
    const shape = new THREE.Shape(); shape.absarc(0, 0, OLM_R, 0, Math.PI * 2, false);
    const hole = new THREE.Path(); hole.absarc(0, 0, OLM_IN, 0, Math.PI * 2, true); shape.holes.push(hole);
    const tbl = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 3.2, bevelEnabled: false, curveSegments: 48 }), darkSteel);
    tbl.rotation.x = -Math.PI / 2; tbl.position.y = OLM_H - 3.2; grp.add(tbl);
    for (let i = 0; i < 20; i++) {
      const t = i / 20 * Math.PI * 2, cl = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.6, 1.4), darkSteel);
      cl.position.set(Math.cos(t) * 5.0, OLM_H + 0.8, Math.sin(t) * 5.0); cl.rotation.y = -t; grp.add(cl);
    }
  }

  // ---- the stack: Super Heavy (71 m) + Starship (50 m), 9 m diameter ----
  const R = 4.5, B0 = OLM_H, BH = 71, S0 = B0 + BH, SH = 50;
  const seg = 72;
  {
    const booster = new THREE.Mesh(new THREE.CylinderGeometry(R, R, BH - 2, seg, 1, true), stainless);
    booster.position.y = B0 + (BH - 2) / 2; grp.add(booster);
    const hot = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 2, seg, 1, true), soot); // vented hot-staging ring
    hot.position.y = B0 + BH - 1; grp.add(hot);
    const sootSkirt = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.02, R + 0.02, 6, seg, 1, true), soot);
    sootSkirt.position.y = B0 + 3; grp.add(sootSkirt);
    // tank weld rings
    for (let y = B0 + 8; y < B0 + BH - 4; y += 1.85) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(R + 0.015, 0.03, 4, seg), darkSteel);
      w.rotation.x = Math.PI / 2; w.position.y = y; grp.add(w);
    }
    // four grid fins
    for (let i = 0; i < 4; i++) {
      const t = i / 4 * Math.PI * 2 + Math.PI / 4;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.0, 5.5), darkSteel);
      fin.position.set(Math.cos(t) * (R + 2.2), B0 + BH - 5.5, Math.sin(t) * (R + 2.2)); fin.rotation.y = -t; grp.add(fin);
    }
    // chopstick catch pins near the top
    for (const t of [Math.PI * 0.85, -Math.PI * 0.85]) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.2), darkSteel);
      pin.position.set(Math.cos(t) * (R + 0.6), B0 + BH - 9, Math.sin(t) * (R + 0.6)); pin.rotation.y = -t; grp.add(pin);
    }
  }
  {
    // ship body + ogive nose as one lathe
    const pts = [];
    const NOSE = 13;
    pts.push(new THREE.Vector2(R, 0), new THREE.Vector2(R, SH - NOSE));
    for (let i = 1; i <= 14; i++) { const t = i / 14, y = SH - NOSE + NOSE * t; pts.push(new THREE.Vector2(R * Math.sqrt(Math.max(0, 1 - t * t)) * (1 - 0.06 * t), y)); }
    pts.push(new THREE.Vector2(0, SH));
    const shipGeo = new THREE.LatheGeometry(pts, seg);
    const ship = new THREE.Mesh(shipGeo, stainless); ship.position.y = S0; grp.add(ship);
    // black heat-shield tiles on the windward half (faces -X, toward the tower side)
    const tilePts = pts.map((p) => new THREE.Vector2(p.x > 0 ? p.x + 0.06 : 0, p.y));
    const shield = new THREE.Mesh(new THREE.LatheGeometry(tilePts, seg / 2, Math.PI, Math.PI), tiles);
    shield.position.y = S0; grp.add(shield);
    // flaps: two forward (small), two aft (large), on the shield's edges
    const flap = (w, h, y, t) => {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.4, h, w), tiles);
      f.position.set(Math.cos(t) * (R + w / 2 - 0.3), S0 + y, Math.sin(t) * (R + w / 2 - 0.3)); f.rotation.y = -t + Math.PI / 2; // thin across the tangent, wide outward
      grp.add(f);
    };
    flap(3.2, 7, SH - 10, Math.PI / 2); flap(3.2, 7, SH - 10, -Math.PI / 2);
    flap(4.2, 10, 6, Math.PI / 2); flap(4.2, 10, 6, -Math.PI / 2);
  }

  grp.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material !== concrete) o.castShadow = true;
    o.receiveShadow = true;
    if (o.material !== concrete && !o.material.userData.env) { useLunarEnv(o.material, 1); o.material.userData.env = true; }
  });
  return { grp, top, towerTop: TH + 16, tower: V(X0 + TX, top, Z0 + TZ) };
}
