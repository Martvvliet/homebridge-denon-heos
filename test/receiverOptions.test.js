/*
 * What the settings screen reads from a receiver, with recordings of real ones. Sources: see test/README.md.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { findDevices, findReceivers, readReceiverOptions } from '../dist/denon/receiverOptions.js';
import FakeHeos from './helpers/fakeHeos.js';
import FakeReceiver from './helpers/fakeReceiver.js';
import { hostnames, newAddress, serve, ssdpDevices } from './helpers/network.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };
import recordings from './fixtures/input-recordings.json' with { type: 'json' };

const protocol = protocols.find(entry => entry.model === 'AVR-4520');
const log = { info() {}, warn() {}, error() {}, debug() {}, trace() {} };

const description = readFileSync(new URL('fixtures/AVR-X1600H-description.xml', import.meta.url), 'utf8');

function receiverWith(pages) {
  const receiver = new FakeReceiver(protocol);
  receiver.pages = pages;
  return receiver;
}

const names = inputs => Object.fromEntries(inputs.map(({ inputID, name }) => [inputID, name]));
const visible = inputs => inputs.filter(({ hidden }) => !hidden).map(({ inputID }) => inputID);

describe('Options of a receiver', { concurrency: true }, () => {
  it('from 2016: zones, names, hidden inputs and HEOS Favorites', async () => {
    const receiver = await receiverWith(recordings['AVC-X3700H']).listenHttp(8080);
    const heos = new FakeHeos({ address: receiver.address });
    /* 3.2: these three characters are encoded in an answer */
    heos.stations = ['Radio 1', 'Jazz %26 <Blues>', '100%25 Hits'];
    await heos.listen();
    hostnames.set('options.test', receiver.address);

    const options = await readReceiverOptions('options.test');
    assert.equal(options.model, 'AVC-X3700H');
    assert.equal(options.ip, receiver.address);
    assert.equal(options.control, 'HTTP on port 8080');
    assert.equal(options.heos, true);
    assert.deepEqual(options.favorites, ['Radio 1', 'Jazz & <Blues>', '100% Hits']);
    assert.equal(options.allZones, true);
    assert.deepEqual(options.zones.map(({ zone }) => zone), [1, 2]);
    const [{ inputs }, second] = options.zones;
    const { BD, MPLAY, NET, 'SAT/CBL': cable } = names(inputs);
    assert.deepEqual([BD, MPLAY, NET, cable], ['BD Player', 'Apple TV', 'HEOS Music', 'CBL/SAT']);
    assert.deepEqual(visible(inputs).sort(), ['BD', 'BT', 'MPLAY', 'NET', 'TUNER', 'TV']);
    assert.equal(names(second.inputs).SOURCE, 'Same as main zone');
    assert.deepEqual(receiver.commands, [], 'reading changes nothing');
  });

  it('from 2010: the inputs of the main zone', async () => {
    const receiver = await receiverWith(recordings['AVR-3312']).listenHttp(80);
    const options = await readReceiverOptions(receiver.address);
    assert.equal(options.control, 'HTTP on port 80');
    assert.equal(options.heos, false);
    assert.equal(options.allZones, false);
    const [{ zone, inputs }] = options.zones;
    assert.equal(zone, 1);
    assert.equal(names(inputs).GAME, 'GAME1');
    assert.deepEqual(inputs.filter(({ hidden }) => hidden).map(({ inputID }) => inputID), ['HDRADIO']);
    assert.ok(!('SOURCE' in names(inputs)));
  });

  it('only Telnet: it answers, but tells no inputs', async () => {
    const receiver = await new FakeReceiver(protocol).listenTelnet();
    const { control, zones, allZones } = await readReceiverOptions(receiver.address);
    assert.deepEqual({ control, zones, allZones }, { control: 'Telnet', zones: [], allZones: false });
  });

  it('are still there without a HEOS account', async () => {
    const receiver = await receiverWith(recordings['AVC-X3700H']).listenHttp(8080);
    await new FakeHeos({ address: receiver.address }).listen();
    const { heos, favorites } = await readReceiverOptions(receiver.address);
    assert.deepEqual({ heos, favorites }, { heos: true, favorites: [] });
  });

  it('say what is wrong if there is no receiver', async () => {
    await assert.rejects(readReceiverOptions('does-not-exist.invalid'), /"does-not-exist.invalid" is not known/);
    const address = newAddress();
    await assert.rejects(readReceiverOptions(address), new RegExp(`No receiver answers on ${address}`));
  });

  it('are offered for receivers on the network, not for HEOS speakers', async () => {
    const page = readFileSync(new URL('fixtures/AVR-X1600H-description.xml', import.meta.url), 'utf8');
    const add = async description => {
      const address = newAddress();
      await serve(createServer((_, response) => response.end(description)), address, 60006);
      ssdpDevices.push({ address, headers: [`LOCATION: http://${address}:60006/upnp.xml`, 'SERVER: Denon'] });
      return address;
    };
    const ip = await add(page);
    await add(page.replace(/<modelName>[^<]*/, '<modelName>HEOS 1'));
    hostnames.set('Denon-AVR-X1600H.local', ip);

    const [receiver, ...others] = await findReceivers(log);
    assert.deepEqual(others, []);
    assert.equal(receiver.ip, ip);
    assert.equal(receiver.model, 'AVR-X1600H');
    assert.equal(receiver.host, 'denon-avr-x1600h.local');

    const speakers = (await findDevices(log)).filter(({ speaker }) => speaker);
    assert.deepEqual(speakers.map(({ model }) => model), ['HEOS 1']);
  });

  /* Assumed: a speaker describes itself like the receiver of the recording, with its own model */
  describe('tell a HEOS speaker from a receiver', { concurrency: true }, () => {
    const device = async ({ model, heos = true, prepare }) => {
      const receiver = new FakeReceiver(protocol);
      const { address } = receiver;
      if (heos) {
        const fake = new FakeHeos({ address });
        fake.stations = ['Radio 1'];
        await fake.listen();
      }
      if (model) {
        await serve(createServer((_, response) => response.end(description.replace(/<modelName>[^<]*/, `<modelName>${model}`))), address, 60006);
      }
      await prepare?.(receiver);
      return readReceiverOptions(address);
    };

    for (const model of ['HEOS 3', 'Denon HEOS 7', 'Denon Home 150']) {
      it(`${model} is a speaker, with its HEOS Favorites`, async () => {
        const options = await device({ model });
        assert.equal(options.kind, 'speaker');
        assert.equal(options.control, undefined);
        assert.deepEqual(options.favorites, ['Radio 1']);
      });
    }

    it('a receiver with HEOS is a receiver, through HTTP and Telnet', async () => {
      const web = await device({ model: 'Denon AVR-X1600H', prepare: receiver => receiver.listenHttp(8080) });
      const telnet = await device({ model: 'Denon AVR-X1600H', prepare: receiver => receiver.listenTelnet() });
      assert.deepEqual([web.kind, telnet.kind], ['receiver', 'receiver']);
    });

    it('a receiver in standby, with only HEOS awake, is not a speaker', async () => {
      const { kind, model } = await device({ model: 'Denon AVR-X1600H' });
      assert.deepEqual({ kind, model }, { kind: 'unsure', model: 'AVR-X1600H' });
    });

    it('is not certain without a model, for a HEOS AVR, or if a speaker has Telnet', async () => {
      const options = await Promise.all([device({}), device({ model: 'HEOS AVR' }),
        device({ model: 'HEOS 3', prepare: receiver => receiver.listenTelnet() })]);
      assert.deepEqual(options.map(({ kind }) => kind), ['unsure', 'unsure', 'unsure']);
    });

    it('a speaker without HEOS connection is not accepted', async () => {
      await assert.rejects(device({ model: 'HEOS 3', heos: false }), /No receiver answers/);
    });
  });
});
