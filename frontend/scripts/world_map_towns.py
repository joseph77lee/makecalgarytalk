#!/usr/bin/env python3
"""
World Map towns (requirement.md v1.59 9, M32): the parts of every island plan the World Map needs
to lay each community's town (its land bounds, place lots, house lots, trees and persona), in one
file, so the map makes one request instead of one per community (223 files, about 2.3 MB).

  python3 -I frontend/scripts/world_map_towns.py

Input:   frontend/public/islands/<CODE>.json (island plans, frontend/scripts/island_plans.py)
Output:  frontend/public/worldmap/towns.json
         {"v": 1, "towns": {CODE: {"persona": str|null, "bounds": [x0, z0, x1, z1],
                                   "lots": {key: [x, z, w, d(, face)]}, "houses": [x, z, ...],
                                   "trees": [x, z, ...]}}}

Run it again after island plans change; worldMapTowns.test.ts fails when the file is out of date.
Standard library only.
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
ISLANDS = ROOT / "public" / "islands"
OUT = ROOT / "public" / "worldmap" / "towns.json"


def town(plan: dict) -> dict:
    t = plan["tiles"]
    xs, zs = t[0::3], t[1::3]
    return {
        "persona": plan.get("persona"),
        "bounds": [min(xs), min(zs), max(xs) + 1, max(zs) + 1],
        "lots": plan["lots"],
        "houses": plan["houses"],
        "trees": plan["trees"],
    }


def main() -> None:
    towns = {}
    for f in sorted(ISLANDS.glob("*.json")):
        plan = json.loads(f.read_text())
        towns[plan["code"]] = town(plan)
    OUT.write_text(json.dumps({"v": 1, "towns": towns}, separators=(",", ":"), sort_keys=True) + "\n")
    print(f"{len(towns)} towns -> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
