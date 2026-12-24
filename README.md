# homebridge-denon-heos

[![Verified by Homebridge](https://img.shields.io/badge/homebridge-verified-blueviolet?color=%23491F59&style=flat)](https://github.com/homebridge/homebridge/wiki/Verified-Plugins)
[![NPM version](https://badge.fury.io/js/homebridge-denon-heos.svg)](https://npmjs.org/package/homebridge-denon-heos)
![License](https://img.shields.io/badge/license-MIT-lightgrey.svg)
[![Downloads](https://img.shields.io/npm/dm/homebridge-denon-heos.svg)](https://npmjs.org/package/homebridge-denon-heos)

Control your Denon receiver with the Home app, Siri and the remote in Control Center of your iPhone, through [Homebridge](https://homebridge.io).

* **TV with remote**: power, inputs, volume and the remote in one tile.
* **Switches**: for the power, or for one input each.
* **Subwoofer** (optional): a switch that turns the subwoofer down, for example every night.
* **Volume control**: a light bulb or fan that sets the volume, also with Siri.
* **Volume buttons**: two switches, up and down, for automations with a button or remote.
* **HEOS** (optional): play and pause music, or start a station from your HEOS Favorites.
* **HEOS speakers** without a receiver: volume, play and pause, and HEOS Favorites. This is new, and not tested with a real speaker yet.
* More than one receiver, and zones 2 and 3.
<!-- Quick Select -->
* **Quick Select** (optional): a button for each Quick Select of your receiver.
<!-- Sound modes -->
* **Sound mode buttons** (optional): a switch for each sound mode you choose, like Movie or Stereo.
<!-- Sleep timer -->
* **Sleep timer** (optional): a slider for the minutes until the receiver goes off.
<!-- Dynamic Volume -->
* **Dynamic Volume** (optional): a switch that softens loud peaks, for example at night.
<!-- All Zone Stereo -->
* **Same music in all zones** (optional): a switch for All Zone Stereo.

The plugin finds out by itself if it can control your receiver through HTTP or Telnet, so it works with old and new models. Marantz receivers probably work too: some are tested with positive results.

Do you have a problem or an idea? Please open an [issue](https://github.com/Martvvliet/homebridge-denon-heos/issues). The changes of each version are in the [changelog](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/Changelog.md).

## Help with testing

Do you have a Denon or Marantz receiver? Then you can help. The automatic tests only use simulated receivers, and I can't test every type myself. The [list of tested receivers](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/docs/test-report.md#tested-receivers) shows which real receivers were tested, and with which version of the plugin.

[Test your own receiver](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/docs/test-your-receiver.md) explains it step by step: what to enable, a [config file](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/docs/test-config.json) that you can copy, ten things to try, and a [form](https://github.com/Martvvliet/homebridge-denon-heos/issues/new?template=test-result.yml) to send your result. It takes about 20 minutes, and you can skip what your receiver does not have.

I will add your receiver to the list. A result where something does not work is just as welcome, and so is a receiver that is already in the list.

## Install

You need Homebridge 1.8.5 or newer (Homebridge 2 is supported), and Node.js 22 (22.12 or newer), 24 or 26.

1. Search for `homebridge-denon-heos` on the plugins page of the Homebridge UI, and install it. Without the UI, use `npm install -g homebridge-denon-heos`.
2. Add your receiver in the [settings](#settings) of the plugin, and restart Homebridge.
3. Add the TV in the Home app: choose to add an accessory, then the option for more accessories, and select the receiver. It has the same setup code as Homebridge. Every TV has to be added once like this, because HomeKit pairs each television on its own. Switches and volume controls appear by themselves, unless the plugin runs in a new child bridge. Then add that bridge once too.

## What you get in HomeKit

The recordings show one receiver as a TV, with a volume control and some switches. A change in one of them shows up in the others right away.

### TV with remote

You choose the inputs and their names. You can also change a name in the Home app. It is kept, until you change that name in the settings.

<img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Home_TV.gif" alt="Turning on the TV, choosing Apple TV as the input, and turning it off" width="300">

The remote in Control Center moves through the menu of the receiver, and the volume buttons of your iPhone change the volume in steps of 0.5. The `i` button shows the info of the receiver. As the settings menu can be handier there, you can swap the two.

<img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Home_Remote.gif" alt="Choosing the receiver in the remote of Control Center, and changing the volume" width="300">

### Switches

A switch for an input is on while the receiver is on and uses that input. Turn it on to start the receiver with that input, and turn it off to turn off the receiver. A power switch is on with any input. It can also select an input when you turn it on.

An input switch can also leave the power alone, see [HDMI pass-through](#hdmi-pass-through).

| One switch for each input: Apple TV and AUX | A switch for the power, and one for Apple TV |
| --- | --- |
| <img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Home_Input_Switches.gif" alt="Turning on the AUX switch turns off the Apple TV switch" width="300"> | <img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Home_Power_Switch.gif" alt="The Apple TV switch also turns on the power switch" width="300"> |

<!-- Quick Select -->

### Quick Select

Many receivers have Quick Select buttons on the front or the remote. Each one remembers an input, and on most models also the volume and sound mode. You choose which of them you want in the Home app. If the receiver is off, the button turns it on first. This is new, and **not tested on a real receiver yet**. Read [how it works](#quick-select-buttons) before you use it.

<!-- Sound modes -->

### Sound mode buttons

Choose the sound modes that you use, like Movie, Music, Stereo or Direct. Each one becomes a switch in HomeKit, for example `Movie Sound`. Turn it on, by hand or with a scene or automation, and the receiver changes to that mode. The switch goes off again by itself after a second.

The switch does not show which mode is on. After Movie, for example, a receiver reports the format it uses for the sound of that moment, like `DOLBY SURROUND`, and not that you chose Movie. Nothing happens while the receiver is off, and the buttons only work for the main zone.

**Not every receiver has all modes.** Try each button once, and look at the display of the receiver. The sound mode buttons are tested with simulated receivers, not with a real one yet.

<!-- Sleep timer -->

### Sleep timer

A slider starts the sleep timer of your receiver: 30% is 30 minutes, and off cancels it. It also works in a scene for the night. This is new, and **not tested on a real receiver yet**. Read [how it works](#sleep-timers) before you use it.

<!-- Dynamic Volume -->

### Dynamic Volume switch

Turn this switch on to soften loud peaks, such as explosions and commercials, for example at night. You choose the strength once, in the settings of the plugin. This is new, and **not tested on a real receiver yet**. Read [how it works](#dynamic-volume) before you use it.

<!-- All Zone Stereo -->
### Same music in all zones

This switch turns on All Zone Stereo, a function of the receiver: the other zones then play what the main zone plays. The plugin only uses zones that are already on, so turn on the zones you want first, or do it in the same scene. This is new, and **not tested on a real receiver yet**. Read [how it works](#all-zone-stereo) before you use it.

### Volume control

The Home app does not show the volume of a TV, so the plugin can add a light bulb for it: the brightness is the volume, and turning it off mutes the receiver. You can set a highest volume. If you accidentally say to Siri `Set receiver volume to 100`, your eardrums will at least survive.

| A volume above the limit of 60% goes back to 60% | Tapping the volume control mutes the receiver |
| --- | --- |
| <img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Home_Volume.gif" alt="A volume of 89% goes back to the limit of 60%" width="300"> | <img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Home_Mute.gif" alt="Tapping the volume control mutes the receiver, and tapping it again turns the sound on" width="300"> |

### Volume buttons

With volume buttons, the volume can also be changed by an automation. HomeKit gets two switches, for example `Living Room Volume Up` and `Living Room Volume Down`. Let your button or remote turn on one of them. The volume then changes a few steps, and the switch goes off again by itself. Nothing happens while the zone is off.

The highest volume of a volume control does not count here, just like with the remote in Control Center. If you want a limit for the buttons too, set one in the menu of the receiver itself, if it has that option. The volume buttons are tested with simulated receivers, not with a real one yet.

<!-- More accessories for the sound -->

### Subwoofer switch

Turn this switch off to set the subwoofer to -12 dB, and on to give it back the level it had. An automation in the Home app can do this every night. -12 dB is the lowest level of the receiver: it is quieter, but not silent. This is new, and **not tested on a real receiver yet**. Read [how it works](#subwoofer) before you use it.

## Settings

You set up everything in the Homebridge UI. You add a receiver once, and then tick what you want to see in HomeKit.

**1. Open the settings.** Go to the plugins page and choose the button with the sliders.

<img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Settings_1_Plugin.png" alt="The plugin on the plugins page of Homebridge" width="500">

**2. Choose your receiver.** Select `Add receiver`. The receivers on your network are in the list. If yours is not there, type its hostname or IP address. In Docker the receivers are often not found by themselves, but typing the address works.

<img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Settings_2_Receiver.png" alt="Choosing a receiver from the list, or typing its address" width="500">

**3. Tick `TV with remote` and your inputs.** The plugin reads the inputs with their names from the receiver, so it has to be connected to the network. Untick what you do not use, and give the others any name you like. With a start volume, the volume is set when you select that input. If the receiver does not answer, or is too old to tell its inputs, you choose from a standard list.

<img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Settings_3_TV.png" alt="The TV with its inputs, names and start volume" width="600">

**4. Add what else you like.** This can be a volume control with a highest volume, a power switch, switches for inputs, a [subwoofer switch](#subwoofer), or [HEOS](#heos) music with your own HEOS Favorites.

<img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Settings_4_More.png" alt="Volume control, power switch, input switches and HEOS" width="600">

**5. Save and restart Homebridge.** After saving, Homebridge can ask if you want to use a child bridge, which runs the plugin separately from your other plugins. Both ways work.

A hostname, like `denon-avr-x1400h.local`, keeps working if your router gives the receiver another IP address. If Homebridge runs in Docker, names that end with `.local` often do not work. Use the name from your router or the IP address then.

## JSON config

You only need this part if you write the config yourself. This is the config of the screenshots above. There is a bigger example, with a second receiver and another zone, in [sample-config.json](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/sample-config.json).

```json
{
    "platforms": [{
        "platform": "DenonAVR",
        "name": "Denon AVR",
        "receivers": [{
            "name": "Living Room",
            "host": "denon-avr-x1400h.local",
            "devices": [{
                "name": "Living Room",
                "inputs": [
                    { "inputID": "GAME", "name": "iMac", "identifier": 1 },
                    { "inputID": "MPLAY", "name": "Apple TV", "identifier": 2, "defaultVolume": 32 },
                    { "inputID": "TV", "name": "TV", "identifier": 3 },
                    { "inputID": "NET", "name": "HEOS Music", "identifier": 4 }
                ]
            }],
            "volumeControl": [{ "name": "Living Room Volume", "volumeLimit": 60 }],
            "switches": [
                { "name": "Living Room Power", "pollAllInput": true },
                { "name": "AVR on iMac", "inputID": "GAME", "defaultVolume": 35 }
            ],
            "heos": true,
            "heosControl": [
                { "name": "HEOS Music" },
                { "name": "Radio 1", "favorite": 1 }
            ]
        }]
    }]
}
```

* `"pollInterval"`: optional, the time between two updates in seconds. It is 3 by default.
* `"debugToInfo"` and `"debugTrace"`: optional, to look for a problem. The first shows the debug messages in the normal log, the second adds every step of the plugin to them.

### Receivers
* `"host"`: the hostname or IP address.
* `"port"`: optional, `"auto"` by default. Automatic is right for most receivers, and the Homebridge log shows what it chose. You can also set `80` (HTTP, before 2016), `8080` (HTTP, from 2016) or `"telnet"`.
* `"heos"`: see [HEOS](#heos).
* `"type"`: only for a HEOS speaker without a receiver, see [HEOS speakers](#heos-speakers).
* `"id"`: the first address of the receiver. It is part of the id of the accessories in HomeKit, so they keep their rooms and automations if `"host"` changes. The settings screen fills it in. If you change `"host"` in the JSON config yourself and there is no `"id"` yet, add it with the old address.

What a receiver shows in HomeKit is in lists, such as `"devices"` and `"switches"`. All of them are explained below. Leave out what you do not want. Set `"zone"` to 2 or 3 for another zone. The available inputs for those zones can be different from the ones for zone 1.

### TVs
TVs are in `"devices"`.
* `"inputs"`: the inputs, in the order in which the Home app shows them. See [input codes](#input-codes) for the `"inputID"`.
* `"defaultVolume"` of an input: the volume that is set when you select that input.
* `"defaultInputID"`: the input that is selected when you turn on the receiver with this TV, with its default volume.
* `"switchInfoMenu"`: set it to true to swap the info and settings buttons.
* `"identifier"` of an input: the number by which scenes in HomeKit remember it. The settings screen gives every input a fixed one. Without it, the number is the position in the list, starting from 0, so then do not change the order. The Home app shows the input with number 0 as the last one. To change that, give that input an `"identifier"` that no other input has, and select the input again in your scenes.

### Switches
* `"inputID"`: the input of this switch.
* `"pollAllInput"`: set it to true for a power switch, which is on with any input. The `"inputID"` is then optional.
* `"defaultVolume"`: the volume that is set when you turn on this switch, if it has an `"inputID"`.
* `"keepPower"`: set it to true for a switch that only selects its input, and never turns the receiver on or off. See [HDMI pass-through](#hdmi-pass-through). It needs an `"inputID"`, and it is ignored together with `"pollAllInput"`.

### HDMI pass-through
Many receivers can send the picture and sound of one input to your TV while they are in standby. This part is **experimental**: it is not tested on a real receiver. In standby, your receiver may change the input, turn on, or do nothing. Please tell what yours does in [issue 76](https://github.com/Martvvliet/homebridge-denon-heos/issues/76).

There are two ways to choose the input in standby:
* In the TV: choose an input while it is off. This needs no setting. If your app does not let you choose one while the TV is off, use an input switch.
* With an input switch: tick `Do not switch the receiver on or off`, or use `{ "name": "Apple TV", "inputID": "MPLAY", "keepPower": true }`. This switch is on when its input is selected, also in standby. Turning it off does nothing, so it goes on again after a second. To choose another input, turn on the switch of that input.

The receiver shows its real state after the next update. The default volume of an input is not set in standby. It is only set if the receiver turns on within about 10 seconds.

Check these settings in the menu of your receiver. The names can be different on your model:
* `HDMI PassThrough`: `On`. It is often off.
* `Pass Source`: `Last`, so it uses the last selected input and not a fixed one.
* `RC Select`: `Source Only`, if you do not want the receiver to turn on. This setting is for the remote control of the receiver. It is not known if it also counts for the plugin.
* `Network Control`: `Always On`, or the plugin can not reach the receiver in standby.

### Volume control
* `"volumeLimit"`: the highest volume you can set with this control.
* `"controlType"`: `"bulb"` (default), `"fan"` or `"speaker"`. With a fan, "Turn on all lights" does not change the sound of your receiver. The Home app does not support the speaker, but other apps like Home+ do.

### Volume buttons
Each entry in `"volumeButtons"` gives two switches, with `Up` and `Down` after the name:

```json
"volumeButtons": [{ "name": "Living Room Volume", "zone": 1, "step": 2 }]
```

* `"step"`: the number of volume steps for one press, from 1 to 10. It is 2 by default. In the main zone, a step is usually 0.5, so 2 steps change the volume by 1. In other zones a step can be bigger.

If you press fast, the steps are sent one after another. At most 20 steps wait, and the rest is left out. Up and down cancel out.

<!-- More accessories for the sound -->

### Subwoofer
Subwoofer switches are in `"subwooferControl"`, for example `"subwooferControl": [{ "name": "Subwoofer" }]`. They only work for the main zone.
* `"normalLevel"`: optional, a level in dB from -11.5 to 12, and 0 by default. The switch goes back to the level that the subwoofer had. This one is only used if the plugin does not know that level.

Good to know:
* **Every input has its own level.** The receiver works like that, so the switch only changes the input that is selected at that moment. If you choose another input, the switch shows the level of that input. Turn it off again if that one must be quieter too. In a scene that also changes the input of a receiver that is already on, the old input can get the change.
* **If the receiver is off,** the plugin remembers what you asked, also after a restart of Homebridge. It does it once, 10 seconds after the receiver is on, for the input of that moment.
* **The receiver can ignore the change,** for example while nothing is playing. The switch then goes back to the real level if the receiver tells it, and the log explains it once. The plugin does not try again by itself.
* **Not every receiver tells its level.** The switch then shows what was sent last, and goes back to `"normalLevel"`.
* Turn the switch on before you remove it from the settings. Otherwise the subwoofer stays at -12 dB until you change it in the menu of the receiver.

### HEOS
Receivers with HEOS can use it next to the normal control. This is optional and off by default. Set `"heos"` to true to use it:
* Changes of the volume, mute and music show up in HomeKit right away instead of at the next poll.
* Play/pause, next and previous on the remote control HEOS music while the input is `NET`. On other inputs, and without HEOS connection, the receiver gets its normal commands.

With `"heosControl"` you can add switches for HEOS music, also without `"heos"`. A switch without `"favorite"` plays and pauses the music. A switch with `"favorite"` starts that station from your HEOS Favorites (1 is the first one) and goes off again after a second, like a button. Playing favorites only works if you are signed in to your HEOS account in the HEOS app.

### HEOS speakers
You can also use a HEOS speaker without a receiver, like a HEOS 3 or Denon Home 150. Add it in the settings screen like a receiver: choose it from the list, or type its address. If the plugin is not sure if it is a speaker or a receiver in standby, it asks you. In the JSON config, set `"type"` to `"heos"`:

```json
{
    "name": "Kitchen",
    "type": "heos",
    "host": "192.168.1.60",
    "volumeControl": [{ "name": "Kitchen Volume", "volumeLimit": 40 }],
    "heosControl": [
        { "name": "Kitchen Music" },
        { "name": "Kitchen Radio", "favorite": 1 }
    ]
}
```

* `"heosControl"`: switches to play and pause the music, or to start a HEOS Favorite. They work as described in [HEOS](#heos).
* `"volumeControl"`: the volume as a light bulb or fan. Turning it off mutes the speaker. The volume goes from 0 to 100.
* HEOS can not turn a speaker on or off, so there is no power switch. A speaker also has no TV with remote, inputs, zones or groups in this plugin. `"devices"`, `"switches"`, `"port"` and `"zone"` are ignored.
* Changes in the HEOS app show up in HomeKit right away. If the speaker can not be reached, its switches are off and give an error when you use them. After it comes back, it can take a minute before it works again.

This is made with Denon's HEOS document and tested with a simulated speaker. It is **not tested with a real speaker** yet, also not with a stereo pair or a group. Please tell in an [issue](https://github.com/Martvvliet/homebridge-denon-heos/issues) if it works for you. If you want your speakers as a TV in the Home app, look at [homebridge-heos-multiroom-audio](https://github.com/tplnet/homebridge-heos-multiroom-audio).

### Configs from before version 3
In older configs, `"devices"`, `"switches"` and `"volumeControl"` are not in a receiver, and every accessory has its own `"ip"`. These configs keep working. If you open the settings screen and press Save, they are changed into the new form. HomeKit keeps all accessories, with their rooms and automations. An older version of the plugin can not read the new form, so make a backup of your config if you may want to go back.

<!-- Quick Select -->

### Quick Select buttons
Each entry in `"quickSelect"` gives one button, for example:

```json
"quickSelect": [{ "name": "Movie Night", "number": 1 }]
```

* `"number"`: the number of the Quick Select on the receiver, from 1 to 5. Many receivers have only 4 buttons.

Good to know:
* **You save a Quick Select on the receiver itself.** The manual of your receiver tells how. Usually you choose the input and volume you like, and then hold the button. The plugin never changes what is saved.
* **If the receiver is off,** the button turns it on, and loads the Quick Select 8 seconds later, because the receiver needs time to start. If you turn the receiver off or choose an input before that, the Quick Select is not loaded.
* **The volume can be higher than the limit of your volume control.** The receiver uses the volume that is saved with the Quick Select.
* **It is a button,** so it goes off by itself. It does not show which Quick Select is active.
* **Another zone** has its own ones, with `"zone": 2`. Not every receiver has them. Some models only accept them if `Amp Assign` is set to `Zone2` in the menu of the receiver.
* **On a Marantz** this is called Smart Select. The plugin only knows that your receiver is a Marantz if it finds it in the network. In Docker that often does not work.

<!-- Sound modes -->

### Sound modes
Each entry in `"soundModes"` gives one switch:

```json
"soundModes": [
    { "name": "Movie Sound", "mode": "MOVIE" },
    { "name": "Stereo Sound", "mode": "STEREO" }
]
```

* `"mode"`: the name that Denon uses for the sound mode:
  * On many receivers: `MOVIE`, `MUSIC`, `GAME`, `STEREO`, `MCH STEREO`, `DIRECT`, `PURE DIRECT` and `AUTO`.
  * On some receivers: `DOLBY DIGITAL`, `DTS SURROUND`, `AURO3D`, `AURO2DSURR`, `VIRTUAL`, `ROCK ARENA`, `JAZZ CLUB`, `MONO MOVIE`, `MATRIX` and `VIDEO GAME`.
  * `STANDARD`: on receivers from about 2010 to 2013, and again from 2022.
  * On receivers from before 2013: `WIDE SCREEN`, `SUPER STADIUM`, `CLASSIC CONCERT`, `5CH STEREO` and `7CH STEREO`.

The buttons work in the same way through HTTP and Telnet. On many receivers, `PURE DIRECT` is only there in North America.

<!-- Sleep timer -->

### Sleep timers
Sleep timers are in `"sleepTimer"`, for example `"sleepTimer": [{ "name": "Sleep Timer" }]`. They use the sleep timer of the receiver itself, so it also goes off if Homebridge stops.
* `"zone"`: optional. Every zone has its own timer, and only that zone goes off.
* `"controlType"`: `"fan"` (default) or `"bulb"`. With a light bulb, "Turn off all lights" also cancels the timer, and "Turn on all lights" starts it.

Good to know:
* **1% is 1 minute,** so you can choose 1 to 100 minutes. Turning it on without choosing uses your last choice, or 30 minutes the first time.
* **It shows what you chose last in HomeKit,** and not the time that is left. If you change or cancel the timer on the receiver, the slider does not know that. It goes off when the zone goes off, or when the time is over. After a restart of Homebridge it is off, also if the timer of the receiver still runs.
* **Do you want to see the real timer?** Set `"port"` to `"telnet"`, or choose Telnet at `Connection` in the settings. The receiver then tells its timer, also after a change with its own remote. More than 100 minutes is shown as 100%.
* **The timer never turns the receiver on.** If the receiver is off, the slider goes off again after 10 seconds. If the receiver goes on within that time, for example in the same scene, the timer starts about 10 seconds later.
* Denon's documents have the sleep timer for models from 2010 on. The ones of the AVR-4806 (2005) and AVR-4308 (2008) do not have it, and the one of the AVR-3312 has it for the main zone only.

<!-- Dynamic Volume -->

### Dynamic Volume
Dynamic Volume switches are in `"dynamicVolume"`, for example `"dynamicVolume": [{ "name": "Dynamic Volume", "strength": "light" }]`. They only work for the main zone.
* `"strength"`: `"light"`, `"medium"` (default) or `"heavy"`. The receiver gets a new strength the next time you turn the switch on.

Good to know:
* **HTTP or Telnet.** Denon does not document how to read Dynamic Volume through HTTP. With HTTP, which most receivers use, the switch shows what was last chosen in HomeKit. If you change it with the remote or the menu of the receiver, the switch does not follow. To see the real state, set the `"port"` of the receiver to `"telnet"`. The switch is then on with any strength.
* **Every input has its own setting.** The receiver works like that, so the switch only changes the input that is selected at that moment. If you choose another input, the switch shows the one of that input. In a scene that also changes the input of a receiver that is already on, the old input can get the change.
* **If the receiver is off,** the plugin does not turn it on. It remembers what you asked, also after a restart of Homebridge, and does it once, 10 seconds after the receiver is on, for the input of that moment.
* **It needs Audyssey, on a receiver from 2012 or later.** Denon's documents of 2010 and 2011 have other commands, without one to switch it off, and older ones have none. The DRA-800H does not have Dynamic Volume either.
* **The receiver does not allow a change in the sound mode Direct,** says Denon's manual. With Telnet the switch then goes back, but with HTTP it can't show that.

<!-- All Zone Stereo -->
### All Zone Stereo
A switch for the same music in all zones is in `"allZoneStereo"`, for example `"allZoneStereo": [{ "name": "Same Music" }]`. It only has a name, and there is no switch without this list.

* **The plugin never turns on a zone for this.** Denon's documents do not say if the receiver itself turns on zones that are off.
* **HTTP or Telnet makes a difference.** Through HTTP, the receiver does not tell if All Zone Stereo is on, so the switch shows what you last chose in HomeKit. If you use the menu or another app, it can be wrong. If you want to see the real state, set `"port"` to `"telnet"`. Models from before 2015 may only tell a change there.
* **If the receiver is off,** the switch does not turn it on. It waits 30 seconds, for a scene that also turns the receiver on, and then goes off again. After turning on, the receiver gets 10 seconds to start.
* When the main zone goes off, All Zone Stereo ends and the switch goes off.
* You can only choose the sound modes Stereo and Multi Ch Stereo at the same time.
* The receiver needs a second zone, and not every model with one has this function.
* If the log says `the receiver did not start All Zone Stereo`, the receiver got the command but tells that it is still off. In the menu of the receiver, `HDMI Audio Out` must not be `TV`. This message only appears through Telnet, and once after every start.

### Input codes
The settings screen knows the codes of your receiver. If you write the config yourself, select the input on the receiver and open one of these pages in your browser, with the IP address of your receiver:

* From 2016: `http://192.168.1.45:8080/goform/formMainZone_MainZoneXmlStatusLite.xml`
* Before 2016: `http://192.168.1.45/goform/formMainZone_MainZoneXmlStatusLite.xml`
* Zone 2: the same, with `formZone2_Zone2XmlStatusLite.xml` at the end. Use 3 instead of 2 for zone 3.

The code is the value of `InputFuncSelect`, for example `SAT/CBL`. Receivers that only work with Telnet do not have these pages. There is also a list with common codes in [InputsSample.json](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/InputsSample.json).

## FAQ
**I updated from version 2. Do I have to set up everything again?**
No. Your config keeps working. If you open the settings and press Save, it is changed into the new form, and HomeKit keeps your accessories. See [configs from before version 3](#configs-from-before-version-3).

**Where is the TV in the Home app?**
It does not appear by itself. Every TV has to be added once, see step 3 of [Install](#install).

**The settings do not find my receiver. What can I do?**
Check if the receiver is on and connected to the same network as Homebridge. Then type its hostname or IP address yourself. In Docker, this is often the only way, and the IP address is the safest choice there.

**My receiver does not turn on from the Home app. Why?**
Many receivers switch off their network in standby. Look in the menu of the receiver for a setting like `Network Control`, and set it to `Always On`.

**My receiver got another IP address. What now?**
Change the address in the settings of the plugin. The accessories stay in HomeKit, with their rooms and automations. With a hostname, you do not have to do this.

**Can I change a name later?**
In the Home app, always. If you change the name of a TV, switch, volume control or volume button in the settings, HomeKit sees it as a new accessory, so you lose its room and automations. The names of the inputs can be changed in both places.

**The remote in Control Center does not find my receiver. What can I do?**
If you have more than one home in the Home app, your iPhone can think that you are in another one. Open the Home app, tap the three dots at the top, and choose the home with your receiver. If the Home Settings have an option to switch homes automatically, turn it off. Then open the remote again, and choose the receiver at the top.

**The Home app does not show it when I change something on the receiver. Why?**
Close the Home app completely and open it again. In our test, the iPhone sometimes closed its connection with the switches and volume controls while the Home app was open, and then it does not get changes until it connects again. This was in a home without a home hub (an Apple TV or HomePod). The plugin itself reads the receiver every few seconds.

**Can I hold the volume button in the remote?**
No. HomeKit tells the plugin about a long press in the same way as a short one, so both give one step. Use a volume control accessory for bigger changes, or [volume buttons](#volume-buttons) with more steps for one press.

## Possible errors
The following messages can appear in the log:
* `Some manual port numbers are not equal in the config of receiver xx.xx.xx.xx.`
If the config has the same receiver more than once with different ports, you get this error. A receiver has only one port, so set the same one everywhere or leave it on automatic.

* `Can't connect to receiver xx.xx.xx.xx through HTTP or Telnet. It will keep trying.`
The receiver does not answer. Check if it is connected to the network and if the hostname or IP address is right. The plugin starts working by itself when the receiver can be reached. To check the address, open `http://xx.xx.xx.xx/goform/formMainZone_MainZoneXmlStatusLite.xml` or `http://xx.xx.xx.xx:8080/goform/formMainZone_MainZoneXmlStatusLite.xml` in your browser.

* `Can't find "xx" in the network`
Homebridge can not find the hostname of the receiver. Check the name, or use the IP address.

* `Can't read the state of receiver xx.xx.xx.xx`
The connection with the receiver is lost, or it has a wrong manual port. The receiver is shown as off until it answers again. If your receiver switches off its network in standby, look for a setting like `Network Control` and set it to `Always On`.

* `the receiver did not change the level of the subwoofer`
The receiver got the command of the [subwoofer switch](#subwoofer), but still has the old level. Try it while something is playing. If that does not help, try another sound mode, and look in the audio menu of the receiver for a setting of the subwoofer level. This message appears once after every start.

* `xx.xx.xx.xx refused the request (403)`
The receiver does not allow control through this port. Try `8080` for HEOS models, `80` for older ones, or `telnet`.

* `No Telnet connection with receiver xx.xx.xx.xx. Command xx is not sent`
You used an accessory while the plugin was reconnecting. HomeKit shows an error, and the command is not sent later.

* `The receiver is too slow. Volume steps that are not sent: xx`
The steps waited for more than 4 seconds. They are left out, so the volume does not change long after you pressed a button. Use fewer steps for one press.

* `Can't connect to HEOS on xx.xx.xx.xx`
HEOS is on in the config, but the receiver or speaker does not answer on port 1255. Check if your receiver has HEOS. Everything else of a receiver keeps working. For a HEOS speaker, check the address and the network.

* `HEOS on xx.xx.xx.xx does not tell which player is this receiver` (or `this speaker`)
There are more HEOS devices in your network, and the plugin can not see which one is yours. It then controls none of them, so it never changes the music in another room.

* Homebridge 2 warns about characters in a name
HomeKit does not accept every character in a name, such as emoji, or a bracket at the end. The plugin cleans the names of new accessories, but leaves saved switches and volume controls as they are. Do not rename an existing switch or volume control in the config only for this, because HomeKit sees it as a new accessory then.

## Development

The plugin is written in TypeScript and follows the [Homebridge plugin template](https://github.com/homebridge/homebridge-plugin-template). The code is in `src`, the build ends up in `dist`. How it works is described, with diagrams, in the [architecture documentation](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/docs/architecture.md).

```
npm install
npm run build
npm run lint
npm test
```

`npm run watch` starts Homebridge with the config in `test/hbConfig` and restarts it after every change.

### Tests

The plugin has unit tests, integration tests, a full system test with the Home app, and a physical system test with real receivers. The [test report](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/docs/test-report.md) shows the results of all four. How to run them is described in the [README of the tests](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/test/README.md).

### Homebridge Verified

Homebridge has verified this plugin. The [overview of the rules](https://github.com/Martvvliet/homebridge-denon-heos/blob/main/docs/verified.md) shows how version 3 follows each one.

### Fake receiver

To try the plugin in the Home app without a receiver, start a fake one. It needs Python 3.9 or newer and nothing else:

```
python3 test/fake-denon/fake_denon.py
```

It acts like a complete receiver on your network, and opens its front panel in your browser. What you change in HomeKit shows on the display, and the buttons and knobs of the panel change HomeKit. You can switch between 28 models from 2005 to 2026, pull out the network cable, or set a volume limit. Add it as another receiver, with the IP address that it shows, for example in `test/hbConfig/config.json`.

<img src="https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/main/images/Fake_Receiver.png" alt="The front panel of the fake receiver">

## Thanks

Version 1 of this plugin was a fork of [homebridge-denon](https://github.com/nneubauer/homebridge-denon). Thanks to its maker [Nicolas Neubauer](https://github.com/nneubauer), who also had the idea to use switches for the inputs. Thanks to [stfnhmplr](https://github.com/stfnhmplr), as I looked a bit at their Telnet implementation of the Denon. Also thanks to Jer G, who took the time to inform me on the volume control of Denon receivers and input settings with special characters.
