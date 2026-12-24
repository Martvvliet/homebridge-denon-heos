# Test report

Made by `npm run test:report`, so do not change this file by hand.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/test-overview-dark.svg">
  <img alt="Passed tests of each level, and the coverage. The numbers are in the table below." src="images/test-overview-light.svg" width="880">
</picture>

| Level | Done by | Version | Date | Tests passed | Result |
| --- | --- | --- | --- | --- | --- |
| [1. Unit tests](#1-unit-tests) | computer | 3.0.0-beta.10 | 2026-12-24 | 455 of 455 | ✅ Passed |
| [2. Integration tests](#2-integration-tests) | computer | 3.0.0-beta.10 | 2026-12-24 | 222 of 222 | ✅ Passed |
| [3. Full system test](#3-full-system-test) | person | 3.0.0-beta.6 | 2026-12-23 | 62 of 62 | ✅ Passed |
| [4. Physical system test](#4-physical-system-test) | person | – | – | – | ⏳ Still to be done |

**Levels 1 to 3 only use fake receivers.** The physical system test, with a real receiver, is still to be done. [See the receivers, and how to help](#4-physical-system-test).

## Test coverage

**What it shows:** which part of the plugin's code runs during the tests. It does not say that the code is right, that is what the tests are for. The settings screen in `homebridge-ui` is not measured, and the full system test is done by hand. The integration tests don't open that screen, so they don't use the two files that only work for it: `receiverOptions.ts` and `favorites.ts`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/test-coverage-dark.svg">
  <img alt="Coverage of each file by the unit and integration tests. The numbers are in the table below." src="images/test-coverage-light.svg" width="880">
</picture>

<details>
<summary>The numbers of each file</summary>

| File | Lines | Unit tests | Integration tests | Together |
| --- | --- | --- | --- | --- |
| [config.ts](../src/config.ts) | 250 | 99% | 91% | 99% |
| [index.ts](../src/index.ts) | 11 | 100% | 100% | 100% |
| [log.ts](../src/log.ts) | 30 | 93% | 93% | 93% |
| [platform.ts](../src/platform.ts) | 211 | 95% | 88% | 97% |
| [settings.ts](../src/settings.ts) | 10 | 100% | 100% | 100% |
| [accessories/denonAccessory.ts](../src/accessories/denonAccessory.ts) | 62 | 100% | 100% | 100% |
| [accessories/heosAccessory.ts](../src/accessories/heosAccessory.ts) | 61 | 100% | 100% | 100% |
| [accessories/names.ts](../src/accessories/names.ts) | 74 | 90% | 66% | 90% |
| [accessories/switchAccessory.ts](../src/accessories/switchAccessory.ts) | 43 | 100% | 100% | 100% |
| [accessories/tvAccessory.ts](../src/accessories/tvAccessory.ts) | 157 | 98% | 96% | 98% |
| [accessories/volumeAccessory.ts](../src/accessories/volumeAccessory.ts) | 55 | 98% | 100% | 100% |
| [denon/commands.ts](../src/denon/commands.ts) | 78 | 100% | 100% | 100% |
| [denon/discovery.ts](../src/denon/discovery.ts) | 62 | 96% | 93% | 96% |
| [denon/httpClient.ts](../src/denon/httpClient.ts) | 51 | 90% | 90% | 90% |
| [denon/httpControl.ts](../src/denon/httpControl.ts) | 88 | 97% | 97% | 100% |
| [denon/receiver.ts](../src/denon/receiver.ts) | 320 | 95% | 86% | 96% |
| [denon/receiverOptions.ts](../src/denon/receiverOptions.ts) | 241 | 97% | 0% | 97% |
| [denon/telnetConnection.ts](../src/denon/telnetConnection.ts) | 133 | 96% | 98% | 98% |
| [denon/telnetControl.ts](../src/denon/telnetControl.ts) | 129 | 98% | 98% | 98% |
| [denon/xml.ts](../src/denon/xml.ts) | 17 | 100% | 100% | 100% |
| [heos/connectHeos.ts](../src/heos/connectHeos.ts) | 41 | 100% | 95% | 100% |
| [heos/favorites.ts](../src/heos/favorites.ts) | 46 | 95% | 0% | 95% |
| [heos/heosClient.ts](../src/heos/heosClient.ts) | 470 | 96% | 83% | 96% |
| **All files** | 2640 | 97% | 81% | 97% |

</details>

## 1. Unit tests

**What it proves:** each part of the plugin does what Denon's documents and recordings of real receivers say. The receivers are simulated, and Homebridge is reduced to its HomeKit library. The [sources](../test/README.md#sources) are listed with the tests.

Version 3.0.0-beta.10, tested on 2026-12-24 with Node.js 22.24.0 and Homebridge 2.6.0.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/test-unit-dark.svg">
  <img alt="Number of unit tests for each part. The numbers are in the table below." src="images/test-unit-light.svg" width="880">
</picture>

| Part | What is tested | File | Result |
| --- | --- | --- | --- |
| Accessories | saved accessories and their ids, and mistakes in the config | [accessories.test.js](../test/accessories.test.js) | ✅ 20 |
| Finding the control | choosing between HTTP and Telnet, and reading the model | [discovery.test.js](../test/discovery.test.js) | ✅ 6 |
| HEOS in HomeKit | the music and favorite switches, the remote and instant updates | [heos.test.js](../test/heos.test.js) | ✅ 14 |
| HEOS connection | everything that is sent and received, by paragraph of the specification | [heosClient.test.js](../test/heosClient.test.js) | ✅ 29 |
| HTTP control | recorded status pages of real receivers, and control through port 80 and 8080 | [http.test.js](../test/http.test.js) | ✅ 141 |
| Options of a receiver | what the settings screen reads from a receiver | [receiverOptions.test.js](../test/receiverOptions.test.js) | ✅ 6 |
| Robustness | errors never stop Homebridge, and HomeKit always gets an answer | [robustness.test.js](../test/robustness.test.js) | ✅ 8 |
| Settings | hostnames, and converting an older config | [settings.test.js](../test/settings.test.js) | ✅ 8 |
| Telnet control | every documented command and answer, for eight receivers | [telnet.test.js](../test/telnet.test.js) | ✅ 223 |

## 2. Integration tests

**What it proves:** the parts work together. A script does what the Home app does: it pairs with a real Homebridge that runs the plugin, and controls [fake receivers](../test/fake-denon/fake_denon.py) of 28 models. It also presses buttons on the receivers, and checks that HomeKit hears about it. [More about this test](../test/integration/README.md).

Version 3.0.0-beta.10, tested on 2026-12-24 with Node.js 22.24.0 and Homebridge 2.6.0.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/test-models-dark.svg">
  <img alt="The tested models by year and by the way the plugin controls them" src="images/test-models-light.svg" width="880">
</picture>

| Receiver | is found and shown | the Home app controls the receiver | the receiver updates the Home app | zones work on their own | the remote works | HEOS plays music | a lost network connection is shown and restored | the pairing stays, and everything has the right state |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Telnet Old (AVR-4806) | ✅ | ✅ | ✅ | ✅ | – | – | ✅ | ✅ |
| Telnet Web (AVR-4810) | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| HTTP 80 (AVR-X4100W) | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| HTTP 8080 HEOS (AVR-X1400H) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| New HEOS (AVR-X4800H) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Telnet HEOS (AVR-X3900H) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-4308 | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| AVR-4311 | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| AVR-3312 | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| AVR-1713 | ✅ | ✅ | ✅ | ✅ | – | – | ✅ | ✅ |
| AVR-3313 | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| AVR-4520 | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| AVR-X2000 | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| NR1604 | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| AVR-X1100W | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ | ✅ |
| SR6012 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-X4500H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVC-X8500H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVC-X3700H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-X1700H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-S970H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-X2800H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-X3800H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-X1800H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-A1H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVC-A10H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-S980H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-X2900H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| AVR-X3900H | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

"–" means that the model does not have this. The six receivers with a model in brackets are also used in the system test.

| For all receivers together | Result |
| --- | --- |
| the receivers understood every command | ✅ 2 |
| Homebridge has nothing to complain about | ✅ 2 |

## 3. Full system test

**What it proves:** it works for a person, in the real Home app on an iPhone. This is done by hand, and only the tester decides if a step passes. All receivers in this test are fake ones that run on a computer, so it says nothing yet about a real receiver. That is what the [physical system test](#4-physical-system-test) is for.

Version 3.0.0-beta.6, tested by Mart on 2026-12-23.

### Results

| Receiver | 1. Power from the Home app | 2. Power from the receiver | 3. Inputs from the Home app | 4. Input from the receiver | 5. Volume | 6. Mute | 7. Remote on the iPhone | 8. Zones | 9. HEOS music | 10. Network lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Telnet Old | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ |
| Telnet Web | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ |
| HTTP 80 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | – | ✅ |
| HTTP 8080 HEOS | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| New HEOS | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Telnet HEOS | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

✅ passed, ❌ failed, ⏳ not tested yet, – this model does not have it.

**Notes of the tester**

- ✅ P1 Everything is there: All six TVs are there and show Off. The lamps and switches of HTTP 8080 HEOS are there too and also show Off.
- ✅ P2 The panels show the right receivers: All six panels show their model. In the Home app, Telnet Old and Telnet Web have no model, as these receivers do not tell it on the network.
- ✅ C1 Names: The new names of a TV, a volume lamp and an input were still there after a restart.
- ✅ C2 Scene: Done with four TVs. All went on, with the right volume.
- ✅ C3 Siri: The right one went off, and the others stayed on.
- ✅ Telnet Old, step 1 Power from the Home app: Works.
- ✅ Telnet Old, step 2 Power from the receiver: Works.
- ✅ Telnet Old, step 3 Inputs from the Home app: DVD, CD, Tuner, and all work.
- ✅ Telnet Old, step 4 Input from the receiver: The Home app follows the panel. Some changes were missing in the opened TV tile until the Home app was opened again, while the log shows that Homebridge sent each one to the iPhone in 0.3 seconds.
- ✅ Telnet Old, step 5 Volume: Works from both sides.
- ✅ Telnet Old, step 6 Mute: Works from both sides.
- ✅ Telnet Old, step 7 Remote on the iPhone: The volume buttons work. This model ignores all other keys, as it has none in its protocol.
- ✅ Telnet Old, step 8 Zones: Works.
- ✅ Telnet Old, step 10 Network lost: Works.
- ✅ Telnet Web, step 1 Power from the Home app: Works.
- ✅ Telnet Web, step 2 Power from the receiver: Works.
- ✅ Telnet Web, step 3 Inputs from the Home app: DVD, CD, Tuner, and all work.
- ✅ Telnet Web, step 4 Input from the receiver: Works from both sides.
- ✅ Telnet Web, step 5 Volume: Works from both sides.
- ✅ Telnet Web, step 6 Mute: Works from both sides.
- ✅ Telnet Web, step 7 Remote on the iPhone: All keys work, also play/pause. This model ignores the information key.
- ✅ Telnet Web, step 8 Zones: Works.
- ✅ Telnet Web, step 10 Network lost: Off after about 5 seconds, "No Response" when switching it on, and back right after plugging in.
- ✅ HTTP 80, step 1 Power from the Home app: Works.
- ✅ HTTP 80, step 2 Power from the receiver: Works.
- ✅ HTTP 80, step 3 Inputs from the Home app: CBL/SAT, DVD, Blu-ray, Game, Network, and all work.
- ✅ HTTP 80, step 4 Input from the receiver: Works from both sides.
- ✅ HTTP 80, step 5 Volume: Works from both sides.
- ✅ HTTP 80, step 6 Mute: Works from both sides.
- ✅ HTTP 80, step 7 Remote on the iPhone: All keys work, also play/pause.
- ✅ HTTP 80, step 8 Zones: Works.
- ✅ HTTP 80, step 10 Network lost: Off after about 5 seconds, "No Response" when switching it on, and back right after plugging in.
- ✅ HTTP 8080 HEOS, step 1 Power from the Home app: The panel goes on with CBL/SAT and volume 30, every time. Off works directly too.
- ✅ HTTP 8080 HEOS, step 2 Power from the receiver: Off after 3 seconds, on again after 3 seconds.
- ✅ HTTP 8080 HEOS, step 3 Inputs from the Home app: With 3.0.0-beta.6 and the inputs numbered from 1, the order is CBL/SAT, DVD, Blu-ray, Game, HEOS Music. Each one arrives on the panel right away. Before that, the order was wrong.
- ✅ HTTP 8080 HEOS, step 4 Input from the receiver: The TV follows DVD, Game and Blu-ray within 1 to 2 seconds. Before that, some changes were missed until the Home app was closed and opened again.
- ✅ HTTP 8080 HEOS, step 5 Volume: 40 and the limit of 80 are right, and the lamp follows the knob almost instantly. Before that, some changes were missed until the Home app was closed and opened again.
- ✅ HTTP 8080 HEOS, step 6 Mute: Muting with the lamp works, and the lamp follows the Mute button 4 out of 4 times. Before that, some changes were missed until the Home app was closed and opened again.
- ✅ HTTP 8080 HEOS, step 7 Remote on the iPhone: Every key shows on the display, and a volume button gives a single step. Holding the button gives nothing more. That is a wish, not a part of this step. The iPhone first thought it was in another home, so the test home had to be chosen by hand.
- ✅ HTTP 8080 HEOS, step 8 Zones: Zone 2 follows the Home app, and the Home app follows power and volume from the front panel after 1 to 2 seconds. Zone 2 stays on when the TV goes off. Before that, some changes were missed until the Home app was closed and opened again.
- ✅ HTTP 8080 HEOS, step 9 HEOS music: Music goes to HEOS Music and plays. The Music switch follows pause and play. The switch of Favorite 1 goes off after about a second.
- ✅ HTTP 8080 HEOS, step 10 Network lost: Off after about 5 seconds, and "No Response" when switching it on. Back about 1 second after plugging in.
- ✅ New HEOS, step 1 Power from the Home app: The panel follows power.
- ✅ New HEOS, step 2 Power from the receiver: The Home app follows power.
- ✅ New HEOS, step 3 Inputs from the Home app: CBL/SAT, Blu-ray, Game 1, HEOS Music, CD, and all work.
- ✅ New HEOS, step 4 Input from the receiver: Works well from the panel too.
- ✅ New HEOS, step 5 Volume: 40 and the limit of 80 are right, and the lamp goes back to 80.
- ✅ New HEOS, step 6 Mute: Works from both sides.
- ✅ New HEOS, step 7 Remote on the iPhone: The arrows, Back and volume work, also on HEOS Music. Play/pause works with HEOS Music. With other inputs the receiver does not know it, as Denon has no player keys in the protocol of models from 2022 on.
- ✅ New HEOS, step 8 Zones: Zones 2 and 3 work from both sides, power and volume, and stay on when the TV goes off. The Home app missed the first changes until it was opened again.
- ✅ New HEOS, step 9 HEOS music: The Music and Favorite 1 switches show the right state, and the log shows that both reached the receiver.
- ✅ New HEOS, step 10 Network lost: Off after about 5 seconds, and "No Response" when switching it on. Back after plugging in.
- ✅ Telnet HEOS, step 1 Power from the Home app: Works.
- ✅ Telnet HEOS, step 2 Power from the receiver: Works.
- ✅ Telnet HEOS, step 3 Inputs from the Home app: CBL/SAT, Blu-ray, Game, HEOS Music, CD, and all work.
- ✅ Telnet HEOS, step 4 Input from the receiver: Works from both sides. Nothing takes longer than 2 seconds.
- ✅ Telnet HEOS, step 5 Volume: The right values, also the limit of 80, from both sides.
- ✅ Telnet HEOS, step 6 Mute: Works from both sides.
- ✅ Telnet HEOS, step 7 Remote on the iPhone: The keys and volume work. Play/pause works with HEOS Music, and the receiver ignores it with other inputs.
- ✅ Telnet HEOS, step 8 Zones: Works well.
- ✅ Telnet HEOS, step 9 HEOS music: Works well.
- ✅ Telnet HEOS, step 10 Network lost: Works well, after about 5 seconds.

### Test case

You need an iPhone with the test home, and the Mac with the front panels. Close the Home app completely and open it again before you start, and after every restart of Homebridge. If it has more than one home, choose the test home and turn off switching homes automatically. [How to set up the test home](../test/integration/README.md#the-test-home).

| Receiver | Like | Control | Front panel |
| --- | --- | --- | --- |
| Telnet Old | Denon AVR-4806 (2005) | Telnet | http://localhost:8101 |
| Telnet Web | Denon AVR-4810 (2009) | Telnet | http://localhost:8102 |
| HTTP 80 | Denon AVR-X4100W (2014) | HTTP on port 80 | http://localhost:8103 |
| HTTP 8080 HEOS | Denon AVR-X1400H (2017) | HTTP on port 8080 | http://localhost:8104 |
| New HEOS | Denon AVR-X4800H (2023) | HTTP on port 8080 | http://localhost:8105 |
| Telnet HEOS | Denon AVR-X3900H (2026) | Telnet | http://localhost:8106 |

#### Before you start

|  | Do this | This should happen | Result |
| --- | --- | --- | --- |
| P1 | **Everything is there.** Open the room or rooms with the Denon accessories in the Home app. | All six televisions are there under their own name, and so are the volume lamps, the switches, and the HEOS switches of three receivers. Nothing says "No Response". | ✅ |
| P2 | **The panels show the right receivers.** Open the six front panels in the browser of the Mac. | Each panel shows the model from the list above. | ✅ |

#### For every receiver

Do steps 1 to 10 for one receiver, and then go to the next one. A step only passes if you saw everything that is described.

**1. Power from the Home app**

- Do this: Switch the TV on, off, and on again in the Home app.
- This should happen: The display of the front panel lights up, goes dark, and lights up again, each time within 2 seconds.

**2. Power from the receiver**

- Do this: Press the power button on the front panel, wait, and press it again. Do not touch the Home app.
- This should happen: The TV in the Home app goes off, and on again, each time within 10 seconds.

**3. Inputs from the Home app**

- Do this: Open the TV, look at the list of inputs, and choose each one.
- This should happen:
  - Telnet Old, Telnet Web: The list has exactly, in this order: DVD, CD, Tuner. The panel shows each input that you choose.
  - HTTP 80: The list has exactly, in this order: CBL/SAT, DVD, Blu-ray, Game, Network. The panel shows each input that you choose.
  - HTTP 8080 HEOS: The list has exactly, in this order: CBL/SAT, DVD, Blu-ray, Game, HEOS Music. The panel shows each input that you choose.
  - New HEOS: The list has exactly, in this order: CBL/SAT, Blu-ray, Game 1, HEOS Music, CD. The panel shows each input that you choose.
  - Telnet HEOS: The list has exactly, in this order: CBL/SAT, Blu-ray, Game, HEOS Music, CD. The panel shows each input that you choose.

**4. Input from the receiver**

- Do this: Choose another input of that list in "Remote control" on the front panel.
- This should happen:
  - Telnet Old: The Home app shows that input within 10 seconds. With CD, the switch "Telnet Old CD" is on. With another input it is off.
  - Telnet Web: The Home app shows that input within 10 seconds. With CD, the switch "Telnet Web CD" is on. With another input it is off.
  - HTTP 80: The Home app shows that input within 10 seconds. With DVD, the switch "HTTP 80 DVD" is on. With another input it is off.
  - HTTP 8080 HEOS: The Home app shows that input within 10 seconds. With DVD, the switch "HTTP 8080 HEOS DVD" is on. With another input it is off.
  - New HEOS: The Home app shows that input within 10 seconds. With Blu-ray, the switch "New HEOS BD" is on. With another input it is off.
  - Telnet HEOS: The Home app shows that input within 10 seconds. With Blu-ray, the switch "Telnet HEOS BD" is on. With another input it is off.

**5. Volume**

- Do this: Set the volume lamp to 40%, then to 100%. Then turn the volume knob on the front panel to about 30.
- This should happen: The panel shows 40, and then 80, as 80 is the limit in the settings. The volume lamp follows the knob within 10 seconds.

**6. Mute**

- Do this: Switch the volume lamp off and on. Then press Mute on the front panel twice, with some seconds in between.
- This should happen: MUTE on the display goes on and off with the lamp, and the lamp goes off and on with the Mute button. The volume stays the same.

**7. Remote on the iPhone**

- Do this: Open the remote in Control Center, choose this TV at the top, and use the arrows, the middle and Back. Then press the volume buttons of the iPhone.
- This should happen:
  - Telnet Old: The arrows do nothing, as this model has no such keys. The Home app shows no error. The volume on the panel changes with the volume buttons.
  - Telnet Web, HTTP 80, HTTP 8080 HEOS, New HEOS, Telnet HEOS: The display shows the name of every key for a moment, like "Cursor Up". The volume on the panel changes with the volume buttons.

**8. Zones**

- Do this: With the TV on, switch zone 2 on with its power switch, and set its volume lamp to 25%. If the receiver has a zone 3, do the same with that. Then switch the TV off.
- This should happen: The zone goes on in the panel with volume 25, and the volume of the main zone does not change. The zone stays on when the TV goes off.

**9. HEOS music**

- Do this: With the TV on, switch Music on, press play/pause on the remote in Control Center, and then switch Favorite 1 on.
- This should happen: Music on: the panel goes to the input HEOS Music and plays. Play/pause pauses it, and the Music switch goes off. Favorite 1 plays again, and its own switch goes off after about a second.

**10. Network lost**

- Do this: With the TV on, press "Pull out" at Network cable on the front panel, and wait 20 seconds. Try to switch the TV on. Then press "Plug in again", and do nothing.
- This should happen: The TV goes off in the Home app, and switching it on does not work: it shows "No Response" or goes off again. Within 20 seconds after the cable is back, the TV is on again by itself.

#### At the end

|  | Do this | This should happen | Result |
| --- | --- | --- | --- |
| C1 | **Names.** Give one TV and one of its inputs another name in the Home app. Then restart Homebridge. | All accessories come back within a minute without adding anything again, and both new names are still there. | ✅ |
| C2 | **Scene.** Make a scene that switches two TVs on and sets their volume lamps to 35%. Switch both off, and run the scene. | Both panels go on and show 35. | ✅ |
| C3 | **Siri.** Ask Siri to switch one of the TVs off. | The panel of that receiver goes dark, and the others do not change. | ✅ |

## 4. Physical system test

**What it proves:** the plugin works with real hardware. The fake receivers follow Denon's documents and recordings of real receivers, but some of their behavior is a guess. The [fake receiver](../test/fake-denon/fake_denon.py) lists those guesses at the top.

### Tested receivers

| Receiver | Plugin version | Date | Control | Tested by | Result |
| --- | --- | --- | --- | --- | --- |
| Denon AVR-X1400H | 3.0.0-beta.10 | – | – | Mart van Vliet | ⏳ Pending |

| Receiver | Plugin version | 1. Power from the Home app | 2. Power from the receiver | 3. Inputs from the Home app | 4. Input from the receiver | 5. Volume | 6. Mute | 7. Remote on the iPhone | 8. Zones | 9. HEOS music | 10. Standby and network |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Denon AVR-X1400H | 3.0.0-beta.10 | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |

✅ passed, ❌ failed, ⏳ not tested yet, – this receiver or home does not have it.

**Do you have a Denon or Marantz receiver?** Please help. [Test your own receiver](test-your-receiver.md) tells what to enable and which ten steps to do. Then [send your result](https://github.com/Martvvliet/homebridge-denon-heos/issues/new?template=test-result.yml), and your type of receiver is added to this list.
