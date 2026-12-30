# 7. Helping other species

Back: [More than one of you](06-replicants.md) · [All tutorials](README.md) · Next: [Asteroids](08-asteroids.md)

You are not alone. Life ranges from microbes to neighbours with spaceships, and from a certain level on it notices you and asks for help.

## Finding them

Scan planets and moons with a Survey Drone, because that is what finds life. The zone where water stays liquid is the best place to start, but not the only one.

A species that is `intelligent` or `spacefaring` can have a **request**. `GET /v1/accounts/events` lists the ones you know, with everything that matters:

- `criteria`: what has to be brought, materials and sometimes devices
- `rewards`: what you get
- `tier`: how demanding it is

## Meeting a request

1. Bring **everything** to that planet or moon. The server counts what lies there.
2. Hand it over:

   ```bash
   curl -X POST https://api.replicant.space/v1/locations/BOOP-2/events/{event} \
     -H "Authorization: Bearer $API_KEY"
   ```

What you brought is used up, and that cannot be undone.

## Why it is worth it

- **Blueprints.** A new request unlocks what is needed to meet it. For most players this is how the list grows.
- **Trust.** Each one you meet raises your standing with that species, and later requests are harder and pay better.
- **Material.** The first tier often trades what you have plenty of for what you lack.

There are four tiers. The first mostly asks for materials, from the second on devices come in. Some requests can be met in several ways, so read all of them before you start printing.

## Best practices

- **Put an FTL Beacon at the planet** after the first request you meet there. It tells you when they ask again, usually about once a day. Without one you only learn it by scanning again.
- **Look again from time to time** at inhabited planets without a beacon.
- **Compare the price with your plans.** A request may ask for exactly what your next large print needs.
- **Choose the cheaper way**, if there are several. Materials you have beat a device you would have to learn first.
- **Send the slow part first.** Freighters and prints take longest, your vessel only has to be there at the end.
- **Count twice.** Five units short means another flight.

## Common mistakes

- Unloading at the belt instead of the planet that asked.
- Using material that already lies at the planet for something else.
- Trying to help in a system locked by somebody else's hub or ward.

## Checklist

- [ ] All planets and moons in my systems are scanned
- [ ] Every species I have helped has a beacon
- [ ] I looked at `criteria` before printing anything
