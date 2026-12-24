# Test your own receiver

<!-- Made by `npm run test:report`. The text is in test/system/guide.md, and the steps are in physical.js. -->

Thank you for helping! With this test you check if the plugin works with your Denon or Marantz receiver. Your type of receiver and the version of the plugin are then added to the [list of tested receivers](test-report.md#tested-receivers).

You need an iPhone, Homebridge, and about 20 minutes. For the last step, the receiver has to be off for a night. You don't have to do everything: skip what your receiver does not have.

**Careful with the volume.** Start with a low volume. The highest volume in the settings only counts for the volume control in the Home app, not for the volume buttons in the remote.

## Before you start

1. **Install version 3 or newer.** If the plugins page of Homebridge still shows version 2, choose the newest 3.0.0 beta in the list of versions, or use `npm install -g homebridge-denon-heos@beta`.
2. **Make a backup** of Homebridge, if you already use it.
3. **Connect the receiver** to the same network as Homebridge. In its menu, set `Network Control` or a setting like that to `Always On`. Without it, many receivers can't be switched on from the Home app.

## What to enable

Do you already use the plugin? Keep the accessories that you have, with their names, and only add what is missing.

### In the settings screen

This is the easiest way, as the plugin reads the inputs from your receiver. The [README](../README.md#settings) shows how it looks. Add your receiver, and enable this:

| Enable | Choose | For step |
| --- | --- | --- |
| `TV with remote` | At least three inputs that you can recognize | 1, 2, 3, 4, 7 and 10 |
| `Volume control` | `Main zone`, with a highest volume of 50 | 5 and 6 |
| `Input switches` | One of the inputs of the TV | 4 |
| `Volume control` and `Power switch` for zone 2 | `Zone 2`, with a highest volume of 50. Only if your receiver has this zone, and speakers are connected to it | 8 |
| `HEOS` | `Play and pause`, and one of your HEOS Favorites. Only if your receiver has HEOS | 9 |

### Or with a config file

If you like to edit the config yourself, copy the block from [test-config.json](test-config.json) into the list `platforms` of your Homebridge config. It has everything from the table. Then change this:

- `host`: the IP address of your receiver.
- No zone 2? Remove the two lines with `"zone": 2`.
- No HEOS? Remove `heos` and `heosControl`.
- An input that your receiver does not have: remove it, or use one of the [other codes](../README.md#input-codes).

Do not add the same receiver twice.

### Then

1. Save, and restart Homebridge.
2. Look in the log of Homebridge for a line like `Using HTTP on port 8080 to control receiver 192.168.1.45`. Write down what it says after "Using", as the form asks for it.
3. Add the TV in the Home app. This is step 3 of [Install](../README.md#install).

## The test

A step only works if you saw everything that is described. If something fails, write down what happened, and go on with the next step.

### 1. Power from the Home app

- **Do this:** Switch the TV on, off, and on again in the Home app.
- **This should happen:** The receiver follows each time. It can need some seconds to start.

### 2. Power from the receiver

- **Do this:** Switch the receiver off and on with its own button or remote. Do not touch the Home app.
- **This should happen:** The TV in the Home app follows within 10 seconds.

### 3. Inputs from the Home app

- **Do this:** Open the TV in the Home app, and choose each input of the list.
- **This should happen:** The inputs are in the order of the settings, and the receiver goes to each input that you choose.

### 4. Input from the receiver

- **Do this:** Choose another input of that list with the receiver or its own remote.
- **This should happen:** The Home app shows that input within 10 seconds. If you have a switch for an input, it is only on with that input.

### 5. Volume

- **Do this:** Check in the settings that the volume control has a safe highest volume, like 50. Set the volume control to 30%, and then to 70%. Then turn the volume knob of the receiver.
- **This should happen:** The receiver goes to 30, and then to 50, your highest volume. The volume control follows the knob within 10 seconds.

### 6. Mute

- **Do this:** Switch the volume control off and on. Then mute the receiver with its own remote, and turn the sound on again.
- **This should happen:** The receiver mutes and the sound comes back, and the volume control goes off and on with the remote. The volume stays the same.

### 7. Remote on the iPhone

- **Do this:** Open the remote in Control Center, and choose the TV at the top. Open the menu of the receiver, and use the arrows, the middle and Back. Then press the volume buttons of the iPhone.
- **This should happen:** The menu follows every key, and the volume changes with the volume buttons.

### 8. Zones

- **Do this:** With the TV on, switch zone 2 on in the Home app and change its volume. If the receiver has a zone 3, do the same with that. Then switch the TV off. Also try to switch the TV on while only zone 2 is on.
- **This should happen:** Only the zone that you use changes. Zone 2 stays on when the TV goes off, and the TV goes on while zone 2 is on.

### 9. HEOS music

- **Do this:** Switch Music on, press play/pause on the remote in Control Center, and switch a Favorite on. Then switch the receiver off, and switch Music on once more.
- **This should happen:** The music plays and pauses, and the Favorite starts. Tell in your notes if the Music switch goes off with the receiver, and if Music also starts a receiver that is off.

### 10. Standby and network

- **Do this:** Leave the receiver off for a night, and switch it on in the Home app. Then pull out its network cable or power plug for a minute, and plug it in again.
- **This should happen:** The receiver goes on after the night. After the cable is back, the Home app shows the right state again by itself, within a minute or two.

## Send your result

Fill in the [form for test results](https://github.com/Martvvliet/homebridge-denon-heos/issues/new?template=test-result.yml). You need a GitHub account for this. For each step you choose if it works. A result where something does not work is just as useful. In that case, please add the lines of the Homebridge log around it, without passwords or other private information.

After the test you can remove what you do not want to keep in the settings, and restart Homebridge.
