// 생각의 방 3D 시험판
// - 방, 가구, 단어 카드는 지금은 코드로 만든 임시 모양입니다.
// - 블렌더로 만든 에셋(.glb)은 assets/room/에 넣고 아래 MODELS에 한 줄 추가하면 방에 놓입니다. (assets/room/README.md)
// - 포스트잇 저장·보드는 room.js가 맡고, 여기서는 단어 버튼(.concept)을 눌러 주기만 합니다.
import * as THREE from "/vendor/three-room.js";

// 블렌더 에셋: { url, position: [x, y, z], rotation: [0, 각도(도), 0], scale }
// 에셋 안에 이름이 concept_freedom 처럼 'concept_단어id'인 물체가 있으면 그 물체를 눌러도 그 단어 보드가 열립니다.
// 에셋 이름이 placeholder와 같으면(예: "chair") 같은 이름의 임시 가구는 숨겨집니다.
const MODELS = [
  // { url: "/assets/room/chair.glb", position: [-2.6, 0, 0.6], rotation: [0, 35, 0], scale: 1, replaces: "chair" },
];

// 벽에 걸 단어 카드 위치: 방은 가로 10, 세로 10, 높이 4 (가운데가 0,0)
const WALL = {
  freedom:      { pos: [-1.6, 2.0, -4.97], rot: 0 },
  boundary:     { pos: [ 1.6, 2.1, -4.97], rot: 0 },
  fear:         { pos: [-4.97, 2.0, -2.2], rot: 90 },
  work:         { pos: [-4.97, 2.15, 0.6], rot: 90 },
  relationship: { pos: [ 4.97, 2.05, -2.2], rot: -90 },
  myself:       { pos: [ 4.97, 2.0, 0.6], rot: -90 },
};

const C = {
  wall: 0x2a3a66, wallDark: 0x141f3b, floor: 0x5a4030, rug: 0x8a5a44,
  star: 0xebc877, lamp: 0xffc979, wood: 0x6b4a33, woodDark: 0x3e2a1d, fabric: 0x9a6a55,
};
const PAPERS = ["#F6EFDF", "#EFE6F2", "#E4EEF0", "#F3E3D6", "#E9F0DF", "#F7E7EE"];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

const canvas = document.getElementById("room3d-canvas");
const section = canvas.closest(".room");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  document.getElementById("room3d-fallback").hidden = false;
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b17);
scene.fog = new THREE.Fog(0x070b17, 9, 20);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 60);
const HOME = { pos: new THREE.Vector3(0, 1.75, 4.2), target: new THREE.Vector3(0, 1.6, -1) };
camera.position.copy(HOME.pos);

const controls = new THREE.OrbitControls(camera, canvas);
controls.target.copy(HOME.target);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.rotateSpeed = 0.45;
controls.minDistance = 2.2;
controls.maxDistance = 5.6;
controls.minPolarAngle = Math.PI * 0.32;
controls.maxPolarAngle = Math.PI * 0.53;
controls.minAzimuthAngle = -Math.PI * 0.42;
controls.maxAzimuthAngle = Math.PI * 0.42;

// ---------- 재질과 도우미 ----------
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });
function box(w, h, d, m, x, y, z, parent = scene) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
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
const placeholders = {}; // 이름 → 임시 가구 그룹 (블렌더 에셋이 대신하면 숨김)
function group(name, x, y, z, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = THREE.MathUtils.degToRad(ry);
  scene.add(g);
  placeholders[name] = g;
  return g;
}

// ---------- 방 ----------
const floorTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = "#5a4030"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? "rgba(0,0,0,.08)" : "rgba(255,220,180,.04)";
    g.fillRect(0, i * 64, w, 64);
    g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(0, i * 64, w, 2);
    g.fillRect(((i * 197) % 400) + 40, i * 64, 2, 64);
  }
});
floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
floorTex.repeat.set(3, 3);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), mat(0xffffff, { map: floorTex, roughness: 0.7 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const wallMat = mat(C.wall, { roughness: 0.95 });
const walls = [
  [10, 4, [0, 2, -5], 0], [10, 4, [-5, 2, 0], Math.PI / 2], [10, 4, [5, 2, 0], -Math.PI / 2], [10, 4, [0, 2, 5], Math.PI],
];
for (const [w, h, p, ry] of walls) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
  m.position.set(...p); m.rotation.y = ry; m.receiveShadow = true;
  scene.add(m);
}
const ceil = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), mat(C.wallDark));
ceil.rotation.x = Math.PI / 2; ceil.position.y = 4;
scene.add(ceil);
// 걸레받이
const trim = mat(C.woodDark);
box(10, 0.12, 0.04, trim, 0, 0.06, -4.98); box(0.04, 0.12, 10, trim, -4.98, 0.06, 0); box(0.04, 0.12, 10, trim, 4.98, 0.06, 0);

// ---------- 창문과 밤하늘 ----------
const skyTex = canvasTex(512, 640, (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "#050914"); grd.addColorStop(1, "#1b2850");
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 140; i++) {
    const r = Math.random() * 1.6 + 0.3;
    g.fillStyle = Math.random() < 0.12 ? "#ebc877" : "rgba(255,255,255," + (0.4 + Math.random() * 0.6) + ")";
    g.beginPath(); g.arc(Math.random() * w, Math.random() * h * 0.9, r, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = "#f4ead0"; g.beginPath(); g.arc(w * 0.72, h * 0.22, 26, 0, Math.PI * 2); g.fill(); // 달
});
const win = group("window", 0, 0, -4.98);
const sky = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2), new THREE.MeshBasicMaterial({ map: skyTex, fog: false }));
sky.position.set(0, 2.3, 0.0);
win.add(sky);
const frameM = mat(0x2a3963, { roughness: 0.6 });
box(1.76, 0.08, 0.1, frameM, 0, 1.28, 0.03, win); box(1.76, 0.08, 0.1, frameM, 0, 3.32, 0.03, win);
box(0.08, 2.1, 0.1, frameM, -0.84, 2.3, 0.03, win); box(0.08, 2.1, 0.1, frameM, 0.84, 2.3, 0.03, win);
box(0.05, 2, 0.06, frameM, 0, 2.3, 0.04, win); box(1.6, 0.05, 0.06, frameM, 0, 2.5, 0.04, win);
box(1.9, 0.06, 0.24, mat(C.wood), 0, 1.22, 0.1, win); // 창턱

// ---------- 빛 ----------
scene.add(new THREE.HemisphereLight(0x3a4c80, 0x2a1c12, 1.1), new THREE.AmbientLight(0x2a3560, 0.6));
const moon = new THREE.DirectionalLight(0x9fb4ff, 0.6);
moon.position.set(1.5, 4, -9);
moon.target.position.set(0, 0, 1);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
scene.add(moon, moon.target);

// 스탠드
const lampG = group("lamp", -3.6, 0, -3.4);
box(0.36, 0.04, 0.36, mat(0x2b2b2b), 0, 0.02, 0, lampG);
const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6), mat(0x2b2b2b, { metalness: 0.5 }));
pole.position.y = 0.82; lampG.add(pole);
const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 0.34, 24, 1, true),
  new THREE.MeshStandardMaterial({ color: 0xf2e1bd, emissive: C.lamp, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
shade.position.y = 1.72; lampG.add(shade);
const lampLight = new THREE.PointLight(C.lamp, 9, 9, 1.6);
lampLight.position.set(-3.6, 1.65, -3.4);
lampLight.castShadow = true;
lampLight.shadow.mapSize.set(1024, 1024);
lampLight.shadow.bias = -0.002;
scene.add(lampLight);
// 카드를 비추는 은은한 빛
const fill = new THREE.PointLight(0xffd9a0, 5, 10, 1.6);
fill.position.set(2.5, 3.2, -1);
const fill2 = new THREE.PointLight(0xc8d4ff, 3, 10, 1.6);
fill2.position.set(-2.5, 3.2, 1);
scene.add(fill2);
scene.add(fill);

// ---------- 임시 가구 (블렌더 에셋으로 바꿀 자리) ----------
const rug = new THREE.Mesh(new THREE.CircleGeometry(1.8, 48), mat(C.rug, { roughness: 1 }));
rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.005, -0.6); rug.receiveShadow = true;
scene.add(rug); placeholders.rug = rug;

const chair = group("chair", -2.4, 0, -1.2, 35);
const fab = mat(C.fabric, { roughness: 1 });
box(1.0, 0.42, 0.9, fab, 0, 0.25, 0, chair); box(1.0, 0.7, 0.2, fab, 0, 0.75, -0.38, chair);
box(0.18, 0.3, 0.9, fab, -0.48, 0.55, 0, chair); box(0.18, 0.3, 0.9, fab, 0.48, 0.55, 0, chair);

const table = group("table", 0.2, 0, -0.6);
const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 32), mat(C.wood, { roughness: 0.5 }));
top.position.y = 0.42; top.castShadow = top.receiveShadow = true; table.add(top);
const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.4), mat(C.woodDark));
leg.position.y = 0.2; table.add(leg);
const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.1, 16), mat(0xf3efe6, { roughness: 0.4 }));
cup.position.set(0.15, 0.5, 0.05); cup.castShadow = true; table.add(cup);
const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 16), mat(0xfff4dc, { emissive: 0xffb860, emissiveIntensity: 0.25 }));
candle.position.set(-0.15, 0.51, -0.05); table.add(candle);
const flame = new THREE.PointLight(0xffa850, 0.8, 2.5, 2);
flame.position.set(0.05, 0.65, -0.65); scene.add(flame);

const shelf = group("bookshelf", 3.6, 0, -4.7);
const shelfM = mat(C.wood);
box(1.4, 2.0, 0.36, mat(C.woodDark), 0, 1.0, 0, shelf);
const bookColors = [0x8b3a3a, 0x2f5d62, 0xc99a3b, 0x5b4a7a, 0xd8c8a8, 0x3c5a8a, 0x7a5a3a];
for (let row = 0; row < 3; row++) {
  box(1.3, 0.03, 0.32, shelfM, 0, 0.35 + row * 0.6, 0.02, shelf);
  let x = -0.58;
  while (x < 0.5) {
    const w = 0.05 + Math.random() * 0.05, h = 0.32 + Math.random() * 0.15;
    box(w, h, 0.24, mat(bookColors[Math.floor(Math.random() * bookColors.length)]), x + w / 2, 0.37 + row * 0.6 + h / 2, 0.03, shelf);
    x += w + 0.008;
  }
}

const plant = group("plant", 4.1, 0, 2.6);
const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.4, 20), mat(0xb5714b));
pot.position.y = 0.2; pot.castShadow = true; plant.add(pot);
for (let i = 0; i < 6; i++) {
  const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22 + Math.random() * 0.1, 0), mat(0x3f6b4a, { flatShading: true }));
  leaf.position.set((Math.random() - 0.5) * 0.4, 0.6 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4);
  leaf.castShadow = true; plant.add(leaf);
}

// ---------- 단어 카드 ----------
const clickable = []; // { mesh, id }
const cards = {};     // id → mesh
const buttons = [...document.querySelectorAll(".concept")];

function cardTexture(word, paper) {
  return canvasTex(512, 600, (g, w, h) => {
    g.fillStyle = paper; g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, h * 0.7, 0, h);
    grd.addColorStop(0, "rgba(120,90,40,0)"); grd.addColorStop(1, "rgba(120,90,40,.12)");
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = "#111B34";
    g.font = '700 ' + (word.length > 2 ? 104 : 128) + 'px "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(word, w / 2, h * 0.52);
  });
}

function buildCards() {
  buttons.forEach((btn, i) => {
    const id = btn.dataset.id, spot = WALL[id];
    if (!spot) return;
    const word = btn.firstChild.textContent.trim();
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.0),
      new THREE.MeshStandardMaterial({ map: cardTexture(word, PAPERS[i % PAPERS.length]), roughness: 0.9, emissive: C.star, emissiveIntensity: 0 }));
    card.position.set(...spot.pos);
    card.rotation.y = THREE.MathUtils.degToRad(spot.rot);
    card.rotation.z = ((i % 5) - 2) * 0.02;
    card.castShadow = true;
    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), mat(C.star, { metalness: 0.6, roughness: 0.3 }));
    pin.position.set(0, 0.42, 0.02);
    card.add(pin);
    card.userData.base = card.position.clone();
    scene.add(card);
    cards[id] = card;
    clickable.push({ mesh: card, id });
  });
}

// ---------- 떠다니는 먼지 ----------
const dustGeo = new THREE.BufferGeometry();
const N = 160, dp = new Float32Array(N * 3);
for (let i = 0; i < N; i++) { dp[i * 3] = (Math.random() - 0.5) * 9; dp[i * 3 + 1] = Math.random() * 3.6; dp[i * 3 + 2] = (Math.random() - 0.5) * 9; }
dustGeo.setAttribute("position", new THREE.BufferAttribute(dp, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: C.star, size: 0.014, transparent: true, opacity: 0.5, depthWrite: false }));
scene.add(dust);

// ---------- 블렌더 에셋 불러오기 ----------
const loader = new THREE.GLTFLoader();
for (const m of MODELS) {
  loader.load(m.url, gltf => {
    const obj = gltf.scene;
    obj.position.set(...(m.position || [0, 0, 0]));
    obj.rotation.set(...(m.rotation || [0, 0, 0]).map(THREE.MathUtils.degToRad));
    obj.scale.setScalar(m.scale || 1);
    obj.traverse(o => {
      if (o.isMesh) { o.castShadow = o.receiveShadow = true; }
      const hit = /^concept_([a-z0-9-]+)/.exec(o.name);
      if (hit && o.isMesh) clickable.push({ mesh: o, id: hit[1] });
    });
    scene.add(obj);
    if (m.replaces && placeholders[m.replaces]) placeholders[m.replaces].visible = false;
  }, undefined, err => console.warn("에셋을 불러오지 못했어요:", m.url, err));
}

// ---------- 누르기, 다가가기 ----------
const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hovered = null, downAt = null, fly = null;

function pick(e) {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  const hits = ray.intersectObjects(clickable.map(c => c.mesh), false);
  return hits.length ? clickable.find(c => c.mesh === hits[0].object) : null;
}
canvas.addEventListener("pointermove", e => {
  const hit = e.pointerType === "mouse" ? pick(e) : null;
  hovered = hit ? hit.id : null;
  canvas.classList.toggle("is-hover", !!hit);
});
canvas.addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const hit = pick(e);
  if (hit) goTo(hit.id, true);
});

function flyTo(pos, target, done) {
  if (reduce) { camera.position.copy(pos); controls.target.copy(target); done && done(); return; }
  fly = { from: camera.position.clone(), fromT: controls.target.clone(), pos, target, t: 0, done };
}
function goTo(id, open) {
  const card = cards[id];
  const btn = buttons.find(b => b.dataset.id === id);
  if (!card) { if (open && btn) btn.click(); return; }
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(card.quaternion);
  const pos = card.userData.base.clone().addScaledVector(normal, 2.3);
  pos.y = 1.75;
  controls.enabled = false;
  flyTo(pos, card.userData.base.clone(), () => { if (open && btn) btn.click(); });
}
// 아래 단어 버튼을 눌러도 카드 쪽으로 다가감 (보드는 room.js가 엶)
buttons.forEach(b => b.addEventListener("click", e => { if (e.isTrusted) goTo(b.dataset.id, false); }));
document.getElementById("board").addEventListener("close", () => {
  flyTo(HOME.pos.clone(), HOME.target.clone(), () => { controls.enabled = true; });
});

// ---------- 그리기 ----------
function resize() {
  const w = section.clientWidth, h = section.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < 640 ? 70 : 55;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

let last = performance.now(), t = 0;
let hinted = false;
controls.addEventListener("start", () => {
  if (hinted) return;
  hinted = true;
  document.getElementById("room3d-hint").style.opacity = 0;
});

renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05); last = now; t += dt;
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / 1.1);
    const k = fly.t < 0.5 ? 2 * fly.t * fly.t : 1 - Math.pow(-2 * fly.t + 2, 2) / 2;
    camera.position.lerpVectors(fly.from, fly.pos, k);
    controls.target.lerpVectors(fly.fromT, fly.target, k);
    if (fly.t >= 1) { const d = fly.done; fly = null; d && d(); }
  }
  controls.update();
  for (const { mesh, id } of clickable) {
    if (!cards[id] || cards[id] !== mesh) continue;
    const on = hovered === id;
    mesh.material.emissiveIntensity += ((on ? 0.12 : 0) - mesh.material.emissiveIntensity) * 0.15;
    const s = mesh.scale.x + ((on ? 1.05 : 1) - mesh.scale.x) * 0.15;
    mesh.scale.set(s, s, 1);
  }
  if (!reduce) {
    lampLight.intensity = 9 + Math.sin(t * 0.8) * 0.4;
    flame.intensity = 0.8 + Math.sin(t * 9) * 0.08 + Math.sin(t * 13.7) * 0.06;
    const a = dustGeo.attributes.position;
    for (let i = 0; i < N; i++) {
      a.array[i * 3 + 1] += Math.sin(t * 0.3 + i) * 0.0008 + 0.0006;
      if (a.array[i * 3 + 1] > 3.8) a.array[i * 3 + 1] = 0.1;
    }
    a.needsUpdate = true;
  }
  renderer.render(scene, camera);
});

// 글꼴이 준비된 뒤 카드 글씨를 그림
(document.fonts ? document.fonts.ready : Promise.resolve()).then(buildCards);
