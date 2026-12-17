# Construction Game: Tech Stack

Recommended stack for the design in [overview.md](overview.md). The game must be browser-only and desktop-only, and use peer-to-peer play where the host runs the physics.

## Summary

| Area            | Choice                                   |
|-----------------|------------------------------------------|
| Language        | TypeScript                               |
| Build / dev     | Vite                                     |
| Rendering       | Three.js                                 |
| Physics         | Rapier (`@dimforge/rapier3d-compat`)     |
| Networking      | WebRTC data channels via PeerJS          |
| UI / menus      | Plain HTML + CSS overlay                 |
| Audio           | Three.js positional audio (Web Audio)    |
| 3D assets       | glTF (`.glb`), made in Blender           |
| Tests           | Vitest                                   |
| Static hosting  | Cloudflare Pages, Netlify or GitHub Pages |

## Rendering: Three.js
- It's lightweight and has the biggest ecosystem and the most examples to borrow from.
- The low-poly, flat-coloured art style needs no advanced rendering features.
- We would make our own choices about the game loop, input and scene structure. That's a fair trade for the control it gives.
- **Alternative**: Babylon.js has more built in (physics plugins, GUI, inspector), but it's heavier and more opinionated. It's worth a look only if Three.js starts to feel too bare.

## Physics: Rapier
- It runs as WebAssembly, so it's fast enough for a host simulating many bodies plus every player.
- It covers the features we need:
  - **Joints**: Grabbing attaches a joint between a hand and the point clicked on a piece. Several players grabbing one piece gives several joints, which produces the swinging, tipping carry for free.
  - **Character controller**: Handles walking, jumping and slopes for players.
  - **Ragdolls**: Built from bodies connected by joints.
  - **Sleeping bodies**: Pieces at rest cost nothing to simulate and don't need to be sent over the network.
- **Locked pieces** switch from dynamic to fixed bodies.
- **Snapping** is our own game logic, not a physics feature. On release, check the distance and angle to the piece's target slot. If it's within tolerance, teleport the piece into the slot and make it kinematic or fixed.
- Use the `-compat` package. It inlines the WASM file, so Vite needs no extra setup.

## Networking: WebRTC + PeerJS
- **Topology**: Star. Every client connects directly to the host, and clients never connect to each other.
- **Room codes**: The host registers a PeerJS ID built from a short code (e.g. `cgame-K7QX`). Clients connect to that ID. PeerJS's free public signaling server is fine for prototyping.
- **Later**: Move signaling to our own small server (a Node WebSocket server or a Cloudflare Worker) for reliability and nicer codes.
- **NAT traversal**: Public STUN servers handle most players. Some home and corporate networks need a TURN relay. Plan to add a hosted TURN service (e.g. Cloudflare Calls or Metered) before public playtests. It's not needed for testing with friends.
- **Channels**:
  - **Unreliable, unordered**: State snapshots, where a lost packet just gets superseded by the next one.
  - **Reliable, ordered**: Events such as snap, lock, unlock, picking up the drawings, round start/end and chat/emotes.

### Netcode Model
- **Host**:
  - Runs the Rapier world at a fixed 60 Hz.
  - Applies every player's inputs.
  - Sends snapshots at about 20 Hz.
- **Clients**:
  - Send their inputs (movement, look, grab/release, actions) every tick.
  - Render other players and pieces by interpolating between snapshots, about 100 ms behind.
- **Own-player prediction**: Each joiner simulates their own body locally, so moving, jumping, climbing and grabbing respond instantly, and sends its pose with their input every tick. The host's copy of that body follows the pose by setting the core parts' velocities (pelvis, spine, head, legs); the arms stay host-simulated so arm strength still decides what can be lifted. On the joiner, other players and pieces are kinematic bodies placed from snapshots (solid to bump into and climb, but not shoved). A loose piece only the joiner is holding is simulated locally too; one someone else also holds is pulled towards the host's version. Grips the host disagrees with for 0.5 s are let go. See `src/net/prediction.ts`.
- **Bandwidth estimate**:
  - Each moving body costs about 20 bytes: an ID, a quantized position and a compressed rotation.
  - Only bodies that are awake get sent.
  - 100 awake bodies × 20 bytes × 20 Hz ≈ 40 KB/s per client.
  - With 7 clients, that's about 2.2 Mbps of upload from the host. This supports the ~8 player soft cap.
- **Late join**: The new client gets a full snapshot over the reliable channel, then switches to normal snapshots.

## Level Data
- Each level is a JSON file listing:
  - **Pieces**: Type, label (`B12`), weight class, mesh and spawn position in the yard.
  - **Slots**: Target transform and which kind of piece it accepts.
  - **Metadata**: Drawing sheets, ghost outlines on/off, suggested time limit.
- **Drawings are generated, not hand-drawn.** Render the finished building from the level data with an orthographic Three.js camera (a plan view and elevations), using a blueprint-style shader and part labels on top. Every level then gets accurate drawings at no extra cost.

## UI & Audio
- **UI**: Menus, lobby, timer, drawing viewer and results go in an HTML/CSS layer over the canvas. A UI framework isn't needed at this size. Add Preact later if the lobby gets complicated.
- **Audio**: Three.js `PositionalAudio` gives thunks and clangs a position in the world. A non-positional channel carries the foreman's megaphone.

## Project Structure (proposed)
```
src/
  main.ts            entry point, boot, menus
  game/              round flow, scoring, snapping, locking
  physics/           Rapier world, player controller, grab joints, ragdoll
  net/               PeerJS wrapper, snapshot encode/decode, input sending
  render/            Three.js scene, interpolation, drawing generation
  levels/            level JSON files
  ui/                HTML overlay
public/
  models/            .glb assets
  audio/
```

The `game/` and `physics/` code runs only on the host. Keep it separate from rendering, so the simulation could later run headless on a server without a rewrite.

## Prototype Milestones
1. **Solo sandbox**: A player walks and jumps, grabs a box, carries it and drops it into a slot, which snaps. Then hold `E` to lock it.
2. **Two players**: A host plus one client over PeerJS, with snapshots and interpolation. Both can carry the same piece.
3. **First level**: The garden shed from level JSON, with generated drawings, the drawings item, a timer and scoring.
4. **Feel pass**: Ragdolls, climbing, sound effects and tuning snap tolerances.
5. **Playtest with friends**: Add TURN if anyone can't connect.
