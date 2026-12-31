import './style.css';
import * as C from './sim/config';
import { H, W, dist, idx, type Pt } from './sim/grid';
import { CORE, GROUND } from './sim/map';
import { decode, encode } from './sim/save';
import { alive, dropZone, isSeen, newGame, orderClear, orderGrenade, orderMortar, orderMove, orderRepair, startFight, step, timeLeft, type GameEvent, type State, type Unit } from './sim/sim';
import { listen } from './ui/input';
import { Sound } from './ui/sound';
import { World } from './view/world';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = 'last-drop-stage';
const store = {
  read: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  write: (v: string | null) => { try { if (v === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch { /* playing without a save is fine */ } },
};

const field = $<HTMLCanvasElement>('field'), world = new World(field), sound = new Sound();
let s: State = newGame(Date.now() % 1e9);
let screen: 'title' | 'play' | 'paused' | 'over' = 'title';
let selected: number[] = [1], armed = false, hinted = new Set<string>();

// ---- panels ----------------------------------------------------------------------------------------

const TIMES: [C.TimeOfDay, string][] = [['dawn', 'Dawn'], ['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night']];
const SKIES: [C.Weather, string][] = [['clear', 'Clear'], ['snow', 'Snow'], ['fog', 'Fog'], ['blizzard', 'Blizzard']];
let time: C.TimeOfDay = 'day', weather: C.Weather = 'clear';
/** One row of choices; picking one shows it on the field behind the panel. */
function choices<T extends string>(id: string, list: [T, string][], now: () => T, set: (v: T) => void) {
  const draw = () => $(id).replaceChildren(...list.map(([v, label]) => {
    const b = document.createElement('button');
    b.textContent = label; b.setAttribute('aria-pressed', `${v === now()}`);
    b.onclick = () => { set(v); s.time = time; s.weather = weather; draw(); };
    return b;
  }));
  draw();
}
const fresh = () => newGame(Date.now() % 1e9, time, weather);

function panel(o: { title: string; text: string; main: string; alt?: string; list?: [string, string][]; held?: boolean; pick?: boolean }) {
  $('picks').hidden = !o.pick;
  $('ptitle').textContent = o.title; $('ptext').textContent = o.text;
  $('main').textContent = o.main; $('alt').textContent = o.alt ?? ''; $('alt').hidden = !o.alt;
  $('plist').replaceChildren(...(o.list ?? []).map(([k, v]) => { const li = document.createElement('li'), b = document.createElement('b'); b.textContent = v; li.append(k, b); return li; }));
  $('panel').className = o.held ? 'held' : ''; $('panel').hidden = false;
}
let toastTimer = 0;
function toast(text: string, bad = false, seconds = 3.5) {
  const t = $('toast');
  t.textContent = text; t.className = `on${bad ? ' bad' : ''}`;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { t.className = ''; }, seconds * 1000);
}
const once = (key: string, text: string) => { if (!hinted.has(key)) { hinted.add(key); toast(text, false, 6); } };

function begin(state: State) {
  s = state; world.reset(s); selected = [1]; armed = false; screen = 'play';
  world.focus.x = world.camera.aspect < 1 ? 20 : 17; world.focus.y = 11; world.span = world.camera.aspect < 1 ? 12 : 27; world.clamp();
  $('panel').hidden = true; $('hud').hidden = false;
  if (s.phase === 'deploy') toast('Tap a trooper, then tap where to place them. Press Start when ready.', false, 12);
}
let saved = decode(store.read());
if (saved) s = saved;
/** The opening screen, with the hour and weather to choose from. */
function title() {
  screen = 'title'; saved = null; armed = false; $('hud').hidden = true;
  s = fresh(); world.reset(s);
  panel({ title: 'Last Drop', text: 'Hold the trench line for four minutes. Ammo runs out, walls break, and the drop ship only comes so often.', main: 'Deploy the squad', pick: true });
}
choices('times', TIMES, () => time, (v) => { time = v; });
choices('skies', SKIES, () => weather, (v) => { weather = v; });
if (saved) { world.reset(saved); panel({ title: 'Last Drop', text: 'Your stage is saved exactly where you left it.', main: 'Continue', alt: 'Start over' }); }
else title();

function pause() {
  if (screen !== 'play' || s.phase !== 'fight') { save(); return; }
  screen = 'paused'; save();
  panel({ title: 'Paused', text: 'You can still give orders.', main: 'Resume', alt: 'Start over', held: true });
}
function save() { if ((s.phase === 'fight' || s.phase === 'deploy') && screen !== 'title') store.write(encode(s)); }
function resume() { if (screen === 'paused') { screen = 'play'; $('panel').hidden = true; } }
function finish() {
  screen = 'over'; store.write(null); $('hud').hidden = true;
  const won = s.phase === 'won', up = s.units.filter(alive).length;
  panel({
    title: won ? 'Line held' : s.core <= 0 ? 'Base lost' : 'Squad down',
    text: won ? 'The swarm is pulling back. The trench is still yours.' : `You held for ${clock(s.t)}. Move early, and send someone to every drop.`,
    main: 'Play again', list: [['Bugs killed', `${s.kills}`], ['Troopers standing', `${up} of ${s.units.length}`], ['Base', `${Math.ceil((s.core / C.CORE_HP) * 100)}%`]],
  });
}
$('main').onclick = () => {
  sound.wake();
  if (screen === 'title') begin(saved ?? s); else if (screen === 'paused') resume(); else title();
};
$('alt').onclick = () => { sound.wake(); store.write(null); title(); };
$('pause').onclick = () => (screen === 'paused' ? resume() : pause());
$('sound').onclick = () => { sound.on = !sound.on; $('sound').setAttribute('aria-pressed', `${sound.on}`); };
$('go').onclick = () => { startFight(s); save(); toast('They come from the east. Hold until the clock runs out.', false, 5); };
$('all').onclick = () => { selected = s.units.filter(alive).map((u) => u.id); setArmed(false); };
$('grenade').onclick = () => { setArmed(!armed); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('pagehide', pause);

function setArmed(on: boolean) { armed = on; if (on) toast(thrower()?.kind === 'bombardier' ? 'Tap where to drop the shell. It needs some distance.' : 'Tap where to throw the grenade.'); }
const charges = (u: Unit) => (u.kind === 'bombardier' ? Math.floor(u.ammo) : u.grenades);
const thrower = () => { const own = s.units.filter((u) => selected.includes(u.id) && alive(u) && charges(u) >= 1); return own.find((u) => u.grenades >= 1) ?? own[0]; };

// ---- taps and keys ---------------------------------------------------------------------------------

listen(field, world, (x, y) => {
  if (screen !== 'play' && screen !== 'paused') return;
  const near = (p: Pt, r: number, lift = 0.4) => dist(world.project(p, lift), { x, y }) < r;
  const at = world.pick(x, y, true);
  if (armed) {
    const u = thrower();
    if (u?.kind === 'bombardier' && dist(u, at) < C.MORTAR.min) { toast('Too close for the mortar.', true); armed = false; return; }
    if (u) { (u.kind === 'bombardier' ? orderMortar : orderGrenade)(s, u.id, at); sound.order(); $('toast').className = ''; }
    armed = false;
    return;
  }
  const hit = s.units.filter((u) => alive(u) && near(u, 27, 0.7)).sort((a, b) => dist(world.project(a, 0.7), { x, y }) - dist(world.project(b, 0.7), { x, y }))[0];
  if (hit) { selected = [hit.id]; sound.order(); return; }
  const mine = s.units.filter((u) => selected.includes(u.id) && alive(u));
  if (!mine.length) return;
  sound.order();
  if (s.phase === 'fight') {
    const eng = mine.find((u) => u.kind === 'engineer');
    if (eng && mine.length === 1) {
      const wall = s.walls.map((w, i) => ({ w, i })).filter(({ w }) => w.hp < C.WALL_HP && near(w, 24)).sort((a, b) => dist(a.w, at) - dist(b.w, at))[0];
      if (wall) { orderRepair(s, eng.id, wall.i); if (eng.materials < 1) toast('No materials left. Fetch some from a crate.', true); return; }
      if (s.core < C.CORE_HP && dist(CORE, at) < 2) { orderRepair(s, eng.id, 'core'); return; }
    }
    const crate = s.crates.find((c) => near(c, 28));
    const prop = crate ? -1 : s.props.findIndex((p) => p.hp > 0 && near(p, 17, 0.6));
    if (prop >= 0) { for (const u of mine) orderClear(s, u.id, prop); return; }
  }
  orderMove(s, mine.map((u) => u.id), at);
});
addEventListener('keydown', (e) => {
  if (screen === 'title' || screen === 'over') return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '5') choose(Number(k));
  else if (k === 'a') $('all').click();
  else if (k === 'g' && thrower()) setArmed(true);
  else if (k === 'escape') armed = false;
  else if (k === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); $('pause').click(); }
});
let lastPick = { id: 0, t: 0 };
/** Picks a trooper; picking the same one twice quickly looks at them. */
function choose(id: number) {
  const u = s.units.find((v) => v.id === id);
  if (!u || !alive(u)) return;
  const now = performance.now();
  if (lastPick.id === id && now - lastPick.t < 450) { world.focus.x = u.x; world.focus.y = u.y; world.clamp(); }
  lastPick = { id, t: now }; selected = [id]; armed = false;
}

// ---- on-screen readouts ------------------------------------------------------------------------------

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const cards = C.SQUAD.map((q, i) => {
  const b = document.createElement('button');
  b.className = 'card'; b.setAttribute('aria-label', `${q.callsign}, ${C.UNIT[q.kind].name}`);
  b.innerHTML = '<b class="nm"></b><em class="am"></em><span></span><em class="ex"></em><i><b></b></i>';
  b.querySelector('.nm')!.textContent = q.callsign; b.querySelector('span')!.textContent = C.UNIT[q.kind].name;
  b.onclick = () => choose(i + 1);
  $('squad').append(b);
  const t = document.createElement('div');
  t.className = 'tag'; t.innerHTML = '<u hidden></u><i><b></b></i><i class="a"><b></b></i>';
  $('tags').append(t);
  return { b, am: b.querySelector<HTMLElement>('.am')!, ex: b.querySelector<HTMLElement>('.ex')!, hp: b.querySelector<HTMLElement>('i b')!, t, bars: [...t.querySelectorAll<HTMLElement>('i b')], note: t.querySelector('u')! };
});
const map = $<HTMLCanvasElement>('map'), pen = map.getContext('2d')!;
map.onpointerdown = (e) => { const r = map.getBoundingClientRect(); world.focus.x = ((e.clientX - r.left) / r.width) * W; world.focus.y = ((e.clientY - r.top) / r.height) * H; world.clamp(); };

function readouts() {
  const text = (el: Element, v: string) => { if (el.textContent !== v) el.textContent = v; };
  text($('time'), clock(Math.ceil(timeLeft(s))));
  const wait = Math.ceil(s.nextDrop - s.t);
  text($('drop'), wait <= C.DROP.warning ? 'Drop ship inbound' : `Drop in ${wait}s`);
  $('basebar').style.width = `${(s.core / C.CORE_HP) * 100}%`;
  $('basebar').style.background = s.core < C.CORE_HP * 0.35 ? 'var(--flare)' : '';
  $('go').hidden = s.phase !== 'deploy';
  const g = $<HTMLButtonElement>('grenade'), by = thrower(), shells = by?.kind === 'bombardier' || (!by && selected.length === 1 && s.units[selected[0] - 1].kind === 'bombardier');
  const n = shells ? Math.floor(by?.ammo ?? 0) : s.units.filter((u) => selected.includes(u.id) && alive(u)).reduce((a, u) => a + u.grenades, 0);
  g.hidden = s.phase === 'deploy'; g.disabled = n < 1; g.className = armed ? 'armed' : ''; text(g, `${shells ? 'Mortar' : 'Grenade'} ${n}`);
  const playing = screen === 'play' || screen === 'paused';
  $('tags').hidden = !playing;
  s.units.forEach((u, i) => {
    const c = cards[i], def = C.UNIT[u.kind], up = alive(u);
    c.b.className = `card${selected.includes(u.id) && up ? ' sel' : ''}${up ? '' : ' down'}${u.ammo < def.ammo * 0.25 ? ' low' : ''}${u.hp < def.hp * 0.35 ? ' hurt' : ''}`;
    text(c.am, up ? `${Math.floor(u.ammo)}` : 'Down');
    text(c.ex, u.kind === 'engineer' ? `${Math.ceil(u.materials)} mat` : u.kind === 'rifleman' ? `${u.grenades} gr` : u.kind === 'sniper' ? 'Sniper' : 'Mortar');
    c.hp.style.width = c.bars[0].style.width = `${(u.hp / def.hp) * 100}%`;
    c.bars[1].style.width = `${(u.ammo / def.ammo) * 100}%`;
    const p = world.project(u, 1.65);
    c.t.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
    c.t.hidden = !up;
    const note = u.ammo < 1 ? (u.kind === 'bombardier' ? 'No shells' : 'No ammo') : u.kind === 'engineer' && u.materials < 1 ? 'No materials' : '';
    text(c.note, note); c.note.hidden = !note;
  });

  const q = map.width / W;
  pen.fillStyle = '#c9d3da'; pen.fillRect(0, 0, map.width, map.height);
  pen.fillStyle = '#6a5340';
  for (let i = 0; i < GROUND.length; i++) if (GROUND[i] === 'trench') pen.fillRect((i % W) * q, ((i / W) | 0) * q, q, q);
  const dot = (p: Pt, c: string, r: number) => { pen.fillStyle = c; pen.fillRect((p.x + 0.5) * q - r / 2, (p.y + 0.5) * q - r / 2, r, r); };
  for (const w of s.walls) dot(w, w.hp > 0 ? '#1d2322' : '#ff5b34', q);
  dot(CORE, '#1d2322', 13);
  for (const b of s.bugs) if (b.delay <= 0 && isSeen(s, b)) dot(b, '#c22f10', 4);
  for (const f of s.fires) dot(f, '#ff8a1f', 6);
  for (const c of s.crates) dot(c, '#0b93ab', 8);
  if (s.phase === 'fight' && wait <= C.DROP.warning && Math.floor(performance.now() / 250) % 2) dot(dropZone(s), '#0b93ab', 9);
  for (const u of s.units) if (alive(u)) { dot(u, '#1d2322', 8); dot(u, '#fff', 5); }
  const a = world.pick(0, 0), b = world.pick(field.clientWidth, 0), c = world.pick(field.clientWidth, field.clientHeight), d = world.pick(0, field.clientHeight);
  pen.strokeStyle = '#ff5b34'; pen.lineWidth = 1.5; pen.beginPath();
  [a, b, c, d].forEach((p, i) => pen[i ? 'lineTo' : 'moveTo']((p.x + 0.5) * q, (p.y + 0.5) * q)); pen.closePath(); pen.stroke();
}

function react(events: GameEvent[]) {
  for (const e of events) {
    if (e.kind === 'shot') { if (e.heavy) sound.crack(); else sound.shot(); }
    else if (e.kind === 'mortar') sound.thump();
    else if (e.kind === 'blast') { sound.blast(); if (e.shell && s.fires.some((f) => f.left > C.FIRE.crater)) once('fire', 'Fire spreads and burns everyone, including your squad.'); }
    else if (e.kind === 'bugDied') sound.squish();
    else if (e.kind === 'propDown') sound.crash();
    else if (e.kind === 'wallDown') { sound.crash(); once('wall', 'A wall is down. Select Tull, then tap the gap to rebuild it.'); }
    else if (e.kind === 'crateLanded') { sound.land(); toast('Supplies are down. Walk someone to the blue light.'); }
    else if (e.kind === 'supplied') sound.supply();
    else if (e.kind === 'wave') { sound.wave(); }
    else if (e.kind === 'unitDown') { sound.down(); toast(`${s.units.find((u) => u.id === e.id)?.callsign} is down.`, true); if (selected.includes(e.id)) { selected = selected.filter((i) => i !== e.id); if (!selected.length) { const u = s.units.find(alive); if (u) selected = [u.id]; } } }
  }
}

// ---- main loop -----------------------------------------------------------------------------------------

function fit() { world.resize(innerWidth, innerHeight); }
addEventListener('resize', fit); fit();
let before = performance.now(), owed = 0, sinceSave = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  const running = screen === 'play';
  if (running && s.phase === 'fight') {
    owed += dt; sinceSave += dt;
    while (owed >= C.DT && s.phase === 'fight') { owed -= C.DT; const ev = step(s); world.show(ev); react(ev); }
    if (sinceSave > 2) { sinceSave = 0; save(); }
    if (s.phase !== 'fight') finish();
  }
  if (screen === 'title') { world.focus.x = 15 + Math.sin(now / 9000) * (world.calm ? 0 : 2.5); world.focus.y = 11; world.span = world.camera.aspect < 1 ? 13 : 24; }
  world.draw(s, screen === 'title' || screen === 'over' ? [] : selected, dt, running);
  readouts();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy when testing in the browser console.
Object.assign(window, { game: { get state() { return s; }, world, idx } });
