import { errorMessage, type Log } from '../log.js';
import { inputCode, isSubwoofer, MAX_VOLUME, type Zone } from './commands.js';
import type { Control, ReportState, ReportSubwoofers } from './control.js';
import { TelnetConnection } from './telnetConnection.js';

const PORT = 23;
/** Minimum time without an answer before the connection is seen as lost */
const MAX_SILENCE = 10000;
/** Settings of zone 2 and 3 that look like an input. FAVORITES is an input, FAVORITE1 is not. */
const NOT_AN_INPUT = /^(SLP|CV|QUICK|FAVORITE(?!S)|SMART|PS|CS|HPF|HDA|STBY)/;

/** A third digit is a half step: 505 is 50.5. 99 is no sound on older receivers, newer ones use 00. */
function parseVolume(digits: string): number {
  const volume = parseInt(digits.slice(0, 2));
  return volume > MAX_VOLUME ? 0 : volume;
}

/** Control through the Telnet port. The receiver reports changes by itself here. */
export class TelnetControl implements Control {
  readonly name = 'Telnet';
  onLine?: (line: string) => void;
  private readonly connection: TelnetConnection;
  /** Power of the whole receiver. It is also on if only zone 2 or 3 is used. */
  private systemOn = false;
  private reportsMainZone = false;

  constructor(
    private readonly host: string,
    private readonly pollInterval: number,
    private readonly report: ReportState,
    private readonly reportSubwoofers: ReportSubwoofers,
    private readonly onConnect: () => void,
    private readonly log: Log,
  ) {
    this.connection = new TelnetConnection(host, PORT);
    this.connection.on('line', line => this.handleLine(line));
  }

  /** Try once to connect. After that it keeps the connection, unless it is stopped. */
  isSupported(): Promise<boolean> {
    return new Promise(resolve => {
      this.connection.once('connect', () => resolve(true));
      this.connection.once('unreachable', () => resolve(false));
      this.start();
    });
  }

  start() {
    this.connection.on('connect', () => {
      this.log.info(`Telnet connection made with receiver ${this.host}`);
      this.onConnect();
    });
    this.connection.on('disconnect', lost => {
      this.log.warn(`Lost the Telnet connection with receiver ${this.host}. Trying to reconnect.`);
      if (lost.length) {
        this.log.error(`Not sent to receiver ${this.host}: ${lost.join(', ')}`);
      }
    });
    this.connection.on('unreachable', error => {
      this.log.debug(`Telnet connection attempt with ${this.host} failed: ${errorMessage(error)}`);
    });
    this.connection.connect();
  }

  stop() {
    this.connection.stop();
  }

  async poll(zone: Zone): Promise<void> {
    this.connection.checkAlive(Math.max(MAX_SILENCE, 3 * this.pollInterval));
    /* ZM first: without an answer to it, PW decides if the main zone is on */
    const questions = zone === 1 ? ['ZM?', 'PW?', 'MU?', 'MV?', 'SI?'] : [`Z${zone}MU?`, `Z${zone}?`];
    for (const question of questions) {
      if (!this.connection.send(question)) {
        throw new Error('There is no Telnet connection');
      }
    }
  }

  async pollSubwoofers(): Promise<void> {
    /* Tells every speaker that is used. Some models do not end the list, so do not wait for the end. */
    await this.send('CV?');
  }

  async setPower(zone: Zone, on: boolean): Promise<void> {
    if (zone !== 1) {
      return this.send(`Z${zone}${on ? 'ON' : 'OFF'}`);
    }
    /*
     * PWSTANDBY switches off every zone, so only use ZM for the main zone. PWON does not have to
     * switch on the main zone if another zone already keeps the receiver on.
     */
    return this.send(on ? (this.systemOn ? 'ZMON' : 'PWON') : 'ZMOFF');
  }

  async send(command: string): Promise<void> {
    if (!this.connection.send(command)) {
      throw new Error(`No Telnet connection with receiver ${this.host}. Command ${command} is not sent`);
    }
  }

  ask(question: string): Promise<void> {
    return this.send(question);
  }

  /** Handle one response of the receiver, like 'MV505', 'SIGAME' or 'Z2ON'. */
  private handleLine(line: string) {
    let match: RegExpExecArray | null;
    this.onLine?.(line);

    if (line === 'PWON' || line === 'PWSTANDBY') {
      this.systemOn = line === 'PWON';
      if (!this.systemOn || !this.reportsMainZone) {
        this.report(1, { power: this.systemOn });
      }
    } else if (line === 'ZMON' || line === 'ZMOFF') {
      this.reportsMainZone = true;
      this.report(1, { power: line === 'ZMON' });
    } else if (line === 'MUON' || line === 'MUOFF') {
      this.report(1, { mute: line === 'MUON' });
    } else if ((match = /^MV(\d{2})\d?$/.exec(line))) {
      this.report(1, { volume: parseVolume(match[1]) });
    } else if ((match = /^SI(\S.*)$/.exec(line))) {
      this.report(1, { input: inputCode(match[1]) });
    } else if ((match = /^CV(SW\d?) ?(\d{2})(5?)$/.exec(line))) {
      /* 00 is off in Denon's documents, that is not a level */
      if (isSubwoofer(match[1]) && match[2] !== '00') {
        this.reportSubwoofers({ [match[1]]: Number(match[2]) + (match[3] ? 0.5 : 0) - 50 });
      }
    } else if ((match = /^Z([23])(\S+)/.exec(line))) {
      this.handleZone(match[1] === '2' ? 2 : 3, match[2]);
    }
  }

  private handleZone(zone: Zone, value: string) {
    if (value === 'ON' || value === 'OFF') {
      this.report(zone, { power: value === 'ON' });
    } else if (value === 'MUON' || value === 'MUOFF') {
      this.report(zone, { mute: value === 'MUON' });
    } else if (/^\d{2,3}$/.test(value)) {
      this.report(zone, { volume: parseVolume(value) });
    } else if (!NOT_AN_INPUT.test(value)) {
      this.report(zone, { input: inputCode(value) });
    }
  }
}
