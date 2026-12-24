# Integration test

The unit tests check the plugin by itself. This test checks how all parts work together, in both directions:

    HomeKit controller <-> Homebridge <-> plugin <-> receiver

Only the ends are not real: a script does what the Home app does, and [fake receivers](../fake-denon/fake_denon.py) take the place of the real ones. Homebridge, the pairing and the network connections are real.

## The automatic test

    npm run test:integration
    ONLY="HTTP 80" npm run test:integration

It uses all models of the fake receiver at the same time, and takes about a minute. The second line only uses receivers with that text in their name. On Linux it needs Python 3.9 and the right to use ports below 1024. On macOS and Windows it runs in Docker by itself. Nothing in your own Homebridge or home changes.

For every receiver it checks that:

- the plugin chooses the right control (HTTP on port 80 or 8080, or Telnet), and shows the inputs, model and brand
- the switches of the volume buttons change the volume, also when they are pressed fast, in zone 2, and not in standby
- power, inputs, volume, volume limit, mute and the volume buttons in HomeKit change the receiver
- a switch with `keepPower` chooses an input in standby and never changes the power, also if the receiver ignores the input or wakes up
- buttons and knobs on the receiver change HomeKit, without asking for it
- zones work on their own, and stay on when the main zone goes off
- the keys of the remote arrive
<!-- Quick Select -->
- a Quick Select button loads what is saved on the receiver, also in zone 2, and after switching on the receiver
<!-- Sound modes -->
- the sound mode buttons choose their mode, go off again by themselves, and do nothing in standby
<!-- Sleep timer -->
- the sleep timer starts, can be cancelled and switches the receiver off, and only Telnet shows the time that is left
<!-- Dynamic Volume -->
- the Dynamic Volume switch goes on with the chosen strength and off, for each input, follows the receiver through Telnet, and waits while it is in standby
<!-- All Zone Stereo -->
- the switch for the same music in all zones gives them the input of the main zone, leaves zones off that are off, and goes off with the main zone
- HEOS music starts and stops from both sides, also with a favorite and with the remote
- the subwoofer switch goes to -12 dB and back to the old level, follows the receiver, waits while it is in standby, and survives a restart
- a receiver without network is shown as off, a command then gives "No Response", and it comes back by itself
- the pairing and all states survive a restart of Homebridge
- the receivers understood every command, and Homebridge reports no warnings or errors

Two fake HEOS speakers without a receiver get their own Homebridge. The test checks the volume and its limit, mute, music and a favorite from both sides, a lost network connection and a restart.

## The test home

One receiver for every way in which the plugin has to work, and a HEOS speaker, for the [full system test](../../docs/test-report.md#3-full-system-test) with the Home app:

| Name | Like | Control | Special |
| --- | --- | --- | --- |
| Telnet Old | AVR-4806 (2005) | Telnet | no web server, 99 is no sound, 3 zones |
| Telnet Web | AVR-4810 (2009) | Telnet | has a web server, but without status pages |
| HTTP 80 | AVR-X4100W (2014) | HTTP on port 80 | 3 zones, no HEOS |
| HTTP 8080 HEOS | AVR-X1400H (2017) | HTTP on port 8080 | HEOS |
| New HEOS | AVR-X4800H (2023) | HTTP on port 8080 | HEOS, reports `GAME1`, no player keys |
| Telnet HEOS | AVR-X3900H (2026) | Telnet | HEOS, refuses the web pages |
| HEOS Speaker | Denon Home 150 (2020) | HEOS | a speaker without a receiver, so it has no TV |

They run in Docker, next to a Homebridge that runs in Docker too:

    cd test/integration
    node home.js start homebridge-test         # the name of the container of Homebridge
    node home.js config ~/homebridge-test/config.json

Then restart Homebridge. `config` replaces the receivers in the settings of this plugin, and keeps a copy of the old config. The front panels are on http://localhost:8101 to 8107. `node home.js stop` stops the receivers and the speaker.

In the Home app, add the bridge once, and then each of the six televisions: HomeKit pairs a television on its own. They all have the setup code of Homebridge. Homebridge needs a port for each of them, so a container has to publish the `ports` range of its config.

## Limits

- It shows that the plugin works with the fake receivers, not with a real one. What those are based on, and what is a guess, is at the top of `fake_denon.py`.
- It does not show how things look in the Home app, or what Siri and automations do.
- Models from 2022 accept the input code `GAME`, but report `GAME1`. New HEOS is set up with `GAME1`, the other models with `GAME`, as in an older config.
- `receivers.js` describes all receivers and what is set up for them. Add special cases there.
