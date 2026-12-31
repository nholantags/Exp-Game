import * as THREE from 'three';
import { heightAt } from './ground';

const MAX = 900, DECALS = 140, TRACERS = 40;
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
interface Bit { p: THREE.Vector3; v: THREE.Vector3; life: number; span: number; size: number; drag: number; float: boolean }

/** Sparks, smoke, splats, tracers and blast light. All looks, no rules. */
export class Effects {
  readonly group = new THREE.Group();
  shake = 0;
  /** How bright smoke and dirt look, by the hour. Sparks and flames always glow. */
  daylight = 1;
  private bits: (Bit | null)[] = Array(MAX).fill(null);
  private next = 0;
  private splat = 0;
  private cubes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), MAX);
  private decals = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), DECALS);
  private tracers: { m: THREE.Mesh; life: number }[] = [];
  private flash = new THREE.PointLight('#ffb060', 0, 12, 1.5);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor() {
    const c = new THREE.Color('#fff');
    for (const mesh of [this.cubes, this.decals]) {
      mesh.frustumCulled = false;
      for (let i = 0; i < mesh.count; i++) { mesh.setMatrixAt(i, hidden); mesh.setColorAt(i, c); }
      this.group.add(mesh);
    }
    const glow = new THREE.MeshBasicMaterial({ color: '#fff0b8' });
    for (let i = 0; i < TRACERS; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.035, 0.035), glow);
      m.visible = false; this.group.add(m); this.tracers.push({ m, life: 0 });
    }
    this.group.add(this.flash);
  }

  burst(x: number, y: number, z: number, n: number, colour: string, o: { speed?: number; up?: number; size?: number; life?: number; float?: boolean; glow?: boolean } = {}) {
    const { speed = 2, up = 2.5, size = 0.07, life = 0.6, float = false } = o, c = new THREE.Color(colour).multiplyScalar(o.glow ? 1.5 : this.daylight);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed, i = this.next;
      this.next = (this.next + 1) % MAX;
      this.bits[i] = { p: new THREE.Vector3(x, y, z), v: new THREE.Vector3(Math.cos(a) * s, Math.random() * up, Math.sin(a) * s), life, span: life * (0.6 + Math.random() * 0.4), size: size * (0.6 + Math.random() * 0.8), drag: float ? 1.5 : 0.4, float };
      this.cubes.setColorAt(i, c);
    }
    this.cubes.instanceColor!.needsUpdate = true;
  }
  stain(x: number, z: number, r: number, colour: string) {
    const i = this.splat;
    this.splat = (this.splat + 1) % DECALS;
    this.decals.setMatrixAt(i, this.m.compose(new THREE.Vector3(x, heightAt(x, z) + 0.04, z), this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6), new THREE.Vector3(r, 1, r * (0.6 + Math.random() * 0.4))));
    this.decals.setColorAt(i, new THREE.Color(colour));
    this.decals.instanceMatrix.needsUpdate = this.decals.instanceColor!.needsUpdate = true;
  }
  tracer(a: THREE.Vector3, b: THREE.Vector3, heavy = false) {
    const t = this.tracers.find((v) => v.life <= 0);
    if (!t) return;
    const d = b.clone().sub(a);
    t.m.position.copy(a).addScaledVector(d, 0.5);
    t.m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.clone().normalize());
    t.m.scale.set(d.length(), heavy ? 2.2 : 1, heavy ? 2.2 : 1);
    t.m.visible = true; t.life = heavy ? 0.16 : 0.06;
    this.burst(a.x, a.y, a.z, 2, '#ffd27a', { speed: 1, up: 0.8, size: 0.07, life: 0.1, glow: true });
  }
  clear() {
    for (let i = 0; i < DECALS; i++) this.decals.setMatrixAt(i, hidden);
    this.decals.instanceMatrix.needsUpdate = true;
    this.bits.forEach((b) => { if (b) b.life = 0; });
  }
  flame(x: number, z: number, big: boolean) {
    const y = heightAt(x, z), r = big ? 0.5 : 0.8, a = Math.random() * 6.3, d = Math.random() * r;
    this.burst(x + Math.cos(a) * d, y + 0.1 + Math.random() * (big ? 0.9 : 0.1), z + Math.sin(a) * d, 1, Math.random() < 0.5 ? '#ff7a2a' : '#ffc14d', { speed: 0.4, up: 2.6, size: 0.21, life: 0.6, float: true, glow: true });
    if (Math.random() < 0.3) this.burst(x, y + (big ? 1.6 : 0.6), z, 1, '#3d3a39', { speed: 0.5, up: 1.6, size: 0.26, life: 1.6, float: true });
  }
  blast(x: number, z: number) {
    const y = heightAt(x, z);
    this.burst(x, y + 0.3, z, 16, '#ffb14d', { speed: 5, up: 5, size: 0.17, life: 0.35, glow: true });
    this.burst(x, y + 0.2, z, 18, '#4b3a2c', { speed: 4, up: 6, size: 0.12, life: 0.9 });
    this.burst(x, y + 0.4, z, 12, '#77716c', { speed: 1.6, up: 1.6, size: 0.34, life: 1.5, float: true });
    this.stain(x, z, 1.3, '#2e251f');
    this.flash.position.set(x, y + 1.2, z); this.flash.intensity = 60;
    this.shake = Math.max(this.shake, 0.22);
  }
  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      const b = this.bits[i];
      if (!b) continue;
      b.life -= dt;
      if (b.life <= b.span * 0.02) { this.bits[i] = null; this.cubes.setMatrixAt(i, hidden); continue; }
      b.v.y += (b.float ? 0.5 : -9) * dt;
      b.v.multiplyScalar(Math.max(0, 1 - b.drag * dt));
      b.p.addScaledVector(b.v, dt);
      const floor = heightAt(b.p.x, b.p.z) + 0.03;
      if (b.p.y < floor) { b.p.y = floor; b.v.set(0, 0, 0); }
      const s = b.size * Math.min(1, b.life / (b.span * 0.5));
      this.cubes.setMatrixAt(i, this.m.makeScale(s, s, s).setPosition(b.p));
    }
    this.cubes.instanceMatrix.needsUpdate = true;
    for (const t of this.tracers) if (t.life > 0 && (t.life -= dt) <= 0) t.m.visible = false;
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 260);
    this.shake = Math.max(0, this.shake - dt * 0.7);
  }
}
