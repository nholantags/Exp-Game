import * as THREE from 'three';
import { BUG } from '../sim/config';
import { isSeen, type State } from '../sim/sim';
import { heightAt } from './ground';
import { ball, beam, box, build, lit, type Part, type V3 } from './models';

const MAX = 260, BODIES = 110;

/** The bug, facing +x. Each piece says how it moves: 0 body, 1 upper leg, 2 lower leg, 3 claw, 4 jaw. */
function shape(): THREE.BufferGeometry {
  const shell = '#4a3029', plate = '#6b4630', edge = '#d29a4a', limb = '#2c211f', horn = '#e6d3ad', glow = '#d8ff5c';
  const list: { part: Part; kind: number; hip?: V3; knee?: V3; side?: number; beat?: number }[] = [];
  const body = (part: Part) => list.push({ part, kind: 0 });
  body({ g: ball(0.25), c: shell, p: [0.05, 0.44, 0], s: [1.25, 0.8, 1] });
  body({ g: ball(0.3), c: shell, p: [-0.42, 0.5, 0], s: [1.3, 0.85, 1] });
  // Overlapping back plates, each with a pale rim.
  for (const [x, y, w, tilt] of [[0.2, 0.6, 0.36, -0.25], [-0.04, 0.68, 0.46, -0.05], [-0.31, 0.73, 0.52, 0.12], [-0.58, 0.69, 0.46, 0.35], [-0.8, 0.58, 0.32, 0.65]]) {
    body({ g: box(0.3, 0.07, w), c: plate, p: [x, y, 0], r: [0, 0, tilt] });
    body({ g: box(0.05, 0.05, w * 1.04), c: edge, p: [x - 0.15 * Math.cos(tilt), y - 0.15 * Math.sin(tilt) + 0.025, 0], r: [0, 0, tilt] });
  }
  for (const [x, y, h] of [[-0.2, 0.84, 0.2], [-0.46, 0.83, 0.24], [-0.7, 0.72, 0.18]]) body({ g: new THREE.ConeGeometry(0.05, h, 4), c: horn, p: [x, y, 0], r: [0, 0, 0.6] });
  for (const z of [0.2, -0.2]) body({ g: ball(0.07, 0), c: glow, p: [-0.46, 0.55, z * 1.45], s: [1.6, 0.6, 0.5] });
  body({ g: ball(0.17), c: plate, p: [0.42, 0.47, 0], s: [1.3, 0.85, 1.05] });
  body({ g: box(0.26, 0.06, 0.3), c: edge, p: [0.43, 0.6, 0], r: [0, 0, -0.3] });
  for (const z of [1, -1]) {
    for (const [x, y] of [[0.57, 0.53], [0.52, 0.56]]) body({ g: new THREE.OctahedronGeometry(0.04), c: glow, p: [x, y, z * (x > 0.55 ? 0.07 : 0.135)] });
    const jaw: V3 = [0.54, 0.42, z * 0.09];
    list.push({ part: { g: beam(jaw, [0.76, 0.38, z * 0.17], 0.05, 0.035, 4, true), c: edge }, kind: 4, hip: jaw, side: z });
    list.push({ part: { g: beam([0.75, 0.38, z * 0.17], [0.93, 0.35, z * 0.04], 0.036, 0.006, 4, true), c: horn }, kind: 4, hip: jaw, side: z });
    const hook: V3 = [0.26, 0.5, z * 0.2], bend: V3 = [0.5, 0.86, z * 0.34];
    list.push({ part: { g: beam(hook, bend, 0.05, 0.045, 4, true), c: limb }, kind: 3, hip: hook, side: z });
    list.push({ part: { g: beam(bend, [0.86, 0.6, z * 0.27], 0.06, 0.03, 4, true), c: plate }, kind: 3, hip: hook, side: z });
    list.push({ part: { g: beam([0.85, 0.61, z * 0.27], [0.94, 0.26, z * 0.21], 0.035, 0.005, 4, true), c: horn }, kind: 3, hip: hook, side: z });
    // Six legs in a tripod gait: three on the ground while three swing.
    [0.12, -0.12, -0.36].forEach((x, k) => {
      const reach = [0.2, 0, -0.24][k], hip: V3 = [x, 0.44, z * 0.17], knee: V3 = [x + reach * 0.6, 0.76, z * 0.46], foot: V3 = [x + reach * 1.5, 0, z * 0.78], beat = (k + (z > 0 ? 0 : 1)) % 2 ? Math.PI : 0;
      list.push({ part: { g: beam(hip, knee, 0.055, 0.045, 4, true), c: limb }, kind: 1, hip, knee, side: z, beat });
      list.push({ part: { g: new THREE.OctahedronGeometry(0.065), c: plate, p: knee }, kind: 1, hip, knee, side: z, beat });
      list.push({ part: { g: beam(knee, foot, 0.05, 0.01, 4, true), c: limb }, kind: 2, hip, knee, side: z, beat });
    });
  }
  const geo = build(list.map((l) => l.part)), n = geo.attributes.position.count;
  const hip = new Float32Array(n * 3), knee = new Float32Array(n * 3), rig = new Float32Array(n * 3);
  let i = 0;
  for (const l of list) {
    const count = l.part.g.index?.count ?? l.part.g.attributes.position.count;
    for (let k = 0; k < count; k++, i++) { hip.set(l.hip ?? [0, 0, 0], i * 3); knee.set(l.knee ?? [0, 0, 0], i * 3); rig.set([l.kind, l.side ?? 0, l.beat ?? 0], i * 3); }
  }
  return geo.setAttribute('hip', new THREE.BufferAttribute(hip, 3)).setAttribute('knee', new THREE.BufferAttribute(knee, 3)).setAttribute('rig', new THREE.BufferAttribute(rig, 3));
}

/** Moves each piece on the graphics chip. `act` is stride, how fast it runs, bite and death, each per bug. */
function animate(sh: { vertexShader: string }) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
    attribute vec3 hip; attribute vec3 knee; attribute vec3 rig; attribute vec4 act;
    mat2 turn(float a) { float s = sin(a), c = cos(a); return mat2(c, s, -s, c); }`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
    float beat = act.x + rig.z, side = rig.y, go = act.y, strike = act.z, dead = act.w;
    if (rig.x > 0.5 && rig.x < 2.5) {
      float lift = max(0.0, cos(beat)) * go, curl = dead * 0.75;
      if (rig.x > 1.5) { transformed -= knee; transformed.yz = turn(side * (lift * 0.45 + curl * 1.7)) * transformed.yz; transformed += knee; }
      transformed -= hip;
      transformed.yz = turn(-side * (lift * 0.4 - curl * 0.2)) * transformed.yz;
      transformed.xz = turn(side * sin(beat) * 0.5 * go * side) * transformed.xz;
      transformed += hip;
    } else if (rig.x > 2.5 && rig.x < 3.5) {
      transformed -= hip;
      transformed.xy = turn(sin(act.x + side) * 0.1 * go + strike * 0.95 - dead * 0.7) * transformed.xy;
      transformed.xz = turn(-side * strike * 0.25) * transformed.xz;
      transformed += hip;
    } else if (rig.x > 3.5) {
      transformed -= hip;
      transformed.xz = turn(side * (0.12 + sin(act.x * 0.5) * 0.12 + max(0.0, strike) * 0.55)) * transformed.xz;
      transformed += hip;
    }`);
}

const skin = lit(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })), base = skin.onBeforeCompile;
skin.onBeforeCompile = (sh, r) => { base(sh, r); animate(sh); };
const shade = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
shade.onBeforeCompile = (sh) => animate(sh);

const Y = new THREE.Vector3(0, 1, 0);
interface Body { x: number; y: number; f: number; t: number; size: number; roll: number; spin: number }

/** Draws the living bugs and the bodies they leave behind. */
export class Swarm {
  readonly group = new THREE.Group();
  private live = this.pool(MAX);
  private dead = this.pool(BODIES);
  private bodies: Body[] = [];
  private next = 0;
  private gait = new Map<number, { x: number; y: number; beat: number; go: number }>();
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private e = new THREE.Euler();

  private pool(n: number) {
    const geo = shape(), act = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), mesh = new THREE.InstancedMesh(geo, skin, n);
    act.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('act', act);
    mesh.customDepthMaterial = shade; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
    for (let i = 0; i < n; i++) mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    this.group.add(mesh);
    return { mesh, act };
  }
  private tint(id: number) { const k = (id * 0.618) % 1; return new THREE.Color().setRGB(0.8 + k * 0.55, 0.8 + ((id * 0.37) % 1) * 0.3, 0.8 + (1 - k) * 0.35); }

  clear() { this.bodies = []; this.next = 0; this.gait.clear(); this.dead.mesh.count = 0; }

  died(at: { x: number; y: number }, facing: number) {
    const i = this.next++ % BODIES;
    this.bodies[i] = { x: at.x, y: at.y, f: facing, t: 0, size: 0.94 + Math.random() * 0.24, roll: Math.random() < 0.5 ? 1 : -1, spin: (Math.random() - 0.5) * 2 };
    this.dead.mesh.setColorAt(i, new THREE.Color(0.62, 0.62, 0.66)); this.dead.mesh.instanceColor!.needsUpdate = true;
    this.place(i, this.bodies[i]);
    this.dead.mesh.count = this.bodies.length;
  }
  private place(i: number, b: Body) {
    const k = Math.min(1, b.t / 0.55), over = 1 - (1 - k) ** 2;
    this.q.setFromAxisAngle(Y, -b.f + b.spin * over).multiply(this.q2.setFromEuler(this.e.set(b.roll * over * 2.75, 0, 0)));
    this.p.set(b.x - Math.cos(b.f) * over * 0.35, heightAt(b.x, b.y) + Math.sin(k * Math.PI) * 0.35 + over * 0.62, b.y - Math.sin(b.f) * over * 0.35);
    this.dead.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(b.size)));
    this.dead.act.setXYZW(i, b.t * 20 * (1 - k), 1 - k, 0, over);
    this.dead.mesh.instanceMatrix.needsUpdate = this.dead.act.needsUpdate = true;
  }

  draw(s: State, follow: (id: number, p: { x: number; y: number }, f: number) => { x: number; y: number; f: number }, dt: number) {
    let n = 0;
    for (const b of s.bugs) {
      if (b.delay > 0 || !isSeen(s, b) || n >= MAX) continue;
      const v = follow(b.id, b, b.facing), g = this.gait.get(b.id) ?? { x: v.x, y: v.y, beat: b.id * 1.3, go: 1 };
      const moved = Math.min(0.5, Math.hypot(v.x - g.x, v.y - g.y));
      if (dt) { g.beat += moved * 6.5; g.go += (Math.min(1, moved / dt / 1.1) - g.go) * (1 - Math.exp(-dt * 12)); g.x = v.x; g.y = v.y; }
      this.gait.set(b.id, g);
      // Rear up, then bring both claws down.
      const since = b.cooldown > 0 ? BUG.interval - b.cooldown : 9, strike = since < 0.14 ? 1 - (since / 0.14) * 1.8 : since < 0.4 ? -0.8 * (1 - (since - 0.14) / 0.26) : since < BUG.interval ? Math.max(0, (since - 0.5) / 0.3) : 0;
      const size = 0.94 + (b.id % 7) * 0.045, ux = Math.cos(v.f) * 0.45, uy = Math.sin(v.f) * 0.45, front = heightAt(v.x + ux, v.y + uy), rear = heightAt(v.x - ux, v.y - uy);
      const pitch = Math.atan2(front - rear, 0.9) + strike * 0.16 + Math.sin(g.beat * 2) * 0.035 * g.go, lunge = strike < 0 ? -strike * 0.2 : 0;
      this.q.setFromAxisAngle(Y, -v.f).multiply(this.q2.setFromEuler(this.e.set(Math.sin(g.beat) * 0.05 * g.go, 0, pitch)));
      this.p.set(v.x + ux * lunge, (front + rear) / 2 + Math.abs(Math.sin(g.beat)) * 0.035 * g.go, v.y + uy * lunge);
      this.live.mesh.setMatrixAt(n, this.m.compose(this.p, this.q, this.s.setScalar(size)));
      this.live.mesh.setColorAt(n, this.tint(b.id));
      this.live.act.setXYZW(n++, g.beat, g.go, strike, 0);
    }
    this.live.mesh.count = n;
    this.live.mesh.instanceMatrix.needsUpdate = this.live.mesh.instanceColor!.needsUpdate = this.live.act.needsUpdate = true;
    if (dt) this.bodies.forEach((b, i) => { if (b.t < 0.6) { b.t += dt; this.place(i, b); } });
    if (this.gait.size > 400) { const ids = new Set(s.bugs.map((b) => b.id)); for (const id of this.gait.keys()) if (!ids.has(id)) this.gait.delete(id); }
  }
}
