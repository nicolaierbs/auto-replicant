# Control Room for replicant.space

A dashboard, a prompt box and an autopilot for your account at [replicant.space](https://replicant.space/), a game about self-replicating space probes that you play through an API.

The Control Room runs on your own computer. It remembers what it has seen of the game, so it needs few requests, and it keeps working through your plan while you do something else.

This is a private hobby project and not affiliated with replicant.space.

## What it does

- **Dashboard:** tabs, made for a desktop screen. **Star map** shows for every foothold how many Mining Drones are at work, open sites, asteroids on their way and requests for help, every flight between the stars with its load, and the planets of the system you click; layers, search and zoom help when it gets crowded. It is a 3D map you turn by dragging and enlarge with the wheel, or a flat one, and in 3D it shows all known stars of the game if you like, about 157,000. **Fleet** lists every device by system or by kind, with a filter and what is aboard each carrier. **Orders** has what happens next, all orders, recommendations and the switches of the automations. **Defense** shows every asteroid on its way to one of your planets, how far it is pushed aside and when it will be clear, where your Propulsors are, and how earlier ones ended. **Terraforming** follows a planet you make fit for humans: its seven readings with their course and the range each one needs, what is done and what comes next, how hard each device works, and what is on the way there. **Printing**, **Resources** and **Log** hold the rest. **Leaderboards** shows the fastest times in the simulations, the jobs done at the colony stations and what players gave to megastructures, with your own replicants marked; the game has these lists only in its API.
- **Prompt box:** on top of every tab, type commands such as `print survey drone next` or `why A1B2C3D4`. `help` lists them all.
- **Print list:** splits your prints between the Autofactories and vessels at your base, also those of your other replicants, and says what is missing.
- **Automations:** idle Mining Drones mine what is lowest in stock, idle Survey Drones look for new sites, worn devices get repaired, every system gets a Maintenance Drone, every populated planet an FTL Beacon, every request by its inhabitants is met (devices they ask for get printed and delivered), every Galactic Observatory with nothing to do moves on to a foothold of its own and looks for new stars, another vessel is printed when something has waited an hour for a free one and materials are plenty (every third one a Cargo Vessel), every foothold keeps at least one Mining Drone, every incoming asteroid is pushed aside by Propulsors before anything else gets done, a reserve of Propulsors refills itself, and missing materials are fetched, also from other star systems. If you like, a vessel sets up one foothold after the other, a second replicant with its own vessel first. Each can be switched on or off.
- **Long orders:** scout unexplored stars, set up footholds (two at once if a second vessel is free), deliver drones to them, place FTL Beacons, replicate into a System Hub, a new vessel or a Cargo Vessel, move a System Hub or a Galactic Observatory, divert an incoming asteroid, keep a reserve of Propulsors for the next one, travel to Sol and back, go shopping there for new blueprints, and follow the story trail “The Long Way Home” through the wormhole, on request by trying all of its paths, with a stop at a research centre or at the beacons that look for helpers for a megastructure if you like. They survive restarts.
- **Decision log:** every move is recorded with its reason, and you can query the log with SQL.

## What you need

- [Node.js](https://nodejs.org/), developed with version 26. There are no packages to install.
- An account at replicant.space and its API key, see [how to register](https://replicant.space/docs/authentication/).
- macOS for the background service (`service.sh`) and for keeping the computer awake. The rest is plain Node.js. It also runs as an app in Home Assistant OS, see below.

Optional:

- [DuckDB](https://duckdb.org/) for SQL queries on the decision log (`brew install duckdb`). Without it, decisions are only written to a text file.
- [Claude Code](https://claude.com/claude-code), signed in, to answer free text in the prompt box. It gets the game status and your recent messages, no tools and no API key, and can only suggest commands from the fixed list. The fixed commands work without it.

## Getting started

```bash
git clone https://github.com/nicolaierbs/auto-replicant.git
cd auto-replicant
./set-key.sh
node control.js serve
```

`set-key.sh` asks for your API key with hidden input, checks it with the game server and saves it in `.env`. Then open <http://localhost:4173>.

To run it in Home Assistant instead, see [DOCS.md](DOCS.md).

To keep the Control Room running in the background on a Mac, also after a restart, use this instead of `node control.js serve`:

```bash
./service.sh on
```

`./service.sh off`, `restart` and `status` do what they say.

### Practice without an account

The dashboard has a practice mode with made-up data. It needs a web server, but no key:

```bash
python3 -m http.server 8080 --bind 127.0.0.1 --directory dashboard
```

Open <http://localhost:8080> and choose “Practice without an account”.

## Using it

Everything works in the prompt box of the dashboard, and in the terminal with `node control.js say "…"`. Some examples:

| Command | What happens |
| --- | --- |
| `plan` | Shows what is printing, waiting and on its way |
| `print 2 mining drones` | Adds them to the print list |
| `goal autofactory` | Collects materials for it |
| `transport 40 conductive from planet 1 to belt` | Sends free transporters until it is done |
| `scout` | Your vessel visits all unexplored stars and returns |
| `foothold SYSTEM` | Takes an FTL Relay and drones there and sets them up |
| `run the simulations` | Another replicant flies to the datacentre with Compute Cores and plays the timed scenarios for the leaderboards: four about mining, then Terraforming Training |
| `contribute 20 compute cores to PLACE` | Prints what is missing, then another replicant flies the devices to a megastructure and hands them over |
| `NAME: switch to project 1, then NAME contributes` | That replicant flies to the sign-up beacons and changes the megastructure the account works on, finds its site, and the second one brings the first devices. Other players can read the comment it leaves, so it asks first |
| `look for blueprints for PLACE at STAR and STAR` | Another replicant explores far systems with life and meets requests there, because they teach the blueprints a megastructure still needs |
| `NAME: terraform PLANET` | Has a colony world measured, prints the terraforming devices, brings them on Surge Carriers and steers them until humans can live there |
| `NAME: research at STAR` | Another replicant flies to a datacentre, studies every open topic for new blueprints and comes back |
| `find Bill` | Tracks down Bill’s hidden shop, which moves on every day: FTL Beacons at SOL and the stars around it log the direction he flies in, your vessel follows and trades for devices you can’t print yet |
| `do station jobs at Thalassa` | Another replicant flies to that colony station and takes one contract after another off its job board, until it leads the list of helpers there |
| `station tour` | The same at one station after another, until one of your replicants leads every list and the overall one; the stations allow about one job a day. While it waits, it terraforms the world of each station, `auto terraforming off` stops that |
| `next foothold` | Finds the next system itself, scouting new stars if needed, and sets one up |
| `deliver 3 survey drones to SYSTEM` | Prints them at the base and flies them over |
| `bring spare drones home` | Footholds without an open site keep a small crew, the other drones come back to the base |
| `repair all` | Repairs everything worn at the base; with `auto repair on` that happens by itself |
| `auto repair off` | Switches one automation off |
| `pause`, `resume` | Stops and restarts the whole plan |

Orders with large consequences ask first. In the terminal, add `--yes` to confirm.

More commands for the terminal:

```bash
node control.js                                # status report
node control.js get /path                      # look something up, from memory if it is fresh
node control.js travel UNIT PLACE --dry-run    # check a trip without flying
node control.js sql "SELECT source, count(*) FROM decisions GROUP BY 1"
```

## Learning the game

[Ten short tutorials](tutorials/README.md) explain how replicant.space works and what turned out to be good practice, from the first scan to asteroids, automation and the leaderboards. They contain no spoilers and do not need the Control Room.

## Your key and your data

- The API key is only in `.env`, and your game data only in `state/`. Git ignores both.
- The service only listens on your own computer (127.0.0.1) and refuses requests from other websites.
- The key is only sent to `api.replicant.space`.

## Development

```bash
node --test
```

The tests play against simulated servers, so they need neither a key nor a connection. [CLAUDE.md](CLAUDE.md) describes the structure of the code, the commands in detail and what was learned about the rules of the game. `spinoff/engine.js` is a separate small rules engine that the Control Room does not use.

## Acknowledgements

- [replicant.space](https://replicant.space/) is the game all of this is made for. Thank you for a universe that is played through an API, and for documentation that makes projects like this one possible. The Control Room is a project by a player and not part of the game.
- [Sk3yNet/Replicant.Space-frontend](https://github.com/Sk3yNet/Replicant.Space-frontend/), another dashboard for the game, inspired the tabs, the Defense tab and the 3D star map. No code was taken from it.

## Licence

Copyright (C) 2026 Nicolai Erbs

The Control Room is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It comes without any warranty. The full text is in [LICENSE](LICENSE).
