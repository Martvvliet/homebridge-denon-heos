/* The fake receivers. Their front panel shows the state, and has buttons that the test can press. */
import { spawn } from 'node:child_process';
import http from 'node:http';

import { FAKE_DENON } from '../receivers.js';

const PANEL_PORT = 8090;

export class FakeReceiver {
  /** Lines that the receiver logged */
  log = [];
  state = undefined;
  output = '';

  constructor(host, args) {
    this.host = host;
    this.process = spawn('python3', [FAKE_DENON, '--address', host, '--panel-host', host, '--serial', `TEST-${host}`, '--no-browser', ...args],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    this.process.stdout.on('data', data => this.output += data);
    this.process.stderr.on('data', data => this.output += data);
  }

  static async start({ host, model, telnetOnly }) {
    const fake = new FakeReceiver(host, ['--model', model, ...(telnetOnly ? ['--telnet-only'] : [])]);
    await fake.follow();
    if (fake.state.problems.length) {
      throw new Error(`Fake receiver ${model}: ${fake.state.problems.join(', ')}`);
    }
    return fake;
  }

  /** Ends when the first state is there */
  async follow() {
    for (let attempt = 0; attempt < 100 && this.process.exitCode === null; attempt++) {
      if (await this.connect().catch(() => false)) {
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Fake receiver ${this.host} did not start:\n${this.output}`);
  }

  connect() {
    return new Promise((resolve, reject) => {
      http.get({ host: this.host, port: PANEL_PORT, path: '/events' }, response => {
        let buffer = '';
        response.setEncoding('utf8').on('data', data => {
          const messages = (buffer + data).split('\n\n');
          buffer = messages.pop();
          for (const message of messages) {
            this.state = JSON.parse(message.replace(/^data: /, ''));
            this.log.push(...this.state.log);
            resolve(true);
          }
        }).on('error', reject);
      }).on('error', reject);
    });
  }

  zone(number) {
    return this.state.zones[number - 1];
  }

  /** Press a button of the front panel, like { action: 'mute', zone: 2 } */
  press(action, value, zone = 1) {
    return new Promise((resolve, reject) => {
      http.request({ host: this.host, port: PANEL_PORT, path: '/do', method: 'POST', headers: { 'X-Panel': '1' } }, response => {
        response.resume().on('end', resolve);
      }).on('error', reject).end(JSON.stringify({ action, value, zone }));
    });
  }

  /** What the receiver did not understand */
  get errors() {
    return this.log.filter(line => line.kind === 'error').map(line => `${line.source}: ${line.text}`);
  }

  stop() {
    this.process.kill();
  }
}
