/*
 * The sleep timer as a slider. In Denon's documents from 2010 on it is SLP001 to SLP120, always with three digits,
 * SLPOFF cancels it and SLP? asks for it. Zone 2 and 3 have the same with Z2 and Z3 in front, see test/README.md.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { convertConfig } from '../homebridge-ui/public/convert.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { newAddress } from './helpers/network.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const protocol = protocols.find(entry => entry.model === 'AVR-X2000');
const TYPES = {
  fan: { service: Service.Fanv2, on: Characteristic.Active, level: Characteristic.RotationSpeed, yes: 1, no: 0 },
  bulb: { service: Service.Lightbulb, on: Characteristic.On, level: Characteristic.Brightness, yes: true, no: false },
};

const timerCommands = receiver => receiver.commands.map(entry => entry.command).filter(command => /SLP(?!\?)/.test(command));
const questions = receiver => receiver.commands.map(entry => entry.command).filter(command => /SLP\?/.test(command));

function slider(accessory, type = 'fan') {
  const { service, on, level, yes, no } = TYPES[type];
  const characteristic = kind => accessory.getService(service).getCharacteristic(kind);
  return {
    turnOn: () => characteristic(on).handleSetRequest(yes),
    turnOff: () => characteristic(on).handleSetRequest(no),
    slide: minutes => characteristic(level).handleSetRequest(minutes),
    read: async () => [await characteristic(on).handleGetRequest() === yes, await characteristic(level).handleGetRequest()],
    shown: () => [characteristic(on).value === yes, characteristic(level).value],
  };
}

async function start(control, { entry = {}, setup = () => {}, cached = [], receiver, wait = true } = {}) {
  if (!receiver) {
    receiver = new FakeReceiver(protocol);
    setup(receiver);
    await (control === 'http' ? receiver.listenHttp(80) : receiver.listenTelnet());
  }
  const home = new Homebridge({ receivers: [{
    name: 'Room', host: receiver.address, port: control === 'http' ? '80' : 'telnet',
    sleepTimer: [{ name: 'Sleep', ...entry }],
    switches: [{ name: 'Power', pollAllInput: true }, { name: 'Power 2', pollAllInput: true, zone: 2 }],
  }] }, cached);
  const accessory = home.find('Sleep') ?? cached.find(({ displayName }) => displayName === 'Sleep');
  const powerSwitch = home.find('Power') ?? cached.find(({ displayName }) => displayName === 'Power');
  const power = powerSwitch.getService(Service.Switch).getCharacteristic(Characteristic.On);
  await eventually(() => assert.equal(power.value, receiver.zones[1].power));
  if (wait && receiver.zones[1].power) {
    /* The receiver gets 10 seconds to start, and until then the plugin only remembers the minutes */
    await sleep(11000);
  }
  return { receiver, home, accessory, power, timer: slider(accessory, entry.controlType) };
}

describe('Sleep timer', { concurrency: true }, () => {
  for (const control of ['http', 'telnet']) {
    describe(control, { concurrency: true }, () => {
      for (const type of ['fan', 'bulb']) {
        it(`${type}: 1% is 1 minute, always with three digits, and off cancels`, async () => {
          const { receiver, timer } = await start(control, { entry: { controlType: type } });
          assert.deepEqual(await timer.read(), [false, 30]);
          const expected = [];
          for (const [minutes, command] of [[1, 'SLP001'], [45, 'SLP045'], [100, 'SLP100']]) {
            await timer.slide(minutes);
            expected.push(command);
            await eventually(() => assert.deepEqual(timerCommands(receiver), expected));
            assert.deepEqual(await timer.read(), [true, minutes]);
          }
          await timer.turnOff();
          await eventually(() => assert.deepEqual(timerCommands(receiver), [...expected, 'SLPOFF']));
          assert.deepEqual(await timer.read(), [false, 100]);
          /* 0% is off too */
          await timer.slide(20);
          await timer.slide(0);
          await eventually(() => assert.deepEqual(timerCommands(receiver).slice(-2), ['SLP020', 'SLPOFF']));
          assert.deepEqual(await timer.read(), [false, 20]);
          assert.deepEqual(receiver.undocumented, []);
        });
      }

      it('sends one command if on and the minutes come together, in any order', async () => {
        const { receiver, timer } = await start(control);
        await Promise.all([timer.turnOn(), timer.slide(40)]);
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['SLP040']));
        await Promise.all([timer.slide(50), timer.turnOn()]);
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['SLP040', 'SLP050']));
        await Promise.all([timer.slide(50), timer.turnOff()]);
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['SLP040', 'SLP050', 'SLPOFF']));
      });

      it('switching on uses 30 minutes, and later the last choice, also after a restart', async () => {
        const { receiver, timer, home } = await start(control);
        await timer.turnOn();
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['SLP030']));
        await timer.slide(15);
        await timer.turnOff();
        home.emit('shutdown');
        const again = await start(control, { receiver, cached: home.accessories });
        assert.deepEqual(again.home.accessories, []);
        assert.deepEqual(await again.timer.read(), [false, 15]);
        await again.timer.turnOn();
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['SLP030', 'SLP015', 'SLPOFF', 'SLP015']));
      });

      it('goes off when the zone goes off, and keeps the other zone', async () => {
        const { receiver, timer } = await start(control);
        await timer.slide(10);
        await eventually(() => assert.equal(receiver.sleep[1], 10));
        receiver.zones[2].power = false;
        await sleep(2500);
        assert.deepEqual(timer.shown(), [true, 10]);
        receiver.zones[1].power = false;
        await eventually(() => assert.deepEqual(timer.shown(), [false, 10]));
      });

      it('zone 2 has its own timer', async () => {
        const { receiver, timer } = await start(control, { entry: { zone: 2 } });
        await timer.slide(5);
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['Z2SLP005']));
        await timer.turnOff();
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['Z2SLP005', 'Z2SLPOFF']));
        assert.deepEqual(receiver.undocumented, []);
      });

      it('is not sent to a receiver that stays off, and goes off again', async () => {
        const { receiver, timer, home } = await start(control, { setup: receiver => {
          receiver.zones[1].power = false;
          receiver.zones[2].power = false;
        } });
        await timer.turnOn();
        assert.deepEqual(await timer.read(), [true, 30]);
        await eventually(() => assert.deepEqual(timer.shown(), [false, 30]), 12000);
        assert.ok(home.log.some(line => line.includes('not started, because the receiver is off')));
        await timer.turnOff();
        assert.deepEqual(timerCommands(receiver), []);
        assert.equal(receiver.zones[1].power, false);
      });

      it('a scene can switch the receiver on and start the timer', async () => {
        const { receiver, timer, power } = await start(control, { setup: receiver => {
          receiver.zones[1].power = false;
          receiver.zones[2].power = false;
        } });
        await timer.slide(25);
        await power.handleSetRequest(true);
        /* The receiver gets time to start */
        await sleep(5000);
        assert.deepEqual(timerCommands(receiver), []);
        assert.deepEqual(timer.shown(), [true, 25]);
        await eventually(() => assert.deepEqual(timerCommands(receiver), ['SLP025']), 9000);
        await sleep(2500);
        assert.deepEqual(timer.shown(), [true, 25]);
      });

      it('waits after a start of the plugin, and can be cancelled in that time', async () => {
        const { receiver, timer } = await start(control, { wait: false });
        await timer.slide(35);
        assert.deepEqual(await timer.read(), [true, 35]);
        await timer.turnOff();
        assert.deepEqual(await timer.read(), [false, 35]);
        await timer.slide(20);
        await eventually(() => assert.equal(receiver.sleep[1], 20), 12000);
        assert.ok(!timerCommands(receiver).includes('SLP035'));
        await eventually(async () => assert.deepEqual(await timer.read(), [true, 20]));
      });

      it('shows No Response if the receiver does not get the command', async () => {
        const { receiver, timer, home } = await start(control);
        if (control === 'http') {
          receiver.pages['formiPhoneAppDirect.xml'] = 'Error 403: Forbidden';
        } else {
          receiver.sockets.forEach(socket => socket.destroy());
          await sleep(200);
        }
        await assert.rejects(timer.slide(10));
        assert.ok(home.log.some(line => line.startsWith('error Sleep:')));
      });
    });
  }

  it('Telnet: follows the receiver, also above 100 minutes', async () => {
    const { receiver, timer } = await start('telnet');
    receiver.sleep[1] = 60;
    await eventually(() => assert.deepEqual(timer.shown(), [true, 60]));
    receiver.sleep[1] = 59;
    await eventually(() => assert.deepEqual(timer.shown(), [true, 59]));
    receiver.sleep[1] = 120;
    await eventually(() => assert.deepEqual(timer.shown(), [true, 100]));
    receiver.sleep[1] = 0;
    /* The last choice in HomeKit comes back */
    await eventually(() => assert.deepEqual(timer.shown(), [false, 30]));
    receiver.event('SLP090');
    await eventually(() => assert.deepEqual(timer.shown(), [true, 90]));
    assert.deepEqual(timerCommands(receiver), []);
  });

  it('Telnet: only asks for zones with a sleep timer', async () => {
    const { receiver } = await start('telnet', { entry: { zone: 2 } });
    await eventually(() => assert.ok(questions(receiver).length > 1));
    assert.ok(questions(receiver).every(command => command === 'Z2SLP?'));
  });

  it('HTTP: sends no questions, and shows the last choice in HomeKit', async () => {
    const { receiver, timer } = await start('http');
    await timer.slide(30);
    receiver.sleep[1] = 0;
    await sleep(3500);
    assert.deepEqual(timer.shown(), [true, 30]);
    assert.deepEqual(questions(receiver), []);
  });

  it('HTTP: goes off when the time is over, if the receiver stays on', async t => {
    const { timer } = await start('http');
    const real = globalThis.setTimeout;
    /* 1 minute and the extra one take 2 seconds here */
    t.mock.method(globalThis, 'setTimeout', (handler, time, ...values) => real(handler, time === 120000 ? 2000 : time, ...values));
    await timer.slide(1);
    assert.deepEqual(timer.shown(), [true, 1]);
    await eventually(() => assert.deepEqual(timer.shown(), [false, 1]));
  });

  it('the type can change without a new accessory', async () => {
    const first = await start('http');
    first.home.emit('shutdown');
    const { home, accessory, timer, receiver } = await start('http', {
      receiver: first.receiver, cached: first.home.accessories, entry: { controlType: 'bulb' },
    });
    assert.deepEqual(home.accessories, []);
    assert.equal(accessory.getService(Service.Fanv2), undefined);
    await timer.slide(12);
    await eventually(() => assert.deepEqual(timerCommands(receiver), ['SLP012']));
  });

  it('mistakes in the config are reported, and the settings screen keeps the timer', () => {
    const home = new Homebridge({ receivers: [{ name: 'Room', host: newAddress(), port: '80', sleepTimer: [
      { name: 'Wrong', controlType: 'speaker' }, {}, { name: 'Lamp', controlType: 'BULB', zone: 9 },
    ] }] });
    assert.equal(home.find('Wrong'), undefined);
    assert.ok(home.log.some(line => line.startsWith('error') && line.includes('"Wrong"') && line.includes('fan or bulb')));
    assert.ok(home.find('Sleep Timer').getService(Service.Fanv2));
    assert.ok(home.find('Lamp').getService(Service.Lightbulb));
    const config = { receivers: [{ name: 'Room', host: 'denon.local', sleepTimer: [{ name: 'Sleep', zone: 2 }] }] };
    assert.deepEqual(convertConfig(structuredClone(config)).receivers[0].sleepTimer, config.receivers[0].sleepTimer);
  });
});
