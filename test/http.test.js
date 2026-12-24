/*
 * HTTP control. Status pages are answered with values recorded from 20 real receivers, commands
 * go to a simulated receiver. Sources: see test/README.md.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import FakeReceiver from './helpers/fakeReceiver.js';
import { Homebridge, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import recordings from './fixtures/http-status-recordings.json' with { type: 'json' };
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { Active, ActiveIdentifier, RemoteKey, Mute, Volume, VolumeSelector, Brightness } = Characteristic;
const protocol = protocols.find(entry => entry.model === 'AVR-4520');

const inputs = ['NONE', ...protocol.inputs, 'AUXB', 'AUXD', 'GAME2', 'SOURCE'].filter((input, i, all) => all.indexOf(input) === i);
const inputList = inputs.map(inputID => ({ inputID, name: inputID }));

/* A status page can hold the display name of an input. The command for it is in Denon's documents. */
const displayNames = { 'Internet Radio': 'IRADIO' };

/* MasterVolume is in dB, also if the display is set to 'Absolute'. -80 dB is 0, '--' is no sound. */
const expectedVolumes = masterVolume => {
  if (masterVolume.trim() === '--') {
    return [0];
  }
  const volume = parseFloat(masterVolume) + 80;
  return [Math.floor(volume), volume, Math.ceil(volume)];
};

describe('HTTP', { concurrency: true }, () => {
  describe('status of real receivers', { concurrency: true }, () => {
    let home;
    const devices = [];

    for (const recording of recordings) {
      for (const [zone, status] of Object.entries(recording.zones)) {
        /* An empty page means that the receiver does not have this zone */
        if (status.Power) {
          devices.push({ recording, zone, status, name: recording.model + ' zone ' + zone });
        }
      }
    }

    before(async () => {
      const addresses = {};
      for (const recording of recordings) {
        const receiver = new FakeReceiver(protocol);
        receiver.recording = recording;
        await receiver.listenHttp(80);
        addresses[recording.model] = receiver.address;
      }
      home = new Homebridge({
        devices: devices.map(({ recording, zone, name }) => ({ name, ip: addresses[recording.model], zone: Number(zone), inputs: inputList })),
      });
      await home.waitForAccessories(devices.length);
      await sleep(6500);
    });

    for (const { status, name } of devices) {
      describe(name, { concurrency: true }, () => {
        const on = status.Power === 'ON';
        it('power ' + status.Power, () => eventually(async () =>
          assert.equal(await home.tv(name).get(Active), on ? 1 : 0)));

        /* Volume and input of a zone that is off are not shown in HomeKit */
        if (!on) {
          return;
        }
        it('volume ' + status.MasterVolume + ' dB, display ' + status.VolumeDisplay, () => eventually(async () => {
          const volume = await home.speaker(name).get(Volume);
          assert.ok(expectedVolumes(status.MasterVolume).includes(volume), 'shows ' + volume + ', expected ' + expectedVolumes(status.MasterVolume)[0]);
        }));
        it('mute ' + status.Mute, () => eventually(async () =>
          assert.equal(await home.speaker(name).get(Mute), status.Mute === 'on')));
        it('input ' + status.InputFuncSelect, () => eventually(async () =>
          assert.equal(inputs[await home.tv(name).get(ActiveIdentifier)], displayNames[status.InputFuncSelect] || status.InputFuncSelect)));
      });
    }
  });

  const generations = {
    'models before 2016, port 80': receiver => receiver.listenHttp(80),
    'models from 2016, port 80 forbidden and port 8080 open': async receiver => {
      await receiver.listenHttp(80, 'forbidden');
      await receiver.listenHttp(8080);
    },
  };

  for (const [generation, listen] of Object.entries(generations)) {
    describe(generation, { concurrency: false }, () => {
      let receiver, home;

      before(async () => {
        receiver = new FakeReceiver(protocol);
        await listen(receiver);
        const ip = receiver.address;
        home = new Homebridge({
          devices: [1, 2, 3].map(zone => ({ name: 'Zone ' + zone, ip, zone, inputs: inputList })),
          volumeControl: [{ name: 'Volume', ip }],
        });
        await home.waitForAccessories(4);
        await eventually(async () => assert.equal(await home.tv('Zone 1').get(Active), 1), 15000);
      });

      for (const zone of ['1', '2', '3']) {
        const name = 'Zone ' + zone;

        it('zone ' + zone + ': shows changes made on the receiver', async () => {
          Object.assign(receiver.zones[zone], { volume: 21, mute: true, input: 'GAME' });
          await eventually(async () => {
            assert.equal(await home.speaker(name).get(Volume), 21);
            assert.equal(await home.speaker(name).get(Mute), true);
            assert.equal(inputs[await home.tv(name).get(ActiveIdentifier)], 'GAME');
          });
        });

        it('zone ' + zone + ': shows volume 0 when the receiver reports --', async () => {
          receiver.zones[zone].volume = 0;
          await eventually(async () => assert.equal(await home.speaker(name).get(Volume), 0));
        });

        it('zone ' + zone + ': power, mute, volume and every documented input', async () => {
          const state = receiver.zones[zone];
          await home.speaker(name).set(Mute, false);
          assert.equal(state.mute, false);
          await home.speaker(name).set(Volume, 8);
          assert.equal(state.volume, 8);
          await home.speaker(name).set(VolumeSelector, VolumeSelector.INCREMENT);
          await eventually(() => assert.ok(state.volume >= 8));
          for (const input of protocol.inputs) {
            await home.tv(name).set(ActiveIdentifier, inputs.indexOf(input));
            assert.equal(state.input, input);
          }
          await home.tv(name).set(Active, 0);
          assert.equal(state.power, false);
          await home.tv(name).set(Active, 1);
          assert.equal(state.power, true);
        });
      }

      it('waits 1 second after switching on before the next command', async () => {
        await home.tv('Zone 1').set(Active, 0);
        receiver.commands.length = 0;
        await home.tv('Zone 1').set(Active, 1);
        await home.tv('Zone 1').set(ActiveIdentifier, inputs.indexOf('CD'));
        const [on, next] = receiver.commands;
        assert.deepEqual([on.command, next.command], ['1+PowerOn', 'SICD']);
        assert.ok(next.time - on.time >= 950, `follows after ${next.time - on.time} ms`);
      });

      it('sends nothing that Denon does not document', () => {
        assert.deepEqual(receiver.undocumented, []);
      });

      it('sets the maximum (98, +18 dB) when HomeKit asks for 99% or 100%', async () => {
        for (const percentage of [99, 100]) {
          receiver.zones['1'].volume = 40;
          await home.bulb('Volume').set(Brightness, percentage);
          assert.equal(receiver.zones['1'].volume, 98);
        }
      });

      const keys = {
        ARROW_UP: ['MNCUP'], ARROW_DOWN: ['MNCDN'], ARROW_LEFT: ['MNCLT'], ARROW_RIGHT: ['MNCRT'],
        SELECT: ['MNENT'], BACK: ['MNRTN'], EXIT: ['MNRTN', 'MNMEN OFF'], INFORMATION: ['MNINF'],
        PLAY_PAUSE: ['NS94', 'NS9A', 'NS9B'],
        NEXT_TRACK: ['NS9D'], PREVIOUS_TRACK: ['NS9E'], FAST_FORWARD: ['NS9F'], REWIND: ['NS9G'],
      };
      for (const [key, commands] of Object.entries(keys)) {
        it('remote key ' + key + ' sends ' + commands.join(' or '), async () => {
          const start = receiver.commands.length;
          await home.tv('Zone 1').set(RemoteKey, RemoteKey[key]);
          await eventually(() => assert.equal(receiver.commands.length, start + 1), 1000);
          assert.ok(commands.includes(receiver.commands[start].command), 'sent ' + receiver.commands[start].command);
        });
      }
    });
  }
});
