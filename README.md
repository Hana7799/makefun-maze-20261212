# makefun-maze-20261212

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/Hana7799/makefun-maze-20261212/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/Hana7799/makefun-maze-20261212/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**LANTERNBOUND — the maze moves every time you take a key.** Carry the last lantern through 24 campaign mazes in 6 biomes (Ember Crypt, Jade Hollow, Frost Vault, Violet Deep, Sand Reliquary, Coral Grotto), plus endless descent, a daily seed everyone shares, time trial, a seed lab with shareable codes, and a maze editor you can playtest. Five procedural generators (recursive backtracker, Prim, Kruskal, Wilson, braid) build every maze from a deterministic seed; taking a coloured key opens its door — and shifts three walls somewhere in the maze, never sealing you in.

## What's inside

- **Fog of war + lantern radius**, and a **minimap that fills as you explore** (exit, keys, doors, vault and nearby hunters marked)
- **4 hunter kinds with real pathfinding**: Chaser (BFS straight at you), Patroller (waypoint loop, lunges when close), Ambusher (cuts to the cell ahead of you), Scent Hunter (follows your breadcrumb trail) — each labelled with live distance
- **Keys & colour doors, switch-gates, treasure vaults** (+600 and a heart), **spikes, crumbling floors, teleporter pairs, one-way passages, moving wall blocks**
- **7 power-ups**: dash charges, X-ray fog vision, breadcrumb trail, freeze hunters, gem magnet, lantern oil, heart
- **Timed and counted runs**: par time, steps vs optimal path, % explored, walls shifted, combo scoring, grades (S/A/B/C), 3 stars per level, 12 achievements, localStorage progress/unlocks/settings
- **Hint path** (BFS to next key or the dawn gate, -50 score), dash, breadcrumbs, pause/help/settings, touch D-pad + swipe, procedural WebAudio sound and music (mutable)
- Static files, no network, no assets — every sprite, wall and sound is drawn/synthesised in code

## How to play

- Move: WASD / arrow keys / swipe / on-screen D-pad · Dash: Shift or Space · Hint: H · Breadcrumb: B · Pause: P · Sound: M
- Reach the ☀ dawn gate. Keys open their colour door — but every key moves the walls, so the route home is never the route you memorised.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Or open `game/index.html` directly in a desktop browser — the game runs from static files with no network request. Screenshot states: `?shot=cover|hunt|vault|victory`.

## Screenshots

The cover is a mid-hunt action moment (key taken, walls shifting, chaser closing, hint path lit); the rest show four frozen hunters under X-ray, a treasure vault opening, and the S-grade dawn screen — all real renders of the game's own code.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ne64sp4n&utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
