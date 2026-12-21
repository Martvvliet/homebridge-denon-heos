import { get } from 'node:http';

const MAX_REDIRECTS = 5;

function request(url: URL, timeout: number): Promise<{ status: number; location?: string; body: string }> {
  return new Promise((resolve, reject) => {
    const fail = (error: Error) => reject(new Error(error.name === 'AbortError' || error.name === 'TimeoutError'
      ? `${url.host} does not answer`
      : `Can't connect to ${url.host}: ${error.message}`));
    /* agent false: one connection per request, closed afterwards */
    const request = get(url, { agent: false, signal: AbortSignal.timeout(timeout) }, response => {
      const status = response.statusCode ?? 0;
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', fail);
      response.on('end', () => resolve({
        status,
        location: status >= 300 && status < 400 ? response.headers.location : undefined,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    request.on('error', fail);
  });
}

/** GET a page of the receiver. Fails on an error status, or without an answer within the timeout. */
export async function getPage(address: string, timeout: number): Promise<string> {
  let url = new URL(address);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await request(url, timeout);
    if (response.location) {
      url = new URL(response.location, url);
      continue;
    }
    /* Some receivers send this text without the status code */
    if (response.status === 403 || response.body.startsWith('Error 403: Forbidden')) {
      throw new Error(`${url.host} refused the request (403). Might be due to a wrong port, try 80, 8080 or telnet in the config`);
    }
    if (response.status >= 400) {
      throw new Error(`${url.host} answered with error ${response.status}`);
    }
    return response.body;
  }
  throw new Error(`${url.host} redirects too many times`);
}
