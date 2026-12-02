"""
The community track's starter steps of every community (requirement.md v1.55 §7.6, §7.6c), as build
map step rows: shared by supabase/data/build_map_seed.py (the gamecore seed) and
frontend/scripts/island_plans.py (the island lots), so both use the same keys.

A starter step's key is `<model key>@<community code>` (e.g. `real.soccer-field@MAH`); the client
draws the model named before the `@`. Required actions are fixed (§7.6): a small touch 3, the real
places (fallback places included) 5, 8 and 10 in the order they come.
Standard library only.
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def starter_rows(build=None, places=None):
    """Step rows for every community's 5 starter steps, in community then step order."""
    build = build or json.loads((HERE / "build_map.json").read_text())
    places = places or json.loads((HERE / "community_real_places.json").read_text())
    track = build["communityTrack"]
    real_actions = track["starterActions"]["real"]
    rows = []
    for code, c in sorted(places["communities"].items()):
        n_real = 0
        for i, model in enumerate(c["starter"], start=1):
            if model.startswith("touch."):
                kind = places["kinds"][model]
                label, tiles, site, actions = kind["label"], kind["tiles"], "plaza", track["starterActions"]["touch"]
            else:
                if model in places["kinds"]:
                    kind = places["kinds"][model]
                    label, tiles, site = c.get("names", {}).get(model) or kind["label"], kind["tiles"], "park"
                else:  # a fallback place (Fire pit, Warming hut, Skating rink)
                    fb = track["fallback"][model]
                    label, tiles, site = fb["label"], fb["tiles"], fb["site"]
                actions = real_actions[min(n_real, len(real_actions) - 1)]
                n_real += 1
            rows.append({
                "key": f"{model}@{code}",
                "label": label,
                "track": "community",
                "step": i,
                "tiles": tiles,
                "site": site,
                "community": code,
                "fixedActions": actions,
            })
    return rows
