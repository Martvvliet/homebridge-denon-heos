# Test report

Made by `npm run test:report`, so do not change this file by hand.

| Level | Done by | Version | Date | Tests passed | Result |
| --- | --- | --- | --- | --- | --- |
| [1. Unit tests](#1-unit-tests) | computer | 3.0.0-beta.6 | 2026-12-23 | 440 of 440 | ✅ Passed |
| [2. Integration tests](#2-integration-tests) | computer | 3.0.0-beta.6 | 2026-12-23 | 222 of 222 | ✅ Passed |
| [3. Full system test](#3-full-system-test) | person | 3.0.0-beta.5 | 2026-12-23 | 1 of 62 | ⏳ Busy (1 of 62 answered) |

No level uses a real receiver. That is a separate check before a release.

## 1. Unit tests

**What it proves:** each part of the plugin does what Denon's documents and recordings of real receivers say. The receivers are simulated, and Homebridge is reduced to its HomeKit library. The [sources](../test/README.md#sources) are listed with the tests.

Version 3.0.0-beta.6, tested on 2026-12-23 with Node.js 22.24.0 and Homebridge 2.6.0.

| Part | What is tested | File | Result |
| --- | --- | --- | --- |
| Accessories | saved accessories and their ids, and mistakes in the config | [accessories.test.js](../test/accessories.test.js) | ✅ 18 |
| Finding the control | choosing between HTTP and Telnet, and reading the model | [discovery.test.js](../test/discovery.test.js) | ✅ 6 |
| HEOS in HomeKit | the music and favorite switches, the remote and instant updates | [heos.test.js](../test/heos.test.js) | ✅ 13 |
| HEOS connection | everything that is sent and received, by paragraph of the specification | [heosClient.test.js](../test/heosClient.test.js) | ✅ 29 |
| HTTP control | recorded status pages of real receivers, and control through port 80 and 8080 | [http.test.js](../test/http.test.js) | ✅ 139 |
| Options of a receiver | what the settings screen reads from a receiver | [receiverOptions.test.js](../test/receiverOptions.test.js) | ✅ 6 |
| Robustness | errors never stop Homebridge, and HomeKit always gets an answer | [robustness.test.js](../test/robustness.test.js) | ✅ 7 |
| Settings | hostnames, and converting an older config | [settings.test.js](../test/settings.test.js) | ✅ 7 |
| Telnet control | every documented command and answer, for eight receivers | [telnet.test.js](../test/telnet.test.js) | ✅ 215 |

## 2. Integration tests

**What it proves:** the parts work together. A script does what the Home app does: it pairs with a real Homebridge that runs the plugin, and controls [fake receivers](../test/fake-denon/fake_denon.py) of 28 models. It also presses buttons on the receivers, and checks that HomeKit hears about it. [More about this test](../test/integration/README.md).

Version 3.0.0-beta.6, tested on 2026-12-23 with Node.js 22.24.0 and Homebridge 2.6.0.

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

**What it proves:** it works for a person, in the real Home app on an iPhone. This is done by hand, and only the tester decides if a step passes. The receivers are fake ones, so this says nothing yet about a real receiver.

Version 3.0.0-beta.5, tested by Mart on 2026-12-23.

### Results

| Receiver | 1. Power from the Home app | 2. Power from the receiver | 3. Inputs from the Home app | 4. Input from the receiver | 5. Volume | 6. Mute | 7. Remote on the iPhone | 8. Zones | 9. HEOS music | 10. Network lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Telnet Old | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | – | ⏳ |
| Telnet Web | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | – | ⏳ |
| HTTP 80 | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | – | ⏳ |
| HTTP 8080 HEOS | ⏳ | ✅ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |
| New HEOS | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |
| Telnet HEOS | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |

✅ passed, ❌ failed, ⏳ not tested yet, – this model does not have it.

**Notes of the tester**

- ⏳ P1 Everything is there: All six TVs are there and show Off, no "No Response". The lamps and switches still have to be confirmed.
- ⏳ HTTP 8080 HEOS, step 1 Power from the Home app: The panel goes on with CBL/SAT and volume 30, every time. Still to confirm: what it shows when switched off, and how fast.
- ✅ HTTP 8080 HEOS, step 2 Power from the receiver: Off after 3 seconds, on again after 3 seconds.
- ⏳ HTTP 8080 HEOS, step 3 Inputs from the Home app: All five inputs are there and each one arrives on the panel right away, but the order was Blu-ray, Game, DVD, CBL/SAT, HEOS Music. Fixed in 3.0.0-beta.6, to be tested again.

### Test case

You need an iPhone with the test home, and the Mac with the front panels. [How to set up the test home](../test/integration/README.md#the-test-home).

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
| P1 | **Everything is there.** Open the room or rooms with the Denon accessories in the Home app. | All six televisions are there under their own name, and so are the volume lamps, the switches, and the HEOS switches of three receivers. Nothing says "No Response". | ⏳ |
| P2 | **The panels show the right receivers.** Open the six front panels in the browser of the Mac. | Each panel shows the model from the list above. | ⏳ |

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
| C1 | **Names.** Give one TV and one of its inputs another name in the Home app. Then restart Homebridge. | All accessories come back within a minute without adding anything again, and both new names are still there. | ⏳ |
| C2 | **Scene.** Make a scene that switches two TVs on and sets their volume lamps to 35%. Switch both off, and run the scene. | Both panels go on and show 35. | ⏳ |
| C3 | **Siri.** Ask Siri to switch one of the TVs off. | The panel of that receiver goes dark, and the others do not change. | ⏳ |
