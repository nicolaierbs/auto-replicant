# 1. Your first hour

[All tutorials](README.md) · Next: [Materials and mining](02-materials-and-mining.md)

You are a **replicant**: a mind living in a small box, the replicant matrix. The matrix sits in a spaceship, your HEAVEN Vessel. Everything else you build and command is a **device**: drones, printers, relays, and strictly speaking your vessel too.

There is no game window. You send requests to an API, and things happen in real time: a flight takes minutes, a large print takes hours, and both go on while you sleep.

## Before you start

1. Register as the [quickstart](https://replicant.space/docs/quickstart/) describes. The link in the email shows your API key and the code of your first replicant.
2. **Save the key at once.** The page shows it for ten minutes. After that you have to request a new one.
3. Treat the key like a password. Whoever has it can play your account. Never put it into a public repository, a screenshot or an address.
4. Open [stream.replicant.space](https://stream.replicant.space/) in a browser tab. It shows live what happens to you, which is the best teacher in the beginning.

## Two kinds of requests

`GET` looks something up, `POST` does something. That is nearly all there is to it.

```bash
# Who am I?
curl https://api.replicant.space/v1/accounts/me \
  -H "Authorization: Bearer $API_KEY"

# Give a device an order
curl -X POST https://api.replicant.space/v1/devices/A1B2C3D4 \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"command": "travel", "destination": "BOOP-BELT-1"}'
```

Orders go to devices by their code, eight characters long. `GET /v1/devices/{code}` lists under `available_commands` what a device can do right now. If you are ever unsure what is possible, look there first.

## How places are named

| Code | Place |
| --- | --- |
| `BOOP` | The star itself |
| `BOOP-3` | Its third planet, counted from the star |
| `BOOP-3-1` | The first moon of that planet |
| `BOOP-3-L5` | A Lagrange point of that planet. L4 and L5 are stable |
| `BOOP-BELT-1` | The first asteroid belt |
| `BOOP-KUIPER`, `BOOP-OORT` | The far edge of the system |
| `BOOP-OBJ-1` | Something else, such as an asteroid in flight |

## The first steps

The game has its own tutorials, seven of them, and `GET /v1/tutorials` always names your next objective. Follow them. The first one goes like this:

1. **Scan** the system. This costs nothing and shows the star, planets and belts.
2. **Fly to the belt**, where most of the material is.
3. **Deploy** the Mining Drones from your hold.
4. **Mine**, each drone a different material.
5. **Print** another Mining Drone as soon as you can pay for it.

That last step is the whole game in miniature: use what you have to build what gets you more.

## Best practices

- **Preview a flight.** `"dry_run": true` in a travel order shows route and duration without leaving.
- **Read the reply.** An error says in plain words what is missing. If no reply comes at all, look what happened before you send the order again.
- **Do not ask again and again whether something is done.** The reply to an order says when it will be. Come back then, or watch the event stream.
- **Write down the codes** of your first devices, or give them tags. Ten drones look alike.
- **Take your time with the last tutorial.** It releases your account into the shared galaxy for good. Everything you learn before that is learned in peace.

## Checklist

- [ ] The key is saved somewhere safe
- [ ] I can scan, fly, deploy, mine and print
- [ ] I know how to look up what a device can do
- [ ] The event stream is open
