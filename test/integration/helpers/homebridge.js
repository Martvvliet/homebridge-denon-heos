/* A real Homebridge with this plugin, in its own process and with its own temporary folder. */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));

export class Homebridge {
  log = '';
  /** Ports of the bridge and of every television, by name */
  ports = new Map();

  /** Give every Homebridge that runs at the same time another number, from 0 */
  constructor(platform, number = 0) {
    this.folder = mkdtempSync(join(tmpdir(), 'denon-integration-test-'));
    this.pin = '246-80-135';
    this.bridgeName = `Integration Test ${number + 1}`;
    /* Below the ports that the computer uses for its own connections */
    const port = 22000 + number * 100;
    writeFileSync(join(this.folder, 'config.json'), JSON.stringify({
      bridge: { name: this.bridgeName, username: `0E:5D:E0:00:00:0${number}`, port, pin: this.pin, bind: ['127.0.0.1'] },
      ports: { start: port + 1, end: port + 99 },
      platforms: [{ platform: 'DenonAVR', name: 'Denon AVR', ...platform }],
    }, null, 2));
  }

  /** Ends when the bridge and all televisions are ready to be paired */
  async start(televisions) {
    this.log = '';
    this.ports.clear();
    this.process = spawn(process.execPath, [join(REPOSITORY, 'node_modules/homebridge/bin/homebridge.js'),
      '--user-storage-path', this.folder, '--plugin-path', REPOSITORY, '--strict-plugin-resolution', '--no-qrcode', '--no-timestamp'],
    { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0',
      ...(process.env.COVERAGE_FOLDER && { NODE_V8_COVERAGE: process.env.COVERAGE_FOLDER }) } });
    let rest = '';
    const read = data => {
      this.log += data;
      const lines = (rest + data).split('\n');
      rest = lines.pop();
      for (const line of lines) {
        /* Homebridge adds four characters to the name of a television, which are not in its name in HomeKit */
        const match = /^(?:Homebridge .*\((.+)\)|(.+) [0-9A-F]{4}) is running on port (\d+)\.$/.exec(line);
        if (match) {
          this.ports.set(match[1] ?? match[2], Number(match[3]));
        }
      }
    };
    this.process.stdout.setEncoding('utf8').on('data', read);
    this.process.stderr.setEncoding('utf8').on('data', read);

    const end = Date.now() + 60_000;
    while (this.ports.size < televisions + 1) {
      if (Date.now() > end || this.process.exitCode !== null) {
        throw new Error(`Homebridge started ${this.ports.size} of ${televisions + 1} accessories:\n${this.log.slice(-3000)}`);
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  async stop() {
    if (this.process?.exitCode === null) {
      const ended = new Promise(resolve => this.process.once('exit', resolve));
      this.process.kill();
      await ended;
    }
  }

  remove() {
    rmSync(this.folder, { recursive: true, force: true });
  }

  readConfig() {
    return JSON.parse(readFileSync(join(this.folder, 'config.json'), 'utf8'));
  }

  /** Warnings and errors of this plugin, and complaints of Homebridge about it */
  get problems() {
    return this.log.split('\n').filter(line => /error|warn|characteristic.*(invalid|illegal)|exception/i.test(line));
  }
}
