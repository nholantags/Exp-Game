import { RECRUITS, STAGES, UPGRADES, addTrooper, dropTrooper, nextCost, recruit, slots, upgrade, type Campaign } from '../sim/campaign';
import { UNIT, type UnitKind } from '../sim/config';

type Child = Node | string;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
const sky = { clear: 'clear', snow: 'snow', fog: 'fog', blizzard: 'blizzard' }, hour = { dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' };

/** The headquarters screen between stages: pick the squad, spend credits, deploy. */
export function drawHq(root: HTMLElement, c: Campaign, on: { changed: () => void; deploy: () => void; back: () => void; buy: () => void }) {
  const at = root.scrollTop, focus = (document.activeElement as HTMLElement | null)?.dataset.key;
  const act = (fn: () => unknown, sound = false) => () => { if (fn() === false) return; if (sound) on.buy(); on.changed(); drawHq(root, c, on); };
  const button = (key: string, label: Child, fn: () => void, off = false, cls = '') => { const b = el('button', cls, label); b.dataset.key = key; b.disabled = off; b.onclick = fn; return b; };
  const st = STAGES[c.stage], room = slots(c) - c.squad.length;

  const top = el('header', '',
    el('div', '', el('p', 'step', c.done ? 'Campaign won. Replay the last stage' : `Stage ${c.stage + 1} of ${STAGES.length}`), el('h1', '', st.name), el('p', '', st.brief),
      el('p', 'facts', `${hour[st.time]}, ${sky[st.weather]}. Hold for ${Math.floor(st.seconds / 60)}:${String(st.seconds % 60).padStart(2, '0')}.`)),
    el('div', 'purse', el('strong', '', `${c.credits}`), 'training credits'));

  const seats = el('div', 'seats', ...c.squad.map((k, i) => { const b = button(`seat${i}`, UNIT[k].name, act(() => dropTrooper(c, i)), c.squad.length < 2); b.setAttribute('aria-label', `Take ${UNIT[k].name} out of the squad`); b.append(el('span', '', c.squad.length < 2 ? '' : '✕')); return b; }),
    ...Array.from({ length: room }, () => el('div', 'empty', 'Empty place')));
  const add = el('div', 'add', ...c.units.map((k: UnitKind) => {
    const full = room < 1 || c.squad.filter((v) => v === k).length >= 3;
    return button(`add${k}`, `Add ${UNIT[k].name.toLowerCase()}`, act(() => addTrooper(c, k)), full);
  }));
  const squad = el('section', 'wide', el('h2', '', `Squad for this stage: ${c.squad.length} of ${slots(c)}`), seats, ...(room > 0 ? [add] : []));

  const row = (key: string, name: string, what: string, pips: Child | null, cost: number | undefined, fn: () => unknown, doneText: string) => {
    const buy = cost === undefined ? el('b', 'have', doneText) : button(key, `${cost}`, act(fn, true), c.credits < cost, 'buy');
    if (cost !== undefined) buy.setAttribute('aria-label', `Buy ${name} for ${cost} credits`);
    const title = el('strong', '', name);
    if (pips) title.append(pips);
    return el('li', '', el('div', '', title, el('span', '', what)), buy);
  };
  const recruits = el('section', '', el('h2', '', 'Recruit'), el('ul', '', ...RECRUITS.map((r) => row(`r${r.kind}`, UNIT[r.kind].name, r.what, null, c.units.includes(r.kind) ? undefined : r.cost, () => recruit(c, r.kind), 'Recruited'))));
  const groups = (['Squad', 'Supply', 'Support'] as const).map((g) => el('section', '', el('h2', '', `${g} upgrades`), el('ul', '', ...UPGRADES.filter((u) => u.group === g).map((u) => {
    const have = c.upgrades[u.id], pips = el('span', 'pips');
    u.costs.forEach((_, i) => pips.append(el('i', i < have ? 'on' : '')));
    pips.setAttribute('aria-label', `Level ${have} of ${u.costs.length}`);
    return row(u.id, u.name, u.what, pips, nextCost(c, u.id), () => upgrade(c, u.id), 'Full');
  }))));

  root.replaceChildren(el('div', 'page', top, squad, recruits, ...groups), el('footer', '', button('back', 'Main menu', on.back, false, 'quiet'), button('deploy', 'Deploy', on.deploy, false, 'go')));
  root.scrollTop = at;
  if (focus) root.querySelector<HTMLElement>(`[data-key="${focus}"]`)?.focus({ preventScroll: true });
}
