# 9. Upkeep and automation

Back: [Asteroids](08-asteroids.md) · [All tutorials](README.md) · Next: [Other players and leaderboards](10-community.md)

With five devices you give every order yourself. With fifty you need helpers, in the game and outside it.

## Wear

Every device wears, and faster the harder it works. A worn one gets slower and finally stops. `operational_capacity` shows its condition in percent.

A **Maintenance Drone** with the directive `patrol` flies around its system and repairs your devices, the worst first:

```bash
curl -X POST https://api.replicant.space/v1/devices/{drone} \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"command": "set_directive", "directive": "patrol"}'
```

- Every system you work in needs one.
- **Seen in play:** what flies back and forth all day hardly ever got repaired, because it left before its turn. Let freighters and carriers rest now and then.
- **Seen in play:** a Maintenance Drone did not repair itself. If it is alone in its system, watch its condition too.

## Controllers

An **AMI controller** commands other devices for you. You give it devices with `adopt`, tell it what to do with `set_directive`, and it carries on until you say stop.

| Controller | Takes over |
| --- | --- |
| Mining | Which material each drone mines |
| Survey | Scanning a whole system, or searching a belt |
| Transport | Regular routes and gathering scattered material |

They pay as soon as you have more than a handful of drones. Do not command a drone yourself while a controller has it. Take it back with `release` first, or the two of you will argue.

## Writing your own program

The game is an API, so a program can play as well as you can. This is allowed and part of the fun. A few rules make it work:

- **Listen instead of asking.** `GET /v1/events/stream` tells you the moment something is finished. Remember the last event you saw, and after an interruption you continue from there.
- **Stay within the limits**: 120 reads and 60 orders a minute. On `429`, wait as long as `Retry-After` says. On `503` the server is having a break, so wait longer each time.
- **Remember what you know.** Planets do not move and costs rarely change. Store them instead of asking again.
- **Fetch lists, not single devices.** `GET /v1/devices` gives up to 200 at once, and tags let you pick groups.
- **Ignore fields you do not know.** New ones are added without notice.
- **Never let two programs give orders to the same account.** They will undo each other's work.
- **Write down why.** A log of every order with its reason is the only way to understand tomorrow what your program did last night.
- **Ask before what cannot be undone**: handing over a request, taking something apart, copying yourself, writing to other players.
- **Keep the key out of your code** and out of your repository.

## What to automate first

Start with whatever you do most often and think about least:

1. Idle Mining Drones get the material that is lowest.
2. Idle Survey Drones search or scan.
3. Finished prints get their first order.
4. Material goes to the base.
5. Warnings: an asteroid, a worn hub, a request.

Leave goals to yourself. Where to go next, whom to help and what to build is the game.

The [Control Room](../README.md) in this repository is one example of how far this can go.

## Checklist

- [ ] A Maintenance Drone is on patrol in every system
- [ ] My program listens to events and keeps to the limits
- [ ] I can look up why something happened
