# What is documented, and what is assumed

The plugin and its fake receivers are made from Denon's own documents where these exist. This page tells for every part what is documented, what comes from another source, and what only a real receiver can show.

## Documents

- **Protocol**: the commands of the receiver, from [2015](<http://assets.denon.com/DocumentMaster/DE/Steuerungsprotokoll_IP_RS232C_AVR-X1200W_AVR-X2200W_AVR-X3200W_AVR-X4200W.pdf>) (AVR-X1200W to X4200W), [2019](https://github.com/grzegorz914/homebridge-denon-tv/blob/main/doc/Denon%20Control%20Protocol.xlsx) (AVR-X1600H to X3600H) and from [2022](https://allonis.com/media/kunena/attachments/814/DenonFY23-CY2022_AVR_PROTOCOL_V0221.pdf). The last two are Denon's documents, in the repository and on the website of somebody else. The older ones are in [test/README.md](../test/README.md#sources).
- **HEOS**: the [HEOS CLI Protocol Specification 1.14](https://assets.denon.com/documentmaster/us/heos_cli_protocolspecification-version_04062020.pdf).

Denon has no public document for control through HTTP. The pages, such as `formiPhoneAppDirect.xml` and `AppCommand.xml`, are known from recordings of real receivers in [denonavr](https://github.com/ol-iver/denonavr). The commands that go through `formiPhoneAppDirect.xml` are the documented ones.

## The fake receivers

They were compared with these documents by reading, not by Denon or with a real receiver.

- **As documented**: the commands and answers for power, inputs, volume, mute, zones, sound mode and the menu, for the models that have a document, and the HEOS commands, answers, events and error codes that the plugin uses.
- **Not in the documents**: the size of a volume step, the line `MVMAX` after the volume, which other events follow a power command, the field `ip` of a HEOS player, everything over HTTP, and most of what happens in standby. The top of `test/fake-denon/fake_denon.py` has the full list.
- **Not simulated**: documented commands that the plugin does not send. They are logged as unknown.
- The other models after 2015, also the AVR-X1400H, have no public document of their own. They follow the documents of 2015, 2019 and 2022, recordings and manuals. The player keys (`NS94` and others) are in the document of 2015 and not in the one of 2019, so it is not certain that models of 2016 to 2018 have them.

## Features of version 3.1

<!-- Quick Select -->

### Quick Select (`quickSelect`)

- **Documented**: `MSQUICK1` to `MSQUICK5`, `Z2QUICK1` and `Z3QUICK1` for the zones, with the same text as the answer. This is in the documents from 2010 on, also in those of 2015, 2019 and 2022. The AVR-4308 of 2008 has three, only for the main zone, and the AVR-4806 of 2005 has none. For zone 2, some models need "Amp Assign" set to "Zone2". `MSQUICK0` tells that no Quick Select is active anymore. The plugin does not use the documented command that saves one (`MSQUICK1 MEMORY`).
- **From another project**: `MSSMART1` for Marantz, from [denonavr](https://github.com/ol-iver/denonavr).
- **Assumed**: `Z2SMART1` for the zones of a Marantz, and that the commands also work through HTTP. After switching on, 8 seconds are enough. Denon's documents ask for 1 second, or 4 for the AVR-4308.
- **Not documented**: what a Quick Select does in standby. The plugin switches the zone on first, and the fake receiver ignores a Quick Select in standby.
- **Only a real receiver can show**: which settings it loads, how fast it does so just after starting, and what happens with a fifth one on a receiver with four buttons.

<!-- Sound modes -->

### Sound mode buttons (`soundModes`)

- **Documented**: `MS` with the name of the mode, such as `MSMOVIE` or `MSPURE DIRECT`, and which modes a model has. `test/fixtures/sound-modes.json` has them for 19 models, with their document. A receiver first answers with the mode it was in, and then with the new one. After `MSMOVIE`, `MSMUSIC` and `MSGAME` it reports the format of the sound, such as `MSDOLBY AUDIO-DSUR`.
- **Not clear in the document of 2022**: Pure Direct is marked for all five models, with the note that only the North American ones have it.
- **Assumed**: the commands also work through HTTP. Models without their own document, also the AVR-X1400H, have the modes of the models around them. Which format a mode gives for which sound is assumed too, but the plugin does not use it.
- **Not documented**: what a receiver does with a mode that it does not have, or with one in standby. The plugin sends nothing while the main zone is off.
- **Only a real receiver can show**: which modes yours has.

<!-- Sleep timer -->

### Sleep timer (`sleepTimer`)

- **Documented**: `SLP001` to `SLP120`, always with three digits, `SLPOFF`, the question `SLP?`, and the same with `Z2` and `Z3`. It is in the documents of the AVR-4311 (2010) and later ones up to 2019, but not in those of the AVR-4806 and AVR-4308. The AVR-3312 has it for the main zone only, and in 2019 zone 2 has it on some models.
- **Not checked**: the document of 2022.
- **Assumed**: `SLP` also works through HTTP. The answer to `SLP?` is the time that is left, rounded up. A zone in standby ignores the command.
- **Only a real receiver can show**: if those are right, and which messages it sends when the time is over.

<!-- Dynamic Volume -->

### Dynamic Volume switch (`dynamicVolume`)

- **Documented**: `PSDYNVOL LIT`, `MED`, `HEV` and `OFF`, and the question `PSDYNVOL ?`. They are in the documents of the AVR-1713, AVR-3313, AVR-4520 and AVR-X2000, and in the ones of 2015, 2019 (not for the DRA-800H) and 2022. The documents of the AVR-4311 and AVR-3312 (2010 and 2011) have `DAY`, `EVE` and `NGT`, and no way to switch it off. The older ones do not have it. An [owner's manual](https://manuals.denon.com/avrs740h/na/en/GFNFSYphwaueoj.php) says that every input has its own setting, and that it can't be changed in the sound mode Direct.
- **Assumed**: `PSDYNVOL` also works through HTTP. The AVR-4810 of 2009 has no document here, so its fake does not have Dynamic Volume. The fake receivers ignore a command in Direct and Pure Direct without an answer, accept it in standby, and do not tell the setting of another input by themselves. `DAY`, `EVE` and `NGT` start as `OFF`.
- **Only a real receiver can show**: if it accepts the command through HTTP, and what it does while Direct is on.

<!-- All Zone Stereo -->
### Same music in all zones (`allZoneStereo`)

- **Documented**: `MNZST ON` and `MNZST OFF`, since the AVR-4520 of 2012, with the same text as the answer. The question `MNZST?` is in the documents of 2015 and 2019, not in the ones of 2012 and 2013. The sound mode is then `MSALL ZONE STEREO`. The AVR-1713, AVR-3313 and AVR-S650H do not have the command. The document of 2022 was not checked for it.
- **From the owner's manual** ([SR6012](https://manuals.marantz.com/SR6012/EU/en/GFNFSYecctxnhb.php)): the other zone gets the input of the main zone, it ends when the main zone goes off, only the sound modes Stereo and Multi Ch Stereo can be chosen, and it is not possible if "HDMI Audio Out" is "TV".
- **Assumed**: `MNZST` also works through HTTP, it does nothing in standby, and the other zones follow another input of the main zone.
- **Only a real receiver can show**: if it switches on zones that are off. The plugin never does. The front panel of the fake receiver can try both.

<!-- Volume buttons -->

### Volume buttons (`volumeButtons`)

- **Documented**: `MVUP` and `MVDOWN`, `Z2UP` and `Z2DOWN` (and `Z3`), with the new volume as the answer. At least 50 ms between two commands, and 1 second after `PWON`.
- **Assumed**: a step is 0.5 in the main zone and 1 in the others.
- **Only a real receiver can show**: if the HTTP page keeps up with fast steps.

<!-- Subwoofer -->

### Subwoofer switch (`subwooferControl`)

- **Documented**: `CVSW 38` to `CVSW 62` for -12 to +12 dB, with a third digit for half steps, `CVSW 00` for off, the question `CV?` that ends with `CVEND`, and `CVSW2` for receivers with a second subwoofer. The levels can change with the input and the sound mode, and Telnet then tells the new ones. All of it is in the documents of 2015 and 2019 too.
- **From recordings**: reading the level through HTTP, with `GetChLevel` of `AppCommand.xml`. Only an AVR-X1700H was recorded.
- **Assumed**: `CVSW` also works through HTTP. There is one report of this, for an AVR-X1500H.
- **Only a real receiver can show**: if it takes a level while nothing is playing.

<!-- Inputs in standby -->

### Inputs in standby (`keepPower`)

- **Documented**: the command to choose an input, such as `SIBD`, and that a receiver answers in standby if its network control is "Always On".
- **Not documented**: what choosing an input does in standby. The tests try three guesses: only the input changes, the receiver switches on, or nothing happens.
- **Only a real receiver can show**: which of the three it is, and if HDMI pass-through then follows the new input.

<!-- HEOS speakers -->

### HEOS speakers without a receiver (`"type": "heos"`)

- **Documented**, with the paragraph of the HEOS document: finding the players (4.2.1), play state (4.2.3 and 4.2.4), volume from 0 to 100 (4.2.6 and 4.2.7), mute (4.2.10 and 4.2.11), HEOS Favorites (4.4.8), the events for state and volume (5.4 and 5.9), the error codes (6.2), and the order at the start (2.1.1).
- **From recordings**: the address of a player, in the field `ip`. Without it, the plugin uses the serial number or model.
- **Assumed**: a speaker with a fixed volume refuses the volume commands with error 15, and it describes itself on the network like a receiver does.
- **Only a real speaker can show**: how stereo pairs and groups behave.
