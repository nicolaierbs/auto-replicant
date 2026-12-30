# 5. Expanding to new systems

Back: [Travel and transport](04-travel-and-transport.md) · [All tutorials](README.md) · Next: [More than one of you](06-replicants.md)

Belts tire, and one system never has everything. Sooner or later you want to be in several places at once.

## Staying in touch

When your vessel leaves a system, the devices there keep working, but they no longer hear you. Three devices change that:

| Device | You see | You command | Range | Where |
| --- | --- | --- | --- | --- |
| **FTL Beacon** | Yes | No | | Anywhere, works at once |
| **FTL Relay** | Yes | Yes | 7.5 light years | L4 or L5 of a planet, needs `activate` |
| **System Hub** | Yes | Yes | 15 light years | L4 or L5 of a planet, needs `activate` |

Relays within range of each other link up by themselves. A chain of them reaches as far as you like, so plan new systems like stepping stones: each one close enough to the last.

## Choosing a system

`GET /v1/replicants/{code}/stars` lists the nearest stars. Fly there and scan before you decide. Good questions are:

- Is it within reach of a relay I already have?
- Does its belt offer what I am short of?
- Does the system belong to somebody? In a system with another player's hub or active ward you cannot mine or help anyone.
- Does it open the way to more stars, or is it a dead end?

## Setting up a foothold

A **foothold** is a small crew that works without you. Bring everything in one flight:

1. An **FTL Relay**. Set it down at L4 or L5 and activate it.
2. **Survey Drones**, to scan the planets and open sites.
3. **Mining Drones**.
4. A **Maintenance Drone** on patrol.

Before you leave, check that the relay is running and shows a connection: `GET /v1/devices/{relay}/network`. Otherwise you have built a place you cannot reach.

## Making a system your own

A **System Hub** locks mining and requests in its system for everyone else, speeds up your arrivals, and lets you rename things. It has a price:

- It needs Structural and Carbon at its place, and a Maintenance Drone on patrol.
- A new hub is protected for seven days. Without upkeep it then loses 10% a day until it is destroyed.
- Each further hub takes longer to print.

A **System Ward** also locks a system. It is cheaper and works anywhere in the system, but the number per account is limited. The two do not work in the same system.

Think of the others as well. Locking the system you live in is fine. Locking everything around you leaves newcomers nothing.

## Finding new stars

With a **Galactic Observatory** you find stars nobody has listed yet, and everyone can visit them afterwards. It only finds something where few stars are known, so take it to the edge of the map. From each star you can look only once, so choose the direction with care. If the direction is too crowded, the reply says so with numbers.

## Best practices

- **Finish one foothold before you start the next.** Two half-equipped ones need you twice.
- **Leave a minimum crew**, and take only what is above it. A system without a Maintenance Drone falls apart slowly, and you notice it late.
- **Shrink where nothing is left.** Once a belt is tired, keep a small crew there and use the rest elsewhere.
- **Leave a beacon** wherever you pass and have no relay. It is cheap, and it keeps you informed.
- **Look into your device list after arriving somewhere new.** It may hold something you did not bring.

## Checklist

- [ ] Relay active and connected
- [ ] Survey, Mining and Maintenance Drones deployed and busy
- [ ] The way home is planned, for the vessel and for the material
