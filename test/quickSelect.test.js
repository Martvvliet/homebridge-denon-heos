/*
 * Quick Select buttons as switches. The commands MSQUICK1, Z2QUICK1 and so on, and which receivers
 * have them, are in Denon's documents. The time to start and what goes first are choices of this plugin.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import FakeReceiver from './helpers/fakeReceiver.js';
import { newAddress } from './helpers/network.js';
import { convertConfig } from '../homebridge-ui/public/convert.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { On, Active, Brightness } = Characteristic;
const zones = [1, 2, 3];
const allZones = zones.map(zone => ({ name: `Quick ${zone}`, zone, number: zone }));
const SAVED = { input: 'CD', volume: 25 };
/* The time to start is 8 seconds, and after that a poll shows the result */
const STARTED = 11000;

/* The power switches show when the plugin knows the state of the receiver */
async function start({ model = 'AVR-4520', quickSelect = allZones, control = 'http', ...lists } = {}) {
  const protocol = protocols.find(entry => entry.model === model);
  const receiver = new FakeReceiver(protocol);
  receiver.quickSelects = Object.fromEntries(zones.map(zone => [zone, { 1: SAVED, 2: SAVED, 3: SAVED }]));
  await (control === 'http' ? receiver.listenHttp(8080) : receiver.listenTelnet());
  const switches = Object.keys(receiver.zones).map(zone => ({ name: `Power ${zone}`, zone, pollAllInput: true }));
  const home = new Homebridge({ receivers: [{ name: 'Room', host: receiver.address, quickSelect, switches, ...lists }] });
  const sw = name => home.device(name, Service.Switch);
  await eventually(async () => {
    for (const { name } of switches) {
      assert.equal(await sw(name).get(On), true);
    }
  }, 15000);
  /* What HomeKit was told, without asking for it */
  const shown = name => home.find(name).getService(Service.Switch).getCharacteristic(On).value;
  const sent = pattern => receiver.commands.filter(({ command }) => pattern.test(command)).map(({ command }) => command);
  return { receiver, home, sw, shown, sent, quick: () => sent(/QUICK|SMART/), press: name => sw(name).set(On, true) };
}

describe('Quick Select', { concurrency: true }, () => {
  for (const protocol of protocols) {
    const { model, quickSelects } = protocol;
    if (Object.keys(quickSelects).length) {
      it(`sends every documented command of the ${model}`, async () => {
        const all = Object.entries(quickSelects).flatMap(([zone, count]) =>
          Array.from({ length: count }, (_, index) => ({ name: `Zone ${zone} button ${index + 1}`, zone: Number(zone), number: index + 1 })));
        const { receiver, press, quick } = await start({ model, control: 'telnet', quickSelect: all });
        for (const { name } of all) {
          await press(name);
        }
        const expected = all.map(({ zone, number }) => `${zone === 1 ? 'MS' : `Z${zone}`}QUICK${number}`);
        await eventually(() => assert.deepEqual(quick(), expected));
        assert.deepEqual(receiver.undocumented, []);
      });
    }
  }

  for (const control of ['http', 'telnet']) {
    describe(control, { concurrency: true }, () => {
      it('loads what is saved in its own zone, and HomeKit follows', async () => {
        const { receiver, home, press, quick } = await start({
          control, devices: [{ name: 'TV', inputs: ['DVD', 'CD'] }], volumeControl: [{ name: 'Volume', volumeLimit: 20 }],
        });
        await home.waitForAccessories(8);
        await press('Quick 1');
        await eventually(async () => {
          assert.equal(await home.tv('TV').get(Characteristic.ActiveIdentifier), 1);
          /* The limit of a volume control does not change what is saved on the receiver */
          assert.equal(await home.bulb('Volume').get(Brightness), 25);
        });
        assert.equal(receiver.zones['2'].input, 'DVD');
        await press('Quick 2');
        await eventually(() => assert.equal(receiver.zones['2'].input, 'CD'));
        assert.equal(receiver.zones['3'].input, 'DVD');
        assert.deepEqual(quick(), ['MSQUICK1', 'Z2QUICK2']);
      });

      it('switches on the zone first, and gives it time to start', async () => {
        const { receiver, sw, shown, press, quick } = await start({ control });
        for (const zone of zones) {
          await sw(`Power ${zone}`).set(On, false);
        }
        await eventually(() => assert.ok(zones.every(zone => !receiver.zones[zone].power)));
        await press('Quick 1');
        await eventually(() => assert.equal(receiver.zones['1'].power, true));
        /* HomeKit does not wait for it */
        await eventually(() => assert.equal(shown('Quick 1'), false), 1500);
        await sleep(5000);
        assert.deepEqual(quick(), []);
        await eventually(() => assert.equal(receiver.zones['1'].input, 'CD'), STARTED);
        assert.deepEqual(quick(), ['MSQUICK1']);
        assert.deepEqual([receiver.zones['2'].power, receiver.zones['3'].power], [false, false]);
      });

      it('goes before the default input of a TV in the same scene, in any order', async () => {
        for (const order of [[0, 1], [1, 0]]) {
          const { receiver, home, sw, press, sent, quick } = await start({
            control, devices: [{ name: 'TV', defaultInputID: 'TUNER', inputs: [{ inputID: 'TUNER', defaultVolume: 60 }, 'CD'] }],
          });
          await home.waitForAccessories(7);
          await sw('Power 1').set(On, false);
          await eventually(() => assert.equal(receiver.zones['1'].power, false));
          const actions = [() => press('Quick 1'), () => home.tv('TV').set(Active, 1)];
          for (const index of order) {
            await actions[index]();
          }
          await eventually(() => assert.equal(receiver.zones['1'].input, 'CD'), STARTED);
          await sleep(2500);
          assert.deepEqual([receiver.zones['1'].input, receiver.zones['1'].volume], ['CD', 25]);
          assert.deepEqual([sent(/^SITUNER|^MV60/), quick()], [[], ['MSQUICK1']]);
        }
      });
    });
  }

  it('is forgotten if the zone goes off, or another input or Quick Select is chosen before it is sent', async () => {
    const { receiver, sw, press, quick, home } = await start({
      quickSelect: [...allZones, { name: 'Other', zone: 3, number: 2 }], switches: [
        ...zones.map(zone => ({ name: `Power ${zone}`, zone, pollAllInput: true })), { name: 'Tuner 2', zone: 2, inputID: 'TUNER' },
      ],
    });
    for (const zone of zones) {
      await sw(`Power ${zone}`).set(On, false);
      await press(`Quick ${zone}`);
    }
    await sw('Power 1').set(On, false);
    await press('Tuner 2');
    await press('Other');
    await sleep(STARTED);
    assert.deepEqual(quick(), ['Z3QUICK2']);
    assert.deepEqual([receiver.zones['1'].power, receiver.zones['2'].input], [false, 'TUNER']);
    assert.ok(!home.log.some(line => line.startsWith('error')));
  });

  it('is not sent if somebody switches the receiver off with its own button', async () => {
    const { receiver, sw, press, quick } = await start();
    await sw('Power 1').set(On, false);
    await press('Quick 1');
    await sleep(500);
    receiver.zones['1'].power = false;
    await sleep(STARTED);
    assert.deepEqual(quick(), []);
  });

  it('is off again after a press, also after an error', async () => {
    const { receiver, home, sw, shown, press, quick } = await start();
    await press('Quick 1');
    assert.equal(shown('Quick 1'), true);
    assert.equal(await sw('Quick 1').get(On), false);
    await eventually(() => assert.equal(shown('Quick 1'), false), 1000);
    await sw('Quick 1').set(On, false);
    assert.deepEqual(quick(), ['MSQUICK1']);

    receiver.commandStatus = 500;
    await assert.rejects(press('Quick 1'));
    await eventually(() => assert.equal(shown('Quick 1'), false), 1000);
    assert.ok(home.log.some(line => line.startsWith('error') && line.includes('Quick 1')));
  });

  it('uses the command of Marantz for a Marantz', async () => {
    const { receiver, home, press, quick } = await start();
    receiver.marantz = true;
    /* What the network search finds */
    home.platform.receivers.get(receiver.address).setInfo({ manufacturer: 'Marantz' });
    await press('Quick 1');
    await press('Quick 2');
    assert.deepEqual(quick(), ['MSSMART1', 'Z2SMART2']);
    assert.deepEqual(receiver.undocumented, []);
  });

  it('keeps its id, and is removed if it is not in the config', () => {
    const make = (quickSelect, host = '192.168.1.45', cached = []) => new Homebridge({ receivers: [{ name: 'Room', host, quickSelect }] }, cached);
    const [accessory] = make([{ name: 'Movie', number: 1 }]).accessories;
    /* Another id means that users lose the rooms and automations of a button */
    assert.equal(accessory.UUID, '2cb179aa-dcde-4f8d-a184-858162448e75');
    /* The number and the zone are not part of it */
    assert.equal(make([{ name: 'Movie', number: 4, zone: 2 }]).accessories[0].UUID, accessory.UUID);

    const host = newAddress();
    const saved = make([{ name: 'One', number: 1 }, { name: 'Two', number: 2 }], host).accessories;
    /* Homebridge stopped just after a press */
    saved[0].getService(Service.Switch).getCharacteristic(On).updateValue(true);
    const home = make([{ name: 'One', number: 1 }], host, saved);
    assert.deepEqual([home.accessories, home.removed], [[], [saved[1]]]);
    assert.equal(saved[0].getService(Service.Switch).getCharacteristic(On).value, false);
  });

  it('reports mistakes in the config', () => {
    const quickSelect = [{ name: 'Text', number: '3' }, { name: 'None' }, { name: 'Six', number: 6 }, { name: 'Half', number: 1.5 }, { number: 1 }];
    const home = new Homebridge({ receivers: [{ name: 'Room', host: '192.168.1.45', quickSelect }] });
    assert.deepEqual(home.accessories.map(accessory => accessory.displayName), ['Text', 'Quick Select']);
    for (const name of ['None', 'Six', 'Half']) {
      assert.ok(home.log.some(line => line.startsWith('error') && line.includes(`"${name}" has no number from 1 to 5`)));
    }
  });

  it('is off by default, kept by the settings screen, and enough to start the plugin', () => {
    const receivers = [{ name: 'Room', host: 'denon.local', id: 'denon.local', quickSelect: [{ name: 'Movie', number: 1 }] }];
    assert.deepEqual(convertConfig({ receivers }).receivers, receivers);
    assert.ok(!new Homebridge({ receivers }).log.some(line => line.includes('Nothing is selected')));
    assert.deepEqual(new Homebridge({ receivers: [{ name: 'Room', host: 'denon.local' }] }).accessories, []);
  });
});
