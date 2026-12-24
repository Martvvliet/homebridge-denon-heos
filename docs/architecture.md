# Architecture

This plugin connects Denon receivers, and probably Marantz ones, to HomeKit through [Homebridge](https://homebridge.io). It has three layers:

- **Accessories** translate between HomeKit and the receiver. They know HomeKit, but not how a receiver is controlled.
- **Receiver** holds the state of one receiver, and is the only thing the accessories talk to for normal control.
- **Control** sends the commands and reads the state, through HTTP or Telnet.

HEOS is an optional extra beside these layers. Without it, everything else works the same. Only a [HEOS speaker without a receiver](#heos-speakers-without-a-receiver) uses nothing else.

## Overview

```mermaid
flowchart TB
  home["Home app and Siri"] <--> hb["Homebridge"]
  hb <--> platform

  subgraph plugin["The plugin"]
    platform["DenonPlatform<br/>reads the config, creates everything"]
    platform --> acc
    subgraph acc["Accessories: what HomeKit shows"]
      direction LR
      tv["TvAccessory"]
      sw["SwitchAccessory"]
      vol["VolumeAccessory"]
      btn["VolumeButtonAccessory"]
      heosacc["HeosAccessory"]
      sub["SubwooferAccessory"]
    end
    acc <-->|"commands down, state up"| receiver["Receiver<br/>one for each host"]
    receiver <--> control{{"Control<br/>HTTP or Telnet"}}
    control --- http["HttpControl"]
    control --- telnet["TelnetControl"]
    heosacc <-->|"music"| heos["HeosClient<br/>optional"]
    heos <-->|"changes, media keys"| receiver
  end

  http <-->|"port 80 or 8080"| avr["Denon receiver"]
  telnet <-->|"port 23"| avr
  heos <-->|"port 1255"| avr
```

Several accessories can belong to the same receiver, such as a TV, three switches and a volume control. They share one `Receiver`, so the receiver is polled once for all of them, and a change made by one accessory shows up in the others right away.

## Files

| File in `src` | Responsibility |
| --- | --- |
| `index.ts` | Registers the platform with Homebridge |
| `settings.ts` | The plugin name, platform name and version |
| `platform.ts` | Startup and shutdown; restores, adds and removes accessories; decides their ids |
| `config.ts` | Turns the user's config into checked settings; reports mistakes and skips wrong entries |
| `log.ts` | The log levels, with the options `debugToInfo` and `debugTrace` |
| `accessories/denonAccessory.ts` | What all accessories share: follow the receiver, show its details, report errors to HomeKit |
| `accessories/subwooferAccessory.ts` | A switch that turns the subwoofer down to -12 dB and back |
| `accessories/tvAccessory.ts` | The receiver as a TV: power, inputs, volume and the remote |
| `accessories/switchAccessory.ts` | A switch for one input, or for the power of a zone (`pollAllInput`). With `keepPower` it only selects its input |
| `accessories/volumeAccessory.ts` | The volume as a bulb, fan or speaker, with a volume limit |
| `accessories/volumeButtonAccessory.ts` | A switch that changes the volume a few steps up or down, and goes off again |
| `accessories/names.ts` | Names that HomeKit accepts, and names of TVs and inputs that were changed in the Home app |
| `accessories/heosAccessory.ts` | A switch that plays and pauses HEOS music, or starts a HEOS Favorite |
| `denon/receiver.ts` | The state of each zone, polling, finding a way to connect, and delayed commands |
| `denon/audioDevice.ts` | What a `Receiver` and a `HeosSpeaker` share, for the volume control and the HEOS switches |
| `denon/control.ts` | The interface that HTTP and Telnet both implement |
| `denon/httpControl.ts`, `denon/httpClient.ts`, `denon/xml.ts` | Control through the web pages of the receiver |
| `denon/telnetControl.ts`, `denon/telnetConnection.ts` | Control through Telnet, with a queue and automatic reconnection |
| `denon/commands.ts` | Denon's command codes, the same for HTTP and Telnet |
| `denon/volumeSteps.ts` | Sends the volume steps of one receiver one at a time |
| `denon/discovery.ts` | Searches the network for the model, serial number and firmware |
| `denon/receiverOptions.ts` | For the settings screen: finds receivers and HEOS speakers, and reads the model, zones, inputs and HEOS Favorites of one |
| `heos/favorites.ts` | Reads the names of the HEOS Favorites for the settings screen |
| `heos/heosClient.ts` | The HEOS connection: commands, events and reconnecting. Uses nothing from Homebridge |
| `heos/heosSpeaker.ts` | A HEOS speaker without a receiver: its state and volume, only through a `HeosClient` |
| `heos/connectHeos.ts` | Connects a `HeosClient` to a `Receiver` |

## Settings

`homebridge-ui/public` is the settings screen in the Homebridge UI. It is plain JavaScript without a build step. It uses the [custom settings screen of Homebridge](https://github.com/homebridge/plugin-ui-utils), which needs `customUi` and all options in `config.schema.json`.

- `deviceType.js` decides if an address is a receiver or a HEOS speaker, or if the user has to choose.
- `settings.js` draws the screen, and gives every change to Homebridge. Homebridge writes it when the user presses Save.
- `homebridge-ui/server.js` runs on the Homebridge computer while the screen is open. It answers two questions of the screen: which receivers are on the network (`/receivers`), and what does this one have (`/options`). It only reads, and only on the local network.
- What a receiver tells depends on its age. From 2012 it has a list of zones and inputs (`Deviceinfo.xml`), and from 2016 the names and hidden inputs are in `AppCommand.xml`. In 2010 and later the status page of the main zone has them. Older models tell nothing, and the screen offers a standard list. Nothing is required, so every setting can also be typed.
- `convert.js` changes a config from before version 3, with an `ip` for every accessory, into `receivers`. `test/settings.test.js` checks that all ids stay the same.

`config.ts` reads both forms, so nobody has to open the settings screen after an update. `config.schema.json` describes only the new form.

## Starting

```mermaid
sequenceDiagram
  participant H as Homebridge
  participant P as DenonPlatform
  participant R as Receiver
  participant N as Network

  H->>P: create, with the config
  H->>P: configureAccessory, for each saved accessory
  H->>P: didFinishLaunching
  P->>P: check the config
  P->>R: create one for each host
  P->>H: restore or add switches, volume controls and buttons
  P->>H: remove saved accessories that are not in the config
  par
    P->>N: search for receiver details (3 seconds)
    N-->>P: model, serial number, firmware
    P->>H: publish the TVs
  and
    P->>R: start
    R->>N: find out how to connect
    R->>N: first poll
  end
```

Two choices matter here:

- **Accessories do not wait for the receiver.** They are created from the config alone. A receiver that is off or slow can therefore never cause a saved accessory to be removed, as that would lose its room and automations.
- **TVs are published after the search.** A TV is published once per start, on its own instead of through the bridge, so the plugin first tries to find its details. It is published after 3 seconds, also if nothing is found.

## Choosing HTTP or Telnet

Older receivers have web pages that can be used for control, and newer ones may only have Telnet. With the port on automatic, the plugin finds out by itself:

```mermaid
flowchart TB
  start(["Receiver starts"]) --> port{"Port in the config?"}
  port -->|"a number"| http["Use HttpControl<br/>on that port"]
  port -->|"telnet"| telnet["Use TelnetControl"]
  port -->|"automatic"| probe{"Status page on<br/>port 80 or 8080?"}
  probe -->|"yes, 80 goes first"| http
  probe -->|"no"| try{"Telnet connection<br/>on port 23?"}
  try -->|"yes"| telnet
  try -->|"no"| wait["Wait 10 seconds"]
  wait --> probe
```

The choice is kept until Homebridge restarts.

| | HTTP | Telnet |
| --- | --- | --- |
| Connection | A new one for each request | One that stays open, and reconnects after 2 seconds |
| State | Read with every poll | Read with every poll, and the receiver also reports changes itself |
| Commands | Sent right away, only volume steps wait for each other | Queued, 50 ms apart, and 1 second after switching on |
| "Done" means | The receiver accepted the request | The command is in the queue of an open connection |

## A command from HomeKit

This is a switch with an input and a default volume, over HTTP, while the receiver is off:

```mermaid
sequenceDiagram
  participant H as HomeKit
  participant S as SwitchAccessory
  participant R as Receiver
  participant C as HttpControl
  participant O as All accessories of this zone

  H->>S: On
  S->>R: setPower(on)
  R->>C: power on
  C-->>R: accepted
  R-->>O: state: power on
  S->>R: setInput(input, default volume)
  R->>C: select input
  C-->>R: accepted
  R-->>O: state: new input
  S-->>H: done
  Note over R: 2 seconds later
  R->>C: default volume
  R-->>O: state: new volume
```

- The state changes only after a command succeeded. If it failed, HomeKit shows an error.
- "Off" is always sent, even if the zone seems to be off, because the known state can be a few seconds old. It never comes with an input or volume.
- A default volume is only sent if the zone is on. If it seems to be off after 2 seconds, the plugin looks again every 2 seconds, 5 times in total, as a receiver that starts slowly can still report off. So choosing an input in standby never sends a volume.
- A switch with `keepPower` never sends power. Off sends nothing at all, and the switch shows the real state again a second later. That is not done inside the handler, because HomeKit sets its own value when the handler ends. What a real receiver does with an input command in standby is not known: the next poll shows it.
- A TV with a default input selects it 8 seconds after switching on, as the receiver needs time to start. HomeKit does not wait for that. Another input, or any power command, cancels it.
- Remote keys and volume steps do nothing while the zone is off.
- Volume steps, of the remote and of the volume buttons, go through `VolumeSteps`. It sends one at a time for each receiver, with 50 ms rest after each, because fast presses over HTTP would otherwise open many connections at once. Steps that wait are added up for each zone, so up and down cancel out, with a maximum of 20. They are forgotten if the zone goes off, a volume is set, a step fails, or they wait longer than 4 seconds. The 50 ms, 20 steps and 4 seconds are our own choice.
- Volume buttons only send steps, never a volume based on the known one. That can be a few seconds old, so the sound could suddenly be much louder. The volume limit of a volume control does not apply.
- A button, such as a volume button or a HEOS Favorite, goes off a moment after its command ended, not after it started. HomeKit shows a switch as on when its command ends, so an earlier reset would leave it on.

## Keeping the state up to date

`Receiver` keeps this for each zone: power, input, volume (0 to 98) and mute. It is polled every 3 seconds, or the `pollInterval` from the config. Only zones that an accessory uses are polled.

```mermaid
flowchart TB
  timer["Poll timer"] --> ask{"Command sent since<br/>the last timer turn?"}
  heos["HEOS event"] -->|"after 0.2 seconds"| ask
  ask -->|"yes"| skip["Do nothing<br/>until the next turn"]
  ask -->|"no"| poll["Read each used zone"]
  poll -->|"answer"| state["Update the zone"]
  poll -->|"3 failures in a row"| off["Show the zone as off"]
  telnet["Change reported<br/>by Telnet"] -->|"ignored just after<br/>a command"| state
  state --> acc["Accessories update HomeKit"]
  off --> acc
```

- **Skipping after a command:** a receiver can still report its old state just after a command. Without the skip, a switch in the Home app would jump back for a moment.
- **Failures count per zone.** A zone that the receiver does not have therefore does not affect the others.
- **Unreachable is shown as off,** not as "No Response", because many receivers switch off their network in standby.
- **HomeKit gets an answer right away.** Reading a value always uses the known state and never waits for the receiver.

## Subwoofer

`subwooferControl` makes a switch that sets the channel level of the subwoofer (`CVSW 38`, -12 dB) and restores it. Denon documents this command on more models than the separate menu "Subwoofer Level" (`PSSWL`). `CVZRL` is never sent, as it resets the levels of all speakers.

- **Reading the level** is an extra after the poll of the main zone, only with this accessory and while the zone is on. Telnet asks `CV?`. HTTP asks `GetChLevel` on `AppCommand.xml`, and stops after 3 answers without a list of levels, until the zone was off. A failure here does not count for the zone.
- **The level is not in the state of the zone.** `Receiver` has a separate event for it, so other accessories do not notice it.
- **The receiver keeps a level for each input,** so the accessory does too. It works on the selected input only and never follows a change of input with a command.
- **`accessory.context` has the memory:** the levels before the switch turned them down, which inputs are down, and a wish. -12 dB is never saved as a level to go back to. The old level stays saved after going back, because the receiver can ignore that command.
- **A wish** is what HomeKit asked while the zone was off or just starting. It is sent once, 10 seconds after the zone went on: later than the default input of a TV. If that fails, the next time the zone goes on is the next try.
- **An ignored command** shows as the real level at the next poll, with one warning in the log. There are no retries.
- **More subwoofers** (`CVSW2` and higher) are only changed if the receiver itself reports them.

## HEOS

HEOS is used for a receiver if `heos` is on for it in the config, or if it has HEOS switches (`heosControl`). It does three things:

```mermaid
flowchart LR
  subgraph one["Faster updates"]
    e["HEOS reports a change"] --> p["Receiver polls right away"]
  end
  subgraph two["Media keys on the remote"]
    k["Play/pause, next, previous"] --> q{"HEOS ready and<br/>input is NET?"}
    q -->|"yes"| h["HEOS command"]
    q -->|"no, or HEOS fails"| d["Normal Denon command"]
  end
  subgraph three["HEOS switches"]
    s["HeosAccessory"] --> m["Play, pause,<br/>or start a Favorite"]
  end
```

- HEOS has its own volume scale, so its volume is never shown. The event only tells the plugin to read the receiver again.
- A HEOS connection lists every HEOS device in the home. If it is not clear which one is this receiver, nothing is controlled, rather than a speaker in another room.

### HEOS speakers without a receiver

A device with `"type": "heos"` gets a `HeosSpeaker` instead of a `Receiver`. Both are an `AudioDevice`, which is all that `VolumeAccessory` and `HeosAccessory` need. TVs and switches need a `Receiver`, so `config.ts` leaves them out for a speaker.

- **The type is always in the config.** A receiver that is off must never become a speaker, so there is no automatic choice while the plugin runs. The settings screen fills the type in only if the model is a speaker and no receiver answers. If only HEOS answers, it asks the user (`deviceType.js`).
- **Only port 1255.** There is no search for HTTP or Telnet, and no polling. The volume, mute and play state are read after every connection, and then follow the HEOS events.
- **No power.** HEOS has no command for it. Not reachable is shown as off, and a command then gives an error.
- **The volume** goes from 0 to 100, on the scale of HEOS.
- If several players have the address of the speaker, nothing is controlled.

## Accessory ids

HomeKit recognises an accessory by its id. **A different id is a new accessory to HomeKit, so its room, scenes and automations are lost.** The ids are made from these texts, which must never change:

| Accessory | Text for the id |
| --- | --- |
| TV | receiver id + name + `tvService` |
| Switch | name + receiver id + `[object Undefined]switch` |
| Volume control | name + type + `volumeControl`, and the receiver id if an earlier volume control on another receiver has the same name and type |
| Volume button | name + receiver id + `up` or `down` + `volumeButton` |
| HEOS switch | name + receiver id + `heosControl` |
| Subwoofer switch | name + receiver id + `subwooferControl` |

- The receiver id is the first address of the receiver. It is `id` in the config, or `host` if there is no `id`. The settings screen writes `id` before the user can change `host`. In a config from before version 3, it is the `ip` of the accessory.
- `[object Undefined]` comes from a mistake in an old version. It has to stay.
- For TVs, switches, volume controls and volume buttons, the name is used exactly as written in the config, including spaces around it (`idName`).
- The inputs of a TV are numbered by their `identifier`, or else by their position in the config, starting from 0. Scenes store that number. The settings screen writes the `identifier` before it changes the list, so adding or removing an input does not change what a scene selects. It gives new inputs a number from 1, because the Home app shows number 0 as the last input, whatever `DisplayOrder` says. Existing inputs keep their 0.

`test/accessories.test.js` fails if an id of a TV, switch, bulb or fan changes, and `test/volumeButtons.test.js` does that for volume buttons.

## Names

- Homebridge 2 warns about characters that HomeKit does not accept. New accessories therefore get a cleaned name (`homeKitName`). The id always uses the name from the config.
- Homebridge does not save TVs. `NameStore` keeps the names that somebody gave a TV or an input in the Home app, in the folder `homebridge-denon-heos` of the Homebridge storage. A name that is changed in the config later goes first again.

## Settings without a place in the state

Some accessories follow a setting that is not in the state of a zone, like the sound mode. `Receiver.useSetting` asks for it at every poll while the zone is on, `Receiver.setSetting` changes it, and the event `line` tells every line of the receiver.

- **Telnet** tells the real setting, also after a change on the receiver.
- **HTTP** can not ask for it: Denon does not document that. The event then only tells what the plugin sent, so accessories show what was last chosen in HomeKit.

<!-- Quick Select -->

### Quick Select

`accessories/quickSelectAccessory.ts` is a switch that loads a Quick Select of the receiver, and goes off again. `Receiver.quickSelect` decides when it is sent.

- A Quick Select (`MSQUICK1`, or `MSSMART1` for a Marantz) waits 8 seconds, like a default input, if its zone was off, or was switched on less than 8 seconds ago. It goes before a default input or a delayed default volume. In a scene, the power command of a TV does not cancel it. Off, another input or another Quick Select does. What it changes is only known to the receiver, so the next poll reads it.
- The text for the id is name + receiver id + `quickSelect`. `test/quickSelect.test.js` fails if it changes.

<!-- Sound modes -->

### Sound modes

`soundModes` makes a button for each mode in the config: `accessories/soundModeAccessory.ts`. `denon/soundModes.ts` has the modes that Denon documents, and `homebridge-ui/public/soundModes.js` has their names for the settings screen.

- **It shows no state,** so it does not use `useSetting` or the event `line`. The receiver reports the format that it uses, like `MSDOLBY AUDIO-DSUR`, and not the button that was chosen.
- **It never switches the receiver on.** While the main zone is off, nothing is sent and the switch goes off again. The switch always goes off a second after its command ended.
- **The id** is made from name + receiver id + `soundMode`, with the name exactly as in the config. `test/soundModes.test.js` fails if it changes.

<!-- Sleep timer -->

### Sleep timer

`sleepTimer` makes a slider for the sleep timer of a zone (`SLP030`, `Z2SLP030`, `SLPOFF`). The receiver itself counts the minutes.

- **`SleepTimerAccessory`** (`accessories/sleepTimerAccessory.ts`) shows it as a fan or bulb: 1% is 1 minute. Its accessory id is name + receiver id + `sleepTimer`, which must never change.
- **Telnet** asks `SLP?`. With HTTP, the accessory shows the last command. It goes off with the zone, or 1 minute after the time is over.
- **On and the percentage** can come as two separate values, in any order. The accessory waits 0.1 second for both, so the receiver gets one command.
- **A zone that is off or just starting** gets no command. The accessory keeps the minutes until 10 seconds after the zone went on, and forgets them if the zone is still off after 10 seconds. A scene can therefore turn on the receiver and start its timer.
- **`accessory.context`** has the minutes that were chosen last, for turning on without choosing.
- **The type is not in the id,** so changing it between fan and bulb keeps the accessory.

<!-- Dynamic Volume -->

### Dynamic Volume

`dynamicVolume` makes a switch, in `accessories/dynamicVolumeAccessory.ts`. On sends `PSDYNVOL LIT`, `MED` or `HEV`, and off sends `PSDYNVOL OFF`. The question is `PSDYNVOL ?`, and every answer but `OFF` is on.

- **The id in HomeKit** is made from name + receiver id + `dynamicVolume`. It must never change.
- **The receiver keeps it for each input,** so `accessory.context` does too. The switch works on the selected input only, and never follows a change of input with a command.
- **A wish** is what HomeKit asked while the zone was off or just starting. It is sent once, 10 seconds after the zone went on: later than the default input of a TV. If that fails, the next time the zone goes on is the next try. The switch never turns the receiver on.
- **Receivers of 2010 and 2011** have `DAY`, `EVE` and `NGT`, and no documented way to switch it off, so the switch does not support them.

<!-- All Zone Stereo -->
### All Zone Stereo

`allZoneStereo` makes a switch (`accessories/allZoneStereoAccessory.ts`) that sends `MNZST ON` or `MNZST OFF`, and nothing else. It never switches on a zone.

- **The state**: Telnet asks `MNZST?`. Through HTTP the switch keeps the last choice, also in `accessory.context` for a restart.
- **The main zone** ends it when it goes off, so the switch then goes off too.
- **A receiver that is off or just starting:** the switch stays on and waits. The command goes out 10 seconds after the main zone went on, later than the default input of a TV. If the main zone is still off after 30 seconds, the switch goes off. Unlike the subwoofer, it does not wait longer, as music in other rooms hours later would be a surprise.
- **A refused command** shows as off at the next poll through Telnet, with one warning in the log.
- **The accessory id** is made from name + receiver id + `allZoneStereo`.

## Errors

An error must never stop Homebridge, and HomeKit must always get an answer.

- **In the config:** a wrong entry is logged and skipped. The others keep working.
- **In a command:** `DenonAccessory.command()` logs the error and gives HomeKit a communication error.
- **While polling:** the second failure in a row is logged as an error, and further ones only in the debug log. It is also logged when the zone can be read again.
- **In a connection:** the search for a receiver, Telnet and HEOS all keep trying until Homebridge stops.

HomeKit waits 9 seconds for an answer. An HTTP command therefore gets at most 4 seconds, because one switch can send two. A HEOS command also gets 4 seconds, and 4 more only if HEOS says that it needs longer.

## Making changes

| To change | Start in |
| --- | --- |
| A new remote key or command | `denon/commands.ts`, then the accessory that uses it |
| A new option | `config.ts`, `homebridge-ui/public/settings.js`, `config.schema.json` and the README |
| A new kind of accessory | A class that extends `DenonAccessory`, and `platform.ts` |
| Another way to control a receiver | A class that implements `Control`, and `findControl` in `receiver.ts` |

`npm test` builds the plugin and runs it against a simulated receiver, with the real HomeKit library. The expected results come from Denon's documents and from recordings of real receivers, see [test/README.md](../test/README.md). On GitHub, every push is checked on Node.js 22, 24 and 26.
