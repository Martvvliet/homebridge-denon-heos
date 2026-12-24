/*
 * Buttons for the sound modes. The commands of each model come from Denon's documents, see
 * fixtures/sound-modes.json. That HTTP takes the same commands is not documented.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import FakeReceiver from './helpers/fakeReceiver.js';
import { newAddress } from './helpers/network.js';
import { convertConfig } from '../homebridge-ui/public/convert.js';
import { COMMON_SOUND_MODES, OTHER_SOUND_MODES } from '../homebridge-ui/public/soundModes.js';
import { Homebridge, Service, Characteristic, eventually, sleep } from './helpers/homebridge.js';
import protocols from './fixtures/denon-protocol.json' with { type: 'json' };
import documents from './fixtures/sound-modes.json' with { type: 'json' };

const { On } = Characteristic;
const protocol = protocols.find(entry => entry.model === 'AVR-4520');
const documented = [...new Set(documents.flatMap(document => document.soundModes))].sort();
const button = mode => ({ name: `${mode} Sound`, mode });

/* The power switch shows when the plugin knows the state of the receiver */
async function start({ model = 'AVR-4520', control = 'http', soundModes = [button('MOVIE')], ...lists } = {}) {
  const { soundModes: modes } = documents.find(document => document.model === model);
  const receiver = new FakeReceiver({ ...protocol, soundModes: modes });
  await (control === 'http' ? receiver.listenHttp(8080) : receiver.listenTelnet());
  const switches = [{ name: 'Power', pollAllInput: true }, { name: 'Power 2', zone: 2, pollAllInput: true }];
  const home = new Homebridge({ receivers: [{ name: 'Room', host: receiver.address, soundModes, switches, ...lists }] });
  const sw = name => home.device(name, Service.Switch);
  await eventually(async () => {
    assert.equal(await sw('Power').get(On), true);
    assert.equal(await sw('Power 2').get(On), true);
  }, 15000);
  /* What HomeKit was told, without asking for it */
  const shown = name => home.find(name).getService(Service.Switch).getCharacteristic(On).value;
  const sent = () => receiver.commands.map(({ command }) => command).filter(command => /^MS./.test(command) && !command.endsWith('?'));
  return { receiver, home, sw, shown, sent, press: name => sw(name).set(On, true) };
}

describe('Sound modes', { concurrency: true }, () => {
  for (const { model, soundModes } of documents) {
    for (const control of ['http', 'telnet']) {
      it(`${model} understands every documented mode through ${control}`, async () => {
        const { receiver, press, sent } = await start({ model, control, soundModes: soundModes.map(button) });
        for (const mode of soundModes) {
          await press(`${mode} Sound`);
        }
        await eventually(() => assert.deepEqual(sent(), soundModes.map(mode => `MS${mode}`)));
        assert.deepEqual(receiver.undocumented, []);
      });
    }
  }

  it('can be chosen exactly if a document has them, in the settings screen and in the schema too', () => {
    assert.deepEqual(Object.keys({ ...COMMON_SOUND_MODES, ...OTHER_SOUND_MODES }).sort(), documented);
    const schema = JSON.parse(readFileSync(new URL('../config.schema.json', import.meta.url), 'utf8'));
    const { mode } = schema.schema.properties.receivers.items.properties.soundModes.items.properties;
    assert.deepEqual(mode.oneOf.flatMap(option => option.enum).sort(), documented);
    const home = new Homebridge({ receivers: [{ name: 'Room', host: newAddress(), soundModes: documented.map(button) }] });
    assert.equal(home.accessories.length, documented.length);
  });

  it('give no button if none is chosen', async () => {
    const { home, sent } = await start({ soundModes: [] });
    assert.deepEqual(home.accessories.map(accessory => accessory.displayName), ['Power', 'Power 2']);
    assert.deepEqual(sent(), []);
  });

  it('go off again a second after a press', async () => {
    const { sw, shown, press, sent } = await start();
    assert.equal(shown('MOVIE Sound'), false);
    await press('MOVIE Sound');
    assert.equal(shown('MOVIE Sound'), true);
    assert.equal(await sw('MOVIE Sound').get(On), false);
    await sleep(700);
    /* A second press starts the time again */
    await press('MOVIE Sound');
    await sleep(700);
    assert.equal(shown('MOVIE Sound'), true);
    await eventually(() => assert.equal(shown('MOVIE Sound'), false), 1000);
    await sw('MOVIE Sound').set(On, false);
    assert.deepEqual(sent(), ['MSMOVIE', 'MSMOVIE'], 'switching off sends nothing');
  });

  for (const control of ['http', 'telnet']) {
    it(`do nothing while the main zone is off, also with zone 2 on, through ${control}`, async () => {
      const { receiver, sw, shown, press, sent } = await start({ control });
      await sw('Power').set(On, false);
      await press('MOVIE Sound');
      await eventually(() => assert.equal(shown('MOVIE Sound'), false), 1500);
      await sleep(300);
      assert.deepEqual(sent(), []);
      assert.deepEqual([receiver.zones['1'].power, receiver.zones['2'].power], [false, true]);
    });
  }

  it('do not mix up their answers with the input, power or volume', async () => {
    const { receiver, home, press } = await start({ control: 'telnet', volumeControl: [{ name: 'Volume' }], switches: [
      { name: 'Power', pollAllInput: true }, { name: 'Power 2', zone: 2, pollAllInput: true }, { name: 'Input', inputID: protocol.inputs[0] }] });
    await press('MOVIE Sound');
    receiver.event('MSDOLBY D+PL2X C', 'MSVIDEO GAME', 'MSALL ZONE STEREO');
    await sleep(300);
    assert.equal(await home.device('Input', Service.Switch).get(On), true);
    assert.equal(await home.bulb('Volume').get(Characteristic.Brightness), 40);
  });

  it('give an error if the receiver can not be reached, go off, and work again after it', async () => {
    const { receiver, home, shown, press, sent } = await start();
    receiver.commandStatus = 500;
    await assert.rejects(press('MOVIE Sound'));
    await eventually(() => assert.equal(shown('MOVIE Sound'), false), 1500);
    assert.ok(home.log.some(line => line.startsWith('error') && line.includes('MOVIE Sound')));
    receiver.commandStatus = 200;
    await press('MOVIE Sound');
    assert.deepEqual(sent(), ['MSMOVIE']);
  });

  it('keep their ids, and go off after a restart', () => {
    const make = (soundModes, cached) => new Homebridge({ receivers: [{ name: 'Room', host: '192.168.1.45', soundModes }] }, cached);
    const saved = make([{ name: 'Film', mode: 'MOVIE' }, { name: 'Radio', mode: 'STEREO' }]).accessories;
    /* Another id means that users lose the rooms and automations of a button */
    assert.deepEqual(saved.map(accessory => accessory.UUID), ['1e325abd-027c-4e49-bd9d-b6de23e3777c', 'fa587197-71db-4de8-843f-28f71bf44622']);
    /* Homebridge stopped just after a press */
    saved[0].getService(Service.Switch).getCharacteristic(On).updateValue(true);
    const home = make([{ name: 'Film', mode: 'MUSIC' }], saved);
    assert.deepEqual(home.accessories, []);
    assert.deepEqual(home.removed.map(accessory => accessory.displayName), ['Radio']);
    assert.equal(saved[0].getService(Service.Switch).getCharacteristic(On).value, false);
  });

  it('report mistakes in the config', async () => {
    const { home, press, sent } = await start({
      soundModes: [{ name: 'Wrong', mode: 'CONCERT' }, { name: 'None' }, { name: 'Lower', mode: ' pure  direct ' }],
    });
    assert.deepEqual(home.accessories.map(accessory => accessory.displayName).filter(name => !name.startsWith('Power')), ['Lower']);
    const reported = text => home.log.some(line => line.startsWith('error') && line.includes(text));
    assert.ok(reported('"Wrong" has an unknown mode: CONCERT'));
    assert.ok(reported('"None" has no mode'));
    await press('Lower');
    assert.deepEqual(sent(), ['MSPURE DIRECT']);
  });

  it('are kept by the settings screen, and enough to start the plugin', () => {
    const receivers = [{ name: 'Room', host: 'denon.local', id: 'denon.local', soundModes: [button('STEREO')] }];
    assert.deepEqual(convertConfig({ receivers }).receivers, receivers);
    assert.ok(!new Homebridge({ receivers }).log.some(line => line.includes('Nothing is selected')));
  });
});
