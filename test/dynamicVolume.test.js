/*
 * The switch for Dynamic Volume. Denon's documents from 2012 on have PSDYNVOL LIT, MED, HEV and OFF, and the question
 * PSDYNVOL ?. The owner's manuals say that every input has its own setting. See test/README.md for the sources.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { convertConfig } from '../homebridge-ui/public/convert.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { newAddress } from './helpers/network.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const { On, Active } = Characteristic;
const protocol = protocols.find(entry => entry.model === 'AVR-X2000');
const [one, two] = protocol.inputs;
const controls = ['http', 'telnet'];

const all = receiver => receiver.commands.map(entry => entry.command).filter(command => command.startsWith('PSDYNVOL'));
const sent = receiver => all(receiver).filter(command => command !== 'PSDYNVOL ?');
const problems = home => home.log.filter(line => /^(warn|error)/.test(line));

/* `setup` changes the receiver before the plugin starts */
async function start(control, { entry = {}, setup = () => {}, cached = [], receiver = new FakeReceiver(protocol), wait = true } = {}) {
  if (!receiver.started) {
    setup(receiver);
    await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());
    receiver.started = true;
  }
  const home = new Homebridge({ receivers: [{
    name: 'Room', host: receiver.address, port: control === 'http' ? '80' : 'telnet',
    dynamicVolume: [{ name: 'Night', ...entry }],
    switches: [{ name: 'Power', pollAllInput: true }],
  }] }, cached);
  const accessory = home.find('Night') ?? cached.find(({ displayName }) => displayName === 'Night');
  const on = accessory.getService(Service.Switch).getCharacteristic(On);
  const sw = { get: () => on.handleGetRequest(), set: value => on.handleSetRequest(value), shown: () => on.value };
  if (wait) {
    /* The receiver gets 10 seconds to start, and until then the switch only remembers what it must do */
    await sleep(11500);
  }
  return { receiver, home, sw, accessory };
}

describe('Dynamic Volume', { concurrency: true }, () => {
  for (const control of controls) {
    describe(control, { concurrency: true }, () => {
      for (const [strength, code] of [['light', 'LIT'], ['medium', 'MED'], ['heavy', 'HEV'], [undefined, 'MED'], ['Heavy', 'HEV']]) {
        it(`goes on with strength ${strength}, and off`, async () => {
          const { receiver, sw, home } = await start(control, { entry: { strength } });
          assert.equal(await sw.get(), false);
          await sw.set(true);
          await eventually(() => assert.equal(receiver.dynamicVolume[one], code));
          await sleep(2500);
          assert.equal(sw.shown(), true);
          await sw.set(false);
          await eventually(() => assert.equal(receiver.dynamicVolume[one], 'OFF'));
          await sleep(2500);
          assert.equal(sw.shown(), false);
          assert.deepEqual(sent(receiver), [`PSDYNVOL ${code}`, 'PSDYNVOL OFF']);
          assert.deepEqual(receiver.undocumented, []);
          assert.deepEqual(problems(home), []);
        });
      }

      it('keeps the settings of the inputs apart', async () => {
        const { receiver, sw } = await start(control);
        await sw.set(true);
        await eventually(() => assert.equal(receiver.dynamicVolume[one], 'MED'));
        await sleep(1500);
        receiver.zones['1'].input = two;
        await eventually(() => assert.equal(sw.shown(), false));
        await sleep(1500);
        assert.deepEqual(sent(receiver), ['PSDYNVOL MED'], 'changes another input');
        receiver.zones['1'].input = one;
        await eventually(() => assert.equal(sw.shown(), true));
      });

      it('sends nothing while the zone is off, and does it once when it is on', async () => {
        const { receiver, home, sw } = await start(control, { setup: receiver => {
          receiver.zones['1'].power = false;
        }, wait: false });
        await sleep(2500);
        await sw.set(true);
        assert.equal(await sw.get(), true);
        await sleep(1500);
        assert.deepEqual(all(receiver), []);
        assert.equal(receiver.zones['1'].power, false, 'switches the receiver on');
        await home.device('Power', Service.Switch).set(On, true);
        await eventually(() => assert.equal(receiver.dynamicVolume[one], 'MED'), 14000);
        const switchedOn = receiver.commands.find(({ command }) => /PowerOn|^PWON|^ZMON/.test(command));
        const changed = receiver.commands.find(({ command }) => command === 'PSDYNVOL MED');
        assert.ok(changed.time - switchedOn.time > 9000, 'the receiver is still starting');

        await home.device('Power', Service.Switch).set(On, false);
        await sleep(2500);
        await home.device('Power', Service.Switch).set(On, true);
        await sleep(12500);
        assert.deepEqual(sent(receiver), ['PSDYNVOL MED']);
      });

      it('remembers its state and the wish after a restart, and only the last wish counts', async () => {
        const first = await start(control);
        await first.sw.set(true);
        await sleep(300);
        first.home.emit('shutdown');
        /* Only what Homebridge can write to a file */
        const save = () => {
          first.accessory.context = JSON.parse(JSON.stringify(first.accessory.context));
        };
        save();
        const { receiver } = first;
        const second = await start(control, { receiver, cached: first.home.accessories });
        assert.equal(second.sw.shown(), true);

        receiver.zones['1'].power = false;
        await sleep(2500);
        await second.sw.set(true);
        await second.sw.set(false);
        second.home.emit('shutdown');
        save();
        const third = await start(control, { receiver, cached: first.home.accessories, wait: false });
        assert.equal(await third.sw.get(), false);
        receiver.zones['1'].power = true;
        await eventually(() => assert.equal(receiver.dynamicVolume[one], 'OFF'), 14000);
        assert.deepEqual(sent(receiver), ['PSDYNVOL MED', 'PSDYNVOL OFF']);
      });

      it('asks for nothing without this switch', async () => {
        const receiver = new FakeReceiver(protocol);
        await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());
        const home = new Homebridge({ receivers: [{
          name: 'Room', host: receiver.address, port: control === 'http' ? '80' : 'telnet', devices: [{ name: 'TV', inputs: [] }],
        }] });
        await home.waitForAccessories(1);
        await eventually(async () => assert.equal(await home.tv('TV').get(Active), 1), 10000);
        await sleep(2500);
        assert.deepEqual(all(receiver), []);
      });
    });
  }

  it('shows the real state through Telnet, with any strength', async () => {
    const { receiver, sw } = await start('telnet', { setup: receiver => {
      receiver.dynamicVolume = { [one]: 'HEV' };
    } });
    assert.equal(sw.shown(), true);
    receiver.dynamicVolume[one] = 'OFF';
    await eventually(() => assert.equal(sw.shown(), false));
    receiver.execute('PSDYNVOL LIT');
    /* What a receiver sends by itself after a change */
    receiver.event('PSDYNVOL LIT');
    await eventually(() => assert.equal(sw.shown(), true), 500);
    assert.deepEqual(sent(receiver), []);
  });

  it('sees the strengths of receivers from before 2012 as on', async () => {
    const { receiver, sw } = await start('telnet');
    const { execute } = receiver;
    receiver.execute = command => command === 'PSDYNVOL ?' ? ['PSDYNVOL NGT'] : execute.call(receiver, command);
    await eventually(() => assert.equal(sw.shown(), true));
  });

  it('goes back through Telnet if the receiver ignores the command, like in the sound mode Direct', async () => {
    const { receiver, sw } = await start('telnet', { setup: receiver => {
      receiver.ignoresDynamicVolume = true;
    } });
    await sw.set(true);
    await eventually(() => assert.equal(sw.shown(), false));
    assert.deepEqual(sent(receiver), ['PSDYNVOL MED'], 'sends it again by itself');
  });

  it('shows what was last chosen in HomeKit through HTTP, without a Telnet connection', async () => {
    const { receiver, sw } = await start('http');
    await receiver.listenTelnet();
    await sw.set(true);
    receiver.dynamicVolume[one] = 'OFF';
    await sleep(3500);
    assert.equal(sw.shown(), true);
    assert.equal(receiver.sockets.size, 0);
    assert.deepEqual(all(receiver), ['PSDYNVOL MED']);
  });

  it('gives an error in HomeKit if the command fails', async () => {
    const { receiver, sw } = await start('telnet');
    receiver.sockets.forEach(socket => socket.destroy());
    await sleep(200);
    await assert.rejects(() => sw.set(true));
    assert.equal(await sw.get(), false);
  });

  it('keeps its id and stays a switch, next to accessories with the same name', async () => {
    const receivers = host => [{
      name: 'Room', id: '192.168.1.45', host,
      dynamicVolume: [{ name: 'Same' }], switches: [{ name: 'Same', inputID: 'CD' }], heosControl: [{ name: 'Same' }],
    }];
    const ids = host => new Homebridge({ receivers: receivers(host) }).accessories.map(accessory => accessory.UUID);
    const [first, second] = [ids(newAddress()), ids(newAddress())];
    assert.equal(new Set(first).size, 3);
    assert.deepEqual(first, second);
  });

  it('is off by default, and is kept by the settings screen with the name that the plugin gives it', () => {
    const convert = dynamicVolume => convertConfig({ receivers: [{ name: 'Room', host: 'denon.local', dynamicVolume }] }).receivers[0].dynamicVolume;
    assert.deepEqual(convert([{ name: 'Night', strength: 'heavy' }, {}]), [{ name: 'Night', strength: 'heavy' }, { name: 'Dynamic Volume' }]);
    const names = config => new Homebridge({ receivers: [{ name: 'Room', host: newAddress(), ...config }] }).accessories.map(({ displayName }) => displayName);
    assert.deepEqual(names({ dynamicVolume: [{}] }), ['Dynamic Volume']);
    assert.deepEqual(names({}), []);
  });

  it('uses medium and warns if the strength is unknown', async () => {
    const { receiver, sw, home } = await start('http', { entry: { strength: 'loud' } });
    assert.equal(home.log.filter(line => line.startsWith('warn') && line.includes('unknown strength: loud')).length, 1);
    await sw.set(true);
    assert.deepEqual(sent(receiver), ['PSDYNVOL MED']);
  });
});
