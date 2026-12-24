/*
 * Telnet control, checked against Denon's "AVR control protocol" of eight receivers.
 * Links to them: see test/README.md. Expected values come from those documents.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import FakeReceiver from './helpers/fakeReceiver.js';
import { Homebridge, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { Active, ActiveIdentifier, RemoteKey, Mute, Volume, VolumeSelector, On, Brightness } = Characteristic;

/* Input 0 does not exist on a receiver, to tell 'first input' from 'nothing found' */
const inputList = inputs => ['NONE', ...inputs].map(inputID => ({ inputID, name: inputID }));

/* Every receiver has its own plugin, so they can run at the same time */
describe('Telnet', { concurrency: true }, () => {
  for (const protocol of protocols) {
    describe(protocol.model, { concurrency: false }, () => {
      const zones = Object.keys(protocol.zones);
      const inputs = protocol.inputs;
      let receiver, home;

      const shownInput = async name => ['NONE', ...inputs][await home.tv(name).get(ActiveIdentifier)];
      const shows = (input, name = 'Zone 1') => eventually(async () => assert.equal(await shownInput(name), input));

      before(async () => {
        receiver = await new FakeReceiver(protocol).listenTelnet();
        const ip = receiver.address;
        home = new Homebridge({
          devices: ['1', ...zones].map(zone => ({ name: 'Zone ' + zone, ip, port: 'telnet', zone: Number(zone), inputs: inputList(inputs) })),
          volumeControl: [{ name: 'Volume', ip, port: 'telnet' }],
        });
        await home.waitForAccessories(2 + zones.length);
        await eventually(async () => assert.equal(await home.tv('Zone 1').get(Active), 1), 15000);
      });

      it('shows the power, volume, mute and input that the receiver reports', async () => {
        Object.assign(receiver.zones['1'], { volume: 35, mute: true, input: inputs[2] });
        await shows(inputs[2]);
        await eventually(async () => assert.equal(await home.speaker('Zone 1').get(Volume), 35));
        await eventually(async () => assert.equal(await home.speaker('Zone 1').get(Mute), true));
        receiver.zones['1'].mute = false;
        await eventually(async () => assert.equal(await home.speaker('Zone 1').get(Mute), false));
      });

      it('follows every documented input event', async () => {
        const missed = [];
        for (const input of inputs) {
          receiver.zones['1'].input = input;
          receiver.event('SI' + input);
          await shows(input).catch(() => missed.push(input));
        }
        assert.deepEqual(missed, []);
      });

      it('selects every documented input', async () => {
        for (const [index, input] of inputs.entries()) {
          await home.tv('Zone 1').set(ActiveIdentifier, index + 1);
          await eventually(() => assert.equal(receiver.zones['1'].input, input));
        }
      });

      it('reads a half step (MV805 is 80.5) as 80 or 81', async () => {
        receiver.zones['1'].volume = 80.5;
        await eventually(async () => assert.ok([80, 80.5, 81].includes(await home.speaker('Zone 1').get(Volume))));
      });

      it('shows volume 0 when the receiver reports its minimum, ' + protocol.minimumVolume, async () => {
        receiver.zones['1'].volume = Number(protocol.minimumVolume.slice(2));
        await eventually(async () => assert.equal(await home.speaker('Zone 1').get(Volume), 0), 4000);
      });

      it('sets the volume with two digits', async () => {
        await home.speaker('Zone 1').set(Volume, 5);
        await eventually(() => assert.ok(receiver.sent('MV05')));
        await home.speaker('Zone 1').set(Volume, 62);
        await eventually(() => assert.equal(receiver.zones['1'].volume, 62));
      });

      it('sets the maximum (98, +18 dB) when HomeKit asks for 99% or 100%', async () => {
        for (const percentage of [99, 100]) {
          receiver.undocumented.length = 0;
          receiver.zones['1'].volume = 40;
          await home.bulb('Volume').set(Brightness, percentage);
          await sleep(300);
          assert.deepEqual(receiver.undocumented, [], percentage + '% sends a volume that is not documented');
          assert.equal(receiver.zones['1'].volume, 98);
        }
      });

      it('steps the volume up and down', async () => {
        receiver.zones['1'].volume = 40;
        await home.speaker('Zone 1').set(VolumeSelector, VolumeSelector.INCREMENT);
        await eventually(() => assert.equal(receiver.zones['1'].volume, 40.5));
        await home.speaker('Zone 1').set(VolumeSelector, VolumeSelector.DECREMENT);
        await eventually(() => assert.equal(receiver.zones['1'].volume, 40));
      });

      it('mutes and unmutes', async () => {
        await home.speaker('Zone 1').set(Mute, true);
        await eventually(() => assert.equal(receiver.zones['1'].mute, true));
        await home.speaker('Zone 1').set(Mute, false);
        await eventually(() => assert.equal(receiver.zones['1'].mute, false));
        await home.bulb('Volume').set(On, false);
        await eventually(() => assert.equal(receiver.zones['1'].mute, true));
        await home.bulb('Volume').set(On, true);
        await eventually(() => assert.equal(receiver.zones['1'].mute, false));
      });

      for (const zone of zones) {
        const name = 'Zone ' + zone;

        it('zone ' + zone + ': power, input and mute, in both directions', async () => {
          const state = receiver.zones[zone];
          Object.assign(state, { power: true, input: inputs[1], mute: true });
          await shows(inputs[1], name);
          await eventually(async () => assert.equal(await home.speaker(name).get(Mute), true));

          await home.speaker(name).set(Mute, false);
          await eventually(() => assert.equal(state.mute, false));
          await home.tv(name).set(ActiveIdentifier, 3);
          await eventually(() => assert.equal(state.input, inputs[2]));

          await home.tv(name).set(Active, 0);
          await eventually(() => assert.equal(state.power, false));
          await home.tv(name).set(Active, 1);
          await eventually(() => assert.equal(state.power, true));
        });

        if (protocol.zones[zone].volume) {
          it('zone ' + zone + ': volume, in both directions', async () => {
            receiver.zones[zone].volume = 33;
            await eventually(async () => assert.equal(await home.speaker(name).get(Volume), 33));
            await home.speaker(name).set(Volume, 7);
            await eventually(() => assert.equal(receiver.zones[zone].volume, 7));
          });
        }

        const events = protocol.zones[zone].otherEvents;
        if (events.length && protocol.zones[zone].volume) {
          it('zone ' + zone + ': tone, channel, sleep, favorite and quick select events are not inputs', async () => {
            const wrong = [];
            receiver.zones[zone].input = inputs[1];
            await shows(inputs[1], name);
            for (const event of events) {
              /* The volume line makes the plugin report the zone */
              receiver.event(event, 'Z' + zone + '33');
              await sleep(20);
              if (await shownInput(name) !== inputs[1]) {
                wrong.push(event);
              }
              receiver.event('Z' + zone + inputs[1], 'Z' + zone + '33');
              await sleep(20);
            }
            assert.deepEqual(wrong, []);
          });
        }
      }

      if (protocol.menuKeys.length) {
        const keys = {
          ARROW_UP: ['MNCUP'], ARROW_DOWN: ['MNCDN'], ARROW_LEFT: ['MNCLT'], ARROW_RIGHT: ['MNCRT'],
          SELECT: ['MNENT'], BACK: ['MNRTN'], EXIT: ['MNRTN', 'MNMEN OFF'],
          PLAY_PAUSE: ['NS94', 'NS9A', 'NS9B'],
          NEXT_TRACK: ['NS9D'], PREVIOUS_TRACK: ['NS9E'], FAST_FORWARD: ['NS9F'], REWIND: ['NS9G'],
          INFORMATION: ['MNINF'],
        };
        for (const [key, commands] of Object.entries(keys)) {
          const documented = commands.filter(command => protocol.menuKeys.concat(protocol.playerKeys).includes(command));
          if (!documented.length) {
            continue;
          }
          it('remote key ' + key + ' sends ' + documented.join(' or '), async () => {
            await eventually(async () => assert.equal(await home.tv('Zone 1').get(Active), 1));
            const start = receiver.commands.length;
            await home.tv('Zone 1').set(RemoteKey, RemoteKey[key]);
            await sleep(1200);
            const sent = receiver.commands.slice(start).map(entry => entry.command).filter(command => /^(MN|NS)/.test(command));
            assert.equal(sent.length, 1);
            assert.ok(documented.includes(sent[0]), 'sent ' + sent[0]);
          });
        }
      }

      it('shows the main zone off after ZMOFF, also when another zone keeps the receiver on', async () => {
        if (zones.length) {
          receiver.zones[zones[0]].power = true;
        }
        receiver.zones['1'].power = false;
        receiver.event('ZMOFF');
        try {
          await eventually(async () => assert.equal(await home.tv('Zone 1').get(Active), 0), 4000);
        } finally {
          receiver.zones['1'].power = true;
          receiver.event('PWON', 'ZMON');
        }
      });

      if (zones.length) {
        it('does not see a setting of a zone as its input', async () => {
          const [zone] = zones;
          Object.assign(receiver.zones[zone], { power: true, input: inputs[1] });
          await shows(inputs[1], 'Zone ' + zone);
          for (const setting of ['HDA THR', 'HPFON', 'SLPOFF', 'CVFL 50', 'STBYOFF']) {
            receiver.event(`Z${zone}${setting}`);
          }
          await sleep(100);
          assert.equal(await shownInput('Zone ' + zone), inputs[1]);
        });
      }

      if (zones.length) {
        it('switches the main zone on while another zone keeps the receiver on', async () => {
          receiver.zones[zones[0]].power = true;
          receiver.zones['1'].power = false;
          await eventually(async () => assert.equal(await home.tv('Zone 1').get(Active), 0));
          await home.tv('Zone 1').set(Active, 1);
          await eventually(() => assert.equal(receiver.zones['1'].power, true));
        });
      }

      if (zones.length) {
        it('switches the main zone off without switching off the other zones', async () => {
          for (const zone of ['1', ...zones]) {
            receiver.zones[zone].power = true;
          }
          await eventually(async () => assert.equal(await home.tv('Zone 1').get(Active), 1));
          await home.tv('Zone 1').set(Active, 0);
          await eventually(() => assert.equal(receiver.zones['1'].power, false));
          for (const zone of zones) {
            assert.equal(receiver.zones[zone].power, true);
          }
        });
      }

      it('switches the main zone off and on', async () => {
        await home.tv('Zone 1').set(Active, 0);
        await eventually(() => assert.equal(receiver.zones['1'].power, false));
        await sleep(500);
        await home.tv('Zone 1').set(Active, 1);
        await eventually(() => assert.equal(receiver.zones['1'].power, true));
      });

      if (protocol.secondAfterPowerOn) {
        it('waits 1 second after PWON before the next command', async () => {
          receiver.receive('PWSTANDBY');
          await eventually(async () => assert.equal(await home.tv('Zone 1').get(Active), 0));
          receiver.commands.length = 0;
          await home.tv('Zone 1').set(Active, 1);
          await home.tv('Zone 1').set(ActiveIdentifier, 1);
          await eventually(() => {
            const position = receiver.commands.findIndex(entry => entry.command === 'PWON');
            assert.ok(position >= 0, 'PWON is not sent');
            assert.ok(position < receiver.commands.length - 1, 'Nothing is sent after PWON');
          });
          const index = receiver.commands.findIndex(entry => entry.command === 'PWON');
          const pause = receiver.commands[index + 1].time - receiver.commands[index].time;
          assert.ok(pause >= 950, receiver.commands[index + 1].command + ' follows after ' + pause + ' ms');
        });
      }
    });
  }
});
