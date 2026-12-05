// 생각의 숲 (/forest/)
// - 숲 속 여섯 빈터에 가치별 돌탑. 돌 하나 = 한 사람의 정의 (Supabase notes 한 줄)
// - 영혼 캐릭터: WASD/방향키(휴대폰은 조이스틱)로 걷고, 끌어서 둘러봄, 돌탑 앞에서 E 또는 버튼
// - 단어·질문·빈터 이름은 src/room-words.json → 페이지의 .concept 버튼에서 읽음
// - 블렌더 에셋(.glb)은 assets/room/에 넣고 MODELS에 추가 (assets/room/README.md)
import * as THREE from "/vendor/three-room.js";
import { RealtimeClient } from "/vendor/realtime.js";

const MODELS = [
  // { url: "/assets/room/tree.glb", position: [0, 0, -12], rotation: [0, 0, 0], scale: 1, radius: 1 },
];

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
renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x141c36, 0.018);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);

// ---------- 도우미 ----------
function rng(seed) { // 같은 씨앗이면 같은 숲
  let s = typeof seed === "string" ? [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) : seed;
  return () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 0) % 100000) / 100000; };
}
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...o });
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
const groups = [...document.querySelectorAll(".word-house")].map((el, gi, all) => {
  const a = (gi / all.length) * Math.PI * 2 + 0.3;
  const R = 36;
  return {
    id: el.dataset.house, name: el.dataset.name, color: new THREE.Color(el.dataset.color),
    x: Math.sin(a) * R, z: -Math.cos(a) * R, angle: a,
    words: [...el.querySelectorAll(".concept")].map(b => ({ id: b.dataset.id, word: b.textContent.trim(), btn: b })),
  };
});
const cairns = []; // { id, word, btn, x, z, group, stones: [], count, label, g }

// ---------- 땅 ----------
function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function flatness(x, z) { // 0 = 평평하게, 1 = 자연 그대로
  let f = Math.min(1, Math.hypot(x, z) / 14);
  for (const g of groups) f = Math.min(f, Math.max(0, (Math.hypot(x - g.x, z - g.z) - 9) / 7));
  return f;
}
function heightAt(x, z) {
  const r = Math.hypot(x, z);
  let h = (noise(x * 0.05, z * 0.05) - 0.5) * 3.2 + (noise(x * 0.13 + 9, z * 0.13) - 0.5) * 0.9;
  h += Math.max(0, r - 70) * 0.18 * (0.6 + noise(x * 0.03, z * 0.03)); // 바깥은 언덕
  return h * flatness(x, z);
}
function pathAmount(x, z) {
  let path = 0;
  for (const g of groups) {
    const t = Math.max(0, Math.min(1, (x * g.x + z * g.z) / (g.x * g.x + g.z * g.z)));
    path = Math.max(path, 1 - Math.min(1, Math.hypot(x - g.x * t, z - g.z * t) / 1.8));
    path = Math.max(path, 0.45 * (1 - Math.min(1, Math.hypot(x - g.x, z - g.z) / 8)));
  }
  return Math.max(path, 0.5 * (1 - Math.min(1, Math.hypot(x, z) / 7)));
}
const SIZE = 280, SEG = coarse ? 120 : 180;
const groundGeo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
groundGeo.rotateX(-Math.PI / 2);
{
  const pos = groundGeo.attributes.position, col = [];
  const grass = new THREE.Color(0x2f4a35), grass2 = new THREE.Color(0x3d5a3a), dirt = new THREE.Color(0x5a4a38), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    tmp.copy(grass).lerp(grass2, noise(x * 0.08, z * 0.08)).lerp(dirt, pathAmount(x, z) * 0.85);
    col.push(tmp.r, tmp.g, tmp.b);
  }
  groundGeo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  groundGeo.computeVertexNormals();
}
const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
ground.receiveShadow = true;
scene.add(ground);

// ---------- 하늘 ----------
scene.add(new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x060a18) }, mid: { value: new THREE.Color(0x1c2850) }, low: { value: new THREE.Color(0x4a3a58) } },
  vertexShader: "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 p; void main(){ float h = p.y; vec3 c = h > 0.15 ? mix(mid, top, smoothstep(0.15, 0.7, h)) : mix(low, mid, smoothstep(-0.05, 0.15, h)); gl_FragColor = vec4(c,1.0); }",
})));
{
  const r = rng(42), n = 1400, p = new Float32Array(n * 3), c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = r() * Math.PI * 2, ph = Math.acos(0.15 + r() * 0.85);
    p.set([Math.sin(ph) * Math.cos(th) * 280, Math.cos(ph) * 280, Math.sin(ph) * Math.sin(th) * 280], i * 3);
    const gold = r() < 0.1, b = 0.6 + r() * 0.4;
    c.set(gold ? [0.92 * b, 0.78 * b, 0.47 * b] : [b, b, b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.3, vertexColors: true, fog: false, transparent: true, depthWrite: false })));
  const moon = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0xf4ead0, fog: false }));
  moon.position.set(-90, 120, -220); moon.lookAt(0, 0, 0);
  scene.add(moon);
}

// ---------- 빛 ----------
scene.add(new THREE.HemisphereLight(0x5a6ea8, 0x1c2418, 1.1));
const moonLight = new THREE.DirectionalLight(0xaabbff, 1.1);
moonLight.position.set(-30, 60, -50);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(2048, 2048);
Object.assign(moonLight.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
moonLight.shadow.bias = -0.0008;
scene.add(moonLight, moonLight.target);

// ---------- 나무, 바위, 풀 ----------
const obstacles = []; // { x, z, r }
function freeSpot(x, z, clear) {
  if (Math.hypot(x, z) < 12) return false;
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
  for (let i = 0; i < 2400 && spots.length < (coarse ? 380 : 620); i++) {
    const a = r() * Math.PI * 2, d = 10 + Math.pow(r(), 0.8) * 125;
    const x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (freeSpot(x, z, 12.5)) spots.push([x, z, 0.7 + r() * 0.9, r()]);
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
    obstacles.push({ x, z, r: 0.45 * s + 0.35 });
  });
  pines.count = pi; rounds.count = ri;
  for (const m of [trunks, pines, rounds]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }

  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat(0x6a6a70, { flatShading: true }), 90);
  let k = 0;
  for (let i = 0; i < 600 && k < 90; i++) {
    const a = r() * Math.PI * 2, d = 12 + r() * 110, x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (!freeSpot(x, z, 10)) continue;
    const s = 0.3 + r() * 0.9;
    dummy.position.set(x, heightAt(x, z) + s * 0.2, z); dummy.rotation.set(r() * 3, r() * 3, r() * 3);
    dummy.scale.set(s * 1.3, s * 0.7, s); dummy.updateMatrix(); rocks.setMatrixAt(k++, dummy.matrix);
    if (s > 0.6) obstacles.push({ x, z, r: s });
  }
  rocks.count = k; rocks.castShadow = rocks.receiveShadow = true; scene.add(rocks);

  const bladeGeo = new THREE.ConeGeometry(0.04, 0.32, 3); bladeGeo.translate(0, 0.16, 0);
  const N = coarse ? 2500 : 6000;
  const grass = new THREE.InstancedMesh(bladeGeo, mat(0xffffff), N);
  let gi = 0;
  for (let i = 0; i < N * 3 && gi < N; i++) {
    const a = r() * Math.PI * 2, d = 4 + r() * 70, x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (pathAmount(x, z) > 0.4) continue;
    const s = 0.5 + r() * 0.8;
    dummy.position.set(x, heightAt(x, z), z); dummy.rotation.set((r() - 0.5) * 0.5, r() * 3, (r() - 0.5) * 0.5);
    dummy.scale.set(s, s, s); dummy.updateMatrix(); grass.setMatrixAt(gi, dummy.matrix);
    grass.setColorAt(gi++, tint.setHSL(0.26 + r() * 0.06, 0.35, 0.22 + r() * 0.12));
  }
  grass.count = gi; grass.receiveShadow = true; scene.add(grass);
}

// ---------- 글자 표지 ----------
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
const stoneGeo = new THREE.DodecahedronGeometry(1, 1);
{
  const p = stoneGeo.attributes.position, r = rng(3);
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.9 + r() * 0.2), p.getY(i) * (0.9 + r() * 0.2), p.getZ(i) * (0.9 + r() * 0.2));
  stoneGeo.computeVertexNormals();
}
const stoneMats = [0x8d8a84, 0x7a7770, 0x9c978d, 0x6f716f, 0xa39b8c].map(c => mat(c, { roughness: 0.85, flatShading: true }));
const BASE = 3;    // 처음부터 있는 바닥돌
const STACK = 16;  // 쌓이는 높이 (넘으면 주변에 작은 돌무더기)
const falling = [];

function stonePlace(c, i) { // i번째 돌의 자리 (같은 돌탑이면 늘 같은 자리)
  const r = rng(c.id + ":" + i);
  if (i < BASE) {
    const a = (i / BASE) * Math.PI * 2 + r();
    return { x: Math.cos(a) * 0.45, y: 0.22, z: Math.sin(a) * 0.45, s: [0.55, 0.3, 0.5], ry: r() * 6 };
  }
  const k = i - BASE;
  if (k < STACK) {
    const s = 0.5 - k * 0.022;
    return { x: (r() - 0.5) * 0.08, y: 0.5 + k * 0.27 + s * 0.3, z: (r() - 0.5) * 0.08, s: [s, s * 0.55, s * 0.92], ry: r() * 6 };
  }
  const a = r() * Math.PI * 2, d = 1.0 + r() * 1.3, s = 0.12 + r() * 0.14;
  return { x: Math.cos(a) * d, y: s * 0.4, z: Math.sin(a) * d, s: [s, s * 0.6, s], ry: r() * 6 };
}
function addStone(c, i, drop) {
  const p = stonePlace(c, i);
  const m = new THREE.Mesh(stoneGeo, stoneMats[Math.floor(rng(c.id + i)() * stoneMats.length)]);
  m.scale.set(...p.s); m.rotation.y = p.ry;
  m.position.set(p.x, drop ? p.y + 6 : p.y, p.z);
  m.castShadow = m.receiveShadow = true;
  m.userData.cairn = c;
  m.userData.targetY = p.y;
  c.group.add(m);
  c.stones.push(m);
  if (drop) falling.push(m);
}
function placeLabel(c) {
  const top = c.stones[Math.min(c.stones.length, BASE + STACK) - 1];
  c.label.position.y = top.userData.targetY + 1.3;
}
function refreshLabel(c) {
  const old = c.label;
  const sp = label(c.word, { size: 0.9, sub: c.count ? "돌 " + c.count + "개" : "첫 돌을 기다려요" });
  sp.position.copy(old.position);
  sp.material.opacity = old.material.opacity;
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
for (const g of groups) {
  const gl = label(g.name, { size: 2.2, color: "#" + g.color.getHexString() });
  gl.position.set(g.x, heightAt(g.x, g.z) + 7.5, g.z);
  scene.add(gl);
  g.label = gl;
  const glow = new THREE.PointLight(g.color, 14, 22, 1.6);
  glow.position.set(g.x, heightAt(g.x, g.z) + 3.5, g.z);
  scene.add(glow);
  g.glow = glow;
  g.words.forEach((w, i) => { // 돌탑 4개: 숲 가운데를 바라보는 반원
    const a = g.angle + Math.PI + (i - 1.5) * 0.62;
    const x = g.x + Math.sin(a) * 4.8, z = g.z - Math.cos(a) * 4.8;
    const grp = new THREE.Group();
    grp.position.set(x, heightAt(x, z), z);
    scene.add(grp);
    const c = { id: w.id, word: w.word, btn: w.btn, x, z, group: grp, stones: [], count: 0, g };
    c.label = label(w.word, { size: 0.9, sub: "첫 돌을 기다려요" });
    c.label.position.set(0, 1.6, 0);
    grp.add(c.label);
    for (let k = 0; k < BASE; k++) addStone(c, k, false);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 5, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 2.5; hit.userData.cairn = c; grp.add(hit);
    clickable.push(hit);
    obstacles.push({ x, z, r: 0.9 });
    cairns.push(c);
  });
}
const cairnById = Object.fromEntries(cairns.map(c => [c.id, c]));

// 가운데 안내판
{
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.5, 0.35), mat(0x6b5a48, { flatShading: true }));
  sign.position.set(-3.2, heightAt(-3.2, 1.5) + 0.9, 1.5); sign.rotation.y = 0.45; sign.castShadow = true; scene.add(sign);
  const tex = canvasTex(1024, 560, (g, w) => {
    g.fillStyle = "#3a2f25"; g.fillRect(0, 0, w, 560);
    g.fillStyle = "#EBC877"; g.textAlign = "center"; g.font = "700 92px " + FONT; g.fillText("생각의 숲", w / 2, 150);
    g.fillStyle = "#EDE6DA"; g.font = "500 46px " + FONT;
    ["가치마다 돌탑이 하나씩 있어요.", "돌 하나는 한 사람의 정의예요."].forEach((t, i) => g.fillText(t, w / 2, 290 + i * 80));
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.3), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  face.position.set(0, 0, 0.18); sign.add(face);
  obstacles.push({ x: -3.2, z: 1.5, r: 1.4 });
}

// 반딧불
const FLIES = 260, flyGeo = new THREE.BufferGeometry(), flyPos = new Float32Array(FLIES * 3), flySeed = [];
{
  const r = rng(9);
  for (let i = 0; i < FLIES; i++) {
    const g = groups[i % groups.length], a = r() * Math.PI * 2, d = r() * 16;
    flySeed.push({ x: g.x + Math.cos(a) * d, z: g.z + Math.sin(a) * d, y: 0.6 + r() * 3, p: r() * 10 });
  }
  flyGeo.setAttribute("position", new THREE.BufferAttribute(flyPos, 3));
}
scene.add(new THREE.Points(flyGeo, new THREE.PointsMaterial({ color: 0xffe08a, size: 0.12, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })));

// ---------- 영혼 ----------
const soul = new THREE.Group();
const core = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff6dc }));
const glowTex = canvasTex(128, 128, (g, w) => {
  const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  grd.addColorStop(0, "rgba(255,240,200,1)"); grd.addColorStop(0.25, "rgba(255,220,150,.55)"); grd.addColorStop(1, "rgba(255,200,120,0)");
  g.fillStyle = grd; g.fillRect(0, 0, w, w);
});
const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
halo.scale.set(2.4, 2.4, 1);
const tailGeo = new THREE.SphereGeometry(0.3, 20, 12); // 뒤로 흘러내리는 물방울 꼬리
{
  const p = tailGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (z > 0) { const k = 1 + z * 4.2; p.setXYZ(i, p.getX(i) / (k * 0.7), p.getY(i) / (k * 0.7) + z * 0.6, z * k * 1.25); }
  }
  tailGeo.computeVertexNormals();
}
const tail = new THREE.Mesh(tailGeo, new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
const eyes = new THREE.Group();
for (const sx of [-0.1, 0.1]) {
  const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), new THREE.MeshBasicMaterial({ color: 0x1c2b4f }));
  e.position.set(sx, 0.04, -0.29); eyes.add(e);
}
const body = new THREE.Group();
body.add(tail, core, eyes);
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
const cam = { yaw: 0, pitch: 0.32, dist: 8.5 };
for (let i = 0; i < TRAIL; i++) trailPos.set([state.x, -10, state.z], i * 3);

// ---------- 블렌더 에셋 ----------
const loader = new THREE.GLTFLoader();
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
const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || board.open;
addEventListener("keydown", e => {
  if (typing(e)) return;
  const k = keyName(e);
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", " ", "c"].includes(k)) {
    keys.add(k);
    if (k.startsWith("arrow")) e.preventDefault();
    hideHint();
  }
  if (k === "e" && near) openCairn(near);
  if (k === " ") { e.preventDefault(); if (!action.flying) doAction("fly"); }
  const act = { r: "rest", f: "glow", g: "wave" }[k];
  if (act && !e.repeat) { e.preventDefault(); doAction(act); }
});
addEventListener("keyup", e => keys.delete(keyName(e)));
addEventListener("blur", () => keys.clear());

let drag = null;
canvas.addEventListener("pointerdown", e => {
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", e => {
  if (drag && drag.id === e.pointerId) {
    cam.yaw -= (e.clientX - drag.x) * 0.006;
    cam.pitch = Math.max(0.05, Math.min(1.15, cam.pitch + (e.clientY - drag.y) * 0.004));
    drag.x = e.clientX; drag.y = e.clientY;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) hideHint();
  } else if (e.pointerType === "mouse") {
    canvas.classList.toggle("is-hover", !!pick(e));
  }
});
canvas.addEventListener("pointerup", e => {
  if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) {
    const c = pick(e);
    if (c) Math.hypot(c.x - state.x, c.z - state.z) < 9 ? openCairn(c) : goToCairn(c);
  }
  drag = null;
});
canvas.addEventListener("wheel", e => { e.preventDefault(); cam.dist = Math.max(4, Math.min(18, cam.dist + e.deltaY * 0.01)); }, { passive: false });

const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
function pick(e) {
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(clickable, false)[0];
  return hit ? hit.object.userData.cairn : null;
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
joy.addEventListener("pointermove", e => { if (e.pointerId === stick.id) joyMove(e); });
const joyEnd = () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ""; };
joy.addEventListener("pointerup", joyEnd); joy.addEventListener("pointercancel", joyEnd);

let hinted = false;
function hideHint() {
  if (hinted) return;
  hinted = true;
  setTimeout(() => { document.getElementById("room3d-hint").style.opacity = 0; }, 3000);
}
if (coarse) document.getElementById("room3d-hint").textContent = "왼쪽 아래 동그라미로 걷고, 화면을 끌어서 둘러보세요. 돌탑을 누르면 정의를 읽을 수 있어요.";

// ---------- 돌탑 열기, 이동 ----------
let near = null;
function openCairn(c) { keys.clear(); c.btn.click(); } // 보드는 room.js가 엶
function goToCairn(c) {
  const dx = c.x - c.g.x, dz = c.z - c.g.z, d = Math.hypot(dx, dz) || 1;
  state.x = c.x - (dx / d) * 2.8; state.z = c.z - (dz / d) * 2.8; // 빈터 안쪽에서 돌탑을 바라봄
  state.vx = state.vz = 0;
  state.heading = Math.atan2(-(c.x - state.x), -(c.z - state.z));
  cam.yaw = state.heading;
}
promptBtn.addEventListener("click", () => near && openCairn(near));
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
  }
});
document.addEventListener("room:note", e => { // 방금 올린 돌은 위에서 떨어지게
  const c = cairnById[e.detail.concept];
  if (!c) return;
  pendingDrop.add(c.id);
  setTimeout(() => {
    addStone(c, c.stones.length, true);
    c.count++;
    refreshLabel(c);
    placeLabel(c);
    pendingDrop.delete(c.id);
  }, 350);
});

// ---------- 영혼 행동: 뛰기, 쉬기, 빛 퍼뜨리기, 인사 ----------
const action = { flying: false, alt: 0, altTarget: 0, climb: 0, glow: -1, wave: -1, resting: false, rest: 0 };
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
  if (a === "rest") { action.resting = !action.resting; if (action.resting) action.flying = false; }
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
  actButtons.forEach(b => b.classList.toggle("is-on", (b.dataset.act === "rest" && action.resting) || (b.dataset.act === "fly" && action.flying)));
  updown.hidden = !action.flying;
}
actButtons.forEach(b => b.addEventListener("click", () => { doAction(b.dataset.act); b.blur(); }));
function updateActions(dt) {
  let lift = 0, spin = 0, light = 1;
  // 날기: Space(또는 ▲)를 누르고 있으면 오르고, C(또는 ▼)로 내림. 땅에 닿으면 내려앉음
  if (action.flying) {
    // Space(▲)를 누르는 동안만 오르고, 손을 떼면 천천히 내려옴. C(▼)는 빨리 내려옴
    const rising = keys.has(" ") || action.climb > 0, diving = keys.has("c") || action.climb < 0;
    const v = rising ? 8 : diving ? -9 : -1.6;
    action.altTarget = Math.max(0, Math.min(45, action.altTarget + v * dt));
    if (action.altTarget <= 0.05 && action.alt < 0.6) doAction("fly");
  }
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
const net = (() => {
  const sb = window.ROOM_SB;
  const myId = Math.random().toString(36).slice(2, 10);
  let ch = null, ready = false, lastSent = 0, lastKey = "";
  const noop = { act() {}, track() {}, tick() {}, nickOf: () => "" };
  if (!sb || !sb.url || !sb.key || new URLSearchParams(location.search).has("demo")) return noop;
  try {
    const client = new RealtimeClient(sb.url.replace(/^http/, "ws") + "/realtime/v1", { params: { apikey: sb.key, eventsPerSecond: 10 } });
    ch = client.channel("forest", { config: { broadcast: { self: false }, presence: { key: myId } } });
    ch.on("broadcast", { event: "pos" }, ({ payload: p }) => p && p.id !== myId && moveOther(p));
    ch.on("broadcast", { event: "act" }, ({ payload: p }) => p && others.has(p.id) && actOther(others.get(p.id), p.a));
    ch.on("presence", { event: "join" }, () => { lastKey = ""; lastSent = 0; }); // 새로 온 영혼에게 내 위치를 바로 알림
    ch.on("presence", { event: "sync" }, () => {
      const st = ch.presenceState();
      for (const [id, metas] of Object.entries(st)) if (id !== myId && others.has(id)) setOtherNick(others.get(id), (metas[0] || {}).nick || "");
      for (const id of [...others.keys()]) if (!st[id]) removeOther(id);
      const n = Object.keys(st).length;
      if (onlineEl) { onlineEl.hidden = n < 2; onlineEl.textContent = "지금 숲에 " + n + "명이 함께 있어요"; }
    });
    ch.subscribe(status => {
      if (status === "SUBSCRIBED") { ready = true; track(); lastKey = ""; }
    });
    addEventListener("pagehide", () => { try { ch.untrack(); client.disconnect(); } catch (e) {} });
  } catch (e) { console.warn("실시간 연결을 못 했어요", e); return noop; }
  function track() { if (ready) ch.track({ nick: myNick.slice(0, 12) }); }
  return {
    track,
    nickOf(id) { const m = (ch.presenceState()[id] || [])[0]; return (m && m.nick) || ""; },
    act(a) { if (ready) ch.send({ type: "broadcast", event: "act", payload: { id: myId, a } }); },
    tick(now) { // 움직일 때 초당 최대 6번, 가만히 있으면 4초에 한 번만
      if (!ready || document.hidden) return;
      const p = { id: myId, x: +state.x.toFixed(2), z: +state.z.toFixed(2), h: +state.heading.toFixed(2), a: +action.alt.toFixed(1), r: action.resting ? 1 : 0 };
      const key = p.x + "," + p.z + "," + p.h + "," + p.a + "," + p.r;
      if ((key !== lastKey && now - lastSent > 160) || now - lastSent > 4000) {
        ch.send({ type: "broadcast", event: "pos", payload: p });
        lastSent = now; lastKey = key;
      }
    },
  };
})();

const otherCore = new THREE.MeshBasicMaterial({ color: 0xe3ecff });
const otherTailMat = new THREE.MeshBasicMaterial({ color: 0xbfd2ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
function makeOther(id) {
  const group = new THREE.Group(), b = new THREE.Group();
  b.add(new THREE.Mesh(tailGeo, otherTailMat), new THREE.Mesh(core.geometry, otherCore));
  const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xcfdcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  h.scale.set(2.2, 2.2, 1);
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xdfe8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  group.add(b, h, ring);
  scene.add(group);
  const o = { id, group, body: b, halo: h, ring, ringT: -1, spinT: -1, nick: null, label: null, to: null, cur: null, last: performance.now() };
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
  o.to = p; o.last = performance.now();
  if (!o.cur) o.cur = { ...p };
}
function actOther(o, a) {
  if (a === "glow") o.ringT = 0;
  if (a === "wave") o.spinT = 0;
}
function removeOther(id) {
  const o = others.get(id);
  if (!o) return;
  scene.remove(o.group);
  others.delete(id);
}
function updateOthers(dt, t) {
  const now = performance.now();
  for (const o of others.values()) {
    if (now - o.last > 15000) { removeOther(o.id); continue; } // 소식이 끊기면 사라짐
    if (!o.to) continue;
    const c = o.cur, k = Math.min(1, dt * 7);
    c.x += (o.to.x - c.x) * k; c.z += (o.to.z - c.z) * k; c.a += (o.to.a - c.a) * k;
    let dh = o.to.h - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); c.h += dh * k;
    const rest = o.to.r ? 0.7 : 0;
    o.group.position.set(c.x, heightAt(c.x, c.z) + 1.05 - rest + c.a + (reduce ? 0 : Math.sin(t * 2.2 + o.id.length) * 0.12), c.z);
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

// ---------- 화면 크기 ----------
function resize() {
  const w = section.clientWidth, h = section.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < 640 ? 70 : 60;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ---------- 매 프레임 ----------
let last = performance.now(), t = 0;
const camPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
camera.position.set(0, 4, 13);
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05);
  last = now; t += dt;

  let f = 0, s = 0;
  if (!board.open) {
    if (keys.has("w") || keys.has("arrowup")) f += 1;
    if (keys.has("s") || keys.has("arrowdown")) f -= 1;
    if (keys.has("a") || keys.has("arrowleft")) s -= 1;
    if (keys.has("d") || keys.has("arrowright")) s += 1;
    f -= stick.y; s += stick.x;
  }
  const mag = Math.min(1, Math.hypot(f, s));
  if (mag > 0.2 && action.resting) doAction("rest");
  const act = updateActions(dt);
  const flyK = Math.min(1, action.alt / 4);
  const speed = (keys.has("shift") ? 11 + flyK * 9 : 5.5 + flyK * 4) * mag;
  let tx = 0, tz = 0;
  if (mag > 0.05) {
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    const n = Math.hypot(f, s);
    tx = ((fx * f + rx * s) / n) * speed; tz = ((fz * f + rz * s) / n) * speed;
    let d = Math.atan2(-tx, -tz) - state.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    state.heading += d * Math.min(1, dt * 8);
  }
  state.vx += (tx - state.vx) * Math.min(1, dt * 6);
  state.vz += (tz - state.vz) * Math.min(1, dt * 6);
  state.x += state.vx * dt; state.z += state.vz * dt;
  if (action.alt < 6) for (const o of obstacles) { // 나무 위로 날 때는 부딪히지 않음
    const dx = state.x - o.x, dz = state.z - o.z, d = Math.hypot(dx, dz), min = o.r + 0.35;
    if (d < min && d > 0.0001) { state.x = o.x + (dx / d) * min; state.z = o.z + (dz / d) * min; }
  }
  const R = Math.hypot(state.x, state.z);
  if (R > 118) { state.x *= 118 / R; state.z *= 118 / R; }

  const moving = Math.hypot(state.vx, state.vz);
  const gy = heightAt(state.x, state.z);
  const bob = reduce ? 0 : Math.sin(t * 2.2) * 0.12;
  soul.position.set(state.x, gy + 1.05 - action.rest * 0.7 + bob * (1 - action.rest * 0.7) + act.lift, state.z);
  body.rotation.y = state.heading + act.spin;
  body.rotation.x = -Math.min(0.35 + flyK * 0.25, moving * (0.035 + flyK * 0.03));
  tail.scale.z = 1 + Math.min(0.6 + flyK * 0.6, moving * 0.06) + (reduce ? 0 : Math.sin(t * 3) * 0.05);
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

  const pitch = cam.pitch * (1 - action.rest) + 0.02 * action.rest, dist = cam.dist * (1 - action.rest * 0.35) * (1 + flyK * 0.4);
  const ch = Math.cos(pitch) * dist, cy = Math.sin(pitch) * dist;
  camPos.set(state.x + Math.sin(cam.yaw) * ch, soul.position.y + cy + 0.6, state.z + Math.cos(cam.yaw) * ch);
  // 카메라와 영혼 사이에 나무가 있으면 카메라를 앞으로 당김
  {
    const ax = state.x, az = state.z, bx = camPos.x - ax, bz = camPos.z - az, L2 = bx * bx + bz * bz;
    let k = 1;
    if (action.alt < 6) for (const o of obstacles) {
      const ox = o.x - ax, oz = o.z - az;
      if (Math.abs(ox) > cam.dist + 2 || Math.abs(oz) > cam.dist + 2) continue;
      const u = Math.max(0, Math.min(1, (ox * bx + oz * bz) / L2));
      if (Math.hypot(ox - bx * u, oz - bz * u) < o.r + 0.5 && u > 0.12) k = Math.min(k, Math.max(0.3, u - 0.1));
    }
    camPos.x = ax + bx * k; camPos.z = az + bz * k; camPos.y = soul.position.y + (camPos.y - soul.position.y) * (0.6 + 0.4 * k);
  }
  camPos.y = Math.max(camPos.y, heightAt(camPos.x, camPos.z) + 0.8);
  camera.position.lerp(camPos, Math.min(1, dt * 6));
  lookAt.set(state.x - Math.sin(cam.yaw) * action.rest * 6, soul.position.y + 0.8 + action.rest * 7, state.z - Math.cos(cam.yaw) * action.rest * 6);
  camera.lookAt(lookAt);
  moonLight.position.set(state.x - 30, 60, state.z - 50);
  moonLight.target.position.set(state.x, 0, state.z);

  let best = null, bd = 4.2;
  for (const c of cairns) {
    const d = Math.hypot(c.x - state.x, c.z - state.z);
    if (d < bd) { bd = d; best = c; }
    c.label.material.opacity = Math.max(0, Math.min(1, (24 - d) / 10));
  }
  if (best !== near) {
    near = best;
    promptBtn.hidden = !near;
    if (near) promptBtn.textContent = (coarse ? "" : "E · ") + "‘" + near.word + "’ 돌탑 읽고 돌 올리기";
  }

  for (let i = falling.length - 1; i >= 0; i--) {
    const m = falling[i];
    m.position.y -= dt * 9;
    if (m.position.y <= m.userData.targetY) { m.position.y = m.userData.targetY; falling.splice(i, 1); }
  }

  if (!reduce) {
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
    for (const g of groups) g.glow.intensity = 14 + Math.sin(t * 0.7 + g.angle * 3) * 2;
  }

  updateOthers(dt, t);
  net.tick(now);
  renderer.render(scene, camera);
});

if (document.fonts) document.fonts.ready.then(() => cairns.forEach(refreshLabel));
