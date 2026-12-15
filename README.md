# Construction Game

A sloppy co-op construction game in the browser. See [docs/overview.md](docs/overview.md) for the design and [docs/tech-stack.md](docs/tech-stack.md) for how it's built.

## Running

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # headless simulation tests
npm run build    # typecheck + production build into dist/
```

The game opens on the main menu: **Host** goes to the game setup (Level, Round and Crew tabs: level, time limit, your character; then **Start**); **Join** doesn't do anything yet. In game, click to capture the mouse; Esc releases it and opens the pause menu (Resume, Start over, Leave game). The game doesn't stop while it's open.

## Controls

| Action | Input |
|--------|-------|
| Move / run / jump | WASD / Shift / Space |
| Dive | Space again while in the air (at least 0.5 m up) |
| Bend over / stand up | Look down / up |
| Reach and grab with left / right hand | Hold left / right mouse |
| Lock a snapped piece | Hold E (3.75 s) |
| Pry a locked piece loose | Hold E (6 s) |

A raised hand sticks to whatever it touches until you let go of that button. Light pieces need one person, medium two, heavy three.

To climb, look up and raise both arms, walk into a ledge, then look down so your hands land on top of it, and keep walking forward: the arms lever you up and over. For a 2 m wall, jump first. The sandbox has a terrain course to the left of the spawn for trying movement and climbing.

## Layout

- `src/game/` — the simulation (host only): level data, pieces, snapping, locking, scoring
- `src/physics/` — the ragdoll player: balance, walking, arms and grabbing
- `src/render/` — Three.js view, piece meshes, shape people
- `src/ui/` — controls, HUD, styles
- `src/levels/` — level JSON
