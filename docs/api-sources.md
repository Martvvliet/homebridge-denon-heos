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

<!-- Sound modes -->

<!-- Sleep timer -->

<!-- Dynamic Volume -->

<!-- All Zone Stereo -->
### Same music in all zones (`allZoneStereo`)

- **Documented**: `MNZST ON` and `MNZST OFF`, since the AVR-4520 of 2012, with the same text as the answer. The question `MNZST?` is in the documents of 2015 and 2019, not in the ones of 2012 and 2013. The sound mode is then `MSALL ZONE STEREO`. The AVR-1713, AVR-3313 and AVR-S650H do not have the command. The document of 2022 was not checked for it.
- **From the owner's manual** ([SR6012](https://manuals.marantz.com/SR6012/EU/en/GFNFSYecctxnhb.php)): the other zone gets the input of the main zone, it ends when the main zone goes off, only the sound modes Stereo and Multi Ch Stereo can be chosen, and it is not possible if "HDMI Audio Out" is "TV".
- **Assumed**: `MNZST` also works through HTTP, it does nothing in standby, and the other zones follow another input of the main zone.
- **Only a real receiver can show**: if it switches on zones that are off. The plugin never does. The front panel of the fake receiver can try both.

<!-- Volume buttons -->

<!-- Subwoofer -->

<!-- Inputs in standby -->

<!-- HEOS speakers -->
