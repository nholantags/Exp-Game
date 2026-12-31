import * as THREE from 'three';
import type { UnitKind } from '../sim/config';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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

type V3 = [number, number, number];
interface Part { g: THREE.BufferGeometry; c: string; p?: V3; r?: V3; s?: V3 }
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const rod = (a: number, b: number, h: number, n = 6) => new THREE.CylinderGeometry(a, b, h, n);
const ball = (r: number, d = 1) => new THREE.IcosahedronGeometry(r, d);

function build(parts: Part[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(({ g, c, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] }) => {
    const out = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
    out.deleteAttribute('uv');
    const col = new THREE.Color(c), a = new Float32Array(out.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) col.toArray(a, i);
    return out.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }))!;
}

/** Everything faces +x. */
export function trooperParts(kind: UnitKind) {
  const [suit, plate] = { rifleman: ['#5f7360', '#c3cfc0'], engineer: ['#c9782f', '#f0b765'], sniper: ['#aebbc4', '#f3f6f7'], bombardier: ['#3f5a78', '#8fb0cc'], heavy: ['#5a4a42', '#b39a86'], medic: ['#e6e8e6', '#ffffff'] }[kind], dark = '#23282b', steel = '#4a5155';
  const body: Part[] = [
    { g: box(0.3, 0.36, 0.42), c: suit, p: [0, 0.68, 0] },
    { g: box(0.14, 0.28, 0.4), c: plate, p: [0.13, 0.72, 0] },
    { g: box(0.2, 0.36, 0.34), c: dark, p: [-0.24, 0.74, 0] },
    { g: box(0.24, 0.17, 0.2), c: plate, p: [0, 0.83, 0.28], r: [0.25, 0, 0] },
    { g: box(0.24, 0.17, 0.2), c: plate, p: [0, 0.83, -0.28], r: [-0.25, 0, 0] },
    { g: ball(0.175), c: suit, p: [0.01, 1.03, 0] },
    { g: box(0.13, 0.09, 0.24), c: '#9fe3ee', p: [0.125, 1.03, 0] },
    { g: box(0.32, 0.11, 0.11), c: suit, p: [0.17, 0.66, 0.21], r: [0, 0.35, 0] },
    { g: box(0.3, 0.11, 0.11), c: suit, p: [0.18, 0.62, -0.18], r: [0, -0.5, 0] },
  ];
  if (kind === 'rifleman') body.push(
    { g: box(0.62, 0.1, 0.07), c: steel, p: [0.4, 0.69, 0.06] },
    { g: box(0.09, 0.17, 0.05), c: dark, p: [0.34, 0.58, 0.06] },
    { g: box(0.16, 0.06, 0.05), c: dark, p: [0.3, 0.78, 0.06] });
  else if (kind === 'sniper') body.push(
    { g: box(1.15, 0.07, 0.06), c: steel, p: [0.58, 0.71, 0.06] },
    { g: rod(0.045, 0.045, 0.24), c: dark, p: [0.36, 0.81, 0.06], r: [0, 0, 1.57] },
    { g: box(0.22, 0.15, 0.06), c: '#c9b48c', p: [0.1, 0.68, 0.06] },
    { g: new THREE.ConeGeometry(0.24, 0.5, 6), c: suit, p: [-0.16, 0.98, 0], r: [0, 0, -0.35] });
  else if (kind === 'heavy') body.push(
    { g: rod(0.09, 0.09, 0.62, 6), c: steel, p: [0.5, 0.6, 0.12], r: [0, 0, 1.57] },
    { g: box(0.34, 0.2, 0.18), c: dark, p: [0.2, 0.6, 0.12] },
    { g: box(0.24, 0.42, 0.5), c: '#6d5a2f', p: [-0.32, 0.74, 0] },
    { g: box(0.2, 0.3, 0.56), c: plate, p: [0.12, 0.72, 0] });
  else if (kind === 'medic') body.push(
    { g: box(0.24, 0.4, 0.4), c: '#e8542f', p: [-0.3, 0.76, 0] },
    { g: box(0.03, 0.24, 0.08), c: '#ffffff', p: [-0.43, 0.78, 0] }, { g: box(0.03, 0.08, 0.24), c: '#ffffff', p: [-0.43, 0.78, 0] },
    { g: box(0.08, 0.09, 0.3), c: '#e8542f', p: [0.02, 1.2, 0] },
    { g: box(0.24, 0.08, 0.05), c: steel, p: [0.36, 0.7, 0.1] });
  else if (kind === 'bombardier') body.push(
    { g: rod(0.1, 0.12, 0.85, 8), c: steel, p: [0.55, 0.45, 0], r: [0, 0, -0.55] },
    { g: rod(0.085, 0.085, 0.03, 8), c: '#121517', p: [0.78, 0.82, 0], r: [0, 0, -0.55] },
    { g: rod(0.2, 0.22, 0.07, 8), c: dark, p: [0.33, 0.06, 0] },
    { g: box(0.05, 0.6, 0.05), c: dark, p: [0.72, 0.28, 0.16], r: [0.35, 0, 0.3] },
    { g: box(0.05, 0.6, 0.05), c: dark, p: [0.72, 0.28, -0.16], r: [-0.35, 0, 0.3] },
    { g: rod(0.07, 0.07, 0.36), c: '#d9b25a', p: [-0.4, 0.8, 0.1] },
    { g: rod(0.07, 0.07, 0.36), c: '#d9b25a', p: [-0.4, 0.8, -0.1] });
  else body.push(
    { g: box(0.42, 0.13, 0.1), c: steel, p: [0.34, 0.68, 0.06] },
    { g: rod(0.07, 0.07, 0.4), c: '#d9d4c4', p: [-0.4, 0.76, 0.1] },
    { g: rod(0.07, 0.07, 0.4), c: '#d9d4c4', p: [-0.4, 0.76, -0.1] },
    { g: box(0.05, 0.42, 0.05), c: steel, p: [-0.34, 1.12, 0.16] });
  const leg = build([{ g: box(0.17, 0.3, 0.16), c: suit, p: [0, -0.13, 0] }, { g: box(0.18, 0.2, 0.17), c: plate, p: [0.02, -0.32, 0] }, { g: box(0.26, 0.1, 0.18), c: dark, p: [0.04, -0.46, 0] }]);
  return { body: build(body), leg };
}

/** Two leg poses; swapping between them reads as scuttling. */
export function bugPose(pose: 0 | 1) {
  const shell = '#7a2f1d', ridge = '#d0722a', limb = '#39201b', eye = '#d8ff5c';
  const parts: Part[] = [
    { g: ball(0.27), c: shell, p: [0.02, 0.4, 0], s: [1.25, 0.75, 0.95] },
    { g: ball(0.3), c: shell, p: [-0.42, 0.47, 0], s: [1.35, 0.8, 0.95] },
    { g: new THREE.ConeGeometry(0.1, 0.32, 4), c: ridge, p: [-0.35, 0.78, 0], r: [0, 0, 0.5] },
    { g: new THREE.ConeGeometry(0.09, 0.26, 4), c: ridge, p: [-0.62, 0.72, 0], r: [0, 0, 0.8] },
    { g: new THREE.ConeGeometry(0.08, 0.24, 4), c: ridge, p: [-0.05, 0.68, 0], r: [0, 0, 0.4] },
    { g: ball(0.18), c: ridge, p: [0.38, 0.42, 0], s: [1.2, 0.8, 1] },
    { g: new THREE.ConeGeometry(0.06, 0.42, 4), c: limb, p: [0.62, 0.34, 0.12], r: [0, 0.25, -1.75] },
    { g: new THREE.ConeGeometry(0.06, 0.42, 4), c: limb, p: [0.62, 0.34, -0.12], r: [0, -0.25, -1.75] },
    { g: box(0.05, 0.06, 0.07), c: eye, p: [0.52, 0.52, 0.1] },
    { g: box(0.05, 0.06, 0.07), c: eye, p: [0.52, 0.52, -0.1] },
  ];
  for (const side of [1, -1]) for (let k = 0; k < 3; k++) {
    const swing = ((k + (side > 0 ? 0 : 1) + pose) % 2 ? 0.16 : -0.16), x = 0.2 - k * 0.24;
    const thigh = new THREE.Matrix4().makeRotationX(side * 0.85), shin = new THREE.Matrix4().makeRotationX(-side * 0.35);
    parts.push({ g: rod(0.035, 0.05, 0.42, 4).applyMatrix4(thigh), c: limb, p: [x + swing * 0.5, 0.5, side * 0.3] });
    parts.push({ g: rod(0.05, 0.015, 0.62, 4).applyMatrix4(shin), c: ridge, p: [x + swing, 0.32, side * 0.56] });
  }
  return build(parts);
}

export function treeGeometry() {
  const bark = '#4b4149', pale = '#6d6070', glow = '#58c7bd';
  const parts: Part[] = [{ g: rod(0.09, 0.19, 1.5, 6), c: bark, p: [0, 0.7, 0], r: [0, 0, 0.06] }, { g: rod(0.05, 0.09, 1, 5), c: bark, p: [-0.1, 1.85, 0], r: [0, 0, 0.14] }];
  for (let k = 0; k < 6; k++) {
    const a = k * 2.3, y = 1.05 + k * 0.23, l = 0.8 - k * 0.07;
    const arm = rod(0.02, 0.055, l, 4).translate(0, l / 2, 0).rotateZ(-0.95).rotateY(a);
    parts.push({ g: arm, c: k % 2 ? pale : bark, p: [-0.05, y, 0] });
    parts.push({ g: ball(0.055, 0), c: glow, p: [-0.05 + Math.cos(a) * Math.sin(0.95) * l, y + Math.cos(0.95) * l, -Math.sin(a) * Math.sin(0.95) * l] });
  }
  parts.push({ g: ball(0.3), c: '#e4ebf0', p: [0, 0.02, 0], s: [1.3, 0.35, 1.3] });
  return build(parts);
}

export const wreckGeometry = () => build([
  { g: box(1.15, 0.42, 0.8), c: '#5c5f5b', p: [0, 0.36, 0], r: [0.06, 0.3, 0.1] },
  { g: box(0.55, 0.32, 0.6), c: '#4a3f38', p: [-0.1, 0.72, 0], r: [0.1, 0.5, 0.05] },
  { g: rod(0.05, 0.06, 0.9), c: '#3a3634', p: [0.42, 0.8, -0.2], r: [0, 0.4, -1.2] },
  { g: rod(0.2, 0.2, 0.14, 8), c: '#26282a', p: [0.4, 0.2, 0.45], r: [1.57, 0, 0.2] },
  { g: rod(0.2, 0.2, 0.14, 8), c: '#26282a', p: [-0.4, 0.2, 0.4], r: [1.4, 0, 0] },
  { g: box(0.9, 0.06, 0.6), c: '#e4ebf0', p: [0.05, 0.6, -0.05], r: [0.06, 0.3, 0.1] },
]);
export const cratesGeometry = () => build([
  { g: box(0.5, 0.42, 0.5), c: '#7c6a45', p: [-0.2, 0.21, 0.14] },
  { g: box(0.44, 0.4, 0.44), c: '#66593b', p: [0.27, 0.2, -0.16], r: [0, 0.4, 0] },
  { g: box(0.4, 0.34, 0.4), c: '#8a774e', p: [-0.1, 0.59, 0.05], r: [0, 0.25, 0] },
  { g: box(0.36, 0.04, 0.36), c: '#e4ebf0', p: [-0.1, 0.78, 0.05], r: [0, 0.25, 0] },
]);
export const debrisGeometry = () => build([0, 1, 2, 3, 4].map((k) => ({ g: box(0.3, 0.09, 0.14), c: k % 2 ? '#54493c' : '#3c3530', p: [Math.cos(k * 1.9) * 0.3, 0.05, Math.sin(k * 1.9) * 0.3] as V3, r: [0, k * 1.1, 0.12] as V3 })));

function bags(rows: number, c1: string, c2: string): Part[] {
  const out: Part[] = [];
  for (let r = 0; r < rows; r++) for (let k = 0; k < 3; k++) out.push({ g: ball(0.19), c: (k + r) % 2 ? c1 : c2, p: [0, 0.12 + r * 0.2, -0.33 + k * 0.33 + (r % 2 ? 0.1 : 0)], s: [0.95 - r * 0.1, 0.62, 1.05] });
  return out;
}
/** A sandbag and steel section: whole, battered, and flattened. */
export const wallGeometries = () => [
  build([...bags(4, '#a3916c', '#8c7b59'), { g: box(0.06, 0.95, 0.1), c: '#51585b', p: [0.2, 0.45, 0.36], r: [0, 0, 0.12] }, { g: box(0.06, 0.95, 0.1), c: '#51585b', p: [0.2, 0.45, -0.36], r: [0, 0, 0.12] }, { g: box(0.05, 0.12, 1), c: '#6d7679', p: [0.2, 0.72, 0] }]),
  build([...bags(2, '#8f7e5d', '#766748'), { g: box(0.06, 0.8, 0.1), c: '#51585b', p: [0.25, 0.32, 0.36], r: [0.3, 0, 0.7] }, { g: ball(0.16), c: '#8c7b59', p: [-0.3, 0.1, 0.1], s: [1, 0.6, 1.1] }]),
  build([{ g: ball(0.17), c: '#6d6047', p: [-0.2, 0.05, 0.25], s: [1.1, 0.4, 1.1] }, { g: ball(0.17), c: '#5f533d', p: [0.18, 0.05, -0.2], s: [1.2, 0.35, 1] }, { g: box(0.8, 0.05, 0.09), c: '#40474a', p: [0, 0.06, 0.05], r: [0, 0.8, 0] }]),
];

export const sentryGeometry = () => build([
  { g: rod(0.05, 0.05, 0.7, 5), c: '#33393b', p: [0.18, 0.28, 0], r: [0, 0, 0.5] }, { g: rod(0.05, 0.05, 0.7, 5), c: '#33393b', p: [-0.12, 0.28, 0.18], r: [0.5, 0, -0.35] }, { g: rod(0.05, 0.05, 0.7, 5), c: '#33393b', p: [-0.12, 0.28, -0.18], r: [-0.5, 0, -0.35] },
  { g: box(0.42, 0.26, 0.34), c: '#c9782f', p: [0, 0.68, 0] }, { g: rod(0.045, 0.045, 0.6, 6), c: '#23282b', p: [0.42, 0.7, 0.08], r: [0, 0, 1.57] }, { g: rod(0.045, 0.045, 0.6, 6), c: '#23282b', p: [0.42, 0.7, -0.08], r: [0, 0, 1.57] },
  { g: box(0.2, 0.2, 0.2), c: '#4a5155', p: [-0.1, 0.68, 0.26] }, { g: box(0.06, 0.08, 0.1), c: '#9fe3ee', p: [0.2, 0.86, 0] },
]);

export const baseGeometry = () => build([
  { g: rod(1.65, 1.95, 0.75, 8), c: '#7e8584', p: [0, 0.35, 0], r: [0, Math.PI / 8, 0] },
  { g: rod(1.2, 1.55, 0.6, 8), c: '#959c99', p: [0, 1, 0], r: [0, Math.PI / 8, 0] },
  { g: rod(1.05, 1.2, 0.1, 8), c: '#e4ebf0', p: [-0.05, 1.33, 0], r: [0, Math.PI / 8, 0] },
  { g: box(0.5, 0.75, 0.8), c: '#33393b', p: [1.62, 0.32, 0] },
  { g: box(0.08, 0.6, 0.6), c: '#e8542f', p: [1.88, 0.3, 0] },
  { g: box(0.2, 0.14, 1.5), c: '#1e2426', p: [1.3, 0.98, 0] },
  { g: rod(0.04, 0.06, 1.9), c: '#4a5153', p: [-0.5, 2.1, -0.4] },
  { g: rod(0.42, 0.1, 0.22, 10), c: '#c9cfcc', p: [0.35, 1.55, 0.35], r: [0.7, 0, -0.5] },
  { g: box(0.55, 0.35, 0.45), c: '#5d6563', p: [-0.35, 1.5, 0.3] },
]);

export const shipGeometry = () => build([
  { g: box(2.6, 0.75, 1.2), c: '#5b6864', p: [0, 0, 0] },
  { g: box(0.9, 0.55, 0.95), c: '#738079', p: [1.6, -0.05, 0], r: [0, 0, -0.18] },
  { g: box(0.45, 0.25, 0.8), c: '#9fe3ee', p: [1.75, 0.22, 0], r: [0, 0, -0.35] },
  { g: box(1.1, 0.12, 3.4), c: '#4b5753', p: [-0.2, 0.35, 0] },
  { g: rod(0.34, 0.4, 0.9, 8), c: '#363f3d', p: [-0.2, 0.2, 1.75] },
  { g: rod(0.34, 0.4, 0.9, 8), c: '#363f3d', p: [-0.2, 0.2, -1.75] },
  { g: rod(0.28, 0.3, 0.1, 8), c: '#ffb26b', p: [-0.2, -0.28, 1.75] },
  { g: rod(0.28, 0.3, 0.1, 8), c: '#ffb26b', p: [-0.2, -0.28, -1.75] },
  { g: box(0.7, 0.7, 0.1), c: '#e8542f', p: [-1.2, 0.6, 0], r: [0, 0, 0.3] },
]);
export const supplyGeometry = () => build([
  { g: box(0.75, 0.5, 0.6), c: '#2f6f7b', p: [0, 0.27, 0] }, { g: box(0.78, 0.1, 0.63), c: '#e9ecea', p: [0, 0.3, 0] },
  { g: box(0.1, 0.54, 0.64), c: '#1d3a40', p: [0.25, 0.27, 0] }, { g: box(0.1, 0.54, 0.64), c: '#1d3a40', p: [-0.25, 0.27, 0] },
]);
