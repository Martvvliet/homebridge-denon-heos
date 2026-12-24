import { lookup, reverse } from 'node:dns/promises';
import { createConnection } from 'node:net';

import { errorMessage, type Log } from '../log.js';
import { readFavorites } from '../heos/favorites.js';
import type { Zone } from './commands.js';
import { discoverReceivers } from './discovery.js';
import { getPage } from './httpClient.js';
import { HttpControl } from './httpControl.js';
import { decode, elementText } from './xml.js';

/*
 * What the settings screen can offer for a receiver. Nothing here changes the receiver, and every
 * part can be missing: older receivers report less, and a few report nothing.
 */

const TIMEOUT = 4000;
const NAME_TIMEOUT = 1500;
const TELNET_PORT = 23;
const HEOS_PORT = 1255;
/** Where receivers describe themselves: before and after 2016 */
const DESCRIPTIONS = [':60006/upnp/desc/aios_device/aios_device.xml', ':8080/description.xml'];

export interface InputOption {
  inputID: string;
  /** The name on the display of the receiver, which its owner can change */
  name: string;
  /** Hidden in the menu of the receiver */
  hidden: boolean;
}

export interface ReceiverOptions {
  ip: string;
  model?: string;
  /** 'unsure' if only HEOS answers: a speaker, or a receiver in standby. Then only the user knows. */
  kind: 'receiver' | 'speaker' | 'unsure';
  /** How the plugin controls a receiver with the port on automatic */
  control?: string;
  heos: boolean;
  /** The names of the HEOS Favorites, in order */
  favorites: string[];
  /** Empty if the receiver does not report its zones */
  zones: { zone: Zone; inputs: InputOption[] }[];
  /** Whether `zones` is complete. Older receivers only tell the inputs of the main zone. */
  allZones: boolean;
}

export interface FoundReceiver {
  /** A hostname if the network knows one, otherwise the IP address */
  host: string;
  ip: string;
  model?: string;
  /** A HEOS speaker without a receiver */
  speaker: boolean;
}

/** Models without the normal control of a receiver. The HEOS AVR is a receiver, or at least not certainly a speaker. */
const SPEAKER_MODEL = /^((denon|marantz) )?(heos|home) (?!avr)/i;

/** The names that receivers use for their inputs, if they are not the same as the code */
const CODES: Record<string, string> = {
  'CBL/SAT': 'SAT/CBL', 'BLU-RAY': 'BD', 'TV AUDIO': 'TV', 'MEDIA PLAYER': 'MPLAY', 'NETWORK': 'NET', 'BLUETOOTH': 'BT', 'IPOD/USB': 'USB/IPOD',
  'AUX': 'AUX1', 'FM': 'TUNER', 'HD RADIO': 'HDRADIO', 'INTERNET RADIO': 'IRADIO', 'MEDIA SERVER': 'SERVER', 'MUSIC SERVER': 'SERVER',
  'LAST.FM': 'LASTFM', 'SPOTIFYCONNECT': 'SPOTIFY',
};

function toCode(name: string): string {
  const upper = name.toUpperCase();
  return CODES[upper] ?? upper.replace(/\s/g, '');
}

/** The content of every element with this name. The element can not contain itself. */
function blocks(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<${name}>(.*?)</${name}>`, 'gs'))].map(match => match[1]);
}

/** The values of a list on a status page, also if they are empty or in a second <value>. */
function statusList(xml: string, name: string): string[] {
  const [list = ''] = blocks(xml, name);
  return [...list.matchAll(/<value>\s*(?:<value>([^<]*)<\/value>\s*|([^<]*))<\/value>|<value\s*\/>/g)].map(match => decode(match[1] ?? match[2] ?? ''));
}

interface InputChange {
  name?: string;
  hidden: boolean;
}

/** From 2016: names and hidden inputs, by the name that the receiver itself uses. */
export function parseAppCommand(page: string): Map<string, InputChange> {
  const changes = new Map<string, InputChange>();
  const [renames = ''] = blocks(page, 'functionrename');
  for (const entry of blocks(renames, 'list')) {
    changes.set(toCode(elementText(entry, 'name') ?? ''), { name: elementText(entry, 'rename') || undefined, hidden: false });
  }
  const [deletes = ''] = blocks(page, 'functiondelete');
  for (const entry of blocks(deletes, 'list')) {
    const code = toCode(elementText(entry, 'FuncName') ?? '');
    changes.set(code, { ...changes.get(code), hidden: elementText(entry, 'use') === '0' });
  }
  return changes;
}

/** Before 2016: the same from a status page. The three lists have the same order. */
export function parseStatusInputs(page: string): Map<string, InputChange> {
  const names = statusList(page, 'RenameSource');
  const deleted = statusList(page, 'SourceDelete');
  return new Map(statusList(page, 'InputFuncList').map((name, index) =>
    [toCode(name), { name: names[index] || undefined, hidden: deleted[index] === 'DEL' }]));
}

/** The model, and the inputs of every zone. Undefined if this is another page. */
export function parseDeviceInfo(page: string): Pick<ReceiverOptions, 'model' | 'zones'> | undefined {
  if (!page.includes('<Device_Info>')) {
    return undefined;
  }
  const zones = blocks(page, 'DeviceZoneCapabilities').flatMap(capabilities => {
    const zone = Number(elementText(capabilities, 'No')) + 1;
    if (zone !== 1 && zone !== 2 && zone !== 3) {
      return [];
    }
    const [sources = ''] = blocks(capabilities, 'InputSource');
    const inputs = blocks(sources, 'Source').flatMap(source => {
      const name = elementText(source, 'FuncName');
      return name ? [{ inputID: toCode(name), name: elementText(source, 'DefaultName') || name, hidden: false }] : [];
    });
    return [{ zone: zone as Zone, inputs }];
  });
  return { model: elementText(page, 'ModelName')?.replace(/^\*/, '') || undefined, zones };
}

function applyChanges(inputs: InputOption[], changes: Map<string, InputChange>): InputOption[] {
  return inputs.map(input => {
    const change = changes.get(input.inputID);
    /* 'SOURCE' in another zone is the input of the main zone */
    const name = input.inputID === 'SOURCE' ? 'Same as main zone' : change?.name ?? input.name;
    return { ...input, name, hidden: change?.hidden ?? false };
  });
}

function answers(host: string, port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = createConnection({ host, port });
    const timer = setTimeout(() => socket.destroy(), TIMEOUT);
    let connected = false;
    socket.once('connect', () => {
      connected = true;
      socket.destroy();
    });
    socket.on('error', () => {
      /* 'close' always follows */
    });
    socket.once('close', () => {
      clearTimeout(timer);
      resolve(connected);
    });
  });
}

/** A page that may not exist, on this kind of receiver. */
async function tryPage(address: string, body?: string): Promise<string> {
  try {
    return await getPage(address, TIMEOUT, body);
  } catch {
    return '';
  }
}

function shortModel(model?: string): string | undefined {
  return model?.replace(/^(denon|marantz)\s+/i, '').replace(/^\*/, '');
}

async function readModel(host: string): Promise<string | undefined> {
  const pages = await Promise.all(DESCRIPTIONS.map(path => tryPage(`http://${host}${path}`)));
  return pages.map(page => shortModel(elementText(page, 'modelName'))).find(model => model);
}

async function readZones(host: string, port: number): Promise<Pick<ReceiverOptions, 'model' | 'zones' | 'allZones'>> {
  const form = `http://${host}:${port}/goform/`;
  const [device, commands, status, main] = await Promise.all([
    tryPage(`${form}Deviceinfo.xml`),
    tryPage(`${form}AppCommand.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<tx><cmd id="1">GetRenameSource</cmd><cmd id="1">GetDeletedSource</cmd></tx>'),
    tryPage(`${form}formMainZone_MainZoneXmlStatus.xml`),
    tryPage(`${form}formMainZone_MainZoneXml.xml`),
  ]);
  const changes = [parseAppCommand(commands), parseStatusInputs(status), parseStatusInputs(main)].find(map => map.size) ?? new Map<string, InputChange>();

  const info = parseDeviceInfo(device);
  if (info?.zones.some(({ inputs }) => inputs.length)) {
    return { ...info, allZones: true, zones: info.zones.map(({ zone, inputs }) => ({ zone, inputs: applyChanges(inputs, changes) })) };
  }
  /* Before 2012, only the inputs of the main zone are known. 'SOURCE' is not an input there. */
  const inputs = [...changes].filter(([code]) => code && code !== 'SOURCE').map(([inputID, { name, hidden }]) => ({ inputID, name: name ?? inputID, hidden }));
  return { model: info?.model, allZones: false, zones: inputs.length ? [{ zone: 1, inputs }] : [] };
}

/** Fails if there is no receiver or HEOS speaker at this address. */
export async function readReceiverOptions(host: string): Promise<ReceiverOptions> {
  let ip: string;
  try {
    ip = (await lookup(host, { family: 4 })).address;
  } catch {
    throw new Error(`"${host}" is not known in the network. Check the name, or use the IP address.`);
  }
  const [heos, model, ...supported] = await Promise.all([
    answers(host, HEOS_PORT),
    readModel(host),
    ...[80, 8080].map(port => new HttpControl(host, port, () => {}).isSupported()),
  ]);
  const port = [80, 8080].find((_, index) => supported[index]);
  /* Receivers accept one Telnet connection, so leave it alone if it is not needed */
  const telnet = !port && await answers(host, TELNET_PORT);
  if (!port && !telnet && !heos) {
    throw new Error(`No receiver answers on ${host}. Check the address, and if the receiver is connected to the network.`);
  }
  const [details, favorites] = await Promise.all([
    port ? readZones(host, port) : { model: undefined, zones: [], allZones: false },
    heos ? readFavorites(host).catch(() => []) : [],
  ]);
  const control = port ? `HTTP on port ${port}` : telnet ? 'Telnet' : undefined;
  const speaker = heos && SPEAKER_MODEL.test(model ?? '');
  /* A speaker with an open Telnet port is strange, so that is not certain either */
  const kind = port || (telnet && !speaker) ? 'receiver' : speaker && !telnet ? 'speaker' : 'unsure';
  return { ...details, ip, model: details.model ?? model, kind, control, heos, favorites };
}

/** A name for this address, only if the network leads that name back to the same address. */
async function findHostname(ip: string, model?: string): Promise<string | undefined> {
  const limit = new Promise<string[]>(resolve => setTimeout(resolve, NAME_TIMEOUT, []));
  const names = [...await Promise.race([reverse(ip).catch((): string[] => []), limit])];
  if (model) {
    /* The name that receivers with AirPlay announce themselves */
    names.push(`${model.replace(/^\*/, '').replace(/\s+/g, '-')}.local`);
  }
  for (const name of names) {
    const none = new Promise<undefined>(resolve => setTimeout(resolve, NAME_TIMEOUT));
    const found = await Promise.race([lookup(name, { family: 4 }).catch(() => undefined), none]);
    if (found?.address === ip) {
      return name.toLowerCase();
    }
  }
  return undefined;
}

/** Search the network for receivers and HEOS speakers, for a few seconds. */
export async function findDevices(log: Log): Promise<FoundReceiver[]> {
  const found = new Map<string, Promise<FoundReceiver>>();
  await discoverReceivers(log, (ip, { model }) => {
    const speaker = SPEAKER_MODEL.test(model ?? '');
    /* Two speakers of the same model announce the same kind of name, so that name is not safe */
    found.set(ip, findHostname(ip, speaker ? undefined : model).then(name => ({ host: name ?? ip, ip, model: shortModel(model), speaker })));
  });
  return Promise.all(found.values()).catch((error: unknown) => {
    log.warn(`Could not search the network for receivers: ${errorMessage(error)}`);
    return [];
  });
}

/** The receivers on the network. HEOS speakers and soundbars answer too, but can not be controlled like a receiver. */
export async function findReceivers(log: Log): Promise<FoundReceiver[]> {
  return (await findDevices(log)).filter(({ speaker }) => !speaker);
}
