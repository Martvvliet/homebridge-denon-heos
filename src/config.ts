import type { PlatformConfig } from 'homebridge';

import { inputCode, isZone, MAX_SUBWOOFER_LEVEL, MIN_SUBWOOFER_LEVEL, type Zone } from './denon/commands.js';
import type { Log } from './log.js';
import { isSoundMode, type SoundMode } from './denon/soundModes.js';

/** 'auto' finds out what the receiver supports. */
export type Port = 'auto' | 'telnet' | number;

export interface InputConfig {
  /** HomeKit remembers inputs by this number. It is the position in the list, or `identifier` in the config. */
  identifier: number;
  inputID: string;
  name: string;
  /** 0 is disabled */
  defaultVolume: number;
}

interface AccessoryConfig {
  name: string;
  /** The name exactly as the user wrote it, also with spaces around it. It is part of the id in HomeKit. */
  idName: string;
  /** Hostname or IP address */
  host: string;
  /** The address in the id in HomeKit. It stays the same if the receiver gets another host. */
  idAddress: string;
  zone: Zone;
}

export interface TvConfig extends AccessoryConfig {
  switchInfoMenu: boolean;
  defaultInputID?: string;
  inputs: InputConfig[];
}

export interface SwitchConfig extends AccessoryConfig {
  inputID?: string;
  pollAllInput: boolean;
  /** Only select the input, and never switch the receiver on or off. Always comes with an inputID. */
  keepPower: boolean;
  /** 0 is disabled */
  defaultVolume: number;
}

/* Quick Select */
const QUICK_SELECTS = 5;

export interface QuickSelectConfig extends AccessoryConfig {
  /** 1 to 5 */
  number: number;
}

/* Sound modes */
export interface SoundModeConfig extends AccessoryConfig {
  mode: SoundMode;
}

/* Sleep timer */
export interface SleepTimerConfig extends AccessoryConfig {
  controlType: 'fan' | 'bulb';
}

/* Dynamic Volume */
const STRENGTHS = ['light', 'medium', 'heavy'] as const;

export type DynamicVolumeStrength = typeof STRENGTHS[number];

export interface DynamicVolumeConfig extends AccessoryConfig {
  strength: DynamicVolumeStrength;
}

/* All Zone Stereo */
/** Only a name, as it is about all zones */
export type AllZoneStereoConfig = AccessoryConfig;

export type VolumeControlType = 'bulb' | 'fan' | 'speaker';

export interface VolumeConfig extends AccessoryConfig {
  controlType: VolumeControlType;
  volumeLimit: number;
}

export interface VolumeButtonConfig extends AccessoryConfig {
  /** Number of volume steps for one press */
  step: number;
}

export interface HeosConfig extends AccessoryConfig {
  /** Position in the HEOS Favorites, from 1. Without it, the switch plays and pauses the music. */
  favorite?: number;
}

export interface SubwooferConfig extends AccessoryConfig {
  /** In dB, for when the plugin does not know which level the subwoofer had */
  normalLevel: number;
}

export interface DenonConfig {
  /** In milliseconds */
  pollInterval: number;
  /** One entry for every receiver, by host */
  receivers: Map<string, Port>;
  devices: TvConfig[];
  switches: SwitchConfig[];
  /* Quick Select */
  quickSelects: QuickSelectConfig[];
  /* Sound modes */
  soundModes: SoundModeConfig[];
  /* Sleep timer */
  sleepTimers: SleepTimerConfig[];
  /* Dynamic Volume */
  dynamicVolumes: DynamicVolumeConfig[];
  /* All Zone Stereo */
  allZoneStereos: AllZoneStereoConfig[];
  volumeControls: VolumeConfig[];
  volumeButtons: VolumeButtonConfig[];
  heosControls: HeosConfig[];
  subwooferControls: SubwooferConfig[];
  /** Hosts of the receivers that also get a HEOS connection */
  heosReceivers: Set<string>;
  /** Hosts of the HEOS speakers without a receiver. They are not in `receivers`. */
  heosSpeakers: Set<string>;
}

type Entry = Record<string, unknown>;

/** The lists of accessories, of a receiver or of the whole platform */
const LISTS = [
  'devices',
  'switches',
  /* Quick Select */
  'quickSelect',
  /* Sound modes */
  'soundModes',
  /* Sleep timer */
  'sleepTimer',
  /* Dynamic Volume */
  'dynamicVolume',
  /* All Zone Stereo */
  'allZoneStereo',
  'volumeControl',
  'volumeButtons',
  'heosControl',
  'subwooferControl',
];

/** What a HEOS speaker can have. It has no power switch, inputs or remote. */
const SPEAKER_LISTS = ['volumeControl', 'heosControl'];

const DEFAULT_POLL_INTERVAL = 3;
/** For a limit that can't be read, as it protects ears and speakers */
const SAFE_VOLUME_LIMIT = 60;
const DEFAULT_VOLUME_STEP = 2;
const MAX_VOLUME_STEP = 10;

function isEntry(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null;
}

/** The text of a string or a number, undefined if there is none. */
function text(value: unknown): string | undefined {
  return (typeof value === 'string' || typeof value === 'number') && String(value).trim() ? String(value).trim() : undefined;
}

/** Also accepts "true", as people write it in a config by hand. */
function flag(value: unknown): boolean {
  return value === true || value === 1 || text(value)?.toLowerCase() === 'true';
}

function volume(value: unknown): number | undefined {
  const level = Math.floor(Number(text(value) ?? NaN));
  return level >= 0 && level <= 100 ? level : undefined;
}

function parsePort(value: unknown): Port {
  const port = String(value ?? '').trim().toLowerCase();
  if (port === 'telnet') {
    return 'telnet';
  }
  return Number(port) > 0 && Number(port) < 65536 ? Number(port) : 'auto';
}

function parseInputs(value: unknown): InputConfig[] {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  const entries: Entry[] = list.map(item => isEntry(item) ? item : { inputID: item });
  const wanted = entries.map((entry, index) => {
    const identifier = Number(text(entry.identifier) ?? NaN);
    return Number.isInteger(identifier) && identifier >= 0 ? identifier : index;
  });
  let free = Math.max(-1, ...wanted) + 1;
  return entries.flatMap((entry, index) => {
    /* An input can also be only the code, like "CD" */
    const inputID = inputCode(entry.inputID);
    const identifier = wanted.indexOf(wanted[index]) === index ? wanted[index] : free++;
    return inputID
      ? [{ identifier, inputID, name: text(entry.name) ?? inputID, defaultVolume: volume(entry.defaultVolume) ?? 0 }]
      : [];
  });
}

/** The port can be set at every accessory, but a receiver has only one. */
function addReceiver(receivers: Map<string, Port>, host: string, port: Port, log: Log) {
  const known = receivers.get(host) ?? 'auto';
  if (known !== 'auto' && port !== 'auto' && known !== port) {
    log.error(`Some manual port numbers are not equal in the config of receiver ${host}. Port ${known} is used.`);
  }
  receivers.set(host, known === 'auto' ? port : known);
}

/** Only the hostname or IP address, also if somebody pasted the address of a web page. */
function parseHost(value: unknown): string | undefined {
  return text(value)?.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '') || undefined;
}

/** The accessories of one receiver. Before version 3, there was one set for all receivers. */
interface Section {
  entries: Entry;
  /** Undefined if every accessory has its own address, like before version 3 */
  receiver?: { host: string; idAddress: string; port: Port; heos: boolean; speaker: boolean };
}

function parseReceivers(value: unknown, log: Log): Section[] {
  const sections: Section[] = [];
  const isFilled = (entry: Entry, key: string) => Array.isArray(entry[key]) && entry[key].length > 0;
  for (const entry of Array.isArray(value) ? value.filter(isEntry) : []) {
    /* Always chosen by the user: a receiver that is off must never be mistaken for a speaker */
    const type = text(entry.type)?.toLowerCase() ?? 'receiver';
    const speaker = type === 'heos';
    const name = text(entry.name) ?? (speaker ? 'HEOS Speaker' : 'Denon Receiver');
    const label = `${speaker ? 'HEOS speaker' : 'Receiver'} "${name}"`;
    if (!speaker && type !== 'receiver') {
      log.error(`${label} has an unknown type: ${type}. Use receiver or heos. It will be ignored.`);
      continue;
    }
    const host = parseHost(entry.host);
    if (!host) {
      log.warn(`${label} has no hostname or IP address. It will be ignored.`);
      continue;
    }
    const ignored = speaker ? LISTS.filter(key => !SPEAKER_LISTS.includes(key) && isFilled(entry, key)) : [];
    if (ignored.length) {
      log.warn(`${label} can only have volumeControl and heosControl, as it is not a receiver. Ignored: ${ignored.join(', ')}.`);
    } else if (!LISTS.some(key => isFilled(entry, key))) {
      log.warn(`Nothing is selected for ${speaker ? 'HEOS speaker' : 'receiver'} "${name}". Choose what you want in HomeKit in the settings of this plugin.`);
    }
    sections.push({
      entries: speaker ? Object.fromEntries(SPEAKER_LISTS.map(key => [key, entry[key]])) : entry,
      receiver: { host, idAddress: text(entry.id) ?? host, port: parsePort(entry.port), heos: !speaker && flag(entry.heos), speaker },
    });
  }
  return sections;
}

/** A device is a receiver or a speaker, not both. The receiver goes first, as its accessories can be older. */
function withoutMixedSpeakers(sections: Section[], log: Log): Section[] {
  const receiverHosts = new Set(sections.flatMap(({ entries, receiver }) => {
    if (receiver) {
      return receiver.speaker ? [] : [receiver.host];
    }
    return LISTS.flatMap(key => Array.isArray(entries[key]) ? entries[key].map((item: unknown) => isEntry(item) ? text(item.ip) : undefined) : []);
  }));
  return sections.filter(({ receiver }) => {
    const mixed = receiver?.speaker && receiverHosts.has(receiver.host);
    if (mixed) {
      log.error(`${receiver.host} is both a receiver and a HEOS speaker in the config. The HEOS speaker will be ignored.`);
    }
    return !mixed;
  });
}

/** False if the user did not set up anything yet. */
export function isConfigured(config: PlatformConfig | undefined): config is PlatformConfig {
  return !!config && ['receivers', ...LISTS].some(key => Array.isArray(config[key]));
}

/**
 * Read the config of the user, who may have written it by hand. Wrong entries are reported and
 * skipped, so one mistake does not stop the other accessories.
 */
export function parseConfig(config: PlatformConfig, log: Log): DenonConfig {
  const receivers = new Map<string, Port>();
  const heosSpeakers = new Set<string>();
  const sections = withoutMixedSpeakers([{ entries: config }, ...parseReceivers(config.receivers, log)], log);

  const read = <T>(key: string, label: string, defaultName: string, parse: (entry: Entry, base: AccessoryConfig) => T | undefined): T[] => {
    const result: T[] = [];
    for (const { entries, receiver } of sections) {
      const list = entries[key];
      for (const item of Array.isArray(list) ? list : []) {
        const entry = isEntry(item) ? item : {};
        const name = text(entry.name) ?? defaultName;
        const idName = entry.name ? String(entry.name) : defaultName;
        const host = receiver?.host ?? text(entry.ip);
        if (!host) {
          log.warn(`${label} "${name}" has no IP address. It will be ignored.`);
          continue;
        }
        const zone = Number(entry.zone ?? 1);
        const parsed = parse(entry, { name, idName, host, idAddress: receiver?.idAddress ?? host, zone: isZone(zone) && !receiver?.speaker ? zone : 1 });
        if (parsed) {
          if (receiver?.speaker) {
            heosSpeakers.add(host);
          } else {
            addReceiver(receivers, host, receiver?.port ?? parsePort(entry.port), log);
          }
          result.push(parsed);
        }
      }
    }
    return result;
  };

  const switches = read<SwitchConfig>('switches', 'Switch', 'Denon Input', (entry, base) => {
    const inputID = inputCode(entry.inputID);
    const pollAllInput = flag(entry.pollAllInput);
    let keepPower = flag(entry.keepPower);
    if (keepPower && (pollAllInput || !inputID)) {
      keepPower = false;
      log.warn(`Switch "${base.name}" can not use keepPower, because ${pollAllInput ? 'pollAllInput makes it a power switch' : 'it has no inputID'}.`);
    }
    return { ...base, inputID, pollAllInput, keepPower, defaultVolume: volume(entry.defaultVolume) ?? 0 };
  });

  const devices = read<TvConfig>('devices', 'Device', 'Denon Receiver', (entry, base) => {
    const defaultInputID = inputCode(entry.defaultInputID);
    return {
      ...base,
      switchInfoMenu: entry.switchInfoMenu === true,
      defaultInputID: defaultInputID === 'None' ? undefined : defaultInputID,
      inputs: parseInputs(entry.inputs),
    };
  });

  /* Quick Select */
  const quickSelects = read<QuickSelectConfig>('quickSelect', 'Quick Select button', 'Quick Select', (entry, base) => {
    const number = Number(text(entry.number) ?? NaN);
    if (!(Number.isInteger(number) && number >= 1 && number <= QUICK_SELECTS)) {
      log.error(`Quick Select button "${base.name}" has no number from 1 to ${QUICK_SELECTS}. It will be ignored.`);
      return undefined;
    }
    return { ...base, number };
  });

  /* Sound modes */
  const soundModes = read<SoundModeConfig>('soundModes', 'Sound mode', 'Sound Mode', (entry, base) => {
    const mode = text(entry.mode)?.toUpperCase().replace(/\s+/g, ' ');
    if (!isSoundMode(mode)) {
      log.error(`Sound mode "${base.name}" has ${mode ? `an unknown mode: ${mode}` : 'no mode'}. It will be ignored.`);
      return undefined;
    }
    return { ...base, zone: 1, mode };
  });

  /* Sleep timer */
  const sleepTimers = read<SleepTimerConfig>('sleepTimer', 'Sleep timer', 'Sleep Timer', (entry, base) => {
    const controlType = (text(entry.controlType) ?? 'fan').toLowerCase();
    if (controlType !== 'fan' && controlType !== 'bulb') {
      log.error(`Sleep timer "${base.name}" has an unknown type: ${controlType}. Use fan or bulb.`);
      return undefined;
    }
    return { ...base, controlType };
  });

  /* Dynamic Volume */
  const dynamicVolumes = read<DynamicVolumeConfig>('dynamicVolume', 'Dynamic Volume switch', 'Dynamic Volume', (entry, base) => {
    const wanted = text(entry.strength);
    const strength = STRENGTHS.find(item => item === wanted?.toLowerCase());
    if (wanted && !strength) {
      log.warn(`Dynamic Volume switch "${base.name}" has an unknown strength: ${wanted}. Use light, medium or heavy. Medium is used.`);
    }
    return { ...base, zone: 1, strength: strength ?? 'medium' };
  });

  /* All Zone Stereo */
  const allZoneStereos = read<AllZoneStereoConfig>('allZoneStereo', 'All Zone Stereo switch', 'All Zone Stereo',
    (_entry, base) => ({ ...base, zone: 1 }));

  const volumeControls = read<VolumeConfig>('volumeControl', 'Volume control', 'Denon Input', (entry, base) => {
    const controlType = (text(entry.controlType) ?? 'bulb').toLowerCase();
    if (controlType !== 'bulb' && controlType !== 'fan' && controlType !== 'speaker') {
      log.error(`Volume control "${base.name}" has an unknown type: ${controlType}. Use bulb, fan or speaker.`);
      return undefined;
    }
    let volumeLimit = entry.volumeLimit === undefined ? 100 : volume(entry.volumeLimit);
    if (volumeLimit === undefined) {
      volumeLimit = SAFE_VOLUME_LIMIT;
      log.warn(`Volume control "${base.name}" has a volume limit that is not a number from 0 to 100. ${SAFE_VOLUME_LIMIT} is used.`);
    }
    return { ...base, controlType, volumeLimit };
  });

  const volumeButtons = read<VolumeButtonConfig>('volumeButtons', 'Volume buttons', 'Denon Volume', (entry, base) => {
    let step = entry.step === undefined ? DEFAULT_VOLUME_STEP : Number(text(entry.step) ?? NaN);
    if (!(Number.isInteger(step) && step >= 1 && step <= MAX_VOLUME_STEP)) {
      step = DEFAULT_VOLUME_STEP;
      log.warn(`Volume buttons "${base.name}" have a step that is not a number from 1 to ${MAX_VOLUME_STEP}. ${DEFAULT_VOLUME_STEP} is used.`);
    }
    return { ...base, step };
  });

  const heosControls = read<HeosConfig>('heosControl', 'HEOS switch', 'HEOS Music', (entry, base) => {
    const favorite = text(entry.favorite) === undefined ? undefined : Number(entry.favorite);
    if (favorite !== undefined && !(Number.isInteger(favorite) && favorite >= 1)) {
      log.error(`HEOS switch "${base.name}" has a favorite that is not a number from 1. It will be ignored.`);
      return undefined;
    }
    return { ...base, zone: 1, favorite };
  });

  const subwooferControls = read<SubwooferConfig>('subwooferControl', 'Subwoofer switch', 'Subwoofer', (entry, base) => {
    /* The receiver has half steps */
    let normalLevel = entry.normalLevel === undefined ? 0 : Math.round(Number(text(entry.normalLevel) ?? NaN) * 2) / 2;
    if (!(normalLevel > MIN_SUBWOOFER_LEVEL && normalLevel <= MAX_SUBWOOFER_LEVEL)) {
      normalLevel = 0;
      log.warn(`Subwoofer switch "${base.name}" has a normal level that is not a number from -11.5 to 12. 0 is used.`);
    }
    return { ...base, zone: 1, normalLevel };
  });

  const heosReceivers = new Set(flag(config.heos) ? receivers.keys() : [
    ...heosControls.map(entry => entry.host).filter(host => receivers.has(host)),
    ...sections.flatMap(({ receiver }) => receiver?.heos ? [receiver.host] : []),
  ]);

  const pollInterval = Number(config.pollInterval);
  return {
    pollInterval: (pollInterval > 0 ? pollInterval : DEFAULT_POLL_INTERVAL) * 1000,
    receivers,
    devices,
    switches,
    /* Quick Select */
    quickSelects,
    /* Sound modes */
    soundModes,
    /* Sleep timer */
    sleepTimers,
    /* Dynamic Volume */
    dynamicVolumes,
    /* All Zone Stereo */
    allZoneStereos,
    volumeControls,
    volumeButtons,
    heosControls,
    subwooferControls,
    heosReceivers,
    heosSpeakers,
  };
}
