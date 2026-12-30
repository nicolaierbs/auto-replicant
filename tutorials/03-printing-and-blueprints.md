# 3. Printing and blueprints

Back: [Materials and mining](02-materials-and-mining.md) · [All tutorials](README.md) · Next: [Travel and transport](04-travel-and-transport.md)

You build everything with a 3D printer: it needs a blueprint, the material at its own place, and time.

## Two printers

| | Your vessel | An Autofactory |
| --- | --- | --- |
| Jobs | One at a time, and the ship is tied up | A whole queue, and it works alone |
| Can fly meanwhile | No | Stays where it is |
| Can build | The basics, and your first Autofactory | Everything you have a blueprint for |
| Extras | | Takes devices apart, learns blueprints, sends finished devices on their way |

Getting an **Autofactory** changes the game. Until then every print keeps you in place, and afterwards you fly while it builds. It is part of the starting blueprints, and it can stand at your belt where the material arrives.

```bash
curl -X POST https://api.replicant.space/v1/devices/{autofactory} \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"command": "enqueue_print", "device_type": "mining_drone", "quantity": 2,
       "oncomplete": {"command": "travel", "destination": "BOOP-BELT-1"}}'
```

If material is short, the Autofactory waits until it arrives. Everything behind that print waits with it.

## Learning blueprints

`GET /v1/blueprints` shows what you can build, with costs and times. New blueprints come from:

- **Doing things for the first time.** Achievements often bring one.
- **[Helping other species](07-species.md).** A new request unlocks what it asks for. According to the guide this is the main way.
- **Taking a device apart.** Send `decommission` to a device you have no blueprint for, and the Autofactory learns it. The device is gone, but about 60% of its material comes back.
- **Trade.** Buy a device somebody else can build, then take it apart.
- **Research** at certain places in the galaxy.

All your replicants share every blueprint.

## Best practices

- **Ask what holds you up, and print that.** Drones waiting for sites: a Survey Drone. Sites waiting for drones: a Mining Drone. Everything waiting for material from elsewhere: a transporter. Too many plans for one ship: a second vessel.
- **Short prints first, if a long one can wait.** An eight-hour vessel at the head of the queue means eight hours without a single drone.
- **Do not start a long print shortly before you may need the printer.** You can stop one with `deactivate`. **Seen in play:** the material came back, but the time was lost.
- **Keep a reserve.** Spend your last Conductive on something nice, and you cannot answer an emergency.
- **A second Autofactory** pays once the first one is always busy and material is left over. If material is what is missing, it only waits as well.
- **Never take apart the only one you have** without knowing whether you need it. It cannot be undone.

## Common mistakes

- Printing in the vessel minutes before you want to leave. It will not fly until the print is done.
- Queueing a device whose material will not be there for days, with everything else behind it.
- Forgetting that a finished device stands around until you give it an order. `oncomplete` prevents that.

## Checklist

- [ ] My Autofactory stands where the material arrives
- [ ] I know what my next bottleneck is
- [ ] Nothing at the head of the queue waits for material that is not coming
