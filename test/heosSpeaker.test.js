/*
 * A HEOS speaker without a receiver, seen from the Home app. What is expected comes from Denon's
 * HEOS CLI Protocol Specification 1.14. No test was done with a real speaker.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { parseConfig } from '../dist/config.js';
import FakeHeos from './helpers/fakeHeos.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { hostnames, newAddress, serve } from './helpers/network.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { On, Brightness, Active, RotationSpeed } = Characteristic;

const player = (name, pid, ip, more) => ({ name, pid, model: 'HEOS 3', version: '1.505.140', ip, network: 'wifi', lineout: 0, ...more });

/** The other player is first in the list, so taking the first one is always wrong */
function fakeSpeaker(address = newAddress()) {
  return new FakeHeos({ address, players: [player('Bedroom', 7, '192.0.2.250'), player('Kitchen', -8, address)] });
}

const accessories = {
  volumeControl: [{ name: 'Volume', volumeLimit: 60 }],
  heosControl: [{ name: 'Music' }, { name: 'Radio', favorite: 2 }],
};

async function start(entry = accessories, { heos = fakeSpeaker(), listen = true, cached } = {}) {
  if (listen) {
    await heos.listen();
  }
  const home = new Homebridge({ receivers: [{ name: 'Kitchen', type: 'heos', host: heos.address, ...entry }] }, cached);
  const connected = () => eventually(() => assert.ok([...heos.sockets.values()].includes(true)));
  if (listen) {
    await connected();
  }
  /* The value HomeKit was told, without asking for it */
  const shown = (name, service, type) => home.find(name).getService(service).getCharacteristic(type).value;
  return {
    heos, home, connected, own: heos.state[-8], other: heos.state[7], sw: name => home.device(name, Service.Switch), bulb: home.bulb('Volume'),
    level: () => shown('Volume', Service.Lightbulb, Brightness), sound: () => shown('Volume', Service.Lightbulb, On),
    music: () => shown('Music', Service.Switch, On),
  };
}

const untouched = { play: 'stop', volume: 30, mute: 'off' };

describe('HEOS speaker without a receiver', { concurrency: true }, () => {
  it('shows its volume, mute and music right after the start', async () => {
    const heos = fakeSpeaker();
    heos.state[-8] = { play: 'play', volume: 17, mute: 'on' };
    const { level, sound, music } = await start(accessories, { heos });
    assert.deepEqual([level(), sound(), music()], [17, false, true]);
    assert.deepEqual(heos.undocumented, []);
  });

  it('reads the volume and mute before it asks for events (2.1.1)', async () => {
    const { heos } = await start();
    assert.deepEqual(heos.commands, [
      'heos://system/register_for_change_events?enable=off',
      'heos://player/get_players',
      'heos://player/get_play_state?pid=-8',
      'heos://player/get_volume?pid=-8',
      'heos://player/get_mute?pid=-8',
      'heos://system/register_for_change_events?enable=on',
    ]);
  });

  it('is never searched on the ports of a receiver', async () => {
    const heos = fakeSpeaker();
    const attempts = [];
    for (const port of [23, 80, 8080]) {
      await serve(createServer(socket => {
        attempts.push(port);
        socket.destroy();
      }), heos.address, port);
    }
    const { home, bulb } = await start(accessories, { heos });
    await bulb.set(Brightness, 20);
    /* Longer than the time between two searches for a receiver */
    await sleep(11000);
    assert.deepEqual(attempts, []);
    assert.equal(heos.connections, 1);
    assert.ok(!home.log.some(line => line.startsWith('error') || line.startsWith('warn')), home.log.join('\n'));
  });

  it('sets the volume of this speaker only', async () => {
    const { bulb, own, other, heos } = await start();
    await bulb.set(Brightness, 42);
    assert.equal(own.volume, 42);
    assert.equal(heos.commands.at(-1), 'heos://player/set_volume?pid=-8&level=42');
    assert.deepEqual(other, untouched);
  });

  it('respects the volume limit, and shows it in HomeKit', async () => {
    const { bulb, own, level } = await start();
    await bulb.set(Brightness, 100);
    assert.equal(own.volume, 60);
    await eventually(() => assert.equal(level(), 60), 2000);
    /* HEOS has nothing to report now, as the volume stays the same */
    await bulb.set(Brightness, 90);
    await eventually(() => assert.equal(level(), 60), 2000);
  });

  it('goes up to 100 without a limit, not to the 98 of a receiver', async () => {
    const { bulb, own } = await start({ volumeControl: [{ name: 'Volume' }] });
    await bulb.set(Brightness, 100);
    assert.equal(own.volume, 100);
  });

  it('mutes when the bulb or fan is turned off', async () => {
    const { bulb, own, home } = await start({ volumeControl: [{ name: 'Volume' }, { name: 'Fan', controlType: 'fan' }] });
    await bulb.set(On, false);
    assert.equal(own.mute, 'on');
    await bulb.set(On, true);
    assert.equal(own.mute, 'off');
    const fan = home.device('Fan', Service.Fanv2);
    await fan.set(Active, 0);
    assert.equal(own.mute, 'on');
    await fan.set(RotationSpeed, 12);
    assert.equal(own.volume, 12);
  });

  it('follows the HEOS app, and ignores other speakers', async () => {
    const { heos, level, sound, music } = await start();
    heos.setSound(-8, { volume: 55 });
    heos.setPlay(-8, 'play');
    await eventually(() => assert.deepEqual([level(), sound(), music()], [55, true, true]), 1000);
    heos.setSound(-8, { mute: 'on' });
    heos.setPlay(-8, 'pause');
    await eventually(() => assert.deepEqual([level(), sound(), music()], [55, false, false]), 1000);
    heos.setSound(7, { volume: 99, mute: 'on' });
    heos.setSound(-8, { mute: 'off' });
    await eventually(() => assert.deepEqual([level(), sound()], [55, true]), 1000);
  });

  it('plays, pauses and starts a favorite', async () => {
    const { heos, own, other, sw } = await start();
    await sw('Music').set(On, true);
    assert.equal(own.play, 'play');
    await sw('Music').set(On, false);
    assert.equal(own.play, 'pause');
    await sw('Radio').set(On, true);
    assert.ok(heos.commands.includes('heos://browse/play_preset?pid=-8&preset=2'));
    assert.equal(own.play, 'play');
    assert.deepEqual(other, untouched);
  });

  it('is off and gives errors while it can not be reached, and reads everything again after that', async () => {
    const { heos, connected, bulb, own, sw, level, sound } = await start();
    assert.equal(sound(), true);
    heos.dropConnections();
    await eventually(() => assert.equal(sound(), false), 1000);
    await assert.rejects(bulb.set(Brightness, 20));
    await assert.rejects(bulb.set(On, true));
    await assert.rejects(sw('Music').set(On, true));
    Object.assign(own, { volume: 11, mute: 'off' });
    await connected();
    await eventually(() => assert.deepEqual([level(), sound()], [11, true]), 1000);
    assert.equal(heos.connections, 2);
  });

  it('keeps its accessories if it is off when Homebridge starts, and works later', async () => {
    const first = await start();
    const saved = first.home.accessories.slice();
    const heos = fakeSpeaker();
    const entry = { ...accessories, id: first.heos.address };
    const { home } = await start(entry, { heos, listen: false, cached: saved });
    assert.deepEqual([home.accessories, home.removed], [[], []]);
    const volume = saved.find(({ displayName }) => displayName === 'Volume').getService(Service.Lightbulb).getCharacteristic(Brightness);
    await assert.rejects(volume.handleSetRequest(20));
    await heos.listen();
    await eventually(() => volume.handleSetRequest(20), 10000);
    assert.equal(heos.state[-8].volume, 20);
  });

  it('controls nothing if it is not clear which player it is', async () => {
    const address = newAddress();
    const cases = {
      'two without address': [player('One', 7), player('Two', -8)],
      'another address': [player('One', 7, '192.0.2.250')],
      'several rooms at one address': [player('One', 7, address), player('Two', -8, address)],
    };
    for (const [name, players] of Object.entries(cases)) {
      const heos = new FakeHeos({ address: name === 'several rooms at one address' ? address : newAddress(), players });
      const { home, bulb, sw } = await start(accessories, { heos });
      await assert.rejects(bulb.set(Brightness, 20), name);
      await assert.rejects(sw('Music').set(On, true), name);
      assert.ok(Object.values(heos.state).every(state => state.volume === 30 && state.play === 'stop'), name);
      assert.ok(home.log.some(line => line.startsWith('warn') && line.includes('which player is this speaker')), name);
    }
  });

  it('is off if HEOS does not list it anymore', async () => {
    const { heos, bulb, sound } = await start();
    const [bedroom, kitchen] = heos.players;
    heos.players = [bedroom];
    heos.event('players_changed');
    await eventually(() => assert.equal(sound(), false), 1000);
    await assert.rejects(bulb.set(Brightness, 20));
    heos.players = [bedroom, kitchen];
    heos.event('players_changed');
    await eventually(() => assert.equal(sound(), true), 1000);
  });

  it('still plays music if HEOS does not tell the volume', async () => {
    const heos = fakeSpeaker();
    heos.hasVolume = false;
    const { sw, own } = await start(accessories, { heos });
    await sw('Music').set(On, true);
    assert.equal(own.play, 'play');
  });

  it('works with a hostname', async () => {
    const heos = fakeSpeaker();
    hostnames.set('kitchen.test', heos.address);
    heos.players[1].ip = '127.0.0.1';		/* where the simulated network really connects to */
    const { bulb, own } = await start({ ...accessories, host: 'kitchen.test' }, { heos });
    await bulb.set(Brightness, 33);
    assert.equal(own.volume, 33);
  });

  describe('config', { concurrency: true }, () => {
    const parse = receivers => {
      const messages = [];
      const write = level => message => messages.push(`${level} ${message}`);
      const log = { info: write('info'), warn: write('warn'), error: write('error'), debug() {}, trace() {} };
      return { config: parseConfig({ platform: 'DenonAVR', ...(Array.isArray(receivers) ? { receivers } : receivers) }, log), messages };
    };
    const host = '192.168.1.60';

    it('ignores what needs a receiver, with one message', async () => {
      const { config, messages } = parse([{ name: 'Kitchen', type: 'heos', host, port: 80, heos: true, devices: [{ name: 'TV' }],
        switches: [{ name: 'Power', pollAllInput: true }], volumeControl: [{ name: 'Volume', zone: 2 }] }]);
      assert.deepEqual([config.devices, config.switches, config.receivers.size, config.heosReceivers.size], [[], [], 0, 0]);
      assert.equal(config.volumeControls[0].zone, 1);
      assert.deepEqual([...config.heosSpeakers], [host]);
      assert.equal(messages.length, 1);
      assert.match(messages[0], /^warn HEOS speaker "Kitchen" .*Ignored: devices, switches\./);
    });

    it('is a receiver without the type, also with only HEOS switches', () => {
      for (const type of [undefined, '', 'receiver', 'Receiver']) {
        const { config, messages } = parse([{ name: 'Old', type, host, heosControl: [{ name: 'Music' }] }]);
        assert.deepEqual([[...config.receivers.keys()], [...config.heosReceivers], config.heosSpeakers.size], [[host], [host], 0]);
        assert.deepEqual(messages, []);
      }
    });

    it('reports an unknown type, and a device that is both', () => {
      const unknown = parse([{ name: 'Kitchen', type: 'sonos', host, ...accessories }]);
      assert.equal(unknown.config.heosSpeakers.size + unknown.config.receivers.size, 0);
      assert.match(unknown.messages.join(), /^error .*unknown type: sonos/);
      const both = parse({ switches: [{ name: 'Power', ip: host, pollAllInput: true }], receivers: [{ name: 'Kitchen', type: 'heos', host, ...accessories }] });
      assert.deepEqual([both.config.heosSpeakers.size, both.config.receivers.size, both.config.volumeControls.length], [0, 1, 0]);
      assert.match(both.messages.join(), /^error .*both a receiver and a HEOS speaker/);
    });
  });

  it('works next to a receiver, that is never controlled as a speaker', async () => {
    const receiver = await new FakeReceiver(protocols.find(entry => entry.model === 'AVR-X2000')).listenHttp(8080);
    const own = await new FakeHeos({ address: receiver.address }).listen();
    const heos = await fakeSpeaker().listen();
    const home = new Homebridge({ receivers: [
      { name: 'Living Room', host: receiver.address, heos: true, volumeControl: [{ name: 'Receiver volume' }] },
      { name: 'Kitchen', type: 'heos', host: heos.address, volumeControl: [{ name: 'Speaker volume' }] },
    ] });
    await eventually(() => home.bulb('Receiver volume').set(Brightness, 25), 10000);
    await eventually(() => home.bulb('Speaker volume').set(Brightness, 35));
    assert.equal(receiver.zones['1'].volume, 25);
    assert.equal(heos.state[-8].volume, 35);
    assert.ok(!own.commands.some(command => /volume|mute/.test(command)), 'the volume of a receiver never goes through HEOS');
  });

  it('keeps the ids of HEOS switches that were set up before this type existed', async () => {
    const { home, heos } = await start({ heosControl: [{ name: 'Music' }] });
    const before = new Homebridge({ receivers: [{ name: 'Kitchen', host: heos.address, heosControl: [{ name: 'Music' }] }] });
    assert.equal(before.accessories[0].UUID, home.accessories[0].UUID);
  });
});
