# Tests

There are four levels. The [test report](../docs/test-report.md) shows the results of all of them.

1. Unit tests, `npm test`: each part of the plugin by itself. The rest of this page is about these.
2. [Integration tests](integration/README.md), `npm run test:integration`: the plugin in a real Homebridge, from HomeKit to a fake receiver and back.
3. The [full system test](../docs/test-report.md#3-full-system-test): a person with the Home app and fake receivers.
4. The [physical system test](../docs/test-report.md#4-physical-system-test): people with their own, real receiver. [Test your own receiver](../docs/test-your-receiver.md) tells how.

`npm run test:report` runs the first two and writes the report. After a change in `results/system.json`, `npm run test:report -- --render` is enough. An answer there looks like `"HTTP 80": { "1": { "result": "pass", "note": "optional" } }`, with `pass` or `fail`.

Results with real receivers are in `results/physical.json`. Add one for each receiver and version, and run `npm run test:report -- --render`:

```json
[
  {
    "receiver": "Denon AVR-X1400H",
    "version": "3.0.0",
    "date": "2027-01-31",
    "control": "HTTP on port 8080",
    "tester": "Name, if they want it in the report",
    "issue": "https://github.com/Martvvliet/homebridge-denon-heos/issues/1",
    "note": "Optional",
    "steps": {
      "1": { "result": "pass" },
      "7": { "result": "fail", "note": "What happened" },
      "8": { "result": "skip" }
    }
  }
]
```

A step is `pass`, `fail`, or `skip` if the receiver does not have it. A step that is left out counts as not tested yet. A test that still has to be done is only a `receiver`, a `version` and a `tester`, and shows up as pending. At the top of the report, only the last test of each receiver counts.

Run with `npm install` and `npm test` (Node.js 22.20 or newer). It takes about a minute. No receiver is needed and nothing is sent to your network.

The expected results come from Denon's documentation and from recorded answers of real receivers, not from the plugin's code. So a failing test can be a real mistake in the plugin.

## Files

- `telnet.test.js`: Telnet control of eight receivers
- `http.test.js`: HTTP control, with the port 80 (before 2016) and port 8080 (from 2016) behaviour
- `subwoofer.test.js`: the switch that turns the subwoofer down, through HTTP and Telnet
- `discovery.test.js`: choosing between HTTP and Telnet, and reading the device information
- `standby.test.js`: choosing an input while the receiver is in standby, and when the default volume is set
- `robustness.test.js`: the Homebridge Verified rules, errors never stop Homebridge and HomeKit always gets an answer
- `accessories.test.js`: saved accessories, a receiver that can't be reached, and mistakes in the config
- `settings.test.js`: receivers with a hostname, the choice between a receiver and a HEOS speaker, and changing an older config without losing HomeKit accessories
- `receiverOptions.test.js`: what the settings screen reads from a receiver
- `volumeButtons.test.js`: volume buttons, and how fast volume steps are sent
- `heosClient.test.js`: the HEOS connection, with everything it sends and receives
- `settingLines.test.js`: how a setting like the sound mode is asked and followed
<!-- Quick Select -->
- `quickSelect.test.js`: Quick Select buttons, also while the receiver is off
<!-- Sound modes -->
- `soundModes.test.js`: the sound mode buttons, with every mode of the documents, through HTTP and Telnet
<!-- Sleep timer -->
- `sleepTimer.test.js`: the slider for the sleep timer, through HTTP and Telnet. The simulated receiver ignores `SLP` in standby, what a real one does then is not documented
<!-- Dynamic Volume -->
- `dynamicVolume.test.js`: the switch for Dynamic Volume, through HTTP and Telnet
<!-- All Zone Stereo -->
- `allZoneStereo.test.js`: the switch for the same music in all zones, through HTTP and Telnet
- `heos.test.js`: HEOS in HomeKit, next to the normal control
- `heosSpeaker.test.js`: a HEOS speaker without a receiver, in HomeKit and in the config
- `helpers/`: a simulated receiver, a simulated HEOS device, and a minimal Homebridge that uses the real HomeKit library
- `fixtures/`: the data taken from the sources below
- `integration/`: the [integration test](integration/README.md)
- `system/testcase.js` and `results/system.json`: the full system test that a person does in the Home app, and its results
- `system/physical.js`, `system/guide.md` and `results/physical.json`: the steps and the page for people who test a real receiver, and their results
- `report.js`, `reporter.js`, `coverage.js` and `charts.js`: they make the test report, with its coverage and graphs
- `docker.js`: runs the integration test and the report in Docker on macOS and Windows
- `fake-denon/fake_denon.py`: a fake receiver with a front panel in the browser, to try the plugin by hand. `npm test` does not use it. Its sources and guesses are at the top of the file, `--help` shows the options.

## Sources

| Receiver | Denon document | "No sound" volume |
| --- | --- | --- |
| AVR-4806 | [protocol document](https://assets.denon.com/documentmaster/us/avr-4806_serialethernetprotocol_ver4_46_serialprotocol.pdf) | MV99 |
| AVR-4308 | [protocol document](https://assets.denon.com/documentmaster/us/avr-4308ciserialprotocol_ver510a.pdf) | MV99 |
| AVR-4311 | [protocol document](https://assets.denon.com/documentmaster/us/avr4311ci_avr4311_protocol_v7%202%200.pdf) | MV99 |
| AVR-3312 | [protocol document](https://assets.denon.com/documentmaster/us/avr3312ci_avr3312_protocol_v7%206%200%20%282%29.pdf) | MV99 |
| AVR-1713 | [protocol document](https://assets.denon.com/documentmaster/uk/avr1713_avr1613_protocol_v860.pdf) | MV00 |
| AVR-3313 | [protocol document](https://assets.denon.com/documentmaster/fr/avr3313ci_protocol_v01.pdf) | MV00 |
| AVR-4520 | [protocol document](https://assets.denon.com/documentmaster/us/avr4520ci_avr4520_protocol_v03.pdf) | MV00 |
| AVR-X2000 | [protocol document](https://assets.denon.com/documentmaster/uk/avrx2000_e400_protocol%281010%29_v03.pdf) | MV00 |

- The documents of the AVR-1713 and AVR-3313 say `SISMPLAY`. Denon corrected this to `SIMPLAY` in version 02 of the AVR-4520 document, so the tests use that.
- `input-recordings.json` holds the parts about inputs of two recordings of denonavr, with the same license.
- `http-status-recordings.json` and `AVR-X1600H-description.xml` come from the tests of [denonavr](https://github.com/ol-iver/denonavr) 1.3.3, MIT License, Copyright (c) 2016 Oliver Goetz. Only the five fields that the plugin needs are kept. The recording of the M-RC610 is left out, because extra spaces were added to it.
- The 403 answers of newer models, and the pages that do work on port 8080, are described in [denonavr issue 32](https://github.com/ol-iver/denonavr/issues/32) and [openHAB issue 16747](https://github.com/openhab/openhab-addons/issues/16747).
- The level of a subwoofer (`CVSW 38` to `62`, 50 is 0 dB, `00` is off) is in the documents of the AVR-1713 and AVR-X2000. Half steps like `495` are in recorded Telnet answers of ha_denonavr_plus, such as the one of an AVR-X4000.
- The answer to `GetChLevel` of `AppCommand.xml` has the form of recordings of an AVR-X1700H: playing, idle and in standby. They are in the [branch all-changes of a copy of denonavr](https://github.com/TheEvilCoder42/denonavr/tree/all-changes).
- [HEOS CLI Protocol Specification](https://assets.denon.com/documentmaster/us/heos_cli_protocolspecification-version_04062020.pdf)

## Limits

- Denon does not publish documents for the HTTP pages. Those tests rely on the recordings and on what other projects found.
- The recordings are of `...XmlStatus.xml`. The plugin reads the shorter `...XmlStatusLite.xml`, which is assumed to hold the same values. For the AVR-4810 it is assumed that this page is missing too.
- The documents only show whole volumes for zone 2 and 3, so the simulated receiver changes them by 1 for each step.
- Denon does not say what `PWON` does for the main zone while another zone is on. The simulated receiver then leaves the main zone off, so the plugin has to use `ZMON`.
- Denon does not say what choosing an input does in standby. The tests try three guesses: only the input changes, the receiver switches on, or nothing happens.
- HEOS devices send an `ip` field in their list of players that is not in the document. The document also does not say if HEOS switches on a receiver in standby, so neither is certain.
- No test was done with a real HEOS speaker. It is assumed that it describes itself on the network like a receiver does, with a model that starts with HEOS or Home, and that it only reports a volume that really changed.
- The commands of these tests come from documents up to the AVR-X2000. The documents of 2015, 2019 and 2022 were compared with them by reading. See [what is documented](../docs/api-sources.md).
- `AppCommand.xml`, the newer HTTP interface, is in none of Denon's documents.
- The simulated receiver takes `CVSW` through HTTP and Telnet, tells a second subwoofer as `SW2`, and can ignore a level. When a real receiver ignores it is not documented.
