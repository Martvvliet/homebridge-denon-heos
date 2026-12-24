/*
 * HEOS in HomeKit: a receiver with both its own control and HEOS, seen from the Home app.
 * The connection itself is tested in heosClient.test.js.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import FakeHeos from './helpers/fakeHeos.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';

const { On, RemoteKey, Volume, Mute } = Characteristic;
const protocols = JSON.parse(readFileSync(new URL('./fixtures/denon-protocol.json', import.meta.url)));
const protocol = protocols.find(entry => entry.model === 'AVR-X2000');

async function start(config, { heos: withHeos = true, input = 'NET' } = {}) {
  const receiver = new FakeReceiver(protocol);
  receiver.zones['1'].input = input;
  await receiver.listenHttp(8080);
  const heos = new FakeHeos({ address: receiver.address });
  if (withHeos) {
    await heos.listen();
  }
  const ip = receiver.address;
  const entries = Object.fromEntries(Object.entries(config).map(([key, value]) =>
    [key, Array.isArray(value) ? value.map(entry => ({ ip, port: 8080, ...entry })) : value]));
  const home = new Homebridge(entries);
  if (withHeos && (config.heos || config.heosControl)) {
    await eventually(() => assert.ok([...heos.sockets.values()].includes(true)));
  }
  const heosSent = text => heos.commands.some(command => command.includes(text));
  return { receiver, heos, home, heosSent, sw: name => home.device(name, Service.Switch) };
}

const tv = [{ name: 'Receiver', inputs: [{ inputID: 'NET', name: 'Music' }] }];

describe('HEOS in HomeKit', { concurrency: true }, () => {
  it('is not used without a HEOS setting', async () => {
    const { heos, home } = await start({ devices: tv });
    await home.waitForAccessories(1);
    await sleep(1500);
    assert.equal(heos.connections, 0);
  });

  it('shows a change of volume and mute right away, not at the next poll', async () => {
    const { receiver, heos, home } = await start({ heos: true, pollInterval: 60, devices: tv });
    await home.waitForAccessories(1);
    await eventually(async () => assert.equal(await home.speaker('Receiver').get(Volume), 40));
    receiver.zones['1'].volume = 25;
    receiver.zones['1'].mute = true;
    /* The HEOS level is another number on purpose: the receiver itself decides */
    heos.event('player_volume_changed', 'pid=1&level=90&mute=on');
    await eventually(async () => {
      assert.equal(await home.speaker('Receiver').get(Volume), 25);
      assert.equal(await home.speaker('Receiver').get(Mute), true);
    }, 2000);
  });

  describe('remote', { concurrency: true }, () => {
    const remote = async options => {
      const all = await start({ heos: true, devices: tv }, options);
      await all.home.waitForAccessories(1);
      await eventually(() => assert.equal(all.home.accessories[0].getService(Service.Television).getCharacteristic(Characteristic.Active).value, 1));
      return { ...all, press: key => all.home.tv('Receiver').set(RemoteKey, key) };
    };

    it('controls HEOS while the receiver plays network music', async () => {
      const { receiver, heos, heosSent, press } = await remote();
      await press(RemoteKey.PLAY_PAUSE);
      assert.equal(heos.state[1].play, 'play');
      await press(RemoteKey.PLAY_PAUSE);
      assert.equal(heos.state[1].play, 'pause');
      await press(RemoteKey.NEXT_TRACK);
      await press(RemoteKey.PREVIOUS_TRACK);
      assert.ok(heosSent('player/play_next') && heosSent('player/play_previous'));
      assert.ok(!receiver.commands.some(({ command }) => command.startsWith('NS')));
    });

    it('controls the receiver itself on another input', async () => {
      const { receiver, heosSent, press } = await remote({ input: 'CD' });
      await press(RemoteKey.NEXT_TRACK);
      assert.ok(receiver.sent('NS9D'));
      assert.ok(!heosSent('play_next'));
    });

    it('controls the receiver itself if HEOS can not be reached', async () => {
      const { receiver, press } = await remote({ heos: false });
      await press(RemoteKey.NEXT_TRACK);
      assert.ok(receiver.sent('NS9D'));
    });
  });

  describe('music switch', { concurrency: true }, () => {
    it('plays and pauses', async () => {
      const { heos, sw } = await start({ heosControl: [{ name: 'Music' }] });
      await sw('Music').set(On, true);
      assert.equal(heos.state[1].play, 'play');
      assert.equal(await sw('Music').get(On), true);
      await sw('Music').set(On, false);
      assert.equal(heos.state[1].play, 'pause');
      assert.equal(await sw('Music').get(On), false);
    });

    it('follows the HEOS app', async () => {
      const { heos, sw } = await start({ heosControl: [{ name: 'Music' }] });
      heos.setPlay(1, 'play');
      await eventually(async () => assert.equal(await sw('Music').get(On), true), 1000);
      heos.setPlay(1, 'stop');
      await eventually(async () => assert.equal(await sw('Music').get(On), false), 1000);
    });

    it('gives an error in HomeKit if HEOS can not be reached', async () => {
      const { sw } = await start({ heosControl: [{ name: 'Music' }] }, { heos: false });
      await assert.rejects(sw('Music').set(On, true));
    });
  });

  describe('favorite switch', { concurrency: true }, () => {
    it('starts the station and goes off again, without stopping the music', async () => {
      const { heos, heosSent, sw, home } = await start({ heosControl: [{ name: 'Radio', favorite: 2 }] });
      await sw('Radio').set(On, true);
      assert.ok(heosSent('browse/play_preset?pid=1&preset=2'));
      const shown = home.find('Radio').getService(Service.Switch).getCharacteristic(On);
      assert.equal(shown.value, true);
      await eventually(() => assert.equal(shown.value, false), 2000);
      await sw('Radio').set(On, false);
      assert.equal(heos.state[1].play, 'play');
    });

    it('goes off again, also if the station starts slowly', async () => {
      const { heos, sw, home } = await start({ heosControl: [{ name: 'Radio', favorite: 2 }] });
      /* If music already plays, there is no change of HEOS that would also switch it off */
      heos.setPlay(1, 'play');
      await sleep(200);
      heos.presetDelay = 1500;
      await sw('Radio').set(On, true);
      const shown = home.find('Radio').getService(Service.Switch).getCharacteristic(On);
      await eventually(() => assert.equal(shown.value, false), 2000);
    });

    it('gives an error if the favorite does not exist', async () => {
      const { sw } = await start({ heosControl: [{ name: 'Radio', favorite: 9 }] });
      await assert.rejects(sw('Radio').set(On, true));
    });
  });

  it('skips a wrong favorite and a second switch with the same name', async () => {
    const { home } = await start({ heosControl: [{ name: 'Wrong', favorite: 'first' }, { name: 'Good', favorite: 1 }, { name: 'Good', favorite: 2 }] });
    assert.deepEqual(home.accessories.map(accessory => accessory.displayName), ['Good']);
    assert.ok(home.log.some(line => line.startsWith('error') && line.includes('Wrong')));
  });

  it('accepts "true" as text in a config that is written by hand', async () => {
    const { heos } = await start({ heos: 'true', devices: tv });
    assert.equal(heos.connections, 1);
  });

  it('keeps saved HEOS switches', async () => {
    const first = await start({ heosControl: [{ name: 'Music' }] });
    const saved = first.home.accessories;
    const { address: ip } = first.receiver;
    const home = new Homebridge({ heosControl: [{ name: 'Music', ip, port: 8080 }] }, saved);
    assert.deepEqual(home.removed, []);
    assert.deepEqual(home.accessories, []);
  });
});
