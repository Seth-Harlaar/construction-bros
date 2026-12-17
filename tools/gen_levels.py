"""
Writes src/levels/smallHouse.json, twoStoreyHouse.json, watchtower.json and officeBlock.json (overwriting them).
Run from anywhere: python tools/gen_levels.py <path to the project root>
Edit the numbers here rather than the JSON, then re-run and check `npm test` (every level must build).
"""
import json, math, os, sys
os.chdir(sys.argv[1])



def r(v):
    return [round(x, 3) for x in v]


def dump(path, d):
    j = lambda x: json.dumps(x, separators=(", ", ": "))
    lines = ["{", f'  "name": {json.dumps(d["name"])},', f'  "description": {json.dumps(d["description"])},', '  "ghosts": true,', '  "kinds": {']
    ks = list(d["kinds"].items())
    lines += [f"    {json.dumps(k)}: {j(v)}" + ("," if i < len(ks) - 1 else "") for i, (k, v) in enumerate(ks)]
    lines.append("  },")
    if "spawn" in d:
        lines.append(f'  "spawn": {j(d["spawn"])},')
    for key in ["pieces", "slots", "terrain"]:
        lines.append(f'  "{key}": [')
        items = d[key]
        lines += ["    " + j(x) + ("," if i < len(items) - 1 else "") for i, x in enumerate(items)]
        lines.append("  ]" + ("," if key != "terrain" else ""))
    lines.append("}")
    open(path, "w", encoding="utf8", newline="\n").write("\n".join(lines) + "\n")


STEP_DEPTH = 0.4
STAIR_WIDTH = 1.2


def stair_slots(x_inner, levels, z_min, z_max):
    """
    Stairs to build on the -x side of a building, running along z: a flight up to the first level from the +z end, a walkway
    beside the building at each level, and switchback flights in lanes further out with landings.
    Steps are all one kind (STAIR_WIDTH x 0.2 x STEP_DEPTH), so flights get as many as their length needs.
    """
    out = []
    lane_x = lambda i: x_inner - STAIR_WIDTH * (i + 0.5)
    n = len(levels)
    length = z_max - z_min
    count = 0

    def step(x, top, z):
        nonlocal count
        count += 1
        out.append({"id": f"step-{count}", "kind": "step", "position": r([x, top - 0.1, z])})

    steps = round(levels[0] / 0.25)
    for k in range(1, steps + 1):
        step(lane_x(0), levels[0] * k / steps, z_max + STEP_DEPTH * (steps - k + 0.5))
    for i, h in enumerate(levels):
        out.append({"id": f"walkway-{i}", "kind": "walkway", "position": r([lane_x(0), h - 0.1, (z_min + z_max) / 2])})
    for i in range(1, n):
        lo, hi = levels[i - 1], levels[i]
        steps = round(length / STEP_DEPTH)
        up_positive = i % 2 == 1
        # The last step is the landing.
        for k in range(1, steps):
            top = lo + (hi - lo) * k / steps
            z = z_min + STEP_DEPTH * (k - 0.5) if up_positive else z_max - STEP_DEPTH * (k - 0.5)
            step(lane_x(i), top, z)
        lanes = n
        cx = x_inner - STAIR_WIDTH * lanes / 2
        z = z_max + 0.7 if up_positive else z_min - 0.7
        out.append({"id": f"landing-{i}", "kind": "landing", "position": r([cx, hi - 0.1, z])})
    return out


def flat(size):
    """Rotation and footprint for lying a box on its biggest face."""
    sx, sy, sz = size
    m = min(size)
    if m == sy:
        return [0, 0, 0], (sx, sz), sy
    if m == sz:
        return [90, 0, 0], (sx, sy), sz
    return [0, 0, 90], (sy, sz), sx


def yard(kinds, slots, x0, z0, z1, gap=0.5, prefix=None):
    """Lay one piece per slot flat in columns starting at x0, between z0 and z1."""
    pieces = []
    x = x0
    z = z0
    col_width = 0
    counts = {}
    for slot in slots:
        kind = slot["kind"]
        rot, (fx, fz), h = flat(kinds[kind]["size"])
        if z + fz > z1:
            x += col_width + gap
            z = z0
            col_width = 0
        counts[kind] = counts.get(kind, 0) + 1
        label = (prefix or {}).get(kind, kind[:1].upper()) + str(counts[kind])
        p = {"id": label, "label": label, "kind": kind, "position": r([x + fx / 2, h / 2 + 0.01, z + fz / 2])}
        if rot != [0, 0, 0]:
            p["rotation"] = rot
        pieces.append(p)
        z += fz + gap
        col_width = max(col_width, fx)
    return pieces


# ---------------------------------------------------------------------------------------------------
# Shared house shell: 6 x 5 m, walls 2.4 tall and 0.15 thick.
T = 0.15
H = 2.4
X_WALL = 3 - T / 2  # side walls
Z_WALL = 2.5 - T / 2  # front and back walls
SIDE_HALF = 2.35 / 2  # side wall panels fit between the front and back walls


def floor_slots(y_top, tag):
    return [{"id": f"{tag}floor-{i}{j}", "kind": "floor", "position": r([x, y_top - 0.1, z])}
            for i, x in enumerate([-2, 0, 2]) for j, z in enumerate([-1.25, 1.25])]


def back_wall(base, tag):
    y = base + H / 2
    return [{"id": f"{tag}back-{i}", "kind": "wall", "position": r([x, y, -Z_WALL])} for i, x in enumerate([-2, 0, 2])]


def front_with_door(base, tag):
    y = base + H / 2
    return [
        {"id": f"{tag}front-left", "kind": "wall", "position": r([-2, y, Z_WALL])},
        {"id": f"{tag}front-right", "kind": "wall", "position": r([2, y, Z_WALL])},
        {"id": f"{tag}jamb-left", "kind": "jamb", "position": r([-0.75, y, Z_WALL])},
        {"id": f"{tag}jamb-right", "kind": "jamb", "position": r([0.75, y, Z_WALL])},
        {"id": f"{tag}lintel", "kind": "lintel", "position": r([0, base + H - 0.25, Z_WALL])},
    ]


def side(base, tag, x_sign, window):
    x = x_sign * X_WALL
    name = "left" if x_sign < 0 else "right"
    out = [{"id": f"{tag}{name}-back", "kind": "side", "position": r([x, base + H / 2, -SIDE_HALF]), "rotation": [0, 90, 0]}]
    if window:
        out += [
            {"id": f"{tag}{name}-sill", "kind": "sill", "position": r([x, base + 0.45, SIDE_HALF]), "rotation": [0, 90, 0]},
            {"id": f"{tag}{name}-head", "kind": "head", "position": r([x, base + H - 0.3, SIDE_HALF]), "rotation": [0, 90, 0]},
        ]
    else:
        out.append({"id": f"{tag}{name}-front", "kind": "side", "position": r([x, base + H / 2, SIDE_HALF]), "rotation": [0, 90, 0]})
    return out


ROOF_ANGLE = 28
ROOF_SLOPE = 3.1
ROOF_T = 0.12


def house_roof(eave):
    a = math.radians(ROOF_ANGLE)
    half = ROOF_SLOPE * math.cos(a)
    rise = ROOF_SLOPE * math.sin(a)
    y = eave + rise / 2 + (ROOF_T / 2) / math.cos(a)
    out = []
    for i, x in enumerate([-2.2, 0, 2.2]):
        out.append({"id": f"roof-back-{i}", "kind": "roof", "position": r([x, y, -half / 2]), "rotation": [-ROOF_ANGLE, 0, 0]})
        out.append({"id": f"roof-front-{i}", "kind": "roof", "position": r([x, y, half / 2]), "rotation": [ROOF_ANGLE, 0, 0]})
    out.append({"id": "ridge", "kind": "ridge", "position": r([0, eave + rise + 0.1, 0])})
    return out


HOUSE_KINDS = {
    "floor": {"size": [2, 0.2, 2.5], "weight": "light", "color": "#b39b7a"},
    "wall": {"size": [2, H, T], "weight": "medium", "color": "#e8dcc4"},
    "jamb": {"size": [0.5, H, T], "weight": "light", "color": "#d8c8a8"},
    "lintel": {"size": [1, 0.5, T], "weight": "light", "color": "#a8784c"},
    "side": {"size": [2.35, H, T], "weight": "medium", "color": "#dfd2b8"},
    "sill": {"size": [2.35, 0.9, T], "weight": "light", "color": "#cdb994"},
    "head": {"size": [2.35, 0.6, T], "weight": "light", "color": "#cdb994"},
    "roof": {"size": [2.2, ROOF_T, ROOF_SLOPE], "weight": "light", "color": "#9c4a3c"},
    "ridge": {"size": [6.8, 0.2, 0.2], "weight": "heavy", "color": "#6b5640"},
}
LABELS = {"landing": "LD", "floor": "F", "wall": "W", "jamb": "J", "lintel": "L", "side": "S", "sill": "WS", "head": "WH", "roof": "R",
          "ridge": "RB", "step": "ST", "beam": "B", "front-sill": "FS", "front-head": "FH"}

# ---- Small House ----
small_slots = floor_slots(0.2, "") + back_wall(0.2, "") + front_with_door(0.2, "") + side(0.2, "", -1, True) + side(0.2, "", 1, True) + house_roof(0.2 + H) + [
    {"id": "front-step", "kind": "step", "position": [0, 0.1, 3.2]},
]
small_kinds = dict(HOUSE_KINDS)
small_kinds["step"] = {"size": [2, 0.2, 0.8], "weight": "medium", "color": "#9b9b94"}
small = {
    "name": "Small House",
    "description": "A one-room house with a front door, two windows and a pitched roof. The ridge beam takes three.",
    "kinds": small_kinds,
    "slots": small_slots,
    "pieces": yard(small_kinds, small_slots, 7, -12, 12, prefix=LABELS),
    "spawn": [1.5, 0, 7],
    "terrain": [],
}
dump("src/levels/smallHouse.json", small)

# ---- Two-Storey House: 8 x 7.5 m, with the stairs inside along the west wall ----
UP = 0.2 + H  # top of the ground floor walls: 2.6
BEAM_H = 0.25
UPPER_FLOOR = UP + BEAM_H + 0.2  # 3.05
BIG_W = 8
BIG_D = 7.5
BIG_X = BIG_W / 2 - T / 2  # side wall planes
BIG_Z = BIG_D / 2 - T / 2  # front and back wall planes
BAYS_X = [-3, -1, 1, 3]  # 2 m wall bays and floor columns
ROWS_Z = [-2.5, 0, 2.5]  # 2.5 m floor rows
SIDE_W = (BIG_D - 2 * T) / 3  # three side panels between the front and back walls
SIDES_Z = [-SIDE_W, 0, SIDE_W]
# Stairs: a lane along the inside of the west wall, climbing from the front towards -z onto the
# upper floor's back-west panel. The upper panels above them are left out (the stairwell).
STAIR_X = -BIG_W / 2 + T + 0.1 + STAIR_WIDTH / 2
STAIR_TOP_Z = ROWS_Z[0] + 1.25  # the back row's front edge, where the stairs arrive
STEPS_UP = 12
STAIRWELL = {(0, 1), (0, 2)}  # (bay, row) of upper floor panels left out

two_kinds = dict(HOUSE_KINDS)
two_kinds["side"] = {"size": [SIDE_W, H, T], "weight": "medium", "color": "#dfd2b8"}
two_kinds["sill"] = {"size": [SIDE_W, 0.9, T], "weight": "light", "color": "#cdb994"}
two_kinds["head"] = {"size": [SIDE_W, 0.6, T], "weight": "light", "color": "#cdb994"}
two_kinds["front-sill"] = {"size": [2, 0.9, T], "weight": "light", "color": "#cdb994"}
two_kinds["front-head"] = {"size": [2, 0.6, T], "weight": "light", "color": "#cdb994"}
two_kinds["beam"] = {"size": [6.3, BEAM_H, 0.25], "weight": "heavy", "color": "#7a8a99"}
two_kinds["step"] = {"size": [STAIR_WIDTH, 0.2, STEP_DEPTH], "weight": "light", "color": "#9b9b94"}

BIG_ROOF_W = (BIG_W + 0.6) / 4
BIG_ROOF_SLOPE = (BIG_D / 2 + 0.3) / math.cos(math.radians(ROOF_ANGLE))
two_kinds["roof"] = {"size": [round(BIG_ROOF_W, 3), ROOF_T, round(BIG_ROOF_SLOPE, 3)], "weight": "light", "color": "#9c4a3c"}
two_kinds["ridge"] = {"size": [BIG_W + 0.8, 0.2, 0.2], "weight": "heavy", "color": "#6b5640"}


def big_floor(y_top, tag, skip=frozenset()):
    return [{"id": f"{tag}floor-{i}{j}", "kind": "floor", "position": r([x, y_top - 0.1, z])}
            for i, x in enumerate(BAYS_X) for j, z in enumerate(ROWS_Z) if (i, j) not in skip]


def big_walls(base, tag, front, east_window):
    """Back wall, front wall (with the door in bay 2, or windows in the middle bays) and both sides."""
    y = base + H / 2
    out = [{"id": f"{tag}back-{i}", "kind": "wall", "position": r([x, y, -BIG_Z])} for i, x in enumerate(BAYS_X)]
    if front == "door":
        out += [{"id": f"{tag}front-{i}", "kind": "wall", "position": r([x, y, BIG_Z])} for i, x in enumerate(BAYS_X) if i != 2]
        out += [
            {"id": f"{tag}jamb-left", "kind": "jamb", "position": r([BAYS_X[2] - 0.75, y, BIG_Z])},
            {"id": f"{tag}jamb-right", "kind": "jamb", "position": r([BAYS_X[2] + 0.75, y, BIG_Z])},
            {"id": f"{tag}lintel", "kind": "lintel", "position": r([BAYS_X[2], base + H - 0.25, BIG_Z])},
        ]
    else:
        out += [{"id": f"{tag}front-{i}", "kind": "wall", "position": r([x, y, BIG_Z])} for i, x in enumerate(BAYS_X) if i in (0, 3)]
        for i in (1, 2):
            out += [
                {"id": f"{tag}front-sill-{i}", "kind": "front-sill", "position": r([BAYS_X[i], base + 0.45, BIG_Z])},
                {"id": f"{tag}front-head-{i}", "kind": "front-head", "position": r([BAYS_X[i], base + H - 0.3, BIG_Z])},
            ]
    for name, x, window in (("west", -BIG_X, False), ("east", BIG_X, east_window)):
        for j, z in enumerate(SIDES_Z):
            if window and j == 1:
                out += [
                    {"id": f"{tag}{name}-sill", "kind": "sill", "position": r([x, base + 0.45, z]), "rotation": [0, 90, 0]},
                    {"id": f"{tag}{name}-head", "kind": "head", "position": r([x, base + H - 0.3, z]), "rotation": [0, 90, 0]},
                ]
            else:
                out.append({"id": f"{tag}{name}-{j}", "kind": "side", "position": r([x, y, z]), "rotation": [0, 90, 0]})
    return out


def big_roof(eave):
    a = math.radians(ROOF_ANGLE)
    half = BIG_ROOF_SLOPE * math.cos(a)
    rise = BIG_ROOF_SLOPE * math.sin(a)
    y = eave + rise / 2 + (ROOF_T / 2) / math.cos(a)
    xs = [BIG_ROOF_W * (i - 1.5) for i in range(4)]
    out = []
    for i, x in enumerate(xs):
        out.append({"id": f"roof-back-{i}", "kind": "roof", "position": r([x, y, -half / 2]), "rotation": [-ROOF_ANGLE, 0, 0]})
        out.append({"id": f"roof-front-{i}", "kind": "roof", "position": r([x, y, half / 2]), "rotation": [ROOF_ANGLE, 0, 0]})
    out.append({"id": "ridge", "kind": "ridge", "position": r([0, eave + rise + 0.1, 0])})
    return out


# Steps rise from the ground floor (0.2) to the upper floor; the last rise is onto the floor itself.
stair_rise = (UPPER_FLOOR - 0.2) / STEPS_UP
two_stairs = [{"id": f"step-{k}", "kind": "step",
               "position": r([STAIR_X, 0.2 + stair_rise * k - 0.1, STAIR_TOP_Z + STEP_DEPTH * (STEPS_UP - 1 - k + 0.5)])}
              for k in range(1, STEPS_UP)]
two_slots = (
    big_floor(0.2, "g-") + big_walls(0.2, "g-", "door", True)
    # The beams stop short of the stairwell.
    + [{"id": f"beam-{i}", "kind": "beam", "position": r([BIG_W / 2 - 0.1 - 3.15, UP + BEAM_H / 2, z])} for i, z in enumerate([-1.25, 1.25])]
    + two_stairs
    + big_floor(UPPER_FLOOR, "u-", STAIRWELL) + big_walls(UPPER_FLOOR, "u-", "windows", True)
    + big_roof(UPPER_FLOOR + H)
)
two = {
    "name": "Two-Storey House",
    "description": "A bigger house over two floors. The upper floor sits on two heavy steel beams, and the stairs up go inside along the left wall.",
    "kinds": two_kinds,
    "slots": two_slots,
    "pieces": yard(two_kinds, two_slots, 7.5, -16, 16, prefix=LABELS),
    "spawn": [1.5, 0, 8],
    "terrain": [],
}
dump("src/levels/twoStoreyHouse.json", two)

# ---- Watchtower: 4 x 4 m, three storeys, a lookout and a roof ----
FOOT = 0.4
STOREY = 2.4
DECK = 0.2
POST = 0.25
P = 1.65  # post centres
decks = [FOOT + STOREY + DECK, FOOT + 2 * (STOREY + DECK), FOOT + 3 * (STOREY + DECK)]  # 3.0, 5.6, 8.2
tw_kinds = {
    "footing": {"size": [0.7, FOOT, 0.7], "weight": "heavy", "color": "#9b9b94"},
    "post": {"size": [POST, STOREY, POST], "weight": "medium", "color": "#8a6a48"},
    "deck": {"size": [2, DECK, 2], "weight": "light", "color": "#b8956a"},
    "brace": {"size": [3.6, 0.12, 0.12], "weight": "light", "color": "#7a5c3e"},
    "rail": {"size": [4, 1, 0.1], "weight": "light", "color": "#a07c55"},
    "roof-post": {"size": [0.15, 2, 0.15], "weight": "light", "color": "#8a6a48"},
    "roof": {"size": [2.4, 0.12, 4.6], "weight": "light", "color": "#5b4a43"},
    "ridge": {"size": [0.2, 0.2, 4.8], "weight": "heavy", "color": "#6b5640"},
    "flagpole": {"size": [0.08, 2, 0.08], "weight": "light", "color": "#d0d0d0"},
    "flag": {"size": [0.9, 0.55, 0.03], "weight": "light", "color": "#e0503c"},
    "step": {"size": [STAIR_WIDTH, 0.2, STEP_DEPTH], "weight": "light", "color": "#9b9b94"},
    "walkway": {"size": [STAIR_WIDTH, 0.2, 4], "weight": "medium", "color": "#8f8f88"},
    "landing": {"size": [STAIR_WIDTH * 3, 0.2, 1.4], "weight": "medium", "color": "#8f8f88"},
}
corners = [(sx * P, sz * P) for sx in (-1, 1) for sz in (-1, 1)]
tw_slots = [{"id": f"footing-{i}", "kind": "footing", "position": r([x, FOOT / 2, z])} for i, (x, z) in enumerate(corners)]
brace_angle = math.degrees(math.atan2(STOREY, 2 * P))
for s in range(3):
    base = FOOT + s * (STOREY + DECK)
    mid = base + STOREY / 2
    tw_slots += [{"id": f"post-{s}-{i}", "kind": "post", "position": r([x, mid, z])} for i, (x, z) in enumerate(corners)]
    top = base + STOREY + DECK
    tw_slots += [{"id": f"deck-{s}-{i}{j}", "kind": "deck", "position": r([x, top - DECK / 2, z])}
                 for i, x in enumerate([-1, 1]) for j, z in enumerate([-1, 1])]
    sign = 1 if s % 2 == 0 else -1
    # Braces lie along x, tilted about Z across the north and south faces.
    for face, z in (("n", -1.95), ("s", 1.95)):
        tw_slots.append({"id": f"brace-{s}-{face}", "kind": "brace", "position": r([0, mid, z]), "rotation": r([0, 0, sign * brace_angle])})
lookout = decks[2]
# Rails on three sides; the west side is open to the stairs.
tw_slots += [
    {"id": "rail-n", "kind": "rail", "position": r([0, lookout + 0.5, -2.0])},
    {"id": "rail-s", "kind": "rail", "position": r([0, lookout + 0.5, 2.0])},
    {"id": "rail-e", "kind": "rail", "position": r([2.0, lookout + 0.5, 0]), "rotation": [0, 90, 0]},
]
tw_slots += [{"id": f"roof-post-{i}", "kind": "roof-post", "position": r([x * 1.12, lookout + 1, z * 1.12])} for i, (x, z) in enumerate(corners)]
eave = lookout + 2
a = math.radians(25)
half = 2.4 * math.cos(a)
rise = 2.4 * math.sin(a)
roof_y = eave + rise / 2 + 0.06 / math.cos(a)
ridge_y = eave + rise + 0.05
tw_slots += [
    {"id": "roof-west", "kind": "roof", "position": r([-half / 2, roof_y, 0]), "rotation": [0, 0, 25]},
    {"id": "roof-east", "kind": "roof", "position": r([half / 2, roof_y, 0]), "rotation": [0, 0, -25]},
    {"id": "ridge", "kind": "ridge", "position": r([0, ridge_y, 0])},
    {"id": "flagpole", "kind": "flagpole", "position": r([0, ridge_y + 1.1, -2.2])},
    {"id": "flag", "kind": "flag", "position": r([0.5, ridge_y + 1.75, -2.2])},
]
tw_slots += stair_slots(-2.2, decks, -2, 2)
TW_LABELS = {"footing": "FT", "post": "P", "deck": "D", "brace": "X", "rail": "RL", "roof-post": "RP", "roof": "R",
             "ridge": "RB", "flagpole": "FP", "flag": "FL", "step": "ST", "walkway": "WK", "landing": "LD"}
tower = {
    "name": "Watchtower",
    "description": "Three storeys of posts, decks and cross-braces, a lookout with rails, and a roof with a flag on top. Build the stairs as you go up: three flights.",
    "kinds": tw_kinds,
    "slots": tw_slots,
    "pieces": yard(tw_kinds, tw_slots, 8, -14, 14, prefix=TW_LABELS),
    "spawn": [2.5, 0, 6.5],
    "terrain": [],
}
dump("src/levels/watchtower.json", tower)
for d in (small, two, tower):
    print(d["name"], len(d["slots"]), "parts,", sum(1 for s in d["slots"] if d["kinds"][s["kind"]]["weight"] == "heavy"), "heavy,", len(d["terrain"]), "terrain blocks")

# ---- Office Block: two-storey steel frame, 6 x 4 bays of 3 m (18 x 12 m), stairs inside ----
GRID_X = [-9 + 3 * i for i in range(7)]
GRID_Z = [-6 + 3 * i for i in range(5)]
FOOTING = 0.3
COLUMN = 2.6
BEAM = 0.3
SLAB = 0.2
CLAD_Z = GRID_Z[-1] + 0.2  # front and back cladding planes, just outside the columns
CLAD_X = GRID_X[-1] + 0.2
levels_y = []  # floor tops: first floor and roof
y = FOOTING
for storey in range(2):
    y += COLUMN + BEAM + SLAB
    levels_y.append(round(y, 3))  # 3.4, 6.5
bays_x = [(GRID_X[i] + GRID_X[i + 1]) / 2 for i in range(len(GRID_X) - 1)]
bays_z = [(GRID_Z[i] + GRID_Z[i + 1]) / 2 for i in range(len(GRID_Z) - 1)]

# Stairs: two flights 2.4 m wide, side by side in the two west bays, both climbing towards -z and
# arriving at the floor edge at z = 0. Flight 1 (lane A, west bay) goes from the ground to the first floor; flight 2
# (lane B, next bay) from the first floor to the roof. The slabs over each flight are left out, and so
# are the beams that would be at head height over them.
OFFICE_STAIR_W = 2.4
LANE_A = -8.8 + OFFICE_STAIR_W / 2  # clear of the west columns and the x = -6 column line
LANE_B = -5.6 + OFFICE_STAIR_W / 2  # clear of the x = -6 and x = -3 column lines
# A little short of the main beam under the floor edge at z = 0.
STAIR_END_Z = 0.25
FIRST_HOLES = {(0, 2), (0, 3)}  # (bay x, bay z) of first-floor slabs over flight 1
ROOF_HOLES = {(1, 2), (1, 3)}  # roof slabs over flight 2
FIRST_MISSING_BEAMS = {(0, 3)}  # (bay x, grid z) of first-floor beams over flight 1
ROOF_MISSING_BEAMS = {(1, 3)}


def flight(lane_x, bottom, top, rises, tag):
    rise = (top - bottom) / rises
    # The last rise is onto the floor at the top, so there's one step fewer than rises.
    return [{"id": f"{tag}-step-{k}", "kind": "step",
             "position": r([lane_x, bottom + rise * k - 0.1, STAIR_END_Z + STEP_DEPTH * (rises - k - 0.5)])}
            for k in range(1, rises)]


office_kinds = {
    "footing": {"size": [0.8, FOOTING, 0.8], "weight": "medium", "color": "#9b9b94"},
    "column": {"size": [0.25, COLUMN, 0.25], "weight": "medium", "color": "#4f6b86"},
    "beam": {"size": [2.7, BEAM, 0.2], "weight": "medium", "color": "#5d7a96"},
    "main-beam": {"size": [2.7, BEAM, 0.3], "weight": "heavy", "color": "#3f5a74"},
    "slab": {"size": [2.9, SLAB, 2.9], "weight": "medium", "color": "#b5b1a8"},
    "glazing": {"size": [2.5, 2.5, 0.08], "weight": "light", "color": "#8fc7de"},
    "cladding": {"size": [2.5, 2.5, 0.1], "weight": "light", "color": "#c9ccd1"},
    "air-con": {"size": [1.6, 1.0, 1.2], "weight": "heavy", "color": "#d8dadc"},
    "sign": {"size": [4, 0.8, 0.1], "weight": "light", "color": "#f2b134"},
    "step": {"size": [OFFICE_STAIR_W, 0.2, STEP_DEPTH], "weight": "light", "color": "#9b9b94"},
}
office_slots = [{"id": f"footing-{i}-{j}", "kind": "footing", "position": r([x, FOOTING / 2, z])}
                for i, x in enumerate(GRID_X) for j, z in enumerate(GRID_Z)]
base = FOOTING
for s in range(2):
    tag = "g" if s == 0 else "u"
    holes = FIRST_HOLES if s == 0 else ROOF_HOLES
    missing = FIRST_MISSING_BEAMS if s == 0 else ROOF_MISSING_BEAMS
    col_mid = base + COLUMN / 2
    office_slots += [{"id": f"{tag}-column-{i}-{j}", "kind": "column", "position": r([x, col_mid, z])}
                     for i, x in enumerate(GRID_X) for j, z in enumerate(GRID_Z)]
    beam_y = base + COLUMN + BEAM / 2
    for j, z in enumerate(GRID_Z):
        kind = "main-beam" if z == 0 else "beam"
        office_slots += [{"id": f"{tag}-beam-{i}-{j}", "kind": kind, "position": r([x, beam_y, z])}
                         for i, x in enumerate(bays_x) if (i, j) not in missing]
    slab_y = base + COLUMN + BEAM + SLAB / 2
    office_slots += [{"id": f"{tag}-slab-{i}-{j}", "kind": "slab", "position": r([x, slab_y, z])}
                     for i, x in enumerate(bays_x) for j, z in enumerate(bays_z) if (i, j) not in holes]
    # Walls: glass across the front, cladding round the back and sides.
    wall_y = base + 0.05 + 2.5 / 2
    office_slots += [{"id": f"{tag}-glazing-{i}", "kind": "glazing", "position": r([x, wall_y, CLAD_Z])} for i, x in enumerate(bays_x)]
    office_slots += [{"id": f"{tag}-back-{i}", "kind": "cladding", "position": r([x, wall_y, -CLAD_Z])} for i, x in enumerate(bays_x)]
    for side, x in (("west", -CLAD_X), ("east", CLAD_X)):
        office_slots += [{"id": f"{tag}-{side}-{j}", "kind": "cladding", "position": r([x, wall_y, z]), "rotation": [0, 90, 0]}
                         for j, z in enumerate(bays_z)]
    base = levels_y[s]
office_slots += flight(LANE_A, 0, levels_y[0], 14, "a") + flight(LANE_B, levels_y[0], levels_y[1], 13, "b")
roof = levels_y[1]
office_slots += [
    {"id": "air-con", "kind": "air-con", "position": r([4.5, roof + 0.5, -3])},
    {"id": "sign", "kind": "sign", "position": r([0, roof + 0.4, CLAD_Z])},
]
OFFICE_LABELS = {"footing": "FT", "column": "C", "beam": "B", "main-beam": "MB", "slab": "SL", "glazing": "G",
                 "cladding": "CL", "air-con": "AC", "sign": "SG", "step": "ST"}
office = {
    "name": "Office Block",
    "description": "A commercial job, 18 x 12 m: footings, a two-storey steel frame with heavy main beams, precast floor slabs, a glass front, cladding, a sign and an air-con unit for the roof. The stairs go inside.",
    "kinds": office_kinds,
    "slots": office_slots,
    "pieces": yard(office_kinds, office_slots, 12, -32, 32, prefix=OFFICE_LABELS),
    "spawn": [0, 0, 10],
    "terrain": [],
}
dump("src/levels/officeBlock.json", office)
d = office
print(d["name"], len(d["slots"]), "parts,", sum(1 for s in d["slots"] if d["kinds"][s["kind"]]["weight"] == "heavy"), "heavy,", len(d["terrain"]), "terrain blocks")
