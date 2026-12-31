# First playable level: implementation plan

**Goal:** One winter trench stage, playable by touch on a phone or in a browser, that shows whether holding the line is fun.

**Spec:** https://claude.ai/artifact/MnEqxXbcZNsPGqxAgrQtYd ("First playable version" sets the scope)

**Architecture:** `src/sim` holds the rules as plain data plus functions, with no drawing or browser code. `src/view` draws that data with Three.js. `src/ui` handles touch and the on-screen panels. A later full 3D version, or a different engine, can keep the rules.

**Stack:** TypeScript, Three.js, Vite (one self-contained HTML file), Vitest.

## Constraints
- Three riflemen and one engineer; one bug type, in waves; a four-minute countdown.
- Pause at any time, give orders while paused, and resume the exact moment after leaving the app.
- Works sideways and upright, because the host app may lock rotation.
- Not in this version: credits, unlocks, sniper, bombardier, fire, night, weather effects.

## Tasks
- [x] **Grid** (`sim/grid.ts`): `distanceField(cost, goals)`, `findPath(open, from, to)`, `tilesOnLine(a, b)`
- [x] **Rules** (`sim/sim.ts`): `newGame(seed)`, `order*()` functions, `step(state)`; `sim/config.ts` holds every tunable number
- [x] **Save** (`sim/save.ts`): `encode(state)`, `decode(text)`, null for anything unreadable
- [x] **View** (`view/*`): terrain, models, effects, camera
- [x] **UI** (`ui/*`): tap, drag, pinch, squad cards, pause, results
- [x] **Balance**: a scripted player that does nothing must lose; one that uses supplies and repairs must be able to win

## Review focus (each has a test)
- An order onto a blocked or off-map tile goes to the nearest open one.
- Orders to a downed trooper do nothing.
- A damaged or outdated save starts a fresh stage instead of crashing.
- A stage resumed from a save plays out exactly like one that never stopped.
- A trooper with no ammo can still fight up close.
