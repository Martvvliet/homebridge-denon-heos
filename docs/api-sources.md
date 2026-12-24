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

### Sleep timer (`sleepTimer`)

- **Documented**: `SLP001` to `SLP120`, always with three digits, `SLPOFF`, the question `SLP?`, and the same with `Z2` and `Z3`. It is in the documents of the AVR-4311 (2010) and later ones up to 2019, but not in those of the AVR-4806 and AVR-4308. The AVR-3312 has it for the main zone only, and in 2019 zone 2 has it on some models.
- **Not checked**: the document of 2022.
- **Assumed**: `SLP` also works through HTTP. The answer to `SLP?` is the time that is left, rounded up. A zone in standby ignores the command.
- **Only a real receiver can show**: if those are right, and which messages it sends when the time is over.

<!-- Dynamic Volume -->

<!-- All Zone Stereo -->

<!-- Volume buttons -->

<!-- Subwoofer -->

<!-- Inputs in standby -->

<!-- HEOS speakers -->
