import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLSL_COMMON, heightCPU, buildFootprints, CM_POS, MOON_R, hsh, u01, PC_N, LW, LM_S, LM_PAD, LADDER_BASE } from './terrain.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeLaunchSite, LAUNCH } from './launchsite.js';
import { makeLunarBase, BASE } from './lunarbase.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const LADDER = Math.PI * 0.5; // updated after LM inspection (+Z)

// ---------- renderer ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, isTouch ? 1.5 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.00005, 300000);

// ---------- lighting ----------
const SUN_EL = THREE.MathUtils.degToRad(19), SUN_AZ = THREE.MathUtils.degToRad(-12);
const sunDir = new THREE.Vector3(Math.cos(SUN_EL) * Math.cos(SUN_AZ), Math.sin(SUN_EL), Math.cos(SUN_EL) * Math.sin(SUN_AZ)).normalize();
const sun = new THREE.DirectionalLight(0xfff6ea, 4.2);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 2048 : 4096, isTouch ? 2048 : 4096);
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0x2a3448, 0x9a9080, 0.5)); // earthshine above, sunlit-regolith bounce below
const cabin = new THREE.PointLight(0xffe2b8, 3.0, 2.3, 1.5);
scene.add(cabin);

// ---------- lunar image-based lighting ----------
// Borrowed from the three.js editor's Viewport: it bakes a small environment scene
// (RoomEnvironment) into a prefiltered cube map with PMREMGenerator.fromScene() and uses it as
// scene.environment. Here the "room" is the Moon itself: a black sky over sunlit grey regolith,
// a little brighter looking down-sun (opposition surge), dimmer toward the sun where rocks show
// their shadowed sides. The direct sun stays a DirectionalLight, so it is left out of the map.
// Only metal, glass and painted hardware use it; the terrain keeps its own hand-tuned lighting.
const lunarEnv = (() => {
  const envScene = new THREE.Scene();
  const sunXZ = new THREE.Vector2(sunDir.x, sunDir.z).normalize();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uSunXZ: { value: sunXZ } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform vec2 uSunXZ; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float ground = smoothstep(0.02, -0.06, d.y);           // soft lunar horizon
        float away = dot(normalize(d.xz + 1e-5), -uSunXZ);       // +1 looking down-sun
        vec3 regolith = vec3(0.235, 0.226, 0.212) * (0.82 + 0.28 * away) * (0.75 + 0.25 * smoothstep(-0.9, -0.1, d.y));
        vec3 sky = vec3(0.0012, 0.0014, 0.002);                  // airless black, a hint of earthshine
        gl_FragColor = vec4(mix(sky, regolith, ground), 1.0);
      }`,
  }));
  envScene.add(dome);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(envScene, 0.02, 0.1, 100);
  pm.dispose(); dome.geometry.dispose(); dome.material.dispose();
  return rt.texture;
})();
function useLunarEnv(mat, intensity = 1) {
  if (!mat || !('envMap' in mat)) return;
  mat.envMap = lunarEnv; mat.envMapIntensity = intensity; mat.needsUpdate = true;
}

// ---------- footprints ----------
const FP = buildFootprints(LADDER);
const pcTex = new THREE.DataTexture(FP.cells, PC_N, PC_N, THREE.RGBAFormat, THREE.FloatType);
pcTex.needsUpdate = true;
const plTex = new THREE.DataTexture(FP.plist, FP.W, FP.H, THREE.RGBAFormat, THREE.FloatType);
plTex.needsUpdate = true;

// ---------- static sun shadow (LM + CM), rendered once ----------
const SS_SIZE = 2048, SS_EXT = 45;
const ssRT = new THREE.WebGLRenderTarget(SS_SIZE, SS_SIZE);
ssRT.depthTexture = new THREE.DepthTexture(SS_SIZE, SS_SIZE);
ssRT.depthTexture.type = THREE.UnsignedIntType;
const ssCam = new THREE.OrthographicCamera(-SS_EXT, SS_EXT, SS_EXT, -SS_EXT, 1, 400);
ssCam.position.copy(sunDir).multiplyScalar(200).add(new THREE.Vector3(-8, 0, 6));
ssCam.lookAt(-8, 0, 6);
ssCam.layers.set(2);
const ssMat = new THREE.Matrix4();
const shared = {
  uCam: { value: new THREE.Vector3() },
  uAlt: { value: 1 },
  uPC: { value: pcTex },
  uPL: { value: plTex },
  uSSMap: { value: ssRT.depthTexture },
  uSSMat: { value: ssMat },
  uSSOn: { value: 0 },
};
const SS_GLSL = /* glsl */`
uniform sampler2D uSSMap; uniform mat4 uSSMat; uniform float uSSOn;
float staticShadow(vec3 wp){
  if (uSSOn < 0.5) return 1.0;
  vec4 c = uSSMat * vec4(wp, 1.0);
  vec3 sc = c.xyz / c.w * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.y < 0.0 || sc.x > 1.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float s = 0.0; vec2 tx = vec2(1.0 / ${SS_SIZE}.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
    s += step(sc.z - 0.00012, texture(uSSMap, sc.xy + vec2(i, j) * tx).r);
  return s / 9.0;
}
`;
function patchStatic(mat, instanced) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSSMap: shared.uSSMap, uSSMat: shared.uSSMat, uSSOn: shared.uSSOn });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSW;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n vec4 swp = vec4(transformed, 1.0);\n #ifdef USE_INSTANCING\n swp = instanceMatrix * swp;\n #endif\n vSW = (modelMatrix * swp).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSW;\n' + SS_GLSL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float ssh = staticShadow(vSW); reflectedLight.directDiffuse *= ssh; reflectedLight.directSpecular *= ssh; }');
  };
  mat.customProgramCacheKey = () => 'static' + (instanced ? 'i' : '');
}

const dbg = { terrCast: true };
// ---------- terrain clipmap ----------
const N = 64, NL = 18;
const grid = new THREE.PlaneGeometry(N, N, N, N);
grid.rotateX(-Math.PI / 2);
const levels = [];
const soilColor = new THREE.Color(0.50, 0.485, 0.46);
function makeTerrainMaterial(L, depth) {
  const u = { uCenter: { value: new THREE.Vector2() }, uSpacing: { value: 1 }, uInnerCenter: { value: new THREE.Vector2() }, uInnerHalf: { value: 0 } };
  const mat = depth
    ? new THREE.MeshDepthMaterial()
    : new THREE.MeshStandardMaterial({ color: soilColor, roughness: 0.97, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, u);
    const head = GLSL_COMMON + `
uniform vec2 uCenter; uniform float uSpacing; uniform vec2 uInnerCenter; uniform float uInnerHalf;
varying vec2 vWxz; varying vec2 vGrad; varying float vAlb; varying float vDv; varying vec3 vSW;
`;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + head)
      .replace('#include <begin_vertex>', /* glsl */`
  vec2 wxz = uCenter + position.xz * uSpacing;
  float dv = lodDist(wxz);
  float alb;
  vec3 HG = terrainH(wxz, dv, alb);
  float wp = lodw(0.08, dv);
  if (wp > 0.0) { gTreadW = lodw(0.03, dv); vec3 P = printsH(wxz); HG += wp * P; alb *= 1.0 - clamp(-P.x / 0.025, 0.0, 1.0) * 0.12 * wp; }
  vec2 rq = wxz - uCam.xz;
  float curv = dot(rq, rq) / ${(2 * MOON_R).toFixed(1)};
  vec3 transformed = vec3(position.x * uSpacing, HG.x - curv, position.z * uSpacing);
  vWxz = wxz; vGrad = HG.yz; vAlb = alb; vDv = dv;
  vSW = vec3(wxz.x, HG.x, wxz.y);
`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + head + SS_GLSL)
      .replace('void main() {', /* glsl */`void main() {
  bool inOv = false;
  if (uInnerHalf > 0.0) {
    vec2 dd = abs(vWxz - uInnerCenter); float m = max(dd.x, dd.y);
    if (m < uInnerHalf - uSpacing) discard;
    inOv = m < uInnerHalf;
  }
`);
    if (!depth) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\n#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )\n if (inOv) gl_FragDepth += 2e-5;\n#endif')
        .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
  float dfr = length(vSW - cameraPosition);
  // grain speckle
  float cs = 0.0011;
  float sp = noised(vWxz / cs, 4242u).x * 0.45 + noised(vWxz / (cs * 0.37), 4244u).x * 0.25;
  float wsp = 1.0 - smoothstep(cs * 120.0, cs * 260.0, dfr);
  float cs2 = 0.009; float sp2 = noised(vWxz / cs2, 4343u).x;
  float wsp2 = 1.0 - smoothstep(cs2 * 120.0, cs2 * 260.0, dfr);
  diffuseColor.rgb *= vAlb * (1.0 + sp * 0.5 * wsp) * (1.0 + sp2 * 0.12 * wsp2);
`)
        .replace('#include <normal_fragment_begin>', /* glsl */`
  float faceDirection = 1.0;
  vec2 G = vGrad + microGrad(vWxz, vDv, dfr);
  float wpf = 1.0 - lodw(0.08, vDv);
  gTreadW = 1.0 - smoothstep(1.2, 3.5, dfr);
  if (wpf > 0.0 && dfr < 60.0) G += wpf * printsH(vWxz).yz * (1.0 - smoothstep(30.0, 60.0, dfr));
  vec3 nW = normalize(vec3(-G.x, 1.0, -G.y));
  vec3 normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  vec3 nonPerturbedNormal = normal;
`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float ssh = staticShadow(vSW); reflectedLight.directDiffuse *= ssh; reflectedLight.directSpecular *= ssh; }');
    }
  };
  mat.customProgramCacheKey = () => 'terrain' + (depth ? 'd' : 'c');
  return { mat, u };
}
for (let L = 0; L < NL; L++) {
  const a = makeTerrainMaterial(L, false), b = makeTerrainMaterial(L, true);
  const m = new THREE.Mesh(grid, a.mat);
  m.customDepthMaterial = b.mat;
  m.castShadow = true; m.receiveShadow = true;
  m.frustumCulled = false; // per-level bounds handled manually
  scene.add(m);
  levels.push({ mesh: m, u: a.u, ud: b.u });
}
function updateTerrain(camPos, alt, shadowHalf) {
  const s0 = Math.pow(2, Math.round(Math.log2(THREE.MathUtils.clamp(alt * 0.08, 0.0004, 1.0))));
  let prevC = null, prevHalf = 0;
  for (let L = 0; L < NL; L++) {
    const s = s0 * Math.pow(2, L), half = s * N / 2;
    const lv = levels[L];
    const visible = L === 0 || prevHalf < 14000;
    lv.mesh.visible = visible;
    if (!visible) continue;
    const cx = Math.round(camPos.x / (2 * s)) * 2 * s, cz = Math.round(camPos.z / (2 * s)) * 2 * s;
    for (const u of [lv.u, lv.ud]) {
      u.uCenter.value.set(cx, cz); u.uSpacing.value = s;
      if (prevC) { u.uInnerCenter.value.copy(prevC); u.uInnerHalf.value = prevHalf; } else u.uInnerHalf.value = 0;
    }
    lv.mesh.position.set(cx, 0, cz);
    lv.mesh.castShadow = dbg.terrCast && (L === 0) ||  dbg.terrCast && (prevHalf - s) < shadowHalf * 3;
    prevC = new THREE.Vector2(cx, cz); prevHalf = half;
  }
}

// ---------- sky: stars + Earth ----------
{
  const n = 4000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    pos.set([r * Math.cos(t) * 90000, u * 90000, r * Math.sin(t) * 90000], i * 3);
    const b = Math.pow(Math.random(), 3) * 0.9 + 0.1, w = Math.random();
    col.set([b * (0.85 + 0.15 * w), b * 0.9, b * (1.05 - 0.15 * w)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  var stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false, toneMapped: false }));
  stars.frustumCulled = false; stars.renderOrder = -2;
  scene.add(stars);
}
const earthDir = new THREE.Vector3(-0.35, 0.86, 0.36).normalize();
const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.ShaderMaterial({
  uniforms: { uSun: { value: sunDir } },
  vertexShader: `varying vec3 vN; varying vec3 vP; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vP = position; vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vP; varying vec3 vW;
  float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
  float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fb(vec3 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*n3(p); p*=2.03; a*=.5; } return s; }
  void main(){
    vec3 p = normalize(vP);
    float land = smoothstep(0.52, 0.56, fb(p*2.2 + 3.1));
    float cloud = smoothstep(0.5, 0.75, fb(p*3.5 + vec3(9.0, 1.0, 4.0)));
    float ice = smoothstep(0.82, 0.9, abs(p.y));
    vec3 c = mix(vec3(0.03,0.12,0.38), mix(vec3(0.18,0.32,0.12), vec3(0.45,0.38,0.24), n3(p*6.)), land);
    c = mix(c, vec3(0.95), max(cloud, ice));
    float l = max(dot(vN, uSun), 0.0);
    float rim = pow(1.0 - abs(dot(vN, normalize(cameraPosition - vW))), 3.0);
    gl_FragColor = vec4(c * l * 1.4 + vec3(0.3,0.5,1.0) * rim * l * 0.6, 1.0);
  }`,
}));
earth.renderOrder = -1; earth.frustumCulled = false;
scene.add(earth);

// ---------- rocks (instanced, multi-scale, regenerated around camera) ----------
function rockGeo(detail, seed) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const lobes = [];
  for (let i = 0; i < 6; i++) lobes.push(new THREE.Vector3(u01(hsh(seed + i * 3)) - 0.5, u01(hsh(seed + i * 3 + 1)) - 0.5, u01(hsh(seed + i * 3 + 2)) - 0.5).normalize());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    lobes.forEach((l, k) => { r += (k % 2 ? -0.12 : 0.16) * Math.max(0, v.dot(l)) ** 3; });
    const q = Math.round(v.x * 40) * 73856093 ^ Math.round(v.y * 40) * 19349663 ^ Math.round(v.z * 40) * 83492791;
    r *= 0.94 + 0.12 * u01(hsh(q + seed));
    p.setXYZ(i, v.x * r, v.y * r * 0.72, v.z * r);
  }
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const m = mergeVertices(g); // smooth across faces instead of flat 320-facet gems
  m.computeVertexNormals();
  return m;
}
const rockMat = new THREE.MeshStandardMaterial({ color: 0x8c8882, roughness: 0.93, metalness: 0 });
patchStatic(rockMat, true);
{ // pitted, chipped surface from a procedural bump in the rock's own space, so it scales with each rock
  const prev = rockMat.onBeforeCompile;
  rockMat.onBeforeCompile = (sh) => {
    prev(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying float vRS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRP = position;\n #ifdef USE_INSTANCING\n vRS = length(instanceMatrix[0].xyz);\n #else\n vRS = 1.0;\n #endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vRP; varying float vRS;
float rh3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float rn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rh3(i), rh3(i + vec3(1,0,0)), f.x), mix(rh3(i + vec3(0,1,0)), rh3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(rh3(i + vec3(0,0,1)), rh3(i + vec3(1,0,1)), f.x), mix(rh3(i + vec3(0,1,1)), rh3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float rockH(vec3 p){ return rn3(p * 3.0) * 0.5 + abs(rn3(p * 7.0) - 0.5) * 0.35 + rn3(p * 17.0) * 0.12 + rn3(p * 41.0) * 0.05; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float h = rockH(vRP) * vRS * 0.09;
  vec2 dH = vec2(dFdx(h), dFdy(h));
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  if (abs(det) > 1e-30) normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2)); }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 0.86 + 0.28 * rn3(vRP * 5.0 + 3.0);');
  };
  rockMat.customProgramCacheKey = () => 'rock-bumped';
}

const ROCKS = [
  { cell: 0.004, s0: 0.0003, s1: 0.0014, R: 0.09, p: 0.22, det: 2 },
  { cell: 0.02, s0: 0.0015, s1: 0.007, R: 0.45, p: 0.26, det: 2 },
  { cell: 0.11, s0: 0.006, s1: 0.035, R: 2.4, p: 0.28, det: 2 },
  { cell: 0.7, s0: 0.03, s1: 0.22, R: 14, p: 0.22, det: 2 },
  { cell: 4.5, s0: 0.15, s1: 1.4, R: 80, p: 0.14, det: 3 },
].map((c, i) => {
  const max = Math.ceil((2 * c.R / c.cell) ** 2 * c.p * 1.3) + 10;
  const m = new THREE.InstancedMesh(rockGeo(c.det, 999 + i * 101), rockMat, max);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
  scene.add(m);
  return { ...c, mesh: m, max, key: '' };
});
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _h = [0, 0, 0];
function updateRocks(cam, alt) {
  for (const [ci, c] of ROCKS.entries()) {
    const show = alt < c.R * 0.5;
    c.mesh.visible = show;
    if (!show) continue;
    const step = c.R * 0.25;
    const kx = Math.round(cam.x / step), kz = Math.round(cam.z / step);
    const key = kx + ',' + kz;
    if (key === c.key) continue;
    c.key = key;
    const ox = kx * step, oz = kz * step;
    const n0x = Math.floor((ox - c.R) / c.cell), n1x = Math.floor((ox + c.R) / c.cell);
    const n0z = Math.floor((oz - c.R) / c.cell), n1z = Math.floor((oz + c.R) / c.cell);
    let n = 0;
    for (let ix = n0x; ix <= n1x && n < c.max; ix++) for (let iz = n0z; iz <= n1z && n < c.max; iz++) {
      const hh = hsh((Math.imul(ix, 0x9e3779b1) ^ Math.imul(iz, 0x85ebca77) ^ (ci * 0x27d4eb2f)) >>> 0);
      if (u01(hh) > c.p) continue;
      const x = (ix + u01(hsh(hh + 1))) * c.cell, z = (iz + u01(hsh(hh + 2))) * c.cell;
      const dx = x - ox, dz = z - oz;
      if (dx * dx + dz * dz > c.R * c.R) continue;
      const rr = u01(hsh(hh + 3));
      const sz = c.s0 + (c.s1 - c.s0) * rr * rr * rr;
      const dl = Math.hypot(x, z);
      if (ci >= 2 && dl < LM_PAD + 0.4) continue;
      if (Math.hypot(x - LAUNCH.x, z - LAUNCH.z) < 52) continue; // the launch pad apron is swept clean
      if (ci >= 2 && x < -40 && z > -100 && base && base.clear(x, z)) continue; // base pads, buildings and roads // keep the LM base clear of big stones
      if (ci >= 3 && Math.hypot(x - CM_POS[0], z - CM_POS[1]) < 2.6) continue;
      heightCPU(x, z, _h);
      _p.set(x, _h[0] - sz * 0.28, z);
      _e.set((u01(hsh(hh + 4)) - 0.5) * 0.8, u01(hsh(hh + 5)) * 6.283, (u01(hsh(hh + 6)) - 0.5) * 0.8);
      _q.setFromEuler(_e);
      _s.set(sz * (0.8 + 0.4 * u01(hsh(hh + 7))), sz * (0.6 + 0.5 * u01(hsh(hh + 8))), sz * (0.8 + 0.4 * u01(hsh(hh + 9))));
      _m4.compose(_p, _q, _s);
      c.mesh.setMatrixAt(n++, _m4);
    }
    c.mesh.count = n;
    c.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- ground helper ----------
function groundAt(x, z) { return heightCPU(x, z, _h)[0]; }
function maxGround(x, z, r, n = 12) {
  let m = -1e9;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; m = Math.max(m, groundAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); }
  return Math.max(m, groundAt(x, z));
}

// ---------- flag ----------
function makeFlag() {
  const cv = document.createElement('canvas'); cv.width = 760; cv.height = 400;
  const g = cv.getContext('2d');
  for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#fff' : '#b22234'; g.fillRect(0, i * 400 / 13, 760, 400 / 13 + 1); }
  g.fillStyle = '#3c3b6e'; g.fillRect(0, 0, 304, 400 * 7 / 13);
  g.fillStyle = '#fff';
  for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) {
    const x = 25 + c * 50.6 + (r % 2 ? 25.3 : 0), y = 18 + r * 21.5;
    g.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? 3.4 : 8.5; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill();
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const grp = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 0.9, roughness: 0.3 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 2.4, 16), metal); pole.position.y = 1.0;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.55, 12), metal); bar.rotation.z = Math.PI / 2; bar.position.set(0.77, 2.15, 0);
  const fg = new THREE.PlaneGeometry(1.52, 0.8, 30, 8);
  const fp = fg.attributes.position;
  for (let i = 0; i < fp.count; i++) { const x = fp.getX(i) + 0.76, y = fp.getY(i); fp.setZ(i, Math.sin(x * 7.0) * 0.035 * x + Math.sin(y * 9 + x * 3) * 0.012 * x); }
  fg.translate(0.78, 0, 0); fg.computeVertexNormals();
  const cloth = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide }));
  cloth.position.y = 1.74;
  grp.add(pole, bar, cloth);
  grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; useLunarEnv(o.material, 1); } });
  return grp;
}

// ---------- Command Module exterior (modeled around the interior scan) ----------
function makeCMShell() {
  const pts = [
    [0, 0], [0.5, 0.025], [1.0, 0.1], [1.45, 0.22], [1.78, 0.34], [1.9, 0.4], [1.955, 0.47], [1.95, 0.54], [1.92, 0.58],
  ];
  const tanA = Math.tan(THREE.MathUtils.degToRad(32.5));
  const yTop = 0.58 + (1.92 - 0.5) / tanA;
  for (let i = 1; i <= 10; i++) { const t = i / 10; pts.push([1.92 - (1.92 - 0.5) * t, 0.58 + (yTop - 0.58) * t]); }
  pts.push([0.46, yTop + 0.06], [0.42, yTop + 0.12], [0.42, yTop + 0.3], [0.36, yTop + 0.34], [0.0, yTop + 0.34]);
  const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), 96);
  // procedural scorched-metal texture: mottled re-entry char, darker toward the heat shield
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const c = cv.getContext('2d');
  const img = c.createImageData(1024, 512);
  const vn = (x, y, sd) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const W = (i, j) => u01(hsh(((((ix + i) % 64 + 64) % 64) * 7919 + (iy + j) * 104729 + sd) >>> 0));
    return (W(0, 0) * (1 - ux) + W(1, 0) * ux) * (1 - uy) + (W(0, 1) * (1 - ux) + W(1, 1) * ux) * uy; };
  for (let y = 0; y < 512; y++) for (let x = 0; x < 1024; x++) {
    let n = 0, a = 0.5, f = 1;
    for (let o = 0; o < 5; o++) { n += a * vn(x / 1024 * 8 * f, y / 512 * 4 * f * 1.6, o * 31); a *= 0.5; f *= 2; }
    const streak = vn(x / 1024 * 160, y / 512 * 3, 99);
    const t = y / 512; // 0 = apex, 1 = base
    const char = Math.min(1, Math.max(0, (n - 0.35) * 2.2 + t * 0.9 - 0.25 + (streak - 0.5) * 0.5));
    const base = [176, 150, 112], burnt = [44, 34, 28];
    const k = (x * 4 + y * 4096) | 0, i = (y * 1024 + x) * 4;
    for (let ch = 0; ch < 3; ch++) img.data[i + ch] = base[ch] * (1 - char) + burnt[ch] * char + (streak - 0.5) * 18;
    img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  c.strokeStyle = 'rgba(20,14,10,0.18)'; c.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) { c.beginPath(); c.moveTo(i * 1024 / 12, 0); c.lineTo(i * 1024 / 12, 380); c.stroke(); }
  for (let j = 0; j < 3; j++) { c.beginPath(); c.moveTo(0, 90 + j * 110); c.lineTo(1024, 90 + j * 110); c.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = 8;
  // LatheGeometry v runs bottom->top; flip so streaks run from apex down
  tex.repeat.set(1, -1); tex.offset.set(0, 1);
  const mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.65, roughness: 0.5, side: THREE.DoubleSide });
  const shell = new THREE.Mesh(g, mat);
  const grp = new THREE.Group(); grp.add(shell);
  // windows, hatch, RCS thrusters
  const glass = new THREE.MeshStandardMaterial({ color: 0x0a0d12, metalness: 0.9, roughness: 0.08 });
  const rimM = new THREE.MeshStandardMaterial({ color: 0x9a9080, metalness: 0.8, roughness: 0.35 });
  const onCone = (y, ang, obj, out = 0.012) => {
    const rad = 1.92 - (y - 0.58) * tanA;
    obj.position.set(Math.cos(ang) * (rad + out), y, Math.sin(ang) * (rad + out));
    obj.lookAt(Math.cos(ang) * (rad + 5), y + 5 * tanA, Math.sin(ang) * (rad + 5));
    grp.add(obj);
  };
  const winAngles = [-1.2, -0.42, 0.42, 1.2]; // the centre window is part of the hatch
  winAngles.forEach((a, i) => {
    const sq = i === 1 || i === 2;
    const geo = sq ? new THREE.BoxGeometry(0.26, 0.22, 0.02) : new THREE.CylinderGeometry(0.11, 0.11, 0.02, 32).rotateX(Math.PI / 2);
    onCone(sq ? 1.9 : 1.35, a, new THREE.Mesh(geo, glass));
    const ring = sq ? new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.012), rimM) : new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 8, 32), rimM);
    onCone(sq ? 1.9 : 1.35, a, ring, 0.006);
  });
  const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.8, 0.02), new THREE.MeshStandardMaterial({ color: 0x5c4c3c, metalness: 0.5, roughness: 0.6 }));
  onCone(1.25, 0.0, hatch, 0.004);
  for (let k = 0; k < 4; k++) {
    const a = 0.785 + k * Math.PI / 2;
    const q = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.05), new THREE.MeshStandardMaterial({ color: 0x3a3632, metalness: 0.6, roughness: 0.5 }));
    onCone(2.3, a, q, 0.02);
  }
  grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; useLunarEnv(o.material, 1); } });
  // outer radius of the hull at height y (unscaled), read off the same lathe profile:
  // the heat-shield dish at the bottom, the 32.5 degree cone, then the docking tunnel
  const radiusAt = (y) => {
    if (y <= 0 || y >= pts[pts.length - 1][1]) return 0;
    for (let i = 1; i < pts.length; i++) {
      const [r0, y0] = pts[i - 1], [r1, y1] = pts[i];
      if (y <= y1) return y1 > y0 ? r0 + (r1 - r0) * (y - y0) / (y1 - y0) : Math.max(r0, r1);
    }
    return 0;
  };
  return { grp, shell, yTop, tanA, radiusAt, hatch };
}

// ---------- assets ----------
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const status = $('status');
const prog = {};
function showProgress() {
  const parts = Object.entries(prog).filter(([, v]) => v < 1).map(([k, v]) => `${k} ${Math.round(v * 100)}%`);
  status.textContent = parts.join(' · ');
}
function load(url, label) {
  prog[label] = 0;
  return new Promise((res, rej) => loader.load(url, (g) => { prog[label] = 1; showProgress(); res(g); },
    (e) => { if (e.total) { prog[label] = e.loaded / e.total; showProgress(); } }, rej));
}

function loadAny(urls, label) { return load(urls[0], label).catch((e) => urls.length > 1 ? loadAny(urls.slice(1), label) : Promise.reject(e)); }
const world = { lm: null, cm: null, cmShell: null, interior: null, flag: null, objs: [] };
const lmGroup = new THREE.Group(), cmGroup = new THREE.Group();
scene.add(lmGroup, cmGroup);

const cmGround = maxGround(CM_POS[0], CM_POS[1], 1.9, 16);
const cmShellObj = makeCMShell();
cmGroup.add(cmShellObj.grp);
cmGroup.position.set(CM_POS[0], cmGround - 0.08, CM_POS[1]);
cmGroup.rotation.y = 0.9;
world.objs.push({ o: cmGroup, y: cmGroup.position.y });

const flag = makeFlag();
{
  const fx = Math.cos(LADDER + 0.6) * 9.6, fz = Math.sin(LADDER + 0.6) * 9.6;
  flag.position.set(fx, groundAt(fx, fz) - 0.2, fz);
  flag.rotation.y = -LADDER + 0.3;
  scene.add(flag); world.objs.push({ o: flag, y: flag.position.y });
}


// ---------- hardware left on the surface ----------
// Built procedurally to real dimensions from Apollo 11 photos and the EASEP / SWC / TV camera specs.
function makeSurfaceHardware() {
  const grp = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a446, metalness: 1, roughness: 0.32 });
  const foilDark = new THREE.MeshStandardMaterial({ color: 0x2a2622, metalness: 0.6, roughness: 0.45 });
  const alu = new THREE.MeshStandardMaterial({ color: 0xc9c9c6, metalness: 0.9, roughness: 0.35 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, metalness: 0.1, roughness: 0.7 });
  const cellMat = (() => { // solar cells: dark blue grid
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const c = cv.getContext('2d');
    c.fillStyle = '#10182c'; c.fillRect(0, 0, 256, 128); c.strokeStyle = '#3b4a6a'; c.lineWidth = 1;
    for (let x = 0; x <= 256; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 128); c.stroke(); }
    for (let y = 0; y <= 128; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(256, y); c.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map: t, metalness: 0.7, roughness: 0.25 });
  })();
  const at = (r, a, rotY = 0) => { const o = new THREE.Group(); const x = Math.cos(a) * r, z = Math.sin(a) * r; o.position.set(x, maxGround(x, z, 0.4, 8) - 0.01, z); o.rotation.y = rotY; return o; };
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const rod = (len, r, m) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m);
  const placed = [];

  // Passive Seismic Experiment: gold-foil-skirted body ~0.6 m, two solar wings ~2.3 m tip to tip
  {
    const o = at(15.5, LADDER - 0.75, 0.4);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.42, 8), gold); body.position.y = 0.21;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.14, 8), foilDark); top.position.y = 0.49;
    const ant = rod(0.35, 0.008, alu); ant.position.set(0.05, 0.7, 0);
    o.add(body, top, ant);
    for (const s of [-1, 1]) {
      const w = box(0.95, 0.012, 0.55, cellMat); w.position.set(s * 0.72, 0.42, 0); w.rotation.z = s * 0.12; o.add(w);
      const arm = rod(0.3, 0.012, alu); arm.rotation.z = Math.PI / 2; arm.position.set(s * 0.26, 0.42, 0); o.add(arm);
    }
    placed.push(o);
  }
  // Laser Ranging Retroreflector: 46 x 46 cm array of 100 fused-silica corner cubes, tilted to Earth
  {
    const o = at(12, LADDER - 0.9, -0.5);
    const base = box(0.62, 0.06, 0.4, white); base.position.y = 0.03;
    const panel = new THREE.Group(); panel.position.set(0, 0.22, 0); panel.rotation.x = -0.65;
    panel.add(box(0.46, 0.04, 0.46, alu));
    const cube = new THREE.MeshStandardMaterial({ color: 0x222833, metalness: 1, roughness: 0.05 });
    const cg = new THREE.CylinderGeometry(0.018, 0.018, 0.012, 12);
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) { const m = new THREE.Mesh(cg, cube); m.position.set(-0.2 + i * 0.0445, 0.026, -0.2 + j * 0.0445); panel.add(m); }
    const leg = rod(0.26, 0.01, alu); leg.position.set(0, 0.12, 0.12); leg.rotation.x = 0.5;
    o.add(base, panel, leg);
    placed.push(o);
  }
  // Solar Wind Composition experiment: aluminium foil 30 x 140 cm on a telescoping pole, facing the sun
  {
    const o = at(7.5, LADDER + 0.3, Math.atan2(sunDir.x, sunDir.z));
    const pole = rod(1.65, 0.012, alu); pole.position.y = 0.82;
    const foil = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 1.4, 1, 12), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.18, side: THREE.DoubleSide }));
    const fp = foil.geometry.attributes.position; for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin(fp.getY(i) * 6) * 0.012);
    foil.geometry.computeVertexNormals(); foil.position.set(0, 0.9, 0.02);
    const xbar = rod(0.32, 0.008, alu); xbar.rotation.z = Math.PI / 2; xbar.position.y = 1.6;
    o.add(pole, foil, xbar);
    placed.push(o);
  }
  // Westinghouse lunar TV camera on its tripod, cable back to the LM's equipment bay
  let tvPos;
  {
    const o = at(18, LADDER + 1.6, -(LADDER + 1.6) - Math.PI / 2);
    for (let k = 0; k < 3; k++) { // legs from a 0.55 m footprint up to the camera mount
      const a = k * Math.PI * 2 / 3;
      const foot = new THREE.Vector3(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55), top = new THREE.Vector3(Math.cos(a) * 0.04, 1.12, Math.sin(a) * 0.04);
      const dir = top.clone().sub(foot), leg = rod(dir.length(), 0.011, alu);
      leg.position.copy(foot).addScaledVector(dir, 0.5);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      o.add(leg);
    }
    const mount = rod(0.1, 0.03, alu); mount.position.y = 1.14; o.add(mount);
    const cam = box(0.27, 0.17, 0.43, foilDark); cam.position.y = 1.22;
    const lens = rod(0.12, 0.045, new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.4, roughness: 0.3 })); lens.rotation.x = Math.PI / 2; lens.position.set(0, 1.22, -0.27);
    const hood = box(0.29, 0.03, 0.46, gold); hood.position.y = 1.32;
    o.add(cam, lens, hood);
    placed.push(o); tvPos = o.position.clone();
  }
  // the TV cable: a flat curve lying on the regolith from the tripod to the descent stage
  {
    const a0 = new THREE.Vector2(tvPos.x, tvPos.z), a1 = new THREE.Vector2(Math.cos(LADDER + 1.2) * 2.6 * LM_S, Math.sin(LADDER + 1.2) * 2.6 * LM_S);
    const pts = [];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120, x = a0.x + (a1.x - a0.x) * t + Math.sin(t * 9.0) * 0.35 * Math.sin(t * Math.PI), z = a0.y + (a1.y - a0.y) * t + Math.cos(t * 7.0) * 0.3 * Math.sin(t * Math.PI);
      pts.push(new THREE.Vector3(x, groundAt(x, z) + 0.006, z));
    }
    const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 400, 0.0045, 6), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 }));
    cable.receiveShadow = true; grp.add(cable);
  }
  for (const o of placed) grp.add(o);
  grp.traverse((o) => { if (o.isMesh) { if (!o.receiveShadow) o.castShadow = true; o.receiveShadow = true; useLunarEnv(o.material, 1); o.layers.enable(2); } });
  return { grp, placed };
}
const hardware = makeSurfaceHardware();
scene.add(hardware.grp);
for (const o of hardware.placed) world.objs.push({ o, y: o.position.y });
const launch = makeLaunchSite({ groundAt, useLunarEnv });
{ // ~90 small parts -> one mesh per material (the tower lattice is already one instanced mesh)
  const merged = mergeByMaterial(launch.grp);
  merged.position.copy(launch.grp.position);
  merged.traverse((o) => { if (o.isMesh) { o.castShadow = o.material.roughness < 0.9; o.receiveShadow = true; } });
  launch.grp = merged;
}
scene.add(launch.grp);
world.objs.push({ o: launch.grp, y: launch.grp.position.y });
const base = makeLunarBase({ groundAt, maxGround, useLunarEnv, sunDir, earthDir });
{ // a few hundred parts -> one mesh per material
  const merged = mergeByMaterial(base.grp);
  merged.traverse((o) => { if (o.isMesh) { o.castShadow = !base.noCast.has(o.material); o.receiveShadow = true; o.frustumCulled = true; } });
  base.grp = merged;
}
scene.add(base.grp);
world.objs.push({ o: base.grp, y: 0 });

// Landing-probe rods: 1.7 m sensing probes hung under three footpads (not the ladder leg);
// they bent and folded back when Eagle touched down.
function addFootpadProbes(lm, baseY) {
  const box = new THREE.Box3().setFromObject(lm), minY = box.min.y;
  const pads = [[], [], [], []];
  const v = new THREE.Vector3();
  lm.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      if (v.y > minY + 0.25 * LM_S || Math.hypot(v.x, v.z) < 2.5 * LM_S) continue;
      const q = ((Math.round(Math.atan2(v.z, v.x) / (Math.PI / 2)) % 4) + 4) % 4;
      pads[q].push(v.clone());
    }
  });
  const mat = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, metalness: 0.8, roughness: 0.4 });
  const out = new THREE.Group();
  pads.forEach((list, q) => {
    if (!list.length) return;
    const c = list.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / list.length);
    const ang = Math.atan2(c.z, c.x);
    if (Math.abs(Math.atan2(Math.sin(ang - LADDER), Math.cos(ang - LADDER))) < 0.5) return; // ladder leg had none
    const rr = Math.hypot(c.x, c.z);
    const pts = [];
    for (let i = 0; i <= 16; i++) { // drops under the pad, kinks, and lies back along the ground
      const t = i / 16, out2 = rr + 0.25 + t * 1.2, side = Math.sin(t * 3) * 0.12;
      const x = Math.cos(ang) * out2 - Math.sin(ang) * side, z = Math.sin(ang) * out2 + Math.cos(ang) * side;
      const gy = groundAt(x, z) + 0.014 - baseY; // lie on the regolith, in the LM's local frame
      const y = i === 0 ? minY + 0.12 : Math.max(gy, minY + 0.12 - t * 1.2);
      pts.push(new THREE.Vector3(x, y, z));
    }
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.016, 6), mat);
    m.castShadow = true; m.receiveShadow = true; m.layers.enable(2); out.add(m);
  });
  return out;
}

// Collapse a many-part model into one mesh per material. The NASA LM arrives as 134 meshes,
// which is 134 draw calls for every pass (camera, sun shadow, static shadow); merged it is 7.
// (The editor's Info panel counts draw calls for exactly this reason.)
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map(), keep = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry, a = g.attributes;
    const plain = !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material) && !g.morphAttributes.position && a.position
      && Object.keys(a).every((k) => k === 'position' || k === 'normal' || k === 'uv');
    if (!plain) { keep.push(o); return; }
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(o);
  });
  const out = new THREE.Group(); out.name = root.name || 'merged';
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const [mat, meshes] of groups) {
    let nv = 0, ni = 0;
    for (const o of meshes) { nv += o.geometry.attributes.position.count; ni += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let bv = 0, bi = 0;
    for (const o of meshes) {
      const g = o.geometry;
      if (!g.attributes.normal) g.computeVertexNormals();
      const P = g.attributes.position, Nn = g.attributes.normal, U = g.attributes.uv, n = P.count;
      m.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(m);
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos.set([v.x, v.y, v.z], (bv + i) * 3);
        v.fromBufferAttribute(Nn, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (bv + i) * 3);
        if (U) uv.set([U.getX(i), U.getY(i)], (bv + i) * 2);
      }
      if (g.index) { const I = g.index; for (let k = 0; k < I.count; k++) idx[bi + k] = I.getX(k) + bv; bi += I.count; }
      else { for (let k = 0; k < n; k++) idx[bi + k] = bv + k; bi += n; }
      if (m.determinant() < 0) for (let k = bi - (g.index ? g.index.count : n); k < bi; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
      bv += n;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat); mesh.name = mat.name;
    out.add(mesh);
  }
  for (const o of keep) { o.updateMatrixWorld(true); m.multiplyMatrices(inv, o.matrixWorld); o.removeFromParent(); m.decompose(o.position, o.quaternion, o.scale); out.add(o); }
  console.log('merged:', [...groups.values()].reduce((s, a) => s + a.length, 0), 'meshes ->', groups.size, '(+', keep.length, 'kept)');
  return out;
}

// ---------- LM surface dressing ----------
// The NASA model's materials are flat colours. Real descent-stage blankets are crinkled gold
// Kapton/Mylar: a mirror-ish metal full of creases. A procedural crease normal map (tiling) plus a
// metalness/roughness map read from each texture's own colours makes the gold reflect like foil
// while the painted decals (flag, UNITED STATES) stay paint.
const crinkleNormal = (() => {
  const S = 512, hgt = new Float32Array(S * S);
  const vn = (x, y, sd, P) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const W = (i, j) => u01(hsh(((((ix + i) % P) + P) % P) * 7919 + ((((iy + j) % P) + P) % P) * 104729 + sd));
    return (W(0, 0) * (1 - ux) + W(1, 0) * ux) * (1 - uy) + (W(0, 1) * (1 - ux) + W(1, 1) * ux) * uy; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let h = 0, a = 1, P = 6;
    for (let o = 0; o < 5; o++) { const n = vn(x / S * P, y / S * P, 77 + o * 13, P); h += a * (1 - Math.abs(n * 2 - 1)); a *= 0.55; P *= 2; } // ridged noise = creases
    hgt[y * S + x] = h;
  }
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
  const H = (xx, yy) => hgt[((yy + S) % S) * S + ((xx + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * 2.2, dy = (H(x, y + 1) - H(x, y - 1)) * 2.2;
    const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
})();
// Box-projected second UV set (about 0.8 m per tile) so a tiling map can run across faces whose
// own UVs all point at one palette swatch.
function addBoxUV1(geo) {
  if (geo.attributes.uv1) return;
  // per-triangle projection from the face's own normal (shared vertices take the last face's value,
  // which only shows as a seam along edges)
  const P = geo.attributes.position, I = geo.index, uv = new Float32Array(P.count * 2), k = 1 / 0.8;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const tri = I ? I.count / 3 : P.count / 3;
  for (let f = 0; f < tri; f++) {
    const i0 = I ? I.getX(f * 3) : f * 3, i1 = I ? I.getX(f * 3 + 1) : f * 3 + 1, i2 = I ? I.getX(f * 3 + 2) : f * 3 + 2;
    a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2);
    n.subVectors(c, b).cross(b.clone().sub(a)).normalize();
    const flat = Math.abs(n.y) > 0.75;
    const hl = Math.hypot(n.x, n.z) || 1, tx = -n.z / hl, tz = n.x / hl;
    for (const i of [i0, i1, i2]) {
      const x = P.getX(i) * k, y = P.getY(i) * k, z = P.getZ(i) * k;
      if (flat) uv.set([x, z], i * 2); else uv.set([x * tx + z * tz, y], i * 2);
    }
  }
  geo.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
}
function dressLMMaterial(mat, mesh) {
  if (!mat.isMeshStandardMaterial) return;
  const img = mat.map && mat.map.image;
  if (!img || !img.width) return;
  const palette = img.width < 128 || img.height < 32; // a strip of flat colour swatches
  if (palette && mesh && !mesh.geometry.attributes.uv1) { if (mesh.geometry.index) { const g0 = mesh.geometry; mesh.geometry = g0.toNonIndexed(); g0.dispose(); } addBoxUV1(mesh.geometry); } // unshared corners: each face keeps its own projection
  if (mat.userData.dressed) return;
  mat.userData.dressed = true;
  // read the texture's colours; gold pixels become metal, everything else stays paint
  const W = palette ? img.width : 256, H = palette ? img.height : Math.max(1, Math.round(256 * img.height / img.width));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'); c.drawImage(img, 0, 0, W, H);
  const d = c.getImageData(0, 0, W, H);
  let gold = 0;
  for (let i = 0; i < d.data.length; i += 4) {
    const r = d.data[i], g = d.data[i + 1], b = d.data[i + 2];
    const isGold = r > 120 && r > g * 1.15 && g > b * 1.5;
    if (isGold) gold++;
    d.data[i] = 0; d.data[i + 1] = isGold ? 95 : palette ? 120 : 200; d.data[i + 2] = isGold ? 255 : 0; d.data[i + 3] = 255; // G roughness, B metalness
  }
  if (palette ? gold === 0 : gold < W * H * 0.25) return; // no foil here
  c.putImageData(d, 0, 0);
  const mr = new THREE.CanvasTexture(cv);
  mr.flipY = mat.map.flipY; mr.channel = mat.map.channel; mr.wrapS = mat.map.wrapS; mr.wrapT = mat.map.wrapT;
  mr.repeat.copy(mat.map.repeat); mr.offset.copy(mat.map.offset); mr.colorSpace = THREE.NoColorSpace;
  if (palette) { mr.magFilter = THREE.NearestFilter; mr.minFilter = THREE.NearestFilter; mr.generateMipmaps = false; }
  mat.metalnessMap = mat.roughnessMap = mr; mat.metalness = 1; mat.roughness = 1;
  const nm = crinkleNormal.clone();
  if (palette) { nm.channel = 1; nm.repeat.set(1, 1); } else { nm.channel = mat.map.channel; nm.repeat.set(5, 5); }
  mat.normalMap = nm; mat.normalScale.set(0.55, 0.55);
  // creases belong to the foil: fade the normal map out where the metalness map says paint
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prevCompile) prevCompile.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', 'vec3 nPaint = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(nPaint, normal, 0.08 + 0.92 * metalnessFactor));');
  };
  mat.customProgramCacheKey = () => 'lmfoil';
  if (mat.specularColor) mat.specularColor.setScalar(1); // the model's specular boost was meant for paint
  mat.envMapIntensity = 1.15;
  mat.needsUpdate = true;
  console.log('LM foil dressed:', mat.name);
}

let lmTop = 5.01 * LM_S;
loadAny(['/_blob/d5ffdfbdf2cc6dfdef112e75ebe1b540', 'lm.glb'], 'Lunar Module').then((g) => {
  const lm = mergeByMaterial(g.scene);
  lm.scale.setScalar(LM_S); // real size: 7.04 m tall
  lm.updateMatrixWorld(true);
  lm.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.layers.enable(2); if (o.material) { o.material.side = THREE.DoubleSide; useLunarEnv(o.material, 0.9); dressLMMaterial(o.material, o); } } });
  const box = new THREE.Box3().setFromObject(lm);
  lmTop = box.max.y - box.min.y;
  let gsum = 0, gn = 0;
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; gsum += groundAt(Math.cos(a) * 3.0 * LM_S, Math.sin(a) * 3.0 * LM_S); gn++; }
  lmGroup.add(lm);
  lmGroup.position.y = gsum / gn - box.min.y - 0.04;
  lm.updateMatrixWorld(true);
  lmGroup.add(addFootpadProbes(lm, lmGroup.position.y));
  world.objs.push({ o: lmGroup, y: lmGroup.position.y });
  world.lm = lm;
  renderStatic();
}).catch((e) => { status.textContent = 'Could not load the Lunar Module: ' + e.message; });

let cmInside = null; // {center, radius, yMin, yMax}
const HATCH_TURN = +(new URLSearchParams(location.search).get('turn') ?? Math.PI / 2);
loadAny(['/_blob/6ace951d0d013335df975a0bbf47dd67', 'cm_interior.glb'], 'Capsule interior').then((g) => {
  const it = g.scene;
  it.scale.setScalar(0.01); // the Smithsonian scan is in centimetres (its 81 cm docking tunnel checks out)
  it.traverse((o) => { if (o.isMesh) { o.material.side = THREE.DoubleSide; o.castShadow = false; o.receiveShadow = false; } });
  it.updateMatrixWorld(true);
  // Sample the scan once. The capsule's true axis runs through the docking tunnel at the top;
  // the bounding-box centre sits ~30 cm off it (the hatch and couch side bulge out), which is
  // what used to force the outer shell up to 1.5x real size.
  const pts = [], v = new THREE.Vector3();
  let yMin = Infinity, yMax = -Infinity;
  it.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 11) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pts.push(v.x, v.y, v.z); yMin = Math.min(yMin, v.y); yMax = Math.max(yMax, v.y); }
  });
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i += 3) if (pts[i + 1] > yMax - 0.22) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); z0 = Math.min(z0, pts[i + 2]); z1 = Math.max(z1, pts[i + 2]); }
  const ax = (x0 + x1) / 2, az = (z0 + z1) / 2;
  // Find the floor height and the smallest hull scale that still encloses the scan (2 cm clearance).
  // A point (r, h) is inside the hull scaled by s when r < s * radiusAt(h / s).
  const R = cmShellObj.radiusAt, N = pts.length / 3;
  const rad = new Float32Array(N), hgt = new Float32Array(N);
  for (let i = 0; i < N; i++) { rad[i] = Math.hypot(pts[i * 3] - ax, pts[i * 3 + 2] - az) + 0.02; hgt[i] = pts[i * 3 + 1] - yMin; }
  const fits = (s, off) => { for (let i = 0; i < N; i++) if (rad[i] >= s * R((hgt[i] + off) / s)) return false; return true; };
  let best = { s: 1.6, off: 0.36 };
  for (let off = 0.04; off <= 0.5; off += 0.02) {
    if (fits(1, off)) { best = { s: 1, off }; break; }
    let lo = 1, hi = best.s;
    if (!fits(hi, off)) continue;
    for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (fits(m, off)) hi = m; else lo = m; }
    if (hi < best.s) best = { s: hi, off };
  }
  it.position.set(-ax, -yMin + best.off, -az);
  cmShellObj.grp.scale.setScalar(best.s);
  it.updateMatrixWorld(true);
  // turn the scan so its side hatch lines up with the hatch on the outer hull (+X)
  const pivot = new THREE.Group(); pivot.rotation.y = HATCH_TURN; pivot.add(it);
  pivot.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(pivot);
  cmGroup.add(pivot);
  world.interior = pivot;
  cmInside = { yMin: b2.min.y, yMax: b2.max.y, scale: best.s };
  console.log('cm fit: hull scale', best.s.toFixed(3), 'floor', best.off.toFixed(2));
  renderStatic();
  // ?place=cmin (or any Places id) opens straight at that spot once the capsule is in
  const startAt = new URLSearchParams(location.search).get('place');
  if (startAt) goTo(startAt, true);
}).catch((e) => { status.textContent = 'Could not load the capsule interior: ' + e.message; });

// The real outer hull of Columbia (Smithsonian "apollo_exterior" scan, CC0, in centimetres).
// It replaces the modelled cone; a slightly smaller modelled dish fills the unscanned centre of the aft heat shield.
const EXT_TURN = +(new URLSearchParams(location.search).get('extturn') ?? Math.PI / 2); // turns the scan's hatch to +X
loadAny(['/_blob/2e2cb42b47f62a06337f781f89e216d5', 'cm_exterior.glb'], 'Capsule hull').then((g) => {
  const ex = g.scene;
  ex.scale.setScalar(0.01);
  ex.traverse((o) => { if (o.isMesh) { o.material.side = THREE.DoubleSide; o.castShadow = true; o.receiveShadow = true; useLunarEnv(o.material, 0.9); o.layers.enable(2); } });
  ex.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(ex), c = b.getCenter(new THREE.Vector3());
  ex.position.set(-c.x, -0.01 - b.min.y, -c.z); // the scan includes most of the aft heat shield: its lowest point sits at the dish bottom
  const turn = new THREE.Group(); turn.rotation.y = EXT_TURN; turn.add(ex);
  for (const ch of cmShellObj.grp.children) ch.visible = false;
  const dishPts = [[0, 0], [0.5, 0.025], [1.0, 0.1], [1.45, 0.22], [1.78, 0.34], [1.9, 0.4], [1.955, 0.47], [1.95, 0.5]].map((p) => new THREE.Vector2(p[0], p[1]));
  const dish = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 96), new THREE.MeshStandardMaterial({ color: 0x3a2e24, metalness: 0.4, roughness: 0.75 }));
  dish.castShadow = dish.receiveShadow = true; dish.layers.enable(2); useLunarEnv(dish.material, 0.8);
  dish.scale.setScalar(0.97); dish.position.y = 0.012;
  cmShellObj.grp.add(turn, dish);
  world.exterior = turn;
  renderStatic();
}).catch((e) => { console.warn('hull scan', e); });

// The real crew hatch (Smithsonian scan, CC0): replaces the painted stand-in panel on the hull.
// It sits in the cone wall with its outer face flush with the heat shield, so from inside it
// closes the opening in the interior scan as well.
const HATCH_FLIP = !new URLSearchParams(location.search).has('hatchflip'); // inner face (gearbox) toward the cabin
loadAny(['/_blob/6c19e61101d414feb4056fa515f25465', 'hatch.glb'], 'Crew hatch').then((g) => {
  const h = g.scene;
  h.traverse((o) => { if (o.isMesh) { o.material.side = THREE.DoubleSide; o.castShadow = true; o.receiveShadow = true; useLunarEnv(o.material, 0.8); o.layers.enable(2); } });
  const box = new THREE.Box3().setFromObject(h), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const inner = new THREE.Group(); inner.add(h); h.position.sub(c); // centre it; the scan is tall in Y and thin in Z
  if (HATCH_FLIP) inner.rotation.y = Math.PI;
  const holder = new THREE.Group(); holder.add(inner);
  // The scanned hull's hatch opening (measured by ray casts on cm_exterior.glb): centred at y 1.555 m,
  // cone radius 1.338 m there, straight out along +X. Put the hatch's outer face flush with that skin.
  const q = new URLSearchParams(location.search);
  const y = +(q.get('hy') ?? 1.555), ang = 0, tanA = cmShellObj.tanA, depth = sz.z * 0.5;
  const R = +(q.get('hr') ?? 1.338);
  const nrm = new THREE.Vector3(Math.cos(ang), tanA, Math.sin(ang)).normalize(); // outward normal of the cone wall
  holder.position.set(Math.cos(ang) * R, y, Math.sin(ang) * R).addScaledVector(nrm, -depth + +(q.get('hp') ?? 0.03));
  holder.lookAt(holder.position.clone().add(nrm)); // local +Z points out of the capsule
  inner.rotation.z = +(q.get('hroll') ?? 0.01); holder.translateX(+(q.get('hx') ?? -0.03)); inner.scale.x = +(q.get('hsx') ?? 1.08);
  holder.scale.setScalar(cmShellObj.grp.scale.x);
  holder.position.multiplyScalar(cmShellObj.grp.scale.x);
  cmGroup.add(holder);
  cmShellObj.hatch.visible = false;
  world.hatch = holder;
  renderStatic();
}).catch((e) => { console.warn('hatch', e); });
cmShellObj.grp.traverse((o) => o.layers.enable(2));
flag.traverse((o) => o.layers.enable(2));

function renderStatic() {
  scene.updateMatrixWorld(true);
  const bg = scene.background; scene.background = null;
  renderer.setRenderTarget(ssRT);
  renderer.clear();
  renderer.render(scene, ssCam);
  renderer.setRenderTarget(null);
  scene.background = bg;
  ssMat.multiplyMatrices(ssCam.projectionMatrix, ssCam.matrixWorldInverse);
  shared.uSSOn.value = 1;
}

// is a point inside the CM shell (local cone test)?
const _v = new THREE.Vector3();
function insideCM(p) {
  _v.copy(p); cmGroup.worldToLocal(_v);
  const sc = cmShellObj.grp.scale.x;
  const y = _v.y / sc, r = Math.hypot(_v.x, _v.z) / sc;
  if (y < 0.05) return false;
  return r < cmShellObj.radiusAt(y) - 0.01;
}

// ---------- camera state & controls ----------
const cam = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, mul: 1 };
const keys = new Set();
const joy = { x: 0, y: 0, active: false, id: null, ox: 0, oy: 0 };
let vert = 0;
let flight = null;

const places = () => {
  const la = LADDER;
  const fpx = Math.cos(la) * (LADDER_BASE + 0.7), fpz = Math.sin(la) * (LADDER_BASE + 0.7); // hero bootprint
  const out = {
    ant: { p: [fpx + Math.cos(la) * 0.22 + 0.75, 0.0028, fpz + Math.sin(la) * 0.22 + 0.04], look: [0, 1.5, 0] },
    print: { p: [fpx + Math.cos(la) * 0.05, 0.05, fpz + Math.sin(la) * 0.05 + 0.18], look: [fpx, 0, fpz] },
    pad: { p: [Math.cos(la) * (LM_PAD + 0.7) + 0.35, 0.03, Math.sin(la) * (LM_PAD + 0.7) + 0.3], look: [Math.cos(la) * (LM_PAD + 0.7), 0.1, Math.sin(la) * (LM_PAD + 0.7)] },
    lmtop: { p: [1.2, lmTop + 1.4, 1.6], look: [0, lmTop * 0.6, 0] },
    flag: { p: [Math.cos(la + 0.6) * 9.6 + 0.4, 0.004, Math.sin(la + 0.6) * 9.6 + 0.6], look: [Math.cos(la + 0.6) * 9.6, 1.6, Math.sin(la + 0.6) * 9.6] },
    cmwin: null, cmin: null,
    high: { p: [60, 140, 90], look: [-6, 0, 4] },
    base: { p: [BASE.hub.x + 95, 3, BASE.hub.z - 70], look: [BASE.hub.x - 10, 14, BASE.hub.z + 10] },
    solar: { p: [BASE.solar.x + 45, 4, BASE.solar.z - 60], look: [BASE.solar.x, 12, BASE.solar.z] },
    pad2: { p: [BASE.pads[0].x + 70, 3, BASE.pads[0].z - 30], look: [BASE.pads[0].x, 22, BASE.pads[0].z] },
    starship: { p: [LAUNCH.x + 150, 2.5, LAUNCH.z + 70], look: [LAUNCH.x - 6, 75, LAUNCH.z] },
    towertop: { p: [LAUNCH.x - 24 + 26, launch.top + 175, LAUNCH.z + 34], look: [LAUNCH.x, launch.top + 128, LAUNCH.z], abs: true },
    lw: { p: [LW.x - LW.R * 0.95, 1.8, LW.z + 3], look: [LW.x + 2, 0.3, LW.z] },
    easep: { p: [Math.cos(la - 0.95) * 10.2, 0.9, Math.sin(la - 0.95) * 10.2], look: [Math.cos(la - 0.8) * 14.2, 0.1, Math.sin(la - 0.8) * 14.2] },
    tv: { p: [Math.cos(la + 1.5) * 15.3, 1.4, Math.sin(la + 1.5) * 15.3], look: [Math.cos(la + 1.6) * 18, 1.0, Math.sin(la + 1.6) * 18] },
  };
  const toW = (x, y, z) => cmGroup.localToWorld(new THREE.Vector3(x, y, z));
  const sc = cmShellObj.grp.scale.x;
  const w = toW(Math.cos(0) * 3.9 * sc, 1.5 * sc, Math.sin(0) * 3.9 * sc);
  out.cmwin = { p: [w.x, w.y, w.z], look: toW(0, 1.3 * sc, 0).toArray(), abs: true };
  const ci = toW(0, cmInside ? (cmInside.yMin + cmInside.yMax) * 0.45 : 1.2, 0);
  const cl = toW(1, cmInside ? (cmInside.yMin + cmInside.yMax) * 0.42 : 1.1, 0);
  out.cmin = { p: ci.toArray(), look: cl.toArray(), abs: true };
  return out;
};
function setLook(from, to) {
  const d = new THREE.Vector3().subVectors(to, from).normalize();
  return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) };
}
function placeVec(pl) {
  const p = new THREE.Vector3(...pl.p);
  if (!pl.abs) p.y += groundAt(p.x, p.z);
  const l = new THREE.Vector3(...pl.look);
  if (!pl.abs) l.y += Math.max(groundAt(l.x, l.z), pl.look[1] > 0.5 ? 0 : -1e9);
  return { p, l };
}
function goTo(name, instant) {
  const pl = places()[name]; if (!pl) return;
  const { p, l } = placeVec(pl);
  const lk = setLook(p, l);
  if (instant) { cam.pos.copy(p); cam.yaw = lk.yaw; cam.pitch = lk.pitch; return; }
  flight = { t: 0, dur: 2.8, from: cam.pos.clone(), to: p, y0: cam.yaw, p0: cam.pitch, y1: lk.yaw, p1: lk.pitch };
  let dy = flight.y1 - flight.y0; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; flight.y1 = flight.y0 + dy;
}

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
  keys.add(e.code);
  if (e.code === 'Equal' || e.code === 'NumpadAdd') setMul(cam.mul * 2);
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') setMul(cam.mul / 2);
  if (e.code === 'KeyH') $('help').hidden = !$('help').hidden;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); setMul(cam.mul * (e.deltaY < 0 ? 1.25 : 0.8)); }, { passive: false });
function setMul(m) { cam.mul = THREE.MathUtils.clamp(m, 1 / 64, 512); }

// look by dragging (mouse or touch on the right side / anywhere not on the joystick)
const looks = new Map();
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType !== 'mouse' && e.clientX < viewW * 0.42 && e.clientY > viewH * (viewW > viewH ? 0.2 : 0.35) && !joy.active) {
    joy.active = true; joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
    const j = $('joy'); j.style.left = e.clientX + 'px'; j.style.top = e.clientY + 'px'; j.hidden = false;
    $('knob').style.transform = 'translate(-50%,-50%)';
    return;
  }
  looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
  flight = null;
  $('help').hidden = true;
});
canvas.addEventListener('pointermove', (e) => {
  if (joy.active && e.pointerId === joy.id) {
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
    const l = Math.hypot(dx, dy), R = 56;
    if (l > R) { dx *= R / l; dy *= R / l; }
    joy.x = dx / R; joy.y = dy / R;
    $('knob').style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    flight = null;
    return;
  }
  const L = looks.get(e.pointerId); if (!L) return;
  const k = e.pointerType === 'mouse' ? 0.0042 : 0.0055;
  cam.yaw -= (e.clientX - L.x) * k; cam.pitch -= (e.clientY - L.y) * k;
  cam.pitch = THREE.MathUtils.clamp(cam.pitch, -1.55, 1.55);
  L.x = e.clientX; L.y = e.clientY;
});
const endPtr = (e) => {
  if (joy.active && e.pointerId === joy.id) { joy.active = false; joy.x = joy.y = 0; $('joy').hidden = true; }
  looks.delete(e.pointerId);
};
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
for (const [id, v] of [['up', 1], ['down', -1]]) {
  const b = $(id);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); vert = v; flight = null; b.setPointerCapture(e.pointerId); });
  const off = () => { vert = 0; };
  b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
}
$('faster').onclick = () => setMul(cam.mul * 2);
$('slower').onclick = () => setMul(cam.mul / 2);
$('placesBtn').onclick = () => { const m = $('places'); m.hidden = !m.hidden; };
document.querySelectorAll('#places button').forEach((b) => b.onclick = () => { goTo(b.dataset.p); $('places').hidden = true; $('help').hidden = true; });
$('helpBtn').onclick = () => { $('help').hidden = !$('help').hidden; };
$('helpClose').onclick = () => { $('help').hidden = true; };
document.body.classList.toggle('touch', isTouch);

// ---------- HUD ----------
function fmtLen(m) {
  const a = Math.abs(m);
  if (a < 0.01) return (m * 1000).toFixed(1) + ' mm';
  if (a < 1) return (m * 100).toFixed(1) + ' cm';
  if (a < 1000) return m.toFixed(a < 10 ? 2 : 0) + ' m';
  return (m / 1000).toFixed(2) + ' km';
}
const ASTRO_EYE = 1.6;

// ---------- resize (rotation-safe) ----------
// Size from the canvas box itself: on Android, innerWidth/innerHeight can lag a rotation.
// Going full screen and locking landscape fires a burst of resizes while the phone animates;
// resizing the WebGL drawing buffer on every one of those frames reallocates the colour and
// (logarithmic) depth buffers again and again, which can exhaust GPU memory and lose the
// context: that was the landscape full-screen crash. So the camera follows at once (the canvas
// is CSS-stretched meanwhile) and the buffer is only resized once the size has settled.
let viewW = 0, viewH = 0, bufW = 0, bufH = 0, bufPR = 0, settleT = 0, lastResizeAt = 0;
const MAX_BUF_PIXELS = isTouch ? 2.2e6 : 8.3e6; // drawing-buffer cap (about 1700x1300 on phones)
function viewSize() {
  const w = Math.round(canvas.clientWidth || innerWidth), h = Math.round(canvas.clientHeight || innerHeight);
  return [Math.max(1, w), Math.max(1, h)];
}
function applyBuffer() {
  settleT = 0;
  if (renderer.getContext().isContextLost()) return;
  const pr = Math.min(pixelRatio, Math.sqrt(MAX_BUF_PIXELS / (viewW * viewH)));
  if (viewW === bufW && viewH === bufH && pr === bufPR) return;
  bufW = viewW; bufH = viewH; bufPR = pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(viewW, viewH, false);
}
function fitView(force) {
  const [w, h] = viewSize();
  if (!force && w === viewW && h === viewH) return;
  viewW = w; viewH = h; lastResizeAt = performance.now();
  camera.aspect = w / h;
  camera.fov = w > h ? 60 : 70; // a slightly tighter lens in landscape so the wide view isn't fish-eyed
  camera.updateProjectionMatrix();
  document.body.classList.toggle('landscape', w > h);
  if (!bufW) applyBuffer(); // first size: straight away
  else { clearTimeout(settleT); settleT = setTimeout(applyBuffer, 220); }
}
addEventListener('resize', () => fitView());
addEventListener('orientationchange', () => { fitView(); setTimeout(() => fitView(), 400); });
if (window.visualViewport) visualViewport.addEventListener('resize', () => fitView());
fitView(true);

// WebGL context loss (low GPU memory, app switching): keep the page alive and pick up again.
let contextLost = false;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); // tells the browser we will handle a restore
  contextLost = true;
  status.textContent = 'The graphics chip ran out of memory. Recovering…';
}, false);
canvas.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  pixelRatio = Math.max(0.75, pixelRatio * 0.8); // come back a little lighter
  bufW = bufH = bufPR = 0; applyBuffer();
  status.textContent = '';
  try { renderStatic(); } catch (e) { /* static shadows refresh on the next asset load */ }
}, false);

// fullscreen + landscape lock (only where the browser allows it)
{
  const fsBtn = $('fsBtn');
  const el = document.documentElement;
  const canFS = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  if (!canFS || !isTouch) fsBtn.hidden = true;
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  let busy = false;
  fsBtn.onclick = async () => {
    if (busy) return; // a double tap mid-transition used to stack two requests
    busy = true;
    try {
      if (fsEl()) {
        try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (e) { /* ignore */ }
        await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        await Promise.resolve(req.call(el, { navigationUI: 'hide' }));
        // lock only after the full-screen switch has finished, and never wait on it
        if (screen.orientation && screen.orientation.lock && innerHeight > innerWidth) {
          screen.orientation.lock('landscape').catch(() => { /* rotate by hand if the lock is refused */ });
        }
      }
    } catch (e) {
      fsBtn.hidden = true;
      status.textContent = 'Full screen is not allowed here. Turn your phone sideways and it will follow.';
    } finally {
      setTimeout(() => { busy = false; }, 600);
    }
  };
  const onFS = () => { fsBtn.setAttribute('aria-label', fsEl() ? 'Exit full screen' : 'Full screen'); fitView(); };
  document.addEventListener('fullscreenchange', onFS);
  document.addEventListener('webkitfullscreenchange', onFS);
}

// ---------- main loop ----------
goTo('ant', true);
let lastT = performance.now();
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), mv = new THREE.Vector3();
let fpsAcc = 0, fpsN = 0, fpsT = 0, lowFrames = 0;
let hudT = 0;
// Stats readout: frame rate, draw calls, triangles and render scale (the editor's Viewport.Info).
// Toggled from the menu, remembered on this device, or forced on with ?stats in the URL.
let STATS = new URLSearchParams(location.search).has('stats');
try { if (localStorage.getItem('moon.stats') === '1') STATS = true; } catch (e) { /* storage may be blocked */ }
let statFrames = 0, statCalls = 0, statTris = 0, statT0 = performance.now();
const statEl = $('stats');
function setStats(on) {
  STATS = on; statEl.hidden = !on; statFrames = 0; statT0 = performance.now();
  statEl.textContent = on ? 'measuring…' : '';
  $('statsBtn').setAttribute('aria-pressed', String(on));
  $('statsBtn').firstChild.textContent = on ? 'Hide stats' : 'Show stats';
  try { localStorage.setItem('moon.stats', on ? '1' : '0'); } catch (e) { /* ignore */ }
}
$('statsBtn').onclick = () => { setStats(!STATS); $('places').hidden = true; };
setStats(STATS);

// AR: open the life-size Lunar Module in Google's Scene Viewer (Android). The page's frame
// refuses camera access, so in-page WebXR can't run; Scene Viewer is the native AR viewer and
// loads an AR-ready copy (no meshopt/webp, scaled to the real 7.04 m) from the public repo.
{
  const AR_GLB = 'https://raw.githubusercontent.com/WolfHarrold/Apollo-XI/main/site/lm_ar.glb';
  const q = new URLSearchParams({ file: AR_GLB, mode: 'ar_preferred', resizable: 'true', title: 'Apollo 11 Lunar Module (life size)' });
  const a = $('arBtn');
  a.href = 'https://arvr.google.com/scene-viewer/1.0?' + q.toString();
  if (!/Android/i.test(navigator.userAgent)) a.hidden = true;
  a.addEventListener('click', () => { $('places').hidden = true; status.textContent = 'Opening the Lander in AR. Point your phone at the floor.'; });
}
function frame() {
  if (contextLost) { requestAnimationFrame(frame); return; }
  const nowT = performance.now(); const dt = Math.min((nowT - lastT) / 1000, 0.1); lastT = nowT;
  fitView();
  // fps-adaptive resolution
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 2) {
    const fps = fpsN / fpsAcc;
    // ignore slow frames right after a resize or rotation: they are the transition, not the scene
    if (fps < 32 && pixelRatio > 0.75 && nowT - lastResizeAt > 2500) { pixelRatio = Math.max(0.75, pixelRatio * 0.85); applyBuffer(); }
    fpsAcc = 0; fpsN = 0;
  }

  let ground = groundAt(cam.pos.x, cam.pos.z);
  let alt = Math.max(cam.pos.y - ground, 0.0001);
  if (flight) {
    flight.t += dt / flight.dur;
    const t = Math.min(flight.t, 1), e = t * t * (3 - 2 * t);
    // arc through the air for longer hops
    const dist = flight.from.distanceTo(flight.to);
    cam.pos.lerpVectors(flight.from, flight.to, e);
    cam.pos.y += Math.sin(Math.PI * e) * dist * 0.25;
    cam.yaw = flight.y0 + (flight.y1 - flight.y0) * e;
    cam.pitch = flight.p0 + (flight.p1 - flight.p0) * e;
    if (t >= 1) flight = null;
  } else {
    fwd.set(-Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch));
    right.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
    let f = 0, s = 0, v = vert;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
    if (keys.has('Space') || keys.has('KeyE')) v += 1;
    if (keys.has('KeyQ') || keys.has('KeyC') || keys.has('ShiftLeft')) v -= 1;
    f -= joy.y; s += joy.x;
    const near = insideCM(cam.pos) ? 0.25 : Math.max(alt, 0.004);
    const speed = cam.mul * THREE.MathUtils.clamp(near * 1.6, 0.012, 3000);
    mv.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, s).addScaledVector(up, v);
    if (mv.lengthSq() > 1) mv.normalize();
    cam.pos.addScaledVector(mv, speed * dt);
  }
  // keep within the world and above ground
  const lim = 9000; cam.pos.x = THREE.MathUtils.clamp(cam.pos.x, -lim, lim); cam.pos.z = THREE.MathUtils.clamp(cam.pos.z, -lim, lim);
  cam.pos.y = Math.min(cam.pos.y, 6000);
  ground = groundAt(cam.pos.x, cam.pos.z);
  if (cam.pos.y < ground + 0.0007) cam.pos.y = ground + 0.0007;
  alt = cam.pos.y - ground;

  camera.position.copy(cam.pos);
  camera.rotation.set(cam.pitch, cam.yaw, 0, 'YXZ');
  camera.near = THREE.MathUtils.clamp(alt * 0.05, 0.00004, 0.5);
  if (insideCM(cam.pos)) camera.near = 0.002;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  shared.uCam.value.copy(cam.pos);
  shared.uAlt.value = alt;

  // moon curvature for objects
  for (const ob of world.objs) { const dx = ob.o.position.x - cam.pos.x, dz = ob.o.position.z - cam.pos.z; ob.o.position.y = ob.y - (dx * dx + dz * dz) / (2 * MOON_R); }

  // shadow box follows the view
  const shadowHalf = THREE.MathUtils.clamp(alt * 9 + 0.04, 0.05, 260);
  camera.getWorldDirection(fwd);
  const focus = _p.copy(cam.pos).addScaledVector(fwd, shadowHalf * 0.6);
  focus.y = Math.min(focus.y, groundAt(focus.x, focus.z) + shadowHalf * 0.3);
  // snap to shadow texels to avoid shimmering
  const tex = (2 * shadowHalf) / sun.shadow.mapSize.x;
  const lx = new THREE.Vector3().crossVectors(up, sunDir).normalize(), ly = new THREE.Vector3().crossVectors(sunDir, lx);
  const a = Math.round(focus.dot(lx) / tex) * tex - focus.dot(lx), b = Math.round(focus.dot(ly) / tex) * tex - focus.dot(ly);
  focus.addScaledVector(lx, a).addScaledVector(ly, b);
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(sunDir, shadowHalf * 6);
  const sc = sun.shadow.camera;
  sc.left = -shadowHalf; sc.right = shadowHalf; sc.top = shadowHalf; sc.bottom = -shadowHalf;
  sc.near = shadowHalf * 0.5; sc.far = shadowHalf * 12;
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = tex * 1.5;

  updateTerrain(cam.pos, alt, shadowHalf);
  updateRocks(cam.pos, alt);

  // capsule: hide shell when inside it
  const inside = insideCM(cam.pos);
  cmShellObj.grp.visible = !inside;
  cabin.position.copy(cmGroup.localToWorld(_v.set(0, (cmInside ? (cmInside.yMin + cmInside.yMax) * 0.5 : 1.3), 0)));

  // sky follows camera
  stars.position.copy(cam.pos);
  earth.position.copy(cam.pos).addScaledVector(earthDir, 60000);
  earth.scale.setScalar(60000 * Math.tan(THREE.MathUtils.degToRad(0.95)));
  earth.lookAt(cam.pos); earth.rotateY(2.2);

  renderer.render(scene, camera);
  if (STATS) { const i = renderer.info.render; statFrames++; statCalls = i.calls; statTris = i.triangles; }

  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.2;
    const scale = ASTRO_EYE / Math.max(alt, 0.0007);
    $('alt').textContent = fmtLen(alt);
    $('scale').textContent = inside ? 'inside the Command Module' : scale >= 1.5 ? `astronauts would look ${scale >= 100 ? Math.round(scale).toLocaleString() : scale.toFixed(1)}× your size` : 'astronaut-scale view';
    $('lmd').textContent = fmtLen(Math.hypot(cam.pos.x, cam.pos.z));
    if (STATS) { const now = performance.now(); statEl.textContent = `${Math.round(statFrames * 1000 / (now - statT0))} fps · ${statCalls} draw calls · ${(statTris / 1e6).toFixed(2)}M triangles · ${pixelRatio.toFixed(2)}x`; statFrames = 0; statT0 = now; }
    $('spd').textContent = '×' + (cam.mul >= 1 ? cam.mul.toFixed(0) : cam.mul.toFixed(cam.mul >= 0.1 ? 2 : 3));
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__moon = { dbg, sun, shared, ROCKS, cmGroup, lmGroup, cam, goTo, renderer, scene, camera, world, levels, heightCPU };
