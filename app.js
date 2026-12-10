import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { MATERIAL_SCHEMES, createSchemeController } from './material_schemes.js?v=3550790577';

const ASSET_V = new URL(import.meta.url).searchParams.get('v') || '';
const withV = (url) => (ASSET_V ? `${url}?v=${ASSET_V}` : url);

// Plan coordinates (m, Z-up) map to three.js as (x, z, -y).
const plan = (x, y, z = 0) => new THREE.Vector3(x, z, -y);
const GRADE_M = -0.2032;
const EYE_M = 1.6;                // desktop eye height (VR uses the real head height)
const VIEWPOINTS = [
  { name: 'Porch', at: plan(-1.3, 2.4, 0), yaw: -90 },
  { name: 'Entry', at: plan(1.0, -3.5, 0), yaw: 180 },
  { name: 'West Hallway', at: plan(0.45, -1.2, 0), yaw: 0, pitch: 8 },
  { name: 'Living', at: plan(4.6, -3.8, 0), yaw: -105 },
  { name: 'TV Wall', at: plan(6.2, -3.44, 0), yaw: 90 },
  { name: 'Kitchen', at: plan(8.8, -1.8, 0), yaw: -65 },
  { name: 'Hallway Built-Ins', at: plan(9.35, 0.10, 0), yaw: 28 },
  { name: 'Garage & Breezeway', at: plan(10.6, 17.8, GRADE_M), yaw: -158, pitch: -4 },
  { name: 'Garage Interior', at: plan(15.1, 9.75, -0.0254), yaw: 180, pitch: 5 },
  { name: 'East Patio', at: plan(17.8, -6.2, GRADE_M), yaw: 92, pitch: -4 },
  { name: 'Coat Closet', at: plan(3.05, -4.65, 0), yaw: 28, pitch: -8 },
  { name: 'Master', at: plan(4.2, -9.526, 0), yaw: -90 },
  { name: 'Playroom (basement)', at: plan(2.0, 2.4, -2.7686), yaw: -90 },
  { name: 'Playroom Hoop', at: plan(7.8, 2.46, -2.7686), yaw: 90, pitch: 8 },
  { name: 'Basement Bed', at: plan(8.5, -3.5, -2.7686), yaw: 180 },
  { name: 'Laundry', at: plan(3.35, -2.05, -2.7686), yaw: -142 },
  { name: 'Loft', at: plan(0.25, 2.30, 2.5784), yaw: -58, pitch: -12, eye: 1.05 },
  { name: 'Skylight Closet', at: plan(3.20, -3.15, 0), yaw: 22, pitch: -14 },
  { name: 'Window Wells', at: plan(-1.2, -7.4, GRADE_M), yaw: -82, pitch: -32 },
  { name: 'Yard', at: plan(-9.0, 2.0, GRADE_M), yaw: -90 },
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

new RGBELoader().load(withV('./assets/sky.hdr'), (hdr) => {   // CC0 Poly Haven sky: background + image-based lighting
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

let groups = { roof: [], ceiling: [], walkable: [ground], solid: [], furniture: [], items: [] };
const COLLIDERS = new Set(['IfcFurniture', 'IfcSanitaryTerminal', 'IfcLightFixture', 'IfcRailing']);
const edgeMat = new THREE.LineBasicMaterial({ color: 0x1f2933, transparent: true, opacity: 0.45 });
const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const wantMassing = new URLSearchParams(location.search).get('style') === 'massing';
const schemes = createSchemeController(THREE);

function elemInfo(o) {          // IFC/detail class + id + top-most semantic ancestor named "Class|Id|..."
  let info = { cls: '', id: '', node: null };
  for (let n = o; n; n = n.parent) {
    if (n.name && n.name.includes('|')) {
      const parts = n.name.split('|');
      info = { cls: parts[0], id: parts[1] || '', node: n };
    }
  }
  return info;
}
function clsOf(o) { return elemInfo(o).cls; }

const FLOOR_RANK = { basement: 0, main: 1, attic: 2 };
const MAX_RANK = { basement: 0, main: 1, loft: 2, all: 2 };
let activeFloor = 'all';

function applyVisibility() {
  const maxRank = MAX_RANK[activeFloor] ?? 2;
  const showRoof = activeFloor === 'all' && roofBtn.classList.contains('active');
  const showCeil = activeFloor === 'all' && ceilBtn.classList.contains('active');
  const showFurn = furnBtn.classList.contains('active');
  for (const it of groups.items) {
    if (it.kind === 'roof') it.obj.visible = showRoof;
    else if (it.kind === 'ceiling') it.obj.visible = showCeil;
    else if (it.kind === 'furniture') it.obj.visible = showFurn && FLOOR_RANK[it.floor] <= maxRank;
    else it.obj.visible = FLOOR_RANK[it.floor] <= maxRank;
  }
}

function buildGroups(root, realistic) {
  root.updateMatrixWorld(true);
  const g = { roof: [], ceiling: [], walkable: [ground], solid: [], furniture: [], items: [] };
  const boxCache = new Map();
  let hasGround = false;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const { cls, id, node } = elemInfo(o);
    o.castShadow = !o.material.transparent;
    o.receiveShadow = true;
    if (!realistic) o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 25), edgeMat));
    if (realistic && COLLIDERS.has(cls)) o.visible = false;     // invisible stand-ins keep collisions honest
    if (cls === 'Ground') { g.walkable.push(o); hasGround = true; }
    if (cls === 'IfcSlab' || cls === 'IfcStairFlight' || cls === 'IfcRoof' || cls.startsWith('Detail-ladder-')) g.walkable.push(o);
    if (cls === 'IfcWall' || cls === 'IfcWindow' || cls === 'IfcRailing' || cls === 'IfcColumn' || cls === 'IfcBeam') g.solid.push(o);
    if (cls === 'IfcFurniture' || cls === 'IfcSanitaryTerminal' || cls === 'IfcBuildingElementProxy') g.solid.push(o);

    if ((realistic && COLLIDERS.has(cls)) || cls === 'Ground') return;

    let kind = 'arch', floor = 'main';
    if (cls === 'Detail-roof' || cls === 'IfcRoof' || `${o.name} ${o.parent?.name || ''}`.includes('FASCIA')) {
      kind = 'roof'; floor = 'attic'; g.roof.push(o);
    } else if (cls === 'IfcCovering') {
      kind = 'ceiling'; floor = 'main'; g.ceiling.push(o);
    } else if (cls === 'Detail-basement' || cls === 'Detail-ladder-basement') {
      floor = 'basement';
    } else if (cls === 'Detail-main' || cls === 'Detail-ladder-main') {
      floor = 'main';
    } else if (cls === 'Detail-attic' || cls === 'Detail-ladder-attic') {
      floor = 'attic';
    } else {
      const isFurn = /^Ifc(Furniture|Sanitary|Light)/.test(cls) && (cls.endsWith('Decor') || !realistic);
      if (isFurn) { kind = 'furniture'; g.furniture.push(o); }
      if (cls === 'IfcSlab') floor = id === 'F-base2' ? 'basement' : ((id === 'F-loft' || id === 'F-garage-loft') ? 'attic' : 'main');
      else if (cls === 'IfcStairFlight' || cls === 'IfcBuildingElementProxy') floor = 'basement';
      else if (cls === 'IfcLightDecor') floor = 'main';
      else {
        const key = node || o;
        let box = boxCache.get(key);
        if (!box) { box = new THREE.Box3().setFromObject(key); boxCache.set(key, box); }
        floor = box.max.y <= 0.1 ? 'basement' : (box.min.y >= 2.5 ? 'attic' : 'main');
      }
    }
    g.items.push({ obj: o, kind, floor });
  });
  return { groups: g, hasGround };
}

const fail = (err) => { status.textContent = `Model failed to load: ${err.message || err}`; };

// Baked Cycles lighting (sun + sky + bounce) lives in one atlas on UV2. Stored as (L / 4) ^ (1/2.2) in sRGB.
// MeshStandardMaterial divides lightMap by PI internally, so scale by PI to match physical irradiance.
const LIGHTMAP_SCALE = 3.2 * Math.PI;
const BUILD_OPTIONS = [
  {
    id: 'house_only',
    short: 'House Only',
    label: '35806 House Only (Finished Basement)',
    summary: 'Finished 8\'-0" basement · main + loft + East patio (no garage)',
    glbReal: withV('./assets/house_real_house_only.glb'),
    glbMassing: withV('./assets/house_house_only.glb'),
    lightmap: withV('./assets/lightmap_house_only.jpg'),
  },
  {
    id: 'garage_ready_carport',
    short: 'Garage-Ready Carport',
    label: '35806 Garage-Ready Carport (Finished Basement)',
    summary: 'Finished 8\'-0" basement · open 24\'×24\' LVL carport + attic deck · zero-demo door-ready',
    glbReal: withV('./assets/house_real_garage_ready_carport.glb'),
    glbMassing: withV('./assets/house_garage_ready_carport.glb'),
    lightmap: withV('./assets/lightmap_garage_ready_carport.jpg'),
  },
  {
    id: 'hybrid_slab',
    short: 'Full 2-Door Garage',
    label: '35806 Full 2-Door Garage (Finished Basement)',
    summary: 'Finished 8\'-0" basement · 24\'×24\' drive-through 2-door garage + loft',
    glbReal: withV('./assets/house_real_hybrid_slab.glb'),
    glbMassing: withV('./assets/house_hybrid_slab.glb'),
    lightmap: withV('./assets/lightmap_hybrid_slab.jpg'),
  },
];

let currentRoot = null;
let currentVariant = BUILD_OPTIONS[2];
let loadToken = 0;

function applyLightmap(root, lightmapUrl, variantLabel, token) {
  new THREE.TextureLoader().load(lightmapUrl, (lm) => {
    if (token !== loadToken) { lm.dispose(); return; }
    lm.colorSpace = THREE.SRGBColorSpace;
    lm.channel = 1;
    lm.flipY = false;
    const bakedCache = new Map();
    const otherCache = new Map();
    const neutralLm = new THREE.DataTexture(new Uint8Array([255, 250, 244, 255]), 1, 1);
    neutralLm.colorSpace = THREE.SRGBColorSpace;
    neutralLm.channel = 0;
    neutralLm.needsUpdate = true;
    const savedId = schemes.current().scheme.id;
    if (savedId !== 'navy') schemes.apply('navy');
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
        const key = (cls === 'Ground' ? 'G:' : 'I:') + m.uuid;
        if (!otherCache.has(key)) {
          const mat = m.clone();
          if (cls === 'Ground') {
            mat.envMapIntensity = 0.55;
          } else {
            mat.envMapIntensity = mat.metalness > 0.3 ? 0.55 : 0.04;
            if (o.geometry.attributes.uv) {
              mat.lightMap = neutralLm;
              mat.lightMapIntensity = 1.45;
            }
          }
          mat.needsUpdate = true;
          otherCache.set(key, mat);
        }
        o.material = otherCache.get(key);
      }
    });
    schemes.indexLiveMaterials(root);
    schemes.apply(savedId);
    hemi.color.setHex(0xfff8ee);
    hemi.groundColor.setHex(0xc4b59d);
    hemi.intensity = 0.35;
    ambient.intensity = 0.05;
    sun.intensity = 2.2;
    if (!dollhouse) status.textContent = `${variantLabel} · baked lighting · 1:1 scale${ASSET_V ? ` · ${ASSET_V}` : ''}`;
  }, undefined, () => {});                          // no atlas published: keep real-time lighting
}

function disposeModel(root) {
  if (!root) return;
  scene.remove(root);
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => { if (m && typeof m.dispose === 'function') m.dispose(); });
  });
}

function onModelLoaded(gltf, realistic, opt, token, isInitial) {
  if (token !== loadToken) return;
  disposeModel(currentRoot);
  const root = gltf.scene;
  currentRoot = root;
  const { groups: g, hasGround } = buildGroups(root, realistic);
  scene.add(root);
  groups = g;
  ground.visible = !hasGround;
  applyVisibility();
  schemes.captureOriginals(root);
  schemes.indexLiveMaterials(root);
  const q = new URLSearchParams(location.search);
  const desiredScheme = isInitial ? (q.get('scheme') || 'navy') : schemes.current().scheme.id;
  setScheme(desiredScheme, false);
  if (realistic) applyLightmap(root, opt.lightmap, opt.short, token);
  if (!isInitial) {
    if (!dollhouse && !realistic) status.textContent = `${opt.label} · 1:1 scale`;
    return;
  }
  const fl = q.get('floor');
  if (q.get('roof') === '0' && roofBtn.classList.contains('active')) roofBtn.click();
  if (q.get('mode') === 'orbit') {
    setMode('orbit');
    if (fl && Object.hasOwn(MAX_RANK, fl)) setFloor(fl);
    return;
  }
  if (q.get('dollhouse') === '1') {
    setDollhouse(true);
    if (fl && Object.hasOwn(MAX_RANK, fl)) setFloor(fl);
    return;
  }
  goTo(VIEWPOINTS.find((v) => v.name.toLowerCase().startsWith((q.get('vp') || '').toLowerCase())) || VIEWPOINTS[0]);
  if (fl && Object.hasOwn(MAX_RANK, fl)) setFloor(fl);
}

// ---------- navigation helpers ----------
const ray = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
let yaw = 0, pitch = 0, eyeHeight = EYE_M;

function goTo(vp) {
  setDollhouse(false);
  if ((vp.at.y > 2.0 && (activeFloor === 'basement' || activeFloor === 'main')) ||
      (vp.at.y >= -0.5 && activeFloor === 'basement')) {
    setFloor('all');
  }
  rig.position.copy(vp.at);
  yaw = THREE.MathUtils.degToRad(vp.yaw);
  pitch = THREE.MathUtils.degToRad(vp.pitch || 0);
  eyeHeight = vp.eye ?? EYE_M;
  applyLook();
  status.textContent = `Viewpoint: ${vp.name}`;
}

function applyLook() {
  rig.rotation.set(0, yaw, 0);
  if (!renderer.xr.isPresenting) {
    camera.position.set(0, eyeHeight, 0);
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

function findFlightLanding(prevY, nextY, feetX, feetZ) {
  if (nextY >= prevY - 1e-4) return null;
  const walkables = groups.walkable.filter((o) => o.visible);
  ray.set(new THREE.Vector3(feetX, prevY + 0.05, feetZ), DOWN);
  ray.far = (prevY - nextY) + 0.10;
  const hit = ray.intersectObjects(walkables, false).find(
    (h) => upFacing(h, 0.5) && h.point.y <= prevY + 0.05 && h.point.y >= nextY - 0.05
  );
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

const schemeRow = document.getElementById('schemes');
const schemeDesc = document.getElementById('scheme-desc');
const schemeBtns = new Map();
MATERIAL_SCHEMES.forEach((s) => {
  const b = document.createElement('button');
  b.title = s.label;
  const dots = s.swatches.slice(0, 2).map((c) => `<span class="swatch-dot" style="background:${c}"></span>`).join('');
  b.innerHTML = `<span class="swatch">${dots}</span>${s.short}`;
  b.onclick = () => setScheme(s.id);
  schemeRow.appendChild(b);
  schemeBtns.set(s.id, b);
});
function setScheme(idOrIndex, announce = true) {
  const active = schemes.apply(idOrIndex);
  schemeBtns.forEach((btn, id) => btn.classList.toggle('active', id === active.id));
  if (schemeDesc) schemeDesc.textContent = active.summary;
  if (announce) status.textContent = `Materials: ${active.label}`;
}
document.getElementById('btn-scheme-prev').onclick = () => setScheme(schemes.cycle(-1).id);
document.getElementById('btn-scheme-next').onclick = () => setScheme(schemes.cycle(1).id);
setScheme('navy', false);
function toggleBtn(id, fn) {
  const b = document.getElementById(id);
  b.onclick = () => { b.classList.toggle('active'); fn(b.classList.contains('active')); };
  return b;
}
function setFloor(f) {
  activeFloor = f;
  document.getElementById('btn-fl-all').classList.toggle('active', f === 'all');
  document.getElementById('btn-fl-loft').classList.toggle('active', f === 'loft');
  document.getElementById('btn-fl-main').classList.toggle('active', f === 'main');
  document.getElementById('btn-fl-base').classList.toggle('active', f === 'basement');
  applyVisibility();
  if (mode === 'orbit') {
    orbit.target.y = f === 'basement' ? -1.5 : f === 'main' ? 1.0 : f === 'loft' ? 2.8 : 0;
    orbit.update();
  }
  const labels = { all: 'All floors', loft: 'Loft cutaway', main: 'Main floor cutaway', basement: 'Basement cutaway' };
  status.textContent = `View: ${labels[f] || f}`;
}
document.getElementById('btn-fl-all').onclick = () => setFloor('all');
document.getElementById('btn-fl-loft').onclick = () => setFloor('loft');
document.getElementById('btn-fl-main').onclick = () => setFloor('main');
document.getElementById('btn-fl-base').onclick = () => setFloor('basement');

const roofBtn = toggleBtn('btn-roof', (on) => { if (on && activeFloor !== 'all') setFloor('all'); else applyVisibility(); });
const ceilBtn = toggleBtn('btn-ceiling', (on) => { if (on && activeFloor !== 'all') setFloor('all'); else applyVisibility(); });
const furnBtn = toggleBtn('btn-furniture', () => applyVisibility());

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

const variantRow = document.getElementById('variants');
const variantDesc = document.getElementById('variant-desc');
const hudTitle = document.getElementById('hud-title');
const variantBtns = new Map();
BUILD_OPTIONS.forEach((opt) => {
  const b = document.createElement('button');
  b.title = opt.label;
  b.textContent = opt.short;
  b.onclick = () => loadVariant(opt.id, false);
  variantRow.appendChild(b);
  variantBtns.set(opt.id, b);
});

function loadVariant(variantId, isInitial = false) {
  const opt = BUILD_OPTIONS.find((o) => o.id === variantId) || BUILD_OPTIONS[2];
  currentVariant = opt;
  variantBtns.forEach((btn, id) => btn.classList.toggle('active', id === opt.id));
  if (variantDesc) variantDesc.textContent = opt.summary;
  if (hudTitle) hudTitle.textContent = `House Studio · ${opt.short}`;
  const token = ++loadToken;
  const primaryUrl = wantMassing ? opt.glbMassing : opt.glbReal;
  const fallbackUrl = opt.glbMassing;
  status.textContent = `Loading ${opt.short}…`;
  loader.load(primaryUrl, (g) => onModelLoaded(g, !wantMassing, opt, token, isInitial),
    (e) => { if (e.total && token === loadToken) status.textContent = `Loading ${opt.short}… ${Math.round(100 * e.loaded / e.total)}%`; },
    (err) => {
      if (token !== loadToken) return;
      console.error('Model load error:', primaryUrl, err);
      if (!wantMassing) loader.load(fallbackUrl, (g) => onModelLoaded(g, false, opt, token, isInitial), undefined, fail);
      else fail(err || new Error(`Failed to load ${primaryUrl}`));
    });
}

const initialVariant = new URLSearchParams(location.search).get('variant') || 'hybrid_slab';
loadVariant(initialVariant, true);


// ---------- Wild VR-style navigation (shared tuning) ----------
const TELEPORT_SPEED = 11.5, GRAVITY = 9.8, ARC_POINTS = 60;
const FLY_LAUNCH_DELAY_SEC = 3.5, FLY_PITCH_THRESHOLD_DEG = 68.0, FLY_SPEED = 6.2;
const WALK_SPEED = 3.0, DOLLHOUSE_SCALE = 14.0;
let dollhouse = false;
let layersBeforeDollhouse = null;

function setDollhouse(on) {
  if (on === dollhouse) return;
  dollhouse = on;
  if (on) { vr.flyLatched = false; vr.flyHold = 0; }
  document.getElementById('btn-dollhouse')?.classList.toggle('active', on);
  rig.scale.setScalar(on ? DOLLHOUSE_SCALE : 1);
  if (on) {                                   // giant standing south of the house, facing north
    layersBeforeDollhouse = {
      roof: roofBtn.classList.contains('active'),
      ceiling: ceilBtn.classList.contains('active'),
    };
    roofBtn.classList.remove('active');
    ceilBtn.classList.remove('active');
    applyVisibility();
    rig.position.copy(plan(5, -32, GRADE_M));
    yaw = 0; pitch = -0.35;
    applyLook();
    status.textContent = 'Dollhouse 1:14 — teleport anywhere to return to 1:1';
  } else if (layersBeforeDollhouse !== null) {
    roofBtn.classList.toggle('active', layersBeforeDollhouse.roof);
    ceilBtn.classList.toggle('active', layersBeforeDollhouse.ceiling);
    layersBeforeDollhouse = null;
    applyVisibility();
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

function findElevatedTarget(origin, nDir, blockers) {
  const walkables = groups.walkable.filter((o) => o.visible);
  const solids = [...new Set([...groups.solid.filter((o) => o.visible), ...groups.roof.filter((o) => o.visible)])];
  ray.set(origin, nDir);
  ray.far = 18;
  const straightHit = ray.intersectObjects(blockers, false)[0];
  const horiz = new THREE.Vector3(nDir.x, 0, nDir.z);
  const hasHoriz = horiz.lengthSq() > 1e-4;
  if (hasHoriz) horiz.normalize();

  const probes = [];
  if (straightHit && straightHit.point.y > origin.y + 0.25) {
    probes.push(straightHit.point.clone());
    if (hasHoriz) {
      probes.push(straightHit.point.clone().addScaledVector(horiz, 0.45));
      probes.push(straightHit.point.clone().addScaledVector(horiz, 0.85));
    }
  }
  const maxD = straightHit ? Math.min(14, straightHit.distance + 0.2) : 14;
  for (let d = 1.6; d <= maxD; d += 0.9) {
    const pt = origin.clone().addScaledVector(nDir, d);
    if (pt.y > origin.y + 0.35) probes.push(pt);
  }

  for (const p of probes) {
    ray.set(new THREE.Vector3(p.x, p.y + 1.4, p.z), DOWN);
    ray.far = 3.4;
    const wh = ray.intersectObjects(walkables, false).find((h) => upFacing(h, 0.55) && h.point.y > origin.y + 0.35 && h.point.y <= p.y + 0.95);
    if (!wh) continue;
    ray.set(new THREE.Vector3(wh.point.x, wh.point.y + 0.10, wh.point.z), new THREE.Vector3(0, 1, 0));
    ray.far = 0.65;
    if (!ray.intersectObjects(solids, false).length) return wh.point.clone();
  }
  return null;
}

function updateArc(origin, dir) {
  const nDir = dir.clone().normalize();
  const upBoost = nDir.y > 0.15 ? 1.0 + nDir.y * 0.48 : 1.0;
  const speed = TELEPORT_SPEED * upBoost * (dollhouse ? 2.85 : 1.0);
  const totalT = dollhouse ? 3.2 : (nDir.y > 0.15 ? 2.9 : 1.85);
  const v = nDir.clone().multiplyScalar(speed);
  const pts = [origin.clone()];
  const blockers = [...new Set([
    ...groups.walkable.filter((o) => o.visible),
    ...groups.solid.filter((o) => o.visible),
    ...groups.roof.filter((o) => o.visible),
  ])];
  target = null;
  for (let i = 1; i < ARC_POINTS && !target; i++) {
    const t = (totalT * i) / (ARC_POINTS - 1);
    const p = new THREE.Vector3(origin.x + v.x * t, origin.y + v.y * t - 0.5 * GRAVITY * t * t, origin.z + v.z * t);
    const prev = pts[pts.length - 1];
    const seg = p.clone().sub(prev);
    ray.set(prev, seg.clone().normalize()); ray.far = seg.length();
    const hit = ray.intersectObjects(blockers, false)[0];
    if (hit) {
      if (groups.walkable.includes(hit.object) && upFacing(hit, 0.55)) target = hit.point.clone();
      pts.push(hit.point);
      break;
    }
    pts.push(p);
  }
  if (!dollhouse && nDir.y > 0.12 && (!target || target.y <= origin.y + 0.35)) {
    const elev = findElevatedTarget(origin, nDir, blockers);
    if (elev) {
      target = elev;
      pts.length = 0;
      const apexY = Math.max(origin.y, elev.y) + 0.95;
      for (let i = 0; i < 24; i++) {
        const u = i / 23;
        const p = origin.clone().lerp(elev, u);
        p.y = THREE.MathUtils.lerp(origin.y, elev.y, u) + 4 * (apexY - 0.5 * (origin.y + elev.y)) * u * (1 - u);
        pts.push(p);
      }
    }
  }
  arcGeom.setFromPoints(pts);
  arcLine.visible = true;
  marker.visible = !!target;
  if (target) marker.position.copy(target).add(new THREE.Vector3(0, 0.03, 0));
}

function executeTeleport() {
  if (target) {
    setDollhouse(false);
    rig.position.copy(target);
    const p = rig.position;
    const inLoft = p.x < 1.25 && -p.z > 0.45 && -p.z < 4.45 && p.y > 2.2 && p.y < 3.4;
    eyeHeight = inLoft ? 1.05 : EYE_M;
    applyLook();
  }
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
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.code === 'KeyC') setScheme(schemes.cycle(e.shiftKey ? -1 : 1).id);
    else if (e.code === 'KeyV') {
      const idx = BUILD_OPTIONS.findIndex((o) => o.id === currentVariant.id);
      const next = BUILD_OPTIONS[(idx + (e.shiftKey ? BUILD_OPTIONS.length - 1 : 1)) % BUILD_OPTIONS.length];
      loadVariant(next.id, false);
    }
    else if (e.code === 'BracketRight') setScheme(schemes.cycle(1).id);
    else if (e.code === 'BracketLeft') setScheme(schemes.cycle(-1).id);
    else if (/^Digit[1-5]$/.test(e.code)) setScheme(Number(e.code.slice(-1)) - 1);
  }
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
  const prevY = rig.position.y;
  let aiming = false, flying = vr.flyLatched, pointingUp = false, grip = false;
  let btnA = false, btnB = false, btnX = false, btnY = false;
  const aimO = new THREE.Vector3(), aimD = new THREE.Vector3();
  vr.turnCooldown = Math.max(0, vr.turnCooldown - dt);
  controllers.forEach((ctrl) => {
    const src = ctrl.userData.source, gp = src?.gamepad;
    if (!gp) return;
    const sx = gp.axes.length >= 4 ? gp.axes[2] : (gp.axes[0] || 0);
    const sy = gp.axes.length >= 4 ? gp.axes[3] : (gp.axes[1] || 0);
    const trigger = !!gp.buttons[0]?.pressed;
    const isLeft = src.handedness === 'left';
    if (gp.buttons[1]?.pressed || ctrl.userData.squeezeHeld) { grip = true; vr.src = src; }
    if (isLeft) {
      if (gp.buttons[4]?.pressed) { btnX = true; vr.src = src; }
      if (gp.buttons[5]?.pressed) { btnY = true; vr.src = src; }
    } else {
      if (gp.buttons[4]?.pressed) { btnA = true; vr.src = src; }
      if (gp.buttons[5]?.pressed) { btnB = true; vr.src = src; }
    }
    if ((!vr.flyLatched || !isLeft) && Math.abs(sx) > 0.65 && vr.turnCooldown <= 0) { rig.rotation.y -= Math.sign(sx) * Math.PI / 6; vr.turnCooldown = 0.28; }
    const o = new THREE.Vector3(), d = new THREE.Vector3(0, 0, -1);
    ctrl.getWorldPosition(o);
    const q = ctrl.getWorldQuaternion(tmpQ);
    d.applyQuaternion(q).normalize();
    const pitchDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)));
    if (vr.flyLatched) {
      flying = true;
      vr.src = src;
      const spd = FLY_SPEED * dt * rig.scale.x;
      if (trigger) {
        const head = new THREE.Vector3(); camera.getWorldDirection(head);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
        if (Math.abs(sy) > 0.15) rig.position.addScaledVector(head, -sy * spd);
        if (isLeft && Math.abs(sx) > 0.15) rig.position.addScaledVector(right, sx * spd);
      } else {
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
        if (Math.abs(sy) > 0.15) rig.position.addScaledVector(d, -sy * spd);
        if (isLeft && Math.abs(sx) > 0.15) rig.position.addScaledVector(right, sx * spd);
      }
    } else if (!trigger && sy < -0.45) {
      vr.src = src;
      aiming = true; aimO.copy(o); aimD.copy(d);
      if (pitchDeg >= FLY_PITCH_THRESHOLD_DEG) {
        pointingUp = true;
        vr.flyHold += dt;
        if (vr.flyHold >= FLY_LAUNCH_DELAY_SEC) { vr.flyLatched = true; aiming = false; flying = true; pulseHaptics(src, 0.95, 220); }
      } else {
        vr.flyHold = 0;
      }
    } else if (trigger && Math.abs(sy) > 0.2) {
      const step = -sy * dt * rig.scale.x;
      const walk = new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(step * WALK_SPEED);
      if (dollhouse) rig.position.add(walk); else tryMove(walk);
    }
  });
  if (vr.flyLatched && rig.position.y < prevY) {
    rig.updateMatrixWorld();
    const headW = new THREE.Vector3(); camera.getWorldPosition(headW);
    const landY = findFlightLanding(prevY, rig.position.y, headW.x, headW.z);
    if (landY !== null) {
      rig.position.y = landY;
      vr.flyLatched = false;
      vr.flyHold = 0;
      pulseHaptics(vr.src, 0.45, 70);
    } else if (rig.position.y < -3.5) {
      rig.position.y = -3.5;
    }
  }
  if (!pointingUp && !flying) vr.flyHold = 0;
  vr.gripHold = grip ? vr.gripHold + dt : 0;
  if (grip && vr.gripHold - dt < 1.0 && vr.gripHold >= 1.0) { setDollhouse(!dollhouse); pulseHaptics(vr.src, 0.95, 200); }
  if (btnA && !vr.prevA) {
    const want = !(roofBtn.classList.contains('active') || ceilBtn.classList.contains('active'));
    roofBtn.classList.toggle('active', want);
    ceilBtn.classList.toggle('active', want);
    applyVisibility();
    pulseHaptics(vr.src, 0.55, 60);
  }
  if (btnB && !vr.prevB) {
    vr.vpIndex = (vr.vpIndex + 1) % VIEWPOINTS.length;
    setDollhouse(false);
    vr.flyLatched = false; vr.flyHold = 0;
    rig.position.copy(VIEWPOINTS[vr.vpIndex].at);
    pulseHaptics(vr.src, 0.55, 60);
  }
  if (btnX && !vr.prevX) { setScheme(schemes.cycle(1).id); pulseHaptics(vr.src, 0.55, 60); }
  if (btnY && !vr.prevY) { ceilBtn.click(); pulseHaptics(vr.src, 0.55, 60); }
  vr.prevA = btnA; vr.prevB = btnB; vr.prevX = btnX; vr.prevY = btnY;
  if (flying) hideArc();
  else if (aiming) updateArc(aimO, aimD);
  else if (vr.wasAiming && !vr.flyLatched) { executeTeleport(); pulseHaptics(vr.src, 0.35, 45); }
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
