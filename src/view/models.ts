import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** One material for everything: the colours live in the shapes. */
export const paint = lit(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));

/** Where the squad and fires can see: x, z, radius. Shared by every material passed through `lit`. */
export const sight = { spots: { value: Array.from({ length: 16 }, () => new THREE.Vector3(0, 0, 0)) }, dark: { value: 0.75 }, lamp: { value: new THREE.Color(0) } };

/** Dims whatever the squad cannot see, and adds lamplight to what it can. */
export function lit<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.spots = sight.spots; sh.uniforms.dark = sight.dark; sh.uniforms.lamp = sight.lamp;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 spotAt = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        spotAt = instanceMatrix * spotAt;
      #endif
      vSpot = (modelMatrix * spotAt).xz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;\nuniform vec3 spots[16];\nuniform float dark;\nuniform vec3 lamp;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float seen = 0.0, near = 0.0;
      for (int i = 0; i < 16; i++) if (spots[i].z > 0.0) {
        float d = distance(vSpot, spots[i].xy) / spots[i].z;
        seen = max(seen, 1.0 - smoothstep(0.86, 1.02, d));
        near = max(near, 1.0 - smoothstep(0.0, 1.0, d));
      }
      totalEmissiveRadiance += diffuseColor.rgb * lamp * near;
      diffuseColor.rgb *= mix(dark, 1.0, seen);`);
  };
  return m;
}

export type V3 = [number, number, number];
/** A coloured piece of a model. `b` names the joint it hangs from, for models that move. */
export interface Part { g: THREE.BufferGeometry; c: string; p?: V3; r?: V3; s?: V3; b?: number }
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** A box with worn edges, which catch the light. */
export const slab = (w: number, h: number, d: number, edge = Math.min(w, h, d) * 0.22) => new RoundedBoxGeometry(w, h, d, 1, edge);
export const rod = (a: number, b: number, h: number, n = 6) => new THREE.CylinderGeometry(a, b, h, n);
export const ball = (r: number, d = 1) => new THREE.IcosahedronGeometry(r, d);
/** A limb or pole from one point to another. */
export function beam(a: V3, b: V3, r1: number, r2 = r1, n = 6, open = false): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), l = way.length();
  return new THREE.CylinderGeometry(r2, r1, l, n, 1, open).translate(0, l / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...a);
}

export function build(parts: Part[]): THREE.BufferGeometry {
  const jointed = parts.some((q) => q.b !== undefined);
  return mergeGeometries(parts.map(({ g, c, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], b = 0 }) => {
    const out = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
    out.deleteAttribute('uv'); out.clearGroups();
    const n = out.attributes.position.count, col = new THREE.Color(c), a = new Float32Array(n * 3);
    for (let i = 0; i < a.length; i += 3) col.toArray(a, i);
    if (jointed) {
      out.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 ? 0 : b)), 4));
      out.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
    }
    return out.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }))!;
}

const SNOW = '#e9eff4', VISOR = '#8fe9f7';

/** A leafless alien tree: bent trunk, forked branches carrying snow, and glowing seed pods. */
export function treeGeometry(kind = 0, distant = false) {
  const bark = '#453b41', pale = '#665a64', glow = '#58c7bd', parts: Part[] = [];
  let seed = kind * 17 + 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed % 1000) / 1000; };
  const grow = (from: V3, way: THREE.Vector3, len: number, thick: number, depth: number) => {
    const to = new THREE.Vector3(...from).addScaledVector(way, len), end: V3 = [to.x, to.y, to.z];
    parts.push({ g: beam(from, end, thick, thick * 0.62, depth > 1 ? 6 : 4, depth < 3), c: depth % 2 ? pale : bark });
    if (Math.abs(way.y) < 0.8 && depth < 3) {
      const lift = thick * 0.75;
      parts.push({ g: beam([from[0], from[1] + lift, from[2]], [to.x, to.y + lift * 0.7, to.z], thick * 0.8, thick * 0.4, 3, true), c: SNOW });
    }
    if (depth <= (distant ? 1 : 0)) { parts.push({ g: new THREE.OctahedronGeometry(0.055), c: glow, p: [to.x, to.y - 0.03, to.z], s: [1, 1.5, 1] }); return; }
    const forks = depth === 3 ? 3 : 2, turn = rnd() * 6.3;
    for (let k = 0; k < forks; k++) {
      const a = turn + (k / forks) * 6.28 + rnd() * 0.7, spread = depth === 3 ? 0.75 : 0.6;
      grow(end, way.clone().add(new THREE.Vector3(Math.cos(a) * spread, 0.12 - (depth < 3 ? rnd() * 0.3 : 0), Math.sin(a) * spread)).normalize(), len * (0.62 + rnd() * 0.18), thick * 0.62, depth - 1);
    }
  };
  grow([0, -0.1, 0], new THREE.Vector3((rnd() - 0.5) * 0.35, 1, (rnd() - 0.5) * 0.35).normalize(), 0.95, 0.17, 3);
  for (let k = 0; k < 4; k++) { const a = k * 1.6 + kind; parts.push({ g: beam([0, 0.22, 0], [Math.cos(a) * 0.42, -0.04, Math.sin(a) * 0.42], 0.09, 0.03, 5), c: bark }); }
  parts.push({ g: ball(0.3), c: SNOW, p: [0.05, 0, 0.05], s: [1.35, 0.35, 1.25] });
  return build(parts);
}

/** A burnt-out tracked carrier, half buried. */
export const wreckGeometry = () => {
  const hull = '#59605b', rust = '#7a4c33', dark = '#25292a', parts: Part[] = [
    { g: slab(1.25, 0.3, 0.7, 0.07), c: hull, p: [0, 0.44, 0] }, { g: slab(0.55, 0.22, 0.68, 0.06), c: hull, p: [0.52, 0.5, 0], r: [0, 0, -0.5] },
    { g: slab(0.6, 0.24, 0.52, 0.07), c: rust, p: [-0.12, 0.7, 0.02], r: [0, 0.35, 0.05] }, { g: beam([0.12, 0.74, -0.08], [0.86, 0.62, -0.36], 0.045, 0.035, 8), c: dark }, { g: beam([0.8, 0.63, -0.335], [0.9, 0.61, -0.375], 0.06, 0.06, 8), c: dark },
    { g: rod(0.13, 0.15, 0.04, 8), c: dark, p: [-0.2, 0.84, 0.05] }, { g: slab(0.22, 0.03, 0.22), c: hull, p: [-0.38, 0.93, 0.12], r: [0, 0, 1.1] },
    { g: slab(0.72, 0.05, 0.4, 0.02), c: SNOW, p: [-0.36, 0.61, -0.12] }, { g: slab(0.34, 0.05, 0.36, 0.02), c: SNOW, p: [-0.02, 0.83, 0.03], r: [0, 0.35, 0.05] },
    { g: ball(0.4), c: SNOW, p: [-0.62, 0.06, 0.25], s: [1.2, 0.5, 1.2] }, { g: slab(0.3, 0.05, 0.5), c: rust, p: [0.05, 0.46, 0.37], r: [1.3, 0, 0] },
  ];
  for (const z of [0.42, -0.42]) {
    parts.push({ g: slab(1.35, 0.3, 0.17, 0.12), c: dark, p: [0, 0.2, z] });
    for (let k = 0; k < 4; k++) parts.push({ g: rod(0.105, 0.105, 0.19, 9), c: k === 2 ? rust : '#4a4f4e', p: [-0.45 + k * 0.3, 0.18, z], r: [1.57, 0, 0] });
  }
  return build(parts);
};

export const cratesGeometry = () => {
  const parts: Part[] = [];
  const crate = (x: number, y: number, z: number, w: number, h: number, turn: number, c: string) => {
    const at = (dx: number, dy: number, dz: number): V3 => [x + dx * Math.cos(turn) + dz * Math.sin(turn), y + dy, z - dx * Math.sin(turn) + dz * Math.cos(turn)], r: V3 = [0, turn, 0];
    parts.push({ g: slab(w, h, w, 0.02), c, p: at(0, 0, 0), r });
    for (const d of [-0.36, 0.36]) parts.push({ g: box(w * 0.12, h * 1.04, w * 1.04), c: '#4f452f', p: at(w * d, 0, 0), r });
    parts.push({ g: box(w * 0.3, h * 0.3, w * 1.05), c: '#c9bd95', p: at(0, 0, 0), r });
  };
  crate(-0.2, 0.21, 0.15, 0.5, 0.42, 0.05, '#7c6a45'); crate(0.27, 0.2, -0.17, 0.44, 0.4, 0.45, '#66593b'); crate(-0.1, 0.59, 0.05, 0.4, 0.33, 0.28, '#8a774e');
  parts.push({ g: rod(0.12, 0.12, 0.34, 9), c: '#53646a', p: [0.34, 0.17, 0.28] }, { g: rod(0.125, 0.125, 0.03, 9), c: '#2d3639', p: [0.34, 0.24, 0.28] }, { g: slab(0.37, 0.05, 0.37, 0.02), c: SNOW, p: [-0.1, 0.77, 0.05], r: [0, 0.28, 0] });
  return build(parts);
};
export const debrisGeometry = () => build([
  ...[0, 1, 2, 3, 4, 5, 6].map((k) => ({ g: slab(0.22 + (k % 3) * 0.1, 0.07, 0.1 + (k % 2) * 0.08), c: ['#54493c', '#3c3530', '#66593b'][k % 3], p: [Math.cos(k * 1.9) * (0.15 + k * 0.05), 0.05 + (k % 2) * 0.05, Math.sin(k * 1.9) * (0.15 + k * 0.05)] as V3, r: [0.1 * k, k * 1.1, 0.12] as V3 })),
  { g: ball(0.3), c: '#2b2624', p: [0, 0, 0], s: [1.4, 0.25, 1.3] },
]);

/** A plump sack in few faces, since there are hundreds. */
const sack = new THREE.LatheGeometry([[0, -0.17], [0.08, -0.17], [0.115, -0.1], [0.115, 0.1], [0.08, 0.17], [0, 0.17]].map(([x, y]) => new THREE.Vector2(x, y)), 6).rotateX(Math.PI / 2).scale(1.05, 0.72, 1.06);
const bag = (c: string, p: V3, turn = 0, s = 1): Part => ({ g: sack.clone(), c, p, r: [0, turn, 0], s: [s, s, s] });
/** Loose bags for lining trench edges. */
export const bagGeometry = () => build([bag('#ffffff', [0, 0.05, 0])]);
function coil(y: number): Part[] {
  const out: Part[] = [], points = 20;
  const at = (k: number): V3 => [Math.cos(k * 1.25) * 0.11, y + 0.11 + Math.sin(k * 1.25) * 0.11, -0.5 + (k / points)];
  for (let k = 0; k < points; k++) out.push({ g: beam(at(k), at(k + 1), 0.009, 0.009, 3, true), c: '#7f8a8e' });
  return out;
}
/** A sandbag and steel section: whole, battered, and flattened. */
export const wallGeometries = () => {
  const rows = (n: number, c: string[]) => Array.from({ length: n * 3 }, (_, i) => { const r = Math.floor(i / 3), k = i % 3; return bag(c[(i * 7 + r) % c.length], [-0.03 + (i % 2) * 0.02, 0.08 + r * 0.145, -0.34 + k * 0.34 + (r % 2 ? 0.13 : 0)], ((i * 5) % 7) * 0.05 - 0.15); });
  const post = (z: number, r: V3 = [0, 0, 0.1], h = 1): Part => ({ g: box(0.07, h, 0.1), c: '#4b5357', p: [0.19, h / 2 - 0.02, z], r });
  return [
    build([...rows(5, ['#a8956e', '#8f7e5b', '#9b8963']), ...rows(2, ['#8c7b59', '#7d6d4e']).map((b) => ({ ...b, p: [b.p![0] - 0.24, b.p![1], b.p![2]] as V3 })), post(0.38), post(-0.38), { g: box(0.05, 0.16, 0.98), c: '#667075', p: [0.23, 0.5, 0] }, { g: box(0.055, 0.05, 0.3), c: '#e0a03c', p: [0.235, 0.5, 0.1] }, { g: slab(0.2, 0.05, 0.8, 0.02), c: SNOW, p: [-0.05, 0.77, 0.03] }, ...coil(0.79)]),
    build([...rows(3, ['#8f7e5d', '#766748', '#6b5c40']), post(0.38, [0.3, 0, 0.7], 0.8), post(-0.38, [0, 0, 0.35], 0.7), bag('#7d6d4e', [-0.34, 0.08, 0.15], 1.1), bag('#6b5c40', [0.34, 0.07, -0.2], 0.6)]),
    build([bag('#6d6047', [-0.2, 0.03, 0.25], 0.8), bag('#5f533d', [0.18, 0.03, -0.2], 2), bag('#6d6047', [0.05, 0.02, 0.3], 1.5, 0.8), { g: slab(0.8, 0.05, 0.09), c: '#40474a', p: [0, 0.06, 0.05], r: [0, 0.8, 0] }, { g: ball(0.3), c: '#5a4a38', p: [0, 0, 0], s: [1.2, 0.2, 1.5] }]),
  ];
};

export const rockGeometry = () => build([{ g: ball(0.3, 0), c: '#7f868c', p: [0, 0.06, 0], s: [1.2, 0.75, 0.95], r: [0.3, 0.5, 0.2] }, { g: ball(0.17, 0), c: '#6d747a', p: [0.27, 0.03, 0.16], r: [1, 0.2, 0.4] }, { g: ball(0.24, 1), c: SNOW, p: [-0.02, 0.2, -0.01], s: [1.05, 0.4, 0.85] }]);
export const grassGeometry = () => build(Array.from({ length: 6 }, (_, k) => { const a = k * 2.4, l = 0.16 + (k % 4) * 0.05; return { g: beam([Math.cos(a) * 0.05, -0.02, Math.sin(a) * 0.05], [Math.cos(a) * 0.16, l, Math.sin(a) * 0.16], 0.016, 0.003, 3, true), c: k % 3 ? '#a08a55' : '#7c6a42' }; }));
/** A work lamp on a short stake. The glass glows by itself. */
export const lampGeometry = () => build([{ g: beam([0, -0.5, 0], [0, 0.32, 0], 0.022, 0.018, 5), c: '#3a4144' }, { g: slab(0.12, 0.03, 0.12), c: '#2b3032', p: [0, 0.4, 0] }, { g: slab(0.1, 0.03, 0.1), c: '#2b3032', p: [0, 0.3, 0] }]);
export const bulbGeometry = () => new THREE.IcosahedronGeometry(0.05, 1).translate(0, 0.35, 0);

export const sentryGeometry = () => build([
  ...[0, 2.1, 4.2].flatMap((a): Part[] => [{ g: beam([0, 0.5, 0], [Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36], 0.04, 0.03), c: '#33393b' }, { g: rod(0.07, 0.08, 0.03, 7), c: '#23282b', p: [Math.cos(a) * 0.36, 0.015, Math.sin(a) * 0.36] }]),
  { g: rod(0.09, 0.11, 0.12, 9), c: '#4a5155', p: [0, 0.52, 0] }, { g: slab(0.44, 0.26, 0.3, 0.06), c: '#c9782f', p: [-0.02, 0.7, 0] }, { g: slab(0.1, 0.32, 0.36, 0.03), c: '#59636a', p: [0.2, 0.71, 0] },
  ...[0.09, -0.09].flatMap((z): Part[] => [{ g: rod(0.035, 0.04, 0.55, 7), c: '#23282b', p: [0.5, 0.7, z], r: [0, 0, 1.57] }, { g: rod(0.052, 0.052, 0.12, 7), c: '#4a5155', p: [0.7, 0.7, z], r: [0, 0, 1.57] }]),
  { g: slab(0.24, 0.2, 0.16), c: '#4a5155', p: [-0.06, 0.68, 0.24] }, { g: rod(0.05, 0.05, 0.1, 8), c: '#9fe3ee', p: [0.06, 0.88, 0], r: [0, 0, 1.57] }, { g: beam([-0.18, 0.82, 0], [-0.18, 1.1, 0], 0.01), c: '#23282b' },
]);

/** The command bunker. */
export const baseGeometry = () => {
  const wall = '#7b8382', trim = '#99a19e', dark = '#2b3133', orange = '#e8542f', eight: V3 = [0, Math.PI / 8, 0], parts: Part[] = [
    { g: rod(1.72, 1.98, 0.62, 8), c: wall, p: [0, 0.28, 0], r: eight }, { g: rod(1.74, 1.74, 0.1, 8), c: '#5d6563', p: [0, 0.62, 0], r: eight },
    { g: rod(1.28, 1.6, 0.55, 8), c: trim, p: [0, 0.92, 0], r: eight }, { g: rod(1.36, 1.36, 0.09, 8), c: '#5d6563', p: [0, 1.22, 0], r: eight }, { g: rod(1.2, 1.3, 0.06, 8), c: SNOW, p: [-0.06, 1.29, 0], r: eight },
    { g: slab(0.5, 0.78, 0.95, 0.06), c: '#5d6563', p: [1.6, 0.34, 0] }, { g: slab(0.1, 0.6, 0.62, 0.03), c: dark, p: [1.84, 0.3, 0] }, { g: slab(0.04, 0.62, 0.05), c: orange, p: [1.9, 0.31, 0.36] }, { g: slab(0.04, 0.62, 0.05), c: orange, p: [1.9, 0.31, -0.36] }, { g: slab(0.56, 0.06, 1), c: SNOW, p: [1.58, 0.75, 0] },
    { g: beam([-0.5, 1.2, -0.45], [-0.5, 2.95, -0.45], 0.05, 0.025), c: '#4a5153' }, { g: beam([-0.72, 2.3, -0.45], [-0.28, 2.3, -0.45], 0.018), c: '#4a5153' }, { g: beam([-0.66, 2.6, -0.45], [-0.34, 2.6, -0.45], 0.018), c: '#4a5153' },
    { g: rod(0.46, 0.08, 0.2, 14), c: '#8f9a9b', p: [0.35, 1.68, 0.4], r: [0.7, 0, -0.5] }, { g: beam([0.35, 1.28, 0.4], [0.35, 1.62, 0.4], 0.05), c: '#4a5153' }, { g: beam([0.35, 1.68, 0.4], [0.6, 2, 0.68], 0.014), c: dark },
    { g: slab(0.55, 0.32, 0.45, 0.05), c: '#5d6563', p: [-0.4, 1.44, 0.3] }, { g: rod(0.14, 0.14, 0.04, 10), c: dark, p: [-0.4, 1.61, 0.3] }, { g: slab(0.4, 0.2, 0.5, 0.04), c: wall, p: [0.4, 1.38, -0.5] },
  ];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, at = (r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r];
    if (k) parts.push({ g: slab(0.12, 0.13, 0.75), c: dark, p: at(1.38, 0.97), r: [0, -a, 0] }, { g: slab(0.06, 0.06, 0.6), c: '#ffd58a', p: at(1.42, 0.97), r: [0, -a, 0] });
    if (k % 2 === 0 && k) for (const [o, y] of [[-0.36, 0.08], [0, 0.08], [0.36, 0.08], [-0.18, 0.22], [0.18, 0.22]]) parts.push(bag((o * 100) % 2 ? '#9b8963' : '#8c7b59', [Math.cos(a) * 1.98 - Math.sin(a) * o, y, Math.sin(a) * 1.98 + Math.cos(a) * o], -a));
    const b = a + Math.PI / 8; parts.push({ g: slab(0.16, 0.66, 0.2, 0.04), c: '#5d6563', p: [Math.cos(b) * 1.82, 0.28, Math.sin(b) * 1.82], r: [0, -b, 0.18] });
  }
  return build(parts);
};

/** The drop ship, nose toward +x, with four engine pods. */
export const POD_SPOTS: V3[] = [[0.95, 0.12, 1.5], [0.95, 0.12, -1.5], [-1, 0.12, 1.65], [-1, 0.12, -1.65]];
export const shipGeometry = () => {
  const hull = '#56645f', light = '#71807a', dark = '#2c3533', orange = '#e8542f', parts: Part[] = [
    { g: slab(2.5, 0.62, 1.05, 0.14), c: hull, p: [-0.05, 0.05, 0] }, { g: slab(1.9, 0.3, 0.85, 0.1), c: light, p: [-0.25, 0.42, 0] }, { g: slab(1.05, 0.46, 0.86, 0.16), c: light, p: [1.45, 0, 0], r: [0, 0, -0.16] },
    { g: slab(0.5, 0.2, 0.7, 0.07), c: VISOR, p: [1.55, 0.24, 0], r: [0, 0, -0.42] }, { g: slab(0.06, 0.22, 0.05), c: hull, p: [1.55, 0.26, 0], r: [0, 0, -0.42] }, { g: slab(0.35, 0.12, 0.5), c: dark, p: [1.75, -0.22, 0] },
    { g: slab(0.6, 0.1, 3), c: hull, p: [0.95, 0.24, 0] }, { g: slab(0.75, 0.1, 3.3), c: hull, p: [-1, 0.24, 0] }, { g: slab(0.62, 0.02, 0.35), c: orange, p: [-1, 0.3, 1.05] }, { g: slab(0.62, 0.02, 0.35), c: orange, p: [-1, 0.3, -1.05] },
    { g: slab(1.3, 0.12, 0.7), c: dark, p: [-0.15, -0.3, 0] }, { g: slab(0.55, 0.6, 0.08), c: light, p: [-1.3, 0.75, 0.42], r: [0.2, 0, 0.35] }, { g: slab(0.55, 0.6, 0.08), c: light, p: [-1.3, 0.75, -0.42], r: [-0.2, 0, 0.35] }, { g: slab(0.3, 0.14, 0.09), c: orange, p: [-1.4, 0.96, 0.46], r: [0.2, 0, 0.35] }, { g: slab(0.3, 0.14, 0.09), c: orange, p: [-1.4, 0.96, -0.46], r: [-0.2, 0, 0.35] },
    { g: rod(0.02, 0.02, 0.4), c: dark, p: [0.2, 0.75, 0.2] }, { g: slab(1.4, 0.1, 0.02), c: '#d9e2d4', p: [0, 0.12, 0.53] }, { g: slab(1.4, 0.1, 0.02), c: '#d9e2d4', p: [0, 0.12, -0.53] },
  ];
  for (const p of POD_SPOTS) parts.push({ g: rod(0.3, 0.36, 0.55, 12), c: light, p }, { g: rod(0.38, 0.38, 0.12, 12), c: dark, p: [p[0], p[1] - 0.24, p[2]] }, { g: rod(0.24, 0.3, 0.06, 12), c: '#ffc27a', p: [p[0], p[1] - 0.3, p[2]] }, { g: rod(0.2, 0.28, 0.08, 12), c: dark, p: [p[0], p[1] + 0.3, p[2]] });
  return build(parts);
};
export const supplyGeometry = () => build([
  { g: slab(0.78, 0.46, 0.58, 0.07), c: '#2f6f7b', p: [0, 0.28, 0] }, { g: slab(0.8, 0.09, 0.6, 0.03), c: '#e9ecea', p: [0, 0.32, 0] },
  ...[0.28, -0.28].flatMap((x): Part[] => [{ g: slab(0.09, 0.52, 0.64, 0.03), c: '#1d3a40', p: [x, 0.28, 0] }, { g: slab(0.14, 0.05, 0.7), c: '#1d3a40', p: [x, 0.03, 0] }]),
  { g: slab(0.26, 0.05, 0.1), c: '#1d3a40', p: [0, 0.54, 0] }, { g: slab(0.16, 0.03, 0.16), c: '#59d3e6', p: [0, 0.525, 0.18] },
]);
