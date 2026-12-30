# 4. Travel and transport

Back: [Printing and blueprints](03-printing-and-blueprints.md) · [All tutorials](README.md) · Next: [Expanding to new systems](05-expanding.md)

## Two drives

| Drive | For | Who has it |
| --- | --- | --- |
| **Cruise** | Inside a system | Almost every device |
| **Surge** | Between stars | Vessels, freighters and carriers |

Give only the destination. The navigation finds the way and joins the parts: out to a point where surging is possible, across to the other star, and on to the goal. With `"via"` you choose the way yourself.

Three places allow a surge: the Oort cloud, the Kuiper belt, and the **entry point** of the system, which the scan shows.

**Keep small devices out of the far edge.** The Oort cloud can be 2,000 times as far from the star as the Earth is from the Sun. A drone with only a cruise drive is on its way there for a very long time.

## Taking devices along

Small devices, such as drones, relays and beacons, travel in the **hold** of a vessel:

- `stow` puts a device aboard. Without a `target` it goes into the vessel of the replicant that owns it, so name the target once you have several vessels.
- `deploy` sets it down where the vessel is.

Whatever does not fit in the hold is **attached** to a carrier:

| Carrier | Places |
| --- | --- |
| Surge Plate | 1 |
| Surge Platform | 4 |
| Surge Carrier | 9 |
| Mobile Fleet | 36 |

`attach`, then `travel` for the carrier, then `detach`. The very large devices have to be folded with `compact` first and set up again with `unfurl`. Each of the two takes 30% of their print time, and they are out of service meanwhile.

## Moving material

| Transporter | Holds | Between stars |
| --- | --- | --- |
| Transport Drone | 20 | On a Surge Plate |
| Transport Hauler | 80 | On a Surge Plate |
| Cargo Freighter | 500 | By itself |

`collect_resources` loads, `deposit_resources` unloads. Both only work at the place where the transporter is.

## Which vessel

| Vessel | Hold | Speed | Good for |
| --- | --- | --- | --- |
| HEAVEN Vessel | 10 devices | Normal | Nearly everything |
| Cargo Vessel | 50 devices, 200 material | 40% slower | Moving many drones at once |
| Racing Vessel | 5 devices | 35% faster | Scouting and errands |

## Best practices

- **Preview long flights** with `"dry_run": true`. Two stars that look close can be hours apart, and there may be a better way.
- **Do not fly half empty.** A freighter for 40 units is a wasted trip, unless a print is waiting for exactly those 40.
- **Compare flying with printing on the spot.** If the material is already there, folding, flying and unfolding a large device can take longer than printing a new one.
- **Think about the way back.** A Surge Plate standing in another system is missing at home.
- **Bring material to your printer, not the printer to the material.** One strong base beats five half-stocked ones.

## Common mistakes

- Leaving the system with drones still deployed and no way to [reach them](05-expanding.md).
- Sending a carrier off before the device has been attached.
- Bringing eleven devices for a hold of ten.

## Checklist

- [ ] I know the entry point of my system
- [ ] I check what is aboard before leaving
- [ ] Every carrier has a next job, or stands at the base
