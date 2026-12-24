import { createConnection } from 'node:net';

import { decode } from './heosClient.js';

const PORT = 1255;
const TIMEOUT = 4000;
/** The HEOS Favorites are music source 1028 */
const COMMAND = 'browse/browse';

interface Answer {
  heos?: { command?: string; result?: string; message?: string };
  payload?: unknown;
}

/** The names of the HEOS Favorites, in order. Empty if nobody is signed in to HEOS on the receiver. */
export function readFavorites(host: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port: PORT }, () => socket.write(`heos://${COMMAND}?sid=1028\r\n`));
    const timer = setTimeout(() => socket.destroy(new Error('HEOS does not answer')), TIMEOUT);
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', data => {
      const lines = (buffer + data).split('\r\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        let answer: Answer;
        try {
          answer = JSON.parse(line) as Answer;
        } catch {
          continue;
        }
        if (answer.heos?.command !== COMMAND || answer.heos.message?.includes('under process')) {
          continue;
        }
        const items: unknown[] = answer.heos.result === 'success' && Array.isArray(answer.payload) ? answer.payload : [];
        resolve(items.map((item, index) => decode(String((item as { name?: unknown } | null)?.name ?? `Favorite ${index + 1}`))));
        socket.destroy();
      }
    });
    socket.on('error', reject);
    socket.on('close', () => {
      clearTimeout(timer);
      reject(new Error('HEOS closed the connection'));
    });
  });
}
