import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';

// Plan coordinates (m, Z-up) map to three.js as (x, z, -y).
const plan = (x, y, z = 0) => new THREE.Vector3(x, z, -y);
let GRADE_M = -0.2032;               // updated per active variant
const EYE_M = 1.6;                // desktop eye height (VR uses the real head height)
const VIEWPOINTS = [
  { name: 'Porch', at: plan(-1.3, 2.4, 0), yaw: -90 },
  { name: 'Entry', at: plan(1.0, -3.5, 0), yaw: 180 },
  { name: 'Living', at: plan(4.6, -3.8, 0), yaw: -105 },
  { name: 'Kitchen', at: plan(11.4, 0.9, 0), yaw: 135 },
  { name: 'Master', at: plan(5.3, -9.6, 0), yaw: 180 },
  { name: 'Playroom (basement)', at: plan(2.0, 2.4, -2.7686), yaw: -90 },
  { name: 'Basement Bed', at: plan(8.5, -3.5, -2.7686), yaw: 180 },
  { name: 'Window Wells', at: plan(-1.2, -7.4, GRADE_M), yaw: -82, pitch: -32 },
  { name: 'Yard', at: plan(-9.0, 2.0, GRADE_M), yaw: -90 },
];
const FALLBACK_VARIANTS = [
  { id: 'hybrid_slab', short: 'B · 35806 Ground Slab', label: '35806 Hybrid Ground Slab + Egress',
    summary: 'Main +8" · 12" frost slab wings · 8\'-0" basement · egress ladders',
    glb_real: './assets/house_real_hybrid_slab.glb', glb_massing: './assets/house_hybrid_slab.glb',
    lightmap: './assets/lightmap_hybrid_slab.jpg', grade_m: -0.2032, basement_floor_m: -2.7686 },
  { id: 'baseline', short: 'A · Baseline', label: 'Baseline (2023 Home Designer)',
    summary: 'Main +20" · 9.3\' walls all wings · 8\'-11" basement',
    glb_real: './assets/house_real.glb', glb_massing: './assets/house.glb',
    lightmap: './assets/lightmap.jpg', grade_m: -0.508, basement_floor_m: -3.048 },
];

const status = document.getElementById('status');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c7e3);
scene.fog = new THREE.Fog(0xa9c7e3, 60, 260);
const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 500);
rig.add(camera);

const hemi = new THREE.HemisphereLight(0xfff8ee, 0xc4b59d, 0.35);   // warm neutral fill for non-lightmapped trim/furniture
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.position.set(-25, 40, 18);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 120 });
scene.add(sun);
const ambient = new THREE.AmbientLight(0xffffff, 0.05);
scene.add(ambient);

new RGBELoader().load('./assets/sky.hdr', (hdr) => {   // CC0 Poly Haven sky: background + image-based lighting
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = hdr;
  scene.background = hdr;
  scene.fog = null;
}, undefined, () => {});

const ground = new THREE.Mesh(new THREE.CircleGeometry(150, 64), new THREE.MeshStandardMaterial({ color: 0x6f8f4e, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = GRADE_M;
ground.receiveShadow = true;
ground.name = 'Ground';
scene.add(ground);

let groups = { roof: [], ceiling: [], walkable: [ground], solid: [], furniture: [] };
const COLLIDERS = new Set(['IfcFurniture', 'IfcSanitaryTerminal', 'IfcLightFixture', 'IfcRailing']);
const variantCache = {};
let variantList = FALLBACK_VARIANTS;
let activeVariantId = null;
let ghost = null;
const edgeMat = new THREE.LineBasicMaterial({ color: 0x1f2933, transparent: true, opacity: 0.45 });
const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const wantMassing = new URLSearchParams(location.search).get('style') === 'massing';

function clsOf(o) {             // IFC class from the nearest ancestor named "Class|Id|..."
  for (let n = o; n; n = n.parent) if (n.name && n.name.includes('|')) return n.name.split('|')[0];
  return '';
}

function syncVariantUI(meta) {
  GRADE_M = meta.grade_m ?? -0.2032;
  ground.position.y = GRADE_M;
  const bf = meta.basement_floor_m ?? -2.7686;
  VIEWPOINTS.filter((v) => v.name.startsWith('Playroom') || v.name.startsWith('Basement')).forEach((v) => { v.at.y = bf; });
  VIEWPOINTS.filter((v) => v.name === 'Yard' || v.name === 'Window Wells').forEach((v) => { v.at.y = GRADE_M; });
  document.getElementById('variant-name').textContent = meta.short || meta.id;
  document.getElementById('variant-summary').textContent = meta.summary || '';
  document.querySelectorAll('#variants-row button').forEach((b) => {
    b.classList.toggle('active', b.dataset.variant === meta.id);
  });
}

function applyLayerToggles() {
  setVisible(groups.roof, roofBtn.classList.contains('active'));
  setVisible(groups.ceiling, ceilBtn.classList.contains('active'));
  setVisible(groups.furniture, furnBtn.classList.contains('active'));
}

function activateEntry(entry, initialLoad) {
  Object.values(variantCache).forEach((e) => { if (e.root) e.root.visible = false; });
  entry.root.visible = true;
  groups = entry.groups;
  ground.visible = !entry.hasGround;
  syncVariantUI(entry.meta);
  applyLayerToggles();
  if (initialLoad) {
    const q = new URLSearchParams(location.search);
    if (q.get('roof') === '0' && roofBtn.classList.contains('active')) roofBtn.click();
    if (q.get('mode') === 'orbit') { setMode('orbit'); return; }
    if (q.get('dollhouse') === '1') { setDollhouse(true); return; }
    goTo(VIEWPOINTS.find((v) => v.name.toLowerCase().startsWith((q.get('vp') || '').toLowerCase())) || VIEWPOINTS[0]);
  } else if (mode === 'walk' && !dollhouse) {
    const fy = floorBelow(rig.position, 1.5);
    if (fy !== null) rig.position.y = fy;
    status.textContent = `Variant: ${entry.meta.label}`;
  }
}

function buildGroups(root, realistic) {
  const g = { roof: [], ceiling: [], walkable: [ground], solid: [], furniture: [] };
  let hasGround = false;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const cls = clsOf(o);
    o.castShadow = !o.material.transparent;
    o.receiveShadow = true;
    if (!realistic) o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 25), edgeMat));
    if (realistic && COLLIDERS.has(cls)) o.visible = false;     // invisible stand-ins keep collisions honest
    if (cls === 'Ground') { g.walkable.push(o); hasGround = true; }
    if (cls === 'IfcRoof' || `${o.name} ${o.parent?.name || ''}`.includes('FASCIA')) g.roof.push(o);
    else if (cls === 'IfcCovering') g.ceiling.push(o);
    if (cls === 'IfcSlab' || cls === 'IfcStairFlight') g.walkable.push(o);
    if (cls === 'IfcWall' || cls === 'IfcWindow' || cls === 'IfcRailing') g.solid.push(o);
    if (/^Ifc(Furniture|Sanitary|Light)/.test(cls) && (cls.endsWith('Decor') || !realistic)) g.furniture.push(o);
    if (cls === 'IfcFurniture' || cls === 'IfcSanitaryTerminal' || cls === 'IfcBuildingElementProxy') g.solid.push(o);
  });
  return { groups: g, hasGround };
}

const fail = (err) => { status.textContent = `Model failed to load: ${err.message || err}`; };

// Baked Cycles lighting (sun + sky + bounce) lives in one atlas on UV2. Stored as (L / 4) ^ (1/2.2) in sRGB.
// MeshStandardMaterial divides lightMap by PI internally, so scale by PI to match physical irradiance.
const LIGHTMAP_SCALE = 3.2 * Math.PI;
function applyLightmap(root, lightmapUrl) {
  new THREE.TextureLoader().load(lightmapUrl, (lm) => {
    lm.colorSpace = THREE.SRGBColorSpace;
    lm.channel = 1;
    lm.flipY = false;
    const bakedCache = new Map();
    const otherCache = new Map();
    root.traverse((o) => {
      if (!o.isMesh || o.material.transparent) return;
      const m = o.material;
      const cls = clsOf(o);
      if (o.geometry.attributes.uv1) {
        if (!bakedCache.has(m)) {
          const mat = m.clone();
          mat.lightMap = lm;
          mat.lightMapIntensity = LIGHTMAP_SCALE;
          mat.envMapIntensity = mat.metalness > 0.3 ? 0.6 : 0.10;
          mat.needsUpdate = true;
          bakedCache.set(m, mat);
        }
        o.material = bakedCache.get(m);
      } else {
        if (!otherCache.has(m)) {
          const mat = m.clone();
          mat.envMapIntensity = cls === 'Ground' ? 0.55 : 0.25;
          mat.needsUpdate = true;
          otherCache.set(m, mat);
        }
        o.material = otherCache.get(m);
      }
    });
    hemi.color.setHex(0xfff8ee);
    hemi.groundColor.setHex(0xc4b59d);
    hemi.intensity = 0.35;
    ambient.intensity = 0.05;
    sun.intensity = 2.2;
    if (variantCache[activeVariantId]?.root === root) {
      status.textContent = `${variantCache[activeVariantId].meta.short} · baked lighting · 1:1 scale`;
    }
  }, undefined, () => {});                          // no atlas published: keep real-time lighting
}

function switchVariant(id, initialLoad = false) {
  const meta = variantList.find((v) => v.id === id) || variantList[0];
  if (!meta) return;
  activeVariantId = meta.id;
  if (variantCache[meta.id]?.root) { activateEntry(variantCache[meta.id], initialLoad); return; }
  if (variantCache[meta.id]?.loading) return;
  variantCache[meta.id] = { meta, loading: true };
  syncVariantUI(meta);
  const url = wantMassing ? meta.glb_massing : meta.glb_real;
  const finish = (gltf, realistic) => {
    const root = gltf.scene;
    const { groups: g, hasGround } = buildGroups(root, realistic);
    scene.add(root);
    variantCache[meta.id] = { meta, root, groups: g, hasGround, realistic };
    if (realistic && meta.lightmap) applyLightmap(root, meta.lightmap);
    if (activeVariantId === meta.id) activateEntry(variantCache[meta.id], initialLoad);
    else root.visible = false;
  };
  loader.load(url, (g) => finish(g, !wantMassing),
    (e) => { if (e.total && activeVariantId === meta.id) status.textContent = `Loading ${meta.short}… ${Math.round(100 * e.loaded / e.total)}%`; },
    (err) => { console.error('Variant load error:', url, err); if (!wantMassing && meta.glb_massing) loader.load(meta.glb_massing, (g) => finish(g, false), undefined, fail); else fail(err || new Error(`Failed to load ${url}`)); });
}

function initVariants(list) {
  variantList = Array.isArray(list) && list.length ? list : FALLBACK_VARIANTS;
  const row = document.getElementById('variants-row');
  row.innerHTML = '';
  variantList.forEach((v) => {
    const b = document.createElement('button');
    b.textContent = v.short || v.id;
    b.dataset.variant = v.id;
    b.onclick = () => switchVariant(v.id, false);
    row.appendChild(b);
  });
  const req = new URLSearchParams(location.search).get('variant') || variantList[0].id;
  switchVariant(req, true);
}

fetch('./assets/variants.json').then((r) => (r.ok ? r.json() : FALLBACK_VARIANTS))
  .then(initVariants).catch(() => initVariants(FALLBACK_VARIANTS));

// ---------- navigation helpers ----------
const ray = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
let yaw = 0, pitch = 0;

function goTo(vp) {
  setDollhouse(false);
  rig.position.copy(vp.at);
  yaw = THREE.MathUtils.degToRad(vp.yaw);
  pitch = THREE.MathUtils.degToRad(vp.pitch || 0);
  applyLook();
  status.textContent = `Viewpoint: ${vp.name}`;
}

function applyLook() {
  rig.rotation.set(0, yaw, 0);
  if (!renderer.xr.isPresenting) {
    camera.position.set(0, EYE_M, 0);
    camera.rotation.set(pitch, 0, 0);
  }
}

function upFacing(hit, minY) {   // face normals are mesh-local; compare in world space
  if (!hit.face) return false;
  return hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y > minY;
}

function floorBelow(p, maxUp = 0.45) {
  ray.set(new THREE.Vector3(p.x, p.y + maxUp + 0.05, p.z), DOWN);
  ray.far = 6;
  const hit = ray.intersectObjects(groups.walkable, false).find((h) => upFacing(h, 0.5));
  return hit ? hit.point.y : null;
}

function tryMove(delta) {
  if (delta.lengthSq() === 0) return;
  const origin = rig.position.clone().add(new THREE.Vector3(0, 0.9, 0));
  ray.set(origin, delta.clone().normalize());
  ray.far = delta.length() + 0.25;
  if (ray.intersectObjects(groups.solid, false).length) return;     // wall, window, or guard rail ahead
  const next = rig.position.clone().add(delta);
  const fy = floorBelow(next);
  if (fy === null || fy < rig.position.y - 0.5) return;            // no floor or a drop: stop at edges
  next.y = fy;
  rig.position.copy(next);
}

function setVisible(list, on) { list.forEach((o) => { o.visible = on; }); }

// ---------- HUD ----------
const vpRow = document.getElementById('viewpoints');
VIEWPOINTS.forEach((vp) => {
  const b = document.createElement('button');
  b.textContent = vp.name;
  b.onclick = () => { setMode('walk'); goTo(vp); };
  vpRow.appendChild(b);
});
function toggleBtn(id, fn) {
  const b = document.getElementById(id);
  b.onclick = () => { b.classList.toggle('active'); fn(b.classList.contains('active')); };
  return b;
}
const roofBtn = toggleBtn('btn-roof', (on) => setVisible(groups.roof, on));
const ceilBtn = toggleBtn('btn-ceiling', (on) => setVisible(groups.ceiling, on));
const furnBtn = toggleBtn('btn-furniture', (on) => setVisible(groups.furniture, on));
toggleBtn('btn-ghost', (on) => {
  if (ghost) { ghost.visible = on; return; }
  if (!on) return;
  status.textContent = 'Loading 2023 reference model…';
  new GLTFLoader().load('./assets/reference_2023.glb', (g) => {
    ghost = g.scene;
    ghost.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.35; o.material.depthWrite = false; } });
    scene.add(ghost);
    status.textContent = '2023 reference shown as ghost';
  }, undefined, () => { status.textContent = 'No reference_2023.glb published'; });
});

let mode = 'walk';
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enabled = false;
function setMode(m) {
  mode = m;
  if (m === 'orbit') setDollhouse(false);
  document.getElementById('btn-walk').classList.toggle('active', m === 'walk');
  document.getElementById('btn-orbit').classList.toggle('active', m === 'orbit');
  orbit.enabled = m === 'orbit';
  if (m === 'orbit') {
    rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
    camera.position.set(-22, 20, 14);
    orbit.target.copy(plan(5, -1, 0));
    orbit.update();
  } else {
    goTo(VIEWPOINTS[2]);
  }
}
document.getElementById('btn-walk').onclick = () => setMode('walk');
document.getElementById('btn-orbit').onclick = () => setMode('orbit');


// ---------- Wild VR-style navigation (shared tuning) ----------
const TELEPORT_SPEED = 9.5, GRAVITY = 9.8, ARC_POINTS = 40;
const FLY_LAUNCH_DELAY_SEC = 1.8, FLY_PITCH_THRESHOLD_DEG = 55.0, FLY_SPEED = 6.2;
const WALK_SPEED = 3.0, DOLLHOUSE_SCALE = 14.0;
let dollhouse = false;

function setDollhouse(on) {
  if (on === dollhouse) return;
  dollhouse = on;
  document.getElementById('btn-dollhouse')?.classList.toggle('active', on);
  rig.scale.setScalar(on ? DOLLHOUSE_SCALE : 1);
  if (on) {                                   // giant standing south of the house, facing north
    rig.position.copy(plan(5, -32, GRADE_M));
    yaw = 0; pitch = -0.35;
    applyLook();
    status.textContent = 'Dollhouse 1:14 — teleport anywhere to return to 1:1';
  }
}
document.getElementById('btn-dollhouse').onclick = () => {
  const want = !dollhouse;
  if (mode !== 'walk') setMode('walk');
  setDollhouse(want);
};

function pulseHaptics(src, intensity = 0.85, ms = 160) {
  const act = src?.gamepad?.hapticActuators;
  if (act && act.length && typeof act[0].pulse === 'function') act[0].pulse(intensity, ms).catch(() => {});
}

const arcGeom = new THREE.BufferGeometry();
const arcLine = new THREE.Line(arcGeom, new THREE.LineBasicMaterial({ color: 0x4ea8de }));
arcLine.visible = false;
scene.add(arcLine);
const marker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.25, 32), new THREE.MeshBasicMaterial({ color: 0x4ea8de, side: THREE.DoubleSide }));
marker.rotation.x = -Math.PI / 2;
marker.visible = false;
scene.add(marker);
let target = null;

function hideArc() { arcLine.visible = false; marker.visible = false; }

function updateArc(origin, dir) {
  const speed = TELEPORT_SPEED * (dollhouse ? 2.85 : 1.0), totalT = dollhouse ? 3.2 : 1.75;
  const v = dir.clone().normalize().multiplyScalar(speed);
  const pts = [origin.clone()];
  const blockers = [...groups.walkable, ...groups.solid, ...groups.roof.filter((o) => o.visible)];
  target = null;
  for (let i = 1; i < ARC_POINTS && !target; i++) {
    const t = (totalT * i) / (ARC_POINTS - 1);
    const p = new THREE.Vector3(origin.x + v.x * t, origin.y + v.y * t - 0.5 * GRAVITY * t * t, origin.z + v.z * t);
    const prev = pts[pts.length - 1];
    const seg = p.clone().sub(prev);
    ray.set(prev, seg.clone().normalize()); ray.far = seg.length();
    const hit = ray.intersectObjects(blockers, false)[0];
    if (hit) {
      if (groups.walkable.includes(hit.object) && upFacing(hit, 0.65)) target = hit.point.clone();
      pts.push(hit.point);
      break;
    }
    pts.push(p);
  }
  arcGeom.setFromPoints(pts);
  arcLine.visible = true;
  marker.visible = !!target;
  if (target) marker.position.copy(target).add(new THREE.Vector3(0, 0.03, 0));
}

function executeTeleport() {
  if (target) { setDollhouse(false); rig.position.copy(target); }
  hideArc();
  target = null;
}

// ---------- desktop input (left-drag look · right-mouse or T aims teleport · WASD) ----------
const keys = new Set();
const mouseNDC = new THREE.Vector2();
let dragging = false, aimingDesktop = false, lastX = 0, lastY = 0;

function desktopAim() {
  ray.setFromCamera(mouseNDC, camera);
  const o = new THREE.Vector3();
  camera.getWorldPosition(o);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
  o.addScaledVector(fwd, 0.28 * rig.scale.x).y -= 0.16 * rig.scale.x;
  updateArc(o, ray.ray.direction);
}
function setNDC(e) { mouseNDC.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); }

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyT' && mode === 'walk' && !aimingDesktop) { aimingDesktop = true; desktopAim(); }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyT' && aimingDesktop) { aimingDesktop = false; executeTeleport(); }
});
renderer.domElement.addEventListener('mousedown', (e) => {
  setNDC(e);
  if (mode !== 'walk') return;
  if (e.button === 0) { dragging = true; lastX = e.clientX; lastY = e.clientY; }
  if (e.button === 2) { aimingDesktop = true; desktopAim(); }
});
window.addEventListener('mousemove', (e) => {
  setNDC(e);
  if (dragging) {
    yaw -= (e.clientX - lastX) * 0.0045;
    pitch = THREE.MathUtils.clamp(pitch - (e.clientY - lastY) * 0.0045, -Math.PI / 2.1, Math.PI / 2.1);
    lastX = e.clientX; lastY = e.clientY;
    applyLook();
  }
  if (aimingDesktop) desktopAim();
});
window.addEventListener('mouseup', (e) => {
  setNDC(e);
  if (e.button === 0) dragging = false;
  if (e.button === 2 && aimingDesktop) { aimingDesktop = false; desktopAim(); executeTeleport(); }
});
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

function desktopWalk(dt) {
  const speed = (keys.has('ShiftLeft') ? 3.2 : 1.4) * dt * rig.scale.x;
  const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  if (!f && !s) return;
  const delta = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(f * speed)
    .add(new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(s * speed));
  if (dollhouse) rig.position.add(delta); else tryMove(delta);
}

// ---------- VR input (either hand, Wild VR scheme) ----------
// stick forward = aim teleport arc, release = jump · point up + stick forward 1.8 s = fly
// trigger + stick = walk where the controller points · stick left/right = 30° snap turn
// A = roof on/off · B = next viewpoint · grip hold 1 s = dollhouse 1:14 toggle
const controllers = [0, 1].map((i) => {
  const c = renderer.xr.getController(i);
  c.addEventListener('connected', (e) => { c.userData.source = e.data; });
  c.addEventListener('disconnected', () => { c.userData.source = null; });
  c.addEventListener('squeezestart', () => { c.userData.squeezeHeld = true; });
  c.addEventListener('squeezeend', () => { c.userData.squeezeHeld = false; });
  const pointer = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.12), new THREE.MeshBasicMaterial({ color: 0x4ea8de }));
  pointer.rotation.x = -Math.PI / 2; pointer.position.z = -0.06;
  c.add(pointer);
  rig.add(c);
  return c;
});
const vr = { wasAiming: false, flyLatched: false, flyHold: 0, turnCooldown: 0, gripHold: 0,
  prevA: false, prevB: false, prevX: false, prevY: false, vpIndex: 0, src: null };
const tmpQ = new THREE.Quaternion();

function pollXR(dt) {
  let aiming = false, flying = false, pointingUp = false, grip = false;
  let btnA = false, btnB = false, btnX = false, btnY = false;
  const aimO = new THREE.Vector3(), aimD = new THREE.Vector3();
  vr.turnCooldown = Math.max(0, vr.turnCooldown - dt);
  controllers.forEach((ctrl) => {
    const src = ctrl.userData.source, gp = src?.gamepad;
    if (!gp) return;
    const sx = gp.axes.length >= 4 ? gp.axes[2] : (gp.axes[0] || 0);
    const sy = gp.axes.length >= 4 ? gp.axes[3] : (gp.axes[1] || 0);
    const trigger = !!gp.buttons[0]?.pressed;
    if (gp.buttons[1]?.pressed || ctrl.userData.squeezeHeld) { grip = true; vr.src = src; }
    if (src.handedness === 'left') {
      if (gp.buttons[4]?.pressed) { btnX = true; vr.src = src; }
      if (gp.buttons[5]?.pressed) { btnY = true; vr.src = src; }
    } else {
      if (gp.buttons[4]?.pressed) { btnA = true; vr.src = src; }
      if (gp.buttons[5]?.pressed) { btnB = true; vr.src = src; }
    }
    if (Math.abs(sx) > 0.65 && vr.turnCooldown <= 0) { rig.rotation.y -= Math.sign(sx) * Math.PI / 6; vr.turnCooldown = 0.28; }
    const o = new THREE.Vector3(), d = new THREE.Vector3(0, 0, -1);
    ctrl.getWorldPosition(o);
    d.applyQuaternion(ctrl.getWorldQuaternion(tmpQ)).normalize();
    const pitchDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)));
    if (!trigger && sy < -0.45) {
      vr.src = src;
      if (vr.flyLatched) {
        flying = true;
        rig.position.addScaledVector(d, FLY_SPEED * Math.max(0.55, Math.abs(sy)) * dt * rig.scale.x);
        rig.position.y = Math.max(GRADE_M, rig.position.y);
      } else if (pitchDeg >= FLY_PITCH_THRESHOLD_DEG) {
        pointingUp = true;
        vr.flyHold += dt;
        if (vr.flyHold >= FLY_LAUNCH_DELAY_SEC) { vr.flyLatched = true; flying = true; pulseHaptics(src, 0.95, 220); }
      } else {
        vr.flyHold = 0;
        aiming = true; aimO.copy(o); aimD.copy(d);
      }
    } else if (trigger && Math.abs(sy) > 0.2) {
      const step = -sy * dt * rig.scale.x;
      if (vr.flyLatched) {
        flying = true;
        const head = new THREE.Vector3(); camera.getWorldDirection(head);
        rig.position.addScaledVector(head, step * FLY_SPEED);
      } else {
        const walk = new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(step * WALK_SPEED);
        if (dollhouse) rig.position.add(walk); else tryMove(walk);
      }
    }
  });
  if (!pointingUp && !flying) vr.flyHold = 0;
  vr.gripHold = grip ? vr.gripHold + dt : 0;
  if (grip && vr.gripHold - dt < 1.0 && vr.gripHold >= 1.0) { setDollhouse(!dollhouse); pulseHaptics(vr.src, 0.95, 200); }
  if (btnA && !vr.prevA) { roofBtn.click(); pulseHaptics(vr.src, 0.55, 60); }
  if (btnB && !vr.prevB) {
    vr.vpIndex = (vr.vpIndex + 1) % VIEWPOINTS.length;
    setDollhouse(false);
    rig.position.copy(VIEWPOINTS[vr.vpIndex].at);
    pulseHaptics(vr.src, 0.55, 60);
  }
  if (btnX && !vr.prevX && variantList.length > 1) {
    const idx = variantList.findIndex((v) => v.id === activeVariantId);
    const next = variantList[(idx + 1) % variantList.length];
    switchVariant(next.id, false);
    pulseHaptics(vr.src, 0.7, 90);
  }
  if (btnY && !vr.prevY) { ceilBtn.click(); pulseHaptics(vr.src, 0.55, 60); }
  vr.prevA = btnA; vr.prevB = btnB; vr.prevX = btnX; vr.prevY = btnY;
  if (flying || pointingUp) hideArc();
  else if (aiming) updateArc(aimO, aimD);
  else if (vr.wasAiming && !vr.flyLatched) { executeTeleport(); pulseHaptics(vr.src, 0.35, 45); }
  if (!aiming && !flying && !pointingUp) vr.flyLatched = false;
  vr.wasAiming = aiming;
}

// ---------- loop ----------
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (renderer.xr.isPresenting) pollXR(dt);
  else if (mode === 'walk') desktopWalk(dt);
  else orbit.update();
  renderer.render(scene, camera);
});
renderer.xr.addEventListener('sessionstart', () => { camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); });
renderer.xr.addEventListener('sessionend', () => applyLook());
