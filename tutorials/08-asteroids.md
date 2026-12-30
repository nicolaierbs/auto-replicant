# 8. Asteroids

Back: [Helping other species](07-species.md) · [All tutorials](README.md) · Next: [Upkeep and automation](09-upkeep-and-automation.md)

Now and then a rock is on its way to a planet, about a day before it hits. You can push it aside, mine it, or let it come. It shows up as a place of its own, such as `BOOP-OBJ-1`, on the map of the system.

## Reading one

`GET /v1/locations/BOOP-OBJ-1` tells you:

| Field | Meaning |
| --- | --- |
| `impact_target`, `impact_eta` | Where and when it hits |
| `impact_likelihood` | Starts at 100 and falls as you push |
| `required_strength` | How much push it takes |
| `current_thrust_per_hour` | How much you are giving it |
| `mass_class`, `composition` | How heavy it is and what is in it |

## Pushing it aside

Bring **Propulsors** to the asteroid, deploy them and send `activate`. Each one adds push for as long as it runs. Two things follow:

- **Time is worth more than numbers.** A Propulsor that arrives early pushes for hours longer.
- **It gets harder.** The closer the rock is to the star, the less each Propulsor does, so the push you need grows while you wait.

**Seen in play:** for a small one, three Propulsors were enough early on. Three hours before the impact it took a dozen or more.

A simple estimate: the push still missing (`required_strength` times `impact_likelihood` in percent), divided by the hours that remain after your flight, divided by the push of one Propulsor. Then add some, because the need keeps growing.

Those who help get a lasting mining bonus in that system, and each further success adds to it.

## Everything there is lost

At the end, whether the rock hits or flies past, **every device and all material left at it is destroyed**. Only a vessel with a replicant aboard gets away by itself.

- Bring home every Propulsor that is no longer needed, well before the end.
- `off_target` means it will miss. It does not mean the place is safe to stay at.
- Work out the flight there and back before you send something valuable.

## Mining one

Asteroids can hold a lot, but ordinary Mining Drones cannot work on them. You need a **Mining Rig**. A small rock has room for one rig, a large one for five, shared by all players. The first part comes fast and the last fifth takes long, so take what you need and leave in time.

## Best practices

- **Notice them early.** The server reports a new one where you have a hub or beacon. Where you have neither, look at the map regularly.
- **Keep some Propulsors ready** at your base. Printing them only when you need them costs the hours that count most.
- **One that hits first comes first**, if there are several.
- **Know when to let go.** If not even half the push is possible in time, save the Propulsors for the next one and take your devices out of there.
- **Look at the reading again** after a while. Passing planets change its path.

## Common mistakes

- Setting Propulsors down without activating them.
- Sending all of them on a carrier that leaves only when the last one is printed.
- Leaving a freighter at the rock “just for a moment”.

## Checklist

- [ ] I notice when one is coming, in every system
- [ ] A few Propulsors and a carrier stand ready
- [ ] Before the end, everything I want to keep is gone from there
