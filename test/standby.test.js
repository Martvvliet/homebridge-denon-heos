/*
 * Choosing an input while the receiver is in standby, for HDMI pass-through. Denon does not describe
 * what a receiver does then, so these tests try three guesses: it changes only the input, it also
 * switches on, or it ignores the command. They also check when the default volume is set.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import FakeReceiver from './helpers/fakeReceiver.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { Active, ActiveIdentifier, On } = Characteristic;
const protocol = protocols.find(entry => entry.model === 'AVR-4520');
const inputs = [{ inputID: 'CD', name: 'CD' }, { inputID: 'GAME', name: 'Game', defaultVolume: 30 }, { inputID: 'DVD', name: 'DVD' }];

describe('Standby', { concurrency: true }, () => {
  for (const control of ['http', 'telnet']) {
    describe(control, { concurrency: true }, () => {
      const port = control === 'http' ? '80' : 'telnet';

      /* Starts in standby with input CD, and waits until the plugin knows that */
      async function start(config, { standbyInput = 'keep', zone = '1' } = {}) {
        const receiver = new FakeReceiver(protocol);
        Object.values(receiver.zones).forEach(state => Object.assign(state, { power: false, input: 'CD' }));
        const execute = receiver.execute;
        receiver.execute = command => {
          const isInput = /^(SI|Z\d)[A-Z]{2,}/.test(command) && !/^Z\d(ON|OFF|MU|UP|DOWN)/.test(command);
          if (isInput && !receiver.zones[zone].power && standbyInput !== 'keep') {
            if (standbyInput === 'ignore') {
              return [];
            }
            receiver.zones[zone].power = true;
          }
          return execute.call(receiver, command);
        };
        await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());

        const entries = list => list?.map(entry => ({ ...entry, zone: Number(zone) }));
        const home = new Homebridge({ receivers: [{
          name: 'Room', host: receiver.address, port, devices: entries(config.devices), switches: entries(config.switches),
        }] });
        await home.waitForAccessories([...config.devices ?? [], ...config.switches ?? []].length);
        const [connected] = home.platform.receivers.values();
        await eventually(() => assert.equal(connected.state(Number(zone)).input, 'CD'), 10000);
        await sleep(200);
        receiver.commands.length = 0;
        return { receiver, home, state: receiver.zones[zone], flip: name => home.device(name, Service.Switch) };
      }

      const commands = receiver => receiver.commands.map(({ command }) => command).filter(command => !command.endsWith('?'));
      /* The value that HomeKit was told, without asking for it */
      const told = (home, name) => home.find(name).getService(Service.Switch).getCharacteristic(On).value;

      for (const [zone, command] of [['1', 'SI'], ['2', 'Z2']]) {
        it(`zone ${zone}: a switch with keepPower only selects its input, and shows it in standby`, async () => {
          const { receiver, home, state, flip } = await start({ switches: [
            { name: 'CD', inputID: 'CD', keepPower: true }, { name: 'Game', inputID: 'GAME', keepPower: true, defaultVolume: 30 },
            { name: 'Normal', inputID: 'GAME' },
          ] }, { zone });
          assert.equal(await flip('CD').get(On), true);
          assert.equal(await flip('Game').get(On), false);
          await flip('Game').set(On, true);
          await eventually(() => assert.equal(state.input, 'GAME'));
          /* Longer than the plugin waits for a zone that switches on */
          await sleep(11000);
          assert.deepEqual(commands(receiver), [`${command}GAME`]);
          assert.equal(state.power, false);
          assert.deepEqual(['CD', 'Game', 'Normal'].map(name => told(home, name)), [false, true, false]);
        });
      }

      it('switching off with keepPower sends nothing, and shows the real state again', async () => {
        const { receiver, home, state, flip } = await start({ switches: [
          { name: 'CD', inputID: 'CD', keepPower: true }, { name: 'Game', inputID: 'GAME', keepPower: true },
        ] });
        /* Without polls, so only the switch itself can bring back its state */
        const [connected] = home.platform.receivers.values();
        const poll = connected.pollNow.bind(connected);
        connected.pollNow = async () => {};
        await flip('CD').set(On, false);
        assert.equal(told(home, 'CD'), false);
        await eventually(() => assert.equal(told(home, 'CD'), true), 2000);
        await flip('Game').set(On, false);
        await sleep(1500);
        assert.equal(told(home, 'Game'), false);
        assert.deepEqual(commands(receiver), []);

        /* The same while the receiver is on */
        state.power = true;
        await poll();
        await flip('CD').set(On, false);
        await eventually(() => assert.equal(told(home, 'CD'), true), 2000);
        assert.deepEqual(commands(receiver), []);
        assert.equal(state.power, true);
      });

      it('switching off while a slow receiver still handles another command shows the real state', async () => {
        const { receiver, home, flip } = await start({ switches: [
          { name: 'CD', inputID: 'CD', keepPower: true }, { name: 'Game', inputID: 'GAME', keepPower: true },
        ] });
        const [connected] = home.platform.receivers.values();
        const send = connected.control.send.bind(connected.control);
        connected.control.send = async command => {
          await sleep(2000);
          await send(command);
        };
        const slow = flip('Game').set(On, true);
        await flip('Game').set(On, false);
        await slow;
        await eventually(() => assert.deepEqual([told(home, 'CD'), told(home, 'Game')], [false, true]), 3000);
        await sleep(2500);
        assert.deepEqual([told(home, 'CD'), told(home, 'Game')], [false, true]);
        assert.deepEqual(commands(receiver), ['SIGAME']);
      });

      it('shows it if the receiver wakes up, and then sets the default volume', async () => {
        const { receiver, home, state, flip } = await start({
          devices: [{ name: 'TV', inputs }],
          switches: [{ name: 'Game', inputID: 'GAME', keepPower: true, defaultVolume: 25 }, { name: 'Power', pollAllInput: true }],
        }, { standbyInput: 'wake' });
        await flip('Game').set(On, true);
        await eventually(() => assert.equal(told(home, 'Power'), true));
        assert.equal(await home.tv('TV').get(Active), 1);
        assert.equal(told(home, 'Game'), true);
        await eventually(() => assert.equal(state.volume, 25), 8000);
        assert.deepEqual(commands(receiver), ['SIGAME', 'MV25']);
      });

      it('corrects HomeKit if the receiver ignores the input', async () => {
        const { receiver, home, flip } = await start({
          devices: [{ name: 'TV', inputs }],
          switches: [{ name: 'CD', inputID: 'CD', keepPower: true }, { name: 'Game', inputID: 'GAME', keepPower: true }],
        }, { standbyInput: 'ignore' });
        await flip('Game').set(On, true);
        assert.equal(told(home, 'Game'), true);
        await eventually(() => assert.deepEqual([told(home, 'CD'), told(home, 'Game')], [true, false]));
        assert.equal(await home.tv('TV').get(ActiveIdentifier), 0);
        assert.deepEqual(commands(receiver), ['SIGAME']);
      });

      it('the TV selects an input in standby without its default volume', async () => {
        const { receiver, home, state } = await start({ devices: [{ name: 'TV', inputs }] });
        await home.tv('TV').set(ActiveIdentifier, 1);
        await sleep(11000);
        assert.deepEqual(commands(receiver), ['SIGAME']);
        assert.equal(state.volume, 40);
        assert.equal(await home.tv('TV').get(ActiveIdentifier), 1);
        assert.equal(await home.tv('TV').get(Active), 0);
      });

      it('the default volume is set after switching on with the TV and choosing an input', async () => {
        const { home, state } = await start({ devices: [{ name: 'TV', inputs }] });
        await home.tv('TV').set(Active, 1);
        await home.tv('TV').set(ActiveIdentifier, 1);
        await eventually(() => assert.equal(state.volume, 30), 4000);
        assert.equal(state.input, 'GAME');
      });

      it('the default volume is set if a scene sends the input before the power', async () => {
        const { home, state } = await start({ devices: [{ name: 'TV', inputs }] });
        await home.tv('TV').set(ActiveIdentifier, 1);
        await home.tv('TV').set(Active, 1);
        await eventually(() => assert.equal(state.volume, 30), 4000);
        assert.equal(state.input, 'GAME');
      });

      it('the default volume of the default input is set', async () => {
        const { home, state } = await start({ devices: [{ name: 'TV', inputs, defaultInputID: 'GAME' }] });
        await home.tv('TV').set(Active, 1);
        await eventually(() => assert.equal(state.volume, 30), 14000);
        assert.equal(state.input, 'GAME');
      });

      it('a normal switch works as before: power, input and default volume, and off', async () => {
        const { receiver, state, flip } = await start({ switches: [{ name: 'Game', inputID: 'GAME', defaultVolume: 30 }] });
        const power = control === 'http' ? ['1+PowerOn', '1+PowerStandby'] : ['PWON', 'ZMOFF'];
        await flip('Game').set(On, true);
        await eventually(() => assert.equal(state.volume, 30), 4000);
        await flip('Game').set(On, false);
        await eventually(() => assert.equal(state.power, false));
        assert.equal(await flip('Game').get(On), false, 'is on in standby');
        assert.deepEqual(commands(receiver), [power[0], 'SIGAME', 'MV30', power[1]]);
      });

      it('the default volume is also set if the receiver starts slowly', async () => {
        const { receiver, home, flip } = await start({
          switches: [{ name: 'Game', inputID: 'GAME', defaultVolume: 30 }, { name: 'Power', pollAllInput: true }],
        });
        /* It accepts commands, but reports standby for 5 seconds */
        const end = Date.now() + 5000;
        const [statusXml, execute] = [receiver.statusXml, receiver.execute];
        receiver.statusXml = zone => Date.now() < end ? statusXml.call(receiver, zone).replace('<value>ON</value>', '<value>OFF</value>')
          : statusXml.call(receiver, zone);
        receiver.execute = command => {
          const answer = execute(command);
          return Date.now() < end && ['PW?', 'ZM?'].includes(command) ? [command === 'PW?' ? 'PWSTANDBY' : 'ZMOFF'] : answer;
        };
        await flip('Game').set(On, true);
        /* A poll reports the zone as off before the volume can be sent */
        const [connected] = home.platform.receivers.values();
        connected.ignoreReports = false;
        await connected.pollNow();
        await eventually(() => assert.equal(told(home, 'Power'), false), 1900);
        assert.ok(!receiver.sent('MV30'));
        await eventually(() => assert.ok(receiver.sent('MV30')), 9000);
      });

      it('the default volume is not set if the receiver is switched off again', async () => {
        const { receiver, flip } = await start({
          switches: [{ name: 'Game', inputID: 'GAME', defaultVolume: 30 }, { name: 'Power', pollAllInput: true }],
        });
        await flip('Game').set(On, true);
        await flip('Power').set(On, false);
        await sleep(3000);
        assert.ok(!receiver.sent('MV30'));
      });
    });
  }

  it('keepPower is ignored with a warning for a power switch, and without an input', async () => {
    const receiver = await new FakeReceiver(protocol).listenHttp(80);
    receiver.zones['1'].power = false;
    const home = new Homebridge({ receivers: [{ name: 'Room', host: receiver.address, switches: [
      { name: 'Power', pollAllInput: true, inputID: 'CD', keepPower: true },
      { name: 'Empty', keepPower: true },
      { name: 'Good', inputID: 'CD', keepPower: 'true' },
    ] }] });
    const warnings = home.log.filter(line => line.startsWith('warn') && line.includes('keepPower'));
    assert.deepEqual(warnings.map(line => /"(.*?)"/.exec(line)[1]), ['Power', 'Empty']);
    await eventually(() => home.device('Power', Service.Switch).set(On, true), 10000);
    assert.equal(receiver.zones['1'].power, true);
    await home.device('Good', Service.Switch).set(On, false);
    assert.equal(receiver.zones['1'].power, true);
    await home.device('Empty', Service.Switch).set(On, false);
    assert.equal(receiver.zones['1'].power, false);
  });
});
