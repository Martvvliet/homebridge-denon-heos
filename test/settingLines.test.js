/*
 * What all accessories for a setting of the receiver share, like the sound mode: the question and
 * its answers through Telnet, and what was sent last through HTTP. The commands are in Denon's
 * documents, see test/README.md.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Receiver } from '../dist/denon/receiver.js';
import { createLog } from '../dist/log.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };

const protocol = protocols.find(entry => entry.model === 'AVR-X2000');
const quiet = createLog({ info() {}, warn() {}, error() {}, debug() {} }, { debugToInfo: false, debugTrace: false });

async function start(t, control, power = true) {
  const fake = new FakeReceiver(protocol);
  fake.zones['1'].power = power;
  await (control === 'http' ? fake.listenHttp(80) : fake.listenTelnet());
  const receiver = new Receiver(fake.address, control === 'http' ? 80 : 'telnet', 500, quiet);
  t.after(() => receiver.stop());
  const lines = [];
  receiver.on('line', (line, reported) => lines.push([line, reported]));
  receiver.useZone(1);
  receiver.useSetting(1, 'MS?');
  receiver.start();
  await eventually(() => assert.equal(receiver.state(1).power, power));
  await eventually(() => assert.ok(control === 'http' ? fake.httpRequests.length > 1 : fake.sent('ZM?')));
  return { fake, receiver, lines };
}

describe('Settings of the receiver', { concurrency: true }, () => {
  it('asks through Telnet, and tells what the receiver reports', async t => {
    const { fake, lines } = await start(t, 'telnet');
    await eventually(() => assert.ok(fake.sent('MS?')));
    await eventually(() => {
      fake.event('MSSTEREO');
      assert.ok(lines.some(([line, reported]) => line === 'MSSTEREO' && reported));
    });
  });

  it('does not ask while the zone is off', async t => {
    const { fake } = await start(t, 'telnet', false);
    await sleep(2000);
    assert.ok(!fake.sent('MS?'));
  });

  it('through HTTP it asks nothing, and tells what was sent', async t => {
    const { fake, receiver, lines } = await start(t, 'http');
    await receiver.setSetting('MSSTEREO');
    assert.ok(fake.sent('MSSTEREO'));
    await sleep(1500);
    assert.ok(!fake.sent('MS?'));
    assert.deepEqual(lines, [['MSSTEREO', false]]);
  });
});
