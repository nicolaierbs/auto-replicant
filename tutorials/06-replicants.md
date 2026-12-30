# 6. More than one of you

Back: [Expanding to new systems](05-expanding.md) · [All tutorials](README.md) · Next: [Helping other species](07-species.md)

Relays let you command from afar, but some things need a mind on the spot: scanning a system you have just reached, setting up a foothold, handing over a request, trading. If your vessel is always the one everybody waits for, copy yourself.

## How copying works

1. Print an **Empty Replicant Matrix**. It takes hours, so order it early.
2. Print something to live in, and `stow` the empty matrix inside, with that device as the `target`.
3. Bring both to the same place.
4. Send `replicate` to your own matrix, with the empty one as the target.

The copy starts with no experience of its own. It shares your key, your blueprints and your material. It is there for good, so think about where it should live:

| Home | Can fly | Good for |
| --- | --- | --- |
| HEAVEN Vessel | Between stars | A copy that explores and builds |
| System Hub | Inside its system | A copy that stays and looks after a base |
| Matrix Container | Only when carried | Parking a copy cheaply |

## Sharing devices

Devices belong to one replicant, not to the account. By default your replicants cannot touch each other's.

- **Everybody works together:** set `replicant_cooperation` to `shared` with `PATCH /v1/accounts/me`. For most players this is the simplest.
- **Everybody has their own area:** leave it at `individual`. `change_owner` hands over single devices.

Material and blueprints are shared in any case.

## Changing bodies

| | Where to | Needs |
| --- | --- | --- |
| **Transfer** | An empty matrix at the same place | Nothing else |
| **Teleport** | An empty matrix in another system | A chain of relays between the two |
| **FTL Slingshot** | One matrix it was linked to | At least 80% condition |

A slingshot is down to 5% after each shot and has to be repaired before the next one. The link has to be made while slingshot and matrix are at the same place. Afterwards they can be anywhere.

## Best practices

- **Leave somebody at home before a long journey.** A copy in the system of your base keeps everything going while you are out of reach.
- **Look after your way back first.** Put a Maintenance Drone near a slingshot before you use it, on both ends if you can.
- **Give each replicant a job**: one explores, one builds, one looks after the base. That avoids two flying to the same place.
- **Give them names and a profile** with `PATCH /v1/replicants/{code}`. Others see them.
- **Do not leave yourself without a vessel.** From a hub or container you only get to another star by changing bodies.

## Common mistakes

- Printing the vessel and forgetting the matrix, or the other way round.
- Copying yourself before there is work for two.
- Wondering why the copy “cannot find” a drone that still belongs to you.

## Checklist

- [ ] I decided whether devices are shared
- [ ] Each replicant has a home that fits its job
- [ ] Before a long trip: somebody stays, and the way back works
