# Construction Game: 3D Assets

Free models for the game. We need glTF (`.gltf` / `.glb`) files; see [tech-stack.md](tech-stack.md).

## Approach
- **Building pieces** (walls, floors, beams) are basically boxes. Start with pieces made in code, sized exactly to fit the snap slots. Swap in proper models later.
- **Characters and site props** are hard to make in code, so finding models for them matters most.
- **Style**: Stick mostly to KayKit or Kenney so the look stays consistent.

## Downloaded
All packs are extracted in `docs/downloads/` (about 50 MB). Move what we use into `public/models/` once the project is set up.

To save space, only glTF/glb copies were kept where a pack had them. The zips are deleted, along with packs we won't use: Quaternius characters (too realistic), Kenney Brick Kit, Kenney Fantasy Town Kit and KayKit Block Bits. Any of them can be re-downloaded.

Every pack below includes a CC0 license file (free for commercial use, no attribution required), except where noted.

### Characters (in use)
| Pack | Formats | Contents |
|------|---------|----------|
| Google Drive character pack (`gdrive-gltf`) | glTF (converted to glb) | 52 rigged, animated low-poly characters: workers, soldiers, chefs, doctors, knights, ninjas, pirates, vikings, zombies, a cow, a pug and more. One shared 23-bone skeleton and 17 clips (Idle, Walk, Run, Jump, Walk_Carry, PickUp, Victory, ...). **All copied to `public/models/characters/`; players use Worker_Male for now.** No license file; looks like Quaternius' Ultimate Animated Character Pack (CC0), unconfirmed. |

### Characters & Animations (not used)
| Pack | Formats | Contents |
|------|---------|----------|
| KayKit Adventurers 2.0 (free) | glTF, glb | Barbarian, Knight, Mage, Ranger, Rogue, Rogue Hooded. Medium rig. Not used: players are simple shape-people ragdolls. |
| KayKit Character Animations 1.1 | glb | Animation sets for the medium and large rigs: basic and advanced movement, general, tools, simulation, combat, special. Includes two mannequins. |

### Building Pieces
| Pack | Formats | Contents |
|------|---------|----------|
| Kenney Building Kit | glb | Walls (plain, window, doorway, half, low, corners), floors, columns, stairs, flat roof pieces, doors, gutters. **Best match for the buildings.** |
| KayKit Prototype Bits 1.1 (free) | glTF | Primitive walls, floors, beams, pillars, slopes, stairs, doors, windows, plus boxes, barrels and pallets. Good for prototyping. |

### Construction Site & Environment
| Pack | Formats | Contents |
|------|---------|----------|
| Majadroid House Construction Site | FBX, .blend | Half-built building, ground, road, fence, ramp, two cranes, trucks, cargo and office containers, construction materials. Objects are grouped by category, not split into single props. |
| Contruction Site Kit | FBX | Scaffolding (4), planks (4), steel beam, stairs, wood platform, barrier, warning cone, chemical toilet, rivets. **No license file included.** Check the download page before shipping it. |
| KayKit City Builder Bits 1.0 (free) | glTF | Buildings, roads, cars, street lights, traffic lights, dumpster, bench, boxes. Good for surroundings. |
| Kenney City Kit Industrial 2.0 | glb | Industrial buildings, chimneys, tanks, shipping containers, water tower, solar panels, windmills. |

### Notes
- **FBX-only packs** (Majadroid and Contruction Site Kit): Three.js can load FBX directly with `FBXLoader`. Converting them to glb gives smaller files, using Blender (not installed) or the `FBX2glTF` command-line tool.
- **Hard hats**: None of the packs include a hard hat. One could be modelled as a simple accessory, or made in code from a half-sphere and a brim.

## Other Places to Search
- [KayKit (Kay Lousberg) on itch.io](https://kaylousberg.itch.io/): most packs have a free tier and are CC0.
- [Kenney.nl](https://kenney.nl/assets): hundreds of CC0 packs.
- [Quaternius](https://quaternius.com) and the [Quaternius collection on OpenGameArt](https://opengameart.org/content/all-cc0-uploader-quaternius): all CC0.
- [Poly Pizza](https://poly.pizza): a search engine for free low-poly models, with each model's license shown.
- [itch.io free 3D low-poly assets](https://itch.io/game-assets/free/tag-3d/tag-low-poly).
- [Sketchfab](https://sketchfab.com): filter by "Downloadable" and a CC0 or CC-BY license. CC-BY requires crediting the creator.
