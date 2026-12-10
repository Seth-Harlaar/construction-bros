# Construction Game

A sloppy co-op construction game in the browser. See [docs/overview.md](docs/overview.md) for the design and [docs/tech-stack.md](docs/tech-stack.md) for how it's built.

## Running

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # headless simulation tests
npm run build    # typecheck + production build into dist/
```

Click the game to capture the mouse; Esc releases it.

## Controls

| Action | Input |
|--------|-------|
| Move / run / jump | WASD / Shift / Space |
| Grab and carry | Hold left mouse |
| Spin held piece | Scroll, or Q / R |
| Lock a snapped piece | Hold E (5 s) |
| Pry a locked piece loose | Hold E (8 s) |

## Layout

- `src/game/` — the simulation (host only): level data, pieces, snapping, locking, scoring
- `src/physics/` — player controller and grabbing
- `src/render/` — Three.js view, piece meshes, characters
- `src/ui/` — controls, HUD, styles
- `src/levels/` — level JSON
- `public/models/` — CC0 models in use (see `CREDITS.md`)
