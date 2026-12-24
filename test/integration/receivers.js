/*
 * The receivers of the integration test, and what the plugin has to do with them in HomeKit.
 *
 * The ones with a `home` are the test home: one receiver for every way in which the plugin has to
 * work. They run in Docker, to try with the Home app. The automatic test also uses all other models.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FAKE_DENON = fileURLToPath(new URL('../fake-denon/fake_denon.py', import.meta.url));

const HOME = [
  { model: 'avr-4806', home: 'Telnet Old', host: 'denon-telnet-old', control: 'Telnet' },
  { model: 'avr-4810', home: 'Telnet Web', host: 'denon-telnet-web', control: 'Telnet' },
  { model: 'avr-x4100w', home: 'HTTP 80', host: 'denon-http-80', control: 'HTTP on port 80' },
  { model: 'avr-x1400h', home: 'HTTP 8080 HEOS', host: 'denon-http-8080', control: 'HTTP on port 8080' },
  { model: 'avr-x4800h', home: 'New HEOS', host: 'denon-new', control: 'HTTP on port 8080' },
  { model: 'avr-x3900h', home: 'Telnet HEOS', host: 'denon-telnet-heos', control: 'Telnet', telnetOnly: true },
];

/** Every model of the fake receiver, with the properties that the plugin should find out by itself */
export function readModels(python = 'python3') {
  return JSON.parse(execFileSync(python, [FAKE_DENON, '--list-json'], { encoding: 'utf8' }));
}

/** HEOS speakers without a receiver. The first one is also in the test home. */
const SPEAKERS = [
  { model: 'home-150', name: 'HEOS Speaker', host: 'denon-speaker' },
  { model: 'heos-1', name: 'Old HEOS Speaker' },
];

const CONTROL = { lite: 'HTTP on port 8080', full: 'HTTP on port 80', undefined: 'Telnet', none: 'Telnet' };

function complete(entry, models) {
  const model = models[entry.model];
  return { name: entry.home ?? model.name, control: CONTROL[model.web], telnetOnly: false, ...entry, features: model };
}

export function homeSpeaker(models) {
  return { ...SPEAKERS[0], features: models[SPEAKERS[0].model], panelPort: 8101 + HOME.length };
}

export function allSpeakers(models) {
  return SPEAKERS.map((entry, index) => ({ ...entry, features: models[entry.model], host: `127.0.0.${101 + index}` }));
}

/** Everything that a speaker can have */
export function speakerConfig({ name, host }) {
  return {
    name,
    host,
    type: 'heos',
    volumeControl: [{ name: `${name} Volume`, volumeLimit: 60 }],
    heosControl: [{ name: `${name} Music` }, { name: `${name} Favorite 1`, favorite: 1 }],
  };
}

export function homeReceivers(models) {
  return HOME.map((entry, index) => ({ ...complete(entry, models), panelPort: 8101 + index }));
}

/** The test home, and all models that are not in it. Each one gets its own address on this computer. */
export function allReceivers(models) {
  const inHome = new Set(HOME.filter(entry => !entry.telnetOnly).map(entry => entry.model));
  const others = Object.keys(models).filter(model => !models[model].speaker && !inHome.has(model)).map(model => ({ model }));
  return [...HOME, ...others].map((entry, index) => ({ ...complete(entry, models), host: `127.0.0.${11 + index}` }));
}

/** Four inputs that the model has. The first one is what it starts with. */
function chooseInputs({ inputs }) {
  const wanted = ['SAT/CBL', 'DVD', 'BD', 'GAME', 'GAME1', 'NET', 'CD', 'TUNER'];
  return wanted.filter(code => inputs.includes(code)).slice(0, 5);
}

/** What to select for a receiver in the settings of the plugin: everything that the model supports. */
export function receiverConfig({ name, host, home, features }, volumeType = 'bulb') {
  const inputs = chooseInputs(features);
  /* Models from 2022 on also accept GAME, like in an older config. Outside the test home, try that. */
  const configured = code => code === 'GAME1' && !home ? 'GAME' : code;
  const zones = Array.from({ length: features.zones }, (_, index) => index + 1);
  const label = zone => zone === 1 ? name : `${name} Zone ${zone}`;
  return {
    name,
    host,
    heos: features.heos,
    devices: [{
      name,
      inputs: inputs.map((inputID, index) => ({ inputID: configured(inputID), name: features.names[inputID] ?? inputID, identifier: index + 1 })),
    }],
    /* Quick Select */
    /* Zone 2 only for receivers with two zones: the ones with three already have the most accessories */
    quickSelect: zones.filter(zone => zone === 1 ? features.quick[0] : zone === 2 && zones.length === 2 && features.quick[1])
      .map(zone => ({ name: `${label(zone)} Quick Select`, zone, number: zone === 1 ? 2 : 3 })),
    /* Sound modes */
    /* One that is reported with another name, and one that is reported as it is. The oldest models have no MOVIE. */
    soundModes: [features.year >= 2011 ? 'MOVIE' : 'DOLBY DIGITAL', 'DIRECT'].map(mode => ({ name: `${name} ${mode} Sound`, mode })),
    /* Sleep timer */
    sleepTimer: features.sleep_zones.includes(1) ? [{ name: `${name} Sleep Timer` }] : [],
    /* Dynamic Volume */
    /* Older models have other commands for it, or none. The strength is not the default one, to see that the setting is used. */
    dynamicVolume: features.year >= 2012 && !features.speaker ? [{ name: `${name} Dynamic Volume`, strength: 'heavy' }] : [],
    /* All Zone Stereo */
    allZoneStereo: features.all_zone ? [{ name: `${name} All Zones` }] : [],
    volumeControl: zones.filter(zone => zone === 1 || features.zone_volume)
      .map(zone => ({ name: `${label(zone)} Volume`, zone, controlType: zone === 1 ? volumeType : 'bulb', volumeLimit: 80 })),
    volumeButtons: zones.filter(zone => zone === 1 || (zone === 2 && features.zone_volume))
      .map(zone => ({ name: `${label(zone)} Volume`, zone, step: 2 })),
    switches: [
      { name: `${name} ${inputs[1].replace('/', ' ')}`, zone: 1, inputID: configured(inputs[1]) },
      { name: `${name} Pass Through`, zone: 1, inputID: configured(inputs[2]), keepPower: true },
      ...zones.slice(1).map(zone => ({ name: `${label(zone)} Power`, zone, pollAllInput: true })),
    ],
    subwooferControl: [{ name: `${name} Subwoofer`, normalLevel: -2 }],
    heosControl: features.heos ? [{ name: `${name} Music` }, { name: `${name} Favorite 1`, favorite: 1 }] : [],
  };
}
