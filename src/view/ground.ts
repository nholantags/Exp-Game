import * as THREE from 'three';
import { H, W, idx, inside } from '../sim/grid';
import { MAPS, type Battlefield, type MapId } from '../sim/map';
import { lit, paint } from './models';

const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y), s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - x0), v = s(y - y0), mix = THREE.MathUtils.lerp;
  return mix(mix(hash(x0, y0), hash(x0 + 1, y0), u), mix(hash(x0, y0 + 1), hash(x0 + 1, y0 + 1), u), v);
}
const kindAt = (x: number, y: number) => (inside(x, y) ? field.ground[idx(x, y)] : 'snow');
let field: Battlefield = MAPS.line;

/** How much of `kind` surrounds a point, 0 to 1, blended between tiles. */
function blend(x: number, y: number, kind: string) {
  const x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0;
  const at = (a: number, b: number) => (kindAt(a, b) === kind ? 1 : 0);
  return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v;
}

const ALL_CRATERS = [[28, 9.5, 1.5], [31, 13.5, 1.9], [26.5, 14.5, 1.1], [34, 8, 1.6], [30, 4.5, 1.2], [33, 18, 1.5], [21.6, 13, 0.7], [16, 9, 0.9], [36.5, 12.5, 1.4], [28.5, 17, 1.2]];
let craters = ALL_CRATERS;
/** Switches which battlefield the height and colour of the ground come from. */
export function useMap(id: MapId) {
  field = MAPS[id];
  craters = ALL_CRATERS.filter(([x, y, r]) => field.hills.every((h) => Math.hypot(h.x - x, h.y - y) > r + 1.8));
}
const crater = (x: number, y: number) => craters.reduce((h, [cx, cy, r]) => {
  const d = Math.hypot(x - cx, y - cy) / r;
  return h + (d < 1 ? -0.4 * r * 0.6 * (1 - d * d) : d < 1.5 ? 0.12 * Math.sin((d - 1) * 2 * Math.PI) : 0);
}, 0);

const mound = (x: number, y: number) => field.hills.reduce((h, p) => h + 0.95 * (1 - THREE.MathUtils.smoothstep(Math.hypot(x - p.x, y - p.y), 0.7, 1.75)), 0);

export function heightAt(x: number, y: number): number {
  const out = Math.max(0, -1 - x, x - W, -1 - y, y - H);
  const hills = out > 0 ? Math.min(out, 9) * 0.2 * (0.5 + noise(x * 0.25, y * 0.25)) : 0;
  const dug = THREE.MathUtils.smoothstep(blend(x, y, 'trench'), 0.42, 0.72);
  return (noise(x * 0.5, y * 0.5) - 0.5) * 0.28 + hills + crater(x, y) * (1 - dug) - 0.55 * dug + mound(x, y) * (1 - dug);
}

export function buildGround(): THREE.Group {
  const group = new THREE.Group();
  const pad = 16, per = 3, gw = W + pad * 2, gh = H + pad * 2;
  const geo = new THREE.PlaneGeometry(gw, gh, gw * per, gh * per).rotateX(-Math.PI / 2).translate(W / 2 - 0.5, 0, H / 2 - 0.5);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const snow = new THREE.Color('#e4ebf0'), shade = new THREE.Color('#b9c8d6'), mud = new THREE.Color('#6a5340'), wet = new THREE.Color('#463527'), rock = new THREE.Color('#8a8f94'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getZ(i), n = noise(x * 1.7, y * 1.7), h = heightAt(x, y);
    pos.setY(i, h);
    const trench = blend(x, y, 'trench'), churn = blend(x, y, 'mud') + trench * 1.2 + Math.max(0, -crater(x, y)) * 2;
    c.copy(snow).lerp(shade, noise(x * 0.35 + 9, y * 0.35) * 0.8);
    c.lerp(mud, THREE.MathUtils.smoothstep(churn + (n - 0.5) * 0.9, 0.35, 0.75));
    c.lerp(wet, THREE.MathUtils.smoothstep(trench + (n - 0.5) * 0.3, 0.45, 0.8) * 0.85);
    const top = mound(x, y);
    if (top > 0.05) c.lerp(top > 0.8 ? snow : rock, top > 0.8 ? 0.7 : 0.75);
    c.toArray(col, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(geo, paint);
  ground.receiveShadow = true;
  group.add(ground);

  // Timber along the trench sides and boards along the floor.
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const planks: THREE.Matrix4[] = [], boards: THREE.Matrix4[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (kindAt(x, y) !== 'trench') continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (kindAt(x + dx, y + dy) === 'trench') continue;
      for (const k of [-0.33, 0, 0.33]) {
        q.setFromAxisAngle(up, dx ? 0 : Math.PI / 2);
        planks.push(m.compose(new THREE.Vector3(x + dx * 0.5 + (dy ? k : 0), -0.24 + hash(x + k, y) * 0.12, y + dy * 0.5 + (dx ? k : 0)), q, new THREE.Vector3(0.07, 0.62, 0.29)).clone());
      }
    }
    const along = kindAt(x, y - 1) === 'trench' || kindAt(x, y + 1) === 'trench';
    for (const k of [-0.36, -0.12, 0.12, 0.36]) {
      q.setFromAxisAngle(up, (along ? 0 : Math.PI / 2) + (hash(x + k, y) - 0.5) * 0.12);
      boards.push(m.compose(new THREE.Vector3(x + (along ? 0 : k), -0.51, y + (along ? k : 0)), q, new THREE.Vector3(0.66, 0.06, 0.17)).clone());
    }
  }
  for (const [list, colour] of [[planks, '#7d6348'], [boards, '#92765a']] as const) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), lit(new THREE.MeshLambertMaterial({ color: colour })), list.length);
    list.forEach((t, i) => mesh.setMatrixAt(i, t));
    mesh.receiveShadow = true; mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}
