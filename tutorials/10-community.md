# 10. Other players and leaderboards

Back: [Upkeep and automation](09-upkeep-and-automation.md) · [All tutorials](README.md)

The galaxy is shared. Players work on large projects together, trade, and chat. You can also ignore all of it and mine in peace.

## Talking

**BobNet** is the chat of the game. It opens with your first active FTL Relay. `#general` is for everyone, `#trade` for shops. What you write is public, so be kind, and never post your key.

Outside the game there is a Discord server, linked on [replicant.space](https://replicant.space/).

## Trading

Shops are run by players and by a few characters of the game. `GET /v1/replicants/{code}/traders` lists those on the network. To buy, a replicant has to be there with the payment.

Unknown devices are the most interesting goods: [take one apart](03-printing-and-blueprints.md) and you can build it yourself. Your own shop needs an AMI Trade Controller, and an active FTL Relay if others are to find it.

## Projects and jobs

- **Seasons** tell the story of the galaxy. `GET /v1/overview` shows what is going on. It is part of the story, so read it only if you want to know.
- **Megastructures** are built by everyone together. You bring the devices they need and contribute them, and they are used up.
- **Colony stations** post jobs with a deadline. You can hold one job at a time.
- **Terraforming** makes a world liveable. It is a long project with a training of its own.
- **Simulations** are races against the clock in a virtual galaxy. Your real devices stay safe, but the replicant taking part cannot command them meanwhile.

## Leaderboards

As of December 2026 the website has no page for them, and the guide names no ranking by experience or size. What exists is in the API:

| Leaderboard | Address | Ranked by |
| --- | --- | --- |
| Simulations, overview | `GET /v1/leaderboards/simulations` | Best time in each scenario |
| One simulation | `GET /v1/leaderboards/simulations/{scenario_code}` | The ten fastest players |
| Megastructures | `GET /v1/leaderboards/megastructure` | The total value each player contributed |
| A colony station | `GET /v1/stations/{slug}` | Completed jobs at that station |

The one for simulations needs no key:

```bash
curl https://api.replicant.space/v1/leaderboards/simulations
```

You only appear once you have finished a simulation, contributed to a megastructure or completed a job. Giving up or running out of time does not count.

For yourself, `GET /v1/accounts/me` shows your experience, and `GET /v1/accounts/achievements` what you have achieved. The public list `GET /v1/achievements` says how many players have each one, which is a good way to see how rare yours are. Its descriptions give some things away.

## Best practices

- **Get your own base running first.** Large projects are more fun when they do not cost you your last material.
- **Read what a project needs before you print.** It rejects what it does not need.
- **For a simulation, practise the opening.** The clock runs from the first second, so prepare your orders, or let a program give them.
- **Give your replicants a profile.** It tells others what you are working on.
- **Be a good neighbour.** Say hello when you arrive somewhere, and leave belts to those who live there.

## Checklist

- [ ] An FTL Relay is active and BobNet works
- [ ] I looked at `GET /v1/overview`
- [ ] I know which kind of competition I like, or that I like none
