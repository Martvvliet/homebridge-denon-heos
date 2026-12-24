import { setTimeout as sleep } from 'node:timers/promises';

import { inputCode, isSubwoofer, type Zone } from './commands.js';
import type { Control, ReportState, ReportSubwoofers, SubwooferLevels, ZoneState } from './control.js';
import { getPage, PageError } from './httpClient.js';
import { blocks, elementText, statusValue } from './xml.js';

const PROBE_TIMEOUT = 5000;
const POLL_TIMEOUT = 5000;
/** HomeKit waits 9 seconds for an answer, and a switch can send two commands */
const COMMAND_TIMEOUT = 4000;
/** Denon's protocol asks for this time between switching on and the next command. It counts from the start of the first one. */
const POWER_ON_INTERVAL = 1000;
/** The levels of all speakers. Not every model has this page, so stop asking after some answers without them. */
const LEVELS_QUESTION = '<?xml version="1.0" encoding="utf-8"?>\n<tx><cmd id="1">GetChLevel</cmd></tx>';
const MAX_MISSING_LEVELS = 3;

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

/** Undefined if the receiver does not know the question. Without a playing signal it answers, but without levels. */
function parseSubwoofers(page: string): SubwooferLevels | undefined {
  const [list] = blocks(page, 'chlists');
  if (list === undefined) {
    return undefined;
  }
  const levels: SubwooferLevels = {};
  /* The first status is the one of the whole list. If it is 0, the levels below it are not the real ones. */
  if (elementText(page, 'status') === '1') {
    for (const channel of blocks(list, 'ch')) {
      const name = elementText(channel, 'name') ?? '';
      const value = elementText(channel, 'value');
      if (isSubwoofer(name) && value && /^\d+$/.test(value)) {
        /* In half steps: 0 is -12 dB, 24 is 0 dB and 48 is 12 dB */
        levels[name] = Number(value) / 2 - 12;
      }
    }
  }
  return levels;
}

/** Control through the web pages of the receiver: port 80 before 2016, port 8080 after that. */
export class HttpControl implements Control {
  readonly name: string;
  private readonly address: string;
  /** When the next command can be sent */
  private readyAt = 0;
  /** Answers in a row without a list of levels */
  private missingLevels = 0;

  constructor(host: string, port: number, private readonly report: ReportState, private readonly reportSubwoofers: ReportSubwoofers = () => {}) {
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
    const state = parseStatus(await getPage(this.statusPage(zone), POLL_TIMEOUT));
    if (zone === 1 && !state.power) {
      /* A receiver that was just starting may tell the levels the next time */
      this.missingLevels = 0;
    }
    this.report(zone, state);
  }

  async pollSubwoofers(): Promise<void> {
    if (this.missingLevels >= MAX_MISSING_LEVELS) {
      return;
    }
    const page = await getPage(`${this.address}AppCommand.xml`, POLL_TIMEOUT, LEVELS_QUESTION).catch((error: unknown) => {
      if (error instanceof PageError) {
        return '';
      }
      throw error;
    });
    const levels = parseSubwoofers(page);
    this.missingLevels = levels ? 0 : this.missingLevels + 1;
    if (levels && Object.keys(levels).length) {
      this.reportSubwoofers(levels);
    }
  }

  async setPower(zone: Zone, on: boolean): Promise<void> {
    if (on) {
      this.readyAt = Date.now() + POWER_ON_INTERVAL;
    }
    await getPage(`${this.address}formiPhoneAppPower.xml?${zone}+Power${on ? 'On' : 'Standby'}`, COMMAND_TIMEOUT);
  }

  async send(command: string): Promise<void> {
    const wait = this.readyAt - Date.now();
    if (wait > 0) {
      await sleep(wait);
    }
    await getPage(`${this.address}formiPhoneAppDirect.xml?${encodeURIComponent(command)}`, COMMAND_TIMEOUT);
  }

  async ask() {
    /* Denon does not document how to read these settings through HTTP */
  }

  stop() {
    /* Every request has its own connection, so there is nothing to close */
  }

  private statusPage(zone: Zone): string {
    return `${this.address}${zone === 1 ? 'formMainZone_MainZone' : `formZone${zone}_Zone${zone}`}XmlStatusLite.xml`;
  }
}
