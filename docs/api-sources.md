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

<!-- Sleep timer -->

<!-- Dynamic Volume -->

<!-- All Zone Stereo -->

<!-- Volume buttons -->

<!-- Subwoofer -->

<!-- Inputs in standby -->

<!-- HEOS speakers -->
