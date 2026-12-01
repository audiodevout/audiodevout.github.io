// Prado, opened: interactive model of the modified Leitz Prado (NEMA 17 + Einsy RAMBo spinning an engraved disc).
// Model exported from Blender (prado_nema_mod.blend, Studio scene), mm wrapped in a 0.001 node, so units here are metres.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const canvas = document.getElementById('stage');
const wrap = canvas.parentElement;
const loadingEl = document.getElementById('loading');
const bar = document.getElementById('bar');
const hint = document.getElementById('hint');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (e) {
  document.querySelector('.loading__label').textContent = 'WebGL is not available on this device. The renders below still show the piece.';
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const key = new THREE.DirectionalLight(0xfff1e0, 2.2);
key.position.set(0.6, 0.9, 0.55);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -0.4; key.shadow.camera.right = 0.4;
key.shadow.camera.top = 0.4; key.shadow.camera.bottom = -0.4;
key.shadow.camera.near = 0.1; key.shadow.camera.far = 3;
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xdfe8ff, 1.1);
rim.position.set(-0.8, 0.5, -0.6);
scene.add(rim);

const ground = new THREE.Mesh(new THREE.CircleGeometry(1.2, 64), new THREE.ShadowMaterial({ opacity: 0.45 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 20);

// ---------------------------------------------------------------- orbit (drag turn, wheel/pinch zoom, right-drag/two-finger pan)
const target = new THREE.Vector3();
const orbit = { az: 0.9, el: 0.32, dist: 0.95 };
const goal = { az: 0.9, el: 0.32, dist: 0.95, target: new THREE.Vector3() };
let home = null;
let auto = !reduceMotion;
let lastInput = 0;
const pointers = new Map();
let gesture = null;

function setHome() { Object.assign(goal, { az: home.az, el: home.el, dist: home.dist }); goal.target.copy(home.target); }
function clampGoal() {
  goal.el = Math.max(-0.15, Math.min(1.45, goal.el));
  goal.dist = Math.max(0.28, Math.min(2.4, goal.dist));
}
function pan(dx, dy) {
  const s = orbit.dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2 / wrap.clientHeight;
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
  goal.target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s);
}
function touched() { lastInput = performance.now(); hint.classList.add('is-out'); }

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  gesture = pointers.size === 1 ? (e.button === 2 || e.shiftKey ? 'pan' : 'turn') : 'pinch';
  touched();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (gesture === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    p.x = e.clientX; p.y = e.clientY;
    const after = Math.hypot(a.x - b.x, a.y - b.y);
    if (before > 0 && after > 0) goal.dist *= before / after;
    pan(dx / 2, dy / 2);
  } else if (gesture === 'pan') {
    pan(dx, dy); p.x = e.clientX; p.y = e.clientY;
  } else {
    goal.az -= dx * 0.008; goal.el += dy * 0.006; p.x = e.clientX; p.y = e.clientY;
  }
  clampGoal(); touched();
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  gesture = pointers.size === 1 ? 'turn' : (pointers.size ? 'pinch' : null);
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  goal.dist *= Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
  clampGoal(); touched();
}, { passive: false });
canvas.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'ArrowLeft') goal.az += 0.15; else if (k === 'ArrowRight') goal.az -= 0.15;
  else if (k === 'ArrowUp') goal.el += 0.1; else if (k === 'ArrowDown') goal.el -= 0.1;
  else if (k === '+' || k === '=') goal.dist *= 0.9; else if (k === '-') goal.dist *= 1.1;
  else return;
  e.preventDefault(); clampGoal(); touched();
});

// ---------------------------------------------------------------- controls
const SPIN_RPM = [0, 6, 200];
let spinMode = 1;
let omega = 0; // rad/s, eased toward the selected speed like the stepper ramps
document.querySelectorAll('[data-spin]').forEach((b) => b.addEventListener('click', () => {
  spinMode = +b.dataset.spin;
  document.querySelectorAll('[data-spin]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
}));
const autoBtn = document.getElementById('btn-auto');
autoBtn.setAttribute('aria-pressed', String(auto));
autoBtn.addEventListener('click', () => { auto = !auto; autoBtn.setAttribute('aria-pressed', String(auto)); lastInput = 0; });
document.getElementById('btn-reset').addEventListener('click', () => { if (home) setHome(); });

// ---------------------------------------------------------------- model
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b);
function fixMaterial(m) {
  switch (m.name) {
    case 'Prado_Beige_Hammertone':
      m.color = lin(0.52, 0.40, 0.26); m.roughness = 0.55; m.metalness = 0.05; break;
    case 'Prado_Glass':
      m.transmission = 0; m.transparent = true; m.opacity = 0.22; m.color = lin(0.75, 0.85, 0.85); m.roughness = 0.05; m.depthWrite = false; break;
    case 'Prado_Condenser_Glow':
      m.color = lin(0.12, 0.12, 0.12); m.roughness = 0.1; m.metalness = 0.3; break;
    case 'Prado_Brushed_Alu': case 'Prado_Chrome': case 'Mod_Alu': case 'Mod_Nickel_Steel': case 'Mod_Shaft_Steel':
      m.metalness = 0.9; m.roughness = Math.max(m.roughness ?? 0.3, 0.35); break;
  }
}

const discTex = new THREE.TextureLoader().load('./assets/disc_engraving.webp');
discTex.colorSpace = THREE.SRGBColorSpace;
discTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
const discMat = new THREE.MeshStandardMaterial({
  map: discTex, transparent: true, side: THREE.DoubleSide, roughness: 0.3, metalness: 0, depthWrite: false,
  emissive: new THREE.Color(0x3a0402), emissiveMap: discTex,
});
const DISC_R = 101.5; // mm

// Disc UVs follow Blender's object mapping: u along -z, v along +y, in the pivot's frame (mm)
function discUVs(mesh) {
  const pos = mesh.geometry.attributes.position;
  const v = new THREE.Vector3(); const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrix);
    uv[i * 2] = (-v.z + DISC_R) / (2 * DISC_R);
    uv[i * 2 + 1] = (v.y + DISC_R) / (2 * DISC_R);
  }
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

let pivot = null;
const loader = new GLTFLoader();
loader.load('./assets/prado_mod.glb', (gltf) => {
  const root = gltf.scene;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(fixMaterial);
    if (o.name === 'Mod_Disc' || o.material?.name === 'Mod_Acrylic_Disc') {
      discUVs(o); o.material = discMat; o.castShadow = false; o.renderOrder = 2;
    }
  });
  pivot = root.getObjectByName('Mod_Spin_Pivot');
  scene.add(root);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  ground.position.y = box.min.y;
  key.target.position.copy(center);
  const fit = Math.max(size.x, size.y, size.z) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  home = { az: 0.85, el: 0.3, dist: fit * 1.55, target: center.clone() };
  setHome();
  Object.assign(orbit, { az: home.az + 0.6, el: home.el + 0.25, dist: home.dist * 1.4 });
  target.copy(center);

  loadingEl.classList.add('is-out');
  setTimeout(() => hint.classList.add('is-out'), 7000);
}, (e) => {
  if (e.total) bar.style.width = (100 * e.loaded / e.total).toFixed(1) + '%';
}, (err) => {
  document.querySelector('.loading__label').textContent = 'The model could not load. The renders below still show the piece.';
  console.error(err);
});

// ---------------------------------------------------------------- loop
function resize() {
  const w = wrap.clientWidth, h = wrap.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(wrap);
resize();

let visible = true;
new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; }).observe(wrap);

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  if (!visible) return;
  if (home && auto && performance.now() - lastInput > 4000) goal.az += dt * 0.18;
  const k = 1 - Math.exp(-dt * 8);
  orbit.az += (goal.az - orbit.az) * k;
  orbit.el += (goal.el - orbit.el) * k;
  orbit.dist += (goal.dist - orbit.dist) * k;
  target.lerp(goal.target, k);
  camera.position.set(
    target.x + orbit.dist * Math.cos(orbit.el) * Math.sin(orbit.az),
    target.y + orbit.dist * Math.sin(orbit.el),
    target.z + orbit.dist * Math.cos(orbit.el) * Math.cos(orbit.az),
  );
  camera.lookAt(target);

  if (pivot) {
    const want = SPIN_RPM[spinMode] * Math.PI * 2 / 60;
    omega += (want - omega) * (1 - Math.exp(-dt * 1.2));
    pivot.rotation.x -= omega * dt;
  }
  renderer.render(scene, camera);
});
