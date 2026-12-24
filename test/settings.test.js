/*
 * One set of accessories for each receiver, and changing older configs into that.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { convertConfig } from '../homebridge-ui/public/convert.js';
import { adviseType, isSpeaker, setType } from '../homebridge-ui/public/deviceType.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { hostnames, serve, ssdpDevices } from './helpers/network.js';
import { Homebridge, Service, Characteristic, eventually } from './helpers/homebridge.js';

const { Active, On, Brightness } = Characteristic;
const protocols = JSON.parse(readFileSync(new URL('fixtures/denon-protocol.json', import.meta.url), 'utf8'));
const protocol = protocols.find(entry => entry.model === 'AVR-4520');

/* What Homebridge writes to config.json */
const converted = config => JSON.parse(JSON.stringify(convertConfig(config)));

async function idsOf(config, count) {
  const home = new Homebridge(config);
  await home.waitForAccessories(count);
  return home.accessories.map(accessory => `${accessory.displayName} ${accessory.UUID}`).sort();
}

const a = '192.168.1.45';
const b = '192.168.1.46';
const oldConfig = {
  name: 'Denon', pollInterval: 2, heos: true,
  devices: [
    { name: 'TV', ip: a, port: 'auto', inputs: ['CD', { inputID: 'GAME', name: 'Game', defaultVolume: 20 }], switchInfoMenu: true },
    { name: 'Zone', ip: a, zone: 2 },
    { ip: b },
  ],
  switches: [{ name: 'Power ', ip: b, pollAllInput: true }, { name: 'Switch', ip: a, port: 8080, inputID: 'GAME', zone: 2 }, { ip: a, inputID: 'CD' }],
  /* The second Bulb has the address in its id, so the order of the receivers matters */
  volumeControl: [{ name: 'Bulb', ip: b }, { name: 'Bulb', ip: a, volumeLimit: 40 }, { name: 'Fan', ip: a, controlType: 'fan' }],
  heosControl: [{ name: 'Radio', ip: a, favorite: 1 }],
};

describe('Receiver or HEOS speaker in the settings screen', { concurrency: true }, () => {
  const tv = [{ name: 'TV' }];
  const cases = [
    ['a new address of a speaker becomes a speaker', {}, 'speaker', 'speaker'],
    ['a new address of a receiver stays a receiver', {}, 'receiver', undefined],
    ['a new address where only HEOS answers is a question', {}, 'unsure', 'ask'],
    ['a receiver with a TV that is in standby is no question', { devices: tv }, 'unsure', undefined],
    ['a TV is never removed without a question', { devices: tv }, 'speaker', 'ask'],
    ['the choice of the user is kept if it is not certain', { type: 'receiver' }, 'unsure', undefined],
    ['the choice of the user is kept if it is not certain', { type: 'heos' }, 'unsure', undefined],
    ['another device than the config says is a question', { type: 'heos' }, 'receiver', 'ask'],
    ['another device than the config says is a question', { type: 'receiver' }, 'speaker', 'ask'],
  ];
  for (const [name, entry, kind, expected] of cases) {
    it(`${name} (${entry.type ?? 'no type'}, ${kind})`, () => assert.equal(adviseType(entry, kind), expected));
  }

  it('a speaker loses what only a receiver has, and gets it back if it was a mistake', () => {
    const before = { host: a, port: 'telnet', heos: true, devices: tv, switches: [{ name: 'Power' }],
      volumeControl: [{ name: 'Volume' }], heosControl: [{ name: 'Music' }] };
    const entry = structuredClone(before);
    setType(entry, 'heos');
    assert.deepEqual(entry, { host: a, type: 'heos', volumeControl: before.volumeControl, heosControl: before.heosControl });
    setType(entry, 'receiver');
    assert.deepEqual(entry, { ...before, type: 'receiver' });
    assert.equal(isSpeaker(entry), false);
  });

  it('converting an older config never puts the accessories of a receiver in a speaker', () => {
    const { receivers } = converted({ heos: true, devices: [{ name: 'TV', ip: a }], receivers: [{ type: 'heos', host: a, heosControl: [{ name: 'Music' }] }] });
    assert.deepEqual(receivers.map(({ type, devices, heos }) => [type, devices?.length, heos]), [['heos', undefined, undefined], [undefined, 1, true]]);
  });
});

describe('Settings for each receiver', { concurrency: true }, () => {
  it('keep all HomeKit ids of an older config', async () => {
    const config = converted(oldConfig);
    assert.ok(['devices', 'switches', 'volumeControl', 'heosControl', 'heos'].every(key => !(key in config)));
    assert.deepEqual(config.receivers.map(({ host, id, port, heos }) => ({ host, id, port, heos })),
      [{ host: b, id: b, port: undefined, heos: true }, { host: a, id: a, port: '8080', heos: true }]);
    assert.ok(!JSON.stringify(config).includes('"ip"'));
    assert.deepEqual(await idsOf(config, 10), await idsOf(oldConfig, 10));
  });

  it('keep the HomeKit ids if the address becomes a hostname', async () => {
    const config = converted(oldConfig);
    config.receivers[0].host = 'one.invalid';
    config.receivers[1].host = 'two.invalid';
    assert.deepEqual(await idsOf(config, 10), await idsOf(oldConfig, 10));
  });

  it('are not changed by converting them again, and remember the first address', () => {
    const config = converted(oldConfig);
    assert.deepEqual(converted(config), config);
    const fresh = converted({ receivers: [{ name: 'New', host: 'http://denon.local/index.html' }] });
    assert.equal(fresh.receivers[0].id, 'denon.local');
    fresh.receivers[0].host = a;
    assert.equal(converted(fresh).receivers[0].id, 'denon.local');
  });

  it('keep the number of an input if others are removed or added', async () => {
    const receiver = await new FakeReceiver(protocol).listenHttp(8080);
    const inputs = [{ inputID: 'GAME', name: 'Game', identifier: 1 }, { inputID: 'CD', name: 'CD', identifier: 0 },
      { inputID: 'DVD', name: 'DVD', identifier: 1 }, { inputID: 'TV', name: 'TV' }];
    const home = new Homebridge({ receivers: [{ name: 'Room', host: receiver.address, devices: [{ name: 'TV', inputs }] }] });
    await home.waitForAccessories(1);
    const numbers = home.find('TV').services.filter(({ UUID }) => UUID === Service.InputSource.UUID)
      .map(service => [service.getCharacteristic(Characteristic.ConfiguredName).value, service.getCharacteristic(Characteristic.Identifier).value]);
    const { Game, CD, DVD, TV } = Object.fromEntries(numbers);
    assert.deepEqual([Game, CD, TV], [1, 0, 3]);
    /* Written twice, so the second one gets another number */
    assert.equal(new Set([Game, CD, DVD, TV]).size, 4);
    receiver.zones['1'].input = 'GAME';
    await eventually(async () => assert.equal(await home.tv('TV').get(Characteristic.ActiveIdentifier), 1), 10000);
  });

  it('do not lose an accessory without address', () => {
    const { receivers } = converted({ switches: [{ name: 'Lost', inputID: 'CD' }] });
    assert.deepEqual(receivers, [{ name: 'Denon Receiver', host: '', switches: [{ name: 'Lost', inputID: 'CD' }] }]);
  });

  it('accept the config file for people who test their own receiver', async () => {
    const config = JSON.parse(readFileSync(new URL('../docs/test-config.json', import.meta.url), 'utf8'));
    const receiver = await new FakeReceiver(protocol).listenHttp(80);
    config.receivers[0].host = receiver.address;
    const home = new Homebridge(config);
    await home.waitForAccessories(7);
    assert.deepEqual(home.accessories.map(accessory => accessory.displayName).sort(), ['Test Blu-ray', 'Test Favorite 1', 'Test Music',
      'Test Receiver', 'Test Volume', 'Test Zone 2 Power', 'Test Zone 2 Volume']);
    await eventually(() => home.bulb('Test Volume').set(Brightness, 70), 10000);
    assert.equal(receiver.zones['1'].volume, 50);
  });

  it('control a receiver by hostname, and find its model', async () => {
    const receiver = await new FakeReceiver(protocol).listenHttp(8080);
    hostnames.set('denon.test', receiver.address);
    const page = readFileSync(new URL('fixtures/AVR-X1600H-description.xml', import.meta.url), 'utf8');
    await serve(createServer((_, response) => response.end(page)), receiver.address, 60006);
    ssdpDevices.push({ address: receiver.address, headers: [`LOCATION: http://${receiver.address}:60006/upnp.xml`, 'SERVER: Denon'] });

    const home = new Homebridge({ receivers: [{
      name: 'Living Room', host: 'denon.test',
      devices: [{ name: 'TV', inputs: [{ inputID: 'CD', name: 'CD' }] }],
      switches: [{ name: 'Power', pollAllInput: true }, { name: 'Game', inputID: 'GAME' }],
      volumeControl: [{ name: 'Volume', volumeLimit: 50 }],
    }] });
    await home.waitForAccessories(4);
    await eventually(async () => assert.equal(await home.tv('TV').get(Active), 1), 10000);
    await home.bulb('Volume').set(Brightness, 100);
    assert.equal(receiver.zones['1'].volume, 50);
    await home.device('Game', Service.Switch).set(On, true);
    assert.equal(receiver.zones['1'].input, 'GAME');
    const model = home.find('TV').getService(Service.AccessoryInformation).getCharacteristic(Characteristic.Model);
    await eventually(() => assert.match(model.value, /X1600H/));
  });

  it('report what is wrong, and keep the other receivers', async () => {
    const home = new Homebridge({ receivers: [
      { name: 'No host', switches: [{ name: 'One', inputID: 'CD' }] },
      { name: 'Nothing', host: b },
      { name: 'Unknown', host: 'does-not-exist.invalid', switches: [{ name: 'Two', inputID: 'CD' }] },
      null,
    ] });
    assert.deepEqual(home.accessories.map(accessory => accessory.displayName), ['Two']);
    const warned = text => home.log.some(line => line.startsWith('warn') && line.includes(text));
    assert.ok(warned('"No host" has no hostname'));
    assert.ok(warned('Nothing is selected for receiver "Nothing"'));
    await eventually(() => assert.ok(warned('Can\'t find "does-not-exist.invalid"')));
  });
});
