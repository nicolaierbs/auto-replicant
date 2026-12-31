# Control Room in Home Assistant

The Control Room runs as an app (formerly called add-on) in Home Assistant: in the sidebar, behind the login of Home Assistant, and without a computer that has to stay awake. It needs Home Assistant OS, because other ways of installing Home Assistant have no apps.

**Only one Control Room may run the plan of an account.** Two at once would send contradicting commands and share the request limit of the game server.

## Install

1. In Home Assistant open **Settings → Apps → App store**, then the three dots → **Repositories**, and add `https://github.com/nicolaierbs/auto-replicant`.
2. Install **Control Room**. Home Assistant builds it on your machine, which can take a few minutes on a Raspberry Pi.
3. Enter your API key under **Configuration** and save.
4. If the Control Room already runs on a Mac, move its memory first (next section). Otherwise start the app.
5. Switch on **Start on boot**, **Watchdog** and **Show in sidebar**.

## Move the memory from a Mac

The memory holds the plan, the print list, all known systems and the log of decisions. It does not hold your API key.

1. On the Mac, in the folder of the Control Room, stop the service. From now on the plan rests.

   ```bash
   ./service.sh off
   ```

2. Copy `state.json` and `decisions.duckdb` from the folder `state` into a new folder `control-room` in the `share` folder of Home Assistant, for example over the network with the app **Samba share**. Any other way to get the files into that folder works too. If there is a `decisions.jsonl`, copy it too.
3. Start the app. It takes the files over once and leaves them where they are. A memory that was in the app before is kept with the ending `.before`.
4. Open **Control Room** in the sidebar and check that everything is there. The plan is paused until you type `resume`.

To move the memory again later, replace the files in `share/control-room` and restart the app. Once all is well you can delete them.

## Good to know

- **Who gets in:** only people signed in to Home Assistant. The entry in the sidebar is only shown to administrators. The app opens no port in your network.
- **Over SSH:** the app also takes questions and orders as files in its own config folder, `/addon_configs/…_control_room` for the app **Advanced SSH & Web Terminal** (user 1000). `over-ssh.js` in the repository does that from another computer. Every app that may see the config folders of all apps can use it too, so it can read the status and give orders to the plan. Your API key and account data are not given out that way, and orders that ask back need a second message.
- **Your API key** is stored by Home Assistant with the settings of the app, and is part of its backups like the memory is.
- **Free questions** in the prompt box need Claude Code and do not work here. All fixed commands do, type `help`.
- **All stars:** the switch on the star map loads the whole catalogue of the game, about 29 MB, once a week at most, and keeps it as a file of about 4 MB.
- **Saving:** the memory is written once a minute and after each of your commands, to spare an SD card.
- **Updates:** Home Assistant looks at the repository on GitHub by itself from time to time and offers an update once `version` in `config.yaml` is higher than the installed one. You confirm it, or switch on **Auto update** on the page of the app. It then builds the new version on your machine and restarts the app; memory, plan and API key stay. To look right away, open the App store, then the three dots → **Check for updates**.
