/*
 * The rules for Homebridge Verified plugins: an error never stops Homebridge, and HomeKit always
 * gets an answer. An error that the plugin does not catch makes these tests fail by itself.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { searchCount, ssdpDevices } from './helpers/network.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { Active, ActiveIdentifier, RemoteKey, Mute, Volume, VolumeSelector, On, Brightness, PowerModeSelection } = Characteristic;
const protocol = protocols.find(entry => entry.model === 'AVR-4520');
const inputs = ['CD', 'GAME', 'SAT/CBL'].map(inputID => ({ inputID, name: inputID }));

describe('Robustness', { concurrency: true }, () => {
  it('does not start without a configuration', async () => {
    for (const config of [{}, { devices: 'wrong' }, { devices: [] }]) {
      const home = new Homebridge(config);
      await sleep(200);
      assert.equal(home.accessories.length, 0);
    }
  });

  it('survives an incomplete configuration', async () => {
    const receiver = await new FakeReceiver(protocol).listenHttp(80);
    const ip = receiver.address;
    const home = new Homebridge({
      devices: [{}, { ip }, { ip, name: 'No inputs' }, { ip, name: 'Bad input', inputs: [null, {}] }, { ip, name: 'Good', inputs }],
      switches: [{}, { ip }, { ip, name: 'No input' }],
      volumeControl: [{}, { ip, name: 'Bad type', controlType: 'lamp' }, { ip: 'not an address', name: 'Nowhere' }],
    });
    await eventually(() => assert.ok(home.find('Good')), 15000);
    await eventually(async () => assert.equal(await home.tv('Good').get(Active), 1), 10000);
    await home.device('No input', Service.Switch).set(On, true).catch(() => {});
  });

  it('survives network devices with a strange announcement', async () => {
    const receiver = new FakeReceiver(protocol);
    await receiver.listenHttp(80);
    receiver.description = { path: '/broken.xml', body: '<root><device></root>' };
    const announce = (...headers) => ssdpDevices.push({ address: receiver.address, headers });
    announce('SERVER: Denon');
    announce('SERVER: Denon', 'LOCATION: nowhere');
    announce('SERVER: Denon', 'LOCATION: http://' + receiver.address + ':80/broken.xml');
    const home = new Homebridge({ devices: [{ name: 'TV', ip: receiver.address, inputs }] });
    await home.waitForAccessories(1);
    ssdpDevices.length = 0;
  });

  it('survives broken status pages', async () => {
    const receiver = await new FakeReceiver(protocol).listenHttp(80);
    const home = new Homebridge({ devices: [{ name: 'TV', ip: receiver.address, inputs }] });
    await eventually(async () => assert.equal(await home.tv('TV').get(Active), 1), 15000);
    const good = receiver.statusXml;
    for (const page of ['', '<item>', '<item/>', '<item><Power/></item>', 'text']) {
      receiver.statusXml = () => page;
      await sleep(1100);
    }
    receiver.statusXml = good;
    receiver.zones['1'].volume = 12;
    await eventually(async () => assert.equal(await home.speaker('TV').get(Volume), 12));
  });

  for (const control of ['http', 'telnet']) {
    it(control + ': chooses the default input after switching on, without making HomeKit wait', async () => {
      const receiver = new FakeReceiver(protocol);
      await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());
      receiver.zones['1'].power = false;
      const home = new Homebridge({
        devices: [{ name: 'TV', ip: receiver.address, port: control === 'http' ? '80' : 'telnet', inputs, defaultInputID: 'GAME' }],
      });
      await home.waitForAccessories(1);
      await eventually(() => assert.ok(control === 'http' || receiver.sent('PW?')), 10000);
      const start = Date.now();
      await home.tv('TV').set(Active, 1);
      assert.ok(Date.now() - start < 1000);
      await eventually(() => assert.equal(receiver.zones['1'].input, 'GAME'), 12000);
    });
  }

  it('Telnet: reports an error for commands without a connection, and works again after it', async () => {
    const receiver = await new FakeReceiver(protocol).listenTelnet();
    const ip = receiver.address;
    const port = 'telnet';
    const home = new Homebridge({
      devices: [{ name: 'TV', ip, port, inputs }],
      switches: [{ name: 'Switch', ip, port, inputID: 'GAME' }],
      volumeControl: [{ name: 'Volume', ip, port }],
    });
    await home.waitForAccessories(3);
    await eventually(async () => assert.equal(await home.tv('TV').get(Active), 1), 15000);

    await home.tv('TV').set(PowerModeSelection, 0);
    await eventually(() => assert.ok(receiver.commands.some(entry => entry.command.startsWith('MNMEN'))));
    await eventually(async () => assert.equal(await home.speaker('TV').get(Volume), 40));

    for (const socket of receiver.sockets) {
      socket.destroy();
    }
    await sleep(200);

    const commands = {
      'power': () => home.tv('TV').set(Active, 0),
      'input': () => home.tv('TV').set(ActiveIdentifier, 1),
      'remote key': () => home.tv('TV').set(RemoteKey, RemoteKey.SELECT),
      'settings': () => home.tv('TV').set(PowerModeSelection, 0),
      'mute': () => home.speaker('TV').set(Mute, true),
      'volume': () => home.speaker('TV').set(Volume, 20),
      'volume step': () => home.speaker('TV').set(VolumeSelector, 0),
      'switch': () => home.device('Switch', Service.Switch).set(On, true),
      'volume control': () => home.bulb('Volume').set(Brightness, 20),
      'volume control mute': () => home.bulb('Volume').set(On, false),
    };
    for (const [name, command] of Object.entries(commands)) {
      await assert.rejects(command, undefined, name + ' is reported as done');
    }
    assert.equal(await home.speaker('TV').get(Volume), 40, 'shows a volume that is not set');

    await eventually(() => home.speaker('TV').set(Volume, 25), 6000);
    await eventually(() => assert.equal(receiver.zones['1'].volume, 25));
  });
});

/* Not at the same time as the other tests, as those search the network too */
describe('Without a receiver', () => {
  const entry = { name: 'Old switch', ip: '192.0.2.250', inputID: 'CD' };

  it('the plugin leaves the network alone, and removes the accessories of the last receiver', async () => {
    const before = searchCount();
    const saved = new Homebridge({ switches: [entry] }).accessories;
    assert.equal(saved.length, 1);
    await eventually(() => assert.ok(searchCount() > before));
    await sleep(500);

    const searches = searchCount();
    for (const config of [{ receivers: [] }, { receivers: [{ name: 'No address' }] }, { receivers: [{ name: 'Nothing', host: entry.ip }] }]) {
      const home = new Homebridge(config, saved);
      assert.deepEqual(home.removed, saved);
      assert.equal(home.accessories.length, 0);
      assert.ok(home.log.some(line => line.startsWith('warn') && line.includes('nothing to show in HomeKit')));
    }
    await sleep(500);
    assert.equal(searchCount(), searches);
  });
});
