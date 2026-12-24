/*
 * Volume up and down as switches, and how volume steps are sent. The commands MVUP, MVDOWN, Z2UP
 * and so on are in Denon's documents. The pace and the maximum are choices of this plugin.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import FakeReceiver from './helpers/fakeReceiver.js';
import { newAddress } from './helpers/network.js';
import { convertConfig } from '../homebridge-ui/public/convert.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { On, VolumeSelector } = Characteristic;
const protocol = protocols.find(entry => entry.model === 'AVR-4520');

const zones = [1, 2, 3];
const allZones = zones.map(zone => ({ name: `Zone ${zone}`, zone }));

/* The power switches show when the plugin knows the state of the receiver */
async function start({ volumeButtons = allZones, control = 'http', ...lists } = {}) {
  const receiver = new FakeReceiver(protocol);
  await (control === 'http' ? receiver.listenHttp(8080) : receiver.listenTelnet());
  const switches = zones.map(zone => ({ name: `Power ${zone}`, zone, pollAllInput: true }));
  const home = new Homebridge({ receivers: [{ name: 'Room', host: receiver.address, volumeButtons, switches, ...lists }] });
  const sw = name => home.device(name, Service.Switch);
  await eventually(async () => {
    for (const zone of zones) {
      assert.equal(await sw(`Power ${zone}`).get(On), true);
    }
  }, 15000);
  /* What HomeKit was told, without asking for it */
  const shown = name => home.find(name).getService(Service.Switch).getCharacteristic(On).value;
  const steps = () => receiver.commands.filter(({ command }) => /^(MV|Z[23])(UP|DOWN)$/.test(command));
  return { receiver, home, sw, shown, steps, sent: () => steps().map(({ command }) => command), press: name => sw(name).set(On, true) };
}

const repeat = (count, value) => Array.from({ length: count }, () => value);

describe('Volume buttons', { concurrency: true }, () => {
  for (const control of ['http', 'telnet']) {
    describe(control, { concurrency: true }, () => {
      it('change the volume of their own zone', async () => {
        const { receiver, press, sent } = await start({ control });
        for (const [zone, code, step] of [['1', 'MV', 0.5], ['2', 'Z2', 1], ['3', 'Z3', 1]]) {
          const before = sent().length;
          await press(`Zone ${zone} Up`);
          await eventually(() => assert.equal(receiver.zones[zone].volume, 40 + 2 * step));
          await press(`Zone ${zone} Down`);
          await eventually(() => assert.equal(receiver.zones[zone].volume, 40));
          assert.deepEqual(sent().slice(before), [`${code}UP`, `${code}UP`, `${code}DOWN`, `${code}DOWN`]);
        }
        assert.deepEqual(receiver.undocumented, []);
      });

      it('send the number of steps in the config, without a volume', async () => {
        const { receiver, press, sent } = await start({ control, volumeButtons: [{ name: 'One', step: 1 }, { name: 'Ten', step: '10' }] });
        /* Changed by the knob: the plugin does not know this yet */
        receiver.zones['1'].volume = 20;
        await press('One Up');
        await eventually(() => assert.equal(receiver.zones['1'].volume, 20.5));
        await press('Ten Down');
        await eventually(() => assert.equal(receiver.zones['1'].volume, 15.5));
        assert.deepEqual(sent(), ['MVUP', ...repeat(10, 'MVDOWN')]);
        assert.ok(!receiver.commands.some(({ command }) => /^MV\d/.test(command)));
      });

      it('send nothing while the zone is off', async () => {
        const { sw, shown, press, sent } = await start({ control });
        await sw('Power 2').set(On, false);
        await press('Zone 2 Up');
        await sleep(300);
        assert.deepEqual(sent(), []);
        await eventually(() => assert.equal(shown('Zone 2 Up'), false), 1000);
      });

      it('send fast presses one at a time, for all zones together', async () => {
        const { receiver, press, steps } = await start({ control });
        await Promise.all([...repeat(5, 'Zone 1 Up'), ...repeat(2, 'Zone 2 Down')].map(press));
        await eventually(() => assert.equal(steps().length, 14));
        assert.equal(receiver.zones['1'].volume, 45);
        assert.equal(receiver.zones['2'].volume, 36);
        assert.ok(receiver.mostOpenCommands <= 1);
        const pauses = steps().slice(1).map(({ time }, index) => time - steps()[index].time);
        /* Timers and the network can take a few milliseconds off a pause */
        assert.ok(Math.min(...pauses) >= 35, `pauses of ${pauses} ms`);
        /* The zones take turns */
        assert.deepEqual(steps().slice(0, 4).map(({ command }) => command), ['MVUP', 'Z2DOWN', 'MVUP', 'Z2DOWN']);
      });

      it('send at most 20 waiting steps', async () => {
        const { press, sent } = await start({ control, volumeButtons: [{ name: 'Ten', step: 10 }] });
        await Promise.all(repeat(6, 'Ten Up').map(press));
        /* Over Telnet, the last ones can still be in the queue of the connection */
        await sleep(1000);
        /* One is already on its way when the others are added */
        assert.deepEqual(sent(), repeat(21, 'MVUP'));
      });

      it('cancel out up and down that wait', async () => {
        const { receiver, press, sent } = await start({ control, volumeButtons: [{ name: 'Ten', step: 10 }] });
        await Promise.all([press('Ten Up'), press('Ten Down')]);
        await sleep(300);
        assert.deepEqual(sent(), ['MVUP', 'MVDOWN']);
        assert.equal(receiver.zones['1'].volume, 40);
      });

      it('forget the waiting steps when the zone goes off, but not those of another zone', async () => {
        const { sw, press, sent } = await start({ control, volumeButtons: allZones.map(entry => ({ ...entry, step: 10 })) });
        const presses = Promise.all([press('Zone 1 Up'), press('Zone 2 Up')]);
        await sleep(120);
        await sw('Power 1').set(On, false);
        await presses;
        await sleep(200);
        assert.ok(sent().filter(command => command === 'MVUP').length <= 3, String(sent()));
        assert.equal(sent().filter(command => command === 'Z2UP').length, 10);
      });
    });
  }

  it('are always off, and go off again after a press', async () => {
    const { sw, shown, press } = await start();
    assert.equal(shown('Zone 1 Up'), false);
    await press('Zone 1 Up');
    assert.equal(shown('Zone 1 Up'), true);
    assert.equal(await sw('Zone 1 Up').get(On), false);
    await press('Zone 1 Up');
    await sleep(300);
    /* A second press starts the time again */
    await press('Zone 1 Up');
    await sleep(350);
    assert.equal(shown('Zone 1 Up'), true);
    await eventually(() => assert.equal(shown('Zone 1 Up'), false), 1000);
    await sw('Zone 1 Up').set(On, false);
    assert.equal(shown('Zone 1 Up'), false);
  });

  it('go off again after a slow command', async () => {
    const { receiver, shown, press } = await start({ volumeButtons: [{ name: 'Slow', step: 1 }] });
    receiver.commandDelay = 1200;
    await Promise.all([press('Slow Up'), sleep(100).then(() => press('Slow Up'))]);
    assert.equal(shown('Slow Up'), true);
    await eventually(() => assert.equal(shown('Slow Up'), false), 1000);
    await sleep(800);
    assert.equal(shown('Slow Up'), false);
    assert.equal(receiver.mostOpenCommands, 1);
  });

  it('give an error if a step fails, forget the other steps, and work again after it', async () => {
    const { receiver, home, shown, press, sent } = await start({ volumeButtons: [{ name: 'Ten', step: 10 }] });
    receiver.commandStatus = 500;
    await assert.rejects(press('Ten Up'));
    receiver.commandStatus = 200;
    await sleep(700);
    assert.deepEqual(sent(), []);
    assert.equal(shown('Ten Up'), false);
    assert.ok(home.log.some(line => line.startsWith('error') && line.includes('Ten Up')));
    await press('Ten Down');
    assert.equal(sent().length, 10);
  });

  it('forget steps that wait too long, before HomeKit stops waiting', async () => {
    const { receiver, press, sent } = await start({ volumeButtons: [{ name: 'Ten', step: 10 }] });
    receiver.commandDelay = 1000;
    const begin = Date.now();
    await assert.rejects(press('Ten Up'));
    assert.ok(Date.now() - begin < 9000);
    const count = sent().length;
    assert.ok(count >= 3 && count <= 5, `${count} steps`);
    await sleep(1500);
    assert.equal(sent().length, count);
  });

  it('forget the waiting steps when a volume is chosen, or when Homebridge stops', async () => {
    const { receiver, home, press, sent } = await start({
      volumeButtons: [{ name: 'Ten', step: 10 }], volumeControl: [{ name: 'Volume', volumeLimit: 60 }],
    });
    const first = press('Ten Up');
    await sleep(120);
    await home.bulb('Volume').set(Characteristic.Brightness, 20);
    await first;
    await sleep(200);
    assert.ok(receiver.zones['1'].volume <= 20.5);
    const second = press('Ten Up');
    await sleep(120);
    home.emit('shutdown');
    await second;
    await sleep(200);
    assert.ok(sent().length <= 8, `${sent().length} steps`);
  });

  it('share the pace with the remote, which keeps one step for each press', async () => {
    const { receiver, home, press, sent } = await start({ devices: [{ name: 'TV', inputs: ['CD'] }] });
    await home.waitForAccessories(10);
    const remote = value => home.speaker('TV').set(VolumeSelector, value);
    await remote(VolumeSelector.INCREMENT);
    assert.deepEqual(sent(), ['MVUP'], 'the remote waits until its step is sent');
    await remote(VolumeSelector.DECREMENT);
    assert.deepEqual(sent(), ['MVUP', 'MVDOWN']);
    await Promise.all([press('Zone 1 Up'), ...repeat(10, VolumeSelector.INCREMENT).map(remote)]);
    assert.equal(sent().length, 14);
    assert.equal(receiver.mostOpenCommands, 1);
    assert.equal(receiver.zones['1'].volume, 46);
  });

  it('keep their ids', () => {
    const make = volumeButtons => new Homebridge({ receivers: [{ name: 'Room', host: '192.168.1.45', volumeButtons }] });
    /* Another id means that users lose the rooms and automations of a button */
    const ids = Object.fromEntries(make([{ name: 'Volume' }]).accessories.map(accessory => [accessory.displayName, accessory.UUID]));
    assert.deepEqual(ids, { 'Volume Up': 'c9942ca7-4777-44a8-a054-98aa564f81f3', 'Volume Down': 'bffe8045-19db-44bc-a633-841ccfc8acc1' });
    /* The step and the zone are not part of it, and the spaces around the name are */
    assert.equal(make([{ name: 'Volume', step: 5, zone: 2 }]).accessories[0].UUID, ids['Volume Up']);
    assert.notEqual(make([{ name: 'Volume ' }]).accessories[0].UUID, ids['Volume Up']);
  });

  it('are used again from the cache, and removed if they are not in the config', () => {
    const host = newAddress();
    const make = (volumeButtons, cached) => new Homebridge({ receivers: [{ name: 'Room', host, volumeButtons }] }, cached);
    const saved = make([{ name: 'One' }, { name: 'Two' }]).accessories;
    /* Homebridge stopped just after a press */
    saved[0].getService(Service.Switch).getCharacteristic(On).updateValue(true);
    const home = make([{ name: 'One' }], saved);
    assert.deepEqual(home.accessories, []);
    assert.deepEqual(home.removed.map(accessory => accessory.displayName), ['Two Up', 'Two Down']);
    assert.equal(saved[0].getService(Service.Switch).getCharacteristic(On).value, false);
  });

  it('report mistakes in the config', async () => {
    const { home, press, sent } = await start({ volumeButtons: [{ name: 'Same' }, { name: 'Same', zone: 2 }, { name: 'Loud', step: 50 }, {}] });
    assert.deepEqual(home.accessories.map(accessory => accessory.displayName).filter(name => !name.startsWith('Power')),
      ['Same Up', 'Same Down', 'Loud Up', 'Loud Down', 'Denon Volume Up', 'Denon Volume Down']);
    const warned = text => home.log.some(line => line.startsWith('warn') && line.includes(text));
    assert.ok(warned('name "Same Down" is already added'));
    assert.ok(warned('"Loud" have a step that is not a number from 1 to 10'));
    await press('Loud Up');
    assert.equal(sent().length, 2);
  });

  it('are kept by the settings screen, and enough to start the plugin', () => {
    const receivers = [{ name: 'Room', host: 'denon.local', id: 'denon.local', volumeButtons: [{ name: 'Volume', step: 3 }] }];
    assert.deepEqual(convertConfig({ receivers }).receivers, receivers);
    assert.ok(!new Homebridge({ receivers }).log.some(line => line.includes('Nothing is selected')));
  });
});
