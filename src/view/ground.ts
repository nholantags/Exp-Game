import * as THREE from 'three';
import { H, W, idx, inside } from '../sim/grid';
import { MAPS, type Battlefield, type MapId } from '../sim/map';
import { bagGeometry, bulbGeometry, grassGeometry, lampGeometry, lit, paint, rockGeometry } from './models';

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

/** A repeating texture of rough, fine and streaky noise. The ground shader builds its detail from it. */
function detailTexture() {
  const n = 256, data = new Uint8Array(n * n * 4);
  const wave = (x: number, y: number, cells: number, salt: number) => {
    const u = (x / n) * cells, v = (y / n) * cells, x0 = Math.floor(u), y0 = Math.floor(v), s = (t: number) => t * t * (3 - 2 * t), at = (a: number, b: number) => hash((a % cells) + salt, (b % cells) + salt * 1.7);
    const p = s(u - x0), q = s(v - y0);
    return (at(x0, y0) * (1 - p) + at(x0 + 1, y0) * p) * (1 - q) + (at(x0, y0 + 1) * (1 - p) + at(x0 + 1, y0 + 1) * p) * q;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    data[i] = 255 * (wave(x, y, 6, 1) * 0.45 + wave(x, y, 13, 2) * 0.28 + wave(x, y, 29, 3) * 0.17 + wave(x, y, 61, 4) * 0.1);
    data[i + 1] = 255 * (wave(x, y, 40, 5) * 0.55 + wave(x, y, 97, 6) * 0.45);
    data[i + 2] = 255 * wave(x, y, 9, 7); data[i + 3] = 255 * hash(x + 0.5, y + 9.5);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** Snow, churned mud, puddles and rock, worked out for every pixel so edges stay crisp up close. */
const soilPaint = lit(new THREE.MeshLambertMaterial()), dim = soilPaint.onBeforeCompile;
soilPaint.onBeforeCompile = (sh, r) => {
  dim(sh, r);
  sh.uniforms.detail = { value: detailTexture() };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 soil; varying vec3 vSoil;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoil = soil;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    uniform sampler2D detail; varying vec3 vSoil;
    float soilMud, soilWet;`).replace('#include <color_fragment>', `#include <color_fragment>
    vec4 far = texture2D(detail, vSpot * 0.055), mid = texture2D(detail, vSpot * 0.21 + 0.37), fine = texture2D(detail, vSpot * 0.9);
    float rough = mid.r * 0.6 + far.r * 0.4;
    soilMud = smoothstep(0.42, 0.56, vSoil.x + (rough - 0.5) * 1.5 + (fine.r - 0.5) * 0.22);
    float slush = smoothstep(0.24, 0.5, vSoil.x + (rough - 0.5) * 1.5) * (1.0 - soilMud);
    soilWet = soilMud * (1.0 - smoothstep(0.33, 0.4, mid.b * 0.6 + far.r * 0.4 + (1.0 - vSoil.x) * 0.06 + vSoil.y * 0.08));
    vec3 snow = mix(vec3(0.80, 0.86, 0.91), vec3(0.62, 0.72, 0.82), smoothstep(0.35, 0.75, far.b)) * (0.94 + fine.g * 0.1);
    snow = mix(snow, vec3(0.44, 0.42, 0.41), slush * 0.55);
    vec3 mud = mix(vec3(0.115, 0.075, 0.048), vec3(0.235, 0.165, 0.11), fine.r * 0.65 + mid.r * 0.35) * (0.8 + fine.g * 0.35);
    mud = mix(mud, vec3(0.6, 0.66, 0.72), smoothstep(0.66, 0.74, fine.r * 0.55 + mid.b * 0.45) * 0.55);
    mud = mix(mud, mud * 0.6, vSoil.y);
    vec3 col = mix(snow, mud, soilMud);
    col = mix(col, vec3(0.16, 0.2, 0.24), soilWet * 0.85);
    vec3 stone = mix(vec3(0.2, 0.22, 0.24), vec3(0.36, 0.38, 0.4), fine.r) * (0.75 + mid.g * 0.5);
    col = mix(col, stone, smoothstep(0.35, 0.6, vSoil.z + (rough - 0.5) * 0.9));
    diffuseColor.rgb = col;`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    {
      // Lumps and ruts catch the low sun. Puddles stay flat.
      float e = 0.03, h0 = texture2D(detail, vSpot * 0.42).r, hx = texture2D(detail, (vSpot + vec2(e, 0.0)) * 0.42).r, hz = texture2D(detail, (vSpot + vec2(0.0, e)) * 0.42).r;
      float deep = mix(0.1, 0.3, soilMud) * (1.0 - soilWet);
      normal = normalize(normal - (viewMatrix * vec4((hx - h0) / e * deep, 0.0, (hz - h0) / e * deep, 0.0)).xyz);
    }`).replace('#include <opaque_fragment>', `
    { vec3 look = normalize(vViewPosition), sky = reflect(-look, normal);
      float shine = pow(clamp(1.0 - dot(normal, look), 0.0, 1.0), 2.0);
      outgoingLight += soilWet * (fogColor * (0.16 + shine * 0.9)) + (1.0 - soilMud) * step(0.985, texture2D(detail, vSpot * 0.35).a) * 0.18 * fogColor; }
    #include <opaque_fragment>`);
};

const matte = (colour: string) => lit(new THREE.MeshLambertMaterial({ color: colour, flatShading: true }));
const TIMBER = matte('#ffffff'), BULB = new THREE.MeshBasicMaterial({ color: '#ffd28a' });

export function buildGround(): THREE.Group {
  const group = new THREE.Group();
  const pad = 16, per = 3, gw = W + pad * 2, gh = H + pad * 2;
  const geo = new THREE.PlaneGeometry(gw, gh, gw * per, gh * per).rotateX(-Math.PI / 2).translate(W / 2 - 0.5, 0, H / 2 - 0.5);
  const pos = geo.attributes.position, soil = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getZ(i), trench = blend(x, y, 'trench'), top = mound(x, y);
    pos.setY(i, heightAt(x, y));
    soil[i * 3] = Math.min(1.1, (blend(x, y, 'mud') + trench * 1.3 + Math.max(0, -crater(x, y)) * 2.2) * (1 - Math.min(1, top * 2)));
    soil[i * 3 + 1] = THREE.MathUtils.smoothstep(trench, 0.4, 0.8);
    soil[i * 3 + 2] = top > 0.05 ? Math.min(1, top * 2) * (top > 0.8 ? 0.35 : 1) : 0;
  }
  geo.setAttribute('soil', new THREE.BufferAttribute(soil, 3)); geo.deleteAttribute('uv'); geo.computeVertexNormals();
  // Cut into blocks, so whatever is off screen is not drawn.
  const across = gw * per, faces = geo.index!.array, block = 24;
  for (let by = 0; by < gh * per; by += block) for (let bx = 0; bx < across; bx += block) {
    const index: number[] = [], used = new Map<number, number>(), at: number[] = [], face: number[] = [], kind: number[] = [];
    for (let y = by; y < Math.min(by + block, gh * per); y++) for (let x = bx; x < Math.min(bx + block, across); x++) for (let k = 0; k < 6; k++) {
      const i = faces[(y * across + x) * 6 + k];
      if (!used.has(i)) {
        used.set(i, used.size);
        at.push(pos.getX(i), pos.getY(i), pos.getZ(i)); face.push(geo.attributes.normal.getX(i), geo.attributes.normal.getY(i), geo.attributes.normal.getZ(i)); kind.push(soil[i * 3], soil[i * 3 + 1], soil[i * 3 + 2]);
      }
      index.push(used.get(i)!);
    }
    const piece = new THREE.BufferGeometry().setIndex(index), set = (name: string, list: number[]) => piece.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
    set('position', at); set('normal', face); set('soil', kind);
    const ground = new THREE.Mesh(piece, soilPaint);
    ground.receiveShadow = true;
    group.add(ground);
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3();
  type Lot = { at: THREE.Matrix4; c: string }[];
  const planks: Lot = [], boards: Lot = [], bags: Lot = [], rocks: Lot = [], grass: Lot = [], lamps: Lot = [];
  const put = (list: Lot, x: number, h: number, y: number, r: [number, number, number], s: [number, number, number], c: string) => list.push({ at: m.compose(v.set(x, h, y), q.setFromEuler(e.set(...r)), one.set(...s)).clone(), c });
  const WOOD = ['#7d6348', '#6c543c', '#8b7153', '#75604a'], CLOTH = ['#a08e69', '#8b7a57', '#93825f'];
  const pick = (list: string[], x: number, y: number) => list[Math.floor(hash(x * 3.1, y * 2.3) * list.length)];
  const taken = new Set([...field.walls, ...field.props, ...field.drops, ...field.farDrops].map((p) => idx(p.x, p.y)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (kindAt(x, y) !== 'trench') {
      // Small things on open ground. None of them block anyone.
      const near = Math.hypot(x - 5, y - 11) < 3.5 || kindAt(x, y) === 'hill' || taken.has(idx(x, y));
      const a = hash(x + 0.3, y + 7), ox = hash(x, y + 3) * 0.7 - 0.35, oy = hash(x + 5, y) * 0.7 - 0.35;
      if (!near && a < 0.07) put(rocks, x + ox, heightAt(x + ox, y + oy) - 0.02, y + oy, [0, a * 90, 0], [0.55 + a * 5, 0.5 + a * 5, 0.55 + a * 5], '#ffffff');
      else if (!near && a < 0.36) for (let k = 0; k < 2 + (a * 100) % 3; k++) { const gx = x + ox + hash(k, a) * 0.5 - 0.25, gy = y + oy + hash(a, k) * 0.5 - 0.25, z = 0.8 + hash(gx, gy) * 0.7; put(grass, gx, heightAt(gx, gy), gy, [0, gx * 9, 0], [z, z, z], '#ffffff'); }
      continue;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (kindAt(x + dx, y + dy) === 'trench') continue;
      const turn = dx ? 0 : Math.PI / 2;
      for (const k of [-0.33, 0, 0.33]) put(planks, x + dx * 0.5 + (dy ? k : 0), -0.24 + hash(x + k, y) * 0.12, y + dy * 0.5 + (dx ? k : 0), [(hash(k, x + y) - 0.5) * 0.08, turn, 0], [0.07, 0.62, 0.29], pick(WOOD, x + k, y + dx));
      put(planks, x + dx * 0.44, -0.2, y + dy * 0.44, [0, turn, 0], [0.09, 0.78, 0.09], '#5a4632');
      // Bags along the lip, with gaps where people climb out.
      if (hash(x + dx * 2, y + dy * 5) > 0.22 && !taken.has(idx(x + dx, y + dy))) for (const k of [-0.34, 0, 0.34]) {
        const bx = x + dx * 0.66 + (dy ? k : 0), by = y + dy * 0.66 + (dx ? k : 0);
        put(bags, bx, Math.max(-0.02, heightAt(x + dx * 0.95, y + dy * 0.95) + 0.0), by, [0, turn + (hash(bx, by) - 0.5) * 0.3, 0], [0.92, 0.9, 0.95], pick(CLOTH, bx, by));
      }
      if (hash(x * 1.3 + dx, y * 2.1 + dy) > 0.93) put(lamps, x + dx * 0.4, 0.05, y + dy * 0.4, [0, 0, 0], [1, 1, 1], '#ffffff');
    }
    const along = kindAt(x, y - 1) === 'trench' || kindAt(x, y + 1) === 'trench';
    for (const k of [-0.36, -0.12, 0.12, 0.36]) put(boards, x + (along ? 0 : k), -0.51, y + (along ? k : 0), [0, (along ? 0 : Math.PI / 2) + (hash(x + k, y) - 0.5) * 0.12, 0], [0.66, 0.06, 0.17], pick(WOOD, x + k, y * 1.7));
  }
  for (const [list, shape, material, shadow] of [
    [planks, new THREE.BoxGeometry(), TIMBER, true], [boards, new THREE.BoxGeometry(), TIMBER, false], [bags, bagGeometry(), paint, false],
    [rocks, rockGeometry(), paint, true], [grass, grassGeometry(), paint, false], [lamps, lampGeometry(), paint, true], [lamps, bulbGeometry(), BULB, false],
  ] as const) {
    for (let part = 0; part < 4; part++) {
      const some = list.filter((t) => Math.min(3, Math.max(0, Math.floor(t.at.elements[12] / (W / 4)))) === part);
      if (!some.length) continue;
      const mesh = new THREE.InstancedMesh(shape, material, some.length);
      some.forEach((t, i) => { mesh.setMatrixAt(i, t.at); if (material !== BULB) mesh.setColorAt(i, new THREE.Color(t.c)); });
      mesh.receiveShadow = true; mesh.castShadow = shadow;
      group.add(mesh);
    }
  }
  return group;
}
