import ssdp from 'node-ssdp';

import { errorMessage, type Log } from '../log.js';
import { getPage } from './httpClient.js';
import type { DeviceInfo } from './receiver.js';
import { elementText } from './xml.js';

const SEARCH_TIME = 3000;
const DESCRIPTION_TIMEOUT = 10000;

/** Not every device sends a usable location */
function parseLocation(location: unknown): URL | undefined {
  return typeof location === 'string' && URL.canParse(location) && location.startsWith('http:') ? new URL(location) : undefined;
}

async function readDescription(location: URL): Promise<Partial<DeviceInfo>> {
  const page = await getPage(location.href, DESCRIPTION_TIMEOUT);
  const details = {
    model: elementText(page, 'modelName'),
    manufacturer: elementText(page, 'manufacturer'),
    serialNumber: elementText(page, 'serialNumber'),
    firmware: elementText(page, 'firmware_version'),
  };
  /* Leave out what is missing, so the default stays */
  const info: Partial<DeviceInfo> = Object.fromEntries(Object.entries(details).filter(([, value]) => value));
  if (!Object.keys(info).length) {
    throw new Error('It does not contain any details');
  }
  return info;
}

/**
 * Search the network for receivers. Calls onFound for every receiver that describes itself, and
 * ends after a few seconds. A description can still arrive a moment later.
 */
export async function discoverReceivers(log: Log, onFound: (ip: string, info: Partial<DeviceInfo>) => void): Promise<void> {
  const client = new ssdp.Client({});
  const found = new Set<string>();

  client.on('response', headers => {
    const location = parseLocation(headers.LOCATION);
    if (!location || found.has(location.hostname) || !/denon|marantz/i.test(JSON.stringify(headers))) {
      return;
    }
    found.add(location.hostname);
    log.debug(`Found ${location.hostname}: ${location.href}`);
    readDescription(location)
      .then(info => {
        log.info(`Receiver discovered in network: ${location.hostname}, model ${info.model ?? 'unknown'}, firmware ${info.firmware ?? 'unknown'}`);
        onFound(location.hostname, info);
      })
      .catch((error: unknown) => log.debug(`Could not read the description of ${location.hostname}: ${errorMessage(error)}`));
  });

  try {
    await client.search('ssdp:all');
  } catch (error) {
    log.warn(`Could not search the network for receivers: ${errorMessage(error)}`);
  }
  await new Promise(resolve => setTimeout(resolve, SEARCH_TIME));
  client.stop();
}
