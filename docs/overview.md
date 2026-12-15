# Construction Game: Design Overview

A sloppy co-op construction game where the team builds a building together from a set of drawings, against the clock, in the browser.

> Items marked **(proposed)** are suggested defaults, not settled decisions. Open questions are collected at the bottom.

## Design Pillars
1. **Teamwork is required, not optional.** Heavy pieces need several people to carry them.
2. **Sloppy physics is the comedy.** Pieces swing, topple and knock people over. Mistakes should be funny, not punishing.
3. **Short rounds.** 5–10 minutes per building, so "one more" is easy.
4. **Zero friction.** Open a link, enter a room code and play. No downloads or accounts.

## Round Flow
1. **Lobby**: The host creates a room and gets a code. Players join, pick a hard hat colour, and the host picks a level and sets the lobby settings.
2. **Briefing (~15s)**: The drawings appear and every part spawns in the material yard.
3. **Build phase**: The timer runs. Players carry, place, snap and lock pieces.
4. **Inspection**: When the timer ends (or the team presses "Call Inspector"), the building is scored as it stands.
5. **Results**: Score and star rating.

## Lobby Settings
- **Time limit**: Set by the host.
- **Number of drawing sets**: Default 1. More sets mean less reliance on a single coordinator.

## The Drawings
- **Drawings are a physical item.** By default there is one copy, and only one person can hold it at a time. Whoever holds it naturally becomes the coordinator, instead of everyone doing their own thing.
- **Reading**: The drawings start on a blueprint table on site. A player picks them up, and while holding them can open them with `Tab`. Holding the drawings doesn't take up the player's hands, so they can still grab and carry normally. They're just the only one who can read them.
- **Sheets (proposed)**: Each level has 1–3 sheets, such as a floor plan, a front elevation and a side elevation. Bigger buildings get more sheets. The sheets must carry enough detail for players to reconstruct the building from them alone.
- **Part labels**: Every piece has a stamped code (e.g. `W3`, `B12`) that matches a callout on the drawing. This gives players something to shout ("who has B12?!").
- **Difficulty knob**: On easy levels, ghost outlines show where pieces go. On hard levels there are no ghosts, so the team works from the drawing alone.

## Pieces & Materials
- **All parts are on site at the start**, piled in a material yard away from the build site, so carrying them over is part of the game.
- **Piece types**: Foundation blocks, floor panels, wall panels, beams/columns, windows, doors, stairs, roof panels, and decorative extras.
- **Weight classes (proposed)**:
  | Class  | Carriers needed | Examples                       |
  |--------|-----------------|--------------------------------|
  | Light  | 1               | windows, doors, small blocks   |
  | Medium | 2               | wall panels, short beams       |
  | Heavy  | 3+              | long beams, big floor slabs    |

  Too few carriers means the piece drags along the ground and moves slowly. Carriers have to coordinate which way they walk.

## Snapping & Locking
- **Snap**: When a piece is about halfway onto its ghost (within half its longest side) and lined up within 35° of any way round that fits the same space (flipped, back to front, or a square panel turned a quarter), it slides into place over a fraction of a second (shoving anyone in the way aside), shows a highlight, and makes a satisfying *thunk*. This works whether it's carried, dropped, pushed or slid there; anyone holding it lets go.
- **Any order**: Slots can be filled in any order. A roof can go up before its walls, since snapped pieces stay put without support.
- **Lock**: A player holds `E` on a snapped piece for about 3.75s, swinging a hammer, to lock it. Locked pieces become static and can't be knocked loose. Two players hammering the same piece lock it faster.
- **Snapped but unlocked pieces** stay exactly where they are, even with nothing under them, until a player grabs one and pulls it out, or another piece hits it hard enough to knock it loose. Players bumping into them don't move them. A piece pulled out won't snap back into the same slot until it has been moved clear.
- **Unlocking**: Any player can unlock a piece by holding `E` with a crowbar. It takes longer than locking, so fixing mistakes costs time. There's no grief protection for now.
- **Wrong piece**: A piece only snaps into the slot it was drawn for. Some slots accept interchangeable parts, such as any wall panel of the same size.

## Scoring
- **Completion %**: The share of slots that are filled and locked. Snapped but unlocked pieces count for half.
- **Time bonus**: Extra points for time left on the clock when the inspector is called.
- **Stars**: 1★ at 60% completion, 2★ at 85%, 3★ at 100% with time left.
- **Fail state**: There is none. Every round ends in an inspection, and a bad score is part of the fun.

## Controls
Desktop only (keyboard and mouse).

| Action                        | Keyboard/Mouse            |
|-------------------------------|---------------------------|
| Move                          | WASD                      |
| Run                           | Shift                     |
| Jump                          | Space                     |
| Dive (in mid-air)             | Space again               |
| Look                          | Mouse                     |
| Bend over / stand up          | Look down / up            |
| Reach and grab with left hand | Hold left mouse           |
| Reach and grab with right hand| Hold right mouse          |
| Lock / unlock (tool)          | Hold E                    |
| Read drawings                 | Tab (while holding them)  |
| Ping location                 | Middle mouse / F          |
| Emote / shout                 | 1–4                       |

- **Camera**: Third person, so players can see what they're carrying and watch each other fail.
- **Body**: Players are active ragdolls: physics bodies that hold themselves upright, wobble when knocked, and bend over when looking down. They use rigged low-poly character models (picked on the Crew tab of the game setup, or random each game) whose bones copy the ragdoll every frame, so they flop, bend and climb with the physics.
- **Hands**: Each mouse button raises one arm straight out in front, tilted up or down with where the player looks (both arms stay parallel; they don't turn towards the crosshair). If something is closer than arm's length along that line, the hand goes right to it. The hand grabs once it gets there, sliding along surfaces rather than catching on the first thing it brushes, and stays stuck to that exact spot until that button is released.
- **Carrying**: Pieces hang from the hands holding them. Arm strength is limited, so heavier pieces need more people: light = 1, medium = 2, heavy = 3.
- **Climbing**: Grabbing something solid above your shoulders (terrain, or a snapped or locked piece) is a climbing hold. The hand stays pinned. Looking level or up, it just holds on and doesn't lift you. Looking down pulls: the arm becomes a stiff lever, stronger the further down you look, that lifts you up over your hands; walk forward to stand up onto the ledge. About 1–1.5 m can be climbed straight away, 2 m needs a jump first, and higher needs a teammate. Grabbing something at chest height or lower is a normal grip instead (e.g. to pull a snapped piece out).
- **Dive**: Pressing jump again in mid-air (once per jump, at least 0.5 m off the ground) launches the player forward into a belly-flop; they get straight back up (gradually, and can move while doing it).
- **Balance**: How hard the body rights itself drops after a dive (to nothing) or after hauling up onto something (to about a third), then comes back over a second, so players get up and straighten gradually instead of snapping upright. They move slower and can't jump until mostly recovered.
- **Ragdoll**: A player hit by a fast-moving piece goes limp for about 2s.

## Multiplayer & Hosting
- **Browser only**. One player hosts and the others join with a 4–6 character room code.
- **Network model**: Peer-to-peer over WebRTC, with a small signaling server for room codes. The host is authoritative for physics. Clients send inputs and render the state the host sends back.
- **Player count**: There's no hard cap in the design. The host's upload bandwidth sets a practical soft cap, probably around 8.
- **Late join**: Players can drop into a round in progress.

## Level Progression (proposed)
1. Garden shed: 1 sheet, ~10 parts, ghosts on.
2. Bus stop.
3. Small house: floor and walls.
4. Two-storey house: stairs and an upper floor.
5. Watchtower: tall build, wobbly.
6. Small office block: multiple sheets, no ghosts.

## Art & Tone
- Low-poly, chunky and bright, with hi-vis vests and hard hats.
- Exaggerated sound effects: thunks, clangs, and a boss shouting over a megaphone when time is low.

## Out of Scope (for now)
- Grief protection.
- Persistent progression (cosmetics, unlocks).
- Mobile/touch support.

## Open Questions (deferred)
- How are the drawings passed on? Drop and pick up, hand-off, or yanked away by a grab?
- What happens to the drawings when their holder ragdolls or leaves the game?
