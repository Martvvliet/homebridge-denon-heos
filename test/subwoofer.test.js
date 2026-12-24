/*
 * The switch that turns the subwoofer down to -12 dB. In Denon's documents CVSW 50 is 0 dB and
 * CVSW 38 is -12 dB, see test/README.md for this and for the recorded answer of AppCommand.xml.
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
const controls = ['http', 'telnet'];

const levelCommands = receiver => receiver.commands.map(entry => entry.command).filter(command => /^CV(?!\?)/.test(command));
const levelRequests = receiver => receiver.httpRequests.filter(({ form }) => form === 'AppCommand.xml').length;
const warnings = home => home.log.filter(line => line.startsWith('warn') && line.includes('did not change the level'));

/* `setup` changes the receiver before the plugin starts */
async function start(control, { entry = {}, setup = () => {}, cached = [], receiver = new FakeReceiver(protocol), wait = true } = {}) {
  if (!receiver.started) {
    receiver.levelPage = 'playing';
    setup(receiver);
    await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());
    receiver.started = true;
  }
  const home = new Homebridge({ receivers: [{
    name: 'Room', host: receiver.address, port: control === 'http' ? '80' : 'telnet',
    subwooferControl: [{ name: 'Subwoofer', ...entry }],
    switches: [{ name: 'Power', pollAllInput: true }],
  }] }, cached);
  const accessory = home.find('Subwoofer') ?? cached.find(({ displayName }) => displayName === 'Subwoofer');
  const on = accessory.getService(Service.Switch).getCharacteristic(On);
  const sw = { get: () => on.handleGetRequest(), set: value => on.handleSetRequest(value), shown: () => on.value };
  if (wait) {
    /* The receiver gets 10 seconds to start, and until then the switch only remembers what it must do */
    await sleep(11500);
  }
  return { receiver, home, sw, accessory };
}

describe('Subwoofer', { concurrency: true }, () => {
  it('follows the steps of the receiver, and does not see off as a level', async () => {
    const { receiver, sw } = await start('telnet', { setup: receiver => {
      receiver.subwoofers = { SW: -11.5 };
    } });
    receiver.receive('CVSW DOWN', 'remote');
    await eventually(() => assert.equal(sw.shown(), false));
    receiver.receive('CVSW UP', 'remote');
    await eventually(() => assert.equal(sw.shown(), true));
    receiver.receive('CVSW 00', 'remote');
    /* Longer than a poll, that tells it too */
    await sleep(2500);
    assert.equal(sw.shown(), true);
    assert.deepEqual(receiver.undocumented, []);
  });

  for (const control of controls) {
    describe(control, { concurrency: true }, () => {
      it('goes down to -12 dB, and back to the level it had, with half steps', async () => {
        const { receiver, sw, home } = await start(control, { setup: receiver => {
          receiver.subwoofers = { SW: -2.5 };
        } });
        assert.equal(await sw.get(), true);
        await sw.set(false);
        await eventually(() => assert.deepEqual(levelCommands(receiver), ['CVSW 38']));
        /* After the next polls, so this is what the receiver tells */
        await sleep(2500);
        assert.equal(sw.shown(), false);
        await sw.set(true);
        await eventually(() => assert.deepEqual(levelCommands(receiver), ['CVSW 38', 'CVSW 475']));
        assert.equal(receiver.levels().SW, -2.5);
        await sleep(2500);
        assert.equal(sw.shown(), true);
        assert.deepEqual(warnings(home), []);
        assert.deepEqual(receiver.undocumented, []);
      });

      it('follows a change on the receiver, and never goes back to -12 dB', async () => {
        const { receiver, sw } = await start(control, { entry: { normalLevel: '1.5' } });
        receiver.levels().SW = -12;
        await eventually(() => assert.equal(sw.shown(), false));
        await sw.set(false);
        await sw.set(true);
        await eventually(() => assert.equal(receiver.levels().SW, 1.5));
        receiver.levels().SW = 4;
        await sleep(2500);
        /* It is already up, so the level of the user stays */
        await sw.set(true);
        await sleep(300);
        assert.deepEqual(levelCommands(receiver), ['CVSW 38', 'CVSW 515']);
        assert.equal(sw.shown(), true);
      });

      it('goes back to the old level, also if it is asked before the receiver answers', async () => {
        const { receiver, sw } = await start(control, { setup: receiver => {
          receiver.subwoofers = { SW: 2 };
          receiver.commandDelay = 300;
        } });
        await Promise.all([sw.set(false), sleep(50).then(() => sw.set(true))]);
        await eventually(() => assert.deepEqual(levelCommands(receiver), ['CVSW 38', 'CVSW 52']));
        assert.equal(receiver.levels().SW, 2);
        await sleep(2500);
        assert.equal(sw.shown(), true);
      });

      it('remembers the level after a restart', async () => {
        const first = await start(control, { setup: receiver => {
          receiver.subwoofers = { SW: 3 };
        } });
        await first.sw.set(false);
        await sleep(300);
        first.home.emit('shutdown');
        /* Only what Homebridge can write to a file */
        first.accessory.context = JSON.parse(JSON.stringify(first.accessory.context));
        const { sw, receiver } = await start(control, { receiver: first.receiver, cached: first.home.accessories });
        assert.equal(sw.shown(), false);
        await sw.set(true);
        await eventually(() => assert.equal(receiver.levels().SW, 3));
      });

      it('keeps the levels of the inputs apart', async () => {
        const { receiver, sw } = await start(control, { setup: receiver => {
          receiver.subwoofersOfInput = { [protocol.inputs[0]]: { SW: 3 }, [protocol.inputs[1]]: { SW: -5 } };
        } });
        const [one, two] = protocol.inputs;
        const levels = () => [one, two].map(input => receiver.subwoofersOfInput[input].SW);
        await sw.set(false);
        await sleep(2500);
        receiver.zones['1'].input = two;
        await eventually(() => assert.equal(sw.shown(), true));
        assert.deepEqual(levels(), [-12, -5], 'changes another input');
        await sleep(1500);
        await sw.set(false);
        await eventually(() => assert.deepEqual(levels(), [-12, -12]));
        await sw.set(true);
        await eventually(() => assert.deepEqual(levels(), [-12, -5]));
        receiver.zones['1'].input = one;
        await eventually(() => assert.equal(sw.shown(), false));
        await sw.set(true);
        await eventually(() => assert.deepEqual(levels(), [3, -5]));
      });

      it('changes a second subwoofer only if the receiver tells about it', async () => {
        const { receiver, sw } = await start(control, { setup: receiver => {
          receiver.subwoofers = { SW: 1, SW2: -4 };
        } });
        await sw.set(false);
        await eventually(() => assert.deepEqual(receiver.levels(), { SW: -12, SW2: -12 }));
        await sleep(2500);
        assert.equal(sw.shown(), false);
        await sw.set(true);
        await eventually(() => assert.deepEqual(receiver.levels(), { SW: 1, SW2: -4 }));
      });

      it('shows the real level if the receiver ignores the command, and tells why once', async () => {
        const { receiver, sw, home } = await start(control, { setup: receiver => {
          receiver.ignoresLevels = true;
        } });
        for (let i = 0; i < 2; i++) {
          await sw.set(false);
          assert.equal(await sw.get(), false);
          await eventually(() => assert.equal(sw.shown(), true));
        }
        assert.equal(warnings(home).length, 1);
        assert.deepEqual(levelCommands(receiver), ['CVSW 38', 'CVSW 38'], 'sends it again by itself');
      });

      it('can still go back to the old level if the receiver ignored that the first time', async () => {
        const { receiver, sw } = await start(control, { setup: receiver => {
          receiver.subwoofers = { SW: 6 };
        } });
        await sw.set(false);
        await sleep(2500);
        receiver.ignoresLevels = true;
        await sw.set(true);
        await eventually(() => assert.equal(sw.shown(), false));
        receiver.ignoresLevels = false;
        await sw.set(true);
        await eventually(() => assert.equal(receiver.levels().SW, 6));
      });

      it('sends nothing while the zone is off, and does it once when it is on', async () => {
        const { receiver, home, sw } = await start(control, { setup: receiver => {
          receiver.zones['1'].power = false;
          receiver.subwoofers = { SW: 2 };
        }, wait: false });
        await sleep(2500);
        await sw.set(false);
        assert.equal(await sw.get(), false);
        await sleep(1500);
        assert.deepEqual(levelCommands(receiver), []);
        await home.device('Power', Service.Switch).set(On, true);
        await eventually(() => assert.equal(receiver.levels().SW, -12), 14000);
        const switchedOn = receiver.commands.find(({ command }) => /PowerOn|^PWON|^ZMON/.test(command));
        const lowered = receiver.commands.find(({ command }) => command === 'CVSW 38');
        assert.ok(lowered.time - switchedOn.time > 9000, 'the receiver is still starting');

        /* Another time off and on: the user turned it up in the meantime, and that stays */
        await sw.set(true);
        await eventually(() => assert.equal(receiver.levels().SW, 2));
        await home.device('Power', Service.Switch).set(On, false);
        await sleep(2500);
        await home.device('Power', Service.Switch).set(On, true);
        await sleep(12500);
        assert.deepEqual(levelCommands(receiver), ['CVSW 38', 'CVSW 52']);
      });
    });
  }

  it('remembers the wish after a restart, and only the last one counts', async () => {
    const { receiver, home, sw, accessory } = await start('http', { setup: receiver => {
      receiver.zones['1'].power = false;
    }, wait: false });
    await sw.set(true);
    await sw.set(false);
    home.emit('shutdown');
    accessory.context = JSON.parse(JSON.stringify(accessory.context));
    const second = await start('http', { receiver, cached: home.accessories, wait: false });
    assert.equal(await second.sw.get(), false);
    await second.sw.set(true);
    receiver.zones['1'].power = true;
    await sleep(13000);
    assert.deepEqual(levelCommands(receiver), [], 'it was never down, so there is nothing to turn up');
  });

  it('gives an error in HomeKit if the command fails', async () => {
    const { receiver, sw } = await start('telnet');
    receiver.sockets.forEach(socket => socket.destroy());
    await sleep(200);
    await assert.rejects(() => sw.set(false));
    assert.equal(await sw.get(), true);
  });

  for (const [name, levelPage] of [['has no AppCommand page', undefined], ['does not know the question', 'unknown']]) {
    it(`stops asking if the receiver ${name}, and shows what was sent`, async () => {
      const { receiver, sw, home } = await start('http', { entry: { normalLevel: -3 }, setup: receiver => {
        receiver.levelPage = levelPage;
      } });
      assert.equal(levelRequests(receiver), 3);
      await sw.set(false);
      await sleep(3500);
      assert.equal(sw.shown(), false);
      assert.equal(receiver.levels().SW, -12);
      await sw.set(true);
      await sleep(2500);
      assert.equal(sw.shown(), true);
      assert.equal(receiver.levels().SW, -3);
      assert.equal(levelRequests(receiver), 3);
      assert.deepEqual(warnings(home), []);
      assert.equal(home.log.filter(line => line.startsWith('error')).length, 0);
      assert.equal(await home.device('Power', Service.Switch).get(On), true, 'the missing page is seen as a receiver that is off');
    });
  }

  it('without a playing signal shows what was sent, and corrects it when the receiver tells the level', async () => {
    const { receiver, sw, home } = await start('http', { setup: receiver => {
      receiver.levelPage = 'idle';
      receiver.ignoresLevels = true;
    } });
    await sw.set(false);
    await sleep(3500);
    assert.equal(sw.shown(), false);
    assert.equal(warnings(home).length, 0);
    assert.ok(levelRequests(receiver) > 8, 'stops asking, but this receiver does have the page');
    receiver.levelPage = 'playing';
    await eventually(() => assert.equal(sw.shown(), true));
    assert.equal(warnings(home).length, 1);
  });

  it('does not see a subwoofer that the sound mode Direct switched off (CVSW 00) as a level', async () => {
    const { receiver, sw } = await start('telnet', { setup: receiver => {
      receiver.subwoofers = { SW: 2 };
    } });
    const execute = receiver.execute;
    receiver.execute = command => command === 'CV?' ? ['CVFL 50', 'CVFR 50', 'CVSW 00', 'CVEND'] : execute.call(receiver, command);
    receiver.event('CVSW 00');
    await sleep(1500);
    assert.equal(sw.shown(), true);
    await sw.set(false);
    await sw.set(true);
    await eventually(() => assert.equal(receiver.levels().SW, 2));
  });

  for (const control of controls) {
    it(`asks for no levels without this switch, through ${control}`, async () => {
      const receiver = new FakeReceiver(protocol);
      receiver.levelPage = 'playing';
      await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());
      const home = new Homebridge({ receivers: [{
        name: 'Room', host: receiver.address, port: control === 'http' ? '80' : 'telnet', devices: [{ name: 'TV', inputs: [] }],
      }] });
      await home.waitForAccessories(1);
      await eventually(async () => assert.equal(await home.tv('TV').get(Active), 1), 10000);
      receiver.event('CVSW 45');
      await sleep(2500);
      assert.equal(levelRequests(receiver), 0);
      assert.ok(!receiver.commands.some(({ command }) => command.startsWith('CV')));
    });
  }

  it('keeps its id and stays a switch, next to accessories with the same name', async () => {
    const receivers = host => [{
      name: 'Room', id: '192.168.1.45', host,
      subwooferControl: [{ name: 'Same' }], switches: [{ name: 'Same', inputID: 'CD' }], heosControl: [{ name: 'Same' }],
    }];
    const ids = host => new Homebridge({ receivers: receivers(host) }).accessories.map(accessory => accessory.UUID);
    const [first, second] = [ids(newAddress()), ids(newAddress())];
    assert.equal(new Set(first).size, 3);
    assert.deepEqual(first, second);
  });

  it('is kept by the settings screen, with the name that the plugin gives it', () => {
    const convert = subwooferControl => convertConfig({ receivers: [{ name: 'Room', host: 'denon.local', subwooferControl }] }).receivers[0].subwooferControl;
    assert.deepEqual(convert([{ name: 'Bass', normalLevel: -2 }, {}]), [{ name: 'Bass', normalLevel: -2 }, { name: 'Subwoofer' }]);
    const home = new Homebridge({ receivers: [{ name: 'Room', host: newAddress(), subwooferControl: [{}] }] });
    assert.deepEqual(home.accessories.map(({ displayName }) => displayName), ['Subwoofer']);
  });

  it('uses 0 dB if the normal level can not be used', async () => {
    for (const [normalLevel, warned] of [['loud', true], [-12, true], [13, true], [-11.5, false], [0, false], ['', true]]) {
      const home = new Homebridge({ receivers: [{ name: 'Room', host: newAddress(), subwooferControl: [{ name: 'Subwoofer', normalLevel }] }] });
      assert.equal(home.accessories.length, 1);
      assert.equal(home.log.some(line => line.startsWith('warn') && line.includes('normal level')), warned, String(normalLevel));
    }
  });
});
