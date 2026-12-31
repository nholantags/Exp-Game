import * as THREE from 'three';
import * as C from '../sim/config';
import { H, W, type Pt } from '../sim/grid';
import { CORE, type MapId } from '../sim/map';
import { alive, dropEvery, dropZone, flightOf, isSeen, sightOf, type GameEvent, type State, type Unit } from '../sim/sim';
import { Effects } from './fx';
import { buildGround, heightAt, useMap } from './ground';
import * as M from './models';

const MAX_BUGS = 260, MAX_BODIES = 90, ACCENT = '#ff5b34', SUPPLY = '#59d3e6';
const Y = new THREE.Vector3(0, 1, 0);

/** Light and colour for each hour. */
const SKY: Record<C.TimeOfDay, { sky: string; sun: string; power: number; from: [number, number, number]; fill: [string, string, number]; dark: number; lamp: string }> = {
  dawn: { sky: '#c9a9a6', sun: '#ffb08a', power: 2.3, from: [44, 13, 26], fill: ['#d9c4d6', '#6e5a55', 1.25], dark: 0.66, lamp: '#000000' },
  day: { sky: '#aab6c2', sun: '#ffd3a1', power: 2.7, from: [-4, 19, 32], fill: ['#d3e2f2', '#79614c', 1.5], dark: 0.75, lamp: '#000000' },
  dusk: { sky: '#6d5f7c', sun: '#ff8a4f', power: 2.1, from: [-18, 11, 24], fill: ['#9c9cc8', '#64505a', 1.5], dark: 0.58, lamp: '#0d0a06' },
  night: { sky: '#10182a', sun: '#8fb2ff', power: 0.75, from: [8, 24, 24], fill: ['#3f5688', '#1a1c26', 0.62], dark: 0.34, lamp: '#6a5234' },
};
/** Falling snow and how far off the haze starts. */
const AIR: Record<C.Weather, { flakes: number; fall: number; drift: number; haze: number; end: number }> = {
  clear: { flakes: 160, fall: 0.8, drift: 0.4, haze: 1.15, end: 2.9 }, snow: { flakes: 800, fall: 1.6, drift: 0.9, haze: 1.05, end: 2.4 },
  fog: { flakes: 60, fall: 0.5, drift: 0.3, haze: 0.6, end: 1.6 }, blizzard: { flakes: 1500, fall: 4, drift: 11, haze: 0.65, end: 1.75 },
};

interface Figure { root: THREE.Group; legs: THREE.Mesh[]; body: THREE.Mesh; ring: THREE.Mesh; stride: number; fallen: number }

/** Draws a State. Never changes it. */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(26, 1, 1, 160);
  readonly focus = { x: 17, y: 11 };
  /** How many tiles fit across the screen. */
  span = 27;
  calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private scene = new THREE.Scene();
  private fx = new Effects();
  private figures = new Map<number, Figure>();
  private bugs: THREE.InstancedMesh[];
  private bodies: THREE.InstancedMesh;
  private body = 0;
  private walls: THREE.InstancedMesh[];
  private props: { mesh: THREE.Mesh; down: number; debris: THREE.Mesh | null; hp: number; shake: number }[] = [];
  private crates = new Map<number, THREE.Object3D>();
  private grenades: THREE.Mesh[] = [];
  private ship = new THREE.Mesh(M.shipGeometry(), M.paint);
  private marker = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: SUPPLY, transparent: true, depthWrite: false }));
  private route = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.85, depthTest: false }));
  private goals: THREE.Mesh[] = [];
  private beacon = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), new THREE.MeshBasicMaterial({ color: ACCENT }));
  private snow: THREE.Points;
  private sun = new THREE.DirectionalLight();
  private fill = new THREE.HemisphereLight();
  private blaze = [0, 1].map(() => new THREE.PointLight('#ff8a3c', 0, 11, 1.3));
  private look = '';
  private ground: THREE.Group | null = null;
  private mapId: MapId | null = null;
  private sentries: THREE.Mesh[] = [];
  private strike = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, depthWrite: false, depthTest: false }));
  private air = AIR.clear;
  private smooth = new Map<number, { x: number; y: number; f: number }>();
  private clock = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    const s = this.scene;
    s.background = new THREE.Color();
    s.fog = new THREE.Fog('#aab6c2', 40, 100);
    const sun = this.sun;
    sun.target.position.set(20, 0, 10);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
    Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 20, bottom: -20, near: 1, far: 90 });
    s.add(this.fill, ...this.blaze, sun, sun.target, this.fx.group);

    const base = new THREE.Mesh(M.baseGeometry(), M.paint);
    base.position.set(CORE.x, heightAt(CORE.x, CORE.y), CORE.y);
    base.castShadow = base.receiveShadow = true;
    this.beacon.position.set(CORE.x - 0.5, base.position.y + 3.1, CORE.y - 0.4);
    s.add(base, this.beacon);

    const pool = (g: THREE.BufferGeometry, n: number) => {
      const mesh = new THREE.InstancedMesh(g, M.paint, n);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
      s.add(mesh);
      return mesh;
    };
    this.bugs = [pool(M.bugPose(0), MAX_BUGS), pool(M.bugPose(1), MAX_BUGS)];
    this.bodies = pool(M.bugPose(0), MAX_BODIES);
    this.walls = M.wallGeometries().map((g) => pool(g, 60));

    this.ship.castShadow = true; this.ship.visible = false;
    this.route.renderOrder = 5; this.route.frustumCulled = false;
    s.add(this.ship, this.marker, this.route, this.strike);
    for (let i = 0; i < 6; i++) {
      const goal = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.32, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false, transparent: true }));
      goal.renderOrder = 5; this.goals.push(goal); s.add(goal);
    }

    // Trees beyond the playable field, and falling snow.
    const far = pool(M.treeGeometry(), 90);
    for (let i = 0; i < 90; i++) {
      const a = i * 2.399, r = 1 + (i % 9) * 0.09, x = W / 2 + Math.cos(a) * (W / 2 + 3) * r, y = H / 2 + Math.sin(a) * (H / 2 + 3.5) * r;
      far.setMatrixAt(i, this.m.compose(new THREE.Vector3(x, heightAt(x, y) - 0.05, y), this.q.setFromAxisAngle(Y, a * 3), new THREE.Vector3().setScalar(0.9 + (i % 5) * 0.16)));
    }
    far.count = 90;
    const flakes = new Float32Array(1500 * 3).map((_, i) => Math.random() * (i % 3 === 1 ? 14 : 44));
    const fg = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(flakes, 3));
    this.snow = new THREE.Points(fg, new THREE.PointsMaterial({ color: '#fff', size: 0.1, transparent: true, opacity: 0.85 }));
    this.snow.frustumCulled = false;
    s.add(this.snow);
  }

  /** Sets the light and weather, when they change. */
  private setSky(s: State) {
    if (this.look === s.time + s.weather) return;
    this.look = s.time + s.weather;
    const k = SKY[s.time], grey = s.weather === 'fog' || s.weather === 'blizzard';
    this.air = AIR[s.weather];
    const sky = new THREE.Color(k.sky);
    (this.scene.background as THREE.Color).copy(sky); this.scene.fog!.color.copy(sky);
    this.sun.color.set(k.sun); this.sun.intensity = k.power * (grey ? 0.55 : 1); this.sun.position.set(...k.from);
    this.fill.color.set(k.fill[0]); this.fill.groundColor.set(k.fill[1]); this.fill.intensity = k.fill[2] * (grey ? 1.2 : 1);
    this.fx.daylight = { dawn: 0.8, day: 1, dusk: 0.6, night: 0.3 }[s.time];
    M.sight.dark.value = k.dark; M.sight.lamp.value.set(k.lamp);
    this.snow.geometry.setDrawRange(0, this.air.flakes);
    (this.snow.material as THREE.PointsMaterial).opacity = s.time === 'night' ? 0.5 : 0.85;
  }

  /** Clears everything left over from an earlier stage. */
  reset(s: State) {
    if (this.mapId !== s.rules.map) {
      this.mapId = s.rules.map;
      useMap(this.mapId);
      if (this.ground) { this.scene.remove(this.ground); this.ground.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); }
      this.ground = buildGround();
      this.scene.add(this.ground);
    }
    this.fx.clear();
    for (const g of this.sentries) this.scene.remove(g);
    this.sentries = [];
    for (const p of this.props) { this.scene.remove(p.mesh); if (p.debris) this.scene.remove(p.debris); }
    const geo = { tree: M.treeGeometry(), wreck: M.wreckGeometry(), crates: M.cratesGeometry() };
    this.props = s.props.map((p, i) => {
      const mesh = new THREE.Mesh(geo[p.kind], M.paint);
      mesh.position.set(p.x, heightAt(p.x, p.y) - 0.03, p.y); mesh.rotation.y = i * 2.4;
      mesh.scale.setScalar(p.kind === 'tree' ? 0.95 + (i % 4) * 0.1 : 1.1);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      return { mesh, down: 0, debris: null, hp: p.hp, shake: 0 };
    });
    for (const f of this.figures.values()) this.scene.remove(f.root);
    this.figures.clear(); this.smooth.clear();
    for (const u of s.units) this.figures.set(u.id, this.figure(u));
    this.body = this.bodies.count = 0;
  }

  private figure(u: Unit): Figure {
    const { body: g, leg } = M.trooperParts(u.kind), root = new THREE.Group(), body = new THREE.Mesh(g, M.paint);
    const legs = [0.12, -0.12].map((z) => { const l = new THREE.Mesh(leg, M.paint); l.position.set(0, 0.52, z); l.castShadow = true; return l; });
    body.castShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false, transparent: true }));
    ring.renderOrder = 4;
    const fig = new THREE.Group();
    fig.add(body, ...legs); fig.scale.setScalar(1.36);
    root.add(fig, ring);
    this.scene.add(root);
    return { root, legs, body, ring, stride: 0, fallen: 0 };
  }

  /** Turns what just happened into sparks, splats and smoke. */
  show(events: GameEvent[]) {
    const fx = this.fx;
    for (const e of events) {
      if (e.kind === 'shot') {
        const d = Math.hypot(e.to.x - e.from.x, e.to.y - e.from.y) || 1, ux = (e.to.x - e.from.x) / d, uy = (e.to.y - e.from.y) / d;
        const a = new THREE.Vector3(e.from.x + ux * 0.75, heightAt(e.from.x, e.from.y) + 0.8, e.from.y + uy * 0.75), b = new THREE.Vector3(e.to.x, heightAt(e.to.x, e.to.y) + (e.hit ? 0.45 : 0.05), e.to.y);
        fx.tracer(a, b, e.heavy);
        fx.burst(b.x, b.y, b.z, 3, e.hit ? '#9ccf3f' : '#dfe6ea', { speed: 1.6, up: 1.8, size: 0.06, life: 0.35 });
      } else if (e.kind === 'blast') fx.blast(e.at.x, e.at.y);
      else if (e.kind === 'mortar') { const y = heightAt(e.from.x, e.from.y); fx.burst(e.from.x + 0.3, y + 1, e.from.y, 10, '#d8d4cc', { speed: 1.2, up: 2.4, size: 0.2, life: 0.8, float: true }); }
      else if (e.kind === 'bugDied') {
        const y = heightAt(e.at.x, e.at.y);
        fx.burst(e.at.x, y + 0.4, e.at.y, 9, '#93c53a', { speed: 2.4, up: 3, size: 0.1, life: 0.7 });
        fx.stain(e.at.x, e.at.y, 0.55, '#5f7a24');
        this.q.setFromAxisAngle(Y, -e.facing).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * (0.85 + Math.random() * 0.3)));
        this.bodies.setMatrixAt(this.body % MAX_BODIES, this.m.compose(new THREE.Vector3(e.at.x, y + 0.5, e.at.y), this.q, new THREE.Vector3(0.95, 0.8, 0.95)));
        this.body++; this.bodies.count = Math.min(this.body, MAX_BODIES); this.bodies.instanceMatrix.needsUpdate = true;
      } else if (e.kind === 'bite') fx.burst(e.at.x, heightAt(e.at.x, e.at.y) + 0.6, e.at.y, 3, '#d9d0bd', { speed: 1.5, up: 1.5, size: 0.06, life: 0.3 });
      else if (e.kind === 'wallDown' || e.kind === 'propDown') fx.burst(e.at.x, heightAt(e.at.x, e.at.y) + 0.4, e.at.y, 14, '#8a775a', { speed: 2.6, up: 3, size: 0.12, life: 0.9 });
      else if (e.kind === 'crateLanded') { fx.burst(e.at.x, heightAt(e.at.x, e.at.y) + 0.1, e.at.y, 22, '#eef3f6', { speed: 4.5, up: 1.2, size: 0.2, life: 0.9, float: true }); fx.shake = Math.max(fx.shake, 0.08); }
      else if (e.kind === 'supplied') fx.burst(e.at.x, heightAt(e.at.x, e.at.y) + 0.8, e.at.y, 8, SUPPLY, { speed: 1, up: 2.6, size: 0.07, life: 0.7 });
      else if (e.kind === 'unitUp') { const u = this.smooth.get(e.id); if (u) fx.burst(u.x, heightAt(u.x, u.y) + 0.4, u.y, 14, '#8df0a0', { speed: 1.4, up: 3, size: 0.08, life: 0.8, glow: true }); }
      else if (e.kind === 'sentry') fx.burst(e.at.x, heightAt(e.at.x, e.at.y) + 0.3, e.at.y, 8, '#ffe08a', { speed: 2, up: 2, size: 0.06, life: 0.4, glow: true });
      else if (e.kind === 'unitDown') { const u = this.smooth.get(e.id); if (u) fx.stain(u.x, u.y, 0.6, '#6d1f18'); }
    }
  }

  draw(s: State, selected: number[], dt: number, running: boolean) {
    this.clock += dt;
    this.setSky(s);
    this.drawSight(s, dt, running);
    const move = running ? dt : 0;
    this.drawUnits(s, selected, move);
    this.drawBugs(s, move);
    this.drawBase(s, move);
    this.drawSupplies(s);
    this.fx.update(move);
    const flakes = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < flakes.count; i++) {
      flakes.setY(i, (flakes.getY(i) + 14 - dt * this.air.fall * (1 + (i % 5) * 0.2)) % 14);
      flakes.setX(i, (flakes.getX(i) + dt * this.air.drift * (1 + (i % 3) * 0.2)) % 44);
    }
    flakes.needsUpdate = true;
    this.snow.position.set(this.focus.x - 22, 0, this.focus.y - 20);
    this.aim();
    this.renderer.render(this.scene, this.camera);
  }

  /** Lights up what the squad can see, and keeps the fires burning. */
  private drawSight(s: State, dt: number, running: boolean) {
    const spots = M.sight.spots.value;
    let n = 0;
    const add = (x: number, y: number, r: number) => { if (n < spots.length) spots[n++].set(x, y, r); };
    for (const u of s.units) if (alive(u)) { const v = this.smooth.get(u.id) ?? u; add(v.x, v.y, sightOf(s, u)); }
    add(CORE.x, CORE.y, 4.5);
    for (const f of s.fires) add(f.x, f.y, C.FIRE.light);
    while (n < spots.length) spots[n++].z = 0;
    const biggest = [...s.fires].sort((a, b) => b.left - a.left);
    this.blaze.forEach((l, i) => {
      const f = biggest[i];
      l.intensity = f ? Math.min(1, f.left) * (13 + Math.sin(this.clock * 17 + i * 3) * 3) : 0;
      if (f) l.position.set(f.x, heightAt(f.x, f.y) + 1.3, f.y);
    });
    if (running) for (const f of s.fires) if (Math.random() < dt * 55) this.fx.flame(f.x, f.y, f.left > C.FIRE.crater || s.props.some((p) => p.x === f.x && p.y === f.y));
  }

  private follow(id: number, p: Pt, facing: number, dt: number) {
    let v = this.smooth.get(id);
    if (!v || Math.hypot(v.x - p.x, v.y - p.y) > 3) { v = { x: p.x, y: p.y, f: facing }; this.smooth.set(id, v); }
    const k = 1 - Math.exp(-dt * 16);
    v.x += (p.x - v.x) * k; v.y += (p.y - v.y) * k;
    v.f += Math.atan2(Math.sin(facing - v.f), Math.cos(facing - v.f)) * (1 - Math.exp(-dt * 11));
    return v;
  }

  private drawUnits(s: State, selected: number[], dt: number) {
    const line: number[] = [];
    this.goals.forEach((g) => { g.visible = false; });
    s.units.forEach((u, k) => {
      const f = this.figures.get(u.id);
      if (!f) return;
      if (s.phase === 'deploy') this.smooth.delete(u.id);
      const v = this.follow(u.id, u, u.facing, dt), fig = f.root.children[0];
      f.root.position.set(v.x, heightAt(v.x, v.y), v.y);
      f.stride += u.moving ? dt * 11 : 0;
      const swing = u.moving ? Math.sin(f.stride) * 0.65 : 0;
      f.legs[0].rotation.z = swing; f.legs[1].rotation.z = -swing;
      f.body.position.y = u.moving ? Math.abs(Math.cos(f.stride)) * 0.05 : u.repairing ? Math.sin(this.clock * 14) * 0.03 : 0;
      f.fallen = alive(u) ? 0 : Math.min(1, f.fallen + dt * 3);
      fig.rotation.set(0, -v.f, 0); fig.rotateZ(f.fallen * 1.5); fig.position.y = f.fallen * 0.15;
      f.ring.visible = alive(u) && selected.includes(u.id);
      f.ring.position.y = 0.05;
      if (u.repairing && dt && Math.random() < 0.35) this.fx.burst(v.x + Math.cos(u.facing) * 0.9, heightAt(v.x, v.y) + 0.6, v.y + Math.sin(u.facing) * 0.9, 2, u.kind === 'medic' ? '#8df0a0' : '#ffe08a', { speed: 1.4, up: 1.8, size: 0.05, life: 0.3, glow: true });
      if (f.ring.visible && u.path.length) {
        let a: Pt = v;
        for (const p of u.path) { line.push(a.x, heightAt(a.x, a.y) + 0.15, a.y, p.x, heightAt(p.x, p.y) + 0.15, p.y); a = p; }
        this.goals[k].visible = true;
        this.goals[k].position.set(a.x, heightAt(a.x, a.y) + 0.1, a.y);
      }
    });
    this.route.geometry.dispose();
    this.route.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    this.route.visible = line.length > 0;
  }

  private drawBugs(s: State, dt: number) {
    const n = [0, 0], up = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const b of s.bugs) {
      if (b.delay > 0 || !isSeen(s, b)) continue;
      const v = this.follow(b.id, b, b.facing, dt), pose = Math.floor(s.t * 9 + b.id * 0.37) % 2;
      if (n[pose] >= MAX_BUGS) continue;
      const bob = Math.sin(s.t * 18 + b.id) * 0.03;
      this.bugs[pose].setMatrixAt(n[pose]++, this.m.compose(up.set(v.x, heightAt(v.x, v.y) + bob, v.y), this.q.setFromAxisAngle(Y, -v.f), one.setScalar(0.92 + (b.id % 5) * 0.05)));
    }
    this.bugs.forEach((mesh, i) => { mesh.count = n[i]; mesh.instanceMatrix.needsUpdate = true; });
    if (this.smooth.size > 400) { const live = new Set([...s.bugs, ...s.units].map((o) => o.id)); for (const id of this.smooth.keys()) if (!live.has(id)) this.smooth.delete(id); }
  }

  private drawBase(s: State, dt: number) {
    const n = [0, 0, 0];
    for (const w of s.walls) {
      const k = w.hp <= 0 ? 2 : w.hp < C.WALL_HP * 0.6 ? 1 : 0;
      this.walls[k].setMatrixAt(n[k]++, this.m.makeTranslation(w.x, heightAt(w.x, w.y) - 0.03, w.y));
    }
    this.walls.forEach((mesh, i) => { mesh.count = n[i]; mesh.instanceMatrix.needsUpdate = true; });
    this.beacon.visible = Math.sin(this.clock * (s.core < C.CORE_HP * 0.35 ? 12 : 3)) > -0.2;
    s.props.forEach((p, i) => {
      const v = this.props[i];
      if (p.hp < v.hp) v.shake = 0.25;
      v.hp = p.hp;
      v.shake = Math.max(0, v.shake - dt);
      if (p.hp <= 0) {
        v.down = Math.min(1, v.down + dt * 1.8);
        if (p.kind !== 'tree' && !v.debris) { v.debris = new THREE.Mesh(M.debrisGeometry(), M.paint); v.debris.position.copy(v.mesh.position); v.debris.receiveShadow = true; this.scene.add(v.debris); v.mesh.visible = false; }
      }
      const lean = p.hp <= 0 ? v.down * v.down * 1.5 : Math.sin(v.shake * 60) * v.shake * 0.25;
      v.mesh.rotation.set(0, i * 2.4, 0); v.mesh.rotateZ(lean);
    });
  }

  private drawSupplies(s: State) {
    const wait = s.nextDrop - s.t, coming = s.phase === 'fight' && wait < C.DROP.warning;
    const at = dropZone(s), ground = heightAt(at.x, at.y);
    this.marker.visible = coming;
    if (coming) {
      const pulse = (this.clock * 1.2) % 1;
      this.marker.position.set(at.x, ground + 0.12, at.y); this.marker.scale.setScalar(0.5 + pulse * 1.1);
      (this.marker.material as THREE.MeshBasicMaterial).opacity = 1 - pulse * 0.8;
    }
    // The ship flies in before a drop and leaves after it.
    const since = s.t - (s.nextDrop - dropEvery(s)), leaving = s.drops > 0 && since < 5;
    this.ship.visible = coming || leaving;
    if (coming) { const k = Math.max(0, wait / C.DROP.warning); this.ship.position.set(at.x - 32 * k * k, ground + 1.7 + 7 * k, at.y); this.ship.rotation.set(0, 0, 0.12 * k); }
    else if (leaving) { const z = dropZone({ ...s, drops: s.drops - 1 }), k = since / 5; this.ship.position.set(z.x - 36 * k * k, heightAt(z.x, z.y) + 1.7 + 9 * k, z.y); this.ship.rotation.set(0, Math.PI * Math.min(1, k * 2), 0.12); }

    for (const [id, o] of this.crates) if (!s.crates.some((c) => c.id === id)) { this.scene.remove(o); this.crates.delete(id); }
    for (const c of s.crates) if (!this.crates.has(c.id)) {
      const o = new THREE.Mesh(M.supplyGeometry(), M.paint);
      o.castShadow = true; o.position.set(c.x, heightAt(c.x, c.y), c.y); o.rotation.y = c.id;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.16, 5, 8, 1, true).translate(0, 2.7, 0), new THREE.MeshBasicMaterial({ color: SUPPLY, transparent: true, opacity: 0.45, depthWrite: false }));
      o.add(beam); this.scene.add(o); this.crates.set(c.id, o);
    }
    s.sentries.forEach((g, i) => {
      if (!this.sentries[i]) { const m = new THREE.Mesh(M.sentryGeometry(), M.paint); m.castShadow = true; m.scale.setScalar(1.25); this.scene.add(m); this.sentries.push(m); }
      const m = this.sentries[i];
      m.position.set(g.x, heightAt(g.x, g.y) - (alive(g) ? 0 : 0.35), g.y);
      m.rotation.set(0, -g.facing, 0); if (!alive(g)) m.rotateX(0.9);
    });
    const due = s.grenades.filter((g) => g.t < 0);
    this.strike.visible = due.length > 0;
    if (due.length) {
      const y = due.reduce((a, g) => a + g.y, 0) / due.length;
      this.strike.position.set(due[0].x, heightAt(due[0].x, y) + 0.2, y); this.strike.scale.set(2, 1, 4.6).multiplyScalar(0.9 + Math.sin(this.clock * 12) * 0.08);
    }
    while (this.grenades.length < s.grenades.length) { const g = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 1), new THREE.MeshLambertMaterial({ color: '#2b3322' })); g.castShadow = true; this.grenades.push(g); this.scene.add(g); }
    this.grenades.forEach((mesh, i) => {
      const g = s.grenades[i];
      mesh.visible = !!g && g.t >= 0;
      if (!g || g.t < 0) return;
      const k = Math.min(1, g.t / flightOf(g)), x = g.fromX + (g.x - g.fromX) * k, y = g.fromY + (g.y - g.fromY) * k;
      mesh.position.set(x, heightAt(x, y) + 0.9 * (1 - k) + Math.sin(k * Math.PI) * (g.shell ? 9 : 2), y); mesh.scale.setScalar(g.shell ? 1.7 : 1);
    });
  }

  // ---- camera ----------------------------------------------------------------------------------

  resize(w: number, h: number) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.clamp();
  }
  /** Keeps the view on the battlefield and the zoom in a useful range. */
  clamp() {
    const tall = this.camera.aspect < 1;
    this.span = Math.min(tall ? 24 : 42, Math.max(tall ? 7 : 12, this.span));
    this.focus.x = Math.min(W - 3, Math.max(3, this.focus.x));
    this.focus.y = Math.min(H - 1, Math.max(1, this.focus.y));
  }
  aim() {
    const d = this.span / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect), pitch = 0.88;
    const j = this.calm ? 0 : this.fx.shake, n = () => (Math.random() - 0.5) * j;
    this.camera.position.set(this.focus.x + n(), Math.sin(pitch) * d + n(), this.focus.y + Math.cos(pitch) * d);
    this.camera.lookAt(this.focus.x, 0, this.focus.y);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = d * this.air.haze; fog.far = d * this.air.end;
    this.camera.updateMatrixWorld();
  }
  /** The spot on the ground under a point on the screen. */
  pick(px: number, py: number, exact = false): Pt {
    const el = this.renderer.domElement, ray = new THREE.Raycaster(), out = new THREE.Vector3();
    ray.setFromCamera(new THREE.Vector2((px / el.clientWidth) * 2 - 1, 1 - (py / el.clientHeight) * 2), this.camera);
    // Hills and trenches shift the spot a little, so settle on the real ground height.
    for (let k = 0, h = 0; k < (exact ? 4 : 1); k++, h = heightAt(out.x, out.z)) ray.ray.intersectPlane(new THREE.Plane(Y, -h), out);
    return { x: out.x, y: out.z };
  }
  /** Where a spot on the battlefield appears on the screen. */
  project(p: Pt, lift = 0): Pt {
    const el = this.renderer.domElement, v = new THREE.Vector3(p.x, heightAt(p.x, p.y) + lift, p.y).project(this.camera);
    return { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight };
  }
}
