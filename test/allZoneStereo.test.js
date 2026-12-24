/*
 * The switch for All Zone Stereo. MNZST ON and MNZST OFF are in Denon's documents from 2012 on, and MNZST?
 * in the ones of 2015 and 2019. That it ends when the main zone goes off is in the owner's manuals. See test/README.md.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { convertConfig } from '../homebridge-ui/public/convert.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { newAddress } from './helpers/network.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { On } = Characteristic;
/* It has three zones */
const protocol = protocols.find(entry => entry.model === 'AVR-4520');

/* The commands that change something, without the questions of the polls */
const changes = receiver => receiver.commands.map(entry => entry.command).filter(command => !command.endsWith('?'));
const warnings = home => home.log.filter(line => line.startsWith('warn') && line.includes('did not start All Zone Stereo'));

/* `setup` changes the receiver before the plugin starts */
async function start(control, { setup = () => {}, cached = [], receiver = new FakeReceiver(protocol), wait = true } = {}) {
  if (!receiver.started) {
    receiver.allZoneStereo.question = true;
    receiver.zones['3'].power = false;
    receiver.zones['2'].input = protocol.inputs[2];
    receiver.zones['3'].input = protocol.inputs[2];
    setup(receiver);
    await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());
    receiver.started = true;
  }
  const home = new Homebridge({ receivers: [{
    name: 'Room', host: receiver.address, port: control === 'http' ? '80' : 'telnet',
    allZoneStereo: [{ name: 'Everywhere' }],
    switches: [{ name: 'Power', pollAllInput: true }, { name: 'Zone 2', pollAllInput: true, zone: 2 }],
  }] }, cached);
  const find = name => home.find(name) ?? cached.find(({ displayName }) => displayName === name);
  const wrap = name => {
    const on = find(name).getService(Service.Switch).getCharacteristic(On);
    return { get: () => on.handleGetRequest(), set: value => on.handleSetRequest(value), shown: () => on.value };
  };
  if (wait) {
    /* The receiver gets 10 seconds to start, and until then the switch waits */
    await sleep(11500);
  }
  return { receiver, home, sw: wrap('Everywhere'), power: wrap('Power'), accessory: find('Everywhere') };
}

describe('All Zone Stereo', { concurrency: true }, () => {
  for (const control of ['http', 'telnet']) {
    describe(control, { concurrency: true }, () => {
      it('goes on and off with only its own command, and no zone goes on', async () => {
        const { receiver, home, sw } = await start(control);
        assert.equal(await sw.get(), false);
        await sw.set(true);
        await eventually(() => assert.deepEqual(changes(receiver), ['MNZST ON']));
        assert.equal(receiver.zones['2'].input, receiver.zones['1'].input);
        assert.equal(receiver.zones['3'].power, false);
        /* After the next polls */
        await sleep(2500);
        assert.equal(sw.shown(), true);
        await sw.set(false);
        await eventually(() => assert.deepEqual(changes(receiver), ['MNZST ON', 'MNZST OFF']));
        await sleep(2500);
        assert.equal(sw.shown(), false);
        assert.equal(receiver.zones['2'].power, true);
        assert.deepEqual(warnings(home), []);
        assert.deepEqual(receiver.undocumented, []);
      });

      it('goes off when the main zone goes off, also if another zone stays on', async () => {
        const { receiver, sw } = await start(control);
        await sw.set(true);
        await sleep(1500);
        receiver.receive('ZMOFF', 'front panel');
        await eventually(() => assert.equal(sw.shown(), false));
        assert.equal(receiver.zones['2'].power, true);
        receiver.receive('ZMON', 'front panel');
        await sleep(2500);
        assert.equal(sw.shown(), false, 'back on with the receiver');
      });

      it('does not switch on a receiver that is off, and goes off again', async () => {
        const { receiver, sw, home } = await start(control, { setup: receiver => {
          Object.values(receiver.zones).forEach(zone => {
            zone.power = false;
          });
        }, wait: false });
        await sleep(1500);
        await sw.set(true);
        await sleep(28_000);
        assert.equal(sw.shown(), true, 'still waits for the receiver');
        await sleep(3000);
        assert.equal(sw.shown(), false);
        /* Switched on much later: no surprise in the other rooms */
        receiver.receive('PWON', 'front panel');
        await sleep(12_000);
        assert.deepEqual(changes(receiver), ['PWON']);
        assert.deepEqual(home.log.filter(line => line.startsWith('error')), []);
      });

      it('works in a scene that also switches the receiver on', async () => {
        const { receiver, sw, power } = await start(control, { setup: receiver => {
          Object.values(receiver.zones).forEach(zone => {
            zone.power = false;
          });
        }, wait: false });
        await sleep(1500);
        await Promise.all([sw.set(true), power.set(true)]);
        await sleep(9000);
        assert.deepEqual(changes(receiver).filter(command => command.startsWith('MN')), [], 'the receiver is still starting');
        assert.equal(await sw.get(), true);
        await eventually(() => assert.ok(receiver.allZoneStereo.on));
        await sleep(1500);
        assert.equal(sw.shown(), true);
        assert.deepEqual([receiver.zones['2'].power, receiver.zones['3'].power], [false, false]);
      });

      it('can be cancelled while it waits for the receiver', async () => {
        const { receiver, sw } = await start(control, { wait: false });
        await eventually(() => assert.ok(receiver.commands.length || receiver.httpRequests.length));
        await sw.set(true);
        await sleep(500);
        await sw.set(false);
        await sleep(12_000);
        assert.ok(!receiver.sent('MNZST ON'));
        assert.equal(sw.shown(), false);
      });

      it('keeps its state after a restart', async () => {
        const first = await start(control);
        await first.sw.set(true);
        await sleep(300);
        first.home.emit('shutdown');
        /* Only what Homebridge can write to a file */
        first.accessory.context = JSON.parse(JSON.stringify(first.accessory.context));
        const { sw } = await start(control, { receiver: first.receiver, cached: first.home.accessories });
        assert.equal(sw.shown(), true);
        assert.equal(await sw.get(), true);
      });

      it('shows No Response if the command fails, and goes off again', async () => {
        const { receiver, sw } = await start(control);
        receiver.commandStatus = 500;
        receiver.sockets.forEach(socket => socket.destroy());
        await sleep(200);
        await assert.rejects(() => sw.set(true));
        await sleep(1000);
        assert.equal(sw.shown(), false);
      });
    });
  }

  it('follows the receiver through Telnet', async () => {
    const { receiver, sw } = await start('telnet');
    receiver.receive('MNZST ON', 'front panel');
    await eventually(() => assert.equal(sw.shown(), true));
    /* Without a message, so the next poll finds it */
    receiver.allZoneStereo.on = false;
    await eventually(() => assert.equal(sw.shown(), false));
    assert.deepEqual(receiver.undocumented, []);
  });

  it('shows the last choice through HTTP, as no page tells the state', async () => {
    const { receiver, sw } = await start('http');
    await sw.set(true);
    receiver.receive('MNZST OFF', 'front panel');
    await sleep(2500);
    assert.equal(sw.shown(), true);
    assert.ok(!receiver.commands.some(({ command }) => command === 'MNZST?'));
  });

  it('works through Telnet with a model that only tells changes', async () => {
    const { receiver, sw } = await start('telnet', { setup: receiver => {
      receiver.allZoneStereo.question = false;
    } });
    await sw.set(true);
    await sleep(2500);
    assert.equal(sw.shown(), true);
    receiver.receive('MNZST OFF', 'front panel');
    await eventually(() => assert.equal(sw.shown(), false));
  });

  it('goes off again if the receiver refuses, and tells why once', async () => {
    const { receiver, sw, home } = await start('telnet', { setup: receiver => {
      receiver.allZoneStereo.refuses = true;
    } });
    for (let attempt = 0; attempt < 2; attempt++) {
      await sw.set(true);
      await eventually(() => assert.equal(sw.shown(), false));
      await sleep(1500);
    }
    assert.equal(receiver.commands.filter(({ command }) => command === 'MNZST ON').length, 2);
    assert.equal(warnings(home).length, 1);
  });

  it('shows zones that the receiver itself switches on', async () => {
    const { receiver, sw, home } = await start('http', { setup: receiver => {
      receiver.zones['2'].power = false;
      receiver.allZoneStereo.startsZones = true;
    } });
    const zone = home.device('Zone 2', Service.Switch);
    assert.equal(await zone.get(On), false);
    await sw.set(true);
    await eventually(async () => assert.equal(await zone.get(On), true));
    assert.deepEqual(changes(receiver), ['MNZST ON']);
  });

  it('asks nothing without the switch, and gives every switch its own id', async () => {
    const receiver = new FakeReceiver(protocol);
    receiver.allZoneStereo.question = true;
    await receiver.listenTelnet();
    const config = { receivers: [
      { name: 'One', host: receiver.address, port: 'telnet', switches: [{ name: 'Power', pollAllInput: true }] },
      { name: 'Two', host: newAddress(), port: 'telnet', allZoneStereo: [{ name: 'Everywhere' }] },
      { name: 'Three', host: newAddress(), port: 'telnet', allZoneStereo: [{ name: 'Everywhere' }, {}] },
    ] };
    const home = new Homebridge(config);
    await eventually(() => assert.ok(receiver.commands.length > 5));
    assert.ok(!receiver.sent('MNZST?'));
    assert.deepEqual(home.accessories.map(({ displayName }) => displayName).sort(), ['All Zone Stereo', 'Everywhere', 'Everywhere', 'Power']);
    assert.equal(new Set(home.accessories.map(({ UUID }) => UUID)).size, 4);
  });

  it('moves an entry with its own address to its receiver', () => {
    const { receivers, allZoneStereo } = convertConfig({ allZoneStereo: [{ name: 'Everywhere', ip: '192.0.2.1' }] });
    assert.equal(allZoneStereo, undefined);
    assert.deepEqual(receivers[0].allZoneStereo, [{ name: 'Everywhere' }]);
    assert.equal(receivers[0].host, '192.0.2.1');
  });
});
