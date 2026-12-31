import type { World } from '../view/world';

/** Turns touches, mouse and wheel into taps, panning and zooming. */
export function listen(canvas: HTMLCanvasElement, world: World, onTap: (x: number, y: number) => void) {
  const down = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0, t: 0 }, dragged = false, pinch = 0;
  const gap = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const pan = (fx: number, fy: number, tx: number, ty: number) => {
    const a = world.pick(fx, fy), b = world.pick(tx, ty);
    world.focus.x += a.x - b.x; world.focus.y += a.y - b.y;
    world.clamp(); world.aim();
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size === 1) { start = { x: e.clientX, y: e.clientY, t: e.timeStamp }; dragged = false; }
    else { dragged = true; pinch = gap(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = down.get(e.pointerId);
    if (!p) return;
    const was = { ...p };
    p.x = e.clientX; p.y = e.clientY;
    if (down.size >= 2) {
      const now = gap();
      if (pinch > 0 && now > 0) { world.span *= pinch / now; world.clamp(); }
      pinch = now;
      return;
    }
    if (!dragged && Math.hypot(p.x - start.x, p.y - start.y) > 11) { dragged = true; pan(start.x, start.y, p.x, p.y); }
    else if (dragged) pan(was.x, was.y, p.x, p.y);
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && !dragged && !down.size) onTap(e.clientX, e.clientY);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); world.span *= Math.exp(e.deltaY * 0.0012); world.clamp(); }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}
