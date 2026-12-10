import { getProceduralMaps } from './procedural_maps.js?v=3550790577';

export const MATERIAL_SCHEMES = [
  {
    id: 'navy',
    label: 'Classic White & Navy',
    short: 'White & Navy',
    summary: 'Crisp white bevel lap siding · navy standing-seam metal roof · honey white oak',
    swatches: ['#e8e8e4', '#15233d', '#d9b589'],
    overrides: {},
  },
  {
    id: 'limestone',
    label: 'Limestone & Bronze',
    short: 'Limestone & Bronze',
    summary: 'Hand-troweled warm limewash plaster · oil-rubbed bronze metal roof · smoked oak',
    swatches: ['#d2c0a3', '#4a4038', '#b59a82'],
    overrides: {
      siding: { procedural: 'limewash', color: '#d2c0a3', roughness: 0.88, metalness: 0.0 },
      roof_metal: { procedural: 'neutral_metal', keepOriginalNormal: true, keepOriginalRoughness: true, color: '#4a4038', metalness: 0.65, roughness: 0.40 },
      navy: { color: '#4a4037', roughness: 0.42 },
      trim: { color: '#f2ece1', roughness: 0.38 },
      bronze: { color: '#8b724a', metalness: 0.78, roughness: 0.34 },
      concrete: { color: '#d9ceb8' },
      floor_oak: { color: '#b59a82' },
      oak_solid: { color: '#b59a82' },
      drywall: { color: '#f5f1e8' },
      ceiling: { color: '#fbf8f1' },
      sofa_blue: { color: '#5d6853' },
      duvet: { color: '#555e4b' },
      linen: { color: '#e8dfcf' },
      chrome: { color: '#d4ba82', metalness: 0.90, roughness: 0.24 },
      steel: { color: '#7d7469' },
    },
  },
  {
    id: 'sage',
    label: 'Heritage Sage & Zinc',
    short: 'Sage & Zinc',
    summary: 'Muted botanical sage clapboard · weathered galvalume zinc roof · pale oak',
    swatches: ['#93a18d', '#a8b0b5', '#364d3e'],
    overrides: {
      siding: { color: '#93a18d', roughness: 0.62 },
      roof_metal: { procedural: 'neutral_metal', keepOriginalNormal: true, keepOriginalRoughness: true, color: '#a8b0b5', metalness: 0.75, roughness: 0.36 },
      navy: { color: '#364d3e', roughness: 0.38 },
      trim: { color: '#f5f1e8', roughness: 0.35 },
      bronze: { color: '#4c5256', metalness: 0.70, roughness: 0.40 },
      concrete: { color: '#c2cbd2' },
      floor_oak: { color: '#faf0df' },
      oak_solid: { color: '#faf0df' },
      drywall: { color: '#f4f5f0' },
      ceiling: { color: '#fafbf8' },
      sofa_blue: { color: '#425a50' },
      duvet: { color: '#495e56' },
      linen: { color: '#ece6d6' },
      chrome: { color: '#d4d8dc', metalness: 0.88, roughness: 0.26 },
      steel: { color: '#8f959a' },
    },
  },
  {
    id: 'cedar',
    label: 'Natural Cedar & Charcoal',
    short: 'Cedar & Charcoal',
    summary: 'Oiled western red cedar lap siding · matte charcoal metal roof · warm stone trim',
    swatches: ['#b66e3c', '#43484e', '#e2ddd2'],
    overrides: {
      siding: { procedural: 'cedar_lap', color: '#ffffff', roughness: 0.72, metalness: 0.0 },
      roof_metal: { procedural: 'neutral_metal', keepOriginalNormal: true, keepOriginalRoughness: true, color: '#43484e', metalness: 0.45, roughness: 0.52 },
      navy: { color: '#3a3e42', roughness: 0.42 },
      trim: { color: '#e2ddd2', roughness: 0.42 },
      bronze: { color: '#36383b', metalness: 0.72, roughness: 0.44 },
      concrete: { color: '#ceccc6' },
      floor_oak: { color: '#dfad7a' },
      oak_solid: { color: '#dfad7a' },
      drywall: { color: '#f2efe7' },
      ceiling: { color: '#f9f6ef' },
      sofa_blue: { color: '#4f5357' },
      duvet: { color: '#825b43' },
      linen: { color: '#e4dcd0' },
      chrome: { color: '#5c534c', metalness: 0.78, roughness: 0.38 },
      steel: { color: '#595d62' },
    },
  },
  {
    id: 'brick',
    label: 'Colonial Brick & Slate',
    short: 'Brick & Slate',
    summary: 'Hand-molded heritage running-bond brick · cleft slate roof · aged brass',
    swatches: ['#843929', '#384049', '#f6f2e8'],
    overrides: {
      siding: { procedural: 'heritage_brick', color: '#ffffff', roughness: 0.88, metalness: 0.0 },
      roof_metal: { procedural: 'cleft_slate', color: '#ffffff', metalness: 0.05, roughness: 0.78 },
      navy: { color: '#2e3834', roughness: 0.32 },
      trim: { color: '#f6f2e8', roughness: 0.32 },
      bronze: { color: '#a88b52', metalness: 0.84, roughness: 0.30 },
      concrete: { color: '#dfdad0' },
      floor_oak: { color: '#9c7456' },
      oak_solid: { color: '#9c7456' },
      drywall: { color: '#f6f2e8' },
      ceiling: { color: '#fbf9f4' },
      sofa_blue: { color: '#6b3d42' },
      duvet: { color: '#3e4e5e' },
      linen: { color: '#efeae0' },
      chrome: { color: '#dfc584', metalness: 0.92, roughness: 0.18 },
      steel: { color: '#73787e' },
    },
  },
];

function resolveSchemeIndex(idOrIndex) {
  if (typeof idOrIndex === 'number' && Number.isFinite(idOrIndex)) {
    const n = MATERIAL_SCHEMES.length;
    return ((Math.trunc(idOrIndex) % n) + n) % n;
  }
  const s = String(idOrIndex || '').trim().toLowerCase();
  if (/^[1-9]\d*$/.test(s)) return Math.min(MATERIAL_SCHEMES.length - 1, Number(s) - 1);
  const exact = MATERIAL_SCHEMES.findIndex((m) => m.id === s);
  if (exact >= 0) return exact;
  const pref = MATERIAL_SCHEMES.findIndex((m) => m.id.startsWith(s) || m.label.toLowerCase().startsWith(s));
  return pref >= 0 ? pref : 0;
}

export function createSchemeController(THREE) {
  const origByName = new Map();
  const liveByName = new Map();
  const baseEnv = new WeakMap();
  let activeIndex = 0;

  function captureOriginals(root) {
    origByName.clear();
    root.traverse((o) => {
      const m = o.material;
      if (!o.isMesh || !m?.isMeshStandardMaterial || !m.name || origByName.has(m.name)) return;
      origByName.set(m.name, {
        color: m.color.clone(), roughness: m.roughness, metalness: m.metalness,
        map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, envMapIntensity: m.envMapIntensity,
      });
    });
  }

  function indexLiveMaterials(root) {
    liveByName.clear();
    root.traverse((o) => {
      const m = o.material;
      if (!o.isMesh || !m?.isMeshStandardMaterial || !m.name) return;
      if (!liveByName.has(m.name)) liveByName.set(m.name, new Set());
      liveByName.get(m.name).add(m);
      if (!baseEnv.has(m)) baseEnv.set(m, m.envMapIntensity);
    });
  }

  function apply(idOrIndex) {
    activeIndex = resolveSchemeIndex(idOrIndex);
    const scheme = MATERIAL_SCHEMES[activeIndex];
    for (const [name, orig] of origByName) {
      const mats = liveByName.get(name);
      if (!mats) continue;
      const ov = scheme.overrides[name];
      const proc = ov?.procedural ? getProceduralMaps(THREE, ov.procedural) : null;
      for (const m of mats) {
        m.color.copy(orig.color);
        m.roughness = orig.roughness;
        m.metalness = orig.metalness;
        m.map = orig.map;
        m.normalMap = orig.normalMap;
        m.roughnessMap = orig.roughnessMap;
        if (proc) {
          m.map = proc.map;
          if (!ov.keepOriginalNormal && proc.normalMap) m.normalMap = proc.normalMap;
          if (!ov.keepOriginalRoughness && proc.roughnessMap) m.roughnessMap = proc.roughnessMap;
        }
        if (ov?.color) m.color.set(ov.color);
        if (ov?.roughness !== undefined) m.roughness = ov.roughness;
        if (ov?.metalness !== undefined) m.metalness = ov.metalness;
        if (ov?.envMapIntensity !== undefined) m.envMapIntensity = ov.envMapIntensity;
        else if (ov?.metalness !== undefined && m.lightMap) m.envMapIntensity = m.metalness > 0.3 ? 0.6 : 0.10;
        else if (baseEnv.has(m)) m.envMapIntensity = baseEnv.get(m);
        else m.envMapIntensity = orig.envMapIntensity;
        m.needsUpdate = true;
      }
    }
    return scheme;
  }

  return {
    captureOriginals,
    indexLiveMaterials,
    apply,
    cycle(delta = 1) { return apply(activeIndex + delta); },
    current() { return { scheme: MATERIAL_SCHEMES[activeIndex], index: activeIndex }; },
  };
}
