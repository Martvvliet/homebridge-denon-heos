/*
 * Finding out what a receiver supports: the choice between HTTP and Telnet, and the device
 * information that a receiver publishes on the network (SSDP). Sources: see test/README.md.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ssdpDevices } from './helpers/network.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { Homebridge, Service, Characteristic, eventually } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const protocol = protocols.find(entry => entry.model === 'AVR-4520');
const inputs = [{ inputID: 'CD', name: 'CD' }, { inputID: 'GAME', name: 'Game' }];

async function start(receiver) {
  const home = new Homebridge({ devices: [{ name: 'TV', ip: receiver.address, inputs }] });
  await home.waitForAccessories(1);
  return home;
}

/* Works means: HomeKit can switch the receiver off and shows a change of the input */
async function works(home, receiver, via) {
  await eventually(async () => assert.equal(await home.tv('TV').get(Characteristic.Active), 1), 10000);
  receiver.zones['1'].input = 'GAME';
  await eventually(async () => assert.equal(await home.tv('TV').get(Characteristic.ActiveIdentifier), 1));
  await home.tv('TV').set(Characteristic.Active, 0);
  await eventually(() => assert.equal(receiver.zones['1'].power, false));
  assert.ok(receiver.commands.every(entry => entry.via === via));
}

describe('Discovery', { concurrency: true }, () => {
  it('uses port 80 if its status page works', async () => {
    const receiver = await (await new FakeReceiver(protocol).listenHttp(80)).listenTelnet();
    await works(await start(receiver), receiver, 'http');
  });

  it('uses port 8080 if port 80 is forbidden (2016 and later)', async () => {
    const receiver = new FakeReceiver(protocol);
    await receiver.listenHttp(80, 'forbidden');
    await receiver.listenHttp(8080);
    await works(await start(receiver), receiver, 'http');
  });

  it('uses Telnet if the receiver has no web server', async () => {
    const receiver = await new FakeReceiver(protocol).listenTelnet();
    await works(await start(receiver), receiver, 'telnet');
  });

  it('uses Telnet if both ports are forbidden', async () => {
    const receiver = await new FakeReceiver(protocol).listenTelnet();
    await receiver.listenHttp(80, 'forbidden');
    await receiver.listenHttp(8080, 'forbidden');
    await works(await start(receiver), receiver, 'telnet');
  });

  it('uses Telnet if the web server does not know the status page (AVR-4810)', async () => {
    const receiver = await new FakeReceiver(protocol).listenTelnet();
    await receiver.listenHttp(80, 'undefined');
    await works(await start(receiver), receiver, 'telnet');
  });

  it('shows the model, manufacturer and firmware that an AVR-X1600H publishes', async () => {
    const receiver = await new FakeReceiver(protocol).listenHttp(8080);
    const location = '/upnp/desc/aios_device/aios_device.xml';
    receiver.description = { path: location, body: fs.readFileSync(new URL('fixtures/AVR-X1600H-description.xml', import.meta.url), 'utf8') };
    await receiver.listenHttp(60006);
    ssdpDevices.push({
      address: receiver.address,
      headers: [
        'CACHE-CONTROL: max-age=180',
        'EXT:',
        'LOCATION: http://' + receiver.address + ':60006' + location,
        'ST: urn:schemas-denon-com:device:AiosDevice:1',
        'USN: uuid:00000000-0000-0000-0000-000000000000::urn:schemas-denon-com:device:AiosDevice:1',
      ],
    });
    const home = await start(receiver);
    const information = home.find('TV').getService(Service.AccessoryInformation);
    assert.equal(information.getCharacteristic(Characteristic.Manufacturer).value, 'Denon');
    assert.equal(information.getCharacteristic(Characteristic.Model).value, 'Denon AVR-X1600H');
    assert.equal(information.getCharacteristic(Characteristic.FirmwareRevision).value, '1.544.240');
  });
});
