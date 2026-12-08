// Deterministic tileable CanvasTexture PBR map generators for runtime material schemes.
const cache = new Map();

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(cells, seed) {
  const rng = mulberry32(seed);
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (u, v) => {
    const x = ((u % 1) + 1) % 1 * cells, y = ((v % 1) + 1) % 1 * cells;
    const ix = Math.floor(x) % cells, iy = Math.floor(y) % cells;
    const fx = x - Math.floor(x), fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const ix1 = (ix + 1) % cells, iy1 = (iy + 1) % cells;
    const a = g[iy * cells + ix] * (1 - sx) + g[iy * cells + ix1] * sx;
    const b = g[iy1 * cells + ix] * (1 - sx) + g[iy1 * cells + ix1] * sx;
    return a * (1 - sy) + b * sy;
  };
}

function wrapTex(THREE, canvas, isColor) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildMaps(THREE, size, fn, strength = 2.0) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cDiff = mk(), cRgh = mk(), cNrm = mk();
  const ctxD = cDiff.getContext('2d'), ctxR = cRgh.getContext('2d'), ctxN = cNrm.getContext('2d');
  const dImg = ctxD.createImageData(size, size), rImg = ctxR.createImageData(size, size), nImg = ctxN.createImageData(size, size);
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (size - 1 - y) / size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x, k = i * 4;
      const [r, g, b, rough, h] = fn(x / size, v);
      dImg.data[k] = Math.max(0, Math.min(255, r * 255));
      dImg.data[k + 1] = Math.max(0, Math.min(255, g * 255));
      dImg.data[k + 2] = Math.max(0, Math.min(255, b * 255));
      dImg.data[k + 3] = 255;
      const rv = Math.max(0, Math.min(255, rough * 255));
      rImg.data[k] = rImg.data[k + 1] = rImg.data[k + 2] = rv;
      rImg.data[k + 3] = 255;
      hgt[i] = h;
    }
  }
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size, k = (y * size + x) * 4;
      const nx = (hgt[y * size + xm] - hgt[y * size + xp]) * strength;
      const ny = (hgt[yp * size + x] - hgt[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      nImg.data[k] = (nx * inv * 0.5 + 0.5) * 255;
      nImg.data[k + 1] = (ny * inv * 0.5 + 0.5) * 255;
      nImg.data[k + 2] = (inv * 0.5 + 0.5) * 255;
      nImg.data[k + 3] = 255;
    }
  }
  ctxD.putImageData(dImg, 0, 0); ctxR.putImageData(rImg, 0, 0); ctxN.putImageData(nImg, 0, 0);
  return { map: wrapTex(THREE, cDiff, true), roughnessMap: wrapTex(THREE, cRgh, false), normalMap: wrapTex(THREE, cNrm, false) };
}

function makeNeutralMetal(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const ctx = c.getContext('2d'), img = ctx.createImageData(256, 256);
  const n1 = makeNoise(12, 101), n2 = makeNoise(48, 102);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const v = (0.93 + 0.05 * n1(x / 256, y / 256) + 0.02 * n2(x / 256, y / 256)) * 255;
      const k = (y * 256 + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: wrapTex(THREE, c, true) };
}

function makeLimewash(THREE) {
  const nA = makeNoise(4, 21), nB = makeNoise(14, 22), nC = makeNoise(48, 23);
  return buildMaps(THREE, 512, (u, v) => {
    const wash = nA(u, v) * 0.52 + nB(u, v) * 0.33 + nC(u, v) * 0.15;
    const tone = 0.89 + 0.10 * wash;
    return [tone * 0.99, tone * 0.97, tone * 0.93, 0.82 + 0.14 * (1 - wash), wash * 0.14];
  }, 1.4);
}

function makeCedarLap(THREE) {
  const nGrain = makeNoise(64, 31), nBroad = makeNoise(8, 32);
  return buildMaps(THREE, 512, (u, v) => {
    const cols = 2, rows = 8;
    const c = Math.floor(v * rows), f = (v * rows) % 1;
    const cu = (u * cols + (c % 2) * 0.5) % cols;
    const cIdx = Math.floor(cu), cv = cu % 1;
    const butt = Math.min(cv, 1 - cv) < 0.008 ? 1 : 0;
    const grain = nGrain(u + c * 0.19, v * 4) * 0.65 + nBroad(u, v * 2) * 0.35;
    const bVar = Math.abs(Math.sin((cIdx + 1) * 17.3 + (c + 1) * 53.1) * 43758.5) % 1;
    const lip = Math.max(0, (0.08 - f) / 0.08);
    const shade = (0.86 + 0.18 * bVar - 0.14 * grain) * (1 - 0.35 * lip) * (1 - 0.35 * butt);
    const h = (1 - f) * 0.85 - lip * 0.65 - butt * 0.35 + grain * 0.05;
    return [0.71 * shade, 0.43 * shade, 0.23 * shade, 0.65 + 0.18 * grain, h];
  }, 3.6);
}

function makeHeritageBrick(THREE) {
  const nFine = makeNoise(64, 41), nVar = makeNoise(24, 42);
  return buildMaps(THREE, 512, (u, v) => {
    const cols = 6, rows = 18;
    const rIdx = Math.floor(v * rows), rv = (v * rows) % 1;
    const cu = (u * cols + (rIdx % 2) * 0.5) % cols;
    const cIdx = Math.floor(cu), cv = cu % 1;
    const isMortar = rv < 0.13 || rv > 0.94 || cv < 0.045 || cv > 0.955;
    const grit = nFine(u, v) * 0.6 + nVar(u, v) * 0.4;
    if (isMortar) {
      const m = 0.74 + 0.08 * grit;
      return [m * 0.98, m * 0.95, m * 0.89, 0.92, 0.05 + 0.04 * grit];
    }
    const id = Math.abs(Math.sin((cIdx + 1) * 12.9898 + (rIdx + 1) * 78.233) * 43758.5453) % 1;
    const tint = id < 0.16 ? [0.37, 0.16, 0.12] : id < 0.52 ? [0.55, 0.24, 0.16] : [0.47, 0.20, 0.14];
    const mod = 0.84 + 0.24 * grit;
    return [tint[0] * mod, tint[1] * mod, tint[2] * mod, 0.86 + 0.10 * grit, 0.65 + 0.18 * grit];
  }, 3.8);
}

function makeCleftSlate(THREE) {
  const nFine = makeNoise(48, 51), nCleft = makeNoise(16, 52);
  return buildMaps(THREE, 512, (u, v) => {
    const cols = 4, rows = 5;
    const rIdx = Math.floor(v * rows), rv = (v * rows) % 1;
    const cu = (u * cols + (rIdx % 2) * 0.5) % cols;
    const cIdx = Math.floor(cu), cv = cu % 1;
    const seamX = Math.min(cv, 1 - cv) < 0.018;
    const lip = Math.max(0, (0.09 - rv) / 0.09);
    const id = Math.abs(Math.sin((cIdx + 1) * 19.13 + (rIdx + 1) * 41.7) * 9143.2) % 1;
    const stone = nCleft(u + id, v * 2) * 0.65 + nFine(u, v) * 0.35;
    const base = (0.20 + 0.08 * id + 0.05 * stone) * (1 - 0.42 * lip) * (seamX ? 0.58 : 1.0);
    const h = (1 - rv) * 0.45 - lip * 0.55 - (seamX ? 0.45 : 0) + stone * 0.14;
    return [base * 0.88, base * 0.94, base * 1.05, 0.72 + 0.14 * stone, h];
  }, 3.4);
}

const BUILDERS = {
  neutral_metal: makeNeutralMetal,
  limewash: makeLimewash,
  cedar_lap: makeCedarLap,
  heritage_brick: makeHeritageBrick,
  cleft_slate: makeCleftSlate,
};

export function getProceduralMaps(THREE, preset) {
  if (!cache.has(preset)) cache.set(preset, BUILDERS[preset](THREE));
  return cache.get(preset);
}
