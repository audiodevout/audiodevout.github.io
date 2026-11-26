// smallcuts — real-time white cube with two slide projectors.
// Scene exported from Blender (sliderender_whitecube_forweb.blend, WEB scene), units in mm (scaled to m here).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ---------------------------------------------------------------- quality tier
const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const forced = params.get('q');
const LOW = forced ? forced === 'low' : (isTouch || (navigator.hardwareConcurrency || 8) <= 4);
const TIER = {
  model: LOW ? './assets/smallcuts_lo.glb' : './assets/smallcuts_hi.glb',
  lightmap: LOW ? './assets/room_lightmap_2k.webp' : './assets/room_lightmap_4k.webp',
  dpr: Math.min(window.devicePixelRatio || 1, LOW ? 1.5 : 2),
  beamSteps: LOW ? 14 : 28,
};
if (isTouch) document.documentElement.classList.add('is-touch');

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW, powerPreference: 'high-performance' });
} catch (e) {
  document.querySelector('.splash__line').textContent = 'This device could not start WebGL, so the 3D room cannot be shown here.';
  throw e;
}
renderer.setPixelRatio(TIER.dpr);
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// match Blender: AgX view transform at -0.5 EV
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = Math.pow(2, -0.5);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.12;
scene.add(new THREE.HemisphereLight(0xdfe4f0, 0x1a1512, 0.12));

const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.03, 60);
camera.rotation.order = 'YXZ';
scene.add(camera);

// ---------------------------------------------------------------- slide masks atlas (13 x 14 tiles, 36x24 mm windows)
const ATLAS_COLS = 13, ATLAS_ROWS = 14;
const atlas = new THREE.TextureLoader().load('./assets/slide_masks.webp');
atlas.colorSpace = THREE.NoColorSpace;
atlas.anisotropy = 4;
function tileFor(i) {
  const col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS);
  return new THREE.Vector4((col + 0.01) / ATLAS_COLS, (row + 0.01) / ATLAS_ROWS, 0.98 / ATLAS_COLS, 0.98 / ATLAS_ROWS);
}
// pass_index of each acrylic slide in Blender -> atlas tile
function passIndexFor(name) {
  let m;
  if ((m = name.match(/^Car_Slide_(\d+)$/))) { const n = +m[1]; return n <= 12 ? 79 + n : n - 9; }
  if (/^Hero_Slide$/.test(name)) return 7;
  if ((m = name.match(/^LB_(\d)_Slide_(\d+)$/))) return (+m[1] - 1) * 16 + (+m[2] - 1);
  if ((m = name.match(/^Loose_Slide_(\d+)$/))) return 104 + +m[1];
  if ((m = name.match(/^rack6-2-arc_slide(\d)/))) return 109 + +m[1];
  if ((m = name.match(/^rack6-4-lantern-box_slide(\d)/))) return 115 + +m[1];
  if ((m = name.match(/^slide-comb-frame-6_slide(\d)/))) return 121 + +m[1];
  if (/^Prado_Slide_(Gate|Spare)$/.test(name)) return 80;
  return null;
}
const PRADO_TILES = [80, 92, 93, 94, 95, 96, 97, 98];

// Shared GLSL: what the light looks like after passing through the red cast acrylic.
// Clear acrylic transmits saturated red; the laser-etched lines scatter, so they read softer and dimmer.
const SLIDE_GLSL = /* glsl */`
  uniform sampler2D uAtlas;
  vec3 slideLight(vec2 uv, vec4 tile) {
    float m = texture2D(uAtlas, tile.xy + clamp(uv, 0.0, 1.0) * tile.zw).r;
    float etched = clamp((0.6 - m) / 0.48, 0.0, 1.0);
    // light through clear red cast acrylic reads pale peach on the wall; the etched lines scatter and read dark red-brown
    vec3 clear = vec3(1.0, 0.66, 0.52);
    vec3 frost = vec3(0.55, 0.16, 0.08) * 0.35;
    vec2 e = smoothstep(vec2(0.0), vec2(0.012), uv) * smoothstep(vec2(0.0), vec2(0.012), 1.0 - uv);
    return mix(clear, frost, etched) * e.x * e.y;
  }
`;

// ---------------------------------------------------------------- projectors
// Each projector is a small "camera" whose frustum is the 36x24 mm gate seen through the lens.
function makeProjector({ name, throwDist, halfW, halfH, color, power }) {
  const cam = new THREE.PerspectiveCamera(2 * THREE.MathUtils.radToDeg(Math.atan(halfH / throwDist)), halfW / halfH, 0.02, throwDist * 1.3);
  return {
    name, cam, throwDist, color: new THREE.Color(color), power,
    tile: tileFor(80), level: 0, mat: new THREE.Matrix4(), dir: new THREE.Vector3(), beam: null, spot: null,
  };
}
const projectors = {
  kodak: makeProjector({ name: 'kodak', throwDist: 4.5, halfW: 0.95, halfH: 0.633, color: 0xffd2a0, power: 4.0 }),
  prado: makeProjector({ name: 'prado', throwDist: 1.76, halfW: 0.36, halfH: 0.24, color: 0xffd8a8, power: 3.0 }),
};
const P = [projectors.kodak, projectors.prado];

const projUniforms = {
  uAtlas: { value: atlas },
  uProjMat: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
  uProjPos: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uProjDir: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uProjCol: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uTile: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  uThrow: { value: [1, 1] },
};
function syncProjectorUniforms() {
  P.forEach((p, i) => {
    p.cam.updateMatrixWorld();
    p.mat.multiplyMatrices(p.cam.projectionMatrix, p.cam.matrixWorldInverse);
    projUniforms.uProjMat.value[i].copy(p.mat);
    projUniforms.uProjPos.value[i].setFromMatrixPosition(p.cam.matrixWorld);
    p.cam.getWorldDirection(p.dir);
    projUniforms.uProjDir.value[i].copy(p.dir);
    projUniforms.uProjCol.value[i].set(p.color.r, p.color.g, p.color.b).multiplyScalar(p.power * p.level);
    projUniforms.uTile.value[i].copy(p.tile);
    projUniforms.uThrow.value[i] = p.throwDist;
  });
}

// Baked room: lightmap (stored as sRGB(linear/2)) + projected slides added on top.
// Warm bounce from each projected image onto the room: the image acts as a small area light facing back into the room.
const bounceUniforms = {
  uBncPos: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uBncN: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uBncCol: { value: [new THREE.Vector3(), new THREE.Vector3()] },
};
const BOUNCE = { gain: 0.07, tint: new THREE.Color(1.0, 0.5, 0.3) };
function makeRoomMaterial(lightmap) {
  lightmap.colorSpace = THREE.SRGBColorSpace;
  lightmap.channel = 0;
  const m = new THREE.MeshBasicMaterial({ map: lightmap, color: new THREE.Color(2, 2, 2) });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, projUniforms, bounceUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos; varying vec3 vWNrm;
        uniform mat4 uProjMat[2]; uniform vec3 uProjPos[2]; uniform vec3 uProjDir[2]; uniform vec3 uProjCol[2];
        uniform vec4 uTile[2]; uniform float uThrow[2];
        uniform vec3 uBncPos[2]; uniform vec3 uBncN[2]; uniform vec3 uBncCol[2];
        ${SLIDE_GLSL}
        vec3 projected(int i) {
          vec4 c = uProjMat[i] * vec4(vWPos, 1.0);
          if (c.w <= 0.0) return vec3(0.0);
          vec2 uv = c.xy / c.w * 0.5 + 0.5;
          if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
          vec3 L = uProjPos[i] - vWPos; float d = length(L);
          if (dot(-L, uProjDir[i]) > uThrow[i] + 0.08) return vec3(0.0);
          float ndl = max(dot(normalize(vWNrm), L / d), 0.0);
          return slideLight(vec2(1.0 - uv.x, uv.y), uTile[i]) * uProjCol[i] * ndl * (uThrow[i] * uThrow[i]) / (d * d) * 0.8;
        }
        vec3 bounce(int i) {
          vec3 L = uBncPos[i] - vWPos; float d2 = dot(L, L); vec3 l = L * inversesqrt(d2);
          float ndl = max(dot(normalize(vWNrm), l), 0.0);
          float face = max(dot(uBncN[i], -l), 0.0);
          return uBncCol[i] * ndl * face / (d2 + 0.6);
        }`)
      .replace('#include <opaque_fragment>', `outgoingLight += projected(0) + projected(1) + bounce(0) + bounce(1);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'room-proj';
  return m;
}

// Haze: a frustum-shaped volume per projector, ray-marched from its back faces toward the eye.
function makeBeam(p, idx) {
  const T = p.throwDist * 1.01, w = Math.tan(THREE.MathUtils.degToRad(p.cam.fov / 2)) * p.cam.aspect * T, h = Math.tan(THREE.MathUtils.degToRad(p.cam.fov / 2)) * T;
  const v = [0, 0, 0, -w, -h, -T, w, -h, -T, w, h, -T, -w, h, -T];
  const idxs = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1, 1, 3, 2, 1, 4, 3]; // outward-facing; BackSide draws the far half
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idxs);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: projUniforms.uAtlas,
      uProjMat: { value: projUniforms.uProjMat.value[idx] },
      uProjPos: { value: projUniforms.uProjPos.value[idx] },
      uProjDir: { value: projUniforms.uProjDir.value[idx] },
      uCol: { value: projUniforms.uProjCol.value[idx] },
      uTile: { value: projUniforms.uTile.value[idx] },
      uThrow: { value: p.throwDist },
      uDensity: { value: 0.1 },
      uTime: { value: 0 },
    },
    defines: { STEPS: TIER.beamSteps },
    vertexShader: /* glsl */`
      varying vec3 vWPos;
      void main() { vWPos = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWPos, 1.0); }`,
    fragmentShader: /* glsl */`
      #include <common>
      varying vec3 vWPos;
      uniform mat4 uProjMat; uniform vec3 uProjPos; uniform vec3 uProjDir; uniform vec3 uCol; uniform vec4 uTile;
      uniform float uThrow; uniform float uDensity; uniform float uTime;
      ${SLIDE_GLSL}
      float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float vnoise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 rd = normalize(vWPos - cameraPosition);
        float span = min(distance(cameraPosition, vWPos), uThrow * 1.25);
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453);
        vec3 acc = vec3(0.0);
        for (int i = 0; i < STEPS; i++) {
          float s = (float(i) + jitter) / float(STEPS) * span;
          vec3 q = vWPos - rd * s;
          vec4 c = uProjMat * vec4(q, 1.0);
          if (c.w <= 0.0) continue;
          vec2 uv = c.xy / c.w * 0.5 + 0.5;
          if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
          float along = dot(q - uProjPos, uProjDir);
          if (along < 0.01 || along > uThrow) continue;
          float n = 0.55 + 0.45 * vnoise(q * 4.0 + vec3(0.0, uTime * 0.06, uTime * 0.02));
          acc += slideLight(vec2(1.0 - uv.x, uv.y), uTile) * n / (0.25 + along * along);
        }
        gl_FragColor = vec4(acc * uCol * uDensity * span / float(STEPS), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

// Red cast acrylic slide with the laser-etched window (36x24 mm) sampled from the atlas.
const slideMats = new Map();
function makeSlideMaterial(passIndex) {
  const m = new THREE.MeshStandardMaterial({ color: 0xff2a14, roughness: 0.18, metalness: 0, transparent: true, opacity: 0.72, emissive: 0x220400 });
  m.userData.tile = { value: tileFor(passIndex) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAtlas = projUniforms.uAtlas;
    sh.uniforms.uSlideTile = m.userData.tile;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 slideUv;\nvarying vec2 vSlideUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSlideUv = slideUv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uAtlas;\nuniform vec4 uSlideTile;\nvarying vec2 vSlideUv;\nfloat etched = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float inside = step(0.0, vSlideUv.x) * step(vSlideUv.x, 1.0) * step(0.0, vSlideUv.y) * step(vSlideUv.y, 1.0);
          float mk = texture2D(uAtlas, uSlideTile.xy + clamp(vSlideUv, 0.0, 1.0) * uSlideTile.zw).r;
          etched = inside * clamp((0.6 - mk) / 0.48, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.8, 0.74), etched);
          diffuseColor.a = mix(diffuseColor.a, 0.96, etched);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.62, etched);');
  };
  m.customProgramCacheKey = () => 'acrylic-slide';
  return m;
}
function addSlideUv(geo) {
  if (geo.getAttribute('slideUv')) return;
  geo.computeBoundingBox();
  const bb = geo.boundingBox, size = bb.getSize(new THREE.Vector3());
  // thinnest local axis is the 3 mm thickness; the other two span 49.8 mm
  const axes = [0, 1, 2].sort((a, b) => size.getComponent(b) - size.getComponent(a));
  const ax = Math.min(axes[0], axes[1]), ay = Math.max(axes[0], axes[1]);
  const pos = geo.getAttribute('position'), uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const fx = (pos.getComponent(i, ax) - bb.min.getComponent(ax)) / size.getComponent(ax);
    const fy = (pos.getComponent(i, ay) - bb.min.getComponent(ay)) / size.getComponent(ay);
    uv[i * 2] = ((fx - 0.5) * 49.8) / 36 + 0.5;
    uv[i * 2 + 1] = ((fy - 0.5) * 49.8) / 24 + 0.5;
  }
  geo.setAttribute('slideUv', new THREE.BufferAttribute(uv, 2));
}

// ---------------------------------------------------------------- walking
const EYE = 1.6;
const ROOM = { minX: 3.65, maxX: 8.35, minZ: -3.72, maxZ: 4.12 };
const OBST = [
  { minX: 7.52, maxX: 7.78, minZ: 2.30, maxZ: 2.57 }, // Prado plinth
  { minX: 5.45, maxX: 6.55, minZ: 0.24, maxZ: 1.04 }, // Kodak stand
  { minX: 5.15, maxX: 6.85, minZ: 2.08, maxZ: 2.52 }, // bench
];
const BODY = 0.28;
const PRESETS = {
  entrance: { pos: [4.05, EYE, 3.75], look: [6.3, 1.25, -0.3] },
  kodak: { pos: [6.75, 1.45, -0.25], look: [6.05, 0.7, 0.62] },
  wall: { pos: [6.0, EYE, 1.75], look: [6.0, 1.35, -4.0] },
  prado: { pos: [6.95, 1.45, 1.75], look: [7.65, 1.1, 2.45] },
  screen: { pos: [6.95, 1.35, 3.45], look: [7.65, 1.15, 4.35] },
};
const view = { yaw: 0, pitch: 0 };
const move = { f: 0, r: 0, run: false };
const keys = new Set();
let tween = null;

function lookAt(pos, look) {
  camera.position.set(...pos);
  const d = new THREE.Vector3(...look).sub(camera.position).normalize();
  view.yaw = Math.atan2(-d.x, -d.z);
  view.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
}
function goTo(name) {
  const pr = PRESETS[name];
  const from = { pos: camera.position.clone(), yaw: view.yaw, pitch: view.pitch };
  const tmp = { yaw: 0, pitch: 0 };
  const save = { ...view };
  lookAt(pr.pos, pr.look); tmp.yaw = view.yaw; tmp.pitch = view.pitch;
  Object.assign(view, save); camera.position.copy(from.pos);
  let dy = tmp.yaw - from.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  tween = { t: 0, dur: 1.4, from, to: { pos: new THREE.Vector3(...pr.pos), yaw: from.yaw + dy, pitch: tmp.pitch } };
}
function collide(p) {
  p.x = THREE.MathUtils.clamp(p.x, ROOM.minX, ROOM.maxX);
  p.z = THREE.MathUtils.clamp(p.z, ROOM.minZ, ROOM.maxZ);
  for (const o of OBST) {
    const minX = o.minX - BODY, maxX = o.maxX + BODY, minZ = o.minZ - BODY, maxZ = o.maxZ + BODY;
    if (p.x > minX && p.x < maxX && p.z > minZ && p.z < maxZ) {
      const pushes = [p.x - minX, maxX - p.x, p.z - minZ, maxZ - p.z];
      const k = pushes.indexOf(Math.min(...pushes));
      if (k === 0) p.x = minX; else if (k === 1) p.x = maxX; else if (k === 2) p.z = minZ; else p.z = maxZ;
    }
  }
}

// desktop: pointer lock + WASD; fallback drag-to-look
let dragging = false, lastX = 0, lastY = 0;
const LOOK_SENS = 0.0022;
canvas.addEventListener('click', () => { if (running && !isTouch && document.pointerLockElement !== canvas) canvas.requestPointerLock?.(); });
document.addEventListener('mousemove', (e) => {
  if (!running) return;
  if (document.pointerLockElement === canvas) { view.yaw -= e.movementX * LOOK_SENS; view.pitch -= e.movementY * LOOK_SENS; tween = null; }
});
addEventListener('keydown', (e) => { keys.add(e.code); if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') move.run = true; });
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') move.run = false; });
addEventListener('blur', () => keys.clear());

// touch / pen / mouse-without-lock: drag anywhere on canvas to look; left stick to walk
canvas.addEventListener('pointerdown', (e) => {
  if (!running || (document.pointerLockElement === canvas)) return;
  if (e.pointerType === 'mouse' && !isTouch) return;
  dragging = e.pointerId; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (dragging !== e.pointerId) return;
  view.yaw += (e.clientX - lastX) * 0.0045; view.pitch += (e.clientY - lastY) * 0.0045; tween = null;
  lastX = e.clientX; lastY = e.clientY;
});
const endDrag = (e) => { if (dragging === e.pointerId) dragging = false; };
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);

const stick = document.getElementById('stick'), knob = document.getElementById('stick-knob');
let stickId = null;
function stickMove(e) {
  const r = stick.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2;
  let dx = e.clientX - cx, dy = e.clientY - cy; const len = Math.hypot(dx, dy);
  if (len > R) { dx *= R / len; dy *= R / len; }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  move.r = dx / R; move.f = -dy / R; move.run = len > R * 0.95; tween = null;
}
stick.addEventListener('pointerdown', (e) => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); stickMove(e); });
stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) stickMove(e); });
const stickEnd = (e) => { if (e.pointerId !== stickId) return; stickId = null; move.f = move.r = 0; move.run = false; knob.style.transform = ''; };
stick.addEventListener('pointerup', stickEnd); stick.addEventListener('pointercancel', stickEnd);

function updateWalk(dt) {
  if (tween) {
    tween.t = Math.min(1, tween.t + dt / tween.dur);
    const k = tween.t < 0.5 ? 4 * tween.t ** 3 : 1 - (-2 * tween.t + 2) ** 3 / 2;
    camera.position.lerpVectors(tween.from.pos, tween.to.pos, k);
    view.yaw = THREE.MathUtils.lerp(tween.from.yaw, tween.to.yaw, k);
    view.pitch = THREE.MathUtils.lerp(tween.from.pitch, tween.to.pitch, k);
    if (tween.t >= 1) tween = null;
  } else {
    let f = move.f, r = move.r;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
    const len = Math.hypot(f, r);
    if (len > 0.01) {
      if (len > 1) { f /= len; r /= len; }
      const speed = move.run ? 2.4 : 1.25;
      const sin = Math.sin(view.yaw), cos = Math.cos(view.yaw);
      camera.position.x += (-sin * f + cos * r) * speed * dt;
      camera.position.z += (-cos * f - sin * r) * speed * dt;
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, EYE, 1 - Math.exp(-dt * 4));
    }
  }
  collide(camera.position);
  view.pitch = THREE.MathUtils.clamp(view.pitch, -1.35, 1.35);
  camera.rotation.set(view.pitch, view.yaw, 0);
}

// ---------------------------------------------------------------- audio (also the master clock)
const listener = new THREE.AudioListener();
camera.add(listener);
const sounds = {
  kodak: new THREE.PositionalAudio(listener),
  prado: new THREE.PositionalAudio(listener),
};
sounds.kodak.setRefDistance(1.5); sounds.kodak.setRolloffFactor(0.5); sounds.kodak.setLoop(true);
sounds.prado.setRefDistance(0.6); sounds.prado.setRolloffFactor(0.5); sounds.prado.setLoop(true);
sounds.kodak.position.set(6.0, 0.581, 0.709);
sounds.prado.position.set(7.65, 1.17, 2.384);
scene.add(sounds.kodak, sounds.prado);
let audioT0 = null, muted = false;
const audioLoader = new THREE.AudioLoader();
const audioReady = Promise.all([
  audioLoader.loadAsync('./assets/kodak_loop60.m4a').then((b) => sounds.kodak.setBuffer(b)).catch(() => null),
  audioLoader.loadAsync('./assets/prado_loop40.m4a').then((b) => sounds.prado.setBuffer(b)).catch(() => null),
]);
function clockTime() {
  const ctx = listener.context;
  if (audioT0 === null) return performance.now() / 1000;
  return ctx.currentTime - audioT0;
}

// Both loops click every 5 s, first click at 0.583 s (slide lands in the gate).
// Cycle: carousel turns (dark) -> slide drops -> click -> projected -> slide lifts (dark).
function cycleLevel(t) {
  const tau = (t + 0.1667) % 5;
  return THREE.MathUtils.smoothstep(tau, 0.70, 0.80) * (1 - THREE.MathUtils.smoothstep(tau, 4.45, 4.55));
}
function cycleIndex(t, n) { return Math.floor((t + 0.1667) / 5) % n; }

// ---------------------------------------------------------------- load
const playBtn = document.getElementById('play'), bar = document.getElementById('bar');
const playLabel = playBtn.querySelector('.splash__play-label');
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// denoised lightmap, lossless WebP (the copy inside the .glb is only a fallback)
const roomLightmap = new THREE.TextureLoader().load(TIER.lightmap);
roomLightmap.flipY = false; roomLightmap.anisotropy = 4;
let mixer = null, slideActions = [], pradoGate = null, glows = [];
const ESTIMATE = LOW ? 2.7e6 : 6.2e6;

loader.load(TIER.model, (gltf) => {
  const root = gltf.scene;
  root.scale.setScalar(0.001);
  const remove = [];
  root.traverse((o) => {
    if (o.isLight || o.isCamera) remove.push(o);
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat.name === 'WEB_Room_LM_Mat') { o.material = makeRoomMaterial(roomLightmap); continue; }
      if (mat.name === 'Acrylic_Red_Cast') {
        let n = o, pi = null;
        while (n && pi === null) { pi = passIndexFor(n.name); n = n.parent; }
        addSlideUv(o.geometry);
        o.material = makeSlideMaterial(pi ?? 0);
        slideMats.set(o, o.material);
        if (/Prado_Slide_Gate/.test(o.name) || /Prado_Slide_Gate/.test(o.parent?.name || '')) pradoGate = o.material;
        continue;
      }
      if (mat.transmission > 0) { mat.transmission = 0; mat.transparent = true; mat.opacity = 0.22; mat.depthWrite = false; mat.roughness = 0.05; }
      if (mat.name === 'Prado_Beige_Hammertone') { mat.color.setRGB(0.52, 0.40, 0.26, THREE.LinearSRGBColorSpace); mat.roughness = 0.55; mat.metalness = 0.1; }
      if (mat.name === 'Prado_Brushed_Alu') { mat.metalness = 1; mat.roughness = 0.32; }
      if (/Glow/.test(mat.name)) glows.push(mat);
    }
  });
  root.traverse((o) => { if (/^(Exit_Sign|Label_)/.test(o.name)) remove.push(o); });
  remove.forEach((o) => o.parent?.remove(o));
  scene.add(root);

  // projector frames from the exported lens lights' empties
  root.updateMatrixWorld(true);
  const kodakLens = new THREE.Vector3(6.072, 0.613, 0.471), kodakDir = new THREE.Vector3(0, 0.139, -0.99).normalize();
  const pradoLens = new THREE.Vector3(7.65, 1.185, 2.589), pradoDir = new THREE.Vector3(0, 0, 1);
  const place = (p, pos, dir) => { p.cam.position.copy(pos); p.cam.lookAt(pos.clone().add(dir)); p.cam.updateMatrixWorld(); scene.add(p.cam); };
  place(projectors.kodak, kodakLens, kodakDir);
  place(projectors.prado, pradoLens, pradoDir);
  P.forEach((p, i) => {
    p.beam = makeBeam(p, i);
    p.beam.position.copy(p.cam.position); p.beam.quaternion.copy(p.cam.quaternion);
    scene.add(p.beam);
    const s = new THREE.SpotLight(p.color, 0, p.throwDist * 1.3, Math.atan(Math.hypot(p.cam.aspect, 1) * Math.tan(THREE.MathUtils.degToRad(p.cam.fov / 2))), 0.25, 2);
    s.position.copy(p.cam.position); s.target.position.copy(p.cam.position.clone().add(i === 0 ? kodakDir : pradoDir));
    scene.add(s, s.target); p.spot = s;
    // warm bounce from the projected image, for the projectors, plinths and slides (the room has it baked)
    const imgCenter = p.cam.position.clone().add((i === 0 ? kodakDir : pradoDir).clone().multiplyScalar(p.throwDist - 0.45));
    const b = new THREE.PointLight(0xffb48a, 0, 7, 2); b.position.copy(imgCenter); scene.add(b); p.bounce = b;
    const d = i === 0 ? kodakDir : pradoDir;
    bounceUniforms.uBncPos.value[i].copy(p.cam.position).addScaledVector(d, p.throwDist - 0.02);
    bounceUniforms.uBncN.value[i].copy(d).negate();
    p.area = 4 * Math.tan(THREE.MathUtils.degToRad(p.cam.fov / 2)) ** 2 * p.cam.aspect * p.throwDist * p.throwDist;
  });

  // carousel + slide drops, driven by the Kodak audio clock (glTF time = Blender frame / 24, audio starts at frame 17)
  mixer = new THREE.AnimationMixer(root);
  for (const clip of gltf.animations) {
    if (!/^(CarouselAction|Car_Slide_)/.test(clip.name)) continue;
    const a = mixer.clipAction(clip); a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; a.play();
    slideActions.push(a);
  }

  lookAt(PRESETS.entrance.pos, PRESETS.entrance.look);
  camera.rotation.set(view.pitch, view.yaw, 0);
  syncProjectorUniforms();
  renderer.compile(scene, camera);
  bar.style.width = '100%';
  audioReady.then(() => {
    playBtn.disabled = false; playLabel.textContent = 'Play';
    renderOnce();
  });
}, (ev) => {
  const total = ev.lengthComputable ? ev.total : ESTIMATE;
  bar.style.width = `${Math.min(96, (ev.loaded / total) * 100).toFixed(1)}%`;
}, (err) => {
  console.error(err);
  playLabel.textContent = 'Could not load';
});

// ---------------------------------------------------------------- play / exit / mute
const splash = document.getElementById('splash'), hud = document.getElementById('hud'), hint = document.getElementById('hint');
let running = false;
playBtn.addEventListener('click', async () => {
  const ctx = listener.context;
  try { await ctx.resume(); } catch (e) { /* no audio */ }
  if (audioT0 === null) {
    audioT0 = ctx.currentTime + 0.05;
    if (sounds.kodak.buffer) { sounds.kodak.offset = 0; sounds.kodak.play(0.05); }
    if (sounds.prado.buffer) { sounds.prado.offset = 0; sounds.prado.play(0.05); }
  }
  splash.classList.add('is-out'); hud.hidden = false; running = true;
  hint.textContent = isTouch ? 'Left thumb walks. Drag anywhere to look. Buttons jump to a spot.' : 'Click to look around. WASD or arrows to walk, Shift to hurry. Esc frees the mouse.';
  hint.classList.remove('is-out'); setTimeout(() => hint.classList.add('is-out'), 6000);
  if (!isTouch) canvas.requestPointerLock?.();
  clock.update();
  renderer.setAnimationLoop(frame);
});
document.getElementById('btn-exit').addEventListener('click', () => {
  running = false; document.exitPointerLock?.();
  renderer.setAnimationLoop(null);
  listener.context.suspend();
  splash.classList.remove('is-out'); hud.hidden = true; playLabel.textContent = 'Resume';
});
const muteBtn = document.getElementById('btn-mute');
muteBtn.addEventListener('click', () => {
  muted = !muted; listener.setMasterVolume(muted ? 0 : 1);
  muteBtn.textContent = muted ? 'Sound off' : 'Sound on'; muteBtn.setAttribute('aria-pressed', String(muted));
});
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => goTo(b.dataset.goto)));
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  if (!running) renderOnce();
});

// ---------------------------------------------------------------- frame
const clock = new THREE.Timer();
let fpsAcc = 0, fpsN = 0, adapted = false;
function updateProjectors(t) {
  const kt = t % 60, pt = t % 40;
  projectors.kodak.level = cycleLevel(kt);
  projectors.kodak.tile.copy(tileFor(80 + cycleIndex(kt, 12)));
  projectors.prado.level = cycleLevel(pt);
  const pTile = PRADO_TILES[cycleIndex(pt, PRADO_TILES.length)];
  projectors.prado.tile.copy(tileFor(pTile));
  if (pradoGate) pradoGate.userData.tile.value.copy(projectors.prado.tile);
  P.forEach((p, i) => bounceUniforms.uBncCol.value[i].set(BOUNCE.tint.r, BOUNCE.tint.g, BOUNCE.tint.b).multiplyScalar(BOUNCE.gain * p.power * p.level * (p.area || 0)));
  P.forEach((p) => { if (p.spot) p.spot.intensity = 10 * p.level; if (p.bounce) p.bounce.intensity = (p === projectors.kodak ? 2.2 : 0.9) * p.level; });
  const g = Math.max(projectors.kodak.level, projectors.prado.level);
  glows.forEach((m) => { m.emissiveIntensity = 0.2 + 2.5 * g; });
  if (mixer) {
    const at = kt + 17 / 24;
    for (const a of slideActions) { a.paused = false; a.enabled = true; a.time = Math.min(at, a.getClip().duration); }
    mixer.update(0);
  }
  syncProjectorUniforms();
}
function renderOnce() { updateProjectors(0.9); renderer.render(scene, camera); }
function frame() {
  clock.update(); const dt = Math.min(clock.getDelta(), 0.1);
  updateWalk(dt);
  const t = clockTime();
  updateProjectors(t);
  P.forEach((p) => { if (p.beam) p.beam.material.uniforms.uTime.value = t; });
  renderer.render(scene, camera);
  if (!adapted) {
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 3) {
      const fps = fpsN / fpsAcc; adapted = true;
      if (fps < 40 && renderer.getPixelRatio() > 1) { renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() * 0.7)); renderer.setSize(innerWidth, innerHeight, false); }
    }
  }
}
function jump(name) { const pr = PRESETS[name]; tween = null; lookAt(pr.pos, pr.look); camera.rotation.set(view.pitch, view.yaw, 0); }
window.__smallcuts = { BOUNCE, scene, camera, projectors, goTo, jump, renderOnce, updateProjectors, renderer, view };
