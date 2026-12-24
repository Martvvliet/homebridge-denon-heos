# Changelog
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.1.0-beta.1]
### Added
<!-- Quick Select -->
- Quick Select buttons, with `quickSelect` (#64): one button for each Quick Select that you choose. If the receiver is off, it is turned on first. They are made from Denon's documents, and not tested on a real receiver yet.
<!-- Sound modes -->
- Sound mode buttons, with `soundModes`: a switch for each sound mode that you choose, like Movie, Music, Stereo or Direct. They go off again by themselves. They are not tested with a real receiver yet, and not every receiver has all modes.
<!-- Sleep timer -->
- A sleep timer, with `sleepTimer`: a slider that turns the receiver off after 1 to 100 minutes, as a fan or light bulb. 30% is 30 minutes, and off cancels it. Over HTTP it shows what was chosen last in HomeKit, and with Telnet the real timer of the receiver. It is made from Denon's documents, and not tested on a real receiver yet.
<!-- Dynamic Volume -->
- A switch for Dynamic Volume, with `dynamicVolume`. On softens loud peaks, with the strength (light, medium or heavy) that you choose in the settings. For receivers with Audyssey from 2012 on. With HTTP, the switch shows what was last chosen in HomeKit; with Telnet, it shows the real state. Not tested on a real receiver yet.
<!-- All Zone Stereo -->
- A switch for the same music in all zones (All Zone Stereo), with `allZoneStereo`. It only uses zones that are on. Through HTTP it shows what you last chose in HomeKit, through Telnet the real state. It is made from Denon's documents, and not tested on a real receiver yet.
<!-- Volume buttons, #90 -->
- Volume buttons, with `volumeButtons`: two switches that change the volume a few steps up or down, for automations with a button or remote. They are not tested with a real receiver yet.
<!-- Subwoofer, #81 -->
- A switch for the subwoofer, with `subwooferControl`. Off turns the subwoofer down to -12 dB, for example with an automation at night, and on gives it back the level it had. This is quieter, not silent. It is made from Denon's documents and recordings of other projects, and not tested on a real receiver yet.
<!-- Inputs in standby, #76 -->
- An input switch can leave the power of the receiver alone, with `keepPower`. It then only selects its input, also in standby, for HDMI pass-through. This is experimental: it is not tested on a real receiver, and your receiver may not accept it in standby.
<!-- HEOS speakers, #53 and #96 -->
- HEOS speakers without a receiver, like a HEOS 3 or Denon Home 150 (#53, #96): a switch to play and pause the music, switches for your HEOS Favorites, and the volume as a light bulb or fan. Set `"type": "heos"`, or choose the speaker in the settings screen. This follows Denon's HEOS document and is tested with a simulated speaker, but not with a real one yet.

### Changed
<!-- Volume buttons, #90 -->
- Volume steps, also the ones of the remote, are sent one at a time. If you press fast, waiting steps are added up, and up and down cancel out. Before, over HTTP, every press opened its own connection at the same moment.
<!-- Inputs in standby, #76 -->
- If you choose an input while the receiver is in standby, its default volume is no longer sent. It is still set if the receiver switches on within about 10 seconds.

## [3.0.0-beta.10]
### Fixed
- Over HTTP, the plugin now also waits one second after switching on before it sends the next command, as Denon's documents ask. Before, a switch that turns on the receiver with its input sent both at once.
- Over Telnet, a change of the HDMI audio setting of zone 2 is no longer seen as another input.
- Names of HEOS Favorites with `&`, `=` or `%` are shown right in the settings.
- The switch of a HEOS Favorite could stay on if the station took more than a second to start.

## [3.0.0-beta.9]
### Changed
- The README shows the current Home app, and its links go to the `main` branch. The plugin itself works the same as 3.0.0-beta.8.

## [3.0.0-beta.8]
### Fixed
- An input or switch that is set up as `GAME` also works with receivers from 2022 on. These call it `GAME1`, so HomeKit did not show it as selected.
- The plugin no longer searches the network when no receiver is set up, or when nothing is selected for it. Accessories of a removed receiver still disappear from HomeKit.

### Changed
- The README describes version 3, without the outdated parts.
- The license has only the name of Mart van Vliet.

## [3.0.0-beta.7]
### Fixed
- The first input of a new TV is also the first one in the Home app. Inputs that you already have keep their number, and the README tells how to change it.

## [3.0.0-beta.6]
### Fixed
- The Home app shows the inputs of a TV in the order of the settings. Before, it chose its own order.

### Added
- For developers: integration tests with a real Homebridge, a full system test for the Home app, and a test report with coverage and graphs.

## [3.0.0-beta.5]
### Fixed
- The settings screen stayed empty with the error `undefined is not an object (evaluating 'element.nodeName.toLowerCase')` in browsers with an extension that watches changes of a page.

## [3.0.0-beta.4]
### Added
- The settings screen finds the receivers on your network, and reads the model, zones, inputs with their names and HEOS Favorites from the one you choose.
- Inputs are now tick boxes, and other choices are dropdowns and a slider. Options that your receiver does not have are hidden.
- Adding or removing an input of a TV does not change the scenes in HomeKit anymore, as every input has its own `identifier`.

## [3.0.0-beta.3]
### Added
- A new settings screen. Add a receiver once and tick what you want to see in HomeKit, instead of repeating the IP address for every accessory.
- A receiver can have a hostname instead of an IP address. HomeKit keeps the accessories if you change the address of a receiver.
- The model of a receiver with a hostname is found too.
- For developers: a fake receiver with a front panel, to try the plugin without a real one. It is not part of the npm package.

### Changed
- In the config, accessories now belong to a receiver in `receivers`. Older configs keep working, and the settings screen changes them when you press Save. Version 3.0.0-beta.2 and older can not read the new form.

## [3.0.0-beta.2]
Existing configs and accessories keep working. The major version changed because older versions of Node.js and Homebridge are not supported anymore.

### Added
- HEOS, optional with `heos`: volume and music changes show up right away, and the remote controls HEOS music.
- HEOS switches, with `heosControl`: play and pause the music, or start a station from the HEOS Favorites.
- Names of televisions and inputs that you change in the Home app are kept after a restart.
- An option for an automatic port, and for extended debug logging, in the settings screen.
- Architecture documentation.

### Changed
- Support for Homebridge 2. Homebridge 1.8.5 or newer is required.
- Node.js 22.12 or newer, 24 or 26 is required. Node.js 20 and older are no longer supported.
- Replaced the deprecated `request` package with Node's own http module. A receiver that does not answer now gives an error.
- Updated `node-ssdp`.
- The plugin version reported in HomeKit now follows package.json.
- The plugin is rewritten in TypeScript, based on the current Homebridge plugin template. Existing configs and accessories keep working.
- `xml2js` is not needed anymore.
- A receiver that does not answer three times is shown as off.
- An input that is not in your list is not shown as the first input anymore.
- An unreadable `volumeLimit` becomes 60 instead of no limit, and 0 is a real limit.
- New accessories get a name without the characters that HomeKit does not accept.
- The settings screen accepts short names and shows `switchInfoMenu` as off by default, like the plugin works.

### Fixed
- Fixed crashes when setting the default volume failed or when no default volume was configured.
- Fixed reversed mute state of the volume controls.
- A 403 reply of the receiver is now reported to HomeKit instead of leaving the request open.
- A status reply without an input no longer crashes the plugin.
- Telnet: plugin works again on a fresh install. The telnet-client dependency is replaced by Node's own network module.
- Telnet: reconnect after a lost connection, also when the receiver lost its power or network.
- Telnet: zone 3 is not reported as zone 2 anymore.
- Telnet: half volume steps (50.5) are not read as 505 anymore.
- Telnet: inputs with a slash (SAT/CBL) can be selected.
- Volume never goes above 98, the maximum of a receiver. 99 meant no sound on older receivers.
- The minimum volume of a receiver is shown as 0.
- Next, previous, fast forward and rewind send the codes from Denon's documents.
- HTTP: volume is updated if the volume display of the receiver is set to Relative.
- HTTP: volume of zone 3 is updated.
- HTTP: Internet Radio is recognised as input IRADIO.
- HTTP: a web server without the status page is not used anymore, the plugin uses Telnet then.
- Telnet: the main zone is shown as off if only another zone is on, and can be switched on then.
- Telnet: zones without volume control are updated (AVR-1713 and AVR-1613).
- Telnet: switching off the main zone leaves the other zones on.
- Telnet: HomeKit gets an error if a command can not be sent, for example while reconnecting.
- Telnet: the settings button and the default input work.
- The default input is chosen in the background, HomeKit does not wait 8 seconds for it anymore.
- A network device that announces itself without a location no longer crashes the plugin.
- Saved switches and volume controls are not removed anymore if the receiver does not answer when Homebridge starts.
- A receiver that is off or unplugged when Homebridge starts is found later. It was controlled through Telnet until the next restart.
- Accessories appear if Homebridge needs more than 3 seconds to start.
- HTTP: zone 3 is updated if zone 2 is not used.
- Switching off a switch does not select its input or set its default volume anymore.
- The default input is not selected anymore if the receiver is switched off again within 8 seconds.
- A zone that the receiver does not have does not disturb the other zones.
- A `pollAllInput` switch without an input works.
- Volume and mute changes are sent to the television accessory right away.
- Two volume controls with the same name on different receivers can be used together.
- An error of the receiver is reported to HomeKit within its time limit, and a lost receiver is logged once instead of at every poll.
- The demo images are not part of the npm package anymore.

## [Released]
## [2.9.7] - 2020-11-05
### Fixed
- Removed some debug logs

## [2.9.6] - 2020-10-28
### Fixed
- Fixed bug for homebridge 1.3
- Improved debug messages

## [2.9.3] - 2020-10-28
### Fixed
- Made config.schema more clear

## [2.9.2] - 2020-10-28
### Fixed
- Improved handling of having (and not having) multiple zones

## [2.9.1] - 2020-10-28
### Fixed
- Possible fix for handling cached accessories

## [2.9.0] - 2020-10-11
### Added
- Can set volume control now to a speaker type (not supported in native home app yet)
- New way to set the volume control type

### Fixed
- Fixed support for Zone 3

## [2.8.5] - 2020-06-24
### Added
- Support for receiver type in the Home app

## [2.8.3] - 2020-05-22
### Fixed
- Fixed second zone with same name UUID
- Fixed config volumeAsFan GUI X

## [2.8.1] - 2020-05-21
### Fixed
- Fixed wrong debug info

## [2.8.0] - 2020-05-21
### Added
- Support for volume control as fan instead of a lightbulb

### Fixed
- Improved handling of cached accessories

## [2.7.1] - 2020-05-18
### Added
- Support for a default input select TV client

## [2.6.2] - 2020-05-08
### Fixed
- Fixed setting input with switches and log update

## [2.6.0] - 2020-05-05
### Added
- Support for a second and third zone

## [2.5.4] - 2020-04-30
### Fixed
- Hotfix for crashing at startup

## [2.5.3] - 2020-04-30
### Fixed
- Fixed default values in config.schema

## [2.5.2] - 2020-04-27
### Fixed
- Fixed dependencies for validation process

## [2.5.1] - 2020-04-27
### Fixed
- Fixed starting wihout config setup

## [2.5.0] - 2020-04-27
### Added
- Support for Homebridge Config UI X

### Fixed
- Better exception handling

## [2.4.1] - 2020-04-26
### Fixed
- Fix for crash when running without config file.
- Fixed typo in plugin name. Might need some cache cleanup in homebridge folder.

## [2.4.0] - 2020-03-28
### Added
- Support for default volume levels on inputs.

## [2.3.6] - 2020-02-22
### Fixed
- Fix for support receiver without Relative/Absolute volume display support

## [2.3.5] - 2020-02-21
### Fixed
- Fix for setting volumes below 10
- Fix for force update input switches

## [2.3.4] - 2020-02-18
### Fixed
- Fix for not not functioning polling when setting port manually

## [2.3.2] - 2020-02-16
### Added
- Debug output of polled settings. Useful for testing input names

## [2.3.1] - 2020-02-16
### Fixed
- Fix for older Node versions

## [2.3.0] - 2020-02-16
### Added
- Support for Telnet communication in case of newer Denon receivers. 

### Changed
- Changed port and protocol detection for better auto discovery functionality.

## [2.2.1] - 2020-02-04
### Added
- Option to use debug log through config

## [2.2.0] - 2020-02-03
### Added
- Added the possibility to add a lightbulb which stands for the volume level of the receiver.

### Fixed
- Fix with cached accessories of changed config.json

## [2.1.1] - 2020-02-01
### Fixed
- Fix for appearing devices in Home app.

## [2.1.0] - 2020-01-30
### Added
- When changing the state of a switch, the new state is pushed to your other switches and tv accessories of the same receiver. This means a faster state update if you switch input with switches. 

### Changed
- A more sophisticated version of the polling method is implemented. Now only one polling loop is running for every receiver you configured. 

### Fixed
- Fixes of previous versions.

## [2.0.8] - 2020-01-27
### Fixed
- Fix for DDos the receiver if you have several switches of the same receiver. 
- Overall crash fixes.

## [2.0.7] - 2019-01-26
### Fixed
- Fix in auto-discovery of port settings. 
- Improved stability manual setting of port. 
- Fixed bug that the settings of the legacy switches were resetted after resetting homebridge.

## [2.0.6] - 2020-01-19
### Fixed
- Fix for wrong use of inputName

## [2.0.5] - 2020-01-19
### Changed
- Removed some error messages.

## [2.0.4] - 2020-01-19
### Fixed
- Fix for auto detect port if not supported by receiver.

## [2.0.3] - 2020-01-19
### Fixed
- Fix for not recognising input if input has special characters.

## [2.0.2] - 2020-01-19
### Fixed
- Fix for wrongfully selecting upper input when changing Volume or using automations. 

## [2.0.1] - 2020-01-19
### Added
- Correct API port for older receivers. 
- Auto detect and manual support. 
- Extract info from AVR and add it to the homebridge device information. 

## [2.0.0] - 2020-01-10
### Added
- Initial release with support for TV accessories and multiple switches in one platform.

## [1.0.0] - 2019-01-16
### Added
- Added function to poll even if wrong input is selected. 
