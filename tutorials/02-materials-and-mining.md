# 2. Materials and mining

Back: [Your first hour](01-first-hour.md) · [All tutorials](README.md) · Next: [Printing and blueprints](03-printing-and-blueprints.md)

Everything is made of six materials: **Structural, Conductive, Silicates, Carbon, Volatiles** and **Rares**. Material belongs to your whole account, but it lies where it was mined. A printer only uses what lies at its own place.

## Belts

Every belt has all six materials, in very different amounts. The scan tells you two things:

- **Resources**, from `scarce` through `low`, `moderate` and `high` to `rich`: how much a drone gets each time.
- **Density**, `sparse`, `moderate` or `dense`: how long it takes between two rocks. Dense is faster.

One rich material does not make a good belt. Look for the ones you run short of.

## Sites

Drones mine at **sites**. Each belt has one from the start, and it empties faster than it grows back. For more, a **Survey Drone** has to `search` the belt.

- A Survey Drone that has found a site **stays with it and keeps it open**. Send the drone away or switch it off, and the site is gone.
- So every extra site costs you one Survey Drone for as long as you use it.
- Each search takes longer and finds less than the one before. Over time a belt recovers.

**Seen in play:** the first five searches in a fresh belt took 7 to 20 minutes each. From about the tenth on it was over an hour for a small fraction of the material. A belt never had more than five open sites.

## Salvage

Wrecks at planets and moons are the fastest material there is, but each holds only some kinds. You find them by scanning planets and moons with a Survey Drone, moons included. Mining Drones empty them like any site.

The material then lies at that planet and has to be [fetched](04-travel-and-transport.md).

## Who does what

| Device | Job |
| --- | --- |
| Survey Drone | `scan` a planet, moon or belt, or `search` a belt for a site |
| Mining Drone | `start_mining` one material, `retarget` to another |
| Transport Drone | Bring material together inside a system |
| Mining Rig | Mine [asteroids in flight](08-asteroids.md), which drones cannot |

You need not name a site when you send a Mining Drone to work. It looks for its material in all open sites at its place.

## Best practices

- **Mine what is lowest, not what is easiest.** A mountain of Structural prints nothing while Conductive is at zero. Before a large print, compare its costs with your stock and send the drones to what is missing.
- **Balance the two kinds of drones.** Miners standing still means too few sites, so you need Survey Drones. Sites running over means too few miners.
- **Keep Survey Drones searching.** An idle one is a site you do not have.
- **Do not sit on a tired belt.** Once searches take an hour, a fresh belt in the next system pays far more than another drone here.
- **Scan everything once.** Planets and moons cost only drone time, and that is how you find salvage and life.
- **Gather in one place.** Material spread over ten places prints nothing.

## Common mistakes

- Sending the Survey Drone that holds your best site to scan a planet.
- Printing ten Mining Drones for a belt with one open site.
- Forgetting that a gas giant itself cannot be mined, only wrecks around it and its moons.

## Checklist

- [ ] No Mining Drone is idle while a site is open
- [ ] I know which material holds up my next print
- [ ] Planets and moons of my system are scanned
