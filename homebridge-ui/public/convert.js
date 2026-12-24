/*
 * Prepares the config for the settings screen. Before version 3, every accessory had its own IP
 * address. Now they belong to a receiver, so the address is set once.
 */

import { isSpeaker } from './deviceType.js';

/* Volume controls go first: with the same name on two receivers, the first one has an id without address */
const LISTS = [
  'volumeControl',
  'devices',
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
  'switches',
  'volumeButtons',
  'heosControl',
  'subwooferControl',
];
/* What the plugin uses for an accessory without a name. The name is part of its id in HomeKit. */
const DEFAULT_NAMES = {
  volumeControl: 'Denon Input',
  devices: 'Denon Receiver',
  /* Quick Select */
  quickSelect: 'Quick Select',
  /* Sound modes */
  soundModes: 'Sound Mode',
  /* Sleep timer */
  sleepTimer: 'Sleep Timer',
  /* Dynamic Volume */
  dynamicVolume: 'Dynamic Volume',
  /* All Zone Stereo */
  allZoneStereo: 'All Zone Stereo',
  switches: 'Denon Input',
  volumeButtons: 'Denon Volume',
  heosControl: 'HEOS Music',
  subwooferControl: 'Subwoofer',
};

const isTrue = value => String(value).trim().toLowerCase() === 'true' || value === 1;
const trimmed = value => String(value ?? '').trim();

/** What HomeKit accessories of this receiver have in their id. It must stay when the host changes. */
function keepId(receiver) {
  const host = trimmed(receiver.host).replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '');
  if (host && !trimmed(receiver.id)) {
    receiver.id = host;
  }
}

/**
 * Returns the same settings with everything grouped by receiver. HomeKit keeps all accessories.
 * Settings that are not used anymore are undefined, as Homebridge would keep them if they were left out.
 */
export function convertConfig(saved) {
  const config = structuredClone(saved);
  const receivers = (Array.isArray(config.receivers) ? config.receivers : []).filter(entry => entry && typeof entry === 'object');
  receivers.forEach(keepId);

  for (const key of LISTS) {
    for (const item of Array.isArray(config[key]) ? config[key] : []) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const { ip, port, ...entry } = item;
      const address = trimmed(ip);
      /* These accessories are for a receiver, never for a HEOS speaker */
      let receiver = receivers.find(entry => !isSpeaker(entry) && trimmed(entry.host) === address && trimmed(entry.id) === address);
      if (!receiver) {
        receiver = { name: '', host: address, ...(address && { id: address }) };
        receivers.push(receiver);
      }
      /* The plugin uses the first port that is not automatic */
      if (trimmed(port) && trimmed(port).toLowerCase() !== 'auto' && !receiver.port) {
        receiver.port = trimmed(port).toLowerCase();
      }
      (receiver[key] ??= []).push(entry);
    }
    if (key in config) {
      config[key] = undefined;
    }
  }

  for (const receiver of receivers) {
    for (const key of LISTS) {
      if (receiver[key] && !Array.isArray(receiver[key])) {
        delete receiver[key];
      }
      receiver[key]?.filter(entry => entry && typeof entry === 'object').forEach(entry => {
        entry.name ||= DEFAULT_NAMES[key];
      });
    }
    receiver.name ||= trimmed(receiver.devices?.[0]?.name) || (isSpeaker(receiver) ? 'HEOS Speaker' : 'Denon Receiver');
    if (isTrue(config.heos) && !isSpeaker(receiver)) {
      receiver.heos = true;
    }
  }
  if (receivers.length && 'heos' in config) {
    config.heos = undefined;
  }
  config.receivers = receivers;
  return config;
}
