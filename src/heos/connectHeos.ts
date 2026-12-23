import type { MediaKey, Receiver } from '../denon/receiver.js';
import type { Log } from '../log.js';
import { HeosClient } from './heosClient.js';

/** The input of the receiver that plays HEOS music */
const HEOS_INPUT = 'NET';
/** One action gives several events, so wait for the last one */
const READ_DELAY = 200;

/**
 * Let HEOS help the receiver: changes are read right away instead of at the next poll, and the
 * remote controls HEOS music. Without HEOS connection, the receiver works like it does without it.
 */
export function connectHeos(receiver: Receiver, log: Log): HeosClient {
  const client = new HeosClient({
    host: receiver.host,
    device: () => ({ serial: receiver.info.serialNumber, model: receiver.info.model }),
    log,
  });

  /* HEOS has its own volume scale, so only use the event as a sign that something changed */
  let timer: NodeJS.Timeout | undefined;
  client.on('changed', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void receiver.pollNow(), READ_DELAY);
  });

  const actions: Record<MediaKey, () => Promise<void>> = {
    playPause: () => client.togglePlay(),
    next: () => client.next(),
    previous: () => client.previous(),
  };
  receiver.mediaKeyHandler = async (key, zone) => {
    if (!client.ready || receiver.state(zone).input !== HEOS_INPUT) {
      return false;
    }
    await actions[key]();
    return true;
  };
  return client;
}
