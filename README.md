# homebridge-denon-heos

[![NPM version](https://badge.fury.io/js/homebridge-denon-heos.svg)](https://npmjs.org/package/homebridge-denon-heos)
![License](https://img.shields.io/badge/license-MIT-lightgrey.svg)
[![Downloads](https://img.shields.io/npm/dm/homebridge-denon-heos.svg)](https://npmjs.org/package/homebridge-denon-heos)

## A Plugin for Homebridge to control a Denon AVR

This is a [Homebridge](https://homebridge.io) plugin to control all types of [Denon AVRs](https://www.denon-hifi.nl/nl/product/homecinema/avreceiver) and possibly Marantz AVRs (some are tested with positive results). The plugin uses the HTTP commands as default. As newer Denon receiver doesn't support HTTP commands anymore, Telnet control is also possible. Since I found these less stable than the HTTP commands, I still prefer the HTTP commands. This git has been forked from [nneubauer/homebridge-denon](https://github.com/nneubauer/homebridge-denon) which was the basis for version 1 of this plugin.

Note: I'm not a javascript coder at all, so be easy on code feedback ;), though please if you have feedback or ideas, let me know.


## Install

Requires Homebridge 1.8.5 or newer (Homebridge 2 is supported) and Node.js 22.12 or newer, 24 or 26.

The plugin registers as [homebridge-denon-heos](https://www.npmjs.com/package/homebridge-denon-heos). I found that the original [homebridge-denon](https://www.npmjs.com/package/homebridge-denon) and all other plugins I tested were not working with newer Denon AVR generations (mine is X1400) or used the unstable telnet commands. I'm asking you to post an issue if you have problems or an idea about this plugin. You can install the package with the following command:

```
(sudo) npm install -g homebridge-denon-heos
```

For a specific version number use (change the number after the `@` to the desired version):
```
(sudo) npm install -g homebridge-denon-heos@2.9.7
```
A beta version, if there is one, can be installed with `homebridge-denon-heos@beta`. The changes of each version are in the [changelog](https://github.com/Martvvliet/homebridge-denon-heos/blob/master/Changelog.md).

## Idea

Since there is no HomeKit AVR accessory type, [nneubauers](https://github.com/nneubauer) idea was to create a bunch of switches. Each switch signifies an input source which I forked to a version I use now for over a year without any problems. Now with the TV accessories in Homekit, I wanted to make it possible to control my receiver with a TV accessory block and the control widget.


### TV Accessories
Since version 2.0, this plugin is extended with support for TV accessories. This means that you can add your receiver as a TV to your Homekit. This enables the possibility to change the input and the power state in one Homekit block. It also makes it possible to use the remote widget (or how it's called) to control the receiver and change the volume. This tv service is added to the plugin, so you can still use the switches if you want. An important note is that if you use the tv service, you have to add them manually to your Home app, after registering Homebridge. This way it is possible to have more than one accessory which has remote widget support.

You can add multiple receivers by adding more than one receiver in the settings. Every receiver must be registered manually ones after registering Homebridge. You can choose your input settings yourself. I added a list with all possible input settings I know of in `InputsSample.json`. You can add them all, but I only added the once I use, so the list stays short. It is also possible to change the name of the input to one with a personal touch ;). You can do that in the config or in the Home app. A name from the Home app is kept, until you change that name in the config.

A TV accessory has support for an info and a settings button. Normally the settings button is accessible in the Home app and the info button is accessible through the remote widget. As I don't use the info button but do use the settings button, I made it possible to switch the functionality of these buttons. This way you can have the settings menu under the `I` button in the remote widget. The volume control works in steps of 0.5. Holding the button also gives one step, because HomeKit does not tell the plugin about it.


### Switches
The standard switches, which are available for all different input types, are 'on' if the receiver is turned on and when the input is set to the specific switch. This allows you to create one switch for each input source and switch between input sources when the AVR is powered by just tapping the switch for that source. There is a polling loop embedded which checks every couple of seconds what input source is currently selected and will update the switches accordingly. It will push the new state of the TV to other all other accessories, so these should be updated immediately

I add the option to make a general switch that polls for the state no matter the selected input. With this option, it is possible to have one main switch to turn on and off the receiver. You can still choose the default input when turning on the receiver with this switch. This functionality is configurable in the config with: `pollAllInput`.

### Volume control
With volume control, you can set the volume level of your receiver. It adds a lightbulb which stands for the absolute volume level of your receiver. The volume limit is used as security. If you accidentally say to Siri: `Set receiver volume to 100`, your eardrums will at least survive. 

### Demo images
<img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_TV2.gif> <img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_Switches.gif>

Both: Two times the same receiver as tv. Four separate switches added which also control a predefined input. The volume is set through a default volume level of each input.
Left: By switching the input of the TV accessory, the input of the receiver is changed. This is directly updated in the other accessories.
Right: The seperate switches stand for an input. Setting these switches will change the input of the receiver. One switch is a general power switch. Turning off a switch will turn off the receiver

<img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_Volume.gif> <img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_Mute.gif>

Both: Two times the same receiver as tv. Four separate switches added which also control a predefined input. The volume is set through a default volume level of each input.
Left: Changing the volume bulb will change the volume of the receiver. If you set a volume level higher than the maximum level, it will set the maximum volume level of that volume bulb.
Right: When pressing a volume bulb, the volume of the receiver will be muted.

<img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_Inputs.png> <img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_Remote.png>

Left: The receiver added as tv. This enables the possibility to control the input and the power state in one tv block.
Right: When the receiver is added as tv, the receiver can be controlled with the remote. The volume buttons can be used to control the volumes. The info button can be configured as info menu and settings menu.

<img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_Switches.png> <img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Sample_Switches_2.png>

Left: A sample dedicated switch is added. This switch can be used to turn on the receiver and set it to the correct input.
Right: When settings the second dedicated switch, the input switches to Apple TV. The other switches are updated, and thus, turned off.



## Config

The easiest way is the settings screen of the plugin in the Homebridge UI. Choose your receiver from the ones on your network, or type its hostname or IP address, and tick what you want to see in HomeKit.

The screen reads the inputs with their names, the zones and the HEOS Favorites from the receiver, so it has to be connected to the network. If it does not answer, or is too old to tell its inputs, you choose from a standard list. In Docker the receivers are often not found by themselves, but typing the address works.

<img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Settings.png>

A hostname, like `denon-avr-x1400h.local`, keeps working if your router gives the receiver another IP address. If Homebridge runs in Docker, names that end with `.local` often do not work. Use the name from your router or the IP address then.

If you write the JSON config yourself, it looks like this. See sample-config.json for a complete example.

```json
{
    "platforms": [{
        "platform": "DenonAVR",
        "pollInterval": 3,
        "receivers": [{
            "name": "Living Room",
            "host": "denon-avr-x1400h.local",
            "devices": [{
                "name": "Denon Receiver",
                "defaultInputID": "MPLAY",
                "inputs": [
                    { "inputID": "MPLAY", "name": "Apple TV", "defaultVolume": 32 },
                    { "inputID": "GAME", "name": "iMac" }
                ]
            }],
            "volumeControl": [{ "name": "Receiver Volume", "volumeLimit": 60 }],
            "switches": [
                { "name": "Receiver Power", "pollAllInput": true },
                { "name": "AVR on iMac", "inputID": "GAME", "defaultVolume": 35 },
                { "name": "AVR Zone 2", "inputID": "TUNER", "zone": 2 }
            ]
        }]
    }]
}
```

The `"pollInterval"` is optional. It is the time between two updates in seconds, 3 by default.

### Receivers
* `"host"`: the hostname or IP address.
* `"port"`: optional, `"auto"` by default. If the plugin does not work, try `8080` for newer receivers, `80` for older ones and `"telnet"` for brand spanking new ones. The one that is used is visible in the Homebridge log.
* `"heos"`: see [HEOS](#heos).
* `"id"`: the first address of the receiver. It is part of the id of the accessories in HomeKit, so they keep their rooms and automations if `"host"` changes. The settings screen fills it in. If you change `"host"` in the JSON config yourself and there is no `"id"` yet, add it with the old address.

What a receiver shows in HomeKit is in the lists `"devices"`, `"volumeControl"`, `"switches"` and `"heosControl"`. Leave out what you do not want. Set `"zone"` to 2 or 3 for another zone. The available inputs for those zones are different than for zone 1.

### TV Accessories
TV accessories are in `"devices"`. The `"switchInfoMenu"` can be set to true if you want to switch the settings and info button functionality. Default is false. The Home app shows the inputs in the order of the JSON. Scenes in HomeKit remember an input by its number, the `"identifier"`. The settings screen gives every input a fixed one. Without it, the number is the position in the list, starting from 0, so then do not change the order. The Home app shows the input with number 0 as the last one. To change that, give that input an `"identifier"` that no other input has, and select the input again in your scenes. Check the `InputsSample.json` for the correct inputs ID's. When the `"defaultInputID"` is set, it will automatically select that input when starting up the receiver. After that input is set, the default volume wil be triggered too. You can set `"defaultVolume"` if you want the plugin to set a volume when changing to that input.

### Switches
Set `"pollAllInput"` to true if you want a main switch to turn off the receiver no matter the selected input. Default is false. You can set `"defaultVolume"` if you want the plugin to set a volume when changing to that input.

### Volume control
The `"volumeLimit"` is the maximum volume you can set with this control. `"controlType"` can be used to change the volume control from a `"bulb"` to a `"fan"` or a `"speaker"`. This can be handy if you don't want to mute your receiver when you say to Siri "Turn on all lights". The speaker type is not yet supported in the Home app, but it is supported in 3rd party home applications like Home+.

### HEOS
Receivers with HEOS can use it next to the normal control. This is optional and off by default. Set `"heos"` to true to use it:
* Changes of the volume, mute and music show up in HomeKit right away instead of at the next poll.
* Play/pause, next and previous on the remote control HEOS music while the input is `NET`. On other inputs, and without HEOS connection, the receiver gets its normal commands.

With `"heosControl"` you can add switches for HEOS music, also without `"heos"`. A switch without `"favorite"` plays and pauses the music. A switch with `"favorite"` starts that station from your HEOS Favorites (1 is the first one) and goes off again after a second, like a button. Playing favorites only works if you are signed in to your HEOS account in the HEOS app.
```json
"receivers": [{
    "name": "Living Room",
    "host": "denon-avr-x1400h.local",
    "heos": true,
    "heosControl": [
        { "name": "HEOS Music" },
        { "name": "Radio", "favorite": 1 }
    ]
}]
```

### Configs from before version 3
In older configs, `"devices"`, `"switches"` and `"volumeControl"` are not in a receiver, and every accessory has its own `"ip"`. These configs keep working. If you open the settings screen and press Save, they are changed into the new form. HomeKit keeps all accessories, with their rooms and automations. An older version of the plugin can not read the new form, so make a backup of your config if you may want to go back.

### Choosing the correct inputIDs
If you are not sure what the name of the inputID is that you are using, you can use the following links to check what the current source inputID is. You need to change the IP address to your receivers IP and then paste it in your browser. `http://192.168.1.45:8080/goform/formMainZone_MainZoneXmlStatusLite.xml` or `http://192.168.1.45:80/goform/formMainZone_MainZoneXmlStatusLite.xml` in case of older AVR's. The result will look like the following:
```xml
<item>
  <Power>
    <value>ON</value>
  </Power>
  <InputFuncSelect>
    <value>SAT/CBL</value>
  </InputFuncSelect>
  <VolumeDisplay>
    <value>Absolute</value>
  </VolumeDisplay>
  <MasterVolume>
    <value>-50.0</value>
  </MasterVolume>
  <Mute>
    <value>off</value>
  </Mute>
</item>
```
You can see that it is currently on `SAT/CBL`. This means that you need as input (`"name"` is something you can change to something personal): 

```json
{
    "inputID": "SAT/CBL",
    "name": "Satellite/Cable"
}
```
For the second and the third zone, you can use the following link: `http://192.168.1.45:8080/goform/formZone2_Zone2XmlStatusLite.xml` or `http://192.168.1.45:80/goform/formZone2_Zone2XmlStatusLite.xml`. Change zone2 to zone3 if you want to search for the inputs of zone 3.

## FAQ
**The remote in Control Center does not find my receiver. What can I do?**
If you have more than one home in the Home app, your iPhone can think that you are in another one. Open the Home app, tap the three dots at the top, and choose the home with your receiver. If the Home Settings have an option to switch homes automatically, turn it off. Then open the remote again, and choose the receiver at the top.

**The Home app does not show it when I change something on the receiver. Why?**
Close the Home app completely and open it again. In our test, the iPhone sometimes closed its connection with the switches and volume controls while the Home app was open, and then it does not get changes until it connects again. This was in a home without a home hub (an Apple TV or HomePod). The plugin itself reads the receiver every few seconds.

**Can I hold the volume button in the remote?**
No. HomeKit tells the plugin about a long press in the same way as a short one, so both give one step. Use a volume control accessory for bigger changes.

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

* `xx.xx.xx.xx refused the request (403)`
The receiver does not allow control through this port. Try `8080` for HEOS models, `80` for older ones, or `telnet`.

* `No Telnet connection with receiver xx.xx.xx.xx. Command xx is not sent`
You used an accessory while the plugin was reconnecting. HomeKit shows an error, and the command is not sent later.

* `Can't connect to HEOS on xx.xx.xx.xx`
HEOS is on in the config, but the receiver does not answer on port 1255. Check if your receiver has HEOS. Everything else keeps working.

* `HEOS on xx.xx.xx.xx does not tell which player is this receiver`
There are more HEOS devices in your network, and the plugin can not see which one is your receiver. It then controls none of them, so it never changes the music in another room.

* Homebridge 2 warns about characters in a name
HomeKit does not accept every character in a name, such as emoji, or a bracket at the end. The plugin cleans the names of new accessories, but leaves saved switches and volume controls as they are. Do not rename an existing switch or volume control in the config only for this, because HomeKit sees it as a new accessory then.

## Development

The plugin is written in TypeScript and follows the [Homebridge plugin template](https://github.com/homebridge/homebridge-plugin-template). The code is in `src`, the build ends up in `dist`. How it works is described, with diagrams, in the [architecture documentation](https://github.com/Martvvliet/homebridge-denon-heos/blob/master/docs/architecture.md).

```
npm install
npm run build
npm run lint
npm test
```

`npm run watch` starts Homebridge with the config in `test/hbConfig` and restarts it after every change. The tests use a simulated receiver, see [test/README.md](test/README.md).

### Tests

The plugin has unit tests, integration tests and a full system test with the Home app. The [test report](https://github.com/Martvvliet/homebridge-denon-heos/blob/master/docs/test-report.md) shows the results of all three. How to run them is described in `test/README.md`.

### Fake receiver

To try the plugin in the Home app without a receiver, start a fake one. It needs Python 3.9 or newer and nothing else:

```
python3 test/fake-denon/fake_denon.py
```

It acts like a complete receiver on your network, and opens its front panel in your browser. What you change in HomeKit shows on the display, and the buttons and knobs of the panel change HomeKit. You can switch between 28 models from 2005 to 2026, pull out the network cable, or set a volume limit. Add it as another receiver, with the IP address that it shows, for example in `test/hbConfig/config.json`.

<img src=https://raw.githubusercontent.com/Martvvliet/homebridge-denon-heos/master/images/Fake_Receiver.png>

## Further Reading and Thanks

Thanks to [nneubauers](https://github.com/nneubauer) for making a stable version that worked with newer Denon models like my AVR x1400. Thanks to [stfnhmplr](https://github.com/stfnhmplr), as I looked a bit to his Telnet implementation of the Denon. Also thanks to Jer G who took the time to inform me on the volume control of Denon receivers and input settings with special characters.

## Future work

* Improve volume control for the remote widget.
* Add option for auto-discovery IP address.
* ~~Add support for multi-zone.~~
* ~~Add default volume levels for specific inputs.~~
* ~~Add default inputID.~~
* ~~Improve updating state of the multiple switches when changing one.~~
* ~~Improve polling code for more efficiency.~~
* ~~Add volume control with a Light Bulb for Siri volume control.~~
* ~~Add support for Telnet communication.~~
* ~~Auto discovery of communication method.~~
