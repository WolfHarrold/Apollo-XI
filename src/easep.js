// Detailed procedural models of the small Apollo 11 surface hardware, built to the real
// dimensions in the EASEP familiarization manual, the Westinghouse camera spec sheet and
// the Apollo 11 surface photos (AS11-40-5944 .. 5952, AS11-37-5551). No 3D scans of these
// objects are publicly available, so they are modelled part by part.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function canvasTex(w, h, draw, repeat) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// crinkled foil: a noisy normal-ish colour map so thermal blankets don't read as flat plastic
function foilTex(base, hi, lo) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * w, y = Math.random() * h, l = 4 + Math.random() * 26, a = Math.random() * Math.PI;
      g.strokeStyle = Math.random() < 0.5 ? hi : lo; g.globalAlpha = 0.15 + Math.random() * 0.35; g.lineWidth = 0.6 + Math.random() * 1.6;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    g.globalAlpha = 1;
  }, [2, 2]);
}

export function makeMaterials() {
  const m = {};
  m.alu = new THREE.MeshStandardMaterial({ color: 0xc9c9c6, metalness: 0.9, roughness: 0.35 });
  m.aluDark = new THREE.MeshStandardMaterial({ color: 0x8c8c88, metalness: 0.85, roughness: 0.45 });
  m.black = new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0.3, roughness: 0.55 });
  m.blackDS = new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0.3, roughness: 0.55, side: THREE.DoubleSide });
  m.blackGloss = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, metalness: 0.6, roughness: 0.18 });
  m.white = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, metalness: 0.1, roughness: 0.7 });
  m.whitePaint = new THREE.MeshStandardMaterial({ color: 0xdedcd5, metalness: 0.05, roughness: 0.55 });
  m.gold = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.32, map: foilTex('#d8a446', '#fff2b0', '#7a5418') });
  m.silverFoil = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.38, map: foilTex('#d9d9d9', '#ffffff', '#6d6d6d'), side: THREE.DoubleSide });
  m.glass = new THREE.MeshStandardMaterial({ color: 0x1a2a3a, metalness: 1, roughness: 0.04 });
  m.cable = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 });
  m.cells = new THREE.MeshStandardMaterial({
    metalness: 0.7, roughness: 0.22,
    map: canvasTex(512, 256, (g, w, h) => { // 2 x 1 blocks of cells with silver bus bars
      g.fillStyle = '#0d1528'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 16) for (let y = 0; y < h; y += 16) { g.fillStyle = (x + y) % 32 ? '#17223d' : '#141e36'; g.fillRect(x + 1, y + 1, 14, 14); }
      g.strokeStyle = '#9aa3b5'; g.lineWidth = 1;
      for (let y = 8; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.globalAlpha = 0.35; g.stroke(); }
      g.globalAlpha = 1; g.strokeStyle = '#c8ccd4'; g.lineWidth = 3; g.strokeRect(1, 1, w - 2, h - 2); g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
    }),
  });
  m.panelBack = new THREE.MeshStandardMaterial({ color: 0xbfbfbf, metalness: 0.8, roughness: 0.4 });
  return m;
}

const cyl = (r0, r1, h, m, seg = 20) => new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m);
const rbox = (w, h, d, r, m) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
// a rod between two points
function strut(a, b, r, m, seg = 8) {
  const d = b.clone().sub(a), mesh = cyl(r, r, d.length(), m, seg);
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  return mesh;
}

// ---------------------------------------------------------------------------------------------
// Westinghouse lunar surface TV camera (Apollo 11): 26.9 x 16.5 x 8.6 cm, 3.3 kg, on its tripod.
// Lens looks along -Z. Returns the group; the cable socket (back, low) is at userData.cableOut.
export function makeTVCamera(m, groundY = (x, z) => 0) {
  const o = new THREE.Group();
  const H = 1.08; // camera mount height above the ground
  // tripod: three two-section telescoping legs, a spreader, rubber feet
  const head = V(0, H - 0.07, 0);
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3 + Math.PI / 6;
    const foot = V(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62); foot.y = groundY(foot.x, foot.z);
    const top = head.clone().add(V(Math.cos(a) * 0.05, -0.02, Math.sin(a) * 0.05));
    const mid = top.clone().lerp(foot, 0.5);
    o.add(strut(top, mid, 0.0105, m.black), strut(mid.clone().lerp(top, 0.06), foot, 0.0075, m.alu));
    const clamp = cyl(0.015, 0.015, 0.05, m.aluDark, 10); clamp.position.copy(mid); clamp.quaternion.setFromUnitVectors(V(0, 1, 0), top.clone().sub(foot).normalize()); o.add(clamp);
    const pad = cyl(0.022, 0.026, 0.012, m.black, 12); pad.position.copy(foot).add(V(0, 0.006, 0)); o.add(pad);
    // spreader arm to the centre column
    o.add(strut(top.clone().lerp(foot, 0.32), V(0, H * 0.58, 0), 0.0045, m.aluDark));
  }
  const column = cyl(0.012, 0.012, H * 0.45, m.aluDark, 10); column.position.y = H * 0.58 + H * 0.2; o.add(column);
  const spider = cyl(0.045, 0.04, 0.05, m.black, 16); spider.position.copy(head); o.add(spider);
  // pan/tilt head and handle
  const pan = cyl(0.035, 0.035, 0.025, m.aluDark, 16); pan.position.y = H - 0.035; o.add(pan);
  const tiltArm = box(0.012, 0.06, 0.05, m.aluDark); tiltArm.position.set(0.09, H + 0.005, 0); o.add(tiltArm);
  const panBar = strut(V(0.06, H - 0.03, 0.03), V(0.12, H - 0.16, 0.36), 0.006, m.black); o.add(panBar);
  const grip = cyl(0.011, 0.011, 0.08, m.black, 10); grip.position.set(0.123, H - 0.17, 0.38); grip.rotation.x = 1.2; o.add(grip);

  // the camera
  const cam = new THREE.Group(); cam.position.y = H + 0.06; cam.rotation.x = -0.06; o.add(cam);
  const L = 0.269, W = 0.165, T = 0.086;
  const body = rbox(W, T, L, 0.012, m.whitePaint); cam.add(body);
  // black-anodised side panels with cooling ribs (the light body + dark sides read in the Apollo 11 photos)
  for (const s of [-1, 1]) {
    const side = box(0.004, T * 0.78, L * 0.82, m.black); side.position.set(s * (W / 2 + 0.002), 0, 0.01); cam.add(side);
    for (let i = 0; i < 9; i++) { const rib = box(0.006, T * 0.7, 0.004, m.aluDark); rib.position.set(s * (W / 2 + 0.004), 0, -0.1 + i * 0.026); cam.add(rib); }
  }
  // top carrying handle
  const hp = [V(-0.05, 0, 0.07), V(-0.05, 0.045, 0.07), V(0.05, 0.045, 0.07), V(0.05, 0, 0.07)];
  for (let i = 0; i < 3; i++) cam.add(strut(hp[i].clone().add(V(0, T / 2, 0)), hp[i + 1].clone().add(V(0, T / 2, 0)), 0.006, m.alu));
  const handleB = hp.map((p) => p.clone().add(V(0, T / 2, -0.14)));
  for (let i = 0; i < 3; i++) cam.add(strut(handleB[i], handleB[i + 1], 0.006, m.alu));
  // nameplate & sun-sensor window on top
  const plate = box(0.07, 0.002, 0.04, m.aluDark); plate.position.set(0, T / 2 + 0.001, -0.02); cam.add(plate);
  // lens turret: mount ring, stepped barrel, focus ring with knurling, sunshade
  const zf = -L / 2;
  const mount = cyl(0.046, 0.046, 0.02, m.black, 28); mount.rotation.x = Math.PI / 2; mount.position.z = zf - 0.01; cam.add(mount);
  const barrel = cyl(0.036, 0.04, 0.07, m.blackGloss, 28); barrel.rotation.x = Math.PI / 2; barrel.position.z = zf - 0.055; cam.add(barrel);
  for (let i = 0; i < 3; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0395 - i * 0.0012, 0.003, 6, 28), m.aluDark); ring.position.z = zf - 0.03 - i * 0.018; cam.add(ring); }
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.038, 0.06, 28, 1, true), m.blackDS); shade.rotation.x = -Math.PI / 2; shade.position.z = zf - 0.12; cam.add(shade);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.033, 28), m.glass); glass.position.z = zf - 0.091; glass.rotation.y = Math.PI; cam.add(glass);
  // back: connector, switch, cable strain relief
  const conn = cyl(0.016, 0.016, 0.03, m.aluDark, 14); conn.rotation.x = Math.PI / 2; conn.position.set(0.03, -0.015, L / 2 + 0.015); cam.add(conn);
  const sw = box(0.02, 0.012, 0.008, m.black); sw.position.set(-0.04, 0.01, L / 2 + 0.004); cam.add(sw);
  // cable: from the connector, loops down to the tripod column then away along the ground
  o.updateMatrixWorld(true); cam.updateMatrixWorld(true);
  const c0 = cam.localToWorld(V(0.03, -0.015, L / 2 + 0.03)).sub(o.position);
  const cablePts = [c0, c0.clone().add(V(0.02, -0.12, 0.08)), V(0.05, H * 0.55, 0.12), V(0.12, 0.25, 0.2), V(0.25, 0.02, 0.32)];
  o.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 40, 0.0045, 6), m.cable));
  o.userData.cableOut = V(0.25, 0.006, 0.32);
  return o;
}

// ---------------------------------------------------------------------------------------------
// EASEP Passive Seismic Experiment Package: 0.6 m tall instrument with a flat thermal skirt of
// aluminised Mylar spread on the regolith, two 0.6 x 0.9 m solar panels, an S-band antenna
// on a short mast, and the Lunar Dust Detector on the panel edge.
export function makePSE(m) {
  const o = new THREE.Group();
  // skirt: crinkled radial blanket lying on the ground
  {
    const g = new THREE.CircleGeometry(0.78, 48, 0, Math.PI * 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), r = Math.hypot(x, y), a = Math.atan2(y, x); p.setZ(i, 0.012 * Math.sin(a * 11 + r * 9) * r + 0.02 * Math.max(0, 0.3 - r)); }
    g.computeVertexNormals();
    const skirt = new THREE.Mesh(g, m.silverFoil); skirt.rotation.x = -Math.PI / 2; skirt.position.y = 0.03; o.add(skirt);
  }
  // body: octagonal gold-shrouded drum with a silver top
  const body = cyl(0.21, 0.25, 0.4, m.gold, 8); body.position.y = 0.21; o.add(body);
  const band = cyl(0.255, 0.255, 0.03, m.aluDark, 8); band.position.y = 0.05; o.add(band);
  const top = cyl(0.2, 0.21, 0.05, m.alu, 8); top.position.y = 0.435; o.add(top);
  const capsule = cyl(0.11, 0.13, 0.08, m.whitePaint, 16); capsule.position.y = 0.5; o.add(capsule); // sensor housing
  const level = cyl(0.025, 0.025, 0.012, m.glass, 16); level.position.set(0.06, 0.545, 0.02); o.add(level); // bubble level
  // gnomon-style sun compass
  const gn = box(0.004, 0.06, 0.04, m.black); gn.position.set(-0.07, 0.57, 0); o.add(gn);
  // solar panels on both sides, tilted up, with frames and support struts
  for (const s of [-1, 1]) {
    const pnl = new THREE.Group(); pnl.position.set(s * 0.28, 0.42, 0); pnl.rotation.z = s * 0.1;
    const cells = box(0.9, 0.01, 0.6, m.cells); cells.position.x = s * 0.47; pnl.add(cells);
    const back = box(0.9, 0.006, 0.6, m.panelBack); back.position.set(s * 0.47, -0.008, 0); pnl.add(back);
    for (const z of [-0.3, 0.3]) { const fr = box(0.92, 0.02, 0.014, m.aluDark); fr.position.set(s * 0.47, 0, z); pnl.add(fr); }
    const fe = box(0.014, 0.02, 0.62, m.aluDark); fe.position.set(s * 0.93, 0, 0); pnl.add(fe);
    const hinge = cyl(0.012, 0.012, 0.6, m.alu, 10); hinge.rotation.x = Math.PI / 2; pnl.add(hinge);
    o.add(pnl);
    o.add(strut(V(s * 0.24, 0.15, 0.2), V(s * 0.7, 0.465, 0.22), 0.006, m.alu));
    o.add(strut(V(s * 0.24, 0.15, -0.2), V(s * 0.7, 0.42 + 0.045, -0.22), 0.006, m.alu));
  }
  // Lunar Dust Detector: little cell block at the top of one panel
  const ldd = box(0.08, 0.04, 0.06, m.aluDark); ldd.position.set(0.3, 0.47, -0.26); o.add(ldd);
  const lddCells = box(0.06, 0.004, 0.04, m.cells); lddCells.position.set(0.3, 0.493, -0.26); o.add(lddCells);
  // S-band antenna: mast with a conical helix cap
  const mast = cyl(0.009, 0.012, 0.38, m.alu, 10); mast.position.set(-0.08, 0.72, 0.08); o.add(mast);
  const helix = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 60 }, (_, i) => { const t = i / 59, a = t * Math.PI * 10, r = 0.03 - t * 0.012; return V(Math.cos(a) * r, t * 0.16, Math.sin(a) * r); })), 120, 0.0025, 5), m.alu);
  helix.position.set(-0.08, 0.9, 0.08); o.add(helix);
  const ground = cyl(0.06, 0.06, 0.004, m.alu, 20); ground.position.set(-0.08, 0.905, 0.08); o.add(ground);
  // carry handle
  for (const s of [-1, 1]) o.add(strut(V(s * 0.1, 0.53, -0.12), V(s * 0.1, 0.6, -0.12), 0.005, m.alu));
  o.add(strut(V(-0.1, 0.6, -0.12), V(0.1, 0.6, -0.12), 0.005, m.alu));
  return o;
}

// ---------------------------------------------------------------------------------------------
// Laser Ranging Retroreflector: 46 x 46 cm panel of 100 fused-silica corner cubes (3.8 cm),
// each recessed in its own socket, on a pallet with a rear support leg; tilted toward Earth.
export function makeLRRR(m) {
  const o = new THREE.Group();
  const pallet = rbox(0.64, 0.05, 0.44, 0.008, m.whitePaint); pallet.position.y = 0.025; o.add(pallet);
  for (const s of [-1, 1]) { const rail = box(0.64, 0.02, 0.02, m.aluDark); rail.position.set(0, 0.06, s * 0.2); o.add(rail); }
  // handles on the ends
  for (const s of [-1, 1]) {
    o.add(strut(V(s * 0.32, 0.05, -0.08), V(s * 0.36, 0.09, -0.08), 0.006, m.alu), strut(V(s * 0.36, 0.09, -0.08), V(s * 0.36, 0.09, 0.08), 0.006, m.alu), strut(V(s * 0.36, 0.09, 0.08), V(s * 0.32, 0.05, 0.08), 0.006, m.alu));
  }
  const panel = new THREE.Group(); panel.position.set(0, 0.16, 0.02); panel.rotation.x = -0.6; o.add(panel);
  const frame = box(0.5, 0.055, 0.5, m.alu); panel.add(frame);
  // sockets: dark recesses with a bright corner-cube face sitting inside
  const sock = new THREE.CylinderGeometry(0.0205, 0.0205, 0.004, 18), cubeG = new THREE.CylinderGeometry(0.0185, 0.0185, 0.004, 6);
  const cube = new THREE.MeshStandardMaterial({ color: 0x2a3340, metalness: 1, roughness: 0.03 });
  const sockets = new THREE.InstancedMesh(sock, m.black, 100), cubes = new THREE.InstancedMesh(cubeG, cube, 100);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0, n = 0; i < 10; i++) for (let j = 0; j < 10; j++, n++) {
    const x = -0.2025 + i * 0.045, z = -0.2025 + j * 0.045;
    M.compose(V(x, 0.0285, z), q, V(1, 1, 1)); sockets.setMatrixAt(n, M);
    M.compose(V(x, 0.0295, z), q.setFromAxisAngle(V(0, 1, 0), (i * 7 + j * 3) * 0.4), V(1, 1, 1)); cubes.setMatrixAt(n, M); q.identity();
  }
  panel.add(sockets, cubes);
  // rear support leg and the side pivots
  o.add(strut(V(0, 0.06, 0.13), V(0, 0.185, 0.115), 0.01, m.alu));
  for (const s of [-1, 1]) { const piv = cyl(0.018, 0.018, 0.03, m.aluDark, 12); piv.rotation.z = Math.PI / 2; piv.position.set(s * 0.265, 0.13, 0.12); o.add(piv); }
  // sun compass + bubble level on the pallet
  const sc = cyl(0.03, 0.03, 0.006, m.whitePaint, 20); sc.position.set(0.24, 0.054, 0.16); o.add(sc);
  const gno = box(0.003, 0.035, 0.03, m.black); gno.position.set(0.24, 0.075, 0.16); o.add(gno);
  return o;
}

// ---------------------------------------------------------------------------------------------
// Solar Wind Composition experiment: 30 x 140 cm aluminium foil hung from a telescoping pole,
// rolled out of a reel at the top and kept taut by a bottom bar.
export function makeSWC(m) {
  const o = new THREE.Group();
  o.add(strut(V(0, 0, 0), V(0, 0.9, 0), 0.013, m.alu), strut(V(0, 0.88, 0), V(0, 1.72, 0), 0.0105, m.alu));
  const collar = cyl(0.017, 0.017, 0.04, m.aluDark, 12); collar.position.y = 0.9; o.add(collar);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.06, 10), m.alu); tip.rotation.x = Math.PI; tip.position.y = -0.03; o.add(tip);
  // reel housing on a short arm, foil hangs from it
  const reel = cyl(0.022, 0.022, 0.36, m.whitePaint, 14); reel.rotation.z = Math.PI / 2; reel.position.set(0, 1.62, 0.05); o.add(reel);
  for (const s of [-1, 1]) { const cap = cyl(0.026, 0.026, 0.012, m.aluDark, 14); cap.rotation.z = Math.PI / 2; cap.position.set(s * 0.18, 1.62, 0.05); o.add(cap); }
  o.add(strut(V(0, 1.62, 0), V(0, 1.62, 0.05), 0.008, m.aluDark));
  const g = new THREE.PlaneGeometry(0.3, 1.4, 6, 28), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); p.setZ(i, Math.sin(y * 7) * 0.01 + Math.sin(y * 23 + x * 11) * 0.003 + x * x * 0.15); }
  g.computeVertexNormals();
  const foil = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xececec, metalness: 1, roughness: 0.15, side: THREE.DoubleSide, map: m.silverFoil.map }));
  foil.position.set(0, 0.91, 0.06); o.add(foil);
  const bar = cyl(0.008, 0.008, 0.32, m.aluDark, 10); bar.rotation.z = Math.PI / 2; bar.position.set(0, 0.21, 0.06); o.add(bar);
  return o;
}
