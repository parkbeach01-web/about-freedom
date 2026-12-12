// 사색의 숲 (/forest/)
// - 숲 속 여섯 빈터에 가치별 돌탑. 돌 하나 = 한 사람의 정의 (Supabase notes 한 줄)
// - 영혼 캐릭터: WASD/방향키(휴대폰은 조이스틱)로 걷고, 끌어서 둘러봄, 돌탑 앞에서 E 또는 버튼
// - 단어·질문·빈터 이름은 src/room-words.json → 페이지의 .concept 버튼에서 읽음
// - 블렌더 에셋(.glb)은 assets/room/에 넣고 MODELS에 추가 (assets/room/README.md)
import * as THREE from "/vendor/three-room.js";
import { RealtimeClient } from "/vendor/realtime.js";

const MODELS = [
  // { url: "/assets/room/tree.glb", position: [0, 0, -12], rotation: [0, 0, 0], scale: 1, radius: 1 },
];

const params = new URLSearchParams(location.search);
// 숲 압축(12-12): 돌아다니는 땅을 줄이고 질문(돌탑) 사이를 가깝게. K = 거리 배율, SZ = 나루터·바다를 북쪽으로 당긴 만큼
const K = 0.55, SZ = -16;
const STAR_Y = 600, ISLAND_R = 26, FOREST_R = 185 * K, WARP_ALT = 44; // 소원의 별은 숲 위 높은 곳에 떠 있음
const world = { star: false };
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = matchMedia("(pointer: coarse)").matches;
const canvas = document.getElementById("room3d-canvas");
const section = canvas.closest(".room");
const board = document.getElementById("board");
const promptBtn = document.getElementById("forest-prompt");

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: "high-performance" });
} catch (e) {
  document.getElementById("room3d-fallback").hidden = false;
  throw e;
}
const maxRatio = Math.min(devicePixelRatio, coarse ? 1.5 : 1.75);
let pixelRatio = maxRatio;
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // 그림자는 몇 프레임에 한 번만 다시 그림

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x141c36, 0.018);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 520);

// ---------- 도우미 ----------
function rng(seed) { // 같은 씨앗이면 같은 숲
  let s = typeof seed === "string" ? [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) : seed;
  return () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 0) % 100000) / 100000; };
}
// 가벼운 재질(Lambert): 빛 계산이 Standard보다 훨씬 적음. roughness·metalness는 무시
const lam = o => { const { roughness, metalness, ...rest } = o; return new THREE.MeshLambertMaterial(rest); };
const mat = (color, o = {}) => lam({ color, ...o });
// 움직이지 않는 작은 조각들(오두막 가구, 소원나무 가지)을 한 덩어리로 합쳐 그리기 횟수를 줄임
function mergeStatic(root, skip = () => false) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m4 = new THREE.Matrix4(), buckets = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry || o.material.map || skip(o)) return;
    const plain = o.material.isMeshLambertMaterial && !o.material.transparent && !o.material.vertexColors && o.material.emissive.getHex() === 0;
    const key = plain ? (o.material.flatShading ? "lamF" : "lam") + o.material.side : o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { plain, mat: o.material, list: [] });
    buckets.get(key).list.push(o);
  });
  for (const { plain, mat: mt, list } of buckets.values()) {
    if (list.length < 2) continue;
    const pos = [], nor = [], col = [];
    for (const o of list) {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
      pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
      if (plain) { const c = o.material.color; for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b); }
      g.dispose(); o.parent.remove(o);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    if (plain) geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, plain ? lam({ vertexColors: true, flatShading: mt.flatShading, side: mt.side }) : mt);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
}
// 점광원은 늘 같은 개수(LIGHTS)만 두고, 영혼과 가까운 불빛(모닥불·등불·우물)으로 옮겨 다님 → 빛이 많아도 무겁지 않음
const vlights = [];
function vlight(color, intensity, distance, decay) {
  const l = { color: new THREE.Color(color), intensity, distance, decay, position: new THREE.Vector3() };
  vlights.push(l);
  return l;
}
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

// ---------- 단어와 빈터 ----------
const buttons = [...document.querySelectorAll(".concept")];
// 빈터 자리: 처음 6곳은 안쪽 원, 나머지는 바다(남쪽)를 피해 바깥 원에
const OUTER = [-1.75, -0.6, 0.6, 1.75];
const groups = [...document.querySelectorAll(".word-house")].map((el, gi, all) => {
  const inner = gi < 6;
  const a = inner ? (gi / 6) * Math.PI * 2 + 0.3 : OUTER[(gi - 6) % OUTER.length];
  const R = (inner ? 50 : 112) * K;
  return {
    id: el.dataset.house, name: el.dataset.name, color: new THREE.Color(el.dataset.color),
    x: Math.sin(a) * R, z: -Math.cos(a) * R, angle: a,
    words: [...el.querySelectorAll(".concept")].map(b => ({ id: b.dataset.id, word: b.textContent.trim(), q: b.dataset.q || "", btn: b })),
  };
});
const cairns = []; // { id, word, btn, x, z, group, stones: [], count, label, g }

// ---------- 바람: 풀과 나무 끝이 살랑임 (셰이더에서 흔듦) ----------
const windT = { value: 0 };
function addWind(m, amount, offset = 0.5) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uWind = windT;
    sh.vertexShader = "uniform float uWind;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec4 wOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      #else
        vec4 wOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      #endif
      float wK = max(0.0, position.y + ${offset.toFixed(2)}) * ${amount.toFixed(3)};
      float wS = sin(uWind * 1.3 + wOrigin.x * 0.21 + wOrigin.z * 0.17) * 0.6 + sin(uWind * 2.9 + wOrigin.x * 0.7) * 0.25 + sin(uWind * 0.5 + wOrigin.z * 0.05) * 0.4;
      transformed.x += wS * wK;
      transformed.z += cos(uWind * 1.7 + wOrigin.z * 0.3) * 0.35 * wK;`);
  };
}

// ---------- 땅 ----------
function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// 나루터: 숲 남쪽 호수와 나무 선착장
const LAKE = { x: 0, z: 80 + SZ, r: 18 }, WATER_Y = -1.0;
const DOCK = { x0: -1.25, x1: 1.25, z0: 57.5 + SZ, z1: 74 + SZ, y: 0.18 };
const onDock = (x, z) => x > DOCK.x0 - 0.15 && x < DOCK.x1 + 0.15 && z > DOCK.z0 && z < DOCK.z1 + 0.2;
function basin(x, z) {
  const t = Math.max(0, 1 - Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.1) / (LAKE.r + 5));
  return 3.4 * t * t * (3 - 2 * t);
}
function flatness(x, z) { // 0 = 평평하게, 1 = 자연 그대로
  let f = Math.min(1, Math.hypot(x, z) / 14);
  for (const g of groups) f = Math.min(f, Math.max(0, (Math.hypot(x - g.x, z - g.z) - 9) / 7));
  return f;
}
// ---------- 장소마다 다른 땅: 자유의 언덕은 진짜 언덕, 책임의 강가엔 강, 나의 호숫가엔 작은 못 ----------
const place = {};
for (const g of groups) {
  const gr = Math.hypot(g.x, g.z), ux = g.x / gr, uz = g.z / gr;
  place[g.id] = { g, ux, uz, tx: -uz, tz: ux };
}
const sstep = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const HILL = place.freedom && { x: place.freedom.g.x + place.freedom.ux * 3, z: place.freedom.g.z + place.freedom.uz * 3, h: 7, r: 34 * K };
const RIVER = place.responsibility && { ...place.responsibility, off: 10, half: 3.8, len: 42 * K, depth: 2.2 };
function riverCoord(x, z) { // 강 중심선 기준 좌표 { s: 물길 따라, d: 중심에서 떨어진 거리 }
  const P = RIVER, dx = x - P.g.x, dz = z - P.g.z, s = dx * P.tx + dz * P.tz;
  return { s, d: Math.abs(dx * P.ux + dz * P.uz - P.off - Math.sin(s * 0.1) * 3) };
}
function riverCenter(s) { const P = RIVER, o = P.off + Math.sin(s * 0.1) * 3; return [P.g.x + P.ux * o + P.tx * s, P.g.z + P.uz * o + P.tz * s]; }
const POND = place.self && { x: place.self.g.x + place.self.ux * 9 + place.self.tx * 2.5, z: place.self.g.z + place.self.uz * 9 + place.self.tz * 2.5, r: 5 };
const VALLEY = place.heart && { x: place.heart.g.x, z: place.heart.g.z };       // 마음의 골짜기: 움푹 팬 땅
const LOOKOUT = place.tomorrow && { x: place.tomorrow.g.x, z: place.tomorrow.g.z }; // 내일의 전망대: 높은 바위 언덕
const CABIN = place.learn && { x: place.learn.g.x + place.learn.ux * 15, z: place.learn.g.z + place.learn.uz * 15, rot: Math.atan2(-place.learn.ux, -place.learn.uz), W: 7.2, D: 5.6, S: 2, floor: null, pad: null }; // S: 오두막 전체 배율
function cabinLocal(x, z) { const c = Math.cos(CABIN.rot), s = Math.sin(CABIN.rot), dx = (x - CABIN.x) / CABIN.S, dz = (z - CABIN.z) / CABIN.S; return [dx * c - dz * s, dx * s + dz * c]; }
function cabinWorld(lx, lz) { const c = Math.cos(CABIN.rot), s = Math.sin(CABIN.rot), S = CABIN.S; return [CABIN.x + (lx * c + lz * s) * S, CABIN.z + (-lx * s + lz * c) * S]; }
function inCabin(x, z, pad = 0) { if (!CABIN || CABIN.floor == null) return false; const [lx, lz] = cabinLocal(x, z); return Math.abs(lx) < CABIN.W / 2 - 0.1 + pad && Math.abs(lz) < CABIN.D / 2 - 0.1 + pad; }
const LANE = place.memory, LANE_L = 42 * K; // 기억의 옛길: 빈터를 가로지르는 돌담길
function laneCoord(x, z) { const P = LANE, dx = x - P.g.x, dz = z - P.g.z; return { s: dx * P.tx + dz * P.tz, d: Math.abs(dx * P.ux + dz * P.uz - 2.5 - Math.sin((dx * P.tx + dz * P.tz) * 0.13) * 2) }; }
function inRiver(x, z, pad = 0) { if (!RIVER) return false; const c = riverCoord(x, z); return Math.abs(c.s) < RIVER.len && c.d < RIVER.half + pad; }
function inPond(x, z, pad = 0) { return POND && Math.hypot(x - POND.x, z - POND.z) < POND.r + pad; }
// 나루터 남쪽은 바다: 물가를 지나면 땅이 물 아래로 내려감. 바다 끝(SEA_END)에 나의 북극성
const SHORE = x => 66 + SZ + Math.sin(x * 0.045) * 5 + Math.abs(x) * 0.06;
const SEA_END = 165 + SZ; // 나루터에서 배로 10초 남짓 (소원의 별에 닿는 정도)
const seaK = (x, z) => sstep((z - SHORE(x)) / 16);
function features(x, z) {
  let h = 0;
  if (HILL) h += HILL.h * sstep(1 - Math.hypot(x - HILL.x, z - HILL.z) / HILL.r);
  if (RIVER) { const c = riverCoord(x, z); h -= RIVER.depth * sstep(1 - c.d / (RIVER.half + 3)) * sstep((RIVER.len + 6 - Math.abs(c.s)) / 12); }
  if (POND) h -= 1.6 * sstep(1 - Math.hypot(x - POND.x, z - POND.z) / (POND.r + 3));
  if (VALLEY) h -= 4 * sstep((18 - Math.hypot(x - VALLEY.x, z - VALLEY.z)) / 11);
  if (LOOKOUT) h += 9 * sstep((20 - Math.hypot(x - LOOKOUT.x, z - LOOKOUT.z)) / 12);
  return h;
}
function heightAt(x, z) {
  let land = baseLand(x, z);
  if (CABIN) { // 오두막 자리는 평평하게 다져 둠 (받침돌이 드러나지 않게)
    const d = Math.hypot(x - CABIN.x, z - CABIN.z), k = sstep((CABIN.S * 5.2 + 6 - d) / 6);
    if (k > 0) { if (CABIN.pad == null) CABIN.pad = baseLand(CABIN.x, CABIN.z); land = land * (1 - k) + CABIN.pad * k; }
  }
  const k = seaK(x, z);
  return k ? land * (1 - k) + (WATER_Y - 4) * k : land;
}
function baseLand(x, z) {
  const r = Math.hypot(x, z);
  let h = (noise(x * 0.05, z * 0.05) - 0.5) * 3.2 + (noise(x * 0.13 + 9, z * 0.13) - 0.5) * 0.9;
  h += Math.max(0, r - 105 * K) * 0.18 * (0.6 + noise(x * 0.03, z * 0.03)); // 바깥은 언덕
  return h * flatness(x, z) * Math.min(1, Math.hypot(x - 0, z - DOCK.z0) / 7) - basin(x, z) + features(x, z);
}
function groundAt(x, z, star = world.star) { // 소원의 별 위에서는 살짝 둥근 평평한 섬
  if (!star) return inCabin(x, z) ? CABIN.floor : onDock(x, z) ? Math.max(heightAt(x, z), DOCK.y) : heightAt(x, z);
  const k = Math.min(1, Math.hypot(x, z) / ISLAND_R);
  return STAR_Y + 0.7 * (1 - k * k);
}
function pathAmount(x, z) {
  let path = 0;
  for (const g of groups) {
    const t = Math.max(0, Math.min(1, (x * g.x + z * g.z) / (g.x * g.x + g.z * g.z)));
    path = Math.max(path, 1 - Math.min(1, Math.hypot(x - g.x * t, z - g.z * t) / 1.8));
    path = Math.max(path, 0.45 * (1 - Math.min(1, Math.hypot(x - g.x, z - g.z) / 8)));
  }
  { // 가운데 빈터에서 나루터로 가는 길
    const t = Math.max(0, Math.min(1, z / DOCK.z0));
    if (z > 0) path = Math.max(path, 0.85 * (1 - Math.min(1, Math.hypot(x - Math.sin(t * 3) * 3 * t * (1 - t), z - DOCK.z0 * t) / 1.6)));
  }
  if (LANE) { const c = laneCoord(x, z); if (Math.abs(c.s) < LANE_L) path = Math.max(path, 0.8 * (1 - Math.min(1, c.d / 1.5)) * sstep((LANE_L - Math.abs(c.s)) / 6)); }
  return Math.max(path, 0.5 * (1 - Math.min(1, Math.hypot(x, z) / 7)));
}
const SIZE = 420, SEG = coarse ? 150 : 230;
const groundGeo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
groundGeo.rotateX(-Math.PI / 2);
{
  const pos = groundGeo.attributes.position, col = [];
  const grass = new THREE.Color(0x2f4a35), grass2 = new THREE.Color(0x3d5a3a), dirt = new THREE.Color(0x5a4a38), tmp = new THREE.Color();
  const wheat = new THREE.Color(0x8a7a3e), pebbleCol = new THREE.Color(0x6e6a62);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    tmp.copy(grass).lerp(grass2, noise(x * 0.08, z * 0.08));
    if (place.work) tmp.lerp(wheat, 0.55 * sstep(1 - Math.hypot(x - place.work.g.x, z - place.work.g.z) / 24));
    if (RIVER && inRiver(x, z, 2.2)) tmp.lerp(pebbleCol, 0.7);
    if (POND && inPond(x, z, 1.8)) tmp.lerp(pebbleCol, 0.6);
    tmp.lerp(dirt, pathAmount(x, z) * 0.85);
    col.push(tmp.r, tmp.g, tmp.b);
  }
  groundGeo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  groundGeo.computeVertexNormals();
}
const ground = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
ground.receiveShadow = true;
scene.add(ground);

// ---------- 하늘 (카메라를 따라다녀서 언제나 멀리 보임) ----------
const sky = new THREE.Group();
scene.add(sky);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x060a18) }, mid: { value: new THREE.Color(0x1c2850) }, low: { value: new THREE.Color(0x4a3a58) } },
  vertexShader: "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 p; void main(){ float h = p.y; vec3 c = h > 0.15 ? mix(mid, top, smoothstep(0.15, 0.7, h)) : mix(low, mid, smoothstep(-0.05, 0.15, h)); gl_FragColor = vec4(c,1.0); }",
});
sky.add(new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), skyMat));
function starField(n, seed, minY, size) {
  const r = rng(seed), p = new Float32Array(n * 3), c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = r() * Math.PI * 2, ph = Math.acos(minY + r() * (1 - minY));
    p.set([Math.sin(ph) * Math.cos(th) * 280, Math.cos(ph) * 280, Math.sin(ph) * Math.sin(th) * 280], i * 3);
    const gold = r() < 0.1, b = 0.6 + r() * 0.4;
    c.set(gold ? [0.92 * b, 0.78 * b, 0.47 * b] : [b, b, b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  const m = new THREE.PointsMaterial({ size, vertexColors: true, fog: false, transparent: true, depthWrite: false });
  sky.add(new THREE.Points(g, m));
  return m;
}
const starsMat = starField(1400, 42, 0.15, 1.3);
const deepStarsMat = starField(1800, 77, -1, 1.1); // 별 위에서는 사방이 별
const moon = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0xf4ead0, fog: false, transparent: true }));
moon.position.set(-90, 120, -220); moon.lookAt(0, 0, 0);
const sunTex = canvasTex(256, 256, (g, w) => {
  const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  grd.addColorStop(0, "rgba(255,250,232,1)"); grd.addColorStop(0.22, "rgba(255,244,210,1)"); grd.addColorStop(0.3, "rgba(255,226,160,.35)"); grd.addColorStop(1, "rgba(255,210,140,0)");
  g.fillStyle = grd; g.fillRect(0, 0, w, w);
});
const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, fog: false, depthWrite: false, transparent: true }));
sun.scale.set(60, 60, 1);
// 숲에서 올려다보면 보이는 소원의 별
const wishStarTex = canvasTex(256, 256, (g, w) => {
  const c = w / 2, grd = g.createRadialGradient(c, c, 0, c, c, c);
  grd.addColorStop(0, "rgba(255,246,214,1)"); grd.addColorStop(0.12, "rgba(255,226,150,.9)"); grd.addColorStop(0.4, "rgba(235,200,119,.25)"); grd.addColorStop(1, "rgba(235,200,119,0)");
  g.fillStyle = grd; g.fillRect(0, 0, w, w);
  g.strokeStyle = "rgba(255,240,200,.55)"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(c, 6); g.lineTo(c, w - 6); g.moveTo(6, c); g.lineTo(w - 6, c); g.stroke();
});
const wishStar = new THREE.Sprite(new THREE.SpriteMaterial({ map: wishStarTex, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
wishStar.scale.set(34, 34, 1);
wishStar.position.set(30, 250, -150);
// 별 위에서 내려다보면 보이는 푸른 숲의 행성
const planetTex = canvasTex(256, 256, (g, w) => {
  const c = w / 2, grd = g.createRadialGradient(c * 0.8, c * 0.75, 4, c, c, c * 0.92);
  grd.addColorStop(0, "#9fd0c0"); grd.addColorStop(0.5, "#3f7a6a"); grd.addColorStop(0.92, "#1d3a4a"); grd.addColorStop(1, "rgba(29,58,74,0)");
  g.fillStyle = grd; g.beginPath(); g.arc(c, c, c * 0.95, 0, Math.PI * 2); g.fill();
});
const planet = new THREE.Sprite(new THREE.SpriteMaterial({ map: planetTex, fog: false, depthWrite: false, transparent: true }));
planet.scale.set(150, 150, 1);
planet.position.set(60, -150, -200);
sky.add(moon, sun, wishStar, planet);
// 우주: 은하수 띠, 성운, 고리 행성 (소원의 별에서만)
const cosmos = new THREE.Group();
sky.add(cosmos);
const planets = [];
{
  // ---- 은하수: 여러 빛깔의 별 무리 + 빛나는 띠 + 먼지 구름 ----
  const axis = new THREE.Vector3(0.35, 1, 0.2).normalize(), u = new THREE.Vector3(1, 0, 0).cross(axis).normalize(), v = axis.clone().cross(u);
  const onBand = (a, spread, R) => u.clone().multiplyScalar(Math.cos(a)).add(v.clone().multiplyScalar(Math.sin(a))).add(axis.clone().multiplyScalar(spread)).normalize().multiplyScalar(R);
  const dot = canvasTex(64, 64, (g, w) => { const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.3, "rgba(255,255,255,.6)"); grd.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = grd; g.fillRect(0, 0, w, w); });
  const PAL = [[1, 0.78, 0.92], [0.78, 0.7, 1], [0.6, 0.85, 1], [1, 0.9, 0.7], [0.75, 1, 0.95], [1, 1, 1], [1, 0.65, 0.75]];
  const r = rng("milky");
  for (const [n, size, sp] of [[9000, 0.8, 0.16], [2200, 1.6, 0.1], [500, 3.2, 0.07]]) {
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, spread = (r() + r() + r() - 1.5) * sp * (0.7 + 0.6 * Math.abs(Math.sin(a * 2)));
      const d = onBand(a, spread, 265 + r() * 10);
      p.set([d.x, d.y, d.z], i * 3);
      const k = PAL[Math.floor((Math.sin(a * 3) * 0.5 + 0.5) * 3 + r() * 4) % PAL.length], b = 0.45 + r() * 0.55;
      c.set([k[0] * b, k[1] * b, k[2] * b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    cosmos.add(new THREE.Points(g, new THREE.PointsMaterial({ map: dot, size, vertexColors: true, fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  }
  // 빛의 강: 띠를 따라 흐르는 부드러운 빛 (안쪽 금빛, 바깥 보라·청록)
  const bandTex = canvasTex(1024, 128, (g, w, h) => {
    for (let x = 0; x < w; x += 2) {
      const t = x / w, wob = Math.sin(t * 40) * 6 + Math.sin(t * 13) * 10;
      const grd = g.createLinearGradient(0, 0, 0, h);
      const hue = 280 - 90 * Math.sin(t * Math.PI * 4) ** 2;
      grd.addColorStop(0, "hsla(" + hue + ",70%,60%,0)");
      grd.addColorStop(0.35 + wob / 400, "hsla(" + hue + ",70%,62%,.22)");
      grd.addColorStop(0.5, "hsla(40,90%,82%,.35)");
      grd.addColorStop(0.65 - wob / 400, "hsla(" + (hue - 100) + ",70%,60%,.2)");
      grd.addColorStop(1, "hsla(" + hue + ",70%,60%,0)");
      g.fillStyle = grd; g.fillRect(x, 0, 2, h);
    }
    // 어두운 먼지 줄기
    g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 70; i++) { const x = (i / 70) * w + Math.sin(i) * 9, y = h * (0.45 + Math.sin(i * 1.7) * 0.08); g.fillStyle = "rgba(0,0,0,.35)"; g.beginPath(); g.ellipse(x, y, 18 + (i % 5) * 6, 3 + (i % 3), 0.1, 0, Math.PI * 2); g.fill(); }
  });
  bandTex.wrapS = THREE.RepeatWrapping;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(258, 258, 70, 96, 1, true), new THREE.MeshBasicMaterial({ map: bandTex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  cosmos.add(band);
  // 성운
  const cloud = (col, seed) => canvasTex(256, 256, (ctx, w) => {
    const rr = rng(seed);
    for (let i = 0; i < 30; i++) {
      const x = w * (0.32 + rr() * 0.36), y = w * (0.32 + rr() * 0.36), rad = w * (0.08 + rr() * 0.12);
      const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, col.replace("A", (0.1 + rr() * 0.14).toFixed(2))); grd.addColorStop(1, col.replace("A", "0"));
      ctx.fillStyle = grd; ctx.fillRect(0, 0, w, w);
    }
  });
  [["rgba(150,90,220,A)", -0.6, 0.05, 260], ["rgba(70,170,210,A)", 0.9, -0.06, 220], ["rgba(240,110,170,A)", 2.1, 0.04, 240], ["rgba(120,100,240,A)", 3.3, -0.03, 280], ["rgba(250,190,110,A)", 4.4, 0.06, 190], ["rgba(90,220,190,A)", 5.4, -0.05, 210]]
    .forEach(([col, a, s, size], i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloud(col, "neb" + i), fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
      sp.position.copy(onBand(a, s, 240)); sp.scale.set(size, size, 1); sp.material.rotation = i;
      cosmos.add(sp);
    });

  // ---- 행성들: 저마다 다른 재질 ----
  const planetTex = (w, h, draw) => { const t = canvasTex(w, h, draw); t.wrapS = THREE.RepeatWrapping; return t; };
  const n2 = (x, y, f) => noise(x * f, y * f) * 0.6 + noise(x * f * 2.3 + 7, y * f * 2.3) * 0.3 + noise(x * f * 5, y * f * 5 + 3) * 0.1;
  const atmo = (radius, color, power = 2.6, strength = 1.2) => new THREE.Mesh(new THREE.SphereGeometry(radius * 1.12, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { c: { value: new THREE.Color(color) }, p: { value: power }, s: { value: strength } },
    vertexShader: "varying vec3 n; varying vec3 vp; void main(){ n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vp = mv.xyz; gl_Position = projectionMatrix * mv; }",
    fragmentShader: "uniform vec3 c; uniform float p; uniform float s; varying vec3 n; varying vec3 vp; void main(){ float f = pow(1.0 - abs(dot(normalize(-vp), -n)), p) * s; gl_FragColor = vec4(c * f, f); }",
  }));
  function addPlanet({ pos, radius, map, emissiveMap, emissive = 0x000000, roughness = 0.9, metalness = 0, atmosphere, ring, clouds, spin = 0.01, tilt = 0.3 }) {
    const g = new THREE.Group();
    g.position.copy(pos);
    // 밤쪽도 무늬가 보이도록 자기 무늬로 은은하게 빛남
    const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 40), new THREE.MeshStandardMaterial({ map, emissiveMap: emissiveMap || map, emissive: emissiveMap ? emissive : 0x4a4a52, roughness, metalness, fog: false }));
    m.rotation.z = tilt;
    g.add(m);
    if (clouds) { const cl = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.02, 48, 32), new THREE.MeshStandardMaterial({ map: clouds, transparent: true, depthWrite: false, roughness: 1, fog: false })); cl.rotation.z = tilt; g.add(cl); m.userData.clouds = cl; }
    // 대기 테두리(띠)는 사용자 요청으로 뺌
    if (ring) { // 토성 고리는 남김 (사용자 요청)
      const rg = new THREE.RingGeometry(radius * 1.35, radius * 2.3, 96, 1);
      const pos2 = rg.attributes.position, uv = rg.attributes.uv; // 고리 무늬가 반지름 방향으로 가도록 uv 다시
      for (let i = 0; i < pos2.count; i++) uv.setXY(i, (Math.hypot(pos2.getX(i), pos2.getY(i)) - radius * 1.35) / (radius * 0.95), 0.5);
      const rm = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ map: ring, color: 0xd8c8b0, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }));
      rm.rotation.x = Math.PI / 2 - 0.35; rm.rotation.y = 0.2;
      g.add(rm);
    }
    cosmos.add(g);
    planets.push({ mesh: m, spin });
    return g;
  }
  // 1. 줄무늬 가스 행성 + 고리 (모래빛)
  const gasTex = planetTex(512, 256, (g, w, h) => {
    for (let y = 0; y < h; y++) {
      const t = y / h, b = Math.sin(t * 38 + Math.sin(t * 9) * 2) * 0.5 + 0.5, k = n2(1, t * 20, 1);
      g.fillStyle = `hsl(${28 + b * 14 - k * 10}, ${45 + b * 20}%, ${42 + b * 22 + k * 8}%)`; g.fillRect(0, y, w, 1);
    }
    for (let i = 0; i < 400; i++) { const x = (i * 97) % w, y = h * (0.2 + (i % 13) / 20); g.fillStyle = "rgba(255,240,220,.05)"; g.fillRect(x, y, 40, 2); }
    g.fillStyle = "rgba(190,90,60,.7)"; g.beginPath(); g.ellipse(w * 0.62, h * 0.6, 26, 11, 0, 0, Math.PI * 2); g.fill(); // 큰 소용돌이
  });
  const ringTex = canvasTex(256, 8, (g, w, h) => { for (let x = 0; x < w; x++) { const a = (0.25 + 0.55 * Math.abs(Math.sin(x * 0.21) * Math.sin(x * 0.043))) * (x > w * 0.42 && x < w * 0.47 ? 0.1 : 1); g.fillStyle = `rgba(235,${205 + (x % 20)},170,${a})`; g.fillRect(x, 0, 1, h); } });
  addPlanet({ pos: new THREE.Vector3(-170, 70, -140), radius: 30, map: gasTex, ring: ringTex, roughness: 0.95, spin: 0.02, tilt: 0.35, atmosphere: [0xffd9a0, 3, 0.8] });
  // 2. 푸른 바다 행성 + 구름 + 대기
  const oceanTex = planetTex(512, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = n2(Math.cos((x / w) * Math.PI * 2) * 3 + 10, y / h * 6 + Math.sin((x / w) * Math.PI * 2) * 3, 1), land = k > 0.58, i = (y * w + x) * 4;
      const ice = Math.abs(y / h - 0.5) > 0.42;
      const c = ice ? [235, 240, 250] : land ? [70 + k * 80, 120 + k * 50, 70] : [20, 60 + k * 60, 130 + k * 70];
      img.data.set([c[0], c[1], c[2], 255], i);
    }
    g.putImageData(img, 0, 0);
  });
  const cloudTex = planetTex(512, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = n2(x / w * 8 + 30, y / h * 4, 1); img.data.set([255, 255, 255, Math.max(0, (k - 0.5) * 2.4) * 255], (y * w + x) * 4); }
    g.putImageData(img, 0, 0);
  });
  addPlanet({ pos: new THREE.Vector3(150, 40, -170), radius: 20, map: oceanTex, clouds: cloudTex, roughness: 0.55, metalness: 0.1, spin: 0.03, tilt: 0.4, atmosphere: [0x7ab8ff, 2.2, 1.5] });
  // 3. 이끼빛 행성: 청록과 옅은 모래색이 대리석처럼 섞인 표면
  const mossTex = planetTex(512, 256, (g, w, h) => { const img = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x / w * Math.PI * 2, k = n2(Math.cos(u) * 2.5 + 50, y / h * 4 + Math.sin(u) * 2.5, 1), v = 0.5 + 0.5 * Math.sin(y / h * 22 + k * 9), c = [70 + v * 110 + k * 20, 130 + v * 70 + k * 15, 120 + v * 40]; img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4); } g.putImageData(img, 0, 0); });
  addPlanet({ pos: new THREE.Vector3(120, 35, 170), radius: 14, map: mossTex, roughness: 0.85, spin: 0.015, tilt: 0.2, atmosphere: [0x9fe0c8, 2.4, 1] });
  // 4. 얼음 행성: 반짝이는 표면과 갈라진 선
  const iceTex = planetTex(512, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, "#e8f4ff"); grd.addColorStop(0.5, "#a9cbe8"); grd.addColorStop(1, "#e3f0ff"); g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(60,100,150,.5)"; g.lineWidth = 1.2; const rr = rng("ice");
    for (let i = 0; i < 60; i++) { let x = rr() * w, y = rr() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (rr() - 0.5) * 40; y += (rr() - 0.5) * 20; g.lineTo(x, y); } g.stroke(); }
  });
  addPlanet({ pos: new THREE.Vector3(-120, 25, 185), radius: 12, map: iceTex, roughness: 0.25, metalness: 0.3, spin: 0.02, atmosphere: [0xcfe8ff, 2.5, 1.1] });
  // 5. 보랏빛 수정 달 (각진 면)
  const crystal = new THREE.Mesh(new THREE.IcosahedronGeometry(7, 1), new THREE.MeshStandardMaterial({ color: 0xb08cff, roughness: 0.15, metalness: 0.6, flatShading: true, emissive: 0x3a1a70, fog: false }));
  crystal.position.set(-150, 110, 90);
  cosmos.add(crystal);
  planets.push({ mesh: crystal, spin: 0.05 });
  // 6. 분화구 달
  const moonTex = planetTex(256, 128, (g, w, h) => { g.fillStyle = "#9a958c"; g.fillRect(0, 0, w, h); const rr = rng("crater"); for (let i = 0; i < 90; i++) { const x = rr() * w, y = rr() * h, rad = 1 + rr() * 7; g.fillStyle = "rgba(60,55,50,.35)"; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill(); g.fillStyle = "rgba(230,225,215,.25)"; g.beginPath(); g.arc(x - rad * 0.3, y - rad * 0.3, rad * 0.6, 0, Math.PI * 2); g.fill(); } });
  addPlanet({ pos: new THREE.Vector3(-125, 60, -120).multiplyScalar(1.05), radius: 5, map: moonTex, spin: 0.01 });
  // 7. 장밋빛 작은 행성
  const roseTex = planetTex(256, 128, (g, w, h) => { const img = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = n2(x / w * 6 + 80, y / h * 3, 1); img.data.set([200 + k * 55, 120 + k * 50, 150 + k * 40, 255], (y * w + x) * 4); } g.putImageData(img, 0, 0); });
  addPlanet({ pos: new THREE.Vector3(200, 120, 60), radius: 9, map: roseTex, roughness: 0.7, spin: 0.025, atmosphere: [0xffb0d0, 2.4, 1.2] });
  // 행성 빛: 우주에만 있는 은은한 빛 하나
  const cosmicLight = new THREE.DirectionalLight(0xfff0e0, 1.6);
  cosmicLight.position.set(1, 0.6, 0.8);
  cosmos.add(cosmicLight, cosmicLight.target);
}

// ---------- 빛 ----------
const hemi = new THREE.HemisphereLight(0x5a6ea8, 0x1c2418, 1.1);
scene.add(hemi);
const moonLight = new THREE.DirectionalLight(0xaabbff, 1.1);
moonLight.position.set(-30, 60, -50);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(coarse ? 1024 : 1536, coarse ? 1024 : 1536);
Object.assign(moonLight.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
moonLight.shadow.bias = -0.0008;
scene.add(moonLight, moonLight.target);

// ---------- 낮과 밤: 보는 사람의 지금 시각을 따라감 (주소 끝 ?hour=14 로 시험) ----------
const C = h => new THREE.Color(h);
const NIGHT = { top: C(0x060a18), mid: C(0x1c2850), low: C(0x4a3a58), fog: C(0x141c36), hs: C(0x5a6ea8), hg: C(0x1c2418), hi: 1.1, li: 1.1, lc: C(0xaabbff), fd: 0.016 };
const DAY = { top: C(0x2f6fc0), mid: C(0x86b6e4), low: C(0xdde6ea), fog: C(0xa3bed6), hs: C(0xd6e6ff), hg: C(0x55603f), hi: 1.5, li: 2.4, lc: C(0xfff0d8), fd: 0.008 };
const DUSK = { mid: C(0x8a6a9a), low: C(0xf09a6a), fog: C(0x6e5a78) };
const STARSKY = { top: C(0x010108), mid: C(0x070418), low: C(0x140a2c), fog: C(0x05030f), hs: C(0x8a7ad0), hg: C(0x2a2040), hi: 1.3, li: 0.9, lc: C(0xc8b8ff), fd: 0.0015 };
const sky3 = { top: new THREE.Color(), mid: new THREE.Color(), low: new THREE.Color(), fog: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), lc: new THREE.Color() };
const lightDir = new THREE.Vector3(-30, 60, -50);
let dayK = 0, duskK = 0;
function applySky() {
  const d = new Date();
  const h = params.has("hour") ? Number(params.get("hour")) : d.getHours() + d.getMinutes() / 60;
  const sunAlt = Math.sin(((h - 6.5) / 11.5) * Math.PI); // 6시 반 해 뜨고 18시 해 짐
  dayK = THREE.MathUtils.smoothstep(sunAlt, -0.1, 0.3);
  duskK = Math.max(0, 1 - Math.abs(sunAlt) / 0.3);
  const P = world.star ? STARSKY : null;
  for (const k of ["top", "mid", "low", "fog", "hs", "hg", "lc"]) {
    if (P) sky3[k].copy(P[k]);
    else {
      sky3[k].copy(NIGHT[k]).lerp(DAY[k], dayK);
      if (DUSK[k]) sky3[k].lerp(DUSK[k], duskK * 0.55);
    }
  }
  skyMat.uniforms.top.value.copy(sky3.top); skyMat.uniforms.mid.value.copy(sky3.mid); skyMat.uniforms.low.value.copy(sky3.low);
  scene.fog.color.copy(sky3.fog);
  scene.fog.density = P ? P.fd : NIGHT.fd + (DAY.fd - NIGHT.fd) * dayK;
  hemi.color.copy(sky3.hs); hemi.groundColor.copy(sky3.hg);
  hemi.intensity = P ? P.hi : NIGHT.hi + (DAY.hi - NIGHT.hi) * dayK;
  moonLight.color.copy(sky3.lc);
  moonLight.intensity = P ? P.li : NIGHT.li + (DAY.li - NIGHT.li) * dayK;
  starsMat.opacity = P ? 1 : 1 - dayK;
  deepStarsMat.opacity = P ? 1 : 0;
  moon.visible = !P && dayK < 0.7; moon.material.opacity = 1 - dayK;
  const az = (h / 24) * Math.PI * 2;
  sun.position.set(Math.sin(az) * 240, Math.max(-0.3, sunAlt) * 200, -Math.cos(az) * 160 - 60);
  sun.visible = !P && sunAlt > -0.12;
  wishStar.visible = !P; wishStarBase = 1 - dayK * 0.55;
  planet.visible = !!P; cosmos.visible = !!P;
  if (P || dayK < 0.5) lightDir.set(-30, 60, -50); else lightDir.copy(sun.position).normalize().multiplyScalar(80).setY(Math.max(30, sun.position.y * 0.4));
  if (typeof onSky === "function") onSky();
}
let onSky = null;

// ---------- 나무, 바위, 풀 ----------
const simpleTrees = [], treeSpots = []; // 블렌더 나무가 오면 바꿔 끼움
const obstacles = []; // { x, z, r }
function freeSpot(x, z, clear) {
  if (Math.hypot(x, z) < 14) return false;
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 6 || (Math.abs(x) < 4.5 && z > 0 && z < DOCK.z0 + 2.5)) return false;
  if (inRiver(x, z, 2.5) || inPond(x, z, 2.5) || seaK(x, z) > 0.01) return false;
  if (CABIN && Math.hypot(x - CABIN.x, z - CABIN.z) < CABIN.S * 5.5 + 2) return false;
  if (LANE) { const c = laneCoord(x, z); if (Math.abs(c.s) < LANE_L + 2 && c.d < 4) return false; }
  if (LOOKOUT && Math.hypot(x - LOOKOUT.x, z - LOOKOUT.z) < 10) return false;
  if (HILL && Math.hypot(x - HILL.x, z - HILL.z) < HILL.r * 0.9 && hash2(x * 3.1, z * 1.7) < 0.8) return false; // 언덕은 탁 트이게
  if (place.work && Math.hypot(x - place.work.g.x, z - place.work.g.z) < 20) return false; // 일의 들판: 나무 없는 넓은 들
  for (const g of groups) {
    if (Math.hypot(x - g.x, z - g.z) < clear) return false;
    const t = Math.max(0, Math.min(1, (x * g.x + z * g.z) / (g.x * g.x + g.z * g.z)));
    if (Math.hypot(x - g.x * t, z - g.z * t) < 3.2) return false;
  }
  return true;
}
{
  const r = rng("forest"), dummy = new THREE.Object3D(), tint = new THREE.Color();
  const spots = [];
  for (let i = 0; i < 4000 && spots.length < (coarse ? 300 : 520); i++) {
    const a = r() * Math.PI * 2, d = 10 + Math.pow(r(), 0.8) * 185 * K;
    const x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (freeSpot(x, z, 10)) {
      let kind = r();
      if (place.rest && Math.hypot(x - place.rest.g.x, z - place.rest.g.z) < 20) kind = 0.66 + kind * 0.34; // 쉼의 숲: 둥근 나무만
      spots.push([x, z, 0.7 + r() * 0.9, kind]);
    }
  }
  if (place.love) for (let i = 0, n = 0; i < 2000 && n < (coarse ? 70 : 120); i++) { // 사랑의 숲: 더 크고 빽빽하게
    const a = r() * Math.PI * 2, d = 10 + Math.pow(r(), 0.7) * 15, x = place.love.g.x + Math.sin(a) * d, z = place.love.g.z + Math.cos(a) * d;
    if (!freeSpot(x, z, 10) || spots.some(p => Math.abs(p[0] - x) < 1.6 && Math.abs(p[1] - z) < 1.6)) continue;
    spots.push([x, z, 1.0 + r() * 1.0, r()]); n++;
  }
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 1, 6); trunkGeo.translate(0, 0.5, 0);
  const pineGeo = new THREE.ConeGeometry(1, 1, 7); pineGeo.translate(0, 0.5, 0);
  const roundGeo = new THREE.IcosahedronGeometry(1, 1);
  const trunks = new THREE.InstancedMesh(trunkGeo, mat(0x3e2c20), spots.length);
  const pines = new THREE.InstancedMesh(pineGeo, mat(0xffffff, { flatShading: true }), spots.length * 2);
  const rounds = new THREE.InstancedMesh(roundGeo, mat(0xffffff, { flatShading: true }), spots.length);
  let pi = 0, ri = 0;
  spots.forEach(([x, z, s, kind], i) => {
    const y = heightAt(x, z), tall = kind < 0.65;
    dummy.position.set(x, y, z); dummy.rotation.set(0, kind * 6, 0);
    dummy.scale.set(s, (tall ? 1.6 : 2.2) * s, s); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
    if (tall) {
      for (let k = 0; k < 2; k++) {
        dummy.position.set(x, y + (1.2 + k * 1.5) * s, z);
        dummy.scale.set((1.7 - k * 0.5) * s, (2.6 - k * 0.4) * s, (1.7 - k * 0.5) * s);
        dummy.updateMatrix(); pines.setMatrixAt(pi, dummy.matrix);
        pines.setColorAt(pi++, tint.setHSL(0.38 + kind * 0.05, 0.35, 0.16 + kind * 0.06));
      }
    } else {
      dummy.position.set(x, y + 2.8 * s, z); dummy.scale.set(1.6 * s, 1.4 * s, 1.6 * s);
      dummy.updateMatrix(); rounds.setMatrixAt(ri, dummy.matrix);
      rounds.setColorAt(ri++, tint.setHSL(0.28 + kind * 0.08, 0.3, 0.2 + kind * 0.05));
    }
    obstacles.push({ x, z, r: 0.22 * s + 0.22 }); // 줄기 둘레만 막음 → 나무 사이로 매끄럽게 지나감
  });
  pines.count = pi; rounds.count = ri;
  addWind(pines.material, 0.07); addWind(rounds.material, 0.05);
  for (const m of [trunks, pines, rounds]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  simpleTrees.push(trunks, pines, rounds); treeSpots.push(...spots);

  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat(0x6a6a70, { flatShading: true }), 130);
  let k = 0;
  for (let i = 0; i < 900 && k < 80; i++) {
    const a = r() * Math.PI * 2, d = 12 + r() * 165 * K, x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (!freeSpot(x, z, 10)) continue;
    const s = 0.3 + r() * 0.9;
    dummy.position.set(x, heightAt(x, z) + s * 0.2, z); dummy.rotation.set(r() * 3, r() * 3, r() * 3);
    dummy.scale.set(s * 1.3, s * 0.7, s); dummy.updateMatrix(); rocks.setMatrixAt(k++, dummy.matrix);
  }
  rocks.count = k; rocks.castShadow = rocks.receiveShadow = true; scene.add(rocks);

  const bladeGeo = new THREE.ConeGeometry(0.04, 0.32, 3); bladeGeo.translate(0, 0.16, 0);
  const N = coarse ? 3000 : 8000;
  const grass = new THREE.InstancedMesh(bladeGeo, mat(0xffffff), N);
  let gi = 0;
  for (let i = 0; i < N * 3 && gi < N; i++) {
    const a = r() * Math.PI * 2, d = 4 + r() * 100 * K, x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (pathAmount(x, z) > 0.4 || ((Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 6 || seaK(x, z) > 0) && heightAt(x, z) < WATER_Y + 0.15) || inRiver(x, z, 0.3) || inPond(x, z, 0.3)) continue;
    const field = place.work ? sstep(1 - Math.hypot(x - place.work.g.x, z - place.work.g.z) / 22) : 0;
    const hill = HILL ? sstep(1 - Math.hypot(x - HILL.x, z - HILL.z) / HILL.r) : 0;
    const s = (0.5 + r() * 0.8) * (1 + field * 0.9 + hill * 0.5);
    dummy.position.set(x, heightAt(x, z), z); dummy.rotation.set((r() - 0.5) * 0.5, r() * 3, (r() - 0.5) * 0.5);
    dummy.scale.set(s, s, s); dummy.updateMatrix(); grass.setMatrixAt(gi, dummy.matrix);
    grass.setColorAt(gi++, tint.setHSL(0.26 + r() * 0.06 - field * 0.13, 0.35 + field * 0.2, 0.22 + r() * 0.12 + field * 0.12));
  }
  grass.count = gi; grass.receiveShadow = true; scene.add(grass);
  addWind(grass.material, 1.2, 0);
  splitInstances(grass, 30);
}

// 넓게 흩어진 인스턴스(나무·풀·바위)를 구역별로 나눔: 화면·그림자 밖 구역은 그리지 않음
function splitInstances(im, cell = 40) {
  const parent = im.parent || scene, m4 = new THREE.Matrix4(), col = new THREE.Color(), groups = new Map();
  for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m4); const e = m4.elements, key = Math.floor(e[12] / cell) + "," + Math.floor(e[14] / cell); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(i); }
  for (const list of groups.values()) {
    const part = new THREE.InstancedMesh(im.geometry, im.material, list.length);
    list.forEach((i, k) => { im.getMatrixAt(i, m4); part.setMatrixAt(k, m4); if (im.instanceColor) { im.getColorAt(i, col); part.setColorAt(k, col); } });
    part.castShadow = im.castShadow; part.receiveShadow = im.receiveShadow;
    part.computeBoundingSphere(); parent.add(part);
  }
  parent.remove(im);
}

// ---------- 글자 표지 ----------
// 돌탑 표지: 단어는 작게, 사람들이 서로 궁금해할 질문은 크게 (두 줄까지)
function wrapKo(g, text, maxW) {
  const words = text.split(" "), lines = [];
  let cur = "";
  for (const w of words) { const t = cur ? cur + " " + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}
function cairnLabel(c) {
  const tex = canvasTex(768, 300, (g, w, h) => {
    g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "rgba(0,0,0,.8)"; g.shadowBlur = 16;
    g.fillStyle = "#EBC877"; g.font = "600 40px " + FONT; g.fillText(c.word, w / 2, 40);
    g.fillStyle = "#F7F3EA"; g.font = "700 54px " + FONT;
    const lines = wrapKo(g, c.q || c.word, w - 60);
    lines.forEach((ln, i) => g.fillText(ln, w / 2, 112 + i * 66 - (lines.length - 1) * 8));
    if (c.count) { g.fillStyle = "rgba(235,200,119,.85)"; g.font = "500 30px " + FONT; g.fillText("돌 " + c.count + "개", w / 2, 270); }
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  sp.scale.set(4, 1.56, 1);
  return sp;
}
function label(text, { size = 1, color = "#F3F4F8", sub = "", accent = "#EBC877" } = {}) {
  const tex = canvasTex(512, 160, (g, w, h) => {
    g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "rgba(0,0,0,.75)"; g.shadowBlur = 14;
    g.fillStyle = color; g.font = "700 64px " + FONT; g.fillText(text, w / 2, sub ? 62 : h / 2);
    if (sub) { g.fillStyle = accent; g.font = "500 30px " + FONT; g.fillText(sub, w / 2, 122); }
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  sp.scale.set(3.2 * size, 1 * size, 1);
  return sp;
}

// ---------- 돌탑 ----------
const stoneGeo = new THREE.SphereGeometry(1, 22, 14); // 강가의 매끈한 조약돌
{
  const p = stoneGeo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setX(i, x * (1 + 0.08 * z)); } // 살짝 비대칭
  stoneGeo.computeVertexNormals();
}
const stoneMats = [0xc2bcb0, 0xa9a398, 0xd3ccbe, 0x95978f, 0xb7ab9c, 0x8c8781].map(c => mat(c, { roughness: 0.42 }));
const BASE = 3;    // 처음부터 있는 바닥돌
const STACK = 40;  // 쌓이는 높이: 돌이 많이 모인 돌탑일수록 높아짐 (넘으면 주변에 작은 돌무더기)
const falling = [];
const stackS = k => 0.34 * Math.pow(0.972, k);
const stackY = [];
{ let y = 0.3; for (let k = 0; k < STACK; k++) { stackY.push(y); y += (stackS(k) + stackS(k + 1)) * 0.5 * 0.92; } }

function stonePlace(c, i) { // i번째 돌의 자리 (같은 돌탑이면 늘 같은 자리)
  const r = rng(c.id + ":" + i);
  if (c.board) { // 보드의 포스트잇: 7칸 × 5줄, 넘치면 겹쳐 붙임
    const k = Math.max(0, i - BASE), col = k % 7, row = Math.floor(k / 7);
    const x = row < 5 ? -0.75 + col * 0.25 + (r() - 0.5) * 0.04 : (r() - 0.5) * 1.6, yy = row < 5 ? 0.46 - row * 0.23 + (r() - 0.5) * 0.04 : (r() - 0.5) * 1.0;
    return { x, y: yy, z: 0.012 + k * 0.0004, s: [1, 1, 1], ry: (r() - 0.5) * 0.18 };
  }
  if (i < BASE) {
    const a = (i / BASE) * Math.PI * 2 + r();
    return { x: Math.cos(a) * 0.34, y: 0.13, z: Math.sin(a) * 0.34, s: [0.36, 0.17, 0.3], ry: r() * 6 };
  }
  const k = i - BASE;
  if (k < STACK) {
    const s = stackS(k);
    return { x: (r() - 0.5) * 0.06, y: stackY[k], z: (r() - 0.5) * 0.06, s: [s, s * 0.48, s * 0.82], ry: r() * 6 };
  }
  const a = r() * Math.PI * 2, d = 0.8 + r() * 1.2, s = 0.1 + r() * 0.1;
  return { x: Math.cos(a) * d, y: s * 0.35, z: Math.sin(a) * d, s: [s, s * 0.5, s * 0.85], ry: r() * 6 };
}
let stoneShape = stoneGeo; // 블렌더 조약돌이 오면 바뀜
const noteGeo = new THREE.PlaneGeometry(0.21, 0.21), noteMats = [0xf6e27a, 0xf4b6c2, 0xb7e3c6, 0xb9d7f2, 0xf7ead0].map(c => mat(c));
function addStone(c, i, drop) {
  if (c.board) {
    if (i < BASE) { const o = new THREE.Object3D(); o.userData.targetY = 0; c.group.add(o); c.stones.push(o); return; }
    const p = stonePlace(c, i), m = new THREE.Mesh(noteGeo, noteMats[Math.floor(rng(c.id + i)() * noteMats.length)]);
    m.position.set(p.x, p.y, p.z); m.rotation.z = p.ry; m.userData.cairn = c; m.userData.targetY = p.y;
    c.group.add(m); c.stones.push(m); if (drop) popStone(m); return;
  }
  const p = stonePlace(c, i);
  const m = new THREE.Mesh(stoneShape, stoneMats[Math.floor(rng(c.id + i)() * stoneMats.length)]);
  m.scale.set(...p.s); m.rotation.y = p.ry;
  m.position.set(p.x, drop ? p.y + 6 : p.y, p.z);
  m.receiveShadow = true;
  m.userData.cairn = c;
  m.userData.targetY = p.y;
  c.group.add(m);
  c.stones.push(m);
  if (drop) falling.push(m);
}
// '나도 그래'가 쌓이면 돌이 조금씩(최대 1.5배) 커지고 따뜻한 빛을 띰
const warmMats = [0.18, 0.38, 0.6].map(e => mat(0xf1dcae, { emissive: 0xc98a3b, emissiveIntensity: e }));
function metooLook(m) { return { f: 1 + 0.5 * (1 - Math.exp(-m / 6)), mat: m >= 12 ? warmMats[2] : m >= 5 ? warmMats[1] : m >= 1 ? warmMats[0] : null }; }
function applyMetoo(c) {
  const notes = (window.ROOM_NOTES && window.ROOM_NOTES(c.id)) || [];
  notes.forEach((n, k) => {
    const mesh = c.stones[BASE + k];
    if (!mesh) return;
    const p = stonePlace(c, BASE + k), L = metooLook(n.m || 0);
    mesh.scale.set(p.s[0] * L.f, p.s[1] * L.f, p.s[2] * L.f);
    if (!mesh.userData.baseMat) mesh.userData.baseMat = mesh.material;
    if (mesh.material !== glowStone) mesh.material = L.mat || mesh.userData.baseMat;
  });
}
function popStone(mesh) {
  const s0 = mesh.scale.clone(); let k = 0;
  const step = () => { k += 0.04; mesh.scale.copy(s0).multiplyScalar(1 + Math.sin(Math.min(k, 1) * Math.PI) * 0.3); if (k < 1) requestAnimationFrame(step); else mesh.scale.copy(s0); };
  step();
}
function placeLabel(c) {
  if (c.board) return;
  const top = c.stones[Math.min(c.stones.length, BASE + STACK) - 1];
  c.label.position.y = top.userData.targetY + 1.5 + (c.stagger || 0); // 이웃 돌탑 표지와 겹치지 않게 높이를 엇갈림
}
function refreshLabel(c) {
  const old = c.label;
  const sp = cairnLabel(c);
  sp.position.copy(old.position);
  sp.material.opacity = old.material.opacity;
  sp.scale.copy(old.scale); sp.visible = old.visible; sp.material.depthTest = old.material.depthTest; sp.renderOrder = old.renderOrder;
  c.group.remove(old); old.material.map.dispose(); old.material.dispose();
  c.group.add(sp); c.label = sp;
}
function setCount(c, n) {
  n = Math.min(n, 400);
  while (c.stones.length - BASE < n) addStone(c, c.stones.length, false);
  while (c.stones.length - BASE > n) c.group.remove(c.stones.pop());
  c.count = n;
  refreshLabel(c);
  placeLabel(c);
}

const clickable = [];
const INSIDE = { cozy: true }; // 오두막 안 벽난로 곁에 놓는 돌탑
for (const g of groups) {
  const gl = label(g.name, { size: 2.2, color: "#" + g.color.getHexString() });
  gl.position.set(g.x, heightAt(g.x, g.z) + 7.5, g.z);
  scene.add(gl);
  g.label = gl;
  const glow = vlight(g.color, 14, 22, 1.6);
  glow.position.set(g.x, heightAt(g.x, g.z) + 3.5, g.z);
  g.glow = glow;
  const outside = g.words.filter(w => !INSIDE[w.id]);
  g.words.forEach(w => { // 돌탑: 숲 가운데를 바라보는 반원 (INSIDE는 오두막 안에 따로 놓음)
    const i = Math.max(0, outside.indexOf(w));
    const a = g.angle + Math.PI + (i - (outside.length - 1) / 2) * 0.6;
    const x = g.x + Math.sin(a) * 6, z = g.z - Math.cos(a) * 6;
    const grp = new THREE.Group();
    grp.position.set(x, heightAt(x, z), z);
    scene.add(grp);
    const c = { id: w.id, word: w.word, q: w.q, btn: w.btn, x, z, group: grp, stones: [], count: 0, g };
    c.label = cairnLabel(c);
    c.stagger = INSIDE[w.id] ? 0 : (i % 2) * 1.25;
    if (INSIDE[w.id]) { c.inCabin = true; c.board = true; c.label.scale.multiplyScalar(0.27); c.label.visible = false; c.label.material.depthTest = false; c.label.renderOrder = 5; }
    c.label.position.set(0, 1.8 + c.stagger, 0);
    grp.add(c.label);
    for (let k = 0; k < BASE; k++) addStone(c, k, false);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 5, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 2.5; hit.userData.cairn = c; grp.add(hit);
    if (c.board) { hit.scale.set(0.85, 0.27, 0.05); hit.position.y = 0; }
    clickable.push(hit);
    if (!c.inCabin) obstacles.push({ x, z, r: 0.9 });
    cairns.push(c);
  });
}
const cairnById = Object.fromEntries(cairns.map(c => [c.id, c]));

// ---------- 빈터마다 모닥불과 통나무 의자 (쉬기를 누르면 가까운 자리에 앉음) ----------
const fires = [], seats = [], seatLogs = [];
const flameTex = canvasTex(64, 128, (g, w, h) => {
  const grd = g.createRadialGradient(w / 2, h * 0.72, 2, w / 2, h * 0.6, h * 0.5);
  grd.addColorStop(0, "rgba(255,250,220,1)"); grd.addColorStop(0.25, "rgba(255,200,90,.95)"); grd.addColorStop(0.6, "rgba(240,110,40,.5)"); grd.addColorStop(1, "rgba(200,60,20,0)");
  g.fillStyle = grd;
  g.beginPath(); g.moveTo(w / 2, 4); g.quadraticCurveTo(w * 0.95, h * 0.6, w / 2, h - 4); g.quadraticCurveTo(w * 0.05, h * 0.6, w / 2, 4); g.fill();
});
const emberTex = canvasTex(32, 32, (g, w) => { const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); grd.addColorStop(0, "rgba(255,210,120,1)"); grd.addColorStop(1, "rgba(255,120,40,0)"); g.fillStyle = grd; g.fillRect(0, 0, w, w); });
function addFire(x, z, light, seatAngles) {
  const y = heightAt(x, z), grp = new THREE.Group();
  grp.position.set(x, y, z);
  const ring = stoneMats[1], r = rng("fire" + x);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, m = new THREE.Mesh(stoneShape, stoneMats[i % stoneMats.length]);
    m.position.set(Math.cos(a) * 0.75, 0.08, Math.sin(a) * 0.75); m.scale.set(0.2, 0.13, 0.17); m.rotation.y = r() * 6;
    grp.add(m);
  }
  const logMat = mat(0x5a3e28, { roughness: 0.95 }), charMat = mat(0x2a1c14, { roughness: 1 });
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.0, 6), i ? logMat : charMat);
    l.rotation.z = Math.PI / 2 - 0.35; l.rotation.y = (i / 3) * Math.PI * 2; l.position.y = 0.2; grp.add(l);
  }
  const flames = [];
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    f.position.set((i - 1) * 0.16, 0.6, (i % 2) * 0.1); grp.add(f); flames.push(f);
  }
  const N = 24, ep = new Float32Array(N * 3), seed = [];
  for (let i = 0; i < N; i++) seed.push({ t: r() * 3, s: 0.6 + r() * 0.8, a: r() * 6 });
  const eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.BufferAttribute(ep, 3));
  const embers = new THREE.Points(eg, new THREE.PointsMaterial({ map: emberTex, size: 0.12, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  grp.add(embers);
  scene.add(grp);
  if (light) { light.position.set(x, y + 1.3, z); light.color.lerp(new THREE.Color(0xff9a4a), 0.65); light.distance = 18; }
  const logGeo = new THREE.CylinderGeometry(0.28, 0.3, 2.0, 10);
  for (const a of seatAngles) { // 불을 바라보는 통나무
    const sx = x + Math.sin(a) * 2.4, sz = z + Math.cos(a) * 2.4;
    const log = new THREE.Mesh(logGeo, logMat);
    log.rotation.z = Math.PI / 2; log.rotation.y = a;
    log.position.set(sx, heightAt(sx, sz) + 0.26, sz); log.castShadow = log.receiveShadow = true;
    log.userData.seat = a; seatLogs.push(log);
    scene.add(log);
    seats.push({ x: x + Math.sin(a) * 2.15, z: z + Math.cos(a) * 2.15, face: a, fire: { x, z } });
  }
  obstacles.push({ x, z, r: 0.9 });
  fires.push({ x, z, flames, embers, ep, seed, N, light, base: light ? light.intensity : 0 });
}
for (const g of groups) addFire(g.x, g.z, g.glow, [g.angle - 0.45, g.angle + 0.45]); // 돌탑 반대편(바깥쪽)에 의자

// ---------- 장소마다 하나씩: 오두막, 돌담길, 골짜기 바위, 전망대 ----------
let cabinGroup = null, cabinRoof = null, cabinFlames = [], cabinInside = 0, fireSit = 0, boardLook = 0;
if (CABIN) { // 배움의 오두막: 안으로 들어갈 수 있는 통나무집 (벽난로, 흔들의자, 차려진 식탁, 침대, 책장)
  const W = CABIN.W, D = CABIN.D, H = 3;
  let fy = -Infinity, fmin = Infinity;
  for (const [lx, lz] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2], [0, 0], [0, D / 2 + 1]]) { const [x, z] = cabinWorld(lx, lz); const h = heightAt(x, z); fy = Math.max(fy, h); fmin = Math.min(fmin, h); }
  const S = CABIN.S, y = fy + 0.1; CABIN.floor = y + 0.06 * S;
  const g = new THREE.Group(); g.position.set(CABIN.x, y, CABIN.z); g.rotation.y = CABIN.rot; g.scale.setScalar(S); cabinGroup = g;
  const M = c => mat(c), logM = M(0x8a5c36), logD = M(0x6e4628), darkM = M(0x4e3420), roofM = mat(0x5a3a2a, { flatShading: true }), stoneM = mat(0x8a837a, { flatShading: true });
  const oak = M(0xb3814e), oakL = M(0xc79a63), walnut = M(0x7a5234), linen = M(0xe9dcc3), wool = M(0xb9a07a);
  const box = (w, h, d, m, x, yy, z, ry = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, yy, z); o.rotation.y = ry; g.add(o); return o; };
  const cyl = (rt, rb, h, m, x, yy, z, seg = 10) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); o.position.set(x, yy, z); g.add(o); return o; };
  const ball = (r, m, x, yy, z, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), m); o.position.set(x, yy, z); o.scale.set(sx, sy, sz); g.add(o); return o; };
  // 바닥과 주춧돌: 색이 조금씩 다른 나무 널
  const fh = (y - fmin) / S + 0.12; box(W + 0.3, fh, D + 0.3, stoneM, 0, -fh / 2 + 0.02, 0);
  { const planks = [M(0xb07a48), M(0xa06c3e), M(0xbb8652)], n = 12; for (let i = 0; i < n; i++) box(W, 0.12, D / n - 0.015, planks[i % 3], 0, 0, -D / 2 + (i + 0.5) * D / n); }
  // 벽: 통나무를 쌓은 모양, 앞쪽(마을 쪽)에 문
  const T = 0.24, door = 1.5;
  const wallLogs = (len, x, z, ry, from = -len / 2, to = len / 2) => {
    for (let k = 0; k < 9; k++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, to - from, 7), k % 2 ? logM : logD); l.rotation.z = Math.PI / 2; l.position.set((from + to) / 2, 0.2 + k * 0.33, 0); const p = new THREE.Group(); p.position.set(x, 0, z); p.rotation.y = ry; p.add(l); g.add(p); }
  };
  wallLogs(W + 0.3, 0, -D / 2, 0);                                  // 뒷벽
  wallLogs(D + 0.3, -W / 2, 0, Math.PI / 2); wallLogs(D + 0.3, W / 2, 0, Math.PI / 2); // 옆벽
  wallLogs(W + 0.3, 0, D / 2, 0, -W / 2 - 0.15, -door / 2);         // 앞벽 왼쪽
  wallLogs(W + 0.3, 0, D / 2, 0, door / 2, W / 2 + 0.15);           // 앞벽 오른쪽
  box(door + 0.2, 0.75, 0.32, logD, 0, H - 0.25, D / 2);            // 문 위
  const doorM = M(0x4a3020); const dpanel = box(0.08, 2.1, door - 0.1, doorM, -door / 2 - 0.05, 1.1, D / 2 + 0.6); dpanel.rotation.y = 0.0; // 활짝 열린 문
  // 창 (따뜻한 불빛)
  const winM = new THREE.MeshBasicMaterial({ color: 0xffcf7a });
  for (const [x, z, ry] of [[-W / 2 - 0.02, -0.4, -Math.PI / 2], [W / 2 + 0.02, -0.4, Math.PI / 2], [2.1, D / 2 + 0.02, 0]]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.75), winM); w.position.set(x, 1.65, z); w.rotation.y = ry; g.add(w); }
  // 지붕 (안에 들어가면 사라짐)
  cabinRoof = new THREE.Group(); g.add(cabinRoof);
  for (const side of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(W + 0.9, 0.2, D / 2 / Math.cos(0.55) + 0.7), roofM); r.position.set(0, H + 0.95, side * D / 4); r.rotation.x = side * 0.55; cabinRoof.add(r); }
  const tri = new THREE.Shape(); tri.moveTo(-D / 2 - 0.15, 0); tri.lineTo(D / 2 + 0.15, 0); tri.lineTo(0, 1.75); tri.lineTo(-D / 2 - 0.15, 0);
  for (const sx of [-1, 1]) { const gb = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.22, bevelEnabled: false }), logM); gb.rotation.y = Math.PI / 2; gb.position.set(sx * W / 2 - 0.11, H, 0); cabinRoof.add(gb); }
  const chim = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.6, 0.7), stoneM); chim.position.set(1.8, H + 1.3, -D / 2 + 0.35); cabinRoof.add(chim);
  // 벽난로: 돌 화덕에 두꺼운 나무 선반, 옆에 장작더미
  const FX = 1.8, FZ = -D / 2 + 0.4;
  box(1.8, 1.5, 0.7, stoneM, FX, 0.75, FZ);
  box(1.0, 0.85, 0.3, M(0x1a1210), FX, 0.5, FZ + 0.25);
  box(2.3, 0.22, 0.8, walnut, FX, 1.6, FZ + 0.05);                  // 나무 선반
  for (const dx of [-1.05, 1.05]) box(0.22, 1.5, 0.3, walnut, FX + dx, 0.75, FZ + 0.25); // 나무 기둥
  box(1.4, 1.3, 0.5, logD, FX, 2.35, FZ - 0.05);                   // 굴뚝 위 나무판
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.7, 6), logD); l.rotation.z = Math.PI / 2; l.rotation.y = i * 0.5; l.position.set(FX, 0.22, FZ + 0.35); g.add(l); }
  for (let i = 0; i < 3; i++) { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: [0xffb050, 0xff8a3a, 0xffd480][i], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); f.position.set(FX + (i - 1) * 0.2, 0.5, FZ + 0.42); f.scale.set(0.45, 0.8, 1); g.add(f); cabinFlames.push(f); }
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4 - r; k++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 7), k % 2 ? logM : oakL); l.rotation.x = Math.PI / 2; l.position.set(FX + 1.35 + (k - (3 - r) / 2) * 0.2 * 0.5, 0.1 + r * 0.18, FZ + 0.45); g.add(l); } // 장작
  cyl(0.09, 0.08, 0.2, oakL, FX - 0.75, 1.81, FZ + 0.05, 10); cyl(0.07, 0.07, 0.16, walnut, FX + 0.7, 1.79, FZ + 0.05, 10); // 선반 위 나무 단지
  box(0.5, 0.36, 0.06, oak, FX, 1.9, FZ - 0.2);                     // 선반 위 작은 액자
  // 러그와 나무 흔들의자
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.3, 28), M(0xcdb48c)); rug.rotation.x = -Math.PI / 2; rug.position.set(FX, 0.075, -0.4); rug.scale.set(1.25, 1, 1); g.add(rug);
  const rug2 = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 28), M(0x8a6a48)); rug2.rotation.x = -Math.PI / 2; rug2.position.set(FX, 0.08, -0.4); rug2.scale.set(1.25, 1, 1); g.add(rug2);
  const AX = FX + 0.2, AZ = 0.55;
  box(0.86, 0.1, 0.78, oak, AX, 0.5, AZ);                             // 앉는 판
  for (let k = 0; k < 5; k++) box(0.08, 0.95, 0.06, oak, AX - 0.32 + k * 0.16, 1.0, AZ + 0.36); // 등받이 살
  box(0.92, 0.08, 0.1, walnut, AX, 1.5, AZ + 0.36);
  for (const sx of [-1, 1]) { box(0.08, 0.06, 0.8, walnut, AX + sx * 0.45, 0.82, AZ); box(0.06, 0.32, 0.06, oak, AX + sx * 0.45, 0.66, AZ - 0.35); for (const dz of [-0.33, 0.33]) box(0.06, 0.45, 0.06, oak, AX + sx * 0.4, 0.25, AZ + dz);
    for (let t = -3; t <= 3; t++) { const a = t * 0.11, rk = box(0.06, 0.05, 0.19, walnut, AX + sx * 0.4, 0.03 + (1 - Math.cos(a)) * 1.6, AZ + Math.sin(a) * 1.6); rk.rotation.x = a; } } // 흔들 받침(바닥에 닿는 둥근 다리)
  box(0.72, 0.1, 0.62, linen, AX, 0.6, AZ - 0.04);
  const blanket = box(0.7, 0.05, 0.55, wool, AX + 0.05, 1.05, AZ + 0.28); blanket.rotation.x = -0.25;
  box(0.55, 0.06, 0.45, oakL, AX + 0.9, 0.36, AZ - 0.9); for (const [dx, dz] of [[-0.22, -0.17], [0.22, -0.17], [-0.22, 0.17], [0.22, 0.17]]) box(0.05, 0.33, 0.05, walnut, AX + 0.9 + dx, 0.17, AZ - 0.9 + dz); // 나무 발판
  cyl(0.16, 0.13, 0.3, oak, AX - 0.85, 0.15, AZ - 0.2, 12); cyl(0.165, 0.165, 0.03, walnut, AX - 0.85, 0.24, AZ - 0.2, 12); // 나무 들통
  // 원목 식탁과 음식
  const TX = -1.7, TZ = 0.5, tableM = walnut;
  box(1.8, 0.1, 1.1, oak, TX, 0.82, TZ);
  for (let k = 0; k < 4; k++) box(1.8, 0.005, 0.01, walnut, TX, 0.872, TZ - 0.41 + k * 0.275); // 상판 이음매
  for (const [dx, dz] of [[-0.8, -0.45], [0.8, -0.45], [-0.8, 0.45], [0.8, 0.45]]) box(0.1, 0.8, 0.1, walnut, TX + dx, 0.4, TZ + dz);
  box(1.6, 0.012, 0.38, linen, TX, 0.876, TZ);                         // 리넨 러너
  const ty = 0.9;
  box(0.7, 0.04, 0.32, oakL, TX - 0.35, ty - 0.005, TZ - 0.15);       // 나무 도마
  ball(0.2, M(0xc9893a), TX - 0.45, ty + 0.08, TZ - 0.15, 1.5, 0.6, 0.8);                  // 빵
  for (const dx of [-0.6, -0.3]) box(0.04, 0.1, 0.2, M(0xe8c48a), TX + dx + 0.42, ty + 0.06, TZ - 0.15); // 빵 조각
  for (const [dx, dz] of [[0.35, -0.3], [0.35, 0.3]]) { cyl(0.16, 0.11, 0.1, oakL, TX + dx, ty + 0.05, TZ + dz, 14); cyl(0.145, 0.145, 0.02, M(0xd8762e), TX + dx, ty + 0.095, TZ + dz, 14); cyl(0.012, 0.012, 0.22, walnut, TX + dx + 0.1, ty + 0.13, TZ + dz, 5).rotation.z = 0.8; } // 나무 그릇 수프와 숟가락
  cyl(0.2, 0.2, 0.04, walnut, TX - 0.1, ty + 0.02, TZ + 0.25, 16);  // 나무 받침
  cyl(0.16, 0.16, 0.15, M(0xf3e6cc), TX - 0.1, ty + 0.115, TZ + 0.25, 16); cyl(0.162, 0.162, 0.03, M(0xa8563a), TX - 0.1, ty + 0.2, TZ + 0.25, 16); // 케이크
  cyl(0.2, 0.09, 0.09, oak, TX - 0.55, ty + 0.045, TZ + 0.3, 14);                  // 나무 과일 그릇
  for (const [dx, dz, c] of [[-0.05, 0, 0xc8302a], [0.06, 0.04, 0xd8a028], [0, -0.06, 0x7aa83a], [0.05, -0.05, 0xc8302a]]) ball(0.06, M(c), TX - 0.55 + dx, ty + 0.12, TZ + 0.3 + dz);
  ball(0.13, M(0xd9cbb0), TX + 0.05, ty + 0.12, TZ - 0.32, 1, 0.85, 1); cyl(0.02, 0.03, 0.16, M(0xd9cbb0), TX + 0.2, ty + 0.15, TZ - 0.32, 6).rotation.z = -0.9; // 찻주전자
  for (const dx of [-0.25, 0.65]) cyl(0.05, 0.045, 0.1, oakL, TX + dx, ty + 0.05, TZ - 0.42, 10); // 나무 잔
  cyl(0.06, 0.07, 0.04, walnut, TX + 0.75, ty + 0.02, TZ + 0.05, 10); cyl(0.04, 0.04, 0.2, M(0xf6efd8), TX + 0.75, ty + 0.12, TZ + 0.05, 8); // 초
  const candle = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: 0xffcf80, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); candle.position.set(TX + 0.75, ty + 0.29, TZ + 0.05); candle.scale.set(0.1, 0.18, 1); g.add(candle); cabinFlames.push(candle);
  for (const [dx, dz] of [[0, -0.85], [0, 0.85]]) { box(0.48, 0.06, 0.48, oakL, TX + dx, 0.48, TZ + dz); for (let k = 0; k < 3; k++) box(0.06, 0.55, 0.04, oakL, TX + dx - 0.16 + k * 0.16, 0.78, TZ + dz + (dz < 0 ? -0.22 : 0.22)); box(0.5, 0.06, 0.05, walnut, TX + dx, 1.06, TZ + dz + (dz < 0 ? -0.22 : 0.22)); for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) box(0.05, 0.46, 0.05, walnut, TX + dx + lx, 0.23, TZ + dz + lz); }
  // 원목 침대 (뒤쪽 왼편)
  const BX = -2.3, BZ = -1.5;
  box(2.0, 0.36, 1.3, oak, BX, 0.22, BZ); box(1.9, 0.18, 1.2, linen, BX, 0.48, BZ);
  box(1.25, 0.09, 1.25, M(0xc89a5a), BX + 0.33, 0.6, BZ); box(0.42, 0.14, 0.8, M(0xf3ecdf), BX - 0.7, 0.62, BZ);
  for (let k = 0; k < 3; k++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.4, 7), k % 2 ? logM : oakL); l.rotation.x = Math.PI / 2; l.position.set(BX - 1.02, 0.45 + k * 0.17, BZ); g.add(l); } // 통나무 머리판
  for (const dz of [-0.62, 0.62]) cyl(0.07, 0.07, 1.05, walnut, BX - 1.02, 0.52, BZ + dz, 7);
  // 원목 책장 (왼쪽 벽)
  const SX = -W / 2 + 0.3, SZ = 1.4;
  box(0.4, 2.2, 1.4, oak, SX, 1.1, SZ);
  const bookC = [0x8a5a3b, 0x5a6a4a, 0xc9a24b, 0x7a4a32, 0x9a8a6a, 0xd8d0c0], br = rng("books");
  for (let shelf = 0; shelf < 4; shelf++) { box(0.42, 0.04, 1.36, walnut, SX + 0.02, 0.3 + shelf * 0.5, SZ); let zz = SZ - 0.6; while (zz < SZ + 0.55) { const w = 0.06 + br() * 0.06, h = 0.28 + br() * 0.14; box(0.26, h, w, M(bookC[Math.floor(br() * 6)]), SX + 0.06, 0.32 + shelf * 0.5 + h / 2, zz + w / 2); zz += w + 0.01; } }
  // 나무 등과 원목 화분
  cyl(0.01, 0.01, 0.8, darkM, TX, H - 0.4, TZ, 4);
  cyl(0.06, 0.22, 0.18, walnut, TX, H - 0.78, TZ, 10);
  const lampG = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: 0xffd28a, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })); lampG.position.set(TX, H - 0.92, TZ); lampG.scale.set(0.5, 0.6, 1); g.add(lampG);
  ball(0.1, new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), TX, H - 0.9, TZ);
  box(0.36, 0.32, 0.36, oak, W / 2 - 0.5, 0.16, D / 2 - 0.5); ball(0.32, M(0x5a7a3a), W / 2 - 0.5, 0.6, D / 2 - 0.5, 1, 1.2, 1);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  rug.castShadow = rug2.castShadow = false;
  mergeStatic(g, o => { for (let q = o; q; q = q.parent) if (q === cabinRoof) return true; return false; });
  mergeStatic(cabinRoof);
  scene.add(g);
  // 불빛: 벽난로와 등
  const toW = (lx, lz, yy) => { const [x, z] = cabinWorld(lx, lz); return new THREE.Vector3(x, y + yy * S, z); };
  vlight(0xff9a4a, 16, 9 * S, 1.5).position.copy(toW(FX, FZ + 1.0, 0.9));
  vlight(0xffd28a, 10, 8 * S, 1.6).position.copy(toW(TX, TZ, H - 1.0));
  vlight(0xffc070, 8, 10 * S, 1.5).position.copy(toW(0, D / 2 + 1.5, 1.8));
  // 벽과 가구는 막힘 (문만 열려 있음)
  const wallDots = (ax, az, bx, bz, gap) => { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.45); for (let i = 0; i <= n; i++) { const lx = ax + (bx - ax) * i / n, lz = az + (bz - az) * i / n; if (gap && Math.abs(lx) < door / 2 + 0.05) continue; const [x, z] = cabinWorld(lx, lz); obstacles.push({ x, z, r: 0.28 * S, wall: true }); } };
  wallDots(-W / 2, -D / 2, W / 2, -D / 2); wallDots(-W / 2, -D / 2, -W / 2, D / 2); wallDots(W / 2, -D / 2, W / 2, D / 2); wallDots(-W / 2, D / 2, W / 2, D / 2, true);
  for (const [lx, lz, r] of [[TX, TZ, 0.75], [TX - 0.5, TZ, 0.6], [TX + 0.5, TZ, 0.6], [BX, BZ, 0.75], [BX - 0.5, BZ, 0.6], [SX, SZ, 0.6], [FX, FZ, 0.9], [AX, AZ, 0.5]]) { const [x, z] = cabinWorld(lx, lz); obstacles.push({ x, z, r: r * S, wall: true }); }
  // 흔들의자에서 R(쉬기): 벽난로를 바라보며 앉음
  { const [sx, sz] = cabinWorld(AX, AZ - 0.1), [fx, fz] = cabinWorld(FX, FZ); CABIN.seat = { x: sx, z: sz, face: Math.atan2(-(fx - sx), -(fz - sz)), fire: { x: fx, z: fz }, cabin: true }; seats.push(CABIN.seat); }
  // 벽난로 곁의 '아늑함' 돌탑
  const cz = cairns.find(c => c.inCabin);
  if (cz) { // 침대와 벽난로 사이 벽에 포스트잇 보드
    const bx = -0.25, [x, z] = cabinWorld(bx, -D / 2 + 0.55); cz.x = x; cz.z = z; CABIN.cairn = cz;
    scene.remove(cz.group); g.add(cz.group); // 보드는 합치지 않음 (포스트잇이 늘어남)
    cz.group.position.set(bx, 1.3, -D / 2 + 0.2); cz.group.rotation.set(0, 0, 0);
    const cork = new THREE.Mesh(new THREE.PlaneGeometry(1.86, 1.26), M(0xb98a5a)); cork.position.z = 0.005; cz.group.add(cork);
    for (const [w, h, px, py] of [[2.0, 0.08, 0, 0.67], [2.0, 0.08, 0, -0.67], [0.08, 1.42, -0.97, 0], [0.08, 1.42, 0.97, 0]]) { const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), walnut); f.position.set(px, py, 0.02); cz.group.add(f); }
    cz.label.position.set(0, 0.95, 0.05);
  }
  const sign = label("배움의 오두막", { size: 1.1 }); const [sgx, sgz] = cabinWorld(0, D / 2 + 0.6); sign.position.set(sgx, y + H * S + 2.4, sgz); scene.add(sign);
}
function updateCabin(dt, t) {
  if (!CABIN) return;
  const inside = !world.star && inCabin(state.x, state.z, 0.2) && action.alt < 2.5;
  cabinInside += ((inside ? 1 : 0) - cabinInside) * Math.min(1, dt * 4);
  if (cabinRoof) cabinRoof.visible = cabinInside < 0.5;
  if (CABIN.cairn) CABIN.cairn.label.visible = cabinInside > 0.3;
  const sitting = action.seated && cabinInside > 0.5;
  fireSit += ((sitting ? 1 : 0) - fireSit) * Math.min(1, dt * 3);
  const atBoard = CABIN.cairn && cabinInside > 0.5 && Math.hypot(CABIN.cairn.x - state.x, CABIN.cairn.z - state.z) < 4.5;
  boardLook += ((atBoard ? 1 : 0) - boardLook) * Math.min(1, dt * 3); // 보드 앞에선 벽을 보도록 시점을 낮춤
  cabinFlames.forEach((f, i) => { const k = reduce ? 1 : 0.85 + Math.sin(t * (9 + i * 2.3) + i) * 0.1 + Math.sin(t * 17 + i * 3) * 0.06; f.scale.y = (i < 3 ? 0.8 : 0.18) * k; f.material.opacity = 0.75 + (k - 0.85); });
}
if (LANE) { // 기억의 옛길: 낮은 돌담이 길을 따라 이어짐
  const P = LANE, wallGeo = new THREE.DodecahedronGeometry(0.42, 0), r = rng("lane");
  const spots = [];
  for (let sv = -(LANE_L - 2); sv <= LANE_L - 2; sv += 0.55) {
    if (Math.abs(sv) < 9) continue; // 빈터는 비움
    const o = 2.5 + Math.sin(sv * 0.13) * 2;
    for (const side of [-1, 1]) for (let k = 0; k < 2; k++) {
      const off = o + side * 2.3;
      const x = P.g.x + P.ux * off + P.tx * sv, z = P.g.z + P.uz * off + P.tz * sv;
      if (r() < 0.12) continue;
      spots.push([x, z, k]);
    }
  }
  const im = new THREE.InstancedMesh(wallGeo, mat(0xffffff, { flatShading: true }), spots.length), d = new THREE.Object3D(), c = new THREE.Color();
  spots.forEach(([x, z, k], i) => {
    d.position.set(x, heightAt(x, z) + 0.2 + k * 0.42, z); d.rotation.set(r() * 3, r() * 3, r() * 3);
    const s2 = 0.8 + r() * 0.5; d.scale.set(s2, s2 * 0.75, s2); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
    im.setColorAt(i, c.setHSL(0.08, 0.08, 0.32 + r() * 0.14));
  });
  im.castShadow = im.receiveShadow = true; scene.add(im);
}
{ // 골짜기와 전망대의 바위
  const rockGeo = new THREE.DodecahedronGeometry(1, 0), r = rng("rocks2"), list = [];
  if (VALLEY) for (let i = 0; i < 26; i++) { const a = r() * Math.PI * 2, dd = 15 + r() * 14; list.push([VALLEY.x + Math.sin(a) * dd, VALLEY.z + Math.cos(a) * dd, 0.8 + r() * 1.6]); }
  if (LOOKOUT) for (let i = 0; i < 20; i++) { const a = r() * Math.PI * 2, dd = 13 + r() * 6; list.push([LOOKOUT.x + Math.sin(a) * dd, LOOKOUT.z + Math.cos(a) * dd, 1 + r() * 1.8]); }
  const im = new THREE.InstancedMesh(rockGeo, mat(0xffffff, { flatShading: true }), list.length), d = new THREE.Object3D(), c = new THREE.Color();
  list.forEach(([x, z, sc], i) => {
    if (place.heart && Math.hypot(x - place.heart.g.x, z - place.heart.g.z) < 12) sc *= 0.4;
    d.position.set(x, heightAt(x, z) + sc * 0.25, z); d.rotation.set(r() * 3, r() * 3, r() * 3); d.scale.set(sc * 1.2, sc * 0.8, sc); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
    im.setColorAt(i, c.setHSL(0.66, 0.06, 0.34 + r() * 0.12));
    if (sc > 0.9) obstacles.push({ x, z, r: sc * 0.9 });
  });
  im.castShadow = im.receiveShadow = true; scene.add(im);
}
{ // 나루터 앞 물가에도 작은 불
  const light = vlight(0xff9a4a, 10, 16, 1.6);
  addFire(-4.2, DOCK.z0 - 1.5, light, [-Math.PI / 2 - 0.2, Math.PI - 0.3]);
}
function updateFires(dt, t) {
  for (const f of fires) {
    const near = Math.abs(f.x - state.x) < 60 && Math.abs(f.z - state.z) < 60;
    if (!near) continue;
    f.flames.forEach((fl, i) => {
      const k = 1 + Math.sin(t * (9 + i * 2.3) + i) * 0.12 + Math.sin(t * 17 + i * 3) * 0.06;
      fl.scale.set(0.55 * k * (1 - i * 0.12), 1.15 * k * (1 - i * 0.1), 1);
      fl.position.y = 0.55 + (k - 1) * 0.3;
      fl.material.rotation = Math.sin(t * 3 + i) * 0.08;
    });
    for (let i = 0; i < f.N; i++) {
      const q = f.seed[i], life = (t * q.s * 0.5 + q.t) % 1.6;
      f.ep.set([Math.sin(q.a + t * 0.8) * 0.15 * life, 0.5 + life * 1.6, Math.cos(q.a + t * 0.7) * 0.15 * life], i * 3);
    }
    f.embers.geometry.attributes.position.needsUpdate = true;
    if (f.light) f.light.intensity = (f.base || 12) * (0.85 + Math.sin(t * 11 + f.x) * 0.08 + Math.sin(t * 23) * 0.05);
  }
}

// 가운데 안내판
{
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.5, 0.35), mat(0x6b5a48, { flatShading: true }));
  sign.position.set(-3.2, heightAt(-3.2, 1.5) + 0.9, 1.5); sign.rotation.y = 0.45; sign.castShadow = true; scene.add(sign);
  const tex = canvasTex(1024, 560, (g, w) => {
    g.fillStyle = "#3a2f25"; g.fillRect(0, 0, w, 560);
    g.fillStyle = "#EBC877"; g.textAlign = "center"; g.font = "700 92px " + FONT; g.fillText("사색의 숲", w / 2, 150);
    g.fillStyle = "#EDE6DA"; g.font = "500 46px " + FONT;
    ["가치마다 돌탑이 하나씩 있어요.", "돌 하나는 한 사람의 정의예요."].forEach((t, i) => g.fillText(t, w / 2, 290 + i * 80));
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.3), new THREE.MeshLambertMaterial({ map: tex }));
  face.position.set(0, 0, 0.18); sign.add(face);
  obstacles.push({ x: -3.2, z: 1.5, r: 1.4 });
}

// 나루터
const dockLights = [];
let boat = null, lakeWater = null, waterGlints = null;
const lampReflections = [];
{
  const wood = mat(0x7a5a3c, { roughness: 0.8 }), dark = mat(0x4a3424, { roughness: 0.9 });
  // 물
  const wg = new THREE.CircleGeometry(LAKE.r + 6, 64);
  wg.rotateX(-Math.PI / 2);
  lakeWater = new THREE.Mesh(wg, new THREE.MeshPhongMaterial({ color: 0x1b3352, specular: 0x6a86b0, shininess: 70, transparent: true, opacity: 0.9 }));
  lakeWater.scale.z = 1 / 1.1;
  lakeWater.position.set(LAKE.x, WATER_Y, LAKE.z);
  lakeWater.receiveShadow = true;
  // 물 위에 반짝이는 별빛
  const GL = 160, gp = new Float32Array(GL * 3), r = rng("glint");
  for (let i = 0; i < GL; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (LAKE.r - 2);
    gp.set([LAKE.x + Math.cos(a) * d, WATER_Y + 0.03, LAKE.z + Math.sin(a) * d / 1.1], i * 3);
  }
  const gg = new THREE.BufferGeometry();
  gg.setAttribute("position", new THREE.BufferAttribute(gp, 3));
  gg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(GL * 3), 3));
  waterGlints = new THREE.Points(gg, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(waterGlints);
  scene.add(lakeWater);
}
// 책임의 강가: 언덕 사이로 흐르는 강 (물결이 한쪽으로 흘러감)
let riverTex = null;
if (RIVER) {
  riverTex = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = "#28507e"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const y = Math.random() * h, x = Math.random() * w, L = 20 + Math.random() * 60;
      g.strokeStyle = `rgba(190,220,255,${0.08 + Math.random() * 0.2})`; g.lineWidth = 1 + Math.random() * 1.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + L, y + (Math.random() - 0.5) * 3); g.stroke();
    }
  });
  riverTex.wrapS = riverTex.wrapT = THREE.RepeatWrapping;
  const steps = 90, W = RIVER.half + 0.8, posA = [], uvA = [], idx = [];
  for (let i = 0; i <= steps; i++) {
    const sv = -RIVER.len - 4 + (i / steps) * (RIVER.len + 4) * 2;
    const [cx, cz] = riverCenter(sv), [nx2, nz2] = riverCenter(sv + 0.5);
    let dx = nx2 - cx, dz = nz2 - cz; const L = Math.hypot(dx, dz); dx /= L; dz /= L;
    const fade = sstep((RIVER.len + 6 - Math.abs(sv)) / 12);
    const y = heightAt(cx, cz) + 1.15 * fade - 0.3 * (1 - fade);
    for (const side of [-1, 1]) { posA.push(cx - dz * W * side, y, cz + dx * W * side); uvA.push(sv / 10, side > 0 ? 1 : 0); }
    if (i < steps) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute("position", new THREE.Float32BufferAttribute(posA, 3));
  rg.setAttribute("uv", new THREE.Float32BufferAttribute(uvA, 2));
  rg.setIndex(idx); rg.computeVertexNormals();
  const river = new THREE.Mesh(rg, new THREE.MeshPhongMaterial({ map: riverTex, color: 0x9fb8d8, specular: 0x8aa6d0, shininess: 80, transparent: true, opacity: 0.88, side: THREE.DoubleSide }));
  river.receiveShadow = true;
  scene.add(river);
}
// 나의 호숫가: 마음을 비춰 보는 작은 못
if (POND) {
  const pond = new THREE.Mesh(new THREE.CircleGeometry(POND.r + 0.6, 40), new THREE.MeshPhongMaterial({ color: 0x1e3a5c, specular: 0x9ab0d8, shininess: 90, transparent: true, opacity: 0.9 }));
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(POND.x, heightAt(POND.x, POND.z) + 0.75, POND.z);
  scene.add(pond);
}
{
  const wood = mat(0x7a5a3c, { roughness: 0.8 }), dark = mat(0x4a3424, { roughness: 0.9 });
  // 선착장 널빤지
  const len = DOCK.z1 - DOCK.z0, planks = Math.round(len / 0.42);
  const plankGeo = new THREE.BoxGeometry(DOCK.x1 - DOCK.x0, 0.1, 0.36);
  for (let i = 0; i < planks; i++) {
    const m = new THREE.Mesh(plankGeo, i % 3 ? wood : dark);
    m.position.set(0, DOCK.y - 0.05, DOCK.z0 + 0.21 + i * 0.42);
    m.rotation.y = (hash2(i, 3) - 0.5) * 0.04;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
  const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 3.2, 8);
  for (let z = DOCK.z0 + 1.5; z <= DOCK.z1; z += 3.2) for (const x of [DOCK.x0, DOCK.x1]) {
    const m = new THREE.Mesh(postGeo, dark);
    m.position.set(x, DOCK.y - 1.2, z); m.castShadow = true; scene.add(m);
  }
  // 끝의 등불 두 개
  const streakTex = canvasTex(32, 128, (g, w, h) => {
    for (let y = 0; y < h; y += 2) { const a = (1 - y / h) * (0.4 + 0.6 * Math.abs(Math.sin(y * 0.7))); g.fillStyle = `rgba(255,220,160,${a})`; g.fillRect(w * 0.2 + Math.sin(y * 0.4) * 3, y, w * 0.6, 2); }
  });
  const lampTex = canvasTex(64, 64, (g, w) => { const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); grd.addColorStop(0, "rgba(255,230,170,1)"); grd.addColorStop(1, "rgba(255,200,120,0)"); g.fillStyle = grd; g.fillRect(0, 0, w, w); });
  for (const x of [DOCK.x0, DOCK.x1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.8, 6), dark);
    pole.position.set(x, DOCK.y + 0.9, DOCK.z1 - 0.3); scene.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.26), new THREE.MeshBasicMaterial({ color: 0xffd98a }));
    lamp.position.set(x, DOCK.y + 1.9, DOCK.z1 - 0.3); scene.add(lamp);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampTex, color: 0xffd08a, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.copy(lamp.position); glow.scale.set(1.6, 1.6, 1); scene.add(glow);
    const light = vlight(0xffc878, 9, 16, 1.5);
    light.position.copy(lamp.position);
    dockLights.push({ glow, light, p: x });
    // 물에 비친 등불: 물결 따라 일렁이는 긴 빛
    const refl = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 4.5), new THREE.MeshBasicMaterial({ map: streakTex, color: 0xffc878, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    refl.rotation.x = -Math.PI / 2;
    refl.position.set(x, WATER_Y + 0.02, DOCK.z1 + 2.2);
    scene.add(refl);
    lampReflections.push(refl);
  }
  // 작은 나룻배
  boat = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x6b4a30, side: THREE.DoubleSide }));
  hull.scale.set(0.75, 0.42, 1.9); hull.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 32), dark);
  rim.rotation.x = Math.PI / 2; rim.scale.set(0.75, 1.9, 1);
  boat.add(hull, rim);
  boat.userData.simple = [hull, rim];
  for (const z of [-0.6, 0.5]) { const seat = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.3), wood); seat.position.set(0, -0.1, z); boat.add(seat); boat.userData.simple.push(seat); }
  const bl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a8 }));
  bl.position.set(0, 0.35, -1.6); boat.add(bl);
  boat.position.set(DOCK.x1 + 1.3, WATER_Y + 0.25, DOCK.z1 - 1.5);
  boat.rotation.y = 0.12;
  scene.add(boat);
  // 밧줄
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 4), mat(0xc9b48a));
  rope.position.set(DOCK.x1 + 0.6, DOCK.y - 0.25, DOCK.z1 - 1.8); rope.rotation.z = 1.25; scene.add(rope);
  const sign = label("나루터", { size: 1.3 });
  sign.position.set(-2.2, 2.6, DOCK.z0 - 0.5);
  scene.add(sign);
}

// 반딧불
const FLIES = 260, flyGeo = new THREE.BufferGeometry(), flyPos = new Float32Array(FLIES * 3), flySeed = [];
{
  const r = rng(9);
  for (let i = 0; i < FLIES; i++) {
    const g = groups[i % groups.length], a = r() * Math.PI * 2, d = r() * 11;
    flySeed.push({ x: g.x + Math.cos(a) * d, z: g.z + Math.sin(a) * d, y: 0.6 + r() * 3, p: r() * 10 });
  }
  flyGeo.setAttribute("position", new THREE.BufferAttribute(flyPos, 3));
}
flyGeo.userData.mat = new THREE.PointsMaterial({ color: 0xffe08a, size: 0.12, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
scene.add(new THREE.Points(flyGeo, flyGeo.userData.mat));

// ---------- 영혼 ----------
const soul = new THREE.Group();
const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff8e6, transparent: true, opacity: 0.92 }));
const glowTex = canvasTex(128, 128, (g, w) => {
  const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  grd.addColorStop(0, "rgba(255,240,200,1)"); grd.addColorStop(0.25, "rgba(255,220,150,.55)"); grd.addColorStop(1, "rgba(255,200,120,0)");
  g.fillStyle = grd; g.fillRect(0, 0, w, w);
});
const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
halo.scale.set(2.4, 2.4, 1);
// 꼬리: 단단한 물방울 대신, 영혼을 따라 흘러가며 흩어지는 빛 조각들
function makeWisps(color, n, size, opacity) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: opacity * (1 - i / n), depthWrite: false, blending: THREE.AdditiveBlending }));
    const k = size * (1 - (i / n) * 0.75);
    sp.scale.set(k, k, 1);
    scene.add(sp);
    list.push(sp);
  }
  return {
    list,
    reset(p) { list.forEach(sp => sp.position.copy(p)); },
    hide(v) { list.forEach(sp => { sp.visible = !v; }); },
    update(pos, heading, dt, t, seed) {
      const bx = Math.sin(heading), bz = Math.cos(heading);
      let prev = pos;
      list.forEach((sp, i) => {
        const tx = prev.x + bx * 0.15 + Math.sin(t * 3 + i * 0.8 + seed) * 0.035;
        const ty = prev.y + 0.045 + Math.sin(t * 2.1 + i * 0.6 + seed) * 0.02;
        const tz = prev.z + bz * 0.15 + Math.cos(t * 2.6 + i * 0.9 + seed) * 0.035;
        const k = Math.min(1, dt * (16 - i * 0.7));
        sp.position.x += (tx - sp.position.x) * k; sp.position.y += (ty - sp.position.y) * k; sp.position.z += (tz - sp.position.z) * k;
        prev = sp.position;
      });
    },
  };
}
const veil = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffe9c0, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
const wisps = makeWisps(0xffe2a8, 12, 0.95, 0.6);
const eyes = new THREE.Group();
for (const sx of [-0.075, 0.075]) {
  const e = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), new THREE.MeshBasicMaterial({ color: 0x1c2b4f }));
  e.position.set(sx, 0.03, -0.215); eyes.add(e);
}
const body = new THREE.Group();
body.add(core, veil, eyes);
soul.add(body, halo);
const soulLight = new THREE.PointLight(0xffe6b5, 10, 12, 1.5);
soulLight.position.y = 0.3;
soul.add(soulLight);
scene.add(soul);
const TRAIL = 50, trailPos = new Float32Array(TRAIL * 3), trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
scene.add(new THREE.Points(trailGeo, new THREE.PointsMaterial({ map: glowTex, color: 0xffe2a8, size: 0.35, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })));
let trailI = 0, trailT = 0;

const state = { x: (Math.random() - 0.5) * 6, z: 6 + Math.random() * 3, heading: 0, vx: 0, vz: 0 };
const cam = { yaw: 0, pitch: 0.3, dist: 12, tilt: 0 };
for (let i = 0; i < TRAIL; i++) trailPos.set([state.x, -10, state.z], i * 3);

// ---------- 블렌더 에셋 ----------
const loader = new THREE.GLTFLoader();

// 블렌더로 만든 모델 (assets/room/make_assets.py → *.glb). 못 불러오면 지금의 단순한 모양 그대로
const vcol = (o = {}) => lam({ vertexColors: true, ...o });
function loadGeo(name) {
  return new Promise(res => loader.load("/assets/room/" + name + ".glb", g => {
    const m = g.scene.getObjectByName(name);
    if (!m || !m.geometry) return res(null);
    const geo = m.geometry;
    geo.computeVertexNormals();
    res(geo);
  }, undefined, () => res(null)));
}
loadGeo("tree_pine").then(pineGeo => loadGeo("tree_round").then(roundGeo => {
  if (!pineGeo || !roundGeo) return;
  const tall = treeSpots.filter(sp => sp[3] < 0.65), wide = treeSpots.filter(sp => sp[3] >= 0.65);
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  const make = (geo, list, m, hue) => {
    const im = new THREE.InstancedMesh(geo, m, list.length);
    list.forEach(([x, z, s, kind], i) => {
      dummy.position.set(x, heightAt(x, z), z); dummy.rotation.set(0, kind * 40, 0);
      dummy.scale.set(s * 0.95, s * (0.9 + kind * 0.25), s * 0.95); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, tint.setHSL(hue + (kind - 0.5) * 0.06, 0.2, 0.72 + kind * 0.16));
    });
    im.castShadow = im.receiveShadow = true;
    scene.add(im); splitInstances(im, 40);
  };
  const pm = vcol({ flatShading: true }), rm = vcol();
  addWind(pm, 0.03, -1.3); addWind(rm, 0.035, -1.8);
  make(pineGeo, tall, pm, 0.3); make(roundGeo, wide, rm, 0.22);
  for (const m of simpleTrees) scene.remove(m);
}));
loadGeo("pebble").then(geo => {
  if (!geo) return;
  geo.scale(1, 2, 1 / 0.86); // 지금 돌 크기 규칙(반지름 1 구)에 맞춤
  scene.traverse(o => { if (o.isMesh && o.geometry === stoneGeo) o.geometry = geo; });
  stoneShape = geo;
});
loadGeo("log_seat").then(geo => {
  if (!geo) return;
  const m = vcol();
  for (const log of seatLogs) { log.geometry = geo; log.material = m; log.rotation.set(0, log.userData.seat, 0); log.position.y -= 0.26; }
});
loadGeo("boat").then(geo => {
  if (!geo) return;
  for (const o of boat.userData.simple) boat.remove(o);
  const m = new THREE.Mesh(geo, vcol({ side: THREE.DoubleSide }));
  m.position.y = -0.22; m.castShadow = true; // 배 안쪽 바닥이 물보다 위에 오게 (물 찬 배처럼 보이지 않게)
  boat.add(m);
});
for (const m of MODELS) {
  loader.load(m.url, gltf => {
    const obj = gltf.scene;
    const [x = 0, y, z = 0] = m.position || [];
    obj.position.set(x, y ?? heightAt(x, z), z);
    obj.rotation.set(...(m.rotation || [0, 0, 0]).map(THREE.MathUtils.degToRad));
    obj.scale.setScalar(m.scale || 1);
    obj.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    scene.add(obj);
    if (m.radius) obstacles.push({ x, z, r: m.radius });
  }, undefined, err => console.warn("에셋을 불러오지 못했어요:", m.url, err));
}

// ---------- 입력 ----------
const keys = new Set();
// 한글 입력 상태(ㅈㅁㄴㅇ)에서도 되도록 글자 대신 키 위치(e.code)로 읽음
function keyName(e) {
  const c = e.code || "";
  if (c.startsWith("Key")) return c.slice(3).toLowerCase();
  if (c === "Space") return " ";
  if (c.startsWith("Shift")) return "shift";
  if (c.startsWith("Arrow")) return c.toLowerCase();
  return (e.key || "").toLowerCase();
}
const wishDlg = document.getElementById("wish");
const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || board.open || wishDlg.open;
addEventListener("keydown", e => {
  if (typing(e)) return;
  const k = keyName(e);
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", " ", "c"].includes(k)) {
    keys.add(k);
    if (k.startsWith("arrow")) e.preventDefault();
    hideHint();
  }
  if (k === "e") { e.preventDefault(); if (!e.repeat) usePrompt(); }
  if (k === "q" && !e.repeat) { e.preventDefault(); nextQuestion(); }
  if (k === " ") { e.preventDefault(); if (!action.flying) doAction("fly"); }
  const act = { r: "rest", f: "glow" }[k];
  if (act && !e.repeat) { e.preventDefault(); doAction(act); }
});
addEventListener("keyup", e => keys.delete(keyName(e)));
addEventListener("blur", () => keys.clear());

let drag = null;
canvas.addEventListener("pointerdown", e => {
  if (floatJoy(e)) { canvas.setPointerCapture(e.pointerId); return; }
  if (drag) return; // 두 번째 손가락은 무시
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointercancel", e => { if (e.pointerId === stick.id) joyEnd(); if (drag && drag.id === e.pointerId) drag = null; });
canvas.addEventListener("pointermove", e => {
  if (e.pointerId === stick.id) { joyMove(e); return; }
  if (drag && drag.id === e.pointerId) {
    const sens = e.pointerType === "touch" ? 1.35 : 1; // 손가락은 조금 더 크게 돎
    cam.yaw -= (e.clientX - drag.x) * 0.006 * sens;
    cam.pitch = Math.max(0.05, Math.min(1.15, cam.pitch + (e.clientY - drag.y) * 0.004 * sens));
    drag.x = e.clientX; drag.y = e.clientY;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) hideHint();
  } else if (e.pointerType === "mouse") {
    canvas.classList.toggle("is-hover", !!(world.star ? pickWish(e) : pick(e)));
  }
});
canvas.addEventListener("pointerup", e => {
  if (e.pointerId === stick.id) { joyEnd(); return; }
  if (drag && drag.id !== e.pointerId) return;
  if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) {
    if (world.star) { const w = pickWish(e); if (w) readWish(w); }
    else if (sail.on) { const v = pickVision(e); if (v) readVision(v); }
    else {
      const h = pickStone(e);
      if (h) Math.hypot(h.c.x - state.x, h.c.z - state.z) < 9 ? readStone(h.c, h.i) : goToCairn(h.c);
    }
  }
  drag = null;
});
canvas.addEventListener("wheel", e => { e.preventDefault(); cam.dist = Math.max(5, Math.min(26, cam.dist + e.deltaY * 0.012)); }, { passive: false });

const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
function pick(e) {
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(clickable, false)[0];
  return hit ? hit.object.userData.cairn : null;
}
function pickStone(e) { // 누른 돌 하나 (돌이 아니면 돌탑)
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const stones = [];
  for (const c of cairns) if (Math.hypot(c.x - state.x, c.z - state.z) < 30) stones.push(...c.stones);
  const hit = ray.intersectObjects(stones, false)[0] || ray.intersectObjects(clickable, false)[0];
  if (!hit) return null;
  const c = hit.object.userData.cairn;
  return { c, i: c.stones.indexOf(hit.object) };
}

// 휴대폰 조이스틱
const joy = document.getElementById("joy"), knob = joy.querySelector(".joy-knob");
const stick = { x: 0, y: 0, id: null };
function joyMove(e) {
  const r = joy.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const m = Math.hypot(dx, dy), max = r.width / 2;
  if (m > max) { dx *= max / m; dy *= max / m; }
  stick.x = dx / max; stick.y = dy / max;
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
}
joy.addEventListener("pointerdown", e => { stick.id = e.pointerId; joy.setPointerCapture(e.pointerId); joyMove(e); hideHint(); });
// 휴대폰: 화면 왼쪽 아무 데나 엄지를 대면 그 자리에 조이스틱이 생김 (오른쪽은 끌어서 둘러보기)
function floatJoy(e) {
  if (!coarse || e.pointerType === "mouse" || stick.id != null) return false;
  const r = section.getBoundingClientRect();
  if (e.clientX - r.left > r.width * 0.45 || e.clientY - r.top < r.height * 0.22) return false;
  joy.classList.add("is-float");
  joy.style.left = (e.clientX - r.left - joy.offsetWidth / 2) + "px";
  joy.style.top = (e.clientY - r.top - joy.offsetHeight / 2) + "px";
  joy.style.bottom = "auto";
  stick.id = e.pointerId; stick.float = true; joyMove(e); hideHint();
  return true;
}
joy.addEventListener("pointermove", e => { if (e.pointerId === stick.id) joyMove(e); });
const joyEnd = () => { stick.id = null; stick.x = stick.y = 0; stick.float = false; knob.style.transform = ""; joy.classList.remove("is-float"); joy.style.left = joy.style.top = joy.style.bottom = ""; };
joy.addEventListener("pointerup", joyEnd); joy.addEventListener("pointercancel", joyEnd);

let hinted = false;
function hideHint() {
  if (hinted) return;
  hinted = true;
  setTimeout(() => { document.getElementById("room3d-hint").style.opacity = 0; }, 3000);
}
if (coarse) document.getElementById("room3d-hint").textContent = "동그라미로 걷고 돌기 · 돌을 누르면 읽기";

// ---------- 돌탑 열기, 이동 ----------
let near = null;
function openCairn(c) { writeStone(c); } // 가까이에서 E: 내 돌 올리기 (읽기는 돌을 하나씩 눌러서)
function writeStone(c) { // 쓰는 창은 room.js가 엶. 오두막 보드에서는 '돌' 대신 '포스트잇'
  keys.clear(); closeStone(); c.btn.click();
  const sub = document.querySelector("#board button[type=submit]"), look = document.getElementById("just-look"), again = document.getElementById("again");
  if (sub) sub.textContent = c.board ? "붙이기" : "돌 올리기";
  if (look) look.textContent = c.board ? "먼저 다른 포스트잇 읽어 볼래요" : "먼저 다른 돌 하나씩 읽어 볼래요";
  if (again) again.textContent = c.board ? "생각이 바뀌었나요? 하나 더 붙이기" : "생각이 바뀌었나요? 돌 하나 더 올리기";
}

// ---------- 돌 하나씩 읽기: 창 대신 화면에 글귀만 잠깐 떠오름 ----------
const glowStone = mat(0xf3dfa8, { roughness: 0.4, emissive: 0xc99a3b, emissiveIntensity: 0.6 });
let reading3 = null; // { c, k, note }
function closeStone() { hideWhisper(); }
function readStone(c, i) {
  const notes = (window.ROOM_NOTES && window.ROOM_NOTES(c.id)) || [];
  let k = i - BASE;
  if (k < 0 || k >= notes.length) k = notes.length - 1;
  const note = notes[k], mesh = note ? c.stones[BASE + k] : null;
  if (mesh) { if (!mesh.userData.baseMat) mesh.userData.baseMat = mesh.material; mesh.material = glowStone; }
  reading3 = { c, k, note };
  if (!note) return whisper({ meta: c.word, text: "아직 비어 있어요.", by: "", acts: [{ label: c.board ? "포스트잇 붙이기" : "내 돌 올리기", cls: "whisper-cheer", on: () => writeStone(c) }], ms: 6000 });
  const acts = [];
  if (window.ROOM_METOO) {
    const done = window.ROOM_METOO_DONE(note.id);
    acts.push({ label: "나도 그래 " + (note.m || 0), cls: "whisper-cheer" + (done ? " is-on" : ""), title: "공감하기", on: b => {
      const n = window.ROOM_METOO(note.id);
      if (n == null) return;
      b.textContent = "나도 그래 " + n; b.classList.add("is-on");
      applyMetoo(c);
      if (mesh) popStone(mesh); // 살짝 부풀었다가 자리 잡음
    } });
  }
  if (!(window.ROOM_MINE && window.ROOM_MINE(note.id))) acts.push({ label: "신고", cls: "whisper-faint", on: b => {
    if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "한 번 더 누르면 신고돼요"; return; }
    window.ROOM_REPORT(note.id); b.disabled = true; b.textContent = "신고했어요. 살펴볼게요.";
  } });
  whisper({ meta: c.word, text: note.text, by: (note.name || "이름 없이") + " · " + ago(note.t), acts, ms: 8000,
    onEnd: () => { if (mesh && mesh.material === glowStone) { mesh.material = mesh.userData.baseMat || stoneMats[0]; applyMetoo(c); } } });
}

// 화면에 잠깐 떠오르는 글귀
const whisperEl = document.getElementById("whisper");
let whisperTimer = 0, whisperOff = null;
function whisper({ meta, text, by, acts = [], ms = 7000, onEnd = null }) {
  if (whisperOff) whisperOff();
  whisperOff = onEnd;
  document.getElementById("whisper-meta").textContent = meta || "";
  document.getElementById("whisper-text").textContent = text;
  document.getElementById("whisper-by").textContent = by || "";
  const box = document.getElementById("whisper-acts");
  box.replaceChildren(...acts.map(a => {
    const b = document.createElement("button");
    b.type = "button"; b.className = a.cls || ""; b.textContent = a.label;
    if (a.title) b.title = a.title;
    b.addEventListener("click", () => { a.on(b); b.blur(); wait(4000); });
    return b;
  }));
  whisperEl.hidden = false;
  whisperEl.classList.remove("is-on");
  void whisperEl.offsetWidth;
  whisperEl.classList.add("is-on");
  wait(ms);
}
function wait(ms) { clearTimeout(whisperTimer); whisperTimer = setTimeout(hideWhisper, ms); }
function hideWhisper() {
  clearTimeout(whisperTimer);
  whisperEl.classList.remove("is-on");
  setTimeout(() => { if (!whisperEl.classList.contains("is-on")) whisperEl.hidden = true; }, 1300);
  if (whisperOff) { whisperOff(); whisperOff = null; }
  reading3 = null;
}
whisperEl.addEventListener("pointerenter", () => clearTimeout(whisperTimer));
whisperEl.addEventListener("pointerleave", () => wait(2500));
document.getElementById("go-dock").addEventListener("click", e => {
  state.x = 0; state.z = DOCK.z0 - 2; state.vx = state.vz = 0; state.heading = Math.PI; cam.yaw = Math.PI;
  document.getElementById("forest-map").open = false; e.currentTarget.blur();
});
document.addEventListener("room:look", e => { const c = cairnById[e.detail]; if (c) readStone(c, -1); });
function goToCairn(c) {
  const dx = c.x - c.g.x, dz = c.z - c.g.z, d = Math.hypot(dx, dz) || 1;
  state.x = c.x - (dx / d) * 2.8; state.z = c.z - (dz / d) * 2.8; // 빈터 안쪽에서 돌탑을 바라봄
  state.vx = state.vz = 0;
  state.heading = Math.atan2(-(c.x - state.x), -(c.z - state.z));
  cam.yaw = state.heading;
}
// 다른 질문: 숲을 걸어 다니지 않아도 돌탑(질문)을 하나씩 차례로 만나도록. 한 바퀴 돌 때까지 겹치지 않게 섞음
let qOrder = [], qi = 0;
function nextQuestion() {
  if (world.star || sail.on || warping || board.open || wishDlg.open || visionDlg.open) return;
  if (qi >= qOrder.length) { qOrder = cairns.filter(c => !c.inCabin).sort(() => Math.random() - 0.5); qi = 0; }
  let c = qOrder[qi++];
  if (c === near && qOrder.length > 1) { if (qi >= qOrder.length) qi = 0; c = qOrder[qi++]; }
  keys.clear(); hideHint();
  action.resting = action.seated = action.flying = false; action.alt = action.altTarget = 0;
  goToCairn(c);
  setTimeout(() => { if (Math.hypot(c.x - state.x, c.z - state.z) < 6) readStone(c, -1); }, 700); // 가장 최근 생각 하나를 바로 보여 줌
}
let promptTouched = false;
promptBtn.addEventListener("pointerdown", e => { if (e.pointerType === "mouse") return; e.preventDefault(); promptTouched = true; usePrompt(); });
promptBtn.addEventListener("click", () => { if (promptTouched) { promptTouched = false; return; } usePrompt(); });
buttons.forEach(b => b.addEventListener("click", e => { // 목록에서 누르면 그 돌탑 앞으로
  if (!e.isTrusted) return;
  const c = cairnById[b.dataset.id];
  if (c) goToCairn(c);
  document.getElementById("forest-map").open = false;
}));

const pendingDrop = new Set();
document.addEventListener("room:counts", e => { // room.js가 정의를 불러오면 돌 개수 맞춤
  for (const [id, n] of Object.entries(e.detail)) {
    const c = cairnById[id];
    if (c && c.count !== n && !pendingDrop.has(id)) setCount(c, n);
    if (c) applyMetoo(c);
  }
});
document.addEventListener("room:note", e => { // 방금 올린 돌은 위에서 떨어지게
  const c = cairnById[e.detail.concept];
  if (!c) return;
  toast("돌을 올렸어요 ✦");
  pendingDrop.add(c.id);
  setTimeout(() => {
    addStone(c, c.stones.length, true);
    c.count++;
    refreshLabel(c);
    placeLabel(c);
    applyMetoo(c);
    pendingDrop.delete(c.id);
  }, 350);
});

// ---------- 영혼 행동: 뛰기, 쉬기, 빛 퍼뜨리기, 인사 ----------
const action = { seated: false, flying: false, alt: 0, altTarget: 0, climb: 0, glow: -1, wave: -1, resting: false, rest: 0, dash: false };
let dashK = 0, baseFov = 60;
const updown = document.getElementById("soul-updown");
updown.querySelectorAll("button").forEach(b => {
  const d = Number(b.dataset.dir);
  b.addEventListener("pointerdown", e => { e.preventDefault(); action.climb = d; b.setPointerCapture(e.pointerId); });
  const stop = () => { action.climb = 0; };
  b.addEventListener("pointerup", stop); b.addEventListener("pointercancel", stop);
});
const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe6b0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
scene.add(ring);
const SPARK = 40, sparkPos = new Float32Array(SPARK * 3), sparkVel = [], sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ map: glowTex, color: 0xfff0c0, size: 0.28, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
scene.add(sparks);
const actButtons = [...document.querySelectorAll("#soul-actions button")];
function doAction(a) {
  hideHint();
  if (a === "question") { nextQuestion(); return; }
  if (a === "rest") {
    action.resting = !action.resting;
    action.seated = false;
    if (action.resting) {
      action.flying = false;
      let best = null, bd = 8;
      for (const st of seats) { const d = Math.hypot(st.x - state.x, st.z - state.z); if (d < bd) { bd = d; best = st; } }
      if (best && !world.star) { // 모닥불 곁 통나무에 앉음
        state.x = best.x; state.z = best.z; state.vx = state.vz = 0;
        state.heading = best.face; cam.yaw = best.face;
        action.seated = true;
      }
    }
  }
  else if (a === "dash") { action.dash = !action.dash; }
  else if (a === "fly" && sail.on) { return; }
  else if (a === "fly") {
    action.resting = false;
    action.flying = !action.flying;
    action.altTarget = action.flying ? Math.max(action.alt, 3) : 0;
  } else {
    action.resting = false;
    if (a === "glow") { action.glow = 0; net.act("glow"); }
    if (a === "wave") {
      net.act("wave");
      action.wave = 0;
      for (let i = 0; i < SPARK; i++) {
        const th = Math.random() * Math.PI * 2, up = 0.5 + Math.random() * 1.6, sp = 1 + Math.random() * 2;
        sparkVel[i] = [Math.cos(th) * sp, up, Math.sin(th) * sp];
        sparkPos.set([soul.position.x, soul.position.y, soul.position.z], i * 3);
      }
    }
  }
  actButtons.forEach(b => b.classList.toggle("is-on", (b.dataset.act === "rest" && action.resting) || (b.dataset.act === "fly" && action.flying) || (b.dataset.act === "dash" && action.dash)));
  updown.hidden = !action.flying || coarse;
}
// 손가락: 조이스틱을 누른 채로도 버튼이 바로 먹히도록 click 대신 pointerdown으로 받음 (여러 손가락 동시 입력)
// '빠르게'는 손가락으로 누르고 있는 동안만 빠르게 (떼면 원래 속도)
actButtons.forEach(b => {
  let touched = false;
  b.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse") return;
    e.preventDefault(); touched = true;
    try { b.setPointerCapture(e.pointerId); } catch (err) {}
    if (b.dataset.act === "dash") { action.dash = true; return; }
    if (b.dataset.act === "fly") { // 휴대폰 날기: 누르고 있는 동안 떠오르고, 떼면 천천히 내려앉음 (화살표 없음)
      if (sail.on || b.disabled) return;
      if (!action.flying) doAction("fly");
      action.climb = 1; return;
    }
    doAction(b.dataset.act);
  });
  const up = e => {
    if (e.pointerType === "mouse") return;
    if (b.dataset.act === "dash") action.dash = false;
    if (b.dataset.act === "fly") action.climb = 0;
  };
  b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
  b.addEventListener("click", e => { if (touched) { touched = false; e.preventDefault(); return; } doAction(b.dataset.act); b.blur(); });
});
function updateActions(dt) {
  let lift = 0, spin = 0, light = 1;
  // 날기: Space(또는 ▲)를 누르고 있으면 오르고, C(또는 ▼)로 내림. 땅에 닿으면 내려앉음
  if (action.flying) {
    // Space(▲)를 누르는 동안만 오르고, 손을 떼면 천천히 내려옴. C(▼)는 빨리 내려옴
    const rising = keys.has(" ") || action.climb > 0, diving = keys.has("c") || action.climb < 0;
    const v = rising ? 8 : diving ? -10 : -4.5;
    action.altTarget = Math.max(0, Math.min(world.star ? 18 : 46, action.altTarget + v * dt));
    if (!world.star && rising && action.altTarget >= WARP_ALT) warp(true); // 숲 위 끝까지 오르면 소원의 별로
    if (!world.star && rising && action.altTarget > 24) nudge("더 높이 ✦");
    if (action.altTarget <= 0.05 && action.alt < 0.6) doAction("fly");
  }
  cam.tilt += (((action.flying && (keys.has(" ") || action.climb > 0)) ? 1 : 0) - cam.tilt) * Math.min(1, dt * 2.2); // 오를 때 화면이 위로
  action.alt += (action.altTarget - action.alt) * Math.min(1, dt * 4);
  lift = action.alt;
  action.rest += ((action.resting ? 1 : 0) - action.rest) * Math.min(1, dt * 2.5);
  light *= 1 - action.rest * 0.6;
  if (action.glow >= 0) {
    action.glow += dt;
    const p = action.glow / 1.8;
    ring.position.copy(soul.position);
    ring.scale.setScalar(1 + p * 22);
    ring.material.opacity = Math.max(0, 0.7 * (1 - p));
    light *= 1 + Math.max(0, 1.6 * (1 - p * 1.4));
    if (action.glow > 5) action.glow = -1; // 반딧불은 5초간 모여 있음
  }
  if (action.wave >= 0) {
    action.wave += dt;
    const p = Math.min(1, action.wave / 0.9);
    spin = (1 - Math.pow(1 - p, 3)) * Math.PI * 2;
    for (let i = 0; i < SPARK; i++) {
      const v = sparkVel[i];
      sparkPos[i * 3] += v[0] * dt; sparkPos[i * 3 + 1] += v[1] * dt; sparkPos[i * 3 + 2] += v[2] * dt;
      v[1] -= dt * 1.2;
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparks.material.opacity = Math.max(0, 1 - action.wave / 1.6);
    if (action.wave > 1.6) action.wave = -1;
  }
  return { lift, spin, light };
}

// 영혼 위에 닉네임
let nickSprite = null, myNick = "";
document.addEventListener("room:nick", e => {
  myNick = e.detail || "";
  net.track();
  if (nickSprite) { soul.remove(nickSprite); nickSprite.material.map.dispose(); nickSprite.material.dispose(); nickSprite = null; }
  if (!e.detail) return;
  nickSprite = label(e.detail, { size: 0.55 });
  nickSprite.position.y = 1.05;
  soul.add(nickSprite);
});

// ---------- 함께 있는 영혼들 (Supabase Realtime) ----------
// 주고받는 것: 무작위 ID, 닉네임, 숲 속 위치·방향·높이, 행동(빛·인사)뿐. 저장되지 않고 지나감
const others = new Map(); // id → { group, body, halo, tail, nick, label, from, to, t, last, spin, ring, ringT }
const onlineEl = document.getElementById("forest-online");
// 실시간: 함께 있는 사람 수·별명은 숲 전체 채널(presence), 위치·행동은 내가 있는 구역 채널로만 주고받음
// (Supabase는 받는 사람마다 1건으로 세므로, 같은 구역 사람끼리만 주고받아야 한도 안에 머묾)
const net = (() => {
  const sb = window.ROOM_SB;
  const myId = Math.random().toString(36).slice(2, 10);
  let ch = null, zch = null, zone = "", ready = false, zready = false, lastSent = 0, lastKey = "", client = null;
  const noop = { act() {}, track() {}, tick() {}, wish() {}, resend() {}, nickOf: () => "" };
  if (!sb || !sb.url || !sb.key || new URLSearchParams(location.search).has("demo")) return noop;
  try {
    client = new RealtimeClient(sb.url.replace(/^http/, "ws") + "/realtime/v1", { params: { apikey: sb.key, eventsPerSecond: 5 } });
    ch = client.channel("forest", { config: { broadcast: { self: false }, presence: { key: myId } } });
    ch.on("broadcast", { event: "wish" }, () => onOtherWish());
    ch.on("presence", { event: "sync" }, () => {
      const st = ch.presenceState();
      for (const [id, metas] of Object.entries(st)) if (id !== myId && others.has(id)) setOtherNick(others.get(id), (metas[0] || {}).nick || "");
      for (const id of [...others.keys()]) if (!st[id]) removeOther(id);
      const n = Object.keys(st).length;
      if (onlineEl) { onlineEl.hidden = n < 2; onlineEl.textContent = "지금 " + n + "명이 함께 있어요"; }
    });
    ch.subscribe(status => { if (status === "SUBSCRIBED") { ready = true; track(); } });
    addEventListener("pagehide", () => { try { ch.untrack(); client.disconnect(); } catch (e) {} });
  } catch (e) { console.warn("실시간 연결을 못 했어요", e); return noop; }
  function track() { if (ready) ch.track({ nick: myNick.slice(0, 12) }); }
  function zoneNow() { // 소원의 별 / 바다 / 가장 가까운 장소 (경계에서 왔다 갔다 하지 않게 여유를 둠)
    if (world.star) return "star";
    if (sail.on || state.z > SHORE(state.x) + 4) return "sea";
    let best = zone, bd = Infinity, cur = Infinity;
    for (const g of groups) { const d = Math.hypot(state.x - g.x, state.z - g.z); if (d < bd) { bd = d; best = g.id; } if (g.id === zone) cur = d; }
    if (Math.hypot(state.x, state.z) < 15) { best = "plaza"; bd = Math.hypot(state.x, state.z) * 0.8; }
    if (zone === "plaza") cur = Math.hypot(state.x, state.z) * 0.8;
    return cur - bd > 10 || !zone || zone === "star" || zone === "sea" ? best : zone;
  }
  function joinZone(z) {
    if (zch) { try { client.removeChannel(zch); } catch (e) {} }
    for (const id of [...others.keys()]) removeOther(id); // 다른 구역 영혼은 보이지 않음
    zone = z; zready = false;
    zch = client.channel("forest-" + z, { config: { broadcast: { self: false } } });
    zch.on("broadcast", { event: "pos" }, ({ payload: p }) => p && p.id !== myId && moveOther(p));
    zch.on("broadcast", { event: "act" }, ({ payload: p }) => p && others.has(p.id) && actOther(others.get(p.id), p.a));
    zch.on("broadcast", { event: "hi" }, () => { lastKey = ""; lastSent = 0; }); // 새로 온 영혼에게 내 위치를 바로 알림
    zch.subscribe(status => { if (status === "SUBSCRIBED" && zch && zch.topic.endsWith(z)) { zready = true; lastKey = ""; lastSent = 0; zch.send({ type: "broadcast", event: "hi", payload: { id: myId } }); } });
  }
  let zoneCheck = 0;
  return {
    track,
    nickOf(id) { const m = (ch.presenceState()[id] || [])[0]; return (m && m.nick) || ""; },
    act(a) { if (zready) zch.send({ type: "broadcast", event: "act", payload: { id: myId, a } }); },
    wish() { if (ready) ch.send({ type: "broadcast", event: "wish", payload: { id: myId } }); },
    resend() { lastKey = ""; lastSent = 0; },
    tick(now) { // 움직일 때 초당 최대 2번, 가만히 있으면 10초에 한 번만
      if (!ready || document.hidden) return;
      if (now - zoneCheck > 1000) { zoneCheck = now; const z = zoneNow(); if (z !== zone) joinZone(z); }
      if (!zready) return;
      const p = { id: myId, x: +state.x.toFixed(1), z: +state.z.toFixed(1), h: +state.heading.toFixed(1), a: +action.alt.toFixed(1), r: action.resting ? 1 : 0, w: world.star ? 1 : 0 };
      const key = p.x + "," + p.z + "," + p.h + "," + p.a + "," + p.r + "," + p.w;
      if ((key !== lastKey && now - lastSent > 500) || now - lastSent > 10000) {
        zch.send({ type: "broadcast", event: "pos", payload: p });
        lastSent = now; lastKey = key;
      }
    },
  };
})();

const otherCore = new THREE.MeshBasicMaterial({ color: 0xe3ecff, transparent: true, opacity: 0.9 });
const otherVeil = new THREE.MeshBasicMaterial({ color: 0xbfd2ff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
function makeOther(id) {
  const group = new THREE.Group(), b = new THREE.Group();
  b.add(new THREE.Mesh(core.geometry, otherCore), new THREE.Mesh(veil.geometry, otherVeil));
  const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xcfdcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  h.scale.set(2.2, 2.2, 1);
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xdfe8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  group.add(b, h, ring);
  scene.add(group);
  const o = { id, group, body: b, halo: h, ring, ringT: -1, spinT: -1, nick: null, label: null, to: null, cur: null, last: performance.now(), wisps: makeWisps(0xbfd2ff, 8, 0.85, 0.5) };
  others.set(id, o);
  return o;
}
function setOtherNick(o, nick) {
  if (o.nick === nick) return;
  o.nick = nick;
  if (o.label) { o.group.remove(o.label); o.label.material.map.dispose(); o.label.material.dispose(); }
  o.label = label(nick || "익명", { size: 0.5, color: "#DCE6FF" });
  o.label.position.y = 1.0;
  o.group.add(o.label);
}
function moveOther(p) {
  const o = others.get(p.id) || makeOther(p.id);
  if (o.nick === null) setOtherNick(o, net.nickOf(p.id));
  p.w = p.w ? 1 : 0;
  if (!o.cur || o.cur.w !== p.w) { o.cur = { ...p }; o.snap = true; } // 다른 세계로 건너가면 그 자리로 바로
  o.to = p; o.last = performance.now();
}
function actOther(o, a) {
  if (a === "glow") o.ringT = 0;
  if (a === "wave") o.spinT = 0;
}
function removeOther(id) {
  const o = others.get(id);
  if (!o) return;
  scene.remove(o.group);
  o.wisps.list.forEach(sp => scene.remove(sp));
  others.delete(id);
}
const SHOW_OTHERS = 20; // 화면에는 가까운 영혼만 이만큼
function updateOthers(dt, t) {
  const now = performance.now();
  let far = null;
  if (others.size > SHOW_OTHERS) { // 먼 영혼은 그리지 않음
    const list = [...others.values()].filter(o => o.cur).sort((a, b) => Math.hypot(a.cur.x - state.x, a.cur.z - state.z) - Math.hypot(b.cur.x - state.x, b.cur.z - state.z));
    far = new Set(list.slice(SHOW_OTHERS));
  }
  for (const o of others.values()) {
    if (now - o.last > 25000) { removeOther(o.id); continue; } // 소식이 끊기면 사라짐
    if (!o.to) continue;
    const c = o.cur, k = Math.min(1, dt * 3.5); // 위치는 0.5초마다 오므로 부드럽게 따라감
    c.x += (o.to.x - c.x) * k; c.z += (o.to.z - c.z) * k; c.a += (o.to.a - c.a) * k;
    let dh = o.to.h - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); c.h += dh * k;
    const rest = o.to.r ? 0.7 : 0;
    o.group.position.set(c.x, groundAt(c.x, c.z, !!c.w) + 1.05 - rest + c.a + (reduce ? 0 : Math.sin(t * 2.2 + o.id.length) * 0.12), c.z);
    const here = !!c.w === world.star && !(far && far.has(o));
    o.group.visible = here; o.wisps.hide(!here);
    if (o.snap) { o.wisps.reset(o.group.position); o.snap = false; }
    o.wisps.update(o.group.position, c.h, dt, t, o.id.length);
    let spin = 0;
    if (o.spinT >= 0) { o.spinT += dt; const p = Math.min(1, o.spinT / 0.9); spin = (1 - Math.pow(1 - p, 3)) * Math.PI * 2; if (o.spinT > 1) o.spinT = -1; }
    o.body.rotation.y = c.h + spin;
    if (o.ringT >= 0) {
      o.ringT += dt; const p = o.ringT / 1.8;
      o.ring.scale.setScalar(1 + p * 22); o.ring.material.opacity = Math.max(0, 0.6 * (1 - p));
      if (p >= 1) { o.ringT = -1; o.ring.material.opacity = 0; }
    }
    if (o.label) o.label.material.opacity = Math.max(0, Math.min(1, (40 - Math.hypot(c.x - state.x, c.z - state.z)) / 15));
  }
}

// ---------- 소원의 별 ----------
// 숲 위로 끝까지 날아오르면 닿는 작은 별. 떠 있는 빛 하나 = 누군가의 소원 (Supabase wishes 한 줄)
// 소원의 별 밝기: 처음엔 거의 꺼져 있고, 소원이 모일수록 밝아짐
let starK = 0, starKTarget = 0, wishStarBase = 1;
const glowParts = {};
const starWorld = new THREE.Group();
starWorld.position.y = STAR_Y;
scene.add(starWorld);
const starObstacles = [{ x: 0, z: 0, r: 0.9 }]; // 소원나무 줄기
{
  // 섬 윗면: 가운데가 살짝 솟은 원판
  const top = new THREE.RingGeometry(0.01, ISLAND_R, 72, 14);
  top.rotateX(-Math.PI / 2);
  const p = top.attributes.position, col = [], tmp = new THREE.Color();
  const a1 = new THREE.Color(0x262a52), a2 = new THREE.Color(0x352d62), edge = new THREE.Color(0x6a5aa8);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), k = Math.min(1, Math.hypot(x, z) / ISLAND_R);
    p.setY(i, 0.7 * (1 - k * k));
    tmp.copy(a1).lerp(a2, noise(x * 0.15 + 40, z * 0.15)).lerp(edge, Math.pow(k, 4));
    col.push(tmp.r, tmp.g, tmp.b);
  }
  top.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  top.computeVertexNormals();
  const topMesh = new THREE.Mesh(top, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0c0820, emissiveIntensity: 0.5 }));
  topMesh.receiveShadow = true; glowParts.top = topMesh;
  starWorld.add(topMesh);
  // 섬 아랫면: 울퉁불퉁한 바위 뿌리
  const under = new THREE.ConeGeometry(ISLAND_R, 22, 48, 8, true);
  under.rotateX(Math.PI); under.translate(0, -11, 0);
  const up = under.attributes.position;
  for (let i = 0; i < up.count; i++) {
    const x = up.getX(i), y = up.getY(i), z = up.getZ(i);
    if (y < -0.5) { const n = 0.75 + noise(x * 0.3 + y * 0.2, z * 0.3) * 0.5; up.setXYZ(i, x * n, y * (0.8 + noise(x * 0.2, z * 0.2) * 0.4), z * n); }
  }
  under.computeVertexNormals();
  starWorld.add(new THREE.Mesh(under, mat(0x3a3160, { flatShading: true, side: THREE.DoubleSide, emissive: 0x120c28 })));
  // 빛나는 작은 꽃
  const r = rng("star"), dummy = new THREE.Object3D(), tint = new THREE.Color();
  const flowers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.05, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), 140);
  let fi = 0;
  for (let i = 0; i < 600 && fi < 140; i++) {
    const a = r() * Math.PI * 2, d = 3.5 + Math.sqrt(r()) * (ISLAND_R - 4.5), x = Math.sin(a) * d, z = Math.cos(a) * d;
    dummy.position.set(x, groundAt(x, z, true) - STAR_Y + 0.12, z);
    dummy.rotation.set(0, r() * 3, 0); dummy.scale.set(1, 1.6 + r(), 1); dummy.updateMatrix();
    flowers.setMatrixAt(fi, dummy.matrix);
    flowers.setColorAt(fi++, tint.setHSL([0.12, 0.6, 0.85, 0.95][Math.floor(r() * 4)], 0.7, 0.72));
  }
  flowers.count = fi; glowParts.flowers = flowers;
  starWorld.add(flowers);
  // 가운데 소원나무: 은빛 가지 끝마다 작은 꽃눈. 소원이 모일수록 꽃눈이 밝아짐
  const tree = new THREE.Group(), barkM = mat(0xe4def0), tr = rng("wishtree");
  const budM = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.85 });
  const budGeo = new THREE.SphereGeometry(0.13, 8, 6), budPts = [], upV = new THREE.Vector3(0, 1, 0);
  // 잎 대신 은은한 꽃구름(연보라·흰빛)이 가지를 감싸고, 군데군데 오색 소원 천이 걸려 있음
  const puffMs = [[0xe9dcff, 0x2a1d48], [0xdccbf7, 0x24183e], [0xf8dcea, 0x3a1c2c], [0xfff0d6, 0x3a2c14]].map(([c, e]) => mat(c, { emissive: e })), puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const ribbonMs = [0xd8483a, 0xf0b33a, 0x3a8a5a, 0x3a6ab8, 0xf4f0e6].map(c => mat(c, { side: THREE.DoubleSide })), ribbonGeo = new THREE.PlaneGeometry(0.09, 0.7);
  const branch = (from, dir, len, rad, depth) => {
    const to = from.clone().addScaledVector(dir, len);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.7, rad, len, 7), barkM);
    m.position.copy(from).lerp(to, 0.5); m.quaternion.setFromUnitVectors(upV, dir); tree.add(m);
    if (depth === 1 || depth === 2) { // 가지 끝: 큼직한 꽃구름과 꽃눈
      for (let k = 0; k < (depth === 2 ? 1 : 2); k++) { const pf = new THREE.Mesh(puffGeo, puffMs[Math.floor(tr() * puffMs.length)]); const sc = 0.7 + tr() * 0.45; pf.scale.set(sc * 1.25, sc * 0.85, sc * 1.25); pf.position.copy(to).add(new THREE.Vector3((tr() - 0.5) * 0.6, (tr() - 0.2) * 0.4, (tr() - 0.5) * 0.6)); pf.rotation.set(tr() * 3, tr() * 3, 0); tree.add(pf); }
      if (depth === 0) for (let k = 0; k < 2; k++) { const bd = new THREE.Mesh(budGeo, budM); bd.position.copy(to).add(new THREE.Vector3((tr() - 0.5) * 0.9, (tr() - 0.1) * 0.6, (tr() - 0.5) * 0.9)); tree.add(bd); budPts.push(bd.position.x, bd.position.y, bd.position.z); }
    }
    if (depth === 2 && tr() < 0.55) { const rb = new THREE.Mesh(ribbonGeo, ribbonMs[Math.floor(tr() * ribbonMs.length)]); rb.position.set(to.x, to.y - 0.4, to.z); rb.rotation.y = tr() * 3; tree.add(rb); }
    if (depth === 0) return;
    const n = depth >= 4 ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + tr() * 1.0 + depth * 0.7;
      const spread = depth >= 4 ? 1.25 : 0.9;
      const nd = dir.clone().multiplyScalar(0.5).add(new THREE.Vector3(Math.cos(a) * spread, 0.22 + tr() * 0.3, Math.sin(a) * spread)).normalize();
      branch(to, nd, len * (0.72 + tr() * 0.12), rad * 0.64, depth - 1);
    }
  };
  branch(new THREE.Vector3(0, 0.75, 0), new THREE.Vector3(0.04, 1, 0).normalize(), 1.6, 0.46, 5);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.4, root = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.2, 1.2, 6), barkM); root.position.set(Math.cos(a) * 0.4, 0.8, Math.sin(a) * 0.4); root.rotation.set(Math.sin(a) * 1.0, 0, -Math.cos(a) * 1.0); tree.add(root); }
  const glowGeo = new THREE.BufferGeometry(); glowGeo.setAttribute("position", new THREE.Float32BufferAttribute(budPts, 3));
  const budGlow = new THREE.PointsMaterial({ map: glowTex, color: 0xffd98a, size: 1.1, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
  tree.add(new THREE.Points(glowGeo, budGlow));
  const water = { material: budGlow }; // 소원이 모일수록 꽃눈 빛이 밝아짐
  const wellLight = vlight(0xffd98a, 26, 22, 1.4);
  wellLight.position.y = STAR_Y + 2.2;
  Object.assign(glowParts, { water, wellLight });
  const title = label("소원의 별", { size: 2 });
  title.position.y = 6.2;
  mergeStatic(tree);
  starWorld.add(tree, title);
}

// 섬 둘레를 떠다니는 별가루
const DUST = 500, dustPos = new Float32Array(DUST * 3), dustSeed = [];
{
  const r = rng("dust");
  for (let i = 0; i < DUST; i++) dustSeed.push({ a: r() * Math.PI * 2, d: 6 + r() * 60, y: -20 + r() * 45, s: 0.02 + r() * 0.05, p: r() * 10 });
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
glowParts.dust = new THREE.PointsMaterial({ map: glowTex, color: 0xd8ccff, size: 0.35, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
starWorld.add(new THREE.Points(dustGeo, glowParts.dust));
let ambientShot = 6;

// 소원 빛들
const wishes = new Map(); // id → { id, body, name, t, sprite, x, y, z, p }
const lanterns = [];
const wishClickable = [];
let lanternLabel = null, labelFor = null;
function addWish(w, fromWell) {
  if (wishes.has(w.id)) return;
  const r = rng(w.id), a = r() * Math.PI * 2, d = 4 + Math.sqrt(r()) * (ISLAND_R - 7);
  const hue = [0.1, 0.12, 0.95, 0.58, 0.08][Math.floor(r() * 5)];
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setHSL(hue, 0.85, 0.75), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sp.scale.set(1.5, 1.5, 1);
  const o = { ...w, sprite: sp, x: Math.sin(a) * d, z: Math.cos(a) * d, y: 2.2 + r() * 4.5, p: r() * 10, rise: fromWell ? 0 : 1 };
  sp.position.set(o.x, o.y, o.z);
  if (fromWell) sp.position.set(0, 1, 0);
  sp.userData.wish = o;
  starWorld.add(sp);
  wishes.set(w.id, o);
  lanterns.push(o);
  wishClickable.push(sp);
  starKTarget = 1 - Math.exp(-lanterns.length / 25);
}
const SB = window.ROOM_SB, DEMO = params.has("demo");
const sbHeaders = () => Object.assign({ apikey: SB.key }, SB.key.startsWith("sb_") ? {} : { Authorization: "Bearer " + SB.key });
async function loadWishes() {
  if (DEMO) {
    [["할머니가 오래 아프지 않으시길", "별"], ["동생이 원하는 회사에 붙기를", ""], ["친구 마음이 조금 덜 무겁기를", "하늘"], ["엄마가 건강하시길", ""], ["이 소원을 읽는 당신이 오늘 잘 자기를", "숲"]]
      .forEach(([body, name], i) => addWish({ id: "demo" + i, body, name, t: Date.now() - i * 86400000, hearts: (i * 3) % 7, prays: (i * 5) % 4 }));
    return;
  }
  if (!SB || !SB.url) return;
  try {
    const r = await fetch(SB.url + "/rest/v1/wishes?select=id,body,name,created_at,hearts,prays&order=created_at.desc&limit=300", { headers: sbHeaders() });
    if (!r.ok) throw new Error(r.status);
    (await r.json()).forEach(w => {
      const o = wishes.get(w.id);
      if (o) { o.hearts = w.hearts; o.prays = w.prays; } else addWish({ id: w.id, body: w.body, name: w.name, t: Date.parse(w.created_at), hearts: w.hearts, prays: w.prays });
    });
  } catch (e) { console.warn("소원을 불러오지 못했어요", e); }
}
let wishesLoaded = true;
loadWishes(); // 숲 하늘의 별 밝기도 소원 수를 따르므로 처음부터 불러옴
function applyStarGlow(dt) {
  starK += (starKTarget - starK) * Math.min(1, dt * 0.8);
  const k = starK, g = glowParts;
  wishStar.material.opacity = wishStarBase * (0.04 + 0.96 * k);
  wishStar.scale.setScalar(12 + 22 * k);
  if (g.top) { g.top.material.emissiveIntensity = 0.08 + 0.7 * k; g.top.material.color.setScalar(0.4 + 0.6 * k); }
  if (g.flowers) g.flowers.material.color.setScalar(0.12 + 0.88 * k);
  if (g.water) g.water.material.opacity = 0.12 + 0.73 * k;
  if (g.wellLight) g.wellLight.intensity = 3 + 23 * k;
  if (g.dust) g.dust.opacity = 0.12 + 0.68 * k;
}
function pickWish(e) {
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(wishClickable, false)[0];
  return hit ? hit.object.userData.wish : null;
}

// 소원 창
const BAD = [
  [/(https?:\/\/|www\.|\.(com|net|kr|io|me|ly|co)\b)/i, "링크는 적을 수 없어요."],
  [/\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{4}/, "전화번호처럼 보이는 숫자는 적을 수 없어요."],
  [/[\w.+-]+@[\w-]+\.[\w.]+/, "이메일 주소는 적을 수 없어요."],
  [/(카톡|카카오톡|오픈채팅|텔레그램|인스타)\s*(아이디|id|:)/i, "연락처는 적을 수 없어요."],
];
const $ = id => document.getElementById(id);
const wForm = $("wish-form"), wText = $("w-text"), wName = $("w-name"), wStatus = $("w-status");
let reading = null;
function ago(t) {
  const m = Math.max(0, (Date.now() - t) / 60000);
  if (m < 2) return "방금";
  if (m < 60) return Math.floor(m) + "분 전";
  if (m < 1440) return Math.floor(m / 60) + "시간 전";
  if (m < 43200) return Math.floor(m / 1440) + "일 전";
  return new Date(t).toLocaleDateString("ko-KR");
}
function openWishForm() {
  keys.clear();
  wName.value = myNick; wStatus.textContent = ""; wStatus.className = "room-status";
  $("w-count").textContent = wText.value.length + " / 80";
  if (!wishDlg.open) wishDlg.showModal();
  setTimeout(() => wText.focus(), 50);
}
function readWish(w) { // 창 대신 화면에 글귀만 잠깐
  reading = w;
  const cheered = cheersOf(w.id);
  const acts = [
    { label: "♡ " + (w.hearts || 0), cls: "whisper-cheer" + (cheered.includes("heart") ? " is-on" : ""), title: "마음 보태기", on: b => cheer(w, "heart", b) },
    { label: "🙏 " + (w.prays || 0), cls: "whisper-cheer" + (cheered.includes("pray") ? " is-on" : ""), title: "함께 빌어 주기", on: b => cheer(w, "pray", b) },
  ];
  if (!reportedWishes().includes(w.id)) acts.push({ label: "신고", cls: "whisper-faint", on: b => reportWish(w, b) });
  whisper({ meta: "", text: w.body, by: (w.name ? w.name : "이름 없이") + " · " + ago(w.t), acts, ms: 9000 });
}
const cheersOf = id => { try { return (JSON.parse(localStorage.getItem("room-wish-cheered")) || {})[id] || []; } catch (e) { return []; } };
function cheer(w, kind, b) {
  if (cheersOf(w.id).includes(kind)) return;
  try { const all = JSON.parse(localStorage.getItem("room-wish-cheered")) || {}; all[w.id] = [...(all[w.id] || []), kind]; localStorage.setItem("room-wish-cheered", JSON.stringify(all)); } catch (e) {}
  if (kind === "heart") w.hearts = (w.hearts || 0) + 1; else w.prays = (w.prays || 0) + 1;
  b.textContent = (kind === "heart" ? "♡ " + w.hearts : "🙏 " + w.prays);
  b.classList.add("is-on");
  w.bump = 1; // 빛이 잠깐 커짐
  if (!DEMO) fetch(SB.url + "/rest/v1/rpc/cheer_wish", { method: "POST", headers: { ...sbHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ wish_id: w.id, kind }) }).catch(() => {});
}
async function reportWish(w, b) {
  if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "한 번 더 누르면 신고돼요"; return; }
  b.disabled = true;
  try {
    if (!DEMO) {
      const r = await fetch(SB.url + "/rest/v1/rpc/report_wish", { method: "POST", headers: { ...sbHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ wish_id: w.id }) });
      if (!r.ok) throw new Error(r.status);
    }
    try { localStorage.setItem("room-wish-reported", JSON.stringify([...reportedWishes(), w.id])); } catch (err) {}
    b.textContent = "신고했어요. 살펴볼게요.";
  } catch (err) { b.disabled = false; b.dataset.armed = ""; b.textContent = "신고를 보내지 못했어요"; }
}
const reportedWishes = () => { try { return JSON.parse(localStorage.getItem("room-wish-reported")) || []; } catch (e) { return []; } };
wishDlg.querySelector(".board-close").addEventListener("click", () => wishDlg.close());
wishDlg.addEventListener("click", e => { if (e.target === wishDlg) wishDlg.close(); });
wText.addEventListener("input", () => { $("w-count").textContent = wText.value.length + " / 80"; });
wForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (wForm.website.value) return;
  const body = wText.value.trim(), name = wName.value.trim().slice(0, 12);
  const fail = msg => { wStatus.textContent = msg; wStatus.className = "room-status is-error"; };
  if (body.length < 2) return fail("소원을 두 글자 이상 적어 주세요.");
  for (const [re, msg] of BAD) if (re.test(body + " " + name)) return fail(msg);
  const btn = wForm.querySelector("button[type=submit]");
  btn.disabled = true; wStatus.className = "room-status"; wStatus.textContent = "소원을 띄우는 중이에요…";
  const id = (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 20);
  try {
    if (!DEMO) {
      const r = await fetch(SB.url + "/rest/v1/wishes", { method: "POST", headers: { ...sbHeaders(), "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ id, body, name }) });
      if (!r.ok) throw new Error(r.status);
    }
    wText.value = "";
    wishDlg.close();
    addWish({ id, body, name, t: Date.now() }, true);
    shootingStar(true);
    net.wish();
    toast("누군가를 위한 빛이 떠올랐어요 ✦");
  } catch (err) { fail("소원을 보내지 못했어요. 잠시 뒤 다시 해 주세요."); }
  btn.disabled = false;
});
function onOtherWish() {
  shootingStar(false);
  if (wishesLoaded) setTimeout(loadWishes, 900);
}

// ---------- 바다와 배, 바다 끝의 나의 북극성 ----------
const sail = { on: false, reached: false, visionsLoaded: false };
{ // 바다: 나루터 남쪽으로 끝없이 펼쳐진 물
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(760, 560, 1, 1), new THREE.MeshPhongMaterial({ color: 0x173050, specular: 0x6a86b0, shininess: 60, transparent: true, opacity: 0.93 }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, WATER_Y - 0.01, 62 + SZ + 280);
  sea.receiveShadow = true;
  scene.add(sea);
  // 물결에 반짝이는 별빛 (배를 따라 다님)
  const N = coarse ? 300 : 700, pos = new Float32Array(N * 3), seed = [];
  for (let i = 0; i < N; i++) seed.push([(Math.random() - 0.5) * 120, (Math.random() - 0.5) * 120, Math.random() * 10]);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ map: glowTex, color: 0xcfe0ff, size: 0.45, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  sail.sparkle = { pts: new THREE.Points(g, m), pos, seed, N };
  scene.add(sail.sparkle.pts);
}
// 북극성: 바다로 나갈수록 앞 하늘에서 밝아짐 (sky 안 → 늘 지평선 위에 보임)
const polarTex = canvasTex(256, 256, (g, w) => {
  const c = w / 2, gr = g.createRadialGradient(c, c, 0, c, c, c);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.08, "rgba(255,246,215,.95)"); gr.addColorStop(0.3, "rgba(200,220,255,.3)"); gr.addColorStop(1, "rgba(200,220,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
  g.strokeStyle = "rgba(255,250,230,.7)"; g.lineWidth = 2;
  for (const [dx, dy, L] of [[1, 0, 0.48], [0, 1, 0.48], [0.7, 0.7, 0.22], [-0.7, 0.7, 0.22]]) { g.beginPath(); g.moveTo(c - dx * w * L, c - dy * w * L); g.lineTo(c + dx * w * L, c + dy * w * L); g.stroke(); }
});
const polar = new THREE.Sprite(new THREE.SpriteMaterial({ map: polarTex, fog: false, depthWrite: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
polar.position.set(0, 58, 340); polar.scale.setScalar(40);
sky.add(polar);
const visionStars = [], visionClickable = [], visionIds = new Set();
function addVision(v, fresh) {
  if (visionIds.has(v.id)) return;
  visionIds.add(v.id);
  const r = rng(v.id), a = r() * Math.PI * 2, d = 18 + Math.sqrt(r()) * 95;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setHSL(0.1 + r() * 0.5, 0.5, 0.85), fog: false, depthWrite: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
  sp.position.set(polar.position.x + Math.cos(a) * d * 1.5, Math.max(14, polar.position.y + Math.sin(a) * d * 0.45), polar.position.z - 10);
  sp.scale.setScalar(fresh ? 16 : 7 + r() * 4);
  sp.userData.vision = v; v.sprite = sp; v.base = sp.scale.x; v.p = r() * 10;
  sky.add(sp); visionStars.push(v); visionClickable.push(sp);
}
async function loadVisions() {
  if (sail.visionsLoaded) return; sail.visionsLoaded = true;
  if (DEMO) {
    [["누군가에게 기댈 수 있는 사람이 되는 것", "별"], ["내 속도로 걸어도 괜찮다고 믿는 삶", ""], ["좋아하는 사람들과 작은 가게를 여는 것", "바다"], ["매일 조금씩 나를 아끼는 사람", ""]]
      .forEach(([body, name], i) => addVision({ id: "dv" + i, body, name, t: Date.now() - i * 5e7 }));
    return;
  }
  if (!SB || !SB.url) return;
  try {
    const r = await fetch(SB.url + "/rest/v1/visions?select=id,body,name,created_at&order=created_at.desc&limit=200", { headers: sbHeaders() });
    if (!r.ok) throw new Error(r.status);
    (await r.json()).forEach(v => addVision({ id: v.id, body: v.body, name: v.name, t: Date.parse(v.created_at) }));
  } catch (e) { console.warn("북극성을 불러오지 못했어요", e); }
}
function pickVision(e) {
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(visionClickable, false)[0];
  return hit && hit.object.material.opacity > 0.2 ? hit.object.userData.vision : null;
}
const reportedVisions = () => { try { return JSON.parse(localStorage.getItem("room-vision-reported")) || []; } catch (e) { return []; } };
function readVision(v) {
  const acts = [];
  if (!reportedVisions().includes(v.id) && !String(v.id).startsWith("dv")) acts.push({ label: "신고", cls: "whisper-faint", on: b => {
    if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "한 번 더 누르면 신고돼요"; return; }
    b.disabled = true; b.textContent = "신고했어요. 살펴볼게요.";
    try { localStorage.setItem("room-vision-reported", JSON.stringify(reportedVisions().concat(v.id))); } catch (e) {}
    fetch(SB.url + "/rest/v1/rpc/report_vision", { method: "POST", headers: { ...sbHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ vision_id: v.id }) }).catch(() => {});
  } });
  v.bump = 1;
  whisper({ meta: "누군가의 북극성", text: v.body, by: (v.name || "이름 없이") + " · " + ago(v.t), acts, ms: 9000 });
}
const visionDone = () => { try { return localStorage.getItem("room-vision") === "1"; } catch (e) { return false; } };
function boardBoat() {
  if (!boat || sail.on) return;
  sail.on = true; sail.reached = false;
  keys.clear(); closeStone();
  action.flying = false; action.alt = action.altTarget = 0; action.resting = false; action.seated = false;
  state.x = boat.position.x; state.z = boat.position.z; state.vx = state.vz = 0;
  state.heading = cam.yaw = Math.PI; // 바다(남쪽)를 바라봄
  promptKey = "-"; setPrompt("", "");
  loadVisions();
  actButtons.forEach(b => { if (b.dataset.act === "fly") b.disabled = true; });
}
function leaveBoat(home) {
  if (!sail.on) return;
  sail.on = false;
  boat.position.set(DOCK.x1 + 1.3, WATER_Y + 0.25, DOCK.z1 - 1.5); boat.rotation.set(0, 0.12, 0);
  state.x = 0; state.z = DOCK.z1 - 1.2; state.vx = state.vz = 0; state.heading = cam.yaw = 0;
  if (home) { wisps.reset(new THREE.Vector3(state.x, 1, state.z)); camera.position.set(state.x, 6, state.z + cam.dist); }
  promptKey = "-"; setPrompt("", "");
  actButtons.forEach(b => { if (b.dataset.act === "fly") b.disabled = false; });
}
function updateSail(dt) {
  boat.position.x = state.x; boat.position.z = state.z;
  boat.rotation.y = state.heading + Math.PI;
  if (!sail.reached && state.z > SEA_END - 12) { sail.reached = true; if (!visionDone()) setTimeout(openVision, 1400); }
}
function updateSea(dt, t) {
  const k = sstep((state.z - 70 - SZ) / (SEA_END - 80 - SZ)) * (world.star ? 0 : 1);
  polar.material.opacity = k * (1 - dayK * 0.7);
  polar.scale.setScalar(26 + k * 34 + (reduce ? 0 : Math.sin(t * 1.3) * 2 * k));
  for (const v of visionStars) {
    if (v.bump) v.bump = Math.max(0, v.bump - dt * 0.7);
    v.sprite.material.opacity = sstep((state.z - 95 - SZ) / (SEA_END - 110 - SZ)) * (world.star ? 0 : 1) * (0.7 + 0.3 * Math.sin(t * 1.7 + v.p));
    v.sprite.scale.setScalar(v.base * (1 + (v.bump || 0)));
  }
  const S = sail.sparkle, near = state.z > 50 + SZ;
  S.pts.material.opacity = near ? 0.6 * (1 - dayK * 0.6) : 0;
  if (near) {
    for (let i = 0; i < S.N; i++) {
      const q = S.seed[i];
      let x = q[0] - ((state.x * 0.0 + 0) % 1), z = q[1];
      x = ((x - state.x) % 120 + 180) % 120 - 60 + state.x; z = ((z - state.z) % 120 + 180) % 120 - 60 + state.z;
      const tw = 0.5 + 0.5 * Math.sin(t * 2 + q[2]);
      S.pos[i * 3] = x; S.pos[i * 3 + 1] = heightAt(x, z) < WATER_Y ? WATER_Y + 0.04 : -99; S.pos[i * 3 + 2] = z;
      if (tw < 0.2) S.pos[i * 3 + 1] = -99;
    }
    S.pts.geometry.attributes.position.needsUpdate = true;
  }
}
const visionDlg = $("vision"), vForm = $("vision-form"), vText = $("v-text"), vName = $("v-name"), vStatus = $("v-status");
function openVision() {
  if (!sail.on || visionDlg.open) return;
  keys.clear();
  vName.value = myNick; vStatus.textContent = ""; vStatus.className = "room-status";
  visionDlg.showModal();
  setTimeout(() => vText.focus(), 50);
}
vText.addEventListener("input", () => { $("v-count").textContent = vText.value.length + " / 120"; });
visionDlg.querySelector(".board-close").addEventListener("click", () => visionDlg.close());
$("v-look").addEventListener("click", () => visionDlg.close());
vForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (vForm.website.value) return;
  const body = vText.value.trim(), name = vName.value.trim().slice(0, 12);
  const fail = msg => { vStatus.textContent = msg; vStatus.className = "room-status is-error"; };
  if (body.length < 2) return fail("두 글자 이상 적어 주세요.");
  for (const [re, msg] of BAD) if (re.test(body + " " + name)) return fail(msg);
  const btn = vForm.querySelector("button[type=submit]");
  btn.disabled = true; vStatus.className = "room-status"; vStatus.textContent = "별을 띄우는 중이에요…";
  const id = (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 20);
  try {
    if (!DEMO) {
      const r = await fetch(SB.url + "/rest/v1/visions", { method: "POST", headers: { ...sbHeaders(), "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ id, body, name }) });
      if (!r.ok) throw new Error(r.status);
    }
    try { localStorage.setItem("room-vision", "1"); } catch (err) {}
    vText.value = ""; visionDlg.close();
    addVision({ id, body, name, t: Date.now() }, true);
    shootingStar(true);
    toast("나의 북극성이 떴어요 ✦");
  } catch (err) { fail("별을 띄우지 못했어요. 잠시 뒤 다시 해 주세요."); }
  btn.disabled = false;
});

// 별똥별: 하늘(카메라를 따라다니는 sky) 안에서 그어짐 → 숲에서도 별에서도 보임
const shots = [];
function shootingStar(big) {
  const az = cam.yaw + Math.PI + (Math.random() - 0.5) * 0.8, side = Math.random() < 0.5 ? -1 : 1;
  const el0 = (world.star ? 0.2 : 0.22) + Math.random() * 0.06, el1 = el0 - 0.16;
  const dir = (a, e) => new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(220);
  const from = dir(az - side * 0.35, el0), to = dir(az + side * 0.35, el1);
  const N = 45, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const trail = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTex, size: big ? 7 : 5.5, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff3c8, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  head.scale.setScalar(big ? 16 : 12);
  sky.add(trail, head);
  shots.push({ from, to, trail, head, t: 0, hist: [], N, pos, col });
}
function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    s.t += dt;
    const p = Math.min(1, s.t / 2.4), e = 1 - Math.pow(1 - p, 2);
    const cur = s.from.clone().lerp(s.to, e);
    s.head.position.copy(cur);
    if (p < 1) s.hist.unshift(cur); else s.hist.pop();
    if (s.hist.length > s.N) s.hist.length = s.N;
    const fade = p < 1 ? 1 : Math.max(0, 1 - (s.t - 2.4) / 0.8);
    s.head.material.opacity = fade;
    for (let k = 0; k < s.N; k++) {
      const h = s.hist[Math.min(k, s.hist.length - 1)] || cur, a = (1 - k / s.N) * fade;
      s.pos.set([h.x, h.y, h.z], k * 3);
      s.col.set([a, a * 0.92, a * 0.75], k * 3);
    }
    s.trail.geometry.attributes.position.needsUpdate = true;
    s.trail.geometry.attributes.color.needsUpdate = true;
    if (fade <= 0) { sky.remove(s.trail, s.head); s.trail.geometry.dispose(); shots.splice(i, 1); }
  }
}

// 알림 한 줄
const toastEl = $("forest-toast");
let toastTimer = 0;
function toast(msg) {
  toastEl.textContent = msg; toastEl.hidden = false; toastEl.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.classList.remove("is-on"); setTimeout(() => { toastEl.hidden = true; }, 600); }, 4200);
}
const nudged = new Set();
function nudge(msg) { if (!nudged.has(msg)) { nudged.add(msg); toast(msg); } }

// 세계 사이 이동
const warpEl = $("warp"), leaveBtn = $("star-leave"), mapEl = $("forest-map");
let warping = false;
function warp(toStar) {
  if (warping || world.star === toStar) return;
  warping = true;
  keys.clear(); action.climb = 0;
  warpEl.querySelector("p").textContent = toStar ? "소원의 별로 올라가는 중…" : "숲으로 내려가는 중…";
  warpEl.hidden = false;
  requestAnimationFrame(() => warpEl.classList.add("is-on"));
  setTimeout(() => {
    world.star = toStar;
    action.resting = false;
    if (toStar) {
      state.x = 0; state.z = 11; state.heading = 0; cam.yaw = 0;
      action.flying = true; action.alt = action.altTarget = 7;
      if (!wishesLoaded) { wishesLoaded = true; loadWishes(); }
    } else {
      state.x = (Math.random() - 0.5) * 8; state.z = 8 + Math.random() * 4;
      action.flying = true; action.alt = action.altTarget = 34;
    }
    state.vx = state.vz = 0;
    soul.position.set(state.x, groundAt(state.x, state.z) + 1 + action.alt, state.z);
    camera.position.set(state.x, soul.position.y + 4, state.z + cam.dist);
    wisps.reset(soul.position);
    for (let i = 0; i < TRAIL; i++) trailPos.set([state.x, soul.position.y, state.z], i * 3);
    applySky();
    leaveBtn.hidden = !toStar; mapEl.hidden = toStar;
    near = null; nearWish = null; nearWell = false; promptKey = "-"; setPrompt("", ""); closeStone();
    music.setWorld(toStar);
    net.resend();
    warpEl.classList.remove("is-on");
    setTimeout(() => { warpEl.hidden = true; }, 900);
    warping = false;
  }, 1000);
}
leaveBtn.addEventListener("click", () => { leaveBtn.blur(); warp(false); });

// 가까이 있는 것에 따라 버튼 하나로: 돌탑 열기 / 소원 읽기 / 소원 빌기
let nearWish = null, nearWell = false, promptKey = "";
function usePrompt() {
  if (world.star) { if (nearWish) readWish(nearWish); else if (nearWell) openWishForm(); }
  else if (promptKey === "boat") boardBoat();
  else if (promptKey === "land") leaveBoat(false);
  else if (promptKey === "home") leaveBoat(true);
  else if (promptKey === "vision") openVision();
  else if (promptKey === "sit" || promptKey === "stand") doAction("rest");
  else if (near) openCairn(near);
}
function setPrompt(key, text) {
  if (key === promptKey) return;
  promptKey = key;
  promptBtn.hidden = !key;
  if (key) promptBtn.textContent = (coarse ? "" : "E · ") + text;
}
function wishLabel(w) {
  if (labelFor === w) return;
  if (lanternLabel) { starWorld.remove(lanternLabel); lanternLabel.material.map.dispose(); lanternLabel.material.dispose(); lanternLabel = null; }
  labelFor = w;
  if (!w) return;
  const short = w.body.length > 15 ? w.body.slice(0, 14) + "…" : w.body;
  lanternLabel = label(short, { size: 0.8, sub: w.name || "" });
  starWorld.add(lanternLabel);
}

// ---------- 음악: 직접 만든 소리 (Web Audio로 그때그때 연주, 저작권 걱정 없음) ----------
const music = (() => {
  let ctx = null, master = null, wet = null, timer = 0, on = false, star = false, step = 0;
  let out = null, amb = {}, envNow = { water: 0, fire: 0, bugs: 0, birds: 0 };
  const midi = n => 440 * Math.pow(2, (n - 69) / 12);
  const CHORDS = [[48, 55, 64, 71], [45, 52, 60, 67], [41, 48, 57, 64], [43, 50, 59, 62]]; // C△7 Am7 F△7 G
  const PENTA = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
  function setup() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2400;
    const conv = ctx.createConvolver(), len = ctx.sampleRate * 4.5, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    conv.buffer = buf;
    wet = ctx.createGain(); wet.gain.value = 0.55;
    out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
    master.gain.value = 0.9;
    master.connect(lp); lp.connect(out); lp.connect(conv); conv.connect(wet); wet.connect(out);
    // 주변 소리: 모두 그 자리에서 만든 소리 (녹음 파일 없음)
    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const loopNoise = () => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };
    // 물결: 낮은 대역 잡음에 느린 출렁임
    const wSrc = loopNoise(), wF = ctx.createBiquadFilter(); wF.type = "lowpass"; wF.frequency.value = 520;
    amb.water = ctx.createGain(); amb.water.gain.value = 0;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.18; lfoG.gain.value = 260; lfo.connect(lfoG); lfoG.connect(wF.frequency); lfo.start();
    wSrc.connect(wF); wF.connect(amb.water); amb.water.connect(out);
    // 모닥불: 타닥거림은 loop에서, 바탕 웅웅거림은 여기서
    const fSrc = loopNoise(), fF = ctx.createBiquadFilter(); fF.type = "bandpass"; fF.frequency.value = 900; fF.Q.value = 0.7;
    amb.fire = ctx.createGain(); amb.fire.gain.value = 0; fSrc.connect(fF); fF.connect(amb.fire); amb.fire.connect(out);
    amb.crackle = ctx.createGain(); amb.crackle.gain.value = 0; amb.crackle.connect(out);
    amb.bugs = ctx.createGain(); amb.bugs.gain.value = 0; amb.bugs.connect(out);
    amb.birds = ctx.createGain(); amb.birds.gain.value = 0; amb.birds.connect(conv); amb.birds.connect(out);
  }
  function chirp(t0, f, n, dest, vol) { // 풀벌레·새 소리 한 마디
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t0 + i * 0.07;
      o.type = "sine"; o.frequency.setValueAtTime(f, s); o.frequency.linearRampToValueAtTime(f * (dest === amb.birds ? 1.25 : 1.02), s + 0.05);
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(vol, s + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.05);
      o.connect(g); g.connect(dest); o.start(s); o.stop(s + 0.06);
    }
  }
  function crackle(t0) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), hp = ctx.createBiquadFilter();
    const b = ctx.createBuffer(1, 600, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    s.buffer = b; hp.type = "highpass"; hp.frequency.value = 1500; g.gain.value = 0.25 + Math.random() * 0.4;
    s.connect(hp); hp.connect(g); g.connect(amb.crackle); s.start(t0);
  }
  function pad(notes, t0) {
    for (const n of notes) for (const det of [-5, 5]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = midi(n + (star ? 12 : 0)); o.detune.value = det;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.035, t0 + 3); g.gain.setValueAtTime(0.035, t0 + 7); g.gain.linearRampToValueAtTime(0, t0 + 11);
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + 11.2);
    }
  }
  function bell(t0) {
    const o = ctx.createOscillator(), g = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    o.type = "sine"; o.frequency.value = midi(PENTA[Math.floor(Math.random() * PENTA.length)] + (star ? 12 : 0));
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.06, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 3);
    o.connect(g);
    if (pan) { pan.pan.value = Math.random() * 1.4 - 0.7; g.connect(pan); pan.connect(master); } else g.connect(master);
    o.start(t0); o.stop(t0 + 3.1);
  }
  function loop() {
    const t0 = ctx.currentTime + 0.1;
    pad(CHORDS[step++ % CHORDS.length], t0);
    const n = star ? 6 : 3;
    for (let i = 0; i < n; i++) if (Math.random() < 0.8) bell(t0 + 0.5 + Math.random() * 7.5);
    if (!star) {
      for (let i = 0; i < 14; i++) chirp(t0 + Math.random() * 8, 4300 + Math.random() * 600, 3 + Math.floor(Math.random() * 3), amb.bugs, 0.02);
      for (let i = 0; i < 3; i++) chirp(t0 + Math.random() * 8, 2200 + Math.random() * 900, 2 + Math.floor(Math.random() * 4), amb.birds, 0.03);
      for (let i = 0; i < 40; i++) crackle(t0 + Math.random() * 8);
    }
    timer = setTimeout(loop, 8000);
  }
  return {
    toggle() {
      on = !on;
      if (on) {
        if (!ctx) setup();
        ctx.resume();
        out.gain.cancelScheduledValues(ctx.currentTime);
        out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
        out.gain.linearRampToValueAtTime(1, ctx.currentTime + 2);
        clearTimeout(timer); loop();
      } else if (ctx) {
        out.gain.cancelScheduledValues(ctx.currentTime);
        out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
        out.gain.linearRampToValueAtTime(0, ctx.currentTime + 1);
        clearTimeout(timer);
      }
      return on;
    },
    setWorld(s) { star = s; },
    env(e) { // 자리마다 다른 소리: 물가, 모닥불, 밤 풀벌레, 낮 새소리
      if (!ctx || !on) return;
      const tt = ctx.currentTime + 0.3;
      amb.water.gain.linearRampToValueAtTime(e.water * 0.22, tt);
      amb.fire.gain.linearRampToValueAtTime(e.fire * 0.05, tt);
      amb.crackle.gain.linearRampToValueAtTime(e.fire * 0.5, tt);
      amb.bugs.gain.linearRampToValueAtTime(e.bugs * 0.9, tt);
      amb.birds.gain.linearRampToValueAtTime(e.birds * 0.8, tt);
    },
  };
})();
const musicBtn = $("music-btn");
let musicOn = false, musicTouched = false;
function setMusic(on) {
  if (on === musicOn) return;
  musicOn = music.toggle();
  musicBtn.setAttribute("aria-pressed", musicOn);
  musicBtn.textContent = musicOn ? "♪ 소리 끄기" : "♪ 소리 켜기";
}
musicBtn.addEventListener("click", e => { e.stopPropagation(); musicTouched = true; setMusic(!musicOn); musicBtn.blur(); });
// 소리는 기본으로 켜짐: 브라우저가 첫 클릭·키 입력 전에는 소리를 막으므로, 숲에 들어가는 첫 동작에 맞춰 켬
const autoMusic = e => { if (e && e.target === musicBtn) return; if (!musicTouched) { musicTouched = true; setMusic(true); } };
for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, autoMusic, { once: true, capture: true });
$("door-nick")?.addEventListener("submit", autoMusic);

// ---------- 휴대폰 몰입 화면: 사이트 메뉴를 걷어 내고 숲만 화면 가득 ----------
const exitBtn = document.getElementById("forest-exit"), installBtn = document.getElementById("forest-install");
const roomEl = document.querySelector(".room");
function immersive(on) {
  document.documentElement.classList.toggle("forest-immersive", on);
  exitBtn.hidden = !on;
  const top = () => { section.scrollTop = 0; scrollTo(0, 0); };
  top(); setTimeout(top, 80); setTimeout(top, 450); // 입력창 포커스로 밀려 올라간 화면을 제자리로
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  if (on && section.requestFullscreen && !document.fullscreenElement) section.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  setTimeout(resize, 60); setTimeout(resize, 400);
}
if (coarse) {
  $("door-nick")?.addEventListener("submit", () => immersive(true));
  if (roomEl.classList.contains("is-in")) { // 다시 들어온 사람: 첫 손길에 화면을 채움
    immersive(true);
    canvas.addEventListener("pointerdown", () => { if (section.requestFullscreen && !document.fullscreenElement && document.documentElement.classList.contains("forest-immersive")) section.requestFullscreen({ navigationUI: "hide" }).catch(() => {}); }, { once: true });
  }
  document.addEventListener("fullscreenchange", () => setTimeout(resize, 60));
  document.addEventListener("gesturestart", e => { if (document.documentElement.classList.contains("forest-immersive")) e.preventDefault(); }); // 아이폰 두 손가락 확대 막기
}
exitBtn.addEventListener("click", () => immersive(false));
$("nick-chip")?.addEventListener("click", () => immersive(false));
let installEvt = null; // 안드로이드: '앱으로 설치' (아이폰은 공유 → 홈 화면에 추가)
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; installBtn.hidden = false; });
installBtn.addEventListener("click", async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) {} installEvt = null; installBtn.hidden = true; });
if (matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches) document.documentElement.classList.add("forest-app");
if ("ResizeObserver" in window) new ResizeObserver(() => resize()).observe(section);
// 길게 눌러도 글자 선택·복사 메뉴가 뜨지 않게 (글을 쓰는 칸은 예외)
const editable = t => t && t.closest && t.closest("input, textarea, [contenteditable], .whisper-text, .forest-board");
section.addEventListener("contextmenu", e => { if (!editable(e.target)) e.preventDefault(); });
section.addEventListener("selectstart", e => { if (!editable(e.target)) e.preventDefault(); });

// ---------- 화면 크기 ----------
function resize() {
  const w = section.clientWidth, h = section.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = baseFov = w < 640 ? 70 : 60;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
onSky = () => {
  const flies = flyGeo.userData.mat;
  if (flies) flies.opacity = world.star ? 0 : 0.9 * (1 - dayK);
};
applySky();
setInterval(applySky, 60000);

// ---------- 매 프레임 ----------
let last = performance.now(), t = 0, ambT = 0, frame = 0, poolT = 0, fpsT = 0, fpsN = 0;
const LIGHTS = coarse ? 2 : 4, pool = [];
for (let i = 0; i < LIGHTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 1.5); scene.add(l); pool.push({ l, src: null }); }
function updatePool(dt) {
  poolT -= dt;
  if (poolT < 0) { // 0.3초마다 가장 가까운 불빛을 고름
    poolT = 0.3;
    const p = soul.position;
    const near = vlights.map(v => [v, v.position.distanceToSquared(p)]).sort((a, b) => a[1] - b[1]).slice(0, LIGHTS);
    pool.forEach((s, i) => { s.src = near[i] ? near[i][0] : null; });
  }
  for (const s of pool) {
    const v = s.src;
    if (!v) { s.l.intensity = 0; continue; }
    s.l.position.copy(v.position); s.l.color.copy(v.color); s.l.distance = v.distance; s.l.decay = v.decay;
    s.l.intensity += (v.intensity - s.l.intensity) * 0.5;
  }
}
function adaptResolution(dt) { // 버벅이면 화면 해상도를 조금 낮추고, 여유 있으면 다시 올림
  fpsT += dt; fpsN++;
  if (fpsT < 2) return;
  const fps = fpsN / fpsT; fpsT = 0; fpsN = 0;
  let next = pixelRatio;
  if (fps < 40) next = Math.max(0.75, pixelRatio - 0.25);
  else if (fps > 57) next = Math.min(maxRatio, pixelRatio + 0.125);
  if (next !== pixelRatio) { pixelRatio = next; renderer.setPixelRatio(pixelRatio); resize(); }
}
const camPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
camera.position.set(0, 6, 17);
wisps.reset(new THREE.Vector3(state.x, 1, state.z));
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05);
  last = now; t += dt;

  let f = 0, s = 0;
  if (!board.open && !wishDlg.open && !visionDlg.open && !warping) {
    if (keys.has("w") || keys.has("arrowup")) f += 1;
    if (keys.has("s") || keys.has("arrowdown")) f -= 1;
    if (keys.has("a") || keys.has("arrowleft")) s -= 1;
    if (keys.has("d") || keys.has("arrowright")) s += 1;
  }
  // 좌우(A·D, ←·→)는 옆걸음 대신 시선과 영혼이 함께 방향을 돌림
  if (Math.abs(s) > 0.05) {
    cam.yaw -= s * 1.9 * dt;
    if (Math.abs(f) < 0.05) { let d = cam.yaw - state.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); state.heading += d * Math.min(1, dt * 8); }
    s = 0;
  }
  // 조이스틱은 화면 기준 그 방향으로 걷고, 카메라가 천천히 뒤를 따라옴 (요즘 모바일 게임 방식)
  if (stick.id != null && !board.open && !wishDlg.open && !visionDlg.open && !warping) {
    f -= stick.y; s += stick.x;
    const sm = Math.hypot(stick.x, stick.y);
    if (sm > 0.25 && !drag) cam.yaw -= stick.x * Math.min(1.4, sm * 1.6) * dt * (stick.y < 0.3 ? 1 : 0.4);
  }
  const mag = Math.min(1, Math.hypot(f, s));
  if (mag > 0.2 && action.resting) doAction("rest");
  const act = updateActions(dt);
  const flyK = Math.min(1, action.alt / 4);
  const fast = keys.has("shift") || action.dash;
  const speed = (fast ? 13 + flyK * 13 : 5.5 + flyK * 4) * mag * (sail.on ? 1.6 : 2); // 걷기·날기는 12-12에 2배 (배는 그대로)
  dashK += ((fast && mag > 0.2 ? 1 : 0) - dashK) * Math.min(1, dt * 4); // 빠르게 움직이면 화면이 살짝 넓어짐
  const fov = baseFov + dashK * 9;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  let tx = 0, tz = 0;
  if (mag > 0.05) {
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    const n = Math.hypot(f, s);
    tx = ((fx * f + rx * s) / n) * speed; tz = ((fz * f + rz * s) / n) * speed;
    if (action.alt < 6 && speed > 0.1 && !sail.on) { // 앞에 나무가 있으면 미리 살짝 비켜 감
      let dx = tx / speed, dz = tz / speed;
      const px = -dz, pz = dx, look = 2.6 + speed * 0.12;
      let steer = 0;
      for (const o of (world.star ? starObstacles : obstacles)) {
        if (o.wall) continue; // 오두막 벽·가구는 비켜 가지 않고 미끄러지기만
        const rx2 = o.x - state.x, rz2 = o.z - state.z;
        if (Math.abs(rx2) > look + 2 || Math.abs(rz2) > look + 2) continue;
        const along = rx2 * dx + rz2 * dz;
        if (along <= 0 || along > look) continue;
        const lat = rx2 * px + rz2 * pz, clear = o.r + 0.75;
        if (Math.abs(lat) >= clear) continue;
        const w = (1 - Math.abs(lat) / clear) * (1 - along / look);
        steer += (lat > 0.02 ? -1 : lat < -0.02 ? 1 : (steer >= 0 ? 1 : -1)) * w;
      }
      if (steer) {
        steer = Math.max(-1.6, Math.min(1.6, steer * 1.8));
        dx += px * steer; dz += pz * steer;
        const L = Math.hypot(dx, dz); tx = dx / L * speed; tz = dz / L * speed;
      }
    }
    let d = Math.atan2(-tx, -tz) - state.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    state.heading += d * Math.min(1, dt * 8);
  }
  state.vx += (tx - state.vx) * Math.min(1, dt * 6);
  state.vz += (tz - state.vz) * Math.min(1, dt * 6);
  const px = state.x, pz = state.z;
  state.x += state.vx * dt; state.z += state.vz * dt;
  const wet = (x, z) => !world.star && !sail.on && action.alt < 1 && !onDock(x, z) && (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 6 || seaK(x, z) > 0) && heightAt(x, z) < WATER_Y + 0.25;
  const offshore = (x, z) => z > DOCK.z1 + 2 && seaK(x, z) > 0.02; // 선착장 끝 너머 바다
  if (!sail.on && !world.star && offshore(state.x, state.z)) { // 배 없이는 바다로 나갈 수 없음 (날아도)
    if (!offshore(state.x, pz)) { state.z = pz; state.vz *= 0.3; } else if (!offshore(px, state.z)) { state.x = px; state.vx *= 0.3; } else { state.x = px; state.z = pz; state.vx *= 0.2; state.vz *= 0.2; }
  }
  if (sail.on) { // 배는 물 위에서만: 물가에 닿으면 미끄러지듯 비껴감
    const dry = (x, z) => heightAt(x, z) > WATER_Y - 0.45 && !onDock(x, z);
    if (dry(state.x, state.z)) { if (!dry(state.x, pz)) { state.z = pz; state.vz *= 0.4; } else if (!dry(px, state.z)) { state.x = px; state.vx *= 0.4; } else { state.x = px; state.z = pz; state.vx *= 0.2; state.vz *= 0.2; } }
  } // 호수에서만 (숲의 낮은 땅은 막지 않음)
  if (wet(state.x, state.z)) { // 물가에서는 멈추지 않고 물가를 따라 미끄러짐 (선착장은 됨)
    if (!wet(state.x, pz)) { state.z = pz; state.vz *= 0.5; }
    else if (!wet(px, state.z)) { state.x = px; state.vx *= 0.5; }
    else { state.x = px; state.z = pz; state.vx *= 0.3; state.vz *= 0.3; }
  }
  const obs = world.star ? starObstacles : obstacles;
  if (action.alt < 6 && !sail.on) for (let pass = 0; pass < 2; pass++) for (const o of obs) { // 나무 위로 날 때는 부딪히지 않음
    const dx = state.x - o.x, dz = state.z - o.z;
    if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
    const d = Math.hypot(dx, dz), min = o.r + 0.3;
    if (d >= min || d < 0.0001) continue;
    const nx = dx / d, nz = dz / d;
    state.x = o.x + nx * min; state.z = o.z + nz * min;
    // 부딪히면 멈추지 않고 옆으로 살짝 돌아 지나감: 안쪽으로 향하던 속도를 둘레 방향으로 바꿈
    const vn = state.vx * nx + state.vz * nz;
    if (vn < 0) {
      let tx = -nz, tz = nx;
      if (state.vx * tx + state.vz * tz < 0) { tx = -tx; tz = -tz; }
      state.vx -= vn * nx; state.vz -= vn * nz;
      state.vx += tx * -vn * 0.8; state.vz += tz * -vn * 0.8;
    }
  }
  const R = Math.hypot(state.x, state.z), maxR = world.star ? ISLAND_R + 14 : FOREST_R;
  if (sail.on) { state.x = Math.max(-260, Math.min(260, state.x)); state.z = Math.min(SEA_END + 8, state.z); }
  else if (R > maxR) { state.x *= maxR / R; state.z *= maxR / R; }
  // 별 가장자리 밖으로 내려앉으면 숲으로 떨어짐
  if (world.star && !warping && R > ISLAND_R - 0.4 && action.alt < 1.2) warp(false);

  const moving = Math.hypot(state.vx, state.vz);
  const gy = sail.on ? WATER_Y - 0.3 : groundAt(state.x, state.z);
  const bob = reduce || sail.on ? 0 : Math.sin(t * 2.2) * 0.12;
  if (sail.on) updateSail(dt);
  soul.position.set(state.x, gy + 1.05 - action.rest * 0.7 + bob * (1 - action.rest * 0.7) + act.lift, state.z);
  body.rotation.y = state.heading + act.spin;
  body.rotation.x = -Math.min(0.35 + flyK * 0.25, moving * (0.035 + flyK * 0.03));
  const flicker = reduce ? 1 : 1 + Math.sin(t * 5.3) * 0.05 + Math.sin(t * 8.1) * 0.03;
  veil.scale.setScalar(flicker);
  veil.material.opacity = 0.16 + 0.1 * act.light;
  wisps.update(soul.position, state.heading, dt, t, 0);
  halo.material.opacity = (0.75 + (reduce ? 0 : Math.sin(t * 1.7) * 0.15)) * (0.5 + 0.5 * act.light);
  halo.scale.setScalar(2.4 * (0.7 + 0.3 * act.light));
  soulLight.intensity = (10 + (reduce ? 0 : Math.sin(t * 1.7) * 1.5)) * act.light;

  trailT += dt;
  if (trailT > 0.05) {
    trailT = 0;
    trailPos.set([soul.position.x + (Math.random() - 0.5) * 0.2, soul.position.y + (Math.random() - 0.5) * 0.2, soul.position.z + (Math.random() - 0.5) * 0.2], trailI * 3);
    trailI = (trailI + 1) % TRAIL;
  }
  for (let i = 0; i < TRAIL; i++) trailPos[i * 3 + 1] += dt * 0.25;
  trailGeo.attributes.position.needsUpdate = true;

  // 카메라: 조금 먼 3인칭. 날아오를 때는 위를 올려다보도록 기울어짐
  const skyLook = action.seated ? 0 : action.rest; // 그냥 쉬면 하늘을 보고, 모닥불 곁에 앉으면 불을 봄
  const pitch = ((cam.pitch - cam.tilt * 0.42) * (1 - skyLook) + 0.02 * skyLook) * (1 - cabinInside) + (0.85 - 0.25 * Math.max(fireSit, boardLook * 2)) * cabinInside;
  const dist = cam.dist * (1 - action.rest * 0.35) * (1 + flyK * 0.3) * (1 - cabinInside * (0.5 + 0.12 * fireSit)); // 오두막 안에선 가까이, 위에서 (난로 앞에 앉으면 낮게)
  const ch = Math.cos(pitch) * dist, cy = Math.sin(pitch) * dist;
  camPos.set(state.x + Math.sin(cam.yaw) * ch, soul.position.y + cy + 0.6, state.z + Math.cos(cam.yaw) * ch);
  // 카메라와 영혼 사이에 나무가 있으면 카메라를 앞으로 당김
  if (!world.star) {
    const ax = state.x, az = state.z, bx = camPos.x - ax, bz = camPos.z - az, L2 = bx * bx + bz * bz;
    let k = 1;
    if (action.alt < 6 && cabinInside < 0.3) for (const o of obstacles) {
      if (o.wall) continue;
      const ox = o.x - ax, oz = o.z - az;
      if (Math.abs(ox) > dist + 2 || Math.abs(oz) > dist + 2) continue;
      const u = Math.max(0, Math.min(1, (ox * bx + oz * bz) / L2));
      if (Math.hypot(ox - bx * u, oz - bz * u) < o.r + 1.4 && u > 0.12) k = Math.min(k, Math.max(0.3, u - 0.1));
    }
    camPos.x = ax + bx * k; camPos.z = az + bz * k; camPos.y = soul.position.y + (camPos.y - soul.position.y) * (0.6 + 0.4 * k);
  }
  camPos.y = Math.max(camPos.y, Math.max(groundAt(camPos.x, camPos.z), WATER_Y) + 0.8);
  camera.position.lerp(camPos, Math.min(1, dt * 6));
  const up = skyLook * 7 + cam.tilt * 6;
  lookAt.set(state.x - Math.sin(cam.yaw) * (skyLook * 6 + action.rest * 1.5 + cam.tilt * 3), soul.position.y + 0.8 + up - (action.seated ? 0.6 : 0), state.z - Math.cos(cam.yaw) * (skyLook * 6 + action.rest * 1.5 + cam.tilt * 3));
  camera.lookAt(lookAt);
  sky.position.copy(camera.position);
  moonLight.position.set(state.x + lightDir.x, gy + lightDir.y, state.z + lightDir.z);
  moonLight.target.position.set(state.x, gy, state.z);

  if (!world.star) {
    const cullD = Math.min(400, 2.1 / Math.max(0.004, scene.fog.density)) + action.alt * 2;
    if (cabinGroup) cabinGroup.visible = Math.hypot(CABIN.x - state.x, CABIN.z - state.z) < cullD + 8;
    let best = null, bd = 4.2;
    for (const c of cairns) {
      const d = Math.hypot(c.x - state.x, c.z - state.z) * (c.inCabin ? 1.5 : 1);
      if (d < bd) { bd = d; best = c; }
      c.label.material.opacity = Math.max(0, Math.min(1, (34 - d) / 12));
      if (!c.inCabin) c.label.visible = c.label.material.opacity > 0.01;
      c.group.visible = d < cullD; // 안개에 완전히 가려지는 먼 돌탑은 그리지 않음
    }
    near = sail.on ? null : best;
    if (sail.on) {
      const atEnd = state.z > SEA_END - 12, nearDock = Math.hypot(state.x, state.z - DOCK.z1) < 6;
      setPrompt(atEnd && !visionDone() ? "vision" : nearDock ? "land" : "home", atEnd && !visionDone() ? "나의 북극성 남기기" : nearDock ? "배에서 내리기" : "나루터로 돌아가기");
    } else if (!near && boat && action.alt < 1.5 && Math.hypot(boat.position.x - state.x, boat.position.z - state.z) < 4) setPrompt("boat", "배 타기");
    else if (!near && CABIN && cabinInside > 0.5 && Math.hypot(CABIN.seat.x - state.x, CABIN.seat.z - state.z) < 2.6) setPrompt(fireSit > 0.5 ? "stand" : "sit", fireSit > 0.5 ? "일어나기" : "난로 앞에 앉기");
    else setPrompt(near ? "c:" + near.id : "", near ? (near.board ? "포스트잇 붙이기" : "‘" + near.word + "’에 내 돌 올리기") : "");
    if (near) nudge("돌을 눌러 보세요");
    if (reading3 && Math.hypot(reading3.c.x - state.x, reading3.c.z - state.z) > 14) closeStone(); // 멀어지면 사라짐
  } else {
    let best = null, bd = 2.8;
    const sy = soul.position.y - STAR_Y;
    for (const w of lanterns) {
      if (w.rise < 1) { // 방금 빈 소원은 우물에서 제자리로 떠오름
        w.rise = Math.min(1, w.rise + dt * 0.35);
        const e = 1 - Math.pow(1 - w.rise, 3);
        w.sprite.position.set(w.x * e, 1 + (w.y - 1) * e + Math.sin(e * Math.PI) * 3, w.z * e);
      } else {
        w.sprite.position.set(w.x + Math.sin(t * 0.3 + w.p) * 0.3, w.y + Math.sin(t * 0.8 + w.p) * 0.35, w.z + Math.cos(t * 0.27 + w.p) * 0.3);
      }
      const d = Math.hypot(w.sprite.position.x - state.x, w.sprite.position.z - state.z) + Math.max(0, Math.abs(w.sprite.position.y - sy) - 3) * 0.5;
      const pulse = reduce ? 1 : 1 + Math.sin(t * 2 + w.p) * 0.12;
      if (w.bump) { w.bump = Math.max(0, w.bump - dt * 0.8); }
      w.sprite.scale.setScalar(1.5 * pulse * (w === nearWish ? 1.5 : 1) * (1 + (w.bump || 0) * 1.5));
      if (d < bd) { bd = d; best = w; }
    }
    nearWish = best;
    nearWell = !nearWish && Math.hypot(state.x, state.z) < 4.5;
    wishLabel(nearWish);
    if (lanternLabel) lanternLabel.position.set(nearWish.sprite.position.x, nearWish.sprite.position.y + 1.3, nearWish.sprite.position.z);
    setPrompt(nearWish ? "w:" + nearWish.id : nearWell ? "well" : "", nearWish ? "이 소원 듣기" : "누군가를 위해 빌기");
  }

  for (let i = falling.length - 1; i >= 0; i--) {
    const m = falling[i];
    m.position.y -= dt * 9;
    if (m.position.y <= m.userData.targetY) { m.position.y = m.userData.targetY; falling.splice(i, 1); }
  }

  if (!reduce && !world.star) {
    for (let i = 0; i < FLIES; i++) {
      const p = flySeed[i];
      let fx = p.x + Math.sin(t * 0.4 + p.p) * 1.5;
      let fy = heightAt(p.x, p.z) + p.y + Math.sin(t * 0.9 + p.p * 2) * 0.4;
      let fz = p.z + Math.cos(t * 0.35 + p.p) * 1.5;
      if (action.glow >= 0 && Math.hypot(p.x - state.x, p.z - state.z) < 22) { // 빛 퍼뜨리기: 반딧불이 모여듦
        const k = Math.min(1, action.glow / 1.5) * Math.max(0, Math.min(1, (5 - action.glow) / 1.2));
        const a = t * 0.8 + p.p * 6, rr = 1.2 + (p.p % 1) * 1.6;
        fx += (soul.position.x + Math.cos(a) * rr - fx) * k;
        fy += (soul.position.y + Math.sin(a * 1.3) * 0.8 - fy) * k;
        fz += (soul.position.z + Math.sin(a) * rr - fz) * k;
      }
      flyPos[i * 3] = fx; flyPos[i * 3 + 1] = fy; flyPos[i * 3 + 2] = fz;
    }
    flyGeo.attributes.position.needsUpdate = true;
    for (const g of groups) g.label.material.opacity = Math.max(0.15, Math.min(1, (Math.hypot(g.x - state.x, g.z - state.z) - 6) / 10));
    for (const g of groups) g.glow.intensity = 14 * (1 - dayK * 0.6) * (0.85 + Math.sin(t * 11 + g.x) * 0.08 + Math.sin(t * 23 + g.z) * 0.05); // 모닥불처럼 일렁임
    updateFires(dt, t);
    const gc = waterGlints.geometry.attributes.color;
    for (let i = 0; i < gc.count; i++) { const v = Math.max(0, Math.sin(t * (1.3 + (i % 7) * 0.4) + i * 2.1)) ** 6 * (0.5 + 0.5 * (1 - dayK)); gc.setXYZ(i, v, v, v * 0.9); }
    gc.needsUpdate = true;
    lampReflections.forEach((m, i) => { m.scale.x = 1 + Math.sin(t * 2.3 + i) * 0.25; m.material.opacity = (0.45 + Math.sin(t * 3.1 + i * 2) * 0.1) * (1 - dayK * 0.7); });
  }
  if (!reduce) wishStar.material.rotation = Math.sin(t * 0.3) * 0.1;
  if (riverTex && !reduce) riverTex.offset.x -= dt * 0.12;
  updateSea(dt, t);
  updateCabin(dt, t);
  if (world.star) for (const pl of planets) { pl.mesh.rotation.y += dt * pl.spin; if (pl.mesh.userData.clouds) pl.mesh.userData.clouds.rotation.y += dt * pl.spin * 1.4; }
  if (!world.star) {
    boat.position.y = WATER_Y + 0.25 + Math.sin(t * 1.1) * (sail.on ? 0.06 : 0.025);
    boat.rotation.z = Math.sin(t * 0.9) * 0.04; boat.rotation.x = Math.sin(t * 0.7 + 1) * 0.02;
    for (const d of dockLights) { const f = 1 + Math.sin(t * 7 + d.p * 5) * 0.06 + Math.sin(t * 13 + d.p) * 0.04; d.light.intensity = 9 * f * (1 - dayK * 0.6); d.glow.material.opacity = 0.5 * f * (1 - dayK * 0.5); }
  }

  if (world.star) {
    for (let i = 0; i < DUST; i++) {
      const q = dustSeed[i], a = q.a + t * q.s;
      dustPos[i * 3] = Math.cos(a) * q.d; dustPos[i * 3 + 1] = q.y + Math.sin(t * 0.3 + q.p) * 0.8; dustPos[i * 3 + 2] = Math.sin(a) * q.d;
    }
    dustGeo.attributes.position.needsUpdate = true;
    ambientShot -= dt;
    if (ambientShot < 0) { ambientShot = 7 + Math.random() * 10; shootingStar(false); } // 우주엔 가끔 별똥별이 그냥 지나감
  }
  windT.value = t;
  ambT -= dt;
  if (ambT < 0) { // 0.25초마다 주변 소리 섞기
    ambT = 0.25;
    let fireNear = 0;
    for (const f of fires) fireNear = Math.max(fireNear, 1 - Math.hypot(f.x - state.x, f.z - state.z) / 12);
    let lakeD = Math.hypot(state.x - LAKE.x, state.z - LAKE.z) - LAKE.r;
    if (RIVER) { const c = riverCoord(state.x, state.z); if (Math.abs(c.s) < RIVER.len) lakeD = Math.min(lakeD, c.d - RIVER.half + 4); }
    if (POND) lakeD = Math.min(lakeD, Math.hypot(state.x - POND.x, state.z - POND.z) - POND.r + 10);
    music.env({ water: world.star ? 0 : Math.max(0, Math.min(1, 1 - lakeD / 26)), fire: world.star ? 0 : Math.max(0, fireNear), bugs: world.star ? 0 : (1 - dayK) * 0.9 + 0.1, birds: world.star ? 0 : dayK, star: world.star });
  }
  updateShots(dt);
  updateOthers(dt, t);
  updatePool(dt);
  applyStarGlow(dt);
  adaptResolution(dt);
  if (++frame % 3 === 0) renderer.shadowMap.needsUpdate = true;
  net.tick(now);
  renderer.render(scene, camera);
});

if (document.fonts) document.fonts.ready.then(() => cairns.forEach(refreshLabel));
if (DEMO) window.__forest = { scene, camera, heightAt, RIVER, riverCenter, renderer, obstacles, sail, boardBoat, leaveBoat, openVision, warp, state, action, world, shootingStar, toast, cam, readWish, readStone, cairns, lanterns, goToCairn }; // 미리보기(?demo) 시험용
