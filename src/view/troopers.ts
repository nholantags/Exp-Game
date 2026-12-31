import * as THREE from 'three';
import type { UnitKind } from '../sim/config';
import { alive, type Unit } from '../sim/sim';
import { ball, beam, box, build, paint, rod, slab, type Part, type V3 } from './models';

// Joints. The model is drawn standing, facing +x, with its right side at +z.
const HIPS = 0, TORSO = 1, HEAD = 2, ARMS = 3, THIGH_L = 4, SHIN_L = 5, THIGH_R = 6, SHIN_R = 7, OFF = 8, KIT = 9;
const JOINTS: { at: V3; parent: number }[] = [
  { at: [0, 0.5, 0], parent: -1 }, { at: [0, 0.56, 0], parent: HIPS }, { at: [0, 0.92, 0], parent: TORSO }, { at: [0, 0.82, 0], parent: TORSO },
  { at: [0, 0.5, -0.105], parent: HIPS }, { at: [0, 0.29, -0.105], parent: THIGH_L }, { at: [0, 0.5, 0.105], parent: HIPS }, { at: [0, 0.29, 0.105], parent: THIGH_R },
  { at: [0, 0.82, -0.23], parent: TORSO }, { at: [0.3, 0.05, 0], parent: -1 },
];
const COLOURS: Record<UnitKind, [suit: string, plate: string, mark: string]> = {
  rifleman: ['#465348', '#8d9c8b', '#d9e2d4'], engineer: ['#5b4a3a', '#d98a3a', '#ffd08a'], sniper: ['#8e9ba3', '#dfe6e9', '#ffffff'],
  bombardier: ['#2f4157', '#6d90b3', '#cfe2f2'], heavy: ['#40352f', '#97806d', '#e8b45a'], medic: ['#8d9596', '#eef1ef', '#e8542f'],
};
const DARK = '#22272a', STEEL = '#4d555a', VISOR = '#8fe9f7', WEB = '#5c5646';

function parts(kind: UnitKind): Part[] {
  const [suit, plate, mark] = COLOURS[kind], big = kind === 'heavy' ? 1.18 : 1, out: Part[] = [];
  const add = (b: number, ...list: Part[]) => list.forEach((p) => out.push({ ...p, b }));
  add(HIPS,
    { g: slab(0.23, 0.15, 0.32), c: suit, p: [0, 0.52, 0] }, { g: slab(0.26, 0.07, 0.35), c: DARK, p: [0, 0.57, 0] },
    { g: slab(0.07, 0.13, 0.15), c: plate, p: [0.12, 0.49, 0] }, { g: slab(0.1, 0.12, 0.07), c: WEB, p: [0.03, 0.52, 0.19] }, { g: slab(0.1, 0.12, 0.07), c: WEB, p: [0.03, 0.52, -0.19] });
  add(TORSO,
    { g: slab(0.23, 0.2, 0.3), c: suit, p: [0, 0.66, 0] },
    { g: slab(0.31, 0.25, 0.4 * big, 0.07), c: plate, p: [0.01, 0.79, 0] }, { g: slab(0.08, 0.15, 0.27), c: suit, p: [0.15, 0.8, 0] },
    { g: slab(0.05, 0.05, 0.12), c: mark, p: [0.19, 0.84, -0.07] }, { g: slab(0.07, 0.1, 0.25), c: plate, p: [0.12, 0.66, 0] },
    { g: slab(0.18, 0.09, 0.22), c: DARK, p: [-0.01, 0.92, 0] },
    { g: slab(0.26, 0.17, 0.17 * big, 0.06), c: plate, p: [0, 0.86, 0.265 * big], r: [0.35, 0, 0] }, { g: slab(0.26, 0.17, 0.17 * big, 0.06), c: plate, p: [0, 0.86, -0.265 * big], r: [-0.35, 0, 0] },
    { g: slab(0.18, 0.035, 0.1), c: mark, p: [0, 0.95, 0.29 * big], r: [0.35, 0, 0] });
  add(HEAD,
    { g: ball(0.165, 2), c: plate, p: [-0.005, 1.06, 0], s: [1.08, 1, 0.95] }, { g: slab(0.1, 0.085, 0.235, 0.03), c: VISOR, p: [0.12, 1.055, 0] },
    { g: slab(0.13, 0.08, 0.2), c: suit, p: [0.09, 0.965, 0] }, { g: slab(0.3, 0.04, 0.07), c: mark, p: [-0.02, 1.215, 0] },
    { g: rod(0.045, 0.045, 0.035, 8), c: DARK, p: [0, 1.05, 0.165], r: [1.57, 0, 0] }, { g: rod(0.045, 0.045, 0.035, 8), c: DARK, p: [0, 1.05, -0.165], r: [1.57, 0, 0] });
  for (const [thigh, shin, z] of [[THIGH_L, SHIN_L, -0.105], [THIGH_R, SHIN_R, 0.105]] as const) {
    add(thigh, { g: beam([0, 0.51, z], [0, 0.28, z], 0.085, 0.07), c: suit }, { g: slab(0.08, 0.16, 0.13), c: plate, p: [0.055, 0.41, z] });
    add(shin,
      { g: beam([0, 0.3, z], [0, 0.07, z], 0.07, 0.06), c: suit }, { g: slab(0.11, 0.09, 0.13), c: plate, p: [0.045, 0.3, z] },
      { g: slab(0.07, 0.15, 0.12), c: plate, p: [0.055, 0.18, z] }, { g: slab(0.25, 0.085, 0.13), c: DARK, p: [0.045, 0.045, z] });
  }
  // Right arm and weapon move together. The left arm holds the weapon but can let go to throw.
  add(ARMS,
    { g: beam([0, 0.82, 0.23 * big], [-0.02, 0.65, 0.29], 0.06, 0.055), c: suit }, { g: beam([-0.02, 0.65, 0.29], [0.22, 0.67, 0.12], 0.055, 0.045), c: suit },
    { g: slab(0.17, 0.09, 0.09), c: plate, p: [0.08, 0.665, 0.225], r: [0, 0.6, 0] }, { g: slab(0.09, 0.08, 0.08), c: DARK, p: [0.24, 0.675, 0.1] });
  add(OFF,
    { g: beam([0, 0.82, -0.23 * big], [0.1, 0.65, -0.25], 0.06, 0.055), c: suit }, { g: beam([0.1, 0.65, -0.25], [0.4, 0.69, 0.02], 0.055, 0.045), c: suit },
    { g: slab(0.18, 0.09, 0.09), c: plate, p: [0.23, 0.675, -0.14], r: [0, -0.75, 0] }, { g: slab(0.09, 0.08, 0.08), c: DARK, p: [0.41, 0.69, 0.03] });
  const pack = (w: number, h: number, d: number, c: string) => add(TORSO, { g: slab(w, h, d, 0.04), c, p: [-0.16 - w / 2, 0.77, 0] });
  if (kind === 'rifleman') {
    pack(0.15, 0.32, 0.3, suit);
    add(TORSO, { g: rod(0.05, 0.05, 0.32), c: WEB, p: [-0.24, 0.98, 0], r: [1.57, 0, 0] });
    add(ARMS, { g: slab(0.42, 0.11, 0.07), c: STEEL, p: [0.32, 0.72, 0.07] }, { g: rod(0.022, 0.026, 0.3), c: DARK, p: [0.66, 0.73, 0.07], r: [0, 0, 1.57] },
      { g: slab(0.18, 0.12, 0.05), c: DARK, p: [0.07, 0.7, 0.07] }, { g: slab(0.07, 0.17, 0.045), c: DARK, p: [0.33, 0.61, 0.07], r: [0, 0, 0.2] }, { g: slab(0.15, 0.05, 0.05), c: DARK, p: [0.28, 0.805, 0.07] });
  } else if (kind === 'sniper') {
    pack(0.12, 0.28, 0.26, suit);
    // A ragged winter cloak.
    for (const [z, a] of [[-0.14, 0.12], [0, 0], [0.14, -0.12]]) add(TORSO, { g: slab(0.05, 0.52, 0.17), c: a ? '#cdd6da' : '#eef2f3', p: [-0.31, 0.66, z], r: [a, 0, -0.12] });
    add(HEAD, { g: ball(0.19, 1), c: '#e6ebed', p: [-0.05, 1.075, 0], s: [1, 1.02, 1.06] });
    add(ARMS, { g: slab(0.5, 0.09, 0.065), c: '#c6c2b2', p: [0.24, 0.71, 0.07] }, { g: rod(0.018, 0.026, 0.72), c: DARK, p: [0.84, 0.73, 0.07], r: [0, 0, 1.57] }, { g: rod(0.034, 0.034, 0.1), c: STEEL, p: [1.19, 0.73, 0.07], r: [0, 0, 1.57] },
      { g: rod(0.045, 0.038, 0.24, 8), c: DARK, p: [0.32, 0.82, 0.07], r: [0, 0, 1.57] }, { g: slab(0.02, 0.06, 0.06), c: VISOR, p: [0.45, 0.82, 0.07] });
  } else if (kind === 'heavy') {
    pack(0.24, 0.42, 0.42, '#5d5136');
    add(TORSO, { g: beam([-0.26, 0.64, 0.2], [0.14, 0.58, 0.24], 0.035), c: '#c49a4a' }, { g: slab(0.12, 0.22, 0.36, 0.04), c: plate, p: [0.17, 0.76, 0] });
    add(ARMS, { g: slab(0.36, 0.2, 0.17, 0.04), c: STEEL, p: [0.26, 0.66, 0.13] }, { g: slab(0.1, 0.05, 0.16), c: mark, p: [0.24, 0.78, 0.13] }, { g: rod(0.085, 0.085, 0.05, 8), c: DARK, p: [0.84, 0.66, 0.13], r: [0, 0, 1.57] });
    for (let k = 0; k < 5; k++) add(ARMS, { g: rod(0.021, 0.021, 0.5, 5), c: DARK, p: [0.67, 0.66 + Math.sin(k * 1.257) * 0.05, 0.13 + Math.cos(k * 1.257) * 0.05], r: [0, 0, 1.57] });
  } else if (kind === 'medic') {
    pack(0.19, 0.38, 0.36, '#e8542f');
    add(TORSO, { g: box(0.03, 0.22, 0.07), c: '#ffffff', p: [-0.36, 0.78, 0] }, { g: box(0.03, 0.07, 0.22), c: '#ffffff', p: [-0.36, 0.78, 0] }, { g: beam([-0.3, 0.95, 0.12], [-0.3, 1.32, 0.12], 0.012), c: DARK });
    add(ARMS, { g: slab(0.32, 0.1, 0.07), c: STEEL, p: [0.29, 0.72, 0.07] }, { g: rod(0.022, 0.026, 0.14), c: DARK, p: [0.5, 0.73, 0.07], r: [0, 0, 1.57] }, { g: slab(0.06, 0.13, 0.045), c: DARK, p: [0.31, 0.62, 0.07] });
  } else if (kind === 'engineer') {
    pack(0.18, 0.34, 0.32, '#8a5a2c');
    add(TORSO, { g: rod(0.065, 0.065, 0.36, 8), c: '#d8d2bf', p: [-0.38, 0.77, 0.09] }, { g: rod(0.065, 0.065, 0.36, 8), c: '#d8d2bf', p: [-0.38, 0.77, -0.09] }, { g: beam([-0.28, 0.6, -0.2], [-0.28, 1.12, -0.2], 0.02), c: '#7a5f42' }, { g: slab(0.03, 0.16, 0.13), c: STEEL, p: [-0.28, 1.16, -0.2] });
    add(ARMS, { g: slab(0.34, 0.13, 0.1), c: STEEL, p: [0.31, 0.72, 0.07] }, { g: rod(0.04, 0.05, 0.14, 8), c: '#d98a3a', p: [0.54, 0.73, 0.07], r: [0, 0, 1.57] }, { g: slab(0.06, 0.13, 0.05), c: DARK, p: [0.3, 0.61, 0.07] });
  } else {
    pack(0.16, 0.36, 0.34, suit);
    for (const z of [-0.12, 0, 0.12]) add(TORSO, { g: rod(0.05, 0.05, 0.24, 7), c: '#c9a24e', p: [-0.38, 0.76, z] }, { g: new THREE.ConeGeometry(0.05, 0.1, 7), c: '#7d5a30', p: [-0.38, 0.93, z] });
    add(ARMS, { g: slab(0.18, 0.08, 0.05), c: DARK, p: [0.34, 0.71, 0.08] });
    add(KIT, { g: rod(0.2, 0.22, 0.05, 10), c: DARK, p: [0.3, 0.04, 0] }, { g: beam([0.33, 0.07, 0], [0.72, 0.8, 0], 0.085, 0.075, 10), c: STEEL }, { g: beam([0.7, 0.76, 0], [0.73, 0.82, 0], 0.095, 0.095, 10), c: DARK }, { g: beam([0.5, 0.39, 0], [0.54, 0.46, 0], 0.1, 0.1, 10), c: '#6d90b3' },
      { g: beam([0.62, 0.6, 0], [0.86, 0.02, 0.2], 0.022), c: DARK }, { g: beam([0.62, 0.6, 0], [0.86, 0.02, -0.2], 0.022), c: DARK }, { g: beam([0.78, 0.22, -0.12], [0.78, 0.22, 0.12], 0.018), c: DARK });
  }
  return out;
}

const shapes = new Map<UnitKind, THREE.BufferGeometry>();
const shape = (kind: UnitKind) => { if (!shapes.has(kind)) shapes.set(kind, build(parts(kind))); return shapes.get(kind)!; };
const TIP: Record<UnitKind, number> = { rifleman: 0.84, sniper: 1.26, heavy: 0.96, medic: 0.6, engineer: 0.62, bombardier: 0.45 };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (from: number, to: number, dt: number, rate: number) => from + (to - from) * (1 - Math.exp(-dt * rate));

/** One trooper's body: runs, aims, kneels, throws, flinches, falls and gets back up. */
export class Trooper {
  readonly root = new THREE.Group();
  readonly ring: THREE.Mesh;
  private fig = new THREE.Group();
  private j: THREE.Bone[];
  private at: THREE.Vector3[];
  private stride = 0; private run = 0; private heading: number | null = null; private crouch = 0; private ready = 0; private aimFor = 0; private kick = 0; private toss = 0; private down = 0; private jolt = 0;
  private hp: number;
  private last: { x: number; y: number } | null = null;

  constructor(private u: Unit, accent: string) {
    this.hp = u.hp;
    this.j = JOINTS.map(() => new THREE.Bone());
    this.at = JOINTS.map(({ at, parent }) => new THREE.Vector3(...at).sub(parent < 0 ? new THREE.Vector3() : new THREE.Vector3(...JOINTS[parent].at)));
    const mesh = new THREE.SkinnedMesh(shape(u.kind), paint);
    JOINTS.forEach(({ parent }, i) => { this.j[i].position.copy(this.at[i]); (parent < 0 ? mesh : this.j[parent]).add(this.j[i]); });
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(this.j));
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    this.fig.add(mesh); this.fig.scale.setScalar(1.36);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: accent, depthTest: false, transparent: true }));
    this.ring.renderOrder = 4; this.ring.position.y = 0.05;
    this.root.add(this.fig, this.ring);
  }

  fired(heavy = false) { this.aimFor = 1.4; this.ready = 1; this.kick = heavy ? 1.8 : 1; }
  threw() { this.toss = 1; }
  /** Where shots leave the weapon. */
  muzzle(out: THREE.Vector3) { return this.j[ARMS].localToWorld(out.set(TIP[this.u.kind], -0.09, 0.07)); }
  dispose() { (this.fig.children[0] as THREE.SkinnedMesh).skeleton.dispose(); }

  pose(u: Unit, v: { x: number; y: number; f: number }, height: number, dt: number, clock: number) {
    this.u = u;
    this.root.position.set(v.x, height, v.y);
    const last = this.last ?? v, dx = v.x - last.x, dy = v.y - last.y, moved = Math.hypot(dx, dy), jumped = moved > 1;
    this.last = { x: v.x, y: v.y };
    if (u.hp < this.hp) this.jolt = 1;
    this.hp = u.hp;
    if (!dt && this.heading !== null && !jumped) return;

    // Legs follow the way they travel; the body follows the way they look.
    const speed = dt && !jumped ? moved / dt : 0, heading = this.heading ?? v.f;
    let want = v.f, back = 1;
    if (speed > 0.3) { want = Math.atan2(dy, dx); if (Math.abs(wrap(v.f - want)) > 1.9) { want += Math.PI; back = -1; } }
    this.heading = jumped ? v.f : heading + wrap(want - heading) * (1 - Math.exp(-dt * 10));
    const turning = Math.min(1, Math.abs(wrap(want - heading)) * 0.7);
    this.run = ease(this.run, Math.max(Math.min(1, speed / 1.7), speed < 0.3 ? turning * 0.35 : 0), dt, 12);
    this.stride += back * (speed > 0.3 ? moved * 4.3 : this.run * dt * 9);
    this.aimFor = Math.max(0, this.aimFor - dt);
    this.ready = ease(this.ready, this.aimFor > 0 ? 1 : 0, dt, 9);
    this.kick = Math.max(0, this.kick - dt * 9); this.jolt = Math.max(0, this.jolt - dt * 4); this.toss = Math.max(0, this.toss - dt * 1.7);
    const up = alive(u), still = speed < 0.3 && up;
    this.crouch = ease(this.crouch, !still ? 0 : u.repairing || u.kind === 'bombardier' ? 1 : u.kind === 'sniper' ? 0.95 : 0, dt, 7);
    this.down = up ? ease(this.down, 0, dt, 4) : Math.min(1, this.down + dt * 1.6);

    const j = this.j, r = this.run, c = this.crouch, sw = Math.sin(this.stride), cw = Math.cos(this.stride), d = this.down;
    const breath = Math.sin(clock * 1.9 + u.id * 2), work = u.repairing && up ? Math.sin(clock * 11) : 0;
    const buckle = Math.sin(Math.min(1, d * 1.8) * Math.PI) * 0.8, lie = THREE.MathUtils.smoothstep(d, 0.2, 1);
    j[HIPS].position.y = this.at[HIPS].y - 0.2 * c + Math.abs(cw) * 0.05 * r - 0.035 * r - buckle * 0.15;
    j[HIPS].rotation.set(sw * 0.05 * r, -sw * 0.14 * r, 0);
    j[THIGH_L].rotation.z = (sw * 0.78 + 0.16) * r + 1.42 * c + buckle; j[SHIN_L].rotation.z = -(Math.max(0, cw) * 1.25 + 0.18) * r - 1.42 * c - buckle * 1.6;
    j[THIGH_R].rotation.z = (-sw * 0.78 + 0.16) * r + 0.02 * c + buckle; j[SHIN_R].rotation.z = -(Math.max(0, -cw) * 1.25 + 0.18) * r - 1.5 * c - buckle * 1.6;
    const twist = THREE.MathUtils.clamp(-wrap(v.f - this.heading), -1.3, 1.3);
    j[TORSO].rotation.set(0, twist + sw * 0.16 * r * (1 - this.ready), -0.2 * r - 0.12 * c - work * 0.05 + this.kick * 0.06 + this.jolt * 0.28 + breath * 0.012);
    j[HEAD].rotation.set(0, still && !this.ready ? Math.sin(clock * 0.5 + u.id * 1.7) * 0.45 * (1 - c) : 0, 0.16 * r + 0.1 * c - breath * 0.01 - lie * 0.3);
    // Weapon low while running, up to shoot, and busy hands while building or healing.
    const lift = THREE.MathUtils.lerp(-0.38, 0.13, this.ready) + breath * 0.015 + sw * 0.07 * r - (u.repairing ? 0.45 : 0) + work * 0.16;
    j[ARMS].rotation.z = lift; j[ARMS].position.x = this.at[ARMS].x - this.kick * 0.06;
    const t = 1 - this.toss, throwing = this.toss > 0 ? (t < 0.35 ? (t / 0.35) * 3.6 : 3.6 * (1 - (t - 0.35) / 0.65) ** 2) : 0;
    j[OFF].rotation.z = lift + throwing - work * 0.3; j[OFF].position.x = this.at[OFF].x - this.kick * 0.06;
    // The mortar stands on the ground in a firing position and rides on the back on the move.
    const carry = 1 - c;
    j[KIT].position.set(this.at[KIT].x - carry * 0.62, this.at[KIT].y + carry * 0.42, carry * 0.05); j[KIT].rotation.z = carry * 0.75 + (c > 0.9 ? -this.kick * 0.05 : 0); j[KIT].scale.setScalar(1 - carry * 0.18);
    this.fig.rotation.set(0, -this.heading, 0); this.fig.rotateZ(lie * 1.45); this.fig.rotateY(lie * 0.4);
    this.fig.position.y = lie * 0.2;
  }
}
