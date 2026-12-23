import { inputCode, type Zone } from './commands.js';
import type { Control, ReportState, ZoneState } from './control.js';
import { getPage } from './httpClient.js';
import { statusValue } from './xml.js';

const PROBE_TIMEOUT = 5000;
const POLL_TIMEOUT = 5000;
/** HomeKit waits 9 seconds for an answer, and a switch can send two commands */
const COMMAND_TIMEOUT = 4000;

function parseStatus(page: string): Partial<ZoneState> {
  const power = statusValue(page, 'Power');
  if (!power) {
    throw new Error('The receiver sent a status page without the power state');
  }
  const state: Partial<ZoneState> = { power: power === 'ON' };

  const input = inputCode(statusValue(page, 'InputFuncSelect'));
  if (input) {
    state.input = input;
  }

  /* Always in dB, also if the display is set to absolute. '--' is no sound. */
  const volume = statusValue(page, 'MasterVolume') ?? '';
  const level = volume === '--' ? 0 : Math.max(0, Math.floor(parseFloat(volume) + 80));
  if (!Number.isNaN(level)) {
    state.volume = level;
  }

  const mute = statusValue(page, 'Mute');
  if (mute) {
    state.mute = mute.toLowerCase() === 'on';
  }
  return state;
}

/** Control through the web pages of the receiver: port 80 before 2016, port 8080 after that. */
export class HttpControl implements Control {
  readonly name: string;
  private readonly address: string;

  constructor(host: string, port: number, private readonly report: ReportState) {
    this.name = `HTTP on port ${port}`;
    this.address = `http://${host}:${port}/goform/`;
  }

  /** False if there is no web server, or one without the status page. */
  async isSupported(): Promise<boolean> {
    try {
      return (await getPage(this.statusPage(1), PROBE_TIMEOUT)).includes('<Power>');
    } catch {
      return false;
    }
  }

  async poll(zone: Zone): Promise<void> {
    this.report(zone, parseStatus(await getPage(this.statusPage(zone), POLL_TIMEOUT)));
  }

  async setPower(zone: Zone, on: boolean): Promise<void> {
    await getPage(`${this.address}formiPhoneAppPower.xml?${zone}+Power${on ? 'On' : 'Standby'}`, COMMAND_TIMEOUT);
  }

  async send(command: string): Promise<void> {
    await getPage(`${this.address}formiPhoneAppDirect.xml?${encodeURIComponent(command)}`, COMMAND_TIMEOUT);
  }

  stop() {
    /* Every request has its own connection, so there is nothing to close */
  }

  private statusPage(zone: Zone): string {
    return `${this.address}${zone === 1 ? 'formMainZone_MainZone' : `formZone${zone}_Zone${zone}`}XmlStatusLite.xml`;
  }
}
