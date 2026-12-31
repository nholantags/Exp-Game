# Exp-Game
Experiment repo for game ideas

## Last Drop (working title)
A squad defense game for phones and browsers: hold a base against alien bugs until the countdown ends, on whatever ammo and materials the drop ships bring. This is the first playable level, a winter trench stage.

```
npm install
npm run dev     # play it locally
npm test        # check the rules and the difficulty
npm run build   # one self-contained page in dist/index.html
```

- `src/sim`: the rules, with no drawing code. Tune the game in `src/sim/config.ts`.
- `src/view`: the 3D battlefield (Three.js).
- `src/ui`, `src/main.ts`: touch, panels and sound.

**Controls:** tap a trooper, then tap where to go. Drag to look around, pinch or scroll to zoom. With the engineer, tap a damaged wall to rebuild it. On a keyboard: 1 to 4 pick a trooper, A picks all, G throws a grenade, Space pauses.

The opening screen lets you pick the time of day and the weather. Darkness, fog and blizzards shorten how far the squad sees; fires and high ground help.
