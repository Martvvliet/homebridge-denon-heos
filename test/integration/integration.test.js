/*
 * Tests how all parts work together: a HomeKit controller, a real Homebridge with the plugin, and fake receivers.
 * Every receiver is used from both sides, like a person with the Home app and one at the front panel.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { FakeReceiver } from './helpers/fakes.js';
import { Homebridge } from './helpers/homebridge.js';
import { HomeKitDevice } from './helpers/homekit.js';
import { allReceivers, allSpeakers, readModels, receiverConfig, speakerConfig } from './receivers.js';

/* A bridge can have 150 accessories */
const RECEIVERS_PER_BRIDGE = 7;
const VOLUME_TYPES = {
  bulb: { service: 'Lightbulb', level: 'Brightness', sound: 'On', audible: [true, 1], silent: [false, 0] },
  fan: { service: 'Fanv2', level: 'RotationSpeed', sound: 'Active', audible: [1], silent: [0] },
  speaker: { service: 'Speaker', level: 'Volume', sound: 'Mute', audible: [false, 0], silent: [true, 1] },
};
const KEYS = { up: 4, down: 5, left: 6, right: 7, select: 8, back: 9, playPause: 11, information: 15 };

const sleep = time => new Promise(resolve => setTimeout(resolve, time));

/** The plugin polls, so a change takes a moment to arrive. */
async function eventually(check, timeout = 10_000) {
  for (const end = Date.now() + timeout; ;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > end) {
        throw error;
      }
    }
    await sleep(100);
  }
}
const becomes = (read, expected, what) => eventually(async () => {
  const value = await read();
  assert.deepEqual(value, expected, `${what}: ${JSON.stringify(value)} is not ${JSON.stringify(expected)}`);
});
const becomesOneOf = (read, expected, what) => eventually(async () => {
  const value = await read();
  assert.ok(expected.includes(value), `${what}: ${value} is not ${expected.join(' or ')}`);
});

/* ONLY="HTTP 80" npm run test:integration uses only the receivers with that in their name */
const receivers = allReceivers(readModels()).filter(({ name }) => name.includes(process.env.ONLY ?? '')).map((receiver, index) =>
  ({ ...receiver, volumeType: receiver.home ? Object.keys(VOLUME_TYPES)[index % 3] : 'bulb' }));

const groups = [];
for (let start = 0; start < receivers.length; start += RECEIVERS_PER_BRIDGE) {
  groups.push(receivers.slice(start, start + RECEIVERS_PER_BRIDGE));
}

describe('HomeKit to receiver', { concurrency: true }, () => groups.forEach((group, number) => {
  describe(`Homebridge ${number + 1}`, { concurrency: 1 }, () => {
    let homebridge;
    const fakes = new Map();
    const homes = { bridge: undefined, televisions: new Map() };

    const connect = async connectOne => {
      homes.bridge = await connectOne(homes.bridge, homebridge.ports.get(homebridge.bridgeName));
      await Promise.all(group.map(async ({ name }) =>
        homes.televisions.set(name, await connectOne(homes.televisions.get(name), homebridge.ports.get(name)))));
    };

    before(async () => {
      await Promise.all(group.map(async receiver => fakes.set(receiver.name, await FakeReceiver.start(receiver))));
      homebridge = new Homebridge({ pollInterval: 1, receivers: group.map(receiver => receiverConfig(receiver, receiver.volumeType)) }, number);
      await homebridge.start(group.length);
      await connect((_, port) => HomeKitDevice.pair(port, homebridge.pin));
    });

    after(async () => {
      [homes.bridge, ...homes.televisions.values()].forEach(device => device?.close());
      await homebridge?.stop();
      homebridge?.remove();
      fakes.forEach(fake => fake.stop());
    });

    /** Everything of one receiver in HomeKit, and the receiver itself */
    function setup(receiver) {
      const { name, features, volumeType, control } = receiver;
      const config = receiverConfig(receiver, volumeType);
      const tv = (service, characteristic) => homes.televisions.get(name).item(name, service, characteristic);
      const inBridge = (...item) => homes.bridge.item(...item);
      const kind = VOLUME_TYPES[volumeType];
      /* As the receiver reports them: models from 2022 on call GAME "GAME1" */
      const reported = code => code === 'GAME' && features.inputs.includes('GAME1') ? 'GAME1' : code;
      const inputs = config.devices[0].inputs.map(input => reported(input.inputID));
      const fake = fakes.get(name);
      const power = tv('Television', 'Active');
      return {
        /** Ends when the receiver is really on. Through Telnet, a command can wait for a moment. */
        turnOn: async () => {
          await power.set(1);
          await becomes(() => fake.zone(1).power, true, 'receiver on');
        },
        fake, power, config, inputs, features, kind, inBridge,
        zones: Array.from({ length: features.zones - 1 }, (_, index) => index + 2),
        input: tv('Television', 'ActiveIdentifier'),
        key: tv('Television', 'RemoteKey'),
        volume: tv('TelevisionSpeaker', 'Volume'),
        mute: tv('TelevisionSpeaker', 'Mute'),
        volumeButton: tv('TelevisionSpeaker', 'VolumeSelector'),
        /* Quick Select */
        /* Sound modes */
        /* Sleep timer */
        /* Dynamic Volume */
        dynamicVolume: () => inBridge(`${name} Dynamic Volume`, 'Switch', 'On'),
        /* All Zone Stereo */
        everywhere: features.all_zone && inBridge(`${name} All Zones`, 'Switch', 'On'),
        level: inBridge(`${name} Volume`, kind.service, kind.level),
        sound: inBridge(`${name} Volume`, kind.service, kind.sound),
        subwoofer: inBridge(`${name} Subwoofer`, 'Switch', 'On'),
        /* A receiver with only the pages of port 80 does not tell the level, so then the one of the config is used */
        normalLevel: control === 'HTTP on port 80' ? -2 : -3,
        inputSwitch: inBridge(config.switches[0].name, 'Switch', 'On'),
        zoneSwitch: zone => inBridge(`${name} Zone ${zone} Power`, 'Switch', 'On'),
      };
    }

    const forAll = (title, body, choose = () => true) => describe(title, { concurrency: true }, () => {
      for (const receiver of group.filter(choose)) {
        test(`${receiver.name}${receiver.home ? ` (${receiver.model})` : ''}`, () => body(setup(receiver), receiver));
      }
    });

    forAll('is found and shown', async ({ config, inputs }, { name, control, host, features }) => {
      const tv = homes.televisions.get(name);
      assert.ok(homebridge.log.includes(`Using ${control} to control receiver ${host}`), `not controlled through ${control}`);
      if (features.web === 'lite' || features.web === 'full') {
        await eventually(async () => {
          assert.match(homebridge.log, new RegExp(`Receiver discovered in network: ${host}, model ${features.brand} ${features.name}`));
          assert.equal(await tv.item(name, 'AccessoryInformation', 'Model').get(), `${features.brand} ${features.name}`);
          assert.equal(await tv.item(name, 'AccessoryInformation', 'Manufacturer').get(), features.brand);
        });
      }
      const sources = tv.services(name, 'InputSource');
      assert.deepEqual(sources.map(source => HomeKitDevice.value(source, 'ConfiguredName')), config.devices[0].inputs.map(input => input.name));
      assert.equal(sources.length, inputs.length);
      const order = Buffer.from(await tv.item(name, 'Television', 'DisplayOrder').get(), 'base64');
      const identifiers = Array.from({ length: (order.length + 2) / 8 }, (_, index) => order.readUInt32LE(index * 8 + 2));
      assert.deepEqual(identifiers, sources.map(source => HomeKitDevice.value(source, 'Identifier')), 'order of the inputs');
      const others = [
        ...config.volumeControl,
        ...config.volumeButtons.flatMap(({ name }) => [{ name: `${name} Up` }, { name: `${name} Down` }]),
        ...config.switches,
        /* Quick Select */
        ...config.quickSelect,
        /* Sound modes */
        ...config.soundModes,
        /* Sleep timer */
        ...config.sleepTimer,
        /* Dynamic Volume */
        ...config.dynamicVolume,
        /* All Zone Stereo */
        ...config.allZoneStereo,
        ...config.heosControl,
        ...config.subwooferControl,
      ];
      for (const { name: accessory } of others) {
        assert.ok(homes.bridge.accessory(accessory));
      }
    });

    forAll('the Home app controls the receiver', async ({
      turnOn, fake, features, inputs, power, input, volume, mute, volumeButton, level, sound, kind, inputSwitch,
    }) => {
      const main = property => () => fake.zone(1)[property];
      await turnOn();

      for (const [index, inputID] of inputs.entries()) {
        await input.set(index + 1);
        await becomes(main('input'), inputID, 'input');
      }
      await inputSwitch.set(true);
      await becomes(main('input'), inputs[1], 'input of the switch');

      await volume.set(42);
      await becomes(main('volume'), 42, 'volume of the television');
      await volumeButton.set(0);
      await becomes(main('volume'), 42.5, 'volume button up');
      await volumeButton.set(1);
      await becomes(main('volume'), 42, 'volume button down');
      await level.set(35);
      await becomes(main('volume'), 35, 'volume accessory');
      await level.set(100);
      await becomes(main('volume'), 80, 'volume limit of the config');
      await level.set(0);
      await becomes(main('volume'), 0, 'lowest volume');
      await volume.set(30);

      await mute.set(true);
      await becomes(main('mute'), true, 'mute of the television');
      await sound.set(kind.audible[0]);
      await becomes(main('mute'), false, 'sound of the volume accessory');
      await sound.set(kind.silent[0]);
      await becomes(main('mute'), true, 'silence of the volume accessory');
      await mute.set(false);
      await becomes(main('mute'), false, 'mute off');

      await power.set(0);
      await becomes(main('power'), false, 'power off');
      assert.equal(fake.state.noSound, features.no_sound);
    });

    /* Quick Select */
    forAll('Quick Select loads what is saved on the receiver', async ({
      turnOn, fake, power, input, inputs, volume, zoneSwitch, inBridge, features, config,
    }, { name }) => {
      const button = (zone = '') => inBridge(`${name}${zone} Quick Select`, 'Switch', 'On');
      const quick = button();
      const command = `MS${features.brand === 'Marantz' ? 'SMART' : 'QUICK'}2`;
      /* What somebody saves with the buttons of the receiver */
      await turnOn();
      await fake.press('raw', `SI${inputs[2]}`);
      await fake.press('raw', 'MV335');
      await fake.press('raw', `${command} MEMORY`);
      await input.set(1);
      await volume.set(20);
      await becomes(() => fake.zone(1).volume, 20, 'volume before');

      /* After switching on, the receiver gets time to start */
      const loaded = what => eventually(() => assert.deepEqual([fake.zone(1).input, fake.zone(1).volume], [inputs[2], 33.5], what), 20_000);
      await quick.set(true);
      await becomesOneOf(quick.event, [false, 0], 'the switch goes off like a button');
      await loaded('while on');
      await becomes(input.event, 3, 'input in the Home app');
      await becomes(volume.event, 33, 'volume in the Home app');

      await input.set(1);
      await becomes(() => fake.zone(1).input, inputs[0], 'another input');
      await power.set(0);
      await becomes(() => fake.zone(1).power, false, 'off');
      await becomes(power.event, 0, 'off in the Home app');
      await quick.set(true);
      await becomes(() => fake.zone(1).power, true, 'Quick Select switches on');
      assert.equal(fake.zone(1).input, inputs[0], 'not before it had time to start');
      await loaded('after starting');
      await becomes(power.event, 1, 'on in the Home app');

      if (config.quickSelect.length > 1) {
        await zoneSwitch(2).set(true);
        await becomes(() => fake.zone(2).power, true, 'zone 2 on');
        const main = { ...fake.zone(1) };
        await fake.press('raw', `Z2${inputs[1]}`);
        await fake.press('raw', `${command.replace('MS', 'Z2').slice(0, -1)}3 MEMORY`);
        await fake.press('raw', `Z2${inputs[2]}`);
        /* Also just after switching on: it waits until the zone had time to start */
        await button(' Zone 2').set(true);
        await eventually(() => assert.equal(fake.zone(2).input, inputs[1], 'input of zone 2'), 20_000);
        assert.deepEqual([fake.zone(1).input, fake.zone(1).volume], [main.input, main.volume], 'the main zone stays the same');
        await zoneSwitch(2).set(false);
        await becomes(() => fake.zone(2).power, false, 'zone 2 off');
      }
    }, ({ features }) => features.quick[0] > 0);

    /* Sound modes */
    forAll('the sound mode buttons work', async ({ turnOn, fake, power, input, inputs, inBridge, config }, { name }) => {
      const [first, direct] = config.soundModes.map(({ name }) => inBridge(name, 'Switch', 'On'));
      const modes = () => [fake.state.chosenMode, fake.state.soundMode];
      const chosen = config.soundModes[0].mode;
      await turnOn();
      const before = fake.zone(1);
      await direct.set(true);
      await becomes(modes, ['DIRECT', 'DIRECT'], 'direct');
      await becomesOneOf(direct.event, [false, 0], 'the switch goes off like a button');
      await first.set(true);
      await becomes(() => fake.state.chosenMode, chosen, 'a mode that is reported with another name');
      assert.notEqual(fake.state.soundMode, chosen);
      await becomesOneOf(first.event, [false, 0], 'the switch goes off, whatever the receiver reports');
      await direct.set(true);
      await becomes(modes, ['DIRECT', 'DIRECT'], 'back to direct');
      await direct.set(false);
      await fake.press('soundMode', 'STEREO');
      await becomes(modes, ['STEREO', 'STEREO'], 'chosen at the receiver');
      await sleep(1500);
      for (const button of [first, direct]) {
        await becomesOneOf(button.get, [false, 0], 'a button shows no state');
      }
      assert.deepEqual(fake.zone(1), before, 'nothing else changes');
      await becomes(input.get, inputs.indexOf(before.input) + 1, `input of ${name}`);

      await power.set(0);
      await becomes(() => fake.zone(1).power, false, 'off');
      await direct.set(true);
      await becomesOneOf(direct.event, [false, 0], 'the button goes off in standby too');
      assert.deepEqual([...modes(), fake.zone(1).power], ['STEREO', 'STEREO', false], 'nothing happens in standby');
    });

    /* Sleep timer */
    forAll('the sleep timer switches the receiver off', async ({ turnOn, fake, inBridge }, { name, control }) => {
      const telnet = control === 'Telnet';
      const on = inBridge(`${name} Sleep Timer`, 'Fanv2', 'Active');
      const minutes = inBridge(`${name} Sleep Timer`, 'Fanv2', 'RotationSpeed');
      const left = () => fake.state.sleep[1];

      await turnOn();
      await minutes.set(30);
      await becomes(on.get, 1, 'shown as on');
      /* The receiver gets time to start */
      await eventually(() => assert.equal(left(), 30, 'timer of the receiver'), 20_000);

      await fake.press('later', 10);
      await becomes(left, 20, 'time left');
      if (telnet) {
        await becomes(minutes.event, 20, 'time left in the Home app');
      } else {
        await sleep(2500);
        assert.equal(await minutes.get(), 30, 'HTTP does not tell the time left');
      }
      await on.set(0);
      await becomes(left, 0, 'cancelled');
      await on.set(1);
      await becomes(left, 30, 'the last choice again');
      if (telnet) {
        await fake.press('sleep', 60);
        await becomes(minutes.event, 60, 'set at the receiver');
        await fake.press('sleep', 0);
        await becomes(on.event, 0, 'cancelled at the receiver');
      }

      await minutes.set(5);
      await becomes(left, 5, 'short timer');
      await fake.press('later', 10);
      await becomes(() => fake.zone(1).power, false, 'off at the end');
      await becomes(on.event, 0, 'no timer anymore');
      /* It never switches the receiver on */
      await on.set(1);
      await sleep(1000);
      assert.equal(fake.zone(1).power, false, 'stays off');
      await eventually(async () => assert.equal(await on.get(), 0, 'not started in standby'), 15_000);
    }, ({ features }) => features.sleep_zones.includes(1));

    /* Dynamic Volume */
    forAll('Dynamic Volume goes on and off', async ({ turnOn, fake, power, input, inputs, dynamicVolume: findSwitch }, { control }) => {
      const dynamicVolume = findSwitch();
      const strength = () => fake.state.dynamicVolume;
      await turnOn();
      await input.set(2);
      await becomes(() => fake.zone(1).input, inputs[1], 'input');
      /* The receiver gets time to start */
      await sleep(12_000);
      await dynamicVolume.set(true);
      await becomes(strength, 'HEV', 'on, with the strength of the settings');
      await dynamicVolume.set(false);
      await becomes(strength, 'OFF', 'off');

      await fake.press('dynamicVolume', 'LIT');
      await becomes(strength, 'LIT', 'changed at the receiver');
      if (control === 'Telnet') {
        await becomesOneOf(dynamicVolume.event, [true, 1], 'switched on at the receiver, with another strength');
      } else {
        await sleep(2500);
        assert.ok(!await dynamicVolume.get(), 'through HTTP, the switch shows what was chosen in HomeKit');
      }
      await dynamicVolume.set(false);
      await becomes(strength, 'OFF', 'off again');

      /* Every input has its own setting */
      await dynamicVolume.set(true);
      await becomes(strength, 'HEV', 'on for this input');
      await input.set(1);
      await becomes(strength, 'OFF', 'another input at the receiver');
      await becomesOneOf(dynamicVolume.get, [false, 0], 'still off for another input');
      await input.set(2);
      await becomes(strength, 'HEV', 'the first input at the receiver');
      await becomesOneOf(dynamicVolume.get, [true, 1], 'still on for the first input');

      await power.set(0);
      await becomes(() => fake.zone(1).power, false, 'off');
      await dynamicVolume.set(false);
      await sleep(1500);
      assert.deepEqual([strength(), fake.zone(1).power], ['HEV', false], 'nothing is sent in standby');
      await turnOn();
      await eventually(() => assert.equal(strength(), 'OFF', 'off after switching on'), 20_000);
    }, ({ features }) => features.year >= 2012 && !features.speaker);

    /* All Zone Stereo */
    forAll('the same music plays in all zones', async ({ turnOn, fake, power, input, inputs, everywhere, zones, zoneSwitch }, { control }) => {
      const inputOf = zone => () => fake.zone(zone).input;
      await turnOn();
      await input.set(1);
      await becomes(inputOf(1), inputs[0], 'input');
      await zoneSwitch(2).set(true);
      await becomes(() => fake.zone(2).power, true, 'zone 2 on');
      await fake.press('raw', `Z2${inputs[1]}`);
      await becomes(inputOf(2), inputs[1], 'another input in zone 2');
      /* The command waits until the receiver had time to start */
      await everywhere.set(true);
      await eventually(() => assert.equal(fake.state.allZone, true, 'All Zone Stereo on'), 20_000);
      await becomes(inputOf(2), inputs[0], 'zone 2 plays the same');
      await input.set(3);
      await becomes(inputOf(2), inputs[2], 'zone 2 follows the main zone');
      for (const zone of zones.slice(1)) {
        assert.equal(fake.zone(zone).power, false, `zone ${zone} stays off`);
      }
      await becomesOneOf(everywhere.get, [true, 1], 'the switch stays on');
      await everywhere.set(false);
      await becomes(() => fake.state.allZone, false, 'All Zone Stereo off');
      assert.equal(fake.zone(2).power, true, 'zone 2 stays on');

      if (control === 'Telnet') {
        await fake.press('allZone');
        await becomesOneOf(everywhere.event, [true, 1], 'switched on at the receiver');
        await fake.press('allZone');
        await becomesOneOf(everywhere.event, [false, 0], 'switched off at the receiver');
      }

      await everywhere.set(true);
      await becomes(() => fake.state.allZone, true, 'on again');
      await power.set(0);
      await becomes(() => [fake.zone(1).power, fake.state.allZone], [false, false], 'ends with the main zone');
      await becomesOneOf(everywhere.event, [false, 0], 'the switch goes off with the main zone');
      await zoneSwitch(2).set(false);
      await becomes(() => fake.zone(2).power, false, 'zone 2 off');
    }, ({ features }) => features.all_zone);

    forAll('the receiver updates the Home app', async ({ turnOn, fake, inputs, power, input, volume, mute, level, sound, kind, inputSwitch }) => {
      await turnOn();
      await becomes(power.event, 1, 'power');
      await fake.press('input', inputs[2]);
      await becomes(input.event, 3, 'input');
      await fake.press('input', inputs[1]);
      await becomes(input.event, 2, 'input');
      await becomesOneOf(inputSwitch.event, [true, 1], 'input switch');
      await fake.press('raw', 'MV55');
      await becomes(volume.event, 55, 'volume');
      await becomes(level.event, 55, 'volume accessory');
      await fake.press('volume', -4);
      await becomes(volume.event, 53, 'volume knob');
      /* Above the limit in the settings, and then the knob: the lamp must not keep the old value */
      for (const value of [100, 83, 86, 100]) {
        await level.set(value);
      }
      await becomes(() => fake.zone(1).volume, 80, 'volume limit');
      await becomes(level.event, 80, 'volume limit in the Home app');
      /* Telnet sends one command at a time, so the last ones can still wait */
      await sleep(1000);
      await fake.press('raw', 'MV30');
      await becomes(level.event, 30, 'volume accessory after the limit');
      await becomes(level.get, 30, 'volume accessory after the limit');
      await fake.press('mute');
      await becomesOneOf(mute.event, [true, 1], 'mute');
      await becomesOneOf(sound.event, kind.silent, 'silence of the volume accessory');
      await fake.press('mute');
      await becomesOneOf(sound.event, kind.audible, 'sound of the volume accessory');
      await fake.press('power');
      await becomes(power.event, 0, 'power off');
      await becomes(power.get, 0, 'power off');
      await becomesOneOf(inputSwitch.event, [false, 0], 'input switch off');
    });

    forAll('an input can be chosen in standby', async ({ turnOn, fake, inputs, power, input, inBridge }, { name }) => {
      const passThrough = inBridge(`${name} Pass Through`, 'Switch', 'On');
      const state = () => [fake.zone(1).input, fake.zone(1).power];
      await turnOn();
      await input.set(1);
      await becomes(state, [inputs[0], true], 'input before standby');
      await power.set(0);
      await becomes(state, [inputs[0], false], 'standby');

      await passThrough.set(true);
      await becomes(state, [inputs[2], false], 'only the input changes');
      await becomes(input.event, 3, 'input of the television');
      await passThrough.set(false);
      /* The switch corrects itself after a second */
      await sleep(2000);
      assert.deepEqual(state(), [inputs[2], false], 'switching off does nothing');
      await becomesOneOf(passThrough.get, [true, 1], 'the switch shows the input, also in standby');
      await fake.press('raw', `SI${inputs[0]}`);
      await becomesOneOf(passThrough.event, [false, 0], 'another input at the receiver');
      await becomes(power.get, 0, 'the television stays off');

      /* Nobody knows yet what a real receiver does, so also try the other possibilities */
      await fake.press('standbyInput', 'ignore');
      await passThrough.set(true);
      await sleep(3000);
      await becomesOneOf(passThrough.get, [false, 0], 'a receiver that ignores it');
      assert.deepEqual(state(), [inputs[0], false], 'a receiver that ignores it');
      await fake.press('standbyInput', 'wake');
      await passThrough.set(true);
      await becomes(state, [inputs[2], true], 'a receiver that wakes up');
      await becomes(power.event, 1, 'the television shows that it is on');
      await fake.press('standbyInput', 'keep');

      /* The switch never switches off */
      await passThrough.set(false);
      await sleep(500);
      assert.deepEqual(state(), [inputs[2], true], 'switching off does nothing while the receiver is on');
      await power.set(0);
      await becomes(state, [inputs[2], false], 'off');
    });

    forAll('zones work on their own', async ({ turnOn, fake, zones, power, zoneSwitch, inBridge, features }, { name }) => {
      await turnOn();
      for (const zone of zones) {
        await zoneSwitch(zone).set(true);
        await becomes(() => fake.zone(zone).power, true, `zone ${zone} on`);
      }
      /* The same at the receiver */
      for (const zone of zones) {
        await fake.press('power', undefined, zone);
        await becomesOneOf(zoneSwitch(zone).event, [false, 0], `zone ${zone} off at the receiver`);
        await fake.press('power', undefined, zone);
        await becomesOneOf(zoneSwitch(zone).event, [true, 1], `zone ${zone} on at the receiver`);
        if (features.zone_volume) {
          const lamp = characteristic => inBridge(`${name} Zone ${zone} Volume`, 'Lightbulb', characteristic).event;
          await fake.press('raw', `Z${zone}42`);
          await becomes(lamp('Brightness'), 42, `volume of zone ${zone} at the receiver`);
          await fake.press('mute', undefined, zone);
          await becomesOneOf(lamp('On'), [false, 0], `mute of zone ${zone} at the receiver`);
          await fake.press('mute', undefined, zone);
          await becomesOneOf(lamp('On'), [true, 1], `sound of zone ${zone} at the receiver`);
        }
      }
      const before = fake.zone(1).volume;
      if (features.zone_volume) {
        for (const zone of zones) {
          await inBridge(`${name} Zone ${zone} Volume`, 'Lightbulb', 'Brightness').set(20 + zone);
          await becomes(() => fake.zone(zone).volume, 20 + zone, `volume of zone ${zone}`);
          await inBridge(`${name} Zone ${zone} Volume`, 'Lightbulb', 'On').set(false);
          await becomes(() => fake.zone(zone).mute, true, `mute of zone ${zone}`);
        }
        assert.equal(fake.zone(1).volume, before);
        assert.equal(fake.zone(1).mute, false);
      }
      await power.set(0);
      await becomes(() => fake.zone(1).power, false, 'main zone off');
      for (const zone of zones) {
        assert.equal(fake.zone(zone).power, true, `zone ${zone} stays on`);
        await fake.press('power', undefined, zone);
        await becomesOneOf(zoneSwitch(zone).event, [false, 0], `zone ${zone} off at the receiver`);
      }
      await becomes(power.get, 0, 'main zone off');
    });

    forAll('the remote works', async ({ turnOn, fake, power, input, inputs, key }) => {
      await turnOn();
      await input.set(1);
      await becomes(() => fake.zone(1).input, inputs[0]);
      const press = async (name, expected) => {
        const { id } = fake.state.notice;
        await key.set(KEYS[name]);
        await eventually(() => assert.notEqual(fake.state.notice.id, id, `${name} did nothing`));
        assert.equal(fake.state.notice.text, expected);
      };
      await press('up', 'Cursor Up');
      await press('down', 'Cursor Down');
      await press('left', 'Cursor Left');
      await press('right', 'Cursor Right');
      await press('select', 'Enter');
      await press('back', 'Back');
      if (fake.state.keys >= 2) {
        await press('information', 'Info');
      }
      await power.set(0);
    }, ({ features }) => features.keys > 0);

    forAll('the volume buttons work in automations', async ({ turnOn, fake, power, volume, volumeButton, zoneSwitch, inBridge, features }, { name }) => {
      const button = (label, zone = '') => inBridge(`${name}${zone} Volume ${label}`, 'Switch', 'On');
      const [up, down] = [button('Up'), button('Down')];
      const main = () => fake.zone(1).volume;
      await turnOn();
      await volume.set(30);
      await becomes(main, 30, 'volume');

      await up.set(true);
      await becomes(main, 31, 'two steps up');
      await becomesOneOf(up.event, [false, 0], 'the switch goes off like a button');
      await down.set(true);
      await becomes(main, 30, 'two steps down');
      await becomes(volume.event, 30, 'volume in the Home app');
      /* A rotary controller, and somebody with the remote at the same time */
      await Promise.all([up.set(true), up.set(true), up.set(true), up.set(true), volumeButton.set(0)]);
      await becomes(main, 34.5, 'nine steps at once');
      await up.set(false);
      await sleep(300);
      assert.equal(main(), 34.5, 'switching the button off does nothing');

      if (features.zone_volume) {
        await zoneSwitch(2).set(true);
        await becomes(() => fake.zone(2).power, true, 'zone 2 on');
        await fake.press('raw', 'Z220');
        await button('Up', ' Zone 2').set(true);
        await becomes(() => fake.zone(2).volume, 22, 'volume of zone 2');
        await button('Down', ' Zone 2').set(true);
        await becomes(() => fake.zone(2).volume, 20, 'volume of zone 2');
        assert.equal(main(), 34.5, 'zone 2 leaves the main zone alone');
        await zoneSwitch(2).set(false);
        await becomes(() => fake.zone(2).power, false, 'zone 2 off');
      }

      await power.set(0);
      await becomes(() => fake.zone(1).power, false, 'off');
      await up.set(true);
      await becomesOneOf(up.event, [false, 0], 'the button goes off in standby too');
      assert.deepEqual([main(), fake.zone(1).power], [34.5, false], 'nothing happens in standby');
    });

    forAll('HEOS plays music', async ({ turnOn, fake, inBridge, inputs, power, input, key }, { name }) => {
      const music = inBridge(`${name} Music`, 'Switch', 'On');
      await turnOn();
      await fake.press('raw', `SI${inputs[0]}`);
      /* Another input than before, so this waits until the receiver really got the command */
      await input.set(2);
      await becomes(() => fake.zone(1).input, inputs[1], 'input');

      await music.set(true);
      await becomes(() => [fake.state.play, fake.zone(1).input], ['play', 'NET'], 'music on');
      await becomes(input.event, inputs.indexOf('NET') + 1, 'input NET in the Home app');
      await key.set(KEYS.playPause);
      await becomes(() => fake.state.play, 'pause', 'play/pause on the remote');
      await becomesOneOf(music.event, [false, 0], 'music switch after the remote');
      await fake.press('heos', 'play');
      await becomesOneOf(music.event, [true, 1], 'music started at the receiver');
      await music.set(false);
      await becomes(() => fake.state.play, 'pause', 'music off');
      await inBridge(`${name} Favorite 1`, 'Switch', 'On').set(true);
      await becomes(() => fake.state.play, 'play', 'favorite');
      await becomesOneOf(inBridge(`${name} Favorite 1`, 'Switch', 'On').event, [false, 0], 'favorite is a button');
      await power.set(0);
      await becomes(() => fake.state.play, 'stop', 'HEOS after the receiver goes off');
      await becomesOneOf(music.event, [false, 0], 'music switch after the receiver goes off');
    }, ({ features }) => features.heos);

    forAll('the subwoofer goes down and back', async ({ turnOn, fake, power, input, inputs, subwoofer, normalLevel }, { control }) => {
      const level = () => fake.state.subwoofer;
      await turnOn();
      await input.set(2);
      await becomes(() => fake.zone(1).input, inputs[1], 'input');
      await fake.press('raw', 'CVSW 47');
      await becomes(level, -3, 'level at the receiver');
      /* The plugin reads the level, but only sends one if the receiver had time to start. */
      await sleep(12_000);
      await subwoofer.set(false);
      await becomes(level, -12, 'down');
      await subwoofer.set(true);
      await becomes(level, normalLevel, 'the level that it had');

      if (control !== 'HTTP on port 80') {
        await fake.press('raw', 'CVSW 38');
        await becomesOneOf(subwoofer.event, [false, 0], 'turned down at the receiver');
        await fake.press('raw', 'CVSW 47');
        await becomesOneOf(subwoofer.event, [true, 1], 'turned up at the receiver');
      }

      /* In standby, the switch keeps the wish until the receiver is on */
      await power.set(0);
      await becomes(() => fake.zone(1).power, false, 'off');
      await subwoofer.set(false);
      await sleep(1500);
      assert.deepEqual([level(), fake.zone(1).power], [normalLevel, false], 'nothing is sent in standby');
      await becomesOneOf(subwoofer.get, [false, 0], 'the switch shows the wish');
      await turnOn();
      await eventually(() => assert.equal(level(), -12, 'down after switching on'), 20_000);
      /* It stays down, for the check after a restart */
    });

    test('the receivers understood every command', () => {
      const errors = group.flatMap(({ name }) => fakes.get(name).errors.map(error => `${name}: ${error}`))
        /* The plugin tries both ports to find out what the receiver has */
        .filter(error => !error.includes('port 8080: /goform/formMainZone_MainZoneXmlStatusLite.xml   <- does not exist'))
        /* It also tries if the receiver tells the subwoofer level */
        .filter(error => !error.includes('port 80: /goform/AppCommand.xml   <- does not exist'));
      assert.deepEqual(errors, []);
    });

    test('Homebridge has nothing to complain about', () => {
      assert.deepEqual(homebridge.problems, []);
    });

    forAll('a lost network connection is shown and restored', async ({ turnOn, fake, power, volume }) => {
      await turnOn();
      await becomes(power.event, 1, 'on');
      await fake.press('plug', false);
      await becomes(power.event, 0, 'shown as off');
      await assert.rejects(volume.set(33), /-70402/, 'the Home app shows No Response');
      await fake.press('plug', true);
      await becomes(power.event, 1, 'back without help');
      /* Telnet can still wait for its next attempt */
      await eventually(() => volume.set(34), 15_000);
      await becomes(() => fake.zone(1).volume, 34, 'control is back');
    });

    describe('after a restart of Homebridge', { concurrency: 1 }, () => {
      before(async () => {
        await Promise.all(group.map(({ name }) => fakes.get(name).press('raw', 'MV61')));
        [homes.bridge, ...homes.televisions.values()].forEach(device => device.close());
        await homebridge.stop();
        await homebridge.start(group.length);
        await connect((previous, port) => HomeKitDevice.reconnect(previous, port));
      });

      forAll('the pairing stays, and everything has the right state', async ({ fake, power, volume, level, subwoofer, normalLevel }) => {
        await becomes(power.get, 1, 'power');
        await becomes(volume.get, 61, 'volume');
        await becomes(level.get, 61, 'volume accessory');
        await becomesOneOf(subwoofer.get, [false, 0], 'subwoofer still down');
        await subwoofer.set(true);
        await eventually(() => assert.equal(fake.state.subwoofer, normalLevel, 'the level from before the restart'), 20_000);
        await power.set(0);
        await becomes(() => fake.zone(1).power, false, 'still controllable');
      });
    });
  });
}));

const speakers = allSpeakers(readModels()).filter(({ name }) => name.includes(process.env.ONLY ?? ''));

describe('HomeKit to HEOS speaker', { concurrency: 1, skip: !speakers.length }, () => {
  let homebridge;
  let bridge;
  const fakes = new Map();

  before(async () => {
    await Promise.all(speakers.map(async speaker => fakes.set(speaker.name, await FakeReceiver.start(speaker))));
    homebridge = new Homebridge({ receivers: speakers.map(speakerConfig) }, 9);
    await homebridge.start(0);
    bridge = await HomeKitDevice.pair(homebridge.ports.get(homebridge.bridgeName), homebridge.pin);
  });

  after(async () => {
    bridge?.close();
    await homebridge?.stop();
    homebridge?.remove();
    fakes.forEach(fake => fake.stop());
  });

  const forAll = (title, body) => describe(title, { concurrency: true }, () => {
    for (const speaker of speakers) {
      const { name, features } = speaker;
      const item = (label, ...rest) => bridge.item(`${name} ${label}`, ...rest);
      test(`${name} (${features.name})`, () => body({
        fake: fakes.get(name),
        level: item('Volume', 'Lightbulb', 'Brightness'),
        sound: item('Volume', 'Lightbulb', 'On'),
        music: item('Music', 'Switch', 'On'),
        favorite: item('Favorite 1', 'Switch', 'On'),
      }, speaker));
    }
  });

  forAll('is found and shown', async ({ fake, level, sound, music }, { name, host, features }) => {
    await eventually(() => assert.ok(homebridge.log.includes(`Using HEOS with speaker: ${host} (${fake.state.playerName})`), 'no HEOS connection'));
    await becomes(level.get, 30, 'volume');
    await becomesOneOf(sound.get, [true, 1], 'sound');
    await becomesOneOf(music.get, [false, 0], 'music');
    await eventually(async () => assert.equal(await bridge.item(`${name} Volume`, 'AccessoryInformation', 'Model').get(), `Denon ${features.name}`));
  });

  forAll('the Home app controls the speaker', async ({ fake, level, sound, music, favorite }) => {
    const speaker = property => () => fake.zone(1)[property];
    await level.set(42);
    await becomes(speaker('volume'), 42, 'volume');
    await level.set(100);
    await becomes(speaker('volume'), 60, 'volume limit of the config');
    await becomes(level.event, 60, 'volume limit in the Home app');
    await sound.set(false);
    await becomes(speaker('mute'), true, 'mute');
    await sound.set(true);
    await becomes(speaker('mute'), false, 'sound');
    assert.equal(fake.zone(1).volume, 60, 'mute keeps the volume');
    await music.set(true);
    await becomes(() => fake.state.play, 'play', 'music on');
    await music.set(false);
    await becomes(() => fake.state.play, 'pause', 'music off');
    await favorite.set(true);
    await becomes(() => fake.state.play, 'play', 'favorite');
    await becomesOneOf(favorite.event, [false, 0], 'favorite is a button');
  });

  forAll('the speaker updates the Home app', async ({ fake, level, sound, music }) => {
    await level.set(20);
    await becomes(() => fake.zone(1).volume, 20, 'volume');
    await fake.press('volume', 5);
    await becomes(level.event, 25, 'volume key');
    await fake.press('mute');
    await becomesOneOf(sound.event, [false, 0], 'mute key');
    await fake.press('mute');
    await becomesOneOf(sound.event, [true, 1], 'mute key again');
    await fake.press('heos', 'pause');
    await becomesOneOf(music.event, [false, 0], 'music stopped at the speaker');
    await fake.press('heos', 'play');
    await becomesOneOf(music.event, [true, 1], 'music started at the speaker');
  });

  test('the speakers understood every command', () => {
    assert.deepEqual([...fakes.values()].flatMap(fake => fake.errors), []);
  });

  test('Homebridge has nothing to complain about', () => {
    assert.deepEqual(homebridge.problems, []);
  });

  forAll('a lost network connection is shown and restored', async ({ fake, level, music }) => {
    await fake.press('plug', false);
    await becomesOneOf(music.event, [false, 0], 'shown as off');
    await assert.rejects(level.set(33), /-70402/, 'the Home app shows No Response');
    await fake.press('plug', true);
    /* It tries again after a longer and longer time */
    await eventually(() => level.set(34), 40_000);
    await becomes(() => fake.zone(1).volume, 34, 'control is back');
    await becomesOneOf(music.event, [true, 1], 'the music is shown again');
  });

  describe('after a restart of Homebridge', { concurrency: 1 }, () => {
    before(async () => {
      bridge.close();
      await homebridge.stop();
      await Promise.all([...fakes.values()].map(fake => fake.press('volume', 7)));
      await homebridge.start(0);
      bridge = await HomeKitDevice.reconnect(bridge, homebridge.ports.get(homebridge.bridgeName));
    });

    forAll('the pairing stays, and everything has the right state', async ({ fake, level, music }) => {
      await becomes(level.get, 41, 'volume');
      await becomesOneOf(music.get, [true, 1], 'music');
      await level.set(20);
      await becomes(() => fake.zone(1).volume, 20, 'still controllable');
    });
  });
});
