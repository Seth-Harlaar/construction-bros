# Construction Game: Build Checklist

Progress tracker, grouped by area. Checked items are done and committed. Design lives in [overview.md](overview.md).

## Foundations
- [x] Design overview, tech stack and asset docs
- [x] Vite + TypeScript + Three.js + Rapier project
- [x] Git repo with per-feature commits
- [x] Fixed-step simulation loop (60 Hz), kept separate from rendering
- [x] Headless simulation tests (Vitest)
- [x] README with run instructions

## Player Body & Movement (active ragdoll)
- [x] ~~Capsule player with walk, run, jump~~ (replaced by the ragdoll)
- [x] Third-person over-the-shoulder camera with mouse look
- [x] Ragdoll body: pelvis, chest, head, upper/lower arms, upper/lower legs, jointed
- [x] Balance: stays upright, faces where the camera looks, wobbles when pushed
- [x] Walking and running driven by forces, with a small quick leg shuffle (legs hang still in the air)
- [x] Jumping, with a short wait on the ground before the next jump
- [x] Dive: jump again in mid-air (min 0.5 m up, once per jump) to belly-flop forward, then get straight back up
- [x] Balance drops after dives and climbs and recovers over ~0.8 s, so the body isn't snapped upright
- [x] Joint limits: knees are hinges that only fold back; elbows only fold forward; spine, neck and hips have human ranges, so the body can't fold in half or twist round
- [x] Bending over when looking down, standing back up when looking up
- [x] Simple shape-people visuals with a colour per player
- [x] Short, round body with long arms; rendered as one smooth blob (marching cubes)
- [x] Rigged character models posed by the ragdoll (random one of 52 each time the game starts; blob shows while loading)
- [ ] Pick a character per player (52 models available)
- [ ] Use the models' animation clips for emotes / victory poses
- [x] Camera follows the ragdoll smoothly, and never goes underground when looking up
- [ ] Knocked down when hit hard, then gets back up
- [ ] Players can bump and shove each other

## Arms & Grabbing
- [x] Left/right mouse raise the left/right arm straight out, tilted up/down with the look direction
- [x] Hands grab once they arrive (sliding along surfaces), not things they brush past on the way
- [x] A raised hand sticks to whatever it touches (pieces, ground, walls, other players)
- [x] Hands stay stuck until that button is released
- [x] Carrying: pieces hang from the hands holding them
- [x] Weight comes from limited arm strength: light = 1 player, medium = 2, heavy = 3 (with clear margins)
- [ ] Heavy loads pull the carrier down and slow them
- [x] Climbing: climbing holds pin the hand; looking down levers you up (looking level or up just holds on, no floating); walk forward to stand up onto the ledge (1–1.5 m straight away, 2 m with a jump)
- [x] Hanging from one or two hands
- [ ] Grabbing and dragging other players

## Building
- [x] Level format (JSON): piece kinds, pieces, slots
- [x] Pieces with stamped labels (e.g. W3)
- [x] Weight classes (light / medium / heavy)
- [x] Snap into a slot when released close enough and lined up
- [x] ~~Support rules: a slot only accepts a piece once what it rests on is placed~~ (dropped: build in any order)
- [x] Ghost outlines for empty slots (per-level toggle)
- [x] Hold E to lock a snapped piece (faster with more players)
- [x] Hold E on a locked piece to pry it loose
- [x] Interchangeable pieces of the same kind
- [x] Snapping works for pieces carried, dropped, pushed or slid into place; held pieces snap and the hands let go
- [x] Snap distance scales with piece size (half its longest side, minimum 0.6 m)
- [x] Pieces snap any way round that fills the same space: flipped, back to front, square panels turned, cubes on any face (35° tolerance)
- [x] Snapping pieces slide into place over 0.3 s, shoving players aside instead of trapping them inside
- [x] Snapped pieces stay put (even without support) until a player pulls them out or another piece knocks them out
- [x] Hands released by a snap don't re-grab until the button is let go; a pulled-out piece won't re-snap until moved clear
- [ ] Snap/lock feedback tuned for ragdoll carrying

## Drawings
- [ ] Generate plan and elevation sheets from level data
- [ ] Blueprint style with part labels and callouts
- [ ] Drawings are a physical item; one holder at a time
- [ ] Blueprint table where the drawings start
- [ ] Tab opens the drawings, only for whoever holds them
- [ ] Number of drawing sets is a lobby setting

## Round Flow & Scoring
- [x] Completion score (locked = full, snapped = half)
- [x] Main menu: Host / Join (Join does nothing until multiplayer)
- [x] Game setup page with tabs; Level tab lists levels with a site-plan preview
- [x] Round tab: time limit (5–30 min or none), drawing sets (saved, used once drawings exist)
- [x] Crew tab: name and crew size (any number, no cap; used once multiplayer exists), character pick with a 3D idle preview
- [x] Setup remembered between visits
- [x] Lobby: room code + copy buttons + invite link, player list, host starts / changes settings / closes room
- [x] Join screen: code, name, character
- [ ] Pick hard hat colour
- [ ] Briefing phase before the timer starts
- [x] Round timer: clock in the HUD (red under 30 s); at zero the world freezes and shows % done, with a way back to the menu
- [ ] "Call Inspector" to end early
- [ ] Time bonus
- [ ] Star rating (60% / 85% / 100% with time left)
- [ ] Results screen, then next level

## Multiplayer
- [x] Host and join by room code (PeerJS over WebRTC), plus `?join=CODE` invite links
- [x] Clients send inputs; host runs physics
- [x] Host sends snapshots (~20 Hz) of every ragdoll part and piece, with piece states, aims and holds
- [x] Clients interpolate between snapshots (100 ms behind)
- [x] Reliable channel for lobby and round messages (piece states ride in the snapshots)
- [x] Host can start over / go back to the lobby for everyone; joiners follow
- [x] Name tags over other players
- [x] Client-side prediction: joiners simulate their own body (and pieces only they carry); the host's copy follows their pose; everything else from snapshots
- [ ] Late join with a full snapshot
- [x] Handle players leaving (their ragdoll and holds are removed)
- [ ] Host leaving ends the game for everyone (no host migration)
- [ ] TURN relay for players who can't connect directly

## Levels
- [x] Sandbox shed (test level)
- [x] Garden shed (11 parts: split floor, doorway with lintel, pitched roof on a heavy ridge beam)
- [x] Bus stop (10 parts: heavy concrete base, glass panels, posts, roof, bench, sign; on a pavement by a road)
- [x] Small house (28 parts: door, windows, pitched roof, ridge beam)
- [x] Two-storey house (78 parts, 8 x 7.5 m: upper floor on heavy beams, stairs to build inside along the west wall up through a stairwell)
- [x] Watchtower (81 parts: three storeys of posts, decks and braces, lookout, roof and flag; three flights of stairs to build)
- [x] Office block (274 parts, 18 x 12 m: footings, two-storey steel frame with heavy main beams, precast slabs, glass front, cladding, sign, roof air-con; two 2.4 m-wide flights of stairs inside)

## World & Art
- [x] Terrain blocks in the level format (ramps, steps, ledges)
- [x] Stairs as pieces to build (steps, walkways, landings) on the levels that go up high; no scaffolding
- [x] Levels can set where players spawn
- [x] Sandbox terrain course: curb, stairs, ramp, platform, 1 / 1.5 / 2 / 2.5 m climbing blocks, balance beam
- [ ] Material yard area separate from the build site
- [ ] Site dressing: fence, cranes, containers, trucks (Majadroid, Kenney)
- [ ] Kenney Building Kit models for walls, floors, roofs
- [x] Hard hats on the shape people (and the Worker model has its own)
- [ ] Hi-vis vests
- [ ] Lighting and sky polish

## Audio
- [ ] Snap thunk, lock hammering, pry creak
- [ ] Impacts and clangs
- [ ] Megaphone boss when time is low

## Controls & UI
- [x] Mouse look with pointer lock
- [x] HUD: progress, aim prompts, lock progress bar, controls help, click-to-play
- [x] Update HUD and help for two-handed grabbing
- [x] Looking at an empty slot's ghost up close (4 m) says what piece it needs, which loose ones fit, and how many people; the ghost lights up
- [x] Esc menu: Resume, Start over (same setup, skips the menu), Leave game (game keeps running behind it)
- [ ] Ping a location
- [ ] Emotes / shouts (1–4)
- [ ] Settings: mouse sensitivity, invert Y
